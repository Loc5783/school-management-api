'use strict';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../src/models/zone1_system/Tenant');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const StudentAttendance = require('../src/models/zone3_school/StudentAttendance');
const { calculateDailyServingPlan } = require('../src/services/nutritionService');

describe('[P0-3] An toàn màn hình Bếp khi chưa hoàn tất điểm danh sáng', () => {
  let mongoServer;
  let tenant;
  let classA;
  let classB;
  let allergicStudent;
  let normalStudentA;
  let normalStudentB;
  const TEST_DATE = '2026-12-21';

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    tenant = await Tenant.create({
      name: 'Trường Mầm non Kiểm thử P0-3',
      code: 'TEST-P03',
      status: 'active'
    });

    classA = await Classroom.create({
      tenantId: tenant._id,
      name: 'MGB-A',
      fullName: 'Lớp Mẫu giáo bé A',
      ageGroup: '3-4',
      maxSize: 25,
      schoolYear: '2026-2027',
      status: 'active'
    });

    classB = await Classroom.create({
      tenantId: tenant._id,
      name: 'MGL-B',
      fullName: 'Lớp Mẫu giáo lớn B',
      ageGroup: '5-6',
      maxSize: 25,
      schoolYear: '2026-2027',
      status: 'active'
    });

    allergicStudent = await Student.create({
      tenantId: tenant._id,
      studentCode: '26270301',
      fullName: 'Bé Dị Ứng Tôm Dự Kiến',
      birthDate: new Date('2022-05-10'),
      gender: 'female',
      classroomId: classA._id,
      className: classA.name,
      status: 'enrolled',
      allergies: [{ allergen: 'Tôm biển', severity: 'severe' }],
      parents: [{ fullName: 'Mẹ Bé 1', phone: '0913000301', relationship: 'mother', isPrimary: true }]
    });

    normalStudentA = await Student.create({
      tenantId: tenant._id,
      studentCode: '26270302',
      fullName: 'Bé Bình Thường A',
      birthDate: new Date('2022-06-15'),
      gender: 'male',
      classroomId: classA._id,
      className: classA.name,
      status: 'enrolled',
      parents: [{ fullName: 'Bố Bé 2', phone: '0913000302', relationship: 'father', isPrimary: true }]
    });

    normalStudentB = await Student.create({
      tenantId: tenant._id,
      studentCode: '26270303',
      fullName: 'Bé Bình Thường B',
      birthDate: new Date('2021-04-20'),
      gender: 'male',
      classroomId: classB._id,
      className: classB.name,
      status: 'enrolled',
      parents: [{ fullName: 'Mẹ Bé 3', phone: '0913000303', relationship: 'mother', isPrimary: true }]
    });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  beforeEach(async () => {
    await StudentAttendance.deleteMany({ tenantId: tenant._id });
  });

  test('1. Khi chưa lớp nào điểm danh -> báo cảnh báo "Chưa đủ dữ liệu: còn 3 trẻ chưa điểm danh" và vẫn liệt kê trẻ dị ứng dự kiến theo sĩ số', async () => {
    const plan = await calculateDailyServingPlan(TEST_DATE, null, tenant._id);

    expect(plan.allNonEmptyClassesAttended).toBe(false);
    expect(plan.totalUnmarkedStudents).toBe(3);
    expect(plan.unmarkedClassesCount).toBe(2);
    expect(plan.allergyCardStatus.state).toBe('incomplete_attendance');
    expect(plan.allergyCardStatus.isSafeToDeclareNoAlert).toBe(false);
    expect(plan.allergyCardStatus.message).toBe('Chưa đủ dữ liệu: còn 3 trẻ chưa điểm danh');

    // Trẻ dị ứng vẫn phải có mặt trong danh sách dự kiến theo sĩ số dù chưa điểm danh
    expect(plan.expectedAllergyStudents).toHaveLength(1);
    expect(String(plan.expectedAllergyStudents[0].studentId)).toBe(String(allergicStudent._id));
    expect(plan.expectedAllergyStudents[0].attendanceState).toBe('unmarked');
  });

  test('2. Khi Lớp A đã điểm danh (bé dị ứng nghỉ học) nhưng Lớp B chưa điểm danh -> VẪN báo "Chưa đủ dữ liệu: còn 1 trẻ chưa điểm danh", KHÔNG được báo "Không có cảnh báo"', async () => {
    await StudentAttendance.create([
      {
        tenantId: tenant._id,
        studentId: allergicStudent._id,
        studentName: allergicStudent.fullName,
        classroomId: classA._id,
        className: classA.name,
        attendDate: new Date(`${TEST_DATE}T01:00:00.000Z`),
        attendanceDateKey: TEST_DATE,
        status: 'absent'
      },
      {
        tenantId: tenant._id,
        studentId: normalStudentA._id,
        studentName: normalStudentA.fullName,
        classroomId: classA._id,
        className: classA.name,
        attendDate: new Date(`${TEST_DATE}T01:00:00.000Z`),
        attendanceDateKey: TEST_DATE,
        status: 'present',
        checkInTime: new Date(`${TEST_DATE}T01:05:00.000Z`)
      }
    ]);

    const plan = await calculateDailyServingPlan(TEST_DATE, null, tenant._id);
    expect(plan.allNonEmptyClassesAttended).toBe(false);
    expect(plan.totalUnmarkedStudents).toBe(1);
    expect(plan.allergyCardStatus.message).toBe('Chưa đủ dữ liệu: còn 1 trẻ chưa điểm danh');
    expect(plan.allergyCardStatus.isSafeToDeclareNoAlert).toBe(false);
  });

  test('3. Câu "Không có cảnh báo dị ứng hôm nay" CHỈ hiện khi mọi lớp có học sinh đã điểm danh xong 100% và không có trẻ dị ứng nào đi học', async () => {
    // Tạo thêm 1 lớp rỗng 0 học sinh để đảm bảo lớp 0 học sinh không làm kẹt trạng thái hoàn tất
    await Classroom.create({
      tenantId: tenant._id,
      name: 'EMPTY-C',
      fullName: 'Lớp Mới Chưa Xếp Trẻ',
      ageGroup: '3-4',
      maxSize: 20,
      schoolYear: '2026-2027',
      status: 'active'
    });

    await StudentAttendance.create([
      {
        tenantId: tenant._id,
        studentId: allergicStudent._id,
        studentName: allergicStudent.fullName,
        classroomId: classA._id,
        className: classA.name,
        attendDate: new Date(`${TEST_DATE}T01:00:00.000Z`),
        attendanceDateKey: TEST_DATE,
        status: 'absent_permission'
      },
      {
        tenantId: tenant._id,
        studentId: normalStudentA._id,
        studentName: normalStudentA.fullName,
        classroomId: classA._id,
        className: classA.name,
        attendDate: new Date(`${TEST_DATE}T01:00:00.000Z`),
        attendanceDateKey: TEST_DATE,
        status: 'present',
        checkInTime: new Date(`${TEST_DATE}T01:05:00.000Z`)
      },
      {
        tenantId: tenant._id,
        studentId: normalStudentB._id,
        studentName: normalStudentB.fullName,
        classroomId: classB._id,
        className: classB.name,
        attendDate: new Date(`${TEST_DATE}T01:00:00.000Z`),
        attendanceDateKey: TEST_DATE,
        status: 'present',
        checkInTime: new Date(`${TEST_DATE}T01:06:00.000Z`)
      }
    ]);

    const plan = await calculateDailyServingPlan(TEST_DATE, null, tenant._id);
    expect(plan.allNonEmptyClassesAttended).toBe(true);
    expect(plan.totalUnmarkedStudents).toBe(0);
    expect(plan.allergyCardStatus.state).toBe('verified_safe');
    expect(plan.allergyCardStatus.isSafeToDeclareNoAlert).toBe(true);
    expect(plan.allergyCardStatus.message).toBe('Không có cảnh báo dị ứng hôm nay');
  });
});
