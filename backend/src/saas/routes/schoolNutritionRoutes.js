'use strict';

const express = require('express');
const router = express.Router();
const schoolAuthMiddleware = require('../middlewares/schoolAuthMiddleware');
const roleCheck = require('../../middlewares/roleCheckMiddleware');
const { hasSchoolWideReadAccessAsync } = require('../../services/schoolDataAccessService');

/**
 * Cho phép Quản trị trường, Bếp trưởng, Ban Giám hiệu và Tổng phụ trách
 * tạo mới, nhân bản từ Kho chuẩn Bộ Y tế, chỉnh sửa và xóa món ăn riêng của trường.
 */
const allowDishManagers = async (req, res, next) => {
  try {
    const role = req.user?.role;
    if (['admin', 'chef', 'principal'].includes(role)) {
      return next();
    }
    if (role === 'teacher' && (await hasSchoolWideReadAccessAsync(req.user, req))) {
      return next();
    }
    return res.status(403).json({
      success: false,
      message: 'Chỉ Quản trị trường, Bếp trưởng, Ban Giám hiệu hoặc Tổng phụ trách mới có quyền quản lý món ăn của trường.'
    });
  } catch (err) {
    return next(err);
  }
};
const {
    // Menu
    getMenus,
    getMenuById,
    getClassroomDietaryAlerts,
    getKitchenClassrooms,
    createMenu,
    createBulkWeeklyMenus,
    autoGenerateSchoolWeeklyMenu,
    checkMenuCompatibilityDryRun,
    getSchoolAllergiesOverviewController,
    updateMenu,
    submitMenuForApproval,
    approveMenu,
    returnMenuForRevision,
    archiveMenu,
    cloneMenu,
    checkAllergiesDryRun,
    // Dishes & Ingredients
    getNutritionLegalStandardsController,
    getMenuTemplatesForSchool,
    getDishes,
    getDishById,
    createDish,
    updateDish,
    cloneSystemDishToSchool,
    deleteDish,
    getIngredients,
    createIngredient,
    updateIngredient,
    deleteIngredient,
    // Inventory
    getStorageRegulationsController,
    getInventoryList,
    importStock,
    exportStock,
    disposeInventoryLot,
    disposeExpiredInventoryLotsBulk,
    returnUnusedFood,
    reconcileInventoryLot,
    getInventoryReconciliations,
    getInventoryAlertsController,
    reportInventoryShortageController,
    normalizeKitchenRealDataController,
    getTransactions,
    // Suppliers
    getSuppliers,
    createSupplier,
    updateSupplier,
    deleteSupplier,
    // Equipment
    getEquipments,
    createEquipment,
    logEquipmentMaintenance,
    // Staff
    getKitchenStaffList,
    createKitchenStaff,
    updateKitchenStaff,
    // Safety & Samples
    getFoodSamples,
    createFoodSample,
    bulkCreateFoodSamples,
    disposeFoodSample,
    bulkDisposeReadyFoodSamples,
    getFoodInspections,
    createFoodInspection,
    // Finance & Requests
    getDailyFinancialReport,
    getDailyServingPlan,
    getKitchenRequests,
    createKitchenRequest,
    approveKitchenRequest
} = require('../../controllers/nutritionController');
const servingOperations = require('../../controllers/mealServingController');
const kitchenSafety = require('../../controllers/kitchenSafetyController');
const kitchenReconciliation = require('../../controllers/kitchenReconciliationController');
const mealCancellation = require('../../controllers/mealCancellationController');
const kitchenSupplyChain = require('../../controllers/kitchenSupplyChainController');

// All SaaS Nutrition endpoints require school authentication and tenant binding
router.use(schoolAuthMiddleware);

