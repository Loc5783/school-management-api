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
import { getStoredTenant, getStoredUser } from '../utils/storage';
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

// Đã đồng bộ nhãn MODULE_LABELS từ trung tâm `tenantModules.js`

/**
 * Cộng số phút cho phép trễ vào giờ mở cửa đón trẻ để hiển thị mốc giờ tính đi muộn trực quan.
 */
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
 * Trang Quản trị Cài đặt Vận hành & Hồ sơ Phân hiệu dành cho Admin Phân hiệu Trường (`role === 'admin'`).
 *
 * Bố cục tách bạch rõ 2 chế độ:
 * - `/campuses?tab=settings`: Đưa ngay biểu mẫu 3 khối gọn gàng + cột Tóm tắt trực quan lên đầu màn hình (không bị đẩy trôi xuống đáy).
 * - `/campuses`: Hiển thị 4 thẻ chỉ số tổng quan, lối tắt điều hành, hồ sơ phân hiệu, đường dẫn nhận điểm danh động và gói phần mềm.
 */
export default function SchoolCampusManagement() {
  const [searchParams, setSearchParams] = useSearchParams();
  const storedUser = getStoredUser() || {};
  const userRole = storedUser.role;
  const isAdmin = userRole === 'admin';
  const isVendorSupport = Boolean(storedUser.isVendorSupport || localStorage.getItem('superadmin_token'));

  // Mặc định mở thẳng tab đầu tiên "Cài đặt Vận hành Nhà trường"; chuyển sang tab "Hồ sơ Nhà trường & Gói Phần mềm" qua ?tab=overview
  const activeTab = searchParams.get('tab') === 'overview' ? 'overview' : 'settings';
  const switchTab = (nextTab) => {
    const next = new URLSearchParams(searchParams);
    if (nextTab === 'settings') next.delete('tab');
    else next.set('tab', nextTab);
    setSearchParams(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const [school, setSchool] = useState(null);
  const [primaryCampus, setPrimaryCampus] = useState(null);
  const [campuses, setCampuses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const [settingsForm, setSettingsForm] = useState(DEFAULT_SCHOOL_SETTINGS);
  const [savedSnapshot, setSavedSnapshot] = useState(DEFAULT_SCHOOL_SETTINGS);
  const [savingSettings, setSavingSettings] = useState(false);

  // Quản lý trực tiếp Danh sách Đa Phân hiệu (Thêm / Sửa / Tạm ngưng / Xóa phân hiệu trống)
  const [campusModal, setCampusModal] = useState(null); // { mode: 'create' | 'edit', originalCode?: string, code, name, address, phone, managerName, openTime, closeTime, maxClassrooms, notes, isActive }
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
    } catch (err) {
      setNotice({
        type: 'error',
        text: toFriendlyVietnameseNotice(err, 'Chưa tải được thông tin cài đặt của phân hiệu. Bạn hãy bấm Làm mới để thử lại nhé.')
      });
    } finally {
      setLoading(false);
    }
  }, []);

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
    if (!isAdmin || savingSettings) return;
    const cleanHotline = settingsForm.hotline.trim();
    if (cleanHotline && (!/^[0-9+().\s-]{6,30}$/.test(cleanHotline) || cleanHotline.replace(/\D/g, '').length < 6)) {
      setNotice({
        type: 'error',
        text: 'Điện thoại / Hotline văn phòng không hợp lệ (chỉ nhập chữ số, khoảng trắng hoặc +, -, () từ 6–15 chữ số).'
      });
      return;
    }
    const cleanEmail = settingsForm.contactEmail.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setNotice({
        type: 'error',
        text: 'Email liên hệ văn phòng trường không đúng định dạng (ví dụ: vanphong@truong.edu.vn).'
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

      setNotice({
        type: 'success',
        text: 'Đã lưu thành công toàn bộ cài đặt vận hành cho nhà trường!'
      });
      await load();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setNotice({
        type: 'error',
        text: toFriendlyVietnameseNotice(err, 'Chưa lưu được cài đặt của nhà trường. Bạn vui lòng kiểm tra lại các ô vừa nhập nhé.')
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const dynamicWebhookUrl = school?.code
    ? `${window.location.origin}/api/attendance/webhook/token/<KHOA-BI-MAT-TAI-MUC-MAY-CHAM-CONG>/${school.code}`
    : `${window.location.origin}/api/attendance/webhook`;

  const copyWebhookUrl = async () => {
    if (!school?.code) return;
    try {
      await navigator.clipboard.writeText(dynamicWebhookUrl);
      setCopiedWebhook(true);
      window.setTimeout(() => setCopiedWebhook(false), 2200);
    } catch {
      // ignore clipboard restriction
    }
  };

  const totalClasses = campuses.reduce((sum, c) => sum + (c.classCount || 0), 0);
  const totalStudents = campuses.reduce((sum, c) => sum + (c.studentCount || 0), 0);
  const maxCampusesQuota = school?.quotas?.maxCampuses || 3;
  const activeCampusesCount = campuses.filter((c) => c.isActive !== false && !c.isPlatformLocked).length;
  const maxStudentsQuota = school?.quotas?.maxStudents || 800;
  const maxStaffQuota = school?.quotas?.maxStaff || 200;

  const openCreateCampusModal = () => {
    if (activeCampusesCount >= maxCampusesQuota) {
      setNotice({
        type: 'error',
        text: `Đã đạt giới hạn tối đa ${maxCampusesQuota} phân hiệu đang hoạt động theo gói cấp phép của trường. Vui lòng liên hệ Quản trị hệ thống để nâng hạn mức.`
      });
      return;
    }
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
      isActive: true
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
      isActive: cp.isActive !== false
    });
  };

  const handleSubmitCampusModal = async (e) => {
    e.preventDefault();
    if (!campusModal || campusSaving) return;
    const cleanName = String(campusModal.name || '').trim();
    if (!cleanName) {
      setCampusModalError('Vui lòng nhập tên phân hiệu / cơ sở.');
      return;
    }
    const cleanModalPhone = String(campusModal.phone || '').trim();
    if (cleanModalPhone && (!/^[0-9+().\s-]{6,30}$/.test(cleanModalPhone) || cleanModalPhone.replace(/\D/g, '').length < 6)) {
      setCampusModalError('Số điện thoại phân hiệu không hợp lệ (cần từ 6–15 chữ số, không chứa chữ cái).');
      return;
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
      if (campusModal.mode === 'create') {
        await createCampus(payload);
        setNotice({ type: 'success', text: `Đã thêm phân hiệu mới "${cleanName}" thành công!` });
      } else {
        await updateCampus(campusModal.originalCode, payload);
        setNotice({ type: 'success', text: `Đã cập nhật thông tin "${cleanName}" và đồng bộ tự động sang Lớp học & Nhân sự.` });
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
    if (!isAdmin || busyCampusCode) return;
    const nextActive = cp.isActive === false;
    if (!nextActive && cp.code === 'CS-CHINH') {
      setNotice({ type: 'error', text: 'Không thể tạm ngưng phân hiệu gốc của nhà trường.' });
      return;
    }
    const confirmed = await confirmAction(
      nextActive
        ? `Xác nhận kích hoạt mở lại phân hiệu "${cp.name}" (${cp.code})?`
        : `Xác nhận tạm ngưng phân hiệu "${cp.name}" (${cp.code})?\n\nLưu ý: Khi phân hiệu tạm ngưng, hệ thống sẽ chặn mở lớp mới hoặc bổ nhiệm thêm nhân sự vào cơ sở này.`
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
      setNotice({ type: 'error', text: err.response?.data?.message || 'Không thể cập nhật trạng thái phân hiệu.' });
    } finally {
      setBusyCampusCode('');
    }
  };

  const handleDeleteCampus = async (cp) => {
    if (!isAdmin || cp.code === 'CS-CHINH' || busyCampusCode) return;
    if ((cp.classCount || 0) > 0) {
      setNotice({
        type: 'error',
        text: `Không thể xóa phân hiệu đang có ${cp.classCount} lớp học hoạt động. Vui lòng chuyển lớp sang phân hiệu khác hoặc dùng nút Tạm ngưng.`
      });
      return;
    }
    if ((cp.staffCount || 0) > 0) {
      setNotice({
        type: 'error',
        text: `Không thể xóa phân hiệu đang có ${cp.staffCount} nhân sự đang làm việc. Vui lòng chuyển nhân sự sang phân hiệu khác hoặc dùng nút Tạm ngưng.`
      });
      return;
    }
    if (!(await confirmAction(`Xác nhận xóa phân hiệu "${cp.name}"? (Chỉ xóa được khi chưa có lớp học hoặc nhân sự gắn vào phân hiệu này)`))) {
      return;
    }
    setBusyCampusCode(cp.code);
    try {
      await deleteCampus(cp.code);
      setNotice({ type: 'success', text: `Đã xóa phân hiệu "${cp.name}".` });
      await load();
    } catch (err) {
      setNotice({ type: 'error', text: err.response?.data?.message || 'Không thể xóa phân hiệu này.' });
    } finally {
      setBusyCampusCode('');
    }
  };
  const canOpenDevices = isRouteAllowedByTenant('/devices');
  const canOpenAccounts = isRouteAllowedByTenant('/accounts');
  const canOpenClassrooms = isRouteAllowedByTenant('/classrooms');
  const hasTimekeepingAddon = isTenantModuleEnabled('timekeeping');

  return (
    <AppShell
      title={
        activeTab === 'settings'
          ? 'Cài đặt Vận hành Nhà trường'
          : isAdmin
            ? 'Hồ sơ Nhà trường & Gói Phần mềm'
            : 'Thông tin Nhà trường'
      }
      subtitle={
        activeTab === 'settings'
          ? 'Thiết lập thông tin liên hệ, khung giờ đón trả trẻ, giờ chốt suất ăn bếp và quy tắc an toàn của nhà trường.'
          : 'Theo dõi quy mô lớp học, thông tin nhà trường, đường dẫn nhận điểm danh tự động và các phân hệ được cấp phép.'
      }
      actions={(
        <div className="toolbar-buttons">
          <button type="button" className="button button-secondary" onClick={load} disabled={loading} aria-busy={loading}>
            <Icon name="refresh" size={15} /> {loading ? 'Đang làm mới...' : 'Làm mới'}
          </button>
          {isAdmin && canOpenDevices && (
            <Link className="button button-primary" to="/devices">
              <Icon name="clock" size={15} /> Máy chấm công &amp; Cầu nối nội bộ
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
              padding: '12px 18px',
              marginBottom: 18,
              borderRadius: 14,
              background: 'linear-gradient(115deg, #fffbeb, #fef3c7)',
              border: '1px solid #fcd34d',
              color: '#92400e',
              fontSize: 13
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Icon name="wrench" size={16} />
              <span>
                <strong>Phiên Hỗ trợ Kỹ thuật (SuperAdmin):</strong> Đang hỗ trợ cấu hình trực tiếp cho{' '}
                <strong>{school?.name || '—'} ({school?.code || '—'})</strong>.
              </span>
            </div>
            {canOpenDevices && (
              <Link className="button button-secondary" to="/devices" style={{ minHeight: 36 }}>
                Quét &amp; Gán Máy Chấm Công →
              </Link>
            )}
          </div>
        )}

        {/* THANH CHUYỂN CHẾ ĐỘ NGAY ĐẦU TRANG — KHÔNG ĐẨY BIỂU MẪU TRÔI XUỐNG DƯỚI */}
        <div className="account-tabs" style={{ marginBottom: 20 }}>
          <button
            type="button"
            className={activeTab === 'settings' ? 'active' : ''}
            onClick={() => switchTab('settings')}
          >
            <Icon name="settings" size={15} />
            <span>Cài đặt Vận hành Nhà trường</span>
          </button>
          <button
            type="button"
            className={activeTab === 'overview' ? 'active' : ''}
            onClick={() => switchTab('overview')}
          >
            <Icon name="shield" size={15} />
            <span>Hồ sơ Nhà trường &amp; Gói Phần mềm</span>
          </button>
        </div>

        {notice && (
          <div
            className={notice.type === 'error' ? 'form-error' : 'timekeeping-notice success'}
            role="status"
            style={{ marginBottom: 18, fontSize: 13 }}
          >
            <Icon name={notice.type === 'error' ? 'alertCircle' : 'check'} size={16} />
            <span>{notice.text}</span>
          </div>
        )}

        {/* KHỐI QUẢN LÝ ĐA PHÂN HIỆU TRỰC QUAN — HIỂN THỊ NGAY ĐẦU TRANG CHO ADMIN & BGH */}
        {!loading && (
          <section
            className="content-card"
            style={{
              padding: '20px 24px',
              marginBottom: 20,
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
                gap: 12,
                marginBottom: 14
              }}
            >
              <div>
                <p className="card-kicker" style={{ color: '#1B6B32' }}>
                  HỆ THỐNG PHÂN HIỆU / CƠ SỞ TRỰC THUỘC ({activeCampusesCount} / {maxCampusesQuota} PHÂN HIỆU ĐANG HOẠT ĐỘNG)
                </p>
                <h3 style={{ margin: '4px 0 2px', fontSize: 18, color: '#0f172a' }}>
                  Danh sách Phân hiệu đang vận hành của {school?.name || 'Nhà trường'}
                </h3>
                <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>
                  Mỗi Lớp học, Nhân sự và Máy chấm công đều gắn với một Phân hiệu chuẩn trong danh sách này để tách bạch báo cáo &amp; tránh nhập sai tên phân hiệu.
                </p>
              </div>

              {isAdmin && (
                <button
                  type="button"
                  className={activeCampusesCount >= maxCampusesQuota ? 'button button-secondary' : 'button button-primary'}
                  title={
                    activeCampusesCount >= maxCampusesQuota
                      ? `Trường đã đạt giới hạn tối đa ${maxCampusesQuota} phân hiệu đang hoạt động theo gói cấp phép`
                      : 'Thêm phân hiệu / cơ sở mới cho trường'
                  }
                  onClick={openCreateCampusModal}
                >
                  <Icon name="plus" size={16} />
                  <span>+ Thêm Phân hiệu mới</span>
                </button>
              )}
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                gap: 14
              }}
            >
              {campuses.map((cp, idx) => (
                <article
                  key={cp.code || idx}
                  style={{
                    padding: '15px 16px',
                    borderRadius: 14,
                    background: cp.isActive === false ? '#F8FAFC' : '#FFFFFF',
                    border: cp.isActive === false ? '1px dashed #CBD5E1' : '1.5px solid #D5EAB8',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    boxShadow: '0 4px 12px rgba(27, 107, 50, 0.05)'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 800,
                            padding: '2px 8px',
                            borderRadius: 999,
                            background: '#EBF8DA',
                            color: '#1B6B32'
                          }}
                        >
                          Mã: {cp.code}
                        </span>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 800,
                            padding: '2px 8px',
                            borderRadius: 999,
                            background: cp.isActive === false ? '#FEE2E2' : '#DCFCE7',
                            color: cp.isActive === false ? '#991B1B' : '#166534'
                          }}
                        >
                          {cp.platformLocked ? 'Bị Quản trị hệ thống khóa' : cp.isActive === false ? 'Tạm ngưng' : 'Đang hoạt động'}
                        </span>
                      </div>
                      <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 8, fontSize: 16, color: '#0F172A' }}>
                        <Icon name="mapPin" size={16} />
                        <span>{cp.name}</span>
                      </strong>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 13 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 8, background: '#FAF3DF', border: '1px solid #E5D9BE', fontWeight: 700, color: '#0F172A' }}>
                      <Icon name="building" size={14} /> {cp.classCount || 0} lớp
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 8, background: '#FAF3DF', border: '1px solid #E5D9BE', fontWeight: 700, color: '#0F172A' }}>
                      <Icon name="graduationCap" size={14} /> {cp.studentCount || 0} trẻ
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 8, background: '#FAF3DF', border: '1px solid #E5D9BE', fontWeight: 700, color: '#0F172A' }}>
                      <Icon name="users" size={14} /> {cp.staffCount || 0} nhân sự
                    </span>
                  </div>

                  <div style={{ fontSize: 13.5, color: '#334155', lineHeight: 1.6 }}>
                    <div>• Địa chỉ: <strong style={{ color: '#0F172A' }}>{cp.address || 'Chưa cập nhật'}</strong></div>
                    <div>
                      • Phụ trách: <strong style={{ color: '#0F172A' }}>{cp.managerName || '—'}</strong>
                      {cp.phone ? ` · SĐT: ${cp.phone}` : ''}
                    </div>
                    <div>• Giờ mở – đóng cửa: <strong style={{ color: '#0F172A' }}>{cp.openTime || '07:00'} – {cp.closeTime || '16:30'}</strong></div>
                    {cp.platformLocked && (
                      <div style={{ marginTop: 6, color: '#991B1B', fontWeight: 700 }}>
                        • Phân hiệu đang bị Quản trị hệ thống khóa{cp.platformLockReason ? ` (Lý do: ${cp.platformLockReason})` : ''}. Liên hệ Quản trị hệ thống để mở lại.
                      </div>
                    )}
                  </div>

                  {isAdmin && (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 'auto', paddingTop: 10, borderTop: '1px solid #EAE0C8' }}>
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ padding: '6px 13px', fontSize: 13 }}
                        onClick={() => openEditCampusModal(cp)}
                      >
                        <Icon name="edit" size={14} /> Sửa thông tin
                      </button>
                      {cp.code !== 'CS-CHINH' && !cp.platformLocked && (
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ padding: '5px 11px', fontSize: 12 }}
                          disabled={Boolean(busyCampusCode)}
                          onClick={() => handleToggleCampusActive(cp)}
                        >
                          {cp.isActive === false ? 'Kích hoạt lại' : 'Tạm ngưng'}
                        </button>
                      )}
                      {cp.code !== 'CS-CHINH' && (
                        <button
                          type="button"
                          className={(cp.classCount || 0) > 0 || (cp.staffCount || 0) > 0 ? 'button button-secondary' : 'button button-danger'}
                          style={
                            (cp.classCount || 0) > 0 || (cp.staffCount || 0) > 0
                              ? {
                                padding: '5px 11px',
                                fontSize: 12,
                                borderColor: '#FCD34D',
                                background: '#FFFBEB',
                                color: '#B45309',
                                fontWeight: 700
                              }
                              : { padding: '5px 11px', fontSize: 12 }
                          }
                          disabled={Boolean(busyCampusCode)}
                          onClick={() => handleDeleteCampus(cp)}
                        >
                          Xóa
                        </button>
                      )}
                    </div>
                  )}
                </article>
              ))}
            </div>
          </section>
        )}

        {loading ? (
          <div className="content-card inline-loader">
            <span className="loading-orb" />
            Đang tải thông tin cấu hình của nhà trường...
          </div>
        ) : activeTab === 'settings' ? (
          /* ─── CHẾ ĐỘ 1: BIỂU MẪU CÀI ĐẶT VẬN HÀNH 3 KHỐI CÂN ĐỐI + CỘT TÓM TẮT TRỰC QUAN ─── */
          <div className="hn-campus-settings-layout">
            <form
              className="hn-campus-settings-form"
              autoComplete="off"
              onSubmit={handleSaveCampusSettings}
            >
              {/* KHỐI 1: THÔNG TIN ĐƠN VỊ & LIÊN HỆ NHÀ TRƯỜNG */}
              <section className="hn-form-section-card">
                <div className="hn-section-head">
                  <span className="hn-section-icon blue">
                    <Icon name="shield" size={20} />
                  </span>
                  <div>
                    <h3>1. Thông tin Đại diện &amp; Liên hệ của Nhà trường</h3>
                    <p>
                      Hiển thị trên phiếu thông báo, sổ liên lạc điện tử và thông tin liên hệ dành cho phụ huynh của{' '}
                      <strong>{school?.name || 'nhà trường'}</strong>.
                    </p>
                  </div>
                </div>

                <div className="hn-fields-stack">
                  <div className="hn-grid-contact-top">
                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-school-year">
                        Năm học áp dụng <span className="hn-field-req">*</span>
                      </label>
                      <input
                        id="cfg-school-year"
                        required
                        disabled={!isAdmin}
                        placeholder="2026-2027"
                        value={settingsForm.schoolYear}
                        onChange={(e) => setSettingsForm({ ...settingsForm, schoolYear: e.target.value })}
                      />
                    </div>

                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-manager-name">
                        Người phụ trách / Hiệu trưởng
                      </label>
                      <input
                        id="cfg-manager-name"
                        disabled={!isAdmin}
                        maxLength={120}
                        placeholder="VD: Cô Nguyễn Thị Minh"
                        value={settingsForm.managerName}
                        onChange={(e) => setSettingsForm({ ...settingsForm, managerName: e.target.value })}
                      />
                    </div>

                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-hotline">
                        Điện thoại / Hotline văn phòng
                      </label>
                      <input
                        id="cfg-hotline"
                        disabled={!isAdmin}
                        maxLength={30}
                        placeholder="VD: 0243 888 9999"
                        value={settingsForm.hotline}
                        onChange={(e) => setSettingsForm({ ...settingsForm, hotline: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="hn-grid-contact-bottom">
                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-email">
                        Email liên hệ chính thức
                      </label>
                      <input
                        id="cfg-email"
                        type="email"
                        disabled={!isAdmin}
                        placeholder="vanphong@ten-truong.edu.vn"
                        value={settingsForm.contactEmail}
                        onChange={(e) => setSettingsForm({ ...settingsForm, contactEmail: e.target.value })}
                      />
                    </div>

                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-address">
                        Địa chỉ nhà trường
                      </label>
                      <input
                        id="cfg-address"
                        disabled={!isAdmin}
                        maxLength={300}
                        placeholder="Số nhà, đường/phố, phường/xã, quận/huyện, tỉnh/thành phố"
                        value={settingsForm.headquartersAddress}
                        onChange={(e) => setSettingsForm({ ...settingsForm, headquartersAddress: e.target.value })}
                      />
                    </div>
                  </div>
                </div>
              </section>

              {/* KHỐI 2: KHUNG GIỜ ĐÓN TRẢ TRẺ & CHỐT SUẤT ĂN BẾP */}
              <section className="hn-form-section-card">
                <div className="hn-section-head">
                  <span className="hn-section-icon amber">
                    <Icon name="clock" size={20} />
                  </span>
                  <div>
                    <h3>2. Khung giờ Đón trả trẻ &amp; Chốt suất ăn Bếp</h3>
                    <p>
                      Làm mốc tự động phân loại <strong>Đúng giờ / Đi muộn</strong> khi trẻ quét khuôn mặt tại máy chấm công và chốt số lượng khẩu phần nấu trong ngày cho nhà bếp.
                    </p>
                  </div>
                </div>

                <div className="hn-fields-stack">
                  <div className="hn-grid-time-4">
                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-checkin">
                        Giờ mở cửa đón trẻ <span className="hn-field-req">*</span>
                      </label>
                      <input
                        id="cfg-checkin"
                        type="time"
                        required
                        disabled={!isAdmin}
                        value={settingsForm.standardCheckInTime}
                        onChange={(e) => setSettingsForm({ ...settingsForm, standardCheckInTime: e.target.value })}
                      />
                      <span className="hn-field-hint">Giờ bắt đầu ca đón sáng</span>
                    </div>

                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-grace">
                        Cho phép trễ tối đa
                      </label>
                      <div className="hn-input-suffix-wrap">
                        <input
                          id="cfg-grace"
                          type="number"
                          min={0}
                          max={120}
                          disabled={!isAdmin}
                          value={settingsForm.lateGraceMinutes}
                          onChange={(e) => setSettingsForm({ ...settingsForm, lateGraceMinutes: e.target.value })}
                        />
                        <span className="hn-input-suffix-tag">phút</span>
                      </div>
                      <span className="hn-field-hint">
                        Quét sau <strong>{lateThresholdPreview}</strong> tính đi muộn
                      </span>
                    </div>

                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-meal-cutoff">
                        Giờ chốt báo nghỉ bếp <span className="hn-field-req">*</span>
                      </label>
                      <input
                        id="cfg-meal-cutoff"
                        type="time"
                        required
                        disabled={!isAdmin}
                        value={settingsForm.mealCancelCutoffTime}
                        onChange={(e) => setSettingsForm({ ...settingsForm, mealCancelCutoffTime: e.target.value })}
                      />
                      <span className="hn-field-hint">Báo nghỉ trước giờ này được trừ ăn</span>
                    </div>

                    <div className="hn-field">
                      <label className="hn-field-label" htmlFor="cfg-checkout">
                        Giờ trả trẻ buổi chiều <span className="hn-field-req">*</span>
                      </label>
                      <input
                        id="cfg-checkout"
                        type="time"
                        required
                        disabled={!isAdmin}
                        value={settingsForm.standardCheckOutTime}
                        onChange={(e) => setSettingsForm({ ...settingsForm, standardCheckOutTime: e.target.value })}
                      />
                      <span className="hn-field-hint">Giờ tan học chuẩn chiều</span>
                    </div>
                  </div>

                  <div className="hn-field">
                    <label className="hn-field-label" htmlFor="cfg-gate-notes">
                      Hướng dẫn đón trả trẻ tại cổng trường
                    </label>
                    <textarea
                      id="cfg-gate-notes"
                      rows={2}
                      disabled={!isAdmin}
                      maxLength={300}
                      placeholder="VD: Cổng chính mở từ 06:45 sáng; phụ huynh đưa đón bé vui lòng quét khuôn mặt hoặc xuất trình mã QR tại sảnh tầng 1..."
                      value={settingsForm.campusNotes}
                      onChange={(e) => setSettingsForm({ ...settingsForm, campusNotes: e.target.value })}
                    />
                  </div>
                </div>
              </section>

              {/* KHỐI 3: QUY TẮC AN TOÀN ĐÓN TRẢ & CHÂN TRANG PHIẾU THU */}
              <section className="hn-form-section-card">
                <div className="hn-section-head">
                  <span className="hn-section-icon green">
                    <Icon name="check" size={20} />
                  </span>
                  <div>
                    <h3>3. Quy tắc An toàn Đón trả &amp; Ghi chú Phiếu thu</h3>
                    <p>
                      Bật/tắt quy trình kiểm tra người đón hộ tại cổng và lời nhắn cuối phiếu thu học phí gửi tới phụ huynh.
                    </p>
                  </div>
                </div>

                <div className="hn-fields-stack">
                  <div className="hn-grid-2">
                    <label className={`hn-switch-card ${settingsForm.requirePickupQrVerification ? 'is-on' : ''}`}>
                      <div className="hn-switch-copy">
                        <strong>Bắt buộc xác thực Mã QR khi bàn giao trẻ</strong>
                        <span>
                          Giáo viên và bảo vệ kiểm tra Mã QR hoặc danh sách người đón đã đăng ký trước khi giao trẻ về nhà.
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        className="hn-switch-input"
                        disabled={!isAdmin}
                        checked={settingsForm.requirePickupQrVerification}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, requirePickupQrVerification: e.target.checked })
                        }
                      />
                      <span className="hn-switch-pill" aria-hidden="true" />
                    </label>

                    <label className={`hn-switch-card ${settingsForm.allowParentOnlineLeave ? 'is-on' : ''}`}>
                      <div className="hn-switch-copy">
                        <strong>Cho phép Phụ huynh gửi đơn xin nghỉ trực tuyến</strong>
                        <span>
                          Phụ huynh có thể báo nghỉ cho bé ngay trên ứng dụng Web để giáo viên chủ nhiệm và nhà bếp nắm số lượng kịp thời.
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        className="hn-switch-input"
                        disabled={!isAdmin}
                        checked={settingsForm.allowParentOnlineLeave}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, allowParentOnlineLeave: e.target.checked })
                        }
                      />
                      <span className="hn-switch-pill" aria-hidden="true" />
                    </label>
                  </div>

                  <div className="hn-field">
                    <label className="hn-field-label" htmlFor="cfg-receipt-footer">
                      Lời nhắn cuối Phiếu thu học phí &amp; Thông báo gửi Phụ huynh
                    </label>
                    <textarea
                      id="cfg-receipt-footer"
                      rows={2}
                      disabled={!isAdmin}
                      maxLength={300}
                      placeholder="VD: Mọi thắc mắc về học phí và khẩu phần ăn, Quý Phụ huynh vui lòng liên hệ Văn phòng Nhà trường trong giờ hành chính."
                      value={settingsForm.internalAnnouncementFooter}
                      onChange={(e) => setSettingsForm({ ...settingsForm, internalAnnouncementFooter: e.target.value })}
                    />
                  </div>
                </div>
              </section>

              {/* THANH HÀNH ĐỘNG LƯU CÀI ĐẶT RÕ RÀNG, THOÁNG ĐÃNG */}
              {isAdmin && (
                <div className="hn-settings-save-bar">
                  <div className={`hn-save-status ${hasUnsavedChanges ? 'dirty' : ''}`}>
                    <span className="hn-save-dot" />
                    <span>
                      {hasUnsavedChanges
                        ? 'Bạn có thay đổi mới chưa lưu — hãy bấm Lưu cài đặt để áp dụng cho nhà trường.'
                        : 'Toàn bộ thông số đang đồng bộ với cấu hình hiện hành của nhà trường.'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    {hasUnsavedChanges && (
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={savingSettings}
                        onClick={handleResetChanges}
                      >
                        Hoàn tác thay đổi
                      </button>
                    )}
                    <button type="submit" className="button button-primary" disabled={savingSettings}>
                      <Icon name="check" size={16} />
                      {savingSettings ? 'Đang lưu cài đặt...' : 'Lưu cài đặt nhà trường'}
                    </button>
                  </div>
                </div>
              )}
            </form>

            {/* CỘT TÓM TẮT TRỰC QUAN BÊN PHẢI */}
            <aside className="hn-settings-summary-aside">
              <div className="hn-summary-card">
                <p className="card-kicker" style={{ color: '#237B3D' }}>TÓM TẮT ĐANG ÁP DỤNG</p>
                <h3 style={{ margin: '4px 0 4px', fontSize: 16, fontWeight: 800, color: '#0f172a' }}>
                  {school?.name || 'Nhà trường'}
                </h3>
                <p style={{ margin: 0, fontSize: 12.2, color: '#64748b', lineHeight: 1.45 }}>
                  Bảng xem nhanh các mốc vận hành tự động của trường <strong>{school?.code || '—'}</strong>.
                </p>

                <div className="hn-summary-list">
                  <div className="hn-summary-row">
                    <span>Mã trường học</span>
                    <strong>{school?.code || '—'}</strong>
                  </div>
                  <div className="hn-summary-row">
                    <span>Năm học</span>
                    <strong>{settingsForm.schoolYear || '—'}</strong>
                  </div>
                  <div className="hn-summary-row">
                    <span>Khung giờ đón – trả</span>
                    <strong>{settingsForm.standardCheckInTime} – {settingsForm.standardCheckOutTime}</strong>
                  </div>
                  <div className="hn-summary-row">
                    <span>Mốc tính đi muộn</span>
                    <strong style={{ color: '#d97706' }}>Sau {lateThresholdPreview}</strong>
                  </div>
                  <div className="hn-summary-row">
                    <span>Chốt cắt suất bếp</span>
                    <strong style={{ color: '#237B3D' }}>{settingsForm.mealCancelCutoffTime}</strong>
                  </div>
                  <div className="hn-summary-row">
                    <span>Quét QR đón trẻ</span>
                    <strong style={{ color: settingsForm.requirePickupQrVerification ? '#15803d' : '#64748b' }}>
                      {settingsForm.requirePickupQrVerification ? 'Đang bật' : 'Tắt'}
                    </strong>
                  </div>
                </div>
              </div>

              {isAdmin && (
                <div className="hn-summary-card" style={{ background: '#FFFDF7', borderColor: '#DFD3B6' }}>
                  <p className="card-kicker">LỐI TẮT QUẢN TRỊ NHÀ TRƯỜNG</p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
                    {canOpenAccounts && (
                      <Link
                        to="/accounts"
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
                          color: '#0f172a'
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <Icon name="users" size={15} /> Cấp Tài khoản Chức năng
                        </span>
                        <Icon name="chevronRight" size={15} />
                      </Link>
                    )}
                    {canOpenClassrooms && (
                      <Link
                        to="/classrooms"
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
                          color: '#0f172a'
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <Icon name="classes" size={15} /> Quản lý Khung Lớp học
                        </span>
                        <Icon name="chevronRight" size={15} />
                      </Link>
                    )}
                    {canOpenDevices && (
                      <Link
                        to="/devices"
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
                          color: '#0f172a'
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <Icon name="clock" size={15} /> Máy chấm công &amp; Khuôn mặt
                        </span>
                        <Icon name="chevronRight" size={15} />
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </aside>
          </div>
        ) : (
          /* ─── CHẾ ĐỘ 2: HỒ SƠ NHÀ TRƯỜNG, CHỈ SỐ TỔNG QUAN & GÓI PHẦN MỀM ─── */
          <div style={{ display: 'grid', gap: 20 }}>
            <div className="classroom-summary-grid" style={{ marginBottom: 0 }}>
              <article>
                <span className="summary-badge blue"><Icon name="shield" size={20} /></span>
                <div>
                  <small>MÃ ĐỊNH DANH TRƯỜNG</small>
                  <strong>{school?.code || 'HOANANG'}</strong>
                </div>
              </article>
              <article>
                <span className="summary-badge amber"><Icon name="clock" size={20} /></span>
                <div>
                  <small>GIỜ ĐÓN – TRẢ TRẺ CHUẨN</small>
                  <strong>{settingsForm.standardCheckInTime} – {settingsForm.standardCheckOutTime}</strong>
                </div>
              </article>
              <article>
                <span className="summary-badge green"><Icon name="grid" size={20} /></span>
                <div>
                  <small>SỐ LỚP HỌC ĐANG MỞ</small>
                  <strong>{totalClasses} lớp học</strong>
                </div>
              </article>
              <article>
                <span className="summary-badge purple"><Icon name="students" size={20} /></span>
                <div>
                  <small>SĨ SỐ / HẠN MỨC CẤP PHÉP</small>
                  <strong>{totalStudents} / {maxStudentsQuota} bé</strong>
                </div>
              </article>
            </div>

            <section className="content-card" style={{ padding: '24px 26px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap', marginBottom: 18 }}>
                <div>
                  <p className="card-kicker">THÔNG TIN ĐƠN VỊ TRƯỜNG HỌC</p>
                  <h2 style={{ margin: '4px 0 6px', fontSize: 20, color: '#0f172a' }}>
                    {school?.name || 'Trường Mầm non'} ({school?.code || '—'})
                  </h2>
                  <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>
                    Thông tin hồ sơ và định mức hoạt động của nhà trường. Bấm <strong>Chỉnh sửa cài đặt nhà trường</strong> để đổi giờ đón trả, hotline hoặc địa chỉ.
                  </p>
                </div>
                {isAdmin && (
                  <button type="button" className="button button-primary" onClick={() => switchTab('settings')}>
                    <Icon name="settings" size={15} /> Chỉnh sửa cài đặt nhà trường
                  </button>
                )}
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                  gap: 14
                }}
              >
                <div style={{ padding: '14px 16px', borderRadius: 12, background: '#FAF3DF', border: '1px solid #DFD3B6' }}>
                  <small style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#64748b', marginBottom: 4 }}>ĐỊA CHỈ NHÀ TRƯỜNG</small>
                  <strong style={{ fontSize: 13.5, color: '#0f172a' }}>{settingsForm.headquartersAddress || 'Chưa cập nhật địa chỉ'}</strong>
                </div>
                <div style={{ padding: '14px 16px', borderRadius: 12, background: '#FAF3DF', border: '1px solid #DFD3B6' }}>
                  <small style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#64748b', marginBottom: 4 }}>NGƯỜI PHỤ TRÁCH &amp; ĐIỆN THOẠI</small>
                  <strong style={{ fontSize: 13.5, color: '#0f172a' }}>
                    {settingsForm.managerName || 'Chưa cập nhật'} {settingsForm.hotline ? `· ${settingsForm.hotline}` : ''}
                  </strong>
                </div>
                <div style={{ padding: '14px 16px', borderRadius: 12, background: '#FAF3DF', border: '1px solid #DFD3B6' }}>
                  <small style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#64748b', marginBottom: 4 }}>KHUNG GIỜ HOẠT ĐỘNG &amp; BẾP ĂN</small>
                  <strong style={{ fontSize: 13.5, color: '#0f172a' }}>
                    Đón {settingsForm.standardCheckInTime} – Trả {settingsForm.standardCheckOutTime} · Chốt bếp {settingsForm.mealCancelCutoffTime}
                  </strong>
                </div>
                <div style={{ padding: '14px 16px', borderRadius: 12, background: '#FAF3DF', border: '1px solid #DFD3B6' }}>
                  <small style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#64748b', marginBottom: 4 }}>HẠN MỨC CẤP PHÉP TỪ NHÀ CUNG CẤP</small>
                  <strong style={{ fontSize: 13.5, color: '#0f172a' }}>
                    Tối đa {maxCampusesQuota} phân hiệu · {maxStudentsQuota} học sinh · {maxStaffQuota} nhân sự
                  </strong>
                </div>
              </div>
            </section>

            {isAdmin && (
              <section
                className="content-card"
                style={{
                  padding: '20px 24px',
                  border: '1px solid #BCE784',
                  background: 'linear-gradient(135deg, #FFFDF7 0%, #F2FCE2 100%)'
                }}
              >
                <div style={{ marginBottom: 14 }}>
                  <p className="card-kicker" style={{ color: '#1B6B32' }}>ĐIỀU HÀNH NHANH NHÀ TRƯỜNG ({school?.code || 'TRƯỜNG'})</p>
                  <h3 style={{ margin: '4px 0 4px', fontSize: 17, color: '#0f172a' }}>
                    Quản lý tài khoản chức năng, lớp học &amp; thiết bị của nhà trường
                  </h3>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                  {canOpenAccounts && (
                    <Link
                      to="/accounts"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        padding: '13px 15px',
                        borderRadius: 14,
                        background: '#FFFDF7',
                        border: '1px solid #E5F7CA'
                      }}
                    >
                      <span className="quick-icon blue"><Icon name="users" size={18} /></span>
                      <span style={{ minWidth: 0 }}>
                        <strong style={{ display: 'block', fontSize: 13.5, color: '#0f172a' }}>Cấp Tài khoản Chức năng</strong>
                        <small style={{ color: '#64748b', fontSize: 12 }}>Tạo Giám đốc, Giáo viên, Đầu bếp, Kế toán...</small>
                      </span>
                    </Link>
                  )}

                  {canOpenClassrooms && (
                    <Link
                      to="/classrooms"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        padding: '13px 15px',
                        borderRadius: 14,
                        background: '#FFFDF7',
                        border: '1px solid #E5F7CA'
                      }}
                    >
                      <span className="quick-icon green"><Icon name="classes" size={18} /></span>
                      <span style={{ minWidth: 0 }}>
                        <strong style={{ display: 'block', fontSize: 13.5, color: '#0f172a' }}>Khung Lớp học của Trường</strong>
                        <small style={{ color: '#64748b', fontSize: 12 }}>Mở lớp mới &amp; gán Giáo viên chủ nhiệm</small>
                      </span>
                    </Link>
                  )}

                  {canOpenDevices && (
                    <Link
                      to="/devices"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        padding: '13px 15px',
                        borderRadius: 14,
                        background: '#FFFDF7',
                        border: '1px solid #E5F7CA'
                      }}
                    >
                      <span className="quick-icon violet"><Icon name="clock" size={18} /></span>
                      <span style={{ minWidth: 0 }}>
                        <strong style={{ display: 'block', fontSize: 13.5, color: '#0f172a' }}>Máy chấm công &amp; Khuôn mặt</strong>
                        <small style={{ color: '#64748b', fontSize: 12 }}>Quét mạng trường, kéo &amp; đẩy khuôn mặt</small>
                      </span>
                    </Link>
                  )}

                  <Link
                    to="/audit-logs"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '13px 15px',
                      borderRadius: 14,
                      background: '#FFFDF7',
                      border: '1px solid #E5F7CA'
                    }}
                  >
                    <span className="quick-icon amber"><Icon name="fileText" size={18} /></span>
                    <span style={{ minWidth: 0 }}>
                      <strong style={{ display: 'block', fontSize: 13.5, color: '#0f172a' }}>Nhật ký Hoạt động Trường</strong>
                      <small style={{ color: '#64748b', fontSize: 12 }}>Tra cứu lịch sử thao tác trong nhà trường</small>
                    </span>
                  </Link>
                </div>
              </section>
            )}

            <section className="content-card" style={{ padding: '24px 26px' }}>
              <p className="card-kicker">GÓI TÍNH NĂNG &amp; PHÂN HỆ ĐANG CẤP PHÉP</p>
              <h3 style={{ margin: '4px 0 8px', fontSize: 17, color: '#165B2B' }}>
                {hasTimekeepingAddon
                  ? 'Địa chỉ nhận điểm danh khuôn mặt tự động & Danh sách phân hệ mở'
                  : 'Danh sách các phân hệ phần mềm đang kích hoạt cho nhà trường'}
              </h3>
              {hasTimekeepingAddon && (
                <>
                  <p style={{ margin: '0 0 14px', color: '#475569', fontSize: 13, lineHeight: 1.55 }}>
                    Địa chỉ dưới đây tự động cập nhật theo tên miền trang Web bạn đang truy cập. Khi đổi tên miền mới trong tương lai, bạn chỉ cần mở mục <strong>Máy chấm công</strong> và bấm 1 chạm để đẩy địa chỉ mới xuống máy.
                  </p>

                  {school?.code && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        flexWrap: 'wrap',
                        padding: '12px 16px',
                        marginBottom: 18,
                        borderRadius: 12,
                        background: '#FAF3DF',
                        border: '1px dashed #9AE058'
                      }}
                    >
                      <span style={{ fontSize: 13, wordBreak: 'break-all' }}>
                        Địa chỉ nhận dữ liệu tự động của trường:{' '}
                        <code style={{ fontWeight: 800, color: '#165B2B' }}>{dynamicWebhookUrl}</code>
                      </span>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button type="button" className="button button-secondary" onClick={copyWebhookUrl}>
                          <Icon name="copy" size={14} /> {copiedWebhook ? 'Đã sao chép địa chỉ!' : 'Sao chép địa chỉ'}
                        </button>
                        {isAdmin && canOpenDevices && (
                          <Link className="button button-primary" to="/devices">
                            Mở trang Máy chấm công →
                          </Link>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}

              {Array.isArray(school?.enabledModules) && school.enabledModules.length > 0 && (
                <div>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#475569', marginBottom: 10 }}>
                    CÁC PHÂN HỆ CHỨC NĂNG ĐANG ĐƯỢC BẬT CHO NHÀ TRƯỜNG ({school.enabledModules.length} phân hệ):
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {school.enabledModules.map((modKey) => (
                      <span
                        key={modKey}
                        style={{
                          padding: '6px 13px',
                          borderRadius: '999px',
                          background: '#F2FCE2',
                          border: '1px solid #BCE784',
                          color: '#18622D',
                          fontSize: '12.5px',
                          fontWeight: 600
                        }}
                      >
                        ✓ {MODULE_LABELS[modKey] || modKey}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {/* MODAL THÊM / SỬA PHÂN HIỆU TRỰC TIẾP */}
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
                role="dialog"
                aria-modal="true"
                onSubmit={handleSubmitCampusModal}
              >
                <div className="card-heading">
                  <div>
                    <p className="card-kicker">
                      {campusModal.mode === 'create' ? 'THÊM PHÂN HIỆU / CƠ SỞ MỚI' : `CHỈNH SỬA PHÂN HIỆU (${campusModal.originalCode})`}
                    </p>
                    <h2>{campusModal.mode === 'create' ? 'Khai báo Phân hiệu trực thuộc' : `Cập nhật ${campusModal.name}`}</h2>
                  </div>
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={campusSaving}
                    onClick={() => setCampusModal(null)}
                  >
                    Đóng
                  </button>
                </div>

                {campusModalError && <p className="form-error">{campusModalError}</p>}

                <div className="classroom-form-fields">
                  <label>
                    <span className="field-label-inline">
                      Tên phân hiệu / cơ sở <span className="field-required">*</span>
                    </span>
                    <input
                      required
                      maxLength={120}
                      placeholder="VD: Phân hiệu Bắc, Cơ sở Cầu Giấy..."
                      value={campusModal.name}
                      onChange={(e) => setCampusModal({ ...campusModal, name: e.target.value })}
                    />
                  </label>
                  <label>
                    Mã phân hiệu {campusModal.mode === 'create' ? '(tự sinh nếu để trống)' : ''}
                    <input
                      maxLength={24}
                      disabled={campusModal.mode === 'edit'}
                      placeholder="VD: PH-BAC, PH-NAM"
                      value={campusModal.code}
                      onChange={(e) => setCampusModal({ ...campusModal, code: e.target.value.toUpperCase() })}
                    />
                  </label>
                  <label>
                    Người phụ trách cơ sở
                    <input
                      maxLength={120}
                      placeholder="VD: Cô Nguyễn Thị Lan (Phó Hiệu trưởng)"
                      value={campusModal.managerName}
                      onChange={(e) => setCampusModal({ ...campusModal, managerName: e.target.value })}
                    />
                  </label>
                  <label>
                    Số điện thoại liên hệ cơ sở
                    <input
                      maxLength={25}
                      placeholder="VD: 0912345678"
                      value={campusModal.phone}
                      onChange={(e) => setCampusModal({ ...campusModal, phone: e.target.value })}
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
                      placeholder="Nhập địa chỉ chi tiết của cơ sở này"
                      value={campusModal.address}
                      onChange={(e) => setCampusModal({ ...campusModal, address: e.target.value })}
                    />
                  </label>
                  <label className="form-wide">
                    Ghi chú vận hành phân hiệu
                    <input
                      maxLength={300}
                      placeholder="Ghi chú thêm về sân chơi, bếp ăn hoặc sảnh đón trả trẻ..."
                      value={campusModal.notes}
                      onChange={(e) => setCampusModal({ ...campusModal, notes: e.target.value })}
                    />
                  </label>
                </div>

                <div className="form-actions">
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={campusSaving}
                    onClick={() => setCampusModal(null)}
                  >
                    Hủy
                  </button>
                  <button type="submit" className="button button-primary" disabled={campusSaving}>
                    {campusSaving
                      ? 'Đang lưu...'
                      : campusModal.mode === 'create'
                        ? '+ Tạo Phân hiệu'
                        : 'Lưu cập nhật Phân hiệu'}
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
