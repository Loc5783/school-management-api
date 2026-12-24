'use strict';

/**
 * @fileoverview Kiểm thử tích hợp toàn diện Cấu hình & Giao vận Email SMTP Hệ thống (`systemEmailSmtpConfig.test.js`).
 *
 * Xác minh triệt để các lỗi thực tế trên Production:
 * 1. Dữ liệu cũ `securityPolicy.minPasswordLength = 6` trong DB không chặn lưu Cấu hình Email SMTP (tự nâng lên `10`).
 * 2. Lưu mật khẩu ứng dụng Google 16 ký tự có khoảng trắng, chống mặt nạ `••••` ghi đè khóa thật, không rò rỉ khóa ra API.
 * 3. Phát hiện chính xác khóa mã hóa cũ bị hỏng (`isDecryptionBroken: true`, `hasAppPassword: false`) khi máy chủ đổi secret.
 * 4. Phiên giao thức SMTP thực tế qua TCP (`EHLO` FQDN, `AUTH LOGIN` với `smtpUsername` riêng cho Resend/SES & Gmail, MIME UTF-8).
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';

const net = require('net');
const request = require('supertest');
const testDbBootstrap = require('../src/saas/testDbBootstrap');
const createSaasApp = require('../src/saas/createSaasApp');
const { generatePlatformAdminToken } = require('../src/saas/utils/saasJwt');
const { hashPassword } = require('../src/utils/passwordHash');
const PlatformAdmin = require('../src/models/zone1_system/PlatformAdmin');
const SystemSetting = require('../src/models/zone1_system/SystemSetting');
const { invalidateSystemSettingsCache } = require('../src/services/superAdminControlService');

jest.setTimeout(30000);

/**
 * Khởi tạo máy chủ SMTP giả lập cục bộ trên cổng ngẫu nhiên `127.0.0.1` để kiểm thử giao thức RFC-5321 thật.
 */
const startLocalMockSmtpServer = () =>
  new Promise((resolve) => {
    const received = {
      ehlo: '',
      authSteps: [],
      mailFrom: '',
      rcptTo: '',
      rawData: ''
    };

    const server = net.createServer((socket) => {
      let state = 'COMMAND';
      let buffer = '';
      let dataLines = [];
      socket.write('220 mock-smtp.kindexa.vn ESMTP Ready\r\n');

      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        let idx;
        while ((idx = buffer.indexOf('\r\n')) !== -1) {
          const line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);

          if (state === 'DATA') {
            if (line === '.') {
              received.rawData = dataLines.join('\r\n');
              dataLines = [];
              state = 'COMMAND';
              socket.write('250 2.0.0 Message accepted\r\n');
            } else {
              dataLines.push(line);
            }
            continue;
          }

          if (state === 'AUTH_USER') {
            received.authSteps.push(Buffer.from(line, 'base64').toString('utf8'));
            state = 'AUTH_PASS';
            socket.write('334 UGFzc3dvcmQ6\r\n');
            continue;
          }

          if (state === 'AUTH_PASS') {
            received.authSteps.push(Buffer.from(line, 'base64').toString('utf8'));
            state = 'COMMAND';
            socket.write('235 2.7.0 Authentication successful\r\n');
            continue;
          }

          if (/^EHLO\s+/i.test(line)) {
            received.ehlo = line;
            socket.write('250-mock-smtp.kindexa.vn\r\n250 AUTH LOGIN PLAIN\r\n');
          } else if (/^STARTTLS/i.test(line)) {
            socket.write('220 Ready to start TLS\r\n');
          } else if (/^AUTH LOGIN/i.test(line)) {
            state = 'AUTH_USER';
            socket.write('334 VXNlcm5hbWU6\r\n');
          } else if (/^MAIL FROM:/i.test(line)) {
            received.mailFrom = line;
            socket.write('250 2.1.0 OK\r\n');
          } else if (/^RCPT TO:/i.test(line)) {
            received.rcptTo = line;
            socket.write('250 2.1.5 OK\r\n');
          } else if (/^DATA$/i.test(line)) {
            state = 'DATA';
            socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
          } else if (/^QUIT/i.test(line)) {
            socket.write('221 2.0.0 Bye\r\n');
            socket.end();
          } else {
            socket.write('250 OK\r\n');
          }
        }
      });
    });

    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        port,
        received,
        close: () => new Promise((r) => server.close(() => r()))
      });
    });
  });

