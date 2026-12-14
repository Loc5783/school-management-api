import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon';
import QrCodeImage from './QrCodeImage';
import {
  changeSuperAdminPassword,
  disableSuperAdmin2fa,
  enableSuperAdmin2fa,
  enableSuperAdminEmail2fa,
  getSuperAdminMe,
  setupSuperAdmin2fa,
  setupSuperAdminEmail2fa,
  switchSuperAdmin2faMethod,
  updateSuperAdminProfile
} from '../api/multiSchool';

/**
 * Không gian Tài khoản & Bảo mật Cá nhân dành riêng cho Quản trị viên Tổng (`@admin`).
 *
 * Tách biệt hoàn toàn khỏi "Cấu hình chung Hệ thống":
 * 1. Hồ sơ & Địa chỉ Gmail cá nhân (tên hiển thị, tên đăng nhập, Gmail nhận mã OTP).
 * 2. Xác thực 2 lớp (2FA) Đa phương thức:
 *    - Gửi mã OTP 6 chữ số về Gmail cá nhân (không phụ thuộc đồng hồ điện thoại).
 *    - Quét Mã QR bằng ứng dụng Google / Microsoft Authenticator / Authy.
 * 3. Đổi mật khẩu cá nhân (tối thiểu 12 ký tự, tự động thu hồi phiên thiết bị lạ).
 */
