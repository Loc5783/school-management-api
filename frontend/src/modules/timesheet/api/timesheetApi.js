/**
 * @fileoverview Tầng gọi HTTP API của Module Bảng Chấm Công Tháng & Định mức Lương Kế toán (`timesheetApi.js`).
 */
import api from '../../../api/axiosConfig';

export const getMonthlyTimesheetReport = (params = {}) =>
  api.get('/timekeeping/timesheet/monthly', { params });

export const getMyMonthlyTimesheet = (params = {}) =>
  api.get('/timekeeping/timesheet/me', { params });

export const getPayrollSalaryConfigs = () =>
  api.get('/timekeeping/payroll-salary-configs');

export const updatePayrollSalaryConfig = (employeeId, payload) =>
  api.patch(`/timekeeping/payroll-salary-configs/${employeeId}`, payload);

export const overrideEmployeeDayTimekeeping = (payload) =>
  api.post('/timekeeping/manual-override', payload);

export const submitPersonalDayCorrection = (payload) =>
  api.post('/timekeeping/corrections', payload);
