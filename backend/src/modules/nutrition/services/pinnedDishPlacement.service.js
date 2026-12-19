'use strict';

/**
 * @fileoverview Tiện ích Ghim Món riêng của Trường vào Lịch tuần Ngẫu nhiên & Thống kê Nguồn Món (`pinnedDishPlacement.service.js`).
 */

const {
  createSeededRng,
  enrichDishScientificProfile,
  evaluateDayFoodCompatibility
} = require('../../../services/pediatricNutritionScienceService');
const { WEEKDAY_KEYS } = require('../nutrition.constants');

const round1 = (num) => Math.round((Number(num) || 0) * 10) / 10;

const toMealItem = (dish) => ({
  dishId: dish._id,
  dishName: dish.name,
  isSystemTemplate: Boolean(dish.isSystemTemplate),
  calories: Number(dish.calories) || 0,
  protein: Number(dish.protein) || 0,
  fat: Number(dish.fat) || 0,
  carbs: Number(dish.carbs) || 0,
  servingSizeGram: Number(dish.servingSizeGram) || 100,
  allergens: dish.allergens || []
});

const resolveTargetSlotForPinnedDish = (dish, mealScheduleMode) => {
  const cat = dish.category;
  const nameLower = String(dish.name || '').toLocaleLowerCase('vi-VN');
  const noteLower = String(dish.nutritionQualityNote || '').toLocaleLowerCase('vi-VN');
  const isMorningStyle =
    noteLower.includes('bữa sáng') ||
    /^(cháo|phở|bún|nui|súp|miến|mì |xôi|bánh cuốn|bánh mì|bánh bao|bánh canh|hủ tiếu)\b/.test(nameLower);
  if (cat === 'main_course') {
    if (mealScheduleMode === 'full_boarding_breakfast' && isMorningStyle) return 'breakfast';
    return 'mainDishes';
  }
  if (cat === 'soup') return 'soupDishes';
  if (cat === 'stir_fry' || cat === 'side_dish') return 'stirFryDishes';
  if (cat === 'dessert') return 'desserts';
  if (cat === 'beverage') return mealScheduleMode === 'full_boarding_breakfast' ? 'morningSnack' : 'afternoonSnack';
  return 'afternoonSnack';
};

/**
 * Đưa các món ăn riêng được trường ghim bắt buộc (`pinnedDishes`) vào các ngày ngẫu nhiên tương thích trong tuần.
 *
 * @param {Object} generated - Kết quả thực đơn từ `generateSmartWeeklyMenu`
 * @param {Array<Object>} pinnedDishes - Danh sách món ăn trường ghim
 * @param {Map<string, Object>} dishById - Bản đồ tra cứu toàn bộ món ăn theo ID
 * @param {string} targetAgeGroup - Nhóm tuổi mục tiêu
 * @param {string} mealScheduleMode - Khung bữa ăn (`full_boarding_breakfast` | `standard_moet`)
 * @param {number|null} [seed=null] - Hạt giống ngẫu nhiên tùy chọn
 * @returns {number} Số lượng món ghim đã được đặt thành công vào lịch tuần
 */
