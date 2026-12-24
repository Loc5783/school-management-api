'use strict';

/**
 * Bộ kiểm thử tự động Wave 5 (`BUG-13`, `BUG-14`, `BUG-15`, `BUG-17`, `BUG-18`, `BUG-21`):
 * - `BUG-13`: Chuẩn hóa tên trường giữ nguyên `[QA-TEST]`, viết hoa `Kindexa` & từ viết tắt `QA` / `CN`.
 * - `BUG-14`: Kế toán (`/api/finance/procurement-overview`) nhìn thấy cả đề xuất `approved` / `approved_l2`.
 * - `BUG-15`: Bảng lương miễn trích BHXH `10.5%` (`0 đ`) khi nhân sự có `>= 14` ngày không hưởng lương trong tháng.
 * - `BUG-17`: Bảng chấm công đánh dấu ngày trước khi nhận việc là `PRE_HIRE` (`Chưa nhận việc`, không hiện bù công).
 * - `BUG-18`: Khử trùng lặp `todayConflicts` khi 1 món ăn chứa nhiều nhóm dị nguyên của cùng 1 trẻ.
 * - `BUG-21`: Nhật ký trường không lặp `reason · reason` và Việt hóa `InternalAnnouncement` → `Thông báo nội bộ`.
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'wave5-test-jwt-secret-key-at-least-32-chars-long!!';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';

const mongoose = require('mongoose');
const request = require('supertest');
const testDbBootstrap = require('../src/saas/testDbBootstrap');
const createSaasApp = require('../src/saas/createSaasApp');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const AuditLog = require('../src/models/zone1_system/AuditLog');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const Dish = require('../src/models/zone5_nutrition/Dish');
const Menu = require('../src/models/zone5_nutrition/Menu');
const ProcurementRequest = require('../src/models/zone6_procurement/ProcurementRequest');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');
const { normalizeVietnameseSchoolName } = require('../src/utils/tenantNameNormalizer');
const { resolveMonthlyEmployeeInsuranceDeduction } = require('../src/services/payrollInsuranceRuleHelper');
const { evaluateDailyTimesheetEntry } = require('../src/modules/timesheet/services/timesheetCalculation.service');
const { calculateDailyServingPlan } = require('../src/services/nutritionService');
const { listSchoolOperationalLogs } = require('../src/services/superAdminControlService');

let db;
let app;

beforeAll(async () => {
  db = await testDbBootstrap.startTestDb({
    instanceOpts: [{ dbName: 'kindexa_wave5_domain_fixes_test' }]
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
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
});

describe('Wave 5 — Domain Edge Cases & Business Rules', () => {
  test('[BUG-13] normalizeVietnameseSchoolName preserves [QA-TEST], Kindexa brand & QA/CN acronyms', () => {
    expect(normalizeVietnameseSchoolName('[QA-TEST] trường mầm non kindexa qa')).toBe(
      '[QA-TEST] Trường Mầm non Kindexa QA'
    );
    expect(normalizeVietnameseSchoolName('cao đẳng hàng hải việt nam cn 2')).toBe(
      'Cao đẳng Hàng hải Việt Nam CN 2'
    );
  });

  test('[BUG-14] GET /api/finance/procurement-overview includes approved & approved_l2 proposals', async () => {
    const tenant = await Tenant.create({
      code: 'TRG-W5-FIN',
      name: 'Trường Kế Toán Wave 5',
      status: 'active',
      subscriptionPlan: 'professional'
    });
    const accountant = await User.create({
      tenantId: tenant._id,
      username: 'kt_wave5',
      passwordHash: 'Hash@123456',
      role: 'accountant',
      status: 'active',
      profile: { fullName: 'Kế toán Wave 5' }
    });

    const now = new Date();
    const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = now.getUTCFullYear();
    await ProcurementRequest.create([
      {
        tenantId: tenant._id,
        requesterId: accountant._id,
        requesterName: 'Cô Giáo Lớp Mầm',
        requesterDepartment: 'Lớp Mầm 1',
        category: 'stationery',
        reason: 'Mua học cụ Montessori cho lớp Mầm 1',
        items: [{ itemName: 'Bộ thẻ học liệu', quantity: 3, unit: 'bộ', estimatedPrice: 300000, totalEstimated: 900000 }],
        totalEstimatedCost: 900000,
        status: 'approved_l2'
      },
      {
        tenantId: tenant._id,
        requesterId: accountant._id,
        requesterName: 'Cô Giáo Lớp Chồi',
        requesterDepartment: 'Lớp Chồi 2',
        category: 'stationery',
        reason: 'Mua bộ xếp hình gỗ (chưa gán sẵn totalEstimatedCost)',
        items: [{ itemName: 'Xếp hình gỗ', quantity: 2, unit: 'bộ', estimatedPrice: 450000 }],
        totalEstimatedCost: 0,
        status: 'approved_l2'
      }
    ]);

    const token = generateSchoolUserToken(accountant, tenant);
    const res = await request(app)
      .get(`/api/finance/procurement-overview?period=${mm}-${yyyy}`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.requests).toHaveLength(2);
    expect(res.body.data.pendingEstimate).toBe(1800000);
  });

  test('[BUG-15] resolveMonthlyEmployeeInsuranceDeduction exempts BHXH when >= 14 unpaid days in month', () => {
    const exempt = resolveMonthlyEmployeeInsuranceDeduction({
      baseSalary: 9500000,
      standardWorkDays: 26,
      actualWorkDays: 1,
      paidLeaveDays: 0
    });
    expect(exempt.insuranceDeduction).toBe(0);
    expect(exempt.isExemptByUnpaidDays).toBe(true);
    expect(exempt.insuranceBasisNote).toContain('Miễn trích BHXH');

    const charged = resolveMonthlyEmployeeInsuranceDeduction({
      baseSalary: 10000000,
      standardWorkDays: 26,
      actualWorkDays: 20,
      paidLeaveDays: 0
    });
    expect(charged.insuranceDeduction).toBe(1050000);
    expect(charged.isExemptByUnpaidDays).toBe(false);
  });

  test('[BUG-17] evaluateDailyTimesheetEntry marks pre-hire dates as PRE_HIRE without correction button', () => {
    const preHire = evaluateDailyTimesheetEntry({
      dateKey: '2026-12-05',
      todayKey: '2026-12-24',
      hireDateKey: '2026-12-20'
    });
    expect(preHire.statusCode).toBe('PRE_HIRE');
    expect(preHire.statusLabel).toBe('Chưa nhận việc');
    expect(preHire.canRequestCorrection).toBe(false);

    const postHireAbsent = evaluateDailyTimesheetEntry({
      dateKey: '2026-12-22',
      todayKey: '2026-12-24',
      hireDateKey: '2026-12-20'
    });
    expect(postHireAbsent.statusCode).toBe('ABSENT');
    expect(postHireAbsent.canRequestCorrection).toBe(true);
  });

  test('[BUG-18] calculateDailyServingPlan deduplicates todayConflicts for multi-code seafood allergy on same dish', async () => {
    const tenant = await Tenant.create({ code: 'TRG-W5-NUT', name: 'Trường Bếp Wave 5', status: 'active' });
    const cls = await Classroom.create({ tenantId: tenant._id, name: 'MGN-W5', ageGroup: '3-4', schoolYear: '2026-2027', status: 'active' });
    const stu = await Student.create({
      tenantId: tenant._id,
      studentCode: '26275001',
      fullName: 'Bé Hải An',
      birthDate: new Date('2022-05-10'),
      gender: 'female',
      classroomId: cls._id,
      className: cls.name,
      status: 'enrolled',
      allergies: [{ allergen: 'Khác', severity: 'severe', note: 'Hải sản (tôm, cua, mực)' }]
    });
    const dish = await Dish.create({
      tenantId: tenant._id,
      name: 'Hải sản tôm mực xào rau củ',
      category: 'stir_fry',
      allergens: ['crustacean', 'mollusc']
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
      days: [
        {
          dayOfWeek: 'monday',
          lunch: {
            stirFryDishes: [{ dishId: dish._id, dishName: dish.name, allergens: ['crustacean', 'mollusc'] }]
          }
        }
      ]
    });

    const plan = await calculateDailyServingPlan('2026-12-21', [cls._id], tenant._id);
    const expectedStu = plan.classBreakdown[0].expectedAllergyStudents.find(
      (s) => String(s.studentId) === String(stu._id)
    );
    expect(expectedStu.todayConflicts).toHaveLength(1);
  });

  test('[BUG-21] listSchoolOperationalLogs deduplicates reason and translates InternalAnnouncement', async () => {
    const tenant = await Tenant.create({ code: 'TRG-W5-LOG', name: 'Trường Log Wave 5', status: 'active' });
    const dummyActorId = new mongoose.Types.ObjectId();
    const dummyTargetId = String(new mongoose.Types.ObjectId());
    await AuditLog.create([
      {
        tenantId: tenant._id,
        actorId: dummyActorId,
        actorUsername: '@admin_w5',
        actorRole: 'admin',
        action: 'INTERNAL_ANNOUNCEMENT_SENT',
        targetType: 'InternalAnnouncement',
        targetId: dummyTargetId,
        reason: ''
      },
      {
        tenantId: tenant._id,
        actorId: dummyActorId,
        actorUsername: 'ht_w5',
        actorRole: 'principal',
        action: 'MENU_SELF_APPROVED_WITH_REASON',
        targetType: 'Menu',
        targetId: dummyTargetId,
        reason: 'Kiêm nhiệm duyệt thực đơn tuần 52'
      }
    ]);

    const res = await listSchoolOperationalLogs({ logType: 'school_audit', schoolId: String(tenant._id) });
    const annLog = res.items.find((i) => i.action === 'INTERNAL_ANNOUNCEMENT_SENT');
    const menuLog = res.items.find((i) => i.action === 'MENU_SELF_APPROVED_WITH_REASON');

    expect(annLog.actorUsername).toBe('admin_w5');
    expect(annLog.summary).toBe('Đối tượng: Thông báo nội bộ');
    expect(menuLog.summary).toBe('Kiêm nhiệm duyệt thực đơn tuần 52');
  });
});
