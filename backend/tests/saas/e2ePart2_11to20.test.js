'use strict';

/**
 * @fileoverview Kiểm thử tích hợp End-to-End Thực tế (E2E-11 đến E2E-20) — Luồng Golive Production Trường TRG-HOAMI.
 *
 * Phạm vi kiểm chứng tuần tự trên `supertest(app)` + `MongoMemoryReplSet`:
 * - E2E-11: Giáo viên `gv_thuha` xác nhận nhận suất ăn & khay dị ứng từ Bếp, lưu Sổ chăm sóc ngày và phát Thông báo chung lớp `MAM-01`.
 * - E2E-12: Phụ huynh `0988333444` đăng nhập, đổi mật khẩu sang `PhuHuynh@2026`, xem Điểm danh/Thực đơn/Sổ chăm sóc (cách ly đúng con mình), thêm người đón `"Trần Văn Ông"` sinh QR hôm nay & gửi đơn nghỉ phép ngày học kế tiếp được `ht_minhtam` duyệt.
 * - E2E-13: Bảo vệ `bv_vanhoa` quét & xác thực mã QR đón bé `Trần Bảo Ngọc`; Giáo viên `gv_thuha` trả bé `Nguyễn Minh Khôi` tại lớp; kiểm tra giờ Ra về & chuông báo Phụ huynh.
 * - E2E-14: Kế toán trưởng `kt_haiyen` lưu biểu phí & phát hành 3 hóa đơn tháng (`3.790.000 đ`), thu đủ 100% (`Nguyễn Minh Khôi`), thu 1 phần `1.500.000 đ` (`Trần Bảo Ngọc`), chi hoàn trả tiền ăn nghỉ có phép, kiểm tra KPI & Sổ quỹ & Cổng phụ huynh.
 * - E2E-15: `hr_thuhuong` chấm công & tính bảng lương tháng -> Kế toán đối soát -> Hiệu trưởng/Admin duyệt -> `kt_haiyen` chi trả 100% -> `kt_haiyen` Khóa kỳ kế toán & chặn mọi thao tác sửa ngược Điểm danh / Hóa đơn (HTTP 409).
 * - E2E-16: Bàn giao ca Bảo vệ `bv_vanhoa` -> `bv_baoca1` ("Lê Văn Bảo") chuyển trạng thái `pending` -> `accepted` kèm dấu thời gian.
 * - E2E-17: `bep_phuongthao` đối soát suất ăn và Chốt sổ suất ăn cuối ngày (`KitchenDayClosing`) -> Kiểm tra chặn sửa/xóa ngược điểm danh của ngày bếp đã chốt (HTTP 409).
 * - E2E-18: Tổng phụ trách `tpt_hoanglan` xem Báo cáo chuyên cần & Vắng lớp `MAM-01` kéo qua Thứ Bảy / Chủ Nhật không bị tính lệch tỷ lệ chuyên cần.
 * - E2E-19: `admin_hoami` phát Thông báo nội bộ toàn trường `TRG-HOAMI` -> `gv_thuha` & `bep_phuongthao` nhận tin, nhân sự `TRG-SAOMAI` hoàn toàn không nhận.
 * - E2E-20: SuperAdmin giám sát danh sách trường tại `/api/multi-school/schools` -> Kiểm tra chỉ số Quota `TRG-HOAMI` (Phân hiệu `2/3`, Học sinh `3/300`, Nhân sự `8/80`) và không rò rỉ PII nhạy cảm.
 */

process.env.JWT_SECRET = 'test-secret-e2e-part2-11to20-golive-hoami-2026-secure';
process.env.PLATFORM_JWT_SECRET = 'platform-test-secret-e2e-part2-superadmin-2026-secure';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(120000);

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');

const assembleSaasApp = require('../../src/saas/assembleSaasApp');
const { ensureMultiTenantIndexes } = require('../../src/services/multiTenantIndexService');
const { ensurePlatformNutritionLibrarySeeded } = require('../../src/services/platformNutritionLibraryService');
const { generatePlatformAdminToken } = require('../../src/saas/utils/saasJwt');
const { getWorkDate, addWorkDays, startOfWorkDate } = require('../../src/utils/dateHelpers');

const PlatformAdmin = require('../../src/models/zone1_system/PlatformAdmin');
const Dish = require('../../src/models/zone5_nutrition/Dish');
const Menu = require('../../src/models/zone5_nutrition/Menu');
const FoodSample = require('../../src/models/zone5_nutrition/FoodSample');
const FoodInspection = require('../../src/models/zone5_nutrition/FoodInspection');
const StudentAttendance = require('../../src/models/zone3_school/StudentAttendance');
const Notification = require('../../src/models/zone1_system/Notification');

/**
 * Tìm ngày học kế tiếp (Thứ Hai -> Thứ Sáu) tính từ sau `baseDateKey`.
 *
 * @param {string} baseDateKey YYYY-MM-DD
 * @returns {string} YYYY-MM-DD thuộc Thứ Hai - Thứ Sáu
 */
const resolveNextWeekdayAfter = (baseDateKey) => {
  let cursor = addWorkDays(baseDateKey, 1);
  for (let i = 0; i < 7; i += 1) {
    const dow = new Date(`${cursor}T00:00:00.000Z`).getUTCDay();
    if (dow >= 1 && dow <= 5) return cursor;
    cursor = addWorkDays(cursor, 1);
  }
  return cursor;
};

/**
 * Tìm ngày Thứ Hai đầu tuần chứa `dateKey` để dựng thực đơn tuần chuẩn bao phủ cả Thứ Bảy.
 *
 * @param {string} dateKey YYYY-MM-DD
 * @returns {string} YYYY-MM-DD của Thứ Hai tuần hiện tại
 */
const resolveMondayOfWeek = (dateKey) => {
  const dow = new Date(`${dateKey}T00:00:00.000Z`).getUTCDay(); // 0=CN, 1=T2..6=T7
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  return addWorkDays(dateKey, diffToMonday);
};

/**
 * Lấy danh sách tối đa `count` ngày làm việc (Thứ Hai - Thứ Sáu) không vượt quá `todayKey` trong cùng tháng
 * để nhân sự đủ ngày công thực tế (> 10.5% mức trích BHXH) khi tổng hợp bảng lương tháng.
 *
 * @param {string} todayKey YYYY-MM-DD
 * @param {number} count Số ngày công cần lấy
 * @returns {string[]} Danh sách YYYY-MM-DD
 */
const resolveRecentWeekdaysInSameMonth = (todayKey, count = 5) => {
  const monthPrefix = todayKey.slice(0, 7);
  const dates = [];
  let cursor = todayKey;
  for (let i = 0; i < 20 && dates.length < count; i += 1) {
    if (!cursor.startsWith(monthPrefix)) break;
    const dow = new Date(`${cursor}T00:00:00.000Z`).getUTCDay();
    if (dow >= 1 && dow <= 5) {
      dates.push(cursor);
    }
    cursor = addWorkDays(cursor, -1);
  }
  return dates.length > 0 ? dates.reverse() : [todayKey];
};

