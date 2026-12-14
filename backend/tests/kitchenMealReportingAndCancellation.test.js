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
const Dish = require('../src/models/zone5_nutrition/Dish');
const Menu = require('../src/models/zone5_nutrition/Menu');
const MealServing = require('../src/models/zone5_nutrition/MealServing');
const KitchenDayClosing = require('../src/models/zone5_nutrition/KitchenDayClosing');
const ClassMealCancellation = require('../src/models/zone5_nutrition/ClassMealCancellation');
const TuitionFee = require('../src/models/zone4_finance/TuitionFee');
const AccountingPeriod = require('../src/models/zone4_finance/AccountingPeriod');
const {
    createClassMealCancellation,
    reviewClassMealCancellation,
    cancelClassMealCancellation
} = require('../src/services/mealReportingService');
const { getWorkDate, addWorkDays } = require('../src/utils/dateHelpers');

const app = assembleSaasApp({ saasMode: 'phase1e' });

let mongoServer;
let tenant;
let adminUser;
let chefUser;
let accountantUser;
let teacherClass1;
let teacherClass2;
let parentUser;
let class1;
let class2;

const authHeader = (user) => ({ Authorization: `Bearer ${generateSchoolUserToken(user, tenant)}` });

const getMondayOfDate = (ymd) => {
    const dt = new Date(`${ymd}T00:00:00.000Z`);
    const offset = (dt.getUTCDay() + 6) % 7;
    dt.setUTCDate(dt.getUTCDate() - offset);
    return dt.toISOString().slice(0, 10);
};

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
        Notification.deleteMany({}),
        Classroom.deleteMany({}),
        Student.deleteMany({}),
        StudentAttendance.deleteMany({}),
        Dish.deleteMany({}),
        Menu.deleteMany({}),
        MealServing.deleteMany({}),
        KitchenDayClosing.deleteMany({}),
        ClassMealCancellation.deleteMany({}),
        TuitionFee.deleteMany({}),
        AccountingPeriod.deleteMany({})
    ]);

    tenant = await Tenant.create({
        code: 'MN-HOANANG-01',
        name: 'Trường Mầm non Hoa Nắng',
        status: 'active'
    });

    [adminUser, chefUser, accountantUser, teacherClass1, teacherClass2] = await User.create([
        {
            tenantId: tenant._id,
            username: 'admin_hn',
            passwordHash: 'hash',
            role: 'admin',
            profile: { fullName: 'Quản trị Trường' },
            status: 'active'
        },
        {
            tenantId: tenant._id,
            username: 'chef_hn',
            passwordHash: 'hash',
            role: 'chef',
            profile: { fullName: 'Bếp trưởng Lan' },
            status: 'active'
        },
        {
            tenantId: tenant._id,
            username: 'acc_hn',
            passwordHash: 'hash',
            role: 'accountant',
            profile: { fullName: 'Kế toán Mai' },
            status: 'active'
        },
        {
            tenantId: tenant._id,
            username: 'gv_mam1',
            passwordHash: 'hash',
            role: 'teacher',
            profile: { fullName: 'Cô Chủ nhiệm Thảo' },
            status: 'active'
        },
        {
            tenantId: tenant._id,
            username: 'gv_choi2',
            passwordHash: 'hash',
            role: 'teacher',
            profile: { fullName: 'Cô Chủ nhiệm Hạnh' },
            status: 'active'
        }
    ]);

    [class1, class2] = await Classroom.create([
        {
            tenantId: tenant._id,
            name: 'Lớp Mầm 1',
            ageGroup: '3-4',
            schoolYear: '2026-2027',
            homeroomTeacherId: teacherClass1._id,
            status: 'active'
        },
        {
            tenantId: tenant._id,
            name: 'Lớp Chồi 2',
            ageGroup: '4-5',
            schoolYear: '2026-2027',
            homeroomTeacherId: teacherClass2._id,
            status: 'active'
        }
    ]);

    await Promise.all([
        User.updateOne({ _id: teacherClass1._id }, { $set: { 'employeeInfo.classroomIds': [class1._id] } }),
        User.updateOne({ _id: teacherClass2._id }, { $set: { 'employeeInfo.classroomIds': [class2._id] } })
    ]);
});

