'use strict';

/**
 * @fileoverview Dịch vụ Dọn dữ liệu phát sinh, Xóa trắng dữ liệu trường & Xóa vĩnh viễn Trường học (`superAdminSchoolPurgeService`).
 *
 * Hỗ trợ 3 chế độ quản trị cấp cao dành riêng cho `platform_lead` (SuperAdmin):
 * 1. `CLEAN_TRANSACTIONS`: Dọn sạch dữ liệu giao dịch/phát sinh chạy thử (điểm danh, hóa đơn, thu-chi, chấm công,
 *    bảng lương, thực đơn, lưu mẫu, nhật ký cũ), GIỮ NGUYÊN Trường, Phân hiệu, Lớp học, Học sinh, Nhân sự & Tài khoản.
 * 2. `WIPE_BLANK`: Xóa trắng toàn bộ dữ liệu trường (xóa cả Học sinh, Lớp học, Nhân sự, Tài khoản GV/PH/KT/HR/Bếp...),
 *    CHỈ GIỮ LẠI vỏ Trường học (`Tenant`), Phân hiệu, Gói bản quyền và Tài khoản Admin trường gốc để bàn giao chạy mới từ số 0.
 * 3. `DELETE_SCHOOL`: Xóa vĩnh viễn Trường học (`Tenant`) cùng 100% dữ liệu & tài khoản thuộc `tenantId` đó khỏi hệ thống.
 *
 * Chốt chặn an toàn bắt buộc:
 * - Xác thực lại mật khẩu hiện tại của SuperAdmin (`bcrypt.compare`);
 * - Đối chiếu chuỗi xác nhận (`Mã trường` hoặc `"XOA TRANG"` khi xóa trắng nhiều trường);
 * - Bắt buộc có `reason` (>= 6 ký tự) và ghi `PlatformAuditLog` bất biến kèm Người làm, Hành động, Thời gian, Địa chỉ IP.
 */

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const Tenant = require('../models/zone1_system/Tenant');
const PlatformAdmin = require('../models/zone1_system/PlatformAdmin');
const PlatformAuditLog = require('../models/zone1_system/PlatformAuditLog');
const { invalidatePlatformDashboardCache } = require('./superAdminControlService');
const {
  User,
  Student,
  Classroom,
  Employee,
  TuitionFee,
  StudentAttendance,
  AttendanceRecord,
  Menu,
  FoodSample,
  TRANSACTIONAL_TENANT_MODELS,
  MASTER_ROSTER_TENANT_MODELS
} = require('./tenantCollectionsRegistry');

const PURGE_MODES = Object.freeze({
  CLEAN_TRANSACTIONS: 'CLEAN_TRANSACTIONS',
  WIPE_BLANK: 'WIPE_BLANK',
  DELETE_SCHOOL: 'DELETE_SCHOOL'
});

const AUDIT_ACTION_BY_MODE = Object.freeze({
  [PURGE_MODES.CLEAN_TRANSACTIONS]: 'CLEAN_SCHOOL_TRANSACTIONS',
  [PURGE_MODES.WIPE_BLANK]: 'WIPE_SCHOOL_BLANK',
  [PURGE_MODES.DELETE_SCHOOL]: 'DELETE_SCHOOL_PERMANENTLY'
});

const httpError = (message, statusCode = 400, extra = {}) =>
  Object.assign(new Error(message), { statusCode, ...extra });

/**
 * Đếm nhanh quy mô dữ liệu hiện có của 1 hoặc nhiều trường trước khi SuperAdmin xác nhận dọn/xóa.
 *
 * @param {string[]} rawSchoolIds - Danh sách `_id` của trường cần xem trước tác động
 * @returns {Promise<Object>}
 */
