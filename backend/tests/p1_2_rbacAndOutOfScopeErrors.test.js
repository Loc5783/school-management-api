'use strict';

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
process.env.SAAS_MODE = 'phase1e';

const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const request = require('supertest');
const assembleSaasApp = require('../src/saas/assembleSaasApp');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');

describe('[P1-2] Explicit 403 / 404 Handling & Out-of-Scope Student Profile Guard', () => {
  let mongo;
  let app;
  let tenant;
  let principal;
  let chef;
  let teacherA;
  let classA;
  let classB;
  let studentA;
  let studentB;

  const authHeader = (u) => ({ Authorization: `Bearer ${generateSchoolUserToken(u, tenant)}` });

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongo) await mongo.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      Tenant.deleteMany({}),
      User.deleteMany({}),
      Classroom.deleteMany({}),
      Student.deleteMany({})
    ]);

    tenant = await Tenant.create({
      name: 'Trường Mầm non P1-2',
      code: 'P12SCH',
      status: 'active',
      subscriptionStatus: 'active',
      enabledModules: ['accounts', 'students', 'classrooms', 'finance', 'nutrition']
    });

    [principal, chef, teacherA] = await User.create([
      {
        tenantId: tenant._id,
        username: 'ht.p12',
        passwordHash: 'hashed',
        role: 'principal',
        status: 'active',
        profile: { fullName: 'Hiệu Trưởng P12' }
      },
      {
        tenantId: tenant._id,
        username: 'bep.p12',
        passwordHash: 'hashed',
        role: 'chef',
        status: 'active',
        profile: { fullName: 'Bếp Trưởng P12' }
      },
      {
        tenantId: tenant._id,
        username: 'gv.classa',
        passwordHash: 'hashed',
        role: 'teacher',
        status: 'active',
        profile: { fullName: 'Cô Giáo Lớp A' }
      }
    ]);

    [classA, classB] = await Classroom.create([
      {
        tenantId: tenant._id,
        name: 'LP1A',
        academicYear: '2026-2027',
        ageGroup: '3-4',
        status: 'active',
        homeroomTeacherId: teacherA._id,
        teachers: [{ teacherId: teacherA._id, teacherName: 'Cô Giáo Lớp A', role: 'homeroom' }]
      },
      {
        tenantId: tenant._id,
        name: 'LP1B',
        academicYear: '2026-2027',
        ageGroup: '4-5',
        status: 'active'
      }
    ]);

    [studentA, studentB] = await Student.create([
      {
        tenantId: tenant._id,
        classroomId: classA._id,
        className: 'LP1A',
        studentCode: '26271201',
        fullName: 'Bé Thuộc Lớp Cô A',
        birthDate: new Date('2022-04-10'),
        gender: 'female',
        status: 'enrolled'
      },
      {
        tenantId: tenant._id,
        classroomId: classB._id,
        className: 'LP1B',
        studentCode: '26271202',
        fullName: 'Bé Lớp Khác LP1B',
        birthDate: new Date('2021-07-15'),
        gender: 'male',
        status: 'enrolled'
      }
    ]);
  });

  test('1. API returns explicit 403 when Principal accesses /accounts or Chef accesses /students & /finance', async () => {
    const principalAccounts = await request(app)
      .get('/api/system/accounts')
      .set(authHeader(principal));
    expect(principalAccounts.status).toBe(403);

    const chefStudents = await request(app)
      .get('/api/students')
      .set(authHeader(chef));
    expect(chefStudents.status).toBe(403);

    const chefFinance = await request(app)
      .get('/api/finance/invoices')
      .set(authHeader(chef));
    expect(chefFinance.status).toBe(403);
  });

  test('2. Teacher gets 200 on own-class student and clear 403 on out-of-scope class student', async () => {
    const ownClassRes = await request(app)
      .get(`/api/students/${studentA._id}`)
      .set(authHeader(teacherA));
    expect(ownClassRes.status).toBe(200);
    expect(ownClassRes.body.data.fullName).toBe('Bé Thuộc Lớp Cô A');

    const otherClassRes = await request(app)
      .get(`/api/students/${studentB._id}`)
      .set(authHeader(teacherA));
    expect(otherClassRes.status).toBe(403);
    expect(otherClassRes.body.message).toMatch(/không có quyền xem thông tin học sinh này/i);
  });

  test('3. Frontend routing & StudentDetail guard render 403/404 pages and do not fire secondary APIs before getStudent resolves', () => {
    const appSource = fs.readFileSync(
      path.resolve(__dirname, '../../frontend/src/App.jsx'),
      'utf8'
    );
    const statusPagesSource = fs.readFileSync(
      path.resolve(__dirname, '../../frontend/src/components/routing/RouteStatusPages.jsx'),
      'utf8'
    );
    const studentDetailSource = fs.readFileSync(
      path.resolve(__dirname, '../../frontend/src/pages/StudentDetail.jsx'),
      'utf8'
    );

    // App.jsx render ForbiddenPage cho RBAC và NotFoundPage cho wildcard '*', giữ '/' cho HomeRedirect
    expect(appSource).toContain('<Route path="/" element={<HomeRedirect />} />');
    expect(appSource).toContain('<Route path="*" element={<NotFoundPage />} />');
    expect(appSource).toContain('<ForbiddenPage />');
    expect(statusPagesSource).toContain('Bạn không có quyền xem trang này');

    // StudentDetail.jsx gọi getStudent tuần tự TRƯỚC getStudentTransferHistory
    const idxPrimary = studentDetailSource.indexOf('await getStudent(requestedId)');
    const idxSecondary = studentDetailSource.indexOf('getStudentTransferHistory(requestedId)');
    expect(idxPrimary).toBeGreaterThan(0);
    expect(idxSecondary).toBeGreaterThan(idxPrimary);
  });
});
