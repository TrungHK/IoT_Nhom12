import React, { useState } from 'react';
import { Car, Lock, AlertCircle, Info } from 'lucide-react';
import { useAuth, DEMO_PASSWORD } from '../context/AuthContext';
import { firebaseEnabled } from '../services/firebaseAuth';
import { ROLES, ROLE_LABELS } from '../utils/permissions';

// UC01: đăng nhập hệ thống
export default function LoginPage() {
  const { login, quickLoginByRole, authLoading, sessionMessage } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const handleResult = (res) => {
    if (!res.success) setError(res.message);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    handleResult(await login(email, password));
  };

  const handleQuickLogin = async (role) => {
    setError('');
    handleResult(await quickLoginByRole(role));
  };

  const message = error || sessionMessage;

  return (
    <div className="login-page">
      <div className="login-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
          <div className="brand-icon" style={{ width: 46, height: 46 }}>
            <Car size={26} />
          </div>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 700 }}>Smart Parking System</h1>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>UC01 · Đăng nhập hệ thống quản lý bãi đỗ xe</p>
          </div>
        </div>

        {message && (
          <div className="alert alert-danger" style={{ marginBottom: 16 }} role="alert">
            <AlertCircle size={16} />
            <span>{message}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="stack-lg" style={{ gap: 16 }}>
          <div className="form-group">
            <label className="form-label" htmlFor="login-email">Email đăng nhập</label>
            <input id="login-email" type="email" className="form-control" placeholder="vd: manager@smartparking.vn"
              autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="login-password">Mật khẩu</label>
            <input id="login-password" type="password" className="form-control" placeholder="Nhập mật khẩu"
              autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>

          <button type="submit" className="btn btn-primary" style={{ width: '100%', padding: '11px 16px' }} disabled={authLoading}>
            <Lock size={16} />
            <span>{authLoading ? 'Đang xác thực...' : 'Đăng nhập hệ thống'}</span>
          </button>
        </form>

        <div className="alert alert-info" style={{ marginTop: 16, fontSize: 12.5 }}>
          <Info size={15} />
          <span>
            {firebaseEnabled
              ? 'Đăng nhập bằng tài khoản do quản trị viên cấp. '
              : 'Chưa cấu hình Firebase: chỉ dùng được tài khoản demo. '}
            Tài khoản demo: manager / staff / admin@smartparking.vn, mật khẩu {DEMO_PASSWORD} (backend chạy ở chế độ phát triển).
          </span>
        </div>

        <div style={{ marginTop: 20, paddingTop: 18, borderTop: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', textAlign: 'center', marginBottom: 6 }}>
            Đăng nhập nhanh tài khoản demo theo vai trò
          </div>
          <div className="role-demo-grid">
            {[ROLES.MANAGER, ROLES.STAFF, ROLES.ADMIN].map((role) => (
              <button key={role} type="button" className="role-demo-btn" disabled={authLoading} onClick={() => handleQuickLogin(role)}>
                {ROLE_LABELS[role]}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
