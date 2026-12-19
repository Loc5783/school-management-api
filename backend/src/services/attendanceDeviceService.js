'use strict';

/**
 * @fileoverview Service xử lý sự kiện chấm công / điểm danh từ thiết bị phần cứng (Hikvision, Kiosk, Thẻ/Khuôn mặt).
 *
 * Quy tắc nghiệp vụ cốt lõi (đã chuẩn hóa cho cả Học sinh & Nhân viên):
 * 1. Định danh người quẹt (`resolvePersonIdentity`):
 *    - Ưu tiên 1: Tra bảng ánh xạ `AttendanceDevicePersonMapping` (`externalPersonId` -> `EMPLOYEE` / `STUDENT`).
 *    - Ưu tiên 2: Tự động dò khớp theo Mã Nhân viên (`employeeInfo.employeeId` / `Employee.employeeCode`)
 *      hoặc Mã Học sinh (`Student.studentCode`, hỗ trợ cả mã viết liền không dấu gạch ngang `HS2026000001`).
 *    - Ưu tiên 3: Nếu chưa khớp ai, lưu vào `RawAttendanceEvent` với `mappingStatus: 'UNMAPPED'` để Admin gán trên Web.
 * 2. Phân biệt Check-in / Check-out & Chống quẹt đúp 5 phút (`DUPLICATE_PUNCH_COOLDOWN_MS = 300000`):
 *    - Lần quẹt đầu tiên trong ngày = Check-in.
 *    - Các lần quẹt lại trong vòng dưới 5 phút kể từ lúc Check-in = Bỏ qua không ghi thành Check-out (chống camera nhận đúp).
 *    - Các lần quẹt từ phút thứ 5 trở đi = Cập nhật Check-out mới nhất.
 * 3. Tính trạng thái Đi muộn:
 *    - Học sinh: Quẹt Check-in sau `08:00` sáng tính là `late`, từ `08:00` trở về trước tính là `present`.
 *    - Nhân viên: Đối chiếu theo `StaffShift` của nhân sự đó (mặc định `08:00` sáng nếu chưa phân ca).
 */

const User = require('../models/zone1_system/User');
const Tenant = require('../models/zone1_system/Tenant');
const AttendanceAuditLog = require('../models/zone2_hr/AttendanceAuditLog');
const AttendanceRecalculationQueue = require('../models/zone2_hr/AttendanceRecalculationQueue');
const RawAttendanceEvent = require('../models/zone2_hr/RawAttendanceEvent');
const Employee = require('../models/zone2_hr/Employee');
const StaffShift = require('../models/zone2_hr/StaffShift');
const Classroom = require('../models/zone3_school/Classroom');
const Student = require('../models/zone3_school/Student');
const StudentAttendance = require('../models/zone3_school/StudentAttendance');
const StudentGateEvent = require('../models/zone3_school/StudentGateEvent');
const PickupRecord = require('../models/zone3_school/PickupRecord');
const KitchenDayClosing = require('../models/zone5_nutrition/KitchenDayClosing');
const AttendanceDevicePersonMapping = require('../models/zone2_hr/AttendanceDevicePersonMapping');
const OutboxEvent = require('../models/zone1_system/OutboxEvent');
const {
  MAIN_CAMPUS_CODE,
  findCampusInTenant,
  resolveUserCampusContext,
  recordMatchesCampus
} = require('./campusScopeService');
const { queueRecalculation, withTransaction, TimekeepingError } = require('./attendanceAdjustmentService');
const { calculateAttendanceForUserDate } = require('./attendanceCalculationService');
const { normalizePersonCode } = require('./personCodeService');
const { createTrustedTenantContext } = require('./tenantFilterService');
const {
  DEFAULT_SCHOOL_TIMEZONE,
  addWorkDays,
  createDateTime,
  getWorkDate,
  getWorkDateRange,
  isValidWorkDate,
  startOfWorkDate
} = require('../utils/dateHelpers');

// Hằng số nghiệp vụ chấm công thiết bị
const DUPLICATE_PUNCH_COOLDOWN_MS = Number(process.env.ATTENDANCE_PUNCH_COOLDOWN_MS || 5 * 60 * 1000); // 5 phút
const STUDENT_MORNING_LATE_CUTOFF = '08:00';

// Hàng đợi tuần tự nhẹ theo từng cá nhân (FIFO per person) để chống xung đột giao dịch MongoDB (WriteConflict 112 / E11000)
// khi học sinh/nhân viên đi qua 2 camera cổng trường hoặc máy bắn 2 gói tin cách nhau vài mili-giây
const personPunchChains = new Map();

async function runSerializedPerPerson(lockKey, taskFn) {
  if (!lockKey) return taskFn();
  const prev = personPunchChains.get(lockKey) || Promise.resolve();
  let releaseNext;
  const currentChain = new Promise((resolve) => {
    releaseNext = resolve;
  });
  personPunchChains.set(lockKey, prev.then(() => currentChain));

  await prev;
  try {
    return await taskFn();
  } finally {
    releaseNext();
    if (personPunchChains.get(lockKey) === currentChain) {
      personPunchChains.delete(lockKey);
    }
  }
}

/**
 * Sinh toàn bộ biến thể mã định danh Học sinh / Nhân sự trên máy chấm công Hikvision:
 * - Hỗ trợ mã viết liền `HS2026000001` <-> `HS-2026-000001` / `HS-2026-0001` / `HS_2026_000001`
 * - Hỗ trợ mã nhân sự `NV001` <-> `NV-001`, `GV001` <-> `GV-001`, `MCC001` <-> `MCC-001`
 * - Hỗ trợ mã số nguyên khử/đệm số 0 đầu (`"7"` <-> `"007"` / `"0007"`)
 *
 * @param {string} rawCode
 * @returns {string[]}
 */
const buildPersonCodeVariants = (rawCode) => {
  const trimmed = String(rawCode || '').trim();
  if (!trimmed) return [];
  const upper = trimmed.toUpperCase();
  const compact = upper.replace(/[^A-Z0-9]/g, '');
  const variants = new Set([trimmed, upper, trimmed.toLowerCase(), compact].filter(Boolean));

  const yearCodeMatch = /^([A-Z]{2,3})(20\d{2})(\d{1,6})$/.exec(compact);
  if (yearCodeMatch) {
    const pref = yearCodeMatch[1];
    const yr = yearCodeMatch[2];
    const seq = yearCodeMatch[3];
    const seqRaw = String(Number(seq));
    variants.add(`${pref}-${yr}-${seq}`);
    variants.add(`${pref}-${yr}-${seq.padStart(6, '0')}`);
    variants.add(`${pref}-${yr}-${seq.padStart(4, '0')}`);
    variants.add(`${pref}-${yr}-${seq.padStart(3, '0')}`);
    variants.add(`${pref}_${yr}_${seq}`);
    variants.add(`${pref}_${yr}_${seq.padStart(6, '0')}`);
    variants.add(`${pref}-${yr}-${seqRaw.padStart(3, '0')}`);
    variants.add(`${pref}-${yr}-${seqRaw.padStart(4, '0')}`);
    variants.add(`${pref}-${yr}-${seqRaw.padStart(6, '0')}`);
  }

  const prefMatch = /^([A-Z]{2,3})(\d{1,8})$/.exec(compact);
  if (prefMatch) {
    const pref = prefMatch[1];
    const digits = prefMatch[2];
    const numStr = String(Number(digits));
    variants.add(`${pref}-${digits}`);
    variants.add(`${pref}_${digits}`);
    variants.add(`${pref}-${numStr.padStart(3, '0')}`);
    variants.add(`${pref}-${numStr.padStart(4, '0')}`);
    variants.add(`${pref}${numStr.padStart(3, '0')}`);
  }

  if (/^\d{1,6}$/.test(trimmed)) {
    const numStr = String(Number(trimmed));
    variants.add(numStr);
    variants.add(numStr.padStart(3, '0'));
    variants.add(numStr.padStart(4, '0'));
  }

  return [...variants];
};