// ===== THỰC ĐƠN TUẦN CHUNG & DỊ ỨNG =====
router.get('/classrooms', roleCheck(['admin', 'principal', 'chef', 'teacher']), getKitchenClassrooms);
router.get('/allergies-overview', roleCheck(['admin', 'principal', 'chef', 'teacher']), getSchoolAllergiesOverviewController);
router.get('/menus', roleCheck(['admin', 'principal', 'chef', 'teacher', 'parent']), getMenus);
router.get('/classrooms/:id/dietary-alerts', roleCheck(['admin', 'principal', 'chef', 'teacher']), getClassroomDietaryAlerts);
router.get('/menus/:id', roleCheck(['admin', 'principal', 'chef', 'teacher', 'parent']), getMenuById);
router.post('/menus', roleCheck(['admin', 'chef']), createMenu);
router.post('/menus/bulk-create', roleCheck(['admin', 'chef']), createBulkWeeklyMenus);
router.post('/menus/auto-generate', roleCheck(['admin', 'chef']), autoGenerateSchoolWeeklyMenu);
router.post('/menus/check-compatibility', roleCheck(['admin', 'principal', 'chef', 'teacher']), checkMenuCompatibilityDryRun);
router.put('/menus/:id', roleCheck(['admin', 'chef']), updateMenu);
router.post('/menus/:id/submit', roleCheck(['admin', 'chef']), submitMenuForApproval);
router.post('/menus/:id/approve', roleCheck(['admin', 'principal', 'teacher']), approveMenu);
router.post('/menus/:id/return', roleCheck(['admin', 'principal', 'teacher']), returnMenuForRevision);
router.post('/menus/:id/archive', roleCheck(['admin', 'principal', 'teacher']), archiveMenu);
router.post('/menus/clone', roleCheck(['admin', 'chef']), cloneMenu);
router.post('/menus/check-allergies', roleCheck(['admin', 'chef', 'teacher']), checkAllergiesDryRun);
router.post('/normalize-real-data', roleCheck(['admin', 'principal', 'chef']), normalizeKitchenRealDataController);

// ===== MÓN ĂN, THỰC ĐƠN MẪU & NGUYÊN LIỆU =====
router.get('/legal-standards', roleCheck(['admin', 'principal', 'chef', 'teacher', 'accountant', 'parent']), getNutritionLegalStandardsController);
router.get('/menu-templates', roleCheck(['admin', 'principal', 'chef', 'teacher']), getMenuTemplatesForSchool);
router.get('/dishes', roleCheck(['admin', 'principal', 'chef', 'teacher']), getDishes);
router.get('/dishes/:id', roleCheck(['admin', 'principal', 'chef', 'teacher']), getDishById);
router.post('/dishes', allowDishManagers, createDish);
router.post('/dishes/:id/clone-to-school', allowDishManagers, cloneSystemDishToSchool);
router.put('/dishes/:id', allowDishManagers, updateDish);
router.delete('/dishes/:id', allowDishManagers, deleteDish);

router.get('/ingredients', roleCheck(['admin', 'principal', 'chef', 'accountant', 'teacher']), getIngredients);
router.post('/ingredients', roleCheck(['admin', 'chef']), createIngredient);
router.put('/ingredients/:id', roleCheck(['admin', 'chef']), updateIngredient);
router.delete('/ingredients/:id', roleCheck(['admin', 'chef']), deleteIngredient);

// ===== KHO THỰC PHẨM (ĐỒ TƯƠI / ĐỒ KHÔ), HẠN TIÊU HỦY & CẢNH BÁO 4 MỨC =====
router.get('/storage-regulations', roleCheck(['admin', 'principal', 'chef', 'accountant', 'teacher']), getStorageRegulationsController);
router.get('/inventory', roleCheck(['admin', 'principal', 'chef', 'accountant', 'teacher']), getInventoryList);
router.post('/inventory/import', roleCheck(['admin', 'chef', 'accountant']), importStock);
router.post('/inventory/export', roleCheck(['admin', 'chef']), exportStock);
router.post('/inventory/dispose-expired', roleCheck(['admin', 'chef']), disposeExpiredInventoryLotsBulk);
router.post('/inventory/:id/dispose', roleCheck(['admin', 'chef']), disposeInventoryLot);
router.post('/inventory/:id/return', roleCheck(['admin', 'chef']), returnUnusedFood);
router.post('/inventory/:id/reconcile', roleCheck(['admin', 'principal', 'chef']), reconcileInventoryLot);
router.get('/inventory/reconciliations', roleCheck(['admin', 'principal', 'chef', 'accountant']), getInventoryReconciliations);
router.get('/inventory/alerts', roleCheck(['admin', 'principal', 'chef', 'accountant', 'teacher']), getInventoryAlertsController);
router.post('/inventory/report-shortage', roleCheck(['admin', 'principal', 'chef', 'accountant', 'teacher']), reportInventoryShortageController);
router.get('/inventory/transactions', roleCheck(['admin', 'principal', 'chef', 'accountant', 'teacher']), getTransactions);

// ===== NHÀ CUNG CẤP & ĐI CHỢ THEO NGÀY / TRỮ ĐÔNG (UC-08 & UC-09) =====
router.get('/suppliers', roleCheck(['admin', 'principal', 'chef', 'accountant']), getSuppliers);
router.post('/suppliers', roleCheck(['admin', 'chef']), createSupplier);
router.put('/suppliers/:id', roleCheck(['admin', 'chef']), updateSupplier);
router.delete('/suppliers/:id', roleCheck(['admin', 'chef']), deleteSupplier);
router.get('/procurement/daily-plan', roleCheck(['admin', 'principal', 'chef', 'accountant']), kitchenSupplyChain.getDailyProcurementPlanController);
router.post('/procurement/receive-batch', roleCheck(['admin', 'chef', 'accountant']), kitchenSupplyChain.receiveDailyProcurementBatchController);

