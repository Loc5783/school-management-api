'use strict';

/**
 * @fileoverview [P1-12] Kịch bản Quét Chỉ Đọc (Read-Only Audit) toàn bộ bản ghi đang lưu dữ liệu nhập sai quy chuẩn:
 * - Số điện thoại 11–12 chữ số hoặc sai đầu số di động/cố định Việt Nam.
 * - Họ tên người quá ngắn (1 từ / 1 ký tự như "H"), vô nghĩa ("HIHI", "TEST") hoặc viết sai kẹt CapsLock ("ĐỘ Phùng").
 * - Địa chỉ quá ngắn hoặc vô nghĩa ("adada", "Nhìn đâ").
 *
 * Kịch bản này KHÔNG tự ý sửa dữ liệu trên DB — chỉ xuất danh sách chi tiết ra JSON để Quản trị duyệt & chỉnh sửa.
 *
 * Cách chạy:
 *   node backend/src/scripts/auditInvalidContactAndNameRecords.js --out "<path>/p1_12_invalid_records_audit.json"
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const Tenant = require('../models/zone1_system/Tenant');
const User = require('../models/zone1_system/User');
const Employee = require('../models/zone2_hr/Employee');
const Student = require('../models/zone3_school/Student');
const {
  validateVietnamesePersonName,
  validateVietnamesePhoneStrict,
  validateVietnameseAddress
} = require('../utils/vietnamInputValidators');

function parseOutPath() {
  const idx = process.argv.indexOf('--out');
  if (idx !== -1 && process.argv[idx + 1]) {
    return path.resolve(process.argv[idx + 1]);
  }
  return path.resolve(process.cwd(), 'p1_12_invalid_records_audit.json');
}

async function runAudit() {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/school_management';
  await mongoose.connect(uri);

  const [tenants, users, employees, students] = await Promise.all([
    Tenant.find({}).select('_id code name contactPhone address representativeName campuses status').lean(),
    User.find({}).select('_id tenantId username role status profile').lean(),
    Employee.find({}).select('_id tenantId employeeCode fullName phone address status').lean(),
    Student.find({}).select('_id tenantId studentCode fullName address parents status className').lean()
  ]);

  const tenantMap = new Map(tenants.map((t) => [String(t._id), { code: t.code, name: t.name }]));
  const findings = {
    tenants: [],
    users: [],
    employees: [],
    students: []
  };

  for (const t of tenants) {
    const issues = [];
    if (t.contactPhone) {
      const pc = validateVietnamesePhoneStrict(t.contactPhone, {
        allowLandlineOrHotline: true,
        fieldLabel: 'contactPhone'
      });
      if (!pc.valid) issues.push({ field: 'contactPhone', value: t.contactPhone, issue: pc.message });
    }
    if (t.address) {
      const ac = validateVietnameseAddress(t.address, { fieldLabel: 'address', maxLength: 300 });
      if (!ac.valid) issues.push({ field: 'address', value: t.address, issue: ac.message });
    }
    if (t.representativeName) {
      const nc = validateVietnamesePersonName(t.representativeName, { fieldLabel: 'representativeName' });
      if (!nc.valid) {
        issues.push({ field: 'representativeName', value: t.representativeName, issue: nc.message });
      } else if (nc.hadScreamingWord) {
        issues.push({
          field: 'representativeName',
          value: t.representativeName,
          issue: 'Viết IN HOA lệch chuẩn chữ cái đầu',
          suggestedNormalized: nc.normalized
        });
      }
    }
    if (Array.isArray(t.campuses)) {
      t.campuses.forEach((c, cIdx) => {
        if (c?.phone) {
          const cpc = validateVietnamesePhoneStrict(c.phone, {
            allowLandlineOrHotline: true,
            fieldLabel: `campuses[${cIdx}].phone`
          });
          if (!cpc.valid) issues.push({ field: `campuses[${cIdx}].phone`, value: c.phone, issue: cpc.message });
        }
        if (c?.address) {
          const cac = validateVietnameseAddress(c.address, { fieldLabel: `campuses[${cIdx}].address`, maxLength: 300 });
          if (!cac.valid) issues.push({ field: `campuses[${cIdx}].address`, value: c.address, issue: cac.message });
        }
        if (c?.managerName) {
          const cmc = validateVietnamesePersonName(c.managerName, { fieldLabel: `campuses[${cIdx}].managerName` });
          if (!cmc.valid) issues.push({ field: `campuses[${cIdx}].managerName`, value: c.managerName, issue: cmc.message });
        }
      });
    }
    if (issues.length > 0) {
      findings.tenants.push({
        tenantId: String(t._id),
        code: t.code,
        name: t.name,
        status: t.status,
        issues
      });
    }
  }

  for (const u of users) {
    const issues = [];
    const fn = u.profile?.fullName || '';
    const ph = u.profile?.phone || '';
    const ad = u.profile?.address || '';
    const nc = validateVietnamesePersonName(fn, { fieldLabel: 'profile.fullName' });
    if (!nc.valid) {
      issues.push({ field: 'profile.fullName', value: fn, issue: nc.message });
    } else if (nc.hadScreamingWord) {
      issues.push({
        field: 'profile.fullName',
        value: fn,
        issue: 'Viết IN HOA lệch chuẩn chữ cái đầu',
        suggestedNormalized: nc.normalized
      });
    }
    if (ph) {
      const pc = validateVietnamesePhoneStrict(ph, { fieldLabel: 'profile.phone' });
      if (!pc.valid) issues.push({ field: 'profile.phone', value: ph, issue: pc.message });
    }
    if (ad) {
      const ac = validateVietnameseAddress(ad, { fieldLabel: 'profile.address' });
      if (!ac.valid) issues.push({ field: 'profile.address', value: ad, issue: ac.message });
    }
    if (issues.length > 0) {
      const tInfo = tenantMap.get(String(u.tenantId || '')) || {};
      findings.users.push({
        userId: String(u._id),
        schoolCode: tInfo.code || null,
        username: u.username,
        role: u.role,
        status: u.status,
        issues
      });
    }
  }

  for (const e of employees) {
    const issues = [];
    const nc = validateVietnamesePersonName(e.fullName || '', { fieldLabel: 'fullName' });
    if (!nc.valid) {
      issues.push({ field: 'fullName', value: e.fullName || '', issue: nc.message });
    } else if (nc.hadScreamingWord) {
      issues.push({
        field: 'fullName',
        value: e.fullName,
        issue: 'Viết IN HOA lệch chuẩn chữ cái đầu',
        suggestedNormalized: nc.normalized
      });
    }
    if (e.phone) {
      const pc = validateVietnamesePhoneStrict(e.phone, { fieldLabel: 'phone' });
      if (!pc.valid) issues.push({ field: 'phone', value: e.phone, issue: pc.message });
    }
    if (e.address) {
      const ac = validateVietnameseAddress(e.address, { fieldLabel: 'address' });
      if (!ac.valid) issues.push({ field: 'address', value: e.address, issue: ac.message });
    }
    if (issues.length > 0) {
      const tInfo = tenantMap.get(String(e.tenantId || '')) || {};
      findings.employees.push({
        employeeId: String(e._id),
        schoolCode: tInfo.code || null,
        employeeCode: e.employeeCode,
        fullName: e.fullName,
        status: e.status,
        issues
      });
    }
  }

  for (const s of students) {
    const issues = [];
    const nc = validateVietnamesePersonName(s.fullName || '', { fieldLabel: 'fullName' });
    if (!nc.valid) {
      issues.push({ field: 'fullName', value: s.fullName || '', issue: nc.message });
    } else if (nc.hadScreamingWord) {
      issues.push({
        field: 'fullName',
        value: s.fullName,
        issue: 'Viết IN HOA lệch chuẩn chữ cái đầu',
        suggestedNormalized: nc.normalized
      });
    }
    if (s.address) {
      const ac = validateVietnameseAddress(s.address, { fieldLabel: 'address' });
      if (!ac.valid) issues.push({ field: 'address', value: s.address, issue: ac.message });
    }
    if (Array.isArray(s.parents)) {
      s.parents.forEach((p, idx) => {
        if (p?.fullName) {
          const pnc = validateVietnamesePersonName(p.fullName, { fieldLabel: `parents[${idx}].fullName` });
          if (!pnc.valid) {
            issues.push({ field: `parents[${idx}].fullName`, value: p.fullName, issue: pnc.message });
          } else if (pnc.hadScreamingWord) {
            issues.push({
              field: `parents[${idx}].fullName`,
              value: p.fullName,
              issue: 'Viết IN HOA lệch chuẩn chữ cái đầu',
              suggestedNormalized: pnc.normalized
            });
          }
        }
        if (p?.phone) {
          const ppc = validateVietnamesePhoneStrict(p.phone, { fieldLabel: `parents[${idx}].phone` });
          if (!ppc.valid) {
            issues.push({ field: `parents[${idx}].phone`, value: p.phone, issue: ppc.message });
          }
        }
      });
    }
    if (issues.length > 0) {
      const tInfo = tenantMap.get(String(s.tenantId || '')) || {};
      findings.students.push({
        studentId: String(s._id),
        schoolCode: tInfo.code || null,
        studentCode: s.studentCode,
        fullName: s.fullName,
        className: s.className || '',
        issues
      });
    }
  }

  const report = {
    generatedAt: new Date().toISOString(),
    mode: 'READ_ONLY_AUDIT',
    summary: {
      scannedTenants: tenants.length,
      flaggedTenants: findings.tenants.length,
      scannedUsers: users.length,
      flaggedUsers: findings.users.length,
      scannedEmployees: employees.length,
      flaggedEmployees: findings.employees.length,
      scannedStudents: students.length,
      flaggedStudents: findings.students.length
    },
    findings
  };

  const outPath = parseOutPath();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
  // eslint-disable-next-line no-console
  console.log('[P1-12 Audit Summary]', JSON.stringify(report.summary, null, 2));
  await mongoose.disconnect();
}

runAudit().catch(async (err) => {
  // eslint-disable-next-line no-console
  console.error('[P1-12 Audit Failed]', err);
  try {
    await mongoose.disconnect();
  } catch {}
  process.exit(1);
});
