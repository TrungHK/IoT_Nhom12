const crypto = require('crypto');
const http = require('http');
const { getDb } = require('../config/firebase');
const { GATES } = require('../services/parkingService');
const { saveSnapshot, loadSnapshot } = require('../services/cameraService');
const { httpError } = require('../utils');

const activeStreams = new Map(); // gate → { clients: Set<res>, upstreamReq, contentType }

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
  const image = await loadSnapshot(req.params.id);
  if (!image) throw httpError(404, 'Không tìm thấy ảnh (có thể đã bị xóa sau 30 ngày)');
  res.set('Cache-Control', 'private, max-age=86400');
  res.type('image/jpeg').send(image);
}

// GET /api/camera/:gate/stream – proxy luồng MJPEG từ ESP32-CAM (dùng chung 1 kết nối tới ESP32-CAM cho nhiều trình duyệt)
async function stream(req, res) {
  const { gate } = req.params;
  if (!GATES.includes(gate)) throw httpError(400, 'gate phải là entry hoặc exit');

  const envUrl = process.env[`CAMERA_STREAM_URL_${gate.toUpperCase()}`];
  let streamUrl = envUrl || '';
  if (!streamUrl) {
    const camera = (await getDb().ref(`parking/cameras/${gate}`).once('value')).val();
    if (!camera || !camera.ipAddress) throw httpError(404, 'Camera chưa kết nối hoặc chưa có địa chỉ IP');
    const port = Number(camera.streamPort) || 81;
    streamUrl = `http://${camera.ipAddress}:${port}/stream`;
  }

  let entry = activeStreams.get(gate);
  if (!entry) {
    entry = { clients: new Set(), upstreamReq: null, contentType: '' };
    activeStreams.set(gate, entry);

    const cleanup = (errorMessage) => {
      if (activeStreams.get(gate) === entry) activeStreams.delete(gate);
      for (const client of entry.clients) {
        if (!client.headersSent && errorMessage) {
          client.status(502).json({ success: false, message: errorMessage });
        } else if (!client.writableEnded) {
          client.end();
        }
      }
      entry.clients.clear();
    };

    const upstreamReq = http.get(streamUrl, { timeout: 6000 }, (upstreamRes) => {
      if (upstreamRes.statusCode !== 200) {
        upstreamRes.resume();
        cleanup(`ESP32-CAM trả lỗi HTTP ${upstreamRes.statusCode}`);
        return;
      }
      entry.contentType = upstreamRes.headers['content-type'] || 'multipart/x-mixed-replace; boundary=frame';
      for (const client of entry.clients) {
        if (!client.headersSent) {
          client.writeHead(200, {
            'Content-Type': entry.contentType,
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            Connection: 'keep-alive'
          });
        }
      }
      upstreamRes.on('data', (chunk) => {
        for (const client of entry.clients) {
          if (!client.writableEnded) client.write(chunk);
        }
      });
      upstreamRes.on('end', () => cleanup());
      upstreamRes.on('error', () => cleanup('Mất kết nối luồng từ ESP32-CAM'));
    });

    upstreamReq.on('timeout', () => {
      upstreamReq.destroy();
      cleanup('Không kết nối được luồng stream của ESP32-CAM (hết thời gian chờ)');
    });
    upstreamReq.on('error', () => cleanup('Không kết nối được luồng stream của ESP32-CAM'));
    entry.upstreamReq = upstreamReq;
  }

  entry.clients.add(res);
  if (entry.contentType && !res.headersSent) {
    res.writeHead(200, {
      'Content-Type': entry.contentType,
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Connection: 'keep-alive'
    });
  }

  req.on('close', () => {
    entry.clients.delete(res);
    if (entry.clients.size === 0) {
      if (activeStreams.get(gate) === entry) activeStreams.delete(gate);
      if (entry.upstreamReq) entry.upstreamReq.destroy();
    }
  });
}

module.exports = { cameraAuth, upload, getSnapshot, stream };
