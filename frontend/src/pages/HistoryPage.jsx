import React, { useEffect, useState } from 'react';
import { History, RefreshCw, Search } from 'lucide-react';
import { apiClient } from '../services/apiClient';
import LogTable from '../components/LogTable';
import Notice from '../components/common/Notice';
import { fromDateInput } from '../utils/format';

const PAGE_SIZE = 20;
const EMPTY_FILTERS = { q: '', gate: '', from: '', to: '' };

// UC05: tra cứu lịch sử xe vào/ra – lọc và phân trang ở backend (GET /api/parking/logs)
export default function HistoryPage() {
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
      .getParkingLogs({
        page,
        limit: PAGE_SIZE,
        q: filters.q.trim(),
        gate: filters.gate,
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
            <History size={20} color="#60a5fa" />
            <span>UC05 · Lịch sử xe vào / ra</span>
          </div>
          <div className="card-subtitle">Mọi lượt quẹt thẻ tại cổng (cả lượt bị từ chối) và lượt mở cổng thủ công</div>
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
          placeholder="Tìm UID thẻ, biển số hoặc tên chủ xe..."
          value={form.q}
          onChange={(e) => setForm({ ...form, q: e.target.value })}
        />
        <select className="form-control" style={{ width: 150 }} value={form.gate} onChange={(e) => setForm({ ...form, gate: e.target.value })}>
          <option value="">Tất cả các cổng</option>
          <option value="entry">Cổng vào</option>
          <option value="exit">Cổng ra</option>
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

      <div className={loading ? 'is-loading' : undefined}>
        <LogTable logs={result.data} emptyText="Không tìm thấy lượt xe phù hợp" />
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
