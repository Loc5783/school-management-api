/**
 * @fileoverview Bộ hàm tiện ích dùng chung cho MonthPickerInput và DatePickerInput chuẩn Tiếng Việt.
 * Đảm bảo hiển thị 100% Tiếng Việt ("Tháng 12 / 2026", "21/12/2026", "T2..CN", "Tháng này", "Hôm nay", "Xóa")
 * bất kể trình duyệt Chrome/Edge/Windows của người dùng đang cài ngôn ngữ Tiếng Anh hay Tiếng Việt.
 */

const MODAL_HOST_SELECTOR = [
  '.modal-backdrop',
  '.account-modal-backdrop',
  '.report-modal-backdrop',
  '.asset-modal-backdrop',
  '.nutrition-modal-backdrop',
  '.hik-modal-backdrop',
  '.audit-modal-backdrop',
  '.hn-guide-modal-backdrop',
  '.hr-journal-overlay',
  '.hr-lightbox-backdrop',
  '.student-excel-import-modal-overlay'
].join(', ');

export const VI_MONTH_LABELS = [
  'Tháng 1',
  'Tháng 2',
  'Tháng 3',
  'Tháng 4',
  'Tháng 5',
  'Tháng 6',
  'Tháng 7',
  'Tháng 8',
  'Tháng 9',
  'Tháng 10',
  'Tháng 11',
  'Tháng 12'
];

export const VI_WEEKDAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

/**
 * Lấy ngày hiện tại (`YYYY-MM-DD`) theo múi giờ Việt Nam (`Asia/Ho_Chi_Minh`).
 *
 * @returns {string}
 */
export function getTodayVnYmd() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

/**
 * Lấy tháng hiện tại (`YYYY-MM`) theo múi giờ Việt Nam.
 *
 * @returns {string}
 */
export function getCurrentVnYm() {
  return getTodayVnYmd().slice(0, 7);
}

/**
 * Định dạng giá trị `YYYY-MM` sang chuỗi hiển thị Tiếng Việt `Tháng MM / YYYY`.
 *
 * @param {string} ymValue
 * @returns {string}
 */
export function formatYmToVietnamese(ymValue) {
  const match = String(ymValue || '').trim().match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  if (!match) return '';
  return `Tháng ${Number(match[2])} / ${match[1]}`;
}

/**
 * Định dạng giá trị `YYYY-MM-DD` sang chuỗi hiển thị Tiếng Việt `DD/MM/YYYY`.
 *
 * @param {string} ymdValue
 * @returns {string}
 */
