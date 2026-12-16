'use strict';

/**
 * @fileoverview Kiểm thử Tích hợp Cơ chế Thêm Món ăn riêng của trường & Xếp lịch Thực đơn Ngẫu nhiên 5 ngày.
 *
 * Xác minh:
 * 1. Tạo nhanh món ăn riêng của trường (`POST /api/nutrition/dishes/quick-school`) tự ước tính P:L:G chuẩn Nhi khoa
 *    và cách ly tuyệt đối theo `tenantId` giữa hai trường học.
 * 2. Xếp ngẫu nhiên 5 ngày (`POST /api/nutrition/menus/auto-generate`) ở chế độ `prioritize_school` thực sự đưa
 *    các món riêng của trường (kể cả món mặn không có tiền tố "Cơm ...") vào lịch tuần, không lặp món và tự bù Kho chuẩn.
 * 3. Ghim món riêng của trường (`pinnedDishIds`) đảm bảo 100% món ghim xuất hiện trong thực đơn tuần.
 * 4. Chế độ `platform_only` tách biệt hoàn toàn không lấy món riêng của trường.
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';

const request = require('supertest');
const testDbBootstrap = require('../src/saas/testDbBootstrap');
const createSaasApp = require('../src/saas/createSaasApp');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');
const { hashPassword } = require('../src/utils/passwordHash');
const { ensurePlatformNutritionLibrarySeeded } = require('../src/services/platformNutritionLibraryService');

const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const Classroom = require('../src/models/zone3_school/Classroom');

describe('School Custom Dishes & Smart Random 5-Day Menu Scheduling', () => {
  let bootstrapInstance;
  let app;
  let tenantA;
  let tenantB;
  let chefTokenA;
  let chefTokenB;

  beforeAll(async () => {
    bootstrapInstance = await testDbBootstrap.startTestDb({
      instanceOpts: [{ dbName: 'kindexa_school_random_menu_test' }]
    });
    app = createSaasApp({
      mongoUri: bootstrapInstance.uri,
      connection: bootstrapInstance.connection,
      saasMode: 'phase1e'
    });

    await ensurePlatformNutritionLibrarySeeded({ force: true });

    tenantA = await Tenant.create({
      code: 'TRG-HOAHONG',
      name: 'Trường Mầm non Hoa Hồng',
      status: 'active',
      enabledModules: ['nutrition', 'classrooms', 'students']
    });
    tenantB = await Tenant.create({
      code: 'TRG-SAOMAI',
      name: 'Trường Mầm non Sao Mai',
      status: 'active',
      enabledModules: ['nutrition', 'classrooms', 'students']
    });

    await Classroom.create({
      tenantId: tenantA._id,
      name: 'Lớp Mẫu Giáo Lớn A1',
      code: 'MGL-A1',
      ageGroup: '5-6',
      academicYear: '2026-2027',
      maxSize: 30,
      status: 'active'
    });

    const passwordHash = await hashPassword('Chef@2026');
    const [chefA, chefB] = await Promise.all([
      User.create({
        tenantId: tenantA._id,
        username: 'bep_hoahong',
        passwordHash,
        role: 'chef',
        status: 'active',
        profile: { fullName: 'Bếp trưởng Hoa Hồng' }
      }),
      User.create({
        tenantId: tenantB._id,
        username: 'bep_saomai',
        passwordHash,
        role: 'chef',
        status: 'active',
        profile: { fullName: 'Bếp trưởng Sao Mai' }
      })
    ]);

    chefTokenA = generateSchoolUserToken(chefA, tenantA);
    chefTokenB = generateSchoolUserToken(chefB, tenantB);
  });

  afterAll(async () => {
    if (bootstrapInstance) {
      await bootstrapInstance.stop();
    }
  });

  let createdSchoolDishes = [];

  test('1. Bếp trưởng tạo nhanh các món ăn riêng của trường (tự tính Kcal/P/L/G hợp lý & cách ly đa trường)', async () => {
    const payloads = [
      { name: 'Cá hồi áp chảo sốt cam Hoa Hồng', category: 'main_course', calories: 148, allergens: ['fish'] },
      { name: 'Thịt ba chỉ kho trứng cút Bếp trường', category: 'main_course' },
      { name: 'Canh cua đồng rau đay mồng tơi trường', category: 'soup', allergens: ['crustacean'] },
      { name: 'Chè hạt sen long nhãn nhà bếp', category: 'snack' }
    ];

    for (const item of payloads) {
      const res = await request(app)
        .post('/api/nutrition/dishes/quick-school')
        .set('Authorization', `Bearer ${chefTokenA}`)
        .send(item)
        .expect(201);

      expect(res.body.success).toBe(true);
      expect(res.body.data.isSystemTemplate).toBe(false);
      expect(String(res.body.data.tenantId)).toBe(String(tenantA._id));
      expect(res.body.data.calories).toBeGreaterThan(40);
      expect(res.body.data.protein).toBeGreaterThan(0);
      createdSchoolDishes.push(res.body.data);
    }

    // Trường B không được nhìn thấy món riêng của Trường A
    const schoolBDishesRes = await request(app)
      .get('/api/nutrition/dishes?scope=school')
      .set('Authorization', `Bearer ${chefTokenB}`)
      .expect(200);
    expect(schoolBDishesRes.body.data).toHaveLength(0);
  });

  test('2. Xếp ngẫu nhiên 5 ngày ưu tiên đưa món riêng của trường (kể cả món mặn < 160 Kcal không bắt đầu bằng "Cơm") và tự bù Kho chuẩn', async () => {
    const res = await request(app)
      .post('/api/nutrition/menus/auto-generate')
      .set('Authorization', `Bearer ${chefTokenA}`)
      .send({
        dishSourceMode: 'prioritize_school',
        inventoryMode: 'ignore_inventory',
        mealScheduleMode: 'full_boarding_breakfast',
        seed: 20261216
      })
      .expect(200);

    const generated = res.body.data;
    expect(generated.days).toHaveLength(5);
    expect(generated.compatibilityReport.hardBlocks).toHaveLength(0);
    expect(generated.meta.schoolDishesAvailableCount).toBe(4);
    expect(generated.meta.schoolDishesUsedCount).toBeGreaterThanOrEqual(3);
    expect(generated.meta.platformDishesUsedCount).toBeGreaterThan(15);

    // Xác minh món mặn "Cá hồi áp chảo sốt cam Hoa Hồng" (148 Kcal, không có chữ "Cơm") xuất hiện trong bữa trưa
    const allMainDishNames = generated.days.flatMap((d) => (d.lunch?.mainDishes || []).map((x) => x.dishName));
    expect(allMainDishNames).toContain('Cá hồi áp chảo sốt cam Hoa Hồng');
  });

  test('3. Ghim danh sách món riêng của trường (pinnedDishIds) đảm bảo 100% món ghim có mặt trong lịch tuần', async () => {
    const pinnedIds = createdSchoolDishes.map((d) => String(d._id));
    const res = await request(app)
      .post('/api/nutrition/menus/auto-generate')
      .set('Authorization', `Bearer ${chefTokenA}`)
      .send({
        dishSourceMode: 'blend_all',
        pinnedDishIds: pinnedIds,
        inventoryMode: 'ignore_inventory',
        seed: 999888
      })
      .expect(200);

    const generated = res.body.data;
    expect(generated.meta.pinnedDishesPlacedCount).toBe(pinnedIds.length);

    const placedIds = new Set();
    for (const day of generated.days) {
      [
        ...(day.breakfast?.items || []),
        ...(day.morningSnack?.items || []),
        ...(day.lunch?.mainDishes || []),
        ...(day.lunch?.stirFryDishes || []),
        ...(day.lunch?.soupDishes || []),
        ...(day.lunch?.desserts || []),
        ...(day.afternoonSnack?.items || [])
      ].forEach((it) => placedIds.add(String(it.dishId)));
    }
    for (const pid of pinnedIds) {
      expect(placedIds.has(pid)).toBe(true);
    }
  });

  test('4. Chế độ platform_only chỉ xếp từ 220 món chuẩn Bộ Y tế, không lấy món riêng của trường', async () => {
    const res = await request(app)
      .post('/api/nutrition/menus/auto-generate')
      .set('Authorization', `Bearer ${chefTokenA}`)
      .send({
        dishSourceMode: 'platform_only',
        inventoryMode: 'ignore_inventory',
        seed: 20261216
      })
      .expect(200);

    expect(res.body.data.meta.schoolDishesUsedCount).toBe(0);
    expect(res.body.data.meta.platformDishesUsedCount).toBeGreaterThan(20);
  });
});
