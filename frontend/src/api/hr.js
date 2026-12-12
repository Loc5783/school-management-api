import api from './axiosConfig';
import { downloadExcelFile } from './finance';

export const getHrAudit = (params, signal) => api.get('/hr/audit', { params, signal });
export const getHrAuditOptions = () => api.get('/hr/audit/options');
export const getHrAuditEntry = (source, id) => api.get(`/hr/audit/${source}/${id}`);
export const logSensitiveHrAccess = (data) => api.post('/hr/sensitive-access-log', data);
export const getPersonalRequestContext = (params, signal) => api.get('/hr/personal-requests/context', { params, signal });
export const getMyPersonalRequests = (params, signal) => api.get('/hr/personal-requests/mine', { params, signal });
export const getStaffPersonalRequests = (params, signal) => api.get('/hr/personal-requests', { params, signal });
export const getPersonalRequest = (id) => api.get(`/hr/personal-requests/${id}`);
export const createPersonalRequest = (data) => api.post('/hr/personal-requests', data);
export const cancelPersonalRequest = (id, data) => api.patch(`/hr/personal-requests/${id}/cancel`, data);
export const processPersonalRequest = (id, data) => api.patch(`/hr/personal-requests/${id}/process`, data);
export const getHrReports = (params, signal) => api.get('/hr/reports', { params, signal });
export const exportHrReport = (params) => api.get('/hr/reports/export', { params, responseType: 'blob' });
export const getStaffHandovers = (params) => api.get('/hr/handovers', { params });
export const getInternalOverview = (params) => api.get('/hr/internal', { params });
export const sendInternalAnnouncement = (data) => api.post('/hr/internal/announcements', data);
export const publishMonthlyTimesheet = (data) => api.post('/hr/internal/timesheets', data);
export const getMyInternalAnnouncements = (params, signal) => api.get('/hr/internal/my-announcements', { params, signal });
export const getMyTimesheets = (params, signal) => api.get('/hr/internal/my-timesheets', { params, signal });
export const respondMonthlyTimesheet = (id, data) => api.patch(`/hr/internal/timesheets/${id}/respond`, data);
export const getMyHandovers = (params) => api.get('/hr/my-handovers', { params });
export const createStaffHandover = (data) => api.post('/hr/handovers', data);
export const addHandoverItem = (id, data) => api.post(`/hr/handovers/${id}/items`, data);
export const acknowledgeHandoverItem = (id, itemId, data) => api.patch(`/hr/handovers/${id}/items/${itemId}/acknowledge`, data);
export const scheduleStaffHandover = (id, data) => api.patch(`/hr/handovers/${id}/schedule`, data);
export const cancelStaffHandover = (id, data) => api.patch(`/hr/handovers/${id}/cancel`, data);
export const getStaffDevelopment = (params) => api.get('/hr/development', { params });
export const saveTrainingEvent = (id, data) => id ? api.put(`/hr/development/training/${id}`, data) : api.post('/hr/development/training', data);
export const recordTrainingResult = (id, employeeId, data) => api.patch(`/hr/development/training/${id}/participants/${employeeId}`, data);
export const finishTrainingEvent = (id, data) => api.patch(`/hr/development/training/${id}/finish`, data);
export const cancelTrainingEvent = (id, data) => api.patch(`/hr/development/training/${id}/cancel`, data);
export const saveStaffReview = (id, data) => id ? api.put(`/hr/development/reviews/${id}`, data) : api.post('/hr/development/reviews', data);
export const getProfessionalReviews = (params) => api.get('/hr/development/professional-reviews', { params });
export const reviewProfessionalAssessment = (id, data) => api.patch(`/hr/development/reviews/${id}/professional`, data);
export const finalizeStaffReview = (id, data) => api.patch(`/hr/development/reviews/${id}/finalize`, data);
export const finishImprovementPlan = (id, data) => api.patch(`/hr/development/reviews/${id}/improvement`, data);
export const getRecruitment = (params) => api.get('/hr/recruitment', { params });
export const saveHiringNeed = (id, data) => id ? api.put(`/hr/recruitment/needs/${id}`, data) : api.post('/hr/recruitment/needs', data);
export const closeHiringNeed = (id, data) => api.patch(`/hr/recruitment/needs/${id}/close`, data);
export const saveJobApplicant = (id, data) => id ? api.put(`/hr/recruitment/applicants/${id}`, data) : api.post('/hr/recruitment/applicants', data);
export const scheduleApplicantInterview = (id, data) => api.post(`/hr/recruitment/applicants/${id}/interviews`, data);
export const evaluateApplicantInterview = (id, interviewId, data) => api.patch(`/hr/recruitment/applicants/${id}/interviews/${interviewId}`, data);
export const recommendJobApplicant = (id, data) => api.patch(`/hr/recruitment/applicants/${id}/recommend`, data);
export const decideJobApplicant = (id, data) => api.patch(`/hr/recruitment/applicants/${id}/decision`, data);
export const stopJobApplicant = (id, data) => api.patch(`/hr/recruitment/applicants/${id}/stop`, data);
export const declineJobApplicant = (id, data) => api.patch(`/hr/recruitment/applicants/${id}/decline`, data);
export const addApplicantTask = (id, data) => api.post(`/hr/recruitment/applicants/${id}/tasks`, data);
export const completeApplicantTask = (id, taskId, data) => api.patch(`/hr/recruitment/applicants/${id}/tasks/${taskId}/complete`, data);
export const linkApplicantEmployee = (id, data) => api.patch(`/hr/recruitment/applicants/${id}/link-employee`, data);
export const getApplicantHistory = (id) => api.get(`/hr/recruitment/applicants/${id}/history`);
export const getCredentialOverview = (params) => api.get('/hr/credentials/overview', { params });
export const getCredentialRequirements = () => api.get('/hr/credentials/requirements');
export const saveCredentialRequirement = (id, data) => id ? api.put(`/hr/credentials/requirements/${id}`, data) : api.post('/hr/credentials/requirements', data);
export const saveCredentialPolicy = (data) => api.put('/hr/credentials/policy', data);
export const saveEmployeeCredential = (data) => {
  const isFormData = typeof FormData !== 'undefined' && data instanceof FormData;
  return api.post('/hr/credentials/records', data, isFormData ? { headers: { 'Content-Type': undefined } } : undefined);
};
export const downloadCredentialEvidence = (id) => api.get(`/hr/credentials/records/${id}/evidence`, { responseType: 'blob' });
export const parseBlobError = async (err) => {
  if (err?.response?.data instanceof Blob) {
    try {
      const text = await err.response.data.text();
      const parsed = JSON.parse(text);
      return parsed.message || parsed.error || 'Lỗi tải tệp';
    } catch {
      return 'Lỗi tải tệp';
    }
  }
  return err?.response?.data?.message || err?.message || 'Lỗi tải tệp';
};
export const reviewEmployeeCredential = (id, data) => api.patch(`/hr/credentials/records/${id}/review`, data);
export const getCredentialHistory = (id) => api.get(`/hr/credentials/records/${id}/history`);
export const getEmployees = (params) => api.get('/hr/employees', { params });
export const getDepartments = () => api.get('/hr/departments');
export const getStaffAccounts = () => api.get('/hr/staff-accounts');
export const syncStaffAccounts = () => api.post('/hr/staff-accounts/sync');
export const mergeDuplicateEmployees = () => api.post('/hr/employees/merge-duplicates');
export const createDepartment = (data) => api.post('/hr/departments', data);
export const updateDepartment = (id, data) => api.put(`/hr/departments/${id}`, data);
export const createEmployee = (data) => api.post('/hr/employees', data);
export const getEmployeeById = (id) => api.get(`/hr/employees/${id}`);
export const getEmployeeHistory = (id) => api.get(`/hr/employees/${id}/history`);
export const uploadEmployeeMedia = (employeeId, data) => {
  const isFormData = typeof FormData !== 'undefined' && data instanceof FormData;
  return api.post(
    `/hr/employees/${employeeId}/media`,
    data,
    isFormData ? { headers: { 'Content-Type': undefined } } : undefined
  );
};
export const deleteEmployeeMedia = (employeeId, mediaId) =>
  api.delete(`/hr/employees/${employeeId}/media/${mediaId}`);