describe('Golive Production TRG-HOAMI — Kịch bản Tích hợp Tuần tự E2E-11 đến E2E-20', () => {
  let mongoServer;
  let app;
  let superToken;

  const schoolCode = 'TRG-HOAMI';
  const secondSchoolCode = 'TRG-SAOMAI';

  const todayKey = getWorkDate();
  const currentMonth = todayKey.slice(0, 7); // YYYY-MM
  const billingPeriod = `${todayKey.slice(5, 7)}-${todayKey.slice(0, 4)}`; // MM-YYYY
  const nextSchoolDayKey = resolveNextWeekdayAfter(todayKey);

  const tokens = {};
  const ids = {
    employees: {},
    users: {},
    students: {},
    invoices: {}
  };
  const sharedState = {};

  beforeAll(async () => {
    mongoServer = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' }
    });
    await mongoose.connect(mongoServer.getUri());
    await ensureMultiTenantIndexes();
    await ensurePlatformNutritionLibrarySeeded({ force: true });

    delete process.env.TIMEKEEPING_WEBHOOK_TOKEN;
    app = assembleSaasApp({ saasMode: 'phase1e' });

    // Bước 1: Tạo SuperAdmin nền tảng
    const superHash = await bcrypt.hash('SuperAdmin@2026Strong!', 10);
    const superAdmin = await PlatformAdmin.create({
      username: 'superadmin_golive',
      passwordHash: superHash,
      totpSecret: 'JBSWY3DPEHPK3PXP',
      role: 'platform_lead',
      status: 'active'
    });
    superToken = generatePlatformAdminToken(superAdmin);

    // Bước 2: Tạo trường chính TRG-HOAMI (Quota: 3 phân hiệu / 300 HS / 80 NS)
    const createHoamiRes = await request(app)
      .post('/api/multi-school/schools')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: schoolCode,
        name: 'Trường Mầm non Họa Mi',
        address: '125 Hoàng Quốc Việt, Cầu Giấy, Hà Nội',
        contactPhone: '0912345678',
        contactEmail: 'vanphong@hoami.edu.vn',
        representativeName: 'Nguyễn Thị Minh Tâm',
        subscriptionPlan: 'enterprise',
        quotas: { maxCampuses: 3, maxStudents: 300, maxStaff: 80 },
        adminUsername: 'admin_hoami',
        adminPassword: 'SchoolAdmin@2026',
        adminFullName: 'Quản trị Trường Họa Mi',
        adminEmail: 'admin@hoami.edu.vn'
      });
    expect(createHoamiRes.status).toBe(201);
    ids.hoamiTenantId = createHoamiRes.body.data.school._id;

    // Tạo trường thứ 2 TRG-SAOMAI để kiểm chứng cách ly đa trường tại E2E-19
    const createSaomaiRes = await request(app)
      .post('/api/multi-school/schools')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: secondSchoolCode,
        name: 'Trường Mầm non Sao Mai',
        address: '88 Nguyễn Chí Thanh, Đống Đa, Hà Nội',
        contactPhone: '0918889999',
        contactEmail: 'info@saomai.edu.vn',
        representativeName: 'Lê Thanh Sơn',
        subscriptionPlan: 'professional',
        quotas: { maxCampuses: 2, maxStudents: 200, maxStaff: 50 },
        adminUsername: 'admin_saomai',
        adminPassword: 'SchoolAdmin@2026',
        adminFullName: 'Quản trị Trường Sao Mai',
        adminEmail: 'admin@saomai.edu.vn'
      });
    expect(createSaomaiRes.status).toBe(201);
    ids.saomaiTenantId = createSaomaiRes.body.data.school._id;

    // Đăng nhập admin 2 trường
    const hoamiAdminLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin_hoami', password: 'SchoolAdmin@2026', schoolCode });
    expect(hoamiAdminLogin.status).toBe(200);
    tokens.admin_hoami = hoamiAdminLogin.body.token;
    ids.users.admin_hoami = hoamiAdminLogin.body.user._id;

    const saomaiAdminLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin_saomai', password: 'SchoolAdmin@2026', schoolCode: secondSchoolCode });
    expect(saomaiAdminLogin.status).toBe(200);
    tokens.admin_saomai = saomaiAdminLogin.body.token;

    // Super Admin thêm phân hiệu thứ 2 đang hoạt động cho TRG-HOAMI -> Tổng cộng 2/3 phân hiệu đang hoạt động
    const addCampus2Res = await request(app)
      .post(`/api/multi-school/schools/${ids.hoamiTenantId}/campuses`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: 'CS-02',
        name: 'Phân hiệu Mỹ Đình',
        address: '18 Hàm Nghi, Nam Từ Liêm, Hà Nội',
        phone: '0912345679'
      });
    expect(addCampus2Res.status).toBe(201);

    // Tạo 1 giáo viên thuộc trường TRG-SAOMAI
    const createSaomaiTeacher = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.admin_saomai}`)
      .send({
        employeeCode: 'SM001',
        fullName: 'Đặng Thu Trang',
        position: 'teacher',
        phone: '0931112233',
        idCard: '001196889900',
        salaryConfig: { baseSalary: 9000000 },
        createAccount: true,
        accountUsername: 'gv_saomai',
        accountPassword: 'MatKhau@2026',
        accountRole: 'teacher'
      });
    expect(createSaomaiTeacher.status).toBe(201);
    const saomaiGvLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'gv_saomai', password: 'MatKhau@2026', schoolCode: secondSchoolCode });
    expect(saomaiGvLogin.status).toBe(200);
    tokens.gv_saomai = saomaiGvLogin.body.token;

    // Bước 3: Khởi tạo đầy đủ 8 nhân sự + tài khoản chuẩn tại trường TRG-HOAMI (8/80 nhân sự)
    const staffDefinitions = [
      {
        key: 'ht_minhtam',
        employeeCode: 'NV001',
        fullName: 'Nguyễn Thị Minh Tâm',
        position: 'principal',
        accountRole: 'principal',
        phone: '0901000001',
        idCard: '001185001001',
        baseSalary: 18000000
      },
      {
        key: 'hr_thuhuong',
        employeeCode: 'NV002',
        fullName: 'Phạm Thu Hương',
        position: 'hr',
        accountRole: 'hr',
        phone: '0901000002',
        idCard: '001190001002',
        baseSalary: 12000000
      },
      {
        key: 'tpt_hoanglan',
        employeeCode: 'NV003',
        fullName: 'Lê Hoàng Lan',
        position: 'general_supervisor',
        accountRole: 'teacher',
        phone: '0901000003',
        idCard: '001191001003',
        baseSalary: 13000000
      },
      {
        key: 'gv_thuha',
        employeeCode: 'NV004',
        fullName: 'Trần Thu Hà',
        position: 'teacher',
        accountRole: 'teacher',
        phone: '0901000004',
        idCard: '001194001004',
        baseSalary: 9500000
      },
      {
        key: 'bep_phuongthao',
        employeeCode: 'NV005',
        fullName: 'Nguyễn Phương Thảo',
        position: 'head_chef',
        accountRole: 'chef',
        phone: '0901000005',
        idCard: '001188001005',
        baseSalary: 11000000
      },
      {
        key: 'kt_haiyen',
        employeeCode: 'NV006',
        fullName: 'Vũ Hải Yến',
        position: 'chief_accountant',
        accountRole: 'accountant',
        phone: '0901000006',
        idCard: '001189001006',
        baseSalary: 14000000
      },
      {
        key: 'bv_vanhoa',
        employeeCode: 'NV007',
        fullName: 'Hoàng Văn Hòa',
        position: 'security',
        accountRole: 'guard',
        phone: '0901000007',
        idCard: '001180001007',
        baseSalary: 7500000
      },
      {
        key: 'bv_baoca1',
        employeeCode: 'NV008',
        fullName: 'Lê Văn Bảo',
        position: 'security',
        accountRole: 'guard',
        phone: '0901000008',
        idCard: '001182001008',
        baseSalary: 7500000
      }
    ];

    for (const staff of staffDefinitions) {
      const empRes = await request(app)
        .post('/api/hr/employees')
        .set('Authorization', `Bearer ${tokens.admin_hoami}`)
        .send({
          employeeCode: staff.employeeCode,
          fullName: staff.fullName,
          position: staff.position,
          phone: staff.phone,
          idCard: staff.idCard,
          salaryConfig: { baseSalary: staff.baseSalary },
          createAccount: true,
          accountUsername: staff.key,
          accountPassword: 'MatKhau@2026',
          accountRole: staff.accountRole
        });
      expect(empRes.status).toBe(201);
      ids.employees[staff.key] = empRes.body.data._id;
      ids.users[staff.key] = empRes.body.data.userId?._id || empRes.body.data.userId;

      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ username: staff.key, password: 'MatKhau@2026', schoolCode });
      expect(loginRes.status).toBe(200);
      tokens[staff.key] = loginRes.body.token;
    }

    // Bước 4: Tạo lớp MAM-01 và phân công cô Trần Thu Hà (gv_thuha) làm GVCN
    const createClassRes = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.tpt_hoanglan}`)
      .send({
        name: 'MAM-01',
        fullName: 'Lớp Mẫu giáo Bé Mầm 01',
        campus: 'Cơ sở chính',
        ageGroup: '3-4',
        maxSize: 25,
        schoolYear: '2026-2027'
      });
    expect(createClassRes.status).toBe(201);
    ids.mam01ClassId = createClassRes.body.data._id;

    const assignGvRes = await request(app)
      .put(`/api/classrooms/${ids.mam01ClassId}/homeroom-teacher`)
      .set('Authorization', `Bearer ${tokens.ht_minhtam}`)
      .send({ teacherId: ids.users.gv_thuha });
    expect(assignGvRes.status).toBe(200);

    // Bước 5: Tạo 3 học sinh lớp MAM-01 kèm 3 tài khoản Phụ huynh tự động (0988111222, 0988333444, 0988555666 / 12345678)
    const studentDefs = [
      {
        key: 'minhKhoi',
        fullName: 'Nguyễn Minh Khôi',
        birthDate: '2023-03-15',
        gender: 'male',
        parentName: 'Nguyễn Thị Mai',
        parentRelation: 'mother',
        parentPhone: '0988111222',
        allergies: [{ allergen: 'crustacean', severity: 'moderate', note: 'Dị ứng tôm cua, cần khay ăn thay thế' }]
      },
      {
        key: 'baoNgoc',
        fullName: 'Trần Bảo Ngọc',
        birthDate: '2023-06-20',
        gender: 'female',
        parentName: 'Trần Quốc Tuấn',
        parentRelation: 'father',
        parentPhone: '0988333444',
        allergies: []
      },
      {
        key: 'giaHuy',
        fullName: 'Lê Gia Huy',
        birthDate: '2023-09-10',
        gender: 'male',
        parentName: 'Lê Văn Hùng',
        parentRelation: 'father',
        parentPhone: '0988555666',
        allergies: []
      }
    ];

    for (const stu of studentDefs) {
      const stuRes = await request(app)
        .post('/api/students')
        .set('Authorization', `Bearer ${tokens.admin_hoami}`)
        .send({
          fullName: stu.fullName,
          birthDate: stu.birthDate,
          gender: stu.gender,
          classroomId: ids.mam01ClassId,
          allergies: stu.allergies,
          parentalConsent: { consented: true, policyVersion: 'LUAT91-2025-ND356-2025' },
          parents: [
            {
              fullName: stu.parentName,
              relationship: stu.parentRelation,
              phone: stu.parentPhone,
              isPrimary: true
            }
          ]
        });
      expect(stuRes.status).toBe(201);
      ids.students[stu.key] = stuRes.body.data._id;
    }

    // Đăng nhập sẵn Phụ huynh Minh Khôi & Gia Huy (Phụ huynh Bảo Ngọc sẽ test đăng nhập & đổi MK tại E2E-12)
    for (const [pKey, phone] of [
      ['parent_khoi', '0988111222'],
      ['parent_huy', '0988555666']
    ]) {
      const pLogin = await request(app)
        .post('/api/auth/login')
        .send({ username: phone, password: '12345678', schoolCode });
      expect(pLogin.status).toBe(200);
      tokens[pKey] = pLogin.body.token;
      ids.users[pKey] = pLogin.body.user._id;
    }

    // Bước 6: Công bố Thực đơn tuần an toàn cho lớp MAM-01 (bao phủ Thứ Hai -> Thứ Bảy của tuần hiện tại)
    const sampleDishes = await Dish.find({ status: 'active', allergens: { $size: 0 } }).limit(6).lean();
    const fallbackDish = sampleDishes[0] || (await Dish.create({
      tenantId: ids.hoamiTenantId,
      name: 'Cháo thịt heo bằm bí đỏ',
      category: 'main',
      calories: 320,
      protein: 14,
      fat: 9,
      carbs: 45,
      allergens: [],
      status: 'active'
    })).toObject();

    const pickDish = (idx) => {
      const d = sampleDishes[idx % Math.max(1, sampleDishes.length)] || fallbackDish;
      return {
        dishId: d._id,
        dishName: d.name,
        calories: d.calories || 250,
        protein: d.protein || 10,
        fat: d.fat || 7,
        carbs: d.carbs || 35,
        allergens: []
      };
    };

    const mondayKey = resolveMondayOfWeek(todayKey);
    const saturdayOrSundayEndKey = addWorkDays(mondayKey, 6);
    const weekdays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const menuDays = weekdays.map((dayName, idx) => {
      const bf = pickDish(0);
      const ms = pickDish(1);
      const main = pickDish(2);
      const soup = pickDish(3);
      const as = pickDish(4);
      return {
        dayOfWeek: dayName,
        date: startOfWorkDate(addWorkDays(mondayKey, idx)),
        breakfast: { ...bf, items: [bf] },
        morningSnack: { ...ms, items: [ms] },
        lunch: {
          mainDish: { dishId: main.dishId, dishName: main.dishName },
          soupDish: { dishId: soup.dishId, dishName: soup.dishName },
          mainDishes: [main],
          soupDishes: [soup],
          calories: main.calories + soup.calories,
          protein: main.protein + soup.protein,
          fat: main.fat + soup.fat,
          carbs: main.carbs + soup.carbs
        },
        afternoonSnack: { ...as, items: [as] },
        totalCalories: bf.calories + ms.calories + main.calories + soup.calories + as.calories
      };
    });

    const publishedMenu = await Menu.create({
      tenantId: ids.hoamiTenantId,
      classroomId: ids.mam01ClassId,
      className: 'MAM-01',
      schoolYear: '2026-2027',
      weekNumber: 15,
      startDate: startOfWorkDate(mondayKey),
      endDate: startOfWorkDate(saturdayOrSundayEndKey),
      dietaryType: 'allergy_adjusted',
      menuScope: 'school_wide',
      sharedGroupKey: 'HOAMI-WEEK-15',
      days: menuDays,
      allergySubstitutions: [
        {
          allergen: 'crustacean',
          dishName: 'Tôm rim thịt',
          replacementDishId: pickDish(2).dishId,
          replacementDishName: `${pickDish(2).dishName} (Khay dị ứng riêng)`,
          note: 'Bố trí khay thay thế riêng cho bé Nguyễn Minh Khôi'
        }
      ],
      status: 'published',
      createdBy: ids.users.bep_phuongthao,
      createdByName: 'Nguyễn Phương Thảo',
      approvedBy: ids.users.ht_minhtam,
      approvedByName: 'Nguyễn Thị Minh Tâm'
    });
    ids.publishedMenuId = publishedMenu._id;

    // Bước 7: Điểm danh sáng lớp MAM-01 (2 bé đi học + 1 bé nghỉ có phép)
    const morningAttRes = await request(app)
      .post('/api/attendance/bulk')
      .set('Authorization', `Bearer ${tokens.gv_thuha}`)
      .send({
        classroomId: ids.mam01ClassId,
        attendDate: todayKey,
        records: [
          { studentId: ids.students.minhKhoi, status: 'present', note: 'Bé đến lớp khỏe mạnh' },
          { studentId: ids.students.baoNgoc, status: 'present', note: 'Bé đến lớp đúng giờ' },
          { studentId: ids.students.giaHuy, status: 'absent_permission', note: 'Gia đình xin nghỉ có phép buổi sáng' }
        ]
      });
    expect(morningAttRes.status).toBe(201);

    // Bước 8: Bếp trưởng bep_phuongthao nấu 2 suất, giao 2 suất về lớp MAM-01 và lưu mẫu thức ăn 24h + Kiểm thực 3 bước
    const cookRes = await request(app)
      .put(`/api/nutrition/servings/operations/${ids.mam01ClassId}/cooked`)
      .set('Authorization', `Bearer ${tokens.bep_phuongthao}`)
      .send({
        date: todayKey,
        count: 2,
        note: 'Nấu đủ 2 suất (gồm 1 suất chuẩn + 1 khay dị ứng không tôm cua cho bé Minh Khôi)'
      });
    expect(cookRes.status).toBe(200);

    const deliverRes = await request(app)
      .put(`/api/nutrition/servings/operations/${ids.mam01ClassId}/delivered`)
      .set('Authorization', `Bearer ${tokens.bep_phuongthao}`)
      .send({
        date: todayKey,
        count: 2,
        note: 'Bàn giao 2 suất ăn & khay dị ứng cho lớp MAM-01'
      });
    expect(deliverRes.status).toBe(200);

    // Ghi nhận lưu mẫu 24h & Kiểm thực 3 bước đạt chuẩn cho tất cả bữa trong ngày
    const mealDishPairs = [
      ['breakfast', pickDish(0).dishName],
      ['morningSnack', pickDish(1).dishName],
      ['lunch', pickDish(2).dishName],
      ['lunch', pickDish(3).dishName],
      ['afternoonSnack', pickDish(4).dishName]
    ];
    for (let idx = 0; idx < mealDishPairs.length; idx += 1) {
      const [mealType, dishName] = mealDishPairs[idx];
      await FoodSample.create({
        tenantId: ids.hoamiTenantId,
        sampleCode: `LM-${todayKey.replaceAll('-', '')}-0${idx + 1}`,
        mealDate: startOfWorkDate(todayKey),
        mealType,
        dishName,
        sampleWeightGram: 150,
        storageTemperature: 4,
        storedBy: ids.users.bep_phuongthao,
        storedByName: 'Nguyễn Phương Thảo',
        sealCode: `NP-0${idx + 1}`,
        witnessName: 'Trần Thu Hà',
        status: 'stored'
      });
    }
    for (const mealType of ['breakfast', 'morningSnack', 'lunch', 'afternoonSnack']) {
      await FoodInspection.create({
        tenantId: ids.hoamiTenantId,
        mealDateKey: todayKey,
        mealDate: startOfWorkDate(todayKey),
        mealType,
        stage: 'ready',
        inspectorId: ids.users.bep_phuongthao,
        inspectorName: 'Nguyễn Phương Thảo'
      });
    }
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  test('E2E-11: Giáo viên gv_thuha xác nhận nhận đủ suất ăn & khay dị ứng, ghi Sổ chăm sóc ngày và phát Thông báo chung lớp MAM-01', async () => {
    // 1. Giáo viên gv_thuha xác nhận lớp MAM-01 đã nhận đủ 2 suất ăn & khay dị ứng từ Bếp
    const receiveRes = await request(app)
      .put(`/api/nutrition/servings/operations/${ids.mam01ClassId}/received`)
      .set('Authorization', `Bearer ${tokens.gv_thuha}`)
      .send({
        date: todayKey,
        count: 2,
        note: 'Lớp MAM-01 đã nhận đủ 2 suất ăn và kiểm tra đúng khay dị ứng riêng của bé Minh Khôi'
      });
    expect(receiveRes.status).toBe(200);
    expect(receiveRes.body.success).toBe(true);
    expect(receiveRes.body.data.receivedCount).toBe(2);
    expect(receiveRes.body.data.receivedAt).toBeTruthy();

    // 2. Vào /daily-care: Ghi nhận Sổ chăm sóc ngày (Ăn - Ngủ - Vệ sinh - Học tập) cho học sinh lớp MAM-01
    const careText = 'Các bé ăn hết suất, ngủ trưa ngoan.';
    const saveCareRes = await request(app)
      .put('/api/class-communication/care-reports')
      .set('Authorization', `Bearer ${tokens.gv_thuha}`)
      .send({
        classroomId: ids.mam01ClassId,
        reportDate: todayKey,
        meals: careText,
        sleep: careText,
        health: 'Vệ sinh rửa tay sạch sẽ, thân nhiệt ổn định.',
        activities: 'Tham gia giờ học tạo hình và vận động vui vẻ.',
        studentNotes: [
          {
            studentId: ids.students.baoNgoc,
            note: 'Trưa nay bé Bảo Ngọc tự xúc ăn rất giỏi và ngủ sâu giấc.'
          }
        ]
      });
    expect(saveCareRes.status).toBe(200);
    expect(saveCareRes.body.success).toBe(true);
    expect(saveCareRes.body.data.meals).toBe(careText);
    expect(saveCareRes.body.meta.notifiedParentCount).toBe(3);

    // 3. Tab "Gửi Thông Báo Chung": Chọn lớp MAM-01, gửi thông báo tới toàn bộ Phụ huynh lớp MAM-01
    const broadcastContent = 'Nhắc phụ huynh chuẩn bị mũ vải cho hoạt động ngoài trời sáng mai.';
    const sendAnnRes = await request(app)
      .post('/api/class-communication/announcements')
      .set('Authorization', `Bearer ${tokens.gv_thuha}`)
      .send({
        classroomId: ids.mam01ClassId,
        classroomIds: [ids.mam01ClassId],
        title: 'Dặn dò chuẩn bị mũ vải hoạt động ngoài trời',
        content: broadcastContent
      });
    expect(sendAnnRes.status).toBe(201);
    expect(sendAnnRes.body.success).toBe(true);
    expect(sendAnnRes.body.meta.classroomCount).toBe(1);
    expect(sendAnnRes.body.meta.notifiedParentCount).toBe(3);

    // Kiểm tra Phụ huynh lớp MAM-01 thực sự nhận được chuông thông báo
    const khoiParentNotifs = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${tokens.parent_khoi}`);
    expect(khoiParentNotifs.status).toBe(200);
    const notifItems = khoiParentNotifs.body.data || [];
    expect(notifItems.some((n) => String(n.message || '').includes(broadcastContent))).toBe(true);
  });

  test('E2E-12: Phụ huynh 0988333444 đổi mật khẩu sang PhuHuynh@2026, xem dữ liệu riêng của bé Bảo Ngọc, thêm Ông nội lấy mã QR đón hôm nay & gửi đơn nghỉ phép được Hiệu trưởng duyệt', async () => {
    // 1. Đăng nhập lần đầu bằng 0988333444 / 12345678
    const firstLoginRes = await request(app)
      .post('/api/auth/login')
      .send({ username: '0988333444', password: '12345678', schoolCode });
    expect(firstLoginRes.status).toBe(200);
    expect(firstLoginRes.body.user.role).toBe('parent');
    const initialToken = firstLoginRes.body.token;
    ids.users.parent_ngoc = firstLoginRes.body.user._id;

    // Đổi mật khẩu sang PhuHuynh@2026 tại /parent-settings (POST /api/auth/me/password)
    const changePwdRes = await request(app)
      .post('/api/auth/me/password')
      .set('Authorization', `Bearer ${initialToken}`)
      .send({
        currentPassword: '12345678',
        newPassword: 'PhuHuynh@2026'
      });
    expect(changePwdRes.status).toBe(200);
    // Phiên trình duyệt hiện tại được cấp ngay JWT mới (authVersion mới) để tiếp tục thao tác mượt mà không bị văng ra
    expect(changePwdRes.body.token).toBeTruthy();

    // Mật khẩu cũ không còn đăng nhập được; token cũ bị vô hiệu hóa nhờ authVersion tăng
    const oldPwdLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: '0988333444', password: '12345678', schoolCode });
    expect(oldPwdLogin.status).toBe(401);

    // Đăng nhập lại mượt mà bằng mật khẩu mới PhuHuynh@2026
    const reloginRes = await request(app)
      .post('/api/auth/login')
      .send({ username: '0988333444', password: 'PhuHuynh@2026', schoolCode });
    expect(reloginRes.status).toBe(200);
    tokens.parent_ngoc = reloginRes.body.token;

    // 2. Xem Danh sách con, Điểm danh, Thực đơn ngày đã công bố & Sổ chăm sóc (cách ly chỉ thấy đúng bé Trần Bảo Ngọc)
    const myChildrenRes = await request(app)
      .get('/api/students')
      .set('Authorization', `Bearer ${tokens.parent_ngoc}`);
    expect(myChildrenRes.status).toBe(200);
    expect(myChildrenRes.body.data).toHaveLength(1);
    expect(myChildrenRes.body.data[0].fullName).toBe('Trần Bảo Ngọc');

    // Cố truy cập hồ sơ hoặc điểm danh của bé Nguyễn Minh Khôi -> Bị chặn 403
    const otherStuDetail = await request(app)
      .get(`/api/students/${ids.students.minhKhoi}`)
      .set('Authorization', `Bearer ${tokens.parent_ngoc}`);
    expect(otherStuDetail.status).toBe(403);

    const otherStuAtt = await request(app)
      .get(`/api/attendance/student/${ids.students.minhKhoi}`)
      .set('Authorization', `Bearer ${tokens.parent_ngoc}`);
    expect(otherStuAtt.status).toBe(403);

    // Xem Điểm danh của bé Trần Bảo Ngọc
    const ngocAttRes = await request(app)
      .get(`/api/attendance/student/${ids.students.baoNgoc}`)
      .set('Authorization', `Bearer ${tokens.parent_ngoc}`);
    expect(ngocAttRes.status).toBe(200);
    expect(ngocAttRes.body.data.length).toBeGreaterThanOrEqual(1);
    expect(ngocAttRes.body.data[0].status).toBe('present');

    // Xem Thực đơn tuần đã công bố của lớp MAM-01
    const menuRes = await request(app)
      .get(`/api/nutrition/menus?classroomId=${ids.mam01ClassId}`)
      .set('Authorization', `Bearer ${tokens.parent_ngoc}`);
    expect(menuRes.status).toBe(200);
    expect(menuRes.body.data.some((m) => String(m._id) === String(ids.publishedMenuId))).toBe(true);

    // Xem Sổ chăm sóc ngày (chỉ thấy nhận xét chung + lưu ý riêng của bé Trần Bảo Ngọc)
    const careRes = await request(app)
      .get(`/api/class-communication/care-reports?classroomId=${ids.mam01ClassId}&dateKey=${todayKey}`)
      .set('Authorization', `Bearer ${tokens.parent_ngoc}`);
    expect(careRes.status).toBe(200);
    expect(careRes.body.data).toHaveLength(1);
    expect(careRes.body.data[0].meals).toBe('Các bé ăn hết suất, ngủ trưa ngoan.');
    expect(careRes.body.data[0].studentNotes.every((n) => String(n.studentId) === String(ids.students.baoNgoc))).toBe(true);

    // 3. Vào /pickups: Thêm người đón ủy quyền "Trần Văn Ông" (Ông nội - 0977555666 - CCCD 6789) và đặt lịch đón hôm nay lấy mã QR hợp lệ
    const savePickerRes = await request(app)
      .post('/api/pickups')
      .set('Authorization', `Bearer ${tokens.parent_ngoc}`)
      .send({
        mode: 'save_authorized_pickers',
        studentId: ids.students.baoNgoc,
        authorizedPickers: [
          {
            fullName: 'Trần Văn Ông',
            relationship: 'Ông nội',
            phone: '0977555666',
            identityCard: '6789'
          }
        ]
      });
    expect(savePickerRes.status).toBe(201);
    const pendingOption = (savePickerRes.body.data.pickerDirectory || []).find(
      (opt) => opt.fullName === 'Trần Văn Ông'
    );
    expect(pendingOption).toBeTruthy();

    const schedulePickupRes = await request(app)
      .post('/api/pickups')
      .set('Authorization', `Bearer ${tokens.parent_ngoc}`)
      .send({
        studentId: ids.students.baoNgoc,
        pickerId: pendingOption.optionValue,
        pickupDate: todayKey,
        expectedPickupTime: '16:30',
        note: 'Ông nội đón bé Bảo Ngọc chiều nay'
      });
    expect(schedulePickupRes.status).toBe(201);
    expect(schedulePickupRes.body.data.pickupQrPayload).toMatch(/^PICKUP:[A-F0-9]+$/);
    sharedState.baoNgocPickupId = schedulePickupRes.body.data._id;
    sharedState.baoNgocQrPayload = schedulePickupRes.body.data.pickupQrPayload;

    // 4. Gửi 1 đơn xin nghỉ phép cho ngày học kế tiếp (Thứ Hai - Thứ Sáu) -> ht_minhtam duyệt đơn nghỉ có phép này
    const leaveReason = 'Gia đình đưa bé đi tiêm nhắc lại vắc-xin';
    const createLeaveRes = await request(app)
      .post('/api/attendance/leave-requests')
      .set('Authorization', `Bearer ${tokens.parent_ngoc}`)
      .send({
        studentId: ids.students.baoNgoc,
        startDate: nextSchoolDayKey,
        endDate: nextSchoolDayKey,
        reason: leaveReason
      });
    expect(createLeaveRes.status).toBe(201);
    sharedState.baoNgocLeaveId = createLeaveRes.body.data._id;

    const approveLeaveRes = await request(app)
      .patch(`/api/attendance/leave-requests/${sharedState.baoNgocLeaveId}/review`)
      .set('Authorization', `Bearer ${tokens.ht_minhtam}`)
      .send({
        decision: 'approved',
        reviewNote: 'Nhà trường đồng ý cho bé nghỉ có phép đi tiêm chủng.'
      });
    expect(approveLeaveRes.status).toBe(200);
    expect(approveLeaveRes.body.data.status).toBe('approved');

    // Xác minh bản ghi điểm danh ngày nghỉ có phép đã tự động được tạo để liên thông hoàn/khấu trừ tiền ăn
    const excusedAtt = await StudentAttendance.findOne({
      tenantId: ids.hoamiTenantId,
      studentId: ids.students.baoNgoc,
      attendanceDateKey: nextSchoolDayKey
    }).lean();
    expect(excusedAtt).toBeTruthy();
    expect(excusedAtt.status).toBe('absent_permission');
  });

  test('E2E-13: Bảo vệ bv_vanhoa quét mã QR đón bé Trần Bảo Ngọc & Giáo viên gv_thuha bấm Ra về bàn giao bé Nguyễn Minh Khôi cho mẹ Nguyễn Thị Mai', async () => {
    // 1. Bảo vệ bv_vanhoa quét mã QR do Ông nội Trần Văn Ông xuất trình tại cổng (/api/guard/qr/resolve)
    const qrResolveRes = await request(app)
      .post('/api/guard/qr/resolve')
      .set('Authorization', `Bearer ${tokens.bv_vanhoa}`)
      .send({ code: sharedState.baoNgocQrPayload });
    expect(qrResolveRes.status).toBe(200);
    expect(qrResolveRes.body.data.type).toBe('pickup');
    expect(qrResolveRes.body.data.pickup.studentName).toBe('Trần Bảo Ngọc');
    expect(qrResolveRes.body.data.pickup.picker.fullName).toBe('Trần Văn Ông');
    // SĐT và CCCD được che an toàn cho Bảo vệ, chỉ hiển thị 4 số cuối
    expect(qrResolveRes.body.data.pickup.picker.phone).toBe('***5666');
    expect(qrResolveRes.body.data.pickup.picker.identityCardLast4).toBe('***6789');
    expect(qrResolveRes.body.data.pickup.isPendingPickerApproval).toBe(true);

    // Bảo vệ xác nhận đã đối chiếu CCCD gốc và bàn giao bé Trần Bảo Ngọc
    const guardConfirmRes = await request(app)
      .patch(`/api/pickups/${sharedState.baoNgocPickupId}/confirm`)
      .set('Authorization', `Bearer ${tokens.bv_vanhoa}`)
      .send({
        identityVerified: true,
        confirmationNote: 'Đã đối chiếu CCCD gốc 4 số cuối 6789 của Ông nội Trần Văn Ông'
      });
    expect(guardConfirmRes.status).toBe(200);
    expect(guardConfirmRes.body.data.status).toBe('confirmed');
    expect(guardConfirmRes.body.data.confirmedAt).toBeTruthy();

    // 2. Giáo viên gv_thuha tại bảng Điểm danh lớp MAM-01 bấm "Ra về" bàn giao bé Nguyễn Minh Khôi cho mẹ Nguyễn Thị Mai
    const rosterRes = await request(app)
      .get(`/api/pickups/class-roster/${ids.mam01ClassId}?pickupDate=${todayKey}`)
      .set('Authorization', `Bearer ${tokens.gv_thuha}`);
    expect(rosterRes.status).toBe(200);
    const khoiRoster = (rosterRes.body.data?.roster || []).find(
      (r) => String(r.studentId) === String(ids.students.minhKhoi)
    );
    expect(khoiRoster).toBeTruthy();
    const motherOpt = (khoiRoster.pickerOptions || []).find((o) => o.fullName === 'Nguyễn Thị Mai');
    expect(motherOpt).toBeTruthy();

    const teacherHandoverRes = await request(app)
      .post('/api/pickups/direct-handover')
      .set('Authorization', `Bearer ${tokens.gv_thuha}`)
      .send({
        studentId: ids.students.minhKhoi,
        pickupDate: todayKey,
        pickerKey: motherOpt.key,
        pickerFullName: motherOpt.fullName,
        pickerPhone: motherOpt.phone,
        pickerRelationship: motherOpt.relationship,
        note: 'Cô Thu Hà bàn giao bé Minh Khôi cho mẹ Nguyễn Thị Mai tại cửa lớp'
      });
    expect(teacherHandoverRes.status).toBe(201);
    expect(teacherHandoverRes.body.data.status).toBe('confirmed');
    expect(teacherHandoverRes.body.data.picker.fullName).toBe('Nguyễn Thị Mai');

    // 3. Kiểm tra cả 2 bé đều ghi nhận giờ Ra về chính xác trên bảng Điểm danh lớp và Phụ huynh nhận được Notification
    const classAttAfterRes = await request(app)
      .get(`/api/attendance/class/${ids.mam01ClassId}?date=${todayKey}`)
      .set('Authorization', `Bearer ${tokens.gv_thuha}`);
    expect(classAttAfterRes.status).toBe(200);
    const attByStuId = new Map(classAttAfterRes.body.data.map((r) => [String(r.studentId), r]));

    const ngocAtt = attByStuId.get(String(ids.students.baoNgoc));
    const khoiAtt = attByStuId.get(String(ids.students.minhKhoi));
    expect(ngocAtt.checkOutTime).toBeTruthy();
    expect(ngocAtt.pickerName).toContain('Trần Văn Ông');
    expect(khoiAtt.checkOutTime).toBeTruthy();
    expect(khoiAtt.pickerName).toContain('Nguyễn Thị Mai');
    sharedState.khoiTodayAttendanceId = khoiAtt._id;
    sharedState.giaHuyTodayAttendanceId = attByStuId.get(String(ids.students.giaHuy))._id;

    // Kiểm tra tổng quan lớp ghi nhận checkedOutCount = 2, stayingCount = 0
    const overviewRes = await request(app)
      .get(`/api/attendance/reports/daily-overview?date=${todayKey}`)
      .set('Authorization', `Bearer ${tokens.gv_thuha}`);
    expect(overviewRes.status).toBe(200);
    const mam01Summary = (overviewRes.body.data?.classes || []).find(
      (c) => String(c.classroomId) === String(ids.mam01ClassId)
    );
    expect(mam01Summary.arrivedCount).toBe(2);
    expect(mam01Summary.checkedOutCount).toBe(2);
    expect(mam01Summary.stayingCount).toBe(0);

    // Kiểm tra chuông báo Phụ huynh của cả 2 bé
    const ngocNotifs = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${tokens.parent_ngoc}`);
    expect(ngocNotifs.status).toBe(200);
    expect(
      (ngocNotifs.body.data || []).some(
        (n) => String(n.title || '').includes('Trần Bảo Ngọc') && String(n.message || '').includes('Trần Văn Ông')
      )
    ).toBe(true);

    const khoiNotifs = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${tokens.parent_khoi}`);
    expect(khoiNotifs.status).toBe(200);
    expect(
      (khoiNotifs.body.data || []).some(
        (n) => String(n.title || '').includes('Nguyễn Minh Khôi') && String(n.message || '').includes('Nguyễn Thị Mai')
      )
    ).toBe(true);
  });

  test('E2E-14: Kế toán trưởng kt_haiyen lập biểu phí & phát hành 3 hóa đơn 3.790.000 đ, thu 100% + thu 1 phần, chi hoàn tiền ăn nghỉ phép, kiểm tra KPI & Sổ quỹ & Cổng phụ huynh', async () => {
    // 1. Lưu biểu phí mẫu lớp MAM-01 (2.500.000 + 990.000 + 300.000 = 3.790.000 đ)
    const saveScheduleRes = await request(app)
      .put('/api/finance/fee-schedules')
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`)
      .send({
        period: billingPeriod,
        classroomId: ids.mam01ClassId,
        tuitionBase: 2500000,
        mealFee: 990000,
        busFee: 0,
        extraFee: 300000,
        discount: 0,
        dueDate: todayKey,
        note: 'Biểu phí chuẩn lớp Mẫu giáo Bé MAM-01'
      });
    expect(saveScheduleRes.status).toBe(200);
    expect(saveScheduleRes.body.data.totalAmount).toBe(3790000);

    // Phát hành hóa đơn tháng cho 3 học sinh lớp MAM-01
    const bulkIssueRes = await request(app)
      .post('/api/finance/tuition/bulk')
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`)
      .send({
        applyToAll: false,
        classroomId: ids.mam01ClassId,
        period: billingPeriod,
        tuitionBase: 2500000,
        mealFee: 990000,
        busFee: 0,
        extraFee: 300000,
        discount: 0,
        dueDate: todayKey,
        deductPriorMeal: false,
        notifyParents: true
      });
    expect(bulkIssueRes.status).toBe(201);
    expect(bulkIssueRes.body.data).toHaveLength(3);
    for (const inv of bulkIssueRes.body.data) {
      expect(inv.totalAmount).toBe(3790000);
      if (inv.studentName === 'Nguyễn Minh Khôi') ids.invoices.minhKhoi = inv._id;
      if (inv.studentName === 'Trần Bảo Ngọc') ids.invoices.baoNgoc = inv._id;
      if (inv.studentName === 'Lê Gia Huy') ids.invoices.giaHuy = inv._id;
    }

    // 2. Thu đủ 100% (3.790.000 đ) hóa đơn Nguyễn Minh Khôi; thu một phần (1.500.000 đ) hóa đơn Trần Bảo Ngọc; Lê Gia Huy chưa thu
    const payKhoiRes = await request(app)
      .post('/api/finance/payment')
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`)
      .set('Idempotency-Key', 'e2e14-pay-khoi-full')
      .send({
        invoiceId: ids.invoices.minhKhoi,
        amount: 3790000,
        method: 'bank_transfer',
        txnRef: 'TXN-HOAMI-KHOI-001',
        note: 'Mẹ Nguyễn Thị Mai chuyển khoản đủ 100% học phí tháng'
      });
    expect(payKhoiRes.status).toBe(201);
    expect(payKhoiRes.body.data.invoice.status).toBe('paid');
    expect(payKhoiRes.body.data.invoice.paidAmount).toBe(3790000);

    const payNgocRes = await request(app)
      .post('/api/finance/payment')
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`)
      .set('Idempotency-Key', 'e2e14-pay-ngoc-partial')
      .send({
        invoiceId: ids.invoices.baoNgoc,
        amount: 1500000,
        method: 'cash',
        note: 'Phụ huynh bé Trần Bảo Ngọc nộp đợt 1 tiền mặt'
      });
    expect(payNgocRes.status).toBe(201);
    expect(payNgocRes.body.data.invoice.status).toBe('partial');
    expect(payNgocRes.body.data.invoice.paidAmount).toBe(1500000);

    // Kiểm tra báo cáo KPI cấp trang FinanceManagement (/api/reports/finance?period=...) trước & sau hoàn phí
    const finReportBeforeRefund = await request(app)
      .get(`/api/reports/finance?period=${billingPeriod}`)
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`);
    expect(finReportBeforeRefund.status).toBe(200);
    expect(finReportBeforeRefund.body.data.totalInvoices).toBe(3);
    expect(finReportBeforeRefund.body.data.totalAmount).toBe(11370000);
    expect(finReportBeforeRefund.body.data.totalPaid).toBe(5290000);
    expect(finReportBeforeRefund.body.data.statusCounts.paid).toBe(1);
    expect(finReportBeforeRefund.body.data.statusCounts.partial).toBe(1);
    expect(finReportBeforeRefund.body.data.statusCounts.unpaid).toBe(1);

    // 3. Kiểm tra & xác nhận chi khoản hoàn trả tiền ăn ngày nghỉ có phép (990.000 / 22 ngày = 45.000 đ/ngày) cho bé Trần Bảo Ngọc
    const createRefundRes = await request(app)
      .post('/api/finance/refund-requests')
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`)
      .send({
        invoiceId: ids.invoices.baoNgoc,
        amount: 45000,
        reason: 'Hoàn trả tiền ăn 01 ngày nghỉ có phép đi tiêm nhắc lại vắc-xin (45.000đ/ngày)'
      });
    expect(createRefundRes.status).toBe(201);
    const refundReqId = createRefundRes.body.data._id;

    // Hiệu trưởng ht_minhtam phê duyệt hoàn phí
    const approveRefundRes = await request(app)
      .patch(`/api/finance/refund-requests/${refundReqId}/review`)
      .set('Authorization', `Bearer ${tokens.ht_minhtam}`)
      .send({
        decision: 'approved',
        reviewNote: 'Đồng ý hoàn tiền ăn ngày nghỉ có phép theo đơn đã duyệt'
      });
    expect(approveRefundRes.status).toBe(200);
    expect(approveRefundRes.body.data.status).toBe('approved');

    // Kế toán kt_haiyen xác nhận chi trả thực tế khoản hoàn tiền ăn
    const payRefundRes = await request(app)
      .post(`/api/finance/refund-requests/${refundReqId}/pay`)
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`)
      .set('Idempotency-Key', 'e2e14-refund-payout-ngoc-01')
      .send({
        paidDate: todayKey,
        method: 'cash',
        documentNumber: 'PC-HOAN-AN-001'
      });
    expect(payRefundRes.status).toBe(200);
    expect(payRefundRes.body.data.request.status).toBe('paid');

    // Kiểm tra lại KPI sau khi hoàn 45.000đ: vẫn giữ chuẩn 1/3 phiếu tất toán đủ & 1 phiếu đóng một phần (1.455.000đ)
    const finReportAfterRefund = await request(app)
      .get(`/api/reports/finance?period=${billingPeriod}`)
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`);
    expect(finReportAfterRefund.status).toBe(200);
    expect(finReportAfterRefund.body.data.statusCounts.paid).toBe(1);
    expect(finReportAfterRefund.body.data.statusCounts.partial).toBe(1);
    expect(finReportAfterRefund.body.data.statusCounts.unpaid).toBe(1);
    expect(finReportAfterRefund.body.data.totalPaid).toBe(5245000);

    // 4. Kiểm tra Sổ quỹ (/api/finance/cashbook) tự động ghi nhận đủ phiếu thu học phí & phiếu chi hoàn tiền ăn
    const cashbookRes = await request(app)
      .get(`/api/finance/cashbook?from=${todayKey}&to=${todayKey}`)
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`);
    expect(cashbookRes.status).toBe(200);
    const cbRows = cashbookRes.body.data || [];
    expect(cbRows.filter((r) => r.source === 'tuition' && r.direction === 'in')).toHaveLength(2);
    expect(cbRows.some((r) => r.source === 'tuition_refund' && r.direction === 'out' && r.amount === 45000)).toBe(true);
    expect(cashbookRes.body.overall.bankIn).toBe(3790000);
    expect(cashbookRes.body.overall.cashIn).toBe(1500000);
    expect(cashbookRes.body.overall.cashOut).toBe(45000);

    // 5. Phụ huynh xem Cổng phụ huynh (/api/finance/tuition/student/:id) thấy số dư cập nhật ngay tức thì
    const parentInvoiceView = await request(app)
      .get(`/api/finance/tuition/student/${ids.students.baoNgoc}`)
      .set('Authorization', `Bearer ${tokens.parent_ngoc}`);
    expect(parentInvoiceView.status).toBe(200);
    expect(parentInvoiceView.body.data).toHaveLength(1);
    expect(parentInvoiceView.body.data[0].totalAmount).toBe(3790000);
    expect(parentInvoiceView.body.data[0].paidAmount).toBe(1455000);
    expect(parentInvoiceView.body.data[0].status).toBe('partial');
  });

  test('E2E-15: hr_thuhuong tính bảng lương tháng -> Kế toán đối soát -> Hiệu trưởng/Admin duyệt -> kt_haiyen chi trả 100% -> Khóa kỳ kế toán chặn HTTP 409', async () => {
    const staffWorkDates = resolveRecentWeekdaysInSameMonth(todayKey, 5);
    const [yearNum, monthNum] = currentMonth.split('-').map(Number);

    // 1. Ghi nhận dữ liệu chấm công nhân sự trong tháng (5 ngày công chuẩn) cho 8 nhân sự trường TRG-HOAMI
    for (const [staffKey, empId] of Object.entries(ids.employees)) {
      for (const workDate of staffWorkDates) {
        const tkRes = await request(app)
          .post('/api/timekeeping/manual-override')
          .set('Authorization', `Bearer ${tokens.hr_thuhuong}`)
          .send({
            employeeId: empId,
            workDate,
            checkInTime: '07:15',
            checkOutTime: '17:00',
            reason: `Chấm công chuẩn tháng Golive ngày ${workDate} cho ${staffKey}`
          });
        expect([200, 201]).toContain(tkRes.status);
      }
    }

    // 2. HR bị chặn 403 trên Bảng tính lương; Kế toán (kt_haiyen) là người tính bảng lương tháng tại /payroll
    const hrForbiddenPayroll = await request(app)
      .post('/api/hr/payroll/generate')
      .set('Authorization', `Bearer ${tokens.hr_thuhuong}`)
      .send({ month: monthNum, year: yearNum });
    expect(hrForbiddenPayroll.status).toBe(403);

    const genPayrollRes = await request(app)
      .post('/api/hr/payroll/generate')
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`)
      .send({ month: monthNum, year: yearNum });
    expect(genPayrollRes.status).toBe(200);
    expect(genPayrollRes.body.data.results).toHaveLength(8);
    expect(genPayrollRes.body.data.errors).toHaveLength(0);

    // Lấy danh sách bảng lương vừa lập -> toàn bộ đang ở trạng thái 'draft' (Dự chi - Chưa chi trả)
    const getDraftPayrollRes = await request(app)
      .get(`/api/hr/payroll?month=${monthNum}&year=${yearNum}`)
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`);
    expect(getDraftPayrollRes.status).toBe(200);
    const draftSheets = getDraftPayrollRes.body.data.payrolls || [];
    expect(draftSheets).toHaveLength(8);
    expect(draftSheets.every((p) => p.status === 'draft')).toBe(true);

    // 3. Kiểm tra nghiêm ngặt luồng 4 bước: HR lập nháp (draft) -> Kế toán đối soát BHXH (reviewed) -> Hiệu trưởng chốt duyệt (confirmed) -> Kế toán chi trả (paid)
    // Thử để kt_haiyen bấm chi trả thẳng khi chưa đối soát & chưa có Hiệu trưởng duyệt -> Bị chặn 403!
    const prematurePay = await request(app)
      .patch(`/api/hr/payroll/${draftSheets[0]._id}/status`)
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`)
      .send({
        status: 'paid',
        paymentMethod: 'bank_transfer',
        paymentReference: 'UNC-PREMATURE',
        paidDate: todayKey
      });
    expect(prematurePay.status).toBe(403);

    // Bước 3a: Kế toán trưởng kt_haiyen đối soát BHXH từng phiếu lương (draft -> reviewed)
    for (const sheet of draftSheets) {
      if ((sheet.deductionShortfall || 0) > 0) {
        // Trường hợp chạy test vào ngày mùng 1-2 đầu tháng (ít hơn 3 ngày công thực tế), Kế toán điều chỉnh tạm mức trích BHXH về 0 để không âm lương gộp
        const adjRes = await request(app)
          .patch(`/api/hr/payroll/${sheet._id}/adjustments`)
          .set('Authorization', `Bearer ${tokens.kt_haiyen}`)
          .send({
            deductions: { insurance: 0 },
            insuranceConfirmed: true,
            insuranceBasisNote: 'Điều chỉnh BHXH đầu kỳ theo số công thực tế'
          });
        expect(adjRes.status).toBe(200);
      }
      const reviewRes = await request(app)
        .patch(`/api/hr/payroll/${sheet._id}/status`)
        .set('Authorization', `Bearer ${tokens.kt_haiyen}`)
        .send({
          status: 'reviewed',
          insuranceConfirmed: true,
          insuranceBasisNote: 'Đối chiếu đúng cấu hình BHXH hợp đồng tháng Golive'
        });
      expect(reviewRes.status).toBe(200);
      expect(reviewRes.body.data.status).toBe('reviewed');
    }

    // Bước 3b: Hiệu trưởng ht_minhtam phê duyệt các phiếu lương (lưu ý: ht_minhtam không được tự duyệt phiếu của chính mình -> 403, admin_hoami duyệt phiếu của Hiệu trưởng)
    for (const sheet of draftSheets) {
      const isPrincipalOwnSheet = String(sheet.employeeId?._id || sheet.employeeId) === String(ids.employees.ht_minhtam);
      if (isPrincipalOwnSheet) {
        const selfApproveTry = await request(app)
          .patch(`/api/hr/payroll/${sheet._id}/status`)
          .set('Authorization', `Bearer ${tokens.ht_minhtam}`)
          .send({ status: 'confirmed' });
        expect(selfApproveTry.status).toBe(403);

        const adminApprovePrincipal = await request(app)
          .patch(`/api/hr/payroll/${sheet._id}/status`)
          .set('Authorization', `Bearer ${tokens.admin_hoami}`)
          .send({ status: 'confirmed' });
        expect(adminApprovePrincipal.status).toBe(200);
        expect(adminApprovePrincipal.body.data.status).toBe('confirmed');
      } else {
        const htApproveRes = await request(app)
          .patch(`/api/hr/payroll/${sheet._id}/status`)
          .set('Authorization', `Bearer ${tokens.ht_minhtam}`)
          .send({ status: 'confirmed' });
        expect(htApproveRes.status).toBe(200);
        expect(htApproveRes.body.data.status).toBe('confirmed');
      }
    }

    // Bước 3c: Kế toán trưởng kt_haiyen xác nhận chi trả 100% toàn bộ 8 phiếu lương (confirmed -> paid)
    for (let i = 0; i < draftSheets.length; i += 1) {
      const sheet = draftSheets[i];
      const payRes = await request(app)
        .patch(`/api/hr/payroll/${sheet._id}/status`)
        .set('Authorization', `Bearer ${tokens.kt_haiyen}`)
        .send({
          status: 'paid',
          paymentMethod: 'bank_transfer',
          paymentReference: `UNC-LUONG-HOAMI-0${i + 1}`,
          paidDate: todayKey
        });
      expect(payRes.status).toBe(200);
      expect(payRes.body.data.status).toBe('paid');
    }

    // Kiểm tra toàn bộ 8/8 phiếu lương đã chuyển sang 'paid' (UI hiển thị "Đã thực chi 100%")
    const paidPayrollRes = await request(app)
      .get(`/api/hr/payroll?month=${monthNum}&year=${yearNum}`)
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`);
    expect(paidPayrollRes.status).toBe(200);
    const finalSheets = paidPayrollRes.body.data.payrolls || [];
    expect(finalSheets).toHaveLength(8);
    expect(finalSheets.every((p) => p.status === 'paid')).toBe(true);

    // 4. kt_haiyen thực hiện "Khóa kỳ kế toán" của tháng hiện tại
    const closePeriodRes = await request(app)
      .post(`/api/finance/accounting-period/${currentMonth}/close`)
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`)
      .send({ reason: 'Hoàn tất đối soát thu học phí, chi hoàn tiền ăn và chi lương tháng Golive' });
    expect(closePeriodRes.status).toBe(200);

    // 5. Thử sửa ngược điểm danh hoặc phát hành/thu/sửa hóa đơn trong tháng đã khóa -> TẤT CẢ PHẢI BỊ CHẶN HTTP 409!
    const editBulkAttLocked = await request(app)
      .post('/api/attendance/bulk')
      .set('Authorization', `Bearer ${tokens.gv_thuha}`)
      .send({
        classroomId: ids.mam01ClassId,
        attendDate: todayKey,
        upsertExisting: true,
        records: [{ studentId: ids.students.giaHuy, status: 'present' }]
      });
    expect(editBulkAttLocked.status).toBe(409);

    const editSingleAttLocked = await request(app)
      .put(`/api/attendance/${sharedState.giaHuyTodayAttendanceId}`)
      .set('Authorization', `Bearer ${tokens.gv_thuha}`)
      .send({ status: 'absent', note: 'Thử sửa điểm danh trong kỳ kế toán đã khóa' });
    expect(editSingleAttLocked.status).toBe(409);

    const issueInvoiceLocked = await request(app)
      .post('/api/finance/tuition')
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`)
      .send({
        studentId: ids.students.giaHuy,
        period: billingPeriod,
        tuitionBase: 2500000,
        mealFee: 990000,
        extraFee: 300000,
        dueDate: todayKey
      });
    expect(issueInvoiceLocked.status).toBe(409);

    const collectPaymentLocked = await request(app)
      .post('/api/finance/payment')
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`)
      .set('Idempotency-Key', 'e2e15-pay-giahuy-locked')
      .send({
        invoiceId: ids.invoices.giaHuy,
        amount: 1000000,
        method: 'cash',
        note: 'Thử thu tiền khi kỳ kế toán đang khóa'
      });
    expect(collectPaymentLocked.status).toBe(409);

    const adjustInvoiceLocked = await request(app)
      .post(`/api/finance/tuition/${ids.invoices.giaHuy}/adjustments`)
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`)
      .set('Idempotency-Key', 'e2e15-adjust-giahuy-locked')
      .send({
        type: 'discount',
        amount: 100000,
        reason: 'Thử điều chỉnh giảm giá hóa đơn trong kỳ đã khóa'
      });
    expect(adjustInvoiceLocked.status).toBe(409);

    // Kế toán tự mở lại kỳ phải bị chặn 403; Hiệu trưởng ht_minhtam mở lại kỳ để E2E-17 kiểm chứng độc lập cơ chế Chốt sổ Bếp
    const ktReopenBlocked = await request(app)
      .post(`/api/finance/accounting-period/${currentMonth}/reopen`)
      .set('Authorization', `Bearer ${tokens.kt_haiyen}`)
      .send({ reason: 'Kế toán tự thử mở lại kỳ đã khóa' });
    expect(ktReopenBlocked.status).toBe(403);

    const htReopenForKitchenTest = await request(app)
      .post(`/api/finance/accounting-period/${currentMonth}/reopen`)
      .set('Authorization', `Bearer ${tokens.ht_minhtam}`)
      .send({ reason: 'Hiệu trưởng mở kỳ để kiểm chứng riêng cơ chế khóa điểm danh khi Bếp chốt sổ ngày E2E-17' });
    expect(htReopenForKitchenTest.status).toBe(200);
  });

  test('E2E-16: Bàn giao Ca Bảo vệ bv_vanhoa -> bv_baoca1 ("Lê Văn Bảo") chuyển từ pending sang accepted kèm dấu thời gian', async () => {
    // 1. Bảo vệ ca sáng bv_vanhoa tra cứu danh sách người nhận ca (/api/guard/receivers) thấy Lê Văn Bảo (bv_baoca1)
    const receiversRes = await request(app)
      .get('/api/guard/receivers')
      .set('Authorization', `Bearer ${tokens.bv_vanhoa}`);
    expect(receiversRes.status).toBe(200);
    const baoReceiver = (receiversRes.body.data || []).find(
      (r) => String(r._id) === String(ids.users.bv_baoca1)
    );
    expect(baoReceiver).toBeTruthy();
    expect(baoReceiver.fullName).toContain('Lê Văn Bảo');

    // bv_vanhoa lập biên bản bàn giao ca sáng cho bv_baoca1
    const createHandoverRes = await request(app)
      .post('/api/guard/handovers')
      .set('Authorization', `Bearer ${tokens.bv_vanhoa}`)
      .send({
        shiftName: 'morning',
        receiverId: ids.users.bv_baoca1,
        keysAndEquipment: '01 bộ chìa khóa cổng chính, 01 máy bộ đàm kênh 1, 01 sổ trực cổng',
        notes: 'Ca sáng an toàn, 02 học sinh lớp MAM-01 đã được phụ huynh & ông nội đón về.'
      });
    expect(createHandoverRes.status).toBe(201);
    expect(createHandoverRes.body.data.status).toBe('pending');
    expect(createHandoverRes.body.data.receiverName).toBe('Lê Văn Bảo');
    const handoverId = createHandoverRes.body.data._id;

    // 2. bv_baoca1 đăng nhập, xem danh sách bàn giao ca và bấm "Xác nhận nhận ca"
    const acceptHandoverRes = await request(app)
      .patch(`/api/guard/handovers/${handoverId}/accept`)
      .set('Authorization', `Bearer ${tokens.bv_baoca1}`)
      .send({
        acceptanceNote: 'Đã kiểm đủ chìa khóa, bộ đàm và tiếp nhận ca chiều.'
      });
    expect(acceptHandoverRes.status).toBe(200);
    expect(acceptHandoverRes.body.data.status).toBe('accepted');
    expect(acceptHandoverRes.body.data.acceptedAt).toBeTruthy();
    expect(String(acceptHandoverRes.body.data.acceptedBy)).toBe(String(ids.users.bv_baoca1));

    // Kiểm tra lịch sử bàn giao cập nhật trạng thái accepted và dấu thời gian hợp lệ
    const listHandoversRes = await request(app)
      .get(`/api/guard/handovers?date=${todayKey}`)
      .set('Authorization', `Bearer ${tokens.bv_baoca1}`);
    expect(listHandoversRes.status).toBe(200);
    const savedHandover = (listHandoversRes.body.data || []).find((h) => String(h._id) === String(handoverId));
    expect(savedHandover).toBeTruthy();
    expect(savedHandover.status).toBe('accepted');
    expect(Number.isNaN(new Date(savedHandover.acceptedAt).getTime())).toBe(false);
  });

  test('E2E-17: bep_phuongthao đối soát suất ăn và Chốt sổ suất ăn cuối ngày -> Kiểm tra chặn sửa/xóa ngược điểm danh của ngày đã chốt bếp (HTTP 409)', async () => {
    // 1. bep_phuongthao mở đối soát cuối ngày (/api/nutrition/servings/reconciliation): Tổng suất báo bếp vs Đã nấu vs Lớp đã nhận
    const reconRes = await request(app)
      .get(`/api/nutrition/servings/reconciliation?date=${todayKey}`)
      .set('Authorization', `Bearer ${tokens.bep_phuongthao}`);
    expect(reconRes.status).toBe(200);
    const report = reconRes.body.data;
    expect(report.totals.planned).toBe(2);
    expect(report.totals.cooked).toBe(2);
    expect(report.totals.delivered).toBe(2);
    expect(report.totals.received).toBe(2);
    expect(report.hasVariance).toBe(false);
    expect(report.blockers).toHaveLength(0);
    expect(report.closing).toBeNull();

    // 2. Gọi API "Chốt sổ suất ăn cuối ngày" (POST /api/nutrition/servings/reconciliation/close)
    const closeKitchenRes = await request(app)
      .post('/api/nutrition/servings/reconciliation/close')
      .set('Authorization', `Bearer ${tokens.bep_phuongthao}`)
      .send({
        date: todayKey,
        leftoverCookedCount: 0,
        disposedCookedCount: 0,
        note: 'Đã đối soát khớp 2/2 suất ăn lớp MAM-01 và hoàn tất lưu mẫu 24h.'
      });
    expect(closeKitchenRes.status).toBe(201);
    expect(closeKitchenRes.body.data.dateKey).toBe(todayKey);

    // 3. Trên ngày CHƯA khóa kỳ kế toán nhưng ĐÃ chốt sổ bếp, thử sửa/xóa ngược điểm danh của ngày đã chốt bếp:
    // 3a. Giáo viên gv_thuha sửa điểm danh hàng loạt (POST /api/attendance/bulk) -> PHẢI CHẶN 409
    const teacherBulkEditBlocked = await request(app)
      .post('/api/attendance/bulk')
      .set('Authorization', `Bearer ${tokens.gv_thuha}`)
      .send({
        classroomId: ids.mam01ClassId,
        attendDate: todayKey,
        upsertExisting: true,
        records: [{ studentId: ids.students.giaHuy, status: 'present' }]
      });
    expect(teacherBulkEditBlocked.status).toBe(409);
    expect(teacherBulkEditBlocked.body.message).toMatch(/Sổ suất ăn Bếp.*đã chốt/i);

    // 3b. Giáo viên gv_thuha cập nhật lẻ bản ghi điểm danh (PUT /api/attendance/:id) -> PHẢI CHẶN 409
    const teacherPutBlocked = await request(app)
      .put(`/api/attendance/${sharedState.giaHuyTodayAttendanceId}`)
      .set('Authorization', `Bearer ${tokens.gv_thuha}`)
      .send({ status: 'present', note: 'Giáo viên thử đổi nghỉ phép sang đi học sau khi Bếp đã chốt sổ' });
    expect(teacherPutBlocked.status).toBe(409);
    expect(teacherPutBlocked.body.message).toMatch(/Sổ suất ăn Bếp.*đã chốt/i);

    // 3c. Hoàn tác điểm danh về cột Chưa điểm danh (PUT /api/attendance/:id resetToUnmarked: true) -> Chặn 409 cho cả Giáo viên & Admin
    const resetUnmarkedBlocked = await request(app)
      .put(`/api/attendance/${sharedState.giaHuyTodayAttendanceId}`)
      .set('Authorization', `Bearer ${tokens.admin_hoami}`)
      .send({ resetToUnmarked: true });
    expect(resetUnmarkedBlocked.status).toBe(409);

    // 3d. Giáo viên thử tạo mới điểm danh lẻ (POST /api/attendance) sau khi Bếp chốt -> PHẢI CHẶN 409
    const teacherSinglePostBlocked = await request(app)
      .post('/api/attendance')
      .set('Authorization', `Bearer ${tokens.gv_thuha}`)
      .send({
        studentId: ids.students.giaHuy,
        status: 'present'
      });
    expect(teacherSinglePostBlocked.status).toBe(409);
    expect(teacherSinglePostBlocked.body.message).toMatch(/Sổ suất ăn Bếp.*đã chốt/i);

    // 3e. Admin xóa bản ghi điểm danh (DELETE /api/attendance/:id) -> PHẢI CHẶN 409
    const adminDeleteBlocked = await request(app)
      .delete(`/api/attendance/${sharedState.giaHuyTodayAttendanceId}`)
      .set('Authorization', `Bearer ${tokens.admin_hoami}`);
    expect(adminDeleteBlocked.status).toBe(409);
    expect(adminDeleteBlocked.body.message).toMatch(/đã chốt suất ăn bếp/i);

    // 3f. Thử duyệt đơn xin nghỉ phép trùng ngày Bếp đã chốt sổ (todayKey) -> PHẢI CHẶN 409 để bảo toàn số liệu suất ăn
    const lateLeaveOnClosedDay = await request(app)
      .post('/api/attendance/leave-requests')
      .set('Authorization', `Bearer ${tokens.parent_ngoc}`)
      .send({
        studentId: ids.students.baoNgoc,
        startDate: todayKey,
        endDate: todayKey,
        reason: 'Xin nghỉ muộn vào cuối ngày sau khi Bếp đã chốt sổ suất ăn'
      });
    if (lateLeaveOnClosedDay.status === 201) {
      const reviewClosedKitchenLeave = await request(app)
        .patch(`/api/attendance/leave-requests/${lateLeaveOnClosedDay.body.data._id}/review`)
        .set('Authorization', `Bearer ${tokens.ht_minhtam}`)
        .send({ decision: 'approved' });
      expect(reviewClosedKitchenLeave.status).toBe(409);
      expect(reviewClosedKitchenLeave.body.message).toMatch(/Sổ suất ăn Bếp.*đã chốt/i);
    }
  });

  test('E2E-18: Tổng phụ trách tpt_hoanglan mở Báo cáo chuyên cần & Vắng lớp MAM-01 kéo qua Thứ Bảy / Chủ Nhật khớp tuyệt đối với bảng Kanban', async () => {
    // Lấy mốc ngày kéo qua cả Thứ Bảy & Chủ Nhật (từ Thứ Hai tuần hiện tại đến Chủ Nhật cuối tuần, không bao gồm ngày nghỉ phép tuần tới)
    // Để kiểm chứng chính xác không bị lệch bởi Thứ Bảy / Chủ Nhật:
    // Trong ngày todayKey, lớp MAM-01 có đúng 3 học sinh: 2 đi học (present) + 0 đi muộn (late) + 1 nghỉ có phép (absent_permission) + 0 vắng không phép (absent)
    // => Tỷ lệ chuyên cần chuẩn trên Kanban = (2 / 3) * 100 = 66.7%
    const mondayKey = resolveMondayOfWeek(todayKey);
    const prevSaturdayKey = addWorkDays(mondayKey, -2); // Luôn bao phủ trọn Thứ Bảy & Chủ Nhật liền trước mà không dính nextSchoolDayKey ở tương lai

    // 1. Gọi báo cáo chỉ trong đúng ngày todayKey
    const singleDayReportRes = await request(app)
      .get(`/api/attendance/reports/absence?classroomId=${ids.mam01ClassId}&startDate=${todayKey}&endDate=${todayKey}`)
      .set('Authorization', `Bearer ${tokens.tpt_hoanglan}`);
    expect(singleDayReportRes.status).toBe(200);

    // 2. Gọi báo cáo kéo qua cả Thứ Bảy & Chủ Nhật (prevSaturdayKey -> todayKey) để xác minh ngày nghỉ cuối tuần không làm sai tỷ lệ chuyên cần
    const fullWeekWithWeekendRes = await request(app)
      .get(`/api/attendance/reports/absence?classroomId=${ids.mam01ClassId}&startDate=${prevSaturdayKey}&endDate=${todayKey}`)
      .set('Authorization', `Bearer ${tokens.tpt_hoanglan}`);
    expect(fullWeekWithWeekendRes.status).toBe(200);

    // Đối chiếu với dữ liệu Kanban lớp học của ngày hôm nay
    const kanbanOverviewRes = await request(app)
      .get(`/api/attendance/reports/daily-overview?date=${todayKey}`)
      .set('Authorization', `Bearer ${tokens.tpt_hoanglan}`);
    expect(kanbanOverviewRes.status).toBe(200);
    const kanbanClass = (kanbanOverviewRes.body.data?.classes || []).find(
      (c) => String(c.classroomId) === String(ids.mam01ClassId)
    );

    const weekTotals = fullWeekWithWeekendRes.body.data.totals;
    expect(weekTotals.present).toBe(kanbanClass.presentCount); // 2
    expect(weekTotals.late).toBe(kanbanClass.lateCount); // 0
    expect(weekTotals.attended).toBe(kanbanClass.arrivedCount); // 2
    expect(weekTotals.permitted).toBe(kanbanClass.absentPermissionCount); // 1
    expect(weekTotals.absent).toBe(kanbanClass.absentUnexcusedCount); // 0
    expect(weekTotals.totalRecords).toBe(3);
    expect(weekTotals.attendanceRate).toBe(66.7);

    // Khẳng định tỷ lệ chuyên cần khi khoảng lọc kéo qua Thứ Bảy / Chủ Nhật KHỚP TUYỆT ĐỐI với ngày thực học (không bị chia mẫu số cho T7/CN)
    expect(weekTotals).toEqual(singleDayReportRes.body.data.totals);
  });

  test('E2E-19: admin_hoami phát Thông báo nội bộ toàn trường TRG-HOAMI -> gv_thuha & bep_phuongthao nhận tin, nhân sự TRG-SAOMAI hoàn toàn không nhận', async () => {
    const noticeTitle = 'Lịch họp giao ban tổng kết tháng vào 16h45 Thứ Sáu';
    const noticeBody = 'Đề nghị toàn thể cán bộ, giáo viên, nhân viên trường Mầm non Họa Mi có mặt đầy đủ tại phòng Hội đồng lúc 16h45 Thứ Sáu.';

    // 1. admin_hoami phát thông báo nội bộ gửi toàn bộ các vai trò nhân sự trong trường TRG-HOAMI
    const broadcastRes = await request(app)
      .post('/api/hr/internal/announcements')
      .set('Authorization', `Bearer ${tokens.admin_hoami}`)
      .send({
        category: 'general',
        priority: 'high',
        title: noticeTitle,
        message: noticeBody,
        roles: ['principal', 'hr', 'teacher', 'accountant', 'chef', 'guard'],
        requestId: 'e2e19-hoami-monthly-briefing-01'
      });
    expect([200, 201]).toContain(broadcastRes.status);
    expect(broadcastRes.body.data.recipientCount).toBe(8);

    // 2. Kiểm tra gv_thuha và bep_phuongthao (thuộc TRG-HOAMI) đều nhận được Thông báo nội bộ & Chuông báo
    for (const staffKey of ['gv_thuha', 'bep_phuongthao']) {
      const myAnnRes = await request(app)
        .get('/api/hr/internal/my-announcements')
        .set('Authorization', `Bearer ${tokens[staffKey]}`);
      expect(myAnnRes.status).toBe(200);
      expect((myAnnRes.body.data || []).some((a) => a.title === noticeTitle)).toBe(true);

      const myBellRes = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${tokens[staffKey]}`);
      expect(myBellRes.status).toBe(200);
      expect(
        (myBellRes.body.data || []).some(
          (n) => String(n.title || '').includes(noticeTitle) && n.link === '/internal-notices'
        )
      ).toBe(true);
    }

    // 3. Kiểm tra nhân sự thuộc trường khác (gv_saomai - TRG-SAOMAI) hoàn toàn KHÔNG nhận được thông báo hay chuông báo này!
    const saomaiAnnRes = await request(app)
      .get('/api/hr/internal/my-announcements')
      .set('Authorization', `Bearer ${tokens.gv_saomai}`);
    expect(saomaiAnnRes.status).toBe(200);
    expect(saomaiAnnRes.body.data).toHaveLength(0);

    const saomaiBellRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${tokens.gv_saomai}`);
    expect(saomaiBellRes.status).toBe(200);
    expect((saomaiBellRes.body.data || []).some((n) => String(n.title || '').includes(noticeTitle))).toBe(false);

    // Kiểm tra trực tiếp trong DB Notification của thông báo này chỉ gắn đúng tenantId của TRG-HOAMI
    const crossTenantNotifCount = await Notification.countDocuments({
      tenantId: ids.saomaiTenantId,
      title: { $regex: 'Lịch họp giao ban tổng kết tháng' }
    });
    expect(crossTenantNotifCount).toBe(0);
  });

  test('E2E-20: Super Admin giám sát danh sách trường tại /multi-school -> Quota TRG-HOAMI (Phân hiệu 2/3, Học sinh 3/300, Nhân sự 8/80) chuẩn xác & không lộ PII nhạy cảm', async () => {
    const overviewRes = await request(app)
      .get('/api/multi-school/schools')
      .set('Authorization', `Bearer ${superToken}`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.success).toBe(true);

    const schools = overviewRes.body.data?.schools || [];
    const hoamiRow = schools.find((s) => s.code === schoolCode);
    expect(hoamiRow).toBeTruthy();

    // 1. Kiểm tra chỉ số thực tế vs Quota cấp phép của TRG-HOAMI: Phân hiệu 2/3, Học sinh 3/300, Nhân sự 8/80
    expect(hoamiRow.activeCampusCount).toBe(2);
    expect(hoamiRow.quotas.maxCampuses).toBe(3);

    expect(hoamiRow.studentCount).toBe(3);
    expect(hoamiRow.quotas.maxStudents).toBe(300);

    expect(hoamiRow.staffCount).toBe(8);
    expect(hoamiRow.quotas.maxStaff).toBe(80);

    // 2. Rà quét toàn bộ JSON trả về cho màn hình tổng quan /multi-school: KHÔNG làm lộ PII học sinh, SĐT phụ huynh, CCCD, mức lương nhân sự hay passwordHash / webhookSecret
    const rawPayloadJson = JSON.stringify(overviewRes.body);
    const forbiddenSensitiveStrings = [
      'Nguyễn Minh Khôi',
      'Trần Bảo Ngọc',
      'Lê Gia Huy',
      '0988111222',
      '0988333444',
      '0988555666',
      '0977555666',
      '001185001001',
      '001190001002',
      '001194001004',
      'passwordHash',
      '$2a$',
      '$2b$',
      '18000000',
      '14000000'
    ];
    for (const secret of forbiddenSensitiveStrings) {
      expect(rawPayloadJson.includes(secret)).toBe(false);
    }
    expect(hoamiRow.webhookSecret).toBeUndefined();
  });
});
