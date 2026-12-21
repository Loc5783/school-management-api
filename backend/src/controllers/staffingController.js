const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');
const mongoose = require('mongoose');
const Classroom = require('../models/zone3_school/Classroom');
const Employee = require('../models/zone2_hr/Employee');
const LeaveRequest = require('../models/zone2_hr/LeaveRequest');
const StaffShift = require('../models/zone2_hr/StaffShift');
const StaffHandover = require('../models/zone2_hr/StaffHandover');
const StaffReplacement = require('../models/zone2_hr/StaffReplacement');
const User = require('../models/zone1_system/User');
const Notification = require('../models/zone1_system/Notification');
const credentialService = require('../services/credentialService');
const { summarizeClassroomStaffAssignment } = require('../utils/auditNaturalLanguage');
const { inTransaction, audit } = credentialService;
const {
  buildTenantFilter,
  assertTenantContext,
  InvalidTenantContextError
} = require('../services/tenantFilterService');
const { getStaffingSnapshot, getStaffingTimetable, leaveOn, weekdayOf, worksOn } = require('../services/staffingService');
const {
  TEACHER_ABSENCE_EVENTS,
  dispatchTeacherAbsenceAlerts
} = require('../modules/teacher-continuity');
const {
  getReqCampusContext,
  resolveEffectiveReadCampus,
  buildCampusMongoCondition,
  mergeFilterWithCampus,
  assertCampusWriteAccess,
  getScopedClassroomIds,
  recordMatchesCampus
} = require('../services/campusScopeService');
const { addWorkDays, getWorkDate, isValidWorkDate, isValidTime } = require('../utils/dateHelpers');

const fail = (message, status = 422) => Object.assign(new Error(message), { status, statusCode: status });
const respond = (res, error) => {
  const status = error.code === 11000 ? 409 : error.statusCode || error.status || (error.name === 'InvalidTenantContextError' ? 403 : 500);
  const message = error.code === 11000 ? 'Phân công này đã tồn tại' : error.message;
  return res.status(status).json({ success: false, message });
};
const id = (value) => mongoose.isValidObjectId(value);

const notifyAssignment = async (recipientId, title, message, actorId, key, reqOrContext) => {
  if (!recipientId || !reqOrContext) return;
  try {
    const tenantFilter = buildTenantFilter(reqOrContext, { failClosed: true });
    const tenantId = reqOrContext.tenantId || reqOrContext.user?.tenantId || null;
    const validRecipient = await User.findOne({ _id: recipientId, ...tenantFilter }).select('_id').lean();
    if (!validRecipient) return;
    await Notification.updateOne(
      { deduplicationKey: key, ...(tenantId ? { tenantId } : {}) },
      { $setOnInsert: { ...(tenantId ? { tenantId } : {}), recipientId: validRecipient._id, title, message, type: 'info', link: '/my-staffing', createdBy: actorId, deduplicationKey: key } },
      { upsert: true }
    );
  } catch (error) { logUnexpectedControllerError('Không thể gửi thông báo phân công:', error); }
};

const sharedShiftDay = (first, second) => {
  const occurrence = (shift, date) => {
    if (date < shift.validFrom || date > shift.validUntil || !shift.weekdays.includes(weekdayOf(date))) return null;
    const minutes = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
    const base = Date.parse(`${date}T00:00:00.000Z`);
    const start = base + minutes(shift.startTime) * 60000;
    const end = base + minutes(shift.endTime) * 60000 + (shift.endTime < shift.startTime ? 86400000 : 0);
    return { start, end };
  };
  const maxFrom = first.validFrom > second.validFrom ? first.validFrom : second.validFrom;
  const minUntil = first.validUntil < second.validUntil ? first.validUntil : second.validUntil;
  for (let day = addWorkDays(maxFrom, -1), count = 0; day <= addWorkDays(minUntil, 1) && count < 9; day = addWorkDays(day, 1), count++) {
    const one = occurrence(first, day);
    const two = occurrence(second, day);
    if (!one || !two) continue;
    if (Math.max(one.start, two.start) < Math.min(one.end, two.end)) return true;
  }
  return false;
};

