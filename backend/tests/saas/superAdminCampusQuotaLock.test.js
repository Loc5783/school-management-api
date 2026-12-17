'use strict';

/**
 * Kiểm thử Hạn mức & Khóa / Mở khóa Phân hiệu do SuperAdmin điều hành.
 *
 * Kịch bản:
 * 1. Trường có 3 phân hiệu, hạn mức 3. SuperAdmin giảm hạn mức xuống 2 => bị chặn (422) kèm hướng dẫn khóa bớt.
 * 2. SuperAdmin khóa 1 phân hiệu (bắt buộc lý do) => giảm hạn mức xuống 2 thành công.
 * 3. Nhân sự thuộc phân hiệu bị khóa: phiên cũ bị chặn 403 CAMPUS_LOCKED, đăng nhập mới cũng bị chặn.
 *    Admin trường vẫn làm việc bình thường; Admin trường không tự bật lại phân hiệu bị khóa.
 * 4. Mở khóa khi đã đủ hạn mức => 409; nâng hạn mức rồi mở khóa => nhân sự đăng nhập lại được.
 * 5. Không khóa được phân hiệu hoạt động cuối cùng; route Test Webhook của SuperAdmin đã bị gỡ.
 */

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
const Tenant = require('../../src/models/zone1_system/Tenant');
const Employee = require('../../src/models/zone2_hr/Employee');
const { generatePlatformAdminToken } = require('../../src/saas/utils/saasJwt');

