// Camera biển số (ESP32-CAM) + OCR
//   1. Thẻ hợp lệ → backend gửi MQTT cmd/capture { gate, requestId } cho camera ở cổng đó
//   2. ESP32-CAM chụp, gửi ảnh JPEG qua HTTP: POST /api/camera/:gate/snapshot?requestId=...
//   3. Backend lưu ảnh lên Firebase (parking/snapshots/{id}, dạng base64), gửi sang dịch vụ OCR (ocr-service/app.py), ghép chữ thành biển số (plate.js)
// Cổng không có camera online thì bỏ qua bước chụp, hệ thống chạy như trước.
const crypto = require('crypto');
const { getDb } = require('../config/firebase');
const { TOPICS, publish } = require('../config/mqtt');
const { readPlate } = require('../plate');

const SNAPSHOT_ID = /^\d{13}-(entry|exit)-[0-9a-f]{6}$/;
const CAMERA_ONLINE_MS = 45 * 1000; // camera gửi trạng thái mỗi 15 giây
const DAY_MS = 24 * 60 * 60 * 1000;
const env = (name, fallback) => Number(process.env[name]) || fallback;
const ocrUrl = () => process.env.OCR_SERVICE_URL || 'http://127.0.0.1:8000';

const pending = new Map(); // requestId → { gate, resolve }

// cameraReady = false: board còn kết nối nhưng cảm biến ảnh lỗi → coi như không có camera, khỏi chờ ảnh
const isOnline = (camera) =>
  Boolean(camera && camera.lastSeen) && camera.cameraReady !== false && Date.now() - camera.lastSeen < CAMERA_ONLINE_MS;

async function getCameras() {
  const cameras = (await getDb().ref('parking/cameras').once('value')).val() || {};
  return Object.fromEntries(['entry', 'exit'].map((gate) => [gate, { ...cameras[gate], online: isOnline(cameras[gate]) }]));
}

// Gửi lệnh chụp và chờ camera gửi ảnh về; quá CAMERA_TIMEOUT_MS thì trả null
function requestSnapshot(gate) {
  return new Promise((resolve) => {
    const requestId = crypto.randomBytes(4).toString('hex');
    const timer = setTimeout(() => {
      pending.delete(requestId);
      resolve(null);
    }, env('CAMERA_TIMEOUT_MS', 6000));
    pending.set(requestId, {
      gate,
      resolve: (snapshot) => {
        clearTimeout(timer);
        pending.delete(requestId);
        resolve(snapshot);
      }
    });
    publish(TOPICS.captureCmd, { gate, requestId });
  });
}

// Camera gửi ảnh lên: trả cho lệnh chụp đang chờ theo requestId rồi lưu Firebase (không gửi requestId thì lệnh cũ nhất cùng cổng).
// requestId lạ là ảnh gửi bù của lượt trước: chỉ lưu, không ghép vào lượt đang chờ kẻo nhầm biển của xe khác.
async function saveSnapshot(gate, requestId, buffer) {
  const now = Date.now();
  const id = `${now}-${gate}-${crypto.randomBytes(3).toString('hex')}`;
  let waiting = pending.get(requestId);
  if (!waiting && !requestId) waiting = [...pending.values()].find((item) => item.gate === gate);
  if (waiting) waiting.resolve({ id, buffer }); // đọc biển số ngay, không bắt xe chờ ảnh lưu xong lên Firebase

  // Ảnh để ở nhánh riêng: đọc lịch sử (parking/logs) hay thẻ (parking/cards) không phải tải kèm ảnh
  await getDb().ref(`parking/snapshots/${id}`).set({
    gate, takenAt: now, contentType: 'image/jpeg', size: buffer.length, imageBase64: buffer.toString('base64')
  });
  await getDb().ref(`parking/cameras/${gate}`).update({ lastSeen: now, lastSnapshot: id, lastSnapshotAt: now });
  return { id, used: Boolean(waiting) };
}

// Ảnh JPEG theo id (null nếu id sai dạng hoặc ảnh đã xóa)
async function loadSnapshot(id) {
  if (!SNAPSHOT_ID.test(id || '')) return null;
  const snapshot = (await getDb().ref(`parking/snapshots/${id}`).once('value')).val();
  return snapshot ? Buffer.from(snapshot.imageBase64, 'base64') : null;
}

async function callOcr(buffer, query, signal) {
  const response = await fetch(`${ocrUrl()}/ocr${query}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg' },
    body: buffer,
    signal
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return readPlate((await response.json()).detections);
}

// Ảnh → OCR → biển số. Dịch vụ OCR lỗi/tắt thì trả error để ghi chú vào lịch sử, không làm hỏng lượt qua cổng.
async function recognizePlate(buffer) {
  const signal = AbortSignal.timeout(env('OCR_TIMEOUT_MS', 8000)); // tính chung cho cả 2 lần đọc
  let result;
  try {
    result = await callOcr(buffer, '', signal);
  } catch (error) {
    console.error(`[OCR] Không gọi được dịch vụ OCR ${ocrUrl()}: ${error.message}`);
    return { plate: '', confidence: 0, text: '', error: 'OCR_OFFLINE' };
  }
  if (result.plate) return result;

  // Không ra biển số: có thể camera cho ảnh lật ngang (chữ ngược như soi gương) → lật lại đọc thêm một lần
  const mirrored = await callOcr(buffer, '?mirror=1', signal).catch(() => null);
  if (!mirrored || !mirrored.plate) return result;
  console.warn('[OCR] Ảnh camera bị lật ngang: đổi CAM_HMIRROR trong firmware/include/cam_config.h rồi nạp lại camera.');
  return mirrored;
}

// Chụp và đọc biển số ở một cổng. null nếu cổng này không có camera online.
// Kết quả: { snapshot, plate, confidence, text, error? } – error: NO_IMAGE | OCR_OFFLINE
async function capturePlate(gate) {
  const camera = (await getDb().ref(`parking/cameras/${gate}`).once('value')).val();
  if (!isOnline(camera)) return null;
  const snapshot = await requestSnapshot(gate);
  if (!snapshot) return { snapshot: '', plate: '', confidence: 0, text: '', error: 'NO_IMAGE' };
  return { snapshot: snapshot.id, ...(await recognizePlate(snapshot.buffer)) };
}

// Dịch vụ OCR còn chạy không (trang Thiết bị)
async function isOcrOnline() {
  try {
    return (await fetch(`${ocrUrl()}/health`, { signal: AbortSignal.timeout(1500) })).ok;
  } catch {
    return false;
  }
}

// Xóa ảnh cũ hơn SNAPSHOT_KEEP_DAYS ngày (mặc định 30) để không đầy Firebase (gói miễn phí 1 GB).
// id bắt đầu bằng thời điểm chụp nên lọc theo khóa là đủ; xóa từng đợt 50 ảnh cho nhẹ.
async function cleanupSnapshots() {
  const cutoff = Date.now() - env('SNAPSHOT_KEEP_DAYS', 30) * DAY_MS;
  const ref = getDb().ref('parking/snapshots');
  for (;;) {
    const old = (await ref.orderByKey().endAt(String(cutoff)).limitToFirst(50).once('value')).val();
    if (!old) return;
    await ref.update(Object.fromEntries(Object.keys(old).map((id) => [id, null])));
  }
}

module.exports = { getCameras, saveSnapshot, loadSnapshot, recognizePlate, capturePlate, isOcrOnline, cleanupSnapshots, CAMERA_ONLINE_MS };
