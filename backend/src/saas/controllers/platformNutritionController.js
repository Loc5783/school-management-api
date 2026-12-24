'use strict';
const { logUnexpectedControllerError } = require('../../utils/controllerErrorLogger');

/**
 * @fileoverview Bộ điều khiển Quản trị Kho Món ăn Chuẩn & Bộ Thực đơn Tuần Mẫu (`SuperAdmin Nutrition Library`).
 *
 * Trách nhiệm:
 * - Quản lý Bảng Nguyên liệu Dinh dưỡng Chuẩn 100g (`IngredientMaster` với `tenantId: null, isSystemStandard: true`).
 * - Quản lý Kho Món ăn Chuẩn Kindexa (`Dish` với `tenantId: null, isSystemTemplate: true`), hỗ trợ tự động tính
 *   Năng lượng (Kcal) – Đạm (P) – Béo (L) – Tinh bột (G) từ định lượng nguyên liệu hoặc nhập tay linh hoạt.
 * - Quản lý Bộ Thực đơn Tuần Mẫu Mặc định (`MenuTemplate`) theo độ tuổi (Nhà trẻ / Mẫu giáo / Toàn trường) và mùa.
 *
 * // NOTE: Tuyệt đối chỉ thao tác trên bản ghi cấp nền tảng (`tenantId: null`), không đụng chạm dữ liệu riêng của từng trường.
 */

const Dish = require('../../models/zone5_nutrition/Dish');
const FoodSample = require('../../models/zone5_nutrition/FoodSample');
const IngredientMaster = require('../../models/zone5_nutrition/IngredientMaster');
const Inventory = require('../../models/zone5_nutrition/Inventory');
const Menu = require('../../models/zone5_nutrition/Menu');
const MenuIngredient = require('../../models/zone5_nutrition/MenuIngredient');
const MenuTemplate = require('../../models/zone5_nutrition/MenuTemplate');
const { getWorkDate, startOfWorkDate } = require('../../utils/dateHelpers');
const { isValidObjectId } = require('../../utils/idValidation');
const { ALLERGEN_CODES, normalizeAllergen } = require('../../services/nutritionService');
const {
    NUTRITION_LEGAL_DOCUMENTS,
    MEAL_SCHEDULE_MODES,
    REGION_LABELS_VI,
    PRESCHOOL_NUTRITION_STANDARDS,
    computeDishNutritionFromIngredients,
    evaluateMacroBalance,
    hydrateTemplateDaysFromDishes,
    ensurePlatformNutritionLibrarySeeded
} = require('../../services/platformNutritionLibraryService');
const {
    AGE_NUTRITION_PROFILES,
    DIETARY_REGIME_PROFILES,
    enrichDishScientificProfile,
    evaluateWeekMenuCompatibility,
    generateSmartWeeklyMenu
} = require('../../services/pediatricNutritionScienceService');
const {
    BUILTIN_TEMPLATE_CODE_SET,
    togglePlatformMenuTemplateStatus,
    removeOrDeactivatePlatformMenuTemplate
} = require('../../services/platformMenuTemplateLifecycleService');

const VALID_INGREDIENT_CATEGORIES = new Set([
    'meat', 'seafood', 'vegetable', 'fruit', 'dry_grain', 'dairy', 'spice', 'other'
]);
const VALID_INGREDIENT_UNITS = new Set(['kg', 'g', 'l', 'ml', 'piece', 'box', 'can', 'pack']);
const VALID_DISH_CATEGORIES = new Set([
    'main_course', 'stir_fry', 'soup', 'side_dish', 'dessert', 'snack', 'beverage'
]);
const DISH_CATEGORY_ALIASES = {
    main: 'main_course',
    side: 'side_dish'
};
const VALID_AGE_GROUPS = new Set(['all', 'infant', 'nursery', 'preschool']);
const VALID_DIETARY_REGIMES = new Set([
    'balanced', 'height_immunity', 'underweight_boost', 'weight_control', 'gentle_digestion'
]);
const VALID_DISH_AGE_ENUM = new Set(['6-12m', '1-2', '2-3', '3-4', '4-5', '5-6', 'all']);
const VALID_SEASONS = new Set(['all_year', 'spring_summer', 'autumn_winter']);
const VALID_REGIONS = new Set(['north', 'central', 'south', 'all_regions']);
const VALID_MEAL_SCHEDULE_MODES = new Set(['standard_moet', 'full_boarding_breakfast']);

const normalizeDishAgeGroups = (rawAgeGroup) => {
    if (!Array.isArray(rawAgeGroup) || !rawAgeGroup.length) return ['all'];
    const expanded = [];
    for (const entry of rawAgeGroup) {
        const val = String(entry || '').trim();
        if (val === 'infant') expanded.push('6-12m', '1-2');
        else if (val === 'nursery') expanded.push('1-2', '2-3');
        else if (val === 'preschool') expanded.push('3-4', '4-5', '5-6');
        else if (VALID_DISH_AGE_ENUM.has(val)) expanded.push(val);
        else throw Object.assign(new Error(`Độ tuổi món ăn không hợp lệ: ${val}`), { statusCode: 422 });
    }
    return [...new Set(expanded)];
};

const toSlugCode = (prefix, rawName = '') => {
    const slug = String(rawName || 'ITEM')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/Đ/g, 'D')
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 20) || 'ITEM';
    return `${prefix}_${slug}`;
};

const generateUniquePlatformCode = async (Model, prefix, rawName, extraFilter = {}) => {
    const base = toSlugCode(prefix, rawName);
    let candidate = base;
    let seq = 2;
    while (await Model.exists({ ...extraFilter, code: candidate })) {
        candidate = `${base}_${seq}`;
        seq += 1;
    }
    return candidate;
};

const sanitizeNonNegativeNumber = (val, fallback = 0, label = 'Giá trị số') => {
    if (val === undefined || val === null || val === '') return fallback;
    const num = Number(val);
    if (!Number.isFinite(num) || num < 0) {
        throw Object.assign(new Error(`${label} phải là số hợp lệ không âm`), { statusCode: 422 });
    }
    return Math.round(num * 10) / 10;
};

/**
 * Kiểm tra tính hợp lý khoa học của thông số năng lượng & dưỡng chất (Kcal, Đạm, Béo, Tinh bột)
 * để chặn các dữ liệu phi thực tế (khắc phục M-01, M-02).
 *
 * @param {{ calories: number, protein: number, fat: number, carbs: number, maxMacroSumGram: number, contextLabel: string }} params
 */
