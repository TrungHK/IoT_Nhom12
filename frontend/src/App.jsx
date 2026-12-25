import React, { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ParkingProvider } from './context/ParkingContext';
import Sidebar from './components/layout/Sidebar';
import Topbar from './components/layout/Topbar';
import LoginPage from './pages/LoginPage';
import OverviewPage from './pages/OverviewPage';
import HistoryPage from './pages/HistoryPage';
import RfidCardsPage from './pages/RfidCardsPage';
import GateOperationsPage from './pages/GateOperationsPage';
import DevicesPage from './pages/DevicesPage';
import IncidentsPage from './pages/IncidentsPage';
import StaffPage from './pages/StaffPage';
import ReportsPage from './pages/ReportsPage';
import AccountsPage from './pages/AccountsPage';
import PermissionsPage from './pages/PermissionsPage';
import AuditLogsPage from './pages/AuditLogsPage';
import { ManualPlateModal } from './components/PlateCamera';
import { ROLES, getDefaultPageForRole, hasAccess } from './utils/permissions';

const PAGE_TITLES = {
  overview: 'Tổng quan bãi đỗ xe',
  history: 'Lịch sử xe vào / ra',
  'rfid-cards': 'Quản lý thẻ RFID',
  'gate-ops': 'Vận hành cổng',
  incidents: 'Ghi chú sự cố đặc biệt',
  devices: 'Theo dõi trạng thái thiết bị',
  staff: 'Quản lý nhân viên bãi đỗ',
  reports: 'Báo cáo hoạt động bãi xe',
  accounts: 'Quản lý tài khoản',
  permissions: 'Phân quyền người dùng',
  'audit-logs': 'Nhật ký thao tác hệ thống'
};

function AppContent() {
  const { currentUser } = useAuth();
  const [activePage, setActivePage] = useState('overview');
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (currentUser) {
      if (!hasAccess(currentUser.role, activePage)) {
        setActivePage(getDefaultPageForRole(currentUser.role));
      }
    }
  }, [currentUser, activePage]);

  if (!currentUser) {
    return <LoginPage />;
  }

  // Đổi tài khoản (vd: quản lý đang ở trang Báo cáo → đăng nhập admin): chọn trang hợp lệ ngay
  // trong lần render này, tránh để trang cũ kịp gọi API không được phép (403)
  const page = hasAccess(currentUser.role, activePage) ? activePage : getDefaultPageForRole(currentUser.role);

  const renderPage = () => {
    switch (page) {
      case 'overview':
        return <OverviewPage />;
      case 'history':
        return <HistoryPage />;
      case 'rfid-cards':
        return <RfidCardsPage />;
      case 'gate-ops':
        return <GateOperationsPage />;
      case 'incidents':
        return <IncidentsPage />;
      case 'devices':
        return <DevicesPage />;
      case 'staff':
        return <StaffPage />;
      case 'reports':
        return <ReportsPage />;
      case 'accounts':
        return <AccountsPage />;
      case 'permissions':
        return <PermissionsPage />;
      case 'audit-logs':
        return <AuditLogsPage />;
      default:
        return <OverviewPage />;
    }
  };

  return (
    <div className="app-shell">
      <Sidebar
        activePage={page}
        onSelectPage={setActivePage}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="main-wrapper">
        <Topbar
          title={PAGE_TITLES[page] || 'Smart Parking'}
          onOpenMobile={() => setMobileOpen((prev) => !prev)}
        />
        <main className="main-content">{renderPage()}</main>
      </div>

      {(currentUser.role === ROLES.STAFF || currentUser.role === ROLES.MANAGER) && <ManualPlateModal />}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <ParkingProvider>
        <AppContent />
      </ParkingProvider>
    </AuthProvider>
  );
}