/**
 * Tra cứu danh tính Học sinh hoặc Nhân viên từ `externalPersonId` trong phạm vi 1 trường (`tenantId`).
 * Kết hợp tuần tự: Bảng ánh xạ thiết bị -> Mã Nhân viên -> Mã Học sinh -> Username nội bộ.
 *
 * @param {object} params
 * @param {import('mongoose').Types.ObjectId | string} params.tenantId
 * @param {string} params.externalPersonId
 * @param {import('mongoose').Types.ObjectId | null} [params.deviceObjectId]
 * @returns {Promise<{ mappingStatus: 'MAPPED'|'UNMAPPED', subjectType: 'EMPLOYEE'|'STUDENT'|'UNKNOWN', userId: any, studentId: any, employeeRecordName?: string }>}
 */
const resolvePersonIdentity = async ({ tenantId, externalPersonId, deviceObjectId = null }) => {
  const cleanExternalId = String(externalPersonId || '').trim();
  if (!cleanExternalId || !tenantId) {
    return { mappingStatus: 'UNMAPPED', subjectType: 'UNKNOWN', userId: null, studentId: null };
  }

  // Bước 1: Ưu tiên tra bảng ánh xạ cấu hình trên giao diện Quản trị Thiết bị
  const mappingQuery = {
    tenantId,
    externalPersonId: cleanExternalId,
    active: true
  };
  let mapping = deviceObjectId
    ? await AttendanceDevicePersonMapping.findOne({ ...mappingQuery, deviceId: deviceObjectId }).lean()
    : null;
  if (!mapping) {
    mapping = await AttendanceDevicePersonMapping.findOne(mappingQuery).lean();
  }

  if (mapping) {
    AttendanceDevicePersonMapping.updateOne(
      { _id: mapping._id },
      { $set: { lastMatchedAt: new Date() } }
    ).exec().catch(() => {});

    if (mapping.subjectType === 'STUDENT') {
      return {
        mappingStatus: 'MAPPED',
        subjectType: 'STUDENT',
        userId: null,
        studentId: mapping.studentId || mapping.subjectId
      };
    }

    let resolvedUserId = mapping.userId || null;
    let employeeRecordName = mapping.metadata?.displayName || '';
    if (!resolvedUserId && mapping.subjectId) {
      const linkedEmp = await Employee.findOne({ _id: mapping.subjectId, tenantId })
        .select('userId fullName status')
        .lean();
      if (linkedEmp) {
        employeeRecordName = linkedEmp.fullName || employeeRecordName;
        if (linkedEmp.userId && linkedEmp.status !== 'resigned') {
          resolvedUserId = linkedEmp.userId;
          AttendanceDevicePersonMapping.updateOne(
            { _id: mapping._id },
            { $set: { userId: linkedEmp.userId } }
          ).exec().catch(() => {});
        } else {
          // Hồ sơ Nhân sự mới kéo từ máy về Web chưa cấp tài khoản User -> không gán nhầm Employee._id vào userId
          resolvedUserId = null;
        }
      } else {
        const directUser = await User.findOne({ _id: mapping.subjectId, tenantId, status: 'active' })
          .select('_id')
          .lean();
        resolvedUserId = directUser ? directUser._id : null;
      }
    }

    return {
      mappingStatus: 'MAPPED',
      subjectType: 'EMPLOYEE',
      userId: resolvedUserId,
      studentId: null,
      employeeRecordName
    };
  }

  // Bước 2: Tự động dò theo Mã Nhân viên (`User.employeeInfo.employeeId` hoặc `Employee.employeeCode`)
  const normalizedCode = (() => {
    try { return normalizePersonCode(cleanExternalId); } catch { return cleanExternalId.toUpperCase(); }
  })();
  const codeCandidates = [...new Set([normalizedCode, ...buildPersonCodeVariants(cleanExternalId)].filter(Boolean))];

  const matchedUser = await User.findOne({
    tenantId,
    status: 'active',
    'employeeInfo.employeeId': { $in: codeCandidates }
  }).select('_id').lean();

  if (matchedUser) {
    return { mappingStatus: 'MAPPED', subjectType: 'EMPLOYEE', userId: matchedUser._id, studentId: null };
  }

  const matchedEmployee = await Employee.findOne({
    tenantId,
    status: { $in: ['active', 'on_leave'] },
    employeeCode: { $in: codeCandidates }
  }).select('userId fullName').lean();

  if (matchedEmployee) {
    return {
      mappingStatus: 'MAPPED',
      subjectType: 'EMPLOYEE',
      userId: matchedEmployee.userId || null,
      studentId: null,
      employeeRecordName: matchedEmployee.fullName || ''
    };
  }

  // Bước 3: Tự động dò theo Mã Học sinh (`Student.studentCode`, thẻ từ `attendanceCardId`, `faceProfileId`)
  const matchedStudent = await Student.findOne({
    tenantId,
    status: 'enrolled',
    $or: [
      { studentCode: { $in: codeCandidates } },
      { attendanceCardId: { $in: codeCandidates } },
      { faceProfileId: { $in: codeCandidates } }
    ]
  }).select('_id').lean();

  if (matchedStudent) {
    return { mappingStatus: 'MAPPED', subjectType: 'STUDENT', userId: null, studentId: matchedStudent._id };
  }

  // Bước 3b: Fallback dò theo tên đăng nhập (`username`) của nhân sự nội bộ đang hoạt động trong trường (loại trừ tài khoản Admin vận hành)
  const matchedStaffByUsername = await User.findOne({
    tenantId,
    status: 'active',
    role: { $in: ['principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'] },
    username: { $in: [cleanExternalId, cleanExternalId.toLowerCase()] }
  }).select('_id').lean();

  if (matchedStaffByUsername) {
    return { mappingStatus: 'MAPPED', subjectType: 'EMPLOYEE', userId: matchedStaffByUsername._id, studentId: null };
  }

  // Bước 4: Chưa khớp -> Đưa vào hàng đợi UNMAPPED để Admin gán trên giao diện Web
  return { mappingStatus: 'UNMAPPED', subjectType: 'UNKNOWN', userId: null, studentId: null };
};

/**
 * Ghi nhận sự kiện thô từ máy chấm công và điều phối sang Điểm danh Học sinh hoặc Chấm công Nhân viên.
 *
 * @param {object} input
 * @returns {Promise<object>}
 */