const assertScientificallyPlausibleMacros = ({
    calories,
    protein,
    fat,
    carbs,
    maxMacroSumGram,
    contextLabel
}) => {
    const macroSum = Math.round((protein + fat + carbs) * 10) / 10;
    if (macroSum > maxMacroSumGram) {
        throw Object.assign(
            new Error(
                `${contextLabel}: Tổng Đạm (${protein}g) + Béo (${fat}g) + Tinh bột (${carbs}g) = ${macroSum}g vượt quá tổng khối lượng cho phép (${maxMacroSumGram}g).`
            ),
            { statusCode: 422 }
        );
    }
    const expectedKcal = Math.round(protein * 4 + fat * 9 + carbs * 4);
    // Với món/nguyên liệu ít năng lượng (< 40 Kcal) vẫn kiểm tra cận trên theo biên tuyệt đối +40 Kcal.
    const maxAllowed = Math.max(Math.ceil(expectedKcal * 1.65), expectedKcal + 40);
    const minAllowed = expectedKcal >= 40 ? Math.floor(expectedKcal * 0.55) : 0;
    {
        if (calories < minAllowed || calories > maxAllowed) {
            throw Object.assign(
                new Error(
                    `${contextLabel}: Năng lượng (${calories} Kcal) mâu thuẫn với thành phần Đạm/Béo/Tinh bột (ước tính khoa học ~${expectedKcal} Kcal theo công thức 4P + 9L + 4G, biên độ hợp lệ ${minAllowed}–${maxAllowed} Kcal).`
                ),
                { statusCode: 422 }
            );
        }
    }
};

/**
 * Khi một Món ăn Chuẩn được cập nhật thông số dinh dưỡng hoặc tên gọi,
 * tự động đồng bộ lại các Bộ Thực đơn Tuần Mẫu đang tham chiếu món đó bằng BulkWrite.
 */
const refreshTemplatesReferencingDish = async () => {
    const [activeDishes, templates] = await Promise.all([
        Dish.find({ tenantId: null, isSystemTemplate: true, status: 'active' }).lean(),
        MenuTemplate.find({ status: 'active' }).lean()
    ]);
    if (!templates.length) return;
    const dishLookup = new Map();
    for (const d of activeDishes) {
        dishLookup.set(String(d._id), d);
        if (d.code) dishLookup.set(d.code, d);
    }
    const ops = templates.map((tpl) => {
        const { days, averageNutrition } = hydrateTemplateDaysFromDishes(tpl.days, dishLookup);
        return {
            updateOne: {
                filter: { _id: tpl._id },
                update: { $set: { days, averageNutrition } }
            }
        };
    });
    await MenuTemplate.bulkWrite(ops, { ordered: false });
};

/**
 * Tổng quan toàn bộ Thư viện Dinh dưỡng Chuẩn của Hệ thống (SuperAdmin).
 */
const getPlatformNutritionOverviewHandler = async (req, res) => {
    try {
        await ensurePlatformNutritionLibrarySeeded();

        const [ingredients, rawDishes, rawTemplates] = await Promise.all([
            IngredientMaster.find({ tenantId: null, isSystemStandard: true, status: 'active' })
                .sort({ category: 1, name: 1 })
                .lean(),
            Dish.find({ tenantId: null, isSystemTemplate: true, status: 'active' })
                .sort({ category: 1, name: 1 })
                .lean(),
            MenuTemplate.find({})
                .sort({ status: 1, isDefault: -1, targetAgeGroup: 1, name: 1 })
                .lean()
        ]);

        const dishes = rawDishes.map(enrichDishScientificProfile);
        const dishLookup = new Map(dishes.map((d) => [String(d._id), d]));

        const templates = rawTemplates.map((tpl) => ({
            ...tpl,
            status: tpl.status || 'active',
            isBuiltinSystemTemplate: BUILTIN_TEMPLATE_CODE_SET.has(String(tpl.code || '').trim().toUpperCase()),
            macroEvaluation: evaluateMacroBalance(
                tpl.averageNutrition || {},
                tpl.targetAgeGroup || 'preschool',
                tpl.mealScheduleMode || 'full_boarding_breakfast'
            ),
            compatibilityReport: evaluateWeekMenuCompatibility(tpl.days || [], dishLookup, tpl.targetAgeGroup || 'preschool')
        }));

        const categoryCounts = dishes.reduce((acc, d) => {
            acc[d.category] = (acc[d.category] || 0) + 1;
            return acc;
        }, {});
        const regionCounts = dishes.reduce((acc, d) => {
            const rg = d.region || 'all_regions';
            acc[rg] = (acc[rg] || 0) + 1;
            return acc;
        }, {});

        return res.json({
            success: true,
            data: {
                legalDocuments: NUTRITION_LEGAL_DOCUMENTS,
                mealScheduleModes: MEAL_SCHEDULE_MODES,
                regionLabels: REGION_LABELS_VI,
                standards: PRESCHOOL_NUTRITION_STANDARDS,
                ageProfiles: AGE_NUTRITION_PROFILES,
                dietaryRegimes: DIETARY_REGIME_PROFILES,
                ingredients,
                dishes,
                templates,
                summary: {
                    totalStandardIngredients: ingredients.length,
                    totalPlatformDishes: dishes.length,
                    totalMenuTemplates: templates.filter((t) => t.status !== 'inactive').length,
                    activeMenuTemplates: templates.filter((t) => t.status !== 'inactive').length,
                    inactiveMenuTemplates: templates.filter((t) => t.status === 'inactive').length,
                    totalLegalDocuments: NUTRITION_LEGAL_DOCUMENTS.length,
                    categoryCounts,
                    regionCounts
                }
            }
        });
    } catch (error) {
        logUnexpectedControllerError('Lỗi getPlatformNutritionOverviewHandler:', error);
        return res.status(500).json({ message: 'Không thể tải Kho Món ăn & Thực đơn Mẫu của hệ thống' });
    }
};

/**
 * Khôi phục / Đồng bộ lại bộ dữ liệu mẫu chuẩn Kindexa (Idempotent Upsert).
 */
const reseedPlatformNutritionDefaultsHandler = async (req, res) => {
    try {
        const seedResult = await ensurePlatformNutritionLibrarySeeded({ force: true });
        return res.json({
            success: true,
            message: `Đã đồng bộ chuẩn ${seedResult.dishesCount || 0} món ăn, ${seedResult.templatesCount || 0} bộ thực đơn tuần mẫu và ${seedResult.ingredientsCount || 0} nguyên liệu 100g.`,
            data: seedResult
        });
    } catch (error) {
        logUnexpectedControllerError('Lỗi reseedPlatformNutritionDefaultsHandler:', error);
        return res.status(500).json({ message: 'Không thể đồng bộ lại bộ mẫu dinh dưỡng chuẩn' });
    }
};

// ============================================================================
// 1. NGUYÊN LIỆU DINH DƯỠNG CHUẨN (TRÊN 100G)
// ============================================================================

const listPlatformIngredientsHandler = async (req, res) => {
    try {
        await ensurePlatformNutritionLibrarySeeded();
        const query = { tenantId: null, isSystemStandard: true, status: 'active' };
        if (req.query?.category && VALID_INGREDIENT_CATEGORIES.has(req.query.category)) {
            query.category = req.query.category;
        }
        const data = await IngredientMaster.find(query).sort({ category: 1, name: 1 }).lean();
        return res.json({ success: true, count: data.length, data });
    } catch (error) {
        return res.status(500).json({ message: 'Không thể tải danh mục nguyên liệu chuẩn' });
    }
};

