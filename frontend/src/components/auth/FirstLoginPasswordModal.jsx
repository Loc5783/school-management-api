import { useState } from 'react';
import { createPortal } from 'react-dom';
import api from '../../api/axiosConfig';
import Icon from '../Icon';
import { MIN_PASSWORD_LENGTH, validatePasswordPolicy } from '../../utils/passwordPolicy';

/**
 * Hộp thoại Bắt buộc Đổi Mật khẩu Tạm thời ở Lần Đăng nhập Đầu tiên (`mustChangePassword === true`) — [P0-6, UI-14, UI-17].
 */
export default function FirstLoginPasswordModal({ user, onCompleted, onLogout }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [visibleFields, setVisibleFields] = useState({ current: false, next: false, confirm: false });
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!user?.mustChangePassword) return null;

  const toggleField = (key) => setVisibleFields((prev) => ({ ...prev, [key]: !prev[key] }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    if (!currentPassword) {
      setErrorMsg('Vui lòng nhập mật khẩu tạm trên Phiếu bàn giao vừa dùng để đăng nhập.');
      return;
    }
    const check = validatePasswordPolicy(newPassword, {
      username: user.username || '',
      email: user.profile?.email || ''
    });
    if (!check.isValid) {
      setErrorMsg(check.message);
      return;
    }
    if (newPassword === currentPassword) {
      setErrorMsg('Mật khẩu cá nhân mới phải khác với mật khẩu tạm ban đầu.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Mật khẩu xác nhận nhập lại chưa khớp.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await api.post('/auth/me/password', {
        currentPassword,
        newPassword
      });
      if (res.data?.token) {
        localStorage.setItem('token', res.data.token);
      }
      const nextUser = { ...user, mustChangePassword: false };
      localStorage.setItem('user', JSON.stringify(nextUser));
      onCompleted?.(nextUser);
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Không thể cập nhật mật khẩu mới. Vui lòng kiểm tra lại.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputStyle = {
    width: '100%',
    boxSizing: 'border-box',
    padding: '10px 44px 10px 13px',
    borderRadius: 10,
    border: '1.5px solid #DFD3B6',
    background: '#FFFDF9',
    fontSize: 14
  };

  const eyeBtnStyle = {
    position: 'absolute',
    right: 4,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 40,
    height: 40,
    border: 'none',
    background: 'transparent',
    cursor: 'pointer',
    color: '#475569'
  };

  return createPortal(
    <div
      className="account-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="first-login-pwd-title"
      style={{ zIndex: 9999 }}
    >
      <div
        className="account-modal-card"
        style={{ maxWidth: 520, width: 'min(520px, 94vw)', padding: '24px 26px', boxSizing: 'border-box' }}
      >
        <div style={{ marginBottom: 16 }}>
          <p className="card-kicker" style={{ color: '#1F7337', marginBottom: 6 }}>
            BẢO MẬT TÀI KHOẢN LẦN ĐĂNG NHẬP ĐẦU TIÊN
          </p>
          <h3 id="first-login-pwd-title" style={{ margin: 0, fontSize: 21, color: '#1E293B', lineHeight: 1.3 }}>
            Thiết lập mật khẩu cá nhân của riêng bạn
          </h3>
          <p style={{ margin: '8px 0 0', fontSize: 13.5, color: '#475569', lineHeight: 1.55 }}>
            Xin chào <strong>{user.profile?.fullName || user.username}</strong>. Tài khoản của bạn đang dùng mật khẩu tạm thời trên Phiếu bàn giao. Vui lòng đổi sang mật khẩu riêng (tối thiểu{' '}
            <strong>{MIN_PASSWORD_LENGTH} ký tự</strong>) để bảo vệ dữ liệu nhà trường và xóa mật khẩu tạm khỏi hệ thống.
          </p>
        </div>

        {errorMsg && <div className="form-error" style={{ marginBottom: 12 }}>{errorMsg}</div>}

        <form onSubmit={handleSubmit}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
            <label htmlFor="flp-current-pwd" style={{ fontSize: 13.5, fontWeight: 700, color: '#1E293B' }}>
              Mật khẩu tạm hiện tại *
            </label>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                id="flp-current-pwd"
                name="current_temp_password"
                type={visibleFields.current ? 'text' : 'password'}
                required
                autoFocus
                disabled={submitting}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Nhập mật khẩu tạm vừa đăng nhập"
                style={inputStyle}
              />
              <button
                type="button"
                onClick={() => toggleField('current')}
                aria-label={visibleFields.current ? 'Ẩn mật khẩu tạm' : 'Hiện mật khẩu tạm'}
                style={eyeBtnStyle}
              >
                <Icon name={visibleFields.current ? 'eyeOff' : 'eye'} size={17} />
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
            <label htmlFor="flp-new-pwd" style={{ fontSize: 13.5, fontWeight: 700, color: '#1E293B' }}>
              Mật khẩu cá nhân mới (tối thiểu {MIN_PASSWORD_LENGTH} ký tự) *
            </label>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                id="flp-new-pwd"
                name="new_personal_password"
                type={visibleFields.next ? 'text' : 'password'}
                required
                minLength={MIN_PASSWORD_LENGTH}
                disabled={submitting}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={`Từ ${MIN_PASSWORD_LENGTH} ký tự, không trùng tên tài khoản`}
                style={inputStyle}
              />
              <button
                type="button"
                onClick={() => toggleField('next')}
                aria-label={visibleFields.next ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
                style={eyeBtnStyle}
              >
                <Icon name={visibleFields.next ? 'eyeOff' : 'eye'} size={17} />
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 4 }}>
            <label htmlFor="flp-confirm-pwd" style={{ fontSize: 13.5, fontWeight: 700, color: '#1E293B' }}>
              Nhập lại mật khẩu mới *
            </label>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                id="flp-confirm-pwd"
                name="confirm_personal_password"
                type={visibleFields.confirm ? 'text' : 'password'}
                required
                minLength={MIN_PASSWORD_LENGTH}
                disabled={submitting}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Nhập lại khớp mật khẩu cá nhân mới"
                style={inputStyle}
              />
              <button
                type="button"
                onClick={() => toggleField('confirm')}
                aria-label={visibleFields.confirm ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}
                style={eyeBtnStyle}
              >
                <Icon name={visibleFields.confirm ? 'eyeOff' : 'eye'} size={17} />
              </button>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10,
              marginTop: 18,
              paddingTop: 16,
              borderTop: '1px solid #EDE5D0'
            }}
          >
            <button type="button" className="button button-secondary" disabled={submitting} onClick={onLogout}>
              Đăng xuất
            </button>
            <button type="submit" className="button button-primary" disabled={submitting}>
              {submitting ? 'Đang lưu mật khẩu...' : 'Lưu mật khẩu & Tiếp tục'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
