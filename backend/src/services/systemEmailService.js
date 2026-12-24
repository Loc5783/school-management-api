'use strict';

/**
 * @fileoverview Dịch vụ quản lý khóa mã hóa và gửi Email SMTP Toàn Hệ thống (`systemEmailService`).
 *
 * Đặc điểm kiến trúc:
 * - Hỗ trợ đầy đủ cả Gmail / Google Workspace (16 ký tự App Password) lẫn máy chủ SMTP tên miền riêng
 *   như Resend (`smtpUsername = "resend"`), Amazon SES (`IAM SMTP Username`), Zoho Mail, cPanel/Postfix.
 * - Khóa xác thực SMTP được mã hóa AES-256-GCM trong `SystemSetting`.
 * - Phát hiện chính xác trường hợp khóa mã hóa máy chủ bị xoay vòng (`isDecryptionBroken`) để cảnh báo
 *   SuperAdmin nhập lại khóa mới thay vì báo xanh "đã lưu khóa" sai sự thật.
 */

const SystemSetting = require('../models/zone1_system/SystemSetting');
const { encryptTotpSecret, decryptTotpSecret } = require('../saas/utils/totpHelper');
const { resolveRequiredSecretKey } = require('../config/productionSecurityGuard');
const { sanitizeEmailAngleAddr, deliverEmailOverSmtp } = require('./smtpTransportClient');

const resolveEmailEncryptionKeySource = () =>
  resolveRequiredSecretKey({
    envKeys: ['PLATFORM_MFA_ENCRYPTION_KEY', 'PLATFORM_JWT_SECRET', 'JWT_SECRET'],
    devFallbackKey: 'kindexa-platform-system-email-aes-key-2026-secure',
    purposeLabel: 'Mã hóa mật khẩu ứng dụng Email SMTP'
  });

/**
 * Kiểm tra chuỗi mật khẩu gửi lên có phải chuỗi ký tự che mặt nạ (`••••` / `****`) hay không.
 * Ngăn trình duyệt tự điền dấu chấm mặt nạ ghi đè làm hỏng mật khẩu thật đã lưu trong DB.
 *
 * @param {string} rawValue
 * @returns {boolean}
 */
const isMaskedPasswordPlaceholder = (rawValue) => {
  const trimmed = String(rawValue || '').trim();
  if (!trimmed) return false;
  return /^[•●*·\s-]+$/.test(trimmed);
};

/**
 * Chuẩn hóa khóa xác thực SMTP / Mật khẩu ứng dụng Google (loại bỏ khoảng trắng khi dán mã 16 ký tự
 * hoặc bỏ chuỗi mặt nạ `••••`).
 *
 * @param {string} rawPassword
 * @returns {string}
 */
const normalizeSmtpSecretInput = (rawPassword) => {
  if (typeof rawPassword !== 'string' || isMaskedPasswordPlaceholder(rawPassword)) {
    return '';
  }
  return rawPassword.replace(/\s+/g, '');
};

/**
 * Mã hóa mật khẩu ứng dụng / khóa SMTP bằng AES-256-GCM trước khi lưu vào MongoDB.
 *
 * @param {string} plainAppPassword
 * @returns {{ encrypted: string, iv: string, tag: string }}
 */
const encryptSmtpAppPassword = (plainAppPassword) => {
  const normalized = normalizeSmtpSecretInput(plainAppPassword);
  if (!normalized) {
    throw Object.assign(new Error('Khóa xác thực SMTP / Mật khẩu ứng dụng không được để trống'), {
      statusCode: 422
    });
  }
  return encryptTotpSecret(normalized, resolveEmailEncryptionKeySource());
};

/**
 * Giải mã mật khẩu ứng dụng / khóa SMTP đã lưu trong `SystemSetting`.
 *
 * @param {object} emailConfigDoc
 * @returns {string}
 */
const decryptSmtpAppPassword = (emailConfigDoc) => {
  if (!emailConfigDoc?.appPasswordEncrypted || !emailConfigDoc?.appPasswordIv || !emailConfigDoc?.appPasswordTag) {
    return '';
  }
  try {
    return decryptTotpSecret(
      emailConfigDoc.appPasswordEncrypted,
      emailConfigDoc.appPasswordIv,
      emailConfigDoc.appPasswordTag,
      resolveEmailEncryptionKeySource()
    );
  } catch {
    return '';
  }
};

