import api from './axiosConfig';

export const listClassrooms = (includeArchived = false) =>
  api.get('/classrooms', { params: includeArchived ? { includeArchived: 'true' } : {} });
export const getTeacherCandidates = () => api.get('/classrooms/teacher-candidates');
export const createClassroom = (data) => api.post('/classrooms', data);
export const updateClassroom = (id, data) => api.put(`/classrooms/${id}`, data);
export const assignHomeroomTeacher = (id, teacherId, supportTeacherIds) =>
  api.put(`/classrooms/${id}/homeroom-teacher`, {
    teacherId,
    ...(Array.isArray(supportTeacherIds) ? { supportTeacherIds } : {})
  });
export const archiveClassroom = (id) => api.delete(`/classrooms/${id}`);
