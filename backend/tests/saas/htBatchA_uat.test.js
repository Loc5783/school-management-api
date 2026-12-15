'use strict';

/**
 * @fileoverview Bộ kiểm thử UAT chuyên sâu cho vai trò Hiệu trưởng (`ht_minhtam`, role `principal`) — Lô A:
 * - HT-05: Duyệt Đơn xin nghỉ Học sinh khi học sinh đã điểm danh Có mặt (`present`) hoặc Đi muộn (`late`)
 *          -> Chặn ghi đè an toàn (HTTP 409) và hiển thị ngày xung đột chuẩn `dd/mm/yyyy` (không lộ `YYYY-MM-DD`).
 * - HT-09: Quản lý Lớp học (`/classrooms`)
 *          -> Chặn lưu trữ/xóa lớp `MAM-01` đang có 3 học sinh theo học (HTTP 409, thông báo tiếng Việt rõ ràng);
 *          -> Hiệu trưởng tạo lớp trống `TEST-01` (0 học sinh) và lưu trữ/xóa thành công (HTTP 200).
 * - HT-11: Duyệt Yêu cầu Sửa Hồ sơ Học sinh (`/students` & `/student-profile-change-requests`)
 *          -> Phụ huynh (`ph_baongoc`) gửi yêu cầu đổi địa chỉ của bé `Trần Bảo Ngọc`;
 *          -> Hiệu trưởng (`ht_minhtam`) xem danh sách chờ duyệt, phê duyệt -> Hồ sơ gốc `Student` tự động cập nhật
 *             địa chỉ mới, lưu vết `reviewedBy` + `AuditLog`, và gửi `Notification` tới Phụ huynh.
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.PLATFORM_JWT_SECRET = 'platform-test-secret-long-enough-for-superadmin-12345';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(180000);

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');

const assembleSaasApp = require('../../src/saas/assembleSaasApp');
const PlatformAdmin = require('../../src/models/zone1_system/PlatformAdmin');
const Notification = require('../../src/models/zone1_system/Notification');
const AuditLog = require('../../src/models/zone1_system/AuditLog');
const Classroom = require('../../src/models/zone3_school/Classroom');
const Student = require('../../src/models/zone3_school/Student');
const StudentAttendance = require('../../src/models/zone3_school/StudentAttendance');
const StudentLeaveRequest = require('../../src/models/zone3_school/StudentLeaveRequest');
const StudentProfileChangeRequest = require('../../src/models/zone3_school/StudentProfileChangeRequest');
const { generatePlatformAdminToken } = require('../../src/saas/utils/saasJwt');
const {
  DEFAULT_SCHOOL_TIMEZONE,
  getWorkDate,
  addWorkDays,
  createDateTime
} = require('../../src/utils/dateHelpers');

const SCHOOL_CODE = 'TRG-HOAMI-A';
const OLD_ADDRESS = 'Số 12 Nguyễn Phong Sắc, Phường Dịch Vọng, Cầu Giấy, Hà Nội';
const NEW_ADDRESS = 'Số 88 Trần Thái Tông, Phường Dịch Vọng Hậu, Cầu Giấy, Hà Nội';

/**
 * Tìm ngày làm việc trong tuần (Thứ Hai -> Thứ Sáu) kể từ ngày hiện tại trở đi.
 * Giúp kịch bản HT-05 ("hôm nay học sinh đã điểm danh và có đơn xin nghỉ trùng ngày hôm nay")
 * luôn chạy ổn định kể cả khi máy CI/dev chạy test vào Thứ Bảy hoặc Chủ Nhật.
 */
const resolveCurrentOrNextWeekday = (baseWorkDate) => {
  let candidate = baseWorkDate;
  for (let i = 0; i < 7; i += 1) {
    const dow = new Date(`${candidate}T00:00:00Z`).getUTCDay();
    if (dow >= 1 && dow <= 5) return candidate;
    candidate = addWorkDays(candidate, 1);
  }
  return candidate;
};

