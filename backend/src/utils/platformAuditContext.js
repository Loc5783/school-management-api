'use strict';

/**
 * @fileoverview Ngữ cảnh Kiểm toán Cấp Hệ thống (`platformAuditContext`).
 *
 * Sử dụng `AsyncLocalStorage` của Node.js để trích xuất chính xác Địa chỉ IP thực của quản trị viên
 * (hỗ trợ cả sau Reverse Proxy Nginx / Cloudflare / Docker), trình duyệt (`User-Agent`) và Họ tên SuperAdmin,
 * tự động gắn vào mọi bản ghi `PlatformAuditLog` phát sinh trong vòng đời HTTP request.
 */

const { AsyncLocalStorage } = require('async_hooks');

const auditStorage = new AsyncLocalStorage();

/**
 * Chuẩn hóa chuỗi IP (loại bỏ tiền tố IPv4-mapped `::ffff:` và cổng nếu có).
 *
 * @param {string} rawIp
 * @returns {string}
 */
const normalizeIpString = (rawIp = '') => {
  const first = String(rawIp || '').split(',')[0].trim();
  if (!first) return '';
  const strippedV6Map = first.replace(/^::ffff:/i, '');
  if (strippedV6Map === '::1') return '127.0.0.1';
  // Trường hợp IPv4 kèm port "1.2.3.4:54321" từ một số proxy
  const v4WithPort = strippedV6Map.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/);
  if (v4WithPort) return v4WithPort[1];
  return strippedV6Map.slice(0, 64);
};

/**
 * Trích xuất Địa chỉ IP thực của client từ Express Request.
 *
 * @param {import('express').Request} req
 * @returns {string}
 */
const extractClientIp = (req) => {
  if (!req) return '';
  const cfIp = typeof req.header === 'function' ? req.header('CF-Connecting-IP') : req.headers?.['cf-connecting-ip'];
  if (cfIp) return normalizeIpString(cfIp);

  const xff = typeof req.header === 'function' ? req.header('X-Forwarded-For') : req.headers?.['x-forwarded-for'];
  if (xff) return normalizeIpString(xff);

  const realIp = typeof req.header === 'function' ? req.header('X-Real-IP') : req.headers?.['x-real-ip'];
  if (realIp) return normalizeIpString(realIp);

  return normalizeIpString(req.ip || req.socket?.remoteAddress || '');
};

/**
 * Trích xuất chuỗi nhận diện trình duyệt / thiết bị (`User-Agent`).
 *
 * @param {import('express').Request} req
 * @returns {string}
 */
const extractUserAgent = (req) => {
  if (!req) return '';
  const ua = typeof req.header === 'function' ? req.header('User-Agent') : req.headers?.['user-agent'];
  return String(ua || '').trim().slice(0, 240);
};

/**
 * Express Middleware khởi tạo ngữ cảnh IP & User-Agent cho toàn bộ route SuperAdmin.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} _res
 * @param {import('express').NextFunction} next
 */
const platformAuditContextMiddleware = (req, _res, next) => {
  if (auditStorage.getStore()) {
    return next();
  }
  const ctx = {
    ipAddress: extractClientIp(req),
    userAgent: extractUserAgent(req),
    get actorFullName() {
      return req.platformAdmin?.fullName || req.platformAdmin?.profile?.fullName || '';
    }
  };
  req.clientIp = ctx.ipAddress;
  req.clientUserAgent = ctx.userAgent;
  return auditStorage.run(ctx, () => next());
};

/**
 * Đọc ngữ cảnh kiểm toán hiện hành từ `AsyncLocalStorage`.
 *
 * @returns {{ ipAddress: string, userAgent: string, actorFullName: string } | null}
 */
const getPlatformAuditContext = () => auditStorage.getStore() || null;

module.exports = {
  normalizeIpString,
  extractClientIp,
  extractUserAgent,
  platformAuditContextMiddleware,
  getPlatformAuditContext
};
