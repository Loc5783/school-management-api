'use strict';

/**
 * @fileoverview Tầng Dịch vụ Điều hành Trung tâm Đa Trường (`superAdminControlService`).
 *
 * Đảm nhận toàn bộ nghiệp vụ tổng hợp số liệu toàn hệ thống cho `SuperAdmin`:
 * 1. Dashboard Hiệu năng & Sức khỏe Hệ thống (CPU/RAM/Uptime/Độ trễ MongoDB/Phiên hoạt động).
 * 2. Thống kê đa chiều toàn bộ Trường học (Điểm danh hôm nay & 30 ngày, Tỷ lệ lấp đầy lớp,
 *    Thu – Chi – Công nợ học phí, Nhân sự đi làm, Cảnh báo an toàn bếp ăn 24h & Phản hồi phụ huynh).
 * 3. Báo cáo Chi tiết 360° cho từng trường cụ thể (`getSchoolDetailedReport`) không cần chuyển ngữ cảnh.
 * 4. Quản lý Cấu hình Chung Hệ thống (`SystemSetting`) có bộ nhớ đệm ngắn hạn (15 giây) để tối ưu hiệu năng.
 * 5. Truy xuất Nhật ký Kiểm toán Hệ thống (`PlatformAuditLog`) có phân trang.
 */

const os = require('os');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { hashPassword } = require('../utils/passwordHash');
const { encryptHandoverPassword } = require('../utils/handoverCredentialCrypto');
const {
  MIN_PASSWORD_LENGTH,
  validatePasswordPolicy,
  generateSecureTemporaryPassword
} = require('../utils/passwordPolicy');
const { hasRealAllergy } = require('../utils/healthDeclarationNormalizer');
const { evaluateSenderDomainDeliverability } = require('../utils/emailDeliverabilityPolicy');
const { buildSchoolDisambiguationMap } = require('../utils/tenantNameNormalizer');
const {
  validateStrictUsername,
  checkStaffGlobalIdentityConflict
} = require('./staffIdentityGuardService');
const Tenant = require('../models/zone1_system/Tenant');
const User = require('../models/zone1_system/User');
const Notification = require('../models/zone1_system/Notification');
const PlatformAdmin = require('../models/zone1_system/PlatformAdmin');
const PlatformAuditLog = require('../models/zone1_system/PlatformAuditLog');
const AuditLog = require('../models/zone1_system/AuditLog');
const SystemSetting = require('../models/zone1_system/SystemSetting');
const Classroom = require('../models/zone3_school/Classroom');
const Student = require('../models/zone3_school/Student');
const StudentAttendance = require('../models/zone3_school/StudentAttendance');
const ParentFeedback = require('../models/zone3_school/ParentFeedback');
const Employee = require('../models/zone2_hr/Employee');
const AttendanceRecord = require('../models/zone2_hr/AttendanceRecord');
const AttendanceAuditLog = require('../models/zone2_hr/AttendanceAuditLog');
const TimekeepingDevice = require('../models/zone2_hr/TimekeepingDevice');
const TimekeepingWebhookLog = require('../models/zone2_hr/TimekeepingWebhookLog');
const FoodSample = require('../models/zone5_nutrition/FoodSample');
const Menu = require('../models/zone5_nutrition/Menu');
const { ensureAllPermissions } = require('./defaultAdminBootstrapService');
const { generateNextPersonCode } = require('./personCodeService');
const { runSafeTransaction } = require('../utils/safeTransaction');
const { buildVietnameseSearchRegex, stripVietnameseDiacritics, validateVietnamesePhone } = require('../utils/vietnameseSearch');
const {
  normalizeSmtpSecretInput,
  encryptSmtpAppPassword,
  inspectStoredSmtpPasswordState
} = require('./systemEmailService');
const {
  cleanupStaffOperationalAssignments,
  syncEmployeeToKitchenStaffIfApplicable
} = require('./staffLifecycleSyncService');
const { evaluateTenantLicenseState } = require('./tenantLicensePolicyService');

const ALL_MODULE_DEFINITIONS = [
  {
    key: 'classrooms',
    group: 'Lớp học & Học sinh',
    label: 'Quản lý Lớp học',
    desc: 'Tạo lớp, nhóm tuổi, sĩ số & phân công giáo viên',
    tier: 'core',
    defaultPricingMode: 'included',
    defaultAddonPrice: 0,
    required: false
  },
  {
    key: 'students',
    group: 'Lớp học & Học sinh',
    label: 'Hồ sơ & Y tế Học sinh',
    desc: 'Tiếp nhận bé, nhập Excel, dị ứng & chuyển lớp',
    tier: 'core',
    defaultPricingMode: 'included',
    defaultAddonPrice: 0,
    required: false
  },
  {
    key: 'attendance',
    group: 'Lớp học & Học sinh',
    label: 'Điểm danh & Đơn xin nghỉ',
    desc: 'Điểm danh hằng ngày, thống kê vắng & duyệt nghỉ phép',
    tier: 'core',
    defaultPricingMode: 'included',
    defaultAddonPrice: 0,
    required: false
  },
  {
    key: 'daily_care',
    group: 'Lớp học & Học sinh',
    label: 'Sổ chăm sóc hằng ngày',
    desc: 'Cập nhật ăn, ngủ, vệ sinh gửi Phụ huynh cuối ngày',
    tier: 'addon',
    defaultPricingMode: 'per_student_year',
    defaultAddonPrice: 10000,
    required: false
  },
  {
    key: 'pickups',
    group: 'An ninh, Bán trú & Chấm công',
    label: 'Đón trả trẻ bằng Mã QR',
    desc: 'Người đón hợp lệ & quét QR bàn giao trẻ an toàn',
    tier: 'addon',
    defaultPricingMode: 'per_student_year',
    defaultAddonPrice: 15000,
    required: false
  },
  {
    key: 'guard',
    group: 'An ninh, Bán trú & Chấm công',
    label: 'An ninh Trực cổng',
    desc: 'Sổ khách ra vào, giao nhận thực phẩm & trực cổng',
    tier: 'addon',
    defaultPricingMode: 'flat_school_year',
    defaultAddonPrice: 600000,
    required: false
  },
  {
    key: 'nutrition',
    group: 'An ninh, Bán trú & Chấm công',
    label: 'Bếp ăn, Thực đơn & Lưu mẫu',
    desc: 'Thực đơn tuần, suất nấu, kho thực phẩm & lưu mẫu 24h',
    tier: 'addon',
    defaultPricingMode: 'per_student_year',
    defaultAddonPrice: 20000,
    required: false
  },
  {
    key: 'timekeeping',
    group: 'An ninh, Bán trú & Chấm công',
    label: 'Máy chấm công Khuôn mặt',
    desc: 'Kết nối máy Hikvision, đồng bộ khuôn mặt & Webhook',
    tier: 'addon',
    defaultPricingMode: 'flat_school_year',
    defaultAddonPrice: 1200000,
    required: false
  },
  {
    key: 'accounts',
    group: 'Nhân sự, Phân quyền & Tài chính',
    label: 'Tài khoản & Phân quyền',
    desc: 'Cấp tài khoản Ban giám hiệu, Giáo viên, Nhân sự & Phụ huynh',
    tier: 'core',
    defaultPricingMode: 'included',
    defaultAddonPrice: 0,
    required: false
  },
  {
    key: 'hr',
    group: 'Nhân sự, Phân quyền & Tài chính',
    label: 'Nhân sự, Phân ca & Lương',
    desc: 'Hồ sơ nhân viên, ca trực, nghỉ phép & tính lương tháng',
    tier: 'addon',
    defaultPricingMode: 'flat_school_year',
    defaultAddonPrice: 1000000,
    required: false
  },
  {
    key: 'finance',
    group: 'Nhân sự, Phân quyền & Tài chính',
    label: 'Học phí, Kế toán & Sổ quỹ',
    desc: 'Phát hành phiếu thu, gạch nợ, hoàn tiền ăn & sổ quỹ',
    tier: 'addon',
    defaultPricingMode: 'per_student_year',
    defaultAddonPrice: 15000,
    required: false
  },
  {
    key: 'procurement',
    group: 'Nhân sự, Phân quyền & Tài chính',
    label: 'Tài sản & Mua sắm vật tư',
    desc: 'Quản lý thiết bị lớp/bếp, đề xuất mua sắm & bảo trì',
    tier: 'addon',
    defaultPricingMode: 'flat_school_year',
    defaultAddonPrice: 600000,
    required: false
  },
  {
    key: 'reports',
    group: 'Điều hành Giám đốc & Tương tác Phụ huynh',
    label: 'Điều hành & Báo cáo trường',
    desc: 'Bảng điều hành Hiệu trưởng, giao việc & báo cáo tổng hợp',
    tier: 'core',
    defaultPricingMode: 'included',
    defaultAddonPrice: 0,
    required: false
  },
  {
    key: 'chat',
    group: 'Điều hành Giám đốc & Tương tác Phụ huynh',
    label: 'Tin nhắn Giáo viên – Phụ huynh',
    desc: 'Nhắn tin trao đổi trực tiếp 1-1 giữa giáo viên và phụ huynh',
    tier: 'addon',
    defaultPricingMode: 'per_student_year',
    defaultAddonPrice: 10000,
    required: false
  },
  {
    key: 'feedback',
    group: 'Điều hành Giám đốc & Tương tác Phụ huynh',
    label: 'Góp ý & Duyệt sửa hồ sơ',
    desc: 'Tiếp nhận góp ý và duyệt yêu cầu cập nhật từ phụ huynh',
    tier: 'core',
    defaultPricingMode: 'included',
    defaultAddonPrice: 0,
    required: false
  },
  {
    key: 'notifications',
    group: 'Điều hành Giám đốc & Tương tác Phụ huynh',
    label: 'Bảng tin & Thông báo trường',
    desc: 'Đăng bản tin toàn trường và gửi thông báo tự động',
    tier: 'core',
    defaultPricingMode: 'included',
    defaultAddonPrice: 0,
    required: false
  }
];

const ALL_ENABLED_MODULES = ALL_MODULE_DEFINITIONS.map((m) => m.key);
const DEFAULT_CORE_MODULES = ALL_MODULE_DEFINITIONS.filter((m) => m.tier === 'core').map((m) => m.key);
const DEFAULT_ADDON_CATALOG = ALL_MODULE_DEFINITIONS.map((m) => ({
  moduleKey: m.key,
  pricingMode: m.defaultPricingMode || (m.tier === 'core' ? 'included' : 'per_student_year'),
  price: m.tier === 'core' ? 0 : (m.defaultAddonPrice || 0)
}));
const REQUIRED_CORE_MODULES = [];

const SETTINGS_CACHE_TTL_MS = 15 * 1000;
const DASHBOARD_CACHE_TTL_MS = 5 * 1000;
let cachedSettings = null;
let cachedSettingsAt = 0;
let cachedDashboard = null;
let cachedDashboardAt = 0;

const DEFAULT_SYSTEM_SETTINGS = {
  key: 'GLOBAL_CONFIG',
  branding: {
    systemName: 'Nền tảng Quản lý Mầm non Kindexa',
    supportEmail: 'support@kindexa.edu.vn',
    supportHotline: '1900 6868'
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
    standardCheckInTime: '07:00',
    standardCheckOutTime: '16:30',
    accountingCloseDay: 5,
    referenceCaloriesPerDay: 1250,
    foodSampleRetentionHours: 24,
    defaultMaxCampusesPerSchool: 3,
    defaultMaxStudentsPerSchool: 800,
    defaultMaxStaffPerSchool: 200
  },
  securityPolicy: {
    sessionTimeoutHours: 8,
    minPasswordLength: MIN_PASSWORD_LENGTH,
    antiBotShieldEnabled: true
  },
  saasPricing: {
    basePricePerStudentYear: 100000,
    minBillableStudentsPerSchool: 30,
    coreModules: DEFAULT_CORE_MODULES,
    addonCatalog: DEFAULT_ADDON_CATALOG
  },
  emailConfig: {
    enabled: false,
    provider: 'gmail',
    smtpHost: 'smtp.gmail.com',
    smtpPort: 465,
    secure: true,
    senderEmail: '',
    smtpUsername: '',
    senderName: 'Hệ thống Quản lý Mầm non Kindexa',
    hasAppPassword: false,
    isDecryptionBroken: false
  },
  updatedBy: 'system'
};

const sanitizePublicEmailConfig = (rawEmailCfg = {}, supportEmail = '') => {
  const port = Number.isInteger(Number(rawEmailCfg?.smtpPort)) ? Number(rawEmailCfg.smtpPort) : 465;
  const senderEmail = String(rawEmailCfg?.senderEmail || '').trim().toLowerCase();
  const smtpUsername = String(rawEmailCfg?.smtpUsername || '').trim();
  const deliverability = evaluateSenderDomainDeliverability(senderEmail, supportEmail);
  const hasRawCipherFields =
    rawEmailCfg && Object.prototype.hasOwnProperty.call(rawEmailCfg, 'appPasswordEncrypted');
  const secretState = hasRawCipherFields
    ? inspectStoredSmtpPasswordState(rawEmailCfg)
    : {
        hasValidAppPassword: Boolean(rawEmailCfg?.hasAppPassword),
        isDecryptionBroken: Boolean(rawEmailCfg?.isDecryptionBroken)
      };

  return {
    enabled: Boolean(rawEmailCfg?.enabled),
    provider:
      rawEmailCfg?.provider === 'custom_smtp' || (!deliverability.isPersonalFreemail && deliverability.hasSender)
        ? 'custom_smtp'
        : 'gmail',
    smtpHost: String(rawEmailCfg?.smtpHost || 'smtp.gmail.com').trim() || 'smtp.gmail.com',
    smtpPort: port,
    secure:
      port === 465 ? true : port === 587 || port === 2525 ? false : rawEmailCfg?.secure !== undefined ? Boolean(rawEmailCfg.secure) : true,
    senderEmail,
    smtpUsername,
    senderName: String(rawEmailCfg?.senderName || 'Hệ thống Quản lý Mầm non Kindexa').trim(),
    hasAppPassword: secretState.hasValidAppPassword,
    isDecryptionBroken: secretState.isDecryptionBroken,
    deliverability
  };
};

/**
 * Chuẩn hóa cấu hình Bảng giá Bản quyền Phần mềm SaaS (Gói Nền theo Học sinh/năm + Các Gói Add-on).
 * Hỗ trợ SuperAdmin chuyển bất kỳ phân hệ nào sang `included` (Gói Nền 0đ), `per_student_year` (đ/HS/năm)
 * hoặc `flat_school_year` (Trọn gói đ/trường/năm).
 *
 * @param {object | undefined} rawPricing
 * @returns {object}
 */
const normalizeSaasPricingConfig = (rawPricing = {}) => {
  const basePrice = Number.isFinite(Number(rawPricing?.basePricePerStudentYear))
    ? Math.max(0, Math.min(50000000, Math.round(Number(rawPricing.basePricePerStudentYear))))
    : DEFAULT_SYSTEM_SETTINGS.saasPricing.basePricePerStudentYear;

  const minStudents = Number.isFinite(Number(rawPricing?.minBillableStudentsPerSchool))
    ? Math.max(0, Math.min(5000, Math.round(Number(rawPricing.minBillableStudentsPerSchool))))
    : DEFAULT_SYSTEM_SETTINGS.saasPricing.minBillableStudentsPerSchool;

  const sourceCatalog = Array.isArray(rawPricing?.allModulePricing) && rawPricing.allModulePricing.length > 0
    ? rawPricing.allModulePricing
    : (Array.isArray(rawPricing?.addonCatalog) ? rawPricing.addonCatalog : []);

  const rawAddonMap = new Map(
    sourceCatalog.map((item) => [
      String(item?.moduleKey || '').trim(),
      item
    ])
  );

  const modulePricingList = ALL_MODULE_DEFINITIONS.map((mod) => {
    const saved = rawAddonMap.get(mod.key);
    const defaultMode = mod.defaultPricingMode || (mod.tier === 'core' ? 'included' : 'per_student_year');
    const validModes = ['included', 'per_student_year', 'flat_school_year'];
    const mode = saved && validModes.includes(saved.pricingMode) ? saved.pricingMode : defaultMode;
    const rawPrice = saved && Number.isFinite(Number(saved.price))
      ? Math.max(0, Math.min(500000000, Math.round(Number(saved.price))))
      : (mod.defaultAddonPrice || 0);
    const price = mode === 'included' ? 0 : rawPrice;

    return {
      moduleKey: mod.key,
      label: mod.label,
      group: mod.group,
      desc: mod.desc,
      pricingMode: mode,
      price
    };
  });

  const coreModules = modulePricingList.filter((m) => m.pricingMode === 'included').map((m) => m.moduleKey);
  const addonCatalog = modulePricingList.filter((m) => m.pricingMode !== 'included');

  return {
    basePricePerStudentYear: basePrice,
    minBillableStudentsPerSchool: minStudents,
    coreModules,
    addonCatalog,
    allModulePricing: modulePricingList
  };
};

/**
 * Tính toán chi tiết Phí bản quyền phần mềm SaaS theo năm (ARR) và tháng (MRR) cho 1 đơn vị trường.
 * Hỗ trợ:
 * - Đơn giá nền chuẩn hoặc đơn giá nền riêng của trường (`customBasePricePerStudentYear`).
 * - Điều chỉnh giá riêng từng gói Add-on cho từng trường (`addonOverrides`: đổi mức tiền, đổi sang trọn gói/theo HS hoặc tặng kèm 0đ).
 */
