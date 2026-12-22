const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');
const crypto = require('crypto');
const { buildVietnameseSearchRegex } = require('../utils/vietnameseSearch');
const {
  validateVietnamesePersonName,
  validateVietnamesePhoneStrict,
  validateVietnameseAddress
} = require('../utils/vietnamInputValidators');
const mongoose = require('mongoose');
const AuditLog = require('../models/zone1_system/AuditLog');
const Tenant = require('../models/zone1_system/Tenant');
const Student = require('../models/zone3_school/Student');
const User = require('../models/zone1_system/User');
const Employee = require('../models/zone2_hr/Employee');
const BiometricFaceProfile = require('../models/zone2_hr/BiometricFaceProfile');
const Classroom = require('../models/zone3_school/Classroom');
const { hashPassword } = require('../utils/passwordHash');
const {
  validatePasswordPolicy,
  generateSecureTemporaryPassword
} = require('../utils/passwordPolicy');
const { encryptHandoverPassword, decryptHandoverPassword } = require('../utils/handoverCredentialCrypto');
const {
  normalizeLoginUsername,
  normalizeAccountEmail,
  checkAccountIdentityConflict,
  suggestGloballyAvailableUsername
} = require('../services/accountIdentityService');
const {
  validateStrictUsername,
  checkStaffGlobalIdentityConflict,
  checkStaffPhoneLiveAvailability
} = require('../services/staffIdentityGuardService');
const { assertPersonCodeAvailable, generateNextPersonCode } = require('../services/personCodeService');
const {
  DEFAULT_PARENT_PASSWORD,
  normalizeParentPhoneUsername,
  normalizeParentEmailUsername,
  previewOrExecuteSchoolParentSync
} = require('../services/parentAutoAccountService');
const {
  normalizeDepartmentCode,
  getDepartmentLabel,
  resolveValidTenantCampus
} = require('../constants/preschoolEnums');
const {
  buildTenantFilter,
  assertTenantContext,
  InvalidTenantContextError
} = require('../services/tenantFilterService');
const {
  cleanupStaffOperationalAssignments,
  syncStaffDisplayNameReferences,
  backfillEmployeeBiometricUserLink,
  syncParentStudentReverseLinks
} = require('../services/staffLifecycleSyncService');
const {
  TEACHER_ABSENCE_EVENTS,
  collectAffectedClassroomsBeforeTeacherChange,
  dispatchTeacherAbsenceAlerts
} = require('../modules/teacher-continuity');
const {
  ACCESS_ACTIONS,
  buildAccessStatusInfo,
  validateAccessReason,
  collectStaffRevokeImpact
} = require('../services/accountAccessLifecycleService');
const { runSafeTransaction } = require('../utils/safeTransaction');
const { isValidWorkDate } = require('../utils/dateHelpers');
const {
  findCampusInTenant,
  getReqCampusContext,
  resolveUserCampusContext,
  resolveEffectiveReadCampus,
  buildCampusMongoCondition,
  mergeFilterWithCampus,
  assertCampusWriteAccess,
  getScopedClassroomIds,
  assertCampusResourceQuota,
  recordMatchesCampus
} = require('../services/campusScopeService');

const safeBodyOf = (req) => (req?.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {});

const manageableStatuses = ['active', 'inactive', 'suspended'];
const assignableStaffRoles = ['principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'];
const internalRoles = ['admin', ...assignableStaffRoles];
const usernamePattern = /^[a-zA-Z0-9._-]{3,50}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const phonePattern = /^[0-9+().\s-]{8,20}$/;
const positionByRole = {
  admin: 'office_admin',
  principal: 'principal',
  teacher: 'teacher',
  accountant: 'accountant',
  chef: 'chef',
  guard: 'security',
  hr: 'hr'
};
const validPositionsByRole = {
  admin: ['office_admin', 'campus_admin'],
  principal: ['principal', 'vice_principal'],
  teacher: ['teacher', 'head_teacher', 'assistant_teacher', 'youth_leader', 'general_supervisor'],
  accountant: ['accountant', 'chief_accountant'],
  chef: ['head_chef', 'chef', 'kitchen_helper'],
  guard: ['security', 'nurse', 'cleaner', 'maintenance', 'driver'],
  hr: ['hr', 'office_admin']
};

/**
 * Đảm bảo giá trị `position` lưu vào bảng `Employee` tương thích với enum hiện hành của schema `Employee`,
 * trong khi `User.employeeInfo.position` vẫn giữ nguyên mã chức danh chi tiết (VD: `'general_supervisor'`).
 */
const resolveSafeEmployeeSchemaPosition = (requestedPos) => {
  if (!requestedPos) return requestedPos;
  const allowedEnum = Employee.schema?.path('position')?.enumValues;
  if (Array.isArray(allowedEnum) && allowedEnum.length > 0 && !allowedEnum.includes(requestedPos)) {
    if (requestedPos === 'general_supervisor') {
      return allowedEnum.includes('youth_leader') ? 'youth_leader' : 'head_teacher';
    }
    if (requestedPos === 'campus_admin') {
      return 'office_admin';
    }
  }
  return requestedPos;
};

const serializeParent = (user, studentMap = null) => {
  const uniqueIds = [...new Set((user.parentInfo?.studentIds || []).map((id) => id.toString()))];
  const linkedStudents = studentMap
    ? uniqueIds
      .map((sid) => studentMap.get(sid))
      .filter(Boolean)
      .map((s) => ({
        _id: s._id,
        fullName: s.fullName,
        studentCode: s.studentCode || '',
        className: s.className || '',
        status: s.status || 'enrolled'
      }))
    : [];

  return {
    _id: user._id,
    username: user.username,
    profile: {
      fullName: user.profile?.fullName,
      phone: user.profile?.phone || '',
      email: user.profile?.email || ''
    },
    status: user.status,
    studentIds: uniqueIds,
    childrenCount: linkedStudents.length || uniqueIds.length,
    linkedStudents,
    requestedClassroom: user.parentInfo?.requestedClassroomId ? {
      _id: user.parentInfo.requestedClassroomId._id || user.parentInfo.requestedClassroomId,
      name: user.parentInfo.requestedClassroomId.name || '',
      fullName: user.parentInfo.requestedClassroomId.fullName || '',
      ageGroup: user.parentInfo.requestedClassroomId.ageGroup || ''
    } : null,
    registrationNote: user.parentInfo?.registrationNote || '',
    createdAt: user.createdAt,
    lastLogin: user.lastLogin
  };
};

const isValidGeneralSupervisorPosition = (role, userPos, employeePos) =>
  role === 'teacher'
  && userPos === 'general_supervisor'
  && (!employeePos || ['general_supervisor', 'youth_leader', 'head_teacher'].includes(employeePos));

const serializeInternalAccount = (user, employee = null, faceDataUrl = '', tenant = null) => {
  const userSpecificPos = isValidGeneralSupervisorPosition(user.role, user.employeeInfo?.position, employee?.position)
    ? 'general_supervisor'
    : '';
  const fallbackUserPosition = validPositionsByRole[user.role]?.includes(user.employeeInfo?.position)
    ? user.employeeInfo.position
    : (positionByRole[user.role] || '');
  const resolvedPosition =
    userSpecificPos || employee?.position || (employee ? positionByRole[user.role] : fallbackUserPosition);
  const resolvedDepartmentCode = normalizeDepartmentCode(
    employee?.departmentCode || user.employeeInfo?.departmentCode || employee?.departmentName,
    resolvedPosition
  );
  const resolvedCampusCtx = resolveUserCampusContext(user, tenant, employee);
  return {
    _id: user._id,
    username: user.username,
    role: user.role,
    position: resolvedPosition,
    campus: employee?.campus || user.employeeInfo?.campus || resolvedCampusCtx.campusName || 'Cơ sở chính',
    campusCode: employee?.campusCode || user.employeeInfo?.campusCode || resolvedCampusCtx.campusCode || 'CS-CHINH',
    campusScope: resolvedCampusCtx.campusScope,
    isCampusAdmin: resolvedCampusCtx.isCampusAdmin,
    departmentCode: resolvedDepartmentCode,
    departmentName: employee?.departmentName || getDepartmentLabel(resolvedDepartmentCode, resolvedPosition),
    faceDataUrl: faceDataUrl || '',
    profile: {
      fullName: user.profile?.fullName,
      phone: user.profile?.phone,
      email: user.profile?.email
    },
    status: user.status,
    // Tóm tắt lần Tạm ngưng / Thu hồi / Mở lại gần nhất để giao diện hiển thị lý do & người thao tác
    accessStatusInfo: user.accessStatusInfo?.action
      ? {
        action: user.accessStatusInfo.action,
        reason: user.accessStatusInfo.reason || '',
        changedAt: user.accessStatusInfo.changedAt || null,
        changedByName: user.accessStatusInfo.changedByName || ''
      }
      : null,
    employeeId: employee?.employeeCode || '',
    createdAt: user.createdAt,
    lastLogin: user.lastLogin
  };
};

const canAssignStaffRole = (actor, role, requestedPosition = '', actorCampusCtx = null) => {
  if (actor?.role === 'admin') {
    if (actorCampusCtx?.isBranchLocked) {
      // Admin Phân hiệu chỉ quản lý nhân sự trong phân hiệu, không cấp thêm Admin hay Hiệu trưởng toàn trường
      if (['teacher', 'accountant', 'chef', 'guard', 'hr'].includes(role)) return true;
      if (role === 'principal' && requestedPosition === 'vice_principal') return true;
      return false;
    }
    // Admin Tổng tại Cơ sở chính được cấp cả Admin Phân hiệu (role === 'admin') lẫn đầy đủ vai trò nhân sự
    return internalRoles.includes(role);
  }
  if (actor?.role === 'hr') {
    if (['teacher', 'accountant', 'chef', 'guard', 'hr'].includes(role)) return true;
    // Nhân sự (HR) được phép bổ nhiệm / thăng chức nhân viên lên Phó Hiệu trưởng, nhưng KHÔNG được tự bổ nhiệm Hiệu trưởng
    if (role === 'principal' && requestedPosition === 'vice_principal') return true;
  }
  return false;
};

/**
 * Kiểm tra hành vi vượt thẩm quyền phân cấp của Nhân sự (HR) hoặc Admin Phân hiệu để trả đúng mã HTTP 403.
 */
const getHrRoleAssignmentForbiddenMessage = (actor, role, requestedPosition = '', actorCampusCtx = null) => {
  if (actor?.role === 'hr') {
    if (role === 'admin') {
      return 'Nhân sự (HR) không có quyền tạo hoặc nâng quyền tài khoản Quản trị viên (Admin)';
    }
    if (role === 'principal' && requestedPosition !== 'vice_principal') {
      return 'Nhân sự (HR) không có quyền tạo hoặc bổ nhiệm tài khoản Hiệu trưởng';
    }
  }
  if (actor?.role === 'admin' && actorCampusCtx?.isBranchLocked) {
    if (role === 'admin') {
      return 'Admin Phân hiệu không có quyền tạo hoặc nâng quyền tài khoản Quản trị viên khác';
    }
    if (role === 'principal' && requestedPosition !== 'vice_principal') {
      return 'Admin Phân hiệu không có quyền tạo hoặc bổ nhiệm tài khoản Hiệu trưởng toàn trường';
    }
  }
  return null;
};

const validateInternalAccount = ({ username, password, profile, role, position = '' }, actor, actorCampusCtx = null) => {
  const unameValid = validateStrictUsername(username);
  if (!unameValid.valid) return unameValid.message;
  const pwdCheck = validatePasswordPolicy(password, { username: unameValid.normalized, email: profile?.email || '' });
  if (!pwdCheck.isValid) return pwdCheck.message;
  const nameCheck = validateVietnamesePersonName(profile?.fullName, { fieldLabel: 'Họ và tên tài khoản' });
  if (!nameCheck.valid) return nameCheck.message;
  profile.fullName = nameCheck.normalized;
  if (profile?.email && (typeof profile.email !== 'string' || profile.email.length > 254 || !emailPattern.test(profile.email.trim()))) return 'Email không hợp lệ';
  if (profile?.phone) {
    const phoneCheck = validateVietnamesePhoneStrict(profile.phone, { fieldLabel: 'Số điện thoại' });
    if (!phoneCheck.valid) return phoneCheck.message;
    profile.phone = phoneCheck.cleaned;
  }
  if (profile?.address) {
    const addrCheck = validateVietnameseAddress(profile.address, { fieldLabel: 'Địa chỉ' });
    if (!addrCheck.valid) return addrCheck.message;
    profile.address = addrCheck.cleaned;
  }
  if (!internalRoles.includes(role) || !canAssignStaffRole(actor, role, position, actorCampusCtx)) return 'Bạn không có quyền gán vai trò này';
  return null;
};

/**
 * Kiểm tra thẩm quyền tác động lên tài khoản nội bộ mục tiêu (bao gồm kiểm soát cách ly phân hiệu).
 */
const checkManageInternalTarget = (actor, account, linkedEmployee = null, actorCampusCtx = null, tenant = null) => {
  if (String(actor?._id) === String(account?._id)) {
    return { statusCode: 409, message: 'Không thể tự thay đổi hoặc thu hồi tài khoản của chính mình' };
  }
  if (actorCampusCtx?.isBranchLocked) {
    const targetCampusName = linkedEmployee?.campus || account?.employeeInfo?.campus || '';
    const targetCampusCode = linkedEmployee?.campusCode || account?.employeeInfo?.campusCode || '';
    const targetCtx = resolveUserCampusContext(account, tenant, linkedEmployee);
    if (!targetCtx.isBranchLocked || !recordMatchesCampus(actorCampusCtx.targetCampus, targetCampusName, targetCampusCode)) {
      return { statusCode: 403, message: `Tài khoản thuộc "${actorCampusCtx.campusName}" không có quyền quản lý tài khoản của phân hiệu khác` };
    }
    if (account?.role === 'admin') {
      return { statusCode: 403, message: 'Admin Phân hiệu không có quyền thay đổi hoặc khóa tài khoản Quản trị viên khác' };
    }
    if (account?.role === 'principal') {
      const targetPos = linkedEmployee?.position || account?.employeeInfo?.position || 'principal';
      if (targetPos !== 'vice_principal') {
        return { statusCode: 403, message: 'Admin Phân hiệu không có quyền thay đổi hoặc khóa tài khoản Hiệu trưởng toàn trường' };
      }
    }
  }
  if (actor?.role === 'hr') {
    if (account?.role === 'admin') {
      return { statusCode: 403, message: 'Nhân sự (HR) không có quyền thay đổi hoặc khóa tài khoản Quản trị viên' };
    }
    if (account?.role === 'principal') {
      const targetPos = linkedEmployee?.position || account?.employeeInfo?.position || 'principal';
      if (targetPos !== 'vice_principal') {
        return { statusCode: 403, message: 'Nhân sự (HR) không có quyền thay đổi hoặc khóa tài khoản Hiệu trưởng' };
      }
    }
  }
  if (account?.role === 'admin') {
    const targetCtx = resolveUserCampusContext(account, tenant, linkedEmployee);
    // Admin Tổng tại Cơ sở chính ĐƯỢC phép sửa/khóa Admin Phân hiệu con (isBranchLocked === true), nhưng không khóa Admin Tổng gốc
    if (!targetCtx.isBranchLocked) {
      return { statusCode: 409, message: 'Không thể thay đổi tài khoản quản trị hệ thống gốc của trường' };
    }
  }
  if (actor?.role === 'principal' && account?.role === 'principal') {
    return { statusCode: 409, message: 'Hiệu trưởng không thể thay đổi tài khoản Hiệu trưởng khác' };
  }
  return null;
};

const writeAudit = (req, action, target, before, after, reason = '', session = null) => {
  const tenantId = req.tenantId || req.user?.tenantId || undefined;
  const cleanReason = typeof reason === 'string' ? reason.trim() : '';
  return AuditLog.create([{
    ...(tenantId ? { tenantId } : {}),
    actorId: req.user._id,
    actorUsername: req.user.username,
    action,
    targetType: 'User',
    targetId: target._id,
    before,
    after,
    reason: cleanReason,
    requestId: req.header('X-Request-Id') || undefined
  }], session ? { session } : {}).then(([log]) => log);
};

