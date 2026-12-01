process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';

const mongoose = require('mongoose');
const request = require('supertest');
const testDbBootstrap = require('../src/saas/testDbBootstrap');
const createSaasApp = require('../src/saas/createSaasApp');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');

const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const AuditLog = require('../src/models/zone1_system/AuditLog');
const HrAccessLog = require('../src/models/zone2_hr/HrAccessLog');

describe('School Activity Audit Journal — Natural Language, Filters & Multi-Tenant Isolation', () => {
  let bootstrapInstance;
  let app;
  let tenantA;
  let tenantB;
  let adminA;
  let hrA;
  let teacherA;
  let adminB;

  const authHeader = (user, tenant) => ({
    Authorization: `Bearer ${generateSchoolUserToken(user, tenant)}`
  });

  beforeAll(async () => {
    bootstrapInstance = await testDbBootstrap.startTestDb({
      instanceOpts: [{ dbName: 'school_audit_journal_natural_test' }]
    });
    app = createSaasApp({
      mongoUri: bootstrapInstance.uri,
      connection: bootstrapInstance.connection,
      saasMode: 'phase1e'
    });
  });

  afterAll(async () => {
    if (bootstrapInstance) {
      await bootstrapInstance.stop();
    }
  });

  beforeEach(async () => {
    await Promise.all([
      Tenant.deleteMany({}),
      User.deleteMany({}),
      AuditLog.deleteMany({}),
      HrAccessLog.deleteMany({})
    ]);

    tenantA = await Tenant.create({
      code: 'HOANANG-A',
      name: 'Mầm non Hoa Nắng A',
      status: 'active'
    });
    tenantB = await Tenant.create({
      code: 'HOANANG-B',
      name: 'Mầm non Hoa Nắng B',
      status: 'active'
    });

    [adminA, hrA, teacherA, adminB] = await User.create([
      {
        tenantId: tenantA._id,
        username: 'admin_a',
        passwordHash: 'hash',
        role: 'admin',
        status: 'active',
        profile: { fullName: 'Quản trị viên Hệ thống' }
      },
      {
        tenantId: tenantA._id,
        username: 'hr_a',
        passwordHash: 'hash',
        role: 'hr',
        status: 'active',
        profile: { fullName: 'Trưởng phòng Nhân sự' }
      },
      {
        tenantId: tenantA._id,
        username: 'hoa_gv',
        passwordHash: 'hash',
        role: 'teacher',
        status: 'active',
        profile: { fullName: 'Nguyễn Danh Hòa' }
      },
      {
        tenantId: tenantB._id,
        username: 'admin_b',
        passwordHash: 'hash',
        role: 'admin',
        status: 'active',
        profile: { fullName: 'Quản trị Trường B' }
      }
    ]);
  });

  it('1. Không tự ghi log nhiễu khi gọi /api/hr/audit/options và trả danh sách vai trò/nhân sự theo đúng tenant', async () => {
    const optRes = await request(app)
      .get('/api/hr/audit/options')
      .set(authHeader(adminA, tenantA));

    expect(optRes.status).toBe(200);
    expect(optRes.body.data.actors).toHaveLength(3);
    expect(optRes.body.data.actors.map((a) => a.username)).not.toContain('admin_b');
    expect(optRes.body.data.roles.some((r) => r.value === 'teacher' && r.label === 'Giáo viên')).toBe(true);

    const accessLogsAfterOptions = await HrAccessLog.countDocuments({});
    expect(accessLogsAfterOptions).toBe(0);
  });

  it('2. Dịch các thao tác hệ thống & truy cập sang ngôn ngữ tự nhiên tiếng Việt và đối chiếu Trước -> Sau rõ nghĩa', async () => {
    const roleChangeAudit = await AuditLog.create({
      tenantId: tenantA._id,
      actorId: adminA._id,
      actorUsername: adminA.username,
      actorName: 'Quản trị viên Hệ thống',
      actorRole: 'admin',
      action: 'INTERNAL_ACCOUNT_ROLE_CHANGED',
      targetType: 'User',
      targetId: teacherA._id,
      before: { role: 'teacher', 'employeeInfo.position': 'homeroom_teacher', status: 'active' },
      after: { role: 'principal', 'employeeInfo.position': 'vice_principal', status: 'active' },
      reason: 'Bổ nhiệm Phó Hiệu trưởng phụ trách chuyên môn'
    });

    await AuditLog.create({
      tenantId: tenantA._id,
      actorId: adminA._id,
      actorUsername: adminA.username,
      actorName: 'Quản trị viên Hệ thống',
      actorRole: 'admin',
      action: 'ACCOUNT_HANDOVER_PASSWORD_REISSUED',
      targetType: 'User',
      targetId: teacherA._id,
      before: {},
      after: { mustChangePassword: true }
    });

    await AuditLog.create({
      tenantId: tenantA._id,
      actorId: adminA._id,
      actorUsername: adminA.username,
      actorName: 'Quản trị viên Hệ thống',
      actorRole: 'admin',
      action: 'STUDENT_CREATED',
      targetType: 'Student',
      targetId: new mongoose.Types.ObjectId(),
      before: {},
      after: { fullName: 'Bé Trần Minh Khôi', status: 'enrolled' }
    });

    // Giả lập 1 lượt giáo viên xem lịch phân công
    await HrAccessLog.create({
      tenantId: tenantA._id,
      actorId: teacherA._id,
      actorUsername: teacherA.username,
      actorName: 'Nguyễn Danh Hòa',
      actorRole: 'teacher',
      category: 'staffing',
      targetType: 'Staffing',
      targetLabel: 'Phân công lớp và ca',
      operation: 'read',
      result: 'allowed',
      method: 'GET',
      route: '/api/hr/my-staffing',
      scope: 'self',
      recordIds: [],
      filters: {},
      statusCode: 200
    });

    // Dữ liệu của trường B không được lẫn sang trường A
    await AuditLog.create({
      tenantId: tenantB._id,
      actorId: adminB._id,
      actorUsername: adminB.username,
      actorName: 'Quản trị Trường B',
      actorRole: 'admin',
      action: 'INTERNAL_ACCOUNT_CREATED',
      targetType: 'User',
      targetId: adminB._id
    });

    // Lọc chỉ lấy thay đổi dữ liệu (operation=change)
    const changeRes = await request(app)
      .get('/api/hr/audit?operation=change')
      .set(authHeader(adminA, tenantA));

    expect(changeRes.status).toBe(200);
    expect(changeRes.body.data.total).toBe(3);
    expect(changeRes.body.data.summary.change).toBe(3);
    expect(changeRes.body.data.rows.every((r) => r.actorName !== 'Quản trị Trường B')).toBe(true);

    const roleRow = changeRes.body.data.rows.find((r) => String(r._id) === String(roleChangeAudit._id));
    expect(roleRow.naturalTitle).toBe('Thay đổi vai trò / Thăng chức tài khoản nhân sự');
    expect(roleRow.actorRoleLabel).toBe('Quản trị phân hiệu');
    expect(roleRow.categoryLabel).toBe('Tài khoản & Phân quyền');

    // Kiểm tra chi tiết bản ghi (Modal Chi tiết) có bảng formattedChanges tiếng Việt
    const detailRes = await request(app)
      .get(`/api/hr/audit/security/${roleChangeAudit._id}`)
      .set(authHeader(adminA, tenantA));

    expect(detailRes.status).toBe(200);
    const roleDiff = detailRes.body.data.formattedChanges.find((c) => c.field === 'role');
    expect(roleDiff).toMatchObject({
      fieldLabel: 'Vai trò hệ thống',
      beforeText: 'Giáo viên',
      afterText: 'Hiệu trưởng'
    });
    const posDiff = detailRes.body.data.formattedChanges.find((c) => c.field === 'employeeInfo.position');
    expect(posDiff).toMatchObject({
      fieldLabel: 'Chức danh công việc',
      beforeText: 'Giáo viên chủ nhiệm',
      afterText: 'Phó Hiệu trưởng'
    });

    // Tìm kiếm bằng ngôn ngữ tự nhiên tiếng Việt ("mật khẩu")
    const pwdSearchRes = await request(app)
      .get('/api/hr/audit')
      .query({ search: 'mật khẩu', operation: 'change' })
      .set(authHeader(adminA, tenantA));
    expect(pwdSearchRes.status).toBe(200);
    expect(pwdSearchRes.body.data.total).toBe(1);
    expect(pwdSearchRes.body.data.rows[0].naturalTitle).toMatch(/Phiếu bàn giao/);

    // Lọc theo vai trò Giáo viên (actorRole=teacher)
    const teacherFilterRes = await request(app)
      .get('/api/hr/audit?actorRole=teacher')
      .set(authHeader(adminA, tenantA));
    expect(teacherFilterRes.status).toBe(200);
    expect(teacherFilterRes.body.data.rows.some((r) => r.actorName === 'Nguyễn Danh Hòa')).toBe(true);
    const staffingRow = teacherFilterRes.body.data.rows.find((r) => r.route === '/api/hr/my-staffing');
    expect(staffingRow.naturalTitle).toBe('Xem lịch Phân công lớp & Ca trực cá nhân');
    expect(staffingRow.actorRoleLabel).toBe('Giáo viên');

    // Ranh giới quyền HR: HR không được phép lọc nhóm dữ liệu học sinh (students)
    const hrStudentsDenied = await request(app)
      .get('/api/hr/audit?category=students')
      .set(authHeader(hrA, tenantA));
    expect(hrStudentsDenied.status).toBe(403);
  });
});
