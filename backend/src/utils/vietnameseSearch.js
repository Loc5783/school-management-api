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

const { validateVietnamesePhoneStrict } = require('./vietnamInputValidators');

/**
 * Kiểm tra số điện thoại liên hệ Việt Nam chuẩn (mặc định di động 10 số 03/05/07/08/09, tùy chọn cố định/tổng đài).
 *
 * @param {string} rawPhone
 * @param {{ required?: boolean, allowLandlineOrHotline?: boolean, fieldLabel?: string }} [options]
 * @returns {{ valid: boolean, cleaned: string, message?: string }}
 */
const validateVietnamesePhone = (rawPhone = '', options = {}) =>
  validateVietnamesePhoneStrict(rawPhone, options);

module.exports = {
  stripVietnameseDiacritics,
  buildVietnameseSearchRegex,
  validateVietnamesePhone
};

