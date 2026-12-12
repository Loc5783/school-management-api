/**
 * Controller Nhật ký Hoạt động & Phân quyền Phân hiệu (`/api/hr/audit`).
 * Hợp nhất 4 nguồn dữ liệu kiểm toán theo đúng phạm vi `tenantId`:
 *  1. `HrAccessLog` (`access`): Lượt mở xem dữ liệu, xuất báo cáo & cảnh báo chặn vượt quyền.
 *  2. `AuditLog` (`security`): Lịch sử tạo/cập nhật tài khoản, phân quyền, hồ sơ nhân sự, học sinh, thiết bị, cài đặt trường.
 *  3. `PayrollEvent` (`payroll`): Lịch sử khởi tạo, điều chỉnh, phê duyệt và chi trả bảng lương.
 *  4. `AttendanceAuditLog` (`timekeeping`): Lịch sử chấm công, điều chỉnh giờ công và chốt sổ công.
 */

const mongoose = require('mongoose');
const Access = require('../models/zone2_hr/HrAccessLog');
const Audit = require('../models/zone1_system/AuditLog');
const Payroll = require('../models/zone2_hr/PayrollEvent');
const Attendance = require('../models/zone2_hr/AttendanceAuditLog');
const User = require('../models/zone1_system/User');
const { sanitizeAuditValue, changeFields, safeReason } = require('../services/hrAuditSafetyService');
const { buildTenantFilter, InvalidTenantContextError } = require('../services/tenantFilterService');
const {
  ROLE_LABELS,
  CATEGORY_LABELS,
  enrichAuditNaturalLanguage,
  formatRoleLabel
} = require('../utils/auditNaturalLanguage');

const HR_ALLOWED_CATEGORIES = new Set([
  'accounts',
  'profile',
  'payroll',
  'timekeeping',
  'staffing',
  'leave',
  'credentials',
  'recruitment',
  'development',
  'handover',
  'requests',
  'internal',
  'reports',
  'audit'
]);

const HR_SCOPED_ACTIONS = /^(EMPLOYEE_|CREDENTIAL_|HIRING_|APPLICANT_|TRAINING_|STAFF_|INTERNAL_ACCOUNT_|USER_STATUS_|ACCOUNT_HANDOVER_|SELF_PROFILE_|INTERNAL_ANNOUNCEMENT_|MONTHLY_|MANUAL_TIMEKEEPING_OVERRIDE|REVEAL_SENSITIVE_HR_DATA|CLASSROOM_STAFF_|PARENT_ACCOUNT_|PARENT_STUDENTS_|PARENT_ACCOUNTS_|CREATE_EVALUATION_|OPEN_EVALUATION_|CLOSE_EVALUATION_|EVALUATION_PERIOD_)/;

const categoryExpression = {
  $switch: {
    branches: [
      ['EMPLOYEE_LEAVE_', 'leave'],
      ['EMPLOYEE_|SELF_PROFILE_|REVEAL_SENSITIVE_HR_DATA', 'profile'],
      ['CLASSROOM_STAFF_|STAFF_SHIFT_|STAFF_REPLACEMENT_', 'staffing'],
      ['STAFF_HANDOVER_', 'handover'],
      ['STAFF_PERSONAL_REQUEST_', 'requests'],
      ['TRAINING_|STAFF_REVIEW_|CREATE_EVALUATION_|OPEN_EVALUATION_|CLOSE_EVALUATION_|EVALUATION_PERIOD_', 'development'],
      ['CREDENTIAL_', 'credentials'],
      ['HIRING_|APPLICANT_', 'recruitment'],
      ['INTERNAL_ACCOUNT_|USER_STATUS_|ACCOUNT_HANDOVER_|PARENT_ACCOUNT_|PARENT_STUDENTS_|PARENT_ACCOUNTS_|SUPERADMIN_SUPPORT_SESSION_', 'accounts'],
      ['STUDENT_', 'students'],
      ['FEE_SCHEDULE_|TUITION_INVOICE_', 'finance'],
      ['TIMEKEEPING_DEVICE_|BIOMETRIC_SYNC_', 'devices'],
      ['SCHOOL_SYSTEM_|CAMPUS_CONFIG_', 'system'],
      ['MONTHLY_|MANUAL_TIMEKEEPING_OVERRIDE', 'timekeeping'],
      ['INTERNAL_ANNOUNCEMENT_', 'internal']
    ].map(([regex, then]) => ({
      case: { $regexMatch: { input: '$action', regex: `^(${regex})` } },
      then
    })),
    default: 'profile'
  }
};

