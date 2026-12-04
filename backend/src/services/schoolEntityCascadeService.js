'use strict';

/**
 * @fileoverview Dịch vụ đồng bộ tham chiếu chéo & dọn dẹp liên kết an toàn cho Phân vùng 3 (Lớp học & Học sinh).
 *
 * Bảo đảm tính nhất quán dữ liệu phi chuẩn hóa (denormalized fields) và khóa ngoại khi:
 * 1. Đổi tên lớp học (`Classroom.name`) hoặc lưu trữ lớp học (`Classroom.status = 'archived'`).
 * 2. Đổi họ tên học sinh (`Student.fullName`), chuyển lớp (`classroomId`), sửa danh sách phụ huynh (`parents`),
 *    hoặc cho học sinh thôi học / tốt nghiệp / chuyển trường (`withdrawn` / `graduated` / `transferred`).
 */

const User = require('../models/zone1_system/User');
const AttendanceDevicePersonMapping = require('../models/zone2_hr/AttendanceDevicePersonMapping');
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
const TuitionFee = require('../models/zone4_finance/TuitionFee');
const FeeSchedule = require('../models/zone4_finance/FeeSchedule');
const Menu = require('../models/zone5_nutrition/Menu');
const { getWorkDate } = require('../utils/dateHelpers');

/**
 * Lan truyền tên lớp mới sang các bản ghi nghiệp vụ đang mở hoặc gắn với lớp đó.
 */
const cascadeClassroomRename = async ({ classroomId, newClassName, tenantFilter = {}, session = null }) => {
  const cleanName = String(newClassName || '').trim();
  if (!classroomId || !cleanName) return;
  const sessionOpt = session ? { session } : undefined;
  const today = getWorkDate();

  await Promise.all([
    Student.updateMany({ ...tenantFilter, classroomId }, { $set: { className: cleanName } }, sessionOpt),
    StudentAttendance.updateMany({ ...tenantFilter, classroomId }, { $set: { className: cleanName } }, sessionOpt),
    TuitionFee.updateMany(
      { ...tenantFilter, classroomId, status: { $in: ['unpaid', 'partial'] } },
      { $set: { className: cleanName } },
      sessionOpt
    ),
    FeeSchedule.updateMany({ ...tenantFilter, classroomId }, { $set: { classroomName: cleanName } }, sessionOpt),
    Menu.updateMany(
      { ...tenantFilter, classroomId, status: { $ne: 'archived' } },
      { $set: { className: cleanName } },
      sessionOpt
    ),
    Menu.updateMany(
      { ...tenantFilter, 'allergyWarnings.classroomId': classroomId, status: { $ne: 'archived' } },
      { $set: { 'allergyWarnings.$[elem].className': cleanName } },
      { ...(sessionOpt || {}), arrayFilters: [{ 'elem.classroomId': classroomId }] }
    ),
    PickupRecord.updateMany(
      { ...tenantFilter, classroomId, status: 'scheduled', pickupDate: { $gte: today } },
      { $set: { className: cleanName } },
      sessionOpt
    ),
    StudentLeaveRequest.updateMany(
      { ...tenantFilter, classroomId, status: 'pending' },
      { $set: { className: cleanName } },
      sessionOpt
    ),
    StudentProfileChangeRequest.updateMany(
      { ...tenantFilter, classroomId, status: 'pending' },
      { $set: { className: cleanName } },
      sessionOpt
    ),
    ClassroomDailyCareReport.updateMany({ ...tenantFilter, classroomId }, { $set: { className: cleanName } }, sessionOpt),
    ClassroomAnnouncement.updateMany({ ...tenantFilter, classroomId }, { $set: { className: cleanName } }, sessionOpt),
    HiringNeed.updateMany({ ...tenantFilter, classroomId, status: 'open' }, { $set: { classroomName: cleanName } }, sessionOpt)
  ]);
};

/**
 * Dọn dẹp các lịch phân công thay thế, lịch đón chờ, đơn nghỉ chờ và thực đơn nháp khi lưu trữ lớp học.
 */
const cleanupOnClassroomArchive = async ({ classroomId, tenantFilter = {}, session = null }) => {
  if (!classroomId) return;
  const sessionOpt = session ? { session } : undefined;
  const today = getWorkDate();

  await Promise.all([
    StaffReplacement.updateMany(
      { ...tenantFilter, classroomId, status: 'active', date: { $gte: today } },
      { $set: { status: 'cancelled' } },
      sessionOpt
    ),
    PickupRecord.updateMany(
      { ...tenantFilter, classroomId, status: 'scheduled', pickupDate: { $gte: today } },
      { $set: { status: 'cancelled', cancelledAt: new Date(), cancellationReason: 'Lớp học đã chuyển sang lưu trữ' } },
      sessionOpt
    ),
    StudentLeaveRequest.updateMany(
      { ...tenantFilter, classroomId, status: 'pending' },
      { $set: { status: 'rejected', reviewNote: 'Lớp học đã chuyển sang lưu trữ', reviewedAt: new Date() } },
      sessionOpt
    ),
    Menu.updateMany(
      { ...tenantFilter, classroomId, status: { $in: ['draft', 'pending_approval'] } },
      { $set: { status: 'archived' } },
      sessionOpt
    )
  ]);
};

