'use strict';

/**
 * @fileoverview Kịch bản xóa sạch dữ liệu cũ và khởi tạo bộ dữ liệu vận hành thực tế 6 tháng
 * cho hệ thống Đa Trường Mầm Non (`school-management-api`).
 *
 * Cách chạy:
 *   cd backend && npm run seed:reset-6m
 *
 * Đặc điểm thiết kế chuẩn thực tế vận hành 5–6 tháng:
 * 1. Tự động neo mốc thời gian động theo ngày hiện tại (`Asia/Ho_Chi_Minh`) lùi về 5 tháng trước (`M-5` -> `M0`)
 *    và tuần tới (`W+1`) để mọi màn hình, bộ lọc tháng/tuần/ngày mặc định đều có sẵn số liệu sống 100%.
 * 2. Khởi tạo 4 trường mầm non ở các giai đoạn phát triển khác nhau trên trung tâm SuperAdmin:
 *    - `HOANANG-A`: Trường Mầm non Hoa Nắng (6 tháng vận hành, 2 phân hiệu, 6 lớp từ Nhà trẻ đến Mẫu giáo lớn,
 *      48 học sinh, đầy đủ 10 nhóm tài khoản theo từng chức năng chuyên môn, 100% phân hệ).
 *    - `SAOMAI`: Trường Mầm non Sao Mai (5 tháng vận hành, 4 lớp, 24 học sinh, Gói Professional).
 *    - `BINHMINH`: Trường Mầm non Bình Minh Xanh (4 tháng vận hành, 3 lớp, 18 học sinh, Gói Standard + Add-on).
 *    - `TUOITHO`: Trường Mầm non Tuổi Thơ Hạnh Phúc (1 tháng vận hành, 2 lớp, 12 học sinh, Gói Dùng thử).
 * 3. Dữ liệu liên kết chặt chẽ xuyên suốt 7 phân vùng (Zone 1 -> Zone 7):
 *    - Giáo viên chủ nhiệm & Giáo viên phụ lớp / Bảo mẫu đều được phân công lớp đầy đủ.
 *    - Điểm danh học sinh & Chấm công nhân sự 6 tháng khớp với Bảng lương 6 tháng và Chốt suất ăn Bếp.
 *    - Hóa đơn học phí, Phiếu thu, Chi phí vận hành 6 tháng kèm Khóa sổ kế toán (`AccountingPeriod`) các tháng cũ
 *      khớp chữ ký SHA-256 (`sourceHash`) thực tế.
 *    - Thực đơn tuần trước & tuần này (`published`, có xử lý khay ăn thay thế cho trẻ dị ứng), tuần tới (`pending_approval`
 *      chờ Hiệu trưởng / Tổng phụ trách duyệt), Lưu mẫu thức ăn 24h chuẩn QĐ 1246/BYT và cảnh báo kho FEFO.
 */

require('../config/loadEnv');
const { createHash } = require('crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const connectDB = require('../config/database');
const {
  DEFAULT_SCHOOL_TIMEZONE,
  addWorkDays,
  getWorkDate,
  startOfWorkDate
} = require('../utils/dateHelpers');
const { encryptHandoverPassword } = require('../utils/handoverCredentialCrypto');
const { ensureDefaultSuperAdminAccount } = require('../services/defaultAdminBootstrapService');
const { ensureMultiTenantIndexes } = require('../services/multiTenantIndexService');
const { ALL_ENABLED_MODULES } = require('../services/superAdminControlService');
const { buildAccountingReport } = require('../controllers/accountingReportController');

// Zone 1: System & SaaS
const Tenant = require('../models/zone1_system/Tenant');
const Permission = require('../models/zone1_system/Permission');
const PlatformAdmin = require('../models/zone1_system/PlatformAdmin');
const PlatformAuditLog = require('../models/zone1_system/PlatformAuditLog');
const SystemSetting = require('../models/zone1_system/SystemSetting');
const AuditLog = require('../models/zone1_system/AuditLog');
const User = require('../models/zone1_system/User');
const Notification = require('../models/zone1_system/Notification');
const Conversation = require('../models/zone1_system/Conversation');
const ChatMessage = require('../models/zone1_system/ChatMessage');

// Zone 2: HR & Timekeeping
const Department = require('../models/zone2_hr/Department');
const Employee = require('../models/zone2_hr/Employee');
const StaffShift = require('../models/zone2_hr/StaffShift');
const AttendanceRecord = require('../models/zone2_hr/AttendanceRecord');
const LeaveRequest = require('../models/zone2_hr/LeaveRequest');
const StaffReplacement = require('../models/zone2_hr/StaffReplacement');
const Payroll = require('../models/zone2_hr/Payroll');
const InternalAnnouncement = require('../models/zone2_hr/InternalAnnouncement');
const TimekeepingDevice = require('../models/zone2_hr/TimekeepingDevice');
const TimekeepingWebhookLog = require('../models/zone2_hr/TimekeepingWebhookLog');

// Zone 3: School Operations
const Classroom = require('../models/zone3_school/Classroom');
const Student = require('../models/zone3_school/Student');
const StudentCodeCounter = require('../models/zone3_school/StudentCodeCounter');
const StudentAttendance = require('../models/zone3_school/StudentAttendance');
const StudentLeaveRequest = require('../models/zone3_school/StudentLeaveRequest');
const ClassroomAnnouncement = require('../models/zone3_school/ClassroomAnnouncement');
const ClassroomDailyCareReport = require('../models/zone3_school/ClassroomDailyCareReport');
const PickupRecord = require('../models/zone3_school/PickupRecord');
const SchoolVisitor = require('../models/zone3_school/SchoolVisitor');
const GuardShiftHandover = require('../models/zone3_school/GuardShiftHandover');
const SupplierDelivery = require('../models/zone3_school/SupplierDelivery');
const ParentFeedback = require('../models/zone3_school/ParentFeedback');

// Zone 4: Finance
const FeeSchedule = require('../models/zone4_finance/FeeSchedule');
const TuitionFee = require('../models/zone4_finance/TuitionFee');
const Payment = require('../models/zone4_finance/Payment');
const OperatingExpense = require('../models/zone4_finance/OperatingExpense');
const OperatingExpenseRequest = require('../models/zone4_finance/OperatingExpenseRequest');
const TuitionRefundRequest = require('../models/zone4_finance/TuitionRefundRequest');
const AccountingPeriod = require('../models/zone4_finance/AccountingPeriod');
const DailyCashReconciliation = require('../models/zone4_finance/DailyCashReconciliation');

// Zone 5: Nutrition
const Supplier = require('../models/zone5_nutrition/Supplier');
const IngredientMaster = require('../models/zone5_nutrition/IngredientMaster');
const Inventory = require('../models/zone5_nutrition/Inventory');
const InventoryTransaction = require('../models/zone5_nutrition/InventoryTransaction');
const Dish = require('../models/zone5_nutrition/Dish');
const Menu = require('../models/zone5_nutrition/Menu');
const MealServing = require('../models/zone5_nutrition/MealServing');
const FoodSample = require('../models/zone5_nutrition/FoodSample');

// Zone 6: Procurement & Assets
const ItemMaster = require('../models/zone6_procurement/ItemMaster');
const ProcurementRequest = require('../models/zone6_procurement/ProcurementRequest');
const PurchaseOrder = require('../models/zone6_procurement/PurchaseOrder');
const Asset = require('../models/zone6_procurement/Asset');

const DEFAULT_DEMO_PASSWORD = process.env.DEMO_SEED_PASSWORD || '123456';

const ALL_PERMISSIONS = [
  { name: 'system.manage', module: 'system', resource: 'system', action: 'manage', description: 'Quản trị hệ thống' },
  { name: 'user.manage', module: 'system', resource: 'user', action: 'manage', description: 'Quản lý người dùng' },
  { name: 'student.read', module: 'school', resource: 'student', action: 'read', description: 'Xem danh sách học sinh' },
  { name: 'student.create', module: 'school', resource: 'student', action: 'create', description: 'Thêm học sinh' },
  { name: 'student.update', module: 'school', resource: 'student', action: 'update', description: 'Cập nhật học sinh' },
  { name: 'student.delete', module: 'school', resource: 'student', action: 'delete', description: 'Xóa học sinh' },
  { name: 'student.view_own', module: 'school', resource: 'student', action: 'view_own', description: 'Xem hồ sơ con' },
  { name: 'classroom.read', module: 'school', resource: 'classroom', action: 'read', description: 'Xem lớp học' },
  { name: 'classroom.manage', module: 'school', resource: 'classroom', action: 'manage', description: 'Quản lý lớp học' },
  { name: 'attendance.manage', module: 'school', resource: 'attendance', action: 'manage', description: 'Điểm danh học sinh' },
  { name: 'tuition.read', module: 'finance', resource: 'tuition', action: 'read', description: 'Xem học phí' },
  { name: 'tuition.create', module: 'finance', resource: 'tuition', action: 'create', description: 'Tạo hóa đơn học phí' },
  { name: 'tuition.update', module: 'finance', resource: 'tuition', action: 'update', description: 'Cập nhật hóa đơn' },
  { name: 'payment.create', module: 'finance', resource: 'payment', action: 'create', description: 'Ghi nhận thanh toán' },
  { name: 'finance.report', module: 'finance', resource: 'report', action: 'read', description: 'Báo cáo tài chính' },
  { name: 'menu.manage', module: 'nutrition', resource: 'menu', action: 'manage', description: 'Quản lý thực đơn' },
  { name: 'inventory.manage', module: 'nutrition', resource: 'inventory', action: 'manage', description: 'Quản lý kho bếp' },
  { name: 'ingredient.manage', module: 'nutrition', resource: 'ingredient', action: 'manage', description: 'Quản lý nguyên liệu' },
  { name: 'foodsample.manage', module: 'nutrition', resource: 'foodsample', action: 'manage', description: 'Lưu mẫu thức ăn' },
  { name: 'kitchen.equipment', module: 'nutrition', resource: 'equipment', action: 'manage', description: 'Thiết bị nhà bếp' },
  { name: 'kitchen.staff', module: 'nutrition', resource: 'staff', action: 'manage', description: 'Nhân sự nhà bếp' },
  { name: 'kitchen.financial', module: 'nutrition', resource: 'financial', action: 'read', description: 'Đối soát chi phí bếp' },
  { name: 'procurement.manage', module: 'procurement', resource: 'procurement', action: 'manage', description: 'Quản lý mua sắm' },
  { name: 'asset.manage', module: 'procurement', resource: 'asset', action: 'manage', description: 'Quản lý tài sản' },
  { name: 'attendance.correction', module: 'hr', resource: 'attendance', action: 'approve', description: 'Duyệt điều chỉnh công' },
  { name: 'employee.manage', module: 'hr', resource: 'employee', action: 'manage', description: 'Quản lý hồ sơ nhân sự' },
  { name: 'payroll.manage', module: 'hr', resource: 'payroll', action: 'manage', description: 'Quản lý bảng lương' },
  { name: 'report.read', module: 'report', resource: 'report', action: 'read', description: 'Xem báo cáo tổng hợp' },
  { name: 'report.manage', module: 'report', resource: 'report', action: 'manage', description: 'Quản lý báo cáo' }
];

const ROLE_PERMISSION_NAMES = {
  admin: ALL_PERMISSIONS.map((p) => p.name),
  principal: [
    'student.read', 'classroom.read', 'classroom.manage', 'attendance.manage',
    'tuition.read', 'finance.report', 'report.read', 'report.manage',
    'attendance.correction', 'employee.manage', 'payroll.manage', 'procurement.manage', 'asset.manage'
  ],
  hr: ['user.manage', 'employee.manage', 'payroll.manage', 'attendance.correction', 'report.read'],
  accountant: ['tuition.read', 'tuition.create', 'tuition.update', 'payment.create', 'finance.report', 'report.read'],
  teacher: ['student.read', 'student.create', 'student.update', 'classroom.read', 'attendance.manage'],
  chef: ['menu.manage', 'inventory.manage', 'ingredient.manage', 'foodsample.manage', 'kitchen.equipment', 'kitchen.staff', 'kitchen.financial'],
  guard: ['attendance.manage'],
  parent: ['student.view_own']
};

const pad2 = (n) => String(n).padStart(2, '0');

const toAsciiHolder = (str) =>
  String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .replace(/\(.*\)/g, '')
    .replace(/[^a-zA-Z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

const getIsoWeekNumber = (workDate) => {
  const [year, month, day] = workDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - weekday);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
};

const getSchoolYearForDate = (workDate) => {
  const [year, month] = workDate.split('-').map(Number);
  return month >= 8 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
};

const getMondayOfWorkDate = (workDate) => {
  const [year, month, day] = workDate.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, day));
  const dow = d.getUTCDay() || 7; // 1 = Mon .. 7 = Sun
  return addWorkDays(workDate, -(dow - 1));
};

const isWeekdayYmd = (workDate) => {
  const [year, month, day] = workDate.split('-').map(Number);
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return dow >= 1 && dow <= 5;
};

/**
 * Sinh danh sách 6 tháng gần nhất tính đến tháng hiện tại (`M-5` .. `M0`).
 */