const calculateSchoolSaasBilling = (tenant, actualEnrolledStudents, enabledModules, saasPricingConfig) => {
  const pricing = normalizeSaasPricingConfig(saasPricingConfig);
  const custom = tenant?.saasBilling || {};
  const actualStudents = Math.max(0, Number(actualEnrolledStudents) || 0);

  const useCustomBasePrice = Boolean(custom.useCustomBasePrice && custom.customBasePricePerStudentYear != null);
  const effectiveBasePrice = useCustomBasePrice
    ? Math.max(0, Math.round(Number(custom.customBasePricePerStudentYear) || 0))
    : pricing.basePricePerStudentYear;

  const useCustomMinStudents = Boolean(custom.useCustomMinStudents && custom.customMinBillableStudents != null);
  const effectiveMinStudents = useCustomMinStudents
    ? Math.max(0, Math.round(Number(custom.customMinBillableStudents) || 0))
    : pricing.minBillableStudentsPerSchool;

  const billableStudents = Math.max(actualStudents, effectiveMinStudents);
  const coreAnnualAmount = billableStudents * effectiveBasePrice;

  const rawOverrides = Array.isArray(custom.addonOverrides) ? custom.addonOverrides : [];
  const overrideMap = new Map(
    rawOverrides
      .filter((o) => o && o.moduleKey)
      .map((o) => [String(o.moduleKey).trim(), o])
  );

  const enabledSet = new Set(Array.isArray(enabledModules) ? enabledModules : ALL_ENABLED_MODULES);
  const activeAddons = [];
  let perStudentAddonAnnualAmount = 0;
  let flatAddonAnnualAmount = 0;

  for (const addon of pricing.addonCatalog) {
    if (!enabledSet.has(addon.moduleKey)) continue;
    const ov = overrideMap.get(addon.moduleKey);
    const hasOverride = Boolean(ov && ['free', 'per_student_year', 'flat_school_year'].includes(ov.pricingMode));
    const effectiveMode = hasOverride ? ov.pricingMode : addon.pricingMode;
    const effectivePrice = hasOverride
      ? (ov.pricingMode === 'free' ? 0 : Math.max(0, Math.round(Number(ov.price) || 0)))
      : addon.price;

    const annualAmount = effectiveMode === 'free'
      ? 0
      : effectiveMode === 'flat_school_year'
        ? effectivePrice
        : billableStudents * effectivePrice;

    if (effectiveMode === 'flat_school_year') {
      flatAddonAnnualAmount += annualAmount;
    } else {
      perStudentAddonAnnualAmount += annualAmount;
    }

    activeAddons.push({
      moduleKey: addon.moduleKey,
      label: addon.label,
      pricingMode: effectiveMode,
      unitPrice: effectivePrice,
      standardPricingMode: addon.pricingMode,
      standardUnitPrice: addon.price,
      isCustomOverride: hasOverride,
      annualAmount
    });
  }

  const addonAnnualAmount = perStudentAddonAnnualAmount + flatAddonAnnualAmount;
  const subtotalAnnualAmount = coreAnnualAmount + addonAnnualAmount;
  const discountPercent = Math.min(100, Math.max(0, Number(custom.discountPercent) || 0));
  const discountAmount = Math.round((subtotalAnnualAmount * discountPercent) / 100);
  const netAnnualAmount = Math.max(0, subtotalAnnualAmount - discountAmount);

  const isTrial = (tenant?.subscriptionPlan || 'professional') === 'trial';
  const isDemoTenant = Boolean(tenant?.isDemoTenant);
  const isActive = (tenant?.status || 'active') === 'active';
  const licenseState = evaluateTenantLicenseState(tenant);
  const contractedArr = isActive && !isTrial && !isDemoTenant && !licenseState.isExpired ? netAnnualAmount : 0;
  const overdueArr = isActive && !isTrial && !isDemoTenant && licenseState.isExpired ? netAnnualAmount : 0;
  const potentialTrialArr = isActive && isTrial && !isDemoTenant && !licenseState.isExpired ? netAnnualAmount : 0;
  const demoExcludedArr = isDemoTenant ? netAnnualAmount : 0;
  const estimatedMrr = Math.round(contractedArr / 12);

  return {
    actualStudents,
    effectiveMinStudents,
    billableStudents,
    effectiveBasePrice,
    useCustomBasePrice,
    customBasePricePerStudentYear: custom.customBasePricePerStudentYear ?? null,
    useCustomMinStudents,
    customMinBillableStudents: custom.customMinBillableStudents ?? null,
    discountPercent,
    discountAmount,
    coreAnnualAmount,
    perStudentAddonAnnualAmount,
    flatAddonAnnualAmount,
    addonAnnualAmount,
    subtotalAnnualAmount,
    netAnnualAmount,
    contractedArr,
    overdueArr,
    potentialTrialArr,
    demoExcludedArr,
    estimatedMrr,
    isTrial,
    isDemoTenant,
    isExpired: licenseState.isExpired,
    contractStatus: licenseState.contractStatus,
    activeAddons,
    addonOverrides: rawOverrides.map((o) => ({
      moduleKey: o.moduleKey,
      pricingMode: o.pricingMode,
      price: Number(o.price) || 0
    })),
    activeAddonCount: activeAddons.length,
    activeCoreCount: pricing.coreModules.filter((k) => enabledSet.has(k)).length,
    billingNote: custom.billingNote || ''
  };
};

/**
 * Chuẩn hóa danh sách phân hệ kích hoạt của trường, luôn giữ các phân hệ lõi bắt buộc.
 *
 * @param {string[] | undefined} rawModules
 * @returns {string[]}
 */
const sanitizeEnabledModules = (rawModules, { preserveExplicitSelection = false } = {}) => {
  if (!Array.isArray(rawModules)) return [...ALL_ENABLED_MODULES];
  const validSet = new Set(ALL_ENABLED_MODULES);
  const selected = new Set(REQUIRED_CORE_MODULES);
  for (const item of rawModules) {
    const key = String(item || '').trim();
    if (validSet.has(key)) selected.add(key);
  }
  // Tương thích ngược cho các trường cũ lưu 14 module trước khi tách riêng 'accounts' & 'daily_care'
  if (!preserveExplicitSelection) {
    if (selected.size >= 12 && !rawModules.includes('accounts') && !rawModules.includes('daily_care')) {
      selected.add('accounts');
      selected.add('daily_care');
    }
  }
  if (selected.size === 0) {
    selected.add('students');
  }
  return ALL_ENABLED_MODULES.filter((k) => selected.has(k));
};

/**
 * Đọc cấu hình chung toàn hệ thống (có cache ngắn hạn 15s để không tăng tải DB trên mỗi request).
 *
 * @param {{ bypassCache?: boolean }} [options]
 * @returns {Promise<object>}
 */
const getSystemSettings = async ({ bypassCache = false } = {}) => {
  const now = Date.now();
  if (!bypassCache && cachedSettings && now - cachedSettingsAt < SETTINGS_CACHE_TTL_MS) {
    return cachedSettings;
  }

  if (mongoose.connection.readyState !== 1) {
    return { ...DEFAULT_SYSTEM_SETTINGS };
  }

  let doc = await SystemSetting.findOne({ key: 'GLOBAL_CONFIG' }).select('-connectorBridgeSecurity').lean();
  if (!doc) {
    doc = {
      ...DEFAULT_SYSTEM_SETTINGS,
      saasPricing: normalizeSaasPricingConfig(DEFAULT_SYSTEM_SETTINGS.saasPricing)
    };
  } else {
    const mergedBranding = { ...DEFAULT_SYSTEM_SETTINGS.branding, ...(doc.branding || {}) };
    const hasLegacySystemName = /(hoa\s*nắng|hoa\s*nang|hoanang)/i.test(String(mergedBranding.systemName || ''));
    const hasLegacySupportEmail = /@hoanang([.-]|$)/i.test(String(mergedBranding.supportEmail || ''));
    if (hasLegacySystemName || hasLegacySupportEmail) {
      if (hasLegacySystemName) {
        mergedBranding.systemName = DEFAULT_SYSTEM_SETTINGS.branding.systemName;
      }
      if (hasLegacySupportEmail) {
        mergedBranding.supportEmail = DEFAULT_SYSTEM_SETTINGS.branding.supportEmail;
      }
      SystemSetting.updateOne(
        { key: 'GLOBAL_CONFIG' },
        {
          $set: {
            'branding.systemName': mergedBranding.systemName,
            'branding.supportEmail': mergedBranding.supportEmail
          }
        }
      ).catch(() => {});
    }

    const mergedSecurityPolicy = {
      ...DEFAULT_SYSTEM_SETTINGS.securityPolicy,
      ...(doc.securityPolicy || {})
    };
    // NOTE: Tự động nâng cấp giá trị minPasswordLength cũ (6 hoặc 8 ký tự trước P0-6) lên chuẩn tối thiểu 10 ký tự
    // để SuperAdmin lưu các mục khác (như Cấu hình Email SMTP) không bao giờ bị chặn lỗi 422 do dữ liệu cũ.
    if (
      !Number.isInteger(Number(mergedSecurityPolicy.minPasswordLength)) ||
      Number(mergedSecurityPolicy.minPasswordLength) < MIN_PASSWORD_LENGTH
    ) {
      mergedSecurityPolicy.minPasswordLength = MIN_PASSWORD_LENGTH;
      SystemSetting.updateOne(
        { key: 'GLOBAL_CONFIG' },
        { $set: { 'securityPolicy.minPasswordLength': MIN_PASSWORD_LENGTH } }
      ).catch(() => {});
    }

    doc = {
      ...DEFAULT_SYSTEM_SETTINGS,
      ...doc,
      branding: mergedBranding,
      systemBanner: { ...DEFAULT_SYSTEM_SETTINGS.systemBanner, ...(doc.systemBanner || {}) },
      maintenanceMode: { ...DEFAULT_SYSTEM_SETTINGS.maintenanceMode, ...(doc.maintenanceMode || {}) },
      preschoolStandards: { ...DEFAULT_SYSTEM_SETTINGS.preschoolStandards, ...(doc.preschoolStandards || {}) },
      securityPolicy: mergedSecurityPolicy,
      saasPricing: normalizeSaasPricingConfig(doc.saasPricing),
      emailConfig: sanitizePublicEmailConfig(doc.emailConfig, mergedBranding.supportEmail)
    };
  }

  cachedSettings = doc;
  cachedSettingsAt = now;
  return doc;
};

const invalidateSystemSettingsCache = () => {
  cachedSettings = null;
  cachedSettingsAt = 0;
  cachedDashboard = null;
  cachedDashboardAt = 0;
};

const invalidatePlatformDashboardCache = () => {
  cachedDashboard = null;
  cachedDashboardAt = 0;
};

const isAntiBotShieldEnabledSync = () => {
  if (!cachedSettings) return true;
  return cachedSettings.securityPolicy?.antiBotShieldEnabled !== false;
};

/**
 * Cập nhật cấu hình chung toàn hệ thống do SuperAdmin thực hiện và ghi nhận AuditLog.
 *
 * @param {object} payload
 * @param {{ _id: any, username: string }} actor
 * @returns {Promise<object>}
 */
const updateSystemSettings = async (payload = {}, actor) => {
  const current = await getSystemSettings({ bypassCache: true });

  const branding = { ...current.branding };
  if (payload.branding && typeof payload.branding === 'object') {
    if (payload.branding.systemName != null) {
      const cleanName = String(payload.branding.systemName).trim();
      if (cleanName.length < 2 || cleanName.length > 160) {
        throw Object.assign(new Error('Tên hệ thống phải từ 2 đến 160 ký tự'), { statusCode: 422 });
      }
      branding.systemName = cleanName;
    }
    if (payload.branding.supportEmail != null) {
      const cleanEmail = String(payload.branding.supportEmail).trim().toLowerCase();
      if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        throw Object.assign(new Error('Email hỗ trợ không đúng định dạng'), { statusCode: 422 });
      }
      branding.supportEmail = cleanEmail;
    }
    if (payload.branding.supportHotline != null) {
      const cleanHotline = String(payload.branding.supportHotline).trim().slice(0, 40);
      if (cleanHotline) {
        const digitCount = (cleanHotline.match(/\d/g) || []).length;
        if (!/^[\d\s+\-.()]{4,40}$/.test(cleanHotline) || digitCount < 4) {
          throw Object.assign(
            new Error('Hotline kỹ thuật không hợp lệ (chỉ nhập chữ số, khoảng trắng hoặc ký tự +, -, (); tối thiểu 4 chữ số)'),
            { statusCode: 422 }
          );
        }
      }
      branding.supportHotline = cleanHotline;
    }
  }

  const systemBanner = { ...current.systemBanner };
  if (payload.systemBanner && typeof payload.systemBanner === 'object') {
    if (payload.systemBanner.enabled !== undefined) {
      systemBanner.enabled = Boolean(payload.systemBanner.enabled);
    }
    if (payload.systemBanner.level != null) {
      const lvl = String(payload.systemBanner.level).trim();
      if (!['info', 'warning', 'critical'].includes(lvl)) {
        throw Object.assign(new Error('Mức độ thông báo hệ thống không hợp lệ'), { statusCode: 422 });
      }
      systemBanner.level = lvl;
    }
    if (payload.systemBanner.message != null) {
      systemBanner.message = String(payload.systemBanner.message).trim().slice(0, 500);
    }
    if (Array.isArray(payload.systemBanner.targetSchoolCodes)) {
      systemBanner.targetSchoolCodes = [
        ...new Set(
          payload.systemBanner.targetSchoolCodes
            .map((c) => String(c || '').trim().toUpperCase())
            .filter(Boolean)
        )
      ];
    }
    if (systemBanner.enabled && !systemBanner.message) {
      throw Object.assign(new Error('Vui lòng nhập nội dung thông báo trước khi bật System Banner'), { statusCode: 422 });
    }
  }

  const maintenanceMode = { ...current.maintenanceMode };
  if (payload.maintenanceMode && typeof payload.maintenanceMode === 'object') {
    if (payload.maintenanceMode.enabled !== undefined) {
      maintenanceMode.enabled = Boolean(payload.maintenanceMode.enabled);
    }
    if (payload.maintenanceMode.message != null) {
      const msg = String(payload.maintenanceMode.message).trim().slice(0, 500);
      maintenanceMode.message = msg || DEFAULT_SYSTEM_SETTINGS.maintenanceMode.message;
    }
  }

  const preschoolStandards = { ...current.preschoolStandards };
  if (payload.preschoolStandards && typeof payload.preschoolStandards === 'object') {
    const ps = payload.preschoolStandards;
    if (ps.defaultSchoolYear != null) {
      const sy = String(ps.defaultSchoolYear).trim();
      if (!/^\d{4}-\d{4}$/.test(sy)) {
        throw Object.assign(new Error('Năm học chuẩn phải theo định dạng YYYY-YYYY (VD: 2026-2027)'), { statusCode: 422 });
      }
      preschoolStandards.defaultSchoolYear = sy;
    }
    const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (ps.standardCheckInTime != null) {
      const t = String(ps.standardCheckInTime).trim();
      if (!timeRegex.test(t)) throw Object.assign(new Error('Giờ đón chuẩn không hợp lệ (HH:MM)'), { statusCode: 422 });
      preschoolStandards.standardCheckInTime = t;
    }
    if (ps.standardCheckOutTime != null) {
      const t = String(ps.standardCheckOutTime).trim();
      if (!timeRegex.test(t)) throw Object.assign(new Error('Giờ trả chuẩn không hợp lệ (HH:MM)'), { statusCode: 422 });
      preschoolStandards.standardCheckOutTime = t;
    }
    if (ps.accountingCloseDay != null) {
      const day = Number(ps.accountingCloseDay);
      if (!Number.isInteger(day) || day < 1 || day > 28) {
        throw Object.assign(new Error('Ngày khóa sổ kế toán hàng tháng phải từ 1 đến 28'), { statusCode: 422 });
      }
      preschoolStandards.accountingCloseDay = day;
    }
    if (ps.referenceCaloriesPerDay != null) {
      const cal = Number(ps.referenceCaloriesPerDay);
      if (!Number.isFinite(cal) || cal < 600 || cal > 2500) {
        throw Object.assign(new Error('Định mức năng lượng tham chiếu phải từ 600 đến 2500 Kcal/ngày'), { statusCode: 422 });
      }
      preschoolStandards.referenceCaloriesPerDay = Math.round(cal);
    }
    if (ps.foodSampleRetentionHours != null) {
      const hrs = Number(ps.foodSampleRetentionHours);
      if (!Number.isInteger(hrs) || hrs < 24 || hrs > 72) {
        throw Object.assign(new Error('Thời gian lưu mẫu thức ăn tối thiểu phải từ 24 đến 72 giờ (quy định ATTP >= 24h)'), { statusCode: 422 });
      }
      preschoolStandards.foodSampleRetentionHours = hrs;
    }
    if (ps.defaultMaxCampusesPerSchool != null) {
      const mc = Number(ps.defaultMaxCampusesPerSchool);
      if (!Number.isInteger(mc) || mc < 1 || mc > 100) {
        throw Object.assign(new Error('Hạn mức phân hiệu mặc định phải từ 1 đến 100'), { statusCode: 422 });
      }
      preschoolStandards.defaultMaxCampusesPerSchool = mc;
    }
    if (ps.defaultMaxStudentsPerSchool != null) {
      const ms = Number(ps.defaultMaxStudentsPerSchool);
      if (!Number.isInteger(ms) || ms < 10 || ms > 20000) {
        throw Object.assign(new Error('Hạn mức học sinh mặc định phải từ 10 đến 20.000'), { statusCode: 422 });
      }
      preschoolStandards.defaultMaxStudentsPerSchool = ms;
    }
    if (ps.defaultMaxStaffPerSchool != null) {
      const mst = Number(ps.defaultMaxStaffPerSchool);
      if (!Number.isInteger(mst) || mst < 5 || mst > 5000) {
        throw Object.assign(new Error('Hạn mức nhân sự mặc định phải từ 5 đến 5.000'), { statusCode: 422 });
      }
      preschoolStandards.defaultMaxStaffPerSchool = mst;
    }
  }

  const securityPolicy = { ...current.securityPolicy };
  if (payload.securityPolicy && typeof payload.securityPolicy === 'object') {
    const sp = payload.securityPolicy;
    if (sp.sessionTimeoutHours != null) {
      const hrs = Number(sp.sessionTimeoutHours);
      if (!Number.isInteger(hrs) || hrs < 1 || hrs > 72) {
        throw Object.assign(new Error('Thời hạn phiên đăng nhập phải từ 1 đến 72 giờ'), { statusCode: 422 });
      }
      securityPolicy.sessionTimeoutHours = hrs;
    }
    if (sp.minPasswordLength != null) {
      const len = Number(sp.minPasswordLength);
      if (!Number.isInteger(len) || len < MIN_PASSWORD_LENGTH || len > 32) {
        throw Object.assign(new Error(`Độ dài mật khẩu tối thiểu phải từ ${MIN_PASSWORD_LENGTH} đến 32 ký tự`), { statusCode: 422 });
      }
      securityPolicy.minPasswordLength = len;
    }
    if (sp.antiBotShieldEnabled !== undefined) {
      securityPolicy.antiBotShieldEnabled = Boolean(sp.antiBotShieldEnabled);
    }
  }

  let saasPricingToSave = normalizeSaasPricingConfig(current.saasPricing);
  if (payload.saasPricing && typeof payload.saasPricing === 'object') {
    const rawSp = payload.saasPricing;
    if (rawSp.basePricePerStudentYear != null) {
      const bp = Number(rawSp.basePricePerStudentYear);
      if (!Number.isFinite(bp) || bp < 10000 || bp > 50000000) {
        throw Object.assign(
          new Error('Đơn giá bản quyền nền trên mỗi học sinh/năm tối thiểu 10.000 đ và tối đa 50.000.000 đ (không được đặt 0 đ)'),
          { statusCode: 422 }
        );
      }
    }
    if (rawSp.minBillableStudentsPerSchool != null) {
      const minS = Number(rawSp.minBillableStudentsPerSchool);
      if (!Number.isFinite(minS) || minS < 0 || minS > 5000) {
        throw Object.assign(new Error('Số học sinh tính phí tối thiểu mỗi trường phải từ 0 đến 5.000'), { statusCode: 422 });
      }
    }
    const incomingList = Array.isArray(rawSp.allModulePricing)
      ? rawSp.allModulePricing
      : Array.isArray(rawSp.addonCatalog)
        ? rawSp.addonCatalog
        : null;
    const mergedCatalog = incomingList
      ? (() => {
        const incomingMap = new Map(
          incomingList
            .filter((x) => x && x.moduleKey)
            .map((x) => [String(x.moduleKey).trim(), x])
        );
        return saasPricingToSave.allModulePricing.map(
          (existing) => incomingMap.get(existing.moduleKey) || existing
        );
      })()
      : saasPricingToSave.allModulePricing;

    saasPricingToSave = normalizeSaasPricingConfig({
      basePricePerStudentYear: rawSp.basePricePerStudentYear ?? saasPricingToSave.basePricePerStudentYear,
      minBillableStudentsPerSchool: rawSp.minBillableStudentsPerSchool ?? saasPricingToSave.minBillableStudentsPerSchool,
      addonCatalog: mergedCatalog
    });
  }

  // Đọc bản ghi gốc trong DB để bảo toàn mật khẩu ứng dụng SMTP đã mã hóa khi không đổi mật khẩu mới
  const rawStoredDoc = await SystemSetting.findOne({ key: 'GLOBAL_CONFIG' }).select('emailConfig').lean();
  const storedEmailCfg = rawStoredDoc?.emailConfig || {};
  const emailConfigToSave = {
    enabled: Boolean(storedEmailCfg.enabled),
    provider: storedEmailCfg.provider === 'custom_smtp' ? 'custom_smtp' : 'gmail',
    smtpHost: String(storedEmailCfg.smtpHost || 'smtp.gmail.com').trim() || 'smtp.gmail.com',
    smtpPort: Number(storedEmailCfg.smtpPort) || 465,
    secure: storedEmailCfg.secure !== undefined ? Boolean(storedEmailCfg.secure) : true,
    senderEmail: String(storedEmailCfg.senderEmail || '').trim().toLowerCase(),
    smtpUsername: String(storedEmailCfg.smtpUsername || '').trim(),
    senderName: String(storedEmailCfg.senderName || 'Hệ thống Quản lý Mầm non Kindexa').trim(),
    appPasswordEncrypted: storedEmailCfg.appPasswordEncrypted || '',
    appPasswordIv: storedEmailCfg.appPasswordIv || '',
    appPasswordTag: storedEmailCfg.appPasswordTag || ''
  };

  if (payload.emailConfig && typeof payload.emailConfig === 'object') {
    const ec = payload.emailConfig;
    if (ec.enabled !== undefined) {
      emailConfigToSave.enabled = Boolean(ec.enabled);
    }
    if (ec.provider != null) {
      emailConfigToSave.provider = ec.provider === 'custom_smtp' ? 'custom_smtp' : 'gmail';
    }
    if (ec.smtpHost != null) {
      const host = String(ec.smtpHost).trim();
      if (!host || host.length > 160 || /\s/.test(host)) {
        throw Object.assign(new Error('Máy chủ SMTP không hợp lệ (VD: smtp.gmail.com)'), { statusCode: 422 });
      }
      emailConfigToSave.smtpHost = host;
    }
    if (ec.smtpPort != null) {
      const port = Number(ec.smtpPort);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw Object.assign(new Error('Cổng SMTP phải là số nguyên từ 1 đến 65535 (chuẩn là 465 SSL/TLS hoặc 587 STARTTLS)'), { statusCode: 422 });
      }
      emailConfigToSave.smtpPort = port;
      if (ec.secure === undefined || port === 465 || port === 587 || port === 2525) {
        emailConfigToSave.secure = port === 465;
      }
    }
    if (
      ec.secure !== undefined &&
      emailConfigToSave.smtpPort !== 465 &&
      emailConfigToSave.smtpPort !== 587 &&
      emailConfigToSave.smtpPort !== 2525
    ) {
      emailConfigToSave.secure = Boolean(ec.secure);
    }
    if (ec.senderEmail != null) {
      const cleanSender = String(ec.senderEmail).trim().toLowerCase();
      if (cleanSender && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanSender)) {
        throw Object.assign(new Error('Địa chỉ Email hệ thống gửi đi không đúng định dạng email'), { statusCode: 422 });
      }
      emailConfigToSave.senderEmail = cleanSender;
    }
    if (ec.smtpUsername != null) {
      const cleanSmtpUser = String(ec.smtpUsername).trim().slice(0, 160);
      if (/\s/.test(cleanSmtpUser)) {
        throw Object.assign(new Error('Tài khoản đăng nhập SMTP không được chứa khoảng trắng'), { statusCode: 422 });
      }
      emailConfigToSave.smtpUsername = cleanSmtpUser;
    }
    if (ec.senderName != null) {
      const cleanSenderName = String(ec.senderName).trim().slice(0, 160);
      emailConfigToSave.senderName = cleanSenderName || 'Hệ thống Quản lý Mầm non Kindexa';
    }
    if (ec.clearAppPassword === true) {
      emailConfigToSave.appPasswordEncrypted = '';
      emailConfigToSave.appPasswordIv = '';
      emailConfigToSave.appPasswordTag = '';
    } else if (typeof ec.appPassword === 'string') {
      const cleanAppPass = normalizeSmtpSecretInput(ec.appPassword);
      if (cleanAppPass.length > 0) {
        if (cleanAppPass.length < 8 || cleanAppPass.length > 256) {
          throw Object.assign(
            new Error('Khóa xác thực SMTP / Mật khẩu ứng dụng phải từ 8 đến 256 ký tự (Google App Password chuẩn gồm 16 ký tự)'),
            { statusCode: 422 }
          );
        }
        const enc = encryptSmtpAppPassword(cleanAppPass);
        emailConfigToSave.appPasswordEncrypted = enc.encrypted;
        emailConfigToSave.appPasswordIv = enc.iv;
        emailConfigToSave.appPasswordTag = enc.tag;
      }
    }

    const postSaveSecretState = inspectStoredSmtpPasswordState(emailConfigToSave);
    if (emailConfigToSave.enabled && (!emailConfigToSave.senderEmail || !postSaveSecretState.hasValidAppPassword)) {
      const missingReason = postSaveSecretState.isDecryptionBroken
        ? 'Khóa mã hóa cũ trên máy chủ không còn giải mã được — vui lòng nhập lại Mật khẩu ứng dụng / Khóa SMTP mới trước khi bật dịch vụ gửi Email'
        : 'Để bật dịch vụ gửi Email hệ thống, vui lòng nhập đầy đủ Địa chỉ Email gửi đi và Khóa xác thực SMTP / Mật khẩu ứng dụng';
      throw Object.assign(new Error(missingReason), { statusCode: 422 });
    }
  }

  const updated = await SystemSetting.findOneAndUpdate(
    { key: 'GLOBAL_CONFIG' },
    {
      $set: {
        branding,
        systemBanner,
        maintenanceMode,
        preschoolStandards,
        securityPolicy,
        emailConfig: emailConfigToSave,
        saasPricing: {
          basePricePerStudentYear: saasPricingToSave.basePricePerStudentYear,
          minBillableStudentsPerSchool: saasPricingToSave.minBillableStudentsPerSchool,
          coreModules: saasPricingToSave.coreModules,
          addonCatalog: saasPricingToSave.allModulePricing.map((a) => ({
            moduleKey: a.moduleKey,
            pricingMode: a.pricingMode,
            price: a.price
          }))
        },
        updatedBy: actor?.username || 'superadmin'
      }
    },
    { upsert: true, returnDocument: 'after' }
  ).lean();

  invalidateSystemSettingsCache();

  if (actor?._id) {
    await PlatformAuditLog.create({
      actorId: actor._id,
      actorUsername: actor.username || 'superadmin',
      action: 'UPDATE_GLOBAL_SYSTEM_SETTINGS',
      targetType: 'system_setting',
      targetId: 'GLOBAL_CONFIG',
      details: {
        bannerEnabled: systemBanner.enabled,
        maintenanceEnabled: maintenanceMode.enabled,
        defaultSchoolYear: preschoolStandards.defaultSchoolYear,
        antiBotShieldEnabled: securityPolicy.antiBotShieldEnabled,
        basePricePerStudentYear: saasPricingToSave.basePricePerStudentYear
      }
    });
  }

  return {
    ...updated,
    saasPricing: saasPricingToSave,
    emailConfig: sanitizePublicEmailConfig(emailConfigToSave, branding.supportEmail)
  };
};

