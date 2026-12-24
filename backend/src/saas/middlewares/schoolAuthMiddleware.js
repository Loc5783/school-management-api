const { verifySaasToken } = require('../utils/saasJwt');
const User = require('../../models/zone1_system/User');
const Tenant = require('../../models/zone1_system/Tenant');
const Employee = require('../../models/zone2_hr/Employee');
const RevokedSession = require('../../models/zone1_system/RevokedSession');
const { getSystemSettings, sanitizeEnabledModules } = require('../../services/superAdminControlService');
const {
  evaluateTenantLicenseState,
  isReadOnlyAllowedRequest
} = require('../../services/tenantLicensePolicyService');
const { runWithActorContext } = require('../../utils/requestActorContext');
const { findPlatformLockedCampusForUser, buildCampusLockedMessage } = require('../../services/campusLockService');
const { resolveUserCampusContext } = require('../../services/campusScopeService');
const legacyAuthMiddleware = require('../../middlewares/authMiddleware');
const {
  loadSchoolAuthContext,
  loadLinkedEmployeeCached,
  invalidateSchoolAuthCache
} = require('../services/schoolAuthCacheService');

/**
 * Ánh xạ đường dẫn API của trường sang quy tắc Module do SuperAdmin cấp phép.
 * Trả về:
 * - `null`: Luôn cho phép đối với tài khoản hợp lệ của trường (VD: `/auth/*`, `/system/campuses`, `/hr/audit*`).
 * - `string`: Mã phân hệ bắt buộc duy nhất.
 * - `{ anyOf: string[] }`: Cho phép khi trường bật ít nhất 1 trong các phân hệ liên đới.
 */
