const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');
const mongoose = require('mongoose');
const AttendanceRecord = require('../models/zone2_hr/AttendanceRecord');
const RawAttendanceEvent = require('../models/zone2_hr/RawAttendanceEvent');
const TimekeepingCorrectionRequest = require('../models/zone2_hr/TimekeepingCorrectionRequest');
const Employee = require('../models/zone2_hr/Employee');
const StaffShift = require('../models/zone2_hr/StaffShift');
const LeaveRequest = require('../models/zone2_hr/LeaveRequest');
const AttendanceAuditLog = require('../models/zone2_hr/AttendanceAuditLog');
const AccountingPeriod = require('../models/zone4_finance/AccountingPeriod');
const AuditLog = require('../models/zone1_system/AuditLog');
const User = require('../models/zone1_system/User');
const { sanitizeAuditValue, safeReason } = require('../services/hrAuditSafetyService');
const { inTransaction, fail } = require('../services/credentialService');
const { ingestDeviceEvent, kioskCheckInByIdentifier, buildPersonCodeVariants } = require('../services/attendanceDeviceService');
const { calculateAttendanceForUserDate, recalculateAttendanceForDate } = require('../services/attendanceCalculationService');
const {
  approveAdjustment,
  cancelAdjustment: cancelAdjustmentService,
  createAndSubmitLegacy,
  createDraft,
  employeeName,
  rejectAdjustment,
  submitDraft,
  TimekeepingError,
  updateDraft
} = require('../services/attendanceAdjustmentService');
const {
  buildTenantFilter,
  assertTenantContext,
  InvalidTenantContextError
} = require('../services/tenantFilterService');
const {
  getReqCampusContext,
  resolveEffectiveReadCampus,
  buildCampusMongoCondition,
  mergeFilterWithCampus,
  assertCampusWriteAccess,
  recordMatchesCampus
} = require('../services/campusScopeService');
const {
  DEFAULT_SCHOOL_TIMEZONE,
  addWorkDays,
  createDateTime,
  getWorkDate,
  getWorkDateRange,
  isValidTime,
  isValidWorkDate,
  startOfWorkDate
} = require('../utils/dateHelpers');

const {
  STAFF_PAYROLL_ACCOUNT_ROLES,
  ADMIN_NO_TIMEKEEPING_MESSAGE,
  isOperationalAdminRole
} = require('../modules/hr');

const employeeRoles = [...STAFF_PAYROLL_ACCOUNT_ROLES];
const safeBodyOf = (req) => (req?.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {});

const sendError = (res, error) => {
  if (error instanceof TimekeepingError) {
    return res.status(error.statusCode).json({ message: error.message, code: error.code });
  }
  if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
    return res.status(403).json({ message: 'Không thể truy cập ngoài phạm vi trường học', error: error.message });
  }
  if (error?.statusCode) {
    return res.status(error.statusCode).json({ message: error.message, code: error.code });
  }
  if (error?.code === 11000) {
    return res.status(409).json({
      message: 'Đã tồn tại phiếu điều chỉnh cùng loại cho ngày công này',
      code: 'DUPLICATE_ADJUSTMENT'
    });
  }
  if (error?.name === 'ValidationError') {
    return res.status(422).json({ message: error.message || 'Dữ liệu chấm công không hợp lệ' });
  }
  if (error?.name === 'CastError') {
    return res.status(400).json({ message: 'Mã định danh dữ liệu không hợp lệ' });
  }
  logUnexpectedControllerError('Timekeeping error:', error);
  return res.status(500).json({ message: 'Không thể xử lý yêu cầu chấm công lúc này' });
};

/**
 * Chặn tự chấm công trên Web (nút "Vào ca / Ra ca" trong Hồ sơ cá nhân).
 *
 * Quy định của trường: Nhân sự chấm công CHUNG với học sinh qua máy khuôn mặt / Trạm Check-in tại trường.
 * Quên chấm thì tạo Phiếu bổ sung công để HR hoặc Hiệu trưởng duyệt — không tự bấm giờ trên Web.
 * NOTE: Biến môi trường `ALLOW_WEB_SELF_PUNCH=true` chỉ dành cho bộ kiểm thử cũ / môi trường demo nội bộ.
 */
const isWebSelfPunchAllowed = () => process.env.ALLOW_WEB_SELF_PUNCH === 'true';
const WEB_SELF_PUNCH_DISABLED_MESSAGE =
  'Nhân sự chấm công qua máy khuôn mặt tại trường (chung với học sinh), không tự chấm trên Web. Nếu quên chấm, vui lòng tạo Phiếu bổ sung công để Nhân sự (HR) hoặc Hiệu trưởng duyệt.';
const rejectWebSelfPunch = (res) =>
  res.status(403).json({ code: 'WEB_SELF_PUNCH_DISABLED', message: WEB_SELF_PUNCH_DISABLED_MESSAGE });

