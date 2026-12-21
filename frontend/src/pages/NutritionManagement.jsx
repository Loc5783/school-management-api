/**
 * Phân hệ Bếp ăn Bán trú, Duyệt Thực đơn Tuần, Kho Thực phẩm & Sổ Lưu mẫu 24h (QĐ 1246/QĐ-BYT).
 *
 * Quy trình phối hợp chuẩn thực tế trường mầm non:
 * 1. Trưởng bếp / Phó bếp (`chef`): Lập trước thực đơn 1 tuần (cho 1 lớp hoặc đồng loạt toàn trường) -> Gửi trình duyệt.
 * 2. Hiệu trưởng / Phó Hiệu trưởng (`principal`) HOẶC Tổng phụ trách (`teacher` giữ vị trí quản lý chuyên môn / tổng phụ trách):
 *    Phê duyệt & Công bố (từng lớp hoặc đồng loạt) -> Hệ thống tự động gửi thông báo xuống Bếp, Giáo viên lớp & Phụ huynh.
 * 3. Lưu mẫu Thực phẩm 24h: Tuân thủ Quyết định 1246/QĐ-BYT của Bộ Y tế Việt Nam (đặc >= 100g, lỏng >= 150ml, tủ 2-8°C, đủ >= 24h).
 */
import { confirmAction } from '../utils/confirmDialog';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import CampusFilterBar from '../components/CampusFilterBar';
import { HoaNangEmptyState } from '../components/KindexaBrandAssets';
import Icon from '../components/Icon';
import SkeletonState from '../components/ui/SkeletonState';
import DishAllergyBadges from '../components/nutrition/DishAllergyBadges';
import MenuApprovalReminderBanner from '../components/nutrition/MenuApprovalReminderBanner';
import {
  MIN_SELF_APPROVAL_REASON_LENGTH,
  canRoleSelfApproveMenuWithReason,
  isMenuCreatedByUserId
} from '../components/nutrition/menuSelfApprovalPolicy';
import { extractDishAllergenCodes } from '../utils/allergenFormatter';
import { NUTRITION_LEGAL_DOCUMENTS_CLIENT } from '../utils/nutritionAnalytics';
import MealServingOperationsPanel from '../components/MealServingOperationsPanel';
import ClassKitchenReportBar from '../components/ClassKitchenReportBar';
import FoodSampleRegistryPanel from '../components/FoodSampleRegistryPanel';
import SupplierPartnerPanel from '../components/SupplierPartnerPanel';
import DailyIngredientProcurementPanel from '../components/DailyIngredientProcurementPanel';
import WeeklyMenuBuilderModal from '../components/WeeklyMenuBuilderModal';
import NutritionBalanceWidget from '../components/NutritionBalanceWidget';
import DishScientificDetailModal from '../components/DishScientificDetailModal';
import NutritionLegalReferenceModal from '../components/NutritionLegalReferenceModal';
import {
  REGION_LABELS_VI,
  REGION_OPTIONS_VI,
  computeDishNutritionClient,
  countDaysWithNutritionDeviations,
  isWeeklyDayCompleteForMode,
  summarizeDayNutrition,
  summarizeWeekNutrition
} from '../utils/nutritionAnalytics';
import { getEffectivePosition, isGeneralSupervisorTeacher, isVicePrincipal } from '../utils/roleWorkspaceConfig';
import { getStoredUser } from '../utils/storage';
import {
  DISPOSAL_METHOD_OPTIONS_VI,
  DISPOSAL_REASON_OPTIONS_VI,
  STOCK_TIER_META,
  STORAGE_GROUP_OPTIONS_VI,
  STORAGE_TYPE_BADGE_META,
  cleanFoodLabel,
  computeSuggestedExpiryYmd,
  formatShelfCountdownVi,
  formatUnitVi,
  inferClientIngredientStoragePolicy,
  openPrintDisposalMinutesWindow,
  useModalIsolation
} from '../utils/nutritionHelpers';
import {
  approveKitchenRequest,
  approveMenu,
  archiveMenu,
  cloneDishToSchool,
  cloneMenu,
  createBulkMenus,
  createDish,
  createIngredient,
  createKitchenRequest,
  deleteDish,
  deleteIngredient,
  disposeExpiredInventoryBulk,
  disposeInventoryLot,
  exportInventoryStock,
  getClassroomDietaryAlerts,
  getDailyMealFinancials,
  getDailyServingPlan,
  getDishes,
  getEquipments,
  getIngredients,
  getInventory,
  getInventoryAlerts,
  getInventoryReconciliations,
  getInventoryTransactions,
  getKitchenClassrooms,
  getKitchenRequests,
  getMealCancellations,
  getMenuTemplates,
  getSchoolAllergiesOverview,
  getSuppliers,
  getWeeklyMenus,
  importInventoryStock,
  reconcileInventoryLot,
  reportInventoryShortage,
  returnMenuForRevision,
  returnUnusedFood,
  reviewMealCancellation,
  submitMenuForApproval,
  updateDish,
  updateIngredient,
  updateMenu
} from '../api/nutrition';
import './NutritionManagement.css';

const MENU_DAYS = [
  { key: 'monday', label: 'Thứ Hai' },
  { key: 'tuesday', label: 'Thứ Ba' },
  { key: 'wednesday', label: 'Thứ Tư' },
  { key: 'thursday', label: 'Thứ Năm' },
  { key: 'friday', label: 'Thứ Sáu' }
];

const ALLERGEN_OPTIONS = [
  { value: 'gluten', label: 'Gluten / lúa mì' },
  { value: 'crustacean', label: 'Tôm, cua (giáp xác)' },
  { value: 'fish', label: 'Cá' },
  { value: 'egg', label: 'Trứng' },
  { value: 'milk', label: 'Sữa bò' },
  { value: 'peanut', label: 'Đậu phộng (lạc)' },
  { value: 'soy', label: 'Đậu nành' },
  { value: 'sesame', label: 'Mè / vừng' },
  { value: 'tree_nut', label: 'Hạt cây' },
  { value: 'mollusc', label: 'Nghêu, sò, ốc' }
];
const ALLERGEN_LABELS = Object.fromEntries(ALLERGEN_OPTIONS.map(({ value, label }) => [value, label]));

const DISH_CATEGORY_LABELS = {
  main_course: 'Món mặn chính',
  stir_fry: 'Rau / xào',
  soup: 'Canh / súp',
  snack: 'Bữa phụ',
  dessert: 'Tráng miệng',
  beverage: 'Đồ uống',
  side_dish: 'Món kèm'
};

const INGREDIENT_CATEGORY_LABELS = {
  meat: 'Thịt gia súc / gia cầm',
  seafood: 'Thủy hải sản',
  vegetable: 'Rau củ tươi',
  fruit: 'Trái cây',
  dry_grain: 'Gạo / đồ khô',
  dairy: 'Sữa & chế phẩm',
  spice: 'Gia vị',
  other: 'Khác'
};

const HIGH_RISK_VSATTP_CATEGORIES = new Set([
  'meat',
  'seafood',
  'egg',
  'milk',
  'dairy',
  'fresh',
  'vegetable'
]);

const HIGH_RISK_VSATTP_NAME_RE = /trứng|sữa|thịt|cá|tôm|cua|mực|ngao|nghêu|hải sản|rau|đậu phụ/i;

/**
 * Kiểm tra nguyên liệu thuộc nhóm thực phẩm tươi sống / rủi ro cao bắt buộc chọn Đối tác NCC còn hạn VSATTP (DB-06 & DB-12).
 */
const isHighRiskVsattpIngredient = (ingredient, policy = null) => {
  if (!ingredient) return true;
  const stType = String(policy?.storageType || ingredient.storageType || '').toLowerCase();
  if (stType === 'fresh') return true;
  const cat = String(ingredient.category || '').toLowerCase();
  if (HIGH_RISK_VSATTP_CATEGORIES.has(cat)) return true;
  return HIGH_RISK_VSATTP_NAME_RE.test(String(ingredient.name || ''));
};

const MENU_STATUS_META = {
  draft: { label: 'Bản nháp (Chưa gửi duyệt)', cls: 'is-draft', short: 'Nháp' },
  revision_needed: { label: 'Cần chỉnh sửa (BGH trả về)', cls: 'is-unpaid', short: 'Cần sửa' },
  pending_approval: { label: 'Chờ phê duyệt', cls: 'is-partial', short: 'Chờ duyệt' },
  published: { label: 'Đã phê duyệt & Công bố', cls: 'is-paid', short: 'Đã duyệt' },
  archived: { label: 'Đã lưu trữ', cls: 'is-approved', short: 'Lưu trữ' }
};

const MENU_AUDIT_ACTION_LABELS = {
  created: 'Khởi tạo thực đơn',
  updated: 'Cập nhật món ăn trong thực đơn',
  submitted: 'Trình Ban Giám hiệu phê duyệt',
  returned: 'Ban Giám hiệu trả lại yêu cầu chỉnh sửa',
  approved: 'Phê duyệt & công bố thực đơn',
  archived: 'Đưa thực đơn vào lưu trữ'
};

const MEAL_TYPE_LABELS = {
  breakfast: 'Bữa sáng',
  morningSnack: 'Phụ sáng',
  lunch: 'Bữa trưa',
  afternoonSnack: 'Xế chiều',
  dinner: 'Bữa tối',
  general: 'Dùng chung'
};

const PAGE_SIZE = 10;

const createEmptyDishForm = () => ({
  name: '',
  category: 'main_course',
  nutritionSourceMode: 'auto_from_ingredients',
  calories: 0,
  protein: 0,
  fat: 0,
  carbs: 0,
  servingSizeGram: 150,
  nutritionQualityNote: '',
  recipe: '',
  allergens: [],
  ingredients: []
});

const round1 = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 10) / 10;
const round3 = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 1000) / 1000;

const RECIPE_PORTION_UNIT_OPTIONS = [
  { value: 'g', label: 'g (gram)', short: 'g' },
  { value: 'ml', label: 'ml (mililit)', short: 'ml' },
  { value: 'kg', label: 'kg (1kg = 1000g)', short: 'kg' },
  { value: 'l', label: 'lít (1L = 1000ml)', short: 'lít' },
  { value: 'piece', label: 'quả / cái (~55g)', short: 'quả/cái' },
  { value: 'box', label: 'hộp (~110g)', short: 'hộp' },
  { value: 'pack', label: 'gói (~100g)', short: 'gói' }
];

const normalizeFoodKeyVi = (text = '') =>
  String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();

const inferPortionUnitForIngredient = (ing) => {
  const rawUnit = String(ing?.unit || '').trim().toLowerCase();
  if (rawUnit === 'ml' || rawUnit === 'l' || rawUnit === 'lit' || rawUnit === 'lít') return 'ml';
  if (/sữa tươi|sữa nước|dầu ăn|nước mắm|nước cốt/i.test(String(ing?.name || ''))) return 'ml';
  return 'g';
};

const inferDefaultPortionQuantity = (ing, portionUnit = 'g') => {
  const isSpice =
    ing?.category === 'spice' ||
    /muối|nước mắm|dầu ăn|hạt nêm|đường|hành khô|tỏi|gia vị/i.test(String(ing?.name || ''));
  if (isSpice) return portionUnit === 'kg' || portionUnit === 'l' ? 0.005 : 5;
  if (portionUnit === 'ml') return 100;
  if (portionUnit === 'kg' || portionUnit === 'l') return 0.03;
  if (['piece', 'box', 'pack'].includes(portionUnit)) return 1;
  return 30;
};

/**
 * Quy đổi chính xác mọi đơn vị định lượng khẩu phần (g, ml, kg, l, quả/hộp/gói) về gram / ml chuẩn
 * để nhân tỷ lệ (gram / 100) × chỉ số trên 100g, tuyệt đối không bao giờ nhầm kg với g hoặc l với ml.
 */
const resolveRecipeGramEquivalent = (quantity, unit = 'g', ing = null) => {
  const rawQty = Number(quantity);
  const u = String(unit || 'g').trim().toLowerCase();
  if (!Number.isFinite(rawQty) || rawQty <= 0) {
    const isLiquid = u === 'ml' || u === 'l' || u === 'lit' || u === 'lít';
    return { grams: 0, rawQty: 0, baseSymbol: isLiquid ? 'ml' : 'g', unitShort: u || 'g', needsConversionTag: false };
  }
  if (u === 'g' || u === 'gram' || u === 'gam') {
    return { grams: rawQty, rawQty, baseSymbol: 'g', unitShort: 'g', needsConversionTag: false };
  }
  if (u === 'ml' || u === 'mililit') {
    return { grams: rawQty, rawQty, baseSymbol: 'ml', unitShort: 'ml', needsConversionTag: false };
  }
  if (u === 'kg' || u === 'kilogram') {
    return { grams: rawQty * 1000, rawQty, baseSymbol: 'g', unitShort: 'kg', needsConversionTag: true };
  }
  if (u === 'l' || u === 'lit' || u === 'lít') {
    return { grams: rawQty * 1000, rawQty, baseSymbol: 'ml', unitShort: 'lít', needsConversionTag: true };
  }
  if (u === 'piece' || u === 'quả' || u === 'cái') {
    const perUnit = Number(ing?.gramPerUnit || ing?.unitWeightGram) || 55;
    return { grams: rawQty * perUnit, rawQty, baseSymbol: 'g', unitShort: 'quả/cái', needsConversionTag: true };
  }
  if (u === 'box' || u === 'hộp') {
    const perUnit = Number(ing?.gramPerUnit || ing?.unitWeightGram) || 110;
    return { grams: rawQty * perUnit, rawQty, baseSymbol: 'g', unitShort: 'hộp', needsConversionTag: true };
  }
  if (u === 'pack' || u === 'gói') {
    const perUnit = Number(ing?.gramPerUnit || ing?.unitWeightGram) || 100;
    return { grams: rawQty * perUnit, rawQty, baseSymbol: 'g', unitShort: 'gói', needsConversionTag: true };
  }
  return { grams: rawQty, rawQty, baseSymbol: 'g', unitShort: u || 'g', needsConversionTag: false };
};

const convertRecipeUnitQuantity = (prevQty, fromUnit, toUnit, ing = null) => {
  const { grams } = resolveRecipeGramEquivalent(prevQty, fromUnit, ing);
  if (grams <= 0) return inferDefaultPortionQuantity(ing, toUnit);
  const target = String(toUnit || 'g').trim().toLowerCase();
  if (target === 'kg' || target === 'l') return round3(grams / 1000);
  if (target === 'piece') return round3(grams / (Number(ing?.gramPerUnit || ing?.unitWeightGram) || 55));
  if (target === 'box') return round3(grams / (Number(ing?.gramPerUnit || ing?.unitWeightGram) || 110));
  if (target === 'pack') return round3(grams / (Number(ing?.gramPerUnit || ing?.unitWeightGram) || 100));
  return round1(grams);
};

const normalizeDishIngredientsForEditor = (rawItems = [], catalogIngredients = []) =>
  (rawItems || []).map((item) => {
    const ingId = String(item.ingredientId?._id || item.ingredientId || '');
    const matchedIng = catalogIngredients.find((c) => String(c._id) === ingId) || null;
    const rawUnit = String(item.unit || 'g').trim().toLowerCase();
    const rawQty = Number(item.quantity);
    if ((rawUnit === 'kg' || rawUnit === 'kilogram') && Number.isFinite(rawQty) && rawQty > 0 && rawQty < 5) {
      return {
        ingredientId: ingId,
        ingredientName: item.ingredientName || matchedIng?.name || '',
        quantity: round1(rawQty * 1000),
        unit: 'g'
      };
    }
    if ((rawUnit === 'l' || rawUnit === 'lit' || rawUnit === 'lít') && Number.isFinite(rawQty) && rawQty > 0 && rawQty < 5) {
      return {
        ingredientId: ingId,
        ingredientName: item.ingredientName || matchedIng?.name || '',
        quantity: round1(rawQty * 1000),
        unit: 'ml'
      };
    }
    return {
      ingredientId: ingId,
      ingredientName: item.ingredientName || matchedIng?.name || '',
      quantity: item.quantity ?? '',
      unit: RECIPE_PORTION_UNIT_OPTIONS.some((o) => o.value === rawUnit) ? rawUnit : 'g'
    };
  });

const pickFiniteNumber = (...candidates) => {
  for (const val of candidates) {
    if (val !== null && val !== undefined && val !== '' && Number.isFinite(Number(val))) {
      return Number(val);
    }
  }
  return null;
};

/**
 * Trích xuất hồ sơ chỉ số dinh dưỡng trên 100g (Kcal, P, L, G & 8 vi chất) của 1 nguyên liệu.
 * Ưu tiên số liệu khai báo trực tiếp trên bản ghi nguyên liệu chuẩn Bộ Y tế; nếu nguyên liệu kho tự tạo
 * chưa điền số liệu /100g thì đối chiếu sang danh mục chuẩn 100g cùng tên.
 */
const extractIngredientPer100gProfile = (ing, catalogIngredients = []) => {
  if (!ing) {
    return {
      hasReference: false,
      calories: 0,
      protein: 0,
      fat: 0,
      carbs: 0,
      fiber: 0,
      calciumMg: 0,
      ironMg: 0,
      zincMg: 0,
      vitaminAMcg: 0,
      vitaminCMg: 0,
      vitaminDMcg: 0,
      sodiumMg: 0
    };
  }
  const n100 = ing.nutritionPer100g || {};
  let cal = pickFiniteNumber(ing.caloriesPer100g, n100.calories, n100.kcal);
  let pro = pickFiniteNumber(ing.proteinPer100g, n100.protein);
  let fat = pickFiniteNumber(ing.fatPer100g, n100.fat, n100.lipid);
  let carbs = pickFiniteNumber(ing.carbsPer100g, n100.carbs, n100.glucid);
  let fiber = pickFiniteNumber(ing.fiberPer100g, n100.fiber);
  let calciumMg = pickFiniteNumber(ing.calciumMgPer100g, n100.calciumMg, n100.calcium);
  let ironMg = pickFiniteNumber(ing.ironMgPer100g, n100.ironMg, n100.iron);
  let zincMg = pickFiniteNumber(ing.zincMgPer100g, n100.zincMg, n100.zinc);
  let vitaminAMcg = pickFiniteNumber(ing.vitaminAMcgPer100g, n100.vitaminAMcg, n100.vitaminA);
  let vitaminCMg = pickFiniteNumber(ing.vitaminCMgPer100g, n100.vitaminCMg, n100.vitaminC);
  let vitaminDMcg = pickFiniteNumber(ing.vitaminDMcgPer100g, n100.vitaminDMcg, n100.vitaminD);
  let sodiumMg = pickFiniteNumber(ing.sodiumMgPer100g, n100.sodiumMg, n100.sodium);

  let hasExplicit = cal !== null || pro !== null || fat !== null || carbs !== null;

  if (!hasExplicit) {
    const cleanTarget = normalizeFoodKeyVi(cleanFoodLabel(ing.name));
    const stdMatch = catalogIngredients.find(
      (cand) =>
        cand._id !== ing._id &&
        (cand.isSystemStandard || cand.caloriesPer100g != null) &&
        normalizeFoodKeyVi(cleanFoodLabel(cand.name)) === cleanTarget
    );
    if (stdMatch) {
      const std100 = stdMatch.nutritionPer100g || {};
      cal = pickFiniteNumber(stdMatch.caloriesPer100g, std100.calories);
      pro = pickFiniteNumber(stdMatch.proteinPer100g, std100.protein);
      fat = pickFiniteNumber(stdMatch.fatPer100g, std100.fat);
      carbs = pickFiniteNumber(stdMatch.carbsPer100g, std100.carbs);
      fiber = pickFiniteNumber(stdMatch.fiberPer100g, std100.fiber);
      calciumMg = pickFiniteNumber(stdMatch.calciumMgPer100g, std100.calciumMg);
      ironMg = pickFiniteNumber(stdMatch.ironMgPer100g, std100.ironMg);
      zincMg = pickFiniteNumber(stdMatch.zincMgPer100g, std100.zincMg);
      vitaminAMcg = pickFiniteNumber(stdMatch.vitaminAMcgPer100g, std100.vitaminAMcg);
      vitaminCMg = pickFiniteNumber(stdMatch.vitaminCMgPer100g, std100.vitaminCMg);
      vitaminDMcg = pickFiniteNumber(stdMatch.vitaminDMcgPer100g, std100.vitaminDMcg);
      sodiumMg = pickFiniteNumber(stdMatch.sodiumMgPer100g, std100.sodiumMg);
      hasExplicit = cal !== null || pro !== null || fat !== null || carbs !== null;
    }
  }

  if (!hasExplicit) {
    const fallback100 = computeDishNutritionClient(
      [{ ingredientId: String(ing._id || ''), ingredientName: ing.name || '', quantity: 100, unit: 'g' }],
      catalogIngredients
    );
    if (Number(fallback100?.calories) > 0 || Number(fallback100?.protein) > 0) {
      const fbMicro = fallback100.micronutrients || {};
      cal = Number(fallback100.calories) || 0;
      pro = Number(fallback100.protein) || 0;
      fat = Number(fallback100.fat) || 0;
      carbs = Number(fallback100.carbs) || 0;
      fiber = pickFiniteNumber(fallback100.fiber, fbMicro.fiber) ?? 0;
      calciumMg = pickFiniteNumber(fallback100.calciumMg, fbMicro.calciumMg) ?? 0;
      ironMg = pickFiniteNumber(fallback100.ironMg, fbMicro.ironMg) ?? 0;
      zincMg = pickFiniteNumber(fallback100.zincMg, fbMicro.zincMg) ?? 0;
      vitaminAMcg = pickFiniteNumber(fallback100.vitaminAMcg, fbMicro.vitaminAMcg) ?? 0;
      vitaminCMg = pickFiniteNumber(fallback100.vitaminCMg, fbMicro.vitaminCMg) ?? 0;
      vitaminDMcg = pickFiniteNumber(fallback100.vitaminDMcg, fbMicro.vitaminDMcg) ?? 0;
      sodiumMg = pickFiniteNumber(fallback100.sodiumMg, fbMicro.sodiumMg) ?? 0;
      hasExplicit = true;
    }
  }

  return {
    hasReference: hasExplicit,
    calories: round1(cal || 0),
    protein: round1(pro || 0),
    fat: round1(fat || 0),
    carbs: round1(carbs || 0),
    fiber: round1(fiber || 0),
    calciumMg: round1(calciumMg || 0),
    ironMg: round1(ironMg || 0),
    zincMg: round1(zincMg || 0),
    vitaminAMcg: round1(vitaminAMcg || 0),
    vitaminCMg: round1(vitaminCMg || 0),
    vitaminDMcg: round1(vitaminDMcg || 0),
    sodiumMg: round1(sodiumMg || 0)
  };
};

/**
 * Tính toán dinh dưỡng món ăn chính xác 100% theo công thức chuẩn Bộ Y tế:
 *   Chỉ số dòng = round1((Định lượng g / 100) × Chỉ số trên 100g)
 * Tổng món bằng đúng tổng các dòng làm tròn 1 chữ số thập phân để đối chiếu minh bạch tuyệt đối.
 */
const computeExactDishNutritionFromRecipe = (recipeRows = [], catalogIngredients = []) => {
  const ingMap = new Map(catalogIngredients.map((ing) => [String(ing._id), ing]));
  const rows = [];
  const allergenSet = new Set();

  let totalGrams = 0;
  let totalCalories = 0;
  let totalProtein = 0;
  let totalFat = 0;
  let totalCarbs = 0;
  let totalFiber = 0;
  let totalCalciumMg = 0;
  let totalIronMg = 0;
  let totalZincMg = 0;
  let totalVitaminAMcg = 0;
  let totalVitaminCMg = 0;
  let totalVitaminDMcg = 0;
  let totalSodiumMg = 0;

  recipeRows.forEach((item, idx) => {
    const ingId = String(item?.ingredientId || '').trim();
    const ing =
      (ingId ? ingMap.get(ingId) : null) ||
      (item?.ingredientName
        ? catalogIngredients.find(
            (c) => normalizeFoodKeyVi(cleanFoodLabel(c.name)) === normalizeFoodKeyVi(cleanFoodLabel(item.ingredientName))
          )
        : null);

    if (!ing) return;

    if (Array.isArray(ing.allergens)) {
      ing.allergens.forEach((al) => {
        if (al) allergenSet.add(al);
      });
    }

    const eq = resolveRecipeGramEquivalent(item.quantity, item.unit || 'g', ing);
    const per100g = extractIngredientPer100gProfile(ing, catalogIngredients);
    const factor = eq.grams / 100;

    const rowCalories = round1(factor * per100g.calories);
    const rowProtein = round1(factor * per100g.protein);
    const rowFat = round1(factor * per100g.fat);
    const rowCarbs = round1(factor * per100g.carbs);
    const rowFiber = round1(factor * per100g.fiber);
    const rowCalciumMg = round1(factor * per100g.calciumMg);
    const rowIronMg = round1(factor * per100g.ironMg);
    const rowZincMg = round1(factor * per100g.zincMg);
    const rowVitaminAMcg = round1(factor * per100g.vitaminAMcg);
    const rowVitaminCMg = round1(factor * per100g.vitaminCMg);
    const rowVitaminDMcg = round1(factor * per100g.vitaminDMcg);
    const rowSodiumMg = round1(factor * per100g.sodiumMg);

    if (eq.grams > 0) {
      totalGrams += eq.grams;
      totalCalories += rowCalories;
      totalProtein += rowProtein;
      totalFat += rowFat;
      totalCarbs += rowCarbs;
      totalFiber += rowFiber;
      totalCalciumMg += rowCalciumMg;
      totalIronMg += rowIronMg;
      totalZincMg += rowZincMg;
      totalVitaminAMcg += rowVitaminAMcg;
      totalVitaminCMg += rowVitaminCMg;
      totalVitaminDMcg += rowVitaminDMcg;
      totalSodiumMg += rowSodiumMg;
    }

    const qtyText = eq.needsConversionTag
      ? `${eq.rawQty} ${eq.unitShort} (= ${round1(eq.grams)}${eq.baseSymbol})`
      : `${round1(eq.grams)}${eq.baseSymbol}`;

    const formulaText = `${qtyText} × ${per100g.calories} Kcal/100${eq.baseSymbol} = ${rowCalories} Kcal · P: ${rowProtein}g · L: ${rowFat}g · G: ${rowCarbs}g`;

    const microHints = [
      rowCalciumMg > 0 ? `Ca: ${rowCalciumMg}mg` : '',
      rowIronMg > 0 ? `Fe: ${rowIronMg}mg` : '',
      rowZincMg > 0 ? `Zn: ${rowZincMg}mg` : '',
      rowFiber > 0 ? `Xơ: ${rowFiber}g` : '',
      rowVitaminAMcg > 0 ? `VitA: ${rowVitaminAMcg}mcg` : '',
      rowVitaminCMg > 0 ? `VitC: ${rowVitaminCMg}mg` : ''
    ].filter(Boolean);

    rows.push({
      rowIndex: idx,
      ingredientId: String(ing._id),
      ingredientName: ing.name,
      grams: round1(eq.grams),
      baseSymbol: eq.baseSymbol,
      hasReference: per100g.hasReference,
      per100g,
      calories: rowCalories,
      protein: rowProtein,
      fat: rowFat,
      carbs: rowCarbs,
      fiber: rowFiber,
      calciumMg: rowCalciumMg,
      ironMg: rowIronMg,
      zincMg: rowZincMg,
      vitaminAMcg: rowVitaminAMcg,
      vitaminCMg: rowVitaminCMg,
      vitaminDMcg: rowVitaminDMcg,
      sodiumMg: rowSodiumMg,
      formulaText,
      microSummaryText: microHints.join(' · ')
    });
  });

  const legacyClientResult = computeDishNutritionClient(recipeRows, catalogIngredients);
  if (Array.isArray(legacyClientResult?.allergens)) {
    legacyClientResult.allergens.forEach((al) => {
      if (al) allergenSet.add(al);
    });
  }

  const validRowsCount = rows.filter((r) => r.grams > 0).length;
  const micronutrients = {
    fiber: round1(totalFiber),
    calciumMg: round1(totalCalciumMg),
    ironMg: round1(totalIronMg),
    zincMg: round1(totalZincMg),
    vitaminAMcg: round1(totalVitaminAMcg),
    vitaminCMg: round1(totalVitaminCMg),
    vitaminDMcg: round1(totalVitaminDMcg),
    sodiumMg: round1(totalSodiumMg)
  };

  return {
    rows,
    hasValidRows: validRowsCount > 0,
    servingSizeGram: validRowsCount > 0 ? Math.max(10, round1(totalGrams)) : 150,
    calories: round1(totalCalories),
    protein: round1(totalProtein),
    fat: round1(totalFat),
    carbs: round1(totalCarbs),
    ...micronutrients,
    micronutrients,
    allergens: [...allergenSet]
  };
};

const dateToInput = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getMonday = (value) => {
  const date = value
    ? typeof value === 'string'
      ? new Date(`${value.slice(0, 10)}T12:00:00`)
      : new Date(value)
    : new Date();
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return dateToInput(date);
};

const addCalendarDays = (workDate, amount) => {
  const date = new Date(`${workDate.slice(0, 10)}T12:00:00`);
  date.setDate(date.getDate() + amount);
  return dateToInput(date);
};

const formatShortDateVN = (ymd) => {
  if (!ymd) return '—';
  const [y, m, d] = String(ymd).slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
};

const emptyMeal = () => ({ items: [] });

const createBlankMenu = (classroomId, startDate) => ({
  classroomId,
  startDate,
  dietaryType: 'standard',
  days: MENU_DAYS.map(({ key }) => ({
    dayOfWeek: key,
    breakfast: emptyMeal(),
    morningSnack: emptyMeal(),
    lunch: {
      mainDishes: [],
      stirFryDishes: [],
      soupDishes: [],
      desserts: []
    },
    afternoonSnack: emptyMeal(),
    dinner: emptyMeal()
  }))
});

const mapExistingDaysToForm = (sourceDays = []) =>
  MENU_DAYS.map(({ key }) => {
    const found = sourceDays.find((d) => d.dayOfWeek === key);
    if (!found) {
      return {
        dayOfWeek: key,
        breakfast: emptyMeal(),
        morningSnack: emptyMeal(),
        lunch: { mainDishes: [], stirFryDishes: [], soupDishes: [], desserts: [] },
        afternoonSnack: emptyMeal(),
        dinner: emptyMeal()
      };
    }
    const mapSlot = (meal) => {
      const arr = Array.isArray(meal?.items) && meal.items.length ? meal.items : meal?.dishId ? [meal] : [];
      return { items: arr.filter((x) => x?.dishId).map((x) => ({ dishId: String(x.dishId) })) };
    };
    const mapLunch = (listKey, legacyKey) => {
      const arr =
        Array.isArray(found.lunch?.[listKey]) && found.lunch[listKey].length
          ? found.lunch[listKey]
          : found.lunch?.[legacyKey]?.dishId
            ? [found.lunch[legacyKey]]
            : [];
      return arr.filter((x) => x?.dishId).map((x) => ({ dishId: String(x.dishId) }));
    };
    return {
      dayOfWeek: key,
      breakfast: mapSlot(found.breakfast),
      morningSnack: mapSlot(found.morningSnack),
      lunch: {
        mainDishes: mapLunch('mainDishes', 'mainDish'),
        stirFryDishes: mapLunch('stirFryDishes', 'stirFryDish'),
        soupDishes: mapLunch('soupDishes', 'soupDish'),
        desserts: mapLunch('desserts', 'dessert')
      },
      afternoonSnack: mapSlot(found.afternoonSnack),
      dinner: mapSlot(found.dinner)
    };
  });

const getMealCalories = (meal) =>
  Array.isArray(meal?.items) && meal.items.length
    ? meal.items.reduce((total, item) => total + Number(item.calories || 0), 0)
    : Number(meal?.calories || 0);

const getLunchCalories = (lunch) => {
  const groups = [
    lunch?.mainDishes || (lunch?.mainDish?.dishId ? [lunch.mainDish] : []),
    lunch?.stirFryDishes || (lunch?.stirFryDish?.dishId ? [lunch.stirFryDish] : []),
    lunch?.soupDishes || (lunch?.soupDish?.dishId ? [lunch.soupDish] : []),
    lunch?.desserts || (lunch?.dessert?.dishId ? [lunch.dessert] : [])
  ];
  return groups.flat().reduce((total, item) => total + Number(item.calories || 0), 0) || Number(lunch?.calories || 0);
};

const getDayCalories = (day) =>
  Number(day.totalCalories) ||
  getMealCalories(day.breakfast) +
    getMealCalories(day.morningSnack) +
    getLunchCalories(day.lunch) +
    getMealCalories(day.afternoonSnack) +
    getMealCalories(day.dinner);

const getDishNames = (meal) => {
  const items = Array.isArray(meal?.items) && meal.items.length ? meal.items : meal?.dishName ? [meal] : [];
  return items.map((item) => cleanFoodLabel(item.dishName)).filter(Boolean).join(', ') || 'Chưa xếp';
};

const getLunchDishNames = (lunch, collectionKey, legacyKey) => {
  const items =
    Array.isArray(lunch?.[collectionKey]) && lunch[collectionKey].length
      ? lunch[collectionKey]
      : lunch?.[legacyKey]?.dishName
        ? [lunch[legacyKey]]
        : [];
  return items.map((item) => cleanFoodLabel(item.dishName)).filter(Boolean).join(', ') || '—';
};

const paginate = (items, requestedPage) => {
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const page = Math.min(Math.max(requestedPage, 1), totalPages);
  return { page, totalPages, rows: items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) };
};

function PaginationControls({ pagination, total, onPageChange }) {
  if (total <= PAGE_SIZE) return null;
  return (
    <div className="nutrition-pagination">
      <span>
        Hiển thị {(pagination.page - 1) * PAGE_SIZE + 1}–{Math.min(pagination.page * PAGE_SIZE, total)} / {total} dòng
      </span>
      <div>
        <button type="button" disabled={pagination.page === 1} onClick={() => onPageChange(pagination.page - 1)}>
          ‹ Trước
        </button>
        <span>
          Trang {pagination.page}/{pagination.totalPages}
        </span>
        <button
          type="button"
          disabled={pagination.page === pagination.totalPages}
          onClick={() => onPageChange(pagination.page + 1)}
        >
          Sau ›
        </button>
      </div>
    </div>
  );
}

