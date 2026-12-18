// Kiểm thử camera biển số: lệnh chụp qua MQTT → ESP32-CAM gửi ảnh → OCR → so biển vào/ra.
// Dùng camera giả và dịch vụ OCR giả: "ảnh" chính là chuỗi biển số, dòng cách nhau bởi "|".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

process.env.SNAPSHOT_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-snapshots-'));
process.env.CAMERA_TIMEOUT_MS = '300';

const app = require('../src/app');
const { useMemoryDb, getDb } = require('../src/config/firebase');
const { TOPICS, setMqttClient } = require('../src/config/mqtt');
const { sampleData } = require('../src/config/sampleData');
const { handleMessage } = require('../src/services/bridgeService');
const { handleCardSwipe } = require('../src/services/parkingService');
const { saveSnapshot } = require('../src/services/cameraService');

let ocrServer;
let apiServer;
let apiUrl;
let published = [];
const cameraImage = {}; // ảnh camera giả sẽ "chụp" ở mỗi cổng; undefined = camera không phản hồi

// OCR giả: mỗi dòng của "ảnh" thành một vùng chữ xếp từ trên xuống
function fakeOcr(req, res) {
  if (req.method === 'GET') return res.end(JSON.stringify({ status: 'OK' })); // /health
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    const detections = body
      .split('|')
      .filter(Boolean)
      .map((text, i) => ({ text, confidence: 0.9, box: [100, 300 + i * 60, 300, 350 + i * 60] }));
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ detections }));
  });
}

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));

test.before(async () => {
  ocrServer = http.createServer(fakeOcr);
  process.env.OCR_SERVICE_URL = await listen(ocrServer);
  apiServer = http.createServer(app);
  apiUrl = await listen(apiServer);
});
test.after(() => {
  ocrServer.close();
  apiServer.close();
  fs.rmSync(process.env.SNAPSHOT_DIR, { recursive: true, force: true });
});

async function reset({ cameras = true } = {}) {
  useMemoryDb(sampleData());
  published = [];
  for (const gate of ['entry', 'exit']) delete cameraImage[gate];
  setMqttClient({
    connected: true,
    publish: (topic, message) => {
      const payload = JSON.parse(message);
      published.push({ topic, payload });
      // ESP32-CAM giả: nhận lệnh chụp thì gửi ảnh của cổng đó về backend
      if (topic === TOPICS.captureCmd && cameraImage[payload.gate] !== undefined) {
        setImmediate(() => saveSnapshot(payload.gate, payload.requestId, Buffer.from(cameraImage[payload.gate])));
      }
    }
  });
  if (cameras) {
    await handleMessage(TOPICS.cameraStatus, { gate: 'entry', ipAddress: '192.168.1.60', wifiRssi: -55 });
    await handleMessage(TOPICS.cameraStatus, { gate: 'exit', ipAddress: '192.168.1.61', wifiRssi: -60 });
  }
}

const read = async (p) => (await getDb().ref(p).once('value')).val();
const lastLog = async () => Object.values((await read('parking/logs')) || {}).at(-1);
const barrierOpened = (gate) => published.some((m) => m.topic === TOPICS.barrierCmd && m.payload.gate === gate);
const swipe = (gate, uid, extra = {}) => handleCardSwipe({ gate, uid, source: 'web', by: 'staff@smartparking.vn', ...extra });

test('Không có camera online: qua cổng như cũ, không gửi lệnh chụp', async () => {
  await reset({ cameras: false });
  const result = await swipe('entry', 'E34B192A');
  assert.equal(result.reason, 'OK_ENTRY');
  assert.ok(!published.some((m) => m.topic === TOPICS.captureCmd));
  assert.equal((await lastLog()).plateCheck, undefined);
});

test('Vào và ra cùng một xe: biển khớp, mở cổng, lưu ảnh', async () => {
  await reset();
  cameraImage.entry = '29A-123.45';
  const entry = await swipe('entry', 'E34B192A');
  assert.equal(entry.reason, 'OK_ENTRY');
  assert.equal(entry.log.plate, '29A12345');
  assert.equal(entry.log.plateCheck, 'MATCH', 'khớp biển đã đăng ký của thẻ');
  assert.ok(fs.existsSync(path.join(process.env.SNAPSHOT_DIR, `${entry.log.snapshot}.jpg`)));
  const card = await read('parking/cards/E34B192A');
  assert.equal(card.entryPlate, '29A12345');
  assert.equal(card.entrySnapshot, entry.log.snapshot);

  cameraImage.exit = '29A|123.45'; // camera cổng ra chụp được biển 2 dòng
  const exit = await swipe('exit', 'E34B192A');
  assert.equal(exit.reason, 'OK_EXIT');
  assert.equal(exit.log.plateCheck, 'MATCH');
  assert.equal(exit.log.expectedPlate, '29A12345');
  assert.equal(exit.log.entrySnapshot, entry.log.snapshot);
  assert.ok(barrierOpened('exit'));
  const after = await read('parking/cards/E34B192A');
  assert.equal(after.inside, false);
  assert.equal(after.entryPlate, undefined, 'xóa biển của lượt đã kết thúc');
});