// ===== THIẾT BỊ BẾP CHUNG =====
router.get('/equipment', roleCheck(['admin', 'principal', 'chef']), getEquipments);
router.post('/equipment', roleCheck(['admin', 'chef']), createEquipment);
router.post('/equipment/:id/maintenance', roleCheck(['admin', 'chef']), logEquipmentMaintenance);

// ===== NHÂN VIÊN NHÀ BẾP =====
router.get('/staff', roleCheck(['admin', 'principal', 'chef']), getKitchenStaffList);
router.post('/staff', roleCheck(['admin', 'chef']), createKitchenStaff);
router.put('/staff/:id', roleCheck(['admin', 'chef']), updateKitchenStaff);

// ===== AN TOÀN THỰC PHẨM: LƯU MẪU 24H (MẪU SỐ 5 - QĐ 1246/QĐ-BYT) & KIỂM THỰC 3 BƯỚC =====
router.get('/food-samples', roleCheck(['admin', 'principal', 'chef', 'teacher']), getFoodSamples);
router.post('/food-samples', roleCheck(['admin', 'chef']), createFoodSample);
router.post('/food-samples/bulk-create', roleCheck(['admin', 'chef']), bulkCreateFoodSamples);
router.post('/food-samples/bulk-dispose', roleCheck(['admin', 'chef']), bulkDisposeReadyFoodSamples);
router.put('/food-samples/:id/dispose', roleCheck(['admin', 'chef']), disposeFoodSample);

router.get('/food-inspections', roleCheck(['admin', 'principal', 'chef', 'teacher']), getFoodInspections);
router.post('/food-inspections', roleCheck(['admin', 'chef']), createFoodInspection);
router.get('/safety/day', roleCheck(['admin', 'principal', 'chef', 'teacher']), kitchenSafety.getKitchenSafetyDay);
router.put('/safety/:mealType/steps/:step', roleCheck(['chef']), kitchenSafety.recordKitchenSafetyStep);

// ===== BÁO BẾP BUỔI SÁNG, CẮT SUẤT TRƯỚC 1 NGÀY, TÀI CHÍNH NHÀ ĂN & ĐỀ XUẤT MUA SẮM =====
router.get('/meal-cancellations', roleCheck(['admin', 'principal', 'chef', 'accountant', 'teacher', 'parent']), mealCancellation.getClassMealCancellations);
router.post('/meal-cancellations', roleCheck(['admin', 'principal', 'chef', 'teacher']), mealCancellation.createMealCancellation);
router.put('/meal-cancellations/:id/review', roleCheck(['admin', 'principal', 'chef']), mealCancellation.reviewMealCancellation);
router.delete('/meal-cancellations/:id', roleCheck(['admin', 'principal', 'chef', 'teacher']), mealCancellation.cancelMealCancellation);

router.get('/servings/daily', roleCheck(['admin', 'principal', 'chef', 'teacher']), getDailyServingPlan);
router.get('/servings/operations', roleCheck(['admin', 'principal', 'chef', 'teacher']), servingOperations.getMealServings);
router.post('/servings/operations/:classroomId/report-morning', roleCheck(['admin', 'principal', 'teacher']), mealCancellation.confirmMorningClassMealReport);
router.get('/servings/reconciliation', roleCheck(['admin', 'principal', 'chef']), kitchenReconciliation.getReconciliation);
router.post('/servings/reconciliation/close', roleCheck(['chef']), kitchenReconciliation.closeReconciliation);
router.put('/servings/operations/:classroomId/cooked', roleCheck(['chef']), servingOperations.recordCooked);
router.put('/servings/operations/:classroomId/delivered', roleCheck(['chef']), servingOperations.recordDelivered);
router.put('/servings/operations/:classroomId/received', roleCheck(['teacher']), servingOperations.confirmReceived);
router.get('/financials/daily', roleCheck(['admin', 'principal']), getDailyFinancialReport);
router.get('/requests', roleCheck(['admin', 'principal', 'accountant', 'chef']), getKitchenRequests);
router.post('/requests', roleCheck(['admin', 'chef']), createKitchenRequest);
router.put('/requests/:id/approve', roleCheck(['admin', 'principal', 'accountant']), approveKitchenRequest);

module.exports = router;
