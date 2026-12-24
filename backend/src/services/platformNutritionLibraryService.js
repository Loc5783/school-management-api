'use strict';

/**
 * @fileoverview Dịch vụ Quản lý Thư viện Dinh dưỡng Chuẩn Quốc gia Toàn Hệ thống (`Platform Nutrition Library Service`).
 *
 * Nhiệm vụ cốt lõi:
 * 1. Quản lý Ngân hàng 160 Nguyên liệu Thực phẩm Chuẩn 100g (`tenantId = null, isSystemStandard = true`)
 *    theo Bảng Thành phần Thực phẩm Việt Nam — Viện Dinh dưỡng Quốc gia, Bộ Y tế (2007 & cập nhật 2017),
 *    bao gồm đầy đủ Đa lượng (Kcal, P, L, G, Chất xơ), 7 Vi chất thiết yếu (Canxi, Sắt, Kẽm, Vitamin A, C, D, Natri)
 *    và Tỷ lệ thải bỏ (`refusePct %`) quy đổi khối lượng thực mua đi chợ.
 * 2. Quản lý Ngân hàng 220 Món ăn Mầm non Chuẩn 3 Miền Bắc – Trung – Nam (`tenantId = null, isSystemTemplate = true`),
 *    phân tầng từ Nhũ nhi 6–12m, Nhà trẻ 12–36m đến Mẫu giáo 3–6 tuổi và Khay ăn Thay thế Dị ứng.
 * 3. Quản lý 12 Bộ Thực đơn Tuần Mẫu Mặc định (`MenuTemplate`) đáp ứng đồng thời cả 2 khung pháp lý:
 *    - `standard_moet`: Chuẩn Công lập Bộ GD&ĐT theo VBHN `01/VBHN-BGDĐT` & Thông tư `51/2020/TT-BGDĐT` (Trưa + Phụ).
 *    - `full_boarding_breakfast`: Bán trú cả ngày có Bữa Sáng + Sữa tại trường (70–80% nhu cầu cả ngày).
 * 4. Tự động tính toán Kcal, P – L – G, Vi chất, Khối lượng mua chợ và đối chiếu chuẩn pháp lý Nhà nước.
 */

const IngredientMaster = require('../models/zone5_nutrition/IngredientMaster');
const Dish = require('../models/zone5_nutrition/Dish');
const MenuTemplate = require('../models/zone5_nutrition/MenuTemplate');
const Menu = require('../models/zone5_nutrition/Menu');
const { enrichDishScientificProfile } = require('./pediatricNutritionScienceService');
const {
    NUTRITION_LEGAL_DOCUMENTS,
    LEGAL_DOCUMENT_BY_CODE,
    MEAL_SCHEDULE_MODES,
    REGION_LABELS_VI,
    resolveNutritionStandard
} = require('../constants/nutritionLegalStandards');
const { VIETNAM_STANDARD_INGREDIENTS } = require('../constants/vietnamFoodCompositionCatalog');
const { VIETNAM_PRESCHOOL_DISHES } = require('../constants/vietnamPreschoolDishCatalog');
const { VIETNAM_MENU_TEMPLATES } = require('../constants/vietnamMenuTemplatesCatalog');

// Tương thích ngược với các module gọi trực tiếp PRESCHOOL_NUTRITION_STANDARDS (mặc định khung bán trú cả ngày kèm trích dẫn pháp lý)
const PRESCHOOL_NUTRITION_STANDARDS = MEAL_SCHEDULE_MODES.full_boarding_breakfast.standardsByAge;
const DEFAULT_STANDARD_INGREDIENTS = VIETNAM_STANDARD_INGREDIENTS;
const DEFAULT_PLATFORM_DISHES = VIETNAM_PRESCHOOL_DISHES;
const DEFAULT_MENU_TEMPLATES = VIETNAM_MENU_TEMPLATES;

const round1 = (num) => Math.round((Number(num) || 0) * 10) / 10;

/**
 * Quy đổi định lượng nguyên liệu trên 1 suất ăn của bé sang số gram phần ăn được (Net edible grams)
 * để nhân với Bảng Thành phần Thực phẩm 100g.
 */
const toEquivalentGrams = (quantity, unit = '', ingredientName = '') => {
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) return 0;
    const u = String(unit || '').trim().toLowerCase();
    if (u === 'g' || u === 'gam' || u === 'gram' || u === 'ml') return qty;
    if (u === 'kg' || u === 'l' || u === 'lít' || u === 'lit') return qty * 1000;
    if (u === 'piece' || u === 'quả' || u === 'qua' || u === 'cái' || u === 'cai') {
        if (/trứng cút/i.test(ingredientName)) return qty * 11;
        if (/trứng/i.test(ingredientName)) return qty * 50; // ~50g phần ăn được sau khi trừ 14% vỏ của quả 58g
        return qty * 90;
    }
    if (u === 'box' || u === 'hộp' || u === 'hop') {
        if (/sữa tươi|thanh trùng/i.test(ingredientName)) return qty * 180;
        return qty * 100;
    }
    if (u === 'can' || u === 'lon') return qty * 180;
    if (u === 'pack' || u === 'gói' || u === 'goi') return qty * 50;
    return qty;
};

/**
 * Quy đổi từ Khối lượng sạch ăn được (Net grams) sang Khối lượng mua thực tế đi chợ (Gross grams)
 * dựa trên Tỷ lệ thải bỏ (`refusePct %`) của Bảng Thành phần Thực phẩm Việt Nam (Bộ Y tế 2017).
 */