const getStaffing = async (req, res) => {
  try {
    assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const date = getWorkDate(req.query.date);
    const targetCampus = resolveEffectiveReadCampus(req);

    let scopedClassIds = null;
    let scopedEmpIds = null;
    if (targetCampus) {
      const [clsIds, empDocs] = await Promise.all([
        getScopedClassroomIds(req, tenantFilter),
        Employee.find(
          mergeFilterWithCampus({ status: { $ne: 'resigned' }, ...tenantFilter }, buildCampusMongoCondition(targetCampus))
        )
          .select('_id')
          .lean()
      ]);
      scopedClassIds = clsIds || [];
      scopedEmpIds = empDocs.map((e) => e._id);
    }

    const shiftFilter = {
      status: 'active',
      validFrom: { $lte: date },
      validUntil: { $gte: date },
      ...(scopedEmpIds ? { employeeId: { $in: scopedEmpIds } } : {}),
      ...tenantFilter
    };
    const replacementFilter = {
      date,
      status: 'active',
      ...(scopedEmpIds || scopedClassIds
        ? {
            $or: [
              ...(scopedClassIds ? [{ classroomId: { $in: scopedClassIds } }] : []),
              ...(scopedEmpIds ? [{ absentEmployeeId: { $in: scopedEmpIds } }, { replacementEmployeeId: { $in: scopedEmpIds } }] : [])
            ]
          }
        : {}),
      ...tenantFilter
    };

    const [snapshot, shifts, replacements] = await Promise.all([
      getStaffingSnapshot(date, req),
      StaffShift.find(shiftFilter)
        .populate({ path: 'employeeId', match: tenantFilter, select: 'fullName employeeCode campus campusCode' })
        .sort({ startTime: 1 }).lean(),
      StaffReplacement.find(replacementFilter)
        .populate({ path: 'absentEmployeeId', match: tenantFilter, select: 'fullName employeeCode' })
        .populate({ path: 'replacementEmployeeId', match: tenantFilter, select: 'fullName employeeCode' })
        .populate({ path: 'classroomId', match: tenantFilter, select: 'name' })
        .populate({ path: 'shiftId', match: tenantFilter, select: 'name startTime endTime' })
        .lean()
    ]);

    const classSet = scopedClassIds ? new Set(scopedClassIds.map(String)) : null;
    const empSet = scopedEmpIds ? new Set(scopedEmpIds.map(String)) : null;
    const filteredClassrooms = classSet
      ? snapshot.classrooms.filter((c) => classSet.has(String(c._id)))
      : snapshot.classrooms;
    const filteredDuties = empSet
      ? (snapshot.duties || []).filter((d) => empSet.has(String(d.employeeId)))
      : (snapshot.duties || []);
    const filteredShortages = filteredClassrooms.filter((item) => item.missingTeachers > 0);
    const missingTeacherTotal = filteredClassrooms.reduce((sum, item) => sum + (item.missingTeachers || 0), 0);
    const uncoveredShifts = filteredDuties.filter((item) => item.uncovered).length;

    const responseData = {
      date,
      classrooms: filteredClassrooms,
      duties: filteredDuties,
      shifts,
      replacements,
      teacherShortages: filteredShortages,
      missingTeacherTotal,
      uncoveredShifts,
      summary: {
        totalClassrooms: filteredClassrooms.length,
        teacherShortages: missingTeacherTotal,
        uncoveredShifts,
        activeReplacements: replacements.length
      }
    };
    res.json({ success: true, data: responseData, ...responseData });
  } catch (error) { respond(res, error); }
};

const getTimetable = async (req, res) => {
  try {
    assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const { startDate = getWorkDate(), days = 7, schoolYear, role, classroomId, employeeId, shiftId } = req.query;
    if (!isValidWorkDate(startDate)) throw fail('Ngày bắt đầu không hợp lệ');
    const count = Number(days);
    if (!Number.isInteger(count) || count < 1 || count > 31) throw fail('Số ngày xem phải từ 1 đến 31');
    if (classroomId && !id(classroomId)) throw fail('Lớp học không hợp lệ');
    if (employeeId && !id(employeeId)) throw fail('Nhân viên không hợp lệ');
    if (shiftId && !id(shiftId)) throw fail('Ca trực không hợp lệ');

    const campusCtx = getReqCampusContext(req);
    if (classroomId) {
      const clsDoc = await Classroom.findOne({ _id: classroomId, status: 'active', ...tenantFilter }).select('campus campusCode').lean();
      if (!clsDoc) throw fail('Không tìm thấy lớp học', 404);
      if (campusCtx.isBranchLocked) assertCampusWriteAccess(req, clsDoc.campusCode || clsDoc.campus);
    }
    if (employeeId) {
      const empDoc = await Employee.findOne({ _id: employeeId, status: { $ne: 'resigned' }, ...tenantFilter }).select('campus campusCode').lean();
      if (!empDoc) throw fail('Không tìm thấy nhân viên', 404);
      if (campusCtx.isBranchLocked) assertCampusWriteAccess(req, empDoc.campusCode || empDoc.campus);
    }
    if (shiftId) {
      const shiftDoc = await StaffShift.findOne({ _id: shiftId, status: 'active', ...tenantFilter }).select('employeeId').lean();
      if (!shiftDoc) throw fail('Không tìm thấy ca trực', 404);
      if (campusCtx.isBranchLocked && shiftDoc.employeeId) {
        const shiftEmp = await Employee.findOne({ _id: shiftDoc.employeeId, ...tenantFilter }).select('campus campusCode').lean();
        if (shiftEmp) assertCampusWriteAccess(req, shiftEmp.campusCode || shiftEmp.campus);
      }
    }

    const data = await getStaffingTimetable({
      startDate,
      daysCount: count,
      schoolYear,
      role,
      classroomId,
      employeeId,
      shiftId,
      context: req
    });

    const targetCampus = resolveEffectiveReadCampus(req);
    if (targetCampus) {
      const [clsIds, empDocs] = await Promise.all([
        getScopedClassroomIds(req, tenantFilter),
        Employee.find(
          mergeFilterWithCampus({ status: { $ne: 'resigned' }, ...tenantFilter }, buildCampusMongoCondition(targetCampus))
        )
          .select('_id')
          .lean()
      ]);
      const classSet = new Set((clsIds || []).map(String));
      const empSet = new Set(empDocs.map((e) => String(e._id)));
      data.classes = (data.classes || []).filter((c) => classSet.has(String(c._id)));
      data.timetable = (data.timetable || []).map((day) => {
        const dayClasses = (day.classrooms || []).filter((c) => classSet.has(String(c._id)));
        const dayDuties = (day.duties || []).filter((d) => empSet.has(String(d.employeeId)));
        return {
          ...day,
          classrooms: dayClasses,
          duties: dayDuties,
          shortages:
            dayClasses.filter((c) => c.quotaStatus === 'shortage').length +
            dayDuties.filter((d) => d.quotaStatus === 'shortage').length
        };
      });
    }

    res.json({ success: true, data, ...data });
  } catch (error) { respond(res, error); }
};

