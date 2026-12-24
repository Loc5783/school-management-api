'use strict';

/**
 * @fileoverview Bộ điều khiển Xác thực Hợp nhất theo Vai trò (Unified Role-Aware Login).
 *
 * Quy tắc tự động nhận diện vai trò trên 1 màn hình đăng nhập duy nhất (không chia tab):
 * 1. Người dùng chỉ cần nhập `username` + `password` (`schoolCode` là tùy chọn):
 *    - Nếu khớp tài khoản **Admin Tổng Đa Trường (`PlatformAdmin`)** -> trả về `isSuperAdmin: true`,
 *      `user.role = 'superadmin'` để Frontend chuyển thẳng vào `/multi-school`.
 *    - Nếu khớp duy nhất 1 tài khoản trường học (`admin`, `principal`, `teacher`, `accountant`, `hr`, `chef`, `guard`, `parent`) ->
 *      tự động xác định `tenant` của tài khoản đó và chuyển thẳng vào trang chủ đúng `role`.
 *    - Chỉ khi trùng cả `username` và `password` ở nhiều trường khác nhau mới yêu cầu nhập thêm `schoolCode` để phân biệt.
 * 2. Khi có nhập `schoolCode` (VD: `HOANANG-A`):
 *    - Ưu tiên xác thực tài khoản thuộc đúng trường `schoolCode`.
 *    - Nếu không khớp user trong trường nhưng khớp tài khoản `PlatformAdmin` (trường hợp trình duyệt còn lưu mã trường cũ),
 *      vẫn tự động đăng nhập đúng vào Admin Tổng (`/multi-school`).
 */

const bcrypt = require('bcryptjs');
const Tenant = require('../../models/zone1_system/Tenant');
const User = require('../../models/zone1_system/User');
const Employee = require('../../models/zone2_hr/Employee');
const PlatformAdmin = require('../../models/zone1_system/PlatformAdmin');
const RevokedSession = require('../../models/zone1_system/RevokedSession');
const { generateSchoolUserToken, generatePlatformAdminToken } = require('../utils/saasJwt');
const {
  buildSuperAdminUserDto,
  issueSuperAdminMfaChallenge,
  verifySuperAdminMfaLoginHandler
} = require('../../services/superAdmin2faService');
const { isHoneypotTriggered } = require('../../middlewares/botScannerShieldMiddleware');
const { findPlatformLockedCampusForUser, buildCampusLockedMessage } = require('../../services/campusLockService');
const { buildAccountBlockedMessage } = require('../../services/accountAccessLifecycleService');
const { ALL_ENABLED_MODULES, sanitizeEnabledModules, getSystemSettings } = require('../../services/superAdminControlService');
const {
  EMAIL_PATTERN,
  escapeRegex,
  normalizeAccountEmail,
  normalizeLoginUsername,
  buildFlexibleUserLoginOr,
  scoreUserIdentifierMatch
} = require('../../services/accountIdentityService');
const { resolveUserCampusContext } = require('../../services/campusScopeService');
const {
  checkLoginLockoutStatus,
  recordFailedLoginAttempt,
  clearFailedLoginAttempts
} = require('../../services/loginAttemptShieldService');

/**
 * Tạo điều kiện đối chiếu đăng nhập linh hoạt cho TẤT CẢ vai trò trong trường:
 * - Khớp `username` (hoặc `@username`, không phân biệt chữ hoa/thường).
 * - Khớp `profile.email` (không phân biệt chữ hoa/thường) cho cả Admin, BGH, Giáo viên, Kế toán, HR, Bếp, Bảo vệ và Phụ huynh.
 * - Với tài khoản Phụ huynh (`role: 'parent'`), tiếp tục hỗ trợ đăng nhập bằng cả Số điện thoại.
 */
const buildSchoolUserLookupOr = (rawUsername) => buildFlexibleUserLoginOr(rawUsername);

/**
 * Dò bổ sung `userId` qua `Employee.email` và `Tenant.contactEmail` (cho tài khoản `admin` chính của trường)
 * trong trường hợp hồ sơ HR hoặc cấu hình trường có lưu Email nhưng `User.profile.email` chưa được đồng bộ.
 */
