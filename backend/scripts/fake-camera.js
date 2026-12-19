// Giả lập 2 ESP32-CAM ở cổng vào/ra khi chưa có mạch: báo online qua MQTT, nhận lệnh chụp thì gửi ảnh có sẵn.
//   npm run camera -- --entry ../ocr-service/samples/29A-123.45.jpg --exit ../ocr-service/samples/29A-123.45.jpg
// Đang chạy thì gõ lệnh để đổi ảnh (thử xe ra khác biển lúc vào):
//   exit ../ocr-service/samples/51G-678.90.jpg
// Dùng chung broker/topic trong .env; backend phải chạy ở BACKEND_URL (mặc định http://localhost:5000).
require('dotenv').config({ path: ['.env.local', '.env'] });
const fs = require('fs');
const readline = require('readline');
const mqtt = require('mqtt');
const { TOPICS } = require('../src/config/mqtt');

const BACKEND_URL = process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 5000}`;
const argValue = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : '';
};
const images = { entry: argValue('--entry'), exit: argValue('--exit') };
if (!images.entry && !images.exit) {
  console.log('Cách dùng: npm run camera -- --entry <ảnh cổng vào> --exit <ảnh cổng ra>');
  process.exit(1);
}

const startedAt = Date.now();
const client = mqtt.connect(process.env.MQTT_BROKER_URL || 'mqtt://broker.emqx.io:1883');

// Giống ESP32-CAM thật: báo còn sống mỗi 15 giây
function heartbeat() {
  for (const gate of Object.keys(images)) {
    if (!images[gate]) continue;
    client.publish(TOPICS.cameraStatus, JSON.stringify({
      gate, ipAddress: '127.0.0.1', wifiRssi: -50, uptime: Math.round((Date.now() - startedAt) / 1000)
    }));
  }
}

async function uploadSnapshot(gate, requestId) {
  const file = images[gate];
  if (!file) return;
  try {
    const response = await fetch(`${BACKEND_URL}/api/camera/${gate}/snapshot?requestId=${encodeURIComponent(requestId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg', 'X-Camera-Key': process.env.CAMERA_API_KEY || '' },
      body: fs.readFileSync(file)
    });
    const body = await response.json().catch(() => ({}));
    console.log(`📷 ${gate}: đã gửi ${file} → HTTP ${response.status}${body.message ? ` (${body.message})` : ''}`);
  } catch (error) {
    console.log(`📷 ${gate}: không gửi được ảnh (${error.message})`);
  }
}

client.on('connect', () => {
  console.log(`Camera giả đã kết nối MQTT, gửi ảnh tới ${BACKEND_URL}`);
  console.log(`  cổng vào: ${images.entry || '(không có camera)'}\n  cổng ra:  ${images.exit || '(không có camera)'}`);
  console.log('Gõ "entry <đường dẫn ảnh>" hoặc "exit <đường dẫn ảnh>" để đổi ảnh.');
  client.subscribe(TOPICS.captureCmd);
  heartbeat();
  setInterval(heartbeat, 15000);
});

client.on('message', (topic, message) => {
  let command;
  try {
    command = JSON.parse(message.toString());
  } catch {
    return;
  }
  if (topic === TOPICS.captureCmd && images[command.gate]) uploadSnapshot(command.gate, command.requestId);
});
client.on('error', (error) => console.log(`Lỗi MQTT: ${error.message}`));

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const [gate, file] = line.trim().split(/\s+/);
  if (!['entry', 'exit'].includes(gate) || !file) return console.log('Gõ: entry <ảnh> hoặc exit <ảnh>');
  if (!fs.existsSync(file)) return console.log(`Không thấy file ${file}`);
  images[gate] = file;
  heartbeat();
  return console.log(`Đã đổi ảnh ${gate === 'entry' ? 'cổng vào' : 'cổng ra'}: ${file}`);
});
