'use strict';

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
process.env.SAAS_MODE = 'phase1e';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const request = require('supertest');
const assembleSaasApp = require('../src/saas/assembleSaasApp');
const { generateSchoolUserToken, generatePlatformAdminToken } = require('../src/saas/utils/saasJwt');
const { hashPassword } = require('../src/utils/passwordHash');
const { validatePasswordPolicy, generateSecureTemporaryPassword } = require('../src/utils/passwordPolicy');
const { hashResetCode, NON_ENUMERATING_RESET_MESSAGE } = require('../src/services/passwordResetService');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const PlatformAdmin = require('../src/models/zone1_system/PlatformAdmin');
const LoginAttempt = require('../src/models/zone1_system/LoginAttempt');
const PasswordResetRequest = require('../src/models/zone1_system/PasswordResetRequest');
const AuditLog = require('../src/models/zone1_system/AuditLog');

describe('[P0-6] Password Policy (>=10 chars), Random Temp Passwords, 2FA Policy, Lockout & Forgot Password', () => {
  let mongo;
  let app;
  let tenant;
  let schoolAdmin;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongo) await mongo.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      Tenant.deleteMany({}),
      User.deleteMany({}),
      PlatformAdmin.deleteMany({}),
      LoginAttempt.deleteMany({}),
      PasswordResetRequest.deleteMany({}),
      AuditLog.deleteMany({})
    ]);

    tenant = await Tenant.create({
      name: 'Trường Mầm non P0-6',
      code: 'P06SCH',
      status: 'active',
      subscriptionStatus: 'active',
      enabledModules: ['accounts', 'hr', 'students', 'classrooms']
    });

    schoolAdmin = await User.create({
      tenantId: tenant._id,
      username: 'admin.p06',
      passwordHash: await hashPassword('StrongAdmin#2026'),
      role: 'admin',
      status: 'active',
      profile: { fullName: 'Quản trị Trường P06', email: 'admin.p06@kindexa.edu.vn', phone: '0911222333' }
    });
  });

  test('1. Password policy enforces >= 10 chars, blocks common weak passwords and username/email matches', () => {
    expect(validatePasswordPolicy('Short@12').isValid).toBe(false);
    expect(validatePasswordPolicy('1234567890').isValid).toBe(false);
    expect(validatePasswordPolicy('password1234').isValid).toBe(false);
    expect(validatePasswordPolicy('admin.p06@2026', { username: 'admin.p06' }).isValid).toBe(false);
    expect(validatePasswordPolicy('lananh2026!!', { email: 'lananh@truong.edu.vn' }).isValid).toBe(false);
    expect(validatePasswordPolicy('SafePreschool#2026', { username: 'admin.p06' }).isValid).toBe(true);

    const randomTmp = generateSecureTemporaryPassword(12);
    expect(randomTmp.length).toBe(12);
    expect(validatePasswordPolicy(randomTmp).isValid).toBe(true);
  });

  test('2. Account provisioning generates random temporary password when omitted and sets mustChangePassword=true on login', async () => {
    const adminToken = generateSchoolUserToken(schoolAdmin, tenant);

    const createRes = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'kt.minhanh',
        role: 'accountant',
        position: 'accountant',
        profile: { fullName: 'Kế toán Minh Anh', phone: '0922333444', email: 'kt.minhanh@kindexa.edu.vn' }
      });

    expect(createRes.status).toBe(201);

    const slipsRes = await request(app)
      .get('/api/system/accounts/handover-slips')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(slipsRes.status).toBe(200);
    const slip = slipsRes.body.data.find((x) => x.username === 'kt.minhanh');
    expect(slip).toBeTruthy();
    expect(slip.initialPassword.length).toBeGreaterThanOrEqual(10);

    // Đăng nhập lần đầu bằng mật khẩu tạm -> mustChangePassword = true & twoFactorRecommended = true cho Kế toán
    const firstLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'kt.minhanh', password: slip.initialPassword });

    expect(firstLogin.status).toBe(200);
    expect(firstLogin.body.user.mustChangePassword).toBe(true);
    expect(firstLogin.body.user.twoFactorRecommended).toBe(true);
  });

  test('3. SuperAdmin 2FA is marked mandatory and cannot be disabled', async () => {
    const superAdmin = await PlatformAdmin.create({
      username: 'root.p06',
      fullName: 'SuperAdmin P06',
      email: 'root.p06@kindexa.edu.vn',
      passwordHash: await hashPassword('SuperStrongRoot#2026'),
      role: 'platform_lead',
      totpSecret: 'ENC',
      twoFactorEnabled: true,
      status: 'active'
    });
    const superToken = generatePlatformAdminToken(superAdmin);

    const disableRes = await request(app)
      .post('/api/multi-school/me/2fa/disable')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ currentPassword: 'SuperStrongRoot#2026', totpCode: '123456' });

    expect(disableRes.status).toBe(403);
    expect(disableRes.body.code).toBe('SUPERADMIN_2FA_MANDATORY');
  });

  test('4. 5 consecutive failed logins trigger temporary 15-minute lockout (HTTP 429)', async () => {
    for (let i = 1; i <= 4; i += 1) {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ username: 'admin.p06', password: `WrongPass#${i}999` });
      expect(res.status).toBe(401);
    }

    const fifthRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin.p06', password: 'WrongPass#5999' });
    expect(fifthRes.status).toBe(429);
    expect(fifthRes.body.code).toBe('ACCOUNT_TEMPORARILY_LOCKED');

    // Kể cả nhập mật khẩu đúng ngay trong thời gian bị khóa tạm vẫn bị chặn 429
    const blockedEvenWithRightPwd = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin.p06', password: 'StrongAdmin#2026' });
    expect(blockedEvenWithRightPwd.status).toBe(429);
  });

  test('5. Forgot password returns identical non-enumerating 200 response and resets password securely', async () => {
    const unknownRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ identifier: 'nonexistent.ghost.account@example.com' });

    const existingRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ identifier: 'admin.p06@kindexa.edu.vn' });

    expect(unknownRes.status).toBe(200);
    expect(existingRes.status).toBe(200);
    expect(unknownRes.body.message).toBe(NON_ENUMERATING_RESET_MESSAGE);
    expect(existingRes.body.message).toBe(NON_ENUMERATING_RESET_MESSAGE);

    // Gắn mã OTP kiểm thử đã biết vào bản ghi PasswordResetRequest vừa tạo để kiểm thử bước reset-password
    await PasswordResetRequest.updateOne(
      { accountId: schoolAdmin._id, used: false },
      { $set: { codeHash: hashResetCode('654321') } }
    );

    // Mật khẩu yếu (< 10 ký tự) khi đặt lại -> bị chặn 422
    const weakReset = await request(app)
      .post('/api/auth/reset-password')
      .send({
        identifier: 'admin.p06',
        resetCode: '654321',
        newPassword: 'short'
      });
    expect(weakReset.status).toBe(422);

    // Mật khẩu mới đạt chuẩn >= 10 ký tự -> thành công 200 và đăng nhập được ngay
    const validReset = await request(app)
      .post('/api/auth/reset-password')
      .send({
        identifier: 'admin.p06',
        resetCode: '654321',
        newPassword: 'NewRecoveredPass#2027'
      });
    expect(validReset.status).toBe(200);

    const relogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin.p06', password: 'NewRecoveredPass#2027' });
    expect(relogin.status).toBe(200);
  });
});
