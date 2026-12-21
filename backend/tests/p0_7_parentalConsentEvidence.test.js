'use strict';

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
process.env.SAAS_MODE = 'phase1e';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const request = require('supertest');
const assembleSaasApp = require('../src/saas/assembleSaasApp');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const { runParentalConsentAudit } = require('../src/scripts/auditBatchImportedParentalConsents');

describe('[P0-7] Parental Data Processing Consent: Separate Guardian vs Recorder & No Batch Auto-Consent', () => {
  let mongo;
  let app;
  let tenant;
  let principal;
  let classroom;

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
      name: 'Trường Mầm non P0-7',
      code: 'P07SCH',
      status: 'active',
      subscriptionStatus: 'active',
      enabledModules: ['students', 'classrooms', 'accounts']
    });

    principal = await User.create({
      tenantId: tenant._id,
      username: 'ht.p07',
      passwordHash: 'hashed',
      role: 'principal',
      status: 'active',
      profile: { fullName: 'Hiệu Trưởng FPT' }
    });

    classroom = await Classroom.create({
      tenantId: tenant._id,
      name: 'LP1A',
      academicYear: '2026-2027',
      ageGroup: '3-4',
      status: 'active'
    });
  });

  test('1. Batch Excel import confirmation defaults parentalConsent.consented=false and never stamps Principal as guardian', async () => {
    const token = generateSchoolUserToken(principal, tenant);

    const importRes = await request(app)
      .post('/api/students/excel/confirm')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'p07-batch-import-key-1')
      .send({
        classroomId: String(classroom._id),
        parentalConsent: true, // Kể cả client cũ gửi true ở cấp lô, server vẫn giữ consented: false khi từng dòng chưa có bằng chứng ký riêng
        students: [
          {
            fullName: 'Nguyễn Minh Khôi',
            birthDate: '2022-05-12',
            gender: 'male',
            parent1Name: 'Nguyễn Thị Lan',
            parent1Phone: '0912345678',
            parent1Relationship: 'mother'
          }
        ]
      });

    expect(importRes.status).toBe(201);
    const created = await Student.findOne({ tenantId: tenant._id, fullName: 'Nguyễn Minh Khôi' }).lean();
    expect(created).toBeTruthy();
    expect(created.parentalConsent.consented).toBe(false);
    expect(created.parentalConsent.guardianName).toBe('');
    expect(created.parentalConsent.consentedByName).toBe('');
  });

  test('2. Individual student creation stores guardianName, guardianRelationship, consentMethod, evidenceFileUrl separately from recordedByName', async () => {
    const token = generateSchoolUserToken(principal, tenant);

    const createRes = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fullName: 'Trần Bảo Ngọc',
        birthDate: '2022-08-20',
        gender: 'female',
        classroomId: String(classroom._id),
        parents: [{ fullName: 'Trần Văn Nam', phone: '0933444555', relationship: 'father' }],
        parentalConsent: {
          consented: true,
          guardianName: 'Trần Văn Nam',
          guardianRelationship: 'father',
          consentMethod: 'paper_enrollment_form',
          evidenceFileUrl: 'HS-2026-PHIEU-001'
        }
      });

    expect(createRes.status).toBe(201);
    const pc = createRes.body.data.parentalConsent;
    expect(pc.consented).toBe(true);
    expect(pc.guardianName).toBe('Trần Văn Nam');
    expect(pc.guardianRelationship).toBe('father');
    expect(pc.consentMethod).toBe('paper_enrollment_form');
    expect(pc.evidenceFileUrl).toBe('HS-2026-PHIEU-001');
    expect(pc.recordedByName).toBe('Hiệu Trưởng FPT');
    expect(pc.consentedByName).toBe('Trần Văn Nam');
  });

  test('3. Dry-run audit script identifies legacy excel_batch_verified records without mutating DB', async () => {
    await Student.create({
      tenantId: tenant._id,
      classroomId: classroom._id,
      className: classroom.name,
      studentCode: '26270701',
      fullName: 'Bé Lô Excel Cũ',
      birthDate: new Date('2022-03-10'),
      gender: 'male',
      status: 'enrolled',
      parents: [{ fullName: 'Mẹ Bé Lô Cũ', phone: '0944555666', relationship: 'mother' }],
      parentalConsent: {
        consented: true,
        consentedAt: new Date(),
        consentedByUserId: principal._id,
        consentedByName: 'Hiệu Trưởng FPT',
        consentMethod: 'excel_batch_verified'
      }
    });

    const dryReport = await runParentalConsentAudit({ apply: false });
    expect(dryReport.mode).toBe('DRY_RUN');
    expect(dryReport.batchOrStaffStampedCount).toBe(1);
    expect(dryReport.modifiedCount).toBe(0);

    const unchanged = await Student.findOne({ studentCode: '26270701' }).lean();
    expect(unchanged.parentalConsent.consented).toBe(true);
  });
});
