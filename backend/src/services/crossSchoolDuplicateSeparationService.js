'use strict';

/**
 * @fileoverview Dịch vụ Rà soát & Tách Tài khoản Trùng lặp Giữa Các Trường (`crossSchoolDuplicateSeparationService`).
 *
 * Quét toàn bộ `User`, `PlatformAdmin` và `Employee` trên mọi trường (`Tenant`) để phát hiện trùng
 * `username`, `email`, `SĐT nhân sự` và hỗ trợ tách tự động các `username` bị trùng (`dryRun` / ACID Transaction).
 */

const Tenant = require('../models/zone1_system/Tenant');
const User = require('../models/zone1_system/User');
const PlatformAdmin = require('../models/zone1_system/PlatformAdmin');
const Employee = require('../models/zone2_hr/Employee');
const AuditLog = require('../models/zone1_system/AuditLog');
const PlatformAuditLog = require('../models/zone1_system/PlatformAuditLog');
const { runSafeTransaction } = require('../utils/safeTransaction');
const { normalizeStaffPhoneCanonical } = require('./staffIdentityGuardService');

/**
 * Chuẩn hóa hậu tố mã trường ngắn gọn cho tên đăng nhập (VD: `TRG-CAODANG-NAM` -> `caodangnam`).
 * @param {string} rawSchoolCode
 * @returns {string}
 */
const sanitizeSchoolSuffix = (rawSchoolCode = '') =>
  String(rawSchoolCode || '').trim().toLowerCase().replace(/^trg[-_]?/i, '').replace(/[^a-z0-9]/g, '').slice(0, 14) || 'sch';

/**
 * Cấp tên đăng nhập mới duy nhất gắn hậu tố mã trường, đảm bảo không đụng tập `takenSet`.
 * @param {string} baseUsername
 * @param {string} schoolCode
 * @param {Set<string>} takenSet
 * @returns {string}
 */
const allocateSeparatedUsername = (baseUsername, schoolCode, takenSet) => {
  const cleanBase = String(baseUsername || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '').replace(/[._-]+$/, '').slice(0, 32) || 'user';
  const suffix = sanitizeSchoolSuffix(schoolCode);
  const first = `${cleanBase}_${suffix}`.slice(0, 50);
  if (!takenSet.has(first)) {
    takenSet.add(first);
    return first;
  }
  for (let idx = 2; idx <= 999; idx += 1) {
    const cand = `${cleanBase.slice(0, 30)}_${suffix}${idx}`.slice(0, 50);
    if (!takenSet.has(cand)) {
      takenSet.add(cand);
      return cand;
    }
  }
  const fallback = `${cleanBase.slice(0, 28)}_${suffix}_${Date.now().toString(36).slice(-4)}`.slice(0, 50);
  takenSet.add(fallback);
  return fallback;
};

const pushMapList = (map, key, val) => {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(val);
};

/**
 * Quét toàn bộ hệ thống để tìm các nhóm trùng `username`, `email` và `staffPhone` giữa các trường.
 * @returns {Promise<Object>}
 */
