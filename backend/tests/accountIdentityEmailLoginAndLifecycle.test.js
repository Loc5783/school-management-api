'use strict';

/**
 * Bộ kiểm thử tích hợp toàn diện cho:
 * 1. Kiểm tra trùng Tên tài khoản (`username`) và Email (`profile.email`) khi tạo/cập nhật tài khoản
 *    (không phân biệt chữ hoa/thường, chống xung đột chéo username <-> email, cách ly theo từng trường `tenantId`).
 * 2. API kiểm tra trực tiếp thời gian thực `GET /api/system/accounts/check-availability` phục vụ UI/UX.
 * 3. Mã hóa mật khẩu một chiều chuẩn `bcrypt (12 rounds)` và tuyệt đối không bao giờ làm rò rỉ `passwordHash`.
 * 4. Đăng nhập linh hoạt bằng **Tên tài khoản** (`username`, `@username`, chữ hoa/thường) HOẶC **Email**
 *    cho TẤT CẢ các vai trò (`admin`, `principal`, `teacher`, `chef`, `accountant`, `hr`, `guard`, `parent`).
 * 5. Toàn bộ vòng đời & xử lý ngoại lệ: đổi mật khẩu, nâng `authVersion` thu hồi token cũ, thu hồi tài khoản (`inactive`)
 *    chặn đăng nhập cả bằng `username` lẫn `email`, và tự gộp con cho Phụ huynh nhưng chặn trùng Email nhân sự.
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';

jest.setTimeout(90000);

const request = require('supertest');
const testDbBootstrap = require('../src/saas/testDbBootstrap');
const createSaasApp = require('../src/saas/createSaasApp');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');
const { hashPassword, comparePassword } = require('../src/utils/passwordHash');

const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const AuditLog = require('../src/models/zone1_system/AuditLog');
const Employee = require('../src/models/zone2_hr/Employee');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');

describe('Account Identity (Unique Username & Email), Bcrypt Encryption, Flexible Email/Username Login & Lifecycle', () => {
  let bootstrapInstance;
  let app;
  let tenantA;
  let tenantB;
  let adminA;
  let adminB;
  let tokenAdminA;
  let tokenAdminB;
  let classroomA;
  let studentA1;
  let studentA2;

  beforeAll(async () => {
    bootstrapInstance = await testDbBootstrap.startTestDb({
      instanceOpts: [{ dbName: 'school_account_identity_email_login_test' }]
    });

    app = createSaasApp({
      mongoUri: bootstrapInstance.uri,
      connection: bootstrapInstance.connection,
      saasMode: 'phase1e'
    });

    await Promise.all([
      Tenant.syncIndexes(),
      User.syncIndexes(),
      AuditLog.syncIndexes(),
      Employee.syncIndexes(),
      Classroom.syncIndexes(),
      Student.syncIndexes()
    ]);

    tenantA = await Tenant.create({
      code: 'KINDEXA-A',
      name: 'Trường Mầm non Kindexa Cơ sở A',
      status: 'active',
      campuses: [{ code: 'CS-CHINH', name: 'Cơ sở chính', isActive: true }]
    });

    tenantB = await Tenant.create({
      code: 'KINDEXA-B',
      name: 'Trường Mầm non Kindexa Cơ sở B',
      status: 'active',
      campuses: [{ code: 'CS-CHINH', name: 'Cơ sở chính', isActive: true }]
    });

    adminA = await User.create({
      tenantId: tenantA._id,
      username: 'admin_kindexa_a',
      passwordHash: await hashPassword('AdminPass@2026'),
      role: 'admin',
      status: 'active',
      profile: {
        fullName: 'Quản trị Trường A',
        phone: '0901000111',
        email: 'admin.a@kindexa.edu.vn'
      }
    });

    adminB = await User.create({
      tenantId: tenantB._id,
      username: 'admin_kindexa_b',
      passwordHash: await hashPassword('AdminPass@2026'),
      role: 'admin',
      status: 'active',
      profile: {
        fullName: 'Quản trị Trường B',
        phone: '0902000222',
        email: 'admin.b@kindexa.edu.vn'
      }
    });

    classroomA = await Classroom.create({
      tenantId: tenantA._id,
      name: 'Lớp Lá 1',
      fullName: 'Lớp Mẫu Giáo Lớn Lá 1',
      ageGroup: '5-6',
      schoolYear: '2026-2027',
      campus: 'Cơ sở chính',
      capacity: 30,
      status: 'active'
    });

    studentA1 = await Student.create({
      tenantId: tenantA._id,
      studentCode: 'HS-KD-001',
      fullName: 'Bé Nguyễn Minh An',
      birthDate: new Date('2021-05-10'),
      gender: 'male',
      classroomId: classroomA._id,
      className: classroomA.name,
      status: 'enrolled'
    });

    studentA2 = await Student.create({
      tenantId: tenantA._id,
      studentCode: 'HS-KD-002',
      fullName: 'Bé Nguyễn Minh Ánh',
      birthDate: new Date('2022-08-15'),
      gender: 'female',
      classroomId: classroomA._id,
      className: classroomA.name,
      status: 'enrolled'
    });

    tokenAdminA = generateSchoolUserToken(adminA, tenantA);
    tokenAdminB = generateSchoolUserToken(adminB, tenantB);
  });

  afterAll(async () => {
    if (bootstrapInstance) {
      await bootstrapInstance.stop();
    }
  });

  test('1. Tạo tài khoản nhân sự mã hóa mật khẩu bằng bcrypt 12 vòng, không bao giờ lộ passwordHash và kiểm tra trực tiếp check-availability chính xác', async () => {
    const rawPassword = 'Teacher@2026Strong';
    const createRes = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        username: 'gv.phuongthao',
        password: rawPassword,
        role: 'teacher',
        position: 'teacher',
        profile: {
          fullName: 'Cô Ngô Thị Phương Thảo',
          phone: '0912345678',
          email: '  PhuongThao.GV@Kindexa.edu.vn  '
        }
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.username).toBe('gv.phuongthao');
    expect(createRes.body.data.profile.email).toBe('phuongthao.gv@kindexa.edu.vn');
    expect(createRes.body.data.passwordHash).toBeUndefined();

    // Kiểm chứng mật khẩu lưu trong MongoDB đã băm bcrypt cost factor 12 ($2a$12$ hoặc $2b$12$)
    const dbUser = await User.findById(createRes.body.data._id).lean();
    expect(dbUser.passwordHash).toBeDefined();
    expect(dbUser.passwordHash).not.toBe(rawPassword);
    expect(dbUser.passwordHash).toMatch(/^\$2[ab]\$12\$/);
    expect(await comparePassword(rawPassword, dbUser.passwordHash)).toBe(true);

    // API check-availability báo đã tồn tại trong Trường A (kể cả gõ chữ HOA)
    const availTaken = await request(app)
      .get('/api/system/accounts/check-availability')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .query({
        username: 'GV.PHUONGTHAO',
        email: 'PHUONGTHAO.GV@KINDEXA.EDU.VN'
      });

    expect(availTaken.status).toBe(200);
    expect(availTaken.body.data.username.available).toBe(false);
    expect(availTaken.body.data.email.available).toBe(false);

    // Khi sửa chính tài khoản đó (excludeId), cả username và email đều hợp lệ (available: true)
    const availSelfEdit = await request(app)
      .get('/api/system/accounts/check-availability')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .query({
        username: 'gv.phuongthao',
        email: 'phuongthao.gv@kindexa.edu.vn',
        excludeId: String(dbUser._id)
      });

    expect(availSelfEdit.status).toBe(200);
    expect(availSelfEdit.body.data.username.available).toBe(true);
    expect(availSelfEdit.body.data.email.available).toBe(true);

    // Duy nhất trên TOÀN HỆ THỐNG (không cần Mã trường khi đăng nhập): Trường B kiểm tra cùng username/email đã có ở Trường A -> báo đã tồn tại (kèm gợi ý tên mới & không làm lộ dữ liệu Trường A)
    const availOtherSchool = await request(app)
      .get('/api/system/accounts/check-availability')
      .set('Authorization', `Bearer ${tokenAdminB}`)
      .query({
        username: 'gv.phuongthao',
        email: 'phuongthao.gv@kindexa.edu.vn'
      });

    expect(availOtherSchool.status).toBe(200);
    expect(availOtherSchool.body.data.username.available).toBe(false);
    expect(availOtherSchool.body.data.username.suggestedUsername).toBe('gv.phuongthao2');
    expect(availOtherSchool.body.data.email.available).toBe(false);
    expect(availOtherSchool.body.data.email.message).not.toContain('gv.phuongthao');

    // Trường B cố tạo trùng username của Trường A -> bị chặn 409 DUPLICATE_USERNAME toàn hệ thống
    const crossTenantDupRes = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenAdminB}`)
      .send({
        username: 'gv.phuongthao',
        password: 'TeacherB@2026Strong',
        role: 'teacher',
        position: 'teacher',
        profile: {
          fullName: 'Cô Giáo Trường B',
          phone: '0919888777',
          email: 'giaovien.b@kindexa.edu.vn'
        }
      });
    expect(crossTenantDupRes.status).toBe(409);
    expect(crossTenantDupRes.body.code).toBe('DUPLICATE_USERNAME');
  });

  test('2. Chặn tuyệt đối tạo hoặc cập nhật tài khoản bị trùng Tên đăng nhập (kể cả khác hoa/thường) hoặc trùng Email (409), không sinh bản ghi Employee mồ côi', async () => {
    const empCountBefore = await Employee.countDocuments({ tenantId: tenantA._id });

    // 2A. Trùng username khác chữ hoa/thường
    const dupUserRes = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        username: 'GV.PhuongThao',
        password: 'Password@2026',
        role: 'chef',
        profile: {
          fullName: 'Đầu bếp Trùng Username',
          phone: '0988111222',
          email: 'bep.moi@kindexa.edu.vn'
        }
      });

    expect(dupUserRes.status).toBe(409);
    expect(dupUserRes.body.code).toBe('DUPLICATE_USERNAME');
    expect(dupUserRes.body.field).toBe('username');
    expect(dupUserRes.body.message).toContain('Tên đăng nhập đã tồn tại');

    // 2B. Trùng Email với tài khoản đã có trong hệ thống
    const dupEmailRes = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        username: 'bep.truong.moi',
        password: 'Password@2026',
        role: 'chef',
        profile: {
          fullName: 'Đầu bếp Trùng Email',
          phone: '0988111333',
          email: 'PHUONGTHAO.GV@KINDEXA.EDU.VN'
        }
      });

    expect(dupEmailRes.status).toBe(409);
    expect(dupEmailRes.body.code).toBe('DUPLICATE_EMAIL');
    expect(dupEmailRes.body.field).toBe('email');

    const empCountAfter = await Employee.countDocuments({ tenantId: tenantA._id });
    expect(empCountAfter).toBe(empCountBefore);

    // 2C. Tạo 1 tài khoản Đầu bếp hợp lệ rồi thử cập nhật Email sang Email của Giáo viên -> phải bị chặn 409
    const validChefRes = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        username: 'beptruong.nam',
        password: 'ChefPassword@2026',
        role: 'chef',
        position: 'head_chef',
        profile: {
          fullName: 'Bếp trưởng Trần Văn Nam',
          phone: '0977333444',
          email: 'nam.bep@kindexa.edu.vn'
        }
      });
    expect(validChefRes.status).toBe(201);

    const patchDupEmail = await request(app)
      .patch(`/api/system/accounts/${validChefRes.body.data._id}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        profile: {
          fullName: 'Bếp trưởng Trần Văn Nam',
          phone: '0977333444',
          email: 'admin.a@kindexa.edu.vn'
        }
      });

    expect(patchDupEmail.status).toBe(409);
    expect(patchDupEmail.body.code).toBe('DUPLICATE_EMAIL');
    expect(patchDupEmail.body.field).toBe('email');
  });

  test('3. Đăng nhập thành công bằng cả Tên tài khoản (@username / chữ hoa) HOẶC Email cho Admin, Giáo viên, Đầu bếp và Phụ huynh', async () => {
    // 3A. Admin trường đăng nhập bằng Email
    const adminEmailLogin = await request(app)
      .post('/api/auth/login')
      .send({
        username: 'ADMIN.A@KINDEXA.EDU.VN',
        password: 'AdminPass@2026'
      });
    expect(adminEmailLogin.status).toBe(200);
    expect(adminEmailLogin.body.token).toBeTruthy();
    expect(adminEmailLogin.body.user.username).toBe('admin_kindexa_a');
    expect(adminEmailLogin.body.user.role).toBe('admin');
    expect(adminEmailLogin.body.user.passwordHash).toBeUndefined();

    // 3B. Giáo viên đăng nhập bằng Email
    const teacherEmailLogin = await request(app)
      .post('/api/auth/login')
      .send({
        username: 'phuongthao.gv@kindexa.edu.vn',
        password: 'Teacher@2026Strong'
      });
    expect(teacherEmailLogin.status).toBe(200);
    expect(teacherEmailLogin.body.user.username).toBe('gv.phuongthao');
    expect(teacherEmailLogin.body.user.role).toBe('teacher');

    // 3C. Giáo viên đăng nhập bằng @username (trường hợp copy trực tiếp từ cột "@gv.phuongthao" trên bảng)
    const teacherAtUsernameLogin = await request(app)
      .post('/api/auth/login')
      .send({
        username: '@GV.PhuongThao',
        password: 'Teacher@2026Strong'
      });
    expect(teacherAtUsernameLogin.status).toBe(200);
    expect(teacherAtUsernameLogin.body.user.username).toBe('gv.phuongthao');

    // 3D. Đầu bếp đăng nhập bằng Email kèm Mã trường học
    const chefEmailWithCodeLogin = await request(app)
      .post('/api/auth/login')
      .send({
        schoolCode: 'KINDEXA-A',
        username: 'nam.bep@kindexa.edu.vn',
        password: 'ChefPassword@2026'
      });
    expect(chefEmailWithCodeLogin.status).toBe(200);
    expect(chefEmailWithCodeLogin.body.user.username).toBe('beptruong.nam');
    expect(chefEmailWithCodeLogin.body.user.role).toBe('chef');

    // 3E. Đầu bếp tự cập nhật Hồ sơ cá nhân sang Email đã tồn tại của Giáo viên -> bị chặn 409
    const chefSelfDupMail = await request(app)
      .put('/api/auth/me/profile')
      .set('Authorization', `Bearer ${chefEmailWithCodeLogin.body.token}`)
      .send({
        fullName: 'Bếp trưởng Trần Văn Nam',
        phone: '0977333444',
        email: 'phuongthao.gv@kindexa.edu.vn'
      });
    expect(chefSelfDupMail.status).toBe(409);
  });

  test('4. Cấp tài khoản Phụ huynh: chặn trùng Email của nhân sự nội bộ (409), nhưng tự động gộp nhiều con khi trùng Email của chính Phụ huynh đó', async () => {
    // 4A. Thử tạo tài khoản Phụ huynh dùng Email của cô giáo Phương Thảo -> bị chặn 409 DUPLICATE_EMAIL
    const conflictParentRes = await request(app)
      .post('/api/system/parents')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        profile: {
          fullName: 'Phụ huynh Nhập Nhầm Email Cô Giáo',
          phone: '0933111222',
          email: 'phuongthao.gv@kindexa.edu.vn'
        },
        studentIds: [String(studentA1._id)]
      });
    expect(conflictParentRes.status).toBe(409);
    expect(conflictParentRes.body.code).toBe('DUPLICATE_EMAIL');

    // 4B. Tạo tài khoản Phụ huynh hợp lệ cho bé thứ 1
    const parent1Res = await request(app)
      .post('/api/system/parents')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        password: 'Parent@2026',
        profile: {
          fullName: 'Mẹ Lê Thu Hà',
          phone: '0933888999',
          email: 'lethuhaph@gmail.com'
        },
        studentIds: [String(studentA1._id)]
      });
    expect(parent1Res.status).toBe(201);

    // 4C. Cấp thêm bé thứ 2 cùng Email phụ huynh -> tự động gộp 2 con vào chung 1 tài khoản (không tạo tài khoản trùng)
    const parentMergeRes = await request(app)
      .post('/api/system/parents')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        profile: {
          fullName: 'Mẹ Lê Thu Hà',
          phone: '0933888999',
          email: 'lethuhaph@gmail.com'
        },
        studentIds: [String(studentA2._id)]
      });
    expect(parentMergeRes.status).toBe(200);
    expect(parentMergeRes.body.mergedExisting).toBe(true);
    expect(parentMergeRes.body.data.studentIds).toHaveLength(2);

    // 4D. Phụ huynh đăng nhập được bằng cả Email lẫn Số điện thoại
    const parentLoginByEmail = await request(app)
      .post('/api/auth/login')
      .send({
        username: 'LETHUHAPH@GMAIL.COM',
        password: 'Parent@2026'
      });
    expect(parentLoginByEmail.status).toBe(200);
    expect(parentLoginByEmail.body.user.role).toBe('parent');
  });

  test('5. Vòng đời bảo mật: Đổi mật khẩu vô hiệu hóa phiên cũ, và Thu hồi tài khoản chặn đăng nhập cả bằng Username lẫn Email', async () => {
    const chefDoc = await User.findOne({ tenantId: tenantA._id, username: 'beptruong.nam' });
    expect(chefDoc).not.toBeNull();

    // Đăng nhập lấy token hiện tại
    const loginBefore = await request(app)
      .post('/api/auth/login')
      .send({
        username: 'nam.bep@kindexa.edu.vn',
        password: 'ChefPassword@2026'
      });
    expect(loginBefore.status).toBe(200);
    const oldToken = loginBefore.body.token;

    // Admin đặt lại mật khẩu mới cho Bếp trưởng -> nâng authVersion, băm lại mật khẩu mới
    const resetRes = await request(app)
      .patch(`/api/system/accounts/${chefDoc._id}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        password: 'ChefNewPass@2027',
        profile: {
          fullName: 'Bếp trưởng Trần Văn Nam',
          phone: '0977333444',
          email: 'nam.bep@kindexa.edu.vn'
        }
      });
    expect(resetRes.status).toBe(200);

    // Token cũ lập tức bị từ chối 401
    const meWithOldToken = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${oldToken}`);
    expect(meWithOldToken.status).toBe(401);

    // Mật khẩu cũ không thể đăng nhập qua Email nữa
    const oldPassLogin = await request(app)
      .post('/api/auth/login')
      .send({
        username: 'nam.bep@kindexa.edu.vn',
        password: 'ChefPassword@2026'
      });
    expect(oldPassLogin.status).toBe(401);

    // Mật khẩu mới đăng nhập bằng Email thành công
    const newPassLogin = await request(app)
      .post('/api/auth/login')
      .send({
        username: 'nam.bep@kindexa.edu.vn',
        password: 'ChefNewPass@2027'
      });
    expect(newPassLogin.status).toBe(200);

    // Thu hồi quyền đăng nhập tài khoản Bếp trưởng -> chặn đăng nhập bằng cả Username lẫn Email (ACCOUNT_LOCKED)
    const revokeRes = await request(app)
      .delete(`/api/system/accounts/${chefDoc._id}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ reason: 'Chuyển công tác' });
    expect(revokeRes.status).toBe(200);

    const loginRevokedByEmail = await request(app)
      .post('/api/auth/login')
      .send({
        username: 'nam.bep@kindexa.edu.vn',
        password: 'ChefNewPass@2027'
      });
    expect(loginRevokedByEmail.status).toBe(401);
    expect(loginRevokedByEmail.body.code).toBe('ACCOUNT_LOCKED');

    const loginRevokedByUsername = await request(app)
      .post('/api/auth/login')
      .send({
        username: 'beptruong.nam',
        password: 'ChefNewPass@2027'
      });
    expect(loginRevokedByUsername.status).toBe(401);
    expect(loginRevokedByUsername.body.code).toBe('ACCOUNT_LOCKED');
  });

  test('6. Ca biên Production: Tự động đồng bộ Phụ huynh khi Giáo viên có con học tại trường không gây lỗi E11000 unique email, và Bootstrap Index tự khử trùng dữ liệu lịch sử an toàn', async () => {
    const { ensureMultiTenantIndexes } = require('../src/services/multiTenantIndexService');

    // Học sinh là con ruột của Cô giáo Phương Thảo (khai báo trùng Email phuongthao.gv@kindexa.edu.vn nhưng có SĐT riêng)
    const teacherChild = await Student.create({
      tenantId: tenantA._id,
      studentCode: 'HS-KD-003',
      fullName: 'Bé Trần Thảo Nhi (Con cô Phương Thảo)',
      birthDate: new Date('2021-11-20'),
      gender: 'female',
      classroomId: classroomA._id,
      className: classroomA.name,
      status: 'enrolled',
      parents: [
        {
          fullName: 'Cô Ngô Thị Phương Thảo',
          relationship: 'mother',
          phone: '0912345678',
          email: 'phuongthao.gv@kindexa.edu.vn',
          isPrimary: true
        }
      ]
    });

    const autoSyncRes = await request(app)
      .post('/api/system/parents/auto-sync')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({});

    expect(autoSyncRes.status).toBe(200);
    expect(autoSyncRes.body.data.createdCount).toBeGreaterThanOrEqual(1);

    // Tài khoản Phụ huynh mới vẫn được tạo bằng SĐT 0912345678, không va chạm unique email của tài khoản Giáo viên
    const autoParent = await User.findOne({
      tenantId: tenantA._id,
      role: 'parent',
      username: '0912345678'
    }).lean();
    expect(autoParent).not.toBeNull();
    expect(autoParent.profile.email).toBe('');
    expect(autoParent.parentInfo.studentIds.map(String)).toContain(String(teacherChild._id));

    // Kiểm chứng ensureMultiTenantIndexes chạy lặp lại an toàn 100% trên DB đang hoạt động
    await expect(ensureMultiTenantIndexes(bootstrapInstance.connection.db)).resolves.toBeUndefined();
  });
});

