'use strict';

/**
 * @fileoverview Public Facade của Module Dinh dưỡng & Xếp lịch Thực đơn Ngẫu nhiên (`backend/src/modules/nutrition/index.js`).
 *
 * Cổng giao tiếp duy nhất cho phép `assembleSaasApp` hoặc các controller kế thừa truy cập dịch vụ
 * xếp lịch thực đơn tuần ngẫu nhiên kết hợp Món riêng của trường & tạo nhanh món ăn trường.
 */

const { registerBackendModule } = require('../moduleRegistry');
const { isNutritionAllowed } = require('../../saas/utils/saasMode');
const router = require('./nutrition.routes');
const {
  handleAutoGenerateSchoolMenu,
  handleCreateQuickSchoolDish
} = require('./nutrition.controller');
const { generateSchoolRandomWeeklyMenu } = require('./services/schoolRandomMenu.service');
const {
  estimateBalancedMacrosForCategory,
  createQuickSchoolDish
} = require('./services/schoolDishQuickCreate.service');

const nutritionModule = registerBackendModule({
  moduleKey: 'nutrition',
  licenseModuleKey: 'nutrition',
  mountPaths: ['/api/v1/nutrition', '/api/nutrition'],
  isAllowedInMode: isNutritionAllowed,
  router,
  publicServices: {
    generateSchoolRandomWeeklyMenu,
    createQuickSchoolDish,
    estimateBalancedMacrosForCategory,
    handleAutoGenerateSchoolMenu,
    handleCreateQuickSchoolDish
  }
});

module.exports = nutritionModule;
