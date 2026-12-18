"""Dịch vụ OCR biển số cho backend Smart Parking (Nhóm 12).

Backend gửi ảnh ESP32-CAM chụp ở cổng, dịch vụ này trả về các dòng chữ đọc được.
Việc ghép chữ thành biển số Việt Nam và so sánh biển vào/ra nằm ở backend (backend/src/plate.js).

    POST /ocr      body: ảnh JPEG/PNG   → {"detections": [{"text", "confidence", "box": [x1, y1, x2, y2]}], "ms": 850}
    GET  /health                        → {"status": "OK"}

Chạy:  python app.py            (mặc định http://127.0.0.1:8000, đổi bằng biến OCR_HOST / OCR_PORT)
Lần chạy đầu EasyOCR tự tải mô hình (~100 MB) nên cần có mạng.
"""
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import cv2
import easyocr
import numpy as np

HOST = os.getenv("OCR_HOST", "127.0.0.1")
PORT = int(os.getenv("OCR_PORT", "8000"))
MAX_BYTES = 5 * 1024 * 1024
# Cạnh dài tối đa của ảnh đưa vào OCR. Đo trên 32 ảnh thử 800x600 (SVGA của ESP32-CAM), CPU laptop:
#   1200 px ~5,3 giây/ảnh · 800 px ~2,1 giây · 640 px ~1,4 giây – cả 3 đều đọc đúng 32/32 biển.
# Giữ 800 px để chữ trên biển nhỏ/xa vẫn đủ rõ; máy yếu có thể đặt OCR_MAX_SIDE=640 cho nhanh hơn.
MAX_SIDE = int(os.getenv("OCR_MAX_SIDE", "800"))
# Biển số chỉ có chữ in hoa, số, "-" và "." → giới hạn ký tự để OCR ít đọc nhầm
ALLOWLIST = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-."

print("[OCR] Đang nạp mô hình EasyOCR...")
reader = easyocr.Reader(["en"], gpu=os.getenv("OCR_GPU") == "1", verbose=False)
lock = threading.Lock()  # mô hình không dùng chung an toàn giữa nhiều luồng


def recognize(data: bytes):
    image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Không đọc được ảnh (cần JPEG/PNG)")
    # Ảnh lớn (VD UXGA 1600x1200) thu nhỏ về MAX_SIDE cho nhanh; ảnh nhỏ giữ nguyên
    height, width = image.shape[:2]
    scale = min(1.0, MAX_SIDE / max(height, width))
    if scale < 1:
        image = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    with lock:
        results = reader.readtext(gray, allowlist=ALLOWLIST, paragraph=False, canvas_size=MAX_SIDE)
    detections = []
    for box, text, confidence in results:
        xs = [point[0] / scale for point in box]
        ys = [point[1] / scale for point in box]
        detections.append({
            "text": text,
            "confidence": round(float(confidence), 3),
            "box": [round(min(xs)), round(min(ys)), round(max(xs)), round(max(ys))],
        })
    return detections


class Handler(BaseHTTPRequestHandler):
    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self.send_json(200, {"status": "OK"})
        else:
            self.send_json(404, {"error": "Không có đường dẫn này"})

    def do_POST(self):
        if self.path != "/ocr":
            return self.send_json(404, {"error": "Không có đường dẫn này"})
        length = int(self.headers.get("Content-Length") or 0)
        if not 0 < length <= MAX_BYTES:
            return self.send_json(400, {"error": "Cần gửi ảnh (tối đa 5 MB)"})
        started = time.time()
        try:
            detections = recognize(self.rfile.read(length))
        except ValueError as error:
            return self.send_json(400, {"error": str(error)})
        ms = round((time.time() - started) * 1000)
        print(f"[OCR] {len(detections)} vùng chữ trong {ms} ms: {[d['text'] for d in detections]}")
        self.send_json(200, {"detections": detections, "ms": ms})

    def log_message(self, *args):
        pass  # đã tự in log gọn hơn ở trên


if __name__ == "__main__":
    print(f"[OCR] Sẵn sàng: http://{HOST}:{PORT}  (POST /ocr, GET /health)")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