const createPlatformIngredientHandler = async (req, res) => {
    try {
        const {
            name,
            code,
            category,
            unit = 'g',
            caloriesPer100g,
            proteinPer100g,
            fatPer100g,
            carbsPer100g,
            standardPrice,
            allergens = [],
            description = ''
        } = req.body || {};

        const cleanName = String(name || '').trim();
        if (!cleanName) {
            return res.status(400).json({ message: 'Vui lòng nhập tên nguyên liệu chuẩn' });
        }
        if (!VALID_INGREDIENT_CATEGORIES.has(category)) {
            return res.status(422).json({ message: 'Nhóm nguyên liệu không hợp lệ' });
        }
        if (!VALID_INGREDIENT_UNITS.has(unit)) {
            return res.status(422).json({ message: 'Đơn vị tính không hợp lệ' });
        }

        const cleanAllergens = [...new Set((Array.isArray(allergens) ? allergens : [])
            .map(normalizeAllergen)
            .filter((al) => ALLERGEN_CODES.includes(al)))];

        const resolvedCode = code
            ? String(code).trim().toUpperCase()
            : await generateUniquePlatformCode(IngredientMaster, 'NL', cleanName, { tenantId: null });

        const cleanCalories = Math.round(sanitizeNonNegativeNumber(caloriesPer100g, 0, 'Năng lượng Kcal/100g'));
        const cleanProtein = sanitizeNonNegativeNumber(proteinPer100g, 0, 'Đạm (g/100g)');
        const cleanFat = sanitizeNonNegativeNumber(fatPer100g, 0, 'Chất béo (g/100g)');
        const cleanCarbs = sanitizeNonNegativeNumber(carbsPer100g, 0, 'Tinh bột (g/100g)');

        if (cleanCalories > 900) {
            return res.status(422).json({ message: 'Năng lượng trên 100g thực phẩm không thể vượt quá 900 Kcal (mức tối đa của chất béo nguyên chất).' });
        }
        assertScientificallyPlausibleMacros({
            calories: cleanCalories,
            protein: cleanProtein,
            fat: cleanFat,
            carbs: cleanCarbs,
            maxMacroSumGram: 100,
            contextLabel: 'Nguyên liệu 100g'
        });

        const created = await IngredientMaster.create({
            tenantId: null,
            isSystemStandard: true,
            name: cleanName,
            code: resolvedCode,
            category,
            unit,
            caloriesPer100g: cleanCalories,
            proteinPer100g: cleanProtein,
            fatPer100g: cleanFat,
            carbsPer100g: cleanCarbs,
            fiberPer100g: sanitizeNonNegativeNumber(req.body?.fiberPer100g, 0),
            refusePct: Math.min(85, sanitizeNonNegativeNumber(req.body?.refusePct, 0)),
            calciumMgPer100g: sanitizeNonNegativeNumber(req.body?.calciumMgPer100g, 0),
            ironMgPer100g: sanitizeNonNegativeNumber(req.body?.ironMgPer100g, 0),
            zincMgPer100g: sanitizeNonNegativeNumber(req.body?.zincMgPer100g, 0),
            vitaminAMcgPer100g: Math.round(sanitizeNonNegativeNumber(req.body?.vitaminAMcgPer100g, 0)),
            vitaminCMgPer100g: sanitizeNonNegativeNumber(req.body?.vitaminCMgPer100g, 0),
            vitaminDMcgPer100g: sanitizeNonNegativeNumber(req.body?.vitaminDMcgPer100g, 0),
            sodiumMgPer100g: Math.round(sanitizeNonNegativeNumber(req.body?.sodiumMgPer100g, 0)),
            standardPrice: Math.round(sanitizeNonNegativeNumber(standardPrice, 0)),
            allergens: cleanAllergens,
            vnFoodGroupLabel: String(req.body?.vnFoodGroupLabel || '').trim(),
            legalSourceCitation: String(
                req.body?.legalSourceCitation || 'Bảng Thành phần Thực phẩm Việt Nam — Viện Dinh dưỡng (Bộ Y tế, 2017)'
            ).trim(),
            description: String(description || 'Nguyên liệu chuẩn dinh dưỡng Kindexa').trim(),
            status: 'active'
        });

        return res.status(201).json({
            success: true,
            message: 'Đã thêm nguyên liệu dinh dưỡng chuẩn vào kho hệ thống',
            data: created
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ message: 'Mã nguyên liệu chuẩn này đã tồn tại' });
        }
        return res.status(400).json({ message: error.message || 'Không thể tạo nguyên liệu chuẩn' });
    }
};

