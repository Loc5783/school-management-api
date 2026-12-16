'use strict';

/**
 * @fileoverview Định tuyến HTTP độc lập của Module Sổ quỹ (`cashbook.routes`).
 */

const express = require('express');
const schoolAuthMiddleware = require('../../saas/middlewares/schoolAuthMiddleware');
const roleCheck = require('../../middlewares/roleCheckMiddleware');
const { rejectVicePrincipalFinance } = require('../../middlewares/subRoleAccessMiddleware');
const periodOpen = require('../../middlewares/accountingPeriodOpenMiddleware');
const { getRequestSaasMode, isFinanceAllowed } = require('../../saas/utils/saasMode');
const { getCashbook, saveDailyReconciliation } = require('./cashbook.controller');

const router = express.Router();

// Chốt chặn theo giai đoạn SaaS Mode
router.use((req, res, next) => {
  if (!isFinanceAllowed(getRequestSaasMode(req))) {
    return next('router');
  }
  return next();
});

router.use(schoolAuthMiddleware);
router.use(rejectVicePrincipalFinance);

router.get('/cashbook', roleCheck(['admin', 'principal', 'accountant']), getCashbook);
router.put(
  '/cashbook/reconciliation',
  roleCheck(['admin', 'accountant']),
  periodOpen.byWorkDate,
  saveDailyReconciliation
);

module.exports = router;
