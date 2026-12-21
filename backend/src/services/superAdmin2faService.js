'use strict';

/**
 * @fileoverview Dịch vụ quản lý Xác thực 2 lớp (2FA) Đa Phương thức cho Quản trị Tổng (`PlatformAdmin`).
 *
 * Hỗ trợ song song 2 phương thức bảo mật độc lập hoặc kết hợp:
 * 1. Gửi mã OTP 6 chữ số về Gmail cá nhân (`email`) — tiện lợi, không phụ thuộc đồng hồ điện thoại.
 * 2. Ứng dụng Authenticator Quét mã QR (`totp` — Google / Microsoft Authenticator / Authy) với cửa sổ ±60 giây.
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
const {
  maskEmailAddress,
  sendSuperAdminOtpEmail
} = require('./systemEmailService');
const { resolveRequiredSecretKey } = require('../config/productionSecurityGuard');

const EMAIL_OTP_TTL_MS = 5 * 60 * 1000;
const EMAIL_RESEND_COOLDOWN_MS = 30 * 1000;
const TOTP_VERIFY_WINDOW_STEPS = 2; // Chấp nhận lệch ±60 giây để tránh lỗi lệch nhẹ đồng hồ điện thoại

const resolve2faKeySource = () =>
  resolveRequiredSecretKey({
    envKeys: ['PLATFORM_MFA_ENCRYPTION_KEY', 'PLATFORM_JWT_SECRET', 'JWT_SECRET'],
    devFallbackKey: 'hoanang-platform-superadmin-2fa-fallback-key-2026',
    purposeLabel: 'Mã hóa khóa 2FA Quản trị Tổng'
  });

const hashEmailOtp = (code) =>
  crypto.createHash('sha256').update(`kindexa-mfa-otp:${String(code).trim()}`).digest('hex');

const generateSixDigitOtp = () => String(crypto.randomInt(100000, 1000000));

const verifyEmailOtpHash = (expectedHash, candidateCode) => {
  if (!expectedHash || !/^\d{6}$/.test(String(candidateCode || '').trim())) return false;
  const actualHash = hashEmailOtp(candidateCode);
  if (actualHash.length !== expectedHash.length) return false;
  return crypto.timingSafeEqual(Buffer.from(actualHash, 'utf8'), Buffer.from(expectedHash, 'utf8'));
};

const readAdminPlainTotpSecret = (admin) => {
  if (!admin?.totpSecret) return '';
  if (admin.totpSecretIv && admin.totpSecretTag) {
    return decryptTotpSecret(admin.totpSecret, admin.totpSecretIv, admin.totpSecretTag, resolve2faKeySource());
  }
  return String(admin.totpSecret).trim();
};

const resolveAdminAvailable2faMethods = (admin) => {
  const methods = [];
  const hasEncryptedOrConfiguredTotp = Boolean(
    admin?.totpEnabled ||
    (admin?.twoFactorEnabled && admin?.twoFactorMethod !== 'email' && admin?.totpSecret)
  );
  const hasVerifiedEmailOtp = Boolean(
    admin?.email && (admin?.emailOtpEnabled || (admin?.twoFactorEnabled && admin?.twoFactorMethod === 'email'))
  );

  if (hasVerifiedEmailOtp) methods.push('email');
  if (hasEncryptedOrConfiguredTotp) methods.push('totp');

  // Tương thích ngược với tài khoản cũ chỉ có cờ twoFactorEnabled = true
  if (methods.length === 0 && admin?.twoFactorEnabled) {
    if (admin?.twoFactorMethod === 'email' && admin?.email) methods.push('email');
    else methods.push('totp');
  }
  return methods;
};

const buildSuperAdminUserDto = (admin) => {
  const availableMethods = resolveAdminAvailable2faMethods(admin);
  const twoFactorEnabled = Boolean(admin.twoFactorEnabled);
  return {
    _id: admin._id,
    username: admin.username,
    email: admin.email || '',
    role: 'superadmin',
    platformRole: admin.role,
    twoFactorEnabled,
    twoFactorRequired: true,
    twoFactorSetupRequired: !twoFactorEnabled,
    twoFactorMethod: admin.twoFactorMethod || 'totp',
    totpEnabled: availableMethods.includes('totp'),
    emailOtpEnabled: availableMethods.includes('email'),
    availableTwoFactorMethods: availableMethods,
    profile: {
      fullName: admin.fullName || 'Quản trị Tổng Hệ thống (Đa trường)',
      email: admin.email || ''
    }
  };
};

/**
 * Khởi tạo phiên thử thách MFA khi SuperAdmin đăng nhập bước 1 thành công.
 * Nếu phương thức ưu tiên là `email`, tự động sinh mã 6 chữ số và gửi ngay về Gmail của SuperAdmin.
 */