const buildRecentMonths = (todayKey, count = 6) => {
  const [curY, curM] = todayKey.split('-').map(Number);
  const months = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const d = new Date(Date.UTC(curY, curM - 1 - offset, 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    months.push({
      indexFromPast: count - 1 - offset,
      offset, // 0 = tháng hiện tại, 1 = tháng trước, ...
      year: y,
      month: m,
      ym: `${y}-${pad2(m)}`,       // 'YYYY-MM' (dùng cho AccountingPeriod, growthRecords)
      period: `${pad2(m)}-${y}`,   // 'MM-YYYY' (dùng cho FeeSchedule, TuitionFee)
      firstDayYmd: `${y}-${pad2(m)}-01`,
      tenthDayDate: new Date(`${y}-${pad2(m)}-10T09:00:00+07:00`),
      dueDate: new Date(`${y}-${pad2(m)}-25T17:00:00+07:00`)
    });
  }
  return months;
};

const computeAccountingSignature = (report) =>
  createHash('sha256')
    .update(
      JSON.stringify({
        invoices: report.invoicePeriod.byClass.map(({ classroomId, invoices, billed }) => [
          String(classroomId),
          invoices,
          billed
        ]),
        payroll: report.payrollPeriod,
        cash: report.cashFlow.daily.map(({ workDate, sourceSignature }) => [workDate, sourceSignature])
      })
    )
    .digest('hex');

/**
 * Xóa sạch toàn bộ dữ liệu cũ trong tất cả collection hiện có của DB để làm sạch triệt để 100%.
 */
const wipeAllDatabaseCollections = async (db) => {
  const collections = await db.collections();
  await Promise.all(
    collections
      .filter((col) => !col.collectionName.startsWith('system.'))
      .map((col) => col.deleteMany({}))
  );
  console.log(`🧹 Đã xóa sạch dữ liệu cũ trên ${collections.length} bảng (collections).`);
};

/**
 * Khởi tạo danh mục 29 quyền hệ thống.
 */
const seedPermissionsCatalog = async () => {
  await Permission.bulkWrite(
    ALL_PERMISSIONS.map((perm) => ({
      updateOne: {
        filter: { name: perm.name },
        update: { $set: perm },
        upsert: true
      }
    }))
  );
  const docs = await Permission.find({}).select('_id name').lean();
  return Object.fromEntries(docs.map((d) => [d.name, d._id]));
};

/**
 * Tạo tài khoản người dùng kèm mã hóa mật khẩu khởi tạo cho Phiếu bàn giao.
 */
const createSchoolUser = async ({
  tenantId,
  passwordHash,
  plainPassword,
  permMap,
  username,
  role,
  fullName,
  gender = 'female',
  phone,
  email,
  address = 'Quận Cầu Giấy, Hà Nội',
  employeeId = '',
  position = '',
  departmentCode = '',
  campus = 'Cơ sở chính',
  campusCode = 'CS-CHINH',
  campusScope = undefined,
  baseSalary = 0,
  hireDate = new Date('2025-06-01'),
  createdAt = new Date('2026-06-15')
}) => {
  const permIds = (ROLE_PERMISSION_NAMES[role] || []).map((n) => permMap[n]).filter(Boolean);
  const encryptedPassword = encryptHandoverPassword(tenantId, plainPassword);

  const doc = new User({
    tenantId,
    username,
    passwordHash,
    role,
    permissions: permIds,
    campus,
    campusCode,
    ...(campusScope ? { campusScope } : {}),
    profile: {
      fullName,
      gender,
      phone,
      email,
      address,
      ethnicity: 'Kinh'
    },
    ...(employeeId
      ? {
          employeeInfo: {
            employeeId: String(employeeId),
            baseSalary: baseSalary || 9000000,
            position: position || (role === 'admin' ? 'principal' : role === 'guard' ? 'security' : role),
            departmentCode: departmentCode || undefined,
            campus,
            campusCode,
            hireDate
          }
        }
      : {}),
    status: 'active',
    handoverSlip: {
      issuedAt: createdAt,
      issuedByName: 'Ban Quản trị Nhà trường',
      issueType: role === 'parent' ? 'auto_parent' : 'new_account',
      encryptedPassword,
      passwordChangedByUser: false
    },
    createdAt,
    updatedAt: new Date()
  });

  await doc.save();
  return doc;
};

/**
 * Dựng thực đơn 5 ngày (Thứ Hai -> Thứ Sáu) từ danh mục món ăn đã tạo.
 */
const buildWeekDaysPlan = (mondayYmd, dishMap, weekVariant = 0) => {
  const dayNames = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
  const breakfastPool = ['Cháo yến mạch thịt bằm', 'Phở bò tươi mềm', 'Súp gà ngô non nấm hương', 'Nui sao hầm xương rau củ', 'Cháo cá hồi bí đỏ phô mai'];
  const morningSnackPool = ['Sữa hạt óc chó hạnh nhân', 'Sữa tươi tiệt trùng ít đường', 'Chuối chín & Váng sữa', 'Sữa chua men sống tự nhiên', 'Nước cam tươi mật ong ấm'];
  const mainPool = ['Cơm mềm cá hồi sốt cam', 'Thịt heo viên hầm củ quả', 'Ức gà áp chảo sốt nấm', 'Thịt bò hầm khoai tây cà rốt', 'Trứng cuộn thịt bằm hấp mềm'];
  const stirPool = ['Bí đỏ xào tỏi non', 'Su su cà rốt xào thịt nạc', 'Đậu Hà Lan xào bắp ngọt', 'Bắp cải tím xào dầu oliu', 'Bông cải xanh hấp mềm'];
  const soupPool = ['Canh sườn non hầm củ quả', 'Canh rau ngót thịt bằm', 'Canh bí đao nấu tôm bóc nõn', 'Canh mồng tơi nấu thịt nạc', 'Canh khoai mỡ nấu thịt bằm'];
  const dessertPool = ['Thanh long đỏ cắt hạt lựu', 'Đu đủ chín mềm', 'Táo hấp quế dịu nhẹ', 'Lê Hàn Quốc gọt vỏ', 'Dưa lưới ngọt mát'];
  const afternoonPool = ['Bánh flan trứng sữa tươi', 'Chè đậu xanh hạt sen', 'Bánh bao sữa nhân thịt', 'Súp bí đỏ kem tươi', 'Cháo sườn non hạt sen'];

  const ref = (name) => {
    const d = dishMap[name];
    return { dishId: d._id, dishName: d.name, calories: d.calories || 160, notes: '' };
  };

  return dayNames.map((dayName, idx) => {
    const pick = (pool) => pool[(idx + weekVariant) % pool.length];
    const bf = ref(pick(breakfastPool));
    const ms = ref(pick(morningSnackPool));
    const main = ref(pick(mainPool));
    const stir = ref(pick(stirPool));
    const soup = ref(pick(soupPool));
    const des = ref(pick(dessertPool));
    const af = ref(pick(afternoonPool));
    const lunchCal = main.calories + stir.calories + soup.calories + des.calories;

    return {
      dayOfWeek: dayName,
      date: startOfWorkDate(addWorkDays(mondayYmd, idx)),
      breakfast: { ...bf, items: [bf] },
      morningSnack: { ...ms, items: [ms] },
      lunch: {
        mainDish: { dishId: main.dishId, dishName: main.dishName },
        stirFryDish: { dishId: stir.dishId, dishName: stir.dishName },
        soupDish: { dishId: soup.dishId, dishName: soup.dishName },
        dessert: { dishId: des.dishId, dishName: des.dishName },
        mainDishes: [main],
        stirFryDishes: [stir],
        soupDishes: [soup],
        desserts: [des],
        calories: lunchCal,
        notes: 'Chế biến mềm chuẩn mầm non, nhạt muối'
      },
      afternoonSnack: { ...af, items: [af] },
      totalCalories: bf.calories + ms.calories + lunchCal + af.calories
    };
  });
};

/**
 * Khởi tạo dữ liệu chi tiết 6 tháng cho Trường trọng điểm `HOANANG-A`.
 */
const seedPrimarySchoolSixMonths = async ({
  passwordHash,
  plainPassword,
  permMap,
  todayKey,
  months6
}) => {
  const schoolCreatedAt = startOfWorkDate(months6[0].firstDayYmd);
  const currentSchoolYear = getSchoolYearForDate(todayKey);
  const now = new Date();

  const tenant = await Tenant.create({
    code: 'HOANANG-A',
    name: 'Trường Mầm non Hoa Nắng',
    organizationCode: 'HOANANG',
    status: 'active',
    subscriptionPlan: 'enterprise',
    enabledModules: [...ALL_ENABLED_MODULES],
    contactEmail: 'vanphong@hoanang.edu.vn',
    contactPhone: '02438889999',
    address: 'Số 68 Trần Thái Tông, Quận Cầu Giấy, Hà Nội',
    representativeName: 'ThS. Trương Đình Hoàng',
    licenseExpiresAt: new Date(now.getTime() + 365 * 86400000),
    campuses: [
      {
        code: 'CS-CHINH',
        name: 'Cơ sở chính',
        address: 'Số 68 Trần Thái Tông, Quận Cầu Giấy, Hà Nội',
        phone: '02438889999',
        managerName: 'ThS. Trương Đình Hoàng',
        openTime: '07:00',
        closeTime: '17:30',
        maxClassrooms: 20,
        isActive: true
      },
      {
        code: 'PH-MYDINH',
        name: 'Cơ sở 2 - Mỹ Đình',
        address: 'KĐT Mỹ Đình 1, Quận Nam Từ Liêm, Hà Nội',
        phone: '02438886688',
        managerName: 'ThS. Nguyễn Thu Hà',
        openTime: '07:00',
        closeTime: '17:30',
        maxClassrooms: 12,
        isActive: true
      }
    ],
    quotas: { maxCampuses: 3, maxStudents: 600, maxStaff: 120 },
    saasBilling: {
      discountPercent: 10,
      billingNote: 'Hợp đồng Trường Mầm non Hoa Nắng (Gói Toàn diện 16 phân hệ)'
    },
    createdAt: schoolCreatedAt,
    updatedAt: now
  });

  // 1. Tạo đầy đủ 15 tài khoản cán bộ nhân viên theo từng chức năng chuyên biệt (mã nhân sự 1 -> 15)
  const staffDefs = [
    { key: 'admin', code: '1', username: 'admin', role: 'admin', pos: 'principal', deptCode: 'BOARD_OF_DIRECTORS', payrollRole: 'principal', fullName: 'Nguyễn Minh Quản', gender: 'male', phone: '0901000001', email: 'admin@hoanang.edu.vn', salary: 16500000, degree: 'bachelor', major: 'Công nghệ & Quản trị Trường học' },
    { key: 'principal', code: '2', username: 'principal', role: 'principal', pos: 'principal', deptCode: 'BOARD_OF_DIRECTORS', payrollRole: 'principal', fullName: 'Trương Đình Hoàng', gender: 'male', phone: '0901000002', email: 'hieutruong@hoanang.edu.vn', salary: 22000000, degree: 'postgraduate', major: 'Quản lý Giáo dục Mầm non' },
    { key: 'supervisor', code: '3', username: 'tongphutrach', role: 'teacher', pos: 'youth_leader', deptCode: 'SUBJECT_COORDINATION', payrollRole: 'teacher', fullName: 'Cô Đặng Thu Trang', gender: 'female', phone: '0901000003', email: 'tongphutrach@hoanang.edu.vn', salary: 13500000, degree: 'bachelor', major: 'Sư phạm Mầm non Chất lượng cao' },
    { key: 'hr', code: '4', username: 'hr', role: 'hr', pos: 'hr', deptCode: 'HR_ADMINISTRATION', payrollRole: 'hr', fullName: 'Lê Hoàng Yến', gender: 'female', phone: '0901000004', email: 'nhansu@hoanang.edu.vn', salary: 12500000, degree: 'bachelor', major: 'Quản trị Nhân lực' },
    { key: 'accountant', code: '5', username: 'accountant', role: 'accountant', pos: 'chief_accountant', deptCode: 'FINANCE_ACCOUNTING', payrollRole: 'accountant', fullName: 'Phạm Quốc Tuấn', gender: 'male', phone: '0901000005', email: 'ketoan@hoanang.edu.vn', salary: 14000000, degree: 'bachelor', major: 'Kế toán – Kiểm toán' },
    { key: 'chef', code: '6', username: 'chef', role: 'chef', pos: 'head_chef', deptCode: 'BOARDING_KITCHEN', payrollRole: 'chef', fullName: 'Đặng Văn Hùng', gender: 'male', phone: '0901000006', email: 'beptruong@hoanang.edu.vn', salary: 11500000, degree: 'college', major: 'Kỹ thuật Chế biến Dinh dưỡng Học đường' },
    { key: 'subChef', code: '7', username: 'phubep', role: 'chef', pos: 'chef', deptCode: 'BOARDING_KITCHEN', payrollRole: 'chef', fullName: 'Trần Thị Hoa', gender: 'female', phone: '0901000007', email: 'phubep@hoanang.edu.vn', salary: 8500000, degree: 'intermediate', major: 'Dinh dưỡng Bán trú' },
    { key: 'guard', code: '8', username: 'guard', role: 'guard', pos: 'security', deptCode: 'SECURITY_OPERATIONS', payrollRole: 'guard', fullName: 'Hoàng Văn Bình', gender: 'male', phone: '0901000008', email: 'baove@hoanang.edu.vn', salary: 8200000, degree: 'high_school', major: 'Nghiệp vụ An ninh Trường học' },
    { key: 'teacher', code: '9', username: 'teacher', role: 'teacher', pos: 'teacher', deptCode: 'KINDERGARTEN_BLOCK', payrollRole: 'teacher', fullName: 'Cô Nguyễn Thị Mai', gender: 'female', phone: '0901000009', email: 'mai.gv@hoanang.edu.vn', salary: 10500000, degree: 'bachelor', major: 'Giáo dục Mầm non' },
    { key: 'teacher2', code: '10', username: 'teacher2', role: 'teacher', pos: 'teacher', deptCode: 'KINDERGARTEN_BLOCK', payrollRole: 'teacher', fullName: 'Cô Vũ Thanh Lan', gender: 'female', phone: '0901000010', email: 'lan.gv@hoanang.edu.vn', salary: 10200000, degree: 'bachelor', major: 'Giáo dục Mầm non' },
    { key: 'gvAnhDuong1', code: '11', username: 'gv_anhduong1', role: 'teacher', pos: 'teacher', deptCode: 'NURSERY_BLOCK', payrollRole: 'teacher', fullName: 'Cô Phạm Thu Thủy', gender: 'female', phone: '0901000011', email: 'thuy.gv@hoanang.edu.vn', salary: 10000000, degree: 'college', major: 'Chăm sóc Giáo dục Nhà trẻ' },
    { key: 'gvAnhDuong2', code: '12', username: 'gv_anhduong2', role: 'teacher', pos: 'teacher', deptCode: 'NURSERY_BLOCK', payrollRole: 'teacher', fullName: 'Cô Hoàng Minh Ngọc', gender: 'female', phone: '0901000012', email: 'ngoc.gv@hoanang.edu.vn', salary: 10000000, degree: 'bachelor', major: 'Giáo dục Mầm non' },
    { key: 'gvHoaLa1', code: '13', username: 'gv_hoala1', role: 'teacher', pos: 'teacher', deptCode: 'KINDERGARTEN_BLOCK', payrollRole: 'teacher', campus: 'Cơ sở 2 - Mỹ Đình', campusCode: 'PH-MYDINH', campusScope: 'campus', fullName: 'Cô Lê Phương Thảo', gender: 'female', phone: '0901000013', email: 'thao.gv@hoanang.edu.vn', salary: 10800000, degree: 'bachelor', major: 'Sư phạm Mầm non' },
    { key: 'gvMamXanhB', code: '14', username: 'gv_mamxanhb', role: 'teacher', pos: 'teacher', deptCode: 'KINDERGARTEN_BLOCK', payrollRole: 'teacher', campus: 'Cơ sở 2 - Mỹ Đình', campusCode: 'PH-MYDINH', campusScope: 'campus', fullName: 'Cô Bùi Khánh Chi', gender: 'female', phone: '0901000014', email: 'chi.gv@hoanang.edu.vn', salary: 10000000, degree: 'bachelor', major: 'Sư phạm Mầm non' },
    { key: 'supportTeacher1', code: '15', username: 'giaovienphu', role: 'teacher', pos: 'assistant_teacher', deptCode: 'NURSERY_BLOCK', payrollRole: 'teacher', fullName: 'Cô Đỗ Thị Lan (Bảo mẫu)', gender: 'female', phone: '0901000015', email: 'giaovienphu@hoanang.edu.vn', salary: 8600000, degree: 'college', major: 'Bảo mẫu – Chăm sóc trẻ' },
    { key: 'supportTeacher2', code: '16', username: 'baomau2', role: 'teacher', pos: 'assistant_teacher', deptCode: 'KINDERGARTEN_BLOCK', payrollRole: 'teacher', fullName: 'Cô Nguyễn Thị Hạnh (Bảo mẫu)', gender: 'female', phone: '0901000016', email: 'baomau2@hoanang.edu.vn', salary: 8500000, degree: 'intermediate', major: 'Chăm sóc Giáo dục trẻ' },
    { key: 'adminCs2', code: '17', username: 'admin_cs2', role: 'admin', pos: 'office_admin', deptCode: 'HR_ADMINISTRATION', payrollRole: 'hr', campus: 'Cơ sở 2 - Mỹ Đình', campusCode: 'PH-MYDINH', campusScope: 'campus', fullName: 'Trần Quang Minh (Admin CS2)', gender: 'male', phone: '0901000017', email: 'admin.cs2@hoanang.edu.vn', salary: 13500000, degree: 'bachelor', major: 'Quản trị Hệ thống Giáo dục' },
    { key: 'vicePrincipal', code: '18', username: 'phohieutruong', role: 'principal', pos: 'vice_principal', deptCode: 'BOARD_OF_DIRECTORS', payrollRole: 'principal', campus: 'Cơ sở 2 - Mỹ Đình', campusCode: 'PH-MYDINH', campusScope: 'campus', fullName: 'ThS. Nguyễn Thu Hà (Phó HT CS2)', gender: 'female', phone: '0901000018', email: 'phoht.cs2@hoanang.edu.vn', salary: 17500000, degree: 'postgraduate', major: 'Quản lý Giáo dục Mầm non' },
    { key: 'chefCs2', code: '19', username: 'bep_cs2', role: 'chef', pos: 'head_chef', deptCode: 'BOARDING_KITCHEN', payrollRole: 'chef', campus: 'Cơ sở 2 - Mỹ Đình', campusCode: 'PH-MYDINH', campusScope: 'campus', fullName: 'Lê Văn Tùng (Bếp trưởng CS2)', gender: 'male', phone: '0901000019', email: 'bep.cs2@hoanang.edu.vn', salary: 11200000, degree: 'college', major: 'Kỹ thuật Chế biến Dinh dưỡng' }
  ];

  const [deptBoard, deptNursery, deptKinder, deptKitchen, deptOps] = await Promise.all([
    Department.create({ tenantId: tenant._id, code: 'BOARD_OF_DIRECTORS', name: 'Ban Giám hiệu & Chuyên môn', status: 'active' }),
    Department.create({ tenantId: tenant._id, code: 'NURSERY_BLOCK', name: 'Tổ Nhà trẻ (6 – 36 tháng)', status: 'active' }),
    Department.create({ tenantId: tenant._id, code: 'KINDERGARTEN_BLOCK', name: 'Tổ Mẫu giáo (3 – 6 tuổi)', status: 'active' }),
    Department.create({ tenantId: tenant._id, code: 'BOARDING_KITCHEN', name: 'Tổ Bếp ăn Bán trú & Dinh dưỡng', status: 'active' }),
    Department.create({ tenantId: tenant._id, code: 'ADMIN_FINANCE_SECURITY', name: 'Tổ Hành chính – Kế toán – An ninh', status: 'active' })
  ]);

  const deptMap = {
    BOARD_OF_DIRECTORS: deptBoard._id,
    SUBJECT_COORDINATION: deptBoard._id,
    NURSERY_BLOCK: deptNursery._id,
    KINDERGARTEN_BLOCK: deptKinder._id,
    BOARDING_KITCHEN: deptKitchen._id,
    HR_ADMINISTRATION: deptOps._id,
    FINANCE_ACCOUNTING: deptOps._id,
    SECURITY_OPERATIONS: deptOps._id
  };

  const users = {};
  const employees = {};
  const bankCodes = ['VCB', 'BIDV', 'TCB', 'MBB', 'ACB', 'CTG'];

  for (let i = 0; i < staffDefs.length; i += 1) {
    const s = staffDefs[i];
    const userDoc = await createSchoolUser({
      tenantId: tenant._id,
      passwordHash,
      plainPassword,
      permMap,
      username: s.username,
      role: s.role,
      fullName: s.fullName,
      gender: s.gender,
      phone: s.phone,
      email: s.email,
      employeeId: s.code,
      position: s.pos,
      departmentCode: s.deptCode,
      campus: s.campus || 'Cơ sở chính',
      campusCode: s.campusCode || 'CS-CHINH',
      campusScope: s.campusScope,
      baseSalary: s.salary,
      hireDate: new Date('2025-05-15'),
      createdAt: schoolCreatedAt
    });
    users[s.key] = userDoc;

    // Tài khoản Quản trị vận hành (`role === 'admin'`) chỉ quản trị hệ thống, không tạo hồ sơ `Employee` / Chấm công / Bảng lương
    if (s.role === 'admin') {
      continue;
    }

    const empDoc = await Employee.create({
      tenantId: tenant._id,
      employeeCode: s.code,
      fullName: s.fullName,
      phone: s.phone,
      email: s.email,
      address: 'Quận Cầu Giấy, Hà Nội',
      hometown: 'Hà Nội',
      ethnicity: 'Kinh',
      gender: s.gender,
      birthDate: new Date(1988 + (i % 10), i % 12, 10 + (i % 15)),
      idCard: `001088099${String(100 + i)}`,
      idCardIssueDate: new Date('2022-06-15'),
      idCardIssuePlace: 'CUC_CS_QLHC_TTXH',
      socialInsuranceNumber: `0124689${String(100 + i)}`,
      userId: userDoc._id,
      departmentId: deptMap[s.deptCode] || deptKinder._id,
      position: s.pos,
      payrollRole: s.payrollRole,
      campus: s.campus || 'Cơ sở chính',
      campusCode: s.campusCode || 'CS-CHINH',
      contractType: 'indefinite',
      contractNumber: `HD-HN-2025-${pad2(i + 1)}`,
      contractSignedDate: new Date('2025-05-15'),
      contractStartDate: new Date('2025-05-15'),
      qualification: {
        degree: s.degree,
        major: s.major,
        institution: 'Đại học Sư phạm Hà Nội',
        graduationYear: 2018,
        pedagogicalCert: s.role === 'chef' ? 'Giấy xác nhận Tập huấn VSATTP Bếp bán trú' : 'Chứng chỉ Nghiệp vụ Sư phạm Mầm non'
      },
      healthCheck: {
        status: 'fit',
        lastCheckDate: new Date('2026-08-10'),
        expiryDate: new Date('2027-08-10'),
        facility: 'Bệnh viện Đa khoa Cầu Giấy'
      },
      familyInfo: {
        maritalStatus: 'married',
        emergencyContactName: 'Người thân liên hệ khẩn',
        emergencyContactRelation: 'spouse',
        emergencyContactPhone: `0987654${String(100 + i)}`
      },
      salaryConfig: {
        baseSalary: s.salary,
        positionAllowance: s.role === 'principal' || s.role === 'admin' ? 2000000 : 800000,
        lunchAllowance: 730000,
        standardWorkDays: 26,
        bankAccount: {
          bankName: bankCodes[i % bankCodes.length],
          accountNumber: `1903889900${pad2(i + 1)}`,
          accountHolder: toAsciiHolder(s.fullName)
        }
      },
      startDate: new Date('2025-05-15'),
      status: 'active'
    });
    employees[s.key] = empDoc;
  }

  // Liên kết Admin Phân hiệu 2 & Phó Hiệu trưởng Phân hiệu 2 lên hồ sơ Tenant
  await Tenant.updateOne(
    { _id: tenant._id, 'campuses.code': 'PH-MYDINH' },
    {
      $set: {
        'campuses.$.campusAdminUserId': users.adminCs2._id,
        'campuses.$.vicePrincipalUserId': users.vicePrincipal._id
      }
    }
  );

  // 2. Tạo 6 Lớp học chuẩn thực tế (gán đầy đủ cả Giáo viên Chủ nhiệm & Giáo viên Phụ lớp / Bảo mẫu!)
  const classDefs = [
    {
      key: 'NT18M',
      name: 'NT18A',
      fullName: 'Nhà trẻ 18–24 tháng Ánh Dương 1',
      ageGroup: '1-2',
      campus: 'Cơ sở chính',
      maxSize: 20,
      tuitionBase: 3600000,
      mealFee: 1150000,
      homeroomUser: users.gvAnhDuong1,
      supportUsers: [users.supportTeacher1] // giaovienphu phụ trách lớp NT18A & MGB3A
    },
    {
      key: 'NT24M',
      name: 'NT24A',
      fullName: 'Nhà trẻ 24–36 tháng Ánh Dương 2',
      ageGroup: '2-3',
      campus: 'Cơ sở chính',
      maxSize: 22,
      tuitionBase: 3500000,
      mealFee: 1150000,
      homeroomUser: users.gvAnhDuong2,
      supportUsers: [users.supportTeacher2]
    },
    {
      key: 'MGB3A',
      name: 'MGB3A',
      fullName: 'Mẫu giáo bé 3–4 tuổi Mầm Xanh A',
      ageGroup: '3-4',
      campus: 'Cơ sở chính',
      maxSize: 25,
      tuitionBase: 3200000,
      mealFee: 1100000,
      homeroomUser: users.teacher,
      supportUsers: [users.supportTeacher1]
    },
    {
      key: 'MGN4A',
      name: 'MGN4A',
      fullName: 'Mẫu giáo nhỡ 4–5 tuổi Chồi Non A',
      ageGroup: '4-5',
      campus: 'Cơ sở chính',
      maxSize: 26,
      tuitionBase: 3200000,
      mealFee: 1100000,
      homeroomUser: users.teacher2,
      supportUsers: [users.supportTeacher2]
    },
    {
      key: 'MGL5A',
      name: 'MGL5A',
      fullName: 'Mẫu giáo lớn 5–6 tuổi Hoa Lá A',
      ageGroup: '5-6',
      campus: 'Cơ sở 2 - Mỹ Đình',
      campusCode: 'PH-MYDINH',
      maxSize: 28,
      tuitionBase: 3300000,
      mealFee: 1100000,
      homeroomUser: users.gvHoaLa1,
      supportUsers: []
    },
    {
      key: 'MGB3B',
      name: 'MGB3B',
      fullName: 'Mẫu giáo bé 3–4 tuổi Mầm Xanh B',
      ageGroup: '3-4',
      campus: 'Cơ sở 2 - Mỹ Đình',
      campusCode: 'PH-MYDINH',
      maxSize: 25,
      tuitionBase: 3200000,
      mealFee: 1100000,
      homeroomUser: users.gvMamXanhB,
      supportUsers: []
    }
  ];

  const classes = {};
  for (const c of classDefs) {
    const teachersArr = [
      {
        teacherId: c.homeroomUser._id,
        teacherName: c.homeroomUser.profile.fullName,
        role: 'homeroom',
        assignedAt: schoolCreatedAt
      },
      ...c.supportUsers.map((su) => ({
        teacherId: su._id,
        teacherName: su.profile.fullName,
        role: 'support',
        assignedAt: schoolCreatedAt
      }))
    ];

    classes[c.key] = await Classroom.create({
      tenantId: tenant._id,
      name: c.name,
      fullName: c.fullName,
      ageGroup: c.ageGroup,
      campus: c.campus,
      campusCode: c.campusCode || 'CS-CHINH',
      maxSize: c.maxSize,
      requiredTeachers: c.supportUsers.length > 0 ? 2 : 1,
      schoolYear: currentSchoolYear,
      status: 'active',
      homeroomTeacherId: c.homeroomUser._id,
      teachers: teachersArr,
      statistics: { currentStudents: 8, male: 4, female: 4 },
      createdAt: schoolCreatedAt
    });
  }

  // 3. Tạo 48 Học sinh thực tế (8 học sinh / lớp, mã định danh 17 -> 64 nối tiếp sau 16 nhân sự)
  // kèm biểu đồ cân nặng & chiều cao xuyên suốt 6 tháng, sổ tiêm chủng, người đón & tài khoản Phụ huynh
  const lastNames = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Vũ', 'Đặng', 'Bùi', 'Đỗ', 'Hồ', 'Ngô', 'Dương'];
  const maleMiddleNames = ['Minh', 'Quốc', 'Đức', 'Gia', 'Nhật', 'Tuấn', 'Hữu', 'Anh'];
  const maleFirstNames = ['Khôi', 'Khang', 'Bảo', 'An', 'Phúc', 'Lâm', 'Quân', 'Huy'];
  const femaleMiddleNames = ['Gia', 'Bảo', 'Thanh', 'Ngọc', 'Phương', 'Khánh', 'Minh', 'Thu'];
  const femaleFirstNames = ['Hân', 'Ngọc', 'Linh', 'Châu', 'Mai', 'An', 'Vy', 'Thảo'];
  const bloodTypes = ['O+', 'A+', 'B+', 'AB+'];

  // Phụ huynh chính mẫu: `parent` (Chị Trần Thị Ngọc — gắn 2 con ở MGB3A & MGN4A)
  const parentMain = await createSchoolUser({
    tenantId: tenant._id,
    passwordHash,
    plainPassword,
    permMap,
    username: 'parent',
    role: 'parent',
    fullName: 'Chị Trần Thị Ngọc',
    gender: 'female',
    phone: '0909888777',
    email: 'ngoc.phuhuynh@gmail.com',
    createdAt: schoolCreatedAt
  });

  const parentTwo = await createSchoolUser({
    tenantId: tenant._id,
    passwordHash,
    plainPassword,
    permMap,
    username: 'phuhuynh2',
    role: 'parent',
    fullName: 'Anh Lê Văn Dũng',
    gender: 'male',
    phone: '0912345002',
    email: 'dung.phuhuynh@gmail.com',
    createdAt: schoolCreatedAt
  });

  const parentNursery = await createSchoolUser({
    tenantId: tenant._id,
    passwordHash,
    plainPassword,
    permMap,
    username: 'phuhuynh_nt',
    role: 'parent',
    fullName: 'Chị Phạm Thu Hương',
    gender: 'female',
    phone: '0912345003',
    email: 'huong.phuhuynh@gmail.com',
    createdAt: schoolCreatedAt
  });

  const students = [];
  const familyParents = [];
  let nextCodeNum = staffDefs.length + 1;

  const birthYearByAgeGroup = {
    '1-2': 2025,
    '2-3': 2024,
    '3-4': 2023,
    '4-5': 2022,
    '5-6': 2021
  };
  const baseWeightByAgeGroup = { '1-2': 10.5, '2-3': 12.6, '3-4': 14.8, '4-5': 16.9, '5-6': 19.2 };
  const baseHeightByAgeGroup = { '1-2': 81, '2-3': 89, '3-4': 97, '4-5': 104, '5-6': 111 };

  for (let cIdx = 0; cIdx < classDefs.length; cIdx += 1) {
    const cDef = classDefs[cIdx];
    const cls = classes[cDef.key];

    for (let sIdx = 0; sIdx < 8; sIdx += 1) {
      const codeStr = String(nextCodeNum++);
      const isFemale = sIdx % 2 === 0;
      const gender = isFemale ? 'female' : 'male';
      const ln = lastNames[(cIdx * 3 + sIdx) % lastNames.length];
      const fullName =
        cDef.key === 'MGB3A' && sIdx === 0
          ? 'Trần Gia Hân'
          : cDef.key === 'MGN4A' && sIdx === 0
            ? 'Trần Minh Khôi'
            : cDef.key === 'MGB3A' && sIdx === 1
              ? 'Lê Minh Khang'
              : cDef.key === 'NT18M' && sIdx === 0
                ? 'Phạm Bảo An'
                : isFemale
                  ? `${ln} ${femaleMiddleNames[sIdx % femaleMiddleNames.length]} ${femaleFirstNames[(cIdx + sIdx) % femaleFirstNames.length]}`
                  : `${ln} ${maleMiddleNames[sIdx % maleMiddleNames.length]} ${maleFirstNames[(cIdx + sIdx) % maleFirstNames.length]}`;

      // Xác định tài khoản Phụ huynh gắn với bé
      let linkedParentUser = null;
      if ((cDef.key === 'MGB3A' && sIdx === 0) || (cDef.key === 'MGN4A' && sIdx === 0)) {
        linkedParentUser = parentMain;
      } else if (cDef.key === 'MGB3A' && sIdx === 1) {
        linkedParentUser = parentTwo;
      } else if (cDef.key === 'NT18M' && sIdx === 0) {
        linkedParentUser = parentNursery;
      } else if (sIdx < 4) {
        // Tạo tài khoản phụ huynh hoạt động cho ít nhất 50% học sinh mỗi lớp để lớp nào cũng có Phụ huynh nhận chuông báo!
        linkedParentUser = await createSchoolUser({
          tenantId: tenant._id,
          passwordHash,
          plainPassword,
          permMap,
          username: `ph_${cDef.key.toLowerCase()}_${sIdx + 1}`,
          role: 'parent',
          fullName: `Phụ huynh bé ${fullName}`,
          gender: sIdx % 2 === 0 ? 'female' : 'male',
          phone: `0936${pad2(cIdx + 1)}${pad2(sIdx + 10)}88`,
          email: `ph.${cDef.key.toLowerCase()}.${sIdx + 1}@hoanang-family.vn`,
          createdAt: schoolCreatedAt
        });
        familyParents.push(linkedParentUser);
      }

      const bYear = birthYearByAgeGroup[cDef.ageGroup] || 2022;
      const birthDate = new Date(Date.UTC(bYear, (cIdx + sIdx) % 9, 5 + sIdx * 2));

      // Lịch sử cân đo 6 tháng liên tục (tăng trưởng tự nhiên mỗi tháng +0.18kg, +0.55cm)
      const w0 = baseWeightByAgeGroup[cDef.ageGroup] + (sIdx % 3) * 0.4;
      const h0 = baseHeightByAgeGroup[cDef.ageGroup] + (sIdx % 3) * 1.1;
      const growthRecords = months6.map((mObj, mIdx) => {
        const weightKg = Number((w0 + mIdx * 0.2).toFixed(1));
        const heightCm = Number((h0 + mIdx * 0.55).toFixed(1));
        const bmi = Number((weightKg / ((heightCm / 100) ** 2)).toFixed(1));
        return {
          month: mObj.ym,
          measuredAt: mObj.tenthDayDate,
          weightKg,
          heightCm,
          bmi,
          nutritionStatus: 'Phát triển bình thường',
          note: 'Bé ăn ngủ điều độ, tăng cân đều',
          recordedBy: cDef.homeroomUser._id,
          recordedByName: cDef.homeroomUser.profile.fullName
        };
      });

      // Dị ứng mẫu có kiểm soát ở 3 bé để kiểm tra cảnh báo dị ứng trên Thực đơn & Hồ sơ Y tế
      const allergies = [];
      if (cDef.key === 'MGB3A' && sIdx === 0) {
        allergies.push({ allergen: 'Hải sản có vỏ (Tôm, cua)', severity: 'moderate', note: 'Nổi mẩn đỏ quanh miệng nếu ăn tôm biển' });
      } else if (cDef.key === 'NT18M' && sIdx === 1) {
        allergies.push({ allergen: 'Đậu phộng (Lạc)', severity: 'severe', note: 'Tuyệt đối tránh bơ đậu phộng và hạt lạc' });
      } else if (cDef.key === 'MGN4A' && sIdx === 2) {
        allergies.push({ allergen: 'Lòng trắng trứng gà', severity: 'mild', note: 'Ưu tiên thay bằng thịt bằm hấp mềm' });
      }

      const pName = linkedParentUser ? linkedParentUser.profile.fullName : `Phụ huynh bé ${fullName}`;
      const pPhone = linkedParentUser ? linkedParentUser.profile.phone : `0945${pad2(cIdx + 1)}${pad2(sIdx + 20)}66`;

      const stuDoc = await Student.create({
        tenantId: tenant._id,
        studentCode: codeStr,
        identityCode: `001${bYear}00${codeStr.padStart(4, '0')}`,
        healthInsuranceCode: `TE10126000${codeStr.padStart(4, '0')}`,
        bloodType: bloodTypes[(cIdx + sIdx) % bloodTypes.length],
        fullName,
        birthDate,
        gender,
        address: cDef.campus.includes('Mỹ Đình') ? 'KĐT Mỹ Đình 1, Nam Từ Liêm, Hà Nội' : 'Phường Dịch Vọng Hậu, Cầu Giấy, Hà Nội',
        ethnicity: 'Kinh',
        classroomId: cls._id,
        className: cls.name,
        campus: cDef.campus || 'Cơ sở chính',
        campusCode: cDef.campusCode || 'CS-CHINH',
        attendanceCardId: `CARD-HN-${codeStr}`,
        schoolYear: currentSchoolYear,
        admissionDate: schoolCreatedAt,
        enrollmentDate: schoolCreatedAt,
        status: 'enrolled',
        parents: [
          {
            userId: linkedParentUser ? linkedParentUser._id : null,
            fullName: pName,
            phone: pPhone,
            relationship: isFemale ? 'mother' : 'father',
            isPrimary: true
          }
        ],
        authorizedPickers: [
          {
            fullName: pName,
            phone: pPhone,
            relationship: isFemale ? 'Mẹ' : 'Bố',
            identityCard: `00109200${codeStr.padStart(4, '0')}`,
            vehicleType: 'Xe máy',
            vehiclePlate: `29E2-${codeStr.padStart(3, '0')}.68`,
            isActive: true
          },
          {
            fullName: `Ông ngoại bé ${fullName.split(' ').slice(-1)[0]}`,
            phone: `0983${pad2(cIdx + 2)}${pad2(sIdx + 11)}99`,
            relationship: 'Ông ngoại',
            vehicleType: 'Xe đạp / Xe điện',
            isActive: true
          }
        ],
        allergies,
        vaccinations: [
          {
            vaccineName: 'Vắc xin 6 trong 1 (Mũi nhắc lại)',
            doseNumber: 4,
            vaccinatedDate: new Date('2025-11-15'),
            status: 'completed',
            facility: 'Trung tâm Tiêm chủng VNVC Cầu Giấy'
          },
          {
            vaccineName: 'Vắc xin Cúm mùa tứ giá 2026',
            doseNumber: 1,
            vaccinatedDate: new Date('2026-09-05'),
            status: 'completed',
            facility: 'Trạm Y tế Phường Dịch Vọng'
          }
        ],
        growthRecords,
        emergencyContact: {
          name: pName,
          phone: pPhone,
          relationship: isFemale ? 'Mẹ' : 'Bố'
        },
        createdBy: users.admin._id,
        createdAt: schoolCreatedAt
      });

      students.push({ doc: stuDoc, classKey: cDef.key, homeroomUser: cDef.homeroomUser, linkedParentUser });

      if (linkedParentUser) {
        await User.updateOne(
          { _id: linkedParentUser._id },
          { $addToSet: { 'parentInfo.studentIds': stuDoc._id } }
        );
      }
    }
  }

  await StudentCodeCounter.create({
    tenantId: tenant._id,
    year: 0,
    sequence: nextCodeNum - 1
  });

  // 4. Điểm danh Học sinh xuyên suốt 6 tháng (gom nhóm bulk insert cực nhanh)
  // Tạo lịch sử điểm danh cho các ngày đi học đại diện mỗi tháng trong M-5..M-1 + đầy đủ 22 ngày làm việc gần nhất (bao gồm hôm nay)
  const attendanceDateKeysSet = new Set();
  for (const mObj of months6.slice(0, -1)) {
    for (let day = 2; day <= 26; day += 3) {
      const ymd = `${mObj.ym}-${pad2(day)}`;
      if (isWeekdayYmd(ymd) && ymd < todayKey) {
        attendanceDateKeysSet.add(ymd);
      }
    }
  }
  for (let back = 30; back >= 0; back -= 1) {
    const ymd = addWorkDays(todayKey, -back);
    if (isWeekdayYmd(ymd)) {
      attendanceDateKeysSet.add(ymd);
    }
  }
  // Đảm bảo hôm nay luôn có bản ghi điểm danh sống dù chạy kịch bản vào cuối tuần
  attendanceDateKeysSet.add(todayKey);

  const sortedAttDays = [...attendanceDateKeysSet].sort();
  const studentAttendanceBatch = [];

  for (let dIdx = 0; dIdx < sortedAttDays.length; dIdx += 1) {
    const dateKey = sortedAttDays[dIdx];
    const attendDate = startOfWorkDate(dateKey, DEFAULT_SCHOOL_TIMEZONE);
    const isToday = dateKey === todayKey;

    for (let sIdx = 0; sIdx < students.length; sIdx += 1) {
      const { doc: st, homeroomUser } = students[sIdx];
      const seedMod = (dIdx * 7 + sIdx * 13) % 25;
      let status = 'present';
      let note = 'Bé đến lớp vui vẻ, sức khỏe ổn định';
      if (seedMod === 0) {
        status = 'absent_permission';
        note = 'Gia đình xin nghỉ phép đi khám sức khỏe định kỳ';
      } else if (seedMod === 1 && !isToday) {
        status = 'absent';
        note = 'Bé nghỉ ốm sốt nhẹ tại nhà';
      } else if (seedMod === 2) {
        status = 'late';
        note = 'Phụ huynh báo tắc đường đến muộn 15 phút';
      }

      const hasCheckIn = status === 'present' || status === 'late';
      const inMinute = status === 'late' ? 22 + (sIdx % 15) : 30 + (sIdx % 25);
      const inHour = status === 'late' ? '08' : '07';

      studentAttendanceBatch.push({
        tenantId: tenant._id,
        studentId: st._id,
        studentName: st.fullName,
        classroomId: st.classroomId,
        className: st.className,
        attendDate,
        attendanceDateKey: dateKey,
        status,
        checkInTime: hasCheckIn ? new Date(`${dateKey}T${inHour}:${pad2(inMinute)}:00+07:00`) : undefined,
        checkOutTime: hasCheckIn && !isToday ? new Date(`${dateKey}T16:${pad2(30 + (sIdx % 25))}:00+07:00`) : undefined,
        attendanceMethod: sIdx % 3 === 0 ? 'face' : 'manual',
        pickerName: hasCheckIn && !isToday ? st.authorizedPickers[0]?.fullName : undefined,
        recordedBy: homeroomUser._id,
        recordedByName: homeroomUser.profile.fullName,
        note
      });
    }
  }
  if (studentAttendanceBatch.length > 0) {
    await StudentAttendance.insertMany(studentAttendanceBatch, { ordered: false });
  }

  // 5. Chấm công Nhân sự 6 tháng (`AttendanceRecord`) + Ca trực + Bảng lương 6 tháng (`Payroll`)
  const staffKeys = Object.keys(employees);
  const staffAttendanceBatch = [];
  for (const dateKey of sortedAttDays) {
    const workDate = startOfWorkDate(dateKey, DEFAULT_SCHOOL_TIMEZONE);
    const isToday = dateKey === todayKey;
    for (let kIdx = 0; kIdx < staffKeys.length; kIdx += 1) {
      const key = staffKeys[kIdx];
      const u = users[key];
      const isLate = (kIdx + dateKey.charCodeAt(9)) % 19 === 0;
      staffAttendanceBatch.push({
        tenantId: tenant._id,
        userId: u._id,
        employeeName: u.profile.fullName,
        workDate,
        checkInTime: new Date(`${dateKey}T${isLate ? '07:52' : '07:12'}:00+07:00`),
        checkOutTime: isToday ? undefined : new Date(`${dateKey}T17:10:00+07:00`),
        workday: 1,
        status: isToday ? 'incomplete' : 'present',
        source: 'manual',
        finalized: !isToday,
        workingMinutes: isToday ? 240 : 540,
        isLate,
        lateMinutes: isLate ? 12 : 0,
        scheduledStartTime: '07:30',
        checkInSource: 'biometric',
        checkOutSource: isToday ? 'unknown' : 'biometric',
        calculatedBy: 'scheduled_job'
      });
    }
  }
  await AttendanceRecord.insertMany(staffAttendanceBatch, { ordered: false });

  await Promise.all([
    StaffShift.create({
      tenantId: tenant._id,
      employeeId: employees.chef._id,
      role: 'chef',
      name: 'Ca sáng Bếp trưởng tiếp phẩm & chế biến',
      startTime: '06:15',
      endTime: '15:30',
      weekdays: [1, 2, 3, 4, 5],
      validFrom: months6[0].firstDayYmd,
      validUntil: `${months6[5].year + 1}-06-30`,
      createdBy: users.admin._id
    }),
    StaffShift.create({
      tenantId: tenant._id,
      employeeId: employees.guard._id,
      role: 'guard',
      name: 'Ca trực An ninh Cổng chính',
      startTime: '06:30',
      endTime: '18:00',
      weekdays: [1, 2, 3, 4, 5, 6],
      validFrom: months6[0].firstDayYmd,
      validUntil: `${months6[5].year + 1}-06-30`,
      createdBy: users.admin._id
    }),
    LeaveRequest.create({
      tenantId: tenant._id,
      employeeId: employees.gvMamXanhB._id,
      employeeCode: employees.gvMamXanhB.employeeCode,
      employeeName: employees.gvMamXanhB.fullName,
      departmentName: 'Tổ Mẫu giáo (3 – 6 tuổi)',
      leaveType: 'personal',
      startDate: startOfWorkDate(addWorkDays(todayKey, 2)),
      endDate: startOfWorkDate(addWorkDays(todayKey, 2)),
      totalDays: 1,
      workDates: [addWorkDays(todayKey, 2)],
      requestedBy: users.gvMamXanhB._id,
      reason: 'Xin nghỉ phép 1 ngày giải quyết việc gia đình, đã bàn giao giáo án lớp MGB3B',
      status: 'pending'
    }),
    StaffReplacement.create({
      tenantId: tenant._id,
      date: addWorkDays(todayKey, -3),
      kind: 'classroom',
      classroomId: classes.MGL5A._id,
      absentEmployeeId: employees.gvHoaLa1._id,
      replacementEmployeeId: employees.supportTeacher2._id,
      note: 'Cô Hạnh hỗ trợ đứng lớp Hoa Lá A buổi chiều khi cô Thảo đi tập huấn Phòng GD',
      status: 'active',
      createdBy: users.hr._id
    })
  ]);

  // Bảng lương 6 tháng: M-5 -> M-1 đã chi trả ('paid'), M0 (tháng hiện tại) đang chờ Hiệu trưởng phê duyệt ('reviewed')
  const payrollBatch = [];
  for (const mObj of months6) {
    const isCurrentMonth = mObj.offset === 0;
    for (const s of staffDefs) {
      const emp = employees[s.key];
      if (!emp) continue;
      const posAllow = s.role === 'principal' || s.role === 'admin' ? 2000000 : 800000;
      const lunchAllow = 730000;
      const insuranceDed = Math.round(s.salary * 0.105);
      const actualDays = isCurrentMonth ? 25 : 26 - (Number(s.code) % 2 === 0 && mObj.month % 3 === 0 ? 1 : 0);
      const proRatedBase = Math.round((s.salary / 26) * actualDays);
      const grossSalary = proRatedBase + posAllow + lunchAllow;
      const netSalary = grossSalary - insuranceDed;
      const paidDate = new Date(`${mObj.ym}-28T15:00:00+07:00`);

      payrollBatch.push({
        tenantId: tenant._id,
        employeeId: emp._id,
        employeeCode: emp.employeeCode,
        employeeName: emp.fullName,
        departmentName: s.deptCode,
        position: s.pos,
        payrollRole: s.payrollRole,
        month: mObj.month,
        year: mObj.year,
        baseSalary: s.salary,
        standardWorkDays: 26,
        actualWorkDays: actualDays,
        paidLeaveDays: actualDays < 26 ? 1 : 0,
        allowances: { position: posAllow, lunch: lunchAllow, other: 0 },
        deductions: { insurance: insuranceDed, advancePayment: 0, other: 0 },
        insuranceConfirmed: true,
        insuranceBasisNote: 'Trích BHXH 10.5% theo hợp đồng lao động chính thức',
        grossSalary,
        netSalary,
        status: isCurrentMonth ? 'reviewed' : 'paid',
        reviewedBy: users.hr._id,
        reviewedAt: isCurrentMonth ? now : paidDate,
        confirmedBy: isCurrentMonth ? undefined : users.principal._id,
        confirmedAt: isCurrentMonth ? undefined : paidDate,
        paidBy: isCurrentMonth ? undefined : users.accountant._id,
        paidAt: isCurrentMonth ? undefined : paidDate,
        paymentMethod: isCurrentMonth ? undefined : 'bank_transfer',
        paymentReference: isCurrentMonth ? '' : `UNC-LUONG-${mObj.ym}-${s.code.padStart(2, '0')}`,
        note: isCurrentMonth
          ? `Bảng lương tháng ${pad2(mObj.month)}/${mObj.year} chờ Hiệu trưởng xác nhận chi trả`
          : `Đã chuyển khoản lương tháng ${pad2(mObj.month)}/${mObj.year}`
      });
    }
  }
  await Payroll.insertMany(payrollBatch);

  // 6. Tài chính – Biểu phí, Hóa đơn Học phí 6 tháng, Phiếu thu, Chi vận hành & Khóa sổ Kế toán
  const feeSchedulesBatch = [];
  for (const mObj of months6) {
    for (const cDef of classDefs) {
      const cls = classes[cDef.key];
      feeSchedulesBatch.push({
        tenantId: tenant._id,
        period: mObj.period,
        classroomId: cls._id,
        classroomName: cls.name,
        tuitionBase: cDef.tuitionBase,
        mealFee: cDef.mealFee,
        totalAmount: cDef.tuitionBase + cDef.mealFee,
        dueDate: mObj.dueDate,
        note: `Biểu phí bán trú chuẩn kỳ ${mObj.period} - Lớp ${cls.name}`
      });
    }
  }
  await FeeSchedule.insertMany(feeSchedulesBatch);

  let receiptSeq = 1;
  const paymentsBatch = [];
  let samplePaidInvoiceForRefund = null;

  for (const mObj of months6) {
    const isPastClosedMonth = mObj.offset >= 2; // M-5 .. M-2: đã khóa sổ 100% thu đủ
    const isLastMonth = mObj.offset === 1;       // M-1: 90% thu đủ, 6% thu 1 phần, 4% chưa đóng

    const monthInvoicesToInsert = students.map(({ doc: st, classKey }, idx) => {
      const cDef = classDefs.find((c) => c.key === classKey);
      const totalAmount = cDef.tuitionBase + cDef.mealFee;

      let status = 'paid';
      let paidAmount = totalAmount;

      if (!isPastClosedMonth) {
        if (isLastMonth) {
          if (idx % 16 === 15) {
            status = 'unpaid';
            paidAmount = 0;
          } else if (idx % 14 === 13) {
            status = 'partial';
            paidAmount = 2500000;
          }
        } else {
          // Tháng hiện tại M0: Bé Trần Gia Hân (idx=0 ở MGB3A) đã đóng đủ, Bé Trần Minh Khôi (MGN4A idx=0) đang chờ thanh toán!
          if (st.fullName === 'Trần Gia Hân') {
            status = 'paid';
            paidAmount = totalAmount;
          } else if (st.fullName === 'Trần Minh Khôi') {
            status = 'unpaid';
            paidAmount = 0;
          } else if (idx % 4 === 3) {
            status = 'unpaid';
            paidAmount = 0;
          } else if (idx % 7 === 5) {
            status = 'partial';
            paidAmount = 2200000;
          }
        }
      }

      return {
        tenantId: tenant._id,
        studentId: st._id,
        studentName: st.fullName,
        classroomId: st.classroomId,
        className: st.className,
        period: mObj.period,
        tuitionBase: cDef.tuitionBase,
        mealFee: cDef.mealFee,
        totalAmount,
        paidAmount,
        dueDate: mObj.dueDate,
        status,
        note: `Học phí & bán trú tháng ${mObj.period}`,
        createdAt: new Date(`${mObj.ym}-02T08:30:00+07:00`)
      };
    });

    const createdInvoices = await TuitionFee.insertMany(monthInvoicesToInsert);

    for (let idx = 0; idx < createdInvoices.length; idx += 1) {
      const inv = createdInvoices[idx];
      if (isLastMonth && inv.status === 'paid' && !samplePaidInvoiceForRefund) {
        samplePaidInvoiceForRefund = inv;
      }
      if (inv.paidAmount > 0) {
        const payDay = pad2(5 + (idx % 12));
        const paidAt = new Date(`${mObj.ym}-${payDay}T10:15:00+07:00`);
        const isBank = idx % 5 !== 0;
        const rNo = `PT-${mObj.ym.replace('-', '')}-${String(receiptSeq++).padStart(4, '0')}`;
        paymentsBatch.push({
          tenantId: tenant._id,
          invoiceId: inv._id,
          paidAt,
          amount: inv.paidAmount,
          method: isBank ? 'bank_transfer' : 'cash',
          txnRef: isBank ? `VCB${mObj.ym.replace('-', '')}${String(receiptSeq).padStart(5, '0')}` : undefined,
          receiptNumber: rNo,
          idempotencyKey: `SEED-PAY-${rNo}`,
          note: `Thu học phí kỳ ${mObj.period} của bé ${inv.studentName}`,
          recordedBy: users.accountant._id,
          auditTrail: [
            {
              action: 'created',
              actorId: users.accountant._id,
              actorName: users.accountant.profile.fullName,
              occurredAt: paidAt
            }
          ]
        });
      }
    }

    // Chi phí vận hành hàng tháng (Điện nước, Thực phẩm, Vệ sinh bảo trì)
    const expDate1 = new Date(`${mObj.ym}-12T14:00:00+07:00`);
    const expDate2 = new Date(`${mObj.ym}-20T15:30:00+07:00`);
    await OperatingExpense.insertMany([
      {
        tenantId: tenant._id,
        category: 'utilities',
        payee: 'Công ty Điện lực Cầu Giấy & Nước sạch Hà Nội',
        description: `Thanh toán tiền điện điều hòa lớp học, bếp công nghiệp & nước sạch kỳ ${mObj.period}`,
        amount: 9450000 + (mObj.month % 3) * 650000,
        paidAt: expDate1,
        method: 'bank_transfer',
        transactionRef: `UNC-DIEN-${mObj.ym}-${tenant.code}`,
        documentNumber: `PC-${mObj.ym.replace('-', '')}-001`,
        approvalReference: `BGH-DUYET-${mObj.ym}-01`,
        idempotencyKey: `SEED-EXP-${mObj.ym}-01`,
        recordedBy: users.accountant._id,
        recordedByName: users.accountant.profile.fullName
      },
      {
        tenantId: tenant._id,
        category: 'services',
        payee: 'Công ty Thực phẩm Sạch GreenFarm Việt Nam',
        description: `Quyết toán thực phẩm tươi sống & sữa học đường bán trú kỳ ${mObj.period}`,
        amount: 24800000 + (mObj.month % 4) * 1200000,
        paidAt: expDate2,
        method: 'bank_transfer',
        transactionRef: `UNC-BEP-${mObj.ym}-${tenant.code}`,
        documentNumber: `PC-${mObj.ym.replace('-', '')}-002`,
        approvalReference: `BGH-DUYET-${mObj.ym}-02`,
        idempotencyKey: `SEED-EXP-${mObj.ym}-02`,
        recordedBy: users.accountant._id,
        recordedByName: users.accountant.profile.fullName
      }
    ]);
  }

  await Payment.insertMany(paymentsBatch);

  // Đề xuất chi vận hành & Yêu cầu hoàn tiền ăn đang chờ Hiệu trưởng duyệt
  await OperatingExpenseRequest.insertMany([
    {
      tenantId: tenant._id,
      category: 'maintenance',
      payee: 'Trung tâm Kỹ thuật Điện lạnh Thăng Long',
      description: 'Bảo dưỡng định kỳ 12 điều hòa hai chiều & vệ sinh màng lọc máy lọc không khí 6 lớp',
      amount: 4200000,
      status: 'pending',
      requestKey: `REQ-MAINT-${months6[5].ym}-01`,
      requestedBy: users.accountant._id,
      requestedByName: users.accountant.profile.fullName
    },
    {
      tenantId: tenant._id,
      category: 'other',
      payee: 'Nhà sách Giáo dục Mầm non Ánh Dương',
      description: 'Bổ sung học liệu Montessori, giấy vẽ A3 và màu nước an toàn cho khối Mẫu giáo',
      amount: 3150000,
      status: 'pending',
      requestKey: `REQ-EDU-${months6[5].ym}-02`,
      requestedBy: users.supervisor._id,
      requestedByName: users.supervisor.profile.fullName
    }
  ]);

  if (samplePaidInvoiceForRefund) {
    await TuitionRefundRequest.create({
      tenantId: tenant._id,
      invoiceId: samplePaidInvoiceForRefund._id,
      amount: 220000,
      reason: 'Hoàn tiền ăn 4 ngày bé nghỉ phép có đơn xác nhận của phụ huynh trong tháng trước',
      status: 'pending',
      requestedBy: users.accountant._id,
      requestedByName: users.accountant.profile.fullName
    });
  }

  // Đối soát Sổ quỹ & Khóa sổ Kế toán chuẩn SHA-256 cho các tháng đã khép sổ (M-5 .. M-2)
  for (const mObj of months6.slice(0, 4)) {
    const fakeReq = { tenantId: tenant._id, user: users.principal };
    const initialReport = await buildAccountingReport(mObj.ym, null, fakeReq);
    for (const dayRow of initialReport.cashFlow.daily) {
      if (dayRow.sourceSignature) {
        const snap = {
          cashIn: dayRow.cashIn || 0,
          cashOut: dayRow.cashOut || 0,
          bankIn: dayRow.bankIn || 0,
          bankOut: dayRow.bankOut || 0,
          walletIn: dayRow.walletIn || 0,
          walletOut: dayRow.walletOut || 0
        };
        await DailyCashReconciliation.create({
          tenantId: tenant._id,
          workDate: dayRow.workDate,
          actual: snap,
          bookSnapshot: snap,
          sourceSignature: dayRow.sourceSignature,
          evidenceReference: `DS-SOQUY-${dayRow.workDate}`,
          note: 'Đã đối soát khớp 100% giữa sổ quỹ tiền mặt và sao kê ngân hàng',
          revision: 1,
          recordedBy: users.accountant._id,
          recordedByName: users.accountant.profile.fullName
        });
      }
    }

    const verifiedReport = await buildAccountingReport(mObj.ym, null, fakeReq);
    const sourceHash = computeAccountingSignature(verifiedReport);
    const closedAt = new Date(`${mObj.ym}-28T17:30:00+07:00`);
    const snapshot = { ...verifiedReport, closedAt };

    await AccountingPeriod.create({
      tenantId: tenant._id,
      month: mObj.ym,
      status: 'closed',
      revision: 2,
      writeVersion: 1,
      snapshot,
      sourceHash,
      history: [
        {
          action: 'closed',
          actorId: users.principal._id,
          actorName: users.principal.profile.fullName,
          at: closedAt,
          reason: `Chốt sổ quyết toán tài chính & học phí định kỳ cuối tháng ${mObj.period}`,
          sourceHash,
          revision: 2,
          snapshot
        }
      ]
    });
  }

  // 7. Dinh dưỡng – Nhà cung cấp, Kho Nguyên liệu, Món ăn, Thực đơn (Tuần trước + Tuần này + Tuần tới), Chốt suất ăn & Lưu mẫu 24h
  const [supGreen, supMilk] = await Promise.all([
    Supplier.create({
      tenantId: tenant._id,
      code: 'NCC-GREENFARM',
      name: 'Công ty Thực phẩm Hữu cơ GreenFarm',
      phone: '0905123456',
      address: 'KCN Bắc Thăng Long, Đông Anh, Hà Nội',
      status: 'active'
    }),
    Supplier.create({
      tenantId: tenant._id,
      code: 'NCC-THMILK',
      name: 'Nhà phân phối Sữa Học đường TH True Milk',
      phone: '0905888999',
      address: 'Quận Cầu Giấy, Hà Nội',
      status: 'active'
    })
  ]);

  const ingredientDefs = [
    { code: 'NL-GAO-ST25', name: 'Gạo thơm ST25 hữu cơ', category: 'dry_grain', unit: 'kg', qty: 180, cost: 34000, expDays: 150, loc: 'Kho khô kệ A1', sup: supGreen },
    { code: 'NL-THIT-HEO', name: 'Thịt thăn heo sạch VietGAP', category: 'meat', unit: 'kg', qty: 26, cost: 145000, expDays: 6, loc: 'Tủ cấp đông 01', sup: supGreen },
    { code: 'NL-CA-HOI', name: 'Phi lê cá hồi tươi Na Uy', category: 'seafood', unit: 'kg', qty: 14, cost: 420000, expDays: 2, status: 'near_expiry', loc: 'Tủ mát chuyên dụng', sup: supGreen },
    { code: 'NL-THIT-BO', name: 'Thịt bò thăn nội mềm', category: 'meat', unit: 'kg', qty: 18, cost: 265000, expDays: 7, loc: 'Tủ cấp đông 01', sup: supGreen },
    { code: 'NL-UC-GA', name: 'Ức gà ta thả vườn', category: 'meat', unit: 'kg', qty: 22, cost: 115000, expDays: 6, loc: 'Tủ cấp đông 02', sup: supGreen },
    { code: 'NL-SUA-TUOI', name: 'Sữa tươi tiệt trùng ít đường', category: 'dairy', unit: 'l', qty: 48, cost: 32000, expDays: 3, status: 'near_expiry', loc: 'Kho mát sữa học đường', sup: supMilk },
    { code: 'NL-TRUNG-GA', name: 'Trứng gà ta sạch khử khuẩn', category: 'other', unit: 'piece', qty: 240, cost: 3800, expDays: 12, loc: 'Tủ mát 02', sup: supGreen },
    { code: 'NL-BI-DO', name: 'Bí đỏ hồ lô Đà Lạt', category: 'vegetable', unit: 'kg', qty: 35, cost: 26000, expDays: 14, loc: 'Kho rau củ thoáng mát', sup: supGreen },
    { code: 'NL-RAU-NGOT', name: 'Rau ngót & rau củ theo mùa', category: 'vegetable', unit: 'kg', qty: 25, cost: 28000, expDays: 4, loc: 'Tủ mát rau củ', sup: supGreen },
    { code: 'NL-TRAI-CAY', name: 'Trái cây tráng miệng (Thanh long, Đu đủ, Táo)', category: 'fruit', unit: 'kg', qty: 40, cost: 45000, expDays: 8, loc: 'Tủ mát trái cây', sup: supGreen }
  ];

  for (const ing of ingredientDefs) {
    const master = await IngredientMaster.create({
      tenantId: tenant._id,
      code: ing.code,
      name: ing.name,
      category: ing.category,
      unit: ing.unit
    });
    const expDate = new Date(now.getTime() + ing.expDays * 86400000);
    const batchNumber = `LOT-${todayKey.replace(/-/g, '')}-${ing.code.split('-').pop()}`;
    const invLot = await Inventory.create({
      tenantId: tenant._id,
      ingredientId: master._id,
      ingredientName: master.name,
      batchNumber,
      quantity: ing.qty,
      unit: ing.unit,
      costPerUnit: ing.cost,
      expiryDate: expDate,
      supplierId: ing.sup._id,
      supplierName: ing.sup.name,
      storageLocation: ing.loc,
      status: ing.status || 'available'
    });

    await InventoryTransaction.create({
      tenantId: tenant._id,
      type: 'import',
      ingredientId: master._id,
      ingredientName: master.name,
      batchNumber,
      quantity: ing.qty,
      unit: ing.unit,
      costPerUnit: ing.cost,
      totalAmount: ing.qty * ing.cost,
      supplierId: ing.sup._id,
      supplierName: ing.sup.name,
      storageLocation: ing.loc,
      mealDate: now,
      reason: 'Nhập kho thực phẩm định kỳ đầu tuần đã kiểm tra cảm quan 3 bước',
      lotAllocations: [
        {
          inventoryId: invLot._id,
          batchNumber,
          quantity: ing.qty,
          unit: ing.unit,
          costPerUnit: ing.cost,
          totalAmount: ing.qty * ing.cost,
          expiryDate: expDate,
          storageLocation: ing.loc
        }
      ],
      performedBy: users.chef._id,
      performedByName: users.chef.profile.fullName
    });
  }

  const dishDefs = [
    { name: 'Cháo yến mạch thịt bằm', category: 'main_course', calories: 185 },
    { name: 'Phở bò tươi mềm', category: 'main_course', calories: 210 },
    { name: 'Súp gà ngô non nấm hương', category: 'main_course', calories: 175 },
    { name: 'Nui sao hầm xương rau củ', category: 'main_course', calories: 195 },
    { name: 'Cháo cá hồi bí đỏ phô mai', category: 'main_course', calories: 205 },
    { name: 'Sữa hạt óc chó hạnh nhân', category: 'beverage', calories: 110 },
    { name: 'Sữa tươi tiệt trùng ít đường', category: 'beverage', calories: 120 },
    { name: 'Chuối chín & Váng sữa', category: 'snack', calories: 135 },
    { name: 'Sữa chua men sống tự nhiên', category: 'snack', calories: 105 },
    { name: 'Nước cam tươi mật ong ấm', category: 'beverage', calories: 85 },
    { name: 'Cơm mềm cá hồi sốt cam', category: 'main_course', calories: 245 },
    { name: 'Thịt heo viên hầm củ quả', category: 'main_course', calories: 240 },
    { name: 'Ức gà áp chảo sốt nấm', category: 'main_course', calories: 230 },
    { name: 'Thịt bò hầm khoai tây cà rốt', category: 'main_course', calories: 250 },
    { name: 'Trứng cuộn thịt bằm hấp mềm', category: 'main_course', calories: 220 },
    { name: 'Bí đỏ xào tỏi non', category: 'stir_fry', calories: 75 },
    { name: 'Su su cà rốt xào thịt nạc', category: 'stir_fry', calories: 85 },
    { name: 'Đậu Hà Lan xào bắp ngọt', category: 'stir_fry', calories: 80 },
    { name: 'Bắp cải tím xào dầu oliu', category: 'stir_fry', calories: 70 },
    { name: 'Bông cải xanh hấp mềm', category: 'stir_fry', calories: 65 },
    { name: 'Canh sườn non hầm củ quả', category: 'soup', calories: 110 },
    { name: 'Canh rau ngót thịt bằm', category: 'soup', calories: 90 },
    { name: 'Canh bí đao nấu tôm bóc nõn', category: 'soup', calories: 95, allergens: ['shellfish'] },
    { name: 'Canh mồng tơi nấu thịt nạc', category: 'soup', calories: 85 },
    { name: 'Canh khoai mỡ nấu thịt bằm', category: 'soup', calories: 100 },
    { name: 'Thanh long đỏ cắt hạt lựu', category: 'dessert', calories: 60 },
    { name: 'Đu đủ chín mềm', category: 'dessert', calories: 65 },
    { name: 'Táo hấp quế dịu nhẹ', category: 'dessert', calories: 70 },
    { name: 'Lê Hàn Quốc gọt vỏ', category: 'dessert', calories: 60 },
    { name: 'Dưa lưới ngọt mát', category: 'dessert', calories: 65 },
    { name: 'Bánh flan trứng sữa tươi', category: 'snack', calories: 145 },
    { name: 'Chè đậu xanh hạt sen', category: 'snack', calories: 150 },
    { name: 'Bánh bao sữa nhân thịt', category: 'snack', calories: 165 },
    { name: 'Súp bí đỏ kem tươi', category: 'snack', calories: 135 },
    { name: 'Cháo sườn non hạt sen', category: 'snack', calories: 170 }
  ];

  const createdDishes = await Dish.insertMany(
    dishDefs.map((d) => ({
      tenantId: tenant._id,
      name: d.name,
      category: d.category,
      ageGroup: ['all'],
      calories: d.calories,
      servingSizeGram: 120,
      protein: 8,
      fat: 5,
      carbs: 22,
      allergens: d.allergens || [],
      status: 'active'
    }))
  );
  const dishMap = Object.fromEntries(createdDishes.map((d) => [d.name, d]));

  // Thực đơn 3 tuần liên tiếp cho toàn bộ 6 lớp:
  // - Tuần trước (W-1): published
  // - Tuần hiện tại (W0): published (để Giáo viên, Phụ huynh, Bếp, Hiệu trưởng đều xem được ngay!)
  // - Tuần tới (W+1): pending_approval (để Hiệu trưởng & Tổng phụ trách thấy ngay số lượng thực đơn chờ duyệt!)
  const currentMonday = getMondayOfWorkDate(todayKey);
  const prevMonday = addWorkDays(currentMonday, -7);
  const nextMonday = addWorkDays(currentMonday, 7);

  const weekConfigs = [
    { monday: prevMonday, status: 'published', variant: 1, sharedKey: `SHARED-${prevMonday}` },
    { monday: currentMonday, status: 'published', variant: 0, sharedKey: `SHARED-${currentMonday}` },
    { monday: nextMonday, status: 'pending_approval', variant: 2, sharedKey: `SHARED-${nextMonday}` }
  ];

  const menusBatch = [];
  for (const wCfg of weekConfigs) {
    const wNum = getIsoWeekNumber(wCfg.monday);
    const wSchoolYear = getSchoolYearForDate(wCfg.monday);
    const fridayYmd = addWorkDays(wCfg.monday, 4);
    const daysPlan = buildWeekDaysPlan(wCfg.monday, dishMap, wCfg.variant);

    for (const cDef of classDefs) {
      const cls = classes[cDef.key];
      const hasAllergyChild = cDef.key === 'MGB3A';
      const giaHanStu = students.find((s) => s.doc.fullName === 'Trần Gia Hân')?.doc;

      menusBatch.push({
        tenantId: tenant._id,
        classroomId: cls._id,
        className: cls.name,
        schoolYear: wSchoolYear,
        weekNumber: wNum,
        startDate: startOfWorkDate(wCfg.monday),
        endDate: startOfWorkDate(fridayYmd),
        dietaryType: hasAllergyChild ? 'allergy_adjusted' : 'standard',
        menuScope: 'school_wide',
        sharedGroupKey: wCfg.sharedKey,
        scopeLabel: 'Thực đơn chung toàn trường (có khay riêng cho trẻ dị ứng)',
        medicalNotes: hasAllergyChild
          ? 'Bé Trần Gia Hân dị ứng tôm/hải sản: Thứ Tư thay Canh bí đao nấu tôm bằng Canh rau ngót thịt bằm riêng.'
          : '',
        days: daysPlan,
        allergySubstitutions: hasAllergyChild
          ? [
              {
                allergen: 'shellfish',
                dishId: dishMap['Canh bí đao nấu tôm bóc nõn']._id,
                dishName: 'Canh bí đao nấu tôm bóc nõn',
                replacementDishId: dishMap['Canh rau ngót thịt bằm']._id,
                replacementDishName: 'Canh rau ngót thịt bằm',
                note: 'Khay ăn nắp cam ghi tên bé Trần Gia Hân'
              }
            ]
          : [],
        allergyWarnings:
          hasAllergyChild && giaHanStu
            ? [
                {
                  studentId: giaHanStu._id,
                  studentName: giaHanStu.fullName,
                  classroomId: cls._id,
                  className: cls.name,
                  allergenMatched: 'Hải sản có vỏ (Tôm, cua)',
                  allergenCode: 'shellfish',
                  severity: 'moderate',
                  dishId: dishMap['Canh bí đao nấu tôm bóc nõn']._id,
                  dishName: 'Canh bí đao nấu tôm bóc nõn',
                  dayOfWeek: 'wednesday',
                  mealType: 'lunch',
                  replacementDishId: dishMap['Canh rau ngót thịt bằm']._id,
                  replacementDishName: 'Canh rau ngót thịt bằm',
                  resolved: true
                }
              ]
            : [],
        status: wCfg.status,
        createdBy: users.chef._id,
        createdByName: users.chef.profile.fullName,
        approvedBy: wCfg.status === 'published' ? users.principal._id : undefined,
        approvedByName: wCfg.status === 'published' ? users.principal.profile.fullName : undefined,
        approvalNote:
          wCfg.status === 'published'
            ? 'Thực đơn cân đối năng lượng, đủ 4 nhóm dưỡng chất & đã bố trí khay ăn riêng cho trẻ dị ứng.'
            : '',
        auditTrail: [
          {
            action: 'created',
            actorId: users.chef._id,
            actorName: users.chef.profile.fullName,
            fromStatus: '',
            toStatus: 'draft',
            reason: 'Bếp trưởng lập thực đơn tuần',
            occurredAt: new Date(now.getTime() - 5 * 86400000)
          },
          {
            action: 'submitted',
            actorId: users.chef._id,
            actorName: users.chef.profile.fullName,
            fromStatus: 'draft',
            toStatus: 'pending_approval',
            reason: 'Trình Ban Giám hiệu phê duyệt thực đơn tuần',
            occurredAt: new Date(now.getTime() - 4 * 86400000)
          },
          ...(wCfg.status === 'published'
            ? [
                {
                  action: 'approved',
                  actorId: users.principal._id,
                  actorName: users.principal.profile.fullName,
                  fromStatus: 'pending_approval',
                  toStatus: 'published',
                  reason: 'Đồng ý ban hành áp dụng toàn trường',
                  occurredAt: new Date(now.getTime() - 3 * 86400000)
                }
              ]
            : [])
        ]
      });
    }
  }
  await Menu.insertMany(menusBatch);

  // Chốt suất ăn hôm nay (`MealServing`) & Lưu mẫu thức ăn 24h (`FoodSample`) chuẩn QĐ 1246/BYT
  const mealServingsBatch = classDefs.map((cDef, idx) => {
    const cls = classes[cDef.key];
    const isReceived = idx < 4;
    return {
      tenantId: tenant._id,
      dateKey: todayKey,
      classroomId: cls._id,
      plannedAtCook: 7,
      cookedCount: 7,
      deliveredCount: 7,
      receivedCount: isReceived ? 7 : null,
      cookedBy: users.chef._id,
      deliveredBy: users.subChef._id,
      receivedBy: isReceived ? cDef.homeroomUser._id : undefined,
      deliveredAt: new Date(`${todayKey}T10:45:00+07:00`),
      receivedAt: isReceived ? new Date(`${todayKey}T11:00:00+07:00`) : undefined,
      history: [
        { action: 'cooked', count: 7, note: 'Đã nấu đủ suất theo quân số điểm danh sáng', userId: users.chef._id, at: new Date(`${todayKey}T09:30:00+07:00`) },
        { action: 'delivered', count: 7, note: 'Đã chia khay inox giữ nhiệt bàn giao về lớp', userId: users.subChef._id, at: new Date(`${todayKey}T10:45:00+07:00`) },
        ...(isReceived
          ? [{ action: 'received', count: 7, note: 'Giáo viên lớp đã kiểm đếm đủ suất & khay dị ứng', userId: cDef.homeroomUser._id, at: new Date(`${todayKey}T11:00:00+07:00`) }]
          : [])
      ]
    };
  });
  await MealServing.insertMany(mealServingsBatch);

  const yesterdayKey = addWorkDays(todayKey, -1);
  const twoDaysAgoKey = addWorkDays(todayKey, -2);
  await FoodSample.insertMany([
    {
      tenantId: tenant._id,
      sampleCode: `MAU-${twoDaysAgoKey.replace(/-/g, '')}-TRUA`,
      mealDate: startOfWorkDate(twoDaysAgoKey),
      mealType: 'lunch',
      dishName: 'Thịt heo viên hầm củ quả & Canh rau ngót',
      dishCategory: 'Bữa trưa bán trú',
      sampleWeightGram: 150,
      storageTemperature: 4,
      storageFridge: 'Tủ lưu mẫu chuyên dụng 01',
      storedAt: new Date(`${twoDaysAgoKey}T10:50:00+07:00`),
      storedBy: users.chef._id,
      storedByName: users.chef.profile.fullName,
      status: 'disposed_normal',
      disposedAt: new Date(`${yesterdayKey}T11:30:00+07:00`),
      disposedBy: users.chef._id,
      disposedByName: users.chef.profile.fullName,
      sealCode: `NP-${twoDaysAgoKey.slice(5).replace('-', '')}-01`,
      witnessName: users.principal.profile.fullName,
      servingsCount: 46,
      notes: 'Đã lưu đủ 24 giờ an toàn, không có phản ánh bất thường, hủy mẫu đúng quy định.'
    },
    {
      tenantId: tenant._id,
      sampleCode: `MAU-${todayKey.replace(/-/g, '')}-SANG`,
      mealDate: startOfWorkDate(todayKey),
      mealType: 'breakfast',
      dishName: 'Cháo yến mạch thịt bằm',
      dishCategory: 'Bữa sáng',
      sampleWeightGram: 150,
      storageTemperature: 4,
      storageFridge: 'Tủ lưu mẫu chuyên dụng 01',
      storedAt: new Date(`${todayKey}T07:35:00+07:00`),
      storedBy: users.chef._id,
      storedByName: users.chef.profile.fullName,
      status: 'stored',
      sealCode: `NP-${todayKey.slice(5).replace('-', '')}-01`,
      witnessName: users.supervisor.profile.fullName,
      servingsCount: 45,
      notes: 'Đang niêm phong lưu tủ mát 4°C theo QĐ 1246/BYT.'
    },
    {
      tenantId: tenant._id,
      sampleCode: `MAU-${todayKey.replace(/-/g, '')}-TRUA`,
      mealDate: startOfWorkDate(todayKey),
      mealType: 'lunch',
      dishName: 'Cơm mềm cá hồi sốt cam & Canh sườn non củ quả',
      dishCategory: 'Bữa trưa bán trú',
      sampleWeightGram: 160,
      storageTemperature: 4,
      storageFridge: 'Tủ lưu mẫu chuyên dụng 01',
      storedAt: new Date(`${todayKey}T10:50:00+07:00`),
      storedBy: users.chef._id,
      storedByName: users.chef.profile.fullName,
      status: 'stored',
      sealCode: `NP-${todayKey.slice(5).replace('-', '')}-02`,
      witnessName: users.principal.profile.fullName,
      servingsCount: 45,
      notes: 'Mẫu lưu bữa trưa niêm phong 2 chữ ký Bếp trưởng & BGH.'
    }
  ]);

  // 8. Sổ chăm sóc lớp (`ClassroomDailyCareReport`), Bảng tin lớp (`ClassroomAnnouncement`), Tin nhắn, Đón trẻ, Bảo vệ & Tài sản
  const careReportsBatch = [];
  const recentCareDays = [addWorkDays(todayKey, -3), addWorkDays(todayKey, -2), addWorkDays(todayKey, -1), todayKey];
  for (const dKey of recentCareDays) {
    const isToday = dKey === todayKey;
    // Hôm nay ghi trước 4/6 lớp, để trống 2 lớp (MGN4A, MGB3B) giúp giao diện hiện rõ cả trạng thái "Đã ghi" và "Chưa ghi"!
    const targetClassDefs = isToday ? classDefs.filter((c) => !['MGN4A', 'MGB3B'].includes(c.key)) : classDefs;
    for (const cDef of targetClassDefs) {
      const cls = classes[cDef.key];
      const firstStuInClass = students.find((s) => s.classKey === cDef.key)?.doc;
      careReportsBatch.push({
        tenantId: tenant._id,
        classroomId: cls._id,
        className: cls.name,
        reportDate: startOfWorkDate(dKey),
        dateKey: dKey,
        activities: 'Cả lớp tham gia thể dục sáng sôi nổi, hào hứng với góc tạo hình và kể chuyện theo tranh.',
        meals: 'Các con ăn ngon miệng, hết suất bữa sáng, bữa trưa và uống sữa hạt buổi xế đầy đủ.',
        sleep: 'Cả lớp ngủ trưa đúng giờ (11h30 – 14h00), giấc ngủ sâu và dậy tỉnh táo.',
        health: 'Sức khỏe cả lớp ổn định, các con rửa tay bằng xà phòng trước khi ăn và uống nước ấm đầy đủ.',
        studentNotes:
          isToday && firstStuInClass
            ? [
                {
                  studentId: firstStuInClass._id,
                  studentName: firstStuInClass.fullName,
                  note: 'Hôm nay con tự xúc cơm rất gọn gàng, buổi chiều hơi hắt hơi nhẹ nên cô đã cho con uống nước ấm.'
                }
              ]
            : [],
        recordedBy: cDef.homeroomUser._id,
        recordedByName: cDef.homeroomUser.profile.fullName,
        sentAt: new Date(`${dKey}T15:30:00+07:00`)
      });
    }
  }
  await ClassroomDailyCareReport.insertMany(careReportsBatch);

  await ClassroomAnnouncement.insertMany(
    classDefs.flatMap((cDef) => {
      const cls = classes[cDef.key];
      return [
        {
          tenantId: tenant._id,
          classroomId: cls._id,
          className: cls.name,
          title: 'Dặn dò giữ ấm & chuẩn bị đồ dùng cá nhân tuần mới',
          content: 'Kính gửi Quý Phụ huynh, thời tiết sáng sớm se lạnh, nhờ bố mẹ chuẩn bị thêm 1 áo khoác mỏng và bình nước cá nhân ghi tên bé trong ba lô giúp các cô nhé ạ!',
          createdBy: cDef.homeroomUser._id,
          createdByName: cDef.homeroomUser.profile.fullName,
          publishedAt: new Date(now.getTime() - 2 * 86400000)
        },
        {
          tenantId: tenant._id,
          classroomId: cls._id,
          className: cls.name,
          title: 'Thông báo lịch cân đo chiều cao – cân nặng định kỳ hằng tháng',
          content: 'Thứ Sáu tuần này nhà trường tổ chức cân đo sức khỏe định kỳ và cập nhật biểu đồ tăng trưởng lên Cổng Phụ huynh. Mong bố mẹ cho các con đi học đầy đủ, đúng giờ ạ!',
          createdBy: users.supervisor._id,
          createdByName: users.supervisor.profile.fullName,
          publishedAt: new Date(now.getTime() - 12 * 86400000)
        }
      ];
    })
  );

  const giaHanEntry = students.find((s) => s.doc.fullName === 'Trần Gia Hân');
  const minhKhoiEntry = students.find((s) => s.doc.fullName === 'Trần Minh Khôi');
  const minhKhangEntry = students.find((s) => s.doc.fullName === 'Lê Minh Khang');

  const conv1 = await Conversation.create({
    tenantId: tenant._id,
    parentId: parentMain._id,
    teacherId: users.teacher._id,
    studentId: giaHanEntry.doc._id,
    lastMessageText: 'Dạ vâng mẹ Ngọc yên tâm ạ, trưa nay bếp đã chuẩn bị riêng bát canh rau ngót nắp cam cho bé Gia Hân rồi ạ!',
    lastMessageAt: now
  });
  await ChatMessage.insertMany([
    {
      tenantId: tenant._id,
      conversationId: conv1._id,
      senderId: parentMain._id,
      body: 'Chào cô Mai, hôm nay thực đơn có món canh tôm, cô nhớ nhắc bếp đổi sang canh thịt cho bé Gia Hân giúp mẹ nhé ạ!'
    },
    {
      tenantId: tenant._id,
      conversationId: conv1._id,
      senderId: users.teacher._id,
      body: 'Dạ vâng mẹ Ngọc yên tâm ạ, trưa nay bếp đã chuẩn bị riêng bát canh rau ngót nắp cam cho bé Gia Hân rồi ạ!'
    }
  ]);

  await Promise.all([
    StudentLeaveRequest.create({
      tenantId: tenant._id,
      studentId: minhKhangEntry.doc._id,
      studentName: minhKhangEntry.doc.fullName,
      classroomId: minhKhangEntry.doc.classroomId,
      className: minhKhangEntry.doc.className,
      requesterId: parentTwo._id,
      requesterName: parentTwo.profile.fullName,
      startDate: addWorkDays(todayKey, 1),
      endDate: addWorkDays(todayKey, 1),
      reason: 'Gia đình cho bé đi khám răng định kỳ tại Bệnh viện Nhi Trung ương',
      status: 'pending'
    }),
    PickupRecord.create({
      tenantId: tenant._id,
      studentId: giaHanEntry.doc._id,
      studentName: giaHanEntry.doc.fullName,
      classroomId: giaHanEntry.doc.classroomId,
      className: giaHanEntry.doc.className,
      requesterId: parentMain._id,
      requesterName: parentMain.profile.fullName,
      pickupDate: todayKey,
      pickupCode: 'DON-HN-001',
      status: 'scheduled',
      note: 'Mẹ Trần Thị Ngọc đón bé lúc 16:45 tại Cổng chính',
      picker: {
        pickerId: giaHanEntry.doc.authorizedPickers[0]._id,
        fullName: giaHanEntry.doc.authorizedPickers[0].fullName,
        phone: giaHanEntry.doc.authorizedPickers[0].phone,
        relationship: giaHanEntry.doc.authorizedPickers[0].relationship
      }
    }),
    PickupRecord.create({
      tenantId: tenant._id,
      studentId: minhKhoiEntry.doc._id,
      studentName: minhKhoiEntry.doc.fullName,
      classroomId: minhKhoiEntry.doc.classroomId,
      className: minhKhoiEntry.doc.className,
      requesterId: parentMain._id,
      requesterName: parentMain.profile.fullName,
      pickupDate: todayKey,
      pickupCode: 'DON-HN-002',
      status: 'scheduled',
      note: 'Mẹ đón cùng em Gia Hân lúc 16:45',
      picker: {
        pickerId: minhKhoiEntry.doc.authorizedPickers[0]._id,
        fullName: minhKhoiEntry.doc.authorizedPickers[0].fullName,
        phone: minhKhoiEntry.doc.authorizedPickers[0].phone,
        relationship: minhKhoiEntry.doc.authorizedPickers[0].relationship
      }
    }),
    SchoolVisitor.create({
      tenantId: tenant._id,
      fullName: 'Đoàn Chuyên môn Phòng GD&ĐT Quận Cầu Giấy',
      phone: '0988112233',
      purpose: 'Thăm dự giờ mẫu chuyên đề Xây dựng Trường Mầm non Lấy trẻ làm trung tâm',
      hostName: users.principal.profile.fullName,
      visitDate: todayKey,
      checkInAt: new Date(`${todayKey}T08:30:00+07:00`),
      status: 'inside',
      recordedBy: users.guard._id,
      recordedByName: users.guard.profile.fullName
    }),
    GuardShiftHandover.create({
      tenantId: tenant._id,
      handoverDate: todayKey,
      shiftName: 'morning',
      receiverName: 'Tổ An ninh ca chiều',
      handedOverBy: users.guard._id,
      handedOverByName: users.guard.profile.fullName,
      handedOverAt: now,
      notes: 'Cổng từ, camera AI và máy chấm công khuôn mặt Hikvision hoạt động tốt; đã tiếp nhận xe thực phẩm GreenFarm lúc 06:25.',
      status: 'pending'
    }),
    SupplierDelivery.create({
      tenantId: tenant._id,
      deliveryDate: todayKey,
      supplierName: supGreen.name,
      driverName: 'Anh Phan Văn Tài',
      itemsDescription: 'Thịt heo VietGAP, phi lê cá hồi, rau ngót hữu cơ & trái cây tráng miệng có giấy kiểm dịch',
      recipientName: users.chef.profile.fullName,
      checkInAt: new Date(`${todayKey}T06:25:00+07:00`),
      recordedBy: users.guard._id,
      recordedByName: users.guard.profile.fullName
    }),
    ParentFeedback.create({
      tenantId: tenant._id,
      studentId: giaHanEntry.doc._id,
      studentName: giaHanEntry.doc.fullName,
      classroomId: giaHanEntry.doc.classroomId,
      parentId: parentMain._id,
      parentName: parentMain.profile.fullName,
      subject: 'Cảm ơn các cô lớp MGB3A và bộ phận Bếp chăm sóc chu đáo khay ăn dị ứng',
      message: 'Gia đình rất yên tâm khi thấy thực đơn hằng tuần đều ghi rõ món thay thế cho bé Gia Hân. Mong trường duy trì thêm món sữa hạt óc chó buổi xế!',
      category: 'service',
      status: 'pending'
    }),
    InternalAnnouncement.create({
      tenantId: tenant._id,
      category: 'general',
      title: 'Thông báo kế hoạch Hội giảng & Kiểm tra Y tế định kỳ tháng này',
      message: 'Đề nghị các Tổ Nhà trẻ, Mẫu giáo và Tổ Bếp bán trú rà soát hồ sơ sổ sách, cập nhật đầy đủ biểu đồ cân đo của trẻ trước Thứ Sáu.',
      priority: 'high',
      targetRoles: ['principal', 'hr', 'accountant', 'teacher', 'chef', 'guard'],
      recipientIds: Object.values(users).map((u) => u._id),
      requestId: `INT-NOTICE-${todayKey}`,
      createdBy: users.principal._id
    }),
    TimekeepingDevice.create({
      tenantId: tenant._id,
      deviceCode: 'HIK-GATE-CG01',
      name: 'Máy nhận diện khuôn mặt Hikvision Cổng chính Cầu Giấy',
      vendor: 'HIKVISION',
      model: 'DS-K1T343MWX',
      host: '192.168.1.201',
      protocol: 'PUSH_API',
      enabled: true,
      status: 'ONLINE',
      lastHeartbeatAt: now,
      credentialKey: 'HIKVISION_HOANANG_A',
      createdBy: users.admin._id
    }),
    TimekeepingDevice.create({
      tenantId: tenant._id,
      deviceCode: 'HIK-GATE-MD02',
      name: 'Máy nhận diện khuôn mặt Hikvision Cơ sở 2 Mỹ Đình',
      vendor: 'HIKVISION',
      model: 'DS-K1T320MX',
      host: '192.168.2.201',
      protocol: 'PUSH_API',
      enabled: true,
      status: 'ONLINE',
      lastHeartbeatAt: now,
      credentialKey: 'HIKVISION_HOANANG_CS2',
      createdBy: users.admin._id
    })
  ]);

  // Mua sắm & Tài sản lớp học / bếp
  const [itemPurifier, itemDryer] = await Promise.all([
    ItemMaster.create({ tenantId: tenant._id, name: 'Máy lọc không khí kháng khuẩn HEPA lớp học', category: 'equipment', unit: 'piece' }),
    ItemMaster.create({ tenantId: tenant._id, name: 'Tủ sấy tiệt trùng khay bát inox công nghiệp', category: 'equipment', unit: 'piece' })
  ]);

  const procApproved = await ProcurementRequest.create({
    tenantId: tenant._id,
    requesterId: users.teacher._id,
    requesterName: users.teacher.profile.fullName,
    requesterDepartment: 'Tổ Mẫu giáo (3 – 6 tuổi)',
    category: 'toy',
    urgency: 'normal',
    reason: 'Bổ sung bộ góc xây dựng gỗ tự nhiên & thảm xốp chống trượt mùa đông cho lớp MGB3A, MGN4A',
    status: 'approved_l2',
    totalEstimatedCost: 6800000,
    approverLevel1: users.hr._id,
    approverLevel1Name: users.hr.profile.fullName,
    approverLevel1At: new Date(now.getTime() - 10 * 86400000),
    approverLevel2: users.principal._id,
    approverLevel2Name: users.principal.profile.fullName,
    approverLevel2At: new Date(now.getTime() - 9 * 86400000),
    items: [{ itemName: 'Bộ học cụ gỗ xây dựng 120 chi tiết & Thảm nỉ ấm', quantity: 2, unit: 'bộ', estimatedPrice: 3400000, totalEstimated: 6800000 }]
  });

  await Promise.all([
    ProcurementRequest.create({
      tenantId: tenant._id,
      requesterId: users.gvAnhDuong1._id,
      requesterName: users.gvAnhDuong1.profile.fullName,
      requesterDepartment: 'Tổ Nhà trẻ (6 – 36 tháng)',
      category: 'equipment',
      urgency: 'urgent',
      reason: 'Đề xuất trang bị thêm 2 máy tạo ẩm bù nhiệt cho phòng ngủ trưa khối Nhà trẻ',
      status: 'pending',
      totalEstimatedCost: 3900000,
      items: [{ itemName: 'Máy tạo ẩm siêu âm kháng khuẩn 5L', quantity: 2, unit: 'chiếc', estimatedPrice: 1950000, totalEstimated: 3900000 }]
    }),
    PurchaseOrder.create({
      tenantId: tenant._id,
      orderCode: `PO-${months6[4].ym.replace('-', '')}-001`,
      requestId: procApproved._id,
      supplierId: supGreen._id,
      supplierName: 'Công ty Thiết bị Giáo dục Tuổi Thơ Việt',
      totalAmount: 6800000,
      createdBy: users.admin._id,
      status: 'ordered',
      expectedDelivery: new Date(now.getTime() + 4 * 86400000),
      items: [{ itemName: 'Bộ học cụ gỗ xây dựng 120 chi tiết & Thảm nỉ ấm', quantity: 2, unitPrice: 3400000, totalPrice: 6800000 }]
    }),
    Asset.insertMany([
      { tenantId: tenant._id, itemId: itemPurifier._id, name: 'Máy lọc không khí Sharp Lớp MGB3A', category: 'equipment', originalCost: 4800000, qrCode: 'TS-HN-001', serialNumber: 'SHARP-HN-001', status: 'active' },
      { tenantId: tenant._id, itemId: itemPurifier._id, name: 'Tivi tương tác thông minh 65 inch Lớp MGL5A', category: 'it', originalCost: 16500000, qrCode: 'TS-HN-002', serialNumber: 'TV65-HN-002', status: 'active' },
      { tenantId: tenant._id, itemId: itemDryer._id, name: 'Tủ sấy bát đĩa tia UV Bếp bán trú trung tâm', category: 'equipment', originalCost: 14200000, qrCode: 'TS-HN-003', serialNumber: 'UVDRY-HN-003', status: 'active' }
    ]),
    Notification.insertMany([
      {
        tenantId: tenant._id,
        recipientId: users.principal._id,
        title: 'Có 6 thực đơn tuần tới & 2 đề xuất chi vận hành chờ phê duyệt',
        message: 'Bếp trưởng Đặng Văn Hùng vừa trình duyệt thực đơn tuần tới và Kế toán gửi 2 đề xuất chi bảo trì.',
        type: 'info',
        link: '/nutrition',
        createdBy: users.chef._id
      },
      {
        tenantId: tenant._id,
        recipientId: parentMain._id,
        title: 'Sổ chăm sóc hằng ngày của bé Trần Gia Hân đã cập nhật',
        message: 'Cô Nguyễn Thị Mai đã cập nhật tình hình ăn, ngủ và lưu ý sức khỏe hôm nay của bé.',
        type: 'info',
        link: '/parent-care',
        createdBy: users.teacher._id
      }
    ])
  ]);

  return { tenant, users, classes, studentCount: students.length };
};

/**
 * Khởi tạo nhanh các trường vệ tinh (`SAOMAI`, `BINHMINH`, `TUOITHO`) với lịch sử nhiều tháng
 * để trung tâm SuperAdmin Đa Trường có biểu đồ tăng trưởng trường, học sinh, doanh thu SaaS thực tế.
 */
const seedPartnerSchool = async ({
  code,
  name,
  plan,
  enabledModules,
  monthsActive,
  classCount,
  studentsPerClass,
  address,
  suffix,
  passwordHash,
  plainPassword,
  permMap,
  todayKey,
  months6
}) => {
  const activeMonthsSlice = months6.slice(months6.length - monthsActive);
  const createdAt = startOfWorkDate(activeMonthsSlice[0].firstDayYmd);
  const currentSchoolYear = getSchoolYearForDate(todayKey);

  const tenant = await Tenant.create({
    code,
    name,
    status: 'active',
    subscriptionPlan: plan,
    enabledModules,
    contactEmail: `vanphong@${suffix}.edu.vn`,
    contactPhone: `0243999${String(monthsActive).repeat(4)}`,
    address,
    representativeName: `Hiệu trưởng ${name}`,
    licenseExpiresAt: new Date(Date.now() + 300 * 86400000),
    campuses: [
      {
        code: 'CS-CHINH',
        name: 'Cơ sở chính',
        address,
        openTime: '07:00',
        closeTime: '17:15',
        maxClassrooms: 15,
        isActive: true
      }
    ],
    quotas: { maxCampuses: 1, maxStudents: 350, maxStaff: 80 },
    createdAt
  });

  const dept = await Department.create({
    tenantId: tenant._id,
    code: 'TO_CHUYEN_MON',
    name: 'Hội đồng Sư phạm & Vận hành',
    status: 'active'
  });

  const roleDefs = [
    { key: 'admin', code: '1', username: `admin_${suffix}`, role: 'admin', pos: 'principal', payrollRole: 'principal', fullName: `Quản trị ${name}`, salary: 15000000 },
    { key: 'principal', code: '2', username: `principal_${suffix}`, role: 'principal', pos: 'principal', payrollRole: 'principal', fullName: `Hiệu trưởng ${name}`, salary: 18500000 },
    { key: 'accountant', code: '3', username: `accountant_${suffix}`, role: 'accountant', pos: 'accountant', payrollRole: 'accountant', fullName: `Kế toán ${name}`, salary: 11500000 },
    { key: 'hr', code: '4', username: `hr_${suffix}`, role: 'hr', pos: 'hr', payrollRole: 'hr', fullName: `Nhân sự ${name}`, salary: 10800000 },
    { key: 'chef', code: '5', username: `chef_${suffix}`, role: 'chef', pos: 'head_chef', payrollRole: 'chef', fullName: `Bếp trưởng ${name}`, salary: 10000000 },
    { key: 'guard', code: '6', username: `guard_${suffix}`, role: 'guard', pos: 'security', payrollRole: 'guard', fullName: `Bảo vệ ${name}`, salary: 7800000 }
  ];

  for (let c = 1; c <= classCount; c += 1) {
    roleDefs.push({
      key: `teacher${c}`,
      code: String(6 + c),
      username: c === 1 ? `teacher_${suffix}` : `gv${c}_${suffix}`,
      role: 'teacher',
      pos: 'teacher',
      payrollRole: 'teacher',
      fullName: `Cô Giáo Lớp ${c} (${code})`,
      salary: 9800000
    });
  }

  const users = {};
  const employees = {};
  for (let i = 0; i < roleDefs.length; i += 1) {
    const r = roleDefs[i];
    const u = await createSchoolUser({
      tenantId: tenant._id,
      passwordHash,
      plainPassword,
      permMap,
      username: r.username,
      role: r.role,
      fullName: r.fullName,
      phone: `096${monthsActive}${pad2(i + 1)}8899`,
      email: `${r.username}@${suffix}.edu.vn`,
      address,
      employeeId: r.code,
      position: r.pos,
      baseSalary: r.salary,
      createdAt
    });
    users[r.key] = u;
    if (r.role === 'admin') continue;
    employees[r.key] = await Employee.create({
      tenantId: tenant._id,
      employeeCode: r.code,
      fullName: r.fullName,
      phone: u.profile.phone,
      email: u.profile.email,
      userId: u._id,
      departmentId: dept._id,
      position: r.pos,
      payrollRole: r.payrollRole,
      salaryConfig: { baseSalary: r.salary, positionAllowance: 700000, lunchAllowance: 650000, standardWorkDays: 26 },
      startDate: createdAt,
      status: 'active'
    });
  }

  const parentSample = await createSchoolUser({
    tenantId: tenant._id,
    passwordHash,
    plainPassword,
    permMap,
    username: `parent_${suffix}`,
    role: 'parent',
    fullName: `Phụ huynh mẫu (${name})`,
    phone: `0977${monthsActive}00111`,
    email: `phuhuynh@${suffix}.edu.vn`,
    address,
    createdAt
  });
  users.parent = parentSample;

  const ageGroups = ['2-3', '3-4', '4-5', '5-6'];
  const classNames = ['Mầm 1', 'Chồi 1', 'Lá 1', 'Nhà trẻ 1'];
  const classes = [];
  const students = [];
  let seq = roleDefs.length + 1;

  for (let c = 0; c < classCount; c += 1) {
    const tUser = users[`teacher${c + 1}`];
    const cls = await Classroom.create({
      tenantId: tenant._id,
      name: classNames[c % classNames.length],
      fullName: `Lớp ${classNames[c % classNames.length]} - ${name}`,
      ageGroup: ageGroups[c % ageGroups.length],
      campus: 'Cơ sở chính',
      maxSize: 25,
      schoolYear: currentSchoolYear,
      status: 'active',
      homeroomTeacherId: tUser._id,
      teachers: [{ teacherId: tUser._id, teacherName: tUser.profile.fullName, role: 'homeroom', assignedAt: createdAt }],
      statistics: { currentStudents: studentsPerClass, male: Math.floor(studentsPerClass / 2), female: Math.ceil(studentsPerClass / 2) },
      createdAt
    });
    classes.push({ cls, tUser });

    for (let s = 0; s < studentsPerClass; s += 1) {
      const codeStr = String(seq++);
      const stu = await Student.create({
        tenantId: tenant._id,
        studentCode: codeStr,
        fullName: `Bé Nguyễn An ${codeStr} (${code})`,
        birthDate: new Date(Date.UTC(2022 - (c % 2), (s + c) % 10, 12)),
        gender: s % 2 === 0 ? 'female' : 'male',
        address,
        classroomId: cls._id,
        className: cls.name,
        schoolYear: currentSchoolYear,
        admissionDate: createdAt,
        enrollmentDate: createdAt,
        status: 'enrolled',
        parents: [{ userId: c === 0 && s === 0 ? parentSample._id : null, fullName: parentSample.profile.fullName, phone: parentSample.profile.phone, relationship: 'mother', isPrimary: true }],
        authorizedPickers: [{ fullName: parentSample.profile.fullName, phone: parentSample.profile.phone, relationship: 'Mẹ', isActive: true }],
        createdAt
      });
      students.push({ stu, tUser });
      if (c === 0 && s === 0) {
        await User.updateOne({ _id: parentSample._id }, { $addToSet: { 'parentInfo.studentIds': stu._id } });
      }
    }
  }

  await StudentCodeCounter.create({ tenantId: tenant._id, year: 0, sequence: seq - 1 });

  // Điểm danh hôm nay + Hóa đơn & Bảng lương cho các tháng hoạt động của trường vệ tinh
  await StudentAttendance.insertMany(
    students.map(({ stu, tUser }, idx) => ({
      tenantId: tenant._id,
      studentId: stu._id,
      studentName: stu.fullName,
      classroomId: stu.classroomId,
      className: stu.className,
      attendDate: startOfWorkDate(todayKey, DEFAULT_SCHOOL_TIMEZONE),
      attendanceDateKey: todayKey,
      status: idx % 9 === 8 ? 'absent_permission' : 'present',
      checkInTime: idx % 9 === 8 ? undefined : new Date(`${todayKey}T07:38:00+07:00`),
      attendanceMethod: 'face',
      recordedBy: tUser._id,
      recordedByName: tUser.profile.fullName
    }))
  );

  if (enabledModules.includes('finance')) {
    let pSeq = 1;
    for (const mObj of activeMonthsSlice) {
      const invs = await TuitionFee.insertMany(
        students.map(({ stu }, idx) => {
          const isUnpaid = mObj.offset === 0 && idx % 4 === 3;
          return {
            tenantId: tenant._id,
            studentId: stu._id,
            studentName: stu.fullName,
            classroomId: stu.classroomId,
            className: stu.className,
            period: mObj.period,
            tuitionBase: 3000000,
            mealFee: 1000000,
            totalAmount: 4000000,
            paidAmount: isUnpaid ? 0 : 4000000,
            dueDate: mObj.dueDate,
            status: isUnpaid ? 'unpaid' : 'paid',
            createdAt: new Date(`${mObj.ym}-03T09:00:00+07:00`)
          };
        })
      );
      const pays = invs
        .filter((inv) => inv.paidAmount > 0)
        .map((inv) => {
          const rNo = `PT-${code}-${mObj.ym.replace('-', '')}-${String(pSeq++).padStart(3, '0')}`;
          return {
            tenantId: tenant._id,
            invoiceId: inv._id,
            paidAt: new Date(`${mObj.ym}-10T10:00:00+07:00`),
            amount: inv.paidAmount,
            method: 'bank_transfer',
            txnRef: `BANK-${rNo}`,
            receiptNumber: rNo,
            idempotencyKey: `SEED-${rNo}`,
            recordedBy: users.accountant._id
          };
        });
      if (pays.length) await Payment.insertMany(pays);
    }
  }

  if (enabledModules.includes('timekeeping')) {
    await TimekeepingDevice.create({
      tenantId: tenant._id,
      deviceCode: `HIK-${code}-01`,
      name: `Máy chấm công Khuôn mặt Cổng chính (${code})`,
      vendor: 'HIKVISION',
      model: 'DS-K1T320MX',
      host: '192.168.10.50',
      protocol: 'PUSH_API',
      enabled: true,
      status: 'ONLINE',
      lastHeartbeatAt: new Date(),
      credentialKey: `HIK_${code}`,
      createdBy: users.admin._id
    });
  }

  return { tenant, users, studentCount: students.length };
};

const runRealisticSeed = async () => {
  const conn = await connectDB();

  // Bước 1: Xóa sạch toàn bộ dữ liệu cũ và đồng bộ lại chuẩn Multi-Tenant Compound Indexes
  await wipeAllDatabaseCollections(conn.db);
  await ensureMultiTenantIndexes(conn.db);

  const passwordHash = await bcrypt.hash(DEFAULT_DEMO_PASSWORD, 10);
  const permMap = await seedPermissionsCatalog();
  const todayKey = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
  const months6 = buildRecentMonths(todayKey, 6);

  // Bước 2: Khởi tạo tài khoản SuperAdmin Toàn chuỗi (`admin` / `123456`, Mã trường: để trống)
  await ensureDefaultSuperAdminAccount('admin', DEFAULT_DEMO_PASSWORD);
  const superAdminDoc = await PlatformAdmin.findOne({ username: 'admin' }).lean();

  await SystemSetting.create({
    key: 'GLOBAL_CONFIG',
    branding: {
      systemName: 'Nền tảng Quản lý Mầm non Kindexa',
      supportEmail: 'support@kindexa.edu.vn',
      supportHotline: '1900 6868'
    },
    security: {
      antiBotShieldEnabled: true,
      accessTokenMinutes: 480
    }
  }).catch(() => {});

  // Bước 3: Khởi tạo Trường trọng điểm `HOANANG-A` (vận hành sâu 6 tháng) và 3 trường đối tác (`SAOMAI`, `BINHMINH`, `TUOITHO`)
  console.log(`🌱 Đang sinh dữ liệu vận hành thực tế 6 tháng (${months6[0].period} -> ${months6[5].period})...`);

  const hoaNang = await seedPrimarySchoolSixMonths({
    passwordHash,
    plainPassword: DEFAULT_DEMO_PASSWORD,
    permMap,
    todayKey,
    months6
  });

  const partnerSpecs = [
    {
      code: 'SAOMAI',
      name: 'Trường Mầm non Sao Mai',
      plan: 'professional',
      enabledModules: ['classrooms', 'students', 'attendance', 'daily_care', 'pickups', 'nutrition', 'timekeeping', 'accounts', 'hr', 'finance', 'reports', 'chat', 'feedback', 'notifications'],
      monthsActive: 6,
      classCount: 4,
      studentsPerClass: 6,
      address: 'Số 125 Nguyễn Thị Định, Thanh Xuân, Hà Nội',
      suffix: 'saomai'
    },
    {
      code: 'ANHDUONG-SG',
      name: 'Trường Mầm non Ánh Dương Sài Gòn',
      plan: 'enterprise',
      enabledModules: [...ALL_ENABLED_MODULES],
      monthsActive: 5,
      classCount: 4,
      studentsPerClass: 8,
      address: 'Số 88 Nguyễn Thị Thập, Quận 7, TP. Hồ Chí Minh',
      suffix: 'anhduongsg'
    },
    {
      code: 'HUONGDUONG-DN',
      name: 'Trường Mầm non Hướng Dương Sông Hàn',
      plan: 'professional',
      enabledModules: ['classrooms', 'students', 'attendance', 'daily_care', 'pickups', 'nutrition', 'accounts', 'hr', 'finance', 'reports', 'chat', 'feedback', 'notifications'],
      monthsActive: 5,
      classCount: 4,
      studentsPerClass: 7,
      address: 'Số 56 Nguyễn Văn Linh, Hải Châu, Đà Nẵng',
      suffix: 'huongduongdn'
    },
    {
      code: 'BINHMINH',
      name: 'Trường Mầm non Bình Minh Xanh',
      plan: 'standard',
      enabledModules: ['classrooms', 'students', 'attendance', 'daily_care', 'nutrition', 'accounts', 'finance', 'reports', 'feedback', 'notifications'],
      monthsActive: 4,
      classCount: 3,
      studentsPerClass: 6,
      address: 'Số 42 Nguyễn Văn Cừ, Long Biên, Hà Nội',
      suffix: 'binhminh'
    },
    {
      code: 'HOAHONG-HP',
      name: 'Trường Mầm non Hoa Hồng Đất Cảng',
      plan: 'professional',
      enabledModules: ['classrooms', 'students', 'attendance', 'daily_care', 'pickups', 'nutrition', 'timekeeping', 'accounts', 'finance', 'reports', 'notifications'],
      monthsActive: 4,
      classCount: 3,
      studentsPerClass: 7,
      address: 'Số 19 Lê Hồng Phong, Ngô Quyền, Hải Phòng',
      suffix: 'hoahonghp'
    },
    {
      code: 'TREXANH-BN',
      name: 'Trường Mầm non Tre Xanh Kinh Bắc',
      plan: 'professional',
      enabledModules: ['classrooms', 'students', 'attendance', 'daily_care', 'pickups', 'nutrition', 'accounts', 'hr', 'finance', 'reports', 'notifications'],
      monthsActive: 3,
      classCount: 3,
      studentsPerClass: 6,
      address: 'Đường Lý Thái Tổ, TP. Bắc Ninh, Bắc Ninh',
      suffix: 'trexanhbn'
    },
    {
      code: 'NGOCVIET-QN',
      name: 'Trường Mầm non Ngọc Việt Hạ Long',
      plan: 'standard',
      enabledModules: ['classrooms', 'students', 'attendance', 'daily_care', 'nutrition', 'accounts', 'finance', 'reports', 'notifications'],
      monthsActive: 3,
      classCount: 3,
      studentsPerClass: 6,
      address: 'Phường Hồng Hải, TP. Hạ Long, Quảng Ninh',
      suffix: 'ngocvietqn'
    },
    {
      code: 'THIENNGA-CT',
      name: 'Trường Mầm non Thiên Nga Tây Đô',
      plan: 'professional',
      enabledModules: ['classrooms', 'students', 'attendance', 'daily_care', 'pickups', 'nutrition', 'accounts', 'finance', 'reports', 'chat', 'notifications'],
      monthsActive: 2,
      classCount: 3,
      studentsPerClass: 6,
      address: 'Đường 30/4, Quận Ninh Kiều, Cần Thơ',
      suffix: 'thienngact'
    },
    {
      code: 'HOAMI-BD',
      name: 'Trường Mầm non Họa Mi Bình Dương',
      plan: 'standard',
      enabledModules: ['classrooms', 'students', 'attendance', 'daily_care', 'nutrition', 'accounts', 'reports', 'notifications'],
      monthsActive: 2,
      classCount: 2,
      studentsPerClass: 7,
      address: 'Đại lộ Bình Dương, TP. Thủ Dầu Một, Bình Dương',
      suffix: 'hoamibd'
    },
    {
      code: 'SONCA-NA',
      name: 'Trường Mầm non Sơn Ca Thành Vinh',
      plan: 'trial',
      enabledModules: ['classrooms', 'students', 'attendance', 'daily_care', 'nutrition', 'accounts', 'reports', 'notifications'],
      monthsActive: 1,
      classCount: 2,
      studentsPerClass: 6,
      address: 'Đường Quang Trung, TP. Vinh, Nghệ An',
      suffix: 'soncana'
    },
    {
      code: 'TUOITHO',
      name: 'Trường Mầm non Tuổi Thơ Hạnh Phúc',
      plan: 'trial',
      enabledModules: ['classrooms', 'students', 'attendance', 'daily_care', 'accounts', 'reports', 'notifications'],
      monthsActive: 1,
      classCount: 2,
      studentsPerClass: 6,
      address: 'KĐT Văn Quán, Hà Đông, Hà Nội',
      suffix: 'tuoitho'
    }
  ];

  const partnerResults = [];
  for (const spec of partnerSpecs) {
    const seededPartner = await seedPartnerSchool({
      ...spec,
      passwordHash,
      plainPassword: DEFAULT_DEMO_PASSWORD,
      permMap,
      todayKey,
      months6
    });
    partnerResults.push({ spec, seeded: seededPartner });
  }

  // Nhật ký kiểm toán cấp Nền tảng Đa Trường qua các mốc tháng
  if (superAdminDoc) {
    await PlatformAuditLog.insertMany([
      {
        actorId: superAdminDoc._id,
        actorUsername: 'admin',
        action: 'CREATE_SCHOOL_WITH_ADMIN',
        targetType: 'tenant',
        targetId: String(hoaNang.tenant._id),
        details: { code: 'HOANANG-A', name: hoaNang.tenant.name, summary: 'Cấp phép Gói Toàn diện (16 phân hệ) cho Trường Mầm non Hoa Nắng' },
        occurredAt: startOfWorkDate(months6[0].firstDayYmd),
        createdAt: startOfWorkDate(months6[0].firstDayYmd)
      },
      ...partnerResults.map(({ spec, seeded }) => {
        const mIdx = Math.max(0, 6 - spec.monthsActive);
        const ts = startOfWorkDate(months6[mIdx].firstDayYmd);
        return {
          actorId: superAdminDoc._id,
          actorUsername: 'admin',
          action: 'CREATE_SCHOOL_WITH_ADMIN',
          targetType: 'tenant',
          targetId: String(seeded.tenant._id),
          details: { code: spec.code, name: spec.name, summary: `Cấp phép đơn vị trường độc lập ${spec.name} (${spec.code})` },
          occurredAt: ts,
          createdAt: ts
        };
      })
    ]);
  }

  console.log('\n================================================================================');
  console.log('🎉 HOÀN TẤT TÁI TẠO DỮ LIỆU THỰC TẾ 6 THÁNG NỀN TẢNG ĐA TRƯỜNG (12 TRƯỜNG ĐỘC LẬP)!');
  console.log('================================================================================');
  console.log(`🔑 Mật khẩu dùng chung cho tất cả tài khoản mẫu: ${DEFAULT_DEMO_PASSWORD}`);
  console.log('--------------------------------------------------------------------------------');
  console.log('👑 0. SUPERADMIN NỀN TẢNG SAAS (Mã trường: ĐỂ TRỐNG):');
  console.log('   • Tài khoản: admin (quản lý không giới hạn hàng nghìn trường học độc lập)');
  console.log('--------------------------------------------------------------------------------');
  console.log('🏫 1. TRƯỜNG MẦM NON HOA NẮNG (Mã trường: HOANANG-A | 2 phân hiệu: Cơ sở chính & Cơ sở 2 - Mỹ Đình · 6 lớp · 48 HS):');
  console.log('   • Admin Toàn trường (Tổng PH)      : admin         (quản lý toàn trường HOANANG-A)');
  console.log('   • Admin Phân hiệu 2 (Khóa CS2)     : admin_cs2     (chỉ thấy Cơ sở 2 - Mỹ Đình)');
  console.log('   • Hiệu trưởng Toàn trường          : principal');
  console.log('   • Phó Hiệu trưởng Phân hiệu 2      : phohieutruong (chuyên môn & bán trú CS2, ẩn Tài chính/Lương)');
  console.log('   • Tổng phụ trách chuyên môn        : tongphutrach');
  console.log('   • Giáo viên Chủ nhiệm (MGB3A - CS1): teacher       (hoặc gv_hoala1, gv_mamxanhb tại CS2)');
  console.log('   • Giáo viên Phụ lớp / Bảo mẫu      : giaovienphu   (đã gán 2 lớp NT18A & MGB3A) | baomau2');
  console.log('   • Nhân sự - Hành chính (HR)        : hr');
  console.log('   • Kế toán Học phí & Sổ quỹ         : accountant');
  console.log('   • Bếp trưởng Toàn trường / CS1     : chef          (hoặc bep_cs2 khóa riêng Bếp CS2 | phubep)');
  console.log('   • Bảo vệ Cổng trường (Guard)       : guard');
  console.log('   • Phụ huynh 2 con (Gia Hân & Khôi) : parent       (hoặc phuhuynh2, phuhuynh_nt)');
  console.log('--------------------------------------------------------------------------------');
  console.log('🏫 2. 11 TRƯỜNG ĐỘC LẬP KHÁC TRÊN NỀN TẢNG (Kiểm thử Phân trang & Tìm kiếm Đa trường):');
  console.log('   • SAOMAI, ANHDUONG-SG, HUONGDUONG-DN, BINHMINH, HOAHONG-HP, TREXANH-BN,');
  console.log('     NGOCVIET-QN, THIENNGA-CT, HOAMI-BD, SONCA-NA, TUOITHO');
  console.log('   • Tài khoản mẫu: admin_<suffix>, principal_<suffix>, teacher_<suffix>, parent_<suffix>');
  console.log('================================================================================\n');
};

if (require.main === module) {
  runRealisticSeed()
    .catch((err) => {
      console.error('❌ Lỗi khi khởi tạo bộ dữ liệu 6 tháng:', err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await mongoose.disconnect();
    });
}

module.exports = { runRealisticSeed };
