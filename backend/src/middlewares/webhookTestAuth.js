'use strict';

/**
 * @fileoverview Middleware xác thực bắt buộc (Fail-Closed) cho endpoint Webhook máy quét điểm danh & chấm công.
 *
 * Quy tắc an toàn thông tin (chống giả mạo điểm danh trẻ từ bên ngoài):
 * 1. Mọi gói tin `POST` gửi tới `/api/attendance/webhook/*`, `/api/timekeeping/webhook/*`, `/api/webhooks/timekeeping/*`
 *    BẮT BUỘC phải xuất trình tối thiểu 1 trong 3 bằng chứng xác thực hợp lệ:
 *    - Khóa bí mật Webhook riêng của Trường (`Tenant.webhookSecret`) qua URL `/token/:token`, query `?token=...`, hoặc Header `X-Webhook-Token`.
 *    - Khóa API riêng của từng Thiết bị đã đăng ký (`TimekeepingDevice.apiKeyHash`) qua Header `X-Device-Api-Key`, `Authorization: Bearer ...` hoặc `?apiKey=...`.
 *    - Chữ ký số `HMAC-SHA256` (`X-Webhook-Signature` / `X-Connector-Signature`) ký bởi Bộ trung chuyển LAN (Local Connector) bằng `Tenant.webhookSecret`.
 *    - (Hoặc khóa tổng hệ thống `process.env.TIMEKEEPING_WEBHOOK_TOKEN` nếu quản trị hạ tầng cấu hình).
 * 2. Không có bất kỳ chế độ fail-open nào cho phép gói tin `POST` không xác thực lọt qua.
 */

const crypto = require('crypto');
const mongoose = require('mongoose');
const Tenant = require('../models/zone1_system/Tenant');
const TimekeepingDevice = require('../models/zone2_hr/TimekeepingDevice');

/**
 * So sánh 2 chuỗi bí mật theo thời gian hằng số để chống tấn công dò ký tự (timing attack).
 *
 * @param {string} provided
 * @param {string} expected
 * @returns {boolean}
 */
const isTokenEqualSafe = (provided, expected) => {
  if (!provided || !expected) return false;
  const providedHash = crypto.createHash('sha256').update(String(provided)).digest();
  const expectedHash = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(providedHash, expectedHash);
};

/**
 * Trích xuất Buffer nguyên bản để kiểm tra chữ ký HMAC-SHA256 từ Local Connector.
 *
 * @param {import('express').Request} req
 * @returns {Buffer}
 */
const resolveRawPayloadBuffer = (req) => {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return Buffer.from(req.body, 'utf8');
  if (req.body && typeof req.body === 'object') return Buffer.from(JSON.stringify(req.body), 'utf8');
  return Buffer.alloc(0);
};

