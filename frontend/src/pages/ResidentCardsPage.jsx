import React, { useState } from 'react';
import { UserCheck, Plus, Lock, Unlock, Trash2, X, Pencil } from 'lucide-react';
import { useParking } from '../context/ParkingContext';
import Notice, { useNotice } from '../components/common/Notice';
import { CARD_STATUS, cardStatusOf, normalizeUid } from '../utils/format';

const EMPTY_FORM = { uid: '', ownerName: '', apartment: '', licensePlate: '', phone: '' };

// UC06: quản lý thẻ cư dân · UC07: đăng ký thẻ cư dân (thêm mới hoặc sửa thông tin)
export default function ResidentCardsPage() {
  const { cards, upsertCard, toggleCardStatus, deleteCard } = useParking();
  const { notice, setNotice, clear, run } = useNotice();
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState(null); // null | 'create' | 'edit'
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const keyword = search.trim().toLowerCase();
  const residentCards = Object.values(cards)
    .filter((c) => c.cardType !== 'guest')
    .filter((c) => !keyword || [c.uid, c.ownerName, c.apartment, c.licensePlate, c.phone]
      .some((value) => String(value || '').toLowerCase().includes(keyword)))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  const openModal = (card) => {
    clear();
    setForm(card ? { ...EMPTY_FORM, ...card } : EMPTY_FORM);
    setModal(card ? 'edit' : 'create');
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    const uid = normalizeUid(form.uid);
    const saved = await run(
      () => upsertCard({
        uid,
        cardType: 'resident',
        ownerName: form.ownerName,
        apartment: form.apartment,
        licensePlate: form.licensePlate,
        phone: form.phone,
        status: form.status === 'blocked' ? 'blocked' : 'active'
      }),
      modal === 'edit' ? `Đã cập nhật thẻ ${uid}` : `Đã đăng ký thẻ ${uid}`
    );
    setSaving(false);
    if (saved) setModal(null);
  };

  const handleDelete = (card) => {
    if (window.confirm(`Xóa thẻ cư dân ${card.uid} (${card.ownerName})? Không thể hoàn tác.`)) {
      run(() => deleteCard(card.uid), `Đã xóa thẻ ${card.uid}`);
    }
  };

  const handleToggle = (card) => {
    const locking = card.status === 'active';
    run(() => toggleCardStatus(card.uid), `${locking ? 'Đã khóa' : 'Đã mở khóa'} thẻ ${card.uid}`);
  };

  return (
    <div className="stack-lg">
      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">
              <UserCheck size={20} color="#60a5fa" />
              <span>UC06 · Quản lý thẻ cư dân</span>
            </div>
            <div className="card-subtitle">Thẻ RFID cố định của cư dân. Thẻ bị khóa sẽ bị từ chối ở cổng vào.</div>
          </div>
          <button className="btn btn-primary" onClick={() => openModal(null)}>
            <Plus size={16} />
            <span>Đăng ký thẻ cư dân (UC07)</span>
          </button>
        </div>

        <div className="toolbar">
          <input
            type="text"
            className="form-control"
            style={{ maxWidth: 360 }}
            placeholder="Tìm theo UID, tên, căn hộ, biển số, SĐT..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <span className="text-muted">{residentCards.length} thẻ</span>
        </div>

        {!modal && notice && <div style={{ marginBottom: 14 }}><Notice notice={notice} onClose={clear} /></div>}

        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>UID thẻ</th>
                <th>Chủ thẻ</th>
                <th>Căn hộ</th>
                <th>Biển số xe</th>
                <th>Số điện thoại</th>
                <th>Trạng thái</th>
                <th style={{ textAlign: 'right' }}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {residentCards.length === 0 ? (
                <tr><td colSpan="7" className="table-empty">Không có thẻ cư dân phù hợp</td></tr>
              ) : (
                residentCards.map((card) => {
                  const status = CARD_STATUS[cardStatusOf(card)];
                  return (
                    <tr key={card.uid}>
                      <td className="mono" style={{ fontWeight: 700 }}>{card.uid}</td>
                      <td>{card.ownerName}</td>
                      <td>{card.apartment || '---'}</td>
                      <td>{card.licensePlate || '---'}</td>
                      <td>{card.phone || '---'}</td>
                      <td>
                        <span className={`badge ${status.badge}`}>{status.label}</span>
                        {card.inside && <span className="badge badge-primary" style={{ marginLeft: 6 }}>Xe trong bãi</span>}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button className="btn-icon" onClick={() => openModal(card)} title="Sửa thông tin">
                          <Pencil size={16} color="#60a5fa" />
                        </button>
                        <button className="btn-icon" onClick={() => handleToggle(card)} title={card.status === 'active' ? 'Khóa thẻ' : 'Mở khóa thẻ'}>
                          {card.status === 'active' ? <Lock size={16} color="#f59e0b" /> : <Unlock size={16} color="#10b981" />}
                        </button>
                        <button className="btn-icon" onClick={() => handleDelete(card)} title="Xóa thẻ">
                          <Trash2 size={16} color="#ef4444" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modal && (
        <div className="modal-backdrop">
          <div className="modal-box" role="dialog" aria-modal="true" aria-label="Thông tin thẻ cư dân">
            <div className="modal-header">
              <h3 style={{ fontSize: 17, fontWeight: 700 }}>
                {modal === 'edit' ? `Sửa thông tin thẻ ${form.uid}` : 'UC07 · Đăng ký thẻ cư dân mới'}
              </h3>
              <button className="btn-icon" onClick={() => setModal(null)} aria-label="Đóng">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSave} className="stack-lg" style={{ gap: 14 }}>
              {notice && <Notice notice={notice} onClose={() => setNotice(null)} />}
              <div className="form-group">
                <label className="form-label">Mã UID thẻ RFID *</label>
                <input
                  type="text"
                  className="form-control mono"
                  placeholder="VD: B491C20F (4–20 ký tự chữ/số)"
                  value={form.uid}
                  onChange={(e) => setForm({ ...form, uid: e.target.value })}
                  disabled={modal === 'edit'}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label">Họ tên cư dân *</label>
                <input type="text" className="form-control" placeholder="VD: Nguyễn Văn A" value={form.ownerName}
                  onChange={(e) => setForm({ ...form, ownerName: e.target.value })} required />
              </div>
              <div className="grid-2" style={{ gap: 12 }}>
                <div className="form-group">
                  <label className="form-label">Căn hộ</label>
                  <input type="text" className="form-control" placeholder="VD: P1204 - Tòa A" value={form.apartment}
                    onChange={(e) => setForm({ ...form, apartment: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label">Biển số xe</label>
                  <input type="text" className="form-control" placeholder="VD: 29A-123.45" value={form.licensePlate}
                    onChange={(e) => setForm({ ...form, licensePlate: e.target.value })} />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">Số điện thoại</label>
                <input type="tel" className="form-control" placeholder="VD: 0912345678" value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setModal(null)}>Hủy</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Đang lưu...' : modal === 'edit' ? 'Lưu thay đổi' : 'Lưu & kích hoạt thẻ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
