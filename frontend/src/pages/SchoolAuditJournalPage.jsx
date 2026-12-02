import AppShell from '../components/AppShell';
import HrAuditJournal from '../components/HrAuditJournal';

/**
 * Trang Nhật ký Hoạt động & Phân quyền Hệ thống trong phạm vi đơn vị trường (`tenantId`)
 * dành cho Quản trị viên Hệ thống của Trường (`admin`) và Ban Giám hiệu (`principal`).
 */
export default function SchoolAuditJournalPage() {
  return (
    <AppShell
      title="Nhật ký Hoạt động Nhà trường"
      subtitle="Theo dõi mọi hoạt động cấp tài khoản, thay đổi phân quyền, hồ sơ nhân sự, học sinh, bảng lương và cảnh báo bảo mật của nhà trường."
    >
      <HrAuditJournal />
    </AppShell>
  );
}
