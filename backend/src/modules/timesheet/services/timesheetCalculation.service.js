'use strict';

/**
 * @fileoverview Động cơ Tính Giờ làm việc, Công ngày (0.5 / 1.0 công) & Bảng công tháng (`timesheetCalculation.service.js`).
 *
 * Học tập các nguyên lý cốt lõi từ `JussStudio` (`attendance.service.js` & `LOGIC_TINH_LUONG_CHI_TIET.md`):
 * 1. Công chuẩn tháng (`standardWorkDays`) = Tổng số ngày trong tháng trừ số ngày Chủ nhật (26 hoặc 27 công).
 * 2. Giờ hành chính (`normalHours`) tự động trừ thời gian giao với khung nghỉ trưa (`12:00 - 13:00`).
 * 3. Ngày Chủ nhật miễn trừ tính Đi muộn / Về sớm (`isSundayExempt = true`).
 * 4. Tách bạch "Ngày đi làm thực tế tại trường" (`actualPresentDays` — dùng đối chiếu ăn trưa)
 *    và "Tổng công tính lương" (`totalCong = workCong + paidLeaveCong`).
 */

const { DEFAULT_SCHOOL_TIMEZONE, createDateTime } = require('../../../utils/dateHelpers');
const {
  DEFAULT_PRESCHOOL_ATTENDANCE_CFG,
  PAID_LEAVE_TYPES,
  DAY_NAMES_VN
} = require('../timesheet.constants');

/**
 * Xác định thứ trong tuần theo lịch Việt Nam từ chuỗi `YYYY-MM-DD` (`0 = CN`, `1..6 = T2..T7`).
 * @param {string} dateKey
 * @returns {number}
 */
function getVnDayOfWeek(dateKey) {
  const [y, m, d] = String(dateKey || '').split('-').map(Number);
  if (!y || !m || !d) return -1;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * Sinh danh sách toàn bộ chuỗi ngày `YYYY-MM-DD` của một tháng và đếm số công chuẩn (trừ Chủ nhật).
 * @param {number} year
 * @param {number} month - `1..12`
 * @returns {{ daysInMonth: number, standardWorkDays: number, dateKeys: string[] }}
 */
function buildMonthCalendarMeta(year, month) {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const ymPrefix = `${year}-${String(month).padStart(2, '0')}`;
  const dateKeys = [];
  let standardWorkDays = 0;

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateKey = `${ymPrefix}-${String(day).padStart(2, '0')}`;
    dateKeys.push(dateKey);
    if (getVnDayOfWeek(dateKey) !== 0) {
      standardWorkDays += 1;
    }
  }

  return { daysInMonth, standardWorkDays, dateKeys };
}

/**
 * Tính Giờ hành chính (đã trừ khung nghỉ trưa 12:00–13:00) và Giờ tăng ca từ mốc vào/ra thực tế.
 * @param {Date|null} checkIn
 * @param {Date|null} checkOut
 * @param {string} dateKey
 * @param {object} cfg
 * @returns {{ normalHours: number, overtimeHours: number, totalHours: number }}
 */
function calculateWorkHoursWithLunchBreak(checkIn, checkOut, dateKey, cfg = DEFAULT_PRESCHOOL_ATTENDANCE_CFG) {
  if (!checkIn || !checkOut || checkOut <= checkIn) {
    return { normalHours: 0, overtimeHours: 0, totalHours: 0 };
  }

  const otThreshold = createDateTime(dateKey, cfg.otThresholdTime, DEFAULT_SCHOOL_TIMEZONE);
  const lunchStart = createDateTime(dateKey, cfg.morningEnd, DEFAULT_SCHOOL_TIMEZONE);
  const lunchEnd = createDateTime(dateKey, cfg.afternoonStart, DEFAULT_SCHOOL_TIMEZONE);

  const regularEnd = checkOut < otThreshold ? checkOut : otThreshold;
  let regularHours = 0;
  if (checkIn < regularEnd) {
    regularHours = (regularEnd.getTime() - checkIn.getTime()) / 3600000;
  }

  let lunchOverlap = 0;
  const overlapStart = checkIn > lunchStart ? checkIn : lunchStart;
  const overlapEnd = regularEnd < lunchEnd ? regularEnd : lunchEnd;
  if (overlapStart < overlapEnd) {
    lunchOverlap = (overlapEnd.getTime() - overlapStart.getTime()) / 3600000;
  }

  const normalHours = Math.max(0, Math.round((regularHours - lunchOverlap) * 100) / 100);

  let overtimeHours = 0;
  if (checkOut > otThreshold) {
    const otStart = checkIn > otThreshold ? checkIn : otThreshold;
    overtimeHours = Math.min(4, Math.max(0, Math.round(((checkOut.getTime() - otStart.getTime()) / 3600000) * 100) / 100));
  }

  return {
    normalHours,
    overtimeHours,
    totalHours: Math.round((normalHours + overtimeHours) * 100) / 100
  };
}

