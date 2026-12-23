'use strict';

/**
 * @fileoverview Kiểm thử tích hợp cho chức năng SuperAdmin Dọn dữ liệu phát sinh,
 * Xóa trắng dữ liệu trường (1 hoặc nhiều trường), Xóa vĩnh viễn trường học,
 * Chốt chặn cảnh báo xác thực đa lớp & Nhật ký Kiểm toán lưu Người làm + Thời gian + Địa chỉ IP.
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_at_least_32_characters_long_2026!';

const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const assembleSaasApp = require('../src/saas/assembleSaasApp');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const PlatformAdmin = require('../src/models/zone1_system/PlatformAdmin');
const PlatformAuditLog = require('../src/models/zone1_system/PlatformAuditLog');
const Employee = require('../src/models/zone2_hr/Employee');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const StudentAttendance = require('../src/models/zone3_school/StudentAttendance');
const TuitionFee = require('../src/models/zone4_finance/TuitionFee');
const { hashPassword } = require('../src/utils/passwordHash');
const { generatePlatformAdminToken } = require('../src/saas/utils/saasJwt');

describe('SuperAdmin School Data Clean, Wipe Blank, Permanent Delete & IP Audit Trail', () => {
  jest.setTimeout(30000);
  let replSet;
  let app;
  let superAdmin;
  let superToken;
  let opsAdminToken;
  let pwdHash;
  let schoolA;
  let schoolB;
  let schoolC;

  const SUPER_PASS = 'SuperAdmin#AnToan2026';
  const CLIENT_IP = '203.113.152.88';

  const seedSchoolFullDataset = async (code, name, suffix) => {
    const tenant = await Tenant.create({
      code,
      name,
      status: 'active',
      campuses: [{ code: 'CS-CHINH', name: 'Cơ sở chính', isActive: true }],
      quotas: { maxCampuses: 5, maxStudents: 500, maxStaff: 100 }
    });

    const [rootAdmin, teacherUser, parentUser] = await User.create([
      { tenantId: tenant._id, username: `admin_${suffix}`, passwordHash: pwdHash, role: 'admin', status: 'active', profile: { fullName: `Quản trị ${name}`, phone: `091100001${suffix}`, email: `admin.${suffix}@kindexa.vn` } },
      { tenantId: tenant._id, username: `gv_${suffix}`, passwordHash: pwdHash, role: 'teacher', status: 'active', profile: { fullName: `Giáo viên ${name}`, phone: `091200001${suffix}`, email: `gv.${suffix}@kindexa.vn` } },
      { tenantId: tenant._id, username: `ph_${suffix}`, passwordHash: pwdHash, role: 'parent', status: 'active', profile: { fullName: `Phụ huynh ${name}`, phone: `091300001${suffix}` } }
    ]);

    await Employee.create({
      tenantId: tenant._id, userId: teacherUser._id, employeeCode: `NV-${suffix}`,
      fullName: `Giáo viên ${name}`, role: 'teacher', phone: `091200001${suffix}`, email: `gv.${suffix}@kindexa.vn`, status: 'active'
    });

    const classroom = await Classroom.create({
      tenantId: tenant._id, name: `LP1-${suffix}`, fullName: `Lớp 1 ${suffix}`, ageGroup: '3-4', maxSize: 30, schoolYear: '2026-2027'
    });

    const student = await Student.create({
      tenantId: tenant._id, studentCode: `HS260${suffix}`, fullName: `Bé Ngoan ${suffix}`,
      birthDate: new Date('2022-05-10T00:00:00.000Z'), gender: 'male', classroomId: classroom._id,
      className: classroom.name, parentName: `Phụ huynh ${name}`, parentPhone: `091300001${suffix}`
    });

    await Promise.all([
      StudentAttendance.create({
        tenantId: tenant._id, studentId: student._id, studentName: student.fullName,
        classroomId: classroom._id, className: classroom.name, attendDate: new Date('2026-12-22T00:00:00.000Z'),
        attendanceDateKey: '2026-12-22', status: 'present'
      }),
      TuitionFee.create({
        tenantId: tenant._id, studentId: student._id, studentName: student.fullName,
        classroomId: classroom._id, className: classroom.name, period: '12-2026',
        tuitionBase: 1800000, mealFee: 600000, totalAmount: 2400000, dueDate: new Date('2026-12-25T00:00:00.000Z'), status: 'unpaid'
      })
    ]);

    return { tenant, rootAdmin, teacherUser, parentUser, classroom, student };
  };

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' }
    });
    await mongoose.connect(replSet.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });

    pwdHash = await hashPassword(SUPER_PASS);

    superAdmin = await PlatformAdmin.create({
      username: 'superadmin_khoa',
      email: 'khoa.root@kindexa.vn',
      fullName: 'Đỗ Văn Khoa (SuperAdmin)',
      passwordHash: pwdHash,
      totpSecret: 'JBSWY3DPEHPK3PXP',
      role: 'platform_lead',
      status: 'active'
    });
    superToken = generatePlatformAdminToken(superAdmin);

    const opsAdmin = await PlatformAdmin.create({
      username: 'support_viewer',
      email: 'ops@kindexa.vn',
      fullName: 'Vận hành Hỗ trợ',
      passwordHash: pwdHash,
      totpSecret: 'JBSWY3DPEHPK3PXQ',
      role: 'platform_support',
      status: 'active'
    });
    opsAdminToken = generatePlatformAdminToken(opsAdmin);

    schoolA = (await seedSchoolFullDataset('TRG-DEMO-A', 'Mầm non Thử nghiệm A', '1')).tenant;
    schoolB = (await seedSchoolFullDataset('TRG-REAL-B', 'Mầm non Chính thức B', '2')).tenant;
    schoolC = (await seedSchoolFullDataset('TRG-DEMO-C', 'Mầm non Thử nghiệm C', '3')).tenant;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
  });

  test('1. Xem trước quy mô dữ liệu bị ảnh hưởng chính xác mà không làm thay đổi DB', async () => {
    const res = await request(app)
      .post('/api/multi-school/schools/purge-preview')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ schoolIds: [String(schoolA._id)] });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.impactCounts).toMatchObject({
      rootAdmins: 1,
      staffAndBranchAccounts: 1,
      parentAccounts: 1,
      employees: 1,
      classrooms: 1,
      students: 1,
      tuitionInvoices: 1,
      studentAttendances: 1
    });
  });

  test('2. Chặn chặt chẽ khi sai vai trò, sai mật khẩu SuperAdmin, sai mã xác nhận hoặc xóa vĩnh viễn nhiều trường', async () => {
    const forbiddenRes = await request(app)
      .post('/api/multi-school/schools/purge')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        schoolIds: [String(schoolA._id)],
        mode: 'CLEAN_TRANSACTIONS',
        confirmText: 'TRG-DEMO-A',
        reason: 'Kiểm tra phân quyền',
        superAdminPassword: SUPER_PASS
      });
    expect(forbiddenRes.status).toBe(403);

    const wrongPassRes = await request(app)
      .post('/api/multi-school/schools/purge')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        schoolIds: [String(schoolA._id)],
        mode: 'CLEAN_TRANSACTIONS',
        confirmText: 'TRG-DEMO-A',
        reason: 'Nhập sai mật khẩu xác nhận',
        superAdminPassword: 'WrongPassword123!'
      });
    expect(wrongPassRes.status).toBe(401);

    const wrongCodeRes = await request(app)
      .post('/api/multi-school/schools/purge')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        schoolIds: [String(schoolA._id)],
        mode: 'CLEAN_TRANSACTIONS',
        confirmText: 'SAI-MA',
        reason: 'Nhập sai mã trường xác nhận',
        superAdminPassword: SUPER_PASS
      });
    expect(wrongCodeRes.status).toBe(422);

    const multiDeleteRes = await request(app)
      .post('/api/multi-school/schools/purge')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        schoolIds: [String(schoolA._id), String(schoolC._id)],
        mode: 'DELETE_SCHOOL',
        confirmText: 'XOA TRANG',
        reason: 'Cố xóa vĩnh viễn nhiều trường cùng lúc',
        superAdminPassword: SUPER_PASS
      });
    expect(multiDeleteRes.status).toBe(422);

    expect(await Student.countDocuments({ tenantId: schoolA._id })).toBe(1);
    expect(await TuitionFee.countDocuments({ tenantId: schoolA._id })).toBe(1);
  });

  test('3. CLEAN_TRANSACTIONS dọn sạch giao dịch phát sinh nhưng giữ nguyên Học sinh, Lớp, Nhân sự & Tài khoản', async () => {
    const res = await request(app)
      .post('/api/multi-school/schools/purge')
      .set('Authorization', `Bearer ${superToken}`)
      .set('X-Forwarded-For', `${CLIENT_IP}, 10.0.0.2`)
      .set('User-Agent', 'Jest-SuperAdmin-Browser/1.0')
      .send({
        schoolIds: [String(schoolA._id)],
        mode: 'CLEAN_TRANSACTIONS',
        confirmText: 'TRG-DEMO-A',
        reason: 'Dọn dữ liệu giao dịch test đợt 1',
        superAdminPassword: SUPER_PASS
      });

    expect(res.status).toBe(200);
    expect(await TuitionFee.countDocuments({ tenantId: schoolA._id })).toBe(0);
    expect(await StudentAttendance.countDocuments({ tenantId: schoolA._id })).toBe(0);
    // Dữ liệu danh mục gốc & tài khoản của trường A phải còn nguyên
    expect(await Student.countDocuments({ tenantId: schoolA._id })).toBe(1);
    expect(await Classroom.countDocuments({ tenantId: schoolA._id })).toBe(1);
    expect(await Employee.countDocuments({ tenantId: schoolA._id })).toBe(1);
    expect(await User.countDocuments({ tenantId: schoolA._id })).toBe(3);
    // Trường B chính thức tuyệt đối không bị ảnh hưởng
    expect(await TuitionFee.countDocuments({ tenantId: schoolB._id })).toBe(1);
    expect(await StudentAttendance.countDocuments({ tenantId: schoolB._id })).toBe(1);
  });

  test('4. WIPE_BLANK xóa trắng đồng loạt nhiều trường (A & C), chỉ giữ lại vỏ Trường và Admin trường gốc', async () => {
    const res = await request(app)
      .post('/api/multi-school/schools/purge')
      .set('Authorization', `Bearer ${superToken}`)
      .set('X-Forwarded-For', CLIENT_IP)
      .send({
        schoolIds: [String(schoolA._id), String(schoolC._id)],
        mode: 'WIPE_BLANK',
        confirmText: 'XOA TRANG',
        reason: 'Xóa trắng các trường thử nghiệm để bàn giao mới',
        superAdminPassword: SUPER_PASS
      });

    expect(res.status).toBe(200);
    expect(res.body.data.schoolCount).toBe(2);

    for (const wipedId of [schoolA._id, schoolC._id]) {
      expect(await Tenant.findById(wipedId)).not.toBeNull();
      expect(await Student.countDocuments({ tenantId: wipedId })).toBe(0);
      expect(await Classroom.countDocuments({ tenantId: wipedId })).toBe(0);
      expect(await Employee.countDocuments({ tenantId: wipedId })).toBe(0);
      const remainingUsers = await User.find({ tenantId: wipedId }).lean();
      expect(remainingUsers).toHaveLength(1);
      expect(remainingUsers[0].role).toBe('admin');
      expect(remainingUsers[0].authVersion).toBeGreaterThanOrEqual(1);
    }

    // Trường B chính thức vẫn còn nguyên 100%
    expect(await Student.countDocuments({ tenantId: schoolB._id })).toBe(1);
    expect(await User.countDocuments({ tenantId: schoolB._id })).toBe(3);
  });

  test('5. DELETE_SCHOOL xóa vĩnh viễn trường A & 100% tài khoản, và Nhật ký SuperAdmin lưu đầy đủ Ai làm + Thời gian + Địa chỉ IP', async () => {
    const delRes = await request(app)
      .delete(`/api/multi-school/schools/${schoolA._id}`)
      .set('Authorization', `Bearer ${superToken}`)
      .set('X-Forwarded-For', CLIENT_IP)
      .set('User-Agent', 'Chrome/131.0 KindexaAdmin')
      .send({
        confirmText: 'TRG-DEMO-A',
        reason: 'Xóa hẳn trường demo TRG-DEMO-A không còn sử dụng',
        superAdminPassword: SUPER_PASS
      });

    expect(delRes.status).toBe(200);
    expect(await Tenant.findById(schoolA._id)).toBeNull();
    expect(await User.countDocuments({ tenantId: schoolA._id })).toBe(0);
    // Trường B vẫn an toàn tuyệt đối
    expect(await Tenant.findById(schoolB._id)).not.toBeNull();
    expect(await User.countDocuments({ tenantId: schoolB._id })).toBe(3);

    // Kiểm tra API Nhật ký Cấp Hệ thống lọc theo Địa chỉ IP
    const auditRes = await request(app)
      .get('/api/multi-school/audit-logs')
      .query({ search: CLIENT_IP })
      .set('Authorization', `Bearer ${superToken}`);

    expect(auditRes.status).toBe(200);
    const logs = auditRes.body.data || [];
    const actions = logs.map((l) => l.action);
    expect(actions).toEqual(
      expect.arrayContaining(['CLEAN_SCHOOL_TRANSACTIONS', 'WIPE_SCHOOL_BLANK', 'DELETE_SCHOOL_PERMANENTLY'])
    );

    const deleteLog = logs.find((l) => l.action === 'DELETE_SCHOOL_PERMANENTLY');
    expect(deleteLog).toMatchObject({
      actorUsername: 'superadmin_khoa',
      actorFullName: 'Đỗ Văn Khoa (SuperAdmin)',
      ipAddress: CLIENT_IP,
      userAgent: 'Chrome/131.0 KindexaAdmin'
    });
    expect(deleteLog.occurredAt).toBeTruthy();
    expect(deleteLog.details.code).toBe('TRG-DEMO-A');
    expect(deleteLog.details.reason).toContain('Xóa hẳn trường demo TRG-DEMO-A');

    // Kiểm tra trực tiếp trong DB PlatformAuditLog vẫn tồn tại bất biến sau khi Tenant đã xóa
    const persistedCount = await PlatformAuditLog.countDocuments({ ipAddress: CLIENT_IP });
    expect(persistedCount).toBe(4); // 1 CLEAN + 2 WIPE (A & C) + 1 DELETE (A)
  });
});