/**
 * Đo thông số sức khỏe máy chủ & độ trễ kết nối MongoDB thời gian thực.
 *
 * @returns {Promise<object>}
 */
const measureSystemHealth = async () => {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);
  const procMem = process.memoryUsage();

  let dbPingMs = null;
  let dbConnected = mongoose.connection.readyState === 1;
  if (dbConnected && mongoose.connection.db) {
    const startNs = process.hrtime.bigint();
    try {
      await mongoose.connection.db.admin().ping();
      dbPingMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      dbPingMs = Math.round(dbPingMs * 100) / 100;
    } catch {
      dbConnected = false;
    }
  }

  return {
    status: dbConnected ? 'healthy' : 'degraded',
    uptimeSeconds: Math.floor(process.uptime()),
    serverUptimeSeconds: Math.floor(os.uptime()),
    nodeVersion: process.version,
    platform: `${os.type()} ${os.arch()}`,
    cpuCores: os.cpus()?.length || 1,
    loadAverage1m: Number((os.loadavg?.()[0] || 0).toFixed(2)),
    memory: {
      systemTotalMb: Math.round(totalMem / (1024 * 1024)),
      systemUsedMb: Math.round(usedMem / (1024 * 1024)),
      systemUsedPercent: totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : 0,
      processRssMb: Math.round(procMem.rss / (1024 * 1024)),
      heapUsedMb: Math.round(procMem.heapUsed / (1024 * 1024)),
      heapTotalMb: Math.round(procMem.heapTotal / (1024 * 1024))
    },
    database: {
      connected: dbConnected,
      pingMs: dbPingMs,
      name: mongoose.connection?.name || 'school_management'
    },
    checkedAt: new Date().toISOString()
  };
};

