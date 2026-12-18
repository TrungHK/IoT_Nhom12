import React from 'react';
import { Cpu, Radio, Monitor, Activity, Server, Camera } from 'lucide-react';
import { useParking } from '../context/ParkingContext';
import { formatDateTime, sensorState } from '../utils/format';

const SENSOR_PINS = { 1: 'GPIO 25 / 26', 2: 'GPIO 27 / 14', 3: 'GPIO 32 / 33', 4: 'GPIO 15 / 34' };

function signalLabel(rssi) {
  if (typeof rssi !== 'number') return '';
  if (rssi >= -60) return 'mạnh';
  if (rssi >= -75) return 'trung bình';
  return 'yếu';
}

function formatUptime(seconds) {
  if (!(seconds > 0)) return '---';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours ? `${hours} giờ ${minutes} phút` : `${minutes} phút`;
}

// Trạng thái do ESP32 tự báo (telemetry): "OK" là bình thường, chưa gửi thì hiện "---"
function HardwareBadge({ value }) {
  if (!value) return <span className="badge badge-muted">---</span>;
  return <span className={`badge ${value === 'OK' ? 'badge-success' : 'badge-danger'}`}>{value}</span>;
}

function Row({ label, children }) {
  return (
    <div className="kv-row">
      <span className="text-muted">{label}</span>
      <span>{children}</span>
    </div>
  );
}

