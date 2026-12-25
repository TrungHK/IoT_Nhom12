// Định nghĩa vai trò và phân quyền theo đúng sơ đồ Use Case

export const ROLES = {
  MANAGER: 'manager',
  STAFF: 'staff',
  ADMIN: 'admin'
};

export const ROLE_LABELS = {
  [ROLES.MANAGER]: 'Quản lý bãi đỗ xe',
  [ROLES.STAFF]: 'Nhân viên bãi đỗ',
  [ROLES.ADMIN]: 'Quản trị viên hệ thống'
};

export const ROLE_PERMISSIONS = {
  [ROLES.MANAGER]: [
    'overview',         // Tổng quan & chỗ trống
    'history',          // Lịch sử xe vào/ra
    'rfid-cards',       // Quản lý thẻ RFID (Thành viên | Guest)
    'staff',            // Quản lý nhân viên bãi đỗ & cấp tài khoản staff
    'reports'           // Báo cáo hoạt động
  ],
  [ROLES.STAFF]: [
    'overview',         // Tổng quan & chỗ trống
    'history',          // Lịch sử xe vào/ra
    'rfid-cards',       // Tra cứu thẻ RFID & nhập biển số Guest
    'gate-ops',         // Vận hành cổng
    'incidents',        // Ghi chú sự cố đặc biệt (mất thẻ...)
    'devices'           // Trạng thái thiết bị
  ],
  [ROLES.ADMIN]: [
    'accounts',         // Quản lý tài khoản
    'permissions',      // Phân quyền người dùng
    'audit-logs'        // Nhật ký thao tác hệ thống (Audit Log)
  ]
};

export function hasAccess(role, pageKey) {
  if (!role) return false;
  const allowed = ROLE_PERMISSIONS[role] || [];
  return allowed.includes(pageKey);
}

export function getDefaultPageForRole(role) {
  if (role === ROLES.ADMIN) return 'accounts';
  return 'overview';
}
