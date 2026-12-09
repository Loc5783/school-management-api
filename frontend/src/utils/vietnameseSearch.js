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

/**
 * Kiểm tra số điện thoại Việt Nam (cho phép bỏ trống nếu không bắt buộc).
 *
 * @param {string} rawPhone
 * @returns {{ valid: boolean, message?: string }}
 */
export const validateVietnamesePhoneClient = (rawPhone = '') => {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed) return { valid: true };
  const compact = trimmed.replace(/[\s.\-()]/g, '');
  if (!/^(0\d{9,10}|\+84\d{9,10})$/.test(compact)) {
    return {
      valid: false,
      message: 'Số điện thoại không hợp lệ (nhập 10–11 chữ số bắt đầu bằng 0 hoặc +84, VD: 0912345678).'
    };
  }
  return { valid: true };
};

