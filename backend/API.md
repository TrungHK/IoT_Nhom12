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
npm test           # 35 kiểm thử, không cần Firebase/MQTT/OCR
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
| `GET /api/parking/status` | manager, staff | 02–04 | `{ availableSlots, totalSlots, slots: [{ id, isOccupied }], updatedAt }` |
| `GET /api/parking/logs` | manager, staff | 05 | Query: `page`, `limit` (≤100), `gate` (entry/exit), `q` (UID/biển số/chủ xe), `from`, `to` (ms), `plateCheck` (VD `MISMATCH`) |
| `POST /api/parking/verify` | staff | 10, 11 | Body `{ gate, uid, skipPlateCheck? }`. Xác thực thẻ như khi quẹt ở cổng; hợp lệ thì ghi lịch sử và mở cổng. `skipPlateCheck: true` = nhân viên đã đối chiếu xe sau cảnh báo lệch biển số |
| `POST /api/parking/barrier` | staff | 11 | Body `{ gate, action: "OPEN"\|"CLOSE", licensePlate?, note? }`. Mở thủ công được ghi lịch sử |
| `GET /api/devices` | staff | 12 | Tình trạng ESP32: `esp32Online`, `mqttConnected`, `ipAddress`, `wifiRssi`, `rfidEntryStatus`...; camera: `cameras.entry/exit { online, ipAddress, wifiRssi, lastSnapshotAt }`, `ocrOnline` |
| `POST /api/camera/:gate/snapshot` | ESP32-CAM (header `X-Camera-Key`) | | Thân request là ảnh JPEG, query `requestId` lấy từ lệnh chụp. Xem phần Camera biển số |
| `GET /api/camera/snapshots/:id` | manager, staff | | Ảnh JPEG đã chụp (`id` lấy từ `snapshot` / `entrySnapshot` trong lịch sử) |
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
| ra | Cổng có camera, biển chụp lúc ra khác hẳn biển lúc vào | `PLATE_MISMATCH` | Biển số xe ra khác lúc vào |
| ra | Xe đang bị giữ vì lệch biển, quẹt lại mà camera chưa đọc ra biển khớp (che biển, ảnh mờ, camera/OCR lỗi) | `PLATE_HOLD` | Xe đang bị giữ, chờ nhân viên kiểm tra |

Khi xe ra: lịch sử có `durationMs` (thời gian gửi xe); **thẻ khách tự chuyển sang `returned`** (thu hồi).

## Camera biển số (ESP32-CAM + OCR)

Mỗi cổng một ESP32-S3 CAM (`firmware/`, cấu hình `cam-entry` / `cam-exit`; board AI-Thinker cũ: [`camera-firmware/`](../camera-firmware/README.md)), đọc biển số bằng dịch vụ OCR
([`ocr-service/`](../ocr-service/README.md), EasyOCR chạy trên máy chạy backend).

```
Quẹt thẻ hợp lệ ─► backend ──MQTT cmd/capture { gate, requestId }──► ESP32-CAM cổng đó
                     ▲                                                   │ chụp JPEG
                     └──── HTTP POST /api/camera/:gate/snapshot ◄─────────┘
                     │ lưu ảnh lên Firebase (base64) ─► ocr-service ─► src/plate.js ghép thành biển số VN
                     ▼
   cổng vào: lưu biển vào thẻ (entryPlate), so với biển đăng ký (chỉ ghi chú)
   cổng ra:  so với entryPlate ─► khớp: mở cổng · khác hẳn: PLATE_MISMATCH, không mở, giữ xe, web báo nhân viên
```

- Chỉ cổng có **camera online** (gửi `camera/status` trong 45 giây gần nhất) mới chụp. Không có camera thì mọi thứ chạy như cũ.
- Chậm thêm khoảng 2–4 giây mỗi lượt (chụp + gửi ảnh + OCR trên CPU laptop).
- `src/plate.js` sửa lỗi OCR hay gặp theo vị trí trên biển VN (2 số tỉnh, chữ sê-ri, các số), ghép biển 2 dòng,
  bỏ chữ khác trong ảnh. Thử trên 37 ảnh biển số tự tạo (800x600, có nghiêng, mờ, nhiễu): đọc đúng 37/37.
  Ảnh thật sẽ kém hơn: đặt camera thẳng, gần biển số, đủ sáng.
