'use strict';

/**
 * @fileoverview [P1-10] Bộ định dạng Ngày – Giờ chuẩn Múi giờ Việt Nam (`Asia/Ho_Chi_Minh`, UTC+7)
 * dùng thống nhất trên toàn hệ thống Kindexa, không phụ thuộc múi giờ trình duyệt / thiết bị.
 */

const VIETNAM_TIMEZONE = 'Asia/Ho_Chi_Minh';

const PARTS_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: VIETNAM_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
});

/**
 * Tách các thành phần ngày/giờ theo đúng `Asia/Ho_Chi_Minh`.
 * @param {Date|string|number|null|undefined} value
 * @returns {{ day: string, month: string, year: string, hour: string, minute: string, second: string }|null}
 */
function extractVietnamDateParts(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    const clean = value.trim();
    const ymdMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (ymdMatch) {
      return {
        year: ymdMatch[1],
        month: ymdMatch[2],
        day: ymdMatch[3],
        hour: '00',
        minute: '00',
        second: '00'
      };
    }
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;

  const map = {};
  for (const part of PARTS_FORMATTER.formatToParts(d)) {
    if (part.type !== 'literal') {
      map[part.type] = part.value === '24' && part.type === 'hour' ? '00' : part.value;
    }
  }
  return map;
}

/**
 * Định dạng Ngày `DD/MM/YYYY` cố định múi giờ `Asia/Ho_Chi_Minh`.
 * @param {Date|string|number|null|undefined} value
 * @param {string} [fallback='—']
 * @returns {string}
 */
function formatVietnamDate(value, fallback = '—') {
  const p = extractVietnamDateParts(value);
  if (!p) return fallback;
  return `${p.day}/${p.month}/${p.year}`;
}

/**
 * Định dạng Giờ `HH:mm` cố định múi giờ `Asia/Ho_Chi_Minh`.
 * @param {Date|string|number|null|undefined} value
 * @param {string} [fallback='—']
 * @returns {string}
 */
function formatVietnamClock(value, fallback = '—') {
  const p = extractVietnamDateParts(value);
  if (!p) return fallback;
  return `${p.hour}:${p.minute}`;
}

/**
 * Định dạng Giờ & Ngày `HH:mm DD/MM/YYYY` cố định múi giờ `Asia/Ho_Chi_Minh`.
 * @param {Date|string|number|null|undefined} value
 * @param {string} [fallback='—']
 * @returns {string}
 */
function formatVietnamDateTime(value, fallback = '—') {
  const p = extractVietnamDateParts(value);
  if (!p) return fallback;
  return `${p.hour}:${p.minute} ${p.day}/${p.month}/${p.year}`;
}

/**
 * Định dạng Giờ & Ngày ngắn gọn `HH:mm DD/MM` cố định múi giờ `Asia/Ho_Chi_Minh` (dùng cho cột Đăng nhập gần nhất).
 * @param {Date|string|number|null|undefined} value
 * @param {string} [fallback='—']
 * @returns {string}
 */
function formatVietnamShortDateTime(value, fallback = '—') {
  const p = extractVietnamDateParts(value);
  if (!p) return fallback;
  return `${p.hour}:${p.minute} ${p.day}/${p.month}`;
}

/**
 * [P3-9] Chuẩn hóa hiển thị Kỳ tháng/năm dạng `MM/YYYY` (từ `12-2026` hoặc `2026-12` sang `12/2026`).
 * Giữ nguyên tham số API nội bộ `MM-YYYY`, chỉ đồng bộ ký tự phân cách `/` trên giao diện tiếng Việt.
 * @param {string|null|undefined} periodStr
 * @param {string} [fallback='—']
 * @returns {string}
 */
function formatVietnamPeriod(periodStr, fallback = '—') {
  if (periodStr === null || periodStr === undefined || periodStr === '') return fallback;
  const clean = String(periodStr).trim();
  const mmYyyy = clean.match(/^(0?[1-9]|1[0-2])[-/](\d{4})$/);
  if (mmYyyy) {
    return `${String(mmYyyy[1]).padStart(2, '0')}/${mmYyyy[2]}`;
  }
  const yyyyMm = clean.match(/^(\d{4})[-/](0?[1-9]|1[0-2])$/);
  if (yyyyMm) {
    return `${String(yyyyMm[2]).padStart(2, '0')}/${yyyyMm[1]}`;
  }
  return clean;
}

module.exports = {
  VIETNAM_TIMEZONE,
  extractVietnamDateParts,
  formatVietnamDate,
  formatVietnamClock,
  formatVietnamDateTime,
  formatVietnamShortDateTime,
  formatVietnamPeriod
};
