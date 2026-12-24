'use strict';
const { logUnexpectedControllerError } = require('../../utils/controllerErrorLogger');

/**
 * @fileoverview Bộ điều khiển Quản trị Tổng Hệ thống Đa Trường (`SuperAdmin Control Center`).
 *
 * Trách nhiệm:
 * - Xác thực & bảo mật tài khoản Quản trị Tổng (`PlatformAdmin`).
 * - Cung cấp Dashboard Hiệu năng, Sức khỏe Máy chủ & Báo cáo Tổng hợp các trường (`listAllSchoolsOverview`).
 * - Cung cấp Báo cáo Chi tiết 360° từng trường (`getSchoolDetailedReportHandler`).
 * - Khởi tạo trường mới kèm tài khoản Admin riêng, phân hệ chức năng (`enabledModules`) và hạn mức (`quotas`).
 * - Quản lý Cấu hình Chung Hệ thống (`SystemSetting`) và Nhật ký Kiểm toán (`PlatformAuditLog`).
 */

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const AuditLog = require('../../models/zone1_system/AuditLog');
const PlatformAdmin = require('../../models/zone1_system/PlatformAdmin');
const PlatformAuditLog = require('../../models/zone1_system/PlatformAuditLog');
const Tenant = require('../../models/zone1_system/Tenant');
const User = require('../../models/zone1_system/User');
const Student = require('../../models/zone3_school/Student');
const Employee = require('../../models/zone2_hr/Employee');
const { validateVietnamesePhone } = require('../../utils/vietnameseSearch');
const {
  validateVietnamesePersonName,
  validateVietnamesePhoneStrict,
  validateVietnameseAddress
} = require('../../utils/vietnamInputValidators');
const { validatePasswordPolicy, generateSecureTemporaryPassword } = require('../../utils/passwordPolicy');
const {
  buildSuperAdminUserDto,
  issueSuperAdminMfaChallenge,
  sendLoginMfaEmailCodeHandler,
  verifySuperAdminMfaLoginHandler,
  prepareAdminPending2faSecret,
  activateAdminPending2faSecret,
  prepareAdminEmail2faSetup,
  activateAdminEmail2fa,
  switchAdmin2faMethod,
  disableAdmin2fa
} = require('../../services/superAdmin2faService');
const { sendTestSystemEmail } = require('../../services/systemEmailService');
const { ensureAllPermissions } = require('../../services/defaultAdminBootstrapService');
const {
  ALL_ENABLED_MODULES,
  sanitizeEnabledModules,
  getSystemSettings,
  updateSystemSettings,
  invalidatePlatformDashboardCache,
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
} = require('../../services/superAdminControlService');
const { generatePlatformAdminToken, generateSchoolUserToken } = require('../utils/saasJwt');
const { runSafeTransaction } = require('../../utils/safeTransaction');
const { isHoneypotTriggered } = require('../../middlewares/botScannerShieldMiddleware');
const {
  EMAIL_PATTERN,
  normalizeLoginUsername,
  normalizeAccountEmail,
  checkAccountIdentityConflict,
  suggestGloballyAvailableUsername
} = require('../../services/accountIdentityService');
const {
  validateStrictUsername,
  checkStaffGlobalIdentityConflict,
  checkStaffPhoneLiveAvailability
} = require('../../services/staffIdentityGuardService');
const {
  scanCrossSchoolAccountDuplicates,
  separateCrossSchoolDuplicateUsernames
} = require('../../services/crossSchoolDuplicateSeparationService');
const { countActiveCampuses, isCampusActive } = require('../../services/campusLockService');
const { validateLicenseExpiryAgainstStartDate } = require('../../services/tenantLicensePolicyService');
const { normalizeVietnameseSchoolName } = require('../../utils/tenantNameNormalizer');

const TENANT_CODE_REGEX = /^[A-Z0-9_-]{3,20}$/;
const BCRYPT_SALT_ROUNDS = 12;

const parseQuotasInput = (rawQuotas, defaultStandards = {}) => {
  const maxCampuses = rawQuotas?.maxCampuses != null
    ? Number(rawQuotas.maxCampuses)
    : (defaultStandards.defaultMaxCampusesPerSchool || 1);
  const maxStudents = rawQuotas?.maxStudents != null
    ? Number(rawQuotas.maxStudents)
    : (defaultStandards.defaultMaxStudentsPerSchool || 800);
  const maxStaff = rawQuotas?.maxStaff != null
    ? Number(rawQuotas.maxStaff)
    : 200;

  if (!Number.isInteger(maxCampuses) || maxCampuses < 1 || maxCampuses > 100) {
    throw Object.assign(new Error('Hạn mức số phân hiệu tối đa phải là số nguyên từ 1 đến 100'), { statusCode: 422 });
  }
  if (!Number.isInteger(maxStudents) || maxStudents < 10 || maxStudents > 20000) {
    throw Object.assign(new Error('Hạn mức số học sinh tối đa phải là số nguyên từ 10 đến 20.000'), { statusCode: 422 });
  }
  if (!Number.isInteger(maxStaff) || maxStaff < 5 || maxStaff > 5000) {
    throw Object.assign(new Error('Hạn mức nhân sự tối đa phải là số nguyên từ 5 đến 5.000'), { statusCode: 422 });
  }

  return { maxCampuses, maxStudents, maxStaff };
};

const parseSaasBillingInput = (rawBilling, existingBilling = {}) => {
  if (!rawBilling || typeof rawBilling !== 'object') {
    return existingBilling || {};
  }
  const useCustomBasePrice = rawBilling.useCustomBasePrice !== undefined
    ? Boolean(rawBilling.useCustomBasePrice)
    : Boolean(existingBilling.useCustomBasePrice);
  const customBasePricePerStudentYear = useCustomBasePrice && rawBilling.customBasePricePerStudentYear != null && rawBilling.customBasePricePerStudentYear !== ''
    ? Math.max(0, Math.min(50000000, Math.round(Number(rawBilling.customBasePricePerStudentYear) || 0)))
    : (useCustomBasePrice ? (existingBilling.customBasePricePerStudentYear ?? 0) : null);

  const useCustomMinStudents = rawBilling.useCustomMinStudents !== undefined
    ? Boolean(rawBilling.useCustomMinStudents)
    : Boolean(existingBilling.useCustomMinStudents);
  const customMinBillableStudents = useCustomMinStudents && rawBilling.customMinBillableStudents != null && rawBilling.customMinBillableStudents !== ''
    ? Math.max(0, Math.min(5000, Math.round(Number(rawBilling.customMinBillableStudents) || 0)))
    : (useCustomMinStudents ? (existingBilling.customMinBillableStudents ?? 0) : null);

  const discountPercent = rawBilling.discountPercent != null && rawBilling.discountPercent !== ''
    ? Math.max(0, Math.min(100, Number(rawBilling.discountPercent) || 0))
    : (existingBilling.discountPercent || 0);

  const billingNote = rawBilling.billingNote != null
    ? String(rawBilling.billingNote).trim().slice(0, 300)
    : (existingBilling.billingNote || '');

  const validModuleSet = new Set(ALL_ENABLED_MODULES);
  const validOverrideModes = ['free', 'per_student_year', 'flat_school_year'];
  let addonOverrides = Array.isArray(existingBilling.addonOverrides)
    ? [...existingBilling.addonOverrides]
    : [];

  if (Array.isArray(rawBilling.addonOverrides)) {
    const dedup = new Map();
    for (const item of rawBilling.addonOverrides) {
      const mk = String(item?.moduleKey || '').trim();
      const mode = String(item?.pricingMode || '').trim();
      if (!validModuleSet.has(mk) || !validOverrideModes.includes(mode)) continue;
      const cleanPrice = mode === 'free'
        ? 0
        : Math.max(0, Math.min(500000000, Math.round(Number(item?.price) || 0)));
      dedup.set(mk, { moduleKey: mk, pricingMode: mode, price: cleanPrice });
    }
    addonOverrides = [...dedup.values()];
  }

  return {
    useCustomBasePrice,
    customBasePricePerStudentYear,
    useCustomMinStudents,
    customMinBillableStudents,
    discountPercent,
    billingNote,
    addonOverrides
  };
};

/**
 * API công khai nhẹ trả về Thương hiệu, System Banner (lọc đúng mã trường nếu có chỉ định) & Chế độ bảo trì.
 */
const getPublicSystemMeta = async (req, res) => {
  try {
    const settings = await getSystemSettings();
    const rawSchoolCode = String(req.query?.schoolCode || '').trim().toUpperCase();
    const targetCodes = Array.isArray(settings.systemBanner?.targetSchoolCodes)
      ? settings.systemBanner.targetSchoolCodes
      : [];

    // Nếu Banner chỉ định danh sách trường cụ thể -> chỉ hiển thị cho đúng trường đó, không phát sang trường khác
    let bannerForSchool = settings.systemBanner;
    if (targetCodes.length > 0) {
      if (!rawSchoolCode || !targetCodes.includes(rawSchoolCode)) {
        bannerForSchool = { enabled: false, level: 'info', message: '', targetSchoolCodes: [] };
      }
    }

    return res.status(200).json({
      success: true,
      data: {
        branding: settings.branding,
        systemBanner: bannerForSchool,
        maintenanceMode: settings.maintenanceMode,
        preschoolStandards: settings.preschoolStandards
      }
    });
  } catch {
    return res.status(200).json({
      success: true,
      data: {
        branding: { systemName: 'Nền tảng Quản lý Mầm non Kindexa' },
        systemBanner: { enabled: false, level: 'info', message: '' },
        maintenanceMode: { enabled: false, message: '' },
        preschoolStandards: { defaultSchoolYear: '2026-2027' }
      }
    });
  }
};

/**
 * Đăng nhập cổng Quản trị Tổng Hệ thống Đa Trường (`Admin chung toàn bộ`).
 */