const runLinkedAccountTransaction = (operation) => runSafeTransaction(
  operation,
  'MongoDB phải chạy Replica Set để đồng bộ tài khoản và hồ sơ nhân sự'
);

const findParent = async (req, id) => {
  if (!mongoose.isValidObjectId(id)) return null;
  const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
  return User.findOne({ _id: id, role: 'parent', ...tenantFilter });
};

const listParents = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const targetTenantId = tenantContext.isSaaS ? tenantContext.tenantId : null;
    const filter = { role: 'parent', ...tenantFilter };
    const scopedClassIds = await getScopedClassroomIds(req, tenantFilter);
    if (scopedClassIds !== null) {
      const scopedStudents = scopedClassIds.length
        ? await Student.find({ ...tenantFilter, classroomId: { $in: scopedClassIds } }).select('_id').lean()
        : [];
      filter['parentInfo.studentIds'] = { $in: scopedStudents.map((s) => s._id) };
    }
    if (req.query.status) {
      if (!manageableStatuses.includes(req.query.status)) {
        return res.status(400).json({ message: 'Trạng thái lọc không hợp lệ' });
      }
      filter.status = req.query.status;
    }

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [
        { username: regex },
        { 'profile.fullName': regex },
        { 'profile.phone': regex },
        { 'profile.email': regex }
      ];
    }

    // NOTE (ADM-07): Truy vấn GET chỉ được phép đọc dữ liệu (`dryRun: true`), tuyệt đối không tự động ghi DB.
    // Việc tạo mới / liên kết tài khoản Phụ huynh hàng loạt chỉ thực thi khi Quản trị bấm xác nhận đồng bộ (`POST /parents/auto-sync`).
    let syncSummary = null;
    if (req.query.includeSyncSummary === '1' || req.query.dryRun === 'true' || req.query.dryRun === '1') {
      syncSummary = await previewOrExecuteSchoolParentSync({ tenantId: targetTenantId, dryRun: true });
    }

    const hasExplicitPagination = req.query.page !== undefined || req.query.limit !== undefined;
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = hasExplicitPagination
      ? Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50))
      : 200;

    const [parents, total] = await Promise.all([
      User.find(filter)
        .select('username status profile parentInfo createdAt lastLogin')
        .populate('parentInfo.requestedClassroomId', 'name fullName ageGroup')
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      User.countDocuments(filter)
    ]);

    const allStudentIds = [
      ...new Set(
        parents.flatMap((p) => (p.parentInfo?.studentIds || []).map(String))
      )
    ];

    const linkedStudentsList = allStudentIds.length > 0
      ? await Student.find({ _id: { $in: allStudentIds }, ...tenantFilter })
        .select('_id fullName studentCode className status')
        .lean()
      : [];
    const studentMap = new Map(linkedStudentsList.map((s) => [String(s._id), s]));

    return res.json({
      data: parents.map((p) => serializeParent(p, studentMap)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit))
      },
      ...(syncSummary ? { syncSummary } : {})
    });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ message: error.message });
    }
    logUnexpectedControllerError('List parent accounts failed:', error.message);
    return res.status(500).json({ message: 'Không thể tải danh sách tài khoản phụ huynh' });
  }
};

/**
 * Tạo trực tiếp tài khoản Phụ huynh do nhà trường cấp (bỏ bước chờ phê duyệt — kích hoạt ngay `status: 'active'`).
 * - Ưu tiên Số điện thoại hoặc Email làm `username` (mật khẩu mặc định `12345678` nếu để trống).
 * - Nếu SĐT / Email trùng với tài khoản Phụ huynh đã tồn tại trong trường, tự động cộng dồn (`$addToSet`) con mới vào tài khoản đó.
 */
const createParentAccount = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const targetTenantId = tenantContext.isSaaS ? tenantContext.tenantId : null;

    const body = safeBodyOf(req);
    const { username, password, profile = {}, studentIds = [], registrationNote = '' } = body;
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
      return res.status(422).json({ message: 'Hồ sơ phụ huynh không hợp lệ' });
    }
    const parentNameCheck = validateVietnamesePersonName(profile?.fullName, { fieldLabel: 'Họ và tên phụ huynh' });
    if (!parentNameCheck.valid) {
      return res.status(422).json({ message: parentNameCheck.message });
    }
    profile.fullName = parentNameCheck.normalized;
    if (profile?.email && (typeof profile.email !== 'string' || profile.email.length > 254 || !emailPattern.test(profile.email.trim()))) {
      return res.status(422).json({ message: 'Email phụ huynh không hợp lệ' });
    }
    if (profile?.phone) {
      const parentPhoneCheck = validateVietnamesePhoneStrict(profile.phone, { fieldLabel: 'Số điện thoại phụ huynh' });
      if (!parentPhoneCheck.valid) {
        return res.status(422).json({ message: parentPhoneCheck.message });
      }
      profile.phone = parentPhoneCheck.cleaned;
    }

    const normPhone = normalizeParentPhoneUsername(profile?.phone);
    const normEmail = normalizeParentEmailUsername(profile?.email);
    const rawUsername = typeof username === 'string' ? username.trim() : '';
    const resolvedUsername = rawUsername
      ? (normalizeParentPhoneUsername(rawUsername) || normalizeParentEmailUsername(rawUsername) || rawUsername)
      : (normPhone || normEmail);

    const isParentLoginValid =
      Boolean(resolvedUsername) &&
      resolvedUsername.length >= 3 &&
      resolvedUsername.length <= 120 &&
      (usernamePattern.test(resolvedUsername) || emailPattern.test(resolvedUsername));

    if (!isParentLoginValid) {
      return res.status(422).json({
        message: 'Vui lòng nhập Số điện thoại hoặc Email hợp lệ để làm tên đăng nhập phụ huynh'
      });
    }

    const effectivePassword =
      typeof password === 'string' && password.trim()
        ? password.trim()
        : generateSecureTemporaryPassword(12);
    const parentPwdCheck = validatePasswordPolicy(effectivePassword, {
      username: resolvedUsername,
      email: normEmail || ''
    });
    if (!parentPwdCheck.isValid) {
      return res.status(422).json({ message: parentPwdCheck.message });
    }

    if (!Array.isArray(studentIds) || studentIds.some((id) => !mongoose.isValidObjectId(id))) {
      return res.status(400).json({ message: 'Danh sách mã học sinh liên kết không hợp lệ' });
    }

    const uniqueStudentIds = [...new Set(studentIds.map(String))];
    let validStudents = [];
    if (uniqueStudentIds.length > 0) {
      validStudents = await Student.find({
        _id: { $in: uniqueStudentIds },
        status: { $in: ['enrolled', 'pending_admission', 'temporarily_absent'] },
        ...tenantFilter
      })
        .select('_id fullName studentCode className status')
        .lean();
      if (validStudents.length !== uniqueStudentIds.length) {
        return res.status(400).json({ message: 'Có học sinh không tồn tại hoặc không thuộc danh sách đang học của trường' });
      }
    }
    const studentMap = new Map(validStudents.map((s) => [String(s._id), s]));

    // Chặn trường hợp Email của phụ huynh trùng với Email hoặc Username đã tồn tại trên hệ thống (ngoại trừ gộp con cùng trường)
    if (normEmail) {
      const staffEmailConflict = await checkAccountIdentityConflict({
        tenantFilter,
        email: normEmail,
        ignoreParentEmailMatch: true
      });
      if (staffEmailConflict.hasConflict) {
        return res.status(409).json({
          success: false,
          code: staffEmailConflict.code,
          field: 'email',
          message: staffEmailConflict.message
        });
      }
    }

    // Đối chiếu xem Phụ huynh này đã có tài khoản trong trường theo username, SĐT hoặc Email chưa
    const duplicateParentOr = [{ username: resolvedUsername }];
    if (normPhone) {
      duplicateParentOr.push({ username: normPhone }, { 'profile.phone': normPhone });
    }
    if (normEmail) {
      duplicateParentOr.push({ username: normEmail }, { 'profile.email': normEmail });
    }

    const existingSameParent = await User.findOne({
      ...tenantFilter,
      role: 'parent',
      $or: duplicateParentOr
    });

    if (existingSameParent) {
      if (uniqueStudentIds.length === 0) {
        return res.status(409).json({
          message: `Phụ huynh này đã có tài khoản (@${existingSameParent.username}). Hãy chọn tài khoản đó trong danh sách để gắn thêm con.`
        });
      }

      const beforeIds = (existingSameParent.parentInfo?.studentIds || []).map(String);
      const mergedSet = new Set([...beforeIds, ...uniqueStudentIds]);
      existingSameParent.parentInfo = {
        ...(existingSameParent.parentInfo?.toObject?.() || existingSameParent.parentInfo || {}),
        studentIds: [...mergedSet]
      };
      if (existingSameParent.status === 'inactive') {
        existingSameParent.status = 'active';
      }
      if (!existingSameParent.profile?.phone && normPhone) {
        existingSameParent.profile.phone = normPhone;
      }
      if (!existingSameParent.profile?.email && normEmail) {
        existingSameParent.profile.email = normEmail;
      }
      await existingSameParent.save();
      await syncParentStudentReverseLinks({
        parentId: existingSameParent._id,
        addedStudentIds: uniqueStudentIds,
        normPhone,
        normEmail,
        tenantFilter
      });

      await writeAudit(
        req,
        'PARENT_STUDENTS_LINKED',
        existingSameParent,
        { studentIds: beforeIds },
        { studentIds: [...mergedSet] },
        'Tự động gộp thêm học sinh vào tài khoản phụ huynh trùng SĐT/Email'
      );

      const allMergedDocs = await Student.find({
        _id: { $in: [...mergedSet] },
        ...tenantFilter
      })
        .select('_id fullName studentCode className status')
        .lean();
      const mergedMap = new Map(allMergedDocs.map((s) => [String(s._id), s]));

      return res.status(200).json({
        mergedExisting: true,
        message: `Số điện thoại/Email này đã có tài khoản @${existingSameParent.username}. Đã tự động gắn thêm bé vào chung tài khoản phụ huynh (${mergedSet.size} con)!`,
        data: serializeParent(existingSameParent, mergedMap)
      });
    }

    // Kiểm tra xem username có bị trùng trên toàn hệ thống không (nếu phụ huynh gõ tay username cụ thể thì báo trùng ngay; nếu tự sinh từ SĐT thì thử tiền tố ph.)
    let finalUsername = resolvedUsername;
    const parentUserConflict = await checkAccountIdentityConflict({
      tenantFilter,
      username: finalUsername,
      ignoreParentEmailMatch: true
    });
    if (parentUserConflict.hasConflict) {
      if (rawUsername) {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_USERNAME',
          field: 'username',
          message: parentUserConflict.message
        });
      }
      const altCandidate = normEmail && normEmail !== finalUsername ? normEmail : `ph.${finalUsername}`;
      const altConflict = await checkAccountIdentityConflict({
        tenantFilter,
        username: altCandidate,
        ignoreParentEmailMatch: true
      });
      if (altConflict.hasConflict) {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_USERNAME',
          field: 'username',
          message: 'Tên đăng nhập đã tồn tại trên hệ thống. Vui lòng nhập tên tài khoản khác.'
        });
      }
      finalUsername = altCandidate;
    }

    const passwordHash = await hashPassword(effectivePassword);
    const createdParent = await User.create({
      username: finalUsername,
      passwordHash,
      role: 'parent',
      status: 'active',
      permissions: [],
      tenantId: targetTenantId,
      profile: {
        fullName: profile.fullName.trim(),
        phone: normPhone || String(profile.phone || '').trim(),
        email: normEmail || String(profile.email || '').trim().toLowerCase()
      },
      parentInfo: {
        studentIds: uniqueStudentIds,
        registrationNote: (typeof registrationNote === 'string' && registrationNote.trim() ? registrationNote.trim() : 'Tài khoản do nhà trường cấp trực tiếp').slice(0, 300)
      },
      handoverSlip: {
        issuedAt: new Date(),
        issuedBy: req.user._id,
        issuedByName: req.user.profile?.fullName || req.user.username || 'Quản trị trường',
        issueType: 'new_account',
        encryptedPassword: encryptHandoverPassword(targetTenantId, effectivePassword),
        deliveredAt: null,
        deliveredByName: '',
        passwordChangedByUser: false
      }
    });

    await syncParentStudentReverseLinks({
      parentId: createdParent._id,
      addedStudentIds: uniqueStudentIds,
      normPhone: createdParent.profile?.phone || '',
      normEmail: createdParent.profile?.email || '',
      tenantFilter
    });

    await writeAudit(req, 'PARENT_ACCOUNT_CREATED', createdParent, {}, {
      username: createdParent.username,
      status: createdParent.status,
      studentIds: uniqueStudentIds
    });

    return res.status(201).json({
      message: `Đã cấp tài khoản phụ huynh @${createdParent.username} (mật khẩu khởi tạo: ${effectivePassword}).`,
      data: serializeParent(createdParent, studentMap)
    });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ message: error.message });
    }
    if (error?.code === 11000) {
      return res.status(409).json({ message: 'Tên đăng nhập phụ huynh đã tồn tại' });
    }
    logUnexpectedControllerError('Create parent account failed:', error.message);
    return res.status(500).json({ message: 'Không thể tạo tài khoản phụ huynh' });
  }
};

const linkParentStudents = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const body = safeBodyOf(req);
    const parent = await findParent(req, req.params.id);
    if (!parent) return res.status(404).json({ message: 'Không tìm thấy tài khoản phụ huynh' });

    const suppliedIds = body.studentIds;
    if (!Array.isArray(suppliedIds) || suppliedIds.some((id) => !mongoose.isValidObjectId(id))) {
      return res.status(400).json({ message: 'studentIds phải là danh sách mã học sinh hợp lệ' });
    }
    const uniqueIds = [...new Set(suppliedIds.map(String))];
    let validStudents = [];
    if (uniqueIds.length > 0) {
      validStudents = await Student.find({
        _id: { $in: uniqueIds },
        status: { $in: ['enrolled', 'pending_admission', 'temporarily_absent'] },
        ...tenantFilter
      })
        .select('_id fullName studentCode className status')
        .lean();
      if (validStudents.length !== uniqueIds.length) {
        return res.status(400).json({ message: 'Có học sinh không tồn tại hoặc không còn theo học tại trường' });
      }
    }
    const studentMap = new Map(validStudents.map((s) => [String(s._id), s]));

    const before = { studentIds: (parent.parentInfo?.studentIds || []).map(String) };
    const removedIds = before.studentIds.filter((sid) => !uniqueIds.includes(sid));
    const addedIds = uniqueIds.filter((sid) => !before.studentIds.includes(sid));

    await runSafeTransaction(async (session) => {
      parent.parentInfo = { ...(parent.parentInfo?.toObject?.() || parent.parentInfo || {}), studentIds: uniqueIds };
      if (parent.status === 'inactive' && uniqueIds.length > 0) {
        parent.status = 'active';
      }
      await parent.save(session ? { session } : undefined);
      await syncParentStudentReverseLinks({
        parentId: parent._id,
        addedStudentIds: addedIds,
        removedStudentIds: removedIds,
        normPhone: parent.profile?.phone || '',
        normEmail: parent.profile?.email || '',
        tenantFilter,
        session
      });
    });

    const after = { studentIds: uniqueIds };
    await writeAudit(req, 'PARENT_STUDENTS_LINKED', parent, before, after, typeof body.reason === 'string' ? body.reason : '');
    return res.json({
      message: `Đã cập nhật liên kết (${uniqueIds.length} học sinh) cho tài khoản @${parent.username}.`,
      data: serializeParent(parent, studentMap)
    });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ message: error.message });
    }
    logUnexpectedControllerError('Link parent students failed:', error.message);
    return res.status(500).json({ message: 'Không thể liên kết học sinh cho phụ huynh' });
  }
};

