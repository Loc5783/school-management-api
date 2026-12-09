import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import ManualTimekeepingPanel from '../components/ManualTimekeepingPanel';
import StaffLeaveRequestPanel from '../components/StaffLeaveRequestPanel';
import PersonalSchedulePanel from '../components/PersonalSchedulePanel';
import {
  changeMyAccountPassword,
  getMyPersonalProfile,
  updateMyPersonalProfile
} from '../api/profile';
import { getMyPayroll } from '../api/hr';
import { getMyTimekeeping, manualCheckIn, manualCheckOut } from '../api/timekeeping';
import { clearAuthSession, getStoredTenant, getStoredUser } from '../utils/storage';
import { isTenantModuleEnabled } from '../utils/tenantModules';
import { getUserRoleBadgeLabel, POSITION_LABELS } from '../utils/roleWorkspaceConfig';
import {
  BANK_OPTIONS,
  DEGREE_OPTIONS,
  ETHNICITY_OPTIONS,
  FAMILY_RELATION_OPTIONS,
  ID_CARD_ISSUE_PLACE_OPTIONS,
  formatDegreeLabel,
  formatFamilyRelationLabel,
  formatIdCardIssuePlaceLabel,
  getDepartmentLabel
} from '../utils/preschoolOptions';
import './PersonalProfile.css';

const GENDER_LABELS = {
  male: 'Nam',
  female: 'Nữ',
  other: 'Khác',
  '': 'Chưa cập nhật'
};

const MARITAL_LABELS = {
  single: 'Độc thân',
  married: 'Đã kết hôn',
  other: 'Khác',
  '': 'Chưa cập nhật'
};

const CONTRACT_TYPE_LABELS = {
  probation: 'Hợp đồng Thử việc',
  fixed_1_year: 'Hợp đồng Xác định thời hạn 1 năm',
  fixed_3_year: 'Hợp đồng Xác định thời hạn 3 năm',
  indefinite: 'Hợp đồng Không xác định thời hạn'
};

const PAYROLL_STATUS_LABELS = {
  draft: 'Bản nháp',
  reviewed: 'Đã rà soát',
  confirmed: 'Đã xác nhận',
  paid: 'Đã chi trả'
};

import { getVietnamToday, toVietnamDateInput } from '../utils/dateHelpers';

const VALID_TABS = ['overview', 'timekeeping', 'leave', 'schedule', 'family', 'payroll', 'security'];

const formatClockVN = (val) =>
  val
    ? new Date(val).toLocaleTimeString('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        hour: '2-digit',
        minute: '2-digit'
      })
    : '—';

const formatMoney = (val) => `${new Intl.NumberFormat('vi-VN').format(Math.round(Number(val) || 0))} đ`;

const toInputDate = (val) => toVietnamDateInput(val);

const formatDisplayDate = (val) => {
  if (!val) return 'Chưa cập nhật';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return 'Chưa cập nhật';
  return d.toLocaleDateString('vi-VN');
};

const calculateAge = (birthDateStr) => {
  if (!birthDateStr) return null;
  const b = new Date(birthDateStr);
  if (Number.isNaN(b.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - b.getFullYear();
  const m = now.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < b.getDate())) {
    age -= 1;
  }
  return age >= 0 && age <= 100 ? age : null;
};

/**
 * Trang Hồ sơ Cá nhân & Cài đặt Tài khoản (`/profile` & `/staff-settings`).
 *
 * Tập hợp đầy đủ thông tin của tài khoản đang đăng nhập thành 4 tab gọn gàng:
 * 1. Thông tin cá nhân, liên hệ & định danh CCCD (HR tùy chỉnh pháp lý; Admin/HR sửa trực tiếp).
 * 2. Gia đình & người liên hệ khẩn cấp.
 * 3. Công tác, hợp đồng, tài khoản nhận lương & xem phiếu lương cá nhân từng tháng.
 * 4. Đổi mật khẩu & bảo mật phiên đăng nhập.
 */
