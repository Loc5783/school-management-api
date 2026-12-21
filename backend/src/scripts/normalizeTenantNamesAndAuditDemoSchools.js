'use strict';

/**
 * @fileoverview [P3-12] Script kiểm toán & chuẩn hóa Tên trường học + rà soát Trường dữ liệu thử (Demo/QA).
 *
 * Chế độ mặc định: `--dry-run` (CHỈ ĐỌC — tuyệt đối không ghi đè dữ liệu khi chưa có phê duyệt).
 * Chỉ khi người vận hành đã sao lưu DB và truyền tường minh:
 *   `--apply --confirm=I_HAVE_BACKED_UP` (kèm tùy chọn `--mark-demo-codes=CODE1,CODE2`)
 * script mới cập nhật `Tenant.name` và `Tenant.isDemoTenant`.
 */

const fs = require('fs');
const path = require('path');
require('../config/loadEnv');
const mongoose = require('mongoose');
const Tenant = require('../models/zone1_system/Tenant');
const Student = require('../models/zone3_school/Student');
const User = require('../models/zone1_system/User');
const {
  buildSchoolDuplicateKey,
  normalizeVietnameseSchoolName,
  buildSchoolDisambiguationMap
} = require('../utils/tenantNameNormalizer');

const DEMO_HINT_REGEX = /\b(demo|test|qa|uat|sandbox|thử nghiệm|dữ liệu mẫu|nháp|hihi|adada)\b/iu;

function parseArgs(argv = process.argv.slice(2)) {
  const opts = {
    apply: false,
    confirm: '',
    markDemoCodes: [],
    outPath: ''
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') opts.apply = true;
    else if (arg === '--dry-run') opts.apply = false;
    else if (arg.startsWith('--confirm=')) opts.confirm = arg.slice('--confirm='.length);
    else if (arg.startsWith('--mark-demo-codes=')) {
      opts.markDemoCodes = arg
        .slice('--mark-demo-codes='.length)
        .split(',')
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean);
    } else if (arg === '--out' && argv[i + 1]) {
      opts.outPath = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--out=')) {
      opts.outPath = arg.slice('--out='.length);
    }
  }
  return opts;
}