const issueSuperAdminMfaChallenge = async (admin) => {
  const availableMethods = resolveAdminAvailable2faMethods(admin);
  let activeMethod =
    admin.twoFactorMethod === 'email' && admin.email && availableMethods.includes('email')
      ? 'email'
      : availableMethods.includes('totp')
        ? 'totp'
        : availableMethods[0] || 'totp';

  let emailOtpHash = '';
  let lastEmailSentAt = null;
  let emailFallbackNotice = '';

  if (activeMethod === 'email' && admin.email) {
    const otpCode = generateSixDigitOtp();
    try {
      await sendSuperAdminOtpEmail({
        toEmail: admin.email,
        username: admin.username,
        otpCode,
        purposeLabel: 'Đăng nhập Trung tâm Quản trị Đa Trường'
      });
      emailOtpHash = hashEmailOtp(otpCode);
      lastEmailSentAt = new Date();
    } catch (mailErr) {
      // Nếu tài khoản đồng thời có Authenticator QR thì tự chuyển dự phòng sang TOTP để không khóa cứng đăng nhập
      if (availableMethods.includes('totp')) {
        activeMethod = 'totp';
        emailFallbackNotice = ` (Tạm chuyển sang mã ứng dụng Authenticator do gửi Gmail báo lỗi: ${mailErr.message})`;
      } else {
        throw mailErr;
      }
    }
  }

  const jti = crypto.randomUUID();
  const challengeToken = generateMfaChallengeToken(admin, '5m', jti);
  await MfaChallenge.create({
    jti,
    adminId: admin._id,
    authVersion: admin.authVersion || 0,
    method: activeMethod,
    emailOtpHash,
    lastEmailSentAt,
    used: false,
    failedAttempts: 0,
    expiresAt: new Date(Date.now() + EMAIL_OTP_TTL_MS)
  });

  const maskedEmail = admin.email ? maskEmailAddress(admin.email) : '';
  return {
    success: true,
    mfaRequired: true,
    isSuperAdmin: true,
    mfaMethod: activeMethod,
    availableMethods,
    maskedEmail,
    challengeToken,
    message:
      activeMethod === 'email'
        ? `Mã xác thực 6 chữ số đã được gửi tới Gmail ${maskedEmail}. Vui lòng kiểm tra hộp thư và nhập mã trong 5 phút.`
        : `Vui lòng nhập mã xác thực 2 lớp (6 chữ số từ ứng dụng Authenticator)${emailFallbackNotice}`
  };
};

