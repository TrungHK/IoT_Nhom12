// Giả lập ESP32 để thử backend khi chưa có phần cứng (dùng chung broker/topic trong .env):
//   npm run esp32 -- status 1,0,0,1   gửi trạng thái 4 ô (1 = có xe)
//   npm run esp32 -- in E34B192A      quẹt thẻ ở cổng vào, in kết quả backend trả về
//   npm run esp32 -- out E34B192A     quẹt thẻ ở cổng ra
//   npm run esp32 -- button entry     nhân viên bấm nút mở cổng tại chỗ
//   npm run esp32 -- telemetry        gửi tình trạng thiết bị
require('dotenv').config();
const mqtt = require('mqtt');
const { TOPICS } = require('../src/config/mqtt');

const [command, arg] = process.argv.slice(2);
const client = mqtt.connect(process.env.MQTT_BROKER_URL || 'mqtt://broker.emqx.io:1883');
const send = (topic, payload) => client.publish(topic, JSON.stringify(payload));

function finish(message) {
  if (message) console.log(message);
  client.end(false, () => process.exit(0));
}

client.on('connect', () => {
  if (command === 'status') {
    const occupied = (arg || '0,0,0,0').split(',').map((x) => x.trim() === '1');
    send(TOPICS.status, {
      available: occupied.filter((o) => !o).length,
      total: occupied.length,
      slots: occupied.map((isOccupied, i) => ({ id: i + 1, isOccupied }))
    });
    finish(`Đã gửi trạng thái: ${occupied.filter((o) => !o).length}/${occupied.length} chỗ trống`);
  } else if (command === 'telemetry') {
    send(TOPICS.telemetry, {
      ipAddress: '192.168.1.105', wifiRssi: -58, uptime: 3600, rfidEntryStatus: 'OK', rfidExitStatus: 'OK',
      lcdStatus: 'OK', entryBarrier: 'CLOSED', exitBarrier: 'CLOSED'
    });
    finish('Đã gửi telemetry');
  } else if (command === 'button' && ['entry', 'exit'].includes(arg)) {
    send(TOPICS.barrierEvent, { gate: arg, action: 'OPEN', source: 'button' });
    finish(`Đã báo bấm nút mở cổng ${arg}`);
  } else if ((command === 'in' || command === 'out') && arg) {
    const gate = command === 'in' ? 'entry' : 'exit';
    client.on('message', (topic, message) => {
      console.log(`← ${topic} ${message}`);
      if (topic === TOPICS.rfidResult) setTimeout(finish, 500); // chờ thêm lệnh mở cổng (nếu có)
    });
    client.subscribe([TOPICS.rfidResult, TOPICS.barrierCmd], () => {
      console.log(`→ quẹt thẻ ${arg.toUpperCase()} ở cổng ${gate}`);
      send(TOPICS.rfidEvent, { gate, uid: arg.toUpperCase() });
    });
    // Cổng có camera: backend chờ ảnh (CAMERA_TIMEOUT_MS 6 s) + OCR (OCR_TIMEOUT_MS 8 s) rồi mới trả lời
    setTimeout(() => finish('Không nhận được phản hồi từ backend sau 15 giây (backend đã chạy chưa?)'), 15000);
  } else {
    finish('Cách dùng: npm run esp32 -- status 1,0,0,1 | in <UID> | out <UID> | button <entry|exit> | telemetry');
  }
});
client.on('error', (error) => finish(`Lỗi MQTT: ${error.message}`));