- Ảnh lưu trên Firebase ở `parking/snapshots/{id}` dạng base64 (khoảng 20–120 KB mỗi ảnh), tự xóa sau `SNAPSHOT_KEEP_DAYS` ngày.
  Rules chặn đọc trực tiếp, web xem ảnh qua `GET /api/camera/snapshots/:id`. Không có Firebase thì ảnh nằm trong RAM.
- Ảnh bị lật ngang (chữ ngược như soi gương): sửa ở camera bằng `CAM_HMIRROR` trong `firmware/include/cam_config.h`.
  Nếu ảnh gốc không ra biển số, backend tự lật lại đọc thêm một lần, nhưng ảnh lưu trên web vẫn ngược.
- Lệch **1 ký tự** coi là gần khớp (`SIMILAR`, thường do OCR đọc sai) nên vẫn cho ra; lệch từ 2 ký tự mới chặn.
- Ảnh mờ, camera không gửi ảnh, OCR tắt hoặc quá chậm → **vẫn cho xe ra**, ghi chú vào lịch sử để kiểm tra sau
  (không để hỏng camera làm kẹt cổng).
- Xe bị chặn vì lệch biển thì thẻ được đánh dấu **giữ xe** (`plateHold`): quẹt lại chỉ ra được khi camera đọc ra biển
  khớp lúc vào. Che biển, ảnh mờ, camera/OCR lỗi lúc đó đều bị từ chối (`PLATE_HOLD`) – không lách được bằng cách quẹt lại.
- Xe bị giữ: trang *Vận hành cổng* hiện ảnh lúc vào/lúc ra cho tới khi xử lý xong; nhân viên đối chiếu rồi bấm cho ra (`skipPlateCheck`).
- Trong lúc chờ camera, quẹt lại cùng thẻ bị bỏ qua (trên web báo 409) để không ghi hai lượt.

`plateCheck` trong lịch sử:

| Giá trị | Nghĩa |
|---|---|
| `MATCH` / `SIMILAR` / `MISMATCH` | Khớp / lệch 1 ký tự / khác hẳn (cổng vào: so với biển đăng ký của thẻ; cổng ra: so với biển lúc vào) |
| `UNREADABLE` | Có ảnh nhưng không đọc ra biển số |
| `NO_REFERENCE` | Không có biển để so (thẻ chưa đăng ký biển, hoặc lúc vào không đọc được) |
| `NO_IMAGE` / `OCR_OFFLINE` | Camera không gửi ảnh kịp `CAMERA_TIMEOUT_MS` / dịch vụ OCR không chạy hoặc đọc quá `OCR_TIMEOUT_MS` |
| `OVERRIDDEN` | Nhân viên đã đối chiếu và cho xe ra |

Thử không cần ESP32-CAM (backend + `ocr-service` đang chạy, cùng broker):

```bash
npm run camera -- --entry ../ocr-service/samples/29A-123.45.jpg --exit ../ocr-service/samples/29A-123.45.jpg
npm run esp32 -- in E34B192A     # vào: chụp, đọc ra 29A-123.45, khớp biển đăng ký
npm run esp32 -- out E34B192A    # ra: cùng biển → mở cổng
# trong cửa sổ camera giả gõ:  exit ../ocr-service/samples/51G-678.90.jpg   rồi vào/ra lại → bị chặn vì lệch biển
```

## MQTT – giao tiếp với ESP32

Broker và tiền tố topic lấy từ `.env` (`MQTT_BROKER_URL`, `MQTT_TOPIC_PREFIX`, mặc định `smartparking`) – phải giống `firmware/include/mqtt_topics.h`.
Broker công cộng (`broker.emqx.io`) ai cũng gửi được tin: nên đổi tiền tố thành tên riêng của nhóm ở cả hai phía.

