// Đăng nhập Firebase Authentication qua REST API (không cần cài thêm thư viện firebase).
// Bật khi đặt VITE_FIREBASE_API_KEY trong frontend/.env (Firebase Console → Project settings → Web API Key).
// Chưa đặt thì chỉ dùng được tài khoản demo.
const API_KEY = import.meta.env.VITE_FIREBASE_API_KEY || '';
const REFRESH_KEY = 'sp_refresh_token';

export const firebaseEnabled = Boolean(API_KEY);

const ERROR_MESSAGES = {
  INVALID_LOGIN_CREDENTIALS: 'Email hoặc mật khẩu không đúng',
  EMAIL_NOT_FOUND: 'Email hoặc mật khẩu không đúng',
  INVALID_PASSWORD: 'Email hoặc mật khẩu không đúng',
  INVALID_EMAIL: 'Email không hợp lệ',
  USER_DISABLED: 'Tài khoản đã bị vô hiệu hóa',
  TOO_MANY_ATTEMPTS_TRY_LATER: 'Đăng nhập sai quá nhiều lần, vui lòng thử lại sau'
};

async function post(url, body, asForm = false) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': asForm ? 'application/x-www-form-urlencoded' : 'application/json' },
    body: asForm ? new URLSearchParams(body) : JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = String(data?.error?.message || '').split(' ')[0];
    throw new Error(ERROR_MESSAGES[code] || 'Không đăng nhập được với Firebase');
  }
  return data;
}

// Trả về Firebase ID token để gửi kèm mọi request tới backend
export async function signInWithPassword(email, password) {
  const data = await post(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(API_KEY)}`,
    { email, password, returnSecureToken: true }
  );
  localStorage.setItem(REFRESH_KEY, data.refreshToken);
  return data.idToken;
}

// ID token hết hạn sau 1 giờ: đổi refresh token lấy token mới
export async function refreshIdToken() {
  const refreshToken = localStorage.getItem(REFRESH_KEY);
  if (!firebaseEnabled || !refreshToken) return '';
  const data = await post(
    `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(API_KEY)}`,
    { grant_type: 'refresh_token', refresh_token: refreshToken },
    true
  );
  localStorage.setItem(REFRESH_KEY, data.refresh_token);
  return data.id_token;
}

export function clearFirebaseSession() {
  localStorage.removeItem(REFRESH_KEY);
}
