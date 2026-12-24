const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');
const mongoose = require('mongoose');
const { buildVietnameseSearchRegex } = require('../utils/vietnameseSearch');
const bcrypt = require('bcryptjs');
const { hashPassword } = require('../utils/passwordHash');
const { encryptHandoverPassword } = require('../utils/handoverCredentialCrypto');
const {
    normalizeLoginUsername,
    normalizeAccountEmail,
    checkAccountIdentityConflict
} = require('../services/accountIdentityService');
const Employee = require('../models/zone2_hr/Employee');
const StaffHandover = require('../models/zone2_hr/StaffHandover');
const Department = require('../models/zone2_hr/Department');
const Tenant = require('../models/zone1_system/Tenant');
const User = require('../models/zone1_system/User');
const {
    DEPARTMENT_LABELS,
    normalizeDepartmentCode,
    getDepartmentLabel,
    resolveValidTenantCampus,
    normalizeEthnicity,
    normalizeIdCardIssuePlace,
    normalizeDegreeCode,
    normalizeFamilyRelationCode,
    normalizeBankCode,
    normalizeHrHealthStatus
} = require('../constants/preschoolEnums');
const {
    uploadEmployeeMediaMiddleware,
    addMediaToEmployee,
    streamEmployeeMediaFile,
    removeEmployeeMedia
} = require('../services/employeeMediaService');
const LeaveRequest = require('../models/zone2_hr/LeaveRequest');
const Payroll = require('../models/zone2_hr/Payroll');
const PayrollEvent = require('../models/zone2_hr/PayrollEvent');
const AttendanceRecord = require('../models/zone2_hr/AttendanceRecord');
const RawAttendanceEvent = require('../models/zone2_hr/RawAttendanceEvent');
const Classroom = require('../models/zone3_school/Classroom');
const { buildPersonCodeVariants } = require('../services/personCodeService');
const OvertimeRequest = require('../models/zone2_hr/OvertimeRequest');
const OvertimeRate = require('../models/zone2_hr/OvertimeRate');
const HrAccessLog = require('../models/zone2_hr/HrAccessLog');
const AccountingPeriod = require('../models/zone4_finance/AccountingPeriod');
const Notification = require('../models/zone1_system/Notification');
const AuditLog = require('../models/zone1_system/AuditLog');
const { sanitizeAuditValue, safeReason } = require('../services/hrAuditSafetyService');
const { datesBetween, scheduledLeaveDates, leaveDatesInYear } = require('../services/staffLeaveService');
const { getWorkDate, isValidWorkDate, startOfWorkDate } = require('../utils/dateHelpers');
const { getStaffingSnapshot } = require('../services/staffingService');
const { REVIEW_MONTHLY_SALARY_BELOW, isUnverifiedLowMonthlySalary } = require('../services/salaryPolicyService');
const { lockOpenPeriod } = require('../services/accountingPeriodService');
const { assertPersonCodeAvailable, generateNextPersonCode, normalizePersonCode } = require('../services/personCodeService');
const { runSafeTransaction } = require('../utils/safeTransaction');
const {
    buildTenantFilter,
    assertTenantContext,
    InvalidTenantContextError
} = require('../services/tenantFilterService');
const {
    cleanupStaffOperationalAssignments,
    syncEmployeeToKitchenStaffIfApplicable,
    syncStaffDisplayNameReferences,
    backfillEmployeeBiometricUserLink
} = require('../services/staffLifecycleSyncService');
const {
    TEACHER_ABSENCE_EVENTS,
    collectAffectedClassroomsBeforeTeacherChange,
    dispatchTeacherAbsenceAlerts
} = require('../modules/teacher-continuity');
const Asset = require('../models/zone6_procurement/Asset');
const KitchenStaff = require('../models/zone5_nutrition/KitchenStaff');
const AttendanceDevicePersonMapping = require('../models/zone2_hr/AttendanceDevicePersonMapping');
const { buildAccessStatusInfo } = require('../services/accountAccessLifecycleService');
const { isVicePrincipal } = require('../middlewares/subRoleAccessMiddleware');
const {
    MAIN_CAMPUS_CODE,
    findCampusInTenant,
    recordMatchesCampus,
    getReqCampusContext,
    resolveEffectiveReadCampus,
    buildCampusMongoCondition,
    mergeFilterWithCampus,
    assertCampusWriteAccess,
    getScopedClassroomIds,
    assertCampusResourceQuota
} = require('../services/campusScopeService');

/**
 * Đảm bảo `req.tenant` đã được nạp đầy đủ danh sách `campuses` trước khi kiểm tra phạm vi & hạn mức phân hiệu.
 */
const ensureReqTenantLoaded = async (req, tenantId, session = null) => {
    if (!req.tenant && tenantId && mongoose.isValidObjectId(tenantId)) {
        const query = Tenant.findById(tenantId).select('name campuses quotas');
        if (session) query.session(session);
        const tenantDoc = await query.lean();
        if (tenantDoc) {
            req.tenant = tenantDoc;
            req.campusContext = null;
        }
    }
};

const CLASSROOM_TEACHING_POSITIONS = new Set(['teacher', 'head_teacher', 'assistant_teacher']);

const maskSensitiveHrCode = (rawVal) => {
    const str = String(rawVal || '').trim();
    if (!str) return '';
    if (str.length <= 4) return '****';
    return `${'*'.repeat(Math.max(4, str.length - 4))}${str.slice(-4)}`;
};

const isWorkDateClosed = async (workDateStr, tenantFilter, session = null) => {
    const ym = String(workDateStr || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) return false;
    const query = AccountingPeriod.exists({ ...tenantFilter, month: ym, status: 'closed' });
    return Boolean(await (session ? query.session(session) : query));
};

/**
 * Kích hoạt / khôi phục tài khoản nhân sự chuẩn mực khi chuyển trạng thái Employee từ Đã nghỉ việc sang Đang làm việc:
 * đặt `status = 'active'`, xóa hạn truy cập cũ, ghi `accessStatusInfo`, nâng `authVersion` để thu hồi token cũ
 * và bật lại ánh xạ máy chấm công trong cùng giao dịch.
 */
const applyAccountActivation = async ({ user, employee, actor, reason = '', tenantFilter = {}, session = null }) => {
    if (!user?._id) return;
    const infoAction = user.status === 'inactive' ? 'restored' : 'resumed';
    const cleanReason = String(reason || 'Kích hoạt lại từ Hồ sơ Nhân sự').trim().slice(0, 300);
    const prevStatus = user.status;
    const prevAuthVersion = user.authVersion || 0;

    await User.updateOne(
        { _id: user._id, ...tenantFilter },
        {
            $set: {
                status: 'active',
                accessEndsAt: null,
                accessStatusInfo: buildAccessStatusInfo(infoAction, cleanReason, actor)
            },
            $inc: { authVersion: 1, assignmentVersion: 1 }
        },
        session ? { session } : undefined
    );

    const mappingOr = [{ userId: user._id }];
    if (employee?._id && isValidObjectId(employee._id)) {
        mappingOr.push({ subjectType: 'EMPLOYEE', subjectId: employee._id });
    }
    await AttendanceDevicePersonMapping.updateMany(
        { ...tenantFilter, $or: mappingOr },
        { $set: { active: true } },
        session ? { session } : undefined
    );

    if (actor?._id) {
        await AuditLog.create(
            [
                {
                    ...(employee?.tenantId ? { tenantId: employee.tenantId } : {}),
                    actorId: actor._id,
                    actorUsername: actor.username || 'staff',
                    action: infoAction === 'restored' ? 'INTERNAL_ACCOUNT_RESTORED' : 'INTERNAL_ACCOUNT_RESUMED',
                    targetType: 'User',
                    targetId: user._id,
                    before: { status: prevStatus, authVersion: prevAuthVersion },
                    after: { status: 'active', authVersion: prevAuthVersion + 1 },
                    reason: cleanReason
                }
            ],
            session ? { session } : undefined
        );
    }
};

// NOTE: Tài khoản `admin` (Quản trị viên Nhà trường & Quản trị Phân hiệu) chỉ dùng quản trị vận hành hệ thống,
// tuyệt đối KHÔNG tham gia chấm công, KHÔNG tạo hồ sơ `Employee` và KHÔNG đưa vào bảng lương (`Payroll`).
const {
    STAFF_PAYROLL_ACCOUNT_ROLES,
    ADMIN_NO_TIMEKEEPING_MESSAGE,
    isOperationalAdminRole
} = require('../modules/hr');
const STAFF_ACCOUNT_ROLES = [...STAFF_PAYROLL_ACCOUNT_ROLES];
const ROLE_POSITIONS = {
    principal: new Set(['principal', 'vice_principal']),
    teacher: new Set(['teacher', 'head_teacher', 'assistant_teacher', 'youth_leader', 'general_supervisor']),
    accountant: new Set(['accountant', 'chief_accountant']),
    chef: new Set(['head_chef', 'chef', 'kitchen_helper']),
    guard: new Set(['security', 'nurse', 'cleaner', 'maintenance', 'driver']),
    hr: new Set(['hr', 'office_admin'])
};
const DEFAULT_POSITION_BY_ROLE = { principal: 'principal', teacher: 'teacher', accountant: 'accountant', chef: 'chef', guard: 'security', hr: 'hr' };
const DEFAULT_PAYROLL_ROLE_BY_ACCOUNT_ROLE = { principal: 'principal', teacher: 'teacher', accountant: 'accountant', chef: 'chef', guard: 'guard', hr: 'hr' };
const EMPLOYEE_CODE_PREFIX_BY_ROLE = { principal: 'HT', teacher: 'GV', accountant: 'KT', chef: 'BEP', guard: 'NV', hr: 'NS' };
const EMPLOYEE_FIELDS = [
    'employeeCode',
    'fullName',
    'avatarUrl',
    'gender',
    'birthDate',
    'phone',
    'email',
    'address',
    'hometown',
    'ethnicity',
    'idCard',
    'idCardIssueDate',
    'idCardIssuePlace',
    'taxCode',
    'socialInsuranceNumber',
    'familyInfo',
    'campus',
    'campusCode',
    'departmentId',
    'departmentCode',
    'departmentName',
    'position',
    'payrollRole',
    'qualification',
    'healthCheck',
    'notes',
    'salaryConfig',
    'startDate',
    'contractType',
    'contractNumber',
    'contractSignedDate',
    'contractStartDate',
    'endDate',
    'status'
];
const PROFILE_HISTORY_FIELDS = [
    'employeeCode',
    'fullName',
    'gender',
    'birthDate',
    'idCard',
    'socialInsuranceNumber',
    'phone',
    'email',
    'address',
    'campus',
    'campusCode',
    'position',
    'payrollRole',
    'qualification',
    'healthCheck',
    'startDate',
    'contractType',
    'contractNumber',
    'contractSignedDate',
    'contractStartDate',
    'endDate',
    'status'
];
const profileSnapshot = (employee) => Object.fromEntries(PROFILE_HISTORY_FIELDS.map((key) => [key, employee?.[key] ?? null]).concat([
    ['userId', employee?.userId?._id || employee?.userId || null],
    ['baseSalary', employee?.salaryConfig?.baseSalary ?? null],
    ['standardWorkDays', employee?.salaryConfig?.standardWorkDays ?? 26],
    ['lowMonthlySalaryConfirmed', employee?.salaryConfig?.lowMonthlySalaryConfirmed === true]
]));
const changedSnapshot = (before, after) => {
    const keys = Object.keys(after).filter((key) => String(before[key] ?? '') !== String(after[key] ?? ''));
    return { before: Object.fromEntries(keys.map((key) => [key, before[key]])), after: Object.fromEntries(keys.map((key) => [key, after[key]])) };
};
const normalizeProfileDates = (data) => {
    for (const key of ['birthDate', 'idCardIssueDate', 'startDate', 'contractSignedDate', 'contractStartDate', 'endDate']) {
        if (!Object.hasOwn(data, key)) continue;
        if (!data[key]) { data[key] = null; continue; }
        const rawStr = String(data[key]).trim().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(rawStr)) throw httpError(`${key} phải có định dạng YYYY-MM-DD`, 422);
        const parsed = new Date(`${rawStr}T12:00:00.000Z`);
        if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== rawStr) throw httpError(`${key} không hợp lệ`, 422);
        data[key] = parsed;
    }
    if (Object.hasOwn(data, 'gender') && !data.gender) data.gender = null;
    if (data.contractType === '') data.contractType = null;
    if (data.contractType === 'indefinite') data.endDate = null;
    if (Object.hasOwn(data, 'ethnicity')) {
        data.ethnicity = normalizeEthnicity(data.ethnicity);
    }
    if (Object.hasOwn(data, 'idCard')) {
        data.idCard = String(data.idCard || '').trim();
    }
    if (Object.hasOwn(data, 'idCardIssuePlace')) {
        data.idCardIssuePlace = normalizeIdCardIssuePlace(data.idCardIssuePlace);
    }
    if (Object.hasOwn(data, 'employeeCode') && data.employeeCode !== null && data.employeeCode !== undefined && typeof data.employeeCode !== 'string') {
        throw httpError('Mã nhân viên không hợp lệ', 422);
    }
    const {
        validateVietnamesePersonName,
        validateVietnamesePhoneStrict,
        validateVietnameseAddress
    } = require('../utils/vietnamInputValidators');
    if (Object.hasOwn(data, 'fullName')) {
        if (data.fullName === null || data.fullName === undefined || typeof data.fullName !== 'string') {
            throw httpError('Họ và tên nhân viên không hợp lệ', 422);
        }
        const empNameCheck = validateVietnamesePersonName(data.fullName, { fieldLabel: 'Họ và tên nhân viên' });
        if (!empNameCheck.valid) {
            throw httpError(empNameCheck.message, 422);
        }
        data.fullName = empNameCheck.normalized;
    }
    if (Object.hasOwn(data, 'phone')) {
        if (data.phone !== null && data.phone !== undefined && typeof data.phone !== 'string') {
            throw httpError('Số điện thoại không hợp lệ', 422);
        }
        const empPhoneCheck = validateVietnamesePhoneStrict(data.phone || '', { fieldLabel: 'Số điện thoại nhân viên' });
        if (!empPhoneCheck.valid) {
            throw httpError(empPhoneCheck.message, 422);
        }
        data.phone = empPhoneCheck.cleaned;
    }
    if (Object.hasOwn(data, 'address') && data.address !== null && data.address !== undefined) {
        if (typeof data.address !== 'string') {
            throw httpError('Địa chỉ nhân viên không hợp lệ', 422);
        }
        const empAddrCheck = validateVietnameseAddress(data.address, { fieldLabel: 'Địa chỉ nhân viên' });
        if (!empAddrCheck.valid) {
            throw httpError(empAddrCheck.message, 422);
        }
        data.address = empAddrCheck.cleaned;
    }
    if (Object.hasOwn(data, 'email') && data.email !== null && data.email !== undefined && typeof data.email !== 'string') {
        throw httpError('Email không hợp lệ', 422);
    }
    if (Object.hasOwn(data, 'qualification') && data.qualification !== null && data.qualification !== undefined && !isPlainObject(data.qualification)) {
        throw httpError('Thông tin trình độ chuyên môn không hợp lệ', 422);
    }
    if (isPlainObject(data.qualification)) {
        data.qualification = {
            ...data.qualification,
            degree: normalizeDegreeCode(data.qualification.degree),
            major: String(data.qualification.major || '').trim().slice(0, 160),
            institution: String(data.qualification.institution || '').trim().slice(0, 200),
            pedagogicalCert: String(data.qualification.pedagogicalCert || '').trim().slice(0, 200),
            certificatesNote: String(data.qualification.certificatesNote || '').trim().slice(0, 500)
        };
    }
    if (Object.hasOwn(data, 'healthCheck') && data.healthCheck !== null && data.healthCheck !== undefined && !isPlainObject(data.healthCheck)) {
        throw httpError('Thông tin khám sức khỏe không hợp lệ', 422);
    }
    if (isPlainObject(data.healthCheck)) {
        const nextHealth = { ...data.healthCheck };
        for (const hKey of ['lastCheckDate', 'expiryDate']) {
            if (!Object.hasOwn(nextHealth, hKey)) continue;
            if (!nextHealth[hKey]) {
                nextHealth[hKey] = null;
                continue;
            }
            const rawStr = String(nextHealth[hKey]).trim().slice(0, 10);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(rawStr)) {
                throw httpError(`Ngày khám sức khỏe (${hKey}) phải có định dạng YYYY-MM-DD`, 422);
            }
            const parsed = new Date(`${rawStr}T12:00:00.000Z`);
            if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== rawStr) {
                throw httpError(`Ngày khám sức khỏe (${hKey}) không hợp lệ`, 422);
            }
            nextHealth[hKey] = parsed;
        }
        nextHealth.status = normalizeHrHealthStatus(nextHealth.status);
        nextHealth.facility = String(nextHealth.facility || '').trim().slice(0, 200);
        nextHealth.note = String(nextHealth.note || '').trim().slice(0, 500);
        data.healthCheck = nextHealth;
    }
    if (Object.hasOwn(data, 'notes')) {
        data.notes = typeof data.notes === 'string' ? data.notes.trim().slice(0, 1000) : '';
    }
    if (Object.hasOwn(data, 'avatarUrl')) {
        data.avatarUrl = typeof data.avatarUrl === 'string' ? data.avatarUrl.trim().slice(0, 1000) : '';
    }
    if (Object.hasOwn(data, 'familyInfo') && data.familyInfo !== null && data.familyInfo !== undefined && !isPlainObject(data.familyInfo)) {
        throw httpError('Thông tin gia đình không hợp lệ', 422);
    }
    if (isPlainObject(data.familyInfo)) {
        data.familyInfo = {
            ...data.familyInfo,
            emergencyContactRelation: normalizeFamilyRelationCode(data.familyInfo.emergencyContactRelation)
        };
    }
    if (Object.hasOwn(data, 'salaryConfig')) {
        if (!isPlainObject(data.salaryConfig)) {
            throw httpError('Cấu hình lương (salaryConfig) phải là đối tượng hợp lệ', 422);
        }
        if (Object.hasOwn(data.salaryConfig, 'bankAccount') && data.salaryConfig.bankAccount !== null && data.salaryConfig.bankAccount !== undefined && !isPlainObject(data.salaryConfig.bankAccount)) {
            throw httpError('Thông tin tài khoản ngân hàng không hợp lệ', 422);
        }
    }
    if (isPlainObject(data.salaryConfig?.bankAccount)) {
        data.salaryConfig = {
            ...data.salaryConfig,
            bankAccount: {
                ...data.salaryConfig.bankAccount,
                bankName: normalizeBankCode(data.salaryConfig.bankAccount.bankName)
            }
        };
    }
};

const httpError = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const isValidObjectId = (value) => mongoose.isValidObjectId(value);
const isPlainObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const safeBodyOf = (req) => (isPlainObject(req?.body) ? req.body : {});
const resolveHrErrorStatus = (error, fallbackStatus = 500) => (
    error?.statusCode
    || (error?.code === 11000 ? 409
        : error?.name === 'ValidationError' ? 422
            : error?.name === 'CastError' ? 400
                : error?.name === 'InvalidTenantContextError' ? 403
                    : fallbackStatus)
);
const pickEmployeeFields = (body = {}) => {
    const safeBody = isPlainObject(body) ? body : {};
    return Object.fromEntries(EMPLOYEE_FIELDS.filter((field) => Object.hasOwn(safeBody, field)).map((field) => [field, safeBody[field]]));
};
const PAYROLL_ROLES = new Set(['principal', 'teacher', 'accountant', 'chef', 'guard', 'hr']);
const ACCOUNT_ROLE_BY_POSITION = Object.freeze({
    principal: 'principal',
    vice_principal: 'principal',
    general_supervisor: 'teacher',
    youth_leader: 'teacher',
    head_teacher: 'teacher',
    teacher: 'teacher',
    assistant_teacher: 'teacher',
    chief_accountant: 'accountant',
    accountant: 'accountant',
    head_chef: 'chef',
    chef: 'chef',
    kitchen_helper: 'chef',
    security: 'guard',
    nurse: 'guard',
    cleaner: 'guard',
    maintenance: 'guard',
    driver: 'guard',
    hr: 'hr',
    office_admin: 'hr'
});
const payrollRoleFromPosition = (position) => ACCOUNT_ROLE_BY_POSITION[position] || 'teacher';

const runHrTransaction = async (operation) =>
    runSafeTransaction(operation, 'MongoDB phải chạy Replica Set để liên kết tài khoản và hồ sơ nhân sự an toàn');

const resolveDepartment = async (departmentId, session, tenantFilter = {}) => {
    if (!departmentId) return { departmentId: undefined, departmentName: '' };
    if (!isValidObjectId(departmentId)) throw httpError('ID tổ/bộ phận không hợp lệ');
    const department = await Department.findOne({ _id: departmentId, status: 'active', ...tenantFilter }).session(session);
    if (!department) throw httpError('Không tìm thấy tổ/bộ phận đang hoạt động', 404);
    return { departmentId: department._id, departmentName: department.name };
};

const resolveStaffAccount = async (userId, employeeId, session, tenantFilter = {}) => {
    if (!userId) return null;
    if (!isValidObjectId(userId)) throw httpError('ID tài khoản nhân sự không hợp lệ');
    const user = await User.findOne({ _id: userId, ...tenantFilter }).session(session);
    if (user && isOperationalAdminRole(user.role)) {
        throw httpError(ADMIN_NO_TIMEKEEPING_MESSAGE, 422);
    }
    if (!user || !STAFF_ACCOUNT_ROLES.includes(user.role)) throw httpError('Tài khoản được chọn không phải tài khoản nhân sự hợp lệ', 422);
    if (user.status !== 'active') throw httpError('Chỉ có thể liên kết tài khoản nhân sự đang hoạt động', 422);
    const linked = await Employee.findOne({ userId: user._id, ...(employeeId ? { _id: { $ne: employeeId } } : {}), ...tenantFilter }).session(session);
    if (linked) throw httpError('Tài khoản này đã được liên kết với một hồ sơ nhân sự khác', 409);
    return user;
};

