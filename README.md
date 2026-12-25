# HỆ THỐNG BÃI ĐỖ XE THÔNG MINH IOT (SMART PARKING SYSTEM)

Dự án IoT hoàn chỉnh theo mô hình kiến trúc **4 lớp tiêu chuẩn**, kết hợp **ESP32**, **Node.js Backend**, **Firebase Realtime Database** và **React Dashboard**.

---

## 📂 CẤU TRÚC THƯ MỤC DỰ ÁN

```text
IoT_Nhom12/
├── firmware/                 # [LỚP 1] Firmware ESP32-S3 chính + 2 ESP32-S3 CAM (PlatformIO C++)
│   ├── platformio.ini        # 4 cấu hình: esp32-s3-devkitc-1, sensor-test, cam-entry, cam-exit
│   ├── include/
│   │   ├── config.h          # MQTT Broker, cảm biến, thời gian mở cổng
│   │   ├── secrets.example.h # Mẫu Wi-Fi + khóa camera (chép thành secrets.h, không commit)
│   │   ├── cam_config.h      # Địa chỉ backend, chiều ảnh, chân của ESP32-S3 CAM
│   │   ├── pinout.h          # Bảng phân bổ chân GPIO, SPI, I2C, PWM
│   │   └── mqtt_topics.h     # Định nghĩa các MQTT topics
│   └── src/
│       ├── main.cpp          # Vòng lặp chính, quét cảm biến, quẹt thẻ, MQTT
│       └── cam_main.cpp      # Camera: nhận lệnh chụp qua MQTT, gửi ảnh JPEG lên backend
│
├── camera-firmware/          # [LỚP 1] Bản thay thế cho board ESP32-CAM AI-Thinker (nếu không dùng ESP32-S3 CAM)
│   ├── include/camera_config.h  # Cổng của camera, địa chỉ backend, kích thước ảnh
│   ├── include/secrets.example.h # Mẫu Wi-Fi + khóa camera (chép thành secrets.h, không commit)
│   └── src/main.cpp          # Nhận lệnh chụp qua MQTT, gửi ảnh JPEG lên backend
│
├── ocr-service/              # Dịch vụ OCR (Python + EasyOCR) đọc chữ trên ảnh biển số
│   ├── app.py                # POST /ocr, GET /health (cổng 8000)
│   └── samples/              # Ảnh biển số mẫu để thử khi chưa có camera
│
├── backend/                  # [LỚP 3] Backend Node.js (MQTT Bridge & Firebase Admin)
│   ├── API.md                # Danh sách REST API, MQTT và hướng dẫn nối Firebase
│   ├── package.json          # Thư viện: mỗi máy tự cài (npm ci / pnpm install)
│   ├── .env                  # Cấu hình chung của nhóm (không chứa bí mật)
│   ├── .env.example          # Giải thích từng biến môi trường
│   ├── serviceAccountKey.json.example
│   ├── scripts/fake-esp32.js # Giả lập ESP32 qua MQTT khi chưa có mạch (npm run esp32)
│   ├── test/                 # Kiểm thử (npm test)
│   └── src/
│       ├── server.js         # Khởi động server
│       ├── app.js            # Express app
│       ├── routes.js         # Định tuyến REST API theo vai trò
│       ├── middleware/       # Xác thực token & phân quyền
│       ├── config/           # Firebase (hoặc CSDL tạm trong RAM) & MQTT
│       ├── services/         # Cầu nối MQTT <-> Firebase, xác thực thẻ qua cổng
│       └── controllers/      # API bãi xe, thẻ RFID, báo cáo, tài khoản
│
├── frontend/                 # [LỚP 4] Ứng dụng Web React (Vite + CSS thuần)
│   ├── package.json
│   ├── vite.config.js        # Cổng 3000, chuyển tiếp /api sang backend (cổng 5000)
│   ├── .env.example          # Mẫu cho .env.local (VITE_FIREBASE_API_KEY)
│   └── src/
│       ├── App.jsx           # Khung trang, chọn trang theo vai trò
│       ├── context/          # Đăng nhập (AuthContext) & dữ liệu bãi xe (ParkingContext)
│       ├── services/         # Gọi REST API backend, đăng nhập Firebase Auth
│       ├── pages/            # Các trang theo use case: tổng quan, lịch sử, thẻ, cổng, thiết bị, báo cáo, tài khoản...
│       ├── components/       # Sidebar, Topbar, bảng lịch sử, biểu đồ
│       └── utils/            # Định dạng ngày giờ, ma trận phân quyền
│
├── cloud/                    # Cấu hình Cloud Firebase
│   ├── database.rules.json   # Security Rules: chỉ backend được đọc/ghi
│   └── initial_data.json     # Dữ liệu khởi tạo mẫu (trạng thái bãi + 3 thẻ)
│
├── docs/                     # Tài liệu kỹ thuật chi tiết
│   ├── ARCHITECTURE.md       # Giải thích chi tiết mô hình 4 lớp
│   ├── PINOUT_DIAGRAM.md     # Sơ đồ và phân bổ chân GPIO ESP32
│   └── MQTT_TOPICS.md        # Chuẩn đặc tả Topic MQTT
│
└── README.md
```

---

## 🚀 HƯỚNG DẪN CÀI ĐẶT & CHẠY DỰ ÁN

