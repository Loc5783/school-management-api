/**
 * @fileoverview Public Facade của Module Dinh dưỡng & Xếp lịch Thực đơn Ngẫu nhiên (`frontend/src/modules/nutrition/index.js`).
 */
export { default as QuickSchoolDishModal } from './components/QuickSchoolDishModal';
export { default as AutoScheduleDrawer } from './components/AutoScheduleDrawer';
export {
  createQuickSchoolDishApi,
  autoGenerateSchoolMenuApi
} from './api/schoolNutritionApi';
