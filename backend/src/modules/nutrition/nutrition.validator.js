'use strict';

/**
 * @fileoverview Kiểm duyệt & chuẩn hóa dữ liệu đầu vào cho Module Xếp thực đơn ngẫu nhiên & Tạo nhanh món riêng của trường.
 */

const { isValidObjectId } = require('../../utils/idValidation');
const { DIETARY_REGIME_PROFILES } = require('../../services/pediatricNutritionScienceService');
const { ALLERGEN_CODES, normalizeAllergen } = require('../../services/nutritionService');
const {
  DISH_SOURCE_MODES,
  VALID_DISH_CATEGORIES,
  VALID_REGIONS,
  VALID_MEAL_SCHEDULE_MODES,
  VALID_INVENTORY_MODES,
  VALID_SEASONS
} = require('./nutrition.constants');

/**
 * Quy đổi cả tham số cũ `dishScope` ('all' | 'school' | 'platform') lẫn tham số mới `dishSourceMode`
 * về 4 chế độ chuẩn hóa rõ ràng cho nhà trường.
 *
 * @param {Object} body - Dữ liệu request body
 * @param {boolean} hasSchoolDishes - Trường hiện đã có món ăn riêng hay chưa
 * @returns {string} Một trong 4 mã `DISH_SOURCE_MODES`
 */
const normalizeDishSourceMode = (body = {}, hasSchoolDishes = false) => {
  const rawMode = String(body.dishSourceMode || body.dishScope || '').trim();
  if (rawMode === DISH_SOURCE_MODES.PRIORITIZE_SCHOOL) return DISH_SOURCE_MODES.PRIORITIZE_SCHOOL;
  if (rawMode === DISH_SOURCE_MODES.BLEND_ALL) return DISH_SOURCE_MODES.BLEND_ALL;
  if (rawMode === DISH_SOURCE_MODES.SCHOOL_ONLY || rawMode === 'school') return DISH_SOURCE_MODES.SCHOOL_ONLY;
  if (rawMode === DISH_SOURCE_MODES.PLATFORM_ONLY || rawMode === 'platform') return DISH_SOURCE_MODES.PLATFORM_ONLY;
  // Tương thích ngược: khi gửi 'all' hoặc để trống, nếu trường đã tạo món riêng thì mặc định ưu tiên món của trường
  return hasSchoolDishes ? DISH_SOURCE_MODES.PRIORITIZE_SCHOOL : DISH_SOURCE_MODES.BLEND_ALL;
};

/**
 * Kiểm duyệt payload xếp thực đơn tuần ngẫu nhiên 5 ngày.
 *
 * @param {Object} body - Dữ liệu gửi lên từ client
 * @returns {Object} Tham số đã chuẩn hóa an toàn
 */
const validateRandomMenuInput = (body = {}) => {
  const dietaryRegime = body.dietaryRegime || 'balanced';
  if (!DIETARY_REGIME_PROFILES[dietaryRegime]) {
    const err = new Error('Chế độ dinh dưỡng không hợp lệ');
    err.statusCode = 422;
    throw err;
  }

  const inventoryMode = body.inventoryMode || 'ignore_inventory';
  if (!VALID_INVENTORY_MODES.includes(inventoryMode)) {
    const err = new Error('Chế độ đối chiếu kho không hợp lệ');
    err.statusCode = 422;
    throw err;
  }

  const pinnedDishIds = Array.isArray(body.pinnedDishIds)
    ? [...new Set(body.pinnedDishIds.map((id) => String(id || '').trim()).filter(isValidObjectId))].slice(0, 25)
    : [];

  const excludedAllergens = Array.isArray(body.excludedAllergens)
    ? [...new Set(body.excludedAllergens.map(normalizeAllergen).filter((c) => ALLERGEN_CODES.includes(c)))]
    : [];

  return {
    rawAgeGroup: body.targetAgeGroup,
    dietaryRegime,
    mealScheduleMode: VALID_MEAL_SCHEDULE_MODES.includes(body.mealScheduleMode)
      ? body.mealScheduleMode
      : 'full_boarding_breakfast',
    region: VALID_REGIONS.includes(body.region) ? body.region : 'all_regions',
    season: VALID_SEASONS.includes(body.season) ? body.season : 'all_year',
    inventoryMode,
    strictStockOnly: Boolean(body.strictStockOnly),
    applyScope: body.applyScope || 'school_wide',
    classroomId: body.classroomId && isValidObjectId(body.classroomId) ? String(body.classroomId) : null,
    rawBodyForDishMode: body,
    fallbackMissingSlotsToPlatform: body.fallbackMissingSlotsToPlatform !== false,
    pinnedDishIds,
    respectSchoolAllergies: body.respectSchoolAllergies ?? true,
    excludedAllergens,
    headcountOverride: Number(body.headcountOverride) > 0 ? Math.round(Number(body.headcountOverride)) : null,
    campusCode: body.campusCode || body.campus || null,
    seed: typeof body.seed === 'number' && Number.isFinite(body.seed) ? body.seed : null
  };
};

