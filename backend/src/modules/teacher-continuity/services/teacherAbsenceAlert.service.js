'use strict';

/**
 * @fileoverview Dịch vụ Cảnh báo Đa cấp khi Giáo viên Nghỉ làm (`teacherAbsenceAlert.service.js`).
 *
 * Gửi cảnh báo tức thời trong đúng phạm vi `tenantId` & phân hiệu (`campus`) tới đủ 4 nhóm chuyên trách:
 * 1. Nhân sự (`hr`) -> bố trí dạy thay / bổ sung giáo viên;
 * 2. Tổng phụ trách / Tổ trưởng chuyên môn (`general_supervisor`, `youth_leader`, `head_teacher`);
 * 3. Ban Giám hiệu (`principal`, `vice_principal`);
 * 4. Giáo viên phụ lớp / Giáo viên cùng lớp còn lại để chủ động tiếp quản lớp học.
 */

const mongoose = require('mongoose');
const Classroom = require('../../../models/zone3_school/Classroom');
const Student = require('../../../models/zone3_school/Student');
const Employee = require('../../../models/zone2_hr/Employee');
const User = require('../../../models/zone1_system/User');
const Notification = require('../../../models/zone1_system/Notification');
const Tenant = require('../../../models/zone1_system/Tenant');
const { publishCampusRealtimeEvent } = require('../../../services/realtimeCampusEventHubService');
const { resolveUserCampusContext, recordMatchesCampus } = require('../../../services/campusScopeService');
const {
  SUPERVISOR_TEACHER_POSITIONS,
  TEACHER_ABSENCE_EVENTS
} = require('../teacherContinuity.constants');
const { formatYmdVi, buildAlertCopy } = require('./teacherAbsenceCopy.helper');

const isObjId = (val) => Boolean(val && mongoose.isValidObjectId(val));

/**
 * Chụp danh sách lớp đang hoạt động mà giáo viên đang đứng lớp (Chủ nhiệm hoặc Phụ lớp)
 * TRƯỚC khi thực hiện thao tác nghỉ phép / nghỉ việc / khóa tài khoản / gỡ phân công.
 *
 * @param {Object} params
 * @returns {Promise<Array<Object>>}
 */
const collectAffectedClassroomsBeforeTeacherChange = async ({
  userId = null,
  employeeId = null,
  tenantFilter = {},
  session = null
} = {}) => {
  const candidateIds = [userId, employeeId].filter(isObjId).map((id) => new mongoose.Types.ObjectId(String(id)));
  if (!candidateIds.length) return [];

  const candidateStrSet = new Set(candidateIds.map(String));
  const clsQuery = Classroom.find({
    ...tenantFilter,
    status: 'active',
    $or: [
      { homeroomTeacherId: { $in: candidateIds } },
      { 'teachers.teacherId': { $in: candidateIds } }
    ]
  }).select('_id name fullName campus campusCode schoolYear requiredTeachers homeroomTeacherId teachers statistics');
  if (session) clsQuery.session(session);
  const classrooms = await clsQuery.lean();
  if (!classrooms.length) return [];

  const studentCountQuery = Student.aggregate([
    {
      $match: {
        ...tenantFilter,
        classroomId: { $in: classrooms.map((c) => c._id) },
        status: { $in: ['enrolled', 'temporarily_absent'] }
      }
    },
    { $group: { _id: '$classroomId', count: { $sum: 1 } } }
  ]);
  if (session) studentCountQuery.session(session);
  const counts = await studentCountQuery;
  const countMap = new Map(counts.map((item) => [String(item._id), item.count]));

  return classrooms.map((cls) => {
    const isHomeroom =
      (cls.homeroomTeacherId && candidateStrSet.has(String(cls.homeroomTeacherId))) ||
      (cls.teachers || []).some((t) => t?.role === 'homeroom' && candidateStrSet.has(String(t.teacherId || '')));

    const remainingEntries = (cls.teachers || []).filter(
      (t) => t?.teacherId && !candidateStrSet.has(String(t.teacherId))
    );
    if (
      cls.homeroomTeacherId &&
      !candidateStrSet.has(String(cls.homeroomTeacherId)) &&
      !remainingEntries.some((t) => String(t.teacherId) === String(cls.homeroomTeacherId))
    ) {
      remainingEntries.unshift({
        teacherId: cls.homeroomTeacherId,
        teacherName: 'GV Chủ nhiệm',
        role: 'homeroom'
      });
    }

    return {
      classroomId: cls._id,
      name: cls.name,
      fullName: cls.fullName || '',
      campus: cls.campus || 'Cơ sở chính',
      campusCode: cls.campusCode || 'CS-CHINH',
      schoolYear: cls.schoolYear || '',
      requiredTeachers: Math.max(1, Number(cls.requiredTeachers || 1)),
      studentCount: countMap.get(String(cls._id)) ?? Number(cls.statistics?.currentStudents || 0),
      departingRole: isHomeroom ? 'homeroom' : 'support',
      departingRoleLabel: isHomeroom ? 'GV Chủ nhiệm' : 'GV Phụ lớp / Bảo mẫu',
      remainingTeachers: remainingEntries.map((t) => ({
        teacherId: String(t.teacherId),
        teacherName: t.teacherName || 'Giáo viên cùng lớp',
        role: t.role || 'support'
      }))
    };
  });
};

