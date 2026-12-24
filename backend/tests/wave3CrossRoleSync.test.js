'use strict';

/**
 * Bộ kiểm thử tự động Wave 3 (`BUG-04`, `BUG-05`, `BUG-09`, `BUG-10`, `BUG-11`):
 * - `BUG-04`: Đồng bộ trạng thái cổng bảo vệ (`resolveUnifiedStudentGateStatusMap`) với điểm danh lớp/RFID & đón trả trẻ.
 * - `BUG-05`: Cổng Phụ huynh nhận đúng khay riêng an toàn (`myChildAllergyTrays` + `allergySubstitutions`) mà không rò rỉ dữ liệu bạn cùng lớp.
 * - `BUG-09`: Tổng quan Hiệu trưởng đồng bộ `reportedPresentCount` khi cô giáo chốt sớm báo Bếp & hiển thị `"Toàn trường"` cho thực đơn chung.
 * - `BUG-10`: Báo cáo Tăng trưởng SuperAdmin (`getPlatformGrowthAnalytics`) loại bỏ trường Demo mặc định và khớp 100% KPI toàn hệ thống.
 */

const mongoose = require('mongoose');
const request = require('supertest');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'wave3-test-jwt-secret-key-at-least-32-chars-long!!';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
const testDbBootstrap = require('../src/saas/testDbBootstrap');
const createSaasApp = require('../src/saas/createSaasApp');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const StudentAttendance = require('../src/models/zone3_school/StudentAttendance');
const PickupRecord = require('../src/models/zone3_school/PickupRecord');
const Menu = require('../src/models/zone5_nutrition/Menu');
const MealServing = require('../src/models/zone5_nutrition/MealServing');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');
const { resolveUnifiedStudentGateStatusMap } = require('../src/services/guardGateAttendanceSyncService');
const { buildPrincipalDashboardSummary } = require('../src/services/principalDashboardService');
const {
  getPlatformDashboardAndSchools,
  getPlatformGrowthAnalytics,
  invalidatePlatformDashboardCache
} = require('../src/services/superAdminControlService');
const { getWorkDate } = require('../src/utils/dateHelpers');

let db;
let app;

beforeAll(async () => {
  db = await testDbBootstrap.startTestDb({
    instanceOpts: [{ dbName: 'kindexa_wave3_cross_role_sync_test' }]
  });
  app = createSaasApp({
    mongoUri: db.uri,
    connection: db.connection,
    saasMode: 'phase1e'
  });
});

afterAll(async () => {
  if (db) await db.stop();
});

afterEach(async () => {
  invalidatePlatformDashboardCache();
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
});

