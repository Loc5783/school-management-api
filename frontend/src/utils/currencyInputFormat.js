/**
 * Tiện ích định dạng và chuẩn hóa ô nhập tiền tệ VNĐ theo chuẩn dấu chấm phân cách hàng nghìn.
 * Ví dụ: 1000000 -> "1.000.000", "4.300.000" -> "4300000".
 * Phục vụ toàn bộ biểu mẫu Học phí, Sổ quỹ, Chi phí, Bảng lương và Tài sản trên Kindexa.
 */

/**
 * Tách chuỗi chỉ giữ lại chữ số nguyên dương (hoặc dấu trừ đầu chuỗi nếu cho phép số âm).
 *
 * @param {string|number|null|undefined} rawValue Giá trị đầu vào thô
 * @param {object} [options] Tùy chọn xử lý
 * @param {boolean} [options.allowNegative=false] Cho phép nhập số âm
 * @returns {string} Chuỗi số thuần (ví dụ "4300000", "-50000" hoặc "")
 */
export function parseVndInputToRawDigits(rawValue, { allowNegative = false } = {}) {
  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return '';
  }

  if (typeof rawValue === 'number') {
    if (!Number.isFinite(rawValue)) return '';
    const rounded = Math.trunc(rawValue);
    if (rounded < 0 && !allowNegative) return '0';
    return String(rounded);
  }

  const text = String(rawValue).trim();
  if (!text) return '';

  const isNegative = allowNegative && text.startsWith('-');
  const digitsOnly = text.replace(/\D/g, '');
  if (!digitsOnly) {
    return isNegative ? '-' : '';
  }

  // Bước 1: Loại bỏ các số 0 vô nghĩa ở đầu (trừ trường hợp giá trị đúng bằng "0")
  const normalizedDigits = digitsOnly.replace(/^0+(?=\d)/, '');
  if (normalizedDigits === '0') {
    return '0';
  }
  return isNegative ? `-${normalizedDigits}` : normalizedDigits;
}

/**
 * Định dạng chuỗi số hoặc số nguyên thành chuỗi hiển thị có dấu chấm phân cách hàng nghìn.
 *
 * @param {string|number|null|undefined} rawValue Giá trị số hoặc chuỗi số
 * @param {object} [options] Tùy chọn định dạng
 * @param {boolean} [options.allowNegative=false] Cho phép hiển thị dấu âm
 * @returns {string} Chuỗi hiển thị có dấu chấm (ví dụ "1.000.000")
 */
export function formatVndDigitsWithDots(rawValue, { allowNegative = false } = {}) {
  const clean = parseVndInputToRawDigits(rawValue, { allowNegative });
  if (!clean || clean === '-') return clean;

  const isNegative = clean.startsWith('-');
  const absDigits = isNegative ? clean.slice(1) : clean;
  const withDots = absDigits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return isNegative ? `-${withDots}` : withDots;
}

/**
 * Tính vị trí con trỏ mới sau khi định dạng lại dấu chấm để con trỏ không nhảy về cuối ô khi sửa giữa chừng.
 *
 * @param {string} formattedText Chuỗi sau khi đã chèn dấu chấm
 * @param {number} digitsBeforeCursor Số lượng chữ số (0-9) nằm bên trái con trỏ trước khi format
 * @returns {number} Chỉ số vị trí con trỏ hợp lệ trong chuỗi mới
 */
export function resolveCursorByDigitCount(formattedText, digitsBeforeCursor) {
  if (!formattedText || digitsBeforeCursor <= 0) {
    return formattedText.startsWith('-') ? 1 : 0;
  }

  let seenDigits = 0;
  for (let idx = 0; idx < formattedText.length; idx += 1) {
    if (/\d/.test(formattedText[idx])) {
      seenDigits += 1;
      if (seenDigits === digitsBeforeCursor) {
        return idx + 1;
      }
    }
  }
  return formattedText.length;
}
