'use strict';

/**
 * @fileoverview Bộ kiểm thử tích hợp xác minh các chốt chặn An toàn Production (P0-1 .. P0-4):
 * 1. Chặn khởi động / ký Token trên Production nếu `JWT_SECRET` mang chuỗi mẫu `.env.example` hoặc thiếu khóa mã hóa.
 * 2. Chặn truy cập ẩn danh `/api-docs`, `/api/openapi.json` và `/api/docs/database` trên Production (`404`),
 *    nhưng cho phép `PlatformAdmin` có Bearer Token hợp lệ hoặc khi bật `ENABLE_SWAGGER_DOCS=true`.
 * 3. Sinh mật khẩu khởi tạo ngẫu nhiên riêng biệt cho từng Phụ huynh khi bật `PARENT_RANDOM_INITIAL_PASSWORD=true`,
 *    lưu mã hóa AES-256-GCM vào Phiếu bàn giao và trả cờ `mustChangePassword: true` khi đăng nhập lần đầu.
 */

const VALID_PROD_SECRET = 'kindexa_prod_verified_random_hex_secret_key_9f8e7d6c5b4a3210abcd';
process.env.JWT_SECRET = VALID_PROD_SECRET;
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';

jest.setTimeout(90000);

const request = require('supertest');
const testDbBootstrap = require('../src/saas/testDbBootstrap');
const createSaasApp = require('../src/saas/createSaasApp');
const {
  assertProductionSecurityConfig,
  resolveRequiredSecretKey
} = require('../src/config/productionSecurityGuard');
const {
  generatePlatformAdminToken,
  generateSchoolUserToken,
  getSigningSecret
} = require('../src/saas/utils/saasJwt');
const { decryptHandoverPassword } = require('../src/utils/handoverCredentialCrypto');
const { hashPassword } = require('../src/utils/passwordHash');

const PlatformAdmin = require('../src/models/zone1_system/PlatformAdmin');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');