const loginSuperAdmin = async (req, res) => {
  try {
    if (isHoneypotTriggered(req)) {
      return res.status(403).json({
        success: false,
        code: 'BOT_DETECTED',
        message: 'Yêu cầu đăng nhập tự động bị từ chối.'
      });
    }

    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');

    if (!username || !password) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng nhập tên đăng nhập và mật khẩu Quản trị Tổng'
      });
    }

    const adminLookup = username.includes('@')
      ? { $or: [{ username }, { email: username.toLowerCase() }] }
      : { username };
    const admin = await PlatformAdmin.findOne(adminLookup);
    if (!admin || admin.status !== 'active') {
      return res.status(401).json({
        success: false,
        message: 'Tài khoản hoặc mật khẩu Quản trị Tổng không chính xác'
      });
    }

    const isMatch = await bcrypt.compare(password, admin.passwordHash);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Tài khoản hoặc mật khẩu Quản trị Tổng không chính xác'
      });
    }

    if (admin.twoFactorEnabled) {
      const challengePayload = await issueSuperAdminMfaChallenge(admin);
      return res.status(200).json(challengePayload);
    }

    const token = generatePlatformAdminToken(admin);
    return res.status(200).json({
      success: true,
      message: 'Đăng nhập Quản trị Tổng Hệ thống thành công',
      isSuperAdmin: true,
      token,
      user: buildSuperAdminUserDto(admin)
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code,
        message: err.message
      });
    }
    logUnexpectedControllerError('Lỗi đăng nhập Quản trị Tổng:', err);
    return res.status(500).json({
      success: false,
      message: 'Lỗi hệ thống khi đăng nhập Quản trị Tổng'
    });
  }
};

const getSuperAdminMe = async (req, res) => {
  const freshAdmin = await PlatformAdmin.findById(req.platformAdmin._id).lean();
  if (!freshAdmin) {
    return res.status(401).json({ success: false, message: 'Phiên Quản trị Tổng không hợp lệ' });
  }
  const dto = buildSuperAdminUserDto(freshAdmin);
  dto.twoFactorRequired = true;
  dto.twoFactorRecommended = !dto.twoFactorEnabled;
  dto.twoFactorSetupRequired = !dto.twoFactorEnabled;
  return res.status(200).json({
    success: true,
    data: dto
  });
};

const setupSuperAdmin2fa = async (req, res) => {
  try {
    const { currentPassword } = req.body || {};
    if (!currentPassword || typeof currentPassword !== 'string') {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập mật khẩu hiện tại để thiết lập xác thực 2 lớp (2FA)' });
    }
    const admin = await PlatformAdmin.findById(req.platformAdmin._id);
    if (!admin || admin.status !== 'active') {
      return res.status(401).json({ success: false, message: 'Phiên Quản trị Tổng không hợp lệ' });
    }
    const ok = await bcrypt.compare(currentPassword, admin.passwordHash);
    if (!ok) {
      return res.status(401).json({ success: false, message: 'Mật khẩu hiện tại không chính xác' });
    }
    const setupData = await prepareAdminPending2faSecret(admin);
    return res.status(200).json({
      success: true,
      message: 'Đã khởi tạo khóa bảo mật 2 lớp. Hãy quét mã hoặc nhập khóa vào ứng dụng Authenticator rồi nhập 6 chữ số để kích hoạt.',
      data: setupData
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message || 'Không thể khởi tạo 2FA' });
  }
};

const enableSuperAdmin2fa = async (req, res) => {
  try {
    const admin = await PlatformAdmin.findById(req.platformAdmin._id);
    if (!admin || admin.status !== 'active') {
      return res.status(401).json({ success: false, message: 'Phiên Quản trị Tổng không hợp lệ' });
    }
    const updatedUser = await activateAdminPending2faSecret(admin, req.body?.totpCode);
    return res.status(200).json({
      success: true,
      message: 'Đã bật Xác thực 2 lớp (2FA) qua ứng dụng Authenticator thành công',
      data: { twoFactorEnabled: true, twoFactorMethod: 'totp', user: updatedUser }
    });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message || 'Không thể kích hoạt 2FA' });
  }
};

const setupSuperAdminEmail2fa = async (req, res) => {
  try {
    const { currentPassword, email } = req.body || {};
    if (!currentPassword || typeof currentPassword !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng nhập mật khẩu hiện tại của bạn để gửi mã xác thực 2FA về Gmail'
      });
    }
    const admin = await PlatformAdmin.findById(req.platformAdmin._id);
    if (!admin || admin.status !== 'active') {
      return res.status(401).json({ success: false, message: 'Phiên Quản trị Tổng không hợp lệ' });
    }
    const ok = await bcrypt.compare(currentPassword, admin.passwordHash);
    if (!ok) {
      return res.status(401).json({ success: false, message: 'Mật khẩu hiện tại không chính xác' });
    }
    const out = await prepareAdminEmail2faSetup(admin, email);
    return res.status(200).json({
      success: true,
      message: `Đã gửi mã xác thực gồm 6 chữ số tới Gmail ${out.email}. Vui lòng mở hộp thư và nhập mã để bật 2FA.`,
      data: out
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      success: false,
      code: err.code,
      message: err.message || 'Không thể gửi mã xác thực về Gmail'
    });
  }
};

const enableSuperAdminEmail2fa = async (req, res) => {
  try {
    const admin = await PlatformAdmin.findById(req.platformAdmin._id);
    if (!admin || admin.status !== 'active') {
      return res.status(401).json({ success: false, message: 'Phiên Quản trị Tổng không hợp lệ' });
    }
    const updatedUser = await activateAdminEmail2fa(admin, req.body?.otpCode || req.body?.totpCode);
    return res.status(200).json({
      success: true,
      message: 'Đã bật Xác thực 2 lớp (2FA) gửi mã về Gmail thành công!',
      data: { twoFactorEnabled: true, twoFactorMethod: 'email', user: updatedUser }
    });
  } catch (err) {
    return res.status(err.statusCode || 400).json({
      success: false,
      message: err.message || 'Không thể kích hoạt 2FA qua Gmail'
    });
  }
};

const switchSuperAdmin2faMethodHandler = async (req, res) => {
  try {
    const admin = await PlatformAdmin.findById(req.platformAdmin._id);
    if (!admin || admin.status !== 'active') {
      return res.status(401).json({ success: false, message: 'Phiên Quản trị Tổng không hợp lệ' });
    }
    const updatedUser = await switchAdmin2faMethod(admin, String(req.body?.method || '').trim());
    return res.status(200).json({
      success: true,
      message:
        updatedUser.twoFactorMethod === 'email'
          ? 'Đã đặt phương thức 2FA mặc định là Gửi mã 6 số về Gmail'
          : 'Đã đặt phương thức 2FA mặc định là Ứng dụng Authenticator (QR)',
      data: { user: updatedUser }
    });
  } catch (err) {
    return res.status(err.statusCode || 400).json({
      success: false,
      message: err.message || 'Không thể đổi phương thức 2FA'
    });
  }
};

const disableSuperAdmin2fa = async (_req, res) => {
  return res.status(403).json({
    success: false,
    code: 'SUPERADMIN_2FA_MANDATORY',
    message:
      'Theo chính sách bảo mật hệ thống, tài khoản Admin Tổng bắt buộc duy trì Xác thực 2 lớp (2FA). Bạn có thể chuyển đổi giữa Authenticator và Email OTP thay vì tắt hẳn 2FA.'
  });
};

/**
 * Cho phép tài khoản Quản trị Tổng tự đổi mật khẩu và/hoặc tên đăng nhập.
 */
const changeSuperAdminPassword = async (req, res) => {
  try {
    const { currentPassword, newPassword, newUsername } = req.body || {};
    const settings = await getSystemSettings();
    // NOTE: Bắt buộc mật khẩu tài khoản Quản trị Tổng tối thiểu 12 ký tự theo chuẩn an toàn thông tin SaaS
    const minLen = Math.max(12, Number(settings.securityPolicy?.minPasswordLength) || 12);

    if (typeof currentPassword !== 'string' || !currentPassword) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng nhập mật khẩu hiện tại của Admin Tổng'
      });
    }
    const superAdminPwdCheck = validatePasswordPolicy(newPassword, {
      username: String(newUsername || req.platformAdmin?.username || '').trim(),
      email: req.platformAdmin?.email || '',
      minLength: minLen,
      isSuperAdmin: true
    });
    if (!superAdminPwdCheck.isValid) {
      return res.status(422).json({
        success: false,
        message: superAdminPwdCheck.message
      });
    }

    const admin = await PlatformAdmin.findById(req.platformAdmin._id);
    if (!admin || admin.status !== 'active') {
      return res.status(401).json({
        success: false,
        message: 'Không tìm thấy phiên Quản trị Tổng hợp lệ'
      });
    }

    const isMatch = await bcrypt.compare(currentPassword, admin.passwordHash);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Mật khẩu hiện tại không chính xác'
      });
    }

    if (newUsername != null && String(newUsername).trim() && String(newUsername).trim() !== admin.username) {
      const cleanNewUser = String(newUsername).trim();
      if (!/^[a-zA-Z0-9._-]{3,50}$/.test(cleanNewUser)) {
        return res.status(422).json({
          success: false,
          message: 'Tên đăng nhập mới chỉ gồm chữ không dấu, số, dấu chấm/gạch (3–50 ký tự)'
        });
      }
      const duplicate = await PlatformAdmin.exists({
        username: cleanNewUser,
        _id: { $ne: admin._id }
      });
      if (duplicate) {
        return res.status(409).json({
          success: false,
          message: `Tên đăng nhập "${cleanNewUser}" đã tồn tại`
        });
      }
      admin.username = cleanNewUser;
    }

    admin.passwordHash = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);
    admin.authVersion = (admin.authVersion || 0) + 1;
    await admin.save();

    await PlatformAuditLog.create({
      actorId: admin._id,
      actorUsername: admin.username,
      action: 'UPDATE_SUPERADMIN_CREDENTIALS',
      targetType: 'platform_admin',
      targetId: String(admin._id),
      details: { username: admin.username }
    });

    const freshToken = generatePlatformAdminToken(admin);
    return res.status(200).json({
      success: true,
      message: 'Đã cập nhật mật khẩu bảo mật cá nhân thành công',
      token: freshToken,
      user: buildSuperAdminUserDto(admin)
    });
  } catch (err) {
    logUnexpectedControllerError('Lỗi đổi mật khẩu Admin Tổng:', err);
    return res.status(500).json({
      success: false,
      message: 'Không thể cập nhật mật khẩu Admin Tổng'
    });
  }
};

