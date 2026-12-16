'use strict';

/**
 * @fileoverview Dịch vụ Tạo nhanh Món ăn Riêng của Trường (`schoolDishQuickCreate.service.js`).
 *
 * Mục đích nghiệp vụ:
 * - Cho phép Bếp trưởng / Ban Giám hiệu / Quản trị trường thêm ngay món ăn đặc thù của trường
 *   trực tiếp trong lúc đang mở Studio Lập Thực đơn Tuần & Xếp lịch ngẫu nhiên mà không bị gián đoạn.
 * - Hỗ trợ linh hoạt cả 2 cách:
 *   1. Tạo siêu tốc (chỉ cần Tên món + Nhóm bữa + Dị nguyên/Kcal tùy chọn -> hệ thống tự ước tính P:L:G chuẩn Nhi khoa).
 *   2. Tạo từ định lượng nguyên liệu chuẩn 100g hoặc nhân bản từ món chuẩn Bộ Y tế.
 */

const Dish = require('../../../models/zone5_nutrition/Dish');
const IngredientMaster = require('../../../models/zone5_nutrition/IngredientMaster');
const { computeDishNutritionFromIngredients } = require('../../../services/platformNutritionLibraryService');
const { enrichDishScientificProfile } = require('../../../services/pediatricNutritionScienceService');
const { ALLERGEN_CODES } = require('../../../services/nutritionService');
const { suggestAllergensFromName } = require('../../../services/ingredientNutritionInputService');
const { isValidObjectId } = require('../../../utils/idValidation');
const { DEFAULT_CATEGORY_NUTRITION_PROFILES } = require('../nutrition.constants');

const round1 = (num) => Math.round((Number(num) || 0) * 10) / 10;

/**
 * Ước tính cân đối Đạm (P) - Béo (L) - Tinh bột (G) từ tổng Kcal và nhóm bữa ăn mầm non
 * theo công thức sinh năng lượng chuẩn `4P + 9L + 4G = Kcal`.
 *
 * @param {string} category - Nhóm món ăn (`main_course`, `soup`, `stir_fry`, `snack`, `dessert`, `beverage`, `side_dish`)
 * @param {number|null} inputCalories - Năng lượng người dùng nhập (nếu bỏ trống sẽ lấy mức chuẩn theo nhóm món)
 * @param {string} mealHint - Gợi ý bữa (`'breakfast'` hoặc `'general'`)
 * @returns {{ calories: number, protein: number, fat: number, carbs: number, servingSizeGram: number }}
 */
const estimateBalancedMacrosForCategory = (category, inputCalories = null, mealHint = 'general') => {
  const baseProfile =
    DEFAULT_CATEGORY_NUTRITION_PROFILES[category] || DEFAULT_CATEGORY_NUTRITION_PROFILES.main_course;
  const defaultKcal =
    category === 'main_course' && mealHint === 'breakfast' ? 215 : baseProfile.calories;
  const calories =
    Number.isFinite(inputCalories) && inputCalories > 0 ? Math.round(inputCalories) : defaultKcal;

  const protein = round1((calories * baseProfile.proteinShare) / 4);
  const fat = round1((calories * baseProfile.fatShare) / 9);
  const remainingKcal = Math.max(0, calories - protein * 4 - fat * 9);
  const carbs = round1(remainingKcal / 4);
  const minGramForMacros = Math.ceil(protein + fat + carbs + 15);
  const servingSizeGram = Math.max(baseProfile.servingSizeGram, minGramForMacros);

  return { calories, protein, fat, carbs, servingSizeGram };
};

/**
 * Kiểm tra an toàn lứa tuổi mầm non đối với mật ong (< 12 tháng) và quả tròn nguyên hạt (< 24 tháng).
 *
 * @param {Object} scientific - Hồ sơ khoa học đã suy diễn của món ăn
 * @param {string[]} ageGroup - Nhóm tuổi áp dụng
 */