const getMyStaffing = async (req, res) => {
  try {
    assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const date = getWorkDate(req.query.date);
    const employee = await Employee.findOne({ userId: req.user._id, ...tenantFilter }).lean();
    if (!employee) {
      const emptyPayload = { date, classrooms: [], shifts: [], replacements: [], duties: [] };
      return res.json({ success: true, data: emptyPayload, ...emptyPayload });
    }
    const [snapshot, shifts, replacements] = await Promise.all([
      getStaffingSnapshot(date, req),
      StaffShift.find({ employeeId: employee._id, status: 'active', validFrom: { $lte: date }, validUntil: { $gte: date }, ...tenantFilter }).sort({ startTime: 1 }).lean(),
      StaffReplacement.find({ replacementEmployeeId: employee._id, date, status: 'active', ...tenantFilter })
        .populate({ path: 'absentEmployeeId', match: tenantFilter, select: 'fullName employeeCode' })
        .populate({ path: 'classroomId', match: tenantFilter, select: 'name' })
        .populate({ path: 'shiftId', match: tenantFilter, select: 'name startTime endTime' })
        .lean()
    ]);

    const coveringClassroomIds = new Set(
      replacements
        .filter((r) => r.kind === 'classroom' && r.classroomId)
        .map((r) => String(r.classroomId?._id || r.classroomId))
    );

    const currentUserId = String(req.user._id);
    const currentEmployeeId = String(employee._id);

    const classrooms = snapshot.classrooms
      .filter((item) => (item.supportTeacherIds || []).some((id) => String(id) === currentUserId) ||
                        (item.homeroomTeacherId && String(item.homeroomTeacherId) === currentUserId) ||
                        coveringClassroomIds.has(String(item._id)))
      .map((item) => ({
        ...item,
        isCovering: coveringClassroomIds.has(String(item._id))
      }));

    const myDuties = (snapshot.duties || []).filter((duty) =>
      (duty.employeeId && String(duty.employeeId) === currentEmployeeId) ||
      (duty.replacement?._id && String(duty.replacement._id) === currentEmployeeId)
    );

    const payload = { date, classrooms, shifts, replacements, duties: myDuties };
    res.json({ success: true, data: payload, ...payload });
  } catch (error) { respond(res, error); }
};

