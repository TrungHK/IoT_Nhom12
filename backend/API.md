# Backend – Smart Parking (Nhóm 12)

Node.js + Express. Nhận dữ liệu ESP32 qua MQTT, lưu Firebase Realtime Database, cung cấp REST API cho web.

```
ESP32 ──MQTT──► bridgeService ──► Firebase RTDB ◄── REST API (/api) ◄── Frontend
      ◄─ cmd/barrier, rfid/result ─┘
```

## Chạy

```bash
cd backend
npm install        # hoặc: pnpm install – node_modules không có trên git, mỗi máy tự cài
npm start          # hoặc: npm run dev (tự khởi động lại khi sửa code)
npm test           # 17 kiểm thử, không cần Firebase/MQTT
```

- **Không có `serviceAccountKey.json`** → backend dùng CSDL tạm trong RAM có sẵn dữ liệu mẫu (3 thẻ, 3 tài khoản demo).
  Đủ để làm frontend và demo; dữ liệu mất khi tắt server. `GET /health` cho biết đang dùng `memory` hay `firebase`.
- **Firebase của nhóm đã có sẵn:** dự án `smart-parking-nhom12`, database ở Singapore, đã đẩy rules, nạp dữ liệu mẫu và bật Email/Password
  (`firebase.json`, `.firebaserc` ở thư mục gốc). Mỗi máy chỉ cần bước 5 (file key, xin chủ dự án gửi riêng, không qua git)
  và bước 6 (Web API Key). Sửa rules xong thì chạy `npx firebase-tools deploy --only database` ở thư mục gốc.
- **Dựng Firebase từ đầu** (chỉ khi làm dự án mới):
  1. Firebase Console → tạo Realtime Database → chép đúng URL của database vào `FIREBASE_DATABASE_URL` trong `.env`
     (database ở Singapore có dạng `https://<tên>-default-rtdb.asia-southeast1.firebasedatabase.app`).
  2. Realtime Database → Rules: dán nội dung [`cloud/database.rules.json`](../cloud/database.rules.json). Rules chặn mọi truy cập
     trực tiếp, chỉ backend (Admin SDK) đọc/ghi được – web và ESP32 luôn đi qua REST API / MQTT.
  3. (Tùy chọn) Realtime Database → ⋮ → Import JSON: [`cloud/initial_data.json`](../cloud/initial_data.json) để có 3 thẻ mẫu.
  4. Authentication → Sign-in method → bật **Email/Password**.
  5. Project settings → Service accounts → Generate new private key → lưu thành `backend/serviceAccountKey.json`
     (đã có trong `.gitignore`, không commit).
  6. Frontend: Project settings → General → Web API Key → ghi vào `frontend/.env.local` (`VITE_FIREBASE_API_KEY=...`).
- **Tạo tài khoản quản trị đầu tiên (Firebase):** tạo user trong Firebase Console → Authentication, chép UID,
  rồi thêm vào Realtime Database nút `parking/users/<UID>` = `{ "email": "...", "fullName": "...", "role": "admin", "status": "active" }`.
  Các tài khoản sau tạo trên web (UC14).

Biến môi trường: xem [.env.example](.env.example).

## Đăng nhập (UC01)

Mọi API `/api/*` cần header `Authorization: Bearer <token>`:

- **Firebase ID token**: frontend đăng nhập bằng Firebase Auth (email/mật khẩu) rồi gửi `user.getIdToken()`.
- **Token demo** `demo-token-manager` / `demo-token-staff` / `demo-token-admin`: chỉ chấp nhận khi `NODE_ENV` khác `production`
  (hoặc `DEMO_LOGIN=true`).

Vai trò lấy từ `parking/users/{uid}`. Tài khoản bị khóa (`status: "locked"`) nhận lỗi 403.
Mọi phản hồi có dạng `{ "success": true, "data": ... }` hoặc `{ "success": false, "message": "..." }` (thông báo tiếng Việt).

## REST API