test('Xe ra khác biển lúc vào: chặn, chờ nhân viên kiểm tra rồi cho ra', async () => {
  await reset();
  cameraImage.entry = '29A-123.45';
  await swipe('entry', 'E34B192A');
  published = [];
  cameraImage.exit = '51G-678.90';
  const blocked = await swipe('exit', 'E34B192A');
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, 'PLATE_MISMATCH');
  assert.equal(blocked.log.plate, '51G67890');
  assert.equal(blocked.log.expectedPlate, '29A12345');
  assert.ok(!barrierOpened('exit'), 'không mở cổng');
  assert.equal((await read('parking/cards/E34B192A')).inside, true, 'xe vẫn tính là trong bãi');
  const result = published.find((m) => m.topic === TOPICS.rfidResult).payload;
  assert.equal(result.reason, 'PLATE_MISMATCH');
  assert.equal(result.plate, '51G-678.90');

  // Nhân viên đối chiếu tận mắt, bấm "Cho xe ra"
  const override = await swipe('exit', 'E34B192A', { skipPlateCheck: true });
  assert.equal(override.reason, 'OK_EXIT');
  assert.equal(override.log.plateCheck, 'OVERRIDDEN');
  assert.ok(barrierOpened('exit'));
  assert.equal((await read('parking/cards/E34B192A')).inside, false);
});

test('OCR đọc sai 1 ký tự, ảnh mờ, camera không gửi ảnh, OCR tắt: vẫn cho xe ra, ghi chú để kiểm tra', async () => {
  const exitWith = async (image, { ocrUrl } = {}) => {
    await reset();
    cameraImage.entry = '29A-123.45';
    await swipe('entry', 'E34B192A');
    cameraImage.exit = image;
    const saved = process.env.OCR_SERVICE_URL;
    if (ocrUrl) process.env.OCR_SERVICE_URL = ocrUrl;
    try {
      return await swipe('exit', 'E34B192A');
    } finally {
      process.env.OCR_SERVICE_URL = saved;
    }
  };

  let result = await exitWith('29A-123.46');
  assert.equal(result.reason, 'OK_EXIT');
  assert.equal(result.log.plateCheck, 'SIMILAR');

  result = await exitWith('');
  assert.equal(result.reason, 'OK_EXIT');
  assert.equal(result.log.plateCheck, 'UNREADABLE');

  result = await exitWith(undefined);
  assert.equal(result.reason, 'OK_EXIT');
  assert.equal(result.log.plateCheck, 'NO_IMAGE');

  result = await exitWith('29A-123.45', { ocrUrl: 'http://127.0.0.1:9' });
  assert.equal(result.reason, 'OK_EXIT');
  assert.equal(result.log.plateCheck, 'OCR_OFFLINE');
});

test('Thẻ bị từ chối thì không chụp ảnh', async () => {
  await reset();
  cameraImage.entry = '29A-123.45';
  const result = await swipe('entry', 'DEADBEEF');
  assert.equal(result.reason, 'NOT_REGISTERED');
  assert.ok(!published.some((m) => m.topic === TOPICS.captureCmd));
});

test('API camera: gửi ảnh bằng khóa camera, xem ảnh cần đăng nhập', async () => {
  await reset();
  process.env.CAMERA_API_KEY = 'khoa-thu-nghiem';
  const upload = (gate, key, body = Buffer.from('29A-123.45')) =>
    fetch(`${apiUrl}/api/camera/${gate}/snapshot`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'X-Camera-Key': key }, body });
  try {
    assert.equal((await upload('entry', 'sai-khoa')).status, 401);
    assert.equal((await upload('cong-la', 'khoa-thu-nghiem')).status, 400);
    assert.equal((await upload('entry', 'khoa-thu-nghiem', Buffer.alloc(0))).status, 400);
    const ok = await upload('entry', 'khoa-thu-nghiem');
    assert.equal(ok.status, 201);
    const { id } = (await ok.json()).data;
    assert.equal((await read('parking/cameras/entry')).lastSnapshot, id);

    const get = (snapshotId, role) =>
      fetch(`${apiUrl}/api/camera/snapshots/${snapshotId}`, { headers: role ? { Authorization: `Bearer demo-token-${role}` } : {} });
    assert.equal((await get(id)).status, 401);
    assert.equal((await get(id, 'admin')).status, 403);
    const image = await get(id, 'staff');
    assert.equal(image.status, 200);
    assert.equal(Buffer.from(await image.arrayBuffer()).toString(), '29A-123.45');
    assert.equal((await get('..%2F..%2Fpackage', 'staff')).status, 404);

    const devices = await (await fetch(`${apiUrl}/api/devices`, { headers: { Authorization: 'Bearer demo-token-staff' } })).json();
    assert.equal(devices.data.cameras.entry.online, true);
    assert.equal(devices.data.cameras.entry.ipAddress, '192.168.1.60');
    assert.equal(devices.data.cameras.exit.online, true);
    assert.equal(devices.data.ocrOnline, true);
  } finally {
    delete process.env.CAMERA_API_KEY;
  }
});
