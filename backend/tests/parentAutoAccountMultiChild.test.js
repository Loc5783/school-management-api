/**
 * Bộ kiểm thử tích hợp cho nghiệp vụ Tự động tạo & Gộp tài khoản Phụ huynh (1 Phụ huynh – Nhiều Học sinh):
 * 1. Bỏ bước chờ phê duyệt thủ công: tài khoản Phụ huynh kích hoạt ngay (`status: 'active'`), mật khẩu mặc định `123456`.
 * 2. Ưu tiên Phụ huynh 1 làm tài khoản chính; hỗ trợ dùng Số điện thoại HOẶC Email làm tên đăng nhập.
 * 3. Khi có học sinh mới trùng SĐT hoặc Email với phụ huynh đã có tài khoản -> tự động gộp thêm con vào tài khoản đó,
 *    đồng bộ khóa ngoại hai chiều (`User.parentInfo.studentIds` <-> `Student.parents[].userId`) và không ghi đè mật khẩu cũ.
 * 4. Hỗ trợ đăng nhập linh hoạt bằng cả Số điện thoại lẫn Email và đồng bộ hàng loạt (`auto-sync`) sau khi nhập danh sách học sinh.
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';

jest.setTimeout(90000);

const request = require('supertest');
const testDbBootstrap = require('../src/saas/testDbBootstrap');
const createSaasApp = require('../src/saas/createSaasApp');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');
const { hashPassword } = require('../src/utils/passwordHash');
const { decryptHandoverPassword } = require('../src/utils/handoverCredentialCrypto');

const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const AuditLog = require('../src/models/zone1_system/AuditLog');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');

describe('Parent Account Auto-Provisioning, Phone/Email Login & Multi-Child Merging', () => {
  let bootstrapInstance;
  let app;
  let tenant;
  let adminUser;
  let principalUser;
  let tokenAdmin;
  let tokenPrincipal;
  let classMam;
  let classLa;

  beforeAll(async () => {
    bootstrapInstance = await testDbBootstrap.startTestDb({
      instanceOpts: [{ dbName: 'school_parent_multi_child_sync_test' }]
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
      Classroom.syncIndexes(),
      Student.syncIndexes()
    ]);

    tenant = await Tenant.create({
      code: 'HOANANG-MAIN',
      name: 'Trường Mầm non Hoa Nắng',
      status: 'active',
      enabledModules: ['classrooms', 'students', 'attendance', 'accounts', 'reports', 'notifications', 'hr']
    });

    const pwdHash = await hashPassword('Admin@123456');
    adminUser = await User.create({
      tenantId: tenant._id,
      username: 'admin_hn',
      passwordHash: pwdHash,
      role: 'admin',
      status: 'active',
      profile: { fullName: 'Quản trị Trường Hoa Nắng' }
    });

    principalUser = await User.create({
      tenantId: tenant._id,
      username: 'hieutruong_hn',
      passwordHash: pwdHash,
      role: 'principal',
      status: 'active',
      profile: { fullName: 'Hiệu trưởng Hoa Nắng' }
    });

    tokenAdmin = generateSchoolUserToken(adminUser, tenant);
    tokenPrincipal = generateSchoolUserToken(principalUser, tenant);

    classMam = await Classroom.create({
      tenantId: tenant._id,
      name: 'Mầm 1',
      ageGroup: '3-4',
      schoolYear: '2026-2027',
      capacity: 30,
      status: 'active'
    });

    classLa = await Classroom.create({
      tenantId: tenant._id,
      name: 'Lá 2',
      ageGroup: '5-6',
      schoolYear: '2026-2027',
      capacity: 30,
      status: 'active'
    });
  });

  afterAll(async () => {
    if (bootstrapInstance) {
      await bootstrapInstance.stop();
    }
  });

  test('1. Ưu tiên Phụ huynh 1 (SĐT hoặc Email), mật khẩu mặc định 123456, kích hoạt ngay & đăng nhập được bằng cả SĐT lẫn Email', async () => {
    // Học sinh 1: Có cả PH1 (Bố: SĐT + Email) và PH2 (Mẹ: SĐT riêng) -> chỉ tạo 1 tài khoản chính cho PH1
    const child1Res = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        fullName: 'Nguyễn Gia Bảo',
        birthDate: '2021-04-15',
        gender: 'male',
        classroomId: String(classLa._id),
        schoolYear: '2026-2027',
        parents: [
          {
            fullName: 'Nguyễn Văn Hùng',
            phone: '0901112222',
            email: 'hung.nguyen@family.vn',
            relationship: 'father',
            isPrimary: true
          },
          {
            fullName: 'Trần Thị Mai',
            phone: '0909998888',
            email: 'mai.tran@family.vn',
            relationship: 'mother',
            isPrimary: false
          }
        ]
      })
      .expect(201);

    const child1Id = child1Res.body.data._id;

    // Học sinh 2 (gia đình khác): Phụ huynh 1 chỉ có Email (không có SĐT) -> lấy Email làm tài khoản, mật khẩu 123456
    const emailChildRes = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        fullName: 'Lê Minh Khuê',
        birthDate: '2023-02-20',
        gender: 'female',
        classroomId: String(classMam._id),
        schoolYear: '2026-2027',
        parents: [
          {
            fullName: 'Lê Hoàng Lan',
            phone: '',
            email: 'Lan.LeHoang@gmail.com',
            relationship: 'mother',
            isPrimary: true
          }
        ]
      })
      .expect(201);

    const emailChildId = emailChildRes.body.data._id;

    // Kiểm tra chỉ có đúng 2 tài khoản phụ huynh được tạo (PH2 của Gia Bảo không bị tạo dư tài khoản rác)
    const parentUsers = await User.find({ tenantId: tenant._id, role: 'parent' }).lean();
    expect(parentUsers).toHaveLength(2);

    const hungAccount = parentUsers.find((u) => u.username === '0901112222');
    expect(hungAccount).toBeTruthy();
    expect(hungAccount.status).toBe('active');
    expect(hungAccount.parentInfo.studentIds.map(String)).toEqual([String(child1Id)]);

    const lanEmailAccount = parentUsers.find((u) => u.username === 'lan.lehoang@gmail.com');
    expect(lanEmailAccount).toBeTruthy();
    expect(lanEmailAccount.status).toBe('active');
    expect(lanEmailAccount.parentInfo.studentIds.map(String)).toEqual([String(emailChildId)]);

    // Kiểm tra khóa ngoại ngược trên Student.parents[0].userId
    const child1Doc = await Student.findById(child1Id).lean();
    expect(String(child1Doc.parents[0].userId)).toBe(String(hungAccount._id));
    expect(child1Doc.authorizedPickers.length).toBe(2); // Cả Bố và Mẹ đều nằm trong danh sách đón trẻ hợp lệ

    const hungWithSlip = await User.findById(hungAccount._id)
      .select('+handoverSlip.encryptedPassword.iv +handoverSlip.encryptedPassword.tag +handoverSlip.encryptedPassword.cipherText')
      .lean();
    const lanWithSlip = await User.findById(lanEmailAccount._id)
      .select('+handoverSlip.encryptedPassword.iv +handoverSlip.encryptedPassword.tag +handoverSlip.encryptedPassword.cipherText')
      .lean();
    const hungInitialPassword = decryptHandoverPassword(tenant._id, hungWithSlip.handoverSlip.encryptedPassword);
    const lanInitialPassword = decryptHandoverPassword(tenant._id, lanWithSlip.handoverSlip.encryptedPassword);
    expect(hungInitialPassword.length).toBeGreaterThanOrEqual(10);
    expect(lanInitialPassword.length).toBeGreaterThanOrEqual(10);

    // Đăng nhập tài khoản Hùng bằng SỐ ĐIỆN THOẠI + mật khẩu tạm CSPRNG trên phiếu bàn giao
    const loginByPhoneRes = await request(app)
      .post('/api/auth/login')
      .send({ username: '0901112222', password: hungInitialPassword })
      .expect(200);
    expect(loginByPhoneRes.body.user.role).toBe('parent');

    // Đăng nhập tài khoản Hùng bằng EMAIL + mật khẩu tạm CSPRNG (linh hoạt trên cùng 1 tài khoản!)
    const loginByEmailRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'HUNG.NGUYEN@family.vn', password: hungInitialPassword })
      .expect(200);
    expect(String(loginByEmailRes.body.user._id)).toBe(String(hungAccount._id));

    // Đăng nhập tài khoản Lan (chỉ có Email) + mật khẩu tạm CSPRNG
    const loginEmailOnlyRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'lan.lehoang@gmail.com', password: lanInitialPassword })
      .expect(200);
    expect(String(loginEmailOnlyRes.body.user._id)).toBe(String(lanEmailAccount._id));
  });

  test('2. Khi thêm học sinh mới trùng SĐT/Email với Phụ huynh đã có tài khoản -> tự động gộp thêm con vào tài khoản đó (không tạo trùng, không reset mật khẩu riêng)', async () => {
    // Giả sử Phụ huynh Hùng đã đổi mật khẩu riêng thành 'GiaDinhHung@2026'
    const hungBefore = await User.findOne({ tenantId: tenant._id, username: '0901112222' })
      .select('+handoverSlip.encryptedPassword.iv +handoverSlip.encryptedPassword.tag +handoverSlip.encryptedPassword.cipherText');
    const hungTempPass = decryptHandoverPassword(tenant._id, hungBefore.handoverSlip.encryptedPassword);
    const hungToken = generateSchoolUserToken(hungBefore, tenant);
    await request(app)
      .post('/api/auth/me/password')
      .set('Authorization', `Bearer ${hungToken}`)
      .send({ currentPassword: hungTempPass, newPassword: 'GiaDinhHung@2026' })
      .expect(200);

    // Nhập học thêm bé thứ 2 (em ruột Gia Bảo) học lớp Mầm 1 với cùng SĐT Phụ huynh 1 `0901112222`
    const child2Res = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        fullName: 'Nguyễn Gia Hân',
        birthDate: '2023-08-10',
        gender: 'female',
        classroomId: String(classMam._id),
        schoolYear: '2026-2027',
        parents: [
          {
            fullName: 'Nguyễn Văn Hùng',
            phone: '+84 901 112 222', // Khác cách gõ khoảng trắng/+84 nhưng chuẩn hóa trùng 0901112222!
            relationship: 'father',
            isPrimary: true
          }
        ]
      })
      .expect(201);

    const child2Id = child2Res.body.data._id;

    // Không sinh thêm tài khoản phụ huynh trùng lặp (vẫn chỉ 2 tài khoản phụ huynh toàn trường)
    const allParents = await User.find({ tenantId: tenant._id, role: 'parent' }).lean();
    expect(allParents).toHaveLength(2);

    const hungAfter = allParents.find((u) => u.username === '0901112222');
    expect(hungAfter.parentInfo.studentIds.map(String)).toHaveLength(2);
    expect(hungAfter.parentInfo.studentIds.map(String)).toContain(String(child2Id));

    // Mật khẩu riêng 'GiaDinhHung@2026' của phụ huynh được bảo toàn nguyên vẹn
    const loginNewPwdRes = await request(app)
      .post('/api/auth/login')
      .send({ username: '0901112222', password: 'GiaDinhHung@2026' })
      .expect(200);

    // Phụ huynh gọi API /api/students lấy danh sách con -> nhìn thấy đầy đủ cả 2 anh em ở 2 lớp khác nhau!
    const parentChildrenRes = await request(app)
      .get('/api/students')
      .query({ status: 'all', limit: 100 })
      .set('Authorization', `Bearer ${loginNewPwdRes.body.token}`)
      .expect(200);

    const childNames = parentChildrenRes.body.data.map((s) => s.fullName).sort();
    expect(childNames).toEqual(['Nguyễn Gia Bảo', 'Nguyễn Gia Hân']);
  });

  test('3. Chức năng Tự tạo & Đồng bộ hàng loạt sau khi đã có sẵn danh sách học sinh (POST /api/system/parents/auto-sync)', async () => {
    // Mô phỏng 2 chị em sinh đôi đã có sẵn trong CSDL trước đó (chưa có tài khoản phụ huynh)
    await Student.insertMany([
      {
        tenantId: tenant._id,
        studentCode: '26270901',
        fullName: 'Phạm Bảo Châu',
        birthDate: new Date('2022-09-01'),
        gender: 'female',
        classroomId: classMam._id,
        className: classMam.name,
        status: 'enrolled',
        parents: [{ fullName: 'Phạm Quốc Tuấn', phone: '0988777666', relationship: 'father', isPrimary: true }]
      },
      {
        tenantId: tenant._id,
        studentCode: '26270902',
        fullName: 'Phạm Bảo Ngọc',
        birthDate: new Date('2022-09-01'),
        gender: 'female',
        classroomId: classMam._id,
        className: classMam.name,
        status: 'enrolled',
        parents: [{ fullName: 'Phạm Quốc Tuấn', phone: '0988777666', relationship: 'father', isPrimary: true }]
      }
    ]);

    // Bước 3A: Hiệu trưởng xem trước (preview)
    const previewRes = await request(app)
      .get('/api/system/parents/auto-sync-preview')
      .set('Authorization', `Bearer ${tokenPrincipal}`)
      .expect(200);

    expect(previewRes.body.data.unlinkedReadyStudentCount).toBe(2);
    expect(previewRes.body.data.estimatedNewAccountsCount).toBe(1); // 2 chị em gộp chung thành 1 tài khoản mới!

    // Bước 3B: Hiệu trưởng bấm Xác nhận tự tạo & gộp ngay
    const syncRes = await request(app)
      .post('/api/system/parents/auto-sync')
      .set('Authorization', `Bearer ${tokenPrincipal}`)
      .send({})
      .expect(200);

    expect(syncRes.body.data.createdCount).toBe(1);
    expect(syncRes.body.data.newlyLinkedStudentCount).toBe(2);
    expect(syncRes.body.data.multiChildFamiliesCount).toBe(2); // Gia đình Hùng (2 con) + Gia đình Tuấn (2 con)

    // Bước 3C: Admin kiểm tra danh sách Phụ huynh trên /api/system/parents -> thấy rõ linkedStudents 2 con
    const listParentsRes = await request(app)
      .get('/api/system/parents')
      .query({ includeSyncSummary: '1' })
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .expect(200);

    const tuanAcc = listParentsRes.body.data.find((p) => p.username === '0988777666');
    expect(tuanAcc).toBeTruthy();
    expect(tuanAcc.status).toBe('active');
    expect(tuanAcc.childrenCount).toBe(2);
    expect(tuanAcc.linkedStudents.map((s) => s.fullName).sort()).toEqual(['Phạm Bảo Châu', 'Phạm Bảo Ngọc']);
  });
});