const validateEmployeeData = (data, linkedUser = null, { allowRoleSync = false } = {}) => {
    if (!String(data.employeeCode || '').trim() || !String(data.fullName || '').trim()) {
        throw httpError('Mã nhân viên và họ tên là bắt buộc', 422);
    }
    if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(data.email))) throw httpError('Email không hợp lệ', 422);
    if (data.phone && !/^[0-9+().\s-]{8,20}$/.test(String(data.phone))) throw httpError('Số điện thoại không hợp lệ', 422);
    if (data.idCard && !/^(?:\d{9}|\d{12})$/.test(String(data.idCard).trim())) {
        throw httpError('Số CCCD/CMND phải gồm đúng 9 hoặc 12 chữ số.', 422);
    }
    if (data.gender && !['male', 'female', 'other'].includes(String(data.gender))) {
        throw httpError('Giới tính không hợp lệ', 422);
    }
    if (data.contractStartDate && data.endDate && new Date(data.endDate) < new Date(data.contractStartDate)) throw httpError('Ngày hết hạn hợp đồng không được trước ngày hiệu lực', 422);
    if (data.contractSignedDate && data.contractStartDate && new Date(data.contractStartDate) < new Date(data.contractSignedDate)) throw httpError('Ngày hiệu lực hợp đồng không được trước ngày ký', 422);
    const salary = data.salaryConfig || {};
    if (salary.baseSalary !== undefined && (!Number.isSafeInteger(Number(salary.baseSalary)) || Number(salary.baseSalary) < 0 || Number(salary.baseSalary) > 1000000000)) throw httpError('Lương tháng phải là số nguyên từ 0 đến 1.000.000.000đ', 422);
    if (salary.lowMonthlySalaryConfirmed !== undefined && typeof salary.lowMonthlySalaryConfirmed !== 'boolean') throw httpError('Xác nhận mức lương tháng không hợp lệ', 422);
    if (salary.standardWorkDays !== undefined && (!Number.isInteger(Number(salary.standardWorkDays)) || Number(salary.standardWorkDays) < 1 || Number(salary.standardWorkDays) > 31)) throw httpError('Số ngày công chuẩn phải từ 1 đến 31', 422);
    if (['positionAllowance', 'lunchAllowance'].some((field) => salary[field] !== undefined && (!Number.isSafeInteger(Number(salary[field])) || Number(salary[field]) < 0 || Number(salary[field]) > 1000000000))) throw httpError('Phụ cấp phải là số nguyên không âm', 422);
    if (isUnverifiedLowMonthlySalary(salary)) throw httpError(`Mức lương ${Number(salary.baseSalary).toLocaleString('vi-VN')}đ/tháng dưới ${REVIEW_MONTHLY_SALARY_BELOW.toLocaleString('vi-VN')}đ, dễ nhầm với tiền một công. Hãy kiểm tra đơn vị và xác nhận rõ trước khi lưu.`, 422);
    if (!Object.hasOwn(ACCOUNT_ROLE_BY_POSITION, data.position)) {
        throw httpError('Chức vụ / vị trí công tác không hợp lệ', 422);
    }
    if (!allowRoleSync && linkedUser && !ROLE_POSITIONS[linkedUser.role]?.has(data.position)) {
        throw httpError(`Vị trí không phù hợp với vai trò tài khoản ${linkedUser.role}`, 422);
    }
    if (!PAYROLL_ROLES.has(data.payrollRole)) throw httpError('Vai trò tính lương không hợp lệ', 422);
    if (!allowRoleSync) {
        const accountPayrollRole = linkedUser && DEFAULT_PAYROLL_ROLE_BY_ACCOUNT_ROLE[linkedUser.role];
        if (accountPayrollRole && data.payrollRole !== accountPayrollRole) {
            throw httpError('Vai trò tính lương phải trùng với vai trò của tài khoản đã liên kết', 422);
        }
    }
};

const syncLinkedUser = async (user, employee, session, tenantFilter = {}, options = {}) => {
    if (!user) return;
    const code = String(employee.employeeCode).trim().toUpperCase();
    const duplicateCode = await User.exists({ 'employeeInfo.employeeId': code, _id: { $ne: user._id }, ...tenantFilter }).session(session);
    if (duplicateCode) throw httpError('Mã nhân viên đang được dùng bởi một tài khoản khác', 409);
    const cleanSyncEmail = normalizeAccountEmail(employee.email);
    if (cleanSyncEmail) {
        const emailConflict = await checkAccountIdentityConflict({
            tenantFilter,
            email: cleanSyncEmail,
            excludeUserId: user._id,
            session
        });
        if (emailConflict.hasConflict) {
            throw httpError(emailConflict.message, 409);
        }
    }
    const empFamily = employee.familyInfo?.toObject ? employee.familyInfo.toObject() : (employee.familyInfo || {});
    const nextRole =
        options.nextAccountRole && user.role !== 'admin' && STAFF_ACCOUNT_ROLES.includes(options.nextAccountRole)
            ? options.nextAccountRole
            : user.role;
    const roleChanged = nextRole !== user.role;
    const positionChanged = Boolean(options.previousPosition && options.previousPosition !== employee.position);
    const campusChanged = Boolean(options.campusChanged);
    const resolvedEmpCampusCode = String(employee.campusCode || MAIN_CAMPUS_CODE).trim().toUpperCase() || MAIN_CAMPUS_CODE;
    const resolvedEmpCampusName = String(employee.campus || 'Cơ sở chính').trim() || 'Cơ sở chính';

    const campusScopePatch = {};
    if (campusChanged) {
        if (resolvedEmpCampusCode !== MAIN_CAMPUS_CODE) {
            campusScopePatch.campusScope = 'campus';
        } else if (options.transferredToMain && user.campusScope === 'campus') {
            campusScopePatch.campusScope = '';
        }
    }

    const updateDoc = {
        $set: {
            ...(roleChanged ? { role: nextRole } : {}),
            ...campusScopePatch,
            'profile.fullName': employee.fullName.trim(),
            ...(employee.avatarUrl ? { 'profile.avatar': employee.avatarUrl } : {}),
            'profile.gender': employee.gender || '',
            'profile.birthDate': employee.birthDate || null,
            'profile.phone': String(employee.phone || '').trim(),
            'profile.email': String(employee.email || '').trim().toLowerCase(),
            'profile.address': String(employee.address || '').trim(),
            'profile.hometown': String(employee.hometown || '').trim(),
            'profile.ethnicity': String(employee.ethnicity || 'Kinh').trim(),
            'profile.idCard': String(employee.idCard || '').trim(),
            'profile.idCardIssueDate': employee.idCardIssueDate || null,
            'profile.idCardIssuePlace': String(employee.idCardIssuePlace || '').trim(),
            'profile.familyInfo': {
                maritalStatus: empFamily.maritalStatus || '',
                spouseName: empFamily.spouseName || '',
                spousePhone: empFamily.spousePhone || '',
                childrenCount: Number(empFamily.childrenCount || 0),
                emergencyContactName: empFamily.emergencyContactName || '',
                emergencyContactRelation: empFamily.emergencyContactRelation || '',
                emergencyContactPhone: empFamily.emergencyContactPhone || '',
                familyNote: empFamily.familyNote || ''
            },
            'employeeInfo.employeeId': code,
            'employeeInfo.baseSalary': Number(employee.salaryConfig?.baseSalary || 0),
            'employeeInfo.position': employee.position,
            'employeeInfo.campus': resolvedEmpCampusName,
            'employeeInfo.campusCode': resolvedEmpCampusCode,
            'employeeInfo.departmentCode': employee.departmentCode || normalizeDepartmentCode(employee.departmentName, employee.position)
        }
    };

    if (roleChanged || campusChanged) {
        updateDoc.$inc = { authVersion: 1, assignmentVersion: 1 };
    } else if (positionChanged) {
        updateDoc.$inc = { assignmentVersion: 1 };
    }

    await User.updateOne({ _id: user._id }, updateDoc, { session });

    // Nếu trước đó giáo viên đã được phân công đứng lớp trực tiếp bằng Employee._id (khi chưa có tài khoản),
    // tự động chuyển sang User._id ngay khi liên kết tài khoản để giáo viên đăng nhập thấy lớp ngay
    if (nextRole === 'teacher' && employee?._id) {
        await Classroom.updateMany(
            { homeroomTeacherId: employee._id, ...tenantFilter },
            { $set: { homeroomTeacherId: user._id } },
            { session }
        );
        await Classroom.updateMany(
            { 'teachers.teacherId': employee._id, ...tenantFilter },
            { $set: { 'teachers.$[elem].teacherId': user._id } },
            { arrayFilters: [{ 'elem.teacherId': employee._id }], session }
        );
    }

    if (roleChanged && options.actor) {
        await AuditLog.create([{
            ...(employee.tenantId ? { tenantId: employee.tenantId } : {}),
            actorId: options.actor._id,
            actorUsername: options.actor.username,
            action: 'INTERNAL_ACCOUNT_UPDATED',
            targetType: 'User',
            targetId: user._id,
            reason: `Đồng bộ vai trò tài khoản khi bổ nhiệm chức vụ (${options.previousPosition || user.role} -> ${employee.position})`,
            before: { role: user.role, position: options.previousPosition || user.employeeInfo?.position || '' },
            after: { role: nextRole, position: employee.position }
        }], { session });
    }
};

const clearFormerLinkedUser = async (user, employeeCode, session) => {
    if (!user || String(user.employeeInfo?.employeeId || '').toUpperCase() !== String(employeeCode || '').toUpperCase()) return;
    await User.updateOne({ _id: user._id }, { $unset: { employeeInfo: 1 } }, { session });
};

const getAvailableEmployeeCode = async (user, session, tenantFilter = {}) => {
    const tenantId = tenantFilter.tenantId && typeof tenantFilter.tenantId !== 'object' ? tenantFilter.tenantId : (user.tenantId || null);
    const requested = normalizePersonCode(user.employeeInfo?.employeeId || '');
    if (requested) {
        try {
            return await assertPersonCodeAvailable({ code: requested, tenantId, excludeUserId: user._id, session });
        } catch (_err) {
            // Mã cũ đã bị chiếm -> tự cấp mã số tiếp theo bên dưới
        }
    }
    return generateNextPersonCode({ tenantId, session });
};

// ==================== DEPARTMENTS ====================

const getDepartments = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const departments = await Department.find(tenantFilter).sort({ name: 1 });
        res.json({ message: 'Lấy danh sách tổ/bộ phận thành công', data: departments });
    } catch (error) {
        const status = error.statusCode || (error.name === 'InvalidTenantContextError' ? 403 : 500);
        res.status(status).json({ message: 'Lỗi máy chủ', error: error.message });
    }
};

const createDepartment = async (req, res) => {
    try {
        const tenantContext = assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const body = safeBodyOf(req);
        const { code, name, description } = body;
        if (typeof code !== 'string' || !code.trim() || typeof name !== 'string' || !name.trim()) {
            return res.status(400).json({ message: 'Mã và tên tổ/bộ phận là bắt buộc và phải là chuỗi ký tự hợp lệ' });
        }
        const cleanCode = code.trim().toUpperCase();
        const cleanName = name.trim();
        const cleanDescription = typeof description === 'string' ? description.trim() : '';
        const dept = await runHrTransaction(async (session) => {
            const currentActor = await User.findOne({
                _id: req.user._id,
                role: 'admin',
                status: 'active',
                ...tenantFilter
            }).session(session);
            if (!currentActor) {
                throw httpError('Tài khoản thực hiện không còn quyền hoặc đã bị khóa/hạ quyền', 403);
            }
            const existing = await Department.findOne({ code: cleanCode, ...tenantFilter }).session(session);
            if (existing) {
                throw httpError('Mã tổ/bộ phận đã tồn tại', 400);
            }
            const created = (await Department.create([{
                code: cleanCode,
                categoryCode: normalizeDepartmentCode(typeof body.categoryCode === 'string' ? body.categoryCode : (cleanName || cleanCode)),
                name: cleanName,
                description: cleanDescription,
                tenantId: tenantContext.tenantId || null
            }], { session }))[0];
            return created;
        });
        res.status(201).json({ message: 'Tạo tổ/bộ phận thành công', data: dept });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ message: 'Mã tổ/bộ phận đã tồn tại trên hệ thống' });
        }
        const status = resolveHrErrorStatus(error);
        res.status(status).json({ message: status < 500 ? (error.message || 'Dữ liệu tổ/bộ phận không hợp lệ') : 'Lỗi máy chủ', error: error.message });
    }
};

const updateDepartment = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'ID tổ/bộ phận không hợp lệ' });
        const body = safeBodyOf(req);
        const allowedFields = ['name', 'description', 'status', 'categoryCode'];
        const updateData = {};
        for (const field of allowedFields) {
            if (Object.hasOwn(body, field)) updateData[field] = body[field];
        }
        if (Object.hasOwn(updateData, 'name')) {
            if (typeof updateData.name !== 'string' || !updateData.name.trim()) {
                return res.status(400).json({ message: 'Tên tổ/bộ phận không hợp lệ' });
            }
            updateData.name = updateData.name.trim();
        }
        if (Object.hasOwn(updateData, 'description') && updateData.description !== undefined) {
            if (updateData.description !== null && typeof updateData.description !== 'string') {
                return res.status(400).json({ message: 'Mô tả tổ/bộ phận không hợp lệ' });
            }
            updateData.description = updateData.description ? updateData.description.trim() : '';
        }
        if (Object.hasOwn(updateData, 'categoryCode')) {
            updateData.categoryCode = normalizeDepartmentCode(typeof updateData.categoryCode === 'string' ? updateData.categoryCode : updateData.name);
        }
        if (Object.hasOwn(body, 'code') && body.code !== undefined && body.code !== null && body.code !== '') {
            if (typeof body.code !== 'string' || !body.code.trim()) {
                return res.status(400).json({ message: 'Mã tổ/bộ phận phải là chuỗi ký tự hợp lệ' });
            }
            updateData.code = body.code.trim().toUpperCase();
        }
        const dept = await runHrTransaction(async (session) => {
            const currentActor = await User.findOne({
                _id: req.user._id,
                role: 'admin',
                status: 'active',
                ...tenantFilter
            }).session(session);
            if (!currentActor) {
                throw httpError('Tài khoản thực hiện không còn quyền hoặc đã bị khóa/hạ quyền', 403);
            }
            if (updateData.code) {
                const dup = await Department.findOne({ code: updateData.code, _id: { $ne: req.params.id }, ...tenantFilter }).session(session);
                if (dup) throw httpError('Mã tổ/bộ phận đã tồn tại', 400);
            }
            if (updateData.status === 'inactive') {
                const activeEmpCount = await Employee.countDocuments({
                    departmentId: req.params.id,
                    status: { $ne: 'resigned' },
                    ...tenantFilter
                }).session(session);
                if (activeEmpCount > 0) {
                    throw httpError(`Tổ/bộ phận này đang có ${activeEmpCount} nhân viên đang làm việc, không thể ngừng hoạt động trước khi chuyển nhân sự sang tổ khác.`, 409);
                }
            }
            const beforeDept = await Department.findOne({ _id: req.params.id, ...tenantFilter }).session(session);
            if (!beforeDept) throw httpError('Không tìm thấy tổ/bộ phận', 404);
            const updated = await Department.findOneAndUpdate({ _id: req.params.id, ...tenantFilter }, { $set: updateData }, { returnDocument: 'after', runValidators: true, session });
            if (updateData.name && updateData.name !== beforeDept.name) {
                await Promise.all([
                    Employee.updateMany(
                        { departmentId: updated._id, ...tenantFilter },
                        { $set: { departmentName: updated.name } },
                        { session }
                    ),
                    LeaveRequest.updateMany(
                        { departmentName: beforeDept.name, status: 'pending', ...tenantFilter },
                        { $set: { departmentName: updated.name } },
                        { session }
                    )
                ]);
            }
            return updated;
        });
        res.json({ message: 'Cập nhật tổ/bộ phận thành công', data: dept });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ message: 'Mã tổ/bộ phận đã tồn tại trên hệ thống' });
        }
        const status = resolveHrErrorStatus(error);
        res.status(status).json({ message: status < 500 ? (error.message || 'Dữ liệu tổ/bộ phận không hợp lệ') : 'Lỗi máy chủ', error: error.message });
    }
};

const getStaffAccounts = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
        const targetCampus = resolveEffectiveReadCampus(req);
        const isVpCaller = await isVicePrincipal(req);
        const [users, adminUsers] = await Promise.all([
            User.find({ role: { $in: STAFF_ACCOUNT_ROLES }, ...tenantFilter })
                .select('username role status profile employeeInfo campusScope tenantId')
                .sort({ 'profile.fullName': 1, username: 1 })
                .lean(),
            User.find({ role: 'admin', status: { $ne: 'inactive' }, ...tenantFilter })
                .select('username role status profile employeeInfo campusScope tenantId')
                .sort({ 'profile.fullName': 1, username: 1 })
                .lean()
        ]);
        const linkedProfiles = await Employee.find({ userId: { $in: users.map((user) => user._id) }, ...tenantFilter })
            .select('userId employeeCode fullName campus campusCode departmentId departmentName position payrollRole status tenantId')
            .lean();
        const profileByUserId = new Map(linkedProfiles.map((profile) => [String(profile.userId), profile]));
        const visibleUsers = targetCampus
            ? users.filter((user) => {
                  const empProfile = profileByUserId.get(String(user._id));
                  if (empProfile) {
                      return recordMatchesCampus(targetCampus, empProfile.campus, empProfile.campusCode);
                  }
                  return recordMatchesCampus(targetCampus, user.employeeInfo?.campus, user.employeeInfo?.campusCode);
              })
            : users;
        const visibleAdmins = (targetCampus
            ? adminUsers.filter(
                  (u) =>
                      u.campusScope !== 'campus' ||
                      recordMatchesCampus(targetCampus, u.employeeInfo?.campus, u.employeeInfo?.campusCode)
              )
            : adminUsers
        ).map((u) => ({
            _id: u._id,
            username: u.username,
            role: 'admin',
            status: u.status,
            fullName: u.profile?.fullName || u.username,
            campus: u.employeeInfo?.campus || 'Toàn trường',
            isBranchAdmin: u.campusScope === 'campus',
            timekeepingExempt: true
        }));
        res.json({
            message: 'Lấy danh sách tài khoản nhân sự thành công',
            operationalAdmins: visibleAdmins,
            data: visibleUsers.map((user) => {
                const safeUser = { ...user };
                const hideSalary = isVpCaller || req.user?.role === 'hr';
                if (hideSalary && safeUser.employeeInfo) {
                    const { baseSalary: _hiddenSalary, ...restEmpInfo } = safeUser.employeeInfo;
                    safeUser.employeeInfo = restEmpInfo;
                }
                if (isVpCaller && safeUser.profile?.idCard) {
                    safeUser.profile = {
                        ...safeUser.profile,
                        idCard: maskSensitiveHrCode(safeUser.profile.idCard)
                    };
                }
                return {
                    ...safeUser,
                    suggestedPosition: DEFAULT_POSITION_BY_ROLE[user.role],
                    suggestedPayrollRole: DEFAULT_PAYROLL_ROLE_BY_ACCOUNT_ROLE[user.role],
                    employeeProfile: profileByUserId.get(String(user._id)) || null
                };
            })
        });
    } catch (error) {
        const status = error.statusCode || (error.name === 'InvalidTenantContextError' ? 403 : 500);
        res.status(status).json({ message: 'Không thể lấy danh sách tài khoản nhân sự' });
    }
};

const normalizeMatchText = (value = '') =>
    String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/gi, 'd')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();

const normalizePhoneDigits = (value = '') => String(value || '').replace(/\D/g, '');

const syncStaffAccounts = async (req, res) => {
    try {
        const tenantContext = assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const result = await runHrTransaction(async (session) => {
            const currentActor = await User.findOne({
                _id: req.user._id,
                role: { $in: ['admin', 'hr'] },
                status: 'active',
                ...tenantFilter
            }).session(session);
            if (!currentActor) {
                throw httpError('Tài khoản thực hiện không còn quyền hoặc đã bị khóa/hạ quyền', 403);
            }
            await ensureReqTenantLoaded(req, tenantContext.tenantId, session);
            const campusCtx = getReqCampusContext(req);
            const rawAccounts = await User.find({ role: { $in: STAFF_ACCOUNT_ROLES }, status: 'active', ...tenantFilter })
                .select('username role profile employeeInfo campusScope status tenantId')
                .session(session);
            const empQueryFilter = campusCtx.isBranchLocked
                ? mergeFilterWithCampus({ status: { $ne: 'resigned' }, ...tenantFilter }, buildCampusMongoCondition(campusCtx.targetCampus))
                : { status: { $ne: 'resigned' }, ...tenantFilter };
            const allEmployees = await Employee.find(empQueryFilter).session(session);
            const accounts = campusCtx.isBranchLocked
                ? rawAccounts.filter((acc) =>
                      recordMatchesCampus(campusCtx.targetCampus, acc.employeeInfo?.campus, acc.employeeInfo?.campusCode)
                  )
                : rawAccounts;
            const linkedUserIds = new Set(
                allEmployees.filter((emp) => emp.userId).map((emp) => String(emp.userId))
            );
            const unlinkedPool = allEmployees.filter((emp) => !emp.userId);
            const created = [];

            for (const account of accounts) {
                if (linkedUserIds.has(String(account._id))) continue;

                // Ưu tiên khớp hồ sơ nhân sự chưa gắn tài khoản sẵn có (theo mã NV, username, SĐT + họ tên)
                // để tránh sinh bản ghi trùng 0đ làm lệch danh sách Nhân sự.
                const candidateCode = String(account.employeeInfo?.employeeId || account.username || '').trim().toUpperCase();
                const accPhone = normalizePhoneDigits(account.profile?.phone);
                const accName = normalizeMatchText(account.profile?.fullName);
                const matchedIndex = unlinkedPool.findIndex((emp) => {
                    const empCode = String(emp.employeeCode || '').trim().toUpperCase();
                    if (candidateCode && empCode && empCode === candidateCode) return true;
                    const empPhone = normalizePhoneDigits(emp.phone);
                    const empName = normalizeMatchText(emp.fullName);
                    if (accPhone.length >= 8 && empPhone === accPhone && (!accName || !empName || empName === accName)) {
                        return true;
                    }
                    return Boolean(accName && empName && empName === accName && ROLE_POSITIONS[account.role]?.has(emp.position));
                });

                if (matchedIndex >= 0) {
                    const existingEmp = unlinkedPool.splice(matchedIndex, 1)[0];
                    const validPosition = ROLE_POSITIONS[account.role]?.has(existingEmp.position)
                        ? existingEmp.position
                        : (account.employeeInfo?.position || DEFAULT_POSITION_BY_ROLE[account.role]);
                    existingEmp.userId = account._id;
                    existingEmp.position = validPosition;
                    existingEmp.payrollRole = DEFAULT_PAYROLL_ROLE_BY_ACCOUNT_ROLE[account.role];
                    if (!existingEmp.phone && account.profile?.phone) existingEmp.phone = String(account.profile.phone).trim();
                    if (!existingEmp.email && account.profile?.email) existingEmp.email = String(account.profile.email).trim().toLowerCase();
                    if (!(Number(existingEmp.salaryConfig?.baseSalary) > 0) && Number(account.employeeInfo?.baseSalary) > 0) {
                        existingEmp.salaryConfig = {
                            ...(existingEmp.salaryConfig?.toObject ? existingEmp.salaryConfig.toObject() : existingEmp.salaryConfig),
                            baseSalary: Number(account.employeeInfo.baseSalary)
                        };
                    }
                    await existingEmp.save({ session });
                    await syncLinkedUser(account, existingEmp, session, tenantFilter);
                    await syncEmployeeToKitchenStaffIfApplicable(existingEmp, account, { tenantFilter, session });
                    created.push({
                        _id: existingEmp._id,
                        employeeCode: existingEmp.employeeCode,
                        fullName: existingEmp.fullName,
                        role: account.role,
                        salaryConfigured: Number(existingEmp.salaryConfig?.baseSalary) > 0
                    });
                    continue;
                }

                const resolvedAccCampus =
                    findCampusInTenant(req.tenant, account.employeeInfo?.campusCode || account.employeeInfo?.campus) ||
                    campusCtx.targetCampus ||
                    { code: MAIN_CAMPUS_CODE, name: 'Cơ sở chính' };
                await assertCampusResourceQuota({
                    tenant: req.tenant,
                    tenantFilter,
                    campusCodeOrName: resolvedAccCampus.code,
                    resource: 'staff',
                    addCount: 1,
                    session
                });
                const employeeCode = await getAvailableEmployeeCode(account, session, tenantFilter);
                const employee = (await Employee.create([{
                    userId: account._id,
                    employeeCode,
                    fullName: String(account.profile?.fullName || account.username).trim(),
                    phone: String(account.profile?.phone || '').trim(),
                    email: String(account.profile?.email || '').trim().toLowerCase(),
                    campus: resolvedAccCampus.name,
                    campusCode: resolvedAccCampus.code,
                    position: account.employeeInfo?.position || DEFAULT_POSITION_BY_ROLE[account.role],
                    payrollRole: DEFAULT_PAYROLL_ROLE_BY_ACCOUNT_ROLE[account.role],
                    // A zero salary deliberately means “needs HR setup”; it is excluded from payroll.
                    salaryConfig: { baseSalary: Number(account.employeeInfo?.baseSalary) || 0, positionAllowance: 0, lunchAllowance: 0 },
                    status: 'active',
                    tenantId: tenantContext.tenantId || null
                }], { session }))[0];
                await syncLinkedUser(account, employee, session, tenantFilter);
                await syncEmployeeToKitchenStaffIfApplicable(employee, account, { tenantFilter, session });
                created.push({ _id: employee._id, employeeCode: employee.employeeCode, fullName: employee.fullName, role: account.role, salaryConfigured: employee.salaryConfig.baseSalary > 0 });
            }
            return { created, existing: accounts.length - created.length };
        });
        res.json({ message: result.created.length ? `Đã liên kết ${result.created.length} tài khoản nội bộ với hồ sơ nhân sự` : 'Tất cả tài khoản nội bộ đang hoạt động đã có hồ sơ nhân sự', data: result });
    } catch (error) {
        const status = error.statusCode || (error.name === 'InvalidTenantContextError' ? 403 : 500);
        res.status(status).json({ message: error.message || 'Không thể đồng bộ tài khoản nhân sự' });
    }
};

