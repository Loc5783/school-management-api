'use strict';

/**
 * @fileoverview Dịch vụ Phân tích Tình trạng Thiếu / Vắng Giáo viên & Toàn vẹn Dữ liệu Lớp học
 * (`classroomDataContinuity.service.js`).
 */

const mongoose = require('mongoose');
const Classroom = require('../../../models/zone3_school/Classroom');
const Student = require('../../../models/zone3_school/Student');
const Employee = require('../../../models/zone2_hr/Employee');
const User = require('../../../models/zone1_system/User');
const LeaveRequest = require('../../../models/zone2_hr/LeaveRequest');
const StaffReplacement = require('../../../models/zone2_hr/StaffReplacement');
const { getWorkDate } = require('../../../utils/dateHelpers');
const { leaveOn, weekdayOf } = require('../../../services/staffingService');
const {
  buildCampusMongoCondition,
  mergeFilterWithCampus
} = require('../../../services/campusScopeService');
const { CONTINUITY_STATUS } = require('../teacherContinuity.constants');
const {
  evaluateAssignedTeacherRef,
  resolveClassroomContinuityVerdict
} = require('./teacherRefEvaluator.helper');

const isObjId = (val) => Boolean(val && mongoose.isValidObjectId(val));

/**
 * Phân tích toàn diện tình trạng liên tục giáo viên của các lớp đang hoạt động theo lô (`Promise.all`, 0 N+1).
 *
 * @param {Object} params
 * @param {Object} params.tenantFilter
 * @param {Object|string|null} [params.targetCampus]
 * @param {string} [params.dateKey]
 * @param {Array<string>|null} [params.restrictClassroomIds]
 * @returns {Promise<Object>}
 */
