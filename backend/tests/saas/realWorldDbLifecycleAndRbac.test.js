'use strict';

/**
 * @fileoverview Kiểm thử tích hợp Toàn vẹn Quan hệ Database (Thêm/Sửa/Xóa/Lưu trữ/Thu hồi ngoài đời thực),
 * Phân quyền Chức danh con (Sub-position RBAC) và Liên kết Luồng Nghiệp vụ Liên Phòng Ban.
 */

process.env.JWT_SECRET = 'test-secret-realworld-db-lifecycle-rbac-2026-kindexa-secure';
process.env.PLATFORM_JWT_SECRET = 'platform-secret-realworld-db-lifecycle-rbac-2026-secure';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(120000);

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');

const assembleSaasApp = require('../../src/saas/assembleSaasApp');
const { ensureMultiTenantIndexes } = require('../../src/services/multiTenantIndexService');
const { generateSchoolUserToken } = require('../../src/saas/utils/saasJwt');
const { getWorkDate, addWorkDays, startOfWorkDate } = require('../../src/utils/dateHelpers');

const Tenant = require('../../src/models/zone1_system/Tenant');
const User = require('../../src/models/zone1_system/User');
const Employee = require('../../src/models/zone2_hr/Employee');
const StaffShift = require('../../src/models/zone2_hr/StaffShift');
const LeaveRequest = require('../../src/models/zone2_hr/LeaveRequest');
const Payroll = require('../../src/models/zone2_hr/Payroll');
const Classroom = require('../../src/models/zone3_school/Classroom');
const Student = require('../../src/models/zone3_school/Student');
const StudentLeaveRequest = require('../../src/models/zone3_school/StudentLeaveRequest');
const StudentTransferHistory = require('../../src/models/zone3_school/StudentTransferHistory');
const TuitionFee = require('../../src/models/zone4_finance/TuitionFee');
const Dish = require('../../src/models/zone5_nutrition/Dish');
const IngredientMaster = require('../../src/models/zone5_nutrition/IngredientMaster');
const Inventory = require('../../src/models/zone5_nutrition/Inventory');
const Menu = require('../../src/models/zone5_nutrition/Menu');
const KitchenStaff = require('../../src/models/zone5_nutrition/KitchenStaff');
const ClassMealCancellation = require('../../src/models/zone5_nutrition/ClassMealCancellation');
const Asset = require('../../src/models/zone6_procurement/Asset');

