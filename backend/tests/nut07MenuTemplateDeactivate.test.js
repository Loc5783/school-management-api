'use strict';

/**
 * @fileoverview Kiểm thử tích hợp nghiệm thu kịch bản QA `NUT-07`:
 * "Kho Món ăn & Thực đơn Mẫu (/multi-school) — Super Admin: Sửa và ngừng áp dụng thực đơn mẫu"
 * 1. Có sẵn "Thực đơn Test Mẫu giáo" đang hiển thị trong gợi ý của Trường.
 * 2. Đổi 1 món trong thực đơn mẫu, lưu thành công và cập nhật đúng món & dinh dưỡng.
 * 3. Bấm "Ngừng áp dụng" (`PATCH /api/multi-school/nutrition/menu-templates/:id/status` -> `inactive`):
 *    - Trường học gọi `GET /api/nutrition/menu-templates` KHÔNG còn thấy trong danh sách gợi ý.
 *    - SuperAdmin vẫn thấy bản ghi ở trạng thái `inactive` để có thể "Áp dụng lại" hoặc "Xóa" tùy chỉnh.
 *    - Ghi vết `PlatformAuditLog` (`DEACTIVATE_PLATFORM_MENU_TEMPLATE`) kèm IP.
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_at_least_32_characters_long_2026!';

const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const assembleSaasApp = require('../src/saas/assembleSaasApp');
const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const PlatformAdmin = require('../src/models/zone1_system/PlatformAdmin');
const PlatformAuditLog = require('../src/models/zone1_system/PlatformAuditLog');
const Dish = require('../src/models/zone5_nutrition/Dish');
const MenuTemplate = require('../src/models/zone5_nutrition/MenuTemplate');
const { DEFAULT_MENU_TEMPLATES } = require('../src/services/platformNutritionLibraryService');
const { hashPassword } = require('../src/utils/passwordHash');
const {
  generatePlatformAdminToken,
  generateSchoolUserToken
} = require('../src/saas/utils/saasJwt');

describe('NUT-07: SuperAdmin Edit & Deactivate / Reactivate Platform Menu Template', () => {
  jest.setTimeout(30000);

  let mongoServer;
  let app;
  let superAdminToken;
  let schoolChefToken;
  let dishA;
  let dishB;
  let dishSnack;
  let builtInTemplate;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });

    const pwdHash = await hashPassword('SuperAdmin#2026!');
    const superAdmin = await PlatformAdmin.create({
      username: 'admin',
      email: 'admin@kindexa.vn',
      fullName: 'Super Admin',
      passwordHash: pwdHash,
      totpSecret: 'JBSWY3DPEHPK3PXP',
      role: 'platform_lead',
      status: 'active'
    });
    superAdminToken = generatePlatformAdminToken(superAdmin);

    const tenant = await Tenant.create({
      code: 'TRG-NUT07',
      name: 'Trường Mầm non Kiểm thử NUT-07',
      status: 'active'
    });

    const chefUser = await User.create({
      tenantId: tenant._id,
      username: 'bep_nut07',
      passwordHash: pwdHash,
      role: 'chef',
      status: 'active',
      profile: { fullName: 'Bếp trưởng NUT-07' }
    });
    schoolChefToken = generateSchoolUserToken(chefUser, tenant);

    [dishA, dishB, dishSnack] = await Dish.create([
      {
        tenantId: null,
        isSystemTemplate: true,
        code: 'HN_TEST_MAIN_A',
        name: 'Cơm gà xé phay mầm non',
        category: 'main_course',
        ageGroup: ['3-4', '4-5', '5-6'],
        servingSizeGram: 200,
        calories: 360,
        protein: 18,
        fat: 11,
        carbs: 46,
        status: 'active'
      },
      {
        tenantId: null,
        isSystemTemplate: true,
        code: 'HN_TEST_MAIN_B',
        name: 'Cơm cá hồi sốt cà chua',
        category: 'main_course',
        ageGroup: ['3-4', '4-5', '5-6'],
        servingSizeGram: 200,
        calories: 390,
        protein: 20,
        fat: 13,
        carbs: 47,
        status: 'active'
      },
      {
        tenantId: null,
        isSystemTemplate: true,
        code: 'HN_TEST_SNACK',
        name: 'Sữa chua trái cây nghiền',
        category: 'snack',
        ageGroup: ['all'],
        servingSizeGram: 120,
        calories: 150,
        protein: 5,
        fat: 4,
        carbs: 23,
        status: 'active'
      }
    ]);

    builtInTemplate = await MenuTemplate.create({
      code: DEFAULT_MENU_TEMPLATES[0].code,
      name: DEFAULT_MENU_TEMPLATES[0].name,
      targetAgeGroup: 'preschool',
      season: 'all_year',
      isDefault: true,
      status: 'active',
      averageNutrition: { calories: 880, protein: 32, fat: 28, carbs: 125 },
      days: []
    });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  test('NUT-07 Happy Path: Tạo "Thực đơn Test Mẫu giáo" -> Đổi 1 món & lưu -> Ngừng áp dụng (ẩn khỏi gợi ý trường nhưng giữ ở SuperAdmin) -> Áp dụng lại -> Xóa', async () => {
    // Tiền điều kiện: Có "Thực đơn Test Mẫu giáo" đang áp dụng
    const createRes = await request(app)
      .post('/api/multi-school/nutrition/menu-templates')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: 'Thực đơn Test Mẫu giáo',
        targetAgeGroup: 'preschool',
        season: 'all_year',
        days: [
          {
            dayOfWeek: 'monday',
            breakfast: [dishA._id],
            morningSnack: [dishSnack._id],
            lunch: { mainDishes: [dishA._id] },
            afternoonSnack: [dishSnack._id]
          }
        ]
      });

    expect(createRes.status).toBe(201);
    const tplId = createRes.body.data._id;

    // Kiểm tra Trường học đang thấy "Thực đơn Test Mẫu giáo" trong gợi ý
    const schoolBeforeRes = await request(app)
      .get('/api/nutrition/menu-templates')
      .set('Authorization', `Bearer ${schoolChefToken}`);
    expect(schoolBeforeRes.status).toBe(200);
    expect(schoolBeforeRes.body.data.some((t) => String(t._id) === String(tplId))).toBe(true);

    // Bước 1: Đổi 1 món bữa trưa từ dishA sang dishB rồi Lưu
    const editRes = await request(app)
      .put(`/api/multi-school/nutrition/menu-templates/${tplId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: 'Thực đơn Test Mẫu giáo',
        targetAgeGroup: 'preschool',
        season: 'all_year',
        days: [
          {
            dayOfWeek: 'monday',
            breakfast: [dishA._id],
            morningSnack: [dishSnack._id],
            lunch: { mainDishes: [dishB._id] },
            afternoonSnack: [dishSnack._id]
          }
        ]
      });

    expect(editRes.status).toBe(200);
    const mondayLunchMain = editRes.body.data.days.find((d) => d.dayOfWeek === 'monday')?.lunch?.mainDishes?.[0];
    expect(mondayLunchMain.dishName).toBe('Cơm cá hồi sốt cà chua');

    // Bước 2: Bấm "Ngừng áp dụng" (PATCH /status -> inactive)
    const deactivateRes = await request(app)
      .patch(`/api/multi-school/nutrition/menu-templates/${tplId}/status`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .set('X-Forwarded-For', '113.190.24.15')
      .send({ status: 'inactive' });

    expect(deactivateRes.status).toBe(200);
    expect(deactivateRes.body.data.status).toBe('inactive');

    // Nghiệm thu 1: Trường học KHÔNG còn thấy "Thực đơn Test Mẫu giáo" trong gợi ý
    const schoolAfterDeactivate = await request(app)
      .get('/api/nutrition/menu-templates')
      .set('Authorization', `Bearer ${schoolChefToken}`);
    expect(schoolAfterDeactivate.status).toBe(200);
    expect(schoolAfterDeactivate.body.data.some((t) => String(t._id) === String(tplId))).toBe(false);

    // Nghiệm thu 2: SuperAdmin vẫn thấy "Thực đơn Test Mẫu giáo" ở trạng thái inactive để quản lý / bật lại
    const saLibraryRes = await request(app)
      .get('/api/multi-school/nutrition/library')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(saLibraryRes.status).toBe(200);
    const inSaList = saLibraryRes.body.data.templates.find((t) => String(t._id) === String(tplId));
    expect(inSaList).toBeDefined();
    expect(inSaList.status).toBe('inactive');

    // Nghiệm thu 3: Có lưu Nhật ký Kiểm toán SuperAdmin kèm IP
    const auditDoc = await PlatformAuditLog.findOne({
      action: 'DEACTIVATE_PLATFORM_MENU_TEMPLATE',
      targetId: String(tplId)
    }).lean();
    expect(auditDoc).toBeTruthy();
    expect(auditDoc.ipAddress).toBe('113.190.24.15');

    // Bước 3 (Mở rộng): Bấm "Áp dụng lại" -> Trường học thấy lại trong gợi ý
    const reactivateRes = await request(app)
      .patch(`/api/multi-school/nutrition/menu-templates/${tplId}/status`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ status: 'active' });
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.data.status).toBe('active');

    const schoolAfterReactivate = await request(app)
      .get('/api/nutrition/menu-templates')
      .set('Authorization', `Bearer ${schoolChefToken}`);
    expect(schoolAfterReactivate.body.data.some((t) => String(t._id) === String(tplId))).toBe(true);

    // Bước 4: Tách biệt rõ "Xóa" vĩnh viễn — chặn xóa cứng mẫu mặc định gốc, cho phép xóa mẫu test tùy chỉnh
    const protectBuiltinRes = await request(app)
      .delete(`/api/multi-school/nutrition/menu-templates/${builtInTemplate._id}?permanent=true`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(protectBuiltinRes.status).toBe(409);

    const permanentDelRes = await request(app)
      .delete(`/api/multi-school/nutrition/menu-templates/${tplId}?permanent=true`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(permanentDelRes.status).toBe(200);
    expect(await MenuTemplate.findById(tplId)).toBeNull();
  });
});