export default function NutritionManagement() {
  const [searchParams, setSearchParams] = useSearchParams();
  const currentUser = getStoredUser() || {};
  const sessionRole = currentUser.role || '';
  const effectivePosition = getEffectivePosition(currentUser);
  const isAccountant = sessionRole === 'accountant';
  const isKitchenHelper = sessionRole === 'chef' && effectivePosition === 'kitchen_helper';
  const isSupervisor =
    isGeneralSupervisorTeacher(currentUser) ||
    (sessionRole === 'teacher' && currentUser.employeeInfo?.position === 'general_supervisor');
  const isVicePrincipalUser = isVicePrincipal(currentUser);
  const currentUserId = String(currentUser._id || currentUser.id || '');
  const isRegularTeacher = sessionRole === 'teacher' && !isSupervisor;
  const isParent = sessionRole === 'parent';
  const isExecutiveOrSupervisor = sessionRole === 'principal' || isSupervisor;

  const canManageKitchen = (['admin', 'chef', 'principal'].includes(sessionRole) || isSupervisor) && !isKitchenHelper;
  const canManageMenuContent = canManageKitchen;
  const canManageDishes = canManageKitchen;
  const canManageIngredientCatalog =
    (['admin', 'principal', 'chef'].includes(sessionRole) || isSupervisor) &&
    !isAccountant &&
    !isKitchenHelper;
  const canManageInventory = (['admin', 'chef', 'principal'].includes(sessionRole) && !isVicePrincipalUser && !isKitchenHelper) || isAccountant;
  const canExportOrDisposeInventory = ['admin', 'chef', 'principal'].includes(sessionRole) && !isVicePrincipalUser && !isKitchenHelper;
  const canManageSamples = ['admin', 'chef', 'principal'].includes(sessionRole) || isSupervisor;
  const canApproveMenus = ['admin', 'principal'].includes(sessionRole) || isSupervisor;
  const canReconcileInventory = canExportOrDisposeInventory;
  const canViewReconciliations = canManageInventory;
  const canApproveKitchenRequest = (['admin', 'principal', 'accountant'].includes(sessionRole) && !isVicePrincipalUser) || isSupervisor;
  const canViewFinance = ['admin', 'principal'].includes(sessionRole) && !isVicePrincipalUser;

  const thisMonday = useMemo(() => getMonday(), []);
  const nextMonday = useMemo(() => addCalendarDays(thisMonday, 7), [thisMonday]);

  // Chuẩn hóa tab khởi tạo từ URL query (hỗ trợ cả các bookmark cũ)
  const resolveValidTab = useCallback(
    (rawTab) => {
      if (isParent) return 'menus';
      if (isRegularTeacher) return ['menus', 'servings'].includes(rawTab) ? rawTab : 'menus';
      if (isKitchenHelper) return ['menus', 'samples', 'servings'].includes(rawTab) ? rawTab : 'menus';
      if (isAccountant) {
        if (rawTab === 'inventoryAudit') return 'inventory';
        if (['equipment', 'requests', 'menuArchive'].includes(rawTab)) return 'menuArchive';
        return ['inventory', 'suppliers', 'menuArchive'].includes(rawTab) ? rawTab : 'inventory';
      }
      if (['dailyKitchenReport', 'finance', 'equipment'].includes(rawTab)) return 'menuArchive';
      if (rawTab === 'inventoryAudit') return 'inventory';
      if (isSupervisor) {
        return ['menus', 'samples', 'menuArchive'].includes(rawTab) ? rawTab : 'menus';
      }
      if (isVicePrincipalUser) {
        return ['menus', 'dishes', 'samples', 'menuArchive'].includes(rawTab) ? rawTab : 'menus';
      }
      const allowed = ['menus', 'dishes', 'samples', 'inventory', 'suppliers', 'menuArchive'];
      return allowed.includes(rawTab) ? rawTab : 'menus';
    },
    [isParent, isRegularTeacher, isKitchenHelper, isAccountant, isSupervisor, isVicePrincipalUser]
  );

  const [activeTab, setActiveTab] = useState(() => resolveValidTab(searchParams.get('tab') || 'menus'));
  const [inventorySubview, setInventorySubview] = useState(() =>
    searchParams.get('tab') === 'inventoryAudit' ? 'audit' : 'stockLevels'
  );
  const [selectedStockTier, setSelectedStockTier] = useState('all'); // 'all' | 'critical' | 'warning' | 'adequate' | 'abundant'
  const [selectedStorageType, setSelectedStorageType] = useState('all'); // 'all' | 'fresh' | 'chilled_frozen' | 'dry' | 'must_dispose'
  const [txTypeFilter, setTxTypeFilter] = useState('all'); // 'all' | 'import' | 'export' | 'spoilage' | 'return'
  const [showStorageLawTable, setShowStorageLawTable] = useState(false);
  const [reportingShortage, setReportingShortage] = useState(false);
  const [menuDisplayMode, setMenuDisplayMode] = useState('shared'); // 'shared' | 'by_class'
  const [selectedSharedGroupIdx, setSelectedSharedGroupIdx] = useState(0);
  const [schoolAllergies, setSchoolAllergies] = useState(null);
  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [dishRegionFilter, setDishRegionFilter] = useState('all_regions');
  const [dishAllergySafeOnly, setDishAllergySafeOnly] = useState(false);
  const [menuCampusFilter, setMenuCampusFilter] = useState('all');
  const [archiveSubview, setArchiveSubview] = useState(() => {
    if (isAccountant) return 'equipment';
    const raw = searchParams.get('tab');
    if (raw === 'dailyKitchenReport') return 'servings';
    if (raw === 'finance') return 'finance';
    if (raw === 'equipment') return 'equipment';
    return 'menus';
  });

  const switchTab = (nextKey) => {
    setActiveTab(nextKey);
    if (isAccountant && nextKey === 'menuArchive') {
      setArchiveSubview('equipment');
    }
    setMessage({ type: '', text: '' });
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', nextKey);
    setSearchParams(nextParams, { replace: true });
  };

  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });

  const showFeedback = useCallback((type, text) => {
    setMessage({ type, text });
    if (type === 'error') {
      window.setTimeout(() => {
        const alertEl = document.querySelector('.nt-feedback-banner, .form-error');
        alertEl?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    }
    window.setTimeout(() => {
      setMessage((prev) => (prev.text === text ? { type: '', text: '' } : prev));
    }, type === 'error' ? 7000 : 4500);
  }, []);

  // Dữ liệu Lớp & Thực đơn tuần
  const [classrooms, setClassrooms] = useState([]);
  const [classroomLoadError, setClassroomLoadError] = useState('');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedWeekStart, setSelectedWeekStart] = useState(() => {
    const queryWeek = searchParams.get('week');
    return queryWeek ? getMonday(queryWeek) : getMonday();
  });
  const [weekMenus, setWeekMenus] = useState([]);
  const [menuScheduleReminders, setMenuScheduleReminders] = useState([]);
  const [allMenusHistory, setAllMenusHistory] = useState([]);
  const [selectedArchivedMenu, setSelectedArchivedMenu] = useState(null);
  const [menuArchiveClassId, setMenuArchiveClassId] = useState('');
  const [menuArchiveStatus, setMenuArchiveStatus] = useState('all');
  const [menuArchivePage, setMenuArchivePage] = useState(1);

  // Dữ liệu Món ăn, Thực đơn Mẫu, Kho, Thiết bị & Báo cáo
  const [dishes, setDishes] = useState([]);
  const [menuTemplates, setMenuTemplates] = useState([]);
  const [ingredients, setIngredients] = useState([]);
  const [recipeIngredients, setRecipeIngredients] = useState([]);
  const [dishScopeFilter, setDishScopeFilter] = useState('all'); // 'all' | 'platform' | 'school'
  const [dishSearchText, setDishSearchText] = useState('');
  const [scientificDetailDish, setScientificDetailDish] = useState(null);
  const [cloningDishSourceId, setCloningDishSourceId] = useState(null);
  const [inventories, setInventories] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [inventoryAlerts, setInventoryAlerts] = useState({ expiredItems: [], expiringItems: [], lowStockAlerts: [] });
  const [reconciliations, setReconciliations] = useState([]);
  const [inventoryTransactions, setInventoryTransactions] = useState([]);
  const [equipments, setEquipments] = useState([]);
  const [kitchenRequests, setKitchenRequests] = useState([]);
  const [servingPlan, setServingPlan] = useState(null);
  const [financialReport, setFinancialReport] = useState(null);
  const [classroomDietaryAlerts, setClassroomDietaryAlerts] = useState([]);
  const [classroomBlockedAllergens, setClassroomBlockedAllergens] = useState([]);
  const [teacherClassAlerts, setTeacherClassAlerts] = useState([]);

  // Phân trang
  const [inventoryPage, setInventoryPage] = useState(1);
  const [stockSummaryPage, setStockSummaryPage] = useState(1);
  const [transactionPage, setTransactionPage] = useState(1);
  const [reconciliationPage, setReconciliationPage] = useState(1);
  const [dishPage, setDishPage] = useState(1);
  const [equipmentPage, setEquipmentPage] = useState(1);
  const [equipmentRequestPage, setEquipmentRequestPage] = useState(1);
  const [ingManagerPage, setIngManagerPage] = useState(1);
  const [ingManagerSearch, setIngManagerSearch] = useState('');

  // Điều khiển Hộp thoại (Modals)
  const [showNewMenuModal, setShowNewMenuModal] = useState(false);
  const [templateMenuForBuilder, setTemplateMenuForBuilder] = useState(null);
  const [showEditDayModal, setShowEditDayModal] = useState(false);
  const [editingDayIndex, setEditingDayIndex] = useState(null);
  const [dailyMenuForm, setDailyMenuForm] = useState(null);
  const [returnMenuModalOpen, setReturnMenuModalOpen] = useState(false);
  const [returnReasonText, setReturnReasonText] = useState('');
  const [approveMenuModalOpen, setApproveMenuModalOpen] = useState(false);
  const [approveNoteText, setApproveNoteText] = useState('');
  const [workflowBusyAction, setWorkflowBusyAction] = useState('');

  const [showNewDishModal, setShowNewDishModal] = useState(false);
  const [editingDishId, setEditingDishId] = useState(null);
  const [newDishForm, setNewDishForm] = useState(createEmptyDishForm);
  const [recipeIngFilter, setRecipeIngFilter] = useState('');

  const [showImportStockModal, setShowImportStockModal] = useState(false);
  const [showExportStockModal, setShowExportStockModal] = useState(false);
  const [showReturnLotModal, setShowReturnLotModal] = useState(false);
  const [showDisposeLotModal, setShowDisposeLotModal] = useState(false);
  const [showReconcileLotModal, setShowReconcileLotModal] = useState(false);
  const [showIngredientManager, setShowIngredientManager] = useState(false);
  const [showNewIngredientModal, setShowNewIngredientModal] = useState(false);
  const [showNewRequestModal, setShowNewRequestModal] = useState(false);
  const [requestApproval, setRequestApproval] = useState(null);

  // Form states
  const [newMenuForm, setNewMenuForm] = useState(() => createBlankMenu('', nextMonday));
  const [importStockForm, setImportStockForm] = useState({
    ingredientId: '',
    supplierId: '',
    supplierName: '',
    quantity: '',
    costPerUnit: '',
    expiryDate: '',
    storageMode: 'standard',
    storageLocation: 'Kho mát thực phẩm tươi (0–4°C)',
    customStorageLocation: '',
    enforceRegulationCap: true
  });
  // Số liệu dinh dưỡng /100g trường tự khai báo (để trống = chưa có số liệu)
  const [newIngredientNutrition, setNewIngredientNutrition] = useState({});
  const [newIngredientForm, setNewIngredientForm] = useState({
    name: '',
    category: 'vegetable',
    unit: 'kg',
    minStockAlert: 5,
    storageGroup: '',
    maxStorageDays: '',
    description: ''
  });
  const [editingIngredient, setEditingIngredient] = useState(null);
  const [exportStockForm, setExportStockForm] = useState({
    ingredientId: '',
    quantity: '',
    mealType: 'lunch',
    reason: 'Xuất chế biến bữa trưa bán trú'
  });
  const [selectedInventoryLot, setSelectedInventoryLot] = useState(null);
  const [bulkDisposeExpiredMode, setBulkDisposeExpiredMode] = useState(false);
  const [disposeReason, setDisposeReason] = useState('Lô thực phẩm quá hạn lưu kho quy định bếp ăn mầm non');
  const [disposeMetaForm, setDisposeMetaForm] = useState({
    disposalReasonCode: 'expired_shelf_life',
    disposalMethod: DISPOSAL_METHOD_OPTIONS_VI[0],
    witnessName: ''
  });
  const [returnFoodForm, setReturnFoodForm] = useState({
    sourceExportTransactionId: '',
    inventoryId: '',
    quantity: '',
    reason: 'Nguyên liệu chưa qua sơ chế, còn nguyên trạng sau ca bếp',
    rawAndSafe: false
  });
  const [reconcileForm, setReconcileForm] = useState({ actualQuantity: '', notes: '' });
  const [pendingLateCancels, setPendingLateCancels] = useState([]);
  const [reviewingCancelId, setReviewingCancelId] = useState('');
  const [newRequestForm, setNewRequestForm] = useState(() => ({
    requestCode: `YC-${Date.now().toString().slice(-6)}`,
    requestType: 'equipment_new',
    title: '',
    items: [{ name: '', quantity: 1, unit: 'cái', estimatedCost: 0 }]
  }));

  // 1. Tải danh sách lớp học (Chỉ gọi với các vai trò có quyền truy cập `/api/nutrition/classrooms` để tránh lỗi 403 cho `accountant` / `parent`)
  useEffect(() => {
    if (!['admin', 'principal', 'chef', 'teacher'].includes(sessionRole)) {
      return undefined;
    }
    let alive = true;
    const fetchClassrooms = async () => {
      try {
        const res = await getKitchenClassrooms();
        const list = res.data?.data || res.data || [];
        if (!alive) return;
        setClassrooms(list);
        setClassroomLoadError('');
        if (list.length > 0) {
          setSelectedClassId((prev) => prev || list[0]._id);
        }
      } catch (err) {
        if (!alive) return;
        setClassroomLoadError(err.response?.data?.message || 'Không thể tải danh sách lớp học.');
      }
    };
    void fetchClassrooms();
    return () => {
      alive = false;
    };
  }, [sessionRole]);

  // 2. Tải dữ liệu theo từng Tab
  const loadTabData = useCallback(async () => {
    if (activeTab === 'samples' || activeTab === 'servings' || activeTab === 'suppliers') {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      if (activeTab === 'menus') {
        const canReviewLateCancels = ['admin', 'principal', 'chef'].includes(sessionRole);
        const [res, allergyOverviewRes, dishRes, tplRes, stdIngRes, pendingCancelRes] = await Promise.all([
          getWeeklyMenus({ startDate: selectedWeekStart }),
          !isRegularTeacher && !isParent
            ? getSchoolAllergiesOverview().catch(() => ({ data: { data: null } }))
            : Promise.resolve({ data: { data: null } }),
          !isParent ? getDishes().catch(() => ({ data: { data: [] } })) : Promise.resolve({ data: { data: [] } }),
          canManageMenuContent
            ? getMenuTemplates().catch(() => ({ data: { data: [] } }))
            : Promise.resolve({ data: { data: [] } }),
          !isParent
            ? getIngredients({ includeStandard: 'true' }).catch(() => ({ data: { data: [] } }))
            : Promise.resolve({ data: { data: [] } }),
          canReviewLateCancels
            ? getMealCancellations({ status: 'pending_approval' }).catch(() => ({ data: { data: [] } }))
            : Promise.resolve({ data: { data: [] } })
        ]);
        setWeekMenus(res.data?.data || []);
        setMenuScheduleReminders(res.data?.scheduleReminders || []);
        setPendingLateCancels(pendingCancelRes.data?.data || []);
        setSelectedSharedGroupIdx(0);
        if (allergyOverviewRes.data?.data) {
          setSchoolAllergies(allergyOverviewRes.data.data);
        }
        if (dishRes.data?.data?.length) {
          setDishes(dishRes.data.data);
        }
        if (tplRes.data?.data) {
          setMenuTemplates(tplRes.data.data);
        }
        if (stdIngRes.data?.data?.length) {
          setRecipeIngredients(stdIngRes.data.data);
        }
      } else if (activeTab === 'inventory') {
        const [invRes, alertRes, ingRes, stdIngRes, recRes, txRes, supRes] = await Promise.all([
          getInventory(),
          getInventoryAlerts(),
          getIngredients(),
          getIngredients({ includeStandard: 'true' }).catch(() => ({ data: { data: [] } })),
          canViewReconciliations ? getInventoryReconciliations() : Promise.resolve({ data: { data: [] } }),
          getInventoryTransactions(),
          getSuppliers().catch(() => ({ data: { data: [] } }))
        ]);
        setInventories(invRes.data?.data || []);
        setInventoryAlerts(alertRes.data?.data || { expiredItems: [], expiringItems: [], lowStockAlerts: [] });
        setIngredients(ingRes.data?.data || []);
        setRecipeIngredients(stdIngRes.data?.data?.length ? stdIngRes.data.data : (ingRes.data?.data || []));
        setReconciliations(recRes.data?.data || []);
        setInventoryTransactions(txRes.data?.data || []);
        setSuppliers(supRes.data?.data || []);
      } else if (activeTab === 'dishes') {
        const [dRes, iRes, stdIngRes] = await Promise.all([
          getDishes(),
          getIngredients(),
          getIngredients({ includeStandard: 'true' }).catch(() => ({ data: { data: [] } }))
        ]);
        setDishes(dRes.data?.data || []);
        setIngredients(iRes.data?.data || []);
        setRecipeIngredients(stdIngRes.data?.data?.length ? stdIngRes.data.data : (iRes.data?.data || []));
      } else if (activeTab === 'menuArchive') {
        const todayStr = dateToInput(new Date());
        const [menusRes, servingRes, finRes, eqRes, reqRes] = await Promise.all([
          !isAccountant ? getWeeklyMenus({}) : Promise.resolve({ data: { data: [] } }),
          !isAccountant && (isExecutiveOrSupervisor || sessionRole === 'admin' || sessionRole === 'chef')
            ? getDailyServingPlan(todayStr).catch(() => ({ data: { data: null } }))
            : Promise.resolve({ data: { data: null } }),
          canViewFinance
            ? getDailyMealFinancials(new Date().toISOString()).catch(() => ({ data: { data: null } }))
            : Promise.resolve({ data: { data: null } }),
          canManageMenuContent || isExecutiveOrSupervisor || isAccountant
            ? getEquipments().catch(() => ({ data: { data: [] } }))
            : Promise.resolve({ data: { data: [] } }),
          canManageMenuContent || canApproveKitchenRequest
            ? getKitchenRequests().catch(() => ({ data: { data: [] } }))
            : Promise.resolve({ data: { data: [] } })
        ]);
        const sortedMenus = (menusRes.data?.data || []).sort(
          (a, b) => new Date(b.startDate) - new Date(a.startDate) || String(a.className || '').localeCompare(String(b.className || ''), 'vi')
        );
        setAllMenusHistory(sortedMenus);
        setSelectedArchivedMenu((prev) =>
          prev && sortedMenus.some((m) => m._id === prev._id) ? prev : sortedMenus[0] || null
        );
        setServingPlan(servingRes.data?.data || null);
        setFinancialReport(finRes.data?.data || null);
        setEquipments(eqRes.data?.data || []);
        setKitchenRequests(reqRes.data?.data || []);
      }
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể tải dữ liệu bếp ăn.');
    } finally {
      setLoading(false);
    }
  }, [
    activeTab,
    selectedWeekStart,
    canViewReconciliations,
    isAccountant,
    isExecutiveOrSupervisor,
    isParent,
    isRegularTeacher,
    sessionRole,
    canViewFinance,
    canManageMenuContent,
    canApproveKitchenRequest,
    showFeedback
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadTabData();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadTabData]);

  // Tự động tải danh sách học sinh dị ứng thực phẩm của lớp đang chọn cho Giáo viên đứng lớp
  useEffect(() => {
    if (!isRegularTeacher || !selectedClassId) {
      return undefined;
    }
    let active = true;
    getClassroomDietaryAlerts(selectedClassId)
      .then((res) => {
        if (active) setTeacherClassAlerts(res.data?.data || []);
      })
      .catch(() => {
        if (active) setTeacherClassAlerts([]);
      });
    return () => {
      active = false;
    };
  }, [isRegularTeacher, selectedClassId]);

  // Tính thực đơn của lớp đang chọn và danh sách chờ duyệt trong tuần
  const menuByClassroomMap = useMemo(() => {
    const map = new Map();
    for (const m of weekMenus) {
      map.set(String(m.classroomId), m);
    }
    return map;
  }, [weekMenus]);

  // Gom các lớp có chung thực đơn tuần thành "Thực đơn Chung" để Hiệu trưởng / Bếp xem & duyệt 1 lần
  const sharedMenuGroups = useMemo(() => {
    if (!weekMenus.length) return [];
    const bucket = new Map();
    for (const m of weekMenus) {
      const daySignature = (m.days || [])
        .map(
          (d) =>
            `${d.dayOfWeek}:${getDishNames(d.breakfast)}|${getDishNames(d.morningSnack)}|${getLunchDishNames(
              d.lunch,
              'mainDishes',
              'mainDish'
            )}|${getLunchDishNames(d.lunch, 'soupDishes', 'soupDish')}|${getDishNames(d.afternoonSnack)}`
        )
        .join(';;');
      const key = m.sharedGroupKey || `${m.status}::${daySignature}`;
      if (!bucket.has(key)) {
        bucket.set(key, {
          key,
          label:
            m.scopeLabel ||
            (weekMenus.length > 1 ? 'Thực đơn Tuần Chung Toàn trường' : `Thực đơn Lớp ${m.className}`),
          representative: m,
          menus: [],
          classNames: [],
          allergyWarnings: []
        });
      }
      const group = bucket.get(key);
      group.menus.push(m);
      if (m.className) group.classNames.push(m.className);
      if (Array.isArray(m.allergyWarnings) && m.allergyWarnings.length) {
        group.allergyWarnings.push(
          ...m.allergyWarnings.map((w) => ({
            ...w,
            className: w.className || m.className || ''
          }))
        );
      }
    }
    return [...bucket.values()];
  }, [weekMenus]);

  const activeSharedGroup = sharedMenuGroups[selectedSharedGroupIdx] || sharedMenuGroups[0] || null;

  const currentMenu = useMemo(() => {
    if (!isRegularTeacher && !isParent && menuDisplayMode === 'shared' && activeSharedGroup) {
      return activeSharedGroup.representative;
    }
    return selectedClassId ? menuByClassroomMap.get(String(selectedClassId)) || null : weekMenus[0] || null;
  }, [
    isRegularTeacher,
    isParent,
    menuDisplayMode,
    activeSharedGroup,
    selectedClassId,
    menuByClassroomMap,
    weekMenus
  ]);

  // Danh sách học sinh cần Khay ăn riêng dị ứng trong tuần đang xem (gộp không trùng lặp)
  const activeMenuAllergyTrays = useMemo(() => {
    const rawList =
      !isRegularTeacher && !isParent && menuDisplayMode === 'shared' && activeSharedGroup
        ? activeSharedGroup.allergyWarnings
        : currentMenu?.allergyWarnings || [];
    const dedup = new Map();
    for (const w of rawList) {
      const k = `${w.studentId || w.studentName}::${w.allergenCode || w.allergenMatched}::${w.dishName}`;
      if (!dedup.has(k)) {
        dedup.set(k, w);
      }
    }
    return [...dedup.values()];
  }, [isRegularTeacher, isParent, menuDisplayMode, activeSharedGroup, currentMenu]);

  const pendingWeekMenus = useMemo(
    () => weekMenus.filter((m) => m.status === 'pending_approval'),
    [weekMenus]
  );

  const criticalInventoryCount = useMemo(
    () =>
      (inventoryAlerts.tierCounts?.critical || 0) +
      (inventoryAlerts.tierCounts?.warning || 0) ||
      (inventoryAlerts.expiredItems?.length || 0) +
        (inventoryAlerts.expiringItems?.length || 0) +
        (inventoryAlerts.lowStockAlerts?.length || 0),
    [inventoryAlerts]
  );

  const stockLevels = useMemo(() => inventoryAlerts.stockLevels || [], [inventoryAlerts]);
  const tierCounts = useMemo(
    () => inventoryAlerts.tierCounts || { abundant: 0, adequate: 0, warning: 0, critical: 0 },
    [inventoryAlerts]
  );
  const filteredStockLevels = useMemo(() => {
    return stockLevels.filter((item) => {
      if (selectedStockTier !== 'all' && item.tier !== selectedStockTier) return false;
      const st = item.storageType || inferClientIngredientStoragePolicy(item).storageType;
      if (selectedStorageType === 'fresh' && st !== 'fresh') return false;
      if (selectedStorageType === 'chilled_frozen' && !['chilled', 'frozen'].includes(st)) return false;
      if (selectedStorageType === 'dry' && st !== 'dry') return false;
      if (selectedStorageType === 'must_dispose' && !(item.expiredLotsCount > 0 || item.nearExpiryLotsCount > 0)) {
        return false;
      }
      return true;
    });
  }, [stockLevels, selectedStockTier, selectedStorageType]);
  const stockLevelsPagination = paginate(filteredStockLevels, stockSummaryPage);

  // Dữ liệu Kho & Lưu trữ đã lọc + phân trang
  const allActiveInventoryLots = useMemo(
    () => inventories.filter((lot) => Number(lot.quantity) > 0 && lot.status !== 'disposed'),
    [inventories]
  );
  const storageLotCounts = useMemo(() => {
    const counts = { fresh: 0, chilled_frozen: 0, dry: 0, must_dispose: 0, expiredOnly: 0 };
    allActiveInventoryLots.forEach((lot) => {
      const st = lot.storageType || inferClientIngredientStoragePolicy({ name: lot.ingredientName }).storageType;
      if (st === 'fresh') counts.fresh += 1;
      else if (st === 'chilled' || st === 'frozen') counts.chilled_frozen += 1;
      else counts.dry += 1;
      if (lot.mustDisposeNow || lot.status === 'expired') {
        counts.must_dispose += 1;
        counts.expiredOnly += 1;
      } else if (lot.disposeDueToday || lot.status === 'near_expiry') {
        counts.must_dispose += 1;
      }
    });
    return counts;
  }, [allActiveInventoryLots]);

  const visibleInventoryLots = useMemo(
    () =>
      allActiveInventoryLots.filter((lot) => {
        const st = lot.storageType || inferClientIngredientStoragePolicy({ name: lot.ingredientName }).storageType;
        if (selectedStorageType === 'fresh') return st === 'fresh';
        if (selectedStorageType === 'chilled_frozen') return st === 'chilled' || st === 'frozen';
        if (selectedStorageType === 'dry') return st === 'dry';
        if (selectedStorageType === 'must_dispose') {
          return Boolean(lot.mustDisposeNow || lot.disposeDueToday || ['expired', 'near_expiry'].includes(lot.status));
        }
        return true;
      }),
    [allActiveInventoryLots, selectedStorageType]
  );
  const filteredTransactions = useMemo(
    () =>
      txTypeFilter === 'all'
        ? inventoryTransactions
        : inventoryTransactions.filter((tx) => tx.type === txTypeFilter),
    [inventoryTransactions, txTypeFilter]
  );
  const spoilageTransactions = useMemo(
    () => inventoryTransactions.filter((tx) => tx.type === 'spoilage'),
    [inventoryTransactions]
  );
  const inventoryPagination = paginate(visibleInventoryLots, inventoryPage);
  const transactionPagination = paginate(filteredTransactions, transactionPage);
  const reconciliationPagination = paginate(reconciliations, reconciliationPage);
  const dishByIdMap = useMemo(
    () => new Map(dishes.map((d) => [String(d._id), d])),
    [dishes]
  );

  const platformDishesCount = useMemo(
    () => dishes.filter((d) => Boolean(d.isSystemTemplate)).length,
    [dishes]
  );
  const schoolCustomDishesCount = useMemo(
    () => dishes.filter((d) => !d.isSystemTemplate).length,
    [dishes]
  );

  const filteredDishes = useMemo(() => {
    const q = dishSearchText.trim().toLocaleLowerCase('vi-VN');
    return dishes.filter((d) => {
      if (dishScopeFilter === 'platform' && !d.isSystemTemplate) return false;
      if (dishScopeFilter === 'school' && d.isSystemTemplate) return false;
      if (dishRegionFilter !== 'all_regions') {
        const reg = d.region || 'all_regions';
        if (reg !== dishRegionFilter && reg !== 'all_regions') return false;
      }
      if (dishAllergySafeOnly && !d.isAllergyAlternative) return false;
      if (
        q &&
        !String(d.name || '').toLocaleLowerCase('vi-VN').includes(q) &&
        !String(d.code || '').toLocaleLowerCase('vi-VN').includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [dishes, dishScopeFilter, dishRegionFilter, dishAllergySafeOnly, dishSearchText]);

  const dishPagination = paginate(filteredDishes, dishPage);

  const availableRecipeIngredients = useMemo(() => {
    const rawList = recipeIngredients.length > 0 ? recipeIngredients : ingredients;
    return [...rawList].sort((a, b) => {
      const aStd = a.isSystemStandard ? 1 : 0;
      const bStd = b.isSystemStandard ? 1 : 0;
      if (aStd !== bStd) return bStd - aStd;
      return cleanFoodLabel(a.name).localeCompare(cleanFoodLabel(b.name), 'vi');
    });
  }, [recipeIngredients, ingredients]);

  const ingredient100gLookupMap = useMemo(() => {
    const map = new Map();
    for (const ing of availableRecipeIngredients) {
      map.set(String(ing._id), extractIngredientPer100gProfile(ing, availableRecipeIngredients));
    }
    return map;
  }, [availableRecipeIngredients]);

  const liveDishModalComputed = useMemo(
    () => computeExactDishNutritionFromRecipe(newDishForm.ingredients || [], availableRecipeIngredients),
    [newDishForm.ingredients, availableRecipeIngredients]
  );

  const filteredManagedIngredients = useMemo(() => {
    const q = ingManagerSearch.trim().toLocaleLowerCase('vi-VN');
    return ingredients
      .filter((ing) => !ing.isSystemStandard)
      .filter((ing) => !q || cleanFoodLabel(ing.name).toLocaleLowerCase('vi-VN').includes(q));
  }, [ingredients, ingManagerSearch]);
  const managedIngredientsPagination = paginate(filteredManagedIngredients, ingManagerPage);

  const filteredArchivedMenus = useMemo(
    () =>
      allMenusHistory.filter((menu) => {
        if (menuArchiveClassId && String(menu.classroomId) !== String(menuArchiveClassId)) return false;
        if (menuArchiveStatus === 'published') return menu.status === 'published';
        if (menuArchiveStatus === 'archived') return menu.status === 'archived';
        if (menuArchiveStatus === 'pending') return ['draft', 'pending_approval'].includes(menu.status);
        return true;
      }),
    [allMenusHistory, menuArchiveClassId, menuArchiveStatus]
  );
  const menuArchivePagination = paginate(filteredArchivedMenus, menuArchivePage);

  const equipmentPagination = paginate(equipments, equipmentPage);
  const equipmentRequests = useMemo(
    () => kitchenRequests.filter((r) => ['equipment_new', 'equipment_repair', 'ingredient_purchase', 'cleaning_supplies'].includes(r.requestType)),
    [kitchenRequests]
  );
  const equipmentRequestPagination = paginate(equipmentRequests, equipmentRequestPage);

  const exportTransactions = useMemo(
    () => inventoryTransactions.filter((item) => item.type === 'export'),
    [inventoryTransactions]
  );
  const selectedReturnExport = exportTransactions.find(
    (item) => item._id === returnFoodForm.sourceExportTransactionId
  );
  const returnableLots = (selectedReturnExport?.lotAllocations || [])
    .map((allocation) => {
      const returnedQuantity = inventoryTransactions
        .filter(
          (item) =>
            item.type === 'return' &&
            item.sourceExportTransactionId === selectedReturnExport._id &&
            item.sourceInventoryId === allocation.inventoryId
        )
        .reduce((total, item) => total + Number(item.quantity || 0), 0);
      return { ...allocation, remainingQuantity: Number(allocation.quantity || 0) - returnedQuantity };
    })
    .filter((allocation) => allocation.remainingQuantity > 0);

  // Cấu hình danh sách Tab đúng thẩm quyền từng vai trò — ẩn triệt để các tab kho/nhà cung cấp không thuộc vai trò
  const roleTabs = useMemo(() => {
    if (isParent) {
      return [{ key: 'menus', label: 'Thực đơn Tuần', icon: 'utensils' }];
    }
    if (isRegularTeacher) {
      return [
        { key: 'menus', label: 'Thực đơn Tuần', icon: 'utensils' },
        { key: 'servings', label: 'Xác nhận Suất ăn', icon: 'attendance' }
      ];
    }
    if (isKitchenHelper) {
      return [
        { key: 'menus', label: 'Thực đơn Tuần', icon: 'utensils' },
        { key: 'samples', label: 'Lưu mẫu 24h', icon: 'shield' },
        { key: 'servings', label: 'Chia khay & Suất ăn', icon: 'attendance' }
      ];
    }
    if (isAccountant) {
      return [
        {
          key: 'inventory',
          label: 'Kho & Hạn dùng',
          icon: 'grid',
          badge: criticalInventoryCount > 0 ? criticalInventoryCount : null
        },
        { key: 'suppliers', label: 'Đối tác VSATTP', icon: 'shieldCheck' },
        { key: 'menuArchive', label: 'Đề xuất Bếp', icon: 'clipboard' }
      ];
    }
    if (isSupervisor) {
      return [
        {
          key: 'menus',
          label: 'Thực đơn Tuần',
          icon: 'check',
          badge: pendingWeekMenus.length > 0 ? pendingWeekMenus.length : null
        },
        { key: 'samples', label: 'Lưu mẫu 24h', icon: 'shield' },
        { key: 'menuArchive', label: 'Lưu trữ & Suất ăn', icon: 'calendar' }
      ];
    }
    if (isVicePrincipalUser) {
      return [
        {
          key: 'menus',
          label: 'Thực đơn Tuần',
          icon: 'check',
          badge: pendingWeekMenus.length > 0 ? pendingWeekMenus.length : null
        },
        { key: 'dishes', label: 'Thư viện Món ăn', icon: 'menu' },
        { key: 'samples', label: 'Lưu mẫu 24h', icon: 'shield' },
        { key: 'menuArchive', label: 'Lưu trữ & Suất ăn', icon: 'calendar' }
      ];
    }
    if (isExecutiveOrSupervisor) {
      return [
        {
          key: 'menus',
          label: 'Thực đơn Tuần',
          icon: 'check',
          badge: pendingWeekMenus.length > 0 ? pendingWeekMenus.length : null
        },
        { key: 'dishes', label: 'Thư viện Món ăn', icon: 'menu' },
        { key: 'samples', label: 'Lưu mẫu 24h', icon: 'shield' },
        {
          key: 'inventory',
          label: 'Kho & Hạn dùng',
          icon: 'grid',
          badge: criticalInventoryCount > 0 ? criticalInventoryCount : null
        },
        { key: 'suppliers', label: 'Đối tác VSATTP', icon: 'shieldCheck' },
        { key: 'menuArchive', label: 'Lưu trữ & Suất ăn', icon: 'calendar' }
      ];
    }
    return [
      {
        key: 'menus',
        label: 'Thực đơn Tuần',
        icon: 'utensils',
        badge: pendingWeekMenus.length > 0 ? pendingWeekMenus.length : null
      },
      { key: 'dishes', label: 'Thư viện Món ăn', icon: 'menu' },
      { key: 'samples', label: 'Lưu mẫu 24h', icon: 'shield' },
      {
        key: 'inventory',
        label: 'Kho & Hạn dùng',
        icon: 'grid',
        badge: criticalInventoryCount > 0 ? criticalInventoryCount : null
      },
      { key: 'suppliers', label: 'Đối tác VSATTP', icon: 'shieldCheck' },
      { key: 'menuArchive', label: 'Lưu trữ & Suất ăn', icon: 'calendar' }
    ];
  }, [isParent, isRegularTeacher, isKitchenHelper, isAccountant, isSupervisor, isVicePrincipalUser, isExecutiveOrSupervisor, pendingWeekMenus.length, criticalInventoryCount]);

  // Mở Modal Lập Thực đơn Tuần Chung (mặc định gợi ý Tuần tới nếu đang chuẩn bị trước, hoặc tuần đang chọn)
  const openNewMenuModal = async (presetStartDate) => {
    const targetStart = presetStartDate || (currentMenu ? nextMonday : selectedWeekStart);
    try {
      const [dishResponse, tplResponse, overviewRes, recentMenusRes] = await Promise.all([
        getDishes(),
        getMenuTemplates().catch(() => ({ data: { data: [] } })),
        getSchoolAllergiesOverview().catch(() => ({ data: { data: null } })),
        getWeeklyMenus(selectedClassId ? { classroomId: selectedClassId } : {})
      ]);
      const dishList = dishResponse.data?.data || [];
      const recentMenus = (recentMenusRes.data?.data || []).sort(
        (a, b) => new Date(b.startDate) - new Date(a.startDate)
      );
      setDishes(dishList);
      setMenuTemplates(tplResponse.data?.data || []);
      if (overviewRes.data?.data) {
        setSchoolAllergies(overviewRes.data.data);
      }
      setTemplateMenuForBuilder(recentMenus[0] || null);
      setNewMenuForm({
        ...createBlankMenu(selectedClassId || classrooms[0]?._id || '', targetStart),
        _builderSessionKey: `new-${Date.now()}`
      });
      setShowNewMenuModal(true);
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể tải danh mục món ăn.');
    }
  };

  // Mở Modal Sửa trọn vẹn cả 5 ngày của Thực đơn Tuần hiện tại (thay vì phải sửa lẻ từng ngày)
  const openEditFullWeekModal = async () => {
    if (!currentMenu) return;
    try {
      const [dishResponse, tplResponse, overviewRes] = await Promise.all([
        getDishes(),
        getMenuTemplates().catch(() => ({ data: { data: [] } })),
        getSchoolAllergiesOverview().catch(() => ({ data: { data: null } }))
      ]);
      setDishes(dishResponse.data?.data || []);
      setMenuTemplates(tplResponse.data?.data || []);
      if (overviewRes.data?.data) {
        setSchoolAllergies(overviewRes.data.data);
      }
      const startIso = currentMenu.startDate
        ? getMonday(String(currentMenu.startDate).slice(0, 10))
        : selectedWeekStart;
      const isByClassEdit = !isRegularTeacher && !isParent && menuDisplayMode === 'by_class';
      setNewMenuForm({
        classroomId: String(currentMenu.classroomId?._id || currentMenu.classroomId || selectedClassId || ''),
        startDate: startIso,
        dietaryType: currentMenu.dietaryType || 'standard',
        menuScope: isByClassEdit ? 'single_class' : (currentMenu.menuScope || 'school_wide'),
        mealScheduleMode: currentMenu.mealScheduleMode || 'full_boarding_breakfast',
        sourceTemplateId: currentMenu.sourceTemplateId || null,
        sourceTemplateName: currentMenu.sourceTemplateName || '',
        initialSubstitutions: currentMenu.allergySubstitutions || [],
        days: mapExistingDaysToForm(currentMenu.days || []),
        _builderSessionKey: `edit-${currentMenu._id}-${Date.now()}`
      });
      setShowNewMenuModal(true);
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể mở chỉnh sửa thực đơn tuần.');
    }
  };

  const changeMenuClassroom = async (classroomId) => {
    try {
      const response = classroomId
        ? await getClassroomDietaryAlerts(classroomId)
        : { data: { data: [], blockedAllergens: [] } };
      setClassroomDietaryAlerts(response.data?.data || []);
      setClassroomBlockedAllergens(response.data?.blockedAllergens || []);
      setNewMenuForm((prev) => ({ ...prev, classroomId }));
    } catch (err) {
      setClassroomDietaryAlerts([]);
      setClassroomBlockedAllergens([]);
      showFeedback('error', err.response?.data?.message || 'Không thể tải cảnh báo dị ứng của lớp.');
    }
  };

  const handleCopyTemplateIntoBuilder = () => {
    if (!templateMenuForBuilder?.days?.length) return;
    setNewMenuForm((prev) => ({
      ...prev,
      days: mapExistingDaysToForm(templateMenuForBuilder.days)
    }));
    showFeedback('success', 'Đã nạp các món từ thực đơn tuần gần nhất để chỉnh sửa nhanh.');
  };

  // Lưu thực đơn tuần (hỗ trợ lưu nháp linh hoạt kể cả khi chưa đủ 5 ngày, hoặc kiểm tra đủ 5 ngày khi Gửi trình duyệt ngay)
  const handleSubmitWeekMenu = async ({
    applyAllClasses = true,
    campus,
    menuScope = 'school_wide',
    mealScheduleMode = 'full_boarding_breakfast',
    allergySubstitutions = [],
    sourceTemplateId = null,
    sourceTemplateName = '',
    autoSubmit = false
  }) => {
    if (submitting) return '';
    const dishLookup = new Map(dishes.map((d) => [String(d._id), d]));
    if (autoSubmit) {
      const incompleteDays = newMenuForm.days
        .filter((day) => !isWeeklyDayCompleteForMode(day, mealScheduleMode, dishLookup))
        .map((day) => MENU_DAYS.find((entry) => entry.key === day.dayOfWeek)?.label || day.dayOfWeek);

      if (incompleteDays.length > 0) {
        const msg = `Để gửi trình duyệt ngay, vui lòng hoàn thiện đủ bữa cho: ${incompleteDays.join(', ')}.`;
        showFeedback('error', msg);
        return msg;
      }
    }
    if (!applyAllClasses && !newMenuForm.classroomId) {
      const msg = 'Vui lòng chọn lớp áp dụng thực đơn.';
      showFeedback('error', msg);
      return msg;
    }

    setSubmitting(true);
    try {
      const res = await createBulkMenus({
        startDate: newMenuForm.startDate,
        dietaryType: newMenuForm.dietaryType,
        days: newMenuForm.days,
        applyToAll: applyAllClasses,
        campus,
        menuScope,
        mealScheduleMode,
        classroomIds: applyAllClasses ? undefined : [newMenuForm.classroomId],
        allergySubstitutions,
        sourceTemplateId,
        sourceTemplateName,
        overwriteDrafts: true,
        autoSubmit
      });
      showFeedback('success', res.data?.message || 'Đã lưu Thực đơn Chung thành công.');
      setShowNewMenuModal(false);
      setSelectedWeekStart(newMenuForm.startDate);
      await loadTabData();
      return '';
    } catch (err) {
      const errMsg = err.response?.data?.message || 'Không thể lưu thực đơn tuần.';
      showFeedback('error', errMsg);
      return errMsg;
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewLateCancellation = async (cancelId, decision) => {
    if (reviewingCancelId) return;
    const isApprove = decision === 'approved';
    const confirmed = await confirmAction({
      title: isApprove ? 'Xác nhận duyệt cắt suất muộn' : 'Xác nhận từ chối cắt suất muộn',
      message: isApprove
        ? 'Phê duyệt ngoại lệ phiếu báo cắt suất muộn này và giảm số suất nấu tương ứng trong ngày?'
        : 'Từ chối phiếu báo cắt suất muộn này (giữ nguyên số suất nấu đã chốt của Bếp)?',
      confirmText: isApprove ? 'Duyệt cắt suất' : 'Từ chối phiếu',
      tone: isApprove ? 'info' : 'warning'
    });
    if (!confirmed) return;
    setReviewingCancelId(cancelId);
    try {
      const res = await reviewMealCancellation(cancelId, {
        status: decision,
        reviewNote:
          decision === 'approved'
            ? 'Ban Giám hiệu phê duyệt ngoại lệ giảm suất nấu'
            : 'Đã quá giờ chốt đơn thực phẩm tươi của Bếp'
      });
      showFeedback('success', res.data?.message || 'Đã xử lý phiếu báo cắt suất.');
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể xử lý phiếu báo cắt suất muộn.');
    } finally {
      setReviewingCancelId('');
    }
  };

  // Mở sửa nhanh 1 ngày
  const openDailyMenuEditor = async (dayIndex) => {
    if (!currentMenu?.days?.[dayIndex]) return;
    try {
      const [dishResponse, alertsResponse] = await Promise.all([
        getDishes(),
        getClassroomDietaryAlerts(currentMenu.classroomId)
      ]);
      setDishes(dishResponse.data?.data || []);
      setClassroomDietaryAlerts(alertsResponse.data?.data || []);
      setClassroomBlockedAllergens(alertsResponse.data?.blockedAllergens || []);
      setEditingDayIndex(dayIndex);
      setDailyMenuForm(JSON.parse(JSON.stringify(currentMenu.days[dayIndex])));
      setShowEditDayModal(true);
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể mở chỉnh sửa món trong ngày.');
    }
  };

  const updateDailyMenuMeal = (mealKey, dishIds) => {
    setDailyMenuForm((day) => {
      if (!day) return day;
      if (mealKey.startsWith('lunch.')) {
        const lunchKey = mealKey.split('.')[1];
        return {
          ...day,
          totalCalories: 0,
          totalProtein: 0,
          totalFat: 0,
          totalCarbs: 0,
          lunch: { ...day.lunch, [lunchKey]: dishIds.map((dishId) => ({ dishId })) }
        };
      }
      return {
        ...day,
        totalCalories: 0,
        totalProtein: 0,
        totalFat: 0,
        totalCarbs: 0,
        [mealKey]: { items: dishIds.map((dishId) => ({ dishId })) }
      };
    });
  };

  const handleSaveDailyMenu = async (e) => {
    e.preventDefault();
    if (!currentMenu || editingDayIndex === null || !dailyMenuForm || submitting) return;
    setSubmitting(true);
    try {
      const days = (currentMenu.days || []).map((day, idx) => (idx === editingDayIndex ? dailyMenuForm : day));
      const isSharedView = !isRegularTeacher && !isParent && menuDisplayMode === 'shared';
      const res = await updateMenu(currentMenu._id, {
        days,
        syncSharedGroup: isSharedView,
        detachFromSharedGroup: !isSharedView && Boolean(currentMenu.sharedGroupKey),
        allergySubstitutions: currentMenu.allergySubstitutions || []
      });
      setShowEditDayModal(false);
      setDailyMenuForm(null);
      showFeedback('success', res.data?.message || 'Đã cập nhật món ăn cho ngày đã chọn.');
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể lưu cập nhật ngày này.');
    } finally {
      setSubmitting(false);
    }
  };

  // Xử lý trình duyệt / phê duyệt / lưu trữ (hỗ trợ duyệt 1 chạm toàn bộ nhóm Thực đơn Chung qua 1 request gộp)
  const handleMenuWorkflow = async (action, overrideApproveNote = null) => {
    if (!currentMenu || workflowBusyAction) return;
    if (action === 'return') {
      setReturnReasonText('');
      setReturnMenuModalOpen(true);
      return;
    }
    if (action === 'approve' && overrideApproveNote === null) {
      setApproveNoteText('');
      setApproveMenuModalOpen(true);
      return;
    }
    const cleanApproveNote = String(overrideApproveNote || '').trim();
    if (action === 'archive') {
      const scopeHint =
        !isRegularTeacher && !isParent && menuDisplayMode === 'shared' && activeSharedGroup?.menus?.length > 1
          ? `toàn bộ nhóm Thực đơn Chung (${activeSharedGroup.menus.length} lớp)`
          : 'thực đơn này';
      const accepted = (await confirmAction(
        `Xác nhận đưa ${scopeHint} vào Lưu trữ?\n\nLưu ý: Sau khi lưu trữ, thực đơn sẽ ngưng hiển thị trên Bảng Bếp và Cổng Phụ huynh (bạn có thể lập thực đơn mới thay thế cho tuần này nếu cần).`
      ));
      if (!accepted) return;
    }
    setWorkflowBusyAction(action);
    try {
      const isSharedView = !isRegularTeacher && !isParent && menuDisplayMode === 'shared' && activeSharedGroup;
      if (isSharedView && activeSharedGroup.menus.length > 1) {
        const targetMenus = activeSharedGroup.menus.filter((m) =>
          action === 'submit'
            ? m.status === 'draft'
            : action === 'approve'
              ? m.status === 'pending_approval'
              : m.status === 'published'
        );
        const primary = targetMenus[0] || currentMenu;
        if (primary.sharedGroupKey) {
          if (action === 'submit') await submitMenuForApproval(primary._id, { syncSharedGroup: true });
          if (action === 'approve') await approveMenu(primary._id, { note: cleanApproveNote, syncSharedGroup: true });
          if (action === 'archive') await archiveMenu(primary._id, { syncSharedGroup: true });
        } else {
          await Promise.all(
            targetMenus.map((m) => {
              if (action === 'submit') return submitMenuForApproval(m._id, { syncSharedGroup: false });
              if (action === 'approve') return approveMenu(m._id, { note: cleanApproveNote, syncSharedGroup: false });
              return archiveMenu(m._id, { syncSharedGroup: false });
            })
          );
        }
        const ok = targetMenus.length || 1;
        showFeedback(
          'success',
          action === 'approve'
            ? `Đã phê duyệt & công bố Thực đơn Chung cho ${ok} lớp (đã gửi thông báo & cảnh báo dị ứng tới các lớp liên quan).`
            : action === 'submit'
              ? `Đã gửi Thực đơn Chung (${ok} lớp) trình Ban Giám hiệu / Tổng phụ trách phê duyệt.`
              : `Đã lưu trữ Thực đơn Chung (${ok} lớp).`
        );
      } else {
        let response;
        if (action === 'submit') response = await submitMenuForApproval(currentMenu._id, { syncSharedGroup: false });
        if (action === 'approve') response = await approveMenu(currentMenu._id, { note: cleanApproveNote, syncSharedGroup: false });
        if (action === 'archive') response = await archiveMenu(currentMenu._id, { syncSharedGroup: false });
        showFeedback('success', response?.data?.message || 'Đã cập nhật trạng thái thực đơn.');
      }
      if (action === 'approve') {
        setApproveMenuModalOpen(false);
        setApproveNoteText('');
      }
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể cập nhật trạng thái thực đơn.');
    } finally {
      setWorkflowBusyAction('');
    }
  };

  const handleConfirmReturnMenu = async (e) => {
    e.preventDefault();
    if (!currentMenu || !returnReasonText.trim() || workflowBusyAction) return;
    setWorkflowBusyAction('return');
    try {
      const isSharedView = !isRegularTeacher && !isParent && menuDisplayMode === 'shared' && activeSharedGroup;
      if (isSharedView && activeSharedGroup.menus.length > 1) {
        const targets = activeSharedGroup.menus.filter((m) => m.status === 'pending_approval');
        const primary = targets[0] || currentMenu;
        if (primary.sharedGroupKey) {
          await returnMenuForRevision(primary._id, { reason: returnReasonText.trim(), syncSharedGroup: true });
        } else {
          await Promise.all(
            targets.map((m) => returnMenuForRevision(m._id, { reason: returnReasonText.trim(), syncSharedGroup: false }))
          );
        }
        showFeedback('success', `Đã trả Thực đơn Chung (${targets.length || 1} lớp) về bộ phận Bếp để chỉnh sửa.`);
      } else {
        const res = await returnMenuForRevision(currentMenu._id, {
          reason: returnReasonText.trim(),
          syncSharedGroup: false
        });
        showFeedback('success', res.data?.message || 'Đã trả thực đơn về bộ phận Bếp để chỉnh sửa.');
      }
      setReturnMenuModalOpen(false);
      setReturnReasonText('');
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể trả thực đơn chỉnh sửa.');
    } finally {
      setWorkflowBusyAction('');
    }
  };

  // Bắn cảnh báo nguyên liệu sắp hết / hết kho & Tạo phiếu đề xuất nhập bổ sung khẩn gửi Hiệu trưởng, Kế toán, Admin
  const handleReportUrgentShortage = async (singleIngredientId = null) => {
    if (reportingShortage) return;
    const matchedIng = singleIngredientId
      ? stockLevels.find((x) => String(x.ingredientId) === String(singleIngredientId)) ||
        ingredients.find((x) => String(x._id) === String(singleIngredientId))
      : null;
    const scopeText = matchedIng
      ? `mặt hàng "${cleanFoodLabel(matchedIng.name)}"`
      : 'toàn bộ mặt hàng sắp hết / cạn kho';
    const confirmed = await confirmAction({
      title: 'Xác nhận báo nhập thực phẩm khẩn',
      message: `Gửi cảnh báo tồn kho và tự động lập phiếu đề xuất nhập bổ sung khẩn cho ${scopeText} tới Hiệu trưởng, Kế toán và Quản trị trường?`,
      confirmText: 'Gửi báo nhập khẩn',
      tone: 'warning'
    });
    if (!confirmed) return;
    setReportingShortage(true);
    try {
      const payload = singleIngredientId
        ? { ingredientIds: [singleIngredientId], createPurchaseRequest: true }
        : { createPurchaseRequest: true };
      const res = await reportInventoryShortage(payload);
      showFeedback('success', res.data?.message || 'Đã gửi cảnh báo & đề xuất nhập kho tới Hiệu trưởng, Kế toán và Quản trị trường.');
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể gửi cảnh báo tồn kho lúc này.');
    } finally {
      setReportingShortage(false);
    }
  };

  // Phê duyệt đồng loạt tất cả các lớp đang chờ duyệt trong tuần (gom theo sharedGroupKey tránh N+1 HTTP)
  const handleApproveAllPendingInWeek = async () => {
    if (!pendingWeekMenus.length || workflowBusyAction) return;
    const confirmed = await confirmAction(
      `Xác nhận phê duyệt và công bố đồng loạt ${pendingWeekMenus.length} thực đơn đang chờ duyệt trong tuần?\n\nTác động:\n• Thực đơn sẽ chuyển sang trạng thái Đã công bố.\n• Hệ thống tự động gửi thông báo xuống bộ phận Bếp, Giáo viên lớp và Phụ huynh.`
    );
    if (!confirmed) return;
    setWorkflowBusyAction('approve_all');
    let okCount = 0;
    let failCount = 0;
    try {
      const seenSharedKeys = new Set();
      const batchTargets = [];
      for (const menu of pendingWeekMenus) {
        if (menu.sharedGroupKey) {
          if (seenSharedKeys.has(menu.sharedGroupKey)) continue;
          seenSharedKeys.add(menu.sharedGroupKey);
          const groupCount = pendingWeekMenus.filter((m) => m.sharedGroupKey === menu.sharedGroupKey).length;
          batchTargets.push({ menu, syncSharedGroup: true, count: groupCount });
        } else {
          batchTargets.push({ menu, syncSharedGroup: false, count: 1 });
        }
      }
      const results = await Promise.allSettled(
        batchTargets.map(({ menu, syncSharedGroup }) => approveMenu(menu._id, { syncSharedGroup }))
      );
      results.forEach((r, idx) => {
        if (r.status === 'fulfilled') okCount += batchTargets[idx].count;
        else failCount += batchTargets[idx].count;
      });
      if (okCount > 0) {
        showFeedback(
          'success',
          `Đã phê duyệt & công bố ${okCount} thực đơn lớp (đã gửi thông báo đến Bếp, Giáo viên & Phụ huynh)${
            failCount > 0 ? `. Có ${failCount} lớp chưa duyệt được (cảnh báo dị ứng hoặc lưu ý dinh dưỡng cần giải trình — duyệt từng thực đơn).` : '.'
          }`
        );
      } else {
        showFeedback('error', 'Không thể phê duyệt đồng loạt do vướng cảnh báo dị ứng, lưu ý dinh dưỡng cần giải trình hoặc quyền tự duyệt.');
      }
      await loadTabData();
    } finally {
      setWorkflowBusyAction('');
    }
  };

  // Sao chép thực đơn từ Kho lưu trữ sang Tuần tới
  const handleCloneArchivedToNextWeek = async (sourceMenu) => {
    if (!sourceMenu || submitting) return;
    setSubmitting(true);
    try {
      const res = await cloneMenu({
        sourceMenuId: sourceMenu._id,
        targetClassroomId: sourceMenu.classroomId,
        targetStartDate: nextMonday,
        targetEndDate: addCalendarDays(nextMonday, 4)
      });
      showFeedback(
        'success',
        res.data?.message || `Đã sao chép thực đơn lớp ${sourceMenu.className} sang Tuần tới (${formatShortDateVN(nextMonday)}).`
      );
      setSelectedClassId(String(sourceMenu.classroomId));
      setSelectedWeekStart(nextMonday);
      switchTab('menus');
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Lớp này đã có thực đơn ở Tuần tới hoặc không thể sao chép.');
    } finally {
      setSubmitting(false);
    }
  };

  // CRUD Món ăn (Tạo riêng của trường, Nhân bản từ Kho Chuẩn Hoa Nắng hoặc Sửa)
  const handleCreateDish = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (!String(newDishForm.name || '').trim()) {
      showFeedback('error', 'Vui lòng nhập tên món ăn.');
      return;
    }
    if (newDishForm.nutritionSourceMode === 'auto_from_ingredients' && newDishForm.ingredients.length === 0) {
      showFeedback(
        'error',
        'Vui lòng thêm ít nhất 1 nguyên liệu định lượng hoặc chuyển sang chế độ "Nhập / chỉnh tay Kcal – P – L – G".'
      );
      return;
    }
    if (
      newDishForm.ingredients.some(
        (item) => !item.ingredientId || !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0 || !item.unit
      )
    ) {
      showFeedback('error', 'Vui lòng chọn rõ nguyên liệu và nhập định lượng lớn hơn 0 cho từng dòng.');
      return;
    }
    const isAuto = newDishForm.nutritionSourceMode === 'auto_from_ingredients' && liveDishModalComputed.hasValidRows;
    const mergedAllergens = isAuto
      ? [...new Set([...(newDishForm.allergens || []), ...(liveDishModalComputed.allergens || [])])]
      : newDishForm.allergens || [];
    const payload = {
      ...newDishForm,
      name: String(newDishForm.name || '').trim(),
      allergens: mergedAllergens,
      calories: isAuto ? liveDishModalComputed.calories : round1(Number(newDishForm.calories) || 0),
      protein: isAuto ? liveDishModalComputed.protein : round1(Number(newDishForm.protein) || 0),
      fat: isAuto ? liveDishModalComputed.fat : round1(Number(newDishForm.fat) || 0),
      carbs: isAuto ? liveDishModalComputed.carbs : round1(Number(newDishForm.carbs) || 0),
      ...(isAuto
        ? {
            fiber: liveDishModalComputed.fiber,
            calciumMg: liveDishModalComputed.calciumMg,
            ironMg: liveDishModalComputed.ironMg,
            zincMg: liveDishModalComputed.zincMg,
            vitaminAMcg: liveDishModalComputed.vitaminAMcg,
            vitaminCMg: liveDishModalComputed.vitaminCMg,
            vitaminDMcg: liveDishModalComputed.vitaminDMcg,
            sodiumMg: liveDishModalComputed.sodiumMg,
            micronutrients: liveDishModalComputed.micronutrients
          }
        : {}),
      servingSizeGram: isAuto
        ? liveDishModalComputed.servingSizeGram
        : Math.max(10, round1(Number(newDishForm.servingSizeGram) || 150))
    };
    setSubmitting(true);
    try {
      if (cloningDishSourceId) {
        const res = await cloneDishToSchool(cloningDishSourceId, payload);
        showFeedback('success', res.data?.message || 'Đã nhân bản thành món riêng của trường.');
      } else if (editingDishId) {
        await updateDish(editingDishId, payload);
        showFeedback('success', 'Đã cập nhật món ăn riêng của trường.');
      } else {
        await createDish(payload);
        showFeedback('success', 'Đã thêm món ăn mới vào danh mục riêng của trường.');
      }
      setShowNewDishModal(false);
      setEditingDishId(null);
      setCloningDishSourceId(null);
      setNewDishForm(createEmptyDishForm());
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể lưu món ăn.');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditDishModal = (dish) => {
    setCloningDishSourceId(null);
    setEditingDishId(dish._id);
    setRecipeIngFilter('');
    setNewDishForm({
      name: dish.name || '',
      category: dish.category || 'main_course',
      nutritionSourceMode: dish.nutritionSourceMode || (dish.ingredients?.length ? 'auto_from_ingredients' : 'manual'),
      calories: Number(dish.calories) || 0,
      protein: Number(dish.protein) || 0,
      fat: Number(dish.fat) || 0,
      carbs: Number(dish.carbs) || 0,
      servingSizeGram: Number(dish.servingSizeGram) || 150,
      nutritionQualityNote: dish.nutritionQualityNote || '',
      recipe: dish.recipe || '',
      allergens: dish.allergens || [],
      ingredients: normalizeDishIngredientsForEditor(dish.ingredients || [], availableRecipeIngredients)
    });
    setShowNewDishModal(true);
  };

  const openCloneDishModal = (dish) => {
    setEditingDishId(null);
    setCloningDishSourceId(dish._id);
    setRecipeIngFilter('');
    setNewDishForm({
      name: `${cleanFoodLabel(dish.name)} (Riêng của trường)`,
      category: dish.category || 'main_course',
      nutritionSourceMode: dish.nutritionSourceMode || (dish.ingredients?.length ? 'auto_from_ingredients' : 'manual'),
      calories: Number(dish.calories) || 0,
      protein: Number(dish.protein) || 0,
      fat: Number(dish.fat) || 0,
      carbs: Number(dish.carbs) || 0,
      servingSizeGram: Number(dish.servingSizeGram) || 150,
      nutritionQualityNote: dish.nutritionQualityNote || '',
      recipe: dish.recipe || '',
      allergens: dish.allergens || [],
      ingredients: normalizeDishIngredientsForEditor(dish.ingredients || [], availableRecipeIngredients)
    });
    setShowNewDishModal(true);
  };

  const handleDeleteDish = async (dish) => {
    if (submitting) return;
    const confirmed = (await confirmAction(
      `Xác nhận xóa món "${dish.name}" khỏi danh mục?\n\nLưu ý: Nếu món ăn đã từng sử dụng trong thực đơn hoặc khay thay thế dị ứng, hệ thống sẽ tự động chuyển sang "Ngừng sử dụng" để bảo toàn lịch sử đối soát.`
    ));
    if (!confirmed) return;
    setSubmitting(true);
    try {
      const response = await deleteDish(dish._id);
      const isDeactivated = response.data?.action === 'deactivated';
      showFeedback(
        isDeactivated ? 'warning' : 'success',
        response.data?.message || (isDeactivated ? 'Đã chuyển món ăn sang Ngừng sử dụng.' : 'Đã xóa món ăn.')
      );
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể xóa món ăn lúc này.');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedImportIngredient = useMemo(
    () => availableRecipeIngredients.find((ing) => String(ing._id) === String(importStockForm.ingredientId)) || null,
    [availableRecipeIngredients, importStockForm.ingredientId]
  );

  const selectedImportPolicy = useMemo(
    () =>
      selectedImportIngredient
        ? inferClientIngredientStoragePolicy(
            selectedImportIngredient,
            importStockForm.storageMode === 'frozen' ? 'frozen' : ''
          )
        : null,
    [selectedImportIngredient, importStockForm.storageMode]
  );

  const selectedImportRequiresVsattp = useMemo(
    () => isHighRiskVsattpIngredient(selectedImportIngredient, selectedImportPolicy),
    [selectedImportIngredient, selectedImportPolicy]
  );

  const eligibleVsattpSuppliersCount = useMemo(
    () => suppliers.filter((s) => s.vsattpCompliance?.isEligibleForImport !== false).length,
    [suppliers]
  );

  const openImportModalForIngredient = (ingredientId = '') => {
    const foundIng = ingredientId
      ? availableRecipeIngredients.find((ing) => String(ing._id) === String(ingredientId))
      : null;
    const policy = foundIng ? inferClientIngredientStoragePolicy(foundIng) : null;
    const matchedSupplier = suppliers.find(
      (s) =>
        s.vsattpCompliance?.isEligibleForImport !== false &&
        (!foundIng?.category || (s.categories || []).includes(foundIng.category))
    );
    setImportStockForm({
      ingredientId: ingredientId ? String(ingredientId) : '',
      supplierId: matchedSupplier?._id || '',
      supplierName: matchedSupplier?.name || '',
      quantity: '',
      costPerUnit: foundIng?.standardPrice || '',
      expiryDate: policy ? computeSuggestedExpiryYmd(policy.maxStorageDays) : computeSuggestedExpiryYmd(7),
      storageMode: 'standard',
      storageLocation: policy?.defaultLocation || 'Kho mát thực phẩm tươi (0–4°C)',
      customStorageLocation: '',
      enforceRegulationCap: true
    });
    setShowImportStockModal(true);
  };

  const handleImportStock = async (e) => {
    e.preventDefault();
    if (submitting) return;
    const quantity = Number(importStockForm.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      showFeedback('error', 'Số lượng nhập phải lớn hơn 0.');
      return;
    }
    const cleanSupplierId =
      importStockForm.supplierId && importStockForm.supplierId !== '__manual__'
        ? importStockForm.supplierId
        : undefined;
    if (selectedImportRequiresVsattp && !cleanSupplierId) {
      showFeedback(
        'error',
        `Nhóm thực phẩm tươi sống / rủi ro cao "${cleanFoodLabel(selectedImportIngredient?.name || '')}" bắt buộc chọn Đối tác NCC còn hạn VSATTP (không cho phép nhập NCC lẻ).`
      );
      return;
    }
    if (!cleanSupplierId && !String(importStockForm.supplierName || '').trim()) {
      showFeedback('error', 'Vui lòng chọn Đối tác Nhà cung cấp đạt chuẩn VSATTP hoặc nhập tên đơn vị giao hàng.');
      return;
    }
    const storageLocation =
      importStockForm.storageLocation === 'other'
        ? importStockForm.customStorageLocation.trim()
        : importStockForm.storageLocation;
    if (!storageLocation) {
      showFeedback('error', 'Vui lòng chọn vị trí bảo quản lô hàng.');
      return;
    }
    setSubmitting(true);
    try {
      await importInventoryStock({
        ...importStockForm,
        supplierId: cleanSupplierId,
        storageMode: importStockForm.storageMode === 'frozen' ? 'frozen' : '',
        storageLocation,
        quantity
      });
      showFeedback('success', 'Đã nhập lô nguyên liệu mới vào kho đúng định mức bảo quản ATTP.');
      setShowImportStockModal(false);
      setImportStockForm({
        ingredientId: '',
        supplierId: '',
        supplierName: '',
        quantity: '',
        costPerUnit: '',
        expiryDate: '',
        storageMode: 'standard',
        storageLocation: 'Kho mát thực phẩm tươi (0–4°C)',
        customStorageLocation: '',
        enforceRegulationCap: true
      });
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể nhập kho.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateIngredient = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const response = await createIngredient({
        ...newIngredientForm,
        ...Object.fromEntries(Object.entries(newIngredientNutrition).filter(([, v]) => v !== '' && v !== undefined)),
        minStockAlert: Number(newIngredientForm.minStockAlert) || 0,
        maxStorageDays: newIngredientForm.maxStorageDays ? Number(newIngredientForm.maxStorageDays) : undefined
      });
      const ingredient = response.data?.data;
      if (ingredient) {
        const policy = inferClientIngredientStoragePolicy(ingredient);
        setIngredients((cur) => [...cur, ingredient].sort((a, b) => a.name.localeCompare(b.name, 'vi')));
        setImportStockForm((cur) => ({
          ...cur,
          ingredientId: ingredient._id,
          expiryDate: computeSuggestedExpiryYmd(policy.maxStorageDays),
          storageLocation: policy.defaultLocation
        }));
      }
      setNewIngredientForm({
        name: '',
        category: 'vegetable',
        unit: 'kg',
        minStockAlert: 5,
        storageGroup: '',
        maxStorageDays: '',
        description: ''
      });
      setNewIngredientNutrition({});
      setShowNewIngredientModal(false);
      showFeedback(
        response.data?.undeclaredNutrients?.length ? 'warning' : 'success',
        response.data?.message || `Đã thêm nguyên liệu "${ingredient?.name || ''}".`
      );
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể thêm nguyên liệu.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateIngredient = async (e) => {
    e.preventDefault();
    if (!editingIngredient || submitting) return;
    setSubmitting(true);
    try {
      await updateIngredient(editingIngredient._id, {
        name: editingIngredient.name,
        category: editingIngredient.category,
        unit: editingIngredient.unit,
        minStockAlert: Number(editingIngredient.minStockAlert),
        storageGroup: editingIngredient.storageGroup || undefined,
        maxStorageDays: editingIngredient.maxStorageDays ? Number(editingIngredient.maxStorageDays) : undefined,
        description: editingIngredient.description || ''
      });
      setEditingIngredient(null);
      showFeedback('success', 'Đã cập nhật danh mục nguyên liệu.');
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể cập nhật nguyên liệu.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteIngredient = async (ingredient) => {
    if (submitting) return;
    const confirmed = (await confirmAction(
      `Xác nhận xóa nguyên liệu "${ingredient.name}"?\n\nLưu ý: Nếu nguyên liệu đang có trong công thức món ăn hoặc lịch sử xuất nhập kho, hệ thống sẽ tự động chuyển sang "Ngừng sử dụng" để bảo toàn dữ liệu truy xuất.`
    ));
    if (!confirmed) return;
    setSubmitting(true);
    try {
      const res = await deleteIngredient(ingredient._id);
      const isDeactivated = res.data?.action === 'deactivated';
      showFeedback(
        isDeactivated ? 'warning' : 'success',
        res.data?.message || (isDeactivated ? 'Đã chuyển nguyên liệu sang Ngừng sử dụng.' : 'Đã xóa nguyên liệu.')
      );
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể xóa nguyên liệu lúc này.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportStock = async (e) => {
    e.preventDefault();
    if (submitting) return;
    const confirmed = await confirmAction(
      `Xác nhận xuất kho ${exportStockForm.quantity} đơn vị nguyên liệu cho bếp chế biến?\n\nHệ thống sẽ tự động trừ tồn kho theo quy tắc FEFO (ưu tiên lô cận hạn dùng trước) và ghi nhật ký xuất kho.`
    );
    if (!confirmed) return;
    setSubmitting(true);
    try {
      await exportInventoryStock({
        ...exportStockForm,
        quantity: Number(exportStockForm.quantity),
        classroomId: selectedClassId
      });
      showFeedback('success', 'Đã xuất nguyên liệu cho bếp chế biến (ưu tiên lô cận hạn FEFO).');
      setShowExportStockModal(false);
      setExportStockForm({ ingredientId: '', quantity: '', mealType: 'lunch', reason: 'Xuất chế biến bữa trưa bán trú' });
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể xuất kho.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDisposeLot = async (e) => {
    e.preventDefault();
    if ((!selectedInventoryLot && !bulkDisposeExpiredMode) || submitting) return;
    const confirmed = await confirmAction(
      bulkDisposeExpiredMode
        ? 'Xác nhận lập biên bản TIÊU HỦY TOÀN BỘ các lô thực phẩm đã quá hạn sử dụng?\n\nTác động: Số lượng tồn các lô quá hạn sẽ về 0 và lưu vết biên bản tiêu hủy không thể hoàn tác.'
        : `Xác nhận lập biên bản TIÊU HỦY lô thực phẩm "${selectedInventoryLot?.ingredientId?.name || selectedInventoryLot?.ingredientName || 'đang chọn'}"?\n\nTác động: Lô hàng sẽ bị trừ khỏi tồn kho sử dụng và lưu biên bản tiêu hủy vĩnh viễn.`
    );
    if (!confirmed) return;
    setSubmitting(true);
    try {
      const payload = {
        reason: disposeReason,
        disposalReasonCode: disposeMetaForm.disposalReasonCode,
        disposalMethod: disposeMetaForm.disposalMethod,
        witnessName: disposeMetaForm.witnessName
      };
      if (bulkDisposeExpiredMode) {
        const res = await disposeExpiredInventoryBulk(payload);
        showFeedback('success', res.data?.message || 'Đã lập biên bản tiêu hủy toàn bộ các lô quá hạn.');
      } else {
        const res = await disposeInventoryLot(selectedInventoryLot._id, payload);
        showFeedback('success', res.data?.message || 'Đã lập biên bản tiêu hủy lô thực phẩm.');
      }
      setShowDisposeLotModal(false);
      setSelectedInventoryLot(null);
      setBulkDisposeExpiredMode(false);
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể xử lý tiêu hủy lô hàng.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReturnUnusedFood = async (e) => {
    e.preventDefault();
    if (submitting) return;
    const lot = inventories.find((item) => item._id === returnFoodForm.inventoryId);
    if (!lot) {
      showFeedback('error', 'Vui lòng chọn lô nguyên liệu cần hoàn trả.');
      return;
    }
    const confirmed = await confirmAction(
      `Xác nhận hoàn trả ${returnFoodForm.quantity} đơn vị nguyên liệu chưa sơ chế về kho?\n\nHệ thống sẽ cộng lại tồn kho của lô tương ứng và ghi nhận nhật ký hoàn trả.`
    );
    if (!confirmed) return;
    setSubmitting(true);
    try {
      const returnRes = await returnUnusedFood(lot._id, {
        quantity: Number(returnFoodForm.quantity),
        reason: returnFoodForm.reason,
        rawAndSafe: returnFoodForm.rawAndSafe,
        sourceExportTransactionId: returnFoodForm.sourceExportTransactionId
      });
      // Hàng hoàn kho sát hạn: hiển thị lời nhắc của máy chủ (ưu tiên dùng / cấp đông / lập biên bản hủy)
      showFeedback(
        returnRes.data?.returnAdvisory ? 'warning' : 'success',
        returnRes.data?.message || 'Đã hoàn trả nguyên liệu chưa chế biến về kho.'
      );
      setShowReturnLotModal(false);
      setReturnFoodForm({
        sourceExportTransactionId: '',
        inventoryId: '',
        quantity: '',
        reason: 'Nguyên liệu chưa qua sơ chế, còn nguyên trạng sau ca bếp',
        rawAndSafe: false
      });
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể hoàn trả nguyên liệu.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReconcileLot = async (e) => {
    e.preventDefault();
    if (!selectedInventoryLot || submitting) return;
    setSubmitting(true);
    try {
      await reconcileInventoryLot(selectedInventoryLot._id, {
        actualQuantity: Number(reconcileForm.actualQuantity),
        notes: reconcileForm.notes
      });
      showFeedback('success', 'Đã lưu biên bản kiểm kê và cân bằng tồn kho.');
      setShowReconcileLotModal(false);
      setSelectedInventoryLot(null);
      setReconcileForm({ actualQuantity: '', notes: '' });
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể ghi kiểm kê.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateRequest = async (e) => {
    e.preventDefault();
    if (submitting) return;
    const items = newRequestForm.items
      .filter((item) => item.name.trim())
      .map((item) => ({
        ...item,
        name: item.name.trim(),
        quantity: Number(item.quantity) || 1,
        estimatedCost: Number(item.estimatedCost) || 0
      }));
    if (!items.length) {
      showFeedback('error', 'Vui lòng nhập ít nhất 1 hạng mục đề xuất.');
      return;
    }
    setSubmitting(true);
    try {
      await createKitchenRequest({ ...newRequestForm, items });
      showFeedback('success', 'Đã gửi phiếu đề xuất bếp lên Ban Giám hiệu.');
      setShowNewRequestModal(false);
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể gửi phiếu đề xuất.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveRequest = async (e) => {
    e.preventDefault();
    if (!requestApproval || submitting) return;
    if (requestApproval.status === 'rejected' && !requestApproval.approvalNotes.trim()) {
      showFeedback('error', 'Vui lòng nhập lý do từ chối.');
      return;
    }
    setSubmitting(true);
    try {
      await approveKitchenRequest(requestApproval.request._id, {
        status: requestApproval.status,
        approvalNotes: requestApproval.approvalNotes.trim()
      });
      showFeedback('success', requestApproval.status === 'approved' ? 'Đã phê duyệt đề xuất.' : 'Đã từ chối đề xuất.');
      setRequestApproval(null);
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể cập nhật đề xuất.');
    } finally {
      setSubmitting(false);
    }
  };

  const anyInlineModalOpen = Boolean(
    returnMenuModalOpen ||
      showNewDishModal ||
      showImportStockModal ||
      showExportStockModal ||
      showReturnLotModal ||
      showDisposeLotModal ||
      showReconcileLotModal ||
      showNewIngredientModal ||
      showIngredientManager ||
      showNewRequestModal ||
      requestApproval
  );

  useModalIsolation(
    anyInlineModalOpen,
    () => {
      if (submitting || workflowBusyAction) return;
      if (showNewIngredientModal) setShowNewIngredientModal(false);
      else if (showIngredientManager) {
        setEditingIngredient(null);
        setShowIngredientManager(false);
      } else if (returnMenuModalOpen) setReturnMenuModalOpen(false);
      else if (showNewDishModal) setShowNewDishModal(false);
      else if (showImportStockModal) setShowImportStockModal(false);
      else if (showExportStockModal) setShowExportStockModal(false);
      else if (showReturnLotModal) setShowReturnLotModal(false);
      else if (showDisposeLotModal) setShowDisposeLotModal(false);
      else if (showReconcileLotModal) setShowReconcileLotModal(false);
      else if (showNewRequestModal) setShowNewRequestModal(false);
      else if (requestApproval) setRequestApproval(null);
    },
    submitting || Boolean(workflowBusyAction)
  );

  const pageTitle = isExecutiveOrSupervisor
    ? 'Duyệt Thực đơn, Lưu mẫu 24h & Giám sát Bếp'
    : isParent
      ? 'Thực đơn Bán trú của Bé'
      : isRegularTeacher
        ? 'Thực đơn Tuần & Lưu ý Dị ứng Lớp tôi'
        : 'Bếp ăn Bán trú, Thực đơn Tuần & Lưu mẫu 24h';

  const pageSubtitle = isExecutiveOrSupervisor
    ? 'Phê duyệt thực đơn tuần, giám sát sổ lưu mẫu 24h và kiểm soát kho thực phẩm'
    : isParent
      ? 'Khẩu phần ăn bán trú hàng ngày đã được Ban Giám hiệu phê duyệt'
      : isRegularTeacher
        ? 'Xem thực đơn từng bữa, lưu ý dị ứng của lớp và xác nhận số suất ăn đã nhận'
        : 'Lập thực đơn tuần, lưu mẫu 24h (QĐ 1246/QĐ-BYT), quản lý kho FEFO và đối tác VSATTP';

  return (
    <AppShell
      title={pageTitle}
      subtitle={pageSubtitle}
      actions={
        <div className="classroom-actions">
          {activeTab === 'menus' && canManageMenuContent && (
            <button
              type="button"
              className="button button-primary"
              onClick={() => openNewMenuModal(nextMonday)}
            >
              <Icon name="plus" size={16} />
              Lập thực đơn tuần mới
            </button>
          )}
          {activeTab === 'dishes' && canManageDishes && (
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                setEditingDishId(null);
                setCloningDishSourceId(null);
                setRecipeIngFilter('');
                setNewDishForm(createEmptyDishForm());
                setShowNewDishModal(true);
              }}
            >
              <Icon name="plus" size={16} />
              Thêm món riêng của trường
            </button>
          )}
          {activeTab === 'inventory' && canManageInventory && (
            <button type="button" className="button button-primary" onClick={() => openImportModalForIngredient('')}>
              <Icon name="plus" size={16} />
              Nhập kho thực phẩm
            </button>
          )}
          <button
            type="button"
            className="button button-secondary"
            onClick={() => setLegalModalOpen(true)}
            title={`Tra cứu ${NUTRITION_LEGAL_DOCUMENTS_CLIENT.length} Văn bản quy phạm pháp luật Bộ GD&ĐT, Bộ Y tế & Viện Dinh dưỡng`}
            style={{ borderColor: '#15803D', color: '#14532D', background: '#F0FDF4', fontWeight: 800 }}
          >
            <Icon name="scale" size={16} /> Căn cứ Pháp lý
          </button>
          {activeTab === 'menus' && currentMenu && (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => window.print()}
              title="In bảng thực đơn tuần kèm căn cứ pháp lý để niêm yết bảng tin phụ huynh / hồ sơ thanh tra"
            >
              <Icon name="print" size={16} /> In niêm yết
            </button>
          )}
          <button type="button" className="button button-secondary" onClick={() => void loadTabData()}>
            <Icon name="refresh" size={15} />
            Làm mới
          </button>
        </div>
      }
    >
      <div className="finance-workspace nutrition-module">
        {/* Dải quy trình 3 bước thu gọn 1 dòng tinh tế khi đang ở tab Thực đơn Tuần */}
        {activeTab === 'menus' && (isExecutiveOrSupervisor || canManageMenuContent) && (
          <div className="nt-role-strip">
            <div className="nt-role-steps">
              <strong style={{ fontSize: 12.5, color: '#14532D' }}>Quy trình:</strong>
              <span className={`nt-step-pill ${canManageMenuContent ? 'is-mine' : ''}`}>
                1. Bếp lập trước 1 tuần
              </span>
              <span>→</span>
              <span className={`nt-step-pill ${canApproveMenus ? 'is-mine' : ''}`}>
                2. BGH / Quản lý chuyên môn duyệt
              </span>
              <span>→</span>
              <span className="nt-step-pill">
                3. Tự động báo Bếp · Lớp · Phụ huynh
              </span>
            </div>
            <button
              type="button"
              className="nt-inline-law-btn"
              onClick={() => setLegalModalOpen(true)}
            >
              Xem quy định
            </button>
          </div>
        )}

        {/* Thông báo phản hồi rõ nét (hỗ trợ cả Portal nổi trên Modal khi có hộp thoại đang mở) */}
        {message.text && (
          <div
            className={`nt-feedback-banner ${
              message.type === 'success'
                ? 'is-success'
                : message.type === 'warning'
                  ? 'is-warning'
                  : 'is-error'
            }`}
            role={message.type === 'error' ? 'alert' : 'status'}
          >
            <span>{message.text}</span>
            <button type="button" onClick={() => setMessage({ type: '', text: '' })} aria-label="Đóng thông báo">
              ✕
            </button>
          </div>
        )}
        {message.text &&
          (showNewMenuModal || showEditDayModal || anyInlineModalOpen) &&
          createPortal(
            <div
              className={`nt-feedback-banner nt-feedback-floating ${
                message.type === 'success'
                  ? 'is-success'
                  : message.type === 'warning'
                    ? 'is-warning'
                    : 'is-error'
              }`}
              role={message.type === 'error' ? 'alert' : 'status'}
            >
              <span>{message.text}</span>
              <button type="button" onClick={() => setMessage({ type: '', text: '' })} aria-label="Đóng thông báo">
                ✕
              </button>
            </div>,
            document.body
          )}

        {/* Thanh Tab đồng bộ chuẩn tương phản cao */}
        {roleTabs.length > 1 && (
          <div className="finance-tabs" role="tablist" aria-label="Các mục quản lý bếp ăn và dinh dưỡng">
            {roleTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                data-no-progress="true"
                className={`finance-tab ${activeTab === tab.key ? 'is-active' : ''}`}
                onClick={() => switchTab(tab.key)}
              >
                <Icon name={tab.icon} size={17} />
                <span>{tab.label}</span>
                {tab.badge ? <span className="finance-tab-badge is-warning">{tab.badge}</span> : null}
              </button>
            ))}
          </div>
        )}

        {/* TAB PHỤC VỤ CỦA GIÁO VIÊN LỚP */}
        {activeTab === 'servings' && isRegularTeacher && <MealServingOperationsPanel role="teacher" />}

        {/* TAB SỔ LƯU MẪU 24H CHUẨN PHÁP LUẬT VIỆT NAM (QĐ 1246/QĐ-BYT) */}
        {activeTab === 'samples' && (
          <FoodSampleRegistryPanel canManageSamples={canManageSamples} onFeedback={showFeedback} />
        )}

        {loading && activeTab !== 'samples' && activeTab !== 'servings' && (
          <SkeletonState label="Đang tải dữ liệu bếp ăn & thực đơn..." cards={4} rows={4} />
        )}

        {/* =====================================================================
         * TAB 1: THỰC ĐƠN TUẦN — LẬP TRƯỚC 1 TUẦN & PHÊ DUYỆT ĐỒNG BỘ
         * ===================================================================== */}
        {activeTab === 'menus' && !loading && (
          <div className="nt-stack">
            {!isRegularTeacher && !isParent && (
              <MenuApprovalReminderBanner
                reminders={menuScheduleReminders}
                onSelectWeek={(wk) => setSelectedWeekStart(getMonday(wk))}
              />
            )}
            <section className="nt-week-control-card">
              <div className="nt-week-top-row">
                <div className="nt-week-picker-group">
                  <span>Tuần áp dụng thực đơn</span>
                  <div className="nt-week-buttons">
                    <button
                      type="button"
                      className="finance-filter-pill"
                      onClick={() => setSelectedWeekStart(addCalendarDays(selectedWeekStart, -7))}
                    >
                      ‹ Tuần trước
                    </button>
                    <button
                      type="button"
                      className={`finance-filter-pill ${selectedWeekStart === thisMonday ? 'is-active' : ''}`}
                      onClick={() => setSelectedWeekStart(thisMonday)}
                    >
                      Tuần này
                    </button>
                    <button
                      type="button"
                      className={`finance-filter-pill ${selectedWeekStart === nextMonday ? 'is-active' : ''}`}
                      onClick={() => setSelectedWeekStart(nextMonday)}
                    >
                      {isRegularTeacher || isParent ? 'Tuần tới →' : '★ Tuần tới (Làm trước 1 tuần)'}
                    </button>
                    <input
                      type="date"
                      aria-label="Chọn ngày trong tuần"
                      value={selectedWeekStart}
                      onChange={(e) => {
                        if (e.target.value) setSelectedWeekStart(getMonday(e.target.value));
                      }}
                    />
                    <span className="nt-week-range-badge">
                      Thứ Hai {formatShortDateVN(selectedWeekStart)} – Thứ Sáu{' '}
                      {formatShortDateVN(addCalendarDays(selectedWeekStart, 4))}
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  {canManageMenuContent && (
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => openNewMenuModal(selectedWeekStart)}
                    >
                      <Icon name="plus" size={16} />
                      Lập / Đổi thực đơn tuần
                    </button>
                  )}
                  {canApproveMenus &&
                    pendingWeekMenus.filter(
                      (m) => !isMenuCreatedByUserId(m, currentUserId)
                    ).length > 1 && (
                    <button
                      type="button"
                      className="button button-approve-solid"
                      disabled={Boolean(workflowBusyAction)}
                      onClick={handleApproveAllPendingInWeek}
                    >
                      <Icon name="check" size={16} />
                      {workflowBusyAction === 'approve_all'
                        ? 'Đang duyệt toàn trường...'
                        : `Phê duyệt đồng loạt (${pendingWeekMenus.filter((m) => !isMenuCreatedByUserId(m, currentUserId)).length} lớp chờ duyệt)`}
                    </button>
                  )}
                </div>
              </div>

              {/* Lọc nhanh theo Phân hiệu cho trường nhiều cơ sở */}
              {classrooms.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <CampusFilterBar
                    campuses={[...new Set(classrooms.map((c) => String(c.campus || 'Cơ sở chính').trim()).filter(Boolean))]}
                    selectedCampus={menuCampusFilter}
                    onSelectCampus={(nextCp) => {
                      setMenuCampusFilter(nextCp);
                      if (nextCp !== 'all') {
                        const firstInCampus = classrooms.find(
                          (c) => String(c.campus || 'Cơ sở chính').trim().toLowerCase() === nextCp.toLowerCase()
                        );
                        if (firstInCampus) {
                          setSelectedClassId(firstInCampus._id);
                          setMenuDisplayMode('by_class');
                        }
                      }
                    }}
                    totalCount={classrooms.length}
                    canManageCampuses={sessionRole === 'admin'}
                    compact
                  />
                </div>
              )}

              {/* Chế độ Thực đơn Chung Toàn trường (mặc định cho Hiệu trưởng / Tổng phụ trách / Bếp / Admin) */}
              {!isRegularTeacher && !isParent ? (
                <div className="nt-shared-group-strip">
                  <div className="nt-shared-group-pills">
                    <span className="nt-class-strip-label">Phạm vi hiển thị:</span>
                    <button
                      type="button"
                      className={`finance-filter-pill ${menuDisplayMode === 'shared' ? 'is-active' : ''}`}
                      onClick={() => setMenuDisplayMode('shared')}
                    >
                      ★ Thực đơn Chung ({sharedMenuGroups.length || 1} nhóm · {weekMenus.length}/{classrooms.length} lớp)
                    </button>
                    <button
                      type="button"
                      className={`finance-filter-pill ${menuDisplayMode === 'by_class' ? 'is-active' : ''}`}
                      onClick={() => setMenuDisplayMode('by_class')}
                    >
                      Tra cứu riêng từng lớp ({classrooms.length})
                    </button>
                  </div>

                  {menuDisplayMode === 'shared' && sharedMenuGroups.length > 1 && (
                    <div className="nt-shared-group-pills">
                      {sharedMenuGroups.map((grp, idx) => (
                        <button
                          key={grp.key}
                          type="button"
                          className={`nt-shared-group-btn ${selectedSharedGroupIdx === idx ? 'is-selected' : ''}`}
                          onClick={() => setSelectedSharedGroupIdx(idx)}
                        >
                          <span className={`nt-dot ${grp.representative.status}`} />
                          <span>{grp.label}</span>
                          <small>({grp.menus.length} lớp)</small>
                        </button>
                      ))}
                    </div>
                  )}

                  {menuDisplayMode === 'by_class' && classrooms.length > 0 && (
                    <div className="nt-class-strip" style={{ width: '100%', paddingTop: 10 }}>
                      {classrooms
                        .filter(
                          (cls) =>
                            menuCampusFilter === 'all' ||
                            String(cls.campus || 'Cơ sở chính').trim().toLowerCase() === menuCampusFilter.toLowerCase()
                        )
                        .map((cls) => {
                        const clsMenu = menuByClassroomMap.get(String(cls._id));
                        const statusKey = clsMenu?.status || 'empty';
                        const isSelected = String(cls._id) === String(selectedClassId);
                        return (
                          <button
                            key={cls._id}
                            type="button"
                            className={`nt-class-pill ${isSelected ? 'is-selected' : ''}`}
                            onClick={() => setSelectedClassId(cls._id)}
                          >
                            <span className={`nt-dot ${statusKey}`} aria-hidden="true" />
                            <span>{cls.name}</span>
                            <small style={{ color: '#475569', fontWeight: 700 }}>
                              · {MENU_STATUS_META[statusKey]?.short || 'Chưa lập'}
                            </small>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {menuDisplayMode === 'shared' && activeSharedGroup && (
                    <div style={{ width: '100%', fontSize: 13.5, color: '#334155', marginTop: 4 }}>
                      <strong>Đang áp dụng đồng bộ cho ({activeSharedGroup.classNames.length} lớp):</strong>{' '}
                      {activeSharedGroup.classNames.join(', ')}
                      {classrooms.length > weekMenus.length && (
                        <span style={{ marginLeft: 10, color: '#b45309', fontWeight: 700 }}>
                          · Còn {classrooms.length - weekMenus.length} lớp chưa gán thực đơn tuần này
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ) : classrooms.length > 0 ? (
                <div className="nt-class-strip" role="group" aria-label="Chọn lớp học xem thực đơn">
                  <span className="nt-class-strip-label">Lớp học ({classrooms.length}):</span>
                  {classrooms.map((cls) => {
                    const clsMenu = menuByClassroomMap.get(String(cls._id));
                    const statusKey = clsMenu?.status || 'empty';
                    const isSelected = String(cls._id) === String(selectedClassId);
                    return (
                      <button
                        key={cls._id}
                        type="button"
                        className={`nt-class-pill ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => setSelectedClassId(cls._id)}
                      >
                        <span className={`nt-dot ${statusKey}`} aria-hidden="true" />
                        <span>{cls.name}</span>
                        <small style={{ color: '#475569', fontWeight: 700 }}>
                          · {MENU_STATUS_META[statusKey]?.short || 'Chưa lập'}
                        </small>
                      </button>
                    );
                  })}
                </div>
              ) : isRegularTeacher && !classroomLoadError ? (
                <div className="teacher-unassigned-card" style={{ marginTop: 12 }}>
                  <h3>Tài khoản của bạn chưa được phân công phụ trách lớp học</h3>
                  <p>
                    Vui lòng liên hệ Ban Giám hiệu hoặc bộ phận Nhân sự (HR) để được gán lớp chủ nhiệm / phụ trách. Sau khi gán lớp, thực đơn tuần và danh sách học sinh dị ứng của lớp sẽ hiển thị ngay tại đây.
                  </p>
                </div>
              ) : (
                classroomLoadError && <div className="nt-allergy-strip">{classroomLoadError}</div>
              )}
            </section>

            {/* Khung duyệt ngoại lệ phiếu Cô giáo báo cắt suất gửi sau 16:00 dành cho Ban Giám hiệu / Admin / Bếp trưởng */}
            {['admin', 'principal', 'chef'].includes(sessionRole) && pendingLateCancels.length > 0 && (
              <section
                className="content-card"
                style={{
                  padding: '14px 18px',
                  background: '#FFFBEB',
                  border: '1.5px solid #F59E0B',
                  borderRadius: 14,
                  display: 'grid',
                  gap: 10
                }}
              >
                <strong style={{ color: '#92400E', fontSize: 14.5 }}>
                  Có {pendingLateCancels.length} phiếu Cô giáo báo cắt suất liên hoan gửi sau 16:00 chờ duyệt ngoại lệ:
                </strong>
                <div style={{ display: 'grid', gap: 8 }}>
                  {pendingLateCancels.map((c) => (
                    <div
                      key={c._id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 10,
                        padding: '9px 12px',
                        borderRadius: 10,
                        background: '#FFFFFF',
                        border: '1px solid #FCD34D'
                      }}
                    >
                      <div style={{ fontSize: 13.3 }}>
                        <strong>
                          Lớp {c.className} — Ngày {String(c.targetDateKey || '').split('-').reverse().join('/')}: {c.title}
                        </strong>
                        <div style={{ color: '#475569', fontSize: 12.5 }}>
                          Người gửi: {c.createdByName} · Phạm vi:{' '}
                          {c.scope === 'entire_class' ? 'Cả lớp' : `${c.studentIds?.length || 0} học sinh`} · Bữa cắt:{' '}
                          {(c.cancelledMeals || [])
                            .map((m) => ({ breakfast: 'Sáng', morningSnack: 'Phụ sáng', lunch: 'Trưa', afternoonSnack: 'Xế' }[m] || m))
                            .join(', ')}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          className="button button-primary"
                          disabled={Boolean(reviewingCancelId)}
                          onClick={() => void handleReviewLateCancellation(c._id, 'approved')}
                        >
                          ✓ Duyệt cắt suất
                        </button>
                        <button
                          type="button"
                          className="button button-secondary"
                          disabled={Boolean(reviewingCancelId)}
                          onClick={() => void handleReviewLateCancellation(c._id, 'rejected')}
                        >
                          Từ chối
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Thanh Chốt Báo Bếp sáng nay & Báo cắt suất trước 1 ngày đồng bộ cho Giáo viên đứng lớp */}
            {isRegularTeacher && selectedClassId && classrooms.length > 0 && (
              <ClassKitchenReportBar
                classroomId={selectedClassId}
                className={classrooms.find((c) => String(c._id) === String(selectedClassId))?.name || ''}
                userRole={sessionRole}
                onFeedback={showFeedback}
                onCancellationChanged={() => {
                  void loadTabData();
                }}
              />
            )}

            {/* Khung lưu ý dị ứng & bệnh lý nổi bật dành riêng cho Giáo viên đứng lớp */}
            {isRegularTeacher && selectedClassId && classrooms.length > 0 && (
              <section
                style={{
                  padding: '14px 18px',
                  borderRadius: 14,
                  border: teacherClassAlerts.length > 0 ? '1.5px solid #f59e0b' : '1.5px solid #34d399',
                  background: teacherClassAlerts.length > 0 ? '#fffbeb' : '#ecfdf5',
                  color: '#0f172a'
                }}
              >
                {teacherClassAlerts.length > 0 ? (
                  <>
                    <strong style={{ display: 'block', fontSize: 15, color: '#92400e', marginBottom: 8 }}>
                      LƯU Ý KHI CHIA SUẤT ĂN — Lớp có {teacherClassAlerts.length} học sinh dị ứng / bệnh lý cần chú ý:
                    </strong>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {teacherClassAlerts.map((al) => {
                        const allergenText = (al.allergies || [])
                          .map((a) => ALLERGEN_LABELS[a.allergen] || a.allergen)
                          .filter(Boolean)
                          .join(', ');
                        return (
                          <span
                            key={al.studentId}
                            style={{
                              padding: '6px 12px',
                              borderRadius: 9,
                              background: '#FFFDF7',
                              border: '1.5px solid #fbbf24',
                              fontSize: 14,
                              fontWeight: 700,
                              color: '#0f172a'
                            }}
                          >
                            <span style={{ color: '#b91c1c' }}>{al.studentName}:</span>{' '}
                            {[
                              allergenText ? `Dị ứng ${allergenText}` : '',
                              al.dietarySummary ? `Chế độ ăn: ${al.dietarySummary}` : '',
                              al.medicalNote ? `Lưu ý y tế: ${al.medicalNote}` : ''
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <strong style={{ fontSize: 14.5, color: '#065f46' }}>
                    ✓ Lớp hiện không có học sinh nào khai báo dị ứng thực phẩm hay kiêng khem đặc biệt.
                  </strong>
                )}
              </section>
            )}

            {/* Tóm tắt tách bạch rõ Trẻ Dị ứng thực phẩm vs Trẻ Chế độ ăn kiêng / Độ mềm riêng + Bảng Tổng quan theo Lớp */}
            {!isParent && !isRegularTeacher && schoolAllergies && schoolAllergies.totalStudentsWithAlerts > 0 && (
              <section
                style={{
                  padding: '12px 16px',
                  borderRadius: 12,
                  background: '#FFFDF7',
                  border: '1px solid #E5DAC0',
                  display: 'grid',
                  gap: 10,
                  fontSize: 13
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
                  <strong style={{ color: '#1E293B' }}>Tổng hợp Chế độ đặc biệt toàn trường:</strong>
                  <span style={{ padding: '4px 10px', borderRadius: 999, background: '#FEE2E2', color: '#991B1B', fontWeight: 800 }}>
                    Dị ứng thực phẩm: {schoolAllergies.totalAllergicStudents ?? 0} trẻ
                  </span>
                  <span style={{ padding: '4px 10px', borderRadius: 999, background: '#FEF3C7', color: '#92400E', fontWeight: 800 }}>
                    Chế độ ăn kiêng / Độ mềm riêng: {schoolAllergies.totalDietaryStudents ?? 0} trẻ
                  </span>
                  {(schoolAllergies.totalMedicalNoteStudents ?? 0) > 0 && (
                    <span style={{ padding: '4px 10px', borderRadius: 999, background: '#E0F2FE', color: '#075985', fontWeight: 800 }}>
                      Lưu ý bệnh lý y tế: {schoolAllergies.totalMedicalNoteStudents} trẻ
                    </span>
                  )}
                </div>

                {Array.isArray(schoolAllergies.students) && schoolAllergies.students.length > 0 && (
                  <details className="nt-school-allergies-overview">
                    <summary style={{ cursor: 'pointer', fontWeight: 700, color: '#1B6B32', userSelect: 'none' }}>
                      Xem bảng Tổng quan Dị ứng &amp; Chế độ ăn học sinh các lớp ({schoolAllergies.students.length} hồ sơ cần lưu ý)
                    </summary>
                    <div className="table-wrap" style={{ marginTop: 10 }}>
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Lớp học</th>
                            <th>Họ và tên bé</th>
                            <th>Nhóm dị nguyên đã gộp chuẩn</th>
                            <th>Chế độ ăn kiêng / Độ mềm / Y tế</th>
                          </tr>
                        </thead>
                        <tbody>
                          {schoolAllergies.students.map((st) => (
                            <tr key={String(st.studentId)}>
                              <td>
                                <strong>{st.className || 'Chưa xếp lớp'}</strong>
                              </td>
                              <td>
                                <strong>{st.studentName}</strong>
                              </td>
                              <td>
                                {Array.isArray(st.allergies) && st.allergies.length > 0 ? (
                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                    {st.allergies.map((al) => (
                                      <span
                                        key={al.allergenCode || al.allergenLabel}
                                        style={{
                                          padding: '2px 8px',
                                          borderRadius: 999,
                                          background: ['severe', 'anaphylaxis'].includes(al.severity) ? '#FEE2E2' : '#FEF3C7',
                                          color: ['severe', 'anaphylaxis'].includes(al.severity) ? '#991B1B' : '#92400E',
                                          fontWeight: 700,
                                          fontSize: 12
                                        }}
                                      >
                                        {al.allergenLabel || al.allergenCode}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <span style={{ color: '#64748b' }}>Không dị ứng</span>
                                )}
                              </td>
                              <td>
                                {[
                                  ...(st.dietaryRestrictions || []).map((d) => d.label),
                                  st.foodTexture && st.foodTexture !== 'regular' ? st.foodTextureLabel : '',
                                  st.dietaryNote || '',
                                  st.medicalNote || ''
                                ]
                                  .filter(Boolean)
                                  .join(' · ') || 'Cơm thường'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                )}
              </section>
            )}

            {/* Bảng Khay ăn riêng cho Học sinh Dị ứng & Chế độ ăn kiêng / Độ thô (Không chặn thực đơn chung của toàn trường) */}
            {!isParent && activeMenuAllergyTrays.length > 0 && (
              <section className="nt-allergy-tray-panel" role="region" aria-label="Danh sách khay ăn riêng trẻ dị ứng và kiêng khem">
                <div className="nt-allergy-tray-head">
                  <strong>
                    DANH SÁCH KHAY ĂN RIÊNG DỊ ỨNG &amp; CHẾ ĐỘ KIÊNG KHEM TRONG TUẦN ({activeMenuAllergyTrays.length} lưu ý — Thực đơn chung toàn trường vẫn giữ nguyên)
                  </strong>
                </div>
                <div className="nt-allergy-tray-grid">
                  {activeMenuAllergyTrays.map((w, idx) => (
                    <div key={`${w.studentId}-${w.dayOfWeek}-${idx}`} className="nt-allergy-tray-card">
                      <div className="tray-student">
                        <span>{w.studentName}</span>
                        {w.className && <span className="tray-class">Lớp {w.className}</span>}
                      </div>
                      <div style={{ marginTop: 4 }}>
                        • Trùng món: <strong>{cleanFoodLabel(w.dishName)}</strong> (
                        {w.warningType === 'dietary'
                          ? 'Chế độ ăn: '
                          : w.warningType === 'texture'
                            ? 'Độ mềm: '
                            : 'Dị ứng: '}
                        <strong style={{ color: '#b91c1c' }}>
                          {ALLERGEN_LABELS[w.allergenCode] || ALLERGEN_LABELS[w.allergenMatched] || w.allergenMatched}
                          {w.severity === 'anaphylaxis'
                            ? ' [SỐC PHẢN VỆ]'
                            : w.severity === 'severe'
                              ? ' [NẶNG]'
                              : ''}
                        </strong>
                        {w.dayOfWeek
                          ? ` · ${MENU_DAYS.find((d) => d.key === w.dayOfWeek)?.label || w.dayOfWeek}`
                          : ''}
                        )
                      </div>
                      <div className="tray-replace">
                        ✓ Phương án Bếp: {cleanFoodLabel(w.replacementDishName) || 'Khay ăn chế biến riêng an toàn cho bé'}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {currentMenu ? (
              <>
                {/* Thanh trạng thái & nút hành động Phê duyệt / Gửi duyệt */}
                <section
                  className={`nt-workflow-bar ${currentMenu.status === 'pending_approval' ? 'is-pending' : ''}`}
                >
                  <div className="nt-workflow-meta">
                    <strong>
                      {!isRegularTeacher && !isParent && menuDisplayMode === 'shared' && activeSharedGroup
                        ? `${activeSharedGroup.label} (${activeSharedGroup.menus.length} lớp)`
                        : currentMenu.className || 'Lớp đang chọn'}
                    </strong>
                    {(() => {
                      const statusKey =
                        currentMenu.status === 'draft' && currentMenu.approvalNote
                          ? 'revision_needed'
                          : currentMenu.status;
                      return (
                        <span className={`finance-status-pill ${MENU_STATUS_META[statusKey]?.cls || 'is-draft'}`}>
                          {MENU_STATUS_META[statusKey]?.label || currentMenu.status}
                        </span>
                      );
                    })()}
                    {currentMenu.createdByName && <span>Người lập: {currentMenu.createdByName}</span>}
                    {currentMenu.sourceTemplateName && (
                      <span style={{ color: '#1E6A34', fontWeight: 700 }}>
                        ★ Mẫu chuẩn: {currentMenu.sourceTemplateName}
                      </span>
                    )}
                    <span
                      style={{
                        fontSize: 11.5,
                        fontWeight: 800,
                        padding: '2px 9px',
                        borderRadius: 999,
                        background: currentMenu.mealScheduleMode === 'standard_moet' ? '#E0F2FE' : '#F4FBE8',
                        color: currentMenu.mealScheduleMode === 'standard_moet' ? '#075985' : '#1E6A34',
                        border:
                          currentMenu.mealScheduleMode === 'standard_moet'
                            ? '1px solid #BAE6FD'
                            : '1px solid #AEDD7A'
                      }}
                    >
                      {currentMenu.mealScheduleMode === 'standard_moet'
                        ? 'Chuẩn Công lập Bộ GD&ĐT (01/VBHN · Không ăn sáng)'
                        : 'Bán trú cả ngày có Bữa sáng (70–80% Kcal)'}
                    </span>
                    {currentMenu.approvedByName && <span>Người duyệt: {currentMenu.approvedByName}</span>}
                    {currentMenu.status === 'published' && (
                      <span style={{ color: '#065f46', fontWeight: 700 }}>
                        ✓ Đã thông báo xuống Bếp, Giáo viên &amp; Phụ huynh
                      </span>
                    )}
                    {currentMenu.approvalNote && (
                      <span style={{ color: '#92400e', fontWeight: 700 }}>Ghi chú: {currentMenu.approvalNote}</span>
                    )}
                  </div>

                  <div className="classroom-actions">
                    {currentMenu.status === 'draft' && canManageMenuContent && (
                      <>
                        <button
                          type="button"
                          className="button button-secondary"
                          disabled={Boolean(workflowBusyAction)}
                          onClick={openEditFullWeekModal}
                        >
                          <Icon name="edit" size={15} /> Sửa cả tuần / Đổi mẫu
                        </button>
                        <button
                          type="button"
                          className="button button-approve-solid"
                          disabled={Boolean(workflowBusyAction)}
                          onClick={() => handleMenuWorkflow('submit')}
                        >
                          <Icon name="check" size={16} />
                          {workflowBusyAction === 'submit' ? 'Đang gửi...' : 'Gửi trình duyệt'}
                        </button>
                      </>
                    )}

                    {currentMenu.status === 'pending_approval' && canApproveMenus && (
                      <>
                        {isMenuCreatedByUserId(currentMenu, currentUserId) &&
                        !canRoleSelfApproveMenuWithReason(sessionRole, isVicePrincipalUser) ? (
                          <span
                            className="status-badge"
                            style={{
                              background: '#FEF3C7',
                              color: '#92400E',
                              border: '1px solid #F59E0B',
                              padding: '6px 12px',
                              fontWeight: 700
                            }}
                            title="Nguyên tắc 4 mắt: Người lập thực đơn không tự phê duyệt thực đơn của mình"
                          >
                            Bạn là người lập · Chờ cấp lãnh đạo khác phê duyệt
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="button button-approve-solid"
                            disabled={Boolean(workflowBusyAction)}
                            onClick={() => handleMenuWorkflow('approve')}
                          >
                            <Icon name="check" size={16} />
                            {workflowBusyAction === 'approve'
                              ? 'Đang duyệt...'
                              : isMenuCreatedByUserId(currentMenu, currentUserId)
                                ? 'Tự duyệt kèm giải trình'
                                : 'Phê duyệt & Công bố'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="button button-secondary"
                          disabled={Boolean(workflowBusyAction)}
                          onClick={() => handleMenuWorkflow('return')}
                        >
                          Trả chỉnh sửa
                        </button>
                      </>
                    )}

                    {currentMenu.status === 'published' && canApproveMenus && (
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={Boolean(workflowBusyAction)}
                        onClick={() => handleMenuWorkflow('archive')}
                      >
                        {workflowBusyAction === 'archive' ? 'Đang lưu...' : 'Đưa vào Lưu trữ'}
                      </button>
                    )}
                  </div>
                </section>

                {Array.isArray(currentMenu.auditTrail) && currentMenu.auditTrail.length > 0 && (
                  <details
                    className="nt-menu-audit-history"
                    open={currentMenu.status === 'draft' && Boolean(currentMenu.approvalNote)}
                    style={{
                      marginBottom: 14,
                      background: '#fffdf7',
                      border: '1px solid #e7e1cf',
                      borderRadius: 12,
                      padding: '10px 14px'
                    }}
                  >
                    <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 13.5, color: '#1e293b' }}>
                      Lịch sử trình duyệt &amp; phản hồi Ban Giám hiệu ({currentMenu.auditTrail.length} mốc)
                    </summary>
                    <ul style={{ margin: '10px 0 2px', paddingLeft: 18, display: 'grid', gap: 6, fontSize: 13 }}>
                      {[...currentMenu.auditTrail].reverse().map((entry, idx) => (
                        <li key={`${entry.action || 'log'}-${entry.occurredAt || idx}`} style={{ color: '#334155' }}>
                          <strong>{MENU_AUDIT_ACTION_LABELS[entry.action] || entry.action}</strong>
                          {entry.actorName ? ` · ${entry.actorName}` : ''}
                          {entry.occurredAt
                            ? ` (${new Date(entry.occurredAt).toLocaleString('vi-VN', {
                                timeZone: 'Asia/Ho_Chi_Minh',
                                hour12: false,
                                hour: '2-digit',
                                minute: '2-digit',
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric'
                              })})`
                            : ''}
                          {entry.reason ? (
                            <span style={{ display: 'block', color: '#92400e', fontWeight: 600, marginTop: 2 }}>
                              Ý kiến / Ghi chú: “{entry.reason}”
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}

                {/* Biểu đồ Cân đối Năng lượng & Tỷ lệ P:L:G trung bình tuần chuẩn Bộ GD&ĐT */}
                <NutritionBalanceWidget
                  nutrition={summarizeWeekNutrition(currentMenu.days || [], dishByIdMap)}
                  outOfRangeDaysCount={countDaysWithNutritionDeviations(
                    currentMenu.days || [],
                    dishByIdMap,
                    currentMenu.menuScope || 'preschool',
                    currentMenu.mealScheduleMode || 'full_boarding_breakfast'
                  )}
                  targetGroup={currentMenu.menuScope || 'preschool'}
                  mealScheduleMode={currentMenu.mealScheduleMode || 'full_boarding_breakfast'}
                  onOpenLegalReference={() => setLegalModalOpen(true)}
                  title="CÂN ĐỐI DINH DƯỠNG TRUNG BÌNH TUẦN (ĐỐI CHIẾU CHUẨN BỘ GD&ĐT & BỘ Y TẾ)"
                />

                {/* Lưới 5 ngày Thứ Hai -> Thứ Sáu rõ nét, nhìn lướt 3 giây nắm trọn khẩu phần */}
                <div className="nt-week-grid">
                  {(currentMenu.days || []).map((day, index) => {
                    const dayMeta = MENU_DAYS.find((d) => d.key === day.dayOfWeek);
                    const dayNut = summarizeDayNutrition(day, dishByIdMap);
                    const isStandardMoetMenu = currentMenu.mealScheduleMode === 'standard_moet';
                    const hasBreakfastItems = Boolean(day.breakfast?.items?.length || day.breakfast?.dishName);
                    const hasMorningSnackItems = Boolean(day.morningSnack?.items?.length || day.morningSnack?.dishName);
                    const dayYmd = addCalendarDays(selectedWeekStart, index);
                    const dayCancellations = (currentMenu.activeMealCancellations || []).filter(
                      (c) => c.targetDateKey === dayYmd
                    );
                    return (
                      <article key={day.dayOfWeek} className="nt-day-card">
                        <header className="nt-day-card-head">
                          <div>
                            <strong>{dayMeta?.label || day.dayOfWeek}</strong>
                            <small>{formatShortDateVN(dayYmd)}</small>
                          </div>
                          <span className="nt-kcal-pill">{dayNut.calories || getDayCalories(day)} Kcal</span>
                        </header>

                        {dayCancellations.length > 0 && (
                          <div
                            style={{
                              margin: '8px 12px 0',
                              padding: '6px 10px',
                              borderRadius: 8,
                              background: '#FDF2F8',
                              border: '1px solid #F9A8D4',
                              color: '#9D174D',
                              fontSize: 12,
                              fontWeight: 800
                            }}
                          >
                            {dayCancellations.map((c) => (
                              <div key={c._id}>
                                Cắt suất Bếp ({c.title}):{' '}
                                {(c.cancelledMeals || [])
                                  .map((m) => ({ breakfast: 'Sáng', morningSnack: 'Phụ sáng', lunch: 'Trưa', afternoonSnack: 'Xế' }[m] || m))
                                  .join(', ')}
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="nt-day-card-body">
                          {(!isStandardMoetMenu || hasBreakfastItems) && (
                            <div className="nt-meal-block">
                              <span>Bữa sáng (07:30)</span>
                              <strong>{getDishNames(day.breakfast)}</strong>
                            </div>
                          )}

                          {(!isStandardMoetMenu || hasMorningSnackItems) && (
                            <div className="nt-meal-block">
                              <span>Phụ sáng (09:00)</span>
                              <strong>{getDishNames(day.morningSnack)}</strong>
                            </div>
                          )}

                          {isStandardMoetMenu && !hasBreakfastItems && !hasMorningSnackItems && (
                            <div
                              className="nt-meal-block"
                              style={{ background: '#F8FAFC', borderStyle: 'dashed', color: '#475569' }}
                            >
                              <span>Buổi sáng</span>
                              <strong style={{ fontWeight: 600, fontSize: 12.5, color: '#64748B' }}>
                                Trẻ ăn sáng tại gia đình (Chuẩn 01/VBHN-BGDĐT)
                              </strong>
                            </div>
                          )}

                          <div className="nt-lunch-highlight">
                            <span>Bữa trưa chính (10:45)</span>
                            <ul className="nt-lunch-list">
                              <li>
                                Mặn: <strong>{getLunchDishNames(day.lunch, 'mainDishes', 'mainDish')}</strong>
                              </li>
                              <li>
                                Rau/xào: <strong>{getLunchDishNames(day.lunch, 'stirFryDishes', 'stirFryDish')}</strong>
                              </li>
                              <li>
                                Canh: <strong>{getLunchDishNames(day.lunch, 'soupDishes', 'soupDish')}</strong>
                              </li>
                              <li>
                                Tráng miệng: <strong>{getLunchDishNames(day.lunch, 'desserts', 'dessert')}</strong>
                              </li>
                            </ul>
                          </div>

                          <div className="nt-meal-block">
                            <span>Xế chiều (14:30)</span>
                            <strong>{getDishNames(day.afternoonSnack)}</strong>
                          </div>

                          {Boolean(day.dinner?.items?.length || day.dinner?.dishName) && (
                            <div className="nt-meal-block">
                              <span>Bữa tối (17:00)</span>
                              <strong>{getDishNames(day.dinner)}</strong>
                            </div>
                          )}

                          <div style={{ marginTop: 4 }}>
                            <NutritionBalanceWidget
                              variant="compact"
                              nutrition={dayNut}
                              targetGroup={currentMenu.menuScope || 'preschool'}
                              mealScheduleMode={currentMenu.mealScheduleMode || 'full_boarding_breakfast'}
                            />
                          </div>
                        </div>

                        {canManageMenuContent && currentMenu.status === 'draft' && (
                          <footer className="nt-day-card-foot">
                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ width: '100%' }}
                              onClick={() => openDailyMenuEditor(index)}
                            >
                              Sửa món ngày này
                            </button>
                          </footer>
                        )}
                      </article>
                    );
                  })}
                </div>

                {/* Thanh Căn cứ Pháp lý thu gọn 1 dòng tinh tế */}
                <section className="nt-slim-law-bar">
                  <span>
                    <strong style={{ color: '#1E6A34' }}>Căn cứ pháp lý:</strong> VBHN 01/VBHN-BGDĐT · Bảng TPTP Bộ Y tế 2017 · Kiểm thực 3 bước &amp; Lưu mẫu 24h (QĐ 1246/QĐ-BYT)
                  </span>
                  <button
                    type="button"
                    className="nt-inline-law-btn"
                    onClick={() => setLegalModalOpen(true)}
                  >
                    Xem quy định
                  </button>
                </section>
              </>
            ) : (
              <div className="finance-empty-box">
                <HoaNangEmptyState
                  variant="empty"
                  size={78}
                  title={`Chưa có thực đơn cho tuần ${formatShortDateVN(selectedWeekStart)} – ${formatShortDateVN(addCalendarDays(selectedWeekStart, 4))}`}
                  description={
                    canManageMenuContent
                      ? 'Trưởng bếp hoặc Phó bếp có thể bấm nút bên dưới để lập thực đơn trước 1 tuần (hỗ trợ áp dụng đồng loạt cho toàn bộ các lớp).'
                      : 'Bộ phận Bếp chưa lập hoặc chưa gửi trình thực đơn cho tuần này.'
                  }
                />
                {canManageMenuContent && (
                  <div style={{ marginTop: '14px' }}>
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => openNewMenuModal(selectedWeekStart)}
                    >
                      <Icon name="plus" size={16} />
                      Lập thực đơn cho tuần này ngay
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* =====================================================================
         * TAB KHO THỰC PHẨM (ĐỒ TƯƠI / ĐỒ KHÔ), HẠN TIÊU HỦY & CẢNH BÁO 4 MỨC
         * ===================================================================== */}
        {activeTab === 'inventory' && !loading && (
          <div className="nt-stack">
            {/* Thanh tóm tắt Quy chuẩn Lưu kho 1 dòng tinh tế + nút Xem quy định */}
            <section
              className="nt-slim-law-bar"
              aria-label="Quy định pháp luật bảo quản kho đồ tươi, đồ khô và tiêu hủy thực phẩm"
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Icon name="shieldCheck" size={16} />
                <strong style={{ color: '#166534' }}>Quy chuẩn lưu kho FEFO:</strong>
                <span>Đồ tươi ≤ 1 ngày · Rau lá ≤ 2 ngày · Trứng ≤ 10 ngày · Đồ khô 90–180 ngày</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="nt-inline-law-btn"
                  onClick={() => setShowStorageLawTable((prev) => !prev)}
                >
                  {showStorageLawTable ? 'Thu gọn' : 'Xem quy định'}
                </button>
              </div>

              {showStorageLawTable && (
                <div style={{ width: '100%', marginTop: 8, overflowX: 'auto', background: '#FFFFFF', borderRadius: 10, border: '1px solid #D9E8C8' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', borderBottom: '1px solid #E2E8F0', fontSize: 12.5 }}>
                    <strong>Định mức bảo quản tối đa (Luật ATTP 55/2010/QH12 &amp; QĐ 1246/QĐ-BYT)</strong>
                    <button
                      type="button"
                      className="nt-inline-law-btn"
                      onClick={() => setLegalModalOpen(true)}
                    >
                      Hồ sơ {NUTRITION_LEGAL_DOCUMENTS_CLIENT.length} văn bản pháp quy →
                    </button>
                  </div>
                  <table className="finance-table" style={{ fontSize: 12.5 }}>
                    <thead>
                      <tr>
                        <th>Phân nhóm thực phẩm kho</th>
                        <th>Điều kiện &amp; Nhiệt độ chuẩn</th>
                        <th>Định mức lưu tối đa</th>
                        <th>Quy định kiểm soát &amp; Bắt buộc tiêu hủy</th>
                      </tr>
                    </thead>
                    <tbody>
                      {STORAGE_GROUP_OPTIONS_VI.map((grp) => (
                        <tr key={grp.code}>
                          <td><strong>{grp.label.split(' (')[0]}</strong></td>
                          <td>{grp.temp}</td>
                          <td>
                            <strong style={{ color: grp.storageType === 'fresh' ? '#065F46' : '#92400E' }}>
                              Tối đa {grp.maxStorageDays} ngày
                            </strong>
                            <span className="finance-subtext">Trần tuyệt đối: {grp.hardCapDays} ngày</span>
                          </td>
                          <td>{grp.rule}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Dải báo động khẩn cấp (chỉ hiển thị khi thực sự có lô quá hạn hoặc sắp hết để đẩy bảng dữ liệu lên ngay tầm mắt) */}
            {(tierCounts.critical > 0 || tierCounts.warning > 0 || storageLotCounts.expiredOnly > 0) && (
              <section className="nt-urgent-alert-banner">
                <div>
                  <strong style={{ display: 'block', fontSize: 14.5, color: '#7c2d12', fontWeight: 800 }}>
                    {storageLotCounts.expiredOnly > 0
                      ? `CẢNH BÁO ĐỎ: Có ${storageLotCounts.expiredOnly} lô thực phẩm quá hạn sử dụng — Phải lập biên bản tiêu hủy ngay!`
                      : `Phát hiện ${tierCounts.critical} mặt hàng cạn/quá hạn và ${tierCounts.warning} mặt hàng sắp hết/cận hạn.`}
                  </strong>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {canExportOrDisposeInventory && storageLotCounts.expiredOnly > 0 && (
                    <button
                      type="button"
                      className="button button-danger"
                      disabled={submitting}
                      onClick={() => {
                        setSelectedInventoryLot(null);
                        setBulkDisposeExpiredMode(true);
                        setDisposeReason('Tiêu hủy toàn bộ thực phẩm quá hạn sử dụng / quá định mức lưu kho bếp bán trú');
                        setDisposeMetaForm({
                          disposalReasonCode: 'expired_shelf_life',
                          disposalMethod: DISPOSAL_METHOD_OPTIONS_VI[0],
                          witnessName: ''
                        });
                        setShowDisposeLotModal(true);
                      }}
                    >
                      <Icon name="alertTriangle" size={15} /> Tiêu hủy {storageLotCounts.expiredOnly} lô quá hạn
                    </button>
                  )}
                  {(tierCounts.critical > 0 || tierCounts.warning > 0) && (
                    <button
                      type="button"
                      className="button button-amber"
                      disabled={reportingShortage}
                      onClick={() => handleReportUrgentShortage(null)}
                    >
                      <Icon name="bell" size={16} />
                      {reportingShortage
                        ? 'Đang gửi...'
                        : `Báo nhập khẩn (${tierCounts.critical + tierCounts.warning})`}
                    </button>
                  )}
                </div>
              </section>
            )}

            {/* Bộ lọc Phân khu Kho: Đồ tươi sống vs Đồ mát/Đông lạnh vs Đồ khô & Gia vị vs Đến hạn tiêu hủy */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 8,
                alignItems: 'center',
                padding: '10px 14px',
                background: '#FFFFFF',
                borderRadius: 12,
                border: '1px solid #E2E8F0'
              }}
              role="group"
              aria-label="Lọc theo phân khu bảo quản Đồ tươi và Đồ khô"
            >
              <strong style={{ fontSize: 13, color: '#334155', marginRight: 4 }}>Phân khu lô tồn kho:</strong>
              {[
                ['all', `Tất cả lô đang lưu (${allActiveInventoryLots.length} lô)`],
                ['fresh', `Đồ tươi sống & Rau quả, Trứng (${storageLotCounts.fresh} lô · Lưu 1–10 ngày)`],
                ['chilled_frozen', `Đồ mát & Đông lạnh (${storageLotCounts.chilled_frozen} lô)`],
                ['dry', `Đồ khô & Gia vị (${storageLotCounts.dry} lô · Lưu 90–180 ngày)`],
                ['must_dispose', `Lô cận hạn / Phải tiêu hủy (${storageLotCounts.must_dispose} lô)`]
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`finance-filter-pill ${selectedStorageType === key ? 'is-active' : ''}`}
                  onClick={() => {
                    setSelectedStorageType(key);
                    if (key === 'must_dispose' && inventorySubview !== 'lots') {
                      setInventorySubview('lots');
                    }
                    setStockSummaryPage(1);
                    setInventoryPage(1);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* 4 Thẻ phân loại Tồn kho 4 mức rõ ràng — bấm 1 chạm để lọc ngay */}
            <section className="nt-stock-tier-grid" aria-label="Phân tầng mức tồn kho">
              <button
                type="button"
                className={`nt-stock-tier-card tier-critical ${selectedStockTier === 'critical' ? 'is-selected' : ''}`}
                onClick={() => {
                  setInventorySubview('stockLevels');
                  setSelectedStockTier(selectedStockTier === 'critical' ? 'all' : 'critical');
                  setStockSummaryPage(1);
                }}
              >
                <span className="nt-kpi-label">1. Đã cạn kho / Quá hạn</span>
                <strong className="nt-kpi-val text-rose">{tierCounts.critical} mặt hàng</strong>
                <small>Cần nhập bổ sung hoặc tiêu hủy lô quá hạn ngay</small>
              </button>

              <button
                type="button"
                className={`nt-stock-tier-card tier-warning ${selectedStockTier === 'warning' ? 'is-selected' : ''}`}
                onClick={() => {
                  setInventorySubview('stockLevels');
                  setSelectedStockTier(selectedStockTier === 'warning' ? 'all' : 'warning');
                  setStockSummaryPage(1);
                }}
              >
                <span className="nt-kpi-label">2. Sắp hết / Cận hạn (≤ 3 ngày)</span>
                <strong className="nt-kpi-val text-amber">{tierCounts.warning} mặt hàng</strong>
                <small>Đã chạm ngưỡng cảnh báo hoặc sắp đến ngày hủy</small>
              </button>

              <button
                type="button"
                className={`nt-stock-tier-card tier-adequate ${selectedStockTier === 'adequate' ? 'is-selected' : ''}`}
                onClick={() => {
                  setInventorySubview('stockLevels');
                  setSelectedStockTier(selectedStockTier === 'adequate' ? 'all' : 'adequate');
                  setStockSummaryPage(1);
                }}
              >
                <span className="nt-kpi-label">3. Đủ dùng ổn định</span>
                <strong className="nt-kpi-val" style={{ color: '#1B6B32' }}>
                  {tierCounts.adequate} mặt hàng
                </strong>
                <small>Đạt từ 100% – 150% định mức an toàn</small>
              </button>

              <button
                type="button"
                className={`nt-stock-tier-card tier-abundant ${selectedStockTier === 'abundant' ? 'is-selected' : ''}`}
                onClick={() => {
                  setInventorySubview('stockLevels');
                  setSelectedStockTier(selectedStockTier === 'abundant' ? 'all' : 'abundant');
                  setStockSummaryPage(1);
                }}
              >
                <span className="nt-kpi-label">4. Còn nhiều (Dồi dào)</span>
                <strong className="nt-kpi-val text-emerald">{tierCounts.abundant} mặt hàng</strong>
                <small>Trên 150% định mức — Đủ dự trữ dài ngày</small>
              </button>
            </section>

            {/* Thanh chọn chế độ xem bảng Kho */}
            <div className="nt-subview-bar">
              <div className="nt-subview-pills">
                <button
                  type="button"
                  className={`finance-filter-pill ${inventorySubview === 'dailyProcurement' ? 'is-active' : ''}`}
                  onClick={() => setInventorySubview('dailyProcurement')}
                >
                  <Icon name="package" size={15} /> Đi chợ theo ngày &amp; Trữ đông (Đồ tươi / Đồ khô)
                </button>
                <button
                  type="button"
                  className={`finance-filter-pill ${inventorySubview === 'stockLevels' ? 'is-active' : ''}`}
                  onClick={() => setInventorySubview('stockLevels')}
                >
                  Định mức &amp; Cảnh báo Mặt hàng ({filteredStockLevels.length})
                </button>
                <button
                  type="button"
                  className={`finance-filter-pill ${inventorySubview === 'lots' ? 'is-active' : ''}`}
                  onClick={() => setInventorySubview('lots')}
                >
                  Chi tiết Lô, Ngày lưu &amp; Hạn tiêu hủy ({visibleInventoryLots.length})
                </button>
                <button
                  type="button"
                  className={`finance-filter-pill ${inventorySubview === 'transactions' ? 'is-active' : ''}`}
                  onClick={() => setInventorySubview('transactions')}
                >
                  Nhật ký Nhập – Xuất – Biên bản Tiêu hủy ({inventoryTransactions.length})
                </button>
                {canViewReconciliations && (
                  <button
                    type="button"
                    className={`finance-filter-pill ${inventorySubview === 'audit' ? 'is-active' : ''}`}
                    onClick={() => setInventorySubview('audit')}
                  >
                    Biên bản Kiểm kê ({reconciliations.length})
                  </button>
                )}
              </div>

              <div className="nt-subview-pills">
                {(selectedStockTier !== 'all' || selectedStorageType !== 'all') && (
                  <button
                    type="button"
                    className="button button-soft-amber"
                    onClick={() => {
                      setSelectedStockTier('all');
                      setSelectedStorageType('all');
                    }}
                  >
                    Xóa bộ lọc kho
                  </button>
                )}
                {spoilageTransactions.length > 0 && (
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => openPrintDisposalMinutesWindow(spoilageTransactions)}
                  >
                    <Icon name="print" size={15} /> In Biên bản Tiêu hủy ({spoilageTransactions.length})
                  </button>
                )}
                {canManageInventory && (
                  <>
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => openImportModalForIngredient('')}
                    >
                      + Nhập kho thực phẩm
                    </button>
                    {canManageIngredientCatalog && (
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => {
                          setEditingIngredient(null);
                          setShowIngredientManager(true);
                        }}
                      >
                        Danh mục nguyên liệu
                      </button>
                    )}
                    {canExportOrDisposeInventory && (
                      <>
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={() => setShowExportStockModal(true)}
                        >
                          Xuất cho bếp (FEFO)
                        </button>
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={() => setShowReturnLotModal(true)}
                        >
                          Hoàn chưa dùng
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Bảng 0 (Mặc định): Sức khỏe tồn kho 4 mức + Loại kho Đồ tươi / Đồ khô */}
            {inventorySubview === 'stockLevels' && (
              <section className="finance-card">
                <div className="finance-card-header">
                  <div className="finance-card-title">
                    <h3>
                      Theo dõi Định mức Tồn kho &amp; Quy chuẩn Bảo quản (Đồ tươi · Đồ khô)
                    </h3>
                  </div>
                </div>
                {filteredStockLevels.length === 0 ? (
                  <div className="finance-empty-box">
                    <strong>Chưa có mặt hàng nào khớp bộ lọc đang chọn</strong>
                    <p>
                      {canManageInventory
                        ? 'Bạn có thể bấm "+ Nhập kho thực phẩm" ở thanh trên để nhập lô thực phẩm đầu tiên từ Kho chuẩn 160 nguyên liệu.'
                        : 'Hãy bấm "Xóa bộ lọc kho" để xem toàn bộ danh mục thực phẩm.'}
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="finance-table-wrap">
                      <table className="finance-table">
                        <thead>
                          <tr>
                            <th>Nguyên liệu &amp; Phân khu kho</th>
                            <th>Định mức lưu tối đa</th>
                            <th>Tồn thực tế khả dụng</th>
                            <th>Định mức tối thiểu</th>
                            <th>Mức đáp ứng</th>
                            <th>Hạn tiêu hủy gần nhất</th>
                            <th>Đánh giá</th>
                            <th className="col-actions-sticky">Phương án xử lý</th>
                          </tr>
                        </thead>
                        <tbody>
                          {stockLevelsPagination.rows.map((item) => {
                            const meta = STOCK_TIER_META[item.tier] || STOCK_TIER_META.abundant;
                            const unitText = formatUnitVi(item.unit, item.name);
                            const fallbackPolicy = inferClientIngredientStoragePolicy(item);
                            const stKey = item.storageType || fallbackPolicy.storageType;
                            const stBadge = STORAGE_TYPE_BADGE_META[stKey] || STORAGE_TYPE_BADGE_META.dry;
                            const maxDays = item.maxStorageDays || fallbackPolicy.maxStorageDays;
                            return (
                              <tr key={item.ingredientId}>
                                <td>
                                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 3 }}>
                                    <span
                                      style={{
                                        fontSize: 11,
                                        fontWeight: 800,
                                        padding: '2px 8px',
                                        borderRadius: 999,
                                        background: stBadge.bg,
                                        color: stBadge.color,
                                        border: `1px solid ${stBadge.border}`
                                      }}
                                    >
                                      {stBadge.label}
                                    </span>
                                  </div>
                                  <strong>{cleanFoodLabel(item.name)}</strong>
                                  <span className="finance-subtext">
                                    {INGREDIENT_CATEGORY_LABELS[item.category] || item.category}
                                    {item.locations ? ` · ${item.locations}` : ''}
                                  </span>
                                </td>
                                <td>
                                  <strong>Tối đa {maxDays} ngày</strong>
                                  <span className="finance-subtext">{item.recommendedTemp || fallbackPolicy.temp}</span>
                                </td>
                                <td>
                                  <strong
                                    style={{
                                      fontSize: 15.5,
                                      color:
                                        item.tier === 'critical'
                                          ? '#b91c1c'
                                          : item.tier === 'warning'
                                            ? '#b45309'
                                            : '#0f172a'
                                    }}
                                  >
                                    {item.currentStock} {unitText}
                                  </strong>
                                  <span className="finance-subtext">{item.validLotsCount || 0} lô còn hạn</span>
                                </td>
                                <td>
                                  <strong>
                                    ≥ {item.minStockAlert} {unitText}
                                  </strong>
                                </td>
                                <td>
                                  <strong style={{ fontSize: 13.5 }}>{item.ratioPercent}% định mức</strong>
                                  <div className="nt-stock-meter">
                                    <span
                                      style={{
                                        width: `${Math.min(100, Math.max(6, Math.round(item.ratioPercent / 1.5)))}%`,
                                        background: meta.barColor
                                      }}
                                    />
                                  </div>
                                </td>
                                <td>
                                  {item.nearestExpiryDate
                                    ? new Date(item.nearestExpiryDate).toLocaleDateString('vi-VN')
                                    : '—'}
                                  {item.expiredLotsCount > 0 && (
                                    <span className="finance-subtext" style={{ color: '#b91c1c', fontWeight: 800 }}>
                                      {item.expiredLotsCount} lô quá hạn chờ hủy!
                                    </span>
                                  )}
                                  {item.nearExpiryLotsCount > 0 && (
                                    <span className="finance-subtext" style={{ color: '#b45309', fontWeight: 700 }}>
                                      {item.nearExpiryLotsCount} lô cận hạn ≤ 3 ngày
                                    </span>
                                  )}
                                </td>
                                <td>
                                  <span className={`nt-tier-pill ${meta.cls}`}>{item.tierLabel || meta.label}</span>
                                </td>
                                <td className="col-actions-sticky">
                                  <div className="classroom-actions">
                                    {(item.tier === 'critical' || item.tier === 'warning') && (
                                      <button
                                        type="button"
                                        className="button button-soft-amber"
                                        disabled={reportingShortage}
                                        onClick={() => handleReportUrgentShortage(item.ingredientId)}
                                      >
                                        Báo nhập gấp
                                      </button>
                                    )}
                                    {canManageInventory && (
                                      <button
                                        type="button"
                                        className="button button-soft-emerald"
                                        onClick={() => openImportModalForIngredient(item.ingredientId)}
                                      >
                                        + Nhập kho
                                      </button>
                                    )}
                                    {!canManageInventory &&
                                      item.tier !== 'critical' &&
                                      item.tier !== 'warning' && (
                                        <span style={{ color: '#047857', fontWeight: 700, fontSize: 13 }}>
                                          ✓ Đảm bảo
                                        </span>
                                      )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <PaginationControls
                      pagination={stockLevelsPagination}
                      total={filteredStockLevels.length}
                      onPageChange={setStockSummaryPage}
                    />
                  </>
                )}
              </section>
            )}

            {/* Bảng 1: Chi tiết lô hàng, quy định ngày lưu tối đa & ngày bắt buộc tiêu hủy */}
            {inventorySubview === 'lots' && (
              <section className="finance-card">
                <div className="finance-card-header">
                  <div className="finance-card-title">
                    <h3>Chi tiết Lô thực phẩm · Định mức ngày lưu &amp; Hạn bắt buộc tiêu hủy</h3>
                    <span className="finance-subtext">
                      Tự động sắp xếp lô hết hạn trước lên đầu (nguyên tắc FEFO — Hết hạn trước xuất trước).
                    </span>
                  </div>
                </div>
                {visibleInventoryLots.length === 0 ? (
                  <div className="finance-empty-box">
                    <strong>Chưa có lô thực phẩm nào khớp phân khu kho đang chọn</strong>
                    <p>Khi nhập kho thực phẩm mới, hệ thống tự tính hạn lưu tối đa và mốc ngày phải tiêu hủy tại đây.</p>
                  </div>
                ) : (
                  <>
                    <div className="finance-table-wrap">
                      <table className="finance-table">
                        <thead>
                          <tr>
                            <th>Nguyên liệu &amp; Loại kho</th>
                            <th>Mã lô &amp; Ngày nhập</th>
                            <th>Tồn hiện tại</th>
                            <th>Định mức lưu pháp lý</th>
                            <th>Ngày bắt buộc tiêu hủy</th>
                            <th>Nhà cung cấp / Khu bảo quản</th>
                            <th>Trạng thái</th>
                            {canManageInventory && <th className="col-actions-sticky">Xử lý / Tiêu hủy</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {inventoryPagination.rows.map((inv) => {
                            const fallbackPolicy = inferClientIngredientStoragePolicy({ name: inv.ingredientName });
                            const stKey = inv.storageType || fallbackPolicy.storageType;
                            const stBadge = STORAGE_TYPE_BADGE_META[stKey] || STORAGE_TYPE_BADGE_META.dry;
                            const countdown = formatShelfCountdownVi(inv);
                            const disposeDeadline = inv.mustDisposeDate || inv.expiryDate;
                            return (
                              <tr key={inv._id} style={countdown.urgent ? { background: '#FFFBEB' } : undefined}>
                                <td>
                                  <span
                                    style={{
                                      display: 'inline-block',
                                      fontSize: 10.5,
                                      fontWeight: 800,
                                      padding: '2px 7px',
                                      borderRadius: 999,
                                      background: stBadge.bg,
                                      color: stBadge.color,
                                      border: `1px solid ${stBadge.border}`,
                                      marginBottom: 3
                                    }}
                                  >
                                    {stBadge.label}
                                  </span>
                                  <div>
                                    <strong>{cleanFoodLabel(inv.ingredientName)}</strong>
                                  </div>
                                </td>
                                <td>
                                  <code>{inv.batchNumber}</code>
                                  <span className="finance-subtext">
                                    Nhập: {new Date(inv.importedAt || inv.createdAt).toLocaleDateString('vi-VN')}
                                  </span>
                                </td>
                                <td>
                                  <strong>
                                    {inv.quantity} {formatUnitVi(inv.unit, inv.ingredientName)}
                                  </strong>
                                  <span className="finance-subtext">
                                    {Number(inv.costPerUnit || 0).toLocaleString('vi-VN')} đ
                                  </span>
                                </td>
                                <td>
                                  <strong>Tối đa {inv.maxStorageDays || fallbackPolicy.maxStorageDays} ngày</strong>
                                  <span className="finance-subtext">{inv.recommendedTemp || fallbackPolicy.temp}</span>
                                </td>
                                <td>
                                  <strong>{new Date(disposeDeadline).toLocaleDateString('vi-VN')}</strong>
                                  <div
                                    style={{
                                      display: 'inline-block',
                                      marginTop: 3,
                                      padding: '2px 7px',
                                      borderRadius: 6,
                                      fontSize: 11.5,
                                      fontWeight: 800,
                                      background: countdown.bg,
                                      color: countdown.color
                                    }}
                                  >
                                    {countdown.text}
                                  </div>
                                </td>
                                <td>
                                  <div>{cleanFoodLabel(inv.supplierName) || '—'}</div>
                                  <small className="finance-subtext">{inv.storageLocation || '—'}</small>
                                </td>
                                <td>
                                  <span
                                    className={`finance-status-pill ${
                                      inv.status === 'available'
                                        ? 'is-paid'
                                        : inv.status === 'near_expiry'
                                          ? 'is-partial'
                                          : 'is-unpaid'
                                    }`}
                                  >
                                    {inv.status === 'available'
                                      ? 'Còn hạn'
                                      : inv.status === 'near_expiry'
                                        ? 'Cận hạn'
                                        : inv.status === 'expired'
                                          ? 'Phải hủy ngay'
                                          : 'Đã hết'}
                                  </span>
                                </td>
                                {canManageInventory && (
                                  <td className="col-actions-sticky">
                                    <div className="classroom-actions">
                                      {canExportOrDisposeInventory &&
                                        inv.quantity > 0 &&
                                        !['depleted', 'disposed'].includes(inv.status) && (
                                          <button
                                            type="button"
                                            className="button button-danger"
                                            disabled={submitting}
                                            onClick={() => {
                                              setBulkDisposeExpiredMode(false);
                                              setSelectedInventoryLot(inv);
                                              setDisposeReason(
                                                inv.status === 'expired' || inv.mustDisposeNow
                                                  ? `Tiêu hủy lô ${cleanFoodLabel(inv.ingredientName)} đã đến/quá hạn lưu kho quy định`
                                                  : ''
                                              );
                                              setDisposeMetaForm({
                                                disposalReasonCode:
                                                  inv.status === 'expired' ? 'expired_shelf_life' : 'sensory_spoilage',
                                                disposalMethod: DISPOSAL_METHOD_OPTIONS_VI[0],
                                                witnessName: ''
                                              });
                                              setShowDisposeLotModal(true);
                                            }}
                                          >
                                            {inv.status === 'expired' || inv.mustDisposeNow ? 'Tiêu hủy ngay' : 'Lập biên bản hủy'}
                                          </button>
                                        )}
                                      {canReconcileInventory && inv.status !== 'expired' && !inv.mustDisposeNow && (
                                        <button
                                          type="button"
                                          className="button button-secondary"
                                          onClick={() => {
                                            setSelectedInventoryLot(inv);
                                            setReconcileForm({ actualQuantity: inv.quantity, notes: '' });
                                            setShowReconcileLotModal(true);
                                          }}
                                        >
                                          Kiểm kê
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <PaginationControls
                      pagination={inventoryPagination}
                      total={visibleInventoryLots.length}
                      onPageChange={setInventoryPage}
                    />
                  </>
                )}
              </section>
            )}

            {/* Bảng 3: Nhật ký giao dịch kho & Sổ Biên bản Tiêu hủy */}
            {inventorySubview === 'transactions' && (
              <section className="finance-card">
                <div className="finance-card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
                  <div className="finance-card-title">
                    <h3>Nhật ký Nhập – Xuất – Hoàn trả &amp; Sổ Biên bản Tiêu hủy Thực phẩm</h3>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {[
                      ['all', `Tất cả (${inventoryTransactions.length})`],
                      ['import', 'Nhập kho'],
                      ['export', 'Xuất nấu bếp'],
                      ['spoilage', `Biên bản Tiêu hủy (${spoilageTransactions.length})`],
                      ['return', 'Hoàn chưa dùng']
                    ].map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        className={`finance-filter-pill ${txTypeFilter === k ? 'is-active' : ''}`}
                        onClick={() => {
                          setTxTypeFilter(k);
                          setTransactionPage(1);
                        }}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                {filteredTransactions.length === 0 ? (
                  <div className="finance-empty-box">
                    <strong>Chưa phát sinh giao dịch kho ở mục đang chọn</strong>
                  </div>
                ) : (
                  <>
                    <div className="finance-table-wrap">
                      <table className="finance-table">
                        <thead>
                          <tr>
                            <th>Thời gian</th>
                            <th>Nghiệp vụ</th>
                            <th>Nguyên liệu / Mã lô</th>
                            <th>Số lượng</th>
                            <th>Người thực hiện / Chứng kiến</th>
                            <th>Lý do &amp; Biện pháp xử lý</th>
                          </tr>
                        </thead>
                        <tbody>
                          {transactionPagination.rows.map((tx) => (
                            <tr key={tx._id}>
                              <td>{new Date(tx.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false })}</td>
                              <td>
                                <strong>
                                  {{
                                    import: 'Nhập kho',
                                    export: 'Xuất nấu bếp',
                                    return: 'Hoàn chưa dùng',
                                    spoilage: 'Biên bản Tiêu hủy',
                                    adjustment: 'Điều chỉnh kiểm kê'
                                  }[tx.type] || tx.type}
                                </strong>
                              </td>
                              <td>
                                <div>
                                  <strong>{cleanFoodLabel(tx.ingredientName)}</strong>
                                </div>
                                <small className="finance-subtext">
                                  {tx.batchNumber || '—'}
                                  {tx.storageLocation ? ` · ${tx.storageLocation}` : ''}
                                </small>
                              </td>
                              <td>
                                <strong style={{ color: tx.quantity > 0 ? '#065f46' : '#9f1239' }}>
                                  {tx.quantity > 0 ? '+' : ''}
                                  {tx.quantity} {formatUnitVi(tx.unit, tx.ingredientName)}
                                </strong>
                              </td>
                              <td>
                                <div>{tx.performedByName || '—'}</div>
                                {tx.witnessName && (
                                  <small className="finance-subtext">Chứng kiến: {tx.witnessName}</small>
                                )}
                              </td>
                              <td>
                                <div>{tx.reason || '—'}</div>
                                {tx.disposalMethod && (
                                  <small className="finance-subtext">Biện pháp: {tx.disposalMethod}</small>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <PaginationControls
                      pagination={transactionPagination}
                      total={filteredTransactions.length}
                      onPageChange={setTransactionPage}
                    />
                  </>
                )}
              </section>
            )}

            {/* Bảng 4: Kiểm kê kho */}
            {inventorySubview === 'audit' && canViewReconciliations && (
              <section className="finance-card">
                <div className="finance-card-header">
                  <div className="finance-card-title">
                    <h3>Biên bản Kiểm kê Kho gần đây</h3>
                  </div>
                </div>
                <div className="finance-table-wrap">
                  <table className="finance-table">
                    <thead>
                      <tr>
                        <th>Thời gian</th>
                        <th>Nguyên liệu / Lô</th>
                        <th>Sổ kho</th>
                        <th>Thực tế</th>
                        <th>Chênh lệch</th>
                        <th>Người kiểm</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reconciliationPagination.rows.map((rec) => (
                        <tr key={rec._id}>
                          <td>{new Date(rec.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false })}</td>
                          <td>
                            <strong>{cleanFoodLabel(rec.ingredientName)}</strong>
                            <div className="finance-subtext">{rec.batchNumber}</div>
                          </td>
                          <td>
                            {rec.systemQuantity} {formatUnitVi(rec.unit, rec.ingredientName)}
                          </td>
                          <td>
                            {rec.actualQuantity} {formatUnitVi(rec.unit, rec.ingredientName)}
                          </td>
                          <td>
                            <strong style={{ color: rec.difference === 0 ? '#065f46' : '#9f1239' }}>
                              {rec.difference > 0 ? '+' : ''}
                              {rec.difference} {formatUnitVi(rec.unit, rec.ingredientName)}
                            </strong>
                          </td>
                          <td>{rec.countedByName || '—'}</td>
                        </tr>
                      ))}
                      {!reconciliations.length && (
                        <tr>
                          <td colSpan={6} style={{ textAlign: 'center' }}>
                            Chưa có biên bản kiểm kê nào.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <PaginationControls
                  pagination={reconciliationPagination}
                  total={reconciliations.length}
                  onPageChange={setReconciliationPage}
                />
              </section>
            )}

            {/* Bảng Đi chợ theo ngày & Nghiệm thu 1 chạm (UC-09) */}
            {inventorySubview === 'dailyProcurement' && (
              <DailyIngredientProcurementPanel
                canManage={canManageInventory}
                onFeedback={showFeedback}
                onReceived={() => void loadTabData()}
              />
            )}
          </div>
        )}

        {/* =====================================================================
         * TAB DANH MỤC MÓN ĂN (KHO CHUẨN HOA NẮNG DÙNG CHUNG + MÓN RIÊNG CỦA TRƯỜNG)
         * ===================================================================== */}
        {activeTab === 'dishes' && !loading && (
          <section className="finance-card">
            <div className="finance-card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
              <div className="finance-card-title">
                <h3>Danh mục Món ăn Bán trú ({filteredDishes.length} / {dishes.length} món)</h3>
                <span className="finance-subtext">
                  Kết hợp <strong>Kho chuẩn Bộ Y tế · Kindexa</strong> (220 món chuẩn Viện Dinh dưỡng Quốc gia) và <strong>Món riêng của trường</strong>.
                </span>
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                {[
                  ['all', `Tất cả (${dishes.length})`],
                  ['platform', `Chuẩn Bộ Y tế (${platformDishesCount})`],
                  ['school', `Món riêng trường (${schoolCustomDishesCount})`]
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`finance-filter-pill ${dishScopeFilter === key ? 'is-active' : ''}`}
                    onClick={() => {
                      setDishScopeFilter(key);
                      setDishPage(1);
                    }}
                  >
                    {label}
                  </button>
                ))}
                <select
                  aria-label="Lọc món theo vùng miền"
                  value={dishRegionFilter}
                  onChange={(e) => {
                    setDishRegionFilter(e.target.value);
                    setDishPage(1);
                  }}
                  style={{
                    padding: '7px 10px',
                    borderRadius: 9,
                    border: '1px solid #D8CA9E',
                    background: '#FFFDF9',
                    fontSize: 12.5,
                    fontWeight: 700
                  }}
                >
                  {REGION_OPTIONS_VI.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className={`finance-filter-pill ${dishAllergySafeOnly ? 'is-active' : ''}`}
                  onClick={() => {
                    setDishAllergySafeOnly((prev) => !prev);
                    setDishPage(1);
                  }}
                >
                  <Icon name="shieldCheck" size={15} /> Món thay thế dị ứng
                </button>
                <input
                  type="search"
                  placeholder="Tìm tên món ăn, mã món..."
                  value={dishSearchText}
                  onChange={(e) => {
                    setDishSearchText(e.target.value);
                    setDishPage(1);
                  }}
                  style={{
                    minWidth: 200,
                    padding: '7px 11px',
                    borderRadius: 9,
                    border: '1px solid #D8CA9E',
                    background: '#FFFDF9',
                    fontSize: 13
                  }}
                />
              </div>
            </div>
            {filteredDishes.length === 0 ? (
              <div className="finance-empty-box">
                <strong>Không tìm thấy món ăn phù hợp bộ lọc đang chọn</strong>
                <p>Hãy thử chọn &ldquo;Tất cả&rdquo; hoặc bấm &ldquo;Thêm món riêng của trường&rdquo; ở góc phải trên.</p>
              </div>
            ) : (
              <>
                <div className="finance-table-wrap">
                  <table className="finance-table">
                    <thead>
                      <tr>
                        <th>Tên món ăn &amp; Nguồn</th>
                        <th>Nhóm bữa</th>
                        <th>Khẩu phần</th>
                        <th>Hàm lượng Dinh dưỡng (Kcal · P · L · G)</th>
                        <th>Dị nguyên cần lưu ý</th>
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dishPagination.rows.map((dish) => (
                        <tr key={dish._id}>
                          <td style={{ maxWidth: 270 }}>
                            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 3 }}>
                                {dish.isSystemTemplate ? (
                                <span
                                  style={{
                                    fontSize: 10.5,
                                    fontWeight: 800,
                                    padding: '2px 8px',
                                    borderRadius: 999,
                                    background: '#E6F5D0',
                                    color: '#1E6A34'
                                  }}
                                >
                                  ★ Kho chuẩn Bộ Y tế · GD&amp;ĐT
                                </span>
                              ) : (
                                <span
                                  style={{
                                    fontSize: 10.5,
                                    fontWeight: 800,
                                    padding: '2px 8px',
                                    borderRadius: 999,
                                    background: '#FFF2CC',
                                    color: '#8A5300'
                                  }}
                                >
                                  Món riêng trường
                                </span>
                              )}
                              {dish.region && dish.region !== 'all_regions' && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 800,
                                    padding: '2px 7px',
                                    borderRadius: 999,
                                    background: '#E0F2FE',
                                    color: '#075985'
                                  }}
                                >
                                  {REGION_LABELS_VI[dish.region] || dish.region}
                                </span>
                              )}
                              <DishAllergyBadges dish={dish} size="compact" />
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                              <strong>{cleanFoodLabel(dish.name)}</strong>
                              <button
                                type="button"
                                onClick={() => setScientificDetailDish(dish)}
                                title="Xem chi tiết cách nấu chuẩn mầm non, độ tuổi & các món kỵ kết hợp"
                                aria-label={`Xem chi tiết món ${cleanFoodLabel(dish.name)}`}
                                style={{
                                  width: 26,
                                  height: 26,
                                  borderRadius: 999,
                                  border: '1.5px solid #237B3D',
                                  background: '#F4FBE8',
                                  color: '#1E6A34',
                                  fontWeight: 900,
                                  fontFamily: 'Georgia, serif',
                                  fontStyle: 'italic',
                                  fontSize: 13.5,
                                  lineHeight: 1,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                  flexShrink: 0
                                }}
                              >
                                i
                              </button>
                            </div>
                            {dish.nutritionQualityNote && (
                              <div className="finance-subtext" style={{ marginTop: 2 }}>
                                {dish.nutritionQualityNote}
                              </div>
                            )}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>{DISH_CATEGORY_LABELS[dish.category] || dish.category}</td>
                          <td style={{ whiteSpace: 'nowrap' }}>{dish.servingSizeGram || 100} g / trẻ</td>
                          <td style={{ minWidth: 195, maxWidth: 235 }}>
                            <NutritionBalanceWidget variant="compact" mode="dish" nutrition={dish} />
                          </td>
                          <td style={{ maxWidth: 165 }}>
                            {(() => {
                              const resolvedCodes = extractDishAllergenCodes(dish);
                              return resolvedCodes.length > 0 ? (
                                resolvedCodes.map((a) => ALLERGEN_LABELS[a] || a).join(', ')
                              ) : (
                                <span className="finance-subtext">Không có 10 dị nguyên phổ biến</span>
                              );
                            })()}
                          </td>
                          <td>
                            <div className="classroom-actions" style={{ flexWrap: 'wrap', gap: 6 }}>
                              <button
                                type="button"
                                className="button button-secondary"
                                title="Xem công thức nấu, độ thô theo tuổi & các món kỵ kết hợp"
                                onClick={() => setScientificDetailDish(dish)}
                              >
                                ⓘ Cách nấu
                              </button>
                              {canManageDishes && (dish.isSystemTemplate ? (
                                <button
                                  type="button"
                                  className="button button-secondary"
                                  title="Tạo bản sao riêng cho trường để tự điều chỉnh gia vị / định lượng mà không ảnh hưởng kho chuẩn"
                                  onClick={() => openCloneDishModal(dish)}
                                >
                                  <Icon name="copy" size={14} /> Nhân bản &amp; Tùy chỉnh
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="button button-secondary"
                                    disabled={submitting}
                                    onClick={() => openEditDishModal(dish)}
                                  >
                                    Sửa
                                  </button>
                                  <button
                                    type="button"
                                    className="button button-danger"
                                    disabled={submitting}
                                    onClick={() => handleDeleteDish(dish)}
                                  >
                                    Xóa
                                  </button>
                                </>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationControls pagination={dishPagination} total={filteredDishes.length} onPageChange={setDishPage} />
              </>
            )}
          </section>
        )}

        {/* =====================================================================
         * TAB LƯU TRỮ THỰC ĐƠN, SUẤT ĂN HÔM NAY & THIẾT BỊ BẾP
         * ===================================================================== */}
        {activeTab === 'menuArchive' && !loading && (
          <div className="nt-stack">
            <div className="nt-subview-bar">
              <div className="nt-subview-pills">
                {!isAccountant && (
                  <>
                    <button
                      type="button"
                      className={`finance-filter-pill ${archiveSubview === 'menus' ? 'is-active' : ''}`}
                      onClick={() => setArchiveSubview('menus')}
                    >
                      Kho Lưu trữ Thực đơn ({allMenusHistory.length})
                    </button>
                    <button
                      type="button"
                      className={`finance-filter-pill ${archiveSubview === 'servings' ? 'is-active' : ''}`}
                      onClick={() => setArchiveSubview('servings')}
                    >
                      Suất ăn theo Điểm danh hôm nay
                    </button>
                  </>
                )}
                {canViewFinance && (
                  <button
                    type="button"
                    className={`finance-filter-pill ${archiveSubview === 'finance' ? 'is-active' : ''}`}
                    onClick={() => setArchiveSubview('finance')}
                  >
                    Định mức Ngân sách Bếp
                  </button>
                )}
                {(canManageMenuContent || canApproveKitchenRequest) && (
                  <button
                    type="button"
                    className={`finance-filter-pill ${archiveSubview === 'equipment' ? 'is-active' : ''}`}
                    onClick={() => setArchiveSubview('equipment')}
                  >
                    Thiết bị &amp; Đề xuất Bếp ({equipmentRequests.length})
                  </button>
                )}
              </div>
            </div>

            {/* 1. Kho lưu trữ thực đơn tất cả các tuần */}
            {archiveSubview === 'menus' && (
              <div className="nutrition-menu-archive">
                <section className="nt-subview-bar">
                  <div className="nt-subview-pills">
                    <button
                      type="button"
                      className={`finance-filter-pill ${menuArchiveStatus === 'all' ? 'is-active' : ''}`}
                      onClick={() => {
                        setMenuArchiveStatus('all');
                        setMenuArchivePage(1);
                      }}
                    >
                      Tất cả ({allMenusHistory.length})
                    </button>
                    <button
                      type="button"
                      className={`finance-filter-pill ${menuArchiveStatus === 'published' ? 'is-active' : ''}`}
                      onClick={() => {
                        setMenuArchiveStatus('published');
                        setMenuArchivePage(1);
                      }}
                    >
                      Đã công bố
                    </button>
                    <button
                      type="button"
                      className={`finance-filter-pill ${menuArchiveStatus === 'archived' ? 'is-active' : ''}`}
                      onClick={() => {
                        setMenuArchiveStatus('archived');
                        setMenuArchivePage(1);
                      }}
                    >
                      Đã lưu trữ
                    </button>
                    <button
                      type="button"
                      className={`finance-filter-pill ${menuArchiveStatus === 'pending' ? 'is-active' : ''}`}
                      onClick={() => {
                        setMenuArchiveStatus('pending');
                        setMenuArchivePage(1);
                      }}
                    >
                      Nháp / Chờ duyệt
                    </button>
                  </div>

                  <div className="nt-subview-pills">
                    <select
                      aria-label="Lọc thực đơn lưu trữ theo lớp"
                      value={menuArchiveClassId}
                      onChange={(e) => {
                        setMenuArchiveClassId(e.target.value);
                        setMenuArchivePage(1);
                        setSelectedArchivedMenu(null);
                      }}
                    >
                      <option value="">Tất cả lớp học</option>
                      {classrooms.map((c) => (
                        <option key={c._id} value={c._id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </section>

                <div className="nutrition-archive-layout">
                  <section className="nutrition-archive-list">
                    {menuArchivePagination.rows.map((menu) => (
                      <button
                        key={menu._id}
                        type="button"
                        className={selectedArchivedMenu?._id === menu._id ? 'is-active' : ''}
                        onClick={() => setSelectedArchivedMenu(menu)}
                      >
                        <span>
                          Tuần {menu.weekNumber} · {menu.schoolYear}
                        </span>
                        <strong>{menu.className || 'Lớp học'}</strong>
                        <small>
                          {new Date(menu.startDate).toLocaleDateString('vi-VN')} –{' '}
                          {new Date(menu.endDate).toLocaleDateString('vi-VN')}
                        </small>
                        <em>{MENU_STATUS_META[menu.status]?.short || menu.status}</em>
                      </button>
                    ))}
                    {!filteredArchivedMenus.length && (
                      <div className="nutrition-archive-empty">Chưa có thực đơn phù hợp với bộ lọc đang chọn.</div>
                    )}
                    <PaginationControls
                      pagination={menuArchivePagination}
                      total={filteredArchivedMenus.length}
                      onPageChange={setMenuArchivePage}
                    />
                  </section>

                  <section className="nutrition-archive-detail">
                    {selectedArchivedMenu ? (
                      <>
                        <header>
                          <div>
                            <span>CHI TIẾT THỰC ĐƠN LƯU TRỮ</span>
                            <h3>
                              {selectedArchivedMenu.className} · Tuần {selectedArchivedMenu.weekNumber} (
                              {new Date(selectedArchivedMenu.startDate).toLocaleDateString('vi-VN')} –{' '}
                              {new Date(selectedArchivedMenu.endDate).toLocaleDateString('vi-VN')})
                            </h3>
                          </div>
                          {canManageMenuContent && (
                            <button
                              type="button"
                              className="button button-primary"
                              disabled={submitting}
                              onClick={() => handleCloneArchivedToNextWeek(selectedArchivedMenu)}
                            >
                              Sao chép sang Tuần tới ({formatShortDateVN(nextMonday)})
                            </button>
                          )}
                        </header>
                        <div className="nutrition-archive-days">
                          {(selectedArchivedMenu.days || []).map((day) => (
                            <article key={day.dayOfWeek}>
                              <h4>{MENU_DAYS.find((item) => item.key === day.dayOfWeek)?.label || day.dayOfWeek}</h4>
                              <dl>
                                <div>
                                  <dt>Sáng</dt>
                                  <dd>{getDishNames(day.breakfast)}</dd>
                                </div>
                                <div>
                                  <dt>Phụ sáng</dt>
                                  <dd>{getDishNames(day.morningSnack)}</dd>
                                </div>
                                <div>
                                  <dt>Món mặn</dt>
                                  <dd>{getLunchDishNames(day.lunch, 'mainDishes', 'mainDish')}</dd>
                                </div>
                                <div>
                                  <dt>Rau / xào</dt>
                                  <dd>{getLunchDishNames(day.lunch, 'stirFryDishes', 'stirFryDish')}</dd>
                                </div>
                                <div>
                                  <dt>Canh</dt>
                                  <dd>{getLunchDishNames(day.lunch, 'soupDishes', 'soupDish')}</dd>
                                </div>
                                <div>
                                  <dt>Tráng miệng</dt>
                                  <dd>{getLunchDishNames(day.lunch, 'desserts', 'dessert')}</dd>
                                </div>
                                <div>
                                  <dt>Xế chiều</dt>
                                  <dd>{getDishNames(day.afternoonSnack)}</dd>
                                </div>
                                {Boolean(day.dinner?.items?.length || day.dinner?.dishName) && (
                                  <div>
                                    <dt>Bữa tối</dt>
                                    <dd>{getDishNames(day.dinner)}</dd>
                                  </div>
                                )}
                              </dl>
                            </article>
                          ))}
                        </div>
                      </>
                    ) : (
                      <div className="nutrition-archive-empty">Chọn một thực đơn bên trái để xem chi tiết các bữa.</div>
                    )}
                  </section>
                </div>
              </div>
            )}

            {/* 2. Suất ăn theo điểm danh hôm nay */}
            {archiveSubview === 'servings' && (
              <section className="finance-card">
                <div className="finance-card-header">
                  <div className="finance-card-title">
                    <h3>
                      Tổng hợp Suất ăn cần nấu theo Điểm danh hôm nay (
                      {servingPlan?.dateKey ? formatShortDateVN(servingPlan.dateKey) : 'Hôm nay'})
                    </h3>
                  </div>
                </div>
                {servingPlan ? (
                  <>
                    <div className="nt-kpi-grid" style={{ padding: '16px 20px 0' }}>
                      <div className="nt-kpi-card" style={{ cursor: 'default' }}>
                        <span className="nt-kpi-label">Tổng suất cần nấu</span>
                        <strong className="nt-kpi-val text-emerald">{servingPlan.totalRecommendedServings} suất</strong>
                        <small>Tính theo học sinh có mặt &amp; đi muộn</small>
                      </div>
                      <div className="nt-kpi-card" style={{ cursor: 'default' }}>
                        <span className="nt-kpi-label">Tổng sĩ số đang học</span>
                        <strong className="nt-kpi-val">{servingPlan.totalEnrolledStudents} trẻ</strong>
                        <small>Toàn bộ các lớp hoạt động</small>
                      </div>
                      <div className="nt-kpi-card" style={{ cursor: 'default' }}>
                        <span className="nt-kpi-label">Học sinh báo nghỉ</span>
                        <strong className="nt-kpi-val text-rose">{servingPlan.totalAbsentStudents} trẻ</strong>
                        <small>Không tính vào suất chế biến</small>
                      </div>
                      <div className="nt-kpi-card" style={{ cursor: 'default' }}>
                        <span className="nt-kpi-label">Chưa chốt điểm danh</span>
                        <strong className="nt-kpi-val text-amber">{servingPlan.totalUnmarkedStudents} trẻ</strong>
                        <small>Cập nhật tự động khi lớp điểm danh</small>
                      </div>
                    </div>

                    <div className="finance-table-wrap" style={{ marginTop: '14px' }}>
                      <table className="finance-table">
                        <thead>
                          <tr>
                            <th>Lớp học</th>
                            <th>Sĩ số</th>
                            <th>Có mặt</th>
                            <th>Báo nghỉ</th>
                            <th>Chưa điểm danh</th>
                            <th>Suất cần nấu</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(servingPlan.classBreakdown || []).map((item) => (
                            <tr key={item.classroomId}>
                              <td>
                                <strong>{item.className}</strong>
                              </td>
                              <td>{item.totalEnrolledStudents}</td>
                              <td>{item.actualPresentStudents}</td>
                              <td>{item.absentCount}</td>
                              <td>{item.unmarkedCount}</td>
                              <td>
                                <strong>{item.recommendedServings} suất</strong>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <div className="finance-empty-box">
                    <strong>Chưa có dữ liệu suất ăn hôm nay</strong>
                  </div>
                )}
              </section>
            )}

            {/* 3. Định mức ngân sách bếp (Hiệu trưởng / Admin) */}
            {archiveSubview === 'finance' && canViewFinance && (
              <section className="finance-card">
                <div className="finance-card-header">
                  <div className="finance-card-title">
                    <h3>Cân đối Định mức Ngân sách Suất ăn trong ngày</h3>
                  </div>
                </div>
                {financialReport ? (
                  <div className="nt-kpi-grid" style={{ padding: '18px 20px' }}>
                    <div className="nt-kpi-card" style={{ cursor: 'default' }}>
                      <span className="nt-kpi-label">Suất ăn chuẩn bị</span>
                      <strong className="nt-kpi-val">{financialReport.totalRecommendedServings} suất</strong>
                      <small>
                        {financialReport.mealRateSource === 'not_configured'
                          ? `Chưa cấu hình tiền ăn trong Biểu phí kỳ ${financialReport.mealRatePeriod || ''}`
                          : `Định mức: ${Number(financialReport.standardMealRatePerStudent || 0).toLocaleString('vi-VN')} đ/trẻ/ngày (Biểu phí)`}
                      </small>
                    </div>
                    <div className="nt-kpi-card" style={{ cursor: 'default' }}>
                      <span className="nt-kpi-label">Ngân sách tiền ăn ngày</span>
                      <strong className="nt-kpi-val">
                        {Number(financialReport.totalMealRevenueBudget || 0).toLocaleString('vi-VN')} đ
                      </strong>
                      <small>
                        {financialReport.isOverMealBudget
                          ? 'Chi phí xuất kho VƯỢT mức tiền ăn thu của phụ huynh'
                          : financialReport.classesMissingMealRate?.length
                            ? `Thiếu biểu phí tiền ăn: ${financialReport.classesMissingMealRate.join(', ')}`
                            : 'Theo số trẻ có mặt thực tế'}
                      </small>
                    </div>
                    <div className="nt-kpi-card" style={{ cursor: 'default' }}>
                      <span className="nt-kpi-label">Chi phí đã xuất kho</span>
                      <strong className="nt-kpi-val text-amber">
                        {Number(financialReport.totalIngredientCost || 0).toLocaleString('vi-VN')} đ
                      </strong>
                      <small>{financialReport.exportTransactionsCount || 0} phiếu xuất kho</small>
                    </div>
                    <div className="nt-kpi-card" style={{ cursor: 'default' }}>
                      <span className="nt-kpi-label">Chênh lệch ngân sách</span>
                      <strong className={`nt-kpi-val ${financialReport.balance >= 0 ? 'text-emerald' : 'text-rose'}`}>
                        {Number(financialReport.balance || 0).toLocaleString('vi-VN')} đ
                      </strong>
                      <small>{financialReport.balance >= 0 ? 'Đang trong định mức' : 'Vượt định mức ngày'}</small>
                    </div>
                  </div>
                ) : (
                  <div className="finance-empty-box">
                    <strong>Chưa có báo cáo ngân sách bếp hôm nay</strong>
                  </div>
                )}
              </section>
            )}

            {/* 4. Thiết bị bếp & Đề xuất mua sắm */}
            {archiveSubview === 'equipment' && (
              <div className="nt-stack">
                <section className="finance-card">
                  <div className="finance-card-header">
                    <div className="finance-card-title">
                      <h3>Đề xuất Mua sắm &amp; Sửa chữa từ Bộ phận Bếp ({equipmentRequests.length})</h3>
                    </div>
                    {canManageMenuContent && (
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => {
                          setNewRequestForm({
                            requestCode: `YC-${Date.now().toString().slice(-6)}`,
                            requestType: 'equipment_new',
                            title: '',
                            items: [{ name: '', quantity: 1, unit: 'cái', estimatedCost: 0 }]
                          });
                          setShowNewRequestModal(true);
                        }}
                      >
                        <Icon name="plus" size={15} />
                        Tạo đề xuất bếp
                      </button>
                    )}
                  </div>

                  {equipmentRequests.length === 0 ? (
                    <div className="finance-empty-box">
                      <strong>Chưa có phiếu đề xuất nào từ nhà bếp</strong>
                    </div>
                  ) : (
                    <>
                      <div className="finance-table-wrap">
                        <table className="finance-table">
                          <thead>
                            <tr>
                              <th>Mã phiếu / Tiêu đề</th>
                              <th>Hạng mục đề xuất</th>
                              <th>Dự toán</th>
                              <th>Người lập</th>
                              <th>Trạng thái</th>
                              <th>Phê duyệt &amp; Ghi chú BGH</th>
                            </tr>
                          </thead>
                          <tbody>
                            {equipmentRequestPagination.rows.map((req) => (
                              <tr key={req._id}>
                                <td>
                                  <strong>{req.title}</strong>
                                  <div className="finance-subtext">{req.requestCode}</div>
                                </td>
                                <td>
                                  {req.items?.map((i) => `${i.name} (${i.quantity} ${i.unit})`).join(', ') || '—'}
                                </td>
                                <td>
                                  <strong>{Number(req.totalEstimatedCost || 0).toLocaleString('vi-VN')} đ</strong>
                                </td>
                                <td>{req.requestedByName || '—'}</td>
                                <td>
                                  <span
                                    className={`finance-status-pill ${
                                      req.status === 'approved'
                                        ? 'is-paid'
                                        : req.status === 'rejected'
                                          ? 'is-unpaid'
                                          : 'is-partial'
                                    }`}
                                  >
                                    {req.status === 'approved'
                                      ? 'Đã duyệt'
                                      : req.status === 'rejected'
                                        ? 'Từ chối'
                                        : 'Chờ duyệt'}
                                  </span>
                                </td>
                                <td>
                                  {req.status === 'pending' ? (
                                    canApproveKitchenRequest ? (
                                      <div className="classroom-actions">
                                        <button
                                          type="button"
                                          className="button button-approve-solid"
                                          onClick={() =>
                                            setRequestApproval({ request: req, status: 'approved', approvalNotes: '' })
                                          }
                                        >
                                          Duyệt
                                        </button>
                                        <button
                                          type="button"
                                          className="button button-secondary"
                                          onClick={() =>
                                            setRequestApproval({ request: req, status: 'rejected', approvalNotes: '' })
                                          }
                                        >
                                          Từ chối
                                        </button>
                                      </div>
                                    ) : (
                                      <span className="finance-subtext">Đang chờ Ban Giám hiệu duyệt</span>
                                    )
                                  ) : (
                                    <div>
                                      {req.approvedByName && (
                                        <div style={{ fontWeight: 600, fontSize: 12.5, color: '#0f172a' }}>
                                          Người duyệt: {req.approvedByName}
                                        </div>
                                      )}
                                      <span className="finance-subtext">{req.approvalNotes || '—'}</span>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <PaginationControls
                        pagination={equipmentRequestPagination}
                        total={equipmentRequests.length}
                        onPageChange={setEquipmentRequestPage}
                      />
                    </>
                  )}
                </section>

                {equipments.length > 0 && (
                  <section className="finance-card">
                    <div className="finance-card-header">
                      <div className="finance-card-title">
                        <h3>Danh sách Thiết bị Bếp hiện có ({equipments.length})</h3>
                      </div>
                    </div>
                    <div className="finance-table-wrap">
                      <table className="finance-table">
                        <thead>
                          <tr>
                            <th>Thiết bị</th>
                            <th>Mã</th>
                            <th>Vị trí</th>
                            <th>Tình trạng</th>
                          </tr>
                        </thead>
                        <tbody>
                          {equipmentPagination.rows.map((eq) => (
                            <tr key={eq._id}>
                              <td>
                                <strong>{eq.name}</strong>
                              </td>
                              <td>{eq.code}</td>
                              <td>{eq.location || '—'}</td>
                              <td>{eq.condition === 'good' ? 'Hoạt động tốt' : 'Cần bảo dưỡng'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <PaginationControls
                      pagination={equipmentPagination}
                      total={equipments.length}
                      onPageChange={setEquipmentPage}
                    />
                  </section>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB MỚI (UC-08): QUẢN LÝ ĐỐI TÁC NHÀ CUNG CẤP THỰC PHẨM & KIỂM SOÁT PHÁP LÝ VSATTP */}
        {activeTab === 'suppliers' && (
          <SupplierPartnerPanel
            canManage={canManageMenuContent}
            onFeedback={showFeedback}
            onSuppliersChanged={setSuppliers}
          />
        )}
      </div>

      {/* =====================================================================
       * CÁC HỘP THOẠI NHẬP LIỆU CHUẨN MỰC (NỀN TỐI TOÀN MÀN HÌNH, GỌN GÀNG)
       * ===================================================================== */}

      {/* 1. Modal Lập thực đơn tuần chung (1 chạm) */}
      <WeeklyMenuBuilderModal
        key={newMenuForm._builderSessionKey || 'weekly-builder'}
        isOpen={showNewMenuModal}
        mode="week"
        menuForm={newMenuForm}
        setMenuForm={setNewMenuForm}
        classrooms={classrooms}
        dishes={dishes}
        ingredients={availableRecipeIngredients}
        menuTemplates={menuTemplates}
        schoolAllergies={schoolAllergies}
        dietaryAlerts={classroomDietaryAlerts}
        blockedAllergens={classroomBlockedAllergens}
        allergenLabels={ALLERGEN_LABELS}
        thisMonday={thisMonday}
        nextMonday={nextMonday}
        addCalendarDays={addCalendarDays}
        getMonday={getMonday}
        initialCampus={menuCampusFilter}
        onChangeClassroom={changeMenuClassroom}
        onCopyTemplateMenu={handleCopyTemplateIntoBuilder}
        hasTemplateMenu={Boolean(templateMenuForBuilder?.days?.length)}
        onDishCreated={(created) =>
          setDishes((prev) => [created, ...prev.filter((d) => String(d._id) !== String(created._id))])
        }
        onSubmitWeek={handleSubmitWeekMenu}
        onClose={() => setShowNewMenuModal(false)}
        submitting={submitting}
      />

      {/* 2. Modal Sửa nhanh 1 ngày */}
      <WeeklyMenuBuilderModal
        key={showEditDayModal ? `single-day-${editingDayIndex}-${currentMenu?._id || ''}` : 'single-day-closed'}
        isOpen={showEditDayModal && Boolean(dailyMenuForm)}
        mode="single_day"
        menuForm={
          currentMenu
            ? {
                ...newMenuForm,
                classroomId: String(currentMenu.classroomId?._id || currentMenu.classroomId || ''),
                menuScope: currentMenu.menuScope || 'single',
                mealScheduleMode: currentMenu.mealScheduleMode || 'full_boarding_breakfast'
              }
            : newMenuForm
        }
        setMenuForm={setNewMenuForm}
        singleDayForm={dailyMenuForm}
        onChangeSingleDaySlot={updateDailyMenuMeal}
        onSaveSingleDay={handleSaveDailyMenu}
        isDetachingSingleClass={!isRegularTeacher && !isParent && menuDisplayMode !== 'shared' && Boolean(currentMenu?.sharedGroupKey)}
        classrooms={classrooms}
        dishes={dishes}
        ingredients={availableRecipeIngredients}
        blockedAllergens={classroomBlockedAllergens}
        allergenLabels={ALLERGEN_LABELS}
        onDishCreated={(created) =>
          setDishes((prev) => [created, ...prev.filter((d) => String(d._id) !== String(created._id))])
        }
        onClose={() => {
          setShowEditDayModal(false);
          setDailyMenuForm(null);
        }}
        submitting={submitting}
      />

      {/* 3a. Modal Phê duyệt & Công bố Thực đơn tuần (kèm Ghi chú phê duyệt BGH) */}
      {approveMenuModalOpen &&
        currentMenu &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !workflowBusyAction) setApproveMenuModalOpen(false);
            }}
          >
            <form
              className="content-card student-form nt-compact-modal nt-modal-shell"
              role="dialog"
              aria-modal="true"
              aria-label="Phê duyệt và công bố thực đơn tuần"
              onSubmit={(e) => {
                e.preventDefault();
                void handleMenuWorkflow('approve', approveNoteText);
              }}
            >
              <div className="card-heading nt-modal-header">
                <div>
                  <p className="card-kicker">PHÊ DUYỆT &amp; CÔNG BỐ THỰC ĐƠN</p>
                  <h2>Xác nhận công bố Thực đơn Tuần toàn trường</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={Boolean(workflowBusyAction)}
                  onClick={() => setApproveMenuModalOpen(false)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
              <div className="nt-modal-body">
                <div className="form-grid">
                  {isMenuCreatedByUserId(currentMenu, currentUserId) && (
                    <div
                      className="full-width"
                      role="alert"
                      style={{
                        padding: '10px 14px',
                        borderRadius: 10,
                        background: '#FFFBEB',
                        border: '1px solid #F59E0B',
                        color: '#92400E',
                        fontSize: 13
                      }}
                    >
                      <strong>Kiểm soát tự phê duyệt (Trường 1 cấp lãnh đạo):</strong> Bạn đang phê duyệt thực đơn do chính mình lập. Hệ thống bắt buộc ghi lý do giải trình tối thiểu{' '}
                      <strong>{MIN_SELF_APPROVAL_REASON_LENGTH} ký tự</strong> và tự động lưu vào Nhật ký Kiểm toán.
                    </div>
                  )}
                  {currentMenu.nutritionReviewWarnings?.length > 0 && (
                    <div className="full-width" role="alert">
                      <strong>Thực đơn còn {currentMenu.nutritionReviewWarnings.length} lưu ý dinh dưỡng — bắt buộc ghi giải trình để công bố:</strong>
                      <ul>
                        {currentMenu.nutritionReviewWarnings.map((w) => (
                          <li key={w}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <label className="full-width">
                    {isMenuCreatedByUserId(currentMenu, currentUserId)
                      ? `Lý do kiêm nhiệm tự phê duyệt thực đơn (bắt buộc tối thiểu ${MIN_SELF_APPROVAL_REASON_LENGTH} ký tự — ghi Nhật ký Kiểm toán)`
                      : currentMenu.nutritionReviewWarnings?.length > 0
                        ? 'Giải trình chuyên môn cho các lưu ý dinh dưỡng (bắt buộc, ít nhất 10 ký tự — gửi đồng bộ xuống Bếp, Giáo viên & Cổng Phụ huynh)'
                        : 'Ghi chú phê duyệt & lưu ý chuyên môn (gửi đồng bộ xuống Bếp, Giáo viên & Cổng Phụ huynh — không bắt buộc)'}
                    <textarea
                      rows={3}
                      maxLength={500}
                      required={
                        isMenuCreatedByUserId(currentMenu, currentUserId) ||
                        currentMenu.nutritionReviewWarnings?.length > 0
                      }
                      minLength={
                        isMenuCreatedByUserId(currentMenu, currentUserId)
                          ? MIN_SELF_APPROVAL_REASON_LENGTH
                          : currentMenu.nutritionReviewWarnings?.length > 0
                            ? 10
                            : undefined
                      }
                      value={approveNoteText}
                      onChange={(e) => setApproveNoteText(e.target.value)}
                      placeholder={
                        isMenuCreatedByUserId(currentMenu, currentUserId)
                          ? 'VD: Trường chưa có Bếp trưởng phụ trách nhập liệu nên Hiệu trưởng trực tiếp lập và thẩm định thực đơn tuần này.'
                          : 'Ví dụ: Đạt định mức dinh dưỡng Bộ GD&ĐT, lưu ý tách khay riêng cho bé dị ứng Giáp xác và Sữa bò.'
                      }
                    />
                  </label>
                </div>
              </div>
              <div className="form-actions nt-modal-footer">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={Boolean(workflowBusyAction)}
                  onClick={() => setApproveMenuModalOpen(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-approve-solid" disabled={Boolean(workflowBusyAction)}>
                  {workflowBusyAction === 'approve' ? 'Đang công bố...' : 'Xác nhận Phê duyệt & Công bố'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 3b. Modal Trả thực đơn về Bếp chỉnh sửa */}
      {returnMenuModalOpen &&
        currentMenu &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !workflowBusyAction) setReturnMenuModalOpen(false);
            }}
          >
            <form
              className="content-card student-form nt-compact-modal nt-modal-shell"
              role="dialog"
              aria-modal="true"
              aria-label="Trả thực đơn về Bếp chỉnh sửa"
              onSubmit={handleConfirmReturnMenu}
            >
              <div className="card-heading nt-modal-header">
                <div>
                  <p className="card-kicker">YÊU CẦU ĐIỀU CHỈNH THỰC ĐƠN</p>
                  <h2>Trả thực đơn về Trưởng / Phó bếp chỉnh sửa</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={Boolean(workflowBusyAction)}
                  onClick={() => setReturnMenuModalOpen(false)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
              <div className="nt-modal-body">
                <div className="form-grid">
                  <label className="full-width">
                    Nội dung cần điều chỉnh (gửi thông báo trực tiếp cho Bộ phận Bếp) *
                    <textarea
                      rows={3}
                      required
                      value={returnReasonText}
                      onChange={(e) => setReturnReasonText(e.target.value)}
                      placeholder="Ví dụ: Đổi món cá Thứ Tư sang thịt băm do trùng món Thứ Ba..."
                    />
                  </label>
                </div>
              </div>
              <div className="form-actions nt-modal-footer">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={Boolean(workflowBusyAction)}
                  onClick={() => setReturnMenuModalOpen(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={Boolean(workflowBusyAction)}>
                  {workflowBusyAction === 'return' ? 'Đang gửi...' : 'Xác nhận trả chỉnh sửa'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 4. Modal Thêm / Sửa / Nhân bản Món ăn (Sticky Header + Scrollable Body + Sticky Footer) */}
      {showNewDishModal &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !submitting) {
                setShowNewDishModal(false);
                setCloningDishSourceId(null);
              }
            }}
          >
            <form
              className="content-card student-form nt-wide-modal nt-modal-shell"
              role="dialog"
              aria-modal="true"
              aria-label="Cập nhật món ăn của trường"
              onSubmit={handleCreateDish}
            >
              <div className="card-heading nt-modal-header">
                <div>
                  <p className="card-kicker">
                    {cloningDishSourceId
                      ? 'NHÂN BẢN TỪ KHO CHUẨN KINDEXA SANG MÓN RIÊNG CỦA TRƯỜNG'
                      : 'DANH MỤC MÓN ĂN RIÊNG CỦA TRƯỜNG'}
                  </p>
                  <h2>
                    {cloningDishSourceId
                      ? 'Nhân bản & Tùy chỉnh món riêng cho trường'
                      : editingDishId
                        ? 'Cập nhật món ăn của trường'
                        : 'Thêm món ăn mới của trường'}
                  </h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={submitting}
                  onClick={() => {
                    setShowNewDishModal(false);
                    setCloningDishSourceId(null);
                  }}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              <div className="nt-modal-body">
                <div className="form-grid">
                  <label>
                    Tên món ăn *
                    <input
                      type="text"
                      required
                      value={newDishForm.name}
                      onChange={(e) => setNewDishForm({ ...newDishForm, name: e.target.value })}
                      placeholder="Ví dụ: Cá hồi sốt cam"
                    />
                  </label>
                  <label>
                    Nhóm bữa phục vụ *
                    <select
                      value={newDishForm.category}
                      onChange={(e) => setNewDishForm({ ...newDishForm, category: e.target.value })}
                    >
                      {Object.entries(DISH_CATEGORY_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Định lượng 1 suất (g/ml){' '}
                    {newDishForm.nutritionSourceMode === 'auto_from_ingredients' && liveDishModalComputed.hasValidRows
                      ? '(tự cộng từ nguyên liệu)'
                      : '*'}
                    <input
                      type="number"
                      min="10"
                      step="0.1"
                      required
                      className={
                        newDishForm.nutritionSourceMode === 'auto_from_ingredients' && liveDishModalComputed.hasValidRows
                          ? 'nutrition-readonly-input'
                          : undefined
                      }
                      readOnly={
                        newDishForm.nutritionSourceMode === 'auto_from_ingredients' && liveDishModalComputed.hasValidRows
                      }
                      value={
                        newDishForm.nutritionSourceMode === 'auto_from_ingredients' && liveDishModalComputed.hasValidRows
                          ? liveDishModalComputed.servingSizeGram
                          : newDishForm.servingSizeGram
                      }
                      onChange={(e) => setNewDishForm({ ...newDishForm, servingSizeGram: Number(e.target.value) })}
                    />
                  </label>
                  <label className="full-width">
                    Điểm nhấn dinh dưỡng (hiển thị trên bảng thực đơn)
                    <input
                      type="text"
                      value={newDishForm.nutritionQualityNote || ''}
                      onChange={(e) => setNewDishForm({ ...newDishForm, nutritionQualityNote: e.target.value })}
                      placeholder="Ví dụ: Giàu DHA, Canxi và Vitamin A tự nhiên..."
                    />
                  </label>
                </div>

                {/* BƯỚC 1: Bảng định lượng nguyên liệu 1 trẻ (chuẩn 100g Bộ Y tế — hiển thị rõ công thức nhân từng dòng) */}
                <div className="nt-slot-box" style={{ marginTop: 12 }}>
                  <div className="nt-slot-head" style={{ flexWrap: 'wrap', gap: 10 }}>
                    <div>
                      <strong>
                        Bảng định lượng nguyên liệu cho 1 trẻ ({newDishForm.ingredients.length} nguyên liệu)
                      </strong>
                      <small style={{ display: 'block', color: '#475569', fontSize: 12, marginTop: 2 }}>
                        Công thức chuẩn Bộ Y tế: <code>(Định lượng g hoặc ml ÷ 100) × Chỉ số / 100g</code> (làm tròn 1 chữ số thập phân).
                      </small>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {availableRecipeIngredients.length > 8 && (
                        <input
                          type="search"
                          value={recipeIngFilter}
                          onChange={(e) => setRecipeIngFilter(e.target.value)}
                          placeholder="Tìm nhanh nguyên liệu 100g..."
                          style={{
                            minHeight: 36,
                            padding: '5px 11px',
                            borderRadius: 9,
                            border: '1.5px solid #D8CA9E',
                            background: '#FFFFFF',
                            color: '#0F172A',
                            fontSize: 12.5,
                            width: 210
                          }}
                        />
                      )}
                      <button
                        type="button"
                        className="button button-primary"
                        disabled={newDishForm.ingredients.length >= availableRecipeIngredients.length}
                        onClick={() => {
                          setNewDishForm((old) => ({
                            ...old,
                            ingredients: [
                              ...old.ingredients,
                              {
                                ingredientId: '',
                                ingredientName: '',
                                quantity: 30,
                                unit: 'g'
                              }
                            ]
                          }));
                        }}
                      >
                        + Thêm nguyên liệu
                      </button>
                    </div>
                  </div>

                  {newDishForm.ingredients.length === 0 ? (
                    <small style={{ color: '#475569', display: 'block', padding: '6px 0', fontSize: 13 }}>
                      Bấm <strong>&ldquo;+ Thêm nguyên liệu&rdquo;</strong> rồi chọn thực phẩm từ danh mục chuẩn 100g Bộ Y tế để hệ thống tự động tính chính xác Kcal, Đạm (P), Béo (L), Tinh bột (G) và vi chất.
                    </small>
                  ) : (
                    newDishForm.ingredients.map((item, idx) => {
                      const matchedRow = liveDishModalComputed.rows.find((r) => r.rowIndex === idx);
                      const currentIng = availableRecipeIngredients.find(
                        (ing) => String(ing._id) === String(item.ingredientId)
                      );
                      const usedByOthers = new Set(
                        newDishForm.ingredients
                          .filter((_, r) => r !== idx && Boolean(newDishForm.ingredients[r]?.ingredientId))
                          .map((cur) => String(cur.ingredientId))
                      );
                      const qNorm = normalizeFoodKeyVi(recipeIngFilter);
                      const visibleSelectIngredients = qNorm
                        ? availableRecipeIngredients.filter(
                            (ing) =>
                              String(ing._id) === String(item.ingredientId) ||
                              normalizeFoodKeyVi(cleanFoodLabel(ing.name)).includes(qNorm)
                          )
                        : availableRecipeIngredients;

                      return (
                        <div key={`recipe-row-${idx}`} className="nutrition-recipe-card">
                          <div className="nutrition-recipe-row">
                            <select
                              required
                              aria-label={`Chọn nguyên liệu dòng ${idx + 1}`}
                              value={item.ingredientId}
                              onChange={(ev) => {
                                const sel = availableRecipeIngredients.find(
                                  (ing) => String(ing._id) === String(ev.target.value)
                                );
                                setNewDishForm((old) => ({
                                  ...old,
                                  ingredients: old.ingredients.map((cur, r) => {
                                    if (r !== idx) return cur;
                                    if (!sel) {
                                      return { ...cur, ingredientId: '', ingredientName: '' };
                                    }
                                    const nextUnit = inferPortionUnitForIngredient(sel);
                                    const hadPrevIng = Boolean(cur.ingredientId);
                                    const prevGrams = hadPrevIng
                                      ? resolveRecipeGramEquivalent(cur.quantity, cur.unit, currentIng).grams
                                      : Number(cur.quantity) || 0;
                                    const nextQty =
                                      hadPrevIng && prevGrams > 0
                                        ? round1(prevGrams)
                                        : !hadPrevIng && Number(cur.quantity) > 0 && cur.quantity !== 30
                                          ? round1(Number(cur.quantity))
                                          : inferDefaultPortionQuantity(sel, nextUnit);
                                    return {
                                      ingredientId: String(sel._id),
                                      ingredientName: sel.name,
                                      quantity: nextQty,
                                      unit: nextUnit
                                    };
                                  })
                                }));
                              }}
                            >
                              <option value="">-- Chọn nguyên liệu chuẩn 100g Bộ Y tế --</option>
                              {visibleSelectIngredients.map((ing) => {
                                const ref100 = ingredient100gLookupMap.get(String(ing._id));
                                return (
                                  <option
                                    key={ing._id}
                                    value={ing._id}
                                    disabled={usedByOthers.has(String(ing._id))}
                                  >
                                    {ing.isSystemStandard ? '★ ' : ''}
                                    {cleanFoodLabel(ing.name)}
                                    {ref100?.hasReference
                                      ? ` — ${ref100.calories} Kcal · P:${ref100.protein}g · L:${ref100.fat}g · G:${ref100.carbs}g /100g`
                                      : ` (${formatUnitVi(ing.unit, ing.name)} · chưa có chỉ số /100g)`}
                                  </option>
                                );
                              })}
                            </select>

                            <input
                              type="number"
                              min="0.1"
                              step="any"
                              required
                              aria-label={`Định lượng nguyên liệu dòng ${idx + 1}`}
                              placeholder="Định lượng"
                              value={item.quantity}
                              onChange={(ev) =>
                                setNewDishForm((old) => ({
                                  ...old,
                                  ingredients: old.ingredients.map((cur, r) =>
                                    r === idx ? { ...cur, quantity: ev.target.value } : cur
                                  )
                                }))
                              }
                            />

                            <select
                              aria-label={`Đơn vị tính dòng ${idx + 1}`}
                              value={item.unit || 'g'}
                              onChange={(ev) => {
                                const nextUnit = ev.target.value;
                                setNewDishForm((old) => ({
                                  ...old,
                                  ingredients: old.ingredients.map((cur, r) =>
                                    r === idx
                                      ? {
                                          ...cur,
                                          quantity: convertRecipeUnitQuantity(
                                            cur.quantity,
                                            cur.unit || 'g',
                                            nextUnit,
                                            currentIng
                                          ),
                                          unit: nextUnit
                                        }
                                      : cur
                                  )
                                }));
                              }}
                            >
                              {RECIPE_PORTION_UNIT_OPTIONS.map((uOpt) => (
                                <option key={uOpt.value} value={uOpt.value}>
                                  {uOpt.label}
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              className="button button-secondary"
                              onClick={() =>
                                setNewDishForm((old) => ({
                                  ...old,
                                  ingredients: old.ingredients.filter((_, r) => r !== idx)
                                }))
                              }
                            >
                              Xóa
                            </button>
                          </div>

                          {!item.ingredientId ? (
                            <div className="nutrition-recipe-formula is-empty">
                              <span>Hãy chọn tên nguyên liệu ở ô bên trái để tự động nhân hàm lượng chuẩn 100g.</span>
                            </div>
                          ) : matchedRow && !matchedRow.hasReference ? (
                            <div className="nutrition-recipe-formula is-missing-ref">
                              <span>
                                Nguyên liệu kho tự tạo này chưa khai báo chỉ số /100g (đang tính 0 Kcal). Hãy ưu tiên chọn nguyên liệu có dấu ★ Chuẩn Bộ Y tế hoặc khai báo chỉ số /100g.
                              </span>
                            </div>
                          ) : matchedRow ? (
                            <div className="nutrition-recipe-formula">
                              <span>
                                <strong>{matchedRow.formulaText}</strong>
                              </span>
                              {matchedRow.microSummaryText ? (
                                <small style={{ color: '#166534', fontWeight: 700 }}>
                                  Vi chất: {matchedRow.microSummaryText}
                                </small>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* BƯỚC 2: Tổng hợp Kcal - P - L - G & Vi chất (Khóa readOnly khi ở chế độ Tự động tính từ nguyên liệu) */}
                <div className="nt-slot-box" style={{ marginTop: 12 }}>
                  <div className="nt-slot-head" style={{ flexWrap: 'wrap', gap: 8 }}>
                    <strong>Phương thức tính Hàm lượng Dinh dưỡng (trên 1 suất trẻ)</strong>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className={`finance-filter-pill ${newDishForm.nutritionSourceMode === 'auto_from_ingredients' ? 'is-active' : ''}`}
                        onClick={() => setNewDishForm((prev) => ({ ...prev, nutritionSourceMode: 'auto_from_ingredients' }))}
                      >
                        Tự động tính từ định lượng nguyên liệu (chuẩn 100g Bộ Y tế)
                      </button>
                      <button
                        type="button"
                        className={`finance-filter-pill ${newDishForm.nutritionSourceMode === 'manual' ? 'is-active' : ''}`}
                        onClick={() =>
                          setNewDishForm((prev) => ({
                            ...prev,
                            nutritionSourceMode: 'manual',
                            calories: liveDishModalComputed.hasValidRows ? liveDishModalComputed.calories : prev.calories,
                            protein: liveDishModalComputed.hasValidRows ? liveDishModalComputed.protein : prev.protein,
                            fat: liveDishModalComputed.hasValidRows ? liveDishModalComputed.fat : prev.fat,
                            carbs: liveDishModalComputed.hasValidRows ? liveDishModalComputed.carbs : prev.carbs,
                            servingSizeGram: liveDishModalComputed.hasValidRows
                              ? liveDishModalComputed.servingSizeGram
                              : prev.servingSizeGram
                          }))
                        }
                      >
                        Nhập / chỉnh tay Kcal – P – L – G
                      </button>
                    </div>
                  </div>

                  {newDishForm.nutritionSourceMode === 'auto_from_ingredients' && (
                    <div className="nutrition-auto-lock-note" role="status">
                      Đang tự cộng dồn chính xác từ bảng nguyên liệu bên trên; chuyển sang Nhập tay nếu muốn tự điền.
                    </div>
                  )}

                  <div className="form-grid" style={{ marginTop: 10 }}>
                    <label>
                      Năng lượng (Kcal / suất) *
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        required
                        readOnly={newDishForm.nutritionSourceMode === 'auto_from_ingredients'}
                        className={
                          newDishForm.nutritionSourceMode === 'auto_from_ingredients'
                            ? 'nutrition-readonly-input'
                            : undefined
                        }
                        value={
                          newDishForm.nutritionSourceMode === 'auto_from_ingredients'
                            ? liveDishModalComputed.calories
                            : newDishForm.calories
                        }
                        onChange={(e) => setNewDishForm({ ...newDishForm, calories: Number(e.target.value) })}
                      />
                    </label>
                    <label>
                      Đạm — Protein P (g)
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        readOnly={newDishForm.nutritionSourceMode === 'auto_from_ingredients'}
                        className={
                          newDishForm.nutritionSourceMode === 'auto_from_ingredients'
                            ? 'nutrition-readonly-input'
                            : undefined
                        }
                        value={
                          newDishForm.nutritionSourceMode === 'auto_from_ingredients'
                            ? liveDishModalComputed.protein
                            : newDishForm.protein
                        }
                        onChange={(e) => setNewDishForm({ ...newDishForm, protein: Number(e.target.value) })}
                      />
                    </label>
                    <label>
                      Chất béo — Lipid L (g)
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        readOnly={newDishForm.nutritionSourceMode === 'auto_from_ingredients'}
                        className={
                          newDishForm.nutritionSourceMode === 'auto_from_ingredients'
                            ? 'nutrition-readonly-input'
                            : undefined
                        }
                        value={
                          newDishForm.nutritionSourceMode === 'auto_from_ingredients'
                            ? liveDishModalComputed.fat
                            : newDishForm.fat
                        }
                        onChange={(e) => setNewDishForm({ ...newDishForm, fat: Number(e.target.value) })}
                      />
                    </label>
                    <label>
                      Tinh bột — Glucid G (g)
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        readOnly={newDishForm.nutritionSourceMode === 'auto_from_ingredients'}
                        className={
                          newDishForm.nutritionSourceMode === 'auto_from_ingredients'
                            ? 'nutrition-readonly-input'
                            : undefined
                        }
                        value={
                          newDishForm.nutritionSourceMode === 'auto_from_ingredients'
                            ? liveDishModalComputed.carbs
                            : newDishForm.carbs
                        }
                        onChange={(e) => setNewDishForm({ ...newDishForm, carbs: Number(e.target.value) })}
                      />
                    </label>
                  </div>

                  {newDishForm.nutritionSourceMode === 'auto_from_ingredients' && liveDishModalComputed.hasValidRows && (
                    <div className="nutrition-micro-strip" aria-label="Tổng hợp vi chất tự động từ nguyên liệu">
                      <strong style={{ color: '#166534' }}>Vi chất tự cộng dồn / 1 suất:</strong>
                      <span className="nutrition-micro-chip">Canxi: {liveDishModalComputed.calciumMg} mg</span>
                      <span className="nutrition-micro-chip">Sắt: {liveDishModalComputed.ironMg} mg</span>
                      <span className="nutrition-micro-chip">Kẽm: {liveDishModalComputed.zincMg} mg</span>
                      <span className="nutrition-micro-chip">Chất xơ: {liveDishModalComputed.fiber} g</span>
                      <span className="nutrition-micro-chip">Vitamin A: {liveDishModalComputed.vitaminAMcg} mcg</span>
                      <span className="nutrition-micro-chip">Vitamin C: {liveDishModalComputed.vitaminCMg} mg</span>
                      <span className="nutrition-micro-chip">Vitamin D: {liveDishModalComputed.vitaminDMcg} mcg</span>
                      <span className="nutrition-micro-chip">Natri: {liveDishModalComputed.sodiumMg} mg</span>
                    </div>
                  )}

                  <div style={{ marginTop: 10 }}>
                    <NutritionBalanceWidget
                      mode="dish"
                      nutrition={
                        newDishForm.nutritionSourceMode === 'auto_from_ingredients'
                          ? liveDishModalComputed
                          : newDishForm
                      }
                      title="HÀM LƯỢNG DINH DƯỠNG 1 KHẨU PHẦN BÉ"
                    />
                  </div>
                </div>

                <div className="nt-slot-box" style={{ marginTop: '12px' }}>
                  <div className="nt-slot-head">
                    <strong>Dị nguyên có trong món (tự động nhận diện từ nguyên liệu &amp; bấm chọn thêm)</strong>
                  </div>
                  <div className="nt-chip-list">
                    {ALLERGEN_OPTIONS.map((al) => {
                      const autoHas =
                        newDishForm.nutritionSourceMode === 'auto_from_ingredients' &&
                        liveDishModalComputed.allergens.includes(al.value);
                      const active = autoHas || newDishForm.allergens.includes(al.value);
                      return (
                        <button
                          key={al.value}
                          type="button"
                          className={`nt-chip ${active ? 'is-selected' : ''}`}
                          onClick={() => {
                            if (autoHas) return;
                            setNewDishForm((prev) => ({
                              ...prev,
                              allergens: prev.allergens.includes(al.value)
                                ? prev.allergens.filter((v) => v !== al.value)
                                : [...prev.allergens, al.value]
                            }));
                          }}
                        >
                          {active ? '✓ ' : ''}
                          {al.label}
                          {autoHas ? ' (tự động)' : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="form-actions nt-modal-footer">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={submitting}
                  onClick={() => {
                    setShowNewDishModal(false);
                    setCloningDishSourceId(null);
                  }}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={submitting}>
                  {submitting
                    ? 'Đang lưu...'
                    : cloningDishSourceId
                      ? 'Lưu bản nhân bản riêng của trường'
                      : editingDishId
                        ? 'Lưu cập nhật'
                        : 'Thêm món ăn'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 5. Modal Nhập kho thực phẩm & Kiểm soát Hạn tiêu hủy theo Luật ATTP */}
      {showImportStockModal &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !submitting) setShowImportStockModal(false);
            }}
          >
            <form
              className="content-card student-form nt-compact-modal nt-modal-shell"
              role="dialog"
              aria-modal="true"
              aria-label="Nhập kho thực phẩm"
              onSubmit={handleImportStock}
            >
              <div className="card-heading nt-modal-header">
                <div>
                  <p className="card-kicker">BƯỚC 1 KIỂM THỰC ĐẦU VÀO · QUYẾT ĐỊNH 1246/QĐ-BYT</p>
                  <h2>Nhập kho Đồ tươi / Đồ khô &amp; Hạn tiêu hủy</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={submitting}
                  onClick={() => setShowImportStockModal(false)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              <div className="nt-modal-body">
                <div className="form-grid">
                  <label className="full-width">
                    <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span>Nguyên liệu nhập kho *</span>
                      {canManageIngredientCatalog && (
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ minHeight: '30px', padding: '0 10px', fontSize: '12px' }}
                          onClick={() => setShowNewIngredientModal(true)}
                        >
                          + Tạo nguyên liệu mới
                        </button>
                      )}
                    </span>
                    <select
                      required
                      value={importStockForm.ingredientId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        const found = availableRecipeIngredients.find((ing) => String(ing._id) === String(nextId));
                        const pol = found ? inferClientIngredientStoragePolicy(found) : null;
                        const nextMustVsattp = isHighRiskVsattpIngredient(found, pol);
                        const autoMatchedSup = nextMustVsattp
                          ? suppliers.find(
                              (s) =>
                                s.vsattpCompliance?.isEligibleForImport !== false &&
                                (!found?.category || (s.categories || []).includes(found.category))
                            ) || suppliers.find((s) => s.vsattpCompliance?.isEligibleForImport !== false)
                          : null;
                        setImportStockForm((prev) => {
                          const clearManual = nextMustVsattp && prev.supplierId === '__manual__';
                          const resolvedSupId = clearManual
                            ? autoMatchedSup?._id || ''
                            : prev.supplierId || autoMatchedSup?._id || '';
                          return {
                            ...prev,
                            ingredientId: nextId,
                            supplierId: resolvedSupId,
                            supplierName: clearManual
                              ? autoMatchedSup?.name || ''
                              : prev.supplierName || autoMatchedSup?.name || '',
                            storageMode: 'standard',
                            costPerUnit: found?.standardPrice || prev.costPerUnit,
                            expiryDate: pol ? computeSuggestedExpiryYmd(pol.maxStorageDays) : prev.expiryDate,
                            storageLocation: pol?.defaultLocation || prev.storageLocation
                          };
                        });
                      }}
                    >
                      <option value="">-- Chọn nguyên liệu --</option>
                      {availableRecipeIngredients.map((ing) => (
                        <option key={ing._id} value={ing._id}>
                          {ing.isSystemStandard ? '★ ' : ''}
                          {cleanFoodLabel(ing.name)} ({formatUnitVi(ing.unit, ing.name)})
                        </option>
                      ))}
                    </select>
                  </label>

                  {/* Thẻ Quy chuẩn Bảo quản Pháp lý tự động hiện khi chọn nguyên liệu */}
                  {selectedImportPolicy && (
                    <div
                      className="full-width"
                      style={{
                        padding: '10px 14px',
                        borderRadius: 10,
                        background: selectedImportPolicy.storageType === 'fresh' ? '#ECFDF5' : '#FFFBEB',
                        border:
                          selectedImportPolicy.storageType === 'fresh'
                            ? '1.5px solid #6EE7B7'
                            : '1.5px solid #FDE68A',
                        fontSize: 12.8,
                        color: '#0F172A'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                        <strong style={{ color: selectedImportPolicy.storageType === 'fresh' ? '#065F46' : '#92400E' }}>
                          {selectedImportPolicy.label}
                        </strong>
                        <span>Nhiệt độ chuẩn: <strong>{selectedImportPolicy.temp}</strong></span>
                      </div>
                      <div style={{ marginTop: 4, color: '#334155' }}>{selectedImportPolicy.rule}</div>

                      {selectedImportIngredient &&
                        ['meat', 'seafood'].includes(selectedImportIngredient.category) && (
                          <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className={`finance-filter-pill ${importStockForm.storageMode !== 'frozen' ? 'is-active' : ''}`}
                              onClick={() => {
                                const freshPol = inferClientIngredientStoragePolicy(selectedImportIngredient, '');
                                setImportStockForm((prev) => ({
                                  ...prev,
                                  storageMode: 'standard',
                                  expiryDate: computeSuggestedExpiryYmd(freshPol.maxStorageDays),
                                  storageLocation: freshPol.defaultLocation
                                }));
                              }}
                            >
                              Nhập tươi mát 0–4°C (Dùng trong ngày · Tối đa 1–2 ngày)
                            </button>
                            <button
                              type="button"
                              className={`finance-filter-pill ${importStockForm.storageMode === 'frozen' ? 'is-active' : ''}`}
                              onClick={() => {
                                const frozenPol = inferClientIngredientStoragePolicy(selectedImportIngredient, 'frozen');
                                setImportStockForm((prev) => ({
                                  ...prev,
                                  storageMode: 'frozen',
                                  expiryDate: computeSuggestedExpiryYmd(frozenPol.maxStorageDays),
                                  storageLocation: frozenPol.defaultLocation
                                }));
                              }}
                            >
                              Nhập cấp đông sâu ≤ -18°C (Tối đa 30 ngày)
                            </button>
                          </div>
                        )}
                    </div>
                  )}

                  <label>
                    Số lượng nhập *
                    <input
                      type="number"
                      min="0.001"
                      step="any"
                      required
                      value={importStockForm.quantity}
                      onChange={(e) => setImportStockForm({ ...importStockForm, quantity: e.target.value })}
                    />
                  </label>

                  <label>
                    Đơn giá nhập (VNĐ)
                    <input
                      type="number"
                      min="0"
                      value={importStockForm.costPerUnit}
                      onChange={(e) => setImportStockForm({ ...importStockForm, costPerUnit: e.target.value })}
                    />
                  </label>

                  <label>
                    Hạn sử dụng / Ngày bắt buộc tiêu hủy *
                    <input
                      type="date"
                      required
                      min={dateToInput(new Date())}
                      max={
                        selectedImportPolicy && importStockForm.enforceRegulationCap
                          ? computeSuggestedExpiryYmd(selectedImportPolicy.hardCapDays)
                          : undefined
                      }
                      value={importStockForm.expiryDate}
                      onChange={(e) => setImportStockForm({ ...importStockForm, expiryDate: e.target.value })}
                    />
                    {selectedImportPolicy && (
                      <small style={{ color: '#047857', fontWeight: 700, fontSize: 11.5 }}>
                        Đã tự tính theo định mức {selectedImportPolicy.maxStorageDays} ngày (trần {selectedImportPolicy.hardCapDays} ngày)
                      </small>
                    )}
                  </label>

                  <label className="full-width">
                    <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>Đối tác Nhà cung cấp (Kiểm thực VSATTP Bước 1) *</span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowImportStockModal(false);
                          switchTab('suppliers');
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: '#059669',
                          fontWeight: 700,
                          fontSize: 12,
                          cursor: 'pointer',
                          padding: 0
                        }}
                      >
                        Quản lý Đối tác VSATTP →
                      </button>
                    </span>
                    <select
                      required={selectedImportRequiresVsattp}
                      value={
                        selectedImportRequiresVsattp
                          ? importStockForm.supplierId === '__manual__'
                            ? ''
                            : importStockForm.supplierId || ''
                          : importStockForm.supplierId || (suppliers.length === 0 ? '__manual__' : '')
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__manual__' && !selectedImportRequiresVsattp) {
                          setImportStockForm({ ...importStockForm, supplierId: '__manual__', supplierName: '' });
                          return;
                        }
                        const chosen = suppliers.find((s) => String(s._id) === String(val));
                        setImportStockForm({
                          ...importStockForm,
                          supplierId: val,
                          supplierName: chosen?.name || ''
                        });
                      }}
                    >
                      <option value="">-- Chọn Đối tác NCC đã thẩm định VSATTP --</option>
                      {suppliers.map((sup) => {
                        const eligible = sup.vsattpCompliance?.isEligibleForImport !== false;
                        return (
                          <option key={sup._id} value={sup._id} disabled={!eligible}>
                            {eligible ? '[Đạt]' : '[Chưa đạt]'} [{sup.code}] {sup.name} — {sup.vsattpCompliance?.labelVi || 'Đạt'}
                          </option>
                        );
                      })}
                      {!selectedImportRequiresVsattp && (
                        <option value="__manual__">+ Nhập tên nhà cung cấp lẻ khác...</option>
                      )}
                    </select>
                    {selectedImportRequiresVsattp && eligibleVsattpSuppliersCount === 0 && (
                      <small role="alert" style={{ color: '#B91C1C', fontWeight: 700, fontSize: 12 }}>
                        Nhóm thực phẩm tươi sống / rủi ro cao bắt buộc chọn Đối tác có Giấy chứng nhận VSATTP còn hạn. Vui lòng thêm hoặc gia hạn tại tab Đối tác VSATTP.
                      </small>
                    )}
                  </label>

                  {!selectedImportRequiresVsattp &&
                    (suppliers.length === 0 || importStockForm.supplierId === '__manual__') && (
                      <label className="full-width">
                        Tên đơn vị cung cấp thực phẩm (Kiểm thực Bước 1 đạt) *
                        <input
                          type="text"
                          required
                          value={importStockForm.supplierName}
                          onChange={(e) => setImportStockForm({ ...importStockForm, supplierName: e.target.value })}
                          placeholder="Tên đơn vị cung ứng thực phẩm sạch"
                        />
                      </label>
                    )}

                  <label className="full-width">
                    Khu vực / Tủ bảo quản theo quy định *
                    <select
                      required
                      value={importStockForm.storageLocation}
                      onChange={(e) => setImportStockForm({ ...importStockForm, storageLocation: e.target.value })}
                    >
                      <option value="Kho mát thực phẩm tươi (0–4°C)">Kho mát thực phẩm tươi (0–4°C)</option>
                      <option value="Kho mát rau củ tươi (4–8°C)">Kho mát rau củ tươi (4–8°C)</option>
                      <option value="Tủ mát sữa & chế phẩm (2–6°C)">Tủ mát sữa &amp; chế phẩm (2–6°C)</option>
                      <option value="Tủ đông thực phẩm (-18°C)">Tủ đông thực phẩm (-18°C)</option>
                      <option value="Kho khô thoáng mát (Kệ cách sàn ≥ 15cm)">Kho khô thoáng mát (Kệ cách sàn ≥ 15cm)</option>
                      <option value="Kho khô gia vị (Kệ kín nắp)">Kho khô gia vị (Kệ kín nắp)</option>
                      <option value="Kho mát">Kho mát</option>
                      <option value="Kho lạnh 01">Kho lạnh 01</option>
                      <option value="Kho khô">Kho khô</option>
                      <option value="other">Vị trí khác...</option>
                    </select>
                  </label>

                  {importStockForm.storageLocation === 'other' && (
                    <label className="full-width">
                      Tên vị trí bảo quản cụ thể *
                      <input
                        type="text"
                        required
                        value={importStockForm.customStorageLocation}
                        onChange={(e) =>
                          setImportStockForm({ ...importStockForm, customStorageLocation: e.target.value })
                        }
                        placeholder="Ví dụ: Tủ đông số 3"
                      />
                    </label>
                  )}
                </div>
              </div>

              <div className="form-actions nt-modal-footer">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={submitting}
                  onClick={() => setShowImportStockModal(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={submitting}>
                  {submitting ? 'Đang nhập...' : 'Xác nhận kiểm thực & Nhập kho'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 6. Modal Xuất kho cho bếp */}
      {showExportStockModal &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !submitting) setShowExportStockModal(false);
            }}
          >
            <form
              className="content-card student-form nt-compact-modal nt-modal-shell"
              role="dialog"
              aria-modal="true"
              aria-label="Xuất nguyên liệu cho Bếp nấu"
              onSubmit={handleExportStock}
            >
              <div className="card-heading nt-modal-header">
                <div>
                  <p className="card-kicker">XUẤT KHO CHẾ BIẾN (FEFO)</p>
                  <h2>Xuất nguyên liệu cho Bếp nấu</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={submitting}
                  onClick={() => setShowExportStockModal(false)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              <div className="nt-modal-body">
                <div className="form-grid">
                  <label className="full-width">
                    Nguyên liệu cần xuất *
                    <select
                      required
                      value={exportStockForm.ingredientId}
                      onChange={(e) => setExportStockForm({ ...exportStockForm, ingredientId: e.target.value })}
                    >
                      <option value="">-- Chọn nguyên liệu --</option>
                      {ingredients.map((ing) => (
                        <option key={ing._id} value={ing._id}>
                          {cleanFoodLabel(ing.name)} ({formatUnitVi(ing.unit, ing.name)})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Số lượng xuất *
                    <input
                      type="number"
                      min="0.001"
                      step="any"
                      required
                      value={exportStockForm.quantity}
                      onChange={(e) => setExportStockForm({ ...exportStockForm, quantity: e.target.value })}
                    />
                  </label>
                  <label>
                    Dùng cho bữa ăn *
                    <select
                      value={exportStockForm.mealType}
                      onChange={(e) => setExportStockForm({ ...exportStockForm, mealType: e.target.value })}
                    >
                      {Object.entries(MEAL_TYPE_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="full-width">
                    Ghi chú xuất kho
                    <input
                      type="text"
                      value={exportStockForm.reason}
                      onChange={(e) => setExportStockForm({ ...exportStockForm, reason: e.target.value })}
                    />
                  </label>
                </div>
              </div>

              <div className="form-actions nt-modal-footer">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={submitting}
                  onClick={() => setShowExportStockModal(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={submitting}>
                  {submitting ? 'Đang xuất...' : 'Xác nhận xuất kho'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 7. Modal Hoàn trả nguyên liệu chưa dùng */}
      {showReturnLotModal &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !submitting) setShowReturnLotModal(false);
            }}
          >
            <form
              className="content-card student-form nt-compact-modal nt-modal-shell"
              role="dialog"
              aria-modal="true"
              aria-label="Hoàn trả nguyên liệu chưa qua chế biến"
              onSubmit={handleReturnUnusedFood}
            >
              <div className="card-heading nt-modal-header">
                <div>
                  <p className="card-kicker">HOÀN TRẢ NGUYÊN LIỆU NGUYÊN TRẠNG</p>
                  <h2>Cộng lại nguyên liệu chưa qua chế biến</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={submitting}
                  onClick={() => setShowReturnLotModal(false)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              <div className="nt-modal-body">
                <div className="form-grid">
                  <label className="full-width">
                    Phiếu xuất nguồn *
                    <select
                      required
                      value={returnFoodForm.sourceExportTransactionId}
                      onChange={(e) =>
                        setReturnFoodForm({
                          ...returnFoodForm,
                          sourceExportTransactionId: e.target.value,
                          inventoryId: '',
                          quantity: ''
                        })
                      }
                    >
                      <option value="">-- Chọn phiếu đã xuất --</option>
                      {exportTransactions.map((tx) => (
                        <option key={tx._id} value={tx._id}>
                          {new Date(tx.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false })} — {cleanFoodLabel(tx.ingredientName)} ({Math.abs(tx.quantity)}{' '}
                          {formatUnitVi(tx.unit, tx.ingredientName)})
                        </option>
                      ))}
                    </select>
                  </label>

                  {returnFoodForm.sourceExportTransactionId && (
                    <label className="full-width">
                      Lô hàng hoàn trả *
                      <select
                        required
                        value={returnFoodForm.inventoryId}
                        onChange={(e) =>
                          setReturnFoodForm({ ...returnFoodForm, inventoryId: e.target.value, quantity: '' })
                        }
                      >
                        <option value="">-- Chọn lô --</option>
                        {returnableLots.map((lot) => (
                          <option key={lot.inventoryId} value={lot.inventoryId}>
                            {lot.batchNumber} — tối đa {lot.remainingQuantity} {formatUnitVi(lot.unit)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <label>
                    Số lượng hoàn lại *
                    <input
                      type="number"
                      min="0.001"
                      step="any"
                      max={returnableLots.find((l) => l.inventoryId === returnFoodForm.inventoryId)?.remainingQuantity}
                      required
                      value={returnFoodForm.quantity}
                      onChange={(e) => setReturnFoodForm({ ...returnFoodForm, quantity: e.target.value })}
                    />
                  </label>

                  <label>
                    Lý do hoàn trả
                    <input
                      type="text"
                      value={returnFoodForm.reason}
                      onChange={(e) => setReturnFoodForm({ ...returnFoodForm, reason: e.target.value })}
                    />
                  </label>

                  <label className="full-width" style={{ display: 'flex', alignItems: 'center', gap: '10px', flexDirection: 'row' }}>
                    <input
                      type="checkbox"
                      required
                      checked={returnFoodForm.rawAndSafe}
                      onChange={(e) => setReturnFoodForm({ ...returnFoodForm, rawAndSafe: e.target.checked })}
                      style={{ width: '20px', height: '20px' }}
                    />
                    <span>Xác nhận nguyên liệu chưa sơ chế/nấu, còn hạn sử dụng và bảo quản an toàn.</span>
                  </label>
                </div>
              </div>

              <div className="form-actions nt-modal-footer">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={submitting}
                  onClick={() => setShowReturnLotModal(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={submitting}>
                  {submitting ? 'Đang hoàn...' : 'Cộng lại kho'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 8. Modal Lập Biên bản Tiêu hủy Thực phẩm Quá hạn / Hư hỏng (Luật ATTP 55/2010/QH12 & QĐ 1246/QĐ-BYT) */}
      {showDisposeLotModal &&
        (selectedInventoryLot || bulkDisposeExpiredMode) &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !submitting) {
                setShowDisposeLotModal(false);
                setBulkDisposeExpiredMode(false);
              }
            }}
          >
            <form
              className="content-card student-form nt-compact-modal nt-modal-shell"
              role="dialog"
              aria-modal="true"
              aria-label="Biên bản tiêu hủy thực phẩm không bảo đảm ATTP"
              onSubmit={handleDisposeLot}
            >
              <div className="card-heading nt-modal-header">
                <div>
                  <p className="card-kicker">BIÊN BẢN TIÊU HỦY THỰC PHẨM · LUẬT ATTP 55/2010/QH12 &amp; QĐ 1246/QĐ-BYT</p>
                  <h2>
                    {bulkDisposeExpiredMode
                      ? `Tiêu hủy đồng loạt ${storageLotCounts.expiredOnly} lô thực phẩm đã quá hạn`
                      : `Tiêu hủy lô ${cleanFoodLabel(selectedInventoryLot.ingredientName)} (${selectedInventoryLot.quantity} ${formatUnitVi(selectedInventoryLot.unit, selectedInventoryLot.ingredientName)})`}
                  </h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={submitting}
                  onClick={() => {
                    setShowDisposeLotModal(false);
                    setBulkDisposeExpiredMode(false);
                  }}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
              <div className="nt-modal-body">
                <div className="form-grid">
                  <label className="full-width">
                    Phân loại nguyên nhân bắt buộc tiêu hủy *
                    <select
                      value={disposeMetaForm.disposalReasonCode}
                      onChange={(e) =>
                        setDisposeMetaForm((prev) => ({ ...prev, disposalReasonCode: e.target.value }))
                      }
                    >
                      {DISPOSAL_REASON_OPTIONS_VI.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="full-width">
                    Biện pháp xử lý / tiêu hủy vệ sinh môi trường *
                    <select
                      value={disposeMetaForm.disposalMethod}
                      onChange={(e) =>
                        setDisposeMetaForm((prev) => ({ ...prev, disposalMethod: e.target.value }))
                      }
                    >
                      {DISPOSAL_METHOD_OPTIONS_VI.map((method) => (
                        <option key={method} value={method}>
                          {method}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="full-width">
                    Người chứng kiến tiêu hủy (Nhân viên Y tế / Ban Giám hiệu)
                    <input
                      type="text"
                      placeholder="Ví dụ: Cô Nguyễn Thị Mai (Nhân viên Y tế trường)"
                      value={disposeMetaForm.witnessName}
                      onChange={(e) =>
                        setDisposeMetaForm((prev) => ({ ...prev, witnessName: e.target.value }))
                      }
                    />
                  </label>
                  <label className="full-width">
                    Chi tiết tình trạng thực phẩm &amp; nội dung biên bản *
                    <textarea
                      rows={2}
                      required
                      value={disposeReason}
                      onChange={(e) => setDisposeReason(e.target.value)}
                      placeholder="Ghi rõ tình trạng cảm quan, hạn sử dụng để lưu hồ sơ thanh tra ATTP..."
                    />
                  </label>
                </div>
              </div>
              <div className="form-actions nt-modal-footer">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={submitting}
                  onClick={() => {
                    setShowDisposeLotModal(false);
                    setBulkDisposeExpiredMode(false);
                  }}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-danger" disabled={submitting}>
                  {submitting ? 'Đang lập biên bản...' : 'Xác nhận lập Biên bản Tiêu hủy'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 9. Modal Kiểm kê lô (Admin) */}
      {showReconcileLotModal &&
        selectedInventoryLot &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !submitting) setShowReconcileLotModal(false);
            }}
          >
            <form
              className="content-card student-form nt-compact-modal nt-modal-shell"
              role="dialog"
              aria-modal="true"
              aria-label="Kiểm kê lô thực phẩm"
              onSubmit={handleReconcileLot}
            >
              <div className="card-heading nt-modal-header">
                <div>
                  <p className="card-kicker">KIỂM KÊ THỰC TẾ</p>
                  <h2>
                    {cleanFoodLabel(selectedInventoryLot.ingredientName)} — Lô {selectedInventoryLot.batchNumber}
                  </h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={submitting}
                  onClick={() => setShowReconcileLotModal(false)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
              <div className="nt-modal-body">
                <div className="form-grid">
                  <label>
                    Số lượng thực tế đếm được ({formatUnitVi(selectedInventoryLot.unit, selectedInventoryLot.ingredientName)}) *
                    <input
                      type="number"
                      min="0"
                      step="any"
                      required
                      value={reconcileForm.actualQuantity}
                      onChange={(e) => setReconcileForm({ ...reconcileForm, actualQuantity: e.target.value })}
                    />
                  </label>
                  <label>
                    Ghi chú chênh lệch
                    <input
                      type="text"
                      value={reconcileForm.notes}
                      onChange={(e) => setReconcileForm({ ...reconcileForm, notes: e.target.value })}
                      placeholder="Ví dụ: Hao hụt tự nhiên"
                    />
                  </label>
                </div>
              </div>
              <div className="form-actions nt-modal-footer">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={submitting}
                  onClick={() => setShowReconcileLotModal(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={submitting}>
                  {submitting ? 'Đang lưu...' : 'Lưu biên bản kiểm kê'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 10. Modal Thêm nguyên liệu chuẩn */}
      {showNewIngredientModal &&
        canManageIngredientCatalog &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !submitting) setShowNewIngredientModal(false);
            }}
          >
            <form
              className="content-card student-form nt-compact-modal nt-modal-shell"
              role="dialog"
              aria-modal="true"
              aria-label="Thêm nguyên liệu kho"
              onSubmit={handleCreateIngredient}
            >
              <div className="card-heading nt-modal-header">
                <div>
                  <p className="card-kicker">DANH MỤC NGUYÊN LIỆU KHO CỦA TRƯỜNG</p>
                  <h2>Thêm nguyên liệu mới</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={submitting}
                  onClick={() => setShowNewIngredientModal(false)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
              <div className="nt-modal-body">
                <div className="form-grid">
                  <label className="full-width">
                    Tên nguyên liệu *
                    <input
                      type="text"
                      required
                      value={newIngredientForm.name}
                      onChange={(e) => setNewIngredientForm({ ...newIngredientForm, name: e.target.value })}
                      placeholder="Ví dụ: Thịt thăn heo sạch"
                    />
                  </label>
                  <label>
                    Nhóm thực phẩm *
                    <select
                      value={newIngredientForm.category}
                      onChange={(e) => setNewIngredientForm({ ...newIngredientForm, category: e.target.value })}
                    >
                      {Object.entries(INGREDIENT_CATEGORY_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Đơn vị tính *
                    <select
                      value={newIngredientForm.unit}
                      onChange={(e) => setNewIngredientForm({ ...newIngredientForm, unit: e.target.value })}
                    >
                      <option value="kg">kg</option>
                      <option value="g">g</option>
                      <option value="l">lít</option>
                      <option value="ml">ml</option>
                      <option value="piece">quả / cái</option>
                      <option value="box">hộp</option>
                      <option value="pack">gói</option>
                    </select>
                  </label>
                  <label>
                    Ngưỡng cảnh báo sắp hết *
                    <input
                      type="number"
                      min="0"
                      required
                      value={newIngredientForm.minStockAlert}
                      onChange={(e) => setNewIngredientForm({ ...newIngredientForm, minStockAlert: e.target.value })}
                    />
                  </label>
                  <label className="full-width">
                    Quy chuẩn bảo quản kho (Đồ tươi / Đồ khô)
                    <select
                      value={newIngredientForm.storageGroup || ''}
                      onChange={(e) => {
                        const grp = STORAGE_GROUP_OPTIONS_VI.find((g) => g.code === e.target.value);
                        setNewIngredientForm({
                          ...newIngredientForm,
                          storageGroup: e.target.value,
                          maxStorageDays: grp ? grp.maxStorageDays : ''
                        });
                      }}
                    >
                      <option value="">-- Tự động phân loại theo tên &amp; nhóm thực phẩm --</option>
                      {STORAGE_GROUP_OPTIONS_VI.map((grp) => (
                        <option key={grp.code} value={grp.code}>
                          {grp.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
              <details style={{ margin: '0 20px 12px' }}>
                <summary style={{ cursor: 'pointer', fontWeight: 700 }}>
                  Dinh dưỡng /100g (trường tự khai báo, ghi nguồn &quot;Trường tự khai báo&quot;)
                </summary>
                <div className="form-grid" style={{ marginTop: 10 }}>
                  {[
                    ['caloriesPer100g', 'Năng lượng (Kcal)'],
                    ['proteinPer100g', 'Đạm (g)'],
                    ['fatPer100g', 'Béo (g)'],
                    ['carbsPer100g', 'Bột đường (g)'],
                    ['fiberPer100g', 'Chất xơ (g)'],
                    ['calciumMgPer100g', 'Canxi (mg)'],
                    ['ironMgPer100g', 'Sắt (mg)'],
                    ['zincMgPer100g', 'Kẽm (mg)'],
                    ['vitaminAMcgPer100g', 'Vitamin A (mcg)'],
                    ['vitaminCMgPer100g', 'Vitamin C (mg)'],
                    ['vitaminDMcgPer100g', 'Vitamin D (mcg)'],
                    ['sodiumMgPer100g', 'Natri (mg)']
                  ].map(([key, label]) => (
                    <label key={key}>
                      {label}
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={newIngredientNutrition[key] ?? ''}
                        onChange={(e) => setNewIngredientNutrition((cur) => ({ ...cur, [key]: e.target.value }))}
                      />
                    </label>
                  ))}
                </div>
                <small style={{ color: '#64748B' }}>
                  Máy chủ kiểm tra: Kcal phải khớp 4×đạm + 9×béo + 4×bột đường; dị nguyên được tự gợi ý theo tên (tôm, cua, cá, lươn, trứng, sữa...).
                </small>
              </details>
              <div className="form-actions nt-modal-footer">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={submitting}
                  onClick={() => setShowNewIngredientModal(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={submitting}>
                  {submitting ? 'Đang lưu...' : 'Lưu nguyên liệu'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 11. Modal Quản lý danh mục nguyên liệu của trường (Có tìm kiếm & phân trang) */}
      {showIngredientManager &&
        canManageIngredientCatalog &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !submitting) {
                setEditingIngredient(null);
                setShowIngredientManager(false);
              }
            }}
          >
            <div
              className="content-card student-form nt-wide-modal nt-modal-shell"
              role="dialog"
              aria-modal="true"
              aria-label="Danh sách nguyên liệu kho của trường"
            >
              <div className="card-heading nt-modal-header">
                <div>
                  <p className="card-kicker">DANH MỤC KHO CỦA TRƯỜNG</p>
                  <h2>Danh sách Nguyên liệu ({filteredManagedIngredients.length})</h2>
                </div>
                <div className="classroom-actions">
                  {!editingIngredient && (
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => {
                        setShowIngredientManager(false);
                        setShowNewIngredientModal(true);
                      }}
                    >
                      + Thêm nguyên liệu
                    </button>
                  )}
                  <button
                    type="button"
                    className="button button-secondary modal-close-btn"
                    aria-label="Đóng"
                    disabled={submitting}
                    onClick={() => {
                      setEditingIngredient(null);
                      setShowIngredientManager(false);
                    }}
                  >
                    <Icon name="close" size={18} />
                  </button>
                </div>
              </div>

              <div className="nt-modal-body">
                {editingIngredient ? (
                  <form id="nt-edit-ing-form" onSubmit={handleUpdateIngredient}>
                    <div className="form-grid">
                      <label>
                        Tên nguyên liệu *
                        <input
                          type="text"
                          required
                          value={editingIngredient.name}
                          onChange={(e) => setEditingIngredient({ ...editingIngredient, name: e.target.value })}
                        />
                      </label>
                      <label>
                        Nhóm *
                        <select
                          value={editingIngredient.category}
                          onChange={(e) => setEditingIngredient({ ...editingIngredient, category: e.target.value })}
                        >
                          {Object.entries(INGREDIENT_CATEGORY_LABELS).map(([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Đơn vị *
                        <select
                          value={editingIngredient.unit}
                          onChange={(e) => setEditingIngredient({ ...editingIngredient, unit: e.target.value })}
                        >
                          <option value="kg">kg</option>
                          <option value="g">g</option>
                          <option value="l">lít</option>
                          <option value="ml">ml</option>
                          <option value="piece">quả / cái</option>
                          <option value="box">hộp</option>
                          <option value="pack">gói</option>
                        </select>
                      </label>
                      <label>
                        Ngưỡng cảnh báo tồn *
                        <input
                          type="number"
                          min="0"
                          required
                          value={editingIngredient.minStockAlert}
                          onChange={(e) => setEditingIngredient({ ...editingIngredient, minStockAlert: e.target.value })}
                        />
                      </label>
                    </div>
                  </form>
                ) : (
                  <>
                    <div style={{ marginBottom: 10 }}>
                      <input
                        type="search"
                        value={ingManagerSearch}
                        onChange={(e) => {
                          setIngManagerSearch(e.target.value);
                          setIngManagerPage(1);
                        }}
                        placeholder="Tìm tên nguyên liệu trong kho..."
                        style={{ maxWidth: 320 }}
                      />
                    </div>
                    <div className="finance-table-wrap">
                      <table className="finance-table">
                        <thead>
                          <tr>
                            <th>Tên nguyên liệu</th>
                            <th>Nhóm</th>
                            <th>Đơn vị</th>
                            <th>Ngưỡng cảnh báo</th>
                            <th>Thao tác</th>
                          </tr>
                        </thead>
                        <tbody>
                          {managedIngredientsPagination.rows.map((ing) => (
                            <tr key={ing._id}>
                              <td>
                                <strong>{cleanFoodLabel(ing.name)}</strong>
                              </td>
                              <td>{INGREDIENT_CATEGORY_LABELS[ing.category] || ing.category}</td>
                              <td>{formatUnitVi(ing.unit, ing.name)}</td>
                              <td>
                                {ing.minStockAlert} {formatUnitVi(ing.unit, ing.name)}
                              </td>
                              <td>
                                <div className="classroom-actions">
                                  <button
                                    type="button"
                                    className="button button-secondary"
                                    onClick={() => setEditingIngredient({ ...ing })}
                                  >
                                    Sửa
                                  </button>
                                  <button
                                    type="button"
                                    className="button button-danger"
                                    disabled={submitting}
                                    onClick={() => handleDeleteIngredient(ing)}
                                  >
                                    Xóa
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                          {!filteredManagedIngredients.length && (
                            <tr>
                              <td colSpan={5} style={{ textAlign: 'center' }}>
                                Không có nguyên liệu phù hợp.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                    <PaginationControls
                      pagination={managedIngredientsPagination}
                      total={filteredManagedIngredients.length}
                      onPageChange={setIngManagerPage}
                    />
                  </>
                )}
              </div>

              <div className="form-actions nt-modal-footer">
                {editingIngredient ? (
                  <>
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={submitting}
                      onClick={() => setEditingIngredient(null)}
                    >
                      Quay lại
                    </button>
                    <button type="submit" form="nt-edit-ing-form" className="button button-primary" disabled={submitting}>
                      {submitting ? 'Đang lưu...' : 'Lưu thay đổi'}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setShowIngredientManager(false)}
                  >
                    Đóng
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* 12. Modal Tạo đề xuất mua sắm / sửa chữa bếp */}
      {showNewRequestModal &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !submitting) setShowNewRequestModal(false);
            }}
          >
            <form
              className="content-card student-form nt-wide-modal nt-modal-shell"
              role="dialog"
              aria-modal="true"
              aria-label="Gửi đề xuất mua sắm / sửa chữa nhà bếp"
              onSubmit={handleCreateRequest}
            >
              <div className="card-heading nt-modal-header">
                <div>
                  <p className="card-kicker">ĐỀ XUẤT BỘ PHẬN BẾP</p>
                  <h2>Gửi đề xuất mua sắm / sửa chữa</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={submitting}
                  onClick={() => setShowNewRequestModal(false)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              <div className="nt-modal-body">
                <div className="form-grid">
                  <label>
                    Loại đề xuất *
                    <select
                      value={newRequestForm.requestType}
                      onChange={(e) => setNewRequestForm({ ...newRequestForm, requestType: e.target.value })}
                    >
                      <option value="equipment_new">Mua dụng cụ / tủ lưu mẫu / thiết bị mới</option>
                      <option value="equipment_repair">Sửa chữa thiết bị bếp</option>
                      <option value="ingredient_purchase">Mua bổ sung nguyên liệu</option>
                      <option value="cleaning_supplies">Vật tư vệ sinh / hộp lưu mẫu tiệt trùng</option>
                    </select>
                  </label>
                  <label>
                    Tiêu đề đề xuất *
                    <input
                      type="text"
                      required
                      value={newRequestForm.title}
                      onChange={(e) => setNewRequestForm({ ...newRequestForm, title: e.target.value })}
                      placeholder="Ví dụ: Bổ sung 30 hộp inox tiệt trùng lưu mẫu 24h"
                    />
                  </label>
                </div>

                <div className="nt-slot-box" style={{ marginTop: '14px' }}>
                  <div className="nt-slot-head">
                    <strong>Danh sách hạng mục đề xuất</strong>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() =>
                        setNewRequestForm((prev) => ({
                          ...prev,
                          items: [...prev.items, { name: '', quantity: 1, unit: 'cái', estimatedCost: 0 }]
                        }))
                      }
                    >
                      + Thêm dòng
                    </button>
                  </div>
                  {newRequestForm.items.map((item, idx) => (
                    <div key={idx} className="nutrition-request-item" style={{ marginTop: '8px' }}>
                      <input
                        type="text"
                        required={idx === 0}
                        placeholder="Tên hạng mục"
                        value={item.name}
                        onChange={(e) =>
                          setNewRequestForm((prev) => ({
                            ...prev,
                            items: prev.items.map((cur, i) => (i === idx ? { ...cur, name: e.target.value } : cur))
                          }))
                        }
                      />
                      <input
                        type="number"
                        min="1"
                        placeholder="SL"
                        value={item.quantity}
                        onChange={(e) =>
                          setNewRequestForm((prev) => ({
                            ...prev,
                            items: prev.items.map((cur, i) => (i === idx ? { ...cur, quantity: e.target.value } : cur))
                          }))
                        }
                      />
                      <input
                        type="text"
                        placeholder="ĐVT"
                        value={item.unit}
                        onChange={(e) =>
                          setNewRequestForm((prev) => ({
                            ...prev,
                            items: prev.items.map((cur, i) => (i === idx ? { ...cur, unit: e.target.value } : cur))
                          }))
                        }
                      />
                      <input
                        type="number"
                        min="0"
                        placeholder="Giá dự kiến (đ)"
                        value={item.estimatedCost}
                        onChange={(e) =>
                          setNewRequestForm((prev) => ({
                            ...prev,
                            items: prev.items.map((cur, i) =>
                              i === idx ? { ...cur, estimatedCost: e.target.value } : cur
                            )
                          }))
                        }
                      />
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() =>
                          setNewRequestForm((prev) => ({
                            ...prev,
                            items: prev.items.length > 1 ? prev.items.filter((_, i) => i !== idx) : prev.items
                          }))
                        }
                      >
                        Xóa
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="form-actions nt-modal-footer">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={submitting}
                  onClick={() => setShowNewRequestModal(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={submitting}>
                  {submitting ? 'Đang gửi...' : 'Gửi đề xuất'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 13. Modal Phê duyệt / Từ chối đề xuất bếp */}
      {requestApproval &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !submitting) setRequestApproval(null);
            }}
          >
            <form
              className="content-card student-form nt-compact-modal nt-modal-shell"
              role="dialog"
              aria-modal="true"
              aria-label="Phê duyệt đề xuất nhà bếp"
              onSubmit={handleApproveRequest}
            >
              <div className="card-heading nt-modal-header">
                <div>
                  <p className="card-kicker">PHÊ DUYỆT ĐỀ XUẤT BẾP</p>
                  <h2>{requestApproval.status === 'approved' ? 'Duyệt đề xuất' : 'Từ chối đề xuất'}</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={submitting}
                  onClick={() => setRequestApproval(null)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
              <div className="nt-modal-body">
                <div className="form-grid">
                  <label className="full-width">
                    {requestApproval.status === 'approved' ? 'Ghi chú duyệt (tùy chọn)' : 'Lý do từ chối *'}
                    <textarea
                      rows={3}
                      required={requestApproval.status === 'rejected'}
                      value={requestApproval.approvalNotes}
                      onChange={(e) => setRequestApproval({ ...requestApproval, approvalNotes: e.target.value })}
                    />
                  </label>
                </div>
              </div>
              <div className="form-actions nt-modal-footer">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={submitting}
                  onClick={() => setRequestApproval(null)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className={requestApproval.status === 'approved' ? 'button button-approve-solid' : 'button button-danger'}
                  disabled={submitting}
                >
                  {submitting ? 'Đang xử lý...' : 'Xác nhận'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
      {/* 14. Modal Chi tiết Khoa học, Cách nấu & Kỵ thực phẩm — Nút (i) */}
      <DishScientificDetailModal
        dish={scientificDetailDish}
        isOpen={Boolean(scientificDetailDish)}
        onClose={() => setScientificDetailDish(null)}
        allDishes={dishes}
        masterIngredients={availableRecipeIngredients}
        onEditDish={
          scientificDetailDish && !scientificDetailDish.isSystemTemplate && canManageDishes
            ? (target) => openEditDishModal(target)
            : null
        }
      />

      {/* 15. Modal Tra cứu 8 Văn bản Pháp quy Dinh dưỡng Bộ GD&ĐT & Bộ Y tế */}
      <NutritionLegalReferenceModal isOpen={legalModalOpen} onClose={() => setLegalModalOpen(false)} />
    </AppShell>
  );
}