| Phương thức & đường dẫn | Vai trò | UC | Ghi chú |
|---|---|---|---|
| `GET /health` | (không cần) | | `{ status, database, mqttConnected }` |
| `GET /api/auth/me` | tất cả | 01 | Thông tin tài khoản đang đăng nhập |
| `GET /api/parking/status` | manager, staff | 02–04 | `{ availableSlots, totalSlots, slots: [{ id, isOccupied, distance }], updatedAt }` |
| `GET /api/parking/logs` | manager, staff | 05 | Query: `page`, `limit` (≤100), `gate` (entry/exit), `q` (UID/biển số/chủ xe), `from`, `to` (ms) |
| `POST /api/parking/verify` | staff | 10, 11 | Body `{ gate, uid }`. Xác thực thẻ như khi quẹt ở cổng; hợp lệ thì ghi lịch sử và mở cổng |
| `POST /api/parking/barrier` | staff | 11 | Body `{ gate, action: "OPEN"\|"CLOSE", licensePlate?, note? }`. Mở thủ công được ghi lịch sử |
| `GET /api/devices` | staff | 12 | Tình trạng ESP32: `esp32Online`, `mqttConnected`, `ipAddress`, `wifiRssi`, `rfidEntryStatus`... |
| `GET /api/cards` | manager, staff | 06, 08 | Object theo UID: `{ "E34B192A": { uid, cardType, ownerName, ... } }` |
| `POST /api/cards` | manager, staff | 07, 09 | Thêm/cập nhật thẻ. Body `{ uid, cardType: "resident"\|"guest", ownerName, licensePlate, phone, apartment, status, expiresAt? }`. Nhân viên chỉ cấp được thẻ khách |
| `PATCH /api/cards/:uid/toggle` | manager | 06, 08 | Khóa ↔ mở khóa (thẻ khách đã thu hồi → kích hoạt lại) |
| `DELETE /api/cards/:uid` | manager | 06, 08 | Xóa thẻ |
| `GET /api/reports/summary` | manager | 13 | Query `from`, `to` (ms, mặc định 30 ngày). Trả `traffic` (có `avgDurationMs`: thời gian gửi trung bình), `cards`, `occupancy`, `daily`, `hourly` |
| `GET /api/users` | admin | 14 | Danh sách tài khoản |
| `POST /api/users` | admin | 14, 15 | Body `{ fullName, email, password (≥8), role }` |
| `PATCH /api/users/:uid` | admin | 14, 15 | Body có thể gồm `fullName`, `role` (admin/manager/staff), `status` (active/locked). Không tự khóa/tự hạ quyền |
| `DELETE /api/users/:uid` | admin | 14 | Không tự xóa chính mình |

Vai trò theo sơ đồ Use Case: **quản lý** UC01–09, UC13 · **nhân viên** UC01–05, UC09–12 · **quản trị viên** UC01, UC14–15.

### Quy tắc qua cổng (UC10, UC11)

| Cổng | Điều kiện | `reason` | `message` |
|---|---|---|---|
| vào/ra | Thẻ không có trong hệ thống | `NOT_REGISTERED` | Thẻ chưa đăng ký |
| vào | Thẻ bị khóa | `BLOCKED` | Thẻ đang bị khóa |
| vào | Thẻ khách đã thu hồi | `RETURNED` | Thẻ khách đã thu hồi |
| vào | Thẻ khách quá `expiresAt` (mặc định 23:59 ngày cấp) | `EXPIRED` | Thẻ khách đã hết hạn |
| vào | Xe của thẻ đang ở trong bãi | `ALREADY_INSIDE` | Xe đã ở trong bãi |
| vào | Hết chỗ (theo cảm biến) | `PARKING_FULL` | Bãi đã hết chỗ |
| ra | Thẻ không có lượt vào | `NOT_INSIDE` | Không có lượt vào tương ứng |
| vào | Hợp lệ | `OK_ENTRY` | Mời xe vào |
| ra | Xe đang trong bãi (kể cả thẻ vừa bị khóa) | `OK_EXIT` | Mời xe ra |

Khi xe ra: lịch sử có `durationMs` (thời gian gửi xe); **thẻ khách tự chuyển sang `returned`** (thu hồi).

## MQTT – giao tiếp với ESP32

Broker và tiền tố topic lấy từ `.env` (`MQTT_BROKER_URL`, `MQTT_TOPIC_PREFIX`, mặc định `smartparking`) – phải giống `firmware/include/mqtt_topics.h`.
Broker công cộng (`broker.emqx.io`) ai cũng gửi được tin: nên đổi tiền tố thành tên riêng của nhóm ở cả hai phía.