/**
 * Xem trước số lượng tài khoản Phụ huynh sẽ được tự động tạo & gộp con từ danh sách Học sinh đang theo học.
 */
const previewAutoSyncParentAccounts = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const targetTenantId = tenantContext.isSaaS ? tenantContext.tenantId : null;
    const classroomId = typeof req.query.classroomId === 'string' ? req.query.classroomId.trim() : '';

    if (classroomId) {
      if (!mongoose.isValidObjectId(classroomId)) {
        return res.status(400).json({ success: false, message: 'ID lớp học không hợp lệ' });
      }
      const clsExists = await Classroom.exists({ _id: classroomId, ...tenantFilter });
      if (!clsExists) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy lớp học trong trường' });
      }
    }

    const summary = await previewOrExecuteSchoolParentSync({
      tenantId: targetTenantId,
      classroomId,
      dryRun: true
    });

    return res.json({ success: true, data: summary });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ success: false, message: error.message });
    }
    logUnexpectedControllerError('Preview auto-sync parent accounts failed:', error.message);
    return res.status(500).json({ success: false, message: 'Không thể kiểm tra đồng bộ tài khoản phụ huynh' });
  }
};

/**
 * Thực thi tự động tạo & gộp tài khoản Phụ huynh hàng loạt từ danh sách Học sinh của trường (hoặc 1 lớp):
 * - Ưu tiên Phụ huynh 1 làm chính.
 * - Dùng Số điện thoại hoặc Email làm `username`, mật khẩu mặc định `12345678`.
 * - Nếu SĐT/Email trùng với phụ huynh đã có tài khoản -> tự động add thêm con vào tài khoản đó.
 */
const autoSyncParentAccounts = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const targetTenantId = tenantContext.isSaaS ? tenantContext.tenantId : null;
    const body = safeBodyOf(req);
    const classroomId = typeof body.classroomId === 'string' ? body.classroomId.trim() : '';
    const isDryRun =
      body.dryRun === true ||
      body.dryRun === 'true' ||
      req.query?.dryRun === 'true' ||
      req.query?.dryRun === '1';

    if (classroomId) {
      if (!mongoose.isValidObjectId(classroomId)) {
        return res.status(400).json({ success: false, message: 'ID lớp học không hợp lệ' });
      }
      const clsExists = await Classroom.exists({ _id: classroomId, ...tenantFilter });
      if (!clsExists) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy lớp học trong trường' });
      }
    }

    if (isDryRun) {
      const summary = await previewOrExecuteSchoolParentSync({
        tenantId: targetTenantId,
        classroomId,
        dryRun: true
      });
      return res.json({
        success: true,
        dryRun: true,
        data: summary
      });
    }

    const result = await runSafeTransaction(async (session) => {
      const syncStats = await previewOrExecuteSchoolParentSync({
        tenantId: targetTenantId,
        classroomId,
        dryRun: false,
        session
      });

      await writeAudit(
        req,
        'PARENT_ACCOUNTS_AUTO_SYNCED',
        req.user,
        {},
        {
          classroomId: classroomId || 'ALL',
          createdCount: syncStats.createdCount,
          linkedCount: syncStats.linkedCount,
          newlyLinkedStudentCount: syncStats.newlyLinkedStudentCount
        },
        'Đồng bộ tự động khởi tạo & gộp tài khoản Phụ huynh từ danh sách Học sinh',
        session
      );

      return syncStats;
    }, 'Không thể thực thi giao dịch đồng bộ tài khoản phụ huynh');

    const parts = [];
    if (result.createdCount > 0) {
      parts.push(`tạo mới ${result.createdCount} tài khoản Phụ huynh (mật khẩu mặc định ${result.defaultPassword})`);
    }
    if (result.linkedCount > 0) {
      parts.push(`gộp thêm con vào ${result.linkedCount} tài khoản Phụ huynh đã có`);
    }

    const message = parts.length > 0
      ? `Đã hoàn tất đồng bộ: ${parts.join(' và ')}.`
      : result.missingContactCount > 0
        ? `Tất cả học sinh đủ thông tin đã có tài khoản Phụ huynh (còn ${result.missingContactCount} học sinh chưa khai báo SĐT/Email phụ huynh).`
        : 'Tất cả học sinh đang theo học đều đã được cấp và liên kết tài khoản Phụ huynh đầy đủ.';

    return res.json({
      success: true,
      message,
      data: result
    });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ success: false, message: error.message });
    }
    logUnexpectedControllerError('Auto-sync parent accounts failed:', error.message);
    return res.status(500).json({ success: false, message: 'Không thể tự động tạo tài khoản phụ huynh' });
  }
};

const updateParentStatus = async (req, res) => {
  try {
    const body = safeBodyOf(req);
    const { status, reason = '' } = body;
    if (!manageableStatuses.includes(status)) {
      return res.status(400).json({ message: 'Chỉ có thể đặt trạng thái hoạt động, chờ kích hoạt hoặc tạm ngưng' });
    }
    const parent = await findParent(req, req.params.id);
    if (!parent) return res.status(404).json({ message: 'Không tìm thấy tài khoản phụ huynh' });
    if (status === 'active' && !(parent.parentInfo?.studentIds || []).length) {
      return res.status(400).json({ message: 'Cần liên kết ít nhất một hồ sơ học sinh trước khi kích hoạt tài khoản' });
    }

    const before = { status: parent.status, authVersion: parent.authVersion || 0 };
    if (parent.status !== status) {
      parent.status = status;
      parent.authVersion = (parent.authVersion || 0) + 1;
      await parent.save();
      await writeAudit(req, 'USER_STATUS_CHANGED', parent, before, { status: parent.status, authVersion: parent.authVersion }, reason);
    }
    return res.json({ message: 'Đã cập nhật trạng thái tài khoản phụ huynh', data: serializeParent(parent) });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ message: error.message });
    }
    logUnexpectedControllerError('Update parent status failed:', error.message);
    return res.status(500).json({ message: 'Không thể cập nhật trạng thái tài khoản phụ huynh' });
  }
};

const listInternalAccounts = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));

    const filter = {
      role: { $in: internalRoles },
      ...tenantFilter
    };

    const effectiveReadCampus = resolveEffectiveReadCampus(req);
    if (effectiveReadCampus) {
      const empCampusFilter = mergeFilterWithCampus({ ...tenantFilter }, buildCampusMongoCondition(effectiveReadCampus));
      const matchedCampusEmps = await Employee.find(empCampusFilter).select('userId').lean();
      const matchedUserIds = matchedCampusEmps.map((e) => e.userId).filter(Boolean);
      const userCampusCond = buildCampusMongoCondition(effectiveReadCampus, {
        codeField: 'employeeInfo.campusCode',
        nameField: 'employeeInfo.campus'
      });
      const userOr = [...(userCampusCond.$or || [userCampusCond]).filter((c) => Object.keys(c).length > 0)];
      if (matchedUserIds.length) {
        userOr.push({ _id: { $in: matchedUserIds } });
      }
      filter.$and = [...(filter.$and || []), { $or: userOr }];
    }

    if (req.query.status) {
      if (!manageableStatuses.includes(req.query.status)) {
        return res.status(400).json({ success: false, message: 'Trạng thái lọc không hợp lệ' });
      }
      filter.status = req.query.status;
    }

    if (req.query.role) {
      if (!internalRoles.includes(req.query.role)) {
        return res.status(400).json({ success: false, message: 'Vai trò lọc không hợp lệ' });
      }
      filter.role = req.query.role;
    }

    if (req.query.position && typeof req.query.position === 'string' && req.query.position.trim()) {
      filter['employeeInfo.position'] = req.query.position.trim();
    }

    if (req.query.group === 'leadership') {
      filter.$and = [
        ...(filter.$and || []),
        {
          $or: [
            { role: 'principal' },
            { role: 'teacher', 'employeeInfo.position': { $in: ['head_teacher', 'youth_leader', 'general_supervisor'] } }
          ]
        }
      ];
    } else if (req.query.group === 'classroom_teacher') {
      filter.role = 'teacher';
      filter['employeeInfo.position'] = { $nin: ['head_teacher', 'youth_leader', 'general_supervisor'] };
    }

    if (req.query.search && typeof req.query.search === 'string' && req.query.search.trim()) {
      const escaped = buildVietnameseSearchRegex(req.query.search.trim().slice(0, 120));
      if (escaped) {
        const searchOr = [
          { username: { $regex: escaped, $options: 'i' } },
          { 'profile.fullName': { $regex: escaped, $options: 'i' } },
          { 'profile.phone': { $regex: escaped, $options: 'i' } },
          { 'profile.email': { $regex: escaped, $options: 'i' } },
          { 'employeeInfo.employeeId': { $regex: escaped, $options: 'i' } }
        ];
        if (filter.$and) {
          filter.$and.push({ $or: searchOr });
        } else {
          filter.$or = searchOr;
        }
      }
    }

    const [accounts, total] = await Promise.all([
      User.find(filter)
        .select('username role status campusScope profile employeeInfo createdAt lastLogin accessStatusInfo')
        .sort(req.query.sortBy === 'name' ? { role: 1, 'profile.fullName': 1, username: 1 } : { createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      User.countDocuments(filter)
    ]);

    const accountIds = accounts.map((account) => account._id);
    const employees = await Employee.find({
      userId: { $in: accountIds },
      ...tenantFilter
    })
      .select('userId employeeCode position campus campusCode departmentCode departmentName')
      .lean();

    const employeeByUserId = new Map(employees.map((employee) => [String(employee.userId), employee]));

    // Nếu trang quản trị yêu cầu kèm dữ liệu đa phương tiện (includeMeta=1): tải ảnh khuôn mặt chấm công + thống kê tổng + ứng viên chưa gắn TK (0 rò rỉ lương)
    const faceByEmployeeDocId = new Map();
    let summary = undefined;
    let unlinkedEmployees = undefined;
    let campuses = undefined;

    if (req.query.includeMeta === '1') {
      const hasObjectIdTenant = Boolean(tenantFilter.tenantId && mongoose.isValidObjectId(tenantFilter.tenantId));
      const empDocIds = employees.map((e) => String(e._id));

      const unlinkedFilter = effectiveReadCampus
        ? mergeFilterWithCampus({ userId: null, status: { $ne: 'resigned' }, ...tenantFilter }, buildCampusMongoCondition(effectiveReadCampus))
        : { userId: null, status: { $ne: 'resigned' }, ...tenantFilter };
      const statsMatchFilter = effectiveReadCampus
        ? { ...filter, status: { $exists: true } }
        : { role: { $in: internalRoles }, ...tenantFilter };

      const [faceProfiles, roleStatusStats, rawUnlinked, tenantDoc] = await Promise.all([
        hasObjectIdTenant && empDocIds.length > 0
          ? BiometricFaceProfile.find({
            tenantId: tenantFilter.tenantId,
            subjectType: 'EMPLOYEE',
            subjectId: { $in: empDocIds }
          })
            .select('subjectId mimeType imageBase64')
            .lean()
          : Promise.resolve([]),
        User.aggregate([
          { $match: statsMatchFilter },
          {
            $group: {
              _id: { role: '$role', status: '$status' },
              count: { $sum: 1 }
            }
          }
        ]),
        Employee.find(unlinkedFilter)
          .select('_id employeeCode fullName phone email position campus campusCode departmentCode departmentName')
          .sort({ fullName: 1 })
          .limit(200)
          .lean(),
        hasObjectIdTenant
          ? Tenant.findById(tenantFilter.tenantId).select('name campuses').lean()
          : Promise.resolve(null)
      ]);
      campuses = effectiveReadCampus
        ? [effectiveReadCampus.name]
        : resolveValidTenantCampus(tenantDoc, '').validCampusNames;

      faceProfiles.forEach((fp) => {
        if (fp.imageBase64) {
          faceByEmployeeDocId.set(String(fp.subjectId), `data:${fp.mimeType || 'image/jpeg'};base64,${fp.imageBase64}`);
        }
      });

      const unlinkedIds = rawUnlinked.map((e) => String(e._id));
      const unlinkedFaceMap = new Map();
      if (hasObjectIdTenant && unlinkedIds.length > 0) {
        const unlinkedFaces = await BiometricFaceProfile.find({
          tenantId: tenantFilter.tenantId,
          subjectType: 'EMPLOYEE',
          subjectId: { $in: unlinkedIds }
        })
          .select('subjectId mimeType imageBase64')
          .lean();
        unlinkedFaces.forEach((fp) => {
          if (fp.imageBase64) {
            unlinkedFaceMap.set(String(fp.subjectId), `data:${fp.mimeType || 'image/jpeg'};base64,${fp.imageBase64}`);
          }
        });
      }

      unlinkedEmployees = rawUnlinked.map((emp) => {
        const pos = emp.position || 'teacher';
        const deptCode = normalizeDepartmentCode(emp.departmentCode || emp.departmentName, pos);
        return {
          _id: emp._id,
          employeeCode: emp.employeeCode,
          fullName: emp.fullName,
          phone: emp.phone || '',
          email: emp.email || '',
          position: pos,
          campus: emp.campus || 'Cơ sở chính',
          departmentCode: deptCode,
          departmentName: emp.departmentName || getDepartmentLabel(deptCode, pos),
          faceDataUrl: unlinkedFaceMap.get(String(emp._id)) || ''
        };
      });

      const stats = {
        totalAll: 0,
        activeCount: 0,
        suspendedCount: 0,
        inactiveCount: 0,
        unlinkedEmployeeCount: unlinkedEmployees.length,
        byRole: { admin: 0, principal: 0, teacher: 0, accountant: 0, hr: 0, chef: 0, guard: 0 }
      };
      roleStatusStats.forEach((row) => {
        const c = Number(row.count || 0);
        stats.totalAll += c;
        if (row._id?.status === 'active') stats.activeCount += c;
        else if (row._id?.status === 'suspended') stats.suspendedCount += c;
        else if (row._id?.status === 'inactive') stats.inactiveCount += c;
        if (row._id?.role && stats.byRole[row._id.role] !== undefined) {
          stats.byRole[row._id.role] += c;
        }
      });
      summary = stats;
    }

    return res.json({
      success: true,
      data: accounts.map((account) => {
        const emp = employeeByUserId.get(String(account._id)) || null;
        // Bảo mật cách ly multi-tenant: nếu user không có Employee hợp lệ thuộc cùng tenant (VD dữ liệu bị lệch), không dùng employeeInfo rò rỉ
        const safeAccount = !emp && account.role !== 'admin'
          ? { ...account, employeeInfo: { ...account.employeeInfo, position: '' } }
          : account;
        const faceUrl = emp ? (faceByEmployeeDocId.get(String(emp._id)) || '') : '';
        return serializeInternalAccount(safeAccount, emp, faceUrl, req.tenant);
      }),
      ...(summary ? { summary } : {}),
      ...(unlinkedEmployees ? { unlinkedEmployees } : {}),
      ...(campuses ? { campuses } : {}),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ success: false, message: error.message });
    }
    logUnexpectedControllerError('List internal accounts failed:', error.message);
    return res.status(500).json({ success: false, message: 'Không thể tải danh sách tài khoản nội bộ' });
  }
};

