'use strict';

/**
 * @fileoverview Danh mục hằng số, kho tên tiếng Việt, cấu hình 16 trường học (quy mô ~3.900 người dùng)
 * và tiện ích lịch 24 tháng (2 năm vận hành) cho kịch bản `seed2Years` (`seedCatalogData.js`).
 * Giới hạn kích thước <= 350 dòng theo Điều 2 `AGENTS.md`.
 */

const { ALL_ENABLED_MODULES } = require('../../services/superAdminControlService');
const { addWorkDays } = require('../../utils/dateHelpers');

const pad2 = (n) => String(n).padStart(2, '0');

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
  hr: ['user.manage', 'employee.manage', 'attendance.correction', 'report.read'],
  accountant: ['tuition.read', 'tuition.create', 'tuition.update', 'payment.create', 'finance.report', 'payroll.manage', 'report.read'],
  teacher: ['student.read', 'student.create', 'student.update', 'classroom.read', 'attendance.manage'],
  chef: ['menu.manage', 'inventory.manage', 'ingredient.manage', 'foodsample.manage', 'kitchen.equipment', 'kitchen.staff', 'kitchen.financial'],
  guard: ['attendance.manage'],
  parent: ['student.view_own']
};

const LAST_NAMES = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Vũ', 'Đặng', 'Bùi', 'Đỗ', 'Hồ', 'Ngô', 'Dương', 'Lý', 'Đinh', 'Phan', 'Trịnh'];
const MALE_MID = ['Minh', 'Quốc', 'Đức', 'Gia', 'Nhật', 'Tuấn', 'Hữu', 'Anh', 'Thế', 'Văn', 'Hoàng', 'Đăng'];
const MALE_FIRST = ['Khôi', 'Khang', 'Bảo', 'An', 'Phúc', 'Lâm', 'Quân', 'Huy', 'Kiên', 'Nam', 'Long', 'Đạt', 'Thành', 'Dũng'];
const FEMALE_MID = ['Gia', 'Bảo', 'Thanh', 'Ngọc', 'Phương', 'Khánh', 'Minh', 'Thu', 'Hồng', 'Thị', 'Mai', 'Quỳnh'];
const FEMALE_FIRST = ['Hân', 'Ngọc', 'Linh', 'Châu', 'Mai', 'An', 'Vy', 'Thảo', 'Trang', 'Chi', 'Yến', 'Hà', 'Lan', 'Hương'];
const NICKNAMES = ['Bánh Mì', 'Sóc', 'Bơ', 'Rô', 'Đậu', 'Bắp', 'Kem', 'Gấu', 'Mít', 'Bông', 'Xoài', 'Táo', 'Na', 'Sữa'];
const BLOOD_TYPES = ['O+', 'A+', 'B+', 'AB+'];
const BANK_CODES = ['VCB', 'BIDV', 'TCB', 'MBB', 'ACB', 'CTG'];

const AGE_TEMPLATES = [
  { prefix: 'NT18', title: 'Nhà trẻ 18–24 tháng', ageGroup: '1-2', maxSize: 20, tuitionBase: 3600000, mealFee: 1150000, birthYear: 2025, w0: 10.2, h0: 80 },
  { prefix: 'NT24', title: 'Nhà trẻ 24–36 tháng', ageGroup: '2-3', maxSize: 22, tuitionBase: 3500000, mealFee: 1150000, birthYear: 2024, w0: 12.1, h0: 87 },
  { prefix: 'MGB3', title: 'Mẫu giáo bé 3–4 tuổi', ageGroup: '3-4', maxSize: 25, tuitionBase: 3200000, mealFee: 1100000, birthYear: 2023, w0: 14.2, h0: 95 },
  { prefix: 'MGN4', title: 'Mẫu giáo nhỡ 4–5 tuổi', ageGroup: '4-5', maxSize: 26, tuitionBase: 3200000, mealFee: 1100000, birthYear: 2022, w0: 16.3, h0: 102 },
  { prefix: 'MGL5', title: 'Mẫu giáo lớn 5–6 tuổi', ageGroup: '5-6', maxSize: 28, tuitionBase: 3300000, mealFee: 1100000, birthYear: 2021, w0: 18.5, h0: 109 }
];

