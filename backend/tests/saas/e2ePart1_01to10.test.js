'use strict';

/**
 * @fileoverview Kiểm thử tích hợp End-to-End tuần tự (E2E-01 đến E2E-10) cho luồng Golive Production
 * trường Mầm non Họa Mi Kindexa (`TRG-HOAMI`).
 *
 * Bao phủ nối tiếp trên cùng một Tenant `TRG-HOAMI`:
 * - E2E-01: Super Admin khởi tạo trường `TRG-HOAMI` (Quota 3 phân hiệu, 300 HS, 80 nhân sự, bật đủ gói phân hệ).
 * - E2E-02: `admin_hoami` đăng nhập lần đầu, cấu hình thông số vận hành trường & mở rộng Phân hiệu Trung tâm + Phân hiệu Nam (2/3).
 * - E2E-03: Khởi tạo nhân sự kèm tài khoản (`hr_thuhuong`, `ht_minhtam`, `tpt_hoanglan`, `gv_thuha`, `bep_phuongthao`, `kt_haiyen`, `bv_vanhoa`),
 *           kiểm tra chốt chặn RBAC HR-05, Phiếu bàn giao tài khoản và đăng nhập bằng cả `username` lẫn `email`.
 * - E2E-04: `ht_minhtam` tạo lớp `MAM-01` (gán GVCN Trần Thu Hà) & `tpt_hoanglan` tạo lớp `CHOI-01` tại Phân hiệu Nam.
 * - E2E-05: Tiếp nhận 3 học sinh vào `MAM-01` (1 thêm tay + 2 Import Excel từ file mẫu), kiểm tra sĩ số `3/25`, hồ sơ dị ứng
 *           và cơ chế TỰ ĐỘNG tạo ngay 3 tài khoản Phụ huynh (`0988111222`, `0988333444`, `0988555666` / MK `12345678`).
 * - E2E-06: `bep_phuongthao` thêm NCC Hòa Phát (VSATTP `ATTP-2026-HN01`), nhân bản món chuẩn Quốc gia sang kho trường,
 *           lập thực đơn tuần 5 ngày và gửi trình duyệt (`pending_approval`).
 * - E2E-07: `ht_minhtam` đối chiếu Kcal & khay dị ứng riêng, phê duyệt & công bố (`published`) kèm ghi chú, đồng bộ thông báo.
 * - E2E-08: `bv_vanhoa` trực cổng sáng ghi nhận bé `Nguyễn Minh Khôi` vào cổng (tự liên thông điểm danh `MAM-01`) & nhận xe giao thực phẩm.
 * - E2E-09: `gv_thuha` mở bảng điểm danh `MAM-01` (thấy Minh Khôi đã có mặt từ cổng bảo vệ), chấm Bảo Ngọc có mặt, Gia Huy vắng có phép,
 *           chốt sĩ số báo Bếp sáng nay (`teacher_confirmed`, 2 suất = 0 suất thường hoặc tách đúng khay dị ứng).
 * - E2E-10: `bep_phuongthao` mở Bếp hôm nay: kiểm tra gộp dị ứng Tôm + Cua của Minh Khôi thành 1 nhóm Giáp xác duy nhất,
 *           nghiệm thu lô nguyên liệu đầu vào, ghi nhận nấu & giao `2` suất về `MAM-01`, lưu mẫu 24h (`4°C`, >=100g / >=150ml) & Kiểm thực 3 bước.
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.PLATFORM_JWT_SECRET = 'platform-test-secret-long-enough-for-superadmin-12345';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(180000);

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const ExcelJS = require('exceljs');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');

const assembleSaasApp = require('../../src/saas/assembleSaasApp');
const PlatformAdmin = require('../../src/models/zone1_system/PlatformAdmin');
const Tenant = require('../../src/models/zone1_system/Tenant');
const User = require('../../src/models/zone1_system/User');
const Notification = require('../../src/models/zone1_system/Notification');
const Classroom = require('../../src/models/zone3_school/Classroom');
const Student = require('../../src/models/zone3_school/Student');
const StudentAttendance = require('../../src/models/zone3_school/StudentAttendance');
const IngredientMaster = require('../../src/models/zone5_nutrition/IngredientMaster');
const Dish = require('../../src/models/zone5_nutrition/Dish');
const Menu = require('../../src/models/zone5_nutrition/Menu');
const FoodSample = require('../../src/models/zone5_nutrition/FoodSample');
const FoodInspection = require('../../src/models/zone5_nutrition/FoodInspection');
const { generatePlatformAdminToken } = require('../../src/saas/utils/saasJwt');
const { ALL_ENABLED_MODULES } = require('../../src/services/superAdminControlService');
const { ensurePlatformNutritionLibrarySeeded } = require('../../src/services/platformNutritionLibraryService');
const { getWorkDate, addWorkDays } = require('../../src/utils/dateHelpers');

/**
 * Cố định đồng hồ hệ thống vào sáng Thứ Sáu `2026-12-11 07:25:00+07:00` (trước mốc khóa hủy ăn 08:00),
 * đồng thời giữ nguyên toàn bộ bộ hẹn giờ thực (`setTimeout`, `setInterval`, `setImmediate`, `nextTick`)
 * để MongoMemoryReplSet, Mongoose Transaction và Supertest vận hành ổn định không phụ thuộc ngày chạy test cuối tuần.
 */
const FIXED_SCHOOL_MORNING_ISO = '2026-12-11T07:25:00+07:00';

/**
 * Tính ngày Thứ Hai đầu tuần của ngày làm việc hiện tại (`YYYY-MM-DD`).
 *
 * @param {string} workDate Ngày làm việc định dạng `YYYY-MM-DD`
 * @returns {string} Ngày Thứ Hai đầu tuần (`YYYY-MM-DD`)
 */
const resolveMondayOfWeek = (workDate) => {
  const [y, m, d] = workDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  return addWorkDays(workDate, diffToMonday);
};

