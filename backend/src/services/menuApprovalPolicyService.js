'use strict';

/**
 * @fileoverview [P1-4] Chính sách kiểm soát tự phê duyệt thực đơn ("nguyên tắc 4 mắt")
 * và nhắc việc tự động khi tuần hiện tại hoặc tuần kế tiếp chưa có thực đơn được phê duyệt công bố.
 *
 * Quy tắc nghiệp vụ đã chốt (A4):
 * 1. Bếp trưởng (`chef`), Phó Hiệu trưởng (`vice_principal`) và Quản lý chuyên môn (`teacher` supervisor)
 *    TUYỆT ĐỐI KHÔNG được tự phê duyệt thực đơn do chính mình lập (HTTP 403).
 * 2. Chỉ Hiệu trưởng toàn trường (`principal` không phải `vice_principal`) hoặc Quản trị trường (`admin`)
 *    tại trường nhỏ 1 cấp lãnh đạo mới được phép tự duyệt thực đơn của mình, NHƯNG bắt buộc nhập lý do
 *    giải trình >= 20 ký tự (HTTP 422 nếu thiếu) và ghi nhận `AuditLog` (`MENU_SELF_APPROVED_WITH_REASON`).
 * 3. Tự động kiểm tra các lớp đang có học sinh theo học để nhắc việc khi tuần hiện tại hoặc tuần sau
 *    chưa có thực đơn trạng thái `published`.
 */

const AuditLog = require('../models/zone1_system/AuditLog');
const Employee = require('../models/zone2_hr/Employee');
const Student = require('../models/zone3_school/Student');
const Menu = require('../models/zone5_nutrition/Menu');
const { getWorkDate, startOfWorkDate, addWorkDays } = require('../utils/dateHelpers');

const MIN_SELF_APPROVAL_REASON_LENGTH = 20;

/**
 * Tính ngày Thứ Hai (`YYYY-MM-DD`) của tuần chứa `dateKey` (`YYYY-MM-DD`).
 * @param {string} dateKey
 * @returns {string}
 */
function getMondayDateKey(dateKey) {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  const utc = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
  const dow = utc.getUTCDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  return addWorkDays(dateKey, diffToMonday);
}

/**
 * Định dạng ngắn `DD/MM` từ `YYYY-MM-DD`.
 * @param {string} dateKey
 * @returns {string}
 */
function formatDayMonthVi(dateKey) {
  const parts = String(dateKey || '').split('-');
  if (parts.length !== 3) return String(dateKey || '');
  return `${parts[2]}/${parts[1]}`;
}

/**
 * Xác định người dùng hiện tại có thuộc diện Lãnh đạo cao nhất được phép tự duyệt kèm giải trình hay không.
 * @param {object} user
 * @param {object} [tenantFilter]
 * @returns {Promise<{ canSelfApproveWithReason: boolean, effectivePosition: string }>}
 */
async function resolveActorMenuSelfApprovalEligibility(user, tenantFilter = {}) {
  if (!user || process.env.MENU_REQUIRE_SEPARATE_APPROVER === 'true') {
    return { canSelfApproveWithReason: false, effectivePosition: '' };
  }
  if (user.role === 'admin') {
    return { canSelfApproveWithReason: true, effectivePosition: 'admin' };
  }
  if (user.role === 'principal') {
    const linkedEmp = await Employee.findOne({ userId: user._id, ...tenantFilter })
      .select('position')
      .lean();
    const effectivePosition =
      linkedEmp?.position || user.position || user.employeeInfo?.position || 'principal';
    if (effectivePosition === 'vice_principal') {
      return { canSelfApproveWithReason: false, effectivePosition: 'vice_principal' };
    }
    return { canSelfApproveWithReason: true, effectivePosition: 'principal' };
  }
  return { canSelfApproveWithReason: false, effectivePosition: user.employeeInfo?.position || '' };
}

/**
 * Kiểm tra điều kiện tự phê duyệt thực đơn trên một bản ghi `Menu`.
 * @param {object} params
 * @param {object} params.user
 * @param {{ canSelfApproveWithReason: boolean }} params.eligibility
 * @param {object} params.menu
 * @param {string} [params.approvalNote]
 * @returns {{ allowed: boolean, isSelfApproval: boolean, statusCode?: number, code?: string, message?: string }}
 */
function validateMenuSelfApproval({ user, eligibility, menu, approvalNote = '' }) {
  const isSelfApproval = Boolean(
    menu?.createdBy && user?._id && String(menu.createdBy) === String(user._id)
  );
  if (!isSelfApproval) {
    return { allowed: true, isSelfApproval: false };
  }
  if (!eligibility?.canSelfApproveWithReason) {
    return {
      allowed: false,
      isSelfApproval: true,
      statusCode: 403,
      code: 'MENU_SELF_APPROVAL_FORBIDDEN',
      message:
        'Người lập thực đơn không thể tự phê duyệt thực đơn của chính mình (nguyên tắc 4 mắt: cần cấp lãnh đạo độc lập phê duyệt).'
    };
  }
  const cleanReason = String(approvalNote || '').trim();
  if (cleanReason.length < MIN_SELF_APPROVAL_REASON_LENGTH) {
    return {
      allowed: false,
      isSelfApproval: true,
      statusCode: 422,
      code: 'MENU_SELF_APPROVAL_REASON_REQUIRED',
      message: `Trường hợp Hiệu trưởng / Quản trị trường kiêm nhiệm tự phê duyệt thực đơn do chính mình lập, bắt buộc nhập lý do giải trình tối thiểu ${MIN_SELF_APPROVAL_REASON_LENGTH} ký tự để ghi Nhật ký Kiểm toán.`
    };
  }
  return { allowed: true, isSelfApproval: true };
}

