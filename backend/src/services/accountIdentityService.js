'use strict';

/**
 * @fileoverview Dịch vụ Định danh Tài khoản, Kiểm tra Trùng lặp (Username & Email) và Đối chiếu Đăng nhập Linh hoạt.
 *
 * Quy tắc nghiệp vụ cốt lõi:
 * 1. Trong phạm vi mỗi đơn vị trường (`tenantId`), cả `username` và `profile.email` đều là định danh đăng nhập
 *    của người dùng (Admin trường, Ban Giám hiệu, Giáo viên, Kế toán, Nhân sự, Đầu bếp, Bảo vệ, Phụ huynh).
 * 2. Do đó khi tạo mới hoặc cập nhật tài khoản:
 *    - `username` không được trùng (không phân biệt hoa/thường) với bất kỳ `username` hoặc `profile.email` nào đã có trong trường.
 *    - `profile.email` (nếu có nhập) không được trùng (không phân biệt hoa/thường) với bất kỳ `profile.email` hoặc `username` nào đã có trong trường
 *      (ngoại trừ luồng tự động gộp nhiều con vào chung 1 tài khoản Phụ huynh `role: 'parent'`).
 * 3. Hỗ trợ đăng nhập bằng **Tên tài khoản** (`username` hoặc `@username`, không phân biệt hoa/thường) HOẶC **Email** (`profile.email`)
 *    cho toàn bộ các vai trò trong hệ thống, đồng thời giữ nguyên hỗ trợ đăng nhập bằng **Số điện thoại** cho Phụ huynh.
 */

const mongoose = require('mongoose');
const User = require('../models/zone1_system/User');
const {
  normalizeParentPhoneUsername,
  normalizeParentEmailUsername
} = require('./parentAutoAccountService');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Thoát các ký tự đặc biệt trước khi đưa chuỗi người dùng nhập vào biểu thức chính quy MongoDB.
 *
 * @param {string} raw
 * @returns {string}
 */
