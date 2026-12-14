'use strict';

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.PLATFORM_JWT_SECRET = 'platform-test-secret-long-enough-for-superadmin-12345';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(60000);

const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const assembleSaasApp = require('../src/saas/assembleSaasApp');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');

const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const Notification = require('../src/models/zone1_system/Notification');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const StudentAttendance = require('../src/models/zone3_school/StudentAttendance');
const Supplier = require('../src/models/zone5_nutrition/Supplier');
const IngredientMaster = require('../src/models/zone5_nutrition/IngredientMaster');
const Inventory = require('../src/models/zone5_nutrition/Inventory');
const InventoryTransaction = require('../src/models/zone5_nutrition/InventoryTransaction');
const Dish = require('../src/models/zone5_nutrition/Dish');
const Menu = require('../src/models/zone5_nutrition/Menu');
const ClassMealCancellation = require('../src/models/zone5_nutrition/ClassMealCancellation');
const FoodInspection = require('../src/models/zone5_nutrition/FoodInspection');
const KitchenDayClosing = require('../src/models/zone5_nutrition/KitchenDayClosing');
const AccountingPeriod = require('../src/models/zone4_finance/AccountingPeriod');
const ProcurementRequest = require('../src/models/zone6_procurement/ProcurementRequest');
const PurchaseOrder = require('../src/models/zone6_procurement/PurchaseOrder');
const { getWorkDate, addWorkDays, startOfWorkDate } = require('../src/utils/dateHelpers');

const app = assembleSaasApp({ saasMode: 'phase1e' });

let mongoServer;
let tenantA;
let tenantB;
let chefA;
let accountantA;
let chefB;
let classA;

const authHeader = (user, tenant) => ({
    Authorization: `Bearer ${generateSchoolUserToken(user, tenant)}`
});

const getMondayOfDate = (ymd) => {
    const dt = new Date(`${ymd}T00:00:00.000Z`);
    const offset = (dt.getUTCDay() + 6) % 7;
    dt.setUTCDate(dt.getUTCDate() - offset);
    return dt.toISOString().slice(0, 10);
};

const getNextWeekdayYmd = (baseYmd) => {
    let cursor = addWorkDays(baseYmd, 1);
    while ([0, 6].includes(new Date(`${cursor}T00:00:00.000Z`).getUTCDay())) {
        cursor = addWorkDays(cursor, 1);
    }
    return cursor;
};

beforeAll(async () => {
    mongoServer = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: 'wiredTiger' }
    });
    await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
});

beforeEach(async () => {
    await Promise.all([
        Tenant.deleteMany({}),
        User.deleteMany({}),
        Notification.deleteMany({}),
        Classroom.deleteMany({}),
        Student.deleteMany({}),
        StudentAttendance.deleteMany({}),
        Supplier.deleteMany({}),
        IngredientMaster.deleteMany({}),
        Inventory.deleteMany({}),
        InventoryTransaction.deleteMany({}),
        Dish.deleteMany({}),
        Menu.deleteMany({}),
        ClassMealCancellation.deleteMany({}),
        FoodInspection.deleteMany({}),
        KitchenDayClosing.deleteMany({}),
        AccountingPeriod.deleteMany({}),
        ProcurementRequest.deleteMany({}),
        PurchaseOrder.deleteMany({})
    ]);

    [tenantA, tenantB] = await Tenant.create([
        { code: 'MN-HOANANG-A', name: 'Trường Mầm non Hoa Nắng A', status: 'active' },
        { code: 'MN-BINHMINH-B', name: 'Trường Mầm non Bình Minh B', status: 'active' }
    ]);

    [chefA, accountantA, chefB] = await User.create([
        {
            tenantId: tenantA._id,
            username: 'chef_a',
            passwordHash: 'hash',
            role: 'chef',
            profile: { fullName: 'Bếp trưởng Lan' },
            status: 'active'
        },
        {
            tenantId: tenantA._id,
            username: 'acc_a',
            passwordHash: 'hash',
            role: 'accountant',
            profile: { fullName: 'Kế toán Mai' },
            status: 'active'
        },
        {
            tenantId: tenantB._id,
            username: 'chef_b',
            passwordHash: 'hash',
            role: 'chef',
            profile: { fullName: 'Bếp trưởng Hùng' },
            status: 'active'
        }
    ]);

    classA = await Classroom.create({
        tenantId: tenantA._id,
        name: 'Lá 1',
        ageGroup: '4-5',
        schoolYear: '2026-2027',
        maxSize: 25,
        status: 'active'
    });
});

