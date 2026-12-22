'use strict';

/**
 * @fileoverview Kiểm thử Tự động Kỷ luật Kiến trúc Pluggable Modular Monolith (`modularArchitectureGuard.test.js`).
 *
 * Bảo vệ dài hạn toàn bộ quy tắc trong `AGENTS.md`:
 * 1. Mọi file mã nguồn bên trong `backend/src/modules/**` và `frontend/src/modules/**` bắt buộc `<= 350 dòng`.
 * 2. Mọi file `*.controller.js` bên trong `backend/src/modules/**` bắt buộc `<= 150 dòng`.
 * 3. Mỗi thư mục module con trong `backend/src/modules/<name>` bắt buộc có cổng `index.js` và tài liệu `README.md`.
 * 4. Xác minh Module Khuôn Mẫu Chuẩn `cashbook` đăng ký đúng vào `moduleRegistry` và vận hành chính xác qua SaaS App.
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const testDbBootstrap = require('../src/saas/testDbBootstrap');
const createSaasApp = require('../src/saas/createSaasApp');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');
const { hashPassword } = require('../src/utils/passwordHash');
const {
  getRegisteredBackendModules,
  getModulePublicServices
} = require('../src/modules/moduleRegistry');

const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');

const PROJECT_ROOT = path.resolve(__dirname, '../..');
const BACKEND_MODULES_DIR = path.join(PROJECT_ROOT, 'backend/src/modules');
const FRONTEND_MODULES_DIR = path.join(PROJECT_ROOT, 'frontend/src/modules');
const MAX_FILE_LINES = 350;
const MAX_CONTROLLER_LINES = 150;

const collectCodeFiles = (dirPath) => {
  if (!fs.existsSync(dirPath)) return [];
  const result = [];
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      result.push(...collectCodeFiles(full));
    } else if (/\.(js|jsx|css)$/.test(entry.name)) {
      result.push(full);
    }
  }
  return result;
};

describe('Modular Monolith Architecture Guard & Cashbook Reference Module', () => {
  let bootstrapInstance;
  let app;
  let tenant;
  let accountantToken;

  beforeAll(async () => {
    bootstrapInstance = await testDbBootstrap.startTestDb({
      instanceOpts: [{ dbName: 'kindexa_modular_guard_test' }]
    });
    app = createSaasApp({
      mongoUri: bootstrapInstance.uri,
      connection: bootstrapInstance.connection,
      saasMode: 'phase1e'
    });

    await Promise.all([Tenant.syncIndexes(), User.syncIndexes()]);

    tenant = await Tenant.create({
      code: 'KINDEXA-MOD',
      name: 'Trường Mầm non Kindexa Modular',
      status: 'active',
      enabledModules: ['finance', 'classrooms', 'students']
    });

    const accountant = await User.create({
      tenantId: tenant._id,
      username: 'kt_modular',
      passwordHash: await hashPassword('Accountant@2026'),
      role: 'accountant',
      status: 'active',
      profile: { fullName: 'Kế toán trưởng Kindexa' }
    });
    accountantToken = generateSchoolUserToken(accountant, tenant);
  });

  afterAll(async () => {
    if (bootstrapInstance) {
      await bootstrapInstance.stop();
    }
  });

  test('1. Kỷ luật kích thước file: Toàn bộ file trong backend/src/modules và frontend/src/modules <= 350 dòng, Controller <= 150 dòng', () => {
    const allModuleFiles = [
      ...collectCodeFiles(BACKEND_MODULES_DIR),
      ...collectCodeFiles(FRONTEND_MODULES_DIR)
    ];
    expect(allModuleFiles.length).toBeGreaterThanOrEqual(10);

    const violations = [];
    for (const filePath of allModuleFiles) {
      const rel = path.relative(PROJECT_ROOT, filePath).replace(/\\/g, '/');
      const lineCount = fs.readFileSync(filePath, 'utf8').split(/\r?\n/).length;
      const limit = filePath.endsWith('.controller.js') ? MAX_CONTROLLER_LINES : MAX_FILE_LINES;
      if (lineCount > limit) {
        violations.push(`${rel} vượt ngưỡng (${lineCount}/${limit} dòng)`);
      }
    }
    expect(violations).toEqual([]);
  });

  test('2. Chuẩn bàn giao Module: Mỗi thư mục module Backend đều có đủ cổng index.js và tài liệu README.md', () => {
    const subDirs = fs
      .readdirSync(BACKEND_MODULES_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory());
    expect(subDirs.length).toBeGreaterThanOrEqual(1);

    for (const dir of subDirs) {
      const modDir = path.join(BACKEND_MODULES_DIR, dir.name);
      expect(fs.existsSync(path.join(modDir, 'index.js'))).toBe(true);
      expect(fs.existsSync(path.join(modDir, 'README.md'))).toBe(true);
    }
  });

  test('3. Module Registry & Cashbook Reference Module hoạt động trọn luồng tra cứu và lưu đối soát ngày', async () => {
    const modules = getRegisteredBackendModules();
    const cashbookMod = modules.find((m) => m.moduleKey === 'cashbook');
    expect(cashbookMod).toBeTruthy();
    expect(cashbookMod.licenseModuleKey).toBe('finance');

    const publicSvc = getModulePublicServices('cashbook');
    expect(typeof publicSvc.getCashbookData).toBe('function');
    expect(typeof publicSvc.loadEntries).toBe('function');

    const getRes = await request(app)
      .get('/api/finance/cashbook?from=2026-12-01&to=2026-12-15&page=1')
      .set('Authorization', `Bearer ${accountantToken}`)
      .expect(200);
    expect(getRes.body.success).toBe(true);
    expect(Array.isArray(getRes.body.daily)).toBe(true);

    const putRes = await request(app)
      .put('/api/finance/cashbook/reconciliation')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        workDate: '2026-12-10',
        actual: { cashIn: 0, cashOut: 0, bankIn: 0, bankOut: 0, walletIn: 0, walletOut: 0 },
        evidenceReference: 'SQ-20261210-01',
        note: 'Đối soát sổ quỹ mẫu chuẩn Modular',
        expectedRevision: 0
      })
      .expect(200);

    expect(putRes.body.success).toBe(true);
    expect(putRes.body.data.revision).toBe(1);
    expect(putRes.body.data.status).toBe('matched');
  });

  test('4. An toàn Docker Production (/app/src + /app/shared): Không file nào trong backend/src gọi trực tiếp require(../../../shared/...) mà không có fallback Docker ../../shared', () => {
    const backendSrcDir = path.join(PROJECT_ROOT, 'backend/src');
    const backendFiles = collectCodeFiles(backendSrcDir);
    const unsafeDirectSharedRequires = [];

    for (const filePath of backendFiles) {
      const rel = path.relative(PROJECT_ROOT, filePath).replace(/\\/g, '/');
      const content = fs.readFileSync(filePath, 'utf8');
      if (/require\(['"`](?:\.\.\/)+shared\//.test(content)) {
        unsafeDirectSharedRequires.push(rel);
      }
    }

    expect(unsafeDirectSharedRequires).toEqual([]);
  });
});
