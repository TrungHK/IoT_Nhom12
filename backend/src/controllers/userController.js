const { auth, getDb } = require('../config/firebase');
const { httpError, cleanText } = require('../utils');

const ROLES = ['admin', 'manager', 'staff'];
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

module.exports = { list, create, update, remove };