describe('UC-08 & UC-09: Đối tác VSATTP, Đi chợ theo ngày (Đồ tươi vào Bếp / Đồ lạnh-Khô vào Kho) & Đồng bộ Kế toán', () => {
    test('UC-08: Quản lý Đối tác NCC cách ly Multi-Tenant và chặn cứng (422 SUPPLIER_VSATTP_BLOCKED) khi GCN VSATTP hết hạn hoặc bị đình chỉ', async () => {
        const todayKey = getWorkDate();
        const validExpiry = addWorkDays(todayKey, 120);
        const expiredDate = addWorkDays(todayKey, -3);

        // 1. Tạo NCC hợp lệ tại Trường A
        const createValidRes = await request(app)
            .post('/api/nutrition/suppliers')
            .set(authHeader(chefA, tenantA))
            .send({
                code: 'ncc-thit-01',
                name: 'Thực phẩm Sạch Hòa Phát',
                phone: '0901234567',
                categories: ['meat', 'seafood'],
                foodSafetyCert: {
                    certNumber: 'ATTP-2026-001',
                    issuingAuthority: 'Chi cục ATVSTP Hà Nội',
                    issuedDate: addWorkDays(todayKey, -60),
                    expiryDate: validExpiry,
                    isValid: true
                }
            });
        expect(createValidRes.status).toBe(201);
        expect(createValidRes.body.data.code).toBe('NCC-THIT-01');
        expect(createValidRes.body.data.vsattpCompliance.isEligibleForImport).toBe(true);
        expect(createValidRes.body.data.vsattpCompliance.complianceStatus).toBe('valid');

        // 2. Trùng mã trong cùng Trường A bị chặn 409, nhưng Trường B tạo cùng mã hoàn toàn hợp lệ
        const dupSameTenant = await request(app)
            .post('/api/nutrition/suppliers')
            .set(authHeader(chefA, tenantA))
            .send({ code: 'NCC-THIT-01', name: 'Trùng mã', phone: '0909999999' });
        expect(dupSameTenant.status).toBe(409);

        const sameCodeOtherTenant = await request(app)
            .post('/api/nutrition/suppliers')
            .set(authHeader(chefB, tenantB))
            .send({ code: 'NCC-THIT-01', name: 'NCC Trường B', phone: '0988888888' });
        expect(sameCodeOtherTenant.status).toBe(201);

        // 3. Tạo NCC đã quá hạn Giấy chứng nhận VSATTP tại Trường A
        const expiredSupRes = await request(app)
            .post('/api/nutrition/suppliers')
            .set(authHeader(chefA, tenantA))
            .send({
                code: 'NCC-RAU-EXP',
                name: 'HTX Rau Quá Hạn GCN',
                phone: '0911222333',
                categories: ['vegetable'],
                foodSafetyCert: {
                    certNumber: 'ATTP-OLD-99',
                    expiryDate: expiredDate,
                    isValid: true
                }
            });
        expect(expiredSupRes.status).toBe(201);
        const expiredSupplierId = expiredSupRes.body.data._id;
        expect(expiredSupRes.body.data.vsattpCompliance.isEligibleForImport).toBe(false);
        expect(expiredSupRes.body.data.vsattpCompliance.complianceStatus).toBe('expired_cert');

        // Kiểm tra summary danh sách NCC của Trường A (không bị lộ NCC Trường B)
        const listRes = await request(app)
            .get('/api/nutrition/suppliers')
            .set(authHeader(chefA, tenantA));
        expect(listRes.status).toBe(200);
        expect(listRes.body.count).toBe(2);
        expect(listRes.body.summary).toMatchObject({
            total: 2,
            validCount: 1,
            blockedCount: 1
        });

        // 4. Thử nhập kho từ NCC quá hạn VSATTP -> Bị chặn cứng 422 SUPPLIER_VSATTP_BLOCKED
        const porkIng = await IngredientMaster.create({
            tenantId: tenantA._id,
            name: 'Thịt nạc vai tươi',
            code: 'ING-PORK-01',
            category: 'meat',
            unit: 'kg',
            standardPrice: 140000,
            status: 'active'
        });

        const blockedImportRes = await request(app)
            .post('/api/nutrition/inventory/import')
            .set(authHeader(chefA, tenantA))
            .send({
                ingredientId: String(porkIng._id),
                supplierId: String(expiredSupplierId),
                quantity: 5,
                costPerUnit: 140000,
                storageLocation: 'Kho mát thực phẩm tươi (0–4°C)'
            });
        expect(blockedImportRes.status).toBe(422);
        expect(blockedImportRes.body.code).toBe('SUPPLIER_VSATTP_BLOCKED');

        const blockedBatchRes = await request(app)
            .post('/api/nutrition/procurement/receive-batch')
            .set(authHeader(chefA, tenantA))
            .send({
                serviceDate: todayKey,
                items: [
                    {
                        ingredientId: String(porkIng._id),
                        supplierId: String(expiredSupplierId),
                        quantity: 5,
                        costPerUnit: 140000,
                        destination: 'direct_kitchen_use'
                    }
                ]
            });
        expect(blockedBatchRes.status).toBe(422);
        expect(blockedBatchRes.body.code).toBe('SUPPLIER_VSATTP_BLOCKED');
        expect(await Inventory.countDocuments({ tenantId: tenantA._id })).toBe(0);

        // 5. Gia hạn GCN VSATTP mới cho NCC -> Cho phép nhập kho bình thường
        const renewRes = await request(app)
            .put(`/api/nutrition/suppliers/${expiredSupplierId}`)
            .set(authHeader(chefA, tenantA))
            .send({
                foodSafetyCert: {
                    certNumber: 'ATTP-2026-RENEWED',
                    expiryDate: validExpiry,
                    isValid: true
                }
            });
        expect(renewRes.status).toBe(200);
        expect(renewRes.body.data.vsattpCompliance.isEligibleForImport).toBe(true);

        const unlockedImportRes = await request(app)
            .post('/api/nutrition/inventory/import')
            .set(authHeader(chefA, tenantA))
            .send({
                ingredientId: String(porkIng._id),
                supplierId: String(expiredSupplierId),
                quantity: 3,
                costPerUnit: 140000,
                storageLocation: 'Kho mát thực phẩm tươi (0–4°C)'
            });
        expect(unlockedImportRes.status).toBe(201);
        expect(unlockedImportRes.body.data.supplierName).toBe('HTX Rau Quá Hạn GCN');
    });

    test('UC-09: Tính dự trù đi chợ theo ngày tách đúng 2 nhánh (Đồ tươi vs Đồ lạnh/Khô) và khấu trừ đúng bữa bị cắt suất', async () => {
        const todayKey = getWorkDate();
        const targetWeekday = getNextWeekdayYmd(todayKey);
        const mondayKey = getMondayOfDate(targetWeekday);
        const weekdayName = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
            new Date(`${targetWeekday}T00:00:00.000Z`).getUTCDay()
        ];

        // Seed 10 học sinh đang theo học Lớp Lá 1
        await Student.create(
            Array.from({ length: 10 }, (_, idx) => ({
                tenantId: tenantA._id,
                studentCode: `HS-LA1-${idx + 1}`,
                fullName: `Bé Hoa Nắng ${idx + 1}`,
                birthDate: new Date('2022-05-10'),
                gender: idx % 2 === 0 ? 'male' : 'female',
                classroomId: classA._id,
                className: classA.name,
                status: 'enrolled'
            }))
        );

        const [meatSupplier, dryDairySupplier] = await Supplier.create([
            {
                tenantId: tenantA._id,
                code: 'NCC-FRESH-01',
                name: 'Thịt Sạch Sáng Sớm',
                phone: '0901112222',
                categories: ['meat'],
                status: 'active',
                foodSafetyCert: { certNumber: 'GCN-MEAT-01', expiryDate: new Date(addWorkDays(todayKey, 90)), isValid: true }
            },
            {
                tenantId: tenantA._id,
                code: 'NCC-DRY-01',
                name: 'Kho Gạo & Sữa Học Đường',
                phone: '0903334444',
                categories: ['dry_grain', 'dairy'],
                status: 'active',
                foodSafetyCert: { certNumber: 'GCN-DRY-01', expiryDate: new Date(addWorkDays(todayKey, 180)), isValid: true }
            }
        ]);

        const [porkIng, riceIng, milkIng] = await IngredientMaster.create([
            {
                tenantId: tenantA._id,
                name: 'Thịt thăn lợn tươi',
                code: 'NL-THIT-LON',
                category: 'meat',
                unit: 'kg',
                standardPrice: 150000,
                minStockAlert: 1,
                status: 'active'
            },
            {
                tenantId: tenantA._id,
                name: 'Gạo tẻ ST25',
                code: 'NL-GAO-ST25',
                category: 'dry_grain',
                unit: 'kg',
                standardPrice: 25000,
                minStockAlert: 5,
                status: 'active'
            },
            {
                tenantId: tenantA._id,
                name: 'Sữa tươi tiệt trùng',
                code: 'NL-SUA-TUOI',
                category: 'dairy',
                unit: 'l',
                standardPrice: 32000,
                minStockAlert: 2,
                status: 'active'
            }
        ]);

        // Tồn kho sẵn 0.2 kg Gạo tẻ ST25 còn hạn
        await Inventory.create({
            tenantId: tenantA._id,
            ingredientId: riceIng._id,
            ingredientName: riceIng.name,
            batchNumber: 'LO-GAO-EXIST',
            quantity: 0.2,
            unit: 'kg',
            costPerUnit: 25000,
            expiryDate: new Date(addWorkDays(targetWeekday, 60)),
            storageLocation: 'Kho khô',
            storageType: 'dry',
            status: 'available'
        });

        const [lunchDish, snackDish] = await Dish.create([
            {
                tenantId: tenantA._id,
                code: 'MON-COM-THIT',
                name: 'Cơm thịt thăn rim mềm',
                category: 'main_course',
                ingredients: [
                    { ingredientId: porkIng._id, ingredientName: porkIng.name, quantity: 80, unit: 'g' },
                    { ingredientId: riceIng._id, ingredientName: riceIng.name, quantity: 60, unit: 'g' }
                ],
                status: 'active'
            },
            {
                tenantId: tenantA._id,
                code: 'MON-SUA-CHIEU',
                name: 'Sữa tươi buổi chiều',
                category: 'snack',
                ingredients: [
                    { ingredientId: milkIng._id, ingredientName: milkIng.name, quantity: 180, unit: 'ml' }
                ],
                status: 'active'
            }
        ]);

        await Menu.create({
            tenantId: tenantA._id,
            classroomId: classA._id,
            className: classA.name,
            schoolYear: '2026-2027',
            weekNumber: 15,
            startDate: startOfWorkDate(mondayKey),
            endDate: startOfWorkDate(addWorkDays(mondayKey, 4)),
            status: 'published',
            createdBy: chefA._id,
            days: [
                {
                    dayOfWeek: weekdayName,
                    date: startOfWorkDate(targetWeekday),
                    lunch: {
                        mainDishes: [{ dishId: lunchDish._id, dishName: lunchDish.name }]
                    },
                    afternoonSnack: {
                        items: [{ dishId: snackDish._id, dishName: snackDish.name }]
                    }
                }
            ]
        });

        // 1. Khi chưa cắt suất: 10 học sinh ăn cả Trưa & Phụ chiều
        const planFullRes = await request(app)
            .get('/api/nutrition/procurement/daily-plan')
            .query({ date: targetWeekday })
            .set(authHeader(chefA, tenantA));

        expect(planFullRes.status).toBe(200);
        const planFull = planFullRes.body.data;

        const freshPork = planFull.freshDailyItems.find((i) => String(i.ingredientId) === String(porkIng._id));
        expect(freshPork).toBeTruthy();
        expect(freshPork.defaultDestination).toBe('direct_kitchen_use');
        expect(freshPork.requiredQuantity).toBeCloseTo(0.8, 3); // 10 * 80g = 0.8 kg
        expect(freshPork.shortageQuantity).toBeCloseTo(0.8, 3);
        expect(String(freshPork.suggestedSupplierId)).toBe(String(meatSupplier._id));

        const dryRice = planFull.coldAndDryStorageItems.find((i) => String(i.ingredientId) === String(riceIng._id));
        expect(dryRice).toBeTruthy();
        expect(dryRice.defaultDestination).toBe('warehouse_storage');
        expect(dryRice.requiredQuantity).toBeCloseTo(0.6, 3); // 10 * 60g = 0.6 kg
        expect(dryRice.availableStockQuantity).toBeCloseTo(0.2, 3);
        expect(dryRice.shortageQuantity).toBeCloseTo(0.4, 3);
        expect(String(dryRice.suggestedSupplierId)).toBe(String(dryDairySupplier._id));

        const chilledMilk = planFull.coldAndDryStorageItems.find((i) => String(i.ingredientId) === String(milkIng._id));
        expect(chilledMilk).toBeTruthy();
        expect(chilledMilk.requiredQuantity).toBeCloseTo(1.8, 3); // 10 * 180ml = 1.8 l

        // 2. Cô giáo báo cắt suất Bữa phụ chiều (Liên hoan sinh nhật tháng) -> Sữa giảm về 0, Thịt & Gạo bữa trưa vẫn giữ nguyên 10 suất
        await ClassMealCancellation.create({
            tenantId: tenantA._id,
            cancellationCode: 'CS-20261209-LA1-01',
            classroomId: classA._id,
            className: classA.name,
            targetDate: startOfWorkDate(targetWeekday),
            targetDateKey: targetWeekday,
            scope: 'entire_class',
            cancelledMeals: ['afternoonSnack'],
            reasonType: 'class_party',
            title: 'Liên hoan sinh nhật tháng tại lớp',
            status: 'approved',
            isLateRequest: false,
            affectedStudentCount: 10,
            createdBy: chefA._id,
            createdByName: 'Cô giáo Lá 1',
            createdByRole: 'teacher'
        });

        const planAfterCancelRes = await request(app)
            .get('/api/nutrition/procurement/daily-plan')
            .query({ date: targetWeekday })
            .set(authHeader(chefA, tenantA));

        expect(planAfterCancelRes.status).toBe(200);
        const planAfterCancel = planAfterCancelRes.body.data;
        const milkAfterCancel = planAfterCancel.coldAndDryStorageItems.find(
            (i) => String(i.ingredientId) === String(milkIng._id)
        );
        expect(milkAfterCancel).toBeUndefined(); // Bữa xế còn 0 suất nên không phải mua sữa!

        const porkAfterCancel = planAfterCancel.freshDailyItems.find(
            (i) => String(i.ingredientId) === String(porkIng._id)
        );
        expect(porkAfterCancel.requiredQuantity).toBeCloseTo(0.8, 3); // Bữa trưa vẫn nấu đủ 10 suất
    });

    test('UC-09: Nghiệm thu 1 chạm (receive-batch) tự động xuất Đồ tươi vào Bếp hôm nay, cất Đồ trữ đông/Đồ khô vào Kho và lập PurchaseOrder cho Kế toán', async () => {
        const todayKey = getWorkDate();

        const supplier = await Supplier.create({
            tenantId: tenantA._id,
            code: 'NCC-TONGHOP-01',
            name: 'Công ty Thực phẩm Chuẩn Hoa Nắng',
            phone: '0905556666',
            categories: ['meat', 'seafood', 'dry_grain'],
            status: 'active',
            foodSafetyCert: {
                certNumber: 'GCN-HN-2026',
                expiryDate: new Date(addWorkDays(todayKey, 200)),
                isValid: true
            }
        });

        const [freshPork, frozenFish, dryRice] = await IngredientMaster.create([
            {
                tenantId: tenantA._id,
                name: 'Thịt nạc thăn tươi',
                code: 'NL-FRESH-PORK',
                category: 'meat',
                unit: 'kg',
                standardPrice: 145000,
                status: 'active'
            },
            {
                tenantId: tenantA._id,
                name: 'Cá basa phi lê',
                code: 'NL-FROZEN-FISH',
                category: 'seafood',
                unit: 'kg',
                standardPrice: 95000,
                status: 'active'
            },
            {
                tenantId: tenantA._id,
                name: 'Gạo tám thơm',
                code: 'NL-DRY-RICE',
                category: 'dry_grain',
                unit: 'kg',
                standardPrice: 22000,
                status: 'active'
            }
        ]);

        const receiveRes = await request(app)
            .post('/api/nutrition/procurement/receive-batch')
            .set(authHeader(chefA, tenantA))
            .send({
                serviceDate: todayKey,
                syncAccountingOrder: true,
                items: [
                    {
                        // Nhánh 1: Đồ tươi mua 1.0 kg, dùng ngay vào Bếp hôm nay 0.8 kg, còn dư 0.2 kg trong tủ mát
                        ingredientId: String(freshPork._id),
                        supplierId: String(supplier._id),
                        quantity: 1.0,
                        costPerUnit: 145000,
                        destination: 'direct_kitchen_use',
                        directUseQuantity: 0.8,
                        mealType: 'lunch'
                    },
                    {
                        // Nhánh 2a: Cá cấp đông -18°C trữ vào Kho Lạnh
                        ingredientId: String(frozenFish._id),
                        supplierId: String(supplier._id),
                        quantity: 4.0,
                        costPerUnit: 95000,
                        destination: 'warehouse_storage',
                        storageMode: 'frozen'
                    },
                    {
                        // Nhánh 2b: Gạo nhập vào Kho Đồ khô
                        ingredientId: String(dryRice._id),
                        supplierId: String(supplier._id),
                        quantity: 10.0,
                        costPerUnit: 22000,
                        destination: 'warehouse_storage',
                        storageMode: 'standard'
                    }
                ]
            });

        expect(receiveRes.status).toBe(201);
        expect(receiveRes.body.data.importedCount).toBe(3);
        expect(receiveRes.body.data.directKitchenUsedCount).toBe(1);
        expect(receiveRes.body.data.purchaseOrders).toHaveLength(1);

        // Kiểm tra tồn kho sau nghiệm thu:
        // 1. Thịt tươi nhập 1.0 kg, đã xuất thẳng 0.8 kg vào ca Bếp -> Còn đúng 0.2 kg trong kho mát
        const porkLot = await Inventory.findOne({ tenantId: tenantA._id, ingredientId: freshPork._id }).lean();
        expect(porkLot.quantity).toBeCloseTo(0.2, 3);
        expect(porkLot.storageType).toBe('fresh');

        const porkExports = await InventoryTransaction.find({
            tenantId: tenantA._id,
            ingredientId: freshPork._id,
            type: 'export'
        }).lean();
        expect(porkExports).toHaveLength(1);
        expect(Math.abs(porkExports[0].quantity)).toBeCloseTo(0.8, 3);

        // 2. Cá cấp đông lưu đủ 4.0 kg ở chế độ 'frozen'
        const fishLot = await Inventory.findOne({ tenantId: tenantA._id, ingredientId: frozenFish._id }).lean();
        expect(fishLot.quantity).toBeCloseTo(4.0, 3);
        expect(fishLot.storageType).toBe('frozen');

        // 3. Gạo khô lưu đủ 10.0 kg ở chế độ 'dry'
        const riceLot = await Inventory.findOne({ tenantId: tenantA._id, ingredientId: dryRice._id }).lean();
        expect(riceLot.quantity).toBeCloseTo(10.0, 3);
        expect(riceLot.storageType).toBe('dry');

        // 4. Kiểm tra Đơn mua thực phẩm đồng bộ sang Sổ chi Kế toán (`/accounting/expenses`)
        const expectedTotal = 1.0 * 145000 + 4.0 * 95000 + 10.0 * 22000; // 145,000 + 380,000 + 220,000 = 745,000đ
        const po = await PurchaseOrder.findOne({ tenantId: tenantA._id }).lean();
        expect(po).toBeTruthy();
        expect(po.status).toBe('delivered');
        expect(po.totalAmount).toBe(expectedTotal);
        expect(String(po.supplierId)).toBe(String(supplier._id));

        const procReq = await ProcurementRequest.findById(po.requestId).lean();
        expect(procReq.category).toBe('food');
        expect(procReq.totalEstimatedCost).toBe(expectedTotal);

        // 5. Kế toán Mai nhận được thông báo dẫn thẳng tới `/accounting/expenses`
        const accNotif = await Notification.findOne({
            tenantId: tenantA._id,
            recipientId: accountantA._id,
            link: '/accounting/expenses'
        }).lean();
        expect(accNotif).toBeTruthy();

        // 6. Đã tự động ghi Sổ Kiểm thực Bước 1 (Mẫu số 1 - QĐ 1246/QĐ-BYT Bộ Y tế) cho ngày hôm nay
        const step1Insp = await FoodInspection.findOne({
            tenantId: tenantA._id,
            mealDateKey: todayKey,
            mealType: 'lunch'
        }).lean();
        expect(step1Insp).toBeTruthy();
        expect(step1Insp.stage).toBe('raw_checked');
        expect(step1Insp.step1Check.sourceVerified).toBe(true);
        expect(step1Insp.step1_rawIngredients.length).toBeGreaterThanOrEqual(1);
    });

    test('K05/P07: Nghiệm thu nhiều mặt hàng từ 2 NCC -> 2 đơn mua đúng tiền; hàng hết hạn 00:00 ngày nấu bị chặn', async () => {
        const todayKey = getWorkDate();
        const certOk = { certNumber: 'GCN-K05', expiryDate: new Date(addWorkDays(todayKey, 200)), isValid: true };
        const [supMeat, supVeg] = await Supplier.create([
            { tenantId: tenantA._id, code: 'NCC-K05-THIT', name: 'NCC Thịt K05', phone: '0900000001', categories: ['meat'], status: 'active', foodSafetyCert: certOk },
            { tenantId: tenantA._id, code: 'NCC-K05-RAU', name: 'NCC Rau K05', phone: '0900000002', categories: ['vegetable'], status: 'active', foodSafetyCert: certOk }
        ]);
        const [beef, cabbage, carrot] = await IngredientMaster.create([
            { tenantId: tenantA._id, name: 'Thịt bò K05', code: 'NL-K05-BO', category: 'meat', unit: 'kg', standardPrice: 250000, status: 'active' },
            { tenantId: tenantA._id, name: 'Bắp cải K05', code: 'NL-K05-CAI', category: 'vegetable', unit: 'kg', standardPrice: 15000, status: 'active' },
            { tenantId: tenantA._id, name: 'Cà rốt K05', code: 'NL-K05-CAROT', category: 'vegetable', unit: 'kg', standardPrice: 20000, status: 'active' }
        ]);
        const poBefore = await PurchaseOrder.countDocuments({ tenantId: tenantA._id });
        const line = (ing, sup, quantity, costPerUnit) => ({
            ingredientId: String(ing._id), supplierId: String(sup._id), quantity, costPerUnit,
            destination: 'warehouse_storage', storageMode: 'standard'
        });

        // P07: hạn đúng 00:00 (giờ VN) của ngày phục vụ -> đã hết hạn khi nấu -> 422
        const midnightExpiry = await request(app)
            .post('/api/nutrition/procurement/receive-batch')
            .set(authHeader(chefA, tenantA))
            .send({ serviceDate: todayKey, items: [{ ...line(beef, supMeat, 1, 250000), expiryDate: `${todayKey}T00:00:00+07:00` }] });
        expect(midnightExpiry.status).toBe(422);
        expect(midnightExpiry.body.code || midnightExpiry.body.message).toMatch(/EXPIRES_BEFORE_SERVICE_DATE|ngày phục vụ/);

        const receiveRes = await request(app)
            .post('/api/nutrition/procurement/receive-batch')
            .set(authHeader(chefA, tenantA))
            .send({
                serviceDate: todayKey,
                syncAccountingOrder: true,
                items: [line(beef, supMeat, 2, 250000), line(cabbage, supVeg, 3, 15000), line(carrot, supVeg, 1.5, 20000)]
            });
        expect(receiveRes.status).toBe(201);
        expect(receiveRes.body.data.importedCount).toBe(3);
        const pos = receiveRes.body.data.purchaseOrders;
        expect(pos).toHaveLength(2);
        const bySupplier = Object.fromEntries(pos.map((po) => [String(po.supplierId), po.totalAmount]));
        expect(bySupplier[String(supMeat._id)]).toBe(500000);
        expect(bySupplier[String(supVeg._id)]).toBe(3 * 15000 + 1.5 * 20000);
        expect(await PurchaseOrder.countDocuments({ tenantId: tenantA._id })).toBe(poBefore + 2);
    });

    test('Vòng đời Khay Dị ứng -> Đi chợ theo ngày: Tự động trừ suất món dị nguyên và cộng đúng định lượng nguyên liệu món thay thế khay riêng', async () => {
        const todayKey = getWorkDate();
        const targetWeekday = getNextWeekdayYmd(todayKey);
        const mondayKey = getMondayOfDate(targetWeekday);
        const weekdayName = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
            new Date(`${targetWeekday}T00:00:00.000Z`).getUTCDay()
        ];

        // Lớp 10 trẻ: 8 trẻ ăn bình thường + 2 trẻ dị ứng Tôm (crustacean)
        await Student.create(
            Array.from({ length: 10 }, (_, idx) => ({
                tenantId: tenantA._id,
                studentCode: `HS-AL-${idx + 1}`,
                fullName: `Bé Lớp Lá ${idx + 1}`,
                birthDate: new Date('2022-04-15'),
                gender: idx % 2 === 0 ? 'male' : 'female',
                classroomId: classA._id,
                className: classA.name,
                allergies: idx < 2 ? [{ allergen: 'crustacean', severity: 'severe', note: 'Dị ứng tôm' }] : [],
                status: 'enrolled'
            }))
        );

        const [shrimpIng, chickenIng] = await IngredientMaster.create([
            {
                tenantId: tenantA._id,
                name: 'Tôm sú tươi',
                code: 'NL-TOM-SU',
                category: 'seafood',
                unit: 'kg',
                standardPrice: 240000,
                status: 'active'
            },
            {
                tenantId: tenantA._id,
                name: 'Thịt ức gà tươi',
                code: 'NL-UC-GA',
                category: 'meat',
                unit: 'kg',
                standardPrice: 120000,
                status: 'active'
            }
        ]);

        const [shrimpDish, chickenReplacementDish] = await Dish.create([
            {
                tenantId: tenantA._id,
                code: 'MON-TOM-RIM',
                name: 'Tôm sú rim mặn ngọt',
                category: 'main_course',
                allergens: ['crustacean'],
                ingredients: [{ ingredientId: shrimpIng._id, ingredientName: shrimpIng.name, quantity: 100, unit: 'g' }],
                status: 'active'
            },
            {
                tenantId: tenantA._id,
                code: 'MON-GA-KHO-NAM',
                name: 'Thịt gà kho mềm an toàn',
                category: 'main_course',
                allergens: [],
                isAllergyAlternative: true,
                ingredients: [{ ingredientId: chickenIng._id, ingredientName: chickenIng.name, quantity: 90, unit: 'g' }],
                status: 'active'
            }
        ]);

        await Menu.create({
            tenantId: tenantA._id,
            classroomId: classA._id,
            className: classA.name,
            schoolYear: '2026-2027',
            weekNumber: 16,
            startDate: startOfWorkDate(mondayKey),
            endDate: startOfWorkDate(addWorkDays(mondayKey, 4)),
            status: 'published',
            createdBy: chefA._id,
            allergySubstitutions: [
                {
                    allergen: 'crustacean',
                    dishId: shrimpDish._id,
                    dishName: shrimpDish.name,
                    replacementDishId: chickenReplacementDish._id,
                    replacementDishName: chickenReplacementDish.name
                }
            ],
            days: [
                {
                    dayOfWeek: weekdayName,
                    date: startOfWorkDate(targetWeekday),
                    lunch: {
                        mainDishes: [{ dishId: shrimpDish._id, dishName: shrimpDish.name }]
                    }
                }
            ]
        });

        const planRes = await request(app)
            .get('/api/nutrition/procurement/daily-plan')
            .query({ date: targetWeekday })
            .set(authHeader(chefA, tenantA));

        expect(planRes.status).toBe(200);
        const { freshDailyItems } = planRes.body.data;

        // 8 suất ăn thường * 100g tôm = 0.8 kg (đã trừ 2 bé dị ứng tôm)
        const shrimpRow = freshDailyItems.find((i) => String(i.ingredientId) === String(shrimpIng._id));
        expect(shrimpRow).toBeTruthy();
        expect(shrimpRow.requiredQuantity).toBeCloseTo(0.8, 3);

        // 2 khay thay thế dị ứng * 90g thịt gà = 0.18 kg (tự động cộng nguyên liệu cho 2 khay riêng!)
        const chickenRow = freshDailyItems.find((i) => String(i.ingredientId) === String(chickenIng._id));
        expect(chickenRow).toBeTruthy();
        expect(chickenRow.requiredQuantity).toBeCloseTo(0.18, 3);
    });

    test('Chốt chặn Pháp lý & Vòng đời: Chặn NCC thiếu số GCN VSATTP / chỉ bán thiết bị, chặn cảm quan Bước 1 không đạt, chặn lùi ngày / ca bếp đã chốt / kỳ kế toán đã khóa', async () => {
        const todayKey = getWorkDate();
        const yesterdayKey = addWorkDays(todayKey, -1);

        const [noCertSup, equipOnlySup, validSup] = await Supplier.create([
            {
                tenantId: tenantA._id,
                code: 'NCC-NO-CERT',
                name: 'Cơ sở Chưa Nộp GCN VSATTP',
                phone: '0901000111',
                categories: ['meat'],
                status: 'active',
                foodSafetyCert: { certNumber: '', isValid: true }
            },
            {
                tenantId: tenantA._id,
                code: 'NCC-EQUIP-01',
                name: 'Công ty Inox Thiết Bị Bếp',
                phone: '0901000222',
                categories: ['equipment'],
                status: 'active',
                foodSafetyCert: { certNumber: 'EQUIP-01', isValid: true }
            },
            {
                tenantId: tenantA._id,
                code: 'NCC-VALID-99',
                name: 'Thực phẩm An Tâm',
                phone: '0901000333',
                categories: ['meat'],
                status: 'active',
                foodSafetyCert: {
                    certNumber: 'VSATTP-2026-999',
                    expiryDate: new Date(addWorkDays(todayKey, 365)),
                    isValid: true
                }
            }
        ]);

        const meatIng = await IngredientMaster.create({
            tenantId: tenantA._id,
            name: 'Thịt bò thăn tươi',
            code: 'NL-BO-THAN',
            category: 'meat',
            unit: 'kg',
            standardPrice: 230000,
            status: 'active'
        });

        // 1. Chặn nhập thực phẩm từ NCC thiếu số GCN VSATTP (Điều 35 Luật ATTP 55/2010/QH12)
        const noCertRes = await request(app)
            .post('/api/nutrition/inventory/import')
            .set(authHeader(chefA, tenantA))
            .send({
                ingredientId: String(meatIng._id),
                supplierId: String(noCertSup._id),
                quantity: 2,
                costPerUnit: 230000,
                storageLocation: 'Kho mát thực phẩm tươi (0–4°C)'
            });
        expect(noCertRes.status).toBe(422);
        expect(noCertRes.body.code).toBe('SUPPLIER_VSATTP_BLOCKED');

        // 2. Chặn nhập thực phẩm từ NCC chỉ đăng ký bán dụng cụ thiết bị bếp
        const equipSupRes = await request(app)
            .post('/api/nutrition/inventory/import')
            .set(authHeader(chefA, tenantA))
            .send({
                ingredientId: String(meatIng._id),
                supplierId: String(equipOnlySup._id),
                quantity: 2,
                costPerUnit: 230000,
                storageLocation: 'Kho mát thực phẩm tươi (0–4°C)'
            });
        expect(equipSupRes.status).toBe(422);
        expect(equipSupRes.body.code).toBe('SUPPLIER_VSATTP_BLOCKED');

        // 3. Chặn nghiệm thu khi Kiểm thực Bước 1 không đạt cảm quan (Mẫu số 1 QĐ 1246/QĐ-BYT)
        const badSensoryRes = await request(app)
            .post('/api/nutrition/procurement/receive-batch')
            .set(authHeader(chefA, tenantA))
            .send({
                serviceDate: todayKey,
                step1Check: { sourceVerified: true, packagingPassed: true, sensoryPassed: false },
                items: [
                    {
                        ingredientId: String(meatIng._id),
                        supplierId: String(validSup._id),
                        quantity: 2,
                        costPerUnit: 230000
                    }
                ]
            });
        expect(badSensoryRes.status).toBe(422);
        expect(badSensoryRes.body.code).toBe('STEP1_INSPECTION_REJECTED');

        // 4. Chặn nghiệm thu lùi ngày về quá khứ
        const pastRes = await request(app)
            .post('/api/nutrition/procurement/receive-batch')
            .set(authHeader(chefA, tenantA))
            .send({
                serviceDate: yesterdayKey,
                items: [
                    {
                        ingredientId: String(meatIng._id),
                        supplierId: String(validSup._id),
                        quantity: 2,
                        costPerUnit: 230000
                    }
                ]
            });
        expect(pastRes.status).toBe(409);
        expect(pastRes.body.code).toBe('PAST_SERVICE_DATE');

        // 5. Chặn phát sinh đơn mua thực phẩm khi Kỳ kế toán tháng hiện tại đã khóa sổ
        const closedPeriod = await AccountingPeriod.create({
            tenantId: tenantA._id,
            month: todayKey.slice(0, 7),
            status: 'closed',
            revision: 1,
            writeVersion: 1,
            snapshot: { locked: true },
            sourceHash: 'hash-locked-test'
        });

        const lockedPeriodRes = await request(app)
            .post('/api/nutrition/procurement/receive-batch')
            .set(authHeader(chefA, tenantA))
            .send({
                serviceDate: todayKey,
                syncAccountingOrder: true,
                items: [
                    {
                        ingredientId: String(meatIng._id),
                        supplierId: String(validSup._id),
                        quantity: 2,
                        costPerUnit: 230000
                    }
                ]
            });
        expect(lockedPeriodRes.status).toBe(409);
        expect(lockedPeriodRes.body.code).toBe('ACCOUNTING_PERIOD_LOCKED');

        await AccountingPeriod.deleteOne({ _id: closedPeriod._id });

        // 6. Chặn nghiệm thu bổ sung khi Ca bếp hôm nay đã chốt sổ cuối ngày (KitchenDayClosing)
        await KitchenDayClosing.create({
            tenantId: tenantA._id,
            dateKey: todayKey,
            closedBy: chefA._id,
            leftoverCookedCount: 0,
            disposedCookedCount: 0,
            rows: [],
            stockMovements: [],
            stockTransactions: []
        });

        const closedDayRes = await request(app)
            .post('/api/nutrition/procurement/receive-batch')
            .set(authHeader(chefA, tenantA))
            .send({
                serviceDate: todayKey,
                items: [
                    {
                        ingredientId: String(meatIng._id),
                        supplierId: String(validSup._id),
                        quantity: 2,
                        costPerUnit: 230000
                    }
                ]
            });
        expect(closedDayRes.status).toBe(409);
        expect(closedDayRes.body.code).toBe('KITCHEN_DAY_CLOSED');
    });
});

