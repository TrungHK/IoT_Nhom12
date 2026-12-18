const { getDb } = require('../config/firebase');
const { httpError, VN_OFFSET_MS } = require('../utils');

const DAY_MS = 24 * 60 * 60 * 1000;

// UC13: báo cáo thống kê trong khoảng from–to (ms, mặc định 30 ngày gần nhất), tính theo giờ Việt Nam
async function summary(req, res) {
  const to = req.query.to === undefined ? Date.now() : Number(req.query.to);
  const from = req.query.from === undefined ? to - 30 * DAY_MS : Number(req.query.from);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || from > to) {
    throw httpError(400, 'from/to phải là mốc thời gian (ms) hợp lệ và from <= to');
  }

  const db = getDb();
  const [logsSnapshot, cardsSnapshot, statusSnapshot] = await Promise.all([
    db.ref('parking/logs').orderByChild('timestamp').startAt(from).endAt(to).once('value'),
    db.ref('parking/cards').once('value'),
    db.ref('parking/status').once('value')
  ]);
  const logs = Object.values(logsSnapshot.val() || {});

  const traffic = { total: logs.length, entries: 0, exits: 0, rejected: 0, residents: 0, guests: 0 };
  const daily = {};
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, entries: 0, exits: 0 }));
  let durationTotal = 0;
  let durationCount = 0;

  for (const log of logs) {
    const local = new Date(log.timestamp + VN_OFFSET_MS);
    const date = local.toISOString().slice(0, 10);
    daily[date] = daily[date] || { date, entries: 0, exits: 0, rejected: 0 };
    if (log.result && log.result !== 'SUCCESS') {
      traffic.rejected++;
      daily[date].rejected++;
      continue;
    }
    const key = log.gate === 'entry' ? 'entries' : 'exits';
    traffic[key]++;
    daily[date][key]++;
    hourly[local.getUTCHours()][key]++;
    if (log.gate === 'entry' && log.cardType === 'resident') traffic.residents++;
    if (log.gate === 'entry' && log.cardType === 'guest') traffic.guests++;
    if (log.durationMs > 0) {
      durationTotal += log.durationMs;
      durationCount++;
    }
  }
  const peak = hourly.reduce((best, h) => (h.entries > best.entries ? h : best), hourly[0]);
  // Trả cả ms: làm tròn ra phút thì thời gian gửi dưới 30 giây thành 0, web hiểu nhầm là "chưa có dữ liệu"
  traffic.avgDurationMs = durationCount ? Math.round(durationTotal / durationCount) : 0;
  traffic.avgDurationMinutes = Math.round(traffic.avgDurationMs / 60000);
  traffic.peakHour = peak.entries > 0 ? peak.hour : null;

  const cards = { resident: 0, guest: 0, active: 0, blocked: 0, returned: 0, inside: 0 };
  for (const card of Object.values(cardsSnapshot.val() || {})) {
    cards[card.cardType === 'guest' ? 'guest' : 'resident']++;
    if (cards[card.status] !== undefined) cards[card.status]++;
    if (card.inside) cards.inside++;
  }

  const status = statusSnapshot.val() || {};
  res.json({
    success: true,
    data: {
      range: { from, to },
      traffic,
      cards,
      occupancy: { totalSlots: Number(status.totalSlots) || 0, availableSlots: Number(status.availableSlots) || 0 },
      daily: Object.values(daily).sort((a, b) => a.date.localeCompare(b.date)),
      hourly
    }
  });
}

module.exports = { summary };
