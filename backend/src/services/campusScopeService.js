'use strict';

/**
 * @fileoverview Dịch vụ trung tâm quản lý Phạm vi Cách ly Đa Phân hiệu (`Campus-as-a-Sub-School`)
 * và kiểm soát Hạn mức riêng từng Phân hiệu (`maxClassrooms`, `maxStudents`, `maxStaff`).
 *
 * Quy tắc cốt lõi:
 * 1. Trụ sở Cơ sở chính (`CS-CHINH`):
 *    - Lãnh đạo & trưởng bộ phận cấp chuỗi (`Admin Tổng`, `Hiệu trưởng`, `HR Trưởng`, `Kế toán Trưởng`,
 *      `Tổng phụ trách` tại Cơ sở chính khi `campusScope !== 'campus'`) có `campusScope = 'all'`:
 *      được xem toàn trường hoặc lọc theo từng phân hiệu.
 * 2. Phân hiệu con (`campusCode !== 'CS-CHINH'` hoặc tài khoản bị khóa `campusScope = 'campus'`):
 *    - Mọi vai trò (`Admin Phân hiệu`, `Phó phụ trách`, `HR`, `Kế toán`, `Bếp`, `Bảo vệ`, `Tổng phụ trách`, `Giáo viên`)
 *      đều bị khóa cứng 100% dữ liệu đọc/ghi vào đúng phân hiệu được giao.
 *    - Tuyệt đối không tin tham số `campus` / `campusCode` gửi từ client để vượt sang phân hiệu khác.
 */

const Employee = require('../models/zone2_hr/Employee');
const Classroom = require('../models/zone3_school/Classroom');
const Student = require('../models/zone3_school/Student');

const MAIN_CAMPUS_CODE = 'CS-CHINH';
const MAIN_CAMPUS_DEFAULT_NAME = 'Cơ sở chính';

const HQ_CAPABLE_ROLES = new Set(['admin', 'principal', 'hr', 'accountant', 'chef']);
const SUPERVISOR_POSITIONS = new Set(['general_supervisor', 'head_teacher', 'youth_leader']);

const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const normLower = (val) => String(val || '').trim().toLowerCase();
const normUpper = (val) => String(val || '').trim().toUpperCase();

/**
 * Chuẩn hóa danh sách phân hiệu của trường, luôn đảm bảo có `CS-CHINH` ở đầu.
 *
 * @param {object|null} tenant
 * @returns {Array<object>}
 */
const resolveTenantCampuses = (tenant) => {
  const raw = Array.isArray(tenant?.campuses) ? tenant.campuses : [];
  const list = raw.map((c) => ({
    _id: c?._id || null,
    code: normUpper(c?.code) || MAIN_CAMPUS_CODE,
    name: String(c?.name || '').trim() || MAIN_CAMPUS_DEFAULT_NAME,
    address: c?.address || '',
    phone: c?.phone || '',
    managerName: c?.managerName || '',
    openTime: c?.openTime || '07:00',
    closeTime: c?.closeTime || '17:00',
    maxClassrooms: Number.isInteger(c?.maxClassrooms) && c.maxClassrooms > 0 ? c.maxClassrooms : 20,
    maxStudents: Number.isInteger(c?.maxStudents) && c.maxStudents > 0 ? c.maxStudents : null,
    maxStaff: Number.isInteger(c?.maxStaff) && c.maxStaff > 0 ? c.maxStaff : null,
    campusAdminUserId: c?.campusAdminUserId || null,
    vicePrincipalUserId: c?.vicePrincipalUserId || null,
    isActive: c?.isActive !== false,
    platformLocked: Boolean(c?.platformLocked),
    platformLockReason: c?.platformLockReason || ''
  }));

  const hasMain = list.some(
    (c) => c.code === MAIN_CAMPUS_CODE || normLower(c.name) === normLower(MAIN_CAMPUS_DEFAULT_NAME)
  );
  if (!hasMain) {
    list.unshift({
      _id: null,
      code: MAIN_CAMPUS_CODE,
      name: MAIN_CAMPUS_DEFAULT_NAME,
      address: '',
      phone: '',
      managerName: '',
      openTime: '07:00',
      closeTime: '17:00',
      maxClassrooms: 20,
      maxStudents: null,
      maxStaff: null,
      campusAdminUserId: null,
      vicePrincipalUserId: null,
      isActive: true,
      platformLocked: false,
      platformLockReason: ''
    });
  }
  return list;
};