describe('Production Readiness Security Hardening (P0-1..P0-4)', () => {
  let bootstrapInstance;
  let app;
  let tenant;
  let schoolAdmin;
  let schoolAdminToken;
  let platformAdmin;
  let platformAdminToken;
  let classroom;

  beforeAll(async () => {
    bootstrapInstance = await testDbBootstrap.startTestDb({
      instanceOpts: [{ dbName: 'kindexa_prod_hardening_test' }]
    });

    app = createSaasApp({
      mongoUri: bootstrapInstance.uri,
      connection: bootstrapInstance.connection,
      saasMode: 'phase1e'
    });

    await Promise.all([
      PlatformAdmin.syncIndexes(),
      Tenant.syncIndexes(),
      User.syncIndexes(),
      Classroom.syncIndexes(),
      Student.syncIndexes()
    ]);

    platformAdmin = await PlatformAdmin.create({
      username: 'prod_superadmin',
      passwordHash: await hashPassword('StrongSuper@2026'),
      role: 'platform_lead',
      status: 'active',
      totpSecret: 'configured'
    });
    platformAdminToken = generatePlatformAdminToken(platformAdmin);

    tenant = await Tenant.create({
      code: 'KINDEXA-PROD',
      name: 'Trường Mầm non Kindexa Production',
      status: 'active',
      enabledModules: ['classrooms', 'students', 'accounts']
    });

    schoolAdmin = await User.create({
      tenantId: tenant._id,
      username: 'admin_prod',
      passwordHash: await hashPassword('SchoolAdmin@2026'),
      role: 'admin',
      status: 'active',
      profile: { fullName: 'Quản trị Trường Kindexa' }
    });
    schoolAdminToken = generateSchoolUserToken(schoolAdmin, tenant);

    classroom = await Classroom.create({
      tenantId: tenant._id,
      name: 'MGB3A',
      ageGroup: '3-4',
      schoolYear: '2026-2027',
      capacity: 25,
      status: 'active'
    });
  });

  afterAll(async () => {
    if (bootstrapInstance) {
      await bootstrapInstance.stop();
    }
  });

  test('P0-1: Chặn khởi chạy và chặn ký JWT trên Production nếu dùng chuỗi mẫu .env.example hoặc thiếu khóa mã hóa', () => {
    expect(() =>
      assertProductionSecurityConfig({
        NODE_ENV: 'production',
        JWT_SECRET: 'replace-with-a-long-random-secret-at-least-32-chars'
      })
    ).toThrow(/JWT_SECRET/);

    expect(() =>
      resolveRequiredSecretKey({
        envKeys: ['HANDOVER_CREDENTIAL_SECRET', 'JWT_SECRET'],
        devFallbackKey: 'dev-fallback-only',
        purposeLabel: 'Phiếu bàn giao',
        env: {
          NODE_ENV: 'production',
          JWT_SECRET: 'replace-with-a-long-random-secret-at-least-32-chars'
        }
      })
    ).toThrow(/Chốt Bảo mật Production/);

    const prevNodeEnv = process.env.NODE_ENV;
    const prevJwtSecret = process.env.JWT_SECRET;
    try {
      process.env.NODE_ENV = 'production';
      process.env.JWT_SECRET = 'replace-with-a-long-random-secret-at-least-32-chars';
      expect(() => getSigningSecret()).toThrow(/không an toàn cho Production/);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      process.env.JWT_SECRET = prevJwtSecret;
    }
  });

  test('P0-2: Ẩn công khai /api-docs và /api/docs/database trên Production, chỉ cho phép PlatformAdmin hoặc khi bật ENABLE_SWAGGER_DOCS=true', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevSwaggerFlag = process.env.ENABLE_SWAGGER_DOCS;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.ENABLE_SWAGGER_DOCS;

      // 1. Truy cập ẩn danh hoặc bằng token nhân sự trường bình thường -> Bị ẩn 404
      await request(app).get('/api/docs/database').expect(404);
      await request(app).get('/api-docs.json').expect(404);
      await request(app)
        .get('/api/docs/database')
        .set('Authorization', `Bearer ${schoolAdminToken}`)
        .expect(404);

      // 2. Truy cập bằng Bearer Token của PlatformAdmin -> Được phép 200
      const adminDictRes = await request(app)
        .get('/api/docs/database')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .expect(200);
      expect(adminDictRes.body.success).toBe(true);
      expect(adminDictRes.body.totalZones).toBe(7);

      // 3. Khi bật tường minh ENABLE_SWAGGER_DOCS=true -> Cho phép mở công khai
      process.env.ENABLE_SWAGGER_DOCS = 'true';
      await request(app).get('/api/docs/database').expect(200);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevSwaggerFlag === undefined) {
        delete process.env.ENABLE_SWAGGER_DOCS;
      } else {
        process.env.ENABLE_SWAGGER_DOCS = prevSwaggerFlag;
      }
    }
  });

  test('P0-4: Bật PARENT_RANDOM_INITIAL_PASSWORD=true sinh mật khẩu ngẫu nhiên riêng cho từng Phụ huynh và gắn cờ mustChangePassword khi đăng nhập', async () => {
    const prevRandomFlag = process.env.PARENT_RANDOM_INITIAL_PASSWORD;
    try {
      process.env.PARENT_RANDOM_INITIAL_PASSWORD = 'true';

      await request(app)
        .post('/api/students')
        .set('Authorization', `Bearer ${schoolAdminToken}`)
        .send({
          fullName: 'Phạm Gia Huy',
          birthDate: '2022-05-10',
          gender: 'male',
          classroomId: String(classroom._id),
          schoolYear: '2026-2027',
          parents: [{ fullName: 'Phạm Quốc Bảo', phone: '0912345001', relationship: 'father', isPrimary: true }]
        })
        .expect(201);

      await request(app)
        .post('/api/students')
        .set('Authorization', `Bearer ${schoolAdminToken}`)
        .send({
          fullName: 'Đỗ Minh Anh',
          birthDate: '2022-08-19',
          gender: 'female',
          classroomId: String(classroom._id),
          schoolYear: '2026-2027',
          parents: [{ fullName: 'Đỗ Thanh Tùng', phone: '0912345002', relationship: 'father', isPrimary: true }]
        })
        .expect(201);

      const parent1 = await User.findOne({ tenantId: tenant._id, username: '0912345001' })
        .select('+handoverSlip.encryptedPassword.iv +handoverSlip.encryptedPassword.tag +handoverSlip.encryptedPassword.cipherText')
        .lean();
      const parent2 = await User.findOne({ tenantId: tenant._id, username: '0912345002' })
        .select('+handoverSlip.encryptedPassword.iv +handoverSlip.encryptedPassword.tag +handoverSlip.encryptedPassword.cipherText')
        .lean();

      const pwd1 = decryptHandoverPassword(tenant._id, parent1.handoverSlip.encryptedPassword);
      const pwd2 = decryptHandoverPassword(tenant._id, parent2.handoverSlip.encryptedPassword);

      expect(pwd1.length).toBeGreaterThanOrEqual(10);
      expect(pwd2.length).toBeGreaterThanOrEqual(10);
      expect(pwd1).not.toBe('12345678');
      expect(pwd1).not.toBe(pwd2);

      // Đăng nhập bằng mật khẩu ngẫu nhiên trên Phiếu bàn giao -> Thành công và nhận cờ mustChangePassword: true
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({
          schoolCode: 'KINDEXA-PROD',
          username: '0912345001',
          password: pwd1
        })
        .expect(200);

      expect(loginRes.body.success).toBe(true);
      expect(loginRes.body.user.mustChangePassword).toBe(true);
    } finally {
      if (prevRandomFlag === undefined) {
        delete process.env.PARENT_RANDOM_INITIAL_PASSWORD;
      } else {
        process.env.PARENT_RANDOM_INITIAL_PASSWORD = prevRandomFlag;
      }
    }
  });
});