/**
 * Kiểm định trạng thái khóa mã hóa SMTP trong DB: phân biệt rõ "chưa lưu", "đã lưu & giải mã tốt"
 * và "có bản mã cũ nhưng không giải mã được do máy chủ đổi khóa bí mật".
 *
 * @param {object} emailConfigDoc
 * @returns {{ hasCiphertext: boolean, hasValidAppPassword: boolean, isDecryptionBroken: boolean, decryptedPassword: string }}
 */
const inspectStoredSmtpPasswordState = (emailConfigDoc) => {
  const hasCiphertext = Boolean(emailConfigDoc?.appPasswordEncrypted);
  const decryptedPassword = hasCiphertext ? decryptSmtpAppPassword(emailConfigDoc) : '';
  const hasValidAppPassword = Boolean(decryptedPassword);
  return {
    hasCiphertext,
    hasValidAppPassword,
    isDecryptionBroken: Boolean(hasCiphertext && !hasValidAppPassword),
    decryptedPassword
  };
};

/**
 * Che bớt địa chỉ email khi hiển thị trên màn hình đăng nhập công khai (VD: `ad***@gmail.com`).
 *
 * @param {string} email
 * @returns {string}
 */
const maskEmailAddress = (email) => {
  const clean = String(email || '').trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return '';
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  if (local.length <= 2) {
    return `${local[0] || '*'}***@${domain}`;
  }
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
};

/**
 * Đọc cấu hình SMTP đang có hiệu lực từ DB (kèm fallback biến môi trường `.env` nếu chưa cấu hình trên UI).
 * @returns {Promise<object>}
 */
const loadActiveSmtpConfig = async () => {
  const doc = await SystemSetting.findOne({ key: 'GLOBAL_CONFIG' }).select('emailConfig branding').lean();
  const cfg = doc?.emailConfig || {};
  const secretState = inspectStoredSmtpPasswordState(cfg);

  if (cfg.senderEmail && secretState.decryptedPassword) {
    const port = Number(cfg.smtpPort) || 465;
    return {
      enabled: Boolean(cfg.enabled),
      smtpHost: String(cfg.smtpHost || 'smtp.gmail.com').trim(),
      smtpPort: port,
      secure: port === 465 ? true : port === 587 || port === 2525 ? false : cfg.secure !== false,
      senderEmail: String(cfg.senderEmail).trim().toLowerCase(),
      smtpUsername: String(cfg.smtpUsername || '').trim(),
      senderName: String(cfg.senderName || doc?.branding?.systemName || 'Hệ thống Quản lý Mầm non Kindexa').trim(),
      appPassword: secretState.decryptedPassword,
      isDecryptionBroken: false
    };
  }

  // Fallback biến môi trường nếu quản trị hạ tầng khai báo qua .env
  const envSender = String(process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER || process.env.GMAIL_USER || '')
    .trim()
    .toLowerCase();
  const envAuthUser = String(process.env.SMTP_AUTH_USER || process.env.SMTP_USER || envSender).trim();
  const envPass = String(process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  if (envSender && envPass) {
    const envPort = Number(process.env.SMTP_PORT) || 465;
    return {
      enabled: true,
      smtpHost: String(process.env.SMTP_HOST || 'smtp.gmail.com').trim(),
      smtpPort: envPort,
      secure: envPort === 465,
      senderEmail: envSender,
      smtpUsername: envAuthUser === envSender ? '' : envAuthUser,
      senderName: String(process.env.SMTP_FROM_NAME || 'Hệ thống Quản lý Mầm non Kindexa').trim(),
      appPassword: envPass,
      isDecryptionBroken: false
    };
  }

  const fallbackPort = Number(cfg.smtpPort) || 465;
  return {
    enabled: false,
    smtpHost: String(cfg.smtpHost || 'smtp.gmail.com').trim(),
    smtpPort: fallbackPort,
    secure: fallbackPort === 465,
    senderEmail: String(cfg.senderEmail || '').trim().toLowerCase(),
    smtpUsername: String(cfg.smtpUsername || '').trim(),
    senderName: String(cfg.senderName || 'Hệ thống Quản lý Mầm non Kindexa').trim(),
    appPassword: '',
    isDecryptionBroken: secretState.isDecryptionBroken
  };
};

/**
 * Gửi một email HTML chuẩn UTF-8 qua máy chủ Email SMTP của hệ thống.
 * @param {{ to: string, subject: string, html: string, text?: string, overrideConfig?: object, requireEnabledFlag?: boolean }} params
 */
const sendSystemEmail = async ({ to, subject, html, text = '', overrideConfig = null, requireEnabledFlag = true }) => {
  const cleanTo = sanitizeEmailAngleAddr(to).toLowerCase();
  if (!cleanTo || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)) {
    throw Object.assign(new Error('Địa chỉ email người nhận không hợp lệ'), { statusCode: 422 });
  }

  const cfg = overrideConfig || (await loadActiveSmtpConfig());
  if (requireEnabledFlag && !cfg.enabled) {
    throw Object.assign(
      new Error('Dịch vụ gửi Email hệ thống đang tắt. Vui lòng bật và lưu tại mục "Cấu hình chung Hệ thống -> Máy chủ Email SMTP".'),
      { statusCode: 422, code: 'EMAIL_SERVICE_DISABLED' }
    );
  }
  if (!cfg.senderEmail) {
    throw Object.assign(
      new Error('Vui lòng nhập Địa chỉ Email hệ thống gửi đi trước khi gửi thư.'),
      { statusCode: 422, code: 'EMAIL_SENDER_MISSING' }
    );
  }
  if (!cfg.appPassword) {
    if (cfg.isDecryptionBroken) {
      throw Object.assign(
        new Error(
          'Khóa mã hóa trên máy chủ đã thay đổi nên mật khẩu SMTP lưu trước đó không còn giải mã được. Vui lòng dán lại Mật khẩu ứng dụng / Khóa SMTP mới vào ô bên trên rồi thử lại.'
        ),
        { statusCode: 422, code: 'EMAIL_KEY_DECRYPTION_BROKEN' }
      );
    }
    throw Object.assign(
      new Error(
        'Chưa có Khóa xác thực SMTP / Mật khẩu ứng dụng (16 ký tự đối với Gmail). Vui lòng nhập mật khẩu ứng dụng vào ô Khóa xác thực SMTP rồi bấm Lưu hoặc Gửi thử.'
      ),
      { statusCode: 422, code: 'EMAIL_CONFIG_INCOMPLETE' }
    );
  }

  // Hộp thư giả lập nội bộ cho bộ kiểm thử tự động Jest (không mở kết nối mạng ra ngoài Internet)
  if (Array.isArray(global.__KINDEXA_TEST_EMAIL_OUTBOX__)) {
    global.__KINDEXA_TEST_EMAIL_OUTBOX__.push({
      to: cleanTo,
      from: cfg.senderEmail,
      smtpHost: cfg.smtpHost,
      smtpPort: cfg.smtpPort,
      smtpAuthUser: String(cfg.smtpUsername || cfg.senderEmail).trim(),
      subject,
      html,
      text,
      sentAt: new Date().toISOString()
    });
    return { success: true, simulated: true, recipient: cleanTo };
  }

  return deliverEmailOverSmtp({ cfg, cleanTo, subject, html, text });
};

