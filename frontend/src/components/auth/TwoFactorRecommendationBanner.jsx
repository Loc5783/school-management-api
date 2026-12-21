import { useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../Icon';

const DISMISS_KEY = 'kindexa_2fa_recommend_dismissed';

/**
 * Thanh khuyến nghị bật Xác thực 2 lớp (2FA) dành cho Admin trường (`admin`) và Kế toán (`accountant`) — [P0-6].
 */
export default function TwoFactorRecommendationBanner({ user }) {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

  const isRecommendedRole = user?.role === 'admin' || user?.role === 'accountant';
  if (!isRecommendedRole || user?.twoFactorEnabled || dismissed) return null;

  const roleLabel = user?.role === 'admin' ? 'Quản trị trường' : 'Kế toán';

  return (
    <div
      role="status"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        flexWrap: 'wrap',
        padding: '8px 18px',
        background: '#FFFBEB',
        borderBottom: '1px solid #FDE68A',
        color: '#92400E',
        fontSize: 13
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Icon name="shield" size={16} />
        <span>
          <strong>Khuyến nghị bảo mật ({roleLabel}):</strong> Hãy bật <strong>Xác thực 2 lớp (2FA qua Email)</strong> để bảo vệ tài khoản vận hành và dữ liệu tài chính nhà trường.
        </span>
      </div>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
        <Link
          to="/profile"
          style={{
            fontWeight: 800,
            color: '#15803D',
            textDecoration: 'underline',
            whiteSpace: 'nowrap'
          }}
        >
          Thiết lập tại Hồ sơ →
        </Link>
        <button
          type="button"
          aria-label="Tạm ẩn nhắc nhở 2FA trong phiên này"
          onClick={() => {
            try {
              sessionStorage.setItem(DISMISS_KEY, '1');
            } catch {
              // Bỏ qua nếu trình duyệt chặn sessionStorage
            }
            setDismissed(true);
          }}
          style={{
            border: 'none',
            background: 'transparent',
            color: '#92400E',
            cursor: 'pointer',
            fontWeight: 800,
            fontSize: 15,
            padding: '0 4px'
          }}
        >
          ×
        </button>
      </div>
    </div>
  );
}