describe('Cơ chế Báo Bếp theo Điểm danh, Tách Khay Dị ứng, Cắt Suất Trước 1 Ngày & Hoàn Tiền ăn', () => {
    test('1. Chỉ tách Khay dị ứng vào đúng ngày thực đơn trúng món dị nguyên và loại trừ suất trẻ tự mang đồ ăn riêng (bring_own_meal)', async () => {
        const today = getWorkDate();
        const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
            new Date(`${today}T00:00:00.000Z`).getUTCDay()
        ];

        const [stuNormal1, stuNormal2, stuShrimpAllergy, stuBringOwn] = await Student.create([
            {
                tenantId: tenant._id,
                studentCode: 'HS-001',
                fullName: 'Bé An Bình',
                birthDate: new Date('2022-04-01'),
                gender: 'male',
                classroomId: class1._id,
                className: class1.name,
                status: 'enrolled'
            },
            {
                tenantId: tenant._id,
                studentCode: 'HS-002',
                fullName: 'Bé Minh Châu',
                birthDate: new Date('2022-06-12'),
                gender: 'female',
                classroomId: class1._id,
                className: class1.name,
                status: 'enrolled'
            },
            {
                tenantId: tenant._id,
                studentCode: 'HS-003',
                fullName: 'Bé Gia Bảo (Dị ứng Tôm)',
                birthDate: new Date('2022-05-10'),
                gender: 'male',
                classroomId: class1._id,
                className: class1.name,
                allergies: [{ allergen: 'crustacean', severity: 'severe', note: 'Dị ứng tôm cua' }],
                mealProvisionMode: 'school_kitchen',
                status: 'enrolled'
            },
            {
                tenantId: tenant._id,
                studentCode: 'HS-004',
                fullName: 'Bé Khánh Ngọc (Mang hộp cơm nhà)',
                birthDate: new Date('2022-08-20'),
                gender: 'female',
                classroomId: class1._id,
                className: class1.name,
                allergies: [{ allergen: 'milk', severity: 'moderate' }],
                mealProvisionMode: 'bring_own_meal',
                status: 'enrolled'
            }
        ]);

        // Điểm danh cả 4 bé đều đi học hôm nay
        await StudentAttendance.create(
            [stuNormal1, stuNormal2, stuShrimpAllergy, stuBringOwn].map((st) => ({
                tenantId: tenant._id,
                studentId: st._id,
                studentName: st.fullName,
                classroomId: class1._id,
                className: class1.name,
                attendDate: new Date(`${today}T00:30:00.000Z`),
                attendanceDateKey: today,
                checkInTime: new Date(`${today}T00:30:00.000Z`),
                status: 'present',
                recordedBy: teacherClass1._id,
                recordedByName: teacherClass1.profile.fullName
            }))
        );

        const [shrimpDish, chickenDish, soupSafe] = await Dish.create([
            {
                tenantId: tenant._id,
                name: 'Tôm sú rim thịt',
                category: 'main_course',
                calories: 220,
                allergens: ['crustacean']
            },
            {
                tenantId: tenant._id,
                name: 'Thịt gà kho nấm hương',
                category: 'main_course',
                calories: 215,
                allergens: []
            },
            {
                tenantId: tenant._id,
                name: 'Canh bí xanh nấu thịt nạc',
                category: 'soup',
                calories: 75,
                allergens: []
            }
        ]);

        // Kịch bản A: Thực đơn hôm nay ăn Thịt gà (KHÔNG có Tôm) -> Bé Gia Bảo ăn suất thường!
        const menuDoc = await Menu.create({
            tenantId: tenant._id,
            classroomId: class1._id,
            className: class1.name,
            schoolYear: '2026-2027',
            weekNumber: 49,
            startDate: new Date(`${today}T00:00:00.000Z`),
            endDate: new Date(`${addWorkDays(today, 2)}T00:00:00.000Z`),
            status: 'published',
            allergySubstitutions: [
                {
                    allergen: 'crustacean',
                    replacementDishId: chickenDish._id,
                    replacementDishName: chickenDish.name
                }
            ],
            days: [
                {
                    dayOfWeek: weekday,
                    lunch: {
                        mainDishes: [{ dishId: chickenDish._id, dishName: chickenDish.name }],
                        soupDishes: [{ dishId: soupSafe._id, dishName: soupSafe.name }]
                    }
                }
            ]
        });

        const safeDayPlanRes = await request(app)
            .get(`/api/nutrition/servings/daily?date=${today}`)
            .set(authHeader(chefUser));
        expect(safeDayPlanRes.status).toBe(200);
        const class1Safe = safeDayPlanRes.body.data.classBreakdown.find(
            (c) => String(c.classroomId) === String(class1._id)
        );
        // 4 trẻ đi học - 1 trẻ tự mang đồ ăn riêng = 3 suất Bếp nấu (cả 3 đều là Suất thường, 0 khay dị ứng!)
        expect(class1Safe.actualPresentStudents).toBe(4);
        expect(class1Safe.bringOwnMealCount).toBe(1);
        expect(class1Safe.recommendedServings).toBe(3);
        expect(class1Safe.standardServingsCount).toBe(3);
        expect(class1Safe.allergyTraysCount).toBe(0);

        // Kịch bản B: Đổi thực đơn hôm nay sang món Tôm sú rim thịt -> Tự động tách 2 Suất thường + 1 Khay thay thế (Thịt gà kho nấm hương)
        await Menu.updateOne(
            { _id: menuDoc._id },
            {
                $set: {
                    'days.0.lunch.mainDishes': [{ dishId: shrimpDish._id, dishName: shrimpDish.name, allergens: ['crustacean'] }]
                }
            }
        );

        const shrimpDayPlanRes = await request(app)
            .get(`/api/nutrition/servings/daily?date=${today}`)
            .set(authHeader(chefUser));
        expect(shrimpDayPlanRes.status).toBe(200);
        const class1Shrimp = shrimpDayPlanRes.body.data.classBreakdown.find(
            (c) => String(c.classroomId) === String(class1._id)
        );
        expect(class1Shrimp.recommendedServings).toBe(3);
        expect(class1Shrimp.standardServingsCount).toBe(2);
        expect(class1Shrimp.allergyTraysCount).toBe(1);
        expect(class1Shrimp.activeAllergyTraysToday[0].studentName).toContain('Bé Gia Bảo');
        expect(class1Shrimp.activeAllergyTraysToday[0].summaryText).toContain('Thịt gà kho nấm hương');
    });

    test('2. Cô giáo chủ nhiệm bấm Chốt sĩ số báo Bếp sáng nay và tự động cảnh báo khi phát sinh trẻ đi muộn sau giờ chốt', async () => {
        const today = getWorkDate();
        const [stu1, stu2, stuLate] = await Student.create([
            {
                tenantId: tenant._id,
                studentCode: 'HS-101',
                fullName: 'Bé Tuấn Kiệt',
                birthDate: new Date('2022-02-02'),
                gender: 'male',
                classroomId: class1._id,
                className: class1.name,
                status: 'enrolled'
            },
            {
                tenantId: tenant._id,
                studentCode: 'HS-102',
                fullName: 'Bé Bảo Ngọc',
                birthDate: new Date('2022-03-03'),
                gender: 'female',
                classroomId: class1._id,
                className: class1.name,
                status: 'enrolled'
            },
            {
                tenantId: tenant._id,
                studentCode: 'HS-103',
                fullName: 'Bé Đi Muộn Khôi Nguyên',
                birthDate: new Date('2022-04-04'),
                gender: 'male',
                classroomId: class1._id,
                className: class1.name,
                status: 'enrolled'
            }
        ]);

        const earlyTime = new Date(Date.now() - 20 * 60 * 1000);
        await StudentAttendance.create(
            [stu1, stu2].map((st) => ({
                tenantId: tenant._id,
                studentId: st._id,
                studentName: st.fullName,
                classroomId: class1._id,
                className: class1.name,
                attendDate: earlyTime,
                attendanceDateKey: today,
                checkInTime: earlyTime,
                status: 'present',
                recordedBy: teacherClass1._id,
                recordedByName: teacherClass1.profile.fullName
            }))
        );

        // Giáo viên lớp 2 không được chốt hộ lớp 1 (403)
        await request(app)
            .post(`/api/nutrition/servings/operations/${class1._id}/report-morning`)
            .set(authHeader(teacherClass2))
            .send({ date: today })
            .expect(403);

        // Giáo viên chủ nhiệm lớp 1 bấm Chốt báo Bếp (2 suất)
        const reportRes = await request(app)
            .post(`/api/nutrition/servings/operations/${class1._id}/report-morning`)
            .set(authHeader(teacherClass1))
            .send({ date: today, note: 'Đã điểm danh đợt 1 lúc 08:10' });
        expect(reportRes.status).toBe(200);
        expect(reportRes.body.data.reportedStandardCount).toBe(2);

        // 5 phút sau khi chốt, Bé Khôi Nguyên đến muộn
        const lateCheckIn = new Date(Date.now() + 5000);
        await StudentAttendance.create({
            tenantId: tenant._id,
            studentId: stuLate._id,
            studentName: stuLate.fullName,
            classroomId: class1._id,
            className: class1.name,
            attendDate: lateCheckIn,
            attendanceDateKey: today,
            checkInTime: lateCheckIn,
            status: 'late',
            recordedBy: teacherClass1._id,
            recordedByName: teacherClass1.profile.fullName
        });

        const updatedPlan = await request(app)
            .get(`/api/nutrition/servings/daily?date=${today}`)
            .set(authHeader(chefUser));
        expect(updatedPlan.status).toBe(200);
        const c1 = updatedPlan.body.data.classBreakdown.find((c) => String(c.classroomId) === String(class1._id));
        expect(c1.recommendedServings).toBe(3);
        expect(c1.morningReport.status).toBe('teacher_confirmed');
        expect(c1.morningReport.lateAdditionsCount).toBe(1);
        expect(c1.morningReport.lateAdditionStudents[0].studentName).toContain('Khôi Nguyên');
    });

    test('3. Báo cắt suất trước 16:00 hiệu lực ngay vs sau 16:00 chờ duyệt ngoại lệ & hiển thị lên Thực đơn Phụ huynh + Tách riêng thực đơn 1 lớp', async () => {
        const targetDate = '2027-03-10'; // Thứ Tư
        const weekMonday = getMondayOfDate(targetDate); // 2027-03-08

        const stu1 = await Student.create({
            tenantId: tenant._id,
            studentCode: 'HS-201',
            fullName: 'Bé Thiên Ân',
            birthDate: new Date('2022-01-15'),
            gender: 'female',
            classroomId: class1._id,
            className: class1.name,
            status: 'enrolled'
        });

        parentUser = await User.create({
            tenantId: tenant._id,
            username: 'ph_thienan',
            passwordHash: 'hash',
            role: 'parent',
            parentInfo: { studentIds: [stu1._id] },
            profile: { fullName: 'Mẹ Bé Thiên Ân' },
            status: 'active'
        });

        const [chaoSang, suaPhu, comTrua, canhTrua, banhXe, monRiengLop1] = await Dish.create([
            { tenantId: tenant._id, name: 'Phở gà ta', category: 'main_course', calories: 210 },
            { tenantId: tenant._id, name: 'Sữa hạt sen', category: 'beverage', calories: 100 },
            { tenantId: tenant._id, name: 'Cơm cá hồi sốt cam', category: 'main_course', calories: 270 },
            { tenantId: tenant._id, name: 'Canh rau ngót thịt băm', category: 'soup', calories: 75 },
            { tenantId: tenant._id, name: 'Sữa chua trái cây', category: 'snack', calories: 110 },
            { tenantId: tenant._id, name: 'Cháo cá lóc rau mồng tơi', category: 'main_course', calories: 240 }
        ]);

        const fiveDays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map((dayOfWeek) => ({
            dayOfWeek,
            breakfast: { items: [{ dishId: chaoSang._id }] },
            morningSnack: { items: [{ dishId: suaPhu._id }] },
            lunch: { mainDishes: [{ dishId: comTrua._id }], soupDishes: [{ dishId: canhTrua._id }] },
            afternoonSnack: { items: [{ dishId: banhXe._id }] }
        }));

        // Lập Thực đơn Chung Toàn trường cho cả Lớp Mầm 1 và Lớp Chồi 2 (trạng thái draft để kiểm tra tách riêng 1 lớp)
        const bulkMenuRes = await request(app)
            .post('/api/nutrition/menus/bulk-create')
            .set(authHeader(chefUser))
            .send({
                startDate: weekMonday,
                days: fiveDays,
                applyToAll: true,
                autoSubmit: false
            });
        expect(bulkMenuRes.status).toBe(201);
        expect(bulkMenuRes.body.data).toHaveLength(2);

        const menuClass1 = bulkMenuRes.body.data.find((m) => String(m.classroomId) === String(class1._id));
        const menuClass2 = bulkMenuRes.body.data.find((m) => String(m.classroomId) === String(class2._id));
        expect(menuClass1.sharedGroupKey).toBeTruthy();
        expect(menuClass1.sharedGroupKey).toBe(menuClass2.sharedGroupKey);

        // Sửa riêng Lớp Mầm 1 (detachFromSharedGroup = true) -> Lớp Mầm 1 tách thành bản riêng, Lớp Chồi 2 giữ nguyên
        const modifiedDays = fiveDays.map((d) =>
            d.dayOfWeek === 'wednesday'
                ? { ...d, lunch: { mainDishes: [{ dishId: monRiengLop1._id }], soupDishes: [{ dishId: canhTrua._id }] } }
                : d
        );
        const detachRes = await request(app)
            .put(`/api/nutrition/menus/${menuClass1._id}`)
            .set(authHeader(chefUser))
            .send({
                days: modifiedDays,
                syncSharedGroup: false,
                detachFromSharedGroup: true
            });
        expect(detachRes.status).toBe(200);
        expect(detachRes.body.data.sharedGroupKey).toBeNull();
        expect(detachRes.body.data.menuScope).toBe('single_class');

        const untouchedClass2 = await Menu.findById(menuClass2._id).lean();
        expect(untouchedClass2.sharedGroupKey).toBe(menuClass2.sharedGroupKey);

        // Duyệt công bố thực đơn Lớp Mầm 1 để Phụ huynh xem được
        await request(app).post(`/api/nutrition/menus/${menuClass1._id}/submit`).set(authHeader(chefUser)).send({}).expect(200);
        await request(app).post(`/api/nutrition/menus/${menuClass1._id}/approve`).set(authHeader(adminUser)).send({ note: 'Đã xem lưu ý dinh dưỡng, chấp thuận' }).expect(200);

        // 3A. Cô giáo báo cắt Bữa trưa ngày 2027-03-10 TRƯỚC 16:00 hôm trước (lúc 14:30 ngày 2027-03-09 GMT+7 = 07:30 UTC) -> approved ngay!
        const onTimeCancel = await createClassMealCancellation({
            payload: {
                classroomId: class1._id,
                targetDateKey: targetDate,
                cancelledMeals: ['lunch'],
                scope: 'entire_class',
                eventType: 'class_party',
                title: 'Liên hoan buffet lớp Mầm 1',
                billingPolicy: 'convert_to_party_fund'
            },
            actorUser: teacherClass1,
            tenantFilter: { tenantId: tenant._id },
            tenantId: tenant._id,
            nowDate: new Date('2027-03-09T07:30:00.000Z') // 14:30 VN
        });
        expect(onTimeCancel.status).toBe('approved');
        expect(onTimeCancel.isLateAfterCutoff).toBe(false);

        // Phụ huynh mở Thực đơn tuần nhận được huy hiệu activeMealCancellations của buổi liên hoan
        const parentMenusRes = await request(app)
            .get(`/api/nutrition/menus?startDate=${weekMonday}`)
            .set(authHeader(parentUser));
        expect(parentMenusRes.status).toBe(200);
        expect(parentMenusRes.body.data[0].activeMealCancellations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    targetDateKey: targetDate,
                    title: 'Liên hoan buffet lớp Mầm 1',
                    cancelledMeals: ['lunch']
                })
            ])
        );

        // 3B. Cô giáo lớp 2 gửi phiếu báo cắt suất SAU 16:00 hôm trước (lúc 17:20 ngày 2027-03-09 GMT+7 = 10:20 UTC) -> pending_approval!
        const lateCancel = await createClassMealCancellation({
            payload: {
                classroomId: class2._id,
                targetDateKey: targetDate,
                cancelledMeals: ['afternoonSnack'],
                scope: 'entire_class',
                eventType: 'birthday_event',
                title: 'Tiệc sinh nhật tháng 3 Lớp Chồi 2',
                billingPolicy: 'convert_to_party_fund'
            },
            actorUser: teacherClass2,
            tenantFilter: { tenantId: tenant._id },
            tenantId: tenant._id,
            nowDate: new Date('2027-03-09T10:20:00.000Z') // 17:20 VN (> 16:00)
        });
        expect(lateCancel.status).toBe('pending_approval');
        expect(lateCancel.isLateAfterCutoff).toBe(true);

        // Bếp trưởng phê duyệt ngoại lệ phiếu cắt suất muộn
        const reviewRes = await request(app)
            .put(`/api/nutrition/meal-cancellations/${lateCancel._id}/review`)
            .set(authHeader(chefUser))
            .send({ status: 'approved', reviewNote: 'Sữa chua chưa khui thùng nên duyệt cắt được' });
        expect(reviewRes.status).toBe(200);
        expect(reviewRes.body.data.status).toBe('approved');
    });

    test('4. Liên thông Khấu trừ Tiền ăn sang Hóa đơn Học phí kỳ sau (25% / 50% / 100%) và chống trừ trùng 2 lần với ngày nghỉ có phép (absent_permission)', async () => {
        const student = await Student.create({
            tenantId: tenant._id,
            studentCode: 'HS-FIN-01',
            fullName: 'Bé Hoàng Minh Trí',
            birthDate: new Date('2022-09-10'),
            gender: 'male',
            classroomId: class1._id,
            className: class1.name,
            status: 'enrolled'
        });

        // Kỳ tháng 11/2026:
        // 1) Ngày 10/11/2026: Cắt Bữa trưa (50% = 0.5 ngày) có hoàn tiền ăn (refund_to_parent)
        // 2) Ngày 12/11/2026: Cắt Bữa xế (25%) nhưng chọn Đổi sang quỹ liên hoan (convert_to_party_fund) -> 0 ngày hoàn
        // 3) Ngày 18/11/2026: Cắt Cả ngày dã ngoại (100% = 1.0 ngày) có hoàn tiền ăn VÀ bé cũng có bản ghi nghỉ có phép (absent_permission) cùng ngày 18/11 -> Chặn trần 1.0 ngày (KHÔNG trừ chồng thành 2.0 ngày!)
        await ClassMealCancellation.create([
            {
                tenantId: tenant._id,
                cancellationCode: 'CS-20261110-0001',
                classroomId: class1._id,
                className: class1.name,
                targetDateKey: '2026-11-10',
                targetDate: new Date('2026-11-10T00:00:00.000Z'),
                cancelledMeals: ['lunch'],
                scope: 'entire_class',
                eventType: 'class_party',
                title: 'Liên hoan trưa 10/11',
                billingPolicy: 'refund_to_parent',
                mealCreditWeight: 0.5,
                status: 'approved',
                createdBy: teacherClass1._id,
                createdByName: teacherClass1.profile.fullName
            },
            {
                tenantId: tenant._id,
                cancellationCode: 'CS-20261112-0002',
                classroomId: class1._id,
                className: class1.name,
                targetDateKey: '2026-11-12',
                targetDate: new Date('2026-11-12T00:00:00.000Z'),
                cancelledMeals: ['afternoonSnack'],
                scope: 'entire_class',
                eventType: 'birthday_event',
                title: 'Tiệc ngọt chiều 12/11',
                billingPolicy: 'convert_to_party_fund',
                mealCreditWeight: 0,
                status: 'approved',
                createdBy: teacherClass1._id,
                createdByName: teacherClass1.profile.fullName
            },
            {
                tenantId: tenant._id,
                cancellationCode: 'CS-20261118-0003',
                classroomId: class1._id,
                className: class1.name,
                targetDateKey: '2026-11-18',
                targetDate: new Date('2026-11-18T00:00:00.000Z'),
                cancelledMeals: ['breakfast', 'morningSnack', 'lunch', 'afternoonSnack'],
                scope: 'entire_class',
                eventType: 'field_trip',
                title: 'Dã ngoại cả ngày 18/11',
                billingPolicy: 'refund_to_parent',
                mealCreditWeight: 1,
                status: 'approved',
                createdBy: teacherClass1._id,
                createdByName: teacherClass1.profile.fullName
            }
        ]);

        await StudentAttendance.create({
            tenantId: tenant._id,
            studentId: student._id,
            studentName: student.fullName,
            classroomId: class1._id,
            className: class1.name,
            attendDate: new Date('2026-11-18T00:00:00.000Z'),
            attendanceDateKey: '2026-11-18',
            status: 'absent_permission',
            recordedBy: teacherClass1._id,
            recordedByName: teacherClass1.profile.fullName
        });

        // Phát hành hóa đơn kỳ 12-2026 (mealFee = 880,000đ -> 40,000đ/ngày)
        // Tổng ngày ăn được khấu trừ của tháng 11/2026 = 0.5 (ngày 10/11) + 0 (ngày 12/11) + 1.0 (ngày 18/11 không cộng trùng) = 1.5 ngày = 60,000đ!
        const invoiceRes = await request(app)
            .post('/api/finance/tuition')
            .set(authHeader(accountantUser))
            .send({
                studentId: student._id,
                period: '12-2026',
                tuitionBase: 2000000,
                mealFee: 880000,
                busFee: 0,
                extraFee: 0,
                discount: 0,
                dueDate: '2026-12-15',
                deductPriorMeal: true
            });

        expect(invoiceRes.status).toBe(201);
        expect(invoiceRes.body.data.discount).toBe(60000);
        expect(invoiceRes.body.data.totalAmount).toBe(2000000 + 880000 - 60000);
        expect(invoiceRes.body.data.note).toContain('1.5 ngày ăn');

        // Học sinh tự mang đồ ăn riêng (`bring_own_meal`) không thuộc diện hoàn tiền suất bếp khi cả lớp cắt suất
        const bringOwnStu = await Student.create({
            tenantId: tenant._id,
            studentCode: 'HS-FIN-02',
            fullName: 'Bé Tự Mang Cơm',
            birthDate: new Date('2022-07-10'),
            gender: 'female',
            classroomId: class1._id,
            className: class1.name,
            mealProvisionMode: 'bring_own_meal',
            status: 'enrolled'
        });

        const bringOwnInvRes = await request(app)
            .post('/api/finance/tuition')
            .set(authHeader(accountantUser))
            .send({
                studentId: bringOwnStu._id,
                period: '12-2026',
                tuitionBase: 2000000,
                mealFee: 0,
                busFee: 0,
                extraFee: 0,
                discount: 0,
                dueDate: '2026-12-15',
                deductPriorMeal: true
            });
        expect(bringOwnInvRes.status).toBe(201);
        expect(bringOwnInvRes.body.data.discount).toBe(0);
    });

    test('5. Kiểm soát chặt chẽ Vòng đời (Lifecycle): Chặn cắt suất quá khứ, chặn duyệt quá hạn, khóa sau khi giao suất / chốt sổ Bếp / khóa kỳ Kế toán & Bất biến toán học khi chỉ cắt 1 bữa', async () => {
        const today = getWorkDate();
        const yesterday = addWorkDays(today, -1);
        const tomorrow = addWorkDays(today, 1);
        const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
            new Date(`${today}T00:00:00.000Z`).getUTCDay()
        ];

        // 5A. Cấm mọi vai trò (kể cả Admin/Bếp trưởng) tạo phiếu báo cắt suất lùi về ngày đã qua
        const pastRes = await request(app)
            .post('/api/nutrition/meal-cancellations')
            .set(authHeader(adminUser))
            .send({
                classroomId: class1._id,
                targetDateKey: yesterday,
                cancelledMeals: ['lunch'],
                scope: 'entire_class',
                title: 'Cắt lùi ngày quá khứ'
            });
        expect(pastRes.status).toBe(422);

        // 5B. Phiếu pending_approval đã trôi qua ngày áp dụng không được phép bấm Duyệt (`approved`), chỉ được Từ chối (`rejected`)
        const expiredPending = await ClassMealCancellation.create({
            tenantId: tenant._id,
            cancellationCode: 'CS-EXPIRED-01',
            classroomId: class1._id,
            className: class1.name,
            targetDateKey: yesterday,
            targetDate: new Date(`${yesterday}T00:00:00.000Z`),
            cancelledMeals: ['lunch'],
            scope: 'entire_class',
            title: 'Phiếu muộn chưa kịp duyệt hôm qua',
            status: 'pending_approval',
            createdBy: teacherClass1._id,
            createdByName: teacherClass1.profile.fullName
        });

        await expect(
            reviewClassMealCancellation({
                cancellationId: expiredPending._id,
                decision: 'approved',
                actorUser: chefUser,
                tenantFilter: { tenantId: tenant._id },
                tenantId: tenant._id
            })
        ).rejects.toMatchObject({ statusCode: 409 });

        const rejectExpired = await reviewClassMealCancellation({
            cancellationId: expiredPending._id,
            decision: 'rejected',
            reviewNote: 'Đã qua ngày phục vụ',
            actorUser: chefUser,
            tenantFilter: { tenantId: tenant._id },
            tenantId: tenant._id
        });
        expect(rejectExpired.status).toBe('rejected');

        // 5C. Chặn Cô giáo tự hủy phiếu `approved` sau 16:00 hôm trước, nhưng Bếp trưởng hủy được trước khi giao suất
        const approvedTomorrow = await createClassMealCancellation({
            payload: {
                classroomId: class1._id,
                targetDateKey: tomorrow,
                cancelledMeals: ['afternoonSnack'],
                scope: 'entire_class',
                title: 'Liên hoan xế ngày mai'
            },
            actorUser: teacherClass1,
            tenantFilter: { tenantId: tenant._id },
            tenantId: tenant._id,
            nowDate: new Date(`${today}T07:00:00.000Z`) // 14:00 VN (< 16:00)
        });
        expect(approvedTomorrow.status).toBe('approved');

        await expect(
            cancelClassMealCancellation({
                cancellationId: approvedTomorrow._id,
                actorUser: teacherClass1,
                tenantFilter: { tenantId: tenant._id },
                nowDate: new Date(`${today}T10:30:00.000Z`) // 17:30 VN (> 16:00)
            })
        ).rejects.toMatchObject({ statusCode: 422 });

        const chefCancelled = await cancelClassMealCancellation({
            cancellationId: approvedTomorrow._id,
            actorUser: chefUser,
            tenantFilter: { tenantId: tenant._id },
            tenantId: tenant._id,
            nowDate: new Date(`${today}T10:35:00.000Z`)
        });
        expect(chefCancelled.status).toBe('cancelled');

        // 5D. Bất biến toán học `standardServingsCount + allergyTraysCount === recommendedServings` khi lớp CHỈ cắt Bữa trưa nhưng vẫn ăn Bữa xế có trẻ dị ứng Sữa
        const [stuNormal, stuMilkAllergy] = await Student.create([
            {
                tenantId: tenant._id,
                studentCode: 'HS-LC-01',
                fullName: 'Bé Bình Thường',
                birthDate: new Date('2022-03-01'),
                gender: 'male',
                classroomId: class1._id,
                className: class1.name,
                status: 'enrolled'
            },
            {
                tenantId: tenant._id,
                studentCode: 'HS-LC-02',
                fullName: 'Bé Dị Ứng Sữa',
                birthDate: new Date('2022-03-05'),
                gender: 'female',
                classroomId: class1._id,
                className: class1.name,
                allergies: [{ allergen: 'milk', severity: 'moderate' }],
                status: 'enrolled'
            }
        ]);

        await StudentAttendance.create(
            [stuNormal, stuMilkAllergy].map((s) => ({
                tenantId: tenant._id,
                studentId: s._id,
                studentName: s.fullName,
                classroomId: class1._id,
                className: class1.name,
                attendDate: new Date(`${today}T00:45:00.000Z`),
                attendanceDateKey: today,
                checkInTime: new Date(`${today}T00:45:00.000Z`),
                status: 'present',
                recordedBy: teacherClass1._id,
                recordedByName: teacherClass1.profile.fullName
            }))
        );

        const [comGa, canhRau, suaTuoi] = await Dish.create([
            { tenantId: tenant._id, name: 'Cơm gà xé', category: 'main_course', calories: 250, allergens: [] },
            { tenantId: tenant._id, name: 'Canh mồng tơi', category: 'soup', calories: 60, allergens: [] },
            { tenantId: tenant._id, name: 'Sữa tươi tiệt trùng', category: 'beverage', calories: 120, allergens: ['milk'] }
        ]);

        await Menu.create({
            tenantId: tenant._id,
            classroomId: class1._id,
            className: class1.name,
            schoolYear: '2026-2027',
            weekNumber: 50,
            startDate: new Date(`${today}T00:00:00.000Z`),
            endDate: new Date(`${tomorrow}T00:00:00.000Z`),
            mealScheduleMode: 'standard_moet',
            status: 'published',
            days: [
                {
                    dayOfWeek: weekday,
                    lunch: {
                        mainDishes: [{ dishId: comGa._id, dishName: comGa.name }],
                        soupDishes: [{ dishId: canhRau._id, dishName: canhRau.name }]
                    },
                    afternoonSnack: {
                        items: [{ dishId: suaTuoi._id, dishName: suaTuoi.name, allergens: ['milk'] }]
                    }
                }
            ]
        });

        // BGH tạo cắt khẩn CHỈ Bữa trưa hôm nay (Bữa xế vẫn phục vụ 2 trẻ, trong đó 1 trẻ dị ứng sữa)
        await request(app)
            .post('/api/nutrition/meal-cancellations')
            .set(authHeader(adminUser))
            .send({
                classroomId: class1._id,
                targetDateKey: today,
                cancelledMeals: ['lunch'],
                scope: 'entire_class',
                title: 'Liên hoan trưa tại lớp'
            })
            .expect(201);

        const partialDayPlan = await request(app)
            .get(`/api/nutrition/servings/daily?date=${today}`)
            .set(authHeader(chefUser))
            .expect(200);
        const clsPlan = partialDayPlan.body.data.classBreakdown.find((c) => String(c.classroomId) === String(class1._id));
        expect(clsPlan.mealBreakdown.lunch.kitchenServings).toBe(0);
        expect(clsPlan.mealBreakdown.afternoonSnack.kitchenServings).toBe(2);
        expect(clsPlan.representativeMealKey).toBe('afternoonSnack');
        expect(clsPlan.recommendedServings).toBe(2);
        expect(clsPlan.allergyTraysCount).toBe(1);
        expect(clsPlan.standardServingsCount).toBe(1);
        expect(clsPlan.standardServingsCount + clsPlan.allergyTraysCount).toBe(clsPlan.recommendedServings);

        // 5E. Sau khi Bếp đã bàn giao suất ăn xuống lớp (`deliveredAt != null`), Cô giáo không thể bấm chốt lại báo Bếp sáng nữa (409)
        await MealServing.create({
            tenantId: tenant._id,
            dateKey: today,
            classroomId: class1._id,
            plannedAtCook: 2,
            cookedCount: 2,
            cookedBy: chefUser._id,
            deliveredCount: 2,
            deliveredBy: chefUser._id,
            deliveredAt: new Date()
        });

        await request(app)
            .post(`/api/nutrition/servings/operations/${class1._id}/report-morning`)
            .set(authHeader(teacherClass1))
            .send({ date: today })
            .expect(409);

        // 5F. Lập 2 thực đơn riêng từng lớp qua bulk-create (`applyToAll: false`, `menuScope: 'single_class'`) không bị dính chung sharedGroupKey
        const nextWeekMonday = '2027-04-05';
        const fullDays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map((d) => ({
            dayOfWeek: d,
            lunch: { mainDishes: [{ dishId: comGa._id }], soupDishes: [{ dishId: canhRau._id }] },
            afternoonSnack: { items: [{ dishId: suaTuoi._id }] }
        }));

        const singleM1 = await request(app)
            .post('/api/nutrition/menus/bulk-create')
            .set(authHeader(chefUser))
            .send({
                startDate: nextWeekMonday,
                days: fullDays,
                applyToAll: false,
                menuScope: 'single_class',
                mealScheduleMode: 'standard_moet',
                classroomIds: [class1._id]
            })
            .expect(201);
        const singleC2 = await request(app)
            .post('/api/nutrition/menus/bulk-create')
            .set(authHeader(chefUser))
            .send({
                startDate: nextWeekMonday,
                days: fullDays,
                applyToAll: false,
                menuScope: 'single_class',
                mealScheduleMode: 'standard_moet',
                classroomIds: [class2._id]
            })
            .expect(201);

        expect(singleM1.body.data[0].sharedGroupKey).toBeNull();
        expect(singleC2.body.data[0].sharedGroupKey).toBeNull();

        // 5G. Chặn hủy phiếu cắt suất thuộc kỳ kế toán đã khóa sổ (`AccountingPeriod` `status: 'closed'`)
        const closedMonthDate = '2027-06-15';
        const closedMonthCancel = await createClassMealCancellation({
            payload: {
                classroomId: class2._id,
                targetDateKey: closedMonthDate,
                cancelledMeals: ['lunch'],
                scope: 'entire_class',
                title: 'Sự kiện tháng 6',
                billingPolicy: 'refund_to_parent'
            },
            actorUser: teacherClass2,
            tenantFilter: { tenantId: tenant._id },
            tenantId: tenant._id,
            nowDate: new Date('2027-06-10T03:00:00.000Z')
        });
        await AccountingPeriod.create({
            tenantId: tenant._id,
            month: '2027-06',
            status: 'closed',
            revision: 1,
            writeVersion: 1,
            sourceHash: 'hash-2027-06',
            snapshot: { locked: true }
        });

        await expect(
            cancelClassMealCancellation({
                cancellationId: closedMonthCancel._id,
                actorUser: adminUser,
                tenantFilter: { tenantId: tenant._id },
                nowDate: new Date('2027-06-12T03:00:00.000Z')
            })
        ).rejects.toMatchObject({ statusCode: 409 });
    });
});

