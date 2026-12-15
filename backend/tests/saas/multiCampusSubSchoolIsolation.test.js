/**
 * Bộ kiểm thử tích hợp Kiến trúc Đa Phân hiệu (`Campus-as-a-Sub-School`) & Phân biệt Người gửi Nhắn tin / Thông báo:
 * 1. Chỉ SuperAdmin được Tạo / Xóa phân hiệu & cấu hình Hạn mức riêng từng phân hiệu (`maxClassrooms`, `maxStudents`, `maxStaff`).
 * 2. Admin Tổng (Cơ sở chính) bổ nhiệm / tạo nhanh `Admin Phân hiệu` + `Phó phụ trách Phân hiệu` ngay trên `/api/system/campuses/:code`.
 * 3. Cách ly 100% dữ liệu giữa `PH-NAM` và `PH-BAC` (Lớp học, Học sinh, Nhân sự, Tài khoản, Điểm danh, Bếp chốt ngày độc lập, Kế toán, Thông báo) + cưỡng chế Hạn mức riêng từng phân hiệu.
 * 4. Quyền đặc thù Cơ sở chính (`CS-CHINH`): Điều chuyển học sinh liên phân hiệu & Khóa kỳ kế toán toàn trường (chặn `403` đối với tài khoản Phân hiệu).
 * 5. Nhắn tin 1-1 (`isMine`, `lastMessageByMe`) & Thông báo nội bộ (`isMine`, `senderRoleLabel`, `campusLabel`).
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';

jest.setTimeout(120000);

const request = require('supertest');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const assembleSaasApp = require('../../src/saas/assembleSaasApp');
const { generatePlatformAdminToken } = require('../../src/saas/utils/saasJwt');
const { getWorkDate } = require('../../src/utils/dateHelpers');
const PlatformAdmin = require('../../src/models/zone1_system/PlatformAdmin');
const Tenant = require('../../src/models/zone1_system/Tenant');
const Menu = require('../../src/models/zone5_nutrition/Menu');

const ALL_MODULES = [
  'students',
  'classrooms',
  'attendance',
  'daily_care',
  'pickups',
  'nutrition',
  'guard',
  'timekeeping',
  'hr',
  'accounts',
  'payroll',
  'finance',
  'procurement',
  'assets',
  'reports',
  'chat',
  'notifications',
  'feedback'
];

describe('Multi-Campus Sub-School Architecture, Per-Campus Quotas & Chat/Notice Sender Identity', () => {
  let mongoServer;
  let app;
  let superToken;
  let tenantId;
  const schoolCode = 'TRG-MULTICAMPUS';
  const tokens = {};
  const ids = {
    campuses: {},
    classes: {},
    students: {},
    users: {}
  };

  const login = async (username, password) => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ schoolCode, username, password });
    return res;
  };

  beforeAll(async () => {
    mongoServer = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
      instanceOpts: [{ launchTimeout: 60000 }]
    });
    await mongoose.connect(mongoServer.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });

    const superAdmin = await PlatformAdmin.create({
      username: 'sa_multicampus_test',
      passwordHash: await bcrypt.hash('SuperAdmin@2026!', 10),
      totpSecret: 'JBSWY3DPEHPK3PXP',
      role: 'platform_lead',
      status: 'active'
    });
    superToken = generatePlatformAdminToken(superAdmin);

    const createSchoolRes = await request(app)
      .post('/api/multi-school/schools')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: schoolCode,
        name: 'Trường Mầm non Đa Phân hiệu Kindexa',
        contactPhone: '02438889999',
        contactEmail: 'hq@multicampus.edu.vn',
        address: 'Số 1 Trụ Sở Chính, Cầu Giấy',
        representativeName: 'Nguyễn Hiệu Trưởng Tổng',
        subscriptionPlan: 'enterprise',
        enabledModules: ALL_MODULES,
        quotas: {
          maxCampuses: 4,
          maxStudents: 50,
          maxStaff: 30
        },
        adminUsername: 'admin_tong',
        adminPassword: 'SchoolAdmin@2026',
        adminFullName: 'Admin Tổng Cơ Sở Chính',
        adminEmail: 'admin_tong@multicampus.edu.vn'
      });

    expect(createSchoolRes.status).toBe(201);
    tenantId = createSchoolRes.body.data.school._id;

    const hqLogin = await login('admin_tong', 'SchoolAdmin@2026');
    expect(hqLogin.status).toBe(200);
    expect(hqLogin.body.user.campusScope).toBe('all');
    expect(hqLogin.body.user.campusContext.isBranchLocked).toBe(false);
    tokens.hqAdmin = hqLogin.body.token;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  test('1. Chỉ SuperAdmin được tạo/xóa Phân hiệu & đặt Hạn mức riêng từng phân hiệu (Lớp / HS / NS)', async () => {
    // Admin Tổng tự gọi POST /api/system/campuses -> bị chặn cứng 403
    const blockedCreate = await request(app)
      .post('/api/system/campuses')
      .set('Authorization', `Bearer ${tokens.hqAdmin}`)
      .send({ code: 'PH-NAM', name: 'Phân hiệu Nam' });
    expect(blockedCreate.status).toBe(403);
    expect(blockedCreate.body.code).toBe('SUPERADMIN_ONLY_CAMPUS_PROVISIONING');

    // SuperAdmin tạo Phân hiệu Nam (giới hạn 2 lớp, 2 học sinh, 5 nhân sự)
    const createNamRes = await request(app)
      .post(`/api/multi-school/schools/${tenantId}/campuses`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: 'PH-NAM',
        name: 'Phân hiệu Nam',
        address: '88 Nguyễn Tuân',
        phone: '02439991111',
        maxClassrooms: 2,
        maxStudents: 2,
        maxStaff: 5
      });
    expect(createNamRes.status).toBe(201);
    ids.campuses.nam = createNamRes.body.campus._id;

    // SuperAdmin tạo Phân hiệu Bắc (giới hạn 2 lớp, 5 học sinh, 5 nhân sự)
    const createBacRes = await request(app)
      .post(`/api/multi-school/schools/${tenantId}/campuses`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: 'PH-BAC',
        name: 'Phân hiệu Bắc',
        address: '120 Phạm Văn Đồng',
        phone: '02439992222',
        maxClassrooms: 2,
        maxStudents: 5,
        maxStaff: 5
      });
    expect(createBacRes.status).toBe(201);
    ids.campuses.bac = createBacRes.body.campus._id;

    // Tổng hạn mức HS các phân hiệu vượt quá trần toàn trường (50 HS) -> chặn 422
    const exceedSumRes = await request(app)
      .put(`/api/multi-school/schools/${tenantId}/campuses/${ids.campuses.bac}`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        name: 'Phân hiệu Bắc',
        maxClassrooms: 2,
        maxStudents: 49, // 2 + 49 = 51 > 50
        maxStaff: 5
      });
    expect(exceedSumRes.status).toBe(422);
    expect(exceedSumRes.body.code).toBe('CAMPUS_QUOTA_SUM_EXCEEDED');

    // SuperAdmin tạo rồi xóa 1 phân hiệu trống PH-TEMP; Admin trường thử xóa bị chặn 403
    const createTempRes = await request(app)
      .post(`/api/multi-school/schools/${tenantId}/campuses`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ code: 'PH-TEMP', name: 'Phân hiệu Tạm' });
    expect(createTempRes.status).toBe(201);
    const tempCampusId = createTempRes.body.campus._id;

    const blockedDeleteBySchoolAdmin = await request(app)
      .delete('/api/system/campuses/PH-TEMP')
      .set('Authorization', `Bearer ${tokens.hqAdmin}`);
    expect(blockedDeleteBySchoolAdmin.status).toBe(403);
    expect(blockedDeleteBySchoolAdmin.body.code).toBe('SUPERADMIN_ONLY_CAMPUS_PROVISIONING');

    const deleteBySuperAdmin = await request(app)
      .delete(`/api/multi-school/schools/${tenantId}/campuses/${tempCampusId}`)
      .set('Authorization', `Bearer ${superToken}`);
    expect(deleteBySuperAdmin.status).toBe(200);
  });

  test('2. Admin Tổng bổ nhiệm / tạo nhanh Admin Phân hiệu & Phó phụ trách riêng cho từng phân hiệu', async () => {
    const assignNamRes = await request(app)
      .put('/api/system/campuses/PH-NAM')
      .set('Authorization', `Bearer ${tokens.hqAdmin}`)
      .send({
        name: 'Phân hiệu Nam',
        address: '88 Nguyễn Tuân, Thanh Xuân',
        phone: '02439991111',
        newCampusAdmin: {
          fullName: 'Trần Quản Trị Nam',
          username: 'adph_nam',
          password: 'MatKhau@2026',
          phone: '0911000111',
          email: 'adph_nam@multicampus.edu.vn'
        },
        newVicePrincipal: {
          fullName: 'Lê Phó Phụ Trách Nam',
          username: 'pht_nam',
          password: 'MatKhau@2026',
          phone: '0911000112',
          email: 'pht_nam@multicampus.edu.vn'
        }
      });
    expect(assignNamRes.status).toBe(200);

    const assignBacRes = await request(app)
      .put('/api/system/campuses/PH-BAC')
      .set('Authorization', `Bearer ${tokens.hqAdmin}`)
      .send({
        name: 'Phân hiệu Bắc',
        address: '120 Phạm Văn Đồng, Bắc Từ Liêm',
        phone: '02439992222',
        newCampusAdmin: {
          fullName: 'Phạm Quản Trị Bắc',
          username: 'adph_bac',
          password: 'MatKhau@2026',
          phone: '0912000111',
          email: 'adph_bac@multicampus.edu.vn'
        },
        newVicePrincipal: {
          fullName: 'Hoàng Phó Phụ Trách Bắc',
          username: 'pht_bac',
          password: 'MatKhau@2026',
          phone: '0912000112',
          email: 'pht_bac@multicampus.edu.vn'
        }
      });
    expect(assignBacRes.status).toBe(200);

    // Đăng nhập kiểm tra ngữ cảnh khóa phân hiệu (`isBranchLocked = true`)
    for (const [key, uname, expectedCode] of [
      ['adphNam', 'adph_nam', 'PH-NAM'],
      ['phtNam', 'pht_nam', 'PH-NAM'],
      ['adphBac', 'adph_bac', 'PH-BAC'],
      ['phtBac', 'pht_bac', 'PH-BAC']
    ]) {
      const res = await login(uname, 'MatKhau@2026');
      expect(res.status).toBe(200);
      expect(res.body.user.campusScope).toBe('campus');
      expect(res.body.user.campusContext).toMatchObject({
        isBranchLocked: true,
        campusCode: expectedCode
      });
      tokens[key] = res.body.token;
      ids.users[key] = res.body.user._id;
    }

    // Admin Phân hiệu Nam xem /api/system/campuses -> chỉ thấy duy nhất PH-NAM
    const namCampusesRes = await request(app)
      .get('/api/system/campuses')
      .set('Authorization', `Bearer ${tokens.adphNam}`);
    expect(namCampusesRes.status).toBe(200);
    expect(namCampusesRes.body.data.campuses).toHaveLength(1);
    expect(namCampusesRes.body.data.campuses[0].code).toBe('PH-NAM');

    // Admin Phân hiệu Nam thử sửa cài đặt hệ thống toàn trường -> chặn 403
    const blockedSchoolSettings = await request(app)
      .put('/api/system/school-info')
      .set('Authorization', `Bearer ${tokens.adphNam}`)
      .send({ schoolSettings: { hotline: '0999888777' } });
    expect(blockedSchoolSettings.status).toBe(403);
  });

  test('3. Cách ly tuyệt đối Lớp học, Học sinh, Nhân sự, Điểm danh, Bếp chốt ngày & Kế toán giữa PH-NAM và PH-BAC', async () => {
    // 3.1 Admin PH-NAM tạo Lớp NAM-M1, Giáo viên gv_nam, Bếp bep_nam, Kế toán kt_nam
    const clsNamRes = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.adphNam}`)
      .send({
        name: 'NAM-M1',
        fullName: 'Lớp Mầm 1 Phân hiệu Nam',
        campus: 'Phân hiệu Bắc', // Cố tình gửi sai sang Bắc -> hệ thống phải chặn 403
        ageGroup: '3-4',
        maxSize: 25,
        schoolYear: '2026-2027'
      });
    expect(clsNamRes.status).toBe(403);

    const clsNamOk = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.adphNam}`)
      .send({
        name: 'NAM-M1',
        fullName: 'Lớp Mầm 1 Phân hiệu Nam',
        campus: 'Phân hiệu Nam',
        ageGroup: '3-4',
        maxSize: 25,
        schoolYear: '2026-2027'
      });
    expect(clsNamOk.status).toBe(201);
    ids.classes.nam1 = clsNamOk.body.data._id;

    // Admin PH-NAM cố tình tạo Hiệu trưởng toàn trường -> bị chặn 403
    const blockedCreatePrincipal = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokens.adphNam}`)
      .send({
        username: 'ht_gia_mao',
        password: 'MatKhau@2026',
        role: 'principal',
        position: 'principal',
        profile: { fullName: 'Hiệu Trưởng Giả', phone: '0933111222' }
      });
    expect(blockedCreatePrincipal.status).toBe(403);

    // Tạo Giáo viên, Bếp trưởng, Kế toán cho PH-NAM
    for (const [key, uname, role, position, phone] of [
      ['gvNam', 'gv_nam', 'teacher', 'teacher', '0931000001'],
      ['bepNam', 'bep_nam', 'chef', 'head_chef', '0931000002'],
      ['ktNam', 'kt_nam', 'accountant', 'accountant', '0931000003']
    ]) {
      const uRes = await request(app)
        .post('/api/system/accounts')
        .set('Authorization', `Bearer ${tokens.adphNam}`)
        .send({
          username: uname,
          password: 'MatKhau@2026',
          role,
          position,
          campus: 'Phân hiệu Nam',
          profile: { fullName: `Nhân sự ${uname}`, phone }
        });
      expect(uRes.status).toBe(201);
      const lRes = await login(uname, 'MatKhau@2026');
      expect(lRes.status).toBe(200);
      tokens[key] = lRes.body.token;
      ids.users[key] = lRes.body.user._id;
    }

    // Phân công gv_nam làm GVCN lớp NAM-M1
    const assignGvNam = await request(app)
      .patch(`/api/classrooms/${ids.classes.nam1}/homeroom-teacher`)
      .set('Authorization', `Bearer ${tokens.adphNam}`)
      .send({ teacherId: ids.users.gvNam });
    expect(assignGvNam.status).toBe(200);

    // 3.2 Admin PH-BAC tạo Lớp BAC-M1 & Giáo viên gv_bac
    const clsBacOk = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.adphBac}`)
      .send({
        name: 'BAC-M1',
        fullName: 'Lớp Mầm 1 Phân hiệu Bắc',
        campus: 'Phân hiệu Bắc',
        ageGroup: '3-4',
        maxSize: 25,
        schoolYear: '2026-2027'
      });
    expect(clsBacOk.status).toBe(201);
    ids.classes.bac1 = clsBacOk.body.data._id;

    const gvBacCreate = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokens.adphBac}`)
      .send({
        username: 'gv_bac',
        password: 'MatKhau@2026',
        role: 'teacher',
        position: 'teacher',
        campus: 'Phân hiệu Bắc',
        profile: { fullName: 'Cô Giáo Bắc', phone: '0932000001' }
      });
    expect(gvBacCreate.status).toBe(201);
    const gvBacLogin = await login('gv_bac', 'MatKhau@2026');
    tokens.gvBac = gvBacLogin.body.token;

    // 3.3 Tiếp nhận học sinh tại PH-NAM & kiểm tra Hạn mức riêng phân hiệu (`maxStudents = 2`)
    const hsNam1 = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokens.adphNam}`)
      .send({
        fullName: 'Bé Nam Một',
        birthDate: '2022-05-10',
        gender: 'male',
        classroomId: ids.classes.nam1,
        parents: [{ fullName: 'Mẹ Bé Nam 1', phone: '0988777001', relation: 'Mẹ' }],
        guardianConsentConfirmed: true
      });
    expect(hsNam1.status).toBe(201);
    ids.students.nam1 = hsNam1.body.data._id;

    const hsNam2 = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokens.adphNam}`)
      .send({
        fullName: 'Bé Nam Hai',
        birthDate: '2022-06-12',
        gender: 'female',
        classroomId: ids.classes.nam1,
        parents: [{ fullName: 'Mẹ Bé Nam 2', phone: '0988777002', relation: 'Mẹ' }],
        guardianConsentConfirmed: true
      });
    expect(hsNam2.status).toBe(201);
    ids.students.nam2 = hsNam2.body.data._id;

    // Bé thứ 3 tại PH-NAM vượt hạn mức riêng phân hiệu (2 HS) dù trần trường là 50 HS -> chặn 403/409!
    const hsNam3Blocked = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokens.adphNam}`)
      .send({
        fullName: 'Bé Nam Ba Vượt Trần',
        birthDate: '2022-07-15',
        gender: 'male',
        classroomId: ids.classes.nam1,
        parents: [{ fullName: 'Mẹ Bé Nam 3', phone: '0988777003', relation: 'Mẹ' }],
        guardianConsentConfirmed: true
      });
    expect([403, 409]).toContain(hsNam3Blocked.status);
    expect(hsNam3Blocked.body.code).toBe('CAMPUS_STUDENT_QUOTA_EXCEEDED');

    // Trong khi đó PH-BAC vẫn tiếp nhận học sinh bình thường vì hạn mức PH-BAC độc lập!
    const hsBac1 = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokens.adphBac}`)
      .send({
        fullName: 'Bé Bắc Một',
        birthDate: '2022-04-20',
        gender: 'female',
        classroomId: ids.classes.bac1,
        parents: [{ fullName: 'Mẹ Bé Bắc 1', phone: '0988666001', relation: 'Mẹ' }],
        guardianConsentConfirmed: true
      });
    expect(hsBac1.status).toBe(201);
    ids.students.bac1 = hsBac1.body.data._id;

    // 3.4 Kiểm chứng cách ly đọc/ghi giữa PH-NAM và PH-BAC
    const namClassList = await request(app)
      .get('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.adphNam}`);
    expect(namClassList.status).toBe(200);
    expect(namClassList.body.data.map((c) => c.name)).toEqual(['NAM-M1']);

    const namStudentList = await request(app)
      .get('/api/students')
      .set('Authorization', `Bearer ${tokens.phtNam}`);
    expect(namStudentList.status).toBe(200);
    expect(namStudentList.body.data.map((s) => s.fullName).sort()).toEqual(['Bé Nam Hai', 'Bé Nam Một']);

    const namHrList = await request(app)
      .get('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.adphNam}`);
    expect(namHrList.status).toBe(200);
    expect(namHrList.body.data.every((e) => e.campusCode === 'PH-NAM')).toBe(true);

    // Admin PH-NAM cố đọc chi tiết học sinh của PH-BAC -> bị chặn 403/404
    const crossReadStudent = await request(app)
      .get(`/api/students/${ids.students.bac1}`)
      .set('Authorization', `Bearer ${tokens.adphNam}`);
    expect([403, 404]).toContain(crossReadStudent.status);

    // 3.5 Điểm danh & Chốt ngày Bếp độc lập theo từng Phân hiệu!
    const today = getWorkDate();
    const todayUtc = new Date(`${today}T00:00:00.000Z`);
    const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][todayUtc.getUTCDay()];
    await Menu.create({
      tenantId,
      classroomId: ids.classes.nam1,
      className: 'NAM-M1',
      campusCode: 'PH-NAM',
      campus: 'Phân hiệu Nam',
      menuScope: 'campus_wide',
      weekNumber: 1,
      startDate: new Date(todayUtc.getTime() - 2 * 86400000),
      endDate: new Date(todayUtc.getTime() + 4 * 86400000),
      status: 'published',
      days: [{ dayOfWeek: weekday }]
    });

    const markNamRes = await request(app)
      .post('/api/attendance/bulk')
      .set('Authorization', `Bearer ${tokens.gvNam}`)
      .send({
        classroomId: ids.classes.nam1,
        date: today,
        records: [{ studentId: ids.students.nam1, status: 'present' }]
      });
    expect([200, 201]).toContain(markNamRes.status);

    const closeKitchenNam = await request(app)
      .post('/api/nutrition/servings/reconciliation/close')
      .set('Authorization', `Bearer ${tokens.bepNam}`)
      .send({
        date: today,
        leftoverCookedCount: 0,
        disposedCookedCount: 0,
        note: 'Chốt sổ bếp Phân hiệu Nam đầy đủ và chính xác cuối ngày'
      });
    expect([200, 201]).toContain(closeKitchenNam.status);

    // Sau khi Bếp PH-NAM chốt ngày: sửa điểm danh lớp NAM-M1 bị khóa 409, nhưng lớp BAC-M1 (PH-BAC) vẫn điểm danh bình thường!
    const lockedNamAttend = await request(app)
      .post('/api/attendance/bulk')
      .set('Authorization', `Bearer ${tokens.gvNam}`)
      .send({
        classroomId: ids.classes.nam1,
        date: today,
        records: [{ studentId: ids.students.nam2, status: 'present' }]
      });
    expect(lockedNamAttend.status).toBe(409);

    const openBacAttend = await request(app)
      .post('/api/attendance/bulk')
      .set('Authorization', `Bearer ${tokens.adphBac}`)
      .send({
        classroomId: ids.classes.bac1,
        date: today,
        records: [{ studentId: ids.students.bac1, status: 'present' }]
      });
    expect([200, 201]).toContain(openBacAttend.status);
  });

  test('4. Đặc quyền Cơ sở chính (CS-CHINH): Xem hợp nhất, Điều chuyển liên phân hiệu & Khóa kỳ kế toán', async () => {
    // Admin Tổng xem toàn bộ 3 học sinh của cả 2 phân hiệu & lọc riêng từng phân hiệu
    const allStudentsHq = await request(app)
      .get('/api/students')
      .set('Authorization', `Bearer ${tokens.hqAdmin}`);
    expect(allStudentsHq.status).toBe(200);
    expect(allStudentsHq.body.data).toHaveLength(3);

    const filterBacHq = await request(app)
      .get('/api/students')
      .query({ campus: 'Phân hiệu Bắc' })
      .set('Authorization', `Bearer ${tokens.hqAdmin}`);
    expect(filterBacHq.status).toBe(200);
    expect(filterBacHq.body.data).toHaveLength(1);
    expect(filterBacHq.body.data[0].fullName).toBe('Bé Bắc Một');

    // Admin PH-NAM thử chuyển Bé Nam Hai sang lớp BAC-M1 (liên phân hiệu) -> bị chặn 403
    const blockedCrossTransfer = await request(app)
      .post(`/api/students/${ids.students.nam2}/transfer`)
      .set('Authorization', `Bearer ${tokens.adphNam}`)
      .set('Idempotency-Key', 'transfer-cross-blocked-0001')
      .send({
        toClassroomId: ids.classes.bac1,
        reason: 'Thử chuyển trái phép liên cơ sở'
      });
    expect(blockedCrossTransfer.status).toBe(403);

    // Admin Tổng (Cơ sở chính) thực hiện điều chuyển Bé Nam Hai từ NAM-M1 sang BAC-M1 -> Thành công 200!
    const hqCrossTransfer = await request(app)
      .post(`/api/students/${ids.students.nam2}/transfer`)
      .set('Authorization', `Bearer ${tokens.hqAdmin}`)
      .set('Idempotency-Key', 'transfer-cross-hq-allowed-0002')
      .send({
        toClassroomId: ids.classes.bac1,
        reason: 'Gia đình chuyển nhà sang khu Bắc Từ Liêm'
      });
    expect(hqCrossTransfer.status).toBe(200);

    // Kế toán Phân hiệu Nam (`kt_nam`) thử Khóa kỳ kế toán toàn trường -> bị chặn 403!
    const currentMonth = getWorkDate().slice(0, 7);
    const blockedPeriodClose = await request(app)
      .post(`/api/finance/accounting-period/${currentMonth}/close`)
      .set('Authorization', `Bearer ${tokens.ktNam}`)
      .send({ reason: 'Kế toán phân hiệu thử khóa sổ toàn trường' });
    expect(blockedPeriodClose.status).toBe(403);
  });

  test('5. Nhắn tin 1-1 (isMine, lastMessageByMe) & Thông báo nội bộ theo Phân hiệu / Người gửi', async () => {
    // 5.1 Phụ huynh của Bé Nam Một (`0988777001` / `12345678`) đăng nhập nhắn tin với Cô giáo `gv_nam`
    const parentLogin = await login('0988777001', '12345678');
    expect(parentLogin.status).toBe(200);
    const parentToken = parentLogin.body.token;

    const openConvRes = await request(app)
      .post('/api/chat/conversations')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        studentId: ids.students.nam1,
        userId: ids.users.gvNam
      });
    expect([200, 201]).toContain(openConvRes.status);
    const convId = openConvRes.body.data._id;

    // Phụ huynh gửi tin 1, Cô giáo gửi tin 2
    const msg1Res = await request(app)
      .post(`/api/chat/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ body: 'Cô ơi hôm nay bé ăn ngoan không ạ?' });
    expect(msg1Res.status).toBe(201);
    expect(msg1Res.body.data.isMine).toBe(true);

    const msg2Res = await request(app)
      .post(`/api/chat/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${tokens.gvNam}`)
      .send({ body: 'Dạ hôm nay con ăn hết suất và ngủ ngoan mẹ nhé!' });
    expect(msg2Res.status).toBe(201);
    expect(msg2Res.body.data.isMine).toBe(true);

    // Phụ huynh tải tin nhắn: tin 1 `isMine: true`, tin 2 `isMine: false`; danh sách hội thoại `lastMessageByMe: false`
    const parentMsgs = await request(app)
      .get(`/api/chat/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(parentMsgs.status).toBe(200);
    expect(parentMsgs.body.data.map((m) => m.isMine)).toEqual([true, false]);

    const parentConvs = await request(app)
      .get('/api/chat/conversations')
      .set('Authorization', `Bearer ${parentToken}`);
    expect(parentConvs.status).toBe(200);
    expect(parentConvs.body.data[0].lastMessageByMe).toBe(false);

    // Cô giáo tải danh sách hội thoại: `lastMessageByMe: true`
    const teacherConvs = await request(app)
      .get('/api/chat/conversations')
      .set('Authorization', `Bearer ${tokens.gvNam}`);
    expect(teacherConvs.status).toBe(200);
    expect(teacherConvs.body.data[0].lastMessageByMe).toBe(true);

    // 5.2 Admin PH-NAM phát Thông báo nội bộ -> chỉ nhân sự PH-NAM thấy, nhân sự PH-BAC không thấy, rõ cờ `isMine`
    const postNoticeNam = await request(app)
      .post('/api/hr/internal/announcements')
      .set('Authorization', `Bearer ${tokens.adphNam}`)
      .send({
        category: 'general',
        title: 'Họp giao ban chiều Thứ Sáu tại Phân hiệu Nam',
        message: 'Mời toàn bộ giáo viên và bếp Phân hiệu Nam họp lúc 16h45.',
        requestId: 'req-notice-nam-001',
        roles: ['teacher', 'chef']
      });
    expect([200, 201]).toContain(postNoticeNam.status);
    expect(postNoticeNam.body.data.announcement).toMatchObject({
      isMine: true,
      campusCode: 'PH-NAM',
      campusLabel: 'Phân hiệu Nam'
    });

    const gvNamNotices = await request(app)
      .get('/api/hr/internal/my-announcements')
      .set('Authorization', `Bearer ${tokens.gvNam}`);
    expect(gvNamNotices.status).toBe(200);
    expect(gvNamNotices.body.data).toHaveLength(1);
    expect(gvNamNotices.body.data[0]).toMatchObject({
      title: 'Họp giao ban chiều Thứ Sáu tại Phân hiệu Nam',
      isMine: false,
      senderName: 'Trần Quản Trị Nam',
      campusLabel: 'Phân hiệu Nam'
    });

    const gvBacNotices = await request(app)
      .get('/api/hr/internal/my-announcements')
      .set('Authorization', `Bearer ${tokens.gvBac}`);
    expect(gvBacNotices.status).toBe(200);
    expect(gvBacNotices.body.data).toHaveLength(0);
  });
});