/**
 * Gộp các cặp hồ sơ nhân sự bị trùng (1 hồ sơ gốc có mức lương/hợp đồng nhưng chưa gắn userId
 * + 1 hồ sơ rỗng 0đ sinh ra khi đồng bộ tài khoản nội bộ trong cùng tenant).
 */
const mergeDuplicateEmployees = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const result = await runHrTransaction(async (session) => {
            const currentActor = await User.findOne({
                _id: req.user._id,
                role: { $in: ['admin', 'hr', 'principal'] },
                status: 'active',
                ...tenantFilter
            }).session(session);
            if (!currentActor) {
                throw httpError('Tài khoản thực hiện không còn quyền hoặc đã bị khóa', 403);
            }

            await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId, session);
            const mergeCampusCtx = getReqCampusContext(req);
            const mergeEmpFilter = mergeCampusCtx.isBranchLocked
                ? mergeFilterWithCampus({ status: { $ne: 'resigned' }, ...tenantFilter }, buildCampusMongoCondition(mergeCampusCtx.targetCampus))
                : { status: { $ne: 'resigned' }, ...tenantFilter };
            const employees = await Employee.find(mergeEmpFilter)
                .populate({ path: 'userId', match: tenantFilter, select: 'username role status profile employeeInfo tenantId' })
                .session(session);

            const unlinkedList = employees.filter((emp) => !emp.userId);
            const linkedList = employees.filter((emp) => emp.userId && String(emp.userId.tenantId || '') === String(emp.tenantId || ''));
            const usedUnlinkedIds = new Set();
            const mergedPairs = [];

            for (const linkedEmp of linkedList) {
                const linkedUser = linkedEmp.userId;
                const linkedUsernameCode = String(linkedUser?.username || '').trim().toUpperCase();
                const linkedPhone = normalizePhoneDigits(linkedEmp.phone || linkedUser?.profile?.phone);
                const linkedName = normalizeMatchText(linkedEmp.fullName || linkedUser?.profile?.fullName);

                const match = unlinkedList.find((cand) => {
                    if (usedUnlinkedIds.has(String(cand._id))) return false;
                    const candCode = String(cand.employeeCode || '').trim().toUpperCase();
                    const candPhone = normalizePhoneDigits(cand.phone);
                    const candName = normalizeMatchText(cand.fullName);
                    if (linkedUsernameCode && candCode && candCode === linkedUsernameCode) return true;
                    if (linkedPhone.length >= 8 && candPhone === linkedPhone && linkedName && candName === linkedName) return true;
                    return Boolean(linkedName && candName === linkedName && !(Number(linkedEmp.salaryConfig?.baseSalary) > 0) && Number(cand.salaryConfig?.baseSalary) > 0);
                });

                if (!match) continue;
                usedUnlinkedIds.add(String(match._id));

                // Chọn hồ sơ giàu dữ liệu hơn (có mã NV chuẩn / lương > 0 / hợp đồng) làm bản ghi gốc
                const matchScore = (Number(match.salaryConfig?.baseSalary) > 0 ? 4 : 0) + (match.contractType ? 2 : 0) + (/^NV/i.test(match.employeeCode) ? 2 : 0);
                const linkedScore = (Number(linkedEmp.salaryConfig?.baseSalary) > 0 ? 4 : 0) + (linkedEmp.contractType ? 2 : 0) + (/^NV/i.test(linkedEmp.employeeCode) ? 2 : 0);
                const primary = matchScore >= linkedScore ? match : linkedEmp;
                const duplicate = primary === match ? linkedEmp : match;

                // Chuyển tham chiếu nghiệp vụ từ bản ghi phụ sang bản ghi chính trong cùng tenant (an toàn với các bảng có ràng buộc unique)
                const MonthlyTimesheet = require('../models/zone2_hr/MonthlyTimesheet');
                const StaffShift = require('../models/zone2_hr/StaffShift');
                const StaffReplacement = require('../models/zone2_hr/StaffReplacement');
                const EmployeeCredential = require('../models/zone2_hr/EmployeeCredential');
                const StaffPersonalRequest = require('../models/zone2_hr/StaffPersonalRequest');
                const BiometricFaceProfile = require('../models/zone2_hr/BiometricFaceProfile');

                await Promise.all([
                    LeaveRequest.updateMany({ employeeId: duplicate._id, ...tenantFilter }, { $set: { employeeId: primary._id } }, { session }),
                    StaffReplacement.updateMany({ absentEmployeeId: duplicate._id, ...tenantFilter }, { $set: { absentEmployeeId: primary._id } }, { session }),
                    StaffReplacement.updateMany({ replacementEmployeeId: duplicate._id, ...tenantFilter }, { $set: { replacementEmployeeId: primary._id } }, { session }),
                    StaffPersonalRequest.updateMany({ employeeId: duplicate._id, ...tenantFilter }, { $set: { employeeId: primary._id } }, { session }),
                    StaffHandover.updateMany({ employeeId: duplicate._id, status: { $nin: ['draft', 'scheduled'] }, ...tenantFilter }, { $set: { employeeId: primary._id } }, { session })
                ]);

                // Kiểm tra và gộp StaffShift (tránh phát sinh 2 ca trực active trùng khung giờ khi gộp duplicate -> primary)
                const primaryActiveShifts = await StaffShift.find({
                    employeeId: primary._id,
                    status: 'active',
                    ...tenantFilter
                }).session(session).lean();
                const dupShifts = await StaffShift.find({
                    employeeId: duplicate._id,
                    ...tenantFilter
                }).session(session).lean();
                for (const ds of dupShifts) {
                    const overlapsPrimary =
                        ds.status === 'active' &&
                        primaryActiveShifts.some(
                            (ps) =>
                                ps.validFrom <= ds.validUntil &&
                                ds.validFrom <= ps.validUntil &&
                                ps.startTime < ds.endTime &&
                                ds.startTime < ps.endTime &&
                                (!Array.isArray(ps.weekdays) ||
                                    !Array.isArray(ds.weekdays) ||
                                    ps.weekdays.some((w) => ds.weekdays.includes(w)))
                        );
                    if (overlapsPrimary) {
                        await StaffShift.deleteOne({ _id: ds._id, ...tenantFilter }, { session });
                    } else {
                        await StaffShift.updateOne(
                            { _id: ds._id, ...tenantFilter },
                            { $set: { employeeId: primary._id } },
                            { session }
                        );
                    }
                }

                // Kiểm tra và gộp OvertimeRequest (unique theo { employeeId, workDate }, ưu tiên giữ bản ghi đã 'approved')
                const primaryOts = await OvertimeRequest.find({ employeeId: primary._id, ...tenantFilter })
                    .select('_id workDate status')
                    .session(session)
                    .lean();
                const primaryOtByDate = new Map(primaryOts.map((r) => [r.workDate, r]));
                const dupOts = await OvertimeRequest.find({ employeeId: duplicate._id, ...tenantFilter })
                    .select('_id workDate status')
                    .session(session)
                    .lean();
                for (const ot of dupOts) {
                    const existingPrimaryOt = primaryOtByDate.get(ot.workDate);
                    if (existingPrimaryOt) {
                        if (ot.status === 'approved' && existingPrimaryOt.status !== 'approved') {
                            await OvertimeRequest.deleteOne({ _id: existingPrimaryOt._id, ...tenantFilter }, { session });
                            await OvertimeRequest.updateOne(
                                { _id: ot._id, ...tenantFilter },
                                { $set: { employeeId: primary._id, userId: linkedUser._id } },
                                { session }
                            );
                        } else {
                            await OvertimeRequest.deleteOne({ _id: ot._id, ...tenantFilter }, { session });
                        }
                    } else {
                        await OvertimeRequest.updateOne(
                            { _id: ot._id, ...tenantFilter },
                            { $set: { employeeId: primary._id, userId: linkedUser._id } },
                            { session }
                        );
                    }
                }

                // Kiểm tra và gộp KitchenStaff (unique theo { tenantId, staffCode }) trước khi xóa hồ sơ trùng
                const dupCodeUpper = String(duplicate.employeeCode || '').trim().toUpperCase();
                const primaryCodeUpper = String(primary.employeeCode || '').trim().toUpperCase();
                const kitchenDocs = await KitchenStaff.find({
                    ...tenantFilter,
                    $or: [
                        ...(primaryCodeUpper ? [{ staffCode: primaryCodeUpper }] : []),
                        ...(dupCodeUpper ? [{ staffCode: dupCodeUpper }] : []),
                        ...(linkedUser?._id ? [{ userId: linkedUser._id }] : [])
                    ]
                }).session(session);
                if (kitchenDocs.length > 0) {
                    const keeperKitchen =
                        kitchenDocs.find((k) => k.staffCode === primaryCodeUpper) || kitchenDocs[0];
                    const extraKitchenIds = kitchenDocs
                        .filter((k) => String(k._id) !== String(keeperKitchen._id))
                        .map((k) => k._id);
                    if (extraKitchenIds.length > 0) {
                        await KitchenStaff.deleteMany({ _id: { $in: extraKitchenIds }, ...tenantFilter }, { session });
                    }
                    await KitchenStaff.updateOne(
                        { _id: keeperKitchen._id, ...tenantFilter },
                        {
                            $set: {
                                ...(primaryCodeUpper ? { staffCode: primaryCodeUpper } : {}),
                                ...(linkedUser?._id ? { userId: linkedUser._id } : {}),
                                fullName: primary.fullName || keeperKitchen.fullName
                            }
                        },
                        { session }
                    );
                }

                // Gộp OvertimeRate & MonthlyTimesheet (unique theo { employeeId, month, year })
                const primaryRates = new Set(
                    (await OvertimeRate.find({ employeeId: primary._id, ...tenantFilter }).select('month year').session(session).lean()).map((r) => `${r.year}-${r.month}`)
                );
                for (const r of await OvertimeRate.find({ employeeId: duplicate._id, ...tenantFilter }).select('_id month year').session(session).lean()) {
                    if (primaryRates.has(`${r.year}-${r.month}`)) await OvertimeRate.deleteOne({ _id: r._id }, { session });
                    else await OvertimeRate.updateOne({ _id: r._id }, { $set: { employeeId: primary._id } }, { session });
                }

                const primarySheets = new Set(
                    (await MonthlyTimesheet.find({ employeeId: primary._id, ...tenantFilter }).select('month year').session(session).lean()).map((s) => `${s.year}-${s.month}`)
                );
                for (const s of await MonthlyTimesheet.find({ employeeId: duplicate._id, ...tenantFilter }).select('_id month year').session(session).lean()) {
                    if (primarySheets.has(`${s.year}-${s.month}`)) await MonthlyTimesheet.deleteOne({ _id: s._id }, { session });
                    else await MonthlyTimesheet.updateOne({ _id: s._id }, { $set: { employeeId: primary._id } }, { session });
                }

                // Gộp EmployeeCredential (unique theo { employeeId, requirementId })
                const primaryCredReqs = new Set(
                    (await EmployeeCredential.find({ employeeId: primary._id, ...tenantFilter }).select('requirementId').session(session).lean()).map((c) => String(c.requirementId))
                );
                for (const c of await EmployeeCredential.find({ employeeId: duplicate._id, ...tenantFilter }).select('_id requirementId').session(session).lean()) {
                    if (primaryCredReqs.has(String(c.requirementId))) await EmployeeCredential.deleteOne({ _id: c._id }, { session });
                    else await EmployeeCredential.updateOne({ _id: c._id }, { $set: { employeeId: primary._id } }, { session });
                }

                // Dọn ánh xạ sinh trắc học trùng subjectId trước khi gộp
                const hasPrimaryFace = await BiometricFaceProfile.exists({ subjectType: 'EMPLOYEE', subjectId: primary._id, ...tenantFilter }).session(session);
                if (hasPrimaryFace) {
                    await BiometricFaceProfile.deleteMany({ subjectType: 'EMPLOYEE', subjectId: duplicate._id, ...tenantFilter }, { session });
                } else {
                    await BiometricFaceProfile.updateMany(
                        { subjectType: 'EMPLOYEE', subjectId: duplicate._id, ...tenantFilter },
                        { $set: { subjectId: primary._id, linkedUserId: linkedUser._id } },
                        { session }
                    );
                }
                await AttendanceDevicePersonMapping.deleteMany({ subjectType: 'EMPLOYEE', subjectId: duplicate._id, ...tenantFilter }, { session });

                const existingPrimaryPayrollPeriods = new Set(
                    (await Payroll.find({ employeeId: primary._id, ...tenantFilter }).select('month year').session(session).lean())
                        .map((p) => `${p.year}-${p.month}`)
                );
                const dupPayrolls = await Payroll.find({ employeeId: duplicate._id, ...tenantFilter }).select('_id month year status').session(session).lean();
                const hasLockedCollision = dupPayrolls.some(
                    (p) => existingPrimaryPayrollPeriods.has(`${p.year}-${p.month}`) && p.status !== 'draft'
                );
                if (hasLockedCollision) continue;
                for (const p of dupPayrolls) {
                    if (existingPrimaryPayrollPeriods.has(`${p.year}-${p.month}`)) {
                        await Payroll.deleteOne({ _id: p._id, status: 'draft', ...tenantFilter }, { session });
                    } else {
                        await Payroll.updateOne({ _id: p._id, ...tenantFilter }, { $set: { employeeId: primary._id } }, { session });
                    }
                }

                const validPos = ROLE_POSITIONS[linkedUser.role]?.has(primary.position)
                    ? primary.position
                    : (ROLE_POSITIONS[linkedUser.role]?.has(duplicate.position) ? duplicate.position : DEFAULT_POSITION_BY_ROLE[linkedUser.role]);
                const primarySalary = primary.salaryConfig?.toObject ? primary.salaryConfig.toObject() : (primary.salaryConfig || {});
                const duplicateSalary = duplicate.salaryConfig?.toObject ? duplicate.salaryConfig.toObject() : (duplicate.salaryConfig || {});
                const mergedSalary = Number(primarySalary.baseSalary) > 0 ? { ...primarySalary } : { ...duplicateSalary };
                if (mergedSalary.bankAccount) {
                    mergedSalary.bankAccount = {
                        ...mergedSalary.bankAccount,
                        bankName: normalizeBankCode(mergedSalary.bankAccount.bankName)
                    };
                }

                // Xóa bản ghi trùng trước để giải phóng khóa unique { tenantId, userId } trước khi gán sang primary
                await Employee.deleteOne({ _id: duplicate._id, ...tenantFilter }, { session });

                const mergedAttachments = [
                    ...(primary.mediaAttachments || []),
                    ...(duplicate.mediaAttachments || [])
                ].slice(0, 24);

                const updatedPrimary = await Employee.findOneAndUpdate(
                    { _id: primary._id, ...tenantFilter },
                    {
                        $set: {
                            userId: linkedUser._id,
                            position: validPos,
                            payrollRole: DEFAULT_PAYROLL_ROLE_BY_ACCOUNT_ROLE[linkedUser.role] || primary.payrollRole,
                            avatarUrl: primary.avatarUrl || duplicate.avatarUrl || linkedUser.profile?.avatar || '',
                            phone: primary.phone || duplicate.phone || linkedUser.profile?.phone || '',
                            email: primary.email || duplicate.email || linkedUser.profile?.email || '',
                            gender: primary.gender || duplicate.gender || linkedUser.profile?.gender || null,
                            birthDate: primary.birthDate || duplicate.birthDate || linkedUser.profile?.birthDate || null,
                            address: primary.address || duplicate.address || linkedUser.profile?.address || '',
                            hometown: primary.hometown || duplicate.hometown || linkedUser.profile?.hometown || '',
                            ethnicity: primary.ethnicity || duplicate.ethnicity || linkedUser.profile?.ethnicity || 'Kinh',
                            idCard: primary.idCard || duplicate.idCard || linkedUser.profile?.idCard || '',
                            idCardIssueDate: primary.idCardIssueDate || duplicate.idCardIssueDate || linkedUser.profile?.idCardIssueDate || null,
                            idCardIssuePlace: primary.idCardIssuePlace || duplicate.idCardIssuePlace || linkedUser.profile?.idCardIssuePlace || '',
                            socialInsuranceNumber: primary.socialInsuranceNumber || duplicate.socialInsuranceNumber || '',
                            taxCode: primary.taxCode || duplicate.taxCode || '',
                            contractType: primary.contractType || duplicate.contractType || null,
                            contractNumber: primary.contractNumber || duplicate.contractNumber || '',
                            contractSignedDate: primary.contractSignedDate || duplicate.contractSignedDate || null,
                            contractStartDate: primary.contractStartDate || duplicate.contractStartDate || null,
                            startDate: primary.startDate || duplicate.startDate || null,
                            endDate: primary.endDate || duplicate.endDate || null,
                            notes: primary.notes || duplicate.notes || '',
                            mediaAttachments: mergedAttachments,
                            salaryConfig: mergedSalary
                        }
                    },
                    { returnDocument: 'after', runValidators: true, session }
                );

                await syncLinkedUser(linkedUser, updatedPrimary, session, tenantFilter);
                await AuditLog.create([{
                    tenantId: updatedPrimary.tenantId || null,
                    actorId: currentActor._id,
                    actorUsername: currentActor.username,
                    action: 'EMPLOYEE_UPDATED',
                    targetType: 'Employee',
                    targetId: updatedPrimary._id,
                    reason: `Gộp hồ sơ trùng (${duplicate.employeeCode} -> ${updatedPrimary.employeeCode})`,
                    before: { duplicateEmployeeCode: duplicate.employeeCode },
                    after: { employeeCode: updatedPrimary.employeeCode, userId: String(linkedUser._id) }
                }], { session });

                mergedPairs.push({
                    keptId: updatedPrimary._id,
                    employeeCode: updatedPrimary.employeeCode,
                    removedCode: duplicate.employeeCode,
                    fullName: updatedPrimary.fullName,
                    username: linkedUser.username
                });
            }

            return { mergedCount: mergedPairs.length, mergedPairs };
        });

        res.json({
            message: result.mergedCount
                ? `Đã gộp sạch ${result.mergedCount} cặp hồ sơ nhân sự trùng lặp và giữ nguyên mức lương, hợp đồng & tài khoản.`
                : 'Không phát hiện cặp hồ sơ nhân sự nào bị trùng lặp.',
            data: result
        });
    } catch (error) {
        const status = error.statusCode || (error.name === 'InvalidTenantContextError' ? 403 : 500);
        res.status(status).json({ message: error.message || 'Không thể gộp hồ sơ nhân sự trùng lặp' });
    }
};

// ==================== EMPLOYEES ====================

const employeeView = (employee, role, { isVicePrincipalCaller = false } = {}) => {
    const item = employee.toObject ? employee.toObject() : { ...employee };
    const uProf = item.userId?.profile || null;
    if (uProf) {
        item.avatarUrl = item.avatarUrl || uProf.avatar || '';
        item.phone = item.phone || uProf.phone || '';
        item.email = item.email || uProf.email || '';
        item.gender = item.gender || uProf.gender || null;
        item.birthDate = item.birthDate || uProf.birthDate || null;
        item.address = item.address || uProf.address || '';
        item.hometown = item.hometown || uProf.hometown || '';
        item.ethnicity = item.ethnicity || uProf.ethnicity || 'Kinh';
        item.idCard = item.idCard || uProf.idCard || '';
        item.idCardIssueDate = item.idCardIssueDate || uProf.idCardIssueDate || null;
        item.idCardIssuePlace = item.idCardIssuePlace || uProf.idCardIssuePlace || '';
        if (uProf.familyInfo && (!item.familyInfo || (!item.familyInfo.emergencyContactName && !item.familyInfo.spouseName))) {
            item.familyInfo = { ...(uProf.familyInfo || {}), ...(item.familyInfo || {}) };
        }
    }
    const linkedRole = DEFAULT_PAYROLL_ROLE_BY_ACCOUNT_ROLE[item.userId?.role];
    if (linkedRole) item.payrollRole = linkedRole;

    // Phó Hiệu trưởng và HR không xem định mức tiền lương / tài khoản ngân hàng của nhân sự (Bảng tính lương thuộc Kế toán)
    if (isVicePrincipalCaller || role === 'hr') {
        delete item.salaryConfig;
        if (item.userId && typeof item.userId === 'object' && item.userId.employeeInfo) {
            const safeLinkedUser = { ...item.userId };
            const { baseSalary: _hiddenSalary, ...restEmpInfo } = safeLinkedUser.employeeInfo;
            safeLinkedUser.employeeInfo = restEmpInfo;
            item.userId = safeLinkedUser;
        }
    }
    if (isVicePrincipalCaller) {
        if (item.idCard) item.idCard = maskSensitiveHrCode(item.idCard);
        if (item.socialInsuranceNumber) item.socialInsuranceNumber = maskSensitiveHrCode(item.socialInsuranceNumber);
        if (item.taxCode) item.taxCode = maskSensitiveHrCode(item.taxCode);
        if (item.userId && typeof item.userId === 'object' && item.userId.profile?.idCard) {
            const safeLinkedUser = { ...item.userId };
            safeLinkedUser.profile = {
                ...safeLinkedUser.profile,
                idCard: maskSensitiveHrCode(safeLinkedUser.profile.idCard)
            };
            item.userId = safeLinkedUser;
        }
    }

    if (role !== 'accountant') return item;
    const result = Object.fromEntries(['_id', 'employeeCode', 'fullName', 'avatarUrl', 'status', 'campus', 'campusCode', 'position', 'payrollRole', 'startDate', 'contractType', 'contractStartDate', 'endDate', 'salaryConfig', 'departmentId'].map((key) => [key, item[key]]));
    result.userId = item.userId ? Object.fromEntries(['_id', 'username', 'role', 'status'].map((key) => [key, item.userId[key]])) : null;
    return result;
};
const getEmployees = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
        const { status, position, payrollRole, departmentId, departmentCode, search, campus, campusCode } = req.query;
        if (
            (status !== undefined && typeof status !== 'string') ||
            (position !== undefined && typeof position !== 'string') ||
            (payrollRole !== undefined && typeof payrollRole !== 'string') ||
            (departmentCode !== undefined && typeof departmentCode !== 'string') ||
            (search !== undefined && typeof search !== 'string') ||
            (campus !== undefined && typeof campus !== 'string') ||
            (campusCode !== undefined && typeof campusCode !== 'string')
        ) {
            return res.status(400).json({ message: 'Tham số lọc nhân sự không hợp lệ' });
        }
        let filter = { ...tenantFilter };
        if (status) filter.status = status;
        if (position) filter.position = position;
        if (payrollRole) filter.payrollRole = payrollRole;

        let targetDepartmentCode = '';
        if (departmentCode && departmentCode.trim() && departmentCode.trim() !== 'all') {
            const rawDept = departmentCode.trim();
            targetDepartmentCode = Object.hasOwn(DEPARTMENT_LABELS, rawDept)
                ? rawDept
                : normalizeDepartmentCode(rawDept);
            if (!targetDepartmentCode) {
                return res.json({ message: 'Lấy danh sách nhân viên thành công', data: [] });
            }
            filter.$and = [
                ...(filter.$and || []),
                {
                    $or: [
                        { departmentCode: targetDepartmentCode },
                        { departmentCode: { $in: ['', null] } },
                        { departmentCode: { $exists: false } }
                    ]
                }
            ];
        }

        if (departmentId) {
            if (typeof departmentId !== 'string' || !isValidObjectId(departmentId)) return res.status(400).json({ message: 'ID tổ/bộ phận không hợp lệ' });
            filter.departmentId = departmentId;
        }
        if (search && search.trim()) {
            const escapedSearch = buildVietnameseSearchRegex(String(search).trim().slice(0, 120));
            if (escapedSearch) {
                filter.$and = [
                    ...(filter.$and || []),
                    {
                        $or: [
                            { fullName: { $regex: escapedSearch, $options: 'i' } },
                            { employeeCode: { $regex: escapedSearch, $options: 'i' } },
                            { phone: { $regex: escapedSearch, $options: 'i' } }
                        ]
                    }
                ];
            }
        }

        // Cách ly Đa Phân hiệu: tự động khóa phân hiệu con hoặc lọc theo ?campus=... / ?campusCode=...
        const targetCampus = resolveEffectiveReadCampus(req, campusCode || campus);
        if (targetCampus) {
            filter = mergeFilterWithCampus(filter, buildCampusMongoCondition(targetCampus));
        }
        const isVpCaller = await isVicePrincipal(req);
        const employees = await Employee.find(filter)
            .select('-mediaAttachments')
            .populate({ path: 'departmentId', match: tenantFilter, select: 'name code tenantId' })
            .populate({ path: 'userId', match: tenantFilter, select: 'username role status profile employeeInfo tenantId' })
            .sort({ fullName: 1 })
            .lean();
        const mapped = employees
            .filter((employee) => !isOperationalAdminRole(employee.userId?.role))
            .map((employee) => {
            const item = { ...employee };
            if (!item.departmentId || String(item.departmentId.tenantId || '') !== String(employee.tenantId || '')) {
                item.departmentId = null;
            }
            if (!item.userId || String(item.userId.tenantId || '') !== String(employee.tenantId || '')) {
                item.userId = null;
            }
            const linkedRole = DEFAULT_PAYROLL_ROLE_BY_ACCOUNT_ROLE[item.userId?.role];
            if (linkedRole) item.payrollRole = linkedRole;
            return employeeView(item, req.user.role, { isVicePrincipalCaller: isVpCaller });
        });
        const data = targetDepartmentCode
            ? mapped.filter(
                (item) =>
                    normalizeDepartmentCode(
                        item.departmentCode || item.departmentName || item.departmentId?.name,
                        item.position
                    ) === targetDepartmentCode
            )
            : mapped;
        res.json({ message: 'Lấy danh sách nhân viên thành công', data });
    } catch (error) {
        const status = error.statusCode || (error.name === 'InvalidTenantContextError' ? 403 : 500);
        res.status(status).json({ message: status < 500 ? error.message : 'Lỗi máy chủ khi tải danh sách nhân sự' });
    }
};

