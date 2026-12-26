import React, { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Ban } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ROLES } from '../utils/permissions';
import { PlateCameraCell, SnapshotModal } from './PlateCamera';
import { CARD_TYPE_LABELS, GATE_LABELS, SOURCE_LABELS, formatDateTime, formatDuration, formatTime } from '../utils/format';

// Kết quả một lượt qua cổng: vào / ra thành công hoặc bị từ chối (kèm lý do từ backend)
export function LogResult({ log }) {
  if (log.result === 'DENIED') {
    return (
      <span className="badge badge-danger" title={log.reason}>
        <Ban size={12} /> {log.message || 'Từ chối'}
      </span>
    );
  }
  const isEntry = log.gate === 'entry';
  return (
    <span className={`badge ${isEntry ? 'badge-success' : 'badge-info'}`}>
      {isEntry ? <ArrowDownRight size={13} /> : <ArrowUpRight size={13} />}
      {log.reason === 'MANUAL' ? 'Mở thủ công' : isEntry ? 'Xe vào' : 'Xe ra'}
    </span>
  );
}

// Bảng lịch sử xe vào/ra. compact: bảng rút gọn cho trang tổng quan và vận hành cổng.
export default function LogTable({ logs, compact = false, emptyText = 'Chưa có lượt xe nào' }) {
  const { currentUser } = useAuth();
  const canViewSnapshot = currentUser?.role === ROLES.STAFF;
  const columns = compact ? 5 : 9;
  const [viewing, setViewing] = useState(null); // lượt đang xem ảnh camera
  return (
    <div className="table-container">
      {canViewSnapshot && <SnapshotModal log={viewing} onClose={() => setViewing(null)} />}
      <table className="data-table">
        <thead>
          <tr>
            <th>Thời gian</th>
            <th>Cổng</th>
            <th>UID thẻ</th>
            {!compact && <th>Loại thẻ</th>}
            {!compact && <th>Chủ xe</th>}
            <th>Biển số</th>
            <th>Kết quả</th>
            {!compact && <th>Thời gian gửi</th>}
            {!compact && <th>Nguồn</th>}
          </tr>
        </thead>
        <tbody>
          {logs.length === 0 ? (
            <tr>
              <td colSpan={columns} className="table-empty">{emptyText}</td>
            </tr>
          ) : (
            logs.map((log) => (
              <tr key={log.id}>
                <td className="mono">{compact ? formatTime(log.timestamp) : formatDateTime(log.timestamp)}</td>
                <td>{GATE_LABELS[log.gate] || log.gate}</td>
                <td className="mono" style={{ fontWeight: 600 }}>{log.uid || '---'}</td>
                {!compact && <td>{CARD_TYPE_LABELS[log.cardType] || '---'}</td>}
                {!compact && <td>{log.ownerName || '---'}</td>}
                <td>
                  {log.licensePlate || '---'}
                  {canViewSnapshot && <PlateCameraCell log={log} onView={setViewing} />}
                </td>
                <td><LogResult log={log} /></td>
                {!compact && <td>{log.gate === 'exit' ? formatDuration(log.durationMs) : '---'}</td>}
                {!compact && (
                  <td className="text-muted" title={log.note || ''}>
                    {SOURCE_LABELS[log.source] || '---'}
                    {log.by && log.source !== 'rfid' ? <div className="text-small">{log.by}</div> : null}
                    {log.note ? <div className="text-small">Ghi chú: {log.note}</div> : null}
                  </td>
                )}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
