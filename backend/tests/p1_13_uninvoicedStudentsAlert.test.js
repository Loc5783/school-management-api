'use strict';

/**
 * @fileoverview [P1-13] Kiểm thử cảnh báo học sinh chưa có phiếu học phí trong kỳ (`GET /api/reports/finance`):
 * Khi trường có nhiều học sinh đang theo học nhưng mới phát hành 1 phiếu (vd: 1/3 hoặc 1/201),
 * API trả về chính xác `coverage: { totalEnrolledStudents, invoicedStudentsCount, uninvoicedStudentsCount, uninvoicedStudents }`.
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-p1-13-jwt-secret-key-at-least-32-chars';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
process.env.SAAS_MODE = 'phase1e';

const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const assembleSaasApp = require('../src/saas/assembleSaasApp');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const TuitionFee = require('../src/models/zone4_finance/TuitionFee');

describe('[P1-13] Uninvoiced Students Coverage Alert in Finance Report', () => {
  let mongod;
  let app;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    app = assembleSaasApp();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  test('Trả về đúng số lượng đã phát hành 1/3 học sinh, còn 2 học sinh chưa có phiếu kèm danh sách chi tiết', async () => {
    const tenant = await Tenant.create({
      code: 'TRG-P113',
      name: 'Trường Mầm non P1-13',
      status: 'active',
      enabledModules: ['students', 'classrooms', 'finance', 'reports']
    });

    const accountant = await User.create({
      tenantId: tenant._id,
      username: 'ketoan_p113',
      passwordHash: '$2b$10$abcdefghijklmnopqrstuv1234567890123456789012345678901',
      role: 'accountant',
      status: 'active',
      profile: { fullName: 'Trương Thế Anh' }
    });

    const cls = await Classroom.create({
      tenantId: tenant._id,
      code: 'LP1A',
      name: 'Lớp 1A',
      fullName: 'Lớp Mầm 1A',
      ageGroup: '3-4',
      schoolYear: '2026-2027',
      capacity: 30,
      status: 'active'
    });

    const [s1, s2, s3] = await Student.create([
      {
        tenantId: tenant._id,
        studentCode: '26270001',
        fullName: 'Nguyễn Minh An',
        birthDate: new Date('2022-05-10'),
        gender: 'male',
        classroomId: cls._id,
        className: 'LP1A',
        status: 'enrolled'
      },
      {
        tenantId: tenant._id,
        studentCode: '26270002',
        fullName: 'Trần Bảo Châu',
        birthDate: new Date('2022-07-15'),
        gender: 'female',
        classroomId: cls._id,
        className: 'LP1A',
        status: 'enrolled'
      },
      {
        tenantId: tenant._id,
        studentCode: '26270003',
        fullName: 'Lê Gia Huy',
        birthDate: new Date('2022-09-20'),
        gender: 'male',
        classroomId: cls._id,
        className: 'LP1A',
        status: 'enrolled'
      }
    ]);

    await TuitionFee.create({
      tenantId: tenant._id,
      studentId: s1._id,
      studentName: s1.fullName,
      classroomId: cls._id,
      className: 'LP1A',
      period: '12-2026',
      tuitionBase: 1500000,
      mealFee: 600000,
      totalAmount: 2100000,
      paidAmount: 0,
      status: 'unpaid',
      dueDate: new Date('2026-12-10')
    });

    const token = generateSchoolUserToken(accountant, tenant);
    const res = await request(app)
      .get('/api/reports/finance?period=12-2026')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body.data.coverage).toMatchObject({
      totalEnrolledStudents: 3,
      invoicedStudentsCount: 1,
      uninvoicedStudentsCount: 2
    });
    const missingCodes = res.body.data.coverage.uninvoicedStudents.map((s) => s.studentCode);
    expect(missingCodes).toEqual(['26270003', '26270002']);
    expect(missingCodes).not.toContain('26270001');
  });
});
