// .env.local (không commit, dành cho khóa bí mật của từng máy như CAMERA_API_KEY) được ưu tiên hơn .env
require('dotenv').config({ path: ['.env.local', '.env'] });
const app = require('./app');
const { initFirebase, getDbMode } = require('./config/firebase');
const { startBridge } = require('./services/bridgeService');
const { cleanupSnapshots } = require('./services/cameraService');

const PORT = process.env.PORT || 5000;

initFirebase(); // 1. CSDL: Firebase hoặc RAM
startBridge(); //  2. MQTT ↔ CSDL (nhận dữ liệu ESP32, gửi lệnh xuống ESP32 và ESP32-CAM)
app.listen(PORT, () => {
  console.log(`[API] Smart Parking backend: http://localhost:${PORT}/api (CSDL: ${getDbMode()})`);
});

// 3. Ảnh biển số chỉ giữ SNAPSHOT_KEEP_DAYS ngày: dọn khi khởi động và mỗi 6 giờ
const cleanup = () => cleanupSnapshots().catch((error) => console.error('[Camera] Không dọn được ảnh cũ:', error.message));
cleanup();
setInterval(cleanup, 6 * 60 * 60 * 1000).unref();
