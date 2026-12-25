#ifndef CAM_CONFIG_H
#define CAM_CONFIG_H

// ==========================================
// CẤU HÌNH NODE ESP32-S3 CAM (CỔNG VÀO / CỔNG RA)
// ==========================================
#ifndef CAM_GATE
#define CAM_GATE "entry" // "entry" hoặc "exit" (được truyền từ platformio.ini)
#endif

#ifndef CAM_CLIENT_ID
#define CAM_CLIENT_ID "ESP32_S3_CAM_Entry"
#endif

// Địa chỉ server Node.js trong CÙNG mạng LAN với ESP32-S3 chính và 2 camera.
// Đổi IP này thành IP máy chạy backend (xem bằng ipconfig / hostname -I).
// Ảnh gửi tới <BACKEND_URL>/api/camera/<cổng>/snapshot?requestId=... (xem backend/API.md).
#ifndef BACKEND_URL
#define BACKEND_URL "http://172.20.10.2:5000"
#endif

// Tùy chọn IP tĩnh trong mạng LAN để ESP32-S3 chính gọi trực tiếp khi mất MQTT.
// Để CAM_USE_STATIC_IP = 0 nếu dùng DHCP từ router/hotspot.
#define CAM_USE_STATIC_IP 0
#define CAM_LOCAL_IP      192, 168, 1, 101
#define CAM_GATEWAY_IP    192, 168, 1, 1
#define CAM_SUBNET_MASK   255, 255, 255, 0
#define CAM_DNS_IP        8, 8, 8, 8

// Hàng đợi bộ đệm tạm ảnh JPEG:
// - Ưu tiên giữ trên PSRAM khi mạng ổn định để giảm ghi Flash.
// - Tự động lưu tạm (backup) xuống LittleFS trên Flash khi mất Wi-Fi/lỗi upload/đầy RAM
//   để không mất ảnh kể cả khi server tắt lâu hoặc camera khởi động lại.
#define CAM_QUEUE_MAX             4
#define CAM_BACKUP_DIR            "/queue"
#define CAM_BACKUP_MAX_FILES      40
#define CAM_BACKUP_MIN_FREE_BYTES (256UL * 1024UL) // Chừa trống tối thiểu 256 KB
#define CAM_UPLOAD_TIMEOUT_MS     5000
#define CAM_RETRY_MS              3000
#define CAM_HEARTBEAT_MS          10000

// Chất lượng & độ phân giải ảnh OV2640 (SVGA 800x600 hoặc VGA 640x480)
#define CAM_FRAME_SIZE         FRAMESIZE_VGA
#define CAM_JPEG_QUALITY       12   // 10-63 (số nhỏ = nét hơn, nặng hơn)

// Chiều ảnh. Module đang dùng cho ảnh bị lật ngang (chữ ngược như soi gương) nên bật HMIRROR.
// Mở http://<IP camera>/snapshot để kiểm tra: chữ vẫn ngược thì đổi CAM_HMIRROR, ảnh lộn đầu thì đổi CAM_VFLIP.
#define CAM_HMIRROR            1
#define CAM_VFLIP              0

// ==========================================
// CHỌN SƠ ĐỒ CHÂN MODULE CAMERA ESP32-S3
// ==========================================
// Mặc định: ESP32-S3-WROOM-1 CAM / Freenove ESP32-S3-CAM N16R8 (OV2640).
// Nếu dùng module khác (ví dụ XIAO ESP32S3 Sense), bỏ comment define tương ứng.
// #define CAM_BOARD_XIAO_S3_SENSE

#if defined(CAM_BOARD_XIAO_S3_SENSE)
#define PWDN_GPIO_NUM     -1
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM     10
#define SIOD_GPIO_NUM     40
#define SIOC_GPIO_NUM     39
#define Y9_GPIO_NUM       48
#define Y8_GPIO_NUM       11
#define Y7_GPIO_NUM       12
#define Y6_GPIO_NUM       14
#define Y5_GPIO_NUM       16
#define Y4_GPIO_NUM       18
#define Y3_GPIO_NUM       17
#define Y2_GPIO_NUM       15
#define VSYNC_GPIO_NUM    38
#define HREF_GPIO_NUM     47
#define PCLK_GPIO_NUM     13
#else
// ESP32-S3-WROOM-1 CAM / Freenove ESP32-S3-CAM (mặc định)
#define PWDN_GPIO_NUM     -1
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM     15
#define SIOD_GPIO_NUM      4
#define SIOC_GPIO_NUM      5
#define Y9_GPIO_NUM       16
#define Y8_GPIO_NUM       17
#define Y7_GPIO_NUM       18
#define Y6_GPIO_NUM       12
#define Y5_GPIO_NUM       10
#define Y4_GPIO_NUM        8
#define Y3_GPIO_NUM        9
#define Y2_GPIO_NUM       11
#define VSYNC_GPIO_NUM     6
#define HREF_GPIO_NUM      7
#define PCLK_GPIO_NUM     13
#endif

#endif // CAM_CONFIG_H