/**
 * Gửi email chứa mã OTP 6 chữ số bảo mật 2 lớp cho Quản trị viên Tổng (`SuperAdmin`).
 *
 * @param {{ toEmail: string, username: string, otpCode: string, purposeLabel?: string }} params
 */
const sendSuperAdminOtpEmail = async ({ toEmail, username, otpCode, purposeLabel = 'Đăng nhập Trung tâm Quản trị Đa Trường' }) => {
  const subject = `[Kindexa] Mã xác thực bảo mật 2 lớp: ${otpCode}`;
  const html = [
    '<div style="font-family:\'Segoe UI\',Arial,sans-serif;max-width:540px;margin:0 auto;padding:24px;background:#FAF5E4;border-radius:16px;border:1px solid #D8CA9E;color:#0F172A;">',
    '<div style="background:#14532D;color:#FFFFFF;padding:16px 20px;border-radius:12px;margin-bottom:18px;">',
    '<div style="font-size:12px;font-weight:700;letter-spacing:0.06em;opacity:0.9;">NỀN TẢNG QUẢN LÝ MẦM NON KINDEXA</div>',
    '<div style="font-size:18px;font-weight:800;margin-top:4px;">Mã Xác Thực Bảo Mật 2 Lớp (2FA)</div></div>',
    `<p style="font-size:14.5px;line-height:1.6;margin:0 0 12px;">Xin chào Quản trị viên <strong>@${username}</strong>,</p>`,
    `<p style="font-size:14.5px;line-height:1.6;margin:0 0 16px;">Hệ thống vừa nhận được yêu cầu <strong>${purposeLabel}</strong>. Mã xác thực 6 chữ số của bạn (hiệu lực <strong>5 phút</strong>):</p>`,
    `<div style="text-align:center;margin:20px 0;"><span style="display:inline-block;padding:14px 28px;background:#FFFFFF;border:2px solid #15803D;border-radius:12px;font-size:28px;font-weight:900;letter-spacing:0.28em;color:#14532D;">${otpCode}</span></div>`,
    '<p style="font-size:13px;color:#475569;line-height:1.55;margin:16px 0 0;border-top:1px solid #E2D8BE;padding-top:12px;">Lưu ý bảo mật: Tuyệt đối không chia sẻ mã này cho bất kỳ ai.</p></div>'
  ].join('');
  const text = `Kindexa - Ma xac thuc 2 lop cho @${username} (${purposeLabel}): ${otpCode} (hieu luc 5 phut).`;
  return sendSystemEmail({ to: toEmail, subject, html, text, requireEnabledFlag: true });
};

