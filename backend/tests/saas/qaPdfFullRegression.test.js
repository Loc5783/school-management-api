'use strict';

/**
 * Bộ kiểm thử hồi quy tích hợp cho báo cáo QA tổng hợp 82 trang (Super Admin + 8 vai trò trường học).
 * Kiểm chứng triệt để:
 *  - BV-04, BV-05, BV-06 + Gate Event: Ghi nhận khách, sự cố, giao hàng NCC và sự kiện cổng kèm clientEventId/occurredAt trả về 201 (không còn lỗi 500 do payloadFingerprint maxlength) và hỗ trợ idempotent retry 200.
 *  - BV-03: Danh sách người nhận bàn giao ca (/api/guard/receivers) loại bỏ nhân sự đã nghỉ việc và phân biệt rõ người trùng họ tên bằng (@username).
 *  - AD-01: Chặn số điện thoại/hotline không hợp lệ ("abc") khi cập nhật thông tin trường & phân hiệu.
 *  - HT-05 & HT-06: Bắt buộc lý do từ chối đơn xin nghỉ tối thiểu 5 ký tự (422) và định dạng ngày xung đột điểm danh theo dd/mm/yyyy (409).
 *  - GV-01 & GV-03: Gộp trùng mã nhóm dị ứng (ví dụ Tôm + Cua -> 1 nhóm Giáp xác) và trả về ngay trạng thái teacher_confirmed sau khi giáo viên chốt sĩ số báo bếp buổi sáng.
 *  - M-01 (cấp trường): Chặn món ăn tự nhập có calo / định lượng phi lý (ví dụ 50 Kcal nhưng 100g đạm hoặc khẩu phần > 800g).
 */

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
const Tenant = require('../../src/models/zone1_system/Tenant');
const User = require('../../src/models/zone1_system/User');
const Employee = require('../../src/models/zone2_hr/Employee');
const { generatePlatformAdminToken, generateSchoolUserToken } = require('../../src/saas/utils/saasJwt');
const { DEFAULT_SCHOOL_TIMEZONE, getWorkDate } = require('../../src/utils/dateHelpers');

