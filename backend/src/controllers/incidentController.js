const { getDb } = require('../config/firebase');
const { httpError, cleanText, normalizeUid } = require('../utils');

const INCIDENT_TYPES = ['lost_card', 'card_error', 'plate_issue', 'other'];
const INCIDENT_STATUSES = ['open', 'resolved'];

const incidentsRef = () => getDb().ref('parking/incidents');
function incidentRef(id) {
  if (!/^[\w-]{1,128}$/.test(id)) throw httpError(400, 'ID sự cố không hợp lệ');
  return getDb().ref(`parking/incidents/${id}`);
}

// Danh sách ghi chú sự cố đặc biệt (mất thẻ, hỏng thẻ, sự cố cổng...)
async function list(req, res) {
  const { status, type, q } = req.query;
  if (status && !INCIDENT_STATUSES.includes(status)) throw httpError(400, 'status phải là open hoặc resolved');
  if (type && !INCIDENT_TYPES.includes(type)) throw httpError(400, 'Loại sự cố không hợp lệ');

  const raw = (await incidentsRef().once('value')).val() || {};
  const keyword = cleanText(q, 100).toLowerCase();
  const data = Object.entries(raw)
    .map(([id, item]) => ({ id, ...item }))
    .filter((item) => (!status || item.status === status))
    .filter((item) => (!type || item.type === type))
    .filter((item) => !keyword || [item.licensePlate, item.cardUid, item.customerName, item.customerPhone, item.description, item.resolutionNote, item.createdBy]
      .some((v) => String(v || '').toLowerCase().includes(keyword)))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  res.json({ success: true, data });
}

// Tạo ghi chú sự cố mới (nhân viên bãi đỗ hoặc quản lý)
async function create(req, res) {
  const type = req.body.type || 'lost_card';
  const description = cleanText(req.body.description, 1000);
  if (!INCIDENT_TYPES.includes(type)) throw httpError(400, 'Loại sự cố không hợp lệ');
  if (!description) throw httpError(400, 'Vui lòng nhập nội dung ghi chú sự cố');

  const rawUid = cleanText(req.body.cardUid, 30);
  const cardUid = rawUid ? normalizeUid(rawUid) : '';
  if (rawUid && !cardUid) throw httpError(400, 'UID thẻ không hợp lệ (4–20 ký tự chữ/số)');

  const now = Date.now();
  const item = {
    type,
    status: 'open',
    licensePlate: cleanText(req.body.licensePlate, 20).toUpperCase(),
    cardUid,
    customerName: cleanText(req.body.customerName, 120),
    customerPhone: cleanText(req.body.customerPhone, 20),
    description,
    resolutionNote: '',
    createdAt: now,
    updatedAt: now,
    createdBy: req.user.email || '',
    createdByName: req.user.fullName || ''
  };
  const ref = await incidentsRef().push(item);
  res.status(201).json({ success: true, data: { id: ref.key, ...item } });
}

// Cập nhật ghi chú / đánh dấu đã xử lý hoặc mở lại
async function update(req, res) {
  const ref = incidentRef(req.params.id);
  const existing = (await ref.once('value')).val();
  if (!existing) throw httpError(404, 'Không tìm thấy ghi chú sự cố');

  const updates = {};
  if (req.body.type !== undefined) {
    if (!INCIDENT_TYPES.includes(req.body.type)) throw httpError(400, 'Loại sự cố không hợp lệ');
    updates.type = req.body.type;
  }
  if (req.body.description !== undefined) {
    const desc = cleanText(req.body.description, 1000);
    if (!desc) throw httpError(400, 'Nội dung ghi chú không được để trống');
    updates.description = desc;
  }
  if (req.body.licensePlate !== undefined) updates.licensePlate = cleanText(req.body.licensePlate, 20).toUpperCase();
  if (req.body.cardUid !== undefined) {
    const rawUid = cleanText(req.body.cardUid, 30);
    const cardUid = rawUid ? normalizeUid(rawUid) : '';
    if (rawUid && !cardUid) throw httpError(400, 'UID thẻ không hợp lệ (4–20 ký tự chữ/số)');
    updates.cardUid = cardUid;
  }
  if (req.body.customerName !== undefined) updates.customerName = cleanText(req.body.customerName, 120);
  if (req.body.customerPhone !== undefined) updates.customerPhone = cleanText(req.body.customerPhone, 20);
  if (req.body.resolutionNote !== undefined) updates.resolutionNote = cleanText(req.body.resolutionNote, 500);

  const now = Date.now();
  if (req.body.status !== undefined) {
    if (!INCIDENT_STATUSES.includes(req.body.status)) throw httpError(400, 'status phải là open hoặc resolved');
    updates.status = req.body.status;
    if (req.body.status === 'resolved') {
      updates.resolvedAt = now;
      updates.resolvedBy = req.user.email || '';
    } else {
      updates.resolvedAt = null;
      updates.resolvedBy = '';
    }
  }
  if (Object.keys(updates).length === 0) throw httpError(400, 'Không có thông tin nào để cập nhật');

  updates.updatedAt = now;
  updates.updatedBy = req.user.email || '';
  await ref.update(updates);
  res.json({ success: true, data: { id: req.params.id, ...existing, ...updates } });
}

// Xóa ghi chú sự cố (chỉ quản lý)
async function remove(req, res) {
  const ref = incidentRef(req.params.id);
  if (!(await ref.once('value')).exists()) throw httpError(404, 'Không tìm thấy ghi chú sự cố');
  await ref.remove();
  res.json({ success: true, message: 'Đã xóa ghi chú sự cố' });
}

module.exports = { list, create, update, remove };