const createInternalAccount = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const targetTenantId = tenantContext.isSaaS ? tenantContext.tenantId : null;

    const body = safeBodyOf(req);
    const { username, profile = {}, role, existingEmployeeId, position, campus, departmentCode, departmentName } = body;
    const password =
      typeof body.password === 'string' && body.password.trim()
        ? body.password.trim()
        : generateSecureTemporaryPassword(12);
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
      return res.status(422).json({ success: false, message: 'Hồ sơ tài khoản không hợp lệ' });
    }
    if (position !== undefined && position !== null && typeof position !== 'string') {
      return res.status(422).json({ success: false, message: 'Chức danh công việc không hợp lệ' });
    }
    if (body.employeeCode !== undefined && body.employeeCode !== null && typeof body.employeeCode !== 'string') {
      return res.status(422).json({ success: false, message: 'Mã nhân viên không hợp lệ' });
    }
    const actorCampusCtx = getReqCampusContext(req);
    const requestedPosition = position ? position.trim() : '';
    const hrForbiddenCreate = getHrRoleAssignmentForbiddenMessage(req.user, role, requestedPosition, actorCampusCtx);
    if (hrForbiddenCreate) {
      return res.status(403).json({ success: false, message: hrForbiddenCreate });
    }
    const validationError = validateInternalAccount({ username, password, profile, role, position: requestedPosition }, req.user, actorCampusCtx);
    if (validationError) return res.status(422).json({ success: false, message: validationError });

    if (requestedPosition && !validPositionsByRole[role]?.includes(requestedPosition)) {
      return res.status(422).json({ success: false, message: 'Chức danh công việc không phù hợp với nhóm vai trò đã chọn' });
    }
    const effectivePosition = requestedPosition || positionByRole[role] || 'teacher';
    const tenantDoc = targetTenantId && mongoose.isValidObjectId(targetTenantId)
      ? await Tenant.findById(targetTenantId).select('name campuses quotas').lean()
      : null;
    if (tenantDoc && !req.tenant) req.tenant = tenantDoc;
    const validCampus = assertCampusWriteAccess(req, body.campusCode || campus);
    const cleanCampus = validCampus.name;
    const cleanCampusCode = validCampus.code;
    if (
      role === 'admin' &&
      (cleanCampusCode === 'CS-CHINH' || cleanCampus.trim().toLowerCase() === 'cơ sở chính')
    ) {
      return res.status(422).json({
        success: false,
        message: 'Bạn không có quyền gán vai trò này (chỉ bổ nhiệm Quản trị viên cho Phân hiệu con)'
      });
    }
    const effectiveCampusScope =
      cleanCampusCode !== 'CS-CHINH' || body.campusScope === 'campus' || role === 'admin'
        ? 'campus'
        : (body.campusScope === 'all' ? 'all' : '');
    if (role === 'admin' && existingEmployeeId) {
      return res.status(422).json({
        success: false,
        message: 'Tài khoản Quản trị viên chỉ dùng để quản trị vận hành hệ thống, không gắn với hồ sơ chấm công hay bảng lương nhân sự. Vui lòng cấp tài khoản nhân sự cá nhân riêng.'
      });
    }
    const payrollRoleForEmployee = role === 'admin' ? 'principal' : role;
    const cleanDepartmentCode = normalizeDepartmentCode(departmentCode || departmentName, effectivePosition);
    const cleanDepartmentName = getDepartmentLabel(cleanDepartmentCode, effectivePosition);

    if (existingEmployeeId !== undefined && existingEmployeeId !== null && existingEmployeeId !== '' && !mongoose.isValidObjectId(existingEmployeeId)) {
      return res.status(400).json({ success: false, message: 'ID hồ sơ nhân sự liên kết không hợp lệ' });
    }

    const normalizedUsername = normalizeLoginUsername(username, { stripLeadingAt: true });
    const normalizedEmail = normalizeAccountEmail(profile.email);
    const normalizedStaffPhone = String(profile.phone || '').trim();
    const identityConflict = await checkStaffGlobalIdentityConflict({
      tenantFilter,
      username: normalizedUsername,
      email: normalizedEmail,
      staffPhone: normalizedStaffPhone,
      excludeEmployeeId: existingEmployeeId || null
    });
    if (identityConflict.hasConflict) {
      return res.status(409).json({
        success: false,
        code: identityConflict.code,
        field: identityConflict.field,
        message: identityConflict.message
      });
    }

    const passwordHash = await hashPassword(password);
    const txOpts = (session) => (session ? { session } : {});
    const { account, employee, linkedExisting } = await runLinkedAccountTransaction(async (session) => {
      // Kiểm tra lại lần 2 ngay bên trong Transaction để triệt tiêu race-condition khi nhiều quản trị tạo tài khoản đồng thời
      const txIdentityConflict = await checkStaffGlobalIdentityConflict({
        tenantFilter,
        username: normalizedUsername,
        email: normalizedEmail,
        staffPhone: normalizedStaffPhone,
        excludeEmployeeId: existingEmployeeId || null,
        session
      });
      if (txIdentityConflict.hasConflict) {
        const dupErr = new Error(txIdentityConflict.message);
        dupErr.statusCode = 409;
        dupErr.code = txIdentityConflict.code;
        dupErr.field = txIdentityConflict.field;
        throw dupErr;
      }

      const [createdAccount] = await User.create([{
        username: normalizedUsername,
        passwordHash,
        role,
        campusScope: effectiveCampusScope,
        status: 'active',
        permissions: [],
        tenantId: targetTenantId,
        profile: {
          fullName: profile.fullName.trim(),
          phone: String(profile.phone || '').trim(),
          email: normalizedEmail,
          address: String(profile.address || '').trim()
        },
        handoverSlip: {
          issuedAt: new Date(),
          issuedBy: req.user._id,
          issuedByName: req.user.profile?.fullName || req.user.username || 'Quản trị viên',
          issueType: 'new_account',
          encryptedPassword: encryptHandoverPassword(targetTenantId, password),
          deliveredAt: null,
          deliveredByName: '',
          passwordChangedByUser: false
        }
      }], txOpts(session));

      const rawRequestedCode = typeof body.employeeCode === 'string' ? body.employeeCode.trim().toUpperCase() : '';

      // NOTE: Tài khoản Quản trị Vận hành (`role === 'admin'`) chỉ dùng quản trị hệ thống,
      // tuyệt đối không sinh bản ghi `Employee` để không bị đưa vào Chấm công & Bảng lương.
      if (role === 'admin') {
        createdAccount.employeeInfo = {
          position: effectivePosition,
          departmentCode: cleanDepartmentCode,
          campus: cleanCampus || 'Cơ sở chính',
          campusCode: cleanCampusCode || 'CS-CHINH',
          baseSalary: 0
        };
        await createdAccount.save(txOpts(session));

        await writeAudit(req, 'INTERNAL_ACCOUNT_CREATED', createdAccount, {}, {
          username: createdAccount.username,
          role: createdAccount.role,
          status: createdAccount.status,
          operationalAdminOnly: true
        }, '', session);

        return { account: createdAccount, employee: null, linkedExisting: false };
      }

      // Ưu tiên liên kết với hồ sơ nhân sự có sẵn chưa gắn tài khoản (tránh sinh bản ghi trùng 0đ lương)
      let targetEmployee = null;
      if (existingEmployeeId) {
        targetEmployee = await Employee.findOne({
          _id: existingEmployeeId,
          status: { $ne: 'resigned' },
          ...tenantFilter
        }).session(session || null);
        if (!targetEmployee) {
          const err = new Error('Không tìm thấy hồ sơ nhân sự để liên kết');
          err.statusCode = 404;
          throw err;
        }
        if (targetEmployee.userId) {
          const err = new Error('Hồ sơ nhân sự này đã được liên kết với một tài khoản khác');
          err.statusCode = 409;
          throw err;
        }
      } else if (rawRequestedCode) {
        targetEmployee = await Employee.findOne({
          employeeCode: rawRequestedCode,
          userId: null,
          status: { $ne: 'resigned' },
          ...tenantFilter
        }).session(session || null);
      } else {
        // Tự động khớp với hồ sơ nhân sự sẵn có chưa gắn tài khoản (trùng mã theo username hoặc trùng SĐT + Họ tên)
        const candidateByUsername = await Employee.findOne({
          employeeCode: normalizedUsername.toUpperCase(),
          userId: null,
          status: { $ne: 'resigned' },
          ...tenantFilter
        }).session(session || null);

        if (candidateByUsername) {
          targetEmployee = candidateByUsername;
        } else {
          const cleanDigits = String(profile.phone || '').replace(/\D/g, '');
          const cleanName = profile.fullName.trim().toLowerCase();
          if (cleanDigits.length >= 8 && cleanName) {
            const unlinkedSameTenant = await Employee.find({
              userId: null,
              status: { $ne: 'resigned' },
              ...tenantFilter
            }).session(session || null);
            targetEmployee = unlinkedSameTenant.find(
              (cand) =>
                String(cand.phone || '').replace(/\D/g, '') === cleanDigits &&
                String(cand.fullName || '').trim().toLowerCase() === cleanName
            ) || null;
          }
        }
      }

      let resolvedEmployee = targetEmployee;
      let isLinkedExisting = false;

      if (resolvedEmployee) {
        isLinkedExisting = true;
        resolvedEmployee.userId = createdAccount._id;
        resolvedEmployee.fullName = createdAccount.profile.fullName;
        if (createdAccount.profile.phone) resolvedEmployee.phone = createdAccount.profile.phone;
        if (createdAccount.profile.email) resolvedEmployee.email = createdAccount.profile.email;
        if (cleanCampus) {
          resolvedEmployee.campus = cleanCampus;
          resolvedEmployee.campusCode = cleanCampusCode;
        }
        if (cleanDepartmentCode) {
          resolvedEmployee.departmentCode = cleanDepartmentCode;
          resolvedEmployee.departmentName = cleanDepartmentName;
        }
        resolvedEmployee.payrollRole = payrollRoleForEmployee;
        if (requestedPosition) {
          resolvedEmployee.position = resolveSafeEmployeeSchemaPosition(requestedPosition);
        } else if (!validPositionsByRole[role]?.includes(resolvedEmployee.position)) {
          resolvedEmployee.position = resolveSafeEmployeeSchemaPosition(positionByRole[role] || 'teacher');
        }
        await resolvedEmployee.save(txOpts(session));

        // Đồng bộ phân công lớp học & máy chấm công khi gắn tài khoản đăng nhập cho hồ sơ nhân sự sẵn có
        if (role === 'teacher') {
          await Promise.all([
            Classroom.updateMany(
              { homeroomTeacherId: resolvedEmployee._id, ...tenantFilter },
              { $set: { homeroomTeacherId: createdAccount._id } },
              txOpts(session)
            ),
            Classroom.updateMany(
              { 'teachers.teacherId': resolvedEmployee._id, ...tenantFilter },
              {
                $set: {
                  'teachers.$[elem].teacherId': createdAccount._id,
                  'teachers.$[elem].teacherName': createdAccount.profile.fullName
                }
              },
              { ...(txOpts(session) || {}), arrayFilters: [{ 'elem.teacherId': resolvedEmployee._id }] }
            )
          ]);
        } else {
          await cleanupStaffOperationalAssignments({
            employeeId: resolvedEmployee._id,
            tenantFilter,
            session,
            releaseClassrooms: true,
            cancelFutureShifts: false,
            deactivateDeviceMappings: false
          });
        }
        await backfillEmployeeBiometricUserLink({
          employeeId: resolvedEmployee._id,
          userId: createdAccount._id,
          tenantFilter,
          session
        });
      } else {
        await assertCampusResourceQuota({
          tenant: tenantDoc || req.tenant,
          tenantFilter,
          campusCodeOrName: cleanCampusCode,
          resource: 'staff',
          addCount: 1,
          session
        });
        const employeeCode = rawRequestedCode
          ? await assertPersonCodeAvailable({ code: rawRequestedCode, tenantId: targetTenantId, excludeUserId: createdAccount._id, session })
          : await generateNextPersonCode({ tenantId: targetTenantId, session });

        const [createdEmployee] = await Employee.create([{
          tenantId: targetTenantId,
          userId: createdAccount._id,
          employeeCode,
          fullName: createdAccount.profile.fullName,
          phone: createdAccount.profile.phone,
          email: createdAccount.profile.email,
          campus: cleanCampus || 'Cơ sở chính',
          campusCode: cleanCampusCode || 'CS-CHINH',
          departmentCode: cleanDepartmentCode,
          departmentName: cleanDepartmentName,
          gender: null,
          contractType: null,
          startDate: null,
          qualification: { degree: '', major: '' },
          position: resolveSafeEmployeeSchemaPosition(effectivePosition),
          payrollRole: payrollRoleForEmployee,
          status: 'active',
          salaryConfig: { baseSalary: 0, positionAllowance: 0, lunchAllowance: 0 }
        }], txOpts(session));
        resolvedEmployee = createdEmployee;
      }

      createdAccount.employeeInfo = {
        employeeId: resolvedEmployee.employeeCode,
        position: effectivePosition === 'general_supervisor' ? 'general_supervisor' : (resolvedEmployee.position || effectivePosition),
        departmentCode: resolvedEmployee.departmentCode || cleanDepartmentCode,
        campus: resolvedEmployee.campus || cleanCampus || 'Cơ sở chính',
        campusCode: resolvedEmployee.campusCode || cleanCampusCode || 'CS-CHINH',
        baseSalary: Number(resolvedEmployee.salaryConfig?.baseSalary || 0)
      };
      await createdAccount.save(txOpts(session));

      await writeAudit(req, 'INTERNAL_ACCOUNT_CREATED', createdAccount, {}, {
        username: createdAccount.username,
        role: createdAccount.role,
        status: createdAccount.status,
        employeeCode: resolvedEmployee.employeeCode,
        linkedExistingEmployee: isLinkedExisting
      }, '', session);

      return { account: createdAccount, employee: resolvedEmployee, linkedExisting: isLinkedExisting };
    });

    return res.status(201).json({
      success: true,
      message: linkedExisting
        ? 'Đã tạo tài khoản và gắn với hồ sơ nhân sự có sẵn (giữ nguyên mức lương & hợp đồng)'
        : 'Đã tạo tài khoản và khởi tạo hồ sơ nhân sự mới',
      data: {
        ...serializeInternalAccount(account, employee, '', req.tenant),
        temporaryPassword: password
      }
    });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ success: false, message: error.message });
    }
    if (error?.code === 11000) {
      const keyPattern = error?.keyPattern || {};
      if (keyPattern.username) {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_USERNAME',
          field: 'username',
          message: 'Tên đăng nhập đã tồn tại'
        });
      }
      if (keyPattern['profile.email'] || keyPattern.email) {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_EMAIL',
          field: 'email',
          message: 'Địa chỉ Email đã tồn tại trên hệ thống'
        });
      }
      if (keyPattern.employeeCode) {
        return res.status(409).json({ success: false, message: 'Mã nhân viên đã tồn tại trên hệ thống' });
      }
      if (keyPattern.userId) {
        return res.status(409).json({ success: false, message: 'Hồ sơ nhân sự cho người dùng này đã tồn tại' });
      }
      return res.status(409).json({ success: false, message: 'Dữ liệu tài khoản hoặc nhân sự bị trùng lặp' });
    }
    logUnexpectedControllerError('Create internal account failed:', error.message);
    return res.status(error.statusCode || 500).json({
      success: false,
      ...(error.code ? { code: error.code } : {}),
      ...(error.field ? { field: error.field } : {}),
      message: error.statusCode ? error.message : 'Không thể tạo tài khoản nội bộ'
    });
  }
};

const updateInternalAccountRole = async (req, res) => {
  const body = safeBodyOf(req);
  if (body.position !== undefined && body.position !== null && typeof body.position !== 'string') {
    return res.status(422).json({ success: false, message: 'Chức danh công việc không hợp lệ' });
  }
  const actorCampusCtx = getReqCampusContext(req);
  const requestedPosition = body.position ? body.position.trim() : '';
  const hrForbiddenRole = getHrRoleAssignmentForbiddenMessage(req.user, body.role, requestedPosition, actorCampusCtx);
  if (hrForbiddenRole) {
    return res.status(403).json({ success: false, message: hrForbiddenRole });
  }
  if (!internalRoles.includes(body.role) || !canAssignStaffRole(req.user, body.role, requestedPosition, actorCampusCtx)) {
    return res.status(422).json({ success: false, message: 'Bạn không có quyền gán vai trò này' });
  }
  req.body = {
    role: body.role,
    ...(requestedPosition ? { position: requestedPosition } : {}),
    ...(body.releaseClassroomAssignments === true ? { releaseClassroomAssignments: true } : {})
  };
  return updateInternalAccount(req, res);
};