/**
 * Cập nhật Hồ sơ Cá nhân của tài khoản Quản trị Tổng (Họ tên, Tên đăng nhập, Gmail cá nhân nhận mã OTP)
 * tách độc lập hoàn toàn với Đổi mật khẩu và Cấu hình chung Hệ thống.
 */
const updateSuperAdminPersonalProfile = async (req, res) => {
  try {
    const { currentPassword, username, fullName, email } = req.body || {};
    if (typeof currentPassword !== 'string' || !currentPassword) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng nhập mật khẩu hiện tại để xác nhận thay đổi hồ sơ cá nhân'
      });
    }

    const admin = await PlatformAdmin.findById(req.platformAdmin._id);
    if (!admin || admin.status !== 'active') {
      return res.status(401).json({ success: false, message: 'Phiên Quản trị Tổng không hợp lệ' });
    }

    const isMatch = await bcrypt.compare(currentPassword, admin.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Mật khẩu hiện tại không chính xác' });
    }

    if (username != null && String(username).trim() && String(username).trim() !== admin.username) {
      const cleanNewUser = String(username).trim();
      if (!/^[a-zA-Z0-9._-]{3,50}$/.test(cleanNewUser)) {
        return res.status(422).json({
          success: false,
          message: 'Tên đăng nhập chỉ gồm chữ không dấu, số, dấu chấm/gạch (3–50 ký tự)'
        });
      }
      const globalDupUser = await checkAccountIdentityConflict({
        username: cleanNewUser,
        excludePlatformAdminId: admin._id
      });
      if (globalDupUser.hasConflict) {
        return res.status(409).json({
          success: false,
          code: globalDupUser.code,
          field: 'username',
          message: globalDupUser.message
        });
      }
      admin.username = cleanNewUser;
    }

    if (fullName != null) {
      const cleanFullName = String(fullName).trim().slice(0, 120);
      if (cleanFullName.length < 2) {
        return res.status(422).json({
          success: false,
          message: 'Họ tên hiển thị phải từ 2 ký tự trở lên'
        });
      }
      admin.fullName = cleanFullName;
    }

    if (email !== undefined) {
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(422).json({
          success: false,
          message: 'Địa chỉ Gmail cá nhân chưa đúng định dạng (VD: tenban@gmail.com)'
        });
      }
      if (!cleanEmail && admin.twoFactorEnabled && admin.twoFactorMethod === 'email') {
        return res.status(422).json({
          success: false,
          message: 'Không thể xóa trống địa chỉ Gmail khi đang bật Xác thực 2 lớp qua Gmail'
        });
      }
      if (cleanEmail) {
        const globalDupEmail = await checkAccountIdentityConflict({
          email: cleanEmail,
          excludePlatformAdminId: admin._id
        });
        if (globalDupEmail.hasConflict) {
          return res.status(409).json({
            success: false,
            code: globalDupEmail.code,
            field: 'email',
            message: globalDupEmail.message
          });
        }
      }
      admin.email = cleanEmail;
    }

    await admin.save();

    await PlatformAuditLog.create({
      actorId: admin._id,
      actorUsername: admin.username,
      action: 'UPDATE_SUPERADMIN_PROFILE',
      targetType: 'platform_admin',
      targetId: String(admin._id),
      details: { username: admin.username, email: admin.email || '' }
    });

    const freshToken = generatePlatformAdminToken(admin);
    return res.status(200).json({
      success: true,
      message: 'Đã lưu thông tin tài khoản & Gmail cá nhân thành công',
      token: freshToken,
      user: buildSuperAdminUserDto(admin)
    });
  } catch (err) {
    logUnexpectedControllerError('Lỗi cập nhật hồ sơ cá nhân SuperAdmin:', err);
    return res.status(500).json({
      success: false,
      message: 'Không thể cập nhật thông tin tài khoản cá nhân'
    });
  }
};

/**
 * Trả về Dashboard Hiệu năng, Cảnh báo, Sức khỏe Hệ thống & Danh sách Trường học (có phân trang & tìm kiếm Server-side).
 */
const listAllSchoolsOverview = async (req, res) => {
  try {
    const dashboardData = await getPlatformDashboardAndSchools(req.query || {});
    return res.json({
      success: true,
      data: dashboardData
    });
  } catch (err) {
    logUnexpectedControllerError('Lỗi tải Dashboard hệ thống đa trường:', err);
    return res.status(500).json({ success: false, message: 'Không thể tải dữ liệu điều hành hệ thống trường học' });
  }
};

/**
 * Tra cứu nhanh danh sách gọn nhẹ các trường học theo từ khóa (`q`, `status`, `limit`) cho ô chọn trường khi có hàng nghìn trường.
 */
const searchSchoolsLookupHandler = async (req, res) => {
  try {
    const items = await searchPlatformSchoolsLookup(req.query || {});
    return res.json({
      success: true,
      data: items
    });
  } catch (err) {
    logUnexpectedControllerError('Lỗi tra cứu nhanh trường học:', err);
    return res.status(500).json({ success: false, message: 'Không thể tra cứu danh sách trường học' });
  }
};

/**
 * Trả về Báo cáo Tổng kết Tăng trưởng Nền tảng SaaS theo khung thời gian (`7d` | `30d` | `6m` | `12m`).
 */
const getPlatformGrowthReportHandler = async (req, res) => {
  try {
    const range = String(req.query?.range || '12m').trim();
    const includeDemo = req.query?.includeDemo === 'true' || req.query?.includeDemo === '1';
    const data = await getPlatformGrowthAnalytics({ range, includeDemo });
    return res.json({
      success: true,
      data
    });
  } catch (err) {
    logUnexpectedControllerError('Lỗi tổng hợp báo cáo tăng trưởng SaaS:', err);
    return res.status(500).json({
      success: false,
      message: 'Không thể tải báo cáo tăng trưởng nền tảng SaaS'
    });
  }
};

/**
 * Trả về Báo cáo Chi tiết 360° của một trường cụ thể cho SuperAdmin.
 */
const getSchoolDetailedReportHandler = async (req, res) => {
  try {
    const report = await getSchoolDetailedReport(req.params.id);
    return res.json({
      success: true,
      data: report
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      success: false,
      message: err.message || 'Không thể tải báo cáo chi tiết trường học'
    });
  }
};

/**
 * Đọc Cấu hình Chung Hệ thống cho SuperAdmin.
 */
const getSystemSettingsHandler = async (req, res) => {
  try {
    const settings = await getSystemSettings({ bypassCache: true });
    return res.json({
      success: true,
      data: settings
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Không thể tải cấu hình chung hệ thống'
    });
  }
};

/**
 * Lưu Cấu hình Chung Hệ thống do SuperAdmin chỉnh sửa.
 */
const updateSystemSettingsHandler = async (req, res) => {
  try {
    const updated = await updateSystemSettings(req.body || {}, req.platformAdmin);
    return res.json({
      success: true,
      message: 'Đã lưu cấu hình chung toàn hệ thống thành công',
      data: updated
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      success: false,
      message: err.message || 'Không thể lưu cấu hình chung hệ thống'
    });
  }
};

/**
 * Kiểm tra gửi thử Email từ cấu hình Máy chủ Gmail SMTP Hệ thống.
 */
const testSystemEmailHandler = async (req, res) => {
  try {
    const { recipientEmail, emailConfig } = req.body || {};
    const targetEmail = String(recipientEmail || req.platformAdmin?.email || '').trim().toLowerCase();
    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      return res.status(422).json({
        success: false,
        message: 'Vui lòng nhập địa chỉ Email nhận thử hợp lệ để kiểm tra kết nối SMTP'
      });
    }
    await sendTestSystemEmail({
      toEmail: targetEmail,
      draftConfig: emailConfig || null,
      actorUsername: req.platformAdmin?.username || 'admin'
    });
    return res.status(200).json({
      success: true,
      message: `Kết nối thành công! Đã gửi email kiểm tra tới ${targetEmail}. Vui lòng kiểm tra hộp thư đến.`
    });
  } catch (err) {
    return res.status(err.statusCode || 422).json({
      success: false,
      code: err.code,
      message: err.message || 'Gửi email kiểm tra thất bại'
    });
  }
};

/**
 * Xem Nhật ký Hoạt động & Bảo mật cấp Hệ thống (`PlatformAuditLog`).
 */
const listPlatformAuditLogsHandler = async (req, res) => {
  try {
    const result = await listPlatformAuditLogs(req.query || {});
    return res.json({
      success: true,
      data: result.items,
      pagination: result.pagination
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Không thể tải nhật ký kiểm toán hệ thống'
    });
  }
};

/**
 * Xem Nhật ký Hoạt động chi tiết của Từng Trường (`AuditLog` nội bộ trường, `TimekeepingWebhookLog` hoặc `AttendanceAuditLog`).
 */
const listSchoolOperationalLogsHandler = async (req, res) => {
  try {
    const result = await listSchoolOperationalLogs(req.query || {});
    return res.json({
      success: true,
      data: result.items,
      pagination: result.pagination
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      success: false,
      message: err.message || 'Không thể tải nhật ký hoạt động của trường'
    });
  }
};

/**
 * SuperAdmin gửi thông báo Hệ thống / Cấp phép / Kỹ thuật tới riêng 1 trường cụ thể (hoặc tất cả trường đang hoạt động).
 */
