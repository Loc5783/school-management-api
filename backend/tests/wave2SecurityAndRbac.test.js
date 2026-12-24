'use strict';

/**
 * @fileoverview Kiểm thử tự động Đợt 2 (P1 Bảo mật Xác thực, Vé SSE ngắn hạn & Phân quyền RBAC) — [BUG-06, BUG-07, BUG-08].
 */

process.env.JWT_SECRET = 'wave2-test-secret-that-is-at-least-32-characters-long-2026';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';

const request = require('supertest');
const testDbBootstrap = require('../src/saas/testDbBootstrap');
const createSaasApp = require('../src/saas/createSaasApp');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');
const { hashPassword } = require('../src/utils/passwordHash');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');

jest.setTimeout(30000);

describe('Wave 2 (P1 Security & RBAC): First-Login Password Gate, SSE Short-Lived Ticket & Strict Role Guards', () => {
  let db;
  let app;
  let tenant;
  let adminToken;
  let principalToken;
  let regularTeacherToken;
  let lockedFirstLoginUser;
  let lockedFirstLoginToken;

  beforeAll(async () => {
    db = await testDbBootstrap.startTestDb({
      instanceOpts: [{ dbName: 'kindexa_wave2_security_rbac_test' }]
    });
    app = createSaasApp({
      mongoUri: db.uri,
      connection: db.connection,
      saasMode: 'phase1e'
    });

    await Promise.all([Tenant.syncIndexes(), User.syncIndexes()]);

    tenant = await Tenant.create({
      code: 'QA-WAVE2',
      name: 'Trường Mầm non Kiểm thử Wave 2',
      status: 'active',
      config: { moduleGateConfigured: true },
      enabledModules: ['students', 'classrooms', 'attendance', 'feedback', 'timekeeping', 'accounts', 'reports']
    });

    const pwdHash = await hashPassword('TempPass@2026!');

    const [adminUser, principalUser, teacherUser, firstLoginAdmin] = await User.create([
      {
        tenantId: tenant._id,
        username: 'admin_wave2',
        passwordHash: pwdHash,
        role: 'admin',
        status: 'active',
        profile: { fullName: 'Quản trị Trường Wave 2', email: 'admin.w2@kindexa.edu.vn' }
      },
      {
        tenantId: tenant._id,
        username: 'ht_wave2',
        passwordHash: pwdHash,
        role: 'principal',
        status: 'active',
        profile: { fullName: 'Hiệu trưởng Wave 2', email: 'ht.w2@kindexa.edu.vn' }
      },
      {
        tenantId: tenant._id,
        username: 'gv_wave2',
        passwordHash: pwdHash,
        role: 'teacher',
        status: 'active',
        profile: { fullName: 'Giáo viên Đứng lớp Wave 2', email: 'gv.w2@kindexa.edu.vn' }
      },
      {
        tenantId: tenant._id,
        username: 'firstlogin_wave2',
        passwordHash: pwdHash,
        role: 'admin',
        status: 'active',
        profile: { fullName: 'Admin Mới Bàn Giao', email: 'first.w2@kindexa.edu.vn' },
        handoverSlip: { issueType: 'new_account', passwordChangedByUser: false },
        securitySettings: { mustChangePassword: true }
      }
    ]);

    adminToken = generateSchoolUserToken(adminUser, tenant);
    principalToken = generateSchoolUserToken(principalUser, tenant);
    regularTeacherToken = generateSchoolUserToken(teacherUser, tenant);
    lockedFirstLoginUser = firstLoginAdmin;
    lockedFirstLoginToken = generateSchoolUserToken(firstLoginAdmin, tenant);
  });

  afterAll(async () => {
    if (db) await db.stop();
  });

  test('BUG-06 & BUG-07: Tài khoản đang khóa mustChangePassword bị chặn 403 trên API nghiệp vụ cho tới khi đổi mật khẩu mới', async () => {
    const blockedRes = await request(app)
      .get('/api/students')
      .set('Authorization', `Bearer ${lockedFirstLoginToken}`)
      .expect(403);
    expect(blockedRes.body.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${lockedFirstLoginToken}`)
      .expect(200);
    expect((meRes.body.data || meRes.body.user)?.mustChangePassword).toBe(true);

    const changeRes = await request(app)
      .post('/api/auth/me/password')
      .set('Authorization', `Bearer ${lockedFirstLoginToken}`)
      .send({
        currentPassword: 'TempPass@2026!',
        newPassword: 'PersonalNew@2026!'
      })
      .expect(200);

    expect(changeRes.body.token).toBeTruthy();

    const unlockedRes = await request(app)
      .get('/api/students')
      .set('Authorization', `Bearer ${changeRes.body.token}`)
      .expect(200);
    expect(unlockedRes.body.success).toBe(true);
    expect(lockedFirstLoginUser.username).toBe('firstlogin_wave2');
  });

  test('BUG-07: Vé kết nối SSE ngắn hạn (SSE_STREAM_TICKET) được cấp hợp lệ và không thể dùng để gọi API nghiệp vụ khác', async () => {
    const ticketRes = await request(app)
      .post('/api/v1/timekeeping/live-stream-ticket')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(ticketRes.body.success).toBe(true);
    expect(typeof ticketRes.body.ticket).toBe('string');

    const abuseRes = await request(app)
      .get('/api/students')
      .set('Authorization', `Bearer ${ticketRes.body.ticket}`)
      .expect(403);
    expect(abuseRes.body.code).toBe('INVALID_TOKEN_PURPOSE');
  });

  test('BUG-08: Giáo viên đứng lớp bị chặn 403 khi tự thêm mới học sinh; Hộp thư phản hồi Phụ huynh chỉ cho phép Hiệu trưởng (chặn 403 với Admin trường)', async () => {
    await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${regularTeacherToken}`)
      .send({ fullName: 'Bé Thử Quyền' })
      .expect(403);

    await request(app)
      .get('/api/parent-feedback')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);

    const principalFbRes = await request(app)
      .get('/api/parent-feedback')
      .set('Authorization', `Bearer ${principalToken}`)
      .expect(200);
    expect(principalFbRes.body.success).toBe(true);
  });
});
