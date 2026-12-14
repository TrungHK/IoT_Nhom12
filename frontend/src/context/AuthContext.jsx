import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiClient, getAuthToken, setAuthToken } from '../services/apiClient';
import { clearFirebaseSession, firebaseEnabled, signInWithPassword } from '../services/firebaseAuth';
import { ROLES, ROLE_LABELS } from '../utils/permissions';

const AuthContext = createContext(null);
const USER_KEY = 'sp_current_user';

// Tài khoản demo: backend chấp nhận token "demo-token-<vai trò>" khi chạy ở chế độ phát triển
export const DEMO_PASSWORD = '123456';
const DEMO_ACCOUNTS = {
  'manager@smartparking.vn': ROLES.MANAGER,
  'staff@smartparking.vn': ROLES.STAFF,
  'admin@smartparking.vn': ROLES.ADMIN
};

function savedUser() {
  try {
    return getAuthToken() ? JSON.parse(localStorage.getItem(USER_KEY)) : null;
  } catch {
    return null;
  }
}

export const AuthProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(savedUser);
  const [authLoading, setAuthLoading] = useState(false);
  const [sessionMessage, setSessionMessage] = useState('');

  const saveUser = (user) => {
    setCurrentUser(user);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  };

  // message: lý do hiện ở trang đăng nhập (vd: phiên hết hạn); bấm nút Đăng xuất thì không có
  const logout = useCallback((message) => {
    setAuthToken('');
    clearFirebaseSession();
    localStorage.removeItem(USER_KEY);
    setCurrentUser(null);
    setSessionMessage(typeof message === 'string' ? message : '');
  }, []);

  // Mở lại trang: hỏi backend để lấy vai trò mới nhất (quản trị viên có thể đã đổi quyền hoặc khóa tài khoản)
  useEffect(() => {
    if (!getAuthToken()) return;
    apiClient
      .getMe()
      .then((res) => saveUser(res.data))
      .catch((error) => {
        if (error.status === 401 || error.status === 403) logout(error.message);
      });
  }, [logout]);

  // Có token → GET /api/auth/me. Backend quyết định tài khoản và vai trò.
  const signInWithToken = async (token) => {
    setAuthToken(token);
    try {
      const res = await apiClient.getMe();
      saveUser(res.data);
      setSessionMessage('');
      return { success: true };
    } catch (error) {
      setAuthToken('');
      clearFirebaseSession();
      return { success: false, message: error.message };
    }
  };

  const withLoading = async (action) => {
    setAuthLoading(true);
    try {
      return await action();
    } catch (error) {
      return { success: false, message: error.message };
    } finally {
      setAuthLoading(false);
    }
  };

  // UC01: đăng nhập bằng email/mật khẩu (Firebase) hoặc tài khoản demo
  const login = (email, password) =>
    withLoading(async () => {
      const normalizedEmail = email.trim().toLowerCase();
      const demoRole = DEMO_ACCOUNTS[normalizedEmail];
      if (demoRole && password === DEMO_PASSWORD) return signInWithToken(`demo-token-${demoRole}`);
      if (!firebaseEnabled) {
        return {
          success: false,
          message: 'Email hoặc mật khẩu không đúng. Chưa cấu hình Firebase nên chỉ đăng nhập được tài khoản demo.'
        };
      }
      return signInWithToken(await signInWithPassword(normalizedEmail, password));
    });

  const quickLoginByRole = (role) => withLoading(() => signInWithToken(`demo-token-${role}`));

  return (
    <AuthContext.Provider value={{
      currentUser,
      roleLabel: currentUser ? ROLE_LABELS[currentUser.role] : '',
      authLoading,
      sessionMessage,
      login,
      quickLoginByRole,
      logout
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
