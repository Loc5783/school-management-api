'use strict';

/**
 * @fileoverview Dịch vụ gửi Email / Gmail SMTP Toàn Hệ thống (`systemEmailService`).
 *
 * Đặc điểm kiến trúc:
 * - Triển khai giao thức SMTP RFC-5321 chuẩn trên nền module `tls` và `net` gốc của Node.js
 *   (hỗ trợ cả cổng 465 SSL/TLS trực tiếp và cổng 587 nâng cấp STARTTLS của Gmail / Google Workspace)
 *   nên không phụ thuộc thư viện bên thứ ba và hoạt động đồng nhất trên Windows, Linux & Docker.
 * - Mật khẩu ứng dụng Gmail (16 ký tự App Password) được lưu mã hóa AES-256-GCM trong `SystemSetting`.
 * - Tự động loại bỏ khoảng trắng thừa khi người dùng sao chép Mật khẩu ứng dụng Google dạng `xxxx xxxx xxxx xxxx`.
 */

const net = require('net');
const tls = require('tls');
const SystemSetting = require('../models/zone1_system/SystemSetting');
const { encryptTotpSecret, decryptTotpSecret } = require('../saas/utils/totpHelper');

const SMTP_TIMEOUT_MS = 15000;

const resolveEmailEncryptionKeySource = () => {
  const candidates = [
    process.env.PLATFORM_MFA_ENCRYPTION_KEY,
    process.env.PLATFORM_JWT_SECRET,
    process.env.JWT_SECRET,
    'kindexa-platform-system-email-aes-key-2026-secure'
  ];
  const valid = candidates.find((k) => typeof k === 'string' && k.trim().length >= 32);
  return valid || `${String(candidates[0] || 'kindexa')}-extended-32-byte-email-key-2026`;
};

/**
 * Mã hóa mật khẩu ứng dụng Gmail trước khi lưu vào MongoDB.
 *
 * @param {string} plainAppPassword
 * @returns {{ encrypted: string, iv: string, tag: string }}
 */
const encryptSmtpAppPassword = (plainAppPassword) => {
  // Google hiển thị App Password dạng "abcd efgh ijkl mnop" — tự động bỏ khoảng trắng để tránh lỗi 535
  const normalized = String(plainAppPassword || '').replace(/\s+/g, '');
  if (!normalized) {
    throw Object.assign(new Error('Mật khẩu ứng dụng Gmail không được để trống'), { statusCode: 422 });
  }
  return encryptTotpSecret(normalized, resolveEmailEncryptionKeySource());
};

/**
 * Giải mã mật khẩu ứng dụng Gmail đã lưu trong `SystemSetting`.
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
 * Đọc cấu hình SMTP thực tế từ DB (kèm fallback biến môi trường `.env` nếu chưa cấu hình trên UI).
 *
 * @returns {Promise<{ enabled: boolean, smtpHost: string, smtpPort: number, secure: boolean, senderEmail: string, senderName: string, appPassword: string }>}
 */