const updateInternalAccount = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'ID tài khoản không hợp lệ' });
    }

    const account = await User.findOne({
      _id: req.params.id,
      role: { $in: internalRoles },
      ...tenantFilter
    });
    if (!account) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản nội bộ' });
    }

    const actorCampusCtx = getReqCampusContext(req);
    const preCheckBody = safeBodyOf(req);
    const preCheckPrincipalEmp =
      (req.user?.role === 'hr' || actorCampusCtx.isBranchLocked || account.role === 'admin' || preCheckBody.role === 'admin')
        ? await Employee.findOne({ userId: account._id, ...tenantFilter }).select('position campus campusCode').lean()
        : null;
    const targetDenied = checkManageInternalTarget(req.user, account, preCheckPrincipalEmp, actorCampusCtx, req.tenant);
    if (targetDenied) {
      return res.status(targetDenied.statusCode).json({ success: false, message: targetDenied.message });
    }

    const body = safeBodyOf(req);
    const {
      username,
      password,
      profile = {},
      role,
      status,
      position,
      campus,
      departmentCode,
      departmentName,
      releaseClassroomAssignments
    } = body;
    const shouldReleaseClassrooms = releaseClassroomAssignments === true;
    const tenantDocForUpdate = tenantContext.isSaaS && mongoose.isValidObjectId(tenantContext.tenantId)
      ? await Tenant.findById(tenantContext.tenantId).select('name campuses').lean()
      : null;
    const effectiveCheckRole = role !== undefined ? role : account.role;
    if (position !== undefined && position !== null && typeof position !== 'string') {
      return res.status(422).json({ success: false, message: 'Chức danh công việc không hợp lệ' });
    }
    const requestedUpdatePosition = position && position.trim()
      ? position.trim()
      : '';
    if (requestedUpdatePosition && !validPositionsByRole[effectiveCheckRole]?.includes(requestedUpdatePosition)) {
      return res.status(422).json({ success: false, message: 'Chức danh công việc không phù hợp với nhóm vai trò đã chọn' });
    }
    if (username !== undefined) {
      const updUnameCheck = validateStrictUsername(username);
      if (!updUnameCheck.valid) {
        return res.status(422).json({ success: false, message: updUnameCheck.message });
      }
    }
    if (password !== undefined) {
      const updPwdCheck = validatePasswordPolicy(password, {
        username: username !== undefined ? username : account.username,
        email: profile?.email !== undefined ? profile.email : (account.profile?.email || '')
      });
      if (!updPwdCheck.isValid) {
        return res.status(422).json({ success: false, message: updPwdCheck.message });
      }
    }
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
      return res.status(422).json({ success: false, message: 'Hồ sơ tài khoản không hợp lệ' });
    }
    if (profile.fullName !== undefined) {
      const updNameCheck = validateVietnamesePersonName(profile.fullName, { fieldLabel: 'Họ và tên tài khoản' });
      if (!updNameCheck.valid) {
        return res.status(422).json({ success: false, message: updNameCheck.message });
      }
      profile.fullName = updNameCheck.normalized;
    }
    if (profile.phone !== undefined) {
      if (typeof profile.phone !== 'string') {
        return res.status(422).json({ success: false, message: 'Số điện thoại không hợp lệ' });
      }
      const updPhoneCheck = validateVietnamesePhoneStrict(profile.phone, { fieldLabel: 'Số điện thoại' });
      if (!updPhoneCheck.valid) {
        return res.status(422).json({ success: false, message: updPhoneCheck.message });
      }
      profile.phone = updPhoneCheck.cleaned;
    }
    if (profile.address !== undefined && profile.address !== null) {
      const updAddrCheck = validateVietnameseAddress(profile.address, { fieldLabel: 'Địa chỉ' });
      if (!updAddrCheck.valid) {
        return res.status(422).json({ success: false, message: updAddrCheck.message });
      }
      profile.address = updAddrCheck.cleaned;
    }
    if (profile.email !== undefined && (typeof profile.email !== 'string' || (profile.email && (profile.email.length > 254 || !emailPattern.test(profile.email.trim()))))) {
      return res.status(422).json({ success: false, message: 'Email không hợp lệ' });
    }
    const effectivePositionForAuth =
      requestedUpdatePosition || preCheckPrincipalEmp?.position || account.employeeInfo?.position || '';
    if (role !== undefined || (requestedUpdatePosition && effectiveCheckRole === 'principal')) {
      const hrForbiddenUpdateRole = getHrRoleAssignmentForbiddenMessage(
        req.user,
        effectiveCheckRole,
        effectivePositionForAuth,
        actorCampusCtx
      );
      if (hrForbiddenUpdateRole) {
        return res.status(403).json({ success: false, message: hrForbiddenUpdateRole });
      }
      if (
        !internalRoles.includes(effectiveCheckRole) ||
        !canAssignStaffRole(req.user, effectiveCheckRole, effectivePositionForAuth, actorCampusCtx)
      ) {
        return res.status(422).json({ success: false, message: 'Bạn không có quyền gán vai trò này' });
      }
      if (effectiveCheckRole === 'admin') {
        const rawTargetCampus =
          body.campusCode ||
          campus ||
          preCheckPrincipalEmp?.campusCode ||
          preCheckPrincipalEmp?.campus ||
          account.employeeInfo?.campusCode ||
          account.employeeInfo?.campus ||
          '';
        const resolvedUpdateCampus = findCampusInTenant(tenantDocForUpdate || req.tenant, rawTargetCampus);
        const isTargetMain =
          !resolvedUpdateCampus ||
          resolvedUpdateCampus.code === 'CS-CHINH' ||
          String(resolvedUpdateCampus.name || '').trim().toLowerCase() === 'cơ sở chính';
        if (isTargetMain) {
          return res.status(422).json({
            success: false,
            message: 'Bạn không có quyền gán vai trò này (chỉ bổ nhiệm Quản trị viên cho Phân hiệu con)'
          });
        }
      }
    }
    if (status !== undefined && !manageableStatuses.includes(status)) {
      return res.status(422).json({ success: false, message: 'Trạng thái tài khoản không hợp lệ' });
    }

    const nextUsername = username === undefined ? account.username : normalizeLoginUsername(username, { stripLeadingAt: true });
    const nextEmail = profile.email === undefined
      ? normalizeAccountEmail(account.profile?.email)
      : normalizeAccountEmail(profile.email);
    const nextStaffPhone = profile.phone === undefined
      ? String(account.profile?.phone || '').trim()
      : String(profile.phone || '').trim();

    const preUpdateConflict = await checkStaffGlobalIdentityConflict({
      tenantFilter,
      username: nextUsername !== account.username ? nextUsername : '',
      email: nextEmail,
      staffPhone: nextStaffPhone,
      excludeUserId: account._id
    });
    if (preUpdateConflict.hasConflict) {
      return res.status(409).json({
        success: false,
        code: preUpdateConflict.code,
        field: preUpdateConflict.field,
        message: preUpdateConflict.message
      });
    }

    // 1. Initial minimal metadata check to detect alien linkage across the collection (only _id and tenantId)
    const unscopedEmployeeMeta = await Employee.findOne({ userId: account._id }).select('_id tenantId');
    let hasLinkedEmployee = false;

    if (unscopedEmployeeMeta) {
      let isSameTenant = false;
      if (tenantContext.isSaaS) {
        isSameTenant = Boolean(unscopedEmployeeMeta.tenantId && unscopedEmployeeMeta.tenantId.toString() === tenantContext.tenantId.toString());
      } else if (tenantContext.isLegacy) {
        isSameTenant = unscopedEmployeeMeta.tenantId === null || unscopedEmployeeMeta.tenantId === undefined;
      }

      if (!isSameTenant) {
        // Alien/corrupted linkage detected
        return res.status(409).json({
          success: false,
          code: 'CORRUPTED_EMPLOYEE_LINK',
          message: 'Phát hiện liên kết hồ sơ nhân sự ngoại lai không hợp lệ. Vui lòng liên hệ quản trị viên.'
        });
      }

      hasLinkedEmployee = true;
    }

    // 2. If valid linked employee exists, fetch business record scoped to tenant to verify status
    if (hasLinkedEmployee) {
      const linkedEmployee = await Employee.findOne({ userId: account._id, ...tenantFilter }).select('status');
      if (linkedEmployee?.status === 'resigned' && status === 'active') {
        return res.status(409).json({
          success: false,
          message: 'Nhân viên đã nghỉ việc. Cần xử lý hồ sơ tái tuyển dụng trước khi mở lại tài khoản.'
        });
      }
    }

    // 3. Check classroom assignment for teacher: homeroomTeacherId OR teachers.teacherId
    if (!shouldReleaseClassrooms && account.role === 'teacher' && role && role !== 'teacher') {
      const isAssigned = await Classroom.exists({
        status: 'active',
        ...tenantFilter,
        $or: [
          { homeroomTeacherId: account._id },
          { 'teachers.teacherId': account._id }
        ]
      });
      if (isAssigned) {
        return res.status(409).json({
          success: false,
          message: 'Giáo viên đang được phân công lớp. Hãy chuyển phân công lớp trước khi đổi vai trò.'
        });
      }
    }

    const applyUpdate = async (session) => {
      // 1. Re-verify actor inside session: actor must remain in ['admin', 'hr'], active, and within tenant scope
      const currentActor = await User.findOne({
        _id: req.user._id,
        role: { $in: ['admin', 'hr'] },
        status: 'active',
        ...tenantFilter
      }).session(session);
      if (!currentActor) {
        const error = new Error('Tài khoản thực hiện thao tác không còn quyền quản lý tài khoản nội bộ hoặc đã bị khóa/hạ quyền');
        error.statusCode = 403;
        throw error;
      }

      // 2. Re-read target User with tenant scope and internalRoles constraint inside transaction
      const target = await User.findOne({
        _id: account._id,
        role: { $in: internalRoles },
        ...tenantFilter
      }).session(session);
      if (!target) {
        const error = new Error('Không tìm thấy tài khoản nội bộ');
        error.statusCode = 404;
        throw error;
      }

      // 3. Re-verify that no alien employee was concurrently attached (minimal metadata read)
      const unscopedMetaInTx = await Employee.findOne({ userId: target._id }).select('_id tenantId').session(session);
      if (unscopedMetaInTx) {
        let same = false;
        if (tenantContext.isSaaS) {
          same = Boolean(unscopedMetaInTx.tenantId && unscopedMetaInTx.tenantId.toString() === tenantContext.tenantId.toString());
        } else if (tenantContext.isLegacy) {
          same = unscopedMetaInTx.tenantId === null || unscopedMetaInTx.tenantId === undefined;
        }
        if (!same) {
          const error = new Error('Phát hiện liên kết hồ sơ nhân sự ngoại lai không hợp lệ.');
          error.statusCode = 409;
          error.code = 'CORRUPTED_EMPLOYEE_LINK';
          throw error;
        }
      }

      // 4. Re-read linked Employee with tenant scope
      const employee = unscopedMetaInTx
        ? await Employee.findOne({ userId: target._id, ...tenantFilter }).session(session)
        : null;

      // 5. Re-check checkManageInternalTarget on fresh target, employee and actor (prevent targeting Principal, other admins, or self)
      const targetDeniedInTx = checkManageInternalTarget(currentActor, target, employee, actorCampusCtx, req.tenant);
      if (targetDeniedInTx) {
        const error = new Error(targetDeniedInTx.message);
        error.statusCode = targetDeniedInTx.statusCode;
        throw error;
      }

      // Re-verify actor's authority to assign role/position inside transaction
      const txNextRole = role !== undefined ? role : target.role;
      const txNextPosition = requestedUpdatePosition || employee?.position || target.employeeInfo?.position || '';
      if (role !== undefined || (requestedUpdatePosition && txNextRole === 'principal')) {
        const txHrForbidden = getHrRoleAssignmentForbiddenMessage(currentActor, txNextRole, txNextPosition, actorCampusCtx);
        if (txHrForbidden) {
          const error = new Error(txHrForbidden);
          error.statusCode = 403;
          throw error;
        }
        if (
          !internalRoles.includes(txNextRole) ||
          !canAssignStaffRole(currentActor, txNextRole, txNextPosition, actorCampusCtx)
        ) {
          const error = new Error('Bạn không có quyền gán vai trò này');
          error.statusCode = 422;
          throw error;
        }
        if (txNextRole === 'admin') {
          const rawTxCampus =
            body.campusCode ||
            campus ||
            employee?.campusCode ||
            employee?.campus ||
            target.employeeInfo?.campusCode ||
            target.employeeInfo?.campus ||
            '';
          const resolvedTxCampus = findCampusInTenant(tenantDocForUpdate || req.tenant, rawTxCampus);
          const isTxMain =
            !resolvedTxCampus ||
            resolvedTxCampus.code === 'CS-CHINH' ||
            String(resolvedTxCampus.name || '').trim().toLowerCase() === 'cơ sở chính';
          if (isTxMain) {
            const error = new Error('Bạn không có quyền gán vai trò này (chỉ bổ nhiệm Quản trị viên cho Phân hiệu con)');
            error.statusCode = 422;
            throw error;
          }
        }
      }

      // 6. Re-check username, email & staffPhone uniqueness globally inside transaction
      const effectiveNextUsername = username === undefined ? target.username : normalizeLoginUsername(username, { stripLeadingAt: true });
      const effectiveNextEmail = profile.email === undefined
        ? normalizeAccountEmail(target.profile?.email)
        : normalizeAccountEmail(profile.email);
      const effectiveNextPhone = profile.phone === undefined
        ? String(target.profile?.phone || '').trim()
        : String(profile.phone || '').trim();
      const txUpdateConflict = await checkStaffGlobalIdentityConflict({
        tenantFilter,
        username: effectiveNextUsername !== target.username ? effectiveNextUsername : '',
        email: effectiveNextEmail,
        staffPhone: effectiveNextPhone,
        excludeUserId: target._id,
        excludeEmployeeId: employee?._id || null,
        session
      });
      if (txUpdateConflict.hasConflict) {
        const error = new Error(txUpdateConflict.message);
        error.statusCode = 409;
        error.code = txUpdateConflict.code;
        error.field = txUpdateConflict.field;
        throw error;
      }

      // Ensure linkage state has not changed concurrently
      if (Boolean(hasLinkedEmployee) !== Boolean(employee)) {
        const error = new Error('Liên kết hồ sơ nhân sự đã thay đổi. Vui lòng tải lại danh sách.');
        error.statusCode = 409;
        throw error;
      }

      // 7. Re-check Employee resigned status in transaction on fresh employee snapshot
      const requestedStatus = status !== undefined ? status : target.status;
      if (employee?.status === 'resigned' && requestedStatus === 'active') {
        const error = new Error('Nhân viên đã nghỉ việc. Cần xử lý hồ sơ tái tuyển dụng trước khi mở lại tài khoản.');
        error.statusCode = 409;
        throw error;
      }

      // 8. Re-check or atomically release Classroom assignment for teacher in transaction with same session
      const requestedRole = role !== undefined ? role : target.role;
      let accountContinuityDispatch = null;
      const isRoleLeavingTeacher = target.role === 'teacher' && requestedRole && requestedRole !== 'teacher';
      const isStatusDisruptingTeacher =
        target.role === 'teacher' &&
        status !== undefined &&
        status !== target.status &&
        ['inactive', 'suspended'].includes(status);

      if ((isRoleLeavingTeacher && shouldReleaseClassrooms) || isStatusDisruptingTeacher) {
        const affectedBefore = await collectAffectedClassroomsBeforeTeacherChange({
          userId: target._id,
          employeeId: employee?._id || null,
          tenantFilter,
          session
        });
        if (affectedBefore.length > 0) {
          const evType =
            status === 'inactive'
              ? TEACHER_ABSENCE_EVENTS.ACCOUNT_REVOKED
              : status === 'suspended'
                ? TEACHER_ABSENCE_EVENTS.ACCOUNT_SUSPENDED
                : TEACHER_ABSENCE_EVENTS.ROLE_TRANSFERRED;
          accountContinuityDispatch = {
            eventType: evType,
            teacherName: profile.fullName || target.profile?.fullName || employee?.fullName || target.username,
            employeeId: employee?._id || null,
            userId: target._id,
            affectedClassrooms: affectedBefore,
            actorId: req.user._id,
            tenantId: target.tenantId || req.tenantId || req.user?.tenantId || null,
            tenantFilter,
            dedupeToken: `acc-update:${target._id}:${evType}:${target.authVersion || 0}`
          };
        }
      }

      if (target.role === 'teacher' && requestedRole && requestedRole !== 'teacher') {
        if (shouldReleaseClassrooms) {
          await Promise.all([
            Classroom.updateMany(
              { status: 'active', homeroomTeacherId: target._id, ...tenantFilter },
              { $set: { homeroomTeacherId: null } },
              { session }
            ),
            Classroom.updateMany(
              { status: 'active', 'teachers.teacherId': target._id, ...tenantFilter },
              { $pull: { teachers: { teacherId: target._id } } },
              { session }
            )
          ]);
        } else {
          const isAssigned = await Classroom.exists({
            status: 'active',
            ...tenantFilter,
            $or: [
              { homeroomTeacherId: target._id },
              { 'teachers.teacherId': target._id }
            ]
          }).session(session);
          if (isAssigned) {
            const error = new Error('Giáo viên đang được phân công lớp. Hãy chuyển phân công lớp trước khi đổi vai trò.');
            error.statusCode = 409;
            throw error;
          }
        }
      }

      const before = {
        username: target.username,
        role: target.role,
        status: target.status,
        profile: target.profile?.toObject?.() || target.profile,
        authVersion: target.authVersion || 0
      };

      if (status === 'active' && employee?.status === 'resigned') {
        const resignedErr = new Error('Nhân sự đã hoàn tất nghỉ việc (resigned). Không thể kích hoạt lại tài khoản trước khi khôi phục hồ sơ nhân sự.');
        resignedErr.statusCode = 409;
        throw resignedErr;
      }

      target.username = effectiveNextUsername;
      if (profile.fullName !== undefined) target.profile.fullName = profile.fullName.trim();
      if (profile.phone !== undefined) target.profile.phone = String(profile.phone || '').trim();
      if (profile.email !== undefined) target.profile.email = String(profile.email || '').trim().toLowerCase();
      if (role !== undefined) {
        target.role = role;
        if (role === 'admin') {
          target.campusScope = 'campus';
        }
      }
      if (status !== undefined && status !== target.status) {
        const statusActionMap = { suspended: 'suspended', inactive: 'revoked', active: target.status === 'inactive' ? 'restored' : 'resumed' };
        target.accessStatusInfo = buildAccessStatusInfo(statusActionMap[status] || '', 'Cập nhật từ biểu mẫu sửa tài khoản', req.user);
      }
      if (status !== undefined) target.status = status;
      if (password !== undefined) {
        target.passwordHash = await hashPassword(password);
        target.handoverSlip = {
          issuedAt: new Date(),
          issuedBy: req.user._id,
          issuedByName: req.user.profile?.fullName || req.user.username || 'Quản trị viên',
          issueType: 'password_reset',
          encryptedPassword: encryptHandoverPassword(target.tenantId || null, password),
          deliveredAt: null,
          deliveredByName: '',
          passwordChangedByUser: false
        };
      }
      target.authVersion = (target.authVersion || 0) + 1;
      target.assignmentVersion = (target.assignmentVersion || 0) + 1;

      if (campus !== undefined && String(campus).trim()) {
        if (tenantDocForUpdate && !req.tenant) req.tenant = tenantDocForUpdate;
        const checkedCampus = assertCampusWriteAccess(req, body.campusCode || campus);
        if (
          employee &&
          !recordMatchesCampus(checkedCampus.campus, employee.campus, employee.campusCode) &&
          !actorCampusCtx.canTransferAcrossCampuses
        ) {
          const transferErr = new Error('Chỉ Quản trị / Hiệu trưởng / HR cấp Cơ sở chính mới được điều chuyển tài khoản liên phân hiệu.');
          transferErr.statusCode = 403;
          throw transferErr;
        }
        target.set('employeeInfo.campus', checkedCampus.name);
        target.set('employeeInfo.campusCode', checkedCampus.code);
        target.campusScope =
          checkedCampus.code !== 'CS-CHINH' || body.campusScope === 'campus' || target.role === 'admin'
            ? 'campus'
            : (body.campusScope === 'all' ? 'all' : target.campusScope || '');
      } else if (body.campusScope !== undefined && ['all', 'campus'].includes(body.campusScope)) {
        if (actorCampusCtx.isBranchLocked && body.campusScope === 'all') {
          const scopeErr = new Error('Admin Phân hiệu không thể mở rộng phạm vi tài khoản ra toàn trường.');
          scopeErr.statusCode = 403;
          throw scopeErr;
        }
        target.campusScope = target.role === 'admin' ? 'campus' : body.campusScope;
      }

      if (employee && target.role === 'admin') {
        // Nếu tài khoản được chuyển sang vai trò Quản trị Vận hành (`admin`), tách liên kết khỏi hồ sơ chấm công `Employee`
        employee.userId = undefined;
        await employee.save({ session });
        await cleanupStaffOperationalAssignments({
          employeeId: employee._id,
          tenantFilter,
          session,
          releaseClassrooms: true,
          cancelFutureShifts: true,
          deactivateDeviceMappings: true
        });
        target.set('employeeInfo.employeeId', undefined);
        target.set('employeeInfo.position', requestedUpdatePosition || 'campus_admin');
        target.set('employeeInfo.departmentCode', normalizeDepartmentCode(departmentCode || departmentName, requestedUpdatePosition || 'campus_admin'));
      } else if (employee) {
        if (profile.fullName !== undefined) employee.fullName = target.profile.fullName;
        if (profile.phone !== undefined) employee.phone = target.profile.phone || '';
        if (profile.email !== undefined) employee.email = target.profile.email || '';
        if (campus !== undefined && String(campus).trim()) {
          const checkedCampus = assertCampusWriteAccess(req, body.campusCode || campus);
          employee.campus = checkedCampus.name;
          employee.campusCode = checkedCampus.code;
        }
        employee.payrollRole = target.role === 'admin' ? 'principal' : target.role;
        const prevEmployeePosition = employee.position;
        if (requestedUpdatePosition) {
          employee.position = resolveSafeEmployeeSchemaPosition(requestedUpdatePosition);
        } else if (!validPositionsByRole[target.role].includes(employee.position)) {
          employee.position = resolveSafeEmployeeSchemaPosition(positionByRole[target.role]);
        }
        const effectiveUserPosition =
          requestedUpdatePosition === 'general_supervisor'
            ? 'general_supervisor'
            : !requestedUpdatePosition &&
              isValidGeneralSupervisorPosition(target.role, target.employeeInfo?.position, employee.position)
              ? 'general_supervisor'
              : employee.position;
        if (departmentCode !== undefined || departmentName !== undefined || employee.position !== prevEmployeePosition) {
          const prevDeptCode = employee.departmentCode;
          const nextDeptCode = normalizeDepartmentCode(
            departmentCode !== undefined || departmentName !== undefined ? (departmentCode ?? departmentName) : '',
            effectiveUserPosition
          );
          employee.departmentCode = nextDeptCode;
          employee.departmentName = getDepartmentLabel(nextDeptCode, effectiveUserPosition);
          if (prevDeptCode && prevDeptCode !== nextDeptCode) {
            employee.departmentId = undefined;
          }
        }
        target.set('employeeInfo.position', effectiveUserPosition);
        target.set('employeeInfo.departmentCode', employee.departmentCode || normalizeDepartmentCode('', effectiveUserPosition));
        await employee.save({ session });
        await backfillEmployeeBiometricUserLink({
          employeeId: employee._id,
          userId: target._id,
          tenantFilter,
          session
        });
      } else if (requestedUpdatePosition) {
        target.set('employeeInfo.position', requestedUpdatePosition);
        target.set('employeeInfo.departmentCode', normalizeDepartmentCode(departmentCode || departmentName, requestedUpdatePosition));
      } else if (!validPositionsByRole[target.role]?.includes(target.employeeInfo?.position)) {
        // Khi đổi vai trò sang nhóm khác mà không truyền position mới (hoặc position cũ không còn khớp nhóm mới), dọn sạch position cũ
        const fallbackPos = positionByRole[target.role] || '';
        target.set('employeeInfo.position', fallbackPos);
        target.set('employeeInfo.departmentCode', normalizeDepartmentCode(departmentCode || departmentName, fallbackPos));
      }

      await target.save({ session });

      if (profile.fullName !== undefined) {
        await syncStaffDisplayNameReferences({
          userId: target._id,
          employeeId: employee?._id || null,
          fullName: target.profile.fullName,
          tenantFilter,
          session
        });
      }
      if (target.status === 'inactive') {
        // NOTE: Chỉ THU HỒI mới gỡ phân công lớp / ca trực / máy chấm công. Tạm ngưng giữ nguyên để mở lại dùng tiếp.
        await cleanupStaffOperationalAssignments({
          userId: target._id,
          employeeId: employee?._id || null,
          tenantFilter,
          session,
          releaseClassrooms: true,
          cancelFutureShifts: true,
          deactivateDeviceMappings: true
        });
      }

      await writeAudit(req, 'INTERNAL_ACCOUNT_UPDATED', target, before, {
        username: target.username,
        role: target.role,
        status: target.status,
        profile: target.profile,
        authVersion: target.authVersion
      }, '', session);

      return { target, employee, accountContinuityDispatch };
    };

    // Both with Employee and without Employee are executed in the transaction session
    const updated = await runLinkedAccountTransaction(applyUpdate);

    if (updated.accountContinuityDispatch) {
      dispatchTeacherAbsenceAlerts(updated.accountContinuityDispatch).catch((err) =>
        logUnexpectedControllerError('Không gửi được cảnh báo cập nhật tài khoản giáo viên:', err.message)
      );
    }

    return res.json({
      success: true,
      message: 'Đã cập nhật tài khoản',
      data: {
        ...serializeInternalAccount(updated.target, updated.employee, '', req.tenant),
        ...(password ? { temporaryPassword: password } : {})
      }
    });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ success: false, message: error.message });
    }
    if (error?.code === 'CORRUPTED_EMPLOYEE_LINK') {
      return res.status(409).json({
        success: false,
        code: 'CORRUPTED_EMPLOYEE_LINK',
        message: error.message || 'Phát hiện liên kết hồ sơ nhân sự ngoại lai không hợp lệ. Vui lòng liên hệ quản trị viên.'
      });
    }
    if (error?.code === 11000) {
      const keyPattern = error?.keyPattern || {};
      if (keyPattern.username) {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_USERNAME',
          field: 'username',
          message: 'Tên đăng nhập đã tồn tại'
        });
      }
      if (keyPattern['profile.email'] || keyPattern.email) {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_EMAIL',
          field: 'email',
          message: 'Địa chỉ Email đã tồn tại trên hệ thống'
        });
      }
      if (keyPattern.employeeCode) {
        return res.status(409).json({ success: false, message: 'Mã nhân viên đã tồn tại trên hệ thống' });
      }
      return res.status(409).json({ success: false, message: 'Dữ liệu tài khoản hoặc nhân sự bị trùng lặp' });
    }
    logUnexpectedControllerError('Update internal account failed:', error.message);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : 'Không thể cập nhật tài khoản'
    });
  }
};