const previewSchoolPurgeImpact = async (rawSchoolIds = []) => {
  const validIds = [...new Set(rawSchoolIds.map((id) => String(id || '').trim()).filter((id) => mongoose.Types.ObjectId.isValid(id)))]
    .map((id) => new mongoose.Types.ObjectId(id));

  if (validIds.length === 0) {
    throw httpError('Mã định danh trường học không hợp lệ.', 400);
  }

  const tenants = await Tenant.find({ _id: { $in: validIds } })
    .select('_id code name status isDemoTenant subscriptionPlan campuses createdAt')
    .lean();
  if (!tenants.length) {
    throw httpError('Không tìm thấy trường học cần kiểm tra dữ liệu.', 404);
  }

  const scopeFilter = { tenantId: { $in: tenants.map((t) => t._id) } };

  const [
    rootAdminsCount,
    otherUsersCount,
    parentUsersCount,
    employeesCount,
    classroomsCount,
    studentsCount,
    tuitionInvoicesCount,
    studentAttendancesCount,
    staffAttendancesCount,
    menusCount,
    foodSamplesCount
  ] = await Promise.all([
    User.countDocuments({ ...scopeFilter, role: 'admin', campusScope: { $ne: 'campus' } }),
    User.countDocuments({ ...scopeFilter, role: { $ne: 'parent' }, $or: [{ role: { $ne: 'admin' } }, { campusScope: 'campus' }] }),
    User.countDocuments({ ...scopeFilter, role: 'parent' }),
    Employee.countDocuments(scopeFilter),
    Classroom.countDocuments(scopeFilter),
    Student.countDocuments(scopeFilter),
    TuitionFee.countDocuments(scopeFilter),
    StudentAttendance.countDocuments(scopeFilter),
    AttendanceRecord.countDocuments(scopeFilter),
    Menu.countDocuments(scopeFilter),
    FoodSample.countDocuments(scopeFilter)
  ]);

  return {
    schoolCount: tenants.length,
    schools: tenants.map((t) => ({
      _id: t._id,
      code: t.code,
      name: t.name,
      status: t.status,
      isDemoTenant: Boolean(t.isDemoTenant),
      campusCount: Array.isArray(t.campuses) ? t.campuses.length : 1
    })),
    impactCounts: {
      rootAdmins: rootAdminsCount,
      staffAndBranchAccounts: otherUsersCount,
      parentAccounts: parentUsersCount,
      employees: employeesCount,
      classrooms: classroomsCount,
      students: studentsCount,
      tuitionInvoices: tuitionInvoicesCount,
      studentAttendances: studentAttendancesCount,
      staffAttendances: staffAttendancesCount,
      menus: menusCount,
      foodSamples: foodSamplesCount
    }
  };
};

/**
 * Xóa dữ liệu của đúng 1 `tenantObjId` theo chế độ đã chọn (tuyệt đối khóa cứng điều kiện `{ tenantId: tenantObjId }`).
 *
 * @param {import('mongoose').Types.ObjectId} tenantObjId
 * @param {string} mode
 * @returns {Promise<Object>}
 */
