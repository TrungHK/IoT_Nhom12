require('dotenv').config();
const app = require('./app');
const { initFirebase, getDbMode } = require('./config/firebase');
const { startBridge } = require('./services/bridgeService');

const PORT = process.env.PORT || 5000;

initFirebase(); // 1. CSDL: Firebase hoặc RAM
startBridge(); //  2. MQTT ↔ CSDL (nhận dữ liệu ESP32, gửi lệnh xuống ESP32)
app.listen(PORT, () => {
  console.log(`[API] Smart Parking backend: http://localhost:${PORT}/api (CSDL: ${getDbMode()})`);
});
