import api from './axiosConfig';

export const getParentAccounts = (params = {}) =>
  api.get('/system/parents', {
    params: typeof params === 'string' ? (params ? { status: params } : {}) : params
  });
export const createParentAccount = (data) => api.post('/system/parents', data);
export const linkParentStudents = (id, studentIds, reason = '') =>
  api.patch(`/system/parents/${id}/students`, { studentIds, reason });
export const updateParentStatus = (id, status, reason = '') =>
  api.patch(`/system/parents/${id}/status`, { status, reason });
export const previewAutoSyncParentAccounts = (classroomId = '') =>
  api.get('/system/parents/auto-sync-preview', {
    params: classroomId ? { classroomId } : {}
  });
export const autoSyncParentAccounts = (classroomId = '') =>
  api.post('/system/parents/auto-sync', classroomId ? { classroomId } : {});

export const getInternalAccounts = (params = {}) => api.get('/system/accounts', { params });
export const checkAccountAvailability = (params = {}) =>
  api.get('/system/accounts/check-availability', { params });
export const createInternalAccount = (data) => api.post('/system/accounts', data);
export const updateInternalAccountRole = (id, role) => api.patch(`/system/accounts/${id}/role`, { role });
export const updateInternalAccount = (id, data) => api.patch(`/system/accounts/${id}`, data);
export const deactivateInternalAccount = (id, reason = '') =>
  api.delete(`/system/accounts/${id}`, { data: { reason } });
/** Những dữ liệu sẽ bị ảnh hưởng nếu thu hồi tài khoản (lớp chủ nhiệm, ca trực, máy chấm công). */
export const getInternalAccountImpact = (id) => api.get(`/system/accounts/${id}/impact`);
/** Đổi quyền truy cập: action = 'suspend' | 'resume' | 'restore'. */
export const changeInternalAccountAccess = (id, action, reason = '') =>
  api.patch(`/system/accounts/${id}/access`, { action, reason });

export const getAccountHandoverSlips = (params = {}) =>
  api.get('/system/accounts/handover-slips', { params });
export const markHandoverSlipsDelivered = (accountIds, delivered = true) =>
  api.patch('/system/accounts/handover-slips/delivered', { accountIds, delivered });
export const reissueAccountHandoverPassword = (id, password = '') =>
  api.post(`/system/accounts/handover-slips/${id}/reissue-password`, password ? { password } : {});
