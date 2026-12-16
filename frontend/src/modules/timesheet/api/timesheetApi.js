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

/**
 * Chuẩn hóa thông báo lỗi API Bảng chấm công, đặc biệt phân biệt rõ trường hợp máy chủ Backend
 * chưa được khởi động lại sau khi cập nhật mã nguồn (HTTP 501) để tránh hiểu nhầm là trường chưa bật gói tính năng.
 */
export const resolveTimesheetApiError = (err, fallbackMsg) => {
  if (err?.response?.status === 501) {
    return 'Máy chủ Backend chưa được khởi động lại để nạp API Bảng chấm công mới (HTTP 501). Vui lòng restart tiến trình Backend trên server (pm2 restart all / docker compose up -d --build).';
  }
  return err?.response?.data?.message || fallbackMsg;
};