| Topic | Chiều | Payload |
|---|---|---|
| `smartparking/status` | ESP32 → backend | `{ "available": 2, "total": 4, "slots": [{ "id": 1, "isOccupied": true }] }` (mỗi 2 s; dùng luôn làm tín hiệu online) |
| `smartparking/rfid/event` | ESP32 → backend | `{ "gate": "entry", "uid": "E34B192A" }` |
| `smartparking/barrier/event` | ESP32 → backend | `{ "gate": "entry", "action": "OPEN", "source": "button" }` – nhân viên bấm nút ở cổng; backend ghi lịch sử, chụp ảnh nếu có camera |
| `smartparking/telemetry` | ESP32 → backend | `{ "ipAddress", "wifiRssi", "uptime", "rfidEntryStatus", "rfidExitStatus", "lcdStatus", "entryBarrier", "exitBarrier" }` mỗi 15 s (gửi trường nào lưu trường đó) |
| `smartparking/rfid/result` | backend → ESP32 | `{ "gate", "uid", "allowed": true, "reason": "OK_ENTRY", "message": "Mời xe vào", "plate"? }` (`plate` = biển camera đọc được, VD `"29A-123.45"`) |
| `smartparking/cmd/barrier` | backend → ESP32 | `{ "gate": "entry", "action": "OPEN", "by": "..." }` – khi thẻ hợp lệ hoặc nhân viên mở thủ công |
| `smartparking/sync/cards` | backend → ESP32 | `{ "count": 2, "uids": ["E34B192A", ...], "updatedAt" }` – retained, gửi lại khi danh sách thẻ đổi |
| `smartparking/cmd/capture` | backend → ESP32-CAM | `{ "gate": "exit", "requestId": "a1b2c3d4" }` – camera cổng đó chụp và gửi ảnh |
| `smartparking/camera/status` | ESP32-CAM → backend | `{ "gate", "ipAddress", "wifiRssi", "uptime", "cameraReady"? }` mỗi 10–15 s (tín hiệu online của camera; `cameraReady: false` = cảm biến ảnh lỗi, coi như offline) |

**Lưu ý cho firmware:**

1. Khi quẹt thẻ, ESP32 chỉ gửi `rfid/event`, **không tự mở cổng**. Backend kiểm tra thẻ rồi gửi `cmd/barrier` `OPEN`.
   Nút bấm ở cổng thì mở ngay tại chỗ.
2. Mất Wi-Fi/MQTT: ESP32 tự quyết theo danh sách `sync/cards` nhận lần cuối (lưu trong RAM, khởi động lại lúc mất mạng thì trống).
   Lượt qua cổng lúc đó không có trong lịch sử, nên xe vào lúc mất mạng khi ra sẽ báo `NOT_INSIDE`: nhân viên mở thủ công.
3. LCD 16x2 không hiện được tiếng Việt có dấu: dùng `reason` để chọn câu hiển thị (firmware chưa hiển thị).
4. Backend bỏ qua lần quẹt lặp cùng thẻ, cùng cổng trong 3 giây.

Thử không cần phần cứng (backend đang chạy, cùng broker):

```bash
npm run esp32 -- status 1,0,0,1     # 4 ô, ô 1 và 4 có xe
npm run esp32 -- button entry       # bấm nút mở cổng tại chỗ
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
                      status: active|blocked|returned, expiresAt, inside, lastEntryAt, lastExitAt,
                      entryPlate, entrySnapshot (biển + ảnh lúc vào của lượt đang gửi),
                      plateHold { at, plate, snapshot } (xe đang bị giữ vì lệch biển), ... }
  logs/{pushId}     { gate, uid, action: IN|OUT, result: SUCCESS|DENIED, reason, message, cardType,
                      ownerName, licensePlate, durationMs, source: rfid|web|manual, by, timestamp,
                      plate, plateConfidence, plateText, snapshot, plateCheck, expectedPlate, entrySnapshot }  ← có camera
  snapshots/{id}    { gate, takenAt, contentType, size, imageBase64 }        ← ảnh biển số
  cameras/{gate}    { lastSeen, ipAddress, wifiRssi, uptime, lastSnapshot, lastSnapshotAt }  ← ESP32-CAM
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
  services/parkingService.js  quy tắc qua cổng, so biển số, ghi lịch sử, whitelist
  services/bridgeService.js   nhận tin MQTT từ ESP32 và ESP32-CAM
  services/cameraService.js   lệnh chụp, lưu ảnh, gọi OCR, dọn ảnh cũ
  controllers/cameraController.js  nhận ảnh từ ESP32-CAM, trả ảnh cho web
  plate.js                  đọc / chuẩn hóa / so sánh biển số Việt Nam
  config/                   firebase.js, mqtt.js, memoryDb.js (CSDL trong RAM), sampleData.js
  utils.js                  hàm dùng chung
test/                       npm test
scripts/fake-esp32.js       giả lập ESP32
scripts/fake-camera.js      giả lập 2 ESP32-CAM (gửi ảnh mẫu)
```