/**
 * Phát cảnh báo tức thời tới HR, Tổng phụ trách / Tổ trưởng chuyên môn, Ban Giám hiệu
 * và Giáo viên phụ lớp / Giáo viên cùng lớp khi giáo viên nghỉ làm.
 *
 * @param {Object} params
 * @returns {Promise<{ notifiedCount: number, affectedClassCount: number }>}
 */
const dispatchTeacherAbsenceAlerts = async ({
  eventType,
  teacherName = '',
  employeeId = null,
  userId = null,
  affectedClassrooms = null,
  startDate = '',
  endDate = '',
  reason = '',
  replacementTeacherName = '',
  actorId = null,
  tenantId = null,
  tenantFilter = {},
  dedupeToken = ''
} = {}) => {
  const classes = Array.isArray(affectedClassrooms)
    ? affectedClassrooms
    : await collectAffectedClassroomsBeforeTeacherChange({ userId, employeeId, tenantFilter });
  if (!classes.length) return { notifiedCount: 0, affectedClassCount: 0 };

  const effectiveTenantId =
    tenantId && isObjId(tenantId)
      ? new mongoose.Types.ObjectId(String(tenantId))
      : isObjId(tenantFilter?.tenantId)
        ? new mongoose.Types.ObjectId(String(tenantFilter.tenantId))
        : null;
  const scopedFilter = effectiveTenantId ? { tenantId: effectiveTenantId } : tenantFilter;

  const rawRemainingIds = [
    ...new Set(classes.flatMap((c) => (c.remainingTeachers || []).map((t) => t.teacherId)).filter(isObjId))
  ];

  // Tải song song Tenant, User nội bộ & hồ sơ Employee liên quan (0 lỗi N+1)
  const [tenantDoc, activeStaffUsers, activeEmployees] = await Promise.all([
    effectiveTenantId ? Tenant.findById(effectiveTenantId).select('name campuses').lean() : Promise.resolve(null),
    User.find({
      ...scopedFilter,
      status: 'active',
      role: { $in: ['hr', 'principal', 'teacher'] }
    })
      .select('_id username role status campusScope profile.fullName employeeInfo')
      .lean(),
    Employee.find({
      ...scopedFilter,
      status: { $ne: 'resigned' },
      $or: [
        { position: { $in: SUPERVISOR_TEACHER_POSITIONS } },
        { payrollRole: { $in: ['hr', 'principal'] } },
        ...(rawRemainingIds.length ? [{ _id: { $in: rawRemainingIds } }, { userId: { $in: rawRemainingIds } }] : [])
      ]
    })
      .select('_id userId fullName position campus campusCode status')
      .lean()
  ]);

  const empByUserId = new Map(activeEmployees.filter((e) => e.userId).map((e) => [String(e.userId), e]));
  const userIdByEmpId = new Map(activeEmployees.filter((e) => e.userId).map((e) => [String(e._id), String(e.userId)]));

  const coTeacherClassesByUserId = new Map();
  for (const cls of classes) {
    for (const rem of cls.remainingTeachers || []) {
      const resolvedUid = userIdByEmpId.get(String(rem.teacherId)) || String(rem.teacherId);
      if (!coTeacherClassesByUserId.has(resolvedUid)) coTeacherClassesByUserId.set(resolvedUid, []);
      coTeacherClassesByUserId.get(resolvedUid).push(cls);
    }
  }

  const excludedSelfIds = new Set([userId, actorId].filter(Boolean).map(String));
  const departingUserStr = userId ? String(userId) : '';
  const startVi = formatYmdVi(startDate);
  const endVi = formatYmdVi(endDate);
  const dateRangeText = startVi && endVi ? (startVi === endVi ? `ngày ${startVi}` : `${startVi} – ${endVi}`) : startVi;
  const cleanReason = String(reason || '').trim().slice(0, 140);
  const classSummaryText = classes
    .map((c) => `Lớp ${c.name} (${c.departingRoleLabel}${c.remainingTeachers.length ? `, còn ${c.remainingTeachers.length} GV cùng lớp` : ', TRỐNG GV'})`)
    .join('; ');
  const hasUncoveredClasses = classes.some((c) => c.remainingTeachers.length === 0 || c.departingRole === 'homeroom');

  const copy = buildAlertCopy({
    eventType,
    teacherName,
    classSummaryText,
    coTeacherClassText: classes.map((c) => `Lớp ${c.name}`).join(', '),
    dateRangeText,
    reasonText: cleanReason,
    replacementTeacherName,
    hasUncoveredClasses
  });

  const notificationsToUpsert = [];
  const tokenSuffix =
    dedupeToken || `${eventType}:${employeeId || userId || 'staff'}:${startDate || new Date().toISOString().slice(0, 13)}`;

  for (const recipient of activeStaffUsers) {
    const uid = String(recipient._id);
    if (uid === departingUserStr) continue;

    const linkedEmp = empByUserId.get(uid) || null;
    const pos = String(linkedEmp?.position || recipient.employeeInfo?.position || '').trim().toLowerCase();
    const isSupervisorTeacher = recipient.role === 'teacher' && SUPERVISOR_TEACHER_POSITIONS.includes(pos);
    const isCoTeacher = coTeacherClassesByUserId.has(uid);
    const isHr = recipient.role === 'hr';
    const isLeadership = recipient.role === 'principal';

    if (!isHr && !isSupervisorTeacher && !isLeadership && !isCoTeacher) continue;
    if (excludedSelfIds.has(uid) && !isCoTeacher) continue;

    const recipientCampusCtx = resolveUserCampusContext(recipient, tenantDoc, linkedEmp);
    if (recipientCampusCtx.isBranchLocked && !isCoTeacher) {
      const matchesCampus = classes.some((cls) =>
        recordMatchesCampus(recipientCampusCtx.targetCampus, cls.campus, cls.campusCode)
      );
      if (!matchesCampus) continue;
    }

    let title = copy.supervisorTitle;
    let message = copy.supervisorMessage;
    let link = '/classrooms';

    if (isCoTeacher) {
      const myCoLabel = (coTeacherClassesByUserId.get(uid) || classes).map((c) => `Lớp ${c.name}`).join(', ');
      const coCopy = buildAlertCopy({
        eventType,
        teacherName,
        classSummaryText,
        coTeacherClassText: myCoLabel,
        dateRangeText,
        reasonText: cleanReason,
        replacementTeacherName,
        hasUncoveredClasses
      });
      title = coCopy.coTeacherTitle;
      message = coCopy.coTeacherMessage;
      link = '/dashboard';
    } else if (isHr) {
      title = copy.hrTitle;
      message = copy.hrMessage;
      link = eventType === TEACHER_ABSENCE_EVENTS.LEAVE_REQUESTED ? '/hr?tab=leave' : '/hr?tab=staffing';
    }

    notificationsToUpsert.push({
      deduplicationKey: `teacher-continuity:${effectiveTenantId || 'legacy'}:${tokenSuffix}:${uid}`,
      doc: {
        ...(effectiveTenantId ? { tenantId: effectiveTenantId } : {}),
        recipientId: recipient._id,
        title,
        message,
        type: eventType === TEACHER_ABSENCE_EVENTS.REPLACEMENT_ASSIGNED ? 'info' : 'warning',
        link,
        ...(isObjId(actorId) ? { createdBy: actorId } : {}),
        metadata: {
          source: 'teacher_continuity_alert',
          eventType,
          priority: hasUncoveredClasses ? 'high' : 'normal',
          classroomIds: classes.map((c) => c.classroomId),
          classNames: classes.map((c) => c.name),
          departingTeacherName: teacherName
        }
      }
    });
  }

  if (notificationsToUpsert.length > 0) {
    await Notification.bulkWrite(
      notificationsToUpsert.map((item) => ({
        updateOne: {
          filter: {
            deduplicationKey: item.deduplicationKey,
            ...(effectiveTenantId ? { tenantId: effectiveTenantId } : { tenantId: null })
          },
          update: { $setOnInsert: { ...item.doc, deduplicationKey: item.deduplicationKey } },
          upsert: true
        }
      })),
      { ordered: false }
    ).catch(() => {});
  }

  if (effectiveTenantId) {
    publishCampusRealtimeEvent(effectiveTenantId, {
      type: 'TEACHER_CONTINUITY_ALERT',
      category: 'TEACHER_CONTINUITY_ALERT',
      tone: eventType === TEACHER_ABSENCE_EVENTS.REPLACEMENT_ASSIGNED ? 'info' : 'warning',
      title: copy.supervisorTitle,
      message: copy.supervisorMessage,
      classNames: classes.map((c) => c.name)
    });
  }

  return { notifiedCount: notificationsToUpsert.length, affectedClassCount: classes.length };
};

module.exports = {
  collectAffectedClassroomsBeforeTeacherChange,
  dispatchTeacherAbsenceAlerts
};
