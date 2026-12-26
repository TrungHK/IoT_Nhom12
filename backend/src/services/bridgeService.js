// Cầu nối MQTT (ESP32) ↔ CSDL
const { getDb } = require('../config/firebase');
const { TOPICS, initMQTT } = require('../config/mqtt');
const { GATES, handleCardSwipe, recordButtonOpen, publishWhitelist } = require('./parkingService');

// Các trường tình trạng thiết bị ESP32 gửi trong telemetry (UC12)
const DEVICE_FIELDS = ['ipAddress', 'wifiRssi', 'uptime', 'rfidEntryStatus', 'rfidExitStatus', 'lcdStatus', 'entryBarrier', 'exitBarrier'];
const CAMERA_FIELDS = ['ipAddress', 'wifiRssi', 'uptime', 'cameraReady', 'streamPort'];

async function handleMessage(topic, data) {
  const db = getDb();
  const now = Date.now();

  if (topic === TOPICS.status) {
    // UC02–UC04: số chỗ trống và trạng thái từng ô; ESP32 gửi mỗi 2 giây nên dùng luôn làm tín hiệu online
    await db.ref('parking/status').set({
      availableSlots: Number(data.available) || 0,
      totalSlots: Number(data.total) || 0,
      slots: Array.isArray(data.slots) ? data.slots : [],
      updatedAt: now
    });
    await db.ref('parking/device').update({ lastSeen: now });
  } else if (topic === TOPICS.rfidEvent) {
    await handleCardSwipe({ gate: data.gate, uid: data.uid, source: 'rfid' });
  } else if (topic === TOPICS.barrierEvent && GATES.includes(data.gate)) {
    await recordButtonOpen(data.gate);
  } else if (topic === TOPICS.telemetry) {
    const device = { lastSeen: now };
    for (const field of DEVICE_FIELDS) if (data[field] !== undefined) device[field] = data[field];
    await db.ref('parking/device').update(device);
  } else if (topic === TOPICS.cameraStatus && GATES.includes(data.gate)) {
    // ESP32-CAM báo còn sống mỗi 15 giây; backend chỉ ra lệnh chụp cho camera đang online
    const camera = { lastSeen: now };
    for (const field of CAMERA_FIELDS) if (data[field] !== undefined) camera[field] = data[field];
    await db.ref(`parking/cameras/${data.gate}`).update(camera);
  }
}

function startBridge() {
  initMQTT({
    onConnect: () => publishWhitelist().catch((error) => console.error('[MQTT] Không gửi được whitelist:', error.message)),
    onMessage: handleMessage
  });
}

module.exports = { startBridge, handleMessage };
