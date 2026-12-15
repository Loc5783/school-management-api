'use strict';

/**
 * @fileoverview Dịch vụ đồng bộ tham chiếu chéo & dọn dẹp liên kết an toàn cho Phân vùng 3 (Lớp học & Học sinh).
 *
 * Bảo đảm tính nhất quán dữ liệu phi chuẩn hóa (denormalized fields) và khóa ngoại khi:
 * 1. Đổi tên lớp học (`Classroom.name`) hoặc lưu trữ lớp học (`Classroom.status = 'archived'`).
 * 2. Đổi họ tên học sinh (`Student.fullName`), chuyển lớp (`classroomId`), sửa danh sách phụ huynh (`parents`),
 *    hoặc cho học sinh thôi học / tốt nghiệp / chuyển trường (`withdrawn` / `graduated` / `transferred`).
 */

const mongoose = require('mongoose');
const User = require('../models/zone1_system/User');
const AttendanceDevicePersonMapping = require('../models/zone2_hr/AttendanceDevicePersonMapping');
const BiometricFaceProfile = require('../models/zone2_hr/BiometricFaceProfile');
const StaffReplacement = require('../models/zone2_hr/StaffReplacement');
const HiringNeed = require('../models/zone2_hr/HiringNeed');
const Student = require('../models/zone3_school/Student');
const StudentAttendance = require('../models/zone3_school/StudentAttendance');
const StudentLeaveRequest = require('../models/zone3_school/StudentLeaveRequest');
const StudentProfileChangeRequest = require('../models/zone3_school/StudentProfileChangeRequest');
const PickupRecord = require('../models/zone3_school/PickupRecord');
const PickupOtpChallenge = require('../models/zone3_school/PickupOtpChallenge');
const ClassroomDailyCareReport = require('../models/zone3_school/ClassroomDailyCareReport');
const ClassroomAnnouncement = require('../models/zone3_school/ClassroomAnnouncement');
const AccountingPeriod = require('../models/zone4_finance/AccountingPeriod');
const TuitionFee = require('../models/zone4_finance/TuitionFee');
const FeeSchedule = require('../models/zone4_finance/FeeSchedule');
const Menu = require('../models/zone5_nutrition/Menu');
const ClassMealCancellation = require('../models/zone5_nutrition/ClassMealCancellation');
const { addWorkDays, getWorkDate, startOfWorkDate } = require('../utils/dateHelpers');

const ACTIVE_STUDENT_STATUSES = ['enrolled', 'temporarily_absent', 'pending_admission'];
const OFFICIAL_ENROLLED_STATUSES = new Set(['enrolled', 'temporarily_absent']);
const PARENT_EXIT_GRACE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Chuyển đổi kỳ thu học phí `MM-YYYY` (hoặc `YYYY-MM`) về mã tháng kế toán chuẩn `YYYY-MM`.
 * @param {string} periodStr
 * @param {string} [monthStr]
 * @returns {string}
 */
const toAccountingMonthKey = (periodStr, monthStr = '') => {
  if (typeof monthStr === 'string' && /^\d{4}-\d{2}$/.test(monthStr.trim())) {
    return monthStr.trim();
  }
  const cleanPeriod = String(periodStr || '').trim();
  const mmYyyy = /^(\d{2})-(\d{4})$/.exec(cleanPeriod);
  if (mmYyyy) return `${mmYyyy[2]}-${mmYyyy[1]}`;
  if (/^\d{4}-\d{2}$/.test(cleanPeriod)) return cleanPeriod;
  return '';
};

/**
 * Thực thi tuần tự các tác vụ DB khi đang ở trong MongoDB Transaction `session`
 * (tránh lỗi xung đột transaction number song song trên một session), hoặc chạy song song khi không có `session`.
 */
const runCascadeTasks = async (taskFns, session = null) => {
  if (session) {
    for (const fn of taskFns) {
      await fn();
    }
    return;
  }
  await Promise.all(taskFns.map((fn) => fn()));
};

/**
 * Lan truyền tên lớp mới sang các bản ghi nghiệp vụ đang mở hoặc gắn với lớp đó.
 */
