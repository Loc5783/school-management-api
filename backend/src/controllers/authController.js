const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');
const User = require('../models/zone1_system/User');
const Classroom = require('../models/zone3_school/Classroom');
const mongoose = require('mongoose');
const Permission = require('../models/zone1_system/Permission');
const { hashPassword, comparePassword } = require('../utils/passwordHash');
const { validatePasswordPolicy } = require('../utils/passwordPolicy');
const AuditLog = require('../models/zone1_system/AuditLog');
const { generateToken } = require('../utils/jwt');
const {
  buildFlexibleUserLoginOr,
  scoreUserIdentifierMatch
} = require('../services/accountIdentityService');

const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{3,50}$/;
const hasLinkedStudent = (user) => Array.isArray(user?.parentInfo?.studentIds) && user.parentInfo.studentIds.length > 0;

const validatePublicRegistration = ({ username, password, profile, parentInfo }) => {
  if (!USERNAME_PATTERN.test(String(username || ''))) {
    return 'Tên đăng nhập chỉ gồm chữ, số, dấu chấm, gạch dưới hoặc gạch ngang (3-50 ký tự)';
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
    return 'Mật khẩu phải có từ 8 đến 72 ký tự';
  }
  if (!profile?.fullName || !String(profile.fullName).trim()) {
    return 'Vui lòng nhập họ tên phụ huynh';
  }
  if (!mongoose.isValidObjectId(parentInfo?.requestedClassroomId)) {
    return 'Vui lòng chọn lớp học của con để nhà trường xác minh';
  }
  const note = String(parentInfo?.registrationNote || '').trim();
  if (note.length < 2 || note.length > 500) {
    return 'Vui lòng nhập tên học sinh hoặc ghi chú xác minh (2-500 ký tự)';
  }
  return null;
};

const getRegistrationClassrooms = async (req, res) => {
  return res.status(403).json({
    success: false,
    message: 'Chức năng tự đăng ký tài khoản đã bị vô hiệu hóa.'
  });
};

const changeMyPassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || !currentPassword || typeof newPassword !== 'string') {
      return res.status(422).json({ message: 'Vui lòng nhập mật khẩu hiện tại và mật khẩu mới (từ 10 đến 72 ký tự).' });
    }
    if (currentPassword === newPassword) return res.status(422).json({ message: 'Mật khẩu mới phải khác mật khẩu hiện tại' });
    const tenantScope = req.tenantId || req.user?.tenantId
      ? { tenantId: req.tenantId || req.user.tenantId }
      : { tenantId: { $in: [null, undefined] } };
    const account = await User.findOne({ _id: req.user._id, ...tenantScope }).select('username role tenantId profile.email passwordHash authVersion');
    if (!account || !await comparePassword(currentPassword, account.passwordHash)) return res.status(400).json({ message: 'Mật khẩu hiện tại không đúng' });

    const policyCheck = validatePasswordPolicy(newPassword, {
      username: account.username,
      email: account.profile?.email || ''
    });
    if (!policyCheck.isValid) {
      return res.status(422).json({ message: policyCheck.message });
    }
    const nextAuthVersion = (account.authVersion || 0) + 1;
    const changed = await User.updateOne({ _id: account._id, ...tenantScope, authVersion: account.authVersion || 0 }, {
      $set: {
        passwordHash: await hashPassword(newPassword),
        'handoverSlip.encryptedPassword': { iv: '', tag: '', cipherText: '' },
        'handoverSlip.passwordChangedByUser': true,
        'securitySettings.mustChangePassword': false
      },
      $inc: { authVersion: 1 }
    });
    if (!changed.modifiedCount) return res.status(409).json({ message: 'Tài khoản vừa thay đổi, vui lòng đăng nhập lại' });

    // Cấp lại JWT mới cho phiên trình duyệt hiện tại (các thiết bị/token cũ mang authVersion cũ vẫn bị thu hồi ngay)
    let refreshedToken = null;
    try {
      if (account.tenantId) {
        const Tenant = require('../models/zone1_system/Tenant');
        const { generateSchoolUserToken } = require('../saas/utils/saasJwt');
        const tenant = await Tenant.findById(account.tenantId).select('_id code authVersion').lean();
        if (tenant) {
          refreshedToken = generateSchoolUserToken(
            { _id: account._id, username: account.username, role: account.role, authVersion: nextAuthVersion },
            tenant
          );
        }
      } else {
        refreshedToken = generateToken({
          _id: account._id,
          username: account.username,
          role: account.role,
          authVersion: nextAuthVersion
        });
      }
    } catch (tokenErr) {
      logUnexpectedControllerError('Mint refreshed token after password change failed:', tokenErr.message);
    }

    return res.json({
      message: 'Đã đổi mật khẩu thành công.',
      ...(refreshedToken ? { token: refreshedToken } : {})
    });
  } catch (error) {
    logUnexpectedControllerError('Change own password failed:', error.message);
    return res.status(500).json({ message: 'Không thể đổi mật khẩu' });
  }
};