const assertQuickDishAgeSafety = (scientific = {}, ageGroup = ['all']) => {
  const ages = new Set(Array.isArray(ageGroup) && ageGroup.length ? ageGroup : ['all']);
  const tags = new Set(scientific.foodSafetyTags || []);
  if (tags.has('honey_botulism_risk') && (ages.has('6-12m') || ages.has('all'))) {
    // Tự động giới hạn độ tuổi an toàn >= 1 tuổi cho món có mật ong khi tạo nhanh để bảo vệ lớp Nhũ nhi
    return ['1-2', '2-3', '3-4', '4-5', '5-6'];
  }
  if (tags.has('whole_round_fruit_choking_risk') && (ages.has('6-12m') || ages.has('1-2') || ages.has('all'))) {
    return ['2-3', '3-4', '4-5', '5-6'];
  }
  return [...ages];
};

/**
 * Tạo mới món ăn riêng của nhà trường (`isSystemTemplate: false`, gắn chặt `tenantId`).
 *
 * @param {Object} context - Ngữ cảnh xác thực `{ tenantId }`
 * @param {Object} validated - Dữ liệu đầu vào từ `validateQuickSchoolDishInput`
 * @returns {Promise<Object>} Bản ghi món ăn mới đã làm giàu hồ sơ khoa học
 */