const dispatchSchoolNotificationHandler = async (req, res) => {
  try {
    const out = await dispatchPlatformNotificationToSchools(req.body || {}, req.platformAdmin);
    const targetDesc = out.targetScope === 'single'
      ? `trường ${out.schools[0]?.name} (${out.schools[0]?.code})`
      : `${out.schoolCount} trường đang hoạt động`;
    return res.status(201).json({
      success: true,
      message: `Đã gửi thông báo hệ thống tới ${out.recipientCount} tài khoản quản lý của ${targetDesc}.`,
      data: out
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      success: false,
      message: err.message || 'Không thể gửi thông báo tới trường'
    });
  }
};

/**
 * Tạo mới một Trường học kèm khởi tạo tự động 1 Tài khoản Admin riêng, danh mục Phân hiệu, Module và Hạn mức.
 */
const createSchoolWithAdmin = async (req, res) => {
  try {
    const settings = await getSystemSettings();
    const minPassLen = settings.securityPolicy?.minPasswordLength || 6;

    const {
      code,
      name,
      organizationCode = '',
      contactEmail = '',
      contactPhone = '',
      address = '',
      representativeName = '',
      subscriptionPlan = 'professional',
      licenseExpiresAt = null,
      adminUsername,
      adminPassword,
      adminFullName = '',
      adminPhone = '',
      adminEmail = '',
      initialCampuses = [],
      enabledModules,
      quotas: rawQuotas,
      saasBilling: rawSaasBilling
    } = req.body || {};

    const cleanCode = String(code || '').trim().toUpperCase();
    const cleanName = String(name || '').trim();
    const defaultSchoolAdminUser = cleanCode
      ? `admin_${cleanCode.toLowerCase().replace(/[^a-z0-9]/g, '')}`
      : 'admin_school';
    const cleanAdminUser = normalizeLoginUsername(String(adminUsername || defaultSchoolAdminUser), { stripLeadingAt: true });
    const rawAdminPassInput = typeof adminPassword === 'string' ? adminPassword.trim() : '';
    const cleanAdminPass = rawAdminPassInput || generateSecureTemporaryPassword(12);

    if (!TENANT_CODE_REGEX.test(cleanCode)) {
      return res.status(422).json({
        success: false,
        message: 'Mã trường chỉ gồm chữ in hoa, chữ số, gạch nối/dưới (3–20 ký tự, ví dụ: HOANANG-B)'
      });
    }
    if (cleanName.length < 2 || cleanName.length > 160) {
      return res.status(422).json({
        success: false,
        message: 'Tên trường phải có từ 2 đến 160 ký tự'
      });
    }
    const adminUnameValid = validateStrictUsername(cleanAdminUser);
    if (!adminUnameValid.valid) {
      return res.status(422).json({
        success: false,
        message: `Tên đăng nhập tài khoản Admin trường: ${adminUnameValid.message}`
      });
    }
    const effectiveMinLen = Math.max(10, minPassLen);
    const adminPassPolicy = validatePasswordPolicy(cleanAdminPass, {
      username: cleanAdminUser,
      email: String(adminEmail || contactEmail || ''),
      schoolCode: cleanCode,
      minLength: effectiveMinLen
    });
    if (!adminPassPolicy.isValid) {
      return res.status(422).json({
        success: false,
        message: `Mật khẩu tài khoản Admin trường: ${adminPassPolicy.message}`
      });
    }
    const cleanEmail = String(contactEmail || '').trim().toLowerCase();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(422).json({
        success: false,
        message: 'Email liên hệ của trường không đúng định dạng'
      });
    }

    const phoneCheck = validateVietnamesePhoneStrict(contactPhone || adminPhone || '', {
      allowLandlineOrHotline: true,
      fieldLabel: 'Số điện thoại liên hệ trường'
    });
    if (!phoneCheck.valid) {
      return res.status(422).json({ success: false, message: phoneCheck.message });
    }
    const adminPhoneCheck = validateVietnamesePhoneStrict(adminPhone || '', {
      fieldLabel: 'SĐT Admin trường'
    });
    if (!adminPhoneCheck.valid) {
      return res.status(422).json({ success: false, message: adminPhoneCheck.message });
    }
    const addrCheck = validateVietnameseAddress(address || '', {
      fieldLabel: 'Địa chỉ trường',
      maxLength: 300
    });
    if (!addrCheck.valid) {
      return res.status(422).json({ success: false, message: addrCheck.message });
    }
    const repCheck = validateVietnamesePersonName(representativeName || '', {
      required: false,
      fieldLabel: 'Tên người đại diện trường'
    });
    if (!repCheck.valid) {
      return res.status(422).json({ success: false, message: repCheck.message });
    }
    const adminNameCheck = validateVietnamesePersonName(adminFullName || '', {
      required: false,
      fieldLabel: 'Họ tên Admin trường'
    });
    if (!adminNameCheck.valid) {
      return res.status(422).json({ success: false, message: adminNameCheck.message });
    }

    const cleanPhone = phoneCheck.cleaned;
    const cleanAddress = addrCheck.cleaned;
    const cleanRepName = repCheck.normalized || adminNameCheck.normalized || '';
    const cleanAdminFullName = adminNameCheck.normalized || cleanRepName || `Quản trị viên ${cleanName}`;
    const validPlans = ['trial', 'standard', 'professional', 'enterprise'];
    const cleanPlan = validPlans.includes(subscriptionPlan) ? subscriptionPlan : 'professional';
    const expiryCheck = validateLicenseExpiryAgainstStartDate(licenseExpiresAt, new Date());
    if (!expiryCheck.isValid) {
      return res.status(422).json({ success: false, message: expiryCheck.message });
    }
    const safeLicenseExpires = expiryCheck.parsedDate;

    const effectiveRawQuotas =
      rawQuotas && typeof rawQuotas === 'object'
        ? rawQuotas
        : {
            maxCampuses: req.body?.maxCampuses,
            maxStudents: req.body?.maxStudents,
            maxStaff: req.body?.maxStaff
          };
    const quotas = parseQuotasInput(effectiveRawQuotas, settings.preschoolStandards);
    const cleanModules = Array.isArray(enabledModules)
      ? sanitizeEnabledModules(enabledModules, { preserveExplicitSelection: true })
      : [...ALL_ENABLED_MODULES];
    const permissionIds = await ensureAllPermissions();
    const passwordHash = await bcrypt.hash(cleanAdminPass, BCRYPT_SALT_ROUNDS);

    const defaultOpen = settings.preschoolStandards?.standardCheckInTime || '07:00';
    const defaultClose = settings.preschoolStandards?.standardCheckOutTime || '16:30';

    const seenNames = new Set();
    const seenCodes = new Set();
    const parsedCampuses = [];
    if (Array.isArray(initialCampuses)) {
      initialCampuses.forEach((item, idx) => {
        const cName = (typeof item === 'string' ? item.trim() : String(item?.name || '').trim()).slice(0, 120);
        if (!cName || seenNames.has(cName.toLowerCase())) return;
        seenNames.add(cName.toLowerCase());
        let rawCampusCode = (typeof item === 'object' && item?.code)
          ? String(item.code).trim().toUpperCase().replace(/[^A-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 16)
          : '';
        let cCode = rawCampusCode.length >= 2
          ? rawCampusCode
          : (cName.toLowerCase() === 'cơ sở chính' ? 'CS-CHINH' : `PH-${idx + 1}`);
        while (seenCodes.has(cCode)) {
          cCode = `${cCode.slice(0, 16)}-${parsedCampuses.length + 1}`;
        }
        seenCodes.add(cCode);
        parsedCampuses.push({
          code: cCode,
          name: cName,
          address: (typeof item === 'object' && item?.address) ? String(item.address).trim().slice(0, 300) : (idx === 0 ? cleanAddress : ''),
          phone: (typeof item === 'object' && item?.phone) ? String(item.phone).trim().slice(0, 20) : (idx === 0 ? cleanPhone : ''),
          managerName: (typeof item === 'object' && item?.managerName) ? String(item.managerName).trim().slice(0, 120) : (idx === 0 ? cleanRepName : ''),
          openTime: defaultOpen,
          closeTime: defaultClose,
          maxClassrooms: 20,
          notes: '',
          isActive: true
        });
      });
    }

    if (!parsedCampuses.length) {
      parsedCampuses.push({
        code: 'CS-CHINH',
        name: 'Cơ sở chính',
        address: cleanAddress,
        phone: cleanPhone,
        managerName: cleanRepName,
        openTime: defaultOpen,
        closeTime: defaultClose,
        maxClassrooms: 20,
        notes: '',
        isActive: true
      });
    }

    if (rawQuotas?.maxCampuses == null && parsedCampuses.length > quotas.maxCampuses) {
      quotas.maxCampuses = parsedCampuses.length;
    }
    if (parsedCampuses.length > quotas.maxCampuses) {
      return res.status(422).json({
        success: false,
        message: `Số đơn vị ban đầu (${parsedCampuses.length}) vượt quá hạn mức tối đa đã cấp (${quotas.maxCampuses})`
      });
    }

    const cleanAdminEmailPre = normalizeAccountEmail(adminEmail || cleanEmail || '');
    const cleanAdminPhonePre = adminPhoneCheck.cleaned || cleanPhone || '';
    const preCreateAdminConflict = await checkStaffGlobalIdentityConflict({
      username: cleanAdminUser,
      email: cleanAdminEmailPre,
      staffPhone: cleanAdminPhonePre
    });
    if (preCreateAdminConflict.hasConflict) {
      return res.status(409).json({
        success: false,
        code: preCreateAdminConflict.code,
        field: preCreateAdminConflict.field,
        message: preCreateAdminConflict.message
      });
    }

    const { createdSchool, createdAdmin } = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : undefined;
      const existing = await Tenant.findOne({ code: cleanCode }).session(session);
      if (existing) {
        throw Object.assign(new Error(`Mã trường "${cleanCode}" đã tồn tại trên hệ thống`), { statusCode: 409 });
      }

      const cleanAdminEmail = normalizeAccountEmail(adminEmail || cleanEmail || '');
      const txAdminConflict = await checkStaffGlobalIdentityConflict({
        username: cleanAdminUser,
        email: cleanAdminEmail,
        staffPhone: cleanAdminPhonePre,
        session
      });
      if (txAdminConflict.hasConflict) {
        throw Object.assign(new Error(txAdminConflict.message), {
          statusCode: 409,
          code: txAdminConflict.code,
          field: txAdminConflict.field
        });
      }

      const [tenant] = await Tenant.create(
        [
          {
            code: cleanCode,
            name: normalizeVietnameseSchoolName(cleanName),
            isDemoTenant: Boolean(req.body?.isDemoTenant),
            organizationCode: String(organizationCode || '').trim().toUpperCase().slice(0, 40),
            contactEmail: cleanEmail,
            contactPhone: cleanPhone,
            address: cleanAddress,
            representativeName: cleanRepName,
            subscriptionPlan: cleanPlan,
            licenseExpiresAt: safeLicenseExpires,
            campuses: parsedCampuses,
            enabledModules: cleanModules,
            quotas,
            saasBilling: parseSaasBillingInput(rawSaasBilling),
            config: { moduleGateConfigured: true },
            status: 'active',
            authVersion: 0
          }
        ],
        sessionOpt
      );

      const requireFirstLoginPwdChange = Boolean(req.body?.requirePasswordChangeOnFirstLogin);
      const [schoolAdmin] = await User.create(
        [
          {
            tenantId: tenant._id,
            username: cleanAdminUser,
            passwordHash,
            role: 'admin',
            permissions: permissionIds,
            profile: {
              fullName: cleanAdminFullName,
              phone: adminPhoneCheck.cleaned || cleanPhone || '',
              email: cleanAdminEmail
            },
            ...(requireFirstLoginPwdChange
              ? {
                  handoverSlip: {
                    issueType: 'new_account',
                    issuedAt: new Date(),
                    passwordChangedByUser: false
                  },
                  securitySettings: {
                    mustChangePassword: true
                  }
                }
              : {}),
            status: 'active',
            authVersion: 0
          }
        ],
        sessionOpt
      );

      await PlatformAuditLog.create(
        [
          {
            actorId: req.platformAdmin._id,
            actorUsername: req.platformAdmin.username,
            action: 'CREATE_SCHOOL_WITH_ADMIN',
            targetType: 'tenant',
            targetId: String(tenant._id),
            details: {
              code: tenant.code,
              name: tenant.name,
              adminUsername: schoolAdmin.username,
              campusCount: parsedCampuses.length,
              enabledModulesCount: cleanModules.length,
              quotas
            }
          }
        ],
        sessionOpt
      );

      return { createdSchool: tenant, createdAdmin: schoolAdmin };
    });

    invalidatePlatformDashboardCache();

    return res.status(201).json({
      success: true,
      message: `Đã tạo trường "${cleanName}" (${cleanCode}) kèm tài khoản quản trị riêng @${cleanAdminUser}`,
      data: {
        school: createdSchool,
        adminAccount: {
          _id: createdAdmin._id,
          username: createdAdmin.username,
          fullName: createdAdmin.profile?.fullName
        }
      }
    });
  } catch (err) {
    logUnexpectedControllerError('Lỗi tạo trường học mới:', err);
    if (err.code === 11000) {
      return res.status(409).json({ success: false, message: 'Mã trường hoặc tài khoản quản trị bị trùng lặp' });
    }
    return res.status(err.statusCode || 500).json({
      success: false,
      ...(err.code ? { code: err.code } : {}),
      ...(err.field ? { field: err.field } : {}),
      message: err.message || 'Không thể tạo trường học mới'
    });
  }
};