// Chức năng tự đăng ký tài khoản công khai đã bị vô hiệu hóa
const register = async (req, res) => {
  return res.status(403).json({
    success: false,
    message: 'Chức năng tự đăng ký tài khoản đã bị vô hiệu hóa. Vui lòng liên hệ nhà trường để được cấp tài khoản.'
  });
};

// Đăng nhập
const login = async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
      return res.status(400).json({ message: 'Vui lòng nhập tên đăng nhập và mật khẩu' });
    }

    // Tìm user theo Tên tài khoản hoặc Email (cho mọi vai trò) hoặc SĐT (cho Phụ huynh)
    const cleanInput = username.trim();
    const orQuery = buildFlexibleUserLoginOr(cleanInput);
    const candidates = await User.find({ $or: orQuery, tenantId: { $in: [null, undefined] } }).limit(10);
    if (!candidates.length) {
      return res.status(401).json({ message: 'Tên đăng nhập hoặc mật khẩu không đúng' });
    }
    candidates.sort((a, b) => scoreUserIdentifierMatch(b, cleanInput) - scoreUserIdentifierMatch(a, cleanInput));

    let user = null;
    for (const cand of candidates) {
      if (await comparePassword(password, cand.passwordHash)) {
        user = cand;
        break;
      }
    }
    if (!user) {
      return res.status(401).json({ message: 'Tên đăng nhập hoặc mật khẩu không đúng' });
    }
    if (user.status !== 'active' || (user.accessEndsAt && user.accessEndsAt <= new Date())) {
      return res.status(403).json({ message: 'Tài khoản chưa được kích hoạt hoặc đang tạm ngưng' });
    }
    if (user.role === 'parent' && !hasLinkedStudent(user)) {
      return res.status(403).json({
        code: 'PARENT_STUDENT_NOT_LINKED',
        message: 'Tài khoản phụ huynh chưa được liên kết với hồ sơ học sinh. Vui lòng liên hệ nhà trường.'
      });
    }

    // Cập nhật lần đăng nhập cuối
    user.lastLogin = new Date();
    await user.save();

    // Populate permissions
    await user.populate('permissions', 'name');

    // Tạo token
    const token = generateToken(user);

    // Trả về thông tin
    const userResponse = user.toObject();
    delete userResponse.passwordHash;

    res.json({
      message: 'Đăng nhập thành công',
      user: userResponse,
      token
    });
  } catch (err) {
    logUnexpectedControllerError('Login failed:', err.message);
    res.status(500).json({ message: 'Lỗi server' });
  }
};

// Lấy thông tin user hiện tại (kèm permissions)
const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
      .select('-passwordHash')
      .populate('permissions', 'name');
    if (!user) {
      return res.status(401).json({ message: 'Phiên đăng nhập không còn hiệu lực' });
    }

    // Lấy danh sách tên quyền để frontend sử dụng
    const permissions = user.permissions ? user.permissions.map(p => p.name) : [];

    res.json({
      ...user.toObject(),
      permissions
    });
  } catch (err) {
    logUnexpectedControllerError(err);
    res.status(500).json({ message: 'Lỗi server' });
  }
};

// Lấy danh sách tất cả permissions (cho admin)
const getAllPermissions = async (req, res) => {
  try {
    const permissions = await Permission.find().sort({ module: 1, name: 1 });
    res.json({
      message: 'Lấy danh sách quyền thành công',
      data: permissions
    });
  } catch (err) {
    logUnexpectedControllerError(err);
    res.status(500).json({ message: 'Lỗi server' });
  }
};

