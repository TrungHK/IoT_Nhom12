import React, { useState } from 'react';
import { ScanLine, DoorOpen, CheckCircle2, AlertCircle, ShieldAlert, Camera } from 'lucide-react';
import { useParking } from '../context/ParkingContext';
import LogTable from '../components/LogTable';
import Notice, { useNotice } from '../components/common/Notice';
import { PlateCheckBadge, PlateComparison, SnapshotModal } from '../components/PlateCamera';
import { GATE_LABELS, formatPlate, formatTime } from '../utils/format';

const BARRIER_LABELS = { OPEN: 'ĐANG MỞ', CLOSED: 'ĐANG ĐÓNG', CLOSE: 'ĐANG ĐÓNG' };

// UC10: xác thực thẻ RFID · UC11: ghi nhận xe vào/ra – backend kiểm tra thẻ, ghi lịch sử và mở cổng
export default function GateOperationsPage() {
  const { cards, devices, parkingStatus, recentLogs, plateAlerts, verifyCard, triggerBarrier } = useParking();
  const [gate, setGate] = useState('entry');
  const [uid, setUid] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState(null);
  const [manual, setManual] = useState({ licensePlate: '', note: '' });
  const [sentGate, setSentGate] = useState('');
  const [releasing, setReleasing] = useState('');
  const [viewing, setViewing] = useState(null);
  const barrierNotice = useNotice();
  const alertNotice = useNotice();

  const quickUids = Object.values(cards)
    .filter((c) => c.status === 'active')
    .map((c) => c.uid)
    .slice(0, 6);

  const handleVerify = async (e) => {
    e.preventDefault();
    setVerifying(true);
    try {
      const res = await verifyCard(gate, uid);
      setResult(res.data);
      if (res.data.allowed) setUid('');
    } catch (error) {
      setResult({ allowed: false, message: error.message });
    } finally {
      setVerifying(false);
    }
  };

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
    const released = await alertNotice.run(
      () => verifyCard('exit', log.uid, { skipPlateCheck: true }),
      `Đã cho xe thẻ ${log.uid} ra và ghi vào lịch sử`
    );
    // Ô kết quả bên dưới đang báo "lệch biển" của chính thẻ này → không còn đúng nữa
    if (released) setResult((prev) => (prev?.log?.uid === log.uid ? null : prev));
    setReleasing('');
  };

  const card = result?.card;
  const camera = result?.log?.plateCheck ? result.log : null;

  return (
    <div className="stack-lg">
      <SnapshotModal log={viewing} onClose={() => setViewing(null)} />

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
                      {' · '}biển đăng ký <span className="mono">{owner?.licensePlate || log.licensePlate || '---'}</span>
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

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <div className="card-title">
                <ScanLine size={20} color="#60a5fa" />
                <span>UC10 & UC11 · Xác thực thẻ & ghi nhận xe vào/ra</span>
              </div>
              <div className="card-subtitle">Dùng khi đầu đọc lỗi hoặc khách đưa thẻ trực tiếp cho nhân viên</div>
            </div>
          </div>

          <form onSubmit={handleVerify} className="stack-lg" style={{ gap: 16 }}>
            <div className="form-group">
              <label className="form-label">Chọn cổng</label>
              <div className="grid-2" style={{ gap: 10 }}>
                {['entry', 'exit'].map((key) => (
                  <button key={key} type="button" className={`btn ${gate === key ? 'btn-primary' : 'btn-outline'}`}
                    onClick={() => setGate(key)} aria-pressed={gate === key}>
                    {GATE_LABELS[key]}
                  </button>
                ))}
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Mã UID thẻ RFID</label>
              <input type="text" className="form-control mono" placeholder="VD: E34B192A" value={uid}
                onChange={(e) => setUid(e.target.value)} required />
            </div>

            {quickUids.length > 0 && (
              <div>
                <div className="text-small" style={{ marginBottom: 6 }}>Chọn nhanh thẻ đang hoạt động:</div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {quickUids.map((item) => (
                    <button key={item} type="button" className="btn btn-outline btn-sm mono" onClick={() => setUid(item)}>{item}</button>
                  ))}
                </div>
              </div>
            )}

            <button type="submit" className="btn btn-success" style={{ padding: '11px 16px' }} disabled={verifying}>
              {verifying ? 'Đang xác thực...' : `Xác thực & ghi nhận ${gate === 'entry' ? 'XE VÀO' : 'XE RA'}`}
            </button>
          </form>

          {result && (
            <div className={`alert ${result.allowed ? 'alert-success' : 'alert-danger'}`} style={{ marginTop: 16 }} role="status">
              {result.allowed ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
              <div>
                <div style={{ fontWeight: 600 }}>
                  {result.message}
                  {result.allowed && ' – đã gửi lệnh mở cổng'}
                </div>
                {card && (
                  <div className="text-small">
                    {card.uid} · {card.ownerName} · {card.licensePlate || 'không có biển số'}
                  </div>
                )}
                {camera && (
                  <div className="plate-camera">
                    <span className="text-small">Camera: <strong className="mono">{formatPlate(camera.plate) || 'không đọc được biển'}</strong></span>
                    <PlateCheckBadge log={camera} />
                    {camera.snapshot && (
                      <button type="button" className="link-btn" onClick={() => setViewing(camera)}>
                        <Camera size={12} /> Xem ảnh
                      </button>
                    )}
                  </div>
                )}
                {['PLATE_MISMATCH', 'PLATE_HOLD'].includes(result.reason) && (
                  <div className="text-small">Đối chiếu ảnh trong khung cảnh báo phía trên trước khi cho xe ra.</div>
                )}
                {result.reason && <div className="text-small mono">{result.reason}</div>}
              </div>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <div className="card-title">
                <ShieldAlert size={20} color="#f59e0b" />
                <span>Mở thanh chắn thủ công</span>
              </div>
              <div className="card-subtitle">Trường hợp khẩn cấp hoặc thẻ lỗi. Mỗi lần mở được ghi vào lịch sử.</div>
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

            {['entry', 'exit'].map((key) => {
              const state = devices[key === 'entry' ? 'entryBarrier' : 'exitBarrier'];
              return (
                <div key={key} className="device-row">
                  <div>
                    <div style={{ fontWeight: 600 }}>Thanh chắn {GATE_LABELS[key].toLowerCase()} (GPIO {key === 'entry' ? 13 : 12})</div>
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

            <Notice notice={barrierNotice.notice} onClose={barrierNotice.clear} />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">Lượt qua cổng gần nhất</div>
            <div className="card-subtitle">Gồm lượt quẹt ở đầu đọc RFID và lượt nhân viên xác thực trên web (tự làm mới mỗi 5 giây)</div>
          </div>
        </div>
        <LogTable logs={recentLogs.slice(0, 5)} compact />
      </div>
    </div>
  );
}
