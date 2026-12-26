import React, { useState } from 'react';
import { CreditCard, UserCheck, Plus, Lock, Unlock, Trash2, X, Pencil, Tag } from 'lucide-react';
import { useParking } from '../context/ParkingContext';
import { useAuth } from '../context/AuthContext';
import Notice, { useNotice } from '../components/common/Notice';
import { ROLES } from '../utils/permissions';
import { CARD_STATUS, cardStatusOf, normalizeUid } from '../utils/format';

const EMPTY_MEMBER_FORM = { uid: '', ownerName: '', apartment: '', phone: '', status: 'active' };
const EMPTY_GUEST_PLATE_FORM = { uid: '', licensePlate: '' };

// Quản lý thẻ RFID với 2 danh sách theo nhãn: Thẻ thành viên (resident) | Thẻ Guest (guest)
export default function RfidCardsPage() {
  const { cards, upsertCard, toggleCardStatus, setEntryPlate, deleteCard } = useParking();
  const { currentUser } = useAuth();
  const isManager = currentUser?.role === ROLES.MANAGER;
  const { notice, setNotice, clear, run } = useNotice();

  const [activeTab, setActiveTab] = useState(isManager ? 'resident' : 'guest');
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState(null); // null | 'member-create' | 'member-edit' | 'guest-create' | 'guest-plate'
  const [memberForm, setMemberForm] = useState(EMPTY_MEMBER_FORM);
  const [guestUidsInput, setGuestUidsInput] = useState('');
  const [guestPlateForm, setGuestPlateForm] = useState(EMPTY_GUEST_PLATE_FORM);
  const [saving, setSaving] = useState(false);

  const allCards = Object.values(cards);
  const allMembers = allCards.filter((c) => c.cardType !== 'guest');
  const allGuests = allCards.filter((c) => c.cardType === 'guest');
  const guestInsideCount = allGuests.filter((c) => c.inside).length;
  const missingPlateCount = allGuests.filter((c) => c.inside && !c.licensePlate).length;

  const keyword = search.trim().toLowerCase();

  const memberCards = allMembers
    .filter((c) => !keyword || [c.uid, c.ownerName, c.apartment, c.phone]
      .some((v) => String(v || '').toLowerCase().includes(keyword)))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  const guestCards = allGuests
    .filter((c) => !keyword || [c.uid, c.inside ? c.licensePlate : '']
      .some((v) => String(v || '').toLowerCase().includes(keyword)))
    .sort((a, b) => Number(Boolean(b.inside)) - Number(Boolean(a.inside)) || (b.updatedAt || 0) - (a.updatedAt || 0));

  const switchTab = (tab) => {
    setActiveTab(tab);
    setSearch('');
    clear();
  };

  const openMemberModal = (card = null) => {
    clear();
    setMemberForm(card ? { ...EMPTY_MEMBER_FORM, ...card } : EMPTY_MEMBER_FORM);
    setModal(card ? 'member-edit' : 'member-create');
  };

  const openGuestCreateModal = () => {
    clear();
    setGuestUidsInput('');
    setModal('guest-create');
  };

  const openGuestPlateModal = (card) => {
    clear();
    setGuestPlateForm({ uid: card.uid, licensePlate: card.licensePlate || '' });
    setModal('guest-plate');
  };

  const handleSaveMember = async (e) => {
    e.preventDefault();
    setSaving(true);
    const uid = normalizeUid(memberForm.uid);
    const saved = await run(
      () => upsertCard({
        uid,
        cardType: 'resident',
        ownerName: memberForm.ownerName,
        apartment: memberForm.apartment,
        phone: memberForm.phone,
        status: memberForm.status === 'blocked' ? 'blocked' : 'active'
      }),
      modal === 'member-edit' ? `Đã cập nhật thẻ thành viên ${uid}` : `Đã thêm thẻ thành viên ${uid}`
    );
    setSaving(false);
    if (saved) setModal(null);
  };

  const handleCreateGuests = async (e) => {
    e.preventDefault();
    const uids = [...new Set(
      guestUidsInput
        .split(/[\n,;]+/)
        .map((item) => normalizeUid(item))
        .filter(Boolean)
    )];
    if (uids.length === 0) {
      setNotice({ type: 'error', text: 'Vui lòng nhập ít nhất 1 mã UID hợp lệ (4–20 ký tự chữ/số)' });
      return;
    }
    setSaving(true);
    const saved = await run(async () => {
      for (const uid of uids) {
        await upsertCard({
          uid,
          cardType: 'guest',
          ownerName: 'Guest',
          licensePlate: '',
          phone: '',
          status: 'active'
        });
      }
    }, uids.length === 1 ? `Đã thêm thẻ Guest ${uids[0]}` : `Đã thêm ${uids.length} thẻ Guest vào danh sách`);
    setSaving(false);
    if (saved) setModal(null);
  };

  const handleSaveGuestPlate = async (e) => {
    e.preventDefault();
    setSaving(true);
    const plate = guestPlateForm.licensePlate.trim().toUpperCase();
    const saved = await run(
      () => setEntryPlate(guestPlateForm.uid, plate),
      `Đã cập nhật biển số ${plate} cho thẻ ${guestPlateForm.uid}`
    );
    setSaving(false);
    if (saved) setModal(null);
  };

  const handleToggle = (card) => {
    const locking = card.status === 'active';
    run(() => toggleCardStatus(card.uid), `${locking ? 'Đã khóa' : 'Đã mở khóa'} thẻ ${card.uid}`);
  };

  const handleDelete = (card) => {
    const label = card.cardType === 'guest' ? `thẻ Guest ${card.uid}` : `thẻ thành viên ${card.uid} (${card.ownerName})`;
    if (window.confirm(`Xóa ${label} khỏi hệ thống? Không thể hoàn tác.`)) {
      run(() => deleteCard(card.uid), `Đã xóa thẻ ${card.uid}`);
    }
  };

  return (
    <div className="stack-lg">
      <div className="card">
        <div className="card-header" style={{ marginBottom: 14 }}>
          <div>
            <div className="card-title">
              <CreditCard size={20} color="#60a5fa" />
              <span>Quản lý thẻ RFID</span>
            </div>
            <div className="card-subtitle">
              {activeTab === 'resident'
                ? 'Danh sách thẻ RFID dán nhãn Thành viên — gắn cố định với thông tin chủ xe.'
                : `Danh sách thẻ RFID dán nhãn Guest (${guestInsideCount} xe đang trong bãi${missingPlateCount ? `, ${missingPlateCount} xe thiếu biển số` : ''}) — quẹt vào tự gắn biển số từ camera, xe ra tự giải phóng thẻ.`}
            </div>
          </div>

          {activeTab === 'resident' && isManager && (
            <button className="btn btn-primary" onClick={() => openMemberModal(null)}>
              <Plus size={16} />
              <span>Thêm thẻ thành viên</span>
            </button>
          )}
          {activeTab === 'guest' && isManager && (
            <button className="btn btn-primary" onClick={openGuestCreateModal}>
              <Plus size={16} />
              <span>Thêm thẻ Guest</span>
            </button>
          )}
        </div>

        <div className="tabs" role="tablist" aria-label="Loại thẻ RFID">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'resident'}
            className={`tab-btn ${activeTab === 'resident' ? 'active' : ''}`}
            onClick={() => switchTab('resident')}
          >
            <UserCheck size={16} />
            <span>Thẻ thành viên</span>
            <span className="tab-count">{allMembers.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'guest'}
            className={`tab-btn ${activeTab === 'guest' ? 'active' : ''}`}
            onClick={() => switchTab('guest')}
          >
            <Tag size={16} />
            <span>Thẻ Guest</span>
            <span className="tab-count">{allGuests.length}</span>
            {missingPlateCount > 0 && (
              <span className="badge badge-warning" style={{ padding: '1px 7px', fontSize: 11 }}>
                {missingPlateCount} thiếu biển
              </span>
            )}
          </button>
        </div>

        <div className="toolbar">
          <input
            type="text"
            className="form-control"
            style={{ maxWidth: 380 }}
            placeholder={
              activeTab === 'resident'
                ? 'Tìm theo UID, họ tên, căn hộ, SĐT...'
                : 'Tìm theo mã UID hoặc biển số đang gắn...'
            }
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <span className="text-muted">
            {activeTab === 'resident' ? `${memberCards.length} thẻ thành viên` : `${guestCards.length} thẻ Guest`}
          </span>
        </div>

        {!modal && notice && <div style={{ marginBottom: 14 }}><Notice notice={notice} onClose={clear} /></div>}

        {activeTab === 'resident' ? (
          <div className="table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>UID thẻ</th>
                  <th>Nhãn</th>
                  <th>Chủ thẻ</th>
                  <th>Căn hộ</th>
                  <th>Số điện thoại</th>
                  <th>Trạng thái</th>
                  {isManager && <th style={{ textAlign: 'right' }}>Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {memberCards.length === 0 ? (
                  <tr>
                    <td colSpan={isManager ? 7 : 6} className="table-empty">Không có thẻ thành viên phù hợp</td>
                  </tr>
                ) : (
                  memberCards.map((card) => {
                    const status = CARD_STATUS[cardStatusOf(card)];
                    return (
                      <tr key={card.uid}>
                        <td className="mono" style={{ fontWeight: 700 }}>{card.uid}</td>
                        <td><span className="badge badge-info">Thành viên</span></td>
                        <td style={{ fontWeight: 600 }}>{card.ownerName}</td>
                        <td>{card.apartment || '---'}</td>
                        <td className="mono">{card.phone || '---'}</td>
                        <td>
                          <span className={`badge ${status.badge}`}>{status.label}</span>
                          {card.inside && <span className="badge badge-primary" style={{ marginLeft: 6 }}>Xe trong bãi</span>}
                        </td>
                        {isManager && (
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <button className="btn-icon" onClick={() => openMemberModal(card)} title="Sửa thông tin">
                              <Pencil size={16} color="#60a5fa" />
                            </button>
                            <button className="btn-icon" onClick={() => handleToggle(card)} title={card.status === 'active' ? 'Khóa thẻ' : 'Mở khóa thẻ'}>
                              {card.status === 'active' ? <Lock size={16} color="#f59e0b" /> : <Unlock size={16} color="#10b981" />}
                            </button>
                            <button className="btn-icon" onClick={() => handleDelete(card)} title="Xóa thẻ">
                              <Trash2 size={16} color="#ef4444" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>UID thẻ</th>
                  <th>Nhãn</th>
                  <th>Tình trạng</th>
                  <th>Biển số lượt hiện tại</th>
                  <th>Trạng thái thẻ</th>
                  <th style={{ textAlign: 'right' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {guestCards.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="table-empty">Chưa có thẻ Guest nào trong danh sách</td>
                  </tr>
                ) : (
                  guestCards.map((card) => {
                    const status = CARD_STATUS[cardStatusOf(card)];
                    const currentPlate = card.inside ? card.licensePlate : '';
                    const missingPlate = card.inside && !currentPlate;
                    return (
                      <tr key={card.uid}>
                        <td className="mono" style={{ fontWeight: 700 }}>{card.uid}</td>
                        <td><span className="badge badge-warning">Guest</span></td>
                        <td>
                          {card.inside ? (
                            <span className="badge badge-primary">Đang trong bãi</span>
                          ) : (
                            <span className="badge badge-muted">Sẵn sàng</span>
                          )}
                        </td>
                        <td>
                          {currentPlate ? (
                            <span className="mono" style={{ fontWeight: 600 }}>{currentPlate}</span>
                          ) : missingPlate ? (
                            <span className="badge badge-warning">Thiếu biển số</span>
                          ) : (
                            '---'
                          )}
                        </td>
                        <td><span className={`badge ${status.badge}`}>{status.label}</span></td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {!isManager && card.inside && (
                            <button className="btn btn-outline btn-sm" onClick={() => openGuestPlateModal(card)} title="Nhập hoặc sửa biển số thủ công">
                              <Pencil size={13} /> {missingPlate ? 'Nhập biển số' : 'Sửa biển số'}
                            </button>
                          )}
                          {isManager && (
                            <>
                              <button className="btn-icon" onClick={() => handleToggle(card)} title={card.status === 'active' ? 'Khóa thẻ' : 'Mở khóa thẻ'}>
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
        )}
      </div>

      {(modal === 'member-create' || modal === 'member-edit') && (
        <div className="modal-backdrop">
          <div className="modal-box" role="dialog" aria-modal="true" aria-label="Thông tin thẻ thành viên">
            <div className="modal-header">
              <h3 style={{ fontSize: 17, fontWeight: 700 }}>
                {modal === 'member-edit' ? `Sửa thẻ thành viên ${memberForm.uid}` : 'Thêm thẻ thành viên mới'}
              </h3>
              <button className="btn-icon" onClick={() => setModal(null)} aria-label="Đóng">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveMember} className="stack-lg" style={{ gap: 14 }}>
              {notice && <Notice notice={notice} onClose={() => setNotice(null)} />}
              <div className="form-group">
                <label className="form-label">Mã UID thẻ RFID *</label>
                <input
                  type="text"
                  className="form-control mono"
                  placeholder="VD: B491C20F (4–20 ký tự chữ/số)"
                  value={memberForm.uid}
                  onChange={(e) => setMemberForm({ ...memberForm, uid: e.target.value })}
                  disabled={modal === 'member-edit'}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label">Họ tên thành viên *</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="VD: Nguyễn Văn A"
                  value={memberForm.ownerName}
                  onChange={(e) => setMemberForm({ ...memberForm, ownerName: e.target.value })}
                  required
                />
              </div>
              <div className="grid-2" style={{ gap: 12 }}>
                <div className="form-group">
                  <label className="form-label">Căn hộ</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="VD: P1204 - Tòa A"
                    value={memberForm.apartment}
                    onChange={(e) => setMemberForm({ ...memberForm, apartment: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Số điện thoại</label>
                  <input
                    type="tel"
                    className="form-control"
                    placeholder="VD: 0912345678"
                    value={memberForm.phone}
                    onChange={(e) => setMemberForm({ ...memberForm, phone: e.target.value })}
                  />
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setModal(null)}>Hủy</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Đang lưu...' : modal === 'member-edit' ? 'Lưu thay đổi' : 'Lưu thẻ thành viên'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modal === 'guest-create' && (
        <div className="modal-backdrop">
          <div className="modal-box" role="dialog" aria-modal="true" aria-label="Thêm thẻ Guest">
            <div className="modal-header">
              <h3 style={{ fontSize: 17, fontWeight: 700 }}>Thêm thẻ RFID dán nhãn Guest</h3>
              <button className="btn-icon" onClick={() => setModal(null)} aria-label="Đóng">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateGuests} className="stack-lg" style={{ gap: 14 }}>
              {notice && <Notice notice={notice} onClose={() => setNotice(null)} />}
              <div className="form-group">
                <label className="form-label">Mã UID thẻ Guest *</label>
                <textarea
                  className="form-control mono"
                  rows={4}
                  placeholder={'Nhập 1 hoặc nhiều mã UID (mỗi dòng hoặc cách nhau bằng dấu phẩy)\nVD:\nGUEST002\nGUEST003'}
                  value={guestUidsInput}
                  onChange={(e) => setGuestUidsInput(e.target.value)}
                  required
                />
                <span className="text-small">
                  Biển số xe sẽ tự động gắn vào UID khi khách quẹt thẻ ở cổng vào.
                </span>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setModal(null)}>Hủy</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Đang lưu...' : 'Thêm vào danh sách Guest'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modal === 'guest-plate' && (
        <div className="modal-backdrop">
          <div className="modal-box" role="dialog" aria-modal="true" aria-label="Nhập biển số cho thẻ Guest">
            <div className="modal-header">
              <h3 style={{ fontSize: 17, fontWeight: 700 }}>Nhập biển số cho thẻ {guestPlateForm.uid}</h3>
              <button className="btn-icon" onClick={() => setModal(null)} aria-label="Đóng">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveGuestPlate} className="stack-lg" style={{ gap: 14 }}>
              {notice && <Notice notice={notice} onClose={() => setNotice(null)} />}
              <div className="form-group">
                <label className="form-label">Mã UID thẻ</label>
                <input type="text" className="form-control mono" value={guestPlateForm.uid} disabled />
              </div>
              <div className="form-group">
                <label className="form-label">Biển số xe đang gửi *</label>
                <input
                  type="text"
                  className="form-control mono"
                  placeholder="VD: 30F-999.11"
                  value={guestPlateForm.licensePlate}
                  onChange={(e) => setGuestPlateForm({ ...guestPlateForm, licensePlate: e.target.value })}
                  required
                />
                <span className="text-small">
                  Dùng để đối chiếu tự động với camera khi xe này quẹt thẻ ở cổng ra.
                </span>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setModal(null)}>Hủy</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Đang lưu...' : 'Lưu biển số'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