const extractChallengeFromReq = async (req, res) => {
  const authHeader = String(req.header('Authorization') || '');
  const bodyChallenge = String(req.body?.challengeToken || '').trim();
  const challengeToken = authHeader.startsWith('Bearer ')
    ? authHeader.replace('Bearer ', '').trim()
    : bodyChallenge;

  if (!challengeToken) {
    res.status(401).json({
      success: false,
      code: 'MISSING_CHALLENGE_TOKEN',
      message: 'Thiếu phiên xác thực 2 lớp. Vui lòng đăng nhập lại bước 1.'
    });
    return null;
  }

  let decoded;
  try {
    decoded = verifySaasToken(challengeToken, 'PRE_AUTH_MFA_CHALLENGE');
  } catch {
    res.status(401).json({
      success: false,
      code: 'EXPIRED_OR_INVALID_CHALLENGE',
      message: 'Phiên nhập mã 2 lớp đã hết hạn (5 phút). Vui lòng đăng nhập lại.'
    });
    return null;
  }

  const challenge = await MfaChallenge.findOne({ jti: decoded.jti, adminId: decoded.sub });
  if (!challenge || challenge.used || challenge.expiresAt < new Date()) {
    res.status(401).json({
      success: false,
      code: 'CHALLENGE_EXPIRED',
      message: 'Phiên xác thực 2 lớp không còn hiệu lực. Vui lòng đăng nhập lại.'
    });
    return null;
  }

  if ((challenge.failedAttempts || 0) >= 5) {
    challenge.used = true;
    await challenge.save();
    res.status(429).json({
      success: false,
      code: 'TOO_MANY_MFA_ATTEMPTS',
      message: 'Nhập sai mã 2 lớp quá 5 lần. Vui lòng đăng nhập lại từ đầu.'
    });
    return null;
  }

  const admin = await PlatformAdmin.findById(decoded.sub);
  if (!admin || admin.status !== 'active') {
    res.status(401).json({
      success: false,
      message: 'Tài khoản Quản trị Tổng không hợp lệ hoặc đang bị khóa'
    });
    return null;
  }

  return { challenge, admin };
};

/**
 * Gửi (hoặc gửi lại) mã OTP 6 chữ số về Gmail của SuperAdmin trong bước đăng nhập MFA.
 */
const sendLoginMfaEmailCodeHandler = async (req, res) => {
  try {
    const ctx = await extractChallengeFromReq(req, res);
    if (!ctx) return;
    const { challenge, admin } = ctx;

    if (!admin.email) {
      return res.status(422).json({
        success: false,
        message: 'Tài khoản SuperAdmin chưa khai báo địa chỉ Gmail cá nhân để nhận mã.'
      });
    }

    if (
      challenge.lastEmailSentAt &&
      Date.now() - new Date(challenge.lastEmailSentAt).getTime() < EMAIL_RESEND_COOLDOWN_MS
    ) {
      const waitSec = Math.ceil(
        (EMAIL_RESEND_COOLDOWN_MS - (Date.now() - new Date(challenge.lastEmailSentAt).getTime())) / 1000
      );
      return res.status(429).json({
        success: false,
        code: 'EMAIL_OTP_COOLDOWN',
        message: `Vui lòng đợi ${waitSec} giây trước khi yêu cầu gửi lại mã mới về Gmail.`
      });
    }

    const otpCode = generateSixDigitOtp();
    await sendSuperAdminOtpEmail({
      toEmail: admin.email,
      username: admin.username,
      otpCode,
      purposeLabel: 'Đăng nhập Trung tâm Quản trị Đa Trường'
    });

    challenge.method = 'email';
    challenge.emailOtpHash = hashEmailOtp(otpCode);
    challenge.lastEmailSentAt = new Date();
    challenge.expiresAt = new Date(Date.now() + EMAIL_OTP_TTL_MS);
    await challenge.save();

    const maskedEmail = maskEmailAddress(admin.email);
    return res.status(200).json({
      success: true,
      mfaMethod: 'email',
      maskedEmail,
      message: `Đã gửi mã xác thực 6 chữ số mới tới Gmail ${maskedEmail}.`
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      success: false,
      code: err.code || 'EMAIL_OTP_SEND_ERROR',
      message: err.message || 'Không thể gửi mã xác thực về Gmail'
    });
  }
};

