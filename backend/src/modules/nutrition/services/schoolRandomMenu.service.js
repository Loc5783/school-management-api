'use strict';

/**
 * @fileoverview Dịch vụ Xếp lịch Thực đơn Tuần Ngẫu nhiên Kết hợp Món riêng của Trường (`schoolRandomMenu.service.js`).
 *
 * Giải quyết nhu cầu thực tế tại các trường mầm non:
 * - Hỗ trợ 4 chế độ nguồn món:
 *   1. `prioritize_school` (Mặc định khi trường có món riêng): Ưu tiên xếp món riêng của trường rải đều ngẫu nhiên
 *      trong tuần (không lặp món), đồng thời tự bù món chuẩn Bộ Y tế vào các bữa trường chưa có món riêng.
 *   2. `blend_all`: Trộn ngẫu nhiên hài hòa giữa Món của trường & Kho chuẩn Bộ Y tế.
 *   3. `school_only`: Chỉ xếp Món riêng của trường (hỗ trợ tùy chọn tự bù bữa thiếu từ Kho chuẩn).
 *   4. `platform_only`: Chỉ dùng Kho chuẩn Bộ Y tế.
 * - Hỗ trợ `pinnedDishIds`: Ghim các món riêng cụ thể của trường bắt buộc xuất hiện trong lịch tuần đang xếp.
 */

const Dish = require('../../../models/zone5_nutrition/Dish');
const Inventory = require('../../../models/zone5_nutrition/Inventory');
const IngredientMaster = require('../../../models/zone5_nutrition/IngredientMaster');
const Classroom = require('../../../models/zone3_school/Classroom');
const Student = require('../../../models/zone3_school/Student');
const { ensurePlatformNutritionLibrarySeeded } = require('../../../services/platformNutritionLibraryService');
const {
  AGE_NUTRITION_PROFILES,
  generateSmartWeeklyMenu
} = require('../../../services/pediatricNutritionScienceService');
const { ALLERGEN_CODES } = require('../../../services/nutritionService');
const { getEffectiveStudentAllergies } = require('../../../utils/healthDeclarationNormalizer');
const { resolveAllergenGroups } = require('../../../utils/allergenFormatter');
const { buildTenantFilter, resolveTenantContext } = require('../../../services/tenantFilterService');
const {
  resolveEffectiveReadCampus,
  buildCampusMongoCondition,
  mergeFilterWithCampus
} = require('../../../services/campusScopeService');
const {
  DISH_SOURCE_MODES,
  DISH_SOURCE_MODE_LABELS_VI,
  SCHOOL_DISH_PRIORITY_BONUS
} = require('../nutrition.constants');
const { normalizeDishSourceMode } = require('../nutrition.validator');
const {
  applyPinnedDishesOntoGeneratedWeek,
  summarizeDishOriginBreakdown
} = require('./pinnedDishPlacement.service');

const isNurseryClassroom = (cls = {}) => {
  const age = String(cls.ageGroup || '').toLowerCase();
  const name = String(cls.name || '').toLowerCase();
  return /^(6-12m|1-2|2-3|18|24)/.test(age) || /^(nt|nhà trẻ|nha tre|cháo|cơm nát)/.test(name);
};

const resolveClassroomAgeKey = (cls = {}) => {
  const age = String(cls.ageGroup || '').toLowerCase();
  if (/^6-12m/.test(age)) return 'infant';
  if (isNurseryClassroom(cls)) return 'nursery';
  return 'preschool';
};

/**
 * Điều phối xếp lịch thực đơn tuần ngẫu nhiên 5 ngày có kết hợp và ưu tiên Món riêng của trường.
 *
 * @param {import('express').Request} req - Express Request đã qua xác thực trường học
 * @param {Object} input - Dữ liệu đã qua `validateRandomMenuInput`
 * @returns {Promise<{ message: string, data: Object }>}
 */
