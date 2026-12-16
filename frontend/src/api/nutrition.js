import api from './axiosConfig';

export const getWeeklyMenus = (params) => api.get('/nutrition/menus', { params });
export const getMenuById = (id) => api.get(`/nutrition/menus/${id}`);
export const getClassroomDietaryAlerts = (classroomId) => api.get(`/nutrition/classrooms/${classroomId}/dietary-alerts`);
export const getSchoolAllergiesOverview = () => api.get('/nutrition/allergies-overview');
export const createMenu = (data) => api.post('/nutrition/menus', data);
export const createBulkMenus = (data) => api.post('/nutrition/menus/bulk-create', data);
export const autoGenerateSchoolMenu = (data) => api.post('/nutrition/menus/auto-generate', data);
export const checkMenuCompatibility = (data) => api.post('/nutrition/menus/check-compatibility', data);
export const updateMenu = (id, data) => api.put(`/nutrition/menus/${id}`, data);
export const submitMenuForApproval = (id, data = {}) => api.post(`/nutrition/menus/${id}/submit`, data);
export const approveMenu = (id, data = {}) => api.post(`/nutrition/menus/${id}/approve`, data);
export const returnMenuForRevision = (id, data) => api.post(`/nutrition/menus/${id}/return`, data);
export const archiveMenu = (id, data = {}) => api.post(`/nutrition/menus/${id}/archive`, data);
export const cloneMenu = (data) => api.post('/nutrition/menus/clone', data);
export const checkMenuAllergies = (data) => api.post('/nutrition/menus/check-allergies', data);
export const normalizeKitchenRealData = () => api.post('/nutrition/normalize-real-data');

export const getMenuTemplates = (params) => api.get('/nutrition/menu-templates', { params });
export const getNutritionLegalStandards = () => api.get('/nutrition/legal-standards');
export const getDishes = (params) => api.get('/nutrition/dishes', { params });
export const createDish = (data) => api.post('/nutrition/dishes', data);
export const cloneDishToSchool = (id, data = {}) => api.post(`/nutrition/dishes/${id}/clone-to-school`, data);
export const updateDish = (id, data) => api.put(`/nutrition/dishes/${id}`, data);
export const deleteDish = (id) => api.delete(`/nutrition/dishes/${id}`);

export const getIngredients = (params) => api.get('/nutrition/ingredients', { params });
export const createIngredient = (data) => api.post('/nutrition/ingredients', data);
export const updateIngredient = (id, data) => api.put(`/nutrition/ingredients/${id}`, data);
export const deleteIngredient = (id) => api.delete(`/nutrition/ingredients/${id}`);

export const getStorageRegulations = () => api.get('/nutrition/storage-regulations');
export const getInventory = () => api.get('/nutrition/inventory');
export const importInventoryStock = (data) => api.post('/nutrition/inventory/import', data);
export const exportInventoryStock = (data) => api.post('/nutrition/inventory/export', data);
export const disposeInventoryLot = (id, data) => api.post(`/nutrition/inventory/${id}/dispose`, data);
export const disposeExpiredInventoryBulk = (data = {}) => api.post('/nutrition/inventory/dispose-expired', data);
export const returnUnusedFood = (id, data) => api.post(`/nutrition/inventory/${id}/return`, data);
export const reconcileInventoryLot = (id, data) => api.post(`/nutrition/inventory/${id}/reconcile`, data);
export const getInventoryReconciliations = () => api.get('/nutrition/inventory/reconciliations');
export const getInventoryAlerts = () => api.get('/nutrition/inventory/alerts');
export const reportInventoryShortage = (data = {}) => api.post('/nutrition/inventory/report-shortage', data);
export const getInventoryTransactions = (params) => api.get('/nutrition/inventory/transactions', { params });

export const getSuppliers = () => api.get('/nutrition/suppliers');
export const createSupplier = (data) => api.post('/nutrition/suppliers', data);
export const updateSupplier = (id, data) => api.put(`/nutrition/suppliers/${id}`, data);
export const deleteSupplier = (id) => api.delete(`/nutrition/suppliers/${id}`);