const PRO_MODULES = [
  'classrooms', 'students', 'attendance', 'daily_care', 'pickups',
  'nutrition', 'timekeeping', 'accounts', 'hr', 'finance', 'reports', 'chat', 'feedback', 'notifications'
];
const STD_MODULES = [
  'classrooms', 'students', 'attendance', 'daily_care', 'nutrition',
  'accounts', 'hr', 'finance', 'reports', 'feedback', 'notifications'
];

/**
 * Danh sách 16 trường mầm non trải dài 24 tháng (2 năm), tổng cộng ~3.900 tài khoản User & ~3.680 Học sinh.
 */
const SCHOOL_SPECS_2Y = [
  {
    code: 'HANGHAI-NAM',
    name: 'Hàng Hải Việt Nam',
    suffix: 'hanghainam',
    shortTag: 'hh',
    plan: 'enterprise',
    isFlagship: true,
    enabledModules: [...ALL_ENABLED_MODULES],
    monthsActive: 24,
    classCount: 16,
    studentsPerClass: 22,
    graduatedAlumniCount: 36,
    address: 'Số 484 Lạch Tray, Quận Lê Chân, TP. Hải Phòng',
    representativeName: 'ThS. Đồng Văn Rồng',
    phone: '0867097423',
    campuses: [
      { code: 'CS-CHINH', name: 'Cơ sở chính', address: 'Số 484 Lạch Tray, Lê Chân, Hải Phòng', managerName: 'ThS. Đồng Văn Rồng' },
      { code: 'CS2-LECHAN', name: 'Cơ sở 2 - Lê Chân', address: 'Số 128 Tô Hiệu, Lê Chân, Hải Phòng', managerName: 'ThS. Vũ Thu Trang' },
      { code: 'CS3-HONGBANG', name: 'Cơ sở 3 - Hồng Bàng', address: 'KĐT Vinhomes Imperia, Hồng Bàng, Hải Phòng', managerName: 'ThS. Hoàng Quốc Bảo' }
    ]
  },
  {
    code: 'HOANANG-A',
    name: 'Trường Mầm non Hoa Nắng',
    suffix: 'hoanang',
    shortTag: 'hn',
    plan: 'enterprise',
    isFlagship: true,
    useBareLoginAliases: true,
    enabledModules: [...ALL_ENABLED_MODULES],
    monthsActive: 24,
    classCount: 12,
    studentsPerClass: 22,
    graduatedAlumniCount: 28,
    address: 'Số 68 Trần Thái Tông, Quận Cầu Giấy, Hà Nội',
    representativeName: 'ThS. Trương Đình Hoàng',
    phone: '02438889999',
    campuses: [
      { code: 'CS-CHINH', name: 'Cơ sở chính', address: 'Số 68 Trần Thái Tông, Cầu Giấy, Hà Nội', managerName: 'ThS. Trương Đình Hoàng' },
      { code: 'PH-MYDINH', name: 'Cơ sở 2 - Mỹ Đình', address: 'KĐT Mỹ Đình 1, Nam Từ Liêm, Hà Nội', managerName: 'ThS. Nguyễn Thu Hà' }
    ]
  },
  { code: 'SAOMAI', name: 'Trường Mầm non Sao Mai', suffix: 'saomai', shortTag: 'sm', plan: 'professional', enabledModules: PRO_MODULES, monthsActive: 22, classCount: 11, studentsPerClass: 21, graduatedAlumniCount: 20, address: '125 Nguyễn Thị Định, Thanh Xuân, Hà Nội' },
  { code: 'ANHDUONG-SG', name: 'Trường Mầm non Ánh Dương Sài Gòn', suffix: 'anhduongsg', shortTag: 'ad', plan: 'enterprise', enabledModules: [...ALL_ENABLED_MODULES], monthsActive: 21, classCount: 12, studentsPerClass: 22, graduatedAlumniCount: 24, address: '88 Nguyễn Thị Thập, Quận 7, TP.HCM' },
  { code: 'HUONGDUONG-DN', name: 'Trường Mầm non Hướng Dương Sông Hàn', suffix: 'huongduongdn', shortTag: 'hd', plan: 'professional', enabledModules: PRO_MODULES, monthsActive: 19, classCount: 10, studentsPerClass: 21, graduatedAlumniCount: 18, address: '56 Nguyễn Văn Linh, Hải Châu, Đà Nẵng' },
  { code: 'BINHMINH', name: 'Trường Mầm non Bình Minh Xanh', suffix: 'binhminh', shortTag: 'bm', plan: 'standard', enabledModules: STD_MODULES, monthsActive: 18, classCount: 10, studentsPerClass: 21, graduatedAlumniCount: 16, address: '42 Nguyễn Văn Cừ, Long Biên, Hà Nội' },
  { code: 'HOAHONG-HP', name: 'Trường Mầm non Hoa Hồng Đất Cảng', suffix: 'hoahonghp', shortTag: 'hp', plan: 'professional', enabledModules: PRO_MODULES, monthsActive: 16, classCount: 10, studentsPerClass: 21, graduatedAlumniCount: 15, address: '19 Lê Hồng Phong, Ngô Quyền, Hải Phòng' },
  { code: 'TREXANH-BN', name: 'Trường Mầm non Tre Xanh Kinh Bắc', suffix: 'trexanhbn', shortTag: 'tx', plan: 'professional', enabledModules: PRO_MODULES, monthsActive: 15, classCount: 10, studentsPerClass: 20, graduatedAlumniCount: 14, address: 'Đường Lý Thái Tổ, TP. Bắc Ninh, Bắc Ninh' },
  { code: 'NGOCVIET-QN', name: 'Trường Mầm non Ngọc Việt Hạ Long', suffix: 'ngocvietqn', shortTag: 'nv', plan: 'standard', enabledModules: STD_MODULES, monthsActive: 13, classCount: 9, studentsPerClass: 21, graduatedAlumniCount: 12, address: 'Phường Hồng Hải, TP. Hạ Long, Quảng Ninh' },
  { code: 'THIENNGA-CT', name: 'Trường Mầm non Thiên Nga Tây Đô', suffix: 'thienngact', shortTag: 'tn', plan: 'professional', enabledModules: PRO_MODULES, monthsActive: 12, classCount: 9, studentsPerClass: 21, graduatedAlumniCount: 10, address: 'Đường 30/4, Quận Ninh Kiều, Cần Thơ' },
  { code: 'HOAMI-BD', name: 'Trường Mầm non Họa Mi Bình Dương', suffix: 'hoamibd', shortTag: 'hm', plan: 'standard', enabledModules: STD_MODULES, monthsActive: 10, classCount: 9, studentsPerClass: 20, graduatedAlumniCount: 0, address: 'Đại lộ Bình Dương, TP. Thủ Dầu Một, Bình Dương' },
  { code: 'PHUONGDONG-HN', name: 'Trường Mầm non Phương Đông Thăng Long', suffix: 'phuongdong', shortTag: 'pd', plan: 'enterprise', enabledModules: [...ALL_ENABLED_MODULES], monthsActive: 8, classCount: 10, studentsPerClass: 21, graduatedAlumniCount: 0, address: 'KĐT Tây Hồ Tây, Bắc Từ Liêm, Hà Nội' },
  { code: 'BANMAI-TH', name: 'Trường Mầm non Ban Mai Xứ Thanh', suffix: 'banmaith', shortTag: 'bt', plan: 'professional', enabledModules: PRO_MODULES, monthsActive: 6, classCount: 9, studentsPerClass: 20, graduatedAlumniCount: 0, address: 'Đại lộ Lê Lợi, TP. Thanh Hóa, Thanh Hóa' },
  { code: 'NGOISAO-NT', name: 'Trường Mầm non Ngôi Sao Biển Nha Trang', suffix: 'ngoisao', shortTag: 'ns', plan: 'professional', enabledModules: PRO_MODULES, monthsActive: 5, classCount: 8, studentsPerClass: 20, graduatedAlumniCount: 0, address: 'Đường Trần Phú, TP. Nha Trang, Khánh Hòa' },
  { code: 'SONCA-NA', name: 'Trường Mầm non Sơn Ca Thành Vinh', suffix: 'soncana', shortTag: 'sc', plan: 'standard', enabledModules: STD_MODULES, monthsActive: 3, classCount: 8, studentsPerClass: 20, graduatedAlumniCount: 0, address: 'Đường Quang Trung, TP. Vinh, Nghệ An' },
  { code: 'TUOITHO', name: 'Trường Mầm non Tuổi Thơ Hạnh Phúc', suffix: 'tuoitho', shortTag: 'tt', plan: 'trial', enabledModules: STD_MODULES, monthsActive: 1, classCount: 7, studentsPerClass: 19, graduatedAlumniCount: 0, address: 'KĐT Văn Quán, Hà Đông, Hà Nội' }
];