const updatePlatformIngredientHandler = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID nguyên liệu không hợp lệ' });
        }
        const existing = await IngredientMaster.findOne({
            _id: req.params.id,
            tenantId: null,
            isSystemStandard: true
        });
        if (!existing) {
            return res.status(404).json({ message: 'Không tìm thấy nguyên liệu chuẩn' });
        }

        const body = req.body || {};
        if (body.name !== undefined) {
            const cleanName = String(body.name || '').trim();
            if (!cleanName) return res.status(422).json({ message: 'Tên nguyên liệu không được để trống' });
            existing.name = cleanName;
        }
        if (body.category !== undefined) {
            if (!VALID_INGREDIENT_CATEGORIES.has(body.category)) {
                return res.status(422).json({ message: 'Nhóm nguyên liệu không hợp lệ' });
            }
            existing.category = body.category;
        }
        if (body.unit !== undefined) {
            if (!VALID_INGREDIENT_UNITS.has(body.unit)) {
                return res.status(422).json({ message: 'Đơn vị tính không hợp lệ' });
            }
            existing.unit = body.unit;
        }
        if (body.caloriesPer100g !== undefined) {
            existing.caloriesPer100g = Math.round(sanitizeNonNegativeNumber(body.caloriesPer100g, 0));
        }
        if (body.proteinPer100g !== undefined) {
            existing.proteinPer100g = sanitizeNonNegativeNumber(body.proteinPer100g, 0);
        }
        if (body.fatPer100g !== undefined) {
            existing.fatPer100g = sanitizeNonNegativeNumber(body.fatPer100g, 0);
        }
        if (body.carbsPer100g !== undefined) {
            existing.carbsPer100g = sanitizeNonNegativeNumber(body.carbsPer100g, 0);
        }
        if (body.fiberPer100g !== undefined) existing.fiberPer100g = sanitizeNonNegativeNumber(body.fiberPer100g, 0);
        if (body.refusePct !== undefined) existing.refusePct = Math.min(85, sanitizeNonNegativeNumber(body.refusePct, 0));
        if (body.calciumMgPer100g !== undefined) existing.calciumMgPer100g = sanitizeNonNegativeNumber(body.calciumMgPer100g, 0);
        if (body.ironMgPer100g !== undefined) existing.ironMgPer100g = sanitizeNonNegativeNumber(body.ironMgPer100g, 0);
        if (body.zincMgPer100g !== undefined) existing.zincMgPer100g = sanitizeNonNegativeNumber(body.zincMgPer100g, 0);
        if (body.vitaminAMcgPer100g !== undefined) existing.vitaminAMcgPer100g = Math.round(sanitizeNonNegativeNumber(body.vitaminAMcgPer100g, 0));
        if (body.vitaminCMgPer100g !== undefined) existing.vitaminCMgPer100g = sanitizeNonNegativeNumber(body.vitaminCMgPer100g, 0);
        if (body.vitaminDMcgPer100g !== undefined) existing.vitaminDMcgPer100g = sanitizeNonNegativeNumber(body.vitaminDMcgPer100g, 0);
        if (body.sodiumMgPer100g !== undefined) existing.sodiumMgPer100g = Math.round(sanitizeNonNegativeNumber(body.sodiumMgPer100g, 0));
        if (body.legalSourceCitation !== undefined) existing.legalSourceCitation = String(body.legalSourceCitation || '').trim();
        if (body.standardPrice !== undefined) {
            existing.standardPrice = Math.round(sanitizeNonNegativeNumber(body.standardPrice, 0));
        }
        if (Array.isArray(body.allergens)) {
            existing.allergens = [...new Set(body.allergens.map(normalizeAllergen).filter((a) => ALLERGEN_CODES.includes(a)))];
        }
        if (body.description !== undefined) {
            existing.description = String(body.description || '').trim();
        }

        if (existing.caloriesPer100g > 900) {
            return res.status(422).json({ message: 'Năng lượng trên 100g thực phẩm không thể vượt quá 900 Kcal.' });
        }
        assertScientificallyPlausibleMacros({
            calories: existing.caloriesPer100g || 0,
            protein: existing.proteinPer100g || 0,
            fat: existing.fatPer100g || 0,
            carbs: existing.carbsPer100g || 0,
            maxMacroSumGram: 100,
            contextLabel: 'Nguyên liệu 100g'
        });

        await existing.save();

        // Đồng bộ lại các món ăn chuẩn dùng chế độ tự động tính từ nguyên liệu này bằng BulkWrite
        const impactedDishes = await Dish.find({
            tenantId: null,
            isSystemTemplate: true,
            nutritionSourceMode: 'auto_from_ingredients',
            'ingredients.ingredientId': existing._id
        }).lean();
        if (impactedDishes.length > 0) {
            const neededIngIds = [...new Set(impactedDishes.flatMap((d) => (d.ingredients || []).map((i) => String(i.ingredientId))))];
            const masters = await IngredientMaster.find({
                _id: { $in: neededIngIds },
                tenantId: null,
                isSystemStandard: true
            }).lean();
            const masterById = new Map(masters.map((m) => [String(m._id), m]));
            const dishOps = impactedDishes.map((d) => {
                const computed = computeDishNutritionFromIngredients(d.ingredients, masterById);
                return {
                    updateOne: {
                        filter: { _id: d._id },
                        update: {
                            $set: {
                                ingredients: computed.ingredients,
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
                                grossPurchaseGram: computed.totals.grossPurchaseGram,
                                allergens: computed.allergens.filter((al) => ALLERGEN_CODES.includes(al))
                            }
                        }
                    }
                };
            });
            await Dish.bulkWrite(dishOps, { ordered: false });
            await refreshTemplatesReferencingDish();
        }

        return res.json({
            success: true,
            message: 'Đã cập nhật nguyên liệu dinh dưỡng chuẩn',
            data: existing
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ message: 'Mã nguyên liệu chuẩn bị trùng lặp' });
        }
        return res.status(error.statusCode || 400).json({ message: error.message || 'Không thể cập nhật nguyên liệu chuẩn' });
    }
};

const deletePlatformIngredientHandler = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID nguyên liệu không hợp lệ' });
        }
        const ingredient = await IngredientMaster.findOne({
            _id: req.params.id,
            tenantId: null,
            isSystemStandard: true
        });
        if (!ingredient) {
            return res.status(404).json({ message: 'Không tìm thấy nguyên liệu chuẩn' });
        }

        const [hasAvailableStock, usedInActiveDish] = await Promise.all([
            Inventory.exists({
                ingredientId: ingredient._id,
                quantity: { $gt: 0 },
                status: { $in: ['available', 'near_expiry'] }
            }),
            Dish.exists({
                status: 'active',
                'ingredients.ingredientId': ingredient._id
            })
        ]);
        if (hasAvailableStock || usedInActiveDish) {
            return res.status(409).json({
                message: usedInActiveDish
                    ? 'Không thể xóa nguyên liệu chuẩn đang nằm trong công thức của món ăn đang hoạt động. Vui lòng gỡ khỏi công thức hoặc ngừng món ăn trước.'
                    : 'Không thể xóa nguyên liệu chuẩn khi vẫn còn lô hàng tồn kho khả dụng tại các cơ sở trường.'
            });
        }

        const [usedInDishHistory, usedInInventoryHistory, usedInMenuIngredient] = await Promise.all([
            Dish.exists({ 'ingredients.ingredientId': ingredient._id }),
            Inventory.exists({ ingredientId: ingredient._id }),
            MenuIngredient.exists({ ingredientId: ingredient._id })
        ]);
        if (usedInDishHistory || usedInInventoryHistory || usedInMenuIngredient) {
            ingredient.status = 'inactive';
            await ingredient.save();
            return res.json({
                success: true,
                action: 'deactivated',
                message: 'Nguyên liệu đã có lịch sử gắn với công thức món ăn, thực đơn hoặc kho nên đã chuyển sang ngừng sử dụng để bảo toàn dữ liệu.'
            });
        }

        await ingredient.deleteOne();
        return res.json({ success: true, action: 'deleted', message: 'Đã xóa nguyên liệu chuẩn khỏi danh mục.' });
    } catch (error) {
        return res.status(400).json({ message: error.message || 'Không thể xóa nguyên liệu chuẩn' });
    }
};

// ============================================================================
// 2. KHO MÓN ĂN CHUẨN TOÀN HỆ THỐNG (SHARED DISH LIBRARY)
// ============================================================================

