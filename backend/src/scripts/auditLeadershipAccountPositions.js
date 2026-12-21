'use strict';

/**
 * @fileoverview [P1-3] Script rà soát (dry-run mặc định) các tài khoản Lãnh đạo (`role: 'principal'`)
 * có sự lệch nhau giữa tên tài khoản/họ tên ("Hiệu trưởng") và chức danh bổ nhiệm (`position: 'vice_principal'`),
 * hoặc lệch giữa `User.employeeInfo.position` và `Employee.position`.
 *
 * Cách dùng:
 * - Chạy thử (mặc định, KHÔNG ghi DB):
 *   `node backend/src/scripts/auditLeadershipAccountPositions.js --dry-run`
 * - Áp dụng cho 1 tài khoản cụ thể sau khi quản trị viên xác nhận:
 *   `node backend/src/scripts/auditLeadershipAccountPositions.js --apply --username=hieutruong_fpt --position=principal`
 */

const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
const mongoose = require('mongoose');
const User = require('../models/zone1_system/User');
const Employee = require('../models/zone2_hr/Employee');
const Tenant = require('../models/zone1_system/Tenant');

const VALID_LEADERSHIP_POSITIONS = new Set(['principal', 'vice_principal']);

/**
 * Phân tích tham số dòng lệnh.
 * @param {string[]} argv
 * @returns {{ apply: boolean, username: string, position: string, outPath: string }}
 */
function parseCliArgs(argv) {
  const apply = argv.includes('--apply');
  const userArg = argv.find((a) => a.startsWith('--username='));
  const posArg = argv.find((a) => a.startsWith('--position='));
  const outArg = argv.find((a) => a.startsWith('--out='));
  return {
    apply,
    username: userArg ? userArg.split('=')[1].trim().toLowerCase() : '',
    position: posArg ? posArg.split('=')[1].trim() : '',
    outPath: outArg ? outArg.split('=')[1].trim() : ''
  };
}

/**
 * Phát hiện dấu hiệu nghi vấn gán nhầm chức danh Phó Hiệu trưởng cho tài khoản Hiệu trưởng.
 * @param {object} row
 * @returns {string[]}
 */
function detectDiscrepancyFlags(row) {
  const flags = [];
  const uName = String(row.username || '').toLowerCase();
  const full = String(row.fullName || '').toLowerCase();
  const looksLikePrincipalName =
    (uName.includes('hieutruong') && !uName.includes('pho')) ||
    (full.includes('hiệu trưởng') && !full.includes('phó'));

  if (looksLikePrincipalName && row.effectivePosition === 'vice_principal') {
    flags.push('NAME_SAYS_PRINCIPAL_BUT_POSITION_IS_VICE_PRINCIPAL');
  }
  if (row.userPosition && row.employeePosition && row.userPosition !== row.employeePosition) {
    flags.push('USER_AND_EMPLOYEE_POSITION_MISMATCH');
  }
  if (row.effectivePosition === 'principal' && row.campusScope === 'campus') {
    flags.push('PRINCIPAL_LOCKED_TO_SINGLE_CAMPUS_SCOPE');
  }
  return flags;
}

async function main() {
  const { apply, username, position, outPath } = parseCliArgs(process.argv.slice(2));
  const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/school_management';
  await mongoose.connect(mongoUri);

  try {
    const users = await User.find({ role: 'principal' })
      .select('username role status campusScope profile employeeInfo tenantId createdAt lastLogin')
      .sort({ tenantId: 1, username: 1 })
      .lean();

    const tenantIds = [...new Set(users.map((u) => String(u.tenantId)).filter(Boolean))];
    const [tenants, employees] = await Promise.all([
      Tenant.find({ _id: { $in: tenantIds } }).select('name code campuses').lean(),
      Employee.find({ userId: { $in: users.map((u) => u._id) } })
        .select('userId employeeCode fullName position campus campusCode departmentCode status')
        .lean()
    ]);

    const tenantById = new Map(tenants.map((t) => [String(t._id), t]));
    const empByUserId = new Map(employees.map((e) => [String(e.userId), e]));

    const reportRows = users.map((u) => {
      const tenant = tenantById.get(String(u.tenantId));
      const emp = empByUserId.get(String(u._id));
      const userPos = u.employeeInfo?.position || '';
      const empPos = emp?.position || '';
      const effectivePosition = empPos || userPos || 'principal';
      const linkedAsCampusVP = (tenant?.campuses || [])
        .filter((c) => String(c.vicePrincipalUserId || '') === String(u._id))
        .map((c) => `${c.name} (${c.code})`);

      const row = {
        userId: String(u._id),
        tenantCode: tenant?.code || 'LEGACY',
        tenantName: tenant?.name || '—',
        username: u.username,
        fullName: u.profile?.fullName || emp?.fullName || '',
        status: u.status,
        systemRoleGroup: u.role,
        userPosition: userPos || null,
        employeePosition: empPos || null,
        effectivePosition,
        campusScope: u.campusScope || '',
        campus: emp?.campus || u.employeeInfo?.campus || 'Cơ sở chính',
        campusCode: emp?.campusCode || u.employeeInfo?.campusCode || 'CS-CHINH',
        linkedAsCampusVicePrincipalOn: linkedAsCampusVP
      };
      row.flags = detectDiscrepancyFlags(row);
      return row;
    });

    const flagged = reportRows.filter((r) => r.flags.length > 0);
    const payload = {
      generatedAt: new Date().toISOString(),
      mode: apply ? 'APPLY' : 'DRY_RUN',
      totalLeadershipAccounts: reportRows.length,
      flaggedAccountsCount: flagged.length,
      flaggedAccounts: flagged,
      allLeadershipAccounts: reportRows
    };

    if (outPath) {
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8');
    }

    if (apply) {
      if (!username || !VALID_LEADERSHIP_POSITIONS.has(position)) {
        throw new Error('Chế độ --apply bắt buộc truyền rõ --username=<ten_tk> và --position=principal|vice_principal');
      }
      const target = await User.findOne({ username, role: 'principal' });
      if (!target) throw new Error(`Không tìm thấy tài khoản role=principal có username="${username}"`);
      const nextScope = position === 'principal' ? 'all' : 'campus';
      target.campusScope = nextScope;
      target.set('employeeInfo.position', position);
      await target.save();
      await Employee.updateOne({ userId: target._id, tenantId: target.tenantId }, { $set: { position } });
      payload.appliedChange = { username, newPosition: position, newCampusScope: nextScope };
    }

    console.log(JSON.stringify(payload, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error('[P1-3 Audit Error]', err.message);
  process.exit(1);
});