const genPersonName = (seed, gender = 'female') => {
  const ln = LAST_NAMES[seed % LAST_NAMES.length];
  if (gender === 'female') {
    return `${ln} ${FEMALE_MID[(seed * 3) % FEMALE_MID.length]} ${FEMALE_FIRST[(seed * 7) % FEMALE_FIRST.length]}`;
  }
  return `${ln} ${MALE_MID[(seed * 5) % MALE_MID.length]} ${MALE_FIRST[(seed * 11) % MALE_FIRST.length]}`;
};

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

const isWeekdayYmd = (workDate) => {
  const [y, m, d] = workDate.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow >= 1 && dow <= 5;
};

const isNonSundayYmd = (workDate) => {
  const [y, m, d] = workDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() !== 0;
};

const getSchoolYearForDate = (workDate) => {
  const [y, m] = workDate.split('-').map(Number);
  return m >= 8 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
};

const getMondayOfWorkDate = (workDate) => {
  const [y, m, d] = workDate.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
  return addWorkDays(workDate, -(dow - 1));
};

const getIsoWeekNumber = (workDate) => {
  const [y, m, d] = workDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - weekday);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.ceil(((date - yearStart) / 86400000 + 1) / 7);
};

/**
 * Sinh trục thời gian 24 tháng (`M-23` -> `M0`) kèm số ngày công chuẩn (trừ Chủ nhật).
 */
