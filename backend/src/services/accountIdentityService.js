'use strict';

/**
 * @fileoverview Dịch vụ Định danh Tài khoản Toàn Hệ thống, Kiểm tra Trùng lặp (Username & Email) và Đăng nhập Không Mã Trường.
 *
 * Quy tắc nghiệp vụ cốt lõi:
 * 1. Mỗi tài khoản trên TOÀN BỘ HỆ THỐNG (`User` thuộc mọi trường học + `PlatformAdmin` Quản trị Tổng)
 *    bắt buộc có `username` và `email` đăng nhập **duy nhất trên toàn nền tảng** (không phân biệt chữ hoa/thường),
 *    nhờ đó người dùng đăng nhập chỉ cần `Tên tài khoản / Email` + `Mật khẩu`, **tuyệt đối không cần nhập Mã trường**.
 * 2. Bảo mật & Cách ly dữ liệu Multi-Tenant: không làm lộ `_id` hay tên tài khoản của trường khác khi trùng chéo trường;
 *    ngoại lệ gộp con (`ignoreParentEmailMatch: true`) chỉ áp dụng cho `role: 'parent'` trong **cùng một trường** (`tenantId`).
 */

const mongoose = require('mongoose');
const User = require('../models/zone1_system/User');
const PlatformAdmin = require('../models/zone1_system/PlatformAdmin');
const {
  normalizeParentPhoneUsername,
  normalizeParentEmailUsername
} = require('./parentAutoAccountService');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Thoát ký tự đặc biệt trước khi đưa chuỗi người dùng nhập vào biểu thức chính quy MongoDB.
 * @param {string} raw
 * @returns {string}
 */