const loadActiveSmtpConfig = async () => {
  const doc = await SystemSetting.findOne({ key: 'GLOBAL_CONFIG' }).select('emailConfig branding').lean();
  const cfg = doc?.emailConfig || {};
  const dbPass = decryptSmtpAppPassword(cfg);

  if (cfg.senderEmail && dbPass) {
    const port = Number(cfg.smtpPort) || 465;
    return {
      enabled: Boolean(cfg.enabled),
      smtpHost: String(cfg.smtpHost || 'smtp.gmail.com').trim(),
      smtpPort: port,
      secure: cfg.secure !== undefined ? Boolean(cfg.secure) : port === 465,
      senderEmail: String(cfg.senderEmail).trim().toLowerCase(),
      senderName: String(cfg.senderName || doc?.branding?.systemName || 'Hệ thống Quản lý Mầm non Kindexa').trim(),
      appPassword: dbPass
    };
  }

  // Fallback biến môi trường nếu quản trị hạ tầng khai báo qua .env
  const envUser = String(process.env.SMTP_USER || process.env.GMAIL_USER || '').trim().toLowerCase();
  const envPass = String(process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  if (envUser && envPass) {
    const envPort = Number(process.env.SMTP_PORT) || 465;
    return {
      enabled: true,
      smtpHost: String(process.env.SMTP_HOST || 'smtp.gmail.com').trim(),
      smtpPort: envPort,
      secure: envPort === 465,
      senderEmail: envUser,
      senderName: String(process.env.SMTP_FROM_NAME || 'Hệ thống Quản lý Mầm non Kindexa').trim(),
      appPassword: envPass
    };
  }

  return {
    enabled: false,
    smtpHost: String(cfg.smtpHost || 'smtp.gmail.com').trim(),
    smtpPort: Number(cfg.smtpPort) || 465,
    secure: cfg.secure !== false,
    senderEmail: String(cfg.senderEmail || '').trim().toLowerCase(),
    senderName: String(cfg.senderName || 'Hệ thống Quản lý Mầm non Kindexa').trim(),
    appPassword: ''
  };
};

const encodeMimeHeaderUtf8 = (text) =>
  `=?UTF-8?B?${Buffer.from(String(text || ''), 'utf8').toString('base64')}?=`;

const chunkBase64 = (b64) => (b64.match(/.{1,76}/g) || []).join('\r\n');

const sanitizeEmailAngleAddr = (email) => String(email || '').replace(/[\r\n<>]/g, '').trim();

/**
 * Tạo bộ đọc phản hồi SMTP nhiều dòng (`250-...` tiếp nối cho tới `250 ...`).
 */
const createSmtpSessionReader = (initialSocket) => {
  let activeSocket = initialSocket;
  let buffer = '';
  let pendingResolve = null;
  let pendingReject = null;
  let linesAcc = [];

  const onData = (chunk) => {
    buffer += chunk.toString('utf8');
    let idx;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const rawLine = buffer.slice(0, idx).replace(/\r$/, '');
      buffer = buffer.slice(idx + 1);
      if (!rawLine) continue;
      linesAcc.push(rawLine);
      // Dòng cuối cùng của một phản hồi SMTP có dạng "XYZ <nội dung>" (ký tự thứ 4 là khoảng trắng hoặc kết thúc dòng)
      if (/^\d{3}(?:\s|$)/.test(rawLine)) {
        const code = Number(rawLine.slice(0, 3));
        const fullText = linesAcc.join('\n');
        linesAcc = [];
        if (pendingResolve) {
          const resolveFn = pendingResolve;
          pendingResolve = null;
          pendingReject = null;
          resolveFn({ code, text: fullText });
        }
      }
    }
  };

  const onError = (err) => {
    if (pendingReject) {
      const rejectFn = pendingReject;
      pendingResolve = null;
      pendingReject = null;
      rejectFn(err);
    }
  };

  const attach = (sock) => {
    activeSocket = sock;
    sock.on('data', onData);
    sock.on('error', onError);
  };

  const detach = (sock) => {
    sock.removeListener('data', onData);
    sock.removeListener('error', onError);
  };

  attach(initialSocket);

  const readResponse = () =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingResolve = null;
        pendingReject = null;
        reject(new Error('Quá thời gian chờ phản hồi từ máy chủ Gmail SMTP (15 giây)'));
      }, SMTP_TIMEOUT_MS);

      pendingResolve = (res) => {
        clearTimeout(timer);
        resolve(res);
      };
      pendingReject = (err) => {
        clearTimeout(timer);
        reject(err);
      };
    });

  const sendCommand = async (cmd, expectedCodes = [250]) => {
    activeSocket.write(`${cmd}\r\n`);
    const resp = await readResponse();
    if (!expectedCodes.includes(resp.code)) {
      const err = new Error(`SMTP ${resp.code}: ${resp.text}`);
      err.smtpCode = resp.code;
      err.smtpText = resp.text;
      throw err;
    }
    return resp;
  };

  const upgradeToTls = (host) =>
    new Promise((resolve, reject) => {
      detach(activeSocket);
      const tlsSock = tls.connect(
        {
          socket: activeSocket,
          host,
          servername: host,
          minVersion: 'TLSv1.2'
        },
        () => {
          attach(tlsSock);
          resolve(tlsSock);
        }
      );
      tlsSock.once('error', reject);
    });

  return {
    getSocket: () => activeSocket,
    readResponse,
    sendCommand,
    upgradeToTls
  };
};