describe('System Email SMTP Configuration, Decryption Guard & RFC-5321 Transport', () => {
  let bootstrapInstance;
  let app;
  let superAdminToken;

  beforeAll(async () => {
    bootstrapInstance = await testDbBootstrap.startTestDb({
      instanceOpts: [{ dbName: 'kindexa_system_email_smtp_test' }]
    });
    app = createSaasApp({
      mongoUri: bootstrapInstance.uri,
      connection: bootstrapInstance.connection,
      saasMode: 'phase1e'
    });

    await PlatformAdmin.syncIndexes();
    await SystemSetting.syncIndexes();

    const superAdmin = await PlatformAdmin.create({
      username: 'superadmin_smtp',
      email: 'admin@chaosin3d.io.vn',
      fullName: 'Quản trị Tổng Kindexa',
      passwordHash: await hashPassword('SuperAdmin@2026!'),
      role: 'platform_lead',
      status: 'active',
      totpSecret: 'JBSWY3DPEHPK3PXP'
    });
    superAdminToken = generatePlatformAdminToken(superAdmin);
  });

  afterAll(async () => {
    delete global.__KINDEXA_TEST_EMAIL_OUTBOX__;
    if (bootstrapInstance) {
      await bootstrapInstance.stop();
    }
  });

  test('1. Tương thích dữ liệu cũ: minPasswordLength=6 trong DB được tự chuẩn hóa lên 10 và không chặn lưu Cấu hình Email SMTP', async () => {
    await SystemSetting.findOneAndUpdate(
      { key: 'GLOBAL_CONFIG' },
      {
        $set: {
          'securityPolicy.minPasswordLength': 6,
          'emailConfig.enabled': false
        }
      },
      { upsert: true }
    );
    invalidateSystemSettingsCache();

    const getRes = await request(app)
      .get('/api/multi-school/settings')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);

    expect(getRes.body.data.securityPolicy.minPasswordLength).toBe(10);

    // Lưu riêng phần emailConfig kèm mật khẩu ứng dụng Google 16 ký tự có khoảng trắng
    const saveRes = await request(app)
      .put('/api/multi-school/settings')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        emailConfig: {
          enabled: true,
          provider: 'gmail',
          smtpHost: 'smtp.gmail.com',
          smtpPort: 465,
          secure: true,
          senderEmail: 'vankhoa020214@gmail.com',
          senderName: 'Hệ thống Quản lý Mầm non Kindexa',
          appPassword: 'abcd efgh ijkl mnop'
        }
      })
      .expect(200);

    expect(saveRes.body.data.emailConfig.enabled).toBe(true);
    expect(saveRes.body.data.emailConfig.hasAppPassword).toBe(true);
    expect(saveRes.body.data.emailConfig.isDecryptionBroken).toBe(false);
    expect(saveRes.body.data.emailConfig.appPasswordEncrypted).toBeUndefined();
  });

  test('2. Chống mặt nạ •••• ghi đè mật khẩu thật & gửi thử Email thành công từ khóa đã mã hóa trong DB', async () => {
    global.__KINDEXA_TEST_EMAIL_OUTBOX__ = [];

    // Giả lập trình duyệt gửi chuỗi mặt nạ •••••••••••••••• lên khi lưu lại
    await request(app)
      .put('/api/multi-school/settings')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        emailConfig: {
          enabled: true,
          senderEmail: 'vankhoa020214@gmail.com',
          appPassword: '••••••••••••••••'
        }
      })
      .expect(200);

    const testRes = await request(app)
      .post('/api/multi-school/settings/test-email')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        recipientEmail: 'dovankhoa091@gmail.com',
        emailConfig: {
          smtpHost: 'smtp.gmail.com',
          smtpPort: 465,
          senderEmail: 'vankhoa020214@gmail.com',
          appPassword: ''
        }
      })
      .expect(200);

    expect(testRes.body.success).toBe(true);
    expect(global.__KINDEXA_TEST_EMAIL_OUTBOX__).toHaveLength(1);
    expect(global.__KINDEXA_TEST_EMAIL_OUTBOX__[0].to).toBe('dovankhoa091@gmail.com');
    expect(global.__KINDEXA_TEST_EMAIL_OUTBOX__[0].from).toBe('vankhoa020214@gmail.com');
    delete global.__KINDEXA_TEST_EMAIL_OUTBOX__;
  });

  test('3. Phát hiện trung thực khi khóa mã hóa cũ bị hỏng (isDecryptionBroken) do xoay vòng khóa máy chủ', async () => {
    await SystemSetting.updateOne(
      { key: 'GLOBAL_CONFIG' },
      { $set: { 'emailConfig.appPasswordTag': '00000000000000000000000000000000' } }
    );
    invalidateSystemSettingsCache();

    const getRes = await request(app)
      .get('/api/multi-school/settings')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);

    expect(getRes.body.data.emailConfig.hasAppPassword).toBe(false);
    expect(getRes.body.data.emailConfig.isDecryptionBroken).toBe(true);

    const failTestRes = await request(app)
      .post('/api/multi-school/settings/test-email')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        recipientEmail: 'dovankhoa091@gmail.com',
        emailConfig: {
          senderEmail: 'vankhoa020214@gmail.com',
          appPassword: ''
        }
      })
      .expect(422);

    expect(failTestRes.body.code).toBe('EMAIL_KEY_DECRYPTION_BROKEN');
  });

  test('4. Giao thức SMTP TCP thực tế hỗ trợ smtpUsername riêng (Resend / Amazon SES) & EHLO FQDN chuẩn', async () => {
    const mockSmtp = await startLocalMockSmtpServer();
    try {
      const res = await request(app)
        .post('/api/multi-school/settings/test-email')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          recipientEmail: 'dovankhoa091@gmail.com',
          emailConfig: {
            provider: 'custom_smtp',
            smtpHost: '127.0.0.1',
            smtpPort: mockSmtp.port,
            secure: false,
            senderEmail: 'no-reply@chaosin3d.io.vn',
            smtpUsername: 'resend',
            senderName: 'Hệ thống Kindexa',
            appPassword: 're_live_api_key_1234567890'
          }
        })
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(mockSmtp.received.ehlo).toBe('EHLO chaosin3d.io.vn');
      expect(mockSmtp.received.authSteps).toEqual(['resend', 're_live_api_key_1234567890']);
      expect(mockSmtp.received.mailFrom).toBe('MAIL FROM:<no-reply@chaosin3d.io.vn>');
      expect(mockSmtp.received.rcptTo).toBe('RCPT TO:<dovankhoa091@gmail.com>');
      expect(mockSmtp.received.rawData).toContain('Message-ID:');
      expect(mockSmtp.received.rawData).toContain('@chaosin3d.io.vn>');
    } finally {
      await mockSmtp.close();
    }
  });
});
