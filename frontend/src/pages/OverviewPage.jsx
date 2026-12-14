import React from 'react';
import { Car, CheckCircle2, AlertCircle, Activity, ArrowDownUp, WifiOff } from 'lucide-react';
import { useParking } from '../context/ParkingContext';
import LogTable from '../components/LogTable';
import { formatTime, sensorState } from '../utils/format';

// UC02: tổng quan · UC03: trạng thái từng vị trí · UC04: số chỗ trống
export default function OverviewPage() {
  const { parkingStatus, recentLogs, todayEvents, esp32Online, loaded } = useParking();
  const { slots = [], availableSlots = 0, totalSlots = 0, updatedAt } = parkingStatus;
  const occupiedSlots = Math.max(0, totalSlots - availableSlots);
  const occupancyRate = totalSlots > 0 ? Math.round((occupiedSlots / totalSlots) * 100) : 0;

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