const manualCheckIn = async (req, res) => {
  if (isOperationalAdminRole(req.user?.role)) {
    return res.status(403).json({ code: 'ADMIN_TIMEKEEPING_EXEMPT', message: ADMIN_NO_TIMEKEEPING_MESSAGE });
  }
  if (!isWebSelfPunchAllowed()) return rejectWebSelfPunch(res);
  try {
    const tenantContext = assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const body = safeBodyOf(req);
    const cleanNote = typeof body.note === 'string' ? body.note.trim() : '';
    const workDateLabel = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
    const workDate = startOfWorkDate(workDateLabel, DEFAULT_SCHOOL_TIMEZONE);

    // Pre-check outside transaction to fast-return if already checked in or finalized
    const existing = await AttendanceRecord.findOne({ userId: req.user._id, workDate, ...tenantFilter });
    if (existing?.finalized) {
      return res.status(409).json({ message: 'Ngày công đã chốt, không thể ghi đè bằng chấm công thủ công. Vui lòng gửi phiếu điều chỉnh.' });
    }
    if (existing?.checkInTime) {
      return res.status(200).json({
        message: 'Bạn đã chấm công hôm nay',
        alreadyCheckedIn: true,
        data: existing
      });
    }

    const record = await inTransaction(async (session) => {
      // 1. Re-verify actor inside transaction session
      const currentActor = await User.findOne({
        _id: req.user._id,
        role: { $in: employeeRoles },
        status: 'active',
        ...tenantFilter
      }).session(session);
      if (!currentActor) {
        throw fail('Tài khoản thực hiện không còn quyền hoặc đã bị khóa/hạ quyền', 403);
      }

      const before = await AttendanceRecord.findOne({ userId: currentActor._id, workDate, ...tenantFilter }).session(session);
      if (before?.finalized || before?.checkInTime) {
        throw fail('Ngày công đã được ghi nhận hoặc chốt. Vui lòng tải lại.', 409);
      }

      const now = new Date();
      let scheduledStartTime = '08:00';
      const empProfile = await Employee.findOne({ userId: currentActor._id, ...tenantFilter }).select('_id').session(session);
      if (empProfile) {
        const weekday = new Date(`${workDateLabel}T00:00:00.000Z`).getUTCDay();
        const activeShift = await StaffShift.findOne({
          employeeId: empProfile._id,
          status: 'active',
          validFrom: { $lte: workDateLabel },
          validUntil: { $gte: workDateLabel },
          weekdays: weekday,
          ...tenantFilter
        }).session(session);
        if (activeShift?.startTime) scheduledStartTime = activeShift.startTime;
      }
      const scheduledStart = createDateTime(workDateLabel, scheduledStartTime, DEFAULT_SCHOOL_TIMEZONE);
      const lateMinutes = Math.max(0, Math.floor((now.getTime() - scheduledStart.getTime()) / 60000));

      const saved = await AttendanceRecord.findOneAndUpdate(
        { userId: currentActor._id, workDate, ...tenantFilter },
        {
          $set: {
            tenantId: tenantContext.tenantId || null,
            employeeName: employeeName(currentActor),
            checkInTime: now,
            scheduledStartTime,
            lateMinutes,
            isLate: lateMinutes > 0,
            status: 'incomplete',
            source: 'manual',
            checkInSource: 'manual',
            note: cleanNote,
            timezone: DEFAULT_SCHOOL_TIMEZONE,
            finalized: false,
            needsRecalculation: true
          },
          $setOnInsert: { userId: currentActor._id, workDate }
        },
        { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true, session }
      );

      await AttendanceAuditLog.create([{
        tenantId: tenantContext.tenantId || null,
        actor: currentActor._id,
        action: 'MANUAL_CHECK_IN',
        entity: 'AttendanceRecord',
        entityId: saved._id,
        oldValue: before?.toObject() || {},
        newValue: saved.toObject()
      }], { session });

      return saved;
    });

    return res.status(201).json({ message: 'Chấm công thành công', alreadyCheckedIn: false, data: record });
  } catch (error) {
    return sendError(res, error);
  }
};

/**
 * Ghi nhận Chấm công Ra ca (`Check-out`) cá nhân trực tiếp trên Web (`POST /timekeeping/check-out`).
 * Tính toán giờ làm việc, độ trễ theo ca được phân (hoặc ca chuẩn `08:00`) và chốt `finalized: true`
 * để liên thông chính xác sang Bảng lương cuối tháng (`generateMonthlyPayroll`).
 */
const manualCheckOut = async (req, res) => {
  if (isOperationalAdminRole(req.user?.role)) {
    return res.status(403).json({ code: 'ADMIN_TIMEKEEPING_EXEMPT', message: ADMIN_NO_TIMEKEEPING_MESSAGE });
  }
  if (!isWebSelfPunchAllowed()) return rejectWebSelfPunch(res);
  try {
    const tenantContext = assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const body = safeBodyOf(req);
    const cleanNote = typeof body.note === 'string' ? body.note.trim() : '';
    const now = new Date();
    let workDateLabel = getWorkDate(now, DEFAULT_SCHOOL_TIMEZONE);
    let workDate = startOfWorkDate(workDateLabel, DEFAULT_SCHOOL_TIMEZONE);

    const record = await inTransaction(async (session) => {
      const currentActor = await User.findOne({
        _id: req.user._id,
        role: { $in: employeeRoles },
        status: 'active',
        ...tenantFilter
      }).session(session);
      if (!currentActor) {
        throw fail('Tài khoản thực hiện không còn quyền hoặc đã bị khóa/hạ quyền', 403);
      }

      let before = await AttendanceRecord.findOne({ userId: currentActor._id, workDate, ...tenantFilter }).session(session);
      let earliestRawCheckIn = null;
      if (!before?.checkInTime) {
        const rawEv = await RawAttendanceEvent.findOne({
          userId: currentActor._id,
          workDate,
          eventType: { $in: ['CHECK_IN', 'PUNCH'] },
          isValid: true,
          ...tenantFilter
        }).sort({ occurredAt: 1 }).session(session);
        if (rawEv?.occurredAt) earliestRawCheckIn = new Date(rawEv.occurredAt);
      }

      // Hỗ trợ ra ca cho ca trực qua đêm từ ngày hôm trước (ví dụ Bảo vệ trực 18:00 -> 06:00 sáng hôm sau)
      const empProfile = await Employee.findOne({ userId: currentActor._id, ...tenantFilter }).select('_id').session(session);
      if (!before?.checkInTime && !earliestRawCheckIn && empProfile) {
        const prevLabel = addWorkDays(workDateLabel, -1);
        const prevWeekday = new Date(`${prevLabel}T00:00:00.000Z`).getUTCDay();
        const overnightShift = await StaffShift.findOne({
          employeeId: empProfile._id,
          status: 'active',
          validFrom: { $lte: prevLabel },
          validUntil: { $gte: prevLabel },
          weekdays: prevWeekday,
          $expr: { $lt: ['$endTime', '$startTime'] },
          ...tenantFilter
        }).session(session);
        if (overnightShift) {
          const prevWorkDate = startOfWorkDate(prevLabel, DEFAULT_SCHOOL_TIMEZONE);
          const prevRec = await AttendanceRecord.findOne({ userId: currentActor._id, workDate: prevWorkDate, ...tenantFilter }).session(session);
          if (prevRec?.checkInTime && !prevRec?.checkOutTime) {
            workDateLabel = prevLabel;
            workDate = prevWorkDate;
            before = prevRec;
          }
        }
      }

      if (before?.checkOutTime) {
        throw new TimekeepingError(
          'Bạn đã ghi nhận giờ ra ca hôm nay rồi. Vui lòng tải lại trang để xem giờ chốt mới nhất.',
          409,
          'ALREADY_CHECKED_OUT'
        );
      }

      const effectiveCheckIn = before?.checkInTime ? new Date(before.checkInTime) : earliestRawCheckIn;
      if (!effectiveCheckIn) {
        throw new TimekeepingError('Chưa có giờ vào ca hôm nay. Vui lòng bấm Chấm Vào ca trước.', 409, 'CHECK_IN_REQUIRED');
      }
      if (now.getTime() <= effectiveCheckIn.getTime()) {
        throw new TimekeepingError('Giờ ra ca phải sau giờ vào ca.', 409, 'INVALID_CHECK_OUT');
      }

      let scheduledStartTime = before?.scheduledStartTime || '08:00';
      if (empProfile) {
        const weekday = new Date(`${workDateLabel}T00:00:00.000Z`).getUTCDay();
        const activeShift = await StaffShift.findOne({
          employeeId: empProfile._id,
          status: 'active',
          validFrom: { $lte: workDateLabel },
          validUntil: { $gte: workDateLabel },
          weekdays: weekday,
          ...tenantFilter
        }).session(session);
        if (activeShift?.startTime) scheduledStartTime = activeShift.startTime;
      }

      const scheduledStart = createDateTime(workDateLabel, scheduledStartTime, DEFAULT_SCHOOL_TIMEZONE);
      const lateMinutes = Math.max(0, Math.floor((effectiveCheckIn.getTime() - scheduledStart.getTime()) / 60000));
      const workingMinutes = Math.max(0, Math.floor((now.getTime() - effectiveCheckIn.getTime()) / 60000));

      const saved = await AttendanceRecord.findOneAndUpdate(
        { userId: currentActor._id, workDate, ...tenantFilter },
        {
          $set: {
            tenantId: tenantContext.tenantId || null,
            employeeName: employeeName(currentActor),
            checkInTime: effectiveCheckIn,
            checkOutTime: now,
            scheduledStartTime,
            lateMinutes,
            isLate: lateMinutes > 0,
            workingMinutes,
            workday: 1,
            status: 'present',
            source: before?.source === 'manual' ? 'manual' : 'merged',
            checkInSource: before?.checkInSource || (before?.checkInTime ? 'manual' : 'biometric'),
            checkOutSource: 'manual',
            note: cleanNote || before?.note || '',
            timezone: DEFAULT_SCHOOL_TIMEZONE,
            finalized: true,
            needsRecalculation: false,
            calculatedAt: now,
            calculatedBy: 'manual'
          },
          $setOnInsert: { userId: currentActor._id, workDate }
        },
        { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true, session }
      );

      await AttendanceAuditLog.create([{
        tenantId: tenantContext.tenantId || null,
        actor: currentActor._id,
        action: 'MANUAL_CHECK_OUT',
        entity: 'AttendanceRecord',
        entityId: saved._id,
        oldValue: before?.toObject() || {},
        newValue: saved.toObject()
      }], { session });

      return saved;
    });

    return res.status(200).json({ message: 'Đã ghi nhận giờ ra ca và chốt công hôm nay', data: record });
  } catch (error) {
    return sendError(res, error);
  }
};

