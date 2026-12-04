const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const createSaasApp = require('../../src/saas/assembleSaasApp');
const { ensureMultiTenantIndexes } = require('../../src/services/multiTenantIndexService');
const { generateSchoolUserToken } = require('../../src/saas/utils/saasJwt');

const Tenant = require('../../src/models/zone1_system/Tenant');
const User = require('../../src/models/zone1_system/User');
const Notification = require('../../src/models/zone1_system/Notification');
const Classroom = require('../../src/models/zone3_school/Classroom');
const Student = require('../../src/models/zone3_school/Student');
const StudentAttendance = require('../../src/models/zone3_school/StudentAttendance');
const FeeSchedule = require('../../src/models/zone4_finance/FeeSchedule');
const TuitionFee = require('../../src/models/zone4_finance/TuitionFee');

describe('Tuition Billing Period, Smart Notifications & Cross-Role Sync E2E Suite', () => {
  let replSet;
  let app;

  let tenantA;
  let adminA;
  let principalA;
  let accountantA;
  let teacherA;
  let parent1;
  let parent2;

  let classNursery;
  let classKinder;
  let studentNursery;
  let studentKinder1;
  let studentKinderMidMonth;

  let tokenAdmin;
  let tokenPrincipal;
  let tokenAccountant;
  let tokenParent1;
  let tokenParent2;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'test-secret-billing-suite-2026-secure-min-32-chars';
    process.env.SAAS_MODE = 'phase1e';

    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' }
    });
    await mongoose.connect(replSet.getUri());
    await ensureMultiTenantIndexes();

    app = createSaasApp({ saasMode: 'phase1e' });

    tenantA = await Tenant.create({
      name: 'Trường Mầm non Hoa Nắng Billing Test',
      code: 'HN-BILL',
      status: 'active',
      subscriptionPlan: 'enterprise'
    });

    adminA = await User.create({
      tenantId: tenantA._id,
      username: 'admin_bill',
      email: 'admin@bill.vn',
      passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
      role: 'admin',
      status: 'active',
      profile: { fullName: 'Quản trị Hệ thống' }
    });
    principalA = await User.create({
      tenantId: tenantA._id,
      username: 'principal_bill',
      email: 'principal@bill.vn',
      passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
      role: 'principal',
      status: 'active',
      profile: { fullName: 'Cô Hiệu Trưởng' }
    });
    accountantA = await User.create({
      tenantId: tenantA._id,
      username: 'accountant_bill',
      email: 'accountant@bill.vn',
      passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
      role: 'accountant',
      status: 'active',
      profile: { fullName: 'Cô Kế Toán Viên' }
    });
    teacherA = await User.create({
      tenantId: tenantA._id,
      username: 'teacher_bill',
      email: 'teacher@bill.vn',
      passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
      role: 'teacher',
      status: 'active',
      profile: { fullName: 'Cô Giáo Chủ Nhiệm' }
    });

    classNursery = await Classroom.create({
      tenantId: tenantA._id,
      name: 'Lớp Nhà Trẻ Búp Sen',
      code: 'NT-BUPSEN',
      ageGroup: '2-3',
      status: 'active',
      statistics: { currentStudents: 1 },
      homeroomTeacherId: teacherA._id,
      teachers: [{ teacherId: teacherA._id, role: 'homeroom' }]
    });
    classKinder = await Classroom.create({
      tenantId: tenantA._id,
      name: 'Lớp Mẫu Giáo Chồi Xanh',
      code: 'MG-CHOIXANH',
      ageGroup: '4-5',
      status: 'active',
      homeroomTeacherId: teacherA._id,
      teachers: [{ teacherId: teacherA._id, role: 'homeroom' }]
    });

    studentNursery = await Student.create({
      tenantId: tenantA._id,
      studentCode: '26270101',
      fullName: 'Bé Trần Gia Hân',
      nickname: 'Bơ',
      classroomId: classNursery._id,
      className: classNursery.name,
      currentClassName: classNursery.name,
      gender: 'female',
      status: 'enrolled',
      birthDate: new Date('2024-03-15')
    });
    studentKinder1 = await Student.create({
      tenantId: tenantA._id,
      studentCode: '26270102',
      fullName: 'Bé Lê Minh Khôi',
      nickname: 'Sóc',
      classroomId: classKinder._id,
      className: classKinder.name,
      currentClassName: classKinder.name,
      gender: 'male',
      status: 'enrolled',
      birthDate: new Date('2021-09-10')
    });

    parent1 = await User.create({
      tenantId: tenantA._id,
      username: 'parent_han',
      email: 'parent.han@bill.vn',
      passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
      role: 'parent',
      status: 'active',
      profile: { fullName: 'Mẹ Bé Bơ' },
      parentInfo: { studentIds: [studentNursery._id] }
    });
    parent2 = await User.create({
      tenantId: tenantA._id,
      username: 'parent_khoi',
      email: 'parent.khoi@bill.vn',
      passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
      role: 'parent',
      status: 'active',
      profile: { fullName: 'Bố Bé Sóc' },
      parentInfo: { studentIds: [studentKinder1._id] }
    });

    tokenAdmin = generateSchoolUserToken(adminA, tenantA);
    tokenPrincipal = generateSchoolUserToken(principalA, tenantA);
    tokenAccountant = generateSchoolUserToken(accountantA, tenantA);
    tokenParent1 = generateSchoolUserToken(parent1, tenantA);
    tokenParent2 = generateSchoolUserToken(parent2, tenantA);
  }, 45000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
  });

  test('1. Accountant lists enrolled students via GET /finance/students (no 403) & sets per-class FeeSchedule', async () => {
    const stuRes = await request(app)
      .get('/api/v1/finance/students')
      .set('Authorization', `Bearer ${tokenAccountant}`);
    expect(stuRes.status).toBe(200);
    expect(stuRes.body.success).toBe(true);
    expect(stuRes.body.data.length).toBe(2);
    expect(stuRes.body.data.some((s) => s.nickname === 'Bơ')).toBe(true);

    // Thiết lập biểu phí riêng cho Lớp Nhà Trẻ kỳ 11-2026 (Học phí 2.000.000 + Tiền ăn 660.000 = 2.660.000)
    const saveSchRes = await request(app)
      .put('/api/v1/finance/fee-schedules')
      .set('Authorization', `Bearer ${tokenAccountant}`)
      .send({
        period: '11-2026',
        classroomId: String(classNursery._id),
        tuitionBase: 2000000,
        mealFee: 660000,
        busFee: 0,
        extraFee: 100000,
        discount: 0,
        dueDate: '2026-11-10',
        note: 'Biểu phí khối Nhà trẻ'
      });
    expect(saveSchRes.status).toBe(200);
    expect(saveSchRes.body.data.totalAmount).toBe(2760000);
  });

  test('2. Attendance absent_permission syncs into Billing Preview + Per-Class Schedule + Polite Parent & Principal Notifications', async () => {
    // Ghi nhận 2 ngày nghỉ có phép trong tháng 10/2026 cho Bé Trần Gia Hân (Đơn giá ăn 660.000 / 22 = 30.000/ngày => trừ 60.000đ)
    await StudentAttendance.create([
      {
        tenantId: tenantA._id,
        studentId: studentNursery._id,
        studentName: studentNursery.fullName,
        classroomId: classNursery._id,
        className: classNursery.name,
        attendDate: new Date('2026-10-14T00:30:00.000Z'),
        attendanceDateKey: '2026-10-14',
        status: 'absent_permission',
        note: 'Nghỉ có phép'
      },
      {
        tenantId: tenantA._id,
        studentId: studentNursery._id,
        studentName: studentNursery.fullName,
        classroomId: classNursery._id,
        className: classNursery.name,
        attendDate: new Date('2026-10-15T00:30:00.000Z'),
        attendanceDateKey: '2026-10-15',
        status: 'absent_permission',
        note: 'Nghỉ có phép'
      }
    ]);

    // Bước 2: Preview toàn trường với useSavedClassSchedules: true (Mẫu giáo dùng mức chuẩn 1.500.000 + 660.000 = 2.160.000; Nhà trẻ tự áp 2.760.000 - 60.000 = 2.700.000)
    const previewRes = await request(app)
      .post('/api/v1/finance/tuition/bulk/preview')
      .set('Authorization', `Bearer ${tokenAccountant}`)
      .send({
        applyToAll: true,
        useSavedClassSchedules: true,
        period: '11-2026',
        tuitionBase: 1500000,
        mealFee: 660000,
        busFee: 0,
        extraFee: 0,
        discount: 0,
        dueDate: '2026-11-10',
        deductPriorMeal: true
      });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.studentCount).toBe(2);
    expect(previewRes.body.data.canCreate).toBe(true);
    const nurseryPreviewRow = previewRes.body.data.studentCredits.find(
      (r) => String(r.studentId) === String(studentNursery._id)
    );
    expect(nurseryPreviewRow.absentDays).toBe(2);
    expect(nurseryPreviewRow.appliedDeduction).toBe(60000);
    expect(nurseryPreviewRow.finalTotal).toBe(2700000);

    // Bước 3: Phát hành chính thức kèm notifyParents: true
    const issueRes = await request(app)
      .post('/api/v1/finance/tuition/bulk')
      .set('Authorization', `Bearer ${tokenAccountant}`)
      .send({
        applyToAll: true,
        useSavedClassSchedules: true,
        notifyParents: true,
        period: '11-2026',
        tuitionBase: 1500000,
        mealFee: 660000,
        busFee: 0,
        extraFee: 0,
        discount: 0,
        dueDate: '2026-11-10',
        deductPriorMeal: true
      });
    expect(issueRes.status).toBe(201);
    expect(issueRes.body.data.length).toBe(2);
    expect(issueRes.body.notificationSummary.notifications).toBe(2);

    // Xác minh Phụ huynh 1 nhận đúng thông báo đầu kỳ dẫn thẳng tới /parent-portal?tab=finance
    const parent1Notifs = await Notification.find({
      tenantId: tenantA._id,
      recipientId: parent1._id
    }).lean();
    expect(parent1Notifs.length).toBe(1);
    expect(parent1Notifs[0].title).toContain('Thông báo học phí kỳ 11-2026');
    expect(parent1Notifs[0].link).toBe('/parent-portal?tab=finance');
    expect(parent1Notifs[0].message).toContain('2.700.000đ');

    // Xác minh Hiệu trưởng cũng nhận được thông báo tổng hợp kỳ thu
    const principalNotifs = await Notification.find({
      tenantId: tenantA._id,
      recipientId: principalA._id
    }).lean();
    expect(principalNotifs.length).toBe(1);
    expect(principalNotifs[0].link).toBe('/finance?period=11-2026');
  });

  test('3. Mid-month new student enrollment bills cleanly via skipExisting: true + Standalone notify-period deduplicates already notified parents', async () => {
    studentKinderMidMonth = await Student.create({
      tenantId: tenantA._id,
      studentCode: '26270103',
      fullName: 'Bé Phạm Minh Châu',
      nickname: 'Mía',
      classroomId: classKinder._id,
      className: classKinder.name,
      currentClassName: classKinder.name,
      gender: 'female',
      status: 'enrolled',
      birthDate: new Date('2021-11-02')
    });

    const parent3 = await User.create({
      tenantId: tenantA._id,
      username: 'parent_chau',
      email: 'parent.chau@bill.vn',
      passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
      role: 'parent',
      status: 'active',
      profile: { fullName: 'Mẹ Bé Mía' },
      parentInfo: { studentIds: [studentKinderMidMonth._id] }
    });

    // Preview cho lớp Mẫu Giáo: phát hiện 1 bé đã có phiếu thu và 1 bé mới (canCreateSupplement: true)
    const previewSupp = await request(app)
      .post('/api/v1/finance/tuition/bulk/preview')
      .set('Authorization', `Bearer ${tokenAccountant}`)
      .send({
        classroomId: String(classKinder._id),
        period: '11-2026',
        tuitionBase: 1500000,
        mealFee: 660000,
        busFee: 0,
        extraFee: 0,
        discount: 0,
        dueDate: '2026-11-15'
      });
    expect(previewSupp.status).toBe(200);
    expect(previewSupp.body.data.existingCount).toBe(1);
    expect(previewSupp.body.data.newStudentsCount).toBe(1);
    expect(previewSupp.body.data.canCreateSupplement).toBe(true);

    // Phát hành với skipExisting: true (chưa bật notifyParents để kiểm tra nút "Gửi thông báo kỳ thu" độc lập)
    const issueSupp = await request(app)
      .post('/api/v1/finance/tuition/bulk')
      .set('Authorization', `Bearer ${tokenAccountant}`)
      .send({
        classroomId: String(classKinder._id),
        skipExisting: true,
        notifyParents: false,
        period: '11-2026',
        tuitionBase: 1500000,
        mealFee: 660000,
        busFee: 0,
        extraFee: 0,
        discount: 0,
        dueDate: '2026-11-15'
      });
    expect(issueSupp.status).toBe(201);
    expect(issueSupp.body.data.length).toBe(1);
    expect(issueSupp.body.skippedExistingCount).toBe(1);

    // Bấm nút "Gửi thông báo kỳ thu" (POST /finance/tuition/notify-period): chỉ gửi cho Mẹ Bé Mía (1 mới, 2 bỏ qua vì đã gửi trước đó)
    const notifyPeriodRes = await request(app)
      .post('/api/v1/finance/tuition/notify-period')
      .set('Authorization', `Bearer ${tokenPrincipal}`)
      .send({ period: '11-2026' });
    expect(notifyPeriodRes.status).toBe(200);
    expect(notifyPeriodRes.body.data.notifications).toBe(1);
    expect(notifyPeriodRes.body.data.skippedAlreadySent).toBe(2);

    const parent3Notifs = await Notification.find({
      tenantId: tenantA._id,
      recipientId: parent3._id
    }).lean();
    expect(parent3Notifs.length).toBe(1);
  });

  test('4. Chronological sort on Parent getTuitionByStudent + Classroom transfer cascades unpaid TuitionFee', async () => {
    // Tạo thêm phiếu thu kỳ 01-2027 cho Bé Trần Gia Hân -> kỳ 01-2027 phải đứng trước 11-2026!
    const janRes = await request(app)
      .post('/api/v1/finance/tuition')
      .set('Authorization', `Bearer ${tokenAccountant}`)
      .send({
        studentId: String(studentNursery._id),
        period: '01-2027',
        tuitionBase: 2000000,
        mealFee: 660000,
        busFee: 0,
        extraFee: 0,
        discount: 0,
        dueDate: '2027-01-10',
        notifyParents: true
      });
    expect(janRes.status).toBe(201);

    const parentListRes = await request(app)
      .get(`/api/v1/finance/tuition/student/${studentNursery._id}`)
      .set('Authorization', `Bearer ${tokenParent1}`);
    expect(parentListRes.status).toBe(200);
    expect(parentListRes.body.data.map((f) => f.period)).toEqual(['01-2027', '11-2026']);

    // Chuyển lớp Bé Trần Gia Hân sang Lớp Mẫu Giáo Chồi Xanh -> các hóa đơn unpaid tự động đồng bộ classroomId & className
    const transferRes = await request(app)
      .post(`/api/v1/students/${studentNursery._id}/transfer`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .set('Idempotency-Key', 'TRANSFER-GIAHAN-001')
      .send({
        toClassroomId: String(classKinder._id),
        reason: 'Bé đủ tuổi lên lớp Mẫu giáo'
      });
    expect(transferRes.status).toBe(200);

    const cascadedInvoices = await TuitionFee.find({
      tenantId: tenantA._id,
      studentId: studentNursery._id,
      status: 'unpaid'
    }).lean();
    expect(cascadedInvoices.length).toBe(2);
    expect(cascadedInvoices.every((inv) => String(inv.classroomId) === String(classKinder._id))).toBe(true);
    expect(cascadedInvoices.every((inv) => inv.className === classKinder.name)).toBe(true);
  });

  test('5. PUT /class-communication/care-reports upserts cleanly (insert + update) in Multi-Tenant SaaS without MongoDB $set/$setOnInsert tenantId conflict', async () => {
    const tokenTeacher = generateSchoolUserToken(teacherA, tenantA);

    // Lần 1: Tạo mới Sổ chăm sóc ngày (upsert insert)
    const createCareRes = await request(app)
      .put('/api/v1/class-communication/care-reports')
      .set('Authorization', `Bearer ${tokenTeacher}`)
      .send({
        classroomId: String(classKinder._id),
        reportDate: '2026-12-03',
        activities: 'Các bé tập vẽ tranh gia đình và vận động ngoài trời.',
        meals: 'Cả lớp ăn hết suất cháo cá hồi bí đỏ.',
        sleep: 'Ngủ trưa sâu giấc từ 11h45 đến 14h00.',
        health: 'Sức khỏe cả lớp ổn định.',
        studentNotes: [
          {
            studentId: String(studentKinder1._id),
            note: 'Bé uống đủ nước ấm, chiều chơi ngoan.'
          }
        ]
      });

    expect(createCareRes.status).toBe(200);
    expect(createCareRes.body.success).toBe(true);
    expect(String(createCareRes.body.data.tenantId)).toBe(String(tenantA._id));

    // Lần 2: Cập nhật lại Sổ chăm sóc cùng ngày (upsert update) -> Không lỗi 500
    const updateCareRes = await request(app)
      .put('/api/v1/class-communication/care-reports')
      .set('Authorization', `Bearer ${tokenTeacher}`)
      .send({
        classroomId: String(classKinder._id),
        reportDate: '2026-12-03',
        activities: 'Cập nhật: Các bé tập vẽ tranh và múa hát chiều.',
        meals: 'Ăn hết suất chính và uống sữa hạt buổi xế.',
        sleep: 'Ngủ ngoan.',
        health: 'Bình thường.'
      });

    expect(updateCareRes.status).toBe(200);
    expect(updateCareRes.body.data.activities).toContain('múa hát chiều');
  });
});