const getVietnamDateBounds = () => {
  const now = new Date();
  const vnTime = new Date(now.getTime() + 7 * 3600 * 1000);
  const yyyy = vnTime.getUTCFullYear();
  const mm = String(vnTime.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(vnTime.getUTCDate()).padStart(2, '0');
  const todayKey = `${yyyy}-${mm}-${dd}`;

  const startOfToday = new Date(`${todayKey}T00:00:00.000+07:00`);
  const endOfToday = new Date(`${todayKey}T23:59:59.999+07:00`);
  const thirtyDaysAgo = new Date(startOfToday.getTime() - 30 * 24 * 3600 * 1000);
  const sevenDaysAgo = new Date(startOfToday.getTime() - 6 * 24 * 3600 * 1000);
  const dayOfWeek = vnTime.getUTCDay(); // 0: CN, 6: T7

  return { todayKey, startOfToday, endOfToday, thirtyDaysAgo, sevenDaysAgo, isWeekend: dayOfWeek === 0 || dayOfWeek === 6 };
};

/**
 * Tổng hợp dữ liệu gốc của Nền tảng SaaS Đa Trường (dùng chung cho bộ nhớ đệm ngắn hạn 5 giây,
 * cho phép phân trang / tìm kiếm hàng nghìn trường phản hồi tức thời mà không chạy lại 18 truy vấn gộp).
 *
 * @param {{ bypassCache?: boolean }} [opts]
 * @returns {Promise<object>}
 */
const buildPlatformDashboardBase = async ({ bypassCache = false } = {}) => {
  const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.JEST_WORKER_ID);
  if (!isTestEnv && !bypassCache && cachedDashboard && Date.now() - cachedDashboardAt < DASHBOARD_CACHE_TTL_MS) {
    return cachedDashboard;
  }

  const { todayKey, startOfToday, endOfToday, thirtyDaysAgo, sevenDaysAgo } = getVietnamDateBounds();

  const [
    settings,
    systemHealth,
    tenants,
    classStats,
    studentStats,
    staffStats,
    userActivityStats,
    roleDistRaw,
    schoolAdmins,
    todayStudentAtt,
    monthStudentAtt,
    todayStaffAtt,
    foodSampleStats,
    menuStats,
    deviceStats,
    webhookLogStats,
    schoolAuditStats,
    feedbackStats,
    superAdminCount
  ] = await Promise.all([
    getSystemSettings(),
    measureSystemHealth(),
    Tenant.find({}).sort({ createdAt: 1 }).lean(),
    Classroom.aggregate([
      { $match: { status: 'active', tenantId: { $ne: null } } },
      {
        $group: {
          _id: '$tenantId',
          classCount: { $sum: 1 },
          totalCapacity: { $sum: { $ifNull: ['$maxSize', { $ifNull: ['$capacity', 25] }] } },
          distinctCampuses: { $addToSet: { $ifNull: ['$campus', 'Cơ sở chính'] } }
        }
      }
    ]),
    Student.aggregate([
      { $match: { tenantId: { $ne: null } } },
      {
        $group: {
          _id: '$tenantId',
          enrolledCount: {
            $sum: { $cond: [{ $in: ['$status', ['enrolled', 'temporarily_absent']] }, 1, 0] }
          },
          strictlyEnrolledCount: {
            $sum: { $cond: [{ $eq: ['$status', 'enrolled'] }, 1, 0] }
          },
          withdrawnCount: {
            $sum: { $cond: [{ $eq: ['$status', 'withdrawn'] }, 1, 0] }
          }
        }
      }
    ]),
    Employee.aggregate([
      { $match: { tenantId: { $ne: null } } },
      {
        $group: {
          _id: '$tenantId',
          activeStaffCount: {
            $sum: { $cond: [{ $in: ['$status', ['active', 'on_leave']] }, 1, 0] }
          },
          resignedStaffCount: {
            $sum: { $cond: [{ $eq: ['$status', 'resigned'] }, 1, 0] }
          }
        }
      }
    ]),
    User.aggregate([
      { $match: { tenantId: { $ne: null } } },
      {
        $group: {
          _id: '$tenantId',
          totalAccounts: { $sum: 1 },
          activeAccounts: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } },
          // Đếm theo tài khoản ĐANG HOẠT ĐỘNG để tổng các vai trò khớp tuyệt đối với activeAccounts (L-02, B-04)
          adminAccounts: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'active'] }, { $eq: ['$role', 'admin'] }] }, 1, 0] } },
          principalAccounts: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'active'] }, { $eq: ['$role', 'principal'] }] }, 1, 0] } },
          teacherAccounts: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'active'] }, { $eq: ['$role', 'teacher'] }] }, 1, 0] } },
          chefAccounts: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'active'] }, { $eq: ['$role', 'chef'] }] }, 1, 0] } },
          accountantAccounts: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'active'] }, { $eq: ['$role', 'accountant'] }] }, 1, 0] } },
          hrAccounts: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'active'] }, { $eq: ['$role', 'hr'] }] }, 1, 0] } },
          guardAccounts: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'active'] }, { $eq: ['$role', 'guard'] }] }, 1, 0] } },
          parentAccounts: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'active'] }, { $eq: ['$role', 'parent'] }] }, 1, 0] } },
          internalActiveAccounts: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ['$status', 'active'] }, { $ne: ['$role', 'parent'] }] },
                1,
                0
              ]
            }
          },
          logins7dCount: {
            $sum: { $cond: [{ $gte: ['$lastLogin', sevenDaysAgo] }, 1, 0] }
          },
          lastActivityAt: { $max: '$lastLogin' }
        }
      }
    ]),
    User.aggregate([
      { $match: { tenantId: { $ne: null } } },
      {
        $group: {
          _id: { tenantId: '$tenantId', role: '$role' },
          total: { $sum: 1 },
          active: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } }
        }
      }
    ]),
    User.find({ role: 'admin', tenantId: { $ne: null } })
      .select('username status profile tenantId lastLogin')
      .sort({ createdAt: 1 })
      .lean(),
    StudentAttendance.aggregate([
      {
        $match: {
          tenantId: { $ne: null },
          $or: [
            { attendanceDateKey: todayKey },
            { attendDate: { $gte: startOfToday, $lte: endOfToday } }
          ]
        }
      },
      {
        $group: {
          _id: '$tenantId',
          totalRecorded: { $sum: 1 },
          presentCount: {
            $sum: { $cond: [{ $in: ['$status', ['present', 'late']] }, 1, 0] }
          },
          absentCount: {
            $sum: { $cond: [{ $in: ['$status', ['absent', 'absent_permission']] }, 1, 0] }
          }
        }
      }
    ]),
    StudentAttendance.aggregate([
      {
        $match: {
          tenantId: { $ne: null },
          attendDate: { $gte: thirtyDaysAgo, $lte: endOfToday }
        }
      },
      {
        $group: {
          _id: '$tenantId',
          totalRecords30d: { $sum: 1 },
          presentRecords30d: {
            $sum: { $cond: [{ $in: ['$status', ['present', 'late']] }, 1, 0] }
          }
        }
      }
    ]),
    AttendanceRecord.aggregate([
      {
        $match: {
          tenantId: { $ne: null },
          workDate: { $gte: startOfToday, $lte: endOfToday }
        }
      },
      {
        $group: {
          _id: '$tenantId',
          staffPresentToday: {
            $sum: { $cond: [{ $in: ['$status', ['present', 'late', 'half_day']] }, 1, 0] }
          }
        }
      }
    ]),
    FoodSample.aggregate([
      { $match: { tenantId: { $ne: null } } },
      {
        $group: {
          _id: '$tenantId',
          totalSamples: { $sum: 1 },
          alertSampleCount: {
            $sum: { $cond: [{ $in: ['$status', ['sent_to_lab', 'investigating']] }, 1, 0] }
          },
          todaySampleCount: {
            $sum: {
              $cond: [
                { $and: [{ $gte: ['$mealDate', startOfToday] }, { $lte: ['$mealDate', endOfToday] }] },
                1,
                0
              ]
            }
          }
        }
      }
    ]),
    Menu.aggregate([
      { $match: { tenantId: { $ne: null } } },
      { $group: { _id: '$tenantId', menuCount: { $sum: 1 } } }
    ]),
    TimekeepingDevice.aggregate([
      { $match: { tenantId: { $ne: null } } },
      {
        $group: {
          _id: '$tenantId',
          devicesCount: { $sum: 1 },
          onlineDevicesCount: { $sum: { $cond: [{ $eq: ['$status', 'ONLINE'] }, 1, 0] } }
        }
      }
    ]),
    TimekeepingWebhookLog.aggregate([
      { $match: { tenantId: { $ne: null } } },
      {
        $group: {
          _id: '$tenantId',
          totalEvents: { $sum: 1 },
          processedEvents: { $sum: { $cond: [{ $eq: ['$processingStatus', 'PROCESSED'] }, 1, 0] } },
          failedEvents: { $sum: { $cond: [{ $eq: ['$processingStatus', 'FAILED'] }, 1, 0] } },
          lastWebhookAt: { $max: '$createdAt' }
        }
      }
    ]),
    AuditLog.aggregate([
      { $match: { tenantId: { $ne: null }, occurredAt: { $gte: thirtyDaysAgo } } },
      { $group: { _id: '$tenantId', auditCount30d: { $sum: 1 } } }
    ]),
    ParentFeedback.aggregate([
      { $match: { tenantId: { $ne: null }, status: { $in: ['pending', 'in_progress'] } } },
      { $group: { _id: '$tenantId', openFeedbackCount: { $sum: 1 } } }
    ]),
    PlatformAdmin.countDocuments({ status: 'active' })
  ]);

  const classMap = new Map(classStats.map((x) => [String(x._id), x]));
  const studentMap = new Map(studentStats.map((x) => [String(x._id), x]));
  const staffMap = new Map(staffStats.map((x) => [String(x._id), x]));
  const userActMap = new Map(userActivityStats.map((x) => [String(x._id), x]));
  const todayAttMap = new Map(todayStudentAtt.map((x) => [String(x._id), x]));
  const monthAttMap = new Map(monthStudentAtt.map((x) => [String(x._id), x]));
  const todayStaffMap = new Map(todayStaffAtt.map((x) => [String(x._id), x]));
  const sampleMap = new Map(foodSampleStats.map((x) => [String(x._id), x]));
  const menuMap = new Map(menuStats.map((x) => [String(x._id), x.menuCount]));
  const deviceMap = new Map(deviceStats.map((x) => [String(x._id), x]));
  const webhookMap = new Map(webhookLogStats.map((x) => [String(x._id), x]));
  const schoolAuditMap = new Map(schoolAuditStats.map((x) => [String(x._id), x.auditCount30d]));
  const feedbackMap = new Map(feedbackStats.map((x) => [String(x._id), x.openFeedbackCount]));
  const saasPricingConfig = normalizeSaasPricingConfig(settings.saasPricing);

  const adminsByTenant = new Map();
  for (const adm of schoolAdmins) {
    const tid = String(adm.tenantId);
    if (!adminsByTenant.has(tid)) adminsByTenant.set(tid, []);
    adminsByTenant.get(tid).push({
      _id: adm._id,
      username: adm.username,
      fullName: adm.profile?.fullName || adm.username,
      email: adm.profile?.email || '',
      phone: adm.profile?.phone || '',
      status: adm.status,
      lastLogin: adm.lastLogin || null
    });
  }

  const alerts = [];
  const disambiguationMap = buildSchoolDisambiguationMap(tenants);

  const schools = tenants.map((t) => {
    const tid = String(t._id);
    const disambig = disambiguationMap.get(tid) || { hasDuplicateName: false, displayName: t.name };
    const cls = classMap.get(tid) || { classCount: 0, totalCapacity: 0, distinctCampuses: [] };
    const stu = studentMap.get(tid) || { enrolledCount: 0, strictlyEnrolledCount: 0, withdrawnCount: 0 };
    const stf = staffMap.get(tid) || { activeStaffCount: 0, resignedStaffCount: 0 };
    const uAct = userActMap.get(tid) || {
      totalAccounts: 0,
      activeAccounts: 0,
      parentAccounts: 0,
      internalActiveAccounts: 0,
      logins7dCount: 0,
      lastActivityAt: null
    };
    const attToday = todayAttMap.get(tid) || { totalRecorded: 0, presentCount: 0, absentCount: 0 };
    const att30d = monthAttMap.get(tid) || { totalRecords30d: 0, presentRecords30d: 0 };
    const staffToday = todayStaffMap.get(tid) || { staffPresentToday: 0 };
    const smp = sampleMap.get(tid) || { totalSamples: 0, alertSampleCount: 0, todaySampleCount: 0 };
    const menuCount = menuMap.get(tid) || 0;
    const devStat = deviceMap.get(tid) || { devicesCount: 0, onlineDevicesCount: 0 };
    const whStat = webhookMap.get(tid) || { totalEvents: 0, processedEvents: 0, lastWebhookAt: null };
    const auditCount30d = schoolAuditMap.get(tid) || 0;
    const openFeedbackCount = feedbackMap.get(tid) || 0;

    // Điểm mức độ khai thác phần mềm thực tế của trường trên nền tảng SaaS (thang 100%)
    let usageScorePercent = 0;
    if (cls.classCount > 0 && stu.enrolledCount > 0) usageScorePercent += 25;
    if (uAct.internalActiveAccounts >= 3) usageScorePercent += 25;
    else if (uAct.internalActiveAccounts >= 1) usageScorePercent += 15;
    if (att30d.totalRecords30d > 0) usageScorePercent += 25;
    if (uAct.logins7dCount > 0 || auditCount30d > 0) usageScorePercent += 10;
    if (menuCount > 0 || smp.totalSamples > 0 || whStat.totalEvents > 0 || devStat.devicesCount > 0) {
      usageScorePercent += 15;
    }
    usageScorePercent = Math.min(100, usageScorePercent);
    const usageTier = usageScorePercent >= 75 ? 'Sôi nổi' : (usageScorePercent >= 40 ? 'Đang triển khai' : 'Mới khởi tạo');

    const declaredCampuses = Array.isArray(t.campuses) && t.campuses.length > 0
      ? t.campuses.map((c) => c.name).filter(Boolean)
      : ['Cơ sở chính'];
    const mergedCampusNames = [...new Set([...declaredCampuses, ...(cls.distinctCampuses || []).filter(Boolean)])];
    const admins = adminsByTenant.get(tid) || [];

    const enabledModules = t.config?.moduleGateConfigured
      ? sanitizeEnabledModules(t.enabledModules)
      : [...ALL_ENABLED_MODULES];

    const quotas = {
      maxCampuses: t.quotas?.maxCampuses || settings.preschoolStandards.defaultMaxCampusesPerSchool || 10,
      maxStudents: t.quotas?.maxStudents || settings.preschoolStandards.defaultMaxStudentsPerSchool || 800,
      maxStaff: t.quotas?.maxStaff || 200
    };

    const saasBilling = calculateSchoolSaasBilling(t, stu.enrolledCount, enabledModules, saasPricingConfig);
    const licenseState = evaluateTenantLicenseState(t);

    const occupancyPercent = cls.totalCapacity > 0
      ? Math.min(100, Math.round((stu.enrolledCount / cls.totalCapacity) * 100))
      : 0;
    const attendanceTodayPercent = stu.strictlyEnrolledCount > 0 && attToday.totalRecorded > 0
      ? Math.round((attToday.presentCount / stu.strictlyEnrolledCount) * 100)
      : (attToday.totalRecorded > 0 ? Math.round((attToday.presentCount / attToday.totalRecorded) * 100) : 0);
    const attendance30dPercent = att30d.totalRecords30d > 0
      ? Math.round((att30d.presentRecords30d / att30d.totalRecords30d) * 100)
      : 0;

    // Cảnh báo cấp Nền tảng SaaS (Bản quyền hết hạn, Quota, Tài khoản Admin bàn giao, Lỗi tích hợp Webhook)
    if (t.status === 'active') {
      const activeAdmins = admins.filter((a) => a.status === 'active');
      if (activeAdmins.length === 0) {
        alerts.push({
          severity: 'warning',
          category: 'licensing',
          schoolId: t._id,
          schoolCode: t.code,
          schoolName: t.name,
          title: 'Trường chưa có tài khoản Admin hoạt động',
          detail: 'Đơn vị trường đang mở nhưng chưa có tài khoản Admin active để quản trị nội bộ.'
        });
      }
      if (licenseState.isExpired) {
        alerts.push({
          severity: 'critical',
          category: 'licensing',
          schoolId: t._id,
          schoolCode: t.code,
          schoolName: t.name,
          title: 'Hợp đồng bản quyền phần mềm đã quá hạn gia hạn',
          detail: `${licenseState.detailLabel} — doanh thu đã tách khỏi ARR hoạt động, cần liên hệ nhà trường gia hạn.`
        });
      } else if (licenseState.isExpiringSoon) {
        alerts.push({
          severity: 'warning',
          category: 'licensing',
          schoolId: t._id,
          schoolCode: t.code,
          schoolName: t.name,
          title: `Bản quyền phần mềm sắp đến hạn (${licenseState.daysLeft} ngày nữa)`,
          detail: 'Chủ động gửi thông báo nhắc gia hạn hợp đồng năm tiếp theo cho nhà trường.'
        });
      }
      if (stu.enrolledCount >= quotas.maxStudents) {
        alerts.push({
          severity: 'critical',
          category: 'quota',
          schoolId: t._id,
          schoolCode: t.code,
          schoolName: t.name,
          title: 'Đã đạt hạn mức, không thể thêm học sinh',
          detail: `Đang sử dụng ${stu.enrolledCount}/${quotas.maxStudents} học sinh (100% hạn mức gói — cần nâng hạn mức trước khi tiếp nhận thêm học sinh).`
        });
      } else if (stu.enrolledCount >= Math.round(quotas.maxStudents * 0.9)) {
        alerts.push({
          severity: 'warning',
          category: 'quota',
          schoolId: t._id,
          schoolCode: t.code,
          schoolName: t.name,
          title: 'Sắp chạm hạn mức Học sinh của gói cấp phép',
          detail: `Đang sử dụng ${stu.enrolledCount}/${quotas.maxStudents} học sinh (${Math.round((stu.enrolledCount / quotas.maxStudents) * 100)}% hạn mức gói).`
        });
      }
      if ((whStat.failedEvents || 0) > 0) {
        alerts.push({
          severity: 'critical',
          category: 'webhook_integration',
          schoolId: t._id,
          schoolCode: t.code,
          schoolName: t.name,
          title: 'Phát sinh gói tin máy chấm công lỗi kỹ thuật (Webhook FAILED)',
          detail: `Có ${whStat.failedEvents} gói tin đẩy từ thiết bị vào /api/attendance/webhook/${t.code} gặp lỗi xử lý.`
        });
      }
    }

    return {
      _id: t._id,
      code: t.code,
      name: t.name,
      displayName: disambig.displayName || t.name,
      hasDuplicateName: Boolean(disambig.hasDuplicateName),
      isDemoTenant: Boolean(t.isDemoTenant),
      organizationCode: t.organizationCode || '',
      contactEmail: t.contactEmail || '',
      contactPhone: t.contactPhone || t.campuses?.[0]?.phone || '',
      address: t.address || t.campuses?.[0]?.address || '',
      representativeName: t.representativeName || t.campuses?.[0]?.managerName || '',
      subscriptionPlan: t.subscriptionPlan || 'professional',
      licenseExpiresAt: t.licenseExpiresAt || null,
      status: t.status,
      contractStatus: licenseState.contractStatus,
      contractStatusLabel: licenseState.label,
      contractStatusDetail: licenseState.detailLabel,
      isExpired: licenseState.isExpired,
      isExpiringSoon: licenseState.isExpiringSoon,
      isInGracePeriod: licenseState.isInGracePeriod,
      isReadOnly: licenseState.isReadOnly,
      overdueDays: licenseState.overdueDays,
      daysLeft: licenseState.daysLeft,
      suspendedReason: t.suspendedReason || '',
      suspendedAt: t.suspendedAt || null,
      suspendedBy: t.suspendedBy || '',
      enabledModules,
      moduleGateConfigured: Boolean(t.config?.moduleGateConfigured),
      quotas,
      saasBilling,
      campuses: Array.isArray(t.campuses) && t.campuses.length > 0
        ? t.campuses
        : [{ code: 'CS-CHINH', name: 'Cơ sở chính', address: '', phone: '', managerName: '', openTime: '07:00', closeTime: '17:00', isActive: true }],
      campusNames: mergedCampusNames,
      campusCount: mergedCampusNames.length,
      // Số phân hiệu đang hoạt động (dùng để so với hạn mức) & số phân hiệu bị Quản trị Tổng khóa.
      activeCampusCount: Array.isArray(t.campuses) && t.campuses.length
        ? t.campuses.filter((c) => c && c.isActive !== false && !c.platformLocked).length
        : 1,
      lockedCampusCount: Array.isArray(t.campuses) ? t.campuses.filter((c) => c && c.platformLocked).length : 0,
      // NOTE: Chỉ trả cờ đã/chưa tạo khóa Webhook — KHÔNG bao giờ trả khóa bí mật cho SuperAdmin.
      hasWebhookSecret: Boolean(t.webhookSecret),
      classCount: cls.classCount,
      totalCapacity: cls.totalCapacity,
      occupancyPercent,
      studentCount: stu.enrolledCount,
      withdrawnStudentCount: stu.withdrawnCount,
      staffCount: stf.activeStaffCount,
      staffPresentToday: staffToday.staffPresentToday,
      accountStats: {
        totalAccounts: uAct.totalAccounts,
        activeAccounts: uAct.activeAccounts,
        internalActiveAccounts: uAct.internalActiveAccounts || 0,
        parentAccounts: uAct.parentAccounts,
        logins7dCount: uAct.logins7dCount || 0,
        lastActivityAt: uAct.lastActivityAt,
        roleCounts: {
          admin: uAct.adminAccounts || 0,
          principal: uAct.principalAccounts || 0,
          teacher: uAct.teacherAccounts || 0,
          chef: uAct.chefAccounts || 0,
          accountant: uAct.accountantAccounts || 0,
          hr: uAct.hrAccounts || 0,
          guard: uAct.guardAccounts || 0,
          parent: uAct.parentAccounts || 0
        }
      },
      attendance: {
        todayRecorded: attToday.totalRecorded,
        todayPresent: attToday.presentCount,
        todayAbsent: attToday.absentCount,
        todayPercent: attendanceTodayPercent,
        rolling30dPercent: attendance30dPercent,
        records30dCount: att30d.totalRecords30d || 0
      },
      safety: {
        foodSampleAlerts: smp.alertSampleCount,
        todayFoodSamples: smp.todaySampleCount,
        totalFoodSamples: smp.totalSamples || 0,
        openParentFeedback: openFeedbackCount
      },
      webhook: {
        endpointPath: `/api/attendance/webhook/${t.code}`,
        devicesCount: devStat.devicesCount,
        onlineDevicesCount: devStat.onlineDevicesCount,
        totalEvents: whStat.totalEvents,
        processedEvents: whStat.processedEvents,
        lastWebhookAt: whStat.lastWebhookAt || null
      },
      usage: {
        usageScorePercent,
        usageTier,
        menusCount: menuCount,
        foodSamplesCount: smp.totalSamples || 0,
        auditLogs30d: auditCount30d,
        logins7dCount: uAct.logins7dCount || 0,
        studentQuotaPercent: quotas.maxStudents > 0 ? Math.min(100, Math.round((stu.enrolledCount / quotas.maxStudents) * 100)) : 0,
        campusQuotaPercent: quotas.maxCampuses > 0 ? Math.min(100, Math.round((mergedCampusNames.length / quotas.maxCampuses) * 100)) : 0
      },
      primaryAdmin: admins[0] || null,
      adminAccounts: admins,
      createdAt: t.createdAt
    };
  });

  if (settings.emailConfig?.enabled && settings.emailConfig?.deliverability?.isPersonalFreemail) {
    alerts.push({
      severity: 'warning',
      category: 'email_deliverability',
      schoolId: null,
      schoolCode: 'EMAIL-DNS',
      schoolName: 'Máy chủ Email Hệ thống',
      title: `Email gửi hệ thống đang dùng hộp thư cá nhân (${settings.emailConfig.senderEmail})`,
      detail: `Khuyến nghị chuyển sang địa chỉ theo tên miền riêng (${settings.emailConfig.deliverability.recommendedSenderEmail}) kèm xác thực SPF, DKIM và DMARC tại mục Cấu hình Nền tảng.`
    });
  }

  if ((systemHealth.memory?.systemUsedPercent || 0) > 88 || systemHealth.status !== 'healthy') {
    alerts.unshift({
      severity: 'critical',
      category: 'infrastructure',
      schoolId: null,
      schoolCode: 'PLATFORM',
      schoolName: 'Hạ tầng Máy chủ SaaS',
      title: systemHealth.status !== 'healthy'
        ? 'Kết nối Cơ sở dữ liệu trung tâm đang suy giảm'
        : `Bộ nhớ RAM máy chủ đạt mức cao (${systemHealth.memory?.systemUsedPercent}%)`,
      detail: 'SuperAdmin cần kiểm tra tài nguyên hạ tầng máy chủ phân phối phần mềm.'
    });
  }

  // [P3-12] Tổng hợp thống kê đồng nhất theo tập trường đang xem (ẩn hoặc hiện trường Demo)
  // để Tổng ARR, số tài khoản và số học sinh luôn khớp 100% với tổng cộng từng trường.
  const demoSchoolsCountTotal = schools.filter((s) => s.isDemoTenant).length;
  const computeAggregateForSchoolSet = (schoolSet) => {
    const computedSummary = schoolSet.reduce(
      (acc, item) => {
        acc.totalSchools += 1;
        if (item.isDemoTenant) acc.demoSchools += 1;
        const isContractActive = item.status === 'active' && !item.isExpired && !item.isDemoTenant;
        if (item.status === 'suspended') acc.suspendedSchools += 1;
        else if (item.status === 'terminated') acc.terminatedSchools += 1;
        else if (item.isExpired) acc.expiredSchools += 1;
        else if (item.status === 'active') acc.activeSchools += 1;
        if (item.status === 'active' && !item.isExpired && item.isExpiringSoon) {
          acc.expiringSoonSchools += 1;
        }
        if (item.subscriptionPlan === 'trial' && !item.isDemoTenant) acc.trialSchools += 1;
        else if (isContractActive) acc.paidSchools += 1;
        acc.totalCampuses += item.campusCount;
        acc.totalClassrooms += item.classCount;
        acc.totalCapacity += item.totalCapacity;
        acc.totalStudentQuota += item.quotas?.maxStudents || 0;
        acc.totalStudents += item.studentCount;
        acc.totalBillableStudents += isContractActive ? (item.saasBilling?.billableStudents || 0) : 0;
        acc.totalStaff += item.staffCount;
        acc.totalStaffPresentToday += item.staffPresentToday;
        acc.totalAccounts += item.accountStats.totalAccounts || 0;
        acc.totalActiveAccounts += item.accountStats.activeAccounts || 0;
        acc.totalInternalAccounts += item.accountStats.internalActiveAccounts || 0;
        acc.totalParentAccounts += item.accountStats.parentAccounts || 0;
        acc.totalLogins7d += item.accountStats.logins7dCount || 0;
        acc.totalWebhookEvents += item.webhook?.totalEvents || 0;
        acc.totalDevices += item.webhook?.devicesCount || 0;
        acc.todayStudentRecorded += item.attendance.todayRecorded;
        acc.todayStudentPresent += item.attendance.todayPresent;
        acc.totalContractedArr += item.saasBilling?.contractedArr || 0;
        acc.totalOverdueArr += item.saasBilling?.overdueArr || 0;
        acc.totalPotentialTrialArr += item.saasBilling?.potentialTrialArr || 0;
        acc.totalDemoExcludedArr += item.saasBilling?.demoExcludedArr || 0;
        acc.totalCoreArr += isContractActive && !item.saasBilling?.isTrial ? (item.saasBilling?.coreAnnualAmount || 0) : 0;
        acc.totalAddonArr += isContractActive && !item.saasBilling?.isTrial ? (item.saasBilling?.addonAnnualAmount || 0) : 0;
        acc.totalPerStudentAddonArr += isContractActive && !item.saasBilling?.isTrial ? (item.saasBilling?.perStudentAddonAnnualAmount || 0) : 0;
        acc.totalFlatAddonArr += isContractActive && !item.saasBilling?.isTrial ? (item.saasBilling?.flatAddonAnnualAmount || 0) : 0;
        acc.totalDiscountAmount += isContractActive && !item.saasBilling?.isTrial ? (item.saasBilling?.discountAmount || 0) : 0;
        acc.totalOpenFeedback += item.safety.openParentFeedback;
        acc.totalFoodSampleAlerts += item.safety.foodSampleAlerts;
        return acc;
      },
      {
        totalSchools: 0,
        activeSchools: 0,
        demoSchools: 0,
        demoSchoolsTotalInDb: demoSchoolsCountTotal,
        expiredSchools: 0,
        expiringSoonSchools: 0,
        suspendedSchools: 0,
        terminatedSchools: 0,
        trialSchools: 0,
        paidSchools: 0,
        totalCampuses: 0,
        totalClassrooms: 0,
        totalCapacity: 0,
        totalStudentQuota: 0,
        totalStudents: 0,
        totalBillableStudents: 0,
        totalStaff: 0,
        totalStaffPresentToday: 0,
        totalAccounts: 0,
        totalActiveAccounts: 0,
        totalInternalAccounts: 0,
        totalParentAccounts: 0,
        totalLogins7d: 0,
        totalWebhookEvents: 0,
        totalDevices: 0,
        superAdminCount,
        todayStudentRecorded: 0,
        todayStudentPresent: 0,
        totalContractedArr: 0,
        totalOverdueArr: 0,
        totalPotentialTrialArr: 0,
        totalDemoExcludedArr: 0,
        totalCoreArr: 0,
        totalAddonArr: 0,
        totalPerStudentAddonArr: 0,
        totalFlatAddonArr: 0,
        totalDiscountAmount: 0,
        totalOpenFeedback: 0,
        totalFoodSampleAlerts: 0
      }
    );
    computedSummary.estimatedMrr = Math.round(computedSummary.totalContractedArr / 12);
    computedSummary.avgArrPerPaidSchool = computedSummary.paidSchools > 0
      ? Math.round(computedSummary.totalContractedArr / computedSummary.paidSchools)
      : 0;
    computedSummary.overallStudentQuotaPercent = computedSummary.totalStudentQuota > 0
      ? Math.min(100, Math.round((computedSummary.totalStudents / computedSummary.totalStudentQuota) * 100))
      : 0;
    computedSummary.overallOccupancyPercent = computedSummary.totalCapacity > 0
      ? Math.min(100, Math.round((computedSummary.totalStudents / computedSummary.totalCapacity) * 100))
      : 0;
    computedSummary.overallAttendanceTodayPercent = computedSummary.todayStudentRecorded > 0
      ? Math.round((computedSummary.todayStudentPresent / computedSummary.todayStudentRecorded) * 100)
      : 0;
    return computedSummary;
  };

  const nonDemoSchools = schools.filter((s) => !s.isDemoTenant);
  const summary = computeAggregateForSchoolSet(nonDemoSchools);
  const severityRank = { critical: 0, warning: 1, info: 2 };
  alerts.sort((a, b) => (severityRank[a.severity] ?? 3) - (severityRank[b.severity] ?? 3));
  const totalAlertCount = alerts.length;
  const cappedAlerts = alerts.slice(0, 50);
  summary.alertCount = totalAlertCount;
  const summaryWithDemo = computeAggregateForSchoolSet(schools);
  summaryWithDemo.alertCount = totalAlertCount;

  // Thống kê tỷ lệ mua kèm & doanh thu từng gói Add-on trên toàn nền tảng SaaS (chỉ cộng ARR từ hợp đồng còn hạn & không phải trường Demo)
  const activeSchoolsList = nonDemoSchools.filter((s) => s.status === 'active' && !s.isExpired);
  const addonAdoption = saasPricingConfig.addonCatalog.map((addon) => {
    let activatedSchoolsCount = 0;
    let paidActivatedCount = 0;
    let estimatedArr = 0;

    for (const s of activeSchoolsList) {
      if (Array.isArray(s.enabledModules) && s.enabledModules.includes(addon.moduleKey)) {
        activatedSchoolsCount += 1;
        if (!s.saasBilling?.isTrial) {
          paidActivatedCount += 1;
          const found = s.saasBilling?.activeAddons?.find((a) => a.moduleKey === addon.moduleKey);
          estimatedArr += found?.annualAmount || 0;
        }
      }
    }

    return {
      moduleKey: addon.moduleKey,
      label: addon.label,
      group: addon.group,
      desc: addon.desc,
      pricingMode: addon.pricingMode,
      price: addon.price,
      activatedSchoolsCount,
      paidActivatedCount,
      totalActiveSchools: activeSchoolsList.length,
      adoptionPercent: activeSchoolsList.length > 0
        ? Math.round((activatedSchoolsCount / activeSchoolsList.length) * 100)
        : 0,
      estimatedArr
    };
  });

  // Phân bố tài khoản theo vai trò trên toàn nền tảng SaaS
  const ROLE_CATALOG = [
    { role: 'admin', label: 'Quản trị viên Nhà trường (School Admin)' },
    { role: 'principal', label: 'Ban Giám hiệu (Hiệu trưởng & Phó HT)' },
    { role: 'teacher', label: 'Giáo viên & Bảo mẫu lớp' },
    { role: 'accountant', label: 'Kế toán học phí' },
    { role: 'hr', label: 'Nhân sự & Tiền lương' },
    { role: 'chef', label: 'Đầu bếp & Dinh dưỡng' },
    { role: 'guard', label: 'Nhân viên & Bảo vệ cổng' },
    { role: 'parent', label: 'Phụ huynh học sinh' }
  ];
  const buildRoleDistributionForSchoolSet = (schoolSet) => {
    const allowedTenantIds = new Set(schoolSet.map((s) => String(s._id)));
    const roleAggMap = new Map();
    for (const r of roleDistRaw) {
      const tid = r?._id?.tenantId ? String(r._id.tenantId) : '';
      if (tid && !allowedTenantIds.has(tid)) continue;
      const roleKey = String(r?._id?.role ?? r?._id ?? '');
      const prev = roleAggMap.get(roleKey) || { total: 0, active: 0 };
      prev.total += r.total || 0;
      prev.active += r.active || 0;
      roleAggMap.set(roleKey, prev);
    }
    return ROLE_CATALOG.map((rc) => {
      const found = roleAggMap.get(rc.role) || { total: 0, active: 0 };
      return {
        role: rc.role,
        label: rc.label,
        total: found.total,
        active: found.active
      };
    });
  };
  const roleDistribution = buildRoleDistributionForSchoolSet(nonDemoSchools);
  const roleDistributionWithDemo = buildRoleDistributionForSchoolSet(schools);

  // Top 10 trường tiêu biểu theo giá trị hợp đồng ARR & quy mô học sinh (hiển thị gọn đẹp trên biểu đồ dù có hàng nghìn trường)
  const topSchools = [...nonDemoSchools]
    .sort(
      (a, b) =>
        (b.saasBilling?.netAnnualAmount || 0) - (a.saasBilling?.netAnnualAmount || 0) ||
        (b.studentCount || 0) - (a.studentCount || 0) ||
        (b.accountStats?.totalAccounts || 0) - (a.accountStats?.totalAccounts || 0)
    )
    .slice(0, 10);

  const recentSchools = [...nonDemoSchools]
    .filter((s) => s.status === 'active')
    .sort((a, b) => {
      const aTime = a.accountStats?.lastActivityAt ? new Date(a.accountStats.lastActivityAt).getTime() : 0;
      const bTime = b.accountStats?.lastActivityAt ? new Date(b.accountStats.lastActivityAt).getTime() : 0;
      return bTime - aTime || new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    })
    .slice(0, 6);

  const dashboardPayload = {
    summary,
    economicTrend: (() => {
      const nowVn = new Date(Date.now() + 7 * 3600 * 1000);
      const curYear = nowVn.getUTCFullYear();
      const curMonth = nowVn.getUTCMonth() + 1;
      const points = [];
      for (let offset = 5; offset >= 0; offset -= 1) {
        const d = new Date(Date.UTC(curYear, curMonth - 1 - offset, 1));
        const y = d.getUTCFullYear();
        const m = d.getUTCMonth() + 1;
        const periodKey = `${y}-${String(m).padStart(2, '0')}`;
        const label = `${String(m).padStart(2, '0')}/${y}`;
        const endOfMonthUtc = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999) - 7 * 3600 * 1000);
        const onboardedUpToMonth = nonDemoSchools.filter((s) => {
          if (!s.createdAt) return true;
          return new Date(s.createdAt) <= endOfMonthUtc;
        });
        const activeUpToMonth = onboardedUpToMonth.filter((s) => s.status === 'active');
        const contractedArr = activeUpToMonth.reduce((sum, s) => sum + (s.saasBilling?.contractedArr || 0), 0);
        points.push({
          period: periodKey,
          label,
          schoolCount: onboardedUpToMonth.length,
          activeSchoolCount: activeUpToMonth.length,
          studentCount: activeUpToMonth.reduce((sum, s) => sum + (s.studentCount || 0), 0),
          accountCount: activeUpToMonth.reduce((sum, s) => sum + (s.accountStats?.activeAccounts || 0), 0),
          contractedArr,
          estimatedMrr: Math.round(contractedArr / 12)
        });
      }
      return points;
    })(),
    addonAdoption,
    saasPricing: saasPricingConfig,
    roleDistribution,
    systemHealth: {
      ...systemHealth,
      antiBotShieldEnabled: settings.securityPolicy.antiBotShieldEnabled,
      maintenanceModeEnabled: settings.maintenanceMode.enabled
    },
    alerts: cappedAlerts,
    totalAlerts: totalAlertCount,
    topSchools,
    recentSchools,
    moduleCatalog: ALL_MODULE_DEFINITIONS,
    settings,
    summaryWithDemo,
    roleDistributionWithDemo,
    allSchools: schools
  };

  if (!isTestEnv) {
    cachedDashboard = dashboardPayload;
    cachedDashboardAt = Date.now();
  }

  return dashboardPayload;
};

