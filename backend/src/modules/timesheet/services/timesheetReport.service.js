'use strict';

/**
 * @fileoverview Dịch vụ Tổng hợp Bảng Chấm Công Tháng & Bảng Công Cá Nhân (`timesheetReport.service.js`).
 * Cách ly `tenantId` & `campusScopeService`, gom truy vấn bằng `Promise.all` + `.lean()`, không trả tiền lương cho HR.
 */

const Employee = require('../../../models/zone2_hr/Employee');
const AttendanceRecord = require('../../../models/zone2_hr/AttendanceRecord');
const RawAttendanceEvent = require('../../../models/zone2_hr/RawAttendanceEvent');
const StaffShift = require('../../../models/zone2_hr/StaffShift');
const LeaveRequest = require('../../../models/zone2_hr/LeaveRequest');
const {
  resolveEffectiveReadCampus,
  buildCampusMongoCondition,
  mergeFilterWithCampus
} = require('../../../services/campusScopeService');
const {
  DEFAULT_SCHOOL_TIMEZONE,
  getWorkDate,
  startOfWorkDate
} = require('../../../utils/dateHelpers');
const { isOperationalAdminRole } = require('../../hr');
const {
  buildMonthCalendarMeta,
  getVnDayOfWeek,
  evaluateDailyTimesheetEntry
} = require('./timesheetCalculation.service');

const getPersonCodeVariants = (code) => {
  const { buildPersonCodeVariants } = require('../../../services/attendanceDeviceService');
  return typeof buildPersonCodeVariants === 'function' ? buildPersonCodeVariants(code) : [code];
};

const httpErr = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

/**
 * Chuẩn hóa tham số `month` & `year` (mặc định tháng hiện tại theo giờ VN).
 */
function resolveTimesheetPeriod(query = {}) {
  const todayKey = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
  const [curY, curM] = todayKey.split('-').map(Number);
  const month = query.month !== undefined ? Number(query.month) : curM;
  const year = query.year !== undefined ? Number(query.year) : curY;

  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw httpErr('Tháng chấm công phải từ 1 đến 12.', 400);
  }
  if (!Number.isInteger(year) || year < 2020 || year > 2100) {
    throw httpErr('Năm chấm công không hợp lệ.', 400);
  }

  const ymPrefix = `${year}-${String(month).padStart(2, '0')}`;
  const monthStart = startOfWorkDate(`${ymPrefix}-01`, DEFAULT_SCHOOL_TIMEZONE);
  const nextMonthStr = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  const monthEndExclusive = startOfWorkDate(nextMonthStr, DEFAULT_SCHOOL_TIMEZONE);

  return { month, year, ymPrefix, monthStart, monthEndExclusive, todayKey };
}

function buildRawFallbackRecord(rawEventsForDay = []) {
  if (!rawEventsForDay.length) return null;
  const sorted = [...rawEventsForDay].sort((a, b) => new Date(a.occurredAt) - new Date(b.occurredAt));
  const firstIn = sorted[0].occurredAt;
  const explicitOut = [...sorted].reverse().find((e) => e.eventType === 'CHECK_OUT');
  const lastOut = explicitOut
    ? explicitOut.occurredAt
    : sorted.length > 1 && new Date(sorted.at(-1).occurredAt) - new Date(firstIn) >= 5 * 60000
      ? sorted.at(-1).occurredAt
      : null;
  return { checkInTime: firstIn, checkOutTime: lastOut, note: '' };
}

/**
 * Tính bảng công chi tiết cả tháng cho danh sách `employees` đã lọc sẵn (không phát sinh N+1 query).
 */