const resolveModuleRequirement = (baseUrl = '', reqPath = '') => {
  const clean = String(baseUrl || '').replace(/^\/api(\/v1)?\//, '');
  const prefix = clean.split('/')[0];
  const subPath = String(reqPath || '');

  if (prefix === 'system') {
    if (subPath.startsWith('/accounts') || subPath.startsWith('/parents')) {
      return 'accounts';
    }
    return null;
  }

  if (prefix === 'class-communication') {
    if (subPath.startsWith('/care-reports')) {
      return 'daily_care';
    }
    if (subPath.startsWith('/announcements')) {
      return { anyOf: ['daily_care', 'chat', 'notifications'] };
    }
    return 'chat';
  }

  if (prefix === 'hr') {
    // Nhật ký kiểm toán hệ thống trường (/audit-logs) luôn mở cho Admin/Hiệu trưởng
    if (subPath.startsWith('/audit')) {
      return null;
    }
    // Thông báo nội bộ trường (/internal-notices) thuộc gói Core 'notifications'
    if (subPath.startsWith('/internal/')) {
      return { anyOf: ['notifications', 'hr'] };
    }
    // Bảng tính lương do Kế toán phụ trách mở khi trường bật 'hr' hoặc 'finance'
    if (subPath.startsWith('/payroll')) {
      return { anyOf: ['hr', 'finance'] };
    }
    return 'hr';
  }

  if (prefix === 'reports') {
    if (subPath.startsWith('/finance') || subPath.startsWith('/accounting-summary')) {
      return { anyOf: ['finance', 'reports'] };
    }
    return 'reports';
  }

  if (prefix === 'timekeeping') {
    if (subPath.startsWith('/live-stream')) {
      return { anyOf: ['timekeeping', 'attendance', 'nutrition'] };
    }
    // Bảng chấm công tháng & cá nhân hoạt động ngay cả khi trường bật 'hr' (chấm công QR/ca) hoặc 'timekeeping' (máy khuôn mặt)
    if (subPath.startsWith('/timesheet')) {
      return { anyOf: ['hr', 'timekeeping'] };
    }
    if (subPath.startsWith('/payroll-salary-configs')) {
      return { anyOf: ['finance', 'hr', 'timekeeping'] };
    }
  }

  if (prefix === 'student-profile-change-requests') {
    // Duyệt sửa hồ sơ học sinh thuộc gói nền Học sinh, đồng thời mở cho Góp ý phụ huynh & Đón trả trẻ
    return { anyOf: ['students', 'feedback', 'pickups'] };
  }

  const map = {
    students: 'students',
    classrooms: 'classrooms',
    attendance: 'attendance',
    'daily-care': 'daily_care',
    'parent-care': 'daily_care',
    timekeeping: 'timekeeping',
    finance: 'finance',
    nutrition: 'nutrition',
    notifications: 'notifications',
    chat: 'chat',
    pickups: 'pickups',
    guard: 'guard',
    procurement: 'procurement',
    'parent-feedback': 'feedback'
  };
  return map[prefix] || null;
};

const schoolAuthMiddleware = async (req, res, next) => {
  // Hỗ trợ lớp vỏ tương thích ngược app.js (Legacy Single-Tenant) dùng chung bộ định tuyến mà không cần nhân đôi file route
  if (req.app && typeof req.app.get === 'function' && req.app.get('legacySingleTenantApp') === true) {
    return legacyAuthMiddleware(req, res, next);
  }
  try {
    let authHeader = req.header('Authorization');
    // Cho phép luồng SSE thời gian thực (/live-stream) truyền JWT qua query streamToken vì trình duyệt EventSource không gắn custom header
    if ((!authHeader || !authHeader.startsWith('Bearer ')) && req.method === 'GET' && req.path === '/live-stream' && req.query?.streamToken) {
      authHeader = `Bearer ${String(req.query.streamToken).trim()}`;
    }
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Vui lòng cung cấp access token'
      });
    }

    const token = authHeader.replace('Bearer ', '').trim();
    let decoded;
    try {
      decoded = verifySaasToken(token);
    } catch (err) {
      // Cho phép phiên Legacy xác thực tại endpoint kế thừa /api/auth (không phải /api/v1/*)
      if (req.baseUrl === '/api/auth') {
        const { verifyToken } = require('../../utils/jwt');
        try {
          const legacyDecoded = verifyToken(token);
          if (!legacyDecoded.purpose && !legacyDecoded.tenantId) {
            const user = await User.findById(legacyDecoded.sub || legacyDecoded.subject).select('-passwordHash');
            if (!user || user.status !== 'active' || user.tenantId || (user.accessEndsAt && user.accessEndsAt <= new Date())) {
              return res.status(401).json({
                success: false,
                code: 'TOKEN_INVALID',
                message: 'Phiên đăng nhập không còn hiệu lực'
              });
            }
            if (legacyDecoded.authVersion !== (user.authVersion || 0)) {
              return res.status(401).json({
                success: false,
                code: 'AUTH_VERSION_MISMATCH',
                message: 'Phiên đăng nhập đã bị thu hồi'
              });
            }
            req.user = user;
            req.tenant = null;
            return next();
          }
        } catch {
          // Token legacy cũng không hợp lệ -> trả về lỗi TOKEN_INVALID bên dưới
        }
      }

      return res.status(401).json({
        success: false,
        code: 'TOKEN_INVALID',
        message: err?.name === 'TokenExpiredError'
          ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại'
          : 'Token xác thực không hợp lệ hoặc đã hết hạn'
      });
    }

    // Token purpose check
    if (decoded.purpose === 'SUPPORT_ACCESS') {
      return res.status(501).json({
        success: false,
        code: 'SUPPORT_ACCESS_NOT_IMPLEMENTED',
        message: 'Cổng hỗ trợ kỹ thuật chưa mở trong Giai đoạn 1A'
      });
    }

    const isLiveStreamEndpoint = req.method === 'GET' && req.path === '/live-stream';
    if (decoded.purpose === 'SSE_STREAM_TICKET' && !isLiveStreamEndpoint) {
      return res.status(403).json({
        success: false,
        code: 'INVALID_TOKEN_PURPOSE',
        message: 'Vé kết nối SSE ngắn hạn chỉ được dùng cho luồng thông báo trực tiếp'
      });
    }

    if (!['SCHOOL_USER_ACCESS', 'SSE_STREAM_TICKET'].includes(decoded.purpose)) {
      return res.status(403).json({
        success: false,
        code: 'INVALID_TOKEN_PURPOSE',
        message: 'Loại token không được phép truy cập cổng trường học'
      });
    }

    // Tối ưu hiệu năng Hot-Path: Đọc song song kết hợp bộ đệm ngắn hạn (20s) có thu hồi tức thì qua Mongoose Hooks
    const { isRevoked, user, tenant, sysSettings } = await loadSchoolAuthContext(decoded);

    if (isRevoked) {
      return res.status(401).json({
        success: false,
        code: 'SESSION_REVOKED',
        message: 'Phiên đăng nhập đã bị thu hồi'
      });
    }

    if (!user || user.status !== 'active' || (user.accessEndsAt && user.accessEndsAt <= new Date())) {
      return res.status(401).json({
        success: false,
        code: 'USER_INACTIVE',
        message: 'Tài khoản không tồn tại hoặc đã bị khóa (hoặc đã hết thời hạn truy cập)'
      });
    }

    if (decoded.authVersion !== (user.authVersion || 0)) {
      return res.status(401).json({
        success: false,
        code: 'AUTH_VERSION_MISMATCH',
        message: 'Phiên đăng nhập đã bị thu hồi'
      });
    }

    if (!user.tenantId || user.tenantId.toString() !== decoded.tenantId) {
      return res.status(403).json({
        success: false,
        code: 'TENANT_MISMATCH',
        message: 'Token không khớp với tenant của người dùng (Tenant Mismatch)'
      });
    }

    if (!tenant) {
      return res.status(401).json({
        success: false,
        code: 'TENANT_NOT_FOUND',
        message: 'Trường học không tồn tại'
      });
    }

    if (tenant.status === 'suspended' || tenant.status === 'terminated') {
      const reasonSuffix = tenant.suspendedReason ? ` (Lý do: ${tenant.suspendedReason})` : '';
      return res.status(403).json({
        success: false,
        code: 'TENANT_SUSPENDED',
        message: `Trường học (${tenant.code}) đang tạm ngưng hoạt động${reasonSuffix}. Vui lòng liên hệ Quản trị hệ thống.`
      });
    }

    if (decoded.tenantAuthVersion !== (tenant.authVersion || 0)) {
      return res.status(403).json({
        success: false,
        code: 'TENANT_AUTH_REVOKED',
        message: 'Phiên làm việc của trường đã hết hiệu lực bảo mật. Vui lòng đăng nhập lại.'
      });
    }

    const licenseState = evaluateTenantLicenseState(tenant);
    req.licenseState = licenseState;
    if (
      licenseState.isReadOnly &&
      !decoded.isVendorSupport &&
      !isReadOnlyAllowedRequest(req)
    ) {
      return res.status(403).json({
        success: false,
        code: 'TENANT_LICENSE_EXPIRED_READONLY',
        message: `Hợp đồng bản quyền phần mềm của trường (${tenant.code}) đã quá hạn ${licenseState.overdueDays} ngày (vượt thời gian ân hạn 7 ngày). Hệ thống đang ở Chế độ Chỉ xem — bạn vẫn có thể tra cứu dữ liệu và xuất báo cáo, vui lòng liên hệ Quản trị hệ thống để gia hạn.`
      });
    }

    if (
      user.securitySettings?.mustChangePassword === true &&
      !decoded.isVendorSupport &&
      req.baseUrl !== '/api/auth' &&
      req.baseUrl !== '/api/v1/auth'
    ) {
      return res.status(403).json({
        success: false,
        code: 'PASSWORD_CHANGE_REQUIRED',
        message: 'Vui lòng đổi mật khẩu tạm thời ở lần đăng nhập đầu tiên trước khi truy cập dữ liệu nhà trường.'
      });
    }

    // Kiểm tra Chế độ Bảo trì Toàn Hệ thống & Phân hệ chức năng được SuperAdmin cấp phép cho trường
    if (sysSettings.maintenanceMode?.enabled && req.baseUrl !== '/api/auth' && req.baseUrl !== '/api/v1/auth') {
      return res.status(503).json({
        success: false,
        code: 'MAINTENANCE_MODE',
        message: sysSettings.maintenanceMode.message || 'Hệ thống đang trong chế độ bảo trì toàn chuỗi.'
      });
    }

    if (tenant.config?.moduleGateConfigured) {
      const requirement = resolveModuleRequirement(req.baseUrl, req.path);
      if (requirement) {
        const activeModules = sanitizeEnabledModules(tenant.enabledModules);
        const isAllowed =
          typeof requirement === 'string'
            ? activeModules.includes(requirement)
            : Array.isArray(requirement.anyOf) && requirement.anyOf.some((mk) => activeModules.includes(mk));
        if (!isAllowed) {
          return res.status(403).json({
            success: false,
            code: 'MODULE_DISABLED_BY_SUPERADMIN',
            message: 'Phân hệ chức năng này chưa được Quản trị Tổng kích hoạt cho trường của bạn.'
          });
        }
      }
    }

    // Chốt chặn phân hiệu bị Quản trị Tổng khóa: thu hồi phiên nhân sự thuộc phân hiệu đó ngay request kế tiếp.
    // NOTE: Phiên hỗ trợ kỹ thuật của SuperAdmin (vendor support) không bị chặn để còn xử lý sự cố.
    if (!decoded.isVendorSupport) {
      const lockedCampus = await findPlatformLockedCampusForUser(user, tenant);
      if (lockedCampus) {
        return res.status(403).json({
          success: false,
          code: 'CAMPUS_LOCKED',
          message: buildCampusLockedMessage(lockedCampus)
        });
      }
    }

    // Nạp thông tin phân hiệu của nhân sự nếu trường có nhiều phân hiệu hoặc tài khoản chưa đồng bộ campusCode
    let linkedEmployee = null;
    if (
      user.role !== 'parent' &&
      user.role !== 'superadmin' &&
      (!user.employeeInfo?.campusCode || !user.employeeInfo?.campus || (Array.isArray(tenant.campuses) && tenant.campuses.length > 1))
    ) {
      linkedEmployee = await loadLinkedEmployeeCached({ tenantId: tenant._id, userId: user._id });
    }

    // Tự động xóa cache của người dùng/trường hiện tại ngay sau các thao tác ghi (POST/PUT/PATCH/DELETE) trên phân hệ quản trị
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      if (/^\/api(\/v1)?\/(auth|system|hr|super-admin)/.test(req.baseUrl || '')) {
        res.once('finish', () => {
          invalidateSchoolAuthCache({ userId: user._id, tenantId: tenant._id, jti: decoded.jti });
        });
      }
    }

    // Bind authoritative context (ignore any spoofed X-Tenant-Id header)
    req.user = user;
    req.tenant = tenant;
    req.tenantId = user.tenantId.toString();
    req.linkedEmployee = linkedEmployee;
    req.tokenJti = decoded.jti;
    req.tokenExp = decoded.exp;
    req.isVendorSupport = Boolean(decoded.isVendorSupport);
    req.vendorUsername = decoded.vendorUsername || null;
    req.supportReason = decoded.supportReason || '';

    if (req.isVendorSupport && req.vendorUsername) {
      user.isVendorSupport = true;
      user.vendorUsername = req.vendorUsername;
      user.supportReason = req.supportReason;
    }

    req.campusContext = resolveUserCampusContext(user, tenant, linkedEmployee);

    if (req.isVendorSupport && req.vendorUsername) {
      return runWithActorContext(
        {
          isVendorSupport: true,
          vendorUsername: req.vendorUsername,
          supportReason: req.supportReason
        },
        () => next()
      );
    }

    next();
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Lỗi xác thực hệ thống'
    });
  }
};

module.exports = schoolAuthMiddleware;