/**
 * Truy xuất Dashboard Điều hành & Danh sách Trường học có hỗ trợ tìm kiếm, lọc và phân trang Server-side
 * (đảm bảo vận hành mượt mà khi nền tảng mở rộng lên hàng nghìn trường học độc lập).
 *
 * @param {{
 *   bypassCache?: boolean,
 *   page?: number | string,
 *   limit?: number | string,
 *   search?: string,
 *   status?: string,
 *   plan?: string,
 *   sortBy?: string
 * }} [options]
 * @returns {Promise<object>}
 */
const getPlatformDashboardAndSchools = async (options = {}) => {
  const base = await buildPlatformDashboardBase({ bypassCache: Boolean(options.bypassCache) });
  const includeDemo = options.includeDemo === true || options.includeDemo === 'true' || options.includeDemo === '1';
  const rawList = includeDemo
    ? (base.allSchools || [])
    : (base.allSchools || []).filter((s) => !s.isDemoTenant);

  const q = stripVietnameseDiacritics(String(options.search || '').trim().replace(/^@+/, ''));
  const statusFilter = String(options.status || 'all').trim();
  const planFilter = String(options.plan || 'all').trim();
  const sortBy = String(options.sortBy || '').trim();

  let filtered = rawList;
  if (statusFilter && statusFilter !== 'all') {
    if (statusFilter === 'suspended') {
      filtered = filtered.filter((s) => s.status === 'suspended');
    } else if (statusFilter === 'terminated') {
      filtered = filtered.filter((s) => s.status === 'terminated');
    } else if (statusFilter === 'expired') {
      filtered = filtered.filter((s) => s.status !== 'suspended' && s.status !== 'terminated' && Boolean(s.isExpired));
    } else if (statusFilter === 'expiring_soon') {
      filtered = filtered.filter((s) => s.status === 'active' && !s.isExpired && Boolean(s.isExpiringSoon));
    } else if (statusFilter === 'active') {
      filtered = filtered.filter((s) => s.status === 'active' && !s.isExpired);
    } else {
      filtered = filtered.filter((s) => s.status === statusFilter);
    }
  }
  if (planFilter && planFilter !== 'all') {
    filtered = filtered.filter((s) => (s.subscriptionPlan || 'professional') === planFilter);
  }
  if (q) {
    filtered = filtered.filter((s) =>
      [
        s.code,
        s.name,
        s.address,
        s.contactPhone,
        s.contactEmail,
        s.representativeName,
        s.primaryAdmin?.username,
        s.primaryAdmin?.fullName
      ].some((field) => stripVietnameseDiacritics(field).includes(q))
    );
  }

  if (sortBy === 'arr_desc') {
    filtered = [...filtered].sort((a, b) => (b.saasBilling?.netAnnualAmount || 0) - (a.saasBilling?.netAnnualAmount || 0));
  } else if (sortBy === 'students_desc') {
    filtered = [...filtered].sort((a, b) => (b.studentCount || 0) - (a.studentCount || 0));
  } else if (sortBy === 'accounts_desc') {
    filtered = [...filtered].sort((a, b) => (b.accountStats?.totalAccounts || 0) - (a.accountStats?.totalAccounts || 0));
  } else if (sortBy === 'newest') {
    filtered = [...filtered].sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }

  const hasExplicitPaging = options.page !== undefined || options.limit !== undefined;
  const page = Math.max(1, parseInt(options.page, 10) || 1);
  // Mặc định giới hạn an toàn 100 trường/trang nếu client chưa truyền limit (tránh trả về hàng nghìn trường gây nghẽn băng thông)
  const limit = Math.max(5, Math.min(200, parseInt(options.limit, 10) || (hasExplicitPaging ? 20 : 100)));
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const pagedSchools = filtered.slice((safePage - 1) * limit, safePage * limit);

  const { allSchools: _unusedAll, summaryWithDemo, roleDistributionWithDemo, ...restPayload } = base;
  return {
    ...restPayload,
    summary: includeDemo ? summaryWithDemo : restPayload.summary,
    roleDistribution: includeDemo ? roleDistributionWithDemo : restPayload.roleDistribution,
    schools: pagedSchools,
    pagination: {
      page: safePage,
      limit,
      total,
      totalPages
    }
  };
};

/**
 * Tra cứu nhanh danh sách gọn nhẹ các trường học theo từ khóa (`code`, `name`, `address`)
 * phục vụ các ô chọn trường / gửi thông báo / lọc nhật ký khi hệ thống có hàng nghìn trường.
 *
 * @param {{ q?: string, status?: string, limit?: number | string }} [query]
 * @returns {Promise<Array<object>>}
 */
const searchPlatformSchoolsLookup = async (query = {}) => {
  const limit = Math.max(5, Math.min(100, parseInt(query.limit, 10) || 30));
  const filter = {};
  if (query.status && query.status !== 'all' && ['onboarding', 'active', 'suspended', 'terminated'].includes(String(query.status))) {
    filter.status = String(query.status);
  }
  if (query.q && String(query.q).trim()) {
    const vnPattern = buildVietnameseSearchRegex(query.q);
    if (vnPattern) {
      filter.$or = [
        { code: { $regex: vnPattern, $options: 'i' } },
        { name: { $regex: vnPattern, $options: 'i' } },
        { address: { $regex: vnPattern, $options: 'i' } }
      ];
    }
  }
  const rows = await Tenant.find(filter)
    .select('_id code name status subscriptionPlan address contactPhone isDemoTenant campuses')
    .sort({ status: 1, createdAt: -1 })
    .limit(limit)
    .lean();
  const disambigMap = buildSchoolDisambiguationMap(rows);
  return rows.map((t) => {
    const disambig = disambigMap.get(String(t._id)) || { hasDuplicateName: false, displayName: t.name };
    return {
      ...t,
      displayName: disambig.displayName || t.name,
      hasDuplicateName: Boolean(disambig.hasDuplicateName),
      isDemoTenant: Boolean(t.isDemoTenant)
    };
  });
};

/**
 * Truy xuất Báo cáo Chi tiết 360° của một trường cụ thể phục vụ SuperAdmin kiểm tra từ xa.
 *
 * @param {string} tenantId
 * @returns {Promise<object>}
 */
const getSchoolDetailedReport = async (tenantId) => {
  if (!mongoose.Types.ObjectId.isValid(tenantId)) {
    throw Object.assign(new Error('ID trường học không hợp lệ'), { statusCode: 400 });
  }

  const tenant = await Tenant.findById(tenantId).lean();
  if (!tenant) {
    throw Object.assign(new Error('Không tìm thấy trường học cần xem báo cáo'), { statusCode: 404 });
  }

  const tid = tenant._id;
  const { todayKey, startOfToday, endOfToday, sevenDaysAgo } = getVietnamDateBounds();
  const settings = await getSystemSettings();

  const [
    classrooms,
    activeClassStudents,
    studentsStatusBreakdown,
    staffRoleBreakdown,
    userRoleBreakdown,
    adminUsers,
    attendanceLast7Days,
    recentFoodSamples,
    recentMenus,
    openFeedbacks,
    recentPlatformLogs
  ] = await Promise.all([
    Classroom.find({ tenantId: tid, status: 'active' })
      .select('name ageGroup schoolYear maxSize capacity campus homeroomTeacherId teachers')
      .populate('homeroomTeacherId', 'username profile.fullName')
      .sort({ campus: 1, name: 1 })
      .lean(),
    Student.find({ tenantId: tid, status: { $in: ['enrolled', 'temporarily_absent'] } })
      .select('classroomId allergies')
      .lean(),
    Student.aggregate([
      { $match: { tenantId: tid } },
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]),
    Employee.aggregate([
      { $match: { tenantId: tid } },
      {
        $group: {
          _id: { position: '$position', status: '$status' },
          count: { $sum: 1 }
        }
      }
    ]),
    User.aggregate([
      { $match: { tenantId: tid } },
      {
        $group: {
          _id: '$role',
          total: { $sum: 1 },
          active: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } },
          lastLogin: { $max: '$lastLogin' }
        }
      }
    ]),
    User.find({ tenantId: tid, role: { $in: ['admin', 'principal'] } })
      .select('username role status profile lastLogin createdAt')
      .sort({ role: 1, createdAt: 1 })
      .lean(),
    StudentAttendance.aggregate([
      {
        $match: {
          tenantId: tid,
          attendDate: { $gte: sevenDaysAgo, $lte: endOfToday }
        }
      },
      {
        $group: {
          _id: {
            $ifNull: [
              '$attendanceDateKey',
              { $dateToString: { format: '%Y-%m-%d', date: '$attendDate', timezone: '+07:00' } }
            ]
          },
          present: { $sum: { $cond: [{ $eq: ['$status', 'present'] }, 1, 0] } },
          late: { $sum: { $cond: [{ $eq: ['$status', 'late'] }, 1, 0] } },
          absentPermission: { $sum: { $cond: [{ $eq: ['$status', 'absent_permission'] }, 1, 0] } },
          absentUnexcused: { $sum: { $cond: [{ $eq: ['$status', 'absent'] }, 1, 0] } },
          total: { $sum: 1 }
        }
      },
      { $sort: { _id: -1 } },
      { $limit: 7 }
    ]),
    FoodSample.find({ tenantId: tid })
      .select('sampleCode mealDate mealType dishName status storageTemperature storedByName')
      .sort({ mealDate: -1, createdAt: -1 })
      .limit(8)
      .lean(),
    Menu.find({ tenantId: tid })
      .select('className schoolYear weekNumber startDate endDate status')
      .sort({ startDate: -1 })
      .limit(5)
      .lean(),
    ParentFeedback.find({ tenantId: tid })
      .select('studentName className parentName category subject status createdAt')
      .sort({ createdAt: -1 })
      .limit(8)
      .lean(),
    PlatformAuditLog.find({ targetId: String(tid) })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean()
  ]);

  const classStudentMap = new Map();
  for (const st of activeClassStudents) {
    const key = String(st.classroomId || '');
    const prev = classStudentMap.get(key) || { _id: st.classroomId, studentCount: 0, allergyCount: 0 };
    prev.studentCount += 1;
    if (hasRealAllergy(st)) prev.allergyCount += 1;
    classStudentMap.set(key, prev);
  }
  const classroomReport = classrooms.map((cls) => {
    const stat = classStudentMap.get(String(cls._id)) || { studentCount: 0, allergyCount: 0 };
    const cap = cls.maxSize || cls.capacity || 25;
    const embeddedHomeroomName = (cls.teachers || []).find((t) => t?.role === 'homeroom')?.teacherName;
    return {
      _id: cls._id,
      name: cls.name,
      ageGroup: cls.ageGroup || '—',
      schoolYear: cls.schoolYear || settings.preschoolStandards.defaultSchoolYear,
      campus: cls.campus || 'Cơ sở chính',
      homeroomTeacher: cls.homeroomTeacherId?.profile?.fullName || cls.homeroomTeacherId?.username || embeddedHomeroomName || 'Chưa phân công',
      studentCount: stat.studentCount,
      allergyCount: stat.allergyCount,
      capacity: cap,
      occupancyPercent: cap > 0 ? Math.min(100, Math.round((stat.studentCount / cap) * 100)) : 0
    };
  });

  // Tổng hợp theo từng Phân hiệu của trường
  const declaredCampuses = Array.isArray(tenant.campuses) && tenant.campuses.length > 0
    ? [...tenant.campuses]
    : [{ code: 'CS-CHINH', name: 'Cơ sở chính', address: '', phone: '', managerName: '', openTime: '07:00', closeTime: '17:00', isActive: true }];

  const campusStatsMap = new Map();
  for (const cls of classroomReport) {
    const key = String(cls.campus || 'Cơ sở chính').trim().toLowerCase();
    const prev = campusStatsMap.get(key) || { name: cls.campus || 'Cơ sở chính', classCount: 0, studentCount: 0, capacity: 0 };
    prev.classCount += 1;
    prev.studentCount += cls.studentCount;
    prev.capacity += cls.capacity;
    campusStatsMap.set(key, prev);
  }

  for (const [key, stat] of campusStatsMap.entries()) {
    if (!declaredCampuses.some((c) => String(c.name || '').trim().toLowerCase() === key)) {
      declaredCampuses.push({
        code: 'PH-AUTO',
        name: stat.name,
        address: '',
        phone: '',
        managerName: '',
        openTime: '07:00',
        closeTime: '17:00',
        isActive: true
      });
    }
  }

  const campusReport = declaredCampuses.map((c) => {
    const key = String(c.name || '').trim().toLowerCase();
    const stat = campusStatsMap.get(key) || { classCount: 0, studentCount: 0, capacity: 0 };
    return {
      code: c.code || 'CS',
      name: c.name,
      address: c.address || '',
      phone: c.phone || '',
      managerName: c.managerName || '',
      openTime: c.openTime || '07:00',
      closeTime: c.closeTime || '17:00',
      maxClassrooms: c.maxClassrooms || 20,
      isActive: c.isActive !== false,
      classCount: stat.classCount,
      studentCount: stat.studentCount,
      capacity: stat.capacity,
      occupancyPercent: stat.capacity > 0 ? Math.min(100, Math.round((stat.studentCount / stat.capacity) * 100)) : 0
    };
  });

  const studentSummary = { enrolled: 0, temporarily_absent: 0, withdrawn: 0, graduated: 0 };
  for (const s of studentsStatusBreakdown) {
    if (s._id && studentSummary[s._id] !== undefined) {
      studentSummary[s._id] = s.count;
    }
  }

  const enabledModules = tenant.config?.moduleGateConfigured
    ? sanitizeEnabledModules(tenant.enabledModules)
    : [...ALL_ENABLED_MODULES];
  const saasPricingConfig = normalizeSaasPricingConfig(settings.saasPricing);
  const actualActiveStudents = (studentSummary.enrolled || 0) + (studentSummary.temporarily_absent || 0);
  const saasBilling = calculateSchoolSaasBilling(tenant, actualActiveStudents, enabledModules, saasPricingConfig);
  const licenseState = evaluateTenantLicenseState(tenant);
  const availableAddonsToUpsell = saasPricingConfig.addonCatalog.filter(
    (addon) => !enabledModules.includes(addon.moduleKey)
  );

  const todayAttRow = attendanceLast7Days.find((d) => d._id === todayKey) || {
    _id: todayKey,
    present: 0,
    late: 0,
    absentPermission: 0,
    absentUnexcused: 0,
    total: 0
  };

  return {
    school: {
      _id: tenant._id,
      code: tenant.code,
      name: tenant.name,
      organizationCode: tenant.organizationCode || '',
      contactEmail: tenant.contactEmail || '',
      contactPhone: tenant.contactPhone || tenant.campuses?.[0]?.phone || '',
      address: tenant.address || tenant.campuses?.[0]?.address || '',
      representativeName: tenant.representativeName || tenant.campuses?.[0]?.managerName || '',
      subscriptionPlan: tenant.subscriptionPlan || 'professional',
      licenseExpiresAt: tenant.licenseExpiresAt || null,
      status: tenant.status,
      contractStatus: licenseState.contractStatus,
      contractStatusLabel: licenseState.label,
      contractStatusDetail: licenseState.detailLabel,
      isExpired: licenseState.isExpired,
      isExpiringSoon: licenseState.isExpiringSoon,
      isInGracePeriod: licenseState.isInGracePeriod,
      isReadOnly: licenseState.isReadOnly,
      overdueDays: licenseState.overdueDays,
      daysLeft: licenseState.daysLeft,
      suspendedReason: tenant.suspendedReason || '',
      suspendedAt: tenant.suspendedAt || null,
      suspendedBy: tenant.suspendedBy || '',
      enabledModules,
      quotas: {
        maxCampuses: tenant.quotas?.maxCampuses || settings.preschoolStandards.defaultMaxCampusesPerSchool || 10,
        maxStudents: tenant.quotas?.maxStudents || settings.preschoolStandards.defaultMaxStudentsPerSchool || 800,
        maxStaff: tenant.quotas?.maxStaff || 200
      },
      saasBilling,
      availableAddonsToUpsell,
      createdAt: tenant.createdAt,
      updatedAt: tenant.updatedAt
    },
    leadershipAccounts: adminUsers.map((u) => ({
      _id: u._id,
      username: u.username,
      role: u.role,
      position: u.employeeInfo?.position || (u.role === 'principal' ? 'principal' : ''),
      campusScope: u.campusScope || '',
      status: u.status,
      fullName: u.profile?.fullName || u.username,
      phone: u.profile?.phone || '',
      email: u.profile?.email || '',
      lastLogin: u.lastLogin || null
    })),
    campuses: campusReport,
    classrooms: classroomReport,
    students: studentSummary,
    accountsByRole: userRoleBreakdown,
    staffBreakdown: staffRoleBreakdown,
    attendance: {
      today: todayAttRow,
      last7Days: attendanceLast7Days
    },
    saasContract: {
      billing: saasBilling,
      availableAddonsToUpsell,
      pricingPolicy: saasPricingConfig
    },
    finance: {
      summary: {
        contractedArr: saasBilling.contractedArr,
        estimatedMrr: saasBilling.estimatedMrr,
        coreAnnualAmount: saasBilling.coreAnnualAmount,
        addonAnnualAmount: saasBilling.addonAnnualAmount,
        billableStudents: saasBilling.billableStudents
      }
    },
    kitchenAndFeedback: {
      recentMenus,
      recentFoodSamples,
      openFeedbacks
    },
    recentAuditLogs: recentPlatformLogs
  };
};

