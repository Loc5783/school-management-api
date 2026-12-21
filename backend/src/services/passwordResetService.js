'use strict';

/**
 * @fileoverview Dịch vụ Khôi phục Mật khẩu ("Quên mật khẩu") Không Lộ Tài khoản (`passwordResetService.js`) — [P0-6].
 *
 * Bảo mật cốt lõi:
 * 1. `requestPasswordResetHandler`: LUÔN trả về cùng một mã HTTP 200 và cùng một thông điệp chung
 *    dù tài khoản có tồn tại hay không, đang bị khóa hay chưa khai báo Email — triệt tiêu hoàn toàn lỗi
 *    dò danh sách tài khoản (Account Enumeration).
 * 2. Mã khôi phục gồm 6 chữ số sinh bằng CSPRNG, băm một chiều SHA-256 trước khi lưu, hiệu lực 15 phút,
 *    tự hủy sau 5 lần nhập sai mã.
 * 3. `confirmPasswordResetHandler`: Kiểm tra mật khẩu mới theo `validatePasswordPolicy` (>= 10 ký tự,
 *    Admin Tổng >= 12 ký tự, không trùng username/email, không nằm trong danh sách mật khẩu phổ biến),
 *    nâng `authVersion` để thu hồi toàn bộ phiên cũ và xóa trạng thái khóa tạm `LoginAttempt`.
 */

const crypto = require('crypto');
const User = require('../models/zone1_system/User');
const Employee = require('../models/zone2_hr/Employee');
const PlatformAdmin = require('../models/zone1_system/PlatformAdmin');
const PasswordResetRequest = require('../models/zone1_system/PasswordResetRequest');
const AuditLog = require('../models/zone1_system/AuditLog');
const PlatformAuditLog = require('../models/zone1_system/PlatformAuditLog');
const { hashPassword } = require('../utils/passwordHash');
const { validatePasswordPolicy } = require('../utils/passwordPolicy');
const { clearFailedLoginAttempts } = require('./loginAttemptShieldService');
const {
  EMAIL_PATTERN,
  escapeRegex,
  normalizeAccountEmail,
  normalizeLoginUsername,
  buildFlexibleUserLoginOr,
  scoreUserIdentifierMatch
} = require('./accountIdentityService');
const { sendSystemEmail } = require('./systemEmailService');

const RESET_OTP_TTL_MS = 15 * 60 * 1000;
const RESET_RESEND_COOLDOWN_MS = 30 * 1000;
const MAX_RESET_VERIFY_ATTEMPTS = 5;

const NON_ENUMERATING_RESET_MESSAGE =
  'Nếu thông tin khớp với tài khoản đã đăng ký Email trên hệ thống, mã khôi phục gồm 6 chữ số (hiệu lực 15 phút) đã được gửi tới hộp thư. Trường hợp tài khoản chưa gắn Email, vui lòng liên hệ Quản trị nhà trường để nhận Phiếu cấp lại mật khẩu.';

const hashResetCode = (code) =>
  crypto.createHash('sha256').update(`kindexa-pwd-reset:${String(code).trim()}`).digest('hex');

const verifyResetCodeConstantTime = (expectedHash, candidateCode) => {
  const clean = String(candidateCode || '').trim();
  if (!expectedHash || !/^\d{6}$/.test(clean)) return false;
  const actual = hashResetCode(clean);
  if (actual.length !== expectedHash.length) return false;
  return crypto.timingSafeEqual(Buffer.from(actual, 'utf8'), Buffer.from(expectedHash, 'utf8'));
};

const generateSixDigitResetCode = () => String(crypto.randomInt(100000, 1000000));

/**
 * Dò tài khoản đích (PlatformAdmin hoặc User trường học) theo `username` / `email` / `SĐT`.
 */
