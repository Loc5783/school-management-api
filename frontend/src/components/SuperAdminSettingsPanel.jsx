import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon';
import EmailDeliverabilityAdvisor from './superadmin/EmailDeliverabilityAdvisor';
import { formatFullVnd } from '../utils/currencyFormatters';
import {
  getSuperAdminSystemSettings,
  testSuperAdminSystemEmail,
  updateSuperAdminSystemSettings
} from '../api/multiSchool';

const RECOMMENDED_SAAS_MODULE_PRICING = {
  classrooms: { pricingMode: 'included', price: 0 },
  students: { pricingMode: 'included', price: 0 },
  attendance: { pricingMode: 'included', price: 0 },
  accounts: { pricingMode: 'included', price: 0 },
  reports: { pricingMode: 'included', price: 0 },
  feedback: { pricingMode: 'included', price: 0 },
  notifications: { pricingMode: 'included', price: 0 },
  daily_care: { pricingMode: 'per_student_year', price: 10000 },
  pickups: { pricingMode: 'per_student_year', price: 15000 },
  nutrition: { pricingMode: 'per_student_year', price: 20000 },
  finance: { pricingMode: 'per_student_year', price: 15000 },
  chat: { pricingMode: 'per_student_year', price: 10000 },
  timekeeping: { pricingMode: 'flat_school_year', price: 1200000 },
  hr: { pricingMode: 'flat_school_year', price: 1000000 },
  guard: { pricingMode: 'flat_school_year', price: 600000 },
  procurement: { pricingMode: 'flat_school_year', price: 600000 }
};

const emptySettings = {
  branding: {
    systemName: 'Nền tảng Quản lý Mầm non Kindexa',
    supportEmail: 'support@kindexa.edu.vn',
    supportHotline: ''
  },
  systemBanner: {
    enabled: false,
    level: 'info',
    message: '',
    targetSchoolCodes: []
  },
  maintenanceMode: {
    enabled: false,
    message: 'Hệ thống máy chủ đang bảo trì nâng cấp định kỳ. Vui lòng quay lại sau ít phút.'
  },
  preschoolStandards: {
    defaultSchoolYear: '2026-2027',
    defaultMaxCampusesPerSchool: 1,
    defaultMaxStudentsPerSchool: 800,
    defaultMaxStaffPerSchool: 200
  },
  securityPolicy: {
    sessionTimeoutHours: 8,
    minPasswordLength: 6,
    antiBotShieldEnabled: true
  },
  saasPricing: {
    basePricePerStudentYear: 100000,
    minBillableStudentsPerSchool: 30,
    allModulePricing: []
  },
  emailConfig: {
    enabled: false,
    provider: 'gmail',
    smtpHost: 'smtp.gmail.com',
    smtpPort: 465,
    secure: true,
    senderEmail: '',
    senderName: 'Hệ thống Quản lý Mầm non Kindexa',
    hasAppPassword: false,
    appPassword: ''
  }
};

const mergeWithDefaults = (raw) => {
  if (!raw) return emptySettings;
  const rawModuleList = Array.isArray(raw.saasPricing?.allModulePricing)
    ? raw.saasPricing.allModulePricing
    : Array.isArray(raw.saasPricing?.addonCatalog)
      ? raw.saasPricing.addonCatalog
      : [];
  const rawEmail = raw.emailConfig || {};
  return {
    branding: { ...emptySettings.branding, ...(raw.branding || {}) },
    systemBanner: {
      ...emptySettings.systemBanner,
      ...(raw.systemBanner || {}),
      targetSchoolCodes: Array.isArray(raw.systemBanner?.targetSchoolCodes)
        ? [...raw.systemBanner.targetSchoolCodes]
        : []
    },
    maintenanceMode: { ...emptySettings.maintenanceMode, ...(raw.maintenanceMode || {}) },
    preschoolStandards: { ...emptySettings.preschoolStandards, ...(raw.preschoolStandards || {}) },
    securityPolicy: { ...emptySettings.securityPolicy, ...(raw.securityPolicy || {}) },
    saasPricing: {
      basePricePerStudentYear:
        raw.saasPricing?.basePricePerStudentYear ?? emptySettings.saasPricing.basePricePerStudentYear,
      minBillableStudentsPerSchool:
        raw.saasPricing?.minBillableStudentsPerSchool ?? emptySettings.saasPricing.minBillableStudentsPerSchool,
      allModulePricing: rawModuleList.map((m) => ({
        moduleKey: m.moduleKey,
        label: m.label || m.moduleKey,
        group: m.group || '',
        desc: m.desc || '',
        pricingMode: m.pricingMode || 'per_student_year',
        price: m.pricingMode === 'included' ? 0 : Math.max(0, Number(m.price) || 0)
      }))
    },
    emailConfig: {
      enabled: Boolean(rawEmail.enabled),
      provider: rawEmail.provider === 'custom_smtp' ? 'custom_smtp' : 'gmail',
      smtpHost: rawEmail.smtpHost || 'smtp.gmail.com',
      smtpPort: Number(rawEmail.smtpPort) || 465,
      secure: rawEmail.secure !== undefined ? Boolean(rawEmail.secure) : (Number(rawEmail.smtpPort) || 465) === 465,
      senderEmail: rawEmail.senderEmail || '',
      senderName: rawEmail.senderName || 'Hệ thống Quản lý Mầm non Kindexa',
      hasAppPassword: Boolean(rawEmail.hasAppPassword),
      appPassword: ''
    }
  };
};

const BANNER_LEVEL_LABELS = {
  info: 'Thông báo nâng cấp / kỹ thuật (Màu xanh)',
  warning: 'Lưu ý lịch bảo trì / gia hạn gói (Màu vàng)',
  critical: 'Cảnh báo hạ tầng khẩn cấp (Màu đỏ)'
};

/**
 * Trang Cấu hình Nền tảng Phân phối Phần mềm SaaS dành cho Tổng Admin (`SuperAdmin`).
 *
 * Bố cục 2 cột chuẩn mực:
 * - Cột chính bên trái: 3 thẻ cấu hình nền tảng + thanh trạng thái thay đổi + thẻ đổi mật khẩu SuperAdmin.
 * - Cột phải cố định (Sticky): Tóm tắt trực quan các thông số hạ tầng đang áp dụng và lối tắt điều hành.
 */
