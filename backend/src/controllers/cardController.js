const { getDb } = require('../config/firebase');
const { publishWhitelist } = require('../services/parkingService');
const { httpError, cleanText, normalizeUid, endOfDay } = require('../utils');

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

// UC07: đăng ký thẻ cư dân, UC09: cấp thẻ khách tạm thời (thêm mới hoặc cập nhật)
async function upsert(req, res) {
  const ref = cardRef(req.body.uid);
  const uid = ref.key;
  const cardType = req.body.cardType || 'resident';
  const status = req.body.status || 'active';
  const ownerName = cleanText(req.body.ownerName);
  const now = Date.now();
  const expiresAt = req.body.expiresAt ? Number(req.body.expiresAt) : endOfDay(now);

  if (!CARD_TYPES.includes(cardType)) throw httpError(400, 'cardType phải là resident hoặc guest');
  if (!['active', 'blocked'].includes(status)) throw httpError(400, 'status phải là active hoặc blocked');
  if (cardType === 'resident' && !ownerName) throw httpError(400, 'Thẻ cư dân cần tên chủ xe');
  if (cardType === 'guest' && !(expiresAt > now)) throw httpError(400, 'Hạn dùng thẻ khách phải sau thời điểm hiện tại');

  const existing = (await ref.once('value')).val();
  // Nhân viên chỉ được cấp thẻ khách (UC09), không được sửa thẻ cư dân
  if (req.user.role === 'staff' && (cardType !== 'guest' || (existing && existing.cardType === 'resident'))) {
    throw httpError(403, 'Nhân viên chỉ được cấp thẻ khách vãng lai');
  }

  const card = {
    ...existing,
    uid,
    cardType,
    status,
    ownerName: ownerName || 'Khách vãng lai',
    licensePlate: cleanText(req.body.licensePlate, 20).toUpperCase(),
    phone: cleanText(req.body.phone, 20),
    apartment: cleanText(req.body.apartment),
    expiresAt: cardType === 'guest' ? expiresAt : null, // thẻ khách mặc định hết hạn cuối ngày
    inside: Boolean(existing && existing.inside),
    createdAt: (existing && existing.createdAt) || now,
    updatedAt: now,
    updatedBy: req.user.email
  };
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

async function remove(req, res) {
  const ref = cardRef(req.params.uid);
  if (!(await ref.once('value')).exists()) throw httpError(404, 'Không tìm thấy thẻ');
  await ref.remove();
  await publishWhitelist();
  res.json({ success: true, message: 'Đã xóa thẻ' });
}

module.exports = { list, upsert, toggle, remove };