const createAdjustmentDraft = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const body = safeBodyOf(req);
    const document = await createDraft(req.user, body, tenantContext);
    return res.status(201).json({ message: 'Đã tạo phiếu nháp', data: document });
  } catch (error) {
    return sendError(res, error);
  }
};

const updateAdjustmentDraft = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const body = safeBodyOf(req);
    const document = await updateDraft(req.user, req.params.id, body, tenantContext);
    return res.json({ message: 'Đã cập nhật phiếu điều chỉnh', data: document });
  } catch (error) {
    return sendError(res, error);
  }
};

const submitAdjustmentDraft = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const body = safeBodyOf(req);
    const version = body.version !== undefined ? body.version : body.expectedVersion;
    const document = await submitDraft(req.user, req.params.id, version, tenantContext);
    return res.json({ message: 'Đã gửi phiếu chờ phê duyệt', data: document });
  } catch (error) {
    return sendError(res, error);
  }
};

const cancelAdjustment = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const body = safeBodyOf(req);
    const version = body.version !== undefined ? body.version : body.expectedVersion;
    const rawReason = body.cancelReason !== undefined ? body.cancelReason : (body.reason !== undefined ? body.reason : body.note);
    const reason = typeof rawReason === 'string' ? rawReason.trim() : '';
    const document = await cancelAdjustmentService(req.user, req.params.id, version, reason, tenantContext);
    return res.json({ message: 'Đã hủy phiếu điều chỉnh', data: document });
  } catch (error) {
    return sendError(res, error);
  }
};

