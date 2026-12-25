import React, { useEffect, useState } from 'react';
import { FileText, RefreshCw, Search } from 'lucide-react';
import { apiClient } from '../services/apiClient';
import Notice from '../components/common/Notice';
import { ROLE_LABELS } from '../utils/permissions';
import { formatDateTime, fromDateInput } from '../utils/format';

const PAGE_SIZE = 20;
const EMPTY_FILTERS = { q: '', action: '', from: '', to: '' };

const ACTIONS = [
  { value: 'user.create', label: 'Tạo tài khoản', badge: 'badge-success' },
  { value: 'user.update', label: 'Cập nhật tài khoản', badge: 'badge-info' },
  { value: 'user.delete', label: 'Xóa tài khoản', badge: 'badge-danger' },
  { value: 'staff.create', label: 'Cấp tài khoản nhân viên', badge: 'badge-success' },
  { value: 'staff.update', label: 'Cập nhật nhân viên', badge: 'badge-info' },
  { value: 'staff.delete', label: 'Xóa nhân viên', badge: 'badge-danger' }
];
const ACTION_MAP = Object.fromEntries(ACTIONS.map((a) => [a.value, a]));

const DETAIL_LABELS = {
  email: 'Email',
  fullName: 'Họ tên',
  role: 'Vai trò',
  status: 'Trạng thái',
  employeeCode: 'Mã NV',
  phone: 'SĐT',
  shift: 'Ca trực',
  note: 'Ghi chú'
};

function formatDetailValue(key, value) {
  if (key === 'role') return ROLE_LABELS[value] || value;
  if (key === 'status') return value === 'locked' ? 'Đã khóa' : value === 'active' ? 'Hoạt động' : value;
  return String(value);
}

function formatDetails(details) {
  if (!details || typeof details !== 'object') return '---';
  const parts = Object.entries(details)
    .filter(([k, v]) => !['updatedAt', 'updatedBy'].includes(k) && v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${DETAIL_LABELS[k] || k}: ${formatDetailValue(k, v)}`);
  return parts.length ? parts.join(' · ') : '---';
}

export default function AuditLogsPage() {
  const [form, setForm] = useState(EMPTY_FILTERS);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState({ data: [], pagination: { total: 0, hasMore: false } });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiClient
      .getAuditLogs({
        page,
        limit: PAGE_SIZE,
        q: filters.q.trim(),
        action: filters.action,
        from: fromDateInput(filters.from),
        to: fromDateInput(filters.to, true)
      })
      .then((res) => {
        if (cancelled) return;
        setResult({ data: res.data || [], pagination: res.pagination || { total: 0, hasMore: false } });
        setError('');
      })
      .catch((err) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [filters, page, reloadKey]);

  const applyFilters = (e) => {
    e.preventDefault();
    if (form.from && form.to && form.from > form.to) {
      setError('Ngày bắt đầu phải trước ngày kết thúc');
      return;
    }
    setPage(1);
    setFilters(form);
  };

  const resetFilters = () => {
    setForm(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setPage(1);
  };

  const { total, hasMore } = result.pagination;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <div className="card-title">
            <FileText size={20} color="#60a5fa" />
            <span>Nhật ký thao tác hệ thống (Audit Log)</span>
          </div>
          <div className="card-subtitle">
            Ghi nhận mọi thao tác tạo, sửa, phân quyền, khóa và xóa tài khoản trong hệ thống
          </div>
        </div>
        <button className="btn btn-outline" onClick={() => setReloadKey((k) => k + 1)} disabled={loading}>
          <RefreshCw size={15} />
          <span>Làm mới</span>
        </button>
      </div>

      <form className="toolbar" onSubmit={applyFilters}>
        <input
          type="text"
          className="form-control"
          style={{ minWidth: 220, flex: 1 }}
          placeholder="Tìm theo email người thao tác, UID đích, chi tiết..."
          value={form.q}
          onChange={(e) => setForm({ ...form, q: e.target.value })}
        />
        <select
          className="form-control"
          style={{ width: 200 }}
          value={form.action}
          onChange={(e) => setForm({ ...form, action: e.target.value })}
        >
          <option value="">Tất cả hành động</option>
          {ACTIONS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
        </select>
        <label className="toolbar-label">
          Từ
          <input type="date" className="form-control" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} />
        </label>
        <label className="toolbar-label">
          Đến
          <input type="date" className="form-control" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} />
        </label>
        <button type="submit" className="btn btn-primary">
          <Search size={15} />
          <span>Lọc</span>
        </button>
        <button type="button" className="btn btn-outline" onClick={resetFilters}>Xóa lọc</button>
      </form>

      {error && <div style={{ marginBottom: 14 }}><Notice notice={{ type: 'error', text: error }} /></div>}

      <div className={`table-container ${loading ? 'is-loading' : ''}`}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Thời gian</th>
              <th>Người thực hiện</th>
              <th>Hành động</th>
              <th>Đối tượng (UID)</th>
              <th>Chi tiết thay đổi</th>
            </tr>
          </thead>
          <tbody>
            {result.data.length === 0 ? (
              <tr><td colSpan="5" className="table-empty">Chưa có nhật ký thao tác nào</td></tr>
            ) : (
              result.data.map((item) => {
                const actionInfo = ACTION_MAP[item.action] || { label: item.action, badge: 'badge-muted' };
                return (
                  <tr key={item.id}>
                    <td className="mono">{formatDateTime(item.timestamp)}</td>
                    <td>
                      <div className="mono">{item.actorEmail || '---'}</div>
                      {item.actorUid && <div className="text-small mono">{item.actorUid}</div>}
                    </td>
                    <td><span className={`badge ${actionInfo.badge}`}>{actionInfo.label}</span></td>
                    <td className="mono">{item.target || '---'}</td>
                    <td className="text-muted" style={{ maxWidth: 380 }}>{formatDetails(item.details)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="pagination">
        <span className="text-muted">Tổng {total} bản ghi · Trang {page}/{totalPages}</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-outline" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>Trang trước</button>
          <button className="btn btn-outline" disabled={!hasMore || loading} onClick={() => setPage((p) => p + 1)}>Trang sau</button>
        </div>
      </div>
    </div>
  );
}