const isMainCampusObj = (campus, campuses = []) => {
  if (!campus) return false;
  if (
    normUpper(campus.code) === MAIN_CAMPUS_CODE ||
    normLower(campus.name) === normLower(MAIN_CAMPUS_DEFAULT_NAME)
  ) {
    return true;
  }
  if (Array.isArray(campuses) && campuses.length > 0) {
    const explicitMain = campuses.find(
      (c) =>
        normUpper(c.code) === MAIN_CAMPUS_CODE ||
        normLower(c.name) === normLower(MAIN_CAMPUS_DEFAULT_NAME)
    );
    if (!explicitMain) {
      return normUpper(campuses[0].code) === normUpper(campus.code);
    }
  }
  return false;
};

/**
 * Tìm phân hiệu trong danh sách của trường theo mã hoặc tên.
 * Hỗ trợ tự chuẩn hóa khi client gửi nhầm tên trường (`tenant.name`) vào trường `campus`.
 *
 * @param {object|null} tenant
 * @param {string} codeOrName
 * @returns {object|null}
 */
const findCampusInTenant = (tenant, codeOrName) => {
  const campuses = resolveTenantCampuses(tenant);
  const mainCampus = campuses.find((c) => isMainCampusObj(c, campuses)) || campuses[0] || null;
  const raw = String(codeOrName || '').trim();
  if (!raw) return mainCampus;

  const upper = raw.toUpperCase();
  const lower = raw.toLowerCase();
  if (
    upper === MAIN_CAMPUS_CODE ||
    lower === normLower(MAIN_CAMPUS_DEFAULT_NAME) ||
    (tenant?.name && lower === normLower(tenant.name))
  ) {
    return mainCampus;
  }
  return (
    campuses.find((c) => c.code === upper || normLower(c.name) === lower) ||
    null
  );
};

/**
 * Kiểm tra một bản ghi (có `campus` hoặc `campusCode`) có thuộc phân hiệu mục tiêu hay không.
 *
 * @param {object} targetCampus - Phân hiệu từ `resolveTenantCampuses`.
 * @param {string} [recordCampusName]
 * @param {string} [recordCampusCode]
 * @returns {boolean}
 */
const recordMatchesCampus = (targetCampus, recordCampusName = '', recordCampusCode = '') => {
  if (!targetCampus) return true;
  const targetCode = normUpper(targetCampus.code);
  const targetName = normLower(targetCampus.name);
  const recCode = normUpper(recordCampusCode);
  const recName = normLower(recordCampusName);
  const isMain = targetCode === MAIN_CAMPUS_CODE || targetName === normLower(MAIN_CAMPUS_DEFAULT_NAME);

  if (recCode && recCode === targetCode) return true;
  if (recName && recName === targetName) return true;
  if (isMain && (!recName || recName === normLower(MAIN_CAMPUS_DEFAULT_NAME)) && (!recCode || recCode === MAIN_CAMPUS_CODE || recCode === targetCode)) {
    return true;
  }
  return false;
};

/**
 * Xác định ngữ cảnh phân hiệu có thẩm quyền của người dùng đang đăng nhập.
 *
 * @param {object|null} user
 * @param {object|null} [tenant]
 * @param {object|null} [linkedEmployee]
 * @returns {object}
 */