async function run() {
  const opts = parseArgs();
  const isApply = opts.apply && opts.confirm === 'I_HAVE_BACKED_UP';
  if (opts.apply && !isApply) {
    throw new Error('Để chạy --apply bắt buộc kèm --confirm=I_HAVE_BACKED_UP sau khi đã sao lưu MongoDB.');
  }

  const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/school_management';
  await mongoose.connect(mongoUri);

  try {
    const [tenants, studentCounts, userCounts] = await Promise.all([
      Tenant.find({}).sort({ createdAt: 1 }).lean(),
      Student.aggregate([
        { $match: { tenantId: { $ne: null }, status: { $in: ['enrolled', 'temporarily_absent'] } } },
        { $group: { _id: '$tenantId', count: { $sum: 1 } } }
      ]),
      User.aggregate([
        { $match: { tenantId: { $ne: null }, status: 'active' } },
        { $group: { _id: '$tenantId', count: { $sum: 1 } } }
      ])
    ]);

    const stuMap = new Map(studentCounts.map((s) => [String(s._id), s.count]));
    const usrMap = new Map(userCounts.map((u) => [String(u._id), u.count]));
    const disambigMap = buildSchoolDisambiguationMap(tenants);

    const nameNormalizationChanges = [];
    const duplicateNameGroups = new Map();
    const candidateDemoTenants = [];
    const allTenantsSummary = [];

    for (const t of tenants) {
      const tid = String(t._id);
      const currentName = String(t.name || '').trim();
      const proposedName = normalizeVietnameseSchoolName(currentName);
      const enrolledStudents = stuMap.get(tid) || 0;
      const activeUsers = usrMap.get(tid) || 0;
      const disambig = disambigMap.get(tid) || { hasDuplicateName: false, duplicateKey: '', displayName: currentName };

      if (proposedName && proposedName !== currentName) {
        nameNormalizationChanges.push({
          tenantId: tid,
          code: t.code,
          beforeName: currentName,
          afterName: proposedName
        });
      }

      if (disambig.hasDuplicateName) {
        const list = duplicateNameGroups.get(disambig.duplicateKey) || [];
        list.push({
          tenantId: tid,
          code: t.code,
          name: currentName,
          address: t.address || t.campuses?.[0]?.address || '',
          displayNameAfterFix: disambig.displayName,
          enrolledStudents,
          activeUsers,
          status: t.status,
          subscriptionPlan: t.subscriptionPlan || 'professional',
          licenseExpiresAt: t.licenseExpiresAt || null
        });
        duplicateNameGroups.set(disambig.duplicateKey, list);
      }

      const demoReasons = [];
      if (t.isDemoTenant) demoReasons.push('Đang gắn cờ isDemoTenant=true');
      if (DEMO_HINT_REGEX.test(`${t.code} ${currentName} ${t.address || ''} ${t.representativeName || ''} ${t.contactEmail || ''}`)) {
        demoReasons.push('Tên/mã/địa chỉ/đại diện chứa từ khóa thử nghiệm (demo/test/hihi/adada)');
      }
      if (enrolledStudents === 0) {
        demoReasons.push('Chưa có học sinh đang theo học (0 HS)');
      }
      if (disambig.hasDuplicateName) {
        demoReasons.push(`Trùng tên nhóm "${disambig.duplicateKey}"`);
      }

      const rowSummary = {
        tenantId: tid,
        code: t.code,
        name: currentName,
        proposedName,
        address: t.address || t.campuses?.[0]?.address || '',
        representativeName: t.representativeName || '',
        subscriptionPlan: t.subscriptionPlan || 'professional',
        status: t.status,
        isDemoTenant: Boolean(t.isDemoTenant),
        enrolledStudents,
        activeUsers,
        createdAt: t.createdAt,
        licenseExpiresAt: t.licenseExpiresAt || null,
        demoCandidateReasons: demoReasons
      };
      allTenantsSummary.push(rowSummary);

      if (demoReasons.length > 0) {
        candidateDemoTenants.push(rowSummary);
      }
    }

    let appliedNameUpdates = 0;
    let appliedDemoMarks = 0;
    if (isApply) {
      for (const ch of nameNormalizationChanges) {
        await Tenant.updateOne({ _id: ch.tenantId }, { $set: { name: ch.afterName } });
        appliedNameUpdates += 1;
      }
      if (opts.markDemoCodes.length > 0) {
        const res = await Tenant.updateMany(
          { code: { $in: opts.markDemoCodes } },
          { $set: { isDemoTenant: true } }
        );
        appliedDemoMarks = res.modifiedCount || 0;
      }
    }

    const report = {
      generatedAt: new Date().toISOString(),
      mode: isApply ? 'APPLY' : 'DRY_RUN_READ_ONLY',
      mutationsPerformed: appliedNameUpdates + appliedDemoMarks,
      totalTenants: tenants.length,
      nameNormalizationChanges,
      duplicateSchoolGroups: Object.fromEntries(duplicateNameGroups.entries()),
      candidateDemoTenants,
      allTenantsSummary
    };

    if (opts.outPath) {
      const resolved = path.resolve(opts.outPath);
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      fs.writeFileSync(resolved, JSON.stringify(report, null, 2), 'utf8');
    }

    console.log(JSON.stringify({
      mode: report.mode,
      mutationsPerformed: report.mutationsPerformed,
      totalTenants: report.totalTenants,
      nameNormalizationChanges: report.nameNormalizationChanges,
      duplicateSchoolGroups: report.duplicateSchoolGroups,
      candidateDemoCount: report.candidateDemoTenants.length
    }, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  run().catch((err) => {
    console.error('[P3-12 Audit Error]:', err.message);
    process.exit(1);
  });
}

module.exports = { run };
