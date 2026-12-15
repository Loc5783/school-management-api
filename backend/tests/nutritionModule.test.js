process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(60000);

const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const createApp = require('../app');
const { generateToken } = require('../src/utils/jwt');

// Models
const User = require('../src/models/zone1_system/User');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const StudentAttendance = require('../src/models/zone3_school/StudentAttendance');
const Dish = require('../src/models/zone5_nutrition/Dish');
const IngredientMaster = require('../src/models/zone5_nutrition/IngredientMaster');
const Inventory = require('../src/models/zone5_nutrition/Inventory');
const InventoryTransaction = require('../src/models/zone5_nutrition/InventoryTransaction');
const InventoryReconciliation = require('../src/models/zone5_nutrition/InventoryReconciliation');
const Supplier = require('../src/models/zone5_nutrition/Supplier');
const Menu = require('../src/models/zone5_nutrition/Menu');
const FoodSample = require('../src/models/zone5_nutrition/FoodSample');
const FoodInspection = require('../src/models/zone5_nutrition/FoodInspection');
const KitchenEquipment = require('../src/models/zone5_nutrition/KitchenEquipment');
const KitchenStaff = require('../src/models/zone5_nutrition/KitchenStaff');
const FeeSchedule = require('../src/models/zone4_finance/FeeSchedule');
const KitchenRequest = require('../src/models/zone5_nutrition/KitchenRequest');
const TuitionFee = require('../src/models/zone4_finance/TuitionFee');
const Payment = require('../src/models/zone4_finance/Payment');
const Notification = require('../src/models/zone1_system/Notification');
const { getWorkDate, addWorkDays, DEFAULT_SCHOOL_TIMEZONE } = require('../src/utils/dateHelpers');

const app = createApp();

let mongoServer;
let adminUser;
let chefUser;
let teacherUser;
let classroom1;
let classroom2;
let studentAllergic;

const authHeader = (user) => ({ Authorization: `Bearer ${generateToken(user)}` });

beforeAll(async () => {
    mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
});

beforeEach(async () => {
    // Xóa dữ liệu cũ
    await Promise.all([
        User.deleteMany({}),
        Classroom.deleteMany({}),
        Student.deleteMany({}),
        StudentAttendance.deleteMany({}),
        Dish.deleteMany({}),
        IngredientMaster.deleteMany({}),
        Inventory.deleteMany({}),
        InventoryTransaction.deleteMany({}),
        InventoryReconciliation.deleteMany({}),
        Supplier.deleteMany({}),
        Menu.deleteMany({}),
        FoodSample.deleteMany({}),
        FoodInspection.deleteMany({}),
        KitchenEquipment.deleteMany({}),
        KitchenStaff.deleteMany({}),
        KitchenRequest.deleteMany({}),
        TuitionFee.deleteMany({}),
        Payment.deleteMany({}),
        Notification.deleteMany({})
    ]);

    // Tạo Users
    adminUser = await User.create({
        username: 'admin_test',
        passwordHash: 'hash',
        role: 'admin',
        profile: { fullName: 'Quản Trị Viên' },
        status: 'active'
    });

    chefUser = await User.create({
        username: 'chef_test',
        passwordHash: 'hash',
        role: 'chef',
        profile: { fullName: 'Bếp Trưởng Nguyễn Văn A' },
        status: 'active'
    });

    teacherUser = await User.create({
        username: 'teacher_test',
        passwordHash: 'hash',
        role: 'teacher',
        profile: { fullName: 'Cô Giáo B' },
        status: 'active'
    });

    // Tạo Lớp học
    classroom1 = await Classroom.create({
        name: 'Lớp Mầm 1',
        ageGroup: '3-4',
        schoolYear: '2025-2026',
        status: 'active'
    });

    classroom2 = await Classroom.create({
        name: 'Lớp Chồi 2',
        ageGroup: '4-5',
        schoolYear: '2025-2026',
        status: 'active'
    });

    // Tạo Học sinh có tiền sử dị ứng và bệnh lý
    studentAllergic = await Student.create({
        studentCode: 'HS-2026-009001',
        fullName: 'Bé Nguyễn Gia Bảo',
        birthDate: new Date('2022-05-10'),
        gender: 'male',
        classroomId: classroom1._id,
        className: classroom1.name,
        allergies: [
            { allergen: 'tôm', severity: 'severe', note: 'Dị ứng sưng phù khi ăn tôm' },
            { allergen: 'đậu phộng', severity: 'moderate' }
        ],
        disease: {
            name: 'Không dung nạp đường lactose / dị ứng sữa bò',
            description: 'Uống sữa bò bị đau bụng'
        },
        status: 'enrolled'
    });
});

