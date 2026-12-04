const User = require('../models/zone1_system/User');

/**
 * Middleware kiểm tra quyền của user (đảm bảo cách ly tenantId và chống lỗi khi tài khoản vừa bị khóa/xóa)
 * @param {string} requiredPermission - Tên quyền cần kiểm tra (VD: 'student.create')
 * @returns {Function} Middleware function
 */
const checkPermission = (requiredPermission) => {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({ message: 'Vui lòng đăng nhập' });
      }

      if (req.user.role === 'admin') {
        return next();
      }

      const scopedFilter = { _id: req.user._id };
      if (req.tenantId || req.user.tenantId) {
        scopedFilter.tenantId = req.tenantId || req.user.tenantId;
      }

      const user = await User.findOne(scopedFilter)
        .select('permissions status')
        .populate('permissions', 'name')
        .lean();

      if (!user || user.status !== 'active') {
        return res.status(401).json({ message: 'Tài khoản không tồn tại hoặc đã ngừng hoạt động' });
      }

      const userPerms = (user.permissions || []).map((p) => p?.name).filter(Boolean);

      if (userPerms.includes(requiredPermission) || userPerms.includes('system.manage')) {
        return next();
      }

      return res.status(403).json({
        message: 'Bạn không có quyền thực hiện hành động này',
        required: requiredPermission,
        your_permissions: userPerms
      });
    } catch (err) {
      console.error('CheckPermission error:', err);
      return res.status(500).json({ message: 'Lỗi server' });
    }
  };
};

module.exports = checkPermission;