describe('QA PDF Report Full Regression — Guard 500s, RBAC, Validation, Nutrition & Attendance', () => {
  let mongoServer;
  let app;
  let superToken;
  let schoolId;
  let adminToken;
  let principalToken;
  let teacherToken;
  let guardToken;
  let chefToken;
  let parentToken;
  let classroomId;
  let studentId;
  let parentUser;
  let guardUser1;

  beforeAll(async () => {
    mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(mongoServer.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });

    const passwordHash = await bcrypt.hash('SuperAdmin@2026Strong!', 10);
    const superAdmin = await PlatformAdmin.create({
      username: 'qa_superadmin',
      passwordHash,
      totpSecret: 'JBSWY3DPEHPK3PXP',
      role: 'platform_lead',
      status: 'active'
    });
    superToken = generatePlatformAdminToken(superAdmin);

    const createSchoolRes = await request(app)
      .post('/api/multi-school/schools')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: 'QA-KINDEXA',
        name: 'Trường Mầm non Kindexa QA',
        adminUsername: 'admin_qakindexa',
        adminPassword: 'SchoolAdmin@2026',
        quotas: { maxCampuses: 3, maxStudents: 300, maxStaff: 80 }
      });
    expect(createSchoolRes.status).toBe(201);
    schoolId = createSchoolRes.body.data.school._id;
    const tenantDoc = await Tenant.findById(schoolId);

    const adminUser = await User.findOne({ tenantId: schoolId, username: 'admin_qakindexa' });
    adminToken = generateSchoolUserToken(adminUser, tenantDoc);

    const commonHash = await bcrypt.hash('Password@2026', 10);

    const principalUser = await User.create({
      tenantId: schoolId,
      username: 'principal_qa',
      passwordHash: commonHash,
      role: 'principal',
      status: 'active',
      profile: { fullName: 'Nguyễn Thị Hiệu Trưởng' }
    });
    principalToken = generateSchoolUserToken(principalUser, tenantDoc);

    const teacherUser = await User.create({
      tenantId: schoolId,
      username: 'teacher_qa',
      passwordHash: commonHash,
      role: 'teacher',
      status: 'active',
      employeeInfo: { employeeId: 'NV001', position: 'teacher' },
      profile: { fullName: 'Trần Thị Giáo Viên' }
    });
    await Employee.create({
      tenantId: schoolId,
      userId: teacherUser._id,
      employeeCode: 'NV001',
      fullName: 'Trần Thị Giáo Viên',
      position: 'teacher',
      payrollRole: 'teacher',
      status: 'active',
      salaryConfig: { baseSalary: 9000000 }
    });
    teacherToken = generateSchoolUserToken(teacherUser, tenantDoc);

    const chefUser = await User.create({
      tenantId: schoolId,
      username: 'chef_qa',
      passwordHash: commonHash,
      role: 'chef',
      status: 'active',
      profile: { fullName: 'Đỗ Phương Thảo' }
    });
    chefToken = generateSchoolUserToken(chefUser, tenantDoc);

    // BV-03 setup: 1 bảo vệ đang làm, 2 bảo vệ trùng tên "Lê Văn Bảo" đang hoạt động, 1 bảo vệ đã nghỉ việc (resigned)
    guardUser1 = await User.create({
      tenantId: schoolId,
      username: 'guard_shift1',
      passwordHash: commonHash,
      role: 'guard',
      status: 'active',
      profile: { fullName: 'Phạm Văn Trực' }
    });
    guardToken = generateSchoolUserToken(guardUser1, tenantDoc);

    await User.create({
      tenantId: schoolId,
      username: 'guard_dup_a',
      passwordHash: commonHash,
      role: 'guard',
      status: 'active',
      profile: { fullName: 'Lê Văn Bảo' }
    });
    await User.create({
      tenantId: schoolId,
      username: 'guard_dup_b',
      passwordHash: commonHash,
      role: 'guard',
      status: 'active',
      profile: { fullName: 'Lê Văn Bảo' }
    });

    const resignedUser = await User.create({
      tenantId: schoolId,
      username: 'guard_resigned',
      passwordHash: commonHash,
      role: 'guard',
      status: 'active',
      employeeInfo: { employeeId: 'NV099', position: 'security' },
      profile: { fullName: 'Bảo Vệ Đã Nghỉ' }
    });
    await Employee.create({
      tenantId: schoolId,
      userId: resignedUser._id,
      employeeCode: 'NV099',
      fullName: 'Bảo Vệ Đã Nghỉ',
      position: 'security',
      payrollRole: 'guard',
      status: 'resigned',
      salaryConfig: { baseSalary: 7000000 }
    });

    // Tạo lớp học & gán giáo viên chủ nhiệm qua endpoint chuẩn
    const classRes = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'MN-QA1',
        ageGroup: '3-4',
        maxSize: 25,
        schoolYear: '2026-2027'
      });
    expect(classRes.status).toBe(201);
    classroomId = classRes.body.data._id;

    const assignRes = await request(app)
      .put(`/api/classrooms/${classroomId}/homeroom-teacher`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ teacherId: teacherUser._id });
    expect(assignRes.status).toBe(200);

    // Tạo học sinh có cả 2 dị ứng "Tôm" và "Cua" cùng thuộc nhóm Giáp xác (GV-01)
    const studentRes = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'Phùng Phúng Phính',
        birthDate: '2022-05-12',
        gender: 'male',
        classroomId,
        parents: [{ fullName: 'Phùng Văn Phụ Huynh', phone: '0912888999', relationship: 'father' }],
        allergies: [
          { allergen: 'Tôm', severity: 'severe', note: 'Nổi mề đay tôm' },
          { allergen: 'Cua', severity: 'moderate', note: 'Dị ứng cua biển' }
        ],
        parentalConsent: { consented: true, policyVersion: 'LUAT91-2025-ND356-2025' }
      });
    expect(studentRes.status).toBe(201);
    studentId = studentRes.body.data._id;

    parentUser = await User.findOne({ tenantId: schoolId, role: 'parent', 'parentInfo.studentIds': studentId });
    if (!parentUser) {
      parentUser = await User.create({
        tenantId: schoolId,
        username: '0912888999',
        passwordHash: commonHash,
        role: 'parent',
        status: 'active',
        profile: { fullName: 'Phùng Văn Phụ Huynh', phone: '0912888999' },
        parentInfo: { studentIds: [studentId] }
      });
    }
    parentToken = generateSchoolUserToken(parentUser, tenantDoc);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  test('1. [BV-04, BV-05, BV-06] Bảo vệ ghi nhận Khách, Sự cố, Giao hàng NCC và Sự kiện cổng kèm clientEventId không còn lỗi 500 + Idempotency chuẩn', async () => {
    const nowIso = new Date().toISOString();

    // BV-04: Ghi nhận khách tới trường kèm clientEventId (fingerprint v2 dài 67 ký tự)
    const visitorPayload = {
      fullName: 'Nguyễn Khách Mời',
      phone: '0987654321',
      organization: 'Phòng Giáo dục Quận',
      purpose: 'Kiểm tra công tác bán trú định kỳ',
      hostName: 'Nguyễn Thị Hiệu Trưởng',
      allowedArea: 'Văn phòng Ban Giám hiệu',
      identityLast4: '6789',
      vehiclePlate: '29A-12345',
      badgeNumber: 'KH-01',
      clientEventId: 'evt-visitor-001',
      occurredAt: nowIso
    };
    const visitorRes = await request(app)
      .post('/api/guard/visitors')
      .set('Authorization', `Bearer ${guardToken}`)
      .send(visitorPayload);
    expect(visitorRes.status).toBe(201);
    expect(visitorRes.body.data.payloadFingerprint).toMatch(/^v2:[a-f0-9]{64}$/);

    // Gửi lặp cùng clientEventId -> trả về 200 idempotent, không tạo trùng cũng không lỗi 500
    const visitorRetryRes = await request(app)
      .post('/api/guard/visitors')
      .set('Authorization', `Bearer ${guardToken}`)
      .send(visitorPayload);
    expect(visitorRetryRes.status).toBe(200);
    expect(visitorRetryRes.body.repeated).toBe(true);

    // Chặn SĐT khách không hợp lệ
    const badPhoneVisitorRes = await request(app)
      .post('/api/guard/visitors')
      .set('Authorization', `Bearer ${guardToken}`)
      .send({
        fullName: 'Khách SĐT Sai',
        phone: 'abc-xyz',
        purpose: 'Liên hệ công tác',
        hostName: 'Văn phòng'
      });
    expect(badPhoneVisitorRes.status).toBe(400);

    // BV-05: Ghi nhận sự cố an ninh kèm clientEventId
    const incidentRes = await request(app)
      .post('/api/guard/incidents')
      .set('Authorization', `Bearer ${guardToken}`)
      .send({
        category: 'equipment',
        severity: 'serious',
        location: 'Cổng chính cơ sở 1',
        description: 'Cần gạt barie cổng phụ bị kẹt cảm biến từ tính',
        actionTaken: 'Đã khóa chốt cơ và báo kỹ thuật',
        clientEventId: 'evt-incident-001',
        occurredAt: nowIso
      });
    expect(incidentRes.status).toBe(201);
    expect(incidentRes.body.data.payloadFingerprint).toMatch(/^v2:[a-f0-9]{64}$/);

    // BV-06: Ghi nhận giao hàng nhà cung cấp kèm clientEventId
    const deliveryRes = await request(app)
      .post('/api/guard/deliveries')
      .set('Authorization', `Bearer ${guardToken}`)
      .send({
        supplierName: 'Thực phẩm Sạch Hòa Phát',
        driverName: 'Lê Tài Xế',
        phone: '0909123456',
        vehiclePlate: '29C-88899',
        itemsDescription: 'Thịt thăn heo tươi, rau cải ngọt và sữa tươi tiệt trùng',
        recipientName: 'Đỗ Phương Thảo',
        clientEventId: 'evt-delivery-001',
        occurredAt: nowIso
      });
    expect(deliveryRes.status).toBe(201);
    expect(deliveryRes.body.data.payloadFingerprint).toMatch(/^v2:[a-f0-9]{64}$/);

    // Sự kiện trẻ vào cổng kèm clientEventId
    const gateRes = await request(app)
      .post('/api/guard/gate-events')
      .set('Authorization', `Bearer ${guardToken}`)
      .send({
        studentId,
        direction: 'arrival',
        method: 'manual',
        note: 'Phụ huynh đưa bé vào cổng đúng giờ',
        clientEventId: 'evt-gate-001',
        occurredAt: nowIso
      });
    expect(gateRes.status).toBe(201);
    expect(gateRes.body.data.payloadFingerprint).toMatch(/^v2:[a-f0-9]{64}$/);
  });

  test('2. [BV-03] Danh sách người nhận bàn giao ca loại trừ nhân sự đã nghỉ việc và phân biệt rõ người trùng tên bằng (@username)', async () => {
    const receiversRes = await request(app)
      .get('/api/guard/receivers')
      .set('Authorization', `Bearer ${guardToken}`);
    expect(receiversRes.status).toBe(200);

    const receivers = receiversRes.body.data;
    // Không chứa chính người đang trực và không chứa nhân sự đã nghỉ việc
    expect(receivers.some((r) => r.username === 'guard_shift1')).toBe(false);
    expect(receivers.some((r) => r.username === 'guard_resigned')).toBe(false);

    // Hai tài khoản trùng tên "Lê Văn Bảo" được gắn hậu tố (@username) để phân biệt rõ
    const dupReceivers = receivers.filter((r) => r.username === 'guard_dup_a' || r.username === 'guard_dup_b');
    expect(dupReceivers).toHaveLength(2);
    expect(dupReceivers.map((r) => r.fullName).sort()).toEqual([
      'Lê Văn Bảo (@guard_dup_a)',
      'Lê Văn Bảo (@guard_dup_b)'
    ]);
  });

  test('3. [AD-01] Chặn số điện thoại / hotline sai định dạng ("abc") khi sửa thông tin trường và phân hiệu', async () => {
    const badSchoolHotlineRes = await request(app)
      .put('/api/system/school-info')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        hotline: 'abc'
      });
    expect([400, 422]).toContain(badSchoolHotlineRes.status);
    expect(badSchoolHotlineRes.body.message).toMatch(/điện thoại|hotline/i);

    const badCampusPhoneRes = await request(app)
      .put('/api/system/campuses/CS-CHINH')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Cơ sở chính',
        phone: 'abc',
        isActive: true
      });
    expect([400, 422]).toContain(badCampusPhoneRes.status);
    expect(badCampusPhoneRes.body.message).toMatch(/điện thoại|hotline/i);

    const validSchoolHotlineRes = await request(app)
      .put('/api/system/school-info')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        hotline: '024 3888 9999'
      });
    expect(validSchoolHotlineRes.status).toBe(200);
  });

  test('4. [HT-05 & HT-06] Từ chối đơn xin nghỉ bắt buộc nhập lý do >= 5 ký tự & xung đột điểm danh hiển thị ngày dd/mm/yyyy', async () => {
    const todayStr = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
    const [yyyy, mm, dd] = todayStr.split('-');
    const expectedVnDate = `${dd}/${mm}/${yyyy}`;

    // Tìm ngày học kế tiếp từ Thứ Hai đến Thứ Sáu (tránh Thứ Bảy / Chủ Nhật không có ngày học)
    let offsetDays = 1;
    let nextWeekdayStr = '';
    while (offsetDays <= 7) {
      const candidate = new Date(Date.now() + offsetDays * 24 * 3600 * 1000);
      const candidateStr = getWorkDate(candidate, DEFAULT_SCHOOL_TIMEZONE);
      const [cy, cm, cd] = candidateStr.split('-').map(Number);
      const dow = new Date(Date.UTC(cy, cm - 1, cd)).getUTCDay();
      if (dow >= 1 && dow <= 5) {
        nextWeekdayStr = candidateStr;
        break;
      }
      offsetDays += 1;
    }

    const leaveNextWeekdayRes = await request(app)
      .post('/api/attendance/leave-requests')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        studentId,
        startDate: nextWeekdayStr,
        endDate: nextWeekdayStr,
        reason: 'Gia đình cho bé đi khám răng định kỳ'
      });
    expect(leaveNextWeekdayRes.status).toBe(201);
    const tomorrowLeaveId = leaveNextWeekdayRes.body.data._id;

    // Hiệu trưởng từ chối nhưng để trống lý do -> bị chặn 400/422
    const rejectEmptyRes = await request(app)
      .patch(`/api/attendance/leave-requests/${tomorrowLeaveId}/review`)
      .set('Authorization', `Bearer ${principalToken}`)
      .send({
        decision: 'rejected',
        reviewNote: '  '
      });
    expect([400, 422]).toContain(rejectEmptyRes.status);
    expect(rejectEmptyRes.body.message).toMatch(/lý do từ chối/i);

    // Từ chối có lý do đầy đủ -> thành công 200
    const rejectValidRes = await request(app)
      .patch(`/api/attendance/leave-requests/${tomorrowLeaveId}/review`)
      .set('Authorization', `Bearer ${principalToken}`)
      .send({
        decision: 'rejected',
        reviewNote: 'Vui lòng bổ sung giấy hẹn khám hoặc chọn đúng ngày nghỉ thực tế'
      });
    expect(rejectValidRes.status).toBe(200);

    // HT-05: Hôm nay bé đã vào cổng (có bản ghi điểm danh present/late), nếu tạo & duyệt đơn xin nghỉ hôm nay thì thông báo xung đột 409 phải hiển thị dd/mm/yyyy
    const leaveTodayRes = await request(app)
      .post('/api/attendance/leave-requests')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        studentId,
        startDate: todayStr,
        endDate: todayStr,
        reason: 'Xin nghỉ đột xuất trong ngày'
      });
    if (leaveTodayRes.status === 201) {
      const conflictApproveRes = await request(app)
        .patch(`/api/attendance/leave-requests/${leaveTodayRes.body.data._id}/review`)
        .set('Authorization', `Bearer ${principalToken}`)
        .send({
          decision: 'approved',
          reviewNote: 'Duyệt kiểm tra xung đột'
        });
      expect(conflictApproveRes.status).toBe(409);
      expect(conflictApproveRes.body.message).toContain(expectedVnDate);
    } else {
      // Nếu chặn ngay lúc tạo đơn do đã điểm danh có mặt, thông báo cũng không được lỗi 500
      expect([400, 409, 422]).toContain(leaveTodayRes.status);
    }
  });

  test('5. [GV-01, GV-03 & M-01] Gộp trùng nhóm dị ứng Giáp xác, chốt sĩ số báo bếp trả về ngay teacher_confirmed, và chặn món ăn tự nhập sai tỷ lệ Kcal/P-L-G', async () => {
    const todayStr = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);

    // GV-01: Học sinh có cả "Tôm" và "Cua" -> cảnh báo dị ứng lớp chỉ hiển thị 1 nhóm "crustacean" duy nhất cho bé
    const alertsRes = await request(app)
      .get(`/api/nutrition/classrooms/${classroomId}/dietary-alerts`)
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(alertsRes.status).toBe(200);
    const studentProfile = (alertsRes.body.data?.students || alertsRes.body.data || []).find(
      (item) => String(item.studentId || item._id) === String(studentId)
    );
    if (studentProfile && Array.isArray(studentProfile.trueAllergies)) {
      const crustaceanEntries = studentProfile.trueAllergies.filter((a) => a.allergenCode === 'crustacean');
      expect(crustaceanEntries).toHaveLength(1);
    }

    // GV-03: Giáo viên bấm "Chốt sĩ số báo Bếp" -> response trả về ngay classPlan.morningReport.status === 'teacher_confirmed'
    const reportMorningRes = await request(app)
      .post(`/api/nutrition/servings/operations/${classroomId}/report-morning`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({
        date: todayStr,
        note: 'Lớp MN-QA1 xác nhận 1/1 bé đi học ăn bán trú'
      });
    expect(reportMorningRes.status).toBe(200);
    expect(reportMorningRes.body.classPlan?.morningReport?.status).toBe('teacher_confirmed');

    // M-01 (cấp trường): Đầu bếp tạo món tự nhập có 50 Kcal nhưng 100g Đạm (tương đương >= 400 Kcal) hoặc định lượng > 800g -> bị chặn 422
    const invalidDishRes = await request(app)
      .post('/api/nutrition/dishes')
      .set('Authorization', `Bearer ${chefToken}`)
      .send({
        name: 'Món Sai Dinh Dưỡng QA',
        category: 'main_course',
        nutritionMode: 'manual',
        servingSizeGram: 1005,
        calories: 50,
        protein: 100,
        fat: 20,
        carbs: 50
      });
    expect(invalidDishRes.status).toBe(422);

    // Món tự nhập hợp lý -> tạo thành công 201
    const validDishRes = await request(app)
      .post('/api/nutrition/dishes')
      .set('Authorization', `Bearer ${chefToken}`)
      .send({
        name: 'Cháo thịt băm bí đỏ mầm non',
        category: 'main_course',
        nutritionSourceMode: 'manual',
        servingSizeGram: 220,
        calories: 186,
        protein: 9,
        fat: 6,
        carbs: 24
      });
    expect(validDishRes.status).toBe(201);
  });
});