/**
 * Middleware xác thực Fail-Closed cho các đường dẫn Webhook máy quét.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
const webhookTestAuth = async (req, res, next) => {
  try {
    // Cho phép GET ping kiểm tra kết nối mạng (chỉ trả trạng thái endpoint, không ghi dữ liệu điểm danh)
    if (req.method === 'GET' || req.method === 'HEAD') {
      return next();
    }

    const configuredEnvToken = String(process.env.TIMEKEEPING_WEBHOOK_TOKEN || '').trim();
    const providedToken = String(
      req.params?.token ||
      req.query?.token ||
      req.query?.webhookToken ||
      req.header('X-Webhook-Token') ||
      ''
    ).trim();

    const rawAuthHeader = String(req.header('Authorization') || '').trim();
    const bearerKey = /^Bearer\s+/i.test(rawAuthHeader) ? rawAuthHeader.replace(/^Bearer\s+/i, '').trim() : '';
    const providedApiKey = String(
      req.header('X-Device-Api-Key') ||
      req.query?.apiKey ||
      bearerKey ||
      ''
    ).trim();

    const rawSignature = String(
      req.header('X-Webhook-Signature') ||
      req.header('X-Connector-Signature') ||
      ''
    ).trim().replace(/^sha256=/i, '');

    const rawSchoolCode = String(
      req.params?.schoolCode ||
      req.query?.schoolCode ||
      req.header('X-School-Code') ||
      ''
    ).trim().toUpperCase();

    // 1. Kiểm tra khóa môi trường tổng (nếu được cấu hình tường minh trên máy chủ)
    if (configuredEnvToken && providedToken && isTokenEqualSafe(providedToken, configuredEnvToken)) {
      req.webhookAuthSource = 'ENV_TOKEN';
      return next();
    }

    if (mongoose.connection.readyState === 1) {
      // 2. Kiểm tra khóa API riêng của từng Thiết bị đã đăng ký (`TimekeepingDevice.apiKeyHash`)
      const candidateDeviceKey = providedApiKey || providedToken;
      if (candidateDeviceKey && candidateDeviceKey.length >= 12) {
        const keyHash = crypto.createHash('sha256').update(candidateDeviceKey).digest('hex');
        const matchedDevice = await TimekeepingDevice.findOne({ apiKeyHash: keyHash, enabled: true }).lean();
        if (matchedDevice) {
          if (rawSchoolCode && matchedDevice.tenantId) {
            const devTenant = await Tenant.findById(matchedDevice.tenantId).select('_id code status').lean();
            if (!devTenant || devTenant.status !== 'active' || devTenant.code !== rawSchoolCode) {
              return res.status(403).json({
                success: false,
                code: 'DEVICE_TENANT_MISMATCH',
                message: 'Khóa thiết bị không thuộc về mã trường học trên đường dẫn Webhook.'
              });
            }
            req.authenticatedTenant = devTenant;
          }
          req.authenticatedDevice = matchedDevice;
          req.authenticatedTenantId = matchedDevice.tenantId || null;
          req.webhookAuthSource = 'DEVICE_API_KEY';
          return next();
        }
      }

      // 3. Kiểm tra Khóa bí mật Webhook của Trường (`Tenant.webhookSecret`) hoặc Chữ ký số HMAC-SHA256
      if (rawSchoolCode) {
        const tenant = await Tenant.findOne({ code: rawSchoolCode, status: 'active' })
          .select('_id code name status webhookSecret')
          .lean();

        if (tenant?.webhookSecret) {
          if (providedToken && isTokenEqualSafe(providedToken, tenant.webhookSecret)) {
            req.authenticatedTenant = tenant;
            req.authenticatedTenantId = tenant._id;
            req.webhookAuthSource = 'TENANT_WEBHOOK_SECRET';
            return next();
          }

          if (rawSignature && /^[a-f0-9]{64}$/i.test(rawSignature)) {
            const payloadBuf = resolveRawPayloadBuffer(req);
            const expectedSig = crypto
              .createHmac('sha256', tenant.webhookSecret)
              .update(payloadBuf)
              .digest('hex');
            if (isTokenEqualSafe(rawSignature.toLowerCase(), expectedSig.toLowerCase())) {
              req.authenticatedTenant = tenant;
              req.authenticatedTenantId = tenant._id;
              req.webhookAuthSource = 'TENANT_HMAC_SHA256';
              return next();
            }
          }
        }
      }
    }

    return res.status(401).json({
      success: false,
      code: 'WEBHOOK_UNAUTHORIZED',
      message: 'Từ chối nhận dữ liệu máy quét: Yêu cầu bắt buộc kèm khóa xác thực thiết bị hoặc chữ ký hợp lệ.'
    });
  } catch (err) {
    console.error('[Webhook Auth Error]:', err.message);
    return res.status(500).json({
      success: false,
      code: 'WEBHOOK_AUTH_INTERNAL_ERROR',
      message: 'Lỗi kiểm tra xác thực thiết bị máy quét'
    });
  }
};

module.exports = webhookTestAuth;
