// Hàm dùng chung

// Lỗi kèm mã HTTP, được middleware lỗi trong app.js trả về cho client
function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

// Bọc controller async để Express 4 bắt được lỗi
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

// Chuỗi đã cắt khoảng trắng, tối đa maxLength ký tự ('' nếu không phải chuỗi)
const cleanText = (value, maxLength = 100) => (typeof value === 'string' ? value.trim().slice(0, maxLength) : '');

// UID thẻ RFID: chữ in hoa + số, 4–20 ký tự ('' nếu không hợp lệ). VD: "e3:4b:19:2a" → "E34B192A"
function normalizeUid(uid) {
  const value = String(uid || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  return value.length >= 4 && value.length <= 20 ? value : '';
}

// Giờ Việt Nam (UTC+7) dùng cho thống kê theo ngày/giờ và hạn thẻ khách
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

// 23:59:59 cùng ngày (giờ Việt Nam) – hạn mặc định của thẻ khách
function endOfDay(timestamp = Date.now()) {
  const local = new Date(timestamp + VN_OFFSET_MS);
  local.setUTCHours(23, 59, 59, 999);
  return local.getTime() - VN_OFFSET_MS;
}

module.exports = { httpError, asyncRoute, cleanText, normalizeUid, VN_OFFSET_MS, endOfDay };