const computeGrossPurchaseGrams = (edibleGrams, refusePct = 0) => {
    const net = Math.max(0, Number(edibleGrams) || 0);
    const safeRefuse = Math.min(85, Math.max(0, Number(refusePct) || 0));
    if (safeRefuse <= 0) return round1(net);
    return round1(net / (1 - safeRefuse / 100));
};

/**
 * Tính toán chi tiết Đa lượng (Kcal, P, L, G, Chất xơ), 7 Vi chất thiết yếu, Khối lượng mua chợ có bù thải bỏ
 * và Dị nguyên của món ăn từ danh sách nguyên liệu chuẩn 100g.
 *
 * @param {Array} rawIngredients Danh sách `{ ingredientId, quantity, unit }`
 * @param {Map} masterById Map `ingredientId -> IngredientMaster`
 */
const computeDishNutritionFromIngredients = (rawIngredients = [], masterById = new Map()) => {
    const computedRows = [];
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
    let totalEdibleGrams = 0;
    let totalGrossGrams = 0;
    const allergenSet = new Set();

    for (const row of rawIngredients) {
        if (!row) continue;
        const master = masterById.get(String(row.ingredientId));
        if (!master) continue;
        const qty = Number(row.quantity);
        if (!Number.isFinite(qty) || qty <= 0) continue;

        const effectiveUnit = row.unit || master.unit || 'g';
        const grams = toEquivalentGrams(qty, effectiveUnit, master.name);
        const refusePct = Math.min(85, Math.max(0, Number(master.refusePct) || 0));
        const grossQuantityGram = computeGrossPurchaseGrams(grams, refusePct);
        const factor = grams / 100;

        const protein = round1((Number(master.proteinPer100g) || 0) * factor);
        const fat = round1((Number(master.fatPer100g) || 0) * factor);
        const carbs = round1((Number(master.carbsPer100g) || 0) * factor);
        const fiber = round1((Number(master.fiberPer100g) || 0) * factor);
        const calciumMg = round1((Number(master.calciumMgPer100g) || 0) * factor);
        const ironMg = round1((Number(master.ironMgPer100g) || 0) * factor);
        const zincMg = round1((Number(master.zincMgPer100g) || 0) * factor);
        const vitaminAMcg = round1((Number(master.vitaminAMcgPer100g) || 0) * factor);
        const vitaminCMg = round1((Number(master.vitaminCMgPer100g) || 0) * factor);
        const vitaminDMcg = round1((Number(master.vitaminDMcgPer100g) || 0) * factor);
        const sodiumMg = round1((Number(master.sodiumMgPer100g) || 0) * factor);

        const rawCal = (Number(master.caloriesPer100g) || 0) * factor;
        const fallbackCal = protein * 4 + fat * 9 + carbs * 4;
        const calories = Math.round(rawCal > 0 ? rawCal : fallbackCal);

        totalCalories += calories;
        totalProtein += protein;
        totalFat += fat;
        totalCarbs += carbs;
        totalFiber += fiber;
        totalCalciumMg += calciumMg;
        totalIronMg += ironMg;
        totalZincMg += zincMg;
        totalVitaminAMcg += vitaminAMcg;
        totalVitaminCMg += vitaminCMg;
        totalVitaminDMcg += vitaminDMcg;
        totalSodiumMg += sodiumMg;
        totalEdibleGrams += grams;
        totalGrossGrams += grossQuantityGram;

        (master.allergens || []).forEach((al) => {
            if (al) allergenSet.add(String(al).trim().toLowerCase());
        });

        computedRows.push({
            ingredientId: master._id,
            ingredientCode: master.code || '',
            ingredientName: master.name,
            quantity: qty,
            unit: effectiveUnit,
            refusePct,
            grossQuantityGram,
            calories,
            protein,
            fat,
            carbs,
            fiber,
            calciumMg,
            ironMg,
            zincMg,
            vitaminAMcg,
            vitaminCMg,
            vitaminDMcg,
            sodiumMg
        });
    }

    return {
        ingredients: computedRows,
        totals: {
            calories: Math.round(totalCalories),
            protein: round1(totalProtein),
            fat: round1(totalFat),
            carbs: round1(totalCarbs),
            fiber: round1(totalFiber),
            calciumMg: round1(totalCalciumMg),
            ironMg: round1(totalIronMg),
            zincMg: round1(totalZincMg),
            vitaminAMcg: Math.round(totalVitaminAMcg),
            vitaminCMg: round1(totalVitaminCMg),
            vitaminDMcg: round1(totalVitaminDMcg),
            sodiumMg: Math.round(totalSodiumMg),
            servingSizeGram: Math.max(50, Math.round(totalEdibleGrams || 100)),
            grossPurchaseGram: Math.max(50, Math.round(totalGrossGrams || totalEdibleGrams || 100))
        },
        allergens: [...allergenSet]
    };
};

/**
 * Đánh giá tỷ lệ cân đối năng lượng P:L:G (Đạm 4 kcal/g · Béo 9 kcal/g · Tinh bột 4 kcal/g)
 * và mức đáp ứng Vi chất so với chuẩn pháp lý Việt Nam (hỗ trợ cả 2 chế độ `standard_moet` và `full_boarding_breakfast`).
 */