const base = {
  actorId: 1,
  actorName: 1,
  actorRole: 1,
  actorUsername: 1,
  action: 1,
  targetType: 1,
  targetId: 1,
  reason: 1,
  before: 1,
  after: 1
};

const escapeRegex = (str = '') => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getAllowedCategoriesForRole = (role) => {
  if (role === 'accountant') return ['payroll'];
  if (role === 'hr') {
    return Object.keys(CATEGORY_LABELS).filter((key) => HR_ALLOWED_CATEGORIES.has(key));
  }
  return Object.keys(CATEGORY_LABELS);
};

/**
 * Xây dựng bộ lọc cô lập dữ liệu nhật ký theo cơ sở trường học (`tenantId`).
 * Hỗ trợ tương thích ngược cho các bản ghi lịch sử chưa có `tenantId` nhưng do nhân sự thuộc đúng `tenantId` tạo ra.
 */
const buildAuditTenantScope = async (req, actorField = 'actorId') => {
  const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
  const rawTenantId = req.tenantId || req.user?.tenantId || null;

  const tenantUsers = await User.find(tenantFilter).select('_id').lean();
  const tenantUserIds = tenantUsers.map((u) => u._id);

  if (rawTenantId && mongoose.isValidObjectId(rawTenantId)) {
    const tenantObjectId = new mongoose.Types.ObjectId(String(rawTenantId));
    return {
      $or: [
        { tenantId: tenantObjectId },
        { tenantId: { $in: [null, undefined] }, [actorField]: { $in: tenantUserIds } }
      ]
    };
  }

  return {
    tenantId: { $in: [null, undefined] },
    [actorField]: { $in: tenantUserIds }
  };
};

const buildPipelines = (actorIdScope, actorRefScope, callerRole) => {
  const securityMatch = callerRole === 'hr'
    ? { ...actorIdScope, action: HR_SCOPED_ACTIONS }
    : { ...actorIdScope };

  return {
    access: [
      { $match: actorIdScope },
      {
        $project: {
          ...base,
          source: { $literal: 'access' },
          occurredAt: 1,
          category: 1,
          operation: 1,
          result: 1,
          targetLabel: 1,
          recordIds: 1,
          route: 1,
          filters: 1,
          scope: 1,
          statusCode: 1
        }
      }
    ],
    security: [
      { $match: securityMatch },
      {
        $project: {
          ...base,
          source: { $literal: 'security' },
          occurredAt: { $ifNull: ['$occurredAt', '$createdAt'] },
          category: categoryExpression,
          operation: { $literal: 'change' },
          result: { $literal: 'allowed' }
        }
      }
    ],
    payroll: [
      { $match: actorIdScope },
      {
        $project: {
          ...base,
          source: { $literal: 'payroll' },
          occurredAt: '$createdAt',
          category: { $literal: 'payroll' },
          operation: { $literal: 'change' },
          targetType: { $literal: 'Payroll' },
          targetId: '$payrollId',
          result: { $literal: 'allowed' }
        }
      }
    ],
    timekeeping: [
      { $match: actorRefScope },
      {
        $project: {
          ...base,
          actorId: '$actor',
          source: { $literal: 'timekeeping' },
          occurredAt: { $ifNull: ['$timestamp', '$createdAt'] },
          category: { $cond: [{ $eq: ['$action', 'OVERTIME_RATE_SET'] }, 'payroll', 'timekeeping'] },
          operation: { $literal: 'change' },
          targetType: '$entity',
          targetId: '$entityId',
          before: '$oldValue',
          after: '$newValue',
          result: { $literal: 'allowed' }
        }
      }
    ]
  };
};

/**
 * Xây dựng điều kiện tìm kiếm ngôn ngữ tự nhiên kết hợp tên người thao tác, vai trò, nhãn nhóm dữ liệu và nội dung.
 */