/**
 * Cập nhật thông tin cấp Trường, Trạng thái, Gói Module, Hạn mức & Tài khoản Admin riêng của trường.
 */
const updateSchoolAndAdmin = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'ID trường học không hợp lệ' });
    }

    const settings = await getSystemSettings();
    const minPassLen = settings.securityPolicy?.minPasswordLength || 6;

    const {
      name,
      organizationCode,
      contactEmail,
      contactPhone,
      address,
      representativeName,
      subscriptionPlan,
      licenseExpiresAt,
      isDemoTenant,
      status,
      suspendedReason,
      adminUsername,
      adminFullName,
      adminPhone,
      adminEmail,
      newAdminPassword,
      enabledModules,
      quotas: rawQuotas,
      saasBilling: rawSaasBilling
    } = req.body || {};

    const resultData = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : undefined;
      const tenant = await Tenant.findById(id).session(session);
      if (!tenant) throw Object.assign(new Error('Không tìm thấy trường học'), { statusCode: 404 });

      // Ghi nhận trạng thái trước khi cập nhật để lưu diff chi tiết vào PlatformAuditLog (Q-06)
      const beforeSnapshot = {
        name: tenant.name,
        status: tenant.status,
        isDemoTenant: Boolean(tenant.isDemoTenant),
        subscriptionPlan: tenant.subscriptionPlan,
        licenseExpiresAt: tenant.licenseExpiresAt ? new Date(tenant.licenseExpiresAt).toISOString().slice(0, 10) : null,
        maxCampuses: tenant.quotas?.maxCampuses ?? null,
        maxStudents: tenant.quotas?.maxStudents ?? null,
        maxStaff: tenant.quotas?.maxStaff ?? null,
        enabledModulesCount: Array.isArray(tenant.enabledModules) ? tenant.enabledModules.length : 0
      };

      if (name != null) {
        const cleanName = normalizeVietnameseSchoolName(String(name).trim());
        if (cleanName.length < 2) throw Object.assign(new Error('Tên trường tối thiểu 2 ký tự'), { statusCode: 422 });
        tenant.name = cleanName;
      }
      if (isDemoTenant !== undefined) {
        tenant.isDemoTenant = Boolean(isDemoTenant);
      }
      if (organizationCode != null) {
        tenant.organizationCode = String(organizationCode).trim().toUpperCase().slice(0, 40);
      }
      if (contactEmail != null) {
        const cleanEmail = String(contactEmail).trim().toLowerCase();
        if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          throw Object.assign(new Error('Email liên hệ của trường không đúng định dạng'), { statusCode: 422 });
        }
        tenant.contactEmail = cleanEmail;
      }
      if (contactPhone != null) {
        const phoneCheck = validateVietnamesePhoneStrict(contactPhone, {
          allowLandlineOrHotline: true,
          fieldLabel: 'Số điện thoại liên hệ trường'
        });
        if (!phoneCheck.valid) {
          throw Object.assign(new Error(phoneCheck.message), { statusCode: 422 });
        }
        tenant.contactPhone = phoneCheck.cleaned;
        if (Array.isArray(tenant.campuses) && tenant.campuses[0] && !tenant.campuses[0].phone) {
          tenant.campuses[0].phone = tenant.contactPhone;
        }
      }
      if (address != null) {
        const addrCheck = validateVietnameseAddress(address, {
          fieldLabel: 'Địa chỉ trường',
          maxLength: 300
        });
        if (!addrCheck.valid) {
          throw Object.assign(new Error(addrCheck.message), { statusCode: 422 });
        }
        tenant.address = addrCheck.cleaned;
        if (Array.isArray(tenant.campuses) && tenant.campuses[0] && !tenant.campuses[0].address) {
          tenant.campuses[0].address = tenant.address;
        }
      }
      if (representativeName != null) {
        const repCheck = validateVietnamesePersonName(representativeName, {
          required: false,
          fieldLabel: 'Tên người đại diện trường'
        });
        if (!repCheck.valid) {
          throw Object.assign(new Error(repCheck.message), { statusCode: 422 });
        }
        tenant.representativeName = repCheck.normalized;
        if (Array.isArray(tenant.campuses) && tenant.campuses[0] && !tenant.campuses[0].managerName) {
          tenant.campuses[0].managerName = tenant.representativeName;
        }
      }
      if (subscriptionPlan != null && ['trial', 'standard', 'professional', 'enterprise'].includes(subscriptionPlan)) {
        tenant.subscriptionPlan = subscriptionPlan;
      }
      if (licenseExpiresAt !== undefined) {
        if (!licenseExpiresAt) {
          tenant.licenseExpiresAt = null;
        } else {
          const expiryCheck = validateLicenseExpiryAgainstStartDate(
            licenseExpiresAt,
            tenant.createdAt || new Date()
          );
          if (!expiryCheck.isValid) {
            throw Object.assign(new Error(expiryCheck.message), { statusCode: 422 });
          }
          tenant.licenseExpiresAt = expiryCheck.parsedDate;
        }
      }
      if (status != null) {
        if (!['active', 'suspended', 'terminated'].includes(status)) {
          throw Object.assign(new Error('Trạng thái trường không hợp lệ'), { statusCode: 422 });
        }
        const cleanSuspendReason = suspendedReason != null ? String(suspendedReason).trim().slice(0, 300) : '';
        if (tenant.status !== status) {
          if (status === 'suspended' && cleanSuspendReason.length < 5) {
            throw Object.assign(
              new Error('Vui lòng nhập lý do tạm ngưng trường học (tối thiểu 5 ký tự) để lưu nhật ký kiểm toán'),
              { statusCode: 422 }
            );
          }
          tenant.status = status;
          tenant.authVersion = (tenant.authVersion || 0) + 1;
          if (status === 'suspended') {
            tenant.suspendedReason = cleanSuspendReason;
            tenant.suspendedAt = new Date();
            tenant.suspendedBy = req.platformAdmin?.username || 'admin';
          } else if (status === 'active') {
            tenant.suspendedReason = '';
            tenant.suspendedAt = null;
            tenant.suspendedBy = '';
          }
        } else if (status === 'suspended' && cleanSuspendReason.length >= 5) {
          tenant.suspendedReason = cleanSuspendReason;
        }
      }
      if (Array.isArray(enabledModules)) {
        tenant.enabledModules = sanitizeEnabledModules(enabledModules, { preserveExplicitSelection: true });
        tenant.config = { ...(tenant.config || {}), moduleGateConfigured: true };
        tenant.markModified('config');
      }
      if ((rawQuotas && typeof rawQuotas === 'object') || req.body?.maxCampuses != null) {
        const requestedMaxCampuses = rawQuotas?.maxCampuses ?? req.body?.maxCampuses ?? tenant.quotas?.maxCampuses;
        const requestedMaxStudents = rawQuotas?.maxStudents ?? req.body?.maxStudents ?? tenant.quotas?.maxStudents;
        const requestedMaxStaff = rawQuotas?.maxStaff ?? req.body?.maxStaff ?? tenant.quotas?.maxStaff;

        // NOTE: Chỉ đếm phân hiệu ĐANG HOẠT ĐỘNG (không tính phân hiệu bị khóa / trường tự ngưng).
        // Muốn giảm hạn mức thấp hơn => khóa bớt phân hiệu tại tab "Phân hiệu" trước.
        const currentCampusCount = countActiveCampuses(tenant);
        if (Number(requestedMaxCampuses) < currentCampusCount) {
          const activeNames = (tenant.campuses || []).filter(isCampusActive).map((c) => c.name).join(', ');
          throw Object.assign(
            new Error(
              `Trường đang có ${currentCampusCount} phân hiệu hoạt động (${activeNames}). Để giảm còn ${requestedMaxCampuses}, hãy khóa bớt ${currentCampusCount - Number(requestedMaxCampuses)} phân hiệu tại tab "Phân hiệu" trước khi lưu.`
            ),
            { statusCode: 422, code: 'CAMPUS_QUOTA_BELOW_ACTIVE' }
          );
        }

        // Chặn hạ hạn mức học sinh / nhân sự thấp hơn quy mô thực tế đang hoạt động của trường (T-03)
        const [currentActiveStudents, currentActiveStaff] = await Promise.all([
          Student.countDocuments({
            tenantId: tenant._id,
            status: { $nin: ['withdrawn', 'graduated'] }
          }).session(session),
          Employee.countDocuments({
            tenantId: tenant._id,
            status: 'active'
          }).session(session)
        ]);

        if (Number.isFinite(Number(requestedMaxStudents)) && Number(requestedMaxStudents) < currentActiveStudents) {
          throw Object.assign(
            new Error(
              `Không thể hạ hạn mức học sinh (${requestedMaxStudents}) thấp hơn số học sinh đang theo học hiện tại (${currentActiveStudents})`
            ),
            { statusCode: 422 }
          );
        }
        if (Number.isFinite(Number(requestedMaxStaff)) && Number(requestedMaxStaff) < currentActiveStaff) {
          throw Object.assign(
            new Error(
              `Không thể hạ hạn mức nhân sự (${requestedMaxStaff}) thấp hơn số hồ sơ nhân sự đang làm việc hiện tại (${currentActiveStaff})`
            ),
            { statusCode: 422 }
          );
        }

        const mergedQuotas = parseQuotasInput(
          {
            maxCampuses: requestedMaxCampuses,
            maxStudents: requestedMaxStudents,
            maxStaff: requestedMaxStaff
          },
          settings.preschoolStandards
        );
        tenant.quotas = mergedQuotas;
      }
      if (rawSaasBilling && typeof rawSaasBilling === 'object') {
        tenant.saasBilling = parseSaasBillingInput(rawSaasBilling, tenant.saasBilling?.toObject?.() || tenant.saasBilling || {});
      }
      await tenant.save(sessionOpt);

      const cleanNextAdminUser = adminUsername != null ? String(adminUsername).trim() : '';
      const cleanNewPass = newAdminPassword != null ? String(newAdminPassword).trim() : '';
      const effectiveAdminMinPass = Math.max(10, minPassLen);

      if (cleanNextAdminUser) {
        const nextAdmUnameValid = validateStrictUsername(cleanNextAdminUser);
        if (!nextAdmUnameValid.valid) {
          throw Object.assign(new Error(nextAdmUnameValid.message), { statusCode: 422, field: 'username' });
        }
      }

      const desiredAdminEmailRaw = adminEmail !== undefined ? adminEmail : contactEmail;
      const cleanAdminEmail = desiredAdminEmailRaw != null ? String(desiredAdminEmailRaw).trim().toLowerCase() : null;

      if (cleanNextAdminUser || cleanNewPass || adminFullName != null || adminPhone != null || cleanAdminEmail != null) {
        const adminUser = await User.findOne({ tenantId: tenant._id, role: 'admin' }).sort({ createdAt: 1 }).session(session);
        if (adminUser) {
          if (cleanNextAdminUser && cleanNextAdminUser !== adminUser.username) {
            const dup = await checkStaffGlobalIdentityConflict({
              tenantFilter: { tenantId: tenant._id },
              username: cleanNextAdminUser,
              excludeUserId: adminUser._id,
              session
            });
            if (dup.hasConflict) {
              throw Object.assign(new Error(dup.message), { statusCode: 409, code: dup.code, field: dup.field });
            }
            adminUser.username = cleanNextAdminUser;
            adminUser.authVersion = (adminUser.authVersion || 0) + 1;
          }
          if (cleanAdminEmail !== null && (adminEmail !== undefined || !adminUser.profile?.email)) {
            if (cleanAdminEmail) {
              const emailDup = await checkStaffGlobalIdentityConflict({
                tenantFilter: { tenantId: tenant._id },
                email: cleanAdminEmail,
                excludeUserId: adminUser._id,
                session
              });
              if (emailDup.hasConflict) {
                if (adminEmail !== undefined) {
                  throw Object.assign(new Error(emailDup.message), { statusCode: 409, code: emailDup.code, field: emailDup.field });
                }
              } else {
                adminUser.profile.email = cleanAdminEmail;
              }
            }
          }
          if (adminFullName != null && String(adminFullName).trim()) {
            const adminNameCheck = validateVietnamesePersonName(adminFullName, {
              fieldLabel: 'Họ tên Admin trường'
            });
            if (!adminNameCheck.valid) {
              throw Object.assign(new Error(adminNameCheck.message), { statusCode: 422 });
            }
            adminUser.profile.fullName = adminNameCheck.normalized;
          }
          if (adminPhone != null) {
            const adminPhoneCheck = validateVietnamesePhoneStrict(adminPhone, {
              fieldLabel: 'SĐT Admin trường'
            });
            if (!adminPhoneCheck.valid) {
              throw Object.assign(new Error(adminPhoneCheck.message), { statusCode: 422 });
            }
            if (adminPhoneCheck.cleaned) {
              const phoneDup = await checkStaffGlobalIdentityConflict({
                tenantFilter: { tenantId: tenant._id },
                staffPhone: adminPhoneCheck.cleaned,
                excludeUserId: adminUser._id,
                session
              });
              if (phoneDup.hasConflict) {
                throw Object.assign(new Error(phoneDup.message), { statusCode: 409, code: phoneDup.code, field: phoneDup.field });
              }
            }
            adminUser.profile.phone = adminPhoneCheck.cleaned;
          }
          if (cleanNewPass) {
            const updAdminPassPolicy = validatePasswordPolicy(cleanNewPass, {
              username: adminUser.username,
              email: adminUser.profile?.email || '',
              minLength: effectiveAdminMinPass
            });
            if (!updAdminPassPolicy.isValid) {
              throw Object.assign(new Error(updAdminPassPolicy.message), { statusCode: 422, field: 'password' });
            }
            adminUser.passwordHash = await bcrypt.hash(cleanNewPass, BCRYPT_SALT_ROUNDS);
            adminUser.status = 'active';
            adminUser.authVersion = (adminUser.authVersion || 0) + 1;
          }
          await adminUser.save(sessionOpt);
        } else if (cleanNewPass) {
          const defaultFallbackAdmin = `admin_${String(tenant.code || 'school').toLowerCase().replace(/[^a-z0-9]/g, '')}`;
          const targetUsername = cleanNextAdminUser || (await suggestGloballyAvailableUsername(defaultFallbackAdmin, { session }));
          const newAdmPassPolicy = validatePasswordPolicy(cleanNewPass, {
            username: targetUsername,
            minLength: effectiveAdminMinPass
          });
          if (!newAdmPassPolicy.isValid) {
            throw Object.assign(new Error(newAdmPassPolicy.message), { statusCode: 422, field: 'password' });
          }
          const dup = await checkStaffGlobalIdentityConflict({ username: targetUsername, session });
          if (dup.hasConflict) {
            throw Object.assign(new Error(dup.message), { statusCode: 409, code: dup.code, field: dup.field });
          }
          const permissionIds = await ensureAllPermissions();
          const passwordHash = await bcrypt.hash(cleanNewPass, BCRYPT_SALT_ROUNDS);
          await User.create(
            [
              {
                tenantId: tenant._id,
                username: targetUsername,
                passwordHash,
                role: 'admin',
                permissions: permissionIds,
                profile: { fullName: `Quản trị viên ${tenant.name}` },
                status: 'active',
                authVersion: 0
              }
            ],
            sessionOpt
          );
        }
      }

      // Tổng hợp danh sách các trường thực sự thay đổi để lưu Audit Diff rõ ràng (Q-06)
      const afterSnapshot = {
        name: tenant.name,
        status: tenant.status,
        subscriptionPlan: tenant.subscriptionPlan,
        licenseExpiresAt: tenant.licenseExpiresAt ? new Date(tenant.licenseExpiresAt).toISOString().slice(0, 10) : null,
        maxCampuses: tenant.quotas?.maxCampuses ?? null,
        maxStudents: tenant.quotas?.maxStudents ?? null,
        maxStaff: tenant.quotas?.maxStaff ?? null,
        enabledModulesCount: Array.isArray(tenant.enabledModules) ? tenant.enabledModules.length : 0
      };
      const fieldLabels = {
        name: 'Tên trường',
        status: 'Trạng thái',
        subscriptionPlan: 'Gói bản quyền',
        licenseExpiresAt: 'Thời hạn bản quyền',
        maxCampuses: 'Hạn mức phân hiệu',
        maxStudents: 'Hạn mức học sinh',
        maxStaff: 'Hạn mức nhân sự',
        enabledModulesCount: 'Số phân hệ bật'
      };
      const changes = Object.keys(fieldLabels)
        .filter((k) => beforeSnapshot[k] !== afterSnapshot[k])
        .map((k) => ({
          field: k,
          label: fieldLabels[k],
          before: beforeSnapshot[k],
          after: afterSnapshot[k]
        }));
      if (cleanNewPass) {
        changes.push({ field: 'adminPassword', label: 'Mật khẩu Admin trường', before: '***', after: 'Đã đặt lại' });
      }

      await PlatformAuditLog.create(
        [
          {
            actorId: req.platformAdmin._id,
            actorUsername: req.platformAdmin.username,
            action: 'UPDATE_SCHOOL_CONFIG',
            targetType: 'tenant',
            targetId: String(tenant._id),
            details: {
              code: tenant.code,
              status: tenant.status,
              enabledModulesCount: tenant.enabledModules?.length,
              quotas: tenant.quotas,
              passwordReset: Boolean(cleanNewPass),
              changes
            }
          }
        ],
        sessionOpt
      );

      return tenant;
    });

    invalidatePlatformDashboardCache();

    return res.json({
      success: true,
      message: 'Đã cập nhật cấu hình trường học & phân hệ thành công',
      data: resultData
    });
  } catch (err) {
    logUnexpectedControllerError('Lỗi cập nhật trường học:', err);
    if (err.code === 11000) {
      return res.status(409).json({ success: false, message: 'Tên đăng nhập quản trị trường bị trùng lặp' });
    }
    return res.status(err.statusCode || 500).json({
      success: false,
      message: err.message || 'Không thể cập nhật thông tin trường học'
    });
  }
};