const getEmployeeById = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'ID nhân viên không hợp lệ' });
        const employee = await Employee.findOne({ _id: req.params.id, ...tenantFilter })
            .populate({ path: 'departmentId', match: tenantFilter, select: 'name code tenantId' })
            .populate({ path: 'userId', match: tenantFilter, select: 'username role status profile employeeInfo tenantId' })
            .lean();
        if (!employee) return res.status(404).json({ message: 'Không tìm thấy nhân viên' });
        if (getReqCampusContext(req).isBranchLocked) {
            assertCampusWriteAccess(req, employee.campusCode || employee.campus);
        }
        const item = { ...employee };
        if (!item.departmentId || String(item.departmentId.tenantId || '') !== String(employee.tenantId || '')) {
            item.departmentId = null;
        }
        if (!item.userId || String(item.userId.tenantId || '') !== String(employee.tenantId || '')) {
            item.userId = null;
        }
        const isVpCaller = await isVicePrincipal(req);
        res.json({ message: 'Lấy thông tin nhân viên thành công', data: employeeView(item, req.user.role, { isVicePrincipalCaller: isVpCaller }) });
    } catch (error) {
        const status = error.statusCode || (error.name === 'InvalidTenantContextError' ? 403 : 500);
        res.status(status).json({ message: status < 500 ? error.message : 'Lỗi máy chủ khi tải hồ sơ nhân sự' });
    }
};

/**
 * Ghi nhận nhật ký bảo mật khi Quản trị / Hiệu trưởng / HR bấm mở xem dữ liệu nhạy cảm
 * (`POST /hr/sensitive-access-log`) vào cả `HrAccessLog` và `AuditLog` (`REVEAL_SENSITIVE_HR_DATA`).
 */
const logSensitiveHrAccess = async (req, res) => {
    try {
        const tenantContext = assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        if (!req.user || !['admin', 'principal', 'hr'].includes(req.user.role)) {
            return res.status(403).json({ message: 'Bạn không có quyền truy cập thông tin nhân sự nhạy cảm.' });
        }
        if (await isVicePrincipal(req)) {
            return res.status(403).json({
                success: false,
                message: 'Phó Hiệu trưởng phụ trách chuyên môn & bán trú, không có quyền mở khóa thông tin lương, CCCD hoặc tài khoản ngân hàng của nhân sự.'
            });
        }

        const body = safeBodyOf(req);
        const rawScope = typeof body.scope === 'string' ? body.scope.trim() : 'table';
        const cleanScope = ['table', 'row', 'detail_modal', 'detail_salary'].includes(rawScope)
            ? rawScope
            : 'table';
        const rawEmployeeId = typeof body.employeeId === 'string' ? body.employeeId.trim() : '';

        let targetEmployee = null;
        if (rawEmployeeId) {
            if (!isValidObjectId(rawEmployeeId)) {
                return res.status(400).json({ message: 'ID nhân viên không hợp lệ.' });
            }
            await ensureReqTenantLoaded(req, tenantContext.tenantId);
            targetEmployee = await Employee.findOne({ _id: rawEmployeeId, ...tenantFilter })
                .select('_id employeeCode fullName position departmentName campus campusCode')
                .lean();
            if (!targetEmployee) {
                return res.status(404).json({ message: 'Không tìm thấy hồ sơ nhân sự trong phạm vi trường.' });
            }
            if (getReqCampusContext(req).isBranchLocked) {
                assertCampusWriteAccess(req, targetEmployee.campusCode || targetEmployee.campus);
            }
        }

        let description = 'Bật hiển thị thông tin nhạy cảm (CCCD, SĐT, Email, Lương cơ bản) trên bảng Hồ sơ nhân sự';
        if (targetEmployee) {
            const empLabel = `${targetEmployee.fullName} (${targetEmployee.employeeCode || 'Chưa cấp mã'})`;
            if (cleanScope === 'detail_salary') {
                description = `Mở xem số lương & tài khoản ngân hàng của nhân sự ${empLabel}`;
            } else if (cleanScope === 'detail_modal') {
                description = `Mở xem thông tin nhạy cảm (CCCD, SĐT, Lương, STK) trong hồ sơ ${empLabel}`;
            } else {
                description = `Mở xem nhanh thông tin nhạy cảm trên dòng nhân sự ${empLabel}`;
            }
        }

        const isSupportSession = Boolean(req.isVendorSupport && req.vendorUsername);
        const cleanVendor = isSupportSession ? String(req.vendorUsername).replace(/^@+/, '').trim() : '';
        const actorUsername = isSupportSession ? `SuperAdmin @${cleanVendor}` : (req.user.username || 'staff');
        const actorName = isSupportSession
            ? `SuperAdmin @${cleanVendor} (Phiên hỗ trợ)`
            : (req.user.profile?.fullName || req.user.username || 'Nhân sự');
        const actorRole = isSupportSession ? 'superadmin_support' : req.user.role;
        const tenantId = tenantContext.tenantId || null;
        const now = new Date();

        const auditDoc = new AuditLog({
            ...(tenantId ? { tenantId } : {}),
            actorId: req.user._id,
            actorUsername,
            actorName,
            actorRole,
            action: 'REVEAL_SENSITIVE_HR_DATA',
            targetType: 'Employee',
            targetId: targetEmployee ? targetEmployee._id : req.user._id,
            before: sanitizeAuditValue({ masked: true }),
            after: sanitizeAuditValue({
                masked: false,
                viewScope: cleanScope,
                ...(targetEmployee
                    ? {
                        employeeCode: targetEmployee.employeeCode,
                        fullName: targetEmployee.fullName
                    }
                    : { target: 'Bảng danh sách nhân sự' })
            }),
            reason: safeReason(description).slice(0, 500),
            occurredAt: now
        });

        const [accessLog] = await Promise.all([
            HrAccessLog.create({
                ...(tenantId ? { tenantId } : {}),
                actorId: req.user._id,
                actorUsername,
                actorName,
                actorRole,
                category: 'profile',
                operation: 'read',
                result: 'allowed',
                method: 'POST',
                route: `${req.baseUrl || '/api/hr'}/sensitive-access-log`,
                scope: 'management',
                targetType: 'Employee',
                targetLabel: description.slice(0, 200),
                recordIds: targetEmployee ? [targetEmployee._id] : [],
                filters: {
                    action: 'REVEAL_SENSITIVE_HR_DATA',
                    viewScope: cleanScope
                },
                statusCode: 201,
                occurredAt: now
            }),
            auditDoc.save()
        ]);

        return res.status(201).json({
            success: true,
            message: 'Đã ghi nhận nhật ký xem thông tin nhạy cảm.',
            data: { logged: true, accessLogId: accessLog._id }
        });
    } catch (error) {
        const status = error.statusCode || (error.name === 'InvalidTenantContextError' ? 403 : 500);
        return res.status(status).json({
            success: false,
            message: status < 500 ? error.message : 'Không thể ghi nhận nhật ký truy cập dữ liệu nhạy cảm.'
        });
    }
};

const getEmployeeHistory = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'ID nhân viên không hợp lệ' });
        const employee = await Employee.findOne({ _id: req.params.id, ...tenantFilter }).select('createdAt campus campusCode');
        if (!employee) return res.status(404).json({ message: 'Không tìm thấy nhân viên' });
        if (getReqCampusContext(req).isBranchLocked) {
            assertCampusWriteAccess(req, employee.campusCode || employee.campus);
        }
        const history = await AuditLog.find({
            targetType: 'Employee', targetId: employee._id,
            ...tenantFilter,
            action: { $in: ['EMPLOYEE_CREATED', 'EMPLOYEE_UPDATED', 'EMPLOYEE_RESIGNED'] }
        })
            .select('action actorUsername before after reason occurredAt').sort({ occurredAt: -1 }).limit(100).lean();
        const hideSalaryHistory = req.user?.role === 'hr' || (await isVicePrincipal(req));
        const stripSalaryFields = (obj) => {
            if (!obj || typeof obj !== 'object') return obj;
            const copy = { ...obj };
            delete copy.baseSalary;
            delete copy.positionAllowance;
            delete copy.lunchAllowance;
            delete copy.salaryConfig;
            delete copy.lowMonthlySalaryConfirmed;
            return copy;
        };
        const safeHistory = hideSalaryHistory
            ? history.map((entry) => ({
                ...entry,
                before: stripSalaryFields(entry.before),
                after: stripSalaryFields(entry.after)
            }))
            : history;
        res.json({ data: safeHistory, createdAt: employee.createdAt });
    } catch (error) {
        const status = error.statusCode || (error.name === 'InvalidTenantContextError' ? 403 : 500);
        res.status(status).json({ message: 'Không thể tải lịch sử hồ sơ' });
    }
};

const createEmployee = async (req, res) => {
    try {
        const tenantContext = assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const body = safeBodyOf(req);
        if (Object.hasOwn(body, 'salaryConfig') && !isPlainObject(body.salaryConfig)) {
            return res.status(422).json({ message: 'Cấu hình lương (salaryConfig) phải là đối tượng hợp lệ' });
        }
        const data = pickEmployeeFields(body);
        if (req.user?.role === 'hr') {
            delete data.salaryConfig;
        }
        normalizeProfileDates(data);
        await ensureReqTenantLoaded(req, tenantContext.tenantId);

        // Chuẩn hóa campus & campusCode và kiểm tra quyền ghi phân hiệu ngay từ đầu
        const requestedCampusInput = Object.hasOwn(body, 'campusCode') && String(body.campusCode || '').trim()
            ? body.campusCode
            : body.campus;
        const validCampus = assertCampusWriteAccess(req, requestedCampusInput);
        data.campus = validCampus.name;
        data.campusCode = validCampus.code;

        const requestedUserId = Object.hasOwn(body, 'userId') ? body.userId : null;
        const employee = await runHrTransaction(async (session) => {
            const currentActor = await User.findOne({
                _id: req.user._id,
                role: { $in: ['admin', 'hr'] },
                status: 'active',
                ...tenantFilter
            }).session(session);
            if (!currentActor) {
                throw httpError('Tài khoản thực hiện không còn quyền hoặc đã bị khóa/hạ quyền', 403);
            }
            if ((data.status || 'active') !== 'resigned') {
                await assertCampusResourceQuota({
                    tenant: req.tenant,
                    tenantFilter,
                    campusCodeOrName: validCampus.code,
                    resource: 'staff',
                    addCount: 1,
                    session
                });
            }
            let linkedUser = await resolveStaffAccount(requestedUserId, null, session, tenantFilter);
            if (
                linkedUser &&
                getReqCampusContext(req).isBranchLocked &&
                (linkedUser.employeeInfo?.campusCode || linkedUser.employeeInfo?.campus) &&
                !recordMatchesCampus(validCampus.campus, linkedUser.employeeInfo?.campus, linkedUser.employeeInfo?.campusCode)
            ) {
                throw httpError('Không thể liên kết tài khoản nhân sự thuộc phân hiệu khác', 403);
            }

            // Kiểm tra chống trùng toàn hệ thống cho Tên đăng nhập, Email & Số điện thoại nhân sự (kể cả khi chỉ lưu hồ sơ HR chưa cấp TK)
            const {
                assertNewEmployeeGlobalIdentityUnique
            } = require('../services/hrAccountCredentialService');
            await assertNewEmployeeGlobalIdentityUnique({
                accountUsername: !linkedUser && body.createAccount === true ? String(body.accountUsername || '').trim() : '',
                email: String(data.email || linkedUser?.profile?.email || '').trim().toLowerCase(),
                phone: String(data.phone || linkedUser?.profile?.phone || '').trim(),
                tenantFilter,
                linkedUser,
                session
            });

            // Hỗ trợ luồng 1 bước: Tạo đồng thời Tài khoản đăng nhập & Hồ sơ Nhân sự ngay trong cùng 1 form
            if (!linkedUser && body.createAccount === true) {
                const {
                    validatePasswordPolicy,
                    generateSecureTemporaryPassword
                } = require('../utils/passwordPolicy');
                const cleanUsername = typeof body.accountUsername === 'string' ? body.accountUsername.trim() : '';
                const cleanPassword =
                    typeof body.accountPassword === 'string' && body.accountPassword.trim()
                        ? body.accountPassword.trim()
                        : generateSecureTemporaryPassword(12);
                const requestedAccountRole = typeof body.accountRole === 'string' && body.accountRole.trim()
                    ? body.accountRole.trim()
                    : String(data.payrollRole || 'teacher').trim();
                const allowedAccountRoles = ['principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'];

                if (!cleanUsername || cleanUsername.length < 3 || cleanUsername.length > 50 || /\s/.test(cleanUsername)) {
                    throw httpError('Tên đăng nhập phải từ 3–50 ký tự và không chứa khoảng trắng', 422);
                }
                const hrPwdCheck = validatePasswordPolicy(cleanPassword, {
                    username: cleanUsername,
                    email: data.email || ''
                });
                if (!hrPwdCheck.isValid) {
                    throw httpError(hrPwdCheck.message, 422);
                }
                if (!allowedAccountRoles.includes(requestedAccountRole)) {
                    throw httpError('Vai trò tài khoản đăng nhập không hợp lệ', 422);
                }
                if (currentActor.role === 'hr' && requestedAccountRole === 'principal' && data.position !== 'vice_principal') {
                    throw httpError('Nhân sự (HR) không có quyền tạo tài khoản Hiệu trưởng', 403);
                }
                if (currentActor.role === 'hr' && data.position === 'principal') {
                    throw httpError('Chỉ Quản trị trường mới có quyền bổ nhiệm chức vụ Hiệu trưởng', 403);
                }

                const cleanAccEmail = normalizeAccountEmail(data.email);
                const accConflict = await checkAccountIdentityConflict({
                    tenantFilter,
                    username: cleanUsername,
                    email: cleanAccEmail,
                    session
                });
                if (accConflict.hasConflict) {
                    throw httpError(accConflict.message, 409);
                }

                const passwordHash = await hashPassword(cleanPassword);
                const targetTenantId = tenantContext.tenantId || null;
                [linkedUser] = await User.create(
                    [
                        {
                            tenantId: targetTenantId,
                            username: cleanUsername,
                            passwordHash,
                            role: requestedAccountRole,
                            permissions: [],
                            campusScope: validCampus.code === MAIN_CAMPUS_CODE ? '' : 'campus',
                            employeeInfo: {
                                campus: validCampus.name,
                                campusCode: validCampus.code
                            },
                            profile: {
                                fullName: String(data.fullName || cleanUsername).trim(),
                                phone: String(data.phone || '').trim(),
                                email: cleanAccEmail
                            },
                            handoverSlip: {
                                issuedAt: new Date(),
                                issuedBy: currentActor._id,
                                issuedByName: currentActor.profile?.fullName || currentActor.username || 'Nhân sự',
                                issueType: 'new_account',
                                encryptedPassword: encryptHandoverPassword(targetTenantId, cleanPassword),
                                deliveredAt: null,
                                deliveredByName: '',
                                passwordChangedByUser: false
                            },
                            status: 'active',
                            authVersion: 0
                        }
                    ],
                    { session }
                );

                await AuditLog.create(
                    [
                        {
                            ...(tenantContext.tenantId ? { tenantId: tenantContext.tenantId } : {}),
                            actorId: currentActor._id,
                            actorUsername: currentActor.username,
                            action: 'INTERNAL_ACCOUNT_CREATED',
                            targetType: 'User',
                            targetId: linkedUser._id,
                            after: {
                                username: linkedUser.username,
                                role: linkedUser.role,
                                campusScope: linkedUser.campusScope,
                                campusCode: validCampus.code,
                                status: 'active'
                            }
                        }
                    ],
                    { session }
                );
            }

            const rawCode = String(data.employeeCode || linkedUser?.employeeInfo?.employeeId || '').trim();
            data.employeeCode = rawCode
                ? await assertPersonCodeAvailable({ code: rawCode, tenantId: tenantContext.tenantId || null, excludeUserId: linkedUser?._id || null, session })
                : await generateNextPersonCode({ tenantId: tenantContext.tenantId || null, session });
            data.fullName = String(data.fullName || linkedUser?.profile?.fullName || '').trim();
            data.phone = String(data.phone || linkedUser?.profile?.phone || '').trim();
            data.email = String(data.email || linkedUser?.profile?.email || '').trim().toLowerCase();
            data.position = data.position || linkedUser?.employeeInfo?.position || DEFAULT_POSITION_BY_ROLE[linkedUser?.role] || 'teacher';
            data.payrollRole = data.payrollRole || DEFAULT_PAYROLL_ROLE_BY_ACCOUNT_ROLE[linkedUser?.role] || payrollRoleFromPosition(data.position);
            data.salaryConfig = data.salaryConfig || { baseSalary: 0, positionAllowance: 0, lunchAllowance: 0 };
            validateEmployeeData(data, linkedUser);
            const department = await resolveDepartment(data.departmentId, session, tenantFilter);
            const resolvedDeptCode = normalizeDepartmentCode(
                data.departmentCode || department.departmentName || data.departmentName,
                data.position
            );
            const created = (await Employee.create([{
                ...data,
                ...department,
                departmentCode: resolvedDeptCode,
                departmentName: department.departmentName || getDepartmentLabel(resolvedDeptCode, data.position),
                userId: linkedUser?._id,
                tenantId: tenantContext.tenantId || null
            }], { session }))[0];
            await syncLinkedUser(linkedUser, created, session, tenantFilter);
            await syncEmployeeToKitchenStaffIfApplicable(created, linkedUser, { tenantFilter, session });
            await AuditLog.create([{
                ...(tenantContext.tenantId ? { tenantId: tenantContext.tenantId } : {}), actorId: currentActor._id, actorUsername: currentActor.username,
                action: 'EMPLOYEE_CREATED', targetType: 'Employee', targetId: created._id,
                after: profileSnapshot(created)
            }], { session });
            return created;
        });
        const createdRaw = employee?.toObject ? employee.toObject() : { ...employee };
        res.status(201).json({
            message: 'Tạo nhân viên thành công',
            data: employeeView(createdRaw, req.user.role, { isVicePrincipalCaller: await isVicePrincipal(req) })
        });
    } catch (error) {
        const status = resolveHrErrorStatus(error);
        const message = error.code === 11000
            ? 'Mã nhân viên đã tồn tại'
            : error.name === 'CastError'
                ? 'Định dạng dữ liệu hoặc mã định danh không hợp lệ'
                : status < 500
                    ? (error.message || 'Dữ liệu hồ sơ nhân viên không hợp lệ')
                    : 'Không thể tạo hồ sơ nhân viên';
        res.status(status).json({ message });
    }
};

