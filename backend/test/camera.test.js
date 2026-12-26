// Kiểm thử camera biển số: lệnh chụp qua MQTT → ESP32-CAM gửi ảnh → OCR → so biển vào/ra.
// Dùng camera giả và dịch vụ OCR giả: "ảnh" chính là chuỗi biển số, dòng cách nhau bởi "|".
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

process.env.CAMERA_TIMEOUT_MS = '300';

const app = require('../src/app');
const { useMemoryDb, getDb } = require('../src/config/firebase');
const { TOPICS, setMqttClient } = require('../src/config/mqtt');
const { sampleData } = require('../src/config/sampleData');
const { handleMessage } = require('../src/services/bridgeService');
const { handleCardSwipe } = require('../src/services/parkingService');
const { saveSnapshot, cleanupSnapshots } = require('../src/services/cameraService');

let ocrServer;
let apiServer;
let apiUrl;
let published = [];
const cameraImage = {}; // ảnh camera giả sẽ "chụp" ở mỗi cổng; undefined = camera không phản hồi

// OCR giả: mỗi dòng của "ảnh" thành một vùng chữ xếp từ trên xuống. "NGUOC:<biển>" = ảnh lật ngang, chỉ đọc được khi ?mirror=1
function fakeOcr(req, res) {
  if (req.method === 'GET') return res.end(JSON.stringify({ status: 'OK' })); // /health
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    const [, mirroredText] = /^NGUOC:(.*)$/.exec(body) || [];
    if (mirroredText !== undefined) body = req.url === '/ocr?mirror=1' ? mirroredText : 'CITC-|-3J08';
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
  assert.equal(entry.log.plateCheck, 'NO_REFERENCE', 'thẻ thành viên không lưu biển cố định, ghi nhận biển lúc vào để so lúc ra');
  const saved = await read(`parking/snapshots/${entry.log.snapshot}`);
  assert.equal(saved.gate, 'entry');
  assert.equal(Buffer.from(saved.imageBase64, 'base64').toString(), '29A-123.45', 'ảnh lưu trên Firebase dạng base64');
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
  const hold = (await read('parking/cards/E34B192A')).plateHold;
  assert.equal(hold.plate, '51G67890', 'thẻ được đánh dấu giữ xe để web hiện cảnh báo');
  assert.equal(hold.snapshot, blocked.log.snapshot);

  // Nhân viên đối chiếu tận mắt, bấm "Cho xe ra"
  const override = await swipe('exit', 'E34B192A', { skipPlateCheck: true });
  assert.equal(override.reason, 'OK_EXIT');
  assert.equal(override.log.plateCheck, 'OVERRIDDEN');
  assert.ok(barrierOpened('exit'));
  const after = await read('parking/cards/E34B192A');
  assert.equal(after.inside, false);
  assert.equal(after.plateHold, undefined, 'hết giữ xe');
});

