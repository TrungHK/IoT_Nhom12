const crypto = require('crypto');
const fs = require('fs');
const { GATES } = require('../services/parkingService');
const { saveSnapshot, snapshotPath } = require('../services/cameraService');
const { httpError } = require('../utils');

// ESP32-CAM gửi header X-Camera-Key = CAMERA_API_KEY trong .env.
// Chưa đặt khóa: chỉ cho phép khi chạy thử (NODE_ENV khác production).
function cameraAuth(req, res, next) {
  const expected = process.env.CAMERA_API_KEY || '';
  if (!expected) {
    if (process.env.NODE_ENV === 'production') return next(httpError(503, 'Chưa cấu hình CAMERA_API_KEY'));
    return next();
  }
  const given = Buffer.from(String(req.headers['x-camera-key'] || ''));
  const key = Buffer.from(expected);
  if (given.length !== key.length || !crypto.timingSafeEqual(given, key)) return next(httpError(401, 'Sai khóa camera'));
  return next();
}

// POST /api/camera/:gate/snapshot?requestId=... – thân request là ảnh JPEG
async function upload(req, res) {
  const { gate } = req.params;
  if (!GATES.includes(gate)) throw httpError(400, 'gate phải là entry hoặc exit');
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw httpError(400, 'Cần gửi ảnh JPEG (Content-Type: image/jpeg)');
  const result = await saveSnapshot(gate, String(req.query.requestId || ''), req.body);
  res.status(201).json({ success: true, data: result });
}

// GET /api/camera/snapshots/:id – xem ảnh đã chụp (nhân viên, quản lý)
async function getSnapshot(req, res) {
  const file = snapshotPath(req.params.id);
  if (!file || !fs.existsSync(file)) throw httpError(404, 'Không tìm thấy ảnh (có thể đã bị xóa sau 30 ngày)');
  res.set('Cache-Control', 'private, max-age=86400');
  res.sendFile(file);
}

module.exports = { cameraAuth, upload, getSnapshot };
