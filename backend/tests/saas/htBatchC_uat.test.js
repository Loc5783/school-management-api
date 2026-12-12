'use strict';

/**
 * Kiểm thử UAT chuyên sâu Batch C của Hiệu trưởng (`ht_minhtam`, role `principal`):
 * - HT-07: An ninh & Sự cố cổng trường (`/guard`) — Bảo vệ báo sự cố nghiêm trọng -> Hiệu trưởng nhận chuông thông báo,
 *   tiếp nhận sự cố & gửi Chỉ đạo của Ban Giám hiệu -> Thẻ "AN NINH CỔNG" (priorityIncidents) bên Bảo vệ giảm ngay lập tức.
 * - HT-08: Nghỉ phép Nhân sự & Nhật ký trường (`/hr`, `/audit-logs`) — Kiểm tra API đơn nghỉ phép nhân sự,
 *   nhật ký kiểm toán trường và đối soát toàn bộ 79 mã `AuditLog.action` + `AttendanceAuditLog.action` + `PayrollEvent.action`
 *   giữa Backend (`auditNaturalLanguage.js`) và Frontend (`auditDisplayHelpers.js`).
 * - HT-13: Xác minh quyền truy cập thông tin người dùng Hiệu trưởng (`/api/auth/me`) phục vụ Topbar "? Hướng dẫn" (`RoleFeatureGuideModal`).
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.PLATFORM_JWT_SECRET = 'platform-test-secret-long-enough-for-superadmin-12345';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(120000);

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const assembleSaasApp = require('../../src/saas/assembleSaasApp');
const PlatformAdmin = require('../../src/models/zone1_system/PlatformAdmin');
const AuditLog = require('../../src/models/zone1_system/AuditLog');
const AttendanceAuditLog = require('../../src/models/zone2_hr/AttendanceAuditLog');
const PayrollEvent = require('../../src/models/zone2_hr/PayrollEvent');
const Notification = require('../../src/models/zone1_system/Notification');
const SecurityIncident = require('../../src/models/zone3_school/SecurityIncident');
const { generatePlatformAdminToken } = require('../../src/saas/utils/saasJwt');
const { getWorkDate, addWorkDays } = require('../../src/utils/dateHelpers');
const { enrichAuditNaturalLanguage } = require('../../src/utils/auditNaturalLanguage');

const BGH_INSTRUCTION = 'Phối hợp kỹ thuật khóa cổng phụ và phân luồng sang cổng chính';

const nextWeekday = () => {
  let candidate = addWorkDays(getWorkDate(), 1);
  for (let i = 0; i < 7; i += 1) {
    const dow = new Date(`${candidate}T00:00:00Z`).getUTCDay();
    if (dow >= 1 && dow <= 5) return candidate;
    candidate = addWorkDays(candidate, 1);
  }
  return candidate;
};

describe('UAT Batch C (Hiệu trưởng ht_minhtam): HT-07, HT-08, HT-13', () => {
  let mongoServer;
  let app;
  const tokens = {};
  const users = {};
  const employees = {};
  const schoolCode = 'TRG-BATCHC';
  let tenantId;

  const login = async (username, password) => {
    const res = await request(app).post('/api/auth/login').send({ username, password, schoolCode });
    expect(res.status).toBe(200);
    return res.body;
  };

  beforeAll(async () => {
    mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(mongoServer.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });

    const superAdmin = await PlatformAdmin.create({
      username: 'superadmin_batchc',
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
        name: 'Trường Mầm non Bình Minh',
        address: 'Ba Đình, Hà Nội',
        contactPhone: '02439998888',
        contactEmail: 'vp@binhminh.edu.vn',
        representativeName: 'Nguyễn Thị Minh Tâm',
        maxCampuses: 3,
        maxStudents: 300,
        maxEmployees: 80,
        adminUsername: 'admin_binhminh',
        adminPassword: 'SchoolAdmin@2026',
        adminFullName: 'Quản trị Bình Minh',
        adminEmail: 'admin@binhminh.edu.vn'
      });
    expect(schoolRes.status).toBe(201);
    tenantId = schoolRes.body.data?.school?._id || schoolRes.body.data?.tenant?._id || schoolRes.body.data?._id;

    const adminLogin = await login('admin_binhminh', 'SchoolAdmin@2026');
    tokens.admin = adminLogin.token;
    users.admin = adminLogin.user;
    if (!tenantId) {
      tenantId = adminLogin.tenant?._id || adminLogin.user?.tenantId;
    }

    // 1. Tạo Hiệu trưởng ht_minhtam (role: principal, position: principal)
    const htRes = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        employeeCode: 'NV001',
        fullName: 'Nguyễn Thị Minh Tâm',
        position: 'principal',
        phone: '0901111222',
        email: 'minhtam@binhminh.edu.vn',
        idCard: '001185001234',
        salaryConfig: { baseSalary: 18000000 },
        createAccount: true,
        accountUsername: 'ht_minhtam',
        accountPassword: 'MatKhau@2026',
        accountRole: 'principal'
      });
    expect(htRes.status).toBe(201);
    employees.principal = htRes.body.data;

    const principalLogin = await login('ht_minhtam', 'MatKhau@2026');
    tokens.principal = principalLogin.token;
    users.principal = principalLogin.user;

    // 2. Tạo Bảo vệ cổng trường bv_thanh (role: guard, position: security)
    const guardRes = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        employeeCode: 'NV002',
        fullName: 'Phạm Văn Thành',
        position: 'security',
        phone: '0902222333',
        email: 'thanh.bv@binhminh.edu.vn',
        idCard: '001185005678',
        salaryConfig: { baseSalary: 8500000 },
        createAccount: true,
        accountUsername: 'bv_thanh',
        accountPassword: 'MatKhau@2026',
        accountRole: 'guard'
      });
    expect(guardRes.status).toBe(201);
    employees.guard = guardRes.body.data;

    const guardLogin = await login('bv_thanh', 'MatKhau@2026');
    tokens.guard = guardLogin.token;
    users.guard = guardLogin.user;

    // 3. Tạo Giáo viên phụ lớp / Bảo mẫu & Tổng phụ trách để kiểm thử đa dạng chức danh và đơn xin nghỉ phép
    const teacherRes = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        employeeCode: 'NV003',
        fullName: 'Lê Thị Thu Hương',
        position: 'assistant_teacher',
        phone: '0903333444',
        email: 'huong.bm@binhminh.edu.vn',
        idCard: '001192009999',
        salaryConfig: { baseSalary: 9000000 },
        createAccount: true,
        accountUsername: 'bm_huong',
        accountPassword: 'MatKhau@2026',
        accountRole: 'teacher'
      });
    expect(teacherRes.status).toBe(201);
    employees.teacher = teacherRes.body.data;

    const teacherLogin = await login('bm_huong', 'MatKhau@2026');
    tokens.teacher = teacherLogin.token;
    users.teacher = teacherLogin.user;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  // =========================================================================
  // 1. HT-07 — AN NINH & SỰ CỐ CỔNG TRƯỜNG (/guard)
  // =========================================================================
  describe('HT-07: An ninh & Sự cố cổng trường (/guard)', () => {
    let seriousIncidentId;

    test('Bước 1: Bảo vệ ghi nhận sự cố mức độ "Nghiêm trọng" (severity = "serious") tại cổng trường; kiểm tra enum chặn "critical"/"high"', async () => {
      // Kiểm tra hệ thống dùng chính xác enum ['normal', 'serious', 'emergency']
      const schemaSeverityEnum = SecurityIncident.schema.path('severity').enumValues;
      expect(schemaSeverityEnum).toEqual(['normal', 'serious', 'emergency']);

      const invalidSeverityRes = await request(app)
        .post('/api/guard/incidents')
        .set('Authorization', `Bearer ${tokens.guard}`)
        .send({
          category: 'equipment',
          severity: 'critical',
          location: 'Cổng phụ phía Đông',
          description: 'Thử nghiệm sai mã mức độ'
        });
      expect(invalidSeverityRes.status).toBe(400);
      expect(invalidSeverityRes.body.message).toMatch(/Mức độ sự cố không hợp lệ/);

      // Bảo vệ ghi nhận sự cố mức độ "serious" (Nghiêm trọng)
      const createRes = await request(app)
        .post('/api/guard/incidents')
        .set('Authorization', `Bearer ${tokens.guard}`)
        .send({
          category: 'equipment',
          severity: 'serious',
          location: 'Cổng phụ phía Đông',
          description: 'Chốt khóa từ cổng phụ bị kẹt không đóng khít lúc giờ cao điểm đón trẻ',
          actionTaken: 'Đã cử bảo vệ đứng chốt trực tiếp tại cổng phụ'
        });

      expect(createRes.status).toBe(201);
      expect(createRes.body.success).toBe(true);
      expect(createRes.body.data.severity).toBe('serious');
      expect(createRes.body.data.status).toBe('open');
      expect(createRes.body.data.acknowledgedAt).toBeNull();
      seriousIncidentId = createRes.body.data._id;

      // Kiểm tra Dashboard Bảo vệ ngay sau khi tạo sự cố: priorityIncidents = 1 (Thẻ AN NINH CỔNG báo "1 sự cố chờ BGH tiếp nhận")
      const guardDashBefore = await request(app)
        .get('/api/guard/dashboard')
        .set('Authorization', `Bearer ${tokens.guard}`);
      expect(guardDashBefore.status).toBe(200);
      expect(guardDashBefore.body.data.priorityIncidents).toHaveLength(1);
      expect(String(guardDashBefore.body.data.priorityIncidents[0]._id)).toBe(String(seriousIncidentId));
      expect(guardDashBefore.body.data.summary.openIncidents).toBe(1);
    });

    test('Bước 2: Hiệu trưởng ht_minhtam nhận được thông báo ở chuông Notification (link: "/guard") và truy cập được mục Sự cố an ninh + Bảng tổng hợp BGH', async () => {
      const notifRes = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${tokens.principal}`);
      expect(notifRes.status).toBe(200);
      expect(notifRes.body.unread).toBeGreaterThanOrEqual(1);

      const securityNotif = notifRes.body.data.find(
        (n) => String(n.metadata?.incidentId) === String(seriousIncidentId)
      );
      expect(securityNotif).toBeTruthy();
      expect(securityNotif.title).toContain('Sự cố nghiêm trọng tại Cổng phụ phía Đông');
      expect(securityNotif.link).toBe('/guard');
      expect(securityNotif.metadata?.priority).toBe('high');

      // Hiệu trưởng truy cập /api/guard/dashboard và /api/guard/incidents
      const [htGuardDash, htIncidents] = await Promise.all([
        request(app).get('/api/guard/dashboard').set('Authorization', `Bearer ${tokens.principal}`),
        request(app).get('/api/guard/incidents').set('Authorization', `Bearer ${tokens.principal}`)
      ]);
      expect(htGuardDash.status).toBe(200);
      expect(htGuardDash.body.data.priorityIncidents).toHaveLength(1);
      expect(htIncidents.status).toBe(200);
      expect(htIncidents.body.data.some((item) => String(item._id) === String(seriousIncidentId))).toBe(true);
    });

    test('Bước 3 & 4: Hiệu trưởng bấm "Tiếp nhận sự cố" & nhập "Chỉ đạo của Ban Giám hiệu" -> Thẻ "AN NINH CỔNG" bên Bảo vệ giảm số sự cố chờ BGH tiếp nhận ngay lập tức và hiển thị đúng nội dung chỉ đạo', async () => {
      // Bảo vệ không được tự bấm tiếp nhận cảnh báo của BGH
      const guardAckForbidden = await request(app)
        .patch(`/api/guard/incidents/${seriousIncidentId}/acknowledge`)
        .set('Authorization', `Bearer ${tokens.guard}`);
      expect(guardAckForbidden.status).toBe(403);

      // Hiệu trưởng tiếp nhận sự cố + gửi chỉ đạo (đúng luồng submitManagementInstruction tại GuardOperations.jsx:317-321)
      const ackRes = await request(app)
        .patch(`/api/guard/incidents/${seriousIncidentId}/acknowledge`)
        .set('Authorization', `Bearer ${tokens.principal}`);
      expect(ackRes.status).toBe(200);
      expect(ackRes.body.data.acknowledgedAt).toBeTruthy();
      expect(ackRes.body.data.acknowledgedByName).toBe('Nguyễn Thị Minh Tâm');

      const instructionRes = await request(app)
        .patch(`/api/guard/incidents/${seriousIncidentId}/management-instruction`)
        .set('Authorization', `Bearer ${tokens.principal}`)
        .send({ note: BGH_INSTRUCTION });
      expect(instructionRes.status).toBe(200);
      expect(instructionRes.body.data.managementNotes).toHaveLength(1);
      expect(instructionRes.body.data.managementNotes[0].note).toBe(BGH_INSTRUCTION);
      expect(instructionRes.body.data.managementNotes[0].authorName).toBe('Nguyễn Thị Minh Tâm');
      expect(instructionRes.body.data.managementNotes[0].authorRole).toBe('principal');

      // Quay lại kiểm tra API dashboard & danh sách sự cố bên Bảo vệ
      const [guardDashAfter, guardIncidentsAfter] = await Promise.all([
        request(app).get('/api/guard/dashboard').set('Authorization', `Bearer ${tokens.guard}`),
        request(app).get('/api/guard/incidents').set('Authorization', `Bearer ${tokens.guard}`)
      ]);
      expect(guardDashAfter.status).toBe(200);
      // Số sự cố chờ BGH tiếp nhận (priorityIncidents) giảm từ 1 -> 0 ngay lập tức!
      expect(guardDashAfter.body.data.priorityIncidents).toHaveLength(0);
      // Sự cố vẫn đang mở xử lý (openIncidents = 1) nên thẻ AN NINH CỔNG hạ mức từ Đỏ ("Cần chú ý khẩn / 1 sự cố chờ BGH tiếp nhận") xuống Cam ("Đang theo dõi / 1 sự cố chưa đóng")
      expect(guardDashAfter.body.data.summary.openIncidents).toBe(1);

      const updatedIncidentForGuard = guardIncidentsAfter.body.data.find(
        (item) => String(item._id) === String(seriousIncidentId)
      );
      expect(updatedIncidentForGuard).toBeTruthy();
      expect(updatedIncidentForGuard.acknowledgedAt).toBeTruthy();
      expect(updatedIncidentForGuard.acknowledgedByName).toBe('Nguyễn Thị Minh Tâm');
      expect(updatedIncidentForGuard.managementNotes).toHaveLength(1);
      expect(updatedIncidentForGuard.managementNotes[0].note).toBe(BGH_INSTRUCTION);
    });
  });

  // =========================================================================
  // 2. HT-08 — NGHỈ PHÉP NHÂN SỰ & NHẬT KÝ TRƯỜNG (/hr, /audit-logs)
  // =========================================================================
  describe('HT-08: Nghỉ phép Nhân sự & Nhật ký kiểm toán trường (/hr, /audit-logs)', () => {
    let staffLeaveId;
    const leaveDay = nextWeekday();

    test('Bước 1a: Nhân sự tạo đơn xin nghỉ phép -> Hiệu trưởng ht_minhtam xem danh sách & tổng quan đơn nghỉ phép nhân sự', async () => {
      const createLeaveRes = await request(app)
        .post('/api/hr/leave-requests')
        .set('Authorization', `Bearer ${tokens.teacher}`)
        .send({
          employeeId: employees.teacher._id,
          leaveType: 'annual',
          startDate: leaveDay,
          endDate: leaveDay,
          reason: 'Xin nghỉ phép năm đi khám sức khỏe định kỳ tại bệnh viện'
        });
      expect(createLeaveRes.status).toBe(201);
      staffLeaveId = createLeaveRes.body.data._id;

      const leaveYear = Number(leaveDay.slice(0, 4));
      const [listRes, overviewRes] = await Promise.all([
        request(app)
          .get('/api/hr/leave-requests')
          .query({ year: leaveYear, page: 1, limit: 10, status: 'pending' })
          .set('Authorization', `Bearer ${tokens.principal}`),
        request(app)
          .get('/api/hr/leave-requests/overview')
          .query({ year: leaveYear, date: leaveDay })
          .set('Authorization', `Bearer ${tokens.principal}`)
      ]);

      expect(listRes.status).toBe(200);
      expect(listRes.body.data.some((r) => String(r._id) === String(staffLeaveId))).toBe(true);
      expect(overviewRes.status).toBe(200);
      const teacherRow = overviewRes.body.data.employees.find(
        (e) => String(e._id) === String(employees.teacher._id)
      );
      expect(teacherRow).toBeTruthy();
      expect(teacherRow.pendingDays).toBe(1);

      // Kiểm tra thông báo chuông đơn nghỉ nhân viên gửi Hiệu trưởng hiển thị ngày dd/mm/yyyy (không có YYYY-MM-DD thô)
      const htNotifsRes = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${tokens.principal}`);
      expect(htNotifsRes.status).toBe(200);
      const leaveNotif = htNotifsRes.body.data.find((n) => n.type === 'leave_request');
      expect(leaveNotif).toBeTruthy();
      expect(leaveNotif.message).toMatch(/\b\d{2}\/\d{2}\/\d{4}\b/);
      expect(leaveNotif.message).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/);
    });

    test('Bước 1b: Tạo các bản ghi AuditLog đa dạng trong trường (gồm cả các mã đặc biệt) -> Hiệu trưởng gọi API /api/hr/audit nhận kết quả & kiểm tra bản dịch tiếng Việt trả về', async () => {
      // Tạo thêm một số bản ghi AuditLog đặc thù của trường (bao gồm cả 5 mã nghi vấn chưa có trong ACTION_TITLES của backend)
      const targetObjId = new mongoose.Types.ObjectId();
      const specialActions = [
        'INTERNAL_ACCOUNT_SUSPENDED',
        'INTERNAL_ACCOUNT_RESUMED',
        'INTERNAL_ACCOUNT_RESTORED',
        'SUPERADMIN_SUPPORT_SESSION_STARTED',
        'MANUAL_TIMEKEEPING_OVERRIDE',
        'REVEAL_SENSITIVE_HR_DATA',
        'EMPLOYEE_LEAVE_APPROVED'
      ];

      await AuditLog.insertMany(
        specialActions.map((act) => ({
          tenantId: new mongoose.Types.ObjectId(String(tenantId)),
          actorId: users.admin._id || users.admin.id,
          actorUsername: 'admin_binhminh',
          actorName: 'Quản trị Bình Minh',
          actorRole: 'admin',
          action: act,
          targetType: 'Employee',
          targetId: employees.teacher._id || targetObjId,
          before: { status: 'active' },
          after: { status: 'on_leave' },
          reason: `Kiểm thử kiểm toán mã ${act}`,
          occurredAt: new Date()
        }))
      );

      const [optionsRes, auditListRes] = await Promise.all([
        request(app).get('/api/hr/audit/options').set('Authorization', `Bearer ${tokens.principal}`),
        request(app)
          .get('/api/hr/audit')
          .query({ operation: 'change', page: 1, pageSize: 50 })
          .set('Authorization', `Bearer ${tokens.principal}`)
      ]);

      expect(optionsRes.status).toBe(200);
      expect(optionsRes.body.data.categories.length).toBeGreaterThan(10);
      expect(auditListRes.status).toBe(200);
      expect(auditListRes.body.data.total).toBeGreaterThanOrEqual(specialActions.length);

      const rows = auditListRes.body.data.rows;
      // Kiểm tra mọi bản ghi trả về cho Hiệu trưởng không bị lọt mã SNAKE_CASE tiếng Anh lên naturalTitle
      for (const row of rows) {
        expect(row.naturalTitle).toBeTruthy();
        expect(/^[A-Z0-9_]{6,}$/.test(row.naturalTitle)).toBe(false);
      }
    });

    test('Bước 2: Đối chiếu 100% mã action trong AuditLog, AttendanceAuditLog và PayrollEvent với bảng dịch Backend & Frontend', () => {
      const auditEnum = AuditLog.schema.path('action').enumValues;
      const attendanceAuditEnum = AttendanceAuditLog.schema.path('action').enumValues;
      const payrollEventEnum = PayrollEvent.schema.path('action').enumValues;

      expect(auditEnum.length).toBe(79);

      // Đọc bảng AUDIT_ACTION_LABELS_VI từ frontend/src/utils/auditDisplayHelpers.js
      const feHelperSource = fs.readFileSync(
        path.resolve(__dirname, '../../../frontend/src/utils/auditDisplayHelpers.js'),
        'utf8'
      );
      const feBlockMatch = feHelperSource.match(/export const AUDIT_ACTION_LABELS_VI\s*=\s*\{([\s\S]*?)\};/);
      expect(feBlockMatch).toBeTruthy();
      const feKeys = new Set(
        [...feBlockMatch[1].matchAll(/^\s*([A-Z0-9_a-z]+)\s*:/gm)].map((m) => m[1])
      );

      // Đọc bảng ACTION_TITLES từ backend/src/utils/auditNaturalLanguage.js
      const beHelperSource = fs.readFileSync(
        path.resolve(__dirname, '../../src/utils/auditNaturalLanguage.js'),
        'utf8'
      );
      const beBlockMatch = beHelperSource.match(/const ACTION_TITLES\s*=\s*\{([\s\S]*?)\};/);
      expect(beBlockMatch).toBeTruthy();
      const beKeys = new Set(
        [...beBlockMatch[1].matchAll(/^\s*([A-Z0-9_a-z]+)\s*:/gm)].map((m) => m[1])
      );

      const missingInBackendActionTitles = auditEnum.filter((code) => !beKeys.has(code));
      const missingAttendanceInBackend = attendanceAuditEnum.filter((code) => !beKeys.has(code));
      const missingPayrollInBackend = payrollEventEnum.filter((code) => !beKeys.has(code));
      const missingInFrontendLabels = auditEnum.filter((code) => !feKeys.has(code));
      const missingAttendanceInFrontend = attendanceAuditEnum.filter((code) => !feKeys.has(code));
      const missingPayrollInFrontend = payrollEventEnum.filter((code) => !feKeys.has(code));

      // 100% mã hành động kiểm toán ở cả 3 model phải có bản dịch tiếng Việt rõ nghĩa trên cả Backend & Frontend
      expect(missingInBackendActionTitles).toEqual([]);
      expect(missingAttendanceInBackend).toEqual([]);
      expect(missingPayrollInBackend).toEqual([]);
      expect(missingInFrontendLabels).toEqual([]);
      expect(missingAttendanceInFrontend).toEqual([]);
      expect(missingPayrollInFrontend).toEqual([]);

      for (const code of [...auditEnum, ...attendanceAuditEnum, ...payrollEventEnum]) {
        const enriched = enrichAuditNaturalLanguage({
          source: 'security',
          action: code,
          category: 'profile',
          operation: 'change',
          actorName: 'Nguyễn Thị Minh Tâm',
          actorRole: 'principal'
        });
        expect(enriched.naturalTitle).toBeTruthy();
        expect(enriched.naturalTitle).not.toMatch(/^Cập nhật dữ liệu /);
      }
    });
  });

  // =========================================================================
  // 3. HT-13 — HƯỚNG DẪN SỬ DỤNG THEO VAI TRÒ (TOPBAR)
  // =========================================================================
  describe('HT-13: Hướng dẫn sử dụng theo vai trò Hiệu trưởng trên Topbar', () => {
    test('API /api/auth/me trả đúng role "principal" & position "principal", và dữ liệu roleFeatureGuides có đầy đủ cẩm nang cho Hiệu trưởng', async () => {
      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${tokens.principal}`);
      expect(meRes.status).toBe(200);
      const userData = meRes.body.data || meRes.body;
      expect(userData.username).toBe('ht_minhtam');
      expect(userData.role).toBe('principal');

      const guideSource = fs.readFileSync(
        path.resolve(__dirname, '../../../frontend/src/constants/roleFeatureGuides.js'),
        'utf8'
      );
      expect(guideSource).toContain("key: 'principal'");
      expect(guideSource).toContain("label: 'Hiệu trưởng / Ban Giám hiệu'");
      expect(guideSource).toContain("id: 'principal-executive-approvals'");
    });
  });
});