const assignClassroomStaff = async (req, res) => {
  try {
    assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const { homeroomTeacherId, supportTeacherIds = [], requiredTeachers = 1, teachingWeekdays = [1, 2, 3, 4, 5] } = req.body || {};
    if (!id(req.params.id)) throw fail('Lớp học không hợp lệ', 400);
    if (homeroomTeacherId && !id(homeroomTeacherId)) throw fail('Giáo viên chủ nhiệm không hợp lệ');
    if (!Array.isArray(supportTeacherIds) || supportTeacherIds.some((item) => !id(item))) throw fail('Danh sách giáo viên hỗ trợ không hợp lệ');
    if (!Number.isInteger(Number(requiredTeachers)) || Number(requiredTeachers) < 1 || Number(requiredTeachers) > 25) throw fail('Số giáo viên định biên phải từ 1 đến 25');
    if (!Array.isArray(teachingWeekdays) || !teachingWeekdays.length || teachingWeekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) throw fail('Ngày học trong tuần không hợp lệ');

    const teacherIds = [...new Set([homeroomTeacherId, ...supportTeacherIds].filter(Boolean).map(String))];

    const saved = await inTransaction(async (session) => {
      // 1. Re-verify actor in transaction session (cho phép Admin, HR, Ban Giám hiệu và Tổng phụ trách)
      const currentActor = await User.findOne({
        _id: req.user._id,
        role: { $in: ['admin', 'hr', 'principal', 'teacher'] },
        status: 'active',
        ...tenantFilter
      }).session(session);
      if (!currentActor) {
        throw fail('Tài khoản thực hiện thao tác không còn quyền quản lý hoặc đã bị khóa/hạ quyền', 403);
      }
      if (currentActor.role === 'teacher') {
        const directPos = String(currentActor.employeeInfo?.position || req.user?.employeeInfo?.position || '').trim().toLowerCase();
        let isSupervisor = ['head_teacher', 'youth_leader', 'general_supervisor'].includes(directPos);
        if (!isSupervisor) {
          const actorEmp = await Employee.findOne({ userId: currentActor._id, ...tenantFilter }).select('position').session(session);
          isSupervisor = ['head_teacher', 'youth_leader', 'general_supervisor'].includes(String(actorEmp?.position || '').trim().toLowerCase());
        }
        if (!isSupervisor) {
          throw fail('Chỉ Quản trị trường, Nhân sự, Ban Giám hiệu hoặc Tổng phụ trách mới có quyền phân công nhân sự lớp', 403);
        }
      }

      const classroom = await Classroom.findOne({ _id: req.params.id, ...tenantFilter }).session(session);
      if (!classroom) throw fail('Không tìm thấy lớp học', 404);
      if (classroom.status !== 'active') throw fail('Không thể phân công cho lớp đã lưu trữ', 409);
      const validClassCampus = assertCampusWriteAccess(req, classroom.campusCode || classroom.campus);

      // Check alien employee link on teachers (supports both User._id and unlinked Employee._id)
      if (teacherIds.length) {
        const unscopedEmps = await Employee.find({
          $or: [{ userId: { $in: teacherIds } }, { _id: { $in: teacherIds } }]
        }).select('_id tenantId userId').session(session);
        const isSaaS = Boolean(req.tenantId);
        for (const meta of unscopedEmps) {
          const same = isSaaS
            ? Boolean(meta.tenantId && String(meta.tenantId) === String(req.tenantId))
            : (meta.tenantId === null || meta.tenantId === undefined);
          if (!same) {
            throw fail('Phát hiện liên kết hồ sơ nhân sự ngoại lai không hợp lệ', 409);
          }
        }
      }

      const rawProfiles = teacherIds.length
        ? await Employee.find({
            $or: [{ userId: { $in: teacherIds } }, { _id: { $in: teacherIds } }],
            status: 'active',
            ...tenantFilter
          })
            .populate({ path: 'userId', match: tenantFilter, select: 'role status profile username' })
            .session(session)
        : [];

      const resolvedTeacherEntries = [];
      const linkedUserIdsToTouch = [];
      let resolvedHomeroomId = homeroomTeacherId ? String(homeroomTeacherId) : null;

      for (const reqTid of teacherIds) {
        const tidStr = String(reqTid);
        const matchedEmp = rawProfiles.find(
          (e) => (e.userId?._id && String(e.userId._id) === tidStr) || String(e._id) === tidStr
        );
        if (!matchedEmp) {
          throw fail('Chỉ phân công giáo viên đang làm việc hợp lệ');
        }
        if (matchedEmp.userId) {
          if (matchedEmp.userId.role !== 'teacher' || matchedEmp.userId.status !== 'active') {
            throw fail('Chỉ phân công giáo viên đang làm việc và có tài khoản hợp lệ');
          }
          const canonicalUid = String(matchedEmp.userId._id);
          linkedUserIdsToTouch.push(matchedEmp.userId._id);
          if (resolvedHomeroomId === tidStr) resolvedHomeroomId = canonicalUid;
          resolvedTeacherEntries.push({
            canonicalId: canonicalUid,
            employee: matchedEmp
          });
        } else {
          const isTeaching =
            matchedEmp.payrollRole === 'teacher' ||
            ['teacher', 'assistant_teacher', 'head_teacher', 'youth_leader'].includes(matchedEmp.position);
          if (!isTeaching) {
            throw fail('Chỉ phân công nhân sự thuộc nhóm Giáo viên / Bảo mẫu đứng lớp');
          }
          const canonicalEid = String(matchedEmp._id);
          if (resolvedHomeroomId === tidStr) resolvedHomeroomId = canonicalEid;
          resolvedTeacherEntries.push({
            canonicalId: canonicalEid,
            employee: matchedEmp
          });
        }
      }

      const profiles = resolvedTeacherEntries.map((x) => x.employee);
      const canonicalTeacherIds = [...new Set(resolvedTeacherEntries.map((x) => x.canonicalId))];

      if (getReqCampusContext(req).isBranchLocked) {
        const hasCrossCampusTeacher = profiles.some(
          (emp) => !recordMatchesCampus(validClassCampus.campus, emp.campus, emp.campusCode)
        );
        if (hasCrossCampusTeacher) {
          throw fail(`Không thể phân công giáo viên thuộc phân hiệu khác vào lớp thuộc "${validClassCampus.name}"`, 403);
        }
      }

      if (await StaffHandover.exists({ employeeId: { $in: profiles.map((employee) => employee._id) }, kind: 'resignation', status: 'scheduled', ...tenantFilter }).session(session)) {
        throw fail('Giáo viên đã hẹn nghỉ việc. Không thể phân công lớp mới.', 409);
      }

      // Homeroom constraint: teacher can only be homeroom teacher for max 1 class in the academic year
      if (resolvedHomeroomId) {
        const existingHomeroom = await Classroom.findOne({
          _id: { $ne: classroom._id },
          schoolYear: classroom.schoolYear,
          status: 'active',
          homeroomTeacherId: resolvedHomeroomId,
          ...tenantFilter
        }).session(session).select('name').lean();
        if (existingHomeroom) throw fail(`Giáo viên này đã làm giáo viên chủ nhiệm lớp ${existingHomeroom.name} trong năm học ${classroom.schoolYear}. Mỗi giáo viên chỉ được chủ nhiệm 1 lớp/năm học.`, 409);
      }

      // Ràng buộc trùng lịch:
      // - Giáo viên đang giữ vai trò CHỦ NHIỆM (homeroom) ở một lớp khác có ngày học trùng lịch thì không được gán sang lớp này.
      // - Giáo viên được chọn làm CHỦ NHIỆM lớp này cũng không được đang đứng lớp khác có ngày học trùng lịch.
      // - Riêng Giáo viên phụ lớp / Bảo mẫu / GV bộ môn (chỉ giữ vai trò 'support' ở các lớp) ĐƯỢC PHÉP hỗ trợ nhiều lớp cùng tuần.
      const conflicts = canonicalTeacherIds.length
        ? await Classroom.find({
            _id: { $ne: classroom._id },
            schoolYear: classroom.schoolYear,
            status: 'active',
            ...tenantFilter,
            $or: [
              { homeroomTeacherId: { $in: canonicalTeacherIds } },
              { teachers: { $elemMatch: { teacherId: { $in: canonicalTeacherIds }, role: 'homeroom' } } }
            ]
          }).session(session).select('name teachingWeekdays').lean()
        : [];

      for (const conflict of conflicts) {
        const conflictDays = conflict.teachingWeekdays || [1, 2, 3, 4, 5];
        const sharedDays = teachingWeekdays.filter((d) => conflictDays.includes(d));
        if (sharedDays.length > 0) {
          throw fail(`Giáo viên đã được phân công lớp ${conflict.name} có ngày học trùng lịch (${sharedDays.join(', ')}) trong năm học này`, 409);
        }
      }

      // Coordination conditional write on linked teacher Users
      if (linkedUserIdsToTouch.length) {
        const uniqueLinkedIds = [...new Set(linkedUserIdsToTouch.map(String))];
        const updatedTeachers = await User.updateMany(
          {
            _id: { $in: uniqueLinkedIds },
            role: 'teacher',
            status: 'active',
            ...tenantFilter
          },
          { $inc: { assignmentVersion: 1 } },
          { session }
        );
        if (updatedTeachers.matchedCount !== uniqueLinkedIds.length) {
          throw fail('Chỉ phân công giáo viên đang làm việc và có tài khoản hợp lệ');
        }
      }

      const before = classroom.toObject();
      const byCanonical = new Map(resolvedTeacherEntries.map((entry) => [entry.canonicalId, entry.employee]));
      classroom.homeroomTeacherId = resolvedHomeroomId || null;
      classroom.teachers = [
        ...(classroom.teachers || []).filter((entry) => entry.role === 'subject' && !canonicalTeacherIds.includes(String(entry.teacherId))),
        ...canonicalTeacherIds.map((cid) => ({
          teacherId: cid,
          teacherName: byCanonical.get(cid).fullName,
          role: cid === String(resolvedHomeroomId) ? 'homeroom' : 'support',
          assignedAt: new Date()
        }))
      ];
      classroom.requiredTeachers = Number(requiredTeachers);
      classroom.teachingWeekdays = [...new Set(teachingWeekdays)];

      await classroom.save({ session });
      const afterObj = classroom.toObject();
      const assignmentSummary = summarizeClassroomStaffAssignment(before, afterObj);
      await credentialService.audit(currentActor, 'CLASSROOM_STAFF_ASSIGNED', Classroom.modelName, classroom._id, before, afterObj, session, assignmentSummary);
      return classroom;
    });

    res.json({ message: 'Đã lưu phân công giáo viên của lớp', data: saved });
  } catch (error) { respond(res, error); }
};

