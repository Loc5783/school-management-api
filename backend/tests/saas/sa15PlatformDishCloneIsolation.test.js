'use strict';

/**
 * Kiểm thử UAT SA-15 — Kho Dinh dưỡng Quốc gia.
 *
 * Kịch bản: Trường TRG-HOAMI đã nhân bản 1 món riêng từ Kho Quốc gia. Super Admin sửa ghi chú
 * dinh dưỡng của món gốc. Kỳ vọng:
 * - Món gốc trong Kho Quốc gia được cập nhật cho toàn hệ thống (Bếp trưởng thấy ghi chú mới).
 * - Bản nhân bản riêng của trường GIỮ NGUYÊN công thức / ghi chú / dinh dưỡng tùy chỉnh.
 * - Bếp trưởng không thể sửa trực tiếp món gốc của Kho Quốc gia.
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.PLATFORM_JWT_SECRET = 'platform-test-secret-long-enough-for-superadmin-12345';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(90000);

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const assembleSaasApp = require('../../src/saas/assembleSaasApp');
const PlatformAdmin = require('../../src/models/zone1_system/PlatformAdmin');
const Dish = require('../../src/models/zone5_nutrition/Dish');
const { generatePlatformAdminToken } = require('../../src/saas/utils/saasJwt');

describe('SA-15: Sửa món chuẩn Kho Quốc gia không ảnh hưởng bản nhân bản riêng của trường', () => {
  let mongoServer;
  let app;
  let superToken;
  let chefToken;
  let tenantId;
  const schoolCode = 'TRG-HOAMI';

  beforeAll(async () => {
    mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(mongoServer.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });

    const superAdmin = await PlatformAdmin.create({
      username: 'admin_sa15',
      passwordHash: await bcrypt.hash('SuperAdmin@2026Strong!', 10),
      totpSecret: 'JBSWY3DPEHPK3PXP',
      role: 'platform_lead',
      status: 'active'
    });
    superToken = generatePlatformAdminToken(superAdmin);

    const createSchoolRes = await request(app)
      .post('/api/multi-school/schools')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: schoolCode,
        name: 'Trường Mầm non Họa Mi Kindexa',
        address: '125 Hoàng Quốc Việt, Cầu Giấy, Hà Nội',
        contactPhone: '02438886868',
        contactEmail: 'vanphong@hoami.edu.vn',
        representativeName: 'Nguyễn Thị Minh Tâm',
        maxCampuses: 3,
        maxStudents: 300,
        maxEmployees: 80,
        adminUsername: 'admin_hoami',
        adminPassword: 'SchoolAdmin@2026',
        adminFullName: 'Quản trị Trường Họa Mi',
        adminEmail: 'admin@hoami.edu.vn'
      });
    expect(createSchoolRes.status).toBe(201);
    tenantId = createSchoolRes.body.data.school._id;

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin_hoami', password: 'SchoolAdmin@2026', schoolCode });
    expect(adminLogin.status).toBe(200);

    // Tạo Bếp trưởng của trường TRG-HOAMI
    const createChef = await request(app)
      .post('/api/hr/employees')
      .set('Authorization', `Bearer ${adminLogin.body.token}`)
      .send({
        employeeCode: 'NV-BEP01',
        fullName: 'Đỗ Phương Thảo',
        position: 'chef',
        phone: '0907777777',
        email: 'bep@hoami.edu.vn',
        idCard: '001190007777',
        salaryConfig: { baseSalary: 9000000 },
        createAccount: true,
        accountUsername: 'bep_thao',
        accountPassword: 'MatKhau@2026',
        accountRole: 'chef'
      });
    expect(createChef.status).toBe(201);

    const chefLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'bep_thao', password: 'MatKhau@2026', schoolCode });
    expect(chefLogin.status).toBe(200);
    chefToken = chefLogin.body.token;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  test('Món gốc cập nhật toàn hệ thống, bản nhân bản của trường giữ nguyên công thức riêng', async () => {
    // Bước 0: Super Admin tạo 1 món chuẩn trong Kho Quốc gia (DB test không seed sẵn)
    const createOriginRes = await request(app)
      .post('/api/multi-school/nutrition/dishes')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        name: 'Cháo thịt bằm bí đỏ chuẩn SA15',
        category: 'main_course',
        nutritionSourceMode: 'manual',
        servingSizeGram: 250,
        calories: 210,
        protein: 10,
        fat: 6,
        carbs: 29,
        recipe: 'Công thức chuẩn quốc gia phiên bản 1.',
        nutritionQualityNote: 'Ghi chú chuẩn ban đầu.'
      });
    expect(createOriginRes.status).toBe(201);
    const listRes = await request(app)
      .get('/api/multi-school/nutrition/dishes')
      .set('Authorization', `Bearer ${superToken}`);
    expect(listRes.status).toBe(200);
    const origin = listRes.body.data.find((d) => String(d._id) === String(createOriginRes.body.data._id));
    expect(origin).toBeTruthy();
    const originSnapshot = await Dish.findById(origin._id).lean();

    // Bước 1 (điều kiện tiên quyết): Bếp trưởng nhân bản món về trường với công thức tùy chỉnh
    const customRecipe = 'Công thức riêng Họa Mi: thêm bí đỏ nghiền, giảm muối còn 1/2.';
    const customNote = 'Ghi chú riêng của trường TRG-HOAMI — dùng cho nhóm 24-36 tháng.';
    const cloneRes = await request(app)
      .post(`/api/nutrition/dishes/${origin._id}/clone-to-school`)
      .set('Authorization', `Bearer ${chefToken}`)
      .send({ name: `${origin.name} - Họa Mi`, recipe: customRecipe, nutritionQualityNote: customNote });
    expect(cloneRes.status).toBe(201);
    const cloneId = cloneRes.body.data._id;
    const cloneBefore = await Dish.findById(cloneId).lean();
    expect(String(cloneBefore.tenantId)).toBe(String(tenantId));
    expect(cloneBefore.isSystemTemplate).toBe(false);
    expect(String(cloneBefore.sourceTemplateId)).toBe(String(origin._id));
    expect(cloneBefore.recipe).toBe(customRecipe);

    // Chốt chặn: Bếp trưởng KHÔNG được sửa trực tiếp món gốc của Kho Quốc gia
    const chefEditOrigin = await request(app)
      .put(`/api/nutrition/dishes/${origin._id}`)
      .set('Authorization', `Bearer ${chefToken}`)
      .send({ nutritionQualityNote: 'Bếp cố sửa món gốc' });
    expect([403, 404]).toContain(chefEditOrigin.status);

    // Bước 2: Super Admin sửa ghi chú dinh dưỡng + công thức của món gốc
    const newPlatformNote = 'Cập nhật Kho Quốc gia 12/2026: bổ sung khuyến nghị giảm muối theo QĐ 2879/QĐ-BYT.';
    const newPlatformRecipe = 'Công thức chuẩn quốc gia phiên bản 2.';
    const updateRes = await request(app)
      .put(`/api/multi-school/nutrition/dishes/${origin._id}`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ nutritionQualityNote: newPlatformNote, recipe: newPlatformRecipe });
    expect(updateRes.status).toBe(200);

    // Kỳ vọng 1: Món gốc đã cập nhật, các thông số khác (tên, dinh dưỡng) không bị đổi ngoài ý muốn
    const originAfter = await Dish.findById(origin._id).lean();
    expect(originAfter.nutritionQualityNote).toBe(newPlatformNote);
    expect(originAfter.recipe).toBe(newPlatformRecipe);
    expect(originAfter.name).toBe(originSnapshot.name);
    expect(originAfter.calories).toBe(originSnapshot.calories);

    // Kỳ vọng 2: Bếp trưởng xem món gốc thấy ghi chú mới
    const chefViewOrigin = await request(app)
      .get(`/api/nutrition/dishes/${origin._id}`)
      .set('Authorization', `Bearer ${chefToken}`);
    expect(chefViewOrigin.status).toBe(200);
    const chefOriginData = chefViewOrigin.body.data || chefViewOrigin.body;
    expect(chefOriginData.nutritionQualityNote).toBe(newPlatformNote);

    // Kỳ vọng 3: Bản nhân bản riêng của trường GIỮ NGUYÊN toàn bộ công thức tùy chỉnh
    const chefViewClone = await request(app)
      .get(`/api/nutrition/dishes/${cloneId}`)
      .set('Authorization', `Bearer ${chefToken}`);
    expect(chefViewClone.status).toBe(200);
    const cloneData = chefViewClone.body.data || chefViewClone.body;
    expect(cloneData.recipe).toBe(customRecipe);
    expect(cloneData.nutritionQualityNote).toBe(customNote);
    expect(cloneData.nutritionQualityNote).not.toBe(newPlatformNote);

    const cloneAfter = await Dish.findById(cloneId).lean();
    expect(cloneAfter.name).toBe(cloneBefore.name);
    expect(cloneAfter.calories).toBe(cloneBefore.calories);
    expect(cloneAfter.protein).toBe(cloneBefore.protein);
    expect(cloneAfter.fat).toBe(cloneBefore.fat);
    expect(cloneAfter.carbs).toBe(cloneBefore.carbs);
    expect(JSON.stringify(cloneAfter.ingredients)).toBe(JSON.stringify(cloneBefore.ingredients));
    expect(new Date(cloneAfter.updatedAt).getTime()).toBe(new Date(cloneBefore.updatedAt).getTime());

    // Kỳ vọng 4: Danh sách món của Bếp trưởng thấy cả món gốc (đã cập nhật) lẫn bản riêng của trường
    const chefList = await request(app)
      .get('/api/nutrition/dishes')
      .set('Authorization', `Bearer ${chefToken}`)
      .query({ limit: 500 });
    expect(chefList.status).toBe(200);
    const listData = chefList.body.data || chefList.body.dishes || [];
    const ids = listData.map((d) => String(d._id));
    expect(ids).toContain(String(cloneId));
  });
});
