// Camera biển số (ESP32-CAM) + OCR
//   1. Thẻ hợp lệ → backend gửi MQTT cmd/capture { gate, requestId } cho camera ở cổng đó
//   2. ESP32-CAM chụp, gửi ảnh JPEG qua HTTP: POST /api/camera/:gate/snapshot?requestId=...
//   3. Backend lưu ảnh, gửi sang dịch vụ OCR (ocr-service/app.py), ghép chữ thành biển số (plate.js)
// Cổng không có camera online thì bỏ qua bước chụp, hệ thống chạy như trước.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { getDb } = require('../config/firebase');
const { TOPICS, publish } = require('../config/mqtt');
const { readPlate } = require('../plate');

const SNAPSHOT_DIR = path.resolve(process.env.SNAPSHOT_DIR || path.join(__dirname, '../../data/snapshots'));
const SNAPSHOT_ID = /^\d{13}-(entry|exit)-[0-9a-f]{6}$/;
const CAMERA_ONLINE_MS = 45 * 1000; // camera gửi trạng thái mỗi 15 giây
const DAY_MS = 24 * 60 * 60 * 1000;
const env = (name, fallback) => Number(process.env[name]) || fallback;
const ocrUrl = () => process.env.OCR_SERVICE_URL || 'http://127.0.0.1:8000';

const pending = new Map(); // requestId → { gate, resolve }

const isOnline = (camera) => Boolean(camera && camera.lastSeen) && Date.now() - camera.lastSeen < CAMERA_ONLINE_MS;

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

// Camera gửi ảnh lên: lưu file rồi trả cho lệnh chụp đang chờ (theo requestId, không có thì lệnh cũ nhất cùng cổng)
async function saveSnapshot(gate, requestId, buffer) {
  const now = Date.now();
  const id = `${now}-${gate}-${crypto.randomBytes(3).toString('hex')}`;
  await fs.promises.mkdir(SNAPSHOT_DIR, { recursive: true });
  await fs.promises.writeFile(path.join(SNAPSHOT_DIR, `${id}.jpg`), buffer);
  await getDb().ref(`parking/cameras/${gate}`).update({ lastSeen: now, lastSnapshot: id, lastSnapshotAt: now });

  let waiting = pending.get(requestId);
  if (!waiting) waiting = [...pending.values()].find((item) => item.gate === gate);
  if (waiting) waiting.resolve({ id, buffer });
  return { id, used: Boolean(waiting) };
}

// Đường dẫn file ảnh theo id (null nếu id sai dạng – chặn đọc file ngoài thư mục ảnh)
const snapshotPath = (id) => (SNAPSHOT_ID.test(id || '') ? path.join(SNAPSHOT_DIR, `${id}.jpg`) : null);

// Ảnh → OCR → biển số. Dịch vụ OCR lỗi/tắt thì trả error để ghi chú vào lịch sử, không làm hỏng lượt qua cổng.
async function recognizePlate(buffer) {
  try {
    const response = await fetch(`${ocrUrl()}/ocr`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg' },
      body: buffer,
      signal: AbortSignal.timeout(env('OCR_TIMEOUT_MS', 8000))
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { detections } = await response.json();
    return readPlate(detections);
  } catch (error) {
    console.error(`[OCR] Không gọi được dịch vụ OCR ${ocrUrl()}: ${error.message}`);
    return { plate: '', confidence: 0, text: '', error: 'OCR_OFFLINE' };
  }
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

// Xóa ảnh cũ hơn SNAPSHOT_KEEP_DAYS ngày (mặc định 30) để không đầy ổ cứng
async function cleanupSnapshots() {
  const cutoff = Date.now() - env('SNAPSHOT_KEEP_DAYS', 30) * DAY_MS;
  const files = await fs.promises.readdir(SNAPSHOT_DIR).catch(() => []);
  for (const file of files) {
    const takenAt = Number(file.split('-')[0]);
    if (takenAt && takenAt < cutoff) await fs.promises.unlink(path.join(SNAPSHOT_DIR, file)).catch(() => {});
  }
}

module.exports = { getCameras, saveSnapshot, snapshotPath, recognizePlate, capturePlate, isOcrOnline, cleanupSnapshots, CAMERA_ONLINE_MS };