// Compatibility endpoint for the existing client: create and submit at once.
const createCorrectionRequest = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const body = safeBodyOf(req);
    const document = await createAndSubmitLegacy(req.user, body, tenantContext);
    return res.status(201).json({
      message: 'Đã gửi đơn chấm công bù. Đơn đang chờ Admin/Principal phê duyệt.',
      data: document
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const getMyTimekeeping = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const [records, corrections, employee] = await Promise.all([
      AttendanceRecord.find({ userId: req.user._id, ...tenantFilter }).sort({ workDate: -1 }).limit(31),
      TimekeepingCorrectionRequest.find({ userId: req.user._id, ...tenantFilter }).sort({ createdAt: -1 }).limit(31),
      Employee.findOne({ userId: req.user._id, ...tenantFilter }).select('_id employeeCode fullName payrollRole tenantId')
    ]);
    const firstDate = records.length ? getWorkDate(records.at(-1).workDate) : getWorkDate();
    const shifts = employee ? await StaffShift.find({ employeeId: employee._id, status: 'active', validUntil: { $gte: firstDate }, ...tenantFilter }).lean() : [];
    const attendance = records.map((record) => {
      const date = getWorkDate(record.workDate);
      const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
      const shift = shifts.find((item) => item.validFrom <= date && item.validUntil >= date && item.weekdays.includes(weekday));
      if (!shift) {
        const stdStart = createDateTime(date, record.scheduledStartTime || '08:00', DEFAULT_SCHOOL_TIMEZONE);
        const stdEnd = createDateTime(date, '17:00', DEFAULT_SCHOOL_TIMEZONE);
        const diffStd = (left, right) => Math.max(0, Math.floor((new Date(left).getTime() - new Date(right).getTime()) / 60000));
        return {
          ...record.toObject(),
          shift: null,
          lateMinutes: record.lateMinutes ?? (record.checkInTime ? diffStd(record.checkInTime, stdStart) : null),
          earlyLeaveMinutes: record.checkOutTime ? diffStd(stdEnd, record.checkOutTime) : null,
          overtimeMinutes: record.checkOutTime ? diffStd(record.checkOutTime, stdEnd) : null
        };
      }
      const start = createDateTime(date, shift.startTime);
      const endDate = shift.endTime <= shift.startTime ? new Date(Date.parse(`${date}T00:00:00.000Z`) + 86400000).toISOString().slice(0, 10) : date;
      const end = createDateTime(endDate, shift.endTime);
      const diff = (left, right) => Math.max(0, Math.floor((left - right) / 60000));
      return {
        ...record.toObject(),
        shift: { name: shift.name, startTime: shift.startTime, endTime: shift.endTime },
        lateMinutes: record.checkInTime ? diff(record.checkInTime, start) : null,
        earlyLeaveMinutes: record.checkOutTime ? diff(end, record.checkOutTime) : null,
        overtimeMinutes: record.checkOutTime ? diff(record.checkOutTime, end) : null
      };
    });
    return res.json({
      message: 'Lấy dữ liệu chấm công thành công',
      data: {
        records: attendance,
        corrections,
        employeeCode: employee?.employeeCode || req.user?.employeeInfo?.employeeId || ''
      }
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const getDailyTimekeeping = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const date = String(req.query.date || getWorkDate());
    if (!isValidWorkDate(date)) return res.status(400).json({ message: 'Ngày công phải có định dạng YYYY-MM-DD' });
    const { start: dayStart, end: dayEnd } = getWorkDateRange(date, DEFAULT_SCHOOL_TIMEZONE);

    const targetCampus = resolveEffectiveReadCampus(req);
    const empQueryFilter = targetCampus
      ? mergeFilterWithCampus({ status: { $ne: 'resigned' }, ...tenantFilter }, buildCampusMongoCondition(targetCampus))
      : { status: { $ne: 'resigned' }, ...tenantFilter };

    const [employees, shifts, records, approvedLeaves, unlinkedRawEvents] = await Promise.all([
      Employee.find(empQueryFilter)
        .select('fullName employeeCode payrollRole position campus campusCode userId tenantId')
        .sort({ fullName: 1 })
        .lean(),
      StaffShift.find({ status: 'active', validFrom: { $lte: date }, validUntil: { $gte: date }, ...tenantFilter }).lean(),
      AttendanceRecord.find({ workDate: { $gte: dayStart, $lt: dayEnd }, ...tenantFilter }).lean(),
      LeaveRequest.find({
        status: 'approved',
        startDate: { $lt: dayEnd },
        endDate: { $gte: dayStart },
        ...tenantFilter
      }).select('employeeId leaveType reason').lean(),
      RawAttendanceEvent.find({
        workDate: { $gte: dayStart, $lt: dayEnd },
        isValid: true,
        userId: null,
        subjectType: 'EMPLOYEE',
        ...tenantFilter
      }).sort({ occurredAt: 1 }).lean()
    ]);

    // Kiểm tra bảo mật đa trường: nhân sự có gắn userId bắt buộc userId đó phải thuộc đúng tenant hiện tại;
    // nhân sự HR chưa cấp tài khoản User (`userId: null`) vẫn được hiển thị đầy đủ trên bảng chấm công trường.
    const employeeUserIds = employees.map((e) => e.userId).filter(Boolean);
    const validUsers = employeeUserIds.length > 0
      ? await User.find({ _id: { $in: employeeUserIds }, ...tenantFilter }).select('_id role').lean()
      : [];
    const validStaffUserIdSet = new Set(
      validUsers.filter((u) => !isOperationalAdminRole(u.role)).map((u) => String(u._id))
    );
    const filteredEmployees = employees.filter((e) => !e.userId || validStaffUserIdSet.has(String(e.userId)));

    const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
    const recordsByUser = new Map(records.filter((r) => r.userId).map((record) => [String(record.userId), record]));
    const leaveByEmpId = new Map(approvedLeaves.map((lr) => [String(lr.employeeId), lr]));

    const rawEventsByCode = new Map();
    for (const ev of unlinkedRawEvents) {
      const extKey = String(ev.externalPersonId || '').trim().toUpperCase();
      if (!extKey) continue;
      if (!rawEventsByCode.has(extKey)) rawEventsByCode.set(extKey, []);
      rawEventsByCode.get(extKey).push({ occurredAt: ev.occurredAt, eventType: ev.eventType });
    }

    const diffMinutes = (left, right) => Math.max(0, Math.floor((new Date(left).getTime() - new Date(right).getTime()) / 60000));

    const rows = filteredEmployees.flatMap((employee) => {
      const assigned = shifts.filter((shift) => String(shift.employeeId) === String(employee._id) && shift.weekdays.includes(weekday));
      let record = employee.userId ? (recordsByUser.get(String(employee.userId)) || null) : null;

      if (!record && !employee.userId && employee.employeeCode) {
        const variants = typeof buildPersonCodeVariants === 'function'
          ? buildPersonCodeVariants(employee.employeeCode)
          : [employee.employeeCode];
        const matchedTimes = [];
        for (const v of variants) {
          const list = rawEventsByCode.get(String(v).toUpperCase());
          if (list?.length) matchedTimes.push(...list);
        }
        if (matchedTimes.length > 0) {
          matchedTimes.sort((a, b) => new Date(a.occurredAt) - new Date(b.occurredAt));
          const firstIn = matchedTimes[0].occurredAt;
          const explicitOut = [...matchedTimes].reverse().find((x) => x.eventType === 'CHECK_OUT');
          const lastOut = explicitOut
            ? explicitOut.occurredAt
            : matchedTimes.length > 1 && (new Date(matchedTimes.at(-1).occurredAt) - new Date(firstIn) >= 5 * 60000)
              ? matchedTimes.at(-1).occurredAt
              : null;
          record = {
            checkInTime: firstIn,
            checkOutTime: lastOut,
            finalized: Boolean(firstIn && lastOut),
            source: 'biometric',
            status: firstIn && lastOut ? 'present' : 'incomplete'
          };
        }
      }

      const activeLeave = leaveByEmpId.get(String(employee._id)) || null;
      const isPaidLeave = activeLeave && ['annual', 'sick', 'maternity', 'compensatory'].includes(activeLeave.leaveType);

      const buildRowForShift = (shiftObj) => {
        const start = shiftObj ? createDateTime(date, shiftObj.startTime, DEFAULT_SCHOOL_TIMEZONE) : createDateTime(date, record?.scheduledStartTime || '08:00', DEFAULT_SCHOOL_TIMEZONE);
        const endDate = shiftObj && shiftObj.endTime <= shiftObj.startTime
          ? new Date(Date.parse(`${date}T00:00:00.000Z`) + 86400000).toISOString().slice(0, 10)
          : date;
        const end = shiftObj ? createDateTime(endDate, shiftObj.endTime, DEFAULT_SCHOOL_TIMEZONE) : null;

        const computedLate = record?.checkInTime
          ? (shiftObj ? diffMinutes(record.checkInTime, start) : (record.lateMinutes ?? diffMinutes(record.checkInTime, start)))
          : null;
        const computedEarly = shiftObj && end && record?.checkOutTime ? diffMinutes(end, record.checkOutTime) : null;
        const computedOvertime = shiftObj && end && record?.checkOutTime ? diffMinutes(record.checkOutTime, end) : null;

        let attendanceStatus = 'unmarked';
        if (record?.checkInTime && record?.checkOutTime) {
          attendanceStatus = computedLate > 0 ? 'late' : 'present';
        } else if (record?.checkInTime) {
          attendanceStatus = computedLate > 0 ? 'late_incomplete' : 'incomplete';
        } else if (activeLeave) {
          attendanceStatus = isPaidLeave ? 'paid_leave' : 'unpaid_leave';
        }

        return {
          employeeId: employee._id,
          userId: employee.userId || null,
          employeeName: employee.fullName,
          employeeCode: employee.employeeCode,
          campus: employee.campus || 'Cơ sở chính',
          campusCode: employee.campusCode || 'CS-CHINH',
          role: employee.payrollRole,
          position: employee.position,
          shift: shiftObj ? { name: shiftObj.name, startTime: shiftObj.startTime, endTime: shiftObj.endTime } : null,
          record: record || null,
          leave: activeLeave ? { leaveType: activeLeave.leaveType, isPaid: Boolean(isPaidLeave), reason: activeLeave.reason } : null,
          attendanceStatus,
          lateMinutes: computedLate,
          earlyLeaveMinutes: computedEarly,
          overtimeMinutes: computedOvertime,
          missing: !activeLeave && (!record?.checkInTime || !record?.checkOutTime)
        };
      };

      if (!assigned.length) return [buildRowForShift(null)];
      return assigned.map((shift) => buildRowForShift(shift));
    });

    const summary = {
      total: rows.length,
      checkedIn: rows.filter((r) => Boolean(r.record?.checkInTime)).length,
      completed: rows.filter((r) => Boolean(r.record?.checkInTime && r.record?.checkOutTime)).length,
      late: rows.filter((r) => (r.lateMinutes || 0) > 0).length,
      onLeave: rows.filter((r) => Boolean(r.leave && !r.record?.checkInTime)).length,
      unmarked: rows.filter((r) => !r.record?.checkInTime && !r.leave).length
    };

    return res.json({ data: { date, summary, rows } });
  } catch (error) { return sendError(res, error); }
};

const listMyAdjustments = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const documents = await TimekeepingCorrectionRequest.find({ userId: req.user._id, ...tenantFilter })
      .sort({ createdAt: -1 })
      .limit(Math.min(Number(req.query.limit) || 50, 100));
    return res.json({ data: documents });
  } catch (error) {
    return sendError(res, error);
  }
};