const purgeSingleTenantCollections = async (tenantObjId, mode) => {
  if (!(tenantObjId instanceof mongoose.Types.ObjectId) || !mongoose.Types.ObjectId.isValid(tenantObjId)) {
    throw new Error('CRITICAL_GUARD: tenantObjId không hợp lệ khi dọn dữ liệu trường.');
  }
  const strictFilter = Object.freeze({ tenantId: tenantObjId });
  const deletedByGroup = {
    transactions: 0,
    masterRoster: 0,
    usersDeleted: 0,
    preservedAdminUsernames: []
  };
  const breakdown = {};

  // Bước 1: Luôn dọn toàn bộ bảng giao dịch / phát sinh hằng ngày ở cả 3 chế độ
  const txResults = await Promise.all(
    TRANSACTIONAL_TENANT_MODELS.map(async ({ key, model }) => {
      const res = await model.deleteMany(strictFilter);
      const count = Number(res?.deletedCount || 0);
      if (count > 0) breakdown[key] = count;
      return count;
    })
  );
  deletedByGroup.transactions = txResults.reduce((s, n) => s + n, 0);

  if (mode === PURGE_MODES.CLEAN_TRANSACTIONS) {
    return { ...deletedByGroup, breakdown };
  }

  // Bước 2: Chế độ WIPE_BLANK & DELETE_SCHOOL xóa tiếp toàn bộ bảng hồ sơ gốc (HS, Lớp, Nhân sự, Thiết bị, Kho...)
  const masterResults = await Promise.all(
    MASTER_ROSTER_TENANT_MODELS.map(async ({ key, model }) => {
      const res = await model.deleteMany(strictFilter);
      const count = Number(res?.deletedCount || 0);
      if (count > 0) breakdown[key] = count;
      return count;
    })
  );
  deletedByGroup.masterRoster = masterResults.reduce((s, n) => s + n, 0);

  // Bước 3: Xử lý bảng User theo chế độ
  if (mode === PURGE_MODES.WIPE_BLANK) {
    const rootAdmins = await User.find({
      tenantId: tenantObjId,
      role: 'admin',
      campusScope: { $ne: 'campus' }
    })
      .select('_id username')
      .lean();

    const keepIds = rootAdmins.map((a) => a._id);
    deletedByGroup.preservedAdminUsernames = rootAdmins.map((a) => a.username);

    const userDelRes = await User.deleteMany({
      tenantId: tenantObjId,
      ...(keepIds.length > 0 ? { _id: { $nin: keepIds } } : {})
    });
    deletedByGroup.usersDeleted = Number(userDelRes?.deletedCount || 0);
    if (deletedByGroup.usersDeleted > 0) breakdown.users = deletedByGroup.usersDeleted;

    // Thu hồi mọi phiên đăng nhập cũ của trường và reset thông tin chấm công phụ trên tài khoản Admin giữ lại
    if (keepIds.length > 0) {
      await User.updateMany(
        { _id: { $in: keepIds }, tenantId: tenantObjId },
        { $inc: { authVersion: 1 } }
      );
    }
    await Tenant.updateOne({ _id: tenantObjId }, { $inc: { authVersion: 1 } });
  } else if (mode === PURGE_MODES.DELETE_SCHOOL) {
    const userDelRes = await User.deleteMany(strictFilter);
    deletedByGroup.usersDeleted = Number(userDelRes?.deletedCount || 0);
    if (deletedByGroup.usersDeleted > 0) breakdown.users = deletedByGroup.usersDeleted;
    await Tenant.deleteOne({ _id: tenantObjId });
    breakdown.tenantDeleted = 1;
  }

  return { ...deletedByGroup, breakdown };
};

/**
 * Thực thi Dọn dữ liệu / Xóa trắng các trường / Xóa vĩnh viễn 1 trường với xác thực mật khẩu SuperAdmin & ghi Nhật ký IP.
 *
 * @param {Object} params
 * @param {string[]} params.schoolIds - Mảng ID trường cần thực hiện
 * @param {'CLEAN_TRANSACTIONS'|'WIPE_BLANK'|'DELETE_SCHOOL'} params.mode - Chế độ thực hiện
 * @param {string} params.confirmText - Mã trường xác nhận (hoặc `"XOA TRANG"` khi xóa trắng nhiều trường)
 * @param {string} params.reason - Lý do thực hiện (bắt buộc >= 6 ký tự)
 * @param {string} params.superAdminPassword - Mật khẩu hiện tại của SuperAdmin để xác thực chính chủ
 * @param {Object} params.actor - `req.platformAdmin`
 * @param {string} [params.ipAddress=''] - Địa chỉ IP của SuperAdmin
 * @param {string} [params.userAgent=''] - Trình duyệt/thiết bị của SuperAdmin
 * @returns {Promise<Object>}
 */