const buildMonthsTimeline = (todayKey, count = 24) => {
  const [curY, curM] = todayKey.split('-').map(Number);
  const list = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const d = new Date(Date.UTC(curY, curM - 1 - offset, 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    let standardWorkDays = 0;
    const workDayKeys = [];
    const weekdayKeys = [];
    for (let day = 1; day <= daysInMonth; day += 1) {
      const ymd = `${y}-${pad2(m)}-${pad2(day)}`;
      if (isNonSundayYmd(ymd)) {
        standardWorkDays += 1;
        workDayKeys.push(ymd);
      }
      if (isWeekdayYmd(ymd)) weekdayKeys.push(ymd);
    }
    list.push({
      indexFromPast: count - 1 - offset,
      offset,
      year: y,
      month: m,
      daysInMonth,
      standardWorkDays,
      workDayKeys,
      weekdayKeys,
      ym: `${y}-${pad2(m)}`,
      period: `${pad2(m)}-${y}`,
      firstDayYmd: `${y}-${pad2(m)}-01`,
      tenthDayDate: new Date(`${y}-${pad2(m)}-10T09:00:00+07:00`),
      dueDate: new Date(`${y}-${pad2(m)}-25T17:00:00+07:00`)
    });
  }
  return list;
};

/**
 * Insert hàng loạt theo từng lô (`chunkSize = 2000`) giúp tránh nghẽn RAM và tối ưu tốc độ MongoDB.
 */
const bulkInsertChunks = async (Model, docs = [], chunkSize = 2000) => {
  if (!Array.isArray(docs) || docs.length === 0) return 0;
  let inserted = 0;
  for (let i = 0; i < docs.length; i += chunkSize) {
    const slice = docs.slice(i, i + chunkSize);
    await Model.insertMany(slice, { ordered: false });
    inserted += slice.length;
  }
  return inserted;
};

module.exports = {
  pad2,
  ALL_PERMISSIONS,
  ROLE_PERMISSION_NAMES,
  NICKNAMES,
  BLOOD_TYPES,
  BANK_CODES,
  AGE_TEMPLATES,
  SCHOOL_SPECS_2Y,
  genPersonName,
  toAsciiHolder,
  isWeekdayYmd,
  isNonSundayYmd,
  getSchoolYearForDate,
  getMondayOfWorkDate,
  getIsoWeekNumber,
  buildMonthsTimeline,
  bulkInsertChunks
};
