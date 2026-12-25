# ĐẶC TẢ GIAO THỨC MQTT (MQTT TOPIC SPECIFICATION)

Hệ thống sử dụng MQTT Broker (ví dụ: `broker.emqx.io` hoặc Mosquitto) làm trạm trung chuyển dữ liệu tốc độ cao giữa ESP32 và Node.js Backend Bridge.

---

## 1. ESP32 -> Cloud (Publish)

### 1.1. Cập nhật trạng thái bãi đỗ
- **Topic:** `smartparking/status`
- **Tần suất:** Mỗi 2 giây hoặc ngay khi có thay đổi trạng thái chiếm chỗ.
- **Payload mẫu (JSON):**
```json
{
  "available": 3,
  "total": 4,
  "slots": [
    { "id": 1, "isOccupied": true },
    { "id": 2, "isOccupied": false },
    { "id": 3, "isOccupied": false },
    { "id": 4, "isOccupied": false }
  ]
}
```

### 1.2. Sự kiện quẹt thẻ RFID
- **Topic:** `smartparking/rfid/event`
- **Tần suất:** Ngay khi phát hiện thẻ tại đầu đọc vào hoặc ra.
- **Payload mẫu (JSON):**
```json
{
  "gate": "entry",
  "uid": "E34B192A",
  "timestamp": 128450
}
```

### 1.3. Mở cổng bằng nút bấm
- **Topic:** `smartparking/barrier/event`
- **Tần suất:** Khi nhân viên bấm nút ở cổng (thanh chắn đã mở tại chỗ, backend ghi lịch sử và chụp ảnh).
```json
{ "gate": "entry", "action": "OPEN", "source": "button" }
```

### 1.4. Tình trạng thiết bị
- **Topic:** `smartparking/telemetry` (mỗi 15 giây và khi thanh chắn đổi trạng thái)
```json
{ "ipAddress": "192.168.1.50", "wifiRssi": -55, "uptime": 3600, "rfidEntryStatus": "OK", "rfidExitStatus": "OK",
  "lcdStatus": "OK", "entryBarrier": "CLOSED", "exitBarrier": "OPEN" }
```

### 1.5. Camera còn sống
- **Topic:** `smartparking/camera/status` (mỗi 10–15 giây, gửi từ camera từng cổng)
```json
{ "gate": "entry", "ipAddress": "192.168.1.60", "wifiRssi": -55, "uptime": 3600, "cameraReady": true }
```

---

## 2. Cloud -> ESP32 (Subscribe & Command)

### 2.1. Lệnh điều khiển thanh chắn
- **Topic:** `smartparking/cmd/barrier`
- **Mô tả:** Backend gửi khi thẻ hợp lệ (và biển số khớp) hoặc nhân viên mở/đóng trên web. `action`: `OPEN` | `CLOSE`.
- **Payload mẫu (JSON):**
```json
{
  "gate": "entry",
  "action": "OPEN"
}
```

### 2.2. Đồng bộ danh sách thẻ hợp lệ (Whitelist)
- **Topic:** `smartparking/sync/cards`
- **Mô tả:** Đồng bộ danh sách UID được phép vào bộ nhớ cache của ESP32 nhằm hoạt động offline khi mất kết nối mạng.
```json
{
  "count": 3,
  "uids": ["E34B192A", "A18C339F", "72DA014C"],
  "updatedAt": 1765990800000
}
```

### 2.3. Lệnh chụp biển số
- **Topic:** `smartparking/cmd/capture`
- **Mô tả:** Camera cổng đó chụp rồi gửi ảnh qua HTTP: `POST /api/camera/<gate>/snapshot?requestId=<requestId>`.
```json
{ "gate": "exit", "requestId": "a1b2c3d4" }
```
