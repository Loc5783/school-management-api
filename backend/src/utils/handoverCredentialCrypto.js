'use strict';

/**
 * @fileoverview Tiện ích mã hóa đối xứng AES-256-GCM cho mật khẩu khởi tạo trên Phiếu bàn giao tài khoản.
 * - Gắn `tenantId` vào Additional Authenticated Data (AAD) để chống giải mã chéo giữa các trường học.
 * - Mật khẩu mã hóa chỉ phục vụ in/gửi Phiếu bàn giao lần đầu; ngay khi người dùng tự đổi mật khẩu cá nhân,
 *   bản mã hóa khởi tạo sẽ được xóa sạch khỏi cơ sở dữ liệu.
 */

const crypto = require('crypto');
const { resolveRequiredSecretKey } = require('../config/productionSecurityGuard');

function deriveHandoverKey() {
  const secret = resolveRequiredSecretKey({
    envKeys: ['HANDOVER_CREDENTIAL_SECRET', 'DEVICE_CREDENTIAL_SECRET', 'JWT_SECRET'],
    devFallbackKey: 'hoanang-school-handover-slip-secret-key-v1',
    purposeLabel: 'Mã hóa Phiếu bàn giao tài khoản'
  });
  return crypto.createHash('sha256').update(`handover:${secret}`).digest();
}

function resolveAadString(tenantId) {
  return tenantId ? `tenant:${String(tenantId)}` : 'tenant:legacy';
}

/**
 * Mã hóa mật khẩu khởi tạo/cấp lại bằng AES-256-GCM.
 *
 * @param {string | import('mongoose').Types.ObjectId | null} tenantId
 * @param {string} plainPassword
 * @returns {{ iv: string, tag: string, cipherText: string }}
 */
function encryptHandoverPassword(tenantId, plainPassword) {
  if (!plainPassword) {
    return { iv: '', tag: '', cipherText: '' };
  }
  const key = deriveHandoverKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(resolveAadString(tenantId), 'utf8'));

  const encrypted = Buffer.concat([cipher.update(String(plainPassword), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    cipherText: encrypted.toString('base64')
  };
}

/**
 * Giải mã mật khẩu khởi tạo trên Phiếu bàn giao theo đúng ngữ cảnh `tenantId`.
 *
 * @param {string | import('mongoose').Types.ObjectId | null} tenantId
 * @param {{ iv?: string, tag?: string, cipherText?: string } | null | undefined} encryptedObj
 * @returns {string} Chuỗi mật khẩu gốc hoặc `''` nếu đã bị xóa / không hợp lệ
 */
function decryptHandoverPassword(tenantId, encryptedObj) {
  if (
    !encryptedObj ||
    !encryptedObj.iv ||
    !encryptedObj.tag ||
    !encryptedObj.cipherText
  ) {
    return '';
  }
  try {
    const key = deriveHandoverKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(encryptedObj.iv, 'base64')
    );
    decipher.setAAD(Buffer.from(resolveAadString(tenantId), 'utf8'));
    decipher.setAuthTag(Buffer.from(encryptedObj.tag, 'base64'));

    return Buffer.concat([
      decipher.update(Buffer.from(encryptedObj.cipherText, 'base64')),
      decipher.final()
    ]).toString('utf8');
  } catch {
    return '';
  }
}

module.exports = {
  encryptHandoverPassword,
  decryptHandoverPassword
};

