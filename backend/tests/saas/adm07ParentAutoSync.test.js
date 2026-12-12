'use strict';

/**
 * Kiểm thử UAT ADM-07 — Đồng bộ Tài khoản Phụ huynh (/accounts → Tab "Tài khoản Phụ huynh").
 *
 * Kịch bản:
 * 1. Trường đã có học sinh kèm SĐT phụ huynh (0988111222, 0988333444) nhưng CHƯA có tài khoản phụ huynh
 *    (VD: dữ liệu nhập từ Excel / chuyển từ hệ thống cũ).
 * 2. Admin bấm "Xem trước đồng bộ tự động" rồi "Đồng bộ".
 * 3. Nhập thêm bé thứ 2 cùng SĐT mẹ 0988111222 → đồng bộ lại phải GỘP con vào tài khoản cũ.
 *
 * Kỳ vọng: không tạo trùng tài khoản cho cùng 1 SĐT; gộp các con vào 1 tài khoản; mật khẩu khởi tạo 12345678;
 * đồng bộ lại không đổi mật khẩu & không sinh thêm tài khoản (idempotent).
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(90000);

const request = require('supertest');
const testDbBootstrap = require('../../src/saas/testDbBootstrap');
const createSaasApp = require('../../src/saas/createSaasApp');
const { generateSchoolUserToken } = require('../../src/saas/utils/saasJwt');
const { hashPassword } = require('../../src/utils/passwordHash');
const Tenant = require('../../src/models/zone1_system/Tenant');
const User = require('../../src/models/zone1_system/User');
const AuditLog = require('../../src/models/zone1_system/AuditLog');
const Classroom = require('../../src/models/zone3_school/Classroom');
const Student = require('../../src/models/zone3_school/Student');

const MOTHER_PHONE = '0988111222';
const FATHER_PHONE = '0988333444';
const DEFAULT_PASSWORD = '12345678';
const SCHOOL_CODE = 'TRG-HOAMI';

describe('ADM-07: Xem trước & Đồng bộ tự động tài khoản Phụ huynh', () => {
  let bootstrapInstance;
  let app;
  let tenant;
  let tokenAdmin;
  let classMam;
  let classLa;

  const insertStudentWithoutAccount = ({ code, fullName, classroom, parentName, phone, relationship }) =>
    Student.create({
      tenantId: tenant._id,
      studentCode: code,
      fullName,
      birthDate: new Date('2022-03-10'),
      gender: 'female',
      classroomId: classroom._id,
      className: classroom.name,
      schoolYear: '2026-2027',
      status: 'enrolled',
      parents: [{ fullName: parentName, phone, relationship, isPrimary: true }]
    });

  const preview = () =>
    request(app).get('/api/system/parents/auto-sync-preview').set('Authorization', `Bearer ${tokenAdmin}`);
  const sync = () =>
    request(app).post('/api/system/parents/auto-sync').set('Authorization', `Bearer ${tokenAdmin}`).send({});
  const findParentsByPhone = (phone) =>
    User.find({ tenantId: tenant._id, role: 'parent', $or: [{ username: phone }, { 'profile.phone': phone }] }).lean();

  beforeAll(async () => {
    bootstrapInstance = await testDbBootstrap.startTestDb({ instanceOpts: [{ dbName: 'school_adm07_parent_sync_test' }] });
    app = createSaasApp({ mongoUri: bootstrapInstance.uri, connection: bootstrapInstance.connection, saasMode: 'phase1e' });
    await Promise.all([Tenant.syncIndexes(), User.syncIndexes(), AuditLog.syncIndexes(), Classroom.syncIndexes(), Student.syncIndexes()]);

    tenant = await Tenant.create({
      code: SCHOOL_CODE,
      name: 'Trường Mầm non Họa Mi',
      status: 'active',
      enabledModules: ['classrooms', 'students', 'attendance', 'accounts', 'reports', 'notifications', 'hr']
    });
    const adminUser = await User.create({
      tenantId: tenant._id,
      username: 'admin_hoami',
      passwordHash: await hashPassword('Admin@123456'),
      role: 'admin',
      status: 'active',
      profile: { fullName: 'Quản trị Trường Họa Mi' }
    });
    tokenAdmin = generateSchoolUserToken(adminUser, tenant);

    classMam = await Classroom.create({ tenantId: tenant._id, name: 'Mầm 1', ageGroup: '3-4', schoolYear: '2026-2027', capacity: 30, status: 'active' });
    classLa = await Classroom.create({ tenantId: tenant._id, name: 'Lá 2', ageGroup: '5-6', schoolYear: '2026-2027', capacity: 30, status: 'active' });

    // Bước 0 (điều kiện tiên quyết): 2 học sinh có SĐT phụ huynh, CHƯA có tài khoản phụ huynh
    await insertStudentWithoutAccount({ code: 'HM0001', fullName: 'Lê Minh An', classroom: classMam, parentName: 'Trần Thu Hà', phone: MOTHER_PHONE, relationship: 'mother' });
    await insertStudentWithoutAccount({ code: 'HM0002', fullName: 'Phạm Gia Huy', classroom: classLa, parentName: 'Phạm Văn Dũng', phone: FATHER_PHONE, relationship: 'father' });
  });

  afterAll(async () => {
    if (bootstrapInstance) await bootstrapInstance.stop();
  });

  test('Bước 1–2: Xem trước rồi Đồng bộ tạo đúng 2 tài khoản, mật khẩu mặc định 12345678', async () => {
    expect(await User.countDocuments({ tenantId: tenant._id, role: 'parent' })).toBe(0);

    const previewRes = await preview();
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.defaultPassword).toBe(DEFAULT_PASSWORD);
    expect(previewRes.body.data.estimatedNewAccountsCount).toBe(2);
    expect(previewRes.body.data.unlinkedReadyStudentCount).toBe(2);
    // Xem trước KHÔNG được tạo tài khoản
    expect(await User.countDocuments({ tenantId: tenant._id, role: 'parent' })).toBe(0);

    const syncRes = await sync();
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.data.createdCount).toBe(2);

    const [mother] = await findParentsByPhone(MOTHER_PHONE);
    const [father] = await findParentsByPhone(FATHER_PHONE);
    expect(mother).toBeTruthy();
    expect(father).toBeTruthy();
    expect(mother.status).toBe('active');

    // Đăng nhập bằng SĐT + mật khẩu mặc định 12345678
    for (const phone of [MOTHER_PHONE, FATHER_PHONE]) {
      const loginRes = await request(app).post('/api/auth/login').send({ username: phone, password: DEFAULT_PASSWORD, schoolCode: SCHOOL_CODE });
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.user.role).toBe('parent');
    }
    // Mật khẩu được mã hóa, không lưu dạng thô
    expect(mother.passwordHash).not.toBe(DEFAULT_PASSWORD);
  });

  test('Bước 3: Thêm bé thứ 2 cùng SĐT mẹ → gộp vào 1 tài khoản, không tạo trùng, giữ nguyên mật khẩu', async () => {
    const [motherBefore] = await findParentsByPhone(MOTHER_PHONE);

    await insertStudentWithoutAccount({ code: 'HM0003', fullName: 'Lê Minh Châu', classroom: classLa, parentName: 'Trần Thu Hà', phone: MOTHER_PHONE, relationship: 'mother' });

    const previewRes = await preview();
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.estimatedNewAccountsCount).toBe(0);
    expect(previewRes.body.data.estimatedMergeIntoExistingCount).toBe(1);

    const syncRes = await sync();
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.data.createdCount).toBe(0);
    expect(syncRes.body.data.linkedCount).toBe(1);

    // Không tạo trùng: mỗi SĐT đúng 1 tài khoản, toàn trường đúng 2 tài khoản phụ huynh
    const motherAccounts = await findParentsByPhone(MOTHER_PHONE);
    expect(motherAccounts).toHaveLength(1);
    expect(await User.countDocuments({ tenantId: tenant._id, role: 'parent' })).toBe(2);

    // Gộp 2 con vào cùng 1 tài khoản mẹ — liên kết 2 chiều
    const mother = motherAccounts[0];
    const children = await Student.find({ tenantId: tenant._id, studentCode: { $in: ['HM0001', 'HM0003'] } }).lean();
    const linkedIds = (mother.parentInfo?.studentIds || []).map(String);
    for (const child of children) {
      expect(linkedIds).toContain(String(child._id));
      expect(child.parents.some((p) => String(p.userId) === String(mother._id))).toBe(true);
    }

    // Không ghi đè mật khẩu cũ khi gộp con
    expect(mother.passwordHash).toBe(motherBefore.passwordHash);
    const loginRes = await request(app).post('/api/auth/login').send({ username: MOTHER_PHONE, password: DEFAULT_PASSWORD, schoolCode: SCHOOL_CODE });
    expect(loginRes.status).toBe(200);
  });

  test('Đồng bộ lại nhiều lần không sinh thêm tài khoản (idempotent)', async () => {
    const again = await sync();
    expect(again.status).toBe(200);
    expect(again.body.data.createdCount).toBe(0);
    expect(again.body.data.linkedCount).toBe(0);
    expect(await User.countDocuments({ tenantId: tenant._id, role: 'parent' })).toBe(2);

    const previewRes = await preview();
    expect(previewRes.body.data.alreadyLinkedStudentCount).toBe(3);
    expect(previewRes.body.data.unlinkedReadyStudentCount).toBe(0);
    expect(previewRes.body.data.multiChildFamiliesCount).toBe(1);
  });
});

