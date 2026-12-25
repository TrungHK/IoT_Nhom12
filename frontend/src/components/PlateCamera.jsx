import React, { useEffect, useState } from 'react';
import { Camera, X, AlertTriangle } from 'lucide-react';
import { fetchSnapshotUrl } from '../services/apiClient';
import { useParking } from '../context/ParkingContext';
import { CARD_TYPE_LABELS, GATE_LABELS, PLATE_CHECKS, formatDateTime, formatPlate, formatTime } from '../utils/format';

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

// Khung tự động mở lên khi có xe quẹt thẻ vào mà camera/OCR không đọc được biển số
export function ManualPlateModal() {
  const { missingPlateCards, setEntryPlate } = useParking();
  const [dismissed, setDismissed] = useState(() => new Set());
  const [plate, setPlate] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const queue = missingPlateCards.filter((card) => !dismissed.has(`${card.uid}:${card.needsManualPlate?.at}`));
  const current = queue[0] || null;
  const eventKey = current ? `${current.uid}:${current.needsManualPlate?.at}` : '';

  useEffect(() => {
    setPlate('');
    setError('');
  }, [eventKey]);

  if (!current) return null;

  const info = current.needsManualPlate || {};
  const reasonLabel = PLATE_CHECKS[info.reason]?.label || 'Camera chưa kết nối';

  const handleDismiss = () => {
    setDismissed((prev) => new Set(prev).add(eventKey));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await setEntryPlate(current.uid, plate.trim().toUpperCase());
      setPlate('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-box" role="dialog" aria-modal="true" aria-label="Nhập biển số thủ công">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={18} color="#f59e0b" />
            <h3 style={{ fontSize: 17, fontWeight: 700 }}>Nhập biển số thủ công</h3>
            {queue.length > 1 && <span className="badge badge-warning">1 / {queue.length}</span>}
          </div>
          <button className="btn-icon" onClick={handleDismiss} aria-label="Để sau"><X size={18} /></button>
        </div>

        <p className="text-small" style={{ marginBottom: 14 }}>
          Xe vừa quẹt thẻ vào lúc <strong>{formatTime(info.at)}</strong> nhưng không đọc được biển số ({reasonLabel}).
          Nhập biển số để gắn với thẻ và đối chiếu khi xe ra.
        </p>

        <div className="device-row" style={{ marginBottom: 14, padding: '10px 14px' }}>
          <div>
            <div>
              <strong className="mono">{current.uid}</strong>
              {' · '}
              <span className={`badge ${current.cardType === 'guest' ? 'badge-warning' : 'badge-info'}`}>
                {CARD_TYPE_LABELS[current.cardType] || 'Thành viên'}
              </span>
            </div>
            {current.cardType !== 'guest' && current.ownerName && (
              <div className="text-small">{current.ownerName}{current.apartment ? ` · ${current.apartment}` : ''}</div>
            )}
          </div>
        </div>

        {info.snapshot && (
          <figure className="snapshot-figure" style={{ marginBottom: 14 }}>
            <SnapshotImage id={info.snapshot} alt="Ảnh xe lúc vào" />
          </figure>
        )}

        {error && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{error}</div>}

        <form onSubmit={handleSubmit} className="stack-lg" style={{ gap: 14 }}>
          <div className="form-group">
            <label className="form-label" htmlFor="manual-plate-input">Biển số xe *</label>
            <input
              id="manual-plate-input"
              type="text"
              className="form-control mono"
              placeholder="VD: 29A-123.45"
              value={plate}
              onChange={(e) => setPlate(e.target.value)}
              autoFocus
              required
            />
          </div>
          <div className="modal-footer" style={{ marginTop: 4 }}>
            <button type="button" className="btn btn-outline" onClick={handleDismiss} disabled={saving}>Để sau</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Đang lưu...' : 'Lưu biển số'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
