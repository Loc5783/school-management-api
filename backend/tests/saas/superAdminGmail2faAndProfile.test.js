'use strict';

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
const { generatePlatformAdminToken } = require('../../src/saas/utils/saasJwt');

describe('SuperAdmin Gmail SMTP System Config, Separated Personal Profile & Email 2FA OTP', () => {
  let mongoServer;
  let app;
  let superAdmin;
  let superToken;

  beforeAll(async () => {
    global.__KINDEXA_TEST_EMAIL_OUTBOX__ = [];
    mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(mongoServer.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });

    const passwordHash = await bcrypt.hash('SuperAdmin@2026Strong!', 10);
    superAdmin = await PlatformAdmin.create({
      username: 'admin',
      passwordHash,
      totpSecret: 'JBSWY3DPEHPK3PXP',
      role: 'platform_lead',
      status: 'active'
    });
    superToken = generatePlatformAdminToken(superAdmin);
  });

  afterAll(async () => {
    delete global.__KINDEXA_TEST_EMAIL_OUTBOX__;
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  test('1. Lưu cấu hình Máy chủ Gmail SMTP Hệ thống (mã hóa AES-256-GCM không lộ mật khẩu thô) và Gửi Email kiểm tra kết nối', async () => {
    // Chặn bật Gmail khi thiếu mật khẩu ứng dụng
    const missingPassRes = await request(app)
      .put('/api/multi-school/settings')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        emailConfig: {
          enabled: true,
          senderEmail: 'hethong.kindexa@gmail.com'
        }
      });
    expect(missingPassRes.status).toBe(422);

    // Lưu đầy đủ cấu hình Gmail SMTP với App Password 16 ký tự có khoảng trắng
    const saveRes = await request(app)
      .put('/api/multi-school/settings')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        emailConfig: {
          enabled: true,
          smtpHost: 'smtp.gmail.com',
          smtpPort: 465,
          senderEmail: 'hethong.kindexa@gmail.com',
          senderName: 'Hệ thống Quản lý Mầm non Kindexa',
          appPassword: 'abcd efgh ijkl mnop'
        }
      });
    expect(saveRes.status).toBe(200);
    expect(saveRes.body.data.emailConfig.enabled).toBe(true);
    expect(saveRes.body.data.emailConfig.hasAppPassword).toBe(true);
    expect(saveRes.body.data.emailConfig.appPasswordEncrypted).toBeUndefined();
    expect(saveRes.body.data.emailConfig.appPassword).toBeUndefined();

    // Đọc lại GET /api/multi-school/settings -> giữ hasAppPassword = true, không bao giờ lộ ciphertext
    const getRes = await request(app)
      .get('/api/multi-school/settings')
      .set('Authorization', `Bearer ${superToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.emailConfig.hasAppPassword).toBe(true);
    expect(getRes.body.data.emailConfig.appPasswordEncrypted).toBeUndefined();

    // Gửi Email kiểm tra kết nối
    const testMailRes = await request(app)
      .post('/api/multi-school/settings/test-email')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ recipientEmail: 'quantri.canhan@gmail.com' });
    expect(testMailRes.status).toBe(200);
    expect(global.__KINDEXA_TEST_EMAIL_OUTBOX__.length).toBe(1);
    expect(global.__KINDEXA_TEST_EMAIL_OUTBOX__[0].to).toBe('quantri.canhan@gmail.com');
  });

  test('2. Cập nhật Hồ sơ Cá nhân độc lập + Kích hoạt 2FA Gửi mã 6 số về Gmail + Đăng nhập xác thực OTP Gmail thành công', async () => {
    // 2a. Cập nhật Hồ sơ & Gmail cá nhân độc lập (không bắt đổi mật khẩu)
    const profRes = await request(app)
      .put('/api/multi-school/me/profile')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        fullName: 'Đỗ Văn Khoa - Tổng Quản trị',
        username: 'admin',
        email: 'quantri.canhan@gmail.com',
        currentPassword: 'SuperAdmin@2026Strong!'
      });
    expect(profRes.status).toBe(200);
    expect(profRes.body.user.email).toBe('quantri.canhan@gmail.com');
    superToken = profRes.body.token;

    // 2b. Gửi mã 6 số kích hoạt 2FA qua Gmail
    global.__KINDEXA_TEST_EMAIL_OUTBOX__.length = 0;
    const setupEmail2faRes = await request(app)
      .post('/api/multi-school/me/2fa/email/setup')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        currentPassword: 'SuperAdmin@2026Strong!',
        email: 'quantri.canhan@gmail.com'
      });
    expect(setupEmail2faRes.status).toBe(200);
    expect(global.__KINDEXA_TEST_EMAIL_OUTBOX__.length).toBe(1);

    const setupMailSubject = global.__KINDEXA_TEST_EMAIL_OUTBOX__[0].subject;
    const setupOtpMatch = setupMailSubject.match(/(\d{6})/);
    expect(setupOtpMatch).toBeTruthy();
    const setupOtp = setupOtpMatch[1];

    // Xác nhận mã 6 số để bật 2FA qua Gmail
    const enableEmail2faRes = await request(app)
      .post('/api/multi-school/me/2fa/email/enable')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ otpCode: setupOtp });
    expect(enableEmail2faRes.status).toBe(200);
    expect(enableEmail2faRes.body.data.twoFactorMethod).toBe('email');

    // 2c. Đăng nhập bằng chính địa chỉ Gmail cá nhân -> Hệ thống tự gửi OTP 6 số về Gmail
    global.__KINDEXA_TEST_EMAIL_OUTBOX__.length = 0;
    const loginStep1 = await request(app)
      .post('/api/auth/login')
      .send({ username: 'quantri.canhan@gmail.com', password: 'SuperAdmin@2026Strong!' });
    expect(loginStep1.status).toBe(200);
    expect(loginStep1.body.mfaRequired).toBe(true);
    expect(loginStep1.body.mfaMethod).toBe('email');
    expect(loginStep1.body.maskedEmail).toBe('qu***n@gmail.com');
    expect(global.__KINDEXA_TEST_EMAIL_OUTBOX__.length).toBe(1);

    const loginOtp = global.__KINDEXA_TEST_EMAIL_OUTBOX__[0].subject.match(/(\d{6})/)[1];
    const challengeToken = loginStep1.body.challengeToken;

    // Nhập sai mã OTP lần đầu -> chặn 401 INVALID_TOTP_CODE nhưng KHÔNG hủy challengeToken
    const wrongOtpRes = await request(app)
      .post('/api/auth/verify-mfa')
      .set('Authorization', `Bearer ${challengeToken}`)
      .send({ totpCode: '000000', method: 'email' });
    expect(wrongOtpRes.status).toBe(401);
    expect(wrongOtpRes.body.code).toBe('INVALID_TOTP_CODE');

    // Nhập đúng mã OTP từ Gmail -> cấp JWT SuperAdmin thành công!
    const validOtpRes = await request(app)
      .post('/api/auth/verify-mfa')
      .set('Authorization', `Bearer ${challengeToken}`)
      .send({ totpCode: loginOtp, method: 'email' });
    expect(validOtpRes.status).toBe(200);
    expect(validOtpRes.body.token).toBeTruthy();
    expect(validOtpRes.body.isSuperAdmin).toBe(true);
  });

  test('3. [SA-06] Tạm ngưng trường (bắt buộc lý do) thu hồi ngay phiên đang mở & Kích hoạt lại trường khôi phục đăng nhập', async () => {
    const createSchoolRes = await request(app)
      .post('/api/multi-school/schools')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: 'TRG-SAOMAI',
        name: 'Trường Mầm non Sao Mai',
        contactPhone: '0912345678',
        contactEmail: 'vanphong@saomai.edu.vn',
        address: 'Số 9 Cầu Giấy, Hà Nội',
        adminUsername: 'admin_saomai',
        adminPassword: 'SchoolAdmin@2026',
        quotas: { maxCampuses: 2, maxStudents: 300, maxStaff: 80 }
      });
    expect(createSchoolRes.status).toBe(201);
    const schoolId = createSchoolRes.body.data.school._id;

    // 1. admin_saomai đăng nhập và gọi API thành công trước khi tạm ngưng
    const schoolLogin1 = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin_saomai', password: 'SchoolAdmin@2026' });
    expect(schoolLogin1.status).toBe(200);
    const oldSchoolToken = schoolLogin1.body.token;

    const accessBefore = await request(app)
      .get('/api/system/campuses')
      .set('Authorization', `Bearer ${oldSchoolToken}`);
    expect(accessBefore.status).toBe(200);

    // 2. Bấm Tạm ngưng nhưng để trống lý do -> bị chặn 422
    const emptyReasonRes = await request(app)
      .patch(`/api/multi-school/schools/${schoolId}/status`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ status: 'suspended', reason: '   ' });
    expect(emptyReasonRes.status).toBe(422);

    // 3. Nhập lý do hợp lệ -> Tạm ngưng thành công & thu hồi ngay phiên cũ
    const suspendRes = await request(app)
      .patch(`/api/multi-school/schools/${schoolId}/status`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        status: 'suspended',
        reason: 'Kiểm thử khóa phiên bảo mật định kỳ'
      });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.status).toBe('suspended');
    expect(suspendRes.body.data.suspendedReason).toBe('Kiểm thử khóa phiên bảo mật định kỳ');

    // 4. Token đang mở của admin_saomai bị từ chối NGAY LẬP TỨC kèm lý do tạm ngưng
    const accessWhileSuspended = await request(app)
      .get('/api/system/campuses')
      .set('Authorization', `Bearer ${oldSchoolToken}`);
    expect(accessWhileSuspended.status).toBe(403);
    expect(accessWhileSuspended.body.code).toBe('TENANT_SUSPENDED');
    expect(accessWhileSuspended.body.message).toContain('Kiểm thử khóa phiên bảo mật định kỳ');

    // Thử đăng nhập mới khi đang tạm ngưng cũng bị chặn kèm lý do
    const loginWhileSuspended = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin_saomai', password: 'SchoolAdmin@2026' });
    expect(loginWhileSuspended.status).toBe(403);
    expect(loginWhileSuspended.body.code).toBe('TENANT_SUSPENDED');
    expect(loginWhileSuspended.body.message).toContain('Kiểm thử khóa phiên bảo mật định kỳ');

    // 5. SuperAdmin bấm "Kích hoạt lại" trường TRG-SAOMAI
    const reactivateRes = await request(app)
      .patch(`/api/multi-school/schools/${schoolId}/status`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ status: 'active', reason: 'Hoàn tất kiểm thử bảo mật' });
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.data.status).toBe('active');
    expect(reactivateRes.body.data.suspendedReason).toBe('');

    // Token cũ trước lúc tạm ngưng vẫn không dùng lại được do tenant.authVersion đã tăng
    const oldTokenAfterReactivate = await request(app)
      .get('/api/system/campuses')
      .set('Authorization', `Bearer ${oldSchoolToken}`);
    expect(oldTokenAfterReactivate.status).toBe(403);
    expect(oldTokenAfterReactivate.body.code).toBe('TENANT_AUTH_REVOKED');

    // Đăng nhập mới sau khi kích hoạt lại hoạt động bình thường 100%
    const schoolLogin2 = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin_saomai', password: 'SchoolAdmin@2026' });
    expect(schoolLogin2.status).toBe(200);
    expect(schoolLogin2.body.token).toBeTruthy();

    const accessAfterReactivate = await request(app)
      .get('/api/system/campuses')
      .set('Authorization', `Bearer ${schoolLogin2.body.token}`);
    expect(accessAfterReactivate.status).toBe(200);
  });
});

