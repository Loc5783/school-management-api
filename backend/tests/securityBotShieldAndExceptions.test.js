/**
 * @fileoverview Bộ kiểm thử chuyên sâu:
 * 1. Lá chắn Chống Bot Dò Quét Lỗ Hổng (`botScannerShield`), Chống "Soft-200", Khóa IP Quét (`429 SCANNER_QUARANTINED`) & Honeypot.
 * 2. Xử lý triệt để Ngoại lệ biên Người dùng & Hệ thống trên Express 5 (`req.query` NoSQLi getter, `req.body === undefined`, JSON lỗi, ID sai).
 * 3. Chốt chặn Xóa / Lưu trữ / Ngừng hợp tác (`Menu` archive -> tạo mới, `Supplier` delete, `Employee` delete, `Student` delete không body, quyền `accountant` trên Tài sản).
 * 4. An toàn Nhập Excel (file 0-byte, giả mạo phần mở rộng, ZIP hỏng trên Tài chính, chống Formula Injection `=`, `+`, `-`, `@`).
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';

jest.setTimeout(120000);

const mongoose = require('mongoose');
const request = require('supertest');
const testDbBootstrap = require('../src/saas/testDbBootstrap');
const createSaasApp = require('../src/saas/createSaasApp');
const { generateSchoolUserToken } = require('../src/saas/utils/saasJwt');
const { hashPassword } = require('../src/utils/passwordHash');

const Tenant = require('../src/models/zone1_system/Tenant');
const User = require('../src/models/zone1_system/User');
const Employee = require('../src/models/zone2_hr/Employee');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const Dish = require('../src/models/zone5_nutrition/Dish');
const Menu = require('../src/models/zone5_nutrition/Menu');
const Supplier = require('../src/models/zone5_nutrition/Supplier');
const Inventory = require('../src/models/zone5_nutrition/Inventory');
const IngredientMaster = require('../src/models/zone5_nutrition/IngredientMaster');
const ProcurementRequest = require('../src/models/zone6_procurement/ProcurementRequest');
const PurchaseOrder = require('../src/models/zone6_procurement/PurchaseOrder');

const ALL_MODULES = [
  'students',
  'classrooms',
  'attendance',
  'accounts',
  'hr',
  'timekeeping',
  'finance',
  'reports',
  'nutrition',
  'notifications',
  'chat',
  'pickups',
  'guard',
  'procurement',
  'feedback'
];

describe('Bot Scanner Shield, Express 5 Exception Resilience, Safe Delete & Excel Security', () => {
  let bootstrapInstance;
  let app;
  let tenant;
  let adminUser;
  let chefUser;
  let accountantUser;
  let tokenAdmin;
  let tokenChef;
  let tokenAccountant;

  beforeAll(async () => {
    bootstrapInstance = await testDbBootstrap.startTestDb({
      instanceOpts: [{ dbName: 'school_bot_shield_exceptions_test' }]
    });

    app = createSaasApp({
      mongoUri: bootstrapInstance.uri,
      connection: bootstrapInstance.connection,
      saasMode: 'phase1e'
    });

    await Promise.all([
      Tenant.syncIndexes(),
      User.syncIndexes(),
      Employee.syncIndexes(),
      Classroom.syncIndexes(),
      Student.syncIndexes(),
      Dish.syncIndexes(),
      Menu.syncIndexes(),
      Supplier.syncIndexes(),
      Inventory.syncIndexes(),
      IngredientMaster.syncIndexes(),
      PurchaseOrder.syncIndexes()
    ]);

    tenant = await Tenant.create({
      code: 'SHIELD-SCHOOL',
      name: 'Trường Mầm non Lá Chắn Xanh',
      status: 'active',
      enabledModules: ALL_MODULES
    });

    const pwdHash = await hashPassword('Admin@123456');
    adminUser = await User.create({
      tenantId: tenant._id,
      username: 'admin_shield',
      passwordHash: pwdHash,
      role: 'admin',
      status: 'active',
      profile: { fullName: 'Quản trị Lá Chắn' }
    });
    chefUser = await User.create({
      tenantId: tenant._id,
      username: 'chef_shield',
      passwordHash: pwdHash,
      role: 'chef',
      status: 'active',
      profile: { fullName: 'Bếp trưởng Lá Chắn' }
    });
    accountantUser = await User.create({
      tenantId: tenant._id,
      username: 'kt_shield',
      passwordHash: pwdHash,
      role: 'accountant',
      status: 'active',
      profile: { fullName: 'Kế toán Lá Chắn' }
    });

    tokenAdmin = generateSchoolUserToken(adminUser, tenant);
    tokenChef = generateSchoolUserToken(chefUser, tenant);
    tokenAccountant = generateSchoolUserToken(accountantUser, tenant);
  });

  afterAll(async () => {
    if (bootstrapInstance) {
      await bootstrapInstance.stop();
    }
  });

  test('1. Lá chắn chống Bot quét: chặn User-Agent tấn công, dotfiles/.php/.zip/.sql, Path Traversal mã hóa kép, URI lỗi & tự khóa IP sau 8 lần dò quét', async () => {
    // 1a. /robots.txt chuẩn cấm thu thập & X-Robots-Tag trên API
    const robotsRes = await request(app).get('/robots.txt');
    expect(robotsRes.status).toBe(200);
    expect(robotsRes.text).toContain('Disallow: /');
    expect(robotsRes.headers['x-robots-tag']).toContain('noindex');

    // 1b. Chặn các User-Agent công cụ dò quét lỗ hổng
    for (const ua of ['sqlmap/1.8', 'Mozilla/5.0 (Nuclei)', 'Nikto/2.5', 'feroxbuster/2.10', 'BurpSuite']) {
      const res = await request(app).get('/api/health').set('User-Agent', ua);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('BOT_SCANNER_BLOCKED');
    }

    // 1c. Chặn các đường dẫn bẫy lỗ hổng phổ biến & tệp hệ thống (không bao giờ trả 200 Soft-200)
    for (const probePath of [
      '/.env',
      '/.git/config',
      '/wp-login.php',
      '/phpmyadmin/index.php',
      '/actuator/env',
      '/backup.zip',
      '/database.sql',
      '/server.key',
      '/docker-compose.yml',
      '/etc/passwd',
      '/windows/win.ini'
    ]) {
      const res = await request(app).get(probePath);
      expect(res.status).toBe(404);
    }

    // 1d. Chặn Path Traversal mã hóa kép (%252e%252e), ký tự ẩn (%5c), Null-byte (%00) & URI sai bảng mã (%E0%A4%A)
    for (const badPath of [
      '/%252e%252e/%252e%252e/win.ini',
      '/api/v1/students/%5c..%5csecret',
      '/api/students?search=abc%00',
      '/%E0%A4%A'
    ]) {
      const res = await request(app).get(badPath);
      expect(res.status).toBe(400);
    }

    // 1e. Tự động cách ly IP ngoại mạng sau 8 lần chạm bẫy quét lỗ hổng -> lần thứ 9 trả 429 SCANNER_QUARANTINED
    const attackerIp = '203.0.113.77';
    for (let i = 0; i < 8; i += 1) {
      const strikeRes = await request(app)
        .get('/.env')
        .set('X-Test-Scanner-Ip', attackerIp);
      expect(strikeRes.status).toBe(404);
    }
    const quarantinedRes = await request(app)
      .get('/api/health')
      .set('X-Test-Scanner-Ip', attackerIp);
    expect(quarantinedRes.status).toBe(429);
    expect(quarantinedRes.body.code).toBe('SCANNER_QUARANTINED');

    // 1f. Bẫy Honeypot ẩn trên màn hình đăng nhập chặn bot điền tự động
    const hpLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({
        username: 'admin_shield',
        password: 'Admin@123456',
        schoolCode: 'SHIELD-SCHOOL',
        _hp_website: 'https://bot-spam.example'
      });
    expect([400, 401, 403]).toContain(hpLoginRes.status);
    expect(hpLoginRes.body.token).toBeUndefined();
  });

  test('2. Bắt triệt để ngoại lệ người dùng & Express 5: NoSQLi trên req.query getter, DELETE không body, JSON hỏng, query mảng & ID báo cáo sai', async () => {
    // 2a. Gói tin JSON sai cú pháp trả JSON 400 tiếng Việt gọn sạch (không lộ stack trace)
    const badJsonRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"username": "admin_shield", BAD_JSON');
    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.body.success).toBe(false);
    expect(JSON.stringify(badJsonRes.body)).not.toContain('SyntaxError');

    // 2b. Express 5 req.query getter: lọc sạch toán tử $gt/$ne & không sập 500 khi truyền query dạng mảng ?status[]=draft
    const arrayQueryRes = await request(app)
      .get('/api/v1/nutrition/ingredients?category[$ne]=meat&status[]=active')
      .set('Authorization', `Bearer ${tokenChef}`);
    expect(arrayQueryRes.status).toBe(200);
    expect(({}).polluted).toBeUndefined();

    // 2c. Báo cáo chất lượng lớp chặn ngày không hợp lệ bằng 400 thay vì 500 CastError
    const badDateRes = await request(app)
      .get('/api/v1/reports/class-quality?startDate=not-a-date')
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(badDateRes.status).toBe(400);

    // 2d. GET /api/v1/reports/invalid-id trả đúng 400 (không bị rơi nhầm sang 501)
    const invalidReportIdRes = await request(app)
      .get('/api/v1/reports/not-valid-id')
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(invalidReportIdRes.status).toBe(400);

    // 2e. DELETE /api/v1/students/:id KHÔNG kèm JSON body hoạt động mượt trên Express 5 (không nổ TypeError 500)
    const cls = await Classroom.create({
      tenantId: tenant._id,
      name: 'Mầm An Toàn 1',
      ageGroup: '3-4',
      schoolYear: '2026-2027',
      maxSize: 25,
      status: 'active',
      statistics: { currentStudents: 1, male: 1, female: 0 }
    });
    const stu = await Student.create({
      tenantId: tenant._id,
      studentCode: '26275501',
      fullName: 'Bé Thử Xóa Không Body',
      birthDate: new Date('2022-03-10'),
      gender: 'male',
      classroomId: cls._id,
      className: cls.name,
      schoolYear: '2026-2027',
      status: 'enrolled'
    });

    const delNoBodyRes = await request(app)
      .delete(`/api/v1/students/${stu._id}`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(delNoBodyRes.status).toBe(200);
    const stuAfter = await Student.findById(stu._id).lean();
    expect(stuAfter.status).toBe('withdrawn');
  });

  test('3. Quyền Kế toán trên Tài sản/Đơn hàng, Lưu trữ Thực đơn tuần tạo lại không bị khóa & Xóa an toàn Nhà cung cấp / Nhân sự', async () => {
    // 3a. Kế toán truy cập danh sách Tài sản & Đơn đặt hàng trả 200 (không bị 403)
    const [accAssetsRes, accOrdersRes] = await Promise.all([
      request(app).get('/api/v1/procurement/assets').set('Authorization', `Bearer ${tokenAccountant}`),
      request(app).get('/api/v1/procurement/orders').set('Authorization', `Bearer ${tokenAccountant}`)
    ]);
    expect(accAssetsRes.status).toBe(200);
    expect(accOrdersRes.status).toBe(200);

    // 3b. Lưu trữ thực đơn tuần (archived) -> Cho phép tạo thực đơn mới thay thế cho cùng lớp & cùng tuần
    const cls = await Classroom.create({
      tenantId: tenant._id,
      name: 'Lá Thực Đơn 1',
      ageGroup: '5-6',
      schoolYear: '2026-2027',
      status: 'active'
    });
    const dish = await Dish.create({
      tenantId: tenant._id,
      name: 'Cơm gà xé phay',
      category: 'main_course',
      calories: 320
    });
    const mondayStr = '2026-11-30';
    const sampleDays = [
      {
        dayOfWeek: 'monday',
        breakfast: { dishId: dish._id },
        morningSnack: { dishId: dish._id },
        lunch: { mainDish: { dishId: dish._id } },
        afternoonSnack: { dishId: dish._id }
      }
    ];

    const createMenu1 = await request(app)
      .post('/api/v1/nutrition/menus')
      .set('Authorization', `Bearer ${tokenChef}`)
      .send({ classroomId: String(cls._id), startDate: mondayStr, days: sampleDays });
    expect(createMenu1.status).toBe(201);

    const archiveRes = await request(app)
      .post(`/api/v1/nutrition/menus/${createMenu1.body.data._id}/archive`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ reason: 'Đổi thực đơn mùa đông' });
    expect(archiveRes.status).toBe(200);

    const createMenu2 = await request(app)
      .post('/api/v1/nutrition/menus')
      .set('Authorization', `Bearer ${tokenChef}`)
      .send({ classroomId: String(cls._id), startDate: mondayStr, days: sampleDays });
    expect(createMenu2.status).toBe(201);

    // 3c. Xóa Nhà cung cấp: chưa dùng -> xóa hẳn; đang có PO chờ giao -> chặn 409; đã có lịch sử kho -> chuyển inactive
    const supUnused = await Supplier.create({ tenantId: tenant._id, code: 'SUP-UNUSED-01', name: 'NCC Chưa Giao Dịch', phone: '0901112222' });
    const delUnusedSup = await request(app)
      .delete(`/api/v1/nutrition/suppliers/${supUnused._id}`)
      .set('Authorization', `Bearer ${tokenChef}`);
    expect(delUnusedSup.status).toBe(200);
    expect(delUnusedSup.body.action).toBe('deleted');

    const supUsed = await Supplier.create({ tenantId: tenant._id, code: 'SUP-USED-01', name: 'NCC Đang Giao Hàng', phone: '0903334444' });
    const procReq = await ProcurementRequest.create({
      tenantId: tenant._id,
      requesterId: adminUser._id,
      requesterName: 'Admin',
      category: 'equipment',
      reason: 'Mua khay inox phục vụ bếp ăn',
      status: 'purchased',
      items: [{ itemName: 'Khay inox', unit: 'cái', quantity: 10, estimatedPrice: 50000, totalEstimated: 500000 }],
      totalEstimatedCost: 500000
    });
    const openPo = await PurchaseOrder.create({
      tenantId: tenant._id,
      orderCode: 'PO-SUP-TEST-01',
      requestId: procReq._id,
      supplierId: supUsed._id,
      supplierName: supUsed.name,
      items: [{ itemName: 'Khay inox', quantity: 10, unitPrice: 50000, totalPrice: 500000 }],
      totalAmount: 500000,
      status: 'ordered',
      createdBy: adminUser._id
    });

    const blockedSupDel = await request(app)
      .delete(`/api/v1/nutrition/suppliers/${supUsed._id}`)
      .set('Authorization', `Bearer ${tokenChef}`);
    expect(blockedSupDel.status).toBe(409);

    // Đã giao hàng nhưng chưa tất toán công nợ (paidAmount = 0 < totalAmount) -> vẫn chặn 409 bảo vệ công nợ NCC
    await PurchaseOrder.updateOne({ _id: openPo._id }, { $set: { status: 'delivered', paidAmount: 0 } });
    const blockedUnpaidPoDel = await request(app)
      .delete(`/api/v1/nutrition/suppliers/${supUsed._id}`)
      .set('Authorization', `Bearer ${tokenChef}`);
    expect(blockedUnpaidPoDel.status).toBe(409);

    // Sau khi tất toán đủ công nợ -> chuyển sang ngừng hợp tác (deactivated) để bảo toàn lịch sử chứng từ
    await PurchaseOrder.updateOne({ _id: openPo._id }, { $set: { paidAmount: 500000 } });
    const deactSupRes = await request(app)
      .delete(`/api/v1/nutrition/suppliers/${supUsed._id}`)
      .set('Authorization', `Bearer ${tokenChef}`);
    expect(deactSupRes.status).toBe(200);
    expect(deactSupRes.body.action).toBe('deactivated');

    // 3d. DELETE /api/v1/hr/employees/:id kiểm tra đúng 400 -> 404 -> 409 hướng dẫn chuẩn
    const badEmpDel = await request(app)
      .delete('/api/v1/hr/employees/bad-id')
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(badEmpDel.status).toBe(400);

    const missingEmpDel = await request(app)
      .delete(`/api/v1/hr/employees/${new mongoose.Types.ObjectId()}`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(missingEmpDel.status).toBe(404);

    const emp = await Employee.create({
      tenantId: tenant._id,
      employeeCode: '26274401',
      fullName: 'Cô Giáo Hoa',
      position: 'teacher',
      status: 'active'
    });
    const guardedEmpDel = await request(app)
      .delete(`/api/v1/hr/employees/${emp._id}`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(guardedEmpDel.status).toBe(409);
    expect(guardedEmpDel.body.message).toContain('Đã nghỉ việc');
  });

  test('4. An toàn Nhập Excel Học sinh & Tài chính: chặn file 0-byte, giả mạo .xlsx, ZIP hỏng & Formula Injection (=, +, -, @)', async () => {
    const cls = await Classroom.create({
      tenantId: tenant._id,
      name: 'Mầm Excel 1',
      ageGroup: '3-4',
      schoolYear: '2026-2027',
      maxSize: 30,
      status: 'active'
    });

    // 4a. File 0-byte & file PDF đổi đuôi thành .xlsx bị chặn 400 sạch sẽ (không sập 500)
    const emptyFileRes = await request(app)
      .post('/api/v1/students/excel/preview')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .field('classroomId', String(cls._id))
      .attach('file', Buffer.alloc(0), 'empty.xlsx');
    expect(emptyFileRes.status).toBe(400);

    const fakeXlsxRes = await request(app)
      .post('/api/v1/finance/import/invoices/preview')
      .set('Authorization', `Bearer ${tokenAccountant}`)
      .attach('file', Buffer.from('%PDF-1.7 fake excel content'), 'fake_invoice.xlsx');
    expect([400, 422]).toContain(fakeXlsxRes.status);

    const corruptedZipRes = await request(app)
      .post('/api/v1/finance/import/invoices/preview')
      .set('Authorization', `Bearer ${tokenAccountant}`)
      .attach('file', Buffer.from('PK\x03\x04corrupted-zip-body-data'), 'corrupted_invoice.xlsx');
    expect([400, 422]).toContain(corruptedZipRes.status);

    // 4b. Chặn Formula Injection (=, +, -, @) ngay cả khi gửi thẳng JSON vào API Confirm Học sinh
    const formulaConfirmRes = await request(app)
      .post('/api/v1/students/excel/confirm')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .set('Idempotency-Key', 'idem-formula-test-0001')
      .send({
        classroomId: String(cls._id),
        students: [
          {
            fullName: '=CMD|\' /C calc\'!A0',
            birthDate: '2022-05-15',
            gender: 'male',
            parent1Name: 'Nguyễn Văn A',
            parent1Phone: '0912345678'
          }
        ]
      });
    expect([400, 422]).toContain(formulaConfirmRes.status);
  });
});
