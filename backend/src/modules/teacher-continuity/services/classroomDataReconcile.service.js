'use strict';

/**
 * @fileoverview Dịch vụ Tự động Phục hồi, Làm sạch Dữ liệu Mồ côi & Tiếp quản Lớp khi Thiếu Giáo viên
 * (`classroomDataReconcile.service.js`).
 *
 * Đảm bảo tính toàn vẹn ACID (`runSafeTransaction`):
 * 1. Gỡ sạch các tham chiếu `homeroomTeacherId` / `teachers[]` mồ côi (giáo viên đã bị xóa, đã nghỉ việc
 *    `resigned`, tài khoản đã thu hồi `inactive` hoặc đã đổi sang vai trò khác không đứng lớp).
 * 2. Tự động bù tên hiển thị `teacherName` bị thiếu trên `Classroom.teachers` và đồng bộ lại sĩ số thực tế
 *    `statistics.currentStudents` / `male` / `female` khi phát hiện lệch dữ liệu.
 * 3. Hỗ trợ đôn nhanh Giáo viên phụ lớp (`support`) đủ điều kiện lên làm Giáo viên Chủ nhiệm (`homeroom`)
 *    khi lớp bị khuyết GVCN, kèm ghi `AuditLog` và gửi thông báo cho HR, Tổng phụ trách & Giáo viên tiếp nhận.
 */

const mongoose = require('mongoose');
const Classroom = require('../../../models/zone3_school/Classroom');
const Student = require('../../../models/zone3_school/Student');
const Employee = require('../../../models/zone2_hr/Employee');
const User = require('../../../models/zone1_system/User');
const Notification = require('../../../models/zone1_system/Notification');
const AuditLog = require('../../../models/zone1_system/AuditLog');
const { runSafeTransaction } = require('../../../utils/safeTransaction');
const {
  assertCampusWriteAccess,
  buildCampusMongoCondition,
  mergeFilterWithCampus,
  resolveEffectiveReadCampus
} = require('../../../services/campusScopeService');
const { SUPERVISOR_TEACHER_POSITIONS } = require('../teacherContinuity.constants');

const isObjId = (val) => Boolean(val && mongoose.isValidObjectId(val));
const EXCLUDED_POSITIONS = new Set(['principal', 'vice_principal', 'admin', ...SUPERVISOR_TEACHER_POSITIONS]);

/**
 * Thực thi đối soát, làm sạch dữ liệu thiếu/mồ côi và (tùy chọn) đôn Giáo viên phụ lớp lên tiếp quản Chủ nhiệm.
 *
 * @param {Object} params
 * @param {Object} params.req - Express Request đã xác thực
 * @param {Object} params.tenantFilter
 * @param {import('mongoose').Types.ObjectId|string|null} [params.tenantId]
 * @param {string|null} [params.classroomId] - Nếu truyền, chỉ xử lý lớp được chọn
 * @param {string|null} [params.promoteTeacherId] - Đôn cụ thể 1 GV phụ trong lớp lên làm GVCN
 * @param {boolean} [params.autoPromoteSupport=false] - Tự động đôn GV phụ hợp lệ cho các lớp khuyết GVCN
 * @returns {Promise<Object>}
 */
