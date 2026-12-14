import React, { useState } from 'react';
import { Users, Plus, Lock, Unlock, Trash2, X, Pencil } from 'lucide-react';
import { useParking } from '../context/ParkingContext';
import { useAuth } from '../context/AuthContext';
import Notice, { useNotice } from '../components/common/Notice';
import { ROLES, ROLE_LABELS } from '../utils/permissions';
import { formatDateTime } from '../utils/format';

const EMPTY_FORM = { uid: '', fullName: '', email: '', password: '', role: ROLES.STAFF };

// UC14: quản lý tài khoản (tạo, sửa tên, khóa/mở khóa, xóa). Vai trò đổi ở trang Phân quyền (UC15).
export default function AccountsPage() {
  const { users, createUserAccount, updateUserAccount, deleteUser } = useParking();
  const { currentUser } = useAuth();
  const { notice, setNotice, clear, run } = useNotice();
  const [modal, setModal] = useState(null); // null | 'create' | 'edit'
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const userList = Object.values(users).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

  const openModal = (user) => {
    clear();
    setForm(user ? { ...EMPTY_FORM, ...user, password: '' } : EMPTY_FORM);
    setModal(user ? 'edit' : 'create');
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    const saved = modal === 'edit'
      ? await run(() => updateUserAccount(form.uid, { fullName: form.fullName.trim() }), `Đã cập nhật tài khoản ${form.email}`)
      : await run(
        () => createUserAccount({ fullName: form.fullName.trim(), email: form.email.trim(), password: form.password, role: form.role }),
        `Đã tạo tài khoản ${form.email.trim()}`
      );
    setSaving(false);
    if (saved) setModal(null);
  };

  const toggleLock = (user) => {
    const status = user.status === 'active' ? 'locked' : 'active';
    run(() => updateUserAccount(user.uid, { status }), `${status === 'locked' ? 'Đã khóa' : 'Đã mở khóa'} tài khoản ${user.email}`);
  };

  const handleDelete = (user) => {
    if (window.confirm(`Xóa tài khoản ${user.email}? Người này sẽ không đăng nhập được nữa.`)) {
      run(() => deleteUser(user.uid), `Đã xóa tài khoản ${user.email}`);
    }
  };

  return (
    <div className="stack-lg">
      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">
              <Users size={20} color="#60a5fa" />
              <span>UC14 · Quản lý tài khoản hệ thống</span>
            </div>
            <div className="card-subtitle">Tài khoản bị khóa không đăng nhập được. Không thể khóa hoặc xóa chính mình.</div>
          </div>
          <button className="btn btn-primary" onClick={() => openModal(null)}>
            <Plus size={16} />
            <span>Thêm tài khoản mới</span>
          </button>
        </div>

        {!modal && notice && <div style={{ marginBottom: 14 }}><Notice notice={notice} onClose={clear} /></div>}

        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Họ và tên</th>
                <th>Email đăng nhập</th>
                <th>Vai trò</th>
                <th>Trạng thái</th>
                <th>Ngày tạo</th>
                <th style={{ textAlign: 'right' }}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {userList.length === 0 ? (
                <tr><td colSpan="6" className="table-empty">Chưa có tài khoản</td></tr>
              ) : (
                userList.map((u) => {
                  const isSelf = u.uid === currentUser?.uid;
                  return (
                    <tr key={u.uid}>
                      <td style={{ fontWeight: 600 }}>
                        {u.fullName}
                        {isSelf && <span className="badge badge-muted" style={{ marginLeft: 6 }}>Bạn</span>}
                      </td>
                      <td className="mono">{u.email}</td>
                      <td><span className="badge badge-primary">{ROLE_LABELS[u.role] || u.role}</span></td>
                      <td>
                        <span className={`badge ${u.status === 'active' ? 'badge-success' : 'badge-danger'}`}>
                          {u.status === 'active' ? 'Hoạt động' : 'Đã khóa'}
                        </span>
                      </td>
                      <td className="mono">{formatDateTime(u.createdAt)}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button className="btn-icon" onClick={() => openModal(u)} title="Sửa họ tên">
                          <Pencil size={16} color="#60a5fa" />
                        </button>
                        <button className="btn-icon" onClick={() => toggleLock(u)} disabled={isSelf}
                          title={isSelf ? 'Không thể khóa chính mình' : u.status === 'active' ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}>
                          {u.status === 'active' ? <Lock size={16} color="#f59e0b" /> : <Unlock size={16} color="#10b981" />}
                        </button>
                        <button className="btn-icon" onClick={() => handleDelete(u)} disabled={isSelf}
                          title={isSelf ? 'Không thể xóa chính mình' : 'Xóa tài khoản'}>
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
          <div className="modal-box" role="dialog" aria-modal="true" aria-label="Thông tin tài khoản">
            <div className="modal-header">
              <h3 style={{ fontSize: 17, fontWeight: 700 }}>{modal === 'edit' ? `Sửa tài khoản ${form.email}` : 'Thêm tài khoản mới'}</h3>
              <button className="btn-icon" onClick={() => setModal(null)} aria-label="Đóng"><X size={18} /></button>
            </div>
            <form onSubmit={handleSave} className="stack-lg" style={{ gap: 14 }}>
              {notice && <Notice notice={notice} onClose={() => setNotice(null)} />}
              <div className="form-group">
                <label className="form-label">Họ và tên *</label>
                <input type="text" className="form-control" value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })} required />
              </div>
              {modal === 'create' && (
                <>
                  <div className="form-group">
                    <label className="form-label">Email *</label>
                    <input type="email" className="form-control" value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })} required />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Mật khẩu khởi tạo *</label>
                    <input type="password" className="form-control" minLength={8} placeholder="Tối thiểu 8 ký tự" autoComplete="new-password"
                      value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Vai trò</label>
                    <select className="form-control" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                      {Object.values(ROLES).map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
                    </select>
                  </div>
                </>
              )}
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setModal(null)}>Hủy</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Đang lưu...' : modal === 'edit' ? 'Lưu thay đổi' : 'Tạo tài khoản'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
