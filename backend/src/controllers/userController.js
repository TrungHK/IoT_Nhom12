const { auth, getDb } = require('../config/firebase');
const { httpError, cleanText } = require('../utils');

const ROLES = ['admin', 'manager', 'staff'];
const SHIFTS = ['', 'morning', 'afternoon', 'night', 'flexible'];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const usersRef = () => getDb().ref('parking/users');
function userRef(uid) {
  if (!/^[\w-]{1,128}$/.test(uid)) throw httpError(400, 'uid không hợp lệ');
  return getDb().ref(`parking/users/${uid}`);
}

// Nhật ký thao tác của quản trị viên
const writeAudit = (actor, action, target, details) =>
  getDb().ref('parking/auditLogs').push({ actorUid: actor.uid, actorEmail: actor.email || '', action, target, details, timestamp: Date.now() });

// UC14: danh sách tài khoản
async function list(req, res) {
  const users = (await usersRef().once('value')).val() || {};
  res.json({ success: true, data: Object.entries(users).map(([uid, user]) => ({ uid, ...user })) });
}

// UC14: tạo tài khoản (Firebase Auth + hồ sơ /parking/users/{uid}), UC15: gán vai trò ban đầu
async function create(req, res) {
  const fullName = cleanText(req.body.fullName, 120);
  const email = cleanText(req.body.email).toLowerCase();
  const { password } = req.body;
  const role = req.body.role || 'staff';
  if (!fullName || !EMAIL_PATTERN.test(email)) throw httpError(400, 'Cần họ tên và email hợp lệ');
  if (typeof password !== 'string' || password.length < 8) throw httpError(400, 'Mật khẩu tối thiểu 8 ký tự');
  if (!ROLES.includes(role)) throw httpError(400, 'Vai trò phải là admin, manager hoặc staff');

  const users = Object.values((await usersRef().once('value')).val() || {});
  if (users.some((u) => u.email === email)) throw httpError(409, 'Email đã được sử dụng');

  let created;
  try {
    created = await auth.createUser({ email, password, displayName: fullName });
  } catch (error) {
    const duplicate = error.code === 'auth/email-already-exists';
    throw httpError(duplicate ? 409 : 400, duplicate ? 'Email đã được sử dụng' : 'Không tạo được tài khoản đăng nhập');
  }
  const now = Date.now();
  const profile = { uid: created.uid, email, fullName, role, status: 'active', createdAt: now, updatedAt: now, createdBy: req.user.uid };
  try {
    await userRef(created.uid).set(profile);
  } catch (error) {
    await auth.deleteUser(created.uid); // không để lại tài khoản Auth thiếu hồ sơ
    throw error;
  }
  await writeAudit(req.user, 'user.create', created.uid, { email, role });
  res.status(201).json({ success: true, data: profile });
}

// UC14: sửa họ tên, khóa/mở khóa; UC15: đổi vai trò
async function update(req, res) {
  const { uid } = req.params;
  const { fullName, role, status } = req.body;
  const updates = {};
  if (fullName !== undefined) {
    updates.fullName = cleanText(fullName, 120);
    if (!updates.fullName) throw httpError(400, 'Họ tên không được để trống');
  }
  if (role !== undefined) {
    if (!ROLES.includes(role)) throw httpError(400, 'Vai trò phải là admin, manager hoặc staff');
    if (uid === req.user.uid && role !== 'admin') throw httpError(400, 'Không thể tự bỏ quyền quản trị của mình');
    updates.role = role;
  }
  if (status !== undefined) {
    if (!['active', 'locked'].includes(status)) throw httpError(400, 'Trạng thái phải là active hoặc locked');
    if (uid === req.user.uid && status === 'locked') throw httpError(400, 'Không thể tự khóa tài khoản của mình');
    updates.status = status;
  }
  if (Object.keys(updates).length === 0) throw httpError(400, 'Không có thông tin nào để cập nhật');

  const ref = userRef(uid);
  const user = (await ref.once('value')).val();
  if (!user) throw httpError(404, 'Không tìm thấy tài khoản');
  Object.assign(updates, { updatedAt: Date.now(), updatedBy: req.user.uid });
  await ref.update(updates);
  if (updates.fullName) await auth.updateUser(uid, { displayName: updates.fullName });
  await writeAudit(req.user, 'user.update', uid, updates);
  res.json({ success: true, data: { uid, ...user, ...updates } });
}

// UC14: xóa tài khoản
async function remove(req, res) {
  const { uid } = req.params;
  if (uid === req.user.uid) throw httpError(400, 'Không thể tự xóa tài khoản của mình');
  const ref = userRef(uid);
  const user = (await ref.once('value')).val();
  if (!user) throw httpError(404, 'Không tìm thấy tài khoản');
  await auth.deleteUser(uid);
  await ref.remove();
  await writeAudit(req.user, 'user.delete', uid, { email: user.email });
  res.json({ success: true, message: 'Đã xóa tài khoản' });
}

// Quản lý: xem danh sách nhân viên bãi đỗ (role = staff)
async function listStaff(req, res) {
  const users = (await usersRef().once('value')).val() || {};
  const data = Object.entries(users)
    .map(([uid, user]) => ({ uid, ...user }))
    .filter((user) => user.role === 'staff')
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  res.json({ success: true, data });
}

