'use strict';

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.PLATFORM_JWT_SECRET = 'platform-test-secret-long-enough-for-superadmin-12345';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(90000);

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const assembleSaasApp = require('../../src/saas/assembleSaasApp');
const PlatformAdmin = require('../../src/models/zone1_system/PlatformAdmin');
const AuditLog = require('../../src/models/zone1_system/AuditLog');
const KitchenDayClosing = require('../../src/models/zone5_nutrition/KitchenDayClosing');
const { generatePlatformAdminToken } = require('../../src/saas/utils/saasJwt');
const { getWorkDate, addWorkDays } = require('../../src/utils/dateHelpers');

const resolveRecentWeekday = (baseDate) => {
  let candidate = baseDate;
  for (let i = 0; i < 4; i += 1) {
    const dow = new Date(`${candidate}T00:00:00Z`).getUTCDay();
    if (dow >= 1 && dow <= 5) return candidate;
    candidate = addWorkDays(candidate, -1);
  }
  return candidate;
};

describe('UAT 150 Scenarios Parity — End-to-End Backend Verification', () => {
  let mongoServer;
  let app;
  let superToken;
  let tenantId;
  const schoolCode = 'TRG-HOAMI';

  const tokens = {};
  const ids = {};

  beforeAll(async () => {
    mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(mongoServer.getUri());
    delete process.env.TIMEKEEPING_WEBHOOK_TOKEN;
    app = assembleSaasApp({ saasMode: 'phase1e' });

    const passwordHash = await bcrypt.hash('SuperAdmin@2026Strong!', 10);
    const superAdmin = await PlatformAdmin.create({
      username: 'admin_uat',
      passwordHash,
      totpSecret: 'JBSWY3DPEHPK3PXP',
      role: 'platform_lead',
      status: 'active'
    });
    superToken = generatePlatformAdminToken(superAdmin);

    // Tạo trường TRG-HOAMI với đầy đủ phân hệ
    const createSchoolRes = await request(app)
      .post('/api/multi-school/schools')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: schoolCode,
        name: 'Trường Mầm non Họa Mi Kindexa',
        address: '125 Hoàng Quốc Việt, Cầu Giấy, Hà Nội',
        contactPhone: '02438886868',
        contactEmail: 'vanphong@hoami.edu.vn',
        representativeName: 'Nguyễn Thị Minh Tâm',
        maxCampuses: 3,
        maxStudents: 300,
        maxEmployees: 80,
        adminUsername: 'admin_hoami',
        adminPassword: 'SchoolAdmin@2026',
        adminFullName: 'Quản trị Trường Họa Mi',
        adminEmail: 'admin@hoami.edu.vn'
      });
    expect(createSchoolRes.status).toBe(201);
    tenantId = createSchoolRes.body.data.school._id;

    // Đăng nhập admin_hoami
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin_hoami', password: 'SchoolAdmin@2026', schoolCode });
    expect(adminLogin.status).toBe(200);
    tokens.admin = adminLogin.body.token;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  test('1. [E2E-03, TPT-01, HR-03..05] Tạo nhân sự đủ chức danh (kể cả general_supervisor), chặn CCCD sai, chặn HR leo quyền 403 & ghi log nhạy cảm', async () => {
    // Admin tạo Hiệu trưởng & HR
    const createPrincipal = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        employeeCode: 'NV001',
        fullName: 'Nguyễn Thị Minh Tâm',
        position: 'principal',
        phone: '0901111111',
        email: 'minhtam@hoami.edu.vn',
        idCard: '001185001234',
        salaryConfig: { baseSalary: 18000000 },
        createAccount: true,
        accountUsername: 'ht_minhtam',
        accountPassword: 'MatKhau@2026',
        accountRole: 'principal'
      });
    expect(createPrincipal.status).toBe(201);
    ids.principalEmpId = createPrincipal.body.data._id;

    const createHr = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        employeeCode: 'NV003',
        fullName: 'Phạm Thu Hương',
        position: 'hr',
        phone: '0903333333',
        email: 'thuhuong@hoami.edu.vn',
        idCard: '001190003333',
        salaryConfig: { baseSalary: 12000000 },
        createAccount: true,
        accountUsername: 'hr_thuhuong',
        accountPassword: 'MatKhau@2026',
        accountRole: 'hr'
      });
    expect(createHr.status).toBe(201);

    // Đăng nhập Hiệu trưởng & HR
    const htLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'ht_minhtam', password: 'MatKhau@2026', schoolCode });
    expect(htLogin.status).toBe(200);
    tokens.principal = htLogin.body.token;

    const hrLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'hr_thuhuong', password: 'MatKhau@2026', schoolCode });
    expect(hrLogin.status).toBe(200);
    tokens.hr = hrLogin.body.token;

    // HR-03: Chặn CCCD chứa chữ cái (400/422)
    const badCccd = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({
        employeeCode: 'NV099',
        fullName: 'Nhân viên CCCD Sai',
        position: 'teacher',
        phone: '0909998888',
        idCard: 'ABCDEFGH1234',
        salaryConfig: { baseSalary: 8000000 }
      });
    expect([400, 422]).toContain(badCccd.status);

    // TPT-01: HR tạo Tổng phụ trách với position = 'general_supervisor' thành công (201)
    const createTpt = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({
        employeeCode: 'NV002',
        fullName: 'Lê Hoàng Lan',
        position: 'general_supervisor',
        phone: '0902222222',
        email: 'hoanglan@hoami.edu.vn',
        idCard: '001192002222',
        salaryConfig: { baseSalary: 13000000 },
        createAccount: true,
        accountUsername: 'tpt_hoanglan',
        accountPassword: 'MatKhau@2026',
        accountRole: 'teacher'
      });
    expect(createTpt.status).toBe(201);

    // HR tạo Giáo viên, Kế toán, Bảo vệ
    const createGv = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({
        employeeCode: 'NV004',
        fullName: 'Trần Thu Hà',
        position: 'teacher',
        phone: '0904444444',
        email: 'thuha@hoami.edu.vn',
        idCard: '001195004444',
        salaryConfig: { baseSalary: 9500000 },
        createAccount: true,
        accountUsername: 'gv_thuha',
        accountPassword: 'MatKhau@2026',
        accountRole: 'teacher'
      });
    expect(createGv.status).toBe(201);
    ids.teacherEmpId = createGv.body.data._id;
    ids.teacherUserId = createGv.body.data.userId?._id || createGv.body.data.userId;

    const createKt = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({
        employeeCode: 'NV006',
        fullName: 'Vũ Hải Yến',
        position: 'chief_accountant',
        phone: '0906666666',
        email: 'haiyen@hoami.edu.vn',
        idCard: '001191006666',
        salaryConfig: { baseSalary: 14000000 },
        createAccount: true,
        accountUsername: 'kt_haiyen',
        accountPassword: 'MatKhau@2026',
        accountRole: 'accountant'
      });
    expect(createKt.status).toBe(201);

    const createBv = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({
        employeeCode: 'NV007',
        fullName: 'Hoàng Văn Hòa',
        position: 'security',
        phone: '0907777777',
        idCard: '001180007777',
        salaryConfig: { baseSalary: 7500000 },
        createAccount: true,
        accountUsername: 'bv_vanhoa',
        accountPassword: 'MatKhau@2026',
        accountRole: 'guard'
      });
    expect(createBv.status).toBe(201);

    for (const [key, username] of [
      ['tpt', 'tpt_hoanglan'],
      ['teacher', 'gv_thuha'],
      ['accountant', 'kt_haiyen'],
      ['guard', 'bv_vanhoa']
    ]) {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ username, password: 'MatKhau@2026', schoolCode });
      expect(res.status).toBe(200);
      tokens[key] = res.body.token;
    }

    // HR-05: HR cố tạo tài khoản role = 'admin' phải trả đúng 403
    const hrEscalate = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({
        username: 'fake_admin',
        password: 'MatKhau@2026',
        fullName: 'Fake Admin',
        role: 'admin'
      });
    expect(hrEscalate.status).toBe(403);

    // KT-01: Kế toán bị chặn đọc GET /api/hr/employees (403)
    const ktReadHr = await request(app)
      .get('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.accountant}`);
    expect(ktReadHr.status).toBe(403);

    // HR-04: Ghi log khi bấm Hiện thông tin nhạy cảm & HR xem được /api/hr/audit
    const logRes = await request(app)
      .post('/api/hr/sensitive-access-log')
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({ scope: 'employee_detail', employeeId: ids.teacherEmpId, fieldGroup: 'cccd_bank_salary' });
    expect([200, 201]).toContain(logRes.status);

    const auditEntry = await AuditLog.findOne({ tenantId, action: 'REVEAL_SENSITIVE_HR_DATA' }).lean();
    expect(auditEntry).toBeTruthy();

    const hrReadAudit = await request(app)
      .get('/api/hr/audit')
      .set('Authorization', `Bearer ${tokens.hr}`);
    expect(hrReadAudit.status).toBe(200);

    // HR-09: Lọc nhân sự theo departmentCode
    const deptFilterRes = await request(app)
      .get('/api/hr/employees?departmentCode=KINDERGARTEN_BLOCK')
      .set('Authorization', `Bearer ${tokens.hr}`);
    expect(deptFilterRes.status).toBe(200);
    expect(deptFilterRes.body.data.some((e) => e.fullName === 'Trần Thu Hà')).toBe(true);
  });

  test('2. [HT-03, TPT-02, E2E-18, BV-07] Tổng phụ trách tạo lớp, xem báo cáo vắng toàn trường, giải tỏa Khẩn cấp & không nằm trong GVCN đứng lớp', async () => {
    // TPT-02: Tổng phụ trách tạo lớp MAM-01
    const createClass = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.tpt}`)
      .send({
        name: 'MAM-01',
        displayName: 'Lớp Mẫu giáo Bé Mầm 1',
        ageGroup: '3-4',
        schoolYear: '2026-2027',
        maxSize: 25
      });
    expect(createClass.status).toBe(201);
    ids.classroomId = createClass.body.data._id;

    // HT-03: Tổng phụ trách & Hiệu trưởng không nằm trong danh sách ứng viên gán làm GVCN đứng lớp
    const assignTeachersList = await request(app)
      .get('/api/classrooms/teacher-candidates')
      .set('Authorization', `Bearer ${tokens.principal}`);
    expect(assignTeachersList.status).toBe(200);
    const list = assignTeachersList.body.data || [];
    expect(list.some((u) => u.username === 'tpt_hoanglan' || u.username === 'ht_minhtam')).toBe(false);
    expect(list.some((u) => u.username === 'gv_thuha')).toBe(true);

    // Hiệu trưởng gán cô Trần Thu Hà làm GVCN lớp MAM-01
    const assignGv = await request(app)
      .put(`/api/classrooms/${ids.classroomId}/homeroom-teacher`)
      .set('Authorization', `Bearer ${tokens.principal}`)
      .send({ teacherId: ids.teacherUserId });
    expect(assignGv.status).toBe(200);

    // Thêm học sinh Trần Bảo Ngọc vào lớp MAM-01 (tự tạo TK Phụ huynh 0988333444 / 12345678)
    const createStudent = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        fullName: 'Trần Bảo Ngọc',
        birthDate: '2022-08-20',
        gender: 'female',
        classroomId: ids.classroomId,
        parentalConsent: { consented: true, policyVersion: 'LUAT91-2025-ND356-2025' },
        parents: [
          {
            fullName: 'Trần Quốc Tuấn',
            relationship: 'father',
            phone: '0988333444',
            isPrimary: true
          }
        ]
      });
    expect(createStudent.status).toBe(201);
    ids.studentId = createStudent.body.data._id;

    // Giáo viên điểm danh vắng cho bé Bảo Ngọc hôm nay
    const workDate = getWorkDate();
    const markAtt = await request(app)
      .post('/api/attendance/bulk')
      .set('Authorization', `Bearer ${tokens.teacher}`)
      .send({
        classroomId: ids.classroomId,
        attendDate: workDate,
        records: [{ studentId: ids.studentId, status: 'absent', note: 'Nghỉ thử UAT' }]
      });
    expect([200, 201]).toContain(markAtt.status);

    // E2E-18: Tổng phụ trách xem Báo cáo vắng toàn trường thấy đủ bản ghi (không bị trả về 0!)
    const tptReport = await request(app)
      .get(`/api/attendance/reports/absence?startDate=${workDate}&endDate=${workDate}`)
      .set('Authorization', `Bearer ${tokens.tpt}`);
    expect(tptReport.status).toBe(200);
    const reportRows = tptReport.body.data?.records || tptReport.body.data || [];
    expect(Array.isArray(reportRows) ? reportRows.length : 0).toBeGreaterThan(0);

    // BV-07: Bảo vệ kích hoạt Chế độ khẩn cấp -> Tổng phụ trách xác nhận giải tỏa thành công
    const activateEmg = await request(app)
      .post('/api/guard/emergency-mode')
      .set('Authorization', `Bearer ${tokens.guard}`)
      .send({
        level: 'security',
        title: 'Diễn tập phương án an ninh cổng trường UAT',
        instructions: 'Tạm khóa cổng phụ, giữ học sinh ổn định trong phòng học'
      });
    expect([200, 201]).toContain(activateEmg.status);
    const emgId = activateEmg.body.data._id;

    const resolveEmg = await request(app)
      .patch(`/api/guard/emergency-mode/${emgId}/resolve`)
      .set('Authorization', `Bearer ${tokens.tpt}`)
      .send({ resolutionNote: 'Đã hoàn tất diễn tập an toàn toàn trường' });
    expect(resolveEmg.status).toBe(200);
  });

  test('3. [BV-06, BV-08, BV-10, E2E-12] Bảo vệ bị chặn trả trẻ thủ công 403 & che SĐT còn 4 số cuối; Phụ huynh đăng ký Ông nội có CCCD và đặt lịch QR ngay', async () => {
    // BV-10 & BV-08: Bảo vệ tìm học sinh không dấu "bao ngoc" & kiểm tra che SĐT
    const guardSearch = await request(app)
      .get('/api/guard/students?q=bao%20ngoc')
      .set('Authorization', `Bearer ${tokens.guard}`);
    expect(guardSearch.status).toBe(200);
    expect(guardSearch.body.data.length).toBe(1);
    expect(guardSearch.body.data[0].fullName).toBe('Trần Bảo Ngọc');

    // BV-06: Bảo vệ gọi POST /api/pickups/direct-handover bị chặn cứng 403
    const guardBypass = await request(app)
      .post('/api/pickups/direct-handover')
      .set('Authorization', `Bearer ${tokens.guard}`)
      .send({
        studentId: ids.studentId,
        pickerName: 'Người lạ tự nhập',
        relation: 'Khác'
      });
    expect(guardBypass.status).toBe(403);

    // E2E-12: Phụ huynh đăng nhập mật khẩu mặc định 12345678
    const parentLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: '0988333444', password: '12345678', schoolCode });
    expect(parentLogin.status).toBe(200);
    tokens.parent = parentLogin.body.token;

    // Phụ huynh lưu 1 chạm người đón mới "Trần Văn Ông" (có CCCD) -> đặt lịch đón hôm nay sinh QR ngay kèm cờ đối chiếu CCCD
    const workDate = getWorkDate();
    const submitPickerReq = await request(app)
      .post('/api/student-profile-change-requests')
      .set('Authorization', `Bearer ${tokens.parent}`)
      .send({
        studentId: ids.studentId,
        changes: {
          authorizedPickers: [
            {
              fullName: 'Trần Văn Ông',
              relationship: 'Ông nội',
              phone: '0977555666',
              identityCard: '001055006789'
            }
          ]
        }
      });
    expect([200, 201]).toContain(submitPickerReq.status);

    const createPickup = await request(app)
      .post('/api/pickups')
      .set('Authorization', `Bearer ${tokens.parent}`)
      .send({
        studentId: ids.studentId,
        pickupDate: workDate,
        expectedPickupTime: '16:30',
        pickerId: 'pending:0',
        note: 'Ông nội đón bé buổi chiều'
      });
    expect([200, 201]).toContain(createPickup.status);
    expect(createPickup.body.data?.qrToken || createPickup.body.data?.pickupCode || createPickup.body.data?._id).toBeTruthy();

    // Bảo vệ xem danh sách đón trẻ hôm nay: SĐT phải được che không lộ nguyên 10 chữ số "0977555666"
    const guardPickupList = await request(app)
      .get(`/api/pickups/today?pickupDate=${workDate}`)
      .set('Authorization', `Bearer ${tokens.guard}`);
    expect(guardPickupList.status).toBe(200);
    const serialized = JSON.stringify(guardPickupList.body.data || []);
    expect(serialized.includes('0977555666')).toBe(false);
    expect(serialized.includes('5666')).toBe(true);
  });

  test('4. [HR-10, HR-13, KT-07, KT-09, KT-11, E2E-15, E2E-17] Hiệu chỉnh công, tìm hóa đơn không dấu, hủy hóa đơn chưa thu, khóa sổ Bếp & Khóa kỳ kế toán chặn ghi lùi', async () => {
    const todayDate = getWorkDate();
    const workDate = resolveRecentWeekday(todayDate);
    const currentMonth = workDate.slice(0, 7);
    const period = `${currentMonth.slice(5, 7)}-${currentMonth.slice(0, 4)}`;

    // HR-10: HR hiệu chỉnh giờ vào/ra thủ công cho GV Trần Thu Hà kèm lý do
    const overrideRes = await request(app)
      .post('/api/timekeeping/manual-override')
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({
        employeeId: ids.teacherEmpId,
        workDate,
        checkInTime: '07:15',
        checkOutTime: '16:45',
        reason: 'Bổ sung công do buổi sáng quên thẻ từ'
      });
    expect([200, 201]).toContain(overrideRes.status);

    // HR-13: GV tạo đơn xin nghỉ -> HR duyệt thành công; Hiệu trưởng tạo đơn xin nghỉ -> HR duyệt bị chặn 403
    const gvLeave = await request(app)
      .post('/api/hr/leave-requests')
      .set('Authorization', `Bearer ${tokens.teacher}`)
      .send({
        employeeId: ids.teacherEmpId,
        leaveType: 'annual',
        startDate: workDate,
        endDate: workDate,
        reason: 'Xin nghỉ phép giải quyết việc gia đình'
      });
    expect(gvLeave.status).toBe(201);

    const hrApproveGv = await request(app)
      .patch(`/api/hr/leave-requests/${gvLeave.body.data._id}/review`)
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({ approved: true });
    expect(hrApproveGv.status).toBe(200);

    const htLeave = await request(app)
      .post('/api/hr/leave-requests')
      .set('Authorization', `Bearer ${tokens.principal}`)
      .send({
        employeeId: ids.principalEmpId,
        leaveType: 'annual',
        startDate: workDate,
        endDate: workDate,
        reason: 'Hiệu trưởng đi công tác sở GD'
      });
    expect(htLeave.status).toBe(201);

    const hrTryApprovePrincipal = await request(app)
      .patch(`/api/hr/leave-requests/${htLeave.body.data._id}/review`)
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({ approved: true });
    expect(hrTryApprovePrincipal.status).toBe(403);

    // KT-09 & KT-11: Kế toán tạo hóa đơn cho Trần Bảo Ngọc -> Tìm không dấu "bao ngoc" -> Kế toán hủy hóa đơn chưa thu
    const createInv = await request(app)
      .post('/api/finance/tuition')
      .set('Authorization', `Bearer ${tokens.accountant}`)
      .send({
        studentId: ids.studentId,
        period,
        dueDate: workDate,
        tuitionFee: 2500000,
        mealFee: 990000,
        boardingFee: 300000
      });
    expect(createInv.status).toBe(201);
    const invoiceId = createInv.body.data._id;

    const searchInv = await request(app)
      .get(`/api/finance/invoices?period=${period}&search=bao%20ngoc`)
      .set('Authorization', `Bearer ${tokens.accountant}`);
    expect(searchInv.status).toBe(200);
    const invList = searchInv.body.data?.invoices || searchInv.body.data || [];
    expect(invList.length).toBe(1);

    const cancelInv = await request(app)
      .put(`/api/finance/tuition/cancel/${invoiceId}`)
      .set('Authorization', `Bearer ${tokens.accountant}`)
      .send({ reason: 'Lập lại biểu phí kiểm thử UAT' });
    expect(cancelInv.status).toBe(200);

    // E2E-17: Khi ngày Bếp đã chốt (KitchenDayClosing), Giáo viên sửa điểm danh ngày đó bị chặn 409
    await KitchenDayClosing.create({
      tenantId,
      dateKey: workDate,
      closedBy: ids.teacherUserId,
      note: 'Chốt sổ bếp cuối ngày'
    });
    const editAfterKitchenClosed = await request(app)
      .post('/api/attendance/bulk')
      .set('Authorization', `Bearer ${tokens.teacher}`)
      .send({
        classroomId: ids.classroomId,
        attendDate: workDate,
        records: [{ studentId: ids.studentId, status: 'present' }]
      });
    expect(editAfterKitchenClosed.status).toBe(409);
    await KitchenDayClosing.deleteMany({ tenantId, dateKey: workDate });

    // KT-07 & E2E-15: Kế toán chốt kỳ kế toán tháng hiện tại thành công -> Chặn sửa điểm danh, chấm công & chi vận hành (409)
    const closePeriodRes = await request(app)
      .post(`/api/finance/accounting-period/${currentMonth}/close`)
      .set('Authorization', `Bearer ${tokens.accountant}`)
      .send({ reason: 'Hoàn tất đối soát thu chi và khóa sổ cuối kỳ UAT' });
    expect(closePeriodRes.status).toBe(200);

    // Chặn Kế toán tự mở lại kỳ (chỉ Hiệu trưởng / Admin mới được mở lại!)
    const ktTryReopen = await request(app)
      .post(`/api/finance/accounting-period/${currentMonth}/reopen`)
      .set('Authorization', `Bearer ${tokens.accountant}`)
      .send({ reason: 'Kế toán thử tự mở lại kỳ đã khóa' });
    expect(ktTryReopen.status).toBe(403);

    // Chặn sửa điểm danh học sinh trong kỳ đã khóa (409 + thông báo chuẩn MM/YYYY)
    const attLocked = await request(app)
      .post('/api/attendance/bulk')
      .set('Authorization', `Bearer ${tokens.teacher}`)
      .send({
        classroomId: ids.classroomId,
        attendDate: workDate,
        records: [{ studentId: ids.studentId, status: 'present' }]
      });
    expect(attLocked.status).toBe(409);
    expect(attLocked.body.message).toMatch(/đã khóa sổ/i);

    // Chặn hiệu chỉnh chấm công nhân sự trong kỳ đã khóa (409)
    const tkLocked = await request(app)
      .post('/api/timekeeping/manual-override')
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({
        employeeId: ids.teacherEmpId,
        workDate,
        checkInTime: '07:00',
        checkOutTime: '17:00',
        reason: 'Thử sửa lùi vào kỳ đã khóa'
      });
    expect(tkLocked.status).toBe(409);

    // Chặn ghi chi vận hành trực tiếp vào kỳ đã khóa (409)
    const expLocked = await request(app)
      .post('/api/finance/operating-expenses/direct')
      .set('Authorization', `Bearer ${tokens.principal}`)
      .set('Idempotency-Key', 'uat-direct-exp-locked-01')
      .send({
        category: 'utilities',
        payee: 'Công ty Điện lực Hà Nội',
        description: 'Chi điện nước lùi kỳ',
        amount: 1500000,
        paidAt: workDate,
        method: 'bank_transfer',
        documentNumber: 'PC-UAT-001',
        transactionRef: 'TXN-UAT-001'
      });
    expect(expLocked.status).toBe(409);
    expect(expLocked.body.message).toMatch(/đã khóa sổ/i);

    // Hiệu trưởng mở lại kỳ thành công -> Ghi chi vận hành trực tiếp 1 bước thành công!
    const htReopen = await request(app)
      .post(`/api/finance/accounting-period/${currentMonth}/reopen`)
      .set('Authorization', `Bearer ${tokens.principal}`)
      .send({ reason: 'Hiệu trưởng phê duyệt mở lại kỳ để bổ sung chứng từ' });
    expect(htReopen.status).toBe(200);

    const directExpOk = await request(app)
      .post('/api/finance/operating-expenses/direct')
      .set('Authorization', `Bearer ${tokens.principal}`)
      .set('Idempotency-Key', 'uat-direct-exp-ok-02')
      .send({
        category: 'utilities',
        payee: 'Công ty Điện lực Hà Nội',
        description: 'Thanh toán tiền điện nước tháng',
        amount: 3500000,
        paidAt: workDate,
        method: 'bank_transfer',
        documentNumber: 'PC-UAT-002',
        transactionRef: 'TXN-UAT-002',
        note: 'Hiệu trưởng duyệt chi trực tiếp'
      });
    expect([200, 201]).toContain(directExpOk.status);
  });

  test('5. [Exception Hardening] Xử lý an toàn mọi dữ liệu sai / rỗng / tràn kiểu từ người dùng không bao giờ gây HTTP 500, lọc ?campus=all chuẩn & Tổng phụ trách phát thông báo nội bộ', async () => {
    const todayDate = getWorkDate();
    const workDate = resolveRecentWeekday(todayDate);
    const currentMonth = workDate.slice(0, 7);

    // 5a. Gửi body rỗng hoặc reason kiểu Object ({}) vào closePeriod / manualTimekeepingOverride -> Phải trả 400/422, tuyệt đối không crash 500 hay lưu "[object Object]"
    const emptyClose = await request(app)
      .post(`/api/finance/accounting-period/${currentMonth}/close`)
      .set('Authorization', `Bearer ${tokens.accountant}`);
    expect([400, 422]).toContain(emptyClose.status);

    const objectReasonClose = await request(app)
      .post(`/api/finance/accounting-period/${currentMonth}/close`)
      .set('Authorization', `Bearer ${tokens.accountant}`)
      .send({ reason: { hack: true } });
    expect([400, 422]).toContain(objectReasonClose.status);

    const invalidMonthClose = await request(app)
      .post('/api/finance/accounting-period/2026-13/close')
      .set('Authorization', `Bearer ${tokens.accountant}`)
      .send({ reason: 'Thử chốt tháng 13 không tồn tại' });
    expect([400, 422]).toContain(invalidMonthClose.status);

    const objectReasonOverride = await request(app)
      .post('/api/timekeeping/manual-override')
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({
        employeeId: ids.teacherEmpId,
        workDate,
        checkInTime: '07:15',
        checkOutTime: '16:45',
        reason: { bad: 1 }
      });
    expect([400, 422]).toContain(objectReasonOverride.status);

    // 5b. Truyền mảng ?period[]=..., số trang thực/tràn BSON và ngày lịch không tồn tại 2026-02-31 -> Không bao giờ trả HTTP 500
    const arrayPeriodInv = await request(app)
      .get('/api/finance/invoices?period[]=12-2026&period[]=11-2026&page=1.7')
      .set('Authorization', `Bearer ${tokens.accountant}`);
    expect(arrayPeriodInv.status).toBeLessThan(500);

    const overflowGuardPage = await request(app)
      .get('/api/guard/students?q=bao&page=9007199254740991')
      .set('Authorization', `Bearer ${tokens.guard}`);
    expect([400, 422]).toContain(overflowGuardPage.status);

    const fakeCalendarDateSlips = await request(app)
      .get('/api/system/accounts/handover-slips?fromDate=2026-02-31')
      .set('Authorization', `Bearer ${tokens.hr}`);
    expect([400, 422]).toContain(fakeCalendarDateSlips.status);

    const primitiveSalaryEmp = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({
        employeeCode: 'NV888',
        fullName: 'Nhân viên Thử Kiểu Sai',
        position: 'teacher',
        salaryConfig: 9999999
      });
    expect(primitiveSalaryEmp.status).toBeLessThan(500);

    // 5c. Lọc ?campus=all trên Lớp học và Hóa đơn vẫn trả dữ liệu đầy đủ (không bị lọc nhầm campus="all" ra 0)
    const allCampusClasses = await request(app)
      .get('/api/classrooms?campus=all')
      .set('Authorization', `Bearer ${tokens.principal}`);
    expect(allCampusClasses.status).toBe(200);
    expect((allCampusClasses.body.data || []).length).toBeGreaterThan(0);

    // 5d. Tổng phụ trách phát thông báo nội bộ thành công (200/201) và Phụ huynh/Bảo vệ bị chặn đọc đề xuất mua sắm (403)
    const tptNotice = await request(app)
      .post('/api/hr/internal/announcements')
      .set('Authorization', `Bearer ${tokens.tpt}`)
      .send({
        category: 'general',
        priority: 'normal',
        title: 'Thông báo sinh hoạt chuyên môn tuần tới',
        message: 'Các khối lớp chuẩn bị học cụ góc thiên nhiên cho hoạt động thứ Hai.',
        roles: ['teacher'],
        requestId: 'uat-tpt-notice-01'
      });
    expect([200, 201]).toContain(tptNotice.status);

    const guardProcurementBlocked = await request(app)
      .get('/api/procurement/requests')
      .set('Authorization', `Bearer ${tokens.guard}`);
    expect(guardProcurementBlocked.status).toBe(403);
  });
});
