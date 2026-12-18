const { getDb } = require('../config/firebase');
const { TOPICS, publish, isConnected } = require('../config/mqtt');
const { GATES, handleCardSwipe } = require('../services/parkingService');
const { getCameras, isOcrOnline } = require('../services/cameraService');
const { httpError, cleanText } = require('../utils');

const ONLINE_TIMEOUT_MS = 30 * 1000; // ESP32 gửi trạng thái mỗi 2 giây; quá 30 giây coi như mất kết nối

// UC02–UC04: tổng quan, trạng thái từng vị trí, số chỗ trống
async function getStatus(req, res) {
  const status = (await getDb().ref('parking/status').once('value')).val();
  res.json({ success: true, data: status });
}

// UC05: lịch sử xe vào/ra – lọc theo cổng, UID/biển số/chủ xe, khoảng thời gian (ms); phân trang
async function getLogs(req, res) {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
  const from = req.query.from ? Number(req.query.from) : undefined;
  const to = req.query.to ? Number(req.query.to) : undefined;
  if ([from, to].some((v) => v !== undefined && !(v >= 0)) || from > to) {
    throw httpError(400, 'Khoảng thời gian from/to không hợp lệ');
  }
  if (req.query.gate && !GATES.includes(req.query.gate)) throw httpError(400, 'gate phải là entry hoặc exit');
  const plateCheck = req.query.plateCheck || ''; // VD: MISMATCH – các lượt ra bị chặn vì lệch biển số

  let query = getDb().ref('parking/logs').orderByChild('timestamp');
  if (from !== undefined) query = query.startAt(from);
  if (to !== undefined) query = query.endAt(to);
  const snapshot = await query.limitToLast(2000).once('value'); // chỉ xét tối đa 2000 bản ghi gần nhất

  const keyword = String(req.query.q || '').trim().toLowerCase();
  const rows = Object.entries(snapshot.val() || {})
    .map(([id, log]) => ({ id, ...log }))
    .filter((log) => !req.query.gate || log.gate === req.query.gate)
    .filter((log) => !plateCheck || log.plateCheck === plateCheck)
    .filter((log) => !keyword || [log.uid, log.licensePlate, log.ownerName, log.plate].some((v) => String(v || '').toLowerCase().includes(keyword)))
    .sort((a, b) => b.timestamp - a.timestamp);
  const start = (page - 1) * limit;
  res.json({
    success: true,
    data: rows.slice(start, start + limit),
    pagination: { page, limit, total: rows.length, hasMore: start + limit < rows.length }
  });
}

// UC10 + UC11: nhân viên nhập UID trên web (đầu đọc hỏng, khách đưa thẻ trực tiếp...)
// skipPlateCheck: true – nhân viên đã đối chiếu xe tận mắt sau cảnh báo lệch biển số, cho xe ra
async function verifyCard(req, res) {
  const result = await handleCardSwipe({
    gate: req.body.gate,
    uid: req.body.uid,
    source: 'web',
    by: req.user.email,
    skipPlateCheck: req.body.skipPlateCheck === true
  });
  res.json({ success: true, data: result });
}

// UC11: mở/đóng thanh chắn thủ công. Mỗi lần mở cổng thủ công được ghi vào lịch sử.
async function triggerBarrier(req, res) {
  const { gate, action = 'OPEN' } = req.body;
  if (!GATES.includes(gate) || !['OPEN', 'CLOSE'].includes(action)) {
    throw httpError(400, 'gate phải là entry/exit và action phải là OPEN/CLOSE');
  }
  publish(TOPICS.barrierCmd, { gate, action, by: req.user.email });
  if (action === 'OPEN') {
    await getDb().ref('parking/logs').push({
      gate,
      uid: '',
      action: gate === 'entry' ? 'IN' : 'OUT',
      result: 'SUCCESS',
      reason: 'MANUAL',
      message: 'Mở cổng thủ công',
      cardType: 'manual',
      ownerName: '',
      licensePlate: cleanText(req.body.licensePlate, 20).toUpperCase(),
      note: cleanText(req.body.note, 200),
      source: 'manual',
      by: req.user.email,
      timestamp: Date.now()
    });
  }
  res.json({ success: true, message: `Đã gửi lệnh ${action} tới cổng ${gate === 'entry' ? 'vào' : 'ra'}` });
}

// UC12: trạng thái thiết bị (ESP32 gửi qua MQTT telemetry/status) + camera biển số và dịch vụ OCR
async function getDevices(req, res) {
  const [deviceSnapshot, cameras, ocrOnline] = await Promise.all([
    getDb().ref('parking/device').once('value'),
    getCameras(),
    isOcrOnline()
  ]);
  const device = deviceSnapshot.val() || {};
  res.json({
    success: true,
    data: {
      ...device,
      esp32Online: Boolean(device.lastSeen) && Date.now() - device.lastSeen < ONLINE_TIMEOUT_MS,
      mqttConnected: isConnected(),
      cameras,
      ocrOnline
    }
  });
}

module.exports = { getStatus, getLogs, verifyCard, triggerBarrier, getDevices };