const cascadeClassroomRename = async ({ classroomId, newClassName, tenantFilter = {}, session = null }) => {
  const cleanName = String(newClassName || '').trim();
  if (!classroomId || !cleanName) return;
  const sessionOpt = session ? { session } : undefined;
  const today = getWorkDate();

  await runCascadeTasks([
    () => Student.updateMany({ ...tenantFilter, classroomId }, { $set: { className: cleanName } }, sessionOpt),
    () => StudentAttendance.updateMany({ ...tenantFilter, classroomId }, { $set: { className: cleanName } }, sessionOpt),
    () => TuitionFee.updateMany(
      { ...tenantFilter, classroomId, status: { $in: ['unpaid', 'partial'] } },
      { $set: { className: cleanName } },
      sessionOpt
    ),
    () => FeeSchedule.updateMany({ ...tenantFilter, classroomId }, { $set: { classroomName: cleanName } }, sessionOpt),
    () => Menu.updateMany(
      { ...tenantFilter, classroomId, status: { $ne: 'archived' } },
      { $set: { className: cleanName } },
      sessionOpt
    ),
    () => Menu.updateMany(
      { ...tenantFilter, 'allergyWarnings.classroomId': classroomId, status: { $ne: 'archived' } },
      { $set: { 'allergyWarnings.$[elem].className': cleanName } },
      { ...(sessionOpt || {}), arrayFilters: [{ 'elem.classroomId': classroomId }] }
    ),
    () => PickupRecord.updateMany(
      { ...tenantFilter, classroomId, status: 'scheduled', pickupDate: { $gte: today } },
      { $set: { className: cleanName } },
      sessionOpt
    ),
    () => StudentLeaveRequest.updateMany(
      { ...tenantFilter, classroomId, status: 'pending' },
      { $set: { className: cleanName } },
      sessionOpt
    ),
    () => StudentProfileChangeRequest.updateMany(
      { ...tenantFilter, classroomId, status: 'pending' },
      { $set: { className: cleanName } },
      sessionOpt
    ),
    () => ClassroomDailyCareReport.updateMany({ ...tenantFilter, classroomId }, { $set: { className: cleanName } }, sessionOpt),
    () => ClassroomAnnouncement.updateMany({ ...tenantFilter, classroomId }, { $set: { className: cleanName } }, sessionOpt),
    () => HiringNeed.updateMany({ ...tenantFilter, classroomId, status: 'open' }, { $set: { classroomName: cleanName } }, sessionOpt)
  ], session);
};

/**
 * Dọn dẹp các lịch phân công thay thế, lịch đón chờ, đơn nghỉ chờ, thực đơn nháp/tương lai,
 * phiếu báo cắt suất tương lai, yêu cầu tuyển dụng mở và tăng assignmentVersion giáo viên khi lưu trữ lớp học.
 *
 * @param {object} params
 * @param {import('mongoose').Types.ObjectId|string} params.classroomId
 * @param {Array<import('mongoose').Types.ObjectId|string>} [params.removedTeacherIds]
 * @param {object} [params.tenantFilter]
 * @param {import('mongoose').ClientSession|null} [params.session]
 */
const cleanupOnClassroomArchive = async ({
  classroomId,
  removedTeacherIds = [],
  tenantFilter = {},
  session = null
}) => {
  if (!classroomId) return;
  const sessionOpt = session ? { session } : undefined;
  const todayKey = getWorkDate();
  const todayEnd = new Date(startOfWorkDate(addWorkDays(todayKey, 1)).getTime() - 1);
  const now = new Date();

  const uniqueTeacherIds = [...new Set(
    (Array.isArray(removedTeacherIds) ? removedTeacherIds : [])
      .map((tid) => String(tid || '').trim())
      .filter((tid) => tid && mongoose.isValidObjectId(tid))
  )];

  const tasks = [
    () => StaffReplacement.updateMany(
      { ...tenantFilter, classroomId, status: 'active', date: { $gte: todayKey } },
      { $set: { status: 'cancelled' } },
      sessionOpt
    ),
    () => PickupRecord.updateMany(
      { ...tenantFilter, classroomId, status: 'scheduled', pickupDate: { $gte: todayKey } },
      { $set: { status: 'cancelled', cancelledAt: now, cancellationReason: 'Lớp học đã chuyển sang lưu trữ' } },
      sessionOpt
    ),
    () => StudentLeaveRequest.updateMany(
      { ...tenantFilter, classroomId, status: 'pending' },
      { $set: { status: 'rejected', reviewNote: 'Lớp học đã chuyển sang lưu trữ', reviewedAt: now } },
      sessionOpt
    ),
    () => Menu.updateMany(
      {
        ...tenantFilter,
        classroomId,
        $or: [
          { status: { $in: ['draft', 'pending_approval'] } },
          { status: 'published', startDate: { $gt: todayEnd } }
        ]
      },
      { $set: { status: 'archived' } },
      sessionOpt
    ),
    () => ClassMealCancellation.updateMany(
      {
        ...tenantFilter,
        classroomId,
        targetDateKey: { $gte: todayKey },
        status: { $in: ['pending_approval', 'approved'] }
      },
      {
        $set: {
          status: 'cancelled',
          reviewNote: 'Lớp học đã chuyển sang lưu trữ',
          reviewedAt: now
        }
      },
      sessionOpt
    ),
    () => HiringNeed.updateMany(
      { ...tenantFilter, classroomId, status: 'open' },
      { $set: { status: 'closed', closedReason: 'Lớp học đã chuyển sang lưu trữ' } },
      sessionOpt
    )
  ];

  if (uniqueTeacherIds.length > 0) {
    tasks.push(() => User.updateMany(
      { ...tenantFilter, _id: { $in: uniqueTeacherIds } },
      { $inc: { assignmentVersion: 1 } },
      sessionOpt
    ));
  }

  await runCascadeTasks(tasks, session);
};

