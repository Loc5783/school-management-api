'use strict';

/**
 * @fileoverview Bộ khiên bảo vệ giới hạn số lần đăng nhập sai theo Định danh Tài khoản — [P0-6].
 *
 * Đặc tả bảo mật:
 * - Bổ sung lớp khóa theo định danh tài khoản (`username` / `email` / `phone`) song song với `authLimiter` theo IP.
 * - Sai mật khẩu quá `MAX_FAILED_LOGIN_ATTEMPTS` (5 lần) trong cửa sổ 15 phút -> tạm khóa đăng nhập 15 phút (`HTTP 429`).
 * - Áp dụng ĐỒNG NHẤT cho cả định danh có tồn tại và không tồn tại để chống lộ tài khoản (Non-Enumerating Lockout).
 * - Tự động xóa bộ đếm ngay khi đăng nhập đúng hoặc khôi phục mật khẩu thành công.
 */

const LoginAttempt = require('../models/zone1_system/LoginAttempt');

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

const buildIdentifierKey = (rawUsername = '', rawSchoolCode = '') => {
  const cleanId = String(rawUsername || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  const cleanSchool = String(rawSchoolCode || '').trim().toUpperCase();
  return cleanSchool ? `${cleanSchool}::${cleanId}` : cleanId;
};

/**
 * Kiểm tra định danh đăng nhập có đang trong thời gian tạm khóa 15 phút hay không.
 * @param {string} rawUsername
 * @param {string} [rawSchoolCode]
 * @returns {Promise<{ isLocked: boolean, retryAfterSeconds: number }>}
 */
const checkLoginLockoutStatus = async (rawUsername, rawSchoolCode = '') => {
  const key = buildIdentifierKey(rawUsername, rawSchoolCode);
  if (!key) return { isLocked: false, retryAfterSeconds: 0 };

  const doc = await LoginAttempt.findOne({ identifierKey: key }).select('lockedUntil').lean();
  const nowMs = Date.now();
  if (doc?.lockedUntil && new Date(doc.lockedUntil).getTime() > nowMs) {
    const retryAfterSeconds = Math.max(1, Math.ceil((new Date(doc.lockedUntil).getTime() - nowMs) / 1000));
    return { isLocked: true, retryAfterSeconds };
  }
  return { isLocked: false, retryAfterSeconds: 0 };
};

/**
 * Ghi nhận 1 lần đăng nhập thất bại và kích hoạt khóa tạm 15 phút nếu chạm ngưỡng 5 lần.
 * @param {string} rawUsername
 * @param {string} [rawSchoolCode]
 * @param {string} [ip]
 * @returns {Promise<{ failedCount: number, isLocked: boolean, remainingAttempts: number }>}
 */
const recordFailedLoginAttempt = async (rawUsername, rawSchoolCode = '', ip = '') => {
  const key = buildIdentifierKey(rawUsername, rawSchoolCode);
  if (!key) return { failedCount: 0, isLocked: false, remainingAttempts: MAX_FAILED_LOGIN_ATTEMPTS };

  const now = new Date();
  const existing = await LoginAttempt.findOne({ identifierKey: key });

  let nextCount = 1;
  if (existing) {
    const lastMs = existing.lastFailedAt ? existing.lastFailedAt.getTime() : 0;
    const withinWindow = now.getTime() - lastMs <= ATTEMPT_WINDOW_MS;
    nextCount = withinWindow ? (existing.failedCount || 0) + 1 : 1;
  }

  const isLocked = nextCount >= MAX_FAILED_LOGIN_ATTEMPTS;
  const lockedUntil = isLocked ? new Date(now.getTime() + LOCKOUT_DURATION_MS) : null;
  const expiresAt = new Date(now.getTime() + Math.max(ATTEMPT_WINDOW_MS, LOCKOUT_DURATION_MS) + 60000);

  await LoginAttempt.findOneAndUpdate(
    { identifierKey: key },
    {
      $set: {
        failedCount: nextCount,
        lastFailedAt: now,
        lockedUntil,
        lastIp: String(ip || '').slice(0, 80),
        expiresAt
      }
    },
    { upsert: true }
  );

  return {
    failedCount: nextCount,
    isLocked,
    remainingAttempts: Math.max(0, MAX_FAILED_LOGIN_ATTEMPTS - nextCount)
  };
};

/**
 * Xóa trạng thái đếm sai ngay sau khi người dùng xác thực mật khẩu đúng hoặc đặt lại mật khẩu thành công.
 * @param {string} rawUsername
 * @param {string} [rawSchoolCode]
 */
const clearFailedLoginAttempts = async (rawUsername, rawSchoolCode = '') => {
  const keys = new Set([
    buildIdentifierKey(rawUsername, rawSchoolCode),
    buildIdentifierKey(rawUsername, '')
  ]);
  const validKeys = [...keys].filter(Boolean);
  if (validKeys.length > 0) {
    await LoginAttempt.deleteMany({ identifierKey: { $in: validKeys } }).catch(() => {});
  }
};

module.exports = {
  MAX_FAILED_LOGIN_ATTEMPTS,
  LOCKOUT_DURATION_MS,
  checkLoginLockoutStatus,
  recordFailedLoginAttempt,
  clearFailedLoginAttempts
};
