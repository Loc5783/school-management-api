'use strict';

/**
 * @fileoverview Định tuyến HTTP cho Module Dinh dưỡng & Xếp lịch Thực đơn Ngẫu nhiên của Trường (`nutrition.routes.js`).
 */

const express = require('express');
const schoolAuthMiddleware = require('../../saas/middlewares/schoolAuthMiddleware');
const { hasSchoolWideReadAccessAsync } = require('../../services/schoolDataAccessService');
const { getRequestSaasMode, isNutritionAllowed } = require('../../saas/utils/saasMode');
const { KITCHEN_MANAGER_ROLES } = require('./nutrition.constants');
const {
  handleAutoGenerateSchoolMenu,
  handleCreateQuickSchoolDish
} = require('./nutrition.controller');

const router = express.Router();

const requireNutritionSaasMode = (req, res, next) =>
  isNutritionAllowed(getRequestSaasMode(req)) ? next() : next('router');

/**
 * Kiểm tra quyền quản lý thực đơn & món ăn của trường (Admin trường, Bếp trưởng, Ban Giám hiệu hoặc Tổng phụ trách).
 */
const allowKitchenMenuManagers = async (req, res, next) => {
  try {
    const role = req.user?.role;
    if (KITCHEN_MANAGER_ROLES.includes(role)) {
      return next();
    }
    if (role === 'teacher' && (await hasSchoolWideReadAccessAsync(req.user, req))) {
      return next();
    }
    return res.status(403).json({
      success: false,
      message: 'Chỉ Quản trị trường, Bếp trưởng, Ban Giám hiệu hoặc Tổng phụ trách mới có quyền thực hiện thao tác này.'
    });
  } catch (err) {
    return next(err);
  }
};

router.post(
  '/menus/auto-generate',
  requireNutritionSaasMode,
  schoolAuthMiddleware,
  allowKitchenMenuManagers,
  handleAutoGenerateSchoolMenu
);

router.post(
  '/dishes/quick-school',
  requireNutritionSaasMode,
  schoolAuthMiddleware,
  allowKitchenMenuManagers,
  handleCreateQuickSchoolDish
);

module.exports = router;
