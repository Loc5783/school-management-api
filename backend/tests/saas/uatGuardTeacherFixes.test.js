'use strict';

/**
 * @fileoverview Bộ kiểm thử tự động UAT cho nhóm nghiệp vụ Bảo vệ & Giáo viên:
 * - [BV-07] Bảo vệ được phép giải tỏa Chế độ Khẩn cấp Toàn trường, bắt buộc lý do >= 5 ký tự & ghi AuditLog.
 * - [GV-12] Truy vấn danh sách phiếu cắt suất sắp tới (chỉ truyền startDate không truyền endDate) & Hủy phiếu cắt suất.
 * - [GV-10] Ghi nhận học sinh đi muộn kèm giờ đến, lý do đi muộn và ghi chú sức khỏe đầu ngày.
 * - [GV-02] Giáo viên chốt chính thức sĩ số báo Bếp buổi sáng (morningReport.status = 'teacher_confirmed').
 * - Kiểm chứng cách ly dữ liệu Multi-Tenant (tenantId) tuyệt đối giữa các trường học.
 */

process.env.JWT_SECRET =
  process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 32
    ? process.env.JWT_SECRET
    : 'uat-guard-teacher-test-secret-key-2026-secure-64-characters-long!';

const mongoose = require('mongoose');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../../src/models/zone1_system/Tenant');
const User = require('../../src/models/zone1_system/User');
const AuditLog = require('../../src/models/zone1_system/AuditLog');
const Notification = require('../../src/models/zone1_system/Notification');
const GuardEmergencyMode = require('../../src/models/zone3_school/GuardEmergencyMode');
const Classroom = require('../../src/models/zone3_school/Classroom');
const Student = require('../../src/models/zone3_school/Student');
const StudentAttendance = require('../../src/models/zone3_school/StudentAttendance');
const ClassMealCancellation = require('../../src/models/zone5_nutrition/ClassMealCancellation');
const guardController = require('../../src/controllers/guardController');
const mealCancellationController = require('../../src/controllers/mealCancellationController');
const { getWorkDate, DEFAULT_SCHOOL_TIMEZONE } = require('../../src/utils/dateHelpers');

jest.setTimeout(30000);

const shiftDateKey = (ymd, deltaDays) => {
  const [y, m, d] = String(ymd).split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return utc.toISOString().slice(0, 10);
};

const createMockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
  return res;
};