/**
 * Cho phép Quản trị Tổng chuyển ngữ cảnh vào điều hành trực tiếp một trường cụ thể khi cần hỗ trợ.
 */
const enterSchoolWorkspace = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'ID trường học không hợp lệ' });
    }

    const tenant = await Tenant.findById(id);
    if (!tenant) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy trường học' });
    }
    if (tenant.status !== 'active') {
      return res.status(403).json({
        success: false,
        message: 'Trường học đang tạm ngưng hoạt động. Vui lòng kích hoạt lại trường trước khi truy cập.'
      });
    }

    let schoolAdmin = await User.findOne({ tenantId: tenant._id, role: 'admin', status: 'active' }).sort({ createdAt: 1 });
    if (!schoolAdmin) {
      const inactiveAdmin = await User.findOne({ tenantId: tenant._id, role: 'admin' }).sort({ createdAt: 1 });
      if (inactiveAdmin) {
        inactiveAdmin.status = 'active';
        await inactiveAdmin.save();
        schoolAdmin = inactiveAdmin;
      } else {
        const permissionIds = await ensureAllPermissions();
        const defaultHash = await bcrypt.hash('123456', BCRYPT_SALT_ROUNDS);
        const fallbackUsername = await suggestGloballyAvailableUsername(
          `admin_${String(tenant.code || 'school').toLowerCase().replace(/[^a-z0-9]/g, '')}`
        );
        schoolAdmin = await User.create({
          tenantId: tenant._id,
          username: fallbackUsername,
          passwordHash: defaultHash,
          role: 'admin',
          permissions: permissionIds,
          profile: { fullName: `Quản trị viên ${tenant.name}` },
          status: 'active',
          authVersion: 0
        });
      }
    }

    const rawSupportReason = String(req.body?.supportReason || req.body?.reason || '').trim();
    if (rawSupportReason.length < 6) {
      return res.status(422).json({
        success: false,
        code: 'SUPPORT_REASON_REQUIRED',
        message: 'Vui lòng nhập lý do hỗ trợ kỹ thuật cụ thể (tối thiểu 6 ký tự) để lưu Nhật ký Kiểm toán.'
      });
    }
    const supportReason = rawSupportReason.slice(0, 300);

    const schoolToken = generateSchoolUserToken(schoolAdmin, tenant, '4h', {
      isVendorSupport: true,
      vendorUsername: req.platformAdmin.username,
      supportReason
    });
    // NOTE: Ghi nhận đầy đủ lý do hỗ trợ (supportReason) vào cả Nhật ký Nền tảng lẫn Nhật ký Trường học
    // phục vụ đối soát pháp lý vai trò Bên Xử lý Dữ liệu theo Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 & Nghị định 356/2025/NĐ-CP
    await Promise.all([
      PlatformAuditLog.create({
        actorId: req.platformAdmin._id,
        actorUsername: req.platformAdmin.username,
        action: 'ENTER_SCHOOL_WORKSPACE',
        targetType: 'tenant',
        targetId: String(tenant._id),
        details: {
          code: tenant.code,
          asSchoolAdmin: schoolAdmin.username,
          supportReason
        }
      }),
      AuditLog.create({
        tenantId: tenant._id,
        actorId: schoolAdmin._id,
        actorUsername: `SuperAdmin @${req.platformAdmin.username}`,
        actorName: `SuperAdmin @${req.platformAdmin.username} (Phiên hỗ trợ)`,
        actorRole: 'superadmin_support',
        action: 'SUPERADMIN_SUPPORT_SESSION_STARTED',
        targetType: 'Tenant',
        targetId: tenant._id,
        before: {},
        after: {
          supportSessionBy: `SuperAdmin @${req.platformAdmin.username}`,
          schoolCode: tenant.code,
          expiresIn: '4h'
        },
        reason: `Phiên hỗ trợ kỹ thuật của SuperAdmin @${req.platformAdmin.username}: ${supportReason}`
      })
    ]);

    const resolvedModules = tenant.config?.moduleGateConfigured
      ? sanitizeEnabledModules(tenant.enabledModules)
      : [...ALL_ENABLED_MODULES];

    return res.json({
      success: true,
      message: `Đang chuyển vào không gian cấu hình & bàn giao của ${tenant.name}`,
      token: schoolToken,
      tenant: {
        _id: tenant._id,
        id: tenant._id,
        code: tenant.code,
        name: tenant.name,
        status: tenant.status,
        enabledModules: resolvedModules,
        moduleGateConfigured: Boolean(tenant.config?.moduleGateConfigured),
        campuses: Array.isArray(tenant.campuses) ? tenant.campuses : [],
        quotas: tenant.quotas || { maxCampuses: 10, maxStudents: 800, maxStaff: 200 }
      },
      user: {
        _id: schoolAdmin._id,
        username: schoolAdmin.username,
        role: schoolAdmin.role,
        profile: schoolAdmin.profile,
        tenantId: tenant._id,
        schoolCode: tenant.code,
        isVendorSupport: true,
        vendorUsername: req.platformAdmin.username
      }
    });
  } catch (err) {
    logUnexpectedControllerError('Lỗi truy cập không gian trường:', err);
    return res.status(500).json({ success: false, message: 'Không thể chuyển vào quản lý trường học này' });
  }
};