export function formatYmdToVietnamese(ymdValue) {
  const match = String(ymdValue || '').trim().match(/^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
  if (!match) return '';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Tìm phần tử đích an toàn để mount Portal Popover:
 * - Nếu ô chọn nằm bên trong một Modal đang mở, gắn vào chính backdrop của Modal đó
 *   để `ModalInteractionGuard` không khóa focus/click.
 * - Ngược lại gắn trực tiếp vào `document.body`.
 *
 * @param {HTMLElement | null} triggerEl
 * @returns {HTMLElement}
 */
export function resolvePickerPortalHost(triggerEl) {
  if (typeof document === 'undefined') return null;
  const modalBackdrop = triggerEl?.closest?.(MODAL_HOST_SELECTOR);
  return modalBackdrop || document.body;
}

/**
 * Tính tọa độ `top`, `left` cho khung Popover tự động lật lên trên nếu sát mép dưới màn hình.
 *
 * @param {HTMLElement | null} triggerEl
 * @param {number} popoverWidth
 * @param {number} estimatedHeight
 * @returns {{ top: number, left: number }}
 */
export function computePopoverCoords(triggerEl, popoverWidth = 280, estimatedHeight = 270) {
  if (!triggerEl || typeof window === 'undefined') return { top: 0, left: 0 };
  const rect = triggerEl.getBoundingClientRect();
  const margin = 8;
  let left = rect.left;
  if (left + popoverWidth > window.innerWidth - margin) {
    left = Math.max(margin, window.innerWidth - popoverWidth - margin);
  }
  let top = rect.bottom + 6;
  if (top + estimatedHeight > window.innerHeight - margin && rect.top > estimatedHeight + margin) {
    top = rect.top - estimatedHeight - 6;
  }
  return { top: Math.round(top), left: Math.round(left) };
}

/**
 * Tạo sự kiện giả lập `onChange` tương thích 1-1 với `<input type="month" | "date" />`.
 *
 * @param {{ value: string, name?: string, id?: string }} payload
 * @returns {Object}
 */
export function buildSyntheticPickerEvent({ value, name, id }) {
  const target = { value, name: name || '', id: id || '' };
  return {
    target,
    currentTarget: target,
    preventDefault: () => {},
    stopPropagation: () => {}
  };
}

/**
 * Kiểm tra chuỗi `YYYY-MM-DD` có rơi vào Thứ Bảy hoặc Chủ Nhật hay không.
 *
 * @param {string} ymdValue
 * @returns {boolean}
 */
export function isWeekendYmd(ymdValue) {
  const match = String(ymdValue || '').trim().match(/^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
  if (!match) return false;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const dow = d.getDay();
  return dow === 0 || dow === 6;
}

/**
 * Chuẩn hóa chuỗi người dùng gõ tay (`DD/MM/YYYY`, `D/M/YYYY`, `DD-MM-YYYY` hoặc `DDMMYYYY`)
 * sang `YYYY-MM-DD` nếu là ngày dương lịch hợp lệ; trả về `null` nếu chưa đủ hoặc sai ngày.
 *
 * @param {string} rawText
 * @returns {string | null}
 */
export function parseVietnameseTypedDate(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return '';
  let dayNum;
  let monthNum;
  let yearNum;

  const sepMatch = trimmed.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (sepMatch) {
    dayNum = Number(sepMatch[1]);
    monthNum = Number(sepMatch[2]);
    yearNum = Number(sepMatch[3]);
  } else {
    const digitsOnly = trimmed.replace(/\D/g, '');
    if (digitsOnly.length !== 8) return null;
    dayNum = Number(digitsOnly.slice(0, 2));
    monthNum = Number(digitsOnly.slice(2, 4));
    yearNum = Number(digitsOnly.slice(4, 8));
  }

  if (yearNum < 1900 || yearNum > 2100 || monthNum < 1 || monthNum > 12 || dayNum < 1 || dayNum > 31) {
    return null;
  }
  const check = new Date(yearNum, monthNum - 1, dayNum);
  if (
    check.getFullYear() !== yearNum ||
    check.getMonth() !== monthNum - 1 ||
    check.getDate() !== dayNum
  ) {
    return null;
  }
  return `${yearNum}-${String(monthNum).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
}

/**
 * Tự động chèn dấu `/` khi người dùng gõ liên tiếp chữ số `DDMMYYYY` mà vẫn cho phép xóa lùi tự nhiên.
 *
 * @param {string} nextRaw
 * @param {string} prevRaw
 * @returns {string}
 */
export function formatTypingDateDraft(nextRaw, prevRaw = '') {
  const cleaned = String(nextRaw || '').replace(/[^\d/.-]/g, '').slice(0, 10);
  if (cleaned.length < String(prevRaw || '').length || cleaned.includes('/') || cleaned.includes('-') || cleaned.includes('.')) {
    return cleaned;
  }
  const digits = cleaned.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

/**
 * Sinh danh sách năm cho menu thả xuống trong lịch (từ `1940` đến `năm hiện tại + 15`).
 *
 * @param {number} [activeYear]
 * @returns {number[]}
 */
export function buildPickerYearOptions(activeYear) {
  const nowYear = Number(getTodayVnYmd().slice(0, 4)) || 2026;
  const minYear = Math.min(1945, activeYear || nowYear);
  const maxYear = Math.max(nowYear + 12, activeYear || nowYear);
  const years = [];
  for (let y = maxYear; y >= minYear; y -= 1) {
    years.push(y);
  }
  return years;
}

/**
 * Sinh mảng 42 ô ngày (6 hàng x 7 cột, bắt đầu từ Thứ Hai `T2` đến Chủ Nhật `CN`) cho một tháng.
 *
 * @param {number} year
 * @param {number} month - Từ `1` đến `12`
 * @returns {Array<{ ymd: string, day: number, outside: boolean }>}
 */
export function buildVietnameseCalendarCells(year, month) {
  const firstDay = new Date(year, month - 1, 1);
  // Chuyển Chủ nhật (0) -> 6, Thứ Hai (1) -> 0 ... Thứ Bảy (6) -> 5
  const mondayIndex = (firstDay.getDay() + 6) % 7;
  const startCursor = new Date(year, month - 1, 1 - mondayIndex);
  const cells = [];

  for (let i = 0; i < 42; i += 1) {
    const d = new Date(startCursor.getFullYear(), startCursor.getMonth(), startCursor.getDate() + i);
    const cellYear = d.getFullYear();
    const cellMonth = d.getMonth() + 1;
    const cellDay = d.getDate();
    const ymd = `${cellYear}-${String(cellMonth).padStart(2, '0')}-${String(cellDay).padStart(2, '0')}`;
    cells.push({
      ymd,
      day: cellDay,
      outside: cellMonth !== month || cellYear !== year
    });
  }
  return cells;
}
