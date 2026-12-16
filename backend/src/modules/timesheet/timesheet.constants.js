'use strict';

/**
 * @fileoverview Hằng số nghiệp vụ cho Module Bảng Chấm Công Tháng & Định mức Lương Kế toán (`timesheet.constants.js`).
 * Học tập quy chuẩn tính công theo giờ, nửa ngày / cả ngày & công chuẩn trừ Chủ nhật từ dự án JussStudio,
 * điều chỉnh phù hợp khung giờ vận hành Trường Mầm non Kindexa.
 */

const DEFAULT_PRESCHOOL_ATTENDANCE_CFG = Object.freeze({
  morningStart: '07:30',
  morningEnd: '12:00',
  afternoonStart: '13:00',
  afternoonEnd: '17:00',
  minCheckoutHalfDay: '11:30',
  minCheckoutFullDay: '16:00',
  otThresholdTime: '17:30',
  minHoursFullDay: 7.5,
  minHoursHalfDay: 3.5,
  fullDayToleranceHours: 1.0,
  lateToleranceMinutes: 10
});

const PAID_LEAVE_TYPES = Object.freeze(['annual', 'sick', 'maternity', 'compensatory']);

const TIMESHEET_VIEWER_ROLES = Object.freeze(['admin', 'principal', 'hr', 'accountant']);
const PERSONAL_TIMESHEET_ROLES = Object.freeze([
  'principal',
  'teacher',
  'accountant',
  'chef',
  'guard',
  'hr'
]);
const ACCOUNTANT_SALARY_WRITE_ROLES = Object.freeze(['admin', 'accountant']);
const ACCOUNTANT_SALARY_READ_ROLES = Object.freeze(['admin', 'principal', 'accountant']);

const DAY_NAMES_VN = Object.freeze(['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']);

module.exports = {
  DEFAULT_PRESCHOOL_ATTENDANCE_CFG,
  PAID_LEAVE_TYPES,
  TIMESHEET_VIEWER_ROLES,
  PERSONAL_TIMESHEET_ROLES,
  ACCOUNTANT_SALARY_WRITE_ROLES,
  ACCOUNTANT_SALARY_READ_ROLES,
  DAY_NAMES_VN
};