const ingestDeviceEvent = async (input) => {
  const {
    deviceId,
    deviceObjectId = null,
    externalEventId,
    tenantId,
    externalPersonId,
    occurredAt,
    calculateImmediately = false,
    enableMorningLateCheck = false,
    rawPayload = {}
  } = input;

  const eventType = input.eventType || 'PUNCH';
  const source = input.source || 'DEVICE';
  let userId = input.userId || null;
  let studentId = input.studentId || null;
  let subjectType = input.subjectType || (studentId ? 'STUDENT' : (userId ? 'EMPLOYEE' : null));
  let mappingStatus = input.mappingStatus || (userId || studentId ? 'MAPPED' : 'UNMAPPED');
  let resolvedEmployeeName = '';

  if (!userId && !studentId && externalPersonId && tenantId) {
    let resolved = await resolvePersonIdentity({ tenantId, externalPersonId, deviceObjectId });
    const rawCardCandidate = rawPayload?.cardNo ? String(rawPayload.cardNo).trim() : '';
    if (
      resolved.mappingStatus === 'UNMAPPED' &&
      rawCardCandidate &&
      rawCardCandidate.toUpperCase() !== String(externalPersonId).trim().toUpperCase()
    ) {
      resolved = await resolvePersonIdentity({
        tenantId,
        externalPersonId: rawCardCandidate,
        deviceObjectId
      });
    }
    userId = resolved.userId;
    studentId = resolved.studentId;
    subjectType = resolved.subjectType;
    mappingStatus = resolved.mappingStatus;
    resolvedEmployeeName = resolved.employeeRecordName || '';
  }

  if (!subjectType) {
    subjectType = studentId ? 'STUDENT' : (userId ? 'EMPLOYEE' : 'UNKNOWN');
  }

  const authenticationMethod = input.authenticationMethod || (source === 'FACE' ? 'FACE' : (source === 'CARD' ? 'CARD' : 'UNKNOWN'));
  const vendorEventCode = input.vendorEventCode || null;
  const syncBatchId = input.syncBatchId || null;

  if (!deviceId || !externalEventId) {
    throw new TimekeepingError('Thiếu deviceId hoặc externalEventId của máy chấm công');
  }
  if (!['CHECK_IN', 'CHECK_OUT', 'PUNCH'].includes(eventType)) {
    throw new TimekeepingError('eventType phải là CHECK_IN, CHECK_OUT hoặc PUNCH');
  }
  if (!['DEVICE', 'CARD', 'FACE', 'MANUAL_CODE'].includes(source)) {
    throw new TimekeepingError('Nguồn chấm công không hợp lệ');
  }

  const occurredAtDate = new Date(occurredAt);
  if (Number.isNaN(occurredAtDate.getTime())) {
    throw new TimekeepingError('occurredAt không hợp lệ');
  }
  if (input.workDate && !isValidWorkDate(input.workDate)) {
    throw new TimekeepingError('workDate phải có định dạng YYYY-MM-DD');
  }

  const timezone = input.timezone || DEFAULT_SCHOOL_TIMEZONE;
  let workDateLabel = input.workDate || getWorkDate(occurredAtDate, timezone);
  let workDate = startOfWorkDate(workDateLabel, timezone);

  // Hỗ trợ ca trực qua đêm của Bảo vệ / Nhân viên khi quẹt khuôn mặt trên máy Hikvision buổi sáng hôm sau
  if (!input.workDate && subjectType === 'EMPLOYEE' && userId && eventType === 'PUNCH') {
    const tenantScopeFilter = tenantId ? { tenantId } : { tenantId: null };
    const hasTodayPunch = await RawAttendanceEvent.exists({
      userId,
      workDate,
      isValid: true,
      ...tenantScopeFilter
    });
    if (!hasTodayPunch) {
      const previousDate = addWorkDays(workDateLabel, -1);
      const empProfile = await Employee.findOne({ userId, ...tenantScopeFilter }).select('_id').lean();
      if (empProfile) {
        const previousWeekday = new Date(`${previousDate}T00:00:00.000Z`).getUTCDay();
        const overnightShift = await StaffShift.findOne({
          employeeId: empProfile._id,
          status: 'active',
          validFrom: { $lte: previousDate },
          validUntil: { $gte: previousDate },
          weekdays: previousWeekday,
          $expr: { $lt: ['$endTime', '$startTime'] },
          ...tenantScopeFilter
        }).lean();
        if (overnightShift) {
          const previousWorkDate = startOfWorkDate(previousDate, timezone);
          const priorEvent = await RawAttendanceEvent.findOne({
            userId,
            workDate: previousWorkDate,
            isValid: true,
            ...tenantScopeFilter
          }).sort({ occurredAt: 1 }).lean();
          const shiftEnd = createDateTime(workDateLabel, overnightShift.endTime, timezone);
          if (
            priorEvent &&
            occurredAtDate >= priorEvent.occurredAt &&
            occurredAtDate.getTime() <= shiftEnd.getTime() + 12 * 60 * 60 * 1000
          ) {
            workDateLabel = previousDate;
            workDate = previousWorkDate;
          }
        }
      }
    }
  }

  // Kiểm tra chống trùng lặp sự kiện (Idempotency) theo tenantId + deviceId + externalEventId (bao gồm cả biến thể HIK-serialNo cũ)
  const hikSerialMatch = /^HIK-[^-]+-(\d+)$/.exec(String(externalEventId));
  const idCandidates = hikSerialMatch
    ? [...new Set([String(externalEventId), `HIK-${deviceId}-${hikSerialMatch[1]}`, hikSerialMatch[1]])]
    : [String(externalEventId)];
  const query = {
    deviceId,
    externalEventId: idCandidates.length > 1 ? { $in: idCandidates } : String(externalEventId)
  };
  if (tenantId) {
    query.tenantId = tenantId;
  }
  const existing = await RawAttendanceEvent.findOne(query);
  if (existing) {
    return { event: existing, duplicate: true, subjectType: existing.subjectType, mappingStatus: existing.mappingStatus };
  }

  let txResult;
  const personLockKey =
    studentId || userId || externalPersonId
      ? `${String(tenantId || 'legacy')}:${subjectType}:${String(studentId || userId || externalPersonId)}`
      : null;

  try {
    txResult = await runSerializedPerPerson(personLockKey, () =>
      withTransaction(async (session) => {
      // Nhánh 1a: Hồ sơ Nhân sự mới nhập từ máy chấm công chưa gắn tài khoản đăng nhập User -> Lưu sự kiện MAPPED an toàn, không báo lỗi 404
      if (mappingStatus === 'MAPPED' && subjectType === 'EMPLOYEE' && !userId) {
        const displayEmpName = resolvedEmployeeName || input.employeeName || `Nhân sự #${externalPersonId || ''}`;
        const [event] = await RawAttendanceEvent.create([{
          tenantId: tenantId || null,
          deviceId,
          externalEventId,
          externalPersonId: externalPersonId || null,
          mappingStatus: 'MAPPED',
          subjectType: 'EMPLOYEE',
          userId: null,
          studentId: null,
          employeeName: displayEmpName,
          workDate,
          eventType,
          source,
          authenticationMethod,
          vendorEventCode,
          syncBatchId,
          occurredAt: occurredAtDate,
          timezone,
          rawPayload
        }], { session });

        await AttendanceAuditLog.create([{
          tenantId: tenantId || null,
          actor: null,
          action: 'RAW_ATTENDANCE_INGESTED',
          entity: 'RawAttendanceEvent',
          entityId: event._id,
          oldValue: null,
          newValue: event.toObject(),
          reason: 'Employee without linked User account device event recorded',
          timestamp: new Date()
        }], { session });

        return {
          event,
          duplicate: false,
          subjectType: 'EMPLOYEE',
          user: { _id: null, username: externalPersonId || '', profile: { fullName: displayEmpName } },
          resolvedTenantId: tenantId || null,
          attendanceAction: 'CHECK_IN',
          attendanceRecord: null
        };
      }

      // Nhánh 1b: Sự kiện chưa ánh xạ được người dùng -> Lưu an toàn vào danh sách UNMAPPED để Admin gán trên Web
      if (mappingStatus === 'UNMAPPED' || (!userId && !studentId)) {
        const [event] = await RawAttendanceEvent.create([{
          tenantId: tenantId || null,
          deviceId,
          externalEventId,
          externalPersonId: externalPersonId || null,
          mappingStatus: 'UNMAPPED',
          subjectType: 'UNKNOWN',
          userId: null,
          studentId: null,
          employeeName: input.employeeName || 'Chưa ánh xạ',
          workDate,
          eventType,
          source,
          authenticationMethod,
          vendorEventCode,
          syncBatchId,
          occurredAt: occurredAtDate,
          timezone,
          rawPayload
        }], { session });

        await AttendanceAuditLog.create([{
          tenantId: tenantId || null,
          actor: null,
          action: 'RAW_ATTENDANCE_INGESTED',
          entity: 'RawAttendanceEvent',
          entityId: event._id,
          oldValue: null,
          newValue: event.toObject(),
          reason: 'Unmapped device event received',
          timestamp: new Date()
        }], { session });

        return { event, duplicate: false, unmapped: true, subjectType: 'UNKNOWN', attendanceAction: 'UNMAPPED' };
      }

      // Nhánh 2: Sự kiện của HỌC SINH -> Ghi nhận Check-in / Check-out trực tiếp vào StudentAttendance
      if (subjectType === 'STUDENT' || studentId) {
        const studentQuery = { _id: studentId };
        if (tenantId) studentQuery.tenantId = tenantId;

        const student = await Student.findOne(studentQuery).session(session);
        if (!student) {
          throw new TimekeepingError('Không tìm thấy học sinh trong phạm vi trường', 404, 'STUDENT_NOT_FOUND');
        }

        const [event] = await RawAttendanceEvent.create([{
          tenantId: tenantId || student.tenantId || null,
          deviceId,
          externalEventId,
          externalPersonId: externalPersonId || null,
          mappingStatus: 'MAPPED',
          subjectType: 'STUDENT',
          studentId: student._id,
          userId: null,
          employeeName: student.fullName,
          workDate,
          eventType,
          source,
          authenticationMethod,
          vendorEventCode,
          syncBatchId,
          occurredAt: occurredAtDate,
          timezone,
          rawPayload
        }], { session });

        // NOTE: Không tạo điểm danh lớp cho học sinh đã thôi học, tốt nghiệp hoặc đang chờ nhập học
        if (student.status !== 'enrolled') {
          await AttendanceAuditLog.create([{
            tenantId: tenantId || student.tenantId || null,
            actor: null,
            action: 'RAW_ATTENDANCE_INGESTED',
            entity: 'RawAttendanceEvent',
            entityId: event._id,
            oldValue: null,
            newValue: event.toObject(),
            reason: `Ignored student attendance punch for non-enrolled status (${student.status})`,
            timestamp: new Date()
          }], { session });

          return {
            event,
            duplicate: false,
            subjectType: 'STUDENT',
            student,
            ignoredInactiveStudent: true,
            attendanceAction: 'INACTIVE_STUDENT_IGNORED',
            attendanceRecord: null
          };
        }

        const studentAttOutcome = await ingestStudentDeviceAttendance({
          tenantId: tenantId || student.tenantId,
          student,
          occurredAtDate,
          source,
          workDate,
          deviceId,
          enableMorningLateCheck,
          session
        });

        await AttendanceAuditLog.create([{
          tenantId: tenantId || student.tenantId || null,
          actor: null,
          action: 'RAW_ATTENDANCE_INGESTED',
          entity: 'RawAttendanceEvent',
          entityId: event._id,
          oldValue: null,
          newValue: event.toObject(),
          reason: `Student device attendance (${studentAttOutcome.attendanceAction})`,
          timestamp: new Date()
        }], { session });

        return {
          event,
          duplicate: false,
          subjectType: 'STUDENT',
          student,
          attendanceAction: studentAttOutcome.attendanceAction,
          attendanceRecord: studentAttOutcome.record
        };
      }

      // Nhánh 3: Sự kiện của NHÂN VIÊN -> Ghi RawAttendanceEvent & đưa vào tính công
      const userQuery = { _id: userId, status: 'active' };
      if (tenantId) userQuery.tenantId = tenantId;

      const user = await User.findOne(userQuery).session(session);
      if (!user) {
        throw new TimekeepingError('Không tìm thấy nhân viên đang hoạt động trong phạm vi trường', 404, 'EMPLOYEE_NOT_FOUND');
      }

      const [event] = await RawAttendanceEvent.create([{
        tenantId: tenantId || user.tenantId || null,
        deviceId,
        externalEventId,
        externalPersonId: externalPersonId || null,
        mappingStatus: 'MAPPED',
        subjectType: 'EMPLOYEE',
        userId: user._id,
        studentId: null,
        employeeName: user.profile?.fullName || user.username,
        workDate,
        eventType,
        source,
        authenticationMethod,
        vendorEventCode,
        syncBatchId,
        occurredAt: occurredAtDate,
        timezone,
        rawPayload
      }], { session });

      const resolvedTenantId = tenantId || user.tenantId || null;
      await queueRecalculation({
        userId: user._id,
        workDate,
        reason: 'DEVICE_EVENT_RECEIVED',
        tenantId: resolvedTenantId,
        tenantFilter: resolvedTenantId ? { tenantId: resolvedTenantId } : { tenantId: null },
        session
      });

      await OutboxEvent.create([{
        tenantId: resolvedTenantId,
        type: 'ATTENDANCE_RECALCULATION_REQUESTED',
        payload: { tenantId: resolvedTenantId, userId: user._id, workDate, rawEventId: event._id }
      }], { session });

      await AttendanceAuditLog.create([{
        tenantId: resolvedTenantId,
        actor: null,
        action: 'RAW_ATTENDANCE_INGESTED',
        entity: 'RawAttendanceEvent',
        entityId: event._id,
        oldValue: null,
        newValue: event.toObject(),
        reason: 'Employee device event received',
        timestamp: new Date()
      }], { session });

      return { event, duplicate: false, subjectType: 'EMPLOYEE', user, resolvedTenantId };
      })
    );
  } catch (error) {
    if (error?.code === 11000) {
      const event = await RawAttendanceEvent.findOne(query);
      if (event) {
        return {
          event,
          duplicate: true,
          subjectType: event.subjectType || 'UNKNOWN',
          mappingStatus: event.mappingStatus
        };
      }
    }
    throw error;
  }

  // Nếu là sự kiện Webhook thời gian thực của Nhân viên (`calculateImmediately = true`),
  // tính toán cập nhật ngay lập tức bảng `AttendanceRecord` mà không cần chờ cron nền
  if (calculateImmediately && txResult?.subjectType === 'EMPLOYEE' && txResult.user?._id) {
    const trustedContext = txResult.resolvedTenantId
      ? createTrustedTenantContext({ tenantId: txResult.resolvedTenantId })
      : createTrustedTenantContext({ isLegacy: true });

    const attendanceRecord = await calculateAttendanceForUserDate({
      userId: txResult.user._id,
      workDate: workDateLabel,
      calculatedBy: 'queue_worker',
      context: trustedContext
    });

    await AttendanceRecalculationQueue.updateMany(
      {
        userId: txResult.user._id,
        workDate,
        ...(txResult.resolvedTenantId ? { tenantId: txResult.resolvedTenantId } : { tenantId: null })
      },
      { $set: { status: 'DONE', completedAt: new Date(), lockedBy: null, lockedUntil: null, lastError: null } }
    ).catch(() => {});

    let attendanceAction = 'CHECK_IN';
    if (attendanceRecord.checkOutTime) {
      attendanceAction = attendanceRecord.checkOutTime.getTime() === occurredAtDate.getTime()
        ? 'CHECK_OUT'
        : 'UPDATED';
    } else if (
      attendanceRecord.checkInTime &&
      occurredAtDate.getTime() > attendanceRecord.checkInTime.getTime() &&
      occurredAtDate.getTime() - attendanceRecord.checkInTime.getTime() < DUPLICATE_PUNCH_COOLDOWN_MS
    ) {
      attendanceAction = 'COOLDOWN_IGNORED';
    }

    return {
      ...txResult,
      attendanceAction,
      attendanceRecord
    };
  }

  return txResult;
};

