/**
 * Bộ kiểm thử tích hợp cho phân hệ Phiếu bàn giao Tài khoản, Mật khẩu & Hướng dẫn đăng nhập:
 * - Mã hóa AES-256-GCM mật khẩu khởi tạo gắn AAD `tenantId` và không bao giờ rò rỉ ở các API thường.
 * - Lọc chính xác theo khoảng Ngày cấp (`fromDate` -> `toDate`) để không bị lẫn với tài khoản cũ.
 * - Cách ly Multi-Tenant giữa các trường và phân quyền chặt chẽ giữa `admin` vs `hr`.
 * - Đánh dấu Đã bàn giao, Cấp lại mật khẩu bàn giao và Tự động xóa mật khẩu khởi tạo khi người dùng tự đổi mật khẩu.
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

const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const AuditLog = require('../src/models/zone1_system/AuditLog');
const Employee = require('../src/models/zone2_hr/Employee');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');

const formatYmdVN = (dateObj = new Date()) => {
  const vnTime = new Date(dateObj.getTime() + 7 * 60 * 60 * 1000);
  const y = vnTime.getUTCFullYear();
  const m = String(vnTime.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vnTime.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

describe('Account Handover Slips & Issue-Date Filtering (phase1e Multi-Tenant)', () => {
  let bootstrapInstance;
  let app;
  let tenantA;
  let tenantB;
  let adminA;
  let hrA;
  let adminB;
  let tokenAdminA;
  let tokenHrA;
  let tokenAdminB;
  let classroomA;

  beforeAll(async () => {
    bootstrapInstance = await testDbBootstrap.startTestDb({
      instanceOpts: [{ dbName: 'school_account_handover_slips_test' }]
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
      code: 'HOANANG-A',
      name: 'Trường Mầm non Hoa Nắng - Cơ sở A',
      status: 'active',
      enabledModules: ['classrooms', 'students', 'attendance', 'accounts', 'reports', 'notifications', 'hr']
    });

    tenantB = await Tenant.create({
      code: 'HOANANG-B',
      name: 'Trường Mầm non Hoa Nắng - Cơ sở B',
      status: 'active',
      enabledModules: ['classrooms', 'students', 'attendance', 'accounts', 'reports', 'notifications', 'hr']
    });

    const pwdHash = await hashPassword('Admin@123456');

    adminA = await User.create({
      tenantId: tenantA._id,
      username: 'admin_a',
      passwordHash: pwdHash,
      role: 'admin',
      status: 'active',
      profile: { fullName: 'Quản trị Trường A' }
    });

    hrA = await User.create({
      tenantId: tenantA._id,
      username: 'hr_a',
      passwordHash: pwdHash,
      role: 'hr',
      status: 'active',
      profile: { fullName: 'Trưởng phòng Nhân sự A' }
    });

    adminB = await User.create({
      tenantId: tenantB._id,
      username: 'admin_b',
      passwordHash: pwdHash,
      role: 'admin',
      status: 'active',
      profile: { fullName: 'Quản trị Trường B' }
    });

    tokenAdminA = generateSchoolUserToken(adminA, tenantA);
    tokenHrA = generateSchoolUserToken(hrA, tenantA);
    tokenAdminB = generateSchoolUserToken(adminB, tenantB);

    classroomA = await Classroom.create({
      tenantId: tenantA._id,
      name: 'MGL-5A',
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

  test('1. Cấp mới Nhân sự, Phụ huynh & Tự động cấp Phụ huynh từ Hồ sơ HS lưu chuẩn Phiếu bàn giao và lọc đúng khoảng Ngày cấp', async () => {
    const todayYmd = formatYmdVN(new Date());

    // Tạo 1 tài khoản giáo viên cũ (mô phỏng cấp từ năm 2025)
    const oldRes = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        username: 'gv.cu2025',
        password: 'OldPass@2025',
        role: 'teacher',
        position: 'teacher',
        profile: { fullName: 'Nguyễn Thị Cũ', phone: '0901112233' }
      })
      .expect(201);

    const oldAccountId = oldRes.body.data._id;
    const oldDate = new Date('2025-09-05T09:00:00.000+07:00');
    await User.collection.updateOne(
      { _id: new User({ _id: oldAccountId })._id },
      {
        $set: {
          createdAt: oldDate,
          'handoverSlip.issuedAt': oldDate
        }
      }
    );

    // Tạo 1 tài khoản Hiệu trưởng hôm nay (để kiểm tra HR không được xem Hiệu trưởng)
    await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        username: 'ht.hoanang',
        password: 'Principal@2026',
        role: 'principal',
        position: 'principal',
        profile: { fullName: 'Trương Đình Hoàng', phone: '0902223344' }
      })
      .expect(201);

    // Tạo 1 tài khoản Giáo viên mới hôm nay
    const newStaffRes = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        username: 'gv.moihomnay',
        password: 'Teacher@2026',
        role: 'teacher',
        position: 'teacher',
        profile: { fullName: 'Lê Thu Hà', phone: '0903334455', email: 'thuha@hoanang.edu.vn' }
      })
      .expect(201);

    // Đảm bảo API danh sách tài khoản thông thường KHÔNG BAO GIỜ lộ mật khẩu mã hóa
    expect(newStaffRes.body.data.handoverSlip).toBeUndefined();
    expect(newStaffRes.body.data.passwordHash).toBeUndefined();

    const listRegularRes = await request(app)
      .get('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(200);
    for (const acc of listRegularRes.body.data) {
      expect(acc.handoverSlip).toBeUndefined();
      expect(acc.initialPassword).toBeUndefined();
    }

    // Tạo 1 tài khoản Phụ huynh trực tiếp hôm nay (kích hoạt ngay không cần chờ duyệt)
    const newParentRes = await request(app)
      .post('/api/system/parents')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        username: 'ph.giabao',
        password: 'Parent@2026',
        profile: { fullName: 'Phạm Minh Tuấn', phone: '0918889999' },
        registrationNote: 'Phụ huynh bé Gia Bảo MGL-5A'
      })
      .expect(201);
    expect(newParentRes.body.data.status).toBe('active');

    // Tạo 1 Học sinh mới có SĐT mẹ -> tự động sinh tài khoản phụ huynh kèm handoverSlip `auto_parent`
    await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        fullName: 'Trần Khánh An',
        birthDate: '2021-05-12',
        gender: 'female',
        classroomId: String(classroomA._id),
        schoolYear: '2026-2027',
        parents: [
          { fullName: 'Đỗ Bích Ngọc', relationship: 'Mẹ', phone: '0987654321', isPrimaryContact: true }
        ]
      })
      .expect(201);

    // Tạo 1 tài khoản ở Trường B hôm nay -> đảm bảo cách ly Multi-Tenant tuyệt đối
    await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenAdminB}`)
      .send({
        username: 'gv.truongb',
        password: 'SchoolB@2026',
        role: 'teacher',
        position: 'teacher',
        profile: { fullName: 'Giáo viên Cơ sở B', phone: '0977000111' }
      })
      .expect(201);

    // KIỂM TRA 1A: Lọc ngày cấp = HÔM NAY -> Chỉ trả về các tài khoản cấp hôm nay của Trường A, KHÔNG LẪN tài khoản cũ 2025 và KHÔNG LẪN Trường B
    const todaySlipsRes = await request(app)
      .get('/api/system/accounts/handover-slips')
      .query({ fromDate: todayYmd, toDate: todayYmd })
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(200);

    const todayUsernames = todaySlipsRes.body.data.map((item) => item.username);
    expect(todayUsernames).toContain('gv.moihomnay');
    expect(todayUsernames).toContain('ht.hoanang');
    expect(todayUsernames).toContain('ph.giabao');
    expect(todayUsernames).toContain('0987654321');
    expect(todayUsernames).not.toContain('gv.cu2025');
    expect(todayUsernames).not.toContain('gv.truongb');

    const staffSlip = todaySlipsRes.body.data.find((i) => i.username === 'gv.moihomnay');
    expect(staffSlip.hasInitialPassword).toBe(true);
    expect(staffSlip.initialPassword).toBe('Teacher@2026');
    expect(staffSlip.schoolCode).toBe('HOANANG-A');

    const autoParentSlip = todaySlipsRes.body.data.find((i) => i.username === '0987654321');
    expect(autoParentSlip.issueType).toBe('auto_parent');
    expect(autoParentSlip.hasInitialPassword).toBe(true);
    expect(autoParentSlip.initialPassword.length).toBeGreaterThanOrEqual(10);
    expect(autoParentSlip.initialPassword).not.toBe('12345678');
    expect(autoParentSlip.linkedStudents[0].fullName).toBe('Trần Khánh An');

    // KIỂM TRA 1B: Lọc khoảng ngày cũ tháng 09/2025 -> Chỉ trả về đúng `gv.cu2025`
    const oldSlipsRes = await request(app)
      .get('/api/system/accounts/handover-slips')
      .query({ fromDate: '2025-09-01', toDate: '2025-09-10' })
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(200);

    expect(oldSlipsRes.body.data.map((i) => i.username)).toEqual(['gv.cu2025']);

    // KIỂM TRA 1C: Báo lỗi 400 nếu fromDate > toDate
    await request(app)
      .get('/api/system/accounts/handover-slips')
      .query({ fromDate: '2026-12-10', toDate: '2026-12-01' })
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(400);
  });

  test('2. Phân quyền chặt chẽ cho HR: chỉ xem nhân sự thuộc thẩm quyền (ẩn Phụ huynh & Hiệu trưởng)', async () => {
    const todayYmd = formatYmdVN(new Date());

    const hrSlipsRes = await request(app)
      .get('/api/system/accounts/handover-slips')
      .query({ fromDate: todayYmd, toDate: todayYmd })
      .set('Authorization', `Bearer ${tokenHrA}`)
      .expect(200);

    const hrVisibleUsernames = hrSlipsRes.body.data.map((i) => i.username);
    expect(hrVisibleUsernames).toContain('gv.moihomnay');
    expect(hrVisibleUsernames).not.toContain('ht.hoanang');
    expect(hrVisibleUsernames).not.toContain('ph.giabao');
    expect(hrVisibleUsernames).not.toContain('0987654321');

    // HR cố tình cấp lại mật khẩu tài khoản Phụ huynh -> bị chặn 403
    const parentUser = await User.findOne({ tenantId: tenantA._id, username: 'ph.giabao' }).lean();
    await request(app)
      .post(`/api/system/accounts/handover-slips/${parentUser._id}/reissue-password`)
      .set('Authorization', `Bearer ${tokenHrA}`)
      .send({})
      .expect(403);
  });

  test('3. Đánh dấu Đã bàn giao, Cấp lại mật khẩu cho tài khoản cũ & Xóa mật khẩu khởi tạo khi người dùng tự đổi', async () => {
    const todayYmd = formatYmdVN(new Date());
    const teacherUser = await User.findOne({ tenantId: tenantA._id, username: 'gv.moihomnay' }).lean();
    const oldTeacherUser = await User.findOne({ tenantId: tenantA._id, username: 'gv.cu2025' }).lean();

    // 3A. Đánh dấu đã bàn giao cho `gv.moihomnay`
    await request(app)
      .patch('/api/system/accounts/handover-slips/delivered')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ accountIds: [String(teacherUser._id)], delivered: true })
      .expect(200);

    const deliveredFilterRes = await request(app)
      .get('/api/system/accounts/handover-slips')
      .query({ fromDate: todayYmd, toDate: todayYmd, deliveryStatus: 'delivered' })
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(200);

    expect(deliveredFilterRes.body.data.map((i) => i.username)).toEqual(['gv.moihomnay']);
    expect(deliveredFilterRes.body.data[0].deliveredAt).toBeTruthy();

    // 3B. Tài khoản cũ 2025 được cấp lại mật khẩu bàn giao mới -> xuất hiện trong bộ lọc Hôm nay với issueType = password_reset
    const reissueRes = await request(app)
      .post(`/api/system/accounts/handover-slips/${oldTeacherUser._id}/reissue-password`)
      .set('Authorization', `Bearer ${tokenHrA}`)
      .send({ password: 'ResetPass@2026' })
      .expect(200);

    expect(reissueRes.body.data.initialPassword).toBe('ResetPass@2026');
    expect(reissueRes.body.data.issueType).toBe('password_reset');

    const afterReissueTodayRes = await request(app)
      .get('/api/system/accounts/handover-slips')
      .query({ fromDate: todayYmd, toDate: todayYmd, search: 'gv.cu2025' })
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(200);

    expect(afterReissueTodayRes.body.data).toHaveLength(1);
    expect(afterReissueTodayRes.body.data[0].initialPassword).toBe('ResetPass@2026');

    // 3C. Giáo viên đăng nhập và tự đổi mật khẩu riêng -> hệ thống tự xóa mật khẩu bàn giao khởi tạo để bảo mật
    const freshTeacherDoc = await User.findById(teacherUser._id);
    const tokenTeacher = generateSchoolUserToken(freshTeacherDoc, tenantA);

    await request(app)
      .post('/api/auth/me/password')
      .set('Authorization', `Bearer ${tokenTeacher}`)
      .send({
        currentPassword: 'Teacher@2026',
        newPassword: 'MyPrivateSecret@99'
      })
      .expect(200);

    const afterSelfChangeRes = await request(app)
      .get('/api/system/accounts/handover-slips')
      .query({ fromDate: todayYmd, toDate: todayYmd, search: 'gv.moihomnay' })
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(200);

    expect(afterSelfChangeRes.body.data).toHaveLength(1);
    expect(afterSelfChangeRes.body.data[0].passwordChangedByUser).toBe(true);
    expect(afterSelfChangeRes.body.data[0].hasInitialPassword).toBe(false);
    expect(afterSelfChangeRes.body.data[0].initialPassword).toBe('');
  });

  test('4. API danh sách học sinh cho Tab Tài khoản Phụ huynh chạy mượt với limit=100 (không còn lỗi 400 phân trang)', async () => {
    const res = await request(app)
      .get('/api/students')
      .query({ status: 'enrolled', limit: 100, page: 1, sortBy: 'fullName', sortOrder: 'asc' })
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(200);

    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeGreaterThanOrEqual(1);
  });
});
