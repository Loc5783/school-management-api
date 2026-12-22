'use strict';

/**
 * @fileoverview Kiểm thử tích hợp Chống Trùng Định danh Liên Trường (`username`, `email`, `staffPhone`),
 * Tách Tài khoản Đang Trùng & Quyền Đổi Tên Tài khoản / Mật khẩu của `SuperAdmin`, `Admin trường` và `HR`.
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_at_least_32_characters_long_2026!';

const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const assembleSaasApp = require('../src/saas/assembleSaasApp');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const PlatformAdmin = require('../src/models/zone1_system/PlatformAdmin');
const Employee = require('../src/models/zone2_hr/Employee');
const { hashPassword } = require('../src/utils/passwordHash');
const {
  generateSchoolUserToken,
  generatePlatformAdminToken
} = require('../src/saas/utils/saasJwt');

describe('Cross-School Staff Identity Uniqueness, Separation & Multi-Role Credential Management', () => {
  let replSet;
  let app;
  let superAdmin;
  let superToken;
  let schoolA;
  let schoolB;
  let adminA;
  let hrA;
  let teacherUserA;
  let teacherEmpA;
  let adminB;
  let tokenAdminA;
  let tokenHrA;
  let tokenTeacherA;
  let tokenAdminB;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' }
    });
    await mongoose.connect(replSet.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });

    const pwdHash = await hashPassword('MatKhauAnToan#2026');

    superAdmin = await PlatformAdmin.create({
      username: 'platform_root',
      email: 'root@kindexa.vn',
      fullName: 'Quản trị Tổng',
      passwordHash: pwdHash,
      totpSecret: 'JBSWY3DPEHPK3PXP',
      role: 'platform_lead',
      status: 'active'
    });
    superToken = generatePlatformAdminToken(superAdmin);

    schoolA = await Tenant.create({
      code: 'TRG-FPT',
      name: 'Trường Mầm non FPT',
      status: 'active',
      campuses: [{ code: 'CS-CHINH', name: 'Cơ sở chính', isActive: true }],
      quotas: { maxCampuses: 5, maxStudents: 500, maxStaff: 100 }
    });

    schoolB = await Tenant.create({
      code: 'CAODANG-NAM',
      name: 'Trường Mầm non Cao Đẳng Hàng Hải',
      status: 'active',
      campuses: [{ code: 'CS-CHINH', name: 'Cơ sở chính', isActive: true }],
      quotas: { maxCampuses: 5, maxStudents: 500, maxStaff: 100 }
    });

    adminA = await User.create({
      tenantId: schoolA._id,
      username: 'admin_fpt',
      passwordHash: pwdHash,
      role: 'admin',
      status: 'active',
      profile: { fullName: 'Nguyễn Quản Trị A', phone: '0901112233', email: 'admin.a@fpt.edu.vn' }
    });

    hrA = await User.create({
      tenantId: schoolA._id,
      username: 'hr_fpt',
      passwordHash: pwdHash,
      role: 'hr',
      status: 'active',
      profile: { fullName: 'Trần Nhân Sự A', phone: '0902223344', email: 'hr.a@fpt.edu.vn' }
    });

    teacherUserA = await User.create({
      tenantId: schoolA._id,
      username: 'dophuongthao',
      passwordHash: pwdHash,
      role: 'teacher',
      status: 'active',
      profile: {
        fullName: 'Đỗ Phương Thảo',
        phone: '0867094975',
        email: 'dophuongthao123@gmail.com'
      },
      employeeInfo: { employeeId: 'NV001', position: 'teacher', campus: 'Cơ sở chính', campusCode: 'CS-CHINH' }
    });

    teacherEmpA = await Employee.create({
      tenantId: schoolA._id,
      userId: teacherUserA._id,
      employeeCode: 'NV001',
      fullName: 'Đỗ Phương Thảo',
      phone: '0867094975',
      email: 'dophuongthao123@gmail.com',
      position: 'teacher',
      payrollRole: 'teacher',
      campus: 'Cơ sở chính',
      campusCode: 'CS-CHINH',
      status: 'active'
    });

    adminB = await User.create({
      tenantId: schoolB._id,
      username: 'admin_caodang',
      passwordHash: pwdHash,
      role: 'admin',
      status: 'active',
      profile: { fullName: 'Lê Quản Trị B', phone: '0903334455', email: 'admin.b@caodang.edu.vn' }
    });

    tokenAdminA = generateSchoolUserToken(adminA, schoolA);
    tokenHrA = generateSchoolUserToken(hrA, schoolA);
    tokenTeacherA = generateSchoolUserToken(teacherUserA, schoolA);
    tokenAdminB = generateSchoolUserToken(adminB, schoolB);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
  });

  test('1. Chặn tuyệt đối tạo trùng Username, Email và SĐT nhân sự giữa hai trường khác nhau (409)', async () => {
    // 1a. Trường B tạo tài khoản trùng username "DoPhuongThao" (không phân biệt hoa/thường) của Trường A
    const dupUserRes = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenAdminB}`)
      .send({
        username: 'DoPhuongThao',
        password: 'MatKhauMoi#2026',
        role: 'chef',
        position: 'head_chef',
        profile: { fullName: 'Đỗ Phương Thảo B', phone: '0918777666', email: 'thao.b@caodang.edu.vn' }
      });
    expect(dupUserRes.status).toBe(409);
    expect(dupUserRes.body.code).toBe('DUPLICATE_USERNAME');

    // 1b. Trường B tạo tài khoản trùng Email của nhân viên Trường A
    const dupMailRes = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenAdminB}`)
      .send({
        username: 'bep_caodang_thao',
        password: 'MatKhauMoi#2026',
        role: 'chef',
        position: 'head_chef',
        profile: { fullName: 'Đỗ Phương Thảo B', phone: '0918777666', email: 'Dophuongthao123@gmail.com' }
      });
    expect(dupMailRes.status).toBe(409);
    expect(dupMailRes.body.code).toBe('DUPLICATE_EMAIL');

    // 1c. Trường B tạo nhân sự HR (kể cả định dạng +84) trùng SĐT 0867094975 của nhân viên Trường A
    const dupPhoneHrRes = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokenAdminB}`)
      .send({
        fullName: 'Phạm Thu Hà',
        phone: '+84 867 094 975',
        email: 'thuha.caodang@gmail.com',
        position: 'head_chef',
        payrollRole: 'chef',
        createAccount: false
      });
    expect(dupPhoneHrRes.status).toBe(409);
    expect(dupPhoneHrRes.body.message).toMatch(/Số điện thoại nhân sự/i);

    // 1d. API check-availability báo trùng SĐT nhân sự trực tuyến mà không lộ tên Trường A
    const availRes = await request(app)
      .get('/api/system/accounts/check-availability?phone=0867094975&username=dophuongthao')
      .set('Authorization', `Bearer ${tokenAdminB}`);
    expect(availRes.status).toBe(200);
    expect(availRes.body.data.username.available).toBe(false);
    expect(availRes.body.data.username.suggestedUsername).toBeTruthy();
    expect(availRes.body.data.phone.available).toBe(false);
    expect(availRes.body.data.phone.message).not.toMatch(/FPT/i);
  });

  test('2. HR đổi được Tên tài khoản & Mật khẩu nhân viên tại /api/hr/employees/:id, có kiểm duyệt chặt & chặn sửa Admin', async () => {
    // 2a. Mật khẩu yếu (< 10 ký tự) bị chặn 422
    const weakRes = await request(app)
      .put(`/api/hr/employees/${teacherEmpA._id}`)
      .set('Authorization', `Bearer ${tokenHrA}`)
      .send({
        fullName: 'Đỗ Phương Thảo',
        phone: '0867094975',
        position: 'teacher',
        accountUsername: 'gv.phuongthao.fpt',
        accountPassword: '123456'
      });
    expect(weakRes.status).toBe(422);

    // 2b. HR đổi tên tài khoản + đặt lại mật khẩu hợp lệ (>= 10 ký tự, không chứa tên TK) cho giáo viên
    const okRes = await request(app)
      .put(`/api/hr/employees/${teacherEmpA._id}`)
      .set('Authorization', `Bearer ${tokenHrA}`)
      .send({
        fullName: 'Đỗ Phương Thảo',
        phone: '0867094975',
        position: 'teacher',
        accountUsername: 'gv.phuongthao.fpt',
        accountPassword: 'MamNonHoaHong#2026'
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.credentialHandover).toMatchObject({
      username: 'gv.phuongthao.fpt',
      temporaryPassword: 'MamNonHoaHong#2026'
    });

    // 2c. Đăng nhập không cần mã trường bằng tên tài khoản & mật khẩu mới thành công
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'gv.phuongthao.fpt', password: 'MamNonHoaHong#2026' });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.username).toBe('gv.phuongthao.fpt');
    expect(loginRes.body.user.mustChangePassword).toBe(true);

    // 2d. HR bị chặn 403/409 nếu cố tình sửa tài khoản Admin trường qua /api/system/accounts/:id
    const hrTouchAdminRes = await request(app)
      .patch(`/api/system/accounts/${adminA._id}`)
      .set('Authorization', `Bearer ${tokenHrA}`)
      .send({ username: 'hacked_admin' });
    expect([403, 409]).toContain(hrTouchAdminRes.status);
  });

  test('3. Admin trường & SuperAdmin đổi được Tên tài khoản + Mật khẩu người dùng với validation chặt chẽ', async () => {
    // 3a. Admin trường đổi lại tên đăng nhập & mật khẩu cho giáo viên qua /api/system/accounts/:id
    const admUpd = await request(app)
      .patch(`/api/system/accounts/${teacherUserA._id}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        username: 'thao.dp.fpt',
        password: 'CoThaoMamNon#2027',
        profile: {
          fullName: 'Đỗ Phương Thảo',
          phone: '0867094975',
          email: 'dophuongthao123@gmail.com'
        }
      });
    expect(admUpd.status).toBe(200);
    expect(admUpd.body.data.username).toBe('thao.dp.fpt');
    expect(admUpd.body.data.temporaryPassword).toBe('CoThaoMamNon#2027');

    // 3b. SuperAdmin đổi tên tài khoản & đặt lại mật khẩu cho chính Admin trường B (chặn MK yếu 422, chấp nhận MK chuẩn)
    const saWeak = await request(app)
      .patch(`/api/multi-school/schools/${schoolB._id}/accounts/${adminB._id}`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ username: 'admin_cd_hanghai', password: 'admin_cd_hanghai123' });
    expect(saWeak.status).toBe(422);

    const saOk = await request(app)
      .patch(`/api/multi-school/schools/${schoolB._id}/accounts/${adminB._id}`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ username: 'admin_cd_hanghai', password: 'HangHaiAdmin#2027' });
    expect(saOk.status).toBe(200);
    expect(saOk.body.data.account.username).toBe('admin_cd_hanghai');

    const loginAdminB = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin_cd_hanghai', password: 'HangHaiAdmin#2027' });
    expect(loginAdminB.status).toBe(200);
    expect(loginAdminB.body.tenant.code).toBe('CAODANG-NAM');
  });

  test('4. Nhân viên tự sửa Hồ sơ cá nhân (/api/auth/me/profile) bị chặn nếu nhập trùng SĐT nhân viên trường khác', async () => {
    const freshTeacherToken = generateSchoolUserToken(
      await User.findById(teacherUserA._id).lean(),
      schoolA
    );
    const conflictSelfPhone = await request(app)
      .put('/api/auth/me/profile')
      .set('Authorization', `Bearer ${freshTeacherToken}`)
      .send({
        fullName: 'Đỗ Phương Thảo',
        phone: '0903334455', // SĐT của adminB ở trường CAODANG-NAM
        email: 'dophuongthao123@gmail.com'
      });
    expect(conflictSelfPhone.status).toBe(409);
  });

  test('5. SuperAdmin quét và tách tự động các tài khoản đang bị trùng tên đăng nhập từ dữ liệu cũ giữa các trường', async () => {
    // Giả lập dữ liệu cũ trên server đã tồn tại 2 tài khoản cùng username "bep_trungten" ở 2 trường khác nhau
    const pwdHash = await hashPassword('BepTruong#2026');
    const [dup1] = await User.collection.insertMany([
      {
        tenantId: schoolA._id,
        username: 'bep_trungten',
        passwordHash: pwdHash,
        role: 'chef',
        status: 'active',
        authVersion: 0,
        profile: { fullName: 'Bếp Trường FPT', phone: '0977001122', email: 'bep1@fpt.edu.vn' },
        createdAt: new Date('2026-01-10T00:00:00Z')
      },
      {
        tenantId: schoolB._id,
        username: 'bep_trungten',
        passwordHash: pwdHash,
        role: 'chef',
        status: 'active',
        authVersion: 0,
        profile: { fullName: 'Bếp Trường Cao Đẳng', phone: '0977003344', email: 'bep2@caodang.edu.vn' },
        createdAt: new Date('2026-06-15T00:00:00Z')
      }
    ]).then((r) => Object.values(r.insertedIds));

    // Bước 1: Quét phát hiện trùng
    const scanRes = await request(app)
      .get('/api/multi-school/accounts/duplicates')
      .set('Authorization', `Bearer ${superToken}`);
    expect(scanRes.status).toBe(200);
    expect(scanRes.body.data.hasDuplicates).toBe(true);
    expect(scanRes.body.data.counts.usernames).toBe(1);
    expect(scanRes.body.data.counts.totalRenameProposals).toBe(1);

    // Bước 2: Chạy dry-run (không đổi dữ liệu thật)
    const dryRes = await request(app)
      .post('/api/multi-school/accounts/duplicates/separate')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ dryRun: true });
    expect(dryRes.status).toBe(200);
    expect(dryRes.body.data.appliedCount).toBe(0);

    // Bước 3: Áp dụng tách thật (dryRun: false)
    const applyRes = await request(app)
      .post('/api/multi-school/accounts/duplicates/separate')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ dryRun: false });
    expect(applyRes.status).toBe(200);
    expect(applyRes.body.data.appliedCount).toBe(1);
    expect(applyRes.body.data.counts.usernames).toBe(0);

    const userSchoolA = await User.findById(dup1).lean();
    const separatedInB = await User.findOne({ tenantId: schoolB._id, role: 'chef' }).lean();
    expect(userSchoolA.username).toBe('bep_trungten');
    expect(separatedInB.username).toBe('bep_trungten_caodangnam');
  });
});
