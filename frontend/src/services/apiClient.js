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

// Ảnh biển số cần token đăng nhập nên không gắn thẳng vào <img src>: tải về rồi tạo URL tạm (nhớ revokeObjectURL)
export async function fetchSnapshotUrl(id, retried = false) {
  const token = getAuthToken();
  let response;
  try {
    response = await fetch(`${API_BASE}/api/camera/snapshots/${encodeURIComponent(id)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
  } catch {
    throw connectionError();
  }
  if (response.status === 401 && !retried && token && !token.startsWith('demo-token-')) {
    const freshToken = await refreshIdToken().catch(() => '');
    if (freshToken) {
      setAuthToken(freshToken);
      return fetchSnapshotUrl(id, true);
    }
  }
  if (!response.ok) throw new Error(response.status === 404 ? 'Ảnh không còn (đã quá 30 ngày?)' : `Lỗi HTTP ${response.status}`);
  return URL.createObjectURL(await response.blob());
}

// URL luồng MJPEG trực tiếp từ ESP32-CAM qua backend proxy (truyền token qua query vì thẻ <img> không gửi header)
export function getCameraStreamUrl(gate, nonce = 0) {
  const token = getAuthToken();
  return `${API_BASE}/api/camera/${encodeURIComponent(gate)}/stream${toQuery({ token, t: nonce || undefined })}`;
}

export const apiClient = {
  // UC01
  getMe: () => request('/api/auth/me'),

  // UC02–UC05, UC10–UC12
  getParkingStatus: () => request('/api/parking/status'),
  getParkingLogs: (params) => request(`/api/parking/logs${toQuery(params)}`),
  // extra.skipPlateCheck: nhân viên đã đối chiếu xe sau cảnh báo lệch biển số
  verifyCard: (gate, uid, extra = {}) => request('/api/parking/verify', send('POST', { gate, uid, ...extra })),
  triggerBarrier: (gate, action = 'OPEN', extra = {}) =>
    request('/api/parking/barrier', send('POST', { gate, action, ...extra })),
  getDevices: () => request('/api/devices'),

  // UC06–UC09
  getCards: () => request('/api/cards'),
  upsertCard: (card) => request('/api/cards', send('POST', card)),
  toggleCard: (uid) => request(`/api/cards/${encodeURIComponent(uid)}/toggle`, { method: 'PATCH' }),
  setEntryPlate: (uid, licensePlate) =>
    request(`/api/cards/${encodeURIComponent(uid)}/entry-plate`, send('PATCH', { licensePlate })),
  deleteCard: (uid) => request(`/api/cards/${encodeURIComponent(uid)}`, { method: 'DELETE' }),

  // UC13
  getReportSummary: (params) => request(`/api/reports/summary${toQuery(params)}`),

  // Ghi chú sự cố (mất thẻ, hỏng thẻ...)
  getIncidents: (params) => request(`/api/incidents${toQuery(params)}`),
  createIncident: (incident) => request('/api/incidents', send('POST', incident)),
  updateIncident: (id, updates) => request(`/api/incidents/${encodeURIComponent(id)}`, send('PATCH', updates)),
  deleteIncident: (id) => request(`/api/incidents/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Quản lý nhân viên bãi đỗ (manager)
  getStaff: () => request('/api/staff'),
  createStaff: (staff) => request('/api/staff', send('POST', staff)),
  updateStaff: (uid, updates) => request(`/api/staff/${encodeURIComponent(uid)}`, send('PATCH', updates)),
  deleteStaff: (uid) => request(`/api/staff/${encodeURIComponent(uid)}`, { method: 'DELETE' }),

  // UC14, UC15
  getUsers: () => request('/api/users'),
  createUser: (user) => request('/api/users', send('POST', user)),
  updateUser: (uid, updates) => request(`/api/users/${encodeURIComponent(uid)}`, send('PATCH', updates)),
  deleteUser: (uid) => request(`/api/users/${encodeURIComponent(uid)}`, { method: 'DELETE' }),
  getAuditLogs: (params) => request(`/api/audit-logs${toQuery(params)}`)
};