export default function PersonalProfile({ defaultTab = 'overview' }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const storedUser = getStoredUser() || {};
  const tenant = getStoredTenant() || {};
  const hasHrModule = isTenantModuleEnabled('hr', tenant);
  const hasTimekeepingModule = isTenantModuleEnabled('timekeeping', tenant);
  const availableTabs = VALID_TABS.filter((t) => {
    if ((t === 'payroll' || t === 'leave' || t === 'schedule') && !hasHrModule) return false;
    if (t === 'timekeeping' && !hasTimekeepingModule) return false;
    return true;
  });

  const rawTab = searchParams.get('tab');
  const activeTab = availableTabs.includes(rawTab)
    ? rawTab
    : availableTabs.includes(defaultTab)
      ? defaultTab
      : 'overview';

  const [loading, setLoading] = useState(true);
  const [profileData, setProfileData] = useState(null);
  const [loadError, setLoadError] = useState('');

  // Form chỉnh sửa hồ sơ cá nhân, gia đình, pháp lý & ngân hàng
  const [form, setForm] = useState({
    fullName: '',
    gender: '',
    birthDate: '',
    ethnicity: 'Kinh',
    phone: '',
    email: '',
    address: '',
    hometown: '',
    idCard: '',
    idCardIssueDate: '',
    idCardIssuePlace: '',
    taxCode: '',
    socialInsuranceNumber: '',
    degree: '',
    major: '',
    graduationYear: '',
    maritalStatus: '',
    spouseName: '',
    spousePhone: '',
    childrenCount: 0,
    emergencyContactName: '',
    emergencyContactRelation: '',
    emergencyContactPhone: '',
    familyNote: '',
    bankName: '',
    accountNumber: '',
    accountHolder: ''
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const savingProfileLockRef = useRef(false);
  const [profileNotice, setProfileNotice] = useState(null);

  // Tra cứu phiếu lương theo kỳ trong Tab Xem Lương
  const now = new Date();
  const [payrollPeriod, setPayrollPeriod] = useState({
    month: now.getMonth() + 1,
    year: now.getFullYear()
  });
  const [payrollDetail, setPayrollDetail] = useState(null);
  const [loadingPayroll, setLoadingPayroll] = useState(false);
  const [payrollError, setPayrollError] = useState('');

  // Đổi mật khẩu trong Tab Bảo mật
  const [pwdForm, setPwdForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [showPwd, setShowPwd] = useState({ current: false, next: false, confirm: false });
  const [savingPwd, setSavingPwd] = useState(false);
  const savingPwdLockRef = useRef(false);
  const [pwdError, setPwdError] = useState('');

  // Tiện ích Chấm công cá nhân trong ngày (Vào ca / Ra ca Web 1 chạm)
  const [todayRecord, setTodayRecord] = useState(null);
  const [myTimekeepingCode, setMyTimekeepingCode] = useState('');
  const [punching, setPunching] = useState(false);
  const [selfPunchNotice, setSelfPunchNotice] = useState(null);
  const [timekeepingRefreshTick, setTimekeepingRefreshTick] = useState(0);

  const loadMyTodayTimekeeping = useCallback(async () => {
    if (!hasTimekeepingModule) return;
    try {
      const res = await getMyTimekeeping();
      const records = res.data?.data?.records || [];
      const code = res.data?.data?.employeeCode || getStoredUser()?.employeeInfo?.employeeId || '';
      setMyTimekeepingCode(code);
      const todayKey = getVietnamToday();
      const found = records.find((r) => toVietnamDateInput(r.workDate) === todayKey) || null;
      setTodayRecord(found);
    } catch {
      // Giữ im lặng nếu tài khoản chưa có hồ sơ công
    }
  }, [hasTimekeepingModule]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadMyTodayTimekeeping();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadMyTodayTimekeeping, timekeepingRefreshTick]);

  const handlePersonalCheckIn = async () => {
    setPunching(true);
    setSelfPunchNotice(null);
    try {
      const res = await manualCheckIn('Chấm công vào ca từ Hồ sơ cá nhân');
      setSelfPunchNotice({
        type: res.data?.alreadyCheckedIn ? 'info' : 'success',
        text: res.data?.message || 'Đã ghi nhận giờ vào ca hôm nay.'
      });
      await loadMyTodayTimekeeping();
      setTimekeepingRefreshTick((n) => n + 1);
    } catch (err) {
      setSelfPunchNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể chấm công vào ca lúc này.'
      });
    } finally {
      setPunching(false);
    }
  };

  const handlePersonalCheckOut = async () => {
    setPunching(true);
    setSelfPunchNotice(null);
    try {
      const res = await manualCheckOut('Chấm công ra ca từ Hồ sơ cá nhân');
      setSelfPunchNotice({
        type: 'success',
        text: res.data?.message || 'Đã ghi nhận giờ ra ca và chốt công hôm nay.'
      });
      await loadMyTodayTimekeeping();
      setTimekeepingRefreshTick((n) => n + 1);
    } catch (err) {
      setSelfPunchNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể chấm công ra ca lúc này.'
      });
    } finally {
      setPunching(false);
    }
  };

  const hydrateFormFromData = useCallback((payload) => {
    const p = payload?.personal || {};
    const fam = p.familyInfo || {};
    const emp = payload?.employee || null;
    const qual = emp?.qualification || {};
    const bank = emp?.salarySummary?.bankAccount || {};

    setForm({
      fullName: p.fullName || '',
      gender: p.gender || '',
      birthDate: toInputDate(p.birthDate),
      ethnicity: p.ethnicity || 'Kinh',
      phone: p.phone || '',
      email: p.email || '',
      address: p.address || '',
      hometown: p.hometown || '',
      idCard: p.idCard || '',
      idCardIssueDate: toInputDate(p.idCardIssueDate),
      idCardIssuePlace: p.idCardIssuePlace || '',
      taxCode: p.taxCode || '',
      socialInsuranceNumber: p.socialInsuranceNumber || '',
      degree: qual.degree || '',
      major: qual.major || '',
      graduationYear: qual.graduationYear || '',
      maritalStatus: fam.maritalStatus || '',
      spouseName: fam.spouseName || '',
      spousePhone: fam.spousePhone || '',
      childrenCount: fam.childrenCount ?? 0,
      emergencyContactName: fam.emergencyContactName || '',
      emergencyContactRelation: fam.emergencyContactRelation || '',
      emergencyContactPhone: fam.emergencyContactPhone || '',
      familyNote: fam.familyNote || '',
      bankName: bank.bankName || '',
      accountNumber: bank.accountNumber || '',
      accountHolder: bank.accountHolder || ''
    });
  }, []);

  const fetchProfile = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await getMyPersonalProfile();
      const data = res.data?.data || null;
      setProfileData(data);
      if (data) {
        hydrateFormFromData(data);
        if (Array.isArray(data.recentPayrolls) && data.recentPayrolls.length > 0) {
          const latest = data.recentPayrolls[0];
          setPayrollPeriod({ month: latest.month, year: latest.year });
        }
      }
    } catch (err) {
      setLoadError(err.response?.data?.message || 'Không thể tải thông tin hồ sơ cá nhân.');
    } finally {
      setLoading(false);
    }
  }, [hydrateFormFromData]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchProfile();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchProfile]);

  const loadSelectedPayslip = useCallback(async (month, year, hasEmployee) => {
    if (!hasEmployee) {
      setPayrollDetail(null);
      return;
    }
    setLoadingPayroll(true);
    setPayrollError('');
    try {
      const res = await getMyPayroll({ month, year });
      setPayrollDetail(res.data?.data?.payroll || null);
    } catch (err) {
      setPayrollDetail(null);
      setPayrollError(err.response?.data?.message || 'Không thể tải phiếu lương kỳ này.');
    } finally {
      setLoadingPayroll(false);
    }
  }, []);

  useEffect(() => {
    if (!hasHrModule || activeTab !== 'payroll' || !profileData) return undefined;
    const timer = window.setTimeout(() => {
      void loadSelectedPayslip(payrollPeriod.month, payrollPeriod.year, Boolean(profileData.employee));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [hasHrModule, activeTab, payrollPeriod.month, payrollPeriod.year, profileData, loadSelectedPayslip]);

  const switchTab = (nextTab) => {
    setProfileNotice(null);
    setSearchParams({ tab: nextTab });
  };

  const handleSaveProfile = async (event) => {
    event.preventDefault();
    if (savingProfileLockRef.current || savingProfile) return;
    savingProfileLockRef.current = true;
    setSavingProfile(true);
    setProfileNotice(null);

    try {
      const payload = {
        fullName: form.fullName.trim(),
        gender: form.gender,
        birthDate: form.birthDate || null,
        ethnicity: form.ethnicity.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        address: form.address.trim(),
        hometown: form.hometown.trim(),
        idCard: form.idCard.trim(),
        idCardIssueDate: form.idCardIssueDate || null,
        idCardIssuePlace: form.idCardIssuePlace.trim(),
        taxCode: form.taxCode.trim(),
        socialInsuranceNumber: form.socialInsuranceNumber.trim(),
        qualification: {
          degree: form.degree.trim(),
          major: form.major.trim(),
          graduationYear: form.graduationYear ? Number(form.graduationYear) : null
        },
        familyInfo: {
          maritalStatus: form.maritalStatus,
          spouseName: form.spouseName.trim(),
          spousePhone: form.spousePhone.trim(),
          childrenCount: Number(form.childrenCount || 0),
          emergencyContactName: form.emergencyContactName.trim(),
          emergencyContactRelation: form.emergencyContactRelation.trim(),
          emergencyContactPhone: form.emergencyContactPhone.trim(),
          familyNote: form.familyNote.trim()
        },
        bankAccount: {
          bankName: form.bankName.trim(),
          accountNumber: form.accountNumber.trim(),
          accountHolder: form.accountHolder.trim().toUpperCase()
        }
      };

      const res = await updateMyPersonalProfile(payload);
      const updated = res.data?.data;
      if (updated) {
        setProfileData(updated);
        hydrateFormFromData(updated);
        if (updated.user) {
          const mergedStored = { ...getStoredUser(), ...updated.user };
          localStorage.setItem('user', JSON.stringify(mergedStored));
          window.dispatchEvent(new Event('user-updated'));
        }
      }
      setProfileNotice({
        type: 'success',
        text: res.data?.message || 'Đã cập nhật hồ sơ cá nhân thành công!'
      });
    } catch (err) {
      setProfileNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể lưu hồ sơ cá nhân. Vui lòng kiểm tra lại dữ liệu.'
      });
    } finally {
      savingProfileLockRef.current = false;
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (event) => {
    event.preventDefault();
    if (savingPwdLockRef.current || savingPwd) return;
    setPwdError('');

    if (pwdForm.newPassword.length < 8) {
      setPwdError('Mật khẩu mới cần có ít nhất 8 ký tự để đảm bảo an toàn.');
      return;
    }
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      setPwdError('Mật khẩu xác nhận chưa trùng khớp với mật khẩu mới.');
      return;
    }

    savingPwdLockRef.current = true;
    setSavingPwd(true);
    try {
      await changeMyAccountPassword({
        currentPassword: pwdForm.currentPassword,
        newPassword: pwdForm.newPassword
      });
      clearAuthSession();
      navigate('/login', { replace: true });
    } catch (err) {
      setPwdError(
        err.response?.data?.message || 'Không thể đổi mật khẩu. Vui lòng kiểm tra lại mật khẩu hiện tại.'
      );
    } finally {
      savingPwdLockRef.current = false;
      setSavingPwd(false);
    }
  };

  const currentUser = profileData?.user || storedUser;
  const employee = profileData?.employee || null;
  const canEditLegal = Boolean(profileData?.permissions?.canSelfEditLegalHrFields);
  const isAdmin = currentUser?.role === 'admin';
  const isHr = currentUser?.role === 'hr';
  const roleBadgeLabel = getUserRoleBadgeLabel(currentUser);
  const positionLabel = employee?.position
    ? POSITION_LABELS[employee.position] || roleBadgeLabel
    : roleBadgeLabel;

  const completenessPercent = useMemo(() => {
    const checks = [
      Boolean(form.fullName?.trim()),
      Boolean(form.birthDate),
      Boolean(form.gender),
      Boolean(form.phone?.trim()),
      Boolean(form.email?.trim()),
      Boolean(form.address?.trim()),
      Boolean(form.idCard?.trim()),
      Boolean(form.emergencyContactName?.trim() && form.emergencyContactPhone?.trim())
    ];
    const done = checks.filter(Boolean).length;
    return Math.round((done / checks.length) * 100);
  }, [form]);

  const computedAge = calculateAge(form.birthDate);
  const hasCheckedInToday = Boolean(todayRecord?.checkInTime);
  const hasCheckedOutToday = Boolean(todayRecord?.checkOutTime);

  return (
    <AppShell
      title="Hồ sơ & Tiện ích Cá nhân"
      subtitle="Quản lý hồ sơ định danh, chấm công & đơn công bù, nghỉ phép, lịch phân công, lương tháng và bảo mật tài khoản."
      actions={
        <div className="toolbar-buttons">
          <button
            type="button"
            className="button button-secondary"
            onClick={fetchProfile}
            disabled={loading}
          >
            <Icon name="refresh" size={15} /> {loading ? 'Đang tải...' : 'Làm mới hồ sơ'}
          </button>
          {(isAdmin || isHr) && hasHrModule && (
            <Link className="button button-primary" to="/hr">
              <Icon name="users" size={15} /> Quản lý Hồ sơ Nhân sự Trường
            </Link>
          )}
        </div>
      }
    >
      {loadError && (
        <div className="form-error" role="alert" style={{ marginBottom: 16 }}>
          <Icon name="alertCircle" size={16} />
          <span style={{ marginLeft: 6 }}>{loadError}</span>
        </div>
      )}

      {/* THẺ ĐỊNH DANH TỔNG QUAN (HERO HEADER) */}
      <section className="hn-profile-hero-card">
        <div className="hn-profile-hero-left">
          <span className="hn-profile-avatar-xl">
            {(form.fullName || currentUser?.username || 'U').trim().charAt(0).toUpperCase()}
          </span>
          <div className="hn-profile-hero-meta">
            <h2>
              <span>{form.fullName || currentUser?.profile?.fullName || `@${currentUser?.username}`}</span>
              <span className={`hn-profile-tag ${employee?.status === 'resigned' ? 'danger' : employee?.status === 'on_leave' ? 'amber' : 'emerald'}`}>
                ● {employee?.status === 'resigned' ? 'Đã nghỉ việc' : employee?.status === 'on_leave' ? 'Đang nghỉ phép' : 'Đang hoạt động'}
              </span>
            </h2>
            <div className="hn-profile-badges-row">
              <span className="hn-profile-tag primary">
                <Icon name="shield" size={13} /> {positionLabel}
              </span>
              <span className="hn-profile-tag">@{currentUser?.username || '—'}</span>
              {employee?.employeeCode && (
                <span className="hn-profile-tag">Mã NV: {employee.employeeCode}</span>
              )}
              <span className="hn-profile-tag">
                {tenant?.name || tenant?.code || 'Hệ thống Kindexa'}
                {employee?.campus ? ` · ${employee.campus}` : ''}
              </span>
              {(profileData?.assignedClassrooms || []).map((cls) => (
                <span key={cls._id} className="hn-profile-tag amber">
                  Phụ trách: {cls.name}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          {hasTimekeepingModule && (
            <button
              type="button"
              data-no-progress="true"
              className="hn-profile-shift-quick-pill"
              onClick={() => switchTab('timekeeping')}
              title="Mở tiện ích Chấm công Vào ca / Ra ca & Lịch sử công của bạn"
            >
              <span className={`hn-profile-shift-dot ${hasCheckedInToday ? (hasCheckedOutToday ? 'done' : 'working') : 'idle'}`} />
              <div>
                <small>CA LÀM VIỆC HÔM NAY</small>
                <strong>
                  {hasCheckedInToday && hasCheckedOutToday
                    ? `Đã chốt ca (${formatClockVN(todayRecord?.checkInTime)} – ${formatClockVN(todayRecord?.checkOutTime)})`
                    : hasCheckedInToday
                      ? `Đang trong ca (Vào ${formatClockVN(todayRecord?.checkInTime)})`
                      : 'Chưa chấm công · Bấm để Vào ca'}
                </strong>
              </div>
              <Icon name="chevronRight" size={15} />
            </button>
          )}

          <div className="hn-profile-completeness-box">
            <div className="hn-profile-completeness-head">
              <span>Mức độ hoàn thiện hồ sơ</span>
              <strong>{completenessPercent}%</strong>
            </div>
            <div className="hn-profile-progress-track">
              <div className="hn-profile-progress-fill" style={{ width: `${completenessPercent}%` }} />
            </div>
          </div>
        </div>
      </section>

      {/* THANH CHUYỂN TAB RÕ RÀNG GỒM ĐẦY ĐỦ TIỆN ÍCH CÁ NHÂN */}
      <nav className="hn-profile-tabs-bar" aria-label="Các mục hồ sơ và tiện ích cá nhân">
        <button
          type="button"
          data-no-progress="true"
          className={`hn-profile-tab-btn ${activeTab === 'overview' ? 'active' : ''}`}
          onClick={() => switchTab('overview')}
        >
          <Icon name="users" size={16} />
          <span>Thông tin &amp; CCCD</span>
        </button>
        {hasTimekeepingModule && (
          <button
            type="button"
            data-no-progress="true"
            className={`hn-profile-tab-btn ${activeTab === 'timekeeping' ? 'active' : ''}`}
            onClick={() => switchTab('timekeeping')}
          >
            <Icon name="clock" size={16} />
            <span>Chấm công &amp; Bù công</span>
          </button>
        )}
        {hasHrModule && (
          <button
            type="button"
            data-no-progress="true"
            className={`hn-profile-tab-btn ${activeTab === 'leave' ? 'active' : ''}`}
            onClick={() => switchTab('leave')}
          >
            <Icon name="calendar" size={16} />
            <span>Nghỉ phép cá nhân</span>
          </button>
        )}
        {hasHrModule && (
          <button
            type="button"
            data-no-progress="true"
            className={`hn-profile-tab-btn ${activeTab === 'schedule' ? 'active' : ''}`}
            onClick={() => switchTab('schedule')}
          >
            <Icon name="attendance" size={16} />
            <span>Lịch phân công</span>
          </button>
        )}
        <button
          type="button"
          data-no-progress="true"
          className={`hn-profile-tab-btn ${activeTab === 'family' ? 'active' : ''}`}
          onClick={() => switchTab('family')}
        >
          <Icon name="heart" size={16} />
          <span>Gia đình &amp; Khẩn cấp</span>
        </button>
        {hasHrModule && (
          <button
            type="button"
            data-no-progress="true"
            className={`hn-profile-tab-btn ${activeTab === 'payroll' ? 'active' : ''}`}
            onClick={() => switchTab('payroll')}
          >
            <Icon name="money" size={16} />
            <span>Lương &amp; Hợp đồng</span>
          </button>
        )}
        <button
          type="button"
          data-no-progress="true"
          className={`hn-profile-tab-btn ${activeTab === 'security' ? 'active' : ''}`}
          onClick={() => switchTab('security')}
        >
          <Icon name="lock" size={16} />
          <span>Mật khẩu &amp; Bảo mật</span>
        </button>
      </nav>

      {profileNotice && activeTab !== 'security' && (
        <div
          className={profileNotice.type === 'error' ? 'form-error' : 'timekeeping-notice success'}
          role="status"
          style={{ marginBottom: 18 }}
        >
          <Icon name={profileNotice.type === 'error' ? 'alertCircle' : 'check'} size={16} />
          <span style={{ marginLeft: 6 }}>{profileNotice.text}</span>
        </div>
      )}

      {loading ? (
        <div className="content-card inline-loader" style={{ padding: '44px 0' }}>
          <span className="loading-orb" /> Đang tải dữ liệu hồ sơ cá nhân...
        </div>
      ) : (
        <>
          {/* =================================================================
              TAB 1: THÔNG TIN CÁ NHÂN, LIÊN HỆ & ĐỊNH DANH CCCD
             ================================================================= */}
          {activeTab === 'overview' && (
            <div className="hn-campus-settings-layout">
              <form className="hn-campus-settings-form" autoComplete="off" onSubmit={handleSaveProfile}>
                <section className="hn-form-section-card">
                  <div className="hn-section-head">
                    <span className="hn-section-icon blue">
                      <Icon name="users" size={20} />
                    </span>
                    <div>
                      <h3>Thông tin Cá nhân &amp; Liên hệ</h3>
                      <p>
                        Cập nhật họ tên, ngày tháng năm sinh, số điện thoại, email và địa chỉ cư trú để nhà trường liên lạc thuận tiện.
                      </p>
                    </div>
                  </div>

                  <div className="hn-fields-stack">
                    <div className="hn-grid-2">
                      <div className="hn-field">
                        <label className="hn-field-label" htmlFor="pf-fullname">
                          Họ và tên đầy đủ <span className="hn-field-req">*</span>
                        </label>
                        <input
                          id="pf-fullname"
                          required
                          maxLength={120}
                          placeholder="VD: Nguyễn Thị Minh Phương"
                          value={form.fullName}
                          onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                        />
                      </div>

                      <div className="hn-field">
                        <label className="hn-field-label" htmlFor="pf-birthdate">
                          Ngày tháng năm sinh {computedAge != null ? `(${computedAge} tuổi)` : ''}
                        </label>
                        <input
                          id="pf-birthdate"
                          type="date"
                          value={form.birthDate}
                          onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                        />
                      </div>
                    </div>

                    <div className="hn-grid-2">
                      <div className="hn-field">
                        <label className="hn-field-label" htmlFor="pf-gender">
                          Giới tính
                        </label>
                        <select
                          id="pf-gender"
                          value={form.gender}
                          onChange={(e) => setForm({ ...form, gender: e.target.value })}
                        >
                          <option value="">-- Chọn giới tính --</option>
                          <option value="female">Nữ</option>
                          <option value="male">Nam</option>
                          <option value="other">Khác</option>
                        </select>
                      </div>

                      <div className="hn-field">
                        <label className="hn-field-label" htmlFor="pf-ethnicity">
                          Dân tộc
                        </label>
                        <select
                          id="pf-ethnicity"
                          value={form.ethnicity || 'Kinh'}
                          onChange={(e) => setForm({ ...form, ethnicity: e.target.value })}
                        >
                          {ETHNICITY_OPTIONS.map((eth) => (
                            <option key={eth} value={eth}>
                              {eth}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="hn-grid-2">
                      <div className="hn-field">
                        <label className="hn-field-label" htmlFor="pf-phone">
                          Số điện thoại di động
                        </label>
                        <input
                          id="pf-phone"
                          type="tel"
                          placeholder="VD: 0912 345 678"
                          value={form.phone}
                          onChange={(e) => setForm({ ...form, phone: e.target.value })}
                        />
                      </div>

                      <div className="hn-field">
                        <label className="hn-field-label" htmlFor="pf-email">
                          Email cá nhân / công vụ
                        </label>
                        <input
                          id="pf-email"
                          type="email"
                          placeholder="ten.nhanvien@truong.edu.vn"
                          value={form.email}
                          onChange={(e) => setForm({ ...form, email: e.target.value })}
                        />
                      </div>
                    </div>

                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="pf-address">
                        Nơi ở hiện tại (Địa chỉ liên hệ)
                      </label>
                      <input
                        id="pf-address"
                        maxLength={300}
                        placeholder="Số nhà, ngõ/đường, phường/xã, quận/huyện, tỉnh/thành phố"
                        value={form.address}
                        onChange={(e) => setForm({ ...form, address: e.target.value })}
                      />
                    </div>

                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="pf-hometown">
                        Quê quán / Địa chỉ thường trú
                      </label>
                      <input
                        id="pf-hometown"
                        maxLength={200}
                        placeholder="Ghi theo căn cước công dân"
                        value={form.hometown}
                        onChange={(e) => setForm({ ...form, hometown: e.target.value })}
                      />
                    </div>
                  </div>
                </section>

                {/* KHỐI ĐỊNH DANH CCCD, BẢO HIỂM & BẰNG CẤP */}
                <section className="hn-form-section-card">
                  <div className="hn-section-head">
                    <span className="hn-section-icon purple">
                      <Icon name="card" size={20} />
                    </span>
                    <div>
                      <h3>Định danh CCCD, Bảo hiểm &amp; Trình độ Chuyên môn</h3>
                      <p>
                        {canEditLegal
                          ? 'Bạn có quyền Quản trị / Nhân sự (HR) nên có thể chỉnh sửa trực tiếp các thông tin pháp lý này.'
                          : 'Thông tin pháp lý do bộ phận Nhân sự (HR) xác thực để phục vụ hồ sơ lao động, bảo hiểm xã hội và thuế TNCN.'}
                      </p>
                    </div>
                  </div>

                  {canEditLegal ? (
                    <div className="hn-fields-stack">
                      <div className="hn-grid-2">
                        <div className="hn-field">
                          <label className="hn-field-label" htmlFor="pf-idcard">
                            Số Căn cước công dân (CCCD 12 số)
                          </label>
                          <input
                            id="pf-idcard"
                            maxLength={15}
                            placeholder="VD: 001095012345"
                            value={form.idCard}
                            onChange={(e) => setForm({ ...form, idCard: e.target.value })}
                          />
                        </div>

                        <div className="hn-field">
                          <label className="hn-field-label" htmlFor="pf-idcard-date">
                            Ngày cấp CCCD
                          </label>
                          <input
                            id="pf-idcard-date"
                            type="date"
                            value={form.idCardIssueDate}
                            onChange={(e) => setForm({ ...form, idCardIssueDate: e.target.value })}
                          />
                        </div>
                      </div>

                      <div className="hn-field">
                        <label className="hn-field-label" htmlFor="pf-idcard-place">
                          Nơi cấp CCCD
                        </label>
                        <select
                          id="pf-idcard-place"
                          value={form.idCardIssuePlace}
                          onChange={(e) => setForm({ ...form, idCardIssuePlace: e.target.value })}
                        >
                          {ID_CARD_ISSUE_PLACE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {employee && (
                        <>
                          <div className="hn-grid-2">
                            <div className="hn-field">
                              <label className="hn-field-label" htmlFor="pf-bhxh">
                                Mã số Bảo hiểm xã hội (BHXH)
                              </label>
                              <input
                                id="pf-bhxh"
                                maxLength={30}
                                placeholder="VD: 0123456789"
                                value={form.socialInsuranceNumber}
                                onChange={(e) =>
                                  setForm({ ...form, socialInsuranceNumber: e.target.value })
                                }
                              />
                            </div>

                            <div className="hn-field">
                              <label className="hn-field-label" htmlFor="pf-tax">
                                Mã số thuế TNCN
                              </label>
                              <input
                                id="pf-tax"
                                maxLength={30}
                                placeholder="VD: 8012345678"
                                value={form.taxCode}
                                onChange={(e) => setForm({ ...form, taxCode: e.target.value })}
                              />
                            </div>
                          </div>

                          <div className="hn-grid-2">
                            <div className="hn-field">
                              <label className="hn-field-label" htmlFor="pf-degree">
                                Trình độ / Bằng cấp chuyên môn
                              </label>
                              <select
                                id="pf-degree"
                                value={form.degree}
                                onChange={(e) => setForm({ ...form, degree: e.target.value })}
                              >
                                {DEGREE_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="hn-field">
                              <label className="hn-field-label" htmlFor="pf-major">
                                Chuyên ngành đào tạo &amp; Năm tốt nghiệp
                              </label>
                              <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: 8 }}>
                                <input
                                  id="pf-major"
                                  placeholder="Giáo dục Mầm non"
                                  value={form.major}
                                  onChange={(e) => setForm({ ...form, major: e.target.value })}
                                />
                                <input
                                  type="number"
                                  min={1970}
                                  max={2100}
                                  placeholder="Năm TN"
                                  value={form.graduationYear}
                                  onChange={(e) =>
                                    setForm({ ...form, graduationYear: e.target.value })
                                  }
                                />
                              </div>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="hn-hr-governed-banner">
                        <Icon name="shield" size={17} />
                        <span>
                          Khi cần bổ sung hoặc đính chính <strong>Số CCCD, Mã số BHXH, Mã số thuế hoặc Bằng cấp chuyên môn</strong>, vui lòng báo với bộ phận <strong>Nhân sự (HR)</strong> của trường để đối chiếu chứng từ gốc và cập nhật.
                        </span>
                      </div>

                      <div className="hn-readonly-info-grid">
                        <div className="hn-readonly-info-item">
                          <small>Số CCCD / Định danh</small>
                          <strong>{form.idCard || 'Chưa cập nhật (Liên hệ HR)'}</strong>
                        </div>
                        <div className="hn-readonly-info-item">
                          <small>Ngày cấp &amp; Nơi cấp CCCD</small>
                          <strong>
                            {form.idCardIssueDate ? formatDisplayDate(form.idCardIssueDate) : '—'}
                            {form.idCardIssuePlace ? ` · ${formatIdCardIssuePlaceLabel(form.idCardIssuePlace)}` : ''}
                          </strong>
                        </div>
                        <div className="hn-readonly-info-item">
                          <small>Mã số BHXH</small>
                          <strong>{form.socialInsuranceNumber || 'Chưa cập nhật'}</strong>
                        </div>
                        <div className="hn-readonly-info-item">
                          <small>Mã số thuế TNCN</small>
                          <strong>{form.taxCode || 'Chưa cập nhật'}</strong>
                        </div>
                        <div className="hn-readonly-info-item">
                          <small>Trình độ &amp; Chuyên ngành</small>
                          <strong>
                            {formatDegreeLabel(form.degree) || 'Chưa cập nhật'}
                            {form.major ? ` (${form.major})` : ''}
                            {form.graduationYear ? ` · ${form.graduationYear}` : ''}
                          </strong>
                        </div>
                      </div>
                    </>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
                    <button
                      type="submit"
                      className="button button-primary"
                      disabled={savingProfile}
                      aria-busy={savingProfile}
                    >
                      <Icon name="check" size={16} />
                      <span>{savingProfile ? 'Đang lưu hồ sơ...' : 'Lưu thông tin cá nhân'}</span>
                    </button>
                  </div>
                </section>
              </form>

              {/* CỘT PHẢI: TÓM TẮT CÔNG VỤ & ĐỊNH DANH */}
              <aside className="hn-settings-summary-aside">
                <div className="hn-summary-card">
                  <p className="card-kicker" style={{ color: '#237B3D' }}>THẺ NHÂN SỰ ĐIỆN TỬ</p>
                  <h3 style={{ margin: '4px 0 4px', fontSize: 16, fontWeight: 800, color: '#0f172a' }}>
                    {form.fullName || `@${currentUser?.username}`}
                  </h3>
                  <p style={{ margin: 0, fontSize: 12.2, color: '#64748b', lineHeight: 1.45 }}>
                    Dữ liệu đồng bộ trực tiếp với tài khoản và phân hệ Nhân sự của trường.
                  </p>

                  <div className="hn-summary-list">
                    <div className="hn-summary-row">
                      <span>Chức vụ / Vai trò</span>
                      <strong style={{ color: '#1B6B32' }}>{positionLabel}</strong>
                    </div>
                    <div className="hn-summary-row">
                      <span>Mã nhân sự / Chấm công</span>
                      <strong>{employee?.employeeCode || currentUser?.employeeInfo?.employeeId || '—'}</strong>
                    </div>
                    <div className="hn-summary-row">
                      <span>Phân hiệu công tác</span>
                      <strong>{employee?.campus || 'Cơ sở chính'}</strong>
                    </div>
                    {(employee?.departmentCode || employee?.departmentName) && (
                      <div className="hn-summary-row">
                        <span>Tổ / Bộ phận</span>
                        <strong>{getDepartmentLabel(employee?.departmentCode || employee?.departmentName, employee?.position)}</strong>
                      </div>
                    )}
                    <div className="hn-summary-row">
                      <span>Ngày sinh &amp; Giới tính</span>
                      <strong>
                        {form.birthDate ? formatDisplayDate(form.birthDate) : '—'} · {GENDER_LABELS[form.gender] || '—'}
                      </strong>
                    </div>
                    <div className="hn-summary-row">
                      <span>Ngày vào trường</span>
                      <strong>{employee?.startDate ? formatDisplayDate(employee.startDate) : '—'}</strong>
                    </div>
                    <div className="hn-summary-row">
                      <span>Đăng nhập gần nhất</span>
                      <strong>
                        {currentUser?.lastLogin
                          ? new Date(currentUser.lastLogin).toLocaleString('vi-VN', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit'
                            })
                          : 'Phiên hiện tại'}
                      </strong>
                    </div>
                  </div>
                </div>
              </aside>
            </div>
          )}

          {/* =================================================================
              TAB 2: GIA ĐÌNH & NGƯỜI LIÊN HỆ KHẨN CẤP
             ================================================================= */}
          {activeTab === 'family' && (
            <div className="hn-campus-settings-layout">
              <form className="hn-campus-settings-form" autoComplete="off" onSubmit={handleSaveProfile}>
                <section className="hn-form-section-card">
                  <div className="hn-section-head">
                    <span className="hn-section-icon green">
                      <Icon name="students" size={20} />
                    </span>
                    <div>
                      <h3>Thông tin Gia đình &amp; Người phụ thuộc</h3>
                      <p>
                        Phục vụ công tác phúc lợi công đoàn, chế độ nuôi con nhỏ và kê khai người phụ thuộc giảm trừ gia cảnh.
                      </p>
                    </div>
                  </div>

                  <div className="hn-fields-stack">
                    <div className="hn-grid-2">
                      <div className="hn-field">
                        <label className="hn-field-label" htmlFor="pf-marital">
                          Tình trạng hôn nhân
                        </label>
                        <select
                          id="pf-marital"
                          value={form.maritalStatus}
                          onChange={(e) => setForm({ ...form, maritalStatus: e.target.value })}
                        >
                          <option value="">-- Chọn tình trạng --</option>
                          <option value="single">Độc thân</option>
                          <option value="married">Đã kết hôn</option>
                          <option value="other">Khác</option>
                        </select>
                      </div>

                      <div className="hn-field">
                        <label className="hn-field-label" htmlFor="pf-children-count">
                          Số con / Người phụ thuộc
                        </label>
                        <input
                          id="pf-children-count"
                          type="number"
                          min={0}
                          max={20}
                          value={form.childrenCount}
                          onChange={(e) => setForm({ ...form, childrenCount: e.target.value })}
                        />
                      </div>
                    </div>

                    <div className="hn-grid-2">
                      <div className="hn-field">
                        <label className="hn-field-label" htmlFor="pf-spouse-name">
                          Họ và tên Vợ / Chồng (nếu có)
                        </label>
                        <input
                          id="pf-spouse-name"
                          maxLength={120}
                          placeholder="Nhập họ tên vợ hoặc chồng"
                          value={form.spouseName}
                          onChange={(e) => setForm({ ...form, spouseName: e.target.value })}
                        />
                      </div>

                      <div className="hn-field">
                        <label className="hn-field-label" htmlFor="pf-spouse-phone">
                          Số điện thoại Vợ / Chồng
                        </label>
                        <input
                          id="pf-spouse-phone"
                          type="tel"
                          placeholder="VD: 0987 654 321"
                          value={form.spousePhone}
                          onChange={(e) => setForm({ ...form, spousePhone: e.target.value })}
                        />
                      </div>
                    </div>

                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="pf-family-note">
                        Ghi chú thông tin gia đình / con nhỏ (tùy chọn)
                      </label>
                      <input
                        id="pf-family-note"
                        maxLength={500}
                        placeholder="VD: Đang nuôi 1 con dưới 36 tháng tuổi, đăng ký 1 người phụ thuộc..."
                        value={form.familyNote}
                        onChange={(e) => setForm({ ...form, familyNote: e.target.value })}
                      />
                    </div>
                  </div>
                </section>

                <section className="hn-form-section-card">
                  <div className="hn-section-head">
                    <span className="hn-section-icon amber">
                      <Icon name="bell" size={20} />
                    </span>
                    <div>
                      <h3>Người liên hệ khẩn cấp khi cần tại trường</h3>
                      <p>
                        Ban Giám hiệu hoặc Nhân viên Y tế sẽ liên hệ số này ngay khi nhân sự gặp vấn đề sức khỏe hoặc sự cố đột xuất trong ca làm việc.
                      </p>
                    </div>
                  </div>

                  <div className="hn-fields-stack">
                    <div className="hn-grid-2">
                      <div className="hn-field">
                        <label className="hn-field-label" htmlFor="pf-emg-name">
                          Họ và tên người liên hệ khẩn cấp
                        </label>
                        <input
                          id="pf-emg-name"
                          maxLength={120}
                          placeholder="VD: Trần Văn Hùng"
                          value={form.emergencyContactName}
                          onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })}
                        />
                      </div>

                      <div className="hn-field">
                        <label className="hn-field-label" htmlFor="pf-emg-rel">
                          Mối quan hệ với bạn
                        </label>
                        <select
                          id="pf-emg-rel"
                          value={form.emergencyContactRelation}
                          onChange={(e) =>
                            setForm({ ...form, emergencyContactRelation: e.target.value })
                          }
                        >
                          {FAMILY_RELATION_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="pf-emg-phone">
                        Số điện thoại liên hệ khẩn cấp
                      </label>
                      <input
                        id="pf-emg-phone"
                        type="tel"
                        placeholder="Nhập số điện thoại luôn mở máy của người thân"
                        value={form.emergencyContactPhone}
                        onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })}
                      />
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
                      <button
                        type="submit"
                        className="button button-primary"
                        disabled={savingProfile}
                        aria-busy={savingProfile}
                      >
                        <Icon name="check" size={16} />
                        <span>{savingProfile ? 'Đang lưu thông tin...' : 'Lưu thông tin gia đình & khẩn cấp'}</span>
                      </button>
                    </div>
                  </div>
                </section>
              </form>

              <aside className="hn-settings-summary-aside">
                <div className="hn-summary-card">
                  <p className="card-kicker" style={{ color: '#15803d' }}>TÓM TẮT GIA ĐÌNH &amp; KHẨN CẤP</p>
                  <div className="hn-summary-list" style={{ marginTop: 10 }}>
                    <div className="hn-summary-row">
                      <span>Hôn nhân</span>
                      <strong>{MARITAL_LABELS[form.maritalStatus] || 'Chưa cập nhật'}</strong>
                    </div>
                    <div className="hn-summary-row">
                      <span>Số con / Phụ thuộc</span>
                      <strong>{Number(form.childrenCount || 0)} người</strong>
                    </div>
                    <div className="hn-summary-row">
                      <span>Vợ / Chồng</span>
                      <strong>{form.spouseName || '—'}</strong>
                    </div>
                    <div className="hn-summary-row">
                      <span>Người báo tin khẩn</span>
                      <strong>
                        {form.emergencyContactName
                          ? `${form.emergencyContactName}${form.emergencyContactRelation ? ` (${formatFamilyRelationLabel(form.emergencyContactRelation)})` : ''}`
                          : 'Chưa thiết lập'}
                      </strong>
                    </div>
                    <div className="hn-summary-row">
                      <span>SĐT khẩn cấp</span>
                      <strong style={{ color: '#1B6B32' }}>{form.emergencyContactPhone || '—'}</strong>
                    </div>
                  </div>
                </div>
              </aside>
            </div>
          )}

          {/* =================================================================
              TAB 3: CÔNG TÁC, HỢP ĐỒNG, NGÂN HÀNG & XEM PHIẾU LƯƠNG THÁNG
             ================================================================= */}
          {activeTab === 'payroll' && (
            <div style={{ display: 'grid', gap: 18 }}>
              <section className="hn-form-section-card">
                <div className="hn-section-head">
                  <span className="hn-section-icon blue">
                    <Icon name="fileText" size={20} />
                  </span>
                  <div>
                    <h3>Hồ sơ Công tác, Hợp đồng Lao động &amp; Định mức Chế độ</h3>
                    <p>
                      Thông tin chức vụ, hợp đồng và mức lương cơ bản theo quy định của bộ phận Nhân sự (HR) nhà trường.
                    </p>
                  </div>
                </div>

                {!employee ? (
                  <div className="empty-state" style={{ padding: '26px 16px' }}>
                    <span className="empty-icon"><Icon name="users" /></span>
                    <strong>Tài khoản này chưa gắn với Hồ sơ Bảng lương Nhân sự</strong>
                    <p style={{ maxWidth: 560, margin: '6px auto 12px' }}>
                      {isAdmin
                        ? 'Tài khoản Quản trị Phân hiệu dùng để điều hành kỹ thuật & phân quyền trường. Nếu bạn đồng thời hưởng lương tại trường, hãy liên kết tài khoản trong mục Nhân sự.'
                        : 'Bộ phận Nhân sự (HR) chưa liên kết mã nhân viên tính lương cho tài khoản của bạn.'}
                    </p>
                    {(isAdmin || isHr) && (
                      <Link className="button button-primary" to="/hr">
                        <Icon name="users" size={15} /> Mở Quản lý Hồ sơ Nhân sự
                      </Link>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="hn-readonly-info-grid">
                      <div className="hn-readonly-info-item">
                        <small>Mã nhân viên</small>
                        <strong>{employee.employeeCode}</strong>
                      </div>
                      <div className="hn-readonly-info-item">
                        <small>Chức danh công tác</small>
                        <strong style={{ color: '#1B6B32' }}>{positionLabel}</strong>
                      </div>
                      <div className="hn-readonly-info-item">
                        <small>Phân hiệu &amp; Bộ phận</small>
                        <strong>
                          {employee.campus || 'Cơ sở chính'}
                          {employee.departmentName ? ` · ${employee.departmentName}` : ''}
                        </strong>
                      </div>
                      <div className="hn-readonly-info-item">
                        <small>Loại hợp đồng</small>
                        <strong>
                          {CONTRACT_TYPE_LABELS[employee.contractType] || 'Chưa cập nhật'}
                          {employee.contractNumber ? ` (#${employee.contractNumber})` : ''}
                        </strong>
                      </div>
                      <div className="hn-readonly-info-item">
                        <small>Hiệu lực hợp đồng</small>
                        <strong>
                          {employee.contractStartDate ? formatDisplayDate(employee.contractStartDate) : formatDisplayDate(employee.startDate)}
                          {employee.endDate ? ` → ${formatDisplayDate(employee.endDate)}` : ' · Dài hạn'}
                        </strong>
                      </div>
                      <div className="hn-readonly-info-item">
                        <small>Mức lương cơ bản / tháng</small>
                        <strong style={{ color: '#15803d' }}>
                          {employee.salarySummary?.baseSalary > 0
                            ? `${formatMoney(employee.salarySummary.baseSalary)} (${employee.salarySummary.standardWorkDays} công chuẩn)`
                            : 'Chờ HR thiết lập'}
                        </strong>
                      </div>
                      <div className="hn-readonly-info-item">
                        <small>Phụ cấp chức vụ định mức</small>
                        <strong>{formatMoney(employee.salarySummary?.positionAllowance || 0)}</strong>
                      </div>
                      <div className="hn-readonly-info-item">
                        <small>Phụ cấp ăn trưa định mức</small>
                        <strong>{formatMoney(employee.salarySummary?.lunchAllowance || 0)}</strong>
                      </div>
                    </div>

                    {/* TÀI KHOẢN NGÂN HÀNG NHẬN LƯƠNG */}
                    <form
                      onSubmit={handleSaveProfile}
                      style={{
                        marginTop: 18,
                        paddingTop: 18,
                        borderTop: '1px dashed #cbd5e1'
                      }}
                    >
                      <strong style={{ display: 'block', fontSize: 14, color: '#0f172a', marginBottom: 10 }}>
                        Tài khoản Ngân hàng nhận lương chuyển khoản
                      </strong>
                      <div className="sa-form-grid-3">
                        <div className="hn-field">
                          <label className="hn-field-label" htmlFor="pf-bank-name">
                            Tên Ngân hàng nhận lương
                          </label>
                          <select
                            id="pf-bank-name"
                            value={form.bankName}
                            onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                          >
                            {BANK_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="hn-field">
                          <label className="hn-field-label" htmlFor="pf-bank-num">
                            Số tài khoản nhận lương
                          </label>
                          <input
                            id="pf-bank-num"
                            placeholder="Nhập chính xác số tài khoản"
                            value={form.accountNumber}
                            onChange={(e) => setForm({ ...form, accountNumber: e.target.value })}
                          />
                        </div>
                        <div className="hn-field">
                          <label className="hn-field-label" htmlFor="pf-bank-holder">
                            Chủ tài khoản (Không dấu / In hoa)
                          </label>
                          <input
                            id="pf-bank-holder"
                            placeholder="VD: NGUYEN THI MINH PHUONG"
                            value={form.accountHolder}
                            onChange={(e) =>
                              setForm({ ...form, accountHolder: e.target.value.toUpperCase() })
                            }
                          />
                        </div>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
                        <button
                          type="submit"
                          className="button button-secondary"
                          disabled={savingProfile}
                        >
                          <Icon name="check" size={15} />
                          <span>{savingProfile ? 'Đang lưu...' : 'Cập nhật Tài khoản nhận lương'}</span>
                        </button>
                      </div>
                    </form>
                  </>
                )}
              </section>

              {/* TRA CỨU PHIẾU LƯƠNG THEO THÁNG & LỊCH SỬ LƯƠNG */}
              {employee && (
                <section className="hn-form-section-card">
                  <div
                    className="hn-section-head"
                    style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                      <span className="hn-section-icon green">
                        <Icon name="money" size={20} />
                      </span>
                      <div>
                        <h3>
                          Phiếu lương Cá nhân — Tháng {String(payrollPeriod.month).padStart(2, '0')}/{payrollPeriod.year}
                        </h3>
                        <p>
                          Hiển thị các phiếu lương đã được Ban Giám hiệu xác nhận hoặc Kế toán chi trả (chỉ mình bạn xem được phiếu này).
                        </p>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <select
                        aria-label="Chọn tháng lương"
                        value={payrollPeriod.month}
                        onChange={(e) =>
                          setPayrollPeriod((p) => ({ ...p, month: Number(e.target.value) }))
                        }
                        style={{ height: 38, padding: '0 12px', borderRadius: 10, border: '1px solid #DFD3B6', fontWeight: 700 }}
                      >
                        {Array.from({ length: 12 }, (_, idx) => (
                          <option key={idx + 1} value={idx + 1}>
                            Tháng {String(idx + 1).padStart(2, '0')}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        aria-label="Chọn năm lương"
                        min={2020}
                        max={2100}
                        value={payrollPeriod.year}
                        onChange={(e) =>
                          setPayrollPeriod((p) => ({ ...p, year: Number(e.target.value) }))
                        }
                        style={{ width: 92, height: 38, padding: '0 10px', borderRadius: 10, border: '1px solid #DFD3B6', fontWeight: 700 }}
                      />
                    </div>
                  </div>

                  {loadingPayroll ? (
                    <div className="inline-loader" style={{ padding: '28px 0' }}>
                      <span className="loading-orb" /> Đang tải phiếu lương...
                    </div>
                  ) : payrollError ? (
                    <div className="form-error">{payrollError}</div>
                  ) : !payrollDetail ? (
                    <div className="empty-state" style={{ padding: '24px 12px' }}>
                      <span className="empty-icon"><Icon name="money" /></span>
                      <strong>
                        Chưa có phiếu lương xác nhận cho tháng {payrollPeriod.month}/{payrollPeriod.year}
                      </strong>
                      <p>Phiếu lương sẽ hiển thị ngay sau khi Kế toán đối soát và Hiệu trưởng xác nhận kỳ lương này.</p>
                    </div>
                  ) : (
                    (() => {
                      const allowanceSum =
                        Number(payrollDetail.allowances?.position || 0) +
                        Number(payrollDetail.allowances?.lunch ?? payrollDetail.allowances?.meal ?? 0) +
                        Number(payrollDetail.allowances?.other || 0);
                      const deductionSum =
                        Number(payrollDetail.deductions?.insurance || 0) +
                        Number(payrollDetail.deductions?.advancePayment || 0) +
                        Number(payrollDetail.deductions?.other || 0);

                      return (
                        <div>
                          <div className="hn-payslip-kpi-grid">
                            <div className="hn-payslip-kpi-box highlight">
                              <small>THỰC NHẬN (NET)</small>
                              <strong>{formatMoney(payrollDetail.netSalary)}</strong>
                            </div>
                            <div className="hn-payslip-kpi-box">
                              <small>TỔNG THU NHẬP (GROSS)</small>
                              <strong>{formatMoney(payrollDetail.grossSalary)}</strong>
                            </div>
                            <div className="hn-payslip-kpi-box">
                              <small>NGÀY CÔNG HƯỞNG LƯƠNG</small>
                              <strong>
                                {payrollDetail.actualWorkDays || 0} / {payrollDetail.standardWorkDays || 26} công
                              </strong>
                            </div>
                            <div className="hn-payslip-kpi-box">
                              <small>TRẠNG THÁI CHI TRẢ</small>
                              <strong style={{ color: payrollDetail.status === 'paid' ? '#15803d' : '#1B6B32' }}>
                                {PAYROLL_STATUS_LABELS[payrollDetail.status] || payrollDetail.status}
                              </strong>
                            </div>
                          </div>

                          <div className="table-wrap">
                            <table className="data-table">
                              <tbody>
                                <tr>
                                  <td>Lương cơ bản theo hợp đồng</td>
                                  <td style={{ textAlign: 'right' }}>
                                    <strong>{formatMoney(payrollDetail.baseSalary)}</strong>
                                  </td>
                                </tr>
                                <tr>
                                  <td>Ngày công đi làm thực tế / Nghỉ phép hưởng lương</td>
                                  <td style={{ textAlign: 'right' }}>
                                    {payrollDetail.actualWorkDays || 0} công thực tế ·{' '}
                                    {payrollDetail.paidLeaveDays || 0} ngày phép hưởng lương
                                  </td>
                                </tr>
                                <tr>
                                  <td>Tổng phụ cấp (Chức vụ + Ăn trưa + Khác)</td>
                                  <td style={{ textAlign: 'right', color: '#15803d', fontWeight: 700 }}>
                                    +{formatMoney(allowanceSum)}
                                  </td>
                                </tr>
                                {Number(payrollDetail.overtimePay || 0) > 0 && (
                                  <tr>
                                    <td>Làm thêm giờ đã duyệt ({payrollDetail.overtimeMinutes || 0} phút)</td>
                                    <td style={{ textAlign: 'right', color: '#15803d', fontWeight: 700 }}>
                                      +{formatMoney(payrollDetail.overtimePay)}
                                    </td>
                                  </tr>
                                )}
                                <tr>
                                  <td>Khấu trừ (BHXH {formatMoney(payrollDetail.deductions?.insurance || 0)} + Tạm ứng/Khác)</td>
                                  <td style={{ textAlign: 'right', color: '#dc2626', fontWeight: 700 }}>
                                    −{formatMoney(deductionSum)}
                                  </td>
                                </tr>
                                <tr>
                                  <th>Thực lĩnh cuối kỳ</th>
                                  <th style={{ textAlign: 'right', color: '#15803d', fontSize: 16 }}>
                                    {formatMoney(payrollDetail.netSalary)}
                                  </th>
                                </tr>
                              </tbody>
                            </table>
                          </div>

                          {payrollDetail.status === 'paid' && (
                            <p style={{ margin: '12px 0 0', fontSize: 13, color: '#15803d', fontWeight: 600 }}>
                              ✓ Đã thanh toán ngày{' '}
                              {payrollDetail.paidAt ? formatDisplayDate(payrollDetail.paidAt) : '—'} qua{' '}
                              {payrollDetail.paymentMethod === 'bank_transfer' ? 'Chuyển khoản ngân hàng' : 'Tiền mặt'}
                              {payrollDetail.paymentReference ? ` (Mã chứng từ: ${payrollDetail.paymentReference})` : ''}
                            </p>
                          )}
                        </div>
                      );
                    })()
                  )}

                  {(profileData?.recentPayrolls || []).length > 0 && (
                    <div style={{ marginTop: 22 }}>
                      <strong style={{ display: 'block', fontSize: 13.5, color: '#0f172a', marginBottom: 8 }}>
                        Lịch sử các kỳ lương gần đây ({profileData.recentPayrolls.length} kỳ)
                      </strong>
                      <div className="table-wrap">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>Kỳ lương</th>
                              <th>Công thực tế</th>
                              <th>Tổng thu nhập</th>
                              <th>Thực nhận</th>
                              <th>Trạng thái</th>
                              <th />
                            </tr>
                          </thead>
                          <tbody>
                            {profileData.recentPayrolls.map((item) => {
                              const isCurrent =
                                item.month === payrollPeriod.month && item.year === payrollPeriod.year;
                              return (
                                <tr key={item._id}>
                                  <td>
                                    <strong>
                                      Tháng {String(item.month).padStart(2, '0')}/{item.year}
                                    </strong>
                                  </td>
                                  <td>
                                    {item.actualWorkDays || 0}/{item.standardWorkDays || 26} công
                                  </td>
                                  <td>{formatMoney(item.grossSalary)}</td>
                                  <td>
                                    <strong style={{ color: '#15803d' }}>{formatMoney(item.netSalary)}</strong>
                                  </td>
                                  <td>{PAYROLL_STATUS_LABELS[item.status] || item.status}</td>
                                  <td style={{ textAlign: 'right' }}>
                                    <button
                                      type="button"
                                      className="button button-secondary"
                                      data-no-progress="true"
                                      disabled={isCurrent}
                                      onClick={() =>
                                        setPayrollPeriod({ month: item.month, year: item.year })
                                      }
                                    >
                                      {isCurrent ? 'Đang xem' : 'Xem chi tiết'}
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          {/* =================================================================
              TAB 4: ĐỔI MẬT KHẨU & BẢO MẬT TÀI KHOẢN
             ================================================================= */}
          {activeTab === 'security' && (
            <div className="hn-campus-settings-layout">
              <form className="hn-form-section-card" autoComplete="off" onSubmit={handleChangePassword}>
                <div className="hn-section-head">
                  <span className="hn-section-icon blue">
                    <Icon name="lock" size={20} />
                  </span>
                  <div>
                    <h3>Đổi mật khẩu bảo mật tài khoản</h3>
                    <p>
                      Sau khi đổi mật khẩu thành công, hệ thống tự động thu hồi mọi phiên đăng nhập cũ trên các thiết bị khác và chuyển về màn hình đăng nhập lại.
                    </p>
                  </div>
                </div>

                {pwdError && (
                  <div className="form-error" role="alert" style={{ marginBottom: 16 }}>
                    <Icon name="alertCircle" size={16} />
                    <span style={{ marginLeft: 6 }}>{pwdError}</span>
                  </div>
                )}

                <div className="hn-fields-stack">
                  <div className="hn-field">
                    <label className="hn-field-label" htmlFor="pf-cur-pwd">
                      Mật khẩu hiện tại <span className="hn-field-req">*</span>
                    </label>
                    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <input
                        id="pf-cur-pwd"
                        type={showPwd.current ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        placeholder="Nhập mật khẩu đang sử dụng"
                        style={{ paddingRight: 72 }}
                        value={pwdForm.currentPassword}
                        onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
                      />
                      <button
                        type="button"
                        data-no-progress="true"
                        onClick={() => setShowPwd((p) => ({ ...p, current: !p.current }))}
                        style={{
                          position: 'absolute',
                          right: 8,
                          minHeight: 30,
                          padding: '0 10px',
                          borderRadius: 8,
                          border: '1px solid #DFD3B6',
                          background: '#FAF3DF',
                          color: '#334155',
                          fontSize: 11.5,
                          fontWeight: 700
                        }}
                      >
                        {showPwd.current ? 'Ẩn' : 'Hiện'}
                      </button>
                    </div>
                  </div>

                  <div className="hn-grid-2">
                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="pf-new-pwd">
                        Mật khẩu mới <span className="hn-field-req">*</span>
                      </label>
                      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                        <input
                          id="pf-new-pwd"
                          type={showPwd.next ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={8}
                          maxLength={72}
                          placeholder="Tối thiểu 8 ký tự"
                          style={{ paddingRight: 72 }}
                          value={pwdForm.newPassword}
                          onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
                        />
                        <button
                          type="button"
                          data-no-progress="true"
                          onClick={() => setShowPwd((p) => ({ ...p, next: !p.next }))}
                          style={{
                            position: 'absolute',
                            right: 8,
                            minHeight: 30,
                            padding: '0 10px',
                            borderRadius: 8,
                            border: '1px solid #DFD3B6',
                            background: '#FAF3DF',
                            color: '#334155',
                            fontSize: 11.5,
                            fontWeight: 700
                          }}
                        >
                          {showPwd.next ? 'Ẩn' : 'Hiện'}
                        </button>
                      </div>
                      <span className="hn-field-hint">Nên kết hợp chữ hoa, chữ thường và chữ số</span>
                    </div>

                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="pf-confirm-pwd">
                        Nhập lại mật khẩu mới <span className="hn-field-req">*</span>
                      </label>
                      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                        <input
                          id="pf-confirm-pwd"
                          type={showPwd.confirm ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={8}
                          placeholder="Nhập lại đúng mật khẩu mới"
                          style={{ paddingRight: 72 }}
                          value={pwdForm.confirmPassword}
                          onChange={(e) => setPwdForm({ ...pwdForm, confirmPassword: e.target.value })}
                        />
                        <button
                          type="button"
                          data-no-progress="true"
                          onClick={() => setShowPwd((p) => ({ ...p, confirm: !p.confirm }))}
                          style={{
                            position: 'absolute',
                            right: 8,
                            minHeight: 30,
                            padding: '0 10px',
                            borderRadius: 8,
                            border: '1px solid #DFD3B6',
                            background: '#FAF3DF',
                            color: '#334155',
                            fontSize: 11.5,
                            fontWeight: 700
                          }}
                        >
                          {showPwd.confirm ? 'Ẩn' : 'Hiện'}
                        </button>
                      </div>
                      {pwdForm.confirmPassword && (
                        <span
                          className="hn-field-hint"
                          style={{
                            color: pwdForm.newPassword === pwdForm.confirmPassword ? '#15803d' : '#dc2626',
                            fontWeight: 600
                          }}
                        >
                          {pwdForm.newPassword === pwdForm.confirmPassword
                            ? 'Mật khẩu xác nhận đã trùng khớp'
                            : 'Mật khẩu xác nhận chưa trùng khớp'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 6 }}>
                    <button
                      className="button button-primary"
                      type="submit"
                      disabled={savingPwd}
                      aria-busy={savingPwd}
                    >
                      <Icon name="check" size={16} />
                      <span>{savingPwd ? 'Đang cập nhật mật khẩu...' : 'Cập nhật mật khẩu mới'}</span>
                    </button>
                  </div>
                </div>
              </form>

              <aside className="hn-settings-summary-aside">
                <div className="hn-summary-card">
                  <p className="card-kicker" style={{ color: '#237B3D' }}>AN TOÀN PHIÊN ĐĂNG NHẬP</p>
                  <div className="hn-summary-list" style={{ marginTop: 10 }}>
                    <div className="hn-summary-row">
                      <span>Tên đăng nhập</span>
                      <strong>@{currentUser?.username || '—'}</strong>
                    </div>
                    <div className="hn-summary-row">
                      <span>Vai trò phân quyền</span>
                      <strong style={{ color: '#1B6B32' }}>{roleBadgeLabel}</strong>
                    </div>
                    <div className="hn-summary-row">
                      <span>Trạng thái bảo vệ</span>
                      <strong style={{ color: '#15803d' }}>Đang kích hoạt JWT</strong>
                    </div>
                  </div>
                </div>
              </aside>
            </div>
          )}

          {/* =================================================================
              TAB TIỆN ÍCH 1: CHẤM CÔNG CÁ NHÂN HÔM NAY, LỊCH SỬ BẢNG CÔNG & ĐƠN CÔNG BÙ
             ================================================================= */}
          {activeTab === 'timekeeping' && hasTimekeepingModule && (
            <div style={{ display: 'grid', gap: 18 }}>
              <section className="tk-self-banner" aria-label="Ca làm việc cá nhân hôm nay">
                <div className="tk-self-banner-main">
                  <span className="tk-self-banner-icon" aria-hidden="true">
                    <Icon name={hasCheckedInToday && hasCheckedOutToday ? 'check' : 'clock'} size={24} />
                  </span>
                  <div className="tk-self-banner-copy">
                    <div className="tk-self-kicker-row">
                      <p className="card-kicker">CHẤM CÔNG TRỰC TUYẾN CÁ NHÂN HÔM NAY</p>
                      {(employee?.employeeCode || myTimekeepingCode) && (
                        <span className="tk-self-code-pill">
                          Mã NS: {employee?.employeeCode || myTimekeepingCode}
                        </span>
                      )}
                    </div>
                    <h2>
                      {hasCheckedInToday && hasCheckedOutToday
                        ? 'Đã hoàn tất vào ca & ra ca hôm nay'
                        : hasCheckedInToday
                          ? `Đang trong ca làm việc (Vào lúc ${formatClockVN(todayRecord?.checkInTime)})`
                          : 'Bạn chưa chấm công vào ca hôm nay'}
                    </h2>
                    <div className="tk-self-meta-row">
                      <span className="tk-self-meta-chip">
                        Giờ vào: <strong>{formatClockVN(todayRecord?.checkInTime)}</strong>
                      </span>
                      <span className="tk-self-meta-chip">
                        Giờ ra: <strong>{formatClockVN(todayRecord?.checkOutTime)}</strong>
                      </span>
                      {todayRecord?.shift && (
                        <span className="tk-self-meta-chip">
                          Ca: <strong>{todayRecord.shift.name} ({todayRecord.shift.startTime}–{todayRecord.shift.endTime})</strong>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="tk-self-banner-actions">
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={punching || hasCheckedInToday}
                    onClick={handlePersonalCheckIn}
                  >
                    <Icon name="check" size={16} />
                    {hasCheckedInToday
                      ? `Đã vào ca (${formatClockVN(todayRecord?.checkInTime)})`
                      : punching
                        ? 'Đang xử lý...'
                        : 'Chấm Vào ca'}
                  </button>
                  <button
                    type="button"
                    className={`button ${hasCheckedInToday && !hasCheckedOutToday ? 'button-primary' : 'button-secondary'}`}
                    disabled={punching || !hasCheckedInToday || hasCheckedOutToday}
                    onClick={handlePersonalCheckOut}
                  >
                    <Icon name="clock" size={16} />
                    {hasCheckedOutToday
                      ? `Đã ra ca (${formatClockVN(todayRecord?.checkOutTime)})`
                      : punching
                        ? 'Đang xử lý...'
                        : 'Chấm Ra ca & Chốt công'}
                  </button>
                </div>

                {selfPunchNotice && (
                  <div className={`timekeeping-notice ${selfPunchNotice.type} tk-self-banner-notice`}>
                    <Icon name={selfPunchNotice.type === 'success' ? 'check' : 'shield'} size={17} />
                    <span>{selfPunchNotice.text}</span>
                  </div>
                )}
              </section>

              <ManualTimekeepingPanel
                key={`my-tk-${timekeepingRefreshTick}`}
                embedded
                allowCorrectionForm={currentUser?.role !== 'guard'}
              />
            </div>
          )}

          {/* =================================================================
              TAB TIỆN ÍCH 2: ĐƠN XIN NGHỈ PHÉP CÁ NHÂN
             ================================================================= */}
          {activeTab === 'leave' && hasHrModule && <StaffLeaveRequestPanel />}

          {/* =================================================================
              TAB TIỆN ÍCH 3: LỊCH PHÂN CÔNG LỚP & CA TRỰC CÁ NHÂN
             ================================================================= */}
          {activeTab === 'schedule' && hasHrModule && (
            <PersonalSchedulePanel embedded onOpenLeave={() => switchTab('leave')} />
          )}
        </>
      )}
    </AppShell>
  );
}
