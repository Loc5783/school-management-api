'use strict';

/**
 * @fileoverview [P1-11] Chính sách Trạng thái Hợp đồng Bản quyền Trường học (`Tenant.licenseExpiresAt`),
 * Tách Doanh thu Quá hạn khỏi ARR Đang hoạt động, Thời gian Ân hạn 7 ngày & Chế độ Chỉ xem (Read-Only).
 *
 * Quy tắc nghiệp vụ đã xác nhận (A6):
 * 1. Ngày hết hạn bản quyền (`licenseExpiresAt`) BẮT BUỘC phải lớn hơn ngày bắt đầu tham gia (`createdAt` / `startDate`).
 * 2. Ngay khi `licenseExpiresAt` đã qua (`daysLeft < 0`), doanh thu của trường được tách sang `overdueArr`
 *    (không cộng vào `contractedArr` / tổng ARR đang hoạt động).
 * 3. Phân tầng trạng thái hợp đồng:
 *    - `active`: Đang hoạt động bình thường (còn > 30 ngày hoặc không giới hạn ngày).
 *    - `expiring_soon`: Sắp hết hạn (còn 0..30 ngày).
 *    - `expired_grace`: Quá hạn trong 7 ngày đầu (1..7 ngày) — cho phép hoạt động kèm cảnh báo gia hạn.
 *    - `expired_readonly`: Quá hạn > 7 ngày — chuyển sang Chế độ Chỉ xem (cho phép đăng nhập, xem dữ liệu & xuất báo cáo;
 *      chặn các thao tác thêm/sửa/xóa nghiệp vụ với mã HTTP 403).
 */

const { extractVietnamDateParts } = require('../../../shared/vietnamTimeFormatter');

const GRACE_PERIOD_DAYS = 7;
const EXPIRING_SOON_DAYS = 30;

/**
 * Chuẩn hóa một mốc thời gian sang chuỗi ngày lịch Việt Nam `YYYY-MM-DD`.
 * @param {Date|string|number|null|undefined} value
 * @returns {string}
 */
function toVietnamYmdKey(value) {
  const parts = extractVietnamDateParts(value);
  if (!parts) return '';
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/**
 * Đổi `YYYY-MM-DD` sang số ngày UTC thuần túy để tính khoảng cách ngày chính xác không lệch DST/múi giờ.
 * @param {string} ymd
 * @returns {number|null}
 */
function ymdToEpochDay(ymd) {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000);
}

/**
 * Kiểm tra `licenseExpiresAt` bắt buộc phải lớn hơn ngày bắt đầu tham gia của trường (`startDate` / `createdAt`).
 * @param {Date|string|null|undefined} licenseExpiresAt
 * @param {Date|string} [startDate=new Date()]
 * @returns {{ isValid: boolean, parsedDate: Date|null, message?: string }}
 */
function validateLicenseExpiryAgainstStartDate(licenseExpiresAt, startDate = new Date()) {
  if (licenseExpiresAt === null || licenseExpiresAt === undefined || licenseExpiresAt === '') {
    return { isValid: true, parsedDate: null };
  }
  const parsed = licenseExpiresAt instanceof Date ? licenseExpiresAt : new Date(licenseExpiresAt);
  if (Number.isNaN(parsed.getTime())) {
    return {
      isValid: false,
      parsedDate: null,
      message: 'Định dạng ngày hết hạn bản quyền không hợp lệ.'
    };
  }
  const expDay = ymdToEpochDay(toVietnamYmdKey(parsed));
  const startDay = ymdToEpochDay(toVietnamYmdKey(startDate || new Date()));
  if (expDay !== null && startDay !== null && expDay <= startDay) {
    return {
      isValid: false,
      parsedDate: null,
      message: 'Ngày hết hạn hợp đồng bản quyền phải lớn hơn ngày bắt đầu tham gia của trường (tối thiểu sau 1 ngày).'
    };
  }
  return { isValid: true, parsedDate: parsed };
}

/**
 * Đánh giá trạng thái hợp đồng bản quyền hiện tại của một trường (`Tenant`).
 * @param {object|null} tenant
 * @param {Date} [now=new Date()]
 * @returns {object}
 */