const createQuickSchoolDish = async ({ tenantId }, validated) => {
  if (!tenantId || !isValidObjectId(tenantId)) {
    const err = new Error('Không xác định được trường học hiện tại để lưu món ăn riêng.');
    err.statusCode = 403;
    throw err;
  }

  // Bước 1: Kiểm tra trùng tên món ăn trong phạm vi riêng của trường (Compound Index { tenantId, name })
  const duplicate = await Dish.exists({
    tenantId,
    name: validated.name
  });
  if (duplicate) {
    const err = new Error(`Món "${validated.name}" đã có trong danh mục món riêng của trường.`);
    err.statusCode = 409;
    throw err;
  }

  // Bước 2: Nếu có đính kèm nguyên liệu chuẩn 100g -> gom truy vấn 1 lần bằng $in (chống N+1 query)
  const validIngRows = (validated.ingredients || []).filter(
    (row) => row && isValidObjectId(row.ingredientId) && Number(row.quantity) > 0
  );
  let computedFromIngs = null;
  if (validIngRows.length > 0) {
    const ingIds = [...new Set(validIngRows.map((r) => String(r.ingredientId)))];
    const masters = await IngredientMaster.find({
      _id: { $in: ingIds },
      $or: [{ tenantId }, { tenantId: null, isSystemStandard: true }]
    }).lean();
    const masterById = new Map(masters.map((m) => [String(m._id), m]));
    computedFromIngs = computeDishNutritionFromIngredients(validIngRows, masterById);
  }

  // Bước 3: Tính toán hoặc tự ước tính Kcal - Đạm - Béo - Tinh bột chuẩn mầm non
  const useAutoIng = Boolean(computedFromIngs && computedFromIngs.ingredients.length > 0);
  const hasExplicitMacros =
    Number(validated.protein) > 0 || Number(validated.fat) > 0 || Number(validated.carbs) > 0;
  const estimated = estimateBalancedMacrosForCategory(
    validated.category,
    validated.calories,
    validated.mealHint
  );

  const calories = useAutoIng
    ? computedFromIngs.totals.calories
    : hasExplicitMacros && Number(validated.calories) > 0
      ? Math.round(validated.calories)
      : estimated.calories;
  const protein = useAutoIng
    ? computedFromIngs.totals.protein
    : hasExplicitMacros
      ? round1(validated.protein)
      : estimated.protein;
  const fat = useAutoIng
    ? computedFromIngs.totals.fat
    : hasExplicitMacros
      ? round1(validated.fat)
      : estimated.fat;
  const carbs = useAutoIng
    ? computedFromIngs.totals.carbs
    : hasExplicitMacros
      ? round1(validated.carbs)
      : estimated.carbs;
  const servingSizeGram = useAutoIng
    ? computedFromIngs.totals.servingSizeGram
    : validated.servingSizeGram || estimated.servingSizeGram;

  // Bước 4: Tự động gợi ý & hợp nhất nhãn dị nguyên từ tên món + nguyên liệu để bảo vệ trẻ dị ứng
  const inferredAllergens = (suggestAllergensFromName(validated.name) || []).filter((c) =>
    ALLERGEN_CODES.includes(c)
  );
  const mergedAllergens = [
    ...new Set([
      ...validated.allergens,
      ...inferredAllergens,
      ...(useAutoIng ? computedFromIngs.allergens.filter((c) => ALLERGEN_CODES.includes(c)) : [])
    ])
  ];

  // Bước 5: Làm giàu hồ sơ khoa học (sơ chế, 4 bước nấu, độ thô 3 lứa tuổi, lưu mẫu 24h QĐ 1246/BYT)
  const scientific = enrichDishScientificProfile({
    name: validated.name,
    category: validated.category,
    region: validated.region,
    calories,
    protein,
    fat,
    carbs,
    allergens: mergedAllergens,
    recipe: validated.recipe,
    ingredients: useAutoIng ? computedFromIngs.ingredients : []
  });
  const safeAgeGroup = assertQuickDishAgeSafety(scientific, validated.ageGroup);

  const created = await Dish.create({
    tenantId,
    isSystemTemplate: false,
    sourceTemplateId: validated.sourceTemplateId || null,
    name: validated.name,
    category: validated.category,
    region: validated.region,
    ageGroup: safeAgeGroup,
    isAllergyAlternative: validated.isAllergyAlternative,
    calories,
    protein,
    fat,
    carbs,
    fiber: useAutoIng ? computedFromIngs.totals.fiber : 0,
    calciumMg: useAutoIng ? computedFromIngs.totals.calciumMg : 0,
    ironMg: useAutoIng ? computedFromIngs.totals.ironMg : 0,
    zincMg: useAutoIng ? computedFromIngs.totals.zincMg : 0,
    vitaminAMcg: useAutoIng ? computedFromIngs.totals.vitaminAMcg : 0,
    vitaminCMg: useAutoIng ? computedFromIngs.totals.vitaminCMg : 0,
    vitaminDMcg: useAutoIng ? computedFromIngs.totals.vitaminDMcg : 0,
    sodiumMg: useAutoIng ? computedFromIngs.totals.sodiumMg : 0,
    servingSizeGram,
    grossPurchaseGram: useAutoIng ? computedFromIngs.totals.grossPurchaseGram : servingSizeGram,
    nutritionSourceMode: useAutoIng ? 'auto_from_ingredients' : 'manual',
    nutritionQualityNote: validated.nutritionQualityNote || 'Món ăn đặc trưng riêng của nhà trường',
    recipe: validated.recipe,
    allergens: mergedAllergens,
    ingredients: useAutoIng ? computedFromIngs.ingredients : [],
    prepInstructions: scientific.prepInstructions,
    cookingSteps: scientific.cookingSteps,
    textureByAge: scientific.textureByAge,
    sampleRetentionRule: scientific.sampleRetentionRule,
    primaryProteinGroup: scientific.primaryProteinGroup,
    suitableDietModes: scientific.suitableDietModes,
    micronutrientHighlights: scientific.micronutrientHighlights,
    foodSafetyTags: scientific.foodSafetyTags,
    dietaryFlags: scientific.dietaryFlags,
    servingTextureLevel: scientific.servingTextureLevel,
    incompatibilities: scientific.incompatibilities,
    foodSafetyNote: scientific.foodSafetyNote,
    legalBasisCodes: scientific.legalBasisCodes,
    legalCitationSummary: scientific.legalCitationSummary,
    status: 'active'
  });

  return enrichDishScientificProfile(created.toObject());
};

module.exports = {
  estimateBalancedMacrosForCategory,
  createQuickSchoolDish
};