describe('SuperAdmin: Hạn mức & Khóa / Mở khóa Phân hiệu', () => {
  let mongoServer;
  let app;
  let superToken;
  let adminToken;
  let tenantId;
  const schoolCode = 'TRG-PHANHIEU';

  const sa = (req) => req.set('Authorization', `Bearer ${superToken}`);
  const login = (username, password) =>
    request(app).post('/api/auth/login').send({ username, password, schoolCode });

  beforeAll(async () => {
    mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(mongoServer.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });

    const superAdmin = await PlatformAdmin.create({
      username: 'admin_campus',
      passwordHash: await bcrypt.hash('SuperAdmin@2026Strong!', 10),
      totpSecret: 'JBSWY3DPEHPK3PXP',
      role: 'platform_lead',
      status: 'active'
    });
    superToken = generatePlatformAdminToken(superAdmin);

    const createSchoolRes = await sa(request(app).post('/api/multi-school/schools')).send({
      code: schoolCode,
      name: 'Trường Mầm non Nhiều Phân hiệu',
      address: 'Hà Nội',
      contactPhone: '02438880000',
      contactEmail: 'vp@phanhieu.edu.vn',
      representativeName: 'Nguyễn Văn A',
      maxCampuses: 3,
      maxStudents: 300,
      maxEmployees: 80,
      adminUsername: 'admin_phanhieu',
      adminPassword: 'SchoolAdmin@2026',
      adminFullName: 'Quản trị Phân hiệu',
      adminEmail: 'admin@phanhieu.edu.vn'
    });
    expect(createSchoolRes.status).toBe(201);
    tenantId = createSchoolRes.body.data.school._id;

    // Chuẩn bị 3 phân hiệu đang hoạt động
    await Tenant.updateOne(
      { _id: tenantId },
      {
        $set: {
          'quotas.maxCampuses': 3,
          campuses: [
            { code: 'CS-CHINH', name: 'Cơ sở chính', isActive: true },
            { code: 'CS-B', name: 'Cơ sở B', isActive: true },
            { code: 'CS-C', name: 'Cơ sở C', isActive: true }
          ]
        }
      }
    );

    const adminLogin = await login('admin_phanhieu', 'SchoolAdmin@2026');
    expect(adminLogin.status).toBe(200);
    adminToken = adminLogin.body.token;

    // Giáo viên thuộc Cơ sở C
    const createTeacher = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        employeeCode: 'GV-C01',
        fullName: 'Trần Thị Cơ Sở C',
        position: 'teacher',
        phone: '0905555555',
        email: 'gvc@phanhieu.edu.vn',
        idCard: '001190005555',
        salaryConfig: { baseSalary: 8000000 },
        createAccount: true,
        accountUsername: 'gv_cosoc',
        accountPassword: 'MatKhau@2026',
        accountRole: 'teacher'
      });
    expect(createTeacher.status).toBe(201);
    await Employee.updateOne({ tenantId, employeeCode: 'GV-C01' }, { $set: { campus: 'Cơ sở C', campusCode: 'CS-C' } });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  test('Toàn vòng đời: chặn giảm hạn mức, khóa phân hiệu, thu hồi phiên, mở khóa theo hạn mức', async () => {
    const teacherLogin = await login('gv_cosoc', 'MatKhau@2026');
    expect(teacherLogin.status).toBe(200);
    const teacherToken = teacherLogin.body.token;

    // Bước 1: Giảm hạn mức 3 -> 2 khi đang có 3 phân hiệu hoạt động => 422 kèm hướng dẫn
    const reduceBlocked = await sa(request(app).put(`/api/multi-school/schools/${tenantId}`)).send({
      quotas: { maxCampuses: 2, maxStudents: 300, maxStaff: 80 }
    });
    expect(reduceBlocked.status).toBe(422);
    expect(reduceBlocked.body.message).toMatch(/khóa bớt 1 phân hiệu/);

    // Bước 2: Danh sách phân hiệu kèm quy mô
    const listRes = await sa(request(app).get(`/api/multi-school/schools/${tenantId}/campuses`));
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.activeCount).toBe(3);
    const campusC = listRes.body.data.campuses.find((c) => c.code === 'CS-C');
    expect(campusC.staffCount).toBe(1);

    // Khóa thiếu lý do => 422
    const lockNoReason = await sa(
      request(app).patch(`/api/multi-school/schools/${tenantId}/campuses/${campusC._id}/lock`)
    ).send({ locked: true, reason: 'ab' });
    expect(lockNoReason.status).toBe(422);

    // Khóa Cơ sở C với lý do hợp lệ
    const lockRes = await sa(
      request(app).patch(`/api/multi-school/schools/${tenantId}/campuses/${campusC._id}/lock`)
    ).send({ locked: true, reason: 'Giảm gói từ 3 xuống 2 phân hiệu' });
    expect(lockRes.status).toBe(200);
    expect(lockRes.body.data.activeCount).toBe(2);

    // Giảm hạn mức xuống 2 giờ đã hợp lệ
    const reduceOk = await sa(request(app).put(`/api/multi-school/schools/${tenantId}`)).send({
      quotas: { maxCampuses: 2, maxStudents: 300, maxStaff: 80 }
    });
    expect(reduceOk.status).toBe(200);

    // Bước 3: Phiên cũ của giáo viên Cơ sở C bị chặn ngay, đăng nhập mới cũng bị chặn
    const teacherMe = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${teacherToken}`);
    expect(teacherMe.status).toBe(403);
    expect(teacherMe.body.code).toBe('CAMPUS_LOCKED');
    const teacherRelogin = await login('gv_cosoc', 'MatKhau@2026');
    expect(teacherRelogin.status).toBe(403);
    expect(teacherRelogin.body.code).toBe('CAMPUS_LOCKED');

    // Admin trường vẫn làm việc bình thường
    const adminMe = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${adminToken}`);
    expect(adminMe.status).toBe(200);

    // Admin trường không tự bật lại phân hiệu bị khóa
    const adminReactivate = await request(app)
      .put('/api/system/campuses/CS-C')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Cơ sở C', isActive: true });
    expect(adminReactivate.status).toBe(403);

    // Bước 4: Mở khóa khi đã dùng đủ 2/2 => 409
    const unlockBlocked = await sa(
      request(app).patch(`/api/multi-school/schools/${tenantId}/campuses/${campusC._id}/lock`)
    ).send({ locked: false });
    expect(unlockBlocked.status).toBe(409);
    expect(unlockBlocked.body.code).toBe('CAMPUS_QUOTA_EXCEEDED');

    // Nâng hạn mức lên 3 rồi mở khóa => giáo viên đăng nhập lại được
    const raise = await sa(request(app).put(`/api/multi-school/schools/${tenantId}`)).send({
      quotas: { maxCampuses: 3, maxStudents: 300, maxStaff: 80 }
    });
    expect(raise.status).toBe(200);
    const unlockOk = await sa(
      request(app).patch(`/api/multi-school/schools/${tenantId}/campuses/${campusC._id}/lock`)
    ).send({ locked: false });
    expect(unlockOk.status).toBe(200);
    expect(unlockOk.body.data.activeCount).toBe(3);
    const teacherBack = await login('gv_cosoc', 'MatKhau@2026');
    expect(teacherBack.status).toBe(200);
  });

  test('Không khóa phân hiệu hoạt động cuối cùng, chặn ID sai & gỡ Test Webhook của SuperAdmin', async () => {
    const listRes = await sa(request(app).get(`/api/multi-school/schools/${tenantId}/campuses`));
    const [first, second, third] = listRes.body.data.campuses;
    const lockUrl = (id) => `/api/multi-school/schools/${tenantId}/campuses/${id}/lock`;

    expect((await sa(request(app).patch(lockUrl(second._id))).send({ locked: true, reason: 'Khóa thử nghiệm 1' })).status).toBe(200);
    expect((await sa(request(app).patch(lockUrl(third._id))).send({ locked: true, reason: 'Khóa thử nghiệm 2' })).status).toBe(200);
    const lastLock = await sa(request(app).patch(lockUrl(first._id))).send({ locked: true, reason: 'Khóa phân hiệu cuối' });
    expect(lastLock.status).toBe(422);
    expect(lastLock.body.code).toBe('LAST_ACTIVE_CAMPUS');

    expect((await sa(request(app).patch(lockUrl('not-an-id'))).send({ locked: true, reason: 'abcdef' })).status).toBe(400);
    expect((await sa(request(app).patch(lockUrl(first._id))).send({ locked: 'yes' })).status).toBe(422);
    expect((await sa(request(app).patch(lockUrl(new mongoose.Types.ObjectId()))).send({ locked: true, reason: 'abcdef' })).status).toBe(404);

    const removedTest = await sa(request(app).post(`/api/multi-school/schools/${tenantId}/test-webhook`)).send({ externalPersonId: 'X' });
    // Route đã gỡ: app trả 404/501 cho đường dẫn không còn tồn tại
    expect([404, 501]).toContain(removedTest.status);
  });

  test('Kiểm tra trùng Mã nhân sự trong toàn trường (mọi phân hiệu) theo thời gian thực', async () => {
    const check = (query) =>
      request(app)
        .get('/api/system/accounts/check-availability')
        .set('Authorization', `Bearer ${adminToken}`)
        .query(query);

    const dup = await check({ employeeCode: 'gv-c01' });
    expect(dup.status).toBe(200);
    expect(dup.body.data.employeeCode.available).toBe(false);
    expect(dup.body.data.employeeCode.message).toMatch(/Trần Thị Cơ Sở C/);

    const fresh = await check({ employeeCode: 'GV-MOI-99' });
    expect(fresh.body.data.employeeCode.available).toBe(true);

    const self = await Employee.findOne({ tenantId, employeeCode: 'GV-C01' }).select('_id').lean();
    const editingSelf = await check({ employeeCode: 'GV-C01', excludeEmployeeId: String(self._id) });
    expect(editingSelf.body.data.employeeCode.available).toBe(true);

    const badFormat = await check({ employeeCode: 'AB@#!' });
    expect(badFormat.body.data.employeeCode.available).toBe(false);
    expect(badFormat.body.data.employeeCode.validFormat).toBe(false);

    const empty = await check({});
    expect(empty.body.data.employeeCode.checked).toBe(false);
  });

  test('7. Mở nhanh phân hiệu với autoExpandQuota=true tự nâng trần cơ sở + tạo trường tối giản không ép SĐT/địa chỉ', async () => {
    // Mở khóa lại toàn bộ 3 phân hiệu và đồng bộ hạn mức bằng đúng số cơ sở đang mở (3/3)
    await Tenant.updateOne(
      { _id: tenantId },
      {
        $set: {
          'quotas.maxCampuses': 3,
          'campuses.$[].platformLocked': false,
          'campuses.$[].isActive': true
        }
      }
    );

    // Mặc định không bật autoExpandQuota -> chặn 403 QUOTA_EXCEEDED
    const blocked = await sa(request(app).post(`/api/multi-school/schools/${tenantId}/campuses`)).send({
      name: 'Cơ sở D - Mỹ Đình'
    });
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('QUOTA_EXCEEDED');

    // Bật autoExpandQuota=true với payload tối giản (chỉ cần name) -> 201 + tự nâng trần lên 4
    const quickOpen = await sa(request(app).post(`/api/multi-school/schools/${tenantId}/campuses`)).send({
      name: 'Cơ sở D - Mỹ Đình',
      autoExpandQuota: true
    });
    expect(quickOpen.status).toBe(201);
    expect(quickOpen.body.data.schoolQuotas.maxCampuses).toBe(4);
    expect(quickOpen.body.data.activeCount).toBe(4);
    expect(quickOpen.body.campus.maxClassrooms).toBe(20);

    // Cấp phép trường mới tối giản (không bắt buộc nhập SĐT hay địa chỉ)
    const quickSchool = await sa(request(app).post('/api/multi-school/schools')).send({
      code: 'TRG-TOIGIAN',
      name: 'Trường Mầm non Tối Giản',
      adminUsername: 'admin_toigian',
      adminPassword: 'QuickAdmin@2026'
    });
    expect(quickSchool.status).toBe(201);
    expect(quickSchool.body.data.school.code).toBe('TRG-TOIGIAN');
  });
});

