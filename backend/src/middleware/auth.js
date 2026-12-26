const { auth, getDb } = require('../config/firebase');
const { DEMO_USERS } = require('../config/sampleData');

const ROLES = ['admin', 'manager', 'staff'];

// Token demo "demo-token-<vai trò>" của frontend: bật mặc định khi chạy dev, tắt khi NODE_ENV=production
// (hoặc đặt DEMO_LOGIN=true/false để ghi đè)
const demoLoginEnabled = () =>
  (process.env.DEMO_LOGIN || (process.env.NODE_ENV === 'production' ? 'false' : 'true')) === 'true';

// UC01: xác thực Firebase ID token (hoặc token demo), sau đó lấy vai trò từ /parking/users/{uid}
async function authenticate(req, res, next) {
  const headerToken = (/^Bearer\s+(.+)$/i.exec(req.headers.authorization || '') || [])[1];
  // Thẻ <img> của luồng MJPEG không gửi được header Authorization → cho phép ?token=... riêng cho GET */stream
  const queryToken = req.method === 'GET' && req.path.endsWith('/stream') ? String(req.query.token || '') : '';
  const token = headerToken || queryToken;
  if (!token) return res.status(401).json({ success: false, message: 'Thiếu token đăng nhập' });

  const demoRole = (/^demo-token-(admin|manager|staff)$/.exec(token) || [])[1];
  const isDemo = Boolean(demoRole) && demoLoginEnabled();
  let uid;
  let email = '';
  if (isDemo) {
    uid = DEMO_USERS[demoRole].uid;
  } else {
    try {
      const decoded = await auth.verifyIdToken(token);
      uid = decoded.uid;
      email = decoded.email || '';
    } catch {
      return res.status(401).json({ success: false, message: 'Token không hợp lệ hoặc đã hết hạn' });
    }
  }

  try {
    const profile = (await getDb().ref(`parking/users/${uid}`).once('value')).val() || (isDemo ? DEMO_USERS[demoRole] : null);
    if (!profile || profile.status === 'locked' || !ROLES.includes(profile.role)) {
      return res.status(403).json({ success: false, message: 'Tài khoản không tồn tại, đã bị khóa hoặc chưa được phân quyền' });
    }
    req.user = { uid, email: profile.email || email, fullName: profile.fullName || email, role: profile.role, status: profile.status || 'active' };
    return next();
  } catch (error) {
    return next(error);
  }
}

function allowRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Bạn không có quyền thực hiện chức năng này' });
    }
    return next();
  };
}

module.exports = { authenticate, allowRoles };