/**
 * Xây dựng điều kiện lọc khoảng ngày (`fromDate` -> `toDate`, định dạng `YYYY-MM-DD`) theo múi giờ Việt Nam (`+07:00`).
 *
 * @param {string | undefined} rawFromDate
 * @param {string | undefined} rawToDate
 * @returns {{ $gte?: Date, $lte?: Date } | null}
 */
const buildVietnamAuditDateRange = (rawFromDate, rawToDate) => {
  const ymdRegex = /^\d{4}-\d{2}-\d{2}$/;
  const fromStr = typeof rawFromDate === 'string' && ymdRegex.test(rawFromDate.trim()) ? rawFromDate.trim() : '';
  const toStr = typeof rawToDate === 'string' && ymdRegex.test(rawToDate.trim()) ? rawToDate.trim() : '';
  if (!fromStr && !toStr) return null;

  const [effFrom, effTo] = fromStr && toStr && fromStr > toStr ? [toStr, fromStr] : [fromStr, toStr];
  const range = {};
  if (effFrom) {
    const start = new Date(`${effFrom}T00:00:00.000+07:00`);
    if (!Number.isNaN(start.getTime())) range.$gte = start;
  }
  if (effTo) {
    const end = new Date(`${effTo}T23:59:59.999+07:00`);
    if (!Number.isNaN(end.getTime())) range.$lte = end;
  }
  return Object.keys(range).length > 0 ? range : null;
};

/**
 * Truy vấn nhật ký thao tác cấp Hệ thống (`PlatformAuditLog`) có phân trang & bộ lọc.
 *
 * @param {{ page?: number, limit?: number, action?: string, search?: string, fromDate?: string, toDate?: string }} query
 * @returns {Promise<object>}
 */
const listPlatformAuditLogs = async (query = {}) => {
  const page = Math.max(1, Math.min(500, parseInt(query.page, 10) || 1));
  const limit = Math.max(5, Math.min(100, parseInt(query.limit, 10) || 25));
  const filter = {};

  if (query.action && String(query.action).trim()) {
    filter.action = String(query.action).trim();
  }
  const dateRange = buildVietnamAuditDateRange(query.fromDate, query.toDate);
  if (dateRange) {
    filter.createdAt = dateRange;
  }
  if (query.search && String(query.search).trim()) {
    const vnPattern = buildVietnameseSearchRegex(query.search);
    if (vnPattern) {
      filter.$or = [
        { actorUsername: { $regex: vnPattern, $options: 'i' } },
        { actorFullName: { $regex: vnPattern, $options: 'i' } },
        { ipAddress: { $regex: vnPattern, $options: 'i' } },
        { action: { $regex: vnPattern, $options: 'i' } },
        { targetId: { $regex: vnPattern, $options: 'i' } },
        { 'details.code': { $regex: vnPattern, $options: 'i' } },
        { 'details.name': { $regex: vnPattern, $options: 'i' } },
        { 'details.reason': { $regex: vnPattern, $options: 'i' } }
      ];
    }
  }

  const [items, total] = await Promise.all([
    PlatformAuditLog.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    PlatformAuditLog.countDocuments(filter)
  ]);

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit))
    }
  };
};

/**
 * Truy xuất Nhật ký Hoạt động của Từng Trường cụ thể (`school_audit`, `webhook`, `attendance_audit`)
 * hoặc toàn bộ các trường dành cho SuperAdmin kiểm tra, hỗ trợ kỹ thuật & đối soát.
 *
 * @param {{ schoolId?: string, logType?: string, search?: string, action?: string, page?: number, limit?: number }} query
 * @returns {Promise<object>}
 */
const listSchoolOperationalLogs = async (query = {}) => {
  const logType = String(query.logType || 'school_audit').trim();
  if (logType === 'platform') {
    return listPlatformAuditLogs(query);
  }

  const page = Math.max(1, Math.min(500, parseInt(query.page, 10) || 1));
  const limit = Math.max(5, Math.min(100, parseInt(query.limit, 10) || 25));
  const skip = (page - 1) * limit;

  // Tránh truy vấn toàn bộ hàng nghìn Tenant ở mỗi lần chuyển trang nhật ký:
  // Chỉ truy vấn thông tin trường theo đúng các `tenantId` xuất hiện trong trang kết quả hiện tại (<= 25 trường).
  const loadTenantMapForItems = async (rows = []) => {
    const uniqueIds = [
      ...new Set(
        rows
          .map((r) => (r?.tenantId ? String(r.tenantId) : ''))
          .filter((id) => mongoose.Types.ObjectId.isValid(id))
      )
    ];
    if (!uniqueIds.length) return new Map();
    const docs = await Tenant.find({ _id: { $in: uniqueIds } }).select('code name').lean();
    return new Map(docs.map((t) => [String(t._id), { code: t.code, name: t.name }]));
  };

  let tenantFilter = { $ne: null };
  if (query.schoolId && String(query.schoolId).trim() && String(query.schoolId).trim() !== 'all') {
    const rawSchoolId = String(query.schoolId).trim();
    if (!mongoose.Types.ObjectId.isValid(rawSchoolId)) {
      throw Object.assign(new Error('Mã định danh trường học không hợp lệ'), { statusCode: 400 });
    }
    tenantFilter = new mongoose.Types.ObjectId(rawSchoolId);
  }

  const escapedSearch = query.search && String(query.search).trim()
    ? buildVietnameseSearchRegex(query.search)
    : '';
  const matchedSearchTenantIds =
    escapedSearch && typeof tenantFilter === 'object' && !(tenantFilter instanceof mongoose.Types.ObjectId)
      ? (
        await Tenant.find({
          $or: [
            { code: { $regex: escapedSearch, $options: 'i' } },
            { name: { $regex: escapedSearch, $options: 'i' } }
          ]
        })
          .select('_id')
          .limit(100)
          .lean()
      ).map((t) => t._id)
      : [];

  const dateRange = buildVietnamAuditDateRange(query.fromDate, query.toDate);

  // Nhánh 1: Nhật ký gói tin Webhook máy chấm công & điểm danh học sinh của trường (`TimekeepingWebhookLog`)
  if (logType === 'webhook') {
    const filter = { tenantId: tenantFilter };
    if (query.action && String(query.action).trim()) {
      filter.processingStatus = String(query.action).trim();
    }
    if (dateRange) {
      filter.createdAt = dateRange;
    }
    if (escapedSearch) {
      filter.$or = [
        { schoolCode: { $regex: escapedSearch, $options: 'i' } },
        { deviceCode: { $regex: escapedSearch, $options: 'i' } },
        { processingNote: { $regex: escapedSearch, $options: 'i' } },
        { 'hikvisionSummary.employeeNoString': { $regex: escapedSearch, $options: 'i' } },
        { 'hikvisionSummary.personName': { $regex: escapedSearch, $options: 'i' } },
        ...(matchedSearchTenantIds.length ? [{ tenantId: { $in: matchedSearchTenantIds } }] : [])
      ];
    }

    const [rawItems, total] = await Promise.all([
      TimekeepingWebhookLog.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .select('-rawBodyPreview -headers')
        .lean(),
      TimekeepingWebhookLog.countDocuments(filter)
    ]);
    const tenantMap = await loadTenantMapForItems(rawItems);

    const items = rawItems.map((item) => {
      const tInfo = item.tenantId ? tenantMap.get(String(item.tenantId)) : null;
      return {
        _id: item._id,
        logType: 'webhook',
        occurredAt: item.createdAt,
        schoolId: item.tenantId || null,
        schoolCode: item.schoolCode || tInfo?.code || 'N/A',
        schoolName: tInfo?.name || '',
        actorUsername: item.deviceCode || 'HIKVISION',
        actorRole: 'device_webhook',
        action: item.processingStatus || 'RECEIVED_RAW',
        personCode: item.hikvisionSummary?.employeeNoString || '',
        personName: item.hikvisionSummary?.personName || '',
        verifyMode: item.hikvisionSummary?.currentVerifyMode || '',
        url: item.url || '',
        summary: item.processingNote || 'Gói tin từ thiết bị chấm công'
      };
    });

    return {
      items,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
    };
  }

  // Nhánh 2: Nhật ký chấm công & điều chỉnh ca làm việc của trường (`AttendanceAuditLog`)
  if (logType === 'attendance_audit') {
    const filter = { tenantId: tenantFilter };
    if (query.action && String(query.action).trim()) {
      filter.action = String(query.action).trim();
    }
    if (dateRange) {
      filter.timestamp = dateRange;
    }
    if (escapedSearch) {
      filter.$or = [
        { actorName: { $regex: escapedSearch, $options: 'i' } },
        { action: { $regex: escapedSearch, $options: 'i' } },
        { entity: { $regex: escapedSearch, $options: 'i' } },
        { reason: { $regex: escapedSearch, $options: 'i' } },
        ...(matchedSearchTenantIds.length ? [{ tenantId: { $in: matchedSearchTenantIds } }] : [])
      ];
    }

    const [rawItems, total] = await Promise.all([
      AttendanceAuditLog.find(filter)
        .sort({ timestamp: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      AttendanceAuditLog.countDocuments(filter)
    ]);
    const tenantMap = await loadTenantMapForItems(rawItems);

    const items = rawItems.map((item) => {
      const tInfo = item.tenantId ? tenantMap.get(String(item.tenantId)) : null;
      return {
        _id: item._id,
        logType: 'attendance_audit',
        occurredAt: item.timestamp || item.createdAt,
        schoolId: item.tenantId || null,
        schoolCode: tInfo?.code || 'N/A',
        schoolName: tInfo?.name || '',
        actorUsername: item.actorName || 'Hệ thống tự động',
        actorRole: item.actorRole || 'system',
        action: item.action,
        targetType: item.entity,
        summary: item.reason || `Đối tượng: ${item.entity}`
      };
    });

    return {
      items,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
    };
  }

  // Nhánh 3 (Mặc định): Nhật ký Nghiệp vụ & Phân quyền nội bộ của Từng Trường (`AuditLog`)
  const filter = { tenantId: tenantFilter };
  if (query.action && String(query.action).trim()) {
    filter.action = String(query.action).trim();
  }
  if (dateRange) {
    filter.occurredAt = dateRange;
  }
  if (escapedSearch) {
    filter.$or = [
      { actorUsername: { $regex: escapedSearch, $options: 'i' } },
      { actorName: { $regex: escapedSearch, $options: 'i' } },
      { action: { $regex: escapedSearch, $options: 'i' } },
      { targetType: { $regex: escapedSearch, $options: 'i' } },
      { reason: { $regex: escapedSearch, $options: 'i' } },
      ...(matchedSearchTenantIds.length ? [{ tenantId: { $in: matchedSearchTenantIds } }] : [])
    ];
  }

  const [rawItems, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ occurredAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    AuditLog.countDocuments(filter)
  ]);
  const tenantMap = await loadTenantMapForItems(rawItems);

  const AUDIT_TARGET_TYPE_LABELS_VI = {
    InternalAnnouncement: 'Thông báo nội bộ',
    User: 'Tài khoản người dùng',
    Employee: 'Hồ sơ nhân sự',
    Student: 'Hồ sơ học sinh',
    Classroom: 'Lớp học',
    Tenant: 'Đơn vị trường học',
    Menu: 'Thực đơn tuần',
    TuitionFee: 'Phiếu học phí',
    Payroll: 'Bảng lương tháng',
    LeaveRequest: 'Đơn nghỉ phép nhân sự',
    StudentLeaveRequest: 'Đơn xin nghỉ học sinh',
    PickupRecord: 'Phiếu đón trả trẻ',
    TimekeepingDevice: 'Thiết bị chấm công'
  };

  const items = rawItems.map((item) => {
    const tInfo = item.tenantId ? tenantMap.get(String(item.tenantId)) : null;
    const targetHint = item.after?.username
      ? `@${String(item.after.username).replace(/^@+/, '')}${item.after.role ? ` (${item.after.role})` : ''}`
      : (item.after?.fullName || item.after?.studentCode || '');
    const cleanReason = String(item.reason || '').trim();
    const summaryParts = [];
    if (targetHint) summaryParts.push(targetHint);
    if (cleanReason && cleanReason.toLowerCase() !== targetHint.toLowerCase()) {
      summaryParts.push(cleanReason);
    }
    const targetTypeVi = AUDIT_TARGET_TYPE_LABELS_VI[item.targetType] || item.targetType || 'Nghiệp vụ trường';
    return {
      _id: item._id,
      logType: 'school_audit',
      occurredAt: item.occurredAt || item.createdAt,
      schoolId: item.tenantId || null,
      schoolCode: tInfo?.code || 'N/A',
      schoolName: tInfo?.name || '',
      actorUsername: String(item.actorUsername || item.actorName || 'admin').replace(/^@+/, ''),
      actorName: item.actorName || '',
      actorRole: item.actorRole || '',
      action: item.action,
      targetType: item.targetType,
      summary: summaryParts.join(' · ') || `Đối tượng: ${targetTypeVi}`
    };
  });

  return {
    items,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
  };
};

/**
 * Gửi thông báo Hệ thống / Cấp phép / Bảo trì từ SuperAdmin xuống ĐÚNG trường được chọn
 * (hoặc toàn bộ các trường đang sử dụng nếu SuperAdmin chủ động chọn `targetScope = 'all'`).
 * Đảm bảo thông báo của trường nào CHỈ gửi vào `tenantId` của trường đó, tuyệt đối không lộ sang trường khác.
 *
 * @param {object} payload
 * @param {'single'|'all'} [payload.targetScope]
 * @param {string} [payload.schoolId]
 * @param {string[]} [payload.recipientRoles]
 * @param {string} payload.title
 * @param {string} payload.message
 * @param {'info'|'warning'|'success'} [payload.type]
 * @param {{ _id: any, username: string }} actor
 */
const dispatchPlatformNotificationToSchools = async (payload = {}, actor) => {
  const targetScope = payload.targetScope === 'all' ? 'all' : 'single';
  const cleanTitle = String(payload.title || '').trim();
  const cleanMessage = String(payload.message || '').trim();
  const notifType = ['info', 'warning', 'success', 'system'].includes(payload.type) ? payload.type : 'system';

  if (cleanTitle.length < 3 || cleanTitle.length > 160) {
    throw Object.assign(new Error('Tiêu đề thông báo phải từ 3 đến 160 ký tự'), { statusCode: 422 });
  }
  if (cleanMessage.length < 5 || cleanMessage.length > 1500) {
    throw Object.assign(new Error('Nội dung thông báo phải từ 5 đến 1.500 ký tự'), { statusCode: 422 });
  }

  let targetTenants = [];
  if (targetScope === 'single') {
    const rawSchoolId = String(payload.schoolId || '').trim();
    if (!mongoose.Types.ObjectId.isValid(rawSchoolId)) {
      throw Object.assign(new Error('Vui lòng chọn đơn vị trường cần gửi thông báo'), { statusCode: 400 });
    }
    const tenant = await Tenant.findById(rawSchoolId).select('_id code name status').lean();
    if (!tenant) {
      throw Object.assign(new Error('Không tìm thấy trường học cần gửi thông báo'), { statusCode: 404 });
    }
    targetTenants = [tenant];
  } else {
    targetTenants = await Tenant.find({ status: 'active' }).select('_id code name status').lean();
  }

  if (!targetTenants.length) {
    throw Object.assign(new Error('Chưa có trường học đang hoạt động để nhận thông báo'), { statusCode: 422 });
  }

  const allowedRoles = ['admin', 'principal', 'teacher', 'accountant', 'hr', 'chef', 'guard'];
  const requestedRoles = Array.isArray(payload.recipientRoles)
    ? payload.recipientRoles.filter((r) => allowedRoles.includes(r))
    : [];
  const targetRoles = requestedRoles.length > 0 ? requestedRoles : ['admin', 'principal'];

  const tenantIds = targetTenants.map((t) => t._id);
  const recipients = await User.find({
    tenantId: { $in: tenantIds },
    role: { $in: targetRoles },
    status: 'active'
  })
    .select('_id tenantId role')
    .lean();

  if (recipients.length > 0) {
    // Ghi theo lô 1.000 bản ghi/lần để an toàn tuyệt đối với giới hạn 16MB BSON khi phát tới hàng nghìn trường
    const NOTIFICATION_BATCH_SIZE = 1000;
    for (let i = 0; i < recipients.length; i += NOTIFICATION_BATCH_SIZE) {
      const batch = recipients.slice(i, i + NOTIFICATION_BATCH_SIZE);
      await Notification.insertMany(
        batch.map((rec) => ({
          tenantId: rec.tenantId,
          recipientId: rec._id,
          title: `[Hệ thống Phần mềm] ${cleanTitle}`,
          message: cleanMessage,
          type: notifType === 'warning' ? 'warning' : 'system',
          link: rec.role === 'admin' ? '/campuses' : '/dashboard',
          metadata: {
            source: 'platform_distributor',
            priority: notifType === 'warning' ? 'high' : 'normal',
            dispatchedBy: actor?.username || 'superadmin'
          }
        })),
        { ordered: false }
      );
    }
  }

  if (actor?._id) {
    await PlatformAuditLog.create({
      actorId: actor._id,
      actorUsername: actor.username || 'superadmin',
      action: 'DISPATCH_SCHOOL_NOTIFICATION',
      targetType: targetScope === 'single' ? 'tenant' : 'all_tenants',
      targetId: targetScope === 'single' ? String(targetTenants[0]._id) : 'ALL_ACTIVE_SCHOOLS',
      details: {
        code: targetScope === 'single' ? targetTenants[0].code : `ALL (${targetTenants.length})`,
        name: targetScope === 'single' ? targetTenants[0].name : 'Toàn bộ các trường đang sử dụng',
        recipientCount: recipients.length,
        roles: targetRoles,
        title: cleanTitle
      }
    });
  }

  return {
    targetScope,
    schoolCount: targetTenants.length,
    recipientCount: recipients.length,
    schools: targetTenants.slice(0, 50).map((t) => ({ _id: t._id, code: t.code, name: t.name }))
  };
};

const STAFF_POSITION_BY_ROLE = {
  principal: 'principal',
  teacher: 'teacher',
  accountant: 'accountant',
  chef: 'chef',
  guard: 'security',
  hr: 'hr'
};

const ALLOWED_SUPERADMIN_CREATE_ROLES = [
  'admin',
  'principal',
  'teacher',
  'chef',
  'accountant',
  'hr',
  'guard'
];

const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,50}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Truy xuất danh sách toàn bộ tài khoản người dùng (`User`) thuộc phạm vi 1 trường (`tenantId`)
 * kèm thống kê số lượng theo từng vai trò, đảm bảo không trả về `passwordHash` và không lỗi N+1.
 *
 * @param {string} schoolId - `_id` của đơn vị trường (`Tenant`).
 * @param {{ role?: string, status?: string, search?: string, page?: number, limit?: number }} [query]
 * @returns {Promise<object>}
 */
