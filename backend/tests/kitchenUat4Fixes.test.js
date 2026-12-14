'use strict';

/**
 * Hồi quy các lỗi trong "Báo cáo chạy thử lần 4 - Bếp ăn bán trú":
 * #4 chay Rằm/Mùng 1 theo âm lịch, #6 món thay thế theo món gốc & an toàn với trẻ, dị ứng nặng bắt buộc
 * món thay thế cụ thể, #3 2FA Quản trị Tổng, nguyên liệu tự khai báo, thẩm định dinh dưỡng thực đơn,
 * trạng thái lô kho, hồ sơ nhân sự bếp.
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
jest.setTimeout(60000);

const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const Tenant = require('../src/models/zone1_system/Tenant');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const Dish = require('../src/models/zone5_nutrition/Dish');
const { getVietnameseLunarDate, isLunarFastingDay } = require('../src/utils/vietnameseLunarCalendar');
const { checkAllergyAndDiseaseConflicts, evaluateDayStudentMealConflicts } = require('../src/services/nutritionService');
const KitchenDayClosing = require('../src/models/zone5_nutrition/KitchenDayClosing');
const { platformAuthMiddleware } = require('../src/saas/middlewares/platformAuthMiddleware');
const PlatformAdmin = require('../src/models/zone1_system/PlatformAdmin');
const { generatePlatformAdminToken } = require('../src/saas/utils/saasJwt');
const { parseIngredientNutritionInput, suggestAllergensFromName } = require('../src/services/ingredientNutritionInputService');
const { reviewMenuNutrition } = require('../src/services/menuNutritionReviewService');
const { calculateLotStatus } = require('../src/services/inventoryTransactionService');
const { normalizeKitchenStaffCredentials, evaluateKitchenStaffCompliance } = require('../src/services/kitchenStaffComplianceService');
const { disableAdmin2fa } = require('../src/services/superAdmin2faService');

describe('Lịch âm Việt Nam (UTC+7)', () => {
    test.each([
        ['2025-01-29', 1, 1],
        ['2026-02-17', 1, 1],
        ['2025-10-06', 15, 8],
        ['2026-03-03', 15, 1],
        ['2026-12-09', 1, 11],
        ['2026-12-23', 15, 11]
    ])('%s là ngày %i tháng %i âm lịch', (ymd, day, month) => {
        const lunar = getVietnameseLunarDate(`${ymd}T05:00:00+07:00`);
        expect(lunar.day).toBe(day);
        expect(lunar.month).toBe(month);
    });

    test('Tuần 14–18/12/2026 không có ngày chay Rằm / Mùng 1', () => {
        for (let d = 14; d <= 18; d += 1) {
            expect(isLunarFastingDay(`2026-12-${d}T00:00:00+07:00`)).toBe(false);
        }
    });

    test('Mốc 17:00Z hôm trước (= 00:00 giờ VN) được quy đúng ngày Việt Nam', () => {
        // 2026-12-08T17:00Z = 09/12 giờ VN = Mùng 1 tháng 11
        expect(isLunarFastingDay('2026-12-08T17:00:00.000Z')).toBe(true);
    });
});

describe('Đối chiếu dị ứng / chế độ ăn trên dữ liệu thật (MongoDB)', () => {
    let mongoServer;
    let tenant;
    let classroom;
    let fishDish;
    let porkSoup;
    let shrimpSoupReplacement;
    let tofuMain;
    let milkDrink;

    beforeAll(async () => {
        mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
        await mongoose.connect(mongoServer.getUri());
        tenant = await Tenant.create({ code: 'UAT4-FIX', name: 'Trường thử UAT4', status: 'active' });
        classroom = await Classroom.create({
            tenantId: tenant._id, name: 'Lớp Chồi 1', ageGroup: '4-5', schoolYear: '2026-2027', status: 'active'
        });
        [fishDish, porkSoup, shrimpSoupReplacement, tofuMain, milkDrink] = await Dish.create([
            { tenantId: tenant._id, name: 'Cá basa sốt cà', category: 'main_course', calories: 180, allergens: ['fish'] },
            { tenantId: tenant._id, name: 'Canh bí thịt heo', category: 'soup', calories: 80, allergens: [] },
            { tenantId: tenant._id, name: 'Canh tôm rau ngót', category: 'soup', calories: 70, allergens: ['crustacean'] },
            { tenantId: tenant._id, name: 'Đậu phụ sốt cà chua', category: 'main_course', calories: 150, allergens: ['soy'] },
            { tenantId: tenant._id, name: 'Sữa hạt óc chó', category: 'beverage', calories: 90, allergens: ['tree_nut'] }
        ]);
        await Student.create([
            {
                tenantId: tenant._id, studentCode: 'UAT4-01', fullName: 'Bé Chay Rằm', birthDate: new Date('2022-03-01'),
                gender: 'female', classroomId: classroom._id, className: classroom.name, status: 'enrolled',
                dietaryRestrictions: ['vegetarian_lunar']
            },
            {
                tenantId: tenant._id, studentCode: 'UAT4-02', fullName: 'Bé Dị ứng cá nặng', birthDate: new Date('2022-03-01'),
                gender: 'male', classroomId: classroom._id, className: classroom.name, status: 'enrolled',
                allergies: [
                    { allergen: 'fish', severity: 'anaphylaxis' },
                    { allergen: 'crustacean', severity: 'severe' }
                ]
            }
        ]);
    });

    afterAll(async () => {
        await mongoose.disconnect();
        if (mongoServer) await mongoServer.stop();
    });

    const meatDay = (date) => ({
        dayOfWeek: 'monday',
        ...(date ? { date } : {}),
        lunch: { mainDishes: [], soupDishes: [{ dishId: porkSoup._id, dishName: porkSoup.name }] }
    });

    test('H06 Tài khoản bếp không thấy tên bệnh của trẻ, quản lý vẫn thấy', async () => {
        const { getSchoolAllergiesOverviewController, getClassroomDietaryAlerts } = require('../src/controllers/nutritionController');
        const sick = await Student.create({
            tenantId: tenant._id, studentCode: 'UAT4-H06', fullName: 'Bé Có bệnh nền', birthDate: new Date('2022-03-01'),
            gender: 'male', classroomId: classroom._id, className: classroom.name, status: 'enrolled',
            disease: { name: 'Tiểu đường type 1' }
        });
        const call = async (handler, role, params = {}) => {
            let body;
            const res = { status() { return this; }, json(b) { body = b; return this; } };
            await handler({ user: { role, tenantId: tenant._id }, tenantId: tenant._id, params, query: {} }, res);
            return body;
        };
        try {
            const findSick = (list) => (list || []).find((s) => String(s.studentId || s._id) === String(sick._id));
            const chefOverview = await call(getSchoolAllergiesOverviewController, 'chef');
            const chefEntry = findSick(chefOverview.data.students);
            expect(chefEntry.medicalNote).not.toMatch(/Tiểu đường/);
            expect(chefEntry.medicalNoteMasked).toBe(true);
            expect(JSON.stringify(chefOverview)).not.toMatch(/Tiểu đường/);

            const adminOverview = await call(getSchoolAllergiesOverviewController, 'admin');
            expect(findSick(adminOverview.data.students).medicalNote).toBe('Tiểu đường type 1');

            const chefAlerts = await call(getClassroomDietaryAlerts, 'chef', { id: String(classroom._id) });
            expect(JSON.stringify(chefAlerts)).not.toMatch(/Tiểu đường/);
        } finally {
            await Student.deleteOne({ _id: sick._id });
        }
    });

    test('#4 Chay âm lịch: chỉ cảnh báo đúng ngày Rằm / Mùng 1, thiếu ngày thì vẫn cảnh báo', async () => {
        const normal = await checkAllergyAndDiseaseConflicts(classroom._id, [meatDay(new Date('2026-12-14T17:00:00.000Z'))], tenant._id);
        expect(normal.filter((w) => w.allergenCode === 'vegetarian_lunar')).toHaveLength(0);

        const ram = await checkAllergyAndDiseaseConflicts(classroom._id, [meatDay(new Date('2026-12-22T17:00:00.000Z'))], tenant._id);
        const ramWarn = ram.filter((w) => w.allergenCode === 'vegetarian_lunar');
        expect(ramWarn).toHaveLength(1);
        expect(ramWarn[0].allergenMatched).toMatch(/Rằm tháng 11/);

        const undated = await checkAllergyAndDiseaseConflicts(classroom._id, [meatDay(null)], tenant._id);
        expect(undated.filter((w) => w.allergenCode === 'vegetarian_lunar')).toHaveLength(1);
    });

    const fishMainDay = () => ({
        dayOfWeek: 'monday',
        lunch: { mainDishes: [{ dishId: fishDish._id, dishName: fishDish.name }] }
    });

    test('Dị ứng sốc phản vệ: dòng chữ "khay riêng" chung chung KHÔNG được coi là đã xử lý', async () => {
        const days = [fishMainDay()];
        const warnings = await checkAllergyAndDiseaseConflicts(classroom._id, days, tenant._id, [
            { allergen: 'fish', dishId: fishDish._id, replacementDishName: 'Khay ăn riêng không chứa cá' }
        ]);
        const fishWarn = warnings.find((w) => w.allergenCode === 'fish');
        expect(fishWarn.resolved).toBe(false);
    });

    test('#6 Món thay thế cụ thể, cùng nhóm món, an toàn với trẻ -> đã xử lý', async () => {
        const days = [fishMainDay()];
        const warnings = await checkAllergyAndDiseaseConflicts(classroom._id, days, tenant._id, [
            { allergen: 'fish', dishId: fishDish._id, replacementDishId: tofuMain._id }
        ]);
        const fishWarn = warnings.find((w) => w.allergenCode === 'fish');
        expect(fishWarn.resolved).toBe(true);
        expect(fishWarn.replacementDishName).toBe('Đậu phụ sốt cà chua');
    });

    test('#6 Món thay thế theo dị nguyên nhưng KHÁC nhóm món (đồ uống thay món chính) không được áp dụng', async () => {
        const days = [fishMainDay()];
        const warnings = await checkAllergyAndDiseaseConflicts(classroom._id, days, tenant._id, [
            { allergen: 'fish', replacementDishId: milkDrink._id }
        ]);
        expect(warnings.find((w) => w.allergenCode === 'fish').resolved).toBe(false);
    });

    test('#6 Món thay thế chứa dị nguyên KHÁC của chính trẻ (tôm) bị loại và nêu lý do', async () => {
        const fishSoupDay = {
            dayOfWeek: 'monday',
            lunch: { soupDishes: [{ dishId: fishDish._id, dishName: fishDish.name }] }
        };
        const warnings = await checkAllergyAndDiseaseConflicts(classroom._id, [fishSoupDay], tenant._id, [
            { allergen: 'fish', dishId: fishDish._id, replacementDishId: shrimpSoupReplacement._id }
        ]);
        const fishWarn = warnings.find((w) => w.allergenCode === 'fish');
        expect(fishWarn.resolved).toBe(false);
        expect(fishWarn.replacementSafetyIssue).toMatch(/Tôm|giáp xác|crustacean/i);
    });

    test('#6 Gắn theo MÃ MÓN vẫn phải kiểm nhóm món & chế độ ăn: cơm thịt heo không thay sữa cho trẻ kiêng heo', async () => {
        const [porkRice, cowMilk] = await Dish.create([
            { tenantId: tenant._id, name: 'Cơm thịt heo kho', category: 'main_course', calories: 250, allergens: [] },
            { tenantId: tenant._id, name: 'Sữa bò tươi', category: 'beverage', calories: 100, allergens: ['milk'] }
        ]);
        const kid = {
            _id: new mongoose.Types.ObjectId(), fullName: 'Bé kiêng heo dị ứng sữa', classroomId: classroom._id,
            allergies: [{ allergen: 'milk', severity: 'moderate' }], dietaryRestrictions: ['no_pork']
        };
        const day = { dayOfWeek: 'monday', afternoonSnack: { items: [{ dishId: cowMilk._id, dishName: cowMilk.name }] } };
        const subs = [{ allergen: 'milk', dishId: cowMilk._id, replacementDishId: porkRice._id }];
        const lookup = Object.fromEntries((await Dish.find({ _id: { $in: [porkRice._id, cowMilk._id] } }).lean())
            .map((d) => [String(d._id), require('../src/services/pediatricNutritionScienceService').enrichDishScientificProfile(d)]));

        const daily = evaluateDayStudentMealConflicts([kid], day, subs, lookup, '2026-12-14');
        const hit = daily.get(String(kid._id)).find((h) => h.code === 'milk');
        expect(hit.replacementDishId).toBeNull();
        expect(hit.replacementSafetyIssue).toMatch(/khác nhóm món|thịt lợn|heo/i);
    });

    test('#4 Kế hoạch ngày: tách khay chay đúng ngày Rằm, ngày thường thì không', () => {
        const kid = { _id: new mongoose.Types.ObjectId(), fullName: 'Bé chay', classroomId: classroom._id, dietaryRestrictions: ['vegetarian_lunar'] };
        const lookup = { [String(porkSoup._id)]: { ...porkSoup.toObject(), dietaryFlags: ['contains_animal_meat', 'contains_pork'] } };
        const day = { dayOfWeek: 'wednesday', lunch: { soupDishes: [{ dishId: porkSoup._id, dishName: porkSoup.name }] } };
        const onRam = evaluateDayStudentMealConflicts([kid], day, [], lookup, '2026-12-23');
        expect((onRam.get(String(kid._id)) || []).map((h) => h.code)).toContain('vegetarian_lunar');
        const normal = evaluateDayStudentMealConflicts([kid], day, [], lookup, '2026-12-16');
        expect(normal.get(String(kid._id))).toBeUndefined();
    });
});

describe('D11: Cờ chế độ ăn suy ra từ công thức (không dùng cờ cũ đã lưu)', () => {
    const { enrichDishScientificProfile } = require('../src/services/pediatricNutritionScienceService');
    test('Mã cà rốt / cà chua / quả gấc không bị coi là cá / thịt gà; "Hàn Quốc" không phải ốc', () => {
        const flagsOf = (dish) => enrichDishScientificProfile(dish).dietaryFlags;
        expect(flagsOf({
            name: 'Củ quả hấp trộn vừng', dietaryFlags: ['contains_fish', 'contains_animal_meat'],
            ingredients: [{ ingredientCode: 'NL_CA_ROT', ingredientName: 'Cà rốt' }, { ingredientCode: 'NL_CA_CHUA_CHIN', ingredientName: 'Cà chua' }]
        })).toEqual([]);
        expect(flagsOf({ name: 'Xôi gấc', ingredients: [{ ingredientCode: 'NL_THIT_GAC_TUOI', ingredientName: 'Thịt gấc' }] })).not.toContain('contains_poultry');
        expect(flagsOf({ name: 'Lê Hàn Quốc gọt vỏ' })).not.toContain('contains_shellfish');
        expect(flagsOf({ name: 'Cháo cá lóc', ingredients: [{ ingredientCode: 'NL_CA_LOC_DONG', ingredientName: 'Cá quả' }] })).toContain('contains_fish');
        expect(flagsOf({ name: 'Bún ốc' })).toContain('contains_shellfish');
    });
    test('Gợi ý dị nguyên theo tên khớp nguyên từ', () => {
        expect(suggestAllergensFromName('Quốc gia gạo')).toEqual([]);
        expect(suggestAllergensFromName('Ốc bươu')).toEqual(['mollusc']);
        expect(suggestAllergensFromName('Lươn đồng')).toEqual(['fish']);
    });
});

describe('Nguyên liệu trường tự khai báo', () => {
    test('Nhận đủ chỉ số hợp lệ và làm tròn', () => {
        const parsed = parseIngredientNutritionInput({
            caloriesPer100g: '112', proteinPer100g: 18.4, fatPer100g: 4.2, carbsPer100g: 0,
            calciumMgPer100g: 20, sodiumMgPer100g: '60.456'
        });
        expect(parsed).toMatchObject({ caloriesPer100g: 112, proteinPer100g: 18.4, sodiumMgPer100g: 60.46 });
    });

    test('Chặn số âm, vượt trần, tổng đa lượng > 100g và kcal lệch công thức 4-9-4', () => {
        expect(() => parseIngredientNutritionInput({ proteinPer100g: -1 })).toThrow(/không âm/);
        expect(() => parseIngredientNutritionInput({ caloriesPer100g: 1200 })).toThrow(/tối đa/);
        expect(() => parseIngredientNutritionInput({ proteinPer100g: 60, carbsPer100g: 50 })).toThrow(/vượt 100g/);
        expect(() => parseIngredientNutritionInput({ caloriesPer100g: 500, proteinPer100g: 20, fatPer100g: 5, carbsPer100g: 0 }))
            .toThrow(/không khớp/);
    });

    test('Gợi ý dị nguyên theo tên', () => {
        expect(suggestAllergensFromName('Cua đồng xay')).toEqual(['crustacean']);
        expect(suggestAllergensFromName('Lươn đồng làm sạch')).toEqual(['fish']);
        expect(suggestAllergensFromName('Sữa hạt óc chó')).toEqual(['tree_nut']);
        expect(suggestAllergensFromName('Bí đỏ')).toEqual([]);
    });
});

describe('Thẩm định dinh dưỡng thực đơn (một chuẩn pháp lý)', () => {
    const day = (dow, kcal, p, f, c, dishId = 'd1') => ({
        dayOfWeek: dow, totalCalories: kcal, totalProtein: p, totalFat: f, totalCarbs: c,
        lunch: { mainDishes: [{ dishId, dishName: `Món ${dishId}` }] }
    });

    test('Chặn ngày dưới một nửa định mức; lặp món chính > 2 lần/tuần là lưu ý', () => {
        const review = reviewMenuNutrition({
            mealScheduleMode: 'standard_moet',
            days: [
                day('monday', 100, 5, 3, 12),
                day('tuesday', 660, 25, 22, 90),
                day('wednesday', 660, 25, 22, 90),
                day('thursday', 660, 25, 22, 90),
                day('friday', 660, 25, 22, 90, 'd2')
            ]
        }, '4-5');
        expect(review.standard.minCalories).toBe(615);
        expect(review.blockers).toHaveLength(1);
        expect(review.warnings.some((w) => /lặp 4 lần/.test(w))).toBe(true);
    });

    test('D08: thực đơn 488 và 2866 Kcal/ngày (bán trú cả ngày 840–1056) bị chặn cứng', () => {
        const weekOf = (kcal) => ['monday', 'tuesday', 'wednesday', 'thursday', 'friday']
            .map((dow, i) => day(dow, kcal, kcal * 0.15 / 4, kcal * 0.3 / 9, kcal * 0.55 / 4, `m${i}`));
        const low = reviewMenuNutrition({ days: weekOf(488) }, '4-5');
        const high = reviewMenuNutrition({ days: weekOf(2866) }, '4-5');
        const ok = reviewMenuNutrition({ days: weekOf(900) }, '4-5');
        expect(low.standard.minCalories).toBe(840);
        expect(low.blockers).toHaveLength(5);
        expect(high.blockers).toHaveLength(5);
        expect(ok.blockers).toHaveLength(0);
    });
});

describe('Trạng thái lô kho & hồ sơ nhân sự bếp', () => {
    test('Một quy tắc trạng thái lô: hết hạn / sát hạn 3 ngày / còn hạn / đã hết', () => {
        const now = Date.now();
        expect(calculateLotStatus(0, new Date(now + 10 * 86400000))).toBe('depleted');
        expect(calculateLotStatus(5, new Date(now - 3 * 86400000))).toBe('expired');
        expect(calculateLotStatus(5, new Date(now + 2 * 86400000))).toBe('near_expiry');
        expect(calculateLotStatus(5, new Date(now + 10 * 86400000))).toBe('available');
    });

    test('#2 Hồ sơ thiếu ngày hết hạn bị từ chối; hiệu lực do máy chủ tính, không tin client', () => {
        expect(() => normalizeKitchenStaffCredentials({ foodSafetyCert: { certNumber: 'X', isValid: true } })).toThrow();
        const compliance = evaluateKitchenStaffCompliance({});
        expect(compliance.isEligibleForDirectFoodHandling).toBe(false);
    });
});

describe('#3 2FA Quản trị Tổng', () => {
    let mongoServer;
    beforeAll(async () => {
        if (mongoose.connection.readyState === 0) {
            mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
            await mongoose.connect(mongoServer.getUri());
        }
    });
    afterAll(async () => {
        if (mongoServer) {
            await mongoose.disconnect();
            await mongoServer.stop();
        }
    });

    test('Không được tắt 2FA khi hệ thống đã có trường hoạt động (gói trả phí)', async () => {
        await Tenant.create({ code: 'LIVE-01', name: 'Trường đang chạy', status: 'active', subscriptionPlan: 'standard' });
        await expect(disableAdmin2fa({ twoFactorEnabled: true }, '123456')).rejects.toMatchObject({
            statusCode: 409,
            code: 'SUPERADMIN_2FA_REQUIRED'
        });
    });

    test('P03: chưa bật 2FA khi đã có trường thật -> chỉ vào được API thiết lập bảo mật', async () => {
        const prev = process.env.SUPERADMIN_ENFORCE_2FA;
        process.env.SUPERADMIN_ENFORCE_2FA = 'true';
        try {
            const admin = await PlatformAdmin.create({
                username: 'p03-admin', passwordHash: 'x'.repeat(60), totpSecret: 'unused', role: 'platform_lead', status: 'active'
            });
            const token = generatePlatformAdminToken(admin);
            const run = (url) => new Promise((resolve) => {
                const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; resolve(this); return this; } };
                platformAuthMiddleware({ header: () => `Bearer ${token}`, originalUrl: url }, res, () => resolve(res));
            });
            const blocked = await run('/api/multi-school/schools');
            expect(blocked.statusCode).toBe(403);
            expect(blocked.body.code).toBe('SUPERADMIN_2FA_SETUP_REQUIRED');
            expect((await run('/api/multi-school/me')).statusCode).toBe(200);
            expect((await run('/api/multi-school/me/2fa/setup')).statusCode).toBe(200);
        } finally {
            if (prev === undefined) delete process.env.SUPERADMIN_ENFORCE_2FA; else process.env.SUPERADMIN_ENFORCE_2FA = prev;
        }
    });

    test('K06: chốt ngày lưu được giao dịch kho (trường "type" không làm hỏng schema)', async () => {
        const doc = new KitchenDayClosing({
            dateKey: '2026-12-14', closedBy: new mongoose.Types.ObjectId(),
            stockTransactions: [{ type: 'export', ingredientName: 'Gạo tẻ', quantity: 2, unit: 'kg' }]
        });
        await expect(doc.validate()).resolves.toBeUndefined();
        expect(doc.stockTransactions[0].type).toBe('export');
    });
});