const createShift = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const { employeeId, name, startTime, endTime, weekdays, validFrom, validUntil } = req.body || {};
    if (!id(employeeId) || !String(name || '').trim() || !isValidTime(startTime) || !isValidTime(endTime) || startTime === endTime ||
      !isValidWorkDate(validFrom) || !isValidWorkDate(validUntil) || validUntil < validFrom ||
      !Array.isArray(weekdays) || !weekdays.length || weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) throw fail('Thông tin ca trực không hợp lệ');

    const days = [...new Set(weekdays)];

    const { created, employee } = await inTransaction(async (session) => {
      // 1. Re-verify actor in transaction
      const currentActor = await User.findOne({
        _id: req.user._id,
        role: { $in: ['admin', 'hr'] },
        status: 'active',
        ...tenantFilter
      }).session(session);
      if (!currentActor) throw fail('Tài khoản thực hiện không còn quyền hoặc đã bị khóa/hạ quyền', 403);

      // 2. Re-verify employee in transaction & enforce campus scope
      const emp = await Employee.findOne({ _id: employeeId, ...tenantFilter }).session(session);
      if (!emp || emp.status !== 'active') {
        throw fail('Chỉ phân ca cho nhân viên bếp hoặc bảo vệ đang hoạt động');
      }
      assertCampusWriteAccess(req, emp.campusCode || emp.campus);

      let unscopedUser = null;
      if (emp.userId) {
        unscopedUser = await User.findById(emp.userId).session(session).select('_id tenantId role status').lean();
        const isSaaS = Boolean(req.tenantId);
        const isCrossUser = isSaaS
          ? (!unscopedUser?.tenantId || String(unscopedUser.tenantId) !== String(req.tenantId))
          : (unscopedUser?.tenantId !== null && unscopedUser?.tenantId !== undefined);
        if (isCrossUser) {
          throw fail('Phát hiện liên kết hồ sơ nhân sự ngoại lai không hợp lệ', 409);
        }
        if (!unscopedUser || !['chef', 'guard'].includes(unscopedUser.role) || unscopedUser.status !== 'active') {
          throw fail('Chỉ phân ca cho nhân viên bếp hoặc bảo vệ đang hoạt động');
        }
      } else if (!['chef', 'guard'].includes(emp.payrollRole)) {
        throw fail('Chỉ phân ca cho nhân viên bếp hoặc bảo vệ đang hoạt động');
      }

      // 3. Re-verify handover in transaction
      if (await StaffHandover.exists({ employeeId, kind: 'resignation', status: 'scheduled', ...tenantFilter }).session(session)) {
        throw fail('Nhân viên đã hẹn nghỉ việc. Không thể phân ca mới.', 409);
      }

      // 4. Write skew coordination on employee
      const touchEmp = await Employee.findOneAndUpdate(
        { _id: employeeId, status: 'active', ...tenantFilter },
        { $inc: { __v: 1 } },
        { session, returnDocument: 'after' }
      );
      if (!touchEmp) throw fail('Không thể phối hợp phân ca', 409);

      // 5. Re-verify overlapping shifts in transaction
      const overlaps = await StaffShift.find({
        employeeId,
        status: 'active',
        validFrom: { $lte: addWorkDays(validUntil, 1) },
        validUntil: { $gte: addWorkDays(validFrom, -1) },
        ...tenantFilter
      }).session(session).lean();
      if (overlaps.some((shift) => sharedShiftDay(shift, { validFrom, validUntil, weekdays: days, startTime, endTime }))) {
        throw fail('Nhân viên đã có ca trong một hoặc nhiều ngày trùng lịch. Hãy kết thúc ca cũ trước.', 409);
      }

      const [shiftDoc] = await StaffShift.create([{
        employeeId,
        role: unscopedUser?.role || emp.payrollRole,
        name: String(name).trim(),
        startTime,
        endTime,
        weekdays: days,
        validFrom,
        validUntil,
        createdBy: currentActor._id,
        tenantId: tenantContext.tenantId || null
      }], { session });

      await credentialService.audit(currentActor, 'STAFF_SHIFT_CREATED', StaffShift.modelName, shiftDoc._id, {}, shiftDoc.toObject(), session);
      return { created: shiftDoc, employee: { userId: unscopedUser } };
    });

    await notifyAssignment(employee.userId?._id, 'Bạn có ca làm mới', `${created.name}: ${startTime}–${endTime}, từ ${validFrom} đến ${validUntil}. Xem lịch phân công để biết các ngày làm.`, req.user._id, `shift-created:${created._id}`, req);
    res.status(201).json({ message: 'Đã phân ca làm việc', data: created });
  } catch (error) { respond(res, error); }
};

