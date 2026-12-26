#ifndef CAMERA_CONFIG_H
#define CAMERA_CONFIG_H

// ==========================================
// CẤU HÌNH TỪNG CON ESP32-CAM (sửa trước khi nạp)
// Wi-Fi, khóa camera, tài khoản MQTT nằm trong secrets.h (không commit)
// ==========================================

// Camera này đặt ở cổng nào: "entry" (cổng vào) hoặc "exit" (cổng ra)
#define CAMERA_GATE         "entry"

// Địa chỉ backend trong mạng LAN: IP máy chạy backend (cùng Wi-Fi với camera, xem bằng lệnh ipconfig)
#define BACKEND_URL         "http://192.168.1.10:5000"

// MQTT: giống firmware chính và backend/.env
#define MQTT_SERVER         "broker.emqx.io"
#define MQTT_PORT           1883
#define TOPIC_PREFIX        "smartparking"   // = MQTT_TOPIC_PREFIX trong backend/.env

// Ảnh: SVGA 800x600 khớp với dịch vụ OCR (OCR_MAX_SIDE=800). JPEG quality 10–15: số nhỏ = nét hơn, nặng hơn
#define CAMERA_FRAME_SIZE   FRAMESIZE_SVGA
#define CAMERA_JPEG_QUALITY 12

// Đèn flash (GPIO 4) bật lúc chụp – nên bật khi bãi tối, tắt nếu biển số bị lóa
#define USE_FLASH           false
// Lật ảnh nếu lắp camera ngược
#define CAMERA_VFLIP        false
#define CAMERA_HMIRROR      false

#define HEARTBEAT_INTERVAL    15000 // ms – backend coi camera mất kết nối nếu quá 45 giây không nhận được
#define STREAM_PORT           81    // cổng HTTP phát luồng MJPEG (/stream) để backend proxy lên web
#define STREAM_FRAME_DELAY_MS 120   // ~8 FPS để tiết kiệm Wi-Fi và không làm nóng ESP32-CAM

#endif // CAMERA_CONFIG_H
