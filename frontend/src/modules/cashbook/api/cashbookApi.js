/**
 * @fileoverview Tầng gọi HTTP API của Module Sổ quỹ (`modules/cashbook/api/cashbookApi.js`).
 * Đi qua tầng cấu hình axios trung tâm, tuyệt đối không gọi trực tiếp axios/fetch trong JSX.
 */

import {
  getCashbook as fetchCashbookApi,
  saveCashReconciliation as saveCashReconciliationApi,
  exportCashbook as exportCashbookApi
} from '../../../api/finance';

export const fetchCashbook = (params) => fetchCashbookApi(params);
export const submitDailyReconciliation = (payload) => saveCashReconciliationApi(payload);
export const downloadCashbookExcel = (params) => exportCashbookApi(params);