async function buildTimesheetRowsForEmployees({ employees, period, tenantFilter }) {
  const { year, month, ymPrefix, monthStart, monthEndExclusive, todayKey } = period;
  const calendar = buildMonthCalendarMeta(year, month);
  const firstDayKey = `${ymPrefix}-01`;
  const lastDayKey = calendar.dateKeys.at(-1);

  const empIds = employees.map((e) => e._id);
  const userIds = employees.map((e) => e.userId?._id || e.userId).filter(Boolean);
  const unlinkedVariants = [
    ...new Set(
      employees
        .filter((e) => !e.userId && e.employeeCode)
        .flatMap((e) => getPersonCodeVariants(String(e.employeeCode).toUpperCase()))
    )
  ];

  const [shifts, records, leaves, unlinkedRaw] = await Promise.all([
    empIds.length
      ? StaffShift.find({
          employeeId: { $in: empIds },
          status: 'active',
          validFrom: { $lte: lastDayKey },
          validUntil: { $gte: firstDayKey },
          ...tenantFilter
        }).lean()
      : [],
    userIds.length
      ? AttendanceRecord.find({
          userId: { $in: userIds },
          workDate: { $gte: monthStart, $lt: monthEndExclusive },
          ...tenantFilter
        }).lean()
      : [],
    empIds.length
      ? LeaveRequest.find({
          employeeId: { $in: empIds },
          status: 'approved',
          startDate: { $lt: monthEndExclusive },
          endDate: { $gte: monthStart },
          ...tenantFilter
        })
          .select('employeeId startDate endDate leaveType reason')
          .lean()
      : [],
    unlinkedVariants.length
      ? RawAttendanceEvent.find({
          userId: null,
          subjectType: 'EMPLOYEE',
          externalPersonId: { $in: unlinkedVariants },
          workDate: { $gte: monthStart, $lt: monthEndExclusive },
          isValid: true,
          ...tenantFilter
        })
          .select('externalPersonId workDate occurredAt eventType')
          .lean()
      : []
  ]);

  const shiftsByEmp = new Map();
  shifts.forEach((sh) => {
    const k = String(sh.employeeId);
    if (!shiftsByEmp.has(k)) shiftsByEmp.set(k, []);
    shiftsByEmp.get(k).push(sh);
  });

  const recMap = new Map();
  records.forEach((rec) => {
    if (!rec.userId) return;
    recMap.set(`${String(rec.userId)}:${getWorkDate(rec.workDate, DEFAULT_SCHOOL_TIMEZONE)}`, rec);
  });

  const rawByCodeDate = new Map();
  unlinkedRaw.forEach((ev) => {
    const code = String(ev.externalPersonId || '').trim().toUpperCase();
    const key = `${code}:${getWorkDate(ev.workDate || ev.occurredAt, DEFAULT_SCHOOL_TIMEZONE)}`;
    if (!rawByCodeDate.has(key)) rawByCodeDate.set(key, []);
    rawByCodeDate.get(key).push(ev);
  });

  const leavesByEmp = new Map();
  leaves.forEach((lv) => {
    const k = String(lv.employeeId);
    if (!leavesByEmp.has(k)) leavesByEmp.set(k, []);
    leavesByEmp.get(k).push({
      ...lv,
      fromKey: getWorkDate(lv.startDate, DEFAULT_SCHOOL_TIMEZONE),
      toKey: getWorkDate(lv.endDate, DEFAULT_SCHOOL_TIMEZONE)
    });
  });

  const rows = employees.map((emp) => {
    const empIdStr = String(emp._id);
    const linkedUid = emp.userId?._id ? String(emp.userId._id) : emp.userId ? String(emp.userId) : '';
    const empShifts = shiftsByEmp.get(empIdStr) || [];
    const empLeaves = leavesByEmp.get(empIdStr) || [];
    const codeVariants = !linkedUid && emp.employeeCode
      ? getPersonCodeVariants(String(emp.employeeCode).toUpperCase())
      : [];

    const rawHireDate = emp.startDate || emp.contractStartDate || emp.createdAt || emp.userId?.createdAt || null;
    const hireDateKey = rawHireDate ? getWorkDate(rawHireDate, DEFAULT_SCHOOL_TIMEZONE) : '';

    let actualPresentDays = 0;
    let normalHours = 0;
    let overtimeHours = 0;
    let workCong = 0;
    let paidLeaveDays = 0;
    let unpaidLeaveDays = 0;
    let lateCount = 0;
    let totalLateMinutes = 0;
    let missingCheckoutCount = 0;

    const days = calendar.dateKeys.map((dateKey) => {
      const dow = getVnDayOfWeek(dateKey);
      const dayShift =
        empShifts.find(
          (sh) =>
            sh.validFrom <= dateKey &&
            sh.validUntil >= dateKey &&
            Array.isArray(sh.weekdays) &&
            sh.weekdays.includes(dow)
        ) || null;

      let rec = linkedUid ? recMap.get(`${linkedUid}:${dateKey}`) || null : null;
      if (!rec && codeVariants.length) {
        const dayEvs = codeVariants.flatMap((v) => rawByCodeDate.get(`${String(v).toUpperCase()}:${dateKey}`) || []);
        rec = buildRawFallbackRecord(dayEvs);
      }

      const dayLeave = empLeaves.find((lv) => lv.fromKey <= dateKey && lv.toKey >= dateKey) || null;
      const entry = evaluateDailyTimesheetEntry({ dateKey, todayKey, hireDateKey, record: rec, shift: dayShift, leave: dayLeave });

      if (entry.workCong >= 0.5 || entry.normalHours >= 3.5) actualPresentDays += 1;
      normalHours += entry.normalHours;
      overtimeHours += entry.overtimeHours;
      workCong += entry.workCong;
      paidLeaveDays += entry.paidLeaveCong;
      unpaidLeaveDays += entry.unpaidLeaveCong;
      if (entry.lateMinutes > 0) {
        lateCount += 1;
        totalLateMinutes += entry.lateMinutes;
      }
      if (entry.statusCode === 'MISSING_CHECKOUT') missingCheckoutCount += 1;
      return entry;
    });

    return {
      employeeId: emp._id,
      userId: linkedUid || null,
      employeeCode: emp.employeeCode || '—',
      fullName: emp.fullName,
      avatarUrl: emp.avatarUrl || emp.userId?.profile?.avatar || '',
      position: emp.position || '',
      departmentCode: emp.departmentCode || '',
      departmentName: emp.departmentName || emp.departmentId?.name || 'Chưa phân tổ',
      campus: emp.campus || 'Cơ sở chính',
      status: emp.status || 'active',
      standardWorkDays: calendar.standardWorkDays,
      actualPresentDays,
      normalHours: Math.round(normalHours * 10) / 10,
      overtimeHours: Math.round(overtimeHours * 10) / 10,
      workCong: Math.round(workCong * 100) / 100,
      paidLeaveDays: Math.round(paidLeaveDays * 100) / 100,
      unpaidLeaveDays: Math.round(unpaidLeaveDays * 100) / 100,
      totalCong: Math.round((workCong + paidLeaveDays) * 100) / 100,
      lateCount,
      totalLateMinutes,
      missingCheckoutCount,
      days
    };
  });

  return { calendar, rows };
}

