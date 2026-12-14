// Định dạng hiển thị dùng chung. Mọi mốc thời gian theo giờ Việt Nam (UTC+7) giống backend.
const TIME_ZONE = 'Asia/Ho_Chi_Minh';
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

export const formatDateTime = (ts) => (ts ? new Date(ts).toLocaleString('vi-VN', { timeZone: TIME_ZONE }) : '---');
export const formatTime = (ts) => (ts ? new Date(ts).toLocaleTimeString('vi-VN', { timeZone: TIME_ZONE }) : '---');

export function formatDuration(ms) {
  if (!(ms > 0)) return '---';
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return 'Dưới 1 phút';
  if (minutes < 60) return `${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours} giờ ${minutes % 60} phút` : `${hours} giờ`;
}

// 0h ngày chứa mốc ts (giờ Việt Nam)
export const startOfDay = (ts = Date.now()) => Math.floor((ts + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS;

// Ô chọn ngày 'YYYY-MM-DD' ↔ mốc thời gian (ms)
export const toDateInput = (ts) => new Date(ts + VN_OFFSET_MS).toISOString().slice(0, 10);
export function fromDateInput(value, endOfDay = false) {
  if (!value) return undefined;
  const start = Date.parse(`${value}T00:00:00+07:00`);
  return endOfDay ? start + DAY_MS - 1 : start;
}

// Giống backend: UID chỉ gồm chữ in hoa và số (bỏ dấu :, khoảng trắng... khi chép từ đầu đọc)
export const normalizeUid = (value) => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export const GATE_LABELS = { entry: 'Cổng vào', exit: 'Cổng ra' };
export const SOURCE_LABELS = { rfid: 'Đầu đọc RFID', web: 'Nhân viên nhập', manual: 'Mở thủ công' };
export const CARD_TYPE_LABELS = { resident: 'Cư dân', guest: 'Khách vãng lai', manual: 'Thủ công' };

// Trạng thái thẻ: active | blocked | returned (thẻ khách đã thu hồi) | expired (thẻ khách quá hạn)
export const CARD_STATUS = {
  active: { label: 'Đang hoạt động', badge: 'badge-success' },
  blocked: { label: 'Đã khóa', badge: 'badge-danger' },
  returned: { label: 'Đã thu hồi', badge: 'badge-muted' },
  expired: { label: 'Hết hạn', badge: 'badge-warning' }
};

export function cardStatusOf(card, now = Date.now()) {
  if (card.status === 'active' && card.expiresAt && now > card.expiresAt) return 'expired';
  return CARD_STATUS[card.status] ? card.status : 'active';
}

// HC-SR04: firmware trả 999 khi không nhận được tiếng vọng; tầm đo thực tế 2–400 cm
export function sensorState(distance) {
  if (distance === undefined || distance === null) return { ok: false, label: 'Chưa có dữ liệu' };
  if (distance >= 400 || distance <= 1) return { ok: false, label: 'Không đo được' };
  return { ok: true, label: 'Hoạt động bình thường' };
}

// Chuỗi CSV (Excel đọc được tiếng Việt nhờ BOM)
export function downloadCsv(filename, header, rows) {
  const escape = (value) => {
    const text = String(value ?? '');
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const csv = [header, ...rows].map((row) => row.map(escape).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
