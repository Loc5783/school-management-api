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
const Classroom = require('../src/models/zone3_school/Classroom');
const Dish = require('../src/models/zone5_nutrition/Dish');
const IngredientMaster = require('../src/models/zone5_nutrition/IngredientMaster');
const Inventory = require('../src/models/zone5_nutrition/Inventory');
const InventoryTransaction = require('../src/models/zone5_nutrition/InventoryTransaction');
const Menu = require('../src/models/zone5_nutrition/Menu');
const FoodSample = require('../src/models/zone5_nutrition/FoodSample');
const { getWorkDate, addWorkDays } = require('../src/utils/dateHelpers');

const app = assembleSaasApp({ saasMode: 'phase1e' });

let mongoServer;
let tenant;
let chefUser;
let classroom;

const authHeader = (user) => ({ Authorization: `Bearer ${generateSchoolUserToken(user, tenant)}` });

beforeAll(async () => {
    mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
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
        Classroom.deleteMany({}),
        Dish.deleteMany({}),
        IngredientMaster.deleteMany({}),
        Inventory.deleteMany({}),
        InventoryTransaction.deleteMany({}),
        Menu.deleteMany({}),
        FoodSample.deleteMany({})
    ]);

    tenant = await Tenant.create({
        code: 'MN-ATTP-01',
        name: 'Trường Mầm non Chuẩn ATTP Hoa Sen',
        status: 'active'
    });

    chefUser = await User.create({
        tenantId: tenant._id,
        username: 'chef_attp',
        passwordHash: 'hash',
        role: 'chef',
        profile: { fullName: 'Bếp Trưởng Trần Thị Lan' },
        status: 'active'
    });

    classroom = await Classroom.create({
        tenantId: tenant._id,
        name: 'Lớp Mẫu giáo Nhỡ B1',
        ageGroup: '4-5',
        schoolYear: '2026-2027',
        status: 'active'
    });
});

