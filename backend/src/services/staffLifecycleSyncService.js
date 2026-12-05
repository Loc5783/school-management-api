'use strict';

/**
 * @fileoverview Dịch vụ đồng bộ toàn vẹn tham chiếu & vòng đời Nhân sự - Tài khoản (`User` <-> `Employee`).
 *
 * Đảm bảo khi Thêm / Sửa / Thu hồi / Nghỉ việc / Đổi vai trò / Đổi tên trên `User` hoặc `Employee`:
 * 1. Giải phóng an toàn phân công lớp học (`Classroom`), ca trực (`StaffShift`), dạy thay (`StaffReplacement`).
 * 2. Vô hiệu hóa ánh xạ máy chấm công (`AttendanceDevicePersonMapping`) khi nhân sự nghỉ việc hoặc khóa tài khoản.
 * 3. Đồng bộ ngược `userId` vào `AttendanceDevicePersonMapping` và `BiometricFaceProfile` ngay khi gắn tài khoản cho nhân viên.
 * 4. Đồng bộ hai chiều `Student.parents[].userId` <-> `User.parentInfo.studentIds`.
 */

const mongoose = require('mongoose');
const Classroom = require('../models/zone3_school/Classroom');
const Student = require('../models/zone3_school/Student');
const StaffShift = require('../models/zone2_hr/StaffShift');
const StaffReplacement = require('../models/zone2_hr/StaffReplacement');
const AttendanceDevicePersonMapping = require('../models/zone2_hr/AttendanceDevicePersonMapping');
const BiometricFaceProfile = require('../models/zone2_hr/BiometricFaceProfile');
const { getWorkDate } = require('../utils/dateHelpers');

/**
 * Gỡ bỏ đồng bộ các phân công vận hành đang mở khi tài khoản bị thu hồi, đổi vai trò hoặc nhân sự nghỉ việc.
 *
 * @param {object} params
 * @param {import('mongoose').Types.ObjectId|string|null} [params.userId]
 * @param {import('mongoose').Types.ObjectId|string|null} [params.employeeId]
 * @param {object} [params.tenantFilter]
 * @param {import('mongoose').ClientSession|null} [params.session]
 * @param {boolean} [params.releaseClassrooms]
 * @param {boolean} [params.cancelFutureShifts]
 * @param {boolean} [params.deactivateDeviceMappings]
 */
