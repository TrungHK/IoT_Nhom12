const { getDb } = require('../config/firebase');
const { publishWhitelist } = require('../services/parkingService');
const { httpError, cleanText, normalizeUid } = require('../utils');
const { normalizePlate, formatPlate } = require('../plate');

const CARD_TYPES = ['resident', 'guest'];

function cardRef(rawUid) {
  const uid = normalizeUid(rawUid);
  if (!uid) throw httpError(400, 'UID thẻ không hợp lệ (4–20 ký tự chữ/số)');
  return getDb().ref(`parking/cards/${uid}`);
}

// UC06, UC08: danh sách thẻ (object theo UID, giống cấu trúc trên Firebase)
async function list(req, res) {
  const cards = (await getDb().ref('parking/cards').once('value')).val() || {};
  res.json({ success: true, data: cards });
}

// UC07: đăng ký thẻ cư dân, UC09: thêm thẻ khách vào kho / nhập biển số thủ công cho thẻ khách
async function upsert(req, res) {
  const ref = cardRef(req.body.uid);
  const uid = ref.key;
  const cardType = req.body.cardType || 'resident';
  const status = req.body.status || 'active';
  const ownerName = cleanText(req.body.ownerName);
  const now = Date.now();

  if (!CARD_TYPES.includes(cardType)) throw httpError(400, 'cardType phải là resident hoặc guest');
  if (!['active', 'blocked'].includes(status)) throw httpError(400, 'status phải là active hoặc blocked');
  if (cardType === 'resident' && !ownerName) throw httpError(400, 'Thẻ cư dân cần tên chủ xe');

  const existing = (await ref.once('value')).val();
  // Chỉ quản lý được thêm thẻ mới (thành viên hoặc Guest); nhân viên chỉ cập nhật biển số thủ công cho thẻ Guest đã có
  if (req.user.role === 'staff' && (!existing || existing.cardType !== 'guest' || cardType !== 'guest')) {
    throw httpError(403, 'Chỉ quản lý mới được thêm thẻ mới; nhân viên chỉ được cập nhật biển số cho thẻ Guest đã có');
  }

  const isGuest = cardType === 'guest';
  const licensePlate = isGuest ? cleanText(req.body.licensePlate, 20).toUpperCase() : '';
  const inside = Boolean(existing && existing.inside);
  // Nhân viên nhập/sửa biển số thủ công khi xe khách đang trong bãi → đồng bộ luôn entryPlate để cổng ra đối chiếu
  const syncedEntryPlate = isGuest && inside
    ? (normalizePlate(licensePlate) || (existing && existing.entryPlate) || null)
    : (existing && existing.entryPlate) || null;

  const card = {
    ...existing,
    uid,
    cardType,
    status,
    ownerName: ownerName || (existing && existing.ownerName) || 'Khách vãng lai',
    ...(isGuest ? { licensePlate } : { licensePlate: null }),
    phone: cleanText(req.body.phone, 20),
    apartment: cleanText(req.body.apartment),
    expiresAt: null,
    inside,
    entryPlate: syncedEntryPlate,
    createdAt: (existing && existing.createdAt) || now,
    updatedAt: now,
    updatedBy: req.user.email
  };
  if (!isGuest) delete card.licensePlate;
  await ref.set(card);
  await publishWhitelist();
  res.status(existing ? 200 : 201).json({ success: true, data: card });
}

// UC06, UC08: khóa / mở khóa thẻ (thẻ khách đã thu hồi → kích hoạt lại)
async function toggle(req, res) {
  const ref = cardRef(req.params.uid);
  const card = (await ref.once('value')).val();
  if (!card) throw httpError(404, 'Không tìm thấy thẻ');
  const status = card.status === 'active' ? 'blocked' : 'active';
  await ref.update({ status, updatedAt: Date.now(), updatedBy: req.user.email });
  await publishWhitelist();
  res.json({ success: true, status, data: { ...card, status } });
}

// Nhân viên / quản lý nhập biển số thủ công khi xe vào mà OCR không đọc được biển
async function setEntryPlate(req, res) {
  const ref = cardRef(req.params.uid);
  const card = (await ref.once('value')).val();
  if (!card) throw httpError(404, 'Không tìm thấy thẻ');
  if (!card.inside) throw httpError(400, 'Xe của thẻ này hiện không ở trong bãi');

  const raw = cleanText(req.body.licensePlate, 20).toUpperCase();
  const normalized = normalizePlate(raw);
  if (!normalized || normalized.length < 4) throw httpError(400, 'Vui lòng nhập biển số hợp lệ');
  const display = formatPlate(normalized) || raw;
  const now = Date.now();

  const updates = {
    entryPlate: normalized,
    needsManualPlate: null,
    ...(card.cardType === 'guest' ? { licensePlate: display } : {}),
    updatedAt: now,
    updatedBy: req.user.email
  };
  await ref.update(updates);

  const logId = card.needsManualPlate && card.needsManualPlate.logId;
  if (logId) {
    await getDb().ref(`parking/logs/${logId}`).update({
      licensePlate: display,
      plate: normalized,
      plateCheck: 'OVERRIDDEN',
      note: `Nhập biển số thủ công bởi ${req.user.email}`
    });
  }

  res.json({ success: true, data: { ...card, ...updates } });
}

async function remove(req, res) {
  const ref = cardRef(req.params.uid);
  if (!(await ref.once('value')).exists()) throw httpError(404, 'Không tìm thấy thẻ');
  await ref.remove();
  await publishWhitelist();
  res.json({ success: true, message: 'Đã xóa thẻ' });
}

module.exports = { list, upsert, toggle, setEntryPlate, remove };
