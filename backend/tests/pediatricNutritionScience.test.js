'use strict';

const {
    DEFAULT_STANDARD_INGREDIENTS,
    DEFAULT_PLATFORM_DISHES,
    computeDishNutritionFromIngredients
} = require('../src/services/platformNutritionLibraryService');
const {
    enrichDishScientificProfile,
    evaluateDayFoodCompatibility,
    generateSmartWeeklyMenu
} = require('../src/services/pediatricNutritionScienceService');

describe('Pediatric Nutrition Science, Food Incompatibility & Dual-Mode Smart Menu Planner', () => {
    let masterIngredients = [];
    let hydratedDishes = [];

    beforeAll(() => {
        masterIngredients = DEFAULT_STANDARD_INGREDIENTS.map((ing, idx) => ({
            ...ing,
            _id: `660000000000000000001${String(idx).padStart(3, '0')}`
        }));
        const ingByCode = new Map(masterIngredients.map((i) => [i.code, i]));
        const masterById = new Map(masterIngredients.map((m) => [String(m._id), m]));

        hydratedDishes = DEFAULT_PLATFORM_DISHES.map((def, idx) => {
            const rawIngs = (def.ingredientRefs || [])
                .map((r) => {
                    const ing = ingByCode.get(r.code);
                    return ing ? { ingredientId: ing._id, quantity: r.quantity, unit: ing.unit } : null;
                })
                .filter(Boolean);
            const computed = computeDishNutritionFromIngredients(rawIngs, masterById);
            return enrichDishScientificProfile({
                _id: `660000000000000000002${String(idx).padStart(3, '0')}`,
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
                servingSizeGram: computed.totals.servingSizeGram,
                grossPurchaseGram: computed.totals.grossPurchaseGram,
                allergens: computed.allergens,
                ingredients: computed.ingredients
            });
        });
    });

    test('Làm giàu đầy đủ quy trình sơ chế, 4 bước nấu, độ thô 3 lứa tuổi, vi chất, tỷ lệ thải bỏ, lưu mẫu 24h và danh sách kỵ món cho 220 món chuẩn', () => {
        expect(masterIngredients.length).toBeGreaterThanOrEqual(155);
        expect(hydratedDishes.length).toBeGreaterThanOrEqual(200);
        for (const dish of hydratedDishes) {
            expect(dish.prepInstructions.length).toBeGreaterThan(15);
            expect(Array.isArray(dish.cookingSteps)).toBe(true);
            expect(dish.cookingSteps.length).toBeGreaterThanOrEqual(3);
            expect(dish.textureByAge.infant).toBeTruthy();
            expect(dish.textureByAge.nursery).toBeTruthy();
            expect(dish.textureByAge.preschool).toBeTruthy();
            expect(dish.sampleRetentionRule).toMatch(/1246\/QĐ-BYT/);
            expect(Array.isArray(dish.incompatibilities)).toBe(true);
            expect(dish.incompatibilities.length).toBeGreaterThanOrEqual(1);
            expect(dish.grossPurchaseGram).toBeGreaterThanOrEqual(dish.servingSizeGram);
        }
    });

    test('D10: Chỉ chặn cứng (hard_block) các nguy cơ lứa tuổi (mật ong <1 tuổi, hóc nghẹn); các cặp tiêu hóa (sữa bò + cam, 2 món giáp xác, tôm + tannin) chuyển sang lưu ý (caution)', () => {
        const byCode = new Map(hydratedDishes.map((d) => [d.code, d]));

        // 1. Sữa bò tươi + Nước cam chua trong cùng bữa -> Chỉ là lưu ý tiêu hóa (caution), KHÔNG chặn cứng
        const milkAndCitrus = evaluateDayFoodCompatibility(
            {
                morningSnack: [byCode.get('HN_PS_01'), byCode.get('HN_PS_03')]
            },
            'preschool'
        );
        expect(milkAndCitrus.hardBlocks.some((b) => b.code === 'COW_MILK_CITRUS_CURDLING')).toBe(false);
        expect(milkAndCitrus.cautions.some((c) => c.code === 'COW_MILK_CITRUS_CURDLING')).toBe(true);

        // 2. Trùng 2 món Tôm trong cùng bữa trưa & Tôm + Quả hồng giòn giàu Tannin -> Chỉ là lưu ý tiêu hóa (caution)
        const persimmonDish = enrichDishScientificProfile({
            _id: '660000000000000000000888',
            name: 'Hồng giòn gọt vỏ',
            category: 'dessert',
            calories: 60
        });
        const doubleShrimpAndTannin = evaluateDayFoodCompatibility(
            {
                mainDishes: [byCode.get('HN_TM_06')], // Cơm tôm sú rim
                soupDishes: [byCode.get('HN_CA_02')], // Canh bí đao tôm sú
                desserts: [persimmonDish, byCode.get('HN_PS_03')]
            },
            'preschool'
        );
        expect(doubleShrimpAndTannin.hardBlocks.some((b) => b.code === 'DOUBLE_CRUSTACEAN_SAME_MEAL')).toBe(false);
        expect(doubleShrimpAndTannin.cautions.some((c) => c.code === 'DOUBLE_CRUSTACEAN_SAME_MEAL')).toBe(true);
        expect(doubleShrimpAndTannin.hardBlocks.some((b) => b.code === 'CRUSTACEAN_TANNIN_CONFLICT')).toBe(false);
        expect(doubleShrimpAndTannin.cautions.some((c) => c.code === 'CRUSTACEAN_TANNIN_CONFLICT')).toBe(true);

        // 3. Món có mật ong (HN_TM_02) dùng cho lớp Mầm cháo < 18 tháng -> Vẫn chặn cứng nguy cơ Botulism nhũ nhi
        const honeyForInfant = evaluateDayFoodCompatibility(
            {
                mainDishes: [byCode.get('HN_TM_02')]
            },
            'infant'
        );
        expect(honeyForInfant.hardBlocks.some((b) => b.code === 'HONEY_INFANT_BOTULISM')).toBe(true);
    });

    test('Chế độ Tối ưu Dinh dưỡng (ignore_inventory) xếp đủ 5 ngày sạch 100% xung đột theo từng Độ tuổi & Chế độ ăn', () => {
        for (const age of ['infant', 'nursery', 'preschool']) {
            for (const regime of ['balanced', 'height_immunity', 'underweight_boost', 'weight_control', 'gentle_digestion']) {
                const res = generateSmartWeeklyMenu({
                    dishes: hydratedDishes,
                    inventoryLots: [],
                    ingredientsMaster: masterIngredients,
                    targetAgeGroup: age,
                    dietaryRegime: regime,
                    inventoryMode: 'ignore_inventory',
                    headcount: 35,
                    seed: 20261204
                });

                expect(res.days).toHaveLength(5);
                expect(res.compatibilityReport.valid).toBe(true);
                expect(res.compatibilityReport.hardBlocks).toHaveLength(0);
                expect(res.averageNutrition.calories).toBeGreaterThan(400);
                expect(res.shoppingShortages.length).toBeGreaterThan(0);
            }
        }
    });

    test('Chế độ Nhìn vào Kho (use_inventory - FEFO) ưu tiên tuyệt đối nguyên liệu sẵn có trong kho và tính chuẩn chênh lệch', () => {
        const futureDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
        // Nạp kho đầy đủ Gạo tẻ, Thịt gà ta, Hạt sen, Bí đỏ, Dầu ô liu, Chuối chín, Sữa tươi cho 30 học sinh
        const stockedCodes = new Set([
            'NL_GAO_TE',
            'NL_THIT_GA_TA',
            'NL_HAT_SEN',
            'NL_BI_DO',
            'NL_DAU_OLIU_TRE_EM',
            'NL_CHUOI_CHIN',
            'NL_SUA_TUOI',
            'NL_BONG_CAI_XANH',
            'NL_CA_ROT'
        ]);
        const inventoryLots = masterIngredients
            .filter((m) => stockedCodes.has(m.code))
            .map((m, i) => ({
                _id: `6600000000000000000009${String(i).padStart(2, '0')}`,
                ingredientId: m._id,
                ingredientName: m.name,
                batchNumber: `LOT-${m.code}`,
                quantity: 50000, // 50kg / 50L dư dả cho cả tuần
                unit: m.unit,
                expiryDate: futureDate,
                status: i % 2 === 0 ? 'near_expiry' : 'available'
            }));

        const strictRes = generateSmartWeeklyMenu({
            dishes: hydratedDishes,
            inventoryLots,
            ingredientsMaster: masterIngredients,
            targetAgeGroup: 'preschool',
            dietaryRegime: 'balanced',
            inventoryMode: 'use_inventory',
            strictStockOnly: true,
            headcount: 30,
            seed: 99
        });

        expect(strictRes.compatibilityReport.valid).toBe(true);
        expect(strictRes.meta.stockCoveragePercent).toBe(100);
        expect(strictRes.shoppingShortages).toHaveLength(0);
    });

    test('Hỗ trợ song song Khung Công lập Bộ GD&ĐT (standard_moet - không ăn sáng) và lọc món theo 3 vùng miền Bắc - Trung - Nam', () => {
        for (const region of ['north', 'central', 'south']) {
            const moetRes = generateSmartWeeklyMenu({
                dishes: hydratedDishes,
                inventoryLots: [],
                ingredientsMaster: masterIngredients,
                targetAgeGroup: 'preschool',
                mealScheduleMode: 'standard_moet',
                region,
                dietaryRegime: 'balanced',
                inventoryMode: 'ignore_inventory',
                headcount: 30,
                seed: 20261205
            });

            expect(moetRes.days).toHaveLength(5);
            expect(moetRes.compatibilityReport.valid).toBe(true);
            expect(moetRes.meta.mealScheduleMode).toBe('standard_moet');
            expect(moetRes.meta.legalBasisCodes).toContain('VBHN_01_2021_BGDDT');
            for (const day of moetRes.days) {
                expect(day.breakfast.items).toHaveLength(0);
                expect(day.morningSnack.items).toHaveLength(0);
                expect(day.lunch.mainDishes.length).toBeGreaterThan(0);
                expect(day.afternoonSnack.items.length).toBeGreaterThan(0);
            }
        }
    });
});