const verifySuperAdminMfaLoginHandler = async (req, res) => {
  try {
    const cleanCode = String(req.body?.totpCode || '').trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_OTP_FORMAT',
        message: 'Mã xác thực 2 lớp phải gồm đúng 6 chữ số'
      });
    }

    const ctx = await extractChallengeFromReq(req, res);
    if (!ctx) return;
    const { challenge, admin } = ctx;

    const requestedMethod = req.body?.method === 'email' || req.body?.method === 'totp'
      ? req.body.method
      : challenge.method || 'totp';
    const availableMethods = resolveAdminAvailable2faMethods(admin);

    let verifiedOk = false;
    let matchedTotpStep = null;

    // 1. Kiểm tra theo mã OTP Gmail nếu phiên đang có emailOtpHash
    if ((requestedMethod === 'email' || challenge.emailOtpHash) && verifyEmailOtpHash(challenge.emailOtpHash, cleanCode)) {
      verifiedOk = true;
    }

    // 2. Kiểm tra theo mã TOTP ứng dụng Authenticator nếu tài khoản có bật TOTP
    if (!verifiedOk && availableMethods.includes('totp')) {
      const secretBase32 = readAdminPlainTotpSecret(admin);
      const { valid, matchedStep } = verifyTotpWithStep(secretBase32, cleanCode, TOTP_VERIFY_WINDOW_STEPS);
      if (valid && (!admin.lastUsedTotpStep || matchedStep > admin.lastUsedTotpStep)) {
        verifiedOk = true;
        matchedTotpStep = matchedStep;
      }
    }

    if (!verifiedOk) {
      challenge.failedAttempts = (challenge.failedAttempts || 0) + 1;
      if (challenge.failedAttempts >= 5) challenge.used = true;
      await challenge.save();
      return res.status(401).json({
        success: false,
        code: 'INVALID_TOTP_CODE',
        message:
          requestedMethod === 'email'
            ? 'Mã xác thực 6 chữ số từ Gmail không chính xác hoặc đã hết hạn'
            : 'Mã xác thực 6 chữ số không chính xác hoặc vừa được sử dụng'
      });
    }

    challenge.used = true;
    challenge.usedAt = new Date();
    if (matchedTotpStep != null) {
      admin.lastUsedTotpStep = matchedTotpStep;
    }
    await Promise.all([challenge.save(), admin.save()]);

    const token = generatePlatformAdminToken(admin);
    return res.status(200).json({
      success: true,
      message: 'Xác thực 2 lớp thành công',
      isSuperAdmin: true,
      token,
      tenant: null,
      user: buildSuperAdminUserDto(admin)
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
  const { valid, matchedStep } = verifyTotpWithStep(
    plainPending,
    String(totpCode || '').trim(),
    TOTP_VERIFY_WINDOW_STEPS
  );
  if (!valid) {
    const err = new Error('Mã OTP 6 chữ số không khớp. Vui lòng kiểm tra giờ điện thoại (hoặc chuyển sang nhận mã qua Gmail) và nhập lại.');
    err.statusCode = 422;
    throw err;
  }

  admin.totpSecret = parsed.encrypted;
  admin.totpSecretIv = parsed.iv;
  admin.totpSecretTag = parsed.tag;
  admin.pendingTotpSecret = '';
  admin.totpEnabled = true;
  admin.twoFactorEnabled = true;
  admin.twoFactorMethod = 'totp';
  admin.lastUsedTotpStep = matchedStep;
  await admin.save();

  await PlatformAuditLog.create({
    actorId: admin._id,
    actorUsername: admin.username,
    action: 'ENABLE_SUPERADMIN_2FA',
    targetType: 'platform_admin',
    targetId: String(admin._id),
    details: { twoFactorEnabled: true, method: 'totp' }
  });

  return buildSuperAdminUserDto(admin);
};

/**
 * Khởi tạo thiết lập 2FA qua Gmail: gửi mã OTP 6 chữ số xác minh tới địa chỉ Gmail cá nhân của SuperAdmin.
 */
const prepareAdminEmail2faSetup = async (admin, targetEmail) => {
  const cleanEmail = String(targetEmail || admin.email || '').trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw Object.assign(new Error('Vui lòng nhập địa chỉ Gmail hợp lệ để nhận mã bảo mật 6 chữ số'), { statusCode: 422 });
  }

  const duplicateEmail = await PlatformAdmin.exists({
    email: cleanEmail,
    _id: { $ne: admin._id }
  });
  if (duplicateEmail) {
    throw Object.assign(new Error('Địa chỉ Gmail này đã được gắn cho một tài khoản Quản trị Tổng khác'), { statusCode: 409 });
  }

  const otpCode = generateSixDigitOtp();
  await sendSuperAdminOtpEmail({
    toEmail: cleanEmail,
    username: admin.username,
    otpCode,
    purposeLabel: 'Kích hoạt Xác thực 2 lớp (2FA) qua Gmail'
  });

  admin.pendingEmailAddress = cleanEmail;
  admin.pendingEmailOtpHash = hashEmailOtp(otpCode);
  admin.pendingEmailOtpExpiresAt = new Date(Date.now() + EMAIL_OTP_TTL_MS);
  await admin.save();

  return {
    email: cleanEmail,
    maskedEmail: maskEmailAddress(cleanEmail),
    expiresInSeconds: 300
  };
};

