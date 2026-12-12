'use strict';

/**
 * @fileoverview Kiểm thử chuyên sâu UAT Lô B cho Hiệu trưởng (`ht_minhtam`, role `principal`):
 * - HT-06: Thực đơn Tuần (`/nutrition`) — Bếp trưởng tạo & gửi duyệt -> Hiệu trưởng trả lại chỉnh sửa kèm góp ý -> Bếp trưởng nhận thông báo, sửa & trình lại.
 * - HT-10: Phê duyệt Đề xuất Mua sắm (`/assets` & `/nutrition`) — Giáo viên, Tổng phụ trách, Bếp trưởng tạo đề xuất -> Hiệu trưởng phê duyệt kèm ghi chú -> kiểm tra trạng thái, tên người duyệt, ghi chú duyệt & thông báo.
 * - HT-12: Báo cáo Tài chính & Bán trú BGH (`/reports`, `/principal`, `/finance`) — Đối chiếu Tổng phải thu, Tổng đã thu, Công nợ, Tổng chi vận hành/mua sắm/lương & suất ăn bán trú khớp 100% giữa các phân hệ.
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.PLATFORM_JWT_SECRET = 'platform-test-secret-long-enough-for-superadmin-12345';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(120000);

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');

const assembleSaasApp = require('../../src/saas/assembleSaasApp');
const PlatformAdmin = require('../../src/models/zone1_system/PlatformAdmin');
const Notification = require('../../src/models/zone1_system/Notification');
const Menu = require('../../src/models/zone5_nutrition/Menu');
const MealServing = require('../../src/models/zone5_nutrition/MealServing');
const KitchenRequest = require('../../src/models/zone5_nutrition/KitchenRequest');
const ProcurementRequest = require('../../src/models/zone6_procurement/ProcurementRequest');
const Payroll = require('../../src/models/zone2_hr/Payroll');
const { generatePlatformAdminToken } = require('../../src/saas/utils/saasJwt');
const { getWorkDate, addWorkDays } = require('../../src/utils/dateHelpers');

/**
 * Tìm ngày Thứ Hai gần nhất (tuần hiện tại hoặc tuần kế tiếp) theo định dạng YYYY-MM-DD.
 */
const resolveCurrentWeekMonday = () => {
  const today = getWorkDate();
  const [y, m, d] = today.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay(); // 0=CN, 1=T2...
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  return addWorkDays(today, diffToMonday);
};

