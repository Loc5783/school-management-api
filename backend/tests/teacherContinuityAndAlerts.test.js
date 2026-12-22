'use strict';

/**
 * @fileoverview Kiểm thử Toàn diện Luồng Cảnh báo Giáo viên Nghỉ làm (HR, Tổng phụ trách, Ban Giám hiệu, Giáo viên phụ)
 * & Luồng Xử lý Dữ liệu khi Lớp Thiếu Giáo viên / Dữ liệu Mồ côi (`teacherContinuityAndAlerts.test.js`).
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';

jest.setTimeout(60000);

const mongoose = require('mongoose');
const request = require('supertest');
const testDbBootstrap = require('../src/saas/testDbBootstrap');
const createSaasApp = require('../src/saas/createSaasApp');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');
const { hashPassword } = require('../src/utils/passwordHash');

const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const Notification = require('../src/models/zone1_system/Notification');
const AuditLog = require('../src/models/zone1_system/AuditLog');
const Employee = require('../src/models/zone2_hr/Employee');
const LeaveRequest = require('../src/models/zone2_hr/LeaveRequest');
const StaffReplacement = require('../src/models/zone2_hr/StaffReplacement');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');

describe('Cảnh báo Giáo viên Nghỉ làm & Xử lý Thiếu Dữ liệu Lớp học (SaaS Multi-Tenant)', () => {
  let bootstrapInstance;
  let app;

  let tenantA;
  let tenantB;
  let adminA, hrA, principalA, supervisorA, leadTeacherA, coSupportTeacherA, otherClassSupportTeacherA, parentA;
  let hrB;
  let empLeadA, empCoSupportA, empOtherSupportA, empSupervisorA;
  let tokenAdminA, tokenHrA, tokenPrincipalA, tokenSupervisorA, tokenLeadA, tokenOtherSupportA, tokenParentA;
  let classChoiA1, classLaA2, classEmptyCriticalA3;
  let student1;

  beforeAll(async () => {
    bootstrapInstance = await testDbBootstrap.startTestDb({
      instanceOpts: [{ dbName: 'kindexa_teacher_continuity_test' }]
    });
    app = createSaasApp({
      mongoUri: bootstrapInstance.uri,
      connection: bootstrapInstance.connection,
      saasMode: 'phase1e'
    });

    await Promise.all([
      Tenant.syncIndexes(),
      User.syncIndexes(),
      Notification.syncIndexes(),
      Employee.syncIndexes(),
      LeaveRequest.syncIndexes(),
      StaffReplacement.syncIndexes(),
      Classroom.syncIndexes(),
      Student.syncIndexes()
    ]);
  });

  afterAll(async () => {
    if (bootstrapInstance) {
      await bootstrapInstance.stop();
    }
  });

  beforeEach(async () => {
    await Promise.all([
      Tenant.deleteMany({}),
      User.deleteMany({}),
      Notification.deleteMany({}),
      AuditLog.deleteMany({}),
      Employee.deleteMany({}),
      LeaveRequest.deleteMany({}),
      StaffReplacement.deleteMany({}),
      Classroom.deleteMany({}),
      Student.deleteMany({})
    ]);

    const pwd = await hashPassword('Kindexa@2026');
    tenantA = await Tenant.create({
      code: 'TRUONG-A',
      name: 'Mầm non Sao Mai A',
      status: 'active'
    });
    tenantB = await Tenant.create({
      code: 'TRUONG-B',
      name: 'Mầm non Bình Minh B',
      status: 'active'
    });

    [
      adminA,
      hrA,
      principalA,
      supervisorA,
      leadTeacherA,
      coSupportTeacherA,
      otherClassSupportTeacherA,
      parentA,
      hrB
    ] = await Promise.all([
      User.create({ tenantId: tenantA._id, username: 'admin_a', passwordHash: pwd, role: 'admin', status: 'active', profile: { fullName: 'Admin Trường A' } }),
      User.create({ tenantId: tenantA._id, username: 'hr_a', passwordHash: pwd, role: 'hr', status: 'active', profile: { fullName: 'Trưởng Nhân sự Thảo' } }),
      User.create({ tenantId: tenantA._id, username: 'ht_a', passwordHash: pwd, role: 'principal', status: 'active', profile: { fullName: 'Hiệu trưởng Minh' } }),
      User.create({
        tenantId: tenantA._id,
        username: 'tpt_a',
        passwordHash: pwd,
        role: 'teacher',
        status: 'active',
        employeeInfo: { position: 'general_supervisor' },
        profile: { fullName: 'Tổng phụ trách Hương' }
      }),
      User.create({ tenantId: tenantA._id, username: 'gvcn_choi', passwordHash: pwd, role: 'teacher', status: 'active', profile: { fullName: 'Cô Lan Chủ nhiệm' } }),
      User.create({ tenantId: tenantA._id, username: 'gvphu_choi', passwordHash: pwd, role: 'teacher', status: 'active', profile: { fullName: 'Cô Mai Phụ lớp' } }),
      User.create({ tenantId: tenantA._id, username: 'gvphu_la', passwordHash: pwd, role: 'teacher', status: 'active', profile: { fullName: 'Cô Ngọc Phụ lớp Lá' } }),
      User.create({ tenantId: tenantA._id, username: 'ph_be_an', passwordHash: pwd, role: 'parent', status: 'active', profile: { fullName: 'Mẹ Bé An', phone: '0909111222' } }),
      User.create({ tenantId: tenantB._id, username: 'hr_b', passwordHash: pwd, role: 'hr', status: 'active', profile: { fullName: 'HR Trường B' } })
    ]);

    [empSupervisorA, empLeadA, empCoSupportA, empOtherSupportA] = await Promise.all([
      Employee.create({ tenantId: tenantA._id, userId: supervisorA._id, employeeCode: 'TPT01', fullName: 'Tổng phụ trách Hương', position: 'general_supervisor', payrollRole: 'teacher', status: 'active' }),
      Employee.create({ tenantId: tenantA._id, userId: leadTeacherA._id, employeeCode: 'GV01', fullName: 'Cô Lan Chủ nhiệm', position: 'teacher', payrollRole: 'teacher', status: 'active' }),
      Employee.create({ tenantId: tenantA._id, userId: coSupportTeacherA._id, employeeCode: 'GV02', fullName: 'Cô Mai Phụ lớp', position: 'assistant_teacher', payrollRole: 'teacher', status: 'active' }),
      Employee.create({ tenantId: tenantA._id, userId: otherClassSupportTeacherA._id, employeeCode: 'GV03', fullName: 'Cô Ngọc Phụ lớp Lá', position: 'assistant_teacher', payrollRole: 'teacher', status: 'active' })
    ]);

    classChoiA1 = await Classroom.create({
      tenantId: tenantA._id,
      name: 'Chồi A1',
      ageGroup: '4-5',
      schoolYear: '2026-2027',
      requiredTeachers: 2,
      teachingWeekdays: [1, 2, 3, 4, 5],
      homeroomTeacherId: leadTeacherA._id,
      teachers: [
        { teacherId: leadTeacherA._id, teacherName: 'Cô Lan Chủ nhiệm', role: 'homeroom' },
        { teacherId: coSupportTeacherA._id, teacherName: 'Cô Mai Phụ lớp', role: 'support' }
      ],
      statistics: { currentStudents: 1, male: 0, female: 1 }
    });

    classLaA2 = await Classroom.create({
      tenantId: tenantA._id,
      name: 'Lá A2',
      ageGroup: '5-6',
      schoolYear: '2026-2027',
      requiredTeachers: 1,
      teachingWeekdays: [1, 2, 3, 4, 5],
      homeroomTeacherId: null,
      teachers: [
        { teacherId: otherClassSupportTeacherA._id, teacherName: 'Cô Ngọc Phụ lớp Lá', role: 'support' }
      ],
      statistics: { currentStudents: 0, male: 0, female: 0 }
    });

    classEmptyCriticalA3 = await Classroom.create({
      tenantId: tenantA._id,
      name: 'Mầm A3',
      ageGroup: '3-4',
      schoolYear: '2026-2027',
      requiredTeachers: 1,
      teachingWeekdays: [1, 2, 3, 4, 5],
      homeroomTeacherId: new mongoose.Types.ObjectId(), // Tham chiếu mồ côi giả lập dữ liệu lỗi
      teachers: [],
      statistics: { currentStudents: 0, male: 0, female: 0 } // Thống kê cũ bị lệch so với học sinh thực tế
    });

    student1 = await Student.create({
      tenantId: tenantA._id,
      studentCode: 'HS-A-001',
      fullName: 'Bé Nguyễn Bình An',
      birthDate: new Date('2022-05-10'),
      gender: 'female',
      classroomId: classChoiA1._id,
      className: classChoiA1.name,
      status: 'enrolled',
      parents: [{ userId: parentA._id, fullName: 'Mẹ Bé An', phone: '0909111222', relationship: 'mother', isPrimary: true }]
    });

    const studentInCriticalClass = await Student.create({
      tenantId: tenantA._id,
      studentCode: 'HS-A-002',
      fullName: 'Bé Trần Minh Khôi',
      birthDate: new Date('2023-02-15'),
      gender: 'male',
      classroomId: classEmptyCriticalA3._id,
      className: classEmptyCriticalA3.name,
      status: 'enrolled'
    });

    await Student.create({
      tenantId: tenantA._id,
      studentCode: 'HS-A-003',
      fullName: 'Bé Lê Bảo Châu',
      birthDate: new Date('2021-04-20'),
      gender: 'female',
      classroomId: classLaA2._id,
      className: classLaA2.name,
      status: 'enrolled'
    });

    parentA.parentInfo = { studentIds: [student1._id, studentInCriticalClass._id] };
    await parentA.save();

    tokenAdminA = generateSchoolUserToken(adminA, tenantA);
    tokenHrA = generateSchoolUserToken(hrA, tenantA);
    tokenPrincipalA = generateSchoolUserToken(principalA, tenantA);
    tokenSupervisorA = generateSchoolUserToken(supervisorA, tenantA);
    tokenLeadA = generateSchoolUserToken(leadTeacherA, tenantA);
    tokenOtherSupportA = generateSchoolUserToken(otherClassSupportTeacherA, tenantA);
    tokenParentA = generateSchoolUserToken(parentA, tenantA);
  });

  test('1. Khi Giáo viên nghỉ phép & được duyệt: tự động cảnh báo tới HR, Tổng phụ trách, Hiệu trưởng và Giáo viên phụ cùng lớp (cô lập tuyệt đối giữa các trường)', async () => {
    // Bước 1: Cô Lan (GVCN lớp Chồi A1) nộp đơn xin nghỉ phép ngày Thứ Năm 2026-12-17
    const leaveRes = await request(app)
      .post('/api/hr/leave-requests')
      .set('Authorization', `Bearer ${tokenLeadA}`)
      .send({
        employeeId: empLeadA._id.toString(),
        leaveType: 'sick',
        startDate: '2026-12-17',
        endDate: '2026-12-17',
        reason: 'Bị sốt viêm họng cần nghỉ khám bệnh'
      })
      .expect(201);

    const leaveId = leaveRes.body.data._id;

    // Kiểm tra thông báo ngay khi xin nghỉ: HR, Tổng phụ trách, Hiệu trưởng & GV phụ cùng lớp đều nhận cảnh báo có tên lớp "Chồi A1"
    const reqNotifs = await Notification.find({ tenantId: tenantA._id }).lean();
    const reqRecipientIds = new Set(reqNotifs.map((n) => String(n.recipientId)));
    expect(reqRecipientIds.has(String(hrA._id))).toBe(true);
    expect(reqRecipientIds.has(String(supervisorA._id))).toBe(true);
    expect(reqRecipientIds.has(String(principalA._id))).toBe(true);
    expect(reqRecipientIds.has(String(coSupportTeacherA._id))).toBe(true);
    // HR trường B tuyệt đối không nhận bất kỳ thông báo nào
    expect(await Notification.countDocuments({ recipientId: hrB._id })).toBe(0);

    // Bước 2: Hiệu trưởng duyệt đơn nghỉ phép -> Cảnh báo duyệt nghỉ gửi tiếp cho HR, Tổng phụ trách và Cô Mai (GV phụ lớp Chồi A1)
    await Notification.deleteMany({});
    await request(app)
      .patch(`/api/hr/leave-requests/${leaveId}/review`)
      .set('Authorization', `Bearer ${tokenPrincipalA}`)
      .send({ approved: true })
      .expect(200);

    const approvedNotifs = await Notification.find({ tenantId: tenantA._id }).lean();
    const hrNotif = approvedNotifs.find((n) => String(n.recipientId) === String(hrA._id));
    const supNotif = approvedNotifs.find((n) => String(n.recipientId) === String(supervisorA._id));
    const coNotif = approvedNotifs.find((n) => String(n.recipientId) === String(coSupportTeacherA._id));

    expect(hrNotif).toBeTruthy();
    expect(hrNotif.message).toContain('Chồi A1');
    expect(supNotif).toBeTruthy();
    expect(supNotif.message).toContain('Chồi A1');
    expect(coNotif).toBeTruthy();
    expect(coNotif.message).toContain('Chồi A1');

    // Bước 3: HR phân công Cô Ngọc (đang là GV phụ lớp Lá A2) sang dạy thay hỗ trợ lớp Chồi A1 trong ngày 2026-12-17
    const repRes = await request(app)
      .post('/api/hr/staffing/replacements')
      .set('Authorization', `Bearer ${tokenHrA}`)
      .send({
        date: '2026-12-17',
        kind: 'classroom',
        classroomId: classChoiA1._id.toString(),
        absentEmployeeId: empLeadA._id.toString(),
        replacementEmployeeId: empOtherSupportA._id.toString(),
        note: 'Hỗ trợ đứng lớp Chồi A1 cùng cô Mai'
      })
      .expect(201);

    expect(repRes.body.data.classroomId).toBe(String(classChoiA1._id));
  });

  test('2. Khi Giáo viên Chủ nhiệm nghỉ việc (resigned): chụp lớp bị ảnh hưởng trước khi gỡ và bắn cảnh báo khẩn cho HR, Tổng phụ trách & GV phụ lớp', async () => {
    await request(app)
      .put(`/api/hr/employees/${empLeadA._id}`)
      .set('Authorization', `Bearer ${tokenHrA}`)
      .send({
        status: 'resigned',
        promotionNote: 'Nghỉ việc theo nguyện vọng cá nhân'
      })
      .expect(200);

    // Chờ nhịp microtask gửi thông báo bất đồng bộ sau transaction
    await new Promise((resolve) => setTimeout(resolve, 120));

    const updatedClass = await Classroom.findById(classChoiA1._id).lean();
    expect(updatedClass.homeroomTeacherId).toBeNull();
    // Cô Mai (GV phụ lớp) vẫn được giữ nguyên để lớp không đứt gãy vận hành
    expect(updatedClass.teachers).toHaveLength(1);
    expect(String(updatedClass.teachers[0].teacherId)).toBe(String(coSupportTeacherA._id));

    const resignNotifs = await Notification.find({
      tenantId: tenantA._id,
      'metadata.source': 'teacher_continuity_alert'
    }).lean();
    const recipients = new Set(resignNotifs.map((n) => String(n.recipientId)));
    expect(recipients.has(String(supervisorA._id))).toBe(true);
    expect(recipients.has(String(principalA._id))).toBe(true);
    expect(recipients.has(String(coSupportTeacherA._id))).toBe(true);
  });

  test('3. Luồng xử lý khi thiếu dữ liệu & tham chiếu mồ côi: Chẩn đoán đúng, làm sạch tham chiếu lỗi, đồng bộ sĩ số, đôn GV phụ tiếp quản & dự phòng Chat/Đơn nghỉ', async () => {
    // Tổng phụ trách gọi API chẩn đoán dữ liệu liên tục lớp học
    const overviewRes = await request(app)
      .get('/api/teacher-continuity/overview?date=2026-12-17')
      .set('Authorization', `Bearer ${tokenSupervisorA}`)
      .expect(200);

    const report = overviewRes.body.data;
    // Mầm A3 có 1 học sinh nhưng homeroomTeacherId là ID mồ côi -> phải bị phát hiện là unassigned_critical + hasOrphanData
    const mamA3 = report.classrooms.find((c) => c.name === 'Mầm A3');
    expect(mamA3.continuityStatus).toBe('unassigned_critical');
    expect(mamA3.hasOrphanData).toBe(true);
    expect(mamA3.studentCount).toBe(1);

    // Lá A2 khuyết GV Chủ nhiệm nhưng có Cô Ngọc làm GV phụ -> missing_homeroom_covered + gợi ý đôn Cô Ngọc
    const laA2 = report.classrooms.find((c) => c.name === 'Lá A2');
    expect(laA2.continuityStatus).toBe('missing_homeroom_covered');
    expect(laA2.promotableSupportTeachers[0].name).toBe('Cô Ngọc Phụ lớp Lá');

    // Phụ huynh có con học ở lớp Mầm A3 (đang trống GV) mở danh bạ Tin nhắn không bị lỗi mà nhận hướng dẫn dự phòng rõ ràng
    const chatContactsRes = await request(app)
      .get('/api/chat/contacts')
      .set('Authorization', `Bearer ${tokenParentA}`)
      .expect(200);
    expect(chatContactsRes.body.meta.unlinkedStudentsCount).toBe(1);
    expect(chatContactsRes.body.meta.missingTeacherClassrooms).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          className: 'Mầm A3',
          studentName: 'Bé Trần Minh Khôi'
        })
      ])
    );

    // Phụ huynh gửi đơn xin nghỉ cho bé ở lớp Mầm A3 (trống toàn bộ GV) -> Tổng phụ trách vẫn nhận được thông báo để xử lý thay!
    await Notification.deleteMany({});
    const nextWorkDate = (() => {
      const d = new Date();
      d.setDate(d.getDate() + 2);
      if (d.getDay() === 0) d.setDate(d.getDate() + 1);
      return d.toISOString().slice(0, 10);
    })();
    const studentCritical = await Student.findOne({ tenantId: tenantA._id, studentCode: 'HS-A-002' }).lean();
    await request(app)
      .post('/api/attendance/leave-requests')
      .set('Authorization', `Bearer ${tokenParentA}`)
      .send({
        studentId: studentCritical._id.toString(),
        startDate: nextWorkDate,
        endDate: nextWorkDate,
        reason: 'Gia đình đưa bé đi tiêm chủng định kỳ'
      })
      .expect(201);

    const supLeaveNotif = await Notification.findOne({
      tenantId: tenantA._id,
      recipientId: supervisorA._id,
      type: 'leave_request'
    }).lean();
    expect(supLeaveNotif).toBeTruthy();

    // Thực thi Đồng bộ làm sạch tham chiếu mồ côi & tự động đôn GV phụ tiếp quản Chủ nhiệm cho các lớp khuyết GVCN
    const reconcileRes = await request(app)
      .post('/api/teacher-continuity/reconcile')
      .set('Authorization', `Bearer ${tokenSupervisorA}`)
      .send({ autoPromoteSupport: true })
      .expect(200);

    expect(reconcileRes.body.data.promotedCount).toBe(1);
    expect(reconcileRes.body.data.reconciledCount).toBeGreaterThanOrEqual(2);

    // Kiểm tra DB sau khi reconcile:
    // 1. Mầm A3 đã được gỡ sạch homeroomTeacherId mồ côi và đồng bộ lại currentStudents = 1
    const fixedMamA3 = await Classroom.findById(classEmptyCriticalA3._id).lean();
    expect(fixedMamA3.homeroomTeacherId).toBeNull();
    expect(fixedMamA3.statistics.currentStudents).toBe(1);

    // 2. Lá A2 đã được đôn Cô Ngọc từ GV phụ lên làm GV Chủ nhiệm hợp lệ
    const fixedLaA2 = await Classroom.findById(classLaA2._id).lean();
    expect(String(fixedLaA2.homeroomTeacherId)).toBe(String(otherClassSupportTeacherA._id));
    expect(fixedLaA2.teachers[0].role).toBe('homeroom');
  });
});