/**
 * Xác nhận mã 6 chữ số từ Gmail và chính thức bật Xác thực 2 lớp qua Gmail cho SuperAdmin.
 */
const activateAdminEmail2fa = async (admin, otpCode) => {
  const cleanCode = String(otpCode || '').trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    throw Object.assign(new Error('Vui lòng nhập đúng mã xác thực gồm 6 chữ số từ hộp thư Gmail'), { statusCode: 400 });
  }
  if (!admin.pendingEmailOtpHash || !admin.pendingEmailAddress || !admin.pendingEmailOtpExpiresAt) {
    throw Object.assign(new Error('Vui lòng bấm "Gửi mã xác thực về Gmail" trước khi kích hoạt'), { statusCode: 400 });
  }
  if (new Date(admin.pendingEmailOtpExpiresAt) < new Date()) {
    throw Object.assign(new Error('Mã xác thực Gmail đã hết hạn (5 phút). Vui lòng bấm gửi lại mã mới.'), { statusCode: 422 });
  }
  if (!verifyEmailOtpHash(admin.pendingEmailOtpHash, cleanCode)) {
    throw Object.assign(new Error('Mã xác thực 6 chữ số không chính xác. Vui lòng kiểm tra email mới nhất trong hộp thư Gmail.'), { statusCode: 422 });
  }

  admin.email = admin.pendingEmailAddress;
  admin.pendingEmailAddress = '';
  admin.pendingEmailOtpHash = '';
  admin.pendingEmailOtpExpiresAt = null;
  admin.emailOtpEnabled = true;
  admin.twoFactorEnabled = true;
  admin.twoFactorMethod = 'email';
  await admin.save();

  await PlatformAuditLog.create({
    actorId: admin._id,
    actorUsername: admin.username,
    action: 'ENABLE_SUPERADMIN_2FA',
    targetType: 'platform_admin',
    targetId: String(admin._id),
    details: { twoFactorEnabled: true, method: 'email', email: maskEmailAddress(admin.email) }
  });

  return buildSuperAdminUserDto(admin);
};

/**
 * Chuyển đổi phương thức 2FA ưu tiên khi đăng nhập (`email` hoặc `totp`).
 */
const switchAdmin2faMethod = async (admin, nextMethod) => {
  if (!['email', 'totp'].includes(nextMethod)) {
    throw Object.assign(new Error('Phương thức xác thực 2 lớp không hợp lệ'), { statusCode: 422 });
  }
  const available = resolveAdminAvailable2faMethods(admin);
  if (!available.includes(nextMethod)) {
    throw Object.assign(
      new Error(
        nextMethod === 'email'
          ? 'Bạn chưa kích hoạt xác thực qua Gmail. Vui lòng gửi mã xác minh Gmail trước.'
          : 'Bạn chưa kích hoạt ứng dụng Authenticator QR. Vui lòng quét mã QR trước.'
      ),
      { statusCode: 422 }
    );
  }
  admin.twoFactorMethod = nextMethod;
  admin.twoFactorEnabled = true;
  await admin.save();
  return buildSuperAdminUserDto(admin);
};