const buildPlatformDishPayload = async (body = {}, existingDish = null) => {
    const cleanName = String(body.name ?? existingDish?.name ?? '').trim();
    if (!cleanName) {
        throw Object.assign(new Error('Vui lòng nhập tên món ăn chuẩn'), { statusCode: 400 });
    }

    const rawCategory = String(body.category ?? existingDish?.category ?? 'main_course').trim();
    const category = DISH_CATEGORY_ALIASES[rawCategory] || rawCategory;
    if (!VALID_DISH_CATEGORIES.has(category)) {
        throw Object.assign(new Error('Phân nhóm món ăn không hợp lệ'), { statusCode: 422 });
    }

    const rawIngredients = Array.isArray(body.ingredients)
        ? body.ingredients
        : (existingDish?.ingredients || []);

    let computed = { ingredients: [], totals: { calories: 0, protein: 0, fat: 0, carbs: 0, servingSizeGram: 100 }, allergens: [] };
    if (rawIngredients.length > 0) {
        const ids = rawIngredients.map((i) => String(i?.ingredientId || '')).filter(isValidObjectId);
        const masters = await IngredientMaster.find({
            _id: { $in: ids },
            tenantId: null,
            isSystemStandard: true,
            status: 'active'
        }).lean();
        const masterById = new Map(masters.map((m) => [String(m._id), m]));
        computed = computeDishNutritionFromIngredients(rawIngredients, masterById);
    }

    const requestedMode = body.nutritionSourceMode || existingDish?.nutritionSourceMode || (computed.ingredients.length > 0 ? 'auto_from_ingredients' : 'manual');
    const isAuto = requestedMode === 'auto_from_ingredients' && computed.ingredients.length > 0;

    const calories = isAuto
        ? computed.totals.calories
        : Math.round(sanitizeNonNegativeNumber(body.calories ?? existingDish?.calories, computed.totals.calories));
    const protein = isAuto
        ? computed.totals.protein
        : sanitizeNonNegativeNumber(body.protein ?? existingDish?.protein, computed.totals.protein);
    const fat = isAuto
        ? computed.totals.fat
        : sanitizeNonNegativeNumber(body.fat ?? existingDish?.fat, computed.totals.fat);
    const carbs = isAuto
        ? computed.totals.carbs
        : sanitizeNonNegativeNumber(body.carbs ?? existingDish?.carbs, computed.totals.carbs);
    const rawServing = Math.round(
        sanitizeNonNegativeNumber(body.servingSizeGram ?? existingDish?.servingSizeGram, computed.totals.servingSizeGram || 120, 'Khẩu phần (g)')
    );
    if (!isAuto && (rawServing < 5 || rawServing > 800)) {
        throw Object.assign(
            new Error(`Khẩu phần 1 bé mầm non (${rawServing}g) nằm ngoài ngưỡng hợp lý 5g – 800g. Vui lòng kiểm tra lại định lượng.`),
            { statusCode: 422 }
        );
    }
    const servingSizeGram = Math.max(5, rawServing);

    if (!isAuto) {
        assertScientificallyPlausibleMacros({
            calories,
            protein,
            fat,
            carbs,
            maxMacroSumGram: servingSizeGram,
            contextLabel: `Món ăn "${cleanName}" (khẩu phần ${servingSizeGram}g)`
        });
    }

    const manualAllergens = Array.isArray(body.allergens)
        ? body.allergens.map(normalizeAllergen).filter((al) => ALLERGEN_CODES.includes(al))
        : (existingDish?.allergens || []);
    const mergedAllergens = [...new Set([...manualAllergens, ...(isAuto ? computed.allergens : [])])]
        .filter((al) => ALLERGEN_CODES.includes(al));

    const ageGroup = Array.isArray(body.ageGroup) && body.ageGroup.length > 0
        ? normalizeDishAgeGroups(body.ageGroup)
        : (existingDish?.ageGroup || ['all']);

    const region = VALID_REGIONS.has(body.region) ? body.region : (existingDish?.region || 'all_regions');
    const isAllergyAlternative = body.isAllergyAlternative !== undefined
        ? Boolean(body.isAllergyAlternative)
        : Boolean(existingDish?.isAllergyAlternative);

    const basePayload = {
        name: cleanName,
        category,
        region,
        isAllergyAlternative,
        ageGroup,
        servingSizeGram,
        grossPurchaseGram: isAuto ? (computed.totals.grossPurchaseGram || servingSizeGram) : servingSizeGram,
        calories,
        protein,
        fat,
        carbs,
        fiber: isAuto ? (computed.totals.fiber || 0) : sanitizeNonNegativeNumber(body.fiber ?? existingDish?.fiber, 0),
        calciumMg: isAuto ? (computed.totals.calciumMg || 0) : sanitizeNonNegativeNumber(body.calciumMg ?? existingDish?.calciumMg, 0),
        ironMg: isAuto ? (computed.totals.ironMg || 0) : sanitizeNonNegativeNumber(body.ironMg ?? existingDish?.ironMg, 0),
        zincMg: isAuto ? (computed.totals.zincMg || 0) : sanitizeNonNegativeNumber(body.zincMg ?? existingDish?.zincMg, 0),
        vitaminAMcg: isAuto ? (computed.totals.vitaminAMcg || 0) : Math.round(sanitizeNonNegativeNumber(body.vitaminAMcg ?? existingDish?.vitaminAMcg, 0)),
        vitaminCMg: isAuto ? (computed.totals.vitaminCMg || 0) : sanitizeNonNegativeNumber(body.vitaminCMg ?? existingDish?.vitaminCMg, 0),
        vitaminDMcg: isAuto ? (computed.totals.vitaminDMcg || 0) : sanitizeNonNegativeNumber(body.vitaminDMcg ?? existingDish?.vitaminDMcg, 0),
        sodiumMg: isAuto ? (computed.totals.sodiumMg || 0) : Math.round(sanitizeNonNegativeNumber(body.sodiumMg ?? existingDish?.sodiumMg, 0)),
        allergens: mergedAllergens,
        ingredients: computed.ingredients,
        nutritionSourceMode: isAuto ? 'auto_from_ingredients' : 'manual',
        nutritionQualityNote: String(body.nutritionQualityNote ?? existingDish?.nutritionQualityNote ?? '').trim(),
        recipe: String(body.recipe ?? existingDish?.recipe ?? '').trim(),
        prepInstructions: String(body.prepInstructions ?? existingDish?.prepInstructions ?? '').trim(),
        cookingSteps: Array.isArray(body.cookingSteps)
            ? body.cookingSteps.map((s) => String(s || '').trim()).filter(Boolean)
            : (existingDish?.cookingSteps || []),
        textureByAge: body.textureByAge && typeof body.textureByAge === 'object'
            ? {
                infant: String(body.textureByAge.infant ?? existingDish?.textureByAge?.infant ?? '').trim(),
                nursery: String(body.textureByAge.nursery ?? existingDish?.textureByAge?.nursery ?? '').trim(),
                preschool: String(body.textureByAge.preschool ?? existingDish?.textureByAge?.preschool ?? '').trim()
            }
            : (existingDish?.textureByAge || {}),
        sampleRetentionRule: String(body.sampleRetentionRule ?? existingDish?.sampleRetentionRule ?? '').trim(),
        suitableDietModes: Array.isArray(body.suitableDietModes)
            ? body.suitableDietModes.filter((m) => VALID_DIETARY_REGIMES.has(m))
            : (existingDish?.suitableDietModes || []),
        micronutrientHighlights: Array.isArray(body.micronutrientHighlights)
            ? body.micronutrientHighlights.map((m) => String(m || '').trim()).filter(Boolean)
            : (existingDish?.micronutrientHighlights || []),
        incompatibilities: Array.isArray(body.incompatibilities)
            ? body.incompatibilities
                .map((inc) => ({
                    targetLabel: String(inc?.targetLabel || '').trim(),
                    severity: inc?.severity === 'hard_block' ? 'hard_block' : 'caution',
                    timingRule: String(inc?.timingRule || '').trim(),
                    reason: String(inc?.reason || '').trim(),
                    symptomRisk: String(inc?.symptomRisk || '').trim()
                }))
                .filter((inc) => inc.targetLabel)
            : (existingDish?.incompatibilities || []),
        foodSafetyNote: String(body.foodSafetyNote ?? existingDish?.foodSafetyNote ?? '').trim()
    };

    const hasCustomIncompatibilities = Array.isArray(body.incompatibilities) && body.incompatibilities.length > 0;
    const enriched = enrichDishScientificProfile(basePayload, {
        recomputeDerived: !hasCustomIncompatibilities
    });
    return {
        ...basePayload,
        prepInstructions: enriched.prepInstructions,
        cookingSteps: enriched.cookingSteps,
        textureByAge: enriched.textureByAge,
        sampleRetentionRule: enriched.sampleRetentionRule,
        primaryProteinGroup: enriched.primaryProteinGroup,
        suitableDietModes: enriched.suitableDietModes,
        micronutrientHighlights: enriched.micronutrientHighlights,
        foodSafetyTags: enriched.foodSafetyTags,
        incompatibilities: enriched.incompatibilities,
        foodSafetyNote: enriched.foodSafetyNote,
        legalBasisCodes: Array.isArray(body.legalBasisCodes) && body.legalBasisCodes.length > 0
            ? body.legalBasisCodes
            : enriched.legalBasisCodes,
        legalCitationSummary: String(body.legalCitationSummary ?? existingDish?.legalCitationSummary ?? enriched.legalCitationSummary).trim()
    };
};

