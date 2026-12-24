/**
 * @fileoverview Thẻ Thiết lập Xác thực 2 lớp (2FA qua Email) dành cho tài khoản cấp Trường (`SchoolUserTwoFactorCard`).
 *
 * Khắc phục triệt để [BUG-06]: Kết nối trực tiếp với API `POST /api/auth/me/2fa/toggle` ngay tại
 * `/profile?tab=security` để link khuyến nghị bật 2FA của Admin trường & Kế toán hoạt động trọn vẹn.
 */

import { useState } from 'react';
import api from '../../api/axiosConfig';
import Icon from '../Icon';

/**
 * Hiển thị trạng thái và biểu mẫu bật/tắt Xác thực 2 lớp (2FA) cho tài khoản nhân sự / quản trị trường.
 *
 * @param {{ currentUser: object, onUpdated?: (patch: object) => void }} props
 */
export default function SchoolUserTwoFactorCard({ currentUser, onUpdated }) {
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(
    Boolean(currentUser?.twoFactorEnabled || currentUser?.securitySettings?.twoFactorEnabled)
  );
  const [confirmPwd, setConfirmPwd] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState(null);

  const userEmail = String(currentUser?.profile?.email || currentUser?.email || '').trim();

  const handleToggle2fa = async (nextEnabled) => {
    if (submitting) return;
    if (!confirmPwd) {
      setNotice({
        type: 'error',
        text: 'Vui lòng nhập mật khẩu hiện tại của bạn để xác nhận thay đổi cài đặt bảo mật 2 lớp (2FA).'
      });
      return;
    }
    if (nextEnabled && !userEmail) {
      setNotice({
        type: 'error',
        text: 'Tài khoản chưa có Email cá nhân. Vui lòng cập nhật Email tại tab "Thông tin & CCCD" trước khi bật 2FA.'
      });
      return;
    }

    setSubmitting(true);
    setNotice(null);
    try {
      const res = await api.post('/auth/me/2fa/toggle', {
        currentPassword: confirmPwd,
        enabled: nextEnabled
      });
      setTwoFactorEnabled(nextEnabled);
      setConfirmPwd('');
      try {
        const stored = JSON.parse(localStorage.getItem('user') || '{}');
        const nextStored = {
          ...stored,
          twoFactorEnabled: nextEnabled,
          twoFactorRecommended: !nextEnabled && ['admin', 'accountant'].includes(stored.role)
        };
        localStorage.setItem('user', JSON.stringify(nextStored));
      } catch {
        // Bỏ qua nếu trình duyệt khóa localStorage
      }
      onUpdated?.({ twoFactorEnabled: nextEnabled });
      setNotice({
        type: 'success',
        text:
          res.data?.message ||
          (nextEnabled
            ? `Đã bật Xác thực 2 lớp (2FA) qua Email ${userEmail}.`
            : 'Đã tắt Xác thực 2 lớp (2FA).')
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể cập nhật cài đặt Xác thực 2 lớp (2FA).'
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="hn-form-section-card" style={{ marginTop: 18 }}>
      <div className="hn-section-head">
        <span className="hn-section-icon green">
          <Icon name="shieldCheck" size={20} />
        </span>
        <div>
          <h3>Xác thực 2 lớp (2FA qua Email cá nhân)</h3>
          <p>
            Tăng cường lớp bảo vệ đăng nhập cho tài khoản Quản trị trường, Kế toán và Nhân sự. Mã OTP 6 chữ số sẽ được gửi tới{' '}
            <strong>{userEmail || 'Email cá nhân của bạn'}</strong>.
          </p>
        </div>
      </div>

      <div className="hn-fields-stack">
        {notice && (
          <div className={notice.type === 'error' ? 'form-error' : 'timekeeping-notice success'} role="status">
            <span>{notice.text}</span>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '5px 12px',
              borderRadius: 999,
              fontSize: 12.5,
              fontWeight: 800,
              background: twoFactorEnabled ? '#DCFCE7' : '#FEF3C7',
              color: twoFactorEnabled ? '#14532D' : '#92400E',
              border: `1px solid ${twoFactorEnabled ? '#86EFAC' : '#FCD34D'}`
            }}
          >
            <Icon name={twoFactorEnabled ? 'checkCircle' : 'lock'} size={14} />
            {twoFactorEnabled ? 'Đang bật bảo vệ 2FA' : 'Chưa bật bảo vệ 2FA'}
          </span>
        </div>

        <div className="hn-field">
          <label className="hn-field-label" htmlFor="school-2fa-confirm-pwd">
            Nhập mật khẩu hiện tại để xác nhận {twoFactorEnabled ? 'tắt' : 'bật'} 2FA *
          </label>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <input
              id="school-2fa-confirm-pwd"
              name="school_2fa_confirm_pwd"
              type={showPwd ? 'text' : 'password'}
              autoComplete="current-password"
              value={confirmPwd}
              disabled={submitting}
              onChange={(e) => setConfirmPwd(e.target.value)}
              placeholder="Nhập mật khẩu đăng nhập hiện tại của bạn"
              style={{ width: '100%', paddingRight: 44 }}
            />
            <button
              type="button"
              onClick={() => setShowPwd((v) => !v)}
              aria-label={showPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              style={{
                position: 'absolute',
                right: 6,
                width: 36,
                height: 36,
                border: 'none',
                background: 'transparent',
                color: '#475569',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <Icon name={showPwd ? 'eyeOff' : 'eye'} size={17} />
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            className={twoFactorEnabled ? 'button button-secondary' : 'button button-primary'}
            disabled={submitting}
            onClick={() => void handleToggle2fa(!twoFactorEnabled)}
          >
            <Icon name="shieldCheck" size={16} />
            <span>
              {submitting
                ? 'Đang xử lý...'
                : twoFactorEnabled
                  ? 'Tắt Xác thực 2 lớp (2FA)'
                  : 'Kích hoạt Xác thực 2 lớp (2FA)'}
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}