// UC12: theo dõi trạng thái thiết bị – dữ liệu từ GET /api/devices (telemetry ESP32) và trạng thái bãi
export default function DevicesPage() {
  const { devices, parkingStatus } = useParking();
  const { slots = [], availableSlots = 0, totalSlots = 0 } = parkingStatus;
  const online = Boolean(devices.esp32Online);
  const hasTelemetry = Boolean(devices.ipAddress || devices.rfidEntryStatus);

  return (
    <div className="stack-lg">
      {!hasTelemetry && (
        <div className="alert alert-info">
          ESP32 chưa gửi telemetry (topic smartparking/telemetry) nên chưa có IP, Wi-Fi và tình trạng đầu đọc.
          Trạng thái online vẫn tính theo dữ liệu cảm biến gửi lên mỗi 2 giây.
        </div>
      )}

      <div className="grid-3">
        <div className="card">
          <div className="card-header" style={{ marginBottom: 12 }}>
            <div className="card-title"><Cpu size={18} color="#60a5fa" /> ESP32 Controller</div>
            <span className={`badge ${online ? 'badge-success' : 'badge-danger'}`}>{online ? 'Online' : 'Offline'}</span>
          </div>
          <div className="stack-lg" style={{ gap: 8, fontSize: 13 }}>
            <Row label="Lần cuối gửi dữ liệu"><span className="mono">{formatDateTime(devices.lastSeen)}</span></Row>
            <Row label="Địa chỉ IP"><span className="mono">{devices.ipAddress || '---'}</span></Row>
            <Row label="Tín hiệu Wi-Fi">
              <span className="mono">{typeof devices.wifiRssi === 'number' ? `${devices.wifiRssi} dBm (${signalLabel(devices.wifiRssi)})` : '---'}</span>
            </Row>
            <Row label="Thời gian chạy">{formatUptime(devices.uptime)}</Row>
          </div>
        </div>

        <div className="card">
          <div className="card-header" style={{ marginBottom: 12 }}>
            <div className="card-title"><Radio size={18} color="#818cf8" /> Đầu đọc RFID RC522</div>
          </div>
          <div className="stack-lg" style={{ gap: 8, fontSize: 13 }}>
            <Row label="RC522 #1 (cổng vào, SS 5)"><HardwareBadge value={devices.rfidEntryStatus} /></Row>
            <Row label="RC522 #2 (cổng ra, SS 4)"><HardwareBadge value={devices.rfidExitStatus} /></Row>
            <Row label="Servo cổng vào / ra">
              <span className="mono">{devices.entryBarrier || '---'} / {devices.exitBarrier || '---'}</span>
            </Row>
          </div>
        </div>

        <div className="card">
          <div className="card-header" style={{ marginBottom: 12 }}>
            <div className="card-title"><Monitor size={18} color="#10b981" /> LCD 16x2 I2C (0x27)</div>
            <HardwareBadge value={devices.lcdStatus} />
          </div>
          <div className="lcd-screen">
            <div>SMART PARKING</div>
            <div>Slots: {availableSlots}/{totalSlots} {totalSlots > 0 && availableSlots === 0 ? '[FULL]' : ''}</div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title"><Camera size={18} color="#f59e0b" /> Camera biển số (ESP32-CAM) & OCR</div>
            <div className="card-subtitle">
              Cổng có camera online: quẹt thẻ hợp lệ → chụp biển số → so biển lúc ra với lúc vào.
              Camera offline thì xe vẫn qua cổng bình thường, chỉ không kiểm tra biển số.
            </div>
          </div>
          <span className={`badge ${devices.ocrOnline ? 'badge-success' : 'badge-danger'}`}>
            OCR {devices.ocrOnline ? 'đang chạy' : 'chưa chạy'}
          </span>
        </div>
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Camera</th>
                <th>Trạng thái</th>
                <th>Địa chỉ IP</th>
                <th>Tín hiệu Wi-Fi</th>
                <th>Ảnh gần nhất</th>
              </tr>
            </thead>
            <tbody>
              {['entry', 'exit'].map((gate) => {
                const camera = devices.cameras?.[gate] || {};
                return (
                  <tr key={gate}>
                    <td style={{ fontWeight: 600 }}>ESP32-CAM · {gate === 'entry' ? 'cổng vào' : 'cổng ra'}</td>
                    <td>
                      <span className={`badge ${camera.online ? 'badge-success' : 'badge-muted'}`}>
                        {camera.online ? 'Online' : camera.lastSeen ? 'Offline' : 'Chưa kết nối'}
                      </span>
                    </td>
                    <td className="mono">{camera.ipAddress || '---'}</td>
                    <td className="mono">{typeof camera.wifiRssi === 'number' ? `${camera.wifiRssi} dBm (${signalLabel(camera.wifiRssi)})` : '---'}</td>
                    <td className="mono">{formatDateTime(camera.lastSnapshotAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div className="card-title"><Server size={18} color="#60a5fa" /> Kết nối hệ thống</div>
        </div>
        <div className="stack-lg" style={{ gap: 8, fontSize: 13 }}>
          <Row label="Backend ↔ MQTT broker">
            <span className={`badge ${devices.mqttConnected ? 'badge-success' : 'badge-danger'}`}>
              {devices.mqttConnected ? 'Đã kết nối' : 'Mất kết nối'}
            </span>
          </Row>
          <Row label="ESP32 → backend (dữ liệu trong 30 giây gần nhất)">
            <span className={`badge ${online ? 'badge-success' : 'badge-danger'}`}>{online ? 'Đang nhận' : 'Không nhận được'}</span>
          </Row>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">
              <Activity size={20} color="#10b981" />
              <span>UC12 · Cảm biến siêu âm HC-SR04</span>
            </div>
            <div className="card-subtitle">Khoảng cách ≤ 15 cm được tính là có xe. "Không đo được": kiểm tra dây nối hoặc vật cản.</div>
          </div>
        </div>
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Cảm biến</th>
                <th>Chân Trig / Echo</th>
                <th>Khoảng cách đo</th>
                <th>Phát hiện</th>
                <th>Tình trạng</th>
              </tr>
            </thead>
            <tbody>
              {slots.length === 0 ? (
                <tr><td colSpan="5" className="table-empty">Chưa có dữ liệu cảm biến</td></tr>
              ) : (
                slots.map((slot) => {
                  const sensor = online ? sensorState(slot.distance) : { ok: false, label: 'ESP32 offline' };
                  return (
                    <tr key={slot.id}>
                      <td style={{ fontWeight: 600 }}>HC-SR04 · Vị trí #{slot.id}</td>
                      <td className="mono">{SENSOR_PINS[slot.id] || '---'}</td>
                      <td className="mono">{sensorState(slot.distance).ok ? `${slot.distance} cm` : '---'}</td>
                      <td>
                        <span className={`badge ${slot.isOccupied ? 'badge-danger' : 'badge-success'}`}>
                          {slot.isOccupied ? 'Có xe' : 'Trống'}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${sensor.ok ? 'badge-success' : 'badge-warning'}`}>{sensor.label}</span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