const updateEmployee = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'ID nhân viên không hợp lệ' });
        const body = safeBodyOf(req);
        if (Object.hasOwn(body, 'salaryConfig') && !isPlainObject(body.salaryConfig)) {
            return res.status(422).json({ message: 'Cấu hình lương (salaryConfig) phải là đối tượng hợp lệ' });
        }
        const fields = pickEmployeeFields(body);
        if (req.user?.role === 'hr') {
            // Bảo toàn định mức lương đã do Kế toán thiết lập khi HR cập nhật hồ sơ nhân sự
            delete fields.salaryConfig;
        }
        normalizeProfileDates(fields);
        const userIdWasProvided = Object.hasOwn(body, 'userId');
        // Mặc định tự động gỡ phân công lớp khi nhân sự rời vị trí đứng lớp, trừ khi caller tường minh truyền releaseClassroomAssignments = false
        const shouldReleaseClassrooms = body.releaseClassroomAssignments !== false;
        let promotionNotification = null;
        let teacherContinuityDispatch = null;
        let credentialHandover = null;
        const employee = await runHrTransaction(async (session) => {
            const currentActor = await User.findOne({
                _id: req.user._id,
                role: { $in: ['admin', 'hr'] },
                status: 'active',
                ...tenantFilter
            }).session(session);
            if (!currentActor) {
                throw httpError('Tài khoản thực hiện không còn quyền hoặc đã bị khóa/hạ quyền', 403);
            }
            const current = await Employee.findOne({ _id: req.params.id, ...tenantFilter }).session(session);
            if (!current) throw httpError('Không tìm thấy nhân viên', 404);
            await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId || current.tenantId, session);
            const campusCtx = getReqCampusContext(req);

            // Kiểm tra quyền điều chuyển liên phân hiệu TRƯỚC khi kiểm tra khóa phân hiệu thông thường
            const hasCampusChangeInput = Object.hasOwn(body, 'campus') || Object.hasOwn(body, 'campusCode');
            let campusChanged = false;
            let transferredToMain = false;
            if (hasCampusChangeInput) {
                const rawRequestedCampus = Object.hasOwn(body, 'campusCode') && String(body.campusCode || '').trim()
                    ? body.campusCode
                    : fields.campus;
                const currentMatched = findCampusInTenant(req.tenant, current.campusCode || current.campus) || {
                    code: current.campusCode || MAIN_CAMPUS_CODE,
                    name: current.campus || 'Cơ sở chính'
                };
                const targetMatched = findCampusInTenant(req.tenant, rawRequestedCampus);
                const isDifferentCampus = targetMatched
                    ? String(targetMatched.code).toUpperCase() !== String(currentMatched.code).toUpperCase()
                    : (String(rawRequestedCampus || '').trim() !== '' &&
                        !recordMatchesCampus(currentMatched, rawRequestedCampus, rawRequestedCampus));

                if (isDifferentCampus && !campusCtx.canTransferAcrossCampuses) {
                    throw httpError('Chỉ Quản trị / Hiệu trưởng / HR cấp Cơ sở chính mới được điều chuyển nhân sự liên phân hiệu', 403);
                }
                if (campusCtx.isBranchLocked) {
                    assertCampusWriteAccess(req, current.campusCode || current.campus);
                }
                const validCampus = assertCampusWriteAccess(req, rawRequestedCampus);
                fields.campus = validCampus.name;
                fields.campusCode = validCampus.code;
                campusChanged = isDifferentCampus;
                transferredToMain = isDifferentCampus && validCampus.code === MAIN_CAMPUS_CODE;
            } else if (campusCtx.isBranchLocked) {
                assertCampusWriteAccess(req, current.campusCode || current.campus);
            }
            if (await StaffHandover.exists({ employeeId: req.params.id, status: 'scheduled', ...tenantFilter }).session(session)) throw httpError('Hồ sơ đang chờ bàn giao có hiệu lực. Hãy hủy lịch bàn giao trước khi sửa.', 409);
            const formerLinkedUser = current.userId ? await User.findOne({ _id: current.userId, ...tenantFilter }).session(session) : null;
            let linkedUser = userIdWasProvided
                ? (body.userId ? await resolveStaffAccount(body.userId, current._id, session, tenantFilter) : null)
                : formerLinkedUser;

            // Kiểm soát phân quyền theo cấp bậc thực tế: HR không được sửa Hiệu trưởng/Admin hoặc tự bổ nhiệm Hiệu trưởng
            if (currentActor.role === 'hr') {
                const currentTargetPos =
                    current.position ||
                    formerLinkedUser?.employeeInfo?.position ||
                    (formerLinkedUser?.role === 'principal' ? 'principal' : 'teacher');
                const isExistingPrincipal =
                    formerLinkedUser?.role === 'admin' ||
                    linkedUser?.role === 'admin' ||
                    (currentTargetPos === 'principal' &&
                        (current.payrollRole === 'principal' || formerLinkedUser?.role === 'principal'));
                if (isExistingPrincipal) {
                    throw httpError('Nhân sự (HR) không có quyền thay đổi hồ sơ hoặc chức vụ của Hiệu trưởng / Quản trị trường', 403);
                }
            }

            const next = { ...current.toObject(), ...fields };
            if (currentActor.role === 'hr' && next.position === 'principal') {
                throw httpError('Chỉ Quản trị trường mới có quyền bổ nhiệm chức vụ Hiệu trưởng. Nhân sự (HR) có thể bổ nhiệm tối đa tới Phó Hiệu trưởng hoặc Quản lý bộ phận.', 403);
            }

            const nextAccountRole = linkedUser
                ? (linkedUser.role === 'admin' ? 'admin' : (ACCOUNT_ROLE_BY_POSITION[next.position] || linkedUser.role))
                : null;
            if (linkedUser && String(linkedUser._id) === String(currentActor._id) && nextAccountRole !== currentActor.role) {
                throw httpError('Không thể tự thay đổi nhóm vai trò tài khoản của chính mình', 409);
            }

            if (fields.salaryConfig && Number(fields.salaryConfig.baseSalary) !== Number(current.salaryConfig?.baseSalary) && fields.salaryConfig.lowMonthlySalaryConfirmed !== true) fields.salaryConfig.lowMonthlySalaryConfirmed = false;
            if (fields.salaryConfig) next.salaryConfig = { ...current.salaryConfig.toObject(), ...fields.salaryConfig };
            next.employeeCode = await assertPersonCodeAvailable({
                code: next.employeeCode || current.employeeCode,
                tenantId: current.tenantId || null,
                excludeEmployeeId: current._id,
                excludeUserId: linkedUser?._id || formerLinkedUser?._id || null,
                session
            });
            if (Object.hasOwn(fields, 'employeeCode')) {
                fields.employeeCode = next.employeeCode;
            }
            next.fullName = String(next.fullName || '').trim();
            next.phone = String(next.phone || '').trim();
            next.email = String(next.email || '').trim().toLowerCase();
            next.payrollRole = linkedUser?.role === 'admin' ? 'principal' : payrollRoleFromPosition(next.position);
            fields.payrollRole = next.payrollRole;
            if (next.contractType === 'indefinite') { fields.endDate = null; next.endDate = null; }
            validateEmployeeData(next, linkedUser, { allowRoleSync: true });

            // Rà soát chống trùng toàn hệ thống (SĐT, Email, Username) & cho phép Admin/HR đổi tên đăng nhập / đặt lại mật khẩu
            const {
                syncAndUpdateEmployeeCredentialsInHr
            } = require('../services/hrAccountCredentialService');
            const effectiveCampusForAccount = findCampusInTenant(
                req.tenant,
                fields.campusCode || fields.campus || current.campusCode || current.campus
            ) || { code: current.campusCode || MAIN_CAMPUS_CODE, name: current.campus || 'Cơ sở chính' };
            const credSync = await syncAndUpdateEmployeeCredentialsInHr({
                currentActor,
                currentEmployee: current,
                nextData: next,
                linkedUser,
                body,
                resolvedCampus: effectiveCampusForAccount,
                tenantFilter,
                session
            });
            const newlyCreatedAccountInUpdate = !linkedUser && Boolean(credSync.linkedUser);
            linkedUser = credSync.linkedUser;
            credentialHandover = credSync.credentialHandover;

            // Chặn chuyển trạng thái sang 'resigned' nếu nhân sự vẫn còn giữ tài sản nhà trường chưa bàn giao
            if (next.status === 'resigned') {
                const assetHolderIds = [linkedUser?._id, formerLinkedUser?._id, current.userId, current._id].filter(
                    (idVal) => idVal && isValidObjectId(idVal)
                );
                if (assetHolderIds.length > 0) {
                    const holdingAsset = await Asset.findOne({
                        ...tenantFilter,
                        assignedTo: { $in: assetHolderIds },
                        status: { $in: ['active', 'maintenance'] }
                    })
                        .select('name assetCode')
                        .session(session)
                        .lean();
                    if (holdingAsset) {
                        throw httpError(
                            `Nhân sự đang giữ tài sản nhà trường chưa bàn giao (${holdingAsset.name}${holdingAsset.assetCode ? ` - ${holdingAsset.assetCode}` : ''}). Vui lòng thu hồi hoặc bàn giao tài sản trước khi chuyển trạng thái Đã nghỉ việc.`,
                            409
                        );
                    }
                }
            }

            // Kiểm tra / tự động gỡ phân công đứng lớp khi chuyển từ vị trí Giáo viên đứng lớp sang vị trí hành chính / quản lý / bộ phận khác
            const wasClassroomTeaching =
                CLASSROOM_TEACHING_POSITIONS.has(current.position) ||
                (linkedUser && linkedUser.role === 'teacher') ||
                (!linkedUser && payrollRoleFromPosition(current.position) === 'teacher');
            const isLeavingClassroomTeaching =
                !CLASSROOM_TEACHING_POSITIONS.has(next.position) ||
                (linkedUser ? Boolean(nextAccountRole && nextAccountRole !== 'teacher') : payrollRoleFromPosition(next.position) !== 'teacher');

            // Chụp danh sách lớp đứng lớp TRƯỚC khi gỡ phân công hoặc chuyển trạng thái nghỉ làm / tạm nghỉ
            const isBecomingResigned = fields.status === 'resigned' && current.status !== 'resigned';
            const isBecomingOnLeave = fields.status === 'on_leave' && current.status !== 'on_leave';
            const isReleasingRoleOrCampus =
                (wasClassroomTeaching && isLeavingClassroomTeaching && shouldReleaseClassrooms) ||
                (campusChanged && shouldReleaseClassrooms);
            if (isBecomingResigned || isBecomingOnLeave || isReleasingRoleOrCampus) {
                const affectedBefore = await collectAffectedClassroomsBeforeTeacherChange({
                    userId: linkedUser?._id || formerLinkedUser?._id || current.userId || null,
                    employeeId: current._id,
                    tenantFilter,
                    session
                });
                if (affectedBefore.length > 0) {
                    const evType = isBecomingResigned
                        ? TEACHER_ABSENCE_EVENTS.RESIGNED
                        : isBecomingOnLeave
                            ? TEACHER_ABSENCE_EVENTS.ON_LEAVE
                            : TEACHER_ABSENCE_EVENTS.ROLE_TRANSFERRED;
                    teacherContinuityDispatch = {
                        eventType: evType,
                        teacherName: next.fullName || current.fullName,
                        employeeId: current._id,
                        userId: linkedUser?._id || formerLinkedUser?._id || current.userId || null,
                        affectedClassrooms: affectedBefore,
                        startDate: getWorkDate(),
                        reason: typeof body.promotionNote === 'string' ? body.promotionNote.trim() : '',
                        actorId: currentActor._id,
                        tenantId: current.tenantId || req.tenantId || req.user?.tenantId || null,
                        tenantFilter,
                        dedupeToken: `emp-status:${current._id}:${evType}:${getWorkDate()}`
                    };
                }
            }

            if (wasClassroomTeaching && isLeavingClassroomTeaching) {
                const candidateTeacherIds = [linkedUser?._id, current._id].filter(Boolean);
                if (shouldReleaseClassrooms) {
                    await cleanupStaffOperationalAssignments({
                        userId: linkedUser?._id || null,
                        employeeId: current._id,
                        employeeCode: current.employeeCode,
                        tenantFilter,
                        session,
                        releaseClassrooms: true,
                        cancelFutureShifts: false,
                        deactivateDeviceMappings: false,
                        deactivateKitchenStaff: false,
                        closePendingRequests: false
                    });
                } else {
                    const hasActiveClass = await Classroom.exists({
                        status: 'active',
                        ...tenantFilter,
                        $or: [
                            { homeroomTeacherId: { $in: candidateTeacherIds } },
                            { 'teachers.teacherId': { $in: candidateTeacherIds } }
                        ]
                    }).session(session);
                    if (hasActiveClass) {
                        throw httpError('Nhân viên đang đứng lớp đang hoạt động. Vui lòng bật tùy chọn bàn giao gỡ phân công lớp khi thăng chức sang vai trò mới.', 409);
                    }
                }
            }

            // Kiểm tra hạn mức nhân sự phân hiệu khi điều chuyển sang phân hiệu mới hoặc khôi phục nhân sự đã nghỉ việc
            const nextEffectiveStatus = next.status || current.status;
            if (['active', 'on_leave'].includes(nextEffectiveStatus)) {
                if (campusChanged) {
                    await assertCampusResourceQuota({
                        tenant: req.tenant,
                        tenantFilter,
                        campusCodeOrName: fields.campusCode || fields.campus,
                        resource: 'staff',
                        addCount: 1,
                        session
                    });
                } else if (current.status === 'resigned') {
                    await assertCampusResourceQuota({
                        tenant: req.tenant,
                        tenantFilter,
                        campusCodeOrName: current.campusCode || current.campus,
                        resource: 'staff',
                        addCount: 1,
                        session
                    });
                }
            }

            if (campusChanged && shouldReleaseClassrooms) {
                await cleanupStaffOperationalAssignments({
                    userId: linkedUser?._id || null,
                    employeeId: current._id,
                    employeeCode: current.employeeCode,
                    tenantFilter,
                    session,
                    releaseClassrooms: true,
                    cancelFutureShifts: false,
                    deactivateDeviceMappings: false,
                    deactivateKitchenStaff: false,
                    closePendingRequests: false
                });
            }

            const department = Object.hasOwn(fields, 'departmentId') ? await resolveDepartment(fields.departmentId, session, tenantFilter) : {};
            if (Object.hasOwn(fields, 'departmentCode') || Object.hasOwn(fields, 'departmentName') || Object.hasOwn(fields, 'position')) {
                const nextDeptCode = normalizeDepartmentCode(
                    Object.hasOwn(fields, 'departmentCode') || Object.hasOwn(fields, 'departmentName')
                        ? (fields.departmentCode ?? fields.departmentName)
                        : (current.position !== next.position ? '' : current.departmentCode),
                    next.position
                );
                fields.departmentCode = nextDeptCode;
                if (!department.departmentName) {
                    fields.departmentName = getDepartmentLabel(nextDeptCode, next.position);
                }
            }
            const update = { $set: { ...fields, ...department } };
            if (!Object.hasOwn(fields, 'departmentId') && fields.departmentCode && fields.departmentCode !== current.departmentCode && current.departmentId) {
                update.$unset = { ...(update.$unset || {}), departmentId: 1 };
            }
            if (userIdWasProvided) {
                if (body.userId) update.$set.userId = linkedUser._id;
                else update.$unset = { ...(update.$unset || {}), userId: 1 };
            } else if (newlyCreatedAccountInUpdate && linkedUser?._id) {
                update.$set.userId = linkedUser._id;
            }
            const updated = await Employee.findOneAndUpdate({ _id: current._id, ...tenantFilter }, update, { returnDocument: 'after', runValidators: true, session });
            if (userIdWasProvided && String(formerLinkedUser?._id || '') !== String(linkedUser?._id || '')) {
                await clearFormerLinkedUser(formerLinkedUser, current.employeeCode, session);
                if (formerLinkedUser?._id) {
                    await cleanupStaffOperationalAssignments({
                        userId: formerLinkedUser._id,
                        tenantFilter,
                        session,
                        releaseClassrooms: true,
                        cancelFutureShifts: false,
                        deactivateDeviceMappings: false
                    });
                }
            }
            if (linkedUser?._id) {
                await backfillEmployeeBiometricUserLink({
                    employeeId: updated._id,
                    userId: linkedUser._id,
                    tenantFilter,
                    session
                });
            }
            if (Object.hasOwn(fields, 'fullName') && updated.fullName !== current.fullName) {
                await syncStaffDisplayNameReferences({
                    userId: linkedUser?._id || updated.userId,
                    employeeId: updated._id,
                    fullName: updated.fullName,
                    tenantFilter,
                    session
                });
            }
            await syncLinkedUser(linkedUser, updated, session, tenantFilter, {
                nextAccountRole,
                actor: currentActor,
                previousPosition: current.position,
                campusChanged,
                transferredToMain
            });
            await syncEmployeeToKitchenStaffIfApplicable(updated, linkedUser, {
                tenantFilter,
                session,
                previousEmployeeCode: current.employeeCode
            });
            if (fields.status === 'resigned') {
                if (linkedUser) {
                    await User.updateOne(
                        { _id: linkedUser._id, ...tenantFilter },
                        {
                            $set: {
                                status: 'inactive',
                                accessStatusInfo: buildAccessStatusInfo('revoked', 'Nhân sự nghỉ việc', currentActor)
                            },
                            $inc: { authVersion: 1 }
                        },
                        { session }
                    );
                }
                await cleanupStaffOperationalAssignments({
                    userId: linkedUser?._id || updated.userId,
                    employeeId: updated._id,
                    employeeCode: updated.employeeCode,
                    tenantFilter,
                    session,
                    releaseClassrooms: true,
                    cancelFutureShifts: true,
                    deactivateDeviceMappings: true,
                    deactivateKitchenStaff: true,
                    closePendingRequests: true
                });
            } else if (
                updated.status === 'active' &&
                linkedUser &&
                (current.status === 'resigned' || linkedUser.status !== 'active')
            ) {
                await applyAccountActivation({
                    user: linkedUser,
                    employee: updated,
                    actor: currentActor,
                    reason: typeof body.promotionNote === 'string' && body.promotionNote.trim()
                        ? body.promotionNote.trim()
                        : 'Kích hoạt lại hồ sơ nhân sự',
                    tenantFilter,
                    session
                });
            }
            const changes = changedSnapshot(profileSnapshot(current), profileSnapshot(updated));
            if (Object.keys(changes.after).length) await AuditLog.create([{
                ...(updated.tenantId ? { tenantId: updated.tenantId } : {}), actorId: currentActor._id, actorUsername: currentActor.username,
                action: 'EMPLOYEE_UPDATED', targetType: 'Employee', targetId: updated._id,
                reason: typeof body.promotionNote === 'string' ? body.promotionNote.trim() : '',
                before: changes.before, after: changes.after
            }], { session });

            if (linkedUser && current.position !== updated.position && String(linkedUser._id) !== String(currentActor._id)) {
                promotionNotification = {
                    ...(updated.tenantId ? { tenantId: updated.tenantId } : {}),
                    recipientId: linkedUser._id,
                    title: 'Thông báo bổ nhiệm / cập nhật chức vụ',
                    message: `Chức vụ công tác của bạn đã được cập nhật thành "${require('../constants/preschoolEnums').STAFF_POSITION_LABELS[updated.position] || updated.position}".`,
                    type: 'system',
                    link: '/profile',
                    createdBy: currentActor._id
                };
            }
            return updated;
        });
        if (promotionNotification) {
            Notification.create(promotionNotification).catch(() => { });
        }
        if (teacherContinuityDispatch) {
            dispatchTeacherAbsenceAlerts(teacherContinuityDispatch).catch((err) =>
                logUnexpectedControllerError('Không gửi được cảnh báo giáo viên nghỉ/rời lớp:', err)
            );
        }
        const updatedRaw = employee?.toObject ? employee.toObject() : { ...employee };
        res.json({
            message: credentialHandover
                ? `Đã cập nhật hồ sơ & thông tin tài khoản (@${credentialHandover.username}) thành công`
                : 'Cập nhật nhân viên thành công',
            data: employeeView(updatedRaw, req.user.role, { isVicePrincipalCaller: await isVicePrincipal(req) }),
            ...(credentialHandover ? { credentialHandover } : {})
        });
    } catch (error) {
        const status = resolveHrErrorStatus(error);
        const message = error.code === 11000
            ? 'Mã nhân viên đã tồn tại'
            : error.name === 'CastError'
                ? 'Định dạng dữ liệu hoặc mã định danh không hợp lệ'
                : status < 500
                    ? (error.message || 'Dữ liệu hồ sơ nhân viên không hợp lệ')
                    : 'Không thể cập nhật hồ sơ nhân viên';
        res.status(status).json({ message });
    }
};

const deleteEmployee = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID nhân sự không hợp lệ' });
        }
        const exists = await Employee.exists({ _id: req.params.id, ...tenantFilter });
        if (!exists) {
            return res.status(404).json({ message: 'Không tìm thấy hồ sơ nhân sự trong phạm vi trường' });
        }
        return res.status(409).json({
            message: 'Không xóa vĩnh viễn hồ sơ nhân sự để bảo toàn lịch sử công, lương và kiểm toán. Vui lòng chuyển Trạng thái làm việc sang "Đã nghỉ việc" ngay trong Hồ sơ Nhân sự.'
        });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Không thể xử lý yêu cầu nhân sự' });
    }
};

// ==================== LEAVE REQUESTS ====================

const createLeaveRequest = async (req, res) => {
    try {
        const tenantContext = assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const body = safeBodyOf(req);
        const { employeeId, leaveType, startDate, endDate, reason } = body;
        if (!employeeId || !leaveType || !startDate || !endDate || !reason) {
            return res.status(400).json({ message: 'Thiếu thông tin đơn xin nghỉ phép' });
        }
        if (typeof reason !== 'string') {
            return res.status(422).json({ message: 'Lý do xin nghỉ phép không hợp lệ' });
        }
        if (!isValidObjectId(employeeId) || !isValidWorkDate(startDate) || !isValidWorkDate(endDate) || !datesBetween(startDate, endDate)) {
            return res.status(422).json({ message: 'Khoảng ngày nghỉ không hợp lệ hoặc dài quá 366 ngày' });
        }
        if (!['annual', 'sick', 'maternity', 'personal', 'unpaid', 'compensatory'].includes(leaveType)) return res.status(422).json({ message: 'Loại nghỉ không hợp lệ' });
        const cleanReason = reason.trim();
        if (cleanReason.length < 5 || cleanReason.length > 500) return res.status(422).json({ message: 'Lý do phải từ 5 đến 500 ký tự' });

        const { leaveRequest, employee, workDates, actor } = await runHrTransaction(async (session) => {
            // 1. Re-verify actor in transaction
            const currentActor = await User.findOne({
                _id: req.user._id,
                status: 'active',
                ...tenantFilter
            }).session(session);
            if (!currentActor) throw httpError('Tài khoản thực hiện không tồn tại hoặc đã bị khóa', 403);
            if (!['admin', 'principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'].includes(currentActor.role)) {
                throw httpError('Bạn không có quyền tạo đơn xin nghỉ phép', 403);
            }

            // 2. Re-verify employee in transaction
            const emp = await Employee.findOne({ _id: employeeId, ...tenantFilter })
                .populate({ path: 'userId', match: tenantFilter, select: 'role status tenantId' })
                .session(session);
            if (!emp || emp.status === 'resigned') throw httpError('Không tìm thấy nhân viên đang làm việc', 404);

            if (emp.userId && String(emp.userId.tenantId || '') !== String(emp.tenantId || '')) {
                throw httpError('Phát hiện liên kết hồ sơ nhân sự ngoại lai không hợp lệ', 409);
            }

            // Ownership & campus isolation check
            if (!['admin', 'principal'].includes(currentActor.role) && String(emp.userId?._id) !== String(currentActor._id)) {
                throw httpError('Bạn chỉ có thể tạo đơn nghỉ cho hồ sơ nhân sự của mình', 403);
            }
            await ensureReqTenantLoaded(req, tenantContext.tenantId, session);
            if (String(emp.userId?._id || '') !== String(currentActor._id) && getReqCampusContext(req).isBranchLocked) {
                assertCampusWriteAccess(req, emp.campusCode || emp.campus);
            }

            // 3. Write skew coordination: touch employee document in session
            const touchEmp = await Employee.findOneAndUpdate(
                { _id: employeeId, status: { $ne: 'resigned' }, ...tenantFilter },
                { $inc: { __v: 1 } },
                { session, returnDocument: 'after' }
            );
            if (!touchEmp) throw httpError('Không tìm thấy nhân viên đang làm việc', 404);

            // 4. Overlapping leave check inside session
            const existing = await LeaveRequest.exists({
                employeeId,
                status: { $in: ['pending', 'approved'] },
                startDate: { $lte: new Date(`${endDate}T23:59:59.999Z`) },
                endDate: { $gte: new Date(`${startDate}T00:00:00.000Z`) },
                ...tenantFilter
            }).session(session);
            if (existing) throw httpError('Nhân viên đã có đơn chờ duyệt hoặc đã duyệt trùng khoảng ngày này', 409);

            // 5. Calculate workDates with session & scoped helper
            const dates = await scheduledLeaveDates(emp, startDate, endDate, req, { session });
            if (!dates?.length) throw httpError('Khoảng nghỉ không có ngày làm việc theo phân công hiện tại', 422);

            const [created] = await LeaveRequest.create([{
                employeeId,
                employeeCode: emp.employeeCode,
                employeeName: emp.fullName,
                departmentName: emp.departmentName || '',
                leaveType,
                startDate: new Date(`${startDate}T12:00:00.000Z`),
                endDate: new Date(`${endDate}T12:00:00.000Z`),
                totalDays: dates.length,
                workDates: dates,
                reason: cleanReason,
                requestedBy: currentActor._id,
                tenantId: tenantContext.tenantId || null
            }], { session });

            await require('../services/credentialService').audit(currentActor, 'EMPLOYEE_LEAVE_CREATED', 'LeaveRequest', created._id, {}, created.toObject(), session);
            return { leaveRequest: created, employee: emp, workDates: dates, actor: currentActor };
        });

        try {
            const empUserIdForAlert = employee.userId?._id || employee.userId || null;
            const alertOutcome = await dispatchTeacherAbsenceAlerts({
                eventType: TEACHER_ABSENCE_EVENTS.LEAVE_REQUESTED,
                teacherName: employee.fullName,
                employeeId: employee._id,
                userId: empUserIdForAlert,
                startDate,
                endDate,
                reason: cleanReason,
                actorId: actor._id,
                tenantId: tenantContext.tenantId || employee.tenantId || null,
                tenantFilter,
                dedupeToken: `leave-requested:${leaveRequest._id}`
            });
            // Với nhân sự không đứng lớp (Bếp, Bảo vệ, Kế toán...) hoặc Admin trường vẫn nhận thông báo duyệt đơn chuẩn
            const formatYmdVi = (ymd) => {
                const str = String(ymd || '').trim();
                return /^\d{4}-\d{2}-\d{2}$/.test(str) ? str.split('-').reverse().join('/') : str;
            };
            const reviewerRoles = alertOutcome.affectedClassCount > 0 ? ['admin'] : ['admin', 'principal', 'hr'];
            const reviewers = await User.find({
                role: { $in: reviewerRoles },
                status: 'active',
                _id: { $ne: actor._id },
                ...tenantFilter
            }).select('_id').lean();
            if (reviewers.length) {
                await Notification.insertMany(reviewers.map((reviewer) => ({
                    ...(tenantContext.tenantId ? { tenantId: tenantContext.tenantId } : {}),
                    recipientId: reviewer._id,
                    title: 'Đơn nghỉ nhân viên chờ duyệt',
                    message: `${employee.fullName} xin nghỉ ${workDates.length} ngày (${formatYmdVi(startDate)} đến ${formatYmdVi(endDate)}).`,
                    type: 'leave_request',
                    link: '/hr?tab=leave',
                    createdBy: actor._id
                })));
            }
        } catch (notificationError) { logUnexpectedControllerError('Không gửi được thông báo đơn nghỉ:', notificationError); }

        res.status(201).json({ message: 'Tạo đơn xin nghỉ phép thành công', data: leaveRequest });
    } catch (error) {
        const status = error.statusCode || (error.name === 'InvalidTenantContextError' ? 403 : 500);
        res.status(status).json({ message: error.message || 'Lỗi máy chủ' });
    }
};

