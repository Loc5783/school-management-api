'use strict';

/**
 * @fileoverview Nghiệp vụ Khóa / Mở khóa Phân hiệu do Quản trị Tổng (SuperAdmin) thực hiện
 * và chốt chặn truy cập của nhân sự thuộc phân hiệu bị khóa.
 *
 * Quy tắc nghiệp vụ:
 * - Số phân hiệu ĐANG HOẠT ĐỘNG của trường không được vượt hạn mức `quotas.maxCampuses`.
 *   Khi SuperAdmin muốn giảm hạn mức xuống thấp hơn số phân hiệu đang hoạt động, phải khóa bớt phân hiệu trước.
 * - Mở khóa 1 phân hiệu chỉ được phép khi còn chỗ trong hạn mức.
 * - Không khóa phân hiệu hoạt động cuối cùng (muốn dừng toàn bộ thì dùng "Tạm ngưng trường").
 * - Phân hiệu bị SuperAdmin khóa (`platformLocked`): nhân sự gắn với phân hiệu đó bị chặn đăng nhập & thu hồi phiên
 *   ngay ở request kế tiếp; Admin trường & Hiệu trưởng vẫn vào được để xử lý chuyển đổi dữ liệu / nhân sự.
 */

const User = require('../models/zone1_system/User');
const Employee = require('../models/zone2_hr/Employee');
const Classroom = require('../models/zone3_school/Classroom');
const Student = require('../models/zone3_school/Student');
const { resolveUserCampusContext } = require('./campusScopeService');

/** Vai trò miễn trừ luôn luôn (Phụ huynh & SuperAdmin); Admin Tổng / Hiệu trưởng Cơ sở chính được miễn trừ qua `!campusCtx.isBranchLocked`. */
const ALWAYS_EXEMPT_ROLES = Object.freeze(['parent', 'superadmin']);
const CAMPUS_LOCK_EXEMPT_ROLES = ALWAYS_EXEMPT_ROLES;
const MIN_LOCK_REASON_LENGTH = 5;
const MAX_LOCK_REASON_LENGTH = 300;
const DEFAULT_MAX_CAMPUSES = 1;

const normalize = (value) => String(value || '').trim().toLowerCase();

const createBusinessError = (message, statusCode, code) =>
  Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });

/** Phân hiệu đang được tính vào hạn mức (đang hoạt động, không bị khóa). */
const isCampusActive = (campus) => Boolean(campus) && campus.isActive !== false && !campus.platformLocked;

/**
 * Đếm số phân hiệu đang hoạt động của trường.
 * @param {object} tenant - Tenant (document hoặc lean).
 * @returns {number}
 */
const countActiveCampuses = (tenant) => {
  const campuses = Array.isArray(tenant?.campuses) ? tenant.campuses : [];
  return campuses.length ? campuses.filter(isCampusActive).length : 1;
};

/** So khớp phân hiệu theo mã (ưu tiên) hoặc tên — dữ liệu nhân sự/lớp cũ chỉ lưu tên phân hiệu. */
const matchesCampus = (campus, campusName, campusCode) => {
  if (!campus) return false;
  if (campusCode && campus.code && normalize(campus.code) === normalize(campusCode)) return true;
  return Boolean(campusName) && normalize(campus.name) === normalize(campusName);
};

const buildCampusLockedMessage = (campus) => {
  const reason = campus?.platformLockReason ? ` Lý do: ${campus.platformLockReason}.` : '';
  return `Phân hiệu "${campus?.name || ''}" đang bị Quản trị hệ thống tạm khóa.${reason} Vui lòng liên hệ Ban Giám hiệu nhà trường.`;
};

/**
 * Tìm phân hiệu bị SuperAdmin khóa mà tài khoản đang thuộc về.
 *
 * NOTE: Chỉ truy vấn Employee khi trường THỰC SỰ có phân hiệu bị khóa => không tốn thêm truy vấn
 * cho đa số request (middleware chạy trên mọi API).
 *
 * @param {object} user - Tài khoản trường (cần `_id`, `role`, `tenantId`).
 * @param {object} tenant - Tenant đã nạp.
 * @returns {Promise<object|null>} Phân hiệu bị khóa hoặc null.
 */
const findPlatformLockedCampusForUser = async (user, tenant) => {
  if (!user?._id || !tenant || ALWAYS_EXEMPT_ROLES.includes(user.role)) return null;
  const lockedCampuses = (tenant.campuses || []).filter((c) => c && c.platformLocked);
  if (!lockedCampuses.length) return null;

  const employee = await Employee.findOne({ tenantId: tenant._id, userId: user._id })
    .select('campus campusCode position')
    .lean();
  const ctx = resolveUserCampusContext(user, tenant, employee);
  // Admin Tổng & Hiệu trưởng cấp Cơ sở chính (campusScope === 'all') vẫn vào được để điều chuyển dữ liệu
  if (!ctx.isBranchLocked && ['admin', 'principal'].includes(user.role)) {
    return null;
  }
  const campusName = employee?.campus || user.employeeInfo?.campus || ctx.campusName || '';
  const campusCode = employee?.campusCode || user.employeeInfo?.campusCode || ctx.campusCode || '';
  return lockedCampuses.find((c) => matchesCampus(c, campusName, campusCode)) || null;
};