const resolveResetTargetAccount = async (rawIdentifier) => {
  const cleanInput = normalizeLoginUsername(rawIdentifier, { stripLeadingAt: true });
  if (!cleanInput) return null;

  const lowerEmail = cleanInput.includes('@') ? normalizeAccountEmail(cleanInput) : '';
  const emailRegex = lowerEmail && EMAIL_PATTERN.test(lowerEmail)
    ? new RegExp(`^${escapeRegex(lowerEmail)}$`, 'i')
    : null;

  const platformAdmin = await PlatformAdmin.findOne({
    status: 'active',
    $or: [
      { username: new RegExp(`^${escapeRegex(cleanInput)}$`, 'i') },
      ...(emailRegex ? [{ email: emailRegex }] : [])
    ]
  });

  if (platformAdmin) {
    const adminEmail = normalizeAccountEmail(platformAdmin.email);
    return {
      accountKind: 'platform_admin',
      doc: platformAdmin,
      tenantId: null,
      email: EMAIL_PATTERN.test(adminEmail) ? adminEmail : ''
    };
  }

  const userOr = [...buildFlexibleUserLoginOr(cleanInput)];
  if (emailRegex) {
    const empMatches = await Employee.find({ email: emailRegex, userId: { $ne: null } })
      .select('userId')
      .limit(10)
      .lean();
    if (empMatches.length > 0) {
      userOr.push({ _id: { $in: empMatches.map((e) => e.userId) } });
    }
  }

  const candidates = await User.find({
    status: 'active',
    $or: userOr
  }).limit(10);

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => scoreUserIdentifierMatch(b, cleanInput) - scoreUserIdentifierMatch(a, cleanInput));
  const targetUser = candidates[0];

  let resolvedEmail = normalizeAccountEmail(targetUser.profile?.email || '');
  if (!EMAIL_PATTERN.test(resolvedEmail) && targetUser.role !== 'parent') {
    const linkedEmp = await Employee.findOne({
      userId: targetUser._id,
      ...(targetUser.tenantId ? { tenantId: targetUser.tenantId } : {})
    })
      .select('email')
      .lean();
    resolvedEmail = normalizeAccountEmail(linkedEmp?.email || '');
  }

  return {
    accountKind: 'school_user',
    doc: targetUser,
    tenantId: targetUser.tenantId || null,
    email: EMAIL_PATTERN.test(resolvedEmail) ? resolvedEmail : ''
  };
};

/**
 * Xử lý API `POST /api/auth/forgot-password` (không lộ sự tồn tại của tài khoản).
 */
const requestPasswordResetHandler = async (req, res) => {
  try {
    const rawIdentifier = typeof req.body?.identifier === 'string'
      ? req.body.identifier.trim()
      : (typeof req.body?.username === 'string' ? req.body.username.trim() : '');

    if (!rawIdentifier || rawIdentifier.length < 3 || rawIdentifier.length > 160) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng nhập Tên tài khoản hoặc địa chỉ Email đăng ký.'
      });
    }

    const target = await resolveResetTargetAccount(rawIdentifier);
    if (target && target.email) {
      const recentActive = await PasswordResetRequest.findOne({
        accountKind: target.accountKind,
        accountId: target.doc._id,
        used: false,
        expiresAt: { $gt: new Date() }
      })
        .sort({ createdAt: -1 })
        .lean();

      const withinCooldown =
        recentActive?.lastSentAt &&
        Date.now() - new Date(recentActive.lastSentAt).getTime() < RESET_RESEND_COOLDOWN_MS;

      if (!withinCooldown) {
        const otpCode = generateSixDigitResetCode();
        await PasswordResetRequest.updateMany(
          { accountKind: target.accountKind, accountId: target.doc._id, used: false },
          { $set: { used: true } }
        );
        await PasswordResetRequest.create({
          accountKind: target.accountKind,
          accountId: target.doc._id,
          tenantId: target.tenantId,
          identifierNormalized: rawIdentifier.toLowerCase(),
          targetEmail: target.email,
          codeHash: hashResetCode(otpCode),
          failedAttempts: 0,
          used: false,
          lastSentAt: new Date(),
          requestedIp: String(req.ip || '').slice(0, 80),
          expiresAt: new Date(Date.now() + RESET_OTP_TTL_MS)
        });

        const usernameLabel = target.doc.username;
        await sendSystemEmail({
          to: target.email,
          subject: `[Kindexa] Mã khôi phục mật khẩu: ${otpCode}`,
          html: `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:520px;margin:0 auto;padding:22px;background:#FAF6EC;border-radius:14px;border:1px solid #E2D8BE;color:#0F172A;">
            <h2 style="margin:0 0 10px;color:#14532D;font-size:19px;">Khôi phục mật khẩu tài khoản Kindexa</h2>
            <p style="font-size:14px;line-height:1.6;">Mã xác nhận đặt lại mật khẩu cho tài khoản <strong>@${usernameLabel}</strong> (hiệu lực <strong>15 phút</strong>):</p>
            <div style="text-align:center;margin:18px 0;">
              <span style="display:inline-block;padding:12px 26px;background:#FFF;border:2px solid #15803D;border-radius:10px;font-size:26px;font-weight:900;letter-spacing:0.25em;color:#14532D;">${otpCode}</span>
            </div>
            <p style="font-size:12.5px;color:#475569;margin:0;">Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.</p>
          </div>`,
          text: `Kindexa - Ma khoi phuc mat khau cho @${usernameLabel}: ${otpCode} (hieu luc 15 phut).`,
          requireEnabledFlag: true
        }).catch(() => {});
      }
    }

    return res.status(200).json({
      success: true,
      message: NON_ENUMERATING_RESET_MESSAGE
    });
  } catch {
    // Kể cả khi lỗi nội bộ SMTP, vẫn trả phản hồi đồng nhất để không rò rỉ trạng thái tài khoản
    return res.status(200).json({
      success: true,
      message: NON_ENUMERATING_RESET_MESSAGE
    });
  }
};