const buildNaturalSearchMatch = (rawSearch) => {
  const keyword = String(rawSearch || '').trim().slice(0, 100);
  if (!keyword) return null;

  const safePattern = escapeRegex(keyword);
  const regex = new RegExp(safePattern, 'i');
  const lower = keyword.toLowerCase();

  const matchedRoles = Object.entries(ROLE_LABELS)
    .filter(([, label]) => label.toLowerCase().includes(lower))
    .map(([code]) => code);

  const matchedCategories = Object.entries(CATEGORY_LABELS)
    .filter(([, label]) => label.toLowerCase().includes(lower))
    .map(([code]) => code);

  // Ánh xạ nhanh các cụm từ đời thường của người dùng sang mã action hệ thống
  const keywordActionHints = [
    [/mật khẩu|bàn giao|cấp lại/, ['ACCOUNT_HANDOVER_PASSWORD_REISSUED']],
    [/phụ huynh|gộp con/, ['PARENT_ACCOUNT_CREATED', 'PARENT_STUDENTS_LINKED', 'PARENT_ACCOUNTS_AUTO_SYNCED']],
    [/tài khoản|cấp tk|thăng chức|phân quyền|khóa/, ['INTERNAL_ACCOUNT_CREATED', 'INTERNAL_ACCOUNT_ROLE_CHANGED', 'INTERNAL_ACCOUNT_UPDATED', 'INTERNAL_ACCOUNT_DEACTIVATED', 'INTERNAL_ACCOUNT_SUSPENDED', 'INTERNAL_ACCOUNT_RESUMED', 'INTERNAL_ACCOUNT_RESTORED', 'USER_STATUS_CHANGED']],
    [/học sinh|chuyển lớp|nhập học/, ['STUDENT_CREATED', 'STUDENT_UPDATED', 'STUDENT_STATUS_CHANGED', 'STUDENT_TRANSFERRED', 'STUDENT_PROFILE_CHANGE_REQUESTED', 'STUDENT_PROFILE_CHANGE_APPROVED', 'STUDENT_PROFILE_CHANGE_REJECTED']],
    [/máy chấm công|hikvision|khuôn mặt|sinh trắc/, ['TIMEKEEPING_DEVICE_MANAGED', 'BIOMETRIC_SYNC_EXECUTED', 'RAW_ATTENDANCE_INGESTED', 'MANUAL_CHECK_IN']],
    [/lương|chi trả|phụ cấp/, ['generated', 'adjusted', 'reviewed', 'confirmed', 'paid', 'reopened', 'OVERTIME_RATE_SET']],
    [/nghỉ phép|xin nghỉ/, ['EMPLOYEE_LEAVE_CREATED', 'EMPLOYEE_LEAVE_APPROVED', 'EMPLOYEE_LEAVE_REJECTED']],
    [/phân công|dạy thay|ca trực/, ['CLASSROOM_STAFF_ASSIGNED', 'STAFF_SHIFT_CREATED', 'STAFF_SHIFT_CANCELLED', 'STAFF_REPLACEMENT_CREATED', 'STAFF_REPLACEMENT_CANCELLED']]
  ];

  const matchedActions = [
    ...new Set(
      keywordActionHints
        .filter(([hintRegex]) => hintRegex.test(lower))
        .flatMap(([, codes]) => codes)
    )
  ];

  const orClauses = [
    { actorName: regex },
    { actorUsername: regex },
    { targetLabel: regex },
    { reason: regex },
    { action: regex },
    { route: regex }
  ];

  if (matchedRoles.length > 0) {
    orClauses.push({ actorRole: { $in: matchedRoles } });
  }
  if (matchedCategories.length > 0) {
    orClauses.push({ category: { $in: matchedCategories } });
  }
  if (matchedActions.length > 0) {
    orClauses.push({ action: { $in: matchedActions } });
  }

  return { $or: orClauses };
};

const models = { access: Access, security: Audit, payroll: Payroll, timekeeping: Attendance };

const output = (row, detail = false) => {
  const changes = changeFields(row.before, row.after);
  const { before, after, ...rest } = row;
  const baseRow = {
    ...rest,
    actorName: row.actorName || row.actorUsername || (row.actorId ? String(row.actorId) : 'Hệ thống tự động'),
    actorRole: row.actorRole || 'system',
    reason: safeReason(row.reason),
    changes: detail ? changes : changes.map(({ field }) => field),
    ...(detail ? { before: sanitizeAuditValue(before), after: sanitizeAuditValue(after) } : {})
  };
  const natural = enrichAuditNaturalLanguage(baseRow, detail);
  return {
    ...baseRow,
    ...natural
  };
};

