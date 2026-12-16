'use strict';

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
process.env.SAAS_MODE = 'phase1e';

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const assembleSaasApp = require('../src/saas/assembleSaasApp');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const Employee = require('../src/models/zone2_hr/Employee');
const PlatformAdmin = require('../src/models/zone1_system/PlatformAdmin');

describe('Đăng nhập bằng Email cho mọi vai trò (Admin trường, HR, Giáo viên, Phụ huynh & SuperAdmin)', () => {
  let replSet;
  let app;
  let passHash;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' }
    });
    await mongoose.connect(replSet.getUri());
    passHash = await bcrypt.hash('123456', 10);
    app = assembleSaasApp({ saasMode: 'phase1e' });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      Tenant.deleteMany({}),
      User.deleteMany({}),
      Employee.deleteMany({}),
      PlatformAdmin.deleteMany({})
    ]);
  });

  test('1. Admin trường & HR đăng nhập bằng Email (không phân biệt hoa/thường) cả khi không nhập Mã trường', async () => {
    const tenant = await Tenant.create({
      code: 'HANGHAI-NAM',
      name: 'Hàng Hải Việt Nam',
      status: 'active',
      contactEmail: 'vao@gmail.com'
    });

    await User.insertMany([
      {
        tenantId: tenant._id,
        username: 'admin_hanghainam',
        passwordHash: passHash,
        role: 'admin',
        status: 'active',
        profile: { fullName: 'Đồng Văn Rồng', email: 'vao@gmail.com' }
      },
      {
        tenantId: tenant._id,
        username: 'dophuongthao',
        passwordHash: passHash,
        role: 'hr',
        status: 'active',
        profile: { fullName: 'Đỗ Phương Thảo', email: 'dovankhoa091@gmail.com' }
      }
    ]);

    const adminRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'VAO@Gmail.com', password: '123456' })
      .expect(200);
    expect(adminRes.body.user.username).toBe('admin_hanghainam');
    expect(adminRes.body.tenant.code).toBe('HANGHAI-NAM');

    const hrRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'dovankhoa091@gmail.com', password: '123456' })
      .expect(200);
    expect(hrRes.body.user.username).toBe('dophuongthao');
    expect(hrRes.body.user.role).toBe('hr');
  });

  test('2. Fallback thông minh: Đăng nhập bằng Email lưu tại Tenant.contactEmail hoặc Employee.email khi User.profile.email đang trống', async () => {
    const tenant = await Tenant.create({
      code: 'SAOMAI',
      name: 'Trường Mầm non Sao Mai',
      status: 'active',
      contactEmail: 'contact.saomai@gmail.com'
    });

    const [adminWithoutProfileEmail, teacherWithoutProfileEmail] = await User.insertMany([
      {
        tenantId: tenant._id,
        username: 'admin_saomai',
        passwordHash: passHash,
        role: 'admin',
        status: 'active',
        profile: { fullName: 'Admin Sao Mai', email: '' }
      },
      {
        tenantId: tenant._id,
        username: 'gv_saomai_01',
        passwordHash: passHash,
        role: 'teacher',
        status: 'active',
        profile: { fullName: 'Cô Lan', email: '' }
      }
    ]);

    await Employee.create({
      tenantId: tenant._id,
      userId: teacherWithoutProfileEmail._id,
      employeeCode: '1',
      fullName: 'Cô Lan',
      email: 'colan.gv@gmail.com',
      position: 'teacher',
      payrollRole: 'teacher',
      status: 'active'
    });

    const resAdmin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'contact.saomai@gmail.com', password: '123456' })
      .expect(200);
    expect(String(resAdmin.body.user._id)).toBe(String(adminWithoutProfileEmail._id));

    const resTeacher = await request(app)
      .post('/api/auth/login')
      .send({ username: 'colan.gv@gmail.com', password: '123456' })
      .expect(200);
    expect(resTeacher.body.user.username).toBe('gv_saomai_01');
  });

  test('3. SuperAdmin nền tảng đăng nhập bằng Email (kể cả pendingEmailAddress)', async () => {
    await PlatformAdmin.create({
      username: 'admin',
      fullName: 'SuperAdmin',
      email: '',
      pendingEmailAddress: 'super.kindexa@gmail.com',
      passwordHash: passHash,
      totpSecret: 'encrypted-placeholder',
      twoFactorEnabled: false,
      status: 'active'
    });

    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'SUPER.KINDEXA@gmail.com', password: '123456' })
      .expect(200);
    expect(res.body.isSuperAdmin).toBe(true);
  });
});