/**
 * Lan truyền họ tên mới của học sinh sang các bản ghi nghiệp vụ đang mở.
 */
const cascadeStudentRename = async ({ studentId, newFullName, tenantFilter = {}, session = null }) => {
  const cleanName = String(newFullName || '').trim();
  if (!studentId || !cleanName) return;
  const sessionOpt = session ? { session } : undefined;
  const today = getWorkDate();

  await runCascadeTasks([
    () => TuitionFee.updateMany(
      { ...tenantFilter, studentId, status: { $in: ['unpaid', 'partial'] } },
      { $set: { studentName: cleanName } },
      sessionOpt
    ),
    () => PickupRecord.updateMany(
      { ...tenantFilter, studentId, status: 'scheduled', pickupDate: { $gte: today } },
      { $set: { studentName: cleanName } },
      sessionOpt
    ),
    () => PickupOtpChallenge.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { studentName: cleanName } },
      sessionOpt
    ),
    () => StudentLeaveRequest.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { studentName: cleanName } },
      sessionOpt
    ),
    () => StudentProfileChangeRequest.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { studentName: cleanName } },
      sessionOpt
    ),
    () => Menu.updateMany(
      { ...tenantFilter, 'allergyWarnings.studentId': studentId, status: { $ne: 'archived' } },
      { $set: { 'allergyWarnings.$[elem].studentName': cleanName } },
      { ...(sessionOpt || {}), arrayFilters: [{ 'elem.studentId': studentId }] }
    ),
    () => AttendanceDevicePersonMapping.updateMany(
      { ...tenantFilter, subjectType: 'STUDENT', $or: [{ studentId }, { subjectId: studentId }] },
      { $set: { 'metadata.displayName': cleanName } },
      sessionOpt
    )
  ], session);
};

/**
 * Đồng bộ lớp học mới sang các phiếu đón chờ, đơn xin nghỉ chờ, yêu cầu sửa hồ sơ đang mở,
 * rút học sinh khỏi phiếu cắt suất tương lai của lớp cũ, và chỉ cập nhật lớp trên hóa đơn chưa thu
 * (`status: 'unpaid', paidAmount: 0`) thuộc kỳ kế toán đang mở.
 *
 * // NOTE: Tuyệt đối không ghi đè `classroomId` trên hóa đơn đã thu một phần (`paidAmount > 0` / `partial`)
 * // hoặc thuộc tháng `AccountingPeriod` đã khóa sổ (`status: 'closed'`).
 */
