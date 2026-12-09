import PersonalProfile from './PersonalProfile';

/**
 * Giữ tương thích ngược cho đường dẫn `/my-leave-requests`:
 * mở trực tiếp Hồ sơ Cá nhân tại tab Nghỉ phép cá nhân (`?tab=leave`).
 */
export default function StaffLeaveRequests() {
  return <PersonalProfile defaultTab="leave" />;
}
