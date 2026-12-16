'use strict';

/**
 * @fileoverview Hằng số nghiệp vụ cho Module Dinh dưỡng & Xếp lịch Thực đơn Ngẫu nhiên của Trường (`nutrition.constants.js`).
 */

const DISH_SOURCE_MODES = Object.freeze({
  PRIORITIZE_SCHOOL: 'prioritize_school',
  BLEND_ALL: 'blend_all',
  SCHOOL_ONLY: 'school_only',
  PLATFORM_ONLY: 'platform_only'
});

const DISH_SOURCE_MODE_LABELS_VI = Object.freeze({
  prioritize_school: 'Ưu tiên Món riêng của trường + Bù Kho chuẩn Bộ Y tế',
  blend_all: 'Trộn ngẫu nhiên Món của trường & Kho chuẩn Bộ Y tế',
  school_only: 'Chỉ xếp Món riêng của trường',
  platform_only: 'Chỉ dùng Kho chuẩn Bộ Y tế'
});

const VALID_DISH_CATEGORIES = Object.freeze([
  'main_course',
  'stir_fry',
  'soup',
  'snack',
  'dessert',
  'beverage',
  'side_dish'
]);

const VALID_REGIONS = Object.freeze(['north', 'central', 'south', 'all_regions']);

const VALID_MEAL_SCHEDULE_MODES = Object.freeze(['standard_moet', 'full_boarding_breakfast']);

const VALID_INVENTORY_MODES = Object.freeze(['use_inventory', 'ignore_inventory']);

const VALID_SEASONS = Object.freeze(['all_year', 'spring_summer', 'autumn_winter']);

// Điểm thưởng ưu tiên để món riêng của trường chắc chắn lọt nhóm Top-K khi quay ngẫu nhiên
const SCHOOL_DISH_PRIORITY_BONUS = 65;

// Ngưỡng định mức năng lượng & tỷ lệ sinh năng lượng chuẩn mầm non theo từng nhóm món
// Dùng để tự động ước tính P:L:G hợp lý khi Bếp thêm nhanh món riêng mà không nhập từng gam nguyên liệu
const DEFAULT_CATEGORY_NUTRITION_PROFILES = Object.freeze({
  main_course: { calories: 250, servingSizeGram: 180, proteinShare: 0.18, fatShare: 0.27, carbsShare: 0.55 },
  stir_fry: { calories: 75, servingSizeGram: 80, proteinShare: 0.16, fatShare: 0.36, carbsShare: 0.48 },
  side_dish: { calories: 90, servingSizeGram: 90, proteinShare: 0.17, fatShare: 0.31, carbsShare: 0.52 },
  soup: { calories: 85, servingSizeGram: 160, proteinShare: 0.22, fatShare: 0.30, carbsShare: 0.48 },
  snack: { calories: 160, servingSizeGram: 150, proteinShare: 0.15, fatShare: 0.28, carbsShare: 0.57 },
  dessert: { calories: 65, servingSizeGram: 100, proteinShare: 0.08, fatShare: 0.10, carbsShare: 0.82 },
  beverage: { calories: 115, servingSizeGram: 180, proteinShare: 0.20, fatShare: 0.32, carbsShare: 0.48 }
});

const WEEKDAY_KEYS = Object.freeze(['monday', 'tuesday', 'wednesday', 'thursday', 'friday']);

const KITCHEN_MANAGER_ROLES = Object.freeze(['admin', 'chef', 'principal']);

module.exports = {
  DISH_SOURCE_MODES,
  DISH_SOURCE_MODE_LABELS_VI,
  VALID_DISH_CATEGORIES,
  VALID_REGIONS,
  VALID_MEAL_SCHEDULE_MODES,
  VALID_INVENTORY_MODES,
  VALID_SEASONS,
  SCHOOL_DISH_PRIORITY_BONUS,
  DEFAULT_CATEGORY_NUTRITION_PROFILES,
  WEEKDAY_KEYS,
  KITCHEN_MANAGER_ROLES
};
