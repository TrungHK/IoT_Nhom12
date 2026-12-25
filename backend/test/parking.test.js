// Kiểm thử quy tắc qua cổng (UC10, UC11) và luồng MQTT ESP32 ↔ backend
const test = require('node:test');
const assert = require('node:assert/strict');
const { useMemoryDb, getDb } = require('../src/config/firebase');
const { TOPICS, setMqttClient } = require('../src/config/mqtt');
const { sampleData } = require('../src/config/sampleData');
const { checkCard } = require('../src/services/parkingService');
const { handleMessage } = require('../src/services/bridgeService');

let published = [];
function reset() {
  useMemoryDb(sampleData());
  published = [];
  setMqttClient({ publish: (topic, message, options) => published.push({ topic, payload: JSON.parse(message), options }) });
}
const read = async (path) => (await getDb().ref(path).once('value')).val();
const logs = async () => Object.values((await read('parking/logs')) || {});
const sent = (topic) => published.filter((m) => m.topic === topic).map((m) => m.payload);

test('checkCard: quy tắc cổng vào/ra', () => {
  const now = Date.now();
  const card = { uid: 'AAAA1111', status: 'active', inside: false };
  const free = { totalSlots: 4, availableSlots: 2 };
  const reason = (c, gate, status = free) => checkCard(c, gate, status, now).reason;

  assert.equal(reason(null, 'entry'), 'NOT_REGISTERED');
  assert.equal(reason(null, 'exit'), 'NOT_REGISTERED');
  assert.equal(reason(card, 'entry'), 'OK_ENTRY');
  assert.equal(reason({ ...card, status: 'blocked' }, 'entry'), 'BLOCKED');
  assert.equal(reason({ ...card, status: 'returned' }, 'entry'), 'RETURNED');
  assert.equal(reason({ ...card, expiresAt: now - 1 }, 'entry'), 'EXPIRED');
  assert.equal(reason({ ...card, inside: true }, 'entry'), 'ALREADY_INSIDE');
  assert.equal(reason(card, 'entry', { totalSlots: 4, availableSlots: 0 }), 'PARKING_FULL');
  assert.equal(reason(card, 'entry', null), 'OK_ENTRY', 'chưa có dữ liệu cảm biến thì không chặn');
  assert.equal(reason(card, 'exit'), 'NOT_INSIDE');
  assert.equal(reason({ ...card, inside: true, status: 'blocked' }, 'exit'), 'OK_EXIT', 'xe đã vào luôn được ra');
  assert.equal(checkCard(card, 'entry', free, now).message, 'Mời xe vào');
});

test('MQTT status: lưu trạng thái bãi và đánh dấu ESP32 online', async () => {
  reset();
  await handleMessage(TOPICS.status, { available: 3, total: 4, slots: [{ id: 1, isOccupied: true, distance: 6 }] });
  const status = await read('parking/status');
  assert.equal(status.availableSlots, 3);
  assert.equal(status.totalSlots, 4);
  assert.equal(status.slots.length, 1);
  assert.ok((await read('parking/device')).lastSeen > 0);
});

test('MQTT quẹt thẻ cư dân: vào, chống quẹt lặp, ra', async () => {
  reset();
  await handleMessage(TOPICS.rfidEvent, { gate: 'entry', uid: 'e3:4b:19:2a' });
  assert.equal((await read('parking/cards/E34B192A')).inside, true);
  assert.deepEqual(sent(TOPICS.rfidResult)[0], { gate: 'entry', uid: 'E34B192A', allowed: true, reason: 'OK_ENTRY', message: 'Mời xe vào' });
  assert.equal(sent(TOPICS.barrierCmd)[0].action, 'OPEN');
  assert.equal(sent(TOPICS.barrierCmd)[0].gate, 'entry');

  await handleMessage(TOPICS.rfidEvent, { gate: 'entry', uid: 'E34B192A' }); // đầu đọc gửi lặp ngay sau đó
  assert.equal((await logs()).length, 1, 'quẹt lặp trong 3 giây bị bỏ qua');

  await handleMessage(TOPICS.rfidEvent, { gate: 'exit', uid: 'E34B192A' });
  const [entry, exit] = (await logs()).sort((a, b) => a.timestamp - b.timestamp);
  assert.equal(entry.result, 'SUCCESS');
  assert.equal(entry.ownerName, 'Nguyễn Văn An');
  assert.equal(exit.action, 'OUT');
  assert.ok(exit.durationMs >= 0);
  assert.equal((await read('parking/cards/E34B192A')).inside, false);
});

test('MQTT thẻ khách: dùng lại nhiều lượt, giải phóng biển số khi xe ra', async () => {
  reset();
  await handleMessage(TOPICS.rfidEvent, { gate: 'entry', uid: 'GUEST001' });
  const inside = await read('parking/cards/GUEST001');
  assert.equal(inside.inside, true);
  assert.equal(inside.status, 'active');
  const entryLog = (await logs()).at(-1);
  assert.ok(entryLog.note.includes('thủ công'), 'không có camera/OCR → ghi chú nhân viên nhập biển thủ công');

  const before = Date.now();
  await handleMessage(TOPICS.rfidEvent, { gate: 'exit', uid: 'GUEST001' });
  const guest = await read('parking/cards/GUEST001');
  assert.equal(guest.inside, false);
  assert.equal(guest.status, 'active', 'thẻ khách vẫn active để phát lại ngay cho khách tiếp theo');
  assert.equal(guest.licensePlate, '', 'xóa biển số gắn tạm sau khi xe ra');
  assert.ok(guest.updatedAt >= before);
  assert.equal(guest.updatedBy, 'Hệ thống');
});

test('MQTT thẻ lạ / bãi đầy: ghi lịch sử bị từ chối, không mở cổng', async () => {
  reset();
  await handleMessage(TOPICS.rfidEvent, { gate: 'entry', uid: 'DEADBEEF' });
  await handleMessage(TOPICS.status, { available: 0, total: 4, slots: [] });
  await handleMessage(TOPICS.rfidEvent, { gate: 'entry', uid: 'A18C339F' });
  const rows = await logs();
  assert.deepEqual(rows.map((l) => l.reason).sort(), ['NOT_REGISTERED', 'PARKING_FULL']);
  assert.ok(rows.every((l) => l.result === 'DENIED'));
  assert.equal(sent(TOPICS.barrierCmd).length, 0);
  assert.equal(sent(TOPICS.rfidResult).filter((r) => !r.allowed).length, 2);
});

test('MQTT telemetry: chỉ lưu các trường thiết bị đã biết', async () => {
  reset();
  await handleMessage(TOPICS.telemetry, { ipAddress: '192.168.1.50', wifiRssi: -61, rfidEntryStatus: 'OK', lcdStatus: 'ERROR', hacked: true });
  const device = await read('parking/device');
  assert.equal(device.ipAddress, '192.168.1.50');
  assert.equal(device.lcdStatus, 'ERROR');
  assert.equal(device.hacked, undefined);
});
