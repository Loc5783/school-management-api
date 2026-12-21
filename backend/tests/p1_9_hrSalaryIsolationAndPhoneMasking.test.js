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
const AuditLog = require('../src/models/zone1_system/AuditLog');

describe('[P1-9] Strict HR Salary API Stripping & Payroll Access Isolation', () => {
  let app;
  let tenant;
  let hrUser;
  let hrToken;

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/kindexa_test_p1_9');
    }
    app = assembleSaasApp({ saasMode: 'phase1e' });
  });

  beforeEach(async () => {
    tenant = await Tenant.create({
      name: 'Trường Mầm non Kiểm thử P1-9',
      code: `P19-${Date.now()}`,
      status: 'active',
      enabledModules: ['students', 'classrooms', 'attendance', 'finance', 'hr', 'reports']
    });

    hrUser = await User.create({
      tenantId: tenant._id,
      username: `hr_p19_${Date.now()}`,
      passwordHash: 'hash',
      role: 'hr',
      status: 'active',
      profile: { fullName: 'Trưởng Nhân sự HR' },
      employeeInfo: { position: 'hr' }
    });
    hrToken = generateSchoolUserToken(hrUser, tenant);
  });

  afterEach(async () => {
    if (tenant?._id) {
      await Promise.all([
        AuditLog.deleteMany({ tenantId: tenant._id }),
        Employee.deleteMany({ tenantId: tenant._id }),
        User.deleteMany({ tenantId: tenant._id }),
        Tenant.deleteOne({ _id: tenant._id })
      ]);
    }
  });

  afterAll(async () => {
    await mongoose.disconnect();
  });

  test('1. API danh sách, chi tiết, cập nhật và lịch sử nhân sự tuyệt đối không trả salaryConfig / baseSalary cho HR', async () => {
    const teacherUser = await User.create({
      tenantId: tenant._id,
      username: `gv_p19_${Date.now()}`,
      passwordHash: 'hash',
      role: 'teacher',
      status: 'active',
      profile: { fullName: 'Giáo viên Có Lương' },
      employeeInfo: { position: 'teacher', baseSalary: 12000000 }
    });
    const emp = await Employee.create({
      tenantId: tenant._id,
      userId: teacherUser._id,
      employeeCode: 'NV-P19-01',
      fullName: 'Giáo viên Có Lương',
      position: 'teacher',
      payrollRole: 'teacher',
      status: 'active',
      salaryConfig: { baseSalary: 12000000, positionAllowance: 1500000, lunchAllowance: 600000 }
    });
    await AuditLog.create({
      tenantId: tenant._id,
      actorId: hrUser._id,
      actorUsername: hrUser.username,
      action: 'EMPLOYEE_UPDATED',
      targetType: 'Employee',
      targetId: emp._id,
      before: { baseSalary: 10000000, fullName: 'Tên cũ' },
      after: { baseSalary: 12000000, fullName: 'Giáo viên Có Lương' }
    });

    const listRes = await request(app)
      .get('/api/hr/employees')
      .set('Authorization', `Bearer ${hrToken}`);
    expect(listRes.status).toBe(200);
    const found = listRes.body.data.find((e) => String(e._id) === String(emp._id));
    expect(found).toBeDefined();
    expect(found.salaryConfig).toBeUndefined();
    expect(found.userId?.employeeInfo?.baseSalary).toBeUndefined();

    const detailRes = await request(app)
      .get(`/api/hr/employees/${emp._id}`)
      .set('Authorization', `Bearer ${hrToken}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.salaryConfig).toBeUndefined();

    const updateRes = await request(app)
      .put(`/api/hr/employees/${emp._id}`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ phone: '0912345678', salaryConfig: { baseSalary: 99999999 } });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.salaryConfig).toBeUndefined();
    const afterInDb = await Employee.findById(emp._id).lean();
    expect(afterInDb.salaryConfig.baseSalary).toBe(12000000);

    const historyRes = await request(app)
      .get(`/api/hr/employees/${emp._id}/history`)
      .set('Authorization', `Bearer ${hrToken}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data[0].before.baseSalary).toBeUndefined();
    expect(historyRes.body.data[0].after.baseSalary).toBeUndefined();

    const payrollRes = await request(app)
      .get('/api/hr/payroll?month=12&year=2026')
      .set('Authorization', `Bearer ${hrToken}`);
    expect(payrollRes.status).toBe(403);
  });
});