const translateSmtpErrorVi = (err) => {
  const code = err?.smtpCode;
  const msg = String(err?.message || '');
  if (code === 535 || code === 534 || /Username and Password not accepted|Application-specific password/i.test(msg)) {
    return 'Xác thực Gmail thất bại (mã 535). Vui lòng kiểm tra đúng Địa chỉ Gmail và nhập Mật khẩu ứng dụng 16 ký tự (Google App Password sau khi bật Xác minh 2 bước trên Google), không dùng mật khẩu đăng nhập Gmail thông thường.';
  }
  if (/ENOTFOUND|EAI_AGAIN/i.test(msg)) {
    return 'Không phân giải được tên miền máy chủ SMTP. Vui lòng kiểm tra lại trường Máy chủ SMTP (mặc định: smtp.gmail.com) và kết nối mạng.';
  }
  if (/ECONNREFUSED|ETIMEDOUT|Quá thời gian chờ/i.test(msg)) {
    return 'Không thể kết nối tới cổng SMTP của Gmail. Vui lòng thử cổng 465 (SSL/TLS) hoặc 587 (STARTTLS) và kiểm tra tường lửa máy chủ.';
  }
  return `Không thể gửi email qua SMTP: ${msg}`;
};

/**
 * Gửi một email HTML chuẩn UTF-8 qua máy chủ Gmail / SMTP.
 *
 * @param {{
 *   to: string,
 *   subject: string,
 *   html: string,
 *   text?: string,
 *   overrideConfig?: object,
 *   requireEnabledFlag?: boolean
 * }} params
 */
