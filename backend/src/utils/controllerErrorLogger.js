'use strict';

/**
 * @fileoverview Tiện ích ghi nhận lỗi tầng Controller có chọn lọc (`controllerErrorLogger`).
 *
 * Mục đích vận hành Production:
 * - Các lỗi nghiệp vụ đã được kiểm soát (`400`, `401`, `403`, `404`, `409`, `422`) là phản hồi hợp lệ
 *   của hệ thống (ví dụ: chặn xóa lớp còn học sinh, chặn hủy hóa đơn đã thu tiền, chặn Zip-Bomb Excel)
 *   nên KHÔNG xả full stack trace ra `stderr` làm ngập log máy chủ và nhiễu cảnh báo vận hành.
 * - Chỉ ghi `console.error` đầy đủ khi phát sinh lỗi hệ thống bất thường (`statusCode >= 500` hoặc chưa gán mã).
 */

/**
 * Ghi log lỗi hệ thống bất thường (>= 500) tại tầng Controller.
 *
 * @param {string} contextLabel - Nhãn thao tác đang xử lý (VD: 'Lưu trữ lớp học')
 * @param {Error & { statusCode?: number, status?: number }} err - Đối tượng lỗi bắt được
 */
const logUnexpectedControllerError = (contextLabel, err) => {
  const code = Number(err?.statusCode || err?.status || 500);
  if (code >= 500) {
    console.error(`[Lỗi Hệ thống - ${contextLabel}]:`, err);
  }
};

module.exports = {
  logUnexpectedControllerError
};