const resolveUserCampusContext = (user, tenant = null, linkedEmployee = null) => {
  const campuses = resolveTenantCampuses(tenant);
  const mainCampus = campuses.find((c) => isMainCampusObj(c, campuses)) || campuses[0];

  if (!user || user.isVendorSupport || user.role === 'superadmin') {
    return {
      campusScope: 'all',
      isBranchLocked: false,
      isMainCampus: true,
      isCampusAdmin: false,
      isHqAdmin: true,
      isVicePrincipal: false,
      canSwitchCampusView: true,
      canTransferAcrossCampuses: true,
      canCloseSchoolAccountingPeriod: true,
      campusCode: mainCampus.code,
      campusName: mainCampus.name,
      targetCampus: mainCampus
    };
  }

  if (user.role === 'parent') {
    return {
      campusScope: 'all',
      isBranchLocked: false,
      isMainCampus: false,
      isCampusAdmin: false,
      isHqAdmin: false,
      isVicePrincipal: false,
      canSwitchCampusView: false,
      canTransferAcrossCampuses: false,
      canCloseSchoolAccountingPeriod: false,
      campusCode: '',
      campusName: '',
      targetCampus: null
    };
  }

  const rawCode = normUpper(linkedEmployee?.campusCode || user.employeeInfo?.campusCode || '');
  const rawName = String(linkedEmployee?.campus || user.employeeInfo?.campus || '').trim();
  const position = String(
    linkedEmployee?.position || user.employeeInfo?.position || user.position || ''
  ).trim();
  const isVicePrincipal = user.role === 'principal' && position === 'vice_principal';

  const matchedCampus =
    (rawCode ? findCampusInTenant(tenant, rawCode) : null) ||
    (rawName ? findCampusInTenant(tenant, rawName) : null) ||
    mainCampus;

  const isMainCampus = isMainCampusObj(matchedCampus, campuses);
  const explicitScope = String(user.campusScope || '').trim();

  // NOTE: Mọi tài khoản gắn với Phân hiệu con (campusCode !== 'CS-CHINH') LUÔN bị khóa cứng trong phân hiệu đó.
  let effectiveScope = 'campus';
  if (isMainCampus) {
    if (explicitScope === 'campus') {
      effectiveScope = 'campus';
    } else if (explicitScope === 'all') {
      effectiveScope = !isVicePrincipal && (HQ_CAPABLE_ROLES.has(user.role) || (user.role === 'teacher' && SUPERVISOR_POSITIONS.has(position)))
        ? 'all'
        : 'campus';
    } else {
      const isHqCoordinator =
        (user.role === 'admin') ||
        (user.role === 'principal' && !isVicePrincipal) ||
        (user.role === 'hr') ||
        (user.role === 'accountant') ||
        (user.role === 'chef' && position !== 'kitchen_helper') ||
        (user.role === 'teacher' && SUPERVISOR_POSITIONS.has(position));
      effectiveScope = isHqCoordinator ? 'all' : 'campus';
    }
  }

  const isBranchLocked = effectiveScope === 'campus';
  const isCampusAdmin = user.role === 'admin' && isBranchLocked;
  const isHqAdmin = user.role === 'admin' && !isBranchLocked;

  return {
    campusScope: effectiveScope,
    isBranchLocked,
    isMainCampus,
    isCampusAdmin,
    isHqAdmin,
    isVicePrincipal,
    canSwitchCampusView: !isBranchLocked,
    canTransferAcrossCampuses: !isBranchLocked && !isVicePrincipal && ['admin', 'principal', 'hr'].includes(user.role),
    canCloseSchoolAccountingPeriod: !isBranchLocked && !isVicePrincipal && ['admin', 'principal', 'accountant'].includes(user.role),
    campusCode: matchedCampus.code,
    campusName: matchedCampus.name,
    targetCampus: matchedCampus
  };
};

/**
 * Lấy (hoặc tính toán & cache trên `req`) ngữ cảnh phân hiệu của request hiện tại.
 *
 * @param {object} req
 * @returns {object}
 */
const getReqCampusContext = (req) => {
  if (req?.campusContext) return req.campusContext;
  const ctx = resolveUserCampusContext(req?.user || null, req?.tenant || null, req?.linkedEmployee || null);
  if (req && typeof req === 'object') {
    req.campusContext = ctx;
  }
  return ctx;
};

/**
 * Giải quyết phân hiệu hiệu lực cho thao tác ĐỌC danh sách:
 * - Nếu tài khoản bị khóa phân hiệu (`isBranchLocked`): luôn trả về phân hiệu của tài khoản đó.
 * - Nếu tài khoản cấp Cơ sở chính (`campusScope === 'all'`): nếu client truyền `?campus=...` hoặc `?campusCode=...`
 *   (khác `'all'` / rỗng) thì lọc theo phân hiệu được chọn; ngược lại trả `null` (xem Toàn trường).
 *
 * @param {object} req
 * @param {string} [requestedCampus]
 * @returns {object|null} Đối tượng phân hiệu cần lọc, hoặc `null` nếu xem toàn trường.
 */