/**
 * Quy đổi số công làm việc thực tế trong ngày (`1`, `0.5`, hoặc tỷ lệ giờ) theo quy chuẩn JussStudio.
 * @param {object} params
 * @returns {number}
 */
function calculateDailyWorkCong({
  checkIn,
  checkOut,
  dateKey,
  normalHours,
  shiftTotalHours = 0,
  isSunday = false,
  cfg = DEFAULT_PRESCHOOL_ATTENDANCE_CFG
}) {
  if (!checkIn || !checkOut || checkOut <= checkIn) return 0;
  if (isSunday) {
    // Ngày Chủ nhật tính theo giờ làm thêm / trực cuối tuần; nếu trực >= 6.5h quy đổi 1 công trực
    if (normalHours >= cfg.minHoursFullDay - cfg.fullDayToleranceHours) return 1;
    if (normalHours >= cfg.minHoursHalfDay) return 0.5;
    return Math.round((normalHours / 8) * 100) / 100;
  }

  const reqFullHours = shiftTotalHours > 0 ? shiftTotalHours : cfg.minHoursFullDay;
  if (normalHours >= reqFullHours - cfg.fullDayToleranceHours) {
    return 1;
  }

  const morningEndAt = createDateTime(dateKey, cfg.morningEnd, DEFAULT_SCHOOL_TIMEZONE);
  const minHalfOutAt = createDateTime(dateKey, cfg.minCheckoutHalfDay, DEFAULT_SCHOOL_TIMEZONE);
  const minFullOutAt = createDateTime(dateKey, cfg.minCheckoutFullDay, DEFAULT_SCHOOL_TIMEZONE);

  const enteredAfternoonOnly = checkIn >= morningEndAt;
  if (!enteredAfternoonOnly && checkOut >= minFullOutAt && normalHours >= cfg.minHoursHalfDay) {
    return 1;
  }
  if (normalHours >= cfg.minHoursHalfDay || checkOut >= minHalfOutAt) {
    return 0.5;
  }

  return Math.min(0.5, Math.round((normalHours / reqFullHours) * 100) / 100);
}

/**
 * Tổng hợp trạng thái chấm công chi tiết của 1 nhân sự trong 1 ngày (`YYYY-MM-DD`).
 * @param {object} params
 * @returns {object}
 */
