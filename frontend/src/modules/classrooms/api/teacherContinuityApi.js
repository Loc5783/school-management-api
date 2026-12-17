/**
 * @fileoverview API Client cho Module Cảnh báo Giáo viên Nghỉ làm & Xử lý Thiếu Dữ liệu Lớp học.
 */

import api from '../../../api/axiosConfig';

/**
 * Tải báo cáo chẩn đoán tình trạng thiếu / vắng giáo viên và dữ liệu mồ côi của các lớp học.
 *
 * @param {{ date?: string, campus?: string, campusCode?: string }} [params]
 * @returns {Promise<import('axios').AxiosResponse>}
 */
export const getTeacherContinuityOverview = (params = {}) =>
  api.get('/teacher-continuity/overview', { params });

/**
 * Thực thi làm sạch dữ liệu tham chiếu giáo viên thiếu/mồ côi và (tùy chọn) đôn GV phụ tiếp quản Chủ nhiệm.
 *
 * @param {{ classroomId?: string, promoteTeacherId?: string, autoPromoteSupport?: boolean }} [payload]
 * @returns {Promise<import('axios').AxiosResponse>}
 */
export const reconcileTeacherContinuity = (payload = {}) =>
  api.post('/teacher-continuity/reconcile', payload);