const resolveEffectiveReadCampus = (req, requestedCampus = '') => {
  const ctx = getReqCampusContext(req);
  if (ctx.isBranchLocked) {
    return ctx.targetCampus;
  }
  const cleanParam = String(
    requestedCampus || req?.query?.campusCode || req?.query?.campus || ''
  ).trim();
  if (!cleanParam || cleanParam.toLowerCase() === 'all') {
    return null;
  }
  const found = findCampusInTenant(req?.tenant, cleanParam);
  return found || { code: normUpper(cleanParam), name: cleanParam };
};

/**
 * Sinh điều kiện lọc MongoDB cho các bảng có cột `campus` và/hoặc `campusCode`.
 * Hỗ trợ đầy đủ dữ liệu kế thừa của Cơ sở chính (nơi `campus` có thể rỗng hoặc `'Cơ sở chính'`).
 *
 * @param {object|null} targetCampus
 * @param {object} [options]
 * @param {string} [options.codeField='campusCode']
 * @param {string} [options.nameField='campus']
 * @param {boolean} [options.hasCodeField=true]
 * @param {boolean} [options.hasNameField=true]
 * @param {boolean} [options.includeGlobalEmpty=false] - Cho phép bản ghi áp dụng toàn trường (`campusCode: ''`)
 * @returns {object} Điều kiện MongoDB (rỗng `{}` nếu `targetCampus === null`).
 */
const buildCampusMongoCondition = (
  targetCampus,
  {
    codeField = 'campusCode',
    nameField = 'campus',
    hasCodeField = true,
    hasNameField = true,
    includeGlobalEmpty = false
  } = {}
) => {
  if (!targetCampus) return {};
  const code = normUpper(targetCampus.code);
  const name = String(targetCampus.name || '').trim();
  const isMain = code === MAIN_CAMPUS_CODE || normLower(name) === normLower(MAIN_CAMPUS_DEFAULT_NAME);
  const orClauses = [];

  if (hasCodeField && code) {
    orClauses.push({ [codeField]: code });
    if (isMain || includeGlobalEmpty) {
      orClauses.push({ [codeField]: { $in: ['', null] } });
    }
  }

  if (hasNameField && name) {
    orClauses.push({ [nameField]: new RegExp(`^${escapeRegex(name)}$`, 'i') });
    if (isMain) {
      orClauses.push({ [nameField]: new RegExp(`^${escapeRegex(MAIN_CAMPUS_DEFAULT_NAME)}$`, 'i') });
      orClauses.push({ [nameField]: { $in: ['', null] } });
    } else if (includeGlobalEmpty) {
      orClauses.push({ [nameField]: { $in: ['', null] } });
    }
  }

  if (!orClauses.length) return {};
  // Khi là phân hiệu con và không cho phép bản ghi rỗng toàn trường, đảm bảo code rỗng chỉ khớp nếu name khớp
  if (!isMain && !includeGlobalEmpty && hasCodeField && hasNameField) {
    return {
      $or: [
        { [codeField]: code },
        {
          [codeField]: { $in: ['', null] },
          [nameField]: new RegExp(`^${escapeRegex(name)}$`, 'i')
        },
        { [nameField]: new RegExp(`^${escapeRegex(name)}$`, 'i') }
      ]
    };
  }

  return orClauses.length === 1 ? orClauses[0] : { $or: orClauses };
};

/**
 * Kết hợp điều kiện gốc với điều kiện lọc phân hiệu an toàn (không ghi đè `$or` sẵn có).
 *
 * @param {object} baseFilter
 * @param {object} campusCondition
 * @returns {object}
 */
