// Kết nối CSDL và xác thực:
// - Có serviceAccountKey.json + FIREBASE_DATABASE_URL → dùng Firebase Realtime Database + Firebase Auth.
// - Không có → dùng CSDL tạm trong RAM kèm dữ liệu mẫu (chạy demo / kiểm thử không cần Firebase,
//   chỉ đăng nhập được bằng tài khoản demo, dữ liệu mất khi tắt server).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');
const { createMemoryDb } = require('./memoryDb');
const { sampleData } = require('./sampleData');

let db = null;
let mode = 'memory';

function initFirebase() {
  const keyPath = path.resolve(process.env.FIREBASE_SERVICE_ACCOUNT_PATH || './serviceAccountKey.json');
  if (fs.existsSync(keyPath) && process.env.FIREBASE_DATABASE_URL) {
    admin.initializeApp({
      credential: admin.credential.cert(require(keyPath)),
      databaseURL: process.env.FIREBASE_DATABASE_URL
    });
    db = admin.database();
    mode = 'firebase';
    console.log('[DB] Firebase Realtime Database:', process.env.FIREBASE_DATABASE_URL);
  } else {
    useMemoryDb(sampleData());
    console.warn(`[DB] Không thấy ${keyPath} → dùng CSDL tạm trong RAM (dữ liệu mất khi tắt server).`);
  }
}

function useMemoryDb(data = {}) {
  db = createMemoryDb(data);
  mode = 'memory';
}

// Tài khoản demo không có trong Firebase Auth nên bỏ qua lỗi "không tìm thấy" khi sửa/xóa
function ignoreMissingUser(error) {
  if (error.code !== 'auth/user-not-found') throw error;
}

const auth = {
  verifyIdToken: (token) =>
    mode === 'firebase' ? admin.auth().verifyIdToken(token) : Promise.reject(new Error('Chưa cấu hình Firebase')),
  createUser: (data) =>
    mode === 'firebase' ? admin.auth().createUser(data) : Promise.resolve({ uid: `user-${crypto.randomUUID().slice(0, 8)}` }),
  updateUser: (uid, data) =>
    mode === 'firebase' ? admin.auth().updateUser(uid, data).catch(ignoreMissingUser) : Promise.resolve(),
  deleteUser: (uid) =>
    mode === 'firebase' ? admin.auth().deleteUser(uid).catch(ignoreMissingUser) : Promise.resolve()
};

module.exports = { initFirebase, useMemoryDb, auth, getDb: () => db, getDbMode: () => mode };