export const fetchEmployeeMediaBlob = (employeeId, mediaId) =>
  api.get(`/hr/employees/${employeeId}/media/${mediaId}/file`, { responseType: 'blob' });
export const getStaffing = (date) => api.get('/hr/staffing', { params: { date } });
export const getStaffingTimetable = (params) => api.get('/hr/staffing/timetable', { params });
export const saveClassroomStaffing = (id, data) => api.put(`/hr/staffing/classrooms/${id}`, data);
export const createStaffShift = (data) => api.post('/hr/staffing/shifts', data);
export const cancelStaffShift = (id) => api.delete(`/hr/staffing/shifts/${id}`);
export const createStaffReplacement = (data) => api.post('/hr/staffing/replacements', data);
export const cancelStaffReplacement = (id) => api.delete(`/hr/staffing/replacements/${id}`);
export const updateEmployee = (id, data) => api.put(`/hr/employees/${id}`, data);
export const getMyEmployeeLeaves = () => api.get('/hr/my-leave-requests');
export const createMyEmployeeLeave = (data) => api.post('/hr/leave-requests', data);
export const getEmployeeLeaves = (params) => api.get('/hr/leave-requests', { params });
export const getEmployeeLeaveOverview = (params) => api.get('/hr/leave-requests/overview', { params });
export const reviewEmployeeLeave = (id, data) => api.patch(`/hr/leave-requests/${id}/review`, data);
export const generatePayroll = (data) => api.post('/hr/payroll/generate', data);
export const getMyPayroll = (params) => api.get('/hr/my-payroll', { params });
export const getPayroll = (params) => api.get('/hr/payroll', { params });
export const updatePayrollStatus = (id, data) => api.patch(`/hr/payroll/${id}/status`, data);
export const reopenConfirmedPayroll = (id, data) => api.patch(`/hr/payroll/${id}/reopen`, data);
export const updatePayrollAdjustment = (id, data) => api.patch(`/hr/payroll/${id}/adjustments`, data);
export const exportPayroll = (param1, param2) => {
  const params = (typeof param1 === 'object' && param1 !== null)
    ? { ...param1 }
    : { month: param1, year: param2 };
  return downloadExcelFile('/hr/payroll/export', params, `BangLuong_${params.month || ''}_${params.year || ''}.xlsx`);
};
