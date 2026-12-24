import { useState } from 'react';
import Icon from '../Icon';
import deliverabilityPolicy from '../../../../shared/emailDeliverabilityPolicy';

const {
  CUSTOM_DOMAIN_SMTP_PRESETS,
  evaluateSenderDomainDeliverability
} = deliverabilityPolicy;

/**
 * @fileoverview [P3-13] Khối cảnh báo hộp thư Gmail cá nhân & hướng dẫn chuyển sang Email theo tên miền riêng
 * có đầy đủ xác thực `SPF`, `DKIM`, `DMARC` cho hệ thống SaaS Kindexa.
 *
 * @param {{
 *   emailConfig: { provider?: string, senderEmail?: string, smtpHost?: string, smtpPort?: number },
 *   supportEmail?: string,
 *   onApplyCustomDomainPreset: (patch: { provider: string, smtpHost: string, smtpPort: number, secure: boolean, senderEmail?: string }) => void
 * }} props
 */
export default function EmailDeliverabilityAdvisor({
  emailConfig = {},
  supportEmail = '',
  onApplyCustomDomainPreset
}) {
  const [showDnsGuide, setShowDnsGuide] = useState(false);
  const [copiedCode, setCopiedCode] = useState('');

  const assessment = evaluateSenderDomainDeliverability(
    emailConfig?.senderEmail || '',
    supportEmail
  );

  const handleCopyRecord = async (code, value) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(''), 2000);
    } catch {
      // Bỏ qua khi trình duyệt không cấp quyền clipboard
    }
  };

  const isCustomDomain = assessment.status === 'custom_domain_ready';
  const isFreemailWarning = assessment.status === 'personal_freemail_warning';

  return (
    <div
      style={{
        padding: '14px 16px',
        borderRadius: 12,
        background: isCustomDomain ? '#F0FDF4' : '#FFFBEB',
        border: `1.5px solid ${isCustomDomain ? '#86EFAC' : '#F59E0B'}`,
        display: 'grid',
        gap: 10
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', flex: '1 1 360px' }}>
          <span
            style={{
              width: 30,
              height: 30,
              borderRadius: 9,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: isCustomDomain ? '#DCFCE7' : '#FEF3C7',
              color: isCustomDomain ? '#15803D' : '#B45309',
              flexShrink: 0,
              marginTop: 1
            }}
          >
            <Icon name={isCustomDomain ? 'shieldCheck' : 'alertTriangle'} size={17} />
          </span>
          <div style={{ fontSize: 13, lineHeight: 1.5, color: '#334155' }}>
            {isCustomDomain ? (
              <>
                <strong style={{ display: 'block', color: '#14532D', fontSize: 13.5 }}>
                  Đang sử dụng Email tên miền tổ chức (@{assessment.senderDomain})
                </strong>
                <span>
                  Hãy đảm bảo 3 bản ghi xác thực <strong>SPF · DKIM · DMARC</strong> đã được khai báo trên DNS của{' '}
                  <code>{assessment.senderDomain}</code> để thư OTP 2FA &amp; đặt lại mật khẩu vào thẳng Hộp thư đến.
                </span>
              </>
            ) : (
              <>
                <strong style={{ display: 'block', color: '#92400E', fontSize: 13.5 }}>
                  {isFreemailWarning
                    ? `Cảnh báo vận hành Production: Đang dùng hộp thư cá nhân (${emailConfig.senderEmail})`
                    : 'Khuyến nghị Production: Sử dụng Email theo tên miền riêng kèm SPF · DKIM · DMARC'}
                </strong>
                <span>
                  Hộp thư miễn phí <code>@gmail.com</code> bị giới hạn ~500 thư/ngày, dễ rơi vào mục Spam khi gửi đồng loạt cho nhiều trường và không ký được chính sách <strong>DMARC</strong> theo tên miền thương hiệu. Khuyến nghị chuyển sang{' '}
                  <span style={{ whiteSpace: 'nowrap' }}>
                    <code>{assessment.recommendedSenderEmail}</code>.
                  </span>
                </span>
              </>
            )}
          </div>
        </div>

        <button
          type="button"
          className="button button-secondary"
          data-no-progress="true"
          style={{ minHeight: 34, padding: '0 12px', fontSize: 12.5 }}
          onClick={() => setShowDnsGuide((prev) => !prev)}
        >
          {showDnsGuide ? 'Thu gọn cấu hình SPF/DKIM/DMARC' : 'Xem mẫu DNS (SPF · DKIM · DMARC)'}
        </button>
      </div>

      {/* Bộ chọn nhanh mẫu máy chủ SMTP chuẩn */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: '#475569' }}>
          Chọn nhanh mẫu máy chủ SMTP:
        </span>
        {CUSTOM_DOMAIN_SMTP_PRESETS.map((preset) => {
          const isPresetActive =
            String(emailConfig?.smtpHost || '').toLowerCase() === preset.smtpHost.toLowerCase() &&
            (preset.key === 'gmail_app_password'
              ? emailConfig?.provider !== 'custom_smtp'
              : preset.key === 'google_workspace'
                ? emailConfig?.provider === 'custom_smtp'
                : true);
          return (
            <button
              key={preset.key}
              type="button"
              data-no-progress="true"
              onClick={() =>
                onApplyCustomDomainPreset?.({
                  provider: preset.provider || 'custom_smtp',
                  smtpHost: preset.smtpHost,
                  smtpPort: preset.smtpPort,
                  secure: preset.smtpPort === 465,
                  smtpUsername: preset.defaultSmtpUsername ?? '',
                  ...(!preset.keepCurrentSender && (isFreemailWarning || !emailConfig?.senderEmail)
                    ? { senderEmail: assessment.recommendedSenderEmail }
                    : {})
                })
              }
              style={{
                padding: '5px 11px',
                borderRadius: 999,
                border: isPresetActive ? '1.5px solid #15803D' : '1px solid #CBD5E1',
                background: isPresetActive ? '#DCFCE7' : '#FFFFFF',
                color: isPresetActive ? '#14532D' : '#0F172A',
                fontSize: 12,
                fontWeight: isPresetActive ? 800 : 700,
                cursor: 'pointer'
              }}
            >
              {isPresetActive ? `✓ ${preset.label}` : preset.label}
            </button>
          );
        })}
      </div>

      {showDnsGuide && (
        <div
          style={{
            marginTop: 2,
            padding: '12px 14px',
            borderRadius: 10,
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            display: 'grid',
            gap: 8
          }}
        >
          <div style={{ fontSize: 12.5, fontWeight: 800, color: '#0F172A' }}>
            Bảng bản ghi DNS chuẩn cho tên miền <code>{assessment.recommendedDomain}</code> (Cloudflare / Nhân Hòa / PA Việt Nam):
          </div>
          {assessment.dnsChecklist.map((rec) => (
            <div
              key={rec.code}
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                fontSize: 12.2
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div>
                  <strong style={{ color: '#166534' }}>[{rec.code}]</strong>{' '}
                  <span style={{ fontWeight: 700, color: '#334155' }}>Loại {rec.type}</span> · Host:{' '}
                  <code>{rec.host}</code>
                </div>
                <button
                  type="button"
                  data-no-progress="true"
                  onClick={() => void handleCopyRecord(rec.code, rec.value)}
                  style={{
                    border: '1px solid #CBD5E1',
                    background: '#FFFFFF',
                    borderRadius: 6,
                    padding: '2px 8px',
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: '#1E293B',
                    cursor: 'pointer'
                  }}
                >
                  {copiedCode === rec.code ? '✓ Đã chép' : 'Sao chép giá trị'}
                </button>
              </div>
              <code
                style={{
                  display: 'block',
                  marginTop: 4,
                  padding: '5px 8px',
                  borderRadius: 6,
                  background: '#EFF6FF',
                  color: '#1E3A8A',
                  wordBreak: 'break-all'
                }}
              >
                {rec.value}
              </code>
              <small style={{ display: 'block', marginTop: 4, color: '#475569' }}>{rec.purpose}</small>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