const cancelShift = async (req, res) => {
  try {
    assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    if (!id(req.params.id)) throw fail('Ca trực không hợp lệ', 400);

    const { shift, employee } = await inTransaction(async (session) => {
      // 1. Re-verify actor
      const currentActor = await User.findOne({
        _id: req.user._id,
        role: { $in: ['admin', 'hr'] },
        status: 'active',
        ...tenantFilter
      }).session(session);
      if (!currentActor) throw fail('Tài khoản thực hiện không còn quyền hoặc đã bị khóa/hạ quyền', 403);

      if (await StaffReplacement.exists({ shiftId: req.params.id, status: 'active', date: { $gte: getWorkDate() }, ...tenantFilter }).session(session)) {
        throw fail('Ca đã có người thay trong hôm nay hoặc tương lai. Hãy hủy phân công thay thế trước.', 409);
      }

      const before = await StaffShift.findOne({ _id: req.params.id, status: 'active', ...tenantFilter }).session(session).lean();
      if (!before) throw fail('Không tìm thấy ca đang hoạt động', 404);

      const shiftEmp = await Employee.findOne({ _id: before.employeeId, ...tenantFilter }).session(session).select('userId campus campusCode').lean();
      if (shiftEmp && getReqCampusContext(req).isBranchLocked) {
        assertCampusWriteAccess(req, shiftEmp.campusCode || shiftEmp.campus);
      }

      const updated = await StaffShift.findOneAndUpdate(
        { _id: req.params.id, status: 'active', ...tenantFilter },
        { $set: { status: 'cancelled', cancelledAt: new Date(), cancelledBy: currentActor._id }, $inc: { __v: 1 } },
        { returnDocument: 'after', runValidators: true, session }
      );

      await credentialService.audit(currentActor, 'STAFF_SHIFT_CANCELLED', StaffShift.modelName, updated._id, before, updated.toObject(), session);

      return { shift: updated, employee: shiftEmp };
    });

    await notifyAssignment(employee?.userId, 'Ca làm đã kết thúc', `Ca ${shift.name} (${shift.validFrom}–${shift.validUntil}) đã được kết thúc.`, req.user._id, `shift-cancelled:${shift._id}`, req);
    res.json({ message: 'Đã kết thúc phân ca', data: shift });
  } catch (error) { respond(res, error); }
};

