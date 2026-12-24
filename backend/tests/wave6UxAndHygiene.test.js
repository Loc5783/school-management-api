'use strict';

/**
 * Bộ kiểm thử tự động Wave 6 (`UI-11`, `BUG-23`):
 * - `UI-11`: Phụ huynh gửi duyệt người đón ủy quyền kèm ảnh chân dung nén `data:image/jpeg;base64,...` thành công.
 * - `BUG-23`: Thông báo phát hành học phí hàng loạt toàn trường chỉ đếm số lớp thực sự có học sinh phát hành phiếu (không đếm lớp rỗng 0 học sinh).
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'wave6-test-jwt-secret-key-at-least-32-chars-long!!';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';

const mongoose = require('mongoose');
const request = require('supertest');
const testDbBootstrap = require('../src/saas/testDbBootstrap');
const createSaasApp = require('../src/saas/createSaasApp');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const Notification = require('../src/models/zone1_system/Notification');
const { formatChildLabel } = require('../src/utils/childNameFormatter');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');

let db;
let app;

beforeAll(async () => {
  db = await testDbBootstrap.startTestDb({
    instanceOpts: [{ dbName: 'kindexa_wave6_ux_hygiene_test' }]
  });
  app = createSaasApp({
    mongoUri: db.uri,
    connection: db.connection,
    saasMode: 'phase1e'
  });
});

afterAll(async () => {
  if (db) await db.stop();
});

afterEach(async () => {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
});

describe('Wave 6 — Mobile UX, Picker Portrait Upload & Accurate Tuition Toast', () => {
  test('[UI-11] Parent can submit authorized picker with compressed JPEG data URL portrait', async () => {
    const tenant = await Tenant.create({ code: 'TRG-W6-PK', name: 'Trường Đón Trẻ Wave 6', status: 'active' });
    const cls = await Classroom.create({ tenantId: tenant._id, name: 'MGN-W6', ageGroup: '3-4', schoolYear: '2026-2027', status: 'active' });
    const child = await Student.create({
      tenantId: tenant._id,
      studentCode: '26276001',
      fullName: 'Bé Minh Khôi',
      birthDate: new Date('2022-04-12'),
      gender: 'male',
      classroomId: cls._id,
      className: cls.name,
      status: 'enrolled'
    });
    const parent = await User.create({
      tenantId: tenant._id,
      username: 'ph_wave6',
      passwordHash: 'Hash@123456',
      role: 'parent',
      status: 'active',
      profile: { fullName: 'Mẹ Minh Khôi' },
      parentInfo: { studentIds: [child._id] }
    });

    const token = generateSchoolUserToken(parent, tenant);
    const tinyJpegDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP///////////////9k=';
    const res = await request(app)
      .post('/api/student-profile-change-requests')
      .set('Authorization', `Bearer ${token}`)
      .send({
        studentId: String(child._id),
        changes: {
          authorizedPickers: [
            {
              fullName: 'Ông Ngoại Nguyễn Hùng',
              phone: '0912345678',
              relationship: 'Ông',
              identityCard: '1234',
              photoURL: tinyJpegDataUrl
            }
          ]
        }
      });

    expect(res.status).toBe(201);
    expect(res.body.data.changes.authorizedPickers[0].photoURL).toBe(tinyJpegDataUrl);
  });

  test('[BUG-23] Bulk tuition issuance counts only classrooms that actually received invoices', async () => {
    const tenant = await Tenant.create({ code: 'TRG-W6-FIN', name: 'Trường Học Phí Wave 6', status: 'active' });
    const accountant = await User.create({
      tenantId: tenant._id,
      username: 'kt_wave6',
      passwordHash: 'Hash@123456',
      role: 'accountant',
      status: 'active',
      profile: { fullName: 'Kế toán Wave 6' }
    });
    const [activeClass, _emptyClass] = await Classroom.create([
      { tenantId: tenant._id, name: 'QA-MGN1', ageGroup: '3-4', schoolYear: '2026-2027', status: 'active' },
      { tenantId: tenant._id, name: 'QA-MGL2', ageGroup: '5-6', schoolYear: '2026-2027', status: 'active' }
    ]);
    const students = await Student.create([
      { tenantId: tenant._id, studentCode: '26276101', fullName: 'Bé Lớp 1A', birthDate: new Date('2022-03-01'), gender: 'male', classroomId: activeClass._id, className: activeClass.name, status: 'enrolled' },
      { tenantId: tenant._id, studentCode: '26276102', fullName: 'Bé Lớp 1B', birthDate: new Date('2022-04-01'), gender: 'female', classroomId: activeClass._id, className: activeClass.name, status: 'enrolled' }
    ]);
    await User.create({
      tenantId: tenant._id,
      username: 'ph_fin_w6',
      passwordHash: 'Hash@123456',
      role: 'parent',
      status: 'active',
      profile: { fullName: 'Bố Bé Lớp 1A' },
      parentInfo: { studentIds: [students[0]._id] }
    });

    const token = generateSchoolUserToken(accountant, tenant);
    const res = await request(app)
      .post('/api/finance/tuition/bulk')
      .set('Authorization', `Bearer ${token}`)
      .send({
        applyToAll: true,
        notifyParents: true,
        period: '12-2026',
        tuitionBase: 2500000,
        mealFee: 1100000,
        busFee: 0,
        extraFee: 0,
        discount: 0,
        dueDate: '2026-12-30'
      });

    expect(res.status).toBe(201);
    expect(res.body.message).toContain('2 học sinh thuộc 1 lớp');

    const parentNotif = await Notification.findOne({ tenantId: tenant._id }).lean();
    expect(parentNotif).toBeTruthy();
    expect(parentNotif.message).toContain('của bé Lớp 1A:');
    expect(parentNotif.message).not.toMatch(/bé\s+Bé/i);
    expect(formatChildLabel('Bé Nguyễn Minh An')).toBe('bé Nguyễn Minh An');
    expect(formatChildLabel('Nguyễn Minh An', { capitalizePrefix: true })).toBe('Bé Nguyễn Minh An');
  });
});
