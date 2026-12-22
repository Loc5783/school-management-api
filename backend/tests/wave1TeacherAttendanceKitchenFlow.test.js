'use strict';

/**
 * @fileoverview Kiểm thử tích hợp Đợt 1–2:
 * 1. Phân công 1 Giáo viên chủ nhiệm + N (>5) Giáo viên phụ (hỗ trợ GV phụ đứng nhiều lớp & tài khoản User chưa có hồ sơ Employee).
 * 2. Học sinh ra về sớm (< 13:30) tích "Cắt suất ăn xế chiều" (`skipAfternoonSnack`) tự động trừ suất ăn xế Bếp và báo Bếp.
 * 3. Chốt sổ bếp cuối ngày độc lập theo từng phân hiệu (`campusCode`) kèm chụp ảnh `studentMealSnapshot` và không khóa phân hiệu khác.
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.PLATFORM_JWT_SECRET = 'platform-test-secret-long-enough-for-superadmin-12345';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(60000);

const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const assembleSaasApp = require('../src/saas/assembleSaasApp');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');

const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const Notification = require('../src/models/zone1_system/Notification');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const StudentAttendance = require('../src/models/zone3_school/StudentAttendance');
const PickupRecord = require('../src/models/zone3_school/PickupRecord');
const Dish = require('../src/models/zone5_nutrition/Dish');
const Menu = require('../src/models/zone5_nutrition/Menu');
const MealServing = require('../src/models/zone5_nutrition/MealServing');
const KitchenDayClosing = require('../src/models/zone5_nutrition/KitchenDayClosing');
const { getWorkDate, addWorkDays } = require('../src/utils/dateHelpers');

const app = assembleSaasApp({ saasMode: 'phase1e' });

let mongoServer;
let tenant;
let adminUser;
let chefUser;
let homeroomA;
let homeroomB;
let supportTeachers = [];
let classMain;
let classBranch2;

const authHeader = (user) => ({ Authorization: `Bearer ${generateSchoolUserToken(user, tenant)}` });

const getMondayOfDate = (ymd) => {
  const dt = new Date(`${ymd}T00:00:00.000Z`);
  const offset = (dt.getUTCDay() + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - offset);
  return dt.toISOString().slice(0, 10);
};

beforeAll(async () => {
  mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

beforeEach(async () => {
  await Promise.all([
    Tenant.deleteMany({}),
    User.deleteMany({}),
    Notification.deleteMany({}),
    Classroom.deleteMany({}),
    Student.deleteMany({}),
    StudentAttendance.deleteMany({}),
    PickupRecord.deleteMany({}),
    Dish.deleteMany({}),
    Menu.deleteMany({}),
    MealServing.deleteMany({}),
    KitchenDayClosing.deleteMany({})
  ]);

  tenant = await Tenant.create({
    code: 'MN-KINDEXA-W1',
    name: 'Trường Mầm non Kindexa',
    status: 'active',
    campuses: [
      { code: 'CS-CHINH', name: 'Cơ sở chính', isActive: true },
      { code: 'PH-02', name: 'Phân hiệu 2', isActive: true }
    ]
  });

  [adminUser, chefUser, homeroomA, homeroomB] = await User.create([
    { tenantId: tenant._id, username: 'admin_w1', passwordHash: 'hash', role: 'admin', profile: { fullName: 'Admin Trường' }, status: 'active' },
    { tenantId: tenant._id, username: 'chef_w1', passwordHash: 'hash', role: 'chef', profile: { fullName: 'Bếp trưởng' }, status: 'active' },
    { tenantId: tenant._id, username: 'gvcn_a', passwordHash: 'hash', role: 'teacher', profile: { fullName: 'Cô Chủ nhiệm A' }, status: 'active' },
    { tenantId: tenant._id, username: 'gvcn_b', passwordHash: 'hash', role: 'teacher', profile: { fullName: 'Cô Chủ nhiệm B' }, status: 'active' }
  ]);

  // Tạo 6 giáo viên phụ (chỉ có User active, chưa có bản ghi Employee riêng)
  supportTeachers = await User.create(
    Array.from({ length: 6 }, (_, i) => ({
      tenantId: tenant._id,
      username: `gv_phu_${i + 1}`,
      passwordHash: 'hash',
      role: 'teacher',
      profile: { fullName: `Cô Phụ Lớp ${i + 1}` },
      status: 'active'
    }))
  );

  [classMain, classBranch2] = await Classroom.create([
    {
      tenantId: tenant._id,
      name: 'Mầm 1A',
      campus: 'Cơ sở chính',
      campusCode: 'CS-CHINH',
      ageGroup: '3-4',
      schoolYear: '2026-2027',
      status: 'active'
    },
    {
      tenantId: tenant._id,
      name: 'Chồi 2B',
      campus: 'Phân hiệu 2',
      campusCode: 'PH-02',
      ageGroup: '4-5',
      schoolYear: '2026-2027',
      status: 'active'
    }
  ]);
});

describe('Nâng cấp Phân công 1 GVCN + N GV Phụ & Khép vòng Điểm danh - Bếp theo Phân hiệu', () => {
  test('1. Cho phép gán 1 GVCN + 6 GV phụ (>5), cho phép GV phụ hỗ trợ nhiều lớp nhưng chặn trùng GVCN (409)', async () => {
    const res1 = await request(app)
      .put(`/api/v1/classrooms/${classMain._id}/homeroom-teacher`)
      .set(authHeader(adminUser))
      .send({
        teacherId: String(homeroomA._id),
        supportTeacherIds: supportTeachers.map((t) => String(t._id))
      });

    expect(res1.status).toBe(200);
    expect(res1.body.data.teachers).toHaveLength(7);
    expect(res1.body.data.teachers.filter((t) => t.role === 'homeroom')).toHaveLength(1);
    expect(res1.body.data.teachers.filter((t) => t.role === 'support')).toHaveLength(6);

    // Cùng các GV phụ đó được hỗ trợ thêm lớp Chồi 2B mà không bị chặn 409
    const res2 = await request(app)
      .put(`/api/v1/classrooms/${classBranch2._id}/homeroom-teacher`)
      .set(authHeader(adminUser))
      .send({
        teacherId: String(homeroomB._id),
        supportTeacherIds: [String(supportTeachers[0]._id), String(supportTeachers[1]._id)]
      });
    expect(res2.status).toBe(200);
    expect(res2.body.data.teachers.filter((t) => t.role === 'support')).toHaveLength(2);

    // Nhưng gán homeroomA làm GVCN đồng thời cho Chồi 2B trong cùng năm học phải bị chặn 409
    const conflictRes = await request(app)
      .put(`/api/v1/classrooms/${classBranch2._id}/homeroom-teacher`)
      .set(authHeader(adminUser))
      .send({
        teacherId: String(homeroomA._id),
        supportTeacherIds: []
      });
    expect(conflictRes.status).toBe(409);
  });

  test('2. Trẻ ra về sớm tích skipAfternoonSnack tự trừ suất xế chiều & chốt sổ Phân hiệu 1 không khóa Phân hiệu 2', async () => {
    const today = getWorkDate();
    const monday = getMondayOfDate(today);
    const sunday = addWorkDays(monday, 6);
    const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
      new Date(`${today}T00:00:00.000Z`).getUTCDay()
    ];

    // Gán GVCN cho 2 lớp ở 2 phân hiệu
    await request(app)
      .put(`/api/v1/classrooms/${classMain._id}/homeroom-teacher`)
      .set(authHeader(adminUser))
      .send({ teacherId: String(homeroomA._id), supportTeacherIds: [] });
    await request(app)
      .put(`/api/v1/classrooms/${classBranch2._id}/homeroom-teacher`)
      .set(authHeader(adminUser))
      .send({ teacherId: String(homeroomB._id), supportTeacherIds: [] });

    const [stu1, stu2, stuBranch2] = await Student.create([
      {
        tenantId: tenant._id,
        studentCode: 'HS-M1',
        fullName: 'Bé Minh Anh',
        birthDate: new Date('2022-05-10'),
        gender: 'female',
        classroomId: classMain._id,
        className: classMain.name,
        campus: 'Cơ sở chính',
        campusCode: 'CS-CHINH',
        status: 'enrolled',
        parents: [{ fullName: 'Mẹ Minh Anh', phone: '0901234567', relationship: 'mother', isPrimary: true }]
      },
      { tenantId: tenant._id, studentCode: 'HS-M2', fullName: 'Bé Gia Huy', birthDate: new Date('2022-06-12'), gender: 'male', classroomId: classMain._id, className: classMain.name, campus: 'Cơ sở chính', campusCode: 'CS-CHINH', status: 'enrolled' },
      { tenantId: tenant._id, studentCode: 'HS-P2', fullName: 'Bé Bảo Ngọc', birthDate: new Date('2021-09-02'), gender: 'female', classroomId: classBranch2._id, className: classBranch2.name, campus: 'Phân hiệu 2', campusCode: 'PH-02', status: 'enrolled' }
    ]);

    const dish = await Dish.create({
      tenantId: tenant._id,
      name: 'Cháo thịt bằm bí đỏ',
      category: 'main_course',
      calories: 250
    });

    await Menu.create([classMain, classBranch2].map((cls) => ({
      tenantId: tenant._id,
      classroomId: cls._id,
      className: cls.name,
      weekNumber: 50,
      startDate: new Date(`${monday}T00:00:00.000Z`),
      endDate: new Date(`${sunday}T00:00:00.000Z`),
      status: 'published',
      days: [{
        dayOfWeek: weekday,
        lunch: { mainDishes: [{ dishId: dish._id, dishName: dish.name }] },
        afternoonSnack: { items: [{ dishId: dish._id, dishName: dish.name }] }
      }]
    })));

    // Điểm danh có mặt cả 2 bé tại Cơ sở chính và 1 bé tại Phân hiệu 2
    await request(app)
      .post('/api/v1/attendance/bulk')
      .set(authHeader(homeroomA))
      .send({
        classroomId: String(classMain._id),
        attendDate: today,
        records: [
          { studentId: String(stu1._id), status: 'present' },
          { studentId: String(stu2._id), status: 'present' }
        ],
        upsertExisting: true
      })
      .expect(201);

    await request(app)
      .post('/api/v1/attendance/bulk')
      .set(authHeader(homeroomB))
      .send({
        classroomId: String(classBranch2._id),
        attendDate: today,
        records: [{ studentId: String(stuBranch2._id), status: 'present' }],
        upsertExisting: true
      })
      .expect(201);

    // Bé Minh Anh về sớm lúc trưa và tích Cắt suất ăn xế chiều (skipAfternoonSnack: true)
    const handoverRes = await request(app)
      .post('/api/v1/pickups/direct-handover')
      .set(authHeader(homeroomA))
      .send({
        studentId: String(stu1._id),
        pickerFullName: 'Mẹ Minh Anh',
        pickerRelation: 'Mẹ',
        skipAfternoonSnack: true
      });
    expect(handoverRes.status).toBe(201);

    // Kiểm tra kế hoạch suất ăn Cơ sở chính: Bữa trưa vẫn 2 suất, Bữa xế chiều còn 1 suất
    const planRes = await request(app)
      .get(`/api/v1/nutrition/servings/daily?date=${today}&campus=CS-CHINH`)
      .set(authHeader(chefUser));
    expect(planRes.status).toBe(200);
    expect(planRes.body.data.totalsByMeal.lunch.kitchenServings).toBe(2);
    expect(planRes.body.data.totalsByMeal.afternoonSnack.kitchenServings).toBe(1);
    expect(planRes.body.data.totalsByMeal.afternoonSnack.earlyCheckoutSkipCount).toBe(1);

    // Bếp đã nhận thông báo với link trỏ thẳng về '/kitchen'
    const chefNotif = await Notification.findOne({ tenantId: tenant._id, recipientId: chefUser._id, link: '/kitchen' }).lean();
    expect(chefNotif).toBeTruthy();

    // Khép vòng Nấu -> Giao -> Lớp ký nhận cho Cơ sở chính và chốt sổ Cơ sở chính
    await request(app).put(`/api/v1/nutrition/servings/operations/${classMain._id}/cooked`).set(authHeader(chefUser)).send({ date: today, count: 2 }).expect(200);
    await request(app).put(`/api/v1/nutrition/servings/operations/${classMain._id}/delivered`).set(authHeader(chefUser)).send({ date: today, count: 2 }).expect(200);
    await request(app).put(`/api/v1/nutrition/servings/operations/${classMain._id}/received`).set(authHeader(homeroomA)).send({ date: today, count: 2 }).expect(200);

    const closeRes = await request(app)
      .post('/api/v1/nutrition/servings/reconciliation/close')
      .set(authHeader(chefUser))
      .send({
        date: today,
        campus: 'CS-CHINH',
        leftoverCookedCount: 0,
        disposedCookedCount: 0,
        note: 'Chốt sổ bếp Cơ sở chính cuối ngày đầy đủ'
      });
    expect(closeRes.status).toBe(201);

    const closingDoc = await KitchenDayClosing.findOne({ tenantId: tenant._id, dateKey: today, campusCode: 'CS-CHINH' }).lean();
    expect(closingDoc).toBeTruthy();
    expect(closingDoc.studentMealSnapshot).toHaveLength(2);
    const snapStu1 = closingDoc.studentMealSnapshot.find((s) => String(s.studentId) === String(stu1._id));
    const snapStu2 = closingDoc.studentMealSnapshot.find((s) => String(s.studentId) === String(stu2._id));
    expect(snapStu1.ateLunch).toBe(true);
    expect(snapStu1.ateAfternoonSnack).toBe(false);
    expect(snapStu2.ateLunch).toBe(true);
    expect(snapStu2.ateAfternoonSnack).toBe(true);

    // Phân hiệu 2 (PH-02) chưa chốt sổ vẫn xác nhận báo suất sáng bình thường, không bị khóa nhầm bởi CS-CHINH!
    const branch2Report = await request(app)
      .post(`/api/v1/nutrition/servings/operations/${classBranch2._id}/report-morning`)
      .set(authHeader(homeroomB))
      .send({ date: today });
    expect(branch2Report.status).toBe(200);
  });
});