function evaluateTenantLicenseState(tenant, now = new Date()) {
  const rawStatus = tenant?.status || 'active';
  if (rawStatus !== 'active') {
    return {
      contractStatus: rawStatus,
      label: rawStatus === 'suspended' ? 'Tạm ngưng' : 'Đã đóng',
      detailLabel: rawStatus === 'suspended' ? 'Tạm ngưng' : 'Đã đóng',
      isExpired: false,
      isExpiringSoon: false,
      isInGracePeriod: false,
      isReadOnly: false,
      daysLeft: null,
      overdueDays: 0,
      graceRemainingDays: 0
    };
  }

  if (!tenant?.licenseExpiresAt) {
    return {
      contractStatus: 'active',
      label: 'Hoạt động',
      detailLabel: 'Không giới hạn hạn kỳ',
      isExpired: false,
      isExpiringSoon: false,
      isInGracePeriod: false,
      isReadOnly: false,
      daysLeft: null,
      overdueDays: 0,
      graceRemainingDays: GRACE_PERIOD_DAYS
    };
  }

  const expDay = ymdToEpochDay(toVietnamYmdKey(tenant.licenseExpiresAt));
  const todayDay = ymdToEpochDay(toVietnamYmdKey(now));
  if (expDay === null || todayDay === null) {
    return {
      contractStatus: 'active',
      label: 'Hoạt động',
      detailLabel: 'Hoạt động',
      isExpired: false,
      isExpiringSoon: false,
      isInGracePeriod: false,
      isReadOnly: false,
      daysLeft: null,
      overdueDays: 0,
      graceRemainingDays: GRACE_PERIOD_DAYS
    };
  }

  const daysLeft = expDay - todayDay;
  if (daysLeft < -GRACE_PERIOD_DAYS) {
    const overdueDays = Math.abs(daysLeft);
    return {
      contractStatus: 'expired_readonly',
      label: 'Quá hạn',
      detailLabel: `Quá hạn ${overdueDays} ngày (Chỉ xem)`,
      isExpired: true,
      isExpiringSoon: false,
      isInGracePeriod: false,
      isReadOnly: true,
      daysLeft,
      overdueDays,
      graceRemainingDays: 0
    };
  }

  if (daysLeft < 0) {
    const overdueDays = Math.abs(daysLeft);
    const graceRemainingDays = Math.max(0, GRACE_PERIOD_DAYS - overdueDays);
    return {
      contractStatus: 'expired_grace',
      label: 'Quá hạn (Ân hạn)',
      detailLabel: `Quá hạn ${overdueDays} ngày · Còn ${graceRemainingDays} ngày ân hạn`,
      isExpired: true,
      isExpiringSoon: false,
      isInGracePeriod: true,
      isReadOnly: false,
      daysLeft,
      overdueDays,
      graceRemainingDays
    };
  }

  if (daysLeft <= EXPIRING_SOON_DAYS) {
    return {
      contractStatus: 'expiring_soon',
      label: 'Sắp hết hạn',
      detailLabel: daysLeft === 0 ? 'Hết hạn hôm nay' : `Còn ${daysLeft} ngày`,
      isExpired: false,
      isExpiringSoon: true,
      isInGracePeriod: false,
      isReadOnly: false,
      daysLeft,
      overdueDays: 0,
      graceRemainingDays: GRACE_PERIOD_DAYS
    };
  }

  return {
    contractStatus: 'active',
    label: 'Hoạt động',
    detailLabel: `Còn ${daysLeft} ngày`,
    isExpired: false,
    isExpiringSoon: false,
    isInGracePeriod: false,
    isReadOnly: false,
    daysLeft,
    overdueDays: 0,
    graceRemainingDays: GRACE_PERIOD_DAYS
  };
}

/**
 * Kiểm tra request HTTP có được phép thực thi khi trường đang ở Chế độ Chỉ xem (Read-Only) hay không.
 * @param {import('express').Request} req
 * @returns {boolean}
 */
function isReadOnlyAllowedRequest(req) {
  const method = String(req?.method || 'GET').toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return true;
  const baseUrl = String(req?.baseUrl || '');
  const subPath = String(req?.path || '');
  if (baseUrl === '/api/auth' || baseUrl === '/api/v1/auth') return true;
  if (/\/(logout|change-password|export)\b/i.test(subPath)) return true;
  return false;
}

module.exports = {
  GRACE_PERIOD_DAYS,
  EXPIRING_SOON_DAYS,
  toVietnamYmdKey,
  validateLicenseExpiryAgainstStartDate,
  evaluateTenantLicenseState,
  isReadOnlyAllowedRequest
};