function evaluateDailyTimesheetEntry({
  dateKey,
  todayKey,
  hireDateKey = '',
  record = null,
  shift = null,
  leave = null,
  cfg = DEFAULT_PRESCHOOL_ATTENDANCE_CFG
}) {
  const dayOfWeek = getVnDayOfWeek(dateKey);
  const isSunday = dayOfWeek === 0;
  const isFuture = Boolean(todayKey && dateKey > todayKey);
  const isToday = dateKey === todayKey;
  const isPreHire = Boolean(hireDateKey && dateKey < hireDateKey && !record?.checkInTime && !record?.checkOutTime && !leave);

  const startTimeStr = shift?.startTime || record?.scheduledStartTime || cfg.morningStart;
  const endTimeStr = shift?.endTime || cfg.afternoonEnd;
  const checkIn = record?.checkInTime ? new Date(record.checkInTime) : null;
  const checkOut = record?.checkOutTime ? new Date(record.checkOutTime) : null;

  let shiftTotalHours = 0;
  if (shift?.startTime && shift?.endTime && shift.endTime > shift.startTime) {
    const sIn = createDateTime(dateKey, shift.startTime, DEFAULT_SCHOOL_TIMEZONE);
    const sOut = createDateTime(dateKey, shift.endTime, DEFAULT_SCHOOL_TIMEZONE);
    shiftTotalHours = Math.max(0, (sOut.getTime() - sIn.getTime()) / 3600000 - 1);
  }

  const { normalHours, overtimeHours, totalHours } = calculateWorkHoursWithLunchBreak(
    checkIn,
    checkOut,
    dateKey,
    cfg
  );

  const workCong = calculateDailyWorkCong({
    checkIn,
    checkOut,
    dateKey,
    normalHours,
    shiftTotalHours,
    isSunday,
    cfg
  });

  const hasLeave = Boolean(leave);
  const isPaidLeave = Boolean(leave && PAID_LEAVE_TYPES.includes(leave.leaveType));
  const paidLeaveCong = !isSunday && isPaidLeave ? Math.max(0, 1 - workCong) : 0;
  const unpaidLeaveCong = !isSunday && hasLeave && !isPaidLeave ? Math.max(0, 1 - workCong) : 0;
  const dailyCong = Math.min(1, Math.round((workCong + paidLeaveCong) * 100) / 100);

  let lateMinutes = 0;
  let earlyLeaveMinutes = 0;
  if (!isSunday && !hasLeave && checkIn) {
    const expectedStart = createDateTime(dateKey, startTimeStr, DEFAULT_SCHOOL_TIMEZONE);
    const rawLate = Math.floor((checkIn.getTime() - expectedStart.getTime()) / 60000);
    lateMinutes = rawLate > cfg.lateToleranceMinutes ? rawLate : 0;
  }
  if (!isSunday && !hasLeave && checkIn && checkOut && endTimeStr > startTimeStr) {
    const expectedEnd = createDateTime(dateKey, endTimeStr, DEFAULT_SCHOOL_TIMEZONE);
    const rawEarly = Math.floor((expectedEnd.getTime() - checkOut.getTime()) / 60000);
    earlyLeaveMinutes = rawEarly > cfg.lateToleranceMinutes ? rawEarly : 0;
  }

  let statusCode = 'UNMARKED';
  let statusLabel = 'Chưa có công';
  if (checkIn && checkOut) {
    if (lateMinutes > 0 && earlyLeaveMinutes > 0) {
      statusCode = 'LATE_EARLY';
      statusLabel = `Muộn ${lateMinutes}p · Sớm ${earlyLeaveMinutes}p`;
    } else if (lateMinutes > 0) {
      statusCode = 'LATE';
      statusLabel = `Đi muộn ${lateMinutes}p`;
    } else if (earlyLeaveMinutes > 0 && workCong < 1) {
      statusCode = 'HALF_DAY';
      statusLabel = workCong === 0.5 ? 'Làm nửa ngày (0.5 công)' : 'Về sớm';
    } else {
      statusCode = workCong === 0.5 ? 'HALF_DAY' : 'DONE';
      statusLabel = workCong === 0.5 ? 'Nửa ngày (0.5 công)' : 'Đủ công';
    }
  } else if (checkIn && !checkOut) {
    statusCode = isToday ? 'WORKING' : 'MISSING_CHECKOUT';
    statusLabel = isToday ? 'Đang trong ca' : 'Quên Check-out';
  } else if (hasLeave) {
    statusCode = isPaidLeave ? 'PAID_LEAVE' : 'UNPAID_LEAVE';
    statusLabel = isPaidLeave ? 'Nghỉ phép hưởng lương' : 'Nghỉ không lương';
  } else if (isSunday) {
    statusCode = 'WEEKEND';
    statusLabel = 'Chủ nhật';
  } else if (isPreHire) {
    statusCode = 'PRE_HIRE';
    statusLabel = 'Chưa nhận việc';
  } else if (!isFuture && !isToday) {
    statusCode = 'ABSENT';
    statusLabel = 'Vắng mặt';
  }

  const [, mm, dd] = dateKey.split('-');
  const cleanShiftName = shift?.name
    ? String(shift.name).replace(/\s*\([^)]*\d{1,2}:\d{2}[^)]*\)\s*/g, '').trim()
    : '';
  const shiftHoursText = `${startTimeStr}–${endTimeStr}`;
  return {
    dateKey,
    dayLabel: `${dd}/${mm} (${DAY_NAMES_VN[dayOfWeek] || ''})`,
    dayOfWeek,
    isSunday,
    isFuture,
    isPreHire,
    shiftName: cleanShiftName || (isSunday ? 'Nghỉ cuối tuần' : isPreHire ? 'Chưa nhận việc' : 'Ca Hành chính'),
    shiftHours: shiftHoursText,
    shiftLabel: cleanShiftName ? `${cleanShiftName} · ${shiftHoursText}` : shiftHoursText,
    checkInTime: checkIn ? checkIn.toISOString() : null,
    checkOutTime: checkOut ? checkOut.toISOString() : null,
    normalHours,
    overtimeHours,
    totalHours,
    lateMinutes,
    earlyLeaveMinutes,
    workCong,
    paidLeaveCong,
    unpaidLeaveCong,
    dailyCong,
    statusCode,
    statusLabel,
    note: record?.note || leave?.reason || '',
    canRequestCorrection: !isFuture && !isPreHire && (!checkIn || (!checkOut && !isToday)) && !isSunday && !hasLeave
  };
}

module.exports = {
  getVnDayOfWeek,
  buildMonthCalendarMeta,
  calculateWorkHoursWithLunchBreak,
  calculateDailyWorkCong,
  evaluateDailyTimesheetEntry
};
