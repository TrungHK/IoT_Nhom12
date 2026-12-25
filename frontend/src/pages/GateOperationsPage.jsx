import React, { useState } from 'react';
import { DoorOpen, ShieldAlert, Camera } from 'lucide-react';
import { useParking } from '../context/ParkingContext';
import LogTable from '../components/LogTable';
import Notice, { useNotice } from '../components/common/Notice';
import { PlateComparison } from '../components/PlateCamera';
import { GATE_LABELS, formatPlate, formatTime } from '../utils/format';

const BARRIER_LABELS = { OPEN: 'ĐANG MỞ', CLOSED: 'ĐANG ĐÓNG', CLOSE: 'ĐANG ĐÓNG' };

// Vận hành cổng: xử lý cảnh báo lệch biển số, mở thanh chắn thủ công và theo dõi lượt qua cổng gần nhất
export default function GateOperationsPage() {
  const { cards, devices, parkingStatus, recentLogs, plateAlerts, verifyCard, triggerBarrier } = useParking();
  const [manual, setManual] = useState({ licensePlate: '', note: '' });
  const [sentGate, setSentGate] = useState('');
  const [releasing, setReleasing] = useState('');
  const barrierNotice = useNotice();
  const alertNotice = useNotice();

  // Mở cổng thủ công (thẻ hỏng, khách quên thẻ...) – backend ghi lịch sử kèm biển số và lý do
  const handleManualOpen = async (targetGate) => {
    const ok = await barrierNotice.run(
      () => triggerBarrier(targetGate, 'OPEN', manual),
      `Đã gửi lệnh mở ${GATE_LABELS[targetGate].toLowerCase()} và ghi vào lịch sử`
    );
    if (ok) {
      setManual({ licensePlate: '', note: '' });
      setSentGate(targetGate);
      setTimeout(() => setSentGate(''), 4000);
    }
  };

  // Nhân viên đã ra đối chiếu xe với ảnh lúc vào: cho xe ra (không chụp lại) và ghi lịch sử
  const handleRelease = async (log) => {
    setReleasing(log.uid);
    await alertNotice.run(
      () => verifyCard('exit', log.uid, { skipPlateCheck: true }),
      `Đã cho xe thẻ ${log.uid} ra và ghi vào lịch sử`
    );
    setReleasing('');
  };

  return (
    <div className="stack-lg">
      {(plateAlerts.length > 0 || alertNotice.notice) && (
        <div className="card card-alert">
          <div className="card-header">
            <div>
              <div className="card-title">
                <Camera size={20} color="#ef4444" />
                <span>Cảnh báo lệch biển số – xe đang bị giữ ở cổng ra</span>
              </div>
              <div className="card-subtitle">
                Biển chụp lúc ra khác biển lúc vào nên cổng chưa mở. Ra đối chiếu xe với ảnh lúc vào:
                đúng xe (camera đọc sai) thì bấm cho xe ra; khác xe thì giữ xe lại và báo quản lý.
              </div>
            </div>
          </div>
          <div className="stack-lg" style={{ gap: 16 }}>
            {plateAlerts.map((log) => {
              const owner = cards[log.uid];
              return (
                <div key={log.id} className="plate-alert">
                  <div className="plate-alert-info">
                    <div>
                      <strong className="mono">{log.uid}</strong> · {owner?.ownerName || log.ownerName || 'Chưa rõ chủ xe'}
                    </div>
                    <div className="text-small">
                      {formatTime(log.timestamp)} · lúc vào <strong className="mono">{formatPlate(log.expectedPlate) || '?'}</strong>
                      {' → '}lúc ra <strong className="mono">{formatPlate(log.plate) || '?'}</strong>
                    </div>
                  </div>
                  <PlateComparison log={log} />
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button className="btn btn-success" disabled={releasing === log.uid} onClick={() => handleRelease(log)}>
                      <DoorOpen size={16} />
                      <span>{releasing === log.uid ? 'Đang mở cổng...' : 'Đã kiểm tra đúng xe – cho ra'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
            <Notice notice={alertNotice.notice} onClose={alertNotice.clear} />
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">
              <ShieldAlert size={20} color="#f59e0b" />
              <span>Mở thanh chắn thủ công</span>
            </div>
            <div className="card-subtitle">Trường hợp khẩn cấp, đầu đọc lỗi hoặc khách quên thẻ. Mỗi lần mở được ghi vào lịch sử.</div>
          </div>
          <span className="badge badge-primary">Còn {parkingStatus.availableSlots}/{parkingStatus.totalSlots} chỗ</span>
        </div>

        <div className="stack-lg" style={{ gap: 14 }}>
          <div className="grid-2" style={{ gap: 12 }}>
            <div className="form-group">
              <label className="form-label">Biển số xe (tùy chọn)</label>
              <input type="text" className="form-control" placeholder="VD: 29A-123.45" value={manual.licensePlate}
                onChange={(e) => setManual({ ...manual, licensePlate: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label">Lý do (tùy chọn)</label>
              <input type="text" className="form-control" placeholder="VD: Khách quên thẻ" value={manual.note}
                onChange={(e) => setManual({ ...manual, note: e.target.value })} />
            </div>
          </div>

          <div className="grid-2" style={{ gap: 12 }}>
            {['entry', 'exit'].map((key) => {
              const state = devices[key === 'entry' ? 'entryBarrier' : 'exitBarrier'];
              return (
                <div key={key} className="device-row">
                  <div>
                    <div style={{ fontWeight: 600 }}>Thanh chắn {GATE_LABELS[key].toLowerCase()}</div>
                    <div className="text-small">
                      Trạng thái: <strong>{BARRIER_LABELS[state] || 'Chưa có dữ liệu từ ESP32'}</strong>
                    </div>
                  </div>
                  <button className="btn btn-primary" disabled={sentGate === key} onClick={() => handleManualOpen(key)}>
                    <DoorOpen size={16} />
                    <span>{sentGate === key ? 'Đã gửi lệnh' : `Mở ${GATE_LABELS[key].toLowerCase()}`}</span>
                  </button>
                </div>
              );
            })}
          </div>

          <Notice notice={barrierNotice.notice} onClose={barrierNotice.clear} />
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">Lượt qua cổng gần nhất</div>
            <div className="card-subtitle">Các lượt quẹt thẻ ở đầu đọc RFID và lượt mở cổng thủ công (tự làm mới mỗi 5 giây)</div>
          </div>
        </div>
        <LogTable logs={recentLogs.slice(0, 5)} compact />
      </div>
    </div>
  );
}
