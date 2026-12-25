// UC10 – Xác thực thẻ RFID và UC11 – Ghi nhận xe vào/ra (kèm chụp và so biển số nếu cổng có camera)
const { getDb } = require('../config/firebase');
const { TOPICS, publish } = require('../config/mqtt');
const { httpError, normalizeUid } = require('../utils');
const { normalizePlate, comparePlates, formatPlate } = require('../plate');
const { capturePlate } = require('./cameraService');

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
  NOT_INSIDE: 'Không có lượt vào tương ứng',
  PLATE_MISMATCH: 'Biển số xe ra khác lúc vào',
  PLATE_HOLD: 'Xe đang bị giữ, chờ nhân viên kiểm tra'
};
// Camera xác nhận đúng xe (đọc khớp hoặc chỉ lệch 1 ký tự do OCR)
const PLATE_OK = ['MATCH', 'SIMILAR'];
const decide = (allowed, reason) => ({ allowed, reason, message: MESSAGES[reason] });

// Quy tắc cho xe qua cổng (hàm thuần, dễ kiểm thử)
function checkCard(card, gate, status, now = Date.now()) {
  if (!card) return decide(false, 'NOT_REGISTERED');
  // Xe đã vào thì luôn được ra, kể cả khi thẻ vừa bị khóa hoặc hết hạn
  if (gate === 'exit') return card.inside ? decide(true, 'OK_EXIT') : decide(false, 'NOT_INSIDE');
  if (card.status === 'blocked') return decide(false, 'BLOCKED');
  // Thẻ khách dùng lại nhiều lượt: không chặn trạng thái returned hay hết hạn
  const isGuest = card.cardType === 'guest';
  if (!isGuest && card.status === 'returned') return decide(false, 'RETURNED');
  if (!isGuest && card.expiresAt && now > card.expiresAt) return decide(false, 'EXPIRED');
  if (card.inside) return decide(false, 'ALREADY_INSIDE');
  if (status && status.totalSlots > 0 && status.availableSlots <= 0) return decide(false, 'PARKING_FULL');
  return decide(true, 'OK_ENTRY');
}

// Đầu đọc có thể gửi lặp khi thẻ đặt lâu: bỏ qua cùng thẻ, cùng cổng trong 3 giây
const DEBOUNCE_MS = 3000;
const recentSwipes = new Map();
const processing = new Set(); // thẻ đang chờ camera + OCR (vài giây): không xử lý thêm lượt thứ hai cùng lúc

// Kết quả so biển số camera đọc được với biển dự kiến:
//   MATCH | SIMILAR (lệch 1 ký tự, thường do OCR) | MISMATCH | UNREADABLE (không đọc ra biển số)
//   NO_REFERENCE (không có biển để so) | NO_IMAGE (camera không gửi ảnh kịp) | OCR_OFFLINE (dịch vụ OCR tắt)
function checkPlate(camera, expected) {
  if (camera.error) return camera.error;
  if (!camera.plate) return 'UNREADABLE';
  if (!expected) return 'NO_REFERENCE';
  return comparePlates(camera.plate, expected);
}

// Cổng có camera: chụp, đọc biển số và so sánh
//   cổng vào: lưu biển chụp được vào entryPlate (thẻ khách tự gắn thêm vào licensePlate)
//   cổng ra:  so với biển chụp lúc xe vào (hoặc biển nhân viên nhập thủ công cho thẻ khách) – khác hẳn (MISMATCH) thì chặn
async function inspectPlate(gate, card) {
  const camera = await capturePlate(gate);
  if (!camera) return {}; // cổng chưa có camera: không kiểm tra biển số
  const isGuest = card.cardType === 'guest';
  const expected = gate === 'exit'
    ? card.entryPlate || (isGuest ? normalizePlate(card.licensePlate) : '')
    : '';
  return {
    plate: camera.plate,
    plateConfidence: camera.confidence,
    plateText: camera.text,
    snapshot: camera.snapshot,
    plateCheck: checkPlate(camera, expected),
    expectedPlate: expected,
    ...(gate === 'exit' ? { entrySnapshot: card.entrySnapshot || '' } : {})
  };
}

// Xử lý một lần quẹt thẻ (từ ESP32 qua MQTT hoặc nhân viên nhập trên web):
// kiểm tra thẻ → chụp biển số (nếu có camera) → cập nhật thẻ → ghi lịch sử → gửi kết quả và lệnh mở cổng cho ESP32.
// skipPlateCheck: nhân viên đã đối chiếu tận mắt sau cảnh báo lệch biển số → cho qua, không chụp lại.
async function handleCardSwipe({ gate, uid, source = 'rfid', by = '', skipPlateCheck = false }) {
  if (!GATES.includes(gate)) throw httpError(400, 'gate phải là "entry" hoặc "exit"');
  const cardUid = normalizeUid(uid);
  if (!cardUid) throw httpError(400, 'UID thẻ không hợp lệ (4–20 ký tự chữ/số)');

  const now = Date.now();
  const swipeKey = `${gate}:${cardUid}`;
  if (source === 'rfid' && now - (recentSwipes.get(swipeKey) || 0) < DEBOUNCE_MS) return null;
  if (processing.has(cardUid)) {
    if (source === 'rfid') return null;
    throw httpError(409, 'Thẻ đang được xử lý, chờ vài giây rồi thử lại');
  }
  processing.add(cardUid);
  try {
    return await processSwipe({ gate, cardUid, source, by, skipPlateCheck, now });
  } finally {
    processing.delete(cardUid);
    recentSwipes.set(swipeKey, Date.now());
  }
}