const scanCrossSchoolAccountDuplicates = async () => {
  const [tenants, platformAdmins, users, employees] = await Promise.all([
    Tenant.find({}).select('_id code name status').lean(),
    PlatformAdmin.find({}).select('_id username email fullName status createdAt').lean(),
    User.find({}).select('_id tenantId username role status profile.fullName profile.email profile.phone createdAt').sort({ createdAt: 1, _id: 1 }).lean(),
    Employee.find({}).select('_id tenantId userId employeeCode fullName email phone position status createdAt').lean()
  ]);

  const tenantMap = new Map(tenants.map((t) => [String(t._id), t]));
  const takenUsernames = new Set();
  const byUsername = new Map();
  const byEmail = new Map();
  const byStaffPhone = new Map();

  for (const pa of platformAdmins) {
    const uname = String(pa.username || '').trim().toLowerCase();
    if (uname) {
      takenUsernames.add(uname);
      pushMapList(byUsername, uname, {
        source: 'PlatformAdmin',
        accountId: String(pa._id),
        schoolId: null,
        schoolCode: 'PLATFORM',
        schoolName: 'Quản trị Tổng Hệ thống',
        username: pa.username,
        role: 'superadmin',
        status: pa.status || 'active',
        fullName: pa.fullName || pa.username,
        email: pa.email || '',
        phone: '',
        createdAt: pa.createdAt || new Date(0)
      });
    }
    const em = String(pa.email || '').trim().toLowerCase();
    if (em) {
      pushMapList(byEmail, em, {
        source: 'PlatformAdmin',
        recordId: String(pa._id),
        schoolId: null,
        schoolCode: 'PLATFORM',
        schoolName: 'Quản trị Tổng Hệ thống',
        username: pa.username,
        role: 'superadmin',
        fullName: pa.fullName || pa.username,
        email: pa.email
      });
    }
  }

  for (const u of users) {
    const tInfo = u.tenantId ? tenantMap.get(String(u.tenantId)) : null;
    const schoolId = tInfo?._id ? String(tInfo._id) : null;
    const schoolCode = tInfo?.code || 'NO-TENANT';
    const schoolName = tInfo?.name || 'Chưa gắn trường';
    const fullName = u.profile?.fullName || u.username;
    const uname = String(u.username || '').trim().toLowerCase();
    if (uname) {
      takenUsernames.add(uname);
      pushMapList(byUsername, uname, {
        source: 'User',
        accountId: String(u._id),
        schoolId,
        schoolCode,
        schoolName,
        username: u.username,
        role: u.role,
        status: u.status,
        fullName,
        email: u.profile?.email || '',
        phone: u.profile?.phone || '',
        createdAt: u.createdAt || new Date(0)
      });
    }
    const em = String(u.profile?.email || '').trim().toLowerCase();
    if (em) {
      pushMapList(byEmail, em, {
        source: 'User',
        recordId: String(u._id),
        schoolId,
        schoolCode,
        schoolName,
        username: u.username,
        role: u.role,
        fullName,
        email: u.profile?.email
      });
    }
    if (u.role !== 'parent') {
      const ph = normalizeStaffPhoneCanonical(u.profile?.phone);
      if (ph && ph.length >= 9) {
        pushMapList(byStaffPhone, ph, {
          source: 'User',
          recordId: String(u._id),
          userId: String(u._id),
          schoolId,
          schoolCode,
          schoolName,
          identifier: `@${u.username}`,
          role: u.role,
          fullName,
          phone: u.profile?.phone || ph
        });
      }
    }
  }

  for (const emp of employees) {
    const tInfo = emp.tenantId ? tenantMap.get(String(emp.tenantId)) : null;
    const schoolId = tInfo?._id ? String(tInfo._id) : null;
    const schoolCode = tInfo?.code || 'NO-TENANT';
    const schoolName = tInfo?.name || 'Chưa gắn trường';
    const linkedUid = emp.userId ? String(emp.userId) : '';

    const em = String(emp.email || '').trim().toLowerCase();
    if (em && !(byEmail.get(em) || []).some((x) => x.source === 'User' && x.recordId === linkedUid)) {
      pushMapList(byEmail, em, {
        source: 'Employee',
        recordId: String(emp._id),
        schoolId,
        schoolCode,
        schoolName,
        username: emp.employeeCode,
        role: emp.position || 'employee',
        fullName: emp.fullName,
        email: emp.email
      });
    }
    const ph = normalizeStaffPhoneCanonical(emp.phone);
    if (ph && ph.length >= 9 && !(byStaffPhone.get(ph) || []).some((x) => x.userId && x.userId === linkedUid)) {
      pushMapList(byStaffPhone, ph, {
        source: 'Employee',
        recordId: String(emp._id),
        userId: linkedUid || null,
        schoolId,
        schoolCode,
        schoolName,
        identifier: `Mã NV ${emp.employeeCode}`,
        role: emp.position || 'employee',
        fullName: emp.fullName,
        phone: emp.phone || ph
      });
    }
  }

  const duplicateUsernames = [];
  const renameProposals = [];
  for (const [lowerKey, entries] of byUsername.entries()) {
    if (entries.length <= 1) continue;
    const sorted = [...entries].sort((a, b) => {
      if (a.source !== b.source) return a.source === 'PlatformAdmin' ? -1 : 1;
      if ((a.status === 'active') !== (b.status === 'active')) return a.status === 'active' ? -1 : 1;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });
    const accounts = sorted.map((item, idx) => {
      if (idx === 0 || item.source === 'PlatformAdmin') {
        return { ...item, action: 'keep', proposedUsername: item.username };
      }
      const proposedUsername = allocateSeparatedUsername(item.username, item.schoolCode, takenUsernames);
      renameProposals.push({
        accountId: item.accountId,
        schoolId: item.schoolId,
        schoolCode: item.schoolCode,
        schoolName: item.schoolName,
        role: item.role,
        fullName: item.fullName,
        oldUsername: item.username,
        newUsername: proposedUsername
      });
      return { ...item, action: 'rename', proposedUsername };
    });
    duplicateUsernames.push({ key: lowerKey, count: accounts.length, accounts });
  }

  const duplicateEmails = [...byEmail.entries()]
    .filter(([, arr]) => arr.length > 1 && (new Set(arr.map((x) => x.schoolCode)).size > 1 || arr.some((x) => x.role !== 'parent')))
    .map(([email, records]) => ({ email, count: records.length, records }));

  const duplicateStaffPhones = [...byStaffPhone.entries()]
    .filter(([, arr]) => arr.length > 1)
    .map(([phone, records]) => ({ phone, count: records.length, records }));

  return {
    hasDuplicates: duplicateUsernames.length > 0 || duplicateEmails.length > 0 || duplicateStaffPhones.length > 0,
    counts: {
      usernames: duplicateUsernames.length,
      emails: duplicateEmails.length,
      staffPhones: duplicateStaffPhones.length,
      totalRenameProposals: renameProposals.length
    },
    duplicateUsernames,
    duplicateEmails,
    duplicateStaffPhones,
    renameProposals
  };
};

