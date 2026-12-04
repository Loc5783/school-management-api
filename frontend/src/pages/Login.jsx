import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/axiosConfig';
import { getPublicSystemMeta } from '../api/multiSchool';
import Icon from '../components/Icon';
import LegalComplianceModal from '../components/LegalComplianceModal';
import { HOA_NANG_ASSETS } from '../constants/hoaNangDesignTokens';
import { getHomePathForUser } from '../utils/roleWorkspaceConfig';

export default function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [schoolCode, setSchoolCode] = useState('');
  const [showSchoolCodeField, setShowSchoolCodeField] = useState(false);
  const [hpWebsite, setHpWebsite] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showLegalModal, setShowLegalModal] = useState(false);
  const [publicMeta, setPublicMeta] = useState({
    systemName: 'Hoa Nắng School',
    supportEmail: 'support@hoanang.edu.vn'
  });
  const schoolCodeInputRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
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
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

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

      const res = await api.post('/auth/login', payload);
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
      const errCode = err.response?.data?.code;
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
      <section className="login-presentation" aria-label="Giới thiệu hệ thống Hoa Nắng School – Mầm Non">
        <div className="hn-login-top-lockup">
          <img
            src={HOA_NANG_ASSETS.logos.appIconRounded}
            alt="Biểu tượng Hoa Nắng School"
            width={42}
            height={42}
          />
          <div>
            <strong>Hoa Nắng School</strong>
            <small>Mầm Non · Phát triển &amp; Nuôi dưỡng</small>
          </div>
        </div>

        <div className="hn-login-hero-stage">
          <div className="presentation-copy">
            <span className="login-story-label">ĐỒNG BỘ WEB &amp; MOBILE APP HOA NẮNG</span>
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
            <span>Hôm nay tại Hoa Nắng School</span>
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
        <div className="login-form-wrap">
          <div className="mobile-brand login-brand" style={{ marginBottom: 18 }}>
            <img
              src={HOA_NANG_ASSETS.logos.appIconRounded}
              alt="Hoa Nắng School"
              width={40}
              height={40}
              style={{ borderRadius: 12 }}
            />
            <span>
              <strong style={{ color: '#1B6B32' }}>Hoa Nắng School</strong>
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
          <h2>Đăng nhập Hoa Nắng</h2>
          <p className="login-intro">
            Nhập tài khoản và mật khẩu — hệ thống tự động nhận diện vai trò và mở đúng không gian làm việc của trường bạn.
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
              <span>Tên đăng nhập</span>
              <span className="login-input-wrap">
                <Icon name="users" size={18} />
                <input
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(event) => {
                    setUsername(event.target.value);
                    if (error) setError('');
                  }}
                  placeholder="Tên đăng nhập, email hoặc SĐT phụ huynh"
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

            {error && <p className="form-error" role="alert"><Icon name="alertCircle" size={16} />{error}</p>}
            <button className="button button-primary login-button" type="submit" disabled={loading}>
              {loading
                ? <><span className="loading-orb" />Đang xác thực...</>
                : <>Đăng nhập hệ thống <Icon name="chevronRight" size={18} /></>}
            </button>
          </form>

          <div className="login-support" style={{ flexWrap: 'wrap', justifyContent: 'space-between', gap: '8px' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Icon name="shield" size={17} />
              <span>Cách ly dữ liệu đa trường &amp; tuân thủ NĐ 13/2023/NĐ-CP.</span>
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