async function processSwipe({ gate, cardUid, source, by, skipPlateCheck, now }) {
  const db = getDb();
  const cardRef = db.ref(`parking/cards/${cardUid}`);
  const [cardSnapshot, statusSnapshot] = await Promise.all([
    cardRef.once('value'),
    db.ref('parking/status').once('value')
  ]);
  const card = cardSnapshot.val();
  let decision = checkCard(card, gate, statusSnapshot.val(), now);

  // Chỉ chụp biển số khi thẻ hợp lệ (thẻ bị từ chối thì không cần chờ camera)
  let plateInfo = {};
  if (decision.allowed) plateInfo = skipPlateCheck ? { plateCheck: 'OVERRIDDEN' } : await inspectPlate(gate, card);
  if (gate === 'exit' && decision.allowed && !skipPlateCheck) {
    if (plateInfo.plateCheck === 'MISMATCH') decision = decide(false, 'PLATE_MISMATCH');
    else if (card.plateHold && !PLATE_OK.includes(plateInfo.plateCheck)) decision = decide(false, 'PLATE_HOLD');
  }

  const isGuest = Boolean(card && card.cardType === 'guest');
  const guestEntryPlate = decision.allowed && gate === 'entry' && isGuest ? formatPlate(plateInfo.plate || '') : '';
  const needsManualPlate = decision.allowed && gate === 'entry' && !plateInfo.plate;

  const log = {
    gate,
    uid: cardUid,
    action: gate === 'entry' ? 'IN' : 'OUT',
    result: decision.allowed ? 'SUCCESS' : 'DENIED',
    reason: decision.reason,
    message: decision.message,
    cardType: card ? card.cardType || 'resident' : 'unknown',
    ownerName: (card && card.ownerName) || '',
    licensePlate: guestEntryPlate || formatPlate(plateInfo.plate || '') || (isGuest && card && card.licensePlate) || formatPlate(card && card.entryPlate) || '',
    ...(needsManualPlate ? { note: 'Không đọc được biển số – cần nhân viên kiểm tra và nhập thủ công' } : {}),
    source, // 'rfid' | 'web' (mở bằng nút bấm / mở thủ công trên web ghi ở chỗ khác)
    by,
    timestamp: now,
    ...plateInfo
  };

  const logRef = await db.ref('parking/logs').push(log);

  if (decision.allowed && gate === 'entry') {
    // Lưu biển chụp lúc vào để so khi xe ra; nếu không đọc được biển thì gắn cờ needsManualPlate để web bật khung nhập
    const guestFields = isGuest
      ? { status: 'active', expiresAt: null, licensePlate: guestEntryPlate, updatedAt: now, updatedBy: by || 'Hệ thống' }
      : {};
    const manualPlateFlag = needsManualPlate
      ? { at: now, logId: logRef.key, snapshot: plateInfo.snapshot || '', reason: plateInfo.plateCheck || 'NO_CAMERA' }
      : null;
    await cardRef.update({
      inside: true, lastEntryAt: now, entryPlate: plateInfo.plate || null, entrySnapshot: plateInfo.snapshot || null, plateHold: null, needsManualPlate: manualPlateFlag, ...guestFields
    });
  } else if (decision.allowed) {
    log.durationMs = card.lastEntryAt ? now - card.lastEntryAt : null;
    await logRef.update({ durationMs: log.durationMs });
    // Thẻ khách: giải phóng biển số gắn tạm khi xe ra để dùng lại ngay cho khách tiếp theo
    const guestReset = isGuest
      ? { status: 'active', licensePlate: '', expiresAt: null, updatedAt: now, updatedBy: by || 'Hệ thống' }
      : {};
    await cardRef.update({ inside: false, lastExitAt: now, entryPlate: null, entrySnapshot: null, plateHold: null, needsManualPlate: null, ...guestReset });
  } else if (decision.reason === 'PLATE_MISMATCH') {
    // Giữ xe: web hiện cảnh báo (ảnh lúc vào + ảnh lúc ra) cho tới khi nhân viên cho ra hoặc camera đọc lại khớp
    await cardRef.update({ plateHold: { at: now, plate: plateInfo.plate || '', snapshot: plateInfo.snapshot || '' } });
  }

  publish(TOPICS.rfidResult, {
    gate,
    uid: cardUid,
    allowed: decision.allowed,
    reason: decision.reason,
    message: decision.message,
    ...(plateInfo.plate ? { plate: formatPlate(plateInfo.plate) } : {}) // hiện lên LCD nếu firmware hỗ trợ
  });
  if (decision.allowed) publish(TOPICS.barrierCmd, { gate, action: 'OPEN', by: by || 'system' });
  return { ...decision, card, log };
}

// Nhân viên bấm nút ở cổng: ESP32 đã mở thanh chắn, backend chụp ảnh (nếu có camera) và ghi lịch sử
async function recordButtonOpen(gate) {
  const timestamp = Date.now();
  const plateInfo = await inspectPlate(gate, {});
  await getDb().ref('parking/logs').push({
    gate,
    uid: '',
    action: gate === 'entry' ? 'IN' : 'OUT',
    result: 'SUCCESS',
    reason: 'MANUAL',
    message: 'Mở cổng bằng nút bấm',
    cardType: 'manual',
    ownerName: '',
    licensePlate: '',
    source: 'button',
    by: '',
    timestamp,
    ...plateInfo
  });
}

// Danh sách thẻ được phép vào (retained) để ESP32 tự quyết khi tạm mất kết nối backend
async function publishWhitelist() {
  const cards = (await getDb().ref('parking/cards').once('value')).val() || {};
  const uids = Object.values(cards).filter((c) => c.status === 'active').map((c) => c.uid);
  publish(TOPICS.cardsSync, { count: uids.length, uids, updatedAt: Date.now() }, { qos: 1, retain: true });
}

module.exports = { GATES, checkCard, checkPlate, handleCardSwipe, recordButtonOpen, publishWhitelist };
