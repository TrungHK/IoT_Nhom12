import React, { useEffect, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { fetchSnapshotUrl } from '../services/apiClient';
import { GATE_LABELS, PLATE_CHECKS, formatDateTime, formatPlate } from '../utils/format';

// Ảnh ESP32-CAM chụp ở cổng (tải kèm token đăng nhập)
export function SnapshotImage({ id, alt }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setUrl('');
    setError('');
    if (!id) return undefined;
    let cancelled = false;
    let objectUrl = '';
    fetchSnapshotUrl(id)
      .then((value) => {
        objectUrl = value;
        if (cancelled) URL.revokeObjectURL(value);
        else setUrl(value);
      })
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);

  if (!id) return <div className="snapshot-empty">Không có ảnh</div>;
  if (error) return <div className="snapshot-empty">{error}</div>;
  if (!url) return <div className="snapshot-empty">Đang tải ảnh...</div>;
  return <img className="snapshot-img" src={url} alt={alt} />;
}

// Nhãn kết quả so biển số; di chuột vào để xem biển dùng để so
export function PlateCheckBadge({ log }) {
  const check = PLATE_CHECKS[log.plateCheck];
  if (!check) return null;
  const reference = log.gate === 'exit' ? 'Biển lúc vào' : 'Biển đăng ký';
  const title = log.expectedPlate ? `${reference}: ${formatPlate(log.expectedPlate)}` : '';
  return <span className={`badge ${check.badge}`} title={title}>{check.label}</span>;
}

// Ảnh lúc vào và lúc ra đặt cạnh nhau để nhân viên đối chiếu
export function PlateComparison({ log }) {
  const isExit = log.gate === 'exit';
  const read = formatPlate(log.plate) || 'không đọc được';
  return (
    <div className={isExit ? 'grid-2' : undefined} style={{ gap: 12 }}>
      {isExit && (
        <figure className="snapshot-figure">
          <SnapshotImage id={log.entrySnapshot} alt="Ảnh xe lúc vào" />
          <figcaption>Lúc vào · <strong className="mono">{formatPlate(log.expectedPlate) || 'không đọc được'}</strong></figcaption>
        </figure>
      )}
      <figure className="snapshot-figure">
        <SnapshotImage id={log.snapshot} alt={`Ảnh xe ${isExit ? 'lúc ra' : 'lúc vào'}`} />
        <figcaption>
          {isExit ? 'Lúc ra' : 'Lúc vào'} · <strong className="mono">{read}</strong>
          {!isExit && log.expectedPlate ? <> · biển đăng ký <span className="mono">{formatPlate(log.expectedPlate)}</span></> : null}
        </figcaption>
      </figure>
    </div>
  );
}

// Ô "biển số" trong bảng lịch sử: biển camera đọc được + kết quả so, bấm để xem ảnh
export function PlateCameraCell({ log, onView }) {
  if (!log.plateCheck) return null;
  return (
    <div className="plate-camera">
      {log.snapshot ? (
        <button type="button" className="link-btn" onClick={() => onView(log)} title="Xem ảnh camera">
          <Camera size={12} /> {formatPlate(log.plate) || 'Xem ảnh'}
        </button>
      ) : null}
      <PlateCheckBadge log={log} />
    </div>
  );
}

export function SnapshotModal({ log, onClose }) {
  useEffect(() => {
    if (!log) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [log, onClose]);

  if (!log) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={`modal-box${log.gate === 'exit' ? ' modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label="Ảnh camera biển số"
        onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ fontSize: 17, fontWeight: 700 }}>
            Ảnh camera · {GATE_LABELS[log.gate]} · thẻ <span className="mono">{log.uid}</span>
          </h3>
          <button className="btn-icon" onClick={onClose} aria-label="Đóng"><X size={18} /></button>
        </div>
        <PlateComparison log={log} />
        <div className="text-small" style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>{formatDateTime(log.timestamp)}</span>
          <PlateCheckBadge log={log} />
          {log.plateText ? <span>· OCR đọc: <span className="mono">{log.plateText}</span></span> : null}
        </div>
      </div>
    </div>
  );
}
