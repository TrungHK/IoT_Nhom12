const mqtt = require('mqtt');

// Topic dùng chung với firmware (firmware/include/mqtt_topics.h).
// Broker công cộng dùng chung với nhiều người: nên đổi MQTT_TOPIC_PREFIX (và firmware) thành tên riêng của nhóm.
const PREFIX = process.env.MQTT_TOPIC_PREFIX || 'smartparking';
const TOPICS = {
  status: `${PREFIX}/status`, //         ESP32 → backend: số chỗ trống + trạng thái từng ô
  rfidEvent: `${PREFIX}/rfid/event`, //  ESP32 → backend: quẹt thẻ { gate, uid }
  barrierEvent: `${PREFIX}/barrier/event`, // ESP32 → backend: nhân viên bấm nút mở cổng tại chỗ { gate }
  telemetry: `${PREFIX}/telemetry`, //   ESP32 → backend: tình trạng thiết bị
  rfidResult: `${PREFIX}/rfid/result`, // backend → ESP32: kết quả xác thực thẻ
  barrierCmd: `${PREFIX}/cmd/barrier`, // backend → ESP32: { gate, action: OPEN | CLOSE }
  cardsSync: `${PREFIX}/sync/cards`, //  backend → ESP32: danh sách UID được phép vào (retained)
  captureCmd: `${PREFIX}/cmd/capture`, // backend → ESP32-CAM: { gate, requestId } – chụp ảnh biển số
  cameraStatus: `${PREFIX}/camera/status` // ESP32-CAM → backend: { gate, ipAddress, wifiRssi, uptime } mỗi 15 giây
};

let client = null;

function initMQTT({ onConnect, onMessage } = {}) {
  const url = process.env.MQTT_BROKER_URL || 'mqtt://broker.emqx.io:1883';
  client = mqtt.connect(url, {
    clientId: process.env.MQTT_CLIENT_ID || `SmartParking_Backend_${Math.random().toString(16).slice(2, 8)}`,
    username: process.env.MQTT_USERNAME || undefined,
    password: process.env.MQTT_PASSWORD || undefined,
    reconnectPeriod: 3000
  });

  client.on('connect', () => {
    console.log(`[MQTT] Đã kết nối ${url}`);
    client.subscribe([TOPICS.status, TOPICS.rfidEvent, TOPICS.barrierEvent, TOPICS.telemetry, TOPICS.cameraStatus]);
    if (onConnect) onConnect();
  });
  client.on('message', (topic, buffer) => {
    let data;
    try {
      data = JSON.parse(buffer.toString());
    } catch {
      console.warn(`[MQTT] Bỏ qua tin nhắn không phải JSON trên ${topic}`);
      return;
    }
    Promise.resolve(onMessage && onMessage(topic, data)).catch((error) =>
      console.error(`[MQTT] Lỗi xử lý ${topic}:`, error.message)
    );
  });
  client.on('error', (error) => console.error('[MQTT]', error.message));
  return client;
}

function publish(topic, payload, options = {}) {
  if (client) client.publish(topic, JSON.stringify(payload), options);
}

module.exports = {
  TOPICS,
  initMQTT,
  publish,
  isConnected: () => Boolean(client && client.connected),
  setMqttClient: (fakeClient) => {
    client = fakeClient; // dùng trong kiểm thử
  }
};
