/**
 * Danh mục cấu hình hiển thị trực quan cho 16 Phân hệ Phần mềm (6 Gói Nền + 10 Gói Add-on Mở rộng).
 * Bổ sung biểu tượng, nhóm nghiệp vụ, sắc thái màu, vai trò thụ hưởng và lối tắt quản trị
 * để thay thế danh sách huy hiệu phẳng cũ trên trang Quản lý Phân hiệu & Vận hành.
 */
import { MODULE_METADATA } from '../../../utils/tenantModules';

export const PACKAGE_FILTER_TABS = Object.freeze([
  { key: 'addon', label: 'Gói Add-on Mở rộng' },
  { key: 'core', label: 'Gói Nền tảng Cốt lõi' },
  { key: 'all', label: 'Toàn bộ Phân hệ' },
]);

/**
 * Cấu hình hiển thị chi tiết cho từng `moduleKey`.
 * NOTE: `adminRoute` chỉ khai báo các đường dẫn mà tài khoản Quản trị trường (`admin`) được phép mở trực tiếp.
 */
const VISUAL_CATALOG = Object.freeze({
  // ================= 10 GÓI MỞ RỘNG (ADD-ONS) =================
  nutrition: {
    icon: 'utensils',
    tone: 'amber',
    domainLabel: 'Bán trú & Dinh dưỡng',
    targetRoles: 'Bếp trưởng · Hiệu trưởng · Phụ huynh',
    highlights: ['Thực đơn tuần 5 ngày', 'Cảnh báo dị ứng & Lưu mẫu 24h'],
    adminRoute: null,
  },
  finance: {
    icon: 'money',
    tone: 'emerald',
    domainLabel: 'Tài chính & Kế toán',
    targetRoles: 'Kế toán · Hiệu trưởng · Phụ huynh',
    highlights: ['Biểu phí & Trừ ăn nghỉ phép', 'Sổ quỹ đối soát & Hoàn phí'],
    adminRoute: null,
  },
  hr: {
    icon: 'users',
    tone: 'blue',
    domainLabel: 'Nhân sự & Chấm công',
    targetRoles: 'Nhân sự (HR) · Kế toán · Hiệu trưởng',
    highlights: ['Hồ sơ hợp đồng & Phân ca', 'Bảng chấm công & Tính lương'],
    adminRoute: null,
  },
  timekeeping: {
    icon: 'cpu',
    tone: 'teal',
    domainLabel: 'Thiết bị & Phần cứng',
    targetRoles: 'Quản trị trường · Nhân sự (HR)',
    highlights: ['Đồng bộ khuôn mặt ISAPI', 'Cầu nối LAN & Trạm Check-in'],
    adminRoute: { to: '/devices', label: 'Cấu hình thiết bị' },
  },
  procurement: {
    icon: 'package',
    tone: 'violet',
    domainLabel: 'Tài sản & Mua sắm',
    targetRoles: 'Quản trị trường · Kế toán · BGH',
    highlights: ['Kiểm kê tài sản lớp/bếp', 'Đề xuất mua sắm & Bảo trì'],
    adminRoute: { to: '/assets', label: 'Mở kho tài sản' },
  },
  daily_care: {
    icon: 'heart',
    tone: 'rose',
    domainLabel: 'Chăm sóc Trẻ tại lớp',
    targetRoles: 'Giáo viên · Phụ huynh',
    highlights: ['Nhật ký ăn - ngủ - vệ sinh', 'Sổ Bé Ngoan gửi Phụ huynh'],
    adminRoute: null,
  },
  pickups: {
    icon: 'qrCode',
    tone: 'emerald',
    domainLabel: 'An toàn Đón trả trẻ',
    targetRoles: 'Giáo viên · Bảo vệ · Phụ huynh',
    highlights: ['Người đón ủy quyền hợp lệ', 'Xác thực OTP đón thay 1 lần'],
    adminRoute: null,
  },
  guard: {
    icon: 'shield',
    tone: 'amber',
    domainLabel: 'An ninh Cổng trường',
    targetRoles: 'Bảo vệ · Ban Giám hiệu',
    highlights: ['Sổ trực cổng & Khách ra vào', 'Ghi nhận giao hàng & Sự cố'],
    adminRoute: null,
  },
  chat: {
    icon: 'chat',
    tone: 'blue',
    domainLabel: 'Kết nối Gia đình',
    targetRoles: 'Giáo viên · Phụ huynh',
    highlights: ['Nhắn tin 1-1 thời gian thực', 'Bảng tin thông báo riêng lớp'],
    adminRoute: null,
  },
  feedback: {
    icon: 'clipboardCheck',
    tone: 'violet',
    domainLabel: 'Phản hồi & Hồ sơ số',
    targetRoles: 'Phụ huynh · Ban Giám hiệu',
    highlights: ['Hòm thư góp ý nhà trường', 'Duyệt đề nghị cập nhật hồ sơ'],
    adminRoute: null,
  },

  // ================= 6 GÓI NỀN TẢNG CỐT LÕI (CORE) =================
  classrooms: {
    icon: 'classes',
    tone: 'emerald',
    domainLabel: 'Khung Trường & Lớp',
    targetRoles: 'Quản trị trường · BGH · Giáo viên',
    highlights: ['Khung lớp theo nhóm tuổi', 'Định mức sĩ số & Gán GVCN'],
    adminRoute: { to: '/classrooms', label: 'Quản lý lớp học' },
  },
  students: {
    icon: 'students',
    tone: 'amber',
    domainLabel: 'Quản lý Học sinh',
    targetRoles: 'Quản trị trường · BGH · Giáo viên',
    highlights: ['Lý lịch, dị ứng & BHYT', 'Biểu đồ cân đo & Tiêm chủng'],
    adminRoute: { to: '/students', label: 'Mở hồ sơ học sinh' },
  },
  attendance: {
    icon: 'attendance',
    tone: 'teal',
    domainLabel: 'Chuyên cần Hằng ngày',
    targetRoles: 'Giáo viên · BGH · Phụ huynh',
    highlights: ['Điểm danh sáng & báo vắng', 'Duyệt đơn xin nghỉ trực tuyến'],
    adminRoute: null,
  },
  accounts: {
    icon: 'shieldCheck',
    tone: 'blue',
    domainLabel: 'Định danh & Phân quyền',
    targetRoles: 'Quản trị trường · Nhân sự (HR)',
    highlights: ['Cấp tài khoản 8 vai trò', 'In phiếu bàn giao mật khẩu'],
    adminRoute: { to: '/accounts', label: 'Cấp phát tài khoản' },
  },
  reports: {
    icon: 'chart',
    tone: 'violet',
    domainLabel: 'Điều hành Ban Giám hiệu',
    targetRoles: 'Hiệu trưởng · Phó Hiệu trưởng',
    highlights: ['Bức tranh tổng thể toàn trường', 'Kho báo cáo định kỳ xuất biểu'],
    adminRoute: null,
  },
  notifications: {
    icon: 'bell',
    tone: 'rose',
    domainLabel: 'Truyền thông Nội bộ',
    targetRoles: 'Toàn bộ Nhân sự & Quản trị',
    highlights: ['Công văn & Thông báo trường', 'Chuông nhắc việc tự động'],
    adminRoute: { to: '/internal-notices', label: 'Mở bảng tin nội bộ' },
  },
});

