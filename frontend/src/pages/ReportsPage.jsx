import React, { useEffect, useState } from 'react';
import { BarChart3, Download, Table2, BarChart } from 'lucide-react';
import { apiClient } from '../services/apiClient';
import ColumnChart from '../components/charts/ColumnChart';
import Notice from '../components/common/Notice';
import {
  CARD_TYPE_LABELS, DAY_MS, GATE_LABELS, PLATE_CHECKS, SOURCE_LABELS,
  downloadCsv, formatDateTime, formatDuration, formatPlate, fromDateInput, toDateInput
} from '../utils/format';

// Màu đi theo thực thể và giữ cố định trên mọi biểu đồ (đã kiểm tra tương phản và phân biệt khi mù màu trên nền tối)
const SERIES = {
  entries: { key: 'entries', label: 'Lượt vào', color: '#338ced' },
  exits: { key: 'exits', label: 'Lượt ra', color: '#e76624' },
  rejected: { key: 'rejected', label: 'Bị từ chối', color: '#00a888' }
};
const PRESETS = [7, 30, 90];
const MAX_EXPORT_PAGES = 20; // backend trả tối đa 2000 lượt gần nhất

const daysAgo = (days) => toDateInput(Date.now() - (days - 1) * DAY_MS);
const shortDate = (date) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