const generateSchoolRandomWeeklyMenu = async (req, input) => {
  const ctx = resolveTenantContext(req);
  if (!ctx.isValid) {
    const err = new Error('Ngữ cảnh trường học không hợp lệ');
    err.statusCode = 403;
    throw err;
  }

  await ensurePlatformNutritionLibrarySeeded();
  const tenantFilter = buildTenantFilter(req);
  const targetCampus = resolveEffectiveReadCampus(req, input.campusCode);
  const classQuery = mergeFilterWithCampus(
    { ...tenantFilter, status: 'active' },
    buildCampusMongoCondition(targetCampus)
  );

  // Bước 1: Tải song song Món riêng của trường, Kho chuẩn Bộ Y tế, Tồn kho FEFO, Nguyên liệu và Lớp học
  const [schoolDishes, platformDishes, inventoryLots, ingredients, allClassrooms] = await Promise.all([
    Dish.find({ ...tenantFilter, isSystemTemplate: { $ne: true }, status: 'active' }).lean(),
    Dish.find({ tenantId: null, isSystemTemplate: true, status: 'active' }).lean(),
    Inventory.find({
      ...tenantFilter,
      status: { $in: ['available', 'near_expiry'] },
      quantity: { $gt: 0 }
    }).lean(),
    IngredientMaster.find({
      $or: [{ tenantId: ctx.tenantId }, { tenantId: null, isSystemStandard: true }],
      status: 'active'
    }).lean(),
    Classroom.find(classQuery)
      .select('_id name ageGroup maxSize capacity statistics.currentStudents')
      .lean()
  ]);

  const dishSourceMode = normalizeDishSourceMode(input.rawBodyForDishMode, schoolDishes.length > 0);
  if (dishSourceMode === DISH_SOURCE_MODES.SCHOOL_ONLY && schoolDishes.length === 0 && !input.fallbackMissingSlotsToPlatform) {
    const err = new Error(
      'Trường hiện chưa có món ăn riêng nào để xếp chế độ "Chỉ dùng món riêng của trường". Vui lòng bấm "+ Thêm món của trường" ngay bên cạnh hoặc chọn chế độ kết hợp Kho chuẩn Bộ Y tế.'
    );
    err.statusCode = 422;
    throw err;
  }

  // Bước 2: Xây dựng tập món ăn đầu vào & trọng số ưu tiên theo chế độ nguồn món nhà trường chọn
  let candidateDishes = [];
  let schoolDishBonus = 0;

  if (dishSourceMode === DISH_SOURCE_MODES.PLATFORM_ONLY) {
    candidateDishes = platformDishes;
  } else if (dishSourceMode === DISH_SOURCE_MODES.SCHOOL_ONLY) {
    candidateDishes = input.fallbackMissingSlotsToPlatform
      ? [...schoolDishes, ...platformDishes]
      : schoolDishes;
    schoolDishBonus = 150;
  } else if (dishSourceMode === DISH_SOURCE_MODES.PRIORITIZE_SCHOOL) {
    candidateDishes = [...schoolDishes, ...platformDishes];
    schoolDishBonus = SCHOOL_DISH_PRIORITY_BONUS;
  } else {
    candidateDishes = [...schoolDishes, ...platformDishes];
    schoolDishBonus = 10;
  }

  // Bước 3: Xác định sĩ số thực tế & danh sách dị nguyên của khối lớp mục tiêu
  let targetClassrooms = allClassrooms;
  if (input.applyScope === 'nursery_group') {
    targetClassrooms = allClassrooms.filter(isNurseryClassroom);
  } else if (input.applyScope === 'preschool_group') {
    targetClassrooms = allClassrooms.filter((c) => !isNurseryClassroom(c));
  } else if (input.applyScope === 'single' && input.classroomId) {
    targetClassrooms = allClassrooms.filter((c) => String(c._id) === input.classroomId);
  }

  const resolvedAgeGroup = AGE_NUTRITION_PROFILES[input.rawAgeGroup]
    ? input.rawAgeGroup
    : input.applyScope === 'nursery_group'
      ? 'nursery'
      : input.applyScope === 'preschool_group'
        ? 'preschool'
        : targetClassrooms.length === 1
          ? resolveClassroomAgeKey(targetClassrooms[0])
          : 'all';

  const targetClassIds = targetClassrooms.map((c) => c._id);
  const enrolledStudents = targetClassIds.length > 0
    ? await Student.find({
        ...tenantFilter,
        classroomId: { $in: targetClassIds },
        status: 'enrolled'
      })
        .select('_id allergies')
        .lean()
    : [];

  const fallbackCapacity =
    targetClassrooms.reduce(
      (sum, c) => sum + (Number(c.statistics?.currentStudents) || Number(c.maxSize) || Number(c.capacity) || 25),
      0
    ) || 30;
  const resolvedHeadcount =
    input.headcountOverride || (enrolledStudents.length > 0 ? enrolledStudents.length : fallbackCapacity);

  const detectedSchoolAllergenCodes = [
    ...new Set(
      enrolledStudents.flatMap((st) =>
        getEffectiveStudentAllergies(st)
          .flatMap((a) => resolveAllergenGroups(`${a?.allergen || ''} ${a?.note || ''}`))
          .filter((code) => ALLERGEN_CODES.includes(code))
      )
    )
  ];

  const effectiveExcludedAllergens = [
    ...new Set([
      ...input.excludedAllergens,
      ...(input.respectSchoolAllergies === 'exclude_completely' ? detectedSchoolAllergenCodes : [])
    ])
  ].filter(Boolean);

  // Bước 4: Chạy động cơ Monte-Carlo xếp thực đơn ngẫu nhiên 5 ngày với phân bổ ngẫu nhiên ngày trong tuần
  const generated = generateSmartWeeklyMenu({
    dishes: candidateDishes,
    inventoryLots,
    ingredientsMaster: ingredients,
    targetAgeGroup: resolvedAgeGroup,
    dietaryRegime: input.dietaryRegime,
    mealScheduleMode: input.mealScheduleMode,
    region: input.region,
    season: input.season,
    inventoryMode: input.inventoryMode,
    strictStockOnly: input.strictStockOnly,
    headcount: resolvedHeadcount,
    excludedAllergens: effectiveExcludedAllergens,
    schoolAllergies: detectedSchoolAllergenCodes,
    schoolDishBonus,
    randomizeDayOrder: true,
    seed: input.seed
  });

  if (input.inventoryMode === 'use_inventory' && input.strictStockOnly && generated.meta.totalSelectedMeals === 0) {
    const err = new Error(
      `Kho thực phẩm hiện tại của trường đang trống hoặc chưa đủ 100% định lượng nguyên liệu cho ${resolvedHeadcount} suất của bất kỳ món ăn nào. Vui lòng bỏ tích "Chỉ lấy món đủ 100% kho" hoặc chọn "Tối ưu Dinh dưỡng".`
    );
    err.statusCode = 422;
    err.code = 'EMPTY_OR_INSUFFICIENT_STOCK';
    throw err;
  }

  // Bước 5: Đưa các món riêng được trường ghim bắt buộc (pinnedDishIds) vào lịch tuần nếu chưa xuất hiện
  const allDishById = new Map([...schoolDishes, ...platformDishes].map((d) => [String(d._id), d]));
  const schoolDishById = new Map(schoolDishes.map((d) => [String(d._id), d]));
  const pinnedSchoolDishes = input.pinnedDishIds
    .map((id) => schoolDishById.get(id) || allDishById.get(id))
    .filter(Boolean);

  const pinnedDishesPlacedCount = applyPinnedDishesOntoGeneratedWeek(
    generated,
    pinnedSchoolDishes,
    allDishById,
    resolvedAgeGroup,
    input.mealScheduleMode,
    input.seed
  );

  // Bước 6: Bổ sung thống kê nguồn món rõ ràng để Bếp kiểm chứng số lượng món riêng của trường đã được xếp
  const breakdown = summarizeDishOriginBreakdown(
    generated.days,
    new Set(schoolDishes.map((d) => String(d._id)))
  );

  generated.meta = {
    ...generated.meta,
    dishSourceMode,
    dishSourceModeLabel: DISH_SOURCE_MODE_LABELS_VI[dishSourceMode] || dishSourceMode,
    schoolDishesAvailableCount: schoolDishes.length,
    platformDishesAvailableCount: platformDishes.length,
    schoolDishesUsedCount: breakdown.schoolDishesUsedCount,
    distinctSchoolDishesUsedCount: breakdown.distinctSchoolDishesUsedCount,
    platformDishesUsedCount: breakdown.platformDishesUsedCount,
    pinnedDishesRequestedCount: pinnedSchoolDishes.length,
    pinnedDishesPlacedCount
  };

  const originSummary =
    breakdown.schoolDishesUsedCount > 0
      ? `gồm ${breakdown.schoolDishesUsedCount} bữa từ Món riêng của trường & ${breakdown.platformDishesUsedCount} bữa Kho chuẩn`
      : `${breakdown.platformDishesUsedCount} bữa từ Kho chuẩn Bộ Y tế`;

  return {
    message: `Đã xếp ngẫu nhiên thực đơn 5 ngày (${originSummary} · TB ${generated.averageNutrition.calories} Kcal/ngày).`,
    data: generated
  };
};

module.exports = {
  generateSchoolRandomWeeklyMenu
};