const deactivateInternalAccount = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'ID tài khoản không hợp lệ' });
    }

    const account = await User.findOne({
      _id: req.params.id,
      role: { $in: internalRoles },
      ...tenantFilter
    });
    if (!account) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản nội bộ' });
    }

    const linkedEmployee = await Employee.findOne({
      userId: account._id,
      ...tenantFilter
    }).select('employeeCode position campus campusCode');

    const targetDenied = checkManageInternalTarget(req.user, account, linkedEmployee, getReqCampusContext(req), req.tenant);
    if (targetDenied) {
      return res.status(targetDenied.statusCode).json({ success: false, message: targetDenied.message });
    }

    const body = safeBodyOf(req);
    const cleanReason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 300) : 'Thu hồi quyền truy cập';
    const before = { status: account.status, authVersion: account.authVersion || 0 };
    let affectedClassroomsBeforeRevoke = [];
    if (account.status !== 'inactive') {
      await runSafeTransaction(async (session) => {
        if (account.role === 'teacher') {
          affectedClassroomsBeforeRevoke = await collectAffectedClassroomsBeforeTeacherChange({
            userId: account._id,
            employeeId: linkedEmployee?._id || null,
            tenantFilter,
            session
          });
        }
        account.status = 'inactive';
        account.authVersion = (account.authVersion || 0) + 1;
        account.accessStatusInfo = buildAccessStatusInfo('revoked', cleanReason, req.user);
        await account.save(session ? { session } : undefined);
        await cleanupStaffOperationalAssignments({
          userId: account._id,
          employeeId: linkedEmployee?._id || null,
          tenantFilter,
          session,
          releaseClassrooms: true,
          cancelFutureShifts: true,
          deactivateDeviceMappings: true
        });
        await writeAudit(
          req,
          'INTERNAL_ACCOUNT_DEACTIVATED',
          account,
          before,
          { status: account.status, authVersion: account.authVersion },
          cleanReason,
          session
        );
      });

      if (affectedClassroomsBeforeRevoke.length > 0) {
        dispatchTeacherAbsenceAlerts({
          eventType: TEACHER_ABSENCE_EVENTS.ACCOUNT_REVOKED,
          teacherName: account.profile?.fullName || linkedEmployee?.fullName || account.username,
          employeeId: linkedEmployee?._id || null,
          userId: account._id,
          affectedClassrooms: affectedClassroomsBeforeRevoke,
          reason: cleanReason,
          actorId: req.user._id,
          tenantId: account.tenantId || req.tenantId || req.user?.tenantId || null,
          tenantFilter,
          dedupeToken: `acc-revoke:${account._id}:${account.authVersion}`
        }).catch((err) =>
          logUnexpectedControllerError('Không gửi được cảnh báo thu hồi tài khoản giáo viên:', err.message)
        );
      }
    }

    return res.json({
      success: true,
      message: 'Đã thu hồi quyền truy cập tài khoản',
      data: serializeInternalAccount(account, linkedEmployee)
    });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ success: false, message: error.message });
    }
    logUnexpectedControllerError('Deactivate internal account failed:', error.message);
    return res.status(500).json({ success: false, message: 'Không thể thu hồi tài khoản' });
  }
};

/**
 * Nạp tài khoản nội bộ + hồ sơ nhân sự liên kết và kiểm tra thẩm quyền tác động (dùng chung cho Tạm ngưng / Thu hồi / Khôi phục).
 *
 * @returns {Promise<{ account: object, linkedEmployee: object|null, tenantFilter: object } | { error: { statusCode: number, message: string } }>}
 */
const loadManageableInternalAccount = async (req) => {
  const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
  if (!mongoose.isValidObjectId(req.params.id)) {
    return { error: { statusCode: 400, message: 'ID tài khoản không hợp lệ' } };
  }
  const account = await User.findOne({ _id: req.params.id, role: { $in: internalRoles }, ...tenantFilter });
  if (!account) return { error: { statusCode: 404, message: 'Không tìm thấy tài khoản nội bộ' } };
  const linkedEmployee = await Employee.findOne({ userId: account._id, ...tenantFilter }).select('_id employeeCode position status campus campusCode');
  const denied = checkManageInternalTarget(req.user, account, linkedEmployee, getReqCampusContext(req), req.tenant);
  if (denied) return { error: denied };
  return { account, linkedEmployee, tenantFilter };
};

