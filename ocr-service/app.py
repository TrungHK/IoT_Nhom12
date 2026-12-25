"""Dịch vụ OCR biển số cho backend Smart Parking (Nhóm 12).

Backend gửi ảnh ESP32-CAM chụp ở cổng, dịch vụ này trả về các dòng chữ đọc được.
Việc ghép chữ thành biển số Việt Nam và so sánh biển vào/ra nằm ở backend (backend/src/plate.js).

    POST /ocr      body: ảnh JPEG/PNG   → {"detections": [{"text", "confidence", "box": [x1, y1, x2, y2]}], "ms": 850}
    POST /ocr?mirror=1                  → như trên, nhưng lật ngang ảnh trước khi đọc (ảnh camera bị ngược như soi gương)
    GET  /health                        → {"status": "OK"}

Chạy:  python app.py            (mặc định http://127.0.0.1:8000, đổi bằng biến OCR_HOST / OCR_PORT)
Lần chạy đầu EasyOCR tự tải mô hình (~100 MB) nên cần có mạng.
"""
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import cv2
import easyocr
import numpy as np

# Windows: khi log ghi ra file (python app.py > ocr.log) Python dùng bảng mã cp1252 và lỗi ngay với tiếng Việt.
# Luôn ghi UTF-8, in từng dòng ngay để xem log trong file không bị trễ.
for stream in (sys.stdout, sys.stderr):
    stream.reconfigure(encoding="utf-8", line_buffering=True)

HOST = os.getenv("OCR_HOST", "127.0.0.1")
PORT = int(os.getenv("OCR_PORT", "8000"))
MAX_BYTES = 5 * 1024 * 1024
# Cạnh dài tối đa của ảnh đưa vào OCR. Đo trên 32 ảnh thử 800x600 (SVGA của ESP32-CAM) + 5 ảnh mẫu, CPU laptop:
#   1200 px ~5,3 giây/ảnh · 800 px ~2,1–3,9 giây · 640 px ~1,4–2,3 giây – cả 3 đều đọc đúng hết.
# Mặc định 640 px: nhanh hơn ~45%, ít bị quá OCR_TIMEOUT_MS của backend khi máy đang bận.
# Biển trong ảnh nhỏ/xa mà hay đọc sai thì thử OCR_MAX_SIDE=800 (chậm hơn).
MAX_SIDE = int(os.getenv("OCR_MAX_SIDE", "640"))
# Biển số chỉ có chữ in hoa, số, "-" và "." → giới hạn ký tự để OCR ít đọc nhầm
ALLOWLIST = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-."

print("[OCR] Đang nạp mô hình EasyOCR...")
reader = easyocr.Reader(["en"], gpu=os.getenv("OCR_GPU") == "1", verbose=False)
# Mọi lần đọc ảnh chạy trên MỘT luồng cố định: mỗi luồng gọi PyTorch sẽ tạo nhóm luồng tính toán riêng và không trả lại,
# nếu mỗi request đọc trên một luồng mới thì sau vài chục ảnh có hàng trăm luồng tranh CPU, OCR chậm dần (2 s → 10 s+).
# Một luồng cũng đảm bảo mô hình không bị nhiều request dùng cùng lúc. HTTP vẫn nhiều luồng để /health trả lời ngay.
worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="ocr")


def read_text(gray):
    return reader.readtext(gray, allowlist=ALLOWLIST, paragraph=False, canvas_size=MAX_SIDE)


def recognize(data: bytes, mirror: bool = False):
    image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Không đọc được ảnh (cần JPEG/PNG)")
    if mirror:
        image = cv2.flip(image, 1)
    # Ảnh lớn (VD UXGA 1600x1200) thu nhỏ về MAX_SIDE cho nhanh; ảnh nhỏ giữ nguyên
    height, width = image.shape[:2]
    scale = min(1.0, MAX_SIDE / max(height, width))
    if scale < 1:
        image = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    results = worker.submit(read_text, gray).result()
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
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
            # Backend thôi chờ (quá OCR_TIMEOUT_MS) và đã cho xe qua với ghi chú "OCR không phản hồi"
            print("[OCR] Backend đã ngừng chờ kết quả (đọc quá OCR_TIMEOUT_MS)")

    def do_GET(self):
        if self.path == "/health":
            self.send_json(200, {"status": "OK"})
        else:
            self.send_json(404, {"error": "Không có đường dẫn này"})

    def do_POST(self):
        path, _, query = self.path.partition("?")
        if path != "/ocr":
            return self.send_json(404, {"error": "Không có đường dẫn này"})
        length = int(self.headers.get("Content-Length") or 0)
        if not 0 < length <= MAX_BYTES:
            return self.send_json(400, {"error": "Cần gửi ảnh (tối đa 5 MB)"})
        started = time.time()
        try:
            detections = recognize(self.rfile.read(length), mirror=query == "mirror=1")
        except ValueError as error:
            return self.send_json(400, {"error": str(error)})
        ms = round((time.time() - started) * 1000)
        print(f"[OCR] {len(detections)} vùng chữ trong {ms} ms: {[d['text'] for d in detections]}")
        self.send_json(200, {"detections": detections, "ms": ms})

    def log_message(self, *args):
        pass  # đã tự in log gọn hơn ở trên


if __name__ == "__main__":
    # Chạy thử 1 ảnh trống trên luồng OCR: lần đọc đầu tiên luôn chậm, để xe đầu tiên không phải chờ thêm
    worker.submit(read_text, np.full((240, 320), 255, np.uint8)).result()
    print(f"[OCR] Sẵn sàng: http://{HOST}:{PORT}  (POST /ocr, GET /health)")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