const executeSchoolPurgeOrDelete = async ({
  schoolIds = [],
  mode,
  confirmText = '',
  reason = '',
  superAdminPassword = '',
  actor,
  ipAddress = '',
  userAgent = ''
}) => {
  if (!Object.values(PURGE_MODES).includes(mode)) {
    throw httpError('Chế độ dọn dữ liệu hoặc xóa trường không hợp lệ.', 422);
  }
  const cleanReason = String(reason || '').trim().slice(0, 400);
  if (cleanReason.length < 6) {
    throw httpError('Vui lòng nhập lý do thực hiện cụ thể (tối thiểu 6 ký tự) để lưu Nhật ký Kiểm toán.', 422);
  }
  if (typeof superAdminPassword !== 'string' || !superAdminPassword) {
    throw httpError('Vui lòng nhập mật khẩu hiện tại của SuperAdmin để xác nhận thao tác nhạy cảm này.', 400);
  }

  if (!actor?._id) {
    throw httpError('Phiên Quản trị Tổng không hợp lệ.', 401);
  }
  const adminDoc = await PlatformAdmin.findById(actor._id);
  if (!adminDoc || adminDoc.status !== 'active') {
    throw httpError('Tài khoản Quản trị Tổng không tồn tại hoặc đã bị khóa.', 401);
  }
  const isPassOk = await bcrypt.compare(superAdminPassword, adminDoc.passwordHash);
  if (!isPassOk) {
    throw httpError('Mật khẩu xác nhận của SuperAdmin không chính xác.', 401);
  }

  const validIds = [...new Set(schoolIds.map((id) => String(id || '').trim()).filter((id) => mongoose.Types.ObjectId.isValid(id)))]
    .map((id) => new mongoose.Types.ObjectId(id));
  if (validIds.length === 0) {
    throw httpError('Vui lòng chọn ít nhất 1 trường học hợp lệ.', 400);
  }
  if (mode === PURGE_MODES.DELETE_SCHOOL && validIds.length > 1) {
    throw httpError('Để an toàn dữ liệu, thao tác XÓA VĨNH VIỄN TRƯỜNG chỉ thực hiện từng trường một kèm nhập đúng Mã trường đó.', 422);
  }

  const tenants = await Tenant.find({ _id: { $in: validIds } }).lean();
  if (tenants.length !== validIds.length) {
    throw httpError('Có trường học không tồn tại hoặc đã bị xóa trước đó. Vui lòng tải lại danh sách.', 404);
  }

  const typedConfirm = String(confirmText || '').trim().toUpperCase();
  if (tenants.length === 1) {
    const expectedCode = String(tenants[0].code || '').trim().toUpperCase();
    if (typedConfirm !== expectedCode) {
      throw httpError(`Mã xác nhận chưa khớp. Vui lòng gõ chính xác mã trường "${expectedCode}".`, 422);
    }
  } else if (typedConfirm !== 'XOA TRANG') {
    throw httpError('Khi dọn/xóa trắng nhiều trường cùng lúc, vui lòng gõ chính xác cụm từ "XOA TRANG" để xác nhận.', 422);
  }

  const actionCode = AUDIT_ACTION_BY_MODE[mode];
  const occurredAt = new Date();
  const perSchoolResults = [];

  for (const tenant of tenants) {
    const stats = await purgeSingleTenantCollections(tenant._id, mode);
    const totalDeletedRecords = stats.transactions + stats.masterRoster + stats.usersDeleted;

    await PlatformAuditLog.create({
      actorId: adminDoc._id,
      actorUsername: adminDoc.username,
      actorFullName: adminDoc.fullName || adminDoc.username,
      ipAddress: String(ipAddress || '').slice(0, 64),
      userAgent: String(userAgent || '').slice(0, 240),
      action: actionCode,
      targetType: 'tenant',
      targetId: String(tenant._id),
      occurredAt,
      details: {
        code: tenant.code,
        name: tenant.name,
        mode,
        reason: cleanReason,
        ipAddress: String(ipAddress || '').slice(0, 64),
        totalDeletedRecords,
        deletedTransactions: stats.transactions,
        deletedMasterRecords: stats.masterRoster,
        deletedUsers: stats.usersDeleted,
        preservedAdmins: stats.preservedAdminUsernames,
        breakdown: stats.breakdown
      }
    });

    perSchoolResults.push({
      schoolId: tenant._id,
      schoolCode: tenant.code,
      schoolName: tenant.name,
      mode,
      totalDeletedRecords,
      ...stats
    });
  }

  invalidatePlatformDashboardCache();

  return {
    mode,
    action: actionCode,
    occurredAt: occurredAt.toISOString(),
    actorUsername: adminDoc.username,
    ipAddress: String(ipAddress || ''),
    schoolCount: perSchoolResults.length,
    totalDeletedRecords: perSchoolResults.reduce((s, r) => s + r.totalDeletedRecords, 0),
    results: perSchoolResults
  };
};

module.exports = {
  PURGE_MODES,
  AUDIT_ACTION_BY_MODE,
  previewSchoolPurgeImpact,
  executeSchoolPurgeOrDelete
};