/**
 * Thực thi hoặc chạy thử (`dryRun: true`) tách toàn bộ `username` đang bị trùng giữa các trường.
 * @param {{ dryRun?: boolean, actor?: { _id?: any, username?: string } | null }} [options]
 * @returns {Promise<Object>}
 */
const separateCrossSchoolDuplicateUsernames = async ({ dryRun = true, actor = null } = {}) => {
  const report = await scanCrossSchoolAccountDuplicates();
  if (dryRun || report.renameProposals.length === 0) {
    return { dryRun: Boolean(dryRun), appliedCount: 0, appliedChanges: [], ...report };
  }

  const appliedChanges = await runSafeTransaction(async (session) => {
    const sessionOpt = session ? { session } : undefined;
    const changes = [];
    for (const item of report.renameProposals) {
      const targetUser = await User.findById(item.accountId).session(session || null);
      if (!targetUser) continue;
      if (String(targetUser.username || '').trim().toLowerCase() !== String(item.oldUsername || '').trim().toLowerCase()) {
        continue;
      }
      const prevUsername = targetUser.username;
      targetUser.username = item.newUsername;
      targetUser.authVersion = (targetUser.authVersion || 0) + 1;
      await targetUser.save(sessionOpt);

      await AuditLog.create(
        [{
          ...(targetUser.tenantId ? { tenantId: targetUser.tenantId } : {}),
          actorId: actor?._id || targetUser._id,
          actorUsername: actor?.username ? `SuperAdmin @${actor.username}` : 'system_dedup',
          action: 'CROSS_SCHOOL_USERNAME_SEPARATED',
          targetType: 'User',
          targetId: targetUser._id,
          before: { username: prevUsername },
          after: { username: item.newUsername, authVersion: targetUser.authVersion },
          reason: `Tách tên đăng nhập trùng liên trường (${item.schoolCode}): @${prevUsername} -> @${item.newUsername}`
        }],
        sessionOpt
      );
      changes.push({ ...item, appliedAt: new Date().toISOString() });
    }

    if (changes.length > 0 && actor?._id) {
      await PlatformAuditLog.create(
        [{
          actorId: actor._id,
          actorUsername: actor.username || 'superadmin',
          action: 'UPDATE_SCHOOL_CONFIG',
          targetType: 'cross_school_dedup',
          targetId: 'GLOBAL_USERNAME_SEPARATION',
          details: { separatedCount: changes.length, changes: changes.slice(0, 50) }
        }],
        sessionOpt
      );
    }
    return changes;
  });

  const postScan = await scanCrossSchoolAccountDuplicates();
  return { dryRun: false, appliedCount: appliedChanges.length, appliedChanges, ...postScan };
};

module.exports = {
  sanitizeSchoolSuffix,
  allocateSeparatedUsername,
  scanCrossSchoolAccountDuplicates,
  separateCrossSchoolDuplicateUsernames
};
