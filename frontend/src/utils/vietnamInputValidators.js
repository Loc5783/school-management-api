/**
 * @fileoverview [P1-12] Cầu nối ES Module cho bộ kiểm duyệt dữ liệu nhập tiếng Việt (`shared/vietnamInputValidators.js`).
 */

import validators from '../../../shared/vietnamInputValidators.js';

export const {
  hasScreamingPersonNameWord,
  normalizeVietnamesePersonName,
  validateVietnamesePersonName,
  validateVietnamesePhoneStrict,
  validateVietnameseAddress
} = validators;

export default validators;