/**
 * Đồng bộ bản ghi `StudentGateEvent` chiều đến trường (`arrival`) khi học sinh quẹt thẻ/khuôn mặt buổi sáng
 * để Bảo vệ trực cổng nhìn thấy ngay sĩ số đã vào cổng trên màn hình `/guard` (idempotent theo `{ studentId, gateDate, direction }`).
 */
async function syncMorningGateArrivalFromDevice({
  effectiveTenantId,
  student,
  attendanceDateKey,
  occurredAtDate,
  source,
  deviceId,
  recordedById,
  session
}) {
  if (!student?.classroomId) return;
  let actorUserId = recordedById || null;
  if (!actorUserId) {
    const fallbackUser = await User.findOne({
      ...(effectiveTenantId ? { tenantId: effectiveTenantId } : {}),
      role: { $in: ['admin', 'guard', 'principal'] },
      status: 'active'
    }).select('_id').session(session || null);
    actorUserId = fallbackUser?._id || null;
  }
  if (!actorUserId) return;

  const gateMethod = source === 'CARD' ? 'card' : 'manual';
  await StudentGateEvent.updateOne(
    {
      ...(effectiveTenantId ? { tenantId: effectiveTenantId } : {}),
      studentId: student._id,
      gateDate: attendanceDateKey,
      direction: 'arrival'
    },
    {
      $setOnInsert: {
        ...(effectiveTenantId ? { tenantId: effectiveTenantId } : {}),
        studentId: student._id,
        studentName: student.fullName,
        studentCode: String(student.studentCode || '').trim() || 'HS',
        classroomId: student.classroomId,
        className: student.className || 'Lớp học',
        gateDate: attendanceDateKey,
        direction: 'arrival',
        occurredAt: occurredAtDate,
        method: gateMethod,
        note: `Đồng bộ tự động từ thiết bị chấm công (${deviceId || 'DEVICE'})`,
        recordedBy: actorUserId,
        recordedByName: 'Máy chấm công Hikvision'
      }
    },
    { upsert: true, ...(session ? { session } : {}) }
  );
}