describe('Golive Production E2E-01 -> E2E-10: Trường Mầm non Họa Mi Kindexa (TRG-HOAMI)', () => {
  let mongoServer;
  let app;
  let superToken;

  const schoolCode = 'TRG-HOAMI';
  let tenantId;
  let workDate;
  let weekMonday;

  // Ngữ cảnh dùng chung xuyên suốt 10 kịch bản tuần tự
  const tokens = {};
  const users = {};
  const employees = {};
  const classrooms = {};
  const students = {};
  const nutritionCtx = {};

  /**
   * Đăng nhập tài khoản trường bằng username hoặc email.
   */
  const loginSchoolUser = async (identifier, password, explicitSchoolCode = schoolCode) => {
    const payload = { username: identifier, password };
    if (explicitSchoolCode) {
      payload.schoolCode = explicitSchoolCode;
    }
    return request(app).post('/api/auth/login').send(payload);
  };

  beforeAll(async () => {
    jest.useFakeTimers({
      doNotFake: [
        'nextTick',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
        'performance',
        'queueMicrotask',
        'hrtime'
      ]
    });
    jest.setSystemTime(new Date(FIXED_SCHOOL_MORNING_ISO));

    workDate = getWorkDate();
    weekMonday = resolveMondayOfWeek(workDate);

    mongoServer = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' }
    });
    await mongoose.connect(mongoServer.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });

    const superAdmin = await PlatformAdmin.create({
      username: 'superadmin_golive_hoami',
      passwordHash: await bcrypt.hash('SuperAdmin@2026Strong!', 10),
      totpSecret: 'JBSWY3DPEHPK3PXP',
      role: 'platform_lead',
      status: 'active'
    });
    superToken = generatePlatformAdminToken(superAdmin);
  });

  afterAll(async () => {
    jest.useRealTimers();
    await mongoose.disconnect();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  test('E2E-01 (/multi-school - Super Admin): Khởi tạo trường TRG-HOAMI với Quota 3 phân hiệu, 300 học sinh, 80 nhân sự và đủ gói phân hệ', async () => {
    const createRes = await request(app)
      .post('/api/multi-school/schools')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: schoolCode,
        name: 'Trường Mầm non Họa Mi Kindexa',
        address: 'Số 18 Hoàng Đạo Thúy, Cầu Giấy, Hà Nội',
        contactEmail: 'vanphong@hoamikindexa.edu.vn',
        contactPhone: '02438886868',
        subscriptionPlan: 'enterprise',
        enabledModules: ALL_ENABLED_MODULES,
        quotas: {
          maxCampuses: 3,
          maxStudents: 300,
          maxStaff: 80
        },
        adminUsername: 'admin_hoami',
        adminPassword: 'SchoolAdmin@2026',
        adminFullName: 'Nguyễn Quản Trị Họa Mi',
        adminEmail: 'admin_hoami@hoamikindexa.edu.vn',
        adminPhone: '0912345678'
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.success).toBe(true);

    const createdSchool = createRes.body.data?.school;
    const createdAdmin = createRes.body.data?.adminAccount;
    expect(createdSchool).toBeTruthy();
    expect(createdSchool.code).toBe('TRG-HOAMI');
    expect(createdSchool.name).toBe('Trường Mầm non Họa Mi Kindexa');
    expect(createdSchool.status).toBe('active');
    expect(createdSchool.quotas).toMatchObject({
      maxCampuses: 3,
      maxStudents: 300,
      maxStaff: 80
    });
    expect(createdSchool.enabledModules).toEqual(expect.arrayContaining(ALL_ENABLED_MODULES));
    expect(createdAdmin?.username).toBe('admin_hoami');

    tenantId = createdSchool._id;

    // Đối chiếu trực tiếp bản ghi Tenant trong DB: phân hiệu gốc CS-CHINH tự động được tạo sẵn
    const tenantDoc = await Tenant.findById(tenantId).lean();
    expect(tenantDoc.status).toBe('active');
    expect(tenantDoc.quotas.maxCampuses).toBe(3);
    expect(tenantDoc.quotas.maxStudents).toBe(300);
    expect(tenantDoc.quotas.maxStaff).toBe(80);
    expect(tenantDoc.campuses).toHaveLength(1);
    expect(tenantDoc.campuses[0].code).toBe('CS-CHINH');
  });

  test('E2E-02 (/campuses - admin_hoami): Đăng nhập lần đầu, cấu hình thông số vận hành và thiết lập 2/3 phân hiệu hoạt động', async () => {
    // Bước 1: Đăng nhập admin_hoami lần đầu
    const loginRes = await loginSchoolUser('admin_hoami', 'SchoolAdmin@2026');
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.token).toBeTruthy();
    expect(loginRes.body.user?.username).toBe('admin_hoami');
    expect(loginRes.body.user?.role).toBe('admin');
    // Kiểm tra thực tế: hệ thống không chặn bắt buộc mustChangePassword ở lần đăng nhập đầu
    expect(loginRes.body.user?.mustChangePassword).toBeUndefined();

    tokens.admin = loginRes.body.token;
    users.admin = loginRes.body.user;

    // Bước 2: Cập nhật thông số vận hành trường (Hotline, Giờ đón 07:00, Giờ trả 16:30, Khóa hủy ăn 08:00)
    const infoRes = await request(app)
      .put('/api/system/school-info')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        schoolSettings: {
          hotline: '024 3888 6868',
          standardCheckInTime: '07:00',
          standardCheckOutTime: '16:30',
          mealCancelCutoffTime: '08:00'
        }
      });
    expect(infoRes.status).toBe(200);
    expect(infoRes.body.data?.schoolSettings).toMatchObject({
      hotline: '024 3888 6868',
      standardCheckInTime: '07:00',
      standardCheckOutTime: '16:30',
      mealCancelCutoffTime: '08:00'
    });

    // Bước 3: Đổi tên CS-CHINH thành "Phân hiệu Trung tâm"
    const renameRes = await request(app)
      .put('/api/system/campuses/CS-CHINH')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        name: 'Phân hiệu Trung tâm',
        address: 'Số 18 Hoàng Đạo Thúy, Cầu Giấy, Hà Nội',
        phone: '024 3888 6868'
      });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.data?.name).toBe('Phân hiệu Trung tâm');

    // Bước 4: Admin trường bị chặn tạo Phân hiệu mới (403); Super Admin cấp thêm "Phân hiệu Nam" (PH-NAM)
    const blockedBySchoolAdmin = await request(app)
      .post('/api/system/campuses')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ code: 'PH-NAM', name: 'Phân hiệu Nam' });
    expect(blockedBySchoolAdmin.status).toBe(403);
    expect(blockedBySchoolAdmin.body.code).toBe('SUPERADMIN_ONLY_CAMPUS_PROVISIONING');

    const addCampusRes = await request(app)
      .post(`/api/multi-school/schools/${tenantId}/campuses`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: 'PH-NAM',
        name: 'Phân hiệu Nam',
        address: '88 Nguyễn Tuân',
        phone: '024 3999 8686'
      });
    expect(addCampusRes.status).toBe(201);
    expect(addCampusRes.body.campus).toMatchObject({
      code: 'PH-NAM',
      name: 'Phân hiệu Nam',
      address: '88 Nguyễn Tuân',
      phone: '024 3999 8686',
      isActive: true
    });

    // Bước 5: Kiểm tra danh sách phân hiệu hiển thị 2/3 phân hiệu hoạt động (dữ liệu nguồn của CampusFilterBar & /campuses)
    const listCampusesRes = await request(app)
      .get('/api/system/campuses')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(listCampusesRes.status).toBe(200);
    expect(listCampusesRes.body.data?.school?.quotas?.maxCampuses).toBe(3);
    const activeCampuses = (listCampusesRes.body.data?.campuses || []).filter((c) => c.isActive !== false);
    expect(activeCampuses).toHaveLength(2);
    expect(activeCampuses.map((c) => c.name)).toEqual(['Phân hiệu Trung tâm', 'Phân hiệu Nam']);
  });

  test('E2E-03 (/accounts, /hr, /employees - admin_hoami -> hr_thuhuong): Tạo nhân sự kèm tài khoản, kiểm tra RBAC Hiệu trưởng, Phiếu bàn giao & đăng nhập bằng cả username lẫn email', async () => {
    // Bước 1: admin_hoami tạo hồ sơ + tài khoản HR (hr_thuhuong / MatKhau@2026, mã NV003)
    const createHrRes = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        employeeCode: 'NV003',
        fullName: 'Phạm Thu Hương',
        position: 'hr',
        campus: 'Phân hiệu Trung tâm',
        phone: '0903000003',
        email: 'hr_thuhuong@hoamikindexa.edu.vn',
        idCard: '001190000003',
        salaryConfig: { baseSalary: 14000000 },
        createAccount: true,
        accountUsername: 'hr_thuhuong',
        accountPassword: 'MatKhau@2026',
        accountRole: 'hr'
      });
    expect(createHrRes.status).toBe(201);
    expect(createHrRes.body.data?.employeeCode).toBe('NV003');
    expect(createHrRes.body.data?.userId).toBeTruthy();
    employees.hr = createHrRes.body.data;

    // Bước 2: Đăng nhập hr_thuhuong
    const hrLoginRes = await loginSchoolUser('hr_thuhuong', 'MatKhau@2026');
    expect(hrLoginRes.status).toBe(200);
    tokens.hr = hrLoginRes.body.token;
    users.hr = hrLoginRes.body.user;

    // Bước 3: Kiểm chứng quy tắc bảo mật HR-05: hr_thuhuong thử tạo Hiệu trưởng (ht_minhtam) -> Hệ thống chặn HTTP 403
    const hrTryCreatePrincipalRes = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({
        employeeCode: 'NV001',
        fullName: 'Nguyễn Thị Minh Tâm',
        position: 'principal',
        campus: 'Phân hiệu Trung tâm',
        phone: '0903000001',
        email: 'ht_minhtam@hoamikindexa.edu.vn',
        idCard: '001185000001',
        salaryConfig: { baseSalary: 25000000 },
        createAccount: true,
        accountUsername: 'ht_minhtam',
        accountPassword: 'MatKhau@2026',
        accountRole: 'principal'
      });
    expect(hrTryCreatePrincipalRes.status).toBe(403);
    expect(hrTryCreatePrincipalRes.body.message).toMatch(/Hiệu trưởng/i);

    // admin_hoami bổ nhiệm Hiệu trưởng ht_minhtam (NV001) đúng thẩm quyền thiết kế
    const adminCreatePrincipalRes = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        employeeCode: 'NV001',
        fullName: 'Nguyễn Thị Minh Tâm',
        position: 'principal',
        campus: 'Phân hiệu Trung tâm',
        phone: '0903000001',
        email: 'ht_minhtam@hoamikindexa.edu.vn',
        idCard: '001185000001',
        salaryConfig: { baseSalary: 25000000 },
        createAccount: true,
        accountUsername: 'ht_minhtam',
        accountPassword: 'MatKhau@2026',
        accountRole: 'principal'
      });
    expect(adminCreatePrincipalRes.status).toBe(201);
    employees.principal = adminCreatePrincipalRes.body.data;

    // Bước 4: hr_thuhuong tiếp tục tạo 5 nhân sự còn lại kèm tài khoản đăng nhập
    const hrStaffPayloads = [
      {
        key: 'supervisor',
        employeeCode: 'NV002',
        fullName: 'Hoàng Thị Lan',
        position: 'general_supervisor',
        campus: 'Phân hiệu Trung tâm',
        phone: '0903000002',
        email: 'tpt_hoanglan@hoamikindexa.edu.vn',
        idCard: '001188000002',
        salaryConfig: { baseSalary: 18000000 },
        accountUsername: 'tpt_hoanglan',
        accountRole: 'teacher'
      },
      {
        key: 'teacher',
        employeeCode: 'NV004',
        fullName: 'Trần Thu Hà',
        position: 'teacher',
        campus: 'Phân hiệu Trung tâm',
        phone: '0903000004',
        email: 'gv_thuha@hoamikindexa.edu.vn',
        idCard: '001195000004',
        salaryConfig: { baseSalary: 13000000 },
        accountUsername: 'gv_thuha',
        accountRole: 'teacher'
      },
      {
        key: 'chef',
        employeeCode: 'NV005',
        fullName: 'Đỗ Phương Thảo',
        position: 'head_chef',
        campus: 'Phân hiệu Trung tâm',
        phone: '0903000005',
        email: 'bep_phuongthao@hoamikindexa.edu.vn',
        idCard: '001192000005',
        salaryConfig: { baseSalary: 14500000 },
        accountUsername: 'bep_phuongthao',
        accountRole: 'chef'
      },
      {
        key: 'accountant',
        employeeCode: 'NV006',
        fullName: 'Vũ Hải Yến',
        position: 'chief_accountant',
        campus: 'Phân hiệu Trung tâm',
        phone: '0903000006',
        email: 'kt_haiyen@hoamikindexa.edu.vn',
        idCard: '001191000006',
        salaryConfig: { baseSalary: 16000000 },
        accountUsername: 'kt_haiyen',
        accountRole: 'accountant'
      },
      {
        key: 'guard',
        employeeCode: 'NV007',
        fullName: 'Lê Văn Hòa',
        position: 'security',
        campus: 'Phân hiệu Trung tâm',
        phone: '0903000007',
        email: 'bv_vanhoa@hoamikindexa.edu.vn',
        idCard: '001189000007',
        salaryConfig: { baseSalary: 9500000 },
        accountUsername: 'bv_vanhoa',
        accountRole: 'guard'
      }
    ];

    for (const item of hrStaffPayloads) {
      const { key, ...payload } = item;
      const res = await request(app)
        .post('/api/hr/employees')
        .set('Authorization', `Bearer ${tokens.hr}`)
        .send({
          ...payload,
          createAccount: true,
          accountPassword: 'MatKhau@2026'
        });
      expect(res.status).toBe(201);
      expect(res.body.data?.employeeCode).toBe(payload.employeeCode);
      expect(res.body.data?.userId).toBeTruthy();
      employees[key] = res.body.data;
    }

    // Bước 5: Kiểm tra tab "Phiếu bàn giao tài khoản" (GET /api/system/accounts/handover-slips)
    const adminSlipsRes = await request(app)
      .get('/api/system/accounts/handover-slips?group=staff&limit=50')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(adminSlipsRes.status).toBe(200);
    const adminSlipUsernames = (adminSlipsRes.body.data || []).map((s) => s.username);
    expect(adminSlipUsernames).toEqual(
      expect.arrayContaining([
        'ht_minhtam',
        'tpt_hoanglan',
        'hr_thuhuong',
        'gv_thuha',
        'bep_phuongthao',
        'kt_haiyen',
        'bv_vanhoa'
      ])
    );
    // Mỗi phiếu bàn giao nhân sự mới tạo đều giải mã được mật khẩu khởi tạo MatKhau@2026
    const createdStaffSlips = (adminSlipsRes.body.data || []).filter((s) => s.username !== 'admin_hoami');
    expect(createdStaffSlips).toHaveLength(7);
    createdStaffSlips.forEach((slip) => {
      expect(slip.hasInitialPassword).toBe(true);
      expect(slip.initialPassword).toBe('MatKhau@2026');
    });

    // Đối với HR: thấy đủ 6 phiếu nhân sự (ẩn phiếu Hiệu trưởng theo phân quyền bảo mật)
    const hrSlipsRes = await request(app)
      .get('/api/system/accounts/handover-slips?group=staff&limit=50')
      .set('Authorization', `Bearer ${tokens.hr}`);
    expect(hrSlipsRes.status).toBe(200);
    const hrSlipUsernames = (hrSlipsRes.body.data || []).map((s) => s.username);
    expect(hrSlipUsernames).not.toContain('ht_minhtam');
    expect(hrSlipUsernames).toEqual(
      expect.arrayContaining(['tpt_hoanglan', 'hr_thuhuong', 'gv_thuha', 'bep_phuongthao', 'kt_haiyen', 'bv_vanhoa'])
    );

    // Bước 6: Kiểm tra đăng nhập thành công bằng CẢ username LẪN email cho toàn bộ tài khoản nhân sự
    const loginTargets = [
      { key: 'principal', username: 'ht_minhtam', email: 'ht_minhtam@hoamikindexa.edu.vn' },
      { key: 'supervisor', username: 'tpt_hoanglan', email: 'tpt_hoanglan@hoamikindexa.edu.vn' },
      { key: 'teacher', username: 'gv_thuha', email: 'gv_thuha@hoamikindexa.edu.vn' },
      { key: 'chef', username: 'bep_phuongthao', email: 'bep_phuongthao@hoamikindexa.edu.vn' },
      { key: 'accountant', username: 'kt_haiyen', email: 'kt_haiyen@hoamikindexa.edu.vn' },
      { key: 'guard', username: 'bv_vanhoa', email: 'bv_vanhoa@hoamikindexa.edu.vn' }
    ];

    for (const target of loginTargets) {
      const byUsername = await loginSchoolUser(target.username, 'MatKhau@2026');
      expect(byUsername.status).toBe(200);
      expect(byUsername.body.user?.username).toBe(target.username);

      const byEmail = await loginSchoolUser(target.email, 'MatKhau@2026');
      expect(byEmail.status).toBe(200);
      expect(byEmail.body.user?.username).toBe(target.username);

      tokens[target.key] = byEmail.body.token;
      users[target.key] = byEmail.body.user;
    }
  });

  test('E2E-04 (/classrooms - ht_minhtam & tpt_hoanglan): Tạo lớp MAM-01 gán GVCN Trần Thu Hà & lớp CHOI-01 tại Phân hiệu Nam', async () => {
    // Bước 1: Hiệu trưởng ht_minhtam tạo lớp MAM-01 tại Phân hiệu Trung tâm
    const createMam01Res = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.principal}`)
      .send({
        name: 'MAM-01',
        fullName: 'Lớp Mẫu giáo Bé Mầm 1',
        ageGroup: '3-4',
        schoolYear: '2026-2027',
        maxSize: 25,
        campus: 'Phân hiệu Trung tâm',
        room: 'P.101 - Tầng 1'
      });
    expect(createMam01Res.status).toBe(201);
    expect(createMam01Res.body.data).toMatchObject({
      name: 'MAM-01',
      fullName: 'Lớp Mẫu giáo Bé Mầm 1',
      ageGroup: '3-4',
      maxSize: 25,
      campus: 'Phân hiệu Trung tâm'
    });
    classrooms.mam01 = createMam01Res.body.data;

    // Bước 2: Phân công cô Trần Thu Hà (gv_thuha) làm GVCN lớp MAM-01
    const assignHomeroomRes = await request(app)
      .put(`/api/classrooms/${classrooms.mam01._id}/homeroom-teacher`)
      .set('Authorization', `Bearer ${tokens.principal}`)
      .send({ teacherId: users.teacher._id });
    expect(assignHomeroomRes.status).toBe(200);
    expect(String(assignHomeroomRes.body.data?.homeroomTeacherId?._id || assignHomeroomRes.body.data?.homeroomTeacherId)).toBe(
      String(users.teacher._id)
    );

    // Làm mới token của gv_thuha sau khi assignmentVersion được nâng khi phân công lớp
    const refreshedTeacherLogin = await loginSchoolUser('gv_thuha', 'MatKhau@2026');
    expect(refreshedTeacherLogin.status).toBe(200);
    tokens.teacher = refreshedTeacherLogin.body.token;

    // Bước 3: Tổng phụ trách tpt_hoanglan tạo lớp CHOI-01 tại Phân hiệu Nam
    const createChoi01Res = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.supervisor}`)
      .send({
        name: 'CHOI-01',
        fullName: 'Lớp Mẫu giáo Nhỡ Chồi 1',
        ageGroup: '4-5',
        schoolYear: '2026-2027',
        maxSize: 28,
        campus: 'Phân hiệu Nam',
        room: 'P.201 - Nam'
      });
    expect(createChoi01Res.status).toBe(201);
    expect(createChoi01Res.body.data).toMatchObject({
      name: 'CHOI-01',
      ageGroup: '4-5',
      maxSize: 28,
      campus: 'Phân hiệu Nam'
    });
    classrooms.choi01 = createChoi01Res.body.data;
  });

  test('E2E-05 (/students): Thêm tay + Import Excel 3 học sinh vào MAM-01, kiểm tra sĩ số 3/25, dị ứng và TỰ ĐỘNG sinh ngay 3 tài khoản Phụ huynh', async () => {
    // Bước 1: Thêm tay bé Nguyễn Minh Khôi (dị ứng Tôm + Cua, SĐT mẹ 0988111222, tích đồng thuận phụ huynh)
    const manualRes = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokens.principal}`)
      .send({
        fullName: 'Nguyễn Minh Khôi',
        birthDate: '2023-04-15',
        gender: 'male',
        classroomId: classrooms.mam01._id,
        address: 'Cầu Giấy, Hà Nội',
        parents: [
          {
            fullName: 'Lê Thị Mai',
            relationship: 'mother',
            phone: '0988111222',
            isEmergencyContact: true
          }
        ],
        allergies: [
          { allergen: 'Tôm', severity: 'severe', notes: 'Nổi mề đay, khó thở nếu ăn tôm' },
          { allergen: 'Cua', severity: 'severe', notes: 'Dị ứng chéo nhóm giáp xác' }
        ],
        parentalConsent: {
          consented: true,
          consentMethod: 'paper_signed'
        }
      });
    expect(manualRes.status).toBe(201);
    students.minhKhoi = manualRes.body.data;
    expect(students.minhKhoi.allergies).toHaveLength(2);

    // Kiểm tra ngay tài khoản Phụ huynh SĐT 0988111222 đã tự động được sinh ngay khi thêm tay (mật khẩu mặc định 12345678)
    const parent1LoginImmediate = await loginSchoolUser('0988111222', '12345678');
    expect(parent1LoginImmediate.status).toBe(200);
    expect(parent1LoginImmediate.body.user?.role).toBe('parent');

    // Bước 2: Kiểm tra cả 2 đường dẫn tải Excel mẫu (/api/students/import-template & /api/students/excel/template) đều trả về file .xlsx HTTP 200
    const legacyTemplateRouteRes = await request(app)
      .get('/api/students/import-template')
      .set('Authorization', `Bearer ${tokens.principal}`);
    expect(legacyTemplateRouteRes.status).toBe(200);
    expect(legacyTemplateRouteRes.headers['content-type']).toMatch(/spreadsheetml\.sheet/);

    const templateRes = await request(app)
      .get('/api/students/excel/template')
      .set('Authorization', `Bearer ${tokens.principal}`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });
    expect(templateRes.status).toBe(200);
    expect(templateRes.headers['content-type']).toMatch(/spreadsheetml\.sheet/);

    // Bước 3: Mở chính file Excel mẫu vừa tải, điền 2 bé Trần Bảo Ngọc (0988333444, dị ứng Sữa bò) & Lê Gia Huy (0988555666)
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(templateRes.body);
    const sheet = workbook.getWorksheet('Danh sách học sinh') || workbook.worksheets[0];
    expect(sheet).toBeTruthy();

    // Ghi đè từ dòng 3 & dòng 4 (dòng 2 là dòng mẫu "Nguyễn Minh An" hệ thống tự động bỏ qua)
    const rowBaoNgoc = sheet.getRow(3);
    rowBaoNgoc.getCell(1).value = 'MAM-01'; // Lớp
    rowBaoNgoc.getCell(4).value = 'Trần Bảo Ngọc'; // Họ và tên (*)
    rowBaoNgoc.getCell(5).value = '20/06/2023'; // Ngày sinh (*)
    rowBaoNgoc.getCell(6).value = 'Nữ'; // Giới tính (*)
    rowBaoNgoc.getCell(8).value = 'Phạm Thu Trang'; // Họ tên phụ huynh 1
    rowBaoNgoc.getCell(9).value = '0988333444'; // Điện thoại phụ huynh 1
    rowBaoNgoc.getCell(11).value = 'Mẹ'; // Quan hệ PH 1
    rowBaoNgoc.getCell(16).value = 'Sữa bò'; // Dị ứng thực phẩm
    rowBaoNgoc.getCell(18).value = 'Thanh Xuân, Hà Nội'; // Địa chỉ
    rowBaoNgoc.commit();

    const rowGiaHuy = sheet.getRow(4);
    rowGiaHuy.getCell(1).value = 'MAM-01';
    rowGiaHuy.getCell(4).value = 'Lê Gia Huy';
    rowGiaHuy.getCell(5).value = '10/08/2023';
    rowGiaHuy.getCell(6).value = 'Nam';
    rowGiaHuy.getCell(8).value = 'Lê Quốc Khánh';
    rowGiaHuy.getCell(9).value = '0988555666';
    rowGiaHuy.getCell(11).value = 'Bố';
    rowGiaHuy.getCell(16).value = '';
    rowGiaHuy.getCell(18).value = 'Đống Đa, Hà Nội';
    rowGiaHuy.commit();

    const excelBuffer = Buffer.from(await workbook.xlsx.writeBuffer());

    // Bước 4: Gọi API Preview Excel -> Confirm Import vào lớp MAM-01
    const previewRes = await request(app)
      .post('/api/students/excel/preview')
      .set('Authorization', `Bearer ${tokens.principal}`)
      .field('classroomId', String(classrooms.mam01._id))
      .attach('file', excelBuffer, 'import_mam01_hoami.xlsx');
    expect(previewRes.status).toBe(200);
    const validRows = (previewRes.body.data?.rows || []).filter((r) => r.isValid);
    expect(validRows).toHaveLength(2);

    const confirmRes = await request(app)
      .post('/api/students/excel/confirm')
      .set('Authorization', `Bearer ${tokens.principal}`)
      .set('Idempotency-Key', `hoami-mam01-import-${crypto.randomUUID()}`)
      .send({
        classroomId: String(classrooms.mam01._id),
        students: validRows,
        parentalConsent: true
      });
    expect(confirmRes.status).toBe(201);
    expect(Array.isArray(confirmRes.body.data)).toBe(true);
    expect(confirmRes.body.data).toHaveLength(2);
    expect(confirmRes.body.parentSyncStats?.createdCount).toBe(2);

    // Bước 5: KIỂM TRA ĐẶC BIỆT:
    // 5a) Sĩ số lớp MAM-01 tăng chính xác lên 3/25
    const mam01Doc = await Classroom.findById(classrooms.mam01._id).lean();
    expect(mam01Doc.statistics.currentStudents).toBe(3);
    expect(mam01Doc.maxSize).toBe(25);

    // 5b) Hồ sơ dị ứng của Trần Bảo Ngọc ("Sữa bò") và Nguyễn Minh Khôi ("Tôm", "Cua") lưu chuẩn
    const mam01Students = await Student.find({ tenantId, classroomId: classrooms.mam01._id }).lean();
    expect(mam01Students).toHaveLength(3);
    students.baoNgoc = mam01Students.find((s) => s.fullName === 'Trần Bảo Ngọc');
    students.giaHuy = mam01Students.find((s) => s.fullName === 'Lê Gia Huy');
    expect(students.baoNgoc).toBeTruthy();
    expect(students.baoNgoc.allergies.map((a) => a.allergen)).toContain('Sữa bò');
    expect(students.giaHuy).toBeTruthy();
    expect(students.giaHuy.allergies).toHaveLength(0);

    // 5c) CẢ 3 tài khoản Phụ huynh (0988111222, 0988333444, 0988555666) đều TỰ ĐỘNG được tạo NGAY LẬP TỨC
    //     mà KHÔNG cần bấm đồng bộ thủ công, đăng nhập được ngay với mật khẩu mặc định 12345678!
    for (const phone of ['0988111222', '0988333444', '0988555666']) {
      const parentLogin = await loginSchoolUser(phone, '12345678');
      expect(parentLogin.status).toBe(200);
      expect(parentLogin.body.user?.username).toBe(phone);
      expect(parentLogin.body.user?.role).toBe('parent');
      tokens[`parent_${phone}`] = parentLogin.body.token;
      users[`parent_${phone}`] = parentLogin.body.user;
    }
  });

  test('E2E-06 (/nutrition - bep_phuongthao): Thêm NCC VSATTP xanh, nhân bản món chuẩn Quốc gia và lập Thực đơn tuần 5 ngày gửi trình duyệt', async () => {
    // Bước 1: Thêm NCC "Công ty Thực phẩm Sạch Hòa Phát" có GCN VSATTP ATTP-2026-HN01, hạn 31/12/2027
    const supplierRes = await request(app)
      .post('/api/nutrition/suppliers')
      .set('Authorization', `Bearer ${tokens.chef}`)
      .send({
        code: 'NCC-HOAPHAT',
        name: 'Công ty Thực phẩm Sạch Hòa Phát',
        contactPerson: 'Nguyễn Thành Đạt',
        phone: '02437778888',
        email: 'kinhdoanh@hoaphatfood.vn',
        address: 'KCN Phố Nối A, Hưng Yên',
        categories: ['meat', 'seafood', 'vegetable', 'dairy', 'dry_grain'],
        foodSafetyCert: {
          certNumber: 'ATTP-2026-HN01',
          issuedDate: '2026-01-01',
          expiryDate: '2027-12-31',
          issuedBy: 'Chi cục ATVSTP Hà Nội',
          isValid: true
        }
      });
    expect(supplierRes.status).toBe(201);
    nutritionCtx.supplier = supplierRes.body.data;
    expect(nutritionCtx.supplier.vsattpCompliance).toMatchObject({
      complianceStatus: 'valid',
      isEligibleForImport: true
    });

    // Bước 2: Khởi tạo Kho Dinh dưỡng Chuẩn Quốc gia / Bộ Y tế (tự động bị skip khi NODE_ENV='test' nếu không truyền force: true)
    //         và gọi GET /api/nutrition/dishes?scope=platform -> nhân bản 1 món sang kho riêng trường TRG-HOAMI
    await ensurePlatformNutritionLibrarySeeded({ force: true });
    const platformDishesRes = await request(app)
      .get('/api/nutrition/dishes?scope=platform')
      .set('Authorization', `Bearer ${tokens.chef}`);
    expect(platformDishesRes.status).toBe(200);
    const platformDishes = (platformDishesRes.body.data || []).filter((d) => d.isSystemTemplate === true);
    expect(platformDishes.length).toBeGreaterThan(0);

    const sourceSystemDish = platformDishes.find((d) => !(d.allergens || []).length) || platformDishes[0];
    const cloneRes = await request(app)
      .post(`/api/nutrition/dishes/${sourceSystemDish._id}/clone-to-school`)
      .set('Authorization', `Bearer ${tokens.chef}`)
      .send({
        name: `${sourceSystemDish.name} (Chuẩn Bếp Họa Mi)`
      });
    expect(cloneRes.status).toBe(201);
    expect(cloneRes.body.data?.isSystemTemplate).toBe(false);
    expect(String(cloneRes.body.data?.tenantId)).toBe(String(tenantId));
    expect(String(cloneRes.body.data?.sourceTemplateId)).toBe(String(sourceSystemDish._id));
    nutritionCtx.clonedDish = cloneRes.body.data;

    // Bước 3: Khởi tạo danh mục nguyên liệu chuẩn & bộ món ăn 4 bữa đủ định lượng để phục vụ cả Thực đơn tuần, Đi chợ (E2E-10) và Khay dị ứng riêng
    const ingGao = await IngredientMaster.create({
      tenantId,
      code: 'NL-GAO-TE-HOAMI',
      name: 'Gạo tẻ thơm ST25 Họa Mi',
      category: 'dry_grain',
      unit: 'g',
      caloriesPer100g: 345,
      proteinPer100g: 7.5,
      fatPer100g: 1.0,
      carbsPer100g: 76.0,
      allergens: [],
      status: 'active'
    });
    const ingThitHeo = await IngredientMaster.create({
      tenantId,
      code: 'NL-THIT-HEO-HOAMI',
      name: 'Thịt nạc thăn heo sạch Họa Mi',
      category: 'meat',
      unit: 'g',
      caloriesPer100g: 145,
      proteinPer100g: 21.0,
      fatPer100g: 6.5,
      carbsPer100g: 0,
      allergens: [],
      status: 'active'
    });
    const ingTom = await IngredientMaster.create({
      tenantId,
      code: 'NL-TOM-TUOI-HOAMI',
      name: 'Tôm sú tươi bóc nõn Họa Mi',
      category: 'seafood',
      unit: 'g',
      caloriesPer100g: 99,
      proteinPer100g: 20.5,
      fatPer100g: 1.2,
      carbsPer100g: 0.9,
      allergens: ['crustacean'],
      status: 'active'
    });
    const ingSua = await IngredientMaster.create({
      tenantId,
      code: 'NL-SUA-TUOI-HOAMI',
      name: 'Sữa tươi tiệt trùng học đường Họa Mi',
      category: 'dairy',
      unit: 'ml',
      caloriesPer100g: 65,
      proteinPer100g: 3.3,
      fatPer100g: 3.6,
      carbsPer100g: 4.8,
      allergens: ['milk'],
      status: 'active'
    });
    const ingBiDo = await IngredientMaster.create({
      tenantId,
      code: 'NL-BI-DO-HOAMI',
      name: 'Bí đỏ hồ lô tươi Họa Mi',
      category: 'vegetable',
      unit: 'g',
      caloriesPer100g: 40,
      proteinPer100g: 1.2,
      fatPer100g: 0.2,
      carbsPer100g: 9.0,
      allergens: [],
      status: 'active'
    });
    nutritionCtx.ingredients = { ingGao, ingThitHeo, ingTom, ingSua, ingBiDo };

    const createSchoolDish = async (payload) => {
      const res = await request(app)
        .post('/api/nutrition/dishes')
        .set('Authorization', `Bearer ${tokens.chef}`)
        .send(payload);
      expect(res.status).toBe(201);
      return res.body.data;
    };

    const dishChaoThit = await createSchoolDish({
      name: 'Cháo thịt nạc bí đỏ Họa Mi',
      category: 'main_course',
      servingSizeGram: 220,
      calories: 195,
      protein: 8.5,
      fat: 4.5,
      carbs: 29.0,
      allergens: [],
      nutritionSourceMode: 'manual',
      ingredients: [
        { ingredientId: ingGao._id, ingredientName: ingGao.name, quantity: 35, unit: 'g' },
        { ingredientId: ingThitHeo._id, ingredientName: ingThitHeo.name, quantity: 25, unit: 'g' },
        { ingredientId: ingBiDo._id, ingredientName: ingBiDo.name, quantity: 30, unit: 'g' }
      ]
    });

    const dishSuaSang = await createSchoolDish({
      name: 'Sữa tươi tiệt trùng bữa phụ sáng',
      category: 'beverage',
      servingSizeGram: 180,
      calories: 115,
      protein: 5.8,
      fat: 6.2,
      carbs: 8.8,
      allergens: ['milk'],
      nutritionSourceMode: 'manual',
      ingredients: [{ ingredientId: ingSua._id, ingredientName: ingSua.name, quantity: 180, unit: 'ml' }]
    });

    const dishSuaHatThayThe = await createSchoolDish({
      name: 'Sữa bí đỏ yến mạch không sữa bò (Khay riêng)',
      category: 'beverage',
      servingSizeGram: 180,
      calories: 110,
      protein: 3.5,
      fat: 3.0,
      carbs: 17.5,
      allergens: [],
      nutritionSourceMode: 'manual',
      ingredients: [{ ingredientId: ingBiDo._id, ingredientName: ingBiDo.name, quantity: 100, unit: 'g' }]
    });

    const dishTomRimThit = await createSchoolDish({
      name: 'Tôm sú rim thịt thăn Họa Mi',
      category: 'main_course',
      servingSizeGram: 180,
      calories: 250,
      protein: 15.5,
      fat: 8.0,
      carbs: 28.0,
      allergens: ['crustacean'],
      nutritionSourceMode: 'manual',
      ingredients: [
        { ingredientId: ingGao._id, ingredientName: ingGao.name, quantity: 55, unit: 'g' },
        { ingredientId: ingTom._id, ingredientName: ingTom.name, quantity: 35, unit: 'g' },
        { ingredientId: ingThitHeo._id, ingredientName: ingThitHeo.name, quantity: 20, unit: 'g' }
      ]
    });

    const dishThitVienThayThe = await createSchoolDish({
      name: 'Thịt thăn heo viên hấp mềm (Khay thay thế dị ứng Giáp xác)',
      category: 'main_course',
      servingSizeGram: 180,
      calories: 245,
      protein: 15.0,
      fat: 7.8,
      carbs: 28.0,
      allergens: [],
      nutritionSourceMode: 'manual',
      ingredients: [
        { ingredientId: ingGao._id, ingredientName: ingGao.name, quantity: 55, unit: 'g' },
        { ingredientId: ingThitHeo._id, ingredientName: ingThitHeo.name, quantity: 55, unit: 'g' }
      ]
    });

    const dishCanhBiDo = await createSchoolDish({
      name: 'Canh bí đỏ nấu thịt bằm',
      category: 'soup',
      servingSizeGram: 160,
      calories: 85,
      protein: 4.5,
      fat: 2.5,
      carbs: 11.0,
      allergens: [],
      nutritionSourceMode: 'manual',
      ingredients: [
        { ingredientId: ingBiDo._id, ingredientName: ingBiDo.name, quantity: 60, unit: 'g' },
        { ingredientId: ingThitHeo._id, ingredientName: ingThitHeo.name, quantity: 15, unit: 'g' }
      ]
    });

    const dishSupChieu = await createSchoolDish({
      name: 'Súp bí đỏ thịt bằm xế chiều',
      category: 'snack',
      servingSizeGram: 180,
      calories: 145,
      protein: 6.0,
      fat: 3.5,
      carbs: 22.0,
      allergens: [],
      nutritionSourceMode: 'manual',
      ingredients: [
        { ingredientId: ingGao._id, ingredientName: ingGao.name, quantity: 25, unit: 'g' },
        { ingredientId: ingBiDo._id, ingredientName: ingBiDo.name, quantity: 40, unit: 'g' },
        { ingredientId: ingThitHeo._id, ingredientName: ingThitHeo.name, quantity: 15, unit: 'g' }
      ]
    });

    nutritionCtx.dishes = {
      dishChaoThit,
      dishSuaSang,
      dishSuaHatThayThe,
      dishTomRimThit,
      dishThitVienThayThe,
      dishCanhBiDo,
      dishSupChieu
    };

    // Bước 4: Lập thực đơn tuần 5 ngày (Thứ 2 -> Thứ 6) kèm phương án khay thay thế dị ứng & bấm "Lưu & Gửi trình duyệt ngay" (autoSubmit: true)
    const weekdays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
    const daysPayload = weekdays.map((dayOfWeek) => ({
      dayOfWeek,
      breakfast: { items: [{ dishId: dishChaoThit._id }] },
      morningSnack: { items: [{ dishId: dishSuaSang._id }] },
      lunch: {
        mainDishes: [{ dishId: dishTomRimThit._id }],
        stirFryDishes: [{ dishId: nutritionCtx.clonedDish._id }],
        soupDishes: [{ dishId: dishCanhBiDo._id }],
        desserts: []
      },
      afternoonSnack: { items: [{ dishId: dishSupChieu._id }] }
    }));

    const bulkMenuRes = await request(app)
      .post('/api/nutrition/menus/bulk-create')
      .set('Authorization', `Bearer ${tokens.chef}`)
      .send({
        startDate: weekMonday,
        menuScope: 'school_wide',
        applyToAll: true,
        autoSubmit: true,
        mealScheduleMode: 'full_boarding_breakfast',
        days: daysPayload,
        allergySubstitutions: [
          {
            allergen: 'crustacean',
            dishId: dishTomRimThit._id,
            dishName: dishTomRimThit.name,
            replacementDishId: dishThitVienThayThe._id,
            replacementDishName: dishThitVienThayThe.name,
            note: 'Tách khay riêng không tôm/cua cho bé Nguyễn Minh Khôi'
          },
          {
            allergen: 'milk',
            dishId: dishSuaSang._id,
            dishName: dishSuaSang.name,
            replacementDishId: dishSuaHatThayThe._id,
            replacementDishName: dishSuaHatThayThe.name,
            note: 'Đổi sữa bí đỏ yến mạch cho bé Trần Bảo Ngọc'
          }
        ]
      });

    expect(bulkMenuRes.status).toBe(201);
    const createdMenus = await Menu.find({ tenantId, status: 'pending_approval' }).lean();
    expect(createdMenus).toHaveLength(2); // MAM-01 và CHOI-01

    const mam01PendingMenu = createdMenus.find((m) => String(m.classroomId) === String(classrooms.mam01._id));
    expect(mam01PendingMenu).toBeTruthy();
    expect(mam01PendingMenu.days).toHaveLength(5);
    expect(mam01PendingMenu.status).toBe('pending_approval');
    expect(mam01PendingMenu.dietaryType).toBe('allergy_adjusted');
    expect(mam01PendingMenu.allergyWarnings.length).toBeGreaterThan(0);
    expect(mam01PendingMenu.allergyWarnings.every((w) => w.resolved === true)).toBe(true);
    nutritionCtx.mam01Menu = mam01PendingMenu;
  });

  test('E2E-07 (/nutrition - ht_minhtam): Hiệu trưởng đối chiếu Kcal & khay dị ứng riêng, Phê duyệt & Công bố thực đơn kèm ghi chú', async () => {
    // Bước 1: ht_minhtam xem chi tiết thực đơn chờ duyệt của lớp MAM-01
    const detailRes = await request(app)
      .get(`/api/nutrition/menus/${nutritionCtx.mam01Menu._id}`)
      .set('Authorization', `Bearer ${tokens.principal}`);
    expect(detailRes.status).toBe(200);
    const pendingMenu = detailRes.body.data;
    expect(pendingMenu.status).toBe('pending_approval');
    expect(pendingMenu.days[0].totalCalories).toBeGreaterThan(600);
    expect(pendingMenu.allergyWarnings.length).toBeGreaterThan(0);

    // Bước 2: Phê duyệt & Công bố thực đơn toàn trường kèm ghi chú chỉ đạo Bếp
    const approvalNote = 'Đã đối chiếu Kcal đạt chuẩn, Bếp lưu ý tách đúng 2 khay dị ứng riêng cho lớp MAM-01.';
    const approveRes = await request(app)
      .post(`/api/nutrition/menus/${pendingMenu._id}/approve`)
      .set('Authorization', `Bearer ${tokens.principal}`)
      .send({
        note: approvalNote,
        syncSharedGroup: true
      });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data?.status).toBe('published');
    expect(approveRes.body.data?.approvalNote).toBe(approvalNote);

    // Bước 3: Kiểm tra cả 2 lớp (MAM-01 & CHOI-01) đều chuyển sang published và gửi thông báo tới Bếp, Giáo viên, Phụ huynh
    const publishedMenus = await Menu.find({ tenantId, status: 'published' }).lean();
    expect(publishedMenus).toHaveLength(2);

    const [chefNotif, teacherNotif, parentNotif] = await Promise.all([
      Notification.findOne({ tenantId, recipientId: users.chef._id, type: 'nutrition' }).lean(),
      Notification.findOne({ tenantId, recipientId: users.teacher._id, type: 'nutrition' }).lean(),
      Notification.findOne({ tenantId, recipientId: users['parent_0988111222']._id, type: 'nutrition' }).lean()
    ]);
    expect(chefNotif).toBeTruthy();
    expect(teacherNotif).toBeTruthy();
    expect(parentNotif).toBeTruthy();

    // Phụ huynh xem được thực đơn tuần đã công bố của lớp con
    const parentMenusRes = await request(app)
      .get('/api/nutrition/menus')
      .set('Authorization', `Bearer ${tokens['parent_0988111222']}`);
    expect(parentMenusRes.status).toBe(200);
    expect((parentMenusRes.body.data || []).some((m) => m.status === 'published')).toBe(true);
  });

  test('E2E-08 (/guard - bv_vanhoa): Trực cổng sáng ghi nhận bé Nguyễn Minh Khôi vào cổng (liên thông điểm danh MAM-01) & nhận xe giao thực phẩm', async () => {
    // Bước 1: Bảo vệ bv_vanhoa tìm kiếm bé "Nguyễn Minh Khôi" tại cổng
    const searchRes = await request(app)
      .get(`/api/guard/students?search=${encodeURIComponent('Nguyễn Minh Khôi')}`)
      .set('Authorization', `Bearer ${tokens.guard}`);
    expect(searchRes.status).toBe(200);
    const foundStudents = searchRes.body.data || [];
    expect(foundStudents.some((s) => String(s._id) === String(students.minhKhoi._id))).toBe(true);

    // Bước 2: Ghi nhận trẻ vào cổng buổi sáng (Arrival) -> HTTP 201 (không lỗi 500)
    const gateRes = await request(app)
      .post('/api/guard/gate-events')
      .set('Authorization', `Bearer ${tokens.guard}`)
      .send({
        studentId: String(students.minhKhoi._id),
        direction: 'arrival',
        method: 'manual',
        companionName: 'Lê Thị Mai (Mẹ)',
        note: 'Mẹ đưa bé vào cổng lúc 07:25 sáng'
      });
    expect(gateRes.status).toBe(201);
    expect(gateRes.body.data?.direction).toBe('arrival');

    // Kiểm tra liên thông tự động sang bảng điểm danh StudentAttendance của lớp MAM-01
    const autoAttendance = await StudentAttendance.findOne({
      tenantId,
      studentId: students.minhKhoi._id,
      attendanceDateKey: workDate
    }).lean();
    expect(autoAttendance).toBeTruthy();
    expect(['present', 'late']).toContain(autoAttendance.status);
    expect(autoAttendance.checkInTime).toBeTruthy();

    // Bước 3: Ghi nhận xe giao hàng thực phẩm từ "Công ty Thực phẩm Sạch Hòa Phát"
    const deliveryRes = await request(app)
      .post('/api/guard/deliveries')
      .set('Authorization', `Bearer ${tokens.guard}`)
      .send({
        supplierName: 'Công ty Thực phẩm Sạch Hòa Phát',
        driverName: 'Lê Tài Xế',
        phone: '0909123456',
        vehiclePlate: '29H-686.86',
        itemsDescription: 'Thịt nạc thăn heo, tôm sú tươi, sữa tươi học đường, bí đỏ hồ lô',
        recipientName: 'Đỗ Phương Thảo',
        note: 'Xe lạnh niêm phong kẹp chì đầy đủ'
      });
    expect(deliveryRes.status).toBe(201);
    expect(deliveryRes.body.data).toMatchObject({
      supplierName: 'Công ty Thực phẩm Sạch Hòa Phát',
      driverName: 'Lê Tài Xế',
      phone: '0909123456',
      recipientName: 'Đỗ Phương Thảo'
    });
    expect(deliveryRes.body.data?.checkInAt).toBeTruthy();
  });

  test('E2E-09 (/attendance/class/:id - gv_thuha): Mở bảng điểm danh MAM-01, thấy Minh Khôi đã có mặt, chấm Bảo Ngọc & Gia Huy, chốt sĩ số báo Bếp sáng nay', async () => {
    // Bước 1: gv_thuha mở bảng điểm danh lớp MAM-01 ngày hôm nay -> thấy Nguyễn Minh Khôi đã ở trạng thái Đi học từ cổng Bảo vệ
    const classAttRes = await request(app)
      .get(`/api/attendance/class/${classrooms.mam01._id}?date=${workDate}`)
      .set('Authorization', `Bearer ${tokens.teacher}`);
    expect(classAttRes.status).toBe(200);

    const existingRecords = classAttRes.body.records || classAttRes.body.data?.records || classAttRes.body.data || [];
    const minhKhoiRecord = existingRecords.find(
      (r) => String(r.studentId?._id || r.studentId) === String(students.minhKhoi._id)
    );
    expect(minhKhoiRecord).toBeTruthy();
    expect(['present', 'late']).toContain(minhKhoiRecord.status);

    // Bước 2: Chấm "Có mặt" cho Trần Bảo Ngọc và "Vắng có phép" cho Lê Gia Huy
    const bulkMarkRes = await request(app)
      .post('/api/attendance/bulk')
      .set('Authorization', `Bearer ${tokens.teacher}`)
      .send({
        classroomId: String(classrooms.mam01._id),
        attendDate: workDate,
        upsertExisting: true,
        records: [
          { studentId: String(students.baoNgoc._id), status: 'present', note: 'Bé đến lớp khỏe mạnh' },
          { studentId: String(students.giaHuy._id), status: 'absent_permission', note: 'Bố xin nghỉ phép việc gia đình' }
        ]
      });
    expect([200, 201]).toContain(bulkMarkRes.status);

    // Bước 3: Bấm "Chốt sĩ số báo Bếp sáng nay" -> kiểm tra response trả ngay classPlan với morningReport.status = 'teacher_confirmed'
    const reportMorningRes = await request(app)
      .post(`/api/nutrition/servings/operations/${classrooms.mam01._id}/report-morning`)
      .set('Authorization', `Bearer ${tokens.teacher}`)
      .send({
        date: workDate,
        note: 'Lớp MAM-01 chốt 2 bé đi học (Minh Khôi dị ứng giáp xác, Bảo Ngọc dị ứng sữa bò)'
      });
    expect(reportMorningRes.status).toBe(200);
    expect(reportMorningRes.body.success).toBe(true);

    const immediateClassPlan = reportMorningRes.body.classPlan;
    expect(immediateClassPlan).toBeTruthy();
    expect(immediateClassPlan.morningReport?.status).toBe('teacher_confirmed');
    expect(immediateClassPlan.recommendedServings).toBe(2);
    expect(immediateClassPlan.absentCount).toBe(1);
    expect(immediateClassPlan.unmarkedCount).toBe(0);
    // Bữa chính đại diện (bữa trưa): 1 suất thường (Bảo Ngọc ăn được món trưa) + 1 khay dị ứng Giáp xác riêng (Minh Khôi) = 2 suất;
    // Tổng hợp cả ngày (activeAllergyTraysToday) có đủ 2 khay riêng (Minh Khôi bữa trưa + Bảo Ngọc bữa phụ sáng sữa).
    expect(immediateClassPlan.standardServingsCount + immediateClassPlan.allergyTraysCount).toBe(2);
    expect(immediateClassPlan.standardServingsCount).toBe(0);
    expect(immediateClassPlan.allergyTraysCount).toBe(2);
    expect(immediateClassPlan.activeAllergyTraysToday).toHaveLength(2);
    expect(immediateClassPlan.mealBreakdown?.lunch?.standardServingsCount).toBe(1);
    expect(immediateClassPlan.mealBreakdown?.lunch?.allergyTraysCount).toBe(1);
  });

  test('E2E-10 (/kitchen - bep_phuongthao): Kiểm tra gộp dị ứng Giáp xác (Tôm + Cua = 1 nhóm duy nhất), nghiệm thu nguyên liệu, nấu & giao 2 suất, lưu mẫu 24h & Kiểm thực 3 bước', async () => {
    // Bước 1: Kiểm tra thẻ "Cảnh báo ăn uống hôm nay" (GET /api/nutrition/allergies-overview & GET /api/nutrition/servings/daily)
    const [allergiesOverviewRes, dailyPlanRes] = await Promise.all([
      request(app)
        .get('/api/nutrition/allergies-overview')
        .set('Authorization', `Bearer ${tokens.chef}`),
      request(app)
        .get(`/api/nutrition/servings/daily?date=${workDate}`)
        .set('Authorization', `Bearer ${tokens.chef}`)
    ]);
    expect(allergiesOverviewRes.status).toBe(200);
    expect(dailyPlanRes.status).toBe(200);

    // 1a) Trên danh sách cảnh báo toàn trường (/api/nutrition/allergies-overview):
    //     Bé Nguyễn Minh Khôi (dị ứng Tôm + Cua) chỉ xuất hiện ĐÚNG 1 DÒNG học sinh và mảng allergies được gộp thành ĐÚNG 1 NHÓM 'crustacean' ("Tôm, cua (Giáp xác)")!
    const allDietaryStudents = allergiesOverviewRes.body.data?.students || [];
    const minhKhoiRows = allDietaryStudents.filter((s) => String(s.studentId) === String(students.minhKhoi._id));
    expect(minhKhoiRows).toHaveLength(1);
    expect(minhKhoiRows[0].allergies).toHaveLength(1);
    expect(minhKhoiRows[0].allergies[0].allergenCode).toBe('crustacean');
    expect(minhKhoiRows[0].allergies[0].allergenLabel).toMatch(/Giáp xác/i);

    const crustaceanGroup = (allergiesOverviewRes.body.data?.byAllergen || []).find(
      (g) => g.allergenCode === 'crustacean'
    );
    expect(crustaceanGroup).toBeTruthy();
    expect(crustaceanGroup.students).toHaveLength(1);
    expect(String(crustaceanGroup.students[0].studentId)).toBe(String(students.minhKhoi._id));

    const baoNgocRows = allDietaryStudents.filter((s) => String(s.studentId) === String(students.baoNgoc._id));
    expect(baoNgocRows).toHaveLength(1);
    expect(baoNgocRows[0].allergies).toHaveLength(1);
    expect(baoNgocRows[0].allergies[0].allergenCode).toBe('milk');

    // 1b) Trên bảng suất ăn hôm nay (/api/nutrition/servings/daily -> classBreakdown[].presentAllergyStudents chỉ tính trẻ có mặt):
    const presentWarnings = (dailyPlanRes.body.data?.classBreakdown || []).flatMap(
      (cls) => cls.presentAllergyStudents || []
    );
    expect(presentWarnings).toHaveLength(2); // Minh Khôi + Bảo Ngọc (Gia Huy nghỉ có phép không tính)
    const minhKhoiPresentWarn = presentWarnings.find((w) => String(w.studentId) === String(students.minhKhoi._id));
    expect(minhKhoiPresentWarn.allergens).toHaveLength(1);
    expect(minhKhoiPresentWarn.allergens[0]).toMatch(/Giáp xác/i);
    expect(minhKhoiPresentWarn.todayConflicts).toHaveLength(1);
    expect(minhKhoiPresentWarn.todayConflicts[0].code).toBe('crustacean');

    // Bước 2: Tab Đi chợ & Định lượng — Xem dự trù đi chợ và Nghiệm thu lô nguyên liệu đầu vào từ NCC Hòa Phát
    const procPlanRes = await request(app)
      .get(`/api/nutrition/procurement/daily-plan?date=${workDate}`)
      .set('Authorization', `Bearer ${tokens.chef}`);
    expect(procPlanRes.status).toBe(200);

    const receiveBatchRes = await request(app)
      .post('/api/nutrition/procurement/receive-batch')
      .set('Authorization', `Bearer ${tokens.chef}`)
      .send({
        date: workDate,
        deliveryNoteCode: 'PGH-HOAPHAT-20261211-01',
        step1Check: {
          sourceVerified: true,
          packagingPassed: true,
          sensoryPassed: true
        },
        items: [
          {
            ingredientId: String(nutritionCtx.ingredients.ingThitHeo._id),
            supplierId: String(nutritionCtx.supplier._id),
            quantity: 2000,
            costPerUnit: 180,
            destination: 'direct_kitchen_use',
            directUseQuantity: 500,
            mealType: 'lunch',
            expiryDate: addWorkDays(workDate, 3)
          },
          {
            ingredientId: String(nutritionCtx.ingredients.ingBiDo._id),
            supplierId: String(nutritionCtx.supplier._id),
            quantity: 3000,
            costPerUnit: 25,
            destination: 'warehouse_storage',
            storageMode: 'standard',
            mealType: 'lunch',
            expiryDate: addWorkDays(workDate, 10)
          }
        ]
      });
    expect(receiveBatchRes.status).toBe(201);
    expect(receiveBatchRes.body.data?.importedCount).toBe(2);
    expect(receiveBatchRes.body.data?.syncedStep1Meals).toContain('lunch');

    // Bước 3: Tab Chia ăn & Giao lớp — Ghi nhận đã nấu & Giao suất về lớp MAM-01 khớp sĩ số có mặt (2 suất)
    const cookedRes = await request(app)
      .put(`/api/nutrition/servings/operations/${classrooms.mam01._id}/cooked`)
      .set('Authorization', `Bearer ${tokens.chef}`)
      .send({
        date: workDate,
        count: 2,
        note: 'Đã nấu đủ 2 suất (tách riêng khay không giáp xác cho Minh Khôi và sữa hạt cho Bảo Ngọc)'
      });
    expect(cookedRes.status).toBe(200);
    expect(cookedRes.body.data?.cookedCount).toBe(2);

    const deliveredRes = await request(app)
      .put(`/api/nutrition/servings/operations/${classrooms.mam01._id}/delivered`)
      .set('Authorization', `Bearer ${tokens.chef}`)
      .send({
        date: workDate,
        count: 2,
        note: 'Giao tận lớp MAM-01 đúng 2 suất có nhãn tên bé dị ứng'
      });
    expect(deliveredRes.status).toBe(200);
    expect(deliveredRes.body.data?.deliveredCount).toBe(2);

    // Bước 4: Tab ATTP & Chốt ngày — Niêm phong Lưu mẫu thức ăn 24h (nhiệt độ 4°C, mẫu đặc >= 100g, mẫu lỏng >= 150ml) & Kiểm thực 3 bước
    const safetyStatusBeforeRes = await request(app)
      .get(`/api/nutrition/safety/day?date=${workDate}`)
      .set('Authorization', `Bearer ${tokens.chef}`);
    expect(safetyStatusBeforeRes.status).toBe(200);
    const lunchExpectedDishes = safetyStatusBeforeRes.body.data?.expected?.lunch || [];
    expect(lunchExpectedDishes.length).toBeGreaterThanOrEqual(3);

    const sampleItems = lunchExpectedDishes.map((dishName) => {
      const isLiquid = /canh|súp|sữa|nước/i.test(dishName);
      return {
        mealType: 'lunch',
        dishName,
        dishCategory: isLiquid ? 'Món canh / lỏng' : 'Món mặn / đặc',
        sampleUnit: isLiquid ? 'ml' : 'g',
        sampleWeightGram: isLiquid ? 180 : 120
      };
    });

    const bulkSamplesRes = await request(app)
      .post('/api/nutrition/food-samples/bulk-create')
      .set('Authorization', `Bearer ${tokens.chef}`)
      .send({
        storageTemperature: 4,
        storageFridge: 'Tủ lưu mẫu chuyên dụng 01',
        witnessName: 'Trần Thu Hà',
        servingsCount: 2,
        isSterileContainer: true,
        notes: 'Niêm phong lưu mẫu 24h bữa trưa chuẩn QĐ 1246/QĐ-BYT',
        items: sampleItems
      });
    expect(bulkSamplesRes.status).toBe(201);

    const storedSamples = await FoodSample.find({ tenantId, mealType: 'lunch' }).lean();
    expect(storedSamples.length).toBe(lunchExpectedDishes.length);
    storedSamples.forEach((sample) => {
      expect(sample.storageTemperature).toBe(4);
      if (sample.sampleUnit === 'ml') {
        expect(sample.sampleWeightGram).toBeGreaterThanOrEqual(150);
      } else {
        expect(sample.sampleWeightGram).toBeGreaterThanOrEqual(100);
      }
    });

    // Bước 1 của bữa trưa (lunch) đã được tự động ghi nhận ('raw_checked') khi nghiệm thu lô nguyên liệu ở Bước 2;
    // tiếp tục hoàn tất Bước 2 (Chế biến) và Bước 3 (Trước khi ăn - đối chiếu đủ mẫu lưu 24h)
    const step2Res = await request(app)
      .put('/api/nutrition/safety/lunch/steps/2')
      .set('Authorization', `Bearer ${tokens.chef}`)
      .send({
        date: workDate,
        checks: {
          kitchenHygiene: true,
          equipmentHygiene: true,
          staffHygiene: true,
          rawCookedSeparated: true,
          cookingVerified: true
        },
        note: 'Bếp 1 chiều sạch sẽ, dụng cụ sống chín tách biệt, nấu chín kỹ'
      });
    expect(step2Res.status).toBe(200);
    expect(step2Res.body.data?.stage).toBe('processing_checked');

    const step3Res = await request(app)
      .put('/api/nutrition/safety/lunch/steps/3')
      .set('Authorization', `Bearer ${tokens.chef}`)
      .send({
        date: workDate,
        checks: {
          sensoryPassed: true,
          utensilsHygiene: true
        },
        note: 'Cảm quan món ăn thơm ngon, đã lưu đủ mẫu 24h ở 4°C trước khi chia về lớp MAM-01'
      });
    expect(step3Res.status).toBe(200);
    expect(step3Res.body.data?.stage).toBe('ready');

    const finalInspection = await FoodInspection.findOne({ tenantId, mealDateKey: workDate, mealType: 'lunch' }).lean();
    expect(finalInspection.stage).toBe('ready');
    expect(finalInspection.step1Check?.sourceVerified).toBe(true);
    expect(finalInspection.step2Check?.cookingVerified).toBe(true);
    expect(finalInspection.step3Check?.sensoryPassed).toBe(true);
  });
});
