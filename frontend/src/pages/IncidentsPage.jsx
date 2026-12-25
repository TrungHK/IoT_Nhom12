import React, { useCallback, useEffect, useState } from 'react';
import { ClipboardList, Plus, CheckCircle2, RotateCcw, Pencil, Trash2, X, RefreshCw } from 'lucide-react';
import { apiClient } from '../services/apiClient';
import { useAuth } from '../context/AuthContext';
import Notice, { useNotice } from '../components/common/Notice';
import { ROLES } from '../utils/permissions';
import { formatDateTime } from '../utils/format';

const INCIDENT_TYPES = [
  { value: 'lost_card', label: 'Mất thẻ xe', badge: 'badge-danger' },
  { value: 'card_error', label: 'Hỏng thẻ / đầu đọc', badge: 'badge-warning' },
  { value: 'plate_issue', label: 'Lệch biển số / nghi vấn', badge: 'badge-info' },
  { value: 'other', label: 'Sự cố khác', badge: 'badge-muted' }
];
const TYPE_MAP = Object.fromEntries(INCIDENT_TYPES.map((t) => [t.value, t]));

const EMPTY_FORM = {
  id: '',
  type: 'lost_card',
  licensePlate: '',
  cardUid: '',
  customerName: '',
  customerPhone: '',
  description: ''
};

