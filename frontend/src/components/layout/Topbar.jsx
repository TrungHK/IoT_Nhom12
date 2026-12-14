import React from 'react';
import { Menu, Wifi, Server } from 'lucide-react';
import { useParking } from '../../context/ParkingContext';
import { useAuth } from '../../context/AuthContext';
import { ROLES } from '../../utils/permissions';

export default function Topbar({ title, onOpenMobile }) {
  const { esp32Online, backendConnected } = useParking();
  const { currentUser } = useAuth();
  const showDevice = currentUser?.role === ROLES.MANAGER || currentUser?.role === ROLES.STAFF;

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button className="mobile-menu-btn" onClick={onOpenMobile}>
          <Menu size={22} />
        </button>
        <h1 className="page-title">{title}</h1>
      </div>

      <div className="topbar-right">
        {showDevice && (
          <div className="status-pill" title="ESP32 gửi trạng thái bãi trong 30 giây gần nhất">
            <span className={`dot ${esp32Online ? 'dot-online' : 'dot-offline'}`} />
            <Wifi size={14} />
            <span>ESP32 {esp32Online ? 'Online' : 'Offline'}</span>
          </div>
        )}
        <div className="status-pill">
          <span className={`dot ${backendConnected ? 'dot-online' : 'dot-offline'}`} />
          <Server size={14} color="#60a5fa" />
          <span>Backend {backendConnected ? 'kết nối' : 'mất kết nối'}</span>
        </div>
      </div>
    </header>
  );
}
