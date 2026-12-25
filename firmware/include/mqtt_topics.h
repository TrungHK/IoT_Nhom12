#ifndef MQTT_TOPICS_H
#define MQTT_TOPICS_H

// ==========================================
// MQTT TOPICS SPECIFICATION
// ESP32 <-> MQTT Broker <-> Node.js Bridge <-> Firebase
// ==========================================

// Publish từ ESP32 lên Cloud
#define TOPIC_PARKING_STATUS     "smartparking/status"       // Báo cáo số chỗ trống, trạng thái 4 ô
#define TOPIC_RFID_EVENT         "smartparking/rfid/event"   // Quẹt thẻ vào hoặc ra
#define TOPIC_BARRIER_EVENT      "smartparking/barrier/event"// Sự kiện mở barrier (nút bấm dự phòng / từ xa)
#define TOPIC_CAM_STATUS         "smartparking/cam/status"   // Trạng thái và kết quả upload của 2 ESP32-S3 CAM
#define TOPIC_TELEMETRY          "smartparking/telemetry"    // Trạng thái phần cứng, IP, RSSI

// Subscribe từ Cloud xuống ESP32 / ESP32-S3 CAM
#define TOPIC_BARRIER_CMD        "smartparking/cmd/barrier"  // Lệnh mở/đóng thanh chắn thủ công
#define TOPIC_CAM_CAPTURE        "smartparking/cmd/capture"  // Lệnh kích chụp gửi tới ESP32-S3 CAM (entry/exit)
#define TOPIC_CARDS_SYNC         "smartparking/sync/cards"   // Đồng bộ danh sách thẻ hợp lệ (whitelist)

#endif // MQTT_TOPICS_H
