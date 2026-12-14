import React, { useCallback, useState } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

// Thông báo kết quả thao tác (thành công / lỗi từ backend)
export default function Notice({ notice, onClose }) {
  if (!notice) return null;
  const success = notice.type === 'success';
  const Icon = success ? CheckCircle2 : AlertCircle;
  return (
    <div className={`alert ${success ? 'alert-success' : 'alert-danger'}`} role={success ? 'status' : 'alert'}>
      <Icon size={16} />
      <span style={{ flex: 1 }}>{notice.text}</span>
      {onClose && (
        <button type="button" className="btn-icon" onClick={onClose} aria-label="Đóng thông báo">
          <X size={14} />
        </button>
      )}
    </div>
  );
}

// run(action, successText): chạy thao tác, hiện thông báo; trả về kết quả hoặc null nếu lỗi
export function useNotice() {
  const [notice, setNotice] = useState(null);
  const run = useCallback(async (action, successText) => {
    try {
      const result = await action();
      setNotice(successText ? { type: 'success', text: successText } : null);
      return result ?? true;
    } catch (error) {
      setNotice({ type: 'error', text: error.message });
      return null;
    }
  }, []);
  return { notice, setNotice, clear: () => setNotice(null), run };
}