const listPlatformDishesHandler = async (req, res) => {
    try {
        await ensurePlatformNutritionLibrarySeeded();
        const query = { tenantId: null, isSystemTemplate: true, status: 'active' };
        const normalizedCat = DISH_CATEGORY_ALIASES[req.query?.category] || req.query?.category;
        if (normalizedCat && VALID_DISH_CATEGORIES.has(normalizedCat)) {
            query.category = normalizedCat;
        }
        const rawData = await Dish.find(query).sort({ category: 1, name: 1 }).lean();
        const data = rawData.map(enrichDishScientificProfile);
        return res.json({ success: true, count: data.length, data });
    } catch (error) {
        return res.status(500).json({ message: 'Không thể tải Kho Món ăn Chuẩn' });
    }
};

const createPlatformDishHandler = async (req, res) => {
    try {
        const payload = await buildPlatformDishPayload(req.body || {}, null);
        const code = req.body?.code
            ? String(req.body.code).trim().toUpperCase()
            : await generateUniquePlatformCode(Dish, 'HN', payload.name, { tenantId: null, isSystemTemplate: true });

        const created = await Dish.create({
            ...payload,
            code,
            tenantId: null,
            isSystemTemplate: true,
            status: 'active'
        });

        return res.status(201).json({
            success: true,
            message: `Đã thêm món chuẩn "${created.name}" (${created.calories} Kcal) vào Kho Kindexa`,
            data: created
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ message: 'Tên món ăn chuẩn này đã tồn tại trong Kho Kindexa' });
        }
        return res.status(error.statusCode || 400).json({ message: error.message || 'Không thể tạo món ăn chuẩn' });
    }
};

const updatePlatformDishHandler = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID món ăn chuẩn không hợp lệ' });
        }
        const existing = await Dish.findOne({
            _id: req.params.id,
            tenantId: null,
            isSystemTemplate: true
        });
        if (!existing) {
            return res.status(404).json({ message: 'Không tìm thấy món ăn trong Kho Chuẩn Kindexa' });
        }

        const payload = await buildPlatformDishPayload(req.body || {}, existing);
        Object.assign(existing, payload);

        await existing.save();
        await refreshTemplatesReferencingDish();

        return res.json({
            success: true,
            message: `Đã cập nhật món chuẩn "${existing.name}" và đồng bộ dinh dưỡng sang các Thực đơn Mẫu`,
            data: existing
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ message: 'Tên món ăn chuẩn bị trùng lặp trong Kho Kindexa' });
        }
        return res.status(error.statusCode || 400).json({ message: error.message || 'Không thể cập nhật món ăn chuẩn' });
    }
};

const buildPlatformDishMenuRefConditions = (id) => [
    { 'days.breakfast.dishId': id },
    { 'days.morningSnack.dishId': id },
    { 'days.afternoonSnack.dishId': id },
    { 'days.dinner.dishId': id },
    { 'days.breakfast.items.dishId': id },
    { 'days.morningSnack.items.dishId': id },
    { 'days.afternoonSnack.items.dishId': id },
    { 'days.dinner.items.dishId': id },
    { 'days.lunch.mainDish.dishId': id },
    { 'days.lunch.stirFryDish.dishId': id },
    { 'days.lunch.soupDish.dishId': id },
    { 'days.lunch.dessert.dishId': id },
    { 'days.lunch.mainDishes.dishId': id },
    { 'days.lunch.stirFryDishes.dishId': id },
    { 'days.lunch.soupDishes.dishId': id },
    { 'days.lunch.desserts.dishId': id },
    { 'allergySubstitutions.dishId': id },
    { 'allergySubstitutions.replacementDishId': id },
    { 'allergyWarnings.dishId': id },
    { 'allergyWarnings.replacementDishId': id }
];

const buildTemplateDishRefConditions = (id) => [
    { 'days.breakfast.items.dishId': id },
    { 'days.morningSnack.items.dishId': id },
    { 'days.afternoonSnack.items.dishId': id },
    { 'days.dinner.items.dishId': id },
    { 'days.lunch.mainDishes.dishId': id },
    { 'days.lunch.stirFryDishes.dishId': id },
    { 'days.lunch.soupDishes.dishId': id },
    { 'days.lunch.desserts.dishId': id }
];

const deletePlatformDishHandler = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID món ăn chuẩn không hợp lệ' });
        }
        const dish = await Dish.findOne({
            _id: req.params.id,
            tenantId: null,
            isSystemTemplate: true
        });
        if (!dish) {
            return res.status(404).json({ message: 'Không tìm thấy món ăn trong Kho Chuẩn' });
        }

        const id = dish._id;
        const todayStart = startOfWorkDate(getWorkDate());
        const menuDishRefs = buildPlatformDishMenuRefConditions(id);
        const templateDishRefs = buildTemplateDishRefConditions(id);

        const [usedInActiveTemplate, usedInActiveSchoolMenus] = await Promise.all([
            MenuTemplate.exists({
                status: 'active',
                $or: templateDishRefs
            }),
            Menu.exists({
                $and: [
                    {
                        $or: [
                            { status: { $in: ['draft', 'pending_approval'] } },
                            { status: 'published', endDate: { $gte: todayStart } }
                        ]
                    },
                    { $or: menuDishRefs }
                ]
            })
        ]);

        if (usedInActiveTemplate || usedInActiveSchoolMenus) {
            return res.status(409).json({
                message: usedInActiveTemplate
                    ? 'Không thể xóa món ăn chuẩn đang được sử dụng trong Bộ Thực đơn Tuần Mẫu đang hoạt động.'
                    : 'Không thể xóa món ăn chuẩn đang được sử dụng trong thực đơn đang mở, chờ duyệt hoặc đang công bố còn hiệu lực tại các trường.'
            });
        }

        const [usedInAnyTemplate, usedInHistoricalMenus, usedInMenuIngredients, usedInFoodSamples] = await Promise.all([
            MenuTemplate.exists({ $or: templateDishRefs }),
            Menu.exists({ $or: menuDishRefs }),
            MenuIngredient.exists({ dishId: id }),
            FoodSample.exists({ dishName: dish.name })
        ]);

        if (usedInAnyTemplate || usedInHistoricalMenus || usedInMenuIngredients || usedInFoodSamples) {
            dish.status = 'inactive';
            await dish.save();
            return res.json({
                success: true,
                action: 'deactivated',
                message: 'Món ăn đã có lịch sử sử dụng trong thực đơn hoặc sổ lưu mẫu nên được ngừng sử dụng để bảo toàn lịch sử.'
            });
        }

        await dish.deleteOne();
        return res.json({ success: true, action: 'deleted', message: 'Đã xóa món ăn khỏi Kho Chuẩn.' });
    } catch (error) {
        return res.status(400).json({ message: error.message || 'Không thể xóa món ăn chuẩn' });
    }
};