| Topic | Chiều | Payload |
|---|---|---|
| `smartparking/status` | ESP32 → backend | `{ "available": 2, "total": 4, "slots": [{ "id": 1, "isOccupied": true, "distance": 8.4 }] }` (mỗi 2 s; dùng luôn làm tín hiệu online) |
| `smartparking/rfid/event` | ESP32 → backend | `{ "gate": "entry", "uid": "E34B192A" }` |
| `smartparking/telemetry` | ESP32 → backend | `{ "ipAddress", "wifiRssi", "uptime", "rfidEntryStatus", "rfidExitStatus", "lcdStatus", "entryBarrier", "exitBarrier" }` (tùy chọn, gửi trường nào lưu trường đó) |
| `smartparking/rfid/result` | backend → ESP32 | `{ "gate", "uid", "allowed": true, "reason": "OK_ENTRY", "message": "Mời xe vào" }` |
| `smartparking/cmd/barrier` | backend → ESP32 | `{ "gate": "entry", "action": "OPEN", "by": "..." }` – khi thẻ hợp lệ hoặc nhân viên mở thủ công |
| `smartparking/sync/cards` | backend → ESP32 | `{ "count": 2, "uids": ["E34B192A", ...], "updatedAt" }` – retained, gửi lại khi danh sách thẻ đổi |

**Lưu ý cho firmware:**

1. Khi quẹt thẻ, ESP32 chỉ gửi `rfid/event`, **không tự mở cổng**. Backend kiểm tra thẻ rồi gửi `cmd/barrier` `OPEN`
   (firmware hiện tại đã xử lý lệnh này) và `rfid/result` để hiển thị LCD.
2. LCD 16x2 không hiện được tiếng Việt có dấu: dùng `reason` để chọn câu hiển thị.
3. Tùy chọn: lưu `sync/cards` vào bộ nhớ để tự quyết khi mất kết nối backend.
4. Backend bỏ qua lần quẹt lặp cùng thẻ, cùng cổng trong 3 giây.

Thử không cần phần cứng (backend đang chạy, cùng broker):

```bash
npm run esp32 -- status 1,0,0,1     # 4 ô, ô 1 và 4 có xe
npm run esp32 -- in E34B192A        # quẹt thẻ cổng vào, in kết quả và lệnh mở cổng
npm run esp32 -- out E34B192A
npm run esp32 -- telemetry
```

## Dữ liệu trên Firebase Realtime Database

```
parking/
  status            { availableSlots, totalSlots, slots[], updatedAt }        ← ESP32
  device            { lastSeen, ipAddress, wifiRssi, rfidEntryStatus, ... }   ← ESP32
  cards/{UID}       { uid, cardType, ownerName, licensePlate, phone, apartment,
                      status: active|blocked|returned, expiresAt, inside, lastEntryAt, lastExitAt, ... }
  logs/{pushId}     { gate, uid, action: IN|OUT, result: SUCCESS|DENIED, reason, message, cardType,
                      ownerName, licensePlate, durationMs, source: rfid|web|manual, by, timestamp }
  users/{uid}       { email, fullName, role: admin|manager|staff, status: active|locked, ... }
  auditLogs/{id}    { actorUid, actorEmail, action, target, details, timestamp }
```

## Cấu trúc thư mục

```
src/
  server.js                 khởi động: CSDL → MQTT → REST API
  app.js                    Express, /health, xử lý lỗi
  routes.js                 toàn bộ API + phân quyền
  middleware/auth.js        xác thực token, kiểm tra vai trò
  controllers/              parking (UC02–05, 10–12), card (UC06–09), report (UC13), user (UC14–15)
  services/parkingService.js  quy tắc qua cổng, ghi lịch sử, whitelist
  services/bridgeService.js   nhận tin MQTT từ ESP32
  config/                   firebase.js, mqtt.js, memoryDb.js (CSDL trong RAM), sampleData.js
  utils.js                  hàm dùng chung
test/                       npm test
scripts/fake-esp32.js       giả lập ESP32
```
