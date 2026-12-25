import React, { useCallback, useEffect, useState } from 'react';
import { UserCog, Plus, Lock, Unlock, Trash2, X, Pencil } from 'lucide-react';
import { apiClient } from '../services/apiClient';
import Notice, { useNotice } from '../components/common/Notice';
import { formatDateTime } from '../utils/format';

const SHIFTS = [
  { value: '', label: 'Chưa phân ca' },
  { value: 'morning', label: 'Ca sáng (06:00 – 14:00)' },
  { value: 'afternoon', label: 'Ca chiều (14:00 – 22:00)' },
  { value: 'night', label: 'Ca đêm (22:00 – 06:00)' },
  { value: 'flexible', label: 'Linh hoạt' }
];
const SHIFT_LABELS = Object.fromEntries(SHIFTS.map((s) => [s.value, s.label]));

const EMPTY_FORM = {
  uid: '',
  fullName: '',
  email: '',
  password: '',
  employeeCode: '',
  phone: '',
  shift: '',
  note: ''
};

// Quản lý nhân viên bãi đỗ (dành cho Quản lý bãi xe): quản lý hồ sơ nhân sự và cấp tài khoản role staff
export default function StaffPage() {
  const { notice, setNotice, clear, run } = useNotice();
  const [staffList, setStaffList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState(null); // null | 'create' | 'edit'
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.getStaff();
      setStaffList(res.data || []);
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, [setNotice]);

  useEffect(() => {
    load();
  }, [load]);

  const keyword = search.trim().toLowerCase();
  const filtered = staffList.filter((s) => !keyword || [s.fullName, s.email, s.phone, s.employeeCode, s.note]
    .some((v) => String(v || '').toLowerCase().includes(keyword)));

  const openModal = (staff = null) => {
    clear();
    setForm(staff ? {
      uid: staff.uid,
      fullName: staff.fullName || '',
      email: staff.email || '',
      password: '',
      employeeCode: staff.employeeCode || '',
      phone: staff.phone || '',
      shift: staff.shift || '',
      note: staff.note || ''
    } : EMPTY_FORM);
    setModal(staff ? 'edit' : 'create');
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    const ok = modal === 'edit'
      ? await run(
        () => apiClient.updateStaff(form.uid, {
          fullName: form.fullName.trim(),
          employeeCode: form.employeeCode.trim(),
          phone: form.phone.trim(),
          shift: form.shift,
          note: form.note.trim()
        }),
        `Đã cập nhật thông tin nhân viên ${form.fullName.trim()}`
      )
      : await run(
        () => apiClient.createStaff({
          fullName: form.fullName.trim(),
          email: form.email.trim(),
          password: form.password,
          employeeCode: form.employeeCode.trim(),
          phone: form.phone.trim(),
          shift: form.shift,
          note: form.note.trim()
        }),
        `Đã cấp tài khoản nhân viên ${form.email.trim()}`
      );
    setSaving(false);
    if (ok) {
      setModal(null);
      load();
    }
  };

  const toggleLock = async (staff) => {
    const status = staff.status === 'active' ? 'locked' : 'active';
    const ok = await run(
      () => apiClient.updateStaff(staff.uid, { status }),
      `${status === 'locked' ? 'Đã khóa' : 'Đã mở khóa'} tài khoản ${staff.email}`
    );
    if (ok) load();
  };

  const handleDelete = async (staff) => {
    if (!window.confirm(`Xóa tài khoản nhân viên ${staff.fullName} (${staff.email})? Người này sẽ không đăng nhập được nữa.`)) return;
    const ok = await run(() => apiClient.deleteStaff(staff.uid), `Đã xóa nhân viên ${staff.email}`);
    if (ok) load();
  };

  return (
    <div className="stack-lg">
      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">
              <UserCog size={20} color="#60a5fa" />
              <span>Quản lý nhân viên bãi đỗ</span>
            </div>
            <div className="card-subtitle">
              Quản lý hồ sơ, ca trực và cấp tài khoản đăng nhập (vai trò Nhân viên bãi đỗ).
            </div>
          </div>
          <button className="btn btn-primary" onClick={() => openModal(null)}>
            <Plus size={16} />
            <span>Cấp tài khoản nhân viên</span>
          </button>
        </div>

        <div className="toolbar">
          <input
            type="text"
            className="form-control"
            style={{ maxWidth: 380 }}
            placeholder="Tìm theo họ tên, email, mã NV, SĐT..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <span className="text-muted">{filtered.length} nhân viên</span>
        </div>

        {!modal && notice && <div style={{ marginBottom: 14 }}><Notice notice={notice} onClose={clear} /></div>}

        <div className={`table-container ${loading ? 'is-loading' : ''}`}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Mã NV</th>
                <th>Họ và tên</th>
                <th>Email đăng nhập</th>
                <th>Số điện thoại</th>
                <th>Ca trực</th>
                <th>Ghi chú</th>
                <th>Trạng thái</th>
                <th style={{ textAlign: 'right' }}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan="8" className="table-empty">Chưa có nhân viên nào</td></tr>
              ) : (
                filtered.map((s) => (
                  <tr key={s.uid}>
                    <td className="mono" style={{ fontWeight: 700 }}>{s.employeeCode || '---'}</td>
                    <td style={{ fontWeight: 600 }}>
                      <div>{s.fullName}</div>
                      <div className="text-small mono">{formatDateTime(s.createdAt)}</div>
                    </td>
                    <td className="mono">{s.email}</td>
                    <td className="mono">{s.phone || '---'}</td>
                    <td>{SHIFT_LABELS[s.shift || ''] || 'Chưa phân ca'}</td>
                    <td className="text-muted" style={{ maxWidth: 220 }}>{s.note || '---'}</td>
                    <td>
                      <span className={`badge ${s.status === 'active' ? 'badge-success' : 'badge-danger'}`}>
                        {s.status === 'active' ? 'Hoạt động' : 'Đã khóa'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button className="btn-icon" onClick={() => openModal(s)} title="Sửa thông tin nhân viên">
                        <Pencil size={16} color="#60a5fa" />
                      </button>
                      <button className="btn-icon" onClick={() => toggleLock(s)} title={s.status === 'active' ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}>
                        {s.status === 'active' ? <Lock size={16} color="#f59e0b" /> : <Unlock size={16} color="#10b981" />}
                      </button>
                      <button className="btn-icon" onClick={() => handleDelete(s)} title="Xóa nhân viên">
                        <Trash2 size={16} color="#ef4444" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modal && (
        <div className="modal-backdrop">
          <div className="modal-box" role="dialog" aria-modal="true" aria-label="Thông tin nhân viên">
            <div className="modal-header">
              <h3 style={{ fontSize: 17, fontWeight: 700 }}>
                {modal === 'edit' ? `Sửa thông tin nhân viên ${form.email}` : 'Cấp tài khoản nhân viên mới'}
              </h3>
              <button className="btn-icon" onClick={() => setModal(null)} aria-label="Đóng"><X size={18} /></button>
            </div>

            <form onSubmit={handleSave} className="stack-lg" style={{ gap: 14 }}>
              {notice && <Notice notice={notice} onClose={() => setNotice(null)} />}
              <div className="form-group">
                <label className="form-label">Họ và tên *</label>
                <input type="text" className="form-control" placeholder="VD: Trần Văn Hùng"
                  value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required />
              </div>

              {modal === 'create' && (
                <>
                  <div className="form-group">
                    <label className="form-label">Email đăng nhập *</label>
                    <input type="email" className="form-control" placeholder="VD: staff3@smartparking.vn"
                      value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Mật khẩu khởi tạo *</label>
                    <input type="password" className="form-control" minLength={8} placeholder="Tối thiểu 8 ký tự" autoComplete="new-password"
                      value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
                  </div>
                </>
              )}

              <div className="grid-2" style={{ gap: 12 }}>
                <div className="form-group">
                  <label className="form-label">Mã nhân viên</label>
                  <input type="text" className="form-control mono" placeholder="VD: NV001"
                    value={form.employeeCode} onChange={(e) => setForm({ ...form, employeeCode: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label">Số điện thoại</label>
                  <input type="tel" className="form-control" placeholder="VD: 0912345678"
                    value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Ca trực</label>
                <select className="form-control" value={form.shift} onChange={(e) => setForm({ ...form, shift: e.target.value })}>
                  {SHIFTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Ghi chú</label>
                <input type="text" className="form-control" placeholder="VD: Phụ trách cổng vào tòa A"
                  value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setModal(null)}>Hủy</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Đang lưu...' : modal === 'edit' ? 'Lưu thay đổi' : 'Cấp tài khoản'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
