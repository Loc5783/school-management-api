'use strict';

const express = require('express');
const router = express.Router();
const schoolAuthMiddleware = require('../middlewares/schoolAuthMiddleware');
const roleCheck = require('../../middlewares/roleCheckMiddleware');
const { rejectKitchenHelperManagement } = require('../../middlewares/subRoleAccessMiddleware');
const { hasSchoolWideReadAccessAsync } = require('../../services/schoolDataAccessService');

/**
 * Cho phép Quản trị trường, Bếp trưởng, Ban Giám hiệu và Tổng phụ trách
 * toàn quyền xem & thao tác CRUD trên Thực đơn, Món ăn, Nguyên liệu, Kho, NCC VSATTP và Lưu mẫu 24h.
 */
const allowKitchenManagers = async (req, res, next) => {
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
      message: 'Chỉ Quản trị trường, Bếp trưởng, Ban Giám hiệu hoặc Tổng phụ trách mới có quyền thực hiện thao tác quản lý Bếp ăn này.'
    });
  } catch (err) {
    return next(err);
  }
};

const allowKitchenManagersOrAccountant = async (req, res, next) => {
  if (req.user?.role === 'accountant') return next();
  return allowKitchenManagers(req, res, next);
};

const allowKitchenManagersOrHr = async (req, res, next) => {
  if (req.user?.role === 'hr') return next();
  return allowKitchenManagers(req, res, next);
};

/**
 * Cho phép Ban Giám hiệu, Quản trị trường, Kế toán hoặc Tổng phụ trách duyệt Đề xuất Mua sắm / Sửa chữa Bếp.
 */