describe('Toàn vẹn Quan hệ Database Thực tế, Sub-Position RBAC & Luồng Liên Phòng Ban', () => {
  let replSet;
  let app;
  let tenant;
  let pwdHash;
  const users = {};
  const tokens = {};

  const signFor = (userDoc) => generateSchoolUserToken(userDoc, tenant);

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' }
    });
    await mongoose.connect(replSet.getUri());
    await ensureMultiTenantIndexes();

    app = assembleSaasApp({ saasMode: 'phase1e' });
    pwdHash = await bcrypt.hash('MatKhau@2026', 10);

    tenant = await Tenant.create({
      code: 'TRG-INTEGRITY',
      name: 'Trường Mầm non Chuẩn Toàn Vẹn Kindexa',
      status: 'active',
      subscriptionPlan: 'enterprise',
      maxCampuses: 4,
      campuses: [
        { code: 'CS-CHINH', name: 'Cơ sở Trung tâm', address: '10 Hoàng Đạo Thúy', isPrimary: true, isActive: true },
        { code: 'PH-NAM', name: 'Phân hiệu Nam', address: '88 Nguyễn Tuân', isPrimary: false, isActive: true },
        { code: 'PH-TRONG', name: 'Phân hiệu Trống', address: '99 Lê Văn Lương', isPrimary: false, isActive: true }
      ]
    });

    const createRoleUser = async (key, username, role, position, campus = 'Cơ sở Trung tâm', campusCode = 'CS-CHINH') => {
      const u = await User.create({
        tenantId: tenant._id,
        username,
        email: `${username}@integrity.edu.vn`,
        passwordHash: pwdHash,
        role,
        status: 'active',
        profile: { fullName: `Nhân sự ${username}`, phone: '0912345678' },
        employeeInfo: { position, department: 'Trường', campus, campusCode }
      });
      const payrollRole = role === 'admin' ? 'principal' : role;
      await Employee.create({
        tenantId: tenant._id,
        userId: u._id,
        employeeCode: `EMP-${key.toUpperCase()}`,
        fullName: `Nhân sự ${username}`,
        phone: '0912345678',
        email: `${username}@integrity.edu.vn`,
        position,
        payrollRole,
        campus,
        campusCode,
        status: 'active',
        hireDate: new Date('2025-01-10'),
        salaryConfig: { baseSalary: 12000000 }
      });
      users[key] = u;
      tokens[key] = signFor(u);
    };

    await createRoleUser('admin', 'admin_int', 'admin', 'principal');
    await createRoleUser('principal', 'ht_int', 'principal', 'principal');
    await createRoleUser('vicePrincipal', 'pht_int', 'principal', 'vice_principal');
    await createRoleUser('tpt', 'tpt_int', 'teacher', 'general_supervisor');
    await createRoleUser('teacher', 'gv_int', 'teacher', 'teacher', 'Phân hiệu Nam', 'PH-NAM');
    await createRoleUser('hr', 'hr_int', 'hr', 'hr');
    await createRoleUser('accountant', 'kt_int', 'accountant', 'accountant');
    await createRoleUser('headChef', 'bep_truong', 'chef', 'head_chef');
    await createRoleUser('kitchenHelper', 'phu_bep', 'chef', 'kitchen_helper');
    await createRoleUser('securityGuard', 'bv_cong', 'guard', 'security');
    await createRoleUser('cleanerStaff', 'tap_vu', 'guard', 'cleaner');
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
  });

  test('1. Phân hiệu: Chặn tắt/xóa phân hiệu đang có lớp/nhân sự hoạt động; cho phép tắt phân hiệu trống; đổi tên đồng bộ cả User.employeeInfo', async () => {
    // Tạo lớp hoạt động tại Phân hiệu Nam
    const clsRes = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.principal}`)
      .send({
        name: 'NAM-M1',
        fullName: 'Lớp Mầm 1 Nam',
        ageGroup: '3-4',
        schoolYear: '2026-2027',
        maxSize: 25,
        campus: 'Phân hiệu Nam'
      });
    expect(clsRes.status).toBe(201);

    // Chặn tắt isActive: false đối với Phân hiệu Nam đang có lớp & giáo viên hoạt động
    const blockDeactRes = await request(app)
      .put('/api/system/campuses/PH-NAM')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ name: 'Phân hiệu Nam', isActive: false });
    expect(blockDeactRes.status).toBe(409);

    // Cho phép tắt Phân hiệu Trống chưa có lớp hay nhân sự
    const okDeactEmptyRes = await request(app)
      .put('/api/system/campuses/PH-TRONG')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ name: 'Phân hiệu Trống', isActive: false });
    expect(okDeactEmptyRes.status).toBe(200);

    // Đổi tên Phân hiệu Nam -> đồng bộ sang cả Classroom, Employee và User.employeeInfo.campus
    const renameRes = await request(app)
      .put('/api/system/campuses/PH-NAM')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ name: 'Phân hiệu Phía Nam Mới', isActive: true });
    expect(renameRes.status).toBe(200);

    const updatedTeacherUser = await User.findById(users.teacher._id).lean();
    expect(updatedTeacherUser.employeeInfo.campus).toBe('Phân hiệu Phía Nam Mới');
    expect(updatedTeacherUser.employeeInfo.campusCode).toBe('PH-NAM');
  });

  test('2. Lớp học & Học sinh: Chặn đóng lớp còn Tài sản; chuyển lớp giữ nguyên hóa đơn đã thu một phần (partial) & ghi lịch sử; thôi học dọn cắt suất ăn & đặt hạn TK phụ huynh', async () => {
    const classA = await Classroom.create({
      tenantId: tenant._id,
      name: 'MAM-A',
      fullName: 'Lớp Mầm A',
      ageGroup: '3-4',
      schoolYear: '2026-2027',
      maxSize: 25,
      campus: 'Cơ sở Trung tâm',
      campusCode: 'CS-CHINH',
      homeroomTeacherId: users.teacher._id,
      teachers: [users.teacher._id],
      status: 'active'
    });
    const classB = await Classroom.create({
      tenantId: tenant._id,
      name: 'MAM-B',
      fullName: 'Lớp Mầm B',
      ageGroup: '3-4',
      schoolYear: '2026-2027',
      maxSize: 25,
      campus: 'Cơ sở Trung tâm',
      campusCode: 'CS-CHINH',
      status: 'active'
    });
    const emptyClassWithAsset = await Classroom.create({
      tenantId: tenant._id,
      name: 'EMPTY-ASSET',
      fullName: 'Lớp Trống Có Tài Sản',
      ageGroup: '4-5',
      schoolYear: '2026-2027',
      maxSize: 25,
      campus: 'Cơ sở Trung tâm',
      campusCode: 'CS-CHINH',
      status: 'active'
    });

    // Gắn 1 tài sản đang hoạt động vào lớp trống -> chặn lưu trữ lớp (409)
    const roomAsset = await Asset.create({
      tenantId: tenant._id,
      assetCode: 'TS-MAYCHIEU-01',
      name: 'Máy chiếu lớp học',
      category: 'equipment',
      classroomId: emptyClassWithAsset._id,
      purchaseDate: new Date('2026-09-01'),
      originalCost: 8000000,
      status: 'active'
    });

    const blockedArchiveRes = await request(app)
      .delete(`/api/classrooms/${emptyClassWithAsset._id}`)
      .set('Authorization', `Bearer ${tokens.principal}`);
    expect(blockedArchiveRes.status).toBe(409);

    // Thu hồi tài sản khỏi lớp -> lưu trữ lớp thành công
    await Asset.updateOne({ _id: roomAsset._id }, { $set: { classroomId: null } });
    const okArchiveRes = await request(app)
      .delete(`/api/classrooms/${emptyClassWithAsset._id}`)
      .set('Authorization', `Bearer ${tokens.principal}`);
    expect(okArchiveRes.status).toBe(200);

    // HR tiếp nhận học sinh mới vào lớp MAM-A (tự sinh tài khoản Phụ huynh)
    const createStuRes = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({
        fullName: 'Bé Lê Minh An',
        birthDate: '2022-08-15',
        gender: 'male',
        classroomId: String(classA._id),
        parents: [{ fullName: 'Chị Nguyễn Thu Trang', phone: '0977888999', relationship: 'mother', isPrimary: true }],
        dataProcessingConsent: true,
        authorizedPickers: [{ fullName: 'Ông Nội Lê Văn Bình', relation: 'Ông nội', phone: '0977111222', isActive: true }]
      });
    expect(createStuRes.status).toBe(201);
    const student = createStuRes.body.data;

    // Tạo 1 hóa đơn đã thu 1 phần (partial) ở tháng cũ và 1 hóa đơn chưa thu (unpaid, paidAmount = 0) ở tháng hiện tại
    const partialInvoice = await TuitionFee.create({
      tenantId: tenant._id,
      studentId: student._id,
      studentName: student.fullName,
      classroomId: classA._id,
      className: classA.name,
      period: '11-2026',
      month: '2026-11',
      tuitionBase: 2500000,
      totalAmount: 2500000,
      paidAmount: 1000000,
      remainingAmount: 1500000,
      dueDate: new Date('2026-11-15'),
      status: 'partial'
    });
    const unpaidInvoice = await TuitionFee.create({
      tenantId: tenant._id,
      studentId: student._id,
      studentName: student.fullName,
      classroomId: classA._id,
      className: classA.name,
      period: '12-2026',
      month: '2026-12',
      tuitionBase: 2500000,
      totalAmount: 2500000,
      paidAmount: 0,
      remainingAmount: 2500000,
      dueDate: new Date('2026-12-15'),
      status: 'unpaid'
    });

    const futureDateKey = addWorkDays(getWorkDate(new Date()), 3);
    const mealCancel = await ClassMealCancellation.create({
      tenantId: tenant._id,
      cancellationCode: 'CMC-INT-001',
      classroomId: classA._id,
      targetDateKey: futureDateKey,
      targetDate: startOfWorkDate(futureDateKey),
      title: 'Bé đi khám răng định kỳ',
      cancelledMeals: ['lunch'],
      scope: 'selected_students',
      studentIds: [student._id],
      affectedStudentCount: 1,
      status: 'approved',
      createdBy: users.teacher._id,
      createdByName: 'Cô Giáo Viên'
    });

    // Đổi lớp học sinh sang MAM-B qua PUT /api/students/:id
    const moveRes = await request(app)
      .put(`/api/students/${student._id}`)
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({ classroomId: String(classB._id) });
    expect(moveRes.status).toBe(200);

    // Hóa đơn đã thu một phần giữ nguyên lớp cũ MAM-A; hóa đơn chưa thu chuyển sang MAM-B
    const reloadedPartial = await TuitionFee.findById(partialInvoice._id).lean();
    const reloadedUnpaid = await TuitionFee.findById(unpaidInvoice._id).lean();
    expect(String(reloadedPartial.classroomId)).toBe(String(classA._id));
    expect(String(reloadedUnpaid.classroomId)).toBe(String(classB._id));

    // Ghi nhận đầy đủ StudentTransferHistory và tự rút khỏi phiếu cắt suất lớp cũ
    const transferLogs = await StudentTransferHistory.find({ tenantId: tenant._id, studentId: student._id }).lean();
    expect(transferLogs.length).toBeGreaterThanOrEqual(1);
    const reloadedMealCancel = await ClassMealCancellation.findById(mealCancel._id).lean();
    expect(reloadedMealCancel.studentIds.map(String)).not.toContain(String(student._id));

    // Tạo đơn nghỉ tương lai đã duyệt rồi cho học sinh thôi học (DELETE /api/students/:id -> soft-exit withdrawn)
    const parentDocBeforeExit = await User.findOne({ tenantId: tenant._id, role: 'parent', 'parentInfo.studentIds': student._id }).lean();
    const futureLeave = await StudentLeaveRequest.create({
      tenantId: tenant._id,
      studentId: student._id,
      studentName: student.fullName,
      classroomId: classB._id,
      className: classB.name,
      requesterId: parentDocBeforeExit?._id || users.hr._id,
      requesterName: parentDocBeforeExit?.profile?.fullName || 'Chị Nguyễn Thu Trang',
      startDate: futureDateKey,
      endDate: futureDateKey,
      reason: 'Gia đình có việc riêng',
      status: 'approved'
    });

    const exitRes = await request(app)
      .delete(`/api/students/${student._id}`)
      .set('Authorization', `Bearer ${tokens.principal}`);
    expect(exitRes.status).toBe(200);

    // Lịch sử hóa đơn không bị xóa mất; người đón bị tắt; đơn nghỉ tương lai bị hủy; TK phụ huynh được gắn accessEndsAt
    expect(await TuitionFee.countDocuments({ studentId: student._id })).toBe(2);
    const exitedStudent = await Student.findById(student._id).lean();
    expect(exitedStudent.status).toBe('withdrawn');
    expect(exitedStudent.authorizedPickers.every((p) => p.isActive === false)).toBe(true);
    const cancelledFutureLeave = await StudentLeaveRequest.findById(futureLeave._id).lean();
    expect(['cancelled', 'rejected']).toContain(cancelledFutureLeave.status);
    const parentAccount = await User.findOne({ tenantId: tenant._id, role: 'parent', 'parentInfo.studentIds': student._id }).lean();
    expect(parentAccount).toBeTruthy();
    expect(parentAccount.accessEndsAt).toBeTruthy();
  });

  test('3. Bếp ăn & Kế toán: Chặn xóa Món đang trong Thực đơn mở, chặn xóa Nguyên liệu còn tồn kho / đang dùng trong Món, và chặn Khóa kỳ khi Lương còn nháp', async () => {
    const ing = await IngredientMaster.create({
      tenantId: tenant._id,
      code: 'NL-THIT-BO-INT',
      name: 'Thịt bò thăn tươi',
      category: 'meat',
      unit: 'kg',
      caloriesPer100g: 118,
      proteinPer100g: 21,
      fatPer100g: 3.8,
      carbsPer100g: 0,
      status: 'active'
    });

    const dish = await Dish.create({
      tenantId: tenant._id,
      name: 'Cháo thịt bò cà rốt',
      category: 'main_course',
      calories: 180,
      protein: 10,
      fat: 5,
      carbs: 24,
      ingredients: [{ ingredientId: ing._id, ingredientName: ing.name, quantity: 40, unit: 'g' }],
      status: 'active'
    });

    // 1. Nguyên liệu đang nằm trong công thức Dish active -> chặn xóa 409
    const blockIngInDish = await request(app)
      .delete(`/api/nutrition/ingredients/${ing._id}`)
      .set('Authorization', `Bearer ${tokens.headChef}`);
    expect(blockIngInDish.status).toBe(409);

    // 2. Món đang nằm trong Thực đơn published còn hiệu lực -> chặn xóa 409
    const cls = await Classroom.findOne({ tenantId: tenant._id, status: 'active' }).lean();
    const todayKey = getWorkDate(new Date());
    const futureEnd = startOfWorkDate(addWorkDays(todayKey, 5));
    const activeMenu = await Menu.create({
      tenantId: tenant._id,
      classroomId: cls._id,
      className: cls.name,
      schoolYear: '2026-2027',
      weekNumber: 51,
      startDate: startOfWorkDate(todayKey),
      endDate: futureEnd,
      status: 'published',
      days: [{ dayOfWeek: 'monday', breakfast: { items: [{ dishId: dish._id, dishName: dish.name }] } }]
    });

    const blockDishInActiveMenu = await request(app)
      .delete(`/api/nutrition/dishes/${dish._id}`)
      .set('Authorization', `Bearer ${tokens.headChef}`);
    expect(blockDishInActiveMenu.status).toBe(409);

    // Phụ bếp (kitchen_helper) bị chặn 403 khi gọi xóa món ăn
    const blockHelperDeleteDish = await request(app)
      .delete(`/api/nutrition/dishes/${dish._id}`)
      .set('Authorization', `Bearer ${tokens.kitchenHelper}`);
    expect(blockHelperDeleteDish.status).toBe(403);

    await Menu.deleteOne({ _id: activeMenu._id });

    // 3. Nhập lô tồn kho còn dương -> kể cả xóa món rồi thì xóa nguyên liệu vẫn bị chặn 409
    await Dish.deleteOne({ _id: dish._id });
    await Inventory.create({
      tenantId: tenant._id,
      ingredientId: ing._id,
      ingredientName: ing.name,
      batchNumber: 'LOT-BO-01',
      quantity: 5,
      unit: 'kg',
      costPerUnit: 250000,
      expiryDate: new Date(Date.now() + 5 * 86400000),
      status: 'available'
    });
    const blockIngWithStock = await request(app)
      .delete(`/api/nutrition/ingredients/${ing._id}`)
      .set('Authorization', `Bearer ${tokens.headChef}`);
    expect(blockIngWithStock.status).toBe(409);

    // 4. Khóa kỳ kế toán bị chặn khi trong tháng còn phiếu lương ở trạng thái draft
    const headChefEmp = await Employee.findOne({ tenantId: tenant._id, userId: users.headChef._id }).lean();
    await Payroll.create({
      tenantId: tenant._id,
      employeeId: headChefEmp._id,
      employeeCode: headChefEmp.employeeCode,
      employeeName: headChefEmp.fullName,
      month: 10,
      year: 2026,
      workDays: 22,
      standardDays: 22,
      baseSalary: 12000000,
      netSalary: 10740000,
      status: 'draft'
    });

    const blockClosePeriodRes = await request(app)
      .post('/api/finance/accounting-period/2026-10/close')
      .set('Authorization', `Bearer ${tokens.principal}`)
      .send({ reason: 'Đối soát chứng từ tháng 10/2026 thử chốt sổ khi lương còn nháp' });
    expect([409, 422]).toContain(blockClosePeriodRes.status);
    expect(JSON.stringify(blockClosePeriodRes.body)).toMatch(/lương|nháp|draft/i);
  });

  test('4. Nhân sự nghỉ việc & Sub-Position RBAC: Chặn nghỉ việc khi còn giữ Tài sản; cắt ca trực bảo toàn ngày đã làm & tắt Tổ Bếp; khóa chặt Phó HT / Tạp vụ / Kế toán đúng phạm vi', async () => {
    const chefEmp = await Employee.findOne({ tenantId: tenant._id, userId: users.kitchenHelper._id });
    await KitchenStaff.create({
      tenantId: tenant._id,
      userId: users.kitchenHelper._id,
      fullName: chefEmp.fullName,
      staffCode: chefEmp.employeeCode,
      phone: '0912345678',
      position: 'prep_cook',
      status: 'active'
    });

    // Ca trực đang chạy từ đầu tháng tới cuối tháng + 1 ca tương lai tháng sau (chuẩn YYYY-MM-DD của StaffShiftSchema)
    const todayKey = getWorkDate(new Date());
    const monthStartKey = addWorkDays(todayKey, -10);
    const monthEndKey = addWorkDays(todayKey, 15);
    const nextMonthStartKey = addWorkDays(todayKey, 20);
    const nextMonthEndKey = addWorkDays(todayKey, 40);

    const runningShift = await StaffShift.create({
      tenantId: tenant._id,
      employeeId: chefEmp._id,
      role: 'chef',
      name: 'Ca Bếp Sáng',
      startTime: '06:30',
      endTime: '15:00',
      weekdays: [1, 2, 3, 4, 5],
      validFrom: monthStartKey,
      validUntil: monthEndKey,
      status: 'active',
      createdBy: users.hr._id
    });
    const futureShift = await StaffShift.create({
      tenantId: tenant._id,
      employeeId: chefEmp._id,
      role: 'chef',
      name: 'Ca Bếp Tháng Sau',
      startTime: '06:30',
      endTime: '15:00',
      weekdays: [1, 2, 3, 4, 5],
      validFrom: nextMonthStartKey,
      validUntil: nextMonthEndKey,
      status: 'active',
      createdBy: users.hr._id
    });
    const pendingLeave = await LeaveRequest.create({
      tenantId: tenant._id,
      employeeId: chefEmp._id,
      employeeCode: chefEmp.employeeCode,
      employeeName: chefEmp.fullName,
      leaveType: 'annual',
      startDate: startOfWorkDate(nextMonthStartKey),
      endDate: startOfWorkDate(nextMonthStartKey),
      totalDays: 1,
      reason: 'Xin nghỉ phép năm',
      status: 'pending'
    });

    // Gán 1 tài sản nhà trường cho nhân sự -> chặn cho nghỉ việc (409)
    const heldAsset = await Asset.create({
      tenantId: tenant._id,
      assetCode: 'TS-IPAD-BEP-01',
      name: 'Máy tính bảng kiểm kho bếp',
      category: 'it',
      assignedTo: users.kitchenHelper._id,
      purchaseDate: new Date('2026-08-01'),
      originalCost: 9000000,
      status: 'active'
    });

    const blockResignWithAsset = await request(app)
      .put(`/api/hr/employees/${chefEmp._id}`)
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({ status: 'resigned' });
    expect(blockResignWithAsset.status).toBe(409);

    // Sau khi thu hồi tài sản -> cho nghỉ việc thành công & tự động dọn dẹp liên bảng
    await Asset.updateOne({ _id: heldAsset._id }, { $set: { assignedTo: null } });
    const okResignRes = await request(app)
      .put(`/api/hr/employees/${chefEmp._id}`)
      .set('Authorization', `Bearer ${tokens.hr}`)
      .send({ status: 'resigned' });
    expect(okResignRes.status).toBe(200);

    const kStaffAfter = await KitchenStaff.findOne({ tenantId: tenant._id, userId: users.kitchenHelper._id }).lean();
    expect(kStaffAfter.status).toBe('inactive');

    const runningShiftAfter = await StaffShift.findById(runningShift._id).lean();
    const futureShiftAfter = await StaffShift.findById(futureShift._id).lean();
    expect(runningShiftAfter.status).toBe('active'); // Giữ active cho những ngày đầu tháng đã làm!
    expect(runningShiftAfter.validUntil < todayKey).toBe(true);
    expect(futureShiftAfter.status).toBe('cancelled');

    const leaveAfter = await LeaveRequest.findById(pendingLeave._id).lean();
    expect(leaveAfter.status).not.toBe('pending');

    // Kiểm tra Sub-position RBAC:
    // (a) Phó Hiệu trưởng bị chặn 403 trên API Tài chính, Bảng lương tổng và Sổ quỹ
    const vpFinanceRes = await request(app)
      .get('/api/finance/invoices')
      .set('Authorization', `Bearer ${tokens.vicePrincipal}`);
    expect(vpFinanceRes.status).toBe(403);

    const vpPayrollRes = await request(app)
      .get('/api/hr/payroll?month=10&year=2026')
      .set('Authorization', `Bearer ${tokens.vicePrincipal}`);
    expect(vpPayrollRes.status).toBe(403);

    // (b) Tạp vụ (role='guard', position='cleaner') bị chặn 403 trên API Trực cổng Bảo vệ, trong khi Bảo vệ cổng ('security') vào 200
    const cleanerGateRes = await request(app)
      .get('/api/guard/dashboard')
      .set('Authorization', `Bearer ${tokens.cleanerStaff}`);
    expect(cleanerGateRes.status).toBe(403);

    const securityGateRes = await request(app)
      .get('/api/guard/dashboard')
      .set('Authorization', `Bearer ${tokens.securityGuard}`);
    expect(securityGateRes.status).toBe(200);

    // (c) Bảo vệ cổng & Tạp vụ đều gửi được Phiếu bổ sung chấm công cá nhân (vì hệ thống không chấm công Web thủ công)
    const workDayKey = getWorkDate(new Date());
    const guardCorrectionRes = await request(app)
      .post('/api/timekeeping/corrections')
      .set('Authorization', `Bearer ${tokens.securityGuard}`)
      .send({
        workDate: workDayKey,
        adjustmentType: 'MISSING_CHECK_IN',
        requestedTime: '07:00',
        reason: 'Máy chấm công cổng chính mất điện lúc 07h00 sáng'
      });
    expect([200, 201]).toContain(guardCorrectionRes.status);

    // (d) Kế toán xem được danh sách lớp & dữ liệu học phí (/api/finance/invoices, /api/finance/students), nhưng bị cách ly 403 khỏi hồ sơ y tế học sinh (/api/students & /api/students/:id)
    const accClassRes = await request(app)
      .get('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.accountant}`);
    expect(accClassRes.status).toBe(200);

    const accTuitionRes = await request(app)
      .get('/api/finance/invoices')
      .set('Authorization', `Bearer ${tokens.accountant}`);
    expect(accTuitionRes.status).toBe(200);

    const accFinStudentsRes = await request(app)
      .get('/api/finance/students')
      .set('Authorization', `Bearer ${tokens.accountant}`);
    expect(accFinStudentsRes.status).toBe(200);

    const accStuListRes = await request(app)
      .get('/api/students')
      .set('Authorization', `Bearer ${tokens.accountant}`);
    expect(accStuListRes.status).toBe(403);

    const anyStu = await Student.findOne({ tenantId: tenant._id }).lean();
    const accStuDetailRes = await request(app)
      .get(`/api/students/${anyStu._id}`)
      .set('Authorization', `Bearer ${tokens.accountant}`);
    expect(accStuDetailRes.status).toBe(403);
  });
});

