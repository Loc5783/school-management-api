import { useCallback, useEffect, useMemo, useState } from 'react';
import { confirmAction } from '../utils/confirmDialog';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import {
  createCampus,
  deleteCampus,
  getSchoolCampuses,
  updateSchoolSystemSettings,
  updateCampus
} from '../api/multiSchool';
import { getInternalAccounts } from '../api/systemUsers';
import { getStoredTenant, getStoredUser } from '../utils/storage';
import { isBranchLockedUser, suggestUsernameFromFullName } from '../utils/roleWorkspaceConfig';
import {
  MODULE_LABELS,
  isRouteAllowedByTenant,
  isTenantModuleEnabled,
  syncStoredTenantModules
} from '../utils/tenantModules';
import { toFriendlyVietnameseNotice } from '../utils/vietnameseHardwareTranslator';

const DEFAULT_SCHOOL_SETTINGS = {
  contactEmail: '',
  schoolYear: '2026-2027',
  hotline: '',
  headquartersAddress: '',
  managerName: '',
  campusNotes: '',
  standardCheckInTime: '07:00',
  standardCheckOutTime: '16:30',
  lateGraceMinutes: 15,
  mealCancelCutoffTime: '08:00',
  requirePickupQrVerification: true,
  allowParentOnlineLeave: true,
  internalAnnouncementFooter: ''
};

const EMPTY_NEW_LEADER = {
  fullName: '',
  username: '',
  password: '',
  phone: '',
  email: ''
};