const findFallbackUserIdsByEmail = async (rawIdentifier, scopedTenantId = null) => {
  const stripped = normalizeLoginUsername(rawIdentifier, { stripLeadingAt: true });
  const cleanEmail = normalizeAccountEmail(stripped);
  if (!cleanEmail || !EMAIL_PATTERN.test(cleanEmail)) return [];

  const exactEmailRegex = new RegExp(`^${escapeRegex(cleanEmail)}$`, 'i');
  const [empMatches, tenantMatches] = await Promise.all([
    Employee.find({
      ...(scopedTenantId ? { tenantId: scopedTenantId } : {}),
      email: exactEmailRegex,
      userId: { $ne: null }
    })
      .select('userId')
      .limit(20)
      .lean(),
    Tenant.find({
      ...(scopedTenantId ? { _id: scopedTenantId } : {}),
      contactEmail: exactEmailRegex
    })
      .select('_id')
      .limit(10)
      .lean()
  ]);

  const ids = empMatches.map((e) => e.userId).filter(Boolean);
  if (tenantMatches.length > 0) {
    const adminUsers = await User.find({
      tenantId: { $in: tenantMatches.map((t) => t._id) },
      role: 'admin'
    })
      .sort({ createdAt: 1 })
      .select('_id')
      .limit(15)
      .lean();
    ids.push(...adminUsers.map((u) => u._id));
  }
  return ids;
};

const buildSuperAdminPayload = (platformAdmin) => ({
  success: true,
  message: 'Đăng nhập Quản trị Tổng Hệ thống thành công',
  isSuperAdmin: true,
  token: generatePlatformAdminToken(platformAdmin),
  tenant: null,
  user: buildSuperAdminUserDto(platformAdmin)
});

const resolveEnrichedEmployeeInfo = async (user) => {
  const baseInfo = user?.employeeInfo?.toObject ? user.employeeInfo.toObject() : (user?.employeeInfo || {});
  if (!user?._id || user.role === 'parent' || user.role === 'superadmin') {
    return baseInfo;
  }
  const empFilter = user.tenantId ? { userId: user._id, tenantId: user.tenantId } : { userId: user._id, tenantId: null };
  const linkedEmp = await Employee.findOne(empFilter)
    .select('employeeCode position campus campusCode departmentName')
    .lean();
  if (!linkedEmp) {
    return baseInfo;
  }
  const resolvedPosition =
    user.role === 'teacher'
    && baseInfo.position === 'general_supervisor'
    && (!linkedEmp.position || ['general_supervisor', 'youth_leader', 'head_teacher'].includes(linkedEmp.position))
      ? 'general_supervisor'
      : linkedEmp.position || baseInfo.position || '';
  return {
    ...baseInfo,
    employeeId: linkedEmp.employeeCode || baseInfo.employeeId || '',
    position: resolvedPosition,
    campus: linkedEmp.campus || baseInfo.campus || '',
    campusCode: linkedEmp.campusCode || baseInfo.campusCode || '',
    departmentName: linkedEmp.departmentName || baseInfo.departmentName || ''
  };
};

