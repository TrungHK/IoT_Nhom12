#ifndef CONFIG_H
#define CONFIG_H

// ==========================================
// CẤU HÌNH WI-FI (Gateway Layer)
// ==========================================
#define WIFI_SSID "iPhone"
#define WIFI_PASSWORD "55555555"

// ==========================================
// CẤU HÌNH MQTT BROKER (Cloud / Bridge Layer)
// ==========================================
#define MQTT_SERVER "broker.emqx.io" // Hoặc IP máy chủ / HiveMQ
#define MQTT_PORT 1883
#define MQTT_CLIENT_ID "ESP32_SmartParking_Node01"
#define MQTT_USER ""
#define MQTT_PASSWORD ""

// ==========================================
// THÔNG SỐ HOẠT ĐỘNG
// ==========================================
#define TOTAL_SLOTS 4
#define IR_OCCUPIED_LEVEL LOW // Đổi thành HIGH nếu OUT lên mức cao khi có xe
#define IR_SAMPLE_MS 50
#define IR_STABLE_SAMPLES 3 // Số lần đọc liên tiếp để xác nhận thay đổi
#define MQTT_REPORT_MS 2000
#define BARRIER_OPEN_ANGLE 90
#define BARRIER_CLOSE_ANGLE 0
#define BARRIER_HOLD_TIME 4000 // Giữ thanh chắn mở 4 giây

// ==========================================
// NÚT BẤM DỰ PHÒNG (MỞ BARRIER TRỰC TIẾP)
// ==========================================
#define BTN_ACTIVE_LEVEL LOW   // Đổi sang HIGH nếu nút kéo lên 3.3V khi bấm
#define BTN_DEBOUNCE_MS 50

// ==========================================
// CẤU HÌNH KÍCH CHỤP 2 CAMERA ESP32-S3 CAM (LAN)
// ==========================================
// Khi MQTT online, ESP32-S3 chính luôn publish topic smartparking/cmd/capture.
// Nếu muốn fallback gọi thẳng LAN khi mất MQTT, điền IP tĩnh/hostname của 2 CAM.
#define CAM_ENTRY_URL ""       // Ví dụ: "http://192.168.1.101/capture"
#define CAM_EXIT_URL ""        // Ví dụ: "http://192.168.1.102/capture"
#define CAM_API_KEY ""         // Để trống nếu không bật xác thực X-Camera-Key
#define CAM_HTTP_TIMEOUT_MS 800

#endif // CONFIG_H
