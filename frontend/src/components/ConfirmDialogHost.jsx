import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { registerConfirmDialogListener } from '../utils/confirmDialog';
import {
  captureCurrentActionTrigger,
  refreshActionTriggerAfterConfirm
} from '../utils/actionProgressGuard';

const TONE_STYLES = {
  danger: {
    headerBg: '#FEF2F2',
    headerBorder: '#FECACA',
    iconColor: '#DC2626',
    titleColor: '#991B1B',
    confirmClass: 'button button-danger'
  },
  warning: {
    headerBg: '#FFFBEB',
    headerBorder: '#FDE68A',
    iconColor: '#D97706',
    titleColor: '#92400E',
    confirmClass: 'button button-primary'
  },
  info: {
    headerBg: '#F0FDF4',
    headerBorder: '#BBF7D0',
    iconColor: '#15803D',
    titleColor: '#14532D',
    confirmClass: 'button button-primary'
  }
};

/**
 * Cổng hiển thị hộp thoại xác nhận / thông báo dùng chung toàn ứng dụng Kindexa.
 * Gắn duy nhất 1 lần tại gốc `App.jsx` để thay thế hoàn toàn `window.confirm` và `window.alert`.
 */
export default function ConfirmDialogHost() {
  const [queue, setQueue] = useState([]);
  const confirmBtnRef = useRef(null);

  const current = queue[0] || null;

  useEffect(() => {
    registerConfirmDialogListener((request) => {
      // Lưu lại nút hành động gốc tại đúng thời điểm gọi `confirmAction` trước khi tiêu điểm chuyển vào hộp thoại
      const triggerSnapshot = captureCurrentActionTrigger();
      setQueue((prev) => [...prev, { ...request, triggerSnapshot }]);
    });
    return () => registerConfirmDialogListener(null);
  }, []);

  useEffect(() => {
    if (!current) return undefined;
    window.requestAnimationFrame(() => {
      confirmBtnRef.current?.focus();
    });
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        current.resolve(false);
        setQueue((prev) => prev.slice(1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [current]);

  if (!current) return null;

  const tone = TONE_STYLES[current.tone] || TONE_STYLES.warning;
  const closeWith = (result) => {
    if (result) {
      refreshActionTriggerAfterConfirm(current.triggerSnapshot);
    }
    current.resolve(result);
    setQueue((prev) => prev.slice(1));
  };

  return createPortal(
    <div
      className="account-modal-backdrop"
      role="presentation"
      style={{ zIndex: 9999 }}
    >
      <div
        className="account-modal-card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="kindexa-confirm-title"
        style={{ width: 'min(520px, 94vw)', padding: 0, overflow: 'hidden' }}
      >
        <div
          style={{
            padding: '18px 22px',
            borderBottom: `1.5px solid ${tone.headerBorder}`,
            background: tone.headerBg,
            display: 'flex',
            alignItems: 'center',
            gap: 11
          }}
        >
          <span style={{ color: tone.iconColor, display: 'inline-flex', flexShrink: 0 }}>
            <Icon name={current.tone === 'info' ? 'check' : 'alertCircle'} size={22} />
          </span>
          <h3
            id="kindexa-confirm-title"
            style={{ margin: 0, fontSize: 17, fontWeight: 800, color: tone.titleColor, lineHeight: 1.35 }}
          >
            {current.title}
          </h3>
        </div>

        <div
          style={{
            padding: '20px 22px',
            fontSize: 15,
            lineHeight: 1.6,
            color: '#0F172A',
            whiteSpace: 'pre-line',
            fontWeight: 500
          }}
        >
          {current.message}
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
            padding: '14px 22px',
            borderTop: '1px solid #E2E8F0',
            background: '#FAF7F0'
          }}
        >
          {current.mode !== 'alert' && (
            <button
              type="button"
              data-no-progress="true"
              className="button button-secondary"
              style={{ minHeight: 42, padding: '0 18px', fontSize: 14.5 }}
              onClick={() => closeWith(false)}
            >
              {current.cancelText || 'Hủy bỏ'}
            </button>
          )}
          <button
            ref={confirmBtnRef}
            type="button"
            data-no-progress="true"
            className={tone.confirmClass}
            style={{ minHeight: 42, padding: '0 20px', fontSize: 14.5 }}
            onClick={() => closeWith(true)}
          >
            {current.confirmText || 'Xác nhận'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

