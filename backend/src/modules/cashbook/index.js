'use strict';

/**
 * @fileoverview Cổng Giao tiếp Duy nhất (Public Facade) của Module Sổ quỹ (`modules/cashbook/index.js`).
 *
 * NOTE: Theo Điều 1.3 `AGENTS.md`, mọi phân hệ khác (như Báo cáo Kế toán, Xuất Excel Tài chính)
 * bắt buộc truy cập `loadEntries`, `statusOf`, `getCashbookData` thông qua tệp `index.js` này.
 */

const { registerBackendModule } = require('../moduleRegistry');
const { isFinanceAllowed } = require('../../saas/utils/saasMode');
const cashbookRouter = require('./cashbook.routes');
const { getCashbook, saveDailyReconciliation } = require('./cashbook.controller');
const {
  loadEntries,
  statusOf,
  getCashbookData,
  recordDailyReconciliation
} = require('./services/cashbook.service');

const cashbookModule = registerBackendModule({
  moduleKey: 'cashbook',
  licenseModuleKey: 'finance',
  mountPaths: ['/api/v1/finance', '/api/finance'],
  isAllowedInMode: isFinanceAllowed,
  router: cashbookRouter,
  publicServices: {
    loadEntries,
    statusOf,
    getCashbookData,
    recordDailyReconciliation
  }
});

module.exports = {
  cashbookModule,
  router: cashbookRouter,
  publicServices: cashbookModule.publicServices,
  // Xuất trực tiếp để tương thích ngược sạch sẽ với các caller hiện hữu
  getCashbook,
  saveDailyReconciliation,
  loadEntries,
  statusOf,
  getCashbookData
};
