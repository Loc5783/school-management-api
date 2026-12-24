'use strict';

/**
 * @fileoverview Bộ khách giao vận SMTP RFC-5321 cấp thấp (`smtpTransportClient`).
 *
 * Phụ trách kết nối TCP / TLS / STARTTLS, thương lượng `EHLO`, xác thực linh hoạt
 * `AUTH LOGIN` / `AUTH PLAIN` (hỗ trợ cả `smtpUsername` độc lập cho Resend/Amazon SES
 * lẫn `senderEmail` cho Gmail/Google Workspace/Zoho), đóng gói MIME UTF-8 và dịch lỗi tiếng Việt.
 */

const net = require('net');
const tls = require('tls');

const SMTP_TIMEOUT_MS = 15000;
const FALLBACK_EHLO_DOMAIN = 'chaosin3d.io.vn';

const encodeMimeHeaderUtf8 = (text) =>
  `=?UTF-8?B?${Buffer.from(String(text || ''), 'utf8').toString('base64')}?=`;

const chunkBase64 = (b64) => (b64.match(/.{1,76}/g) || []).join('\r\n');

const sanitizeEmailAngleAddr = (email) => String(email || '').replace(/[\r\n<>]/g, '').trim();

/**
 * Trích xuất tên miền FQDN hợp lệ cho lệnh `EHLO` và `Message-ID`.
 * Tránh dùng `.local` vì nhiều máy chủ SMTP nghiêm ngặt từ chối non-FQDN HELO.
 *
 * @param {string} senderEmail
 * @returns {string}
 */
const resolveSmtpDomain = (senderEmail) => {
  const clean = sanitizeEmailAngleAddr(senderEmail).toLowerCase();
  const atIdx = clean.lastIndexOf('@');
  if (atIdx > 0 && atIdx < clean.length - 1) {
    const candidate = clean.slice(atIdx + 1);
    if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(candidate) && !candidate.endsWith('.local')) {
      return candidate;
    }
  }
  return FALLBACK_EHLO_DOMAIN;
};

/**
 * Tạo bộ đọc/ghi phiên SMTP nhiều dòng (`250-...` tiếp nối cho tới `250 ...`).
 *
 * @param {import('net').Socket | import('tls').TLSSocket} initialSocket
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
        reject(new Error('Quá thời gian chờ phản hồi từ máy chủ Email SMTP (15 giây)'));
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
        { socket: activeSocket, host, servername: host, minVersion: 'TLSv1.2' },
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

/**
 * Chuyển đổi mã lỗi kỹ thuật SMTP sang thông báo tiếng Việt theo đúng nhà cung cấp đang cấu hình.
 *
 * @param {Error & { smtpCode?: number }} err
 * @param {{ smtpHost?: string, smtpUsername?: string, senderEmail?: string }} [cfg]
 * @returns {string}
 */
const translateSmtpErrorVi = (err, cfg = {}) => {
  const code = err?.smtpCode;
  const msg = String(err?.message || '');
  const host = String(cfg?.smtpHost || 'smtp.gmail.com').toLowerCase();
  const isGmailHost = host.includes('gmail.com') || host.includes('googlemail.com');

  if (code === 535 || code === 534 || /Username and Password not accepted|Application-specific password|Authentication unsuccessful|Invalid login/i.test(msg)) {
    if (isGmailHost) {
      return 'Xác thực Gmail / Google Workspace thất bại (mã 535). Vui lòng kiểm tra đúng Địa chỉ Email và dán Mật khẩu ứng dụng 16 ký tự (Google App Password sau khi bật Xác minh 2 bước), không dùng mật khẩu đăng nhập Gmail thông thường.';
    }
    if (host.includes('resend.com')) {
      return 'Xác thực Resend SMTP thất bại (mã 535). Với Resend, Tài khoản đăng nhập SMTP bắt buộc là "resend" và Khóa xác thực là API Key bắt đầu bằng "re_...".';
    }
    if (host.includes('amazonaws.com')) {
      return 'Xác thực Amazon SES thất bại (mã 535). Vui lòng điền IAM SMTP Username (AKIA...) vào ô Tài khoản đăng nhập SMTP và SMTP Password tương ứng.';
    }
    return 'Xác thực máy chủ SMTP thất bại (mã 535). Vui lòng kiểm tra lại Tài khoản đăng nhập SMTP và Khóa xác thực / Mật khẩu ứng dụng.';
  }
  if (/wrong version number|ssl3_get_record|tls_validate_record_header/i.test(msg)) {
    return 'Lệch chế độ mã hóa TLS của cổng SMTP. Cổng 465 dùng SSL/TLS trực tiếp, còn cổng 587 / 2525 dùng STARTTLS — vui lòng chọn lại đúng cổng & chuẩn bảo mật.';
  }
  if (/ENOTFOUND|EAI_AGAIN/i.test(msg)) {
    return `Không phân giải được tên miền máy chủ SMTP (${cfg?.smtpHost || 'SMTP'}). Vui lòng kiểm tra lại địa chỉ Máy chủ SMTP và kết nối mạng.`;
  }
  if (/ECONNREFUSED|ETIMEDOUT|Quá thời gian chờ/i.test(msg)) {
    return `Không thể kết nối tới ${cfg?.smtpHost || 'máy chủ SMTP'}:${cfg?.smtpPort || 465}. Vui lòng thử đổi giữa cổng 465 (SSL/TLS) và 587 (STARTTLS) hoặc kiểm tra tường lửa chiều ra của VPS.`;
  }
  if (code === 550 || code === 553 || code === 554) {
    return `Máy chủ SMTP từ chối địa chỉ gửi/nhận (mã ${code}). Hãy kiểm tra địa chỉ Email gửi đi đã được xác minh tên miền (SPF/DKIM) trên nhà cung cấp SMTP chưa.`;
  }
  return `Không thể gửi email qua SMTP: ${msg}`;
};

