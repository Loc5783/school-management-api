const { verifySaasToken } = require('../utils/saasJwt');
const PlatformAdmin = require('../../models/zone1_system/PlatformAdmin');
const Tenant = require('../../models/zone1_system/Tenant');

// Chính sách mặc định theo quyết định sản phẩm: chỉ CẢNH BÁO khuyến nghị bật 2FA cho Quản trị Tổng,
// KHÔNG chặn cứng các API quản trị nền tảng trừ khi bật tường minh cờ SUPERADMIN_ENFORCE_2FA=true.
const isPlatform2faEnforced = () => process.env.SUPERADMIN_ENFORCE_2FA === 'true';
const TWO_FACTOR_SETUP_ALLOWED_PATH = /\/me(\/(profile|password|2fa(\/.*)?))?\/?$/;

const platformAuthMiddleware = async (req, res, next) => {
  try {
    const authHeader = req.header('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Vui lòng cung cấp token quản trị nền tảng'
      });
    }

    const token = authHeader.replace('Bearer ', '').trim();
    let decoded;
    try {
      decoded = verifySaasToken(token, 'PLATFORM_ADMIN_ACCESS');
    } catch (err) {
      if (err.message && err.message.includes('PRE_AUTH_MFA_CHALLENGE')) {
        return res.status(403).json({
          success: false,
          code: 'MFA_REQUIRED',
          message: 'Token thử thách MFA không có quyền truy cập API quản trị'
        });
      }
      return res.status(401).json({
        success: false,
        code: 'TOKEN_INVALID',
        message: err.message || 'Token không hợp lệ hoặc đã hết hạn'
      });
    }

    const admin = await PlatformAdmin.findById(decoded.sub);
    if (!admin || admin.status !== 'active') {
      return res.status(401).json({
        success: false,
        code: 'ADMIN_INACTIVE',
        message: 'Tài khoản quản trị không tồn tại hoặc đã bị khóa'
      });
    }

    if (decoded.authVersion !== (admin.authVersion || 0)) {
      return res.status(401).json({
        success: false,
        code: 'AUTH_VERSION_MISMATCH',
        message: 'Phiên quản trị đã bị thu hồi'
      });
    }

    req.platformAdmin = admin;

    if (!admin.twoFactorEnabled) {
      if (isPlatform2faEnforced()) {
        const path = String(req.originalUrl || '').split('?')[0];
        if (!TWO_FACTOR_SETUP_ALLOWED_PATH.test(path)) {
          const hasLiveTenant = await Tenant.exists({ status: 'active', subscriptionPlan: { $ne: 'trial' } });
          if (hasLiveTenant) {
            return res.status(403).json({
              success: false,
              code: 'SUPERADMIN_2FA_SETUP_REQUIRED',
              message: 'Nền tảng đã có trường đang hoạt động: Quản trị Tổng phải bật xác thực 2 lớp (2FA) tại mục Tài khoản & Bảo mật trước khi sử dụng các chức năng quản trị.'
            });
          }
        }
      } else {
        req.superAdmin2faRecommended = true;
        if (typeof res.setHeader === 'function') {
          res.setHeader('X-SuperAdmin-2FA-Recommended', 'true');
        }
      }
    }
    next();
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Lỗi xác thực quản trị nền tảng'
    });
  }
};

const requirePlatformRole = (allowedRoles = []) => (req, res, next) => {
  if (!req.platformAdmin) {
    return res.status(401).json({
      success: false,
      message: 'Chưa xác thực quyền quản trị'
    });
  }

  if (!allowedRoles.includes(req.platformAdmin.role)) {
    return res.status(403).json({
      success: false,
      code: 'FORBIDDEN_PLATFORM_ROLE',
      message: `Vai trò '${req.platformAdmin.role}' không có quyền thực hiện thao tác này`
    });
  }

  next();
};

module.exports = {
  platformAuthMiddleware,
  requirePlatformRole
};
