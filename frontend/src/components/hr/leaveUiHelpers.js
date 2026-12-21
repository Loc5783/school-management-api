/**
 * @fileoverview Hằng số nhãn hiển thị và hàm định dạng ngày dùng chung cho phân hệ Duyệt đơn nghỉ phép HR.
 */

export const LEAVE_TYPE_LABEL = {
  annual: 'Phép năm',
  sick: 'Nghỉ ốm',
  maternity: 'Thai sản',
  personal: 'Việc riêng',
  unpaid: 'Không lương',
  compensatory: 'Nghỉ bù'
};

/**
 * Định dạng chuỗi ngày (`YYYY-MM-DD` hoặc ISO) sang `DD/MM/YYYY` chuẩn múi giờ Việt Nam.
 *
 * @param {string | Date | null | undefined} value
 * @returns {string}
 */
export const formatLeaveDateVi = (value) => {
  if (!value) return '—';
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [yyyy, mm, dd] = raw.split('-');
    return `${dd}/${mm}/${yyyy}`;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return raw;
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Ho_Chi_Minh'
  }).format(parsed);
};