/**
 * Xem danh sách toàn bộ Tài khoản thuộc phạm vi 1 trường cụ thể (`tenantId`) để SuperAdmin quản lý & hỗ trợ.
 */
const listSchoolAccountsHandler = async (req, res) => {
  try {
    const result = await listSchoolAccountsForSuperAdmin(req.params.id, req.query || {});
    return res.status(200).json({
      success: true,
      data: result
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      success: false,
      message: err.message || 'Không thể tải danh sách tài khoản của trường'
    });
  }
};

/**
 * SuperAdmin cấp mới Tài khoản Admin riêng (hoặc tài khoản nhân sự hỗ trợ) cho 1 trường cụ thể.
 */
const createSchoolAccountHandler = async (req, res) => {
  try {
    const created = await createSchoolAccountBySuperAdmin(req.params.id, req.body || {}, req.platformAdmin);
    return res.status(201).json({
      success: true,
      message: `Đã cấp tài khoản @${created.account.username} cho trường ${created.school.code}`,
      data: created
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'Tên đăng nhập đã tồn tại trong phạm vi trường này'
      });
    }
    return res.status(err.statusCode || 500).json({
      success: false,
      ...(err.code ? { code: err.code } : {}),
      ...(err.field ? { field: err.field } : {}),
      message: err.message || 'Không thể tạo tài khoản mới cho trường'
    });
  }
};

/**
 * Kiểm tra trực tiếp thời gian thực tính duy nhất của `username` và `email` trên TOÀN BỘ HỆ THỐNG cho SuperAdmin.
 */