const sendSystemEmail = async ({
  to,
  subject,
  html,
  text = '',
  overrideConfig = null,
  requireEnabledFlag = true
}) => {
  const cleanTo = sanitizeEmailAngleAddr(to).toLowerCase();
  if (!cleanTo || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)) {
    throw Object.assign(new Error('Địa chỉ Gmail người nhận không hợp lệ'), { statusCode: 422 });
  }

  const cfg = overrideConfig || (await loadActiveSmtpConfig());
  if (requireEnabledFlag && !cfg.enabled) {
    throw Object.assign(
      new Error('Dịch vụ gửi Gmail hệ thống đang tắt. Vui lòng bật và lưu cấu hình tại mục "Cấu hình chung Hệ thống -> Cấu hình Gmail SMTP" trước.'),
      { statusCode: 422, code: 'EMAIL_SERVICE_DISABLED' }
    );
  }
  if (!cfg.senderEmail || !cfg.appPassword) {
    throw Object.assign(
      new Error('Chưa cấu hình Địa chỉ Gmail hoặc Mật khẩu ứng dụng 16 ký tự trong mục Cấu hình chung Hệ thống.'),
      { statusCode: 422, code: 'EMAIL_CONFIG_INCOMPLETE' }
    );
  }

  // Hỗ trợ hộp thư giả lập nội bộ trong môi trường chạy kiểm thử tự động Jest (không phát sinh kết nối ra ngoài Internet)
  if (Array.isArray(global.__KINDEXA_TEST_EMAIL_OUTBOX__)) {
    global.__KINDEXA_TEST_EMAIL_OUTBOX__.push({
      to: cleanTo,
      from: cfg.senderEmail,
      subject,
      html,
      text,
      sentAt: new Date().toISOString()
    });
    return { success: true, simulated: true, recipient: cleanTo };
  }

  const host = cfg.smtpHost || 'smtp.gmail.com';
  const port = Number(cfg.smtpPort) || 465;
  const useImplicitTls = cfg.secure !== undefined ? Boolean(cfg.secure) : port === 465;

  const rawSocket = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Quá thời gian chờ kết nối TCP/TLS tới máy chủ SMTP'));
    }, SMTP_TIMEOUT_MS);

    const onConnect = function () {
      clearTimeout(timer);
      resolve(this);
    };

    const sock = useImplicitTls
      ? tls.connect({ host, port, servername: host, minVersion: 'TLSv1.2' }, onConnect)
      : net.createConnection({ host, port }, onConnect);

    sock.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  const session = createSmtpSessionReader(rawSocket);
  try {
    const greeting = await session.readResponse();
    if (greeting.code !== 220) {
      throw new Error(`Máy chủ SMTP từ chối kết nối (${greeting.code}): ${greeting.text}`);
    }

    await session.sendCommand('EHLO kindexa.local', [250]);

    if (!useImplicitTls) {
      await session.sendCommand('STARTTLS', [220]);
      await session.upgradeToTls(host);
      await session.sendCommand('EHLO kindexa.local', [250]);
    }

    await session.sendCommand('AUTH LOGIN', [334]);
    await session.sendCommand(Buffer.from(cfg.senderEmail, 'utf8').toString('base64'), [334]);
    await session.sendCommand(
      Buffer.from(String(cfg.appPassword).replace(/\s+/g, ''), 'utf8').toString('base64'),
      [235]
    );

    const fromAddr = sanitizeEmailAngleAddr(cfg.senderEmail);
    await session.sendCommand(`MAIL FROM:<${fromAddr}>`, [250]);
    await session.sendCommand(`RCPT TO:<${cleanTo}>`, [250, 251]);
    await session.sendCommand('DATA', [354]);

    const boundary = `kindexa_part_${Date.now().toString(36)}`;
    const plainFallback = text || String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const messageId = `<${Date.now()}.${Math.random().toString(36).slice(2)}@kindexa.edu.vn>`;

    const mimeLines = [
      `From: ${encodeMimeHeaderUtf8(cfg.senderName || 'Kindexa')} <${fromAddr}>`,
      `To: <${cleanTo}>`,
      `Subject: ${encodeMimeHeaderUtf8(subject)}`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: ${messageId}`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      chunkBase64(Buffer.from(plainFallback, 'utf8').toString('base64')),
      '',
      `--${boundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      chunkBase64(Buffer.from(html, 'utf8').toString('base64')),
      '',
      `--${boundary}--`,
      '.'
    ];

    await session.sendCommand(mimeLines.join('\r\n'), [250]);
    try {
      await session.sendCommand('QUIT', [221, 250]);
    } catch {
      // Bỏ qua nếu máy chủ đóng socket ngay sau DATA 250 OK
    }

    return { success: true, recipient: cleanTo };
  } catch (err) {
    throw Object.assign(new Error(translateSmtpErrorVi(err)), {
      statusCode: err?.statusCode || 422,
      code: 'SMTP_SEND_FAILED'
    });
  } finally {
    try {
      session.getSocket().destroy();
    } catch {
      // ignore
    }
  }
};

/**
 * Gửi email chứa mã OTP 6 chữ số bảo mật 2 lớp cho Quản trị viên Tổng (`SuperAdmin`).
 *
 * @param {{ toEmail: string, username: string, otpCode: string, purposeLabel?: string }} params
 */