/**
 * Trường "thật": đang hoạt động và không ở gói dùng thử. Khi đã có trường thật, tài khoản Quản trị Tổng
 * (vào được mọi trường qua phiên hỗ trợ) không được phép tắt xác thực 2 lớp.
 */
const hasLiveTenants = async () => {
  const Tenant = require('../models/zone1_system/Tenant');
  return Boolean(await Tenant.exists({ status: 'active', subscriptionPlan: { $ne: 'trial' } }));
};

const disableAdmin2fa = async (admin, totpCode) => {
  const strictEnforce = process.env.SUPERADMIN_ENFORCE_2FA === 'true';
  if (admin.twoFactorEnabled) {
    if (strictEnforce && (await hasLiveTenants())) {
      const err = new Error('Hệ thống đã có trường đang hoạt động: không được tắt Xác thực 2 lớp của Quản trị Tổng. Có thể đổi phương thức (Ứng dụng / Gmail) thay vì tắt.');
      err.statusCode = 409;
      err.code = 'SUPERADMIN_2FA_REQUIRED';
      throw err;
    }
    // Bắt buộc mã 2FA hiện tại: chỉ mật khẩu là không đủ để gỡ lớp bảo vệ thứ hai.
    const clean = String(totpCode || '').trim();
    if (!/^\d{6}$/.test(clean)) {
      const err = new Error('Vui lòng nhập mã xác thực 2 lớp hiện tại (6 chữ số) để tắt 2FA');
      err.statusCode = 400;
      throw err;
    }
    const available = resolveAdminAvailable2faMethods(admin);
    let verified = false;
    if (available.includes('totp')) {
      const plainSecret = readAdminPlainTotpSecret(admin);
      if (plainSecret) verified = verifyTotpWithStep(plainSecret, clean, TOTP_VERIFY_WINDOW_STEPS).valid;
    }
    const emailOtpStillValid = admin.pendingEmailOtpHash
      && admin.pendingEmailOtpExpiresAt
      && new Date(admin.pendingEmailOtpExpiresAt) >= new Date();
    if (!verified && emailOtpStillValid && verifyEmailOtpHash(admin.pendingEmailOtpHash, clean)) {
      verified = true;
    }
    if (!verified) {
      const err = new Error('Mã xác thực 2FA hiện tại không đúng hoặc đã hết hạn');
      err.statusCode = 401;
      throw err;
    }
  }

  admin.twoFactorEnabled = false;
  admin.totpEnabled = false;
  admin.emailOtpEnabled = false;
  admin.pendingTotpSecret = '';
  admin.pendingEmailOtpHash = '';
  admin.pendingEmailOtpExpiresAt = null;
  await admin.save();

  await PlatformAuditLog.create({
    actorId: admin._id,
    actorUsername: admin.username,
    action: 'DISABLE_SUPERADMIN_2FA',
    targetType: 'platform_admin',
    targetId: String(admin._id),
    details: { twoFactorEnabled: false }
  });

  return buildSuperAdminUserDto(admin);
};

module.exports = {
  readAdminPlainTotpSecret,
  resolveAdminAvailable2faMethods,
  buildSuperAdminUserDto,
  issueSuperAdminMfaChallenge,
  sendLoginMfaEmailCodeHandler,
  verifySuperAdminMfaLoginHandler,
  prepareAdminPending2faSecret,
  activateAdminPending2faSecret,
  prepareAdminEmail2faSetup,
  activateAdminEmail2fa,
  switchAdmin2faMethod,
  disableAdmin2fa
};