const cascadeStudentClassroomChange = async ({
  studentId,
  fromClassroomId = null,
  toClassroomId,
  toClassName,
  tenantFilter = {},
  session = null
}) => {
  if (!studentId || !toClassroomId) return;
  const sessionOpt = session ? { session } : undefined;
  const todayKey = getWorkDate();
  const cleanName = String(toClassName || '').trim();
  const oldClassCondition = fromClassroomId ? fromClassroomId : { $ne: toClassroomId };

  // Bước 1: Cập nhật các phiếu chờ sang lớp mới & gỡ học sinh khỏi danh sách cắt suất ăn chọn lẻ của lớp cũ
  await runCascadeTasks([
    () => PickupRecord.updateMany(
      { ...tenantFilter, studentId, status: 'scheduled', pickupDate: { $gte: todayKey } },
      { $set: { classroomId: toClassroomId, className: cleanName } },
      sessionOpt
    ),
    () => PickupOtpChallenge.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { classroomId: toClassroomId, className: cleanName } },
      sessionOpt
    ),
    () => StudentLeaveRequest.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { classroomId: toClassroomId, className: cleanName } },
      sessionOpt
    ),
    () => StudentProfileChangeRequest.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { classroomId: toClassroomId, className: cleanName } },
      sessionOpt
    ),
    () => ClassMealCancellation.updateMany(
      {
        ...tenantFilter,
        classroomId: oldClassCondition,
        targetDateKey: { $gte: todayKey },
        scope: 'selected_students',
        studentIds: studentId,
        status: { $in: ['pending_approval', 'approved'] }
      },
      { $pull: { studentIds: studentId } },
      sessionOpt
    )
  ], session);

  await ClassMealCancellation.updateMany(
    {
      ...tenantFilter,
      classroomId: oldClassCondition,
      targetDateKey: { $gte: todayKey },
      scope: 'selected_students',
      status: { $in: ['pending_approval', 'approved'] },
      studentIds: { $size: 0 }
    },
    {
      $set: {
        status: 'cancelled',
        reviewNote: 'Danh sách học sinh báo cắt suất đã trống sau khi học sinh chuyển lớp',
        reviewedAt: new Date()
      }
    },
    sessionOpt
  );

  // Bước 2: Chỉ cập nhật classroomId cho hóa đơn hoàn toàn chưa thu (status: 'unpaid', paidAmount: 0) ở kỳ đang mở
  const unpaidInvoices = await TuitionFee.find({
    ...tenantFilter,
    studentId,
    status: 'unpaid',
    $or: [{ paidAmount: 0 }, { paidAmount: { $exists: false } }]
  })
    .select('_id period month')
    .session(session || null)
    .lean();

  if (unpaidInvoices.length > 0) {
    const candidateMonths = [...new Set(
      unpaidInvoices
        .map((inv) => toAccountingMonthKey(inv.period, inv.month))
        .filter(Boolean)
    )];
    const closedPeriods = candidateMonths.length > 0
      ? await AccountingPeriod.find({
          ...tenantFilter,
          month: { $in: candidateMonths },
          status: 'closed'
        })
          .select('month')
          .session(session || null)
          .lean()
      : [];
    const closedMonthSet = new Set(closedPeriods.map((p) => p.month));
    const updatableIds = unpaidInvoices
      .filter((inv) => !closedMonthSet.has(toAccountingMonthKey(inv.period, inv.month)))
      .map((inv) => inv._id);

    if (updatableIds.length > 0) {
      await TuitionFee.updateMany(
        {
          ...tenantFilter,
          _id: { $in: updatableIds },
          status: 'unpaid',
          $or: [{ paidAmount: 0 }, { paidAmount: { $exists: false } }]
        },
        { $set: { classroomId: toClassroomId, className: cleanName } },
        sessionOpt
      );
    }
  }
};

/**
 * Khi học sinh thôi học / chuyển trường / tốt nghiệp:
 * - Tắt `isActive` của người được ủy quyền đón (`authorizedPickers`).
 * - Vô hiệu hóa ánh xạ máy chấm công & thu hồi `BiometricFaceProfile`.
 * - Đóng các phiếu chờ, đơn nghỉ phép đã duyệt trong tương lai và rút khỏi phiếu báo cắt suất tương lai.
 * - Điều chỉnh vòng đời tài khoản Phụ huynh (khóa ngay nếu hủy từ hồ sơ nháp không phát sinh thu/nợ,
 *   hoặc cấp hạn ân hạn 30 ngày tra cứu tất toán học phí nếu từng học chính thức).
 */
