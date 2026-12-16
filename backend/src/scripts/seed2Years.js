'use strict';

/**
 * @fileoverview Kịch bản Khởi tạo Bộ Dữ liệu Vận hành Thực tế 2 Năm (24 Tháng) Quy mô Lớn (~3.800 – 4.000 Người dùng)
 * cho Nền tảng SaaS Đa Trường Mầm non Kindexa (`backend/src/scripts/seed2Years.js`).
 *
 * Cách chạy:
 *   npm --prefix backend run seed:2y
 *
 * Đặc tính nổi bật:
 * - BẢO TOÀN tài khoản `PlatformAdmin` (SuperAdmin nền tảng) đang có trên máy chủ để không làm đứt phiên đăng nhập `/multi-school`.
 * - Sinh 16 trường mầm non độc lập trải dài 24 tháng tăng trưởng (`M-23` -> `M0`), tổng cộng ~3.850+ tài khoản `User`
 *   (~480 nhân sự & quản lý + ~3.370 phụ huynh) và ~3.535 học sinh (đang học + khóa tốt nghiệp năm trước).
 * - Đưa trường **`HANGHAI-NAM` (Hàng Hải Việt Nam - 3 phân hiệu)** và **`HOANANG-A` (Trường Mầm non Hoa Nắng - 2 phân hiệu)**
 *   làm 2 trường trọng điểm có đủ 24 tháng Bảng lương, Chấm công 0.5/1.0 công, Hóa đơn Học phí, Phiếu thu, Sổ quỹ, Bếp & Tài sản.
 * - Giới hạn kích thước mỗi file <= 350 dòng theo Điều 2 `AGENTS.md`.
 */

require('../config/loadEnv');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const connectDB = require('../config/database');
const Tenant = require('../models/zone1_system/Tenant');
const User = require('../models/zone1_system/User');
const Permission = require('../models/zone1_system/Permission');
const PlatformAdmin = require('../models/zone1_system/PlatformAdmin');
const PlatformAuditLog = require('../models/zone1_system/PlatformAuditLog');
const SystemSetting = require('../models/zone1_system/SystemSetting');
const { DEFAULT_SCHOOL_TIMEZONE, getWorkDate, startOfWorkDate } = require('../utils/dateHelpers');
const { ensureDefaultSuperAdminAccount } = require('../services/defaultAdminBootstrapService');
const { ensureMultiTenantIndexes } = require('../services/multiTenantIndexService');
const { ALL_PERMISSIONS, SCHOOL_SPECS_2Y, buildMonthsTimeline } = require('./seed2Years/seedCatalogData');
const { seedSchoolCoreEntities } = require('./seed2Years/seedSchoolCore');
const { seedSchoolTimekeepingAndPayroll } = require('./seed2Years/seedTimekeepingAndPayroll');
const { seedSchoolFinance2Years } = require('./seed2Years/seedFinance2Years');
const { seedSchoolAttendanceAndKitchen } = require('./seed2Years/seedAttendanceAndKitchen');

const DEFAULT_DEMO_PASSWORD = process.env.DEMO_SEED_PASSWORD || '123456';

/**
 * Chụp nhanh Email, SĐT & mật khẩu các tài khoản thật đang có trên máy chủ trước khi làm mới dữ liệu 2 năm,
 * giúp quản trị viên vẫn đăng nhập được bằng đúng Email & mật khẩu cá nhân đã đặt trước đó.
 */
async function snapshotExistingRealAccounts() {
  const map = new Map();
  if (process.argv.includes('--reset-passwords')) return map;
  const tenants = await Tenant.find({}).select('_id code').lean().catch(() => []);
  if (!tenants.length) return map;
  const codeById = new Map(tenants.map((t) => [String(t._id), String(t.code).toUpperCase()]));
  const users = await User.find({ tenantId: { $in: tenants.map((t) => t._id) }, role: { $ne: 'parent' } })
    .select('tenantId username passwordHash profile.email profile.phone profile.fullName handoverSlip.passwordChangedByUser')
    .lean()
    .catch(() => []);
  for (const u of users) {
    const code = codeById.get(String(u.tenantId));
    if (!code || !u.username) continue;
    const hasCustomEmail = u.profile?.email && !u.profile.email.endsWith('.edu.vn');
    const keepPass = Boolean(!u.handoverSlip?.issueType || u.handoverSlip?.passwordChangedByUser);
    map.set(`${code}:${u.username.toLowerCase()}`, {
      email: hasCustomEmail ? String(u.profile.email).trim().toLowerCase() : '',
      phone: u.profile?.phone || '',
      fullName: u.profile?.fullName || '',
      passwordHash: keepPass ? u.passwordHash : ''
    });
  }
  return map;
}
/**
 * Xóa sạch dữ liệu vận hành trường cũ nhưng GIỮ NGUYÊN bảng `PlatformAdmin` (SuperAdmin nền tảng)
 * để quản trị viên đang đăng nhập trên `/multi-school` không bị văng phiên hoặc mất cấu hình 2FA.
 */