### 1. Nạp Firmware ESP32 (Lớp Thiết bị)
1. Cài đặt tiện ích mở rộng **PlatformIO IDE** trong VS Code.
2. Mở thư mục `firmware/`.
3. Chép `include/secrets.example.h` thành `include/secrets.h` rồi điền Wi-Fi:
   ```cpp
   #define WIFI_SSID     "Ten_Wifi_Cua_Ban"
   #define WIFI_PASSWORD "Mat_Khau_Wifi"
   ```
   Repo đang để công khai: `secrets.h` đã có trong `.gitignore`, đừng ghi mật khẩu thật vào file khác.
4. Đấu nối phần cứng theo hướng dẫn trong [docs/PINOUT_DIAGRAM.md](docs/PINOUT_DIAGRAM.md).
5. Chọn cấu hình `esp32-s3-devkitc-1`, bấm **Build** và **Upload**. Kiểm tra dây khi chưa có mạng: dùng `sensor-test`.
6. Camera: sửa `BACKEND_URL` trong `include/cam_config.h` thành IP máy chạy backend, rồi nạp `cam-entry` cho camera cổng vào
   và `cam-exit` cho camera cổng ra. Mở `http://<IP camera>/snapshot`: chữ bị ngược thì đổi `CAM_HMIRROR`.

---

### 2. Cấu hình & Chạy Backend Node.js (Lớp Server/Bridge)
1. Chuyển vào thư mục backend và cài thư viện (`node_modules` không có trên git, mỗi máy tự cài):
   ```bash
   cd backend
   npm ci            # hoặc: pnpm install
   ```
2. File `.env` đã có sẵn cấu hình chung của nhóm (giải thích từng biến trong `.env.example`).
3. Đặt file `serviceAccountKey.json` (xin người quản lý dự án Firebase gửi riêng, **không commit**) vào thư mục `backend/`.
   Chưa có file này thì backend vẫn chạy được với CSDL tạm trong RAM và tài khoản demo.
4. Chạy backend:
   ```bash
   npm run dev
   ```
Chi tiết API, MQTT và cách nối Firebase: xem [backend/API.md](backend/API.md).

---

### 3. Cấu hình & Chạy Frontend React (Lớp Ứng dụng)
1. Chuyển vào thư mục frontend:
   ```bash
   cd frontend
   npm ci
   ```
2. (Tùy chọn) Đăng nhập bằng tài khoản Firebase: tạo `frontend/.env.local` (không commit) và điền `VITE_FIREBASE_API_KEY`
   (Firebase Console → Project settings → Web API Key):
   ```bash
   cp .env.example .env.local
   ```
   Bỏ qua bước này thì vẫn đăng nhập được bằng tài khoản demo (mật khẩu `123456`) khi backend chạy ở chế độ phát triển.
3. Khởi chạy giao diện phát triển:
   ```bash
   npm run dev
   ```
4. Mở trình duyệt tại địa chỉ Vite in ra, thường là `http://localhost:3000`
   (nếu cổng 3000 đang bận, Vite tự chuyển sang cổng khác).

`npm run build` tạo thư mục `frontend/dist/`; thư mục này không commit (đã có trong `.gitignore`).

---

### 4. Camera biển số (tùy chọn)
Chụp biển số khi xe vào và xe ra, đọc bằng OCR, so sánh 2 biển: khác nhau thì **không mở cổng ra** và báo nhân viên
trên trang *Vận hành cổng* (kèm ảnh lúc vào/lúc ra). Không có camera thì hệ thống vẫn chạy như cũ.
> Thanh chắn chỉ mở khi backend đồng ý (`cmd/barrier`), khi nhân viên bấm nút ở cổng, hoặc khi mất mạng mà thẻ có trong danh sách
> đã đồng bộ. Backend tắt thì quẹt thẻ không mở cổng: dùng nút bấm.
1. Chạy dịch vụ OCR trên máy chạy backend: xem [ocr-service/README.md](ocr-service/README.md).
2. Nạp ESP32-S3 CAM cho từng cổng (mục 1, bước 6). Dùng board ESP32-CAM AI-Thinker thì xem [camera-firmware/README.md](camera-firmware/README.md).
   Chưa có board thì thử bằng camera giả với ảnh mẫu: `npm run camera` trong `backend/`.
3. Luồng chi tiết và các trường hợp đặc biệt: mục *Camera biển số* trong [backend/API.md](backend/API.md).

---

## ⚡ TÍNH NĂNG CHÍNH ĐÃ TRIỂN KHAI
- [x] **Giám sát trực quan:** Sơ đồ 4 vị trí đỗ xe đổi màu xanh/đỏ thời gian thực.
- [x] **Nhận diện thẻ thông minh:** Quét thẻ RC522 tại 2 cổng (vào/ra), phân quyền hợp lệ, tự động nâng thanh chắn.
- [x] **Hiển thị tại chỗ:** LCD 16x2 đếm lùi số chỗ trống `Slots: X/4`.
- [x] **Điều khiển khẩn cấp:** Nút mở thanh chắn thủ công ngay trên Dashboard Web.
- [x] **Lịch sử chi tiết:** Ghi nhận nhật ký lượt xe vào ra theo từng giây.
- [x] **Camera biển số:** ESP32-S3 CAM chụp biển khi xe vào/ra, OCR đọc biển, xe ra khác biển lúc vào thì bị giữ lại chờ nhân viên kiểm tra.