const evaluateMacroBalance = (
    nutrition = {},
    targetGroup = 'preschool',
    mealScheduleMode = 'full_boarding_breakfast'
) => {
    const standard = resolveNutritionStandard(targetGroup, mealScheduleMode);
    const {
        calories = 0,
        protein = 0,
        fat = 0,
        carbs = 0,
        fiber = 0,
        calciumMg = 0,
        ironMg = 0,
        zincMg = 0,
        vitaminAMcg = 0,
        vitaminCMg = 0,
        vitaminDMcg = 0,
        sodiumMg = 0
    } = nutrition || {};

    const pKcal = (Number(protein) || 0) * 4;
    const fKcal = (Number(fat) || 0) * 9;
    const cKcal = (Number(carbs) || 0) * 4;
    const macroKcalSum = pKcal + fKcal + cKcal;

    const proteinPct = macroKcalSum > 0 ? round1((pKcal / macroKcalSum) * 100) : 0;
    const fatPct = macroKcalSum > 0 ? round1((fKcal / macroKcalSum) * 100) : 0;
    const carbsPct = macroKcalSum > 0 ? round1(Math.max(0, 100 - proteinPct - fatPct)) : 0;

    const cal = Math.round(Number(calories) || macroKcalSum || 0);
    const calOk = cal >= standard.minCalories * 0.9 && cal <= standard.maxCalories * 1.12;
    const pOk = proteinPct >= standard.proteinPctRange[0] - 2 && proteinPct <= standard.proteinPctRange[1] + 4;
    const fOk = fatPct >= standard.fatPctRange[0] - 4 && fatPct <= standard.fatPctRange[1] + 5;

    let status = 'balanced';
    let statusLabel = 'Đạt chuẩn cân đối Bộ GD&ĐT';
    if (cal === 0) {
        status = 'empty';
        statusLabel = 'Chưa chọn món';
    } else if (!calOk) {
        status = cal < standard.minCalories * 0.9 ? 'low_energy' : 'high_energy';
        statusLabel = cal < standard.minCalories * 0.9
            ? `Năng lượng thấp hơn chuẩn (${standard.minCalories}–${standard.maxCalories} Kcal)`
            : `Năng lượng vượt định mức khuyến nghị (${standard.minCalories}–${standard.maxCalories} Kcal)`;
    } else if (!pOk || !fOk) {
        status = 'adjust_macro';
        statusLabel = 'Đủ Kcal · Có thể cân chỉnh thêm tỷ lệ Đạm/Béo';
    }

    const targets = standard.micronutrientTargets || {};
    const pctOf = (val, target) => (target > 0 ? Math.min(200, Math.round(((Number(val) || 0) / target) * 100)) : 0);

    return {
        calories: cal,
        protein: round1(protein),
        fat: round1(fat),
        carbs: round1(carbs),
        fiber: round1(fiber),
        calciumMg: round1(calciumMg),
        ironMg: round1(ironMg),
        zincMg: round1(zincMg),
        vitaminAMcg: Math.round(Number(vitaminAMcg) || 0),
        vitaminCMg: round1(vitaminCMg),
        vitaminDMcg: round1(vitaminDMcg),
        sodiumMg: Math.round(Number(sodiumMg) || 0),
        proteinPct,
        fatPct,
        carbsPct,
        standard,
        legalCitation: standard.legalCitation,
        mealScheduleMode: standard.mealScheduleMode,
        micronutrientCoverage: {
            calciumPct: pctOf(calciumMg, targets.calciumMg),
            ironPct: pctOf(ironMg, targets.ironMg),
            zincPct: pctOf(zincMg, targets.zincMg),
            vitaminAPct: pctOf(vitaminAMcg, targets.vitaminAMcg),
            vitaminCPct: pctOf(vitaminCMg, targets.vitaminCMg),
            fiberPct: pctOf(fiber, targets.fiberG),
            sodiumExceeded: targets.maxSodiumMg > 0 && (Number(sodiumMg) || 0) > targets.maxSodiumMg
        },
        status,
        statusLabel
    };
};

/**
 * Chuẩn hóa dữ liệu 5 ngày của Bộ Thực đơn Tuần Mẫu từ danh sách Món ăn (tính tổng Kcal, P-L-G và Vi chất từng bữa/ngày/tuần).
 */