/**
 * Danh sách phân hiệu kèm quy mô sử dụng (nhân sự, lớp) để SuperAdmin quyết định khóa phân hiệu nào.
 * Gom 2 truy vấn aggregate chạy song song (tránh N+1 theo từng phân hiệu).
 *
 * @param {object} tenant - Tenant lean/document.
 * @returns {Promise<{ campuses: object[], activeCount: number, maxCampuses: number }>}
 */
const listCampusesWithUsage = async (tenant) => {
  const tenantId = tenant._id;
  const [staffByCampus, classGroups] = await Promise.all([
    Employee.aggregate([
      { $match: { tenantId, status: { $in: ['active', 'on_leave'] } } },
      { $group: { _id: { name: '$campus', code: '$campusCode' }, count: { $sum: 1 } } }
    ]),
    Classroom.aggregate([
      { $match: { tenantId, status: 'active' } },
      {
        $group: {
          _id: { name: '$campus', code: '$campusCode' },
          count: { $sum: 1 },
          classroomIds: { $push: '$_id' }
        }
      }
    ])
  ]);

  const allClassIds = classGroups.flatMap((g) => g.classroomIds || []);
  const studentCounts = allClassIds.length
    ? await Student.aggregate([
        {
          $match: {
            tenantId,
            classroomId: { $in: allClassIds },
            status: { $in: ['enrolled', 'temporarily_absent'] }
          }
        },
        { $group: { _id: '$classroomId', count: { $sum: 1 } } }
      ])
    : [];
  const studentByClassId = new Map(studentCounts.map((r) => [String(r._id), r.count]));

  const sumFor = (rows, campus) => rows
    .filter((row) => {
      const isMain = normalize(campus.code) === 'cs-chinh';
      if (isMain && !row._id?.name && !row._id?.code) return true;
      return matchesCampus(campus, row._id?.name, row._id?.code);
    })
    .reduce((total, row) => total + row.count, 0);

  const sumStudentsFor = (campus) => classGroups
    .filter((row) => {
      const isMain = normalize(campus.code) === 'cs-chinh';
      if (isMain && !row._id?.name && !row._id?.code) return true;
      return matchesCampus(campus, row._id?.name, row._id?.code);
    })
    .reduce(
      (total, row) =>
        total + (row.classroomIds || []).reduce((acc, cid) => acc + (studentByClassId.get(String(cid)) || 0), 0),
      0
    );

  const sourceCampuses = Array.isArray(tenant.campuses) && tenant.campuses.length
    ? tenant.campuses
    : [{ _id: null, code: 'CS-CHINH', name: 'Cơ sở chính', isActive: true }];

  const leaderIds = [
    ...new Set(
      sourceCampuses
        .flatMap((c) => [c.campusAdminUserId, c.vicePrincipalUserId])
        .filter(Boolean)
        .map(String)
    )
  ];
  const leaderDocs = leaderIds.length
    ? await User.find({ _id: { $in: leaderIds }, tenantId })
        .select('_id username role status profile.fullName profile.phone employeeInfo.position')
        .lean()
    : [];
  const leaderMap = new Map(
    leaderDocs.map((u) => [
      String(u._id),
      {
        _id: String(u._id),
        username: u.username,
        fullName: u.profile?.fullName || u.username,
        phone: u.profile?.phone || '',
        status: u.status
      }
    ])
  );

  const campuses = sourceCampuses.map((c) => ({
    _id: c._id ? String(c._id) : null,
    code: c.code || '',
    name: c.name,
    address: c.address || '',
    phone: c.phone || '',
    managerName: c.managerName || '',
    openTime: c.openTime || '07:00',
    closeTime: c.closeTime || '17:00',
    maxClassrooms: c.maxClassrooms || 20,
    maxStudents: c.maxStudents || null,
    maxStaff: c.maxStaff || null,
    notes: c.notes || '',
    campusAdminUserId: c.campusAdminUserId ? String(c.campusAdminUserId) : null,
    vicePrincipalUserId: c.vicePrincipalUserId ? String(c.vicePrincipalUserId) : null,
    campusAdmin: c.campusAdminUserId ? leaderMap.get(String(c.campusAdminUserId)) || null : null,
    vicePrincipal: c.vicePrincipalUserId ? leaderMap.get(String(c.vicePrincipalUserId)) || null : null,
    isActive: c.isActive !== false,
    platformLocked: Boolean(c.platformLocked),
    platformLockReason: c.platformLockReason || '',
    platformLockedAt: c.platformLockedAt || null,
    platformLockedBy: c.platformLockedBy || '',
    staffCount: sumFor(staffByCampus, c),
    classroomCount: sumFor(classGroups, c),
    studentCount: sumStudentsFor(c)
  }));

  return {
    campuses,
    activeCount: countActiveCampuses(tenant),
    maxCampuses: tenant.quotas?.maxCampuses || DEFAULT_MAX_CAMPUSES,
    schoolQuotas: {
      maxCampuses: tenant.quotas?.maxCampuses || DEFAULT_MAX_CAMPUSES,
      maxStudents: tenant.quotas?.maxStudents || 800,
      maxStaff: tenant.quotas?.maxStaff || 200
    }
  };
};