const createReplacement = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const { date, kind, classroomId, shiftId, absentEmployeeId, replacementEmployeeId, note = '' } = req.body || {};
    if (!isValidWorkDate(date) || !['classroom', 'shift'].includes(kind) || !id(absentEmployeeId) || !id(replacementEmployeeId) ||
      String(absentEmployeeId) === String(replacementEmployeeId) || String(note).length > 500) {
      throw fail('Thông tin thay thế không hợp lệ. Không được phân công tự thay chính mình.');
    }

    const { created, target, replacement } = await inTransaction(async (session) => {
      // 1. Re-verify actor
      const currentActor = await User.findOne({
        _id: req.user._id,
        role: { $in: ['admin', 'hr'] },
        status: 'active',
        ...tenantFilter
      }).session(session);
      if (!currentActor) throw fail('Tài khoản thực hiện không còn quyền hoặc đã bị khóa/hạ quyền', 403);

      const [absent, repl] = await Promise.all([
        Employee.findOne({ _id: absentEmployeeId, ...tenantFilter }).session(session),
        Employee.findOne({ _id: replacementEmployeeId, ...tenantFilter }).session(session)
      ]);

      if (!absent || !repl || repl.status !== 'active') {
        throw fail('Nhân viên thay thế phải đang làm việc');
      }
      if (getReqCampusContext(req).isBranchLocked) {
        assertCampusWriteAccess(req, absent.campusCode || absent.campus);
        assertCampusWriteAccess(req, repl.campusCode || repl.campus);
      }

      const [absentUserMeta, replUserMeta] = await Promise.all([
        absent.userId ? User.findById(absent.userId).session(session).select('_id tenantId role status').lean() : Promise.resolve(null),
        repl.userId ? User.findById(repl.userId).session(session).select('_id tenantId role status').lean() : Promise.resolve(null)
      ]);
      const isSaaS = Boolean(req.tenantId);
      const isCross = (u) => {
        if (!u) return false;
        if (isSaaS) return !u.tenantId || String(u.tenantId) !== String(req.tenantId);
        return u.tenantId !== null && u.tenantId !== undefined;
      };
      if (isCross(absentUserMeta) || isCross(replUserMeta)) {
        throw fail('Phát hiện liên kết hồ sơ nhân sự ngoại lai không hợp lệ', 409);
      }
      if (repl.userId && (!replUserMeta || replUserMeta.status !== 'active')) {
        throw fail('Nhân viên thay thế phải đang làm việc');
      }

      const leaves = await LeaveRequest.find({ employeeId: absentEmployeeId, status: 'approved', ...tenantFilter }).session(session).select('startDate endDate workDates status').lean();
      const isAbsentByLeaveOrStatus =
        leaves.some((leave) => leaveOn(leave, date)) ||
        absent.status === 'on_leave' ||
        (absentUserMeta && absentUserMeta.status !== 'active');
      if (!isAbsentByLeaveOrStatus) {
        throw fail('Chỉ phân người thay khi nhân viên vắng có đơn nghỉ đã duyệt, đang tạm nghỉ dài hạn hoặc tạm ngưng công tác trong ngày này', 409);
      }

      const replacementLeaves = await LeaveRequest.find({ employeeId: replacementEmployeeId, status: 'approved', ...tenantFilter }).session(session).select('startDate endDate workDates status').lean();
      if (replacementLeaves.some((leave) => leaveOn(leave, date))) {
        throw fail('Người thay cũng đang nghỉ phép trong ngày này', 409);
      }

      let tgt;
      const absentEffectiveRole = absentUserMeta?.role || absent.payrollRole;
      const replEffectiveRole = replUserMeta?.role || repl.payrollRole;
      const absentCanonicalId = absentUserMeta?._id || absent._id;
      const replCanonicalId = replUserMeta?._id || repl._id;

      if (kind === 'classroom') {
        if (!id(classroomId) || absentEffectiveRole !== 'teacher' || replEffectiveRole !== 'teacher') {
          throw fail('Thay lớp chỉ áp dụng cho giáo viên');
        }
        tgt = await Classroom.findOne({ _id: classroomId, status: 'active', ...tenantFilter }).session(session);
        if (tgt && getReqCampusContext(req).isBranchLocked) {
          assertCampusWriteAccess(req, tgt.campusCode || tgt.campus);
        }
        const classAssignedIds = [tgt?.homeroomTeacherId, ...(tgt?.teachers || []).map((entry) => entry.teacherId)]
          .filter(Boolean)
          .map(String);
        if (!tgt || (!classAssignedIds.includes(String(absentCanonicalId)) && !classAssignedIds.includes(String(absent._id)))) {
          throw fail('Giáo viên vắng không được phân công lớp này');
        }
        if (!(tgt.teachingWeekdays || [1, 2, 3, 4, 5]).includes(weekdayOf(date))) {
          throw fail('Lớp không có lịch học trong ngày này');
        }
        const replCandidateIds = [replCanonicalId, repl._id].filter(Boolean);
        // Cho phép Giáo viên phụ lớp (support) ở lớp khác hoặc GV của lớp nghỉ học ngày hôm đó được phân công dạy thay hỗ trợ;
        // chỉ chặn nếu giáo viên thay đang là GV Chủ nhiệm (homeroom) của một lớp khác có lịch học trùng ngày này.
        const conflictingHomeroom = await Classroom.findOne({
          _id: { $ne: tgt._id },
          status: 'active',
          schoolYear: tgt.schoolYear,
          ...tenantFilter,
          $or: [
            { homeroomTeacherId: { $in: replCandidateIds } },
            { teachers: { $elemMatch: { teacherId: { $in: replCandidateIds }, role: 'homeroom' } } }
          ]
        })
          .select('name teachingWeekdays')
          .session(session)
          .lean();
        if (conflictingHomeroom && (conflictingHomeroom.teachingWeekdays || [1, 2, 3, 4, 5]).includes(weekdayOf(date))) {
          throw fail(`Giáo viên thay đang là GV Chủ nhiệm lớp ${conflictingHomeroom.name} có lịch học trùng ngày ${date}`, 409);
        }
      } else {
        if (!id(shiftId) || !['chef', 'guard'].includes(absentEffectiveRole) || replEffectiveRole !== absentEffectiveRole) {
          throw fail('Người thay ca phải cùng vai trò bếp hoặc bảo vệ');
        }
        tgt = await StaffShift.findOne({ _id: shiftId, status: 'active', employeeId: absentEmployeeId, ...tenantFilter }).session(session);
        if (!tgt || !worksOn(tgt, date)) {
          throw fail('Nhân viên vắng không có ca này trong ngày đã chọn');
        }
        const ownShifts = await StaffShift.find({ employeeId: replacementEmployeeId, status: 'active', validFrom: { $lte: date }, validUntil: { $gte: date }, ...tenantFilter }).session(session).lean();
        if (ownShifts.some((shift) => worksOn(shift, date))) {
          throw fail('Người thay đã có ca làm trong ngày này', 409);
        }
      }

      if (await StaffReplacement.exists({ date, replacementEmployeeId, status: 'active', ...tenantFilter }).session(session)) {
        throw fail('Người thay đã nhận một phân công khác trong ngày', 409);
      }

      // Coordination conditional write on replacement and absent employee documents
      await Employee.findOneAndUpdate({ _id: replacementEmployeeId, status: 'active', ...tenantFilter }, { $inc: { __v: 1 } }, { session });
      await Employee.findOneAndUpdate({ _id: absentEmployeeId, ...tenantFilter }, { $inc: { __v: 1 } }, { session });

      const [createdDoc] = await StaffReplacement.create([{
        date,
        kind,
        classroomId: kind === 'classroom' ? tgt._id : null,
        shiftId: kind === 'shift' ? tgt._id : null,
        absentEmployeeId,
        replacementEmployeeId,
        note: String(note).trim(),
        createdBy: currentActor._id,
        tenantId: tenantContext.tenantId || null
      }], { session });

      await credentialService.audit(currentActor, 'STAFF_REPLACEMENT_CREATED', StaffReplacement.modelName, createdDoc._id, {}, createdDoc.toObject(), session);
      return {
        created: createdDoc,
        target: tgt,
        absentEmp: absent,
        absentUserId: absentUserMeta?._id || absent.userId || null,
        replacementEmp: repl,
        replacement: { userId: replUserMeta }
      };
    });

    await notifyAssignment(replacement.userId?._id, 'Bạn được phân công thay thế', `Ngày ${date}: ${kind === 'classroom' ? `phụ trách lớp ${target.name}` : `thay ca ${target.name}`}.${note ? ` Ghi chú: ${note}` : ''}`, req.user._id, `replacement-created:${created._id}`, req);
    if (kind === 'classroom') {
      dispatchTeacherAbsenceAlerts({
        eventType: TEACHER_ABSENCE_EVENTS.REPLACEMENT_ASSIGNED,
        teacherName: created && target ? (await Employee.findById(absentEmployeeId).select('fullName').lean())?.fullName || 'Giáo viên' : 'Giáo viên',
        employeeId: absentEmployeeId,
        userId: replacement.userId?._id || null,
        startDate: date,
        endDate: date,
        reason: note,
        replacementTeacherName: (await Employee.findById(replacementEmployeeId).select('fullName').lean())?.fullName || 'Giáo viên dạy thay',
        actorId: req.user._id,
        tenantId: tenantContext.tenantId || null,
        tenantFilter,
        dedupeToken: `replacement-assigned:${created._id}`
      }).catch(() => {});
    }
    res.status(201).json({ message: 'Đã phân người thay thế', data: created });
  } catch (error) { respond(res, error); }
};