const getMyAdjustment = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const document = await TimekeepingCorrectionRequest.findOne({ _id: req.params.id, userId: req.user._id, ...tenantFilter });
    if (!document) return res.status(404).json({ message: 'Không tìm thấy phiếu điều chỉnh' });
    return res.json({ data: document });
  } catch (error) {
    return sendError(res, error);
  }
};

const assertCorrectionRequestCampusAccess = async (req, requestId) => {
  if (!getReqCampusContext(req).isBranchLocked) return;
  if (!mongoose.isValidObjectId(requestId)) return;
  const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
  const reqDoc = await TimekeepingCorrectionRequest.findOne({ _id: requestId, ...tenantFilter })
    .select('userId')
    .lean();
  if (!reqDoc?.userId) return;
  const [empDoc, userDoc] = await Promise.all([
    Employee.findOne({ userId: reqDoc.userId, ...tenantFilter }).select('campus campusCode').lean(),
    User.findOne({ _id: reqDoc.userId, ...tenantFilter }).select('employeeInfo.campus employeeInfo.campusCode').lean()
  ]);
  assertCampusWriteAccess(
    req,
    empDoc?.campusCode || userDoc?.employeeInfo?.campusCode || empDoc?.campus || userDoc?.employeeInfo?.campus
  );
};

const getPendingCorrectionRequests = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const targetCampus = resolveEffectiveReadCampus(req);
    const requests = await TimekeepingCorrectionRequest.find({ status: 'PENDING', ...tenantFilter })
      .populate({ path: 'userId', match: tenantFilter, select: 'username profile role employeeInfo tenantId' })
      .sort({ submittedAt: 1 });

    // Filter out items whose populated userId is null (alien user or mismatch)
    let validRequests = requests.filter((r) => r.userId !== null && r.userId !== undefined);
    if (targetCampus && validRequests.length > 0) {
      const reqUserIds = [...new Set(validRequests.map((r) => r.userId._id))];
      const empProfiles = await Employee.find({ userId: { $in: reqUserIds }, ...tenantFilter })
        .select('userId campus campusCode')
        .lean();
      const empByUserId = new Map(empProfiles.map((e) => [String(e.userId), e]));
      validRequests = validRequests.filter((r) => {
        const emp = empByUserId.get(String(r.userId._id));
        const cName = emp?.campus || r.userId.employeeInfo?.campus || '';
        const cCode = emp?.campusCode || r.userId.employeeInfo?.campusCode || '';
        return recordMatchesCampus(targetCampus, cName, cCode);
      });
    }
    return res.json({ message: 'Lấy danh sách đơn chờ duyệt thành công', data: validRequests });
  } catch (error) {
    return sendError(res, error);
  }
};

const approveCorrectionRequest = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    await assertCorrectionRequestCampusAccess(req, req.params.id);
    const body = safeBodyOf(req);
    const version = body.version !== undefined ? body.version : body.expectedVersion;
    const rawReviewNote = body.reviewNote !== undefined ? body.reviewNote : body.note;
    const reviewNote = typeof rawReviewNote === 'string' ? rawReviewNote.trim() : '';
    const document = await approveAdjustment(req.user, req.params.id, version, reviewNote, tenantContext);
    // Tính lại ngay lập tức cho đúng nhân sự & ngày công vừa phê duyệt (không phụ thuộc cron hay request phụ từ trình duyệt)
    if (document?.userId && document?.workDate) {
      await calculateAttendanceForUserDate({
        userId: document.userId,
        workDate: getWorkDate(document.workDate, DEFAULT_SCHOOL_TIMEZONE),
        actorId: req.user._id,
        calculatedBy: 'admin',
        context: tenantContext
      }).catch((recalcErr) => {
        console.warn('[approveCorrectionRequest] Đã lưu hàng đợi tính lại công:', recalcErr?.message);
      });
    }
    return res.json({ message: 'Đã phê duyệt đơn và cập nhật bảng chấm công', data: document });
  } catch (error) {
    return sendError(res, error);
  }
};

const rejectCorrectionRequest = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    await assertCorrectionRequestCampusAccess(req, req.params.id);
    const body = safeBodyOf(req);
    const version = body.version !== undefined ? body.version : body.expectedVersion;
    const rawReason = body.reviewNote !== undefined
      ? body.reviewNote
      : (body.reason !== undefined ? body.reason : (body.rejectionReason !== undefined ? body.rejectionReason : body.note));
    const reason = typeof rawReason === 'string' ? rawReason.trim() : '';
    const document = await rejectAdjustment(req.user, req.params.id, version, reason, tenantContext);
    return res.json({ message: 'Đã từ chối đơn chấm công bù', data: document });
  } catch (error) {
    return sendError(res, error);
  }
};