const buildSchoolUserPayload = async (user, tenant) => {
  const settings = await getSystemSettings();
  if (settings.maintenanceMode?.enabled) {
    throw Object.assign(
      new Error(settings.maintenanceMode.message || 'Hệ thống đang bảo trì nâng cấp định kỳ.'),
      { statusCode: 503, code: 'MAINTENANCE_MODE' }
    );
  }

  user.lastLogin = new Date();
  if (typeof user.save === 'function') {
    await user.save();
  } else {
    await User.updateOne({ _id: user._id }, { $set: { lastLogin: user.lastLogin } });
  }

  const employeeInfo = await resolveEnrichedEmployeeInfo(user);

  const sessionHours = settings.securityPolicy?.sessionTimeoutHours;
  const expiresIn = Number.isInteger(sessionHours) && sessionHours >= 1 && sessionHours <= 72
    ? `${sessionHours}h`
    : undefined;
  const token = generateSchoolUserToken(user, tenant, expiresIn);
  const resolvedModules = tenant.config?.moduleGateConfigured
    ? sanitizeEnabledModules(tenant.enabledModules)
    : [...ALL_ENABLED_MODULES];

  const plainUser = typeof user.toObject === 'function' ? user.toObject() : user;
  const campusCtx = resolveUserCampusContext(
    { ...plainUser, employeeInfo },
    tenant,
    employeeInfo
  );

  return {
    success: true,
    message: 'Đăng nhập thành công',
    token,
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
      _id: user._id,
      id: user._id,
      username: user.username,
      role: user.role,
      position: employeeInfo?.position || '',
      campusScope: campusCtx.campusScope,
      campusContext: {
        campusScope: campusCtx.campusScope,
        isBranchLocked: campusCtx.isBranchLocked,
        isMainCampus: campusCtx.isMainCampus,
        isCampusAdmin: campusCtx.isCampusAdmin,
        isVicePrincipal: campusCtx.isVicePrincipal,
        canSwitchCampusView: campusCtx.canSwitchCampusView,
        canTransferAcrossCampuses: campusCtx.canTransferAcrossCampuses,
        campusCode: campusCtx.campusCode,
        campusName: campusCtx.campusName
      },
      profile: user.profile,
      employeeInfo,
      mustChangePassword: Boolean(
        (user.handoverSlip?.issueType && !user.handoverSlip?.passwordChangedByUser) ||
          user.securitySettings?.mustChangePassword
      ),
      twoFactorEnabled: Boolean(user.securitySettings?.twoFactorEnabled),
      twoFactorRecommended:
        ['admin', 'accountant'].includes(user.role) && !user.securitySettings?.twoFactorEnabled,
      tenantId: tenant._id,
      schoolCode: tenant.code
    }
  };
};

const isTenantSuspended = (tenant) =>
  !tenant || tenant.status === 'suspended' || tenant.status === 'terminated';

const buildTenantSuspendedMessage = (tenant) => {
  const codeLabel = tenant?.code ? ` (${tenant.code})` : '';
  const reasonSuffix = tenant?.suspendedReason ? ` (Lý do: ${tenant.suspendedReason})` : '';
  return `Trường học${codeLabel} đang tạm ngưng hoạt động${reasonSuffix}. Vui lòng liên hệ Quản trị hệ thống.`;
};

const isUserLockedOrExpired = (user, now = new Date()) =>
  user.status !== 'active' || Boolean(user.accessEndsAt && user.accessEndsAt <= now);