const allowKitchenRequestApprovers = async (req, res, next) => {
  try {
    const role = req.user?.role;
    if (['admin', 'principal', 'accountant'].includes(role)) return next();
    if (role === 'teacher' && (await hasSchoolWideReadAccessAsync(req.user, req))) return next();
    return res.status(403).json({
      success: false,
      message: 'Chỉ Ban Giám hiệu, Quản trị trường, Kế toán hoặc Tổng phụ trách mới có quyền phê duyệt đề xuất nhà bếp.'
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
    updateEquipment,
    deleteEquipment,
    logEquipmentMaintenance,
    // Staff
    getKitchenStaffList,
    createKitchenStaff,
    updateKitchenStaff,
    deleteKitchenStaff,
    syncKitchenStaffFromHr,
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
router.post('/menus', allowKitchenManagers, createMenu);
router.post('/menus/bulk-create', allowKitchenManagers, createBulkWeeklyMenus);
router.post('/menus/auto-generate', allowKitchenManagers, autoGenerateSchoolWeeklyMenu);
router.post('/menus/check-compatibility', roleCheck(['admin', 'principal', 'chef', 'teacher']), checkMenuCompatibilityDryRun);
router.put('/menus/:id', allowKitchenManagers, updateMenu);
router.post('/menus/:id/submit', allowKitchenManagers, submitMenuForApproval);
router.post('/menus/:id/approve', roleCheck(['admin', 'principal', 'teacher']), approveMenu);
router.post('/menus/:id/return', roleCheck(['admin', 'principal', 'teacher']), returnMenuForRevision);
router.post('/menus/:id/archive', roleCheck(['admin', 'principal', 'teacher']), archiveMenu);
router.post('/menus/clone', allowKitchenManagers, cloneMenu);
router.post('/menus/check-allergies', roleCheck(['admin', 'chef', 'teacher']), checkAllergiesDryRun);
router.post('/normalize-real-data', allowKitchenManagers, normalizeKitchenRealDataController);

// ===== MÓN ĂN, THỰC ĐƠN MẪU & NGUYÊN LIỆU =====
router.get('/legal-standards', roleCheck(['admin', 'principal', 'chef', 'teacher', 'accountant', 'parent']), getNutritionLegalStandardsController);
router.get('/menu-templates', roleCheck(['admin', 'principal', 'chef', 'teacher']), getMenuTemplatesForSchool);
router.get('/dishes', roleCheck(['admin', 'principal', 'chef', 'teacher']), getDishes);
router.get('/dishes/:id', roleCheck(['admin', 'principal', 'chef', 'teacher']), getDishById);
router.post('/dishes', allowKitchenManagers, createDish);
router.post('/dishes/:id/clone-to-school', allowKitchenManagers, cloneSystemDishToSchool);
router.put('/dishes/:id', allowKitchenManagers, updateDish);
router.delete('/dishes/:id', allowKitchenManagers, rejectKitchenHelperManagement, deleteDish);

router.get('/ingredients', roleCheck(['admin', 'principal', 'chef', 'accountant', 'teacher']), getIngredients);
router.post('/ingredients', allowKitchenManagers, createIngredient);
router.put('/ingredients/:id', allowKitchenManagers, updateIngredient);
router.delete('/ingredients/:id', allowKitchenManagers, rejectKitchenHelperManagement, deleteIngredient);

// ===== KHO THỰC PHẨM (ĐỒ TƯƠI / ĐỒ KHÔ), HẠN TIÊU HỦY & CẢNH BÁO 4 MỨC =====
router.get('/storage-regulations', roleCheck(['admin', 'principal', 'chef', 'accountant', 'teacher']), getStorageRegulationsController);
router.get('/inventory', roleCheck(['admin', 'principal', 'chef', 'accountant', 'teacher']), getInventoryList);
router.post('/inventory/import', allowKitchenManagersOrAccountant, importStock);
router.post('/inventory/export', allowKitchenManagers, exportStock);
router.post('/inventory/dispose-expired', allowKitchenManagers, disposeExpiredInventoryLotsBulk);
router.post('/inventory/:id/dispose', allowKitchenManagers, disposeInventoryLot);
router.post('/inventory/:id/return', allowKitchenManagers, returnUnusedFood);
router.post('/inventory/:id/reconcile', allowKitchenManagers, reconcileInventoryLot);
router.get('/inventory/reconciliations', allowKitchenManagersOrAccountant, getInventoryReconciliations);
router.get('/inventory/alerts', roleCheck(['admin', 'principal', 'chef', 'accountant', 'teacher']), getInventoryAlertsController);
router.post('/inventory/report-shortage', roleCheck(['admin', 'principal', 'chef', 'accountant', 'teacher']), reportInventoryShortageController);
router.get('/inventory/transactions', roleCheck(['admin', 'principal', 'chef', 'accountant', 'teacher']), getTransactions);

// ===== NHÀ CUNG CẤP & ĐI CHỢ THEO NGÀY / TRỮ ĐÔNG (UC-08 & UC-09) =====
router.get('/suppliers', allowKitchenManagersOrAccountant, getSuppliers);
router.post('/suppliers', allowKitchenManagers, createSupplier);
router.put('/suppliers/:id', allowKitchenManagers, updateSupplier);
router.delete('/suppliers/:id', allowKitchenManagers, rejectKitchenHelperManagement, deleteSupplier);
router.get('/procurement/daily-plan', allowKitchenManagersOrAccountant, kitchenSupplyChain.getDailyProcurementPlanController);
router.post('/procurement/receive-batch', allowKitchenManagersOrAccountant, kitchenSupplyChain.receiveDailyProcurementBatchController);

// ===== THIẾT BỊ BẾP CHUNG =====
router.get('/equipment', allowKitchenManagersOrAccountant, getEquipments);
router.post('/equipment', allowKitchenManagers, createEquipment);
router.put('/equipment/:id', allowKitchenManagers, updateEquipment);
router.delete('/equipment/:id', allowKitchenManagers, rejectKitchenHelperManagement, deleteEquipment);
router.post('/equipment/:id/maintenance', allowKitchenManagers, logEquipmentMaintenance);

// ===== NHÂN VIÊN NHÀ BẾP =====
router.get('/staff', allowKitchenManagersOrHr, getKitchenStaffList);
router.post('/staff', allowKitchenManagers, rejectKitchenHelperManagement, createKitchenStaff);
router.post('/staff/sync-from-hr', allowKitchenManagersOrHr, rejectKitchenHelperManagement, syncKitchenStaffFromHr);
router.put('/staff/:id', allowKitchenManagers, rejectKitchenHelperManagement, updateKitchenStaff);
router.delete('/staff/:id', allowKitchenManagers, rejectKitchenHelperManagement, deleteKitchenStaff);

// ===== AN TOÀN THỰC PHẨM: LƯU MẪU 24H (MẪU SỐ 5 - QĐ 1246/QĐ-BYT) & KIỂM THỰC 3 BƯỚC =====
router.get('/food-samples', roleCheck(['admin', 'principal', 'chef', 'teacher']), getFoodSamples);
router.post('/food-samples', allowKitchenManagers, createFoodSample);
router.post('/food-samples/bulk-create', allowKitchenManagers, bulkCreateFoodSamples);
router.post('/food-samples/bulk-dispose', allowKitchenManagers, bulkDisposeReadyFoodSamples);
router.put('/food-samples/:id/dispose', allowKitchenManagers, disposeFoodSample);

router.get('/food-inspections', roleCheck(['admin', 'principal', 'chef', 'teacher']), getFoodInspections);
router.post('/food-inspections', allowKitchenManagers, createFoodInspection);
router.get('/safety/day', roleCheck(['admin', 'principal', 'chef', 'teacher']), kitchenSafety.getKitchenSafetyDay);
router.put('/safety/:mealType/steps/:step', allowKitchenManagers, kitchenSafety.recordKitchenSafetyStep);

// ===== BÁO BẾP BUỔI SÁNG, CẮT SUẤT TRƯỚC 1 NGÀY, TÀI CHÍNH NHÀ ĂN & ĐỀ XUẤT MUA SẮM =====
router.get('/meal-cancellations', roleCheck(['admin', 'principal', 'chef', 'accountant', 'teacher', 'parent']), mealCancellation.getClassMealCancellations);
router.post('/meal-cancellations', roleCheck(['admin', 'principal', 'chef', 'teacher']), mealCancellation.createMealCancellation);
router.put('/meal-cancellations/:id/review', allowKitchenManagers, mealCancellation.reviewMealCancellation);
router.delete('/meal-cancellations/:id', roleCheck(['admin', 'principal', 'chef', 'teacher']), mealCancellation.cancelMealCancellation);

router.get('/servings/daily', roleCheck(['admin', 'principal', 'chef', 'teacher']), getDailyServingPlan);
router.get('/servings/operations', roleCheck(['admin', 'principal', 'chef', 'teacher']), servingOperations.getMealServings);
router.post('/servings/operations/:classroomId/report-morning', roleCheck(['admin', 'principal', 'teacher']), mealCancellation.confirmMorningClassMealReport);
router.get('/servings/reconciliation', allowKitchenManagers, kitchenReconciliation.getReconciliation);
router.post('/servings/reconciliation/close', allowKitchenManagers, rejectKitchenHelperManagement, kitchenReconciliation.closeReconciliation);
router.put('/servings/operations/:classroomId/cooked', allowKitchenManagers, servingOperations.recordCooked);
router.put('/servings/operations/:classroomId/delivered', allowKitchenManagers, servingOperations.recordDelivered);
router.put('/servings/operations/:classroomId/received', roleCheck(['teacher']), servingOperations.confirmReceived);
router.get('/financials/daily', roleCheck(['admin', 'principal']), getDailyFinancialReport);
router.get('/requests', allowKitchenManagersOrAccountant, getKitchenRequests);
router.post('/requests', allowKitchenManagers, rejectKitchenHelperManagement, createKitchenRequest);
router.put('/requests/:id/approve', allowKitchenRequestApprovers, approveKitchenRequest);

module.exports = router;