const escapeRegex = (raw) => String(raw || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Chuẩn hóa tên tài khoản đăng nhập (cắt khoảng trắng, bỏ `@` đầu chuỗi nếu là tiền tố `@username`).
 * @param {unknown} rawUsername
 * @param {{ stripLeadingAt?: boolean }} [options]
 * @returns {string}
 */
const normalizeLoginUsername = (rawUsername, { stripLeadingAt = false } = {}) => {
  if (typeof rawUsername !== 'string') return '';
  const trimmed = rawUsername.trim();
  if (!trimmed) return '';
  if (stripLeadingAt && trimmed.startsWith('@') && !trimmed.slice(1).includes('@')) {
    return trimmed.slice(1).trim();
  }
  return trimmed;
};

/**
 * Chuẩn hóa địa chỉ Email về chữ thường để lưu trữ và tra cứu nhất quán.
 * @param {unknown} rawEmail
 * @returns {string}
 */
const normalizeAccountEmail = (rawEmail) => (typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '');

/**
 * Kiểm tra định dạng Email hợp lệ.
 * @param {unknown} rawEmail
 * @returns {boolean}
 */
const isValidAccountEmail = (rawEmail) => {
  const clean = normalizeAccountEmail(rawEmail);
  return Boolean(clean && clean.length <= 254 && EMAIL_PATTERN.test(clean));
};

const extractTenantIdString = (tenantFilter = {}) => {
  const raw = tenantFilter?.tenantId;
  if (!raw) return '';
  if (typeof raw === 'string' || raw instanceof mongoose.Types.ObjectId) {
    return mongoose.isValidObjectId(raw) ? String(raw) : '';
  }
  return '';
};

const buildEmptyConflictResult = () => ({
  hasConflict: false,
  field: null,
  code: null,
  message: '',
  usernameAvailable: true,
  emailAvailable: true,
  conflictAccount: null
});

const fetchGlobalIdentityCandidates = async ({ userFilter, adminFilter, session }) => {
  const userQuery = User.find(userFilter).select('_id tenantId username role status profile.email').limit(10).lean();
  const adminQuery = PlatformAdmin.find(adminFilter).select('_id username email role status').limit(5).lean();
  let userMatches;
  let adminMatches;
  if (session) {
    // NOTE: Trong MongoDB Transaction trên Replica Set, hai lệnh đầu tiên trên cùng session phải chạy tuần tự để tránh xung đột startTransaction
    userMatches = await userQuery.session(session);
    adminMatches = await adminQuery.session(session);
  } else {
    [userMatches, adminMatches] = await Promise.all([userQuery, adminQuery]);
  }
  return [
    ...adminMatches.map((a) => ({ _id: a._id, tenantId: null, isPlatformAdmin: true, username: a.username || '', role: 'superadmin', email: a.email || '' })),
    ...userMatches.map((u) => ({ _id: u._id, tenantId: u.tenantId || null, isPlatformAdmin: false, username: u.username || '', role: u.role || '', email: u.profile?.email || '' }))
  ];
};

/**
 * Kiểm tra xung đột `username` và `email` trên TOÀN BỘ HỆ THỐNG (`User` mọi trường + `PlatformAdmin`).
 *
 * @param {object} params
 * @param {object} [params.tenantFilter] Ngữ cảnh trường hiện tại (để ẩn PII nếu trùng chéo trường khác)
 * @param {string} [params.username] Tên đăng nhập cần kiểm tra
 * @param {string} [params.email] Địa chỉ Email cần kiểm tra
 * @param {string|import('mongoose').Types.ObjectId|null} [params.excludeUserId] Bỏ qua `User` đang sửa
 * @param {string|import('mongoose').Types.ObjectId|null} [params.excludePlatformAdminId] Bỏ qua `PlatformAdmin` đang sửa
 * @param {boolean} [params.ignoreParentEmailMatch] Bỏ qua trùng `profile.email` của `parent` trong CÙNG trường
 * @param {import('mongoose').ClientSession|null} [params.session] Phiên giao dịch MongoDB
 * @returns {Promise<object>}
 */
const checkAccountIdentityConflict = async ({
  tenantFilter = {},
  username = '',
  email = '',
  excludeUserId = null,
  excludePlatformAdminId = null,
  ignoreParentEmailMatch = false,
  session = null
}) => {
  const cleanUsername = normalizeLoginUsername(username, { stripLeadingAt: true });
  const cleanEmail = normalizeAccountEmail(email);
  const currentTenantIdStr = extractTenantIdString(tenantFilter);

  const userOr = [];
  const adminOr = [];
  if (cleanUsername) {
    const exactUserRegex = new RegExp(`^${escapeRegex(cleanUsername)}$`, 'i');
    userOr.push({ username: exactUserRegex }, { 'profile.email': EMAIL_PATTERN.test(cleanUsername) ? cleanUsername.toLowerCase() : exactUserRegex });
    adminOr.push({ username: exactUserRegex }, { email: exactUserRegex });
  }
  if (cleanEmail) {
    const exactEmailRegex = new RegExp(`^${escapeRegex(cleanEmail)}$`, 'i');
    userOr.push({ username: exactEmailRegex }, { 'profile.email': exactEmailRegex });
    adminOr.push({ username: exactEmailRegex }, { email: exactEmailRegex });
  }
  if (userOr.length === 0) return buildEmptyConflictResult();

  const userFilter = {
    ...(excludeUserId && mongoose.isValidObjectId(excludeUserId) ? { _id: { $ne: new mongoose.Types.ObjectId(String(excludeUserId)) } } : {}),
    $or: userOr
  };
  const adminFilter = {
    ...(excludePlatformAdminId && mongoose.isValidObjectId(excludePlatformAdminId) ? { _id: { $ne: new mongoose.Types.ObjectId(String(excludePlatformAdminId)) } } : {}),
    $or: adminOr
  };

  const combined = await fetchGlobalIdentityCandidates({ userFilter, adminFilter, session });
  if (!combined.length) return buildEmptyConflictResult();

  const lowerUsername = cleanUsername.toLowerCase();
  const isSameSchoolParentIgnored = (doc) =>
    ignoreParentEmailMatch && !doc.isPlatformAdmin && doc.role === 'parent' && currentTenantIdStr && doc.tenantId && String(doc.tenantId) === currentTenantIdStr;

  const usernameConflictDoc = cleanUsername
    ? combined.find((doc) => {
        const docUser = String(doc.username || '').trim().toLowerCase();
        const docMail = String(doc.email || '').trim().toLowerCase();
        return docUser === lowerUsername || Boolean(docMail && docMail === lowerUsername && !isSameSchoolParentIgnored(doc));
      })
    : null;

  const emailConflictDoc = cleanEmail
    ? combined.find((doc) => {
        const docUser = String(doc.username || '').trim().toLowerCase();
        const docMail = String(doc.email || '').trim().toLowerCase();
        if (docUser === cleanEmail && !isSameSchoolParentIgnored(doc)) return true;
        if (isSameSchoolParentIgnored(doc)) return false;
        return Boolean(docMail && docMail === cleanEmail);
      })
    : null;

  if (usernameConflictDoc) {
    const isSameTenant = !usernameConflictDoc.isPlatformAdmin && currentTenantIdStr && usernameConflictDoc.tenantId && String(usernameConflictDoc.tenantId) === currentTenantIdStr;
    return {
      hasConflict: true,
      field: 'username',
      code: 'DUPLICATE_USERNAME',
      // NOTE: Giữ cụm từ "Tên đăng nhập đã tồn tại" để tương thích hợp đồng API & thông báo rõ phạm vi toàn hệ thống
      message: `Tên đăng nhập đã tồn tại trên hệ thống (@${cleanUsername}). Vui lòng chọn tên tài khoản khác.`,
      usernameAvailable: false,
      emailAvailable: !emailConflictDoc,
      conflictAccount: isSameTenant
        ? { _id: usernameConflictDoc._id, username: usernameConflictDoc.username, role: usernameConflictDoc.role, email: usernameConflictDoc.email }
        : { _id: null, username: cleanUsername, role: 'external', email: '' }
    };
  }

  if (emailConflictDoc) {
    const isSameTenant = !emailConflictDoc.isPlatformAdmin && currentTenantIdStr && emailConflictDoc.tenantId && String(emailConflictDoc.tenantId) === currentTenantIdStr;
    return {
      hasConflict: true,
      field: 'email',
      code: 'DUPLICATE_EMAIL',
      message: isSameTenant
        ? `Địa chỉ Email "${cleanEmail}" đã tồn tại trên hệ thống (đang gắn với tài khoản @${emailConflictDoc.username}). Vui lòng dùng Email khác.`
        : `Địa chỉ Email "${cleanEmail}" đã được sử dụng cho một tài khoản trên hệ thống. Vui lòng dùng Email khác.`,
      usernameAvailable: true,
      emailAvailable: false,
      conflictAccount: isSameTenant
        ? { _id: emailConflictDoc._id, username: emailConflictDoc.username, role: emailConflictDoc.role, email: emailConflictDoc.email }
        : { _id: null, username: '', role: 'external', email: cleanEmail }
    };
  }

  return buildEmptyConflictResult();
};

/**
 * Gợi ý một `username` chưa tồn tại trên toàn hệ thống chỉ bằng 1 lần truy vấn prefix (không N+1).
 * @param {string} baseUsername
 * @param {{ session?: import('mongoose').ClientSession|null }} [options]
 * @returns {Promise<string>}
 */
const suggestGloballyAvailableUsername = async (baseUsername, { session = null } = {}) => {
  const cleaned = normalizeLoginUsername(baseUsername, { stripLeadingAt: true }).toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 42);
  const seed = cleaned.length >= 3 ? cleaned : 'tk_kindexa';
  const prefixRegex = new RegExp(`^${escapeRegex(seed)}\\d*$`, 'i');

  const uQuery = User.find({ username: prefixRegex }).select('username').limit(200).lean();
  const aQuery = PlatformAdmin.find({ username: prefixRegex }).select('username').limit(50).lean();
  const [uDocs, aDocs] = session
    ? [await uQuery.session(session), await aQuery.session(session)]
    : await Promise.all([uQuery, aQuery]);
  const taken = new Set([...uDocs, ...aDocs].map((d) => String(d.username || '').trim().toLowerCase()).filter(Boolean));

  if (!taken.has(seed)) return seed;
  for (let suffix = 2; suffix <= 999; suffix += 1) {
    const candidate = `${seed}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${seed}_${Date.now().toString(36).slice(-4)}`;
};

/**
 * Xây dựng mảng điều kiện `$or` để đăng nhập bằng `username` (`@username`), `Email` hoặc `SĐT` (Phụ huynh).
 * @param {string} rawIdentifier
 * @returns {Array<object>}
 */
const buildFlexibleUserLoginOr = (rawIdentifier) => {
  const trimmed = String(rawIdentifier || '').trim();
  if (!trimmed) return [{ username: '' }];

  const strippedAt = normalizeLoginUsername(trimmed, { stripLeadingAt: true });
  const lower = strippedAt.toLowerCase();
  const normPhone = normalizeParentPhoneUsername(strippedAt);
  const normEmail = normalizeParentEmailUsername(strippedAt);

  const orList = [{ username: trimmed }];
  if (strippedAt !== trimmed) orList.push({ username: strippedAt });
  if (lower && lower !== trimmed && lower !== strippedAt) orList.push({ username: lower });
  if (/^[a-zA-Z0-9._-]{3,50}$/.test(strippedAt)) {
    orList.push({ username: new RegExp(`^${escapeRegex(strippedAt)}$`, 'i') });
  }
  if (normEmail) {
    if (normEmail !== trimmed && normEmail !== lower) orList.push({ username: normEmail });
    orList.push({ 'profile.email': normEmail }, { 'profile.email': new RegExp(`^${escapeRegex(normEmail)}$`, 'i') });
  }
  if (normPhone) {
    if (normPhone !== trimmed && normPhone !== strippedAt) orList.push({ username: normPhone });
    orList.push({ role: 'parent', 'profile.phone': normPhone });
  }
  return orList;
};

/**
 * Chấm điểm độ khớp ưu tiên: khớp chính xác `username` > `profile.email` > `profile.phone`.
 * @param {object} candidateUser
 * @param {string} rawIdentifier
 * @returns {number}
 */
const scoreUserIdentifierMatch = (candidateUser, rawIdentifier) => {
  const stripped = normalizeLoginUsername(rawIdentifier, { stripLeadingAt: true }).toLowerCase();
  const candUsername = String(candidateUser?.username || '').trim().toLowerCase();
  const candEmail = String(candidateUser?.profile?.email || '').trim().toLowerCase();
  if (candUsername && candUsername === stripped) return 3;
  if (candEmail && candEmail === stripped) return 2;
  return 1;
};

module.exports = {
  EMAIL_PATTERN,
  escapeRegex,
  normalizeLoginUsername,
  normalizeAccountEmail,
  isValidAccountEmail,
  checkAccountIdentityConflict,
  suggestGloballyAvailableUsername,
  buildFlexibleUserLoginOr,
  scoreUserIdentifierMatch
};
