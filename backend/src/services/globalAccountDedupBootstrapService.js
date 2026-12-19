'use strict';

/**
 * @fileoverview Dịch vụ Tự động Khử trùng Định danh Tài khoản Toàn Hệ thống khi Khởi động (`globalAccountDedupBootstrapService`).
 *
 * Mục đích:
 * 1. Chuẩn hóa & khử trùng `profile.email` trên bảng `users` toàn hệ thống (không va chạm `platformadmins`).
 * 2. Tự động đổi tên các tài khoản trường học cũ (`tenantId != null`) bị trùng `username` với `PlatformAdmin`
 *    (VD: tài khoản trường cũ đặt `username: 'admin'` -> tự chuẩn hóa thành `admin_<schoolCodeLower>`) hoặc trùng
 *    `username` giữa hai trường học khác nhau, đảm bảo 100% tài khoản đăng nhập không bao giờ cần nhập Mã trường.
 */

const buildSchoolSlug = (code = '') =>
  String(code || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 14) || 'school';

const sortAccountsByPriority = (group = []) =>
  group.sort((a, b) => {
    const aAdmin = a.role === 'admin' ? 1 : 0;
    const bAdmin = b.role === 'admin' ? 1 : 0;
    if (aAdmin !== bAdmin) return bAdmin - aAdmin;
    const aActive = a.status === 'active' ? 1 : 0;
    const bActive = b.status === 'active' ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;
    const aStaff = a.role !== 'parent' ? 1 : 0;
    const bStaff = b.role !== 'parent' ? 1 : 0;
    if (aStaff !== bStaff) return bStaff - aStaff;
    return String(a._id).localeCompare(String(b._id));
  });

/**
 * Khử trùng `username` và `profile.email` lịch sử trên toàn hệ thống một cách an toàn, idempotent.
 *
 * @param {import('mongoose').mongo.Db} db
 * @returns {Promise<void>}
 */
const sanitizeLegacyGlobalUsernamesAndEmails = async (db) => {
  if (!db) return;
  try {
    const usersCol = db.collection('users');
    const adminsCol = db.collection('platformadmins');
    const tenantsCol = db.collection('tenants');

    const [users, platformAdmins, tenants] = await Promise.all([
      usersCol
        .find({}, { projection: { _id: 1, tenantId: 1, username: 1, role: 1, status: 1, 'profile.email': 1 } })
        .toArray(),
      adminsCol.find({}, { projection: { _id: 1, username: 1, email: 1 } }).toArray(),
      tenantsCol.find({}, { projection: { _id: 1, code: 1 } }).toArray()
    ]);

    if (!users.length) return;

    const tenantCodeMap = new Map(tenants.map((t) => [String(t._id), buildSchoolSlug(t.code)]));
    const takenUsernames = new Set();
    const takenEmails = new Set();

    for (const pa of platformAdmins) {
      const u = String(pa.username || '').trim().toLowerCase();
      const e = String(pa.email || '').trim().toLowerCase();
      if (u) takenUsernames.add(u);
      if (e) {
        takenEmails.add(e);
        takenUsernames.add(e);
      }
    }

    // Bước 1: Rà soát trùng username trên các tài khoản SaaS (tenantId != null)
    const saasUsers = users.filter((u) => u.tenantId != null);
    const legacyUsers = users.filter((u) => u.tenantId == null);
    for (const lu of legacyUsers) {
      const u = String(lu.username || '').trim().toLowerCase();
      if (u) takenUsernames.add(u);
    }

    const byLowerUsername = new Map();
    for (const su of saasUsers) {
      const lower = String(su.username || '').trim().toLowerCase();
      if (!lower) continue;
      if (!byLowerUsername.has(lower)) byLowerUsername.set(lower, []);
      byLowerUsername.get(lower).push(su);
    }

    const bulkUserOps = [];
    const pickUniqueUsername = (base, slug) => {
      const firstTry = slug ? `${base}_${slug}` : `${base}2`;
      if (!takenUsernames.has(firstTry.toLowerCase())) {
        takenUsernames.add(firstTry.toLowerCase());
        return firstTry;
      }
      for (let i = 2; i <= 999; i += 1) {
        const cand = `${firstTry}${i}`;
        if (!takenUsernames.has(cand.toLowerCase())) {
          takenUsernames.add(cand.toLowerCase());
          return cand;
        }
      }
      const fallback = `${base}_${Date.now().toString(36).slice(-4)}`;
      takenUsernames.add(fallback.toLowerCase());
      return fallback;
    };

    for (const [lower, group] of byLowerUsername.entries()) {
      sortAccountsByPriority(group);
      const startIdx = takenUsernames.has(lower) ? 0 : 1;
      if (startIdx === 1) takenUsernames.add(lower);

      for (const dupDoc of group.slice(startIdx)) {
        const slug = tenantCodeMap.get(String(dupDoc.tenantId)) || 'school';
        const nextUsername = pickUniqueUsername(String(dupDoc.username || 'tk').trim(), slug);
        console.warn(
          `⚠️ [Bootstrap Global Dedup] Đổi tên tài khoản trùng toàn cục "@${dupDoc.username}" -> "@${nextUsername}" để đăng nhập không cần mã trường.`
        );
        bulkUserOps.push({
          updateOne: {
            filter: { _id: dupDoc._id },
            update: { $set: { username: nextUsername } }
          }
        });
      }
    }

    // Bước 2: Chuẩn hóa chữ thường & khử trùng profile.email toàn hệ thống
    const emailGroups = new Map();
    for (const u of users) {
      const rawMail = String(u.profile?.email || '');
      if (!rawMail) continue;
      const cleanMail = rawMail.trim().toLowerCase();
      if (cleanMail !== rawMail) {
        bulkUserOps.push({
          updateOne: { filter: { _id: u._id }, update: { $set: { 'profile.email': cleanMail } } }
        });
      }
      if (!cleanMail) continue;
      if (!emailGroups.has(cleanMail)) emailGroups.set(cleanMail, []);
      emailGroups.get(cleanMail).push(u);
    }

    for (const [cleanMail, group] of emailGroups.entries()) {
      sortAccountsByPriority(group);
      const startIdx = takenEmails.has(cleanMail) ? 0 : 1;
      if (startIdx === 1) takenEmails.add(cleanMail);
      for (const dupDoc of group.slice(startIdx)) {
        bulkUserOps.push({
          updateOne: { filter: { _id: dupDoc._id }, update: { $set: { 'profile.email': '' } } }
        });
      }
    }

    if (bulkUserOps.length > 0) {
      await usersCol.bulkWrite(bulkUserOps, { ordered: false }).catch(() => {});
    }
  } catch (err) {
    console.warn('⚠️ [Bootstrap Global Dedup] Bỏ qua bước rà soát tài khoản cũ:', err.message);
  }
};

module.exports = {
  sanitizeLegacyGlobalUsernamesAndEmails
};
