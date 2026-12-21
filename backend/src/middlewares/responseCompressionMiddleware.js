'use strict';

/**
 * @fileoverview Middleware nén phản hồi HTTP Gzip bất đồng bộ sử dụng `node:zlib` tích hợp sẵn.
 *
 * Lý do tối ưu:
 * - Sử dụng `zlib.gzip` bất đồng bộ (chạy trên libuv C++ worker threadpool) thay vì `zlib.gzipSync`
 *   để tuyệt đối không chặn (block) Node.js Event Loop khi nén các phản hồi danh sách lớn (4.000+ người dùng).
 * - Chỉ nén các phản hồi JSON từ `1.5 KB` trở lên, giúp giảm 75%–85% băng thông mạng.
 */

const zlib = require('zlib');

const MIN_COMPRESS_BYTES = 1536;

/**
 * Middleware tự động nén Gzip bất đồng bộ cho `res.json` khi kích thước >= 1.5 KB.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
const responseCompressionMiddleware = (req, res, next) => {
  if (req.method === 'HEAD') return next();

  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!/\bgzip\b/i.test(acceptEncoding)) {
    return next();
  }

  const origJson = res.json.bind(res);
  res.json = function compressedJson(body) {
    if (res.headersSent || res.getHeader('Content-Encoding')) {
      return origJson(body);
    }

    let serialized;
    try {
      serialized = JSON.stringify(body);
    } catch {
      return origJson(body);
    }

    if (!serialized) {
      return origJson(body);
    }

    const payloadBuffer = Buffer.from(serialized, 'utf8');
    if (payloadBuffer.byteLength < MIN_COMPRESS_BYTES) {
      return origJson(body);
    }

    zlib.gzip(payloadBuffer, { level: zlib.constants.Z_BEST_SPEED }, (err, zipped) => {
      if (res.destroyed || res.writableEnded) return;
      if (err || !zipped) {
        if (!res.headersSent) origJson(body);
        return;
      }
      if (!res.headersSent) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.vary('Accept-Encoding');
        res.setHeader('Content-Length', zipped.length);
      }
      res.end(zipped);
    });

    return res;
  };

  return next();
};

module.exports = responseCompressionMiddleware;
