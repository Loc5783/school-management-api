/**
 * @fileoverview Tiện ích tìm kiếm tiếng Việt không dấu & kiểm tra SĐT hợp lệ ở Frontend.
 * Khắc phục T-01 (tìm kiếm không dấu), T-04 (gõ @username) và T-02 (validate SĐT).
 */

/**
 * Bỏ dấu tiếng Việt và chuyển về chữ thường để đối chiếu tìm kiếm.
 *
 * @param {string} value
 * @returns {string}
 */
export const normalizeVietnameseSearch = (value = '') =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();

/**
 * Kiểm tra xem một hoặc nhiều trường văn bản có khớp từ khóa tìm kiếm tiếng Việt không dấu hay không.
 * Tự động loại bỏ ký tự `@` ở đầu từ khóa (VD: `@admin_hanghai` -> `admin_hanghai`).
 *
 * @param {string} keyword
 * @param {Array<string | null | undefined>} fields
 * @returns {boolean}
 */
export const matchesVietnameseKeyword = (keyword = '', fields = []) => {
  const cleanNeedle = normalizeVietnameseSearch(String(keyword || '').trim().replace(/^@+/, ''));
  if (!cleanNeedle) return true;
  return fields.some((field) => normalizeVietnameseSearch(field).includes(cleanNeedle));
};

import { validateVietnamesePhoneStrict } from './vietnamInputValidators';

/**
 * Kiểm tra số điện thoại Việt Nam chuẩn 10 số di động (cho phép bỏ trống nếu không bắt buộc).
 *
 * @param {string} rawPhone
 * @param {{ required?: boolean, allowLandlineOrHotline?: boolean, fieldLabel?: string }} [options]
 * @returns {{ valid: boolean, cleaned?: string, message?: string }}
 */
export const validateVietnamesePhoneClient = (rawPhone = '', options = {}) =>
  validateVietnamesePhoneStrict(rawPhone, options);