/**
 * Khóa hoặc mở khóa 1 phân hiệu (thao tác trên document Tenant, KHÔNG tự lưu — caller lưu trong transaction).
 *
 * @param {object} params
 * @param {import('mongoose').Document} params.tenant - Tenant document.
 * @param {string} params.campusId - `_id` của phân hiệu trong mảng `campuses`.
 * @param {boolean} params.locked - true = khóa, false = mở khóa.
 * @param {string} [params.reason] - Lý do (bắt buộc khi khóa, 5–300 ký tự).
 * @param {string} params.actorUsername - SuperAdmin thực hiện.
 * @returns {{ campus: object, before: object }}
 * @throws 404 không thấy phân hiệu; 422 thiếu lý do / khóa phân hiệu cuối cùng; 409 vượt hạn mức khi mở khóa.
 */
const applyCampusPlatformLock = ({ tenant, campusId, locked, reason, actorUsername }) => {
  const campus = (tenant.campuses || []).find((c) => String(c._id) === String(campusId));
  if (!campus) throw createBusinessError('Không tìm thấy phân hiệu cần thao tác', 404);

  const before = {
    isActive: campus.isActive !== false,
    platformLocked: Boolean(campus.platformLocked),
    platformLockReason: campus.platformLockReason || ''
  };
  const cleanReason = typeof reason === 'string' ? reason.trim() : '';

  if (locked) {
    if (campus.platformLocked) throw createBusinessError(`Phân hiệu "${campus.name}" đã đang bị khóa`, 409);
    if (cleanReason.length < MIN_LOCK_REASON_LENGTH || cleanReason.length > MAX_LOCK_REASON_LENGTH) {
      throw createBusinessError(`Vui lòng nhập lý do khóa phân hiệu (${MIN_LOCK_REASON_LENGTH}–${MAX_LOCK_REASON_LENGTH} ký tự)`, 422);
    }
    if (isCampusActive(campus) && countActiveCampuses(tenant) <= 1) {
      throw createBusinessError(
        'Không thể khóa phân hiệu hoạt động cuối cùng. Nếu muốn dừng toàn bộ, hãy dùng chức năng "Tạm ngưng trường".',
        422,
        'LAST_ACTIVE_CAMPUS'
      );
    }
    campus.platformLocked = true;
    campus.isActive = false;
    campus.platformLockReason = cleanReason;
    campus.platformLockedAt = new Date();
    campus.platformLockedBy = actorUsername || 'superadmin';
  } else {
    if (!campus.platformLocked && campus.isActive !== false) {
      throw createBusinessError(`Phân hiệu "${campus.name}" đang hoạt động, không cần mở khóa`, 409);
    }
    // Bước kiểm tra hạn mức: mở thêm 1 phân hiệu không được vượt `maxCampuses`.
    const maxCampuses = tenant.quotas?.maxCampuses || DEFAULT_MAX_CAMPUSES;
    if (countActiveCampuses(tenant) + 1 > maxCampuses) {
      throw createBusinessError(
        `Trường đã dùng đủ ${maxCampuses}/${maxCampuses} phân hiệu được cấp. Hãy nâng hạn mức phân hiệu hoặc khóa phân hiệu khác trước khi mở khóa "${campus.name}".`,
        409,
        'CAMPUS_QUOTA_EXCEEDED'
      );
    }
    campus.platformLocked = false;
    campus.isActive = true;
    campus.platformLockReason = '';
    campus.platformLockedAt = null;
    campus.platformLockedBy = '';
  }

  tenant.markModified('campuses');
  return { campus, before };
};

module.exports = {
  CAMPUS_LOCK_EXEMPT_ROLES,
  isCampusActive,
  countActiveCampuses,
  matchesCampus,
  buildCampusLockedMessage,
  findPlatformLockedCampusForUser,
  listCampusesWithUsage,
  applyCampusPlatformLock
};

