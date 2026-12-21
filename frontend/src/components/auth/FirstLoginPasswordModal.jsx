import { useState } from 'react';
import { createPortal } from 'react-dom';
import api from '../../api/axiosConfig';
import Icon from '../Icon';
import { MIN_PASSWORD_LENGTH, validatePasswordPolicy } from '../../utils/passwordPolicy';

/**
 * Hộp thoại Bắt buộc Đổi Mật khẩu Tạm thời ở Lần Đăng nhập Đầu tiên (`mustChangePassword === true`) — [P0-6].
 */
export default function FirstLoginPasswordModal({ user, onCompleted, onLogout }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!user?.mustChangePassword) return null;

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

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="first-login-pwd-title"
      style={{ zIndex: 9999 }}
    >
      <div className="modal-card" style={{ maxWidth: 500, width: '94vw' }}>
        <div style={{ marginBottom: 14 }}>
          <p className="card-kicker" style={{ color: '#B45309', marginBottom: 4 }}>
            BẢO MẬT TÀI KHOẢN LẦN ĐĂNG NHẬP ĐẦU TIÊN
          </p>
          <h3 id="first-login-pwd-title" style={{ margin: 0, fontSize: 20, color: '#1E293B' }}>
            Thiết lập mật khẩu cá nhân của riêng bạn
          </h3>
          <p style={{ margin: '6px 0 0', fontSize: 13.5, color: '#475569', lineHeight: 1.5 }}>
            Xin chào <strong>{user.profile?.fullName || user.username}</strong>. Tài khoản của bạn đang dùng mật khẩu tạm thời trên Phiếu bàn giao. Vui lòng đổi sang mật khẩu riêng (tối thiểu{' '}
            <strong>{MIN_PASSWORD_LENGTH} ký tự</strong>) để bảo vệ dữ liệu nhà trường và xóa mật khẩu tạm khỏi hệ thống.
          </p>
        </div>

        {errorMsg && <div className="form-error" style={{ marginBottom: 12 }}>{errorMsg}</div>}

        <form onSubmit={handleSubmit}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>
            Mật khẩu tạm hiện tại *
            <input
              type={showPwd ? 'text' : 'password'}
              required
              autoFocus
              disabled={submitting}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Nhập mật khẩu tạm vừa đăng nhập"
              style={{ padding: '9px 12px', borderRadius: 9, border: '1px solid #DFD3B6' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>
            Mật khẩu cá nhân mới (tối thiểu {MIN_PASSWORD_LENGTH} ký tự) *
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                type={showPwd ? 'text' : 'password'}
                required
                minLength={MIN_PASSWORD_LENGTH}
                disabled={submitting}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={`Từ ${MIN_PASSWORD_LENGTH} ký tự, không trùng tên tài khoản`}
                style={{ width: '100%', padding: '9px 38px 9px 12px', borderRadius: 9, border: '1px solid #DFD3B6' }}
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                aria-label={showPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                style={{ position: 'absolute', right: 8, border: 'none', background: 'transparent', cursor: 'pointer', color: '#475569' }}
              >
                <Icon name={showPwd ? 'eyeOff' : 'eye'} size={17} />
              </button>
            </div>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13.5, fontWeight: 700, marginBottom: 16 }}>
            Nhập lại mật khẩu mới *
            <input
              type={showPwd ? 'text' : 'password'}
              required
              minLength={MIN_PASSWORD_LENGTH}
              disabled={submitting}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Nhập lại khớp mật khẩu cá nhân mới"
              style={{ padding: '9px 12px', borderRadius: 9, border: '1px solid #DFD3B6' }}
            />
          </label>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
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
