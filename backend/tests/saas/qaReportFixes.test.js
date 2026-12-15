/**
 * Bộ kiểm thử tích hợp xác nhận toàn bộ bản vá Báo cáo Chạy thử Lần 1 & Lần 2 (Mầm non Hoa Nắng).
 * Chạy trực tiếp trên MongoDB Replica Set thật (MongoMemoryReplSet) ở chế độ Production SaaS (`phase1e`).
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';

jest.setTimeout(120000);

const request = require('supertest');
const testDbBootstrap = require('../../src/saas/testDbBootstrap');
const createSaasApp = require('../../src/saas/createSaasApp');
const { generateSchoolUserToken, generatePlatformAdminToken } = require('../../src/saas/utils/saasJwt');
const PlatformAdmin = require('../../src/models/zone1_system/PlatformAdmin');
const { ensureDefaultAdminAccount } = require('../../src/services/defaultAdminBootstrapService');
const { hashPassword } = require('../../src/utils/passwordHash');
const { getWorkDate, startOfWorkDate } = require('../../src/utils/dateHelpers');

const Tenant = require('../../src/models/zone1_system/Tenant');
const User = require('../../src/models/zone1_system/User');
const AuditLog = require('../../src/models/zone1_system/AuditLog');
const Classroom = require('../../src/models/zone3_school/Classroom');
const Student = require('../../src/models/zone3_school/Student');
const StudentAttendance = require('../../src/models/zone3_school/StudentAttendance');
const Employee = require('../../src/models/zone2_hr/Employee');
const AttendanceRecord = require('../../src/models/zone2_hr/AttendanceRecord');
const Payroll = require('../../src/models/zone2_hr/Payroll');
const TuitionFee = require('../../src/models/zone4_finance/TuitionFee');
const Payment = require('../../src/models/zone4_finance/Payment');
const Menu = require('../../src/models/zone5_nutrition/Menu');
const ProcurementRequest = require('../../src/models/zone6_procurement/ProcurementRequest');
const Report = require('../../src/models/zone7_reporting/Report');

describe('QA & Security Evaluation Fixes — Full Replica Set Verification (phase1e)', () => {
  let bootstrapInstance;
  let app;
  let tenantA;
  let tenantB;
  let adminA;
  let adminB;
  let tokenAdminA;
  let tokenAdminB;
  let tokenSuperAdmin;
  let classroomA1;
  let classroomA2;

  beforeAll(async () => {
    bootstrapInstance = await testDbBootstrap.startTestDb({
      instanceOpts: [{ dbName: 'school_qa_report_fixes_test' }]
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
      Student.syncIndexes(),
      StudentAttendance.syncIndexes(),
      Employee.syncIndexes(),
      AttendanceRecord.syncIndexes(),
      Payroll.syncIndexes(),
      TuitionFee.syncIndexes(),
      Payment.syncIndexes(),
      Menu.syncIndexes(),
      ProcurementRequest.syncIndexes(),
      Report.syncIndexes()
    ]);

    tenantA = await Tenant.create({
      code: 'HOANANG-A',
      name: 'Trường Mầm non Hoa Nắng - Cơ sở A',
      status: 'active'
    });
    tenantB = await Tenant.create({
      code: 'HOANANG-B',
      name: 'Trường Mầm non Hoa Nắng - Cơ sở B',
      status: 'active'
    });

    const passwordHash = await hashPassword('Admin@123456');
    adminA = await User.create({
      tenantId: tenantA._id,
      username: 'admin',
      passwordHash,
      role: 'admin',
      status: 'active',
      profile: { fullName: 'Quản trị hệ thống Hoa Nắng' }
    });
    adminB = await User.create({
      tenantId: tenantB._id,
      username: 'admin_b',
      passwordHash,
      role: 'admin',
      status: 'active',
      profile: { fullName: 'Quản trị Cơ sở B' }
    });

    tokenAdminA = generateSchoolUserToken(adminA, tenantA);
    tokenAdminB = generateSchoolUserToken(adminB, tenantB);
    await ensureDefaultAdminAccount({ useLegacyApp: false });
    const qaSuperAdmin = await PlatformAdmin.findOne({ username: 'admin' }).lean();
    tokenSuperAdmin = generatePlatformAdminToken(qaSuperAdmin);

    classroomA1 = await Classroom.create({
      tenantId: tenantA._id,
      name: 'Mầm 1',
      ageGroup: '3-4',
      schoolYear: '2026-2027',
      maxSize: 25,
      status: 'active'
    });
    classroomA2 = await Classroom.create({
      tenantId: tenantA._id,
      name: 'Chồi 1',
      ageGroup: '4-5',
      schoolYear: '2026-2027',
      maxSize: 25,
      status: 'active'
    });
  });

  afterAll(async () => {
    if (bootstrapInstance) {
      await bootstrapInstance.stop();
    }
  });

  test('1. Bảo mật HTTP Headers, ẩn X-Powered-By và xử lý JSON lỗi thân thiện tiếng Việt', async () => {
    const healthRes = await request(app)
      .get('/api/health')
      .set('X-Forwarded-Proto', 'https');

    expect(healthRes.status).toBe(200);
    expect(healthRes.headers['x-powered-by']).toBeUndefined();
    expect(healthRes.headers['x-content-type-options']).toBe('nosniff');
    expect(healthRes.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(healthRes.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(healthRes.headers['permissions-policy']).toContain('camera=(self)');
    expect(healthRes.headers['content-security-policy']).toContain("default-src 'self'");
    expect(healthRes.headers['strict-transport-security']).toContain('max-age=31536000');

    const badJsonRes = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"username": "admin", broken_json');

    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.headers['content-type']).toMatch(/json/);
    expect(badJsonRes.body.message).toMatch(/định dạng/i);
  });

  test('2. Thêm mới, chỉnh sửa và chuyển lớp học sinh trên Replica Set không bị lỗi 500 transaction', async () => {
    const createRes = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        fullName: 'Nguyễn Minh Khôi',
        birthDate: '2022-05-15',
        gender: 'male',
        classroomId: String(classroomA1._id),
        schoolYear: '2026-2027',
        emergencyContact: { name: 'Nguyễn Văn Hùng', phone: '0901234567', relationship: 'Bố' }
      });

    expect(createRes.status).toBe(201);
    const studentId = createRes.body.data._id;
    expect(createRes.body.data.studentCode).toBeTruthy();

    const updateRes = await request(app)
      .put(`/api/students/${studentId}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        fullName: 'Nguyễn Minh Khôi',
        address: '123 Nguyễn Trãi, Quận 1'
      });
    expect(updateRes.status).toBe(200);

    const transferRes = await request(app)
      .post(`/api/students/${studentId}/transfer`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .set('Idempotency-Key', 'qa-test-transfer-001')
      .send({
        toClassroomId: String(classroomA2._id),
        reason: 'Chuyển lớp theo độ tuổi',
        effectiveDate: getWorkDate()
      });
    expect(transferRes.status).toBe(200);
    expect(String(transferRes.body.data.classroomId || transferRes.body.data.student?.classroomId)).toBe(String(classroomA2._id));
  });

  test('3. Điểm danh tự điền checkInTime, Dashboard tính đúng Doanh thu hôm nay + Đi muộn, và Báo cáo chất lượng lớp nhận sĩ số > 0', async () => {
    const student = await Student.findOne({ tenantId: tenantA._id });
    const todayStr = getWorkDate();

    // Điểm danh đi muộn không truyền checkInTime -> tự động gán giờ đến
    const attRes = await request(app)
      .post('/api/attendance')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        studentId: String(student._id),
        classroomId: String(student.classroomId),
        attendDate: todayStr,
        status: 'late'
      });
    expect([200, 201]).toContain(attRes.status);
    expect(attRes.body.data.checkInTime).toBeTruthy();

    // Ghi nhận 1 khoản thu học phí hôm nay cho tenantA
    const invoice = await TuitionFee.create({
      tenantId: tenantA._id,
      studentId: student._id,
      studentName: student.fullName,
      classroomId: student.classroomId,
      className: 'Chồi 1',
      period: '09-2026',
      tuitionBase: 2000000,
      mealFee: 880000,
      totalAmount: 2880000,
      paidAmount: 1500000,
      dueDate: new Date('2026-09-15T00:00:00.000Z'),
      status: 'partial'
    });
    await Payment.create({
      tenantId: tenantA._id,
      invoiceId: invoice._id,
      amount: 1500000,
      method: 'bank_transfer',
      idempotencyKey: 'qa-test-pay-001',
      paidAt: new Date(),
      recordedBy: adminA._id
    });

    const dashRes = await request(app)
      .get('/api/reports/dashboard')
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.summary.todayRevenue).toBe(1500000);
    expect(dashRes.body.data.summary.attendedToday).toBe(1);

    const qualityRes = await request(app)
      .get('/api/reports/class-quality')
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(qualityRes.status).toBe(200);
    const choi1Row = qualityRes.body.data.classes.find((c) => c.className === 'Chồi 1');
    expect(choi1Row).toBeDefined();
    expect(choi1Row.totalEnrolled).toBeGreaterThan(0);
  });

  test('4. Tự động khấu trừ tiền ăn các ngày nghỉ có phép tháng trước khi phát hành hóa đơn tháng sau', async () => {
    const student = await Student.findOne({ tenantId: tenantA._id });
    // Tạo 2 ngày nghỉ có phép trong tháng 10/2026
    await StudentAttendance.create([
      {
        tenantId: tenantA._id,
        studentId: student._id,
        studentName: student.fullName,
        classroomId: student.classroomId,
        className: 'Chồi 1',
        attendDate: startOfWorkDate('2026-10-12'),
        status: 'absent_permission',
        recordedBy: adminA._id,
        recordedByName: 'Quản trị hệ thống'
      },
      {
        tenantId: tenantA._id,
        studentId: student._id,
        studentName: student.fullName,
        classroomId: student.classroomId,
        className: 'Chồi 1',
        attendDate: startOfWorkDate('2026-10-13'),
        status: 'absent_permission',
        recordedBy: adminA._id,
        recordedByName: 'Quản trị hệ thống'
      }
    ]);

    // Phát hành hóa đơn kỳ 11-2026 với mealFee = 880.000đ (40.000đ/ngày x 22 ngày) -> giảm trừ 80.000đ
    const invRes = await request(app)
      .post('/api/finance/tuition')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        studentId: String(student._id),
        classroomId: String(student.classroomId),
        period: '11-2026',
        tuitionBase: 2000000,
        mealFee: 880000,
        discount: 0,
        dueDate: '2026-11-15'
      });

    expect(invRes.status).toBe(201);
    expect(invRes.body.data.discount).toBe(80000);
    expect(invRes.body.data.totalAmount).toBe(2800000);
    expect(invRes.body.data.note).toContain('Khấu trừ 2 ngày ăn nghỉ có phép kỳ 10-2026');
  });

  test('5. Tạo tài khoản nội bộ liên kết hồ sơ nhân sự có sẵn và tính bảng lương > 0đ thành công', async () => {
    const preExistingEmp = await Employee.create({
      tenantId: tenantA._id,
      userId: null,
      employeeCode: 'NV0099',
      fullName: 'Trần Thị Thu Hà',
      phone: '0988777666',
      position: 'teacher',
      payrollRole: 'teacher',
      status: 'active',
      salaryConfig: {
        baseSalary: 13000000,
        positionAllowance: 500000,
        lunchAllowance: 600000,
        standardWorkDays: 26
      }
    });

    const accRes = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        username: 'gv_thuha',
        password: 'Password@123',
        role: 'teacher',
        existingEmployeeId: String(preExistingEmp._id),
        profile: { fullName: 'Trần Thị Thu Hà', phone: '0988777666' }
      });

    expect(accRes.status).toBe(201);
    expect(accRes.body.data.employeeId).toBe('NV0099');

    // Đảm bảo không sinh bản ghi Employee trùng lặp
    const empCount = await Employee.countDocuments({ tenantId: tenantA._id, fullName: 'Trần Thị Thu Hà' });
    expect(empCount).toBe(1);

    // Tạo 20 ngày công đã chốt trong tháng 10/2026 cho giáo viên này
    await AttendanceRecord.create({
      tenantId: tenantA._id,
      userId: accRes.body.data._id,
      employeeName: 'Trần Thị Thu Hà',
      workDate: startOfWorkDate('2026-10-05'),
      checkInTime: new Date('2026-10-05T00:30:00.000Z'),
      checkOutTime: new Date('2026-10-05T10:00:00.000Z'),
      status: 'present',
      workday: 20,
      finalized: true
    });

    const payrollRes = await request(app)
      .post('/api/hr/payroll/generate')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ month: 10, year: 2026 });

    expect(payrollRes.status).toBe(200);
    expect(payrollRes.body.data.results.length).toBe(1);
    expect(payrollRes.body.data.results[0].netSalary).toBeGreaterThan(8000000);
  });

  test('6. Admin có toàn quyền tạo & phê duyệt Đề xuất mua sắm và Thực đơn tuần mà không bị chặn maker-checker', async () => {
    const procCreate = await request(app)
      .post('/api/procurement/requests')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        reason: 'Mua quạt mát bổ sung cho lớp Chồi 1',
        category: 'equipment',
        urgency: 'urgent',
        items: [{ itemName: 'Quạt treo tường Panasonic', quantity: 2, unit: 'cái', estimatedPrice: 1200000 }]
      });
    expect(procCreate.status).toBe(201);

    // Admin duyệt ngay (kể cả không truyền level) -> chuyển thẳng sang approved_l2
    const procApprove = await request(app)
      .put(`/api/procurement/requests/${procCreate.body.data._id}/approve`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ status: 'approved' });
    expect(procApprove.status).toBe(200);
    expect(procApprove.body.data.status).toBe('approved_l2');

    // Nguyên liệu báo lỗi tiếng Việt rõ ràng nếu sai danh mục
    const badIng = await request(app)
      .post('/api/nutrition/ingredients')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ name: 'Thịt heo', unit: 'kg', category: 'invalid_cat', caloriesPer100g: 242 });
    expect([400, 422]).toContain(badIng.status);

    // Admin tự tạo và tự duyệt thực đơn đủ 5 ngày Thứ Hai -> Thứ Sáu
    const fullWeekDays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map((dayOfWeek) => ({
      dayOfWeek,
      breakfast: { dishName: 'Cháo thịt bằm', calories: 250, items: [{ dishName: 'Cháo thịt bằm', calories: 250 }] },
      morningSnack: { dishName: 'Sữa tươi', calories: 120, items: [{ dishName: 'Sữa tươi', calories: 120 }] },
      lunch: {
        mainDishes: [{ dishName: 'Thịt kho trứng', calories: 350 }],
        soupDishes: [{ dishName: 'Canh bí đỏ', calories: 100 }]
      },
      afternoonSnack: { dishName: 'Sữa chua', calories: 110, items: [{ dishName: 'Sữa chua', calories: 110 }] },
      // Tổng ngày = 250 + 120 + 350 + 100 + 110 (thẩm định dinh dưỡng khi duyệt đọc các tổng này)
      totalCalories: 930,
      totalProtein: 35,
      totalFat: 31,
      totalCarbs: 128
    }));

    const menuDoc = await Menu.create({
      tenantId: tenantA._id,
      classroomId: classroomA2._id,
      className: 'Chồi 1',
      schoolYear: '2026-2027',
      weekNumber: 45,
      startDate: new Date('2026-11-02T00:00:00.000Z'),
      endDate: new Date('2026-11-06T00:00:00.000Z'),
      status: 'pending_approval',
      createdBy: adminA._id,
      days: fullWeekDays
    });

    const menuApprove = await request(app)
      .post(`/api/nutrition/menus/${menuDoc._id}/approve`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ note: 'Đã xem lưu ý lặp món chính, chấp thuận' });
    expect(menuApprove.status).toBe(200);
    expect(menuApprove.body.data.status).toBe('published');
  });

  test('7. Toàn bộ các endpoint Nhóm A (Phụ huynh, Nội bộ, Nhật ký HR, Kiosk, Báo cáo, Đổi mật khẩu) trả 200/201 và cô lập tuyệt đối giữa 2 trường', async () => {
    const student = await Student.findOne({ tenantId: tenantA._id });

    // 7.1 Tạo tài khoản phụ huynh & liên kết học sinh trên SaaS
    const createParentRes = await request(app)
      .post('/api/system/parents')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        username: 'ph_minhkhoi',
        password: 'Parent@1234',
        profile: { fullName: 'Nguyễn Văn Hùng', phone: '0901234567' },
        studentIds: [String(student._id)]
      });
    expect(createParentRes.status).toBe(201);
    expect(createParentRes.body.data.status).toBe('active');

    // Tenant B không nhìn thấy phụ huynh của Tenant A
    const listParentsB = await request(app)
      .get('/api/system/parents')
      .set('Authorization', `Bearer ${tokenAdminB}`);
    expect(listParentsB.status).toBe(200);
    expect(listParentsB.body.data).toHaveLength(0);

    // 7.2 Thông báo nội bộ & Nhật ký HR
    const internalRes = await request(app)
      .get('/api/hr/internal')
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(internalRes.status).toBe(200);

    const auditRes = await request(app)
      .get('/api/hr/audit')
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.data.total).toBeGreaterThan(0);

    // Tenant B không thấy nhật ký của Tenant A
    const auditResB = await request(app)
      .get('/api/hr/audit')
      .set('Authorization', `Bearer ${tokenAdminB}`);
    expect(auditResB.status).toBe(200);
    expect(auditResB.body.data.rows.some((r) => r.actorUsername === 'admin')).toBe(false);

    // 7.3 Kiosk check-in bằng mã nhân viên
    const kioskRes = await request(app)
      .post('/api/timekeeping/kiosk/check-in')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ identifier: 'NV0099', action: 'check-in' });
    expect([200, 201]).toContain(kioskRes.status);

    // 7.4 Báo cáo lớp, báo cáo tài chính kỳ và lưu kho báo cáo
    const classRepRes = await request(app)
      .get(`/api/reports/class/${student.classroomId}`)
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(classRepRes.status).toBe(200);

    const finRepRes = await request(app)
      .get('/api/reports/finance?period=11-2026')
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(finRepRes.status).toBe(200);
    expect(finRepRes.body.data.totalInvoices).toBe(1);

    const saveRepRes = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        reportType: 'finance',
        period: 'monthly',
        periodValue: '11-2026',
        data: finRepRes.body.data,
        note: 'Báo cáo tháng 11'
      });
    expect(saveRepRes.status).toBe(201);

    const savedListB = await request(app)
      .get('/api/reports')
      .set('Authorization', `Bearer ${tokenAdminB}`);
    expect(savedListB.status).toBe(200);
    expect(savedListB.body.data).toHaveLength(0);

    // 7.5 Đổi mật khẩu cá nhân (/api/auth/me/password)
    const pwRes = await request(app)
      .post('/api/auth/me/password')
      .set('Authorization', `Bearer ${tokenAdminB}`)
      .send({ currentPassword: 'Admin@123456', newPassword: 'NewAdmin@123456' });
    expect(pwRes.status).toBe(200);
  });

  test('8. PM Requirements: Lớp < 3 tuổi (6 tháng+), Phân hiệu, Excel mẫu 2 Phụ huynh + Mã định danh & Đẩy tổng nhiều lớp', async () => {
    const ExcelJS = require('exceljs');

    // 8.1 Tạo lớp Nhà trẻ 6–12 tháng ở Cơ sở chính và lớp Nhà trẻ 1–2 tuổi ở Phân hiệu 2
    const nurseryRes = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        name: 'Nhà trẻ 6T-A',
        fullName: 'Nhà trẻ 6–12 tháng A',
        campus: 'Cơ sở chính',
        ageGroup: '6-12m',
        maxSize: 18,
        schoolYear: '2026-2027'
      });
    expect(nurseryRes.status).toBe(201);
    expect(nurseryRes.body.data.ageGroup).toBe('6-12m');
    expect(nurseryRes.body.data.campus).toBe('Cơ sở chính');

    // Khai báo Phân hiệu 2 qua SuperAdmin trước khi gán lớp học vào phân hiệu (tuân thủ chặt chẽ chuẩn không cho tạo "Phân hiệu Ma")
    const registerPh2Res = await request(app)
      .post(`/api/multi-school/schools/${tenantA._id}/campuses`)
      .set('Authorization', `Bearer ${tokenSuperAdmin}`)
      .send({
        code: 'PH-2',
        name: 'Phân hiệu 2',
        address: 'Số 88 Mỹ Đình, Nam Từ Liêm'
      });
    expect(registerPh2Res.status).toBe(201);

    const toddlerBranchRes = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        name: 'Nhà trẻ 1-2B',
        fullName: 'Nhà trẻ 1–2 tuổi Phân hiệu 2',
        campus: 'Phân hiệu 2',
        ageGroup: '1-2',
        maxSize: 20,
        schoolYear: '2026-2027'
      });
    expect(toddlerBranchRes.status).toBe(201);
    expect(toddlerBranchRes.body.data.campus).toBe('Phân hiệu 2');

    // Lọc lớp theo Phân hiệu 2 (cách ly chuẩn Multi-Tenant)
    const branchListRes = await request(app)
      .get('/api/classrooms')
      .query({ campus: 'Phân hiệu 2' })
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(branchListRes.status).toBe(200);
    expect(branchListRes.body.data).toHaveLength(1);
    expect(branchListRes.body.data[0].name).toBe('Nhà trẻ 1-2B');

    // 8.2 Tải file Excel mẫu (.xlsx) và kiểm tra đầy đủ cột Lớp, Mã ID, Mã định danh, 2 Phụ huynh
    const tplRes = await request(app)
      .get('/api/students/excel/template')
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(tplRes.status).toBe(200);

    const tplWb = new ExcelJS.Workbook();
    await tplWb.xlsx.load(tplRes.body);
    const dataSheet = tplWb.getWorksheet('Danh sách học sinh');
    expect(dataSheet).toBeDefined();
    const headerTexts = [];
    dataSheet.getRow(1).eachCell((c) => headerTexts.push(String(c.value)));
    expect(headerTexts).toEqual(expect.arrayContaining([
      'Lớp',
      'Mã ID học sinh',
      'Mã định danh học sinh',
      'Họ và tên (*)',
      'Ngày sinh (*)',
      'Giới tính (*)',
      'Họ tên phụ huynh 1',
      'Điện thoại phụ huynh 1',
      'Hòm thư phụ huynh 1',
      'Họ tên phụ huynh 2',
      'Điện thoại phụ huynh 2',
      'Hòm thư phụ huynh 2'
    ]));

    // 8.3 Điền danh sách tổng gồm học sinh ở 2 lớp khác nhau + 2 phụ huynh + mã định danh (theo đúng thứ tự cột A..V như người dùng nhập trong Excel)
    dataSheet.addRow([
      'Nhà trẻ 6T-A',
      'HS6TA01',
      '001226000111',
      'Lê Bảo Trâm',
      '15/03/2026',
      'Nữ',
      '01/10/2026',
      'Lê Quốc Bảo',
      '0903111222',
      'quocbao@example.com',
      'Bố',
      'Phạm Thu Hà',
      '0904333444',
      'thuha@example.com',
      'Mẹ',
      'Hải sản',
      '',
      'Cầu Giấy, Hà Nội',
      'Việt Nam',
      'Kinh',
      'Hà Nội',
      'Bé ăn cháo nhuyễn'
    ]);
    dataSheet.addRow([
      'Nhà trẻ 1-2B',
      '',
      '001225000222',
      'Đỗ Gia Huy',
      '20/01/2025',
      'Nam',
      '01/10/2026',
      'Đỗ Văn Nam',
      '0912555666',
      'vannam@example.com',
      'Bố',
      'Vũ Thị Mai',
      '0988777888',
      'thimai@example.com',
      'Mẹ',
      '',
      '',
      'Nam Từ Liêm, Hà Nội',
      'Việt Nam',
      'Kinh',
      'Hà Nội',
      ''
    ]);

    const uploadBuffer = Buffer.from(await tplWb.xlsx.writeBuffer());

    // Xem trước ở chế độ Đẩy danh sách tổng toàn trường (__ALL__)
    const previewRes = await request(app)
      .post('/api/students/excel/preview')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .field('classroomId', '__ALL__')
      .attach('file', uploadBuffer, 'Danh_Sach_Tong_Toan_Truong.xlsx');
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.canImport).toBe(true);
    expect(previewRes.body.data.totalValid).toBe(2);
    expect(previewRes.body.data.classSummary).toHaveLength(2);

    // Xác nhận lưu nguyên khối vào cả 2 lớp trong 1 Transaction
    const confirmRes = await request(app)
      .post('/api/students/excel/confirm')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .set('Idempotency-Key', 'idem-multi-class-pm-test-001')
      .send({
        classroomId: '__ALL__',
        students: previewRes.body.data.rows
      });
    expect(confirmRes.status).toBe(201);
    expect(confirmRes.body.data).toHaveLength(2);

    const tram = confirmRes.body.data.find((s) => s.fullName === 'Lê Bảo Trâm');
    const huy = confirmRes.body.data.find((s) => s.fullName === 'Đỗ Gia Huy');
    expect(tram.studentCode).toBe('HS6TA01');
    expect(tram.identityCode).toBe('001226000111');
    expect(tram.parents).toHaveLength(2);
    expect(tram.parents[1].phone).toBe('0904333444');
    expect(huy.identityCode).toBe('001225000222');
    expect(huy.parents).toHaveLength(2);

    // Kiểm tra sĩ số của cả 2 lớp đã tăng chính xác (+1 mỗi lớp)
    const checkCls1 = await Classroom.findById(nurseryRes.body.data._id).lean();
    const checkCls2 = await Classroom.findById(toddlerBranchRes.body.data._id).lean();
    expect(checkCls1.statistics.currentStudents).toBe(1);
    expect(checkCls1.statistics.female).toBe(1);
    expect(checkCls2.statistics.currentStudents).toBe(1);
    expect(checkCls2.statistics.male).toBe(1);

    // 8.4 Kiểm tra chế độ Đẩy riêng từng lớp (dành cho Giáo viên chủ nhiệm / Quản lý chọn 1 lớp cụ thể) vẫn hoạt động trơn tru
    const singleWb = new ExcelJS.Workbook();
    const singleSheet = singleWb.addWorksheet('Danh sách học sinh');
    singleSheet.addRow(['Họ và tên (*)', 'Ngày sinh (*)', 'Giới tính (*)', 'Mã định danh học sinh', 'Họ tên phụ huynh 1', 'Điện thoại phụ huynh 1', 'Họ tên phụ huynh 2', 'Điện thoại phụ huynh 2']);
    singleSheet.addRow(['Phạm Minh Châu', '10/02/2026', 'Nữ', '001226000333', 'Phạm Văn Bình', '0977111222', 'Nguyễn Thu Thủy', '0977333444']);
    const singleBuffer = Buffer.from(await singleWb.xlsx.writeBuffer());

    const singlePreview = await request(app)
      .post('/api/students/excel/preview')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .field('classroomId', String(nurseryRes.body.data._id))
      .attach('file', singleBuffer, 'Lop_6TA.xlsx');
    expect(singlePreview.status).toBe(200);
    expect(singlePreview.body.data.canImport).toBe(true);

    const singleConfirm = await request(app)
      .post('/api/students/excel/confirm')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .set('Idempotency-Key', 'idem-single-class-pm-test-002')
      .send({
        classroomId: String(nurseryRes.body.data._id),
        students: singlePreview.body.data.rows
      });
    expect(singleConfirm.status).toBe(201);
    expect(singleConfirm.body.data[0].identityCode).toBe('001226000333');
    expect(singleConfirm.body.data[0].parents).toHaveLength(2);
    expect((await Classroom.findById(nurseryRes.body.data._id).lean()).statistics.currentStudents).toBe(2);
  });

  test('9. Handwritten Sheet Phase 2: BHYT, Nhóm máu, Tiêm chủng, Cân nặng chiều cao tháng, Phân hiệu & Admin Đa Trường', async () => {
    const { ensureDefaultAdminAccount } = require('../../src/services/defaultAdminBootstrapService');

    // 9.1 Cập nhật BHYT & Nhóm máu + Theo dõi Cân nặng Chiều cao theo tháng + Sổ Tiêm chủng
    const targetStudent = await Student.findOne({ tenantId: tenantA._id, status: 'enrolled' });
    expect(targetStudent).toBeTruthy();

    const updateHealthRes = await request(app)
      .put(`/api/students/${targetStudent._id}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        healthInsuranceCode: 'te1012600099887',
        bloodType: 'O+'
      });
    expect(updateHealthRes.status).toBe(200);
    expect(updateHealthRes.body.data.healthInsuranceCode).toBe('TE1012600099887');
    expect(updateHealthRes.body.data.bloodType).toBe('O+');

    const growthOct = await request(app)
      .post(`/api/students/${targetStudent._id}/growth-records`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ month: '2026-10', weightKg: 14.2, heightCm: 95.0, note: 'Tháng 10 ổn định' });
    expect(growthOct.status).toBe(200);

    const growthNov = await request(app)
      .post(`/api/students/${targetStudent._id}/growth-records`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ month: '2026-11', weightKg: 14.7, heightCm: 96.2, note: 'Tăng cân tốt' });
    expect(growthNov.status).toBe(200);
    expect(growthNov.body.data.growthRecords).toHaveLength(2);
    expect(growthNov.body.data.growthRecords[0].month).toBe('2026-11');
    expect(growthNov.body.data.growthRecords[0].bmi).toBeCloseTo(15.9, 1);

    const vaxRes = await request(app)
      .post(`/api/students/${targetStudent._id}/vaccinations`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        vaccineName: 'Sởi - Quai bị - Rubella (MMR)',
        doseNumber: 2,
        vaccinatedDate: '2026-09-15',
        status: 'completed',
        facility: 'VNVC Cầu Giấy'
      });
    expect(vaxRes.status).toBe(201);
    expect(vaxRes.body.data.vaccinations).toHaveLength(1);
    expect(vaxRes.body.data.vaccinations[0].vaccineName).toContain('MMR');

    // 9.2 Quản lý Trường & Phân hiệu: SuperAdmin tạo phân hiệu, Admin trường xem danh sách (/api/system/campuses)
    await Tenant.updateOne({ _id: tenantA._id }, { $set: { 'quotas.maxCampuses': 5 } });
    const addCampusRes = await request(app)
      .post(`/api/multi-school/schools/${tenantA._id}/campuses`)
      .set('Authorization', `Bearer ${tokenSuperAdmin}`)
      .send({
        code: 'PH-3',
        name: 'Phân hiệu 3 - Cầu Giấy',
        address: '120 Xuân Thủy, Cầu Giấy',
        phone: '02438889999',
        managerName: 'Cô Nguyễn Thu Hà'
      });
    expect(addCampusRes.status).toBe(201);

    const listCampusesRes = await request(app)
      .get('/api/system/campuses')
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(listCampusesRes.status).toBe(200);
    expect(listCampusesRes.body.data.campuses.some((c) => c.name === 'Phân hiệu 3 - Cầu Giấy')).toBe(true);
    expect(listCampusesRes.body.data.campuses.some((c) => c.name === 'Phân hiệu 2' && c.classCount >= 1)).toBe(true);

    // 9.3 Quản trị Tổng Đa Trường (Admin chung toàn bộ mặc định 'admin' đăng nhập khi để trống Mã trường -> Tạo trường mới kèm Account riêng)
    await ensureDefaultAdminAccount({ useLegacyApp: false });

    const superLoginRes = await request(app)
      .post('/api/auth/login')
      .send({ schoolCode: '', username: 'admin', password: '123456' });
    expect(superLoginRes.status).toBe(200);
    expect(superLoginRes.body.isSuperAdmin).toBe(true);
    expect(superLoginRes.body.user.role).toBe('superadmin');
    const superToken = superLoginRes.body.token;

    const createSchoolRes = await request(app)
      .post('/api/multi-school/schools')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: 'HOANANG-C',
        name: 'Trường Mầm non Hoa Nắng - Cơ sở C',
        organizationCode: 'HOA-NANG-GROUP',
        contactEmail: 'csc@hoanang.edu.vn',
        adminUsername: 'admin_csc',
        adminPassword: 'SchoolC@2026',
        adminFullName: 'Quản trị Cơ sở C',
        initialCampuses: [
          { code: 'CS-CHINH', name: 'Cơ sở chính' },
          { code: 'PH-MYDINH', name: 'Phân hiệu Mỹ Đình' }
        ]
      });
    expect(createSchoolRes.status).toBe(201);
    const newSchoolId = createSchoolRes.body.data.school._id;

    // Account riêng của trường mới đăng nhập độc lập và chỉ thấy dữ liệu của trường C
    const loginSchoolC = await request(app)
      .post('/api/auth/login')
      .send({
        schoolCode: 'HOANANG-C',
        username: 'admin_csc',
        password: 'SchoolC@2026'
      });
    expect(loginSchoolC.status).toBe(200);
    expect(loginSchoolC.body.tenant.code).toBe('HOANANG-C');

    const studentsInC = await request(app)
      .get('/api/students')
      .set('Authorization', `Bearer ${loginSchoolC.body.token}`);
    expect(studentsInC.status).toBe(200);
    expect(studentsInC.body.data).toHaveLength(0);

    // Admin Tổng có thể bấm "Vào quản lý trường" (kèm lý do hỗ trợ cụ thể) để nhận phiên điều hành trực tiếp trường C
    const enterSchoolC = await request(app)
      .post(`/api/multi-school/schools/${newSchoolId}/enter`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ supportReason: 'Kiểm tra thiết lập ban đầu và bàn giao trường mới HOANANG-C' });
    expect(enterSchoolC.status).toBe(200);
    expect(enterSchoolC.body.tenant.code).toBe('HOANANG-C');
    expect(enterSchoolC.body.token).toBeTruthy();

    const overviewRes = await request(app)
      .get('/api/multi-school/schools')
      .set('Authorization', `Bearer ${superToken}`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.data.summary.totalSchools).toBeGreaterThanOrEqual(3);
  });

  test('10. Real-World Workflows Phase 3: Tạo nhân sự 1 bước, Tự cấp TK Phụ huynh gom anh chị em, Trả trẻ 1 chạm tại lớp & Khấu trừ tiền ăn tùy chỉnh', async () => {
    const Notification = require('../../src/models/zone1_system/Notification');
    const PickupRecord = require('../../src/models/zone3_school/PickupRecord');
    const StudentGateEvent = require('../../src/models/zone3_school/StudentGateEvent');
    await Promise.all([PickupRecord.syncIndexes(), StudentGateEvent.syncIndexes(), Notification.syncIndexes()]);

    // 10.1 Tạo lớp mới + Tạo Giáo viên & Cấp Tài khoản đăng nhập trong 1 bước duy nhất
    const classCreateRes = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        name: 'LA-THUCTE-10',
        fullName: 'Lớp Lá Thực Tế 10',
        ageGroup: '5-6',
        schoolYear: '2026-2027',
        maxSize: 25
      });
    expect(classCreateRes.status).toBe(201);
    const realClassId = classCreateRes.body.data._id;

    const createTeacherOneStep = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        createAccount: true,
        accountUsername: 'gv.thucte10',
        accountPassword: '123456',
        accountRole: 'teacher',
        fullName: 'Cô Giáo Thực Tế 10',
        phone: '0977888999',
        email: 'gv.thucte10@hoanang.edu.vn',
        position: 'teacher',
        payrollRole: 'teacher',
        salaryConfig: { baseSalary: 9500000, standardWorkDays: 26 }
      });
    expect(createTeacherOneStep.status).toBe(201);
    expect(createTeacherOneStep.body.data.userId).toBeTruthy();

    const teacherLoginRes = await request(app)
      .post('/api/auth/login')
      .send({ schoolCode: 'HOANANG-A', username: 'gv.thucte10', password: '123456' });
    expect(teacherLoginRes.status).toBe(200);
    const tokenTeacher10 = teacherLoginRes.body.token;
    const teacherUserId = teacherLoginRes.body.user._id || teacherLoginRes.body.user.id;

    await Classroom.findByIdAndUpdate(realClassId, { homeroomTeacherId: teacherUserId });

    // 10.2 Thêm 2 anh chị em ruột chung SĐT Bố & Mẹ -> Tự cấp TK Phụ huynh cho cả Bố & Mẹ + Gom chung 2 con + Tự điền authorizedPickers
    const sharedParents = [
      { fullName: 'Nguyễn Văn Hùng', phone: '0911222333', email: 'hung.bo@gmail.com', relationship: 'father', isEmergencyContact: true },
      { fullName: 'Lê Thị Mai', phone: '0944555666', email: 'mai.me@gmail.com', relationship: 'mother', isEmergencyContact: false }
    ];

    const sib1Res = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        fullName: 'Bé Nguyễn An Nhiên',
        birthDate: '2021-04-10',
        gender: 'female',
        classroomId: realClassId,
        parents: sharedParents
      });
    expect(sib1Res.status).toBe(201);
    const sib1 = sib1Res.body.data;
    expect(sib1.authorizedPickers.length).toBeGreaterThanOrEqual(2);

    const sib2Res = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        fullName: 'Bé Nguyễn Bảo Khang',
        birthDate: '2021-11-20',
        gender: 'male',
        classroomId: realClassId,
        parents: sharedParents
      });
    expect(sib2Res.status).toBe(201);
    const sib2 = sib2Res.body.data;

    const dadLogin = await request(app)
      .post('/api/auth/login')
      .send({ schoolCode: 'HOANANG-A', username: '0911222333', password: '12345678' });
    expect(dadLogin.status).toBe(200);
    expect(dadLogin.body.user.role).toBe('parent');

    const parentChildrenRes = await request(app)
      .get('/api/students')
      .set('Authorization', `Bearer ${dadLogin.body.token}`);
    expect(parentChildrenRes.status).toBe(200);
    expect(parentChildrenRes.body.data.map((s) => s.fullName).sort()).toEqual([
      'Bé Nguyễn An Nhiên',
      'Bé Nguyễn Bảo Khang'
    ]);

    // 10.3 Cô giáo điểm danh sáng & Trả trẻ 1 chạm buổi chiều ngay tại lớp (không cần PH đặt lịch trước)
    const todayStr = getWorkDate();
    await StudentAttendance.create({
      tenantId: tenantA._id,
      studentId: sib1._id,
      studentName: sib1.fullName,
      classroomId: realClassId,
      className: 'LA-THUCTE-10',
      attendDate: startOfWorkDate(todayStr),
      attendanceDateKey: todayStr,
      status: 'present',
      checkInTime: new Date(),
      recordedBy: teacherUserId,
      recordedByName: 'Cô Giáo Thực Tế 10'
    });

    const rosterBefore = await request(app)
      .get(`/api/pickups/class-roster/${realClassId}`)
      .query({ pickupDate: todayStr })
      .set('Authorization', `Bearer ${tokenTeacher10}`);
    expect(rosterBefore.status).toBe(200);
    expect(rosterBefore.body.data.summary.presentCount).toBe(1);
    const sib1Roster = rosterBefore.body.data.roster.find((r) => String(r.studentId) === String(sib1._id));
    expect(sib1Roster.isPresentToday).toBe(true);
    expect(sib1Roster.departed).toBe(false);
    const momOption = sib1Roster.pickerOptions.find((opt) => opt.fullName === 'Lê Thị Mai');
    expect(momOption).toBeTruthy();

    const handoverRes = await request(app)
      .post('/api/pickups/direct-handover')
      .set('Authorization', `Bearer ${tokenTeacher10}`)
      .send({
        studentId: sib1._id,
        pickupDate: todayStr,
        pickerKey: momOption.key,
        pickerId: momOption.pickerId,
        note: 'Mẹ đón trực tiếp tại cửa lớp'
      });
    expect(handoverRes.status).toBe(201);
    expect(handoverRes.body.data.status).toBe('confirmed');
    expect(handoverRes.body.data.picker.fullName).toBe('Lê Thị Mai');

    const rosterAfter = await request(app)
      .get(`/api/pickups/class-roster/${realClassId}`)
      .query({ pickupDate: todayStr })
      .set('Authorization', `Bearer ${tokenTeacher10}`);
    expect(rosterAfter.status).toBe(200);
    expect(rosterAfter.body.data.summary.departedCount).toBe(1);
    const sib1After = rosterAfter.body.data.roster.find((r) => String(r.studentId) === String(sib1._id));
    expect(sib1After.departed).toBe(true);
    expect(sib1After.departedPickerName).toBe('Lê Thị Mai');

    const mongoose = require('mongoose');
    const parentNotifs = await Notification.find({
      tenantId: tenantA._id,
      'metadata.pickupRecordId': new mongoose.Types.ObjectId(String(handoverRes.body.data._id))
    }).lean();
    expect(parentNotifs).toHaveLength(1);

    // 10.4 Lập học phí đầu tháng 11-2026: tự trừ ngày nghỉ có phép tháng 10-2026 theo đơn giá tùy chỉnh + sửa tay từng bé
    for (const d of ['2026-10-05', '2026-10-06', '2026-10-07']) {
      await StudentAttendance.create({
        tenantId: tenantA._id,
        studentId: sib1._id,
        studentName: sib1.fullName,
        classroomId: realClassId,
        className: 'LA-THUCTE-10',
        attendDate: startOfWorkDate(d),
        attendanceDateKey: d,
        status: 'absent_permission',
        recordedBy: teacherUserId,
        recordedByName: 'Cô Giáo Thực Tế 10'
      });
    }
    await StudentAttendance.create({
      tenantId: tenantA._id,
      studentId: sib2._id,
      studentName: sib2.fullName,
      classroomId: realClassId,
      className: 'LA-THUCTE-10',
      attendDate: startOfWorkDate('2026-10-12'),
      attendanceDateKey: '2026-10-12',
      status: 'absent_permission',
      recordedBy: teacherUserId,
      recordedByName: 'Cô Giáo Thực Tế 10'
    });

    const previewRes = await request(app)
      .post('/api/finance/tuition/bulk/preview')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        classroomId: realClassId,
        period: '11-2026',
        tuitionBase: 1500000,
        mealFee: 880000,
        busFee: 0,
        extraFee: 0,
        discount: 0,
        dueDate: '2026-11-10',
        deductPriorMeal: true,
        creditPeriod: '10-2026',
        dailyMealCreditRate: 45000
      });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.dailyMealCreditRate).toBe(45000);
    const cred1 = previewRes.body.data.studentCredits.find((c) => String(c.studentId) === String(sib1._id));
    const cred2 = previewRes.body.data.studentCredits.find((c) => String(c.studentId) === String(sib2._id));
    expect(cred1.absentDays).toBe(3);
    expect(cred1.appliedDeduction).toBe(135000);
    expect(cred1.finalTotal).toBe(2245000);
    expect(cred2.absentDays).toBe(1);
    expect(cred2.appliedDeduction).toBe(45000);

    const bulkCreateRes = await request(app)
      .post('/api/finance/tuition/bulk')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        classroomId: realClassId,
        period: '11-2026',
        tuitionBase: 1500000,
        mealFee: 880000,
        busFee: 0,
        extraFee: 0,
        discount: 0,
        dueDate: '2026-11-10',
        deductPriorMeal: true,
        creditPeriod: '10-2026',
        dailyMealCreditRate: 45000,
        studentCreditOverrides: {
          [String(sib2._id)]: 50000
        }
      });
    expect(bulkCreateRes.status).toBe(201);
    const inv1 = bulkCreateRes.body.data.find((inv) => String(inv.studentId) === String(sib1._id));
    const inv2 = bulkCreateRes.body.data.find((inv) => String(inv.studentId) === String(sib2._id));
    expect(inv1.discount).toBe(135000);
    expect(inv1.totalAmount).toBe(2245000);
    expect(inv2.discount).toBe(50000);
    expect(inv2.totalAmount).toBe(2330000);
  });

  test('11. Exception & Edge-Case Hardening: Excel mất số 0 đầu SĐT, giữ SĐT/Người phụ trách Phân hiệu, Hoàn tác trả trẻ nhầm & Ràng buộc Lớp/Đa trường', async () => {
    const ExcelJS = require('exceljs');
    const todayStr = getWorkDate();

    // 11.1 Kiểm tra tìm kiếm nhân sự có ký tự đặc biệt Regex (+84, ngoặc tròn) không bị lỗi 500
    const regexSearchHr = await request(app)
      .get('/api/hr/employees')
      .query({ search: '+84(097)[test]' })
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(regexSearchHr.status).toBe(200);

    // 11.2 Lưu & sửa Phân hiệu giữ nguyên SĐT + Người phụ trách trên Tenant.campuses + hỗ trợ tên phân hiệu 1 ký tự
    const addShortCampus = await request(app)
      .post(`/api/multi-school/schools/${tenantA._id}/campuses`)
      .set('Authorization', `Bearer ${tokenSuperAdmin}`)
      .send({
        name: 'A',
        address: 'Số 10 Cầu Giấy',
        phone: '0909111222',
        managerName: 'Cô Phạm Thu Thủy'
      });
    expect(addShortCampus.status).toBe(201);
    expect(addShortCampus.body.campus.code).toBe('CS-A');

    const campusesAfterSave = await request(app)
      .get('/api/system/campuses')
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(campusesAfterSave.status).toBe(200);
    const savedShort = campusesAfterSave.body.data.campuses.find((c) => c.code === 'CS-A');
    expect(savedShort.phone).toBe('0909111222');
    expect(savedShort.managerName).toBe('Cô Phạm Thu Thủy');

    // 11.3 Nhập Excel khi ô SĐT bị Excel cắt mất số 0 đầu (918765432 -> 0918765432) & bắt trùng mã nhân sự ngay ở Preview
    const existingEmp = await Employee.findOne({ tenantId: tenantA._id }).lean();
    const targetCls = await Classroom.findOne({ tenantId: tenantA._id, name: 'LA-THUCTE-10' }).lean();

    const tplRes = await request(app)
      .get('/api/students/excel/template')
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(tplRes.status).toBe(200);

    const wbErr = new ExcelJS.Workbook();
    await wbErr.xlsx.load(tplRes.body);
    const sheetErr = wbErr.getWorksheet('Danh sách học sinh');
    sheetErr.addRow([
      'LA-THUCTE-10',
      existingEmp.employeeCode, // cố tình trùng mã nhân sự!
      '',
      'Bé Trùng Mã NV',
      '10/05/2021',
      'Nam',
      '01/09/2026',
      'Phụ Huynh Test',
      918765432,
      '',
      'Bố'
    ]);
    const errBuf = Buffer.from(await wbErr.xlsx.writeBuffer());
    const previewCollision = await request(app)
      .post('/api/students/excel/preview')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .field('classroomId', String(targetCls._id))
      .attach('file', errBuf, 'collision.xlsx');
    expect(previewCollision.status).toBe(200);
    expect(previewCollision.body.data.canImport).toBe(false);
    expect(previewCollision.body.data.rows[0].errors.join(' ')).toContain('nhân sự');

    // Bây giờ nhập dòng hợp lệ có SĐT kiểu số mất số 0 đầu (918765432)
    const wbOk = new ExcelJS.Workbook();
    await wbOk.xlsx.load(tplRes.body);
    const sheetOk = wbOk.getWorksheet('Danh sách học sinh');
    sheetOk.addRow([
      'LA-THUCTE-10',
      '',
      '',
      'Bé Hoàng Gia Phúc',
      '12/06/2021',
      'Nam',
      '01/09/2026',
      'Hoàng Văn Long',
      918765432, // 9 chữ số bị mất số 0 đầu
      '',
      'Bố'
    ]);
    const okBuf = Buffer.from(await wbOk.xlsx.writeBuffer());
    const previewOk = await request(app)
      .post('/api/students/excel/preview')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .field('classroomId', String(targetCls._id))
      .attach('file', okBuf, 'no_zero_phone.xlsx');
    expect(previewOk.status).toBe(200);
    expect(previewOk.body.data.canImport).toBe(true);
    expect(previewOk.body.data.rows[0].parent1Phone).toBe('0918765432');

    const confirmOk = await request(app)
      .post('/api/students/excel/confirm')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .set('Idempotency-Key', `idem-edge-${Date.now()}`)
      .send({
        classroomId: String(targetCls._id),
        students: previewOk.body.data.rows
      });
    expect(confirmOk.status).toBe(201);
    const importedChild = confirmOk.body.data[0];

    // Bố đăng nhập được ngay bằng SĐT đã khôi phục số 0 ('0918765432' / '123456')
    const restoredParentLogin = await request(app)
      .post('/api/auth/login')
      .send({ schoolCode: 'HOANANG-A', username: '0918765432', password: '12345678' });
    expect(restoredParentLogin.status).toBe(200);

    // 11.4 API lấy lớp đón trả trẻ + Hoàn tác trả trẻ nhầm (Undo Handover) rồi chọn lại người đón khác
    const teacherLogin = await request(app)
      .post('/api/auth/login')
      .send({ schoolCode: 'HOANANG-A', username: 'gv.thucte10', password: '123456' });
    const tokenTeacher = teacherLogin.body.token;

    const pickupClassesRes = await request(app)
      .get('/api/pickups/classrooms')
      .set('Authorization', `Bearer ${tokenTeacher}`);
    expect(pickupClassesRes.status).toBe(200);
    expect(pickupClassesRes.body.data).toHaveLength(1);

    const mistakenHandover = await request(app)
      .post('/api/pickups/direct-handover')
      .set('Authorization', `Bearer ${tokenTeacher}`)
      .send({
        studentId: importedChild._id,
        pickupDate: todayStr,
        pickerFullName: 'Bấm Nhầm Người',
        pickerRelationship: 'Chú'
      });
    expect(mistakenHandover.status).toBe(201);

    const undoRes = await request(app)
      .post(`/api/pickups/${mistakenHandover.body.data._id}/undo-handover`)
      .set('Authorization', `Bearer ${tokenTeacher}`)
      .send({ reason: 'Cô bấm nhầm dòng học sinh' });
    expect(undoRes.status).toBe(200);

    // Sau khi hoàn tác, bé trở về trạng thái chưa đón (departed = false) và có thể trả trẻ lại cho đúng Bố
    const reHandover = await request(app)
      .post('/api/pickups/direct-handover')
      .set('Authorization', `Bearer ${tokenTeacher}`)
      .send({
        studentId: importedChild._id,
        pickupDate: todayStr,
        pickerFullName: 'Hoàng Văn Long',
        pickerRelationship: 'Bố'
      });
    expect(reHandover.status).toBe(201);
    expect(reHandover.body.data.picker.fullName).toBe('Hoàng Văn Long');

    // 11.5 Ràng buộc sửa lớp học: chặn năm học sai (2026-2099), chặn hạ maxSize < sĩ số hiện tại, đồng bộ đổi tên lớp sang Student
    const badYearRes = await request(app)
      .put(`/api/classrooms/${targetCls._id}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ schoolYear: '2026-2099' });
    expect(badYearRes.status).toBe(422);

    const shrinkMaxRes = await request(app)
      .put(`/api/classrooms/${targetCls._id}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ maxSize: 1 });
    expect(shrinkMaxRes.status).toBe(422);

    const renameClassRes = await request(app)
      .put(`/api/classrooms/${targetCls._id}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ name: 'LA-THUCTE-10-MOI' });
    expect(renameClassRes.status).toBe(200);
    const updatedStudent = await Student.findById(importedChild._id).lean();
    expect(updatedStudent.className).toBe('LA-THUCTE-10-MOI');
  });

  test('12. Swagger / OpenAPI 3.0.3 & Database Dictionary: Đầy đủ 7 Zones Database, kiểu trả về API và không đứt gãy $ref', async () => {
    // 12.1 Giao diện Swagger UI hoạt động tại cả /api-docs/ và /api/docs/
    const uiRes1 = await request(app).get('/api-docs/');
    expect(uiRes1.status).toBe(200);
    expect(uiRes1.headers['content-type']).toContain('text/html');
    expect(uiRes1.text).toContain('Tài liệu API & Database');

    const uiRes2 = await request(app).get('/api/docs/');
    expect(uiRes2.status).toBe(200);
    expect(uiRes2.headers['content-type']).toContain('text/html');

    // 12.2 Đặc tả JSON OpenAPI 3.0.3 chi tiết và toàn bộ $ref đều trỏ tới Schema hợp lệ
    const specRes = await request(app).get('/api-docs.json');
    expect(specRes.status).toBe(200);
    const spec = specRes.body;
    expect(spec.openapi).toBe('3.0.3');
    expect(spec.tags.length).toBeGreaterThanOrEqual(15);

    const schemas = spec.components?.schemas || {};
    expect(schemas.DB_Tenant).toBeDefined();
    expect(schemas.DB_Tenant.properties.campuses.items.properties.managerName.type).toBe('string');
    expect(schemas.DB_Student).toBeDefined();
    expect(schemas.DB_Student.properties.vaccinations.type).toBe('array');
    expect(schemas.DB_Student.properties.growthRecords.type).toBe('array');
    expect(schemas.DB_Employee).toBeDefined();
    expect(schemas.DB_TuitionFee).toBeDefined();
    expect(schemas.DB_PickupRecord).toBeDefined();
    expect(schemas.DB_User.properties.passwordHash.writeOnly).toBe(true);

    // Đệ quy kiểm tra mọi tham chiếu $ref trong toàn bộ paths & schemas đều tồn tại 100%
    const collectRefs = (node, list = []) => {
      if (!node || typeof node !== 'object') return list;
      if (typeof node.$ref === 'string') list.push(node.$ref);
      for (const val of Object.values(node)) collectRefs(val, list);
      return list;
    };
    const allRefs = collectRefs(spec);
    expect(allRefs.length).toBeGreaterThan(30);
    for (const ref of allRefs) {
      const schemaName = ref.replace('#/components/schemas/', '');
      expect(schemas[schemaName]).toBeDefined();
    }

    // 12.3 Từ điển Cơ sở dữ liệu 7 Phân vùng (/api/docs/database)
    const dbDictRes = await request(app).get('/api/docs/database');
    expect(dbDictRes.status).toBe(200);
    expect(dbDictRes.body.success).toBe(true);
    expect(dbDictRes.body.totalZones).toBe(7);
    expect(dbDictRes.body.totalCollections).toBeGreaterThanOrEqual(70);
  });

  test('13. Deep Exception & Tenant Isolation Audit Round 2: Regex đặc biệt, ngày không tồn tại, maxSize, ObjectId sai, Object password & Thông báo SaaS', async () => {
    // 13.1 Ký tự Regex đặc biệt "(", "[", "+" trong tìm kiếm Hóa đơn & Món ăn không gây crash 500
    const regexInvoiceRes = await request(app)
      .get('/api/finance/invoices')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .query({ search: 'Lớp Mầm 1 ([+*' });
    expect(regexInvoiceRes.status).toBe(200);

    const regexDishRes = await request(app)
      .get('/api/nutrition/dishes')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .query({ search: 'Cháo thịt (ít muối [+' });
    expect(regexDishRes.status).toBe(200);

    // 13.2 Gửi mảng lặp khóa vào query param (?search=an&search=binh trên Express 5) trả 400 thay vì crash 500 TypeError .trim()
    const arrayQueryStudent = await request(app)
      .get('/api/students?search=an&search=binh')
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(arrayQueryStudent.status).toBe(400);

    // 13.3 Gửi Object thay chuỗi vào password đăng nhập bị chặn 400 thay vì crash 500 bcrypt
    const badLoginRes = await request(app)
      .post('/api/auth/login')
      .send({ schoolCode: tenantA.code, username: 'admin', password: { $gt: '' } });
    expect(badLoginRes.status).toBe(400);

    // 13.4 Gửi ObjectId sai vào các route có middleware khóa kỳ kế toán trả 400 thay vì 500 CastError
    const badCancelInvoice = await request(app)
      .put('/api/finance/tuition/cancel/not-an-object-id')
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(badCancelInvoice.status).toBe(400);

    const badPayrollStatus = await request(app)
      .patch('/api/hr/payroll/not-an-object-id/status')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ status: 'reviewed' });
    expect(badPayrollStatus.status).toBe(400);

    const badPayrollQuery = await request(app)
      .get('/api/hr/payroll?month=abc&year=xyz')
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(badPayrollQuery.status).toBe(400);

    // 13.5 Chặn ngày sinh không tồn tại trên lịch ("2023-02-31") và chặn vượt sĩ số maxSize khi tạo lẻ học sinh
    const tinyClsRes = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ name: 'LOP-MAX-1', ageGroup: '2-3', maxSize: 1, schoolYear: '2026-2027' });
    expect(tinyClsRes.status).toBe(201);
    const tinyClsId = tinyClsRes.body.data._id;

    const fakeDateStudent = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        fullName: 'Bé Ngày 31 Tháng 2',
        birthDate: '2023-02-31',
        gender: 'male',
        classroomId: tinyClsId
      });
    expect(fakeDateStudent.status).toBe(422);

    const firstValidStudent = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        fullName: 'Bé Đủ Sĩ Số 1',
        birthDate: '2023-05-10',
        gender: 'female',
        classroomId: tinyClsId,
        parents: [{ fullName: 'Mẹ Bé 1', phone: '0966778899', relationship: 'mother', isPrimary: true }]
      });
    expect(firstValidStudent.status).toBe(201);

    const overCapacityStudent = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        fullName: 'Bé Vượt Sĩ Số 2',
        birthDate: '2023-06-12',
        gender: 'male',
        classroomId: tinyClsId
      });
    expect(overCapacityStudent.status).toBe(409);

    // 13.6 Cách ly dị ứng thực đơn giữa 2 trường: Admin Trường B không thể kiểm tra lớp của Trường A
    const freshAdminB = await User.findById(adminB._id);
    const freshTenantB = await Tenant.findById(tenantB._id);
    const freshTokenAdminB = generateSchoolUserToken(freshAdminB, freshTenantB);
    const crossTenantAllergy = await request(app)
      .post('/api/nutrition/menus/check-allergies')
      .set('Authorization', `Bearer ${freshTokenAdminB}`)
      .send({ classroomId: tinyClsId, days: [] });
    expect(crossTenantAllergy.status).toBe(404);

    // 13.7 Chặn trả trẻ nhầm khi học sinh đang điểm danh Nghỉ có phép (trừ khi gửi cờ xác nhận forceAbsentHandover)
    const todayStr = getWorkDate(new Date());
    await request(app)
      .post('/api/attendance')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        studentId: firstValidStudent.body.data._id,
        classroomId: tinyClsId,
        attendDate: todayStr,
        status: 'absent_permission',
        note: 'Bé nghỉ ốm có xin phép'
      });

    const blockedAbsentHandover = await request(app)
      .post('/api/pickups/direct-handover')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        studentId: firstValidStudent.body.data._id,
        pickupDate: todayStr,
        pickerFullName: 'Mẹ Bé 1'
      });
    expect(blockedAbsentHandover.status).toBe(409);

    const forcedAbsentHandover = await request(app)
      .post('/api/pickups/direct-handover')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        studentId: firstValidStudent.body.data._id,
        pickupDate: todayStr,
        pickerFullName: 'Mẹ Bé 1',
        forceAbsentHandover: true
      });
    expect(forcedAbsentHandover.status).toBe(201);
  });

  test('14. Anti-Bot Public Shield, NoSQL Sanitizer, Honeypot, Webhook Auth & Preschool Asset/HR Sync', async () => {
    // 14.1 robots.txt cấm thu thập dữ liệu và gắn X-Robots-Tag
    const robotsRes = await request(app).get('/robots.txt');
    expect(robotsRes.status).toBe(200);
    expect(robotsRes.text).toContain('Disallow: /');
    expect(robotsRes.headers['x-robots-tag']).toContain('noindex');

    // 14.2 Chặn ngay các đường dẫn dò quét lỗ hổng (.env, wp-login.php, phpmyadmin) trước SPA Fallback (không trả 200 HTML)
    for (const probePath of ['/.env', '/.git/config', '/wp-login.php', '/phpmyadmin/index.php', '/actuator/env']) {
      const probeRes = await request(app).get(probePath);
      expect(probeRes.status).toBe(404);
      expect(probeRes.headers['content-type']).toMatch(/application\/json/);
    }

    // 14.3 Chặn công cụ quét tự động (sqlmap, nuclei, nikto) qua User-Agent
    const scannerUaRes = await request(app)
      .get('/api/health')
      .set('User-Agent', 'sqlmap/1.8.2#stable (https://sqlmap.org)');
    expect(scannerUaRes.status).toBe(403);
    expect(scannerUaRes.body.code).toBe('BOT_SCANNER_BLOCKED');

    // 14.4 Bẫy Honeypot ẩn trên biểu mẫu đăng nhập chặn ngay Bot tự điền form
    const honeypotLogin = await request(app)
      .post('/api/auth/login')
      .send({
        schoolCode: 'HOANANG-A',
        username: 'admin',
        password: '123456',
        _hp_website: 'http://spam-bot.example.com'
      });
    expect(honeypotLogin.status).toBe(403);
    expect(honeypotLogin.body.code).toBe('BOT_DETECTED');

    // 14.5 Chống NoSQL Operator Injection ($gt, $ne) trên body đăng nhập
    const nosqlLogin = await request(app)
      .post('/api/auth/login')
      .send({
        schoolCode: 'HOANANG-A',
        username: { $gt: '' },
        password: { $gt: '' }
      });
    expect(nosqlLogin.status).toBe(400);

    // 14.6 Khóa đọc /api/attendance/webhook/logs ẩn danh (chống lộ dữ liệu sinh trắc học đa trường)
    const anonWebhookLogs = await request(app).get('/api/attendance/webhook/logs');
    expect(anonWebhookLogs.status).toBe(401);

    const authedWebhookLogs = await request(app)
      .get('/api/attendance/webhook/logs')
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(authedWebhookLogs.status).toBe(200);

    // 14.7 Tạo Tài sản lớp học trực tiếp (không bắt buộc tạo ItemMaster trước) thành công 201
    const assetRes = await request(app)
      .post('/api/procurement/assets')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        assetCode: 'TS-LOP-01',
        name: 'Tủ sấy ca cốc tiệt trùng UV',
        category: 'equipment',
        purchaseValue: 6500000,
        currentValue: 6000000,
        location: 'Lớp Nhà trẻ 1',
        status: 'active'
      });
    expect(assetRes.status).toBe(201);
    expect(assetRes.body.data.originalCost).toBe(6500000);
  });

  test('15. Import Excel Học sinh xử lý trọn vẹn Hyperlink Email, ngày chấm dd.MM.yyyy, khôi phục số 0 SĐT, chặn Formula Injection và nén Gzip phản hồi lớn', async () => {
    const ExcelJS = require('exceljs');

    // 15.1 Thử gửi file chứa chuỗi giả mạo công thức (=CMD...) -> Bị phát hiện ở bước xem trước
    const badWb = new ExcelJS.Workbook();
    const badSheet = badWb.addWorksheet('Danh sách học sinh');
    badSheet.addRow(['Lớp', 'Họ và tên (*)', 'Ngày sinh (*)', 'Giới tính (*)']);
    badSheet.addRow(['Chồi 1', '=CMD|"/C calc"!A0', '15.08.2022', 'Nam']);
    const badBuf = await badWb.xlsx.writeBuffer();

    const badPreview = await request(app)
      .post('/api/students/excel/preview')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .field('classroomId', '__ALL__')
      .attach('file', Buffer.from(badBuf), 'bad_formula.xlsx');
    expect(badPreview.status).toBe(200);
    expect(badPreview.body.data.canImport).toBe(false);
    expect(badPreview.body.data.rows[0].isValid).toBe(false);

    // 15.2 File hợp lệ có Hyperlink mailto:, ngày dd.MM.yyyy và SĐT mất số 0 đầu (908887766) -> Xem trước & Nhập thành công + Tự cấp TK Phụ huynh
    const goodWb = new ExcelJS.Workbook();
    const goodSheet = goodWb.addWorksheet('Danh sách học sinh');
    goodSheet.addRow([
      'Lớp',
      'Mã định danh học sinh',
      'Họ và tên (*)',
      'Ngày sinh (*)',
      'Giới tính (*)',
      'Họ tên phụ huynh 1',
      'Điện thoại phụ huynh 1',
      'Hòm thư phụ huynh 1'
    ]);
    const row2 = goodSheet.addRow([
      'Chồi 1',
      '001322998877',
      'Nguyễn Bảo Ngọc',
      '15.08.2022',
      'Nữ',
      'Nguyễn Văn Khánh',
      908887766,
      { text: 'mailto:khanh.parent@gmail.com', hyperlink: 'mailto:khanh.parent@gmail.com' }
    ]);
    expect(row2.number).toBe(2);
    const goodBuf = await goodWb.xlsx.writeBuffer();

    const goodPreview = await request(app)
      .post('/api/students/excel/preview')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .field('classroomId', '__ALL__')
      .attach('file', Buffer.from(goodBuf), 'good_students.xlsx');
    expect(goodPreview.status).toBe(200);
    expect(goodPreview.body.data.canImport).toBe(true);
    expect(goodPreview.body.data.rows[0].parent1Phone).toBe('0908887766');
    expect(goodPreview.body.data.rows[0].parent1Email).toBe('khanh.parent@gmail.com');
    expect(goodPreview.body.data.rows[0].birthDate).toBe('2022-08-15');

    const confirmRes = await request(app)
      .post('/api/students/excel/confirm')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .set('Idempotency-Key', 'qa-excel-edge-case-key-15')
      .send({
        classroomId: '__ALL__',
        students: goodPreview.body.data.rows
      });
    expect(confirmRes.status).toBe(201);
    expect(confirmRes.body.parentSyncStats.createdCount).toBe(1);

    // 15.3 Kiểm tra nén HTTP Gzip hoạt động trên các phản hồi JSON lớn (>= 1.5 KB)
    const gzipRes = await request(app)
      .get('/api/docs/database')
      .set('Accept-Encoding', 'gzip');
    expect(gzipRes.status).toBe(200);
    expect(gzipRes.headers['content-encoding']).toBe('gzip');
    expect(gzipRes.body.success).toBe(true);
  });

  test('16. SaaS Vendor Growth Analytics, Per-Student Annual Pricing & Add-on Modules (Zero School Internal Tuition Exposure)', async () => {
    const superLogin = await request(app)
      .post('/api/auth/login')
      .send({ schoolCode: '', username: 'admin', password: '123456' });
    expect(superLogin.status).toBe(200);
    const superToken = superLogin.body.token;

    // 16.1 Cập nhật bảng giá SaaS: 150.000đ/HS/năm + Add-on Dinh dưỡng Đầu bếp (40.000đ/HS/năm) + Add-on Đón trẻ QR (1.500.000đ/trường/năm)
    const updatePricingRes = await request(app)
      .put('/api/multi-school/settings')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        saasPricing: {
          basePricePerStudentYear: 150000,
          minBillableStudentsPerSchool: 20,
          addonCatalog: [
            { moduleKey: 'nutrition', pricingMode: 'per_student_year', price: 40000 },
            { moduleKey: 'pickups', pricingMode: 'flat_school_year', price: 1500000 }
          ]
        }
      });
    expect(updatePricingRes.status).toBe(200);
    expect(updatePricingRes.body.data.saasPricing.basePricePerStudentYear).toBe(150000);

    // 16.2 Dashboard SuperAdmin không trả về học phí nội bộ của trường và tính đúng ARR + Add-on
    const overviewRes = await request(app)
      .get('/api/multi-school/schools')
      .set('Authorization', `Bearer ${superToken}`);
    expect(overviewRes.status).toBe(200);
    const { summary, addonAdoption, schools } = overviewRes.body.data;
    expect(summary.totalBilled).toBeUndefined();
    expect(summary.totalCollected).toBeUndefined();
    expect(summary.totalContractedArr).toBeGreaterThan(0);
    expect(Array.isArray(addonAdoption)).toBe(true);
    const nutritionAddon = addonAdoption.find((a) => a.moduleKey === 'nutrition');
    expect(nutritionAddon).toBeTruthy();
    expect(nutritionAddon.price).toBe(40000);
    expect(schools[0].finance).toBeUndefined();
    expect(schools[0].saasBilling.billableStudents).toBeGreaterThanOrEqual(20);

    // 16.3 API Báo cáo Tăng trưởng theo các khung thời gian động (7d, 30d, 6m, 12m)
    for (const rangeKey of ['7d', '30d', '6m', '12m']) {
      const growthRes = await request(app)
        .get('/api/multi-school/growth-report')
        .query({ range: rangeKey })
        .set('Authorization', `Bearer ${superToken}`);
      expect(growthRes.status).toBe(200);
      expect(growthRes.body.data.range).toBe(rangeKey);
      expect(growthRes.body.data.timeline.length).toBeGreaterThanOrEqual(6);
      const latestBucket = growthRes.body.data.timeline[growthRes.body.data.timeline.length - 1];
      expect(latestBucket.cumulativeSchools).toBeGreaterThanOrEqual(1);
      expect(latestBucket.cumulativeAccounts).toBeGreaterThanOrEqual(1);
      expect(latestBucket.estimatedArr).toBeGreaterThan(0);
    }

    // 16.4 SuperAdmin điều chỉnh giá Add-on riêng cho từng trường (addonOverrides: giảm giá hoặc tặng kèm 0đ)
    // và chuyển đổi module bất kỳ giữa Gói Nền (included) <-> Add-on
    const targetSchool = schools.find((s) => s.code === 'HOANANG-A') || schools[0];
    const customSchoolAddonRes = await request(app)
      .put(`/api/multi-school/schools/${targetSchool._id}`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        saasBilling: {
          useCustomBasePrice: true,
          customBasePricePerStudentYear: 100000,
          discountPercent: 10,
          addonOverrides: [
            { moduleKey: 'nutrition', pricingMode: 'per_student_year', price: 18000 },
            { moduleKey: 'pickups', pricingMode: 'free', price: 0 }
          ]
        }
      });
    expect(customSchoolAddonRes.status).toBe(200);

    const switchModuleModeRes = await request(app)
      .put('/api/multi-school/settings')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        saasPricing: {
          basePricePerStudentYear: 100000,
          minBillableStudentsPerSchool: 30,
          allModulePricing: [
            { moduleKey: 'chat', pricingMode: 'included', price: 0 },
            { moduleKey: 'nutrition', pricingMode: 'per_student_year', price: 25000 },
            { moduleKey: 'pickups', pricingMode: 'per_student_year', price: 15000 }
          ]
        }
      });
    expect(switchModuleModeRes.status).toBe(200);
    expect(switchModuleModeRes.body.data.saasPricing.coreModules).toContain('chat');

    const verifyCustomRes = await request(app)
      .get('/api/multi-school/schools')
      .set('Authorization', `Bearer ${superToken}`);
    expect(verifyCustomRes.status).toBe(200);
    const updatedSchool = verifyCustomRes.body.data.schools.find((s) => String(s._id) === String(targetSchool._id));
    expect(updatedSchool).toBeTruthy();
    const customNutri = updatedSchool.saasBilling.activeAddons.find((a) => a.moduleKey === 'nutrition');
    const customPickup = updatedSchool.saasBilling.activeAddons.find((a) => a.moduleKey === 'pickups');
    expect(customNutri.unitPrice).toBe(18000);
    expect(customNutri.isCustomOverride).toBe(true);
    expect(customPickup.unitPrice).toBe(0);
    expect(customPickup.annualAmount).toBe(0);
    expect(updatedSchool.saasBilling.discountPercent).toBe(10);
  });

  test('17. Personal Profile (/api/auth/me/profile) & HR Customization Sync: Ngày sinh, Gia đình, CCCD, Ngân hàng & Phân quyền Pháp lý', async () => {
    // 17.1 Giáo viên đăng nhập -> xem Hồ sơ cá nhân (gồm lớp chủ nhiệm & thông tin Employee)
    const teacherLogin = await request(app)
      .post('/api/auth/login')
      .send({ schoolCode: 'HOANANG-A', username: 'gv.thucte10', password: '123456' });
    expect(teacherLogin.status).toBe(200);
    const teacherToken = teacherLogin.body.token;

    const getInitProfile = await request(app)
      .get('/api/auth/me/profile')
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(getInitProfile.status).toBe(200);
    expect(getInitProfile.body.data.employee).toBeTruthy();
    expect(getInitProfile.body.data.assignedClassrooms.length).toBeGreaterThanOrEqual(1);
    expect(getInitProfile.body.data.permissions.canSelfEditLegalHrFields).toBe(false);
    const empId = getInitProfile.body.data.employee._id;

    // 17.2 Giáo viên tự cập nhật Ngày sinh, Giới tính, Gia đình, Liên hệ khẩn cấp & Ngân hàng nhận lương
    // (nhưng nếu tự gửi idCard thì bị bỏ qua vì CCCD thuộc thẩm quyền HR/Admin)
    const selfUpdateRes = await request(app)
      .put('/api/auth/me/profile')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({
        fullName: 'Cô Giáo Thực Tế 10',
        gender: 'female',
        birthDate: '1996-08-20',
        phone: '0977888999',
        email: 'gv.thucte10@hoanang.edu.vn',
        address: 'Số 12 Xuân Thủy, Cầu Giấy, Hà Nội',
        hometown: 'Nam Định',
        idCard: '999999999999',
        familyInfo: {
          maritalStatus: 'married',
          spouseName: 'Trần Minh Đức',
          spousePhone: '0912333444',
          childrenCount: 1,
          emergencyContactName: 'Trần Minh Đức',
          emergencyContactRelation: 'Chồng',
          emergencyContactPhone: '0912333444',
          familyNote: 'Đang nuôi 1 con nhỏ'
        },
        bankAccount: {
          bankName: 'Vietcombank',
          accountNumber: '0491000888999',
          accountHolder: 'co giao thuc te 10'
        }
      });
    expect(selfUpdateRes.status).toBe(200);
    expect(selfUpdateRes.body.data.personal.gender).toBe('female');
    expect(selfUpdateRes.body.data.personal.hometown).toBe('Nam Định');
    expect(selfUpdateRes.body.data.personal.idCard).toBe(''); // Không cho giáo viên tự ghi đè CCCD pháp lý
    expect(selfUpdateRes.body.data.personal.familyInfo.spouseName).toBe('Trần Minh Đức');
    expect(selfUpdateRes.body.data.employee.salarySummary.bankAccount.accountHolder).toBe('CO GIAO THUC TE 10');

    // 17.3 Bộ phận HR / Admin tùy chỉnh CCCD, Ngày cấp, Nơi cấp, BHXH, Bằng cấp cho nhân viên -> Đồng bộ sang Hồ sơ cá nhân của Giáo viên
    const hrUpdateRes = await request(app)
      .put(`/api/hr/employees/${empId}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        employeeCode: getInitProfile.body.data.employee.employeeCode,
        fullName: 'Cô Giáo Thực Tế 10',
        phone: '0977888999',
        email: 'gv.thucte10@hoanang.edu.vn',
        position: 'teacher',
        payrollRole: 'teacher',
        idCard: '036196008899',
        idCardIssueDate: '2022-05-10',
        idCardIssuePlace: 'Cục Cảnh sát QLHC về TTXH',
        socialInsuranceNumber: '0124998877',
        taxCode: '8112233445',
        qualification: {
          degree: 'Cử nhân Sư phạm Mầm non',
          major: 'Giáo dục Mầm non',
          graduationYear: 2018
        }
      });
    expect(hrUpdateRes.status).toBe(200);
    expect(hrUpdateRes.body.data.idCard).toBe('036196008899');

    const verifyTeacherProfile = await request(app)
      .get('/api/auth/me/profile')
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(verifyTeacherProfile.status).toBe(200);
    expect(verifyTeacherProfile.body.data.personal.idCard).toBe('036196008899');
    expect(verifyTeacherProfile.body.data.personal.idCardIssuePlace).toBe('CUC_CS_QLHC_TTXH');
    expect(verifyTeacherProfile.body.data.personal.socialInsuranceNumber).toBe('0124998877');
    expect(verifyTeacherProfile.body.data.employee.qualification.degree).toBe('bachelor');
    expect(verifyTeacherProfile.body.data.employee.salarySummary.bankAccount.bankName).toBe('VCB');

    // 17.4 Tài khoản Admin trường (chưa có bản ghi Employee) vẫn đọc & cập nhật đầy đủ Hồ sơ cá nhân + CCCD
    const adminProfileUpdate = await request(app)
      .put('/api/auth/me/profile')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        fullName: 'Quản trị viên Phân hiệu A',
        birthDate: '1991-09-01',
        gender: 'male',
        phone: '0909111222',
        email: 'admin@hoanang.edu.vn',
        idCard: '001091005566',
        familyInfo: {
          maritalStatus: 'married',
          emergencyContactName: 'Nguyễn Thu Trang',
          emergencyContactRelation: 'Vợ',
          emergencyContactPhone: '0909333444'
        }
      });
    expect(adminProfileUpdate.status).toBe(200);
    expect(adminProfileUpdate.body.data.personal.idCard).toBe('001091005566');
    expect(adminProfileUpdate.body.data.personal.familyInfo.emergencyContactName).toBe('Nguyễn Thu Trang');
    expect(adminProfileUpdate.body.data.personal.familyInfo.emergencyContactRelation).toBe('spouse');
  });

  test('18. Chuẩn hóa Enum Bộ phận / Phân hiệu & Tách biệt Báo cáo Hiệu trưởng vs Điều hành Phó Hiệu trưởng', async () => {
    // 18.1 Cấp tài khoản Hiệu trưởng: kể cả khi client gửi nhầm tên trường vào campus hoặc gửi chuỗi "Hiệu Trưởng", hệ thống tự chuẩn hóa về Enum & Phân hiệu chuẩn
    const createPrincipalRes = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        username: 'ht.truonghoang',
        password: 'Password@123',
        role: 'principal',
        position: 'principal',
        campus: tenantA.name,
        departmentName: 'Hiệu Trưởng',
        profile: {
          fullName: 'Trương Đình Hoàng',
          phone: '0846002611',
          email: 'hoang.ht@hoanang.edu.vn'
        }
      });
    expect(createPrincipalRes.status).toBe(201);
    expect(createPrincipalRes.body.data.position).toBe('principal');
    expect(createPrincipalRes.body.data.departmentCode).toBe('BOARD_OF_DIRECTORS');
    expect(createPrincipalRes.body.data.departmentName).toBe('Ban Giám hiệu');
    expect(createPrincipalRes.body.data.campus).not.toBe(tenantA.name);

    // 18.2 Cấp tài khoản Phó Hiệu trưởng (`vice_principal`)
    const createVicePrincipalRes = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        username: 'pht.minhanh',
        password: 'Password@123',
        role: 'principal',
        position: 'vice_principal',
        departmentCode: 'BOARD_OF_DIRECTORS',
        profile: {
          fullName: 'Phạm Minh Ánh',
          phone: '0846002622',
          email: 'minhanh.pht@hoanang.edu.vn'
        }
      });
    expect(createVicePrincipalRes.status).toBe(201);
    expect(createVicePrincipalRes.body.data.position).toBe('vice_principal');
    expect(createVicePrincipalRes.body.data.departmentCode).toBe('BOARD_OF_DIRECTORS');

    // 18.3 Đăng nhập Hiệu trưởng -> Xem đầy đủ 5 trụ cột báo cáo (bao gồm Tài chính Thu-Chi-Công nợ & Quỹ lương & Hàng đợi duyệt chốt)
    const loginPrincipal = await request(app)
      .post('/api/auth/login')
      .send({ schoolCode: 'HOANANG-A', username: 'ht.truonghoang', password: 'Password@123' });
    expect(loginPrincipal.status).toBe(200);

    const execSummaryRes = await request(app)
      .get('/api/reports/executive-summary')
      .set('Authorization', `Bearer ${loginPrincipal.body.token}`);
    expect(execSummaryRes.status).toBe(200);
    expect(execSummaryRes.body.data.workspaceMode).toBe('principal');
    expect(execSummaryRes.body.data.finance).not.toBeNull();
    expect(execSummaryRes.body.data.hrAndPayroll.payroll).not.toBeNull();
    expect(execSummaryRes.body.data.approvalsAndAlerts.executiveApprovals.length).toBeGreaterThanOrEqual(4);
    expect(Array.isArray(execSummaryRes.body.data.studentsAndAttendance.byClass)).toBe(true);

    // 18.4 Đăng nhập Phó Hiệu trưởng -> Giao diện Chuyên môn & Bán trú (Ẩn Sổ quỹ Tài chính & Quỹ lương tổng của Hiệu trưởng)
    const loginVicePrincipal = await request(app)
      .post('/api/auth/login')
      .send({ schoolCode: 'HOANANG-A', username: 'pht.minhanh', password: 'Password@123' });
    expect(loginVicePrincipal.status).toBe(200);

    const vpSummaryRes = await request(app)
      .get('/api/reports/executive-summary')
      .set('Authorization', `Bearer ${loginVicePrincipal.body.token}`);
    expect(vpSummaryRes.status).toBe(200);
    expect(vpSummaryRes.body.data.workspaceMode).toBe('vice_principal');
    expect(vpSummaryRes.body.data.finance).toBeNull();
    expect(vpSummaryRes.body.data.hrAndPayroll.payroll).toBeNull();
    expect(vpSummaryRes.body.data.approvalsAndAlerts.executiveApprovals).toHaveLength(0);
    expect(vpSummaryRes.body.data.approvalsAndAlerts.academicCareApprovals.length).toBeGreaterThanOrEqual(4);
    expect(vpSummaryRes.body.data.boardingAndKitchen).toBeDefined();
  });

  test('19. HR Duplicate Employee Merge & Smart Sync: Gộp cặp hồ sơ nhân sự trùng lặp (NV008 có lương + bản ghi rỗng @nv008) an toàn theo Tenant', async () => {
    const Employee = require('../../src/models/zone2_hr/Employee');
    const bcrypt = require('bcryptjs');

    // Tạo hồ sơ lương gốc chưa gắn tài khoản (giống dữ liệu seed NV008)
    const legacyEmp = await Employee.create({
      tenantId: tenantA._id,
      employeeCode: 'NV008',
      fullName: 'Bùi Thị Kim Oanh',
      phone: '0900000108',
      position: 'assistant_teacher',
      payrollRole: 'teacher',
      contractType: 'fixed_1_year',
      startDate: new Date('2025-08-01'),
      salaryConfig: { baseSalary: 6500000, standardWorkDays: 26 },
      status: 'active'
    });

    // Tạo cặp tài khoản + hồ sơ rỗng 0đ bị tách đôi trước đó (giống dòng mã 49 @nv008)
    const dupUser = await User.create({
      tenantId: tenantA._id,
      username: 'nv008',
      passwordHash: await bcrypt.hash('123456', 10),
      role: 'teacher',
      status: 'active',
      profile: {
        fullName: 'Bùi Thị Kim Oanh',
        phone: '0900000108'
      },
      employeeInfo: {
        employeeId: '49',
        position: 'teacher',
        baseSalary: 0
      }
    });

    const dupShellEmp = await Employee.create({
      tenantId: tenantA._id,
      userId: dupUser._id,
      employeeCode: '49',
      fullName: 'Bùi Thị Kim Oanh',
      phone: '0900000108',
      position: 'teacher',
      payrollRole: 'teacher',
      salaryConfig: { baseSalary: 0, standardWorkDays: 26 },
      status: 'active'
    });

    const mergeRes = await request(app)
      .post('/api/hr/employees/merge-duplicates')
      .set('Authorization', `Bearer ${tokenAdminA}`);

    expect(mergeRes.status).toBe(200);
    expect(mergeRes.body.data.mergedCount).toBeGreaterThanOrEqual(1);

    const kept = await Employee.findById(legacyEmp._id).lean();
    const removed = await Employee.findById(dupShellEmp._id).lean();
    const refreshedUser = await User.findById(dupUser._id).lean();

    expect(kept).not.toBeNull();
    expect(String(kept.userId)).toBe(String(dupUser._id));
    expect(kept.employeeCode).toBe('NV008');
    expect(kept.salaryConfig.baseSalary).toBe(6500000);
    expect(kept.contractType).toBe('fixed_1_year');
    expect(removed).toBeNull();
    expect(refreshedUser.employeeInfo.employeeId).toBe('NV008');
    expect(refreshedUser.employeeInfo.baseSalary).toBe(6500000);
  });

  test('20. Database I/O & Enum Consistency: findOneAndUpdate setters, Assistant Teacher Profile & SaaS Included Add-on Billing', async () => {
    const Student = require('../../src/models/zone3_school/Student');
    const Employee = require('../../src/models/zone2_hr/Employee');
    const Classroom = require('../../src/models/zone3_school/Classroom');
    const bcrypt = require('bcryptjs');
    const {
      normalizeSaasPricingConfig,
      calculateSchoolSaasBilling
    } = require('../../src/services/superAdminControlService');

    // 20.1 Kiểm tra Student.findOneAndUpdate(..., { runValidators: true }) với dữ liệu legacy / tiếng Việt / chữ thường
    const clsDoc = await Classroom.findOne({ tenantId: tenantA._id }).lean();
    const stuCreated = await Student.create({
      tenantId: tenantA._id,
      studentCode: 'HSIO2026',
      fullName: 'Bé Kiểm Tra Chuẩn Hóa',
      birthDate: new Date('2022-05-10'),
      gender: 'female',
      classroomId: clsDoc._id
    });

    const stuUpdated = await Student.findOneAndUpdate(
      { _id: stuCreated._id, tenantId: tenantA._id },
      {
        $set: {
          bloodType: 'Nhóm máu o+',
          ethnicity: 'sán chay',
          parents: [{ fullName: 'Trần Văn Bố', phone: '0901234567', relationship: 'Bố', isPrimary: true }],
          authorizedPickers: [
            { fullName: 'Trần Văn Bố', phone: '0901234567', relationship: 'father', vehicleType: 'motorbike' },
            { fullName: 'Cô Liên Hệ', phone: '0907654321', relationship: 'Phụ huynh', vehicleType: 'electric_bike' }
          ],
          allergies: [{ allergen: 'milk', severity: '' }]
        }
      },
      { returnDocument: 'after', runValidators: true }
    ).lean();

    expect(stuUpdated.bloodType).toBe('O+');
    expect(stuUpdated.ethnicity).toBe('Sán Chay');
    expect(stuUpdated.parents[0].relationship).toBe('father');
    expect(stuUpdated.authorizedPickers[0].relationship).toBe('Bố');
    expect(stuUpdated.authorizedPickers[0].vehicleType).toBe('Xe máy');
    expect(stuUpdated.authorizedPickers[1].relationship).toBe('Người thân');
    expect(stuUpdated.authorizedPickers[1].vehicleType).toBe('Xe đạp / Xe điện');
    expect(stuUpdated.allergies[0].severity).toBe('moderate');

    // 20.2 Kiểm tra Employee.findOneAndUpdate(..., { runValidators: true }) với chuỗi rỗng & tên tiếng Việt cũ
    const empTarget = await Employee.findOne({ tenantId: tenantA._id, employeeCode: 'NV008' }).lean();
    const empUpdated = await Employee.findOneAndUpdate(
      { _id: empTarget._id, tenantId: tenantA._id },
      {
        $set: {
          gender: '',
          contractType: '',
          ethnicity: 'cơ ho',
          idCardIssuePlace: 'Cục Cảnh sát QLHC về TTXH',
          departmentCode: 'Ban Giám hiệu',
          qualification: { degree: 'Đại học / Cử nhân', major: 'Giáo dục Mầm non' },
          familyInfo: { maritalStatus: 'Đã kết hôn', emergencyContactRelation: 'Vợ' },
          salaryConfig: {
            baseSalary: 7200000,
            standardWorkDays: 26,
            bankAccount: { bankName: 'Vietcombank', accountNumber: '0011009988', accountHolder: 'BUI THI KIM OANH' }
          }
        }
      },
      { returnDocument: 'after', runValidators: true }
    ).lean();

    expect(empUpdated.gender).toBeNull();
    expect(empUpdated.contractType).toBeNull();
    expect(empUpdated.ethnicity).toBe('Cơ Ho');
    expect(empUpdated.idCardIssuePlace).toBe('CUC_CS_QLHC_TTXH');
    expect(empUpdated.departmentCode).toBe('BOARD_OF_DIRECTORS');
    expect(empUpdated.qualification.degree).toBe('bachelor');
    expect(empUpdated.familyInfo.maritalStatus).toBe('married');
    expect(empUpdated.familyInfo.emergencyContactRelation).toBe('spouse');
    expect(empUpdated.salaryConfig.bankAccount.bankName).toBe('VCB');

    // 20.3 Kiểm tra Giáo viên phụ lớp (gắn trong Classroom.teachers[]) xem được lớp phụ trách trên /api/auth/profile
    const assistantUser = await User.create({
      tenantId: tenantA._id,
      username: 'gv.phulop.io',
      passwordHash: await bcrypt.hash('Password@123', 10),
      role: 'teacher',
      status: 'active',
      profile: { fullName: 'Cô Phụ Lớp Kiểm Thử' },
      employeeInfo: { employeeId: 'NVIO99', position: 'assistant_teacher' }
    });
    await Classroom.updateOne(
      { _id: clsDoc._id, tenantId: tenantA._id },
      { $push: { teachers: { teacherId: assistantUser._id, teacherName: 'Cô Phụ Lớp Kiểm Thử', role: 'support' } } }
    );
    const loginAssistant = await request(app)
      .post('/api/auth/login')
      .send({ schoolCode: 'HOANANG-A', username: 'gv.phulop.io', password: 'Password@123' });
    expect(loginAssistant.status).toBe(200);

    const assistantProfileRes = await request(app)
      .get('/api/auth/me/profile')
      .set('Authorization', `Bearer ${loginAssistant.body.token}`);
    expect(assistantProfileRes.status).toBe(200);
    expect(assistantProfileRes.body.data.assignedClassrooms.some((c) => String(c._id) === String(clsDoc._id))).toBe(true);

    // 20.4 Kiểm tra SaaS Billing không tính tiền nhầm khi SuperAdmin chuyển Add-on mặc định sang 'included' (Gói nền 0đ)
    const normalizedOnce = normalizeSaasPricingConfig({
      basePricePerStudentYear: 100000,
      minBillableStudentsPerSchool: 30,
      addonCatalog: [
        { moduleKey: 'daily_care', pricingMode: 'included', price: 0 },
        { moduleKey: 'pickups', pricingMode: 'included', price: 0 }
      ]
    });
    const billingCalc = calculateSchoolSaasBilling(
      { subscriptionPlan: 'professional', saasBilling: {} },
      50,
      ['classrooms', 'students', 'attendance', 'daily_care', 'pickups'],
      normalizedOnce
    );
    expect(billingCalc.coreAnnualAmount).toBe(5000000);
    expect(billingCalc.addonAnnualAmount).toBe(0);
    expect(billingCalc.contractedArr).toBe(5000000);
  });

  test('21. Strict Per-School Add-on Module Gate, Zero Cross-Module Collisions & Guard/Pickup RBAC Parity', async () => {
    const superLogin = await request(app)
      .post('/api/auth/login')
      .send({ schoolCode: '', username: 'admin', password: '123456' });
    expect(superLogin.status).toBe(200);
    const superToken = superLogin.body.token;

    // 21.1 SuperAdmin tạo trường mới CHỈ bật Gói nền + daily_care + pickups (tắt finance, nutrition, hr, guard, timekeeping, chat, procurement)
    const createSchoolRes = await request(app)
      .post('/api/multi-school/schools')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: 'ADDON-GATE-01',
        name: 'Trường Mầm non Kiểm Thử Add-on',
        campuses: ['Cơ sở Quận 7'],
        adminUsername: 'admin.gate01',
        adminPassword: 'Password@123',
        adminFullName: 'Quản trị Trường Gate 01',
        enabledModules: [
          'classrooms',
          'students',
          'attendance',
          'accounts',
          'reports',
          'notifications',
          'daily_care',
          'pickups'
        ]
      });
    expect(createSchoolRes.status).toBe(201);

    // 21.2 Đăng nhập Admin của trường ADDON-GATE-01 -> /api/auth/me trả về đúng danh sách module được cấp
    const gateAdminLogin = await request(app)
      .post('/api/auth/login')
      .send({
        schoolCode: 'ADDON-GATE-01',
        username: 'admin.gate01',
        password: 'Password@123'
      });
    expect(gateAdminLogin.status).toBe(200);
    const gateToken = gateAdminLogin.body.token;
    expect(gateAdminLogin.body.tenant.enabledModules).toEqual(
      expect.arrayContaining(['classrooms', 'students', 'attendance', 'daily_care', 'pickups'])
    );
    expect(gateAdminLogin.body.tenant.enabledModules).not.toContain('finance');
    expect(gateAdminLogin.body.tenant.enabledModules).not.toContain('hr');
    expect(gateAdminLogin.body.tenant.enabledModules).not.toContain('chat');
    expect(gateAdminLogin.body.tenant.enabledModules).not.toContain('guard');

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${gateToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.tenant.moduleGateConfigured).toBe(true);
    expect(meRes.body.tenant.enabledModules).not.toContain('nutrition');

    // 21.3 Toàn bộ luồng Gói nền & Add-on ĐANG BẬT hoạt động trơn tru 200 (không bị kẹt chéo sang hr/chat/guard đang tắt)
    const allowedEndpoints = [
      '/api/classrooms',
      '/api/classrooms/teacher-candidates',
      '/api/hr/audit',
      '/api/hr/internal/my-announcements',
      '/api/class-communication/care-reports',
      '/api/pickups/students-search?q=An',
      '/api/reports/executive-summary',
      '/api/reports/dashboard',
      '/api/notifications',
      '/api/auth/me/profile'
    ];
    for (const url of allowedEndpoints) {
      const res = await request(app).get(url).set('Authorization', `Bearer ${gateToken}`);
      expect({ url, status: res.status }).toEqual({ url, status: 200 });
    }

    // 21.4 Toàn bộ Add-on CHƯA CẤP trả về đúng 403 MODULE_DISABLED_BY_SUPERADMIN
    const disabledEndpoints = [
      '/api/finance/invoices',
      '/api/nutrition/menus',
      '/api/hr/employees',
      '/api/guard/dashboard',
      '/api/timekeeping/devices',
      '/api/chat/unread',
      '/api/procurement/assets'
    ];
    for (const url of disabledEndpoints) {
      const res = await request(app).get(url).set('Authorization', `Bearer ${gateToken}`);
      expect({ url, status: res.status, code: res.body?.code }).toEqual({
        url,
        status: 403,
        code: 'MODULE_DISABLED_BY_SUPERADMIN'
      });
    }

    // 21.5 Kiểm tra quyền Hiệu trưởng & Giáo viên trên trường đầy đủ module (HOANANG-A):
    // - Hiệu trưởng xem được bàn giao & giao nhận hàng cổng bảo vệ (/api/guard/handovers & /api/guard/deliveries)
    // - Giáo viên chủ nhiệm / Quản trị tạo được OTP đón trẻ 1 lần qua /api/pickups/pickup-otp
    const bcrypt = require('bcryptjs');
    const principalUser = await User.findOne({ tenantId: tenantA._id, role: 'principal', status: 'active' }).lean();
    if (principalUser) {
      await User.updateOne(
        { _id: principalUser._id },
        { $set: { passwordHash: await bcrypt.hash('Password@123', 10) } }
      );
      const principalLogin = await request(app)
        .post('/api/auth/login')
        .send({ schoolCode: 'HOANANG-A', username: principalUser.username, password: 'Password@123' });
      expect(principalLogin.status).toBe(200);

      const guardHandoversRes = await request(app)
        .get('/api/guard/handovers')
        .set('Authorization', `Bearer ${principalLogin.body.token}`);
      expect(guardHandoversRes.status).toBe(200);

      const guardDeliveriesRes = await request(app)
        .get('/api/guard/deliveries')
        .set('Authorization', `Bearer ${principalLogin.body.token}`);
      expect(guardDeliveriesRes.status).toBe(200);
    }

    const linkedParent = await User.findOne({
      tenantId: tenantA._id,
      role: 'parent',
      status: 'active',
      'parentInfo.studentIds.0': { $exists: true }
    }).lean();
    expect(linkedParent).toBeTruthy();

    const pickupOtpRes = await request(app)
      .post('/api/pickups/pickup-otp')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        studentId: linkedParent.parentInfo.studentIds[0],
        fullName: 'Chú Đón Hộ OTP',
        phone: '0912345678',
        relationship: 'Chú ruột'
      });
    expect(pickupOtpRes.status).toBe(201);
    expect(pickupOtpRes.body.data.challengeId).toBeTruthy();
    expect(pickupOtpRes.body.data.phoneLast4).toBe('5678');
  });

  test('22. HR Complete Preschool Profile, Multimedia Upload/Range-Stream, Magic-Byte Security & Multi-Tenant Isolation', async () => {
    const Employee = require('../../src/models/zone2_hr/Employee');

    // 22.1 Tạo một hồ sơ nhân sự đầy đủ thông tin nghiệp vụ mầm non (trường đào tạo, chứng chỉ sư phạm, khám sức khỏe định kỳ)
    const createEmpRes = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        employeeCode: 'NVMM2026',
        fullName: 'Cô Đỗ Thu Thảo',
        gender: 'female',
        birthDate: '1997-08-20',
        phone: '0909555666',
        email: 'thao.gv@hoanang-a.edu.vn',
        idCard: '001197088899',
        idCardIssueDate: '2022-04-10',
        idCardIssuePlace: 'CUC_CS_QLHC_TTXH',
        socialInsuranceNumber: '0123998877',
        taxCode: '8123456789',
        position: 'teacher',
        payrollRole: 'teacher',
        departmentCode: 'KINDERGARTEN_BLOCK',
        contractType: 'fixed_3_year',
        contractNumber: 'HD-MM-2026',
        startDate: '2025-09-01',
        qualification: {
          degree: 'bachelor',
          major: 'Giáo dục Mầm non',
          institution: 'Đại học Sư phạm Hà Nội',
          graduationYear: 2019,
          pedagogicalCert: 'Chứng chỉ Nghiệp vụ Sư phạm Mầm non'
        },
        healthCheck: {
          status: 'fit',
          lastCheckDate: '2026-09-01',
          expiryDate: '2027-09-01',
          facility: 'Bệnh viện Đa khoa Hồng Ngọc'
        },
        notes: 'Giáo viên dạy giỏi cấp Quận',
        salaryConfig: {
          baseSalary: 9500000,
          positionAllowance: 500000,
          lunchAllowance: 730000,
          standardWorkDays: 26,
          bankAccount: {
            bankName: 'VCB',
            accountNumber: '001100556677',
            accountHolder: 'DO THU THAO'
          }
        }
      });
    expect(createEmpRes.status).toBe(201);
    const empId = createEmpRes.body.data._id;
    expect(createEmpRes.body.data.qualification.institution).toBe('Đại học Sư phạm Hà Nội');
    expect(createEmpRes.body.data.healthCheck.status).toBe('fit');

    // 22.2 Tải lên Ảnh thẻ PNG thật -> tự động gắn làm avatarUrl
    const validPngBuffer = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
    ]);
    const uploadAvatarRes = await request(app)
      .post(`/api/hr/employees/${empId}/media`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .field('category', 'AVATAR')
      .field('title', 'Ảnh chân dung cô Thảo')
      .attach('mediaFile', validPngBuffer, 'avatar.png');
    expect(uploadAvatarRes.status).toBe(201);
    const avatarMediaId = uploadAvatarRes.body.data.mediaItem._id;
    expect(uploadAvatarRes.body.data.avatarUrl).toContain(`/media/${avatarMediaId}/file`);

    // 22.3 Tải lên PDF hợp đồng và Video MP4 tiết dạy mẫu -> hỗ trợ Range 206 Partial Content
    const validPdfBuffer = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'utf8');
    const uploadPdfRes = await request(app)
      .post(`/api/hr/employees/${empId}/media`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .field('category', 'LABOR_CONTRACT')
      .field('title', 'Hợp đồng lao động 2026')
      .attach('mediaFile', validPdfBuffer, 'contract.pdf');
    expect(uploadPdfRes.status).toBe(201);
    expect(uploadPdfRes.body.data.mediaItem.mediaType).toBe('pdf');

    const validMp4Buffer = Buffer.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
      0x6d, 0x70, 0x34, 0x32, 0x00, 0x00, 0x00, 0x00,
      0x6d, 0x70, 0x34, 0x32, 0x69, 0x73, 0x6f, 0x6d
    ]);
    const uploadVideoRes = await request(app)
      .post(`/api/hr/employees/${empId}/media`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .field('category', 'TEACHING_DEMO')
      .field('title', 'Video tiết dạy âm nhạc')
      .attach('mediaFile', validMp4Buffer, 'demo.mp4');
    expect(uploadVideoRes.status).toBe(201);
    const videoMediaId = uploadVideoRes.body.data.mediaItem._id;

    const rangeStreamRes = await request(app)
      .get(`/api/hr/employees/${empId}/media/${videoMediaId}/file`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .set('Range', 'bytes=0-7');
    expect(rangeStreamRes.status).toBe(206);
    expect(rangeStreamRes.headers['content-type']).toContain('video/mp4');

    // 22.4 Chặn tệp giả mạo phần mở rộng (.exe đổi tên thành .jpg) -> 422
    const fakeExeBuffer = Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00\xff\xff\x00\x00', 'binary');
    const fakeUploadRes = await request(app)
      .post(`/api/hr/employees/${empId}/media`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .field('category', 'OTHER')
      .attach('mediaFile', fakeExeBuffer, 'malware.jpg');
    expect(fakeUploadRes.status).toBe(422);

    // 22.5 Cách ly tuyệt đối Multi-Tenant: Admin trường B không thể đọc hoặc xóa tệp đa phương tiện của nhân sự trường A
    const [freshAdminB, freshTenantB] = await Promise.all([
      User.findById(adminB._id),
      Tenant.findById(tenantB._id)
    ]);
    const freshTokenAdminB = generateSchoolUserToken(freshAdminB, freshTenantB);

    const crossTenantGet = await request(app)
      .get(`/api/hr/employees/${empId}/media/${avatarMediaId}/file`)
      .set('Authorization', `Bearer ${freshTokenAdminB}`);
    expect(crossTenantGet.status).toBe(404);

    const crossTenantDel = await request(app)
      .delete(`/api/hr/employees/${empId}/media/${avatarMediaId}`)
      .set('Authorization', `Bearer ${freshTokenAdminB}`);
    expect(crossTenantDel.status).toBe(404);

    // 22.6 Khi tạo tài khoản nội bộ trùng Họ tên + SĐT với hồ sơ NVMM2026 chưa gắn TK -> Tự động gắn vào NVMM2026, không đẻ bản ghi trùng 0đ
    const createLinkedAccRes = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        username: 'gv.thao.mm',
        password: 'Password@123',
        role: 'teacher',
        position: 'teacher',
        profile: {
          fullName: 'Cô Đỗ Thu Thảo',
          phone: '0909555666',
          email: 'thao.gv@hoanang-a.edu.vn'
        }
      });
    expect(createLinkedAccRes.status).toBe(201);
    const samePhoneCount = await Employee.countDocuments({ tenantId: tenantA._id, phone: '0909555666' });
    expect(samePhoneCount).toBe(1);
    const linkedEmpDoc = await Employee.findById(empId).lean();
    expect(String(linkedEmpDoc.userId)).toBe(String(createLinkedAccRes.body.data._id));

    // 22.7 Xóa tệp đa phương tiện thành công -> dọn sạch khỏi mảng mediaAttachments
    const delVideoRes = await request(app)
      .delete(`/api/hr/employees/${empId}/media/${videoMediaId}`)
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(delVideoRes.status).toBe(200);
    expect(delVideoRes.body.data.mediaAttachments.some((m) => String(m._id) === String(videoMediaId))).toBe(false);
  });

  test('23. Gom nhóm Lãnh đạo - Quản lý chuyên môn & Luồng HR thăng chức đồng bộ Employee ⇄ User (kèm bảo vệ Hiệu trưởng)', async () => {
    const [freshAdminA, freshTenantA] = await Promise.all([
      User.findById(adminA._id),
      Tenant.findById(tenantA._id)
    ]);
    const tokenAdminA = generateSchoolUserToken(freshAdminA, freshTenantA);

    // 23.1 Tạo tài khoản HR cho trường A để kiểm chứng thực tế quyền hạn của HR
    const createHrRes = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        username: 'hr.promote.test',
        password: 'Password@123',
        role: 'hr',
        position: 'hr',
        profile: { fullName: 'Trưởng Phòng Nhân Sự A', phone: '0908111222' }
      });
    expect(createHrRes.status).toBe(201);
    const hrDoc = await User.findById(createHrRes.body.data._id);
    const tokenHrA = generateSchoolUserToken(hrDoc, freshTenantA);

    // 23.2 Tạo 1 Giáo viên đứng lớp có gắn với Lớp học đang hoạt động
    const createTeacherRes = await request(app)
      .post('/api/system/accounts')
      .set('Authorization', `Bearer ${tokenHrA}`)
      .send({
        username: 'gv.linh.promote',
        password: 'Password@123',
        role: 'teacher',
        position: 'teacher',
        profile: { fullName: 'Cô Nguyễn Diệu Linh', phone: '0908333444' }
      });
    expect(createTeacherRes.status).toBe(201);
    const teacherUserId = createTeacherRes.body.data._id;
    const teacherEmp = await Employee.findOne({ userId: teacherUserId, tenantId: freshTenantA._id });
    expect(teacherEmp).not.toBeNull();

    const activeClass = await Classroom.create({
      tenantId: freshTenantA._id,
      name: 'Mầm Sao Mai 23',
      fullName: 'Lớp Mầm Sao Mai 23',
      ageGroup: '3-4',
      status: 'active',
      homeroomTeacherId: teacherUserId,
      teachers: [{ teacherId: teacherUserId }]
    });

    // 23.3 Bước thăng chức 1: HR bổ nhiệm từ Giáo viên đứng lớp -> Quản lý Chuyên môn / Tổng phụ trách (head_teacher) kèm tăng phụ cấp
    const promoteToHeadRes = await request(app)
      .put(`/api/hr/employees/${teacherEmp._id}`)
      .set('Authorization', `Bearer ${tokenHrA}`)
      .send({
        employeeCode: teacherEmp.employeeCode,
        fullName: teacherEmp.fullName,
        phone: teacherEmp.phone,
        position: 'head_teacher',
        promotionNote: 'QĐ 09/QĐ-MN bổ nhiệm Quản lý chuyên môn khối Mầm',
        salaryConfig: {
          baseSalary: 9500000,
          positionAllowance: 1500000,
          lunchAllowance: 600000,
          standardWorkDays: 26
        }
      });
    expect(promoteToHeadRes.status).toBe(200);
    expect(promoteToHeadRes.body.data.position).toBe('head_teacher');
    expect(promoteToHeadRes.body.data.departmentCode).toBe('SUBJECT_COORDINATION');

    const userAfterHead = await User.findById(teacherUserId).lean();
    expect(userAfterHead.role).toBe('teacher');
    expect(userAfterHead.employeeInfo.position).toBe('head_teacher');
    expect(userAfterHead.employeeInfo.baseSalary).toBe(9500000);

    // 23.4 Bước thăng chức 2 (vượt nhóm role): HR thăng chức lên Phó Hiệu trưởng (vice_principal -> role: 'principal')
    // Nếu chưa bật releaseClassroomAssignments thì cảnh báo 409 vì đang chủ nhiệm lớp active
    const blockedWithoutRelease = await request(app)
      .put(`/api/hr/employees/${teacherEmp._id}`)
      .set('Authorization', `Bearer ${tokenHrA}`)
      .send({
        employeeCode: teacherEmp.employeeCode,
        fullName: teacherEmp.fullName,
        phone: teacherEmp.phone,
        position: 'vice_principal',
        releaseClassroomAssignments: false
      });
    expect(blockedWithoutRelease.status).toBe(409);

    // Khi xác nhận bàn giao lớp (releaseClassroomAssignments: true) -> Thành công 200, đồng bộ cả Employee, User & Classroom
    const authVerBeforeVp = userAfterHead.authVersion || 0;
    const promoteToVpRes = await request(app)
      .put(`/api/hr/employees/${teacherEmp._id}`)
      .set('Authorization', `Bearer ${tokenHrA}`)
      .send({
        employeeCode: teacherEmp.employeeCode,
        fullName: teacherEmp.fullName,
        phone: teacherEmp.phone,
        position: 'vice_principal',
        releaseClassroomAssignments: true,
        promotionNote: 'QĐ 18/QĐ-MN bổ nhiệm Phó Hiệu trưởng phụ trách chuyên môn',
        salaryConfig: {
          baseSalary: 14000000,
          positionAllowance: 3000000,
          lunchAllowance: 700000,
          standardWorkDays: 26
        }
      });
    expect(promoteToVpRes.status).toBe(200);
    expect(promoteToVpRes.body.data.position).toBe('vice_principal');
    expect(promoteToVpRes.body.data.payrollRole).toBe('principal');
    expect(promoteToVpRes.body.data.departmentCode).toBe('BOARD_OF_DIRECTORS');

    const [userAfterVp, classAfterVp] = await Promise.all([
      User.findById(teacherUserId).lean(),
      Classroom.findById(activeClass._id).lean()
    ]);
    expect(userAfterVp.role).toBe('principal');
    expect(userAfterVp.employeeInfo.position).toBe('vice_principal');
    expect(userAfterVp.authVersion).toBe(authVerBeforeVp + 1);
    expect(classAfterVp.homeroomTeacherId).toBeNull();
    expect(classAfterVp.teachers).toHaveLength(0);

    // 23.5 Bộ lọc nhóm gộp Lãnh đạo & Quản lý CM (group=leadership) trả về đầy đủ Phó HT / Quản lý CM
    const leadershipListRes = await request(app)
      .get('/api/system/accounts?group=leadership&limit=50')
      .set('Authorization', `Bearer ${tokenHrA}`);
    expect(leadershipListRes.status).toBe(200);
    expect(leadershipListRes.body.data.some((acc) => String(acc._id) === String(teacherUserId))).toBe(true);

    // 23.6 Chốt chặn cấp bậc thực tế: HR KHÔNG được phép tự bổ nhiệm lên Hiệu trưởng (principal) ở cả /hr lẫn /accounts
    const hrPromotePrincipalBlocked = await request(app)
      .put(`/api/hr/employees/${teacherEmp._id}`)
      .set('Authorization', `Bearer ${tokenHrA}`)
      .send({
        employeeCode: teacherEmp.employeeCode,
        fullName: teacherEmp.fullName,
        phone: teacherEmp.phone,
        position: 'principal'
      });
    expect(hrPromotePrincipalBlocked.status).toBe(403);

    const hrAccountPrincipalBlocked = await request(app)
      .patch(`/api/system/accounts/${teacherUserId}`)
      .set('Authorization', `Bearer ${tokenHrA}`)
      .send({ role: 'principal', position: 'principal' });
    expect(hrAccountPrincipalBlocked.status).toBe(403);

    // 23.7 Admin trường bổ nhiệm Phó Hiệu trưởng lên Hiệu trưởng -> Thành công 200, sau đó HR không được tự ý sửa Hiệu trưởng nữa
    const adminPromotePrincipalRes = await request(app)
      .put(`/api/hr/employees/${teacherEmp._id}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        employeeCode: teacherEmp.employeeCode,
        fullName: teacherEmp.fullName,
        phone: teacherEmp.phone,
        position: 'principal',
        promotionNote: 'QĐ 25/QĐ-MN bổ nhiệm Hiệu trưởng'
      });
    expect(adminPromotePrincipalRes.status).toBe(200);
    expect(adminPromotePrincipalRes.body.data.position).toBe('principal');

    const hrModifyPrincipalBlocked = await request(app)
      .put(`/api/hr/employees/${teacherEmp._id}`)
      .set('Authorization', `Bearer ${tokenHrA}`)
      .send({
        employeeCode: teacherEmp.employeeCode,
        fullName: 'HR Sửa Trái Phép Hiệu Trưởng',
        phone: teacherEmp.phone,
        position: 'vice_principal'
      });
    expect(hrModifyPrincipalBlocked.status).toBe(403);
  });
});

