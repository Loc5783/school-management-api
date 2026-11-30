import PersonalProfile from './PersonalProfile';

/**
 * Giữ tương thích ngược cho đường dẫn `/staff-settings`: mở trực tiếp Hồ sơ Cá nhân tại tab Bảo mật & Đổi mật khẩu
 * (nếu URL không truyền sẵn `?tab=...`).
 */
export default function StaffSettings() {
  return <PersonalProfile defaultTab="security" />;
}
