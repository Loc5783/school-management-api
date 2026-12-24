/**
 * @fileoverview Bộ hướng dẫn cấu hình nhanh theo nhà cung cấp Máy chủ Email SMTP (`smtpProviderGuide`).
 *
 * Trả về tiêu đề, các bước thực hiện và nhãn gợi ý (`placeholder`) tương ứng với `smtpHost`
 * (Gmail / Google Workspace, Resend, Amazon SES, Zoho Mail hoặc SMTP tên miền riêng).
 */

/**
 * Tra cứu hướng dẫn cấu hình ngắn gọn theo tên miền máy chủ SMTP đang chọn.
 *
 * @param {string} [smtpHost='']
 * @returns {{ title: string, steps: string[], secretPlaceholder: string, usernamePlaceholder: string }}
 */
export function resolveProviderGuide(smtpHost = '') {
  const host = String(smtpHost || '').trim().toLowerCase();
  if (host.includes('resend.com')) {
    return {
      title: 'Hướng dẫn cấu hình Resend SMTP (Tên miền riêng):',
      steps: [
        '1. Xác minh tên miền gửi thư (SPF & DKIM) trên trang quản trị Resend.',
        '2. Điền Tài khoản đăng nhập SMTP là "resend" (hệ thống đã điền sẵn khi chọn mẫu).',
        '3. Tạo API Key (bắt đầu bằng "re_...") và dán vào ô Khóa xác thực SMTP bên trên.'
      ],
      secretPlaceholder: 'Dán Resend API Key (VD: re_123456789_abcdefghijklmnop)',
      usernamePlaceholder: 'resend'
    };
  }
  if (host.includes('amazonaws.com')) {
    return {
      title: 'Hướng dẫn cấu hình Amazon SES SMTP:',
      steps: [
        '1. Xác minh tên miền / địa chỉ Email gửi đi trên AWS SES Console (ap-southeast-1).',
        '2. Vào SMTP Settings → Create SMTP Credentials để lấy IAM SMTP Username & Password.',
        '3. Điền IAM SMTP Username (AKIA...) vào ô Tài khoản đăng nhập SMTP và SMTP Password vào ô Khóa xác thực.'
      ],
      secretPlaceholder: 'Nhập Amazon SES SMTP Password',
      usernamePlaceholder: 'IAM SMTP Username (VD: AKIAIOSFODNN7EXAMPLE)'
    };
  }
  if (host.includes('zoho.com')) {
    return {
      title: 'Hướng dẫn cấu hình Zoho Mail Tên miền riêng:',
      steps: [
        '1. Đăng nhập Zoho Mail quản trị → Bật IMAP/SMTP Access cho hộp thư gửi đi.',
        '2. Nếu tài khoản bật xác thực 2 lớp (2FA), vào Security → App Passwords để tạo mật khẩu ứng dụng.',
        '3. Để trống ô Tài khoản đăng nhập SMTP (mặc định dùng chính Địa chỉ Email gửi đi).'
      ],
      secretPlaceholder: 'Nhập Mật khẩu ứng dụng Zoho Mail',
      usernamePlaceholder: 'Để trống = dùng Email gửi đi'
    };
  }
  return {
    title: 'Hướng dẫn lấy Mật khẩu ứng dụng Gmail / Google Workspace (16 ký tự) trong 30 giây:',
    steps: [
      '1. Đăng nhập hộp thư Google gửi đi → Mở Quản lý Tài khoản Google → Bảo mật và bật Xác minh 2 bước.',
      '2. Tìm mục Mật khẩu ứng dụng (App Passwords) → Đặt tên "Kindexa" → Bấm Tạo.',
      '3. Sao chép chuỗi 16 ký tự Google cấp và dán vào ô Khóa xác thực SMTP ở trên (không dùng mật khẩu đăng nhập Gmail thông thường).'
    ],
    secretPlaceholder: 'Nhập 16 ký tự Mật khẩu ứng dụng Google (VD: abcd efgh ijkl mnop)',
    usernamePlaceholder: 'Để trống = dùng chính Địa chỉ Email gửi đi'
  };
}
