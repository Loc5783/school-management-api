import { useState } from 'react';
import Icon from '../Icon';
import EmailDeliverabilityAdvisor from './EmailDeliverabilityAdvisor';
import { resolveProviderGuide } from './smtpProviderGuide';
import './SuperAdminEmailSmtpSection.css';

/**
 * @fileoverview Phân khu Cấu hình Máy chủ Email Hệ thống (SMTP) dành cho `SuperAdmin`.
 *
 * Hỗ trợ:
 * - Lưu riêng Cấu hình Email SMTP chỉ với 1 cú nhấp chuột (không phụ thuộc các mục cấu hình khác).
 * - Gửi thử Email kiểm tra kết nối trực tiếp trước hoặc sau khi lưu.
 * - Cảnh báo trung thực khi khóa mã hóa máy chủ xoay vòng (`isDecryptionBroken`) và chống trình duyệt
 *   tự động điền đè mật khẩu đăng nhập Admin vào ô Mật khẩu ứng dụng SMTP.
 */
export default function SuperAdminEmailSmtpSection({
  emailConfig,
  supportEmail = '',
  hasEmailUnsavedChanges = false,
  savingEmail = false,
  emailSaveNotice = null,
  testRecipient = '',
  testingEmail = false,
  testEmailNotice = null,
  onChangeEmailConfig,
  onSaveEmailOnly,
  onChangeTestRecipient,
  onSendTestEmail
}) {
  const [showSmtpPass, setShowSmtpPass] = useState(false);
  const [secretInputUnlocked, setSecretInputUnlocked] = useState(false);

  const patchEmail = (patch) => {
    onChangeEmailConfig?.({
      ...emailConfig,
      ...patch
    });
  };

  const guide = resolveProviderGuide(emailConfig.smtpHost);
  const typedNewSecret = String(emailConfig.appPassword || '').replace(/\s+/g, '').length > 0;
  const isBrokenWithoutNewInput = Boolean(emailConfig.isDecryptionBroken && !typedNewSecret);
  const isReady = Boolean(emailConfig.enabled && emailConfig.senderEmail && (emailConfig.hasAppPassword || typedNewSecret) && !isBrokenWithoutNewInput);

  return (
    <section className="hn-form-section-card" id="sa-email-smtp-section">
      <div className="sa-smtp-head-row">
        <div className="hn-section-head" style={{ marginBottom: 0, flex: '1 1 420px' }}>
          <span className="hn-section-icon green">
            <Icon name="mail" size={20} />
          </span>
          <div>
            <h3>5. Cấu hình Máy chủ Email Hệ thống (SMTP · SPF / DKIM / DMARC)</h3>
            <p>
              Kênh gửi email tự động toàn hệ thống (mã OTP 2FA, khôi phục mật khẩu và cảnh báo vận hành). Khóa xác thực SMTP được mã hóa chuẩn AES-256-GCM trên máy chủ.
            </p>
          </div>
        </div>

        <span className={`sa-smtp-status-badge ${isBrokenWithoutNewInput ? 'is-warning' : isReady ? 'is-ready' : 'is-off'}`}>
          <Icon name={isBrokenWithoutNewInput ? 'alertTriangle' : isReady ? 'checkCircle' : 'mail'} size={14} />
          {isBrokenWithoutNewInput
            ? 'Cần nhập lại khóa SMTP'
            : isReady
              ? 'SMTP sẵn sàng hoạt động'
              : emailConfig.enabled
                ? 'Thiếu thông tin cấu hình'
                : 'Đang tắt gửi tự động'}
        </span>
      </div>

      <div className="hn-fields-stack" style={{ marginTop: 14 }}>
        <EmailDeliverabilityAdvisor
          emailConfig={emailConfig}
          supportEmail={supportEmail}
          onApplyCustomDomainPreset={(patch) => patchEmail(patch)}
        />

        {isBrokenWithoutNewInput && (
          <div className="sa-smtp-broken-key-alert" role="alert">
            <Icon name="alertCircle" size={18} />
            <div>
              <strong>Cần cập nhật lại Khóa xác thực SMTP / Mật khẩu ứng dụng</strong>
              Khóa bí mật của máy chủ đã được làm mới nên mật khẩu ứng dụng lưu trước đây không thể giải mã. Vui lòng dán lại Mật khẩu ứng dụng (16 ký tự với Gmail) vào ô bên dưới và bấm <strong>Lưu Cấu hình Email</strong>.
            </div>
          </div>
        )}

        <label className={`hn-switch-card ${emailConfig.enabled ? 'is-on' : ''}`}>
          <div className="hn-switch-copy">
            <strong>Bật Dịch vụ Gửi Email Tự động Toàn Hệ thống (SMTP)</strong>
            <span>
              Cho phép hệ thống gửi mã bảo mật 6 chữ số (2FA), liên kết đặt lại mật khẩu và thông báo vận hành từ địa chỉ người gửi chính thức bên dưới.
            </span>
          </div>
          <input
            type="checkbox"
            className="hn-switch-input"
            checked={Boolean(emailConfig.enabled)}
            onChange={(e) => patchEmail({ enabled: e.target.checked })}
          />
          <span className="hn-switch-pill" aria-hidden="true" />
        </label>

        <div className="hn-grid-2">
          <div className="hn-field">
            <label className="hn-field-label" htmlFor="sa-smtp-sender-email">
              Địa chỉ Email hệ thống gửi đi (From) <span className="hn-field-req">*</span>
            </label>
            <input
              id="sa-smtp-sender-email"
              type="email"
              autoComplete="off"
              placeholder="VD: no-reply@chaosin3d.io.vn hoặc hộp thư Gmail"
              value={emailConfig.senderEmail}
              onChange={(e) => patchEmail({ senderEmail: e.target.value })}
            />
            <span className="hn-field-hint">
              Ưu tiên địa chỉ theo tên miền tổ chức đã khai báo SPF, DKIM và DMARC
            </span>
          </div>

          <div className="hn-field">
            <label className="hn-field-label" htmlFor="sa-smtp-sender-name">
              Tên người gửi hiển thị trong hộp thư đến
            </label>
            <input
              id="sa-smtp-sender-name"
              autoComplete="off"
              placeholder="Hệ thống Quản lý Mầm non Kindexa"
              value={emailConfig.senderName}
              onChange={(e) => patchEmail({ senderName: e.target.value })}
            />
            <span className="hn-field-hint">
              Hiển thị ở cột Người gửi trên Gmail / Outlook của người nhận
            </span>
          </div>
        </div>

        <div className="sa-smtp-server-grid">
          <div className="hn-field">
            <label className="hn-field-label" htmlFor="sa-smtp-host">
              Máy chủ SMTP (Host) <span className="hn-field-req">*</span>
            </label>
            <input
              id="sa-smtp-host"
              autoComplete="off"
              placeholder="smtp.gmail.com"
              value={emailConfig.smtpHost}
              onChange={(e) => patchEmail({ smtpHost: e.target.value })}
            />
          </div>

          <div className="hn-field">
            <label className="hn-field-label" htmlFor="sa-smtp-port">
              Cổng &amp; Chuẩn bảo mật
            </label>
            <select
              id="sa-smtp-port"
              value={String(emailConfig.smtpPort || 465)}
              onChange={(e) => {
                const port = Number(e.target.value) || 465;
                patchEmail({
                  smtpPort: port,
                  secure: port === 465
                });
              }}
            >
              <option value="465">465 — SSL/TLS (Khuyên dùng)</option>
              <option value="587">587 — STARTTLS</option>
              <option value="2525">2525 — STARTTLS (Cổng dự phòng)</option>
            </select>
          </div>
        </div>

        <div className="sa-smtp-secret-card">
          <div className="hn-field">
            <label className="hn-field-label" htmlFor="sa-smtp-username">
              Tài khoản đăng nhập SMTP (Tùy chọn)
            </label>
            <input
              id="sa-smtp-username"
              autoComplete="off"
              placeholder={guide.usernamePlaceholder}
              value={emailConfig.smtpUsername || ''}
              onChange={(e) => patchEmail({ smtpUsername: e.target.value })}
            />
            <span className="hn-field-hint">
              Với Gmail / Google Workspace / Zoho để trống; Resend điền <code>resend</code>; Amazon SES điền <code>AKIA...</code>
            </span>
          </div>

          <div className="sa-smtp-secret-label-row">
            <label className="hn-field-label" htmlFor="sa-smtp-app-pwd" style={{ marginBottom: 0 }}>
              Khóa xác thực SMTP / Mật khẩu ứng dụng{' '}
              {!emailConfig.hasAppPassword && <span className="hn-field-req">*</span>}
            </label>

            <span className={`sa-smtp-key-pill ${isBrokenWithoutNewInput ? 'broken' : emailConfig.hasAppPassword ? 'valid' : 'empty'}`}>
              <Icon name={isBrokenWithoutNewInput ? 'alertTriangle' : emailConfig.hasAppPassword ? 'lock' : 'unlock'} size={12} />
              {isBrokenWithoutNewInput
                ? 'Khóa cũ không giải mã được — cần nhập lại'
                : emailConfig.hasAppPassword
                  ? 'Đã lưu khóa mã hóa hợp lệ trên máy chủ'
                  : 'Chưa lưu khóa trên máy chủ'}
            </span>
          </div>

          <div className="sa-smtp-secret-input-wrap">
            <input
              id="sa-smtp-app-pwd"
              name="kindexa_smtp_app_secret_key"
              type={showSmtpPass ? 'text' : 'password'}
              autoComplete="new-password"
              data-lpignore="true"
              data-1p-ignore="true"
              readOnly={!secretInputUnlocked && !emailConfig.appPassword}
              onFocus={() => setSecretInputUnlocked(true)}
              placeholder={
                emailConfig.hasAppPassword && !isBrokenWithoutNewInput
                  ? 'Để trống nếu giữ nguyên khóa đã lưu, hoặc dán khóa mới để thay thế'
                  : guide.secretPlaceholder
              }
              value={emailConfig.appPassword}
              onChange={(e) => patchEmail({ appPassword: e.target.value })}
            />
            <button
              type="button"
              className="sa-smtp-icon-eye-btn"
              data-no-progress="true"
              aria-label={showSmtpPass ? 'Ẩn khóa xác thực SMTP' : 'Hiện khóa xác thực SMTP'}
              title={showSmtpPass ? 'Ẩn khóa xác thực' : 'Hiện khóa xác thực'}
              onClick={() => setShowSmtpPass((v) => !v)}
            >
              <Icon name={showSmtpPass ? 'eyeOff' : 'eye'} size={17} />
            </button>
          </div>

          <span
            className="hn-field-hint"
            style={{ color: isBrokenWithoutNewInput ? '#b91c1c' : emailConfig.hasAppPassword ? '#15803d' : '#64748b' }}
          >
            {typedNewSecret
              ? `Sẵn sàng lưu khóa mới (${emailConfig.appPassword.replace(/\s+/g, '').length} ký tự sau khi bỏ khoảng trắng).`
              : isBrokenWithoutNewInput
                ? 'Hãy dán lại mật khẩu ứng dụng 16 ký tự mới rồi bấm "Lưu Cấu hình Email" ngay bên dưới.'
                : emailConfig.hasAppPassword
                  ? '✓ Khóa xác thực SMTP đã được mã hóa an toàn. Bạn có thể gửi thử ngay bên dưới hoặc để trống khi lưu.'
                  : 'Hệ thống tự động loại bỏ khoảng trắng thừa khi bạn dán mã 16 ký tự từ Google.'}
          </span>
        </div>

        <div className="sa-smtp-guide-box">
          <strong className="guide-title">{guide.title}</strong>
          {guide.steps.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </div>

        <div className="sa-smtp-actions-card">
          <div className="sa-smtp-actions-head">
            <div>
              <div className="sa-smtp-actions-title">
                Lưu nhanh &amp; Kiểm tra kết nối Máy chủ Email SMTP
              </div>
              <div className="sa-smtp-actions-sub">
                Có thể gửi thử ngay với thông tin vừa nhập, hoặc bấm Lưu Cấu hình Email để áp dụng tức thì.
              </div>
            </div>

            <button
              type="button"
              className="button button-primary"
              data-no-progress="true"
              disabled={savingEmail}
              onClick={() => void onSaveEmailOnly?.()}
            >
              <Icon name="check" size={15} />
              <span>
                {savingEmail
                  ? 'Đang lưu Email...'
                  : hasEmailUnsavedChanges
                    ? 'Lưu Cấu hình Email'
                    : 'Lưu lại Cấu hình Email'}
              </span>
            </button>
          </div>

          {emailSaveNotice && (
            <div
              className={emailSaveNotice.type === 'error' ? 'form-error' : 'timekeeping-notice success'}
              role="status"
              style={{ margin: 0 }}
            >
              <Icon name={emailSaveNotice.type === 'error' ? 'alertCircle' : 'check'} size={15} />
              <span>{emailSaveNotice.text}</span>
            </div>
          )}

          {testEmailNotice && (
            <div
              className={testEmailNotice.type === 'error' ? 'form-error' : 'timekeeping-notice success'}
              role="status"
              style={{ margin: 0 }}
            >
              <Icon name={testEmailNotice.type === 'error' ? 'alertCircle' : 'check'} size={15} />
              <span>{testEmailNotice.text}</span>
            </div>
          )}

          <div className="sa-smtp-test-row">
            <input
              type="email"
              autoComplete="off"
              placeholder="Nhập địa chỉ Email nhận thử (VD: dovankhoa091@gmail.com)"
              value={testRecipient}
              onChange={(e) => onChangeTestRecipient?.(e.target.value)}
            />
            <button
              type="button"
              className="button button-secondary"
              data-no-progress="true"
              disabled={testingEmail || !String(testRecipient || '').trim()}
              onClick={() => void onSendTestEmail?.()}
            >
              <Icon name="send" size={15} />
              <span>
                {testingEmail ? 'Đang kết nối SMTP...' : 'Gửi Email kiểm tra kết nối'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
