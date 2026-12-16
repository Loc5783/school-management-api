'use strict';

/**
 * @fileoverview Hằng số cấu hình, giới hạn nghiệp vụ và mã trạng thái của Module Sổ quỹ (`cashbook`).
 */

const CASHFLOW_KEYS = Object.freeze([
  'cashIn',
  'cashOut',
  'bankIn',
  'bankOut',
  'walletIn',
  'walletOut'
]);

const RECONCILIATION_STATUS = Object.freeze({
  NOT_RECORDED: 'not_recorded',
  MATCHED: 'matched',
  DIFFERENCE: 'difference',
  STALE: 'stale',
  NEEDS_REVIEW: 'needs_review'
});

const MAX_CASHBOOK_RANGE_DAYS = 30; // Khoảng từ ngày -> đến ngày tối đa 31 ngày (chênh lệch <= 30 ngày)
const CASHBOOK_PAGE_SIZE = 20;
const MAX_EVIDENCE_REF_LENGTH = 120;
const MAX_NOTE_LENGTH = 1000;
const MIN_CHANGE_REASON_LENGTH = 5;
const MAX_CHANGE_REASON_LENGTH = 500;

const ALLOWED_RECONCILIATION_ROLES = Object.freeze(['admin', 'accountant', 'principal']);

module.exports = {
  CASHFLOW_KEYS,
  RECONCILIATION_STATUS,
  MAX_CASHBOOK_RANGE_DAYS,
  CASHBOOK_PAGE_SIZE,
  MAX_EVIDENCE_REF_LENGTH,
  MAX_NOTE_LENGTH,
  MIN_CHANGE_REASON_LENGTH,
  MAX_CHANGE_REASON_LENGTH,
  ALLOWED_RECONCILIATION_ROLES
};
