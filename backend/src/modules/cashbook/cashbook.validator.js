'use strict';

/**
 * @fileoverview Kiểm duyệt và chuẩn hóa dữ liệu đầu vào cho Module Sổ quỹ (`cashbook.validator`).
 */

const { getWorkDate, isValidWorkDate } = require('../../utils/dateHelpers');
const {
  CASHFLOW_KEYS,
  MAX_CASHBOOK_RANGE_DAYS,
  MAX_EVIDENCE_REF_LENGTH,
  MAX_NOTE_LENGTH,
  MIN_CHANGE_REASON_LENGTH,
  MAX_CHANGE_REASON_LENGTH
} = require('./cashbook.constants');

const createValidationError = (message, statusCode = 422) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

/**
 * Kiểm tra khoảng ngày tra cứu sổ quỹ có hợp lệ và không vượt quá 31 ngày hay không.
 *
 * @param {string} from - Ngày bắt đầu (`YYYY-MM-DD`)
 * @param {string} to - Ngày kết thúc (`YYYY-MM-DD`)
 * @returns {boolean}
 */
const isValidCashbookDateRange = (from, to) => {
  if (!isValidWorkDate(from) || !isValidWorkDate(to) || from > to) {
    return false;
  }
  const diffDays = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000;
  return diffDays <= MAX_CASHBOOK_RANGE_DAYS;
};

/**
 * Chuẩn hóa và kiểm tra tham số truy vấn `GET /cashbook`.
 *
 * @param {Record<string, unknown>} query - `req.query`
 * @returns {{ from: string, to: string, page: number }}
 */
const validateCashbookQuery = (query = {}) => {
  const from = String(query.from || getWorkDate());
  const to = String(query.to || from);
  const page = Number(query.page || 1);

  if (!isValidCashbookDateRange(from, to)) {
    throw createValidationError('Chọn khoảng ngày hợp lệ, tối đa 31 ngày', 422);
  }
  if (!Number.isInteger(page) || page < 1) {
    throw createValidationError('Trang không hợp lệ', 422);
  }
  return { from, to, page };
};

/**
 * Chuẩn hóa và kiểm tra dữ liệu đầu vào khi lưu đối soát sổ quỹ `PUT /cashbook/reconciliation`.
 *
 * @param {Record<string, unknown>} body - `req.body`
 * @returns {{
 *   workDate: string,
 *   actual: Record<string, number>,
 *   evidenceReference: string,
 *   note: string,
 *   changeReason: string,
 *   expectedRevision: number
 * }}
 */
const validateReconciliationPayload = (body = {}) => {
  const workDate = String(body.workDate || '');
  if (!isValidWorkDate(workDate) || workDate > getWorkDate()) {
    throw createValidationError('Ngày đối soát không hợp lệ hoặc ở tương lai', 422);
  }

  const evidenceReference = String(body.evidenceReference || '').trim();
  const note = String(body.note || '').trim();
  const changeReason = String(body.changeReason || '').trim();

  if (!evidenceReference || evidenceReference.length > MAX_EVIDENCE_REF_LENGTH) {
    throw createValidationError('Cần mã sao kê hoặc chứng từ đối chiếu (tối đa 120 ký tự)', 422);
  }
  if (note.length > MAX_NOTE_LENGTH) {
    throw createValidationError('Ghi chú tối đa 1000 ký tự', 422);
  }

  const actual = {};
  for (const key of CASHFLOW_KEYS) {
    const amount = Number(body.actual?.[key]);
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw createValidationError(`Số đối chiếu ${key} phải là số nguyên không âm`, 422);
    }
    actual[key] = amount;
  }

  const expectedRevision = Number(body.expectedRevision || 0);
  if (!Number.isInteger(expectedRevision) || expectedRevision < 0) {
    throw createValidationError('Phiên bản đối soát không hợp lệ', 422);
  }
  if (
    expectedRevision > 0 &&
    (changeReason.length < MIN_CHANGE_REASON_LENGTH || changeReason.length > MAX_CHANGE_REASON_LENGTH)
  ) {
    throw createValidationError('Sửa đối soát cần ghi lý do từ 5 đến 500 ký tự', 422);
  }

  return {
    workDate,
    actual,
    evidenceReference,
    note,
    changeReason,
    expectedRevision
  };
};

module.exports = {
  createValidationError,
  isValidCashbookDateRange,
  validateCashbookQuery,
  validateReconciliationPayload
};