const formatExpectedDdMmYyyy = (workDateYmd) => {
  const [yyyy, mm, dd] = String(workDateYmd).split('-');
  return `${dd}/${mm}/${yyyy}`;
};

/**
 * Tạm thời cố định `new Date()` và `Date.now()` về một thời điểm ngày học trong tuần (Thứ Hai–Thứ Sáu)
 * trong phạm vi hàm bất đồng bộ `fn`, giữ nguyên 100% các bộ đếm thời gian thật (timers/microtasks)
 * để MongoMemoryReplSet và Supertest không bao giờ bị treo.
 */
const withSchoolWeekdayClock = async (fixedInstant, fn) => {
  const RealDate = global.Date;
  const fixedMs = fixedInstant.getTime();

  class MockDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) {
        super(fixedMs);
      } else {
        super(...args);
      }
    }

    static now() {
      return fixedMs;
    }
  }

  global.Date = MockDate;
  try {
    return await fn();
  } finally {
    global.Date = RealDate;
  }
};

describe('UAT Hiệu trưởng (ht_minhtam - principal): HT-05, HT-09, HT-11', () => {
  let mongoServer;
  let app;
  let pinnedWorkDate;
  let pinnedInstant;
  let expectedViDate;

  const tokens = {};
  const users = {};
  let mam01ClassId;
  let studentBaoNgocId;
  let studentMinhKhoiId;
  let studentGiaHanId;

  const login = async (username, password) => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username, password, schoolCode: SCHOOL_CODE });
    expect(res.status).toBe(200);
    return res.body;
  };

  beforeAll(async () => {
    const realToday = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
    pinnedWorkDate = resolveCurrentOrNextWeekday(realToday);
    pinnedInstant = createDateTime(pinnedWorkDate, '08:15', DEFAULT_SCHOOL_TIMEZONE);
    expectedViDate = formatExpectedDdMmYyyy(pinnedWorkDate);

    mongoServer = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' }
    });
    await mongoose.connect(mongoServer.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });

    // Bước 1: Tạo SuperAdmin & khởi tạo Trường Mầm non Họa Mi (Tenant + Campus mặc định)
    const superAdmin = await PlatformAdmin.create({
      username: 'superadmin_ht_batch_a',
      passwordHash: await bcrypt.hash('SuperAdmin@2026Strong!', 4),
      totpSecret: 'JBSWY3DPEHPK3PXP',
      role: 'platform_lead',
      status: 'active'
    });

    const schoolRes = await request(app)
      .post('/api/multi-school/schools')
      .set('Authorization', `Bearer ${generatePlatformAdminToken(superAdmin)}`)
      .send({
        code: SCHOOL_CODE,
        name: 'Trường Mầm non Họa Mi',
        address: 'Cầu Giấy, Hà Nội',
        contactPhone: '02438886868',
        contactEmail: 'vp@hoami-a.edu.vn',
        representativeName: 'Nguyễn Thị Minh Tâm',
        maxCampuses: 3,
        maxStudents: 300,
        maxEmployees: 80,
        adminUsername: 'admin_hoami',
        adminPassword: 'SchoolAdmin@2026',
        adminFullName: 'Quản trị Họa Mi',
        adminEmail: 'admin@hoami-a.edu.vn'
      });
    expect(schoolRes.status).toBe(201);

    const adminLogin = await login('admin_hoami', 'SchoolAdmin@2026');
    tokens.admin = adminLogin.token;

    // Super Admin tạo thêm 1 Phân hiệu để xác thực đầy đủ bối cảnh Tenant + Campus
    const createdSchoolId = schoolRes.body.data?.school?._id;
    const campusRes = await request(app)
      .post(`/api/multi-school/schools/${createdSchoolId}/campuses`)
      .set('Authorization', `Bearer ${generatePlatformAdminToken(superAdmin)}`)
      .send({
        code: 'CS-CAUGIAY',
        name: 'Cơ sở Cầu Giấy',
        address: 'Số 10 Cầu Giấy, Hà Nội'
      });
    expect([200, 201]).toContain(campusRes.status);

    // Bước 2: Tạo tài khoản Hiệu trưởng `ht_minhtam` (role `principal`)
    const htRes = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        employeeCode: 'NV001',
        fullName: 'Nguyễn Thị Minh Tâm',
        position: 'principal',
        phone: '0901111111',
        email: 'minhtam@hoami-a.edu.vn',
        idCard: '001185001234',
        salaryConfig: { baseSalary: 18000000 },
        createAccount: true,
        accountUsername: 'ht_minhtam',
        accountPassword: 'MatKhau@2026',
        accountRole: 'principal'
      });
    expect(htRes.status).toBe(201);

    const principalLogin = await login('ht_minhtam', 'MatKhau@2026');
    tokens.principal = principalLogin.token;
    users.principal = principalLogin.user;
    expect(users.principal.role).toBe('principal');

    // Bước 3: Hiệu trưởng tạo lớp `MAM-01` và tiếp nhận 3 học sinh đang theo học (trong đó có bé Trần Bảo Ngọc)
    const mam01Res = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.principal}`)
      .send({
        name: 'MAM-01',
        fullName: 'Lớp Mầm 01',
        ageGroup: '3-4',
        maxSize: 25,
        schoolYear: '2026-2027'
      });
    expect(mam01Res.status).toBe(201);
    mam01ClassId = mam01Res.body.data._id;

    const stu1Res = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokens.principal}`)
      .send({
        fullName: 'Trần Bảo Ngọc',
        birthDate: '2022-05-15',
        gender: 'female',
        address: OLD_ADDRESS,
        classroomId: mam01ClassId,
        parents: [
          {
            fullName: 'Trần Quốc Bảo',
            phone: '0988222111',
            relationship: 'father',
            isPrimary: true
          }
        ]
      });
    expect(stu1Res.status).toBe(201);
    studentBaoNgocId = stu1Res.body.data._id;

    const stu2Res = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokens.principal}`)
      .send({
        fullName: 'Trần Minh Khôi',
        birthDate: '2022-08-20',
        gender: 'male',
        address: OLD_ADDRESS,
        classroomId: mam01ClassId
      });
    expect(stu2Res.status).toBe(201);
    studentMinhKhoiId = stu2Res.body.data._id;

    const stu3Res = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokens.principal}`)
      .send({
        fullName: 'Lê Gia Hân',
        birthDate: '2022-11-02',
        gender: 'female',
        address: 'Số 5 Duy Tân, Cầu Giấy, Hà Nội',
        classroomId: mam01ClassId
      });
    expect(stu3Res.status).toBe(201);
    studentGiaHanId = stu3Res.body.data._id;

    // Bước 4: Cấp tài khoản Phụ huynh `ph_baongoc` (role `parent`) liên kết bé Trần Bảo Ngọc & Trần Minh Khôi
    const parentAccRes = await request(app)
      .post('/api/system/parents')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        username: 'ph_baongoc',
        password: 'MatKhau@2026',
        profile: {
          fullName: 'Trần Quốc Bảo',
          phone: '0988999888',
          email: 'ph.baongoc@gmail.com'
        },
        studentIds: [studentBaoNgocId, studentMinhKhoiId]
      });
    expect(parentAccRes.status).toBe(201);

    const parentLogin = await login('ph_baongoc', 'MatKhau@2026');
    tokens.parent = parentLogin.token;
    users.parent = parentLogin.user;
    expect(users.parent.role).toBe('parent');
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  // =========================================================================
  // 1. HT-05 — Duyệt Đơn xin nghỉ Học sinh (/attendance) [Validation, P1]
  // =========================================================================
  describe('HT-05: Chặn duyệt đơn xin nghỉ trùng ngày học sinh đã điểm danh Có mặt (present) hoặc Đi muộn (late)', () => {
    test('HT-05.1: Học sinh đã điểm danh Có mặt (present) hôm nay -> Hiệu trưởng bấm Phê duyệt bị chặn 409 kèm ngày dd/mm/yyyy (không lộ YYYY-MM-DD)', async () => {
      await withSchoolWeekdayClock(pinnedInstant, async () => {
        const principalToken = (await login('ht_minhtam', 'MatKhau@2026')).token;
        const parentToken = (await login('ph_baongoc', 'MatKhau@2026')).token;

        // 1. Ghi nhận điểm danh Có mặt (present) trong ngày hôm nay cho bé Trần Bảo Ngọc
        const checkinRes = await request(app)
          .post('/api/attendance')
          .set('Authorization', `Bearer ${principalToken}`)
          .send({
            studentId: studentBaoNgocId,
            status: 'present',
            note: 'Bé đến lớp đúng giờ sáng nay'
          });
        expect(checkinRes.status).toBe(201);
        expect(checkinRes.body.data.status).toBe('present');
        expect(checkinRes.body.data.attendanceDateKey).toBe(pinnedWorkDate);

        // 2. Phụ huynh có đơn xin nghỉ trạng thái pending trùng ngày hôm nay
        const leaveRes = await request(app)
          .post('/api/attendance/leave-requests')
          .set('Authorization', `Bearer ${parentToken}`)
          .send({
            studentId: studentBaoNgocId,
            startDate: pinnedWorkDate,
            endDate: pinnedWorkDate,
            reason: 'Gia đình gửi nhầm đơn xin nghỉ sau khi ông nội đã đưa bé tới lớp'
          });
        expect(leaveRes.status).toBe(201);
        expect(leaveRes.body.data.status).toBe('pending');
        const leaveId = leaveRes.body.data._id;

        // 3. Hiệu trưởng (ht_minhtam) bấm Phê duyệt -> Hệ thống PHẢI chặn HTTP 409
        const approveRes = await request(app)
          .patch(`/api/attendance/leave-requests/${leaveId}/review`)
          .set('Authorization', `Bearer ${principalToken}`)
          .send({ decision: 'approved' });

        expect(approveRes.status).toBe(409);
        expect(approveRes.body.success).toBe(false);
        // Ngày xung đột bắt buộc theo định dạng dd/mm/yyyy và tuyệt đối không chứa YYYY-MM-DD thô
        expect(approveRes.body.message).toContain(expectedViDate);
        expect(approveRes.body.message).toMatch(/\b\d{2}\/\d{2}\/\d{4}\b/);
        expect(approveRes.body.message).not.toContain(pinnedWorkDate);
        expect(approveRes.body.message).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/);

        // 4. Đảm bảo an toàn dữ liệu: không ghi đè bản ghi điểm danh present, đơn nghỉ giữ nguyên pending
        const [attAfter, leaveAfter] = await Promise.all([
          StudentAttendance.findById(checkinRes.body.data._id).lean(),
          StudentLeaveRequest.findById(leaveId).lean()
        ]);
        expect(attAfter.status).toBe('present');
        expect(leaveAfter.status).toBe('pending');
      });
    });

    test('HT-05.2: Học sinh đã điểm danh Đi muộn (late) hôm nay -> Hiệu trưởng bấm Phê duyệt bị chặn 409 kèm ngày dd/mm/yyyy (không lộ YYYY-MM-DD)', async () => {
      await withSchoolWeekdayClock(pinnedInstant, async () => {
        const principalToken = (await login('ht_minhtam', 'MatKhau@2026')).token;
        const parentToken = (await login('ph_baongoc', 'MatKhau@2026')).token;

        // 1. Ghi nhận điểm danh Đi muộn (late) trong ngày hôm nay cho bé Trần Minh Khôi
        const checkinLateRes = await request(app)
          .post('/api/attendance')
          .set('Authorization', `Bearer ${principalToken}`)
          .send({
            studentId: studentMinhKhoiId,
            status: 'late',
            note: 'Bé đến lớp lúc 08:25 do mưa lớn'
          });
        expect(checkinLateRes.status).toBe(201);
        expect(checkinLateRes.body.data.status).toBe('late');

        // 2. Phụ huynh có đơn xin nghỉ pending trùng ngày hôm nay
        const leaveRes = await request(app)
          .post('/api/attendance/leave-requests')
          .set('Authorization', `Bearer ${parentToken}`)
          .send({
            studentId: studentMinhKhoiId,
            startDate: pinnedWorkDate,
            endDate: pinnedWorkDate,
            reason: 'Mẹ tưởng bố xin nghỉ cả ngày cho bé nhưng bố đưa bé đi học muộn'
          });
        expect(leaveRes.status).toBe(201);
        const leaveId = leaveRes.body.data._id;

        // 3. Hiệu trưởng (ht_minhtam) bấm Phê duyệt -> Hệ thống PHẢI chặn HTTP 409
        const approveRes = await request(app)
          .patch(`/api/attendance/leave-requests/${leaveId}/review`)
          .set('Authorization', `Bearer ${principalToken}`)
          .send({ decision: 'approved' });

        expect(approveRes.status).toBe(409);
        expect(approveRes.body.success).toBe(false);
        expect(approveRes.body.message).toContain(expectedViDate);
        expect(approveRes.body.message).toMatch(/\b\d{2}\/\d{2}\/\d{4}\b/);
        expect(approveRes.body.message).not.toContain(pinnedWorkDate);
        expect(approveRes.body.message).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/);

        // 4. Đảm bảo không ghi đè bản ghi late và đơn vẫn pending
        const [attAfter, leaveAfter] = await Promise.all([
          StudentAttendance.findById(checkinLateRes.body.data._id).lean(),
          StudentLeaveRequest.findById(leaveId).lean()
        ]);
        expect(attAfter.status).toBe('late');
        expect(leaveAfter.status).toBe('pending');
      });
    });
  });

  // =========================================================================
  // 2. HT-09 — Quản lý Lớp học (/classrooms) [Happy Path, P2]
  // =========================================================================
  describe('HT-09: Quản lý Lớp học — Chặn lưu trữ lớp đang có học sinh (MAM-01) và cho phép tạo + lưu trữ lớp trống (TEST-01)', () => {
    test('HT-09.1: Lớp MAM-01 đang có 3 học sinh theo học -> Hiệu trưởng thử Lưu trữ / Xóa bị chặn 409 kèm thông báo tiếng Việt rõ ràng', async () => {
      // Kiểm tra lớp MAM-01 hiện có đúng 3 học sinh đang theo học
      const detailBefore = await request(app)
        .get(`/api/classrooms/${mam01ClassId}`)
        .set('Authorization', `Bearer ${tokens.principal}`);
      expect(detailBefore.status).toBe(200);
      expect(detailBefore.body.data.name).toBe('MAM-01');
      expect(detailBefore.body.data.statistics.currentStudents).toBe(3);

      // Hiệu trưởng thử Lưu trữ / Xóa lớp MAM-01
      const deleteMam01Res = await request(app)
        .delete(`/api/classrooms/${mam01ClassId}`)
        .set('Authorization', `Bearer ${tokens.principal}`);

      expect(deleteMam01Res.status).toBe(409);
      expect(deleteMam01Res.body.success).toBe(false);
      expect(deleteMam01Res.body.message).toMatch(/Không thể lưu trữ lớp còn học sinh đang theo học/i);

      // Lớp MAM-01 vẫn active và đủ 3 học sinh
      const mam01Doc = await Classroom.findById(mam01ClassId).lean();
      expect(mam01Doc.status).toBe('active');
      const activeStudentCount = await Student.countDocuments({
        classroomId: mam01ClassId,
        status: 'enrolled'
      });
      expect(activeStudentCount).toBe(3);
      expect(studentGiaHanId).toBeTruthy();
    });

    test('HT-09.2: Hiệu trưởng tạo lớp trống TEST-01 (0 học sinh) và thực hiện Lưu trữ / Xóa thành công', async () => {
      // 1. Hiệu trưởng tạo lớp trống TEST-01
      const createTestClassRes = await request(app)
        .post('/api/classrooms')
        .set('Authorization', `Bearer ${tokens.principal}`)
        .send({
          name: 'TEST-01',
          fullName: 'Lớp Kiểm Thử Trống 01',
          ageGroup: '4-5',
          maxSize: 20,
          schoolYear: '2026-2027'
        });

      expect(createTestClassRes.status).toBe(201);
      expect(createTestClassRes.body.success).toBe(true);
      const test01Id = createTestClassRes.body.data._id;
      expect(createTestClassRes.body.data.name).toBe('TEST-01');
      expect(createTestClassRes.body.data.status).toBe('active');
      expect(createTestClassRes.body.data.statistics.currentStudents).toBe(0);

      // 2. Hiệu trưởng Lưu trữ / Xóa lớp trống TEST-01
      const archiveTest01Res = await request(app)
        .delete(`/api/classrooms/${test01Id}`)
        .set('Authorization', `Bearer ${tokens.principal}`);

      expect(archiveTest01Res.status).toBe(200);
      expect(archiveTest01Res.body.success).toBe(true);
      expect(archiveTest01Res.body.message).toContain('Đã lưu trữ lớp học');
      expect(archiveTest01Res.body.data.status).toBe('archived');

      // 3. Xác nhận danh sách lớp active không còn TEST-01, còn includeArchived=true có TEST-01 trạng thái archived
      const activeListRes = await request(app)
        .get('/api/classrooms')
        .set('Authorization', `Bearer ${tokens.principal}`);
      expect(activeListRes.status).toBe(200);
      expect(activeListRes.body.data.some((c) => c.name === 'TEST-01')).toBe(false);

      const allListRes = await request(app)
        .get('/api/classrooms?includeArchived=true')
        .set('Authorization', `Bearer ${tokens.principal}`);
      expect(allListRes.status).toBe(200);
      const archivedTest01 = allListRes.body.data.find((c) => String(c._id) === String(test01Id));
      expect(archivedTest01).toBeTruthy();
      expect(archivedTest01.status).toBe('archived');
    });
  });

  // =========================================================================
  // 3. HT-11 — Duyệt Yêu cầu Sửa Hồ sơ Học sinh (/students) [Happy Path, P2]
  // =========================================================================
  describe('HT-11: Hiệu trưởng duyệt yêu cầu đổi địa chỉ của bé Trần Bảo Ngọc -> tự động cập nhật hồ sơ gốc, lưu vết AuditLog & thông báo Phụ huynh', () => {
    test('HT-11.1 & HT-11.2: Phụ huynh gửi yêu cầu đổi địa chỉ -> Hiệu trưởng xem danh sách, phê duyệt -> cập nhật Student, ghi reviewedBy + AuditLog, gửi Notification cho Phụ huynh', async () => {
      // 1. Xác nhận địa chỉ gốc của bé Trần Bảo Ngọc trước khi gửi yêu cầu
      const beforeStuRes = await request(app)
        .get(`/api/students/${studentBaoNgocId}`)
        .set('Authorization', `Bearer ${tokens.principal}`);
      expect(beforeStuRes.status).toBe(200);
      expect(beforeStuRes.body.data.fullName).toBe('Trần Bảo Ngọc');
      expect(beforeStuRes.body.data.address).toBe(OLD_ADDRESS);

      // 2. Phụ huynh (ph_baongoc) gửi yêu cầu đổi địa chỉ của bé Trần Bảo Ngọc
      const createReqRes = await request(app)
        .post('/api/student-profile-change-requests')
        .set('Authorization', `Bearer ${tokens.parent}`)
        .send({
          studentId: studentBaoNgocId,
          changes: {
            address: NEW_ADDRESS
          }
        });
      expect(createReqRes.status).toBe(201);
      expect(createReqRes.body.success).toBe(true);
      expect(createReqRes.body.data.status).toBe('pending');
      expect(createReqRes.body.data.studentName).toBe('Trần Bảo Ngọc');
      expect(createReqRes.body.data.changes.address).toBe(NEW_ADDRESS);
      const changeReqId = createReqRes.body.data._id;

      // Hồ sơ gốc chưa được đổi khi chưa phê duyệt
      const pendingStuDoc = await Student.findById(studentBaoNgocId).lean();
      expect(pendingStuDoc.address).toBe(OLD_ADDRESS);

      // 3. Hiệu trưởng (ht_minhtam) mở danh sách yêu cầu thay đổi hồ sơ chờ duyệt
      const listPendingRes = await request(app)
        .get('/api/student-profile-change-requests?status=pending')
        .set('Authorization', `Bearer ${tokens.principal}`);
      expect(listPendingRes.status).toBe(200);
      expect(listPendingRes.body.success).toBe(true);
      const foundPending = listPendingRes.body.data.find((item) => String(item._id) === String(changeReqId));
      expect(foundPending).toBeTruthy();
      expect(foundPending.studentName).toBe('Trần Bảo Ngọc');
      expect(foundPending.changes).toEqual({ address: NEW_ADDRESS });
      // Đối chiếu Thông tin cũ vs Thông tin mới (HT-11)
      expect(foundPending.previousValues).toEqual({ address: OLD_ADDRESS });

      // 4. Hiệu trưởng bấm Phê duyệt
      const reviewNote = 'Đã đối chiếu thông tin cư trú mới của gia đình bé Trần Bảo Ngọc';
      const approveReqRes = await request(app)
        .patch(`/api/student-profile-change-requests/${changeReqId}/review`)
        .set('Authorization', `Bearer ${tokens.principal}`)
        .send({
          decision: 'approved',
          reviewNote
        });
      expect(approveReqRes.status).toBe(200);
      expect(approveReqRes.body.success).toBe(true);
      expect(approveReqRes.body.data.status).toBe('approved');

      // 5. Kiểm chứng Hồ sơ gốc (Student) tự động cập nhật địa chỉ mới
      const afterStuRes = await request(app)
        .get(`/api/students/${studentBaoNgocId}`)
        .set('Authorization', `Bearer ${tokens.principal}`);
      expect(afterStuRes.status).toBe(200);
      expect(afterStuRes.body.data.address).toBe(NEW_ADDRESS);

      const principalId = String(users.principal._id || users.principal.id);
      const parentId = String(users.parent._id || users.parent.id);

      const updatedStudentDoc = await Student.findById(studentBaoNgocId).lean();
      expect(updatedStudentDoc.address).toBe(NEW_ADDRESS);
      expect(String(updatedStudentDoc.updatedBy)).toBe(principalId);

      // 6. Kiểm chứng lưu vết người duyệt trên StudentProfileChangeRequest & AuditLog
      const reviewedReqDoc = await StudentProfileChangeRequest.findById(changeReqId).lean();
      expect(reviewedReqDoc.status).toBe('approved');
      expect(String(reviewedReqDoc.reviewedBy)).toBe(principalId);
      expect(reviewedReqDoc.reviewerName).toBe('Nguyễn Thị Minh Tâm');
      expect(reviewedReqDoc.reviewNote).toBe(reviewNote);
      expect(reviewedReqDoc.reviewedAt).toBeTruthy();

      const auditDoc = await AuditLog.findOne({
        action: 'STUDENT_PROFILE_CHANGE_APPROVED',
        targetType: 'StudentProfileChangeRequest',
        targetId: reviewedReqDoc._id
      }).lean();
      expect(auditDoc).toBeTruthy();
      expect(String(auditDoc.actorId)).toBe(principalId);
      expect(auditDoc.actorUsername).toBe('ht_minhtam');
      expect(auditDoc.before).toEqual({ status: 'pending' });
      expect(auditDoc.after).toEqual({ status: 'approved' });
      expect(auditDoc.reason).toBe(reviewNote);

      // 7. Kiểm chứng gửi Notification tới Phụ huynh (ph_baongoc)
      const parentNotif = await Notification.findOne({
        recipientId: parentId,
        'metadata.profileChangeRequestId': reviewedReqDoc._id
      }).lean();
      expect(parentNotif).toBeTruthy();
      expect(parentNotif.title).toBe('Yêu cầu cập nhật hồ sơ đã được duyệt');
      expect(parentNotif.message).toContain('Trần Bảo Ngọc');
      expect(String(parentNotif.createdBy)).toBe(principalId);
    });
  });
});
