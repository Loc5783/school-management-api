'use strict';

/**
 * @fileoverview Tiện ích ghi nhận lỗi tầng Controller có chọn lọc (`controllerErrorLogger`).
 *
 * Mục đích vận hành Production:
 * - Các lỗi nghiệp vụ & kiểm duyệt đầu vào thuộc nhóm `4xx` (`400`, `401`, `403`, `404`, `409`, `422`,
 *   `ValidationError`, `CastError`) là phản hồi hợp lệ của hệ thống nên KHÔNG xả full stack trace ra `stderr`.
 * - Chỉ ghi `console.error` đầy đủ khi phát sinh lỗi hệ thống bất thường (`statusCode >= 500` hoặc lỗi runtime chưa gán mã).
 */

/**
 * Kiểm tra một đối tượng lỗi có phải lỗi nghiệp vụ / đầu vào nhóm 4xx đã kiểm soát hay không.
 *
 * @param {unknown} candidate - Tham số truyền vào logger
 * @returns {boolean} `true` nếu là lỗi 4xx đã kiểm soát
 */
const isControlledClientError = (candidate) => {
  if (!candidate || typeof candidate !== 'object') {
    return false;
  }
  const code = Number(candidate.statusCode || candidate.status || 0);
  if (code >= 400 && code < 500) {
    return true;
  }
  if (candidate.name === 'ValidationError' || candidate.name === 'CastError') {
    return true;
  }
  return false;
};

/**
 * Ghi log lỗi hệ thống bất thường (>= 500) tại tầng Controller.
 * Hỗ trợ truyền linh hoạt `(err)` hoặc `(contextLabel, err)` tương thích trực tiếp chữ ký `console.error`.
 *
 * @param {...unknown} args - Nhãn ngữ cảnh và/hoặc đối tượng lỗi bắt được
 */
const logUnexpectedControllerError = (...args) => {
  if (args.some(isControlledClientError)) {
    return;
  }
  console.error(...args);
};

module.exports = {
  isControlledClientError,
  logUnexpectedControllerError
};