/**
 * Lan truyền họ tên mới của học sinh sang các bản ghi nghiệp vụ đang mở.
 */
const cascadeStudentRename = async ({ studentId, newFullName, tenantFilter = {}, session = null }) => {
  const cleanName = String(newFullName || '').trim();
  if (!studentId || !cleanName) return;
  const sessionOpt = session ? { session } : undefined;
  const today = getWorkDate();

  await Promise.all([
    TuitionFee.updateMany(
      { ...tenantFilter, studentId, status: { $in: ['unpaid', 'partial'] } },
      { $set: { studentName: cleanName } },
      sessionOpt
    ),
    PickupRecord.updateMany(
      { ...tenantFilter, studentId, status: 'scheduled', pickupDate: { $gte: today } },
      { $set: { studentName: cleanName } },
      sessionOpt
    ),
    PickupOtpChallenge.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { studentName: cleanName } },
      sessionOpt
    ),
    StudentLeaveRequest.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { studentName: cleanName } },
      sessionOpt
    ),
    StudentProfileChangeRequest.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { studentName: cleanName } },
      sessionOpt
    ),
    Menu.updateMany(
      { ...tenantFilter, 'allergyWarnings.studentId': studentId, status: { $ne: 'archived' } },
      { $set: { 'allergyWarnings.$[elem].studentName': cleanName } },
      { ...(sessionOpt || {}), arrayFilters: [{ 'elem.studentId': studentId }] }
    ),
    AttendanceDevicePersonMapping.updateMany(
      { ...tenantFilter, subjectType: 'STUDENT', $or: [{ studentId }, { subjectId: studentId }] },
      { $set: { 'metadata.displayName': cleanName } },
      sessionOpt
    )
  ]);
};

/**
 * Đồng bộ lớp học mới sang các phiếu đón chờ, đơn xin nghỉ chờ và yêu cầu sửa hồ sơ đang mở khi chuyển lớp.
 */
const cascadeStudentClassroomChange = async ({
  studentId,
  toClassroomId,
  toClassName,
  tenantFilter = {},
  session = null
}) => {
  if (!studentId || !toClassroomId) return;
  const sessionOpt = session ? { session } : undefined;
  const today = getWorkDate();
  const cleanName = String(toClassName || '').trim();

  const TuitionFee = require('../models/zone4_finance/TuitionFee');
  await Promise.all([
    PickupRecord.updateMany(
      { ...tenantFilter, studentId, status: 'scheduled', pickupDate: { $gte: today } },
      { $set: { classroomId: toClassroomId, className: cleanName } },
      sessionOpt
    ),
    PickupOtpChallenge.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { classroomId: toClassroomId, className: cleanName } },
      sessionOpt
    ),
    StudentLeaveRequest.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { classroomId: toClassroomId, className: cleanName } },
      sessionOpt
    ),
    StudentProfileChangeRequest.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { classroomId: toClassroomId, className: cleanName } },
      sessionOpt
    ),
    TuitionFee.updateMany(
      { ...tenantFilter, studentId, status: { $in: ['unpaid', 'partial'] } },
      { $set: { classroomId: toClassroomId, className: cleanName } },
      sessionOpt
    )
  ]);
};

/**
 * Khi học sinh thôi học / chuyển trường / tốt nghiệp: vô hiệu hóa ánh xạ máy chấm công và đóng các phiếu chờ.
 */
const cleanupOnStudentExit = async ({ studentId, tenantFilter = {}, session = null }) => {
  if (!studentId) return;
  const sessionOpt = session ? { session } : undefined;
  const today = getWorkDate();

  await Promise.all([
    AttendanceDevicePersonMapping.updateMany(
      {
        ...tenantFilter,
        subjectType: 'STUDENT',
        $or: [{ studentId }, { subjectId: studentId }],
        active: true
      },
      { $set: { active: false } },
      sessionOpt
    ),
    PickupRecord.updateMany(
      { ...tenantFilter, studentId, status: 'scheduled', pickupDate: { $gte: today } },
      { $set: { status: 'cancelled', cancelledAt: new Date(), cancellationReason: 'Học sinh đã thôi học / rời trường' } },
      sessionOpt
    ),
    PickupOtpChallenge.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { status: 'expired' } },
      sessionOpt
    ),
    StudentLeaveRequest.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { status: 'rejected', reviewNote: 'Học sinh đã thôi học / rời trường', reviewedAt: new Date() } },
      sessionOpt
    ),
    StudentProfileChangeRequest.updateMany(
      { ...tenantFilter, studentId, status: 'pending' },
      { $set: { status: 'cancelled', reviewNote: 'Học sinh đã thôi học / rời trường', reviewedAt: new Date() } },
      sessionOpt
    )
  ]);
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