/**
 * Ghi nhận Nhật ký Kiểm toán bắt buộc khi Hiệu trưởng / Admin tự duyệt thực đơn kèm lý do giải trình.
 * @param {object} params
 */
async function recordMenuSelfApprovalAudit({ req, menu, approvalNote, siblingCount = 0 }) {
  if (!req?.user?._id || !menu?._id) return;
  const tenantId = req.tenantId || req.user.tenantId || menu.tenantId || undefined;
  await AuditLog.create({
    ...(tenantId ? { tenantId } : {}),
    actorId: req.user._id,
    actorUsername: req.user.username || 'principal',
    actorName: req.user.profile?.fullName || req.user.username || '',
    actorRole: req.user.role || '',
    action: 'MENU_SELF_APPROVED_WITH_REASON',
    targetType: 'Menu',
    targetId: menu._id,
    reason: String(approvalNote || '').trim().slice(0, 500),
    after: {
      menuId: String(menu._id),
      weekNumber: menu.weekNumber,
      className: menu.className || '',
      sharedSiblingCount: siblingCount,
      selfApprovalReason: String(approvalNote || '').trim().slice(0, 500)
    }
  });
}

/**
 * Tính danh sách cảnh báo / nhắc việc khi tuần hiện tại hoặc tuần kế tiếp chưa có thực đơn `published`.
 * Chỉ tính trên các lớp thực sự đang có học sinh theo học (`enrolled` > 0).
 *
 * @param {object} params
 * @param {object} params.tenantFilter
 * @param {Array<string|object>|null} [params.classroomIds]
 * @param {Date} [params.now]
 * @returns {Promise<Array<object>>}
 */
async function computeMenuScheduleReminders({ tenantFilter = {}, classroomIds = null, now = new Date() }) {
  const studentFilter = {
    ...tenantFilter,
    status: 'enrolled',
    classroomId: classroomIds ? { $in: classroomIds } : { $ne: null }
  };
  const enrolledClassIds = (await Student.distinct('classroomId', studentFilter))
    .filter(Boolean)
    .map(String);
  if (enrolledClassIds.length === 0) return [];

  const todayKey = getWorkDate(now);
  const thisMondayKey = getMondayDateKey(todayKey);
  const nextMondayKey = addWorkDays(thisMondayKey, 7);

  const menus = await Menu.find({
    ...tenantFilter,
    classroomId: { $in: enrolledClassIds },
    startDate: {
      $gte: startOfWorkDate(thisMondayKey),
      $lt: startOfWorkDate(addWorkDays(nextMondayKey, 2))
    },
    status: { $in: ['published', 'pending_approval', 'draft'] }
  })
    .select('classroomId startDate status')
    .lean();

  const buildWeekStatus = (mondayKey, scopeCode, isCurrentWeek) => {
    const fridayKey = addWorkDays(mondayKey, 4);
    const rangeLabel = `${formatDayMonthVi(mondayKey)}–${formatDayMonthVi(fridayKey)}`;
    const weekMenus = menus.filter((m) => m.startDate && getWorkDate(m.startDate) === mondayKey);
    const publishedSet = new Set(
      weekMenus.filter((m) => m.status === 'published').map((m) => String(m.classroomId))
    );
    const pendingSet = new Set(
      weekMenus.filter((m) => m.status === 'pending_approval').map((m) => String(m.classroomId))
    );
    const draftSet = new Set(
      weekMenus.filter((m) => m.status === 'draft').map((m) => String(m.classroomId))
    );
    const unapprovedClassesCount = enrolledClassIds.filter((cid) => !publishedSet.has(cid)).length;
    if (unapprovedClassesCount === 0) return null;

    const pendingCount = [...pendingSet].filter((cid) => !publishedSet.has(cid)).length;
    const draftCount = [...draftSet].filter((cid) => !publishedSet.has(cid) && !pendingSet.has(cid)).length;
    const notCreatedCount = Math.max(0, unapprovedClassesCount - pendingCount - draftCount);

    const detailParts = [];
    if (pendingCount > 0) detailParts.push(`${pendingCount} lớp đang chờ phê duyệt`);
    if (draftCount > 0) detailParts.push(`${draftCount} lớp đang lưu nháp`);
    if (notCreatedCount > 0) detailParts.push(`${notCreatedCount} lớp chưa lập thực đơn`);

    return {
      key: scopeCode,
      severity: isCurrentWeek ? 'urgent' : 'warning',
      weekStart: mondayKey,
      weekEnd: fridayKey,
      rangeLabel,
      totalEnrolledClasses: enrolledClassIds.length,
      publishedClassesCount: publishedSet.size,
      unapprovedClassesCount,
      pendingApprovalClassesCount: pendingCount,
      draftClassesCount: draftCount,
      notCreatedClassesCount: notCreatedCount,
      title: isCurrentWeek
        ? `Tuần hiện tại (${rangeLabel}) chưa hoàn tất phê duyệt thực đơn bán trú`
        : `Nhắc việc: Tuần tới (${rangeLabel}) chưa có đủ thực đơn được phê duyệt`,
      message: `Còn ${unapprovedClassesCount}/${enrolledClassIds.length} lớp có học sinh chưa có thực đơn công bố (${detailParts.join(', ')}).`
    };
  };

  return [
    buildWeekStatus(thisMondayKey, 'current_week_unapproved', true),
    buildWeekStatus(nextMondayKey, 'next_week_unapproved', false)
  ].filter(Boolean);
}

module.exports = {
  MIN_SELF_APPROVAL_REASON_LENGTH,
  resolveActorMenuSelfApprovalEligibility,
  validateMenuSelfApproval,
  recordMenuSelfApprovalAudit,
  computeMenuScheduleReminders
};
