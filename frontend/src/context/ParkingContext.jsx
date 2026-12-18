import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiClient } from '../services/apiClient';
import { useAuth } from './AuthContext';
import { ROLES } from '../utils/permissions';
import { startOfDay } from '../utils/format';

const ParkingContext = createContext(null);

const REFRESH_MS = 5000; // ESP32 gửi trạng thái mỗi 2 giây, web hỏi backend mỗi 5 giây
const PLATE_ALERT_MS = 30 * 60 * 1000; // cảnh báo lệch biển số trong 30 phút gần nhất
const ONLINE_TIMEOUT_MS = 30000; // giống backend: quá 30 giây không có dữ liệu coi như ESP32 mất kết nối
const EMPTY_STATUS = { availableSlots: 0, totalSlots: 0, slots: [], updatedAt: 0 };

// Dữ liệu dùng chung giữa các trang, lấy từ backend theo vai trò.
// Lịch sử đầy đủ (UC05) và báo cáo (UC13) do từng trang tự gọi API vì có bộ lọc riêng.
export const ParkingProvider = ({ children }) => {
  const { currentUser, logout } = useAuth();
  const role = currentUser?.role;
  const isOperator = role === ROLES.MANAGER || role === ROLES.STAFF;

  const [parkingStatus, setParkingStatus] = useState(EMPTY_STATUS);
  const [recentLogs, setRecentLogs] = useState([]);
  const [todayEvents, setTodayEvents] = useState(0);
  const [cards, setCards] = useState({});
  const [users, setUsers] = useState({});
  const [devices, setDevices] = useState({});
  const [mismatchLogs, setMismatchLogs] = useState([]);
  const [backendConnected, setBackendConnected] = useState(true);
  const [loaded, setLoaded] = useState(false);

  const handleError = useCallback((error) => {
    if (error?.status === 401) logout('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.');
    setBackendConnected(error?.status !== 0);
  }, [logout]);

  const loadCards = useCallback(() => apiClient.getCards().then((res) => setCards(res.data || {})), []);

  const loadUsers = useCallback(() => apiClient.getUsers().then((res) => {
    const map = {};
    (res.data || []).forEach((user) => { map[user.uid] = user; });
    setUsers(map);
  }), []);

  const refresh = useCallback(async () => {
    const tasks = [];
    if (isOperator) {
      tasks.push(
        apiClient.getParkingStatus().then((res) => setParkingStatus(res.data || EMPTY_STATUS)),
        apiClient.getParkingLogs({ limit: 10 }).then((res) => setRecentLogs(res.data || [])),
        apiClient.getParkingLogs({ from: startOfDay(), limit: 1 }).then((res) => setTodayEvents(res.pagination?.total || 0)),
        loadCards()
      );
    }
    if (role === ROLES.STAFF) {
      tasks.push(
        apiClient.getDevices().then((res) => setDevices(res.data || {})),
        // Lượt xe ra bị chặn vì biển số khác lúc vào – nhân viên cần ra kiểm tra
        apiClient.getParkingLogs({ plateCheck: 'MISMATCH', from: Date.now() - PLATE_ALERT_MS, limit: 10 })
          .then((res) => setMismatchLogs(res.data || []))
      );
    }
    if (role === ROLES.ADMIN) tasks.push(loadUsers());

    const failed = (await Promise.allSettled(tasks)).find((result) => result.status === 'rejected');
    if (failed) handleError(failed.reason);
    else setBackendConnected(true);
    setLoaded(true);
  }, [role, isOperator, loadCards, loadUsers, handleError]);

  useEffect(() => {
    setLoaded(false);
    setParkingStatus(EMPTY_STATUS);
    setRecentLogs([]);
    setCards({});
    setUsers({});
    setDevices({});
    setMismatchLogs([]);
    if (!role) return undefined;
    refresh();
    if (!isOperator) return undefined;
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [role, isOperator, refresh]);

  // Gọi API rồi tải lại dữ liệu liên quan. Lỗi được ném tiếp để trang hiển thị thông báo.
  const call = async (apiCall, reload) => {
    try {
      const res = await apiCall();
      if (reload) await reload().catch(() => {});
      return res;
    } catch (error) {
      handleError(error);
      throw error;
    }
  };

  const esp32Online = Boolean(parkingStatus.updatedAt) && Date.now() - parkingStatus.updatedAt < ONLINE_TIMEOUT_MS;

  // Cảnh báo còn hiệu lực: thẻ vẫn trong bãi từ lượt vào đó (nhân viên chưa cho ra), mỗi thẻ chỉ lấy lượt mới nhất
  const plateAlerts = mismatchLogs.filter((log, i) => {
    const card = cards[log.uid];
    return card?.inside && log.timestamp >= (card.lastEntryAt || 0) && mismatchLogs.findIndex((other) => other.uid === log.uid) === i;
  });

  return (
    <ParkingContext.Provider value={{
      parkingStatus,
      recentLogs,
      todayEvents,
      cards,
      users,
      devices,
      plateAlerts,
      esp32Online,
      backendConnected,
      loaded,
      refresh,
      // UC06–UC09
      upsertCard: (card) => call(() => apiClient.upsertCard(card), loadCards),
      toggleCardStatus: (uid) => call(() => apiClient.toggleCard(uid), loadCards),
      deleteCard: (uid) => call(() => apiClient.deleteCard(uid), loadCards),
      // UC10, UC11
      verifyCard: (gate, uid, extra) => call(() => apiClient.verifyCard(gate, uid, extra), refresh),
      triggerBarrier: (gate, action, extra) => call(() => apiClient.triggerBarrier(gate, action, extra), refresh),
      // UC14, UC15
      createUserAccount: (user) => call(() => apiClient.createUser(user), loadUsers),
      updateUserAccount: (uid, updates) => call(() => apiClient.updateUser(uid, updates), loadUsers),
      deleteUser: (uid) => call(() => apiClient.deleteUser(uid), loadUsers)
    }}>
      {children}
    </ParkingContext.Provider>
  );
};

export const useParking = () => useContext(ParkingContext);
