#ifndef SECRETS_H
#define SECRETS_H

// Chép file này thành secrets.h (cùng thư mục) rồi điền thông tin thật.
// secrets.h đã có trong .gitignore – KHÔNG commit mật khẩu lên git (repo đang công khai).
// Dùng chung cho ESP32-S3 chính và 2 ESP32-S3 CAM.

#define WIFI_SSID       "Ten_Wifi"
#define WIFI_PASSWORD   "Mat_Khau_Wifi"

// Giống CAMERA_API_KEY trong backend/.env.local. Để trống nếu backend chưa đặt khóa (chỉ dùng khi chạy thử).
#define CAM_API_KEY     ""

// Tài khoản MQTT (để trống nếu dùng broker công cộng không cần đăng nhập)
#define MQTT_USER       ""
#define MQTT_PASSWORD   ""

#endif // SECRETS_H