export default function SuperAdminPersonalSecurityPanel({
  superUser = null,
  systemEmailConfig = null,
  onSuperUserUpdated,
  onNavigateSection
}) {
  const [me, setMe] = useState(superUser);
  const [loadingMe, setLoadingMe] = useState(true);

  // 1. Trạng thái Hồ sơ cá nhân & Gmail nhận mã
  const [profileForm, setProfileForm] = useState({
    fullName: superUser?.profile?.fullName || 'Quản trị Tổng Hệ thống (Đa trường)',
    username: superUser?.username || 'admin',
    email: superUser?.email || superUser?.profile?.email || '',
    currentPassword: ''
  });
  const [showProfilePwd, setShowProfilePwd] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState(null);

  // 2. Trạng thái Xác thực 2 lớp (Gmail OTP + Authenticator QR)
  const [twoFactorTab, setTwoFactorTab] = useState(
    superUser?.twoFactorMethod === 'totp' && !superUser?.email ? 'totp' : 'email'
  );
  const [twoFactorPwd, setTwoFactorPwd] = useState('');
  const [showTwoFactorPwd, setShowTwoFactorPwd] = useState(false);
  const [twoFactorBusy, setTwoFactorBusy] = useState(false);
  const [twoFactorNotice, setTwoFactorNotice] = useState(null);

  // Thiết lập qua Gmail
  const [email2faTarget, setEmail2faTarget] = useState(superUser?.email || '');
  const [email2faSentInfo, setEmail2faSentInfo] = useState(null);
  const [email2faOtp, setEmail2faOtp] = useState('');

  // Thiết lập qua QR Authenticator
  const [totpSetupData, setTotpSetupData] = useState(null);
  const [totpOtp, setTotpOtp] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Tắt 2FA
  const [disablePwd, setDisablePwd] = useState('');
  const [showDisablePwd, setShowDisablePwd] = useState(false);
  const [disableOtp, setDisableOtp] = useState('');

  // 3. Trạng thái Đổi mật khẩu cá nhân
  const [pwdForm, setPwdForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  });
  const [showPwd, setShowPwd] = useState({ current: false, next: false, confirm: false });
  const [savingPwd, setSavingPwd] = useState(false);
  const savingPwdLockRef = useRef(false);
  const [pwdNotice, setPwdNotice] = useState(null);

  const syncStoredSuperUser = (nextUser, nextToken = null) => {
    setMe(nextUser);
    if (nextToken) {
      localStorage.setItem('superadmin_token', nextToken);
      localStorage.setItem('token', nextToken);
    }
    if (nextUser) {
      localStorage.setItem('superadmin_user', JSON.stringify(nextUser));
      localStorage.setItem('user', JSON.stringify(nextUser));
      onSuperUserUpdated?.(nextUser);
    }
  };

  useEffect(() => {
    let cancelled = false;
    getSuperAdminMe()
      .then((res) => {
        const data = res.data?.data;
        if (!cancelled && data) {
          setMe(data);
          setProfileForm((prev) => ({
            ...prev,
            fullName: data.profile?.fullName || 'Quản trị Tổng Hệ thống (Đa trường)',
            username: data.username || 'admin',
            email: data.email || data.profile?.email || ''
          }));
          setEmail2faTarget(data.email || data.profile?.email || '');
          setTwoFactorTab(data.twoFactorMethod === 'totp' && !data.emailOtpEnabled ? 'totp' : 'email');
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingMe(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const totpQrUri = useMemo(() => {
    if (!totpSetupData?.secret) return '';
    if (totpSetupData.otpauthUri) return totpSetupData.otpauthUri;
    const issuer = totpSetupData.issuer || 'Kindexa';
    const account = totpSetupData.accountName || me?.username || 'admin';
    const label = encodeURIComponent(`${issuer}:${account}`);
    return `otpauth://totp/${label}?secret=${encodeURIComponent(totpSetupData.secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
  }, [totpSetupData, me?.username]);

  const formattedBase32Secret = useMemo(() => {
    const raw = String(totpSetupData?.secret || '').trim();
    return raw ? raw.replace(/(.{4})/g, '$1 ').trim() : '';
  }, [totpSetupData]);

  const isSystemSmtpReady = Boolean(
    systemEmailConfig?.enabled && systemEmailConfig?.senderEmail && systemEmailConfig?.hasAppPassword
  );

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (savingProfile) return;
    const cleanUser = String(profileForm.username || '').trim();
    const cleanEmail = String(profileForm.email || '').trim().toLowerCase();
    const cleanFullName = String(profileForm.fullName || '').trim();

    if (!cleanUser || cleanUser.length < 3) {
      setProfileNotice({ type: 'error', text: 'Tên đăng nhập phải từ 3 ký tự trở lên.' });
      return;
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setProfileNotice({ type: 'error', text: 'Địa chỉ Gmail cá nhân chưa đúng định dạng (VD: tenban@gmail.com).' });
      return;
    }
    if (!profileForm.currentPassword) {
      setProfileNotice({ type: 'error', text: 'Vui lòng nhập mật khẩu hiện tại để xác nhận lưu hồ sơ cá nhân.' });
      return;
    }

    setSavingProfile(true);
    setProfileNotice(null);
    try {
      const res = await updateSuperAdminProfile({
        fullName: cleanFullName,
        username: cleanUser,
        email: cleanEmail,
        currentPassword: profileForm.currentPassword
      });
      if (res.data?.user) {
        syncStoredSuperUser(res.data.user, res.data.token || null);
        setEmail2faTarget(res.data.user.email || cleanEmail);
      }
      setProfileForm((prev) => ({ ...prev, currentPassword: '' }));
      setProfileNotice({
        type: 'success',
        text: res.data?.message || 'Đã cập nhật thông tin tài khoản & Gmail cá nhân thành công!'
      });
    } catch (err) {
      setProfileNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể lưu thông tin tài khoản cá nhân.'
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSendEmail2faSetupCode = async () => {
    const cleanTarget = String(email2faTarget || '').trim().toLowerCase();
    if (!cleanTarget || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTarget)) {
      setTwoFactorNotice({ type: 'error', text: 'Vui lòng nhập địa chỉ Gmail hợp lệ để nhận mã xác thực 6 chữ số.' });
      return;
    }
    if (!twoFactorPwd) {
      setTwoFactorNotice({ type: 'error', text: 'Vui lòng nhập mật khẩu hiện tại của bạn để gửi mã xác thực.' });
      return;
    }

    setTwoFactorBusy(true);
    setTwoFactorNotice(null);
    try {
      const res = await setupSuperAdminEmail2fa({
        currentPassword: twoFactorPwd,
        email: cleanTarget
      });
      setEmail2faSentInfo(res.data?.data || { email: cleanTarget });
      setEmail2faOtp('');
      setTwoFactorNotice({
        type: 'success',
        text:
          res.data?.message ||
          `Đã gửi mã xác thực gồm 6 chữ số tới Gmail ${cleanTarget}. Vui lòng mở hộp thư và nhập mã bên dưới.`
      });
    } catch (err) {
      setTwoFactorNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể gửi mã xác thực về Gmail.'
      });
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const handleConfirmEnableEmail2fa = async () => {
    if (email2faOtp.length !== 6) return;
    setTwoFactorBusy(true);
    setTwoFactorNotice(null);
    try {
      const res = await enableSuperAdminEmail2fa({ otpCode: email2faOtp });
      const nextUser = res.data?.data?.user || {
        ...me,
        email: email2faSentInfo?.email || email2faTarget,
        twoFactorEnabled: true,
        twoFactorMethod: 'email',
        emailOtpEnabled: true
      };
      syncStoredSuperUser(nextUser);
      setProfileForm((prev) => ({ ...prev, email: nextUser.email || prev.email }));
      setEmail2faSentInfo(null);
      setEmail2faOtp('');
      setTwoFactorPwd('');
      setTwoFactorNotice({
        type: 'success',
        text: 'Đã BẬT Xác thực 2 lớp (2FA) gửi mã 6 chữ số về Gmail thành công!'
      });
    } catch (err) {
      setTwoFactorNotice({
        type: 'error',
        text: err.response?.data?.message || 'Mã xác thực Gmail chưa chính xác.'
      });
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const handleInitTotpQr = async () => {
    if (!twoFactorPwd) {
      setTwoFactorNotice({ type: 'error', text: 'Vui lòng nhập mật khẩu hiện tại để tạo mã QR 2FA.' });
      return;
    }
    setTwoFactorBusy(true);
    setTwoFactorNotice(null);
    setCopiedSecret(false);
    try {
      const res = await setupSuperAdmin2fa({ currentPassword: twoFactorPwd });
      setTotpSetupData(res.data?.data || null);
      setTotpOtp('');
      setTwoFactorNotice({
        type: 'success',
        text: 'Đã tạo Mã QR 2FA. Hãy dùng ứng dụng Authenticator trên điện thoại quét mã bên dưới và nhập 6 chữ số.'
      });
    } catch (err) {
      setTwoFactorNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể tạo mã QR 2FA.'
      });
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const handleConfirmEnableTotp = async () => {
    if (totpOtp.length !== 6) return;
    setTwoFactorBusy(true);
    setTwoFactorNotice(null);
    try {
      const res = await enableSuperAdmin2fa({ totpCode: totpOtp });
      const nextUser = res.data?.data?.user || {
        ...me,
        twoFactorEnabled: true,
        twoFactorMethod: 'totp',
        totpEnabled: true
      };
      syncStoredSuperUser(nextUser);
      setTotpSetupData(null);
      setTotpOtp('');
      setTwoFactorPwd('');
      setTwoFactorNotice({
        type: 'success',
        text: 'Đã BẬT Xác thực 2 lớp (2FA) qua ứng dụng Authenticator thành công!'
      });
    } catch (err) {
      setTwoFactorNotice({
        type: 'error',
        text: err.response?.data?.message || 'Mã OTP 6 chữ số chưa khớp.'
      });
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const handleSwitchPreferredMethod = async (nextMethod) => {
    setTwoFactorBusy(true);
    setTwoFactorNotice(null);
    try {
      const res = await switchSuperAdmin2faMethod(nextMethod);
      if (res.data?.data?.user) {
        syncStoredSuperUser(res.data.data.user);
      }
      setTwoFactorNotice({
        type: 'success',
        text: res.data?.message || 'Đã cập nhật phương thức nhận mã 2FA mặc định khi đăng nhập.'
      });
    } catch (err) {
      setTwoFactorNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể chuyển đổi phương thức 2FA.'
      });
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const handleDisable2fa = async () => {
    if (!disablePwd) {
      setTwoFactorNotice({ type: 'error', text: 'Vui lòng nhập mật khẩu hiện tại để tắt Xác thực 2 lớp.' });
      return;
    }
    setTwoFactorBusy(true);
    setTwoFactorNotice(null);
    try {
      const res = await disableSuperAdmin2fa({ currentPassword: disablePwd, totpCode: disableOtp });
      const nextUser = res.data?.data?.user || {
        ...me,
        twoFactorEnabled: false,
        totpEnabled: false,
        emailOtpEnabled: false
      };
      syncStoredSuperUser(nextUser);
      setDisablePwd('');
      setDisableOtp('');
      setTwoFactorNotice({ type: 'success', text: 'Đã tắt Xác thực 2 lớp (2FA) cho tài khoản cá nhân của bạn.' });
    } catch (err) {
      setTwoFactorNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể tắt 2FA. Vui lòng kiểm tra lại mật khẩu hiện tại.'
      });
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (savingPwdLockRef.current || savingPwd) return;
    if (pwdForm.newPassword.length < 12) {
      setPwdNotice({
        type: 'error',
        text: 'Mật khẩu mới của SuperAdmin bắt buộc từ 12 ký tự trở lên để đảm bảo an toàn.'
      });
      return;
    }
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      setPwdNotice({ type: 'error', text: 'Mật khẩu xác nhận chưa trùng khớp với mật khẩu mới.' });
      return;
    }

    savingPwdLockRef.current = true;
    setSavingPwd(true);
    setPwdNotice(null);
    try {
      const res = await changeSuperAdminPassword({
        currentPassword: pwdForm.currentPassword,
        newPassword: pwdForm.newPassword
      });
      if (res.data?.user) {
        syncStoredSuperUser(res.data.user, res.data.token || null);
      }
      setPwdForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setPwdNotice({
        type: 'success',
        text: 'Đã đổi mật khẩu cá nhân thành công! Mọi phiên đăng nhập cũ trên thiết bị khác đã được thu hồi.'
      });
    } catch (err) {
      setPwdNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể đổi mật khẩu. Vui lòng kiểm tra lại mật khẩu hiện tại.'
      });
    } finally {
      savingPwdLockRef.current = false;
      setSavingPwd(false);
    }
  };

  if (loadingMe && !me) {
    return (
      <div className="content-card inline-loader">
        <span className="loading-orb" />
        Đang tải thông tin Tài khoản &amp; Bảo mật Cá nhân...
      </div>
    );
  }

  const twoFactorEnabled = Boolean(me?.twoFactorEnabled);
  const activeMethod = me?.twoFactorMethod || 'totp';
  const hasEmail2fa = Boolean(me?.emailOtpEnabled || (twoFactorEnabled && activeMethod === 'email'));
  const hasTotp2fa = Boolean(me?.totpEnabled || (twoFactorEnabled && activeMethod === 'totp'));

  return (
    <div className="hn-campus-settings-layout">
      <div className="hn-campus-settings-form">
        {/* KHỐI 1: THÔNG TIN HỒ SƠ & GMAIL CÁ NHÂN CỦA QUẢN TRỊ VIÊN */}
        <form className="hn-form-section-card" autoComplete="off" noValidate onSubmit={handleSaveProfile}>
          <div className="hn-section-head">
            <span className="hn-section-icon blue">
              <Icon name="users" size={20} />
            </span>
            <div>
              <h3>1. Hồ sơ &amp; Địa chỉ Gmail Cá nhân (@{me?.username || 'admin'})</h3>
              <p>
                Thông tin định danh riêng của tài khoản bạn đang đăng nhập (tách biệt hoàn toàn với Cấu hình chung Hệ thống). Bạn có thể dùng cả Tên đăng nhập hoặc Gmail này để đăng nhập.
              </p>
            </div>
          </div>

          {profileNotice && (
            <div
              className={profileNotice.type === 'error' ? 'form-error' : 'timekeeping-notice success'}
              role="status"
              style={{ marginBottom: 16 }}
            >
              <Icon name={profileNotice.type === 'error' ? 'alertCircle' : 'check'} size={16} />
              <span>{profileNotice.text}</span>
            </div>
          )}

          <div className="hn-fields-stack">
            <div className="hn-grid-2">
              <div className="hn-field">
                <label className="hn-field-label" htmlFor="sa-prof-fullname">
                  Họ tên / Chức danh hiển thị <span className="hn-field-req">*</span>
                </label>
                <input
                  id="sa-prof-fullname"
                  required
                  value={profileForm.fullName}
                  onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
                />
              </div>

              <div className="hn-field">
                <label className="hn-field-label" htmlFor="sa-prof-username">
                  Tên đăng nhập cá nhân <span className="hn-field-req">*</span>
                </label>
                <input
                  id="sa-prof-username"
                  required
                  autoComplete="off"
                  value={profileForm.username}
                  onChange={(e) => setProfileForm({ ...profileForm, username: e.target.value })}
                />
              </div>
            </div>

            <div className="hn-grid-2">
              <div className="hn-field">
                <label className="hn-field-label" htmlFor="sa-prof-email">
                  Địa chỉ Gmail cá nhân (Nhận mã xác thực 2FA &amp; cảnh báo bảo mật)
                </label>
                <input
                  id="sa-prof-email"
                  type="email"
                  placeholder="VD: quantri.kindexa@gmail.com"
                  value={profileForm.email}
                  onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                />
                <span className="hn-field-hint">
                  Dùng để nhận mã OTP 6 chữ số qua Gmail khi bật bảo mật 2 lớp
                </span>
              </div>

              <div className="hn-field">
                <label className="hn-field-label" htmlFor="sa-prof-curpwd">
                  Mật khẩu hiện tại (Xác nhận lưu hồ sơ) <span className="hn-field-req">*</span>
                </label>
                <div className="sa-password-input-wrap">
                  <input
                    id="sa-prof-curpwd"
                    type={showProfilePwd ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Nhập mật khẩu hiện tại"
                    value={profileForm.currentPassword}
                    onChange={(e) => setProfileForm({ ...profileForm, currentPassword: e.target.value })}
                  />
                  <button
                    type="button"
                    className="sa-password-eye-btn"
                    data-no-progress="true"
                    onClick={() => setShowProfilePwd((v) => !v)}
                  >
                    {showProfilePwd ? 'Ẩn' : 'Hiện'}
                  </button>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="button button-primary" disabled={savingProfile} aria-busy={savingProfile}>
                <Icon name="save" size={15} />
                <span>{savingProfile ? 'Đang lưu thông tin...' : 'Lưu Hồ sơ & Gmail Cá nhân'}</span>
              </button>
            </div>
          </div>
        </form>

        {/* KHỐI 2: XÁC THỰC 2 LỚP (2FA) — HỖ TRỢ GỬI MÃ VỀ GMAIL HOẶC QUÉT MÃ QR AUTHENTICATOR */}
        <section className="hn-form-section-card">
          <div className="hn-section-head">
            <span className="hn-section-icon green">
              <Icon name="shieldCheck" size={20} />
            </span>
            <div>
              <h3>2. Xác thực 2 lớp (2FA) Cá nhân — Gửi mã về Gmail hoặc Ứng dụng QR</h3>
              <p>
                Bảo vệ tài khoản bằng mã bảo mật 6 chữ số mỗi khi đăng nhập. Trạng thái hiện tại:{' '}
                <strong style={{ color: twoFactorEnabled ? '#15803d' : '#b45309' }}>
                  {twoFactorEnabled
                    ? activeMethod === 'email'
                      ? `✓ Đang BẬT 2FA (Gửi mã 6 số về Gmail ${me?.email || ''})`
                      : '✓ Đang BẬT 2FA (Ứng dụng Authenticator QR)'
                    : '○ Đang TẮT (Chọn 1 trong 2 phương thức bên dưới để bật)'}
                </strong>
              </p>
            </div>
          </div>

          {(me?.twoFactorRecommended || me?.twoFactorSetupRequired) && !twoFactorEnabled && (
            <div
              role="status"
              style={{
                margin: '4px 0 12px',
                padding: '12px 14px',
                borderRadius: 12,
                background: me?.twoFactorSetupRequired ? '#FEF2F2' : '#FFFBEB',
                border: me?.twoFactorSetupRequired ? '1px solid #FCA5A5' : '1px solid #FDE68A',
                color: me?.twoFactorSetupRequired ? '#991B1B' : '#92400E',
                fontWeight: 600,
                fontSize: 13.5
              }}
            >
              {me?.twoFactorSetupRequired
                ? 'Hệ thống đã có trường đang hoạt động. Tài khoản Quản trị Tổng cần bật Xác thực 2 lớp để bảo mật phiên điều hành.'
                : 'Khuyến nghị bảo mật: Hệ thống đã có trường đang hoạt động — bạn nên bật Xác thực 2 lớp (Gmail OTP hoặc Authenticator QR) để bảo vệ tài khoản Quản trị Tổng.'}
            </div>
          )}

          {twoFactorNotice && (
            <div
              className={twoFactorNotice.type === 'error' ? 'form-error' : 'timekeeping-notice success'}
              role="status"
              style={{ marginBottom: 16 }}
            >
              <Icon name={twoFactorNotice.type === 'error' ? 'alertCircle' : 'check'} size={16} />
              <span>{twoFactorNotice.text}</span>
            </div>
          )}

          <div className="hn-fields-stack">
            {/* THANH CHỌN 2 PHƯƠNG THỨC RÕ RÀNG */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
              <button
                type="button"
                data-no-progress="true"
                onClick={() => {
                  setTwoFactorTab('email');
                  setTwoFactorNotice(null);
                }}
                style={{
                  textAlign: 'left',
                  padding: '12px 14px',
                  borderRadius: 12,
                  cursor: 'pointer',
                  border: twoFactorTab === 'email' ? '2px solid #15803D' : '1.5px solid #CBD5E1',
                  background: twoFactorTab === 'email' ? '#ECFDF5' : '#FFFFFF'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <strong style={{ fontSize: 14, color: '#0F172A', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Icon name="mail" size={16} /> Nhận mã 6 số qua Gmail
                  </strong>
                  {hasEmail2fa && (
                    <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: '#DCFCE7', color: '#166534' }}>
                      Đã kích hoạt
                    </span>
                  )}
                </div>
                <small style={{ display: 'block', marginTop: 4, fontSize: 12.2, color: '#475569', lineHeight: 1.45 }}>
                  Khuyên dùng: Gửi thẳng mã OTP 6 chữ số về hộp thư Gmail của bạn, không lo lệch giờ điện thoại.
                </small>
              </button>

              <button
                type="button"
                data-no-progress="true"
                onClick={() => {
                  setTwoFactorTab('totp');
                  setTwoFactorNotice(null);
                }}
                style={{
                  textAlign: 'left',
                  padding: '12px 14px',
                  borderRadius: 12,
                  cursor: 'pointer',
                  border: twoFactorTab === 'totp' ? '2px solid #15803D' : '1.5px solid #CBD5E1',
                  background: twoFactorTab === 'totp' ? '#ECFDF5' : '#FFFFFF'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <strong style={{ fontSize: 14, color: '#0F172A', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Icon name="qrCode" size={16} /> Ứng dụng Authenticator (Mã QR)
                  </strong>
                  {hasTotp2fa && (
                    <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: '#DCFCE7', color: '#166534' }}>
                      Đã kích hoạt
                    </span>
                  )}
                </div>
                <small style={{ display: 'block', marginTop: 4, fontSize: 12.2, color: '#475569', lineHeight: 1.45 }}>
                  Quét mã QR bằng Google Authenticator / Microsoft Authenticator / Authy hoạt động ngoại tuyến.
                </small>
              </button>
            </div>

            {/* NẾU ĐÃ KÍCH HOẠT CẢ 2 PHƯƠNG THỨC: CHO CHỌN PHƯƠNG THỨC MẶC ĐỊNH KHI ĐĂNG NHẬP */}
            {twoFactorEnabled && (hasEmail2fa || hasTotp2fa) && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 12,
                  background: '#F8FAFC',
                  border: '1px solid #CBD5E1',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap'
                }}
              >
                <span style={{ fontSize: 13, color: '#1E293B', fontWeight: 700 }}>
                  Phương thức mặc định khi đăng nhập:{' '}
                  <strong style={{ color: '#15803D' }}>
                    {activeMethod === 'email' ? `Gửi mã 6 số về Gmail (${me?.email})` : 'Ứng dụng Authenticator (QR)'}
                  </strong>
                </span>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {hasEmail2fa && activeMethod !== 'email' && (
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={twoFactorBusy}
                      onClick={() => void handleSwitchPreferredMethod('email')}
                    >
                      Đặt Gmail làm mặc định
                    </button>
                  )}
                  {hasTotp2fa && activeMethod !== 'totp' && (
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={twoFactorBusy}
                      onClick={() => void handleSwitchPreferredMethod('totp')}
                    >
                      Đặt Authenticator làm mặc định
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* TAB A: THIẾT LẬP GỬI MÃ 6 CHỮ SỐ VỀ GMAIL */}
            {twoFactorTab === 'email' && (
              <div
                style={{
                  padding: 16,
                  borderRadius: 14,
                  background: '#FFFDF8',
                  border: '1.5px solid #DFD3B6',
                  display: 'grid',
                  gap: 14
                }}
              >
                {!isSystemSmtpReady && (
                  <div
                    style={{
                      padding: '12px 14px',
                      borderRadius: 11,
                      background: '#FFFBEB',
                      border: '1px solid #FCD34D',
                      color: '#92400E',
                      fontSize: 13,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      flexWrap: 'wrap'
                    }}
                  >
                    <span>
                      <strong>Lưu ý:</strong> Hệ thống chưa bật <strong>Máy chủ Gmail SMTP</strong> nên chưa thể gửi mail ra ngoài. Hãy cấu hình Gmail gửi đi tại trang Cấu hình chung Hệ thống trước.
                    </span>
                    {onNavigateSection && (
                      <button
                        type="button"
                        className="button button-secondary"
                        data-no-progress="true"
                        onClick={() => onNavigateSection('settings')}
                      >
                        <Icon name="settings" size={14} /> Mở Cấu hình Gmail Hệ thống
                      </button>
                    )}
                  </div>
                )}

                <div className="hn-grid-2">
                  <div className="hn-field">
                    <label className="hn-field-label" htmlFor="sa-2fa-email-addr">
                      Địa chỉ Gmail cá nhân nhận mã xác thực 6 số <span className="hn-field-req">*</span>
                    </label>
                    <input
                      id="sa-2fa-email-addr"
                      type="email"
                      placeholder="VD: tenban@gmail.com"
                      value={email2faTarget}
                      onChange={(e) => setEmail2faTarget(e.target.value)}
                    />
                  </div>

                  <div className="hn-field">
                    <label className="hn-field-label" htmlFor="sa-2fa-email-pwd">
                      Mật khẩu SuperAdmin hiện tại <span className="hn-field-req">*</span>
                    </label>
                    <div className="sa-password-input-wrap">
                      <input
                        id="sa-2fa-email-pwd"
                        type={showTwoFactorPwd ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder="Nhập mật khẩu hiện tại"
                        value={twoFactorPwd}
                        onChange={(e) => setTwoFactorPwd(e.target.value)}
                      />
                      <button
                        type="button"
                        className="sa-password-eye-btn"
                        data-no-progress="true"
                        onClick={() => setShowTwoFactorPwd((v) => !v)}
                      >
                        {showTwoFactorPwd ? 'Ẩn' : 'Hiện'}
                      </button>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={twoFactorBusy || !twoFactorPwd || !email2faTarget.trim()}
                    onClick={() => void handleSendEmail2faSetupCode()}
                  >
                    <Icon name="send" size={15} />
                    <span>
                      {twoFactorBusy
                        ? 'Đang gửi mã về Gmail...'
                        : email2faSentInfo
                          ? 'Gửi lại mã 6 số về Gmail'
                          : 'Gửi mã xác thực 6 số về Gmail'}
                    </span>
                  </button>
                </div>

                {email2faSentInfo && (
                  <div
                    style={{
                      padding: 16,
                      borderRadius: 12,
                      background: '#ECFDF5',
                      border: '1.5px solid #86EFAC',
                      display: 'grid',
                      gap: 10
                    }}
                  >
                    <div style={{ fontSize: 13.5, fontWeight: 800, color: '#14532D' }}>
                      Bước 2: Mở hộp thư Gmail ({email2faSentInfo.email}) và nhập mã gồm 6 chữ số (hiệu lực 5 phút):
                    </div>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        placeholder="000000"
                        value={email2faOtp}
                        onChange={(e) => setEmail2faOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        style={{
                          maxWidth: 180,
                          fontSize: 17,
                          fontWeight: 800,
                          letterSpacing: '0.2em',
                          textAlign: 'center'
                        }}
                      />
                      <button
                        type="button"
                        className="button button-primary"
                        disabled={twoFactorBusy || email2faOtp.length !== 6}
                        onClick={() => void handleConfirmEnableEmail2fa()}
                      >
                        <Icon name="shieldCheck" size={16} />
                        <span>{twoFactorBusy ? 'Đang xác nhận...' : 'Xác nhận & Bật 2FA qua Gmail'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB B: THIẾT LẬP QUÉT MÃ QR ỨNG DỤNG AUTHENTICATOR */}
            {twoFactorTab === 'totp' && (
              <div
                style={{
                  padding: 16,
                  borderRadius: 14,
                  background: '#FFFDF8',
                  border: '1.5px solid #DFD3B6',
                  display: 'grid',
                  gap: 14
                }}
              >
                <div className="hn-grid-2">
                  <div className="hn-field">
                    <label className="hn-field-label" htmlFor="sa-2fa-totp-pwd">
                      Mật khẩu SuperAdmin hiện tại <span className="hn-field-req">*</span>
                    </label>
                    <div className="sa-password-input-wrap">
                      <input
                        id="sa-2fa-totp-pwd"
                        type={showTwoFactorPwd ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder="Nhập mật khẩu hiện tại"
                        value={twoFactorPwd}
                        onChange={(e) => setTwoFactorPwd(e.target.value)}
                      />
                      <button
                        type="button"
                        className="sa-password-eye-btn"
                        data-no-progress="true"
                        onClick={() => setShowTwoFactorPwd((v) => !v)}
                      >
                        {showTwoFactorPwd ? 'Ẩn' : 'Hiện'}
                      </button>
                    </div>
                  </div>

                  <div className="hn-field" style={{ display: 'flex', alignItems: 'flex-end' }}>
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={twoFactorBusy || !twoFactorPwd}
                      onClick={() => void handleInitTotpQr()}
                    >
                      <Icon name="qrCode" size={16} />
                      <span>{twoFactorBusy ? 'Đang tạo mã QR...' : 'Khởi tạo Mã QR 2FA (Authenticator)'}</span>
                    </button>
                  </div>
                </div>

                {totpSetupData && (
                  <div
                    style={{
                      padding: 18,
                      borderRadius: 14,
                      background: '#F4FBE9',
                      border: '1.5px solid #B7E1A1',
                      display: 'flex',
                      gap: 20,
                      flexWrap: 'wrap',
                      alignItems: 'flex-start'
                    }}
                  >
                    <div
                      style={{
                        padding: 12,
                        borderRadius: 14,
                        background: '#FFFFFF',
                        border: '1.5px solid #CBD5E1',
                        boxShadow: '0 6px 18px rgba(15, 23, 42, 0.07)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 8,
                        flexShrink: 0
                      }}
                    >
                      <QrCodeImage
                        value={totpQrUri}
                        size={176}
                        label={`Mã QR cài đặt 2FA Kindexa cho @${totpSetupData.accountName || me?.username || 'admin'}`}
                      />
                      <span style={{ fontSize: 12, fontWeight: 800, color: '#14532D', textAlign: 'center' }}>
                        Kindexa · @{totpSetupData.accountName || me?.username || 'admin'}
                      </span>
                    </div>

                    <div style={{ flex: '1 1 280px', minWidth: 0, display: 'grid', gap: 12 }}>
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 800, color: '#14532D', marginBottom: 4 }}>
                          Bước 1: Mở Google / Microsoft Authenticator và quét mã QR bên trái
                        </div>
                        <div style={{ fontSize: 12.8, color: '#334155', lineHeight: 1.5 }}>
                          Hoặc nhập thủ công khóa thiết lập (Base32) dưới đây:
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                        <code
                          style={{
                            display: 'inline-block',
                            padding: '8px 12px',
                            borderRadius: 9,
                            background: '#FFFFFF',
                            border: '1.5px solid #CBD5E1',
                            fontSize: 13.5,
                            fontWeight: 800,
                            color: '#0F172A',
                            letterSpacing: '0.04em',
                            wordBreak: 'break-all'
                          }}
                        >
                          {formattedBase32Secret}
                        </code>
                        <button
                          type="button"
                          className="button button-secondary"
                          data-no-progress="true"
                          style={{ minHeight: 36, padding: '0 12px', fontSize: 12.5 }}
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(totpSetupData.secret);
                              setCopiedSecret(true);
                              setTimeout(() => setCopiedSecret(false), 2500);
                            } catch {
                              /* ignore */
                            }
                          }}
                        >
                          <Icon name={copiedSecret ? 'check' : 'copy'} size={14} />
                          <span>{copiedSecret ? 'Đã sao chép khóa' : 'Sao chép khóa'}</span>
                        </button>
                      </div>

                      <div style={{ borderTop: '1px dashed #B7E1A1', paddingTop: 12 }}>
                        <label
                          htmlFor="sa-personal-totp-otp"
                          style={{ display: 'block', fontSize: 13.5, fontWeight: 800, color: '#14532D', marginBottom: 8 }}
                        >
                          Bước 2: Nhập mã 6 chữ số trên ứng dụng để kích hoạt (hãy bật giờ tự động trên điện thoại)
                        </label>
                        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                          <input
                            id="sa-personal-totp-otp"
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            placeholder="000000"
                            value={totpOtp}
                            onChange={(e) => setTotpOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            style={{
                              maxWidth: 180,
                              fontSize: 17,
                              fontWeight: 800,
                              letterSpacing: '0.2em',
                              textAlign: 'center'
                            }}
                          />
                          <button
                            type="button"
                            className="button button-primary"
                            disabled={twoFactorBusy || totpOtp.length !== 6}
                            onClick={() => void handleConfirmEnableTotp()}
                          >
                            <Icon name="shieldCheck" size={16} />
                            <span>{twoFactorBusy ? 'Đang kích hoạt...' : 'Xác nhận & Bật 2FA QR'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* KHU VỰC TẮT 2FA NẾU ĐANG BẬT (ẩn khi đã có trường thật: máy chủ cũng từ chối tắt) */}
            {twoFactorEnabled && me?.twoFactorRequired && (
              <p style={{ marginTop: 4, fontSize: 13, color: '#475569' }}>
                Không thể tắt 2FA khi hệ thống đã có trường đang hoạt động. Có thể đổi phương thức nhận mã.
              </p>
            )}
            {twoFactorEnabled && !me?.twoFactorRequired && (
              <div
                style={{
                  marginTop: 4,
                  padding: '14px 16px',
                  borderRadius: 12,
                  background: '#FEF2F2',
                  border: '1px solid #FECACA'
                }}
              >
                <strong style={{ display: 'block', fontSize: 13.5, color: '#991B1B', marginBottom: 8 }}>
                  Tắt Xác thực 2 lớp (2FA) cho tài khoản cá nhân
                </strong>
                <div className="hn-grid-2">
                  <div className="hn-field">
                    <label className="hn-field-label" htmlFor="sa-disable-2fa-pwd">
                      Mật khẩu hiện tại <span className="hn-field-req">*</span>
                    </label>
                    <div className="sa-password-input-wrap">
                      <input
                        id="sa-disable-2fa-pwd"
                        type={showDisablePwd ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder="Nhập mật khẩu SuperAdmin"
                        value={disablePwd}
                        onChange={(e) => setDisablePwd(e.target.value)}
                      />
                      <button
                        type="button"
                        className="sa-password-eye-btn"
                        data-no-progress="true"
                        onClick={() => setShowDisablePwd((v) => !v)}
                      >
                        {showDisablePwd ? 'Ẩn' : 'Hiện'}
                      </button>
                    </div>
                  </div>
                  <div className="hn-field" style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                    {hasTotp2fa && (
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="Mã 6 số (tùy chọn)"
                        value={disableOtp}
                        onChange={(e) => setDisableOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        style={{ maxWidth: 155, textAlign: 'center', fontWeight: 700 }}
                      />
                    )}
                    <button
                      type="button"
                      className="button button-danger"
                      disabled={twoFactorBusy || !disablePwd}
                      onClick={() => void handleDisable2fa()}
                    >
                      Tắt bảo vệ 2FA
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* KHỐI 3: ĐỔI MẬT KHẨU BẢO MẬT CÁ NHÂN (TÁCH ĐỘC LẬP) */}
        <form className="hn-form-section-card" autoComplete="off" noValidate onSubmit={handleChangePassword}>
          <div className="hn-section-head">
            <span className="hn-section-icon amber">
              <Icon name="lock" size={20} />
            </span>
            <div>
              <h3>3. Đổi Mật khẩu Cá nhân (@{me?.username || 'admin'})</h3>
              <p>
                Mật khẩu Quản trị Tổng yêu cầu tối thiểu 12 ký tự. Sau khi đổi, hệ thống tự động nâng khóa phiên để đăng xuất ngay các thiết bị lạ.
              </p>
            </div>
          </div>

          {pwdNotice && (
            <div
              className={pwdNotice.type === 'error' ? 'form-error' : 'timekeeping-notice success'}
              role="status"
              style={{ marginBottom: 16 }}
            >
              <Icon name={pwdNotice.type === 'error' ? 'alertCircle' : 'check'} size={16} />
              <span>{pwdNotice.text}</span>
            </div>
          )}

          <div className="hn-fields-stack">
            <div className="hn-field">
              <label className="hn-field-label" htmlFor="sa-personal-cur-pwd">
                Mật khẩu hiện tại <span className="hn-field-req">*</span>
              </label>
              <div className="sa-password-input-wrap">
                <input
                  id="sa-personal-cur-pwd"
                  type={showPwd.current ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder="Nhập mật khẩu đang sử dụng"
                  value={pwdForm.currentPassword}
                  onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
                />
                <button
                  type="button"
                  className="sa-password-eye-btn"
                  data-no-progress="true"
                  onClick={() => setShowPwd((p) => ({ ...p, current: !p.current }))}
                >
                  {showPwd.current ? 'Ẩn' : 'Hiện'}
                </button>
              </div>
            </div>

            <div className="hn-grid-2">
              <div className="hn-field">
                <label className="hn-field-label" htmlFor="sa-personal-new-pwd">
                  Mật khẩu mới <span className="hn-field-req">*</span>
                </label>
                <div className="sa-password-input-wrap">
                  <input
                    id="sa-personal-new-pwd"
                    type={showPwd.next ? 'text' : 'password'}
                    required
                    minLength={12}
                    autoComplete="new-password"
                    placeholder="Tối thiểu 12 ký tự"
                    value={pwdForm.newPassword}
                    onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
                  />
                  <button
                    type="button"
                    className="sa-password-eye-btn"
                    data-no-progress="true"
                    onClick={() => setShowPwd((p) => ({ ...p, next: !p.next }))}
                  >
                    {showPwd.next ? 'Ẩn' : 'Hiện'}
                  </button>
                </div>
              </div>

              <div className="hn-field">
                <label className="hn-field-label" htmlFor="sa-personal-confirm-pwd">
                  Xác nhận mật khẩu mới <span className="hn-field-req">*</span>
                </label>
                <div className="sa-password-input-wrap">
                  <input
                    id="sa-personal-confirm-pwd"
                    type={showPwd.confirm ? 'text' : 'password'}
                    required
                    minLength={12}
                    autoComplete="new-password"
                    placeholder="Nhập lại mật khẩu mới (>= 12 ký tự)"
                    value={pwdForm.confirmPassword}
                    onChange={(e) => setPwdForm({ ...pwdForm, confirmPassword: e.target.value })}
                  />
                  <button
                    type="button"
                    className="sa-password-eye-btn"
                    data-no-progress="true"
                    onClick={() => setShowPwd((p) => ({ ...p, confirm: !p.confirm }))}
                  >
                    {showPwd.confirm ? 'Ẩn' : 'Hiện'}
                  </button>
                </div>
                {pwdForm.confirmPassword && (
                  <span
                    className="hn-field-hint"
                    style={{
                      color: pwdForm.newPassword === pwdForm.confirmPassword ? '#15803d' : '#dc2626',
                      fontWeight: 700
                    }}
                  >
                    {pwdForm.newPassword === pwdForm.confirmPassword
                      ? '✓ Mật khẩu xác nhận đã khớp'
                      : '✕ Mật khẩu xác nhận chưa trùng khớp'}
                  </span>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="button button-primary" disabled={savingPwd} aria-busy={savingPwd}>
                <Icon name="lock" size={15} />
                <span>{savingPwd ? 'Đang cập nhật mật khẩu...' : 'Đổi Mật khẩu Cá nhân'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* CỘT PHẢI: TÓM TẮT TRẠNG THÁI BẢO MẬT CÁ NHÂN */}
      <aside className="hn-settings-summary-aside">
        <div className="hn-summary-card">
          <p className="card-kicker" style={{ color: '#237B3D', margin: 0 }}>HỒ SƠ BẢO MẬT CÁ NHÂN</p>
          <h3 style={{ margin: '6px 0 4px', fontSize: 17, fontWeight: 800, color: '#0f172a' }}>
            @{me?.username || 'admin'}
          </h3>
          <p style={{ margin: 0, fontSize: 12.5, color: '#64748b', lineHeight: 1.5 }}>
            {me?.profile?.fullName || 'Quản trị Tổng Hệ thống (Đa trường)'}
          </p>

          <div className="hn-summary-list">
            <div className="hn-summary-row">
              <span>Vai trò hệ thống</span>
              <strong>SuperAdmin Nền tảng</strong>
            </div>
            <div className="hn-summary-row">
              <span>Gmail cá nhân</span>
              <strong style={{ color: me?.email ? '#0f172a' : '#b45309', wordBreak: 'break-all' }}>
                {me?.email || 'Chưa khai báo'}
              </strong>
            </div>
            <div className="hn-summary-row">
              <span>Bảo vệ 2 lớp (2FA)</span>
              <strong style={{ color: twoFactorEnabled ? '#15803d' : '#b45309' }}>
                {twoFactorEnabled ? 'Đang BẬT' : 'Đang TẮT'}
              </strong>
            </div>
            <div className="hn-summary-row">
              <span>Kênh nhận mã 2FA</span>
              <strong>
                {!twoFactorEnabled
                  ? '—'
                  : activeMethod === 'email'
                    ? 'Gmail (Mã 6 số)'
                    : 'Authenticator (QR)'}
              </strong>
            </div>
            <div className="hn-summary-row">
              <span>Máy chủ Gmail Hệ thống</span>
              <strong style={{ color: isSystemSmtpReady ? '#15803d' : '#b45309' }}>
                {isSystemSmtpReady ? 'Sẵn sàng gửi' : 'Chưa bật'}
              </strong>
            </div>
          </div>
        </div>

        {onNavigateSection && (
          <div className="hn-summary-card" style={{ background: '#FFFDF7', borderColor: '#DFD3B6' }}>
            <p className="card-kicker">CHUYỂN NHANH KHÔNG GIAN</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
              <button
                type="button"
                data-no-progress="true"
                onClick={() => onNavigateSection('settings')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 12px',
                  borderRadius: 11,
                  background: '#FAF3DF',
                  border: '1px solid #DFD3B6',
                  fontSize: 13,
                  fontWeight: 700,
                  color: '#0f172a',
                  cursor: 'pointer'
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Icon name="settings" size={15} /> Cấu hình chung Hệ thống &amp; Gmail SMTP
                </span>
                <Icon name="chevronRight" size={15} />
              </button>
              <button
                type="button"
                data-no-progress="true"
                onClick={() => onNavigateSection('overview')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 12px',
                  borderRadius: 11,
                  background: '#FAF3DF',
                  border: '1px solid #DFD3B6',
                  fontSize: 13,
                  fontWeight: 700,
                  color: '#0f172a',
                  cursor: 'pointer'
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Icon name="chart" size={15} /> Tổng quan Hệ thống Đa Trường
                </span>
                <Icon name="chevronRight" size={15} />
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