const hydrateTemplateDaysFromDishes = (rawDays = [], dishMapByIdOrCode = new Map()) => {
    const orderedKeys = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
    const mapItem = (ref) => {
        const key = typeof ref === 'string' ? ref : String(ref?.dishId || ref?.code || '');
        const dish = dishMapByIdOrCode.get(key);
        if (!dish) return null;
        return {
            dishId: dish._id,
            dishName: dish.name,
            calories: Number(dish.calories) || 0,
            protein: Number(dish.protein) || 0,
            fat: Number(dish.fat) || 0,
            carbs: Number(dish.carbs) || 0,
            fiber: Number(dish.fiber) || 0,
            calciumMg: Number(dish.calciumMg) || 0,
            ironMg: Number(dish.ironMg) || 0,
            zincMg: Number(dish.zincMg) || 0,
            vitaminAMcg: Number(dish.vitaminAMcg) || 0,
            vitaminCMg: Number(dish.vitaminCMg) || 0,
            vitaminDMcg: Number(dish.vitaminDMcg) || 0,
            sodiumMg: Number(dish.sodiumMg) || 0,
            servingSizeGram: Number(dish.servingSizeGram) || 100,
            allergens: Array.isArray(dish.allergens) ? dish.allergens : []
        };
    };

    const sumItems = (items = []) => ({
        items,
        calories: Math.round(items.reduce((s, x) => s + (x.calories || 0), 0)),
        protein: round1(items.reduce((s, x) => s + (x.protein || 0), 0)),
        fat: round1(items.reduce((s, x) => s + (x.fat || 0), 0)),
        carbs: round1(items.reduce((s, x) => s + (x.carbs || 0), 0)),
        fiber: round1(items.reduce((s, x) => s + (x.fiber || 0), 0)),
        calciumMg: round1(items.reduce((s, x) => s + (x.calciumMg || 0), 0)),
        ironMg: round1(items.reduce((s, x) => s + (x.ironMg || 0), 0)),
        zincMg: round1(items.reduce((s, x) => s + (x.zincMg || 0), 0)),
        vitaminAMcg: Math.round(items.reduce((s, x) => s + (x.vitaminAMcg || 0), 0)),
        vitaminCMg: round1(items.reduce((s, x) => s + (x.vitaminCMg || 0), 0)),
        vitaminDMcg: round1(items.reduce((s, x) => s + (x.vitaminDMcg || 0), 0)),
        sodiumMg: Math.round(items.reduce((s, x) => s + (x.sodiumMg || 0), 0))
    });

    const days = [];
    for (const dayKey of orderedKeys) {
        const src = Array.isArray(rawDays)
            ? rawDays.find((d) => d.dayOfWeek === dayKey) || {}
            : rawDays?.[dayKey] || {};

        const extractList = (val) => {
            if (!val) return [];
            if (Array.isArray(val)) return val.map(mapItem).filter(Boolean);
            if (Array.isArray(val.items)) return val.items.map(mapItem).filter(Boolean);
            if (val.dishId) return [mapItem(val)].filter(Boolean);
            return [];
        };

        const breakfast = sumItems(extractList(src.breakfast));
        const morningSnack = sumItems(extractList(src.morningSnack));
        const afternoonSnack = sumItems(extractList(src.afternoonSnack));

        const mainDishes = extractList(src.lunch?.mainDishes || src.mainDishes);
        const stirFryDishes = extractList(src.lunch?.stirFryDishes || src.stirFryDishes);
        const soupDishes = extractList(src.lunch?.soupDishes || src.soupDishes);
        const desserts = extractList(src.lunch?.desserts || src.desserts);
        const allLunch = [...mainDishes, ...stirFryDishes, ...soupDishes, ...desserts];
        const lunchSum = sumItems(allLunch);

        const totalCalories = breakfast.calories + morningSnack.calories + lunchSum.calories + afternoonSnack.calories;
        const totalProtein = round1(breakfast.protein + morningSnack.protein + lunchSum.protein + afternoonSnack.protein);
        const totalFat = round1(breakfast.fat + morningSnack.fat + lunchSum.fat + afternoonSnack.fat);
        const totalCarbs = round1(breakfast.carbs + morningSnack.carbs + lunchSum.carbs + afternoonSnack.carbs);
        const totalFiber = round1(breakfast.fiber + morningSnack.fiber + lunchSum.fiber + afternoonSnack.fiber);
        const totalCalciumMg = round1(breakfast.calciumMg + morningSnack.calciumMg + lunchSum.calciumMg + afternoonSnack.calciumMg);
        const totalIronMg = round1(breakfast.ironMg + morningSnack.ironMg + lunchSum.ironMg + afternoonSnack.ironMg);
        const totalZincMg = round1(breakfast.zincMg + morningSnack.zincMg + lunchSum.zincMg + afternoonSnack.zincMg);
        const totalVitaminAMcg = Math.round(breakfast.vitaminAMcg + morningSnack.vitaminAMcg + lunchSum.vitaminAMcg + afternoonSnack.vitaminAMcg);
        const totalVitaminCMg = round1(breakfast.vitaminCMg + morningSnack.vitaminCMg + lunchSum.vitaminCMg + afternoonSnack.vitaminCMg);
        const totalVitaminDMcg = round1(breakfast.vitaminDMcg + morningSnack.vitaminDMcg + lunchSum.vitaminDMcg + afternoonSnack.vitaminDMcg);
        const totalSodiumMg = Math.round(breakfast.sodiumMg + morningSnack.sodiumMg + lunchSum.sodiumMg + afternoonSnack.sodiumMg);

        days.push({
            dayOfWeek: dayKey,
            breakfast: {
                items: breakfast.items,
                calories: breakfast.calories,
                protein: breakfast.protein,
                fat: breakfast.fat,
                carbs: breakfast.carbs
            },
            morningSnack: {
                items: morningSnack.items,
                calories: morningSnack.calories,
                protein: morningSnack.protein,
                fat: morningSnack.fat,
                carbs: morningSnack.carbs
            },
            lunch: {
                mainDishes,
                stirFryDishes,
                soupDishes,
                desserts,
                calories: lunchSum.calories,
                protein: lunchSum.protein,
                fat: lunchSum.fat,
                carbs: lunchSum.carbs
            },
            afternoonSnack: {
                items: afternoonSnack.items,
                calories: afternoonSnack.calories,
                protein: afternoonSnack.protein,
                fat: afternoonSnack.fat,
                carbs: afternoonSnack.carbs
            },
            totalCalories,
            totalProtein,
            totalFat,
            totalCarbs,
            totalFiber,
            totalCalciumMg,
            totalIronMg,
            totalZincMg,
            totalVitaminAMcg,
            totalVitaminCMg,
            totalVitaminDMcg,
            totalSodiumMg
        });
    }

    const validDays = days.filter((d) => d.totalCalories > 0);
    const divisor = validDays.length || 1;
    const averageNutrition = {
        calories: Math.round(validDays.reduce((s, d) => s + d.totalCalories, 0) / divisor),
        protein: round1(validDays.reduce((s, d) => s + d.totalProtein, 0) / divisor),
        fat: round1(validDays.reduce((s, d) => s + d.totalFat, 0) / divisor),
        carbs: round1(validDays.reduce((s, d) => s + d.totalCarbs, 0) / divisor),
        fiber: round1(validDays.reduce((s, d) => s + (d.totalFiber || 0), 0) / divisor),
        calciumMg: round1(validDays.reduce((s, d) => s + (d.totalCalciumMg || 0), 0) / divisor),
        ironMg: round1(validDays.reduce((s, d) => s + (d.totalIronMg || 0), 0) / divisor),
        zincMg: round1(validDays.reduce((s, d) => s + (d.totalZincMg || 0), 0) / divisor),
        vitaminAMcg: Math.round(validDays.reduce((s, d) => s + (d.totalVitaminAMcg || 0), 0) / divisor),
        vitaminCMg: round1(validDays.reduce((s, d) => s + (d.totalVitaminCMg || 0), 0) / divisor),
        vitaminDMcg: round1(validDays.reduce((s, d) => s + (d.totalVitaminDMcg || 0), 0) / divisor),
        sodiumMg: Math.round(validDays.reduce((s, d) => s + (d.totalSodiumMg || 0), 0) / divisor)
    };

    return { days, averageNutrition };
};