/**
 * Báo cáo Bảng chấm công tháng toàn trường / phân hiệu cho HR, Kế toán, Hiệu trưởng & Admin.
 */
async function getMonthlyTimesheetReport({ req, tenantFilter, query = {} }) {
  const period = resolveTimesheetPeriod(query);
  const targetCampus = resolveEffectiveReadCampus(req, query.campus);
  const statusCond = query.employeeStatus === 'resigned' ? { status: 'resigned' } : { status: { $ne: 'resigned' } };
  const baseFilter = { ...statusCond, ...tenantFilter };
  const empFilter = targetCampus
    ? mergeFilterWithCampus(baseFilter, buildCampusMongoCondition(targetCampus))
    : baseFilter;

  const rawEmployees = await Employee.find(empFilter)
    .select('fullName employeeCode avatarUrl position payrollRole departmentId departmentCode departmentName campus campusCode status startDate contractStartDate createdAt userId tenantId')
    .populate({ path: 'departmentId', match: tenantFilter, select: 'name code' })
    .populate({ path: 'userId', match: tenantFilter, select: 'username role status profile createdAt' })
    .sort({ fullName: 1 })
    .lean();

  let employees = rawEmployees.filter((emp) => !isOperationalAdminRole(emp.userId?.role));
  const kw = String(query.search || '').trim().toLowerCase();
  if (kw) {
    employees = employees.filter(
      (e) =>
        String(e.fullName || '').toLowerCase().includes(kw) ||
        String(e.employeeCode || '').toLowerCase().includes(kw) ||
        String(e.userId?.username || '').toLowerCase().includes(kw)
    );
  }

  const { calendar, rows } = await buildTimesheetRowsForEmployees({ employees, period, tenantFilter });
  const summary = rows.reduce(
    (acc, r) => {
      acc.totalEmployees += 1;
      if (r.actualPresentDays > 0 || r.totalCong > 0) acc.activeWorkers += 1;
      acc.totalPresentDays += r.actualPresentDays;
      acc.totalNormalHours = Math.round((acc.totalNormalHours + r.normalHours) * 10) / 10;
      acc.totalCong = Math.round((acc.totalCong + r.totalCong) * 100) / 100;
      acc.totalAlerts += r.lateCount + r.missingCheckoutCount;
      return acc;
    },
    {
      month: period.month,
      year: period.year,
      standardWorkDays: calendar.standardWorkDays,
      totalEmployees: 0,
      activeWorkers: 0,
      totalPresentDays: 0,
      totalNormalHours: 0,
      totalCong: 0,
      totalAlerts: 0
    }
  );

  return { period: { month: period.month, year: period.year, standardWorkDays: calendar.standardWorkDays }, summary, rows };
}

/**
 * Bảng chấm công tháng cá nhân của chính tài khoản nhân sự đang đăng nhập (`/my-timesheet`).
 */
async function getMyMonthlyTimesheet({ user, tenantFilter, query = {} }) {
  if (isOperationalAdminRole(user?.role)) {
    throw httpErr('Tài khoản Quản trị vận hành trường không áp dụng bảng chấm công cá nhân.', 403);
  }
  const period = resolveTimesheetPeriod(query);
  let emp = await Employee.findOne({ userId: user._id, ...tenantFilter })
    .populate({ path: 'departmentId', match: tenantFilter, select: 'name code' })
    .lean();

  if (!emp) {
    emp = {
      _id: user._id,
      userId: user._id,
      employeeCode: user.employeeInfo?.employeeId || '—',
      fullName: user.profile?.fullName || user.username,
      position: user.employeeInfo?.position || user.role,
      departmentName: 'Nhân sự nhà trường',
      campus: user.employeeInfo?.campus || 'Cơ sở chính',
      status: 'active',
      createdAt: user.createdAt || null
    };
  }

  const { calendar, rows } = await buildTimesheetRowsForEmployees({ employees: [emp], period, tenantFilter });
  return {
    period: { month: period.month, year: period.year, standardWorkDays: calendar.standardWorkDays },
    timesheet: rows[0] || null
  };
}

module.exports = {
  resolveTimesheetPeriod,
  getMonthlyTimesheetReport,
  getMyMonthlyTimesheet
};