const listSchoolAccountsForSuperAdmin = async (schoolId, query = {}) => {
  if (!mongoose.Types.ObjectId.isValid(schoolId)) {
    throw Object.assign(new Error('Mã định danh trường học không hợp lệ'), { statusCode: 400 });
  }

  const tenantObjId = new mongoose.Types.ObjectId(schoolId);
  const tenant = await Tenant.findById(tenantObjId)
    .select('_id code name status contactEmail quotas')
    .lean();
  if (!tenant) {
    throw Object.assign(new Error('Không tìm thấy đơn vị trường học'), { statusCode: 404 });
  }

  const page = Math.max(1, Math.min(500, parseInt(query.page, 10) || 1));
  const limit = Math.max(5, Math.min(100, parseInt(query.limit, 10) || 25));
  const skip = (page - 1) * limit;

  // Bắt buộc lọc theo `tenantId` ở vị trí đầu tiên để bám sát compound index { tenantId: 1, ... }
  const filter = { tenantId: tenantObjId };
  const validRoles = ['admin', 'principal', 'teacher', 'chef', 'accountant', 'hr', 'guard', 'parent'];
  if (query.role && query.role !== 'all' && validRoles.includes(String(query.role).trim())) {
    filter.role = String(query.role).trim();
  }
  const validStatuses = ['active', 'suspended', 'inactive', 'locked'];
  if (query.status && query.status !== 'all' && validStatuses.includes(String(query.status).trim())) {
    filter.status = String(query.status).trim();
  }
  if (query.search && String(query.search).trim()) {
    const vnPattern = buildVietnameseSearchRegex(query.search);
    if (vnPattern) {
      filter.$or = [
        { username: { $regex: vnPattern, $options: 'i' } },
        { 'profile.fullName': { $regex: vnPattern, $options: 'i' } },
        { 'profile.phone': { $regex: vnPattern, $options: 'i' } },
        { 'profile.email': { $regex: vnPattern, $options: 'i' } },
        { 'employeeInfo.employeeId': { $regex: vnPattern, $options: 'i' } }
      ];
    }
  }

  const [roleStatsRaw, users, total] = await Promise.all([
    User.aggregate([
      { $match: { tenantId: tenantObjId } },
      {
        $group: {
          _id: '$role',
          total: { $sum: 1 },
          active: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } }
        }
      }
    ]),
    User.find(filter)
      .select('username role status profile employeeInfo parentInfo createdAt lastLogin')
      .sort({ role: 1, createdAt: 1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    User.countDocuments(filter)
  ]);

  const userIds = users.map((u) => u._id);
  const linkedEmployees = userIds.length > 0
    ? await Employee.find({ tenantId: tenantObjId, userId: { $in: userIds } })
      .select('userId employeeCode position status')
      .lean()
    : [];
  const empByUser = new Map(linkedEmployees.map((e) => [String(e.userId), e]));

  const roleSummary = {
    all: { total: 0, active: 0 },
    admin: { total: 0, active: 0 },
    principal: { total: 0, active: 0 },
    teacher: { total: 0, active: 0 },
    chef: { total: 0, active: 0 },
    accountant: { total: 0, active: 0 },
    hr: { total: 0, active: 0 },
    guard: { total: 0, active: 0 },
    parent: { total: 0, active: 0 }
  };

  for (const row of roleStatsRaw) {
    if (row._id && roleSummary[row._id]) {
      roleSummary[row._id] = { total: row.total || 0, active: row.active || 0 };
    }
    roleSummary.all.total += row.total || 0;
    roleSummary.all.active += row.active || 0;
  }

  const items = users.map((u) => {
    const emp = empByUser.get(String(u._id));
    return {
      _id: u._id,
      username: u.username,
      role: u.role,
      status: u.status,
      profile: {
        fullName: u.profile?.fullName || u.username,
        phone: u.profile?.phone || '',
        email: u.profile?.email || ''
      },
      employeeCode: emp?.employeeCode || u.employeeInfo?.employeeId || '',
      linkedStudentsCount: Array.isArray(u.parentInfo?.studentIds) ? u.parentInfo.studentIds.length : 0,
      lastLogin: u.lastLogin || null,
      createdAt: u.createdAt || null
    };
  });

  return {
    school: {
      _id: tenant._id,
      code: tenant.code,
      name: tenant.name,
      status: tenant.status,
      contactEmail: tenant.contactEmail || '',
      quotas: tenant.quotas || { maxCampuses: 10, maxStudents: 800, maxStaff: 200 }
    },
    roleSummary,
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit))
    }
  };
};

/**
 * SuperAdmin khởi tạo thêm Tài khoản Quản trị trường (`admin`) hoặc Tài khoản Nhân sự nội bộ
 * cho đúng đơn vị trường (`tenantId`), đảm bảo tự động gắn quyền/hồ sơ nhân sự và ghi AuditLog.
 *
 * @param {string} schoolId
 * @param {object} payload
 * @param {{ _id: any, username: string }} actor
 * @returns {Promise<object>}
 */
const createSchoolAccountBySuperAdmin = async (schoolId, payload = {}, actor) => {
  if (!mongoose.Types.ObjectId.isValid(schoolId)) {
    throw Object.assign(new Error('Mã định danh trường học không hợp lệ'), { statusCode: 400 });
  }

  const settings = await getSystemSettings();
  const minPassLen = Math.max(MIN_PASSWORD_LENGTH, Number(settings.securityPolicy?.minPasswordLength) || MIN_PASSWORD_LENGTH);

  const cleanUsername = String(payload.username || '').trim();
  const manualPassword = typeof payload.password === 'string' ? payload.password.trim() : '';
  const rawPassword = manualPassword || generateSecureTemporaryPassword(12);
  const cleanRole = String(payload.role || 'admin').trim();
  const cleanFullName = String(payload.profile?.fullName ?? payload.fullName ?? '').trim();
  const cleanPhone = String(payload.profile?.phone ?? payload.phone ?? '').trim();
  const cleanEmail = String(payload.profile?.email ?? payload.email ?? '').trim().toLowerCase();

  const unameValid = validateStrictUsername(cleanUsername);
  if (!unameValid.valid) {
    throw Object.assign(new Error(unameValid.message), { statusCode: 422, field: 'username' });
  }
  const pwdCheck = validatePasswordPolicy(rawPassword, {
    username: cleanUsername,
    email: cleanEmail,
    minLength: minPassLen
  });
  if (!pwdCheck.isValid) {
    throw Object.assign(new Error(pwdCheck.message), { statusCode: 422 });
  }
  if (!ALLOWED_SUPERADMIN_CREATE_ROLES.includes(cleanRole)) {
    throw Object.assign(new Error('Vai trò tài khoản cấp cho trường không hợp lệ'), { statusCode: 422 });
  }
  if (!cleanFullName || cleanFullName.length > 120) {
    throw Object.assign(new Error('Vui lòng nhập họ và tên người sử dụng (1–120 ký tự)'), { statusCode: 422 });
  }
  if (cleanEmail && !EMAIL_REGEX.test(cleanEmail)) {
    throw Object.assign(new Error('Địa chỉ email không đúng định dạng'), { statusCode: 422 });
  }
  const phoneCheck = validateVietnamesePhone(cleanPhone);
  if (!phoneCheck.valid) {
    throw Object.assign(new Error(phoneCheck.message), { statusCode: 422 });
  }

  const permissionIds = cleanRole === 'admin' ? await ensureAllPermissions() : [];
  const passwordHash = await hashPassword(rawPassword);

  const createdResult = await runSafeTransaction(async (session) => {
    const sessionOpt = session ? { session } : undefined;
    const tenant = await Tenant.findById(schoolId).session(session);
    if (!tenant) {
      throw Object.assign(new Error('Không tìm thấy đơn vị trường học'), { statusCode: 404 });
    }

    const identityConflict = await checkStaffGlobalIdentityConflict({
      tenantFilter: { tenantId: tenant._id },
      username: unameValid.normalized,
      email: cleanEmail,
      staffPhone: cleanPhone,
      session
    });
    if (identityConflict.hasConflict) {
      throw Object.assign(new Error(identityConflict.message), {
        statusCode: 409,
        code: identityConflict.code,
        field: identityConflict.field
      });
    }

    const [createdUser] = await User.create(
      [
        {
          tenantId: tenant._id,
          username: cleanUsername,
          passwordHash,
          role: cleanRole,
          permissions: permissionIds,
          profile: {
            fullName: cleanFullName,
            phone: cleanPhone,
            email: cleanEmail
          },
          handoverSlip: {
            issuedAt: new Date(),
            issuedBy: null,
            issuedByName: `SuperAdmin (@${actor?.username || 'superadmin'})`,
            issueType: 'new_account',
            encryptedPassword: encryptHandoverPassword(tenant._id, rawPassword),
            deliveredAt: null,
            deliveredByName: '',
            passwordChangedByUser: false
          },
          status: 'active',
          authVersion: 0
        }
      ],
      sessionOpt
    );

    let employeeCode = '';
    if (cleanRole !== 'admin') {
      employeeCode = await generateNextPersonCode({ tenantId: tenant._id, session });
      const position = STAFF_POSITION_BY_ROLE[cleanRole] || 'teacher';
      await Employee.create(
        [
          {
            tenantId: tenant._id,
            userId: createdUser._id,
            employeeCode,
            fullName: cleanFullName,
            phone: cleanPhone,
            email: cleanEmail,
            gender: null,
            contractType: null,
            startDate: null,
            qualification: { degree: '', major: '' },
            position,
            payrollRole: cleanRole,
            status: 'active',
            salaryConfig: { baseSalary: 0, positionAllowance: 0, lunchAllowance: 0 }
          }
        ],
        sessionOpt
      );
      createdUser.employeeInfo = {
        employeeId: employeeCode,
        position,
        baseSalary: 0
      };
      await createdUser.save(sessionOpt);
    }

    if (actor?._id) {
      await PlatformAuditLog.create(
        [
          {
            actorId: actor._id,
            actorUsername: actor.username || 'superadmin',
            action: 'SUPERADMIN_CREATE_SCHOOL_ACCOUNT',
            targetType: 'school_user',
            targetId: String(createdUser._id),
            details: {
              code: tenant.code,
              name: tenant.name,
              adminUsername: createdUser.username,
              createdRole: cleanRole
            }
          }
        ],
        sessionOpt
      );
    }

    return {
      school: { _id: tenant._id, code: tenant.code, name: tenant.name },
      account: {
        _id: createdUser._id,
        username: createdUser.username,
        role: createdUser.role,
        status: createdUser.status,
        profile: createdUser.profile,
        employeeCode,
        temporaryPassword: rawPassword,
        mustChangePassword: true,
        createdAt: createdUser.createdAt
      }
    };
  });

  invalidatePlatformDashboardCache();
  return createdResult;
};

/**
 * SuperAdmin cập nhật thông tin, đặt lại mật khẩu (tự động nâng `authVersion`) hoặc khóa/mở khóa
 * một tài khoản thuộc đúng phạm vi `tenantId` của trường.
 *
 * @param {string} schoolId
 * @param {string} accountId
 * @param {object} payload
 * @param {{ _id: any, username: string }} actor
 * @returns {Promise<object>}
 */
const updateSchoolAccountBySuperAdmin = async (schoolId, accountId, payload = {}, actor) => {
  if (!mongoose.Types.ObjectId.isValid(schoolId) || !mongoose.Types.ObjectId.isValid(accountId)) {
    throw Object.assign(new Error('Định danh trường học hoặc tài khoản không hợp lệ'), { statusCode: 400 });
  }

  const settings = await getSystemSettings();
  const minPassLen = Math.max(MIN_PASSWORD_LENGTH, Number(settings.securityPolicy?.minPasswordLength) || MIN_PASSWORD_LENGTH);

  const updatedResult = await runSafeTransaction(async (session) => {
    const sessionOpt = session ? { session } : undefined;
    const tenant = await Tenant.findById(schoolId).session(session);
    if (!tenant) {
      throw Object.assign(new Error('Không tìm thấy đơn vị trường học'), { statusCode: 404 });
    }

    // Cách ly tuyệt đối theo tenantId: không bao giờ chạm tới User của trường khác
    const targetUser = await User.findOne({ _id: accountId, tenantId: tenant._id }).session(session);
    if (!targetUser) {
      throw Object.assign(new Error('Không tìm thấy tài khoản trong phạm vi trường này'), { statusCode: 404 });
    }

    const previousRole = targetUser.role;
    const previousStatus = targetUser.status;
    let bumpedAuth = false;

    if (payload.username != null) {
      const unameValid = validateStrictUsername(payload.username);
      if (!unameValid.valid) {
        throw Object.assign(new Error(unameValid.message), { statusCode: 422, field: 'username' });
      }
      const nextUsername = unameValid.normalized;
      if (nextUsername !== targetUser.username) {
        const dup = await checkStaffGlobalIdentityConflict({
          tenantFilter: { tenantId: tenant._id },
          username: nextUsername,
          excludeUserId: targetUser._id,
          session
        });
        if (dup.hasConflict) {
          throw Object.assign(new Error(dup.message), {
            statusCode: 409,
            code: dup.code,
            field: dup.field
          });
        }
        targetUser.username = nextUsername;
        bumpedAuth = true;
      }
    }

    const nextFullName = payload.profile?.fullName ?? payload.fullName;
    const nextPhone = payload.profile?.phone ?? payload.phone;
    const nextEmail = payload.profile?.email ?? payload.email;

    if (nextFullName != null) {
      const cleanName = String(nextFullName).trim();
      if (!cleanName || cleanName.length > 120) {
        throw Object.assign(new Error('Họ và tên phải từ 1 đến 120 ký tự'), { statusCode: 422 });
      }
      targetUser.profile.fullName = cleanName;
    }
    if (nextPhone != null) {
      const phoneCheck = validateVietnamesePhone(nextPhone);
      if (!phoneCheck.valid) {
        throw Object.assign(new Error(phoneCheck.message), { statusCode: 422 });
      }
      if (phoneCheck.cleaned && targetUser.role !== 'parent') {
        const phoneConflict = await checkStaffGlobalIdentityConflict({
          tenantFilter: { tenantId: tenant._id },
          staffPhone: phoneCheck.cleaned,
          excludeUserId: targetUser._id,
          session
        });
        if (phoneConflict.hasConflict) {
          throw Object.assign(new Error(phoneConflict.message), {
            statusCode: 409,
            code: phoneConflict.code,
            field: phoneConflict.field
          });
        }
      }
      targetUser.profile.phone = phoneCheck.cleaned;
    }
    if (nextEmail != null) {
      const cleanMail = String(nextEmail).trim().toLowerCase();
      if (cleanMail && !EMAIL_REGEX.test(cleanMail)) {
        throw Object.assign(new Error('Địa chỉ email không đúng định dạng'), { statusCode: 422 });
      }
      if (cleanMail && cleanMail !== String(targetUser.profile?.email || '').trim().toLowerCase()) {
        const mailConflict = await checkStaffGlobalIdentityConflict({
          tenantFilter: { tenantId: tenant._id },
          email: cleanMail,
          excludeUserId: targetUser._id,
          session
        });
        if (mailConflict.hasConflict) {
          throw Object.assign(new Error(mailConflict.message), {
            statusCode: 409,
            code: mailConflict.code,
            field: mailConflict.field
          });
        }
      }
      targetUser.profile.email = cleanMail;
    }

    if (payload.role != null && targetUser.role !== 'parent') {
      const nextRole = String(payload.role).trim();
      if (!ALLOWED_SUPERADMIN_CREATE_ROLES.includes(nextRole)) {
        throw Object.assign(new Error('Vai trò cập nhật không hợp lệ'), { statusCode: 422 });
      }
      if (targetUser.role === 'admin' && nextRole !== 'admin') {
        const otherActiveAdmins = await User.countDocuments({
          tenantId: tenant._id,
          role: 'admin',
          status: 'active',
          _id: { $ne: targetUser._id }
        }).session(session);
        if (otherActiveAdmins === 0) {
          throw Object.assign(
            new Error('Không thể hạ quyền tài khoản Admin duy nhất đang hoạt động của trường'),
            { statusCode: 422 }
          );
        }
      }
      if (nextRole === 'admin' && targetUser.role !== 'admin') {
        targetUser.permissions = await ensureAllPermissions();
      }
      targetUser.role = nextRole;
      bumpedAuth = true;
    }

    if (payload.status != null) {
      const nextStatus = String(payload.status).trim();
      if (!['active', 'suspended', 'inactive'].includes(nextStatus)) {
        throw Object.assign(new Error('Trạng thái tài khoản không hợp lệ'), { statusCode: 422 });
      }
      if (targetUser.role === 'admin' && nextStatus !== 'active' && tenant.status === 'active') {
        const otherActiveAdmins = await User.countDocuments({
          tenantId: tenant._id,
          role: 'admin',
          status: 'active',
          _id: { $ne: targetUser._id }
        }).session(session);
        if (otherActiveAdmins === 0) {
          throw Object.assign(
            new Error('Trường đang hoạt động phải giữ tối thiểu 1 tài khoản Admin đang mở. Hãy cấp thêm Admin khác trước khi khóa.'),
            { statusCode: 422 }
          );
        }
      }
      if (targetUser.status !== nextStatus) {
        targetUser.status = nextStatus;
        bumpedAuth = true;
      }
    }

    const rawNewPass = payload.password != null ? String(payload.password).trim() : '';
    if (rawNewPass) {
      const resetPwdPolicy = validatePasswordPolicy(rawNewPass, {
        username: targetUser.username,
        email: targetUser.profile?.email || '',
        minLength: minPassLen
      });
      if (!resetPwdPolicy.isValid) {
        throw Object.assign(new Error(resetPwdPolicy.message), { statusCode: 422, field: 'password' });
      }
      targetUser.passwordHash = await hashPassword(rawNewPass);
      targetUser.handoverSlip = {
        issuedAt: new Date(),
        issuedBy: null,
        issuedByName: `SuperAdmin (@${actor?.username || 'superadmin'})`,
        issueType: 'password_reset',
        encryptedPassword: encryptHandoverPassword(tenant._id, rawNewPass),
        deliveredAt: null,
        deliveredByName: '',
        passwordChangedByUser: false
      };
      if (payload.status == null && targetUser.status !== 'active') {
        targetUser.status = 'active';
      }
      bumpedAuth = true;
    }

    if (bumpedAuth) {
      targetUser.authVersion = (targetUser.authVersion || 0) + 1;
    }

    await targetUser.save(sessionOpt);

    // Đồng bộ sang hồ sơ Employee liên kết nếu có trong cùng trường
    const linkedEmp = await Employee.findOne({ tenantId: tenant._id, userId: targetUser._id }).session(session);
    if (linkedEmp) {
      linkedEmp.fullName = targetUser.profile?.fullName || linkedEmp.fullName;
      linkedEmp.phone = targetUser.profile?.phone || '';
      linkedEmp.email = targetUser.profile?.email || '';
      const roleToPayrollAndPos = {
        admin: { payrollRole: 'principal', defaultPos: 'principal', allowed: new Set(['principal', 'vice_principal']) },
        principal: { payrollRole: 'principal', defaultPos: 'principal', allowed: new Set(['principal', 'vice_principal']) },
        teacher: { payrollRole: 'teacher', defaultPos: 'teacher', allowed: new Set(['teacher', 'head_teacher', 'assistant_teacher', 'youth_leader', 'general_supervisor']) },
        accountant: { payrollRole: 'accountant', defaultPos: 'accountant', allowed: new Set(['accountant', 'chief_accountant']) },
        hr: { payrollRole: 'hr', defaultPos: 'hr', allowed: new Set(['hr', 'office_admin']) },
        chef: { payrollRole: 'chef', defaultPos: 'chef', allowed: new Set(['chef', 'head_chef', 'kitchen_helper']) },
        guard: { payrollRole: 'guard', defaultPos: 'security', allowed: new Set(['security', 'nurse', 'cleaner', 'maintenance', 'driver']) }
      };
      const mapped = roleToPayrollAndPos[targetUser.role];
      if (mapped) {
        linkedEmp.payrollRole = mapped.payrollRole;
        if (!mapped.allowed.has(linkedEmp.position)) {
          linkedEmp.position = mapped.defaultPos;
        }
      }
      await linkedEmp.save(sessionOpt);
    }

    // Tự động giải phóng phân công lớp / ca trực / tổ bếp khi SuperAdmin khóa tài khoản hoặc đổi role rời khỏi teacher/chef/guard
    const wasDeactivated = previousStatus !== 'inactive' && targetUser.status === 'inactive';
    const leftTeacherRole = previousRole === 'teacher' && targetUser.role !== 'teacher';
    const leftChefRole = previousRole === 'chef' && targetUser.role !== 'chef';
    const leftGuardRole = previousRole === 'guard' && targetUser.role !== 'guard';

    if (wasDeactivated || leftTeacherRole || leftChefRole || leftGuardRole) {
      await cleanupStaffOperationalAssignments({
        userId: targetUser._id,
        employeeId: linkedEmp?._id || null,
        employeeCode: linkedEmp?.employeeCode || targetUser.employeeInfo?.employeeId || '',
        tenantFilter: { tenantId: tenant._id },
        session,
        releaseClassrooms: wasDeactivated || leftTeacherRole,
        cancelFutureShifts: wasDeactivated || leftChefRole || leftGuardRole,
        deactivateDeviceMappings: wasDeactivated,
        deactivateKitchenStaff: wasDeactivated || leftChefRole,
        closePendingRequests: wasDeactivated
      });
    } else if (linkedEmp && targetUser.status === 'active') {
      await syncEmployeeToKitchenStaffIfApplicable(linkedEmp, targetUser, {
        tenantFilter: { tenantId: tenant._id },
        session
      });
    }

    if (actor?._id) {
      await PlatformAuditLog.create(
        [
          {
            actorId: actor._id,
            actorUsername: actor.username || 'superadmin',
            action: 'UPDATE_SCHOOL_CONFIG',
            targetType: 'school_user',
            targetId: String(targetUser._id),
            details: {
              code: tenant.code,
              name: tenant.name,
              adminUsername: targetUser.username,
              role: targetUser.role,
              status: targetUser.status,
              passwordReset: Boolean(rawNewPass)
            }
          }
        ],
        sessionOpt
      );
    }

    return {
      school: { _id: tenant._id, code: tenant.code, name: tenant.name },
      account: {
        _id: targetUser._id,
        username: targetUser.username,
        role: targetUser.role,
        status: targetUser.status,
        profile: targetUser.profile,
        employeeCode: linkedEmp?.employeeCode || targetUser.employeeInfo?.employeeId || '',
        ...(rawNewPass ? { temporaryPassword: rawNewPass, mustChangePassword: true } : {}),
        lastLogin: targetUser.lastLogin || null
      }
    };
  });

  invalidatePlatformDashboardCache();
  return updatedResult;
};