describe('Wave 3 — Cross-Role Operational Sync & Analytics Isolation', () => {
  test('[BUG-04] resolveUnifiedStudentGateStatusMap reflects classroom/RFID arrival & pickup departure', async () => {
    const tenantId = new mongoose.Types.ObjectId();
    const classId = new mongoose.Types.ObjectId();
    const todayKey = getWorkDate(new Date());

    const [sArrived, sDeparted, sUnmarked] = await Student.create([
      { tenantId, studentCode: 'HS-01', fullName: 'Bé Đã Vào Lớp', birthDate: new Date('2022-05-01'), gender: 'male', classroomId: classId, status: 'enrolled' },
      { tenantId, studentCode: 'HS-02', fullName: 'Bé Đã Về', birthDate: new Date('2022-06-01'), gender: 'female', classroomId: classId, status: 'enrolled' },
      { tenantId, studentCode: 'HS-03', fullName: 'Bé Chưa Đến', birthDate: new Date('2022-07-01'), gender: 'male', classroomId: classId, status: 'enrolled' }
    ]);

    await StudentAttendance.create([
      { tenantId, studentId: sArrived._id, studentName: sArrived.fullName, classroomId: classId, className: 'Lớp Mầm 1', attendDate: new Date(), attendanceDateKey: todayKey, status: 'present', checkInTime: new Date() },
      { tenantId, studentId: sDeparted._id, studentName: sDeparted.fullName, classroomId: classId, className: 'Lớp Mầm 1', attendDate: new Date(), attendanceDateKey: todayKey, status: 'present', checkInTime: new Date() }
    ]);

    await PickupRecord.create({
      tenantId,
      studentId: sDeparted._id,
      studentName: sDeparted.fullName,
      classroomId: classId,
      className: 'Lớp Mầm 1',
      pickupDate: todayKey,
      status: 'confirmed',
      confirmedAt: new Date(),
      requesterId: new mongoose.Types.ObjectId(),
      requesterName: 'Cô Giáo Lớp Mầm 1',
      picker: { pickerId: new mongoose.Types.ObjectId(), fullName: 'Mẹ Bé', relationship: 'Mẹ', phone: '0912345678' }
    });

    const map = await resolveUnifiedStudentGateStatusMap({
      tenantFilter: { tenantId },
      studentIds: [sArrived._id, sDeparted._id, sUnmarked._id],
      dateKey: todayKey
    });

    expect(map.get(String(sArrived._id)).gateStatus).toBe('arrival');
    expect(map.get(String(sArrived._id)).gateStatusLabel).toBe('Đang ở trường');
    expect(map.get(String(sDeparted._id)).gateStatus).toBe('departure');
    expect(map.get(String(sDeparted._id)).gateStatusLabel).toBe('Đã bàn giao rời trường');
    expect(map.get(String(sUnmarked._id)).gateStatus).toBe('not_recorded');
  });

  test('[BUG-05] GET /api/v1/nutrition/menus returns myChildAllergyTrays for parent without leaking classmates', async () => {
    const tenant = await Tenant.create({
      code: 'TRG-W3-P05',
      name: 'Trường Mầm non Wave 3',
      status: 'active',
      subscriptionPlan: 'professional',
      config: { moduleGateConfigured: false }
    });
    const cls = await Classroom.create({
      tenantId: tenant._id,
      name: 'MGN-1',
      ageGroup: '3-4',
      schoolYear: '2026-2027',
      status: 'active'
    });
    const [myChild, otherChild] = await Student.create([
      {
        tenantId: tenant._id,
        studentCode: '26270101',
        fullName: 'Bé Của Phụ Huynh A',
        birthDate: new Date('2022-04-10'),
        gender: 'female',
        classroomId: cls._id,
        className: cls.name,
        status: 'enrolled',
        allergies: [{ allergen: 'crustacean', severity: 'severe', note: 'Hải sản (tôm, cua)' }]
      },
      {
        tenantId: tenant._id,
        studentCode: '26270102',
        fullName: 'Bé Của Phụ Huynh Khác',
        birthDate: new Date('2022-05-10'),
        gender: 'male',
        classroomId: cls._id,
        className: cls.name,
        status: 'enrolled',
        allergies: [{ allergen: 'milk', severity: 'moderate' }]
      }
    ]);

    const parentUser = await User.create({
      tenantId: tenant._id,
      username: 'ph_wave3_a',
      passwordHash: 'HashedPass@123456',
      role: 'parent',
      status: 'active',
      profile: { fullName: 'Phụ Huynh A' },
      parentInfo: { studentIds: [myChild._id] }
    });

    await Menu.create({
      tenantId: tenant._id,
      classroomId: cls._id,
      className: cls.name,
      schoolYear: '2026-2027',
      weekNumber: 52,
      startDate: new Date('2026-12-21T00:00:00.000+07:00'),
      endDate: new Date('2026-12-25T23:59:59.999+07:00'),
      status: 'published',
      menuScope: 'school_wide',
      allergySubstitutions: [
        {
          allergen: 'crustacean',
          dishName: 'Tôm sú rim thịt',
          replacementDishName: 'Cơm mềm & Thịt heo viên hầm củ quả'
        }
      ],
      allergyWarnings: [
        {
          studentId: myChild._id,
          studentName: myChild.fullName,
          dayOfWeek: 'monday',
          mealType: 'lunch',
          dishName: 'Tôm sú rim thịt',
          allergenCode: 'crustacean',
          replacementDishName: 'Cơm mềm & Thịt heo viên hầm củ quả',
          resolutionMode: 'replacement_dish'
        },
        {
          studentId: otherChild._id,
          studentName: otherChild.fullName,
          dayOfWeek: 'monday',
          mealType: 'afternoonSnack',
          dishName: 'Sữa tươi tiệt trùng',
          allergenCode: 'milk',
          replacementDishName: 'Sữa đậu nành ấm',
          resolutionMode: 'replacement_dish'
        }
      ],
      days: []
    });

    const token = generateSchoolUserToken(parentUser, tenant);
    const res = await request(app)
      .get(`/api/nutrition/menus?classroomId=${cls._id}`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    const returnedMenu = res.body.data[0];
    expect(returnedMenu.allergyWarnings).toBeUndefined();
    expect(returnedMenu.myChildAllergyTrays).toHaveLength(1);
    expect(returnedMenu.myChildAllergyTrays[0].replacementDishName).toBe('Cơm mềm & Thịt heo viên hầm củ quả');
    expect(String(returnedMenu.myChildAllergyTrays[0].studentId)).toBe(String(myChild._id));
  });

  test('[BUG-09] buildPrincipalDashboardOverview counts teacher reportedPresentCount & shows Toàn trường menu scope', async () => {
    const tenant = await Tenant.create({
      code: 'TRG-W3-P09',
      name: 'Trường BGH Wave 3',
      status: 'active',
      subscriptionPlan: 'professional'
    });
    const principal = await User.create({
      tenantId: tenant._id,
      username: 'ht_wave3',
      passwordHash: 'HashedPass@123456',
      role: 'principal',
      status: 'active',
      profile: { fullName: 'Hiệu trưởng Wave 3' }
    });
    const [cls1, cls2] = await Classroom.create([
      { tenantId: tenant._id, name: 'QA-MGN1', ageGroup: '3-4', schoolYear: '2026-2027', status: 'active' },
      { tenantId: tenant._id, name: 'QA-MGL2', ageGroup: '5-6', schoolYear: '2026-2027', status: 'active' }
    ]);
    await Student.create({
      tenantId: tenant._id,
      studentCode: '26270901',
      fullName: 'Bé Lớp 1',
      birthDate: new Date('2022-03-01'),
      gender: 'male',
      classroomId: cls1._id,
      className: cls1.name,
      status: 'enrolled'
    });

    const todayKey = getWorkDate(new Date());
    await MealServing.create({
      tenantId: tenant._id,
      dateKey: todayKey,
      classroomId: cls1._id,
      reportedPresentCount: 3,
      plannedAtCook: null,
      cookedCount: null
    });

    const now = new Date();
    const weekStart = new Date(now.getTime() - 2 * 86400000);
    const weekEnd = new Date(now.getTime() + 3 * 86400000);
    await Menu.create([
      {
        tenantId: tenant._id,
        classroomId: cls2._id,
        className: 'QA-MGL2',
        schoolYear: '2026-2027',
        weekNumber: 52,
        menuScope: 'school_wide',
        sharedGroupKey: 'SHARED:2026-2027:W52:school_wide',
        startDate: weekStart,
        endDate: weekEnd,
        status: 'published',
        days: []
      },
      {
        tenantId: tenant._id,
        classroomId: cls1._id,
        className: 'QA-MGN1',
        schoolYear: '2026-2027',
        weekNumber: 52,
        menuScope: 'school_wide',
        sharedGroupKey: 'SHARED:2026-2027:W52:school_wide',
        startDate: weekStart,
        endDate: weekEnd,
        status: 'published',
        days: []
      }
    ]);

    const overview = await buildPrincipalDashboardSummary({
      tenantId: tenant._id,
      tenant,
      user: principal,
      query: {}
    });

    expect(overview.boardingAndKitchen.plannedMealsToday).toBe(3);
    expect(overview.boardingAndKitchen.cookedMealsToday).toBe(0);
    expect(overview.boardingAndKitchen.activeMenuName).toContain('Toàn trường');
    const cls1Row = overview.studentsAndAttendance.byClass.find((c) => c.className === 'QA-MGN1');
    expect(cls1Row.mealServing.reportedPresentCount).toBe(3);
    expect(cls1Row.mealServing.cookedCount).toBeNull();
  });

  test('[BUG-10] getPlatformGrowthAnalytics & roleDistribution exclude hidden Demo tenants by default', async () => {
    const [realTenant, demoTenant] = await Tenant.create([
      { code: 'REAL-01', name: 'Trường Thật 01', status: 'active', isDemoTenant: false, subscriptionPlan: 'professional' },
      { code: 'TRG-DEMO-01', name: 'Trường Thử Nghiệm Demo', status: 'active', isDemoTenant: true, subscriptionPlan: 'professional' }
    ]);

    await User.create([
      { tenantId: realTenant._id, username: 'admin_real01', passwordHash: 'Hash@123456', role: 'admin', status: 'active', profile: { fullName: 'Admin Thật' } },
      { tenantId: demoTenant._id, username: 'admin_demo01', passwordHash: 'Hash@123456', role: 'admin', status: 'active', profile: { fullName: 'Admin Demo' } }
    ]);
    await Student.create([
      { tenantId: realTenant._id, classroomId: new mongoose.Types.ObjectId(), studentCode: 'R-01', fullName: 'Học Sinh Thật', birthDate: new Date('2022-01-01'), gender: 'male', status: 'enrolled' },
      { tenantId: demoTenant._id, classroomId: new mongoose.Types.ObjectId(), studentCode: 'D-01', fullName: 'Học Sinh Demo', birthDate: new Date('2022-01-01'), gender: 'female', status: 'enrolled' }
    ]);

    const [dashboardDefault, growthDefault, growthWithDemo] = await Promise.all([
      getPlatformDashboardAndSchools({ bypassCache: true, includeDemo: false }),
      getPlatformGrowthAnalytics({ range: '12m', includeDemo: false }),
      getPlatformGrowthAnalytics({ range: '12m', includeDemo: true })
    ]);

    const lastPointDefault = growthDefault.timeline[growthDefault.timeline.length - 1];
    const lastPointWithDemo = growthWithDemo.timeline[growthWithDemo.timeline.length - 1];
    const adminRoleDefault = dashboardDefault.roleDistribution.find((r) => r.role === 'admin');

    expect(dashboardDefault.summary.totalSchools).toBe(1);
    expect(adminRoleDefault.active).toBe(1);
    expect(lastPointDefault.cumulativeSchools).toBe(1);
    expect(lastPointDefault.cumulativeStudents).toBe(1);
    expect(lastPointWithDemo.cumulativeSchools).toBe(2);
    expect(lastPointWithDemo.cumulativeStudents).toBe(2);
  });
});