export default function IncidentsPage() {
  const { currentUser } = useAuth();
  const isManager = currentUser?.role === ROLES.MANAGER;
  const { notice, setNotice, clear, run } = useNotice();

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState({ q: '', status: '', type: '' });
  const [modal, setModal] = useState(null); // null | 'create' | 'edit' | 'resolve'
  const [form, setForm] = useState(EMPTY_FORM);
  const [resolveNote, setResolveNote] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.getIncidents({
        q: filters.q.trim(),
        status: filters.status,
        type: filters.type
      });
      setItems(res.data || []);
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, [filters, setNotice]);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    clear();
    setForm(EMPTY_FORM);
    setModal('create');
  };

  const openEdit = (item) => {
    clear();
    setForm({
      id: item.id,
      type: item.type || 'other',
      licensePlate: item.licensePlate || '',
      cardUid: item.cardUid || '',
      customerName: item.customerName || '',
      customerPhone: item.customerPhone || '',
      description: item.description || ''
    });
    setModal('edit');
  };

  const openResolve = (item) => {
    clear();
    setForm({ ...EMPTY_FORM, id: item.id, licensePlate: item.licensePlate || '', cardUid: item.cardUid || '' });
    setResolveNote(item.resolutionNote || '');
    setModal('resolve');
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    const payload = {
      type: form.type,
      licensePlate: form.licensePlate.trim(),
      cardUid: form.cardUid.trim(),
      customerName: form.customerName.trim(),
      customerPhone: form.customerPhone.trim(),
      description: form.description.trim()
    };
    const ok = modal === 'edit'
      ? await run(() => apiClient.updateIncident(form.id, payload), 'Đã cập nhật ghi chú sự cố')
      : await run(() => apiClient.createIncident(payload), 'Đã lưu ghi chú sự cố');
    setSaving(false);
    if (ok) {
      setModal(null);
      load();
    }
  };

  const handleResolve = async (e) => {
    e.preventDefault();
    setSaving(true);
    const ok = await run(
      () => apiClient.updateIncident(form.id, { status: 'resolved', resolutionNote: resolveNote.trim() }),
      'Đã đánh dấu sự cố hoàn tất xử lý'
    );
    setSaving(false);
    if (ok) {
      setModal(null);
      load();
    }
  };

  const handleReopen = async (item) => {
    const ok = await run(() => apiClient.updateIncident(item.id, { status: 'open' }), 'Đã mở lại ghi chú sự cố');
    if (ok) load();
  };

  const handleDelete = async (item) => {
    if (!window.confirm('Xóa ghi chú sự cố này? Không thể hoàn tác.')) return;
    const ok = await run(() => apiClient.deleteIncident(item.id), 'Đã xóa ghi chú sự cố');
    if (ok) load();
  };

  const openCount = items.filter((i) => i.status === 'open').length;

  return (
    <div className="stack-lg">
      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">
              <ClipboardList size={20} color="#f59e0b" />
              <span>Ghi chú sự cố đặc biệt</span>
            </div>
            <div className="card-subtitle">
              Ghi nhận các trường hợp mất thẻ xe, hỏng thẻ, lệch biển số hoặc tình huống bất thường tại bãi ({openCount} đang mở)
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-outline" onClick={load} disabled={loading}>
              <RefreshCw size={15} />
              <span>Làm mới</span>
            </button>
            <button className="btn btn-primary" onClick={openCreate}>
              <Plus size={16} />
              <span>Tạo ghi chú sự cố</span>
            </button>
          </div>
        </div>

        <div className="toolbar">
          <input
            type="text"
            className="form-control"
            style={{ minWidth: 220, flex: 1 }}
            placeholder="Tìm theo biển số, UID thẻ, tên/SĐT khách, nội dung..."
            value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })}
          />
          <select
            className="form-control"
            style={{ width: 170 }}
            value={filters.type}
            onChange={(e) => setFilters({ ...filters, type: e.target.value })}
          >
            <option value="">Tất cả loại sự cố</option>
            {INCIDENT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          <select
            className="form-control"
            style={{ width: 160 }}
            value={filters.status}
            onChange={(e) => setFilters({ ...filters, status: e.target.value })}
          >
            <option value="">Tất cả trạng thái</option>
            <option value="open">Đang mở</option>
            <option value="resolved">Đã xử lý</option>
          </select>
        </div>

        {!modal && notice && <div style={{ marginBottom: 14 }}><Notice notice={notice} onClose={clear} /></div>}

        <div className={`table-container ${loading ? 'is-loading' : ''}`}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Loại sự cố</th>
                <th>Biển số / UID thẻ</th>
                <th>Khách hàng</th>
                <th>Nội dung ghi chú</th>
                <th>Trạng thái</th>
                <th style={{ textAlign: 'right' }}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr><td colSpan="7" className="table-empty">Chưa có ghi chú sự cố nào</td></tr>
              ) : (
                items.map((item) => {
                  const typeInfo = TYPE_MAP[item.type] || TYPE_MAP.other;
                  const isOpen = item.status === 'open';
                  return (
                    <tr key={item.id}>
                      <td className="mono">
                        <div>{formatDateTime(item.createdAt)}</div>
                        <div className="text-small">{item.createdByName || item.createdBy}</div>
                      </td>
                      <td><span className={`badge ${typeInfo.badge}`}>{typeInfo.label}</span></td>
                      <td>
                        <div className="mono" style={{ fontWeight: 600 }}>{item.licensePlate || '---'}</div>
                        {item.cardUid && <div className="text-small mono">UID: {item.cardUid}</div>}
                      </td>
                      <td>
                        <div>{item.customerName || '---'}</div>
                        {item.customerPhone && <div className="text-small mono">{item.customerPhone}</div>}
                      </td>
                      <td style={{ maxWidth: 320 }}>
                        <div>{item.description}</div>
                        {item.resolutionNote && (
                          <div className="text-small" style={{ color: 'var(--success)' }}>
                            Xử lý: {item.resolutionNote}
                          </div>
                        )}
                      </td>
                      <td>
                        <span className={`badge ${isOpen ? 'badge-warning' : 'badge-success'}`}>
                          {isOpen ? 'Đang mở' : 'Đã xử lý'}
                        </span>
                        {!isOpen && item.resolvedBy && (
                          <div className="text-small">{item.resolvedBy}</div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {isOpen ? (
                          <button className="btn btn-outline btn-sm" onClick={() => openResolve(item)} title="Đánh dấu đã xử lý">
                            <CheckCircle2 size={13} /> Đã xử lý
                          </button>
                        ) : (
                          <button className="btn-icon" onClick={() => handleReopen(item)} title="Mở lại sự cố">
                            <RotateCcw size={16} color="#f59e0b" />
                          </button>
                        )}
                        <button className="btn-icon" onClick={() => openEdit(item)} title="Sửa ghi chú">
                          <Pencil size={16} color="#60a5fa" />
                        </button>
                        {isManager && (
                          <button className="btn-icon" onClick={() => handleDelete(item)} title="Xóa ghi chú">
                            <Trash2 size={16} color="#ef4444" />
                          </button>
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

      {(modal === 'create' || modal === 'edit') && (
        <div className="modal-backdrop">
          <div className="modal-box" role="dialog" aria-modal="true" aria-label="Ghi chú sự cố">
            <div className="modal-header">
              <h3 style={{ fontSize: 17, fontWeight: 700 }}>
                {modal === 'edit' ? 'Cập nhật ghi chú sự cố' : 'Tạo ghi chú sự cố đặc biệt'}
              </h3>
              <button className="btn-icon" onClick={() => setModal(null)} aria-label="Đóng"><X size={18} /></button>
            </div>

            <form onSubmit={handleSave} className="stack-lg" style={{ gap: 14 }}>
              {notice && <Notice notice={notice} onClose={() => setNotice(null)} />}
              <div className="form-group">
                <label className="form-label">Loại sự cố *</label>
                <select className="form-control" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                  {INCIDENT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>
              <div className="grid-2" style={{ gap: 12 }}>
                <div className="form-group">
                  <label className="form-label">Biển số xe</label>
                  <input type="text" className="form-control mono" placeholder="VD: 29A-123.45"
                    value={form.licensePlate} onChange={(e) => setForm({ ...form, licensePlate: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label">Mã UID thẻ (nếu biết)</label>
                  <input type="text" className="form-control mono" placeholder="VD: GUEST001"
                    value={form.cardUid} onChange={(e) => setForm({ ...form, cardUid: e.target.value })} />
                </div>
              </div>
              <div className="grid-2" style={{ gap: 12 }}>
                <div className="form-group">
                  <label className="form-label">Tên khách / chủ xe</label>
                  <input type="text" className="form-control" placeholder="VD: Nguyễn Văn A"
                    value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label">Số điện thoại / CCCD</label>
                  <input type="text" className="form-control" placeholder="VD: 0912345678"
                    value={form.customerPhone} onChange={(e) => setForm({ ...form, customerPhone: e.target.value })} />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">Nội dung sự cố *</label>
                <textarea className="form-control" rows={4}
                  placeholder="Mô tả chi tiết: khách báo mất thẻ, đã đối chiếu giấy tờ xe / CCCD, thu phí làm lại thẻ..."
                  value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required />
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setModal(null)}>Hủy</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Đang lưu...' : modal === 'edit' ? 'Lưu thay đổi' : 'Lưu ghi chú'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modal === 'resolve' && (
        <div className="modal-backdrop">
          <div className="modal-box" role="dialog" aria-modal="true" aria-label="Hoàn tất xử lý sự cố">
            <div className="modal-header">
              <h3 style={{ fontSize: 17, fontWeight: 700 }}>Xác nhận đã xử lý sự cố</h3>
              <button className="btn-icon" onClick={() => setModal(null)} aria-label="Đóng"><X size={18} /></button>
            </div>
            <form onSubmit={handleResolve} className="stack-lg" style={{ gap: 14 }}>
              {notice && <Notice notice={notice} onClose={() => setNotice(null)} />}
              <div className="form-group">
                <label className="form-label">Ghi chú kết quả xử lý (tùy chọn)</label>
                <textarea className="form-control" rows={3}
                  placeholder="VD: Đã khóa thẻ cũ, đối chiếu đăng ký xe và cho xe ra lúc 18:30"
                  value={resolveNote} onChange={(e) => setResolveNote(e.target.value)} />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setModal(null)}>Hủy</button>
                <button type="submit" className="btn btn-success" disabled={saving}>
                  {saving ? 'Đang lưu...' : 'Đánh dấu đã xử lý'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