async function wipeOperationalCollectionsPreservingSuperAdmin(db) {
  const preserveSet = new Set([PlatformAdmin.collection.collectionName]);
  const collections = await db.collections();
  const targets = collections.filter(
    (col) => !col.collectionName.startsWith('system.') && !preserveSet.has(col.collectionName)
  );
  await Promise.all(targets.map((col) => col.deleteMany({})));
  console.log(`🧹 Đã làm sạch ${targets.length} bảng nghiệp vụ (bảo toàn tài khoản SuperAdmin nền tảng).`);
}

async function seedPermissionsCatalog() {
  await Permission.bulkWrite(
    ALL_PERMISSIONS.map((perm) => ({
      updateOne: { filter: { name: perm.name }, update: { $set: perm }, upsert: true }
    }))
  );
  const docs = await Permission.find({}).select('_id name').lean();
  return Object.fromEntries(docs.map((d) => [d.name, d._id]));
}

async function runSeed2Years({ skipConnect = false } = {}) {
  const startedAt = Date.now();
  const conn = skipConnect ? mongoose.connection : await connectDB();

  const preservedAccounts = await snapshotExistingRealAccounts();
  await wipeOperationalCollectionsPreservingSuperAdmin(conn.db);
  await ensureMultiTenantIndexes(conn.db);

  const existingSuperAdmins = await PlatformAdmin.countDocuments({});
  if (existingSuperAdmins === 0) {
    await ensureDefaultSuperAdminAccount('admin', DEFAULT_DEMO_PASSWORD);
  }
  const superAdminDoc = await PlatformAdmin.findOne({}).sort({ createdAt: 1 }).lean();

  await SystemSetting.findOneAndUpdate(
    { key: 'GLOBAL_CONFIG' },
    {
      $setOnInsert: {
        key: 'GLOBAL_CONFIG',
        branding: {
          systemName: 'Nền tảng Quản lý Mầm non Kindexa',
          supportEmail: 'support@kindexa.edu.vn',
          supportHotline: '1900 6868'
        },
        security: { antiBotShieldEnabled: true, accessTokenMinutes: 480 }
      }
    },
    { upsert: true }
  );

  const passwordHash = await bcrypt.hash(DEFAULT_DEMO_PASSWORD, 10);
  const permMap = await seedPermissionsCatalog();
  const todayKey = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
  const months24 = buildMonthsTimeline(todayKey, 24);

  console.log(
    `🌱 Bắt đầu khởi tạo dữ liệu 2 NĂM (${months24[0].period} -> ${months24.at(-1).period}) cho ${SCHOOL_SPECS_2Y.length} trường mầm non...`
  );

  const totals = {
    schools: 0,
    users: 0,
    staffUsers: 0,
    parentUsers: 0,
    employees: 0,
    classrooms: 0,
    students: 0,
    staffAttendances: 0,
    payrolls: 0,
    invoices: 0,
    payments: 0,
    studentAttendances: 0
  };
  const auditEntries = [];

  for (let i = 0; i < SCHOOL_SPECS_2Y.length; i += 1) {
    const spec = SCHOOL_SPECS_2Y[i];
    const activeMonths = months24.slice(-spec.monthsActive);

    const core = await seedSchoolCoreEntities({
      spec,
      schoolIdx: i,
      passwordHash,
      plainPassword: DEFAULT_DEMO_PASSWORD,
      permMap,
      todayKey,
      activeMonths,
      preservedAccounts
    });

    const [tkStats, finStats, kitStats] = await Promise.all([
      seedSchoolTimekeepingAndPayroll({ spec, core, todayKey, activeMonths }),
      seedSchoolFinance2Years({ spec, core, activeMonths }),
      seedSchoolAttendanceAndKitchen({ spec, core, todayKey, activeMonths })
    ]);

    const schoolUsers = core.staffUserDocs.length + core.parentUserDocs.length;
    totals.schools += 1;
    totals.users += schoolUsers;
    totals.staffUsers += core.staffUserDocs.length;
    totals.parentUsers += core.parentUserDocs.length;
    totals.employees += core.employeeDocs.length;
    totals.classrooms += core.classMetas.length;
    totals.students += core.studentDocs.length;
    totals.staffAttendances += tkStats.attendanceCount;
    totals.payrolls += tkStats.payrollCount;
    totals.invoices += finStats.invoiceCount;
    totals.payments += finStats.paymentCount;
    totals.studentAttendances += kitStats.studentAttCount;

    if (superAdminDoc) {
      const joinedAt = startOfWorkDate(activeMonths[0].firstDayYmd);
      auditEntries.push({
        actorId: superAdminDoc._id,
        actorUsername: superAdminDoc.username || 'admin',
        action: 'CREATE_SCHOOL_WITH_ADMIN',
        targetType: 'tenant',
        targetId: String(core.tenant._id),
        details: {
          code: spec.code,
          name: spec.name,
          summary: `Cấp phép ${spec.name} (${spec.code}) - ${spec.monthsActive} tháng vận hành`
        },
        occurredAt: joinedAt,
        createdAt: joinedAt
      });
    }

    console.log(
      `   ✓ [${i + 1}/${SCHOOL_SPECS_2Y.length}] ${spec.code.padEnd(14)} | ${String(spec.monthsActive).padStart(2)} tháng | ${String(core.classMetas.length).padStart(2)} lớp | ${String(core.studentDocs.length).padStart(3)} HS | ${String(schoolUsers).padStart(3)} người dùng`
    );
  }

  if (auditEntries.length > 0) {
    await PlatformAuditLog.insertMany(auditEntries, { ordered: false }).catch(() => {});
  }

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log('\n================================================================================');
  console.log(`🎉 HOÀN TẤT KHỞI TẠO DỮ LIỆU VẬN HÀNH 2 NĂM (24 THÁNG) TRONG ${elapsedSec} GIÂY!`);
  console.log('================================================================================');
  console.log(`📊 Tổng Trường học      : ${totals.schools} trường (${months24[0].period} -> ${months24.at(-1).period})`);
  console.log(`👥 TỔNG NGƯỜI DÙNG (User): ${totals.users.toLocaleString('vi-VN')} tài khoản (${totals.staffUsers} Nhân sự/Quản lý + ${totals.parentUsers.toLocaleString('vi-VN')} Phụ huynh)`);
  console.log(`👶 Tổng Học sinh        : ${totals.students.toLocaleString('vi-VN')} hồ sơ trên ${totals.classrooms} lớp học`);
  console.log(`🕒 Bản ghi Chấm công NS : ${totals.staffAttendances.toLocaleString('vi-VN')} lượt · Phiếu lương: ${totals.payrolls.toLocaleString('vi-VN')}`);
  console.log(`💳 Hóa đơn Học phí 2 năm: ${totals.invoices.toLocaleString('vi-VN')} hóa đơn · Phiếu thu: ${totals.payments.toLocaleString('vi-VN')}`);
  console.log(`🔑 Mật khẩu mẫu dùng chung cho tài khoản trường: ${DEFAULT_DEMO_PASSWORD}`);
  console.log('--------------------------------------------------------------------------------');
  console.log('🏫 1. HÀNG HẢI VIỆT NAM (Mã trường: HANGHAI-NAM | 3 phân hiệu | 24 tháng):');
  console.log('   • Admin trường (miễn công): admin_hanghainam | Hiệu trưởng: principal_hh');
  console.log('   • Trưởng Nhân sự (HR)     : dophuongthao     | Kế toán    : ketoan_hh');
  console.log('   • Tổng phụ trách          : tpt_hh           | Bếp trưởng : bep_hh | Bảo vệ: baove_hh');
  console.log('   • Giáo viên chính / phụ   : gv_hh_01 .. gv_hh_16 / gvp_hh_01 .. gvp_hh_16');
  console.log('   • Phụ huynh               : ph_hh_001 ..');
  console.log('🏫 2. TRƯỜNG MẦM NON HOA NẮNG (Mã trường: HOANANG-A | 2 phân hiệu | 24 tháng):');
  console.log('   • Tài khoản nhanh: admin, principal, hr, accountant, teacher, giaovienphu, chef, guard, parent');
  console.log('================================================================================\n');

  return totals;
}

if (require.main === module) {
  runSeed2Years()
    .catch((err) => {
      console.error('❌ Lỗi khi chạy seed 2 năm:', err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await mongoose.disconnect();
    });
}

module.exports = { runSeed2Years };
