'use strict';

/**
 * @fileoverview Chính sách Mật khẩu Thống nhất Toàn Hệ thống Kindexa (`passwordPolicy.js`) — [P0-6].
 *
 * Quy chuẩn bắt buộc dùng chung cho Backend và Frontend:
 * - Tối thiểu 10 ký tự (Admin tổng tối thiểu 12 ký tự), tối đa 72 ký tự (giới hạn chuẩn bcrypt).
 * - Chặn danh sách mật khẩu phổ biến / tuần tự / lặp ký tự dễ đoán.
 * - Chặn mật khẩu trùng hoặc chứa trực tiếp tên đăng nhập (`username`), phần tên trước `@` của `email` hoặc `schoolCode`.
 */

const MIN_PASSWORD_LENGTH = 10;
const MIN_SUPERADMIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 72;

const COMMON_WEAK_PASSWORDS = new Set([
  '123456',
  '1234567',
  '12345678',
  '123456789',
  '1234567890',
  '0123456789',
  '9876543210',
  '1234512345',
  '1122334455',
  '1231231231',
  'password',
  'password12',
  'password123',
  'password1234',
  'password@123',
  'qwertyuiop',
  'qwerty1234',
  'qwerty12345',
  'asdfghjkl1',
  'abc1234567',
  'abcd123456',
  'admin12345',
  'admin123456',
  'admin@1234',
  'admin@12345',
  'admin@123456',
  'superadmin',
  'superadmin123',
  'kindexa123',
  'kindexa1234',
  'kindexa2025',
  'kindexa2026',
  'hoanang123',
  'hoanang2026',
  'mamnon1234',
  'mamnon2026',
  'matkhau123',
  'matkhau1234',
  'matkhau@123',
  'iloveyou12',
  'iloveyou123',
  'welcome123',
  'letmein123'
]);

const isSequentialOrRepeated = (pwd) => {
  const lower = String(pwd || '').toLowerCase();
  if (!lower) return true;
  if (/^(.)\1{5,}$/.test(lower)) return true;
  const sequences = [
    '01234567890',
    '09876543210',
    'abcdefghijklmnopqrstuvwxyz',
    'zyxwvutsrqponmlkjihgfedcba',
    'qwertyuiopasdfghjklzxcvbnm'
  ];
  return sequences.some((seq) => seq.includes(lower));
};

/**
 * Kiểm tra độ mạnh mật khẩu mới / mật khẩu cấp tài khoản.
 *
 * @param {unknown} password
 * @param {{
 *   username?: string,
 *   email?: string,
 *   schoolCode?: string,
 *   minLength?: number,
 *   isSuperAdmin?: boolean
 * }} [context]
 * @returns {{ isValid: boolean, message: string }}
 */
const validatePasswordPolicy = (password, context = {}) => {
  const minLen = Math.max(
    context?.isSuperAdmin ? MIN_SUPERADMIN_PASSWORD_LENGTH : MIN_PASSWORD_LENGTH,
    Number(context?.minLength) || MIN_PASSWORD_LENGTH
  );

  if (typeof password !== 'string' || !password) {
    return {
      isValid: false,
      message: `Vui lòng nhập mật khẩu có từ ${minLen} đến ${MAX_PASSWORD_LENGTH} ký tự.`
    };
  }

  if (password.length < minLen || password.length > MAX_PASSWORD_LENGTH) {
    return {
      isValid: false,
      message: `Mật khẩu phải có từ ${minLen} đến ${MAX_PASSWORD_LENGTH} ký tự.`
    };
  }

  if (/^\s|\s$/.test(password)) {
    return {
      isValid: false,
      message: 'Mật khẩu không được có khoảng trắng ở đầu hoặc cuối.'
    };
  }

  const lower = password.toLowerCase();
  const strippedAlphaNum = lower.replace(/[^a-z0-9]/g, '');

  if (
    COMMON_WEAK_PASSWORDS.has(lower) ||
    COMMON_WEAK_PASSWORDS.has(strippedAlphaNum) ||
    isSequentialOrRepeated(lower) ||
    isSequentialOrRepeated(strippedAlphaNum)
  ) {
    return {
      isValid: false,
      message: 'Mật khẩu quá phổ biến hoặc dễ đoán. Vui lòng chọn cụm mật khẩu riêng an toàn hơn.'
    };
  }

  const cleanUsername = String(context?.username || '').trim().toLowerCase();
  if (cleanUsername && cleanUsername.length >= 3) {
    const cleanUserAlpha = cleanUsername.replace(/[^a-z0-9]/g, '');
    if (
      lower === cleanUsername ||
      lower.includes(cleanUsername) ||
      (cleanUserAlpha.length >= 4 && strippedAlphaNum.includes(cleanUserAlpha))
    ) {
      return {
        isValid: false,
        message: 'Mật khẩu không được trùng hoặc chứa tên tài khoản đăng nhập.'
      };
    }
  }

  const cleanEmail = String(context?.email || '').trim().toLowerCase();
  const emailLocal = cleanEmail.includes('@') ? cleanEmail.split('@')[0] : '';
  if (emailLocal && emailLocal.length >= 4 && lower.includes(emailLocal)) {
    return {
      isValid: false,
      message: 'Mật khẩu không được chứa tên hộp thư Email đăng nhập.'
    };
  }

  const cleanSchoolCode = String(context?.schoolCode || '').trim().toLowerCase();
  if (cleanSchoolCode && cleanSchoolCode.length >= 3 && lower === cleanSchoolCode) {
    return {
      isValid: false,
      message: 'Mật khẩu không được trùng với mã trường.'
    };
  }

  return { isValid: true, message: '' };
};

module.exports = {
  MIN_PASSWORD_LENGTH,
  MIN_SUPERADMIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
  COMMON_WEAK_PASSWORDS,
  validatePasswordPolicy
};