const login = async (req, res) => {
  try {
    if (isHoneypotTriggered(req)) {
      return res.status(403).json({
        success: false,
        code: 'BOT_DETECTED',
        message: 'Yêu cầu đăng nhập tự động bị từ chối.'
      });
    }

    const { schoolCode, username, password } = req.body || {};

    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng cung cấp tên đăng nhập và mật khẩu'
      });
    }

    const lockoutStatus = await checkLoginLockoutStatus(username, schoolCode);
    if (lockoutStatus.isLocked) {
      const retryMins = Math.max(1, Math.ceil(lockoutStatus.retryAfterSeconds / 60));
      return res.status(429).json({
        success: false,
        code: 'ACCOUNT_TEMPORARILY_LOCKED',
        retryAfterSeconds: lockoutStatus.retryAfterSeconds,
        message: `Tài khoản tạm khóa đăng nhập do nhập sai mật khẩu quá 5 lần liên tiếp. Vui lòng thử lại sau khoảng ${retryMins} phút hoặc bấm "Quên mật khẩu".`
      });
    }

    const cleanUsername = normalizeLoginUsername(username, { stripLeadingAt: true });
    const cleanLogin = cleanUsername || username.trim();
    const candidateAdminNames = [...new Set([
      username.trim(),
      cleanUsername,
      cleanUsername.toLowerCase()
    ].filter(Boolean))];
    const hasSchoolCode = typeof schoolCode === 'string' && schoolCode.trim().length > 0;
    const now = new Date();

    // =========================================================================
    // LUỒNG 1: KHÔNG NHẬP MÃ TRƯỜNG -> TỰ ĐỘNG NHẬN DIỆN VAI TRÒ & TRƯỜNG HỌC
    // =========================================================================
    if (!hasSchoolCode) {
      // Bước 1A: Kiểm tra tài khoản Quản trị Tổng Đa Trường (PlatformAdmin) theo cả username hoặc Gmail cá nhân
      const lowerEmail = cleanLogin.includes('@') ? cleanLogin.toLowerCase() : '';
      const adminEmailRegex = lowerEmail ? new RegExp(`^${escapeRegex(lowerEmail)}$`, 'i') : null;
      const adminOrQuery = [
        { username: { $in: candidateAdminNames } },
        ...(adminEmailRegex
          ? [{ email: lowerEmail }, { email: adminEmailRegex }, { email: '', pendingEmailAddress: lowerEmail }]
          : [])
      ];
      const platformAdmin = await PlatformAdmin.findOne({ $or: adminOrQuery });

      if (platformAdmin) {
        const isAdminMatch = await bcrypt.compare(password, platformAdmin.passwordHash);
        if (isAdminMatch) {
          await clearFailedLoginAttempts(username, schoolCode);
          if (platformAdmin.status !== 'active') {
            return res.status(401).json({
              success: false,
              code: 'ACCOUNT_LOCKED',
              message: 'Tài khoản Quản trị Tổng đang bị khóa hoặc tạm ngưng hoạt động'
            });
          }
          if (platformAdmin.twoFactorEnabled) {
            return res.status(200).json(await issueSuperAdminMfaChallenge(platformAdmin));
          }
          return res.status(200).json(buildSuperAdminPayload(platformAdmin));
        }
      }

      // Bước 1B: Tự động dò tài khoản thuộc các trường học theo username / Email (User + Employee + Tenant) / SĐT + password
      const userLookupOr = [...buildSchoolUserLookupOr(username)];
      const fallbackUserIds = await findFallbackUserIdsByEmail(username);
      if (fallbackUserIds.length > 0) {
        userLookupOr.push({ _id: { $in: fallbackUserIds } });
      }
      const candidateUsers = await User.find({
        tenantId: { $ne: null },
        $or: userLookupOr
      }).limit(30);
      candidateUsers.sort((a, b) => scoreUserIdentifierMatch(b, username) - scoreUserIdentifierMatch(a, username));

      if (candidateUsers.length > 0) {
        const tenantIds = [...new Set(candidateUsers.map((u) => String(u.tenantId)))];
        const tenants = await Tenant.find({ _id: { $in: tenantIds } }).lean();
        const tenantMap = new Map(tenants.map((t) => [String(t._id), t]));

        const passwordChecks = await Promise.all(
          candidateUsers.map(async (u) => ({
            user: u,
            tenant: tenantMap.get(String(u.tenantId)) || null,
            matched: await bcrypt.compare(password, u.passwordHash)
          }))
        );

        const matchedEntries = passwordChecks.filter((entry) => entry.matched && entry.tenant);
        const activeEntries = matchedEntries.filter(
          (entry) => !isTenantSuspended(entry.tenant) && !isUserLockedOrExpired(entry.user, now)
        );

        if (activeEntries.length >= 1) {
          // Do toàn hệ thống đã kiểm soát username/email duy nhất toàn cục, người dùng tuyệt đối không cần nhập Mã trường.
          // Nếu dữ liệu cũ trước nâng cấp từng có bản ghi trùng, ưu tiên khớp chính xác username > vai trò nội bộ > lần đăng nhập gần nhất.
          activeEntries.sort((a, b) => {
            const scoreDiff = scoreUserIdentifierMatch(b.user, username) - scoreUserIdentifierMatch(a.user, username);
            if (scoreDiff !== 0) return scoreDiff;
            const staffDiff = (b.user.role !== 'parent' ? 1 : 0) - (a.user.role !== 'parent' ? 1 : 0);
            if (staffDiff !== 0) return staffDiff;
            const bTime = new Date(b.user.lastLogin || b.user.createdAt || 0).getTime();
            const aTime = new Date(a.user.lastLogin || a.user.createdAt || 0).getTime();
            return bTime - aTime;
          });
          const chosen = activeEntries[0];
          await clearFailedLoginAttempts(username, schoolCode);
          const lockedCampusAtLogin = await findPlatformLockedCampusForUser(chosen.user, chosen.tenant);
          if (lockedCampusAtLogin) {
            return res.status(403).json({ success: false, code: 'CAMPUS_LOCKED', message: buildCampusLockedMessage(lockedCampusAtLogin) });
          }
          const payload = await buildSchoolUserPayload(chosen.user, chosen.tenant);
          return res.status(200).json(payload);
        }

        if (matchedEntries.length === 1) {
          if (isTenantSuspended(matchedEntries[0].tenant)) {
            return res.status(403).json({
              success: false,
              code: 'TENANT_SUSPENDED',
              message: buildTenantSuspendedMessage(matchedEntries[0].tenant)
            });
          }
          return res.status(401).json({
            success: false,
            code: 'ACCOUNT_LOCKED',
            message: buildAccountBlockedMessage(matchedEntries[0].user)
          });
        }
      }

      // Bước 1C: Tương thích ngược tài khoản đơn trường Legacy (tenantId: null)
      const legacyCandidates = await User.find({
        tenantId: { $in: [null, undefined] },
        $or: userLookupOr
      }).limit(10);
      legacyCandidates.sort((a, b) => scoreUserIdentifierMatch(b, username) - scoreUserIdentifierMatch(a, username));

      for (const legacyUser of legacyCandidates) {
        const isLegacyMatch = await bcrypt.compare(password, legacyUser.passwordHash);
        if (!isLegacyMatch) continue;
        if (isUserLockedOrExpired(legacyUser, now)) {
          return res.status(401).json({
            success: false,
            code: 'ACCOUNT_LOCKED',
            message: buildAccountBlockedMessage(legacyUser)
          });
        }
        await clearFailedLoginAttempts(username, schoolCode);
        legacyUser.lastLogin = now;
        await legacyUser.save();

        const { generateToken } = require('../../utils/jwt');
        const token = generateToken(legacyUser);

        return res.status(200).json({
          success: true,
          message: 'Đăng nhập thành công',
          token,
          tenant: null,
          user: {
            _id: legacyUser._id,
            username: legacyUser.username,
            role: legacyUser.role,
            profile: legacyUser.profile,
            tenantId: null
          }
        });
      }

      const failState = await recordFailedLoginAttempt(username, schoolCode, req.ip);
      if (failState.isLocked) {
        return res.status(429).json({
          success: false,
          code: 'ACCOUNT_TEMPORARILY_LOCKED',
          message: 'Tài khoản tạm khóa đăng nhập 15 phút do nhập sai mật khẩu quá 5 lần liên tiếp. Vui lòng thử lại sau hoặc bấm "Quên mật khẩu".'
        });
      }
      return res.status(401).json({
        success: false,
        message: 'Tên đăng nhập hoặc mật khẩu không chính xác'
      });
    }

    // =========================================================================
    // LUỒNG 2: CÓ NHẬP MÃ TRƯỜNG -> ƯU TIÊN TRƯỜNG ĐÓ, FALLBACK ADMIN TỔNG NẾU KHỚP
    // =========================================================================
    const cleanSchoolCode = String(schoolCode).trim().toUpperCase();
    const tenant = await Tenant.findOne({ code: cleanSchoolCode });
    let schoolUser = null;

    if (tenant) {
      const scopedOr = [...buildSchoolUserLookupOr(username)];
      const scopedFallbackIds = await findFallbackUserIdsByEmail(username, tenant._id);
      if (scopedFallbackIds.length > 0) {
        scopedOr.push({ _id: { $in: scopedFallbackIds } });
      }
      const schoolCandidates = await User.find({
        tenantId: tenant._id,
        $or: scopedOr
      }).limit(10);

      // Ưu tiên khớp chính xác username trước, sau đó tới Email, cuối cùng mới tới SĐT phụ huynh
      schoolCandidates.sort((a, b) => scoreUserIdentifierMatch(b, username) - scoreUserIdentifierMatch(a, username));

      for (const candidate of schoolCandidates) {
        const isSchoolMatch = await bcrypt.compare(password, candidate.passwordHash);
        if (isSchoolMatch) {
          schoolUser = candidate;
          if (isTenantSuspended(tenant)) {
            return res.status(403).json({
              success: false,
              code: 'TENANT_SUSPENDED',
              message: buildTenantSuspendedMessage(tenant)
            });
          }
          if (isUserLockedOrExpired(schoolUser, now)) {
            return res.status(401).json({
              success: false,
              code: 'ACCOUNT_LOCKED',
              message: buildAccountBlockedMessage(schoolUser)
            });
          }
          // Nhân sự thuộc phân hiệu bị Quản trị Tổng khóa => từ chối đăng nhập kèm lý do rõ ràng.
          const lockedCampus = await findPlatformLockedCampusForUser(schoolUser, tenant);
          if (lockedCampus) {
            return res.status(403).json({ success: false, code: 'CAMPUS_LOCKED', message: buildCampusLockedMessage(lockedCampus) });
          }

          const payload = await buildSchoolUserPayload(schoolUser, tenant);
          await clearFailedLoginAttempts(username, schoolCode);
          return res.status(200).json(payload);
        }
      }
    }

    // Fallback thông minh: nếu trình duyệt còn lưu mã trường cũ nhưng người dùng đăng nhập bằng tài khoản Admin Tổng (theo username hoặc Gmail)
    const fallbackLowerEmail = cleanLogin.includes('@') ? cleanLogin.toLowerCase() : '';
    const fallbackAdminEmailRegex = fallbackLowerEmail ? new RegExp(`^${escapeRegex(fallbackLowerEmail)}$`, 'i') : null;
    const platformAdminFallback = await PlatformAdmin.findOne({
      $or: [
        { username: { $in: candidateAdminNames } },
        ...(fallbackAdminEmailRegex
          ? [{ email: fallbackLowerEmail }, { email: fallbackAdminEmailRegex }, { email: '', pendingEmailAddress: fallbackLowerEmail }]
          : [])
      ]
    });
    if (platformAdminFallback) {
      const isFallbackAdminMatch = await bcrypt.compare(password, platformAdminFallback.passwordHash);
      if (isFallbackAdminMatch) {
        await clearFailedLoginAttempts(username, schoolCode);
        if (platformAdminFallback.status !== 'active') {
          return res.status(401).json({
            success: false,
            code: 'ACCOUNT_LOCKED',
            message: 'Tài khoản Quản trị Tổng đang bị khóa hoặc tạm ngưng hoạt động'
          });
        }
        if (platformAdminFallback.twoFactorEnabled) {
          return res.status(200).json(await issueSuperAdminMfaChallenge(platformAdminFallback));
        }
        return res.status(200).json(buildSuperAdminPayload(platformAdminFallback));
      }
    }

    const scopedFailState = await recordFailedLoginAttempt(username, schoolCode, req.ip);
    if (scopedFailState.isLocked) {
      return res.status(429).json({
        success: false,
        code: 'ACCOUNT_TEMPORARILY_LOCKED',
        message: 'Tài khoản tạm khóa đăng nhập 15 phút do nhập sai mật khẩu quá 5 lần liên tiếp. Vui lòng thử lại sau hoặc bấm "Quên mật khẩu".'
      });
    }

    if (!tenant) {
      return res.status(401).json({
        success: false,
        message: 'Mã trường học không tồn tại hoặc thông tin đăng nhập không chính xác'
      });
    }

    // NOTE (ADM-09): Chỉ trả `ACCOUNT_LOCKED` / `TENANT_SUSPENDED` bên trong nhánh đã khớp mật khẩu ở trên;
    // khi mật khẩu không khớp, luôn trả thông báo chung để không làm lộ trạng thái khóa tài khoản.
    return res.status(401).json({
      success: false,
      message: 'Thông tin đăng nhập không chính xác'
    });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        ...(err.code ? { code: err.code } : {}),
        message: err.message
      });
    }
    return res.status(500).json({
      success: false,
      message: 'Lỗi đăng nhập hệ thống'
    });
  }
};