exports.options = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const allowedCategoryKeys = getAllowedCategoriesForRole(req.user.role);

    const actorFilter = {
      ...tenantFilter,
      ...(req.user.role === 'hr' || req.user.role === 'accountant'
        ? { role: { $ne: 'parent' } }
        : {})
    };

    const rawActors = await User.find(actorFilter)
      .select('_id username role profile.fullName status')
      .sort({ role: 1, 'profile.fullName': 1, username: 1 })
      .limit(250)
      .lean();

    const actors = rawActors.map((u) => ({
      _id: String(u._id),
      username: u.username,
      fullName: u.profile?.fullName || u.username,
      role: u.role,
      roleLabel: formatRoleLabel(u.role),
      status: u.status
    }));

    const roles = Object.entries(ROLE_LABELS)
      .filter(([code]) => code !== 'superadmin' && code !== 'system')
      .filter(([code]) => !(req.user.role === 'hr' && code === 'parent'))
      .map(([value, label]) => ({ value, label }));

    return res.json({
      data: {
        categories: allowedCategoryKeys.map((value) => ({ value, label: CATEGORY_LABELS[value] })),
        roles,
        actors,
        permissions: [
          {
            role: 'Quản trị phân hiệu & Hiệu trưởng',
            scope: 'Theo dõi toàn bộ lịch sử cấp phát tài khoản, phân quyền, nhân sự, học sinh, máy chấm công, bảng lương và cảnh báo truy cập vượt quyền trong trường.'
          },
          {
            role: 'Nhân sự & Hành chính (HR)',
            scope: 'Tra cứu nhật ký hồ sơ nhân sự, tài khoản nhân viên, chấm công, nghỉ phép và quy trình tuyển dụng - đào tạo.'
          },
          {
            role: 'Kế toán tài chính',
            scope: 'Chỉ được phép tra cứu lịch sử khởi tạo, điều chỉnh, phê duyệt và chi trả bảng lương.'
          },
          {
            role: 'Giáo viên, Nhà bếp, Bảo vệ & Phụ huynh',
            scope: 'Không được truy cập trang Nhật ký kiểm soát tập trung của nhà trường.'
          }
        ]
      }
    });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ message: error.message });
    }
    return res.status(500).json({ message: 'Không thể tải danh mục bộ lọc nhật ký.' });
  }
};