/**
 * Xây dựng chuỗi mốc thời gian (Time Buckets) theo múi giờ Việt Nam (+07:00) cho Báo cáo Tăng trưởng SaaS.
 *
 * @param {'7d' | '30d' | '6m' | '12m'} rangeKey
 * @returns {Array<{ key: string, label: string, startMs: number, endMs: number }>}
 */
const buildGrowthTimeBuckets = (rangeKey = '12m') => {
  const { todayKey } = getVietnamDateBounds();
  const [curY, curM, curD] = todayKey.split('-').map(Number);
  const buckets = [];

  if (rangeKey === '7d') {
    const endDayUtc = Date.UTC(curY, curM - 1, curD);
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(endDayUtc - i * 86400000);
      const yyyy = d.getUTCFullYear();
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(d.getUTCDate()).padStart(2, '0');
      const startMs = new Date(`${yyyy}-${mm}-${dd}T00:00:00.000+07:00`).getTime();
      const endMs = new Date(`${yyyy}-${mm}-${dd}T23:59:59.999+07:00`).getTime();
      buckets.push({
        key: `${yyyy}-${mm}-${dd}`,
        label: `${dd}/${mm}`,
        startMs,
        endMs
      });
    }
    return buckets;
  }

  if (rangeKey === '30d') {
    // Chia 30 ngày gần nhất thành 10 mốc (mỗi mốc 3 ngày) để biểu đồ rõ nét, không chồng chữ
    const endDayUtc = Date.UTC(curY, curM - 1, curD);
    for (let b = 9; b >= 0; b -= 1) {
      const offsetEnd = b * 3;
      const offsetStart = offsetEnd + 2;
      const dStart = new Date(endDayUtc - offsetStart * 86400000);
      const dEnd = new Date(endDayUtc - offsetEnd * 86400000);
      const sy = dStart.getUTCFullYear();
      const sm = String(dStart.getUTCMonth() + 1).padStart(2, '0');
      const sd = String(dStart.getUTCDate()).padStart(2, '0');
      const ey = dEnd.getUTCFullYear();
      const em = String(dEnd.getUTCMonth() + 1).padStart(2, '0');
      const ed = String(dEnd.getUTCDate()).padStart(2, '0');
      const startMs = new Date(`${sy}-${sm}-${sd}T00:00:00.000+07:00`).getTime();
      const endMs = new Date(`${ey}-${em}-${ed}T23:59:59.999+07:00`).getTime();
      buckets.push({
        key: `${ey}-${em}-${ed}`,
        label: `${ed}/${em}`,
        tooltipRange: `${sd}/${sm} – ${ed}/${em}/${ey}`,
        startMs,
        endMs
      });
    }
    return buckets;
  }

  const monthCount = rangeKey === '6m' ? 6 : 12;
  for (let i = monthCount - 1; i >= 0; i -= 1) {
    const dFirst = new Date(Date.UTC(curY, curM - 1 - i, 1));
    const y = dFirst.getUTCFullYear();
    const m = dFirst.getUTCMonth() + 1;
    const mm = String(m).padStart(2, '0');
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const ddLast = String(lastDay).padStart(2, '0');
    const startMs = new Date(`${y}-${mm}-01T00:00:00.000+07:00`).getTime();
    const endMs = new Date(`${y}-${mm}-${ddLast}T23:59:59.999+07:00`).getTime();
    buckets.push({
      key: `${y}-${mm}`,
      label: `${mm}/${y}`,
      tooltipRange: `Tháng ${mm}/${y}`,
      startMs,
      endMs
    });
  }
  return buckets;
};

/**
 * Báo cáo Tổng kết Tăng trưởng Nền tảng SaaS theo thời gian (`7d` | `30d` | `6m` | `12m`).
 * Phục vụ riêng Nhà cung cấp Phần mềm:
 * - Tăng trưởng số trường đăng ký mới & tổng số trường đang sử dụng tại từng thời điểm.
 * - Tăng trưởng tài khoản sử dụng (Nhân sự trường + Phụ huynh) & tài khoản đăng nhập hoạt động.
 * - Tăng trưởng quy mô học sinh tính phí & Doanh thu Bản quyền Năm ước tính (ARR = Gói Nền + Add-on).
 *
 * @param {{ range?: string }} [options]
 * @returns {Promise<object>}
 */
const getPlatformGrowthAnalytics = async ({ range = '12m', includeDemo = false } = {}) => {
  const validRange = ['7d', '30d', '6m', '12m'].includes(range) ? range : '12m';
  const shouldIncludeDemo = includeDemo === true || includeDemo === 'true' || includeDemo === '1';
  const buckets = buildGrowthTimeBuckets(validRange);
  const rangeStartDate = new Date(buckets[0]?.startMs || 0);
  const rangeEndDate = new Date(buckets[buckets.length - 1]?.endMs || Date.now());
  const isDailyBucket = validRange === '7d' || validRange === '30d';
  const dateFmt = isDailyBucket ? '%Y-%m-%d' : '%Y-%m';

  const toBucketMidMs = (periodStr) => {
    if (!periodStr) return 0;
    if (periodStr.length === 10) {
      return new Date(`${periodStr}T12:00:00.000+07:00`).getTime();
    }
    return new Date(`${periodStr}-15T12:00:00.000+07:00`).getTime();
  };

  // Bước 1: Tải cấu hình & danh sách trường hợp lệ (mặc định loại bỏ trường thử nghiệm/Demo để khớp 100% KPI toàn hệ thống — BUG-10)
  const [settings, tenants] = await Promise.all([
    getSystemSettings(),
    Tenant.find(shouldIncludeDemo ? {} : { isDemoTenant: { $ne: true } })
      .select('_id code name status isDemoTenant subscriptionPlan enabledModules config saasBilling createdAt licenseExpiresAt')
      .sort({ createdAt: 1 })
      .lean()
  ]);

  const allowedTenantObjectIds = tenants.map((t) => t._id);

  // Bước 2: Tối ưu quy mô hàng nghìn trường bằng MongoDB Aggregation lọc chặt theo allowedTenantObjectIds
  const [userGrouped, activeLoginCountAgg, studentGrouped] = allowedTenantObjectIds.length
    ? await Promise.all([
        User.aggregate([
          { $match: { tenantId: { $in: allowedTenantObjectIds } } },
          {
            $group: {
              _id: {
                createdKey: {
                  $cond: [
                    { $ifNull: ['$createdAt', false] },
                    { $dateToString: { format: dateFmt, date: '$createdAt', timezone: '+07:00' } },
                    isDailyBucket ? '1970-01-01' : '1970-01'
                  ]
                },
                loginKey: {
                  $cond: [
                    { $ifNull: ['$lastLogin', false] },
                    { $dateToString: { format: dateFmt, date: '$lastLogin', timezone: '+07:00' } },
                    ''
                  ]
                },
                isParent: { $eq: ['$role', 'parent'] },
                isActive: { $eq: ['$status', 'active'] }
              },
              count: { $sum: 1 }
            }
          }
        ]),
        User.countDocuments({
          tenantId: { $in: allowedTenantObjectIds },
          lastLogin: { $gte: rangeStartDate, $lte: rangeEndDate }
        }),
        Student.aggregate([
          { $match: { tenantId: { $in: allowedTenantObjectIds } } },
          {
            $project: {
              tenantId: 1,
              isEnrolled: { $in: ['$status', ['enrolled', 'temporarily_absent']] },
              effDate: { $ifNull: ['$enrollmentDate', '$createdAt'] }
            }
          },
          {
            $group: {
              _id: {
                tenantId: '$tenantId',
                isEnrolled: '$isEnrolled',
                effKey: {
                  $cond: [
                    { $ifNull: ['$effDate', false] },
                    { $dateToString: { format: dateFmt, date: '$effDate', timezone: '+07:00' } },
                    isDailyBucket ? '1970-01-01' : '1970-01'
                  ]
                }
              },
              count: { $sum: 1 }
            }
          }
        ])
      ])
    : [[], 0, []];

  const saasPricingConfig = normalizeSaasPricingConfig(settings.saasPricing);

  const tenantRows = tenants.map((t) => ({
    ...t,
    tidStr: String(t._id),
    createdMs: t.createdAt ? new Date(t.createdAt).getTime() : 0,
    enabledModules: t.config?.moduleGateConfigured
      ? sanitizeEnabledModules(t.enabledModules)
      : [...ALL_ENABLED_MODULES]
  }));

  const userGroupRows = userGrouped.map((g) => ({
    createdMs: toBucketMidMs(g._id.createdKey),
    loginMs: g._id.loginKey ? toBucketMidMs(g._id.loginKey) : 0,
    isParent: Boolean(g._id.isParent),
    isActive: Boolean(g._id.isActive),
    count: g.count || 0
  }));

  const tenantCreatedMsById = new Map(tenantRows.map((t) => [t.tidStr, t.createdMs || 0]));

  // Neo mốc thời gian học sinh không sớm hơn ngày trường gia nhập nền tảng SaaS (khắc phục B-02)
  const studentGroupRows = studentGrouped.map((g) => {
    const tidStr = String(g._id.tenantId);
    const rawEffMs = toBucketMidMs(g._id.effKey);
    const tenantStartMs = tenantCreatedMsById.get(tidStr) || 0;
    return {
      tidStr,
      isEnrolled: Boolean(g._id.isEnrolled),
      effMs: tenantStartMs > 0 ? Math.max(rawEffMs, tenantStartMs) : rawEffMs,
      count: g.count || 0
    };
  });

  let prevArr = 0;
  const timeline = buckets.map((b, idx) => {
    let newSchools = 0;
    let cumulativeSchools = 0;
    const activeTenantsAtPoint = [];

    for (const t of tenantRows) {
      if (t.createdMs >= b.startMs && t.createdMs <= b.endMs) {
        newSchools += 1;
      }
      if (t.createdMs <= b.endMs && t.status !== 'terminated') {
        cumulativeSchools += 1;
        if (t.status === 'active') {
          activeTenantsAtPoint.push(t);
        }
      }
    }

    let newAccounts = 0;
    let cumulativeAccounts = 0;
    let cumulativeInternalAccounts = 0;
    let cumulativeParentAccounts = 0;
    let activeAccountsAtPoint = 0;

    for (const ug of userGroupRows) {
      if (ug.createdMs >= b.startMs && ug.createdMs <= b.endMs && ug.isActive) {
        newAccounts += ug.count;
      }
      if (ug.createdMs <= b.endMs && ug.isActive) {
        cumulativeAccounts += ug.count;
        if (ug.isParent) cumulativeParentAccounts += ug.count;
        else cumulativeInternalAccounts += ug.count;
      }
      if (
        (ug.loginMs >= b.startMs && ug.loginMs <= b.endMs) ||
        (ug.createdMs >= b.startMs && ug.createdMs <= b.endMs)
      ) {
        activeAccountsAtPoint += ug.count;
      }
    }

    let newStudents = 0;
    let cumulativeStudents = 0;
    const enrolledByTenantAtPoint = new Map();

    for (const sg of studentGroupRows) {
      if (sg.effMs >= b.startMs && sg.effMs <= b.endMs) {
        newStudents += sg.count;
      }
      if (sg.effMs <= b.endMs && sg.isEnrolled) {
        cumulativeStudents += sg.count;
        enrolledByTenantAtPoint.set(sg.tidStr, (enrolledByTenantAtPoint.get(sg.tidStr) || 0) + sg.count);
      }
    }

    let cumulativeContractedArr = 0;
    let cumulativeBillableStudents = 0;
    for (const t of activeTenantsAtPoint) {
      const stuCountAtPoint = enrolledByTenantAtPoint.get(t.tidStr) || 0;
      const bill = calculateSchoolSaasBilling(t, stuCountAtPoint, t.enabledModules, saasPricingConfig);
      cumulativeContractedArr += bill.contractedArr;
      cumulativeBillableStudents += bill.billableStudents;
    }

    // Với mốc đầu tiên của khung thời gian, tính ARR đầu kỳ để biết chính xác mức tăng mới trong kỳ đầu
    if (idx === 0) {
      let beforeStartArr = 0;
      const enrolledBeforeStart = new Map();
      for (const sg of studentGroupRows) {
        if (sg.effMs < b.startMs && sg.isEnrolled) {
          enrolledBeforeStart.set(sg.tidStr, (enrolledBeforeStart.get(sg.tidStr) || 0) + sg.count);
        }
      }
      for (const t of tenantRows) {
        if (t.createdMs < b.startMs && t.status === 'active') {
          const billBefore = calculateSchoolSaasBilling(
            t,
            enrolledBeforeStart.get(t.tidStr) || 0,
            t.enabledModules,
            saasPricingConfig
          );
          beforeStartArr += billBefore.contractedArr;
        }
      }
      prevArr = beforeStartArr;
    }

    const newArrAdded = Math.max(0, cumulativeContractedArr - prevArr);
    prevArr = cumulativeContractedArr;

    return {
      key: b.key,
      label: b.label,
      tooltipRange: b.tooltipRange || b.label,
      newSchools,
      cumulativeSchools,
      newAccounts,
      cumulativeAccounts,
      cumulativeInternalAccounts,
      cumulativeParentAccounts,
      activeAccountsAtPoint,
      newStudents,
      cumulativeStudents,
      cumulativeBillableStudents,
      estimatedArr: cumulativeContractedArr,
      newArrAdded
    };
  });

  const rangeSummary = {
    range: validRange,
    newSchoolsInRange: timeline.reduce((s, x) => s + x.newSchools, 0),
    newAccountsInRange: timeline.reduce((s, x) => s + x.newAccounts, 0),
    newStudentsInRange: timeline.reduce((s, x) => s + x.newStudents, 0),
    newArrInRange: timeline.reduce((s, x) => s + x.newArrAdded, 0),
    activeLoginUsersInRange: activeLoginCountAgg
  };

  return {
    range: validRange,
    timeline,
    rangeSummary,
    saasPricing: saasPricingConfig
  };
};

module.exports = {
  ALL_MODULE_DEFINITIONS,
  ALL_ENABLED_MODULES,
  DEFAULT_CORE_MODULES,
  REQUIRED_CORE_MODULES,
  sanitizeEnabledModules,
  normalizeSaasPricingConfig,
  calculateSchoolSaasBilling,
  getSystemSettings,
  updateSystemSettings,
  invalidateSystemSettingsCache,
  invalidatePlatformDashboardCache,
  isAntiBotShieldEnabledSync,
  measureSystemHealth,
  getPlatformDashboardAndSchools,
  searchPlatformSchoolsLookup,
  getPlatformGrowthAnalytics,
  getSchoolDetailedReport,
  listPlatformAuditLogs,
  listSchoolOperationalLogs,
  dispatchPlatformNotificationToSchools,
  listSchoolAccountsForSuperAdmin,
  createSchoolAccountBySuperAdmin,
  updateSchoolAccountBySuperAdmin
};

