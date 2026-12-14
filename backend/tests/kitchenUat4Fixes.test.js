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

    test('Chế độ mặc định: chỉ cảnh báo khuyến nghị 2FA (không chặn cứng API quản trị); khi bật SUPERADMIN_ENFORCE_2FA=true thì chặn cứng', async () => {
        await Tenant.create({ code: 'LIVE-01', name: 'Trường đang chạy', status: 'active', subscriptionPlan: 'standard' });
        const admin = await PlatformAdmin.create({
            username: 'p03-default-admin', passwordHash: 'x'.repeat(60), totpSecret: 'unused', role: 'platform_lead', status: 'active'
        });
        const token = generatePlatformAdminToken(admin);
        const run = (url) => new Promise((resolve) => {
            const headers = {};
            const res = {
                statusCode: 200,
                body: null,
                setHeader(k, v) { headers[k] = v; },
                status(c) { this.statusCode = c; return this; },
                json(b) { this.body = b; resolve(this); return this; },
                headers
            };
            const req = { header: () => `Bearer ${token}`, originalUrl: url };
            platformAuthMiddleware(req, res, () => resolve({ ...res, req }));
        });

        const prev = process.env.SUPERADMIN_ENFORCE_2FA;
        delete process.env.SUPERADMIN_ENFORCE_2FA;
        try {
            // Mặc định không chặn cứng API quản trị, chỉ gắn cờ cảnh báo khuyến nghị 2FA
            const allowedDefault = await run('/api/multi-school/schools');
            expect(allowedDefault.statusCode).toBe(200);
            expect(allowedDefault.req.superAdmin2faRecommended).toBe(true);
            expect(allowedDefault.headers['X-SuperAdmin-2FA-Recommended']).toBe('true');

            // Khi bật chính sách cưỡng bức tùy chọn SUPERADMIN_ENFORCE_2FA=true -> chặn tắt 2FA & chặn API ngoài /me
            process.env.SUPERADMIN_ENFORCE_2FA = 'true';
            await expect(disableAdmin2fa({ twoFactorEnabled: true }, '123456')).rejects.toMatchObject({
                statusCode: 409,
                code: 'SUPERADMIN_2FA_REQUIRED'
            });
            const blocked = await run('/api/multi-school/schools');
            expect(blocked.statusCode).toBe(403);
            expect(blocked.body.code).toBe('SUPERADMIN_2FA_SETUP_REQUIRED');
            expect((await run('/api/multi-school/me')).statusCode).toBe(200);
            expect((await run('/api/multi-school/me/2fa/setup')).statusCode).toBe(200);
        } finally {
            await PlatformAdmin.deleteOne({ _id: admin._id });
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

describe('P06 + D10 + D11 + D14: Nhóm món thay thế, độ mềm, rong biển & văn bản pháp lý', () => {
    let mongoServer;
    let tenant;
    let classroom;
    let walnutMilk;
    let eggFlanDessert;
    let soyMilkBeverage;
    let stirFryDish;
    let hardChickenMain;
    let softPorridgeMain;
    let seaweedSoup;
    let walnutIng;
    let eggIng;

    beforeAll(async () => {
        mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
        await mongoose.connect(mongoServer.getUri());
        const IngredientMaster = require('../src/models/zone5_nutrition/IngredientMaster');
        tenant = await Tenant.create({ code: 'P06-VERIFY', name: 'Trường kiểm thử P06', status: 'active' });
        classroom = await Classroom.create({
            tenantId: tenant._id, name: 'Lớp Lá P06', ageGroup: '4-5', schoolYear: '2026-2027', status: 'active'
        });
        [walnutIng, eggIng] = await IngredientMaster.create([
            { tenantId: tenant._id, code: 'NL-P06-OCCHO', name: 'Hạt óc chó bóc vỏ', category: 'dry_grain', unit: 'kg', status: 'active', allergens: ['tree_nut'] },
            { tenantId: tenant._id, code: 'NL-P06-TRUNG', name: 'Trứng gà làm bánh flan', category: 'dairy', unit: 'kg', status: 'active', allergens: ['egg'] }
        ]);
        [walnutMilk, eggFlanDessert, soyMilkBeverage, stirFryDish, hardChickenMain, softPorridgeMain, seaweedSoup] = await Dish.create([
            {
                tenantId: tenant._id, name: 'Sữa hạt óc chó', category: 'beverage', calories: 95, allergens: ['tree_nut'],
                ingredients: [{ ingredientId: walnutIng._id, ingredientName: walnutIng.name, quantity: 30, unit: 'g' }]
            },
            {
                tenantId: tenant._id, name: 'Bánh flan trứng sữa', category: 'dessert', calories: 110, allergens: ['egg', 'milk'],
                ingredients: [{ ingredientId: eggIng._id, ingredientName: eggIng.name, quantity: 50, unit: 'g' }]
            },
            { tenantId: tenant._id, name: 'Sữa đậu nành ấm', category: 'beverage', calories: 85, allergens: ['soy'] },
            { tenantId: tenant._id, name: 'Bí đỏ xào tỏi', category: 'stir_fry', calories: 70, allergens: [] },
            { tenantId: tenant._id, name: 'Cơm thịt gà chiên giòn', category: 'main_course', calories: 220, allergens: [], servingTextureLevel: 'regular' },
            { tenantId: tenant._id, name: 'Cháo thịt gà bí đỏ xay nhuyễn', category: 'main_course', calories: 190, allergens: [], servingTextureLevel: 'porridge_pureed' },
            { tenantId: tenant._id, name: 'Canh đậu phụ non rong biển', category: 'soup', calories: 65, allergens: ['soy'] }
        ]);
    });

    afterAll(async () => {
        await mongoose.disconnect();
        if (mongoServer) await mongoServer.stop();
    });

    test('P06 (a, b, c, e): Sữa hạt óc chó -> bánh flan bị loại ở tuần/ngày/đi chợ; thay bằng sữa đậu nành hợp lệ; trẻ dị ứng cả đậu nành thì bị loại', async () => {
        const Menu = require('../src/models/zone5_nutrition/Menu');
        const { calculateDailyServingPlan } = require('../src/services/nutritionService');
        const { calculateDailyProcurementPlan } = require('../src/services/kitchenSupplyChainService');
        const { startOfWorkDate } = require('../src/utils/dateHelpers');

        const normalStudent = await Student.create({
            tenantId: tenant._id, studentCode: 'P06-NORM', fullName: 'Bé Ăn thường', birthDate: new Date('2022-04-01'),
            gender: 'male', classroomId: classroom._id, className: classroom.name, status: 'enrolled'
        });
        const nutAllergicStudent = await Student.create({
            tenantId: tenant._id, studentCode: 'P06-01', fullName: 'Bé Dị ứng hạt cây', birthDate: new Date('2022-04-01'),
            gender: 'female', classroomId: classroom._id, className: classroom.name, status: 'enrolled',
            allergies: [{ allergen: 'tree_nut', severity: 'severe' }]
        });
        const nutAndSoyStudent = await Student.create({
            tenantId: tenant._id, studentCode: 'P06-01B', fullName: 'Bé Dị ứng hạt cây & đậu nành', birthDate: new Date('2022-04-01'),
            gender: 'male', classroomId: classroom._id, className: classroom.name, status: 'enrolled',
            allergies: [
                { allergen: 'tree_nut', severity: 'severe' },
                { allergen: 'soy', severity: 'moderate' }
            ]
        });

        try {
            const snackDay = [{
                dayOfWeek: 'monday',
                date: new Date('2026-12-14T17:00:00.000Z'),
                afternoonSnack: { items: [{ dishId: walnutMilk._id, dishName: walnutMilk.name }] }
            }];

            // (a) Thực đơn tuần: Sữa hạt óc chó (beverage) -> Bánh flan trứng sữa (dessert): BỊ TỪ CHỐI, resolved = false
            const badWarnings = await checkAllergyAndDiseaseConflicts(classroom._id, snackDay, tenant._id, [
                { allergen: 'tree_nut', dishId: walnutMilk._id, replacementDishId: eggFlanDessert._id, replacementDishName: eggFlanDessert.name }
            ]);
            const badWarn = badWarnings.find((w) => String(w.studentId) === String(nutAllergicStudent._id));
            expect(badWarn).toBeTruthy();
            expect(badWarn.resolved).toBe(false);
            expect(badWarn.replacementDishId).toBeNull();
            expect(badWarn.replacementDishName).toBe('');
            expect(badWarn.replacementSafetyIssue).toMatch(/khác nhóm thực phẩm/i);

            // (b) Sữa hạt óc chó -> Sữa đậu nành ấm: trẻ KHÔNG dị ứng đậu nành ĐƯỢC CHẤP NHẬN
            // (c) Cùng phương án Sữa đậu nành nhưng trẻ dị ứng CẢ đậu nành -> BỊ TỪ CHỐI (đúng nhóm nhưng trúng dị nguyên khác)
            const soyWarnings = await checkAllergyAndDiseaseConflicts(classroom._id, snackDay, tenant._id, [
                { allergen: 'tree_nut', dishId: walnutMilk._id, replacementDishId: soyMilkBeverage._id, replacementDishName: soyMilkBeverage.name }
            ]);
            const okNutOnly = soyWarnings.find((w) => String(w.studentId) === String(nutAllergicStudent._id));
            expect(okNutOnly.resolved).toBe(true);
            expect(String(okNutOnly.replacementDishId)).toBe(String(soyMilkBeverage._id));
            expect(okNutOnly.replacementSafetyIssue).toBe('');

            const rejectedSoyAlso = soyWarnings.find((w) => String(w.studentId) === String(nutAndSoyStudent._id));
            expect(rejectedSoyAlso.resolved).toBe(false);
            expect(rejectedSoyAlso.replacementDishId).toBeNull();
            expect(rejectedSoyAlso.replacementSafetyIssue).toMatch(/đậu nành/i);

            // (a) Khay ngày & (e) Kế hoạch đi chợ: Bánh flan bị loại -> không xuất hiện ở khay ngày và KHÔNG cộng nguyên liệu bánh flan khi đi chợ
            const badMenu = await Menu.create({
                tenantId: tenant._id, classroomId: classroom._id, className: classroom.name,
                schoolYear: '2026-2027', weekNumber: 51,
                startDate: startOfWorkDate('2026-12-14'), endDate: startOfWorkDate('2026-12-18'),
                status: 'published',
                days: snackDay,
                allergySubstitutions: [
                    { allergen: 'tree_nut', dishId: walnutMilk._id, replacementDishId: eggFlanDessert._id, replacementDishName: eggFlanDessert.name }
                ]
            });
            try {
                const servingPlan = await calculateDailyServingPlan('2026-12-14', null, tenant._id);
                const clsPlan = (servingPlan.classBreakdown || []).find((c) => String(c.classroomId) === String(classroom._id));
                const tray = (clsPlan?.mealBreakdown?.afternoonSnack?.projectedAllergyTrays || [])
                    .find((t) => String(t.studentId) === String(nutAllergicStudent._id));
                expect(tray).toBeTruthy();
                expect(tray.conflicts[0].resolved).toBe(false);
                expect(tray.conflicts[0].replacementSelectionState).toBe('rejected');
                expect(tray.conflicts[0].replacementDishId).toBeNull();
                expect(tray.conflicts[0].replacementDishName).toBe('');
                expect(tray.conflicts[0].replacementSafetyIssue).toMatch(/khác nhóm thực phẩm/i);

                const procurement = await calculateDailyProcurementPlan({
                    dateKey: '2026-12-14',
                    tenantId: tenant._id,
                    nowDate: new Date('2026-12-13T03:00:00.000Z'),
                    skipStockReservation: true
                });
                const allPlanItems = [
                    ...(procurement.freshDailyItems || []),
                    ...(procurement.coldAndDryStorageItems || [])
                ];
                // Tuyệt đối không cộng nguyên liệu trứng của Bánh flan (phương án bị loại)
                const flanEggRow = allPlanItems.find((i) => String(i.ingredientId) === String(eggIng._id));
                expect(flanEggRow).toBeUndefined();
                // Và không dùng phương án bị loại để trừ nguyên liệu món gốc (3 trẻ * 30g = 0.09 kg hạt óc chó, kèm cờ unlinkedReplacementTrays)
                const walnutRow = allPlanItems.find((i) => String(i.ingredientId) === String(walnutIng._id));
                expect(walnutRow).toBeTruthy();
                expect(walnutRow.requiredQuantity).toBeCloseTo(0.09, 3);
                expect((procurement.unlinkedReplacementTrays || []).length).toBeGreaterThan(0);
            } finally {
                await Menu.deleteOne({ _id: badMenu._id });
            }

            // (f) Phương án thay thế HỢP LỆ trên khay ngày + phương án cũ chỉ gắn theo dị nguyên (sai nhóm / ID không tồn tại / chưa chọn)
            const soyIng = await require('../src/models/zone5_nutrition/IngredientMaster').create({
                tenantId: tenant._id, code: 'NL-P06-DAUNANH', name: 'Hạt đậu nành hữu cơ', category: 'dry_grain', unit: 'kg', status: 'active', allergens: ['soy']
            });
            await Dish.updateOne(
                { _id: soyMilkBeverage._id },
                { $set: { ingredients: [{ ingredientId: soyIng._id, ingredientName: soyIng.name, quantity: 25, unit: 'g' }] } }
            );

            // 1) Chưa chọn phương án thay thế -> replacementSelectionState = 'unselected', resolved = false
            const unselectedWarns = await checkAllergyAndDiseaseConflicts(classroom._id, snackDay, tenant._id, []);
            const unselectedNut = unselectedWarns.find((w) => String(w.studentId) === String(nutAllergicStudent._id));
            expect(unselectedNut.resolved).toBe(false);
            expect(unselectedNut.replacementSelectionState).toBe('unselected');
            expect(unselectedNut.replacementSafetyIssue).toBe('');

            // 2) Bản ghi cũ thiếu dishId (chỉ gắn theo allergen) nhưng sai nhóm thực phẩm -> rejected + có lý do ở cả tuần & ngày
            const legacyWrongGroupWarns = await checkAllergyAndDiseaseConflicts(classroom._id, snackDay, tenant._id, [
                { allergen: 'tree_nut', replacementDishId: eggFlanDessert._id, replacementDishName: eggFlanDessert.name }
            ]);
            const legacyWrongNut = legacyWrongGroupWarns.find((w) => String(w.studentId) === String(nutAllergicStudent._id));
            expect(legacyWrongNut.resolved).toBe(false);
            expect(legacyWrongNut.replacementSelectionState).toBe('rejected');
            expect(legacyWrongNut.replacementDishId).toBeNull();
            expect(legacyWrongNut.replacementDishName).toBe('');
            expect(legacyWrongNut.replacementSafetyIssue).toMatch(/khác nhóm thực phẩm/i);

            // 3) Bản ghi cũ thiếu dishId và trỏ tới ID món không tồn tại trong danh mục -> rejected + báo rõ không tồn tại
            const ghostDishId = new mongoose.Types.ObjectId();
            const legacyGhostMenu = await Menu.create({
                tenantId: tenant._id, classroomId: classroom._id, className: classroom.name,
                schoolYear: '2026-2027', weekNumber: 51,
                startDate: startOfWorkDate('2026-12-14'), endDate: startOfWorkDate('2026-12-18'),
                status: 'published',
                days: snackDay,
                allergySubstitutions: [
                    { allergen: 'tree_nut', replacementDishId: ghostDishId, replacementDishName: 'Món đã xóa' }
                ]
            });
            try {
                const ghostServing = await calculateDailyServingPlan('2026-12-14', null, tenant._id);
                const ghostCls = (ghostServing.classBreakdown || []).find((c) => String(c.classroomId) === String(classroom._id));
                const ghostTray = (ghostCls?.mealBreakdown?.afternoonSnack?.projectedAllergyTrays || [])
                    .find((t) => String(t.studentId) === String(nutAllergicStudent._id));
                expect(ghostTray.conflicts[0].resolved).toBe(false);
                expect(ghostTray.conflicts[0].replacementSelectionState).toBe('rejected');
                expect(ghostTray.conflicts[0].replacementDishId).toBeNull();
                expect(ghostTray.conflicts[0].replacementDishName).toBe('');
                expect(ghostTray.conflicts[0].replacementSafetyIssue).toMatch(/không tồn tại trong danh mục/i);
            } finally {
                await Menu.deleteOne({ _id: legacyGhostMenu._id });
            }

            // 4) Bản ghi thay thế hợp lệ trên khay ngày (Sữa đậu nành ấm): Bé chỉ dị ứng hạt cây -> resolved = true; Bé dị ứng cả đậu nành -> resolved = false
            const validMenu = await Menu.create({
                tenantId: tenant._id, classroomId: classroom._id, className: classroom.name,
                schoolYear: '2026-2027', weekNumber: 51,
                startDate: startOfWorkDate('2026-12-14'), endDate: startOfWorkDate('2026-12-18'),
                status: 'published',
                days: snackDay,
                allergySubstitutions: [
                    { allergen: 'tree_nut', replacementDishId: soyMilkBeverage._id, replacementDishName: soyMilkBeverage.name }
                ]
            });
            try {
                const validServing = await calculateDailyServingPlan('2026-12-14', null, tenant._id);
                const validCls = (validServing.classBreakdown || []).find((c) => String(c.classroomId) === String(classroom._id));
                const okTray = (validCls?.mealBreakdown?.afternoonSnack?.projectedAllergyTrays || [])
                    .find((t) => String(t.studentId) === String(nutAllergicStudent._id));
                const rejTray = (validCls?.mealBreakdown?.afternoonSnack?.projectedAllergyTrays || [])
                    .find((t) => String(t.studentId) === String(nutAndSoyStudent._id));
                expect(okTray.conflicts[0].resolved).toBe(true);
                expect(okTray.conflicts[0].replacementSelectionState).toBe('accepted');
                expect(String(okTray.conflicts[0].replacementDishId)).toBe(String(soyMilkBeverage._id));
                expect(okTray.conflicts[0].replacementDishName).toBe(soyMilkBeverage.name);
                expect(okTray.conflicts[0].replacementSafetyIssue).toBe('');

                expect(rejTray.conflicts[0].resolved).toBe(false);
                expect(rejTray.conflicts[0].replacementSelectionState).toBe('rejected');
                expect(rejTray.conflicts[0].replacementDishId).toBeNull();
                expect(rejTray.conflicts[0].replacementDishName).toBe('');
                expect(rejTray.conflicts[0].replacementSafetyIssue).toMatch(/đậu nành/i);

                // Kiểm tra định lượng nguyên liệu đi chợ: 1 bé được đổi hợp lệ sang sữa đậu nành (0.025 kg đậu nành), còn 2 suất sữa óc chó (0.06 kg)
                const validProcurement = await calculateDailyProcurementPlan({
                    dateKey: '2026-12-14',
                    tenantId: tenant._id,
                    nowDate: new Date('2026-12-13T03:00:00.000Z'),
                    skipStockReservation: true
                });
                const validItems = [
                    ...(validProcurement.freshDailyItems || []),
                    ...(validProcurement.coldAndDryStorageItems || [])
                ];
                const walnutAfterSub = validItems.find((i) => String(i.ingredientId) === String(walnutIng._id));
                const soyAfterSub = validItems.find((i) => String(i.ingredientId) === String(soyIng._id));
                expect(walnutAfterSub.requiredQuantity).toBeCloseTo(0.06, 3);
                expect(soyAfterSub).toBeTruthy();
                expect(soyAfterSub.requiredQuantity).toBeCloseTo(0.025, 3);
            } finally {
                await Menu.deleteOne({ _id: validMenu._id });
                await Dish.updateOne({ _id: soyMilkBeverage._id }, { $set: { ingredients: [] } });
                await require('../src/models/zone5_nutrition/IngredientMaster').deleteOne({ _id: soyIng._id });
            }
        } finally {
            await Student.deleteMany({ _id: { $in: [normalStudent._id, nutAllergicStudent._id, nutAndSoyStudent._id] } });
        }
    });

    test('P06 (d): Trẻ ăn cháo/xay nhuyễn (foodTexture) -> món thay thế dạng cơm thường bị từ chối; món chính không thay bằng món xào', async () => {
        const fishDish = await Dish.create({
            tenantId: tenant._id, name: 'Cơm cá hồi áp chảo', category: 'main_course', calories: 210, allergens: ['fish']
        });
        const pureedStudent = await Student.create({
            tenantId: tenant._id, studentCode: 'P06-02', fullName: 'Bé Ăn cháo dị ứng cá', birthDate: new Date('2024-06-01'),
            gender: 'male', classroomId: classroom._id, className: classroom.name, status: 'enrolled',
            allergies: [{ allergen: 'fish', severity: 'severe' }],
            foodTexture: 'porridge_pureed'
        });
        try {
            const lunchDay = [{
                dayOfWeek: 'monday',
                date: new Date('2026-12-14T17:00:00.000Z'),
                lunch: { mainDishes: [{ dishId: fishDish._id, dishName: fishDish.name }] }
            }];

            // 1. Món xào (stir_fry) không được thay cho món chính (main_course)
            const wrongGroup = await checkAllergyAndDiseaseConflicts(classroom._id, lunchDay, tenant._id, [
                { allergen: 'fish', dishId: fishDish._id, replacementDishId: stirFryDish._id, replacementDishName: stirFryDish.name }
            ]);
            const wgWarn = wrongGroup.find((w) => String(w.studentId) === String(pureedStudent._id) && w.allergenCode === 'fish');
            expect(wgWarn.resolved).toBe(false);
            expect(wgWarn.replacementSafetyIssue).toMatch(/khác nhóm thực phẩm/i);

            // 2. Món chính dạng cơm thường (regular) bị từ chối với trẻ ăn cháo/xay nhuyễn (resolved = false ở cả allergy lẫn texture)
            const wrongTexture = await checkAllergyAndDiseaseConflicts(classroom._id, lunchDay, tenant._id, [
                { allergen: 'fish', dishId: fishDish._id, replacementDishId: hardChickenMain._id, replacementDishName: hardChickenMain.name }
            ]);
            const wtWarn = wrongTexture.find((w) => String(w.studentId) === String(pureedStudent._id) && w.allergenCode === 'fish');
            expect(wtWarn.resolved).toBe(false);
            expect(wtWarn.replacementSafetyIssue).toMatch(/độ mềm/i);

            // 3. Cháo thịt gà bí đỏ xay nhuyễn (main_course + porridge_pureed + không cá) -> ĐẠT
            const okTexture = await checkAllergyAndDiseaseConflicts(classroom._id, lunchDay, tenant._id, [
                { allergen: 'fish', dishId: fishDish._id, replacementDishId: softPorridgeMain._id, replacementDishName: softPorridgeMain.name }
            ]);
            const okWarn = okTexture.find((w) => String(w.studentId) === String(pureedStudent._id) && w.allergenCode === 'fish');
            expect(okWarn.resolved).toBe(true);
            expect(String(okWarn.replacementDishId)).toBe(String(softPorridgeMain._id));
        } finally {
            await Student.deleteOne({ _id: pureedStudent._id });
            await Dish.deleteOne({ _id: fishDish._id });
        }
    });

    test('D10: Thực đơn có 2 món giáp xác cùng bữa hoặc sữa bò + nước cam vẫn lưu và gửi duyệt được, chỉ kèm cảnh báo caution', async () => {
        const User = require('../src/models/zone1_system/User');
        const Menu = require('../src/models/zone5_nutrition/Menu');
        const { createMenu, submitMenuForApproval } = require('../src/controllers/nutritionController');
        const { evaluateDayFoodCompatibility } = require('../src/services/pediatricNutritionScienceService');

        const chefUser = await User.create({
            tenantId: tenant._id,
            username: 'chef-d10',
            email: 'chef-d10@test.local',
            passwordHash: 'x'.repeat(60),
            role: 'chef',
            status: 'active',
            profile: { fullName: 'Bếp trưởng D10' }
        });
        const [shrimpMain, crabSoup, cowMilk, orangeJuice, bfPorridge] = await Dish.create([
            { tenantId: tenant._id, name: 'Cơm tôm sú rim thịt', category: 'main_course', calories: 380, protein: 18, fat: 12, carbs: 50, allergens: ['crustacean'] },
            { tenantId: tenant._id, name: 'Canh cua đồng mồng tơi', category: 'soup', calories: 140, protein: 9, fat: 4, carbs: 17, allergens: ['crustacean'] },
            { tenantId: tenant._id, name: 'Sữa tươi tiệt trùng', category: 'beverage', calories: 130, protein: 6, fat: 6, carbs: 13, allergens: ['milk'] },
            { tenantId: tenant._id, name: 'Nước cam sành tươi', category: 'beverage', calories: 70, protein: 1, fat: 0.2, carbs: 16, allergens: [] },
            { tenantId: tenant._id, name: 'Cháo gà hạt sen buổi sáng', category: 'main_course', calories: 220, protein: 10, fat: 7, carbs: 29, allergens: [] }
        ]);

        try {
            // Kiểm tra trực tiếp engine: 0 hard_block, có đủ 2 caution DOUBLE_CRUSTACEAN_SAME_MEAL & COW_MILK_CITRUS_CURDLING
            const dayCompat = evaluateDayFoodCompatibility({
                breakfast: [bfPorridge],
                morningSnack: [cowMilk, orangeJuice],
                mainDishes: [shrimpMain],
                soupDishes: [crabSoup]
            }, 'preschool');
            expect(dayCompat.hardBlocks).toHaveLength(0);
            expect(dayCompat.cautions.map((c) => c.code)).toEqual(
                expect.arrayContaining(['DOUBLE_CRUSTACEAN_SAME_MEAL', 'COW_MILK_CITRUS_CURDLING'])
            );

            // Tạo thực đơn 5 ngày (940 kcal/ngày chuẩn bán trú) và gửi duyệt qua controller thật -> HTTP 201 & 200
            const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map((dayOfWeek) => ({
                dayOfWeek,
                breakfast: { items: [{ dishId: bfPorridge._id }] },
                morningSnack: { items: [{ dishId: cowMilk._id }, { dishId: orangeJuice._id }] },
                lunch: {
                    mainDishes: [{ dishId: shrimpMain._id }],
                    soupDishes: [{ dishId: crabSoup._id }]
                },
                afternoonSnack: { items: [{ dishId: soyMilkBeverage._id }] }
            }));

            const invoke = async (handler, reqOverrides) => {
                const res = {
                    statusCode: 200,
                    body: null,
                    status(c) { this.statusCode = c; return this; },
                    json(b) { this.body = b; return this; }
                };
                await handler({
                    user: chefUser,
                    tenantId: tenant._id,
                    params: {},
                    query: {},
                    body: {},
                    ...reqOverrides
                }, res);
                return res;
            };

            const createRes = await invoke(createMenu, {
                body: {
                    classroomId: String(classroom._id),
                    startDate: '2026-12-21',
                    mealScheduleMode: 'full_boarding_breakfast',
                    days
                }
            });
            expect(createRes.statusCode).toBe(201);
            expect(Array.isArray(createRes.body.compatibilityWarnings)).toBe(true);
            expect(createRes.body.compatibilityWarnings.length).toBeGreaterThan(0);

            const createdMenuId = String(createRes.body.data._id);
            const submitRes = await invoke(submitMenuForApproval, {
                params: { id: createdMenuId },
                body: { nutritionReviewJustification: 'Thực đơn thử nghiệm đã cân đối giãn cách giờ uống sữa và nước cam.' }
            });
            expect(submitRes.statusCode).toBe(200);
            expect(submitRes.body.data.status).toBe('pending_approval');

            await Menu.deleteOne({ _id: createdMenuId });
        } finally {
            await User.deleteOne({ _id: chefUser._id });
            await Dish.deleteMany({ _id: { $in: [shrimpMain._id, crabSoup._id, cowMilk._id, orangeJuice._id, bfPorridge._id] } });
        }
    });

    test('D11 & D14: Rong biển theo cấu hình trường (false mặc định / true cảnh báo) & văn bản pháp lý QĐ 3958, QĐ 4280 trung thực nguồn gốc', async () => {
        const { enrichDishScientificProfile } = require('../src/services/pediatricNutritionScienceService');
        const { NUTRITION_LEGAL_DOCUMENTS, NUTRITION_DATASET_METADATA } = require('../src/constants/nutritionLegalStandards');

        // D11: Kiểm tra cả hai giá trị treatSeaweedAsSeafood = false (mặc định DB) và true (bật trên Tenant.settings)
        const enrichedSeaweed = enrichDishScientificProfile(seaweedSoup.toObject(), { recomputeDerived: true });
        expect(enrichedSeaweed.dietaryFlags).toContain('contains_seaweed');
        const noSeafoodStudent = await Student.create({
            tenantId: tenant._id, studentCode: 'D11-01', fullName: 'Bé Kiêng hải sản', birthDate: new Date('2022-05-01'),
            gender: 'female', classroomId: classroom._id, className: classroom.name, status: 'enrolled',
            dietaryRestrictions: ['no_seafood']
        });
        try {
            const soupDay = [{ dayOfWeek: 'monday', lunch: { soupDishes: [{ dishId: seaweedSoup._id, dishName: seaweedSoup.name }] } }];
            // 1) Mặc định trên Tenant (chưa bật) -> false -> không cảnh báo
            const defaultWarnings = await checkAllergyAndDiseaseConflicts(classroom._id, soupDay, tenant._id);
            expect(defaultWarnings.filter((w) => w.allergenCode === 'no_seafood')).toHaveLength(0);

            // 2) Bật config.treatSeaweedAsSeafood = true trên Tenant -> cảnh báo no_seafood
            await Tenant.updateOne({ _id: tenant._id }, { $set: { 'config.treatSeaweedAsSeafood': true } });
            const enabledWarnings = await checkAllergyAndDiseaseConflicts(classroom._id, soupDay, tenant._id);
            expect(enabledWarnings.filter((w) => w.allergenCode === 'no_seafood')).toHaveLength(1);

            // Khôi phục mặc định false
            await Tenant.updateOne({ _id: tenant._id }, { $set: { 'config.treatSeaweedAsSeafood': false } });
        } finally {
            await Student.deleteOne({ _id: noSeafoodStudent._id });
        }

        // D14: QĐ 3958/QĐ-BYT và QĐ 4280/QĐ-BGDĐT chỉ giữ thông tin kiểm chứng kèm URL, chưa đối chiếu bản gốc, không tự bịa keyProvisions
        const qd3958 = NUTRITION_LEGAL_DOCUMENTS.find((d) => d.code === 'QD_3958_2025_BYT');
        const qd4280 = NUTRITION_LEGAL_DOCUMENTS.find((d) => d.code === 'QD_4280_2022_BGDDT');
        expect(qd3958).toMatchObject({
            documentNumber: '3958/QĐ-BYT',
            issuingAuthority: 'Bộ Y tế',
            issuedDate: '2025-12-25',
            effectiveStatus: 'Chưa đối chiếu văn bản gốc',
            keyProvisions: []
        });
        expect(qd3958.sourceUrl).toMatch(/^https?:\/\//);

        expect(qd4280).toMatchObject({
            documentNumber: '4280/QĐ-BGDĐT',
            issuingAuthority: 'Bộ Giáo dục và Đào tạo',
            issuedDate: '2022-12-14',
            effectiveStatus: 'Chưa đối chiếu văn bản gốc',
            keyProvisions: []
        });
        expect(qd4280.sourceUrl).toMatch(/^https?:\/\//);

        expect(NUTRITION_DATASET_METADATA.version).toBe('2017.1-VDD-BTP');
        expect(NUTRITION_DATASET_METADATA.version).not.toMatch(/3958/);
    });
});
