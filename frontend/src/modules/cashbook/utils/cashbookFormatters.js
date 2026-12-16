/**
 * @fileoverview Hằng số hiển thị và hàm định dạng tiền tệ / ngày làm việc của Module Sổ quỹ.
 */

export const CASHFLOW_KEYS = Object.freeze([
  'cashIn',
  'cashOut',
  'bankIn',
  'bankOut',
  'walletIn',
  'walletOut'
]);

export const CASHFLOW_FIELD_LABELS = Object.freeze({
  cashIn: 'Tiền mặt thu',
  cashOut: 'Tiền mặt chi',
  bankIn: 'Chuyển khoản thu',
  bankOut: 'Chuyển khoản chi',
  walletIn: 'Ví điện tử thu',
  walletOut: 'Ví điện tử chi'
});

export const SUMMARY_CARD_DEFINITIONS = Object.freeze([
  ['Tiền mặt thu', 'cashIn'],
  ['Tiền mặt chi', 'cashOut'],
  ['Chuyển khoản thu', 'bankIn'],
  ['Chuyển khoản chi', 'bankOut'],
  ['Ví thu', 'walletIn'],
  ['Ví chi', 'walletOut']
]);

export const SOURCE_LABELS = Object.freeze({
  tuition: 'Thu học phí',
  tuition_refund: 'Hoàn học phí',
  purchase: 'Chi mua sắm',
  operating: 'Chi vận hành',
  payroll: 'Chi lương'
});

export const METHOD_LABELS = Object.freeze({
  cash: 'Tiền mặt',
  bank_transfer: 'Chuyển khoản',
  ewallet: 'Ví điện tử',
  unknown: 'Chưa xác định'
});

export const RECONCILIATION_STATUS_LABELS = Object.freeze({
  not_recorded: 'Chưa đối soát',
  matched: 'Khớp số',
  difference: 'Có chênh lệch',
  stale: 'Sổ đã thay đổi',
  needs_review: 'Cần rà chứng từ'
});

export const formatVnd = (value) =>
  `${new Intl.NumberFormat('vi-VN').format(Number(value) || 0)} đ`;

export const formatWorkDateVi = (value) => {
  const raw = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [yyyy, mm, dd] = raw.split('-');
    return `${dd}/${mm}/${yyyy}`;
  }
  return raw || '—';
};

export const getSchoolTodayYmd = () => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const readPart = (type) => parts.find((part) => part.type === type).value;
  return `${readPart('year')}-${readPart('month')}-${readPart('day')}`;
};

export const buildBlankActualForm = () =>
  Object.fromEntries(CASHFLOW_KEYS.map((key) => [key, '0']));
