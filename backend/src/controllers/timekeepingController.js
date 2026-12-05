const AttendanceRecord = require('../models/zone2_hr/AttendanceRecord');
const RawAttendanceEvent = require('../models/zone2_hr/RawAttendanceEvent');
const TimekeepingCorrectionRequest = require('../models/zone2_hr/TimekeepingCorrectionRequest');
const Employee = require('../models/zone2_hr/Employee');
const StaffShift = require('../models/zone2_hr/StaffShift');
const LeaveRequest = require('../models/zone2_hr/LeaveRequest');
const AttendanceAuditLog = require('../models/zone2_hr/AttendanceAuditLog');
const User = require('../models/zone1_system/User');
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
  DEFAULT_SCHOOL_TIMEZONE,
  addWorkDays,
  createDateTime,
  getWorkDate,
  getWorkDateRange,
  isValidWorkDate,
  startOfWorkDate
} = require('../utils/dateHelpers');

const employeeRoles = ['admin', 'principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'];

const sendError = (res, error) => {
  if (error instanceof TimekeepingError) {
    return res.status(error.statusCode).json({ message: error.message, code: error.code });
  }
  if (error instanceof InvalidTenantContextError) {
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
  if (error?.name === 'CastError') return res.status(400).json({ message: 'Mã định danh dữ liệu không hợp lệ' });
  console.error('Timekeeping error:', error);
  return res.status(500).json({ message: 'Không thể xử lý yêu cầu chấm công lúc này' });
};

const manualCheckIn = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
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
            note: req.body.note?.trim() || '',
            timezone: DEFAULT_SCHOOL_TIMEZONE,
            finalized: false,
            needsRecalculation: true
          },
          $setOnInsert: { userId: currentActor._id, workDate }
        },
        { new: true, upsert: true, setDefaultsOnInsert: true, session }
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
  try {
    const tenantContext = assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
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
            note: req.body?.note?.trim() || before?.note || '',
            timezone: DEFAULT_SCHOOL_TIMEZONE,
            finalized: true,
            needsRecalculation: false,
            calculatedAt: now,
            calculatedBy: 'manual'
          },
          $setOnInsert: { userId: currentActor._id, workDate }
        },
        { new: true, upsert: true, setDefaultsOnInsert: true, session }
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
    const document = await createDraft(req.user, req.body, tenantContext);
    return res.status(201).json({ message: 'Đã tạo phiếu nháp', data: document });
  } catch (error) {
    return sendError(res, error);
  }
};

const updateAdjustmentDraft = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const document = await updateDraft(req.user, req.params.id, req.body, tenantContext);
    return res.json({ message: 'Đã cập nhật phiếu điều chỉnh', data: document });
  } catch (error) {
    return sendError(res, error);
  }
};

const submitAdjustmentDraft = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const body = req.body || {};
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
    const version = req.body.version !== undefined ? req.body.version : req.body.expectedVersion;
    const reason = req.body.cancelReason || req.body.reason || '';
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
    const document = await createAndSubmitLegacy(req.user, req.body, tenantContext);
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

    const [employees, shifts, records, approvedLeaves, unlinkedRawEvents] = await Promise.all([
      Employee.find({ status: { $ne: 'resigned' }, ...tenantFilter })
        .select('fullName employeeCode payrollRole position userId tenantId')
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
      ? await User.find({ _id: { $in: employeeUserIds }, ...tenantFilter }).select('_id').lean()
      : [];
    const validUserIdSet = new Set(validUsers.map((u) => String(u._id)));
    const filteredEmployees = employees.filter((e) => !e.userId || validUserIdSet.has(String(e.userId)));

    const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
    const recordsByUser = new Map(records.filter((r) => r.userId).map((record) => [String(record.userId), record]));
    const leaveByEmpId = new Map(approvedLeaves.map((lr) => [String(lr.employeeId), lr]));

    const rawEventsByCode = new Map();
    for (const ev of unlinkedRawEvents) {
      const extKey = String(ev.externalPersonId || '').trim().toUpperCase();
      if (!extKey) continue;
      if (!rawEventsByCode.has(extKey)) rawEventsByCode.set(extKey, []);
      rawEventsByCode.get(extKey).push(ev.occurredAt);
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
          matchedTimes.sort((a, b) => new Date(a) - new Date(b));
          const firstIn = matchedTimes[0];
          const lastOut = matchedTimes.length > 1 && (new Date(matchedTimes.at(-1)) - new Date(firstIn) >= 5 * 60000)
            ? matchedTimes.at(-1)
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

const getPendingCorrectionRequests = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const requests = await TimekeepingCorrectionRequest.find({ status: 'PENDING', ...tenantFilter })
      .populate({ path: 'userId', match: tenantFilter, select: 'username profile role tenantId' })
      .sort({ submittedAt: 1 });

    // Filter out items whose populated userId is null (alien user or mismatch)
    const validRequests = requests.filter((r) => r.userId !== null && r.userId !== undefined);
    return res.json({ message: 'Lấy danh sách đơn chờ duyệt thành công', data: validRequests });
  } catch (error) {
    return sendError(res, error);
  }
};

const approveCorrectionRequest = async (req, res) => {
  try {
    const tenantContext = assertTenantContext(req);
    const version = req.body.version !== undefined ? req.body.version : req.body.expectedVersion;
    const document = await approveAdjustment(req.user, req.params.id, version, req.body.reviewNote || '', tenantContext);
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
    const version = req.body.version !== undefined ? req.body.version : req.body.expectedVersion;
    const reason = req.body.reviewNote || req.body.reason || req.body.rejectionReason || '';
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
    if (req.body.action && !['check-in', 'check-out'].includes(req.body.action)) {
      return res.status(400).json({ message: 'Loại chấm công không hợp lệ' });
    }
    if (req.body.eventType && !['CHECK_IN', 'CHECK_OUT'].includes(String(req.body.eventType).toUpperCase())) {
      return res.status(400).json({ message: 'Loại chấm công không hợp lệ' });
    }
    const eventType = (req.body.action === 'check-out' || String(req.body.eventType || '').toUpperCase() === 'CHECK_OUT')
      ? 'CHECK_OUT'
      : 'CHECK_IN';
    const result = await kioskCheckInByIdentifier(req.user, req.body.identifier, eventType, assertTenantContext(req));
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

const getDeviceEvents = async (req, res) => {
  try {
    if (!req.query.userId || !req.query.workDate || !isValidWorkDate(req.query.workDate)) {
      return res.status(400).json({ message: 'Cần gửi userId và workDate theo định dạng YYYY-MM-DD' });
    }
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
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
  receiveDeviceEvent,
  recalculateAttendance,
  rejectCorrectionRequest,
  submitAdjustmentDraft,
  updateAdjustmentDraft
};
