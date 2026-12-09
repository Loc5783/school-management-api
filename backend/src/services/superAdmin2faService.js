'use strict';

/**
 * @fileoverview Dịch vụ quản lý Xác thực 2 lớp (2FA TOTP) cho Quản trị Tổng (`PlatformAdmin`).
 *
 * Hỗ trợ:
 * - Mã hóa / giải mã khóa bí mật TOTP bằng AES-256-GCM.
 * - Khởi tạo phiên thử thách MFA dùng 1 lần (`MfaChallenge`, hết hạn sau 5 phút).
 * - Kiểm tra mã OTP 6 chữ số chống phát lại (`lastUsedTotpStep`).
 * - Sinh đường dẫn chuẩn `otpauth://totp/...` để quét mã QR trên Google Authenticator / Microsoft Authenticator.
 */

const crypto = require('crypto');
const PlatformAdmin = require('../models/zone1_system/PlatformAdmin');
const MfaChallenge = require('../models/zone1_system/MfaChallenge');
const PlatformAuditLog = require('../models/zone1_system/PlatformAuditLog');
const {
  generateTotpSecret,
  verifyTotpWithStep,
  encryptTotpSecret,
  decryptTotpSecret
} = require('../saas/utils/totpHelper');
const {
  generateMfaChallengeToken,
  generatePlatformAdminToken,
  verifySaasToken
} = require('../saas/utils/saasJwt');

const resolve2faKeySource = () => {
  const candidates = [
    process.env.PLATFORM_MFA_ENCRYPTION_KEY,
    process.env.PLATFORM_JWT_SECRET,
    process.env.JWT_SECRET,
    'hoanang-platform-superadmin-2fa-fallback-key-2026'
  ];
  const valid = candidates.find((k) => typeof k === 'string' && k.trim().length >= 32);
  return valid || `${String(candidates[0] || 'hoanang')}-extended-32-byte-mfa-key-2026`;
};

const readAdminPlainTotpSecret = (admin) => {
  if (!admin?.totpSecret) return '';
  if (admin.totpSecretIv && admin.totpSecretTag) {
    return decryptTotpSecret(admin.totpSecret, admin.totpSecretIv, admin.totpSecretTag, resolve2faKeySource());
  }
  return String(admin.totpSecret).trim();
};

const issueSuperAdminMfaChallenge = async (admin) => {
  const jti = crypto.randomUUID();
  const challengeToken = generateMfaChallengeToken(admin, '5m', jti);
  await MfaChallenge.create({
    jti,
    adminId: admin._id,
    authVersion: admin.authVersion || 0,
    used: false,
    failedAttempts: 0,
    expiresAt: new Date(Date.now() + 5 * 60 * 1000)
  });

  return {
    success: true,
    mfaRequired: true,
    isSuperAdmin: true,
    challengeToken,
    message: 'Vui lòng nhập mã xác thực 2 lớp (6 chữ số từ ứng dụng Authenticator)'
  };
};

const verifySuperAdminMfaLoginHandler = async (req, res) => {
  try {
    const authHeader = String(req.header('Authorization') || '');
    const bodyChallenge = String(req.body?.challengeToken || '').trim();
    const challengeToken = authHeader.startsWith('Bearer ')
      ? authHeader.replace('Bearer ', '').trim()
      : bodyChallenge;

    if (!challengeToken) {
      return res.status(401).json({
        success: false,
        code: 'MISSING_CHALLENGE_TOKEN',
        message: 'Thiếu phiên xác thực 2 lớp. Vui lòng đăng nhập lại bước 1.'
      });
    }

    const cleanCode = String(req.body?.totpCode || '').trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_OTP_FORMAT',
        message: 'Mã xác thực 2 lớp phải gồm đúng 6 chữ số'
      });
    }

    let decoded;
    try {
      decoded = verifySaasToken(challengeToken, 'PRE_AUTH_MFA_CHALLENGE');
    } catch {
      return res.status(401).json({
        success: false,
        code: 'EXPIRED_OR_INVALID_CHALLENGE',
        message: 'Phiên nhập mã 2 lớp đã hết hạn (5 phút). Vui lòng đăng nhập lại.'
      });
    }

    const challenge = await MfaChallenge.findOne({ jti: decoded.jti, adminId: decoded.sub });
    if (!challenge || challenge.used || challenge.expiresAt < new Date()) {
      return res.status(401).json({
        success: false,
        code: 'CHALLENGE_EXPIRED',
        message: 'Phiên xác thực 2 lớp không còn hiệu lực. Vui lòng đăng nhập lại.'
      });
    }

    if ((challenge.failedAttempts || 0) >= 5) {
      challenge.used = true;
      await challenge.save();
      return res.status(429).json({
        success: false,
        code: 'TOO_MANY_MFA_ATTEMPTS',
        message: 'Nhập sai mã 2 lớp quá 5 lần. Vui lòng đăng nhập lại từ đầu.'
      });
    }

    const admin = await PlatformAdmin.findById(decoded.sub);
    if (!admin || admin.status !== 'active') {
      return res.status(401).json({
        success: false,
        message: 'Tài khoản Quản trị Tổng không hợp lệ hoặc đang bị khóa'
      });
    }

    const secretBase32 = readAdminPlainTotpSecret(admin);
    const { valid, matchedStep } = verifyTotpWithStep(secretBase32, cleanCode);
    if (!valid || (admin.lastUsedTotpStep && matchedStep <= admin.lastUsedTotpStep)) {
      challenge.failedAttempts = (challenge.failedAttempts || 0) + 1;
      if (challenge.failedAttempts >= 5) challenge.used = true;
      await challenge.save();
      return res.status(401).json({
        success: false,
        code: 'INVALID_TOTP_CODE',
        message: 'Mã xác thực 6 chữ số không chính xác hoặc vừa được sử dụng'
      });
    }

    challenge.used = true;
    admin.lastUsedTotpStep = matchedStep;
    await Promise.all([challenge.save(), admin.save()]);

    const token = generatePlatformAdminToken(admin);
    return res.status(200).json({
      success: true,
      message: 'Xác thực 2 lớp thành công',
      isSuperAdmin: true,
      token,
      tenant: null,
      user: {
        _id: admin._id,
        username: admin.username,
        role: 'superadmin',
        platformRole: admin.role,
        twoFactorEnabled: Boolean(admin.twoFactorEnabled),
        profile: {
          fullName: 'Quản trị Tổng Hệ thống (Đa trường)'
        }
      }
    });
  } catch (err) {
    console.error('Lỗi xác thực 2FA SuperAdmin:', err);
    return res.status(500).json({
      success: false,
      message: 'Lỗi hệ thống khi kiểm tra mã xác thực 2 lớp'
    });
  }
};