const checkPlatformAccountAvailabilityHandler = async (req, res) => {
  try {
    const rawUsername = typeof req.query?.username === 'string' ? req.query.username : '';
    const rawEmail = typeof req.query?.email === 'string' ? req.query.email : '';
    const rawPhone = typeof req.query?.phone === 'string' ? req.query.phone : '';
    const role = typeof req.query?.role === 'string' ? req.query.role.trim() : '';
    const excludeUserId =
      typeof req.query?.excludeUserId === 'string' && mongoose.isValidObjectId(req.query.excludeUserId)
        ? req.query.excludeUserId
        : null;

    const cleanUsername = normalizeLoginUsername(rawUsername, { stripLeadingAt: true });
    const cleanEmail = normalizeAccountEmail(rawEmail);
    const strictUname = cleanUsername ? validateStrictUsername(cleanUsername) : { valid: true, message: '' };
    const usernameFormatValid = !cleanUsername || strictUname.valid;
    const emailFormatValid = !cleanEmail || (cleanEmail.length <= 254 && EMAIL_PATTERN.test(cleanEmail));

    const [uCheck, eCheck, pCheck] = await Promise.all([
      cleanUsername && usernameFormatValid
        ? checkStaffGlobalIdentityConflict({ username: cleanUsername, excludeUserId })
        : Promise.resolve({ hasConflict: false, message: '' }),
      cleanEmail && emailFormatValid
        ? checkStaffGlobalIdentityConflict({ email: cleanEmail, excludeUserId })
        : Promise.resolve({ hasConflict: false, message: '' }),
      role === 'parent'
        ? Promise.resolve({ value: rawPhone, checked: false, validFormat: true, available: true, message: '' })
        : checkStaffPhoneLiveAvailability({ rawPhone, excludeUserId })
    ]);

    const suggestedUsername =
      cleanUsername && usernameFormatValid && uCheck.hasConflict
        ? await suggestGloballyAvailableUsername(cleanUsername)
        : '';

    return res.status(200).json({
      success: true,
      data: {
        username: {
          value: cleanUsername,
          checked: Boolean(cleanUsername),
          validFormat: usernameFormatValid,
          available: usernameFormatValid && !uCheck.hasConflict,
          suggestedUsername,
          message: !cleanUsername
            ? ''
            : !usernameFormatValid
              ? strictUname.message
              : uCheck.hasConflict
                ? uCheck.message
                : 'Tên tài khoản hợp lệ, duy nhất trên toàn hệ thống'
        },
        email: {
          value: cleanEmail,
          checked: Boolean(cleanEmail),
          validFormat: emailFormatValid,
          available: emailFormatValid && !eCheck.hasConflict,
          message: !cleanEmail
            ? ''
            : !emailFormatValid
              ? 'Địa chỉ Email chưa đúng định dạng'
              : eCheck.hasConflict
                ? eCheck.message
                : 'Email hợp lệ, chưa có trên hệ thống'
        },
        phone: pCheck
      }
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Không thể kiểm tra trạng thái tài khoản' });
  }
};

/**
 * SuperAdmin quét toàn bộ hệ thống để phát hiện tài khoản/nhân sự đang bị trùng `username`, `email` hoặc `SĐT nhân sự` giữa các trường.
 */
const listCrossSchoolDuplicateAccountsHandler = async (_req, res) => {
  try {
    const report = await scanCrossSchoolAccountDuplicates();
    return res.status(200).json({
      success: true,
      data: report
    });
  } catch (err) {
    logUnexpectedControllerError('Lỗi quét tài khoản trùng liên trường:', err);
    return res.status(500).json({
      success: false,
      message: 'Không thể quét danh sách tài khoản trùng giữa các trường'
    });
  }
};

/**
 * SuperAdmin tách tự động các `username` bị trùng giữa các trường (`dryRun: true` để xem trước, `dryRun: false` để thực thi).
 */
const separateCrossSchoolDuplicateAccountsHandler = async (req, res) => {
  try {
    const dryRun = req.body?.dryRun !== false && req.body?.dryRun !== 'false';
    const result = await separateCrossSchoolDuplicateUsernames({
      dryRun,
      actor: req.platformAdmin || null
    });
    return res.status(200).json({
      success: true,
      message: dryRun
        ? `Chạy thử (dry-run): phát hiện ${result.counts.totalRenameProposals} tài khoản trùng tên đăng nhập cần tách.`
        : `Đã tách thành công ${result.appliedCount} tài khoản trùng tên đăng nhập giữa các trường.`,
      data: result
    });
  } catch (err) {
    logUnexpectedControllerError('Lỗi tách tài khoản trùng liên trường:', err);
    return res.status(err.statusCode || 500).json({
      success: false,
      message: err.message || 'Không thể tách tài khoản trùng liên trường'
    });
  }
};

/**
 * SuperAdmin cập nhật thông tin, đổi mật khẩu hoặc khóa/mở khóa 1 tài khoản thuộc trường.
 */
const updateSchoolAccountHandler = async (req, res) => {
  try {
    const updated = await updateSchoolAccountBySuperAdmin(
      req.params.id,
      req.params.accountId,
      req.body || {},
      req.platformAdmin
    );
    return res.status(200).json({
      success: true,
      message: `Đã cập nhật tài khoản @${updated.account.username} của trường ${updated.school.code}`,
      data: updated
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'Tên đăng nhập đã bị trùng trong phạm vi trường này'
      });
    }
    return res.status(err.statusCode || 500).json({
      success: false,
      ...(err.code ? { code: err.code } : {}),
      ...(err.field ? { field: err.field } : {}),
      message: err.message || 'Không thể cập nhật tài khoản của trường'
    });
  }
};

/**
 * Tạm ngưng hoặc Kích hoạt mở lại hoạt động của một Trường học độc lập (`SA-06`).
 * Khi chuyển sang `suspended`:
 * - Bắt buộc có `reason` tối thiểu 5 ký tự để đảm bảo kiểm toán minh bạch.
 * - Tăng `tenant.authVersion` để thu hồi ngay lập tức toàn bộ phiên JWT đang mở của mọi tài khoản thuộc trường đó.
 */
const toggleSchoolStatusHandler = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'ID trường học không hợp lệ' });
    }

    const nextStatus = String(req.body?.status || '').trim();
    const cleanReason = String(req.body?.reason || '').trim().slice(0, 300);

    if (!['active', 'suspended'].includes(nextStatus)) {
      return res.status(422).json({
        success: false,
        message: 'Trạng thái cập nhật chỉ nhận "active" (Hoạt động) hoặc "suspended" (Tạm ngưng)'
      });
    }

    if (nextStatus === 'suspended' && cleanReason.length < 5) {
      return res.status(422).json({
        success: false,
        message: 'Vui lòng nhập lý do tạm ngưng trường học (tối thiểu 5 ký tự) để lưu nhật ký kiểm toán'
      });
    }

    const updatedSchool = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : undefined;
      const tenant = await Tenant.findById(id).session(session);
      if (!tenant) {
        throw Object.assign(new Error('Không tìm thấy đơn vị trường học'), { statusCode: 404 });
      }

      const prevStatus = tenant.status;
      const prevReason = tenant.suspendedReason || '';

      tenant.status = nextStatus;
      if (prevStatus !== nextStatus || nextStatus === 'suspended') {
        // NOTE: Tăng authVersion cấp trường để thu hồi ngay toàn bộ token JWT đang đăng nhập của trường đó
        tenant.authVersion = (tenant.authVersion || 0) + 1;
      }

      if (nextStatus === 'suspended') {
        tenant.suspendedReason = cleanReason;
        tenant.suspendedAt = new Date();
        tenant.suspendedBy = req.platformAdmin?.username || 'admin';
      } else {
        tenant.suspendedReason = '';
        tenant.suspendedAt = null;
        tenant.suspendedBy = '';
      }

      await tenant.save(sessionOpt);

      await PlatformAuditLog.create(
        [
          {
            actorId: req.platformAdmin._id,
            actorUsername: req.platformAdmin.username,
            action: nextStatus === 'suspended' ? 'SUSPEND_SCHOOL' : 'REACTIVATE_SCHOOL',
            targetType: 'tenant',
            targetId: String(tenant._id),
            details: {
              code: tenant.code,
              name: tenant.name,
              status: nextStatus,
              reason: nextStatus === 'suspended' ? cleanReason : (cleanReason || `Mở lại sau khi tạm ngưng (${prevReason || 'Theo quyết định SuperAdmin'})`),
              changes: [
                {
                  field: 'status',
                  label: 'Trạng thái trường',
                  before: prevStatus === 'active' ? 'Đang hoạt động' : 'Tạm ngưng',
                  after: nextStatus === 'active' ? 'Đang hoạt động' : 'Tạm ngưng'
                }
              ]
            }
          }
        ],
        sessionOpt
      );

      return tenant;
    });

    invalidatePlatformDashboardCache();

    return res.status(200).json({
      success: true,
      message:
        nextStatus === 'suspended'
          ? `Đã tạm ngưng hoạt động trường "${updatedSchool.name}" (${updatedSchool.code}) và thu hồi ngay toàn bộ phiên đăng nhập của trường.`
          : `Đã kích hoạt mở lại trường "${updatedSchool.name}" (${updatedSchool.code}). Các tài khoản của trường có thể đăng nhập lại bình thường.`,
      data: {
        _id: updatedSchool._id,
        code: updatedSchool.code,
        name: updatedSchool.name,
        status: updatedSchool.status,
        suspendedReason: updatedSchool.suspendedReason || '',
        suspendedAt: updatedSchool.suspendedAt || null
      }
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      success: false,
      message: err.message || 'Không thể cập nhật trạng thái hoạt động của trường'
    });
  }
};

module.exports = {
  getPublicSystemMeta,
  loginSuperAdmin,
  sendLoginMfaEmailCodeHandler,
  verifySuperAdminMfaLoginHandler,
  getSuperAdminMe,
  updateSuperAdminPersonalProfile,
  setupSuperAdmin2fa,
  enableSuperAdmin2fa,
  setupSuperAdminEmail2fa,
  enableSuperAdminEmail2fa,
  switchSuperAdmin2faMethodHandler,
  disableSuperAdmin2fa,
  changeSuperAdminPassword,
  listAllSchoolsOverview,
  searchSchoolsLookupHandler,
  getPlatformGrowthReportHandler,
  getSchoolDetailedReportHandler,
  getSystemSettingsHandler,
  updateSystemSettingsHandler,
  testSystemEmailHandler,
  listPlatformAuditLogsHandler,
  listSchoolOperationalLogsHandler,
  dispatchSchoolNotificationHandler,
  createSchoolWithAdmin,
  updateSchoolAndAdmin,
  toggleSchoolStatusHandler,
  enterSchoolWorkspace,
  listSchoolAccountsHandler,
  createSchoolAccountHandler,
  updateSchoolAccountHandler,
  checkPlatformAccountAvailabilityHandler,
  listCrossSchoolDuplicateAccountsHandler,
  separateCrossSchoolDuplicateAccountsHandler
};