const recalculateAttendance = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    if (!isValidWorkDate(req.params.date)) {
      return res.status(400).json({ message: 'Ngày công phải có định dạng YYYY-MM-DD' });
    }
    const campusCtx = getReqCampusContext(req);
    if (campusCtx.isBranchLocked) {
      const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
      const scopedEmps = await Employee.find(
        mergeFilterWithCampus(
          { status: { $ne: 'resigned' }, userId: { $ne: null }, ...tenantFilter },
          buildCampusMongoCondition(campusCtx.targetCampus)
        )
      )
        .select('userId')
        .lean();
      const records = [];
      for (const emp of scopedEmps) {
        const rec = await calculateAttendanceForUserDate({
          userId: emp.userId,
          workDate: req.params.date,
          actorId: req.user._id,
          calculatedBy: 'admin',
          context: tenantContext
        });
        if (rec) records.push(rec);
      }
      return res.json({ message: 'Đã đưa dữ liệu phân hiệu vào tính lại', data: records });
    }
    const records = await recalculateAttendanceForDate(req.params.date, req.user._id, tenantContext);
    return res.json({ message: 'Đã đưa dữ liệu vào tính lại', data: records });
  } catch (error) {
    return sendError(res, error);
  }
};

const receiveDeviceEvent = async (req, res) => {
  try {
    const payload = req.body && typeof req.body === 'object'
      ? { calculateImmediately: true, ...req.body }
      : req.body;
    const result = await ingestDeviceEvent(payload);
    return res.status(result.duplicate ? 200 : 201).json({
      message: result.duplicate ? 'Log máy đã được nhận trước đó' : 'Đã lưu log máy bất biến',
      duplicate: result.duplicate,
      data: result.event
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const kioskCheckIn = async (req, res) => {
  try {
    const body = safeBodyOf(req);
    const _cleanNote = typeof body.note === 'string' ? body.note.trim() : '';
    if (body.action !== undefined && body.action !== '' && (typeof body.action !== 'string' || !['check-in', 'check-out'].includes(body.action))) {
      return res.status(400).json({ message: 'Loại chấm công không hợp lệ' });
    }
    if (body.eventType !== undefined && body.eventType !== '' && (typeof body.eventType !== 'string' || !['CHECK_IN', 'CHECK_OUT'].includes(body.eventType.toUpperCase()))) {
      return res.status(400).json({ message: 'Loại chấm công không hợp lệ' });
    }
    if (body.identifier !== undefined && body.identifier !== null && typeof body.identifier !== 'string' && typeof body.identifier !== 'number') {
      return res.status(400).json({ message: 'Mã định danh chấm công không hợp lệ' });
    }
    const cleanIdentifier = typeof body.identifier === 'string'
      ? body.identifier.trim()
      : typeof body.identifier === 'number'
        ? String(body.identifier)
        : '';
    const eventType = (body.action === 'check-out' || (typeof body.eventType === 'string' && body.eventType.toUpperCase() === 'CHECK_OUT'))
      ? 'CHECK_OUT'
      : 'CHECK_IN';
    const result = await kioskCheckInByIdentifier(req.user, cleanIdentifier || _cleanNote, eventType, assertTenantContext(req));
    return res.status(result.duplicate ? 200 : 201).json({
      message: result.duplicate
        ? `${result.employee.name} đã ghi nhận ${eventType === 'CHECK_OUT' ? 'giờ ra' : 'giờ vào'} hôm nay`
        : `Đã ghi nhận ${eventType === 'CHECK_OUT' ? 'giờ ra' : 'giờ vào'} cho ${result.employee.name}`,
      alreadyCheckedIn: result.duplicate,
      data: result
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const normalizeHHmmInput = (value) => {
  if (typeof value !== 'string') return '';
  const clean = value.trim();
  if (!clean) return '';
  if (/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(clean)) return clean.slice(0, 5);
  return clean;
};

/**
 * Hiệu chỉnh giờ vào/ra thủ công cho nhân sự (`POST /timekeeping/manual-override`)
 * dành cho Quản trị trường, Hiệu trưởng và Nhân sự (`['admin', 'principal', 'hr']`).
 * - Chặn HTTP 409 nếu kỳ kế toán của tháng công đã khóa sổ (`closed`).
 * - Tính lại chính xác số phút đi muộn, về sớm, tổng phút làm việc và ngày công.
 * - Ghi nhận đầy đủ vào `AuditLog` (`MANUAL_TIMEKEEPING_OVERRIDE`) và `AttendanceAuditLog`.
 */
const manualTimekeepingOverride = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });

    const body = safeBodyOf(req);
    const { employeeId, workDate, checkInTime, checkOutTime, reason } = body;
    if (!employeeId || !mongoose.isValidObjectId(employeeId)) {
      return res.status(400).json({ message: 'Vui lòng chọn nhân viên hợp lệ để hiệu chỉnh chấm công.' });
    }
    const cleanWorkDate = typeof workDate === 'string' ? workDate.trim() : '';
    if (!isValidWorkDate(cleanWorkDate)) {
      return res.status(400).json({ message: 'Ngày công phải có định dạng YYYY-MM-DD.' });
    }
    if (cleanWorkDate > getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE)) {
      return res.status(422).json({ message: 'Không thể hiệu chỉnh chấm công cho ngày ở tương lai.' });
    }

    if (typeof reason !== 'string') {
      return res.status(422).json({ message: 'Lý do hiệu chỉnh chấm công phải là chuỗi ký tự hợp lệ.' });
    }
    const cleanReason = reason.trim();
    if (cleanReason.length < 5) {
      return res.status(422).json({ message: 'Lý do hiệu chỉnh chấm công phải có ít nhất 5 ký tự.' });
    }

    if (checkOutTime !== undefined && checkOutTime !== null && typeof checkOutTime !== 'string') {
      return res.status(422).json({ message: 'Giờ ra ca phải đúng định dạng HH:mm (ví dụ 16:45).' });
    }
    const cleanInTime = normalizeHHmmInput(checkInTime);
    const cleanOutTime = normalizeHHmmInput(checkOutTime);
    if (!cleanInTime || !isValidTime(cleanInTime)) {
      return res.status(422).json({ message: 'Vui lòng nhập giờ vào ca hợp lệ (định dạng HH:mm, ví dụ 07:15).' });
    }
    if (cleanOutTime && !isValidTime(cleanOutTime)) {
      return res.status(422).json({ message: 'Giờ ra ca phải đúng định dạng HH:mm (ví dụ 16:45).' });
    }

    const result = await inTransaction(async (session) => {
      // Bước 1: Xác minh quyền người thao tác trong session
      const currentActor = await User.findOne({
        _id: req.user._id,
        role: { $in: ['admin', 'principal', 'hr'] },
        status: 'active',
        ...tenantFilter
      }).session(session);
      if (!currentActor) {
        throw fail('Tài khoản thực hiện không còn quyền hoặc đã bị khóa/hạ quyền.', 403);
      }

      // Bước 2 (KT-07): Kiểm tra khóa sổ kỳ kế toán của tháng chấm công
      const periodMonth = cleanWorkDate.slice(0, 7);
      const closedPeriod = await AccountingPeriod.findOne({
        ...tenantFilter,
        month: periodMonth,
        status: 'closed'
      })
        .select('month status')
        .session(session)
        .lean();
      if (closedPeriod) {
        const [yyyy, mm] = periodMonth.split('-');
        throw fail(`Kỳ kế toán tháng ${mm}/${yyyy} đã khóa sổ nên không thể hiệu chỉnh chấm công.`, 409);
      }

      // Bước 3: Tải hồ sơ nhân sự và ca làm việc theo ngày
      const employee = await Employee.findOne({
        _id: employeeId,
        status: { $ne: 'resigned' },
        ...tenantFilter
      })
        .populate({ path: 'userId', match: tenantFilter, select: 'username role status profile employeeInfo tenantId' })
        .session(session);
      if (!employee) {
        throw fail('Không tìm thấy nhân viên đang làm việc trong phạm vi trường.', 404);
      }
      assertCampusWriteAccess(req, employee.campusCode || employee.campus);

      const weekday = new Date(`${cleanWorkDate}T00:00:00.000Z`).getUTCDay();
      const activeShift = await StaffShift.findOne({
        employeeId: employee._id,
        status: 'active',
        validFrom: { $lte: cleanWorkDate },
        validUntil: { $gte: cleanWorkDate },
        weekdays: weekday,
        ...tenantFilter
      })
        .session(session)
        .lean();

      const isOvernightShift = Boolean(activeShift && activeShift.endTime <= activeShift.startTime);
      const workDateObj = startOfWorkDate(cleanWorkDate, DEFAULT_SCHOOL_TIMEZONE);
      const checkInDate = createDateTime(cleanWorkDate, cleanInTime, DEFAULT_SCHOOL_TIMEZONE);
      let checkOutDate = null;
      if (cleanOutTime) {
        const outDay = isOvernightShift && cleanOutTime <= cleanInTime
          ? addWorkDays(cleanWorkDate, 1)
          : cleanWorkDate;
        checkOutDate = createDateTime(outDay, cleanOutTime, DEFAULT_SCHOOL_TIMEZONE);
        if (checkOutDate.getTime() <= checkInDate.getTime()) {
          throw fail('Giờ ra ca phải sau giờ vào ca.', 422);
        }
      }

      const scheduledStartTime = activeShift?.startTime || '08:00';
      const scheduledEndTime = activeShift?.endTime || '17:00';
      const scheduledStart = createDateTime(cleanWorkDate, scheduledStartTime, DEFAULT_SCHOOL_TIMEZONE);
      const scheduledEndDay = isOvernightShift ? addWorkDays(cleanWorkDate, 1) : cleanWorkDate;
      const scheduledEnd = createDateTime(scheduledEndDay, scheduledEndTime, DEFAULT_SCHOOL_TIMEZONE);

      const lateMinutes = Math.max(0, Math.floor((checkInDate.getTime() - scheduledStart.getTime()) / 60000));
      const earlyLeaveMinutes = checkOutDate
        ? Math.max(0, Math.floor((scheduledEnd.getTime() - checkOutDate.getTime()) / 60000))
        : null;
      const overtimeMinutes = checkOutDate
        ? Math.max(0, Math.floor((checkOutDate.getTime() - scheduledEnd.getTime()) / 60000))
        : null;
      const workingMinutes = checkOutDate
        ? Math.max(0, Math.floor((checkOutDate.getTime() - checkInDate.getTime()) / 60000))
        : 0;
      const isComplete = Boolean(checkInDate && checkOutDate);
      const now = new Date();
      const tenantId = tenantContext.tenantId || null;

      let savedRecord = null;
      let beforeSnapshot = {};

      // Bước 4: Lưu bản ghi chấm công (hỗ trợ cả nhân sự đã gắn tài khoản Web lẫn chưa gắn tài khoản)
      const linkedUser =
        employee.userId && String(employee.userId.tenantId || '') === String(employee.tenantId || '')
          ? employee.userId
          : null;

      if (linkedUser) {
        const beforeDoc = await AttendanceRecord.findOne({
          userId: linkedUser._id,
          workDate: workDateObj,
          ...tenantFilter
        }).session(session);
        if (beforeDoc) {
          beforeSnapshot = {
            checkInTime: beforeDoc.checkInTime || null,
            checkOutTime: beforeDoc.checkOutTime || null,
            lateMinutes: beforeDoc.lateMinutes ?? 0,
            workingMinutes: beforeDoc.workingMinutes ?? 0,
            workday: beforeDoc.workday ?? 0,
            status: beforeDoc.status || 'incomplete'
          };
        }

        savedRecord = await AttendanceRecord.findOneAndUpdate(
          { userId: linkedUser._id, workDate: workDateObj, ...tenantFilter },
          {
            $set: {
              tenantId,
              employeeName: employee.fullName || employeeName(linkedUser),
              checkInTime: checkInDate,
              checkOutTime: checkOutDate,
              scheduledStartTime,
              lateMinutes,
              isLate: lateMinutes > 0,
              workingMinutes,
              workday: isComplete ? 1 : 0,
              status: isComplete ? 'present' : 'incomplete',
              source: 'manual',
              checkInSource: 'manual',
              checkOutSource: checkOutDate ? 'manual' : 'unknown',
              note: cleanReason.slice(0, 500),
              timezone: DEFAULT_SCHOOL_TIMEZONE,
              finalized: isComplete,
              needsRecalculation: false,
              calculatedAt: now,
              calculatedBy: 'admin'
            },
            $setOnInsert: { userId: linkedUser._id, workDate: workDateObj }
          },
          { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true, session }
        );
      } else {
        if (!employee.employeeCode) {
          throw fail('Nhân sự chưa có tài khoản đăng nhập và chưa cấp mã nhân viên nên không thể ghi công.', 422);
        }
        const { start: dayStart, end: dayEnd } = getWorkDateRange(cleanWorkDate, DEFAULT_SCHOOL_TIMEZONE);
        const variants = typeof buildPersonCodeVariants === 'function'
          ? buildPersonCodeVariants(String(employee.employeeCode).toUpperCase())
          : [String(employee.employeeCode).toUpperCase()];
        const prevEvents = await RawAttendanceEvent.find({
          userId: null,
          subjectType: 'EMPLOYEE',
          externalPersonId: { $in: variants },
          workDate: { $gte: dayStart, $lt: dayEnd },
          isValid: true,
          ...tenantFilter
        })
          .sort({ occurredAt: 1 })
          .session(session)
          .lean();
        if (prevEvents.length > 0) {
          beforeSnapshot = {
            checkInTime: prevEvents[0]?.occurredAt || null,
            checkOutTime: prevEvents.length > 1 ? prevEvents.at(-1)?.occurredAt : null
          };
          await RawAttendanceEvent.updateMany(
            { _id: { $in: prevEvents.map((e) => e._id) }, ...tenantFilter },
            { $set: { isValid: false, invalidReason: `Thay thế bởi hiệu chỉnh giờ công: ${cleanReason.slice(0, 200)}` } },
            { session }
          );
        }
        const batchKey = `${employee._id}_${cleanWorkDate}_${now.getTime()}_${new mongoose.Types.ObjectId().toString()}`;
        const newRawDocs = [
          {
            tenantId,
            deviceId: 'MANUAL_OVERRIDE',
            externalEventId: `OVR_IN_${batchKey}`,
            externalPersonId: String(employee.employeeCode).trim().toUpperCase(),
            mappingStatus: 'MAPPED',
            subjectType: 'EMPLOYEE',
            userId: null,
            employeeName: employee.fullName,
            workDate: workDateObj,
            eventType: 'CHECK_IN',
            source: 'MANUAL_CODE',
            authenticationMethod: 'MANUAL_CODE',
            occurredAt: checkInDate,
            timezone: DEFAULT_SCHOOL_TIMEZONE,
            isValid: true
          }
        ];
        if (checkOutDate) {
          newRawDocs.push({
            tenantId,
            deviceId: 'MANUAL_OVERRIDE',
            externalEventId: `OVR_OUT_${batchKey}`,
            externalPersonId: String(employee.employeeCode).trim().toUpperCase(),
            mappingStatus: 'MAPPED',
            subjectType: 'EMPLOYEE',
            userId: null,
            employeeName: employee.fullName,
            workDate: workDateObj,
            eventType: 'CHECK_OUT',
            source: 'MANUAL_CODE',
            authenticationMethod: 'MANUAL_CODE',
            occurredAt: checkOutDate,
            timezone: DEFAULT_SCHOOL_TIMEZONE,
            isValid: true
          });
        }
        await RawAttendanceEvent.insertMany(newRawDocs, { session });
      }

      const afterSnapshot = {
        employeeId: String(employee._id),
        employeeCode: employee.employeeCode || '',
        employeeName: employee.fullName,
        workDate: cleanWorkDate,
        checkInTime: checkInDate,
        checkOutTime: checkOutDate,
        lateMinutes,
        earlyLeaveMinutes,
        overtimeMinutes,
        workingMinutes,
        workday: isComplete ? 1 : 0,
        status: isComplete ? 'present' : 'incomplete'
      };

      // Bước 5: Ghi nhật ký kiểm toán vào cả AuditLog ('MANUAL_TIMEKEEPING_OVERRIDE') & AttendanceAuditLog
      const isSupportSession = Boolean(req.isVendorSupport && req.vendorUsername);
      const cleanVendor = isSupportSession ? String(req.vendorUsername).replace(/^@+/, '').trim() : '';
      const actorUsername = isSupportSession ? `SuperAdmin @${cleanVendor}` : (currentActor.username || 'staff');
      const actorName = isSupportSession
        ? `SuperAdmin @${cleanVendor} (Phiên hỗ trợ)`
        : (currentActor.profile?.fullName || currentActor.username || 'Nhân sự');
      const actorRole = isSupportSession ? 'superadmin_support' : currentActor.role;

      const auditDoc = new AuditLog({
        ...(tenantId ? { tenantId } : {}),
        actorId: currentActor._id,
        actorUsername,
        actorName,
        actorRole,
        action: 'MANUAL_TIMEKEEPING_OVERRIDE',
        targetType: savedRecord ? 'AttendanceRecord' : 'Employee',
        targetId: savedRecord ? savedRecord._id : employee._id,
        before: sanitizeAuditValue(beforeSnapshot),
        after: sanitizeAuditValue(afterSnapshot),
        reason: safeReason(`${employee.fullName} (${cleanWorkDate}): ${cleanReason}`).slice(0, 500),
        occurredAt: now
      });

      await Promise.all([
        auditDoc.save({ session }),
        AttendanceAuditLog.create(
          [
            {
              tenantId,
              actor: currentActor._id,
              action: 'ATTENDANCE_RECALCULATED',
              entity: savedRecord ? 'AttendanceRecord' : 'Employee',
              entityId: savedRecord ? savedRecord._id : employee._id,
              oldValue: beforeSnapshot,
              newValue: afterSnapshot,
              reason: `[Hiệu chỉnh giờ công] ${employee.fullName} (${cleanWorkDate}): ${cleanReason.slice(0, 400)}`
            }
          ],
          { session }
        )
      ]);

      return {
        record: savedRecord || afterSnapshot,
        metrics: afterSnapshot
      };
    });

    return res.status(200).json({
      message: `Đã hiệu chỉnh giờ công ngày ${cleanWorkDate.split('-').reverse().join('/')} thành công.`,
      data: result.record,
      metrics: result.metrics
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const getDeviceEvents = async (req, res) => {
  try {
    if (!req.query.userId || !req.query.workDate || !isValidWorkDate(req.query.workDate)) {
      return res.status(400).json({ message: 'Cần gửi userId và workDate theo định dạng YYYY-MM-DD' });
    }
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    if (getReqCampusContext(req).isBranchLocked && mongoose.isValidObjectId(req.query.userId)) {
      const [empDoc, userDoc] = await Promise.all([
        Employee.findOne({ userId: req.query.userId, ...tenantFilter }).select('campus campusCode').lean(),
        User.findOne({ _id: req.query.userId, ...tenantFilter }).select('employeeInfo.campus employeeInfo.campusCode').lean()
      ]);
      if (empDoc || userDoc) {
        assertCampusWriteAccess(
          req,
          empDoc?.campusCode || userDoc?.employeeInfo?.campusCode || empDoc?.campus || userDoc?.employeeInfo?.campus
        );
      }
    }
    const workDate = startOfWorkDate(req.query.workDate, DEFAULT_SCHOOL_TIMEZONE);
    const events = await RawAttendanceEvent.find({ userId: req.query.userId, workDate, ...tenantFilter })
      .sort({ occurredAt: 1 })
      .limit(Math.min(Number(req.query.limit) || 100, 500));
    return res.json({ data: events });
  } catch (error) {
    return sendError(res, error);
  }
};

module.exports = {
  approveCorrectionRequest,
  cancelAdjustment,
  createAdjustmentDraft,
  createCorrectionRequest,
  getDeviceEvents,
  getDailyTimekeeping,
  getMyAdjustment,
  getMyTimekeeping,
  getPendingCorrectionRequests,
  kioskCheckIn,
  listMyAdjustments,
  manualCheckIn,
  manualCheckOut,
  manualTimekeepingOverride,
  receiveDeviceEvent,
  recalculateAttendance,
  rejectCorrectionRequest,
  submitAdjustmentDraft,
  updateAdjustmentDraft
};