// Khung biểu đồ có nút chuyển sang dạng bảng (đọc số chính xác, hỗ trợ trình đọc màn hình)
function ChartCard({ title, subtitle, data, series, labelEvery, firstColumn }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <div className="card">
      <div className="card-header">
        <div>
          <div className="card-title">{title}</div>
          <div className="card-subtitle">{subtitle}</div>
        </div>
        <button className="btn btn-outline btn-sm" onClick={() => setAsTable((v) => !v)}>
          {asTable ? <BarChart size={14} /> : <Table2 size={14} />}
          {asTable ? 'Xem biểu đồ' : 'Xem bảng'}
        </button>
      </div>
      {asTable ? (
        <div className="table-container" style={{ maxHeight: 320, overflowY: 'auto' }}>
          <table className="data-table table-numbers">
            <thead>
              <tr>
                <th>{firstColumn}</th>
                {series.map((s) => <th key={s.key}>{s.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.label}>
                  <td>{d.title}</td>
                  {series.map((s) => <td key={s.key}>{d.values[s.key] || 0}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ColumnChart data={data} series={series} labelEvery={labelEvery} ariaLabel={title} />
      )}
    </div>
  );
}

// UC13: báo cáo hoạt động bãi xe theo khoảng thời gian (GET /api/reports/summary)
export default function ReportsPage() {
  const [range, setRange] = useState({ from: daysAgo(30), to: toDateInput(Date.now()) });
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  const from = fromDateInput(range.from);
  const to = fromDateInput(range.to, true);

  useEffect(() => {
    if (!from || !to || from > to) {
      setError('Khoảng thời gian không hợp lệ: ngày bắt đầu phải trước ngày kết thúc');
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    apiClient
      .getReportSummary({ from, to })
      .then((res) => {
        if (cancelled) return;
        setReport(res.data);
        setError('');
      })
      .catch((err) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [from, to]);

  // Xuất chi tiết từng lượt xe trong khoảng thời gian ra file CSV (mở bằng Excel)
  const exportCsv = async () => {
    setExporting(true);
    try {
      const logs = [];
      for (let page = 1; page <= MAX_EXPORT_PAGES; page++) {
        const res = await apiClient.getParkingLogs({ from, to, page, limit: 100 });
        logs.push(...(res.data || []));
        if (!res.pagination?.hasMore) break;
      }
      downloadCsv(
        `bao-cao-bai-xe_${range.from}_${range.to}.csv`,
        ['Thời gian', 'Cổng', 'UID thẻ', 'Loại thẻ', 'Chủ xe', 'Biển số', 'Biển số camera', 'Kiểm tra biển số', 'Kết quả', 'Chi tiết', 'Thời gian gửi', 'Nguồn', 'Người thao tác'],
        logs.map((log) => [
          formatDateTime(log.timestamp),
          GATE_LABELS[log.gate] || log.gate,
          log.uid,
          CARD_TYPE_LABELS[log.cardType] || '',
          log.ownerName,
          log.licensePlate,
          formatPlate(log.plate),
          PLATE_CHECKS[log.plateCheck]?.label || '',
          log.result === 'DENIED' ? 'Từ chối' : 'Thành công',
          log.message,
          log.gate === 'exit' ? formatDuration(log.durationMs) : '',
          SOURCE_LABELS[log.source] || '',
          log.by
        ])
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setExporting(false);
    }
  };

  const traffic = report?.traffic || {};
  const cards = report?.cards || {};
  const occupancy = report?.occupancy || { totalSlots: 0, availableSlots: 0 };
  const occupied = Math.max(0, occupancy.totalSlots - occupancy.availableSlots);

  // Điền 0 cho những ngày không có lượt xe để trục thời gian liên tục
  const dailyByDate = Object.fromEntries((report?.daily || []).map((d) => [d.date, d]));
  const dayCount = from && to ? Math.round((fromDateInput(range.to) - from) / DAY_MS) + 1 : 0;
  const dates = dayCount > 0 && dayCount <= 120
    ? Array.from({ length: dayCount }, (_, i) => toDateInput(from + i * DAY_MS))
    : Object.keys(dailyByDate);
  const dailyData = dates.map((date) => ({
    label: shortDate(date),
    title: `Ngày ${shortDate(date)}/${date.slice(0, 4)}`,
    values: dailyByDate[date] || {}
  }));
  const hourlyData = (report?.hourly || []).map((h) => ({
    label: `${h.hour}h`,
    title: `${h.hour}:00 – ${h.hour}:59`,
    values: h
  }));

  const kpis = [
    { label: 'Lượt xe vào', value: traffic.entries ?? 0, color: SERIES.entries.color },
    { label: 'Lượt xe ra', value: traffic.exits ?? 0, color: SERIES.exits.color },
    { label: 'Lượt bị từ chối', value: traffic.rejected ?? 0, color: SERIES.rejected.color },
    // formatDuration: chưa có lượt ra → "---", dưới 1 phút → "Dưới 1 phút"
    { label: 'Thời gian gửi trung bình', value: formatDuration(traffic.avgDurationMs) },
    { label: 'Giờ cao điểm (lượt vào)', value: traffic.peakHour === null || traffic.peakHour === undefined ? '---' : `${traffic.peakHour}:00 – ${traffic.peakHour + 1}:00` },
    { label: 'Đang lấp đầy', value: `${occupied}/${occupancy.totalSlots} chỗ` }
  ];

  const cardRows = [
    ['Thẻ cư dân', cards.resident],
    ['Thẻ khách vãng lai', cards.guest],
    ['Thẻ đang hoạt động', cards.active],
    ['Thẻ bị khóa', cards.blocked],
    ['Thẻ khách đã thu hồi', cards.returned],
    ['Xe có thẻ đang trong bãi', cards.inside],
    ['Lượt vào của cư dân (trong kỳ)', traffic.residents],
    ['Lượt vào của khách (trong kỳ)', traffic.guests]
  ];

  return (
    <div className="stack-lg">
      <div className="card">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <div className="card-title">
              <BarChart3 size={20} color="#60a5fa" />
              <span>UC13 · Báo cáo hoạt động bãi đỗ xe</span>
            </div>
            <div className="card-subtitle">Thống kê theo giờ Việt Nam. Lượt mở cổng thủ công được tính vào lượt vào/ra.</div>
          </div>
          <button className="btn btn-primary" onClick={exportCsv} disabled={exporting || !report}>
            <Download size={16} />
            <span>{exporting ? 'Đang xuất...' : 'Xuất CSV chi tiết'}</span>
          </button>
        </div>
        <div className="toolbar" style={{ marginTop: 16, marginBottom: 0 }}>
          {PRESETS.map((days) => {
            const activePreset = range.from === daysAgo(days) && range.to === toDateInput(Date.now());
            return (
              <button key={days} className={`btn btn-sm ${activePreset ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setRange({ from: daysAgo(days), to: toDateInput(Date.now()) })}>
                {days} ngày
              </button>
            );
          })}
          <label className="toolbar-label">
            Từ
            <input type="date" className="form-control" value={range.from} max={range.to}
              onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} />
          </label>
          <label className="toolbar-label">
            Đến
            <input type="date" className="form-control" value={range.to} min={range.from}
              onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} />
          </label>
          {loading && <span className="text-muted">Đang tải...</span>}
        </div>
      </div>

      {error && <Notice notice={{ type: 'error', text: error }} />}

      <div className={`grid-3 ${loading ? 'is-loading' : ''}`}>
        {kpis.map((kpi) => (
          <div key={kpi.label} className="stat-card">
            <div>
              <div className="stat-label">
                {kpi.color && <span className="viz-key" style={{ background: kpi.color, marginRight: 7 }} />}
                {kpi.label}
              </div>
              <div className="stat-value" style={{ fontSize: 24 }}>{kpi.value}</div>
            </div>
          </div>
        ))}
      </div>

      <ChartCard
        title="Lượt xe theo ngày"
        subtitle={`Từ ${shortDate(range.from)} đến ${shortDate(range.to)}`}
        data={dailyData}
        series={[SERIES.entries, SERIES.exits, SERIES.rejected]}
        labelEvery={Math.max(1, Math.ceil(dailyData.length / 10))}
        firstColumn="Ngày"
      />

      <div className="grid-2">
        <ChartCard
          title="Lượt xe theo giờ trong ngày"
          subtitle="Cộng dồn cả khoảng thời gian – cho biết giờ nào bãi đông"
          data={hourlyData}
          series={[SERIES.entries, SERIES.exits]}
          labelEvery={3}
          firstColumn="Khung giờ"
        />
        <div className="card">
          <div className="card-header">
            <div>
              <div className="card-title">Thẻ RFID</div>
              <div className="card-subtitle">Số liệu thẻ hiện tại và lượt vào theo loại thẻ</div>
            </div>
          </div>
          <div className="stack-lg" style={{ gap: 8, fontSize: 13.5 }}>
            {cardRows.map(([label, value]) => (
              <div key={label} className="kv-row">
                <span className="text-muted">{label}</span>
                <span className="mono" style={{ fontWeight: 600 }}>{value ?? 0}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