describe('Quy chuẩn Pháp lý Lưu kho Đồ tươi / Đồ khô, Tiêu hủy & Lưu mẫu 24h (QĐ 1246/QĐ-BYT)', () => {
    test('1. Phân loại tự động Đồ tươi sống (1–2 ngày) vs Đồ khô (90–180 ngày), chặn nhập hàng hết hạn ở Bước 1 và chặn vượt trần ngày lưu đồ tươi', async () => {
        const today = getWorkDate();
        const yesterday = addWorkDays(today, -1);

        const [porkRes, riceRes] = await Promise.all([
            request(app).post('/api/nutrition/ingredients').set(authHeader(chefUser)).send({
                name: 'Thịt thăn heo tươi',
                category: 'meat',
                unit: 'kg',
                minStockAlert: 5
            }),
            request(app).post('/api/nutrition/ingredients').set(authHeader(chefUser)).send({
                name: 'Gạo tám Hải Hậu',
                category: 'dry_grain',
                unit: 'kg',
                minStockAlert: 30
            })
        ]);

        expect(porkRes.status).toBe(201);
        expect(porkRes.body.data.storageType).toBe('fresh');
        expect(porkRes.body.data.maxStorageDays).toBe(1);

        expect(riceRes.status).toBe(201);
        expect(riceRes.body.data.storageType).toBe('dry');
        expect(riceRes.body.data.maxStorageDays).toBe(90);

        // Chặn nhập hàng đã hết hạn ngay tại Bước 1 Kiểm thực (Mẫu số 1 - QĐ 1246/QĐ-BYT)
        const expiredImport = await request(app)
            .post('/api/nutrition/inventory/import')
            .set(authHeader(chefUser))
            .send({
                ingredientId: porkRes.body.data._id,
                quantity: 10,
                costPerUnit: 135000,
                expiryDate: yesterday,
                supplierName: 'Công ty Thực phẩm An Việt',
                storageLocation: 'Kho mát thực phẩm tươi (0–4°C)'
            });
        expect(expiredImport.status).toBe(422);
        expect(expiredImport.body.message).toMatch(/1246\/QĐ-BYT/);

        // Chặn đặt hạn lưu Thịt tươi mát tới 15 ngày khi bật kiểm soát trần pháp lý
        const overCapFresh = await request(app)
            .post('/api/nutrition/inventory/import')
            .set(authHeader(chefUser))
            .send({
                ingredientId: porkRes.body.data._id,
                quantity: 10,
                costPerUnit: 135000,
                expiryDate: addWorkDays(today, 15),
                supplierName: 'Công ty Thực phẩm An Việt',
                storageLocation: 'Kho mát thực phẩm tươi (0–4°C)',
                enforceRegulationCap: true
            });
        expect(overCapFresh.status).toBe(422);

        // Cho phép lưu 20 ngày nếu chọn rõ chế độ Cấp đông sâu <= -18°C
        const frozenOk = await request(app)
            .post('/api/nutrition/inventory/import')
            .set(authHeader(chefUser))
            .send({
                ingredientId: porkRes.body.data._id,
                quantity: 10,
                costPerUnit: 135000,
                expiryDate: addWorkDays(today, 20),
                supplierName: 'Công ty Thực phẩm An Việt',
                storageMode: 'frozen',
                storageLocation: 'Tủ đông thực phẩm (-18°C)',
                enforceRegulationCap: true
            });
        expect(frozenOk.status).toBe(201);
        expect(frozenOk.body.data.storageType).toBe('frozen');

        // Nhập Gạo đồ khô không truyền expiryDate -> tự động tính hạn lưu 90 ngày
        const dryAutoImport = await request(app)
            .post('/api/nutrition/inventory/import')
            .set(authHeader(chefUser))
            .send({
                ingredientId: riceRes.body.data._id,
                quantity: 50,
                costPerUnit: 22000,
                supplierName: 'Tổng công ty Lương thực'
            });
        expect(dryAutoImport.status).toBe(201);
        expect(dryAutoImport.body.data.storageType).toBe('dry');
        expect(dryAutoImport.body.data.maxStorageDays).toBe(90);
    });

    test('2. Lập Biên bản Tiêu hủy đồng loạt lô quá hạn có người chứng kiến và lưu vết Sổ Tiêu hủy', async () => {
        const veg = await IngredientMaster.create({
            tenantId: tenant._id,
            name: 'Rau mồng tơi tươi',
            code: 'NL_MONG_TOI',
            category: 'vegetable',
            unit: 'kg'
        });

        await Inventory.create([
            {
                tenantId: tenant._id,
                ingredientId: veg._id,
                ingredientName: veg.name,
                batchNumber: 'LOT-EXP-01',
                quantity: 4,
                unit: 'kg',
                costPerUnit: 18000,
                expiryDate: new Date(Date.now() - 2 * 86400000),
                storageType: 'fresh',
                status: 'expired'
            },
            {
                tenantId: tenant._id,
                ingredientId: veg._id,
                ingredientName: veg.name,
                batchNumber: 'LOT-SAFE-02',
                quantity: 8,
                unit: 'kg',
                costPerUnit: 18000,
                expiryDate: new Date(Date.now() + 2 * 86400000),
                storageType: 'fresh',
                status: 'available'
            }
        ]);

        const bulkDisposeRes = await request(app)
            .post('/api/nutrition/inventory/dispose-expired')
            .set(authHeader(chefUser))
            .send({
                reason: 'Rau lá quá hạn lưu kho 2 ngày, héo úa không dùng chế biến cho trẻ',
                disposalReasonCode: 'expired_shelf_life',
                disposalMethod: 'Biến tính & bàn giao thu gom rác hữu cơ/sinh học',
                witnessName: 'Cô Nguyễn Thị Hoa (Nhân viên Y tế)'
            });

        expect(bulkDisposeRes.status).toBe(200);
        expect(bulkDisposeRes.body.disposedCount).toBe(1);

        const disposedLot = await Inventory.findOne({ tenantId: tenant._id, batchNumber: 'LOT-EXP-01' }).lean();
        expect(disposedLot.status).toBe('disposed');
        expect(disposedLot.quantity).toBe(0);
        expect(disposedLot.disposalWitnessName).toBe('Cô Nguyễn Thị Hoa (Nhân viên Y tế)');

        const safeLot = await Inventory.findOne({ tenantId: tenant._id, batchNumber: 'LOT-SAFE-02' }).lean();
        expect(safeLot.quantity).toBe(8);

        const spoilageTx = await InventoryTransaction.findOne({ tenantId: tenant._id, type: 'spoilage' }).lean();
        expect(spoilageTx).toBeTruthy();
        expect(spoilageTx.witnessName).toBe('Cô Nguyễn Thị Hoa (Nhân viên Y tế)');
        expect(spoilageTx.disposalReasonCode).toBe('expired_shelf_life');
    });

    test('3. Niêm phong lưu mẫu 24h đồng loạt (tự phân biệt Đặc >=100g & Lỏng >=150ml), chặn hủy sớm và hủy đồng loạt sau 24h theo Mẫu số 5 QĐ 1246/QĐ-BYT', async () => {
        const today = getWorkDate();
        const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
            new Date(`${today}T00:00:00Z`).getUTCDay()
        ];

        const [mainDish, soupDish, snackMilk] = await Dish.create([
            { tenantId: tenant._id, name: 'Thịt gà kho nấm hương', category: 'main_course', calories: 220 },
            { tenantId: tenant._id, name: 'Canh bí đỏ nấu tôm', category: 'soup', calories: 85 },
            { tenantId: tenant._id, name: 'Sữa tươi tiệt trùng', category: 'beverage', calories: 110 }
        ]);

        await Menu.create({
            tenantId: tenant._id,
            classroomId: classroom._id,
            className: classroom.name,
            schoolYear: '2026-2027',
            weekNumber: 50,
            startDate: new Date(`${today}T00:00:00Z`),
            endDate: new Date(`${addWorkDays(today, 2)}T00:00:00Z`),
            status: 'published',
            days: [{
                dayOfWeek: weekday,
                lunch: {
                    mainDishes: [{ dishId: mainDish._id, dishName: mainDish.name }],
                    soupDishes: [{ dishId: soupDish._id, dishName: soupDish.name }]
                },
                afternoonSnack: {
                    items: [{ dishId: snackMilk._id, dishName: snackMilk.name }]
                }
            }]
        });

        // Niêm phong đồng loạt cả món đặc, món lỏng & Cơm trắng ăn kèm
        const bulkSampleRes = await request(app)
            .post('/api/nutrition/food-samples/bulk-create')
            .set(authHeader(chefUser))
            .send({
                storageTemperature: 4,
                storageFridge: 'Tủ lưu mẫu chuyên dụng 01',
                witnessName: 'Cô Y tế Lê Thu Thảo',
                servingsCount: 45,
                items: [
                    { mealType: 'lunch', dishName: 'Thịt gà kho nấm hương' },
                    { mealType: 'lunch', dishName: 'Canh bí đỏ nấu tôm' },
                    { mealType: 'lunch', dishName: 'Cơm trắng' },
                    { mealType: 'afternoonSnack', dishName: 'Sữa tươi tiệt trùng' }
                ]
            });

        expect(bulkSampleRes.status).toBe(201);
        expect(bulkSampleRes.body.createdCount).toBe(4);

        const soupSample = bulkSampleRes.body.data.find((s) => s.dishName === 'Canh bí đỏ nấu tôm');
        const mainSample = bulkSampleRes.body.data.find((s) => s.dishName === 'Thịt gà kho nấm hương');
        expect(soupSample.sampleUnit).toBe('ml');
        expect(soupSample.sampleWeightGram).toBeGreaterThanOrEqual(150);
        expect(mainSample.sampleUnit).toBe('g');
        expect(mainSample.sampleWeightGram).toBeGreaterThanOrEqual(100);

        // Chưa đủ 24 giờ -> Hủy đồng loạt phải từ chối (400)
        const earlyBulkDispose = await request(app)
            .post('/api/nutrition/food-samples/bulk-dispose')
            .set(authHeader(chefUser))
            .send({ disposeWitnessName: 'Cô Y tế Lê Thu Thảo' });
        expect(earlyBulkDispose.status).toBe(400);

        // Giả lập 2 mẫu đã quá 50 giờ (cảnh báo overdue >= 48h) và 2 mẫu đã đủ 25 giờ
        await Promise.all([
            FoodSample.updateOne({ _id: soupSample._id }, { $set: { storedAt: new Date(Date.now() - 50 * 3600 * 1000) } }),
            FoodSample.updateOne({ _id: mainSample._id }, { $set: { storedAt: new Date(Date.now() - 25 * 3600 * 1000) } })
        ]);

        const listBeforeDispose = await request(app)
            .get('/api/nutrition/food-samples')
            .set(authHeader(chefUser));
        expect(listBeforeDispose.status).toBe(200);
        expect(listBeforeDispose.body.readyToDisposeCount).toBe(2);
        expect(listBeforeDispose.body.overdueCount).toBe(1);

        // Hủy đồng loạt các mẫu đã đủ >= 24h
        const bulkDisposeSamplesRes = await request(app)
            .post('/api/nutrition/food-samples/bulk-dispose')
            .set(authHeader(chefUser))
            .send({
                disposeWitnessName: 'Cô Y tế Lê Thu Thảo',
                notes: 'Đủ 24 giờ an toàn, hủy mẫu và tiệt trùng hộp'
            });
        expect(bulkDisposeSamplesRes.status).toBe(200);
        expect(bulkDisposeSamplesRes.body.disposedCount).toBe(2);

        const updatedMain = await FoodSample.findById(mainSample._id).lean();
        expect(updatedMain.status).toBe('disposed_normal');
        expect(updatedMain.disposeWitnessName).toBe('Cô Y tế Lê Thu Thảo');
    });
});

