'use strict';

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
process.env.SAAS_MODE = 'phase1e';

const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const assembleSaasApp = require('../src/saas/assembleSaasApp');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const Employee = require('../src/models/zone2_hr/Employee');
const AttendanceRecord = require('../src/models/zone2_hr/AttendanceRecord');
const Payroll = require('../src/models/zone2_hr/Payroll');
const { startOfWorkDate, DEFAULT_SCHOOL_TIMEZONE } = require('../src/utils/dateHelpers');

describe('Phân quyền HR vs Kế toán, Bảng Chấm Công Tháng (0.5/1.0 công) & Bảng Công Cá Nhân', () => {
  let replSet;
  let app;
  let tenant;
  let adminUser;
  let hrUser;
  let accountantUser;
  let teacherUser;
  let teacherEmp;

  const authHeader = (user) => ({
    Authorization: `Bearer ${generateSchoolUserToken(user, tenant)}`
  });

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' }
    });
    await mongoose.connect(replSet.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      Tenant.deleteMany({}),
      User.deleteMany({}),
      Employee.deleteMany({}),
      AttendanceRecord.deleteMany({}),
      Payroll.deleteMany({})
    ]);

    tenant = await Tenant.create({
      name: 'Trường Mầm non Sao Sáng',
      code: 'SAOSANG-TEST',
      status: 'active',
      enabledModules: ['hr', 'timekeeping', 'finance', 'accounts', 'classrooms', 'students', 'attendance']
    });

    [adminUser, hrUser, accountantUser, teacherUser] = await Promise.all([
      User.create({
        tenantId: tenant._id,
        username: 'admin_saosang',
        passwordHash: 'x',
        role: 'admin',
        status: 'active',
        profile: { fullName: 'Admin Vận hành' }
      }),
      User.create({
        tenantId: tenant._id,
        username: 'hr_saosang',
        passwordHash: 'x',
        role: 'hr',
        status: 'active',
        profile: { fullName: 'Đỗ Phương Thảo (HR)' }
      }),
      User.create({
        tenantId: tenant._id,
        username: 'kt_saosang',
        passwordHash: 'x',
        role: 'accountant',
        status: 'active',
        profile: { fullName: 'Phạm Hải Yến (Kế toán)' }
      }),
      User.create({
        tenantId: tenant._id,
        username: 'gv_saosang',
        passwordHash: 'x',
        role: 'teacher',
        status: 'active',
        profile: { fullName: 'Cô Nguyễn Thị Mai' }
      })
    ]);

    await Employee.create({
      tenantId: tenant._id,
      userId: hrUser._id,
      employeeCode: '1',
      fullName: 'Đỗ Phương Thảo (HR)',
      position: 'hr',
      payrollRole: 'hr',
      status: 'active',
      salaryConfig: { baseSalary: 11000000, positionAllowance: 500000, lunchAllowance: 600000 }
    });

    teacherEmp = await Employee.create({
      tenantId: tenant._id,
      userId: teacherUser._id,
      employeeCode: '2',
      fullName: 'Cô Nguyễn Thị Mai',
      position: 'teacher',
      payrollRole: 'teacher',
      status: 'active',
      salaryConfig: { baseSalary: 0, positionAllowance: 0, lunchAllowance: 0 }
    });

    // Ngày 02/12/2026 (Thứ 4): làm cả ngày 07:30 -> 17:00 (trừ trưa 12:00-13:00 = 8.5h HC -> 1.0 công)
    // Ngày 03/12/2026 (Thứ 5): chỉ làm ca chiều 13:00 -> 17:00 (4.0h HC -> 0.5 công)
    await AttendanceRecord.insertMany([
      {
        tenantId: tenant._id,
        userId: teacherUser._id,
        employeeName: 'Cô Nguyễn Thị Mai',
        workDate: startOfWorkDate('2026-12-02', DEFAULT_SCHOOL_TIMEZONE),
        checkInTime: new Date('2026-12-02T07:30:00+07:00'),
        checkOutTime: new Date('2026-12-02T17:00:00+07:00'),
        workday: 1,
        status: 'present',
        finalized: true
      },
      {
        tenantId: tenant._id,
        userId: teacherUser._id,
        employeeName: 'Cô Nguyễn Thị Mai',
        workDate: startOfWorkDate('2026-12-03', DEFAULT_SCHOOL_TIMEZONE),
        checkInTime: new Date('2026-12-03T13:00:00+07:00'),
        checkOutTime: new Date('2026-12-03T17:00:00+07:00'),
        workday: 0.5,
        status: 'present',
        finalized: true
      }
    ]);
  });

  test('1. HR xem được Bảng chấm công tháng (1.0 + 0.5 = 1.5 công, giờ HC trừ trưa) nhưng bị chặn 403 tuyệt đối khỏi Bảng tính lương & ẩn mức lương nhân sự', async () => {
    const tsRes = await request(app)
      .get('/api/v1/timekeeping/timesheet/monthly?month=12&year=2026')
      .set(authHeader(hrUser))
      .expect(200);

    expect(tsRes.body.data.period.standardWorkDays).toBe(27);
    const maiRow = tsRes.body.data.rows.find((r) => r.employeeCode === '2');
    expect(maiRow).toBeDefined();
    expect(maiRow.workCong).toBe(1.5);
    expect(maiRow.totalCong).toBe(1.5);
    expect(maiRow.normalHours).toBe(12.5);
    expect(maiRow.baseSalary).toBeUndefined();
    expect(maiRow.salaryConfig).toBeUndefined();

    // HR không thấy salaryConfig trong GET /hr/employees
    const empRes = await request(app).get('/api/v1/hr/employees').set(authHeader(hrUser)).expect(200);
    expect(empRes.body.data.every((e) => e.salaryConfig === undefined)).toBe(true);

    // HR bị chặn 403 trên toàn bộ endpoint Bảng tính lương & Định mức lương
    await request(app).get('/api/v1/hr/payroll?month=12&year=2026').set(authHeader(hrUser)).expect(403);
    await request(app)
      .post('/api/v1/hr/payroll/generate')
      .set(authHeader(hrUser))
      .send({ month: 12, year: 2026 })
      .expect(403);
    await request(app).get('/api/v1/timekeeping/payroll-salary-configs').set(authHeader(hrUser)).expect(403);
  });

  test('2. Kế toán thiết lập định mức lương hợp đồng, đối chiếu Bảng chấm công tháng và tính Bảng lương thành công', async () => {
    await request(app)
      .patch(`/api/v1/timekeeping/payroll-salary-configs/${teacherEmp._id}`)
      .set(authHeader(accountantUser))
      .send({
        baseSalary: 10400000,
        positionAllowance: 500000,
        lunchAllowance: 650000,
        standardWorkDays: 26
      })
      .expect(200);

    const genRes = await request(app)
      .post('/api/v1/hr/payroll/generate')
      .set(authHeader(accountantUser))
      .send({ month: 12, year: 2026 })
      .expect(200);

    expect(genRes.body.data.results.some((r) => r.employee === 'Cô Nguyễn Thị Mai')).toBe(true);

    const listRes = await request(app)
      .get('/api/v1/hr/payroll?month=12&year=2026')
      .set(authHeader(accountantUser))
      .expect(200);
    expect(listRes.body.data.payrolls.length).toBe(2);
  });

  test('3. Giáo viên xem được Bảng chấm công cá nhân của chính mình (/timesheet/me), còn Admin trường được miễn chấm công (403)', async () => {
    const myRes = await request(app)
      .get('/api/v1/timekeeping/timesheet/me?month=12&year=2026')
      .set(authHeader(teacherUser))
      .expect(200);

    expect(myRes.body.data.timesheet.fullName).toBe('Cô Nguyễn Thị Mai');
    expect(myRes.body.data.timesheet.totalCong).toBe(1.5);
    expect(myRes.body.data.timesheet.days).toHaveLength(31);

    await request(app)
      .get('/api/v1/timekeeping/timesheet/me?month=12&year=2026')
      .set(authHeader(adminUser))
      .expect(403);
  });

  test('4. Đường dẫn /api/timekeeping/timesheet/* hoạt động mượt với cả gói HR độc lập (không cần bật Máy khuôn mặt) và không chặn Webhook phần cứng', async () => {
    await Tenant.updateOne(
      { _id: tenant._id },
      {
        $set: {
          'config.moduleGateConfigured': true,
          enabledModules: ['classrooms', 'students', 'attendance', 'accounts', 'reports', 'notifications', 'hr']
        }
      }
    );

    const hrOnlyRes = await request(app)
      .get('/api/timekeeping/timesheet/monthly?month=12&year=2026')
      .set(authHeader(hrUser))
      .expect(200);
    expect(hrOnlyRes.body.data.rows.length).toBe(2);

    const meRes = await request(app)
      .get('/api/timekeeping/timesheet/me?month=12&year=2026')
      .set(authHeader(teacherUser))
      .expect(200);
    expect(meRes.body.data.timesheet.totalCong).toBe(1.5);
  });
});