const cleanupOnStudentExit = async ({
  studentId,
  fromStatus = '',
  tenantFilter = {},
  session = null
}) => {
  if (!studentId) return;
  const sessionOpt = session ? { session } : undefined;
  const todayKey = getWorkDate();
  const todayEnd = new Date(startOfWorkDate(addWorkDays(todayKey, 1)).getTime() - 1);
  const now = new Date();

  // Bước 1: Dọn dẹp thiết bị sinh trắc, người đón, lịch đón, đơn nghỉ phép & phiếu cắt suất ăn tương lai
  await runCascadeTasks([
    () => Student.updateOne(
      { _id: studentId, ...tenantFilter, 'authorizedPickers.0': { $exists: true } },
      { $set: { 'authorizedPickers.$[].isActive': false } },
      sessionOpt
    ),
    () => AttendanceDevicePersonMapping.updateMany(
      {
        ...tenantFilter,
        subjectType: 'STUDENT',
        $or: [{ studentId }, { subjectId: studentId }],
        active: true
      },
      { $set: { active: false } },
      sessionOpt
    ),
    () => (BiometricFaceProfile
      ? BiometricFaceProfile.deleteMany(
          {
            ...tenantFilter,
            $or: [
              { subjectType: 'STUDENT', subjectId: studentId },
              { personType: 'student', personId: studentId }
            ]
          },
          sessionOpt
        )
      : Promise.resolve()),
    () => PickupRecord.updateMany(
      { ...tenantFilter, studentId, status: 'scheduled', pickupDate: { $gte: todayKey } },
      { $set: { status: 'cancelled', cancelledAt: now, cancellationReason: 'Học sinh đã thôi học / rời trường' } },
      sessionOpt
    ),
    () => PickupOtpChallenge.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { status: 'expired' } },
      sessionOpt
    ),
    () => StudentLeaveRequest.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { status: 'rejected', reviewNote: 'Học sinh đã thôi học / rời trường', reviewedAt: now } },
      sessionOpt
    ),
    () => StudentLeaveRequest.updateMany(
      {
        ...tenantFilter,
        studentId,
        status: 'approved',
        $or: [
          { startDate: { $type: 'string', $gt: todayKey } },
          { startDate: { $type: 'date', $gt: todayEnd } }
        ]
      },
      { $set: { status: 'cancelled', reviewNote: 'Học sinh đã thôi học / rời trường', reviewedAt: now } },
      sessionOpt
    ),
    () => StudentProfileChangeRequest.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { status: 'cancelled', reviewNote: 'Học sinh đã thôi học / rời trường', reviewedAt: now } },
      sessionOpt
    ),
    () => ClassMealCancellation.updateMany(
      {
        ...tenantFilter,
        targetDateKey: { $gte: todayKey },
        scope: 'selected_students',
        studentIds: studentId,
        status: { $in: ['pending_approval', 'approved'] }
      },
      { $pull: { studentIds: studentId } },
      sessionOpt
    )
  ], session);

  await ClassMealCancellation.updateMany(
    {
      ...tenantFilter,
      targetDateKey: { $gte: todayKey },
      scope: 'selected_students',
      status: { $in: ['pending_approval', 'approved'] },
      studentIds: { $size: 0 }
    },
    {
      $set: {
        status: 'cancelled',
        reviewNote: 'Danh sách học sinh báo cắt suất đã trống sau khi học sinh rời trường',
        reviewedAt: now
      }
    },
    sessionOpt
  );

  // Bước 2: Cập nhật vòng đời tài khoản Phụ huynh khi toàn bộ các con liên kết đều đã ngừng theo học
  const linkedParents = await User.find({
    ...tenantFilter,
    role: 'parent',
    'parentInfo.studentIds': studentId
  })
    .select('_id status accessEndsAt parentInfo.studentIds')
    .session(session || null)
    .lean();

  if (linkedParents.length > 0) {
    const allChildIdStrings = [...new Set(
      linkedParents.flatMap((p) => (p.parentInfo?.studentIds || []).map((sid) => String(sid))).filter(Boolean)
    )];
    const allChildren = allChildIdStrings.length > 0
      ? await Student.find({ ...tenantFilter, _id: { $in: allChildIdStrings } })
          .select('_id status statusHistory')
          .session(session || null)
          .lean()
      : [];
    const childById = new Map(allChildren.map((c) => [String(c._id), c]));

    const feeStudents = allChildIdStrings.length > 0
      ? await TuitionFee.distinct('studentId', {
          ...tenantFilter,
          studentId: { $in: allChildIdStrings },
          status: { $ne: 'cancelled' },
          $or: [{ paidAmount: { $gt: 0 } }, { totalAmount: { $gt: 0 } }]
        }).session(session || null)
      : [];
    const hasFeeStudentSet = new Set(feeStudents.map((sid) => String(sid)));

    const wasEverOfficiallyEnrolled = (childDoc) => {
      if (!childDoc) return false;
      if (String(childDoc._id) === String(studentId) && fromStatus) {
        if (OFFICIAL_ENROLLED_STATUSES.has(fromStatus)) return true;
      }
      if (OFFICIAL_ENROLLED_STATUSES.has(childDoc.status)) return true;
      return (childDoc.statusHistory || []).some(
        (h) => OFFICIAL_ENROLLED_STATUSES.has(h?.fromStatus) || OFFICIAL_ENROLLED_STATUSES.has(h?.toStatus)
      );
    };

    const parentsToDeactivate = [];
    const parentsToSetGrace = [];

    for (const parent of linkedParents) {
      const childIds = (parent.parentInfo?.studentIds || []).map((sid) => String(sid));
      const hasAnyActiveChild = childIds.some((cid) => {
        if (cid === String(studentId)) return false;
        const cDoc = childById.get(cid);
        return cDoc && ACTIVE_STUDENT_STATUSES.includes(cDoc.status);
      });
      if (hasAnyActiveChild) continue;

      const anyOfficialChild = childIds.some((cid) => wasEverOfficiallyEnrolled(childById.get(cid)));
      const anyInvoiceIssued = childIds.some((cid) => hasFeeStudentSet.has(cid));

      if (!anyOfficialChild && !anyInvoiceIssued) {
        parentsToDeactivate.push(parent._id);
      } else if (!parent.accessEndsAt) {
        parentsToSetGrace.push(parent._id);
      }
    }

    if (parentsToDeactivate.length > 0) {
      await User.updateMany(
        { ...tenantFilter, _id: { $in: parentsToDeactivate }, role: 'parent' },
        {
          $set: { status: 'inactive' },
          $inc: { authVersion: 1 }
        },
        sessionOpt
      );
    }

    if (parentsToSetGrace.length > 0) {
      const graceEndDate = new Date(now.getTime() + PARENT_EXIT_GRACE_MS);
      await User.updateMany(
        { ...tenantFilter, _id: { $in: parentsToSetGrace }, role: 'parent', accessEndsAt: null },
        { $set: { accessEndsAt: graceEndDate } },
        sessionOpt
      );
    }
  }
};

