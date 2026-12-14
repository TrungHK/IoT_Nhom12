// Tài khoản demo (khớp nút "Đăng nhập nhanh" của frontend) và dữ liệu mẫu cho CSDL trong RAM
const DEMO_USERS = {
  manager: { uid: 'demo-manager-01', email: 'manager@smartparking.vn', fullName: 'Nguyễn Minh Quân', role: 'manager', status: 'active' },
  staff: { uid: 'demo-staff-01', email: 'staff@smartparking.vn', fullName: 'Trần Văn Hùng', role: 'staff', status: 'active' },
  admin: { uid: 'demo-admin-01', email: 'admin@smartparking.vn', fullName: 'Lê Hoàng Admin', role: 'admin', status: 'active' }
};

function sampleData() {
  const now = Date.now();
  const card = (uid, cardType, ownerName, licensePlate, extra = {}) => ({
    uid, cardType, ownerName, licensePlate, phone: '', apartment: '', status: 'active', inside: false, createdAt: now, updatedAt: now, ...extra
  });
  return {
    parking: {
      status: {
        availableSlots: 4,
        totalSlots: 4,
        slots: [1, 2, 3, 4].map((id) => ({ id, isOccupied: false, distance: 120 })),
        updatedAt: now
      },
      cards: {
        E34B192A: card('E34B192A', 'resident', 'Nguyễn Văn An', '29A-123.45', { apartment: 'P1204 - Tòa A', phone: '0912345678' }),
        A18C339F: card('A18C339F', 'resident', 'Trần Thị Bình', '30E-888.88', { apartment: 'P0802 - Tòa B', phone: '0987654321' }),
        GUEST001: card('GUEST001', 'guest', 'Khách vãng lai #01', '29H-567.89')
      },
      users: Object.fromEntries(Object.values(DEMO_USERS).map((u) => [u.uid, { ...u, createdAt: now }]))
    }
  };
}

module.exports = { DEMO_USERS, sampleData };