/**
 * Gửi email kiểm tra kết nối Máy chủ Email SMTP từ trang Cấu hình chung Hệ thống.
 *
 * @param {{ toEmail: string, draftConfig?: object, actorUsername?: string }} params
 */
const sendTestSystemEmail = async ({ toEmail, draftConfig = null, actorUsername = 'admin' }) => {
  const stored = await loadActiveSmtpConfig();
  let effectiveConfig = stored;

  if (draftConfig && typeof draftConfig === 'object') {
    const cleanDraftPass = normalizeSmtpSecretInput(draftConfig.appPassword);
    const port = Number(draftConfig.smtpPort) || stored.smtpPort || 465;
    const draftSender =
      draftConfig.senderEmail !== undefined
        ? String(draftConfig.senderEmail || '').trim().toLowerCase()
        : stored.senderEmail;
    const draftSmtpUser =
      draftConfig.smtpUsername !== undefined
        ? String(draftConfig.smtpUsername || '').trim()
        : stored.smtpUsername;

    effectiveConfig = {
      enabled: true,
      smtpHost: String(draftConfig.smtpHost || stored.smtpHost || 'smtp.gmail.com').trim(),
      smtpPort: port,
      secure: port === 465 ? true : port === 587 || port === 2525 ? false : Boolean(draftConfig.secure ?? stored.secure),
      senderEmail: draftSender,
      smtpUsername: draftSmtpUser,
      senderName: String(draftConfig.senderName || stored.senderName || 'Hệ thống Quản lý Mầm non Kindexa').trim(),
      appPassword: cleanDraftPass || stored.appPassword,
      isDecryptionBroken: !cleanDraftPass && stored.isDecryptionBroken
    };
  }

  const authAccountLabel = effectiveConfig.smtpUsername
    ? `${effectiveConfig.senderEmail} (Tài khoản SMTP: ${effectiveConfig.smtpUsername})`
    : effectiveConfig.senderEmail;

  const subject = '[Kindexa] Kiểm tra kết nối Máy chủ Email SMTP thành công';
  const html = `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:540px;margin:0 auto;padding:22px;background:#F0FDF4;border-radius:14px;border:1px solid #86EFAC;color:#0F172A;">
      <h2 style="margin:0 0 10px;color:#14532D;font-size:18px;">✓ Kết nối Máy chủ Email SMTP Kindexa Thành Công!</h2>
      <p style="font-size:14px;line-height:1.6;margin:0 0 10px;">
        Xin chào <strong>@${actorUsername}</strong>, kênh gửi thư tự động qua máy chủ <strong>${effectiveConfig.smtpHost}:${effectiveConfig.smtpPort}</strong> từ địa chỉ <strong>${authAccountLabel}</strong> đã xác thực và gửi thư thông suốt.
      </p>
      <p style="font-size:13px;color:#334155;margin:0;">
        Các luồng gửi mã OTP 2FA, đặt lại mật khẩu và cảnh báo bảo mật toàn hệ thống đã sẵn sàng phục vụ.
      </p>
    </div>
  `;
  return sendSystemEmail({
    to: toEmail,
    subject,
    html,
    overrideConfig: effectiveConfig,
    requireEnabledFlag: false
  });
};

module.exports = {
  isMaskedPasswordPlaceholder,
  normalizeSmtpSecretInput,
  encryptSmtpAppPassword,
  decryptSmtpAppPassword,
  inspectStoredSmtpPasswordState,
  maskEmailAddress,
  loadActiveSmtpConfig,
  sendSystemEmail,
  sendSuperAdminOtpEmail,
  sendTestSystemEmail
};