const mergeFilterWithCampus = (baseFilter = {}, campusCondition = {}) => {
  if (!campusCondition || !Object.keys(campusCondition).length) return baseFilter;
  if (!campusCondition.$or) {
    return { ...baseFilter, ...campusCondition };
  }
  if (!baseFilter.$or && !baseFilter.$and) {
    return { ...baseFilter, $or: campusCondition.$or };
  }
  const rest = { ...baseFilter };
  const existingAnd = Array.isArray(rest.$and) ? [...rest.$and] : [];
  delete rest.$and;
  if (rest.$or) {
    existingAnd.push({ $or: rest.$or });
    delete rest.$or;
  }
  existingAnd.push({ $or: campusCondition.$or });
  return { ...rest, $and: existingAnd };
};

/**
 * Kiểm tra quyền GHI / SỬA / XÓA của người dùng lên một phân hiệu mục tiêu.
 * Ném lỗi `statusCode = 403` nếu tài khoản thuộc Phân hiệu A cố tác động dữ liệu Phân hiệu B.
 *
 * @param {object} req
 * @param {string} [targetCampusNameOrCode]
 * @returns {{ code: string, name: string, campus: object }} Phân hiệu hợp lệ đã chuẩn hóa để lưu DB.
 */
const assertCampusWriteAccess = (req, targetCampusNameOrCode = '') => {
  const ctx = getReqCampusContext(req);
  const rawTarget = String(targetCampusNameOrCode || '').trim();

  if (ctx.isBranchLocked) {
    if (rawTarget) {
      const matched = findCampusInTenant(req?.tenant, rawTarget);
      const isSame = matched
        ? normUpper(matched.code) === normUpper(ctx.campusCode)
        : recordMatchesCampus(ctx.targetCampus, rawTarget, rawTarget);
      if (!isSame) {
        throw Object.assign(
          new Error(`Tài khoản thuộc "${ctx.campusName}" không có quyền thao tác dữ liệu của phân hiệu khác.`),
          { statusCode: 403, code: 'CAMPUS_ACCESS_FORBIDDEN' }
        );
      }
    }
    return {
      code: ctx.campusCode,
      name: ctx.campusName,
      campus: ctx.targetCampus
    };
  }

  const resolved = findCampusInTenant(req?.tenant, rawTarget);
  if (rawTarget && !resolved && Array.isArray(req?.tenant?.campuses) && req.tenant.campuses.length > 0) {
    throw Object.assign(
      new Error(`Phân hiệu "${rawTarget}" không tồn tại trong danh sách cơ sở được cấp phép của trường.`),
      { statusCode: 422, code: 'INVALID_CAMPUS' }
    );
  }
  const finalCampus = resolved || ctx.targetCampus;
  return {
    code: finalCampus.code,
    name: finalCampus.name,
    campus: finalCampus
  };
};

/**
 * Lấy danh sách `_id` các lớp học thuộc phạm vi phân hiệu hiệu lực của request.
 * Trả về `null` nếu người dùng có quyền xem Toàn trường và không chọn lọc phân hiệu cụ thể.
 *
 * @param {object} req
 * @param {object} tenantFilter
 * @param {object} [options]
 * @param {string} [options.requestedCampus]
 * @param {boolean} [options.activeOnly=false]
 * @returns {Promise<import('mongoose').Types.ObjectId[] | null>}
 */
const getScopedClassroomIds = async (req, tenantFilter = {}, { requestedCampus = '', activeOnly = false } = {}) => {
  const targetCampus = resolveEffectiveReadCampus(req, requestedCampus);
  if (!targetCampus) return null;

  const base = {
    ...tenantFilter,
    ...(activeOnly ? { status: 'active' } : {})
  };
  const filter = mergeFilterWithCampus(base, buildCampusMongoCondition(targetCampus));
  const classes = await Classroom.find(filter).select('_id').lean();
  return classes.map((c) => c._id);
};

/**
 * Kiểm tra Hạn mức riêng của từng Phân hiệu (`maxClassrooms`, `maxStudents`, `maxStaff`)
 * trước khi tạo mới Lớp học, tiếp nhận Học sinh hoặc thêm Nhân sự vào phân hiệu đó.
 *
 * @param {object} params
 * @param {object|null} params.tenant
 * @param {object} params.tenantFilter
 * @param {string} params.campusCodeOrName
 * @param {'classrooms'|'students'|'staff'} params.resource
 * @param {number} [params.addCount=1]
 * @param {import('mongoose').ClientSession|null} [params.session=null]
 */
