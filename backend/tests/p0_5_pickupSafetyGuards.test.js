'use strict';

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
process.env.SAAS_MODE = 'phase1e';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const request = require('supertest');
const assembleSaasApp = require('../src/saas/assembleSaasApp');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const AuditLog = require('../src/models/zone1_system/AuditLog');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const StudentAttendance = require('../src/models/zone3_school/StudentAttendance');
const PickupRecord = require('../src/models/zone3_school/PickupRecord');
const StudentGateEvent = require('../src/models/zone3_school/StudentGateEvent');
const { DEFAULT_SCHOOL_TIMEZONE, getWorkDate, getWorkDateRange } = require('../src/utils/dateHelpers');

describe('[P0-5] Pickup Safety Guards: Waiting Count, Unmarked Checkout Block & Ad-hoc Picker Audit', () => {
  let mongo;
  let app;
  let tenant;
  let teacher;
  let parent;
  let classroom;
  let studentUnmarked;
  let studentPresent;
  let todayKey;

  const authHeader = (u) => ({ Authorization: `Bearer ${generateSchoolUserToken(u, tenant)}` });

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongo) await mongo.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      Tenant.deleteMany({}),
      User.deleteMany({}),
      AuditLog.deleteMany({}),
      Classroom.deleteMany({}),
      Student.deleteMany({}),
      StudentAttendance.deleteMany({}),
      PickupRecord.deleteMany({}),
      StudentGateEvent.deleteMany({})
    ]);

    todayKey = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
    tenant = await Tenant.create({
      name: 'Trường Mầm non P0-5',
      code: 'P05SCH',
      status: 'active',
      subscriptionStatus: 'active',
      enabledModules: ['attendance', 'pickups', 'students', 'classrooms']
    });

    teacher = await User.create({
      tenantId: tenant._id,
      username: 'gv.p05',
      passwordHash: 'hashed',
      role: 'teacher',
      status: 'active',
      profile: { fullName: 'Cô Giáo Chủ Nhiệm P05' }
    });

    parent = await User.create({
      tenantId: tenant._id,
      username: 'ph.p05',
      passwordHash: 'hashed',
      role: 'parent',
      status: 'active',
      profile: { fullName: 'Mẹ Bé Unmarked' }
    });

    classroom = await Classroom.create({
      tenantId: tenant._id,
      name: 'LP1A',
      academicYear: '2026-2027',
      ageGroup: '3-4',
      status: 'active',
      homeroomTeacherId: teacher._id,
      teachers: [{ teacherId: teacher._id, teacherName: 'Cô Giáo Chủ Nhiệm P05', role: 'homeroom' }]
    });

    studentUnmarked = await Student.create({
      tenantId: tenant._id,
      classroomId: classroom._id,
      className: classroom.name,
      currentClassName: classroom.name,
      studentCode: '26270501',
      fullName: 'Bé Chưa Điểm Danh Sáng',
      birthDate: new Date('2022-05-01'),
      gender: 'female',
      status: 'enrolled',
      parents: [{ fullName: 'Mẹ Bé Unmarked', phone: '0912345678', relationship: 'mother' }]
    });

    studentPresent = await Student.create({
      tenantId: tenant._id,
      classroomId: classroom._id,
      className: classroom.name,
      currentClassName: classroom.name,
      studentCode: '26270502',
      fullName: 'Bé Đã Có Mặt Sáng',
      birthDate: new Date('2022-06-10'),
      gender: 'male',
      status: 'enrolled',
      parents: [{ fullName: 'Bố Bé Present', phone: '0987654321', relationship: 'father' }]
    });

    parent.parentInfo = { studentIds: [studentUnmarked._id] };
    await parent.save();
  });

  test('1. "Chờ đón" (waitingCount) is 0 when presentCount is 0, and counts ONLY present & undeparted students', async () => {
    // Chưa học sinh nào điểm danh -> presentCount = 0, waitingCount PHẢI bằng 0 (không được bằng 2)
    const initialRes = await request(app)
      .get(`/api/pickups/class-roster/${classroom._id}`)
      .query({ pickupDate: todayKey })
      .set(authHeader(teacher));

    expect(initialRes.status).toBe(200);
    expect(initialRes.body.data.summary).toMatchObject({
      totalStudents: 2,
      presentCount: 0,
      departedCount: 0,
      waitingCount: 0,
      unmarkedCount: 2
    });

    // Khi 1 trẻ điểm danh có mặt -> waitingCount = 1
    const { start } = getWorkDateRange(todayKey, DEFAULT_SCHOOL_TIMEZONE);
    await StudentAttendance.create({
      tenantId: tenant._id,
      studentId: studentPresent._id,
      studentName: studentPresent.fullName,
      classroomId: classroom._id,
      className: classroom.name,
      attendDate: start,
      attendanceDateKey: todayKey,
      status: 'present',
      checkInTime: new Date(),
      recordedBy: teacher._id
    });

    const afterMarkRes = await request(app)
      .get(`/api/pickups/class-roster/${classroom._id}`)
      .query({ pickupDate: todayKey })
      .set(authHeader(teacher));

    expect(afterMarkRes.status).toBe(200);
    expect(afterMarkRes.body.data.summary).toMatchObject({
      totalStudents: 2,
      presentCount: 1,
      departedCount: 0,
      waitingCount: 1,
      unmarkedCount: 1
    });
  });

  test('2. API blocks direct handover AND scheduled pickup confirm with 409 when child has no morning attendance, and allows ONLY with supplementary reason + audit log', async () => {
    // 2a. Bấm trả trẻ trực tiếp khi chưa điểm danh -> 409
    const blockedDirect = await request(app)
      .post('/api/pickups/direct-handover')
      .set(authHeader(teacher))
      .send({
        studentId: String(studentUnmarked._id),
        pickupDate: todayKey,
        pickerFullName: 'Mẹ Bé Unmarked',
        pickerRelationship: 'Mẹ'
      });

    expect(blockedDirect.status).toBe(409);
    expect(blockedDirect.body.message).toMatch(/chưa được điểm danh/i);

    // 2b. Phụ huynh đặt lịch đón trước, nhưng sáng chưa điểm danh -> xác nhận bàn giao cũng bị chặn 409
    const createdSchedule = await request(app)
      .post('/api/pickups')
      .set(authHeader(parent))
      .send({
        studentId: String(studentUnmarked._id),
        pickupDate: todayKey,
        pickerId: 'parent:0',
        expectedPickupTime: '16:30'
      });
    expect(createdSchedule.status).toBe(201);

    const blockedConfirm = await request(app)
      .patch(`/api/pickups/${createdSchedule.body.data._id}/confirm`)
      .set(authHeader(teacher))
      .send({ confirmationNote: 'Trả trẻ buổi chiều' });

    expect(blockedConfirm.status).toBe(409);
    expect(blockedConfirm.body.message).toMatch(/chưa được điểm danh/i);

    // 2c. Cung cấp supplementaryAttendance kèm lý do hợp lệ -> cho phép trả trẻ và ghi AuditLog
    const allowedWithReason = await request(app)
      .post('/api/pickups/direct-handover')
      .set(authHeader(teacher))
      .send({
        studentId: String(studentUnmarked._id),
        pickupDate: todayKey,
        pickerFullName: 'Mẹ Bé Unmarked',
        pickerRelationship: 'Mẹ',
        supplementaryAttendance: {
          confirmed: true,
          status: 'late',
          checkInTime: '08:20',
          reason: 'Mẹ đưa bé đến lớp lúc 08:20 sau khi cô điểm danh đầu giờ'
        }
      });

    expect(allowedWithReason.status).toBe(201);

    const supAudit = await AuditLog.findOne({
      tenantId: tenant._id,
      action: 'SUPPLEMENTARY_MORNING_CHECKIN_ON_PICKUP',
      targetId: studentUnmarked._id
    }).lean();
    expect(supAudit).toBeTruthy();
    expect(supAudit.reason).toMatch(/08:20/);
  });

  test('3. "Nhập người đón khác" requires fullName, valid VN phone, parent verification, and writes AuditLog', async () => {
    const { start } = getWorkDateRange(todayKey, DEFAULT_SCHOOL_TIMEZONE);
    await StudentAttendance.create({
      tenantId: tenant._id,
      studentId: studentPresent._id,
      studentName: studentPresent.fullName,
      classroomId: classroom._id,
      className: classroom.name,
      attendDate: start,
      attendanceDateKey: todayKey,
      status: 'present',
      checkInTime: new Date(),
      recordedBy: teacher._id
    });

    // Thiếu SĐT người đón khác -> 422
    const missingPhone = await request(app)
      .post('/api/pickups/direct-handover')
      .set(authHeader(teacher))
      .send({
        studentId: String(studentPresent._id),
        pickupDate: todayKey,
        isAdHocPicker: true,
        pickerKey: '__CUSTOM__',
        pickerFullName: 'Chú Nguyễn Văn Hải',
        pickerRelationship: 'Chú ruột',
        parentVerified: true,
        parentVerificationMethod: 'phone_call',
        parentVerificationNote: 'Đã gọi Bố bé xác nhận'
      });
    expect(missingPhone.status).toBe(422);
    expect(missingPhone.body.message).toMatch(/số điện thoại/i);

    // Có SĐT hợp lệ nhưng chưa tích xác thực Phụ huynh -> 422
    const missingParentVerify = await request(app)
      .post('/api/pickups/direct-handover')
      .set(authHeader(teacher))
      .send({
        studentId: String(studentPresent._id),
        pickupDate: todayKey,
        isAdHocPicker: true,
        pickerKey: '__CUSTOM__',
        pickerFullName: 'Chú Nguyễn Văn Hải',
        pickerPhone: '0934567890',
        pickerRelationship: 'Chú ruột',
        parentVerified: false,
        parentVerificationNote: 'Chưa gọi'
      });
    expect(missingParentVerify.status).toBe(422);
    expect(missingParentVerify.body.message).toMatch(/xác thực với Phụ huynh/i);

    // Đủ họ tên + SĐT VN 10 số + xác thực Phụ huynh -> 201 + ghi AuditLog ADHOC_PICKER_HANDOVER_VERIFIED
    const validAdHoc = await request(app)
      .post('/api/pickups/direct-handover')
      .set(authHeader(teacher))
      .send({
        studentId: String(studentPresent._id),
        pickupDate: todayKey,
        isAdHocPicker: true,
        pickerKey: '__CUSTOM__',
        pickerFullName: 'Chú Nguyễn Văn Hải',
        pickerPhone: '0934567890',
        pickerRelationship: 'Chú ruột',
        parentVerified: true,
        parentVerificationMethod: 'phone_call',
        parentVerificationNote: 'Đã gọi Bố bé (0987654321) xác nhận lúc 16:25'
      });

    expect(validAdHoc.status).toBe(201);
    expect(validAdHoc.body.data.authorizationMethod).toBe('parent_verified_adhoc');

    const adHocAudit = await AuditLog.findOne({
      tenantId: tenant._id,
      action: 'ADHOC_PICKER_HANDOVER_VERIFIED',
      targetId: validAdHoc.body.data._id
    }).lean();
    expect(adHocAudit).toBeTruthy();
    expect(adHocAudit.after.pickerFullName).toBe('Chú Nguyễn Văn Hải');
    expect(adHocAudit.after.pickerPhone).toBe('0934567890');
    expect(adHocAudit.after.verificationMethod).toBe('phone_call');
  });
});
