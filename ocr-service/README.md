# Dịch vụ OCR biển số

Backend gửi ảnh ESP32-CAM chụp ở cổng sang đây, dịch vụ trả về các dòng chữ đọc được bằng [EasyOCR](https://github.com/JaidedAI/EasyOCR).
Ghép chữ thành biển số Việt Nam và so biển vào/ra do backend làm (`backend/src/plate.js`).
Chạy trên **cùng máy với backend** (mặc định `http://127.0.0.1:8000`).

## Cài và chạy

Cần Python 3.10–3.12. Lần đầu cài khá nặng (~1–2 GB vì có PyTorch), lần đầu chạy tự tải mô hình (~100 MB), cần mạng.

```bash
cd ocr-service
python -m venv .venv
.venv\Scripts\activate          # Windows  (macOS/Linux: source .venv/bin/activate)
pip install -r requirements.txt
python app.py                   # [OCR] Sẵn sàng: http://127.0.0.1:8000
```

Kiểm tra nhanh bằng ảnh mẫu (cửa sổ khác):

```bash
curl -X POST --data-binary @samples/29A-123.45.jpg -H "Content-Type: image/jpeg" http://127.0.0.1:8000/ocr
```

Trang *Trạng thái thiết bị* trên web hiện "OCR đang chạy" khi backend gọi được dịch vụ này.

## API

| | |
|---|---|
| `POST /ocr` | Thân request là ảnh JPEG/PNG. Trả `{ "detections": [{ "text": "29A-123.45", "confidence": 0.97, "box": [x1, y1, x2, y2] }], "ms": 2100 }` |
| `GET /health` | `{ "status": "OK" }` |

Biến môi trường: `OCR_HOST` (mặc định `127.0.0.1`), `OCR_PORT` (`8000`), `OCR_MAX_SIDE` (`800`), `OCR_GPU=1` nếu máy có GPU NVIDIA.

## Độ chính xác và tốc độ

Đo trên 32 ảnh biển số tự tạo 800x600 giống ảnh ESP32-CAM (ô tô 1 dòng, ô tô 2 dòng, xe máy; có nghiêng, mờ, nhiễu), CPU laptop:

| `OCR_MAX_SIDE` | Đọc đúng | Thời gian / ảnh |
|---|---|---|
| 1200 | 32/32 | ~5,3 giây |
| **800 (mặc định)** | **32/32** | **~2,1 giây** |
| 640 | 32/32 | ~1,4 giây |

Ảnh ngoài đời sẽ kém hơn ảnh tự tạo. Để đọc tốt: camera đặt **thẳng và gần biển số** (biển chiếm ≥ 1/4 chiều ngang ảnh),
đủ sáng, không lóa; biển trên mô hình nên in rõ, nền trắng chữ đen.

## Ảnh mẫu (`samples/`)

Ảnh tự tạo để thử khi chưa có camera, khớp với thẻ mẫu của backend:

| Ảnh | Dùng cho |
|---|---|
| `29A-123.45.jpg` | thẻ cư dân `E34B192A` (biển 1 dòng) |
| `30E-888.88.jpg` | thẻ cư dân `A18C339F` (biển vuông 2 dòng) |
| `29H-567.89.jpg` | thẻ khách `GUEST001` |
| `29H1-234.56.jpg` | biển xe máy 2 dòng |
| `51G-678.90.jpg` | "xe khác" – thử cảnh báo lệch biển số khi xe ra |