// ============================================================================
// 3. BỘ THỰC ĐƠN TUẦN MẪU MẶC ĐỊNH (DEFAULT WEEKLY MENU TEMPLATES)
// ============================================================================

const listPlatformMenuTemplatesHandler = async (req, res) => {
    try {
        await ensurePlatformNutritionLibrarySeeded();
        const filter = {};
        if (req.query?.status && ['active', 'inactive'].includes(req.query.status)) {
            filter.status = req.query.status;
        }
        const templates = await MenuTemplate.find(filter)
            .sort({ status: 1, isDefault: -1, targetAgeGroup: 1, name: 1 })
            .lean();
        const data = templates.map((tpl) => ({
            ...tpl,
            status: tpl.status || 'active',
            isBuiltinSystemTemplate: BUILTIN_TEMPLATE_CODE_SET.has(String(tpl.code || '').trim().toUpperCase()),
            macroEvaluation: evaluateMacroBalance(
                tpl.averageNutrition || {},
                tpl.targetAgeGroup || 'preschool',
                tpl.mealScheduleMode || 'full_boarding_breakfast'
            )
        }));
        return res.json({ success: true, count: data.length, data });
    } catch (error) {
        return res.status(500).json({ message: 'Không thể tải danh sách Thực đơn Tuần Mẫu' });
    }
};

const createPlatformMenuTemplateHandler = async (req, res) => {
    try {
        const {
            name,
            code,
            description = '',
            targetAgeGroup = 'preschool',
            season = 'all_year',
            nutritionGoalNote = '',
            days: rawDays = [],
            isDefault = true
        } = req.body || {};

        const cleanName = String(name || '').trim();
        if (!cleanName) {
            return res.status(400).json({ message: 'Vui lòng nhập tên Bộ Thực đơn Tuần Mẫu' });
        }
        if (!VALID_AGE_GROUPS.has(targetAgeGroup)) {
            return res.status(422).json({ message: 'Độ tuổi mục tiêu không hợp lệ' });
        }
        if (!VALID_SEASONS.has(season)) {
            return res.status(422).json({ message: 'Mùa áp dụng không hợp lệ' });
        }

        const activeDishes = await Dish.find({
            tenantId: null,
            isSystemTemplate: true,
            status: 'active'
        }).lean();
        const dishLookup = new Map();
        for (const d of activeDishes) {
            dishLookup.set(String(d._id), d);
            if (d.code) dishLookup.set(d.code, d);
        }

        const { days, averageNutrition } = hydrateTemplateDaysFromDishes(rawDays, dishLookup);
        if (!averageNutrition.calories || averageNutrition.calories <= 0) {
            return res.status(422).json({ message: 'Vui lòng chọn ít nhất một món ăn cho Bộ Thực đơn Tuần Mẫu trước khi lưu' });
        }

        const compatibilityReport = evaluateWeekMenuCompatibility(days, dishLookup, targetAgeGroup);
        if (!compatibilityReport.valid) {
            const firstBlock = compatibilityReport.hardBlocks[0];
            return res.status(422).json({
                code: 'FOOD_INCOMPATIBILITY_CONFLICT',
                message: `${firstBlock.dayLabel}: ${firstBlock.message}`,
                compatibilityReport
            });
        }

        const dietaryRegime = VALID_DIETARY_REGIMES.has(req.body?.dietaryRegime)
            ? req.body.dietaryRegime
            : 'balanced';
        const region = VALID_REGIONS.has(req.body?.region) ? req.body.region : 'all_regions';
        const mealScheduleMode = VALID_MEAL_SCHEDULE_MODES.has(req.body?.mealScheduleMode)
            ? req.body.mealScheduleMode
            : 'full_boarding_breakfast';
        const resolvedCode = code
            ? String(code).trim().toUpperCase()
            : await generateUniquePlatformCode(MenuTemplate, 'TPL', cleanName);

        const created = await MenuTemplate.create({
            code: resolvedCode,
            name: cleanName,
            description: String(description || '').trim(),
            targetAgeGroup,
            dietaryRegime,
            season,
            region,
            mealScheduleMode,
            legalCitationSummary: String(
                req.body?.legalCitationSummary ||
                'VBHN 01/VBHN-BGDĐT (TT 51/2020/TT-BGDĐT), Bảng TPTP Việt Nam (Bộ Y tế 2017) & QĐ 1246/QĐ-BYT'
            ).trim(),
            nutritionGoalNote: String(nutritionGoalNote || '').trim(),
            days,
            averageNutrition,
            isDefault: Boolean(isDefault),
            status: 'active',
            createdByName: req.platformAdmin?.fullName || req.platformAdmin?.username || 'SuperAdmin Hệ thống'
        });

        return res.status(201).json({
            success: true,
            message: `Đã tạo Bộ Thực đơn Tuần Mẫu "${created.name}" (${created.averageNutrition.calories} Kcal/ngày)`,
            data: {
                ...created.toObject(),
                macroEvaluation: evaluateMacroBalance(created.averageNutrition, created.targetAgeGroup, created.mealScheduleMode)
            }
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ message: 'Mã hoặc tên Bộ Thực đơn Mẫu đã tồn tại' });
        }
        return res.status(400).json({ message: error.message || 'Không thể tạo Bộ Thực đơn Tuần Mẫu' });
    }
};

