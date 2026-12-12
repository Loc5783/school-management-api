'use strict';

/**
 * Kiểm thử UAT HT-04 (HT-06) — Hiệu trưởng từ chối đơn xin nghỉ học sinh bắt buộc lý do >= 5 ký tự.
 *
 * 1. Phụ huynh gửi đơn xin nghỉ → đơn ở trạng thái "Chờ duyệt".
 * 2. Hiệu trưởng bấm Từ chối với lý do trống / "ko" / toàn khoảng trắng → 422, đơn vẫn "Chờ duyệt".
 * 3. Nhập lý do đầy đủ → từ chối thành công, Phụ huynh nhận thông báo kèm lý do.
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.PLATFORM_JWT_SECRET = 'platform-test-secret-long-enough-for-superadmin-12345';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(90000);

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const assembleSaasApp = require('../../src/saas/assembleSaasApp');
const PlatformAdmin = require('../../src/models/zone1_system/PlatformAdmin');
const Notification = require('../../src/models/zone1_system/Notification');
const StudentLeaveRequest = require('../../src/models/zone3_school/StudentLeaveRequest');
const { generatePlatformAdminToken } = require('../../src/saas/utils/saasJwt');
const { getWorkDate, addWorkDays } = require('../../src/utils/dateHelpers');

const VALID_REASON = 'Phụ huynh vui lòng chọn lại đúng ngày bé nghỉ thực tế';
const PARENT_PHONE = '0988111222';

const nextWeekday = () => {
  let candidate = addWorkDays(getWorkDate(), 1);
  for (let i = 0; i < 7; i += 1) {
    const dow = new Date(`${candidate}T00:00:00Z`).getUTCDay();
    if (dow >= 1 && dow <= 5) return candidate;
    candidate = addWorkDays(candidate, 1);
  }
  return candidate;
};

describe('HT-04: Từ chối đơn xin nghỉ học sinh bắt buộc lý do tối thiểu 5 ký tự', () => {
  let mongoServer;
  let app;
  const tokens = {};
  let leaveId;
  let parentUserId;
  const schoolCode = 'TRG-HOAMI';

  const login = async (username, password) => {
    const res = await request(app).post('/api/auth/login').send({ username, password, schoolCode });
    expect(res.status).toBe(200);
    return res.body;
  };
  const reject = (reviewNote) =>
    request(app)
      .patch(`/api/attendance/leave-requests/${leaveId}/review`)
      .set('Authorization', `Bearer ${tokens.principal}`)
      .send({ decision: 'rejected', reviewNote });

  beforeAll(async () => {
    mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(mongoServer.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });

    const superAdmin = await PlatformAdmin.create({
      username: 'admin_ht04',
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
        name: 'Trường Mầm non Họa Mi',
        address: 'Cầu Giấy, Hà Nội',
        contactPhone: '02438886868',
        contactEmail: 'vp@hoami.edu.vn',
        representativeName: 'Nguyễn Thị Minh Tâm',
        maxCampuses: 3,
        maxStudents: 300,
        maxEmployees: 80,
        adminUsername: 'admin_hoami',
        adminPassword: 'SchoolAdmin@2026',
        adminFullName: 'Quản trị Họa Mi',
        adminEmail: 'admin@hoami.edu.vn'
      });
    expect(schoolRes.status).toBe(201);
    tokens.admin = (await login('admin_hoami', 'SchoolAdmin@2026')).token;

    const ht = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        employeeCode: 'NV001',
        fullName: 'Nguyễn Thị Minh Tâm',
        position: 'principal',
        phone: '0901111111',
        email: 'minhtam@hoami.edu.vn',
        idCard: '001185001234',
        salaryConfig: { baseSalary: 18000000 },
        createAccount: true,
        accountUsername: 'ht_minhtam',
        accountPassword: 'MatKhau@2026',
        accountRole: 'principal'
      });
    expect(ht.status).toBe(201);
    tokens.principal = (await login('ht_minhtam', 'MatKhau@2026')).token;

    const cls = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ name: 'MN-A', ageGroup: '3-4', maxSize: 25, schoolYear: '2026-2027' });
    expect(cls.status).toBe(201);

    const stu = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        fullName: 'Lê Minh An',
        birthDate: '2022-03-10',
        gender: 'male',
        classroomId: cls.body.data._id,
        parents: [{ fullName: 'Trần Thu Hà', phone: PARENT_PHONE, relationship: 'mother', isPrimary: true }]
      });
    expect(stu.status).toBe(201);

    const parentLogin = await login(PARENT_PHONE, '12345678');
    tokens.parent = parentLogin.token;
    parentUserId = parentLogin.user?._id || parentLogin.user?.id;

    const day = nextWeekday();
    const leave = await request(app)
      .post('/api/attendance/leave-requests')
      .set('Authorization', `Bearer ${tokens.parent}`)
      .send({ studentId: stu.body.data._id, startDate: day, endDate: day, reason: 'Bé bị sốt, gia đình xin cho bé nghỉ ở nhà' });
    expect(leave.status).toBe(201);
    leaveId = leave.body.data._id;
    expect(leave.body.data.status).toBe('pending');
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  test('Bước 2: Lý do trống / "ko" / toàn khoảng trắng → 422, đơn vẫn Chờ duyệt', async () => {
    for (const note of ['', 'ko', '     ', '  ab  ']) {
      const res = await reject(note);
      expect(res.status).toBe(422);
      expect(res.body.message).toMatch(/tối thiểu 5 ký tự/);
    }
    const missingField = await request(app)
      .patch(`/api/attendance/leave-requests/${leaveId}/review`)
      .set('Authorization', `Bearer ${tokens.principal}`)
      .send({ decision: 'rejected' });
    expect(missingField.status).toBe(422);

    const doc = await StudentLeaveRequest.findById(leaveId).lean();
    expect(doc.status).toBe('pending');
  });

  test('Bước 3: Nhập lý do đầy đủ → từ chối thành công & Phụ huynh nhận thông báo kèm lý do', async () => {
    const res = await reject(VALID_REASON);
    expect(res.status).toBe(200);

    const doc = await StudentLeaveRequest.findById(leaveId).lean();
    expect(doc.status).toBe('rejected');
    expect(doc.reviewNote).toBe(VALID_REASON);

    const notif = await Notification.findOne({ recipientId: parentUserId, title: 'Đơn xin nghỉ bị từ chối' }).lean();
    expect(notif).toBeTruthy();
    expect(notif.message).toContain(VALID_REASON);

    // Không xử lý lại đơn đã từ chối
    const again = await reject(VALID_REASON);
    expect(again.status).toBe(409);
  });
});

