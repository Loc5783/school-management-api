'use strict';

/**
 * @fileoverview Định tuyến HTTP của Module Bảng Chấm Công Tháng & Định mức Lương Kế toán (`timesheet.routes.js`).
 *
 * NOTE: Gắn `schoolAuthMiddleware` trực tiếp trên từng route (thay vì `router.use`) để khi router được gắn trước
 * `schoolTimekeepingRoutes` trên cùng prefix `/api/timekeeping`, các endpoint phần cứng không dùng Bearer JWT
 * (`/device-events`, `/webhook`) đi xuyên qua an toàn 100% và không phát sinh truy vấn xác thực lặp 2 lần.
 */

const express = require('express');
const schoolAuthMiddleware = require('../../saas/middlewares/schoolAuthMiddleware');
const roleCheck = require('../../middlewares/roleCheckMiddleware');
const { rejectVicePrincipalFinance } = require('../../middlewares/subRoleAccessMiddleware');
const { getRequestSaasMode, isHrAllowed, isFinanceAllowed } = require('../../saas/utils/saasMode');
const {
  TIMESHEET_VIEWER_ROLES,
  PERSONAL_TIMESHEET_ROLES,
  ACCOUNTANT_SALARY_READ_ROLES,
  ACCOUNTANT_SALARY_WRITE_ROLES
} = require('./timesheet.constants');
const {
  getMonthlyTimesheet,
  getPersonalMonthlyTimesheet,
  getAccountantSalaryConfigs,
  patchAccountantSalaryConfig
} = require('./timesheet.controller');

const router = express.Router();

const requireHrSaasMode = (req, res, next) =>
  isHrAllowed(getRequestSaasMode(req)) ? next() : next('router');

const requireFinanceSaasMode = (req, res, next) =>
  isFinanceAllowed(getRequestSaasMode(req)) ? next() : next('router');

// 1. Bảng chấm công tổng hợp tháng (HR, Kế toán, Hiệu trưởng, Admin — Không chứa dữ liệu lương)
router.get(
  '/timesheet/monthly',
  requireHrSaasMode,
  schoolAuthMiddleware,
  roleCheck(TIMESHEET_VIEWER_ROLES),
  getMonthlyTimesheet
);

// 2. Bảng chấm công tháng cá nhân của mọi nhân sự hưởng lương
router.get(
  '/timesheet/me',
  requireHrSaasMode,
  schoolAuthMiddleware,
  roleCheck(PERSONAL_TIMESHEET_ROLES),
  getPersonalMonthlyTimesheet
);

// 3. Định mức lương hợp đồng dành riêng cho Kế toán (HR bị chặn 403 hoàn toàn)
router.get(
  '/payroll-salary-configs',
  requireFinanceSaasMode,
  schoolAuthMiddleware,
  rejectVicePrincipalFinance,
  roleCheck(ACCOUNTANT_SALARY_READ_ROLES),
  getAccountantSalaryConfigs
);

router.patch(
  '/payroll-salary-configs/:employeeId',
  requireFinanceSaasMode,
  schoolAuthMiddleware,
  rejectVicePrincipalFinance,
  roleCheck(ACCOUNTANT_SALARY_WRITE_ROLES),
  patchAccountantSalaryConfig
);

module.exports = router;