describe('Module Quản lý Nhà ăn & Dinh dưỡng (Nutrition & Kitchen)', () => {
    describe('1. Quản lý Món ăn và Nguyên liệu', () => {
        it('Cho phép Bếp trưởng thêm nguyên liệu và món ăn với danh sách dị ứng', async () => {
            const generatedCodeRes = await request(app)
                .post('/api/nutrition/ingredients')
                .set(authHeader(chefUser))
                .send({
                    name: 'Cải thìa',
                    category: 'vegetable',
                    unit: 'kg',
                    minStockAlert: 3
                });

            expect(generatedCodeRes.status).toBe(201);
            expect(generatedCodeRes.body.data.code).toMatch(/^NL_CAI_THIA/);
            // D01: không khai chỉ số nào -> báo đủ 12 chỉ số "chưa khai" (phân biệt với giá trị 0 thật)
            expect(generatedCodeRes.body.undeclaredNutrients).toHaveLength(12);

            const partialRes = await request(app)
                .post('/api/nutrition/ingredients')
                .set(authHeader(chefUser))
                .send({ name: 'Cua đồng tự khai', category: 'seafood', unit: 'kg', caloriesPer100g: 87, proteinPer100g: 12, sodiumMgPer100g: 0 });
            expect(partialRes.status).toBe(201);
            expect(partialRes.body.data.declaredNutrients).toEqual(expect.arrayContaining(['caloriesPer100g', 'proteinPer100g', 'sodiumMgPer100g']));
            expect(partialRes.body.undeclaredNutrients).toHaveLength(9);
            expect(partialRes.body.data.allergens).toContain('crustacean');

            const updateIngredientRes = await request(app)
                .put(`/api/nutrition/ingredients/${generatedCodeRes.body.data._id}`)
                .set(authHeader(chefUser))
                .send({ name: 'Cải thìa hữu cơ', minStockAlert: 4 });
            expect(updateIngredientRes.status).toBe(200);
            expect(updateIngredientRes.body.data.name).toBe('Cải thìa hữu cơ');

            const deleteIngredientRes = await request(app)
                .delete(`/api/nutrition/ingredients/${generatedCodeRes.body.data._id}`)
                .set(authHeader(chefUser));
            expect(deleteIngredientRes.status).toBe(200);
            expect(deleteIngredientRes.body.action).toBe('deleted');

            // Thêm nguyên liệu
            const ingRes = await request(app)
                .post('/api/nutrition/ingredients')
                .set(authHeader(chefUser))
                .send({
                    name: 'Tôm sú tươi',
                    code: 'NL_TOM_SU',
                    category: 'seafood',
                    unit: 'kg',
                    standardPrice: 220000,
                    minStockAlert: 5,
                    allergens: ['seafood', 'tôm']
                });

            expect(ingRes.status).toBe(201);
            expect(ingRes.body.data.code).toBe('NL_TOM_SU');

            // Thêm món ăn
            const dishRes = await request(app)
                .post('/api/nutrition/dishes')
                .set(authHeader(chefUser))
                .send({
                    name: 'Canh bí đỏ nấu tôm sú',
                    category: 'soup',
                    calories: 145,
                    protein: 12,
                    allergens: ['tôm', 'seafood'],
                    ingredients: [{
                        ingredientId: ingRes.body.data._id,
                        ingredientName: 'Tôm sú tươi',
                        quantity: 0.05,
                        unit: 'kg'
                    }]
                });

            expect(dishRes.status).toBe(201);
            expect(dishRes.body.data.name).toBe('Canh bí đỏ nấu tôm sú');
            expect(dishRes.body.data.allergens).toContain('crustacean');

            const updateDishRes = await request(app)
                .put(`/api/nutrition/dishes/${dishRes.body.data._id}`)
                .set(authHeader(chefUser))
                .send({ name: 'Canh bí đỏ tôm sú', calories: 150, allergens: ['crustacean'] });
            expect(updateDishRes.status).toBe(200);
            expect(updateDishRes.body.data.calories).toBe(150);

            // D04: 2500 Kcal với Đạm 5 / Béo 1 / Bột 2 (ước tính 37 Kcal) phải bị chặn dù ước tính < 40 Kcal
            const implausible = await request(app)
                .post('/api/nutrition/dishes')
                .set(authHeader(chefUser))
                .send({ name: 'Món nhập sai năng lượng', category: 'soup', servingSizeGram: 100, calories: 2500, protein: 5, fat: 1, carbs: 2 });
            expect(implausible.status).toBe(422);
            const plausibleLow = await request(app)
                .post('/api/nutrition/dishes')
                .set(authHeader(chefUser))
                .send({ name: 'Canh rau ít năng lượng', category: 'soup', servingSizeGram: 100, calories: 40, protein: 5, fat: 1, carbs: 2 });
            expect(plausibleLow.status).toBe(201);

            // D05: nhóm tuổi gửi dạng chuỗi '2-3' chỉ là lưu ý (không bị coi là "mọi lứa tuổi")
            const grape23 = await request(app)
                .post('/api/nutrition/dishes')
                .set(authHeader(chefUser))
                .send({ name: 'Nho nguyên quả tráng miệng', category: 'dessert', calories: 40, ageGroup: '2-3' });
            expect(grape23.status).toBe(201);
            expect(grape23.body.ageSafetyWarnings.join(' ')).toMatch(/2-3 tuổi/);
            const grape12 = await request(app)
                .post('/api/nutrition/dishes')
                .set(authHeader(chefUser))
                .send({ name: 'Nho nguyên quả cho nhà trẻ', category: 'dessert', calories: 40, ageGroup: ['1-2'] });
            expect(grape12.status).toBe(422);
            expect(grape12.body.message).toMatch(/1-2 tuổi/);

            const deleteDishRes = await request(app)
                .delete(`/api/nutrition/dishes/${dishRes.body.data._id}`)
                .set(authHeader(chefUser));
            expect(deleteDishRes.status).toBe(200);
            expect(deleteDishRes.body.action).toBe('deleted');
        });
    });

    describe('2. Quản lý Thực đơn tuần theo lớp & Cảnh báo Dị ứng / Bệnh lý', () => {
        it('Không cho lưu thực đơn chung có món chứa dị nguyên của học sinh đang theo học trong lớp', async () => {
            // Thêm món ăn có tôm
            const tomDish = await Dish.create({
                name: 'Tôm rim thịt',
                category: 'main_course',
                calories: 210,
                allergens: ['tôm', 'seafood']
            });

            // Thêm thực đơn tuần cho Lớp Mầm 1 (có bé Gia Bảo dị ứng tôm)
            const menuRes = await request(app)
                .post('/api/nutrition/menus')
                .set(authHeader(chefUser))
                .send({
                    classroomId: classroom1._id,
                    startDate: '2026-09-07',
                    dietaryType: 'standard',
                    days: [{
                        dayOfWeek: 'monday',
                        lunch: {
                            mainDish: { dishId: tomDish._id, dishName: 'Tôm rim thịt' }
                        }
                    }]
                });

            expect(menuRes.status).toBe(422);
            expect(menuRes.body.code).toBe('CLASSROOM_ALLERGEN_CONFLICT');
            expect(menuRes.body.message).toMatch(/Không thể lưu thực đơn chung/i);
            expect(menuRes.body.conflicts).toEqual(expect.arrayContaining([
                expect.objectContaining({
                    studentName: 'Bé Nguyễn Gia Bảo',
                    allergenCode: 'crustacean',
                    dishName: 'Tôm rim thịt'
                })
            ]));
            expect(await Menu.countDocuments({ classroomId: classroom1._id, weekNumber: 37 })).toBe(0);

            const deactivateDishRes = await request(app)
                .delete(`/api/nutrition/dishes/${tomDish._id}`)
                .set(authHeader(chefUser));
            expect(deactivateDishRes.status).toBe(200);
            expect(deactivateDishRes.body.action).toBe('deleted');
        });

        it('Lưu được nhiều món trong mỗi bữa và trả về lưu ý dinh dưỡng của lớp cho bếp', async () => {
            const [chao, suaChua, com, thit, canh] = await Dish.create([
                { name: 'Cháo thịt bằm', category: 'main_course', calories: 180 },
                { name: 'Sữa chua', category: 'snack', calories: 80 },
                { name: 'Cơm trắng', category: 'main_course', calories: 160 },
                { name: 'Thịt kho', category: 'main_course', calories: 190 },
                { name: 'Canh rau ngót', category: 'soup', calories: 45 }
            ]);

            const alertsRes = await request(app)
                .get(`/api/nutrition/classrooms/${classroom1._id}/dietary-alerts`)
                .set(authHeader(chefUser));

            expect(alertsRes.status).toBe(200);
            expect(alertsRes.body.data).toEqual(expect.arrayContaining([
                expect.objectContaining({ studentName: 'Bé Nguyễn Gia Bảo' })
            ]));

            const menuRes = await request(app)
                .post('/api/nutrition/menus')
                .set(authHeader(chefUser))
                .send({
                    classroomId: classroom1._id,
                    startDate: '2026-09-14',
                    days: [{
                        dayOfWeek: 'monday',
                        breakfast: { items: [{ dishId: chao._id }, { dishId: suaChua._id }] },
                        lunch: {
                            mainDishes: [{ dishId: com._id }, { dishId: thit._id }],
                            soupDishes: [{ dishId: canh._id }]
                        },
                        afternoonSnack: { items: [{ dishId: suaChua._id }] }
                    }]
                });

            expect(menuRes.status).toBe(201);
            expect(menuRes.body.data.days[0].breakfast.items).toHaveLength(2);
            expect(menuRes.body.data.days[0].lunch.mainDishes).toHaveLength(2);
            expect(menuRes.body.data.days[0].totalCalories).toBe(735);
        });

        it('Cho phép clone thực đơn sang lớp khác hoặc tuần khác', async () => {
            const sourceMenu = await Menu.create({
                classroomId: classroom1._id,
                className: classroom1.name,
                schoolYear: '2025-2026',
                weekNumber: 38,
                startDate: new Date('2026-09-14'),
                endDate: new Date('2026-09-19'),
                days: [{ dayOfWeek: 'monday', lunch: { mainDish: { dishName: 'Thịt heo kho trứng' } } }],
                status: 'published'
            });

            const cloneRes = await request(app)
                .post('/api/nutrition/menus/clone')
                .set(authHeader(chefUser))
                .send({
                    sourceMenuId: sourceMenu._id,
                    targetClassroomId: classroom2._id,
                    targetWeekNumber: 38,
                    targetStartDate: '2026-09-14',
                    targetEndDate: '2026-09-19'
                });

            expect(cloneRes.status).toBe(201);
            expect(cloneRes.body.data.className).toBe('Lớp Chồi 2');
            expect(cloneRes.body.data.status).toBe('draft');
        });

        it('giới hạn thực đơn và dữ liệu dị ứng theo lớp của phụ huynh, giáo viên', async () => {
            const parentUser = await User.create({
                username: 'parent_nutrition_test',
                passwordHash: 'hash',
                role: 'parent',
                profile: { fullName: 'Phụ huynh Bảo' },
                parentInfo: { studentIds: [studentAllergic._id] },
                status: 'active'
            });
            classroom1.teachers = [{ teacherId: teacherUser._id, teacherName: 'Cô Giáo B', role: 'homeroom' }];
            await classroom1.save();

            const visibleMenu = await Menu.create({
                classroomId: classroom1._id,
                className: classroom1.name,
                schoolYear: '2026-2027',
                weekNumber: 37,
                startDate: new Date('2026-09-07'),
                endDate: new Date('2026-09-11'),
                status: 'published',
                medicalNotes: 'Chỉ dùng nội bộ bếp',
                allergensExcluded: ['milk'],
                allergyWarnings: [{ studentId: studentAllergic._id, studentName: studentAllergic.fullName, allergenMatched: 'tôm' }]
            });
            await Menu.create({
                classroomId: classroom2._id,
                className: classroom2.name,
                schoolYear: '2026-2027',
                weekNumber: 37,
                startDate: new Date('2026-09-07'),
                endDate: new Date('2026-09-11'),
                status: 'published'
            });
            await Menu.create({
                classroomId: classroom1._id,
                className: classroom1.name,
                schoolYear: '2026-2027',
                weekNumber: 38,
                startDate: new Date('2026-09-14'),
                endDate: new Date('2026-09-18'),
                status: 'draft'
            });

            const parentMenus = await request(app)
                .get('/api/nutrition/menus')
                .set(authHeader(parentUser))
                .expect(200);
            expect(parentMenus.body.data).toHaveLength(1);
            expect(parentMenus.body.data[0]._id).toBe(visibleMenu._id.toString());
            expect(parentMenus.body.data[0]).not.toHaveProperty('allergyWarnings');
            expect(parentMenus.body.data[0]).not.toHaveProperty('medicalNotes');
            expect(parentMenus.body.data[0]).not.toHaveProperty('allergensExcluded');

            await request(app)
                .get(`/api/nutrition/menus?classroomId=${classroom2._id}`)
                .set(authHeader(parentUser))
                .expect(403);
            await request(app)
                .get(`/api/nutrition/menus/${visibleMenu._id}`)
                .set(authHeader(parentUser))
                .expect(200);
            await request(app)
                .get(`/api/nutrition/classrooms/${classroom2._id}/dietary-alerts`)
                .set(authHeader(teacherUser))
                .expect(403);
            await request(app)
                .post('/api/nutrition/menus/check-allergies')
                .set(authHeader(teacherUser))
                .send({ classroomId: classroom2._id, days: [] })
                .expect(403);
            await request(app)
                .get('/api/nutrition/menus/not-an-object-id')
                .set(authHeader(parentUser))
                .expect(400);
        });

        it('chỉ công bố thực đơn qua quy trình gửi duyệt, duyệt và khóa bản công bố', async () => {
            // 5 lượt món/ngày x 180 Kcal = 900 Kcal: đạt định mức năng lượng, chỉ còn lưu ý lặp món
            const dish = await Dish.create({ name: 'Món kiểm thử quy trình', category: 'main_course', calories: 180 });
            const makeItems = () => ({ items: [{ dishId: dish._id }] });
            const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map((dayOfWeek) => ({
                dayOfWeek,
                breakfast: makeItems(),
                morningSnack: makeItems(),
                lunch: { mainDishes: [{ dishId: dish._id }], soupDishes: [{ dishId: dish._id }] },
                afternoonSnack: makeItems()
            }));
            const menuResponse = await request(app)
                .post('/api/nutrition/menus')
                .set(authHeader(chefUser))
                .send({ classroomId: classroom1._id, startDate: '2026-09-07', days })
                .expect(201);
            const menuId = menuResponse.body.data._id;

            await request(app)
                .put(`/api/nutrition/menus/${menuId}`)
                .set(authHeader(chefUser))
                .send({ status: 'published' })
                .expect(400);

            const submitted = await request(app)
                .post(`/api/nutrition/menus/${menuId}/submit`)
                .set(authHeader(chefUser))
                .send({ note: 'Đã hoàn thiện thực đơn tuần' })
                .expect(200);
            expect(submitted.body.data.status).toBe('pending_approval');

            // Thực đơn lặp cùng món chính cả 5 ngày -> có lưu ý dinh dưỡng: duyệt không giải trình bị chặn
            const noJustification = await request(app)
                .post(`/api/nutrition/menus/${menuId}/approve`)
                .set(authHeader(adminUser))
                .send({ note: '' })
                .expect(422);
            expect(noJustification.body.code).toBe('MENU_NUTRITION_JUSTIFICATION_REQUIRED');
            expect(noJustification.body.nutritionReviewWarnings.some((w) => /lặp 5 lần/.test(w))).toBe(true);

            const approved = await request(app)
                .post(`/api/nutrition/menus/${menuId}/approve`)
                .set(authHeader(adminUser))
                .send({ note: 'Đạt yêu cầu dinh dưỡng' })
                .expect(200);
            expect(approved.body.data.status).toBe('published');
            expect(approved.body.data.auditTrail.map((entry) => entry.action))
                .toEqual(expect.arrayContaining(['created', 'submitted', 'approved']));

            await request(app)
                .put(`/api/nutrition/menus/${menuId}`)
                .set(authHeader(chefUser))
                .send({ medicalNotes: 'Không được ghi đè' })
                .expect(409);
        });
    });

    describe('3. Quản lý Nhà cung cấp và Kho thực phẩm', () => {
        it('Nhập kho nguyên liệu và xuất kho theo đúng quy trình FEFO', async () => {
            // Tạo nhà cung cấp
            const supRes = await request(app)
                .post('/api/nutrition/suppliers')
                .set(authHeader(chefUser))
                .send({
                    name: 'Công ty Thực Phẩm Sạch VinEco',
                    code: 'NCC_VINECO',
                    phone: '0901234567',
                    categories: ['vegetable', 'fruit'],
                    foodSafetyCert: {
                        certNumber: 'VSATTP-HN-2026-888',
                        isValid: true
                    }
                });

            expect(supRes.status).toBe(201);

            // Tạo nguyên liệu
            const ing = await IngredientMaster.create({
                name: 'Rau cải ngọt hữu cơ',
                code: 'NL_CAI_NGOT',
                category: 'vegetable',
                unit: 'kg',
                standardPrice: 25000,
                minStockAlert: 10
            });

            const futureExpiry = addWorkDays(getWorkDate(new Date()), 30);
            const invalidImportRes = await request(app)
                .post('/api/nutrition/inventory/import')
                .set(authHeader(chefUser))
                .send({
                    ingredientId: ing._id,
                    quantity: -1,
                    costPerUnit: 24000,
                    expiryDate: futureExpiry,
                    supplierName: supRes.body.data.name
                });

            expect(invalidImportRes.status).toBe(400);
            expect(invalidImportRes.body.message).toMatch(/lớn hơn 0/);

            // Nhập kho
            const importRes = await request(app)
                .post('/api/nutrition/inventory/import')
                .set(authHeader(chefUser))
                .send({
                    ingredientId: ing._id,
                    quantity: 20,
                    costPerUnit: 24000,
                    expiryDate: futureExpiry,
                    supplierId: supRes.body.data._id,
                    supplierName: supRes.body.data.name,
                    storageLocation: 'Kho lạnh 01'
                });

            expect(importRes.status).toBe(201);
            expect(importRes.body.data.quantity).toBe(20);
            expect(importRes.body.data.batchNumber).toMatch(/^LOT-/);

            // Xuất kho cho lớp nấu ăn
            const exportRes = await request(app)
                .post('/api/nutrition/inventory/export')
                .set(authHeader(chefUser))
                .send({
                    ingredientId: ing._id,
                    quantity: 5,
                    classroomId: classroom1._id,
                    className: classroom1.name,
                    mealDate: '2026-09-05',
                    mealType: 'lunch',
                    reason: 'Nấu canh trưa Lớp Mầm 1'
                });

            expect(exportRes.status).toBe(200);
            expect(exportRes.body.data.quantity).toBe(5);

            // Kiểm tra tồn kho còn lại: 20 - 5 = 15
            const invListRes = await request(app)
                .get('/api/nutrition/inventory')
                .set(authHeader(chefUser));

            const lot = invListRes.body.data.find(i => i.batchNumber === importRes.body.data.batchNumber);
            expect(lot.quantity).toBe(15);

            const returnRes = await request(app)
                .post(`/api/nutrition/inventory/${lot._id}/return`)
                .set(authHeader(chefUser))
                .send({
                    quantity: 2,
                    rawAndSafe: true,
                    sourceExportTransactionId: exportRes.body.data._id,
                    reason: 'Nguyên liệu chưa sơ chế còn nguyên trạng'
                });
            expect(returnRes.status).toBe(200);
            expect(returnRes.body.data.quantity).toBe(17);
            expect(returnRes.body.transaction.sourceExportTransactionId).toBe(exportRes.body.data._id);
            expect(exportRes.body.data.lotAllocations).toHaveLength(1);

            await request(app)
                .post(`/api/nutrition/inventory/${lot._id}/return`)
                .set(authHeader(chefUser))
                .send({ quantity: 4, rawAndSafe: true, sourceExportTransactionId: exportRes.body.data._id })
                .expect(422);

            const reconcileRes = await request(app)
                .post(`/api/nutrition/inventory/${lot._id}/reconcile`)
                .set(authHeader(adminUser))
                .send({ actualQuantity: 16, notes: 'Hao hụt khi cân thực tế' });
            expect(reconcileRes.status).toBe(200);
            expect(reconcileRes.body.data.difference).toBe(-1);

            const expiredLot = await Inventory.create({
                ingredientId: ing._id,
                ingredientName: ing.name,
                batchNumber: 'LOT_EXPIRED_TEST',
                quantity: 3,
                unit: 'kg',
                costPerUnit: 24000,
                expiryDate: new Date('2020-01-01'),
                status: 'expired'
            });
            const disposeRes = await request(app)
                .post(`/api/nutrition/inventory/${expiredLot._id}/dispose`)
                .set(authHeader(chefUser))
                .send({ reason: 'Hết hạn sử dụng' });
            expect(disposeRes.status).toBe(200);
            expect(disposeRes.body.data.status).toBe('disposed');
            expect(disposeRes.body.data.quantity).toBe(0);

            // Đang còn tồn kho khả dụng (16kg) -> chặn 409 không cho ngừng nguyên liệu
            const blockedWhileInStockRes = await request(app)
                .delete(`/api/nutrition/ingredients/${ing._id}`)
                .set(authHeader(chefUser));
            expect(blockedWhileInStockRes.status).toBe(409);

            // Sau khi xuất hết phần tồn khả dụng còn lại -> cho phép ngừng sử dụng (deactivated) bảo toàn lịch sử lô
            const exportRemainingRes = await request(app)
                .post('/api/nutrition/inventory/export')
                .set(authHeader(chefUser))
                .send({ ingredientId: ing._id, quantity: 16, reason: 'Xuất hết tồn kho trước khi ngừng mã nguyên liệu' });
            expect(exportRemainingRes.status).toBe(200);

            const deactivateIngredientRes = await request(app)
                .delete(`/api/nutrition/ingredients/${ing._id}`)
                .set(authHeader(chefUser));
            expect(deactivateIngredientRes.status).toBe(200);
            expect(deactivateIngredientRes.body.action).toBe('deactivated');
        });

        it('không cho xuất vượt tồn khi hai yêu cầu xuất chạy đồng thời và lưu vết lô FEFO', async () => {
            const today = new Date(`${getWorkDate(new Date())}T00:00:00.000Z`);
            const olderExpiry = new Date(today); olderExpiry.setUTCDate(olderExpiry.getUTCDate() + 1);
            const newerExpiry = new Date(today); newerExpiry.setUTCDate(newerExpiry.getUTCDate() + 3);
            const ingredient = await IngredientMaster.create({
                name: 'Bí đỏ kiểm thử đồng thời', code: 'NL_BI_DO_CONCURRENT', category: 'vegetable', unit: 'kg'
            });
            const [olderLot, newerLot] = await Inventory.create([
                {
                    ingredientId: ingredient._id, ingredientName: ingredient.name, batchNumber: 'LOT-FEFO-OLD',
                    quantity: 4, unit: 'kg', costPerUnit: 10000, expiryDate: olderExpiry, status: 'available'
                },
                {
                    ingredientId: ingredient._id, ingredientName: ingredient.name, batchNumber: 'LOT-FEFO-NEW',
                    quantity: 6, unit: 'kg', costPerUnit: 12000, expiryDate: newerExpiry, status: 'available'
                }
            ]);
            const payload = { ingredientId: ingredient._id, quantity: 7, mealType: 'lunch' };
            const responses = await Promise.all([
                request(app).post('/api/nutrition/inventory/export').set(authHeader(chefUser)).send(payload),
                request(app).post('/api/nutrition/inventory/export').set(authHeader(chefUser)).send(payload)
            ]);
            expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
            const successfulExport = responses.find((response) => response.status === 200).body.data;
            expect(successfulExport.lotAllocations.map((allocation) => allocation.batchNumber))
                .toEqual([olderLot.batchNumber, newerLot.batchNumber]);
            expect(successfulExport.lotAllocations.map((allocation) => allocation.quantity)).toEqual([4, 3]);
            const remaining = await Inventory.find({ ingredientId: ingredient._id });
            expect(remaining.reduce((sum, lot) => sum + lot.quantity, 0)).toBe(3);
            expect(await InventoryTransaction.countDocuments({ ingredientId: ingredient._id, type: 'export' })).toBe(1);
        });

        it('ghi nhận thanh toán nguyên tử, chống thu dư và idempotent khi request được gửi lại', async () => {
            const invoice = await TuitionFee.create({
                studentId: studentAllergic._id, studentName: studentAllergic.fullName,
                classroomId: classroom1._id, className: classroom1.name, period: '09-2026',
                tuitionBase: 100000, totalAmount: 100000, dueDate: new Date('2026-09-30')
            });
            const sameRequest = {
                invoiceId: invoice._id, amount: 60000, method: 'bank_transfer', txnRef: 'BANK-TEST-001'
            };
            const [first, retry] = await Promise.all([
                request(app).post('/api/finance/payment').set(authHeader(adminUser)).set('Idempotency-Key', 'payment-retry-001').send(sameRequest),
                request(app).post('/api/finance/payment').set(authHeader(adminUser)).set('Idempotency-Key', 'payment-retry-001').send(sameRequest)
            ]);
            expect([first.status, retry.status].sort()).toEqual([200, 201]);
            expect(await Payment.countDocuments({ invoiceId: invoice._id })).toBe(1);
            expect((await TuitionFee.findById(invoice._id)).paidAmount).toBe(60000);

            await request(app)
                .post('/api/finance/payment')
                .set(authHeader(adminUser))
                .set('Idempotency-Key', 'payment-overpay-001')
                .send({ invoiceId: invoice._id, amount: 50000, method: 'cash' })
                .expect(422);
            expect((await TuitionFee.findById(invoice._id)).paidAmount).toBe(60000);
        });
    });

    describe('4. An toàn thực phẩm: Lưu mẫu 24h & Kiểm thực 3 bước', () => {
        const prepareCurrentLunch = async () => {
            const today = getWorkDate();
            const dayOfWeek = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date(`${today}T00:00:00Z`).getUTCDay()];
            const dish = await Dish.create({ name: 'Thịt bò xào rau củ', category: 'main_course' });
            await StudentAttendance.create({ studentId: studentAllergic._id, studentName: studentAllergic.fullName,
                classroomId: classroom1._id, className: classroom1.name, attendDate: new Date(today), attendanceDateKey: today,
                status: 'present', recordedBy: chefUser._id, recordedByName: chefUser.profile.fullName });
            await Menu.create({ classroomId: classroom1._id, className: classroom1.name, schoolYear: '2025-2026',
                weekNumber: 1, startDate: new Date(`${today}T00:00:00Z`), endDate: new Date(`${addWorkDays(today, 1)}T00:00:00Z`),
                days: [{ dayOfWeek, lunch: { mainDishes: [{ dishId: dish._id, dishName: dish.name }] } }], status: 'published' });
            return { today, dish };
        };

        it('Lưu mẫu thức ăn 24h và ghi nhận hủy an toàn sau 24h', async () => {
            const { today } = await prepareCurrentLunch();
            const sampleRes = await request(app)
                .post('/api/nutrition/food-samples')
                .set(authHeader(chefUser))
                .send({
                    sampleCode: `MAU-${today.replaceAll('-', '')}-LUNCH-01`,
                    mealDate: today,
                    mealType: 'lunch',
                    dishName: 'Thịt bò xào rau củ',
                    sampleWeightGram: 120,
                    storageTemperature: 4,
                    storageFridge: 'Tủ lưu mẫu chuyên dụng 01'
                });

            expect(sampleRes.status).toBe(201);
            expect(sampleRes.body.data.sampleCode).toBe(`MAU-${today.replaceAll('-', '')}-LUNCH-01`);
            expect(sampleRes.body.data.status).toBe('stored');

            await request(app).put(`/api/nutrition/food-samples/${sampleRes.body.data._id}/dispose`)
                .set(authHeader(chefUser)).send({ status: 'disposed_normal' }).expect(409);
            await FoodSample.updateOne({ _id: sampleRes.body.data._id }, { $set: { storedAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } });
            // Mô phỏng mẫu đã lưu quá 24 giờ để kiểm tra quyền hủy.
            const disposeRes = await request(app)
                .put(`/api/nutrition/food-samples/${sampleRes.body.data._id}/dispose`)
                .set(authHeader(chefUser))
                .send({
                    status: 'disposed_normal',
                    notes: 'Hết 24h, mẫu bình thường không có dấu hiệu hư hỏng'
                });

            expect(disposeRes.status).toBe(200);
            expect(disposeRes.body.data.status).toBe('disposed_normal');
        });

        it('Ghi nhận kiểm thực tuần tự và chặn API cũ', async () => {
            const { today, dish } = await prepareCurrentLunch();
            await request(app)
                .post('/api/nutrition/food-inspections')
                .set(authHeader(chefUser))
                .send({ mealDate: today, mealType: 'lunch' }).expect(410);
            await FoodSample.create({ sampleCode: `MAU-${today.replaceAll('-', '')}-LUNCH-02`, mealDate: new Date(today),
                mealType: 'lunch', dishName: dish.name, sampleWeightGram: 120, storageTemperature: 4,
                storedBy: chefUser._id, storedByName: chefUser.profile.fullName });
            const base = `/api/nutrition/safety/lunch/steps/`;
            const step = (number, checks) => request(app).put(`${base}${number}`).set(authHeader(chefUser)).send({ date: today, checks });
            await step(1, { sourceVerified: true, packagingPassed: true, sensoryPassed: true }).expect(200);
            await step(2, { kitchenHygiene: true, equipmentHygiene: true, staffHygiene: true, rawCookedSeparated: true, cookingVerified: true }).expect(200);
            const inspectRes = await step(3, { sensoryPassed: true, utensilsHygiene: true }).expect(200);
            expect(inspectRes.body.data.stage).toBe('ready');
        });
    });

    describe('5. Thiết bị nhà bếp chung & Nhân viên bếp', () => {
        it('Quản lý thiết bị bếp và ghi nhận bảo dưỡng sửa chữa', async () => {
            const eqRes = await request(app)
                .post('/api/nutrition/equipment')
                .set(authHeader(chefUser))
                .send({
                    name: 'Tủ hấp cơm công nghiệp 24 khay',
                    code: 'TB_TU_COM_01',
                    category: 'cooking',
                    condition: 'good'
                });

            expect(eqRes.status).toBe(201);

            // Ghi nhận bảo trì
            const maintRes = await request(app)
                .post(`/api/nutrition/equipment/${eqRes.body.data._id}/maintenance`)
                .set(authHeader(chefUser))
                .send({
                    description: 'Thay roong cửa và kiểm tra van áp suất',
                    cost: 350000,
                    technician: 'Kỹ thuật viên điện lạnh Minh Phát',
                    newCondition: 'good'
                });

            expect(maintRes.status).toBe(200);
            expect(maintRes.body.data.maintenanceLogs.length).toBe(1);

            // K07: không nhập ngày mới thì KHÔNG tự dời lịch; nhập ngày mới thì nhật ký ghi rõ hạn cũ -> mới
            const firstNext = '2026-12-10';
            await KitchenEquipment.updateOne({ _id: eqRes.body.data._id }, { $set: { nextMaintenanceDate: new Date(firstNext) } });
            const keepRes = await request(app)
                .post(`/api/nutrition/equipment/${eqRes.body.data._id}/maintenance`)
                .set(authHeader(chefUser))
                .send({ description: 'Vệ sinh định kỳ' });
            expect(keepRes.status).toBe(200);
            expect(new Date(keepRes.body.data.nextMaintenanceDate).toISOString().slice(0, 10)).toBe(firstNext);
            const moveRes = await request(app)
                .post(`/api/nutrition/equipment/${eqRes.body.data._id}/maintenance`)
                .set(authHeader(chefUser))
                .send({ description: 'Bảo dưỡng quý', nextMaintenanceDate: '2027-03-12' });
            const lastLog = moveRes.body.data.maintenanceLogs.at(-1);
            expect(new Date(lastLog.previousNextMaintenanceDate).toISOString().slice(0, 10)).toBe(firstNext);
            expect(new Date(lastLog.nextMaintenanceDate).toISOString().slice(0, 10)).toBe('2027-03-12');
        });

        it('Quản lý nhân viên bếp kèm hạn chứng chỉ VSATTP và khám sức khỏe', async () => {
            // Hồ sơ thiếu ngày hết hạn KHÔNG được coi là đạt: máy chủ từ chối thay vì mặc định "đủ điều kiện".
            const incompleteRes = await request(app)
                .post('/api/nutrition/staff')
                .set(authHeader(chefUser))
                .send({
                    fullName: 'Hồ sơ thiếu',
                    staffCode: 'NV_BEP_000',
                    position: 'prep_cook',
                    foodSafetyCert: { certNumber: 'CERT-2026-000', isValid: true }
                });
            expect(incompleteRes.status).toBe(422);

            const staffRes = await request(app)
                .post('/api/nutrition/staff')
                .set(authHeader(chefUser))
                .send({
                    fullName: 'Lê Thị Thu',
                    staffCode: 'NV_BEP_001',
                    phone: '0987654321',
                    position: 'prep_cook',
                    foodSafetyCert: {
                        certNumber: 'CERT-2026-999',
                        expiryDate: new Date(Date.now() + 365 * 86400000).toISOString(),
                        isValid: false
                    },
                    healthCheck: {
                        result: 'Đạt sức khỏe loại 1',
                        hospital: 'Bệnh viện Quận 1',
                        checkDate: new Date(Date.now() - 10 * 86400000).toISOString(),
                        expiryDate: new Date(Date.now() + 355 * 86400000).toISOString()
                    }
                });

            expect(staffRes.status).toBe(201);
            expect(staffRes.body.data.staffCode).toBe('NV_BEP_001');
            // Hiệu lực do máy chủ tính, bỏ qua isValid client gửi lên
            expect(staffRes.body.data.foodSafetyCert.isValid).toBe(true);
            expect(staffRes.body.data.compliance.isEligibleForDirectFoodHandling).toBe(true);
        });
    });

    describe('6. Tài chính nhà ăn & Đề xuất mua sắm', () => {
        it('Tính toán báo cáo chi phí suất ăn dựa trên số học sinh có mặt thực tế từ điểm danh', async () => {
            const dateKey = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);

            // Giả lập điểm danh 20 học sinh có mặt hôm nay
            await StudentAttendance.create({
                studentId: studentAllergic._id,
                studentName: studentAllergic.fullName,
                classroomId: classroom1._id,
                className: classroom1.name,
                attendDate: new Date(),
                attendanceDateKey: dateKey,
                status: 'present',
                recordedBy: adminUser._id,
                recordedByName: 'Quản trị viên'
            });

            const chefFinRes = await request(app)
                .get(`/api/nutrition/financials/daily?date=${new Date().toISOString()}`)
                .set(authHeader(chefUser));

            expect(chefFinRes.status).toBe(403);

            // Chưa cấu hình tiền ăn trong Biểu phí: không tự bịa định mức 35.000đ
            const noFeeRes = await request(app)
                .get(`/api/nutrition/financials/daily?date=${new Date().toISOString()}`)
                .set(authHeader(adminUser));
            expect(noFeeRes.status).toBe(200);
            expect(noFeeRes.body.data.mealRateSource).toBe('not_configured');
            expect(noFeeRes.body.data.totalMealRevenueBudget).toBe(0);

            // Biểu phí toàn trường: tiền ăn 770.000đ/tháng = 35.000đ/ngày (22 ngày)
            await FeeSchedule.create({
                period: `${dateKey.slice(5, 7)}-${dateKey.slice(0, 4)}`,
                classroomId: null,
                tuitionBase: 0,
                mealFee: 770000,
                dueDate: new Date()
            });

            const finRes = await request(app)
                .get(`/api/nutrition/financials/daily?date=${new Date().toISOString()}`)
                .set(authHeader(adminUser));

            expect(finRes.status).toBe(200);
            expect(finRes.body.data.totalStudentsPresent).toBe(1);
            expect(finRes.body.data.mealRateSource).toBe('fee_schedule');
            expect(finRes.body.data.standardMealRatePerStudent).toBe(35000);
            expect(finRes.body.data.totalMealRevenueBudget).toBe(35000);
            expect(finRes.body.data).toHaveProperty('budgetUtilizationPercent');
            expect(finRes.body.data).toHaveProperty('recentExpenseTransactions');
        });

        it('Tạo đề xuất mua sắm cho nhà bếp và Ban giám hiệu duyệt', async () => {
            const reqRes = await request(app)
                .post('/api/nutrition/requests')
                .set(authHeader(chefUser))
                .send({
                    requestCode: 'YC-20260905-01',
                    requestType: 'ingredient_purchase',
                    title: 'Mua thực phẩm tươi sống tuần 37',
                    items: [
                        { name: 'Thịt nạc heo', quantity: 20, unit: 'kg', estimatedCost: 2000000 }
                    ],
                    priority: 'high'
                });

            expect(reqRes.status).toBe(201);
            expect(reqRes.body.data.totalEstimatedCost).toBe(2000000);

            // Duyệt đề xuất
            const approveRes = await request(app)
                .put(`/api/nutrition/requests/${reqRes.body.data._id}/approve`)
                .set(authHeader(adminUser))
                .send({
                    status: 'approved',
                    approvalNotes: 'Đồng ý cho xuất quỹ bếp mua thực phẩm'
                });

            expect(approveRes.status).toBe(200);
            expect(approveRes.body.data.status).toBe('approved');
        });
    });

    describe('7. Quy trình lập thực đơn trước 1 tuần, Tổng phụ trách duyệt gửi thông báo & Lưu mẫu QĐ 1246/BYT', () => {
        it('Trưởng/Phó bếp lập đồng loạt trước 1 tuần, Tổng phụ trách phê duyệt và gửi thông báo xuống Bếp, Giáo viên, Phụ huynh', async () => {
            const principalUser = await User.create({
                username: 'principal_test',
                passwordHash: 'hash',
                role: 'principal',
                profile: { fullName: 'Hiệu Trưởng Lê Minh' },
                status: 'active'
            });
            const supervisorUser = await User.create({
                username: 'supervisor_test',
                passwordHash: 'hash',
                role: 'teacher',
                employeeInfo: { position: 'head_teacher' },
                profile: { fullName: 'Tổng Phụ Trách Trần Hà' },
                status: 'active'
            });
            await Promise.all([
                Classroom.updateOne({ _id: classroom1._id }, { $set: { homeroomTeacherId: teacherUser._id } }),
                User.updateOne(
                    { _id: teacherUser._id },
                    { $set: { 'employeeInfo.classroomIds': [classroom1._id] } }
                )
            ]);
            const parentUser = await User.create({
                username: 'parent_test',
                passwordHash: 'hash',
                role: 'parent',
                parentInfo: { studentIds: [studentAllergic._id] },
                profile: { fullName: 'Phụ Huynh Bé Gia Bảo' },
                status: 'active'
            });

            const [chaoGa, suaHat, comThit, canhBi] = await Dish.create([
                { name: 'Cháo gà nấm hương', category: 'main_course', calories: 190 },
                { name: 'Bánh flan yến mạch', category: 'snack', calories: 95 },
                { name: 'Cơm thịt băm hấp', category: 'main_course', calories: 260 },
                { name: 'Canh bí đỏ thịt nạc', category: 'soup', calories: 70 }
            ]);

            const fullDays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map((dayOfWeek) => ({
                dayOfWeek,
                breakfast: { items: [{ dishId: chaoGa._id }] },
                morningSnack: { items: [{ dishId: suaHat._id }] },
                lunch: {
                    mainDishes: [{ dishId: comThit._id }],
                    soupDishes: [{ dishId: canhBi._id }]
                },
                afternoonSnack: { items: [{ dishId: suaHat._id }] }
            }));

            // 1. Trưởng/Phó bếp lập trước thực đơn 1 tuần cho toàn bộ các lớp và gửi trình duyệt ngay
            const bulkRes = await request(app)
                .post('/api/nutrition/menus/bulk-create')
                .set(authHeader(chefUser))
                .send({
                    startDate: '2026-10-05',
                    dietaryType: 'standard',
                    days: fullDays,
                    autoSubmit: true
                });

            expect(bulkRes.status).toBe(201);
            expect(bulkRes.body.data).toHaveLength(2);

            // Kiểm tra Hiệu trưởng & Tổng phụ trách nhận được thông báo trình duyệt
            const submitNotifs = await Notification.find({ type: 'nutrition' }).lean();
            const submitRecipientIds = submitNotifs.map((n) => String(n.recipientId));
            expect(submitRecipientIds).toContain(String(principalUser._id));
            expect(submitRecipientIds).toContain(String(supervisorUser._id));

            const class1Menu = await Menu.findOne({ classroomId: classroom1._id }).lean();
            expect(class1Menu.status).toBe('pending_approval');

            // 2. Giáo viên đứng lớp thông thường KHÔNG được quyền phê duyệt (403)
            await request(app)
                .post(`/api/nutrition/menus/${class1Menu._id}/approve`)
                .set(authHeader(teacherUser))
                .send({})
                .expect(403);

            await Notification.deleteMany({});

            // 3. Tổng phụ trách phê duyệt thành công & hệ thống gửi thông báo xuống Bếp, Giáo viên lớp và Phụ huynh
            const supApproveRes = await request(app)
                .post(`/api/nutrition/menus/${class1Menu._id}/approve`)
                .set(authHeader(supervisorUser))
                .send({ note: 'Đã xem lưu ý lặp món, chấp thuận cho tuần thử nghiệm' });

            expect(supApproveRes.status).toBe(200);
            expect(supApproveRes.body.data.status).toBe('published');

            const approveNotifs = await Notification.find({ type: 'nutrition' }).lean();
            const approvedRecipients = approveNotifs.map((n) => String(n.recipientId));
            expect(approvedRecipients).toContain(String(chefUser._id));
            expect(approvedRecipients).toContain(String(teacherUser._id));
            expect(approvedRecipients).toContain(String(parentUser._id));
        });

        it('Lưu mẫu thực phẩm theo Quyết định 1246/QĐ-BYT ngay từ thực đơn đã công bố kể cả trước giờ chốt điểm danh', async () => {
            const today = getWorkDate();
            const dayOfWeek = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
                new Date(`${today}T00:00:00Z`).getUTCDay()
            ];
            const soupDish = await Dish.create({ name: 'Canh mồng tơi thịt băm', category: 'soup' });
            await Menu.create({
                classroomId: classroom2._id,
                className: classroom2.name,
                schoolYear: '2025-2026',
                weekNumber: 2,
                startDate: new Date(`${today}T00:00:00Z`),
                endDate: new Date(`${addWorkDays(today, 1)}T00:00:00Z`),
                days: [{ dayOfWeek, lunch: { soupDishes: [{ dishId: soupDish._id, dishName: soupDish.name }] } }],
                status: 'published'
            });

            const sampleRes = await request(app)
                .post('/api/nutrition/food-samples')
                .set(authHeader(chefUser))
                .send({
                    sampleCode: `MAU-${today.replaceAll('-', '')}-QD1246`,
                    mealDate: today,
                    mealType: 'lunch',
                    dishName: 'Canh mồng tơi thịt băm',
                    sampleUnit: 'ml',
                    sampleWeightGram: 160,
                    storageTemperature: 4,
                    storageFridge: 'Tủ lưu mẫu chuyên dụng 01',
                    sealCode: 'NP-1246-001',
                    witnessName: 'Cô Y Tế Nguyễn Mai',
                    servingsCount: 45,
                    isSterileContainer: true
                });

            expect(sampleRes.status).toBe(201);
            expect(sampleRes.body.data.sealCode).toBe('NP-1246-001');
            expect(sampleRes.body.data.witnessName).toBe('Cô Y Tế Nguyễn Mai');
            expect(sampleRes.body.data.sampleUnit).toBe('ml');
            expect(sampleRes.body.data.sampleWeightGram).toBe(160);
        });

        it('Cô lập danh sách lớp học và suất ăn theo đúng lớp Giáo viên được phân công (không gây lỗi 403 khi chưa phân lớp)', async () => {
            // 1. Giáo viên chưa được phân công lớp nào -> GET /classrooms & GET /servings/daily trả về mảng rỗng 200 OK (không lộ lớp khác)
            const unassignedClassRes = await request(app)
                .get('/api/nutrition/classrooms')
                .set(authHeader(teacherUser));
            expect(unassignedClassRes.status).toBe(200);
            expect(unassignedClassRes.body.data).toEqual([]);

            const unassignedServingsRes = await request(app)
                .get('/api/nutrition/servings/daily')
                .set(authHeader(teacherUser));
            expect(unassignedServingsRes.status).toBe(200);
            expect(unassignedServingsRes.body.data.classBreakdown).toEqual([]);

            // 2. Sau khi phân công giáo viên phụ trách classroom1 -> chỉ nhận đúng classroom1, truy vấn menu/dị ứng lớp mình trả 200 OK
            await Promise.all([
                Classroom.updateOne({ _id: classroom1._id }, { $set: { homeroomTeacherId: teacherUser._id } }),
                User.updateOne({ _id: teacherUser._id }, { $set: { 'employeeInfo.classroomIds': [classroom1._id] } })
            ]);

            const assignedClassRes = await request(app)
                .get('/api/nutrition/classrooms')
                .set(authHeader(teacherUser));
            expect(assignedClassRes.status).toBe(200);
            expect(assignedClassRes.body.data).toHaveLength(1);
            expect(String(assignedClassRes.body.data[0]._id)).toBe(String(classroom1._id));

            const menuRes = await request(app)
                .get(`/api/nutrition/menus?classroomId=${classroom1._id}&startDate=2026-11-30`)
                .set(authHeader(teacherUser));
            expect(menuRes.status).toBe(200);

            const alertsRes = await request(app)
                .get(`/api/nutrition/classrooms/${classroom1._id}/dietary-alerts`)
                .set(authHeader(teacherUser));
            expect(alertsRes.status).toBe(200);
            expect(alertsRes.body.count).toBe(1);
            expect(alertsRes.body.data).toHaveLength(1);
        });
    });

    describe('8. Thực đơn Tuần Chung + Khay ăn riêng dị ứng, Cảnh báo Kho 4 mức & Chuẩn hóa Dữ liệu thật', () => {
        it('Lập Thực đơn Tuần Chung có món Tôm không chặn toàn trường: tự động gắn Khay ăn thay thế cho lớp có bé dị ứng và duyệt đồng bộ 1 chạm', async () => {
            const principalUser = await User.create({
                username: 'principal_shared',
                passwordHash: 'hash',
                role: 'principal',
                profile: { fullName: 'Hiệu Trưởng Trương Đình Hoàng' },
                status: 'active'
            });
            await Promise.all([
                Classroom.updateOne({ _id: classroom1._id }, { $set: { homeroomTeacherId: teacherUser._id } }),
                User.updateOne({ _id: teacherUser._id }, { $set: { 'employeeInfo.classroomIds': [classroom1._id] } })
            ]);

            const [chaoTom, chaoGaAnToan, banhYenMach, comThit, canhBi] = await Dish.create([
                { name: 'Cháo tôm biển tươi', category: 'main_course', calories: 210, allergens: ['shrimp'] },
                { name: 'Cháo gà nấm hương an toàn', category: 'main_course', calories: 195, allergens: [] },
                { name: 'Bánh quy yến mạch', category: 'snack', calories: 90, allergens: [] },
                { name: 'Cơm thịt heo hấp', category: 'main_course', calories: 250, allergens: [] },
                { name: 'Canh bí đỏ nấu thịt', category: 'soup', calories: 75, allergens: [] }
            ]);

            const sharedDays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map((dayOfWeek) => ({
                dayOfWeek,
                breakfast: { items: [{ dishId: dayOfWeek === 'monday' ? chaoTom._id : chaoGaAnToan._id }] },
                morningSnack: { items: [{ dishId: banhYenMach._id }] },
                lunch: {
                    mainDishes: [{ dishId: comThit._id }],
                    soupDishes: [{ dishId: canhBi._id }]
                },
                afternoonSnack: { items: [{ dishId: banhYenMach._id }] }
            }));

            // 1. Tra cứu tổng quan học sinh dị ứng toàn trường trước khi lập thực đơn chung
            const allergyOverviewRes = await request(app)
                .get('/api/nutrition/allergies-overview')
                .set(authHeader(chefUser));
            expect(allergyOverviewRes.status).toBe(200);
            expect(allergyOverviewRes.body.data.totalAllergicStudents).toBe(1);

            // 2. Bếp lập Thực đơn Tuần Chung cho toàn trường kèm Món thay thế riêng cho dị nguyên tôm
            const bulkRes = await request(app)
                .post('/api/nutrition/menus/bulk-create')
                .set(authHeader(chefUser))
                .send({
                    startDate: '2026-10-12',
                    menuScope: 'school_wide',
                    dietaryType: 'standard',
                    days: sharedDays,
                    allergySubstitutions: [
                        {
                            allergenCode: 'shrimp',
                            allergenLabel: 'Tôm',
                            replacementDishId: chaoGaAnToan._id,
                            note: 'Bếp múc khay cháo gà riêng dán tên bé'
                        }
                    ],
                    autoSubmit: true
                });

            expect(bulkRes.status).toBe(201);
            expect(bulkRes.body.data).toHaveLength(2);
            expect(bulkRes.body.allergyBlocked).toEqual([]);
            expect(bulkRes.body.allergyClassesSummary).toHaveLength(1);
            expect(bulkRes.body.allergyClassesSummary[0].className).toBe(classroom1.name);

            const class1Menu = bulkRes.body.data.find((m) => String(m.classroomId) === String(classroom1._id));
            expect(class1Menu.menuScope).toBe('school_wide');
            expect(class1Menu.sharedGroupKey).toBeTruthy();
            expect(class1Menu.allergyWarnings.length).toBeGreaterThan(0);
            expect(class1Menu.allergyWarnings[0].resolved).toBe(true);
            expect(class1Menu.allergyWarnings[0].replacementDishName).toBe('Cháo gà nấm hương an toàn');

            await Notification.deleteMany({});

            // 3. Hiệu trưởng phê duyệt 1 lần với syncSharedGroup = true -> công bố đồng bộ toàn trường & gửi cảnh báo khay ăn riêng
            const approveRes = await request(app)
                .post(`/api/nutrition/menus/${class1Menu._id}/approve`)
                .set(authHeader(principalUser))
                .send({ syncSharedGroup: true, note: 'Đồng ý thực đơn chung toàn trường và suất riêng cho bé dị ứng tôm' });

            expect(approveRes.status).toBe(200);
            const publishedMenus = await Menu.find({ sharedGroupKey: class1Menu.sharedGroupKey, status: 'published' }).lean();
            expect(publishedMenus).toHaveLength(2);

            const teacherNotif = await Notification.findOne({ recipientId: teacherUser._id, type: 'nutrition' }).lean();
            expect(teacherNotif).toBeTruthy();
            expect(teacherNotif.title).toMatch(/CẢNH BÁO DỊ ỨNG/);
            expect(teacherNotif.message).toMatch(/Cháo gà nấm hương an toàn/);
        });

        it('Phân loại Kho thực phẩm 4 mức, Việt hóa đơn vị tính, chuẩn hóa hậu tố (TN) và gửi Báo cáo sắp hết khẩn cho BGH & Kế toán', async () => {
            const principalUser = await User.create({
                username: 'principal_inv',
                passwordHash: 'hash',
                role: 'principal',
                profile: { fullName: 'Hiệu Trưởng Hoàng' },
                status: 'active'
            });
            const accountantUser = await User.create({
                username: 'accountant_inv',
                passwordHash: 'hash',
                role: 'accountant',
                profile: { fullName: 'Kế Toán Lan' },
                status: 'active'
            });

            // Tạo dữ liệu có hậu tố (TN), NCC Thử nghiệm và đơn vị tiếng Anh piece / l
            const [eggIng, milkIng, riceIng, vegIng] = await IngredientMaster.create([
                { name: 'Trứng gà (TN)', code: 'NL_TRUNG_GA', category: 'other', unit: 'piece', minStockAlert: 50, standardPrice: 3500 },
                { name: 'Sữa tươi (TN)', code: 'NL_SUA_TUOI', category: 'dairy', unit: 'l', minStockAlert: 20, standardPrice: 32000 },
                { name: 'Gạo tám thơm', code: 'NL_GAO_TAM', category: 'dry_grain', unit: 'kg', minStockAlert: 30, standardPrice: 22000 },
                { name: 'Rau cải xanh', code: 'NL_RAU_CAI', category: 'vegetable', unit: 'kg', minStockAlert: 10, standardPrice: 18000 }
            ]);
            await Dish.create({ name: 'Trứng đúc thịt (TN)', category: 'main_course', calories: 180 });

            const safeExpiry = new Date(Date.now() + 15 * 86400000);
            await Inventory.create([
                // 1. Trứng gà: 200 quả >= 2 * 50 -> abundant (Còn nhiều)
                {
                    ingredientId: eggIng._id, ingredientName: 'Trứng gà (TN)', batchNumber: 'LOT-EGG-01',
                    quantity: 200, unit: 'piece', costPerUnit: 3500, supplierName: 'NCC Thử nghiệm',
                    expiryDate: safeExpiry, status: 'available'
                },
                // 2. Sữa tươi: 12 lít < minStockAlert (20) -> warning (Sắp hết)
                {
                    ingredientId: milkIng._id, ingredientName: 'Sữa tươi (TN)', batchNumber: 'LOT-MILK-01',
                    quantity: 12, unit: 'l', costPerUnit: 32000, supplierName: 'NCC Thử nghiệm',
                    expiryDate: safeExpiry, status: 'available'
                },
                // 3. Gạo tám: 40 kg (trong khoảng 30..60) -> adequate (Đủ dùng)
                {
                    ingredientId: riceIng._id, ingredientName: 'Gạo tám thơm', batchNumber: 'LOT-RICE-01',
                    quantity: 40, unit: 'kg', costPerUnit: 22000, supplierName: 'Công ty Lương thực Miền Bắc',
                    expiryDate: safeExpiry, status: 'available'
                }
                // 4. Rau cải xanh: 0 kg (minStockAlert = 10) -> critical (Đã cạn kho)
            ]);

            // Mặc định (dữ liệu thật) KHÔNG tự đổi tên dữ liệu thử
            const rawInvRes = await request(app)
                .get('/api/nutrition/inventory')
                .set(authHeader(principalUser));
            expect(rawInvRes.status).toBe(200);
            expect(rawInvRes.body.data.find((l) => l.batchNumber === 'LOT-EGG-01').supplierName).toBe('NCC Thử nghiệm');

            // Bản DEMO bật KITCHEN_DEMO_DATA_NORMALIZE -> tự động làm sạch (TN) và NCC Thử nghiệm
            process.env.KITCHEN_DEMO_DATA_NORMALIZE = 'true';
            const invRes = await request(app)
                .get('/api/nutrition/inventory')
                .set(authHeader(principalUser));
            delete process.env.KITCHEN_DEMO_DATA_NORMALIZE;
            expect(invRes.status).toBe(200);
            const eggLot = invRes.body.data.find((l) => l.batchNumber === 'LOT-EGG-01');
            expect(eggLot.ingredientName).toBe('Trứng gà');
            expect(eggLot.supplierName).toBe('Công ty Thực phẩm Sạch An Việt');
            expect(eggLot.unitLabel).toBe('quả');

            // Gọi GET /inventory/alerts -> trả đủ 4 mức tồn kho
            const alertsRes = await request(app)
                .get('/api/nutrition/inventory/alerts')
                .set(authHeader(principalUser));
            expect(alertsRes.status).toBe(200);
            expect(alertsRes.body.data.tierCounts).toEqual({
                critical: 1,
                warning: 1,
                adequate: 1,
                abundant: 1
            });

            await Notification.deleteMany({});

            // Bếp bấm 1 chạm gửi Báo cáo sắp hết & Đề xuất nhập kho khẩn tới Hiệu trưởng, Kế toán và Admin
            const shortageRes = await request(app)
                .post('/api/nutrition/inventory/report-shortage')
                .set(authHeader(chefUser))
                .send({ note: 'Đề nghị nhập gấp rau cải xanh và sữa tươi cho thực đơn sáng mai' });

            expect(shortageRes.status).toBe(201);
            expect(shortageRes.body.data.requestType).toBe('ingredient_purchase');
            expect(shortageRes.body.data.items.length).toBe(2);

            const urgentNotifs = await Notification.find({ type: 'nutrition' }).lean();
            const recipientIds = urgentNotifs.map((n) => String(n.recipientId));
            expect(recipientIds).toContain(String(principalUser._id));
            expect(recipientIds).toContain(String(accountantUser._id));
            expect(recipientIds).toContain(String(adminUser._id));
        });
    });
});