const getLeaveRequests = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
        const { employeeId, status, leaveType, year } = req.query;
        if (
            (status !== undefined && typeof status !== 'string') ||
            (leaveType !== undefined && typeof leaveType !== 'string')
        ) {
            return res.status(400).json({ message: 'Tham số lọc đơn nghỉ phép không hợp lệ' });
        }
        const filter = { ...tenantFilter };
        const targetCampus = resolveEffectiveReadCampus(req);
        let scopedEmpIdSet = null;
        let scopedEmpIds = null;
        if (targetCampus) {
            const scopedEmployees = await Employee.find(
                mergeFilterWithCampus({ ...tenantFilter }, buildCampusMongoCondition(targetCampus))
            )
                .select('_id')
                .lean();
            scopedEmpIds = scopedEmployees.map((e) => e._id);
            scopedEmpIdSet = new Set(scopedEmpIds.map(String));
        }

        if (employeeId) {
            if (typeof employeeId !== 'string' || !isValidObjectId(employeeId)) return res.status(400).json({ message: 'ID nhân viên không hợp lệ' });
            if (scopedEmpIdSet && !scopedEmpIdSet.has(String(employeeId))) {
                if (getReqCampusContext(req).isBranchLocked && (await Employee.exists({ _id: employeeId, ...tenantFilter }))) {
                    return res.status(403).json({ message: 'Tài khoản không có quyền xem đơn nghỉ phép của nhân sự thuộc phân hiệu khác' });
                }
                filter.employeeId = { $in: [] };
            } else {
                filter.employeeId = employeeId;
            }
        } else if (scopedEmpIds !== null) {
            filter.employeeId = { $in: scopedEmpIds };
        }
        if (status) filter.status = status;
        if (leaveType) filter.leaveType = leaveType;
        if (year) {
            const selectedYear = Number(year);
            if (!Number.isInteger(selectedYear) || selectedYear < 2000 || selectedYear > 2100) return res.status(422).json({ message: 'Năm không hợp lệ' });
            filter.startDate = { $lte: new Date(`${selectedYear}-12-31T23:59:59.999Z`) };
            filter.endDate = { $gte: new Date(`${selectedYear}-01-01T00:00:00.000Z`) };
        }
        const requestedLimit = Number(req.query.limit);
        if (req.query.limit !== undefined) {
            const page = Number(req.query.page || 1);
            if (!Number.isInteger(page) || page < 1 || !Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 100) return res.status(422).json({ message: 'Phân trang không hợp lệ' });
            const [requests, total] = await Promise.all([
                LeaveRequest.find(filter).sort({ createdAt: -1 }).skip((page - 1) * requestedLimit).limit(requestedLimit).lean(),
                LeaveRequest.countDocuments(filter)
            ]);
            return res.json({ message: 'Lấy danh sách đơn nghỉ phép thành công', data: requests, pagination: { page, limit: requestedLimit, total, totalPages: Math.ceil(total / requestedLimit) } });
        }
        const requests = await LeaveRequest.find(filter).sort({ createdAt: -1 }).limit(500).lean();
        res.json({ message: 'Lấy danh sách đơn nghỉ phép thành công', data: requests });
    } catch (error) {
        const status = error.statusCode || (error.name === 'InvalidTenantContextError' ? 403 : 500);
        res.status(status).json({
            message: status < 500 ? (error.message || 'Yêu cầu không hợp lệ') : 'Lỗi máy chủ khi tải danh sách đơn nghỉ phép'
        });
    }
};

/**
 * Thu thập toàn bộ các kỳ tháng (`YYYY-MM`) nằm trong khoảng ngày nghỉ phép của nhân sự
 * để đối chiếu trạng thái khóa sổ kế toán (`AccountingPeriod`).
 */
const collectLeaveAccountingMonths = (leaveRequest) => {
    const months = new Set();
    if (Array.isArray(leaveRequest?.workDates)) {
        for (const wd of leaveRequest.workDates) {
            const ym = String(wd || '').slice(0, 7);
            if (/^\d{4}-\d{2}$/.test(ym)) months.add(ym);
        }
    }
    const startYmd = leaveRequest?.startDate ? getWorkDate(leaveRequest.startDate) : '';
    const endYmd = leaveRequest?.endDate ? getWorkDate(leaveRequest.endDate) : '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(startYmd) && /^\d{4}-\d{2}-\d{2}$/.test(endYmd)) {
        let [y, m] = startYmd.slice(0, 7).split('-').map(Number);
        const [endY, endM] = endYmd.slice(0, 7).split('-').map(Number);
        let guard = 0;
        while ((y < endY || (y === endY && m <= endM)) && guard < 24) {
            months.add(`${y}-${String(m).padStart(2, '0')}`);
            m += 1;
            if (m > 12) {
                m = 1;
                y += 1;
            }
            guard += 1;
        }
    }
    return [...months].sort();
};

const processLeaveRequest = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const body = safeBodyOf(req);
        const { approved, rejectionReason } = body;
        if (typeof approved !== 'boolean') return res.status(422).json({ message: 'Quyết định duyệt phải là đúng hoặc sai' });
        const cleanRejectionReason = typeof rejectionReason === 'string' ? rejectionReason.trim() : '';
        if (!approved && cleanRejectionReason.length < 5) return res.status(422).json({ message: 'Cần ghi lý do từ chối ít nhất 5 ký tự' });
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'ID đơn nghỉ phép không hợp lệ' });

        const updated = await runHrTransaction(async (session) => {
            // Bước 1: Xác minh người duyệt còn hoạt động và thuộc ['admin', 'principal', 'hr']
            const currentActor = await User.findOne({
                _id: req.user._id,
                role: { $in: ['admin', 'principal', 'hr'] },
                status: 'active',
                ...tenantFilter
            }).session(session);
            if (!currentActor) throw httpError('Tài khoản duyệt đơn không còn quyền quản lý hoặc đã bị khóa/hạ quyền', 403);

            const leaveRequest = await LeaveRequest.findOne({ _id: req.params.id, ...tenantFilter }).session(session);
            if (!leaveRequest) throw httpError('Không tìm thấy đơn nghỉ phép', 404);
            if (leaveRequest.status !== 'pending') {
                throw httpError('Đơn này đã được xử lý', 409);
            }

            // Bước 2: Đối chiếu nhân sự, cách ly phân hiệu và phân quyền cấp bậc
            const employee = await Employee.findOne({ _id: leaveRequest.employeeId, ...tenantFilter })
                .select('userId position payrollRole status campus campusCode tenantId')
                .populate({ path: 'userId', match: tenantFilter, select: 'role employeeInfo tenantId' })
                .session(session);
            if (!employee || employee.status === 'resigned') throw httpError('Nhân viên đã nghỉ việc, không thể duyệt đơn', 409);
            await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId || employee.tenantId, session);
            if (getReqCampusContext(req).isBranchLocked) {
                assertCampusWriteAccess(req, employee.campusCode || employee.campus);
            }

            const empUserId = employee.userId?._id || employee.userId || null;
            if (empUserId && String(empUserId) === String(currentActor._id)) {
                throw httpError('Không được tự duyệt đơn nghỉ phép của chính mình', 403);
            }
            if (currentActor.role === 'hr') {
                if (leaveRequest.requestedBy && String(leaveRequest.requestedBy) === String(currentActor._id)) {
                    throw httpError('Nhân sự (HR) không được tự duyệt đơn nghỉ phép của chính mình', 403);
                }
                const targetLinkedRole = employee.userId?.role || '';
                const targetPos = employee.position || employee.userId?.employeeInfo?.position || '';
                const isLeadershipTarget =
                    ['admin', 'principal'].includes(targetLinkedRole) ||
                    ['principal', 'vice_principal'].includes(targetPos) ||
                    employee.payrollRole === 'principal';
                if (isLeadershipTarget) {
                    throw httpError('Nhân sự (HR) không có quyền duyệt hoặc từ chối đơn nghỉ phép của Hiệu trưởng / Phó Hiệu trưởng', 403);
                }
            }

            // Bước 3 (KT-07): Kiểm tra khóa sổ kỳ kế toán của các tháng nằm trong khoảng ngày nghỉ
            const leaveMonths = collectLeaveAccountingMonths(leaveRequest);
            if (leaveMonths.length > 0) {
                const closedPeriod = await AccountingPeriod.findOne({
                    ...tenantFilter,
                    month: { $in: leaveMonths },
                    status: 'closed'
                })
                    .select('month status')
                    .sort({ month: 1 })
                    .session(session)
                    .lean();
                if (closedPeriod) {
                    const [yyyy, mm] = String(closedPeriod.month).split('-');
                    throw httpError(
                        `Kỳ kế toán tháng ${mm}/${yyyy} đã khóa sổ nên không thể duyệt hoặc thay đổi đơn nghỉ phép thuộc kỳ này.`,
                        409
                    );
                }
            }

            // Write skew coordination: touch employee
            await Employee.findOneAndUpdate({ _id: leaveRequest.employeeId, status: { $ne: 'resigned' }, ...tenantFilter }, { $inc: { __v: 1 } }, { session });

            if (approved) {
                const overlap = await LeaveRequest.exists({
                    _id: { $ne: leaveRequest._id },
                    employeeId: leaveRequest.employeeId,
                    status: 'approved',
                    startDate: { $lte: leaveRequest.endDate },
                    endDate: { $gte: leaveRequest.startDate },
                    ...tenantFilter
                }).session(session);
                if (overlap) throw httpError('Đã có đơn nghỉ được duyệt trùng ngày', 409);
            }
            const result = await LeaveRequest.findOneAndUpdate(
                { _id: leaveRequest._id, status: 'pending', ...tenantFilter },
                {
                    $set: {
                        status: approved ? 'approved' : 'rejected',
                        approvedBy: currentActor._id,
                        approvedByName: currentActor.profile?.fullName || currentActor.username || '',
                        approvedAt: new Date(),
                        rejectionReason: approved ? '' : cleanRejectionReason.slice(0, 500)
                    }
                },
                { returnDocument: 'after', session }
            );
            if (!result) throw httpError('Đơn đã được người khác xử lý', 409);

            const auditTenantId = employee.tenantId || req.tenantId || req.user?.tenantId || null;
            await AuditLog.create([{
                ...(auditTenantId ? { tenantId: auditTenantId } : {}),
                actorId: currentActor._id,
                actorUsername: currentActor.username || 'staff',
                action: approved ? 'EMPLOYEE_LEAVE_APPROVED' : 'EMPLOYEE_LEAVE_REJECTED',
                targetType: 'LeaveRequest',
                targetId: result._id,
                before: { status: 'pending' },
                after: { status: result.status, totalDays: result.totalDays, startDate: result.startDate, endDate: result.endDate },
                reason: approved ? 'Duyệt đơn nghỉ phép' : result.rejectionReason
            }], { session });

            return { result, employee, actor: currentActor };
        });

        // Verify recipient User belongs to same tenant before sending notification!
        const recipientUserId = updated.employee?.userId?._id || updated.employee?.userId || null;
        if (recipientUserId) {
            const notifTenantId = req.tenantId || req.user?.tenantId || updated.employee?.tenantId || null;
            const validRecipient = await User.findOne({ _id: recipientUserId, ...tenantFilter }).select('_id').lean();
            if (validRecipient) {
                await Notification.create({
                    ...(notifTenantId ? { tenantId: notifTenantId } : {}),
                    recipientId: validRecipient._id,
                    title: approved ? 'Đơn nghỉ phép đã được duyệt' : 'Đơn nghỉ phép bị từ chối',
                    message: approved ? `Đơn nghỉ ${updated.result.totalDays} ngày của bạn đã được duyệt.` : updated.result.rejectionReason,
                    type: 'leave_request',
                    link: '/my-leave-requests',
                    createdBy: updated.actor._id
                }).catch((notificationError) => logUnexpectedControllerError('Không gửi được thông báo đơn nghỉ:', notificationError));
            }
        }
        if (approved) {
            try {
                const hrNotifTenantId = req.tenantId || req.user?.tenantId || updated.employee?.tenantId || null;
                const alertOutcome = await dispatchTeacherAbsenceAlerts({
                    eventType: TEACHER_ABSENCE_EVENTS.LEAVE_APPROVED,
                    teacherName: updated.result.employeeName,
                    employeeId: updated.result.employeeId,
                    userId: recipientUserId,
                    startDate: getWorkDate(updated.result.startDate),
                    endDate: getWorkDate(updated.result.endDate),
                    reason: updated.result.reason,
                    actorId: updated.actor._id,
                    tenantId: hrNotifTenantId,
                    tenantFilter,
                    dedupeToken: `leave-approved:${updated.result._id}`
                });
                // Nếu nhân sự không phụ trách lớp học (VD: Bếp, Bảo vệ...), vẫn giữ thông báo kiểm tra ca trực cho HR
                if (!alertOutcome.affectedClassCount) {
                    const hrUsers = await User.find({ role: 'hr', status: 'active', _id: { $ne: updated.actor._id }, ...tenantFilter }).select('_id').lean();
                    if (hrUsers.length) {
                        await Notification.insertMany(hrUsers.map((hrUser) => ({
                            ...(hrNotifTenantId ? { tenantId: hrNotifTenantId } : {}),
                            recipientId: hrUser._id,
                            title: 'Cần kiểm tra phân công khi nhân viên nghỉ',
                            message: `${updated.result.employeeName} nghỉ ${updated.result.totalDays} ngày; kiểm tra lớp hoặc ca cần người thay.`,
                            type: 'leave_request',
                            link: '/hr?tab=leave',
                            createdBy: updated.actor._id
                        })));
                    }
                }
            } catch (notificationError) { logUnexpectedControllerError('Không gửi được thông báo sắp xếp người thay:', notificationError); }
        }
        res.json({ message: approved ? 'Đã duyệt đơn nghỉ phép; lịch phân công và cảnh báo thiếu người sẽ cập nhật theo ngày nghỉ' : 'Đã từ chối đơn nghỉ phép', data: updated.result });
    } catch (error) {
        const status = error.statusCode || (error.name === 'InvalidTenantContextError' ? 403 : 500);
        res.status(status).json({ message: error.message || 'Không thể xử lý đơn nghỉ phép' });
    }
};

// ==================== PAYROLL ====================

