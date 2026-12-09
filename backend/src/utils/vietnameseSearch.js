'use strict';

/**
 * @fileoverview Tiện ích chuẩn hóa & xây dựng biểu thức tìm kiếm tiếng Việt không dấu cho MongoDB (`$regex`).
 *
 * Mục đích:
 * - Cho phép người dùng gõ không dấu ("hoa nang", "tuan") vẫn khớp dữ liệu có dấu ("Hoa Nắng", "Tuấn").
 * - Tự động loại bỏ ký tự `@` ở đầu từ khóa khi tìm theo `@username` (khắc phục T-01, T-04).
 * - Chuẩn hóa kiểm tra định dạng số điện thoại Việt Nam (khắc phục T-02).
 */

const VIETNAMESE_CHAR_CLASSES = {
  a: '[aàáạảãâầấậẩẫăằắặẳẵ]',
  e: '[eèéẹẻẽêềếệểễ]',
  i: '[iìíịỉĩ]',
  o: '[oòóọỏõôồốộổỗơờớợởỡ]',
  u: '[uùúụủũưừứựửữ]',
  y: '[yỳýỵỷỹ]',
  d: '[dđ]'
};

/**
 * Chuyển chuỗi tiếng Việt sang dạng thường không dấu để so sánh nhanh trong bộ nhớ.
 *
 * @param {string} value
 * @returns {string}
 */
const stripVietnameseDiacritics = (value = '') =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();

/**
 * Xây dựng chuỗi regex an toàn cho MongoDB `$regex` khớp tiếng Việt không phân biệt dấu và hoa/thường.
 * Tự động cắt khoảng trắng thừa và ký tự `@` ở đầu từ khóa tìm username.
 *
 * @param {string} rawQuery
 * @returns {string} Chuỗi regex đã escape an toàn (rỗng nếu không có từ khóa)
 */
const buildVietnameseSearchRegex = (rawQuery = '') => {
  const cleaned = String(rawQuery || '').trim().replace(/^@+/, '').trim();
  if (!cleaned) return '';

  const normalized = stripVietnameseDiacritics(cleaned);
  let pattern = '';
  for (const ch of normalized) {
    if (VIETNAMESE_CHAR_CLASSES[ch]) {
      pattern += VIETNAMESE_CHAR_CLASSES[ch];
    } else {
      pattern += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  return pattern;
};

/**
 * Kiểm tra số điện thoại liên hệ Việt Nam hợp lệ (cho phép bỏ trống nếu trường không bắt buộc).
 * Chấp nhận 10–11 chữ số bắt đầu bằng `0` hoặc `+84` (sau khi bỏ khoảng trắng, dấu gạch ngang, dấu chấm).
 *
 * @param {string} rawPhone
 * @returns {{ valid: boolean, cleaned: string, message?: string }}
 */
const validateVietnamesePhone = (rawPhone = '') => {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed) return { valid: true, cleaned: '' };

  const compact = trimmed.replace(/[\s.\-()]/g, '');
  if (!/^(0\d{9,10}|\+84\d{9,10})$/.test(compact)) {
    return {
      valid: false,
      cleaned: trimmed,
      message: 'Số điện thoại không hợp lệ (nhập 10–11 chữ số bắt đầu bằng 0 hoặc +84, VD: 0912345678)'
    };
  }
  return { valid: true, cleaned: trimmed.slice(0, 25) };
};

module.exports = {
  stripVietnameseDiacritics,
  buildVietnameseSearchRegex,
  validateVietnamesePhone
};

