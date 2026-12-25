# Firmware ESP32-CAM – chụp biển số ở cổng

> Nhóm đang dùng ESP32-S3 CAM: nạp từ `firmware/` (cấu hình `cam-entry`, `cam-exit`). Thư mục này dành cho board AI-Thinker cũ, dùng chung giao thức với backend.

Mỗi cổng (vào, ra) một board **AI-Thinker ESP32-CAM** (camera OV2640). Camera chỉ chụp và gửi ảnh;
đọc biển số (OCR) và so biển vào/ra do backend + `ocr-service` làm. Xem mục *Camera biển số* trong `backend/API.md`.

```
backend ──MQTT smartparking/cmd/capture { gate, requestId }──► ESP32-CAM (đúng cổng)
backend ◄──HTTP POST /api/camera/<gate>/snapshot (ảnh JPEG)── ESP32-CAM
backend ◄──MQTT smartparking/camera/status (mỗi 15 giây)───── ESP32-CAM
```

## Phần cứng

- ESP32-CAM AI-Thinker + mạch nạp ESP32-CAM-MB (hoặc USB-TTL, nối GPIO0 xuống GND khi nạp).
- Nguồn **5V ≥ 2A** riêng: nguồn yếu làm board tự khởi động lại khi vừa bật Wi-Fi vừa chụp (lỗi "Brownout detector").
- Gắn camera ở cổng, **nhìn thẳng vào chỗ biển số dừng lại** khi xe quẹt thẻ, sao cho biển chiếm ≥ 1/4 chiều ngang ảnh.

## Cấu hình và nạp

1. Chép `include/secrets.example.h` thành `include/secrets.h`, điền Wi-Fi và `CAMERA_API_KEY`
   (giống `CAMERA_API_KEY` trong `backend/.env.local`). `secrets.h` đã có trong `.gitignore` – **không commit**.
2. Sửa `include/camera_config.h`:
   - `CAMERA_GATE`: `"entry"` cho camera cổng vào, `"exit"` cho camera cổng ra (nạp 2 lần, mỗi board một giá trị).
   - `BACKEND_URL`: IP máy chạy backend trong cùng mạng Wi-Fi (Windows: lệnh `ipconfig`), VD `http://192.168.1.10:5000`.
     Nếu camera không gửi được ảnh: mở cổng 5000 trên tường lửa Windows cho Node.js.
   - `TOPIC_PREFIX`, `MQTT_SERVER`: giống firmware chính và `backend/.env`.
3. Mở thư mục `camera-firmware/` bằng PlatformIO → **Build** → **Upload** → **Monitor** (115200).
   Thấy `ESP32-CAM cong entry san sang` và `Dang ket noi MQTT... OK` là xong.
4. Trên web, trang *Trạng thái thiết bị* hiện camera **Online** kèm IP.

## Thử

Quẹt thẻ hợp lệ ở cổng có camera: Serial Monitor in `Gui anh ... byte -> HTTP 201`, lịch sử trên web có biển số đọc được
và nút xem ảnh. Chưa có board thì dùng camera giả: `npm run camera` trong `backend/` (xem `backend/API.md`).

| Lỗi | Cách xử lý |
|---|---|
| `Khong khoi dong duoc camera` | Cắm lại cáp dẹt camera, kiểm tra đúng board AI-Thinker |
| `HTTP -1` | Sai `BACKEND_URL`, backend chưa chạy, hoặc tường lửa chặn cổng 5000 |
| `HTTP 401` | `CAMERA_API_KEY` ở camera và backend khác nhau |
| Biển số hay đọc sai | Đưa camera gần và thẳng hơn; bãi tối thì bật `USE_FLASH`; giảm `CAMERA_JPEG_QUALITY` (VD 10) cho ảnh nét hơn |
