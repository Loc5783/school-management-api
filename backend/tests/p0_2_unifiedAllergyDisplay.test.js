'use strict';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const {
  resolveAllergenGroups,
  formatSingleAllergyDisplay,
  formatStudentAllergyLabels
} = require('../src/utils/allergenFormatter');

const Tenant = require('../src/models/zone1_system/Tenant');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const Dish = require('../src/models/zone5_nutrition/Dish');
const { serializeStudent } = require('../src/services/studentCoreService');
const {
  getSchoolAllergiesOverview,
  checkAllergyAndDiseaseConflicts
} = require('../src/services/nutritionService');
const { buildPrincipalDashboardSummary } = require('../src/services/principalDashboardService');
const { getPrincipalAlerts } = require('../src/controllers/principalAlertsController');

describe('[P0-2] Đồng nhất thông tin dị ứng nguyên văn + nhóm chuẩn hóa giữa mọi trang, không mất chất gây dị ứng', () => {
  let mongoServer;
  let tenant;
  let classroom;
  let student26270004;
  let student26270006;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    tenant = await Tenant.create({
      name: 'Trường Mầm non Kiểm thử P0-2',
      code: 'TEST-P02',
      status: 'active'
    });
    classroom = await Classroom.create({
      tenantId: tenant._id,
      name: 'MGL-P02',
      fullName: 'Lớp Mẫu giáo lớn P02',
      ageGroup: '5-6',
      maxSize: 30,
      schoolYear: '2026-2027',
      status: 'active'
    });

    student26270004 = await Student.create({
      tenantId: tenant._id,
      studentCode: '26270004',
      fullName: 'Nguyễn Minh Khoa',
      birthDate: new Date('2021-05-10'),
      gender: 'male',
      classroomId: classroom._id,
      className: classroom.name,
      status: 'enrolled',
      allergies: [{ allergen: 'Cá biển', severity: 'moderate' }],
      parents: [{ fullName: 'Mẹ Khoa', phone: '0912000004', relationship: 'mother', isPrimary: true }]
    });

    student26270006 = await Student.create({
      tenantId: tenant._id,
      studentCode: '26270006',
      fullName: 'Trần Bảo Ngọc',
      birthDate: new Date('2021-08-18'),
      gender: 'female',
      classroomId: classroom._id,
      className: classroom.name,
      status: 'enrolled',
      allergies: [{ allergen: 'Hải sản (tôm, cua, mực)', severity: 'severe' }],
      parents: [{ fullName: 'Bố Ngọc', phone: '0912000006', relationship: 'father', isPrimary: true }]
    });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  test('1. Bóc tách đa nhóm dị nguyên không làm rơi mất "mực" trong "Hải sản (tôm, cua, mực)"', () => {
    expect(resolveAllergenGroups('Cá biển')).toEqual(['fish']);
    expect(resolveAllergenGroups('Hải sản (tôm, cua, mực)')).toEqual(['crustacean', 'mollusc']);
    expect(formatSingleAllergyDisplay({ allergen: 'Cá biển', severity: 'moderate' })).toBe(
      'Cá biển [Nhóm: Cá]'
    );
    expect(formatSingleAllergyDisplay({ allergen: 'Hải sản (tôm, cua, mực)', severity: 'severe' })).toBe(
      'Hải sản (tôm, cua, mực) [Nhóm: Giáp xác, Nhuyễn thể]'
    );
  });

  test('2. Hai học sinh 26270004 và 26270006 hiển thị giống hệt nhau ở Hồ sơ, Điểm danh, Tin nhắn, Hiệu trưởng, Thực đơn và Bếp', async () => {
    const EXPECTED_0004 = 'Cá biển [Nhóm: Cá]';
    const EXPECTED_0006 = 'Hải sản (tôm, cua, mực) [Nhóm: Giáp xác, Nhuyễn thể]';

    // 1. Hồ sơ & Điểm danh & Tin nhắn
    const detail0004 = serializeStudent(student26270004, 'admin', 'detail');
    const detail0006 = serializeStudent(student26270006, 'admin', 'detail');
    const attendance0004 = serializeStudent(student26270004, 'teacher', 'attendance_list');
    const attendance0006 = serializeStudent(student26270006, 'teacher', 'attendance_list');

    expect(formatStudentAllergyLabels(detail0004)).toEqual([EXPECTED_0004]);
    expect(formatStudentAllergyLabels(detail0006)).toEqual([EXPECTED_0006]);
    expect(formatStudentAllergyLabels(attendance0004)).toEqual([EXPECTED_0004]);
    expect(formatStudentAllergyLabels(attendance0006)).toEqual([EXPECTED_0006]);

    // 2. Hiệu trưởng (Overview & Alerts)
    const fakeReq = {
      tenantId: tenant._id,
      tenant,
      user: { _id: new mongoose.Types.ObjectId(), tenantId: tenant._id, role: 'principal', position: 'principal' },
      query: {}
    };
    const principalOverview = await buildPrincipalDashboardSummary(fakeReq);
    const pList = principalOverview.boardingAndKitchen.allergyStudents;
    expect(pList.find((x) => String(x.studentId) === String(student26270004._id)).allergens).toEqual([EXPECTED_0004]);
    expect(pList.find((x) => String(x.studentId) === String(student26270006._id)).allergens).toEqual([EXPECTED_0006]);

    let alertsRes = null;
    await getPrincipalAlerts(fakeReq, {
      status() { return this; },
      json(body) { alertsRes = body; return body; }
    });
    const alertStudents = alertsRes.data.kitchenAlerts.studentsWithAllergies;
    expect(alertStudents.find((x) => String(x.studentId) === String(student26270004._id)).allergens).toEqual([EXPECTED_0004]);
    expect(alertStudents.find((x) => String(x.studentId) === String(student26270006._id)).allergens).toEqual([EXPECTED_0006]);

    // 3. Thực đơn & Bếp (getSchoolAllergiesOverview)
    const kitchenOverview = await getSchoolAllergiesOverview(tenant._id);
    const k0004 = kitchenOverview.students.find((x) => String(x.studentId) === String(student26270004._id));
    const k0006 = kitchenOverview.students.find((x) => String(x.studentId) === String(student26270006._id));
    expect(k0004.allergies.map((a) => a.allergenLabel)).toEqual([EXPECTED_0004]);
    expect(k0006.allergies.map((a) => a.allergenLabel)).toEqual([EXPECTED_0006]);

    // 26270006 phải nằm trong CẢ HAI thùng nhóm dị nguyên crustacean VÀ mollusc
    const crustaceanGroup = kitchenOverview.byAllergen.find((g) => g.allergenCode === 'crustacean');
    const molluscGroup = kitchenOverview.byAllergen.find((g) => g.allergenCode === 'mollusc');
    expect(crustaceanGroup.students.some((s) => String(s.studentId) === String(student26270006._id))).toBe(true);
    expect(molluscGroup.students.some((s) => String(s.studentId) === String(student26270006._id))).toBe(true);
  });

  test('3. Đối chiếu xung đột thực đơn bắt được món Mực (mollusc) cho học sinh 26270006 khai "Hải sản (tôm, cua, mực)"', async () => {
    const squidDish = await Dish.create({
      tenantId: tenant._id,
      name: 'Canh mực nấu dứa',
      category: 'soup',
      allergens: ['mollusc'],
      calories: 120
    });

    const conflicts = await checkAllergyAndDiseaseConflicts(
      classroom._id,
      [
        {
          dayOfWeek: 'monday',
          lunch: {
            soupDishes: [{ dishId: squidDish._id, dishName: squidDish.name, allergens: ['mollusc'] }]
          }
        }
      ],
      tenant._id
    );

    const hit0006 = conflicts.find((c) => String(c.studentId) === String(student26270006._id));
    expect(hit0006).toBeDefined();
    expect(hit0006.allergenCode).toBe('mollusc');
    expect(hit0006.allergenMatched).toBe('Hải sản (tôm, cua, mực) [Nhóm: Giáp xác, Nhuyễn thể]');
  });
});