exports.list = async (req, res) => {
  try {
    const { category, operation, actorId, actorRole, search, fromDate, toDate } = req.query;
    const allowedCategories = new Set(getAllowedCategoriesForRole(req.user.role));

    if ([fromDate, toDate].some((value) => {
      if (!value) return false;
      const parsed = new Date(`${value}T00:00:00Z`);
      return !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== value;
    })) {
      return res.status(400).json({ message: 'Ngày tra cứu không hợp lệ.' });
    }

    if (category && !CATEGORY_LABELS[category]) {
      return res.status(400).json({ message: 'Nhóm dữ liệu không hợp lệ.' });
    }
    if (req.user.role === 'accountant' && category && category !== 'payroll') {
      return res.status(403).json({ message: 'Kế toán chỉ xem nhật ký lương.' });
    }
    if (category && !allowedCategories.has(category)) {
      return res.status(403).json({ message: 'Bạn không có quyền xem nhóm dữ liệu nhật ký này.' });
    }
    if (operation && !['read', 'change', 'export', 'blocked'].includes(operation)) {
      return res.status(400).json({ message: 'Loại thao tác không hợp lệ.' });
    }
    if (actorRole && !ROLE_LABELS[actorRole]) {
      return res.status(400).json({ message: 'Vai trò lọc không hợp lệ.' });
    }
    if (actorId && !mongoose.isValidObjectId(actorId)) {
      return res.status(400).json({ message: 'Mã người thao tác không hợp lệ.' });
    }

    const end = toDate ? new Date(`${toDate}T23:59:59.999+07:00`) : new Date();
    const start = fromDate ? new Date(`${fromDate}T00:00:00+07:00`) : new Date(end.getTime() - 7 * 86400000);
    if (!Number.isFinite(+start) || !Number.isFinite(+end) || start > end || end - start > 366 * 86400000) {
      return res.status(400).json({ message: 'Khoảng thời gian tra cứu tối đa là 366 ngày.' });
    }

    const [actorIdScope, actorRefScope] = await Promise.all([
      buildAuditTenantScope(req, 'actorId'),
      buildAuditTenantScope(req, 'actor')
    ]);
    const scopedPipelines = buildPipelines(actorIdScope, actorRefScope, req.user.role);

    const andConditions = [{ occurredAt: { $gte: start, $lte: end } }];

    if (req.user.role === 'accountant') {
      andConditions.push({ category: 'payroll' });
    } else if (category) {
      andConditions.push({ category });
    } else if (req.user.role === 'hr') {
      andConditions.push({ category: { $in: [...allowedCategories] } });
    }

    if (operation) andConditions.push({ operation });
    if (actorRole) andConditions.push({ actorRole });
    if (actorId) andConditions.push({ actorId: new mongoose.Types.ObjectId(actorId) });

    const searchMatch = buildNaturalSearchMatch(search);
    if (searchMatch) andConditions.push(searchMatch);

    const finalMatch = andConditions.length === 1 ? andConditions[0] : { $and: andConditions };

    const page = Math.max(1, Math.min(100000, parseInt(req.query.page, 10) || 1));
    const pageSize = Math.max(5, Math.min(50, parseInt(req.query.pageSize, 10) || 15));

    const pipeline = [
      ...scopedPipelines.access,
      ...['security', 'payroll', 'timekeeping'].map((source) => ({
        $unionWith: { coll: models[source].collection.name, pipeline: scopedPipelines[source] }
      })),
      { $match: finalMatch },
      { $sort: { occurredAt: -1, source: 1, _id: -1 } },
      {
        $facet: {
          rows: [{ $skip: (page - 1) * pageSize }, { $limit: pageSize }],
          total: [{ $count: 'count' }],
          byOperation: [{ $group: { _id: '$operation', count: { $sum: 1 } } }]
        }
      }
    ];

    const [result] = await Access.aggregate(pipeline).allowDiskUse(true);
    const totalCount = result.total[0]?.count || 0;
    const opMap = Object.fromEntries((result.byOperation || []).map((item) => [item._id, item.count]));

    return res.json({
      data: {
        rows: result.rows.map((row) => output(row)),
        total: totalCount,
        page,
        pageSize,
        summary: {
          total: totalCount,
          change: opMap.change || 0,
          read: opMap.read || 0,
          export: opMap.export || 0,
          blocked: opMap.blocked || 0
        }
      }
    });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ message: error.message });
    }
    return res.status(500).json({ message: 'Không thể tải nhật ký hoạt động.' });
  }
};

exports.detail = async (req, res) => {
  try {
    const { source, id } = req.params;
    if (!models[source] || !mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: 'Bản ghi nhật ký không hợp lệ.' });
    }

    const [actorIdScope, actorRefScope] = await Promise.all([
      buildAuditTenantScope(req, 'actorId'),
      buildAuditTenantScope(req, 'actor')
    ]);
    const scopedPipelines = buildPipelines(actorIdScope, actorRefScope, req.user.role);

    const [row] = await models[source].aggregate([
      { $match: { _id: new mongoose.Types.ObjectId(id) } },
      ...scopedPipelines[source]
    ]);
    if (!row) {
      return res.status(404).json({ message: 'Không tìm thấy bản ghi nhật ký trong phạm vi trường của bạn.' });
    }

    const allowedCategories = new Set(getAllowedCategoriesForRole(req.user.role));
    if (req.user.role === 'accountant' && row.category !== 'payroll') {
      return res.status(403).json({ message: 'Kế toán chỉ xem nhật ký lương.' });
    }
    if (!allowedCategories.has(row.category)) {
      return res.status(403).json({ message: 'Bạn không có quyền xem chi tiết nhật ký này.' });
    }

    return res.json({ data: output(row, true) });
  } catch (error) {
    if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
      return res.status(error.statusCode || 403).json({ message: error.message });
    }
    return res.status(500).json({ message: 'Không thể tải chi tiết bản ghi nhật ký.' });
  }
};