/**
 * GET /accounts/:id/impact — Liệt kê những gì sẽ bị ảnh hưởng nếu Thu hồi tài khoản (lớp chủ nhiệm/phụ lớp,
 * ca trực tương lai, máy chấm công) để hộp thoại xác nhận hiển thị rõ cho người quản trị.
 */
const getInternalAccountImpact = async (req, res) => {
  try {
    const loaded = await loadManageableInternalAccount(req);
    if (loaded.error) return res.status(loaded.error.statusCode).json({ success: false, message: loaded.error.message });
    const { account, linkedEmployee, tenantFilter } = loaded;
    const impact = await collectStaffRevokeImpact({
      userId: account._id,
      employeeId: linkedEmployee?._id || null,
      tenantFilter
    });
    return res.json({
      success: true,
      data: {
        ...impact,
        status: account.status,
        employeeStatus: linkedEmployee?.status || null,
        employeeCode: linkedEmployee?.employeeCode || ''
      }
    });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: 'Không thể kiểm tra dữ liệu liên quan của tài khoản' });
  }
};

/**
 * PATCH /accounts/:id/access — Body `{ action: 'suspend' | 'resume' | 'restore', reason?: string }`.
 *
 * - `suspend`: Đang hoạt động → Tạm ngưng (bắt buộc lý do). Thu hồi phiên ngay, giữ nguyên phân công.
 * - `resume`: Tạm ngưng → Đang hoạt động.
 * - `restore`: Đã thu hồi → Đang hoạt động (phân công lớp đã gỡ trước đó cần phân công lại).
 *
 * @throws 409 khi trạng thái hiện tại không phù hợp hoặc hồ sơ nhân sự đã nghỉ việc.
 */
const changeInternalAccountAccess = async (req, res) => {
  try {
    const body = safeBodyOf(req);
    const action = typeof body.action === 'string' ? body.action.trim() : '';
    if (!Object.values(ACCESS_ACTIONS).includes(action)) {
      return res.status(422).json({ success: false, message: 'Thao tác không hợp lệ (chỉ hỗ trợ Tạm ngưng, Mở lại, Khôi phục)' });
    }
    const loaded = await loadManageableInternalAccount(req);
    if (loaded.error) return res.status(loaded.error.statusCode).json({ success: false, message: loaded.error.message });
    const { account, linkedEmployee } = loaded;

    // Bước 1: Kiểm tra trạng thái chuyển đổi hợp lệ
    const transition = {
      [ACCESS_ACTIONS.SUSPEND]: { from: 'active', to: 'suspended', infoAction: 'suspended', audit: 'INTERNAL_ACCOUNT_SUSPENDED', needReason: true },
      [ACCESS_ACTIONS.RESUME]: { from: 'suspended', to: 'active', infoAction: 'resumed', audit: 'INTERNAL_ACCOUNT_RESUMED', needReason: false },
      [ACCESS_ACTIONS.RESTORE]: { from: 'inactive', to: 'active', infoAction: 'restored', audit: 'INTERNAL_ACCOUNT_RESTORED', needReason: false }
    }[action];
    const statusLabel = { active: 'Đang hoạt động', suspended: 'Tạm ngưng', inactive: 'Đã thu hồi', locked: 'Bị khóa' };
    if (account.status !== transition.from) {
      return res.status(409).json({
        success: false,
        message: `Tài khoản đang ở trạng thái "${statusLabel[account.status] || account.status}", không thể thực hiện thao tác này. Vui lòng tải lại danh sách.`
      });
    }
    if (transition.needReason) {
      const reasonError = validateAccessReason(body.reason);
      if (reasonError) return res.status(422).json({ success: false, message: reasonError });
    }
    // Bước 2: Không mở lại tài khoản của nhân sự đã nghỉ việc
    if (transition.to === 'active' && linkedEmployee?.status === 'resigned') {
      return res.status(409).json({
        success: false,
        message: 'Nhân sự đã nghỉ việc. Hãy khôi phục hồ sơ nhân sự (tái tuyển dụng) trước khi mở lại tài khoản.'
      });
    }

    // Bước 3: Ghi trạng thái + thu hồi phiên + nhật ký trong cùng giao dịch
    const before = { status: account.status, authVersion: account.authVersion || 0 };
    const cleanReason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 300) : '';
    await runSafeTransaction(async (session) => {
      account.status = transition.to;
      account.authVersion = (account.authVersion || 0) + 1;
      account.accessStatusInfo = buildAccessStatusInfo(transition.infoAction, cleanReason, req.user);
      await account.save(session ? { session } : undefined);
      await writeAudit(req, transition.audit, account, before, { status: account.status, authVersion: account.authVersion }, cleanReason, session);
    });

    if (action === ACCESS_ACTIONS.SUSPEND && account.role === 'teacher') {
      dispatchTeacherAbsenceAlerts({
        eventType: TEACHER_ABSENCE_EVENTS.ACCOUNT_SUSPENDED,
        teacherName: account.profile?.fullName || linkedEmployee?.fullName || account.username,
        employeeId: linkedEmployee?._id || null,
        userId: account._id,
        reason: cleanReason,
        actorId: req.user._id,
        tenantId: account.tenantId || req.tenantId || req.user?.tenantId || null,
        tenantFilter: loaded.tenantFilter,
        dedupeToken: `acc-suspend:${account._id}:${account.authVersion}`
      }).catch((err) =>
        logUnexpectedControllerError('Không gửi được cảnh báo tạm ngưng tài khoản giáo viên:', err.message)
      );
    }

    const messages = {
      [ACCESS_ACTIONS.SUSPEND]: `Đã tạm ngưng tài khoản @${account.username}. Phân công lớp và ca trực được giữ nguyên.`,
      [ACCESS_ACTIONS.RESUME]: `Đã mở lại tài khoản @${account.username}.`,
      [ACCESS_ACTIONS.RESTORE]: `Đã khôi phục tài khoản @${account.username}. Lưu ý: phân công lớp đã gỡ khi thu hồi cần được phân công lại.`
    };
    return res.json({ success: true, message: messages[action], data: serializeInternalAccount(account, linkedEmployee) });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ success: false, message: error.message });
    }
    logUnexpectedControllerError('Change internal account access failed:', error.message);
    return res.status(500).json({ success: false, message: 'Không thể cập nhật trạng thái tài khoản' });
  }
};

const generateRandomReadablePassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let pass = 'Kd@';
  for (let i = 0; i < 6; i += 1) {
    pass += chars.charAt(crypto.randomInt(0, chars.length));
  }
  return pass;
};

/**
 * Lấy danh sách Phiếu bàn giao Tài khoản & Mật khẩu khởi tạo lọc chính xác theo khoảng Ngày cấp (`fromDate` -> `toDate`).
 * - `admin` trường: xem phiếu bàn giao của cả Nhân sự và Phụ huynh thuộc cùng `tenantId`.
 * - `hr` trường: chỉ xem phiếu bàn giao của Nhân sự thuộc quyền quản lý (không bao gồm Phụ huynh, Admin hoặc Hiệu trưởng).
 */
const listAccountHandoverSlips = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const isHrActor = req.user?.role === 'hr';

    const rawPage = Number(req.query.page || 1);
    const rawLimit = Number(req.query.limit || 20);
    if (!Number.isInteger(rawPage) || rawPage < 1 || !Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100) {
      return res.status(400).json({ success: false, message: 'Thông tin phân trang không hợp lệ' });
    }

    if (
      (req.query.fromDate !== undefined && typeof req.query.fromDate !== 'string') ||
      (req.query.toDate !== undefined && typeof req.query.toDate !== 'string')
    ) {
      return res.status(400).json({ success: false, message: 'Tham số ngày lọc không hợp lệ' });
    }
    const fromDateStr = typeof req.query.fromDate === 'string' ? req.query.fromDate.trim() : '';
    const toDateStr = typeof req.query.toDate === 'string' ? req.query.toDate.trim() : '';

    if ((fromDateStr && !isValidWorkDate(fromDateStr)) || (toDateStr && !isValidWorkDate(toDateStr))) {
      return res.status(400).json({ success: false, message: 'Ngày lọc không hợp lệ hoặc không tồn tại trên lịch (định dạng YYYY-MM-DD)' });
    }
    if (fromDateStr && toDateStr && fromDateStr > toDateStr) {
      return res.status(400).json({ success: false, message: 'Ngày bắt đầu không được lớn hơn ngày kết thúc' });
    }

    // Loại bỏ nhân sự đã thu hồi quyền đăng nhập (`inactive`) và phụ huynh đang tạm ngưng (`suspended`);
    // giữ lại tài khoản phụ huynh vừa tạo đang ở trạng thái `inactive` (Chờ liên kết bé & kích hoạt).
    const andConditions = [
      tenantFilter,
      {
        $or: [
          { role: 'parent', status: { $ne: 'suspended' } },
          { role: { $ne: 'parent' }, status: { $ne: 'inactive' } }
        ]
      }
    ];

    // Giới hạn phạm vi nhóm tài khoản theo đúng thẩm quyền người tra cứu (kèm Admin Phân hiệu con khi Admin Tổng xem)
    const accountType = typeof req.query.accountType === 'string' ? req.query.accountType.trim() : 'all';
    const actorCampusCtx = getReqCampusContext(req);
    const staffRoleMatch =
      !isHrActor && !actorCampusCtx.isBranchLocked
        ? { $or: [{ role: { $in: assignableStaffRoles } }, { role: 'admin', campusScope: 'campus' }] }
        : { role: { $in: assignableStaffRoles } };
    if (isHrActor) {
      andConditions.push({
        role: { $in: assignableStaffRoles },
        $nor: [{ role: 'principal', 'employeeInfo.position': { $in: ['principal', '', null] } }]
      });
    } else if (accountType === 'staff') {
      andConditions.push(staffRoleMatch);
    } else if (accountType === 'parent') {
      andConditions.push({ role: 'parent' });
    } else {
      andConditions.push(
        !actorCampusCtx.isBranchLocked
          ? { $or: [{ role: { $in: [...assignableStaffRoles, 'parent'] } }, { role: 'admin', campusScope: 'campus' }] }
          : { role: { $in: [...assignableStaffRoles, 'parent'] } }
      );
    }

    const effectiveReadCampus = resolveEffectiveReadCampus(req);
    if (effectiveReadCampus) {
      const empCampusFilter = mergeFilterWithCampus({ ...tenantFilter }, buildCampusMongoCondition(effectiveReadCampus));
      const [matchedEmps, scopedClassIds] = await Promise.all([
        Employee.find(empCampusFilter).select('userId').lean(),
        getScopedClassroomIds(req, tenantFilter)
      ]);
      const matchedStaffUserIds = matchedEmps.map((e) => e.userId).filter(Boolean);
      const scopedStudents = scopedClassIds && scopedClassIds.length
        ? await Student.find({ ...tenantFilter, classroomId: { $in: scopedClassIds } }).select('_id').lean()
        : [];
      const userCampusCond = buildCampusMongoCondition(effectiveReadCampus, {
        codeField: 'employeeInfo.campusCode',
        nameField: 'employeeInfo.campus'
      });
      const slipCampusOr = [
        ...(userCampusCond.$or || [userCampusCond]).filter((c) => Object.keys(c).length > 0).map((c) => ({ role: { $ne: 'parent' }, ...c }))
      ];
      if (matchedStaffUserIds.length) {
        slipCampusOr.push({ role: { $ne: 'parent' }, _id: { $in: matchedStaffUserIds } });
      }
      if (scopedStudents.length) {
        slipCampusOr.push({ role: 'parent', 'parentInfo.studentIds': { $in: scopedStudents.map((s) => s._id) } });
      }
      andConditions.push(slipCampusOr.length ? { $or: slipCampusOr } : { _id: null });
    }

    // Lọc chuẩn theo Ngày cấp (`handoverSlip.issuedAt`, fallback sang `createdAt` cho tài khoản chưa có issuedAt)
    if (fromDateStr || toDateStr) {
      const range = {};
      if (fromDateStr) range.$gte = new Date(`${fromDateStr}T00:00:00.000+07:00`);
      if (toDateStr) range.$lte = new Date(`${toDateStr}T23:59:59.999+07:00`);
      andConditions.push({
        $or: [
          { 'handoverSlip.issuedAt': range },
          {
            'handoverSlip.issuedAt': { $in: [null, undefined] },
            createdAt: range
          }
        ]
      });
    }

    // Lọc trạng thái bàn giao (Tất cả / Chưa bàn giao / Đã bàn giao)
    const deliveryStatus = typeof req.query.deliveryStatus === 'string' ? req.query.deliveryStatus.trim() : 'all';
    if (deliveryStatus === 'undelivered') {
      andConditions.push({ 'handoverSlip.deliveredAt': { $in: [null, undefined] } });
    } else if (deliveryStatus === 'delivered') {
      andConditions.push({ 'handoverSlip.deliveredAt': { $ne: null } });
    }

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      andConditions.push({
        $or: [
          { username: regex },
          { 'profile.fullName': regex },
          { 'profile.phone': regex },
          { 'employeeInfo.employeeId': regex }
        ]
      });
    }

    const queryFilter = andConditions.length === 1 ? andConditions[0] : { $and: andConditions };

    const [users, total, tenantDoc] = await Promise.all([
      User.find(queryFilter)
        .select(
          'username role status profile employeeInfo parentInfo createdAt lastLogin tenantId ' +
          'handoverSlip.issuedAt handoverSlip.issuedBy handoverSlip.issuedByName handoverSlip.issueType ' +
          'handoverSlip.deliveredAt handoverSlip.deliveredByName handoverSlip.passwordChangedByUser ' +
          '+handoverSlip.encryptedPassword.iv +handoverSlip.encryptedPassword.tag +handoverSlip.encryptedPassword.cipherText'
        )
        .sort({ 'handoverSlip.issuedAt': -1, createdAt: -1, _id: -1 })
        .skip((rawPage - 1) * rawLimit)
        .limit(rawLimit)
        .lean(),
      User.countDocuments(queryFilter),
      tenantContext.isSaaS && mongoose.isValidObjectId(tenantContext.tenantId)
        ? Tenant.findById(tenantContext.tenantId).select('code name').lean()
        : Promise.resolve(null)
    ]);

    const staffUserIds = users.filter((u) => u.role !== 'parent').map((u) => u._id);
    const allStudentIds = [
      ...new Set(
        users
          .filter((u) => u.role === 'parent')
          .flatMap((u) => (u.parentInfo?.studentIds || []).map(String))
      )
    ];

    const [employees, students] = await Promise.all([
      staffUserIds.length > 0
        ? Employee.find({ userId: { $in: staffUserIds }, ...tenantFilter })
          .select('userId employeeCode position campus departmentName')
          .lean()
        : Promise.resolve([]),
      allStudentIds.length > 0
        ? Student.find({ _id: { $in: allStudentIds }, ...tenantFilter })
          .select('fullName className studentCode')
          .lean()
        : Promise.resolve([])
    ]);

    const empByUserId = new Map(employees.map((e) => [String(e.userId), e]));
    const stuById = new Map(students.map((s) => [String(s._id), s]));

    const items = users
      .filter((u) => {
        if (!isHrActor) return true;
        const emp = empByUserId.get(String(u._id));
        const pos = emp?.position || u.employeeInfo?.position || '';
        return !(u.role === 'principal' && pos !== 'vice_principal');
      })
      .map((u) => {
        const emp = empByUserId.get(String(u._id)) || null;
        const fallbackHandoverPos = u.role === 'parent'
          ? 'parent'
          : (validPositionsByRole[u.role]?.includes(u.employeeInfo?.position) ? u.employeeInfo.position : (positionByRole[u.role] || ''));
        const resolvedPos =
          isValidGeneralSupervisorPosition(u.role, u.employeeInfo?.position, emp?.position)
            ? 'general_supervisor'
            : emp?.position || fallbackHandoverPos;
        const linkedStudents =
          u.role === 'parent'
            ? (u.parentInfo?.studentIds || [])
              .map((sid) => stuById.get(String(sid)))
              .filter(Boolean)
              .map((s) => ({
                _id: s._id,
                fullName: s.fullName,
                className: s.className || '',
                studentCode: s.studentCode || ''
              }))
            : [];

        const passwordChangedByUser = Boolean(u.handoverSlip?.passwordChangedByUser);
        const decryptedPassword = !passwordChangedByUser
          ? decryptHandoverPassword(u.tenantId || null, u.handoverSlip?.encryptedPassword)
          : '';

        return {
          _id: u._id,
          username: u.username,
          role: u.role,
          position: resolvedPos,
          status: u.status,
          fullName: u.profile?.fullName || u.username,
          phone: u.profile?.phone || '',
          email: u.profile?.email || '',
          employeeCode: emp?.employeeCode || u.employeeInfo?.employeeId || '',
          campus: emp?.campus || 'Cơ sở chính',
          linkedStudents,
          schoolCode: tenantDoc?.code || '',
          schoolName: tenantDoc?.name || 'Trường Mầm non',
          issuedAt: u.handoverSlip?.issuedAt || u.createdAt,
          createdAt: u.createdAt,
          issueType: u.handoverSlip?.issueType || 'new_account',
          issuedByName: u.handoverSlip?.issuedByName || '',
          initialPassword: decryptedPassword,
          hasInitialPassword: Boolean(decryptedPassword),
          passwordChangedByUser,
          deliveredAt: u.handoverSlip?.deliveredAt || null,
          deliveredByName: u.handoverSlip?.deliveredByName || '',
          lastLogin: u.lastLogin || null
        };
      });

    return res.json({
      success: true,
      data: items,
      schoolInfo: {
        code: tenantDoc?.code || '',
        name: tenantDoc?.name || 'Trường Mầm non'
      },
      pagination: {
        page: rawPage,
        limit: rawLimit,
        total,
        totalPages: Math.ceil(total / rawLimit)
      }
    });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ success: false, message: error.message });
    }
    logUnexpectedControllerError('List handover slips failed:', error.message);
    return res.status(500).json({ success: false, message: 'Không thể tải danh sách phiếu bàn giao tài khoản' });
  }
};

