process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.PLATFORM_JWT_SECRET = 'platform-test-secret-long-enough-for-superadmin-12345';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(60000);

const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const assembleSaasApp = require('../src/saas/assembleSaasApp');
const PlatformAdmin = require('../src/models/zone1_system/PlatformAdmin');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const StudentAttendance = require('../src/models/zone3_school/StudentAttendance');
const Dish = require('../src/models/zone5_nutrition/Dish');
const IngredientMaster = require('../src/models/zone5_nutrition/IngredientMaster');
const MenuTemplate = require('../src/models/zone5_nutrition/MenuTemplate');
const Menu = require('../src/models/zone5_nutrition/Menu');
const { getWorkDate, startOfWorkDate, addWorkDays } = require('../src/utils/dateHelpers');
const { generatePlatformAdminToken, generateSchoolUserToken } = require('../src/saas/utils/saasJwt');

const app = assembleSaasApp({ saasMode: 'phase1e' });

describe('Kho Món ăn Chuẩn SuperAdmin, Thực đơn Tuần Mẫu & Kế thừa Bếp Trường', () => {
    let mongoServer;
    let superAdminToken;
    let schoolChefToken;
    let schoolPrincipalToken;
    let chefUser;
    let tenantA;
    let classroomA;

    beforeAll(async () => {
        mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
        await mongoose.connect(mongoServer.getUri());

        const superAdmin = await PlatformAdmin.create({
            username: 'superadmin_nut_test',
            passwordHash: 'hash',
            totpSecret: 'TESTSECRET123456',
            role: 'platform_lead',
            status: 'active'
        });
        superAdminToken = generatePlatformAdminToken(superAdmin);

        tenantA = await Tenant.create({
            name: 'Trường Mầm non Hoa Nắng Test',
            code: 'HOANANG-TEST',
            status: 'active'
        });

        chefUser = await User.create({
            tenantId: tenantA._id,
            username: 'chef_hoanang_test',
            passwordHash: 'hash',
            role: 'chef',
            profile: { fullName: 'Bếp Trưởng Mai' },
            status: 'active'
        });
        schoolChefToken = generateSchoolUserToken(chefUser, tenantA);

        const principalUser = await User.create({
            tenantId: tenantA._id,
            username: 'principal_hoanang_test',
            passwordHash: 'hash',
            role: 'principal',
            profile: { fullName: 'Hiệu Trưởng Lan' },
            status: 'active'
        });
        schoolPrincipalToken = generateSchoolUserToken(principalUser, tenantA);

        classroomA = await Classroom.create({
            tenantId: tenantA._id,
            name: 'Lớp Mẫu giáo Nhỡ A1',
            ageGroup: '4-5',
            schoolYear: '2026-2027',
            status: 'active'
        });
    });

    afterAll(async () => {
        await mongoose.disconnect();
        if (mongoServer) await mongoServer.stop();
    });

    it('SuperAdmin khởi tạo Kho Món ăn Chuẩn + 4 Thực đơn Tuần Mẫu đạt chuẩn MOET và Bếp trường kế thừa, nhân bản & lập thực đơn tuần có đủ Kcal/P/L/G', async () => {
        // 1. SuperAdmin đồng bộ bộ mẫu mặc định
        const reseedRes = await request(app)
            .post('/api/multi-school/nutrition/reseed')
            .set('Authorization', `Bearer ${superAdminToken}`)
            .send({});

        expect(reseedRes.status).toBe(200);
        expect(reseedRes.body.data.ingredientsCount).toBeGreaterThanOrEqual(155);
        expect(reseedRes.body.data.dishesCount).toBeGreaterThanOrEqual(200);
        expect(reseedRes.body.data.templatesCount).toBeGreaterThanOrEqual(10);

        const libRes = await request(app)
            .get('/api/multi-school/nutrition/library')
            .set('Authorization', `Bearer ${superAdminToken}`);
        expect(libRes.status).toBe(200);
        expect(libRes.body.data.ingredients.length).toBeGreaterThanOrEqual(155);
        expect(libRes.body.data.dishes.length).toBeGreaterThanOrEqual(200);
        expect(libRes.body.data.templates.length).toBeGreaterThanOrEqual(10);
        expect(Array.isArray(libRes.body.data.legalDocuments)).toBe(true);
        expect(libRes.body.data.legalDocuments.length).toBeGreaterThanOrEqual(8);

        // Kiểm tra toàn bộ 12 Thực đơn Tuần Mẫu theo đúng khung Kcal pháp lý (Công lập 01/VBHN vs Bán trú có ăn sáng & Nhũ nhi)
        for (const tpl of libRes.body.data.templates) {
            const avgKcal = tpl.days.reduce((sum, d) => sum + (d.totalCalories || 0), 0) / tpl.days.length;
            if (tpl.targetAgeGroup === 'infant') {
                expect(avgKcal).toBeGreaterThanOrEqual(380);
                expect(avgKcal).toBeLessThanOrEqual(580);
            } else if (tpl.mealScheduleMode === 'standard_moet') {
                expect(avgKcal).toBeGreaterThanOrEqual(520);
                expect(avgKcal).toBeLessThanOrEqual(780);
            } else if (tpl.targetAgeGroup === 'nursery') {
                expect(avgKcal).toBeGreaterThanOrEqual(580);
                expect(avgKcal).toBeLessThanOrEqual(760);
            } else if (tpl.targetAgeGroup === 'preschool') {
                expect(avgKcal).toBeGreaterThanOrEqual(700);
                expect(avgKcal).toBeLessThanOrEqual(980);
            } else {
                expect(avgKcal).toBeGreaterThanOrEqual(640);
                expect(avgKcal).toBeLessThanOrEqual(960);
            }
        }

        const samplePlatformDish = libRes.body.data.dishes[0];
        const samplePlatformIng = libRes.body.data.ingredients[0];
        expect(samplePlatformDish.calories).toBeGreaterThan(0);
        expect(samplePlatformDish.isSystemTemplate).toBe(true);
        expect(samplePlatformIng.isSystemStandard).toBe(true);

        // 2. Bếp trưởng trường Hoa Nắng thấy ngay các món chuẩn + các bộ Thực đơn Tuần Mẫu
        const schoolDishesRes = await request(app)
            .get('/api/nutrition/dishes')
            .set('Authorization', `Bearer ${schoolChefToken}`);
        expect(schoolDishesRes.status).toBe(200);
        expect(schoolDishesRes.body.data.some((d) => String(d._id) === String(samplePlatformDish._id))).toBe(true);

        const schoolTemplatesRes = await request(app)
            .get('/api/nutrition/menu-templates')
            .set('Authorization', `Bearer ${schoolChefToken}`);
        expect(schoolTemplatesRes.status).toBe(200);
        expect(schoolTemplatesRes.body.data.length).toBeGreaterThanOrEqual(4);

        // 3. Trường KHÔNG được sửa hoặc xóa trực tiếp món hoặc nguyên liệu thuộc Kho Chuẩn Hoa Nắng (403)
        await request(app)
            .put(`/api/nutrition/dishes/${samplePlatformDish._id}`)
            .set('Authorization', `Bearer ${schoolChefToken}`)
            .send({ name: 'Thử sửa trái phép' })
            .expect(403);

        await request(app)
            .delete(`/api/nutrition/dishes/${samplePlatformDish._id}`)
            .set('Authorization', `Bearer ${schoolChefToken}`)
            .expect(403);

        await request(app)
            .put(`/api/nutrition/ingredients/${samplePlatformIng._id}`)
            .set('Authorization', `Bearer ${schoolChefToken}`)
            .send({ name: 'Thử sửa NL chuẩn' })
            .expect(403);

        await request(app)
            .delete(`/api/nutrition/ingredients/${samplePlatformIng._id}`)
            .set('Authorization', `Bearer ${schoolChefToken}`)
            .expect(403);

        // 4. Bếp trưởng bấm "Nhân bản & Tùy chỉnh riêng cho trường" -> tạo bản riêng có tenantId của trường
        const cloneRes = await request(app)
            .post(`/api/nutrition/dishes/${samplePlatformDish._id}/clone-to-school`)
            .set('Authorization', `Bearer ${schoolChefToken}`)
            .send({
                name: `${samplePlatformDish.name} (Ít muối riêng trường)`,
                nutritionQualityNote: 'Điều chỉnh giảm gia vị theo khẩu vị học sinh trường'
            });
        expect(cloneRes.status).toBe(201);
        expect(cloneRes.body.data.isSystemTemplate).toBe(false);
        expect(String(cloneRes.body.data.tenantId)).toBe(String(tenantA._id));
        expect(String(cloneRes.body.data.sourceTemplateId)).toBe(String(samplePlatformDish._id));

        // 5. Khi Bếp trường nhập kho thực tế dựa trên ID nguyên liệu chuẩn -> tự động khởi tạo bản nguyên liệu riêng của trường để cách ly tồn kho
        const futureExpiry = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
        const importRes = await request(app)
            .post('/api/nutrition/inventory/import')
            .set('Authorization', `Bearer ${schoolChefToken}`)
            .send({
                ingredientId: samplePlatformIng._id,
                quantity: 15,
                costPerUnit: 25000,
                expiryDate: futureExpiry,
                supplierName: 'Công ty Thực phẩm An Việt',
                storageLocation: 'Kho thực phẩm khô 01'
            });
        expect(importRes.status).toBe(201);
        expect(String(importRes.body.data.tenantId)).toBe(String(tenantA._id));
        expect(String(importRes.body.data.ingredientId)).not.toBe(String(samplePlatformIng._id));
        const materializedIng = await IngredientMaster.findById(importRes.body.data.ingredientId).lean();
        expect(String(materializedIng.tenantId)).toBe(String(tenantA._id));
        expect(materializedIng.isSystemStandard).toBe(false);

        // 6. Lập thực đơn tuần chung có học sinh dị ứng + khay ăn riêng -> phê duyệt và ghi nhận nấu trong ngày không bị chặn 409
        const allergicStudent = await Student.create({
            tenantId: tenantA._id,
            studentCode: 'HS-ALLERGY-01',
            fullName: 'Bé Minh Khôi',
            birthDate: new Date('2022-05-10'),
            gender: 'male',
            classroomId: classroomA._id,
            currentClassName: classroomA.name,
            schoolYear: '2026-2027',
            status: 'enrolled',
            allergies: [{ allergen: 'crustacean', severity: 'severe', note: 'Dị ứng tôm cua' }]
        });

        const todayKey = getWorkDate();
        await StudentAttendance.create({
            tenantId: tenantA._id,
            studentId: allergicStudent._id,
            studentName: allergicStudent.fullName,
            classroomId: classroomA._id,
            className: classroomA.name,
            attendDate: new Date(),
            attendanceDateKey: todayKey,
            status: 'present',
            recordedBy: chefUser._id,
            recordedByName: 'Bếp Trưởng Mai'
        });

        const shrimpDish = libRes.body.data.dishes.find((d) => (d.allergens || []).includes('crustacean')) || samplePlatformDish;
        // Thực đơn thử phải đạt định mức năng lượng (bị chặn nếu < 75% mức tối thiểu): chọn món an toàn đủ năng lượng
        const safeCandidates = libRes.body.data.dishes.filter((d) => !(d.allergens || []).length);
        const safeDish = safeCandidates.find((d) => {
            const dayKcal = 4 * (Number(d.calories) || 0) + (Number(shrimpDish.calories) || 0);
            return dayKcal >= 760 && dayKcal <= 1150;
        }) || safeCandidates.sort((a, b) => (b.calories || 0) - (a.calories || 0))[0] || samplePlatformDish;
        // Món thay thế phải CÙNG NHÓM MÓN với món gốc (món mặn thay món mặn) và không chứa dị nguyên của trẻ
        const savoryCats = ['main_course', 'stir_fry', 'side_dish'];
        const safeReplacementDish = libRes.body.data.dishes.find(
            (d) => !(d.allergens || []).length && savoryCats.includes(d.category) && savoryCats.includes(shrimpDish.category)
        ) || safeDish;
        const weekdayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
        const todayWeekday = weekdayNames[new Date(`${todayKey}T00:00:00.000Z`).getUTCDay()];
        const menuDays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map((dow) => ({
            dayOfWeek: dow,
            breakfast: { items: [{ dishId: safeDish._id }] },
            morningSnack: { items: [{ dishId: safeDish._id }] },
            lunch: { mainDishes: [{ dishId: shrimpDish._id }], soupDishes: [{ dishId: safeDish._id }] },
            afternoonSnack: { items: [{ dishId: safeDish._id }] }
        }));
        if (!menuDays.some((d) => d.dayOfWeek === todayWeekday)) {
            menuDays.push({
                dayOfWeek: todayWeekday,
                breakfast: { items: [{ dishId: safeDish._id }] },
                morningSnack: { items: [{ dishId: safeDish._id }] },
                lunch: { mainDishes: [{ dishId: shrimpDish._id }], soupDishes: [{ dishId: safeDish._id }] },
                afternoonSnack: { items: [{ dishId: safeDish._id }] }
            });
        }

        const utcDay = new Date(`${todayKey}T00:00:00.000Z`).getUTCDay();
        const mondayOffset = utcDay === 0 ? -6 : 1 - utcDay;
        const mondayKey = addWorkDays(todayKey, mondayOffset);

        const bulkMenuRes = await request(app)
            .post('/api/nutrition/menus/bulk-create')
            .set('Authorization', `Bearer ${schoolChefToken}`)
            .send({
                startDate: mondayKey,
                menuScope: 'school_wide',
                sourceTemplateId: schoolTemplatesRes.body.data[0]._id,
                sourceTemplateName: schoolTemplatesRes.body.data[0].name,
                days: menuDays,
                allergySubstitutions: [
                    {
                        allergenCode: 'crustacean',
                        allergenLabel: 'Tôm, cua',
                        replacementDishId: safeReplacementDish._id,
                        note: 'Múc khay an toàn riêng cho bé'
                    }
                ],
                autoSubmit: true
            });

        expect(bulkMenuRes.status).toBe(201);
        const createdMenu = bulkMenuRes.body.data[0];
        expect(createdMenu.days[0].totalCalories).toBeGreaterThan(300);
        expect(createdMenu.days[0].totalProtein).toBeGreaterThan(5);

        // Bảo đảm ngày hôm nay nằm trong khoảng startDate..endDate của menu và công bố
        await Menu.updateOne(
            { _id: createdMenu._id },
            {
                $set: {
                    startDate: startOfWorkDate(mondayKey),
                    endDate: startOfWorkDate(addWorkDays(mondayKey, 6))
                }
            }
        );

        const approveRes = await request(app)
            .post(`/api/nutrition/menus/${createdMenu._id}/approve`)
            .set('Authorization', `Bearer ${schoolPrincipalToken}`)
            .send({ syncSharedGroup: true, note: 'Duyệt thực đơn tuần kèm khay riêng dị ứng' });
        expect(approveRes.status).toBe(200);

        const cookRes = await request(app)
            .put(`/api/nutrition/servings/operations/${classroomA._id}/cooked`)
            .set('Authorization', `Bearer ${schoolChefToken}`)
            .send({ date: todayKey, count: 1, note: 'Đã nấu kèm 1 khay riêng cho bé dị ứng tôm cua' });
        expect(cookRes.status).toBe(200);
        expect(cookRes.body.data.cookedCount).toBe(1);
    });

    it('API Nút (i) chi tiết khoa học, Chặn cứng tương kỵ thực phẩm (HTTP 422) & Tự động xếp thực đơn 2 chế độ Kho (SuperAdmin + Nhà trường)', async () => {
        // 1. Kiểm tra API thư viện trả đầy đủ dữ liệu chi tiết cho nút chữ (i)
        const libRes = await request(app)
            .get('/api/multi-school/nutrition/library')
            .set('Authorization', `Bearer ${superAdminToken}`);
        expect(libRes.status).toBe(200);

        const dishes = libRes.body.data.dishes || [];
        const salmonPorridge = dishes.find((d) => d.code === 'HN_BS_03');
        expect(salmonPorridge).toBeTruthy();
        expect(salmonPorridge.prepInstructions).toBeTruthy();
        expect(Array.isArray(salmonPorridge.cookingSteps)).toBe(true);
        expect(salmonPorridge.cookingSteps.length).toBeGreaterThanOrEqual(4);
        expect(salmonPorridge.textureByAge?.nursery).toBeTruthy();
        expect(salmonPorridge.sampleRetentionRule).toMatch(/1246\/QĐ-BYT/);
        expect(salmonPorridge.incompatibilities.length).toBeGreaterThan(0);

        // 2. SuperAdmin tự động xếp Thực đơn Mẫu thông minh cho lớp Mầm cháo (6-18th) -> không bao giờ dính mật ong
        const saAutoRes = await request(app)
            .post('/api/multi-school/nutrition/menu-templates/auto-generate')
            .set('Authorization', `Bearer ${superAdminToken}`)
            .send({
                targetAgeGroup: 'infant',
                dietaryRegime: 'gentle_digestion',
                season: 'autumn_winter'
            });
        expect(saAutoRes.status).toBe(200);
        expect(saAutoRes.body.data.compatibilityReport.valid).toBe(true);
        expect(saAutoRes.body.data.days).toHaveLength(5);

        // 3. D10: Sữa bò tươi + Nước cam chua chỉ là lưu ý tiêu hóa (201); Mật ong cho lớp Mầm cháo <18th (infant) bị chặn cứng 422
        const milkDish = dishes.find((d) => d.code === 'HN_PS_01');
        const orangeDish = dishes.find((d) => d.code === 'HN_PS_03');
        const honeyDish = dishes.find((d) => d.code === 'HN_TM_02');
        const milkCitrusTplRes = await request(app)
            .post('/api/multi-school/nutrition/menu-templates')
            .set('Authorization', `Bearer ${superAdminToken}`)
            .send({
                name: 'Thực đơn lưu ý giãn cách sữa cam',
                targetAgeGroup: 'preschool',
                season: 'all_year',
                days: [
                    {
                        dayOfWeek: 'monday',
                        breakfast: [salmonPorridge._id],
                        morningSnack: [milkDish._id, orangeDish._id],
                        lunch: { mainDishes: [salmonPorridge._id], soupDishes: [] },
                        afternoonSnack: [milkDish._id]
                    }
                ]
            });
        expect(milkCitrusTplRes.status).toBe(201);

        const badTplRes = await request(app)
            .post('/api/multi-school/nutrition/menu-templates')
            .set('Authorization', `Bearer ${superAdminToken}`)
            .send({
                name: 'Thực đơn lỗi mật ong nhũ nhi',
                targetAgeGroup: 'infant',
                season: 'all_year',
                days: [
                    {
                        dayOfWeek: 'monday',
                        breakfast: [salmonPorridge._id],
                        morningSnack: [milkDish._id],
                        lunch: { mainDishes: [honeyDish._id], soupDishes: [] },
                        afternoonSnack: [milkDish._id]
                    }
                ]
            });
        expect(badTplRes.status).toBe(422);
        expect(badTplRes.body.code).toBe('FOOD_INCOMPATIBILITY_CONFLICT');

        // 4. Bếp Nhà trường chạy Chế độ 2 (Không phụ thuộc kho - ignore_inventory) -> nhận thực đơn + dự trù đi chợ + gợi ý khay dị ứng
        const schoolIgnoreStockRes = await request(app)
            .post('/api/nutrition/menus/auto-generate')
            .set('Authorization', `Bearer ${schoolChefToken}`)
            .send({
                inventoryMode: 'ignore_inventory',
                dietaryRegime: 'height_immunity',
                applyScope: 'school_wide',
                respectSchoolAllergies: 'auto_substitute'
            });
        expect(schoolIgnoreStockRes.status).toBe(200);
        expect(schoolIgnoreStockRes.body.data.compatibilityReport.valid).toBe(true);
        expect(schoolIgnoreStockRes.body.data.shoppingShortages.length).toBeGreaterThan(0);

        // 4b. Bếp Nhà trường bật strictStockOnly = true khi kho đang trống -> trả 422 rõ ràng, không trả thực đơn 0 Kcal rỗng
        const emptyStrictRes = await request(app)
            .post('/api/nutrition/menus/auto-generate')
            .set('Authorization', `Bearer ${schoolChefToken}`)
            .send({
                inventoryMode: 'use_inventory',
                strictStockOnly: true,
                dietaryRegime: 'balanced',
                applyScope: 'school_wide'
            });
        expect(emptyStrictRes.status).toBe(422);
        expect(emptyStrictRes.body.code).toBe('EMPTY_OR_INSUFFICIENT_STOCK');

        // 5. Nhập kho thực tế cho trường A (kể cả tên ngắn gọn như "Rau ngót") rồi chạy Chế độ 1 (Theo tồn kho FEFO - use_inventory)
        const Inventory = require('../src/models/zone5_nutrition/Inventory');
        const riceIng = libRes.body.data.ingredients.find((i) => i.code === 'NL_GAO_TE');
        const chickenIng = libRes.body.data.ingredients.find((i) => i.code === 'NL_THIT_GA_TA');
        const lotusIng = libRes.body.data.ingredients.find((i) => i.code === 'NL_HAT_SEN');
        const oilIng = libRes.body.data.ingredients.find((i) => i.code === 'NL_DAU_OLIU_TRE_EM');
        const bananaIng = libRes.body.data.ingredients.find((i) => i.code === 'NL_CHUOI_CHIN');
        const milkIng = libRes.body.data.ingredients.find((i) => i.code === 'NL_SUA_TUOI');

        await Inventory.insertMany(
            [riceIng, chickenIng, lotusIng, oilIng, bananaIng, milkIng].filter(Boolean).map((ing, idx) => ({
                tenantId: tenantA._id,
                ingredientId: ing._id,
                ingredientName: ing.name,
                batchNumber: `BATCH-A-${idx + 1}`,
                quantity: 25000,
                unit: ing.unit,
                expiryDate: new Date(Date.now() + 5 * 86400000),
                status: 'near_expiry'
            }))
        );

        const schoolStockRes = await request(app)
            .post('/api/nutrition/menus/auto-generate')
            .set('Authorization', `Bearer ${schoolChefToken}`)
            .send({
                inventoryMode: 'use_inventory',
                strictStockOnly: false,
                dietaryRegime: 'balanced',
                applyScope: 'school_wide'
            });
        expect(schoolStockRes.status).toBe(200);
        expect(schoolStockRes.body.data.meta.stockCoveragePercent).toBeGreaterThan(0);
        expect(schoolStockRes.body.data.compatibilityReport.valid).toBe(true);

        // 6. Kiểm tra API chuẩn pháp lý & Lập thực đơn tuần Công lập chuẩn Bộ GD&ĐT (standard_moet - không ăn sáng) gửi trình duyệt thành công
        const legalRes = await request(app)
            .get('/api/nutrition/legal-standards')
            .set('Authorization', `Bearer ${schoolChefToken}`);
        expect(legalRes.status).toBe(200);
        expect(legalRes.body.data.legalDocuments.length).toBeGreaterThanOrEqual(8);
        expect(legalRes.body.data.mealScheduleModes.standard_moet).toBeTruthy();

        const moetGenRes = await request(app)
            .post('/api/nutrition/menus/auto-generate')
            .set('Authorization', `Bearer ${schoolChefToken}`)
            .send({
                inventoryMode: 'ignore_inventory',
                mealScheduleMode: 'standard_moet',
                region: 'south',
                dietaryRegime: 'balanced',
                applyScope: 'school_wide'
            });
        expect(moetGenRes.status).toBe(200);
        expect(moetGenRes.body.data.meta.mealScheduleMode).toBe('standard_moet');

        const nowKey = getWorkDate();
        const nowUtcDay = new Date(`${nowKey}T00:00:00.000Z`).getUTCDay();
        const nextWeekMonday = addWorkDays(nowKey, (nowUtcDay === 0 ? -6 : 1 - nowUtcDay) + 14);
        const moetBulkRes = await request(app)
            .post('/api/nutrition/menus/bulk-create')
            .set('Authorization', `Bearer ${schoolChefToken}`)
            .send({
                startDate: nextWeekMonday,
                menuScope: 'preschool',
                mealScheduleMode: 'standard_moet',
                days: moetGenRes.body.data.days,
                overwriteDrafts: true,
                autoSubmit: true
            });
        expect(moetBulkRes.status).toBe(201);
        expect(moetBulkRes.body.data[0].mealScheduleMode).toBe('standard_moet');
        expect(moetBulkRes.body.data[0].status).toBe('pending_approval');
        expect(moetBulkRes.body.data[0].legalBasisCodes).toContain('VBHN_01_2021_BGDDT');
    });
});