let libraryBootstrapDone = false;
let bootstrapInFlightPromise = null;

/**
 * Khởi tạo / Nâng cấp tự động (Idempotent + In-flight Lock + BulkWrite) Ngân hàng 160 Nguyên liệu Chuẩn,
 * 220 Món ăn Mầm non Chuẩn 3 Miền và 12 Bộ Thực đơn Tuần Mẫu Mặc định Chuẩn Pháp lý.
 */
const runPlatformNutritionSeed = async ({ force = false } = {}) => {
    const [existingIngCount, existingSysDishCount, existingTemplateCount, sampleUpgradedIng, legacyUnsafeClaimDish] = await Promise.all([
        IngredientMaster.countDocuments({ tenantId: null, isSystemStandard: true }),
        Dish.countDocuments({ tenantId: null, isSystemTemplate: true }),
        MenuTemplate.countDocuments({}),
        IngredientMaster.findOne({ tenantId: null, isSystemStandard: true, code: 'NL_GAO_TE' })
            .select('calciumMgPer100g legalSourceCode')
            .lean(),
        Dish.findOne({ tenantId: null, isSystemTemplate: true, code: 'HN_PS_27', name: /An toàn đa dị ứng/i })
            .select('_id')
            .lean()
    ]);

    const alreadyUpToDate =
        existingIngCount >= DEFAULT_STANDARD_INGREDIENTS.length &&
        existingSysDishCount >= DEFAULT_PLATFORM_DISHES.length &&
        existingTemplateCount >= DEFAULT_MENU_TEMPLATES.length &&
        Number(sampleUpgradedIng?.calciumMgPer100g) > 0 &&
        !legacyUnsafeClaimDish;

    if (!force && alreadyUpToDate) {
        libraryBootstrapDone = true;
        return {
            alreadySeeded: true,
            ingredientsCount: existingIngCount,
            dishesCount: existingSysDishCount,
            templatesCount: existingTemplateCount
        };
    }

    // Bước 1: BulkWrite 160 Nguyên liệu Chuẩn (cô lập tuyệt đối trên tenantId = null, isSystemStandard = true)
    await IngredientMaster.bulkWrite(
        DEFAULT_STANDARD_INGREDIENTS.map((item) => ({
            updateOne: {
                filter: { tenantId: null, isSystemStandard: true, code: item.code },
                update: {
                    $set: {
                        name: item.name,
                        category: item.category,
                        unit: item.unit,
                        caloriesPer100g: item.caloriesPer100g,
                        proteinPer100g: item.proteinPer100g,
                        fatPer100g: item.fatPer100g,
                        carbsPer100g: item.carbsPer100g,
                        fiberPer100g: item.fiberPer100g || 0,
                        refusePct: item.refusePct || 0,
                        calciumMgPer100g: item.calciumMgPer100g || 0,
                        ironMgPer100g: item.ironMgPer100g || 0,
                        zincMgPer100g: item.zincMgPer100g || 0,
                        vitaminAMcgPer100g: item.vitaminAMcgPer100g || 0,
                        vitaminCMgPer100g: item.vitaminCMgPer100g || 0,
                        vitaminDMcgPer100g: item.vitaminDMcgPer100g || 0,
                        sodiumMgPer100g: item.sodiumMgPer100g || 0,
                        standardPrice: item.standardPrice || 0,
                        allergens: item.allergens || [],
                        vnFoodGroupLabel: item.vnFoodGroupLabel || '',
                        legalSourceCode: item.legalSourceCode || 'BANG_TPTP_VN_2017_BYT',
                        legalSourceCitation: item.legalSourceCitation || 'Bảng Thành phần Thực phẩm Việt Nam — Viện Dinh dưỡng (Bộ Y tế, 2017)',
                        isSystemStandard: true,
                        status: 'active'
                    },
                    $setOnInsert: {
                        tenantId: null
                    }
                },
                upsert: true
            }
        })),
        { ordered: false }
    );

    const stdIngredients = await IngredientMaster.find({
        tenantId: null,
        isSystemStandard: true,
        code: { $in: DEFAULT_STANDARD_INGREDIENTS.map((i) => i.code) }
    }).lean();

    const ingByCode = new Map(stdIngredients.map((i) => [i.code, i]));
    const masterById = new Map(stdIngredients.map((m) => [String(m._id), m]));

    // Tránh mọi xung đột unique index { name: 1, isSystemTemplate: 1 } trên DB lịch sử
    const existingSysDishes = await Dish.find({ tenantId: null, isSystemTemplate: true })
        .select('_id code name')
        .lean();
    const existingIdByCode = new Map();
    const existingIdByName = new Map();
    for (const ex of existingSysDishes) {
        if (ex.code) existingIdByCode.set(ex.code, ex._id);
        if (ex.name) existingIdByName.set(ex.name, ex._id);
    }

    // Bước 2: BulkWrite 220 Món ăn Chuẩn 3 Miền (tenantId = null, isSystemTemplate = true)
    const dishOps = DEFAULT_PLATFORM_DISHES.map((def) => {
        const rawIngredients = (def.ingredientRefs || [])
            .map((ref) => {
                const ing = ingByCode.get(ref.code);
                if (!ing) return null;
                return { ingredientId: ing._id, quantity: ref.quantity, unit: ing.unit };
            })
            .filter(Boolean);

        const computed = computeDishNutritionFromIngredients(rawIngredients, masterById);
        const scientific = enrichDishScientificProfile({
            ...def,
            calories: computed.totals.calories,
            protein: computed.totals.protein,
            fat: computed.totals.fat,
            carbs: computed.totals.carbs,
            fiber: computed.totals.fiber,
            calciumMg: computed.totals.calciumMg,
            ironMg: computed.totals.ironMg,
            zincMg: computed.totals.zincMg,
            vitaminAMcg: computed.totals.vitaminAMcg,
            vitaminCMg: computed.totals.vitaminCMg,
            vitaminDMcg: computed.totals.vitaminDMcg,
            sodiumMg: computed.totals.sodiumMg,
            allergens: computed.allergens,
            ingredients: computed.ingredients
        });

        const matchedId = existingIdByCode.get(def.code) || existingIdByName.get(def.name) || null;
        const filter = matchedId
            ? { _id: matchedId }
            : { tenantId: null, isSystemTemplate: true, code: def.code };

        return {
            updateOne: {
                filter,
                update: {
                    $set: {
                        code: def.code,
                        name: def.name,
                        category: def.category,
                        region: def.region || 'all_regions',
                        isAllergyAlternative: Boolean(def.isAllergyAlternative),
                        ageGroup: def.ageGroup || ['all'],
                        servingSizeGram: computed.totals.servingSizeGram || def.servingSizeGram,
                        grossPurchaseGram: computed.totals.grossPurchaseGram || def.servingSizeGram,
                        calories: computed.totals.calories,
                        protein: computed.totals.protein,
                        fat: computed.totals.fat,
                        carbs: computed.totals.carbs,
                        fiber: computed.totals.fiber,
                        calciumMg: computed.totals.calciumMg,
                        ironMg: computed.totals.ironMg,
                        zincMg: computed.totals.zincMg,
                        vitaminAMcg: computed.totals.vitaminAMcg,
                        vitaminCMg: computed.totals.vitaminCMg,
                        vitaminDMcg: computed.totals.vitaminDMcg,
                        sodiumMg: computed.totals.sodiumMg,
                        allergens: computed.allergens,
                        ingredients: computed.ingredients,
                        nutritionSourceMode: 'auto_from_ingredients',
                        nutritionQualityNote: def.nutritionQualityNote || '',
                        recipe: def.recipe || '',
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
                        legalBasisCodes: def.legalBasisCodes || scientific.legalBasisCodes,
                        legalCitationSummary: def.legalCitationSummary || scientific.legalCitationSummary,
                        status: 'active'
                    },
                    $setOnInsert: {
                        tenantId: null,
                        isSystemTemplate: true
                    }
                },
                upsert: true
            }
        };
    });

    await Dish.bulkWrite(dishOps, { ordered: false });

    const seededDishes = await Dish.find({
        tenantId: null,
        isSystemTemplate: true,
        code: { $in: DEFAULT_PLATFORM_DISHES.map((d) => d.code) }
    }).lean();

    const dishLookup = new Map();
    for (const d of seededDishes) {
        if (d.code) dishLookup.set(d.code, d);
        dishLookup.set(String(d._id), d);
    }

    // Bước 3: BulkWrite 12 Bộ Thực đơn Tuần Mẫu Mặc định Chuẩn Pháp lý (MenuTemplate)
    const tplOps = DEFAULT_MENU_TEMPLATES.map((tpl) => {
        const { days, averageNutrition } = hydrateTemplateDaysFromDishes(tpl.plan, dishLookup);
        return {
            updateOne: {
                filter: { code: tpl.code },
                update: {
                    $set: {
                        name: tpl.name,
                        description: tpl.description,
                        targetAgeGroup: tpl.targetAgeGroup,
                        dietaryRegime: tpl.dietaryRegime || 'balanced',
                        season: tpl.season || 'all_year',
                        region: tpl.region || 'all_regions',
                        mealScheduleMode: tpl.mealScheduleMode || 'full_boarding_breakfast',
                        legalBasisCodes: tpl.legalBasisCodes || [
                            'VBHN_01_2021_BGDDT',
                            'TT_51_2020_BGDDT',
                            'BANG_TPTP_VN_2017_BYT',
                            'QD_1246_2017_BYT'
                        ],
                        legalCitationSummary:
                            tpl.legalCitationSummary ||
                            'VBHN 01/VBHN-BGDĐT (TT 51/2020/TT-BGDĐT), Bảng TPTP Việt Nam (Bộ Y tế 2017) & QĐ 1246/QĐ-BYT',
                        nutritionGoalNote: tpl.nutritionGoalNote,
                        days,
                        averageNutrition,
                        isDefault: Boolean(tpl.isDefault),
                        ...(force ? { status: 'active' } : {})
                    },
                    $setOnInsert: {
                        createdByName: 'SuperAdmin Hệ thống Kindexa',
                        ...(!force ? { status: 'active' } : {})
                    }
                },
                upsert: true
            }
        };
    });

    await MenuTemplate.bulkWrite(tplOps, { ordered: false });

    libraryBootstrapDone = true;
    return {
        seeded: true,
        ingredientsCount: ingByCode.size,
        dishesCount: DEFAULT_PLATFORM_DISHES.length,
        templatesCount: DEFAULT_MENU_TEMPLATES.length
    };
};

