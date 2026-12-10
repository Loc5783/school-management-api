import api from './axiosConfig';

// Điểm danh & Check-in giờ cao điểm được bật retry tự động (tối đa 3 lần với backoff)
// vì Backend xử lý upsert theo (tenantId, studentId, date) nên hoàn toàn an toàn khi thử lại
const ATTENDANCE_RETRY_CONFIG = { retryable: true, maxRetries: 3 };

export const getAttendanceByClass = (classroomId, date) =>
  api.get(`/attendance/class/${classroomId}`, { params: date ? { date } : {} });

export const createAttendance = (data) =>
  api.post('/attendance', data, ATTENDANCE_RETRY_CONFIG);

export const createBulkAttendance = (data) =>
  api.post('/attendance/bulk', data, ATTENDANCE_RETRY_CONFIG);

export const automaticCheckIn = (identifier, method) =>
  api.post('/attendance/check-in', { identifier, method }, ATTENDANCE_RETRY_CONFIG);

export const updateAttendance = (id, data) =>
  api.put(`/attendance/${id}`, data, ATTENDANCE_RETRY_CONFIG);

export const deleteAttendance = (id) => api.delete(`/attendance/${id}`);

export const getStudentAttendance = (studentId, params) =>
  api.get(`/attendance/student/${studentId}`, { params });

export const createLeaveRequest = (data) => api.post('/attendance/leave-requests', data);
export const getLeaveRequests = (params) => api.get('/attendance/leave-requests', { params });
export const reviewLeaveRequest = (id, data) =>
  api.patch(`/attendance/leave-requests/${id}/review`, data, ATTENDANCE_RETRY_CONFIG);
export const cancelLeaveRequest = (id) =>
  api.patch(`/attendance/leave-requests/${id}/cancel`, {}, ATTENDANCE_RETRY_CONFIG);
export const getAbsenceReport = (params) => api.get('/attendance/reports/absence', { params });
export const getDailyClassAttendanceOverview = (date) =>
  api.get('/attendance/reports/daily-overview', { params: date ? { date } : {} });
