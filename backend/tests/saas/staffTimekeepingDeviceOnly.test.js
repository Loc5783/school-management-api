'use strict';

/**
 * Quy định chấm công nhân sự: KHÔNG tự chấm trên Web.
 * - Nhân sự chấm công qua máy khuôn mặt / Trạm Check-in tại trường (chung với học sinh).
 * - Quên chấm → gửi Phiếu bổ sung công → Nhân sự (HR) hoặc Hiệu trưởng duyệt.
 * - HR không được duyệt phiếu của chính mình hoặc của Ban Giám hiệu / Admin.
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.PLATFORM_JWT_SECRET = 'platform-test-secret-long-enough-for-superadmin-12345';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
delete process.env.ALLOW_WEB_SELF_PUNCH;
jest.setTimeout(90000);

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const assembleSaasApp = require('../../src/saas/assembleSaasApp');
const PlatformAdmin = require('../../src/models/zone1_system/PlatformAdmin');
const { generatePlatformAdminToken } = require('../../src/saas/utils/saasJwt');
const { getWorkDate, addWorkDays } = require('../../src/utils/dateHelpers');

const resolveRecentWeekday = () => {
  let candidate = addWorkDays(getWorkDate(), -1);
  for (let i = 0; i < 5; i += 1) {
    const dow = new Date(`${candidate}T00:00:00Z`).getUTCDay();
    if (dow >= 1 && dow <= 5) return candidate;
    candidate = addWorkDays(candidate, -1);
  }
  return candidate;
};

describe('Chấm công nhân sự chỉ qua máy — bổ sung công do HR / Hiệu trưởng duyệt', () => {
  let mongoServer;
  let app;
  const tokens = {};
  const schoolCode = 'TRG-CHAMCONG';

  const login = async (username, password) => {
    const res = await request(app).post('/api/auth/login').send({ username, password, schoolCode });
    expect(res.status).toBe(200);
    return res.body.token;
  };
  const createStaff = (code, fullName, position, role, username, phone, idCard) =>
    request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        employeeCode: code,
        fullName,
        position,
        phone,
        email: `${username}@chamcong.edu.vn`,
        idCard,
        salaryConfig: { baseSalary: 9000000 },
        createAccount: true,
        accountUsername: username,
        accountPassword: 'MatKhau@2026',
        accountRole: role
      });
  const submitCorrection = (token, workDate) =>
    request(app)
      .post('/api/timekeeping/corrections')
      .set('Authorization', `Bearer ${token}`)
      .send({ workDate, adjustmentType: 'MISSING_CHECK_IN', requestedTime: '07:30', reason: 'Quên quét khuôn mặt khi đến trường đón trẻ' });

  beforeAll(async () => {
    mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(mongoServer.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });

    const superAdmin = await PlatformAdmin.create({
      username: 'admin_chamcong',
      passwordHash: await bcrypt.hash('SuperAdmin@2026Strong!', 10),
      totpSecret: 'JBSWY3DPEHPK3PXP',
      role: 'platform_lead',
      status: 'active'
    });
    const schoolRes = await request(app)
      .post('/api/multi-school/schools')
      .set('Authorization', `Bearer ${generatePlatformAdminToken(superAdmin)}`)
      .send({
        code: schoolCode,
        name: 'Trường Mầm non Chấm Công',
        address: 'Hà Nội',
        contactPhone: '02438880001',
        contactEmail: 'vp@chamcong.edu.vn',
        representativeName: 'Nguyễn Văn A',
        maxCampuses: 2,
        maxStudents: 300,
        maxEmployees: 80,
        adminUsername: 'admin_chamcong',
        adminPassword: 'SchoolAdmin@2026',
        adminFullName: 'Quản trị Chấm công',
        adminEmail: 'admin@chamcong.edu.vn'
      });
    expect(schoolRes.status).toBe(201);
    tokens.admin = await login('admin_chamcong', 'SchoolAdmin@2026');

    expect((await createStaff('NV-HT', 'Hiệu trưởng Minh', 'principal', 'principal', 'ht_minh', '0901000001', '001185000001')).status).toBe(201);
    expect((await createStaff('NV-HR', 'Nhân sự Hương', 'hr', 'hr', 'hr_huong', '0901000002', '001185000002')).status).toBe(201);
    expect((await createStaff('NV-GV', 'Giáo viên Lan', 'teacher', 'teacher', 'gv_lan', '0901000003', '001185000003')).status).toBe(201);
    tokens.principal = await login('ht_minh', 'MatKhau@2026');
    tokens.hr = await login('hr_huong', 'MatKhau@2026');
    tokens.teacher = await login('gv_lan', 'MatKhau@2026');
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  test('Nhân sự không tự bấm Vào ca / Ra ca trên Web (403 kèm hướng dẫn gửi phiếu)', async () => {
    for (const path of ['/api/timekeeping/check-in', '/api/timekeeping/check-out']) {
      const res = await request(app).post(path).set('Authorization', `Bearer ${tokens.teacher}`).send({ note: 'Thử tự chấm' });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('WEB_SELF_PUNCH_DISABLED');
      expect(res.body.message).toMatch(/Phiếu bổ sung công/);
    }
  });

  test('Giáo viên gửi phiếu bổ sung công → HR duyệt được', async () => {
    const workDate = resolveRecentWeekday();
    const created = await submitCorrection(tokens.teacher, workDate);
    expect(created.status).toBe(201);
    const correction = created.body.data;

    const approved = await request(app)
      .patch(`/api/timekeeping/corrections/${correction._id}/approve`)
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({ version: correction.version });
    expect(approved.status).toBe(200);
    expect(approved.body.data.status).toBe('APPROVED');
  });

  test('HR không duyệt phiếu của Hiệu trưởng; Hiệu trưởng duyệt phiếu của HR', async () => {
    const workDate = resolveRecentWeekday();
    const principalReq = await submitCorrection(tokens.principal, workDate);
    expect(principalReq.status).toBe(201);
    const hrTry = await request(app)
      .patch(`/api/timekeeping/corrections/${principalReq.body.data._id}/approve`)
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({ version: principalReq.body.data.version });
    expect(hrTry.status).toBe(403);
    expect(hrTry.body.code || '').toMatch(/HR_REVIEW_FORBIDDEN|FORBIDDEN/);

    const hrReq = await submitCorrection(tokens.hr, workDate);
    expect(hrReq.status).toBe(201);
    const hrSelf = await request(app)
      .patch(`/api/timekeeping/corrections/${hrReq.body.data._id}/approve`)
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({ version: hrReq.body.data.version });
    expect(hrSelf.status).toBe(403);

    const principalApproves = await request(app)
      .patch(`/api/timekeeping/corrections/${hrReq.body.data._id}/approve`)
      .set('Authorization', `Bearer ${tokens.principal}`)
      .send({ version: hrReq.body.data.version });
    expect(principalApproves.status).toBe(200);
  });

  test('Giáo viên không có quyền duyệt phiếu', async () => {
    const workDate = resolveRecentWeekday();
    const req = await submitCorrection(tokens.hr, addWorkDays(workDate, -1));
    expect(req.status).toBe(201);
    const teacherTry = await request(app)
      .patch(`/api/timekeeping/corrections/${req.body.data._id}/approve`)
      .set('Authorization', `Bearer ${tokens.teacher}`)
      .send({ version: req.body.data.version });
    expect(teacherTry.status).toBe(403);
  });
});