const reconcileMissingClassroomTeacherData = async ({
  req,
  tenantFilter = {},
  tenantId = null,
  classroomId = null,
  promoteTeacherId = null,
  autoPromoteSupport = false
}) => {
  if (classroomId && !isObjId(classroomId)) {
    const err = new Error('ID lớp học không hợp lệ');
    err.statusCode = 400;
    throw err;
  }
  if (promoteTeacherId && !isObjId(promoteTeacherId)) {
    const err = new Error('ID giáo viên tiếp quản không hợp lệ');
    err.statusCode = 400;
    throw err;
  }

  const targetCampus = resolveEffectiveReadCampus(req);
  const baseClassFilter = {
    ...tenantFilter,
    status: 'active',
    ...(classroomId ? { _id: classroomId } : {})
  };
  const scopedClassFilter = targetCampus
    ? mergeFilterWithCampus(baseClassFilter, buildCampusMongoCondition(targetCampus))
    : baseClassFilter;

  const outcome = await runSafeTransaction(async (session) => {
    const sessionOpt = session ? { session } : undefined;
    const classrooms = await Classroom.find(scopedClassFilter).session(session || null);
    if (classroomId && !classrooms.length) {
      const err = new Error('Không tìm thấy lớp học đang hoạt động trong phạm vi quản lý');
      err.statusCode = 404;
      throw err;
    }

    for (const cls of classrooms) {
      assertCampusWriteAccess(req, cls.campusCode || cls.campus);
    }

    const [allTeachersUsers, allEmployees, allActiveHomerooms, studentGenderAgg] = await Promise.all([
      User.find({ ...tenantFilter })
        .select('_id username role status profile.fullName employeeInfo.position')
        .session(session || null)
        .lean(),
      Employee.find({ ...tenantFilter })
        .select('_id userId fullName position payrollRole status')
        .session(session || null)
        .lean(),
      Classroom.find({ ...tenantFilter, status: 'active', homeroomTeacherId: { $ne: null } })
        .select('_id schoolYear homeroomTeacherId')
        .session(session || null)
        .lean(),
      classrooms.length
        ? (() => {
            const agg = Student.aggregate([
              {
                $match: {
                  ...tenantFilter,
                  classroomId: { $in: classrooms.map((c) => c._id) },
                  status: { $in: ['enrolled', 'temporarily_absent'] }
                }
              },
              {
                $group: {
                  _id: { classroomId: '$classroomId', gender: '$gender' },
                  count: { $sum: 1 }
                }
              }
            ]);
            return session ? agg.session(session) : agg;
          })()
        : Promise.resolve([])
    ]);

    const userById = new Map(allTeachersUsers.map((u) => [String(u._id), u]));
    const empById = new Map(allEmployees.map((e) => [String(e._id), e]));
    const empByUserId = new Map(allEmployees.filter((e) => e.userId).map((e) => [String(e.userId), e]));

    const statsByClassId = new Map();
    for (const row of studentGenderAgg) {
      const cid = String(row._id.classroomId);
      if (!statsByClassId.has(cid)) {
        statsByClassId.set(cid, { currentStudents: 0, male: 0, female: 0 });
      }
      const bucket = statsByClassId.get(cid);
      bucket.currentStudents += row.count;
      if (row._id.gender === 'male') bucket.male += row.count;
      if (row._id.gender === 'female') bucket.female += row.count;
    }

    const busyHomeroomByYear = new Map();
    for (const hc of allActiveHomerooms) {
      busyHomeroomByYear.set(`${hc.schoolYear || ''}:${String(hc.homeroomTeacherId)}`, String(hc._id));
    }

    const resolveValidTeacherIdentity = (rawId) => {
      if (!isObjId(rawId)) return null;
      const idStr = String(rawId);
      const u = userById.get(idStr) || null;
      const e = u ? (empByUserId.get(idStr) || null) : (empById.get(idStr) || null);
      const linkedU = !u && e?.userId ? (userById.get(String(e.userId)) || null) : null;
      const effUser = u || linkedU;

      if (!effUser && !e) return null;
      if (e?.status === 'resigned') return null;
      if (effUser && (effUser.status === 'inactive' || effUser.role !== 'teacher')) return null;
      if (!effUser && e && e.payrollRole !== 'teacher' && !['teacher', 'assistant_teacher'].includes(e.position)) {
        return null;
      }
      const pos = String(e?.position || effUser?.employeeInfo?.position || '').trim().toLowerCase();
      return {
        canonicalId: effUser ? effUser._id : e._id,
        canonicalIdStr: String(effUser ? effUser._id : e._id),
        userId: effUser ? effUser._id : null,
        name: effUser?.profile?.fullName || e?.fullName || effUser?.username || 'Giáo viên',
        canBeHomeroom: !EXCLUDED_POSITIONS.has(pos) && e?.status !== 'on_leave' && effUser?.status !== 'suspended'
      };
    };

    const cleanedClasses = [];
    const promotedClasses = [];
    const notifications = [];

    for (const cls of classrooms) {
      const cid = String(cls._id);
      const beforeSnap = {
        homeroomTeacherId: cls.homeroomTeacherId,
        teachersCount: (cls.teachers || []).length,
        currentStudents: cls.statistics?.currentStudents || 0
      };
      let mutated = false;

      // Bước 1: Kiểm tra & làm sạch homeroomTeacherId mồ côi
      const validHomeroom = cls.homeroomTeacherId ? resolveValidTeacherIdentity(cls.homeroomTeacherId) : null;
      if (cls.homeroomTeacherId && !validHomeroom) {
        cls.homeroomTeacherId = null;
        busyHomeroomByYear.delete(`${cls.schoolYear || ''}:${String(beforeSnap.homeroomTeacherId)}`);
        mutated = true;
      } else if (validHomeroom && String(cls.homeroomTeacherId) !== validHomeroom.canonicalIdStr) {
        cls.homeroomTeacherId = validHomeroom.canonicalId;
        mutated = true;
      }

      // Bước 2: Làm sạch mảng teachers[] (gỡ bản ghi mồ côi/trùng lặp & bù thiếu teacherName)
      const dedupedTeachers = [];
      const seenTeacherIds = new Set();
      for (const entry of cls.teachers || []) {
        const resolved = resolveValidTeacherIdentity(entry?.teacherId);
        if (!resolved) {
          mutated = true;
          continue;
        }
        if (seenTeacherIds.has(resolved.canonicalIdStr)) {
          mutated = true;
          continue;
        }
        seenTeacherIds.add(resolved.canonicalIdStr);
        const expectedRole =
          cls.homeroomTeacherId && resolved.canonicalIdStr === String(cls.homeroomTeacherId)
            ? 'homeroom'
            : entry.role === 'subject'
              ? 'subject'
              : 'support';
        if (
          String(entry.teacherId) !== resolved.canonicalIdStr ||
          entry.teacherName !== resolved.name ||
          entry.role !== expectedRole
        ) {
          mutated = true;
        }
        dedupedTeachers.push({
          teacherId: resolved.canonicalId,
          teacherName: resolved.name,
          role: expectedRole,
          assignedAt: entry.assignedAt || new Date()
        });
      }

      if (
        validHomeroom &&
        cls.homeroomTeacherId &&
        !seenTeacherIds.has(validHomeroom.canonicalIdStr)
      ) {
        dedupedTeachers.unshift({
          teacherId: validHomeroom.canonicalId,
          teacherName: validHomeroom.name,
          role: 'homeroom',
          assignedAt: new Date()
        });
        mutated = true;
      }

      // Bước 3: Đôn Giáo viên phụ lớp lên làm GV Chủ nhiệm nếu lớp đang khuyết GVCN và được yêu cầu
      if (!cls.homeroomTeacherId && (autoPromoteSupport || (classroomId && promoteTeacherId))) {
        const candidateEntry = dedupedTeachers.find((t) => {
          if (t.role !== 'support') return false;
          if (promoteTeacherId && String(t.teacherId) !== String(promoteTeacherId)) return false;
          const identity = resolveValidTeacherIdentity(t.teacherId);
          if (!identity?.canBeHomeroom) return false;
          const busyInClass = busyHomeroomByYear.get(`${cls.schoolYear || ''}:${identity.canonicalIdStr}`);
          return !busyInClass || busyInClass === cid;
        });

        if (promoteTeacherId && !candidateEntry) {
          const err = new Error('Giáo viên phụ được chọn không thuộc lớp này hoặc đã chủ nhiệm lớp khác trong năm học.');
          err.statusCode = 409;
          throw err;
        }

        if (candidateEntry) {
          const identity = resolveValidTeacherIdentity(candidateEntry.teacherId);
          cls.homeroomTeacherId = identity.canonicalId;
          candidateEntry.role = 'homeroom';
          busyHomeroomByYear.set(`${cls.schoolYear || ''}:${identity.canonicalIdStr}`, cid);
          mutated = true;
          promotedClasses.push({
            classroomId: cls._id,
            className: cls.name,
            promotedTeacherName: identity.name
          });
          if (identity.userId) {
            notifications.push({
              ...(tenantId ? { tenantId } : {}),
              recipientId: identity.userId,
              title: `Bổ nhiệm tiếp quản Chủ nhiệm lớp ${cls.name}`,
              message: `Bạn đã được bổ nhiệm làm Giáo viên Chủ nhiệm lớp ${cls.name} để đảm bảo vận hành lớp liên tục.`,
              type: 'info',
              link: '/dashboard',
              createdBy: req.user._id
            });
          }
        }
      }

      cls.teachers = dedupedTeachers;

      // Bước 4: Đồng bộ lại thống kê sĩ số thực tế nếu bị lệch
      const liveStats = statsByClassId.get(cid) || { currentStudents: 0, male: 0, female: 0 };
      if (
        Number(cls.statistics?.currentStudents || 0) !== liveStats.currentStudents ||
        Number(cls.statistics?.male || 0) !== liveStats.male ||
        Number(cls.statistics?.female || 0) !== liveStats.female
      ) {
        cls.statistics = liveStats;
        mutated = true;
      }

      if (mutated) {
        await cls.save(sessionOpt);
        cleanedClasses.push({ classroomId: cls._id, className: cls.name });
        await AuditLog.create(
          [
            {
              ...(tenantId ? { tenantId } : {}),
              actorId: req.user._id,
              actorUsername: req.user.username || 'staff',
              action: 'CLASSROOM_CONTINUITY_RECONCILED',
              targetType: 'Classroom',
              targetId: cls._id,
              before: beforeSnap,
              after: {
                homeroomTeacherId: cls.homeroomTeacherId,
                teachersCount: cls.teachers.length,
                currentStudents: cls.statistics.currentStudents
              },
              reason: promoteTeacherId
                ? 'Đôn giáo viên phụ lớp tiếp quản chủ nhiệm khi lớp khuyết GVCN'
                : 'Làm sạch dữ liệu giáo viên thiếu/mồ côi và đồng bộ sĩ số lớp'
            }
          ],
          sessionOpt
        );
      }
    }

    return { cleanedClasses, promotedClasses, notifications };
  });

  if (outcome.notifications.length > 0) {
    await Notification.insertMany(outcome.notifications).catch(() => {});
  }

  return {
    reconciledCount: outcome.cleanedClasses.length,
    promotedCount: outcome.promotedClasses.length,
    cleanedClasses: outcome.cleanedClasses,
    promotedClasses: outcome.promotedClasses
  };
};

module.exports = {
  reconcileMissingClassroomTeacherData
};
