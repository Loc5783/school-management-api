'use strict';

/**
 * @fileoverview [P3-13] Chính sách đánh giá độ tin cậy tên miền Email hệ thống & khuyến nghị cấu hình
 * tên miền riêng kèm xác thực DNS (`SPF`, `DKIM`, `DMARC`) thay cho hộp thư Gmail cá nhân.
 */

const PERSONAL_FREEMAIL_DOMAINS = [
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.com.vn',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'icloud.com',
  'me.com'
];

const DEFAULT_PRODUCTION_DOMAIN = 'chaosin3d.io.vn';

const CUSTOM_DOMAIN_SMTP_PRESETS = [
  {
    key: 'gmail_app_password',
    label: 'Gmail (App Password 16 ký tự)',
    provider: 'gmail',
    smtpHost: 'smtp.gmail.com',
    smtpPort: 465,
    defaultSmtpUsername: '',
    keepCurrentSender: true,
    spfInclude: 'include:_spf.google.com'
  },
  {
    key: 'google_workspace',
    label: 'Google Workspace (Tên miền riêng)',
    provider: 'custom_smtp',
    smtpHost: 'smtp.gmail.com',
    smtpPort: 465,
    defaultSmtpUsername: '',
    spfInclude: 'include:_spf.google.com'
  },
  {
    key: 'resend',
    label: 'Resend SMTP (Tên miền riêng)',
    provider: 'custom_smtp',
    smtpHost: 'smtp.resend.com',
    smtpPort: 465,
    defaultSmtpUsername: 'resend',
    spfInclude: 'include:amazonses.com'
  },
  {
    key: 'ses_ap_southeast_1',
    label: 'Amazon SES (Singapore)',
    provider: 'custom_smtp',
    smtpHost: 'email-smtp.ap-southeast-1.amazonaws.com',
    smtpPort: 465,
    defaultSmtpUsername: '',
    spfInclude: 'include:amazonses.com'
  },
  {
    key: 'zoho_pro',
    label: 'Zoho Mail Tên miền riêng',
    provider: 'custom_smtp',
    smtpHost: 'smtppro.zoho.com',
    smtpPort: 465,
    defaultSmtpUsername: '',
    spfInclude: 'include:zoho.com'
  }
];

/**
 * Trích xuất phần tên miền sau dấu `@` từ một địa chỉ email.
 *
 * @param {string} email
 * @returns {string}
 */
function extractEmailDomain(email) {
  const clean = String(email || '').trim().toLowerCase();
  const atIndex = clean.lastIndexOf('@');
  if (atIndex <= 0 || atIndex === clean.length - 1) return '';
  return clean.slice(atIndex + 1);
}

/**
 * Kiểm tra tên miền có phải dịch vụ email miễn phí cá nhân (`@gmail.com`, `@yahoo.com`...) hay không.
 *
 * @param {string} domainOrEmail
 * @returns {boolean}
 */
function isPersonalFreemailAddress(domainOrEmail) {
  const clean = String(domainOrEmail || '').trim().toLowerCase();
  const domain = clean.includes('@') ? extractEmailDomain(clean) : clean;
  if (!domain) return false;
  return PERSONAL_FREEMAIL_DOMAINS.includes(domain);
}

/**
 * Đánh giá cấu hình Email gửi hệ thống và sinh bộ bản ghi DNS (`SPF`, `DKIM`, `DMARC`) gợi ý theo tên miền tổ chức.
 *
 * @param {string} senderEmail Địa chỉ email đang cấu hình gửi đi
 * @param {string} [supportEmail=''] Email hỗ trợ thương hiệu để suy ra tên miền tổ chức nếu có
 * @returns {{
 *   hasSender: boolean,
 *   senderDomain: string,
 *   isPersonalFreemail: boolean,
 *   status: 'unconfigured' | 'personal_freemail_warning' | 'custom_domain_ready',
 *   recommendedDomain: string,
 *   recommendedSenderEmail: string,
 *   dnsChecklist: Array<{ type: string, host: string, value: string, purpose: string }>
 * }}
 */
function evaluateSenderDomainDeliverability(senderEmail, supportEmail = '') {
  const senderDomain = extractEmailDomain(senderEmail);
  const supportDomain = extractEmailDomain(supportEmail);
  const hasSender = Boolean(senderDomain);
  const isPersonalFreemail = hasSender && isPersonalFreemailAddress(senderDomain);

  const recommendedDomain =
    (!isPersonalFreemail && senderDomain) ||
    (supportDomain && !isPersonalFreemailAddress(supportDomain) ? supportDomain : DEFAULT_PRODUCTION_DOMAIN);

  const recommendedSenderEmail = `no-reply@${recommendedDomain}`;

  let status = 'unconfigured';
  if (hasSender) {
    status = isPersonalFreemail ? 'personal_freemail_warning' : 'custom_domain_ready';
  }

  const dnsChecklist = [
    {
      code: 'SPF',
      type: 'TXT',
      host: '@',
      value: 'v=spf1 include:_spf.google.com include:amazonses.com ~all',
      purpose: 'Xác thực danh sách máy chủ SMTP được phép gửi thư thay mặt tên miền (chống giả mạo Return-Path).'
    },
    {
      code: 'DKIM',
      type: 'TXT / CNAME',
      host: `kindexa._domainkey.${recommendedDomain}`,
      value: 'v=DKIM1; k=rsa; p=<KHÓA_CÔNG_KHAI_2048_BIT_TỪ_NHÀ_CUNG_CẤP_SMTP>',
      purpose: 'Ký số mật mã RSA-2048 lên tiêu đề thư để Gmail/Outlook xác minh nội dung thư không bị sửa đổi.'
    },
    {
      code: 'DMARC',
      type: 'TXT',
      host: `_dmarc.${recommendedDomain}`,
      value: `v=DMARC1; p=quarantine; rua=mailto:postmaster@${recommendedDomain}; pct=100; adkim=s; aspf=s`,
      purpose: 'Chính sách liên kết SPF + DKIM với tên miền From, cách ly thư giả mạo thương hiệu nhà trường.'
    }
  ];

  return {
    hasSender,
    senderDomain,
    isPersonalFreemail,
    status,
    recommendedDomain,
    recommendedSenderEmail,
    dnsChecklist
  };
}

module.exports = {
  PERSONAL_FREEMAIL_DOMAINS,
  DEFAULT_PRODUCTION_DOMAIN,
  CUSTOM_DOMAIN_SMTP_PRESETS,
  extractEmailDomain,
  isPersonalFreemailAddress,
  evaluateSenderDomainDeliverability
};