/**
 * Cập nhật điểm danh ngày của Học sinh (`StudentAttendance`) từ máy chấm công:
 * - Nếu kỳ kế toán đã khóa hoặc sổ bếp ngày (`KitchenDayClosing`) đã chốt: chặn tự động lật học sinh từ vắng/chưa điểm danh sang có mặt làm lệch đối soát bếp.
 * - Quẹt lần đầu trong ngày = Check-in + ghi đồng bộ `StudentGateEvent` (`arrival`) cho màn hình `/guard`.
 * - Quẹt lại trong vòng dưới 5 phút kể từ lúc Check-in = Bỏ qua chống quẹt đúp (`COOLDOWN_IGNORED`).
 * - An toàn trẻ mầm non: Quẹt lần thứ 2 trở đi sau 5 phút CHỈ ghi nhận Giờ Ra (`checkOutTime` - `CHECK_OUT`) nếu trong ngày đã có `PickupRecord` xác thực đón trả hợp lệ (`status: 'confirmed'`); nếu chưa có bàn giao đón trả thì chỉ lưu log thiết bị (`DUPLICATE_WITHOUT_PICKUP_IGNORED`) để không báo nhầm cho phụ huynh là trẻ đã rời trường.
 */
async function ingestStudentDeviceAttendance({
  tenantId,
  student,
  occurredAtDate,
  source,
  deviceId,
  enableMorningLateCheck = false,
  session
}) {
  const timezone = DEFAULT_SCHOOL_TIMEZONE;
  const attendanceDateKey = getWorkDate(occurredAtDate, timezone);
  const { start: attendDate, end: attendDateEnd } = getWorkDateRange(attendanceDateKey, timezone);
  const effectiveTenantId = tenantId || student.tenantId || null;
  const tenantScope = effectiveTenantId ? { tenantId: effectiveTenantId } : {};

  // Chặn ghi đè dữ liệu điểm danh/suất ăn nếu thiết bị đẩy bù sự kiện offline thuộc kỳ kế toán đã khóa sổ
  // và kiểm tra chốt sổ bếp (`KitchenDayClosing`) độc lập theo `campusCode` của lớp học sinh
  const AccountingPeriod = require('../models/zone4_finance/AccountingPeriod');
  const [closedPeriod, studentClassroom, tenantCfg] = await Promise.all([
    AccountingPeriod.exists({
      month: String(attendanceDateKey).slice(0, 7),
      status: 'closed',
      ...tenantScope
    }).session(session || null),
    student?.classroomId
      ? Classroom.findOne({ _id: student.classroomId, ...tenantScope })
          .select('name campus campusCode')
          .session(session || null)
          .lean()
      : Promise.resolve(null),
    effectiveTenantId
      ? Tenant.findById(effectiveTenantId).select('config campuses').lean()
      : Promise.resolve(null)
  ]);
  if (closedPeriod) {
    return { attendanceAction: 'PERIOD_LOCKED_IGNORED', record: null };
  }

  const rawClsCode = String(studentClassroom?.campusCode || '').trim().toUpperCase();
  const rawClsName = String(studentClassroom?.campus || '').trim();
  const matchedClsCampus = findCampusInTenant(tenantCfg, rawClsCode || rawClsName);
  const clsCampusCode =
    rawClsCode ||
    (matchedClsCampus
      ? matchedClsCampus.code
      : (!rawClsName || rawClsName.toLowerCase() === 'cơ sở chính' ? MAIN_CAMPUS_CODE : rawClsName.toUpperCase()));

  const kitchenTenantFilter = effectiveTenantId ? { tenantId: effectiveTenantId } : { tenantId: null };
  const kitchenClosingQuery = clsCampusCode === MAIN_CAMPUS_CODE
    ? {
        ...kitchenTenantFilter,
        dateKey: attendanceDateKey,
        isClosed: { $ne: false },
        $or: [
          { campusCode: MAIN_CAMPUS_CODE },
          { campusCode: { $in: ['', null] } }
        ]
      }
    : {
        ...kitchenTenantFilter,
        dateKey: attendanceDateKey,
        isClosed: { $ne: false },
        campusCode: clsCampusCode
      };

  const closedKitchenDay = Boolean(
    await KitchenDayClosing.findOne(kitchenClosingQuery)
      .select('_id')
      .session(session || null)
      .lean()
  );

  let lateCutoff = createDateTime(attendanceDateKey, STUDENT_MORNING_LATE_CUTOFF, timezone);
  if (enableMorningLateCheck && tenantCfg) {
    const schoolSettings = tenantCfg?.config?.schoolSettings;
    if (schoolSettings?.standardCheckInTime && /^\d{2}:\d{2}$/.test(String(schoolSettings.standardCheckInTime))) {
      const baseStart = createDateTime(attendanceDateKey, String(schoolSettings.standardCheckInTime), timezone);
      const graceMin = Math.max(0, Math.min(180, Number(schoolSettings.lateGraceMinutes ?? 0) || 0));
      lateCutoff = new Date(baseStart.getTime() + graceMin * 60000);
    }
  }
  const computedMorningStatus = (enableMorningLateCheck && occurredAtDate.getTime() > lateCutoff.getTime())
    ? 'late'
    : 'present';

  const query = {
    studentId: student._id,
    $or: [
      { attendanceDateKey },
      { attendDate: { $gte: attendDate, $lt: attendDateEnd } }
    ]
  };
  if (effectiveTenantId) query.tenantId = effectiveTenantId;

  const existing = await StudentAttendance.findOne(query).session(session);

  // Nếu Bếp đã chốt sổ ngày (`KitchenDayClosing`), tuyệt đối không tạo mới bản ghi có mặt hoặc tự lật từ `absent`/`absent_permission` sang `present`/`late`
  if (closedKitchenDay && (!existing || !existing.checkInTime || !['present', 'late'].includes(existing.status))) {
    return { attendanceAction: 'KITCHEN_CLOSED_IGNORED', record: existing || null };
  }

  const attendanceMethod = source === 'FACE' ? 'face' : (source === 'CARD' ? 'card' : 'manual');
  const formattedTime = occurredAtDate.toLocaleTimeString('vi-VN', { timeZone: timezone, hour: '2-digit', minute: '2-digit' });

  // Trường hợp 1: Học sinh chưa có bản ghi điểm danh trong ngày -> Upsert nguyên tử tránh lỗi hủy Transaction E11000 trên Replica Set
  if (!existing) {
    let recordAdmin = await User.findOne({
      ...tenantScope,
      role: 'admin',
      status: 'active'
    }).select('_id').session(session);

    if (!recordAdmin) {
      recordAdmin = await User.findOne({
        ...tenantScope,
        status: 'active'
      }).select('_id').session(session);
    }

    const recordedById = recordAdmin ? recordAdmin._id : null;
    const statusLabel = computedMorningStatus === 'late' ? 'Đi muộn (sau 08:00)' : 'Đúng giờ';

    const created = await StudentAttendance.findOneAndUpdate(
      {
        ...tenantScope,
        studentId: student._id,
        attendanceDateKey
      },
      {
        $setOnInsert: {
          tenantId: effectiveTenantId,
          studentId: student._id,
          studentName: student.fullName,
          classroomId: student.classroomId,
          className: student.className || 'Chưa xếp lớp',
          attendDate,
          attendanceDateKey,
          status: computedMorningStatus,
          checkInTime: occurredAtDate,
          attendanceMethod,
          recordedBy: recordedById,
          recordedByName: 'Máy chấm công Hikvision',
          note: `Check-in lúc ${formattedTime} (${statusLabel}) qua ${deviceId}`
        }
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, session }
    );

    await syncMorningGateArrivalFromDevice({
      effectiveTenantId,
      student,
      attendanceDateKey,
      occurredAtDate,
      source,
      deviceId,
      recordedById,
      session
    });

    return { attendanceAction: 'CHECK_IN', record: created };
  }

  // Trường hợp 2: Đã có bản ghi nhưng chưa có checkInTime (ví dụ giáo viên đánh dấu vắng / có phép trước đó rồi trẻ đi học lại khi bếp chưa khóa sổ)
  if (!existing.checkInTime) {
    const statusLabel = computedMorningStatus === 'late' ? 'Đi muộn (sau 08:00)' : 'Đúng giờ';
    existing.checkInTime = occurredAtDate;
    existing.status = computedMorningStatus;
    existing.attendanceMethod = attendanceMethod;
    existing.note = existing.note
      ? `${existing.note} | Đến trường lúc ${formattedTime} (${statusLabel})`
      : `Check-in lúc ${formattedTime} (${statusLabel}) qua ${deviceId}`;
    await existing.save({ session });

    await syncMorningGateArrivalFromDevice({
      effectiveTenantId,
      student,
      attendanceDateKey,
      occurredAtDate,
      source,
      deviceId,
      recordedById: existing.recordedBy,
      session
    });

    return { attendanceAction: 'CHECK_IN', record: existing };
  }

  // Kiểm tra xem trong ngày trẻ đã có biên bản xác thực bàn giao đón trả hợp lệ (`PickupRecord` confirmed) hay chưa
  const hasConfirmedPickupToday = Boolean(
    await PickupRecord.exists({
      ...tenantScope,
      studentId: student._id,
      pickupDate: attendanceDateKey,
      status: 'confirmed'
    }).session(session || null)
  );

  // Trường hợp 3: Máy đẩy bù sự kiện offline có thời gian sớm hơn checkInTime hiện tại
  if (occurredAtDate.getTime() < existing.checkInTime.getTime()) {
    const previousCheckIn = existing.checkInTime;
    existing.checkInTime = occurredAtDate;
    if (!closedKitchenDay) {
      existing.status = computedMorningStatus;
    }
    if (
      hasConfirmedPickupToday &&
      previousCheckIn.getTime() - occurredAtDate.getTime() >= DUPLICATE_PUNCH_COOLDOWN_MS
    ) {
      if (!existing.checkOutTime || previousCheckIn > existing.checkOutTime) {
        existing.checkOutTime = previousCheckIn;
      }
    }
    await existing.save({ session });

    await syncMorningGateArrivalFromDevice({
      effectiveTenantId,
      student,
      attendanceDateKey,
      occurredAtDate,
      source,
      deviceId,
      recordedById: existing.recordedBy,
      session
    });

    return { attendanceAction: 'CHECK_IN', record: existing };
  }

  // Trường hợp 4: Quẹt tiếp theo trong ngày -> Kiểm tra ngưỡng chống quẹt đúp 5 phút
  const elapsedFromCheckInMs = occurredAtDate.getTime() - existing.checkInTime.getTime();
  if (elapsedFromCheckInMs < DUPLICATE_PUNCH_COOLDOWN_MS) {
    return { attendanceAction: 'COOLDOWN_IGNORED', record: existing };
  }

  // An toàn trẻ mầm non: Nếu chưa có PickupRecord xác thực bàn giao đón trả trong ngày,
  // KHÔNG tự động ghi checkOutTime hay báo cho phụ huynh là con đã ra về (tránh trẻ đi ngang máy quét trong sân trường)
  if (!hasConfirmedPickupToday) {
    return { attendanceAction: 'DUPLICATE_WITHOUT_PICKUP_IGNORED', record: existing };
  }

  // Đã qua tối thiểu 5 phút VÀ đã có xác nhận bàn giao đón trả hợp lệ -> Cập nhật Check-out mới nhất
  if (!existing.checkOutTime || occurredAtDate.getTime() > existing.checkOutTime.getTime()) {
    existing.checkOutTime = occurredAtDate;
    existing.note = existing.note
      ? `${existing.note} | Check-out lúc ${formattedTime}`
      : `Check-out lúc ${formattedTime} qua ${deviceId}`;
    await existing.save({ session });
  }

  return { attendanceAction: 'CHECK_OUT', record: existing };
}

