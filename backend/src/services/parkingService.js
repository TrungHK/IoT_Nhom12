// UC10 – Xác thực thẻ RFID và UC11 – Ghi nhận xe vào/ra
const { getDb } = require('../config/firebase');
const { TOPICS, publish } = require('../config/mqtt');
const { httpError, normalizeUid } = require('../utils');

const GATES = ['entry', 'exit'];
const MESSAGES = {
  OK_ENTRY: 'Mời xe vào',
  OK_EXIT: 'Mời xe ra',
  NOT_REGISTERED: 'Thẻ chưa đăng ký',
  BLOCKED: 'Thẻ đang bị khóa',
  RETURNED: 'Thẻ khách đã thu hồi',
  EXPIRED: 'Thẻ khách đã hết hạn',
  ALREADY_INSIDE: 'Xe đã ở trong bãi',
  PARKING_FULL: 'Bãi đã hết chỗ',
  NOT_INSIDE: 'Không có lượt vào tương ứng'
};
const decide = (allowed, reason) => ({ allowed, reason, message: MESSAGES[reason] });

// Quy tắc cho xe qua cổng (hàm thuần, dễ kiểm thử)
function checkCard(card, gate, status, now = Date.now()) {
  if (!card) return decide(false, 'NOT_REGISTERED');
  // Xe đã vào thì luôn được ra, kể cả khi thẻ vừa bị khóa hoặc hết hạn
  if (gate === 'exit') return card.inside ? decide(true, 'OK_EXIT') : decide(false, 'NOT_INSIDE');
  if (card.status === 'blocked') return decide(false, 'BLOCKED');
  if (card.status === 'returned') return decide(false, 'RETURNED');
  if (card.expiresAt && now > card.expiresAt) return decide(false, 'EXPIRED');
  if (card.inside) return decide(false, 'ALREADY_INSIDE');
  if (status && status.totalSlots > 0 && status.availableSlots <= 0) return decide(false, 'PARKING_FULL');
  return decide(true, 'OK_ENTRY');
}

// Đầu đọc có thể gửi lặp khi thẻ đặt lâu: bỏ qua cùng thẻ, cùng cổng trong 3 giây
const DEBOUNCE_MS = 3000;
const recentSwipes = new Map();

// Xử lý một lần quẹt thẻ (từ ESP32 qua MQTT hoặc nhân viên nhập trên web):
// kiểm tra → cập nhật thẻ → ghi lịch sử → gửi kết quả và lệnh mở cổng cho ESP32
async function handleCardSwipe({ gate, uid, source = 'rfid', by = '' }) {
  if (!GATES.includes(gate)) throw httpError(400, 'gate phải là "entry" hoặc "exit"');
  const cardUid = normalizeUid(uid);
  if (!cardUid) throw httpError(400, 'UID thẻ không hợp lệ (4–20 ký tự chữ/số)');

  const now = Date.now();
  const swipeKey = `${gate}:${cardUid}`;
  if (source === 'rfid' && now - (recentSwipes.get(swipeKey) || 0) < DEBOUNCE_MS) return null;
  recentSwipes.set(swipeKey, now);

  const db = getDb();
  const cardRef = db.ref(`parking/cards/${cardUid}`);
  const [cardSnapshot, statusSnapshot] = await Promise.all([
    cardRef.once('value'),
    db.ref('parking/status').once('value')
  ]);
  const card = cardSnapshot.val();
  const decision = checkCard(card, gate, statusSnapshot.val(), now);

  const log = {
    gate,
    uid: cardUid,
    action: gate === 'entry' ? 'IN' : 'OUT',
    result: decision.allowed ? 'SUCCESS' : 'DENIED',
    reason: decision.reason,
    message: decision.message,
    cardType: card ? card.cardType || 'resident' : 'unknown',
    ownerName: (card && card.ownerName) || '',
    licensePlate: (card && card.licensePlate) || '',
    source, // 'rfid' | 'web'
    by,
    timestamp: now
  };

  if (decision.allowed && gate === 'entry') {
    await cardRef.update({ inside: true, lastEntryAt: now });
  } else if (decision.allowed) {
    log.durationMs = card.lastEntryAt ? now - card.lastEntryAt : null;
    const isGuest = card.cardType === 'guest';
    // UC08: thẻ khách tự động thu hồi khi xe ra (ghi lại lúc và ai thu hồi để web hiện đúng cột "Cập nhật")
    const revoke = isGuest ? { status: 'returned', updatedAt: now, updatedBy: by || 'Hệ thống' } : {};
    await cardRef.update({ inside: false, lastExitAt: now, ...revoke });
    if (isGuest) await publishWhitelist();
  }
  await db.ref('parking/logs').push(log);

  publish(TOPICS.rfidResult, { gate, uid: cardUid, allowed: decision.allowed, reason: decision.reason, message: decision.message });
  if (decision.allowed) publish(TOPICS.barrierCmd, { gate, action: 'OPEN', by: by || 'system' });
  return { ...decision, card, log };
}

// Danh sách thẻ được phép vào (retained) để ESP32 tự quyết khi tạm mất kết nối backend
async function publishWhitelist() {
  const cards = (await getDb().ref('parking/cards').once('value')).val() || {};
  const uids = Object.values(cards).filter((c) => c.status === 'active').map((c) => c.uid);
  publish(TOPICS.cardsSync, { count: uids.length, uids, updatedAt: Date.now() }, { qos: 1, retain: true });
}

module.exports = { GATES, checkCard, handleCardSwipe, publishWhitelist };