const ensurePlatformNutritionLibrarySeeded = async ({ force = false } = {}) => {
    if (process.env.NODE_ENV === 'test' && !force) {
        return { skippedInTest: true };
    }
    if (libraryBootstrapDone && !force) {
        return { cached: true };
    }
    if (bootstrapInFlightPromise && !force) {
        return bootstrapInFlightPromise;
    }

    const promise = runPlatformNutritionSeed({ force }).finally(() => {
        if (bootstrapInFlightPromise === promise) {
            bootstrapInFlightPromise = null;
        }
    });
    bootstrapInFlightPromise = promise;
    return promise;
};

/**
 * Bổ sung tự động thông số Đạm (P) - Béo (L) - Tinh bột (G) & Vi chất cho các thực đơn tuần đã tạo trước đó
 * của trường để giao diện Bếp, Hiệu trưởng, Giáo viên và Phụ huynh hiển thị ngay biểu đồ dinh dưỡng đầy đủ.
 * // NOTE: Cách ly nghiêm ngặt theo `tenantId`.
 */
const MAX_HYDRATED_CACHE_SIZE = 1000;
const hydratedMenuTenantsCache = new Set();

const rememberHydratedKey = (key) => {
    if (hydratedMenuTenantsCache.size >= MAX_HYDRATED_CACHE_SIZE) {
        const oldest = hydratedMenuTenantsCache.values().next().value;
        hydratedMenuTenantsCache.delete(oldest);
    }
    hydratedMenuTenantsCache.add(key);
};

