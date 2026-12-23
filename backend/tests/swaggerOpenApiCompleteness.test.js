'use strict';

/**
 * @fileoverview Bộ kiểm thử tự động kiểm định tính đầy đủ, hợp lệ chuẩn OpenAPI 3.0.3 của tài liệu Swagger Kindexa v3.1:
 * - Kiểm tra 100% các API Webhook Máy chấm công Hikvision, Điểm danh & Gán Thẻ từ RFID Học sinh, Sinh trắc học Nhân sự,
 *   Bảng chấm công tháng, Đăng nhập 1 bước và Dọn dữ liệu / Xóa trắng / Xóa trường của SuperAdmin.
 * - Kiểm tra độ phủ toàn bộ route SaaS đang hoạt động và kỷ luật kích thước file <= 350 dòng theo AGENTS.md.
 */

const fs = require('fs');
const path = require('path');
const request = require('supertest');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'swagger_test_jwt_secret_at_least_32_characters_2026!';

const assembleSaasApp = require('../src/saas/assembleSaasApp');
const { getOpenApiSpecAndDictionary, resetSwaggerCache } = require('../src/docs/swaggerSetup');
const { REGISTERED_BACKEND_MODULES } = require('../src/modules/moduleRegistry');

const normalizeOpenApiPath = (rawPath) =>
  String(rawPath || '')
    .replace(/\{([^}]+)\}/g, ':param')
    .replace(/:[a-zA-Z0-9_]+/g, ':param')
    .replace(/\/+/g, '/')
    .replace(/\/+$/, '') || '/';

