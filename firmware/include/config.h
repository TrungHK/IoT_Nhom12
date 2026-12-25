#ifndef CONFIG_H
#define CONFIG_H

// Wi-Fi, tài khoản MQTT, khóa camera nằm trong secrets.h (không commit – repo đang công khai)
#if __has_include("secrets.h")
#include "secrets.h"
#else
#error "Chua co include/secrets.h: chep include/secrets.example.h thanh secrets.h roi dien Wi-Fi"
#endif

// ==========================================
// CẤU HÌNH MQTT BROKER (Cloud / Bridge Layer)
// ==========================================
#define MQTT_SERVER "broker.emqx.io" // Hoặc IP máy chủ / HiveMQ
#define MQTT_PORT 1883
#define MQTT_CLIENT_ID "ESP32_SmartParking_Node01"

// ==========================================
// THÔNG SỐ HOẠT ĐỘNG
// ==========================================
#define TOTAL_SLOTS 4
#define IR_OCCUPIED_LEVEL LOW // Đổi thành HIGH nếu OUT lên mức cao khi có xe
#define IR_SAMPLE_MS 50
#define IR_STABLE_SAMPLES 3 // Số lần đọc liên tiếp để xác nhận thay đổi
#define MQTT_REPORT_MS 2000
#define TELEMETRY_MS 15000      // Gửi tình trạng thiết bị (trang Trạng thái thiết bị trên web)
#define MQTT_BUFFER_SIZE 4096   // Đủ cho danh sách ~350 thẻ trong sync/cards
#define BARRIER_OPEN_ANGLE 90
#define BARRIER_CLOSE_ANGLE 0
#define BARRIER_HOLD_TIME 4000 // Giữ thanh chắn mở 4 giây

// ==========================================
// NÚT BẤM DỰ PHÒNG (MỞ BARRIER TRỰC TIẾP)
// ==========================================
#define BTN_ACTIVE_LEVEL LOW   // Đổi sang HIGH nếu nút kéo lên 3.3V khi bấm
#define BTN_DEBOUNCE_MS 50

// ==========================================
// GỌI CAMERA QUA LAN KHI MẤT MQTT
// ==========================================
// Có MQTT: backend tự ra lệnh chụp (smartparking/cmd/capture), ESP32 chính không cần làm gì.
// Mất MQTT mà vẫn muốn có ảnh thì điền địa chỉ 2 camera; để trống = không gọi.
#define CAM_ENTRY_URL ""       // Ví dụ: "http://192.168.1.101/capture"
#define CAM_EXIT_URL ""        // Ví dụ: "http://192.168.1.102/capture"
#define CAM_HTTP_TIMEOUT_MS 800

#endif // CONFIG_H
