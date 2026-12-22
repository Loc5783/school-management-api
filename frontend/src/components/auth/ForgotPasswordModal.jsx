import { useState } from 'react';
import { createPortal } from 'react-dom';
import api from '../../api/axiosConfig';
import Icon from '../Icon';
import { MIN_PASSWORD_LENGTH, validatePasswordPolicy } from '../../utils/passwordPolicy';

/**
 * Hộp thoại "Quên mật khẩu" 2 bước không làm lộ tài khoản có tồn tại hay không — [P0-6].
 */
export default function ForgotPasswordModal({ isOpen, initialIdentifier = '', onClose }) {
  const [step, setStep] = useState(1);
  const [identifier, setIdentifier] = useState(initialIdentifier || '');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [infoMsg, setInfoMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [doneMsg, setDoneMsg] = useState('');

  if (!isOpen) return null;

  const handleRequestCode = async (e) => {
    e.preventDefault();
    if (submitting) return;
    const cleanId = identifier.trim();
    if (cleanId.length < 3) {
      setErrorMsg('Vui lòng nhập Tên tài khoản hoặc địa chỉ Email đăng ký.');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await api.post('/auth/forgot-password', { identifier: cleanId });
      setInfoMsg(
        res.data?.message ||
          'Nếu thông tin khớp với tài khoản đã đăng ký Email trên hệ thống, mã khôi phục gồm 6 chữ số (hiệu lực 15 phút) đã được gửi.'
      );
      setStep(2);
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Không thể gửi yêu cầu lúc này. Vui lòng thử lại sau.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReset = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (!/^\d{6}$/.test(resetCode.trim())) {
      setErrorMsg('Vui lòng nhập đúng Mã khôi phục gồm 6 chữ số đã gửi qua Email.');
      return;
    }
    const policy = validatePasswordPolicy(newPassword, { username: identifier.trim(), email: identifier.trim() });
    if (!policy.isValid) {
      setErrorMsg(policy.message);
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Mật khẩu xác nhận nhập lại chưa khớp.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await api.post('/auth/reset-password', {
        identifier: identifier.trim(),
        resetCode: resetCode.trim(),
        newPassword
      });
      setDoneMsg(res.data?.message || 'Đặt lại mật khẩu thành công. Bạn có thể đăng nhập ngay bằng mật khẩu mới.');
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Mã khôi phục không hợp lệ hoặc đã hết hạn.');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="account-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="forgot-pwd-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose?.();
      }}
    >
      <div
        className="account-modal-card"
        style={{ maxWidth: 500, width: 'min(500px, 94vw)', padding: '24px 28px', boxSizing: 'border-box' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
          <div>
            <p className="card-kicker" style={{ marginBottom: 4 }}>KHÔI PHỤC TÀI KHOẢN AN TOÀN</p>
            <h3 id="forgot-pwd-title" style={{ margin: 0, fontSize: 20, color: '#1E293B' }}>
              Quên mật khẩu đăng nhập
            </h3>
          </div>
          <button
            type="button"
            aria-label="Đóng hộp thoại"
            disabled={submitting}
            onClick={onClose}
            style={{
              width: 34,
              height: 34,
              borderRadius: 9,
              border: '1px solid #DFD3B6',
              background: '#FFFDF9',
              cursor: 'pointer',
              fontSize: 18,
              fontWeight: 700
            }}
          >
            ×
          </button>
        </div>

        {doneMsg ? (
          <div>
            <div className="timekeeping-notice success" style={{ marginBottom: 14 }}>
              {doneMsg}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="button button-primary" onClick={onClose}>
                Quay lại Đăng nhập
              </button>
            </div>
          </div>
        ) : step === 1 ? (
          <form onSubmit={handleRequestCode}>
            <p style={{ margin: '0 0 12px', fontSize: 13.5, color: '#475569', lineHeight: 1.5 }}>
              Nhập <strong>Tên tài khoản</strong> hoặc <strong>Email cá nhân</strong> đã đăng ký. Hệ thống sẽ gửi mã xác nhận gồm 6 chữ số (hiệu lực 15 phút) nếu tài khoản có gắn Email.
            </p>
            {errorMsg && <div className="form-error" style={{ marginBottom: 12 }}>{errorMsg}</div>}
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13.5, fontWeight: 700, marginBottom: 16 }}>
              Tên tài khoản hoặc Email *
              <input
                type="text"
                required
                autoFocus
                disabled={submitting}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="VD: gv.lananh hoặc lananh@truong.edu.vn"
                style={{ padding: '10px 12px', borderRadius: 9, border: '1px solid #DFD3B6' }}
              />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="button button-secondary" disabled={submitting} onClick={onClose}>
                Hủy
              </button>
              <button type="submit" className="button button-primary" disabled={submitting}>
                {submitting ? 'Đang xử lý...' : 'Gửi mã khôi phục'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleConfirmReset}>
            {infoMsg && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 9,
                  background: '#EFFBD9',
                  border: '1px solid #86EFAC',
                  color: '#14532D',
                  fontSize: 13,
                  lineHeight: 1.45,
                  marginBottom: 12
                }}
              >
                {infoMsg}
              </div>
            )}
            {errorMsg && <div className="form-error" style={{ marginBottom: 12 }}>{errorMsg}</div>}

            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>
              Mã khôi phục 6 chữ số (từ Email) *
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                disabled={submitting}
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Nhập 6 chữ số"
                style={{ padding: '9px 12px', borderRadius: 9, border: '1px solid #DFD3B6', letterSpacing: '0.18em', fontWeight: 800 }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>
              Mật khẩu mới (tối thiểu {MIN_PASSWORD_LENGTH} ký tự, không trùng tên TK) *
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <input
                  type={showPwd ? 'text' : 'password'}
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  disabled={submitting}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={`Tối thiểu ${MIN_PASSWORD_LENGTH} ký tự an toàn`}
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
                placeholder="Nhập lại khớp mật khẩu mới"
                style={{ padding: '9px 12px', borderRadius: 9, border: '1px solid #DFD3B6' }}
              />
            </label>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                className="button button-secondary"
                disabled={submitting}
                onClick={() => {
                  setStep(1);
                  setErrorMsg('');
                }}
              >
                ← Nhập lại tài khoản
              </button>
              <button type="submit" className="button button-primary" disabled={submitting}>
                {submitting ? 'Đang lưu...' : 'Đặt lại mật khẩu'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
}