const generateMonthlyPayroll = async (req, res) => {
    try {
        const body = safeBodyOf(req);
        const { month, year } = body;
        if (
            month === undefined || month === null || month === '' || typeof month === 'boolean' || typeof month === 'object'
            || year === undefined || year === null || year === '' || typeof year === 'boolean' || typeof year === 'object'
            || !Number.isInteger(Number(month)) || Number(month) < 1 || Number(month) > 12
            || !Number.isInteger(Number(year)) || Number(year) < 2000 || Number(year) > 2100
        ) {
            return res.status(400).json({ message: 'Tháng và năm không hợp lệ' });
        }

        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const tenantId = req.tenantId || req.user?.tenantId || null;
        await ensureReqTenantLoaded(req, tenantId);
        const targetCampus = resolveEffectiveReadCampus(req, body.campusCode || body.campus);
        const empPayrollFilter = targetCampus
            ? mergeFilterWithCampus({ status: { $in: ['active', 'on_leave'] }, ...tenantFilter }, buildCampusMongoCondition(targetCampus))
            : { status: { $in: ['active', 'on_leave'] }, ...tenantFilter };

        // Hỗ trợ tính lương đầy đủ cho toàn bộ hồ sơ Nhân sự đang làm việc thuộc phạm vi phân hiệu
        const rawPayrollEmployees = await Employee.find(empPayrollFilter)
            .populate('userId', 'role')
            .lean();
        const employees = rawPayrollEmployees.filter((emp) => !isOperationalAdminRole(emp.userId?.role));
        if (employees.length === 0) {
            return res.status(400).json({
                message: 'Không có nhân viên đang hoạt động để tính lương.'
            });
        }
        const unlinkedCount = employees.filter((emp) => !emp.userId).length;

        // Bước 1: Xác định biên thời gian tháng lương
        const numericMonth = Number(month);
        const numericYear = Number(year);
        const periodPrefix = `${numericYear}-${String(numericMonth).padStart(2, '0')}-`;
        const monthStart = startOfWorkDate(`${periodPrefix}01`);
        const nextMonthLabel = new Date(Date.UTC(numericYear, numericMonth, 1)).toISOString().slice(0, 10);
        const monthEndExclusive = startOfWorkDate(nextMonthLabel);

        // Xả toàn bộ hàng đợi tính lại công (đơn chấm công bù đã duyệt, sự kiện máy chấm công chờ xử lý) trước khi tổng hợp lương
        const { processQueuedRecalculations } = require('../services/attendanceCalculationService');
        const { createTrustedTenantContext } = require('../services/tenantFilterService');
        const resolvedTenantId = req.tenantId || req.user?.tenantId || null;
        const recalcCtx = resolvedTenantId
            ? createTrustedTenantContext({ tenantId: resolvedTenantId })
            : createTrustedTenantContext({ isLegacy: true });
        await processQueuedRecalculations({
            workerId: `payroll-${process.pid}`,
            actorId: req.user?._id || null,
            maxItems: 1000,
            queueFilter: resolvedTenantId ? { tenantId: resolvedTenantId } : {},
            context: recalcCtx
        });

        // Bước 2: Tải lô (Batch Pre-fetch) toàn bộ bảng lương cũ, chấm công, sự kiện máy quét của nhân sự chưa có TK, nghỉ phép và tăng ca của kỳ này (khử triệt để lỗi N+1)
        const employeeIds = employees.map((emp) => emp._id);
        const userIds = employees.map((emp) => emp.userId?._id || emp.userId).filter(Boolean);
        const unlinkedCodeVariants = [
            ...new Set(
                employees
                    .filter((emp) => !emp.userId && emp.employeeCode)
                    .flatMap((emp) => buildPersonCodeVariants(String(emp.employeeCode).toUpperCase()))
            )
        ];

        const [
            existingPayrolls,
            allAttendanceRecords,
            unlinkedRawEvents,
            allApprovedLeaves,
            allApprovedOvertime,
            allOvertimeRates
        ] = await Promise.all([
            Payroll.find({ employeeId: { $in: employeeIds }, month: numericMonth, year: numericYear, ...tenantFilter }).lean(),
            userIds.length
                ? AttendanceRecord.find({
                    userId: { $in: userIds },
                    workDate: { $gte: monthStart, $lt: monthEndExclusive },
                    finalized: true,
                    status: 'present',
                    checkInTime: { $ne: null },
                    checkOutTime: { $ne: null },
                    ...tenantFilter
                }).lean()
                : Promise.resolve([]),
            unlinkedCodeVariants.length
                ? RawAttendanceEvent.find({
                    userId: null,
                    subjectType: 'EMPLOYEE',
                    externalPersonId: { $in: unlinkedCodeVariants },
                    workDate: { $gte: monthStart, $lt: monthEndExclusive },
                    isValid: true,
                    ...tenantFilter
                }).select('externalPersonId workDate eventType occurredAt').lean()
                : Promise.resolve([]),
            LeaveRequest.find({
                employeeId: { $in: employeeIds },
                status: 'approved',
                leaveType: { $in: ['annual', 'sick', 'maternity', 'compensatory', 'personal', 'unpaid'] },
                startDate: { $lt: monthEndExclusive },
                endDate: { $gte: monthStart },
                ...tenantFilter
            }).lean(),
            OvertimeRequest.find({
                employeeId: { $in: employeeIds },
                status: 'approved',
                workDate: { $regex: `^${periodPrefix}` },
                ...tenantFilter
            }).lean(),
            OvertimeRate.find({
                employeeId: { $in: employeeIds },
                month: numericMonth,
                year: numericYear,
                ...tenantFilter
            }).lean()
        ]);

        const payrollByEmpId = new Map(existingPayrolls.map((p) => [String(p.employeeId), p]));
        const attendanceByUserId = new Map();
        for (const rec of allAttendanceRecords) {
            const key = String(rec.userId);
            if (!attendanceByUserId.has(key)) attendanceByUserId.set(key, []);
            attendanceByUserId.get(key).push(rec);
        }

        // Gom sự kiện máy quét / Kiosk theo Map<codeUpper, Map<dateKey, evList>> (tra cứu O(1)) cho nhân sự chưa có tài khoản Web (`userId: null`)
        const rawEventsByCodeMap = new Map();
        for (const ev of unlinkedRawEvents) {
            const cKey = String(ev.externalPersonId || '').trim().toUpperCase();
            const dKey = getWorkDate(ev.workDate || ev.occurredAt);
            if (!cKey || !dKey) continue;
            if (!rawEventsByCodeMap.has(cKey)) rawEventsByCodeMap.set(cKey, new Map());
            const dateMap = rawEventsByCodeMap.get(cKey);
            if (!dateMap.has(dKey)) dateMap.set(dKey, []);
            dateMap.get(dKey).push(ev);
        }
        const leavesByEmpId = new Map();
        for (const lr of allApprovedLeaves) {
            const key = String(lr.employeeId);
            if (!leavesByEmpId.has(key)) leavesByEmpId.set(key, []);
            leavesByEmpId.get(key).push(lr);
        }
        const overtimeByEmpId = new Map();
        for (const ot of allApprovedOvertime) {
            const key = String(ot.employeeId);
            if (!overtimeByEmpId.has(key)) overtimeByEmpId.set(key, []);
            overtimeByEmpId.get(key).push(ot);
        }
        const overtimeRateByEmpId = new Map(allOvertimeRates.map((r) => [String(r.employeeId), r]));

        const results = [];
        const errors = [];

        // Bước 3: Tính lương cho từng nhân sự từ dữ liệu đã gom sẵn trong bộ nhớ
        for (const employee of employees) {
            try {
                if (!Number.isSafeInteger(Number(employee.salaryConfig?.baseSalary)) || Number(employee.salaryConfig?.baseSalary) <= 0) throw new Error('Chưa thiết lập lương cơ bản theo tháng trong hồ sơ nhân sự');
                if (isUnverifiedLowMonthlySalary(employee.salaryConfig)) throw new Error(`Lương ${employee.salaryConfig.baseSalary.toLocaleString('vi-VN')}đ/tháng dễ nhầm với tiền một công. HR cần mở hồ sơ, chọn đúng đơn vị và xác nhận trước khi lập lương.`);

                const empIdStr = String(employee._id);
                const rawLinkedUid = employee.userId?._id || employee.userId || null;
                const userIdStr = rawLinkedUid ? String(rawLinkedUid) : '';
                const existing = payrollByEmpId.get(empIdStr) || null;
                if (existing && existing.status !== 'draft') {
                    errors.push({ employee: employee.fullName, reason: 'Bảng lương đã được kế toán đối soát, xác nhận hoặc chi trả' });
                    continue;
                }

                let attendedDates = new Set();
                let actualWorkDays = 0;
                if (userIdStr) {
                    const attendanceRecords = attendanceByUserId.get(userIdStr) || [];
                    attendedDates = new Set(attendanceRecords.map((rec) => getWorkDate(rec.workDate)));
                    actualWorkDays = attendanceRecords.reduce((sum, rec) => sum + (rec.workday ?? 1), 0);
                } else if (employee.employeeCode) {
                    const codeVariants = buildPersonCodeVariants(String(employee.employeeCode).toUpperCase());
                    const dayBuckets = new Map();
                    for (const variant of codeVariants) {
                        const vKey = String(variant).toUpperCase();
                        const dateMap = rawEventsByCodeMap.get(vKey);
                        if (!dateMap) continue;
                        for (const [dPart, evList] of dateMap.entries()) {
                            if (!dayBuckets.has(dPart)) dayBuckets.set(dPart, []);
                            dayBuckets.get(dPart).push(...evList);
                        }
                    }
                    for (const [dPart, evList] of dayBuckets.entries()) {
                        const sortedTimes = evList.map((e) => new Date(e.occurredAt).getTime()).sort((a, b) => a - b);
                        const hasCheckIn = evList.some((e) => e.eventType === 'CHECK_IN' || e.eventType === 'PUNCH');
                        const hasCheckOut = evList.some((e) => e.eventType === 'CHECK_OUT') || (sortedTimes.length >= 2 && sortedTimes.at(-1) - sortedTimes[0] >= 5 * 60000);
                        if (hasCheckIn && hasCheckOut) {
                            attendedDates.add(dPart);
                            actualWorkDays += 1;
                        }
                    }
                }

                const empLeaves = leavesByEmpId.get(empIdStr) || [];
                const approvedPaidLeaves = empLeaves.filter((lr) => ['annual', 'sick', 'maternity', 'compensatory'].includes(lr.leaveType));
                const paidLeaveDates = new Set(approvedPaidLeaves.flatMap((lr) => leaveDatesInYear(lr, numericYear).filter((date) => date.startsWith(periodPrefix))));
                const paidLeaveDays = [...paidLeaveDates].filter((date) => !attendedDates.has(date)).length;

                const unpaidLeaves = empLeaves.filter((lr) => ['personal', 'unpaid'].includes(lr.leaveType));
                const unpaidLeaveDates = new Set(unpaidLeaves.flatMap((lr) => leaveDatesInYear(lr, numericYear).filter((date) => date.startsWith(periodPrefix))));
                const unpaidLeaveDays = [...unpaidLeaveDates].filter((date) => !attendedDates.has(date) && !paidLeaveDates.has(date)).length;

                const { baseSalary, positionAllowance = 0, lunchAllowance = 0 } = employee.salaryConfig;
                const standardWorkDays = employee.salaryConfig.standardWorkDays || 26;

                const approvedOvertime = overtimeByEmpId.get(empIdStr) || [];
                const overtimeMinutes = approvedOvertime.reduce((sum, request) => sum + request.approvedMinutes, 0);
                const overtimeRate = overtimeRateByEmpId.get(empIdStr) || null;
                if (overtimeMinutes > 0 && !overtimeRate) throw new Error('Có giờ làm thêm đã duyệt nhưng HR chưa đặt đơn giá cho kỳ lương');
                const overtimeHourlyAmount = overtimeRate?.hourlyAmount || 0;
                const overtimePay = Math.round((overtimeMinutes / 60) * overtimeHourlyAmount);

                // Formula: (baseSalary / standardWorkDays) * (actualWorkDays + paidLeaveDays)
                const earnedBase = (baseSalary / standardWorkDays) * Math.min(actualWorkDays + paidLeaveDays, standardWorkDays);
                const { resolveMonthlyEmployeeInsuranceDeduction } = require('../services/payrollInsuranceRuleHelper');
                const insuranceCalc = resolveMonthlyEmployeeInsuranceDeduction({
                    baseSalary,
                    standardWorkDays,
                    actualWorkDays,
                    paidLeaveDays,
                    existingPayroll: existing
                });
                const insuranceDeduction = insuranceCalc.insuranceDeduction;
                const otherAllowance = existing?.allowances?.other || 0;
                const advancePayment = existing?.deductions?.advancePayment || 0;
                const otherDeduction = existing?.deductions?.other || 0;
                // Nếu nhân sự không đi làm ngày nào trong tháng (actualWorkDays === 0), không cộng phụ cấp ăn trưa
                const effectiveLunchAllowance = actualWorkDays > 0 ? lunchAllowance : 0;
                const grossSalary = Math.round(earnedBase + positionAllowance + effectiveLunchAllowance + overtimePay + otherAllowance);
                const deductionShortfall = Math.max(0, insuranceDeduction + advancePayment + otherDeduction - grossSalary);
                const netSalary = Math.max(0, grossSalary - insuranceDeduction - advancePayment - otherDeduction);

                const payrollRole = DEFAULT_PAYROLL_ROLE_BY_ACCOUNT_ROLE[employee.userId?.role]
                    || employee.payrollRole
                    || payrollRoleFromPosition(employee.position);
                const payrollData = {
                    employeeId: employee._id,
                    employeeCode: employee.employeeCode,
                    employeeName: employee.fullName,
                    departmentName: employee.departmentName || '',
                    position: employee.position,
                    payrollRole,
                    month: numericMonth,
                    year: numericYear,
                    baseSalary,
                    standardWorkDays,
                    actualWorkDays,
                    paidLeaveDays,
                    unpaidLeaveDays,
                    overtimeMinutes,
                    overtimeHourlyAmount,
                    overtimePay,
                    allowances: {
                        position: positionAllowance,
                        lunch: effectiveLunchAllowance,
                        other: otherAllowance
                    },
                    deductions: {
                        insurance: insuranceDeduction,
                        advancePayment,
                        other: otherDeduction
                    },
                    grossSalary,
                    netSalary,
                    deductionShortfall,
                    insuranceConfirmed: existing?.insuranceConfirmed || false,
                    insuranceBasisNote: insuranceCalc.insuranceBasisNote,
                    status: 'draft',
                    note: existing?.note || ''
                };

                if (tenantId) payrollData.tenantId = tenantId;

                if (existing) {
                    await runHrTransaction(async (session) => {
                        const sessionOpt = session ? { session } : undefined;
                        await lockOpenPeriod(`${numericYear}-${String(numericMonth).padStart(2, '0')}`, session, req);
                        const saved = await Payroll.findOneAndUpdate({ _id: existing._id, status: 'draft', updatedAt: existing.updatedAt, ...tenantFilter }, { $set: payrollData }, { returnDocument: 'after', runValidators: true, ...(session ? { session } : {}) });
                        if (!saved) throw httpError('Bảng lương vừa thay đổi. Hãy tải lại.', 409);
                        await PayrollEvent.create([{ ...(tenantId ? { tenantId } : {}), payrollId: saved._id, actorId: req.user._id, action: 'generated', before: existing, after: saved.toObject(), reason: 'Tính lại bảng lương nháp' }], sessionOpt);
                    });
                    results.push({ employee: employee.fullName, action: 'updated', netSalary });
                } else {
                    await runHrTransaction(async (session) => {
                        const sessionOpt = session ? { session } : undefined;
                        await lockOpenPeriod(`${numericYear}-${String(numericMonth).padStart(2, '0')}`, session, req);
                        const [created] = await Payroll.create([payrollData], sessionOpt);
                        await PayrollEvent.create([{ ...(tenantId ? { tenantId } : {}), payrollId: created._id, actorId: req.user._id, action: 'generated', after: created.toObject(), reason: 'Lập bảng lương nháp' }], sessionOpt);
                    });
                    results.push({ employee: employee.fullName, action: 'created', netSalary });
                }
            } catch (err) {
                errors.push({ employee: employee.fullName, reason: err.message });
            }
        }

        // Thông báo liên phòng ban: HR hoàn tất tính bảng lương nháp -> báo Kế toán vào đối soát
        if (results.length > 0) {
            try {
                const accountants = await User.find({
                    ...tenantFilter,
                    role: 'accountant',
                    status: 'active',
                    _id: { $ne: req.user._id }
                }).select('_id').lean();
                if (accountants.length > 0) {
                    const actorLabel = req.user.profile?.fullName || req.user.username || 'Kế toán';
                    await Notification.insertMany(
                        accountants.map((acc) => ({
                            ...(tenantId ? { tenantId } : {}),
                            recipientId: acc._id,
                            title: `Bảng lương nháp tháng ${numericMonth}/${numericYear} chờ đối soát`,
                            message: `${actorLabel} đã tổng hợp bảng lương nháp tháng ${numericMonth}/${numericYear} cho ${results.length} nhân sự. Vui lòng đối soát bảo hiểm và trình Hiệu trưởng phê duyệt.`,
                            type: 'system',
                            link: '/payroll',
                            createdBy: req.user._id,
                            metadata: { month: numericMonth, year: numericYear, count: results.length }
                        }))
                    );
                }
            } catch (notifErr) {
                logUnexpectedControllerError('Không thể gửi thông báo tính bảng lương sang Kế toán:', notifErr.message);
            }
        }

        const summaryMessage = results.length > 0
            ? `Đã tính lương tháng ${numericMonth}/${numericYear} cho ${results.length} nhân viên${errors.length ? ` (${errors.length} hồ sơ bỏ qua do chưa đủ điều kiện)` : ''}`
            : `Chưa tính được lương cho nhân viên nào trong tháng ${numericMonth}/${numericYear}: có ${errors.length} hồ sơ chưa đặt mức lương cơ bản > 0${unlinkedCount ? ` và ${unlinkedCount} hồ sơ nhân sự chưa gắn tài khoản` : ''}.`;

        res.json({
            message: summaryMessage,
            data: { results, errors, unlinkedCount }
        });
    } catch (error) {
        res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Lỗi máy chủ khi tính bảng lương' });
    }
};

const getPayrollByMonth = async (req, res) => {
    try {
        const { month, year } = req.query;
        if (!month || !year) return res.status(400).json({ message: 'Tháng và năm là bắt buộc' });
        const numMonth = Number(month);
        const numYear = Number(year);
        if (!Number.isInteger(numMonth) || numMonth < 1 || numMonth > 12 || !Number.isInteger(numYear) || numYear < 2000 || numYear > 2100) {
            return res.status(400).json({ message: 'Tháng hoặc năm tra cứu bảng lương không hợp lệ' });
        }
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
        const targetCampus = resolveEffectiveReadCampus(req);
        const empScopeFilter = targetCampus
            ? mergeFilterWithCampus({ ...tenantFilter }, buildCampusMongoCondition(targetCampus))
            : { ...tenantFilter };
        const activeStaffEmployees = await Employee.find({
            ...empScopeFilter,
            status: { $ne: 'resigned' }
        })
            .select('_id position salaryConfig userId')
            .populate({ path: 'userId', select: 'role status', match: tenantFilter })
            .lean();
        // Loại trừ tài khoản Admin vận hành trường (không chấm công & không tính bảng lương)
        const payrollEligibleStaff = activeStaffEmployees.filter(
            (emp) => emp.userId?.role !== 'admin' && emp.position !== 'campus_admin'
        );

        const payrollQuery = { month: numMonth, year: numYear, ...tenantFilter };
        if (targetCampus) {
            payrollQuery.employeeId = { $in: activeStaffEmployees.map((e) => e._id) };
        }
        const payrolls = await Payroll.find(payrollQuery)
            .populate({ path: 'employeeId', select: 'employeeCode fullName position campus campusCode', match: tenantFilter })
            .sort({ payrollRole: 1, employeeName: 1 });

        const unconfiguredSalaryIds = new Set();
        const lowUnverifiedSalaryIds = new Set();
        for (const emp of payrollEligibleStaff) {
            const base = Number(emp.salaryConfig?.baseSalary || 0);
            if (!(base > 0)) {
                unconfiguredSalaryIds.add(String(emp._id));
            } else if (isUnverifiedLowMonthlySalary(emp.salaryConfig)) {
                lowUnverifiedSalaryIds.add(String(emp._id));
            }
        }
        for (const payroll of payrolls) {
            if (payroll.baseSalary > 0 && payroll.baseSalary < REVIEW_MONTHLY_SALARY_BELOW) {
                const eid = payroll.employeeId?._id || payroll.employeeId;
                if (eid) lowUnverifiedSalaryIds.add(String(eid));
            }
        }
        const reviewIdSet = new Set([...unconfiguredSalaryIds, ...lowUnverifiedSalaryIds]);
        const salaryReviewCount = reviewIdSet.size;
        const unconfiguredSalaryCount = unconfiguredSalaryIds.size;
        const lowUnverifiedSalaryCount = lowUnverifiedSalaryIds.size;

        const totalNet = payrolls.reduce((sum, p) => sum + p.netSalary, 0);
        const byRole = payrolls.reduce((summary, payroll) => {
            const role = payroll.payrollRole || payrollRoleFromPosition(payroll.position);
            if (!summary[role]) summary[role] = { role, employees: 0, grossSalary: 0, netSalary: 0 };
            summary[role].employees += 1;
            summary[role].grossSalary += payroll.grossSalary || 0;
            summary[role].netSalary += payroll.netSalary || 0;
            return summary;
        }, {});
        res.json({
            message: 'Lấy bảng lương thành công',
            data: {
                payrolls,
                summary: {
                    totalEmployees: payrolls.length,
                    eligibleStaffCount: payrollEligibleStaff.length,
                    totalNet,
                    byRole: Object.values(byRole),
                    salaryReviewCount,
                    unconfiguredSalaryCount,
                    lowUnverifiedSalaryCount
                }
            }
        });
    } catch (error) {
        res.status(500).json({ message: 'Lỗi máy chủ', error: error.message });
    }
};

const getLeaveOverview = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
        const year = Number(req.query.year || new Date().getFullYear());
        const date = String(req.query.date || getWorkDate());
        if (!Number.isInteger(year) || year < 2000 || year > 2100 || !isValidWorkDate(date)) return res.status(422).json({ message: 'Năm hoặc ngày theo dõi không hợp lệ' });
        const includeEmployees = req.query.includeEmployees !== '0' && req.query.includeEmployees !== 'false';
        const targetCampus = resolveEffectiveReadCampus(req);
        const empFilter = targetCampus
            ? mergeFilterWithCampus({ ...tenantFilter }, buildCampusMongoCondition(targetCampus))
            : { ...tenantFilter };
        const shouldLoadEmployees = includeEmployees || Boolean(targetCampus);
        const [employees, requests, staffing, scopedClassIds] = await Promise.all([
            shouldLoadEmployees
                ? Employee.find(empFilter).select(includeEmployees ? '_id employeeCode fullName payrollRole status campus campusCode' : '_id').lean()
                : Promise.resolve([]),
            includeEmployees
                ? LeaveRequest.find({ startDate: { $lte: new Date(`${year}-12-31T23:59:59.999Z`) }, endDate: { $gte: new Date(`${year}-01-01T00:00:00.000Z`) }, ...tenantFilter }).select('employeeId employeeName leaveType startDate endDate totalDays workDates status approvedByName approvedAt').lean()
                : Promise.resolve([]),
            getStaffingSnapshot(date, req),
            getScopedClassroomIds(req, tenantFilter)
        ]);
        const empIdSet = new Set(employees.map((e) => String(e._id)));
        const scopedClassSet = scopedClassIds ? new Set(scopedClassIds.map(String)) : null;
        const filteredShortages = scopedClassSet
            ? (staffing.teacherShortages || []).filter((cls) => scopedClassSet.has(String(cls._id)))
            : staffing.teacherShortages;
        const filteredMissingTotal = scopedClassSet
            ? filteredShortages.reduce((sum, cls) => sum + (cls.missingTeachers || 0), 0)
            : staffing.missingTeacherTotal;
        const filteredUncoveredDuties = (staffing.duties || []).filter(
            (shift) => shift.uncovered && (!targetCampus || empIdSet.has(String(shift.employeeId)))
        );
        let employeeRows = [];
        if (includeEmployees) {
            const byEmployee = new Map(employees.map((employee) => [String(employee._id), { ...employee, approvedDays: 0, pendingDays: 0, byType: {}, legacyDays: 0 }]));
            for (const request of requests) {
                const row = byEmployee.get(String(request.employeeId));
                if (!row || !['pending', 'approved'].includes(request.status)) continue;
                const days = leaveDatesInYear(request, year).length;
                if (request.status === 'approved') {
                    row.approvedDays += days;
                    row.byType[request.leaveType] = (row.byType[request.leaveType] || 0) + days;
                    if (!request.workDates?.length) row.legacyDays += days;
                } else row.pendingDays += days;
            }
            employeeRows = [...byEmployee.values()];
        }
        return res.json({
            data: {
                year, date, employees: employeeRows,
                impact: {
                    teacherShortages: filteredShortages, missingTeacherTotal: filteredMissingTotal,
                    uncoveredShifts: filteredUncoveredDuties.map((shift) => ({ _id: shift._id, name: shift.name, employeeName: shift.employeeName }))
                }
            }
        });
    } catch (error) {
        const status = error.statusCode || (error.name === 'InvalidTenantContextError' ? 403 : 500);
        return res.status(status).json({ message: 'Không thể tổng hợp nghỉ phép và phân công' });
    }
};

const getMyLeaveRequests = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const employee = await Employee.findOne({ userId: req.user._id, ...tenantFilter }).select('_id employeeCode fullName position');
        if (!employee) return res.status(404).json({ message: 'Tài khoản chưa được liên kết với hồ sơ nhân sự. Vui lòng liên hệ bộ phận HR.' });
        const requests = await LeaveRequest.find({ employeeId: employee._id, ...tenantFilter }).sort({ createdAt: -1 }).limit(50);
        return res.json({ success: true, data: { employee, requests } });
    } catch (error) {
        logUnexpectedControllerError(error);
        const status = error.statusCode || (error.name === 'InvalidTenantContextError' ? 403 : 500);
        return res.status(status).json({ message: 'Không thể tải đơn nghỉ phép cá nhân' });
    }
};

// Staff can inspect only their own payslip. Payroll administration remains
// restricted to HR/accounting roles in the endpoints above.
const getMyPayroll = async (req, res) => {
    try {
        const hasExplicitMonth = req.query.month !== undefined && req.query.month !== '';
        let month = Number(hasExplicitMonth ? req.query.month : (new Date().getMonth() + 1));
        let year = Number(req.query.year || new Date().getFullYear());
        if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 2000 || year > 2100) {
            return res.status(400).json({ message: 'Tháng hoặc năm không hợp lệ' });
        }
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const employee = await Employee.findOne({ userId: req.user._id, ...tenantFilter })
            .select('_id employeeCode fullName position payrollRole status')
            .lean();
        if (!employee) return res.status(404).json({ message: 'Tài khoản chưa được liên kết với hồ sơ nhân sự. Vui lòng liên hệ bộ phận HR.' });

        const [requestedPayroll, history] = await Promise.all([
            Payroll.findOne({ employeeId: employee._id, month, year, status: { $in: ['confirmed', 'paid'] }, ...tenantFilter }).lean(),
            Payroll.find({ employeeId: employee._id, status: { $in: ['confirmed', 'paid'] }, ...tenantFilter })
                .select('_id month year netSalary grossSalary status paidAt')
                .sort({ year: -1, month: -1 })
                .limit(12)
                .lean()
        ]);

        let payroll = requestedPayroll;
        if (!payroll && !hasExplicitMonth && history.length > 0) {
            month = history[0].month;
            year = history[0].year;
            payroll = await Payroll.findOne({ _id: history[0]._id, ...tenantFilter }).lean();
        }

        return res.json({
            success: true,
            message: payroll ? 'Lấy phiếu lương thành công' : 'Chưa có phiếu lương cho kỳ này',
            data: { employee, payroll, history, month, year }
        });
    } catch (error) {
        logUnexpectedControllerError(error);
        return res.status(500).json({ message: 'Không thể lấy phiếu lương cá nhân' });
    }
};

