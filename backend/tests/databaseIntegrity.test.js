/**
 * @fileoverview Kiểm thử tích hợp toàn diện Quan hệ Cơ sở dữ liệu, Multi-Tenant Indexes & An toàn Thêm – Sửa – Xóa (7 Zones).
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';

jest.setTimeout(120000);

const mongoose = require('mongoose');
const request = require('supertest');
const testDbBootstrap = require('../src/saas/testDbBootstrap');
const createSaasApp = require('../src/saas/createSaasApp');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');
const { hashPassword } = require('../src/utils/passwordHash');
const { getWorkDate, addWorkDays } = require('../src/utils/dateHelpers');

// Zone 1 - System
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');

// Zone 2 - HR & Timekeeping
const Employee = require('../src/models/zone2_hr/Employee');
const StaffShift = require('../src/models/zone2_hr/StaffShift');
const OvertimeRequest = require('../src/models/zone2_hr/OvertimeRequest');
const CredentialPolicy = require('../src/models/zone2_hr/CredentialPolicy');
const TimekeepingDevice = require('../src/models/zone2_hr/TimekeepingDevice');
const AttendanceDevicePersonMapping = require('../src/models/zone2_hr/AttendanceDevicePersonMapping');

// Zone 3 - School & Student
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const PickupRecord = require('../src/models/zone3_school/PickupRecord');
const StudentLeaveRequest = require('../src/models/zone3_school/StudentLeaveRequest');

// Zone 4 - Finance
const AccountingPeriod = require('../src/models/zone4_finance/AccountingPeriod');
const DailyCashReconciliation = require('../src/models/zone4_finance/DailyCashReconciliation');
const TuitionFee = require('../src/models/zone4_finance/TuitionFee');
const Payment = require('../src/models/zone4_finance/Payment');
const TuitionRefundRequest = require('../src/models/zone4_finance/TuitionRefundRequest');

// Zone 5 - Nutrition
const IngredientMaster = require('../src/models/zone5_nutrition/IngredientMaster');
const Dish = require('../src/models/zone5_nutrition/Dish');
const Inventory = require('../src/models/zone5_nutrition/Inventory');
const Menu = require('../src/models/zone5_nutrition/Menu');

// Zone 6 - Procurement & Assets
const ItemMaster = require('../src/models/zone6_procurement/ItemMaster');
const ProcurementRequest = require('../src/models/zone6_procurement/ProcurementRequest');
const PurchaseOrder = require('../src/models/zone6_procurement/PurchaseOrder');
const Asset = require('../src/models/zone6_procurement/Asset');

const ALL_MODULES = [
  'students',
  'classrooms',
  'attendance',
  'accounts',
  'hr',
  'timekeeping',
  'finance',
  'reports',
  'nutrition',
  'notifications',
  'chat',
  'pickups',
  'guard',
  'procurement',
  'feedback'
];

describe('Database Referential Integrity, Multi-Tenant Indexes & Safe CRUD Across 7 Zones', () => {
  let bootstrapInstance;
  let app;
  let tenantA;
  let tenantB;
  let adminA;
  let adminB;
  let chefA;
  let tokenAdminA;
  let tokenAdminB;
  let tokenChefA;

  beforeAll(async () => {
    bootstrapInstance = await testDbBootstrap.startTestDb({
      instanceOpts: [{ dbName: 'school_db_integrity_7zones_test' }]
    });

    app = createSaasApp({
      mongoUri: bootstrapInstance.uri,
      connection: bootstrapInstance.connection,
      saasMode: 'phase1e'
    });

    await Promise.all([
      Tenant.syncIndexes(),
      User.syncIndexes(),
      Employee.syncIndexes(),
      OvertimeRequest.syncIndexes(),
      CredentialPolicy.syncIndexes(),
      Classroom.syncIndexes(),
      Student.syncIndexes(),
      AccountingPeriod.syncIndexes(),
      DailyCashReconciliation.syncIndexes(),
      TuitionFee.syncIndexes(),
      Payment.syncIndexes(),
      IngredientMaster.syncIndexes(),
      Dish.syncIndexes(),
      Inventory.syncIndexes(),
      Menu.syncIndexes(),
      ItemMaster.syncIndexes(),
      ProcurementRequest.syncIndexes(),
      PurchaseOrder.syncIndexes(),
      Asset.syncIndexes()
    ]);

    tenantA = await Tenant.create({
      code: 'INTEGRITY-A',
      name: 'Trường Mầm non Sao Mai A',
      status: 'active',
      enabledModules: ALL_MODULES
    });

    tenantB = await Tenant.create({
      code: 'INTEGRITY-B',
      name: 'Trường Mầm non Sao Mai B',
      status: 'active',
      enabledModules: ALL_MODULES
    });

    const pwdHash = await hashPassword('Admin@123456');
    adminA = await User.create({
      tenantId: tenantA._id,
      username: 'admin_a',
      passwordHash: pwdHash,
      role: 'admin',
      status: 'active',
      profile: { fullName: 'Quản trị Trường A' }
    });

    adminB = await User.create({
      tenantId: tenantB._id,
      username: 'admin_b',
      passwordHash: pwdHash,
      role: 'admin',
      status: 'active',
      profile: { fullName: 'Quản trị Trường B' }
    });

    chefA = await User.create({
      tenantId: tenantA._id,
      username: 'chef_a',
      passwordHash: pwdHash,
      role: 'chef',
      status: 'active',
      profile: { fullName: 'Bếp trưởng Trường A' }
    });

    tokenAdminA = generateSchoolUserToken(adminA, tenantA);
    tokenAdminB = generateSchoolUserToken(adminB, tenantB);
    tokenChefA = generateSchoolUserToken(chefA, tenantA);
  });

  afterAll(async () => {
    if (bootstrapInstance) {
      await bootstrapInstance.stop();
    }
  });

  test('1. Multi-tenant compound unique indexes isolate AccountingPeriod, DailyCashReconciliation, Employee(userId:null) & Zone 2 HR tenantId', async () => {
    // 1a. Hai trường khác nhau mở cùng kỳ kế toán 2026-12 không bị đụng E11000
    await AccountingPeriod.create({
      tenantId: tenantA._id,
      month: '2026-12',
      status: 'open',
      snapshot: {},
      sourceHash: 'hash-a-202612'
    });
    await AccountingPeriod.create({
      tenantId: tenantB._id,
      month: '2026-12',
      status: 'open',
      snapshot: {},
      sourceHash: 'hash-b-202612'
    });
    await expect(
      AccountingPeriod.create({
        tenantId: tenantA._id,
        month: '2026-12',
        status: 'open',
        snapshot: {},
        sourceHash: 'hash-a-dup'
      })
    ).rejects.toMatchObject({ code: 11000 });

    // 1b. Hai trường chốt quỹ tiền mặt cùng ngày workDate không bị đụng E11000
    const zeroAmounts = { cashIn: 1000000, cashOut: 0, bankIn: 0, bankOut: 0, walletIn: 0, walletOut: 0 };
    await DailyCashReconciliation.create({
      tenantId: tenantA._id,
      workDate: '2026-12-01',
      actual: zeroAmounts,
      bookSnapshot: zeroAmounts,
      sourceSignature: 'sig-a',
      evidenceReference: 'BB-QUY-A-01',
      recordedBy: adminA._id,
      recordedByName: 'Admin A'
    });
    await DailyCashReconciliation.create({
      tenantId: tenantB._id,
      workDate: '2026-12-01',
      actual: zeroAmounts,
      bookSnapshot: zeroAmounts,
      sourceSignature: 'sig-b',
      evidenceReference: 'BB-QUY-B-01',
      recordedBy: adminB._id,
      recordedByName: 'Admin B'
    });

    // 1c. Nhiều nhân sự chưa cấp tài khoản (userId: null) trong cùng trường không bị lỗi E11000
    const emp1 = await Employee.create({
      tenantId: tenantA._id,
      userId: null,
      employeeCode: '26279001',
      fullName: 'Nhân viên Chưa TK 1',
      position: 'teacher',
      status: 'active'
    });
    const emp2 = await Employee.create({
      tenantId: tenantA._id,
      userId: null,
      employeeCode: '26279002',
      fullName: 'Nhân viên Chưa TK 2',
      position: 'teacher',
      status: 'active'
    });
    expect(emp1._id).toBeDefined();
    expect(emp2._id).toBeDefined();

    // 1d. OvertimeRequest & CredentialPolicy giữ nguyên tenantId (không bị Mongoose strict cắt bỏ)
    const ot = await OvertimeRequest.create({
      tenantId: tenantA._id,
      employeeId: emp1._id,
      userId: adminA._id,
      workDate: '2026-12-01',
      requestedMinutes: 90,
      approvedMinutes: 90,
      reason: 'Trực đón trẻ muộn',
      status: 'approved'
    });
    expect(String(ot.tenantId)).toBe(String(tenantA._id));

    await CredentialPolicy.create({ tenantId: tenantA._id, key: 'default', warnDays: [30, 7] });
    await CredentialPolicy.create({ tenantId: tenantB._id, key: 'default', warnDays: [60, 15] });
    const countA = await OvertimeRequest.countDocuments({ tenantId: tenantA._id });
    const countB = await OvertimeRequest.countDocuments({ tenantId: tenantB._id });
    expect(countA).toBe(1);
    expect(countB).toBe(0);
  });

  test('2. Zone 1-2: Thu hồi tài khoản giáo viên tự động giải phóng GVCN lớp học & ca trực; chặn mở lại TK khi hồ sơ nhân sự đã nghỉ việc', async () => {
    const pwdHash = await hashPassword('Teacher@123');
    const teacherUser = await User.create({
      tenantId: tenantA._id,
      username: 'gv_mam_a',
      passwordHash: pwdHash,
      role: 'teacher',
      status: 'active',
      profile: { fullName: 'Cô Giáo Lan' }
    });
    const teacherEmp = await Employee.create({
      tenantId: tenantA._id,
      userId: teacherUser._id,
      employeeCode: '26278001',
      fullName: 'Cô Giáo Lan',
      position: 'teacher',
      status: 'active'
    });
    const cls = await Classroom.create({
      tenantId: tenantA._id,
      name: 'Mầm Sao Mai 1',
      ageGroup: '3-4',
      schoolYear: '2026-2027',
      maxSize: 25,
      status: 'active',
      homeroomTeacherId: teacherUser._id,
      teachers: [{ teacherId: teacherUser._id, teacherName: 'Cô Giáo Lan', role: 'homeroom' }]
    });
    await StaffShift.create({
      tenantId: tenantA._id,
      employeeId: teacherEmp._id,
      role: 'guard',
      name: 'Ca trực cổng sáng',
      startTime: '07:00',
      endTime: '16:30',
      validFrom: '2026-09-01',
      validUntil: '2027-08-31',
      status: 'active',
      createdBy: adminA._id
    });

    const deactRes = await request(app)
      .delete(`/api/v1/system/accounts/${teacherUser._id}`)
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(deactRes.status).toBe(200);

    const updatedCls = await Classroom.findById(cls._id).lean();
    expect(updatedCls.homeroomTeacherId).toBeNull();
    expect(updatedCls.teachers).toHaveLength(0);

    const todayWorkKey = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    const activeFutureShifts = await StaffShift.countDocuments({
      tenantId: tenantA._id,
      employeeId: teacherEmp._id,
      status: 'active',
      validUntil: { $gte: todayWorkKey }
    });
    expect(activeFutureShifts).toBe(0);

    // Nếu hồ sơ nhân sự đã chuyển sang resigned -> chặn kích hoạt lại tài khoản User
    await Employee.updateOne({ _id: teacherEmp._id }, { $set: { status: 'resigned' } });
    const reactivateRes = await request(app)
      .patch(`/api/v1/system/accounts/${teacherUser._id}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ status: 'active' });
    expect(reactivateRes.status).toBe(409);
  });

  test('3. Zone 3: Chặn lưu trữ lớp còn học sinh chờ nhập học, cascade đổi tên lớp, gỡ quyền phụ huynh cũ khi sửa SĐT & dọn sạch liên kết khi thôi học', async () => {
    const cls = await Classroom.create({
      tenantId: tenantA._id,
      name: 'Chồi Hoa Hồng 1',
      ageGroup: '4-5',
      schoolYear: '2026-2027',
      maxSize: 25,
      status: 'active'
    });

    // 3a. Học sinh pending_admission vẫn phải chặn xóa/lưu trữ lớp học
    const pendingStudent = await Student.create({
      tenantId: tenantA._id,
      studentCode: '26277001',
      fullName: 'Bé Chờ Nhập Học',
      birthDate: new Date('2022-05-10'),
      gender: 'female',
      classroomId: cls._id,
      className: cls.name,
      schoolYear: '2026-2027',
      status: 'pending_admission'
    });

    const blockedArchiveRes = await request(app)
      .delete(`/api/v1/classrooms/${cls._id}`)
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(blockedArchiveRes.status).toBe(409);
    await Student.deleteOne({ _id: pendingStudent._id });

    // 3b. Tạo học sinh chính thức qua API (tự tạo TK phụ huynh 1 và tăng sĩ số + giới tính nam)
    const createStuRes = await request(app)
      .post('/api/v1/students')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        fullName: 'Nguyễn Minh Khôi',
        birthDate: '2022-04-15',
        gender: 'male',
        classroomId: String(cls._id),
        parents: [
          { fullName: 'Nguyễn Văn Bố Cũ', phone: '0911222333', relationship: 'father' }
        ]
      });
    expect(createStuRes.status).toBe(201);
    const studentId = createStuRes.body.data._id;

    const clsAfterCreate = await Classroom.findById(cls._id).lean();
    expect(clsAfterCreate.statistics.currentStudents).toBe(1);
    expect(clsAfterCreate.statistics.male).toBe(1);

    const oldParentUser = await User.findOne({ tenantId: tenantA._id, username: '0911222333' }).lean();
    expect(oldParentUser).toBeTruthy();
    expect(oldParentUser.parentInfo.studentIds.map(String)).toContain(String(studentId));

    // Tạo hóa đơn chưa thu & lịch đón tương lai để kiểm tra cascade đổi tên lớp
    const tomorrow = addWorkDays(getWorkDate(), 1);
    const inv = await TuitionFee.create({
      tenantId: tenantA._id,
      studentId,
      studentName: 'Nguyễn Minh Khôi',
      classroomId: cls._id,
      className: cls.name,
      period: '12-2026',
      tuitionBase: 2500000,
      totalAmount: 2500000,
      paidAmount: 0,
      status: 'unpaid',
      dueDate: new Date('2026-12-15')
    });
    const pickup = await PickupRecord.create({
      tenantId: tenantA._id,
      studentId,
      studentName: 'Nguyễn Minh Khôi',
      classroomId: cls._id,
      className: cls.name,
      requesterId: oldParentUser._id,
      requesterName: 'Nguyễn Văn Bố Cũ',
      picker: {
        pickerId: new mongoose.Types.ObjectId(),
        fullName: 'Nguyễn Văn Bố Cũ',
        relationship: 'Bố'
      },
      pickupDate: tomorrow,
      status: 'scheduled'
    });

    // 3c. Đổi tên lớp -> tự động cập nhật className trên Student, TuitionFee đang mở & PickupRecord chờ đón
    const renameClsRes = await request(app)
      .put(`/api/v1/classrooms/${cls._id}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ name: 'Chồi Hoa Hồng Đặc Biệt' });
    expect(renameClsRes.status).toBe(200);

    const [stuAfterClsRename, invAfterClsRename, pickupAfterClsRename] = await Promise.all([
      Student.findById(studentId).lean(),
      TuitionFee.findById(inv._id).lean(),
      PickupRecord.findById(pickup._id).lean()
    ]);
    expect(stuAfterClsRename.className).toBe('Chồi Hoa Hồng Đặc Biệt');
    expect(invAfterClsRename.className).toBe('Chồi Hoa Hồng Đặc Biệt');
    expect(pickupAfterClsRename.className).toBe('Chồi Hoa Hồng Đặc Biệt');

    // 3d. Sửa danh sách phụ huynh (thay SĐT mới) -> cấp TK phụ huynh mới VÀ gỡ studentId khỏi TK phụ huynh cũ
    const updateParentsRes = await request(app)
      .put(`/api/v1/students/${studentId}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        fullName: 'Nguyễn Minh Khôi Nguyên',
        parents: [
          { fullName: 'Trần Thị Mẹ Mới', phone: '0988777666', relationship: 'mother' }
        ]
      });
    expect(updateParentsRes.status).toBe(200);

    const [oldParentAfterEdit, newParentAfterEdit, invAfterStuRename] = await Promise.all([
      User.findById(oldParentUser._id).lean(),
      User.findOne({ tenantId: tenantA._id, username: '0988777666' }).lean(),
      TuitionFee.findById(inv._id).lean()
    ]);
    expect(oldParentAfterEdit.parentInfo.studentIds.map(String)).not.toContain(String(studentId));
    expect(newParentAfterEdit.parentInfo.studentIds.map(String)).toContain(String(studentId));
    expect(invAfterStuRename.studentName).toBe('Nguyễn Minh Khôi Nguyên');

    // 3e. Gắn thiết bị chấm công & đơn xin nghỉ chờ duyệt -> Cho học sinh thôi học (withdrawn)
    const dev = await TimekeepingDevice.create({
      tenantId: tenantA._id,
      deviceCode: 'HIK-GATE-01',
      name: 'Cổng chính',
      vendor: 'HIKVISION',
      host: '192.168.1.100'
    });
    const mapping = await AttendanceDevicePersonMapping.create({
      tenantId: tenantA._id,
      deviceId: dev._id,
      externalPersonId: '26277099',
      subjectType: 'STUDENT',
      studentId,
      subjectId: studentId,
      active: true
    });
    const leaveReq = await StudentLeaveRequest.create({
      tenantId: tenantA._id,
      studentId,
      studentName: 'Nguyễn Minh Khôi Nguyên',
      classroomId: cls._id,
      className: 'Chồi Hoa Hồng Đặc Biệt',
      requesterId: newParentAfterEdit._id,
      requesterName: 'Trần Thị Mẹ Mới',
      startDate: tomorrow,
      endDate: tomorrow,
      reason: 'Về quê',
      status: 'pending'
    });

    const withdrawRes = await request(app)
      .delete(`/api/v1/students/${studentId}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ reason: 'Chuyển nơi cư trú' });
    expect(withdrawRes.status).toBe(200);

    const [clsAfterWithdraw, mappingAfterWithdraw, pickupAfterWithdraw, leaveAfterWithdraw] = await Promise.all([
      Classroom.findById(cls._id).lean(),
      AttendanceDevicePersonMapping.findById(mapping._id).lean(),
      PickupRecord.findById(pickup._id).lean(),
      StudentLeaveRequest.findById(leaveReq._id).lean()
    ]);
    expect(clsAfterWithdraw.statistics.currentStudents).toBe(0);
    expect(clsAfterWithdraw.statistics.male).toBe(0);
    expect(mappingAfterWithdraw.active).toBe(false);
    expect(pickupAfterWithdraw.status).toBe('cancelled');
    expect(leaveAfterWithdraw.status).toBe('rejected');
  });

  test('4. Zone 4: Chặn hủy hóa đơn khi đã có Payment (invoiceId) hoặc yêu cầu hoàn phí; cho phép lập lại hóa đơn mới sau khi hủy hợp lệ', async () => {
    const cls = await Classroom.create({
      tenantId: tenantA._id,
      name: 'Lá Tài Chính 1',
      ageGroup: '5-6',
      schoolYear: '2026-2027',
      status: 'active'
    });
    const stu = await Student.create({
      tenantId: tenantA._id,
      studentCode: '26276001',
      fullName: 'Lê Bảo Châu',
      birthDate: new Date('2021-06-01'),
      gender: 'female',
      classroomId: cls._id,
      className: cls.name,
      schoolYear: '2026-2027',
      status: 'enrolled'
    });

    const invoiceWithPayment = await TuitionFee.create({
      tenantId: tenantA._id,
      studentId: stu._id,
      studentName: stu.fullName,
      classroomId: cls._id,
      className: cls.name,
      period: '10-2026',
      tuitionBase: 3000000,
      totalAmount: 3000000,
      paidAmount: 0, // Giả lập trường hợp biên paidAmount=0 nhưng có bản ghi Payment gắn invoiceId
      status: 'unpaid',
      dueDate: new Date('2026-10-15')
    });

    await Payment.create({
      tenantId: tenantA._id,
      invoiceId: invoiceWithPayment._id,
      amount: 500000,
      method: 'cash',
      receiptNumber: 'PT-202610-0001',
      idempotencyKey: 'idem-pay-202610-0001',
      recordedBy: adminA._id
    });

    // Phải bị chặn 409 nhờ sửa đúng khóa ngoại Payment.invoiceId (thay vì tuitionFeeId sai trước đây)
    const blockedCancelRes = await request(app)
      .put(`/api/v1/finance/tuition/cancel/${invoiceWithPayment._id}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ reason: 'Hủy nhầm hóa đơn đã có phiếu thu' });
    expect(blockedCancelRes.status).toBe(409);

    // Hóa đơn sạch chưa có chứng từ -> Hủy thành công & cho phép phát hành lại cùng kỳ thu (partial unique index)
    const cleanInvoice = await TuitionFee.create({
      tenantId: tenantA._id,
      studentId: stu._id,
      studentName: stu.fullName,
      classroomId: cls._id,
      className: cls.name,
      period: '11-2026',
      tuitionBase: 3000000,
      totalAmount: 3000000,
      paidAmount: 0,
      status: 'unpaid',
      dueDate: new Date('2026-11-15')
    });

    // Khi đang active (unpaid), tạo trùng kỳ 11-2026 cho cùng học sinh phải bị chặn E11000
    await expect(
      TuitionFee.create({
        tenantId: tenantA._id,
        studentId: stu._id,
        studentName: stu.fullName,
        classroomId: cls._id,
        className: cls.name,
        period: '11-2026',
        tuitionBase: 3200000,
        totalAmount: 3200000,
        paidAmount: 0,
        status: 'unpaid',
        dueDate: new Date('2026-11-15')
      })
    ).rejects.toMatchObject({ code: 11000 });

    // Nếu có yêu cầu hoàn phí gắn invoiceId cũng phải chặn hủy
    const refundReq = await TuitionRefundRequest.create({
      tenantId: tenantA._id,
      invoiceId: cleanInvoice._id,
      amount: 200000,
      reason: 'Hoàn tiền ăn ngày nghỉ có phép',
      status: 'pending',
      requestedBy: adminA._id,
      requestedByName: 'Admin A'
    });

    const blockedByRefund = await request(app)
      .put(`/api/v1/finance/tuition/cancel/${cleanInvoice._id}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ reason: 'Thử hủy khi đang có yêu cầu hoàn phí' });
    expect(blockedByRefund.status).toBe(409);

    await TuitionRefundRequest.deleteOne({ _id: refundReq._id });

    const okCancelRes = await request(app)
      .put(`/api/v1/finance/tuition/cancel/${cleanInvoice._id}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ reason: 'Lập sai biểu phí tháng 11, hủy để lập lại' });
    expect(okCancelRes.status).toBe(200);

    const reissuedInvoice = await TuitionFee.create({
      tenantId: tenantA._id,
      studentId: stu._id,
      studentName: stu.fullName,
      classroomId: cls._id,
      className: cls.name,
      period: '11-2026',
      tuitionBase: 3200000,
      totalAmount: 3200000,
      paidAmount: 0,
      status: 'unpaid',
      dueDate: new Date('2026-11-20')
    });
    expect(reissuedInvoice.status).toBe('unpaid');
  });

  test('5. Zone 5: Chặn đổi đơn vị tính nguyên liệu đã có tồn kho, cascade đổi tên nguyên liệu sang món ăn/lô hàng & bảo vệ xóa món trong khay thay thế dị ứng', async () => {
    const ingRes = await request(app)
      .post('/api/v1/nutrition/ingredients')
      .set('Authorization', `Bearer ${tokenChefA}`)
      .send({ name: 'Thịt thăn heo sạch', category: 'meat', unit: 'kg', minStockAlert: 5 });
    expect(ingRes.status).toBe(201);
    const ingredientId = ingRes.body.data._id;

    // Nhập kho 1 lô hàng cho nguyên liệu này
    const futureExpiry = addWorkDays(getWorkDate(), 10);
    const importRes = await request(app)
      .post('/api/v1/nutrition/inventory/import')
      .set('Authorization', `Bearer ${tokenChefA}`)
      .send({
        ingredientId,
        quantity: 15,
        costPerUnit: 135000,
        expiryDate: futureExpiry,
        supplierName: 'Thực phẩm Sạch Việt',
        storageLocation: 'Tủ đông số 1'
      });
    expect(importRes.status).toBe(201);

    // Tạo món chính và món thay thế dị ứng
    const mainDishRes = await request(app)
      .post('/api/v1/nutrition/dishes')
      .set('Authorization', `Bearer ${tokenChefA}`)
      .send({
        name: 'Cháo thịt thăn bí đỏ',
        category: 'main_course',
        calories: 250,
        ingredients: [{ ingredientId, quantity: 0.08, unit: 'kg' }]
      });
    expect(mainDishRes.status).toBe(201);
    const subDishId = mainDishRes.body.data._id;

    // 5a. Thử đổi đơn vị tính kg -> g khi đã có lô tồn kho & công thức món -> Phải chặn 409
    const unitChangeRes = await request(app)
      .put(`/api/v1/nutrition/ingredients/${ingredientId}`)
      .set('Authorization', `Bearer ${tokenChefA}`)
      .send({ unit: 'g' });
    expect(unitChangeRes.status).toBe(409);

    // 5b. Đổi tên nguyên liệu -> Tự động đồng bộ sang Dish.ingredients[].ingredientName & Inventory.ingredientName
    const renameIngRes = await request(app)
      .put(`/api/v1/nutrition/ingredients/${ingredientId}`)
      .set('Authorization', `Bearer ${tokenChefA}`)
      .send({ name: 'Thịt thăn heo VietGAP' });
    expect(renameIngRes.status).toBe(200);

    const [updatedDish, updatedLot] = await Promise.all([
      Dish.findById(subDishId).lean(),
      Inventory.findOne({ tenantId: tenantA._id, ingredientId }).lean()
    ]);
    expect(updatedDish.ingredients[0].ingredientName).toBe('Thịt thăn heo VietGAP');
    expect(updatedLot.ingredientName).toBe('Thịt thăn heo VietGAP');

    // 5c. Gắn món ăn vào khay thay thế dị ứng (allergySubstitutions.replacementDishId) -> Xóa món phải chuyển sang deactivated
    const cls = await Classroom.create({
      tenantId: tenantA._id,
      name: 'Mầm Dinh Dưỡng 1',
      ageGroup: '3-4',
      schoolYear: '2026-2027',
      status: 'active'
    });
    await Menu.create({
      tenantId: tenantA._id,
      classroomId: cls._id,
      className: cls.name,
      weekNumber: 49,
      year: 2026,
      startDate: new Date('2026-11-30'),
      endDate: new Date('2026-12-04'),
      status: 'draft',
      days: [],
      allergySubstitutions: [
        {
          allergen: 'seafood',
          replacementDishId: subDishId,
          replacementDishName: 'Cháo thịt thăn bí đỏ'
        }
      ],
      createdBy: chefA._id
    });

    // Khi món ăn đang gắn trong thực đơn nháp (draft) đang mở -> chặn 409 để không làm hỏng dự trù nguyên liệu
    const blockedActiveDraftRes = await request(app)
      .delete(`/api/v1/nutrition/dishes/${subDishId}`)
      .set('Authorization', `Bearer ${tokenChefA}`);
    expect(blockedActiveDraftRes.status).toBe(409);

    // Sau khi thực đơn đã kết thúc / lưu trữ lịch sử -> xóa món chuyển sang ngừng sử dụng (deactivated) để giữ toàn vẹn khóa ngoại
    await Menu.updateMany({ tenantId: tenantA._id, 'allergySubstitutions.replacementDishId': subDishId }, { $set: { status: 'archived' } });

    const delDishRes = await request(app)
      .delete(`/api/v1/nutrition/dishes/${subDishId}`)
      .set('Authorization', `Bearer ${tokenChefA}`);
    expect(delDishRes.status).toBe(200);
    expect(delDishRes.body.action).toBe('deactivated');

    const deactivatedDish = await Dish.findById(subDishId).lean();
    expect(deactivatedDish).toBeTruthy();
    expect(deactivatedDish.status).toBe('inactive');
  });

  test('6. Zone 6: Bảo toàn đơn giá ItemMaster, chặn cross-tenant FK trên Asset, chuyển xóa sang ngừng sử dụng & cho phép đặt lại PO sau khi hủy', async () => {
    // Tạo vật tư ở Trường B để kiểm tra chống gán chéo sang Trường A
    const foreignItem = await ItemMaster.create({
      tenantId: tenantB._id,
      name: 'Tủ đồ chơi Trường B',
      category: 'furniture',
      unit: 'cái',
      defaultUnitPrice: 4500000
    });

    // Tạo vật tư ở Trường A qua API (gửi referencePrice -> lưu chuẩn vào defaultUnitPrice)
    const itemRes = await request(app)
      .post('/api/v1/procurement/items')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        name: 'Máy lọc không khí lớp học',
        category: 'equipment',
        unit: 'cái',
        referencePrice: 6800000
      });
    expect(itemRes.status).toBe(201);
    expect(itemRes.body.data.defaultUnitPrice).toBe(6800000);
    const itemAId = itemRes.body.data._id;

    // 6a. Thử tạo Tài sản ở Trường A nhưng trỏ itemId sang Trường B -> Phải chặn 422
    const crossTenantAssetRes = await request(app)
      .post('/api/v1/procurement/assets')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        assetCode: 'TS-CROSS-01',
        name: 'Tài sản sai trường',
        category: 'furniture',
        itemId: String(foreignItem._id),
        originalCost: 4500000
      });
    expect(crossTenantAssetRes.status).toBe(422);

    // 6b. Tạo Tài sản hợp lệ ở Trường A -> Xóa ItemMaster đang gắn Asset phải chuyển sang deactivated (không xóa mất gốc)
    const validAssetRes = await request(app)
      .post('/api/v1/procurement/assets')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        assetCode: 'TS-MLKK-01',
        name: 'Máy lọc không khí Mầm 1',
        category: 'equipment',
        itemId: String(itemAId),
        originalCost: 6800000,
        assignedTo: String(chefA._id)
      });
    expect(validAssetRes.status).toBe(201);
    const assetId = validAssetRes.body.data._id;
    expect(validAssetRes.body.data.assignedToName).toBe('Bếp trưởng Trường A');

    // Khi gỡ người phụ trách (assignedTo: null) -> assignedToName cũng phải được dọn sạch
    const clearAssigneeRes = await request(app)
      .put(`/api/v1/procurement/assets/${assetId}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ assignedTo: null });
    expect(clearAssigneeRes.status).toBe(200);
    expect(clearAssigneeRes.body.data.assignedTo).toBeNull();
    expect(clearAssigneeRes.body.data.assignedToName).toBe('');

    // Ghi nhận 1 lần bảo trì -> Chặn xóa vĩnh viễn tài sản đã có lịch sử bảo trì (409)
    await request(app)
      .post(`/api/v1/procurement/assets/${assetId}/maintenance`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ description: 'Thay màng lọc HEPA định kỳ', cost: 450000 });

    const delAssetBlocked = await request(app)
      .delete(`/api/v1/procurement/assets/${assetId}`)
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(delAssetBlocked.status).toBe(409);

    const delItemRes = await request(app)
      .delete(`/api/v1/procurement/items/${itemAId}`)
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(delItemRes.status).toBe(200);
    expect(delItemRes.body.action).toBe('deactivated');

    // 6c. Đề xuất mua sắm -> Tạo PO lần 1 -> Hủy PO -> Đặt lại PO lần 2 trên cùng đề xuất thành công (nhờ partial unique index)
    const reqRes = await request(app)
      .post('/api/v1/procurement/requests')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        category: 'equipment',
        reason: 'Trang bị thêm máy lọc không khí',
        items: [{ itemId: String(itemAId), itemName: 'Máy lọc không khí', unit: 'cái', quantity: 2, estimatedPrice: 6800000 }]
      });
    expect(reqRes.status).toBe(201);
    const procReqId = reqRes.body.data._id;

    const approveRes = await request(app)
      .put(`/api/v1/procurement/requests/${procReqId}/approve`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ level: 2 });
    expect(approveRes.status).toBe(200);

    const nextWeekDate = addWorkDays(getWorkDate(), 5);
    const po1Res = await request(app)
      .post('/api/v1/procurement/orders')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        requestId: String(procReqId),
        supplierName: 'Điện máy Sao Việt',
        expectedDelivery: nextWeekDate,
        items: [{ itemId: String(itemAId), itemName: 'Máy lọc không khí', quantity: 2, unitPrice: 6700000 }]
      });
    expect(po1Res.status).toBe(201);

    const cancelPo1Res = await request(app)
      .put(`/api/v1/procurement/orders/${po1Res.body.data._id}/status`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ status: 'cancelled' });
    expect(cancelPo1Res.status).toBe(200);

    const po2Res = await request(app)
      .post('/api/v1/procurement/orders')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        requestId: String(procReqId),
        supplierName: 'Nhà phân phối Chính Hãng Mới',
        expectedDelivery: nextWeekDate,
        items: [{ itemId: String(itemAId), itemName: 'Máy lọc không khí', quantity: 2, unitPrice: 6600000 }]
      });
    expect(po2Res.status).toBe(201);
    expect(po2Res.body.data.status).toBe('ordered');
  });
});