test('Xe đang bị giữ: che biển, OCR lỗi hay tắt camera rồi quẹt lại vẫn không ra được', async () => {
  await reset();
  cameraImage.entry = '29A-123.45';
  await swipe('entry', 'E34B192A');
  cameraImage.exit = '51G-678.90';
  assert.equal((await swipe('exit', 'E34B192A')).reason, 'PLATE_MISMATCH');

  published = [];
  cameraImage.exit = 'XE KHONG BIEN'; // che biển số → không đọc được
  const covered = await swipe('exit', 'E34B192A');
  assert.equal(covered.allowed, false);
  assert.equal(covered.reason, 'PLATE_HOLD');
  assert.equal(covered.log.plateCheck, 'UNREADABLE');
  assert.ok(!barrierOpened('exit'));

  delete cameraImage.exit; // camera không gửi ảnh
  assert.equal((await swipe('exit', 'E34B192A')).reason, 'PLATE_HOLD');

  await getDb().ref('parking/cameras/exit').update({ lastSeen: 0 }); // camera cổng ra mất hẳn
  const noCamera = await swipe('exit', 'E34B192A');
  assert.equal(noCamera.reason, 'PLATE_HOLD');
  assert.equal(noCamera.log.plateCheck, undefined, 'không có camera thì không chụp');
  assert.ok(!barrierOpened('exit'));
  assert.equal((await read('parking/cards/E34B192A')).inside, true);

  // Lần đầu OCR đọc nhầm, quẹt lại camera đọc đúng biển lúc vào → cho ra, hết giữ
  await handleMessage(TOPICS.cameraStatus, { gate: 'exit', ipAddress: '192.168.1.61' });
  cameraImage.exit = '29A-123.45';
  const matched = await swipe('exit', 'E34B192A');
  assert.equal(matched.reason, 'OK_EXIT');
  assert.equal(matched.log.plateCheck, 'MATCH');
  assert.ok(barrierOpened('exit'));
  assert.equal((await read('parking/cards/E34B192A')).plateHold, undefined);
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

test('Thẻ khách + camera: quẹt vào tự gắn biển vào UID, quẹt ra so biển rồi xóa biển gắn tạm', async () => {
  await reset();
  cameraImage.entry = '30F-999.11';
  const entry = await swipe('entry', 'GUEST001');
  assert.equal(entry.reason, 'OK_ENTRY');
  assert.equal(entry.log.licensePlate, '30F-999.11');
  assert.equal(entry.log.note, undefined);
  const inside = await read('parking/cards/GUEST001');
  assert.equal(inside.licensePlate, '30F-999.11');
  assert.equal(inside.entryPlate, '30F99911');

  // Lệch biển khi ra → chặn
  cameraImage.exit = '51G-678.90';
  assert.equal((await swipe('exit', 'GUEST001')).reason, 'PLATE_MISMATCH');

  // Đúng biển → cho ra, xóa biển gắn tạm để tái sử dụng ngay
  cameraImage.exit = '30F-999.11';
  const exit = await swipe('exit', 'GUEST001');
  assert.equal(exit.reason, 'OK_EXIT');
  assert.equal(exit.log.licensePlate, '30F-999.11');
  const after = await read('parking/cards/GUEST001');
  assert.equal(after.inside, false);
  assert.equal(after.status, 'active');
  assert.equal(after.licensePlate, '');
});

test('OCR không đọc được biển lúc vào: gắn cờ needsManualPlate, nhân viên nhập thủ công rồi cổng ra đối chiếu đúng', async () => {
  await reset();
  cameraImage.entry = 'XE KHONG BIEN';
  const entry = await swipe('entry', 'E34B192A');
  assert.equal(entry.reason, 'OK_ENTRY');
  assert.equal(entry.log.plateCheck, 'UNREADABLE');
  const card = await read('parking/cards/E34B192A');
  assert.equal(card.needsManualPlate.reason, 'UNREADABLE');
  assert.ok(card.needsManualPlate.logId);

  const managerBlocked = await fetch(`${apiUrl}/api/cards/E34B192A/entry-plate`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer demo-token-manager' },
    body: JSON.stringify({ licensePlate: '29A-555.66' })
  });
  assert.equal(managerBlocked.status, 403);

  const manual = await fetch(`${apiUrl}/api/cards/E34B192A/entry-plate`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer demo-token-staff' },
    body: JSON.stringify({ licensePlate: '29A-555.66' })
  });
  assert.equal(manual.status, 200);
  const updated = await read('parking/cards/E34B192A');
  assert.equal(updated.entryPlate, '29A55566');
  assert.equal(updated.needsManualPlate, undefined);
  const updatedLog = await read(`parking/logs/${card.needsManualPlate.logId}`);
  assert.equal(updatedLog.licensePlate, '29A-555.66');
  assert.equal(updatedLog.plateCheck, 'OVERRIDDEN');

  // Cổng ra đối chiếu với biển nhân viên vừa nhập
  cameraImage.exit = '51G-111.22';
  assert.equal((await swipe('exit', 'E34B192A')).reason, 'PLATE_MISMATCH');
  cameraImage.exit = '29A-555.66';
  assert.equal((await swipe('exit', 'E34B192A')).reason, 'OK_EXIT');
});

test('Ảnh camera bị lật ngang: lật lại rồi đọc được biển', async () => {
  await reset();
  cameraImage.entry = 'NGUOC:30E.7779';
  const entry = await swipe('entry', 'E34B192A');
  assert.equal(entry.log.plate, '30E7779');
  assert.equal((await read('parking/cards/E34B192A')).entryPlate, '30E7779');
  cameraImage.exit = 'NGUOC:51G-678.90';
  assert.equal((await swipe('exit', 'E34B192A')).reason, 'PLATE_MISMATCH');
});