/**
 * Xử lý API `POST /api/auth/reset-password`.
 */
const confirmPasswordResetHandler = async (req, res) => {
  try {
    const rawIdentifier = typeof req.body?.identifier === 'string'
      ? req.body.identifier.trim()
      : (typeof req.body?.username === 'string' ? req.body.username.trim() : '');
    const resetCode = typeof req.body?.resetCode === 'string' ? req.body.resetCode.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!rawIdentifier || !/^\d{6}$/.test(resetCode)) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng nhập đầy đủ Tên tài khoản/Email và Mã khôi phục gồm 6 chữ số.'
      });
    }

    const target = await resolveResetTargetAccount(rawIdentifier);
    const genericInvalidResponse = () =>
      res.status(400).json({
        success: false,
        message: 'Mã khôi phục không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu mã mới.'
      });

    if (!target) return genericInvalidResponse();

    const activeReq = await PasswordResetRequest.findOne({
      accountKind: target.accountKind,
      accountId: target.doc._id,
      used: false,
      expiresAt: { $gt: new Date() }
    }).sort({ createdAt: -1 });

    if (!activeReq || activeReq.failedAttempts >= MAX_RESET_VERIFY_ATTEMPTS) {
      return genericInvalidResponse();
    }

    if (!verifyResetCodeConstantTime(activeReq.codeHash, resetCode)) {
      activeReq.failedAttempts += 1;
      if (activeReq.failedAttempts >= MAX_RESET_VERIFY_ATTEMPTS) {
        activeReq.used = true;
      }
      await activeReq.save();
      return genericInvalidResponse();
    }

    const policyCheck = validatePasswordPolicy(newPassword, {
      username: target.doc.username,
      email: target.email,
      isSuperAdmin: target.accountKind === 'platform_admin'
    });
    if (!policyCheck.isValid) {
      return res.status(422).json({
        success: false,
        message: policyCheck.message
      });
    }

    activeReq.used = true;
    await activeReq.save();

    const hashed = await hashPassword(newPassword);
    if (target.accountKind === 'platform_admin') {
      await PlatformAdmin.updateOne(
        { _id: target.doc._id },
        { $set: { passwordHash: hashed }, $inc: { authVersion: 1 } }
      );
      await PlatformAuditLog.create({
        actorId: target.doc._id,
        actorUsername: target.doc.username,
        action: 'CHANGE_SUPERADMIN_PASSWORD',
        targetType: 'platform_admin',
        targetId: String(target.doc._id),
        details: { via: 'forgot_password_otp' }
      }).catch(() => {});
    } else {
      await User.updateOne(
        { _id: target.doc._id },
        {
          $set: {
            passwordHash: hashed,
            'handoverSlip.encryptedPassword': { iv: '', tag: '', cipherText: '' },
            'handoverSlip.passwordChangedByUser': true
          },
          $inc: { authVersion: 1 }
        }
      );
      await AuditLog.create({
        ...(target.tenantId ? { tenantId: target.tenantId } : {}),
        actorId: target.doc._id,
        actorUsername: target.doc.username,
        actorName: target.doc.profile?.fullName || target.doc.username,
        actorRole: target.doc.role || '',
        action: 'PASSWORD_RESET_COMPLETED',
        targetType: 'User',
        targetId: target.doc._id,
        before: {},
        after: { resetVia: 'email_otp' },
        reason: 'Người dùng khôi phục mật khẩu qua mã xác nhận Email'
      }).catch(() => {});
    }

    await clearFailedLoginAttempts(target.doc.username);
    if (target.email) await clearFailedLoginAttempts(target.email);

    return res.status(200).json({
      success: true,
      message: 'Đặt lại mật khẩu mới thành công. Bạn có thể đăng nhập ngay bằng mật khẩu mới.'
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Không thể đặt lại mật khẩu lúc này. Vui lòng thử lại.'
    });
  }
};

module.exports = {
  NON_ENUMERATING_RESET_MESSAGE,
  hashResetCode,
  requestPasswordResetHandler,
  confirmPasswordResetHandler
};
