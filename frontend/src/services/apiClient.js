// Frontend chỉ giao tiếp với Backend Node.js qua REST API (/api/*). Xem backend/API.md
import { refreshIdToken } from './firebaseAuth';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '';
const TOKEN_KEY = 'sp_auth_token';

export function getAuthToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setAuthToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

function toQuery(params = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') query.append(key, value);
  });
  const qs = query.toString();
  return qs ? `?${qs}` : '';
}

function connectionError() {
  const error = new Error('Không kết nối được Backend (kiểm tra server cổng 5000)');
  error.status = 0;
  return error;
}

async function request(path, options = {}, retried = false) {
  const token = getAuthToken();
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      }
    });
  } catch {
    throw connectionError();
  }

  // Firebase ID token hết hạn: làm mới một lần rồi gửi lại
  if (response.status === 401 && !retried && token && !token.startsWith('demo-token-')) {
    const freshToken = await refreshIdToken().catch(() => '');
    if (freshToken) {
      setAuthToken(freshToken);
      return request(path, options, true);
    }
  }

  const data = await response.json().catch(() => null);
  // Backend luôn trả JSON; lỗi 5xx không có JSON là do proxy (Vite) không gọi được backend
  if (!response.ok && !data && response.status >= 500) throw connectionError();
  if (!response.ok) {
    const error = new Error(data?.message || `Lỗi HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

const send = (method, body) => ({ method, body: JSON.stringify(body) });

export const apiClient = {
  // UC01
  getMe: () => request('/api/auth/me'),

  // UC02–UC05, UC10–UC12
  getParkingStatus: () => request('/api/parking/status'),
  getParkingLogs: (params) => request(`/api/parking/logs${toQuery(params)}`),
  verifyCard: (gate, uid) => request('/api/parking/verify', send('POST', { gate, uid })),
  triggerBarrier: (gate, action = 'OPEN', extra = {}) =>
    request('/api/parking/barrier', send('POST', { gate, action, ...extra })),
  getDevices: () => request('/api/devices'),

  // UC06–UC09
  getCards: () => request('/api/cards'),
  upsertCard: (card) => request('/api/cards', send('POST', card)),
  toggleCard: (uid) => request(`/api/cards/${encodeURIComponent(uid)}/toggle`, { method: 'PATCH' }),
  deleteCard: (uid) => request(`/api/cards/${encodeURIComponent(uid)}`, { method: 'DELETE' }),

  // UC13
  getReportSummary: (params) => request(`/api/reports/summary${toQuery(params)}`),

  // UC14, UC15
  getUsers: () => request('/api/users'),
  createUser: (user) => request('/api/users', send('POST', user)),
  updateUser: (uid, updates) => request(`/api/users/${encodeURIComponent(uid)}`, send('PATCH', updates)),
  deleteUser: (uid) => request(`/api/users/${encodeURIComponent(uid)}`, { method: 'DELETE' })
};