test('Ảnh gửi bù của lượt cũ không bị ghép vào xe đang chờ', async () => {
  await reset();
  const waiting = swipe('entry', 'E34B192A'); // camera chưa kịp gửi ảnh của lượt này
  await new Promise((resolve) => setTimeout(resolve, 50));
  const late = await saveSnapshot('entry', 'lenh-cu', Buffer.from('51G-678.90'));
  assert.equal(late.used, false);
  assert.ok(await read(`parking/snapshots/${late.id}`), 'ảnh cũ vẫn được lưu');
  assert.equal((await waiting).log.plateCheck, 'NO_IMAGE');
});

test('Quẹt lại trong lúc chờ camera: chỉ ghi một lượt, mở cổng một lần', async () => {
  await reset();
  const first = swipe('entry', 'E34B192A'); // camera không trả ảnh nên phải chờ hết CAMERA_TIMEOUT_MS
  await new Promise((resolve) => setTimeout(resolve, 50));
  await assert.rejects(swipe('entry', 'E34B192A'), { status: 409 });
  assert.equal(await handleCardSwipe({ gate: 'entry', uid: 'E34B192A', source: 'rfid' }), null);
  assert.equal((await first).reason, 'OK_ENTRY');
  assert.equal(Object.keys(await read('parking/logs')).length, 1);
  assert.equal(published.filter((m) => m.topic === TOPICS.barrierCmd).length, 1);
});

test('Bấm nút mở cổng tại chỗ: ghi lịch sử kèm ảnh, không gửi thêm lệnh mở', async () => {
  await reset();
  cameraImage.exit = '51G-678.90';
  await handleMessage(TOPICS.barrierEvent, { gate: 'exit', action: 'OPEN', source: 'button' });
  const log = await lastLog();
  assert.equal(log.source, 'button');
  assert.equal(log.reason, 'MANUAL');
  assert.equal(log.plate, '51G67890');
  assert.ok(await read(`parking/snapshots/${log.snapshot}`));
  assert.ok(!barrierOpened('exit'));
});

test('Camera báo cảm biến ảnh lỗi: coi như không có camera, không bắt xe chờ', async () => {
  await reset();
  await handleMessage(TOPICS.cameraStatus, { gate: 'entry', cameraReady: false });
  assert.equal((await swipe('entry', 'E34B192A')).reason, 'OK_ENTRY');
  assert.ok(!published.some((m) => m.topic === TOPICS.captureCmd));
});

test('Dọn ảnh quá hạn, giữ ảnh mới', async () => {
  await reset();
  const old = Date.now() - 31 * 24 * 60 * 60 * 1000;
  const images = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`${old + i}-entry-aaaaaa`, { imageBase64: 'eA==' }]));
  await getDb().ref('parking/snapshots').set(images);
  const { id } = await saveSnapshot('entry', '', Buffer.from('moi'));
  await cleanupSnapshots();
  assert.deepEqual(Object.keys(await read('parking/snapshots')), [id]);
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
    assert.equal((await get(id, 'manager')).status, 403);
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

test('API stream camera: proxy MJPEG qua backend, kiểm tra quyền và token query', async () => {
  await reset();
  const fakeStream = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'multipart/x-mixed-replace; boundary=frame' });
    res.write('\r\n--frame\r\nContent-Type: image/jpeg\r\nContent-Length: 4\r\n\r\nJPEG');
    res.end();
  });
  const streamBase = await listen(fakeStream);
  process.env.CAMERA_STREAM_URL_ENTRY = `${streamBase}/stream`;
  try {
    assert.equal((await fetch(`${apiUrl}/api/camera/entry/stream`)).status, 401);
    assert.equal((await fetch(`${apiUrl}/api/camera/entry/stream?token=demo-token-admin`)).status, 403);
    assert.equal((await fetch(`${apiUrl}/api/camera/entry/stream?token=demo-token-manager`)).status, 403);
    const res = await fetch(`${apiUrl}/api/camera/entry/stream?token=demo-token-staff`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /multipart\/x-mixed-replace/);
    assert.match(await res.text(), /JPEG/);
  } finally {
    delete process.env.CAMERA_STREAM_URL_ENTRY;
    fakeStream.close();
  }
});

test('Chưa đặt CAMERA_API_KEY: chạy thử thì nhận ảnh, production thì từ chối', async () => {
  await reset();
  const upload = () =>
    fetch(`${apiUrl}/api/camera/entry/snapshot`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: Buffer.from('29A-123.45') });
  const saved = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'development';
    assert.equal((await upload()).status, 201);
    process.env.NODE_ENV = 'production';
    assert.equal((await upload()).status, 503);
  } finally {
    process.env.NODE_ENV = saved;
    if (saved === undefined) delete process.env.NODE_ENV;
  }
});