const cleanupStaffOperationalAssignments = async ({
  userId = null,
  employeeId = null,
  tenantFilter = {},
  session = null,
  releaseClassrooms = true,
  cancelFutureShifts = true,
  deactivateDeviceMappings = false
} = {}) => {
  const sessionOpt = session ? { session } : undefined;
  const today = getWorkDate();
  const tasks = [];

  const targetTeacherIds = [userId, employeeId].filter((id) => id && mongoose.isValidObjectId(id));
  if (releaseClassrooms && targetTeacherIds.length > 0) {
    tasks.push(
      Classroom.updateMany(
        { homeroomTeacherId: { $in: targetTeacherIds }, ...tenantFilter },
        { $set: { homeroomTeacherId: null } },
        sessionOpt
      ),
      Classroom.updateMany(
        { 'teachers.teacherId': { $in: targetTeacherIds }, ...tenantFilter },
        { $pull: { teachers: { teacherId: { $in: targetTeacherIds } } } },
        sessionOpt
      )
    );
  }

  if (cancelFutureShifts && employeeId && mongoose.isValidObjectId(employeeId)) {
    tasks.push(
      StaffShift.updateMany(
        { employeeId, status: 'active', validUntil: { $gte: today }, ...tenantFilter },
        { $set: { status: 'cancelled' } },
        sessionOpt
      ),
      StaffReplacement.updateMany(
        {
          $or: [{ absentEmployeeId: employeeId }, { replacementEmployeeId: employeeId }],
          status: 'active',
          date: { $gte: today },
          ...tenantFilter
        },
        { $set: { status: 'cancelled' } },
        sessionOpt
      )
    );
  }

  if (deactivateDeviceMappings) {
    const orClauses = [];
    if (userId && mongoose.isValidObjectId(userId)) orClauses.push({ userId });
    if (employeeId && mongoose.isValidObjectId(employeeId)) {
      orClauses.push({ subjectType: 'EMPLOYEE', subjectId: employeeId });
    }
    if (orClauses.length > 0) {
      tasks.push(
        AttendanceDevicePersonMapping.updateMany(
          { $or: orClauses, active: true, ...tenantFilter },
          { $set: { active: false } },
          sessionOpt
        )
      );
    }
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
};

/**
 * Đồng bộ họ tên hiển thị của nhân sự sang các bảng tham chiếu nhúng tên (`Classroom.teachers`, `BiometricFaceProfile`, `AttendanceDevicePersonMapping`).
 */
const syncStaffDisplayNameReferences = async ({
  userId = null,
  employeeId = null,
  fullName = '',
  tenantFilter = {},
  session = null
} = {}) => {
  const cleanName = String(fullName || '').trim();
  if (!cleanName) return;
  const sessionOpt = session ? { session } : undefined;
  const tasks = [];

  const subjectIds = [userId, employeeId].filter((id) => id && mongoose.isValidObjectId(id));
  if (subjectIds.length > 0) {
    tasks.push(
      Classroom.updateMany(
        { 'teachers.teacherId': { $in: subjectIds }, ...tenantFilter },
        { $set: { 'teachers.$[elem].teacherName': cleanName } },
        { ...(sessionOpt || {}), arrayFilters: [{ 'elem.teacherId': { $in: subjectIds } }] }
      )
    );
  }
  if (subjectIds.length > 0) {
    tasks.push(
      BiometricFaceProfile.updateMany(
        { subjectType: 'EMPLOYEE', subjectId: { $in: subjectIds }, ...tenantFilter },
        { $set: { fullName: cleanName } },
        sessionOpt
      ),
      AttendanceDevicePersonMapping.updateMany(
        {
          subjectType: 'EMPLOYEE',
          $or: [{ subjectId: { $in: subjectIds } }, ...(userId ? [{ userId }] : [])],
          ...tenantFilter
        },
        { $set: { 'metadata.displayName': cleanName } },
        sessionOpt
      )
    );
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
};

/**
 * Khi hồ sơ `Employee` được gắn với tài khoản `User`, cập nhật ngược `userId` cho toàn bộ bản ghi sinh trắc học & máy chấm công của nhân viên đó.
 */
const backfillEmployeeBiometricUserLink = async ({
  employeeId,
  userId,
  tenantFilter = {},
  session = null
} = {}) => {
  if (!employeeId || !userId || !mongoose.isValidObjectId(employeeId) || !mongoose.isValidObjectId(userId)) {
    return;
  }
  const sessionOpt = session ? { session } : undefined;
  const Employee = require('../models/zone2_hr/Employee');
  const RawAttendanceEvent = require('../models/zone2_hr/RawAttendanceEvent');

  const [empDoc, existingMappings] = await Promise.all([
    Employee.findOne({ _id: employeeId, ...tenantFilter }).select('employeeCode fullName tenantId').session(session || null).lean(),
    AttendanceDevicePersonMapping.find({ subjectType: 'EMPLOYEE', subjectId: employeeId, ...tenantFilter })
      .select('externalPersonId')
      .session(session || null)
      .lean()
  ]);

  await Promise.all([
    AttendanceDevicePersonMapping.updateMany(
      { subjectType: 'EMPLOYEE', subjectId: employeeId, ...tenantFilter },
      { $set: { userId } },
      sessionOpt
    ),
    BiometricFaceProfile.updateMany(
      { subjectType: 'EMPLOYEE', subjectId: employeeId, ...tenantFilter },
      { $set: { linkedUserId: userId } },
      sessionOpt
    )
  ]);

  // Đồng bộ ngược các lượt quét mặt Hikvision trước thời điểm nhân viên được cấp tài khoản Web (userId: null)
  const extIds = new Set(existingMappings.map((m) => String(m.externalPersonId || '').trim()).filter(Boolean));
  if (empDoc?.employeeCode) {
    const rawCode = String(empDoc.employeeCode).trim();
    extIds.add(rawCode);
    extIds.add(rawCode.replace(/[^A-Za-z0-9]/g, ''));
  }

  if (extIds.size > 0) {
    const orphanEvents = await RawAttendanceEvent.find({
      userId: null,
      externalPersonId: { $in: [...extIds] },
      ...tenantFilter
    })
      .select('_id occurredAt tenantId')
      .session(session || null)
      .lean();

    if (orphanEvents.length > 0) {
      await RawAttendanceEvent.updateMany(
        { _id: { $in: orphanEvents.map((e) => e._id) } },
        {
          $set: {
            userId,
            subjectType: 'EMPLOYEE',
            mappingStatus: 'MAPPED',
            ...(empDoc?.fullName ? { employeeName: empDoc.fullName } : {})
          }
        },
        sessionOpt
      );

      // Khi giao dịch hiện tại hoàn tất, kích hoạt tính lại AttendanceRecord cho các ngày đã quét trước đó
      if (!session) {
        try {
          const { calculateAttendanceForUserDate } = require('./attendanceCalculationService');
          const { createTrustedTenantContext } = require('./tenantFilterService');
          const resolvedTenantId = empDoc?.tenantId || tenantFilter.tenantId || null;
          const trustedCtx = createTrustedTenantContext({
            tenantId: resolvedTenantId ? String(resolvedTenantId) : null,
            isLegacy: !resolvedTenantId
          });
          const distinctDates = [...new Set(orphanEvents.map((ev) => getWorkDate(ev.occurredAt)))];
          for (const d of distinctDates) {
            await calculateAttendanceForUserDate({
              userId,
              workDate: d,
              calculatedBy: 'admin',
              context: trustedCtx
            }).catch(() => {});
          }
        } catch {
          // Bỏ qua nếu module tính toán chưa sẵn sàng
        }
      }
    }
  }
};

/**
 * Đồng bộ hai chiều `Student.parents[].userId` khi tạo mới hoặc cập nhật liên kết con của tài khoản Phụ huynh.
 */
const syncParentStudentReverseLinks = async ({
  parentId,
  addedStudentIds = [],
  removedStudentIds = [],
  normPhone = '',
  normEmail = '',
  tenantFilter = {},
  session = null
} = {}) => {
  if (!parentId || !mongoose.isValidObjectId(parentId)) return;
  const sessionOpt = session ? { session } : undefined;

  if (removedStudentIds.length > 0) {
    await Student.updateMany(
      { _id: { $in: removedStudentIds }, 'parents.userId': parentId, ...tenantFilter },
      { $set: { 'parents.$[elem].userId': null } },
      { ...(sessionOpt || {}), arrayFilters: [{ 'elem.userId': parentId }] }
    );
  }

  if (addedStudentIds.length > 0) {
    const students = await Student.find({ _id: { $in: addedStudentIds }, ...tenantFilter })
      .select('_id parents')
      .session(session || null);

    const bulkOps = [];
    for (const st of students) {
      if (!Array.isArray(st.parents) || st.parents.length === 0) continue;
      let matchedAny = false;
      const nextParents = st.parents.map((p) => {
        const plain = p?.toObject ? p.toObject() : { ...p };
        const pPhone = String(plain.phone || '').replace(/\D/g, '');
        const pEmail = String(plain.email || '').trim().toLowerCase();
        const phoneMatch = normPhone && pPhone && pPhone === normPhone.replace(/\D/g, '');
        const emailMatch = normEmail && pEmail && pEmail === normEmail;
        if (phoneMatch || emailMatch) {
          plain.userId = parentId;
          matchedAny = true;
        }
        return plain;
      });
      if (!matchedAny && nextParents[0] && !nextParents[0].userId) {
        nextParents[0].userId = parentId;
        matchedAny = true;
      }
      if (matchedAny) {
        bulkOps.push({
          updateOne: {
            filter: { _id: st._id, ...tenantFilter },
            update: { $set: { parents: nextParents } }
          }
        });
      }
    }
    if (bulkOps.length > 0) {
      await Student.bulkWrite(bulkOps, sessionOpt);
    }
  }
};

module.exports = {
  cleanupStaffOperationalAssignments,
  syncStaffDisplayNameReferences,
  backfillEmployeeBiometricUserLink,
  syncParentStudentReverseLinks
};