const assertCampusResourceQuota = async ({
  tenant,
  tenantFilter = {},
  campusCodeOrName,
  resource,
  addCount = 1,
  session = null
}) => {
  if (!tenant || addCount <= 0) return;
  const targetCampus = findCampusInTenant(tenant, campusCodeOrName);
  if (!targetCampus) return;

  if (targetCampus.platformLocked) {
    throw Object.assign(
      new Error(`Phân hiệu "${targetCampus.name}" đang bị Quản trị hệ thống tạm khóa, không thể thêm dữ liệu mới.`),
      { statusCode: 403, code: 'CAMPUS_LOCKED' }
    );
  }
  if (targetCampus.isActive === false) {
    throw Object.assign(
      new Error(`Phân hiệu "${targetCampus.name}" đang tạm ngưng hoạt động, không thể thêm mới vào phân hiệu này.`),
      { statusCode: 409, code: 'CAMPUS_INACTIVE' }
    );
  }

  const campusCond = buildCampusMongoCondition(targetCampus);

  if (resource === 'classrooms' && Number.isInteger(targetCampus.maxClassrooms) && targetCampus.maxClassrooms > 0) {
    const classQuery = Classroom.countDocuments(
      mergeFilterWithCampus({ ...tenantFilter, status: 'active' }, campusCond)
    );
    if (session) classQuery.session(session);
    const currentClasses = await classQuery;
    if (currentClasses + addCount > targetCampus.maxClassrooms) {
      throw Object.assign(
        new Error(
          `Phân hiệu "${targetCampus.name}" đã đạt giới hạn tối đa ${targetCampus.maxClassrooms} lớp học (hiện có ${currentClasses} lớp).`
        ),
        { statusCode: 409, code: 'CAMPUS_CLASSROOM_QUOTA_EXCEEDED' }
      );
    }
  }

  if (resource === 'students' && Number.isInteger(targetCampus.maxStudents) && targetCampus.maxStudents > 0) {
    const classIdsQuery = Classroom.find(mergeFilterWithCampus({ ...tenantFilter }, campusCond)).select('_id').lean();
    if (session) classIdsQuery.session(session);
    const classDocs = await classIdsQuery;
    const classIds = classDocs.map((c) => c._id);
    const currentStudents = classIds.length
      ? await Student.countDocuments({
          ...tenantFilter,
          classroomId: { $in: classIds },
          status: { $in: ['enrolled', 'temporarily_absent'] }
        }).session(session)
      : 0;
    if (currentStudents + addCount > targetCampus.maxStudents) {
      throw Object.assign(
        new Error(
          `Phân hiệu "${targetCampus.name}" đã vượt hạn mức ${targetCampus.maxStudents} học sinh được cấp (hiện có ${currentStudents} bé).`
        ),
        { statusCode: 409, code: 'CAMPUS_STUDENT_QUOTA_EXCEEDED' }
      );
    }
  }

  if (resource === 'staff' && Number.isInteger(targetCampus.maxStaff) && targetCampus.maxStaff > 0) {
    const staffQuery = Employee.countDocuments(
      mergeFilterWithCampus({ ...tenantFilter, status: { $in: ['active', 'on_leave'] } }, campusCond)
    );
    if (session) staffQuery.session(session);
    const currentStaff = await staffQuery;
    if (currentStaff + addCount > targetCampus.maxStaff) {
      throw Object.assign(
        new Error(
          `Phân hiệu "${targetCampus.name}" đã đạt hạn mức tối đa ${targetCampus.maxStaff} nhân sự (hiện có ${currentStaff} nhân sự).`
        ),
        { statusCode: 409, code: 'CAMPUS_STAFF_QUOTA_EXCEEDED' }
      );
    }
  }
};

module.exports = {
  MAIN_CAMPUS_CODE,
  MAIN_CAMPUS_DEFAULT_NAME,
  resolveTenantCampuses,
  findCampusInTenant,
  recordMatchesCampus,
  resolveUserCampusContext,
  getReqCampusContext,
  resolveEffectiveReadCampus,
  buildCampusMongoCondition,
  mergeFilterWithCampus,
  assertCampusWriteAccess,
  getScopedClassroomIds,
  assertCampusResourceQuota
};

