'use strict';

/**
 * @fileoverview [P1-6] Kiểm thử tự động tính nhất quán toàn hệ thống cho Lớp học 0 học sinh (vd: LP2A):
 * - Admin / Continuity: `5/5` lớp có học sinh ổn định, `1` lớp chưa có học sinh (không báo 5/6 lệch).
 * - Hiệu trưởng / Staffing: `0` lớp thiếu GV (không tính lớp 0 học sinh là thiếu GV), mẫu số điểm danh là `5` (0/5 khớp 5 lớp chưa điểm danh).
 * - Bếp / DailyServingPlan: Lớp `LP2A` có `attendanceComplete: false`, `emptyStatusLabel: 'Chưa có học sinh'`, `nonEmptyClassesCount: 5`.
 */

const mongoose = require('mongoose');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const Employee = require('../src/models/zone2_hr/Employee');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const { getStaffingSnapshot } = require('../src/services/staffingService');
const { analyzeClassroomContinuity } = require('../src/modules/teacher-continuity');
const { calculateDailyServingPlan } = require('../src/services/nutritionService');

describe('[P1-6] Zero-Student Classroom Consistency Across Admin, Principal, Attendance & Kitchen', () => {
  let tenant;

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/kindexa_test_p1_6');
    }
  });

  beforeEach(async () => {
    tenant = await Tenant.create({
      name: 'Trường Mầm non Kiểm thử P1-6',
      code: `P16-${Date.now()}`,
      status: 'active'
    });
  });

  afterEach(async () => {
    if (tenant?._id) {
      await Promise.all([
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

  test('5 lớp có học sinh & đủ GV + 1 lớp LP2A trống (0 HS, 0 GV) hiển thị đồng nhất trên mọi trang', async () => {
    const enrolledClasses = [];
    for (let i = 1; i <= 5; i += 1) {
      const teacherUser = await User.create({
        tenantId: tenant._id,
        username: `gv_p16_${i}_${Date.now()}`,
        passwordHash: 'hash',
        role: 'teacher',
        status: 'active',
        profile: { fullName: `Giáo viên ${i}` },
        employeeInfo: { position: 'teacher' }
      });
      await Employee.create({
        tenantId: tenant._id,
        userId: teacherUser._id,
        employeeCode: `NV-P16-${i}`,
        fullName: `Giáo viên ${i}`,
        position: 'teacher',
        payrollRole: 'teacher',
        status: 'active'
      });
      const cls = await Classroom.create({
        tenantId: tenant._id,
        name: `LP1${String.fromCharCode(64 + i)}`,
        ageGroup: '3-4',
        schoolYear: '2026-2027',
        status: 'active',
        homeroomTeacherId: teacherUser._id,
        teachers: [{ teacherId: teacherUser._id, teacherName: `Giáo viên ${i}`, role: 'homeroom' }]
      });
      await Student.create({
        tenantId: tenant._id,
        studentCode: `HS-P16-${i}-${Date.now()}`,
        fullName: `Bé Lớp ${i}`,
        birthDate: new Date('2023-04-10'),
        gender: 'female',
        classroomId: cls._id,
        status: 'enrolled'
      });
      enrolledClasses.push(cls);
    }

    // Lớp thứ 6: LP2A có 0 học sinh và chưa gán giáo viên
    const emptyClass = await Classroom.create({
      tenantId: tenant._id,
      name: 'LP2A',
      ageGroup: '4-5',
      schoolYear: '2026-2027',
      status: 'active'
    });

    const mondayDate = '2026-12-21';

    // 1. Admin / Continuity Overview: 5/5 lớp có học sinh ổn định, 1 lớp chưa có học sinh, 0 cảnh báo thiếu GV
    const continuity = await analyzeClassroomContinuity({
      tenantFilter: { tenantId: tenant._id },
      dateKey: mondayDate
    });
    expect(continuity.alerts).toHaveLength(0);
    expect(continuity.summary.totalClassrooms).toBe(6);
    expect(continuity.summary.enrolledClassroomsCount).toBe(5);
    expect(continuity.summary.emptyClassroomsCount).toBe(1);
    expect(continuity.summary.healthyCount).toBe(5);
    const lp2aContinuity = continuity.classrooms.find((c) => String(c.classroomId) === String(emptyClass._id));
    expect(lp2aContinuity.statusHeadline).toBe('Chưa có học sinh');

    // 2. Principal / HR Staffing Snapshot: 0 lớp thiếu GV (LP2A mang quotaStatus='empty', không bị báo thiếu GV)
    const staffing = await getStaffingSnapshot(mondayDate, { tenantId: tenant._id, user: { tenantId: tenant._id, role: 'principal' } });
    expect(staffing.teacherShortages).toHaveLength(0);
    expect(staffing.missingTeacherTotal).toBe(0);
    const lp2aStaffing = staffing.classrooms.find((c) => String(c._id) === String(emptyClass._id));
    expect(lp2aStaffing.quotaStatus).toBe('empty');
    expect(lp2aStaffing.emptyStatusLabel).toBe('Chưa có học sinh');

    // 3. Kitchen Daily Serving Plan: LP2A KHÔNG được báo attendanceComplete=true ("Điểm danh đủ"), mẫu số là 5 lớp
    const kitchenPlan = await calculateDailyServingPlan(mondayDate, null, tenant._id);
    expect(kitchenPlan.nonEmptyClassesCount).toBe(5);
    expect(kitchenPlan.unmarkedClassesCount).toBe(5);
    expect(kitchenPlan.confirmedClassesCount).toBe(0);
    const lp2aKitchen = kitchenPlan.classBreakdown.find((c) => String(c.classroomId) === String(emptyClass._id));
    expect(lp2aKitchen.hasEnrolledStudents).toBe(false);
    expect(lp2aKitchen.attendanceComplete).toBe(false);
    expect(lp2aKitchen.emptyStatusLabel).toBe('Chưa có học sinh');
  });
});