const getMe = async (req, res) => {
  try {
    const user = req.user.toObject ? req.user.toObject() : req.user;
    delete user.passwordHash;
    user.id = user._id;
    user.employeeInfo = await resolveEnrichedEmployeeInfo(user);
    user.position = user.employeeInfo?.position || user.position || '';
    user.mustChangePassword = Boolean(
      (user.handoverSlip?.issueType && !user.handoverSlip?.passwordChangedByUser) ||
        user.securitySettings?.mustChangePassword
    );
    user.twoFactorEnabled = Boolean(user.securitySettings?.twoFactorEnabled);
    user.twoFactorRecommended =
      ['admin', 'accountant'].includes(user.role) && !user.securitySettings?.twoFactorEnabled;
    const campusCtx = resolveUserCampusContext(user, req.tenant || null, user.employeeInfo);
    user.campusScope = campusCtx.campusScope;
    user.campusContext = {
      campusScope: campusCtx.campusScope,
      isBranchLocked: campusCtx.isBranchLocked,
      isMainCampus: campusCtx.isMainCampus,
      isCampusAdmin: campusCtx.isCampusAdmin,
      isVicePrincipal: campusCtx.isVicePrincipal,
      canSwitchCampusView: campusCtx.canSwitchCampusView,
      canTransferAcrossCampuses: campusCtx.canTransferAcrossCampuses,
      campusCode: campusCtx.campusCode,
      campusName: campusCtx.campusName
    };

    const resolvedModules = req.tenant
      ? (req.tenant.config?.moduleGateConfigured
        ? sanitizeEnabledModules(req.tenant.enabledModules)
        : [...ALL_ENABLED_MODULES])
      : null;

    return res.status(200).json({
      success: true,
      data: user,
      tenant: req.tenant ? {
        _id: req.tenant._id,
        id: req.tenant._id,
        code: req.tenant.code,
        name: req.tenant.name,
        status: req.tenant.status,
        enabledModules: resolvedModules,
        moduleGateConfigured: Boolean(req.tenant.config?.moduleGateConfigured),
        campuses: Array.isArray(req.tenant.campuses) ? req.tenant.campuses : [],
        quotas: req.tenant.quotas || { maxCampuses: 10, maxStudents: 800, maxStaff: 200 }
      } : null
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Lỗi lấy thông tin người dùng'
    });
  }
};

const logout = async (req, res) => {
  try {
    const isGlobal = req.query.all === 'true' || req.body?.all === true;

    if (isGlobal && req.user) {
      await User.updateOne({ _id: req.user._id }, { $inc: { authVersion: 1 } });
      req.user.authVersion = (req.user.authVersion || 0) + 1;
    } else if (req.tokenJti && req.user) {
      const expiresAt = req.tokenExp ? new Date(req.tokenExp * 1000) : new Date(Date.now() + 8 * 3600 * 1000);
      await RevokedSession.updateOne(
        { jti: req.tokenJti },
        {
          $setOnInsert: {
            jti: req.tokenJti,
            userId: req.user._id,
            tenantId: req.user.tenantId,
            expiresAt
          }
        },
        { upsert: true }
      );
    }

    return res.status(200).json({
      success: true,
      globalLogout: isGlobal,
      message: isGlobal
        ? 'Đã đăng xuất toàn bộ phiên thiết bị thành công'
        : 'Đăng xuất thành công. Phiên làm việc này đã bị thu hồi.'
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Lỗi đăng xuất'
    });
  }
};

module.exports = {
  login,
  getMe,
  logout
};