export default function SuperAdminSettingsPanel({
  initialSettings,
  schools = [],
  totalSchools = 0,
  superUser = null,
  onSaved,
  onNavigateSection
}) {
  const effectiveTotalSchools = Math.max(Number(totalSchools) || 0, schools.length);
  const [form, setForm] = useState(() => mergeWithDefaults(initialSettings));
  const [savedSnapshot, setSavedSnapshot] = useState(() => mergeWithDefaults(initialSettings));
  const [loading, setLoading] = useState(!initialSettings);
  const [saving, setSaving] = useState(false);
  const savingLockRef = useRef(false);
  const [notice, setNotice] = useState(null);

  // Trạng thái hiển thị & gửi thử Máy chủ Gmail SMTP Hệ thống
  const [showSmtpPass, setShowSmtpPass] = useState(false);
  const [testRecipient, setTestRecipient] = useState(
    superUser?.email || superUser?.profile?.email || ''
  );
  const [testingEmail, setTestingEmail] = useState(false);
  const [testEmailNotice, setTestEmailNotice] = useState(null);

  useEffect(() => {
    if (initialSettings) return undefined;

    let cancelled = false;
    const load = async () => {
      try {
        const res = await getSuperAdminSystemSettings();
        const data = res.data?.data;
        if (!cancelled && data) {
          const merged = mergeWithDefaults(data);
          setForm(merged);
          setSavedSnapshot(merged);
        }
      } catch (err) {
        if (!cancelled) {
          setNotice({
            type: 'error',
            text: err.response?.data?.message || 'Không thể tải cấu hình nền tảng. Vui lòng bấm Làm mới số liệu để thử lại.'
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [initialSettings]);

  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(savedSnapshot),
    [form, savedSnapshot]
  );

  const toggleBannerTargetSchool = (schoolCode) => {
    setForm((prev) => {
      const current = prev.systemBanner.targetSchoolCodes || [];
      const exists = current.includes(schoolCode);
      const nextCodes = exists ? current.filter((c) => c !== schoolCode) : [...current, schoolCode];
      return {
        ...prev,
        systemBanner: {
          ...prev.systemBanner,
          targetSchoolCodes: nextCodes
        }
      };
    });
  };

  const handleResetChanges = () => {
    if (saving) return;
    setForm(savedSnapshot);
    setNotice(null);
  };

  const handleModulePricingChange = (moduleKey, field, value) => {
    setForm((prev) => ({
      ...prev,
      saasPricing: {
        ...prev.saasPricing,
        allModulePricing: (prev.saasPricing.allModulePricing || []).map((item) => {
          if (item.moduleKey !== moduleKey) return item;
          if (field === 'pricingMode') {
            const nextMode = value;
            const rec = RECOMMENDED_SAAS_MODULE_PRICING[moduleKey];
            const nextPrice =
              nextMode === 'included'
                ? 0
                : item.price > 0
                  ? item.price
                  : rec?.price > 0
                    ? rec.price
                    : nextMode === 'flat_school_year'
                      ? 600000
                      : 15000;
            return { ...item, pricingMode: nextMode, price: nextPrice };
          }
          return {
            ...item,
            price: item.pricingMode === 'included' ? 0 : Math.max(0, Math.round(Number(value) || 0))
          };
        })
      }
    }));
  };

  const handleApplyRecommendedPricing = () => {
    setForm((prev) => ({
      ...prev,
      saasPricing: {
        ...prev.saasPricing,
        basePricePerStudentYear: 100000,
        minBillableStudentsPerSchool: 30,
        allModulePricing: (prev.saasPricing.allModulePricing || []).map((item) => {
          const rec = RECOMMENDED_SAAS_MODULE_PRICING[item.moduleKey];
          return rec ? { ...item, pricingMode: rec.pricingMode, price: rec.price } : item;
        })
      }
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    // Chặn bấm đúp đồng bộ bằng ref ngay trong cùng 1 frame trước khi React kịp re-render
    if (savingLockRef.current || saving) return;

    // Bước 1: Kiểm tra tính hợp lệ đầu vào bằng thông báo tiếng Việt rõ ràng (C-02, C-03, T-05)
    const cleanSystemName = String(form.branding.systemName || '').trim();
    if (cleanSystemName.length < 2) {
      setNotice({ type: 'error', text: 'Tên Nền tảng Phần mềm SaaS phải có tối thiểu 2 ký tự.' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const cleanEmail = String(form.branding.supportEmail || '').trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setNotice({ type: 'error', text: 'Email bộ phận hỗ trợ kỹ thuật chưa đúng định dạng (VD: support@kindexa.edu.vn).' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const cleanHotline = String(form.branding.supportHotline || '').trim();
    if (cleanHotline) {
      const digitCount = (cleanHotline.match(/\d/g) || []).length;
      if (!/^[\d\s+\-.()]{4,40}$/.test(cleanHotline) || digitCount < 4) {
        setNotice({
          type: 'error',
          text: 'Hotline kỹ thuật không hợp lệ. Vui lòng nhập số tổng đài hoặc số điện thoại hợp lệ (VD: 1900 6868 hoặc 0912 345 678).'
        });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }
    if (form.systemBanner.enabled && !String(form.systemBanner.message || '').trim()) {
      setNotice({ type: 'error', text: 'Vui lòng nhập nội dung thông báo trước khi bật System Banner.' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (form.maintenanceMode.enabled && !String(form.maintenanceMode.message || '').trim()) {
      setNotice({ type: 'error', text: 'Vui lòng nhập thông báo bảo trì khi bật Chế độ Bảo trì Máy chủ.' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const basePrice = Number(form.saasPricing.basePricePerStudentYear);
    if (!Number.isFinite(basePrice) || basePrice < 10000 || basePrice > 50000000) {
      setNotice({
        type: 'error',
        text: 'Đơn giá Gói Nền chuẩn / 1 Học sinh / Năm tối thiểu phải từ 10.000 đ trở lên (không được đặt bằng 0 đ).'
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (!/^\d{4}-\d{4}$/.test(String(form.preschoolStandards.defaultSchoolYear || '').trim())) {
      setNotice({ type: 'error', text: 'Năm học mặc định phải theo định dạng YYYY-YYYY (VD: 2026-2027).' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const cleanSenderGmail = String(form.emailConfig.senderEmail || '').trim().toLowerCase();
    if (cleanSenderGmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanSenderGmail)) {
      setNotice({ type: 'error', text: 'Địa chỉ Email hệ thống gửi đi chưa đúng định dạng email.' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const hasNewAppPass = String(form.emailConfig.appPassword || '').replace(/\s+/g, '').length > 0;
    if (form.emailConfig.enabled && (!cleanSenderGmail || (!form.emailConfig.hasAppPassword && !hasNewAppPass))) {
      setNotice({
        type: 'error',
        text: 'Để bật dịch vụ gửi Email hệ thống, vui lòng nhập đầy đủ Địa chỉ Email gửi đi và Mật khẩu SMTP / App Password.'
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    savingLockRef.current = true;
    setSaving(true);
    setNotice(null);
    try {
      const res = await updateSuperAdminSystemSettings(form);
      const updated = res.data?.data ? mergeWithDefaults(res.data.data) : form;
      setForm(updated);
      setSavedSnapshot(updated);
      setNotice({
        type: 'success',
        text: res.data?.message || 'Đã lưu thành công cấu hình Nền tảng Phân phối Phần mềm SaaS!'
      });
      onSaved?.(res.data?.data);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể lưu cấu hình hệ thống. Vui lòng kiểm tra lại dữ liệu vừa nhập.'
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      savingLockRef.current = false;
      setSaving(false);
    }
  };

  const handleSendTestEmail = async () => {
    const cleanTarget = String(testRecipient || '').trim().toLowerCase();
    if (!cleanTarget || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTarget)) {
      setTestEmailNotice({ type: 'error', text: 'Vui lòng nhập địa chỉ Gmail người nhận hợp lệ để gửi thử.' });
      return;
    }
    setTestingEmail(true);
    setTestEmailNotice(null);
    try {
      const res = await testSuperAdminSystemEmail({
        recipientEmail: cleanTarget,
        emailConfig: form.emailConfig
      });
      setTestEmailNotice({
        type: 'success',
        text: res.data?.message || `Đã gửi email kiểm tra thành công tới ${cleanTarget}!`
      });
    } catch (err) {
      setTestEmailNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể gửi email kiểm tra. Vui lòng kiểm tra lại cấu hình Gmail.'
      });
    } finally {
      setTestingEmail(false);
    }
  };

  if (loading) {
    return (
      <div className="content-card inline-loader">
        <span className="loading-orb" />
        Đang tải thông số cấu hình nền tảng SaaS...
      </div>
    );
  }

  const targetCodes = form.systemBanner.targetSchoolCodes || [];
  const allSchoolCodes = schools.map((s) => s.code).filter(Boolean);

  return (
    <div className="hn-campus-settings-layout">
      <div className="hn-campus-settings-form">
        {notice && (
          <div
            className={notice.type === 'error' ? 'form-error' : 'timekeeping-notice success'}
            role="status"
            style={{ marginBottom: 0, fontSize: 13.5 }}
          >
            <Icon name={notice.type === 'error' ? 'alertCircle' : 'check'} size={17} />
            <span>{notice.text}</span>
          </div>
        )}

        <form className="hn-campus-settings-form" autoComplete="off" noValidate onSubmit={handleSubmit}>
          {/* KHỐI 1: THÔNG TIN ĐƠN VỊ CUNG CẤP PHẦN MỀM & LIÊN HỆ KỸ THUẬT */}
          <section className="hn-form-section-card">
            <div className="hn-section-head">
              <span className="hn-section-icon blue">
                <Icon name="shield" size={20} />
              </span>
              <div>
                <h3>1. Thương hiệu Nền tảng SaaS &amp; Kênh Hỗ trợ Kỹ thuật</h3>
                <p>
                  Thông tin đơn vị cung cấp phần mềm hiển thị trên thanh tiêu đề trung tâm và chân trang hỗ trợ kỹ thuật của các trường thành viên.
                </p>
              </div>
            </div>

            <div className="hn-fields-stack">
              <div className="hn-field">
                <label className="hn-field-label" htmlFor="sa-system-name">
                  Tên Nền tảng Phần mềm SaaS <span className="hn-field-req">*</span>
                </label>
                <input
                  id="sa-system-name"
                  required
                  maxLength={160}
                  placeholder="VD: Hệ thống Quản lý Giáo dục Mầm non Kindexa"
                  value={form.branding.systemName}
                  onChange={(e) => setForm({ ...form, branding: { ...form.branding, systemName: e.target.value } })}
                />
              </div>

              <div className="hn-grid-2">
                <div className="hn-field">
                  <label className="hn-field-label" htmlFor="sa-support-email">
                    Email bộ phận hỗ trợ kỹ thuật
                  </label>
                  <input
                    id="sa-support-email"
                    type="email"
                    placeholder="support@kindexa.edu.vn"
                    value={form.branding.supportEmail}
                    onChange={(e) => setForm({ ...form, branding: { ...form.branding, supportEmail: e.target.value } })}
                  />
                  <span className="hn-field-hint">Nhận yêu cầu hỗ trợ kỹ thuật từ Ban Giám hiệu các trường</span>
                </div>

                <div className="hn-field">
                  <label className="hn-field-label" htmlFor="sa-support-hotline">
                    Hotline kỹ thuật hỗ trợ các trường
                  </label>
                  <input
                    id="sa-support-hotline"
                    maxLength={40}
                    placeholder="VD: 1900 6868 hoặc 0912 345 678"
                    value={form.branding.supportHotline}
                    onChange={(e) =>
                      setForm({ ...form, branding: { ...form.branding, supportHotline: e.target.value } })
                    }
                  />
                  <span className="hn-field-hint">Số tổng đài trực sự cố phần mềm &amp; kết nối máy chấm công</span>
                </div>
              </div>
            </div>
          </section>

          {/* KHỐI 2: THANH THÔNG BÁO SYSTEM BANNER & CHẾ ĐỘ BẢO TRÌ TRUNG TÂM */}
          <section className="hn-form-section-card">
            <div className="hn-section-head">
              <span className="hn-section-icon amber">
                <Icon name="bell" size={20} />
              </span>
              <div>
                <h3>2. Thanh Thông báo Nền tảng (System Banner) &amp; Bảo trì Máy chủ</h3>
                <p>
                  Phát thông báo lịch nâng cấp đến toàn chuỗi hoặc <strong>chỉ hiển thị riêng tại các trường được chọn</strong>, và điều khiển chế độ bảo trì hạ tầng trung tâm.
                </p>
              </div>
            </div>

            <div className="hn-fields-stack">
              <label className={`hn-switch-card ${form.systemBanner.enabled ? 'is-on' : ''}`}>
                <div className="hn-switch-copy">
                  <strong>Bật hiển thị thanh thông báo từ Nền tảng (System Banner) xuống trường sử dụng</strong>
                  <span>
                    Khi bật, thanh thông báo sẽ xuất hiện ngay dưới thanh tiêu đề của các trường thuộc phạm vi nhận bên dưới.
                  </span>
                </div>
                <input
                  type="checkbox"
                  className="hn-switch-input"
                  checked={form.systemBanner.enabled}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      systemBanner: { ...form.systemBanner, enabled: e.target.checked }
                    })
                  }
                />
                <span className="hn-switch-pill" aria-hidden="true" />
              </label>

              <div className="hn-grid-contact-bottom">
                <div className="hn-field">
                  <label className="hn-field-label" htmlFor="sa-banner-level">
                    Mức độ màu sắc thông báo
                  </label>
                  <select
                    id="sa-banner-level"
                    value={form.systemBanner.level}
                    onChange={(e) =>
                      setForm({ ...form, systemBanner: { ...form.systemBanner, level: e.target.value } })
                    }
                  >
                    {Object.entries(BANNER_LEVEL_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="hn-field">
                  <label className="hn-field-label" htmlFor="sa-banner-message">
                    Nội dung thông báo kỹ thuật / bảo trì gửi trường
                  </label>
                  <input
                    id="sa-banner-message"
                    maxLength={500}
                    placeholder="VD: Hệ thống sẽ nâng cấp phiên bản mới vào 22h00 tối thứ Bảy tuần này."
                    value={form.systemBanner.message}
                    onChange={(e) =>
                      setForm({ ...form, systemBanner: { ...form.systemBanner, message: e.target.value } })
                    }
                  />
                </div>
              </div>

              {form.systemBanner.message.trim() && (
                <div className={`sa-banner-preview-strip ${form.systemBanner.level || 'info'}`}>
                  <Icon name="alertCircle" size={16} />
                  <span>
                    <strong>Xem trước Banner ({form.systemBanner.enabled ? 'Đang bật' : 'Đang tắt'}):</strong>{' '}
                    {form.systemBanner.message}
                  </span>
                </div>
              )}

              {schools.length > 0 && (
                <div className="sa-target-schools-box">
                  <div className="sa-target-schools-head">
                    <div>
                      <strong>
                        Phạm vi trường nhận System Banner:{' '}
                        <span style={{ color: '#1B6B32' }}>
                          {targetCodes.length === 0
                            ? `Tất cả trường đang hoạt động (${schools.length} trường)`
                            : `Chỉ ${targetCodes.length}/${schools.length} trường được chọn`}
                        </span>
                      </strong>
                      <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                        Không tích chọn trường nào = phát tới toàn bộ các trường; tích chọn cụ thể = trường nào chỉ thấy thông báo của trường đó.
                      </div>
                    </div>

                    <div className="sa-preset-bar">
                      <button
                        type="button"
                        className="sa-preset-btn"
                        data-no-progress="true"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            systemBanner: { ...prev.systemBanner, targetSchoolCodes: [] }
                          }))
                        }
                      >
                        Phát toàn nền tảng (Mặc định)
                      </button>
                      {allSchoolCodes.length > 1 && (
                        <button
                          type="button"
                          className="sa-preset-btn"
                          data-no-progress="true"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              systemBanner: { ...prev.systemBanner, targetSchoolCodes: [...allSchoolCodes] }
                            }))
                          }
                        >
                          Tích chọn tất cả ({allSchoolCodes.length})
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="sa-target-school-grid">
                    {schools.map((s) => {
                      const checked = targetCodes.includes(s.code);
                      return (
                        <label
                          key={s._id}
                          className={`sa-target-school-card ${checked ? 'checked' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleBannerTargetSchool(s.code)}
                          />
                          <div className="sa-target-school-meta">
                            <small>{s.code}</small>
                            <strong title={s.name}>{s.name}</strong>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className={`hn-switch-card ${form.maintenanceMode.enabled ? 'is-danger-on' : ''}`}>
                <div className="hn-switch-copy">
                  <strong>Bật Chế độ Bảo trì Máy chủ Trung tâm</strong>
                  <span>
                    Tạm ngưng đăng nhập đối với tài khoản tại các trường để nâng cấp cơ sở dữ liệu / máy chủ (Tài khoản SuperAdmin vẫn đăng nhập bình thường).
                  </span>
                </div>
                <input
                  type="checkbox"
                  className="hn-switch-input"
                  checked={form.maintenanceMode.enabled}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      maintenanceMode: { ...form.maintenanceMode, enabled: e.target.checked }
                    })
                  }
                />
                <span className="hn-switch-pill" aria-hidden="true" />
              </label>

              {form.maintenanceMode.enabled && (
                <div className="hn-field">
                  <label className="hn-field-label" htmlFor="sa-maintenance-msg">
                    Thông báo hiển thị trên màn hình đăng nhập trong thời gian bảo trì <span className="hn-field-req">*</span>
                  </label>
                  <input
                    id="sa-maintenance-msg"
                    required
                    maxLength={500}
                    value={form.maintenanceMode.message}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        maintenanceMode: { ...form.maintenanceMode, message: e.target.value }
                      })
                    }
                  />
                </div>
              )}
            </div>
          </section>

          {/* KHỐI 3: BẢNG GIÁ CHUẨN BẢN QUYỀN HỌC SINH/NĂM & CÁC GÓI ADD-ON */}
          <section className="hn-form-section-card">
            <div className="hn-section-head" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                <span className="hn-section-icon green">
                  <Icon name="money" size={20} />
                </span>
                <div>
                  <h3>3. Bảng giá Bản quyền Chuẩn (/HS/năm) &amp; Định giá từng Gói Add-on</h3>
                  <p>
                    Thiết lập đơn giá Gói Nền theo học sinh/năm và mức giá bán chuẩn cho từng phân hệ Add-on (Bếp ăn, Đón trả trẻ QR, Máy chấm công, Kế toán...). Khi cần ưu đãi cho riêng 1 trường, bạn chỉnh trực tiếp trong hộp thoại Cấu hình gói của trường đó.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="sa-preset-btn"
                data-no-progress="true"
                onClick={handleApplyRecommendedPricing}
              >
                ↺ Áp mức giá khuyến nghị hợp lý
              </button>
            </div>

            <div className="hn-fields-stack">
              <div className="hn-grid-2">
                <div className="hn-field">
                  <label className="hn-field-label" htmlFor="sa-base-price-stu">
                    Đơn giá Gói Nền chuẩn / 1 Học sinh / Năm <span className="hn-field-req">*</span>
                  </label>
                  <div className="hn-input-suffix-wrap">
                    <input
                      id="sa-base-price-stu"
                      type="number"
                      min={10000}
                      max={50000000}
                      step={5000}
                      required
                      value={form.saasPricing.basePricePerStudentYear}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          saasPricing: {
                            ...form.saasPricing,
                            basePricePerStudentYear: Number(e.target.value)
                          }
                        })
                      }
                    />
                    <span className="hn-input-suffix-tag">đ/HS/năm</span>
                  </div>
                  <span className="hn-field-hint">
                    Hiển thị: <strong>{formatFullVnd(form.saasPricing.basePricePerStudentYear || 0)}</strong>/HS/năm · Khuyến nghị: 180.000 đ – 250.000 đ (chuẩn 200.000 đ, tối thiểu 10.000 đ)
                  </span>
                </div>

                <div className="hn-field">
                  <label className="hn-field-label" htmlFor="sa-min-billable-stu">
                    Số Học sinh tính phí tối thiểu / 1 Trường
                  </label>
                  <div className="hn-input-suffix-wrap">
                    <input
                      id="sa-min-billable-stu"
                      type="number"
                      min={0}
                      max={5000}
                      required
                      value={form.saasPricing.minBillableStudentsPerSchool}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          saasPricing: {
                            ...form.saasPricing,
                            minBillableStudentsPerSchool: Number(e.target.value)
                          }
                        })
                      }
                    />
                    <span className="hn-input-suffix-tag">HS tối thiểu</span>
                  </div>
                  <span className="hn-field-hint">
                    Đặt 0 nếu thu đúng theo sĩ số thực tế từng học sinh đang học
                  </span>
                </div>
              </div>

              {(form.saasPricing.allModulePricing || []).length > 0 && (
                <div className="sa-addon-pricing-grid">
                  {form.saasPricing.allModulePricing.map((mod) => {
                    const isIncluded = mod.pricingMode === 'included';
                    return (
                      <div key={mod.moduleKey} className="sa-addon-pricing-item">
                        <div className="sa-addon-pricing-title">
                          <strong>{mod.label}</strong>
                          <small>{mod.desc}</small>
                        </div>
                        <div className="sa-addon-pricing-controls">
                          <select
                            aria-label={`Chế độ tính phí ${mod.label}`}
                            value={mod.pricingMode}
                            onChange={(e) =>
                              handleModulePricingChange(mod.moduleKey, 'pricingMode', e.target.value)
                            }
                          >
                            <option value="included">Đi kèm Gói Nền (0 đ)</option>
                            <option value="per_student_year">Add-on: đ / HS / năm</option>
                            <option value="flat_school_year">Add-on: đ / Trường / năm</option>
                          </select>
                          <input
                            type="number"
                            min={0}
                            disabled={isIncluded}
                            step={mod.pricingMode === 'flat_school_year' ? 50000 : 1000}
                            aria-label={`Mức giá ${mod.label}`}
                            value={isIncluded ? 0 : mod.price}
                            onChange={(e) =>
                              handleModulePricingChange(mod.moduleKey, 'price', e.target.value)
                            }
                          />
                          {!isIncluded && (
                            <span className="sa-price-formatted-hint">
                              {formatFullVnd(mod.price || 0)}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* KHỐI 4: HẠN MỨC GÓI MẶC ĐỊNH & CHÍNH SÁCH BẢO MẬT HẠ TẦNG */}
          <section className="hn-form-section-card">
            <div className="hn-section-head">
              <span className="hn-section-icon blue">
                <Icon name="lock" size={20} />
              </span>
              <div>
                <h3>4. Hạn mức Mặc định Trường Mới &amp; Chính sách Bảo mật Hạ tầng</h3>
                <p>
                  Thiết lập định mức tài nguyên gợi ý sẵn khi mở trường mới và quy chuẩn an toàn phiên đăng nhập, chống quét lỗ hổng tự động trên Internet.
                </p>
              </div>
            </div>

            <div className="hn-fields-stack">
              <div className="hn-grid-time-4">
                <div className="hn-field">
                  <label className="hn-field-label" htmlFor="sa-def-year">
                    Năm học mặc định <span className="hn-field-req">*</span>
                  </label>
                  <input
                    id="sa-def-year"
                    required
                    placeholder="2026-2027"
                    value={form.preschoolStandards.defaultSchoolYear}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        preschoolStandards: { ...form.preschoolStandards, defaultSchoolYear: e.target.value }
                      })
                    }
                  />
                  <span className="hn-field-hint">Định dạng YYYY-YYYY</span>
                </div>

                <div className="hn-field">
                  <label className="hn-field-label" htmlFor="sa-def-campuses">
                    Hạn mức Phân hiệu / trường
                  </label>
                  <div className="hn-input-suffix-wrap">
                    <input
                      id="sa-def-campuses"
                      type="number"
                      min={1}
                      max={100}
                      value={form.preschoolStandards.defaultMaxCampusesPerSchool ?? 3}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          preschoolStandards: {
                            ...form.preschoolStandards,
                            defaultMaxCampusesPerSchool: Number(e.target.value)
                          }
                        })
                      }
                    />
                    <span className="hn-input-suffix-tag">cơ sở</span>
                  </div>
                  <span className="hn-field-hint">Mặc định khi tạo trường mới</span>
                </div>

                <div className="hn-field">
                  <label className="hn-field-label" htmlFor="sa-def-students">
                    Hạn mức Học sinh / trường
                  </label>
                  <div className="hn-input-suffix-wrap">
                    <input
                      id="sa-def-students"
                      type="number"
                      min={10}
                      max={20000}
                      value={form.preschoolStandards.defaultMaxStudentsPerSchool}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          preschoolStandards: {
                            ...form.preschoolStandards,
                            defaultMaxStudentsPerSchool: Number(e.target.value)
                          }
                        })
                      }
                    />
                    <span className="hn-input-suffix-tag">HS</span>
                  </div>
                  <span className="hn-field-hint">Mặc định khi tạo trường</span>
                </div>

                <div className="hn-field">
                  <label className="hn-field-label" htmlFor="sa-def-staff">
                    Hạn mức Nhân sự / trường
                  </label>
                  <div className="hn-input-suffix-wrap">
                    <input
                      id="sa-def-staff"
                      type="number"
                      min={5}
                      max={5000}
                      value={form.preschoolStandards.defaultMaxStaffPerSchool ?? 200}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          preschoolStandards: {
                            ...form.preschoolStandards,
                            defaultMaxStaffPerSchool: e.target.value === '' ? '' : Number(e.target.value)
                          }
                        })
                      }
                      onBlur={() => {
                        const raw = Number(form.preschoolStandards.defaultMaxStaffPerSchool);
                        if (!Number.isFinite(raw) || raw < 5) {
                          setForm((prev) => ({
                            ...prev,
                            preschoolStandards: {
                              ...prev.preschoolStandards,
                              defaultMaxStaffPerSchool: 200
                            }
                          }));
                        }
                      }}
                    />
                    <span className="hn-input-suffix-tag">NS</span>
                  </div>
                  <span className="hn-field-hint">Giáo viên &amp; nhân viên</span>
                </div>
              </div>

              <div className="hn-grid-2">
                <div className="hn-field">
                  <label className="hn-field-label" htmlFor="sa-session-hours">
                    Thời hạn phiên đăng nhập tự động hết hạn
                  </label>
                  <div className="hn-input-suffix-wrap">
                    <input
                      id="sa-session-hours"
                      type="number"
                      min={1}
                      max={72}
                      value={form.securityPolicy.sessionTimeoutHours}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          securityPolicy: {
                            ...form.securityPolicy,
                            sessionTimeoutHours: Number(e.target.value)
                          }
                        })
                      }
                    />
                    <span className="hn-input-suffix-tag">giờ</span>
                  </div>
                  <span className="hn-field-hint">Khuyến nghị 8 giờ (1 ngày làm việc hành chính)</span>
                </div>

                <div className="hn-field">
                  <label className="hn-field-label" htmlFor="sa-min-pwd">
                    Độ dài mật khẩu tối thiểu khi cấp tài khoản Admin trường
                  </label>
                  <div className="hn-input-suffix-wrap">
                    <input
                      id="sa-min-pwd"
                      type="number"
                      min={6}
                      max={32}
                      value={form.securityPolicy.minPasswordLength}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          securityPolicy: {
                            ...form.securityPolicy,
                            minPasswordLength: Number(e.target.value)
                          }
                        })
                      }
                    />
                    <span className="hn-input-suffix-tag">ký tự</span>
                  </div>
                  <span className="hn-field-hint">Tối thiểu từ 6 đến 32 ký tự</span>
                </div>
              </div>

              <label className={`hn-switch-card ${form.securityPolicy.antiBotShieldEnabled ? 'is-on' : ''}`}>
                <div className="hn-switch-copy">
                  <strong>Bật Lá chắn Anti-Bot &amp; Chống công cụ quét tự động trên Internet</strong>
                  <span>
                    Tự động chặn các truy vấn dò quét lỗ hổng (SQLMap, Nikto, Nuclei, dò đường dẫn nhạy cảm <code>.env</code>, <code>.git</code>, <code>/wp-admin</code>).
                  </span>
                </div>
                <input
                  type="checkbox"
                  className="hn-switch-input"
                  checked={form.securityPolicy.antiBotShieldEnabled}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      securityPolicy: { ...form.securityPolicy, antiBotShieldEnabled: e.target.checked }
                    })
                  }
                />
                <span className="hn-switch-pill" aria-hidden="true" />
              </label>
            </div>
          </section>

          {/* KHỐI 5: CẤU HÌNH MÁY CHỦ EMAIL HỆ THỐNG THEO TÊN MIỀN RIÊNG (SMTP · SPF · DKIM · DMARC) */}
          <section className="hn-form-section-card">
            <div className="hn-section-head">
              <span className="hn-section-icon green">
                <Icon name="mail" size={20} />
              </span>
              <div>
                <h3>5. Cấu hình Máy chủ Email Hệ thống (SMTP Tên miền riêng · SPF / DKIM / DMARC)</h3>
                <p>
                  Kênh gửi email tự động cấp hệ thống (mã OTP 2FA, đặt lại mật khẩu và cảnh báo bảo mật). Khuyến nghị sử dụng hộp thư theo tên miền riêng (VD: <code>no-reply@chaosin3d.io.vn</code>) thay cho Gmail cá nhân. Khóa SMTP được mã hóa AES-256-GCM trên máy chủ.
                </p>
              </div>
            </div>

            <div className="hn-fields-stack">
              <EmailDeliverabilityAdvisor
                emailConfig={form.emailConfig}
                supportEmail={form.branding.supportEmail}
                onApplyCustomDomainPreset={(patch) =>
                  setForm((prev) => ({
                    ...prev,
                    emailConfig: {
                      ...prev.emailConfig,
                      ...patch
                    }
                  }))
                }
              />

              <label className={`hn-switch-card ${form.emailConfig.enabled ? 'is-on' : ''}`}>
                <div className="hn-switch-copy">
                  <strong>Bật Dịch vụ Gửi Email Tự động Toàn Hệ thống (SMTP)</strong>
                  <span>
                    Cho phép hệ thống gửi mã bảo mật 6 chữ số (2FA), liên kết đặt lại mật khẩu và thông báo vận hành từ địa chỉ người gửi chính thức bên dưới.
                  </span>
                </div>
                <input
                  type="checkbox"
                  className="hn-switch-input"
                  checked={form.emailConfig.enabled}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      emailConfig: { ...form.emailConfig, enabled: e.target.checked }
                    })
                  }
                />
                <span className="hn-switch-pill" aria-hidden="true" />
              </label>

              <div className="hn-grid-2">
                <div className="hn-field">
                  <label className="hn-field-label" htmlFor="sa-smtp-sender-email">
                    Địa chỉ Email hệ thống gửi đi (Khuyến nghị tên miền riêng) <span className="hn-field-req">*</span>
                  </label>
                  <input
                    id="sa-smtp-sender-email"
                    type="email"
                    placeholder="VD: no-reply@chaosin3d.io.vn"
                    value={form.emailConfig.senderEmail}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        emailConfig: { ...form.emailConfig, senderEmail: e.target.value }
                      })
                    }
                  />
                  <span className="hn-field-hint">Ưu tiên địa chỉ theo tên miền tổ chức đã cấu hình bản ghi SPF, DKIM và DMARC</span>
                </div>

                <div className="hn-field">
                  <label className="hn-field-label" htmlFor="sa-smtp-sender-name">
                    Tên người gửi hiển thị trong hộp thư đến
                  </label>
                  <input
                    id="sa-smtp-sender-name"
                    placeholder="Hệ thống Quản lý Mầm non Kindexa"
                    value={form.emailConfig.senderName}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        emailConfig: { ...form.emailConfig, senderName: e.target.value }
                      })
                    }
                  />
                </div>
              </div>

              <div className="hn-grid-2">
                <div className="hn-field">
                  <label className="hn-field-label" htmlFor="sa-smtp-app-pwd">
                    Khóa xác thực SMTP / Mật khẩu ứng dụng{' '}
                    {!form.emailConfig.hasAppPassword && <span className="hn-field-req">*</span>}
                  </label>
                  <div className="sa-password-input-wrap">
                    <input
                      id="sa-smtp-app-pwd"
                      type={showSmtpPass ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder={
                        form.emailConfig.hasAppPassword
                          ? '•••• •••• •••• •••• (Để trống nếu giữ nguyên mật khẩu đã lưu)'
                          : 'Nhập 16 ký tự Mật khẩu ứng dụng Google (VD: abcd efgh ijkl mnop)'
                      }
                      value={form.emailConfig.appPassword}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          emailConfig: { ...form.emailConfig, appPassword: e.target.value }
                        })
                      }
                    />
                    <button
                      type="button"
                      className="sa-password-eye-btn"
                      data-no-progress="true"
                      onClick={() => setShowSmtpPass((v) => !v)}
                    >
                      {showSmtpPass ? 'Ẩn' : 'Hiện'}
                    </button>
                  </div>
                  <span className="hn-field-hint" style={{ color: form.emailConfig.hasAppPassword ? '#15803d' : '#64748b' }}>
                    {form.emailConfig.hasAppPassword
                      ? '✓ Máy chủ đã lưu khóa mã hóa Mật khẩu ứng dụng. Chỉ nhập lại khi bạn muốn thay khóa mới.'
                      : 'Hệ thống tự động bỏ khoảng trắng khi bạn dán mã 16 ký tự từ Google.'}
                  </span>
                </div>

                <div className="hn-grid-2" style={{ gap: 10 }}>
                  <div className="hn-field">
                    <label className="hn-field-label" htmlFor="sa-smtp-host">
                      Máy chủ SMTP
                    </label>
                    <input
                      id="sa-smtp-host"
                      value={form.emailConfig.smtpHost}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          emailConfig: { ...form.emailConfig, smtpHost: e.target.value }
                        })
                      }
                    />
                  </div>

                  <div className="hn-field">
                    <label className="hn-field-label" htmlFor="sa-smtp-port">
                      Cổng &amp; Chuẩn bảo mật
                    </label>
                    <select
                      id="sa-smtp-port"
                      value={String(form.emailConfig.smtpPort)}
                      onChange={(e) => {
                        const port = Number(e.target.value) || 465;
                        setForm({
                          ...form,
                          emailConfig: {
                            ...form.emailConfig,
                            smtpPort: port,
                            secure: port === 465
                          }
                        });
                      }}
                    >
                      <option value="465">465 (SSL/TLS — Khuyên dùng)</option>
                      <option value="587">587 (STARTTLS)</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* HƯỚNG DẪN TẠO GOOGLE APP PASSWORD 3 BƯỚC NGẮN GỌN */}
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 11,
                  background: '#F8FAFC',
                  border: '1px solid #CBD5E1',
                  fontSize: 12.8,
                  color: '#334155',
                  lineHeight: 1.55
                }}
              >
                <strong style={{ color: '#0F172A', display: 'block', marginBottom: 3 }}>
                  Hướng dẫn lấy Mật khẩu ứng dụng Gmail (16 ký tự) trong 30 giây:
                </strong>
                1. Đăng nhập Gmail gửi đi → Mở <strong>Quản lý Tài khoản Google → Bảo mật</strong> và bật <strong>Xác minh 2 bước</strong>.<br />
                2. Tìm mục <strong>Mật khẩu ứng dụng (App Passwords)</strong> → Đặt tên <em>&quot;Kindexa&quot;</em> → Bấm <strong>Tạo</strong>.<br />
                3. Sao chép chuỗi <strong>16 ký tự</strong> Google cấp và dán vào ô Mật khẩu ứng dụng ở trên (không dùng mật khẩu đăng nhập Gmail thông thường).
              </div>

              {/* KHUNG GỬI THỬ EMAIL KIỂM TRA KẾT NỐI TRỰC TIẾP */}
              <div
                style={{
                  padding: '14px 16px',
                  borderRadius: 12,
                  background: '#F0FDF4',
                  border: '1.5px solid #86EFAC',
                  display: 'grid',
                  gap: 10
                }}
              >
                <div style={{ fontSize: 13.5, fontWeight: 800, color: '#14532D' }}>
                  Kiểm tra kết nối Máy chủ Gmail ngay tại đây (có thể thử trước hoặc sau khi Lưu)
                </div>

                {testEmailNotice && (
                  <div
                    className={testEmailNotice.type === 'error' ? 'form-error' : 'timekeeping-notice success'}
                    role="status"
                    style={{ margin: 0 }}
                  >
                    <Icon name={testEmailNotice.type === 'error' ? 'alertCircle' : 'check'} size={15} />
                    <span>{testEmailNotice.text}</span>
                  </div>
                )}

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    type="email"
                    placeholder="Nhập địa chỉ Gmail nhận thử (VD: gmailcuaban@gmail.com)"
                    value={testRecipient}
                    onChange={(e) => setTestRecipient(e.target.value)}
                    style={{ flex: '1 1 260px', minWidth: 0, background: '#FFFFFF' }}
                  />
                  <button
                    type="button"
                    className="button button-secondary"
                    data-no-progress="true"
                    disabled={testingEmail || !testRecipient.trim()}
                    onClick={() => void handleSendTestEmail()}
                  >
                    <Icon name="send" size={15} />
                    <span>{testingEmail ? 'Đang kết nối Gmail...' : 'Gửi Email kiểm tra kết nối'}</span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* THANH LƯU CẤU HÌNH NỀN TẢNG */}
          <div className="hn-settings-save-bar">
            <div className={`hn-save-status ${hasUnsavedChanges ? 'dirty' : ''}`}>
              <span className="hn-save-dot" />
              <span>
                {hasUnsavedChanges
                  ? 'Bạn có thay đổi cấu hình nền tảng chưa lưu — hãy bấm Lưu cấu hình bên phải để áp dụng.'
                  : 'Toàn bộ thông số nền tảng SaaS đang đồng bộ với máy chủ trung tâm.'}
              </span>
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {hasUnsavedChanges && (
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={saving}
                  onClick={handleResetChanges}
                >
                  Hoàn tác thay đổi
                </button>
              )}
              <button
                type="submit"
                className="button button-primary"
                disabled={saving}
                aria-busy={saving}
              >
                <Icon name="check" size={16} />
                <span>{saving ? 'Đang lưu cấu hình...' : 'Lưu Cấu hình Nền tảng SaaS'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* CỘT TÓM TẮT TRỰC QUAN BÊN PHẢI — LUÔN PHẢN ÁNH ĐÚNG TRẠNG THÁI ĐÃ LƯU TRÊN MÁY CHỦ (V-02) */}
      <aside className="hn-settings-summary-aside">
        <div className="hn-summary-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <p className="card-kicker" style={{ color: '#237B3D', margin: 0 }}>TRẠNG THÁI HẠ TẦNG HIỆN HÀNH</p>
            {hasUnsavedChanges && (
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: 999,
                  background: '#fef3c7',
                  color: '#92400e',
                  border: '1px solid #fcd34d'
                }}
              >
                Có thay đổi chưa lưu
              </span>
            )}
          </div>
          <h3 style={{ margin: '6px 0 4px', fontSize: 16, fontWeight: 800, color: '#0f172a' }}>
            {savedSnapshot.branding.systemName || 'Kindexa'}
          </h3>
          <p style={{ margin: 0, fontSize: 12.2, color: '#64748b', lineHeight: 1.45 }}>
            Cấu hình đang thực sự có hiệu lực trên máy chủ cho <strong>{effectiveTotalSchools} trường thành viên</strong>.
          </p>

          <div className="hn-summary-list">
            <div className="hn-summary-row">
              <span>Hotline kỹ thuật</span>
              <strong>{savedSnapshot.branding.supportHotline || '—'}</strong>
            </div>
            <div className="hn-summary-row">
              <span>System Banner</span>
              <strong style={{ color: savedSnapshot.systemBanner.enabled ? '#237B3D' : '#64748b' }}>
                {savedSnapshot.systemBanner.enabled
                  ? (savedSnapshot.systemBanner.targetSchoolCodes || []).length === 0
                    ? 'Đang phát toàn chuỗi'
                    : `Đang phát (${(savedSnapshot.systemBanner.targetSchoolCodes || []).length} trường)`
                  : 'Đang tắt'}
              </strong>
            </div>
            <div className="hn-summary-row">
              <span>Chế độ bảo trì</span>
              <strong style={{ color: savedSnapshot.maintenanceMode.enabled ? '#e11d48' : '#15803d' }}>
                {savedSnapshot.maintenanceMode.enabled ? 'Đang bật bảo trì' : 'Hoạt động bình thường'}
              </strong>
            </div>
            <div className="hn-summary-row">
              <span>Đơn giá Gói Nền</span>
              <strong style={{ color: '#15803d' }}>
                {formatFullVnd(savedSnapshot.saasPricing.basePricePerStudentYear || 0)}/HS/năm
              </strong>
            </div>
            <div className="hn-summary-row">
              <span>Các gói Add-on mở bán</span>
              <strong>
                {(savedSnapshot.saasPricing.allModulePricing || []).filter((m) => m.pricingMode !== 'included').length} gói (tối thiểu{' '}
                {savedSnapshot.saasPricing.minBillableStudentsPerSchool || 0} HS)
              </strong>
            </div>
            <div className="hn-summary-row">
              <span>Năm học mặc định</span>
              <strong>{savedSnapshot.preschoolStandards.defaultSchoolYear || '—'}</strong>
            </div>
            <div className="hn-summary-row">
              <span>Gói mặc định trường mới</span>
              <strong>
                {savedSnapshot.preschoolStandards.defaultMaxStudentsPerSchool} HS ·{' '}
                {savedSnapshot.preschoolStandards.defaultMaxStaffPerSchool || 200} NS
              </strong>
            </div>
            <div className="hn-summary-row">
              <span>Phiên đăng nhập</span>
              <strong>{savedSnapshot.securityPolicy.sessionTimeoutHours} giờ</strong>
            </div>
            <div className="hn-summary-row">
              <span>Lá chắn Anti-Bot</span>
              <strong style={{ color: savedSnapshot.securityPolicy.antiBotShieldEnabled ? '#15803d' : '#d97706' }}>
                {savedSnapshot.securityPolicy.antiBotShieldEnabled ? 'Đang bảo vệ' : 'Đang tắt'}
              </strong>
            </div>
            <div className="hn-summary-row">
              <span>Máy chủ Email SMTP</span>
              <strong style={{ color: savedSnapshot.emailConfig?.enabled ? '#15803d' : '#b45309' }}>
                {savedSnapshot.emailConfig?.enabled
                  ? `Đang bật (${savedSnapshot.emailConfig.senderEmail || 'SMTP'})`
                  : 'Chưa bật'}
              </strong>
            </div>
          </div>
        </div>

        {onNavigateSection && (
          <div className="hn-summary-card" style={{ background: '#FFFDF7', borderColor: '#DFD3B6' }}>
            <p className="card-kicker">LỐI TẮT ĐIỀU HÀNH &amp; CÁ NHÂN</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
              <button
                type="button"
                data-no-progress="true"
                onClick={() => onNavigateSection('profile')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 12px',
                  borderRadius: 11,
                  background: '#ECFDF5',
                  border: '1.5px solid #86EFAC',
                  fontSize: 13,
                  fontWeight: 800,
                  color: '#14532D',
                  cursor: 'pointer'
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Icon name="shieldCheck" size={15} /> Tài khoản &amp; Bảo mật Cá nhân (@{superUser?.username || 'admin'})
                </span>
                <Icon name="chevronRight" size={15} />
              </button>
              <button
                type="button"
                data-no-progress="true"
                onClick={() => onNavigateSection('schools')}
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
                  <Icon name="classes" size={15} /> Quản lý Trường &amp; Tài khoản ({effectiveTotalSchools})
                </span>
                <Icon name="chevronRight" size={15} />
              </button>
              <button
                type="button"
                data-no-progress="true"
                onClick={() => onNavigateSection('audit')}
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
                  <Icon name="fileText" size={15} /> Nhật ký Từng Trường &amp; Webhook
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
                  <Icon name="chart" size={15} /> Tổng quan Kinh tế &amp; Hạ tầng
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