/**
 * Kiểm duyệt payload tạo nhanh món ăn riêng của trường ngay trong Studio lập thực đơn.
 *
 * @param {Object} body - Dữ liệu món ăn mới của trường
 * @returns {Object} Dữ liệu đã chuẩn hóa
 */
const validateQuickSchoolDishInput = (body = {}) => {
  const name = String(body.name || '').trim();
  if (!name || name.length < 2 || name.length > 160) {
    const err = new Error('Vui lòng nhập tên món ăn của trường (từ 2 đến 160 ký tự).');
    err.statusCode = 400;
    throw err;
  }

  const category = VALID_DISH_CATEGORIES.includes(body.category) ? body.category : 'main_course';
  const region = VALID_REGIONS.includes(body.region) ? body.region : 'all_regions';

  const rawAllergens = Array.isArray(body.allergens) ? body.allergens : [];
  const allergens = [...new Set(rawAllergens.map(normalizeAllergen).filter(Boolean))];
  const invalidAllergens = allergens.filter((code) => !ALLERGEN_CODES.includes(code));
  if (invalidAllergens.length > 0) {
    const err = new Error(`Dị nguyên không hợp lệ: ${invalidAllergens.join(', ')}`);
    err.statusCode = 400;
    throw err;
  }

  const servingSizeGram = Number(body.servingSizeGram);
  if (body.servingSizeGram !== undefined && body.servingSizeGram !== '' && (!Number.isFinite(servingSizeGram) || servingSizeGram < 5 || servingSizeGram > 800)) {
    const err = new Error('Khối lượng 1 khẩu phần mầm non phải nằm trong khoảng 5g đến 800g (g/ml).');
    err.statusCode = 422;
    throw err;
  }

  return {
    name,
    category,
    region,
    mealHint: body.mealHint === 'breakfast' ? 'breakfast' : 'general',
    servingSizeGram: Number.isFinite(servingSizeGram) && servingSizeGram >= 5 ? Math.round(servingSizeGram) : null,
    calories: body.calories !== undefined && body.calories !== '' ? Number(body.calories) : null,
    protein: body.protein !== undefined && body.protein !== '' ? Number(body.protein) : null,
    fat: body.fat !== undefined && body.fat !== '' ? Number(body.fat) : null,
    carbs: body.carbs !== undefined && body.carbs !== '' ? Number(body.carbs) : null,
    allergens,
    isAllergyAlternative: Boolean(body.isAllergyAlternative),
    ageGroup: Array.isArray(body.ageGroup) && body.ageGroup.length ? body.ageGroup : ['all'],
    recipe: String(body.recipe || '').trim().slice(0, 2000),
    nutritionQualityNote: String(body.nutritionQualityNote || '').trim().slice(0, 300),
    sourceTemplateId: body.sourceTemplateId && isValidObjectId(body.sourceTemplateId) ? String(body.sourceTemplateId) : null,
    ingredients: Array.isArray(body.ingredients) ? body.ingredients : []
  };
};

module.exports = {
  normalizeDishSourceMode,
  validateRandomMenuInput,
  validateQuickSchoolDishInput
};