const buildOtpAuthUri = (username, secretBase32) => {
  const issuer = 'Kindexa';
  const label = encodeURIComponent(`${issuer}:${username}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secretBase32)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
};

const prepareAdminPending2faSecret = async (admin) => {
  const freshSecret = generateTotpSecret(20);
  const encrypted = encryptTotpSecret(freshSecret, resolve2faKeySource());
  admin.pendingTotpSecret = JSON.stringify(encrypted);
  await admin.save();
  return {
    secret: freshSecret,
    otpauthUri: buildOtpAuthUri(admin.username, freshSecret),
    issuer: 'Kindexa',
    accountName: admin.username
  };
};

const activateAdminPending2faSecret = async (admin, totpCode) => {
  if (!admin.pendingTotpSecret) {
    const err = new Error('Vui lòng bấm "Khởi tạo mã QR 2FA" trước khi xác nhận kích hoạt');
    err.statusCode = 400;
    throw err;
  }
  let parsed;
  try {
    parsed = JSON.parse(admin.pendingTotpSecret);
  } catch {
    const err = new Error('Dữ liệu thiết lập 2FA tạm thời không hợp lệ, vui lòng tạo lại mã mới');
    err.statusCode = 400;
    throw err;
  }
  const plainPending = decryptTotpSecret(parsed.encrypted, parsed.iv, parsed.tag, resolve2faKeySource());
  const { valid, matchedStep } = verifyTotpWithStep(plainPending, String(totpCode || '').trim());
  if (!valid) {
    const err = new Error('Mã OTP 6 chữ số không khớp. Vui lòng kiểm tra giờ điện thoại và nhập lại.');
    err.statusCode = 422;
    throw err;
  }

  admin.totpSecret = parsed.encrypted;
  admin.totpSecretIv = parsed.iv;
  admin.totpSecretTag = parsed.tag;
  admin.pendingTotpSecret = '';
  admin.twoFactorEnabled = true;
  admin.lastUsedTotpStep = matchedStep;
  await admin.save();

  await PlatformAuditLog.create({
    actorId: admin._id,
    actorUsername: admin.username,
    action: 'ENABLE_SUPERADMIN_2FA',
    targetType: 'platform_admin',
    targetId: String(admin._id),
    details: { twoFactorEnabled: true }
  });
};

const disableAdmin2fa = async (admin, totpCode) => {
  if (admin.twoFactorEnabled) {
    const plainSecret = readAdminPlainTotpSecret(admin);
    if (plainSecret && totpCode) {
      const { valid } = verifyTotpWithStep(plainSecret, String(totpCode).trim());
      if (!valid) {
        const err = new Error('Mã xác thực 2FA hiện tại không đúng');
        err.statusCode = 401;
        throw err;
      }
    }
  }
  admin.twoFactorEnabled = false;
  admin.pendingTotpSecret = '';
  await admin.save();

  await PlatformAuditLog.create({
    actorId: admin._id,
    actorUsername: admin.username,
    action: 'DISABLE_SUPERADMIN_2FA',
    targetType: 'platform_admin',
    targetId: String(admin._id),
    details: { twoFactorEnabled: false }
  });
};

module.exports = {
  readAdminPlainTotpSecret,
  issueSuperAdminMfaChallenge,
  verifySuperAdminMfaLoginHandler,
  prepareAdminPending2faSecret,
  activateAdminPending2faSecret,
  disableAdmin2fa
};

