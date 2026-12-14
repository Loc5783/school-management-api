'use strict';

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.PLATFORM_JWT_SECRET = 'platform-test-secret-long-enough-for-superadmin-12345';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(90000);

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const assembleSaasApp = require('../../src/saas/assembleSaasApp');
const PlatformAdmin = require('../../src/models/zone1_system/PlatformAdmin');
const Tenant = require('../../src/models/zone1_system/Tenant');
const User = require('../../src/models/zone1_system/User');
const AuditLog = require('../../src/models/zone1_system/AuditLog');
const Department = require('../../src/models/zone2_hr/Department');
const Employee = require('../../src/models/zone2_hr/Employee');
const TimekeepingDevice = require('../../src/models/zone2_hr/TimekeepingDevice');
const Classroom = require('../../src/models/zone3_school/Classroom');
const Student = require('../../src/models/zone3_school/Student');
const StudentAttendance = require('../../src/models/zone3_school/StudentAttendance');
const { generateTOTP } = require('../../src/saas/utils/totpHelper');
const { generatePlatformAdminToken } = require('../../src/saas/utils/saasJwt');
const { ensurePlatformNutritionLibrarySeeded } = require('../../src/services/platformNutritionLibraryService');

describe('QA Report Round 3 — All 12 Security, Nutrition, Multi-Campus, HR & Legal Fixes', () => {
  let mongoServer;
  let app;
  let superAdmin;
  let superToken;
  let schoolId;
  let schoolCode = 'TN-SAOMAI';
  let supportToken;

  beforeAll(async () => {
    mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(mongoServer.getUri());
    delete process.env.TIMEKEEPING_WEBHOOK_TOKEN;
    app = assembleSaasApp({ saasMode: 'phase1e' });

    const passwordHash = await bcrypt.hash('SuperAdmin@2026Strong!', 10);
    superAdmin = await PlatformAdmin.create({
      username: 'admin',
      passwordHash,
      totpSecret: 'JBSWY3DPEHPK3PXP',
      role: 'platform_lead',
      status: 'active'
    });
    superToken = generatePlatformAdminToken(superAdmin);

    await ensurePlatformNutritionLibrarySeeded({ force: true });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  test('1. SuperAdmin tạo trường mới có hạn mức 3 phân hiệu + Cấm mật khẩu SuperAdmin < 12 ký tự + Bật/Xác thực 2FA TOTP', async () => {
    // 1a. Mật khẩu SuperAdmin dưới 12 ký tự phải bị chặn (422)
    const weakPwdRes = await request(app)
      .post('/api/multi-school/me/password')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        currentPassword: 'SuperAdmin@2026Strong!',
        newPassword: 'short888'
      });
    expect(weakPwdRes.status).toBe(422);

    // 1b. Thiết lập & bật 2FA TOTP, đăng nhập yêu cầu mã 6 chữ số rồi tắt lại
    const setup2faRes = await request(app)
      .post('/api/multi-school/me/2fa/setup')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ currentPassword: 'SuperAdmin@2026Strong!' });
    expect(setup2faRes.status).toBe(200);
    const base32Secret = setup2faRes.body.data.secret;
    expect(base32Secret).toBeTruthy();

    const validCode = generateTOTP(base32Secret);
    const enable2faRes = await request(app)
      .post('/api/multi-school/me/2fa/enable')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ totpCode: validCode });
    expect(enable2faRes.status).toBe(200);

    // Khi 2FA đang bật, /api/auth/login trả về mfaRequired: true thay vì cấp thẳng JWT
    const loginStep1 = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'SuperAdmin@2026Strong!' });
    expect(loginStep1.status).toBe(200);
    expect(loginStep1.body.mfaRequired).toBe(true);
    expect(loginStep1.body.token).toBeUndefined();

    // Chỉ mật khẩu là KHÔNG đủ để tắt 2FA (UAT lần 4): phải kèm mã 2FA hiện tại
    const disableNoCodeRes = await request(app)
      .post('/api/multi-school/me/2fa/disable')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ currentPassword: 'SuperAdmin@2026Strong!' });
    expect(disableNoCodeRes.status).toBe(400);
    const disableWrongCodeRes = await request(app)
      .post('/api/multi-school/me/2fa/disable')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ currentPassword: 'SuperAdmin@2026Strong!', totpCode: '000000' === validCode ? '111111' : '000000' });
    expect(disableWrongCodeRes.status).toBe(401);

    // Tắt lại 2FA (chưa có trường thật nào) để tiếp tục các bước sau
    const disableRes = await request(app)
      .post('/api/multi-school/me/2fa/disable')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ currentPassword: 'SuperAdmin@2026Strong!', totpCode: generateTOTP(base32Secret) });
    expect(disableRes.status).toBe(200);

    // 1c. Tạo trường mới với hạn mức maxCampuses = 3 ngay từ đầu
    const createSchoolRes = await request(app)
      .post('/api/multi-school/schools')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: schoolCode,
        name: 'Trường Mầm non Sao Mai',
        adminUsername: 'admin_saomai',
        adminPassword: 'SchoolAdmin@2026',
        quotas: { maxCampuses: 3, maxStudents: 300, maxStaff: 80 }
      });
    expect(createSchoolRes.status).toBe(201);
    schoolId = createSchoolRes.body.data.school._id;
    expect(createSchoolRes.body.data.school.quotas.maxCampuses).toBe(3);
  });

  test('2. Phiên hỗ trợ SuperAdmin bắt buộc lý do thật & ghi rõ "SuperAdmin @admin (Phiên hỗ trợ)" trong Nhật ký Trường + Quản lý 3 Phân hiệu & Chặn "Phân hiệu Ma"', async () => {
    // 2a. Bỏ trống lý do hỗ trợ -> bị từ chối 422
    const emptyReasonRes = await request(app)
      .post(`/api/multi-school/schools/${schoolId}/enter`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ supportReason: '   ' });
    expect(emptyReasonRes.status).toBe(422);

    // 2b. Vào phiên hỗ trợ với lý do cụ thể -> ghi vào cả AuditLog của trường
    const enterRes = await request(app)
      .post(`/api/multi-school/schools/${schoolId}/enter`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ supportReason: 'Dựng 3 phân hiệu và kiểm tra thực đơn dị ứng theo phiếu #SM-03' });
    expect(enterRes.status).toBe(200);
    supportToken = enterRes.body.token;

    // 2c. Đổi tên phân hiệu đầu thành Phân hiệu Trung tâm + thêm Phân hiệu Bắc & Phân hiệu Nam
    await request(app)
      .put('/api/system/campuses/CS-CHINH')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({ name: 'Phân hiệu Trung tâm', isActive: true })
      .expect(200);

    await request(app)
      .post('/api/system/campuses')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({ code: 'PH-BAC', name: 'Phân hiệu Bắc' })
      .expect(201);

    await request(app)
      .post('/api/system/campuses')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({ code: 'PH-NAM', name: 'Phân hiệu Nam' })
      .expect(201);

    // Thêm phân hiệu thứ 4 vượt hạn mức 3 -> chặn 403
    await request(app)
      .post('/api/system/campuses')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({ code: 'PH-TAY', name: 'Phân hiệu Tây' })
      .expect(403);

    // 2d. Tạo Lớp hoặc Nhân sự gắn vào "Phân hiệu Ma" không tồn tại -> BỊ CHẶN CỨNG 422!
    const ghostClassRes = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({
        name: 'XX-MA',
        campus: 'Phân hiệu Ma',
        ageGroup: '3-4',
        maxSize: 25,
        schoolYear: '2026-2027'
      });
    expect(ghostClassRes.status).toBe(422);
    expect(ghostClassRes.body.message).toMatch(/Phân hiệu Ma/);

    const ghostEmpRes = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({
        fullName: 'Nhân viên Phân hiệu Ma',
        position: 'teacher',
        payrollRole: 'teacher',
        campus: 'Phân hiệu Ma',
        salaryConfig: { baseSalary: 8000000 }
      });
    expect(ghostEmpRes.status).toBe(422);

    // 2e. Kiểm tra Nhật ký Kiểm toán của trường ghi rõ "SuperAdmin @admin (Phiên hỗ trợ)" kèm lý do #SM-03 (KHÔNG ghi nhầm thành admin_saomai)
    const schoolLogs = await AuditLog.find({ tenantId: schoolId }).sort({ createdAt: -1 }).lean();
    expect(schoolLogs.length).toBeGreaterThanOrEqual(2);
    expect(schoolLogs.every((l) => l.actorName === 'SuperAdmin @admin (Phiên hỗ trợ)')).toBe(true);
    expect(schoolLogs.some((l) => String(l.reason || '').includes('#SM-03'))).toBe(true);
  });

  test('3. Khóa chặt lỗ hổng Webhook máy quét (chặn 401 khi thiếu khóa, chặn 403 khi gửi mã thiết bị lạ "KHONG-TON-TAI") & Báo cáo lớp bỏ qua ngày Thứ Bảy lẻ', async () => {
    const classRes = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({
        name: 'BAC-MG3',
        campus: 'Phân hiệu Bắc',
        ageGroup: '3-4',
        maxSize: 25,
        schoolYear: '2026-2027'
      });
    expect(classRes.status).toBe(201);
    const classId = classRes.body.data._id;

    // Tạo 2 học sinh có xác nhận đồng thuận phụ huynh (Luật 91/2025 & NĐ 356/2025)
    const stu1Res = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({
        fullName: 'Đặng Minh Anh',
        birthDate: '2022-04-10',
        gender: 'female',
        classroomId: classId,
        parents: [{ fullName: 'Đặng Văn Bình', phone: '0912345601', relationship: 'father' }],
        allergies: [{ allergen: 'fish', severity: 'anaphylaxis', note: 'Từng phản vệ cá' }],
        parentalConsent: { consented: true, policyVersion: 'LUAT91-2025-ND356-2025' }
      });
    expect(stu1Res.status).toBe(201);
    const stu1 = stu1Res.body.data;
    expect(stu1.parentalConsent.consented).toBe(true);
    expect(stu1.parentalConsent.consentedAt).toBeTruthy();
    expect(stu1.allergies[0].severity).toBe('anaphylaxis');

    const stu2Res = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({
        fullName: 'Đỗ Ngọc Diệp',
        birthDate: '2022-06-15',
        gender: 'female',
        classroomId: classId,
        parents: [{ fullName: 'Đỗ Văn Nam', phone: '0912345602', relationship: 'father' }],
        dietaryRestrictions: ['vegetarian'],
        parentalConsent: true
      });
    expect(stu2Res.status).toBe(201);
    const stu2 = stu2Res.body.data;

    // API danh sách chung GET /api/students KHÔNG được làm lộ chi tiết dị ứng hay danh sách người đón
    const listStuRes = await request(app)
      .get('/api/students')
      .set('Authorization', `Bearer ${supportToken}`);
    expect(listStuRes.status).toBe(200);
    expect(listStuRes.body.data[0].allergies).toBeUndefined();
    expect(listStuRes.body.data[0].pickupCandidates).toBeUndefined();
    expect(listStuRes.body.data.some((s) => s.hasAllergyAlert === true)).toBe(true);
    expect(listStuRes.body.data.some((s) => s.hasDietaryAlert === true)).toBe(true);

    // 3a. Gửi gói tin giả mạo từ bên ngoài KHÔNG đăng nhập, KHÔNG khóa bí mật -> CHẶN CỨNG 401!
    const spoofRes = await request(app)
      .post(`/api/attendance/webhook/${schoolCode}`)
      .send({
        dateTime: '2026-12-05T07:35:00+07:00',
        eventType: 'AccessControllerEvent',
        AccessControllerEvent: {
          majorEventType: 5,
          subEventType: 75,
          employeeNoString: stu1.studentCode,
          serialNo: 999
        }
      });
    expect(spoofRes.status).toBe(401);
    expect(spoofRes.body.code).toBe('WEBHOOK_UNAUTHORIZED');

    // Đăng ký 1 máy quét hợp lệ cho trường
    const tenantDoc = await Tenant.findById(schoolId).lean();
    await TimekeepingDevice.create({
      tenantId: schoolId,
      deviceCode: 'HIK-BAC-01',
      name: 'Cổng Phân hiệu Bắc',
      campus: 'Phân hiệu Bắc',
      vendor: 'HIKVISION',
      host: '192.168.1.50',
      serialNumber: 'SNBAC0001',
      enabled: true
    });

    // 3b. Có khóa bí mật trường nhưng gửi mã thiết bị lạ "KHONG-TON-TAI" -> CHẶN CỨNG 403!
    const fakeDevRes = await request(app)
      .post(`/api/attendance/webhook/${schoolCode}?deviceCode=KHONG-TON-TAI`)
      .set('X-Webhook-Token', tenantDoc.webhookSecret)
      .send({
        dateTime: '2026-12-05T07:36:00+07:00',
        eventType: 'AccessControllerEvent',
        AccessControllerEvent: {
          majorEventType: 5,
          subEventType: 75,
          employeeNoString: stu1.studentCode,
          serialNo: 1000
        }
      });
    expect(fakeDevRes.status).toBe(403);
    expect(fakeDevRes.body.code).toBe('UNREGISTERED_DEVICE');

    // 3c. Điểm danh Thứ Sáu 04/12 đủ cả 2 bé đi học (100%), và giả lập 1 lượt quét lẻ vào Thứ Bảy 05/12
    const bulkAttRes = await request(app)
      .post('/api/attendance/bulk')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({
        classroomId: classId,
        attendDate: '2026-12-04',
        records: [
          { studentId: stu1._id, status: 'present' },
          { studentId: stu2._id, status: 'present' }
        ]
      });
    expect([200, 201]).toContain(bulkAttRes.status);

    const simSatRes = await request(app)
      .post('/api/timekeeping/devices/simulate-webhook')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({
        externalPersonId: stu1.studentCode,
        occurredAt: '2026-12-05T08:00:00+07:00',
        verifyMode: 'FACE'
      });
    expect(simSatRes.status).toBe(200);

    // Báo cáo chất lượng lớp KHÔNG được tính ngày Thứ Bảy 05/12 làm tụt tỷ lệ chuyên cần -> vẫn đạt chuẩn 100%!
    const qualityRes = await request(app)
      .get('/api/reports/class-quality?startDate=2026-12-01&endDate=2026-12-06')
      .set('Authorization', `Bearer ${supportToken}`);
    expect(qualityRes.status).toBe(200);
    const bacClassReport = qualityRes.body.data.classes.find((c) => c.className === 'BAC-MG3');
    expect(bacClassReport.attendance.schoolDaysCount).toBe(1);
    expect(bacClassReport.attendance.attendanceRate).toBe('100%');
  });

  test('4. Tách chuẩn Dị ứng Cá (fish) khỏi Tôm cua (crustacean), Kiểm tra đầy đủ Chế độ ăn chay / Không thịt lợn / Không thịt bò / Ăn xay & Tách số đếm Tổng hợp', async () => {
    const classesRes = await request(app)
      .get('/api/classrooms')
      .set('Authorization', `Bearer ${supportToken}`);
    const classId = classesRes.body.data[0]._id;

    // Thêm trẻ Không ăn thịt lợn, Không ăn thịt bò, và Ăn cháo/xay nhuyễn
    await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({
        fullName: 'Hoàng Bảo Ngọc',
        birthDate: '2022-02-10',
        gender: 'female',
        classroomId: classId,
        parents: [{ fullName: 'Hoàng Văn Long', phone: '0912345603', relationship: 'father' }],
        dietaryRestrictions: ['no_pork'],
        parentalConsent: true
      })
      .expect(201);

    await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({
        fullName: 'Nguyễn Hà Vy',
        birthDate: '2022-03-10',
        gender: 'female',
        classroomId: classId,
        parents: [{ fullName: 'Nguyễn Văn Tùng', phone: '0912345604', relationship: 'father' }],
        dietaryRestrictions: ['no_beef'],
        foodTexture: 'porridge_pureed',
        parentalConsent: true
      })
      .expect(201);

    // Kiểm tra tổng hợp dị ứng tách riêng số lượng: 1 trẻ dị ứng thực sự (Cá) vs 3 trẻ có chế độ ăn/độ thô riêng!
    const overviewRes = await request(app)
      .get('/api/nutrition/allergies-overview')
      .set('Authorization', `Bearer ${supportToken}`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.data.totalAllergicStudents).toBe(1);
    expect(overviewRes.body.data.totalDietaryStudents).toBe(3);
    expect(overviewRes.body.data.byAllergen[0].allergenCode).toBe('fish');
    expect(overviewRes.body.data.byAllergen[0].allergenLabel).toBe('Cá');

    // Lấy các món chuẩn: Cháo cá hồi (HN_BS_03), Cơm tôm sú rim thịt heo (HN_TM_06), Cháo yến mạch thịt bò (HN_BS_05), Canh rau, Chuối chín (HN_TR_01)
    const dishesRes = await request(app)
      .get('/api/nutrition/dishes')
      .set('Authorization', `Bearer ${supportToken}`);
    const byCode = new Map(dishesRes.body.data.map((d) => [d.code, d]));
    const fishDish = byCode.get('HN_BS_03'); // Cháo cá hồi
    const shrimpPorkRice = byCode.get('HN_TM_06'); // Cơm tôm sú rim thịt heo
    const beefDish = dishesRes.body.data.find((d) => (d.dietaryFlags || []).includes('contains_beef')) || byCode.get('HN_BS_05');
    const vegSoup = dishesRes.body.data.find((d) => d.category === 'soup' && !(d.dietaryFlags || []).includes('contains_animal_meat')) || byCode.get('HN_CA_01');
    const banana = byCode.get('HN_TR_01');

    const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map((dow, i) => ({
      dayOfWeek: dow,
      breakfast: { items: [{ dishId: i === 0 ? fishDish._id : beefDish._id }] },
      morningSnack: { items: [{ dishId: banana._id }] },
      lunch: {
        mainDishes: [{ dishId: shrimpPorkRice._id }],
        soupDishes: [{ dishId: vegSoup._id }]
      },
      afternoonSnack: { items: [{ dishId: banana._id }] }
    }));

    const checkRes = await request(app)
      .post('/api/nutrition/menus/check-allergies')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({ classroomId: classId, days });
    expect(checkRes.status).toBe(200);
    const warnings = checkRes.body.warnings || [];

    // Bé Đặng Minh Anh (Dị ứng Cá): CHỈ cảnh báo ở món Cháo cá hồi với nhãn "Cá", KHÔNG cảnh báo nhầm ở món Tôm rim thịt heo!
    const minhAnhWarnings = warnings.filter((w) => w.studentName === 'Đặng Minh Anh');
    expect(minhAnhWarnings.length).toBe(1);
    expect(minhAnhWarnings[0].allergenCode).toBe('fish');
    expect(minhAnhWarnings[0].allergenMatched).toBe('Cá');
    expect(minhAnhWarnings[0].dishName).toMatch(/cá hồi/i);

    // Bé Đỗ Ngọc Diệp (Ăn chay trường), Hoàng Bảo Ngọc (Không thịt lợn), Nguyễn Hà Vy (Không thịt bò + Ăn cháo xay nhuyễn) đều được cảnh báo đầy đủ!
    expect(warnings.some((w) => w.studentName === 'Đỗ Ngọc Diệp' && w.allergenCode === 'vegetarian')).toBe(true);
    expect(warnings.some((w) => w.studentName === 'Hoàng Bảo Ngọc' && w.allergenCode === 'no_pork')).toBe(true);
    expect(warnings.some((w) => w.studentName === 'Nguyễn Hà Vy' && w.allergenCode === 'no_beef')).toBe(true);
    expect(warnings.some((w) => w.studentName === 'Nguyễn Hà Vy' && w.allergenCode === 'texture_porridge_pureed')).toBe(true);
  });

  test('5. Mở khóa trọn vẹn 3 luồng cho Nhân sự chưa có tài khoản Web (userId: null): Chấm công mã SM005 tại trạm, Phân công đứng lớp & Tính lương tháng', async () => {
    const empRes = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({
        employeeCode: 'SM005',
        fullName: 'Cô Phạm Thu Hà',
        position: 'teacher',
        payrollRole: 'teacher',
        campus: 'Phân hiệu Bắc',
        salaryConfig: {
          baseSalary: 9000000,
          positionAllowance: 500000,
          lunchAllowance: 600000,
          standardWorkDays: 26
        }
      });
    expect(empRes.status).toBe(201);
    const unlinkedTeacherEmp = empRes.body.data;
    expect(unlinkedTeacherEmp.userId).toBeFalsy();

    // 5a. Chấm công vào & ra bằng mã SM005 tại trạm Kiosk -> thành công (hết lỗi 404!)
    const kioskInRes = await request(app)
      .post('/api/timekeeping/kiosk/check-in')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({
        identifier: 'SM005',
        eventType: 'CHECK_IN',
        occurredAt: '2026-12-04T07:15:00+07:00'
      });
    expect([200, 201]).toContain(kioskInRes.status);
    expect(kioskInRes.body.data.employee.employeeId).toBe('SM005');

    const kioskOutRes = await request(app)
      .post('/api/timekeeping/kiosk/check-in')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({
        identifier: 'SM005',
        eventType: 'CHECK_OUT',
        occurredAt: '2026-12-04T17:05:00+07:00'
      });
    expect([200, 201]).toContain(kioskOutRes.status);

    // 5b. Phân công Cô Phạm Thu Hà (chưa có tài khoản User) làm Giáo viên chủ nhiệm lớp BAC-MG3 -> thành công 200!
    const classesRes = await request(app)
      .get('/api/classrooms')
      .set('Authorization', `Bearer ${supportToken}`);
    const classId = classesRes.body.data[0]._id;

    const assignRes = await request(app)
      .put(`/api/classrooms/${classId}/homeroom-teacher`)
      .set('Authorization', `Bearer ${supportToken}`)
      .send({ teacherId: unlinkedTeacherEmp._id });
    expect(assignRes.status).toBe(200);
    expect(String(assignRes.body.data.homeroomTeacherId)).toBe(String(unlinkedTeacherEmp._id));

    // 5c. Tính bảng lương tháng hiện tại cho nhân sự chưa có tài khoản Web -> tạo bảng lương có công thực tế & netSalary > 0!
    const currentNow = new Date();
    const payrollRes = await request(app)
      .post('/api/hr/payroll/generate')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({ month: currentNow.getMonth() + 1, year: currentNow.getFullYear() });
    expect([200, 201]).toContain(payrollRes.status);
    expect(payrollRes.body.data.results.length).toBeGreaterThanOrEqual(1);
    expect(payrollRes.body.data.results.some((r) => r.employee === 'Cô Phạm Thu Hà' && r.netSalary > 0)).toBe(true);
  });

  test('6. Kiểm tra Ngoại lệ, Hiệu năng & UX đồng bộ: Array Query 400, Rotate Webhook Secret, Cảnh báo dị ứng Điểm danh lớp & Tự migrate GVCN khi cấp TK Web', async () => {
    const classesRes = await request(app)
      .get('/api/classrooms')
      .set('Authorization', `Bearer ${supportToken}`);
    const classId = classesRes.body.data[0]._id;

    // 6a. Express 5 Array Query Injection bị chặn sạch 400 thay vì crash 500 CastError
    const badHrQuery = await request(app)
      .get('/api/hr/employees?status=active&status=resigned')
      .set('Authorization', `Bearer ${supportToken}`);
    expect(badHrQuery.status).toBe(400);

    const badMenuQuery = await request(app)
      .get('/api/nutrition/menus?weekNumber=1&weekNumber=2')
      .set('Authorization', `Bearer ${supportToken}`);
    expect(badMenuQuery.status).toBe(400);

    // 6b. Bảng điểm danh lớp (includePickupContext=true) có trả mã dị ứng rút gọn để cô giáo thấy huy hiệu an toàn bữa ăn
    const attendanceRollCallRes = await request(app)
      .get(`/api/students?classroomId=${classId}&includePickupContext=true&limit=50`)
      .set('Authorization', `Bearer ${supportToken}`);
    expect(attendanceRollCallRes.status).toBe(200);
    const minhAnhInRollCall = attendanceRollCallRes.body.data.find((s) => s.fullName === 'Đặng Minh Anh');
    expect(minhAnhInRollCall).toBeTruthy();
    expect(minhAnhInRollCall.allergies).toEqual([{ allergen: 'fish', severity: 'anaphylaxis' }]);
    expect(minhAnhInRollCall.address).toBeUndefined();

    // 6c. Biometric Overview trả đúng URL kèm /token/<webhookSecret> & Rotate Webhook Secret vô hiệu hóa ngay khóa cũ
    const bioRes = await request(app)
      .get('/api/timekeeping/biometric-overview')
      .set('Authorization', `Bearer ${supportToken}`);
    expect(bioRes.status).toBe(200);
    const oldSecret = bioRes.body.data.webhookMeta.webhookSecret;
    expect(oldSecret).toBeTruthy();
    expect(bioRes.body.data.webhookMeta.endpointPath).toBe(`/api/attendance/webhook/token/${oldSecret}/${schoolCode}`);

    const rotateRes = await request(app)
      .post('/api/timekeeping/devices/webhook-secret/rotate')
      .set('Authorization', `Bearer ${supportToken}`);
    expect(rotateRes.status).toBe(200);
    const newSecret = rotateRes.body.data.webhookSecret;
    expect(newSecret).toBeTruthy();
    expect(newSecret).not.toBe(oldSecret);

    // Gửi bằng khóa cũ -> bị chặn 401 ngay lập tức
    const oldTokenWebhook = await request(app)
      .post(`/api/attendance/webhook/token/${oldSecret}/${schoolCode}?deviceCode=HIK-BAC-01`)
      .send({
        dateTime: '2026-12-05T08:15:00+07:00',
        eventType: 'AccessControllerEvent',
        AccessControllerEvent: { majorEventType: 5, subEventType: 75, employeeNoString: 'SM005', serialNo: 2001 }
      });
    expect(oldTokenWebhook.status).toBe(401);

    // Gửi bằng khóa mới -> chấp nhận 200
    const newTokenWebhook = await request(app)
      .post(`/api/attendance/webhook/token/${newSecret}/${schoolCode}?deviceCode=HIK-BAC-01`)
      .send({
        dateTime: '2026-12-05T08:16:00+07:00',
        eventType: 'AccessControllerEvent',
        AccessControllerEvent: { majorEventType: 5, subEventType: 75, employeeNoString: 'SM005', serialNo: 2002 }
      });
    expect(newTokenWebhook.status).toBe(200);

    // 6d. Cấp tài khoản nội bộ cho nhân sự SM005 đang làm GVCN -> tự động migrate Classroom.homeroomTeacherId sang User._id mới!
    const sm005Emp = await Employee.findOne({ tenantId: schoolId, employeeCode: 'SM005' }).lean();
    const createAccRes = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({
        username: 'gv.phamthuha',
        password: 'Teacher@2026Strong',
        role: 'teacher',
        existingEmployeeId: String(sm005Emp._id),
        profile: { fullName: 'Cô Phạm Thu Hà', phone: '0988112233' }
      });
    expect(createAccRes.status).toBe(201);
    const newTeacherUserId = createAccRes.body.data._id;

    const updatedClassroom = await Classroom.findById(classId).lean();
    expect(String(updatedClassroom.homeroomTeacherId)).toBe(String(newTeacherUserId));
  });
});