// Cập nhật permissions cho user (chỉ admin)
const updateUserPermissions = async (req, res) => {
  try {
    const { userId } = req.params;
    const { permissions } = req.body || {}; // mảng tên quyền
    if (!User.db.base.isValidObjectId(userId)) {
      return res.status(400).json({ message: 'ID người dùng không hợp lệ' });
    }
    if (!Array.isArray(permissions)) {
      return res.status(400).json({ message: 'Danh sách quyền phải là một mảng' });
    }

    const scopedFilter = { _id: userId };
    if (req.tenantId || req.user?.tenantId) {
      scopedFilter.tenantId = req.tenantId || req.user.tenantId;
    }
    const user = await User.findOne(scopedFilter).select('-passwordHash');
    if (!user) {
      return res.status(404).json({ message: 'Không tìm thấy user' });
    }

    const permDocs = await Permission.find({ name: { $in: permissions } });
    user.permissions = permDocs.map(p => p._id);
    await user.save();

    await user.populate('permissions', 'name');

    res.json({
      message: 'Cập nhật quyền thành công',
      data: user
    });
  } catch (err) {
    logUnexpectedControllerError(err);
    res.status(500).json({ message: 'Lỗi server' });
  }
};

const toggleMySchoolTwoFactor = async (req, res) => {
  try {
    const { currentPassword, enabled } = req.body || {};
    if (typeof currentPassword !== 'string' || !currentPassword) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập mật khẩu hiện tại để xác nhận cài đặt 2FA.' });
    }
    const tenantScope = req.tenantId || req.user?.tenantId
      ? { tenantId: req.tenantId || req.user.tenantId }
      : { tenantId: { $in: [null, undefined] } };
    const account = await User.findOne({ _id: req.user._id, ...tenantScope }).select('username role tenantId profile passwordHash securitySettings');
    if (!account || !(await comparePassword(currentPassword, account.passwordHash))) {
      return res.status(401).json({ success: false, message: 'Mật khẩu hiện tại không chính xác.' });
    }
    const nextEnabled = Boolean(enabled);
    const cleanEmail = String(account.profile?.email || '').trim().toLowerCase();
    if (nextEnabled && (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail))) {
      return res.status(422).json({
        success: false,
        message: 'Vui lòng cập nhật địa chỉ Email cá nhân trong Hồ sơ trước khi bật Xác thực 2 lớp (2FA).'
      });
    }
    await User.updateOne(
      { _id: account._id, ...tenantScope },
      { $set: { 'securitySettings.twoFactorEnabled': nextEnabled, 'securitySettings.twoFactorMethod': 'email' } }
    );
    await AuditLog.create({
      ...(account.tenantId ? { tenantId: account.tenantId } : {}),
      actorId: account._id,
      actorUsername: account.username,
      actorName: account.profile?.fullName || account.username,
      actorRole: account.role || '',
      action: 'ACCOUNT_2FA_UPDATED',
      targetType: 'User',
      targetId: account._id,
      before: { twoFactorEnabled: Boolean(account.securitySettings?.twoFactorEnabled) },
      after: { twoFactorEnabled: nextEnabled, twoFactorMethod: 'email' },
      reason: nextEnabled ? 'Người dùng bật Xác thực 2 lớp (2FA) qua Email' : 'Người dùng tắt Xác thực 2 lớp (2FA)'
    }).catch(() => {});

    return res.json({
      success: true,
      message: nextEnabled
        ? `Đã bật Xác thực 2 lớp (2FA) gửi mã OTP tới ${cleanEmail}.`
        : 'Đã tắt Xác thực 2 lớp (2FA) cho tài khoản.',
      data: { twoFactorEnabled: nextEnabled, twoFactorMethod: 'email' }
    });
  } catch (err) {
    logUnexpectedControllerError('Toggle 2FA failed:', err);
    return res.status(500).json({ success: false, message: 'Không thể cập nhật cài đặt Xác thực 2 lớp.' });
  }
};

module.exports = {
  register,
  getRegistrationClassrooms,
  login,
  getMe,
  changeMyPassword,
  toggleMySchoolTwoFactor,
  getAllPermissions,
  updateUserPermissions
};