const backfillMenuMacrosIfNeeded = async (tenantId = null, force = false, { scopeAllTenants = false } = {}) => {
    const cacheKey = scopeAllTenants ? '__ALL_TENANTS__' : (tenantId ? String(tenantId) : '__LEGACY_NULL__');
    if (!force && hydratedMenuTenantsCache.has(cacheKey)) return;

    const filter = scopeAllTenants ? {} : (tenantId ? { tenantId } : { tenantId: null });
    const menusMissingMacros = await Menu.find({
        ...filter,
        'days.0': { $exists: true },
        'days.0.totalCalories': { $gt: 0 },
        $or: [
            { 'days.0.totalProtein': { $exists: false } },
            { 'days.0.totalProtein': 0 }
        ]
    }).limit(200).lean();

    if (!menusMissingMacros.length) {
        rememberHydratedKey(cacheKey);
        return;
    }

    const dishQuery = scopeAllTenants
        ? {}
        : (tenantId
            ? { $or: [{ tenantId }, { tenantId: null, isSystemTemplate: true }] }
            : { tenantId: null });

    const allDishes = await Dish.find(dishQuery)
        .select('_id tenantId name calories protein fat carbs fiber calciumMg ironMg zincMg vitaminAMcg vitaminCMg vitaminDMcg sodiumMg servingSizeGram allergens isSystemTemplate')
        .lean();

    const byId = new Map(allDishes.map((d) => [String(d._id), d]));
    const sysByName = new Map();
    const tenantByName = new Map();
    for (const d of allDishes) {
        const key = String(d.name || '').trim().toLocaleLowerCase('vi-VN');
        if (d.isSystemTemplate) {
            sysByName.set(key, d);
        } else {
            const tidKey = `${d.tenantId ? String(d.tenantId) : 'null'}::${key}`;
            tenantByName.set(tidKey, d);
        }
    }

    const enrichItem = (item, menuTenantId) => {
        if (!item) return item;
        const nameKey = String(item.dishName || '').trim().toLocaleLowerCase('vi-VN');
        const tidKey = `${menuTenantId ? String(menuTenantId) : 'null'}::${nameKey}`;
        const dish = (item.dishId && byId.get(String(item.dishId)))
            || tenantByName.get(tidKey)
            || sysByName.get(nameKey);
        if (!dish) {
            const kcal = Number(item.calories) || 0;
            return {
                ...item,
                calories: kcal,
                protein: Number(item.protein) > 0 ? item.protein : round1((kcal * 0.16) / 4),
                fat: Number(item.fat) > 0 ? item.fat : round1((kcal * 0.28) / 9),
                carbs: Number(item.carbs) > 0 ? item.carbs : round1((kcal * 0.56) / 4)
            };
        }
        const kcal = Number(dish.calories) || Number(item.calories) || 0;
        const hasDishMacros = (Number(dish.protein) || 0) + (Number(dish.fat) || 0) + (Number(dish.carbs) || 0) > 0;
        return {
            ...item,
            dishId: item.dishId || dish._id,
            dishName: item.dishName || dish.name,
            calories: kcal,
            protein: hasDishMacros ? Number(dish.protein) || 0 : round1((kcal * 0.16) / 4),
            fat: hasDishMacros ? Number(dish.fat) || 0 : round1((kcal * 0.28) / 9),
            carbs: hasDishMacros ? Number(dish.carbs) || 0 : round1((kcal * 0.56) / 4),
            fiber: Number(dish.fiber) || 0,
            calciumMg: Number(dish.calciumMg) || 0,
            ironMg: Number(dish.ironMg) || 0,
            zincMg: Number(dish.zincMg) || 0,
            vitaminAMcg: Number(dish.vitaminAMcg) || 0,
            vitaminCMg: Number(dish.vitaminCMg) || 0,
            vitaminDMcg: Number(dish.vitaminDMcg) || 0,
            sodiumMg: Number(dish.sodiumMg) || 0,
            servingSizeGram: Number(dish.servingSizeGram) || 100,
            allergens: Array.isArray(dish.allergens) ? dish.allergens : [],
            isSystemTemplate: Boolean(dish.isSystemTemplate)
        };
    };

    const sumMealGroup = (mealObj = {}, menuTenantId = null) => {
        const rawItems = Array.isArray(mealObj.items) && mealObj.items.length
            ? mealObj.items
            : (mealObj.dishId || mealObj.dishName ? [mealObj] : []);
        const items = rawItems.map((it) => enrichItem(it, menuTenantId));
        const calories = Math.round(items.reduce((s, i) => s + (Number(i.calories) || 0), 0));
        const protein = round1(items.reduce((s, i) => s + (Number(i.protein) || 0), 0));
        const fat = round1(items.reduce((s, i) => s + (Number(i.fat) || 0), 0));
        const carbs = round1(items.reduce((s, i) => s + (Number(i.carbs) || 0), 0));
        return {
            ...mealObj,
            ...(items[0] ? { dishId: items[0].dishId, dishName: items[0].dishName } : {}),
            items,
            calories,
            protein,
            fat,
            carbs
        };
    };

    const bulkOps = [];
    for (const menu of menusMissingMacros) {
        const menuTid = menu.tenantId || null;
        const plainDays = (menu.days || []).map((day) => {
            const breakfast = sumMealGroup(day.breakfast || {}, menuTid);
            const morningSnack = sumMealGroup(day.morningSnack || {}, menuTid);
            const afternoonSnack = sumMealGroup(day.afternoonSnack || {}, menuTid);

            const extractLunch = (arrKey, singleKey) => {
                const raw = Array.isArray(day.lunch?.[arrKey]) && day.lunch[arrKey].length
                    ? day.lunch[arrKey]
                    : (day.lunch?.[singleKey]?.dishId || day.lunch?.[singleKey]?.dishName ? [day.lunch[singleKey]] : []);
                return raw.map((it) => enrichItem(it, menuTid));
            };

            const mainDishes = extractLunch('mainDishes', 'mainDish');
            const stirFryDishes = extractLunch('stirFryDishes', 'stirFryDish');
            const soupDishes = extractLunch('soupDishes', 'soupDish');
            const desserts = extractLunch('desserts', 'dessert');
            const allLunch = [...mainDishes, ...stirFryDishes, ...soupDishes, ...desserts];

            const lunchCalories = Math.round(allLunch.reduce((s, i) => s + (Number(i.calories) || 0), 0));
            const lunchProtein = round1(allLunch.reduce((s, i) => s + (Number(i.protein) || 0), 0));
            const lunchFat = round1(allLunch.reduce((s, i) => s + (Number(i.fat) || 0), 0));
            const lunchCarbs = round1(allLunch.reduce((s, i) => s + (Number(i.carbs) || 0), 0));

            const allDayItems = [...breakfast.items, ...morningSnack.items, ...allLunch, ...afternoonSnack.items];

            return {
                ...day,
                breakfast,
                morningSnack,
                lunch: {
                    ...(day.lunch || {}),
                    mainDishes,
                    stirFryDishes,
                    soupDishes,
                    desserts,
                    calories: lunchCalories,
                    protein: lunchProtein,
                    fat: lunchFat,
                    carbs: lunchCarbs
                },
                afternoonSnack,
                totalCalories: breakfast.calories + morningSnack.calories + lunchCalories + afternoonSnack.calories,
                totalProtein: round1(breakfast.protein + morningSnack.protein + lunchProtein + afternoonSnack.protein),
                totalFat: round1(breakfast.fat + morningSnack.fat + lunchFat + afternoonSnack.fat),
                totalCarbs: round1(breakfast.carbs + morningSnack.carbs + lunchCarbs + afternoonSnack.carbs),
                totalFiber: round1(allDayItems.reduce((s, i) => s + (Number(i.fiber) || 0), 0)),
                totalCalciumMg: round1(allDayItems.reduce((s, i) => s + (Number(i.calciumMg) || 0), 0)),
                totalIronMg: round1(allDayItems.reduce((s, i) => s + (Number(i.ironMg) || 0), 0)),
                totalZincMg: round1(allDayItems.reduce((s, i) => s + (Number(i.zincMg) || 0), 0)),
                totalVitaminAMcg: Math.round(allDayItems.reduce((s, i) => s + (Number(i.vitaminAMcg) || 0), 0)),
                totalVitaminCMg: round1(allDayItems.reduce((s, i) => s + (Number(i.vitaminCMg) || 0), 0)),
                totalVitaminDMcg: round1(allDayItems.reduce((s, i) => s + (Number(i.vitaminDMcg) || 0), 0)),
                totalSodiumMg: Math.round(allDayItems.reduce((s, i) => s + (Number(i.sodiumMg) || 0), 0))
            };
        });

        bulkOps.push({
            updateOne: {
                filter: { _id: menu._id },
                update: { $set: { days: plainDays } }
            }
        });
    }

    if (bulkOps.length > 0) {
        await Menu.bulkWrite(bulkOps, { ordered: false });
    }
    rememberHydratedKey(cacheKey);
};

module.exports = {
    NUTRITION_LEGAL_DOCUMENTS,
    LEGAL_DOCUMENT_BY_CODE,
    MEAL_SCHEDULE_MODES,
    REGION_LABELS_VI,
    resolveNutritionStandard,
    PRESCHOOL_NUTRITION_STANDARDS,
    DEFAULT_STANDARD_INGREDIENTS,
    DEFAULT_PLATFORM_DISHES,
    DEFAULT_MENU_TEMPLATES,
    toEquivalentGrams,
    computeGrossPurchaseGrams,
    computeDishNutritionFromIngredients,
    evaluateMacroBalance,
    hydrateTemplateDaysFromDishes,
    ensurePlatformNutritionLibrarySeeded,
    backfillMenuMacrosIfNeeded
};
