import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/axiosConfig';
import { getPublicSystemMeta, sendSuperAdminLoginMfaEmail } from '../api/multiSchool';
import Icon from '../components/Icon';
import LegalComplianceModal from '../components/LegalComplianceModal';
import { HOA_NANG_ASSETS } from '../constants/kindexaDesignTokens';
import { getHomePathForUser } from '../utils/roleWorkspaceConfig';
import '../styles/loginResponsive.css';

export default function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [schoolCode, setSchoolCode] = useState('');
  const [showSchoolCodeField, setShowSchoolCodeField] = useState(false);
  const [hpWebsite, setHpWebsite] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(() => {
    try {
      return typeof sessionStorage !== 'undefined'
        ? sessionStorage.getItem('kindexa_auth_kick_reason') || ''
        : '';
    } catch {
      return '';
    }
  });
  const [loading, setLoading] = useState(false);
  const [mfaChallengeToken, setMfaChallengeToken] = useState('');
  const [mfaMethod, setMfaMethod] = useState('totp');
  const [mfaAvailableMethods, setMfaAvailableMethods] = useState([]);
  const [mfaMaskedEmail, setMfaMaskedEmail] = useState('');
  const [mfaInfoMessage, setMfaInfoMessage] = useState('');
  const [mfaResendCooldown, setMfaResendCooldown] = useState(0);
  const [mfaSendingEmail, setMfaSendingEmail] = useState(false);
  const [mfaOtpCode, setMfaOtpCode] = useState('');
  const [showLegalModal, setShowLegalModal] = useState(false);
  const [publicMeta, setPublicMeta] = useState({
    systemName: 'Kindexa',
    supportEmail: 'support@kindexa.edu.vn'
  });
  const schoolCodeInputRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    try {
      sessionStorage.removeItem('kindexa_auth_kick_reason');
    } catch {
      // Bỏ qua nếu trình duyệt chặn sessionStorage
    }

    let cancelled = false;
    getPublicSystemMeta()
      .then((res) => {
        const branding = res.data?.data?.branding || {};
        if (!cancelled) {
          setPublicMeta((prev) => ({
            systemName: branding.systemName || prev.systemName,
            supportEmail: branding.supportEmail || prev.supportEmail
          }));
        }
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (mfaResendCooldown <= 0) return undefined;
    const timer = window.setInterval(() => {
      setMfaResendCooldown((sec) => (sec > 1 ? sec - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [mfaResendCooldown]);

  const handleSendMfaEmailCode = async () => {
    if (!mfaChallengeToken || mfaSendingEmail || mfaResendCooldown > 0) return;
    setMfaSendingEmail(true);
    setError('');
    try {
      const res = await sendSuperAdminLoginMfaEmail(mfaChallengeToken);
      setMfaMethod('email');
      if (res.data?.maskedEmail) setMfaMaskedEmail(res.data.maskedEmail);
      setMfaInfoMessage(res.data?.message || 'Đã gửi mã xác thực 6 chữ số mới tới hộp thư Gmail của bạn.');
      setMfaResendCooldown(30);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể gửi mã xác thực về Gmail.');
    } finally {
      setMfaSendingEmail(false);
    }
  };

  const trimmedSchoolCode = schoolCode.trim().toUpperCase();

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError('');

    try {
      const payload = {
        username: username.trim(),
        password,
        ...(hpWebsite ? { _hp_website: hpWebsite } : {})
      };
      if (trimmedSchoolCode) {
        payload.schoolCode = trimmedSchoolCode;
      }

      const res = mfaChallengeToken
        ? await api.post(
          '/auth/verify-mfa',
          { totpCode: mfaOtpCode.trim(), method: mfaMethod },
          { headers: { Authorization: `Bearer ${mfaChallengeToken}` } }
        )
        : await api.post('/auth/login', payload);

      if (res.data?.mfaRequired && res.data?.challengeToken) {
        const nextMethod = res.data.mfaMethod || 'totp';
        setMfaChallengeToken(res.data.challengeToken);
        setMfaMethod(nextMethod);
        setMfaAvailableMethods(Array.isArray(res.data.availableMethods) ? res.data.availableMethods : [nextMethod]);
        setMfaMaskedEmail(res.data.maskedEmail || '');
        setMfaInfoMessage(res.data.message || '');
        setMfaResendCooldown(nextMethod === 'email' ? 30 : 0);
        setMfaOtpCode('');
        setError('');
        return;
      }

      if (!res.data?.token) {
        setError('Không nhận được phiên đăng nhập từ máy chủ.');
        return;
      }

      // Tự động điều hướng theo đúng vai trò (Role) của tài khoản vừa đăng nhập
      if (res.data.isSuperAdmin || res.data.user?.role === 'superadmin') {
        localStorage.setItem('superadmin_token', res.data.token);
        localStorage.setItem('superadmin_user', JSON.stringify(res.data.user));
        localStorage.setItem('token', res.data.token);
        localStorage.setItem('user', JSON.stringify(res.data.user));
        localStorage.removeItem('tenant');
        localStorage.removeItem('last_school_code');
        navigate('/multi-school');
        return;
      }

      localStorage.removeItem('superadmin_token');
      localStorage.removeItem('superadmin_user');
      localStorage.setItem('token', res.data.token);
      localStorage.setItem('user', JSON.stringify(res.data.user));

      const resolvedSchoolCode = res.data.tenant?.code || trimmedSchoolCode;
      if (resolvedSchoolCode) {
        localStorage.setItem('last_school_code', resolvedSchoolCode);
      }
      if (res.data.tenant) {
        localStorage.setItem('tenant', JSON.stringify(res.data.tenant));
      } else {
        localStorage.removeItem('tenant');
      }
      window.dispatchEvent(new Event('user-updated'));
      window.dispatchEvent(new Event('tenant-updated'));

      navigate(getHomePathForUser(res.data.user, res.data.tenant || null));
    } catch (err) {
      if (!err.response) {
        setError('Không thể kết nối tới máy chủ. Vui lòng kiểm tra đường truyền mạng và thử lại.');
        return;
      }
      const errCode = err.response?.data?.code;
      if (
        mfaChallengeToken &&
        err.response?.status === 401 &&
        errCode &&
        errCode !== 'INVALID_OTP' &&
        errCode !== 'INVALID_TOTP_CODE'
      ) {
        setMfaChallengeToken('');
        setMfaOtpCode('');
        setError(err.response?.data?.message || 'Phiên xác thực 2 lớp đã hết hạn. Vui lòng đăng nhập lại.');
        return;
      }
      if (errCode === 'SCHOOL_CODE_REQUIRED') {
        setShowSchoolCodeField(true);
        setError(err.response?.data?.message || 'Tài khoản trùng ở nhiều trường, vui lòng nhập thêm Mã trường học.');
        setTimeout(() => schoolCodeInputRef.current?.focus(), 60);
      } else if (errCode === 'ACCOUNT_LOCKED') {
        setError('Tài khoản đã bị tạm khóa hoặc ngưng hoạt động. Vui lòng liên hệ quản trị nhà trường.');
      } else if (errCode === 'TENANT_SUSPENDED') {
        setError('Trường học đang tạm ngừng hoạt động. Vui lòng liên hệ quản trị hệ thống.');
      } else {
        setError(err.response?.data?.message || 'Đăng nhập thất bại. Vui lòng kiểm tra lại thông tin tài khoản.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="login-page login-page-refresh hn-login-meadow">
      <section className="login-presentation" aria-label="Giới thiệu hệ thống Kindexa – Quản lý Mầm non">
        <div className="hn-login-top-lockup">
          <img
            src={HOA_NANG_ASSETS.logos.appIconRounded}
            alt="Biểu tượng Kindexa"
            width={42}
            height={42}
          />
          <div>
            <strong>Kindexa</strong>
            <small>Mầm Non · Phát triển &amp; Nuôi dưỡng</small>
          </div>
        </div>

        <div className="hn-login-hero-stage">
          <div className="presentation-copy">
            <span className="login-story-label">ĐỒNG BỘ WEB &amp; MOBILE APP KINDEXA</span>
            <h1>
              Mọi việc của trường,<br />
              <em>ấm áp trong một nơi.</em>
            </h1>
            <p>
              Nền tảng SaaS vận hành độc lập cho từng trường mầm non, mở rộng linh hoạt hàng nghìn trường trên toàn quốc và kết nối tức thời Nhà trường – Giáo viên – Phụ huynh.
            </p>
          </div>

          <div className="hn-login-mascot-figure" aria-hidden="true">
            <img
              src={HOA_NANG_ASSETS.illustrations3D.fullBody}
              alt=""
              width={196}
              height={196}
              loading="eager"
              decoding="async"
            />
          </div>
        </div>

        <div className="login-platform-preview" aria-hidden="true">
          <div className="preview-heading">
            <span>Hôm nay trên Kindexa</span>
            <span className="preview-live-badge"><i />Đồng bộ thời gian thực</span>
          </div>
          <div className="preview-main-row">
            <b>Chăm sóc trẻ chu đáo &amp; minh bạch</b>
            <p>Điểm danh QR/Khuôn mặt, thực đơn lưu mẫu 24h, sổ chăm sóc bé và học phí đồng bộ xuyên suốt</p>
          </div>
          <div className="preview-metrics-grid">
            <div className="preview-metric-card">
              <span className="metric-icon green"><Icon name="attendance" size={17} /></span>
              <div>
                <strong>Tức thời</strong>
                <small>Điểm danh &amp; Đón trẻ</small>
              </div>
            </div>
            <div className="preview-metric-card">
              <span className="metric-icon blue"><Icon name="classes" size={17} /></span>
              <div>
                <strong>Đa cơ sở</strong>
                <small>Cách ly dữ liệu riêng</small>
              </div>
            </div>
            <div className="preview-metric-card">
              <span className="metric-icon amber"><Icon name="utensils" size={17} /></span>
              <div>
                <strong>Chuẩn 24h</strong>
                <small>Bếp ăn &amp; Y tế</small>
              </div>
            </div>
          </div>
        </div>

        <div className="login-highlights">
          <span><b><Icon name="attendance" size={18} /></b>Điểm danh &amp; trả trẻ an toàn</span>
          <span><b><Icon name="shield" size={18} /></b>Cách ly dữ liệu từng trường</span>
          <span><b><Icon name="users" size={18} /></b>Đồng bộ App Phụ huynh &amp; Web</span>
        </div>
      </section>

      <section className="login-form-section">
        {/* Header thương hiệu tinh gọn dành riêng cho Mobile & Tablet dọc (< 960px) */}
        <div className="kx-login-mobile-hero">
          <div className="kx-login-mobile-brand-bar">
            <img
              src={HOA_NANG_ASSETS.logos.appIconRounded}
              alt="Biểu tượng Kindexa"
              width={36}
              height={36}
            />
            <div className="kx-login-mobile-brand-text">
              <strong>Kindexa</strong>
              <small>Mầm Non · Phát triển &amp; Nuôi dưỡng</small>
            </div>
          </div>
          <p className="kx-login-mobile-tagline">
            Mọi việc của trường, <em>ấm áp trong một nơi.</em>
          </p>
        </div>

        <div className="login-form-wrap">
          <div className="mobile-brand login-brand" style={{ marginBottom: 18 }}>
            <img
              src={HOA_NANG_ASSETS.logos.appIconRounded}
              alt="Kindexa"
              width={40}
              height={40}
              style={{ borderRadius: 12 }}
            />
            <span>
              <strong style={{ color: '#1B6B32' }}>Kindexa</strong>
              <small style={{ color: '#52616E', textTransform: 'none' }}>Mầm Non · Nuôi dưỡng</small>
            </span>
          </div>

          <div className="hn-login-welcome-sprout" aria-hidden="true">
            <img
              src={HOA_NANG_ASSETS.illustrations3D.appIconTransparent}
              alt=""
              width={56}
              height={56}
            />
          </div>
          <p className="eyebrow">CHÀO MỪNG TRỞ LẠI</p>
          <h2>Đăng nhập Kindexa</h2>
          <p className="login-intro">
            Nhập <strong>tên tài khoản</strong> hoặc <strong>Email</strong> kèm mật khẩu — hệ thống tự động nhận diện vai trò và mở đúng không gian làm việc của trường bạn.
          </p>

          <form onSubmit={handleSubmit} noValidate>
            {/* Trường Honeypot ẩn chống Bot tự động điền form đăng nhập */}
            <div aria-hidden="true" style={{ position: 'absolute', left: '-9999px', width: '1px', height: '1px', overflow: 'hidden' }}>
              <label>
                Website
                <input
                  type="text"
                  name="_hp_website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={hpWebsite}
                  onChange={(e) => setHpWebsite(e.target.value)}
                />
              </label>
            </div>

            <label className="login-field">
              <span>Tên tài khoản hoặc Email</span>
              <span className="login-input-wrap">
                <Icon name="users" size={18} />
                <input
                  type="text"
                  autoComplete="username"
                  disabled={loading || Boolean(mfaChallengeToken)}
                  value={username}
                  onChange={(event) => {
                    setUsername(event.target.value);
                    if (error) setError('');
                  }}
                  placeholder="Nhập tên tài khoản, Email (hoặc SĐT phụ huynh)"
                  required
                />
              </span>
            </label>

            <label className="login-field">
              <span>Mật khẩu</span>
              <span className="login-input-wrap">
                <Icon name="shield" size={18} />
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  disabled={loading || Boolean(mfaChallengeToken)}
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    if (error) setError('');
                  }}
                  placeholder="Nhập mật khẩu"
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPassword ? 'Ẩn' : 'Hiện'}
                </button>
              </span>
            </label>

            {showSchoolCodeField && (
              <label className="login-field">
                <span>Mã trường học (tùy chọn)</span>
                <span className="login-input-wrap">
                  <Icon name="classes" size={18} />
                  <input
                    ref={schoolCodeInputRef}
                    type="text"
                    autoComplete="organization"
                    value={schoolCode}
                    onChange={(event) => {
                      setSchoolCode(event.target.value.toUpperCase());
                      if (error) setError('');
                    }}
                    placeholder="VD: HOANANG-A (để trống nếu là SuperAdmin)"
                    spellCheck="false"
                  />
                  {schoolCode && (
                    <button
                      type="button"
                      className="password-toggle"
                      onClick={() => {
                        setSchoolCode('');
                        if (error) setError('');
                      }}
                    >
                      Xóa
                    </button>
                  )}
                </span>
              </label>
            )}

            <div className="login-options">
              <button
                type="button"
                onClick={() => setShowSchoolCodeField((prev) => !prev)}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  color: '#237B3D',
                  fontSize: '12.5px',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                {showSchoolCodeField ? 'Ẩn ô Mã trường học' : 'Nhập Mã trường học (nếu trùng tài khoản)'}
              </button>
              <a href={`mailto:${publicMeta.supportEmail}`} style={{ color: '#237B3D' }}>Cần hỗ trợ?</a>
            </div>

            {mfaChallengeToken && (
              <div
                style={{
                  padding: '14px 16px',
                  borderRadius: '12px',
                  background: '#EFFBD9',
                  border: '1.5px solid #237B3D',
                  marginBottom: '12px'
                }}
              >
                <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#1B6B32', marginBottom: '5px' }}>
                  {mfaMethod === 'email'
                    ? 'Xác thực 2 lớp qua Gmail (Mã OTP 6 chữ số)'
                    : 'Xác thực 2 lớp Quản trị Tổng (2FA Authenticator)'}
                </div>
                <p style={{ margin: '0 0 8px', fontSize: '12.5px', color: '#334155', lineHeight: 1.5 }}>
                  {mfaMethod === 'email'
                    ? mfaInfoMessage ||
                      `Mã xác thực 6 chữ số đã được gửi tới Gmail ${mfaMaskedEmail || 'của bạn'}. Vui lòng nhập mã bên dưới:`
                    : 'Mở ứng dụng Google Authenticator / Microsoft Authenticator và nhập mã 6 chữ số hiện tại:'}
                </p>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  autoFocus
                  required
                  value={mfaOtpCode}
                  onChange={(e) => {
                    setMfaOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                    if (error) setError('');
                  }}
                  placeholder="Nhập 6 chữ số (VD: 123456)"
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '9px',
                    border: '1.5px solid #CEBB8E',
                    fontSize: '16px',
                    fontWeight: 800,
                    letterSpacing: '0.2em',
                    textAlign: 'center',
                    background: '#FAF3E0'
                  }}
                />
                <div
                  style={{
                    marginTop: '10px',
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px'
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMfaChallengeToken('');
                      setMfaOtpCode('');
                      setMfaInfoMessage('');
                      setError('');
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      fontSize: '12px',
                      fontWeight: 700,
                      color: '#475569',
                      textDecoration: 'underline',
                      cursor: 'pointer'
                    }}
                  >
                    ← Quay lại bước nhập mật khẩu
                  </button>

                  <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                    {(mfaMethod === 'email' || mfaAvailableMethods.includes('email')) && (
                      <button
                        type="button"
                        disabled={mfaSendingEmail || mfaResendCooldown > 0}
                        onClick={() => void handleSendMfaEmailCode()}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          fontSize: '12px',
                          fontWeight: 800,
                          color: mfaResendCooldown > 0 ? '#64748B' : '#15803D',
                          textDecoration: 'underline',
                          cursor: mfaResendCooldown > 0 ? 'not-allowed' : 'pointer'
                        }}
                      >
                        {mfaSendingEmail
                          ? 'Đang gửi mã...'
                          : mfaResendCooldown > 0
                            ? `Gửi lại mã Gmail (${mfaResendCooldown}s)`
                            : mfaMethod === 'email'
                              ? 'Gửi lại mã về Gmail'
                              : 'Nhận mã qua Gmail'}
                      </button>
                    )}

                    {mfaMethod === 'email' && mfaAvailableMethods.includes('totp') && (
                      <button
                        type="button"
                        onClick={() => {
                          setMfaMethod('totp');
                          setError('');
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          fontSize: '12px',
                          fontWeight: 800,
                          color: '#1D4ED8',
                          textDecoration: 'underline',
                          cursor: 'pointer'
                        }}
                      >
                        Dùng mã Authenticator
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {error && <p className="form-error" role="alert"><Icon name="alertCircle" size={16} />{error}</p>}
            <button className="button button-primary login-button" type="submit" disabled={loading}>
              {loading
                ? <><span className="loading-orb" />Đang xác thực...</>
                : mfaChallengeToken
                  ? <>Xác nhận Mã 2FA &amp; Đăng nhập <Icon name="chevronRight" size={18} /></>
                  : <>Đăng nhập hệ thống <Icon name="chevronRight" size={18} /></>}
            </button>
          </form>

          <div className="login-support" style={{ flexWrap: 'wrap', justifyContent: 'space-between', gap: '8px' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Icon name="shield" size={17} />
              <span>Cách ly dữ liệu đa trường &amp; tuân thủ Luật 91/2025/QH15 · NĐ 356/2025/NĐ-CP.</span>
            </span>
            <button
              type="button"
              onClick={() => setShowLegalModal(true)}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: '#1B6B32',
                fontSize: '12.5px',
                fontWeight: 700,
                textDecoration: 'underline',
                cursor: 'pointer'
              }}
            >
              Điều khoản SaaS &amp; Bảo vệ dữ liệu
            </button>
          </div>
        </div>

        {/* 3 Huy hiệu nghiệp vụ cốt lõi đặt gọn phía dưới Form trên Mobile (không đẩy Form xuống sâu) */}
        <div className="kx-login-mobile-badges" aria-hidden="true">
          <div className="kx-login-mobile-badge">
            <span><Icon name="attendance" size={15} /></span>
            <small>Điểm danh &amp; Đón trẻ</small>
          </div>
          <div className="kx-login-mobile-badge">
            <span><Icon name="classes" size={15} /></span>
            <small>Đa phân hiệu</small>
          </div>
          <div className="kx-login-mobile-badge">
            <span><Icon name="utensils" size={15} /></span>
            <small>Bếp chuẩn 24h</small>
          </div>
        </div>
      </section>

      <LegalComplianceModal
        isOpen={showLegalModal}
        onClose={() => setShowLegalModal(false)}
        systemName={publicMeta.systemName}
        supportEmail={publicMeta.supportEmail}
      />
    </main>
  );
}