const cancelReplacement = async (req, res) => {
  try {
    assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    if (!id(req.params.id)) throw fail('Phân công thay thế không hợp lệ', 400);

    const { item, employee } = await inTransaction(async (session) => {
      // 1. Re-verify actor
      const currentActor = await User.findOne({
        _id: req.user._id,
        role: { $in: ['admin', 'hr'] },
        status: 'active',
        ...tenantFilter
      }).session(session);
      if (!currentActor) throw fail('Tài khoản thực hiện không còn quyền hoặc đã bị khóa/hạ quyền', 403);

      const before = await StaffReplacement.findOne({ _id: req.params.id, status: 'active', ...tenantFilter }).session(session).lean();
      if (!before) throw fail('Không tìm thấy phân công thay thế', 404);

      const emp = await Employee.findOne({ _id: before.replacementEmployeeId, ...tenantFilter }).session(session).select('userId campus campusCode').lean();
      if (getReqCampusContext(req).isBranchLocked) {
        if (emp) assertCampusWriteAccess(req, emp.campusCode || emp.campus);
        if (before.classroomId) {
          const cls = await Classroom.findOne({ _id: before.classroomId, ...tenantFilter }).session(session).select('campus campusCode').lean();
          if (cls) assertCampusWriteAccess(req, cls.campusCode || cls.campus);
        }
      }

      const updated = await StaffReplacement.findOneAndUpdate(
        { _id: req.params.id, status: 'active', ...tenantFilter },
        { $set: { status: 'cancelled', cancelledAt: new Date(), cancelledBy: currentActor._id }, $inc: { __v: 1 } },
        { returnDocument: 'after', runValidators: true, session }
      );

      await credentialService.audit(currentActor, 'STAFF_REPLACEMENT_CANCELLED', StaffReplacement.modelName, updated._id, before, updated.toObject(), session);

      return { item: updated, employee: emp };
    });

    await notifyAssignment(employee?.userId, 'Đã hủy phân công thay thế', `Phân công thay thế ngày ${item.date} đã được hủy.`, req.user._id, `replacement-cancelled:${item._id}`, req);
    res.json({ message: 'Đã hủy phân công thay thế', data: item });
  } catch (error) { respond(res, error); }
};

module.exports = { getStaffing, getTimetable, getMyStaffing, assignClassroomStaff, createShift, cancelShift, createReplacement, cancelReplacement };