/**
 * Thực thi phiên gửi thư qua kết nối TCP/TLS tới máy chủ SMTP.
 *
 * @param {{
 *   cfg: { smtpHost: string, smtpPort: number, secure?: boolean, senderEmail: string, smtpUsername?: string, senderName?: string, appPassword: string },
 *   cleanTo: string,
 *   subject: string,
 *   html: string,
 *   text?: string
 * }} params
 * @returns {Promise<{ success: true, recipient: string }>}
 */
const deliverEmailOverSmtp = async ({ cfg, cleanTo, subject, html, text = '' }) => {
  const host = String(cfg.smtpHost || 'smtp.gmail.com').trim();
  const port = Number(cfg.smtpPort) || 465;
  // Cổng 587 / 2525 luôn dùng STARTTLS; cổng 465 luôn dùng SSL/TLS trực tiếp để tránh lỗi SSL wrong version number
  const useImplicitTls = port === 465 ? true : port === 587 || port === 2525 ? false : Boolean(cfg.secure);
  const authUser = String(cfg.smtpUsername || cfg.senderEmail || '').trim();
  const cleanPass = String(cfg.appPassword || '').replace(/\s+/g, '');
  const ehloDomain = resolveSmtpDomain(cfg.senderEmail);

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
    // Bước 1: Chờ lời chào 220 và thương lượng EHLO + nâng cấp STARTTLS nếu đi cổng 587
    const greeting = await session.readResponse();
    if (greeting.code !== 220) {
      throw new Error(`Máy chủ SMTP từ chối kết nối (${greeting.code}): ${greeting.text}`);
    }

    let ehloResp = await session.sendCommand(`EHLO ${ehloDomain}`, [250]);
    const isLoopbackHost = host === '127.0.0.1' || host === 'localhost' || host === '::1';
    const shouldUpgradeStartTls =
      !useImplicitTls && (/\bSTARTTLS\b/i.test(ehloResp.text) || (!isLoopbackHost && (port === 587 || port === 2525)));
    if (shouldUpgradeStartTls) {
      await session.sendCommand('STARTTLS', [220]);
      await session.upgradeToTls(host);
      ehloResp = await session.sendCommand(`EHLO ${ehloDomain}`, [250]);
    }

    // Bước 2: Xác thực SMTP (hỗ trợ cả AUTH PLAIN và AUTH LOGIN)
    const advertisesPlainOnly =
      /AUTH[^\n]*\bPLAIN\b/i.test(ehloResp.text) && !/AUTH[^\n]*\bLOGIN\b/i.test(ehloResp.text);

    if (advertisesPlainOnly) {
      const plainToken = Buffer.from(`\u0000${authUser}\u0000${cleanPass}`, 'utf8').toString('base64');
      await session.sendCommand(`AUTH PLAIN ${plainToken}`, [235]);
    } else {
      await session.sendCommand('AUTH LOGIN', [334]);
      await session.sendCommand(Buffer.from(authUser, 'utf8').toString('base64'), [334]);
      await session.sendCommand(Buffer.from(cleanPass, 'utf8').toString('base64'), [235]);
    }

    // Bước 3: Truyền phong bì và nội dung MIME đa phần (Text + HTML UTF-8)
    const fromAddr = sanitizeEmailAngleAddr(cfg.senderEmail);
    await session.sendCommand(`MAIL FROM:<${fromAddr}>`, [250]);
    await session.sendCommand(`RCPT TO:<${cleanTo}>`, [250, 251]);
    await session.sendCommand('DATA', [354]);

    const boundary = `kindexa_part_${Date.now().toString(36)}`;
    const plainFallback = text || String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const messageId = `<${Date.now()}.${Math.random().toString(36).slice(2)}@${ehloDomain}>`;

    const mimeLines = [
      `From: ${encodeMimeHeaderUtf8(cfg.senderName || 'Hệ thống Quản lý Mầm non Kindexa')} <${fromAddr}>`,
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
    throw Object.assign(new Error(translateSmtpErrorVi(err, cfg)), {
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

module.exports = {
  sanitizeEmailAngleAddr,
  translateSmtpErrorVi,
  deliverEmailOverSmtp
};