const analyzeClassroomContinuity = async ({
  tenantFilter = {},
  targetCampus = null,
  dateKey = getWorkDate(),
  restrictClassroomIds = null
} = {}) => {
  const baseClassFilter = {
    ...tenantFilter,
    status: 'active',
    ...(Array.isArray(restrictClassroomIds) ? { _id: { $in: restrictClassroomIds } } : {})
  };
  const classQuery = targetCampus
    ? mergeFilterWithCampus(baseClassFilter, buildCampusMongoCondition(targetCampus))
    : baseClassFilter;

  const [classrooms, allActiveHomeroomClasses] = await Promise.all([
    Classroom.find(classQuery)
      .select('_id name fullName campus campusCode ageGroup schoolYear maxSize requiredTeachers teachingWeekdays homeroomTeacherId teachers statistics')
      .sort({ campus: 1, name: 1 })
      .lean(),
    Classroom.find({ ...tenantFilter, status: 'active', homeroomTeacherId: { $ne: null } })
      .select('_id schoolYear homeroomTeacherId')
      .lean()
  ]);

  if (!classrooms.length) {
    return {
      date: dateKey,
      summary: {
        totalClassrooms: 0,
        enrolledClassroomsCount: 0,
        emptyClassroomsCount: 0,
        criticalUnassignedCount: 0,
        missingHomeroomCoveredCount: 0,
        absentTeacherClassCount: 0,
        orphanReferenceClassCount: 0,
        healthyCount: 0
      },
      alerts: [],
      classrooms: []
    };
  }

  const classIds = classrooms.map((c) => c._id);
  const rawReferencedIds = [
    ...new Set(
      classrooms
        .flatMap((c) => [c.homeroomTeacherId, ...(c.teachers || []).map((t) => t?.teacherId)])
        .filter(isObjId)
        .map(String)
    )
  ];

  const [users, employees, approvedLeaves, todayReplacements, studentCounts] = await Promise.all([
    User.find({
      ...tenantFilter,
      $or: [
        ...(rawReferencedIds.length ? [{ _id: { $in: rawReferencedIds } }] : []),
        { role: 'teacher', status: { $in: ['active', 'suspended'] } }
      ]
    })
      .select('_id username role status profile.fullName employeeInfo.position employeeInfo.campus employeeInfo.campusCode')
      .lean(),
    Employee.find({ ...tenantFilter })
      .select('_id userId employeeCode fullName position payrollRole status campus campusCode')
      .lean(),
    LeaveRequest.find({ ...tenantFilter, status: 'approved' })
      .select('employeeId startDate endDate workDates leaveType status')
      .lean(),
    StaffReplacement.find({
      ...tenantFilter,
      kind: 'classroom',
      classroomId: { $in: classIds },
      date: dateKey,
      status: 'active'
    })
      .select('classroomId absentEmployeeId replacementEmployeeId note')
      .lean(),
    Student.aggregate([
      {
        $match: {
          ...tenantFilter,
          classroomId: { $in: classIds },
          status: { $in: ['enrolled', 'temporarily_absent'] }
        }
      },
      { $group: { _id: '$classroomId', count: { $sum: 1 } } }
    ])
  ]);

  const userById = new Map(users.map((u) => [String(u._id), u]));
  const empById = new Map(employees.map((e) => [String(e._id), e]));
  const empByUserId = new Map(employees.filter((e) => e.userId).map((e) => [String(e.userId), e]));
  const leaveEmpIdSet = new Set(
    approvedLeaves.filter((lv) => leaveOn(lv, dateKey)).map((lv) => String(lv.employeeId))
  );
  const liveStudentCountMap = new Map(studentCounts.map((row) => [String(row._id), row.count]));

  const homeroomBusyByYear = new Map();
  for (const hc of allActiveHomeroomClasses) {
    homeroomBusyByYear.set(`${hc.schoolYear || ''}:${String(hc.homeroomTeacherId)}`, String(hc._id));
  }

  const dayOfWeek = weekdayOf(dateKey);

  const enrichedClassrooms = classrooms.map((cls) => {
    const cid = String(cls._id);
    const liveStudents = liveStudentCountMap.get(cid) ?? Number(cls.statistics?.currentStudents || 0);
    const cachedStudents = Number(cls.statistics?.currentStudents || 0);
    const isSchoolDay = (cls.teachingWeekdays || [1, 2, 3, 4, 5]).includes(dayOfWeek);

    const seenIds = new Set();
    const evaluatedTeachers = [];

    if (cls.homeroomTeacherId) {
      const hmIdStr = String(cls.homeroomTeacherId);
      seenIds.add(hmIdStr);
      const hmEmbedded = (cls.teachers || []).find((t) => String(t?.teacherId || '') === hmIdStr);
      evaluatedTeachers.push(
        evaluateAssignedTeacherRef({
          rawId: cls.homeroomTeacherId,
          embeddedName: hmEmbedded?.teacherName || '',
          roleInClass: 'homeroom',
          userById,
          empByUserId,
          empById,
          leaveEmpIdSet
        })
      );
    }

    for (const entry of cls.teachers || []) {
      const tidStr = entry?.teacherId ? String(entry.teacherId) : '';
      if (tidStr && seenIds.has(tidStr)) continue;
      if (tidStr) seenIds.add(tidStr);
      if (entry?.role === 'subject') continue;
      evaluatedTeachers.push(
        evaluateAssignedTeacherRef({
          rawId: entry?.teacherId,
          embeddedName: entry?.teacherName || '',
          roleInClass: entry?.role === 'homeroom' && !cls.homeroomTeacherId ? 'homeroom' : 'support',
          userById,
          empByUserId,
          empById,
          leaveEmpIdSet
        })
      );
    }

    const orphanRefs = evaluatedTeachers.filter((t) => t.state === 'orphan');
    const validTeachers = evaluatedTeachers.filter((t) => t.state !== 'orphan');
    const presentTeachers = validTeachers.filter((t) => t.state === 'present');
    const absentTeachers = validTeachers.filter((t) => t.state === 'absent');

    const activeSubstitutes = todayReplacements
      .filter((rep) => String(rep.classroomId) === cid)
      .map((rep) => {
        const repEmp = empById.get(String(rep.replacementEmployeeId));
        if (!repEmp || repEmp.status !== 'active' || leaveEmpIdSet.has(String(repEmp._id))) return null;
        const repUser = repEmp.userId ? userById.get(String(repEmp.userId)) : null;
        if (repEmp.userId && (!repUser || repUser.status !== 'active')) return null;
        return {
          employeeId: String(repEmp._id),
          userId: repUser ? String(repUser._id) : null,
          name: repUser?.profile?.fullName || repEmp.fullName,
          note: rep.note || ''
        };
      })
      .filter(Boolean);

    const homeroomEval = validTeachers.find((t) => t.roleInClass === 'homeroom') || null;
    const supportPresent = presentTeachers.filter((t) => t.roleInClass === 'support');
    const effectivePresentCount = presentTeachers.length + activeSubstitutes.length;
    const baselineRequired = Math.max(1, Number(cls.requiredTeachers || 1), validTeachers.length);
    const missingCount = isSchoolDay ? Math.max(0, baselineRequired - effectivePresentCount) : 0;

    const promotableSupportTeachers = supportPresent.filter((sup) => {
      if (!sup.canPromoteToHomeroom || !sup.canonicalTeacherId) return false;
      const busyClassId = homeroomBusyByYear.get(`${cls.schoolYear || ''}:${sup.canonicalTeacherId}`);
      return !busyClassId || busyClassId === cid;
    });

    const verdict = resolveClassroomContinuityVerdict({
      liveStudents,
      isSchoolDay,
      orphanRefs,
      validTeachers,
      presentTeachers,
      absentTeachers,
      activeSubstitutes,
      homeroomEval,
      supportPresent,
      promotableSupportTeachers,
      effectivePresentCount,
      missingCount
    });

    return {
      classroomId: cls._id,
      name: cls.name,
      fullName: cls.fullName || '',
      campus: cls.campus || 'Cơ sở chính',
      campusCode: cls.campusCode || 'CS-CHINH',
      schoolYear: cls.schoolYear || '',
      studentCount: liveStudents,
      statisticsOutOfSync: liveStudents !== cachedStudents,
      isSchoolDay,
      requiredTeachers: Math.max(1, Number(cls.requiredTeachers || 1)),
      effectivePresentCount,
      missingCount,
      ...verdict,
      hasOrphanData: orphanRefs.length > 0 || liveStudents !== cachedStudents,
      orphanRefs,
      presentTeachers,
      absentTeachers,
      activeSubstitutes,
      promotableSupportTeachers: promotableSupportTeachers.map((s) => ({
        teacherId: s.canonicalTeacherId,
        name: s.name
      }))
    };
  });

  const alerts = enrichedClassrooms.filter(
    (c) =>
      c.continuityStatus !== CONTINUITY_STATUS.HEALTHY &&
      c.continuityStatus !== CONTINUITY_STATUS.UNASSIGNED_EMPTY
  );

  const enrolledClassrooms = enrichedClassrooms.filter((c) => c.studentCount > 0);
  const emptyClassroomsCount = enrichedClassrooms.length - enrolledClassrooms.length;

  return {
    date: dateKey,
    summary: {
      totalClassrooms: enrichedClassrooms.length,
      enrolledClassroomsCount: enrolledClassrooms.length,
      emptyClassroomsCount,
      criticalUnassignedCount: enrolledClassrooms.filter(
        (c) => c.continuityStatus === CONTINUITY_STATUS.UNASSIGNED_CRITICAL
      ).length,
      missingHomeroomCoveredCount: enrolledClassrooms.filter(
        (c) => c.continuityStatus === CONTINUITY_STATUS.MISSING_HOMEROOM_COVERED
      ).length,
      absentTeacherClassCount: enrolledClassrooms.filter((c) =>
        [
          CONTINUITY_STATUS.HOMEROOM_ABSENT_TODAY,
          CONTINUITY_STATUS.SUPPORT_ABSENT_TODAY,
          CONTINUITY_STATUS.SHORTAGE_TODAY
        ].includes(c.continuityStatus)
      ).length,
      orphanReferenceClassCount: enrichedClassrooms.filter((c) => c.hasOrphanData).length,
      healthyCount: enrolledClassrooms.filter((c) => c.continuityStatus === CONTINUITY_STATUS.HEALTHY).length
    },
    alerts,
    classrooms: enrichedClassrooms
  };
};

module.exports = {
  analyzeClassroomContinuity
};