const sendSuperAdminOtpEmail = async ({
  toEmail,
  username,
  otpCode,
  purposeLabel = 'Đăng nhập Trung tâm Quản trị Đa Trường'
}) => {
  const subject = `[Kindexa] Mã xác thực bảo mật 2 lớp: ${otpCode}`;
  const html = `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:540px;margin:0 auto;padding:24px;background:#FAF5E4;border-radius:16px;border:1px solid #D8CA9E;color:#0F172A;">
      <div style="background:#14532D;color:#FFFFFF;padding:16px 20px;border-radius:12px;margin-bottom:18px;">
        <div style="font-size:12px;font-weight:700;letter-spacing:0.06em;opacity:0.9;">NỀN TẢNG QUẢN LÝ MẦM NON KINDEXA</div>
        <div style="font-size:18px;font-weight:800;margin-top:4px;">Mã Xác Thực Bảo Mật 2 Lớp (2FA)</div>
      </div>
      <p style="font-size:14.5px;line-height:1.6;margin:0 0 12px;">
        Xin chào Quản trị viên <strong>@${username}</strong>,
      </p>
      <p style="font-size:14.5px;line-height:1.6;margin:0 0 16px;">
        Hệ thống vừa nhận được yêu cầu <strong>${purposeLabel}</strong>. Vui lòng nhập mã xác thực gồm 6 chữ số dưới đây (hiệu lực trong <strong>5 phút</strong>):
      </p>
      <div style="text-align:center;margin:20px 0;">
        <span style="display:inline-block;padding:14px 28px;background:#FFFFFF;border:2px solid #15803D;border-radius:12px;font-size:28px;font-weight:900;letter-spacing:0.28em;color:#14532D;">
          ${otpCode}
        </span>
      </div>
      <p style="font-size:13px;color:#475569;line-height:1.55;margin:16px 0 0;border-top:1px solid #E2D8BE;padding-top:12px;">
        Lưu ý bảo mật: Tuyệt đối không chia sẻ mã này cho bất kỳ ai. Nếu không phải bạn vừa thực hiện thao tác, hãy đổi mật khẩu tài khoản Quản trị Tổng ngay lập tức.
      </p>
    </div>
  `;
  const text = `Kindexa - Ma xac thuc 2 lop cho @${username} (${purposeLabel}): ${otpCode} (hieu luc 5 phut).`;
  return sendSystemEmail({ to: toEmail, subject, html, text, requireEnabledFlag: true });
};

/**
 * Gửi email kiểm tra kết nối Gmail SMTP từ trang Cấu hình chung Hệ thống.
 *
 * @param {{ toEmail: string, draftConfig?: object, actorUsername?: string }} params
 */
const sendTestSystemEmail = async ({ toEmail, draftConfig = null, actorUsername = 'admin' }) => {
  const stored = await loadActiveSmtpConfig();
  let effectiveConfig = stored;

  if (draftConfig && typeof draftConfig === 'object') {
    const rawDraftPass = String(draftConfig.appPassword || '').replace(/\s+/g, '');
    const port = Number(draftConfig.smtpPort) || stored.smtpPort || 465;
    effectiveConfig = {
      enabled: true,
      smtpHost: String(draftConfig.smtpHost || stored.smtpHost || 'smtp.gmail.com').trim(),
      smtpPort: port,
      secure: draftConfig.secure !== undefined ? Boolean(draftConfig.secure) : port === 465,
      senderEmail: String(draftConfig.senderEmail || stored.senderEmail || '').trim().toLowerCase(),
      senderName: String(draftConfig.senderName || stored.senderName || 'Hệ thống Quản lý Mầm non Kindexa').trim(),
      appPassword: rawDraftPass || stored.appPassword
    };
  }

  const subject = '[Kindexa] Kiểm tra kết nối Máy chủ Gmail SMTP thành công';
  const html = `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:520px;margin:0 auto;padding:22px;background:#F0FDF4;border-radius:14px;border:1px solid #86EFAC;color:#0F172A;">
      <h2 style="margin:0 0 10px;color:#14532D;font-size:18px;">✓ Kết nối Gmail SMTP Kindexa Thành Công!</h2>
      <p style="font-size:14px;line-height:1.6;margin:0 0 10px;">
        Xin chào <strong>@${actorUsername}</strong>, máy chủ <strong>${effectiveConfig.smtpHost}:${effectiveConfig.smtpPort}</strong> từ địa chỉ gửi <strong>${effectiveConfig.senderEmail}</strong> đã hoạt động ổn định.
      </p>
      <p style="font-size:13px;color:#334155;margin:0;">
        Bây giờ bạn có thể lưu cấu hình hệ thống và bật tính năng <strong>Xác thực 2 lớp (2FA) gửi mã về Gmail</strong> tại mục Tài khoản &amp; Bảo mật Cá nhân.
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
  encryptSmtpAppPassword,
  decryptSmtpAppPassword,
  maskEmailAddress,
  loadActiveSmtpConfig,
  sendSystemEmail,
  sendSuperAdminOtpEmail,
  sendTestSystemEmail
};

