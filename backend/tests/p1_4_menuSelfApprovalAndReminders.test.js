'use strict';

/**
 * @fileoverview [P1-4] Kiểm thử tự động chính sách chặn tự duyệt thực đơn (4 mắt),
 * giải trình bắt buộc >= 20 ký tự + AuditLog khi Hiệu trưởng/Admin tự duyệt,
 * và nhắc việc khi tuần hiện tại / tuần sau chưa có thực đơn `published`.
 */

const mongoose = require('mongoose');
const {
  MIN_SELF_APPROVAL_REASON_LENGTH,
  validateMenuSelfApproval,
  resolveActorMenuSelfApprovalEligibility,
  recordMenuSelfApprovalAudit,
  computeMenuScheduleReminders
} = require('../src/services/menuApprovalPolicyService');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const Employee = require('../src/models/zone2_hr/Employee');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const Menu = require('../src/models/zone5_nutrition/Menu');
const AuditLog = require('../src/models/zone1_system/AuditLog');
const { startOfWorkDate, addWorkDays } = require('../src/utils/dateHelpers');

describe('[P1-4] Menu Self-Approval 4-Eyes Policy & Weekly Menu Schedule Reminders', () => {
  let tenant;

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/kindexa_test_p1_4');
    }
  });

  beforeEach(async () => {
    tenant = await Tenant.create({
      name: 'Trường Mầm non Kiểm thử P1-4',
      code: `P14-${Date.now()}`,
      status: 'active'
    });
  });

  afterEach(async () => {
    if (tenant?._id) {
      await Promise.all([
        AuditLog.deleteMany({ tenantId: tenant._id }),
        Menu.deleteMany({ tenantId: tenant._id }),
        Student.deleteMany({ tenantId: tenant._id }),
        Classroom.deleteMany({ tenantId: tenant._id }),
        Employee.deleteMany({ tenantId: tenant._id }),
        User.deleteMany({ tenantId: tenant._id }),
        Tenant.deleteOne({ _id: tenant._id })
      ]);
    }
  });

  afterAll(async () => {
    await mongoose.disconnect();
  });

  test('1. Chặn Phó Hiệu trưởng (vice_principal) và Quản lý chuyên môn tự phê duyệt thực đơn do mình lập (HTTP 403)', async () => {
    const vpUser = await User.create({
      tenantId: tenant._id,
      username: `vp_p14_${Date.now()}`,
      passwordHash: 'hash',
      role: 'principal',
      profile: { fullName: 'Phó Hiệu trưởng A' },
      employeeInfo: { position: 'vice_principal' }
    });
    await Employee.create({
      tenantId: tenant._id,
      userId: vpUser._id,
      employeeCode: 'NV-VP01',
      fullName: 'Phó Hiệu trưởng A',
      position: 'vice_principal',
      payrollRole: 'principal',
      status: 'active'
    });

    const eligibility = await resolveActorMenuSelfApprovalEligibility(vpUser, { tenantId: tenant._id });
    expect(eligibility.canSelfApproveWithReason).toBe(false);

    const check = validateMenuSelfApproval({
      user: vpUser,
      eligibility,
      menu: { createdBy: vpUser._id },
      approvalNote: 'Tự duyệt dù có ghi chú dài hơn hai mươi ký tự'
    });
    expect(check.allowed).toBe(false);
    expect(check.statusCode).toBe(403);
    expect(check.code).toBe('MENU_SELF_APPROVAL_FORBIDDEN');
  });

  test('2. Hiệu trưởng toàn trường (principal) tự duyệt bắt buộc có lý do >= 20 ký tự (422 nếu thiếu) và ghi AuditLog', async () => {
    const principalUser = await User.create({
      tenantId: tenant._id,
      username: `ht_p14_${Date.now()}`,
      passwordHash: 'hash',
      role: 'principal',
      profile: { fullName: 'Hiệu trưởng B' },
      employeeInfo: { position: 'principal' }
    });

    const eligibility = await resolveActorMenuSelfApprovalEligibility(principalUser, { tenantId: tenant._id });
    expect(eligibility.canSelfApproveWithReason).toBe(true);

    const shortCheck = validateMenuSelfApproval({
      user: principalUser,
      eligibility,
      menu: { createdBy: principalUser._id },
      approvalNote: 'Quá ngắn'
    });
    expect(shortCheck.allowed).toBe(false);
    expect(shortCheck.statusCode).toBe(422);
    expect(shortCheck.code).toBe('MENU_SELF_APPROVAL_REASON_REQUIRED');

    const validReason = 'Trường nhỏ chưa có Bếp trưởng nhập liệu riêng nên Hiệu trưởng lập và tự thẩm định.';
    expect(validReason.length).toBeGreaterThanOrEqual(MIN_SELF_APPROVAL_REASON_LENGTH);

    const validCheck = validateMenuSelfApproval({
      user: principalUser,
      eligibility,
      menu: { createdBy: principalUser._id },
      approvalNote: validReason
    });
    expect(validCheck.allowed).toBe(true);
    expect(validCheck.isSelfApproval).toBe(true);

    const fakeMenuId = new mongoose.Types.ObjectId();
    await recordMenuSelfApprovalAudit({
      req: { tenantId: tenant._id, user: principalUser },
      menu: { _id: fakeMenuId, weekNumber: 52, className: 'Lớp Mầm 1' },
      approvalNote: validReason,
      siblingCount: 2
    });

    const logs = await AuditLog.find({ tenantId: tenant._id, action: 'MENU_SELF_APPROVED_WITH_REASON' }).lean();
    expect(logs).toHaveLength(1);
    expect(logs[0].reason).toBe(validReason);
  });

  test('3. Nhắc việc tự động khi tuần hiện tại đang pending_approval và tuần tới chưa có thực đơn công bố', async () => {
    const cls = await Classroom.create({
      tenantId: tenant._id,
      name: 'LP1A',
      ageGroup: '3-4',
      schoolYear: '2026-2027',
      status: 'active'
    });
    await Student.create({
      tenantId: tenant._id,
      studentCode: `HS-${Date.now()}`,
      fullName: 'Bé An',
      birthDate: new Date('2023-05-10'),
      gender: 'male',
      classroomId: cls._id,
      status: 'enrolled'
    });

    // Giả lập chiều Thứ Hai 21/12/2026: tuần này có menu pending_approval, tuần tới (28/12) chưa lập
    const monday21Dec = '2026-12-21';
    await Menu.create({
      tenantId: tenant._id,
      classroomId: cls._id,
      className: 'LP1A',
      schoolYear: '2026-2027',
      weekNumber: 52,
      startDate: startOfWorkDate(monday21Dec),
      endDate: startOfWorkDate(addWorkDays(monday21Dec, 4)),
      status: 'pending_approval',
      days: []
    });

    const reminders = await computeMenuScheduleReminders({
      tenantFilter: { tenantId: tenant._id },
      now: new Date('2026-12-21T08:30:00Z')
    });

    expect(reminders).toHaveLength(2);
    expect(reminders[0]).toMatchObject({
      key: 'current_week_unapproved',
      severity: 'urgent',
      weekStart: '2026-12-21',
      pendingApprovalClassesCount: 1
    });
    expect(reminders[1]).toMatchObject({
      key: 'next_week_unapproved',
      severity: 'warning',
      weekStart: '2026-12-28',
      notCreatedClassesCount: 1
    });
  });
});
