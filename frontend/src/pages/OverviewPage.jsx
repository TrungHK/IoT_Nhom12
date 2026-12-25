import React, { useState } from 'react';
import { Car, CheckCircle2, AlertCircle, Activity, ArrowDownUp, WifiOff, DoorOpen, ShieldAlert, Camera } from 'lucide-react';
import { useParking } from '../context/ParkingContext';
import { useAuth } from '../context/AuthContext';
import LogTable from '../components/LogTable';
import Notice, { useNotice } from '../components/common/Notice';
import { PlateComparison } from '../components/PlateCamera';
import { ROLES } from '../utils/permissions';
import { GATE_LABELS, formatPlate, formatTime, sensorState } from '../utils/format';

const BARRIER_LABELS = { OPEN: 'ĐANG MỞ', CLOSED: 'ĐANG ĐÓNG', CLOSE: 'ĐANG ĐÓNG' };

// Tổng quan, sơ đồ chỗ trống, và điều khiển thanh chắn thủ công / xử lý lệch biển (dành cho nhân viên)
export default function OverviewPage() {
  const { currentUser } = useAuth();
  const isStaff = currentUser?.role === ROLES.STAFF;
  const {
    parkingStatus, recentLogs, todayEvents, esp32Online, loaded,
    cards, devices, plateAlerts, verifyCard, triggerBarrier
  } = useParking();

  const [manual, setManual] = useState({ licensePlate: '', note: '' });
  const [sentGate, setSentGate] = useState('');
  const [releasing, setReleasing] = useState('');
  const barrierNotice = useNotice();
  const alertNotice = useNotice();

  const { slots = [], availableSlots = 0, totalSlots = 0, updatedAt } = parkingStatus;
  const occupiedSlots = Math.max(0, totalSlots - availableSlots);
  const occupancyRate = totalSlots > 0 ? Math.round((occupiedSlots / totalSlots) * 100) : 0;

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
      {loaded && !esp32Online && (
        <div className="alert alert-danger">
          <WifiOff size={16} />
          <span>
            {updatedAt
              ? `Mất kết nối ESP32 – dữ liệu dưới đây cập nhật lần cuối lúc ${formatTime(updatedAt)}.`
              : 'Chưa nhận được dữ liệu từ ESP32.'}
          </span>
        </div>
      )}

      {isStaff && (plateAlerts.length > 0 || alertNotice.notice) && (
        <div className="card card-alert">
          <div className="card-header">
            <div>
              <div className="card-title">
                <Camera size={20} color="#ef4444" />
                <span>Cảnh báo lệch biển số – xe đang bị giữ ở cổng ra</span>
              </div>
              <div className="card-subtitle">
                Biển chụp lúc ra khác biển lúc vào nên cổng chưa mở. Đối chiếu xe với ảnh lúc vào:
                đúng xe thì bấm cho ra; khác xe thì giữ lại và báo quản lý.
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

      <div className="grid-4">
        <div className="stat-card">
          <div>
            <div className="stat-label">Chỗ trống hiện tại</div>
            <div className="stat-value" style={{ color: 'var(--success)' }}>
              {availableSlots} <span style={{ fontSize: 15, color: 'var(--text-muted)' }}>/ {totalSlots}</span>
            </div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}>
            <CheckCircle2 size={24} />
          </div>
        </div>

        <div className="stat-card">
          <div>
            <div className="stat-label">Vị trí đã có xe</div>
            <div className="stat-value" style={{ color: 'var(--danger)' }}>{occupiedSlots}</div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}>
            <Car size={24} />
          </div>
        </div>

        <div className="stat-card">
          <div>
            <div className="stat-label">Tỷ lệ lấp đầy</div>
            <div className="stat-value">{occupancyRate}%</div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--primary-soft)', color: 'var(--primary)' }}>
            <Activity size={24} />
          </div>
        </div>

        <div className="stat-card">
          <div>
            <div className="stat-label">Lượt quẹt thẻ hôm nay</div>
            <div className="stat-value">{todayEvents}</div>
          </div>
          <div className="stat-icon" style={{ backgroundColor: 'var(--info-soft)', color: '#818cf8' }}>
            <ArrowDownUp size={24} />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">Sơ đồ {totalSlots || ''} vị trí đỗ xe</div>
            <div className="card-subtitle">
              Cảm biến siêu âm HC-SR04 qua ESP32 · cập nhật lúc {formatTime(updatedAt)} (tự làm mới mỗi 5 giây)
            </div>
          </div>
          <span className={`badge ${availableSlots > 0 ? 'badge-success' : 'badge-danger'}`}>
            {availableSlots > 0 ? `Còn ${availableSlots} chỗ trống` : 'BÃI XE ĐÃ ĐẦY'}
          </span>
        </div>

        {slots.length === 0 ? (
          <div className="table-empty">Chưa có dữ liệu vị trí đỗ</div>
        ) : (
          <div className="grid-4">
            {slots.map((slot) => {
              const occupied = slot.isOccupied;
              const sensor = sensorState(slot.distance);
              return (
                <div key={slot.id} className={`slot-card ${occupied ? 'slot-occupied' : 'slot-free'}`}>
                  <div className="slot-header">
                    <span>VỊ TRÍ #{slot.id}</span>
                    {occupied ? (
                      <span className="badge badge-danger"><AlertCircle size={12} /> Có xe</span>
                    ) : (
                      <span className="badge badge-success"><CheckCircle2 size={12} /> Trống</span>
                    )}
                  </div>
                  <Car size={52} color={occupied ? '#ef4444' : '#475569'} style={{ opacity: occupied ? 1 : 0.35 }} />
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {sensor.ok ? (
                      <>Khoảng cách đo: <span className="mono" style={{ color: 'var(--text-primary)' }}>{slot.distance} cm</span></>
                    ) : (
                      <span style={{ color: 'var(--warning)' }}>Cảm biến: {sensor.label}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {isStaff && (
        <div className="card">
          <div className="card-header">
            <div>
              <div className="card-title">
                <ShieldAlert size={20} color="#f59e0b" />
                <span>Mở thanh chắn thủ công</span>
              </div>
              <div className="card-subtitle">Trường hợp khẩn cấp, đầu đọc lỗi hoặc khách quên thẻ. Mỗi lần mở được ghi vào lịch sử.</div>
            </div>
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
      )}

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">Hoạt động vào / ra gần nhất</div>
            <div className="card-subtitle">10 lượt quẹt thẻ mới nhất tại cổng, gồm cả lượt bị từ chối</div>
          </div>
        </div>
        <LogTable logs={recentLogs} compact />
      </div>
    </div>
  );
}