// Quản lý: cấp tài khoản nhân viên bãi đỗ mới (luôn ép role = staff)
async function createStaff(req, res) {
  const fullName = cleanText(req.body.fullName, 120);
  const email = cleanText(req.body.email).toLowerCase();
  const { password } = req.body;
  const shift = cleanText(req.body.shift, 20);
  if (!fullName || !EMAIL_PATTERN.test(email)) throw httpError(400, 'Cần họ tên và email hợp lệ');
  if (typeof password !== 'string' || password.length < 8) throw httpError(400, 'Mật khẩu tối thiểu 8 ký tự');
  if (!SHIFTS.includes(shift)) throw httpError(400, 'Ca trực không hợp lệ');

  const users = Object.values((await usersRef().once('value')).val() || {});
  if (users.some((u) => u.email === email)) throw httpError(409, 'Email đã được sử dụng');

  let created;
  try {
    created = await auth.createUser({ email, password, displayName: fullName });
  } catch (error) {
    const duplicate = error.code === 'auth/email-already-exists';
    throw httpError(duplicate ? 409 : 400, duplicate ? 'Email đã được sử dụng' : 'Không tạo được tài khoản đăng nhập');
  }
  const now = Date.now();
  const profile = {
    uid: created.uid,
    email,
    fullName,
    role: 'staff',
    status: 'active',
    phone: cleanText(req.body.phone, 20),
    employeeCode: cleanText(req.body.employeeCode, 30).toUpperCase(),
    shift,
    note: cleanText(req.body.note, 300),
    createdAt: now,
    updatedAt: now,
    createdBy: req.user.uid
  };
  try {
    await userRef(created.uid).set(profile);
  } catch (error) {
    await auth.deleteUser(created.uid);
    throw error;
  }
  await writeAudit(req.user, 'staff.create', created.uid, { email, employeeCode: profile.employeeCode });
  res.status(201).json({ success: true, data: profile });
}

// Quản lý: cập nhật thông tin hoặc khóa/mở khóa tài khoản nhân viên (chỉ cho phép trên role = staff)
async function updateStaff(req, res) {
  const { uid } = req.params;
  const ref = userRef(uid);
  const user = (await ref.once('value')).val();
  if (!user) throw httpError(404, 'Không tìm thấy nhân viên');
  if (user.role !== 'staff') throw httpError(403, 'Quản lý chỉ được chỉnh sửa tài khoản nhân viên bãi đỗ');

  const updates = {};
  if (req.body.fullName !== undefined) {
    updates.fullName = cleanText(req.body.fullName, 120);
    if (!updates.fullName) throw httpError(400, 'Họ tên không được để trống');
  }
  if (req.body.phone !== undefined) updates.phone = cleanText(req.body.phone, 20);
  if (req.body.employeeCode !== undefined) updates.employeeCode = cleanText(req.body.employeeCode, 30).toUpperCase();
  if (req.body.shift !== undefined) {
    const shift = cleanText(req.body.shift, 20);
    if (!SHIFTS.includes(shift)) throw httpError(400, 'Ca trực không hợp lệ');
    updates.shift = shift;
  }
  if (req.body.note !== undefined) updates.note = cleanText(req.body.note, 300);
  if (req.body.status !== undefined) {
    if (!['active', 'locked'].includes(req.body.status)) throw httpError(400, 'Trạng thái phải là active hoặc locked');
    updates.status = req.body.status;
  }
  if (Object.keys(updates).length === 0) throw httpError(400, 'Không có thông tin nào để cập nhật');

  Object.assign(updates, { updatedAt: Date.now(), updatedBy: req.user.uid });
  await ref.update(updates);
  if (updates.fullName) await auth.updateUser(uid, { displayName: updates.fullName });
  await writeAudit(req.user, 'staff.update', uid, updates);
  res.json({ success: true, data: { uid, ...user, ...updates } });
}

// Quản lý: xóa tài khoản nhân viên (chỉ cho phép trên role = staff)
async function removeStaff(req, res) {
  const { uid } = req.params;
  const ref = userRef(uid);
  const user = (await ref.once('value')).val();
  if (!user) throw httpError(404, 'Không tìm thấy nhân viên');
  if (user.role !== 'staff') throw httpError(403, 'Quản lý chỉ được xóa tài khoản nhân viên bãi đỗ');
  await auth.deleteUser(uid);
  await ref.remove();
  await writeAudit(req.user, 'staff.delete', uid, { email: user.email });
  res.json({ success: true, message: 'Đã xóa tài khoản nhân viên' });
}

// Quản trị viên: xem nhật ký thao tác hệ thống (parking/auditLogs)
async function listAuditLogs(req, res) {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const action = cleanText(req.query.action, 50);
  const q = cleanText(req.query.q, 100).toLowerCase();
  const from = req.query.from !== undefined ? Number(req.query.from) : null;
  const to = req.query.to !== undefined ? Number(req.query.to) : null;
  if ((from !== null && !Number.isFinite(from)) || (to !== null && !Number.isFinite(to)) || (from !== null && to !== null && from > to)) {
    throw httpError(400, 'Khoảng thời gian from/to không hợp lệ');
  }

  const raw = (await getDb().ref('parking/auditLogs').once('value')).val() || {};
  const filtered = Object.entries(raw)
    .map(([id, item]) => ({ id, ...item }))
    .filter((item) => (!action || item.action === action))
    .filter((item) => (from === null || (item.timestamp || 0) >= from))
    .filter((item) => (to === null || (item.timestamp || 0) <= to))
    .filter((item) => !q || [item.actorEmail, item.actorUid, item.action, item.target, JSON.stringify(item.details || {})]
      .some((v) => String(v || '').toLowerCase().includes(q)))
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  const start = (page - 1) * limit;
  const data = filtered.slice(start, start + limit);
  res.json({
    success: true,
    data,
    pagination: { page, limit, total: filtered.length, hasMore: start + limit < filtered.length }
  });
}

module.exports = { list, create, update, remove, listStaff, createStaff, updateStaff, removeStaff, listAuditLogs };