const applyPinnedDishesOntoGeneratedWeek = (
  generated,
  pinnedDishes = [],
  dishById = new Map(),
  targetAgeGroup = 'preschool',
  mealScheduleMode = 'full_boarding_breakfast',
  seed = null
) => {
  if (!pinnedDishes.length || !Array.isArray(generated?.days)) return 0;

  const rng = typeof createSeededRng === 'function' ? createSeededRng(seed) : Math.random;
  const alreadyPlacedSet = new Set();
  generated.days.forEach((day) => {
    const collect = (arr = []) => arr.forEach((it) => alreadyPlacedSet.add(String(it.dishId)));
    collect(day.breakfast?.items);
    collect(day.morningSnack?.items);
    collect(day.lunch?.mainDishes);
    collect(day.lunch?.stirFryDishes);
    collect(day.lunch?.soupDishes);
    collect(day.lunch?.desserts);
    collect(day.afternoonSnack?.items);
  });

  const occupiedSlotDaySet = new Set();
  let placedCount = 0;

  for (const rawDish of pinnedDishes) {
    const dish = enrichDishScientificProfile(rawDish);
    const dishIdStr = String(dish._id);
    if (alreadyPlacedSet.has(dishIdStr)) {
      placedCount += 1;
      continue;
    }

    const slotKey = resolveTargetSlotForPinnedDish(dish, mealScheduleMode);
    const dayIndices = [0, 1, 2, 3, 4];
    for (let i = dayIndices.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = dayIndices[i];
      dayIndices[i] = dayIndices[j];
      dayIndices[j] = tmp;
    }

    for (const dayIdx of dayIndices) {
      const lockKey = `${dayIdx}:${slotKey}`;
      if (occupiedSlotDaySet.has(lockKey)) continue;
      const day = generated.days[dayIdx];
      if (!day) continue;

      const hydrateIds = (items = []) => items.map((x) => dishById.get(String(x.dishId))).filter(Boolean);
      const candidateDaySlots = {
        breakfast: slotKey === 'breakfast' ? [dish] : hydrateIds(day.breakfast?.items),
        morningSnack: slotKey === 'morningSnack' ? [dish] : hydrateIds(day.morningSnack?.items),
        mainDishes: slotKey === 'mainDishes' ? [dish] : hydrateIds(day.lunch?.mainDishes),
        stirFryDishes: slotKey === 'stirFryDishes' ? [dish] : hydrateIds(day.lunch?.stirFryDishes),
        soupDishes: slotKey === 'soupDishes' ? [dish] : hydrateIds(day.lunch?.soupDishes),
        desserts: slotKey === 'desserts' ? [dish] : hydrateIds(day.lunch?.desserts),
        afternoonSnack: slotKey === 'afternoonSnack' ? [dish] : hydrateIds(day.afternoonSnack?.items)
      };

      const compat = evaluateDayFoodCompatibility(candidateDaySlots, targetAgeGroup);
      if (compat.hardBlocks.length > 0) continue;

      const item = toMealItem(dish);
      if (['mainDishes', 'stirFryDishes', 'soupDishes', 'desserts'].includes(slotKey)) {
        day.lunch[slotKey] = [item];
      } else {
        day[slotKey] = {
          items: [item],
          calories: item.calories,
          protein: item.protein,
          fat: item.fat,
          carbs: item.carbs
        };
      }

      const allLunch = [
        ...(day.lunch.mainDishes || []),
        ...(day.lunch.stirFryDishes || []),
        ...(day.lunch.soupDishes || []),
        ...(day.lunch.desserts || [])
      ];
      day.lunch.calories = Math.round(allLunch.reduce((s, x) => s + (x.calories || 0), 0));
      day.lunch.protein = round1(allLunch.reduce((s, x) => s + (x.protein || 0), 0));
      day.lunch.fat = round1(allLunch.reduce((s, x) => s + (x.fat || 0), 0));
      day.lunch.carbs = round1(allLunch.reduce((s, x) => s + (x.carbs || 0), 0));

      const allDayMeals = [
        ...(day.breakfast?.items || []),
        ...(day.morningSnack?.items || []),
        ...allLunch,
        ...(day.afternoonSnack?.items || [])
      ];
      day.totalCalories = Math.round(allDayMeals.reduce((s, x) => s + (x.calories || 0), 0));
      day.totalProtein = round1(allDayMeals.reduce((s, x) => s + (x.protein || 0), 0));
      day.totalFat = round1(allDayMeals.reduce((s, x) => s + (x.fat || 0), 0));
      day.totalCarbs = round1(allDayMeals.reduce((s, x) => s + (x.carbs || 0), 0));

      const dayKey = WEEKDAY_KEYS[dayIdx] || day.dayOfWeek;
      if (generated.planByIds?.[dayKey]) {
        generated.planByIds[dayKey][slotKey] = [dishIdStr];
      }

      occupiedSlotDaySet.add(lockKey);
      alreadyPlacedSet.add(dishIdStr);
      placedCount += 1;
      break;
    }
  }

  const activeDays = generated.days.filter((d) => d.totalCalories > 0);
  const div = activeDays.length || 1;
  generated.averageNutrition = {
    calories: Math.round(activeDays.reduce((s, d) => s + d.totalCalories, 0) / div),
    protein: round1(activeDays.reduce((s, d) => s + d.totalProtein, 0) / div),
    fat: round1(activeDays.reduce((s, d) => s + d.totalFat, 0) / div),
    carbs: round1(activeDays.reduce((s, d) => s + d.totalCarbs, 0) / div)
  };

  return placedCount;
};

/**
 * Thống kê số bữa sử dụng Món riêng của trường vs Kho chuẩn Bộ Y tế trong thực đơn tuần.
 *
 * @param {Array<Object>} days - Danh sách 5 ngày thực đơn
 * @param {Set<string>} schoolDishIdSet - Tập ID các món riêng của trường
 * @returns {{ schoolDishesUsedCount: number, distinctSchoolDishesUsedCount: number, platformDishesUsedCount: number }}
 */
const summarizeDishOriginBreakdown = (days = [], schoolDishIdSet = new Set()) => {
  let schoolMeals = 0;
  let platformMeals = 0;
  const distinctSchoolDishUsed = new Set();

  const inspectList = (items = []) => {
    for (const it of items) {
      const idStr = String(it?.dishId || '');
      if (!idStr) continue;
      if (schoolDishIdSet.has(idStr) || it.isSystemTemplate === false) {
        schoolMeals += 1;
        distinctSchoolDishUsed.add(idStr);
      } else {
        platformMeals += 1;
      }
    }
  };

  for (const day of days) {
    inspectList(day.breakfast?.items);
    inspectList(day.morningSnack?.items);
    inspectList(day.lunch?.mainDishes);
    inspectList(day.lunch?.stirFryDishes);
    inspectList(day.lunch?.soupDishes);
    inspectList(day.lunch?.desserts);
    inspectList(day.afternoonSnack?.items);
  }

  return {
    schoolDishesUsedCount: schoolMeals,
    distinctSchoolDishesUsedCount: distinctSchoolDishUsed.size,
    platformDishesUsedCount: platformMeals
  };
};

module.exports = {
  applyPinnedDishesOntoGeneratedWeek,
  summarizeDishOriginBreakdown
};