export const getDailyProcurementPlan = (date, params = {}) =>
  api.get('/nutrition/procurement/daily-plan', { params: { date, ...params } });
export const receiveDailyProcurementBatch = (data) =>
  api.post('/nutrition/procurement/receive-batch', data);

export const getEquipments = () => api.get('/nutrition/equipment');
export const createEquipment = (data) => api.post('/nutrition/equipment', data);
export const updateEquipment = (id, data) => api.put(`/nutrition/equipment/${id}`, data);
export const deleteEquipment = (id) => api.delete(`/nutrition/equipment/${id}`);
export const logEquipmentMaintenance = (id, data) => api.post(`/nutrition/equipment/${id}/maintenance`, data);

export const getKitchenStaff = () => api.get('/nutrition/staff');
export const createKitchenStaff = (data) => api.post('/nutrition/staff', data);
export const syncKitchenStaffFromHr = () => api.post('/nutrition/staff/sync-from-hr');
export const updateKitchenStaff = (id, data) => api.put(`/nutrition/staff/${id}`, data);
export const deleteKitchenStaff = (id) => api.delete(`/nutrition/staff/${id}`);

export const getFoodSamples = (params) => api.get('/nutrition/food-samples', { params });
export const createFoodSample = (data) => api.post('/nutrition/food-samples', data);
export const bulkCreateFoodSamples = (data) => api.post('/nutrition/food-samples/bulk-create', data);
export const disposeFoodSample = (id, data) => api.put(`/nutrition/food-samples/${id}/dispose`, data);
export const bulkDisposeFoodSamples = (data = {}) => api.post('/nutrition/food-samples/bulk-dispose', data);

export const getFoodInspections = () => api.get('/nutrition/food-inspections');
export const createFoodInspection = (data) => api.post('/nutrition/food-inspections', data);
export const getKitchenSafetyDay = (date, params = {}) =>
  api.get('/nutrition/safety/day', { params: { date, ...params } });
export const recordKitchenSafetyStep = (mealType, step, data) => api.put(`/nutrition/safety/${mealType}/steps/${step}`, data);

export const getDailyMealFinancials = (date, params = {}) =>
  api.get('/nutrition/financials/daily', { params: { date, ...params } });
export const getDailyServingPlan = (date, params = {}) =>
  api.get('/nutrition/servings/daily', { params: { date, ...params } });
export const getMealServingOperations = (date, params = {}) =>
  api.get('/nutrition/servings/operations', { params: { date, ...params } });
export const getKitchenReconciliation = (date, params = {}) =>
  api.get('/nutrition/servings/reconciliation', { params: { date, ...params } });
export const closeKitchenReconciliation = (data) => api.post('/nutrition/servings/reconciliation/close', data);
export const recordCookedServings = (classroomId, data) => api.put(`/nutrition/servings/operations/${classroomId}/cooked`, data);
export const recordDeliveredServings = (classroomId, data) => api.put(`/nutrition/servings/operations/${classroomId}/delivered`, data);
export const confirmReceivedServings = (classroomId, data) => api.put(`/nutrition/servings/operations/${classroomId}/received`, data);
export const confirmMorningClassMealReport = (classroomId, data = {}) =>
  api.post(`/nutrition/servings/operations/${classroomId}/report-morning`, data);

export const getMealCancellations = (params) => api.get('/nutrition/meal-cancellations', { params });
export const createMealCancellation = (data) => api.post('/nutrition/meal-cancellations', data);
export const reviewMealCancellation = (id, data) => api.put(`/nutrition/meal-cancellations/${id}/review`, data);
export const cancelMealCancellation = (id) => api.delete(`/nutrition/meal-cancellations/${id}`);

export const getKitchenRequests = (params) => api.get('/nutrition/requests', { params });
export const createKitchenRequest = (data) => api.post('/nutrition/requests', data);
export const approveKitchenRequest = (id, data) => api.put(`/nutrition/requests/${id}/approve`, data);
export const getKitchenClassrooms = (params) => api.get('/nutrition/classrooms', { params });