const updatePlatformMenuTemplateHandler = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID Thực đơn Mẫu không hợp lệ' });
        }
        const existing = await MenuTemplate.findById(req.params.id);
        if (!existing) {
            return res.status(404).json({ message: 'Không tìm thấy Bộ Thực đơn Tuần Mẫu' });
        }

        const body = req.body || {};
        if (body.name !== undefined) {
            const cleanName = String(body.name || '').trim();
            if (!cleanName) return res.status(422).json({ message: 'Tên Bộ Thực đơn Mẫu không được để trống' });
            existing.name = cleanName;
        }
        if (body.description !== undefined) existing.description = String(body.description || '').trim();
        if (body.nutritionGoalNote !== undefined) existing.nutritionGoalNote = String(body.nutritionGoalNote || '').trim();
        if (body.targetAgeGroup !== undefined) {
            if (!VALID_AGE_GROUPS.has(body.targetAgeGroup)) {
                return res.status(422).json({ message: 'Độ tuổi mục tiêu không hợp lệ' });
            }
            existing.targetAgeGroup = body.targetAgeGroup;
        }
        if (body.season !== undefined) {
            if (!VALID_SEASONS.has(body.season)) {
                return res.status(422).json({ message: 'Mùa áp dụng không hợp lệ' });
            }
            existing.season = body.season;
        }
        if (body.dietaryRegime !== undefined) {
            if (!VALID_DIETARY_REGIMES.has(body.dietaryRegime)) {
                return res.status(422).json({ message: 'Chế độ dinh dưỡng không hợp lệ' });
            }
            existing.dietaryRegime = body.dietaryRegime;
        }
        if (body.region !== undefined && VALID_REGIONS.has(body.region)) existing.region = body.region;
        if (body.mealScheduleMode !== undefined && VALID_MEAL_SCHEDULE_MODES.has(body.mealScheduleMode)) {
            existing.mealScheduleMode = body.mealScheduleMode;
        }
        if (body.legalCitationSummary !== undefined) {
            existing.legalCitationSummary = String(body.legalCitationSummary || '').trim();
        }
        if (body.isDefault !== undefined) existing.isDefault = Boolean(body.isDefault);
        if (body.status !== undefined) {
            if (!['active', 'inactive'].includes(body.status)) {
                return res.status(422).json({ message: 'Trạng thái áp dụng không hợp lệ' });
            }
            existing.status = body.status;
        }

        if (body.days !== undefined) {
            const activeDishes = await Dish.find({
                tenantId: null,
                isSystemTemplate: true,
                status: 'active'
            }).lean();
            const dishLookup = new Map();
            for (const d of activeDishes) {
                dishLookup.set(String(d._id), d);
                if (d.code) dishLookup.set(d.code, d);
            }
            const { days, averageNutrition } = hydrateTemplateDaysFromDishes(body.days, dishLookup);
            if (!averageNutrition.calories || averageNutrition.calories <= 0) {
                return res.status(422).json({ message: 'Bộ Thực đơn Tuần Mẫu không được để trống hoàn toàn các món ăn' });
            }
            const compatibilityReport = evaluateWeekMenuCompatibility(days, dishLookup, existing.targetAgeGroup);
            if (!compatibilityReport.valid) {
                const firstBlock = compatibilityReport.hardBlocks[0];
                return res.status(422).json({
                    code: 'FOOD_INCOMPATIBILITY_CONFLICT',
                    message: `${firstBlock.dayLabel}: ${firstBlock.message}`,
                    compatibilityReport
                });
            }
            existing.days = days;
            existing.averageNutrition = averageNutrition;
        }

        await existing.save();

        return res.json({
            success: true,
            message: `Đã cập nhật Bộ Thực đơn Tuần Mẫu "${existing.name}"`,
            data: {
                ...existing.toObject(),
                macroEvaluation: evaluateMacroBalance(existing.averageNutrition, existing.targetAgeGroup, existing.mealScheduleMode)
            }
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ message: 'Mã hoặc tên Bộ Thực đơn Tuần Mẫu bị trùng lặp' });
        }
        return res.status(error.statusCode || 400).json({ message: error.message || 'Không thể cập nhật Bộ Thực đơn Tuần Mẫu' });
    }
};

const togglePlatformMenuTemplateStatusHandler = async (req, res) => {
    try {
        const result = await togglePlatformMenuTemplateStatus({
            templateId: req.params.id,
            nextStatus: req.body?.status,
            req
        });
        return res.status(result.statusCode).json(result.body);
    } catch (error) {
        return res.status(400).json({ message: error.message || 'Không thể cập nhật trạng thái Bộ Thực đơn Tuần Mẫu' });
    }
};

const deletePlatformMenuTemplateHandler = async (req, res) => {
    try {
        const permanent = req.query?.permanent === 'true' || req.body?.permanent === true;
        const result = await removeOrDeactivatePlatformMenuTemplate({
            templateId: req.params.id,
            permanent,
            req
        });
        return res.status(result.statusCode).json(result.body);
    } catch (error) {
        return res.status(400).json({ message: error.message || 'Không thể xử lý Bộ Thực đơn Tuần Mẫu' });
    }
};

/**
 * Tự động xếp Thực đơn Tuần Mẫu thông minh (Smart Random Planner) cho SuperAdmin
 * theo Độ tuổi (`infant | nursery | preschool | all`), Chế độ dinh dưỡng và Mùa.
 */
const autoGeneratePlatformMenuTemplateHandler = async (req, res) => {
    try {
        await ensurePlatformNutritionLibrarySeeded();
        const {
            targetAgeGroup = 'preschool',
            dietaryRegime = 'balanced',
            mealScheduleMode = 'full_boarding_breakfast',
            region = 'all_regions',
            season = 'all_year',
            excludedAllergens = [],
            seed = null
        } = req.body || {};

        if (!VALID_AGE_GROUPS.has(targetAgeGroup)) {
            return res.status(422).json({ message: 'Độ tuổi mục tiêu không hợp lệ' });
        }
        if (!VALID_DIETARY_REGIMES.has(dietaryRegime)) {
            return res.status(422).json({ message: 'Chế độ dinh dưỡng không hợp lệ' });
        }

        const [dishes, ingredients] = await Promise.all([
            Dish.find({ tenantId: null, isSystemTemplate: true, status: 'active' }).lean(),
            IngredientMaster.find({ tenantId: null, isSystemStandard: true, status: 'active' }).lean()
        ]);

        const generated = generateSmartWeeklyMenu({
            dishes,
            inventoryLots: [],
            ingredientsMaster: ingredients,
            targetAgeGroup,
            dietaryRegime,
            mealScheduleMode: VALID_MEAL_SCHEDULE_MODES.has(mealScheduleMode) ? mealScheduleMode : 'full_boarding_breakfast',
            region: VALID_REGIONS.has(region) ? region : 'all_regions',
            season: VALID_SEASONS.has(season) ? season : 'all_year',
            inventoryMode: 'ignore_inventory',
            headcount: 30,
            excludedAllergens: Array.isArray(excludedAllergens) ? excludedAllergens : [],
            seed
        });

        return res.json({
            success: true,
            message: `Đã tự động xếp thực đơn tuần chuẩn cho ${generated.meta.ageLabel} (${generated.meta.dietaryRegimeLabel} · TB ${generated.averageNutrition.calories} Kcal/ngày)`,
            data: generated
        });
    } catch (error) {
        logUnexpectedControllerError('Lỗi autoGeneratePlatformMenuTemplateHandler:', error);
        return res.status(500).json({ message: 'Không thể tự động xếp Bộ Thực đơn Tuần Mẫu' });
    }
};

module.exports = {
    getPlatformNutritionOverviewHandler,
    reseedPlatformNutritionDefaultsHandler,
    listPlatformIngredientsHandler,
    createPlatformIngredientHandler,
    updatePlatformIngredientHandler,
    deletePlatformIngredientHandler,
    listPlatformDishesHandler,
    createPlatformDishHandler,
    updatePlatformDishHandler,
    deletePlatformDishHandler,
    listPlatformMenuTemplatesHandler,
    createPlatformMenuTemplateHandler,
    updatePlatformMenuTemplateHandler,
    togglePlatformMenuTemplateStatusHandler,
    deletePlatformMenuTemplateHandler,
    autoGeneratePlatformMenuTemplateHandler
};