const escapeRegex = (raw) => String(raw || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Chuẩn hóa tên tài khoản đăng nhập (cắt khoảng trắng hai đầu, bỏ ký tự `@` đầu chuỗi nếu chỉ là tiền tố hiển thị `@username`).
 *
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
 *
 * @param {unknown} rawEmail
 * @returns {string}
 */
const normalizeAccountEmail = (rawEmail) => {
  if (typeof rawEmail !== 'string') return '';
  return rawEmail.trim().toLowerCase();
};

/**
 * Kiểm tra định dạng Email hợp lệ.
 *
 * @param {unknown} rawEmail
 * @returns {boolean}
 */
const isValidAccountEmail = (rawEmail) => {
  const clean = normalizeAccountEmail(rawEmail);
  return Boolean(clean && clean.length <= 254 && EMAIL_PATTERN.test(clean));
};

/**
 * Kiểm tra xung đột `username` và `profile.email` trong phạm vi trường (`tenantFilter`) chỉ bằng 1 truy vấn duy nhất.
 *
 * @param {object} params
 * @param {object} params.tenantFilter Bộ lọc cách ly `tenantId` lấy từ `buildTenantFilter(req)` hoặc `{ tenantId }`
 * @param {string} [params.username] Tên đăng nhập cần kiểm tra
 * @param {string} [params.email] Địa chỉ Email cần kiểm tra
 * @param {string|import('mongoose').Types.ObjectId|null} [params.excludeUserId] Bỏ qua chính tài khoản đang chỉnh sửa
 * @param {boolean} [params.ignoreParentEmailMatch] Đặt `true` khi luồng Phụ huynh đã xử lý gộp con riêng cho `role: 'parent'`
 * @param {import('mongoose').ClientSession|null} [params.session] Phiên giao dịch MongoDB (nếu có)
 * @returns {Promise<{
 *   hasConflict: boolean,
 *   field: 'username' | 'email' | null,
 *   code: 'DUPLICATE_USERNAME' | 'DUPLICATE_EMAIL' | null,
 *   message: string,
 *   usernameAvailable: boolean,
 *   emailAvailable: boolean,
 *   conflictAccount: { _id: any, username: string, role: string, email: string } | null
 * }>}
 */
const checkAccountIdentityConflict = async ({
  tenantFilter = {},
  username = '',
  email = '',
  excludeUserId = null,
  ignoreParentEmailMatch = false,
  session = null
}) => {
  const cleanUsername = normalizeLoginUsername(username);
  const cleanEmail = normalizeAccountEmail(email);

  const orConditions = [];
  if (cleanUsername) {
    const exactUserRegex = new RegExp(`^${escapeRegex(cleanUsername)}$`, 'i');
    orConditions.push({ username: exactUserRegex });
    if (EMAIL_PATTERN.test(cleanUsername)) {
      orConditions.push({ 'profile.email': cleanUsername.toLowerCase() });
    }
  }

  if (cleanEmail) {
    const exactEmailRegex = new RegExp(`^${escapeRegex(cleanEmail)}$`, 'i');
    orConditions.push({ username: exactEmailRegex });
    if (ignoreParentEmailMatch) {
      orConditions.push({ role: { $ne: 'parent' }, 'profile.email': exactEmailRegex });
    } else {
      orConditions.push({ 'profile.email': exactEmailRegex });
    }
  }

  if (orConditions.length === 0) {
    return {
      hasConflict: false,
      field: null,
      code: null,
      message: '',
      usernameAvailable: true,
      emailAvailable: true,
      conflictAccount: null
    };
  }

  const queryFilter = {
    ...tenantFilter,
    ...(excludeUserId && mongoose.isValidObjectId(excludeUserId)
      ? { _id: { $ne: new mongoose.Types.ObjectId(String(excludeUserId)) } }
      : {}),
    $or: orConditions
  };

  let query = User.find(queryFilter)
    .select('_id username role status profile.email profile.fullName')
    .limit(5)
    .lean();

  if (session) {
    query = query.session(session);
  }

  const matches = await query;
  if (!matches.length) {
    return {
      hasConflict: false,
      field: null,
      code: null,
      message: '',
      usernameAvailable: true,
      emailAvailable: true,
      conflictAccount: null
    };
  }

  const lowerUsername = cleanUsername.toLowerCase();
  const usernameConflictDoc = cleanUsername
    ? matches.find(
        (doc) =>
          String(doc.username || '').trim().toLowerCase() === lowerUsername ||
          (EMAIL_PATTERN.test(cleanUsername) &&
            String(doc.profile?.email || '').trim().toLowerCase() === lowerUsername)
      )
    : null;

  const emailConflictDoc = cleanEmail
    ? matches.find((doc) => {
        const docUsername = String(doc.username || '').trim().toLowerCase();
        const docEmail = String(doc.profile?.email || '').trim().toLowerCase();
        if (docUsername === cleanEmail) return true;
        if (ignoreParentEmailMatch && doc.role === 'parent') return false;
        return docEmail === cleanEmail;
      })
    : null;

  if (usernameConflictDoc) {
    return {
      hasConflict: true,
      field: 'username',
      code: 'DUPLICATE_USERNAME',
      // NOTE: Giữ cụm từ "Tên đăng nhập đã tồn tại" để tương thích ngược 100% với các kiểm thử hợp đồng API
      message: `Tên đăng nhập đã tồn tại trong hệ thống (@${usernameConflictDoc.username}). Vui lòng chọn tên tài khoản khác.`,
      usernameAvailable: false,
      emailAvailable: !emailConflictDoc,
      conflictAccount: {
        _id: usernameConflictDoc._id,
        username: usernameConflictDoc.username,
        role: usernameConflictDoc.role,
        email: usernameConflictDoc.profile?.email || ''
      }
    };
  }

  if (emailConflictDoc) {
    return {
      hasConflict: true,
      field: 'email',
      code: 'DUPLICATE_EMAIL',
      message: `Địa chỉ Email "${cleanEmail}" đã tồn tại trên hệ thống (đang gắn với tài khoản @${emailConflictDoc.username}). Vui lòng dùng Email khác.`,
      usernameAvailable: true,
      emailAvailable: false,
      conflictAccount: {
        _id: emailConflictDoc._id,
        username: emailConflictDoc.username,
        role: emailConflictDoc.role,
        email: emailConflictDoc.profile?.email || ''
      }
    };
  }

  return {
    hasConflict: false,
    field: null,
    code: null,
    message: '',
    usernameAvailable: true,
    emailAvailable: true,
    conflictAccount: null
  };
};

/**
 * Xây dựng mảng điều kiện `$or` để người dùng có thể đăng nhập bằng:
 * - Tên tài khoản (`username` hoặc `@username`, không phân biệt hoa/thường), HOẶC
 * - Địa chỉ Email (`profile.email`, không phân biệt hoa/thường) cho **TẤT CẢ các vai trò**, HOẶC
 * - Số điện thoại (`profile.phone`) đối với tài khoản Phụ huynh (`role: 'parent'`).
 *
 * @param {string} rawIdentifier Chuỗi người dùng nhập tại ô "Tên tài khoản hoặc Email"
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
  if (strippedAt !== trimmed) {
    orList.push({ username: strippedAt });
  }
  if (lower && lower !== trimmed && lower !== strippedAt) {
    orList.push({ username: lower });
  }

  // Hỗ trợ khớp không phân biệt chữ hoa/thường cho username (VD: "Hoa123" vs "hoa123")
  if (/^[a-zA-Z0-9._-]{3,50}$/.test(strippedAt)) {
    orList.push({ username: new RegExp(`^${escapeRegex(strippedAt)}$`, 'i') });
  }

  // Cho phép TẤT CẢ các vai trò (Admin, Hiệu trưởng, Giáo viên, Kế toán, HR, Đầu bếp, Bảo vệ, Phụ huynh) đăng nhập bằng Email
  if (normEmail) {
    if (normEmail !== trimmed && normEmail !== lower) {
      orList.push({ username: normEmail });
    }
    orList.push({ 'profile.email': normEmail });
    orList.push({ 'profile.email': new RegExp(`^${escapeRegex(normEmail)}$`, 'i') });
  }

  // Giữ nguyên hỗ trợ đăng nhập bằng Số điện thoại cho Phụ huynh
  if (normPhone) {
    if (normPhone !== trimmed && normPhone !== strippedAt) {
      orList.push({ username: normPhone });
    }
    orList.push({ role: 'parent', 'profile.phone': normPhone });
  }

  return orList;
};

/**
 * Chấm điểm độ khớp ưu tiên khi có nhiều bản ghi ứng viên:
 * Ưu tiên khớp chính xác `username` trước, sau đó tới `profile.email`, cuối cùng là `profile.phone`.
 *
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
  buildFlexibleUserLoginOr,
  scoreUserIdentifierMatch
};

