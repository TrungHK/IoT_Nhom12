import React, { useState } from 'react';
import { CreditCard, Plus, Lock, Unlock, Trash2, X, RotateCcw } from 'lucide-react';
import { useParking } from '../context/ParkingContext';
import { useAuth } from '../context/AuthContext';
import Notice, { useNotice } from '../components/common/Notice';
import { ROLES } from '../utils/permissions';
import { CARD_STATUS, cardStatusOf, formatDateTime, normalizeUid } from '../utils/format';

const EMPTY_FORM = { uid: '', licensePlate: '', phone: '', validHours: '' };
const VALIDITY_OPTIONS = [
  { value: '', label: 'Đến hết ngày hôm nay' },
  { value: '4', label: '4 giờ' },
  { value: '8', label: '8 giờ' },
  { value: '24', label: '24 giờ' }
];

// UC08: quản lý thẻ khách (quản lý) · UC09: cấp thẻ RFID tạm thời (quản lý, nhân viên)
// Thẻ khách tự chuyển sang "Đã thu hồi" khi xe ra cổng; muốn dùng lại thì cấp lại.
export default function GuestCardsPage() {
  const { cards, upsertCard, toggleCardStatus, deleteCard } = useParking();
  const { currentUser } = useAuth();
  const isManager = currentUser?.role === ROLES.MANAGER;
  const { notice, setNotice, clear, run } = useNotice();
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const guestCards = Object.values(cards)
    .filter((c) => c.cardType === 'guest')
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const inUse = guestCards.filter((c) => cardStatusOf(c) === 'active').length;

  const openModal = (uid = '') => {
    clear();
    setForm({ ...EMPTY_FORM, uid });
    setShowModal(true);
  };

  const handleIssue = async (e) => {
    e.preventDefault();
    setSaving(true);
    const uid = normalizeUid(form.uid);
    const plate = form.licensePlate.trim().toUpperCase();
    const saved = await run(
      () => upsertCard({
        uid,
        cardType: 'guest',
        ownerName: `Khách ${plate}`,
        licensePlate: plate,
        phone: form.phone,
        status: 'active',
        // bỏ trống → backend mặc định hết hạn lúc 23:59 hôm nay
        expiresAt: form.validHours ? Date.now() + Number(form.validHours) * 3600000 : undefined
      }),
      `Đã cấp thẻ ${uid} cho xe ${plate}`
    );
    setSaving(false);
    if (saved) setShowModal(false);
  };

  const handleToggle = (card) => {
    const text = card.status === 'active' ? 'Đã khóa' : 'Đã kích hoạt lại';
    run(() => toggleCardStatus(card.uid), `${text} thẻ ${card.uid}`);
  };

  const handleDelete = (card) => {
    if (window.confirm(`Xóa thẻ khách ${card.uid} khỏi hệ thống? Không thể hoàn tác.`)) {
      run(() => deleteCard(card.uid), `Đã xóa thẻ ${card.uid}`);
    }
  };

  return (
    <div className="stack-lg">
      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">
              <CreditCard size={20} color="#f59e0b" />
              <span>{isManager ? 'UC08 · Quản lý thẻ khách vãng lai' : 'UC09 · Cấp thẻ RFID tạm thời'}</span>
            </div>
            <div className="card-subtitle">
              {inUse} thẻ đang lưu hành · thẻ tự thu hồi khi xe ra cổng, quá hạn thì bị từ chối ở cổng vào
            </div>
          </div>
          <button className="btn btn-primary" onClick={() => openModal()}>
            <Plus size={16} />
            <span>Cấp thẻ tạm thời (UC09)</span>
          </button>
        </div>

        {!showModal && notice && <div style={{ marginBottom: 14 }}><Notice notice={notice} onClose={clear} /></div>}

        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>UID thẻ</th>
                <th>Biển số xe</th>
                <th>SĐT liên hệ</th>
                <th>Cập nhật bởi</th>
                <th>Cập nhật lúc</th>
                <th>Hạn dùng</th>
                <th>Trạng thái</th>
                <th style={{ textAlign: 'right' }}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {guestCards.length === 0 ? (
                <tr><td colSpan="8" className="table-empty">Chưa có thẻ khách nào</td></tr>
              ) : (
                guestCards.map((card) => {
                  const statusKey = cardStatusOf(card);
                  const status = CARD_STATUS[statusKey];
                  const canReissue = statusKey === 'returned' || statusKey === 'expired';
                  return (
                    <tr key={card.uid}>
                      <td className="mono" style={{ fontWeight: 700 }}>{card.uid}</td>
                      <td>{card.licensePlate || '---'}</td>
                      <td>{card.phone || '---'}</td>
                      <td className="text-muted">{card.updatedBy || 'Hệ thống'}</td>
                      <td className="mono">{formatDateTime(card.updatedAt || card.createdAt)}</td>
                      <td className="mono">{formatDateTime(card.expiresAt)}</td>
                      <td>
                        <span className={`badge ${status.badge}`}>{status.label}</span>
                        {card.inside && <span className="badge badge-primary" style={{ marginLeft: 6 }}>Xe trong bãi</span>}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {canReissue && !card.inside && (
                          <button className="btn btn-outline btn-sm" onClick={() => openModal(card.uid)} title="Cấp lại thẻ cho khách mới">
                            <RotateCcw size={13} /> Cấp lại
                          </button>
                        )}
                        {isManager && (
                          <>
                            <button className="btn-icon" onClick={() => handleToggle(card)} title={card.status === 'active' ? 'Khóa thẻ' : 'Kích hoạt lại'}>
                              {card.status === 'active' ? <Lock size={16} color="#f59e0b" /> : <Unlock size={16} color="#10b981" />}
                            </button>
                            <button className="btn-icon" onClick={() => handleDelete(card)} title="Xóa thẻ">
                              <Trash2 size={16} color="#ef4444" />
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div className="modal-backdrop">
          <div className="modal-box" role="dialog" aria-modal="true" aria-label="Cấp thẻ tạm thời">
            <div className="modal-header">
              <h3 style={{ fontSize: 17, fontWeight: 700 }}>UC09 · Cấp thẻ RFID tạm thời</h3>
              <button className="btn-icon" onClick={() => setShowModal(false)} aria-label="Đóng">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleIssue} className="stack-lg" style={{ gap: 14 }}>
              {notice && <Notice notice={notice} onClose={() => setNotice(null)} />}
              <div className="form-group">
                <label className="form-label">Mã UID thẻ tạm *</label>
                <input type="text" className="form-control mono" placeholder="VD: GUEST002" value={form.uid}
                  onChange={(e) => setForm({ ...form, uid: e.target.value })} required />
              </div>
              <div className="form-group">
                <label className="form-label">Biển số xe khách *</label>
                <input type="text" className="form-control" placeholder="VD: 30F-999.11" value={form.licensePlate}
                  onChange={(e) => setForm({ ...form, licensePlate: e.target.value })} required />
              </div>
              <div className="grid-2" style={{ gap: 12 }}>
                <div className="form-group">
                  <label className="form-label">Số điện thoại (tùy chọn)</label>
                  <input type="tel" className="form-control" placeholder="VD: 0909123456" value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label">Thời hạn thẻ</label>
                  <select className="form-control" value={form.validHours} onChange={(e) => setForm({ ...form, validHours: e.target.value })}>
                    {VALIDITY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setShowModal(false)}>Hủy</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Đang cấp...' : 'Cấp thẻ ngay'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
