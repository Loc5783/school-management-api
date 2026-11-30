/**
 * @fileoverview Bộ hàm chuẩn hóa Che dấu Thông tin Nhạy cảm (`***`) cho phân hệ Nhân sự (HR).
 *
 * Mặc định mọi trường nhạy cảm (Lương, Phụ cấp, Số điện thoại, Email, Số CCCD, Mã số BHXH,
 * Mã số thuế TNCN, Số tài khoản ngân hàng, SĐT người thân) được che bằng ký tự `*` để chống
 * nhìn trộm trên màn hình (shoulder-surfing) khi tra cứu hoặc họp điều hành.
 * Người có thẩm quyền có thể bật xem tạm thời từng dòng hoặc trong Modal chi tiết.
 */

const vndFormatter = new Intl.NumberFormat('vi-VN');

/**
 * Định dạng tiền tệ VNĐ có hỗ trợ che `***`.
 *
 * @param {number | string} amount
 * @param {boolean} isRevealed
 * @param {string} [emptyText='Chưa thiết lập']
 * @returns {string}
 */
export function formatMaskedMoney(amount, isRevealed, emptyText = 'Chưa thiết lập') {
  const num = Number(amount || 0);
  if (!(num > 0)) return emptyText;
  if (!isRevealed) return '***.***.*** đ';
  return `${vndFormatter.format(Math.round(num))} đ`;
}

/**
 * Che số điện thoại dạng `090****113` (giữ 3 số đầu và 3 số cuối, che phần giữa bằng `*`).
 *
 * @param {string} phone
 * @param {boolean} isRevealed
 * @param {string} [emptyText='Chưa có SĐT']
 * @returns {string}
 */
export function formatMaskedPhone(phone, isRevealed, emptyText = 'Chưa có SĐT') {
  const clean = String(phone || '').trim();
  if (!clean) return emptyText;
  if (isRevealed) return clean;
  const digits = clean.replace(/\D/g, '');
  if (digits.length <= 4) return '****';
  if (digits.length <= 7) {
    return `${digits.slice(0, 2)}***${digits.slice(-2)}`;
  }
  return `${digits.slice(0, 3)}****${digits.slice(-3)}`;
}

/**
 * Che địa chỉ Email dạng `do***@gmail.com`.
 *
 * @param {string} email
 * @param {boolean} isRevealed
 * @param {string} [emptyText='Chưa có email']
 * @returns {string}
 */
export function formatMaskedEmail(email, isRevealed, emptyText = 'Chưa có email') {
  const clean = String(email || '').trim();
  if (!clean) return emptyText;
  if (isRevealed) return clean;
  const atIndex = clean.indexOf('@');
  if (atIndex <= 0) return '***';
  const local = clean.slice(0, atIndex);
  const domain = clean.slice(atIndex);
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***${domain}`;
}

/**
 * Che các mã định danh nhạy cảm (Số CCCD, Mã BHXH, Mã số thuế, Số tài khoản ngân hàng)
 * dạng `********1234` (chỉ giữ tối đa 4 ký tự cuối để đối chiếu nhanh).
 *
 * @param {string} code
 * @param {boolean} isRevealed
 * @param {string} [emptyText='Chưa cập nhật']
 * @returns {string}
 */
export function formatMaskedCode(code, isRevealed, emptyText = 'Chưa cập nhật') {
  const clean = String(code || '').trim();
  if (!clean) return emptyText;
  if (isRevealed) return clean;
  if (clean.length <= 4) return '****';
  const visibleTail = clean.slice(-4);
  const maskLen = Math.min(8, Math.max(4, clean.length - 4));
  return `${'*'.repeat(maskLen)}${visibleTail}`;
}

/**
 * Che các giá trị nhạy cảm trong Nhật ký lịch sử cập nhật hồ sơ (`AuditLog`) khi chế độ ẩn đang bật.
 *
 * @param {string} fieldKey
 * @param {unknown} rawVal
 * @param {boolean} isRevealed
 * @param {(key: string, val: unknown) => string} fallbackFormatter
 * @returns {string}
 */
export function formatMaskedAuditField(fieldKey, rawVal, isRevealed, fallbackFormatter) {
  if (rawVal === null || rawVal === undefined || rawVal === '') {
    return 'Chưa thiết lập';
  }
  if (isRevealed) {
    return fallbackFormatter(fieldKey, rawVal);
  }
  if (fieldKey === 'baseSalary') {
    return Number(rawVal) > 0 ? '***.***.*** đ' : 'Chưa thiết lập';
  }
  if (fieldKey === 'phone') {
    return formatMaskedPhone(String(rawVal), false, 'Chưa thiết lập');
  }
  if (fieldKey === 'email') {
    return formatMaskedEmail(String(rawVal), false, 'Chưa thiết lập');
  }
  if (['idCard', 'socialInsuranceNumber', 'taxCode'].includes(fieldKey)) {
    return formatMaskedCode(String(rawVal), false, 'Chưa thiết lập');
  }
  if (fieldKey === 'salaryConfig' && typeof rawVal === 'object') {
    return 'Cấu hình lương & STK: ******** (Đang ẩn bảo mật)';
  }
  if (fieldKey === 'familyInfo' && typeof rawVal === 'object') {
    const maskedCopy = {
      ...rawVal,
      spousePhone: rawVal.spousePhone ? formatMaskedPhone(rawVal.spousePhone, false) : '',
      emergencyContactPhone: rawVal.emergencyContactPhone
        ? formatMaskedPhone(rawVal.emergencyContactPhone, false)
        : ''
    };
    return fallbackFormatter(fieldKey, maskedCopy);
  }
  return fallbackFormatter(fieldKey, rawVal);
}

