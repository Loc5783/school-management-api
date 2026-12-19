'use strict';

/**
 * @fileoverview Kiểm thử tích hợp luồng Thẻ từ RFID Học sinh (`attendanceCardId` + Hikvision `CardInfo` payload):
 * - Gán thẻ từ cho học sinh qua `PUT /api/v1/timekeeping/student-cards/:studentId`.
 * - Chặn trùng mã thẻ từ giữa 2 học sinh cùng trường (`409 DUPLICATE_STUDENT_CARD`), cho phép 2 trường khác nhau độc lập.
 * - Trả đúng `attendanceCardId`, `hasAttendanceCard`, `withStudentCardCount` trong `GET /api/v1/timekeeping/biometric-overview`.
 */

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-rfid-student-2026';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';

const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const assembleSaasApp = require('../../src/saas/assembleSaasApp');
const { generateSchoolUserToken } = require('../../src/saas/utils/saasJwt');

const Tenant = require('../../src/models/zone1_system/Tenant');
const User = require('../../src/models/zone1_system/User');
const Classroom = require('../../src/models/zone3_school/Classroom');
const Student = require('../../src/models/zone3_school/Student');

jest.setTimeout(60000);

describe('Student RFID Card Assignment & Biometric Overview Integration', () => {
  let replSet;
  let app;
  let tenantA;
  let tenantB;
  let adminTokenA;
  let studentA1;
  let studentA2;
  let studentB1;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(replSet.getUri());
    await Student.syncIndexes();
    app = assembleSaasApp({ saasMode: 'phase1e' });

    [tenantA, tenantB] = await Tenant.create([
      { name: 'Trường Mầm non RFID A', code: 'RFID-SCH-A', status: 'active' },
      { name: 'Trường Mầm non RFID B', code: 'RFID-SCH-B', status: 'active' }
    ]);

    const adminA = await User.create({
      tenantId: tenantA._id,
      username: 'admin_rfid_a',
      passwordHash: 'hashed',
      role: 'admin',
      status: 'active',
      profile: { fullName: 'Admin RFID A' }
    });

    adminTokenA = generateSchoolUserToken(adminA, tenantA);

    const [clsA, clsB] = await Classroom.create([
      { tenantId: tenantA._id, name: 'Lớp Mầm A1', ageGroup: '3-4', capacity: 30, schoolYear: '2026-2027', status: 'active' },
      { tenantId: tenantB._id, name: 'Lớp Mầm B1', ageGroup: '3-4', capacity: 30, schoolYear: '2026-2027', status: 'active' }
    ]);

    [studentA1, studentA2, studentB1] = await Student.create([
      { tenantId: tenantA._id, studentCode: '26270001', fullName: 'Bé Nguyễn An', birthDate: new Date('2022-05-10'), gender: 'male', classroomId: clsA._id, className: clsA.name, status: 'enrolled' },
      { tenantId: tenantA._id, studentCode: '26270002', fullName: 'Bé Trần Bình', birthDate: new Date('2022-06-12'), gender: 'female', classroomId: clsA._id, className: clsA.name, status: 'enrolled' },
      { tenantId: tenantB._id, studentCode: '26270001', fullName: 'Bé Lê Chi', birthDate: new Date('2022-04-08'), gender: 'female', classroomId: clsB._id, className: clsB.name, status: 'enrolled', attendanceCardId: '0008451999' }
    ]);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
  });

  test('Gán thẻ từ RFID cho học sinh, chặn trùng thẻ trong cùng trường và đồng bộ lên Biometric Overview', async () => {
    // 1. Gán mã thẻ từ trùng với trường B vẫn hợp lệ (cách ly đa trường)
    const assignRes = await request(app)
      .put(`/api/v1/timekeeping/student-cards/${studentA1._id}`)
      .set('Authorization', `Bearer ${adminTokenA}`)
      .send({ attendanceCardId: ' 0008451999 ' });

    expect(assignRes.status).toBe(200);
    expect(assignRes.body.data.attendanceCardId).toBe('0008451999');

    // 2. Gán trùng mã thẻ cho học sinh thứ 2 trong cùng trường A -> 409
    const dupRes = await request(app)
      .put(`/api/v1/timekeeping/student-cards/${studentA2._id}`)
      .set('Authorization', `Bearer ${adminTokenA}`)
      .send({ attendanceCardId: '0008451999' });

    expect(dupRes.status).toBe(409);
    expect(dupRes.body.code).toBe('DUPLICATE_STUDENT_CARD');

    // 3. Kiểm tra Biometric Overview trả về đúng số lượng thẻ từ học sinh
    const overviewRes = await request(app)
      .get('/api/v1/timekeeping/biometric-overview?subjectType=STUDENT')
      .set('Authorization', `Bearer ${adminTokenA}`);

    expect(overviewRes.status).toBe(200);
    expect(overviewRes.headers['content-security-policy']).toContain('https://static.cloudflareinsights.com');
    expect(overviewRes.headers['content-security-policy']).toContain('script-src-elem');
    expect(overviewRes.body.data.kpi.withStudentCardCount).toBe(1);
    const rowA1 = overviewRes.body.data.roster.find((r) => r.subjectId === String(studentA1._id));
    expect(rowA1).toBeTruthy();
    expect(rowA1.attendanceCardId).toBe('0008451999');
    expect(rowA1.hasAttendanceCard).toBe(true);

    // 4. Gỡ thẻ từ khi học sinh mất thẻ
    const clearRes = await request(app)
      .put(`/api/v1/timekeeping/student-cards/${studentA1._id}`)
      .set('Authorization', `Bearer ${adminTokenA}`)
      .send({ attendanceCardId: '' });

    expect(clearRes.status).toBe(200);
    expect(clearRes.body.data.attendanceCardId).toBe('');
    void studentB1;
  });
});