/**
 * Web Kiosk manual code / username check-in.
 */
const kioskCheckInByIdentifier = async (actor, identifier, eventType = 'CHECK_IN', tenantContext = null) => {
  if (!['CHECK_IN', 'CHECK_OUT'].includes(eventType)) throw new TimekeepingError('Loại chấm công không hợp lệ');
  const rawEntered = String(identifier || '').trim();
  const code = rawEntered.toUpperCase();
  if (!code) throw new TimekeepingError('Vui lòng nhập mã nhân viên');
  if (code.length > 50) throw new TimekeepingError('Mã nhân viên không hợp lệ');

  const resolvedTenantId = tenantContext?.tenantId || actor?.tenantId || null;
  const tenantFilter = resolvedTenantId
    ? { tenantId: resolvedTenantId }
    : { tenantId: { $in: [null, undefined] } };

  const codeCandidates = buildPersonCodeVariants(code);

  let employee = await User.findOne({
    status: 'active',
    'employeeInfo.employeeId': { $in: codeCandidates },
    ...tenantFilter
  });
  let linkedEmpDoc = null;
  if (!employee) {
    linkedEmpDoc = await Employee.findOne({
      status: { $in: ['active', 'on_leave'] },
      employeeCode: { $in: codeCandidates },
      ...tenantFilter
    }).lean();
    if (linkedEmpDoc?.userId) {
      employee = await User.findOne({
        _id: linkedEmpDoc.userId,
        status: 'active',
        ...tenantFilter
      });
    }
  }
  if (!employee && !linkedEmpDoc) {
    employee = await User.findOne({
      status: 'active',
      username: { $in: [rawEntered, rawEntered.toLowerCase()] },
      ...tenantFilter
    });
  }
  if (!employee && !linkedEmpDoc) {
    throw new TimekeepingError('Không tìm thấy nhân viên có mã này', 404, 'EMPLOYEE_NOT_FOUND');
  }
  if (employee && ['admin', 'superadmin'].includes(employee.role)) {
    throw new TimekeepingError(
      'Tài khoản Quản trị viên Nhà trường chỉ dùng để quản trị vận hành hệ thống, không tham gia chấm công. Vui lòng sử dụng tài khoản nhân sự cá nhân riêng.',
      422,
      'ADMIN_TIMEKEEPING_EXEMPT'
    );
  }

  const operatorRoles = ['admin', 'principal', 'guard', 'hr'];

  // Nếu người vận hành Kiosk chấm công thay cho nhân sự khác, kiểm tra cách ly phân hiệu khi tài khoản bị khóa phân hiệu
  const isSelfKiosk = Boolean(employee && actor?._id && String(employee._id) === String(actor._id));
  if (!isSelfKiosk && actor?._id) {
    const [actorEmp, tenantDoc, targetEmpProfile] = await Promise.all([
      Employee.findOne({ userId: actor._id, ...tenantFilter }).select('campus campusCode position').lean(),
      resolvedTenantId ? Tenant.findById(resolvedTenantId).select('campuses').lean() : Promise.resolve(null),
      linkedEmpDoc
        ? Promise.resolve(linkedEmpDoc)
        : (employee ? Employee.findOne({ userId: employee._id, ...tenantFilter }).select('campus campusCode').lean() : Promise.resolve(null))
    ]);
    const actorCampusCtx = resolveUserCampusContext(actor, tenantDoc, actorEmp);
    if (actorCampusCtx.isBranchLocked) {
      const targetCampusName = targetEmpProfile?.campus || employee?.employeeInfo?.campus || '';
      const targetCampusCode = targetEmpProfile?.campusCode || employee?.employeeInfo?.campusCode || '';
      if (!recordMatchesCampus(actorCampusCtx.targetCampus, targetCampusName, targetCampusCode)) {
        throw new TimekeepingError(
          `Tài khoản thuộc "${actorCampusCtx.campusName}" không có quyền chấm công Kiosk cho nhân sự thuộc phân hiệu khác`,
          403,
          'CAMPUS_ACCESS_FORBIDDEN'
        );
      }
    }
  }

  // Luồng dành cho Hồ sơ Nhân sự chưa gắn tài khoản đăng nhập Web (`userId: null`, ví dụ SM005, SM010)
  if (!employee && linkedEmpDoc) {
    if (!operatorRoles.includes(actor.role)) {
      throw new TimekeepingError('Bạn chỉ có thể chấm công bằng mã của chính mình', 403, 'KIOSK_FORBIDDEN');
    }
    const now = new Date();
    const workDateLabel = getWorkDate(now, DEFAULT_SCHOOL_TIMEZONE);
    const workDate = startOfWorkDate(workDateLabel, DEFAULT_SCHOOL_TIMEZONE);
    const empCodeUpper = String(linkedEmpDoc.employeeCode || code).trim().toUpperCase();

    const earliestCheckIn = await RawAttendanceEvent.findOne({
      userId: null,
      subjectType: 'EMPLOYEE',
      externalPersonId: { $in: buildPersonCodeVariants(empCodeUpper) },
      workDate,
      eventType: { $in: ['CHECK_IN', 'PUNCH'] },
      isValid: true,
      ...tenantFilter
    }).sort({ occurredAt: 1 });

    if (eventType === 'CHECK_OUT' && !earliestCheckIn) {
      throw new TimekeepingError('Chưa có giờ vào ca hôm nay. Hãy kiểm tra hoặc chấm giờ vào trước.', 409, 'CHECK_IN_REQUIRED');
    }

    const existingEmpEv = await RawAttendanceEvent.findOne({
      userId: null,
      subjectType: 'EMPLOYEE',
      externalPersonId: { $in: buildPersonCodeVariants(empCodeUpper) },
      workDate,
      eventType,
      isValid: true,
      ...tenantFilter
    }).sort({ occurredAt: -1 });

    if (existingEmpEv && (eventType === 'CHECK_IN' || now.getTime() - new Date(existingEmpEv.occurredAt).getTime() < 2 * 60 * 1000)) {
      return {
        event: existingEmpEv,
        duplicate: true,
        employee: {
          id: linkedEmpDoc._id,
          name: linkedEmpDoc.fullName,
          employeeId: linkedEmpDoc.employeeCode
        }
      };
    }
    if (eventType === 'CHECK_OUT' && earliestCheckIn && now <= new Date(earliestCheckIn.occurredAt)) {
      throw new TimekeepingError('Giờ ra phải sau giờ vào ca', 409, 'INVALID_CHECK_OUT');
    }

    const externalEventId = existingEmpEv && eventType === 'CHECK_OUT'
      ? `WEB_KIOSK-EMP-${linkedEmpDoc._id}-${workDateLabel}-${eventType}-${now.getTime()}`
      : `WEB_KIOSK-EMP-${linkedEmpDoc._id}-${workDateLabel}-${eventType}`;

    const result = await ingestDeviceEvent({
      deviceId: 'WEB_KIOSK',
      externalEventId,
      tenantId: linkedEmpDoc.tenantId || resolvedTenantId || null,
      userId: null,
      externalPersonId: empCodeUpper,
      employeeName: linkedEmpDoc.fullName,
      eventType,
      source: 'MANUAL_CODE',
      occurredAt: now,
      workDate: workDateLabel,
      rawPayload: { channel: 'WEB_KIOSK', enteredIdentifier: code, employeeId: String(linkedEmpDoc._id) },
      calculateImmediately: false
    });

    return {
      ...result,
      employee: {
        id: linkedEmpDoc._id,
        name: linkedEmpDoc.fullName,
        employeeId: linkedEmpDoc.employeeCode
      }
    };
  }

  if (!operatorRoles.includes(actor.role) && employee._id.toString() !== actor._id.toString()) {
    throw new TimekeepingError('Bạn chỉ có thể chấm công bằng mã của chính mình', 403, 'KIOSK_FORBIDDEN');
  }

  const now = new Date();
  let workDateLabel = getWorkDate(now, DEFAULT_SCHOOL_TIMEZONE);
  let workDate = startOfWorkDate(workDateLabel, DEFAULT_SCHOOL_TIMEZONE);

  // Chấp nhận giờ vào ca từ cả Kiosk (`CHECK_IN`), máy chấm công Hikvision (`PUNCH`) lẫn chấm công Web (`AttendanceRecord.checkInTime`)
  const AttendanceRecord = require('../models/zone2_hr/AttendanceRecord');
  const findEarliestCheckInTimestamp = async (targetWorkDate) => {
    const [rawEv, rec] = await Promise.all([
      RawAttendanceEvent.findOne({
        userId: employee._id,
        workDate: targetWorkDate,
        eventType: { $in: ['CHECK_IN', 'PUNCH'] },
        isValid: true,
        ...tenantFilter
      }).sort({ occurredAt: 1 }),
      AttendanceRecord.findOne({
        userId: employee._id,
        workDate: targetWorkDate,
        checkInTime: { $ne: null },
        ...tenantFilter
      }).select('checkInTime')
    ]);
    const rawTime = rawEv?.occurredAt ? new Date(rawEv.occurredAt) : null;
    const recTime = rec?.checkInTime ? new Date(rec.checkInTime) : null;
    if (rawTime && recTime) return rawTime <= recTime ? rawTime : recTime;
    return rawTime || recTime || null;
  };

  let checkInAt = await findEarliestCheckInTimestamp(workDate);

  if (eventType === 'CHECK_OUT' && !checkInAt) {
    const previousDate = addWorkDays(workDateLabel, -1);
    const profile = await Employee.findOne({ userId: employee._id, ...tenantFilter }).select('_id');
    const previousWeekday = new Date(`${previousDate}T00:00:00.000Z`).getUTCDay();
    const overnightShift = profile && await StaffShift.findOne({
      employeeId: profile._id,
      status: 'active',
      validFrom: { $lte: previousDate },
      validUntil: { $gte: previousDate },
      weekdays: previousWeekday,
      $expr: { $lt: ['$endTime', '$startTime'] },
      ...tenantFilter
    });
    if (overnightShift) {
      const previousWorkDate = startOfWorkDate(previousDate, DEFAULT_SCHOOL_TIMEZONE);
      const priorCheckInAt = await findEarliestCheckInTimestamp(previousWorkDate);
      const priorCheckOut = await RawAttendanceEvent.exists({
        userId: employee._id,
        workDate: previousWorkDate,
        eventType: 'CHECK_OUT',
        isValid: true,
        ...tenantFilter
      });
      const shiftEnd = createDateTime(workDateLabel, overnightShift.endTime, DEFAULT_SCHOOL_TIMEZONE);
      if (priorCheckInAt && !priorCheckOut && now >= priorCheckInAt && now.getTime() <= shiftEnd.getTime() + 12 * 60 * 60 * 1000) {
        workDateLabel = previousDate;
        workDate = previousWorkDate;
        checkInAt = priorCheckInAt;
      }
    }
  }

  if (eventType === 'CHECK_OUT' && !checkInAt) {
    throw new TimekeepingError('Chưa có giờ vào ca hôm nay. Hãy kiểm tra hoặc gửi phiếu bổ sung giờ vào.', 409, 'CHECK_IN_REQUIRED');
  }

  const existing = await RawAttendanceEvent.findOne({
    userId: employee._id,
    workDate,
    eventType,
    isValid: true,
    ...tenantFilter
  }).sort({ occurredAt: -1 });
  // Nếu là CHECK_IN đã có, hoặc CHECK_OUT vừa bấm lại trong vòng 2 phút (chống bấm đúp), trả về duplicate: true
  if (existing && (eventType === 'CHECK_IN' || now.getTime() - new Date(existing.occurredAt).getTime() < 2 * 60 * 1000)) {
    return {
      event: existing,
      duplicate: true,
      employee: {
        id: employee._id,
        name: employee.profile?.fullName || employee.username,
        employeeId: employee.employeeInfo?.employeeId || linkedEmpDoc?.employeeCode || employee.username
      }
    };
  }
  if (eventType === 'CHECK_OUT' && now <= checkInAt) {
    throw new TimekeepingError('Giờ ra phải sau giờ vào ca', 409, 'INVALID_CHECK_OUT');
  }

  const externalEventId = existing && eventType === 'CHECK_OUT'
    ? `WEB_KIOSK-${employee._id}-${workDateLabel}-${eventType}-${now.getTime()}`
    : `WEB_KIOSK-${employee._id}-${workDateLabel}-${eventType}`;

  const result = await ingestDeviceEvent({
    deviceId: 'WEB_KIOSK',
    externalEventId,
    tenantId: employee.tenantId || null,
    userId: employee._id,
    eventType,
    source: 'MANUAL_CODE',
    occurredAt: now,
    workDate: workDateLabel,
    rawPayload: { channel: 'WEB_KIOSK', enteredIdentifier: code },
    calculateImmediately: true
  });

  return {
    ...result,
    employee: {
      id: employee._id,
      name: employee.profile?.fullName || linkedEmpDoc?.fullName || employee.username,
      employeeId: employee.employeeInfo?.employeeId || linkedEmpDoc?.employeeCode || employee.username
    }
  };
};

module.exports = {
  DUPLICATE_PUNCH_COOLDOWN_MS,
  buildPersonCodeVariants,
  resolvePersonIdentity,
  ingestDeviceEvent,
  kioskCheckInByIdentifier,
  ingestStudentDeviceAttendance
};