function computeLateThresholdPreview(checkInTime, graceMinutes) {
  const match = String(checkInTime || '07:00').match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return checkInTime || '07:15';
  const baseMins = Number(match[1]) * 60 + Number(match[2]);
  const added = Math.max(0, Math.min(120, Number(graceMinutes) || 0));
  const total = (baseMins + added) % (24 * 60);
  const hh = String(Math.floor(total / 60)).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Trang Quản trị Phân hiệu & Cài đặt Vận hành (`/campuses`).
 * - Chỉ SuperAdmin được Tạo mới / Xóa phân hiệu hoặc đặt hạn mức phân hiệu.
 * - Admin Tổng (Cơ sở chính): Bổ nhiệm / tạo nhanh `Admin Phân hiệu` + `Phó phụ trách` cho từng cơ sở,
 *   tạm ngưng/mở lại phân hiệu con và cấu hình giờ đón trả toàn trường.
 * - Admin Phân hiệu: Xem thông tin riêng phân hiệu của mình, cập nhật giờ mở-đóng/SĐT/ghi chú cơ sở và đi tới Lớp/HS/TK/Thiết bị.
 */
export default function SchoolCampusManagement() {
  const [searchParams, setSearchParams] = useSearchParams();
  const storedUser = getStoredUser() || {};
  const userRole = storedUser.role;
  const isAdmin = userRole === 'admin';
  const isVendorSupport = Boolean(storedUser.isVendorSupport || localStorage.getItem('superadmin_token'));
  const isBranchLocked = isBranchLockedUser(storedUser) && !isVendorSupport;
  const isHqAdmin = isAdmin && !isBranchLocked;

  const activeTab = isBranchLocked
    ? 'campuses'
    : searchParams.get('tab') === 'overview' && isHqAdmin
      ? 'overview'
      : searchParams.get('tab') === 'hours'
        ? 'hours'
        : 'campuses';

  const switchTab = (nextTab) => {
    const next = new URLSearchParams(searchParams);
    if (nextTab === 'campuses') next.delete('tab');
    else next.set('tab', nextTab);
    setSearchParams(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const [school, setSchool] = useState(null);
  const [primaryCampus, setPrimaryCampus] = useState(null);
  const [campuses, setCampuses] = useState([]);
  const [staffCandidates, setStaffCandidates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const [settingsForm, setSettingsForm] = useState(DEFAULT_SCHOOL_SETTINGS);
  const [savedSnapshot, setSavedSnapshot] = useState(DEFAULT_SCHOOL_SETTINGS);
  const [savingSettings, setSavingSettings] = useState(false);

  const [campusModal, setCampusModal] = useState(null);
  const [campusSaving, setCampusSaving] = useState(false);
  const [campusModalError, setCampusModalError] = useState('');
  const [busyCampusCode, setBusyCampusCode] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getSchoolCampuses();
      const payload = res.data?.data || {};
      const loadedSchool = payload.school || null;
      const loadedStandards = payload.systemStandards || null;
      const loadedCampuses = payload.campuses || [];
      const mainCampus =
        loadedCampuses.find((c) => String(c.code || '').toUpperCase() === 'CS-CHINH') ||
        loadedCampuses[0] ||
        null;

      setSchool(loadedSchool);
      setCampuses(loadedCampuses);
      setPrimaryCampus(mainCampus);
      if (loadedSchool) {
        syncStoredTenantModules(loadedSchool);
        try {
          const prevTenant = getStoredTenant() || {};
          localStorage.setItem(
            'tenant',
            JSON.stringify({
              ...prevTenant,
              campuses: loadedCampuses,
              quotas: payload.quotas || loadedSchool.quotas || prevTenant.quotas
            })
          );
          window.dispatchEvent(new Event('tenant-updated'));
        } catch {
          // ignore storage quota errors
        }
      }

      const ss = loadedSchool?.schoolSettings || {};
      const hydrated = {
        contactEmail: loadedSchool?.contactEmail || '',
        schoolYear: ss.schoolYear || loadedStandards?.defaultSchoolYear || '2026-2027',
        hotline: ss.hotline || mainCampus?.phone || '',
        headquartersAddress: ss.headquartersAddress || mainCampus?.address || '',
        managerName: mainCampus?.managerName || '',
        campusNotes: mainCampus?.notes || '',
        standardCheckInTime: ss.standardCheckInTime || mainCampus?.openTime || loadedStandards?.standardCheckInTime || '07:00',
        standardCheckOutTime: ss.standardCheckOutTime || mainCampus?.closeTime || loadedStandards?.standardCheckOutTime || '16:30',
        lateGraceMinutes: ss.lateGraceMinutes ?? 15,
        mealCancelCutoffTime: ss.mealCancelCutoffTime || '08:00',
        requirePickupQrVerification: ss.requirePickupQrVerification !== false,
        allowParentOnlineLeave: ss.allowParentOnlineLeave !== false,
        internalAnnouncementFooter: ss.internalAnnouncementFooter || ''
      };
      setSettingsForm(hydrated);
      setSavedSnapshot(hydrated);

      if (isHqAdmin) {
        try {
          const accRes = await getInternalAccounts({ page: 1, limit: 100, status: 'active' });
          setStaffCandidates(accRes.data?.data || []);
        } catch {
          setStaffCandidates([]);
        }
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: toFriendlyVietnameseNotice(err, 'Chưa tải được thông tin phân hiệu. Vui lòng bấm Làm mới.')
      });
    } finally {
      setLoading(false);
    }
  }, [isHqAdmin]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(settingsForm) !== JSON.stringify(savedSnapshot),
    [settingsForm, savedSnapshot]
  );

  const lateThresholdPreview = useMemo(
    () => computeLateThresholdPreview(settingsForm.standardCheckInTime, settingsForm.lateGraceMinutes),
    [settingsForm.standardCheckInTime, settingsForm.lateGraceMinutes]
  );

  const handleResetChanges = () => {
    setSettingsForm(savedSnapshot);
    setNotice(null);
  };

  const handleSaveCampusSettings = async (e) => {
    e.preventDefault();
    if (!isHqAdmin || savingSettings) return;
    const cleanHotline = settingsForm.hotline.trim();
    if (cleanHotline && (!/^[0-9+().\s-]{6,30}$/.test(cleanHotline) || cleanHotline.replace(/\D/g, '').length < 6)) {
      setNotice({
        type: 'error',
        text: 'Hotline văn phòng không hợp lệ (6–15 chữ số).'
      });
      return;
    }
    const cleanEmail = settingsForm.contactEmail.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setNotice({
        type: 'error',
        text: 'Email liên hệ không đúng định dạng.'
      });
      return;
    }
    setSavingSettings(true);
    setNotice(null);
    try {
      await updateSchoolSystemSettings({
        contactEmail: settingsForm.contactEmail.trim(),
        schoolSettings: {
          schoolYear: settingsForm.schoolYear.trim(),
          hotline: settingsForm.hotline.trim(),
          headquartersAddress: settingsForm.headquartersAddress.trim(),
          standardCheckInTime: settingsForm.standardCheckInTime,
          standardCheckOutTime: settingsForm.standardCheckOutTime,
          lateGraceMinutes: Number(settingsForm.lateGraceMinutes),
          mealCancelCutoffTime: settingsForm.mealCancelCutoffTime,
          requirePickupQrVerification: Boolean(settingsForm.requirePickupQrVerification),
          allowParentOnlineLeave: Boolean(settingsForm.allowParentOnlineLeave),
          internalAnnouncementFooter: settingsForm.internalAnnouncementFooter.trim()
        }
      });

      if (primaryCampus?.code === 'CS-CHINH') {
        await updateCampus(primaryCampus.code, {
          name: primaryCampus.name || 'Cơ sở chính',
          address: settingsForm.headquartersAddress.trim(),
          phone: settingsForm.hotline.trim(),
          managerName: settingsForm.managerName.trim(),
          openTime: settingsForm.standardCheckInTime,
          closeTime: settingsForm.standardCheckOutTime,
          maxClassrooms: primaryCampus.maxClassrooms || 20,
          notes: settingsForm.campusNotes.trim(),
          isActive: primaryCampus.isActive !== false
        });
      }

      setNotice({ type: 'success', text: 'Đã lưu cài đặt vận hành nhà trường.' });
      await load();
    } catch (err) {
      setNotice({
        type: 'error',
        text: toFriendlyVietnameseNotice(err, 'Chưa lưu được cài đặt nhà trường.')
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const dynamicWebhookUrl = school?.code
    ? `${window.location.origin}/api/attendance/webhook/token/<KHOA-BI-MAT-MAY-CHAM-CONG>/${school.code}`
    : `${window.location.origin}/api/attendance/webhook`;

  const copyWebhookUrl = async () => {
    if (!school?.code) return;
    try {
      await navigator.clipboard.writeText(dynamicWebhookUrl);
      setCopiedWebhook(true);
      window.setTimeout(() => setCopiedWebhook(false), 2200);
    } catch {
      // ignore clipboard block
    }
  };

  const totalClasses = campuses.reduce((sum, c) => sum + (c.classCount || 0), 0);
  const totalStudents = campuses.reduce((sum, c) => sum + (c.studentCount || 0), 0);
  const maxCampusesQuota = school?.quotas?.maxCampuses || 3;
  const activeCampusesCount = campuses.filter((c) => c.isActive !== false && !c.platformLocked).length;
  const maxStudentsQuota = school?.quotas?.maxStudents || 800;
  const maxStaffQuota = school?.quotas?.maxStaff || 200;

  const openCreateCampusModal = () => {
    if (!isVendorSupport) return;
    setCampusModalError('');
    setCampusModal({
      mode: 'create',
      code: '',
      name: '',
      address: '',
      phone: '',
      managerName: '',
      openTime: settingsForm.standardCheckInTime || '07:00',
      closeTime: settingsForm.standardCheckOutTime || '16:30',
      maxClassrooms: 20,
      notes: '',
      isActive: true,
      adminMode: 'none',
      campusAdminUserId: '',
      newCampusAdmin: { ...EMPTY_NEW_LEADER },
      vpMode: 'none',
      vicePrincipalUserId: '',
      newVicePrincipal: { ...EMPTY_NEW_LEADER }
    });
  };

  const openEditCampusModal = (cp) => {
    setCampusModalError('');
    setCampusModal({
      mode: 'edit',
      originalCode: cp.code,
      code: cp.code,
      name: cp.name || '',
      address: cp.address || '',
      phone: cp.phone || '',
      managerName: cp.managerName || '',
      openTime: cp.openTime || '07:00',
      closeTime: cp.closeTime || '16:30',
      maxClassrooms: cp.maxClassrooms || 20,
      notes: cp.notes || '',
      isActive: cp.isActive !== false,
      adminMode: 'existing',
      campusAdminUserId: cp.campusAdminUserId || '',
      newCampusAdmin: { ...EMPTY_NEW_LEADER },
      vpMode: 'existing',
      vicePrincipalUserId: cp.vicePrincipalUserId || '',
      newVicePrincipal: { ...EMPTY_NEW_LEADER }
    });
  };

  const handleSubmitCampusModal = async (e) => {
    e.preventDefault();
    if (!campusModal || campusSaving) return;
    const cleanName = String(campusModal.name || '').trim();
    if (!cleanName) {
      setCampusModalError('Vui lòng nhập tên phân hiệu.');
      return;
    }
    const cleanModalPhone = String(campusModal.phone || '').trim();
    if (cleanModalPhone && (!/^[0-9+().\s-]{6,30}$/.test(cleanModalPhone) || cleanModalPhone.replace(/\D/g, '').length < 6)) {
      setCampusModalError('Số điện thoại phân hiệu cần 6–15 chữ số.');
      return;
    }

    if (campusModal.adminMode === 'create_new') {
      const a = campusModal.newCampusAdmin;
      if (!a.fullName.trim() || !a.username.trim() || (a.password || '').length < 8) {
        setCampusModalError('Tạo mới Admin Phân hiệu cần đủ Họ tên, @username và mật khẩu tối thiểu 8 ký tự.');
        return;
      }
    }
    if (campusModal.vpMode === 'create_new') {
      const v = campusModal.newVicePrincipal;
      if (!v.fullName.trim() || !v.username.trim() || (v.password || '').length < 8) {
        setCampusModalError('Tạo mới Phó phụ trách cần đủ Họ tên, @username và mật khẩu tối thiểu 8 ký tự.');
        return;
      }
    }

    setCampusSaving(true);
    setCampusModalError('');
    try {
      const payload = {
        code: String(campusModal.code || '').trim().toUpperCase() || undefined,
        name: cleanName,
        address: String(campusModal.address || '').trim(),
        phone: String(campusModal.phone || '').trim(),
        managerName: String(campusModal.managerName || '').trim(),
        openTime: campusModal.openTime || '07:00',
        closeTime: campusModal.closeTime || '16:30',
        maxClassrooms: Number(campusModal.maxClassrooms) || 20,
        notes: String(campusModal.notes || '').trim(),
        isActive: campusModal.isActive !== false
      };

      if (isHqAdmin && campusModal.mode === 'edit' && campusModal.originalCode !== 'CS-CHINH') {
        if (campusModal.adminMode === 'create_new') {
          payload.newCampusAdmin = {
            fullName: campusModal.newCampusAdmin.fullName.trim(),
            username: campusModal.newCampusAdmin.username.trim().replace(/^@+/, ''),
            password: campusModal.newCampusAdmin.password,
            phone: campusModal.newCampusAdmin.phone.trim(),
            email: campusModal.newCampusAdmin.email.trim().toLowerCase()
          };
        } else {
          payload.campusAdminUserId = campusModal.campusAdminUserId || null;
        }

        if (campusModal.vpMode === 'create_new') {
          payload.newVicePrincipal = {
            fullName: campusModal.newVicePrincipal.fullName.trim(),
            username: campusModal.newVicePrincipal.username.trim().replace(/^@+/, ''),
            password: campusModal.newVicePrincipal.password,
            phone: campusModal.newVicePrincipal.phone.trim(),
            email: campusModal.newVicePrincipal.email.trim().toLowerCase()
          };
        } else {
          payload.vicePrincipalUserId = campusModal.vicePrincipalUserId || null;
        }
      }

      if (campusModal.mode === 'create') {
        await createCampus(payload);
        setNotice({ type: 'success', text: `Đã tạo phân hiệu "${cleanName}".` });
      } else {
        await updateCampus(campusModal.originalCode, payload);
        setNotice({ type: 'success', text: `Đã cập nhật phân hiệu "${cleanName}".` });
      }
      setCampusModal(null);
      await load();
    } catch (err) {
      setCampusModalError(err.response?.data?.message || 'Không thể lưu thông tin phân hiệu.');
    } finally {
      setCampusSaving(false);
    }
  };

  const handleToggleCampusActive = async (cp) => {
    if (!isHqAdmin || busyCampusCode) return;
    const nextActive = cp.isActive === false;
    if (!nextActive && cp.code === 'CS-CHINH') {
      setNotice({ type: 'error', text: 'Không thể tạm ngưng Cơ sở chính.' });
      return;
    }
    const confirmed = await confirmAction(
      nextActive
        ? `Mở hoạt động lại cho "${cp.name}" (${cp.code})?`
        : `Tạm ngưng "${cp.name}" (${cp.code})? Hệ thống sẽ chặn mở lớp hoặc thêm nhân sự mới vào cơ sở này.`
    );
    if (!confirmed) return;
    setBusyCampusCode(cp.code);
    try {
      await updateCampus(cp.code, { ...cp, isActive: nextActive });
      setNotice({
        type: 'success',
        text: nextActive ? `Đã kích hoạt lại "${cp.name}".` : `Đã tạm ngưng "${cp.name}".`
      });
      await load();
    } catch (err) {
      setNotice({ type: 'error', text: err.response?.data?.message || 'Không thể đổi trạng thái phân hiệu.' });
    } finally {
      setBusyCampusCode('');
    }
  };

  const handleDeleteCampus = async (cp) => {
    if (!isVendorSupport || cp.code === 'CS-CHINH' || busyCampusCode) return;
    if (!(await confirmAction(`Xóa vĩnh viễn phân hiệu trống "${cp.name}"?`))) return;
    setBusyCampusCode(cp.code);
    try {
      await deleteCampus(cp.code);
      setNotice({ type: 'success', text: `Đã xóa phân hiệu "${cp.name}".` });
      await load();
    } catch (err) {
      setNotice({ type: 'error', text: err.response?.data?.message || 'Không thể xóa phân hiệu.' });
    } finally {
      setBusyCampusCode('');
    }
  };

  const canOpenDevices = isRouteAllowedByTenant('/devices');
  const canOpenAccounts = isRouteAllowedByTenant('/accounts');
  const canOpenClassrooms = isRouteAllowedByTenant('/classrooms');
  const canOpenStudents = isRouteAllowedByTenant('/students');
  const hasTimekeepingAddon = isTenantModuleEnabled('timekeeping');

  return (
    <AppShell
      title={isBranchLocked ? 'Thông tin Phân hiệu' : 'Quản lý Phân hiệu & Vận hành'}
      actions={(
        <div className="toolbar-buttons">
          <button type="button" className="button button-secondary" onClick={load} disabled={loading}>
            <Icon name="refresh" size={15} /> {loading ? 'Đang tải...' : 'Làm mới'}
          </button>
          {isAdmin && canOpenAccounts && (
            <Link className="button button-secondary" to="/accounts">
              <Icon name="shield" size={15} /> Cấp tài khoản
            </Link>
          )}
          {isAdmin && canOpenDevices && (
            <Link className="button button-primary" to="/devices">
              <Icon name="clock" size={15} /> Máy chấm công
            </Link>
          )}
        </div>
      )}
    >
      <section className="classroom-page campus-settings-workspace">
        {isVendorSupport && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              padding: '10px 16px',
              marginBottom: 14,
              borderRadius: 12,
              background: '#FFFBEB',
              border: '1px solid #FCD34D',
              color: '#92400E',
              fontSize: 13
            }}
          >
            <span>
              <strong>Hỗ trợ Kỹ thuật SuperAdmin:</strong> {school?.name || '—'} ({school?.code || '—'})
            </span>
            <button type="button" className="button button-primary" style={{ minHeight: 34 }} onClick={openCreateCampusModal}>
              <Icon name="plus" size={14} /> + Tạo Phân hiệu (SuperAdmin)
            </button>
          </div>
        )}

        {!isBranchLocked && (
          <div className="account-tabs" style={{ marginBottom: 14 }}>
            <button
              type="button"
              className={activeTab === 'campuses' ? 'active' : ''}
              onClick={() => switchTab('campuses')}
            >
              <Icon name="building" size={15} />
              <span>Phân hiệu &amp; Phụ trách ({campuses.length}/{maxCampusesQuota})</span>
            </button>
            <button
              type="button"
              className={activeTab === 'hours' ? 'active' : ''}
              onClick={() => switchTab('hours')}
            >
              <Icon name="clock" size={15} />
              <span>Giờ đón trả &amp; Quy tắc trường</span>
            </button>
            <button
              type="button"
              className={activeTab === 'overview' ? 'active' : ''}
              onClick={() => switchTab('overview')}
            >
              <Icon name="shield" size={15} />
              <span>Gói phần mềm &amp; Webhook</span>
            </button>
          </div>
        )}

        {notice && (
          <div
            className={notice.type === 'error' ? 'form-error' : 'timekeeping-notice success'}
            role="status"
            style={{ marginBottom: 14, fontSize: 13 }}
          >
            <Icon name={notice.type === 'error' ? 'alertCircle' : 'check'} size={16} />
            <span>{notice.text}</span>
          </div>
        )}

        {loading ? (
          <div className="content-card inline-loader">
            <span className="loading-orb" />
            Đang tải cấu hình phân hiệu...
          </div>
        ) : activeTab === 'campuses' ? (
          <div style={{ display: 'grid', gap: 14 }}>
            <section
              className="content-card"
              style={{
                padding: '16px 20px',
                border: '1.5px solid #BCE784',
                background: 'linear-gradient(135deg, #F9FEF2 0%, #FFFDF7 100%)'
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                  marginBottom: 12
                }}
              >
                <div>
                  <p className="card-kicker" style={{ color: '#1B6B32', margin: 0 }}>
                    {isBranchLocked
                      ? 'PHẠM VI QUẢN TRỊ RIÊNG PHÂN HIỆU'
                      : `ĐIỀU PHỐI ĐA PHÂN HIỆU · ${activeCampusesCount}/${maxCampusesQuota} CƠ SỞ HOẠT ĐỘNG`}
                  </p>
                  <h3 style={{ margin: '2px 0 0', fontSize: 17, color: '#0f172a' }}>
                    {isBranchLocked ? campuses[0]?.name || 'Phân hiệu trực thuộc' : school?.name || 'Hệ thống Phân hiệu'}
                  </h3>
                </div>

                {!isVendorSupport && isHqAdmin && (
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      padding: '5px 11px',
                      borderRadius: 999,
                      background: '#FAF3DF',
                      border: '1px solid #DFD3B6',
                      color: '#334155'
                    }}
                  >
                    Hạn mức &amp; khởi tạo phân hiệu do SuperAdmin cấp phép
                  </span>
                )}
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
                  gap: 12
                }}
              >
                {campuses.map((cp, idx) => {
                  const isMain = cp.code === 'CS-CHINH';
                  return (
                    <article
                      key={cp.code || idx}
                      style={{
                        padding: '14px 16px',
                        borderRadius: 14,
                        background: cp.isActive === false || cp.platformLocked ? '#F8FAFC' : '#FFFFFF',
                        border: cp.isActive === false || cp.platformLocked ? '1px dashed #CBD5E1' : '1.5px solid #D5EAB8',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 9
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                        <div>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: '#EBF8DA', color: '#1B6B32' }}>
                              {cp.code}
                            </span>
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 800,
                                padding: '2px 8px',
                                borderRadius: 999,
                                background: cp.platformLocked || cp.isActive === false ? '#FEE2E2' : '#DCFCE7',
                                color: cp.platformLocked || cp.isActive === false ? '#991B1B' : '#166534'
                              }}
                            >
                              {cp.platformLocked ? 'SuperAdmin khóa' : cp.isActive === false ? 'Tạm ngưng' : isMain ? 'Trụ sở chính' : 'Đang hoạt động'}
                            </span>
                          </div>
                          <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 6, fontSize: 16, color: '#0F172A' }}>
                            <Icon name="mapPin" size={15} />
                            <span>{cp.name}</span>
                          </strong>
                        </div>
                        <span style={{ fontSize: 12, fontWeight: 700, color: '#475569' }}>
                          {cp.openTime || '07:00'} – {cp.closeTime || '16:30'}
                        </span>
                      </div>

                      {/* Dải chỉ số Lớp / Học sinh / Nhân sự so với Hạn mức */}
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 12.5 }}>
                        <span style={{ padding: '4px 9px', borderRadius: 8, background: '#FAF3DF', border: '1px solid #E5D9BE', fontWeight: 700, color: '#0F172A' }}>
                          Lớp: {cp.classCount || 0}/{cp.maxClassrooms || 20}
                        </span>
                        <span style={{ padding: '4px 9px', borderRadius: 8, background: '#FAF3DF', border: '1px solid #E5D9BE', fontWeight: 700, color: '#0F172A' }}>
                          HS: {cp.studentCount || 0}{cp.maxStudents ? `/${cp.maxStudents}` : ''}
                        </span>
                        <span style={{ padding: '4px 9px', borderRadius: 8, background: '#FAF3DF', border: '1px solid #E5D9BE', fontWeight: 700, color: '#0F172A' }}>
                          NS: {cp.staffCount || 0}{cp.maxStaff ? `/${cp.maxStaff}` : ''}
                        </span>
                      </div>

                      {/* Ban quản trị Phân hiệu */}
                      <div style={{ fontSize: 12.8, color: '#334155', lineHeight: 1.55, background: '#F8FAF5', padding: '8px 10px', borderRadius: 10, border: '1px solid #E2ECD5' }}>
                        {isMain ? (
                          <div>
                            <strong>Điều hành:</strong> Ban Giám hiệu &amp; Admin Tổng ({settingsForm.managerName || 'Toàn trường'})
                          </div>
                        ) : (
                          <>
                            <div>
                              <strong>Admin PH:</strong>{' '}
                              {cp.campusAdmin ? (
                                <span style={{ color: '#166534', fontWeight: 700 }}>
                                  {cp.campusAdmin.fullName} (@{cp.campusAdmin.username})
                                </span>
                              ) : (
                                <span style={{ color: '#94A3B8' }}>Chưa bổ nhiệm</span>
                              )}
                            </div>
                            <div>
                              <strong>Phó phụ trách:</strong>{' '}
                              {cp.vicePrincipal ? (
                                <span style={{ color: '#166534', fontWeight: 700 }}>
                                  {cp.vicePrincipal.fullName} (@{cp.vicePrincipal.username})
                                </span>
                              ) : (
                                <span style={{ color: '#94A3B8' }}>{cp.managerName || 'Chưa bổ nhiệm'}</span>
                              )}
                            </div>
                          </>
                        )}
                        <div style={{ color: '#64748B', fontSize: 12 }}>
                          {cp.address || 'Chưa cập nhật địa chỉ'}{cp.phone ? ` · ${cp.phone}` : ''}
                        </div>
                      </div>

                      {cp.platformLocked && (
                        <div style={{ fontSize: 12, color: '#991B1B', fontWeight: 700 }}>
                          Đã khóa bởi SuperAdmin{cp.platformLockReason ? `: ${cp.platformLockReason}` : ''}
                        </div>
                      )}

                      {isAdmin && (
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 'auto', paddingTop: 6 }}>
                          <button
                            type="button"
                            className="button button-primary"
                            style={{ padding: '5px 12px', fontSize: 12.5 }}
                            onClick={() => openEditCampusModal(cp)}
                          >
                            <Icon name="edit" size={13} />
                            {isHqAdmin && !isMain ? 'Cấu hình & Bổ nhiệm' : 'Sửa thông tin'}
                          </button>
                          {isHqAdmin && !isMain && !cp.platformLocked && (
                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ padding: '5px 11px', fontSize: 12.5 }}
                              disabled={Boolean(busyCampusCode)}
                              onClick={() => handleToggleCampusActive(cp)}
                            >
                              {cp.isActive === false ? 'Kích hoạt lại' : 'Tạm ngưng'}
                            </button>
                          )}
                          {isVendorSupport && !isMain && (cp.classCount || 0) === 0 && (cp.staffCount || 0) === 0 && (
                            <button
                              type="button"
                              className="button button-danger"
                              style={{ padding: '5px 11px', fontSize: 12.5 }}
                              disabled={Boolean(busyCampusCode)}
                              onClick={() => handleDeleteCampus(cp)}
                            >
                              Xóa
                            </button>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>

            {/* Lối tắt 1 hàng gọn cho Admin */}
            {isAdmin && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
                {canOpenClassrooms && (
                  <Link to="/classrooms" className="content-card" style={{ padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none' }}>
                    <span className="quick-icon green"><Icon name="classes" size={17} /></span>
                    <div>
                      <strong style={{ display: 'block', fontSize: 13.5, color: '#0f172a' }}>Khung Lớp học</strong>
                      <small style={{ fontSize: 12, color: '#64748b' }}>Mở lớp &amp; gán GVCN</small>
                    </div>
                  </Link>
                )}
                {canOpenStudents && (
                  <Link to="/students" className="content-card" style={{ padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none' }}>
                    <span className="quick-icon amber"><Icon name="students" size={17} /></span>
                    <div>
                      <strong style={{ display: 'block', fontSize: 13.5, color: '#0f172a' }}>Hồ sơ Học sinh</strong>
                      <small style={{ fontSize: 12, color: '#64748b' }}>Tiếp nhận &amp; dị ứng</small>
                    </div>
                  </Link>
                )}
                {canOpenAccounts && (
                  <Link to="/accounts" className="content-card" style={{ padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none' }}>
                    <span className="quick-icon blue"><Icon name="users" size={17} /></span>
                    <div>
                      <strong style={{ display: 'block', fontSize: 13.5, color: '#0f172a' }}>Tài khoản Nhân sự</strong>
                      <small style={{ fontSize: 12, color: '#64748b' }}>Cấp TK &amp; phân quyền</small>
                    </div>
                  </Link>
                )}
                {canOpenDevices && (
                  <Link to="/devices" className="content-card" style={{ padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none' }}>
                    <span className="quick-icon violet"><Icon name="clock" size={17} /></span>
                    <div>
                      <strong style={{ display: 'block', fontSize: 13.5, color: '#0f172a' }}>Máy chấm công</strong>
                      <small style={{ fontSize: 12, color: '#64748b' }}>Quét mạng &amp; khuôn mặt</small>
                    </div>
                  </Link>
                )}
              </div>
            )}
          </div>
        ) : activeTab === 'hours' ? (
          <div className="hn-campus-settings-layout">
            <form className="hn-campus-settings-form" autoComplete="off" onSubmit={handleSaveCampusSettings}>
              <section className="hn-form-section-card">
                <div className="hn-section-head">
                  <span className="hn-section-icon blue"><Icon name="shield" size={18} /></span>
                  <div>
                    <h3>1. Liên hệ &amp; Trụ sở chính</h3>
                  </div>
                </div>

                <div className="hn-fields-stack">
                  <div className="hn-grid-contact-top">
                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-school-year">Năm học *</label>
                      <input
                        id="cfg-school-year"
                        required
                        disabled={!isHqAdmin}
                        placeholder="2026-2027"
                        value={settingsForm.schoolYear}
                        onChange={(e) => setSettingsForm({ ...settingsForm, schoolYear: e.target.value })}
                      />
                    </div>
                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-manager-name">Đại diện / Hiệu trưởng</label>
                      <input
                        id="cfg-manager-name"
                        disabled={!isHqAdmin}
                        maxLength={120}
                        placeholder="VD: Cô Nguyễn Thị Minh"
                        value={settingsForm.managerName}
                        onChange={(e) => setSettingsForm({ ...settingsForm, managerName: e.target.value })}
                      />
                    </div>
                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-hotline">Hotline nhà trường</label>
                      <input
                        id="cfg-hotline"
                        disabled={!isHqAdmin}
                        maxLength={30}
                        placeholder="VD: 0243 888 9999"
                        value={settingsForm.hotline}
                        onChange={(e) => setSettingsForm({ ...settingsForm, hotline: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="hn-grid-contact-bottom">
                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-email">Email văn phòng</label>
                      <input
                        id="cfg-email"
                        type="email"
                        disabled={!isHqAdmin}
                        placeholder="vanphong@truong.edu.vn"
                        value={settingsForm.contactEmail}
                        onChange={(e) => setSettingsForm({ ...settingsForm, contactEmail: e.target.value })}
                      />
                    </div>
                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-address">Địa chỉ trụ sở chính</label>
                      <input
                        id="cfg-address"
                        disabled={!isHqAdmin}
                        maxLength={300}
                        placeholder="Số nhà, đường, quận/huyện, tỉnh/TP"
                        value={settingsForm.headquartersAddress}
                        onChange={(e) => setSettingsForm({ ...settingsForm, headquartersAddress: e.target.value })}
                      />
                    </div>
                  </div>
                </div>
              </section>

              <section className="hn-form-section-card">
                <div className="hn-section-head">
                  <span className="hn-section-icon amber"><Icon name="clock" size={18} /></span>
                  <div>
                    <h3>2. Giờ đón trả trẻ &amp; Chốt bếp</h3>
                  </div>
                </div>

                <div className="hn-fields-stack">
                  <div className="hn-grid-time-4">
                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-checkin">Giờ mở cửa đón *</label>
                      <input
                        id="cfg-checkin"
                        type="time"
                        required
                        disabled={!isHqAdmin}
                        value={settingsForm.standardCheckInTime}
                        onChange={(e) => setSettingsForm({ ...settingsForm, standardCheckInTime: e.target.value })}
                      />
                    </div>
                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-grace">Cho phép trễ (phút)</label>
                      <input
                        id="cfg-grace"
                        type="number"
                        min={0}
                        max={120}
                        disabled={!isHqAdmin}
                        value={settingsForm.lateGraceMinutes}
                        onChange={(e) => setSettingsForm({ ...settingsForm, lateGraceMinutes: e.target.value })}
                      />
                      <span className="hn-field-hint">Sau <strong>{lateThresholdPreview}</strong> tính đi muộn</span>
                    </div>
                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-meal-cutoff">Giờ chốt cắt ăn *</label>
                      <input
                        id="cfg-meal-cutoff"
                        type="time"
                        required
                        disabled={!isHqAdmin}
                        value={settingsForm.mealCancelCutoffTime}
                        onChange={(e) => setSettingsForm({ ...settingsForm, mealCancelCutoffTime: e.target.value })}
                      />
                    </div>
                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-checkout">Giờ trả trẻ chiều *</label>
                      <input
                        id="cfg-checkout"
                        type="time"
                        required
                        disabled={!isHqAdmin}
                        value={settingsForm.standardCheckOutTime}
                        onChange={(e) => setSettingsForm({ ...settingsForm, standardCheckOutTime: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="hn-grid-2">
                    <label className={`hn-switch-card ${settingsForm.requirePickupQrVerification ? 'is-on' : ''}`}>
                      <div className="hn-switch-copy">
                        <strong>Xác thực Mã QR khi đón trẻ</strong>
                        <span>Kiểm tra QR / người đón ủy quyền trước khi trả trẻ.</span>
                      </div>
                      <input
                        type="checkbox"
                        className="hn-switch-input"
                        disabled={!isHqAdmin}
                        checked={settingsForm.requirePickupQrVerification}
                        onChange={(e) => setSettingsForm({ ...settingsForm, requirePickupQrVerification: e.target.checked })}
                      />
                      <span className="hn-switch-pill" aria-hidden="true" />
                    </label>

                    <label className={`hn-switch-card ${settingsForm.allowParentOnlineLeave ? 'is-on' : ''}`}>
                      <div className="hn-switch-copy">
                        <strong>Phụ huynh xin nghỉ trực tuyến</strong>
                        <span>Gửi đơn báo nghỉ ngay trên Cổng Phụ huynh.</span>
                      </div>
                      <input
                        type="checkbox"
                        className="hn-switch-input"
                        disabled={!isHqAdmin}
                        checked={settingsForm.allowParentOnlineLeave}
                        onChange={(e) => setSettingsForm({ ...settingsForm, allowParentOnlineLeave: e.target.checked })}
                      />
                      <span className="hn-switch-pill" aria-hidden="true" />
                    </label>
                  </div>
                </div>
              </section>

              {isHqAdmin && (
                <div className="hn-settings-save-bar">
                  <div className={`hn-save-status ${hasUnsavedChanges ? 'dirty' : ''}`}>
                    <span className="hn-save-dot" />
                    <span>{hasUnsavedChanges ? 'Có thay đổi chưa lưu.' : 'Đã đồng bộ cấu hình.'}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 10 }}>
                    {hasUnsavedChanges && (
                      <button type="button" className="button button-secondary" disabled={savingSettings} onClick={handleResetChanges}>
                        Hoàn tác
                      </button>
                    )}
                    <button type="submit" className="button button-primary" disabled={savingSettings}>
                      <Icon name="check" size={16} />
                      {savingSettings ? 'Đang lưu...' : 'Lưu cài đặt'}
                    </button>
                  </div>
                </div>
              )}
            </form>

            <aside className="hn-settings-summary-aside">
              <div className="hn-summary-card">
                <p className="card-kicker" style={{ color: '#237B3D' }}>TÓM TẮT VẬN HÀNH</p>
                <h3 style={{ margin: '4px 0 8px', fontSize: 16, fontWeight: 800 }}>{school?.name || 'Nhà trường'}</h3>
                <div className="hn-summary-list">
                  <div className="hn-summary-row"><span>Mã trường</span><strong>{school?.code || '—'}</strong></div>
                  <div className="hn-summary-row"><span>Năm học</span><strong>{settingsForm.schoolYear}</strong></div>
                  <div className="hn-summary-row"><span>Đón – trả</span><strong>{settingsForm.standardCheckInTime} – {settingsForm.standardCheckOutTime}</strong></div>
                  <div className="hn-summary-row"><span>Đi muộn</span><strong style={{ color: '#d97706' }}>Sau {lateThresholdPreview}</strong></div>
                  <div className="hn-summary-row"><span>Chốt cắt bếp</span><strong style={{ color: '#237B3D' }}>{settingsForm.mealCancelCutoffTime}</strong></div>
                </div>
              </div>
            </aside>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 16 }}>
            <div className="classroom-summary-grid" style={{ marginBottom: 0 }}>
              <article>
                <span className="summary-badge blue"><Icon name="shield" size={20} /></span>
                <div><small>MÃ TRƯỜNG</small><strong>{school?.code || '—'}</strong></div>
              </article>
              <article>
                <span className="summary-badge green"><Icon name="building" size={20} /></span>
                <div><small>PHÂN HIỆU</small><strong>{activeCampusesCount} / {maxCampusesQuota} cơ sở</strong></div>
              </article>
              <article>
                <span className="summary-badge amber"><Icon name="grid" size={20} /></span>
                <div><small>LỚP ĐANG MỞ</small><strong>{totalClasses} lớp</strong></div>
              </article>
              <article>
                <span className="summary-badge purple"><Icon name="students" size={20} /></span>
                <div><small>SĨ SỐ / HẠN MỨC</small><strong>{totalStudents} / {maxStudentsQuota} bé (NS ≤ {maxStaffQuota})</strong></div>
              </article>
            </div>

            <section className="content-card" style={{ padding: '18px 22px' }}>
              <p className="card-kicker">GÓI PHÂN HỆ &amp; CỔNG WEBHOOK</p>
              {hasTimekeepingAddon && school?.code && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                    padding: '10px 14px',
                    margin: '8px 0 14px',
                    borderRadius: 12,
                    background: '#FAF3DF',
                    border: '1px dashed #9AE058'
                  }}
                >
                  <span style={{ fontSize: 12.5, wordBreak: 'break-all' }}>
                    Webhook: <code style={{ fontWeight: 800, color: '#165B2B' }}>{dynamicWebhookUrl}</code>
                  </span>
                  <button type="button" className="button button-secondary" onClick={copyWebhookUrl}>
                    <Icon name="copy" size={14} /> {copiedWebhook ? 'Đã sao chép!' : 'Sao chép URL'}
                  </button>
                </div>
              )}

              {Array.isArray(school?.enabledModules) && school.enabledModules.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                  {school.enabledModules.map((modKey) => (
                    <span
                      key={modKey}
                      style={{
                        padding: '5px 12px',
                        borderRadius: 999,
                        background: '#F2FCE2',
                        border: '1px solid #BCE784',
                        color: '#18622D',
                        fontSize: 12.5,
                        fontWeight: 600
                      }}
                    >
                      ✓ {MODULE_LABELS[modKey] || modKey}
                    </span>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* MODAL CẤU HÌNH PHÂN HIỆU & BỔ NHIỆM ADMIN PHÂN HIỆU / PHÓ PHỤ TRÁCH */}
        {campusModal &&
          createPortal(
            <div
              className="modal-backdrop"
              role="presentation"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget && !campusSaving) setCampusModal(null);
              }}
            >
              <form
                className="content-card classroom-form classroom-modal"
                style={{ maxWidth: 680 }}
                role="dialog"
                aria-modal="true"
                onSubmit={handleSubmitCampusModal}
              >
                <div className="card-heading">
                  <div>
                    <p className="card-kicker">
                      {campusModal.mode === 'create' ? 'TẠO PHÂN HIỆU MỚI' : `CẤU HÌNH PHÂN HIỆU · ${campusModal.originalCode}`}
                    </p>
                    <h2>{campusModal.mode === 'create' ? 'Khai báo Phân hiệu' : campusModal.name}</h2>
                  </div>
                  <button type="button" className="button button-secondary" disabled={campusSaving} onClick={() => setCampusModal(null)}>
                    Đóng
                  </button>
                </div>

                {campusModalError && <p className="form-error">{campusModalError}</p>}

                <div className="classroom-form-fields">
                  <label>
                    <span className="field-label-inline">Tên phân hiệu <span className="field-required">*</span></span>
                    <input
                      required
                      maxLength={120}
                      disabled={isBranchLocked}
                      placeholder="VD: Phân hiệu Nam"
                      value={campusModal.name}
                      onChange={(e) => setCampusModal({ ...campusModal, name: e.target.value })}
                    />
                  </label>
                  <label>
                    Mã phân hiệu
                    <input
                      maxLength={24}
                      disabled={campusModal.mode === 'edit'}
                      placeholder="VD: PH-NAM"
                      value={campusModal.code}
                      onChange={(e) => setCampusModal({ ...campusModal, code: e.target.value.toUpperCase() })}
                    />
                  </label>
                  <label>
                    Điện thoại cơ sở
                    <input
                      maxLength={25}
                      placeholder="VD: 0912345678"
                      value={campusModal.phone}
                      onChange={(e) => setCampusModal({ ...campusModal, phone: e.target.value })}
                    />
                  </label>
                  <label>
                    Người đại diện hiển thị
                    <input
                      maxLength={120}
                      placeholder="Tự điền theo Phó phụ trách nếu trống"
                      value={campusModal.managerName}
                      onChange={(e) => setCampusModal({ ...campusModal, managerName: e.target.value })}
                    />
                  </label>
                  <label>
                    Giờ mở cửa đón trẻ
                    <input
                      type="time"
                      value={campusModal.openTime}
                      onChange={(e) => setCampusModal({ ...campusModal, openTime: e.target.value })}
                    />
                  </label>
                  <label>
                    Giờ đóng cửa trả trẻ
                    <input
                      type="time"
                      value={campusModal.closeTime}
                      onChange={(e) => setCampusModal({ ...campusModal, closeTime: e.target.value })}
                    />
                  </label>
                  <label className="form-wide">
                    Địa chỉ phân hiệu
                    <input
                      maxLength={300}
                      placeholder="Nhập địa chỉ cơ sở"
                      value={campusModal.address}
                      onChange={(e) => setCampusModal({ ...campusModal, address: e.target.value })}
                    />
                  </label>
                </div>

                {/* Khối bổ nhiệm / tạo nhanh Admin Phân hiệu & Phó phụ trách (dành cho Admin Tổng trên các Phân hiệu con) */}
                {isHqAdmin && campusModal.mode === 'edit' && campusModal.originalCode !== 'CS-CHINH' && (
                  <div style={{ display: 'grid', gap: 12, marginTop: 10 }}>
                    {/* 1. Admin Phân hiệu */}
                    <div style={{ padding: '12px 14px', borderRadius: 12, background: '#F6FBF2', border: '1px solid #CFE8B4' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                        <strong style={{ fontSize: 13.5, color: '#14532D' }}>1. Tài khoản Admin Phân hiệu (Quản trị cơ sở này)</strong>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            type="button"
                            className={campusModal.adminMode === 'existing' ? 'button button-primary' : 'button button-secondary'}
                            style={{ padding: '3px 10px', fontSize: 12 }}
                            onClick={() => setCampusModal({ ...campusModal, adminMode: 'existing' })}
                          >
                            Chọn TK có sẵn
                          </button>
                          <button
                            type="button"
                            className={campusModal.adminMode === 'create_new' ? 'button button-primary' : 'button button-secondary'}
                            style={{ padding: '3px 10px', fontSize: 12 }}
                            onClick={() => setCampusModal({ ...campusModal, adminMode: 'create_new' })}
                          >
                            + Tạo TK mới
                          </button>
                        </div>
                      </div>

                      {campusModal.adminMode === 'existing' ? (
                        <select
                          value={campusModal.campusAdminUserId || ''}
                          onChange={(e) => setCampusModal({ ...campusModal, campusAdminUserId: e.target.value })}
                          style={{ width: '100%' }}
                        >
                          <option value="">-- Chưa gán Admin Phân hiệu --</option>
                          {staffCandidates
                            .filter((u) => !(u.role === 'admin' && !isBranchLockedUser(u)))
                            .map((u) => (
                              <option key={u._id} value={u._id}>
                                {u.profile?.fullName || u.username} (@{u.username}) — {u.campus || 'Cơ sở chính'}
                              </option>
                            ))}
                        </select>
                      ) : (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
                          <input
                            placeholder="Họ tên Admin PH *"
                            value={campusModal.newCampusAdmin.fullName}
                            onChange={(e) => {
                              const fullName = e.target.value;
                              setCampusModal((m) => ({
                                ...m,
                                newCampusAdmin: {
                                  ...m.newCampusAdmin,
                                  fullName,
                                  username: m.newCampusAdmin.username || suggestUsernameFromFullName(fullName, 'campus_admin')
                                }
                              }));
                            }}
                          />
                          <input
                            placeholder="Tên đăng nhập (@username) *"
                            value={campusModal.newCampusAdmin.username}
                            onChange={(e) =>
                              setCampusModal((m) => ({
                                ...m,
                                newCampusAdmin: { ...m.newCampusAdmin, username: e.target.value }
                              }))
                            }
                          />
                          <input
                            type="text"
                            placeholder="Mật khẩu (>= 8 ký tự) *"
                            value={campusModal.newCampusAdmin.password}
                            onChange={(e) =>
                              setCampusModal((m) => ({
                                ...m,
                                newCampusAdmin: { ...m.newCampusAdmin, password: e.target.value }
                              }))
                            }
                          />
                          <input
                            placeholder="Số điện thoại"
                            value={campusModal.newCampusAdmin.phone}
                            onChange={(e) =>
                              setCampusModal((m) => ({
                                ...m,
                                newCampusAdmin: { ...m.newCampusAdmin, phone: e.target.value }
                              }))
                            }
                          />
                        </div>
                      )}
                    </div>

                    {/* 2. Phó phụ trách Phân hiệu */}
                    <div style={{ padding: '12px 14px', borderRadius: 12, background: '#FFFDF6', border: '1px solid #DFD3B6' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                        <strong style={{ fontSize: 13.5, color: '#14532D' }}>2. Phó phụ trách Phân hiệu (Điều hành chuyên môn &amp; bán trú)</strong>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            type="button"
                            className={campusModal.vpMode === 'existing' ? 'button button-primary' : 'button button-secondary'}
                            style={{ padding: '3px 10px', fontSize: 12 }}
                            onClick={() => setCampusModal({ ...campusModal, vpMode: 'existing' })}
                          >
                            Chọn TK có sẵn
                          </button>
                          <button
                            type="button"
                            className={campusModal.vpMode === 'create_new' ? 'button button-primary' : 'button button-secondary'}
                            style={{ padding: '3px 10px', fontSize: 12 }}
                            onClick={() => setCampusModal({ ...campusModal, vpMode: 'create_new' })}
                          >
                            + Tạo TK mới
                          </button>
                        </div>
                      </div>

                      {campusModal.vpMode === 'existing' ? (
                        <select
                          value={campusModal.vicePrincipalUserId || ''}
                          onChange={(e) => setCampusModal({ ...campusModal, vicePrincipalUserId: e.target.value })}
                          style={{ width: '100%' }}
                        >
                          <option value="">-- Chưa gán Phó phụ trách --</option>
                          {staffCandidates
                            .filter((u) => u.role !== 'admin')
                            .map((u) => (
                              <option key={u._id} value={u._id}>
                                {u.profile?.fullName || u.username} (@{u.username}) — {u.campus || 'Cơ sở chính'}
                              </option>
                            ))}
                        </select>
                      ) : (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
                          <input
                            placeholder="Họ tên Phó phụ trách *"
                            value={campusModal.newVicePrincipal.fullName}
                            onChange={(e) => {
                              const fullName = e.target.value;
                              setCampusModal((m) => ({
                                ...m,
                                newVicePrincipal: {
                                  ...m.newVicePrincipal,
                                  fullName,
                                  username: m.newVicePrincipal.username || suggestUsernameFromFullName(fullName, 'vice_principal')
                                }
                              }));
                            }}
                          />
                          <input
                            placeholder="Tên đăng nhập (@username) *"
                            value={campusModal.newVicePrincipal.username}
                            onChange={(e) =>
                              setCampusModal((m) => ({
                                ...m,
                                newVicePrincipal: { ...m.newVicePrincipal, username: e.target.value }
                              }))
                            }
                          />
                          <input
                            type="text"
                            placeholder="Mật khẩu (>= 8 ký tự) *"
                            value={campusModal.newVicePrincipal.password}
                            onChange={(e) =>
                              setCampusModal((m) => ({
                                ...m,
                                newVicePrincipal: { ...m.newVicePrincipal, password: e.target.value }
                              }))
                            }
                          />
                          <input
                            placeholder="Số điện thoại"
                            value={campusModal.newVicePrincipal.phone}
                            onChange={(e) =>
                              setCampusModal((m) => ({
                                ...m,
                                newVicePrincipal: { ...m.newVicePrincipal, phone: e.target.value }
                              }))
                            }
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="form-actions" style={{ marginTop: 14 }}>
                  <button type="button" className="button button-secondary" disabled={campusSaving} onClick={() => setCampusModal(null)}>
                    Hủy
                  </button>
                  <button type="submit" className="button button-primary" disabled={campusSaving}>
                    {campusSaving ? 'Đang lưu...' : 'Lưu cấu hình Phân hiệu'}
                  </button>
                </div>
              </form>
            </div>,
            document.body
          )}
      </section>
    </AppShell>
  );
}
