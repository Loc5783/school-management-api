/**
 * @fileoverview Tầng gọi HTTP API của Module Dinh dưỡng & Xếp lịch Thực đơn Ngẫu nhiên của Trường.
 * Tuân thủ `AGENTS.md`: Mọi lời gọi HTTP đi qua `axiosConfig.js`, tuyệt đối không gọi trực tiếp trong JSX.
 */
import api from '../../../api/axiosConfig';

/**
 * Tạo nhanh món ăn riêng của nhà trường ngay trong Studio lập thực đơn tuần.
 *
 * @param {Object} payload - Thông tin món ăn mới của trường
 * @returns {Promise<import('axios').AxiosResponse>}
 */
export const createQuickSchoolDishApi = (payload) =>
  api.post('/nutrition/dishes/quick-school', payload);

/**
 * Xếp ngẫu nhiên thực đơn tuần 5 ngày kết hợp Món riêng của trường & Kho chuẩn Bộ Y tế.
 *
 * @param {Object} payload - Cấu hình xếp lịch (bao gồm `dishSourceMode`, `pinnedDishIds`, ...)
 * @returns {Promise<import('axios').AxiosResponse>}
 */
export const autoGenerateSchoolMenuApi = (payload) =>
  api.post('/nutrition/menus/auto-generate', payload);