const ORDERED_ADDON_KEYS = [
  'nutrition',
  'finance',
  'hr',
  'timekeeping',
  'procurement',
  'daily_care',
  'pickups',
  'guard',
  'chat',
  'feedback',
];

const ORDERED_CORE_KEYS = [
  'classrooms',
  'students',
  'attendance',
  'accounts',
  'reports',
  'notifications',
];

/**
 * Tổng hợp danh sách thẻ phân hệ kèm trạng thái kích hoạt thực tế của trường.
 *
 * @param {string[]} [enabledModules=[]] Danh sách `moduleKey` đang mở khóa của trường
 * @returns {{
 *   allItems: Array<object>,
 *   addonItems: Array<object>,
 *   coreItems: Array<object>,
 *   enabledAddonCount: number,
 *   enabledCoreCount: number,
 *   totalEnabledCount: number
 * }} Dữ liệu phân nhóm sẵn cho giao diện
 */
export function buildSchoolPackageCatalog(enabledModules = []) {
  const activeSet = new Set(Array.isArray(enabledModules) ? enabledModules : []);
  const hasExplicitGate = activeSet.size > 0;

  const mapKeyToItem = (key) => {
    const baseMeta = MODULE_METADATA[key] || {
      label: key,
      tier: 'addon',
      description: '',
    };
    const visual = VISUAL_CATALOG[key] || {
      icon: 'grid',
      tone: 'emerald',
      domainLabel: 'Phân hệ nghiệp vụ',
      targetRoles: 'Nhà trường',
      highlights: [],
      adminRoute: null,
    };

    const isEnabled = hasExplicitGate ? activeSet.has(key) : baseMeta.tier === 'core';

    return {
      key,
      label: baseMeta.label,
      tier: baseMeta.tier,
      description: baseMeta.description,
      isEnabled,
      ...visual,
    };
  };

  const addonItems = ORDERED_ADDON_KEYS.map(mapKeyToItem).sort(
    (a, b) => Number(b.isEnabled) - Number(a.isEnabled)
  );
  const coreItems = ORDERED_CORE_KEYS.map(mapKeyToItem);
  const allItems = [...addonItems, ...coreItems];

  return {
    allItems,
    addonItems,
    coreItems,
    enabledAddonCount: addonItems.filter((item) => item.isEnabled).length,
    enabledCoreCount: coreItems.filter((item) => item.isEnabled).length,
    totalEnabledCount: allItems.filter((item) => item.isEnabled).length,
  };
}
