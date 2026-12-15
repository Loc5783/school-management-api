'use strict';

/**
 * @fileoverview Bộ kiểm thử tích hợp thực tế UAT cho vai trò Tổng phụ trách / Quản lý Chuyên môn
 * (`tpt_hoanglan`, `role="teacher"`, `position="general_supervisor"`): TPT-01 đến TPT-10.
 *
 * Bao phủ đầy đủ 10 kịch bản:
 * - TPT-01: Đăng nhập tpt_hoanglan, kiểm tra position/role badge, Sidebar & thống kê toàn trường trên /dashboard.
 * - TPT-02: Tạo mới lớp LA-01 (5-6 tuổi, sĩ số 30), sửa sĩ số 30 -> 32 và phân công giáo viên lớp không lỗi 403.
 * - TPT-03: Nhân bản món chuẩn Bộ Y tế ("Nước cam sành tươi pha ấm") thành món riêng của trường và chỉnh sửa thành công.
 * - TPT-04: Giám sát toàn bộ các tab Lưu mẫu 24h (QĐ 1246/BYT), Kho & Hạn dùng, Đối tác NCC VSATTP, Lưu trữ Thực đơn & Suất ăn sạch lỗi 403.
 * - TPT-05: Theo dõi sĩ số đi học / vắng mặt toàn bộ các lớp trong trường và lọc theo từng phân hiệu (/attendance & /attendance/reports).
 * - TPT-06: Tạo phiếu đề xuất vật tư hoạt động ("Bộ học cụ vận động ngoài trời khối Mẫu giáo", SL 2 × 1.200.000 = 2.400.000 đ).
 * - TPT-07: Xem Tổng quan Dị ứng Toàn trường (gộp chuẩn Giáp xác & Sữa bò) và kiểm tra tương thích / duyệt thực đơn tuần.
 * - TPT-08: Chặn cứng truy cập trái quyền Tài chính, Sổ quỹ Kế toán, Bảng lương & Hồ sơ Nhân sự (HTTP 403).
 * - TPT-09: Tra cứu học sinh toàn trường theo Khối tuổi, Lớp học, Phân hiệu và từ khóa không dấu "minh khoi".
 * - TPT-10: Hỗ trợ đầy đủ 6 nhóm tuổi mầm non chuẩn Bộ GD&ĐT (6-12m, 1-2, 2-3, 3-4, 4-5, 5-6) với nhãn tiếng Việt rõ ràng.
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.PLATFORM_JWT_SECRET = 'platform-test-secret-long-enough-for-superadmin-12345';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(180000);

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');

const assembleSaasApp = require('../../src/saas/assembleSaasApp');
const PlatformAdmin = require('../../src/models/zone1_system/PlatformAdmin');
const Dish = require('../../src/models/zone5_nutrition/Dish');
const { generatePlatformAdminToken } = require('../../src/saas/utils/saasJwt');
const { ALL_ENABLED_MODULES } = require('../../src/services/superAdminControlService');
const { ensurePlatformNutritionLibrarySeeded } = require('../../src/services/platformNutritionLibraryService');
const { getWorkDate, addWorkDays } = require('../../src/utils/dateHelpers');

const FIXED_SCHOOL_MORNING_ISO = '2026-12-11T07:30:00+07:00';

const resolveMondayOfWeek = (workDate) => {
  const [y, m, d] = workDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  return addWorkDays(workDate, diffToMonday);
};

describe('UAT Tổng phụ trách (tpt_hoanglan): TPT-01 -> TPT-10 trên trường TRG-HOAMI', () => {
  let mongoServer;
  let app;
  let superToken;

  const schoolCode = 'TRG-HOAMI';
  let tenantId;
  let workDate;
  let weekMonday;

  const tokens = {};
  const users = {};
  const classes = {};
  const students = {};

  const loginSchoolUser = (identifier, password) =>
    request(app).post('/api/auth/login').send({
      username: identifier,
      password,
      schoolCode
    });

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
      username: 'superadmin_tpt_uat',
      passwordHash: await bcrypt.hash('SuperAdmin@2026Strong!', 10),
      totpSecret: 'JBSWY3DPEHPK3PXP',
      role: 'platform_lead',
      status: 'active'
    });
    superToken = generatePlatformAdminToken(superAdmin);

    // Seed kho món chuẩn Bộ Y tế (bao gồm món nước cam / món chuẩn hệ thống)
    await ensurePlatformNutritionLibrarySeeded({ force: true });

    // 1. Khởi tạo trường TRG-HOAMI với quota 3 phân hiệu
    const createSchoolRes = await request(app)
      .post('/api/multi-school/schools')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: schoolCode,
        name: 'Trường Mầm non Họa Mi Kindexa',
        contactPhone: '02438886868',
        contactEmail: 'vanphong@hoamikindexa.edu.vn',
        address: '18 Hoàng Đạo Thúy, Cầu Giấy, Hà Nội',
        representativeName: 'Nguyễn Thị Minh Tâm',
        subscriptionPlan: 'professional',
        enabledModules: [...ALL_ENABLED_MODULES],
        quotas: { maxCampuses: 3, maxStudents: 300, maxStaff: 80 },
        adminUsername: 'admin_hoami',
        adminPassword: 'SchoolAdmin@2026',
        adminFullName: 'Quản trị trường Họa Mi',
        adminPhone: '0912000111',
        adminEmail: 'admin@hoamikindexa.edu.vn'
      });
    expect(createSchoolRes.status).toBe(201);
    tenantId = createSchoolRes.body.data.school._id;

    const adminLogin = await loginSchoolUser('admin_hoami', 'SchoolAdmin@2026');
    expect(adminLogin.status).toBe(200);
    tokens.admin = adminLogin.body.token;

    // 2. Cấu hình 2 phân hiệu: Phân hiệu Trung tâm (CS-CHINH) và Phân hiệu Nam (PH-NAM)
    const renameMainRes = await request(app)
      .put('/api/system/campuses/CS-CHINH')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        name: 'Phân hiệu Trung tâm',
        address: '18 Hoàng Đạo Thúy, Cầu Giấy, Hà Nội',
        phone: '02438886868',
        openTime: '07:00',
        closeTime: '16:30',
        maxClassrooms: 20,
        isActive: true
      });
    expect(renameMainRes.status).toBe(200);

    const createSouthCampusRes = await request(app)
      .post(`/api/multi-school/schools/${tenantId}/campuses`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: 'PH-NAM',
        name: 'Phân hiệu Nam',
        address: '88 Nguyễn Tuân, Thanh Xuân, Hà Nội',
        phone: '02439998686',
        openTime: '07:00',
        closeTime: '16:30',
        maxClassrooms: 15,
        isActive: true
      });
    expect(createSouthCampusRes.status).toBe(201);

    // 3. Tạo nhân sự & tài khoản: Tổng phụ trách tpt_hoanglan (role="teacher", position="general_supervisor"),
    // Giáo viên chủ nhiệm gv_thuha, Giáo viên phụ gv_minhanh, Bếp trưởng bep_phuongthao
    const staffConfigs = [
      {
        key: 'tpt',
        employeeCode: 'NV002',
        fullName: 'Hoàng Thị Lan',
        phone: '0912000222',
        email: 'tpt_hoanglan@hoamikindexa.edu.vn',
        position: 'general_supervisor',
        departmentCode: 'SUBJECT_COORDINATION',
        campus: 'Phân hiệu Trung tâm',
        accountUsername: 'tpt_hoanglan',
        accountRole: 'teacher'
      },
      {
        key: 'gv_thuha',
        employeeCode: 'NV004',
        fullName: 'Trần Thu Hà',
        phone: '0912000444',
        email: 'gv_thuha@hoamikindexa.edu.vn',
        position: 'teacher',
        departmentCode: 'KINDERGARTEN_BLOCK',
        campus: 'Phân hiệu Trung tâm',
        accountUsername: 'gv_thuha',
        accountRole: 'teacher'
      },
      {
        key: 'gv_minhanh',
        employeeCode: 'NV008',
        fullName: 'Phạm Minh Anh',
        phone: '0912000888',
        email: 'gv_minhanh@hoamikindexa.edu.vn',
        position: 'teacher',
        departmentCode: 'KINDERGARTEN_BLOCK',
        campus: 'Phân hiệu Nam',
        accountUsername: 'gv_minhanh',
        accountRole: 'teacher'
      },
      {
        key: 'chef',
        employeeCode: 'NV005',
        fullName: 'Đỗ Phương Thảo',
        phone: '0912000555',
        email: 'bep_phuongthao@hoamikindexa.edu.vn',
        position: 'head_chef',
        departmentCode: 'BOARDING_KITCHEN',
        campus: 'Phân hiệu Trung tâm',
        accountUsername: 'bep_phuongthao',
        accountRole: 'chef'
      }
    ];

    for (const item of staffConfigs) {
      const { key, ...payload } = item;
      const empRes = await request(app)
        .post('/api/hr/employees')
        .set('Authorization', `Bearer ${tokens.admin}`)
        .send({
          ...payload,
          gender: 'female',
          baseSalary: 9500000,
          createAccount: true,
          accountPassword: 'MatKhau@2026'
        });
      expect(empRes.status).toBe(201);
      const loginRes = await loginSchoolUser(payload.accountUsername, 'MatKhau@2026');
      expect(loginRes.status).toBe(200);
      tokens[key] = loginRes.body.token;
      users[key] = loginRes.body.user;
    }

    // 4. Tạo 2 lớp nền ở 2 phân hiệu khác nhau (MAM-01 khối 3-4 ở Phân hiệu Trung tâm; CHOI-01 khối 4-5 ở Phân hiệu Nam)
    const mam01Res = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        name: 'MAM-01',
        fullName: 'Lớp Mẫu giáo Bé Mầm 1',
        ageGroup: '3-4',
        schoolYear: '2026-2027',
        campus: 'Phân hiệu Trung tâm',
        maxSize: 25
      });
    expect(mam01Res.status).toBe(201);
    classes.mam01 = mam01Res.body.data;

    // Gán cô Trần Thu Hà chỉ phụ trách MAM-01 (để đối chiếu phạm vi với Tổng phụ trách)
    const assignHaRes = await request(app)
      .put(`/api/classrooms/${classes.mam01._id}/homeroom-teacher`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ teacherId: users.gv_thuha._id || users.gv_thuha.id });
    expect(assignHaRes.status).toBe(200);
    // Đăng nhập lại gv_thuha sau khi tăng assignmentVersion
    tokens.gv_thuha = (await loginSchoolUser('gv_thuha', 'MatKhau@2026')).body.token;

    const choi01Res = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        name: 'CHOI-01',
        fullName: 'Lớp Mẫu giáo Nhỡ Chồi 1',
        ageGroup: '4-5',
        schoolYear: '2026-2027',
        campus: 'Phân hiệu Nam',
        maxSize: 28
      });
    expect(choi01Res.status).toBe(201);
    classes.choi01 = choi01Res.body.data;

    // 5. Thêm học sinh vào cả 2 lớp (có Nguyễn Minh Khôi dị ứng Tôm + Cua, Trần Bảo Ngọc dị ứng Sữa bò ở MAM-01, và Vũ Quốc Anh ở CHOI-01)
    const khRes = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        fullName: 'Nguyễn Minh Khôi',
        birthDate: '2023-03-15',
        gender: 'male',
        classroomId: classes.mam01._id,
        address: '18 Hoàng Đạo Thúy, Cầu Giấy',
        parents: [{ fullName: 'Nguyễn Thị Mai', relationship: 'mother', phone: '0988111222', isEmergencyContact: true }],
        allergies: [
          { allergen: 'Tôm', severity: 'severe', note: 'Nổi mề đay toàn thân' },
          { allergen: 'Cua', severity: 'severe', note: 'Dị ứng chéo giáp xác' }
        ],
        parentalConsent: { consented: true, consentMethod: 'paper_signed' }
      });
    expect(khRes.status).toBe(201);
    students.minhKhoi = khRes.body.data;

    const bnRes = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        fullName: 'Trần Bảo Ngọc',
        birthDate: '2023-06-20',
        gender: 'female',
        classroomId: classes.mam01._id,
        address: '25 Lê Văn Lương, Thanh Xuân',
        parents: [{ fullName: 'Phạm Thu Trang', relationship: 'mother', phone: '0988333444', isEmergencyContact: true }],
        allergies: [{ allergen: 'Sữa bò', severity: 'moderate', note: 'Bất dung nạp đạm sữa bò' }],
        parentalConsent: { consented: true, consentMethod: 'paper_signed' }
      });
    expect(bnRes.status).toBe(201);
    students.baoNgoc = bnRes.body.data;

    const qaRes = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        fullName: 'Vũ Quốc Anh',
        birthDate: '2022-05-10',
        gender: 'male',
        classroomId: classes.choi01._id,
        address: '88 Nguyễn Tuân, Thanh Xuân',
        parents: [{ fullName: 'Vũ Văn Hùng', relationship: 'father', phone: '0988777999', isEmergencyContact: true }],
        parentalConsent: { consented: true, consentMethod: 'paper_signed' }
      });
    expect(qaRes.status).toBe(201);
    students.quocAnh = qaRes.body.data;

    // 6. Ghi nhận dữ liệu điểm danh ở cả 2 phân hiệu cho hôm nay (MAM-01: 1 có mặt, 1 nghỉ có phép; CHOI-01: 1 đi muộn)
    const attMamRes = await request(app)
      .post('/api/attendance/bulk')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        classroomId: classes.mam01._id,
        attendDate: workDate,
        upsertExisting: true,
        records: [
          { studentId: students.minhKhoi._id, status: 'present', note: 'Đi học đúng giờ' },
          { studentId: students.baoNgoc._id, status: 'absent_permission', note: 'Xin nghỉ đi khám răng' }
        ]
      });
    expect([200, 201]).toContain(attMamRes.status);

    const attChoiRes = await request(app)
      .post('/api/attendance/bulk')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        classroomId: classes.choi01._id,
        attendDate: workDate,
        upsertExisting: true,
        records: [{ studentId: students.quocAnh._id, status: 'late', note: 'Mưa lớn đến muộn 10 phút' }]
      });
    expect([200, 201]).toContain(attChoiRes.status);
  });

  afterAll(async () => {
    jest.useRealTimers();
    await mongoose.disconnect();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  test('TPT-01 (/dashboard - RBAC): Đăng nhập tpt_hoanglan hiển thị đúng nhãn "Quản lý Chuyên môn / Tổng phụ trách", menu Sidebar chuyên môn và thống kê toàn trường', async () => {
    const loginRes = await loginSchoolUser('tpt_hoanglan', 'MatKhau@2026');
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.role).toBe('teacher');
    expect(loginRes.body.user.position).toBe('general_supervisor');
    expect(loginRes.body.user.employeeInfo?.position).toBe('general_supervisor');

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${tokens.tpt}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.role).toBe('teacher');
    expect(meRes.body.data.position).toBe('general_supervisor');
    expect(meRes.body.data.employeeInfo?.position).toBe('general_supervisor');

    // /api/reports/dashboard trả về thống kê TOÀN TRƯỜNG (3 học sinh, 2 lớp) cho Tổng phụ trách nhưng ẩn doanh thu tài chính
    const dashRes = await request(app)
      .get('/api/reports/dashboard')
      .set('Authorization', `Bearer ${tokens.tpt}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.summary.totalStudents).toBe(3);
    expect(dashRes.body.data.summary.totalClassrooms).toBe(2);
    expect(dashRes.body.data.summary.attendedToday).toBe(2); // 1 present + 1 late
    expect(dashRes.body.data.summary.todayRevenue).toBe(0);

    // Đối chiếu cấu hình nhãn Topbar & Sidebar trong mã nguồn Frontend
    const roleConfigSrc = fs.readFileSync(
      path.resolve(__dirname, '../../../frontend/src/utils/roleWorkspaceConfig.js'),
      'utf8'
    );
    const appShellSrc = fs.readFileSync(
      path.resolve(__dirname, '../../../frontend/src/components/AppShell.jsx'),
      'utf8'
    );
    expect(roleConfigSrc).toContain("general_supervisor: 'Quản lý Chuyên môn / Tổng phụ trách'");
    expect(appShellSrc).toContain("label: 'TỔNG PHỤ TRÁCH & CHUYÊN MÔN'");
    expect(appShellSrc).toContain("label: 'Quản lý Khung Lớp học'");
    expect(appShellSrc).toContain("label: 'Điểm danh & Sĩ số các lớp'");
    expect(appShellSrc).toContain("label: 'Duyệt Thực đơn & Lưu mẫu Bếp'");
    expect(appShellSrc).toContain("label: 'Tra cứu Hồ sơ học sinh'");
  });

  test('TPT-02 (/classrooms): Tổng phụ trách tạo lớp LA-01 (5-6 tuổi, sĩ số 30), sửa sĩ số -> 32 và phân công giáo viên không bị lỗi 403', async () => {
    // Đối chứng: Giáo viên đứng lớp thường (gv_thuha) tạo lớp bị chặn 403
    const regularTeacherBlocked = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.gv_thuha}`)
      .send({
        name: 'LOP-CHAN',
        fullName: 'Lớp Giáo viên thường thử tạo',
        ageGroup: '5-6',
        schoolYear: '2026-2027',
        campus: 'Phân hiệu Trung tâm',
        maxSize: 25
      });
    expect(regularTeacherBlocked.status).toBe(403);

    // 1. Tổng phụ trách tpt_hoanglan tạo lớp LA-01 thành công (201)
    const createLa01Res = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.tpt}`)
      .send({
        name: 'LA-01',
        fullName: 'Lớp Mẫu giáo Lớn Lá 1',
        ageGroup: '5-6',
        schoolYear: '2026-2027',
        campus: 'Phân hiệu Trung tâm',
        maxSize: 30
      });
    expect(createLa01Res.status).toBe(201);
    expect(createLa01Res.body.data.name).toBe('LA-01');
    expect(createLa01Res.body.data.maxSize).toBe(30);
    classes.la01 = createLa01Res.body.data;

    // 2. Sửa sĩ số tối đa 30 -> 32 thành công (200)
    const updateLa01Res = await request(app)
      .put(`/api/classrooms/${classes.la01._id}`)
      .set('Authorization', `Bearer ${tokens.tpt}`)
      .send({
        name: 'LA-01',
        fullName: 'Lớp Mẫu giáo Lớn Lá 1',
        ageGroup: '5-6',
        schoolYear: '2026-2027',
        campus: 'Phân hiệu Trung tâm',
        maxSize: 32
      });
    expect(updateLa01Res.status).toBe(200);
    expect(updateLa01Res.body.data.maxSize).toBe(32);

    // 3. Lấy danh sách giáo viên ứng viên & phân công giáo viên chủ nhiệm lớp LA-01 không lỗi 403
    const candidatesRes = await request(app)
      .get('/api/classrooms/teacher-candidates')
      .set('Authorization', `Bearer ${tokens.tpt}`);
    expect(candidatesRes.status).toBe(200);

    const assignRes = await request(app)
      .put(`/api/classrooms/${classes.la01._id}/homeroom-teacher`)
      .set('Authorization', `Bearer ${tokens.tpt}`)
      .send({ teacherId: users.gv_minhanh._id || users.gv_minhanh.id });
    expect(assignRes.status).toBe(200);
  });

  test('TPT-03 (/nutrition?tab=dishes): Tổng phụ trách nhân bản món chuẩn Bộ Y tế "Nước cam sành tươi pha ấm" thành món riêng trường và chỉnh sửa thành công', async () => {
    // Tìm món "Nước cam" trong kho món chuẩn Bộ Y tế (hoặc lấy món chuẩn đầu tiên nếu đổi tên)
    let systemDish = await Dish.findOne({
      isSystemTemplate: true,
      name: { $regex: /nước cam/i }
    }).lean();
    if (!systemDish) {
      systemDish = await Dish.findOne({ isSystemTemplate: true }).lean();
    }
    expect(systemDish).toBeTruthy();

    // 1. Bấm "Nhân bản & Tùy chỉnh" -> "Lưu bản nhân bản riêng của trường" (POST /api/nutrition/dishes/:id/clone-to-school)
    const cloneRes = await request(app)
      .post(`/api/nutrition/dishes/${systemDish._id}/clone-to-school`)
      .set('Authorization', `Bearer ${tokens.tpt}`)
      .send({
        name: 'Nước cam sành tươi pha ấm (Riêng của trường)',
        servingSizeGram: 160
      });
    expect(cloneRes.status).toBe(201);
    const clonedDish = cloneRes.body.data;
    expect(clonedDish.isSystemTemplate).toBe(false);
    expect(String(clonedDish.tenantId)).toBe(String(tenantId));
    expect(clonedDish.name).toBe('Nước cam sành tươi pha ấm (Riêng của trường)');

    // 2. Mở sửa lại món riêng vừa nhân bản (PUT /api/nutrition/dishes/:id) -> HTTP 200, không lỗi 403
    const editClonedRes = await request(app)
      .put(`/api/nutrition/dishes/${clonedDish._id}`)
      .set('Authorization', `Bearer ${tokens.tpt}`)
      .send({
        name: 'Nước cam sành tươi pha ấm ít đường (Riêng trường Họa Mi)',
        category: clonedDish.category,
        calories: Math.max(Number(clonedDish.calories) || 65, 65),
        protein: Number(clonedDish.protein) || 1,
        fat: Number(clonedDish.fat) || 0.3,
        carbs: Number(clonedDish.carbs) || 14,
        servingSizeGram: 180
      });
    expect(editClonedRes.status).toBe(200);
    expect(editClonedRes.body.data.isSystemTemplate).toBe(false);
    expect(editClonedRes.body.data.servingSizeGram).toBe(180);
  });

  test('TPT-04 (/nutrition): Giám sát Lưu mẫu 24h (QĐ 1246/BYT), Kho & Hạn dùng, Đối tác NCC VSATTP và Lưu trữ Thực đơn & Suất ăn không có bất kỳ lỗi 403 nào', async () => {
    // Gọi song song toàn bộ các API dữ liệu của cả 6 tab trên màn hình /nutrition với token tpt_hoanglan
    const endpoints = [
      '/api/nutrition/classrooms',
      '/api/nutrition/menus',
      '/api/nutrition/menu-templates',
      '/api/nutrition/dishes',
      '/api/nutrition/ingredients?includeStandard=true',
      `/api/nutrition/food-samples?date=${workDate}`,
      `/api/nutrition/safety/day?date=${workDate}`,
      '/api/nutrition/inventory',
      '/api/nutrition/inventory/alerts',
      '/api/nutrition/inventory/transactions',
      '/api/nutrition/inventory/reconciliations',
      '/api/nutrition/suppliers',
      `/api/nutrition/servings/daily?date=${workDate}`,
      '/api/nutrition/equipment',
      '/api/nutrition/requests'
    ];

    const responses = await Promise.all(
      endpoints.map((url) => request(app).get(url).set('Authorization', `Bearer ${tokens.tpt}`))
    );

    responses.forEach((res, idx) => {
      expect({ endpoint: endpoints[idx], status: res.status }).toEqual({
        endpoint: endpoints[idx],
        status: 200
      });
    });
  });

  test('TPT-05 (/attendance & /attendance/reports): Theo dõi sĩ số đi học / vắng mặt của toàn bộ các lớp trong trường và lọc chính xác theo từng phân hiệu', async () => {
    // 1. Tất cả phân hiệu: thấy đủ cả 3 lớp (MAM-01, LA-01 tại Phân hiệu Trung tâm & CHOI-01 tại Phân hiệu Nam)
    const allOverviewRes = await request(app)
      .get(`/api/attendance/reports/daily-overview?date=${workDate}`)
      .set('Authorization', `Bearer ${tokens.tpt}`);
    expect(allOverviewRes.status).toBe(200);
    const allClassNames = (allOverviewRes.body.data.classes || []).map((c) => c.name);
    expect(allClassNames).toEqual(expect.arrayContaining(['MAM-01', 'CHOI-01', 'LA-01']));

    // 2. Lọc riêng "Phân hiệu Trung tâm" trên daily-overview
    const mainCampusOverview = await request(app)
      .get(`/api/attendance/reports/daily-overview?date=${workDate}&campus=${encodeURIComponent('Phân hiệu Trung tâm')}`)
      .set('Authorization', `Bearer ${tokens.tpt}`);
    expect(mainCampusOverview.status).toBe(200);
    const mainClassNames = (mainCampusOverview.body.data.classes || []).map((c) => c.name);
    expect(mainClassNames).toEqual(expect.arrayContaining(['MAM-01', 'LA-01']));
    expect(mainClassNames).not.toContain('CHOI-01');

    // 3. Lọc Báo cáo chuyên cần & Vắng (/api/attendance/reports/absence) theo toàn trường vs Phân hiệu Nam
    const allAbsenceRes = await request(app)
      .get(`/api/attendance/reports/absence?startDate=${workDate}&endDate=${workDate}`)
      .set('Authorization', `Bearer ${tokens.tpt}`);
    expect(allAbsenceRes.status).toBe(200);
    expect(allAbsenceRes.body.data.totals.permitted).toBe(1); // Bảo Ngọc (MAM-01)
    expect(allAbsenceRes.body.data.totals.late).toBe(1); // Quốc Anh (CHOI-01)

    const southAbsenceRes = await request(app)
      .get(
        `/api/attendance/reports/absence?startDate=${workDate}&endDate=${workDate}&campus=${encodeURIComponent('Phân hiệu Nam')}`
      )
      .set('Authorization', `Bearer ${tokens.tpt}`);
    expect(southAbsenceRes.status).toBe(200);
    expect(southAbsenceRes.body.data.totals.late).toBe(1);
    expect(southAbsenceRes.body.data.totals.permitted).toBe(0);
  });

  test('TPT-06 (/assets): Tổng phụ trách tạo phiếu đề xuất "Bộ học cụ vận động ngoài trời khối Mẫu giáo" (SL 2 × 1.200.000 = 2.400.000 đ) chuyển sang chờ duyệt', async () => {
    const createReqRes = await request(app)
      .post('/api/procurement/requests')
      .set('Authorization', `Bearer ${tokens.tpt}`)
      .send({
        reason: 'Trang bị học cụ vận động ngoài trời cho sự kiện hội khỏe khối Mẫu giáo',
        category: 'toy',
        urgency: 'normal',
        items: [
          {
            itemName: 'Bộ học cụ vận động ngoài trời khối Mẫu giáo',
            quantity: 2,
            unit: 'bộ',
            estimatedPrice: 1200000
          }
        ]
      });
    expect(createReqRes.status).toBe(201);
    expect(createReqRes.body.data.totalEstimatedCost).toBe(2400000);
    expect(createReqRes.body.data.status).toBe('pending');

    const listReqRes = await request(app)
      .get('/api/procurement/requests')
      .set('Authorization', `Bearer ${tokens.tpt}`);
    expect(listReqRes.status).toBe(200);
    expect(listReqRes.body.data).toHaveLength(1);
    expect(listReqRes.body.data[0].totalEstimatedCost).toBe(2400000);
  });

  test('TPT-07 (/nutrition): Tổng phụ trách xem Tổng quan Dị ứng Toàn trường (gộp chuẩn Giáp xác & Sữa bò) và đối chiếu / duyệt công bố thực đơn tuần', async () => {
    // 1. Xem Tổng quan Dị ứng học sinh các lớp
    const allergyRes = await request(app)
      .get('/api/nutrition/allergies-overview')
      .set('Authorization', `Bearer ${tokens.tpt}`);
    expect(allergyRes.status).toBe(200);
    expect(allergyRes.body.data.totalAllergicStudents).toBe(2);

    // Minh Khôi (dị ứng Tôm + Cua) được gộp chuẩn thành đúng 1 nhóm dị nguyên 'crustacean' duy nhất
    const khoiEntry = allergyRes.body.data.students.find((s) => s.studentName === 'Nguyễn Minh Khôi');
    expect(khoiEntry).toBeTruthy();
    expect(khoiEntry.className).toBe('MAM-01');
    expect(khoiEntry.allergies).toHaveLength(1);
    expect(khoiEntry.allergies[0].allergenCode).toBe('crustacean');

    const ngocEntry = allergyRes.body.data.students.find((s) => s.studentName === 'Trần Bảo Ngọc');
    expect(ngocEntry).toBeTruthy();
    expect(ngocEntry.allergies[0].allergenCode).toBe('milk');

    // 2. Bếp trưởng lập & gửi duyệt thực đơn tuần lớp MAM-01 có món tôm + phương án món thay thế an toàn cho nhóm Giáp xác
    const safeMainDish = await Dish.create({
      tenantId,
      isSystemTemplate: false,
      name: 'Cơm mềm thịt gà hấp nấm hương',
      category: 'main_course',
      calories: 300,
      protein: 14,
      fat: 8,
      carbs: 40,
      servingSizeGram: 180,
      allergens: []
    });
    const shrimpMainDish = await Dish.create({
      tenantId,
      isSystemTemplate: false,
      name: 'Cơm mềm tôm sú rim thịt nạc',
      category: 'main_course',
      calories: 310,
      protein: 15,
      fat: 8,
      carbs: 40,
      servingSizeGram: 180,
      allergens: ['crustacean']
    });
    const vegSoupDish = await Dish.create({
      tenantId,
      isSystemTemplate: false,
      name: 'Canh rau ngót nấu thịt bằm',
      category: 'soup',
      calories: 95,
      protein: 5,
      fat: 3,
      carbs: 10,
      servingSizeGram: 150,
      allergens: []
    });
    const stirFryDish = await Dish.create({
      tenantId,
      isSystemTemplate: false,
      name: 'Bí xanh xào dầu ô liu',
      category: 'stir_fry',
      calories: 85,
      protein: 2,
      fat: 4,
      carbs: 9,
      servingSizeGram: 100,
      allergens: []
    });
    const snackDish = await Dish.create({
      tenantId,
      isSystemTemplate: false,
      name: 'Chè đậu xanh hạt sen',
      category: 'snack',
      calories: 170,
      protein: 5,
      fat: 2,
      carbs: 32,
      servingSizeGram: 150,
      allergens: []
    });

    const breakfastPorridgeDish = await Dish.create({
      tenantId,
      isSystemTemplate: false,
      name: 'Cháo thịt heo bí đỏ buổi sáng',
      category: 'main_course',
      calories: 210,
      protein: 9,
      fat: 5,
      carbs: 32,
      servingSizeGram: 180,
      allergens: []
    });
    const morningMilkDish = await Dish.create({
      tenantId,
      isSystemTemplate: false,
      name: 'Sữa hạt óc chó ấm buổi sáng',
      category: 'beverage',
      calories: 115,
      protein: 4,
      fat: 3.5,
      carbs: 17,
      servingSizeGram: 150,
      allergens: []
    });

    const weekdays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
    const days = weekdays.map((dayOfWeek, idx) => ({
      dayOfWeek,
      breakfast: { items: [{ dishId: breakfastPorridgeDish._id, dishName: breakfastPorridgeDish.name }] },
      morningSnack: { items: [{ dishId: morningMilkDish._id, dishName: morningMilkDish.name }] },
      lunch: {
        mainDishes: [
          idx === 0
            ? { dishId: shrimpMainDish._id, dishName: shrimpMainDish.name }
            : { dishId: safeMainDish._id, dishName: safeMainDish.name }
        ],
        stirFryDishes: [{ dishId: stirFryDish._id, dishName: stirFryDish.name }],
        soupDishes: [{ dishId: vegSoupDish._id, dishName: vegSoupDish.name }],
        desserts: []
      },
      afternoonSnack: { items: [{ dishId: snackDish._id, dishName: snackDish.name }] }
    }));

    // Kiểm tra tương thích & gợi ý tách khay dị ứng bằng token Tổng phụ trách
    const dryRunRes = await request(app)
      .post('/api/nutrition/menus/check-allergies')
      .set('Authorization', `Bearer ${tokens.tpt}`)
      .send({ classroomId: classes.mam01._id, days });
    expect(dryRunRes.status).toBe(200);
    expect(dryRunRes.body.warnings.some((w) => w.studentName === 'Nguyễn Minh Khôi')).toBe(true);

    // Bếp trưởng tạo thực đơn tuần qua Studio (/api/nutrition/menus/bulk-create) kèm phương án tách khay thay thế dị ứng & gửi trình duyệt
    const createMenuRes = await request(app)
      .post('/api/nutrition/menus/bulk-create')
      .set('Authorization', `Bearer ${tokens.chef}`)
      .send({
        startDate: weekMonday,
        menuScope: 'school_wide',
        applyToAll: true,
        autoSubmit: true,
        mealScheduleMode: 'full_boarding_breakfast',
        days,
        allergySubstitutions: [
          {
            allergen: 'crustacean',
            dishId: shrimpMainDish._id,
            dishName: shrimpMainDish.name,
            replacementDishId: safeMainDish._id,
            replacementDishName: safeMainDish.name,
            note: 'Tách khay riêng đổi sang thịt gà hấp nấm cho bé Minh Khôi'
          }
        ]
      });
    expect(createMenuRes.status).toBe(201);
    const createdMenus = createMenuRes.body.data?.menus || createMenuRes.body.data || [];
    const mam01Menu = Array.isArray(createdMenus)
      ? createdMenus.find((m) => String(m.classroomId) === String(classes.mam01._id)) || createdMenus[0]
      : createdMenus;
    expect(mam01Menu).toBeTruthy();
    expect(mam01Menu.status).toBe('pending_approval');
    expect((mam01Menu.allergyWarnings || []).some((w) => w.studentName === 'Nguyễn Minh Khôi')).toBe(true);

    // Tổng phụ trách kiểm tra chi tiết phương án tách khay & phê duyệt công bố thực đơn thành công
    const approveMenuRes = await request(app)
      .post(`/api/nutrition/menus/${mam01Menu._id}/approve`)
      .set('Authorization', `Bearer ${tokens.tpt}`)
      .send({
        note: 'Đã đối chiếu khay thay thế dị ứng Giáp xác an toàn cho lớp MAM-01',
        syncSharedGroup: true
      });
    expect(approveMenuRes.status).toBe(200);
    const getApprovedMenuRes = await request(app)
      .get(`/api/nutrition/menus/${mam01Menu._id}`)
      .set('Authorization', `Bearer ${tokens.tpt}`);
    expect(getApprovedMenuRes.status).toBe(200);
    expect(getApprovedMenuRes.body.data.status).toBe('published');
  });

  test('TPT-08 (RBAC Bảo mật): Chặn cứng Tổng phụ trách truy cập Sổ quỹ Kế toán, Thu học phí, Bảng lương & Quản lý Nhân sự (HTTP 403)', async () => {
    const currentMonth = workDate.slice(0, 7);
    const forbiddenRequests = [
      request(app).get('/api/finance/invoices').set('Authorization', `Bearer ${tokens.tpt}`),
      request(app).post('/api/finance/tuition').set('Authorization', `Bearer ${tokens.tpt}`).send({}),
      request(app).get('/api/finance/fee-schedules').set('Authorization', `Bearer ${tokens.tpt}`),
      request(app).get('/api/finance/cashbook').set('Authorization', `Bearer ${tokens.tpt}`),
      request(app).get('/api/finance/debts').set('Authorization', `Bearer ${tokens.tpt}`),
      request(app).post(`/api/finance/accounting-period/${currentMonth}/close`).set('Authorization', `Bearer ${tokens.tpt}`).send({}),
      request(app).get('/api/reports/finance').set('Authorization', `Bearer ${tokens.tpt}`),
      request(app).get(`/api/reports/accounting-summary?month=${currentMonth}`).set('Authorization', `Bearer ${tokens.tpt}`),
      request(app).get('/api/hr/payroll').set('Authorization', `Bearer ${tokens.tpt}`),
      request(app).post('/api/hr/payroll/generate').set('Authorization', `Bearer ${tokens.tpt}`).send({ month: 12, year: 2026 }),
      request(app).get('/api/hr/employees').set('Authorization', `Bearer ${tokens.tpt}`),
      request(app).get('/api/system/accounts').set('Authorization', `Bearer ${tokens.tpt}`)
    ];

    const results = await Promise.all(forbiddenRequests);
    results.forEach((res) => {
      expect(res.status).toBe(403);
    });
  });

  test('TPT-09 (/students): Tra cứu nhanh học sinh toàn trường theo Khối tuổi, Lớp học, Phân hiệu và từ khóa không dấu "minh khoi"', async () => {
    // 1. Tìm không dấu "minh khoi" + lọc Phân hiệu Trung tâm + lớp MAM-01 + khối tuổi 3-4
    const searchRes = await request(app)
      .get('/api/students')
      .query({
        search: 'minh khoi',
        campus: 'Phân hiệu Trung tâm',
        ageGroup: '3-4',
        classroomId: String(classes.mam01._id)
      })
      .set('Authorization', `Bearer ${tokens.tpt}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data).toHaveLength(1);
    const row = searchRes.body.data[0];
    expect(row.fullName).toBe('Nguyễn Minh Khôi');
    expect(row.currentClassName).toBe('MAM-01');
    expect(row.birthDate).toBeTruthy();
    expect(row.hasAllergyAlert).toBe(true);
    expect(row.primaryParentName).toBe('Nguyễn Thị Mai');
    expect(row.primaryParentPhone).toBe('0988111222');

    // Mở chi tiết hồ sơ học sinh thấy đầy đủ dị nguyên & liên hệ phụ huynh
    const detailRes = await request(app)
      .get(`/api/students/${row._id}`)
      .set('Authorization', `Bearer ${tokens.tpt}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.allergies).toHaveLength(2);
    expect(detailRes.body.data.parents[0].phone).toBe('0988111222');

    // 2. Lọc riêng theo Khối tuổi 4-5 (chỉ trả về Vũ Quốc Anh ở lớp CHOI-01, không trả học sinh lớp 3-4 MAM-01)
    const age45Res = await request(app)
      .get('/api/students')
      .query({ ageGroup: '4-5' })
      .set('Authorization', `Bearer ${tokens.tpt}`);
    expect(age45Res.status).toBe(200);
    expect(age45Res.body.data).toHaveLength(1);
    expect(age45Res.body.data[0].fullName).toBe('Vũ Quốc Anh');
  });

  test('TPT-10 (/classrooms): Hỗ trợ đầy đủ cả 6 nhóm tuổi mầm non chuẩn Bộ GD&ĐT (6-12m, 1-2, 2-3, 3-4, 4-5, 5-6) với nhãn tiếng Việt rõ ràng', async () => {
    const standardAgeGroups = [
      { code: '6-12m', expectedVi: 'Nhà trẻ 6–12 tháng' },
      { code: '1-2', expectedVi: 'Nhà trẻ 12–24 tháng (1–2 tuổi)' },
      { code: '2-3', expectedVi: 'Nhà trẻ 24–36 tháng (2–3 tuổi)' },
      { code: '3-4', expectedVi: 'Mẫu giáo bé 3–4 tuổi' },
      { code: '4-5', expectedVi: 'Mẫu giáo nhỡ 4–5 tuổi' },
      { code: '5-6', expectedVi: 'Mẫu giáo lớn 5–6 tuổi' }
    ];

    // Kiểm tra từ điển hiển thị Frontend có đủ cả 6 nhãn tiếng Việt chuẩn
    const optionsSource = fs.readFileSync(
      path.resolve(__dirname, '../../../frontend/src/utils/preschoolOptions.js'),
      'utf8'
    );
    for (const grp of standardAgeGroups) {
      expect(optionsSource).toContain(`value: '${grp.code}'`);
      expect(optionsSource).toContain(grp.expectedVi);
    }

    // Kiểm tra tạo lớp thực tế cho các nhóm Nhà trẻ còn lại (6-12m, 1-2, 2-3) bằng tài khoản Tổng phụ trách
    for (const nurseryCode of ['6-12m', '1-2', '2-3']) {
      const safeClassCode = `NT-${nurseryCode.replace(/[^A-Z0-9]/gi, '').toUpperCase()}`;
      const res = await request(app)
        .post('/api/classrooms')
        .set('Authorization', `Bearer ${tokens.tpt}`)
        .send({
          name: safeClassCode,
          fullName: `Lớp Nhà trẻ ${nurseryCode}`,
          ageGroup: nurseryCode,
          schoolYear: '2026-2027',
          campus: 'Phân hiệu Trung tâm',
          maxSize: 18
        });
      expect(res.status).toBe(201);
      expect(res.body.data.ageGroup).toBe(nurseryCode);
    }

    // Mã nhóm tuổi sai chuẩn bị chặn 422
    const invalidAgeRes = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.tpt}`)
      .send({
        name: 'SAI-TUOI',
        ageGroup: '7-8',
        schoolYear: '2026-2027',
        campus: 'Phân hiệu Trung tâm',
        maxSize: 20
      });
    expect(invalidAgeRes.status).toBe(422);
  });
});