/**
 * Đánh dấu 1 hoặc nhiều Phiếu bàn giao là Đã bàn giao cho người nhận (hoặc bỏ đánh dấu).
 */
const markHandoverSlipsDelivered = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const body = safeBodyOf(req);
    const rawIds = Array.isArray(body.accountIds)
      ? body.accountIds
      : req.params.id
        ? [req.params.id]
        : [];

    const validIds = [...new Set(rawIds.map(String).filter((id) => mongoose.isValidObjectId(id)))];
    if (validIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Danh sách tài khoản cần xác nhận bàn giao không hợp lệ' });
    }

    const delivered = body.delivered !== false;
    const actorFullName = req.user.profile?.fullName || req.user.username || 'Quản trị viên';
    const roleConstraint =
      req.user?.role === 'hr'
        ? {
          role: { $in: assignableStaffRoles },
          $nor: [{ role: 'principal', 'employeeInfo.position': { $in: ['principal', '', null] } }]
        }
        : { role: { $in: [...assignableStaffRoles, 'parent'] } };

    const updateSet = delivered
      ? { 'handoverSlip.deliveredAt': new Date(), 'handoverSlip.deliveredByName': actorFullName }
      : { 'handoverSlip.deliveredAt': null, 'handoverSlip.deliveredByName': '' };

    const result = await User.updateMany(
      { _id: { $in: validIds }, ...roleConstraint, ...tenantFilter },
      { $set: updateSet }
    );

    return res.json({
      success: true,
      message: delivered
        ? `Đã đánh dấu bàn giao thành công ${result.modifiedCount || validIds.length} phiếu tài khoản.`
        : 'Đã chuyển về trạng thái chưa bàn giao.',
      modifiedCount: result.modifiedCount || 0
    });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: 'Không thể cập nhật trạng thái bàn giao' });
  }
};

/**
 * Cấp lại mật khẩu khởi tạo & xuất mới Phiếu bàn giao cho Nhân sự hoặc Phụ huynh (khi tài khoản cũ chưa lưu mật khẩu hoặc người dùng quên mật khẩu).
 */
const reissueHandoverPassword = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'ID tài khoản không hợp lệ' });
    }

    const target = await User.findOne({ _id: req.params.id, ...tenantFilter });
    if (!target) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản trong trường' });
    }

    if (String(target._id) === String(req.user._id)) {
      return res.status(409).json({ success: false, message: 'Vui lòng đổi mật khẩu của chính bạn tại mục Hồ sơ cá nhân' });
    }

    const linkedEmployee =
      target.role !== 'parent'
        ? await Employee.findOne({ userId: target._id, ...tenantFilter }).select('employeeCode position campus').lean()
        : null;

    const actorCampusCtx = getReqCampusContext(req);
    if (req.user?.role === 'hr') {
      if (target.role === 'parent') {
        return res.status(403).json({ success: false, message: 'Nhân sự (HR) không quản lý tài khoản Phụ huynh' });
      }
      const targetDenied = checkManageInternalTarget(req.user, target, linkedEmployee, actorCampusCtx, req.tenant);
      if (targetDenied) {
        return res.status(targetDenied.statusCode).json({ success: false, message: targetDenied.message });
      }
    } else if (target.role === 'admin') {
      const adminDenied = checkManageInternalTarget(req.user, target, linkedEmployee, actorCampusCtx, req.tenant);
      if (adminDenied) {
        return res.status(adminDenied.statusCode).json({ success: false, message: adminDenied.message });
      }
    }

    const body = safeBodyOf(req);
    if (typeof body.username === 'string' && body.username.trim() && body.username.trim() !== target.username) {
      const reissueUnameCheck = validateStrictUsername(body.username);
      if (!reissueUnameCheck.valid) {
        return res.status(422).json({ success: false, message: reissueUnameCheck.message });
      }
      const unameDup = await checkStaffGlobalIdentityConflict({
        tenantFilter,
        username: reissueUnameCheck.normalized,
        excludeUserId: target._id
      });
      if (unameDup.hasConflict) {
        return res.status(409).json({
          success: false,
          code: unameDup.code,
          field: unameDup.field,
          message: unameDup.message
        });
      }
      target.username = reissueUnameCheck.normalized;
    }
    const requestedPassword = typeof body.password === 'string' ? body.password.trim() : '';
    const nextPlainPassword = requestedPassword || generateSecureTemporaryPassword(12);
    const reissuePwdCheck = validatePasswordPolicy(nextPlainPassword, {
      username: target.username,
      email: target.profile?.email || ''
    });
    if (!reissuePwdCheck.isValid) {
      return res.status(422).json({
        success: false,
        message: reissuePwdCheck.message
      });
    }

    const now = new Date();
    const actorFullName = req.user.profile?.fullName || req.user.username || 'Quản trị viên';
    target.passwordHash = await hashPassword(nextPlainPassword);
    target.authVersion = (target.authVersion || 0) + 1;
    target.handoverSlip = {
      issuedAt: now,
      issuedBy: req.user._id,
      issuedByName: actorFullName,
      issueType: 'password_reset',
      encryptedPassword: encryptHandoverPassword(target.tenantId || null, nextPlainPassword),
      deliveredAt: null,
      deliveredByName: '',
      passwordChangedByUser: false
    };
    await target.save();

    await writeAudit(
      req,
      'ACCOUNT_HANDOVER_PASSWORD_REISSUED',
      target,
      {},
      { username: target.username, role: target.role, authVersion: target.authVersion },
      'Cấp mới mật khẩu phục vụ bàn giao tài khoản'
    );

    const tenantDoc =
      tenantContext.isSaaS && mongoose.isValidObjectId(tenantContext.tenantId)
        ? await Tenant.findById(tenantContext.tenantId).select('code name').lean()
        : null;

    return res.json({
      success: true,
      message: `Đã cấp mật khẩu bàn giao mới cho @${target.username}.`,
      data: {
        _id: target._id,
        username: target.username,
        role: target.role,
        position:
          isValidGeneralSupervisorPosition(target.role, target.employeeInfo?.position, linkedEmployee?.position)
            ? 'general_supervisor'
            : linkedEmployee?.position ||
            (target.role === 'parent'
              ? 'parent'
              : (validPositionsByRole[target.role]?.includes(target.employeeInfo?.position)
                ? target.employeeInfo.position
                : (positionByRole[target.role] || ''))),
        fullName: target.profile?.fullName || target.username,
        phone: target.profile?.phone || '',
        email: target.profile?.email || '',
        employeeCode: linkedEmployee?.employeeCode || target.employeeInfo?.employeeId || '',
        schoolCode: tenantDoc?.code || '',
        schoolName: tenantDoc?.name || 'Trường Mầm non',
        issuedAt: now,
        issueType: 'password_reset',
        issuedByName: actorFullName,
        initialPassword: nextPlainPassword,
        hasInitialPassword: true,
        passwordChangedByUser: false,
        deliveredAt: null
      }
    });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ success: false, message: error.message });
    }
    logUnexpectedControllerError('Reissue handover password failed:', error.message);
    return res.status(500).json({ success: false, message: 'Không thể cấp lại mật khẩu bàn giao' });
  }
};

/**
 * Kiểm tra Mã nhân sự / Mã máy chấm công có bị trùng trong toàn trường hay không (không ném lỗi).
 *
 * @param {string} rawCode - Mã người dùng đang gõ (rỗng => bỏ qua, hệ thống sẽ tự cấp).
 * @param {object} tenantFilter - Bộ lọc tenant đã xác thực từ `buildTenantFilter`.
 * @param {string|null} excludeUserId - Tài khoản đang sửa (bỏ qua chính nó).
 * @returns {Promise<{ value: string, checked: boolean, validFormat: boolean, available: boolean, message: string }>}
 */
const checkEmployeeCodeAvailability = async (rawCode, tenantFilter, excludeUserId, excludeEmployeeId = null) => {
  if (!rawCode) return { value: '', checked: false, validFormat: true, available: true, message: '' };
  const scopedTenantId = mongoose.isValidObjectId(tenantFilter?.tenantId) ? tenantFilter.tenantId : null;
  // Hồ sơ đang sửa có thể đã gắn tài khoản (User.employeeInfo.employeeId cùng mã) => bỏ qua cả tài khoản đó.
  let effectiveExcludeUserId = excludeUserId;
  if (excludeEmployeeId && !effectiveExcludeUserId) {
    const editingEmp = await Employee.findOne({ _id: excludeEmployeeId, ...tenantFilter }).select('userId').lean();
    effectiveExcludeUserId = editingEmp?.userId || null;
  }
  try {
    const cleanCode = await assertPersonCodeAvailable({
      code: rawCode,
      tenantId: scopedTenantId,
      excludeUserId: effectiveExcludeUserId,
      excludeEmployeeId
    });
    return { value: cleanCode, checked: true, validFormat: true, available: true, message: 'Mã nhân sự hợp lệ, chưa có trong trường' };
  } catch (error) {
    if (!error?.statusCode) throw error;
    const isFormatError = error.statusCode === 422;
    return {
      value: rawCode.toUpperCase(),
      checked: true,
      validFormat: !isFormatError,
      available: false,
      message: error.message
    };
  }
};

/**
 * Kiểm tra nhanh tính khả dụng của `username`, `email` và `employeeCode` theo thời gian thực khi Quản trị/HR đang gõ trên biểu mẫu.
 * Chỉ trả về trạng thái `available` + thông báo gợi ý an toàn trong phạm vi `tenantId` của chính trường đó.
 *
 * NOTE: Mã nhân sự là duy nhất trong TOÀN TRƯỜNG (mọi phân hiệu / cơ sở) và dùng chung bộ nhớ ID với mã học sinh
 * trên máy chấm công => tái sử dụng `assertPersonCodeAvailable` để kiểm tra đồng nhất với luồng tạo thật.
 */
const checkAccountAvailability = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const rawUsername = typeof req.query.username === 'string' ? req.query.username : '';
    const rawEmail = typeof req.query.email === 'string' ? req.query.email : '';
    const rawPhone = typeof req.query.phone === 'string' ? req.query.phone : '';
    const rawEmployeeCode = typeof req.query.employeeCode === 'string' ? req.query.employeeCode.trim().slice(0, 40) : '';
    // Khi sửa hồ sơ nhân sự: bỏ qua chính hồ sơ đang sửa để không báo trùng với mã của chính mình.
    const excludeEmployeeId = typeof req.query.excludeEmployeeId === 'string' && mongoose.isValidObjectId(req.query.excludeEmployeeId)
      ? req.query.excludeEmployeeId
      : null;
    const excludeId = typeof req.query.excludeId === 'string' && mongoose.isValidObjectId(req.query.excludeId)
      ? req.query.excludeId
      : null;

    const cleanUsername = normalizeLoginUsername(rawUsername, { stripLeadingAt: true });
    const cleanEmail = normalizeAccountEmail(rawEmail);
    const strictUname = cleanUsername ? validateStrictUsername(cleanUsername) : { valid: true, message: '' };

    const usernameFormatValid = !cleanUsername || strictUname.valid;
    const emailFormatValid = !cleanEmail || (cleanEmail.length <= 254 && emailPattern.test(cleanEmail));

    const [usernameCheck, emailCheck, phoneCheck, employeeCodeCheck] = await Promise.all([
      cleanUsername && usernameFormatValid
        ? checkStaffGlobalIdentityConflict({ tenantFilter, username: cleanUsername, excludeUserId: excludeId, excludeEmployeeId })
        : Promise.resolve({ hasConflict: false, message: '' }),
      cleanEmail && emailFormatValid
        ? checkStaffGlobalIdentityConflict({ tenantFilter, email: cleanEmail, excludeUserId: excludeId, excludeEmployeeId })
        : Promise.resolve({ hasConflict: false, message: '' }),
      checkStaffPhoneLiveAvailability({ rawPhone, tenantFilter, excludeUserId: excludeId, excludeEmployeeId }),
      checkEmployeeCodeAvailability(rawEmployeeCode, tenantFilter, excludeId, excludeEmployeeId)
    ]);

    const suggestedUsername =
      cleanUsername && usernameFormatValid && usernameCheck.hasConflict
        ? await suggestGloballyAvailableUsername(cleanUsername)
        : '';

    return res.json({
      success: true,
      data: {
        username: {
          value: cleanUsername,
          checked: Boolean(cleanUsername),
          validFormat: usernameFormatValid,
          available: usernameFormatValid && !usernameCheck.hasConflict,
          suggestedUsername,
          message: !cleanUsername
            ? ''
            : !usernameFormatValid
              ? strictUname.message
              : usernameCheck.hasConflict
                ? usernameCheck.message
                : 'Tên tài khoản hợp lệ, duy nhất trên toàn hệ thống'
        },
        email: {
          value: cleanEmail,
          checked: Boolean(cleanEmail),
          validFormat: emailFormatValid,
          available: emailFormatValid && !emailCheck.hasConflict,
          message: !cleanEmail
            ? ''
            : !emailFormatValid
              ? 'Địa chỉ Email chưa đúng định dạng (VD: giaovien@truong.edu.vn)'
              : emailCheck.hasConflict
                ? emailCheck.message
                : 'Email hợp lệ, có thể dùng để đăng nhập'
        },
        phone: phoneCheck,
        employeeCode: employeeCodeCheck
      }
    });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: 'Không thể kiểm tra trạng thái trùng tài khoản' });
  }
};

module.exports = {
  createParentAccount,
  linkParentStudents,
  listParents,
  updateParentStatus,
  previewAutoSyncParentAccounts,
  autoSyncParentAccounts,
  listInternalAccounts,
  checkAccountAvailability,
  createInternalAccount,
  updateInternalAccountRole,
  updateInternalAccount,
  deactivateInternalAccount,
  getInternalAccountImpact,
  changeInternalAccountAccess,
  listAccountHandoverSlips,
  markHandoverSlipsDelivered,
  reissueHandoverPassword
};
