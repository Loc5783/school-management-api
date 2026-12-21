'use strict';

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
process.env.SAAS_MODE = 'phase1e';

const mongoose = require('mongoose');
const request = require('supertest');
const assembleSaasApp = require('../src/saas/assembleSaasApp');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const Employee = require('../src/models/zone2_hr/Employee');
const KitchenStaff = require('../src/models/zone5_nutrition/KitchenStaff');

describe('[P1-8] Automatic HR-to-Kitchen Team Sync & Unconfigured Salary Count on Accounting', () => {
  let app;
  let tenant;
  let accountantToken;

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/kindexa_test_p1_8');
    }
    app = assembleSaasApp({ saasMode: 'phase1e' });
  });

  beforeEach(async () => {
    tenant = await Tenant.create({
      name: 'Trường Mầm non Kiểm thử P1-8',
      code: `P18-${Date.now()}`,
      status: 'active',
      enabledModules: ['students', 'classrooms', 'attendance', 'nutrition', 'finance', 'hr', 'reports']
    });

    const accountantUser = await User.create({
      tenantId: tenant._id,
      username: `kt_p18_${Date.now()}`,
      passwordHash: 'hash',
      role: 'accountant',
      status: 'active',
      profile: { fullName: 'Kế toán P1-8' }
    });

    accountantToken = generateSchoolUserToken(accountantUser, tenant);
  });

  afterEach(async () => {
    if (tenant?._id) {
      await Promise.all([
        KitchenStaff.deleteMany({ tenantId: tenant._id }),
        Employee.deleteMany({ tenantId: tenant._id }),
        User.deleteMany({ tenantId: tenant._id }),
        Tenant.deleteOne({ _id: tenant._id })
      ]);
    }
  });

  afterAll(async () => {
    await mongoose.disconnect();
  });

  test('1. GET /api/nutrition/staff tự động lấy 2 Trưởng bếp từ hồ sơ Employee mà không cần bấm Đồng bộ', async () => {
    const chefUser = await User.create({
      tenantId: tenant._id,
      username: `chef_p18_${Date.now()}`,
      passwordHash: 'hash',
      role: 'chef',
      status: 'active',
      profile: { fullName: 'Bếp trưởng 1' }
    });
    const chefToken = generateSchoolUserToken(chefUser, tenant);

    await Employee.insertMany([
      {
        tenantId: tenant._id,
        userId: chefUser._id,
        employeeCode: 'NV-BEP-01',
        fullName: 'Bếp trưởng 1',
        position: 'head_chef',
        payrollRole: 'chef',
        status: 'active'
      },
      {
        tenantId: tenant._id,
        employeeCode: 'NV-BEP-02',
        fullName: 'Bếp trưởng 2',
        position: 'head_chef',
        payrollRole: 'chef',
        status: 'active'
      }
    ]);

    const res = await request(app)
      .get('/api/nutrition/staff')
      .set('Authorization', `Bearer ${chefToken}`);

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    expect(res.body.data.map((s) => s.fullName)).toEqual(
      expect.arrayContaining(['Bếp trưởng 1', 'Bếp trưởng 2'])
    );
  });

  test('2. GET /api/hr/payroll trả đúng salaryReviewCount = 10 khi 10 nhân sự chưa thiết lập mức lương dù chưa tạo bảng lương', async () => {
    const docs = Array.from({ length: 10 }, (_, idx) => ({
      tenantId: tenant._id,
      employeeCode: `NV-P18-${idx + 1}`,
      fullName: `Nhân sự ${idx + 1}`,
      position: 'teacher',
      payrollRole: 'teacher',
      status: 'active',
      salaryConfig: { baseSalary: 0 }
    }));
    await Employee.insertMany(docs);

    const res = await request(app)
      .get('/api/hr/payroll?month=12&year=2026')
      .set('Authorization', `Bearer ${accountantToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.payrolls).toHaveLength(0);
    expect(res.body.data.summary.unconfiguredSalaryCount).toBe(10);
    expect(res.body.data.summary.salaryReviewCount).toBe(10);
  });
});