describe('Swagger / OpenAPI 3.0.3 Completeness & Webhook/RFID Spec Verification', () => {
  let app;
  let spec;
  let databaseDictionary;

  beforeAll(() => {
    resetSwaggerCache();
    const built = getOpenApiSpecAndDictionary();
    spec = built.spec;
    databaseDictionary = built.databaseDictionary;
    app = assembleSaasApp();
  });

  test('1. OpenAPI 3.0.3 metadata, 16 tags, 4 securitySchemes & 7-zone DB dictionary are complete', () => {
    expect(spec.openapi).toBe('3.0.3');
    expect(spec.info.version).toBe('3.1.0');
    expect(Array.isArray(spec.tags)).toBe(true);
    expect(spec.tags.length).toBeGreaterThanOrEqual(16);

    const schemes = spec.components.securitySchemes;
    expect(schemes).toHaveProperty('BearerAuth');
    expect(schemes).toHaveProperty('WebhookTokenHeader');
    expect(schemes).toHaveProperty('DeviceApiKeyHeader');
    expect(schemes).toHaveProperty('WebhookHmacSignature');

    const schemas = spec.components.schemas;
    expect(schemas).toHaveProperty('HikvisionWebhookEventPayload');
    expect(schemas).toHaveProperty('WebhookIngestResponse');
    expect(schemas).toHaveProperty('StudentRfidCardAssignRequest');
    expect(schemas).toHaveProperty('StudentRfidKioskCheckInRequest');
    expect(schemas).toHaveProperty('SuperAdminSchoolPurgeRequest');
    expect(schemas).toHaveProperty('DB_PlatformAuditLog');
    expect(schemas.DB_PlatformAuditLog.properties).toHaveProperty('ipAddress');

    expect(databaseDictionary).toHaveLength(7);
  });

  test('2. Webhook Hikvision & Student RFID Card Attendance endpoints have full request/response specs', () => {
    // URL nhúng secret khuyến nghị cho Hikvision HTTP Listening
    const hikTokenWebhook = spec.paths['/api/attendance/webhook/token/{token}/{schoolCode}']?.post;
    expect(hikTokenWebhook).toBeDefined();
    expect(hikTokenWebhook.requestBody.content).toHaveProperty('application/json');
    expect(hikTokenWebhook.requestBody.content).toHaveProperty('multipart/form-data');
    const examples = hikTokenWebhook.requestBody.content['application/json'].examples;
    expect(examples.studentRfidCardTap.value.AccessControllerEvent.subEventType).toBe(1);
    expect(examples.studentRfidCardTap.value.AccessControllerEvent.cardNo).toBeTruthy();
    expect(examples.staffBiometricFaceScan.value.AccessControllerEvent.subEventType).toBe(75);

    // Gán / gỡ mã thẻ từ RFID học sinh
    const assignRfidOp = spec.paths['/api/timekeeping/student-cards/{studentId}']?.put;
    expect(assignRfidOp).toBeDefined();
    expect(assignRfidOp.responses).toHaveProperty('200');
    expect(assignRfidOp.responses).toHaveProperty('409');

    // Điểm danh thẻ từ Kiosk & Cổng Bảo vệ
    expect(spec.paths['/api/attendance/check-in']?.post).toBeDefined();
    expect(spec.paths['/api/guard/qr/resolve']?.post).toBeDefined();
    expect(spec.paths['/api/timekeeping/device-events']?.post).toBeDefined();
    expect(spec.paths['/api/timekeeping/devices/webhook-secret/rotate']?.post).toBeDefined();
    expect(spec.paths['/api/timekeeping/devices/simulate-webhook']?.post).toBeDefined();
    expect(spec.paths['/api/timekeeping/live-stream']?.get).toBeDefined();
  });

  test('3. Unified 1-step Auth, Timesheet module & SuperAdmin Purge/Audit endpoints are documented', () => {
    const loginProps =
      spec.paths['/api/auth/login']?.post?.requestBody?.content?.['application/json']?.schema;
    expect(loginProps.required).toEqual(['username', 'password']);
    expect(spec.paths['/api/auth/forgot-password']?.post).toBeDefined();
    expect(spec.paths['/api/auth/reset-password']?.post).toBeDefined();

    expect(spec.paths['/api/timekeeping/timesheet/monthly']?.get).toBeDefined();
    expect(spec.paths['/api/timekeeping/timesheet/me']?.get).toBeDefined();
    expect(spec.paths['/api/timekeeping/payroll-salary-configs']?.get).toBeDefined();

    expect(spec.paths['/api/multi-school/schools/purge-preview']?.post).toBeDefined();
    expect(spec.paths['/api/multi-school/schools/purge']?.post).toBeDefined();
    expect(spec.paths['/api/multi-school/schools/{id}']?.delete).toBeDefined();
    expect(spec.paths['/api/multi-school/accounts/duplicates/separate']?.post).toBeDefined();
  });

  test('4. 100% of active SaaS router endpoints are covered in OpenAPI paths', () => {
    const backendRoot = path.resolve(__dirname, '..');
    const documentedSet = new Set();
    for (const [routePath, methods] of Object.entries(spec.paths || {})) {
      const norm = normalizeOpenApiPath(routePath);
      for (const m of Object.keys(methods)) {
        if (['get', 'post', 'put', 'patch', 'delete'].includes(m.toLowerCase())) {
          documentedSet.add(`${m.toUpperCase()} ${norm}`);
        }
      }
    }

    const routeFilesMap = [
      ['/api/webhooks/timekeeping', 'src/routes/timekeepingWebhookRoutes.js'],
      ['/api/auth', 'src/saas/routes/schoolAuthRoutes.js'],
      ['/api/v1/platform/auth', 'src/saas/routes/platformAuthRoutes.js'],
      ['/api/v1/platform/tenants', 'src/saas/routes/platformTenantRoutes.js'],
      ['/api/classrooms', 'src/saas/routes/schoolClassroomRoutes.js'],
      ['/api/students', 'src/saas/routes/schoolStudentRoutes.js'],
      ['/api/attendance', 'src/saas/routes/schoolAttendanceRoutes.js'],
      ['/api/system', 'src/saas/routes/schoolSystemUserRoutes.js'],
      ['/api/hr', 'src/saas/routes/schoolHrRoutes.js'],
      ['/api/timekeeping', 'src/saas/routes/schoolTimekeepingRoutes.js'],
      ['/api/multi-school', 'src/saas/routes/multiSchoolAdminRoutes.js'],
      ['/api/finance', 'src/saas/routes/schoolFinanceRoutes.js'],
      ['/api/reports', 'src/saas/routes/schoolReportRoutes.js'],
      ['/api/reports', 'src/saas/routes/schoolPrincipalReportRoutes.js'],
      ['/api/nutrition', 'src/saas/routes/schoolNutritionRoutes.js'],
      ['/api/notifications', 'src/saas/routes/schoolNotificationRoutes.js'],
      ['/api/chat', 'src/saas/routes/schoolChatRoutes.js'],
      ['/api/class-communication', 'src/saas/routes/schoolClassroomCommunicationRoutes.js'],
      ['/api/pickups', 'src/saas/routes/schoolPickupRoutes.js'],
      ['/api/guard', 'src/saas/routes/schoolGuardRoutes.js'],
      ['/api/procurement', 'src/saas/routes/schoolProcurementRoutes.js'],
      ['/api/parent-feedback', 'src/saas/routes/schoolParentFeedbackRoutes.js'],
      ['/api/student-profile-change-requests', 'src/saas/routes/schoolStudentProfileChangeRequestRoutes.js']
    ];

    const scanRouter = (prefix, relFile) => {
      const fullPath = path.join(backendRoot, relFile);
      if (!fs.existsSync(fullPath)) return [];
      const txt = fs.readFileSync(fullPath, 'utf8');
      const items = [];
      for (const match of txt.matchAll(/router\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/g)) {
        const method = match[1].toUpperCase();
        const combined = `${prefix}${match[2] === '/' ? '' : match[2]}`;
        items.push(`${method} ${normalizeOpenApiPath(combined)} (${method} ${combined})`);
      }
      return items;
    };

    const allScanned = [];
    for (const [pfx, rel] of routeFilesMap) {
      allScanned.push(...scanRouter(pfx, rel));
    }
    for (const mod of REGISTERED_BACKEND_MODULES || []) {
      const prefixes = (mod.mountPaths || []).filter((p) => !p.startsWith('/api/v1/'));
      const modDirName = mod.moduleKey.replace(/_/g, '-');
      const modFullDir = path.join(backendRoot, 'src/modules', modDirName);
      if (!fs.existsSync(modFullDir)) continue;
      for (const rf of fs.readdirSync(modFullDir).filter((f) => f.endsWith('.routes.js'))) {
        for (const pfx of prefixes) {
          allScanned.push(...scanRouter(pfx, `src/modules/${modDirName}/${rf}`));
        }
      }
    }

    const missing = allScanned.filter((entry) => {
      const normKey = entry.split(' (')[0];
      return !documentedSet.has(normKey);
    });
    expect(missing).toEqual([]);
  });

  test('5. HTTP endpoints /api-docs, /api-docs.json, /api/openapi.json & /api/docs/database respond 200 and obey strict CSP', async () => {
    const [jsonRes, aliasRes, dbRes, uiRes, jsRes] = await Promise.all([
      request(app).get('/api-docs.json'),
      request(app).get('/api/openapi.json'),
      request(app).get('/api/docs/database'),
      request(app).get('/api-docs/'),
      request(app).get('/api-docs/kindexa-swagger-enhancer.js')
    ]);

    expect(jsonRes.status).toBe(200);
    expect(jsonRes.body.openapi).toBe('3.0.3');
    expect(aliasRes.status).toBe(200);
    expect(aliasRes.body.info.version).toBe('3.1.0');
    expect(dbRes.status).toBe(200);
    expect(dbRes.body.success).toBe(true);
    expect(dbRes.body.totalZones).toBe(7);
    expect(uiRes.status).toBe(200);
    expect(uiRes.text).toContain('swagger-ui');
    expect(uiRes.text).toContain('./kindexa-swagger-enhancer.js');
    // Chống vi phạm Content-Security-Policy (script-src 'self'): không được có thẻ <script> inline không có src
    expect(uiRes.text).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/i);
    expect(jsRes.status).toBe(200);
    expect(jsRes.headers['content-type']).toMatch(/javascript/);
    expect(jsRes.text).not.toContain('onclick=');
  });

  test('6. All newly created/refactored Swagger doc files strictly obey AGENTS.md <= 350 lines limit', () => {
    const docsDir = path.resolve(__dirname, '../src/docs');
    const targetFiles = [
      path.join(docsDir, 'swaggerSetup.js'),
      path.join(docsDir, 'swaggerUiTheme.js'),
      path.join(docsDir, 'swaggerOverviewAndSchemas.js'),
      ...fs.readdirSync(path.join(docsDir, 'paths')).map((f) => path.join(docsDir, 'paths', f)),
      __filename
    ];

    for (const filePath of targetFiles) {
      const lineCount = fs.readFileSync(filePath, 'utf8').split(/\r?\n/).length;
      expect({ file: path.basename(filePath), lineCount }).toEqual({
        file: path.basename(filePath),
        lineCount: expect.any(Number)
      });
      expect(lineCount).toBeLessThanOrEqual(350);
    }
  });
});