const updatePayrollStatus = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID bảng lương không hợp lệ' });
        }
        const body = safeBodyOf(req);
        const { status } = body;
        if (!['reviewed', 'confirmed', 'paid'].includes(status)) {
            return res.status(400).json({ message: 'Trạng thái không hợp lệ (reviewed | confirmed | paid)' });
        }
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
        const payroll = await Payroll.findOne({ _id: req.params.id, ...tenantFilter });
        if (!payroll) return res.status(404).json({ message: 'Không tìm thấy bảng lương' });
        if (getReqCampusContext(req).isBranchLocked) {
            const empForScope = await Employee.findOne({ _id: payroll.employeeId, ...tenantFilter }).select('campus campusCode').lean();
            if (empForScope) assertCampusWriteAccess(req, empForScope.campusCode || empForScope.campus);
        }
        if (payroll.status === 'paid') return res.status(400).json({ message: 'Bảng lương đã thanh toán, không thể thay đổi' });

        let nextInsuranceConfirmed = Boolean(payroll.insuranceConfirmed);
        let nextInsuranceBasisNote = String(payroll.insuranceBasisNote || '').trim();
        if (status === 'reviewed') {
            if (body.insuranceConfirmed !== undefined) {
                if (typeof body.insuranceConfirmed !== 'boolean') {
                    return res.status(422).json({ message: 'Xác nhận bảo hiểm không hợp lệ.' });
                }
                nextInsuranceConfirmed = body.insuranceConfirmed;
            }
            if (body.insuranceBasisNote !== undefined) {
                if (typeof body.insuranceBasisNote !== 'string') {
                    return res.status(422).json({ message: 'Căn cứ đối soát bảo hiểm không hợp lệ.' });
                }
                nextInsuranceBasisNote = body.insuranceBasisNote.trim().slice(0, 500);
            }
            if (nextInsuranceConfirmed && !nextInsuranceBasisNote) {
                nextInsuranceBasisNote = 'Đối chiếu đúng cấu hình BHXH hợp đồng';
            }
            const profile = await Employee.findOne({ _id: payroll.employeeId, ...tenantFilter }).select('salaryConfig');
            if (isUnverifiedLowMonthlySalary(profile?.salaryConfig) || (payroll.baseSalary > 0 && payroll.baseSalary < REVIEW_MONTHLY_SALARY_BELOW && Number(profile?.salaryConfig?.baseSalary) !== payroll.baseSalary)) return res.status(409).json({ message: 'Mức lương tháng trên phiếu dễ nhầm với tiền một công. HR cần xác minh hồ sơ và tính lại bản nháp trước khi kế toán đối soát.' });
            if (!['admin', 'accountant'].includes(req.user.role) || payroll.status !== 'draft') return res.status(403).json({ message: 'Chỉ kế toán được đối soát bảng lương nháp' });
            if (!nextInsuranceConfirmed || !nextInsuranceBasisNote) return res.status(409).json({ message: 'Cần đối soát khoản bảo hiểm, ghi căn cứ và xác nhận trước khi duyệt lương.' });
            if (payroll.deductionShortfall > 0) return res.status(409).json({ message: 'Tổng khấu trừ vượt lương gộp. Hãy điều chỉnh bảng lương nháp trước khi xác nhận.' });
        }
        if (status === 'confirmed') {
            if (!['admin', 'principal'].includes(req.user.role) || payroll.status !== 'reviewed') return res.status(403).json({ message: 'Hiệu trưởng chỉ xác nhận bảng lương đã được kế toán đối soát' });
            const payrollEmployee = await Employee.findOne({ _id: payroll.employeeId, ...tenantFilter }).select('userId');
            if (payrollEmployee?.userId && String(payrollEmployee.userId) === String(req.user._id)) return res.status(403).json({ message: 'Không được tự duyệt phiếu lương của mình. Cần người có quyền duyệt khác xử lý.' });
            const periodPrefix = `${payroll.year}-${String(payroll.month).padStart(2, '0')}-`;
            const approved = await OvertimeRequest.find({ employeeId: payroll.employeeId, status: 'approved', workDate: { $regex: `^${periodPrefix}` }, ...tenantFilter }).lean();
            const minutes = approved.reduce((sum, request) => sum + request.approvedMinutes, 0);
            const rate = await OvertimeRate.findOne({ employeeId: payroll.employeeId, month: payroll.month, year: payroll.year, ...tenantFilter }).lean();
            const amount = Math.round(minutes / 60 * (rate?.hourlyAmount || 0));
            if (minutes && !rate) return res.status(409).json({ message: 'HR chưa đặt đơn giá làm thêm cho kỳ lương' });
            if (payroll.overtimeMinutes !== minutes || payroll.overtimePay !== amount || (payroll.overtimeHourlyAmount || 0) !== (rate?.hourlyAmount || 0)) return res.status(409).json({ message: 'Giờ hoặc đơn giá làm thêm đã thay đổi. Hãy tính lại bảng lương nháp trước khi xác nhận.' });
        }
        if (status === 'paid' && (payroll.status !== 'confirmed' || !['admin', 'accountant'].includes(req.user.role))) return res.status(403).json({ message: 'Kế toán chỉ đánh dấu chi trả sau khi Ban giám hiệu xác nhận' });
        const paymentReference = typeof body.paymentReference === 'string' ? body.paymentReference.trim() : '';
        if (status === 'paid' && !paymentReference) return res.status(422).json({ message: 'Cần nhập số chứng từ hoặc mã giao dịch trước khi ghi nhận chi trả.' });
        if (status === 'paid' && paymentReference.length > 120) return res.status(422).json({ message: 'Số chứng từ tối đa 120 ký tự.' });
        const paymentMethod = typeof body.paymentMethod === 'string' ? body.paymentMethod : '';
        const rawPaidAtDate = !body.paidDate && body.paidAt ? new Date(body.paidAt) : null;
        const paidDate = typeof body.paidDate === 'string' && body.paidDate.trim()
            ? body.paidDate.trim()
            : (rawPaidAtDate && !Number.isNaN(rawPaidAtDate.getTime()) ? getWorkDate(rawPaidAtDate) : '');
        if (status === 'paid' && !['cash', 'bank_transfer'].includes(paymentMethod)) return res.status(422).json({ message: 'Chọn hình thức chi trả lương.' });
        if (status === 'paid' && (!isValidWorkDate(paidDate) || paidDate > getWorkDate())) return res.status(422).json({ message: 'Ngày chi trả không hợp lệ hoặc ở tương lai.' });
        // Chặn ghi nhận thực chi lương vào kỳ kế toán đã khóa sổ theo ngày paidDate / paidAt
        if (status === 'paid' && await isWorkDateClosed(paidDate, tenantFilter)) {
            return res.status(409).json({
                message: `Kỳ kế toán tháng ${paidDate.slice(0, 7)} đã khóa sổ nên không thể ghi nhận ngày thực chi trả lương vào kỳ này.`
            });
        }

        const before = { status: payroll.status, insuranceConfirmed: payroll.insuranceConfirmed, insuranceBasisNote: payroll.insuranceBasisNote };
        const fields = status === 'reviewed'
            ? {
                status,
                reviewedAt: new Date(),
                reviewedBy: req.user._id,
                insuranceConfirmed: nextInsuranceConfirmed,
                insuranceBasisNote: nextInsuranceBasisNote
            }
            : status === 'confirmed'
                ? { status, confirmedAt: new Date(), confirmedBy: req.user._id }
                : { status, paidAt: new Date(`${paidDate}T12:00:00+07:00`), paidBy: req.user._id, paymentMethod, paymentReference };
        const payrollTenantId = req.tenantId || req.user?.tenantId || payroll.tenantId || null;
        const updated = await runHrTransaction(async (session) => {
            const sessionOpt = session ? { session } : undefined;
            const months = [`${payroll.year}-${String(payroll.month).padStart(2, '0')}`];
            if (status === 'paid') months.push(paidDate.slice(0, 7));
            for (const month of [...new Set(months)].sort()) await lockOpenPeriod(month, session, req);
            const saved = await Payroll.findOneAndUpdate({ _id: payroll._id, status: payroll.status, updatedAt: payroll.updatedAt, ...tenantFilter }, { $set: fields }, { returnDocument: 'after', ...(session ? { session } : {}) });
            if (!saved) throw httpError('Trạng thái bảng lương vừa thay đổi. Hãy tải lại trang.', 409);
            await PayrollEvent.create([{ ...(payrollTenantId ? { tenantId: payrollTenantId } : {}), payrollId: payroll._id, actorId: req.user._id, action: status, before, after: fields }], sessionOpt);
            return saved;
        });

        // Bắn thông báo khép kín luồng phê duyệt & chi trả lương liên phòng ban
        try {
            const actorLabel = req.user.profile?.fullName || req.user.username || 'Quản lý';
            const periodText = `${payroll.month}/${payroll.year}`;
            if (status === 'reviewed') {
                // Kế toán đối soát xong -> báo Hiệu trưởng (loại trừ Phó Hiệu trưởng chuyên môn) & Admin trường phê duyệt
                const [managers, vicePrincipalEmployees] = await Promise.all([
                    User.find({
                        ...tenantFilter,
                        role: { $in: ['admin', 'principal'] },
                        status: 'active',
                        _id: { $ne: req.user._id }
                    }).select('_id role employeeInfo.position').lean(),
                    Employee.find({
                        ...tenantFilter,
                        position: 'vice_principal',
                        userId: { $ne: null }
                    }).select('userId').lean()
                ]);
                const vpUserIds = new Set(vicePrincipalEmployees.map((e) => String(e.userId)));
                const eligibleApprovers = managers.filter((mgr) => {
                    if (mgr.role === 'principal') {
                        const pos = String(mgr.employeeInfo?.position || '').trim().toLowerCase();
                        if (pos === 'vice_principal' || vpUserIds.has(String(mgr._id))) return false;
                    }
                    return true;
                });
                if (eligibleApprovers.length > 0) {
                    await Notification.insertMany(
                        eligibleApprovers.map((mgr) => ({
                            ...(payrollTenantId ? { tenantId: payrollTenantId } : {}),
                            recipientId: mgr._id,
                            title: `Phiếu lương tháng ${periodText} chờ phê duyệt`,
                            message: `Kế toán (${actorLabel}) đã đối soát xong phiếu lương tháng ${periodText} của ${payroll.employeeName}. Kính chuyển Ban Giám hiệu xác nhận.`,
                            type: 'system',
                            link: '/hr?tab=payroll',
                            createdBy: req.user._id,
                            metadata: { payrollId: updated._id, employeeId: payroll.employeeId, status: 'reviewed' }
                        }))
                    );
                }
            } else if (status === 'confirmed') {
                // Hiệu trưởng xác nhận xong -> báo Kế toán thực chi
                const accountants = await User.find({
                    ...tenantFilter,
                    role: 'accountant',
                    status: 'active',
                    _id: { $ne: req.user._id }
                }).select('_id').lean();
                if (accountants.length > 0) {
                    await Notification.insertMany(
                        accountants.map((acc) => ({
                            ...(payrollTenantId ? { tenantId: payrollTenantId } : {}),
                            recipientId: acc._id,
                            title: `Phiếu lương tháng ${periodText} đã được duyệt chi`,
                            message: `${actorLabel} đã xác nhận phiếu lương tháng ${periodText} của ${payroll.employeeName}. Kế toán có thể thực hiện chi trả.`,
                            type: 'system',
                            link: '/hr?tab=payroll',
                            createdBy: req.user._id,
                            metadata: { payrollId: updated._id, employeeId: payroll.employeeId, status: 'confirmed' }
                        }))
                    );
                }
            } else if (status === 'paid') {
                // Kế toán chi trả xong -> báo trực tiếp cho nhân sự có tài khoản User
                const empDoc = await Employee.findOne({ _id: payroll.employeeId, ...tenantFilter })
                    .select('userId')
                    .lean();
                if (empDoc?.userId) {
                    const targetUser = await User.findOne({
                        _id: empDoc.userId,
                        status: 'active',
                        ...tenantFilter
                    }).select('_id').lean();
                    if (targetUser) {
                        await Notification.create({
                            ...(payrollTenantId ? { tenantId: payrollTenantId } : {}),
                            recipientId: targetUser._id,
                            title: `Đã chi trả lương tháng ${periodText}`,
                            message: `Nhà trường đã thanh toán phiếu lương tháng ${periodText} của bạn (thực lĩnh ${Number(updated.netSalary || 0).toLocaleString('vi-VN')}đ, mã chứng từ: ${paymentReference}).`,
                            type: 'system',
                            link: '/my-payroll',
                            createdBy: req.user._id,
                            metadata: { payrollId: updated._id, month: payroll.month, year: payroll.year, status: 'paid' }
                        });
                    }
                }
            }
        } catch (notifErr) {
            logUnexpectedControllerError('Không thể gửi thông báo cập nhật trạng thái bảng lương:', notifErr.message);
        }

        res.json({ message: 'Cập nhật trạng thái bảng lương thành công', data: updated });
    } catch (error) {
        res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Không thể cập nhật trạng thái bảng lương' });
    }
};

const reopenConfirmedPayroll = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) return res.status(422).json({ message: 'Mã phiếu lương không hợp lệ.' });
        const body = safeBodyOf(req);
        const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
        if (reason.length < 10 || reason.length > 500) return res.status(422).json({ message: 'Cần ghi lý do mở lại phiếu từ 10 đến 500 ký tự.' });
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const tenantId = req.tenantId || req.user?.tenantId || null;
        await ensureReqTenantLoaded(req, tenantId);
        const payroll = await runHrTransaction(async (session) => {
            const sessionOpt = session ? { session } : undefined;
            const periodPayroll = await Payroll.findOne({ _id: req.params.id, ...tenantFilter }).select('month year employeeId').session(session);
            if (periodPayroll && getReqCampusContext(req).isBranchLocked) {
                const empForScope = await Employee.findOne({ _id: periodPayroll.employeeId, ...tenantFilter })
                    .select('campus campusCode')
                    .session(session)
                    .lean();
                if (empForScope) assertCampusWriteAccess(req, empForScope.campusCode || empForScope.campus);
            }
            if (periodPayroll) await lockOpenPeriod(`${periodPayroll.year}-${String(periodPayroll.month).padStart(2, '0')}`, session, req);
            const current = await Payroll.findOne({ _id: req.params.id, status: 'confirmed', ...tenantFilter }).session(session);
            if (!current) throw httpError('Chỉ mở lại được phiếu đã xác nhận nhưng chưa chi trả.', 409);
            const result = await Payroll.findOneAndUpdate({ _id: current._id, status: 'confirmed', updatedAt: current.updatedAt, ...tenantFilter }, {
                $set: { status: 'draft', insuranceConfirmed: false, insuranceBasisNote: '' },
                $unset: { confirmedAt: 1, confirmedBy: 1, reviewedAt: 1, reviewedBy: 1 }
            }, { returnDocument: 'after', ...(session ? { session } : {}) });
            if (!result) throw httpError('Phiếu lương vừa thay đổi. Hãy tải lại.', 409);
            await PayrollEvent.create([{
                ...(tenantId ? { tenantId } : {}), payrollId: result._id, actorId: req.user._id,
                actorName: req.user.profile?.fullName || req.user.username, actorRole: req.user.role,
                action: 'reopened', before: { status: current.status, baseSalary: current.baseSalary, netSalary: current.netSalary },
                after: { status: result.status, baseSalary: result.baseSalary, netSalary: result.netSalary }, reason
            }], sessionOpt);
            return result;
        });
        return res.json({ message: 'Đã mở lại phiếu. HR cần tính lại; kế toán đối soát và hiệu trưởng xác nhận lại.', data: payroll });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Không thể mở lại phiếu lương.' });
    }
};

const updatePayrollAdjustment = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID bảng lương không hợp lệ' });
        }
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
        const payroll = await Payroll.findOne({ _id: req.params.id, ...tenantFilter });
        if (!payroll) return res.status(404).json({ message: 'Không tìm thấy bảng lương' });
        if (getReqCampusContext(req).isBranchLocked) {
            const empForScope = await Employee.findOne({ _id: payroll.employeeId, ...tenantFilter }).select('campus campusCode').lean();
            if (empForScope) assertCampusWriteAccess(req, empForScope.campusCode || empForScope.campus);
        }
        if (payroll.status !== 'draft') return res.status(409).json({ message: 'Chỉ được điều chỉnh bảng lương nháp; bảng lương đã xác nhận hoặc chi trả không thể sửa trực tiếp' });

        const body = safeBodyOf(req);
        const { allowances, deductions, note, insuranceConfirmed, insuranceBasisNote } = body;
        if (allowances !== undefined && !isPlainObject(allowances)) {
            return res.status(422).json({ message: 'Khoản phụ cấp điều chỉnh không hợp lệ' });
        }
        if (deductions !== undefined && !isPlainObject(deductions)) {
            return res.status(422).json({ message: 'Khoản khấu trừ điều chỉnh không hợp lệ' });
        }
        if (note !== undefined && typeof note !== 'string') {
            return res.status(422).json({ message: 'Ghi chú điều chỉnh lương không hợp lệ' });
        }
        if (insuranceBasisNote !== undefined && typeof insuranceBasisNote !== 'string') {
            return res.status(422).json({ message: 'Căn cứ đối soát bảo hiểm không hợp lệ' });
        }
        const allowedAllowanceFields = ['other'];
        const allowedDeductionFields = ['insurance', 'advancePayment', 'other'];
        const normalizeMoneyFields = (source, allowedFields) => Object.fromEntries(allowedFields
            .filter((field) => Object.hasOwn(source || {}, field))
            .map((field) => {
                const rawVal = source[field];
                if (rawVal === null || rawVal === '' || typeof rawVal === 'boolean' || typeof rawVal === 'object') {
                    throw Object.assign(new Error(`${field} phải là số không âm`), { statusCode: 422 });
                }
                const value = Number(rawVal);
                if (!Number.isFinite(value) || value < 0) throw Object.assign(new Error(`${field} phải là số không âm`), { statusCode: 422 });
                return [field, Math.round(value)];
            }));
        const before = { allowances: payroll.allowances.toObject(), deductions: payroll.deductions.toObject(), insuranceConfirmed: payroll.insuranceConfirmed, insuranceBasisNote: payroll.insuranceBasisNote, note: payroll.note, grossSalary: payroll.grossSalary, netSalary: payroll.netSalary, deductionShortfall: payroll.deductionShortfall };
        if (allowances) payroll.allowances = { ...payroll.allowances.toObject(), ...normalizeMoneyFields(allowances, allowedAllowanceFields) };
        if (deductions) payroll.deductions = { ...payroll.deductions.toObject(), ...normalizeMoneyFields(deductions, allowedDeductionFields) };
        if (note !== undefined) payroll.note = note.trim().slice(0, 1000);
        if (insuranceBasisNote !== undefined) payroll.insuranceBasisNote = insuranceBasisNote.trim().slice(0, 500);
        if (insuranceConfirmed !== undefined) {
            if (typeof insuranceConfirmed !== 'boolean') return res.status(422).json({ message: 'Xác nhận bảo hiểm không hợp lệ.' });
            payroll.insuranceConfirmed = insuranceConfirmed;
        }
        if (deductions && Object.hasOwn(deductions, 'insurance') && insuranceConfirmed !== true) payroll.insuranceConfirmed = false;
        if (payroll.insuranceConfirmed && !payroll.insuranceBasisNote) return res.status(422).json({ message: 'Cần ghi căn cứ đối soát bảo hiểm.' });

        // Recalculate
        const safeStandardDays = Number(payroll.standardWorkDays) > 0 ? Number(payroll.standardWorkDays) : 26;
        const allowanceTotal = payroll.allowances.position + payroll.allowances.lunch + payroll.allowances.other;
        const deductionTotal = payroll.deductions.insurance + payroll.deductions.advancePayment + payroll.deductions.other;
        const earnedBase = (payroll.baseSalary / safeStandardDays) * Math.min(payroll.actualWorkDays + payroll.paidLeaveDays, safeStandardDays);
        payroll.grossSalary = Math.round(earnedBase + allowanceTotal + (payroll.overtimePay || 0));
        payroll.deductionShortfall = Math.max(0, deductionTotal - payroll.grossSalary);
        payroll.netSalary = Math.max(0, payroll.grossSalary - deductionTotal);

        const adjTenantId = req.tenantId || req.user?.tenantId || payroll.tenantId || null;
        const updated = await runHrTransaction(async (session) => {
            const sessionOpt = session ? { session } : undefined;
            await lockOpenPeriod(`${payroll.year}-${String(payroll.month).padStart(2, '0')}`, session, req);
            const fields = Object.fromEntries(['allowances', 'deductions', 'insuranceConfirmed', 'insuranceBasisNote', 'note', 'grossSalary', 'netSalary', 'deductionShortfall'].map((key) => [key, payroll.toObject()[key]]));
            const saved = await Payroll.findOneAndUpdate({ _id: payroll._id, status: 'draft', updatedAt: payroll.updatedAt, ...tenantFilter }, { $set: fields }, { returnDocument: 'after', runValidators: true, ...(session ? { session } : {}) });
            if (!saved) throw httpError('Bảng lương vừa thay đổi. Hãy tải lại.', 409);
            await PayrollEvent.create([{ ...(adjTenantId ? { tenantId: adjTenantId } : {}), payrollId: payroll._id, actorId: req.user._id, action: 'adjusted', before, after: fields, reason: payroll.note }], sessionOpt);
            return saved;
        });
        res.json({ message: 'Cập nhật bảng lương thành công', data: updated });
    } catch (error) {
        res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Không thể cập nhật bảng lương' });
    }
};

// ==================== EMPLOYEE MULTIMEDIA & DOCUMENTS ====================

const assertEmployeeMediaCampusAccess = async (req) => {
    if (!req?.params?.id || !isValidObjectId(req.params.id)) return;
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    if (!getReqCampusContext(req).isBranchLocked) return;
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const emp = await Employee.findOne({ _id: req.params.id, ...tenantFilter }).select('campus campusCode').lean();
    if (emp) {
        assertCampusWriteAccess(req, emp.campusCode || emp.campus);
    }
};

const addEmployeeMedia = async (req, res) => {
    try {
        await assertEmployeeMediaCampusAccess(req);
        const { employee, mediaItem } = await addMediaToEmployee(req);
        return res.status(201).json({
            success: true,
            message: 'Đã tải lên và đính kèm hồ sơ đa phương tiện thành công.',
            data: {
                mediaItem,
                avatarUrl: employee.avatarUrl || '',
                mediaAttachments: employee.mediaAttachments || []
            }
        });
    } catch (error) {
        const status = error.statusCode || (error.name === 'InvalidTenantContextError' ? 403 : 500);
        return res.status(status).json({
            success: false,
            message: error.message || 'Không thể tải tệp đa phương tiện lên hồ sơ nhân sự.'
        });
    }
};

const getEmployeeMediaFile = async (req, res) => {
    try {
        await assertEmployeeMediaCampusAccess(req);
        await streamEmployeeMediaFile(req, res);
    } catch (error) {
        if (res.headersSent) return;
        const status = error.statusCode || (error.name === 'InvalidTenantContextError' ? 403 : 500);
        res.status(status).json({
            success: false,
            message: error.message || 'Không thể mở tệp đa phương tiện nhân sự.'
        });
    }
};

const deleteEmployeeMedia = async (req, res) => {
    try {
        await assertEmployeeMediaCampusAccess(req);
        const employee = await removeEmployeeMedia(req);
        return res.json({
            success: true,
            message: 'Đã xóa tệp đa phương tiện khỏi hồ sơ nhân sự.',
            data: {
                avatarUrl: employee.avatarUrl || '',
                mediaAttachments: employee.mediaAttachments || []
            }
        });
    } catch (error) {
        const status = error.statusCode || (error.name === 'InvalidTenantContextError' ? 403 : 500);
        return res.status(status).json({
            success: false,
            message: error.message || 'Không thể xóa tệp đa phương tiện.'
        });
    }
};

module.exports = {
    getDepartments,
    createDepartment,
    updateDepartment,
    getStaffAccounts,
    syncStaffAccounts,
    mergeDuplicateEmployees,
    getEmployees,
    getAllEmployees: getEmployees,
    getEmployeeById,
    getEmployeeHistory,
    logSensitiveHrAccess,
    createEmployee,
    updateEmployee,
    deleteEmployee,
    uploadEmployeeMediaMiddleware,
    addEmployeeMedia,
    getEmployeeMediaFile,
    deleteEmployeeMedia,
    createLeaveRequest,
    getLeaveRequests,
    getLeaveOverview,
    getMyLeaveRequests,
    processLeaveRequest,
    generateMonthlyPayroll,
    calculatePayroll: generateMonthlyPayroll,
    getPayrollByMonth,
    getMyPayroll,
    updatePayrollStatus,
    reopenConfirmedPayroll,
    updatePayrollAdjustment
};
