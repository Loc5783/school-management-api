import timeFormatter from '../../../shared/vietnamTimeFormatter.js';

export const {
  VIETNAM_TIMEZONE,
  extractVietnamDateParts,
  formatVietnamDate,
  formatVietnamClock,
  formatVietnamDateTime,
  formatVietnamShortDateTime,
  formatVietnamPeriod
} = timeFormatter;

const VN_YMD_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: VIETNAM_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

/**
 * Trả về ngày hiện tại theo múi giờ Việt Nam (Asia/Ho_Chi_Minh) dưới định dạng chuẩn YYYY-MM-DD.
 * Đảm bảo trong khung giờ 00:00 - 06:59 sáng vẫn lấy đúng ngày hôm nay của Việt Nam (thay vì ngày hôm qua của UTC).
 * @param {Date|string|number} [date=new Date()]
 * @returns {string} YYYY-MM-DD
 */
export const getVietnamToday = (date = new Date()) => {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) {
    return VN_YMD_FORMATTER.format(new Date());
  }
  return VN_YMD_FORMATTER.format(d);
};

/**
 * Chuyển đổi an toàn giá trị ngày từ Backend (`00:00Z` hoặc `00:00+07:00` = `17:00Z` hôm trước)
 * sang chuỗi `YYYY-MM-DD` cho `<input type="date">` mà không bao giờ bị tụt 1 ngày theo UTC.
 * @param {Date|string|number|null|undefined} value
 * @returns {string}
 */
export const toVietnamDateInput = (value) => {
  if (!value) return '';
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return VN_YMD_FORMATTER.format(d);
};

/**
 * Cộng/trừ số ngày trên chuỗi `YYYY-MM-DD` thuần túy (không phụ thuộc múi giờ máy trạm).
 * @param {string} ymd
 * @param {number} deltaDays
 * @returns {string}
 */
export const addDaysYmd = (ymd, deltaDays) => {
  const clean = toVietnamDateInput(ymd) || getVietnamToday();
  const [y, m, d] = clean.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + Number(deltaDays || 0)));
  return utc.toISOString().slice(0, 10);
};

/**
 * Tìm ngày Thứ Hai đầu tuần của ngày bất kỳ theo chuẩn lịch Việt Nam (`YYYY-MM-DD`).
 * @param {Date|string|number} [dateOrYmd]
 * @returns {string}
 */
export const getVietnamMondayYmd = (dateOrYmd = new Date()) => {
  const clean = toVietnamDateInput(dateOrYmd) || getVietnamToday();
  const [y, m, d] = clean.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = CN, 1 = T2 ...
  const offset = weekday === 0 ? -6 : 1 - weekday;
  return addDaysYmd(clean, offset);
};
