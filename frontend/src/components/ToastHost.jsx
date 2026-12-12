import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { registerToastListener } from '../utils/toast';

/** Số toast tối đa hiển thị cùng lúc — tránh che kín góc màn hình. */
const MAX_VISIBLE_TOASTS = 4;

const TONE_META = {
  success: { icon: 'checkCircle', title: 'Thành công' },
  error: { icon: 'alertCircle', title: 'Chưa thực hiện được' },
  warning: { icon: 'alertTriangle', title: 'Cần lưu ý' },
  info: { icon: 'info', title: 'Thông báo' }
};

/**
 * Một thẻ toast: tự ẩn sau `durationMs`, tạm dừng đếm giờ khi rê chuột / focus
 * để người dùng đọc hết nội dung dài.
 */
function ToastCard({ toast, onClose }) {
  const timerRef = useRef(null);
  const remainingRef = useRef(toast.durationMs);
  const startedAtRef = useRef(0);
  const meta = TONE_META[toast.type] || TONE_META.info;

  const startTimer = useCallback(() => {
    window.clearTimeout(timerRef.current);
    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => onClose(toast.id), Math.max(800, remainingRef.current));
  }, [onClose, toast.id]);

  const pauseTimer = useCallback(() => {
    window.clearTimeout(timerRef.current);
    remainingRef.current -= Date.now() - startedAtRef.current;
  }, []);

  useEffect(() => {
    startTimer();
    return () => window.clearTimeout(timerRef.current);
  }, [startTimer]);

  return (
    <div
      className={`kx-toast kx-toast-${toast.type}`}
      role={toast.type === 'error' || toast.type === 'warning' ? 'alert' : 'status'}
      onMouseEnter={pauseTimer}
      onMouseLeave={startTimer}
      onFocus={pauseTimer}
      onBlur={startTimer}
    >
      <span className="kx-toast-icon" aria-hidden="true">
        <Icon name={meta.icon} size={20} />
      </span>
      <div className="kx-toast-body">
        <strong>{toast.title || meta.title}</strong>
        <p>{toast.message}</p>
      </div>
      <button type="button" className="kx-toast-close" aria-label="Đóng thông báo" onClick={() => onClose(toast.id)}>
        <Icon name="x" size={16} />
      </button>
      <span className="kx-toast-progress" style={{ animationDuration: `${toast.durationMs}ms` }} aria-hidden="true" />
    </div>
  );
}

/**
 * Vùng hiển thị toast góc dưới bên phải — gắn DUY NHẤT 1 lần tại `App.jsx`.
 * Nhận thông báo từ `utils/toast.js` (gọi trực tiếp) và từ `FeedbackToastBridge` (tự động chuyển
 * banner lỗi/thành công trong trang & modal thành toast).
 */
export default function ToastHost() {
  const [toasts, setToasts] = useState([]);

  const closeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    registerToastListener((toast) => {
      // Toast mới nhất nằm dưới cùng (gần mắt người dùng nhất), bỏ bớt toast cũ khi quá giới hạn.
      // NOTE: Nếu đang hiện 1 toast cùng nội dung (VD bấm "Lưu" nhiều lần khi còn lỗi) thì thay thế để
      // làm mới thời gian hiển thị, KHÔNG chồng thêm thẻ trùng lặp.
      setToasts((prev) => [
        ...prev.filter((item) => !(item.type === toast.type && item.message === toast.message)),
        toast
      ].slice(-MAX_VISIBLE_TOASTS));
    });
    return () => registerToastListener(null);
  }, []);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="kx-toast-stack" aria-live="polite" aria-label="Thông báo hệ thống">
      {toasts.map((toast) => (
        <ToastCard key={toast.id} toast={toast} onClose={closeToast} />
      ))}
    </div>,
    document.body
  );
}