/**
 * Gỡ quyền truy cập con khỏi tài khoản `User` của phụ huynh cũ khi nhà trường đổi/xóa SĐT hoặc Email phụ huynh trên hồ sơ học sinh.
 */
const unlinkRemovedParentsFromStudent = async ({ studentDoc, tenantFilter = {}, session = null }) => {
  if (!studentDoc?._id) return;
  const sessionOpt = session ? { session } : undefined;
  const currentParents = Array.isArray(studentDoc.parents) ? studentDoc.parents : [];

  const activePhones = new Set(
    currentParents.map((p) => String(p?.phone || '').replace(/\D/g, '')).filter(Boolean)
  );
  const activeEmails = new Set(
    currentParents.map((p) => String(p?.email || '').trim().toLowerCase()).filter(Boolean)
  );
  const activeUserIds = new Set(
    currentParents.map((p) => (p?.userId ? String(p.userId) : '')).filter(Boolean)
  );

  const linkedParentAccounts = await User.find({
    ...tenantFilter,
    role: 'parent',
    'parentInfo.studentIds': studentDoc._id
  })
    .select('_id username profile.phone profile.email')
    .session(session || null)
    .lean();

  const staleParentIds = linkedParentAccounts
    .filter((acc) => {
      if (activeUserIds.has(String(acc._id))) return false;
      const accPhone = String(acc.profile?.phone || acc.username || '').replace(/\D/g, '');
      const accEmail = String(acc.profile?.email || acc.username || '').trim().toLowerCase();
      if (accPhone && activePhones.has(accPhone)) return false;
      if (accEmail && activeEmails.has(accEmail)) return false;
      return true;
    })
    .map((acc) => acc._id);

  if (staleParentIds.length > 0) {
    await User.updateMany(
      { _id: { $in: staleParentIds }, ...tenantFilter },
      {
        $pull: { 'parentInfo.studentIds': studentDoc._id },
        $inc: { authVersion: 1 }
      },
      sessionOpt
    );
  }
};

module.exports = {
  cascadeClassroomRename,
  cleanupOnClassroomArchive,
  cascadeStudentRename,
  cascadeStudentClassroomChange,
  cleanupOnStudentExit,
  unlinkRemovedParentsFromStudent
};