describe('UAT Batch B (Hiệu trưởng ht_minhtam): HT-06, HT-10, HT-12', () => {
  let mongoServer;
  let app;
  const schoolCode = 'TRG-MINHTAM-B';
  const tokens = {};
  const users = {};
  let tenantId;
  let classroomMam1;
  let student1;
  let student2;

  const login = async (username, password) => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username, password, schoolCode });
    expect(res.status).toBe(200);
    return res.body;
  };

  beforeAll(async () => {
    mongoServer = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' }
    });
    await mongoose.connect(mongoServer.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });

    // Bước 1: Tạo SuperAdmin & Trường Mầm non
    const superAdmin = await PlatformAdmin.create({
      username: 'superadmin_ht_batch_b',
      passwordHash: await bcrypt.hash('SuperAdmin@2026Strong!', 10),
      totpSecret: 'JBSWY3DPEHPK3PXP',
      role: 'platform_lead',
      status: 'active'
    });

    const schoolRes = await request(app)
      .post('/api/multi-school/schools')
      .set('Authorization', `Bearer ${generatePlatformAdminToken(superAdmin)}`)
      .send({
        code: schoolCode,
        name: 'Trường Mầm non Họa Mi Batch B',
        address: 'Cầu Giấy, Hà Nội',
        contactPhone: '02438889999',
        contactEmail: 'vp@hoamib.edu.vn',
        representativeName: 'Nguyễn Thị Minh Tâm',
        maxCampuses: 3,
        maxStudents: 300,
        maxEmployees: 80,
        adminUsername: 'admin_hoamib',
        adminPassword: 'SchoolAdmin@2026',
        adminFullName: 'Quản trị Họa Mi',
        adminEmail: 'admin@hoamib.edu.vn'
      });
    expect(schoolRes.status).toBe(201);
    tenantId = schoolRes.body.data?.school?._id || schoolRes.body.data?.tenant?._id || schoolRes.body.data?._id;

    const adminLogin = await login('admin_hoamib', 'SchoolAdmin@2026');
    tokens.admin = adminLogin.token;
    users.admin = adminLogin.user;
    if (!tenantId) tenantId = adminLogin.user?.tenantId;

    // Bước 2: Khởi tạo nhân sự & tài khoản các vai trò: Hiệu trưởng (ht_minhtam), Bếp trưởng (chef), Giáo viên, Tổng phụ trách, Kế toán
    const staffConfigs = [
      {
        key: 'principal',
        employeeCode: 'NV-HT01',
        fullName: 'Nguyễn Thị Minh Tâm',
        position: 'principal',
        phone: '0901000001',
        email: 'ht_minhtam@hoamib.edu.vn',
        idCard: '001185000001',
        baseSalary: 20000000,
        username: 'ht_minhtam',
        role: 'principal'
      },
      {
        key: 'chef',
        employeeCode: 'NV-BEP01',
        fullName: 'Trần Văn Bếp',
        position: 'head_chef',
        phone: '0901000002',
        email: 'bep@hoamib.edu.vn',
        idCard: '001185000002',
        baseSalary: 11000000,
        username: 'bep_truong',
        role: 'chef'
      },
      {
        key: 'teacher',
        employeeCode: 'NV-GV01',
        fullName: 'Lê Thu Thảo',
        position: 'teacher',
        phone: '0901000003',
        email: 'gv_thao@hoamib.edu.vn',
        idCard: '001185000003',
        baseSalary: 10000000,
        username: 'gv_thao',
        role: 'teacher'
      },
      {
        key: 'supervisor',
        employeeCode: 'NV-TPT01',
        fullName: 'Phạm Hoàng Lan',
        position: 'general_supervisor',
        phone: '0901000004',
        email: 'tpt_lan@hoamib.edu.vn',
        idCard: '001185000004',
        baseSalary: 13000000,
        username: 'tpt_lan',
        role: 'teacher'
      },
      {
        key: 'accountant',
        employeeCode: 'NV-KT01',
        fullName: 'Đỗ Bích Ngọc',
        position: 'chief_accountant',
        phone: '0901000005',
        email: 'kt_ngoc@hoamib.edu.vn',
        idCard: '001185000005',
        baseSalary: 14000000,
        username: 'kt_ngoc',
        role: 'accountant'
      }
    ];

    for (const cfg of staffConfigs) {
      const empRes = await request(app)
        .post('/api/hr/employees')
        .set('Authorization', `Bearer ${tokens.admin}`)
        .send({
          employeeCode: cfg.employeeCode,
          fullName: cfg.fullName,
          position: cfg.position,
          phone: cfg.phone,
          email: cfg.email,
          idCard: cfg.idCard,
          salaryConfig: { baseSalary: cfg.baseSalary },
          createAccount: true,
          accountUsername: cfg.username,
          accountPassword: 'MatKhau@2026',
          accountRole: cfg.role
        });
      expect(empRes.status).toBe(201);
      const loginData = await login(cfg.username, 'MatKhau@2026');
      tokens[cfg.key] = loginData.token;
      users[cfg.key] = loginData.user;
    }

    // Bước 3: Tạo lớp Mầm 1, phân công Giáo viên chủ nhiệm và tạo 2 học sinh đang theo học
    const clsRes = await request(app)
      .post('/api/classrooms')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        name: 'Mầm 1',
        ageGroup: '3-4',
        maxSize: 25,
        schoolYear: '2026-2027'
      });
    expect(clsRes.status).toBe(201);
    classroomMam1 = clsRes.body.data;

    const assignHomeroomRes = await request(app)
      .put(`/api/classrooms/${classroomMam1._id}/homeroom-teacher`)
      .set('Authorization', `Bearer ${tokens.principal}`)
      .send({ teacherId: users.teacher._id || users.teacher.id });
    expect(assignHomeroomRes.status).toBe(200);
    // Đăng nhập lại gv_thao để token mang assignmentVersion mới nhất sau khi phân công chủ nhiệm
    const refreshedTeacherLogin = await login('gv_thao', 'MatKhau@2026');
    tokens.teacher = refreshedTeacherLogin.token;
    users.teacher = refreshedTeacherLogin.user;

    const stu1Res = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        fullName: 'Nguyễn Minh Khôi',
        birthDate: '2022-04-12',
        gender: 'male',
        classroomId: classroomMam1._id,
        parents: [{ fullName: 'Nguyễn Văn Hùng', phone: '0988777111', relationship: 'father', isPrimary: true }]
      });
    expect(stu1Res.status).toBe(201);
    student1 = stu1Res.body.data;

    const stu2Res = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        fullName: 'Trần Bảo Ngọc',
        birthDate: '2022-08-20',
        gender: 'female',
        classroomId: classroomMam1._id,
        parents: [{ fullName: 'Lê Thị Mai', phone: '0988777222', relationship: 'mother', isPrimary: true }]
      });
    expect(stu2Res.status).toBe(201);
    student2 = stu2Res.body.data;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  // =========================================================================
  // KỊCH BẢN 1: HT-06 — Thực đơn Tuần (/nutrition) [Happy Path, P1]
  // =========================================================================
  describe('HT-06: Thực đơn Tuần (/nutrition) — Bếp trình duyệt -> Hiệu trưởng trả lại chỉnh sửa -> Bếp sửa & gửi duyệt lại', () => {
    const PRINCIPAL_RETURN_NOTE = 'Đề nghị đổi món canh Thứ Tư cho đa dạng rau xanh';
    let dishBreakfast;
    let dishMorningSnack;
    let dishMain;
    let dishStirFry;
    let dishSoupOld;
    let dishSoupNew;
    let dishAfternoonSnack;
    let createdMenuId;

    test('Bước 1: Bếp trưởng tạo món ăn, lập thực đơn tuần 5 ngày và gửi sang trạng thái Chờ duyệt (pending_approval)', async () => {
      const createDishHelper = async (name, category, calories = 180) => {
        const res = await request(app)
          .post('/api/nutrition/dishes')
          .set('Authorization', `Bearer ${tokens.chef}`)
          .send({
            name,
            category,
            calories,
            protein: 8,
            fat: 5,
            carbs: 25,
            servingSizeGram: 150,
            allergens: []
          });
        expect(res.status).toBe(201);
        return res.body.data;
      };

      dishBreakfast = await createDishHelper('Cháo thịt bằm hạt sen', 'main_course', 220);
      dishMorningSnack = await createDishHelper('Sữa hạt óc chó ấm', 'beverage', 120);
      dishMain = await createDishHelper('Cơm mềm thịt gà kho nấm', 'main_course', 310);
      dishStirFry = await createDishHelper('Su hào cà rốt xào dầu ô liu', 'stir_fry', 90);
      dishSoupOld = await createDishHelper('Canh bí đỏ nấu tôm', 'soup', 95);
      dishSoupNew = await createDishHelper('Canh cải bó xôi mồng tơi thịt bằm', 'soup', 100);
      dishAfternoonSnack = await createDishHelper('Súp gà ngô non', 'snack', 180);

      const mondayStart = resolveCurrentWeekMonday();
      const weekdays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
      const buildDays = (wednesdaySoupDish) =>
        weekdays.map((dayOfWeek) => ({
          dayOfWeek,
          breakfast: { items: [{ dishId: dishBreakfast._id, dishName: dishBreakfast.name }] },
          morningSnack: { items: [{ dishId: dishMorningSnack._id, dishName: dishMorningSnack.name }] },
          lunch: {
            mainDishes: [{ dishId: dishMain._id, dishName: dishMain.name }],
            stirFryDishes: [{ dishId: dishStirFry._id, dishName: dishStirFry.name }],
            soupDishes: [
              dayOfWeek === 'wednesday'
                ? { dishId: wednesdaySoupDish._id, dishName: wednesdaySoupDish.name }
                : { dishId: dishSoupOld._id, dishName: dishSoupOld.name }
            ],
            desserts: []
          },
          afternoonSnack: { items: [{ dishId: dishAfternoonSnack._id, dishName: dishAfternoonSnack.name }] }
        }));

      const createMenuRes = await request(app)
        .post('/api/nutrition/menus')
        .set('Authorization', `Bearer ${tokens.chef}`)
        .send({
          classroomId: classroomMam1._id,
          startDate: mondayStart,
          mealScheduleMode: 'full_boarding_breakfast',
          days: buildDays(dishSoupOld)
        });
      expect(createMenuRes.status).toBe(201);
      createdMenuId = createMenuRes.body.data._id;
      expect(createMenuRes.body.data.status).toBe('draft');

      // Gửi thực đơn sang trạng thái Chờ duyệt
      const submitRes = await request(app)
        .post(`/api/nutrition/menus/${createdMenuId}/submit`)
        .set('Authorization', `Bearer ${tokens.chef}`)
        .send({ note: 'Kính trình Ban Giám hiệu duyệt thực đơn tuần mới' });
      expect(submitRes.status).toBe(200);
      expect(submitRes.body.data.status).toBe('pending_approval');

      // Kiểm tra Hiệu trưởng nhận được thông báo có thực đơn chờ duyệt
      const principalId = users.principal._id || users.principal.id;
      const principalNotif = await Notification.findOne({
        recipientId: principalId,
        type: 'nutrition',
        'metadata.menuId': new mongoose.Types.ObjectId(createdMenuId),
        'metadata.eventType': 'submitted'
      }).lean();
      expect(principalNotif).toBeTruthy();
      expect(principalNotif.title).toContain('Thực đơn chờ duyệt');
    });

    test('Bước 2: Hiệu trưởng (ht_minhtam) bấm "Trả lại chỉnh sửa" với góp ý -> cập nhật trạng thái, lưu lịch sử & gửi Notification cho Bếp trưởng', async () => {
      // Thử trả lại không có lý do -> phải bị chặn 400
      const emptyReturnRes = await request(app)
        .post(`/api/nutrition/menus/${createdMenuId}/return`)
        .set('Authorization', `Bearer ${tokens.principal}`)
        .send({ reason: '   ' });
      expect(emptyReturnRes.status).toBe(400);

      // Hiệu trưởng trả lại kèm nguyên văn góp ý
      const returnRes = await request(app)
        .post(`/api/nutrition/menus/${createdMenuId}/return`)
        .set('Authorization', `Bearer ${tokens.principal}`)
        .send({ reason: PRINCIPAL_RETURN_NOTE });
      expect(returnRes.status).toBe(200);

      const returnedMenu = await Menu.findById(createdMenuId).lean();
      // Theo thiết kế MenuSchema: enum ['draft', 'pending_approval', 'published', 'archived']
      expect(returnedMenu.status).toBe('draft');
      expect(returnedMenu.approvalNote).toBe(PRINCIPAL_RETURN_NOTE);

      // Kiểm tra auditTrail lưu đầy đủ lịch sử trả sửa của Hiệu trưởng
      const returnAudit = returnedMenu.auditTrail.find((entry) => entry.action === 'returned');
      expect(returnAudit).toBeTruthy();
      expect(returnAudit.actorName).toBe('Nguyễn Thị Minh Tâm');
      expect(returnAudit.fromStatus).toBe('pending_approval');
      expect(returnAudit.toStatus).toBe('draft');
      expect(returnAudit.reason).toBe(PRINCIPAL_RETURN_NOTE);

      // Kiểm tra Bếp trưởng nhận được Notification yêu cầu chỉnh sửa kèm nguyên văn góp ý
      const chefId = users.chef._id || users.chef.id;
      const chefNotif = await Notification.findOne({
        recipientId: chefId,
        type: 'nutrition',
        'metadata.menuId': new mongoose.Types.ObjectId(createdMenuId),
        'metadata.eventType': 'returned'
      }).lean();
      expect(chefNotif).toBeTruthy();
      expect(chefNotif.title).toContain('Cần chỉnh sửa thực đơn');
      expect(chefNotif.message).toContain(PRINCIPAL_RETURN_NOTE);
      expect(chefNotif.message).toContain('Nguyễn Thị Minh Tâm');
    });

    test('Bước 3: Bếp trưởng đọc được nguyên văn góp ý qua API, đổi món canh Thứ Tư, gửi trình lại & Hiệu trưởng phê duyệt công bố', async () => {
      // Bếp trưởng tải lại chi tiết thực đơn thấy nguyên văn approvalNote & auditTrail
      const chefGetRes = await request(app)
        .get(`/api/nutrition/menus/${createdMenuId}`)
        .set('Authorization', `Bearer ${tokens.chef}`);
      expect(chefGetRes.status).toBe(200);
      expect(chefGetRes.body.data.status).toBe('draft');
      expect(chefGetRes.body.data.approvalNote).toBe(PRINCIPAL_RETURN_NOTE);

      // Bếp trưởng đổi món canh Thứ Tư sang món nhiều rau xanh
      const updatedDays = chefGetRes.body.data.days.map((d) => ({
        dayOfWeek: d.dayOfWeek,
        breakfast: { items: [{ dishId: dishBreakfast._id }] },
        morningSnack: { items: [{ dishId: dishMorningSnack._id }] },
        lunch: {
          mainDishes: [{ dishId: dishMain._id }],
          stirFryDishes: [{ dishId: dishStirFry._id }],
          soupDishes: [{ dishId: d.dayOfWeek === 'wednesday' ? dishSoupNew._id : dishSoupOld._id }],
          desserts: []
        },
        afternoonSnack: { items: [{ dishId: dishAfternoonSnack._id }] }
      }));

      const updateRes = await request(app)
        .put(`/api/nutrition/menus/${createdMenuId}`)
        .set('Authorization', `Bearer ${tokens.chef}`)
        .send({ days: updatedDays });
      expect(updateRes.status).toBe(200);
      const wednesdayAfterEdit = updateRes.body.data.days.find((d) => d.dayOfWeek === 'wednesday');
      expect(wednesdayAfterEdit.lunch.soupDishes[0].dishName).toBe(dishSoupNew.name);

      // Bếp trưởng gửi trình duyệt lại thành công
      const resubmitRes = await request(app)
        .post(`/api/nutrition/menus/${createdMenuId}/submit`)
        .set('Authorization', `Bearer ${tokens.chef}`)
        .send({ note: 'Đã đổi món canh Thứ Tư sang Canh cải bó xôi mồng tơi theo góp ý của Hiệu trưởng' });
      expect(resubmitRes.status).toBe(200);
      expect(resubmitRes.body.data.status).toBe('pending_approval');

      // Hiệu trưởng phê duyệt & công bố thực đơn tuần để phục vụ kiểm thử đối chiếu bán trú HT-12
      const approveRes = await request(app)
        .post(`/api/nutrition/menus/${createdMenuId}/approve`)
        .set('Authorization', `Bearer ${tokens.principal}`)
        .send({ note: 'Đồng ý công bố thực đơn tuần đã bổ sung rau xanh' });
      expect(approveRes.status).toBe(200);
      expect(approveRes.body.data.status).toBe('published');
      expect(approveRes.body.data.approvedByName).toBe('Nguyễn Thị Minh Tâm');
    });
  });

  // =========================================================================
  // KỊCH BẢN 2: HT-10 — Phê duyệt Đề xuất Mua sắm (/assets & /nutrition) [Happy Path, P1]
  // =========================================================================
  describe('HT-10: Phê duyệt Đề xuất Mua sắm (/assets & /nutrition)', () => {
    const APPROVAL_NOTE = 'Đồng ý trang bị cho lớp Mầm 1, chuyển Kế toán giải ngân';
    let teacherProcReqId;
    let supervisorProcReqId;
    let chefProcReqId;
    let chefKitchenReqId;

    test('Bước 1: Giáo viên, Tổng phụ trách & Bếp trưởng tạo phiếu Đề xuất mua sắm tại /api/procurement/requests và /api/nutrition/requests', async () => {
      // 1.1 Giáo viên tạo đề xuất mua sắm đồ dùng lớp Mầm 1 tại /assets
      const gvRes = await request(app)
        .post('/api/procurement/requests')
        .set('Authorization', `Bearer ${tokens.teacher}`)
        .send({
          category: 'toy',
          urgency: 'normal',
          requesterDepartment: 'Lớp Mầm 1',
          reason: 'Trang bị bộ học cụ Montessori gỗ cho lớp Mầm 1',
          items: [{ itemName: 'Bộ giáo cụ Montessori cảm quan', quantity: 2, unit: 'bộ', estimatedPrice: 1250000 }]
        });
      expect(gvRes.status).toBe(201);
      teacherProcReqId = gvRes.body.data._id;
      expect(gvRes.body.data.status).toBe('pending');
      expect(gvRes.body.data.totalEstimatedCost).toBe(2500000);

      // 1.2 Tổng phụ trách tạo đề xuất mua sắm loa sự kiện tại /assets
      const tptRes = await request(app)
        .post('/api/procurement/requests')
        .set('Authorization', `Bearer ${tokens.supervisor}`)
        .send({
          category: 'equipment',
          urgency: 'urgent',
          requesterDepartment: 'Ban Chuyên môn & Sự kiện',
          reason: 'Bổ sung micro không dây cho giờ thể dục sáng toàn trường',
          items: [{ itemName: 'Bộ micro không dây UHF', quantity: 1, unit: 'bộ', estimatedPrice: 1800000 }]
        });
      expect(tptRes.status).toBe(201);
      supervisorProcReqId = tptRes.body.data._id;

      // 1.3 Bếp trưởng tạo đề xuất mua sắm thiết bị bếp trên kênh /assets (/api/procurement/requests)
      const chefProcRes = await request(app)
        .post('/api/procurement/requests')
        .set('Authorization', `Bearer ${tokens.chef}`)
        .send({
          category: 'equipment',
          urgency: 'critical',
          requesterDepartment: 'Bếp Bán trú',
          reason: 'Mua bổ sung khay chia ăn inox 304 có nắp đậy cho khối Mầm',
          items: [{ itemName: 'Khay inox 304 5 ngăn sâu lòng', quantity: 30, unit: 'cái', estimatedPrice: 85000 }]
        });
      expect(chefProcRes.status).toBe(201);
      chefProcReqId = chefProcRes.body.data._id;

      // 1.4 Bếp trưởng tạo phiếu đề xuất mua sắm nhà bếp trên kênh /nutrition (/api/nutrition/requests)
      const chefKitRes = await request(app)
        .post('/api/nutrition/requests')
        .set('Authorization', `Bearer ${tokens.chef}`)
        .send({
          requestCode: 'YC-BEP-001',
          requestType: 'equipment_new',
          title: 'Mua hộp thủy tinh tiệt trùng lưu mẫu thức ăn 24h',
          priority: 'high',
          items: [{ name: 'Hộp thủy tinh chịu nhiệt 250ml có nắp khóa', quantity: 20, unit: 'hộp', estimatedCost: 900000 }]
        });
      expect(chefKitRes.status).toBe(201);
      chefKitchenReqId = chefKitRes.body.data._id;

      // Kiểm tra phân quyền đọc tại /assets:
      // Hiệu trưởng thấy đủ tất cả 3 phiếu đề xuất
      const htListRes = await request(app)
        .get('/api/procurement/requests')
        .set('Authorization', `Bearer ${tokens.principal}`);
      expect(htListRes.status).toBe(200);
      expect(htListRes.body.data.length).toBe(3);

      // Giáo viên chỉ thấy phiếu của chính mình (cách ly theo requesterId)
      const gvListRes = await request(app)
        .get('/api/procurement/requests')
        .set('Authorization', `Bearer ${tokens.teacher}`);
      expect(gvListRes.status).toBe(200);
      expect(gvListRes.body.data.map((r) => String(r._id))).toEqual([String(teacherProcReqId)]);

      // Bếp trưởng gọi GET /api/procurement/requests chỉ thấy phiếu của mình, không bị 403
      const chefListRes = await request(app)
        .get('/api/procurement/requests')
        .set('Authorization', `Bearer ${tokens.chef}`);
      expect(chefListRes.status).toBe(200);
      expect(chefListRes.body.data.map((r) => String(r._id))).toEqual([String(chefProcReqId)]);
    });

    test('Bước 2: Kiểm tra phê duyệt phiếu Đề xuất mua sắm tại /assets (/api/procurement/requests/:id/approve) kèm ghi chú duyệt', async () => {
      // Giáo viên hoặc Bếp trưởng cố gọi API duyệt -> phải bị chặn 403
      const forbiddenTeacherApprove = await request(app)
        .put(`/api/procurement/requests/${teacherProcReqId}/approve`)
        .set('Authorization', `Bearer ${tokens.teacher}`)
        .send({ level: 2, status: 'approved', approvalNote: APPROVAL_NOTE });
      expect(forbiddenTeacherApprove.status).toBe(403);

      // Hiệu trưởng ht_minhtam phê duyệt phiếu đề xuất của Giáo viên kèm ghi chú duyệt
      const approveProcRes = await request(app)
        .put(`/api/procurement/requests/${teacherProcReqId}/approve`)
        .set('Authorization', `Bearer ${tokens.principal}`)
        .send({
          level: 2,
          status: 'approved',
          approvalNote: APPROVAL_NOTE,
          approvalNotes: APPROVAL_NOTE,
          note: APPROVAL_NOTE
        });
      expect(approveProcRes.status).toBe(200);

      const savedProcDoc = await ProcurementRequest.findById(teacherProcReqId).lean();
      // Hệ thống thiết kế trạng thái duyệt cuối là 'approved_l2' kèm lưu nguyên văn ghi chú duyệt
      expect(savedProcDoc.status).toBe('approved_l2');
      expect(savedProcDoc.approverLevel2Name).toBe('Nguyễn Thị Minh Tâm');
      expect(savedProcDoc.approvalNote).toBe(APPROVAL_NOTE);
      expect(String(savedProcDoc.approverLevel2)).toBe(String(users.principal._id || users.principal.id));

      // Kiểm tra Notification gửi về cho Giáo viên lập đề xuất có kèm ghi chú duyệt của Hiệu trưởng
      const teacherId = users.teacher._id || users.teacher.id;
      const teacherNotif = await Notification.findOne({
        recipientId: teacherId,
        title: 'Đề xuất mua sắm đã được duyệt'
      }).lean();
      expect(teacherNotif).toBeTruthy();
      expect(teacherNotif.link).toBe('/assets');
      expect(teacherNotif.message).toContain(APPROVAL_NOTE);

      // Duyệt luôn phiếu của Tổng phụ trách và Bếp trưởng để phục vụ lập đơn đặt hàng & chi mua sắm ở HT-12
      const approveTptRes = await request(app)
        .put(`/api/procurement/requests/${supervisorProcReqId}/approve`)
        .set('Authorization', `Bearer ${tokens.principal}`)
        .send({ level: 2, status: 'approved' });
      expect(approveTptRes.status).toBe(200);

      const approveChefProcRes = await request(app)
        .put(`/api/procurement/requests/${chefProcReqId}/approve`)
        .set('Authorization', `Bearer ${tokens.principal}`)
        .send({ level: 2, status: 'approved' });
      expect(approveChefProcRes.status).toBe(200);
    });

    test('Bước 3: Kiểm tra phê duyệt Đề xuất Mua sắm Nhà bếp tại /nutrition (/api/nutrition/requests/:id/approve) kèm ghi chú duyệt', async () => {
      const approveKitRes = await request(app)
        .put(`/api/nutrition/requests/${chefKitchenReqId}/approve`)
        .set('Authorization', `Bearer ${tokens.principal}`)
        .send({
          status: 'approved',
          approvalNotes: APPROVAL_NOTE
        });
      expect(approveKitRes.status).toBe(200);

      const savedKitDoc = await KitchenRequest.findById(chefKitchenReqId).lean();
      expect(savedKitDoc.status).toBe('approved');
      expect(savedKitDoc.approvedByName).toBe('Nguyễn Thị Minh Tâm');
      expect(savedKitDoc.approvalNotes).toBe(APPROVAL_NOTE);

      // Kiểm tra sinh Notification gửi về Bếp trưởng khi Hiệu trưởng duyệt KitchenRequest kèm ghi chú duyệt
      const chefId = users.chef._id || users.chef.id;
      const allChefNotifs = await Notification.find({ recipientId: chefId }).lean();
      const kitchenReqNotif = allChefNotifs.find((n) => String(n.link || '') === '/nutrition?tab=equipment');
      expect(kitchenReqNotif).toBeTruthy();
      expect(kitchenReqNotif.title).toBe('Đề xuất mua sắm bếp đã được duyệt');
      expect(kitchenReqNotif.message).toContain('Nguyễn Thị Minh Tâm');
      expect(kitchenReqNotif.message).toContain(APPROVAL_NOTE);
    });
  });

  // =========================================================================
  // KỊCH BẢN 3: HT-12 — Báo cáo Tài chính & Bán trú BGH (/reports, /principal, /finance)
  // =========================================================================
  describe('HT-12: Đối chiếu Báo cáo Tài chính & Bán trú BGH giữa /reports, /principal và /finance', () => {
    const todayYmd = getWorkDate();
    const currentMonth = todayYmd.slice(0, 7); // YYYY-MM
    const [yearStr, monthStr] = currentMonth.split('-');
    const currentPeriod = `${monthStr}-${yearStr}`; // MM-YYYY

    // Các hằng số tiền tệ nguyên đồng (VNĐ) dùng để đối chiếu chính xác 100%
    const INV1_TOTAL = 4200000; // Học phí 3.000.000 + Tiền ăn 1.200.000 (Thu đủ 100%)
    const INV1_PAID = 4200000;
    const INV2_TOTAL = 4200000; // Thu 1 phần 2.000.000 -> Còn nợ 2.200.000
    const INV2_PAID = 2000000;

    const EXPECTED_TOTAL_BILLED = INV1_TOTAL + INV2_TOTAL; // 8.400.000 đ
    const EXPECTED_TOTAL_COLLECTED = INV1_PAID + INV2_PAID; // 6.200.000 đ
    const EXPECTED_TOTAL_REMAINING = EXPECTED_TOTAL_BILLED - EXPECTED_TOTAL_COLLECTED; // 2.200.000 đ

    const OPERATING_EXPENSE_1 = 1500000; // Kế toán đề nghị -> Hiệu trưởng duyệt -> Kế toán ghi chi
    const OPERATING_EXPENSE_2 = 800000;  // Hiệu trưởng ghi phiếu chi vận hành trực tiếp 1 bước
    const PURCHASE_EXPENSE_KITCHEN = 2500000; // Chi mua sắm từ đơn đặt hàng đã giao
    const KITCHEN_INGREDIENT_EXPORT_COST = 420000; // Chi phí nguyên liệu xuất kho nấu ăn bán trú hôm nay

    const EXPECTED_OPERATING_OUTFLOW = OPERATING_EXPENSE_1 + OPERATING_EXPENSE_2; // 2.300.000 đ
    const EXPECTED_PURCHASE_OUTFLOW = PURCHASE_EXPENSE_KITCHEN; // 2.500.000 đ
    const EXPECTED_TOTAL_OUTFLOW = EXPECTED_OPERATING_OUTFLOW + EXPECTED_PURCHASE_OUTFLOW; // 4.800.000 đ
    const EXPECTED_NET_CASHFLOW = EXPECTED_TOTAL_COLLECTED - EXPECTED_TOTAL_OUTFLOW; // +1.400.000 đ

    test('Bước 1: Phát sinh dữ liệu thực tế trong tháng hiện tại (Hóa đơn, Thu học phí, Công nợ, Chi vận hành, Chi mua sắm & Suất ăn bán trú)', async () => {
      const dueDate = addWorkDays(todayYmd, 10);

      // 1.1 Kế toán phát hành 2 hóa đơn học phí kỳ hiện tại (tắt khấu trừ tháng trước để số liệu thuần khiết)
      const inv1Res = await request(app)
        .post('/api/finance/tuition')
        .set('Authorization', `Bearer ${tokens.accountant}`)
        .send({
          studentId: student1._id,
          period: currentPeriod,
          tuitionBase: 3000000,
          mealFee: 1200000,
          busFee: 0,
          extraFee: 0,
          discount: 0,
          dueDate,
          deductPriorMeal: false
        });
      expect(inv1Res.status).toBe(201);
      const invoice1Id = inv1Res.body.data._id;

      const inv2Res = await request(app)
        .post('/api/finance/tuition')
        .set('Authorization', `Bearer ${tokens.accountant}`)
        .send({
          studentId: student2._id,
          period: currentPeriod,
          tuitionBase: 3000000,
          mealFee: 1200000,
          busFee: 0,
          extraFee: 0,
          discount: 0,
          dueDate,
          deductPriorMeal: false
        });
      expect(inv2Res.status).toBe(201);
      const invoice2Id = inv2Res.body.data._id;

      // 1.2 Kế toán thu tiền học phí: Bé 1 đóng đủ 4.200.000đ (chuyển khoản), Bé 2 đóng 2.000.000đ (tiền mặt) -> nợ 2.200.000đ
      const pay1Res = await request(app)
        .post('/api/finance/payment')
        .set('Authorization', `Bearer ${tokens.accountant}`)
        .set('Idempotency-Key', 'idem-pay-stu1-batchb')
        .send({
          invoiceId: invoice1Id,
          amount: INV1_PAID,
          method: 'bank_transfer',
          txnRef: 'VCB-TXN-2026-001',
          note: 'Thu đủ học phí tháng hiện tại bé Minh Khôi'
        });
      expect(pay1Res.status).toBe(201);

      const pay2Res = await request(app)
        .post('/api/finance/payment')
        .set('Authorization', `Bearer ${tokens.accountant}`)
        .set('Idempotency-Key', 'idem-pay-stu2-batchb')
        .send({
          invoiceId: invoice2Id,
          amount: INV2_PAID,
          method: 'cash',
          note: 'Thu đợt 1 học phí bé Bảo Ngọc'
        });
      expect(pay2Res.status).toBe(201);

      // 1.3 Phát sinh Chi vận hành qua quy trình Kế toán lập -> Hiệu trưởng duyệt -> Kế toán ghi sổ chi (1.500.000đ)
      const opReqRes = await request(app)
        .post('/api/finance/operating-expense-requests')
        .set('Authorization', `Bearer ${tokens.accountant}`)
        .set('Idempotency-Key', 'idem-opreq-batchb-1')
        .send({
          category: 'utilities',
          payee: 'Công ty Điện lực Cầu Giấy',
          description: 'Thanh toán tiền điện khu lớp học & bếp bán trú',
          amount: OPERATING_EXPENSE_1
        });
      expect(opReqRes.status).toBe(201);
      const opReqId = opReqRes.body.data._id;

      const reviewOpRes = await request(app)
        .patch(`/api/finance/operating-expense-requests/${opReqId}/review`)
        .set('Authorization', `Bearer ${tokens.principal}`)
        .send({
          decision: 'approved',
          reviewNote: 'Đồng ý chi thanh toán tiền điện đúng hạn'
        });
      expect(reviewOpRes.status).toBe(200);

      const recordOpRes = await request(app)
        .post('/api/finance/operating-expenses')
        .set('Authorization', `Bearer ${tokens.accountant}`)
        .set('Idempotency-Key', 'idem-oppay-batchb-1')
        .send({
          requestId: opReqId,
          paidAt: todayYmd,
          method: 'bank_transfer',
          transactionRef: 'VCB-OP-2026-001',
          documentNumber: 'PC-VH-001',
          note: 'Ủy nhiệm chi tiền điện'
        });
      expect(recordOpRes.status).toBe(201);

      // 1.4 Hiệu trưởng ghi phiếu chi vận hành trực tiếp 1 bước (800.000đ)
      const directOpRes = await request(app)
        .post('/api/finance/operating-expenses/direct')
        .set('Authorization', `Bearer ${tokens.principal}`)
        .set('Idempotency-Key', 'idem-direct-op-batchb-2')
        .send({
          category: 'maintenance',
          payee: 'Đội Kỹ thuật Điện lạnh Minh Anh',
          description: 'Bảo dưỡng định kỳ tủ lưu mẫu thức ăn 24h & máy lọc nước',
          amount: OPERATING_EXPENSE_2,
          paidAt: todayYmd,
          method: 'cash',
          documentNumber: 'PC-VH-002'
        });
      expect(directOpRes.status).toBe(201);

      // 1.5 Phát sinh Đơn đặt hàng từ Đề xuất đã duyệt ở HT-10 -> xác nhận giao hàng -> Kế toán ghi Sổ chi mua sắm (2.500.000đ)
      const approvedProcs = await ProcurementRequest.find({ tenantId, status: 'approved_l2' }).lean();
      expect(approvedProcs.length).toBeGreaterThan(0);
      const targetProc = approvedProcs.find((p) => p.totalEstimatedCost === 2500000) || approvedProcs[0];

      const poRes = await request(app)
        .post('/api/procurement/orders')
        .set('Authorization', `Bearer ${tokens.accountant}`)
        .send({
          requestId: targetProc._id,
          supplierName: 'Công ty Thiết bị Giáo dục An Phát',
          expectedDelivery: addWorkDays(todayYmd, 3),
          items: targetProc.items.map((it) => ({
            itemName: it.itemName,
            quantity: it.quantity,
            unit: it.unit,
            unitPrice: it.estimatedPrice
          }))
        });
      expect(poRes.status).toBe(201);
      const orderId = poRes.body.data._id;

      const deliverRes = await request(app)
        .put(`/api/procurement/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${tokens.accountant}`)
        .send({ status: 'delivered' });
      expect(deliverRes.status).toBe(200);

      const purchaseExpRes = await request(app)
        .post('/api/finance/expenses')
        .set('Authorization', `Bearer ${tokens.accountant}`)
        .set('Idempotency-Key', 'idem-pur-exp-batchb-1')
        .send({
          orderId,
          amount: PURCHASE_EXPENSE_KITCHEN,
          paidAt: todayYmd,
          method: 'bank_transfer',
          transactionRef: 'VCB-PO-2026-001',
          documentNumber: 'PC-MS-001',
          note: 'Thanh toán đủ đơn mua sắm học cụ lớp Mầm 1'
        });
      expect(purchaseExpRes.status).toBe(201);

      // 1.6 Phát sinh dữ liệu Điểm danh học sinh, Chốt suất ăn bán trú & Xuất kho nguyên liệu nấu ăn hôm nay
      const att1 = await request(app)
        .post('/api/attendance')
        .set('Authorization', `Bearer ${tokens.teacher}`)
        .send({ studentId: student1._id, status: 'present' });
      expect([200, 201]).toContain(att1.status);

      const att2 = await request(app)
        .post('/api/attendance')
        .set('Authorization', `Bearer ${tokens.teacher}`)
        .send({ studentId: student2._id, status: 'present' });
      expect([200, 201]).toContain(att2.status);

      // Cô giáo báo suất buổi sáng & Bếp trưởng ghi nhận nấu + giao suất
      const morningReportRes = await request(app)
        .post(`/api/nutrition/servings/operations/${classroomMam1._id}/report-morning`)
        .set('Authorization', `Bearer ${tokens.teacher}`)
        .send({ note: 'Lớp Mầm 1 đủ 2/2 bé đi học ăn bán trú' });
      expect([200, 201]).toContain(morningReportRes.status);

      const todayDow = new Date(`${todayYmd}T00:00:00.000Z`).getUTCDay();
      const isWeekdayToday = todayDow >= 1 && todayDow <= 5;
      if (isWeekdayToday) {
        const cookedRes = await request(app)
          .put(`/api/nutrition/servings/operations/${classroomMam1._id}/cooked`)
          .set('Authorization', `Bearer ${tokens.chef}`)
          .send({ date: todayYmd, count: 2, note: 'Đã nấu đủ 2 suất chuẩn' });
        expect(cookedRes.status).toBe(200);

        const deliveredRes = await request(app)
          .put(`/api/nutrition/servings/operations/${classroomMam1._id}/delivered`)
          .set('Authorization', `Bearer ${tokens.chef}`)
          .send({ date: todayYmd, count: 2 });
        expect(deliveredRes.status).toBe(200);
      } else {
        // Trường hợp ngày chạy test rơi vào Thứ Bảy / Chủ Nhật (thực đơn chuẩn Thứ 2 -> Thứ 6): khởi tạo bản ghi MealServing trực tiếp để kiểm tra đối chiếu BGH
        await MealServing.findOneAndUpdate(
          { tenantId, dateKey: todayYmd, classroomId: classroomMam1._id },
          {
            $set: {
              plannedAtCook: 2,
              cookedCount: 2,
              deliveredCount: 2,
              cookedBy: users.chef._id || users.chef.id,
              deliveredBy: users.chef._id || users.chef.id,
              deliveredAt: new Date()
            }
          },
          { upsert: true }
        );
      }

      // Nhập & xuất kho thực phẩm bếp trong ngày để phát sinh chi phí bữa ăn bán trú (420.000đ)
      const supplierRes = await request(app)
        .post('/api/nutrition/suppliers')
        .set('Authorization', `Bearer ${tokens.chef}`)
        .send({
          code: 'NCC-VIETGAP-01',
          name: 'Công ty Thực phẩm Sạch VietGAP Họa Mi',
          phone: '02439998888',
          categories: ['meat', 'vegetable'],
          foodSafetyCert: {
            certNumber: 'GCN-ATTP-2026-889',
            issuedDate: addWorkDays(todayYmd, -60),
            expiryDate: addWorkDays(todayYmd, 300),
            issuingAuthority: 'Chi cục ATVSTP Hà Nội',
            isValid: true
          }
        });
      expect(supplierRes.status).toBe(201);
      const supplierId = supplierRes.body.data._id;

      const ingRes = await request(app)
        .post('/api/nutrition/ingredients')
        .set('Authorization', `Bearer ${tokens.chef}`)
        .send({
          code: 'NL-THITGA-B',
          name: 'Thịt ức gà tươi VietGAP',
          category: 'meat',
          unit: 'kg',
          standardPrice: 140000,
          minStockAlert: 5
        });
      expect(ingRes.status).toBe(201);
      const ingredientId = ingRes.body.data._id;

      const importRes = await request(app)
        .post('/api/nutrition/inventory/import')
        .set('Authorization', `Bearer ${tokens.chef}`)
        .send({
          ingredientId,
          supplierId,
          quantity: 10,
          costPerUnit: 140000,
          expiryDate: addWorkDays(todayYmd, 5),
          batchNumber: 'LOT-GA-001',
          storageLocation: 'Tủ mát số 1'
        });
      expect(importRes.status).toBe(201);

      const exportRes = await request(app)
        .post('/api/nutrition/inventory/export')
        .set('Authorization', `Bearer ${tokens.chef}`)
        .send({
          ingredientId,
          quantity: 3, // 3kg * 140.000đ = 420.000đ
          mealType: 'lunch',
          reason: 'Xuất nấu bữa trưa bán trú'
        });
      expect(exportRes.status).toBe(200);
    });

    test('Bước 2: Hiệu trưởng gọi API /principal, /reports và đối chiếu với phân hệ Tài chính Kế toán (/finance) — Khớp 100% từng đồng', async () => {
      // 1. Gọi API Tổng quan BGH (/principal -> GET /api/reports/executive-summary?month=YYYY-MM)
      const principalSummaryRes = await request(app)
        .get('/api/reports/executive-summary')
        .query({ month: currentMonth })
        .set('Authorization', `Bearer ${tokens.principal}`);
      expect(principalSummaryRes.status).toBe(200);
      const execData = principalSummaryRes.body.data;

      // 2. Gọi API Trang Báo cáo tổng hợp (/reports -> GET /api/reports/finance?period=MM-YYYY & GET /api/reports/dashboard)
      const reportsFinanceRes = await request(app)
        .get('/api/reports/finance')
        .query({ period: currentPeriod })
        .set('Authorization', `Bearer ${tokens.principal}`);
      expect(reportsFinanceRes.status).toBe(200);
      const repFinData = reportsFinanceRes.body.data;

      const reportsDashboardRes = await request(app)
        .get('/api/reports/dashboard')
        .set('Authorization', `Bearer ${tokens.principal}`);
      expect(reportsDashboardRes.status).toBe(200);
      const repDashSummary = reportsDashboardRes.body.data.summary;

      // 3. Gọi API Báo cáo Kế toán tổng hợp (/accounting/report -> GET /api/reports/accounting-summary?month=YYYY-MM) bằng cả Hiệu trưởng và Kế toán
      const accountingSummaryByPrincipal = await request(app)
        .get('/api/reports/accounting-summary')
        .query({ month: currentMonth })
        .set('Authorization', `Bearer ${tokens.principal}`);
      expect(accountingSummaryByPrincipal.status).toBe(200);

      const accountingSummaryByAccountant = await request(app)
        .get('/api/reports/accounting-summary')
        .query({ month: currentMonth })
        .set('Authorization', `Bearer ${tokens.accountant}`);
      expect(accountingSummaryByAccountant.status).toBe(200);
      const accReport = accountingSummaryByAccountant.body.data;

      // 4. Gọi các API gốc của Phân hệ Tài chính Kế toán (/api/finance/...) để đối chiếu chéo
      const [debtsRes, opExpListRes, purExpListRes, cashbookRes, kitchenFinRes] = await Promise.all([
        request(app)
          .get('/api/finance/debts')
          .query({ period: currentPeriod })
          .set('Authorization', `Bearer ${tokens.accountant}`),
        request(app)
          .get('/api/finance/operating-expenses')
          .query({ month: currentMonth })
          .set('Authorization', `Bearer ${tokens.accountant}`),
        request(app)
          .get('/api/finance/expenses')
          .query({ period: currentPeriod })
          .set('Authorization', `Bearer ${tokens.accountant}`),
        request(app)
          .get('/api/finance/cashbook')
          .query({ from: `${currentMonth}-01`, to: todayYmd })
          .set('Authorization', `Bearer ${tokens.accountant}`),
        request(app)
          .get('/api/nutrition/financials/daily')
          .query({ date: todayYmd })
          .set('Authorization', `Bearer ${tokens.principal}`)
      ]);

      expect(debtsRes.status).toBe(200);
      expect(opExpListRes.status).toBe(200);
      expect(purExpListRes.status).toBe(200);
      expect(cashbookRes.status).toBe(200);
      expect(kitchenFinRes.status).toBe(200);

      // --- ĐỐI CHIẾU A: TỔNG PHẢI THU, TỔNG ĐÃ THU, CÔNG NỢ HỌC PHÍ ---
      expect(execData.finance.totalBilled).toBe(EXPECTED_TOTAL_BILLED);
      expect(repFinData.totalAmount).toBe(EXPECTED_TOTAL_BILLED);
      expect(accReport.invoicePeriod.billed).toBe(EXPECTED_TOTAL_BILLED);

      expect(execData.finance.totalCollected).toBe(EXPECTED_TOTAL_COLLECTED);
      expect(repFinData.totalPaid).toBe(EXPECTED_TOTAL_COLLECTED);
      expect(accReport.invoicePeriod.paidToDate).toBe(EXPECTED_TOTAL_COLLECTED);
      expect(repDashSummary.todayRevenue).toBe(EXPECTED_TOTAL_COLLECTED);

      expect(execData.finance.totalRemaining).toBe(EXPECTED_TOTAL_REMAINING);
      expect(repFinData.totalRemaining).toBe(EXPECTED_TOTAL_REMAINING);
      expect(accReport.invoicePeriod.remaining).toBe(EXPECTED_TOTAL_REMAINING);
      expect(debtsRes.body.summary.totalDebt).toBe(EXPECTED_TOTAL_REMAINING);

      // --- ĐỐI CHIẾU B: TỔNG CHI (VẬN HÀNH + MUA SẮM) & DÒNG TIỀN RÒNG ---
      expect(opExpListRes.body.summary.total).toBe(EXPECTED_OPERATING_OUTFLOW);
      expect(purExpListRes.body.summary.total).toBe(EXPECTED_PURCHASE_OUTFLOW);

      expect(execData.finance.cashflow.operatingOutflow).toBe(EXPECTED_OPERATING_OUTFLOW);
      expect(accReport.cashFlow.operatingOutflow).toBe(EXPECTED_OPERATING_OUTFLOW);

      expect(execData.finance.cashflow.purchaseOutflow).toBe(EXPECTED_PURCHASE_OUTFLOW);
      expect(accReport.cashFlow.purchaseOutflow).toBe(EXPECTED_PURCHASE_OUTFLOW);

      expect(execData.finance.cashflow.tuitionIncome).toBe(EXPECTED_TOTAL_COLLECTED);
      expect(accReport.cashFlow.tuitionIncome).toBe(EXPECTED_TOTAL_COLLECTED);

      expect(execData.finance.cashflow.totalOutflow).toBe(EXPECTED_TOTAL_OUTFLOW);
      expect(execData.finance.cashflow.netCashflow).toBe(EXPECTED_NET_CASHFLOW);
      expect(accReport.cashFlow.recordedNet).toBe(EXPECTED_NET_CASHFLOW);

      // Đối chiếu sổ quỹ (cashbook overall): Tiền mặt + Chuyển khoản khớp 100%
      const cbOverall = cashbookRes.body.overall;
      const totalCashbookIn = cbOverall.cashIn + cbOverall.bankIn + cbOverall.walletIn;
      const totalCashbookOut = cbOverall.cashOut + cbOverall.bankOut + cbOverall.walletOut;
      expect(totalCashbookIn).toBe(EXPECTED_TOTAL_COLLECTED);
      expect(totalCashbookOut).toBe(EXPECTED_TOTAL_OUTFLOW);

      // --- ĐỐI CHIẾU C: SỐ LIỆU BÁN TRÚ & CHI PHÍ BẾP ĂN TRONG NGÀY ---
      const todayDowForMenu = new Date(`${todayYmd}T00:00:00.000Z`).getUTCDay();
      const expectedHasMenuToday = todayDowForMenu >= 1 && todayDowForMenu <= 5;
      expect(execData.boardingAndKitchen.hasApprovedMenuToday).toBe(expectedHasMenuToday);
      expect(execData.boardingAndKitchen.attendedStudentsToday).toBe(2);
      expect(execData.boardingAndKitchen.cookedMealsToday).toBe(2);
      expect(execData.boardingAndKitchen.deliveredMealsToday).toBe(2);

      const kFin = kitchenFinRes.body.data;
      expect(kFin.totalStudentsPresent).toBe(2);
      expect(kFin.totalRecommendedServings).toBe(2);
      expect(kFin.totalIngredientCost).toBe(KITCHEN_INGREDIENT_EXPORT_COST); // 420.000đ
      expect(kFin.actualCostPerStudent).toBe(210000);

      // --- ĐỐI CHIẾU D: CHUYỂN ĐỔI KỲ BÁO CÁO SANG THÁNG TRƯỚC (KHÔNG CÓ DỮ LIỆU -> TRẢ VỀ 0 AN TOÀN, KHÔNG NaN/null) ---
      const prevMonthNum = Number(monthStr) === 1 ? 12 : Number(monthStr) - 1;
      const prevYearNum = Number(monthStr) === 1 ? Number(yearStr) - 1 : Number(yearStr);
      const prevMonthStr = `${prevYearNum}-${String(prevMonthNum).padStart(2, '0')}`;
      const prevPeriodStr = `${String(prevMonthNum).padStart(2, '0')}-${prevYearNum}`;

      const [emptyExecRes, emptyRepFinRes, emptyAccRes] = await Promise.all([
        request(app)
          .get('/api/reports/executive-summary')
          .query({ month: prevMonthStr })
          .set('Authorization', `Bearer ${tokens.principal}`),
        request(app)
          .get('/api/reports/finance')
          .query({ period: prevPeriodStr })
          .set('Authorization', `Bearer ${tokens.principal}`),
        request(app)
          .get('/api/reports/accounting-summary')
          .query({ month: prevMonthStr })
          .set('Authorization', `Bearer ${tokens.accountant}`)
      ]);

      expect(emptyExecRes.status).toBe(200);
      expect(emptyRepFinRes.status).toBe(200);
      expect(emptyAccRes.status).toBe(200);

      expect(emptyExecRes.body.data.finance.totalBilled).toBe(0);
      expect(emptyExecRes.body.data.finance.totalCollected).toBe(0);
      expect(emptyExecRes.body.data.finance.totalRemaining).toBe(0);
      expect(emptyExecRes.body.data.finance.collectionRate).toBe(0);
      expect(Number.isNaN(emptyExecRes.body.data.finance.collectionRate)).toBe(false);

      expect(emptyRepFinRes.body.data.totalAmount).toBe(0);
      expect(emptyRepFinRes.body.data.totalPaid).toBe(0);
      expect(emptyRepFinRes.body.data.totalRemaining).toBe(0);

      expect(emptyAccRes.body.data.invoicePeriod.billed).toBe(0);
      expect(emptyAccRes.body.data.cashFlow.recordedNet).toBe(0);
    });

    test('Bước 3: Kiểm tra trường hợp biên lệch dòng tiền khi học phí thu ở kỳ khác hoặc phát sinh chi lương thiếu phương thức thanh toán', async () => {
      // Phát sinh 1 phiếu lương đã chi (status: 'paid') nhưng paymentMethod = undefined (dữ liệu legacy/thiếu method)
      const legacyPayroll = await Payroll.create({
        tenantId,
        employeeId: new mongoose.Types.ObjectId(),
        employeeCode: 'NV-LEGACY',
        employeeName: 'Nhân sự kiểm tra đối chiếu',
        role: 'teacher',
        month: Number(monthStr),
        year: Number(yearStr),
        baseSalary: 9000000,
        standardDays: 22,
        actualWorkDays: 22,
        netSalary: 9000000,
        status: 'paid',
        paidAt: new Date(`${todayYmd}T06:00:00.000Z`)
      });

      const [execAfterPayroll, accAfterPayroll] = await Promise.all([
        request(app)
          .get('/api/reports/executive-summary')
          .query({ month: currentMonth })
          .set('Authorization', `Bearer ${tokens.principal}`),
        request(app)
          .get('/api/reports/accounting-summary')
          .query({ month: currentMonth })
          .set('Authorization', `Bearer ${tokens.accountant}`)
      ]);

      expect(execAfterPayroll.status).toBe(200);
      expect(accAfterPayroll.status).toBe(200);

      // Cả /principal và /accounting/report đều tính chung 9.000.000đ vào payrollOutflow -> tổng chi = 4.800.000 + 9.000.000 = 13.800.000đ
      expect(execAfterPayroll.body.data.finance.cashflow.payrollOutflow).toBe(9000000);
      expect(accAfterPayroll.body.data.cashFlow.payrollOutflow).toBe(9000000);
      expect(execAfterPayroll.body.data.finance.cashflow.totalOutflow).toBe(EXPECTED_TOTAL_OUTFLOW + 9000000);
      expect(execAfterPayroll.body.data.finance.cashflow.netCashflow).toBe(
        accAfterPayroll.body.data.cashFlow.recordedNet
      );

      // Đồng thời cashFlow.byMethod ghi nhận unknownAmount = 9.000.000đ để cảnh báo Kế toán rà soát chứng từ
      expect(accAfterPayroll.body.data.cashFlow.byMethod.unknownAmount).toBe(9000000);

      await Payroll.deleteOne({ _id: legacyPayroll._id });
    });
  });
});