describe('UAT Guard & Teacher Fixes (BV-07, GV-02, GV-10, GV-12)', () => {
  let mongoServer;
  let app;
  let prevSaasMode;

  let principalUser;
  let guardUser;
  let teacherUser;
  let otherTeacherUser;
  let class1;
  let class2;
  let student1;
  let student2;

  let guardToken;
  let principalToken;
  let teacherToken;

  const PASSWORD = 'Password@123';

  const loginAs = async (username) => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username, password: PASSWORD });
    expect(res.status).toBe(200);
    return res.body.token;
  };

  beforeAll(async () => {
    prevSaasMode = process.env.SAAS_MODE;
    process.env.SAAS_MODE = 'off';

    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    const createApp = require('../../app');
    app = createApp();

    const passwordHash = await bcrypt.hash(PASSWORD, 10);

    [principalUser, guardUser, teacherUser, otherTeacherUser] = await User.create([
      {
        username: 'ht_uat_school',
        passwordHash,
        role: 'principal',
        status: 'active',
        profile: { fullName: 'Hiệu trưởng Lan Anh' }
      },
      {
        username: 'bv_uat_congchinh',
        passwordHash,
        role: 'guard',
        status: 'active',
        profile: { fullName: 'Bảo vệ Nguyễn Văn Hùng' }
      },
      {
        username: 'gv_uat_mam1',
        passwordHash,
        role: 'teacher',
        status: 'active',
        profile: { fullName: 'Cô giáo Trần Thu Hà' }
      },
      {
        username: 'gv_uat_choi2',
        passwordHash,
        role: 'teacher',
        status: 'active',
        profile: { fullName: 'Cô giáo Lê Minh Tâm' }
      }
    ]);

    [class1, class2] = await Classroom.create([
      {
        name: 'Mầm 1A',
        fullName: 'Lớp Mẫu giáo bé Mầm 1A',
        ageGroup: '3-4',
        maxSize: 30,
        status: 'active',
        homeroomTeacherId: teacherUser._id,
        teachers: [teacherUser._id]
      },
      {
        name: 'Chồi 2A',
        fullName: 'Lớp Mẫu giáo nhỡ Chồi 2A',
        ageGroup: '4-5',
        maxSize: 30,
        status: 'active',
        homeroomTeacherId: otherTeacherUser._id,
        teachers: [otherTeacherUser._id]
      }
    ]);

    [student1, student2] = await Student.create([
      {
        studentCode: 'HS-UAT-001',
        fullName: 'Nguyễn Minh Khôi',
        birthDate: new Date('2022-05-10'),
        gender: 'male',
        classroomId: class1._id,
        className: class1.name,
        status: 'enrolled'
      },
      {
        studentCode: 'HS-UAT-002',
        fullName: 'Phạm Bảo Ngọc',
        birthDate: new Date('2022-08-15'),
        gender: 'female',
        classroomId: class1._id,
        className: class1.name,
        status: 'enrolled'
      }
    ]);

    guardToken = await loginAs('bv_uat_congchinh');
    principalToken = await loginAs('ht_uat_school');
    teacherToken = await loginAs('gv_uat_mam1');
  });

  afterAll(async () => {
    if (prevSaasMode === undefined) {
      delete process.env.SAAS_MODE;
    } else {
      process.env.SAAS_MODE = prevSaasMode;
    }
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  test('1. [BV-07] Bảo vệ kích hoạt và giải tỏa Chế độ Khẩn cấp: chặn lý do < 5 ký tự (422), chặn giáo viên thường (403), tương thích reason/resolutionNote và ghi AuditLog đầy đủ', async () => {
    // Bước 1: Bảo vệ kích hoạt chế độ khẩn cấp
    const activateRes = await request(app)
      .post('/api/guard/emergency-mode')
      .set('Authorization', `Bearer ${guardToken}`)
      .send({
        level: 'lockdown',
        title: 'Phong tỏa cổng kiểm tra an toàn',
        instructions: 'Đóng cổng chính và tạm dừng bàn giao cho tới khi xác nhận an toàn.'
      });
    expect(activateRes.status).toBe(201);
    const emergencyId = activateRes.body.data._id;

    // Bước 2: Giáo viên đứng lớp thông thường không được phép giải tỏa (403)
    const teacherResolveRes = await request(app)
      .patch(`/api/guard/emergency-mode/${emergencyId}/resolve`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ resolutionNote: 'Giáo viên thử tắt báo động khẩn cấp' });
    expect(teacherResolveRes.status).toBe(403);

    // Bước 3: Bảo vệ gửi lý do rỗng hoặc < 5 ký tự -> bị chặn HTTP 422 tiếng Việt rõ ràng
    const emptyNoteRes = await request(app)
      .patch(`/api/guard/emergency-mode/${emergencyId}/resolve`)
      .set('Authorization', `Bearer ${guardToken}`)
      .send({ resolutionNote: '   ' });
    expect(emptyNoteRes.status).toBe(422);
    expect(emptyNoteRes.body.message).toMatch(/5 ký tự/i);

    const shortNoteRes = await request(app)
      .patch(`/api/guard/emergency-mode/${emergencyId}/resolve`)
      .set('Authorization', `Bearer ${guardToken}`)
      .send({ reason: 'OK!' });
    expect(shortNoteRes.status).toBe(422);

    // Bước 4: Bảo vệ nhập biên bản xác nhận an toàn >= 5 ký tự -> Giải tỏa thành công (200)
    const safetyReason = 'Đã kiểm tra toàn bộ cổng chính và khuôn viên trường an toàn tuyệt đối';
    const resolveRes = await request(app)
      .patch(`/api/guard/emergency-mode/${emergencyId}/resolve`)
      .set('Authorization', `Bearer ${guardToken}`)
      .send({ resolutionNote: safetyReason });

    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.success).toBe(true);
    expect(resolveRes.body.data.status).toBe('resolved');
    expect(resolveRes.body.data.resolutionNote).toBe(safetyReason);
    expect(String(resolveRes.body.data.resolvedBy)).toBe(String(guardUser._id));

    // Bước 5: Kiểm chứng AuditLog và thông báo gửi Ban Giám hiệu
    const auditRecord = await AuditLog.findOne({
      targetType: 'GuardEmergencyMode',
      targetId: emergencyId
    }).lean();
    expect(auditRecord).toBeTruthy();
    expect(String(auditRecord.actorId)).toBe(String(guardUser._id));
    expect(auditRecord.actorRole).toBe('guard');
    expect(auditRecord.reason).toBe(safetyReason);
    expect(auditRecord.after?.event).toBe('EMERGENCY_MODE_RESOLVED');

    const managerNotice = await Notification.findOne({
      recipientId: principalUser._id,
      'metadata.emergencyModeId': new mongoose.Types.ObjectId(emergencyId)
    }).lean();
    expect(managerNotice).toBeTruthy();

    // Bước 6: Kiểm chứng tương thích ngược khi client gửi trường `reason` thay cho `resolutionNote`
    const act2 = await request(app)
      .post('/api/guard/emergency-mode')
      .set('Authorization', `Bearer ${principalToken}`)
      .send({
        level: 'fire',
        title: 'Diễn tập PCCC cổng phụ',
        instructions: 'Mở lối thoát hiểm cổng phụ theo phương án diễn tập.'
      });
    expect(act2.status).toBe(201);

    const resolve2 = await request(app)
      .patch(`/api/guard/emergency-mode/${act2.body.data._id}/resolve`)
      .set('Authorization', `Bearer ${guardToken}`)
      .send({ reason: 'Hoàn tất diễn tập PCCC an toàn đúng quy trình' });
    expect(resolve2.status).toBe(200);
    expect(resolve2.body.data.resolutionNote).toBe('Hoàn tất diễn tập PCCC an toàn đúng quy trình');
  });

  test('2. [GV-12] Lịch báo cắt suất của lớp: GET chỉ truyền startDate trả đầy đủ phiếu ngày tới, cách ly quyền lớp và cho phép Hủy phiếu cắt suất', async () => {
    const todayKey = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
    const futureTargetDate = shiftDateKey(todayKey, 2);

    // Bước 1: Giáo viên lớp Mầm 1A tạo phiếu báo cắt suất liên hoan lớp cho ngày tới
    const createRes = await request(app)
      .post('/api/nutrition/meal-cancellations')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({
        classroomId: String(class1._id),
        targetDateKey: futureTargetDate,
        cancelledMeals: ['lunch', 'afternoonSnack'],
        scope: 'entire_class',
        eventType: 'class_party',
        title: 'Liên hoan sinh nhật tháng lớp Mầm 1A',
        reason: 'Lớp đặt tiệc buffet ngọt riêng cho các bé',
        billingPolicy: 'convert_to_party_fund'
      });
    expect(createRes.status).toBe(201);
    const createdSlip = createRes.body.data;
    expect(createdSlip._id).toBeTruthy();
    expect(createdSlip.targetDateKey).toBe(futureTargetDate);

    // Bước 2: Frontend gọi GET /api/nutrition/meal-cancellations?classroomId=...&startDate=<today> (không truyền endDate)
    const listRes = await request(app)
      .get('/api/nutrition/meal-cancellations')
      .set('Authorization', `Bearer ${teacherToken}`)
      .query({
        classroomId: String(class1._id),
        startDate: todayKey
      });
    expect(listRes.status).toBe(200);
    expect(listRes.body.success).toBe(true);
    const foundSlip = (listRes.body.data || []).find((item) => String(item._id) === String(createdSlip._id));
    expect(foundSlip).toBeTruthy();
    expect(foundSlip.title).toBe('Liên hoan sinh nhật tháng lớp Mầm 1A');
    expect(foundSlip.cancelledMeals).toEqual(expect.arrayContaining(['lunch', 'afternoonSnack']));

    // Bước 3: Giáo viên không được xem phiếu cắt suất của lớp khác không phụ trách (403)
    const forbiddenListRes = await request(app)
      .get('/api/nutrition/meal-cancellations')
      .set('Authorization', `Bearer ${teacherToken}`)
      .query({ classroomId: String(class2._id), startDate: todayKey });
    expect(forbiddenListRes.status).toBe(403);

    // Bước 4: Giáo viên bấm "Hủy phiếu cắt suất" -> trạng thái chuyển sang cancelled & khôi phục suất Bếp
    const cancelRes = await request(app)
      .delete(`/api/nutrition/meal-cancellations/${createdSlip._id}`)
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.success).toBe(true);
    expect(cancelRes.body.data.status).toBe('cancelled');
    expect(cancelRes.body.message).toMatch(/hủy phiếu báo cắt suất/i);

    const dbSlip = await ClassMealCancellation.findById(createdSlip._id).lean();
    expect(dbSlip.status).toBe('cancelled');
  });

  test('3. [GV-10 & GV-02] Điểm danh học sinh đi muộn kèm ghi chú lý do / chip sức khỏe đầu ngày và Giáo viên chốt chính thức báo Bếp', async () => {
    const todayKey = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
    const lateNote = 'Đón muộn / Đi tiêm về muộn; Hơi sổ mũi; Nhờ cô theo dõi ăn/ngủ';

    // Bước 1: Điểm danh 1 bé Có mặt đúng giờ và 1 bé Đi muộn kèm ghi chú đi muộn & chip sức khỏe
    const bulkAttRes = await request(app)
      .post('/api/attendance/bulk')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({
        classroomId: String(class1._id),
        attendDate: todayKey,
        upsertExisting: true,
        records: [
          {
            studentId: String(student1._id),
            status: 'present',
            note: 'Bình thường'
          },
          {
            studentId: String(student2._id),
            status: 'late',
            note: lateNote
          }
        ]
      });
    expect([200, 201]).toContain(bulkAttRes.status);

    const lateRecord = await StudentAttendance.findOne({
      studentId: student2._id,
      classroomId: class1._id
    }).lean();
    expect(lateRecord).toBeTruthy();
    expect(lateRecord.status).toBe('late');
    expect(lateRecord.note).toBe(lateNote);

    // Bước 2: Cập nhật giờ đến muộn (08:25) & bổ sung ghi chú đi muộn
    const customCheckInIso = new Date(`${todayKey}T08:25:00+07:00`).toISOString();
    const updateNoteRes = await request(app)
      .put(`/api/attendance/${lateRecord._id}`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({
        checkInTime: customCheckInIso,
        note: `${lateNote}; Đã uống sữa sáng ở nhà`
      });
    expect(updateNoteRes.status).toBe(200);
    expect(updateNoteRes.body.data.note).toContain('Đón muộn / Đi tiêm về muộn');
    expect(updateNoteRes.body.data.note).toContain('Đã uống sữa sáng ở nhà');

    // Bước 3: Giáo viên bấm Chốt sĩ số báo Bếp sáng nay -> trạng thái morningReport.status = 'teacher_confirmed' (GV-02)
    const reportKitchenRes = await request(app)
      .post(`/api/nutrition/servings/operations/${class1._id}/report-morning`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ date: todayKey });
    expect(reportKitchenRes.status).toBe(200);
    expect(reportKitchenRes.body.success).toBe(true);
    expect(reportKitchenRes.body.classPlan).toBeTruthy();
    expect(reportKitchenRes.body.classPlan.morningReport?.status).toBe('teacher_confirmed');
    expect(reportKitchenRes.body.classPlan.recommendedServings).toBe(2);
  });

  test('4. [SaaS Multi-Tenant] Cách ly tuyệt đối tenantId khi Bảo vệ giải tỏa khẩn cấp và khi truy vấn/hủy phiếu cắt suất ăn', async () => {
    const prevMode = process.env.SAAS_MODE;
    process.env.SAAS_MODE = 'phase1e';
    try {
      const [tenantA, tenantB] = await Tenant.create([
        { name: 'Trường SaaS A', code: 'SAAS-A-UAT', status: 'active' },
        { name: 'Trường SaaS B', code: 'SAAS-B-UAT', status: 'active' }
      ]);

      const emergencyA = await GuardEmergencyMode.create({
        tenantId: tenantA._id,
        level: 'security',
        title: 'Khẩn cấp Trường A',
        instructions: 'Khóa cổng Trường A',
        activatedBy: new mongoose.Types.ObjectId(),
        activatedByName: 'Admin Trường A'
      });

      const guardTenantB = {
        _id: new mongoose.Types.ObjectId(),
        tenantId: tenantB._id,
        username: 'bv_saas_b',
        role: 'guard',
        profile: { fullName: 'Bảo vệ Trường B' }
      };

      // Bảo vệ Trường B không thể giải tỏa báo động của Trường A
      const crossRes = createMockRes();
      await guardController.resolveEmergencyMode(
        {
          user: guardTenantB,
          tenantId: tenantB._id,
          tenant: tenantB,
          isSaaSRequest: true,
          params: { id: String(emergencyA._id) },
          body: { resolutionNote: 'Bảo vệ Trường B thử giải tỏa chéo tenant' }
        },
        crossRes
      );
      expect(crossRes.statusCode).toBe(409);

      // Bảo vệ Trường A giải tỏa thành công báo động của chính Trường A và ghi AuditLog đúng tenantId
      const guardTenantA = {
        _id: new mongoose.Types.ObjectId(),
        tenantId: tenantA._id,
        username: 'bv_saas_a',
        role: 'guard',
        profile: { fullName: 'Bảo vệ Trường A' }
      };
      const okRes = createMockRes();
      await guardController.resolveEmergencyMode(
        {
          user: guardTenantA,
          tenantId: tenantA._id,
          tenant: tenantA,
          isSaaSRequest: true,
          params: { id: String(emergencyA._id) },
          body: { resolutionNote: 'Bảo vệ Trường A xác nhận cổng đã an toàn' }
        },
        okRes
      );
      expect(okRes.statusCode).toBe(200);
      const tenantAudit = await AuditLog.findOne({
        tenantId: tenantA._id,
        targetId: emergencyA._id
      }).lean();
      expect(tenantAudit).toBeTruthy();
      expect(tenantAudit.actorRole).toBe('guard');

      // Kiểm chứng getClassMealCancellations lọc chuẩn theo tenantId + startDate
      const todayKey = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
      const nextWeekKey = shiftDateKey(todayKey, 5);
      const classTenantA = new mongoose.Types.ObjectId();
      const slipTenantA = await ClassMealCancellation.create({
        tenantId: tenantA._id,
        cancellationCode: `CMC-SAAS-A-${Date.now()}`,
        classroomId: classTenantA,
        className: 'Lớp Lá A',
        targetDate: new Date(`${nextWeekKey}T00:00:00.000Z`),
        targetDateKey: nextWeekKey,
        cancelledMeals: ['lunch'],
        scope: 'entire_class',
        eventType: 'field_trip',
        title: 'Dã ngoại Trường A',
        status: 'approved',
        createdBy: guardTenantA._id,
        createdByName: 'Cô giáo A'
      });

      const listTenantBRes = createMockRes();
      await mealCancellationController.getClassMealCancellations(
        {
          user: { _id: new mongoose.Types.ObjectId(), tenantId: tenantB._id, role: 'principal' },
          tenantId: tenantB._id,
          tenant: tenantB,
          isSaaSRequest: true,
          query: { classroomId: String(classTenantA), startDate: todayKey }
        },
        listTenantBRes
      );
      expect(listTenantBRes.statusCode).toBe(200);
      expect(listTenantBRes.body.data).toHaveLength(0);

      const listTenantARes = createMockRes();
      await mealCancellationController.getClassMealCancellations(
        {
          user: { _id: new mongoose.Types.ObjectId(), tenantId: tenantA._id, role: 'principal' },
          tenantId: tenantA._id,
          tenant: tenantA,
          isSaaSRequest: true,
          query: { classroomId: String(classTenantA), startDate: todayKey }
        },
        listTenantARes
      );
      expect(listTenantARes.statusCode).toBe(200);
      expect(listTenantARes.body.data.map((d) => String(d._id))).toContain(String(slipTenantA._id));
    } finally {
      process.env.SAAS_MODE = prevMode;
    }
  });
});
