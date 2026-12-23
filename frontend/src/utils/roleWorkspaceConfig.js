/**
 * @fileoverview Cấu hình chuẩn hóa Vai trò Hệ thống (`role`), Chức danh Thực tế (`position`)
 * và Không gian Làm việc Tách biệt cho từng bộ phận trong Trường Mầm Non.
 *
 * Mục tiêu kiến trúc:
 * - Giữ nguyên 8 `User.role` gốc (`admin`, `principal`, `teacher`, `accountant`, `chef`, `hr`, `guard`, `parent`)
 *   để tương thích 100% với tầng bảo mật RBAC trên toàn bộ API Backend.
 * - Sử dụng `position` (Chức danh thực tế lưu đồng bộ trên cả `User.employeeInfo.position` và `Employee.position`)
 *   để phân tách chính xác giao diện trang chủ, menu bên trái và phạm vi chức trách cho từng vị trí:
 *   Hiệu trưởng, Phó Hiệu trưởng, Tổng phụ trách, Tổ trưởng chuyên môn, Giáo viên đứng lớp, Bảo mẫu,
 *   Kế toán trưởng, Kế toán học phí, Nhân sự HR, Hành chính văn thư, Trưởng bếp, Đầu bếp, Phụ bếp,
 *   Bảo vệ cổng, Nhân viên Y tế, Lao công/Tạp vụ, Kỹ thuật bảo trì và Tài xế đưa đón.
 */

import { isRouteAllowedByTenant, isTenantModuleEnabled } from './tenantModules';

export const POSITION_LABELS = {
  campus_admin: 'Admin Cơ sở',
  principal: 'Hiệu trưởng',
  vice_principal: 'Phó Hiệu trưởng',
  head_teacher: 'Quản lý chuyên môn',
  general_supervisor: 'Quản lý chuyên môn',
  youth_leader: 'Quản lý chuyên môn (Nề nếp & Sự kiện)',
  teacher: 'Giáo viên chủ nhiệm',
  assistant_teacher: 'Giáo viên phụ lớp / Bảo mẫu',
  chief_accountant: 'Kế toán trưởng',
  accountant: 'Kế toán học phí & Thu ngân',
  hr: 'Trưởng bộ phận Nhân sự (HR)',
  office_admin: 'Hành chính - Văn thư',
  head_chef: 'Trưởng bếp Bán trú',
  chef: 'Phó bếp / Đầu bếp chính',
  kitchen_helper: 'Phụ bếp / Cấp dưỡng',
  security: 'Bảo vệ & An ninh cổng',
  nurse: 'Nhân viên Y tế học đường',
  cleaner: 'Nhân viên Lao công / Tạp vụ',
  maintenance: 'Nhân viên Kỹ thuật / Bảo trì',
  driver: 'Tài xế xe đưa đón'
};

/**
 * Nhãn Nhóm quyền hệ thống (`User.role`) tách biệt hoàn toàn với Chức danh bổ nhiệm (`position`).
 * Giúp tránh hiển thị mâu thuẫn kiểu "Vai trò: Hiệu trưởng" trên tài khoản có chức danh "Phó Hiệu trưởng".
 */
export const SYSTEM_ROLE_GROUP_LABELS = {
  admin: 'Quản trị trường',
  principal: 'Ban Giám hiệu',
  teacher: 'Giáo viên & Chuyên môn',
  accountant: 'Tài chính & Kế toán',
  hr: 'Nhân sự & Hành chính (HR)',
  chef: 'Bếp ăn Bán trú',
  guard: 'An ninh & Vận hành',
  parent: 'Phụ huynh học sinh',
  superadmin: 'Quản trị Nền tảng SaaS'
};

export function getSystemRoleGroupLabel(role, account = null) {
  if (role === 'admin' && account && isBranchLockedUser(account)) {
    return 'Quản trị Cơ sở';
  }
  return SYSTEM_ROLE_GROUP_LABELS[role] || role || 'Nhân sự trường';
}

export const ACCOUNT_ROLE_BY_POSITION = {
  campus_admin: 'admin',
  principal: 'principal',
  vice_principal: 'principal',
  head_teacher: 'teacher',
  general_supervisor: 'teacher',
  youth_leader: 'teacher',
  teacher: 'teacher',
  assistant_teacher: 'teacher',
  chief_accountant: 'accountant',
  accountant: 'accountant',
  hr: 'hr',
  office_admin: 'hr',
  head_chef: 'chef',
  chef: 'chef',
  kitchen_helper: 'chef',
  security: 'guard',
  nurse: 'guard',
  cleaner: 'guard',
  maintenance: 'guard',
  driver: 'guard'
};

export function resolveRoleFromPosition(position, fallbackRole = 'teacher') {
  return ACCOUNT_ROLE_BY_POSITION[position] || fallbackRole;
}

export const DEFAULT_POSITION_BY_ROLE = {
  admin: 'principal',
  principal: 'principal',
  teacher: 'teacher',
  accountant: 'accountant',
  hr: 'hr',
  chef: 'chef',
  guard: 'security'
};

export const SUPPORT_NON_SECURITY_POSITIONS = ['nurse', 'cleaner', 'maintenance', 'driver'];

/**
 * Danh mục 6 nhóm chức trách cốt lõi (bố cục 3x2 cân đối) trong Trường Mầm Non.
 * Gom chung toàn bộ cấp Lãnh đạo & Quản lý chuyên môn (Hiệu trưởng, Phó Hiệu trưởng,
 * Quản lý chuyên môn / Tổng phụ trách) vào 1 thẻ duy nhất để dễ quản lý và sát thực tế vận hành:
 * - Admin trường có thể bổ nhiệm cả 3 vị trí (kể cả Hiệu trưởng).
 * - Nhân sự (HR) có thể bổ nhiệm/thăng chức lên Phó Hiệu trưởng và Quản lý chuyên môn / Tổng phụ trách.
 */
export const PROVISIONING_ROLE_GROUPS = [
  {
    groupKey: 'leadership',
    role: 'principal',
    defaultPosition: 'principal',
    adminOnly: false,
    icon: 'chart',
    tone: 'violet',
    title: 'Ban Giám hiệu & Quản lý Chuyên môn',
    shortDesc: 'Hiệu trưởng, Phó Hiệu trưởng & Quản lý chuyên môn toàn trường',
    homeLabel: 'Tự động mở không gian Lãnh đạo / Điều phối theo chức vụ',
    positions: [
      {
        value: 'principal',
        role: 'principal',
        adminOnly: true,
        hqAdminOnly: true,
        label: 'Hiệu trưởng (Toàn trường)',
        homeLabel: 'Báo cáo Toàn trường & Phê duyệt (/principal)',
        duty: 'Lãnh đạo toàn trường: xem báo cáo hợp nhất các cơ sở & phê duyệt lương, hoàn phí, chi vận hành.',
        allowedModules: [
          'Báo cáo Tổng hợp Tài chính, Sĩ số, Quỹ lương toàn trường',
          'Phê duyệt Bảng lương tháng, Hoàn học phí & Chi vận hành',
          'Điều phối & xem dữ liệu tất cả Cơ sở trực thuộc'
        ],
        isolatedNote: 'Chỉ Admin Tổng (Cơ sở chính) được bổ nhiệm Hiệu trưởng.'
      },
      {
        value: 'campus_admin',
        role: 'admin',
        adminOnly: true,
        hqAdminOnly: true,
        label: 'Admin Cơ sở',
        homeLabel: 'Quản trị Cơ sở (/campuses)',
        duty: 'Quản trị hệ thống riêng của 1 Cơ sở: lớp học, hồ sơ học sinh, cấp tài khoản nhân sự & máy chấm công trong cơ sở đó.',
        allowedModules: [
          'Quản lý Lớp học, Học sinh & Điểm danh trong Cơ sở',
          'Cấp tài khoản nhân sự & phụ huynh thuộc Cơ sở',
          'Kết nối Máy chấm công & Thông báo nội bộ Cơ sở'
        ],
        isolatedNote: 'Cách ly 100% trong Cơ sở được gán; không xem cơ sở khác hoặc khóa kỳ kế toán.'
      },
      {
        value: 'vice_principal',
        role: 'principal',
        adminOnly: false,
        label: 'Phó Hiệu trưởng',
        homeLabel: 'Điều hành Chuyên môn & Bán trú (/principal)',
        duty: 'Điều hành chuyên môn & bán trú tại Cơ sở: lớp học, điểm danh, thực đơn – lưu mẫu 24h, duyệt nghỉ phép & sự cố.',
        allowedModules: [
          'Điều hành Lớp học, Điểm danh & Đón trả trẻ tại cơ sở',
          'Giám sát Thực đơn, Suất ăn & Lưu mẫu 24h',
          'Duyệt đơn nghỉ phép & Tiếp nhận phản hồi Phụ huynh'
        ],
        isolatedNote: 'Ẩn Sổ quỹ thu-chi và Bảng lương tổng; khóa phạm vi theo Cơ sở được giao.'
      },
      {
        value: 'head_teacher',
        role: 'teacher',
        adminOnly: false,
        label: 'Quản lý chuyên môn',
        homeLabel: 'Bàn làm việc Quản lý chuyên môn (/dashboard)',
        duty: 'Điều phối chuyên môn khối lớp, phê duyệt thực đơn bán trú tuần cùng Ban Giám hiệu, theo dõi nề nếp chuyên cần & sự kiện nhà trường.',
        allowedModules: [
          'Phê duyệt & công bố Thực đơn tuần, kiểm tra Lưu mẫu 24h',
          'Bàn điều phối Chuyên môn, Nề nếp & Sự kiện nhà trường',
          'Theo dõi Điểm danh & Báo cáo chuyên cần các lớp',
          'Đề xuất mua sắm học cụ / vật tư hoạt động ngoại khóa'
        ],
        isolatedNote: 'Không truy cập Học phí, Sổ quỹ kế toán hay Bảng lương của nhân sự khác.'
      }
    ],
    allowedModules: [
      'Hiệu trưởng: Báo cáo Toàn trường & Phê duyệt Tài chính – Lương',
      'Phó Hiệu trưởng: Điều hành Chuyên môn lớp học & Bán trú 24h',
      'Quản lý chuyên môn: Nề nếp, Chuyên cần khối & Sự kiện',
      'Tự động phân tách đúng giao diện & quyền hạn theo vị trí bổ nhiệm'
    ],
    isolatedNote: 'Phân quyền chặt theo cấp bậc: HR được phép bổ nhiệm tối đa tới Phó Hiệu trưởng; vị trí Hiệu trưởng chỉ do Admin trường cấp.'
  },
  {
    groupKey: 'teacher',
    role: 'teacher',
    defaultPosition: 'teacher',
    adminOnly: false,
    icon: 'students',
    tone: 'blue',
    title: 'Giáo viên & Bảo mẫu Đứng lớp',
    shortDesc: 'Điểm danh đón trả trẻ, ghi sổ chăm sóc ăn-ngủ & nhắn tin phụ huynh lớp mình',
    homeLabel: 'Tổng quan Lớp học của tôi (/dashboard)',
    positions: [
      {
        value: 'teacher',
        role: 'teacher',
        label: 'Giáo viên chủ nhiệm lớp',
        duty: 'Phụ trách chính lớp học: điểm danh đến/về, sổ chăm sóc bé hàng ngày, trao đổi trực tiếp với phụ huynh.'
      },
      {
        value: 'assistant_teacher',
        role: 'teacher',
        label: 'Giáo viên phụ lớp / Bảo mẫu',
        duty: 'Phối hợp đón trả trẻ, chăm sóc bữa ăn - giấc ngủ - vệ sinh của bé và theo dõi dị ứng thực phẩm tại lớp.'
      }
    ],
    allowedModules: [
      'Điểm danh đón & trả trẻ tại lớp',
      'Sổ chăm sóc bé (Ăn, Ngủ, Sức khỏe)',
      'Nhắn tin Phụ huynh & Xem dị ứng lớp',
      'Chấm công, Nghỉ phép & Phiếu lương cá nhân'
    ],
    isolatedNote: 'Chỉ nhìn thấy học sinh lớp được phân công; không thấy lớp khác, tài chính hay nhân sự.'
  },
  {
    groupKey: 'accountant',
    role: 'accountant',
    defaultPosition: 'accountant',
    adminOnly: false,
    icon: 'money',
    tone: 'emerald',
    title: 'Tài chính & Kế toán',
    shortDesc: 'Thu học phí, công nợ, hoàn tiền ăn, sổ quỹ thu-chi & chi trả lương',
    homeLabel: 'Tổng quan Kế toán (/accounting)',
    positions: [
      {
        value: 'chief_accountant',
        role: 'accountant',
        label: 'Kế toán trưởng',
        duty: 'Kiểm soát biểu phí, đối soát sổ quỹ thu - chi, khóa kỳ kế toán, chi lương & lập báo cáo tài chính.'
      },
      {
        value: 'accountant',
        role: 'accountant',
        label: 'Kế toán học phí & Thu ngân',
        duty: 'Phát hành phiếu học phí theo lớp, gạch nợ thu tiền, xử lý hoàn tiền ăn nghỉ phép & ghi chứng từ chi.'
      }
    ],
    allowedModules: [
      'Hóa đơn, Biểu phí, Công nợ & Hoàn học phí',
      'Sổ chi mua sắm, Chi vận hành & Thanh toán lương',
      'Sổ quỹ đối soát thu – chi & Báo cáo kế toán',
      'Chấm công & Phiếu lương cá nhân'
    ],
    isolatedNote: 'Không can thiệp Sổ chăm sóc chuyên môn lớp học, Thực đơn bếp hay Cấp tài khoản hệ thống.'
  },
  {
    groupKey: 'hr',
    role: 'hr',
    defaultPosition: 'hr',
    adminOnly: false,
    icon: 'users',
    tone: 'rose',
    title: 'Nhân sự & Hành chính (HR)',
    shortDesc: 'Hồ sơ hợp đồng, bổ nhiệm/thăng chức, cấp tài khoản, phân ca & bảng chấm công',
    homeLabel: 'Quản trị Nhân sự (/hr)',
    positions: [
      {
        value: 'hr',
        role: 'hr',
        label: 'Trưởng bộ phận Nhân sự (HR)',
        duty: 'Quản lý hợp đồng lao động, thăng chức/luân chuyển nhân sự, cấp tài khoản, phân công ca/dạy thay & đối soát bảng chấm công.'
      },
      {
        value: 'office_admin',
        role: 'hr',
        label: 'Nhân viên Hành chính - Văn thư',
        duty: 'Cập nhật hồ sơ nhân viên, theo dõi chấm công hàng ngày, tiếp nhận đơn nghỉ phép & điều chuyển lớp học sinh.'
      }
    ],
    allowedModules: [
      'Hồ sơ Nhân sự, Bổ nhiệm chức vụ & Cấp tài khoản NV',
      'Phân công Giáo viên / Ca trực & Quản lý đơn nghỉ',
      'Bảng chấm công toàn trường & Xử lý đơn bù công',
      'Điều chuyển lớp học sinh & Thông báo nội bộ'
    ],
    isolatedNote: 'Không xem/lập bảng lương (do Kế toán phụ trách), không thay đổi tài khoản Hiệu trưởng/Admin.'
  },
  {
    groupKey: 'chef',
    role: 'chef',
    defaultPosition: 'head_chef',
    adminOnly: false,
    icon: 'utensils',
    tone: 'amber',
    title: 'Bếp ăn Bán trú & Dinh dưỡng',
    shortDesc: 'Suất nấu theo điểm danh thực tế, cảnh báo dị ứng, thực đơn tuần & lưu mẫu 24h',
    homeLabel: 'Bếp hôm nay — Suất nấu (/kitchen)',
    positions: [
      {
        value: 'head_chef',
        role: 'chef',
        label: 'Trưởng bếp Bán trú',
        duty: 'Chịu trách nhiệm chính bếp ăn: lập trước thực đơn 1 tuần gửi duyệt, quản lý kho thực phẩm, chốt suất nấu & lưu mẫu 24h.'
      },
      {
        value: 'chef',
        role: 'chef',
        label: 'Phó bếp / Đầu bếp chính',
        duty: 'Phối hợp lập thực đơn tuần trình duyệt, chế biến theo định lượng suất ăn, kiểm tra trẻ dị ứng & niêm phong lưu mẫu 24h.'
      },
      {
        value: 'kitchen_helper',
        role: 'chef',
        label: 'Phụ bếp / Nhân viên cấp dưỡng',
        duty: 'Giao diện tinh gọn: xem số suất chia về từng lớp, lưu ý dị ứng, chấm công ca bếp & xem lương cá nhân.'
      }
    ],
    allowedModules: [
      'Bếp hôm nay (Số suất theo lớp & Cảnh báo dị ứng)',
      'Thực đơn tuần, Kho thực phẩm & Lưu mẫu 24h (Trưởng bếp / Đầu bếp)',
      'Đề xuất mua sắm thực phẩm & Dụng cụ bếp',
      'Chấm công ca bếp, Lịch trực & Lương cá nhân'
    ],
    isolatedNote: 'Không xem Học phí, Bảng lương trường hay thông tin riêng tư của phụ huynh.'
  },
  {
    groupKey: 'guard_and_ops',
    role: 'guard',
    defaultPosition: 'security',
    adminOnly: false,
    icon: 'shield',
    tone: 'teal',
    title: 'An ninh & Vận hành Trường',
    shortDesc: 'Bảo vệ cổng, Y tế, Tạp vụ, Kỹ thuật & Đưa đón (tự động mở giao diện theo vị trí)',
    homeLabel: 'Tự động tách theo vị trí công việc',
    positions: [
      {
        value: 'security',
        role: 'guard',
        label: 'Bảo vệ & An ninh cổng',
        duty: 'Mở giao diện Trực cổng (/guard): quét QR người đón trẻ, ghi khách ra vào, nhận hàng thực phẩm & bàn giao ca.'
      },
      {
        value: 'nurse',
        role: 'guard',
        label: 'Nhân viên Y tế học đường',
        duty: 'Mở Cổng Nhân viên Y tế (/staff-workspace): lịch trực y tế, thông báo sức khỏe nội bộ, chấm công & phiếu lương.'
      },
      {
        value: 'cleaner',
        role: 'guard',
        label: 'Nhân viên Lao công / Tạp vụ',
        duty: 'Mở Cổng Nhân viên Tạp vụ siêu gọn (/staff-workspace): 4 nút lớn Chấm công, Xem khu vực trực, Xin nghỉ & Xem lương.'
      },
      {
        value: 'maintenance',
        role: 'guard',
        label: 'Nhân viên Kỹ thuật / Bảo trì',
        duty: 'Mở Cổng Nhân viên Kỹ thuật (/staff-workspace): ca trực điện nước/cơ sở vật chất, chấm công, nghỉ phép & lương.'
      },
      {
        value: 'driver',
        role: 'guard',
        label: 'Tài xế xe đưa đón học sinh',
        duty: 'Mở Cổng Nhân viên Đưa đón (/staff-workspace): lịch ca chạy trong ngày, thông báo nhà trường, chấm công & lương.'
      }
    ],
    allowedModules: [
      'Bảo vệ cổng: Trực cổng QR, Khách ra vào, Nhận hàng & Sự cố',
      'Y tế / Lao công / Kỹ thuật / Tài xế: Cổng làm việc 4 nút lớn riêng biệt',
      'Chấm công vào/ra ca & Lịch phân công hôm nay',
      'Xin nghỉ phép & Xem phiếu lương cá nhân'
    ],
    isolatedNote: 'Lao công, Y tế, Kỹ thuật có không gian riêng gọn nhẹ — không bị trộn chung màn hình Trực cổng của Bảo vệ.'
  }
];

export function getEffectivePosition(userOrAccount) {
  if (!userOrAccount) return '';
  if (userOrAccount.role === 'admin' && isBranchLockedUser(userOrAccount)) {
    return 'campus_admin';
  }
  const explicit = userOrAccount.position || userOrAccount.employeeInfo?.position || '';
  if (explicit && POSITION_LABELS[explicit]) {
    if (!userOrAccount.role || userOrAccount.role === 'admin' || ACCOUNT_ROLE_BY_POSITION[explicit] === userOrAccount.role) {
      return explicit;
    }
  }
  return DEFAULT_POSITION_BY_ROLE[userOrAccount.role] || '';
}

export function isBranchLockedUser(userOrAccount) {
  if (!userOrAccount) return false;
  if (userOrAccount.isVendorSupport) return false;
  if (userOrAccount.campusContext && typeof userOrAccount.campusContext.isBranchLocked === 'boolean') {
    return userOrAccount.campusContext.isBranchLocked;
  }
  if (typeof userOrAccount.isCampusAdmin === 'boolean' && userOrAccount.role === 'admin') {
    return userOrAccount.isCampusAdmin;
  }
  if (userOrAccount.campusScope === 'all') return false;
  if (userOrAccount.campusScope === 'campus') return true;
  const campusName = String(
    userOrAccount.campus || userOrAccount.employeeInfo?.campus || ''
  )
    .trim()
    .toLowerCase();
  if (campusName === 'cơ sở chính') return false;
  const code = String(
    userOrAccount.campusCode || userOrAccount.employeeInfo?.campusCode || ''
  )
    .trim()
    .toUpperCase();
  if (userOrAccount.role === 'admin') {
    // Admin trường chính tạo mặc định có campusScope='' -> không khóa cơ sở trừ khi được gán rõ campusScope='campus'
    return false;
  }
  return Boolean(code && code !== 'CS-CHINH');
}

export function isBranchCampusAdmin(userOrAccount) {
  return Boolean(userOrAccount?.role === 'admin' && isBranchLockedUser(userOrAccount));
}

export function isVicePrincipal(userOrAccount) {
  if (!userOrAccount || userOrAccount.role !== 'principal') return false;
  return getEffectivePosition(userOrAccount) === 'vice_principal';
}

export function isNonSecuritySupportStaff(userOrAccount) {
  if (!userOrAccount || userOrAccount.role !== 'guard') return false;
  const pos = getEffectivePosition(userOrAccount);
  return SUPPORT_NON_SECURITY_POSITIONS.includes(pos);
}

export function isGeneralSupervisorTeacher(userOrAccount) {
  if (!userOrAccount || userOrAccount.role !== 'teacher') return false;
  const pos = getEffectivePosition(userOrAccount);
  return pos === 'youth_leader' || pos === 'head_teacher' || pos === 'general_supervisor';
}

export function getHomePathForUser(userOrAccount, tenantObj = undefined) {
  const role = typeof userOrAccount === 'string' ? userOrAccount : userOrAccount?.role;
  const pos = typeof userOrAccount === 'object' ? getEffectivePosition(userOrAccount) : '';

  if (role === 'superadmin') return '/multi-school';
  if (role === 'admin') return '/campuses';
  if (!role) return '/login';
  if (role === 'parent') return '/parent-dashboard';

  // Thứ tự trang chủ ưu tiên cho từng vai trò: nếu Add-on chính chưa được cấp cho trường,
  // tự động chuyển êm xuống không gian làm việc hoặc Hồ sơ cá nhân (/profile) để tránh vòng lặp redirect.
  const candidatePaths = (() => {
    switch (role) {
      case 'principal':
        return ['/principal', '/dashboard', '/students', '/classrooms', '/campuses', '/profile'];
      case 'teacher':
        return pos === 'youth_leader' || pos === 'head_teacher' || pos === 'general_supervisor'
          ? ['/dashboard', '/attendance', '/classrooms', '/students', '/staff-workspace', '/profile']
          : ['/dashboard', '/attendance', '/students', '/staff-workspace', '/profile'];
      case 'chef':
        return ['/kitchen', '/nutrition', '/staff-workspace', '/profile'];
      case 'accountant':
        return ['/accounting', '/finance', '/reports', '/staff-workspace', '/profile'];
      case 'hr':
        return ['/hr', '/accounts', '/students', '/staff-workspace', '/profile'];
      case 'guard':
        return SUPPORT_NON_SECURITY_POSITIONS.includes(pos)
          ? ['/staff-workspace', '/profile']
          : ['/guard', '/staff-workspace', '/profile'];
      default:
        return ['/profile'];
    }
  })();

  for (const path of candidatePaths) {
    if (isRouteAllowedByTenant(path, tenantObj)) {
      return path;
    }
  }
  return '/profile';
}

const ROLE_GROUP_MODULE_MAP = {
  accountant: 'finance',
  hr: 'hr',
  chef: 'nutrition'
};

/**
 * Lọc danh sách Nhóm vai trò & Vị trí công việc khi cấp/sửa tài khoản nội bộ theo:
 * 1. Thẩm quyền người thực hiện (`canAssignPrincipal`: chỉ Admin trường được gán Hiệu trưởng `principal`;
 *    HR được gán Phó Hiệu trưởng `vice_principal` và Quản lý chuyên môn `head_teacher`).
 * 2. Các Add-on trường đang mở (`tenant.enabledModules`).
 * 3. Tương thích ngược với tài khoản cũ (`youth_leader` hoặc vai trò đang chỉnh sửa).
 */
export function filterRoleGroupsByTenantModules(
  groups = [],
  tenantObj = undefined,
  currentEditingRole = '',
  canAssignPrincipal = true,
  currentEditingPosition = '',
  isHqAdmin = canAssignPrincipal
) {
  return groups
    .map((group) => {
      if (group.adminOnly && !canAssignPrincipal) {
        return null;
      }

      let nextPositions = (group.positions || []).filter(
        (p) =>
          ((canAssignPrincipal || !p.adminOnly) && (isHqAdmin || !p.hqAdminOnly)) ||
          p.value === currentEditingPosition
      );

      // Tương thích ngược nếu đang chỉnh sửa tài khoản cũ mang chức danh youth_leader / general_supervisor
      if (
        group.groupKey === 'leadership' &&
        (currentEditingPosition === 'youth_leader' || currentEditingPosition === 'general_supervisor') &&
        !nextPositions.some((p) => p.value === currentEditingPosition)
      ) {
        nextPositions = [
          ...nextPositions,
          {
            value: currentEditingPosition,
            role: 'teacher',
            adminOnly: false,
            label: 'Quản lý chuyên môn',
            homeLabel: 'Bàn làm việc Quản lý chuyên môn (/dashboard)',
            duty: 'Theo dõi chuyên cần các lớp, duyệt thực đơn bán trú, điều phối sự kiện & nề nếp toàn trường.'
          }
        ];
      }

      if (!nextPositions.length) {
        return null;
      }

      const defaultPosObj =
        nextPositions.find((p) => p.value === group.defaultPosition) || nextPositions[0];
      const baseGroup = {
        ...group,
        defaultPosition: defaultPosObj.value,
        role: defaultPosObj.role || group.role,
        positions: nextPositions
      };

      if (currentEditingRole && baseGroup.positions.some((p) => (p.role || baseGroup.role) === currentEditingRole)) {
        return baseGroup;
      }

      const requiredMod = ROLE_GROUP_MODULE_MAP[baseGroup.groupKey];
      if (requiredMod && !isTenantModuleEnabled(requiredMod, tenantObj)) {
        return null;
      }
      if (baseGroup.groupKey === 'guard_and_ops' && !isTenantModuleEnabled('guard', tenantObj)) {
        const filteredPositions = baseGroup.positions.filter((p) => p.value !== 'security');
        if (!filteredPositions.length) return null;
        return {
          ...baseGroup,
          defaultPosition: filteredPositions[0].value,
          title: 'Nhân viên Vận hành (Y tế, Tạp vụ, Kỹ thuật...)',
          positions: filteredPositions
        };
      }
      return baseGroup;
    })
    .filter(Boolean);
}

export function getUserRoleBadgeLabel(userOrAccount, isVendorSupport = false) {
  if (!userOrAccount) return 'Tài khoản trường';
  const role = userOrAccount.role;
  if (isVendorSupport && role === 'admin') {
    return 'Kỹ thuật viên Nhà cung cấp';
  }
  if (role === 'admin') {
    return isBranchLockedUser(userOrAccount) ? 'Admin Cơ sở' : 'Quản trị viên Nhà trường';
  }
  if (role === 'parent') return 'Phụ huynh học sinh';
  if (role === 'superadmin') return 'Quản trị Nền tảng SaaS';

  const pos = getEffectivePosition(userOrAccount);
  if (role === 'principal' && pos === 'vice_principal') {
    return 'Phó Hiệu trưởng';
  }
  if (pos && POSITION_LABELS[pos]) {
    return POSITION_LABELS[pos];
  }

  return {
    principal: 'Ban Giám hiệu',
    teacher: 'Giáo viên đứng lớp',
    accountant: 'Kế toán học phí',
    chef: 'Đầu bếp / Dinh dưỡng',
    hr: 'Nhân sự & Hành chính (HR)',
    guard: 'Bảo vệ & An ninh'
  }[role] || 'Nhân sự nhà trường';
}

export function getWorkspaceSummaryForAccount(account) {
  if (!account) return { badgeLabel: '', workspaceLabel: '', tone: 'slate', groupKey: 'teacher' };
  if (account.role === 'admin') {
    const branchLocked = isBranchLockedUser(account);
    return {
      badgeLabel: branchLocked ? 'Admin Phân hiệu' : 'Quản trị Nhà trường',
      workspaceLabel: branchLocked
        ? `Quản trị riêng ${account.campus || 'Phân hiệu'} (Lớp, HS, TK & Máy chấm công)`
        : 'Toàn trường · Cài đặt, Phân hiệu, Cấp TK & Máy chấm công',
      tone: 'indigo',
      groupKey: branchLocked ? 'leadership' : 'admin'
    };
  }
  const pos = getEffectivePosition(account);
  const badgeLabel = POSITION_LABELS[pos] || getUserRoleBadgeLabel(account);

  if (account.role === 'principal') {
    return {
      badgeLabel,
      workspaceLabel:
        pos === 'vice_principal'
          ? 'Chuyên môn Lớp học, Sổ bé & Bán trú 24h'
          : 'Báo cáo Toàn trường & Phê duyệt Tài chính – Lương',
      tone: 'violet',
      groupKey: 'leadership'
    };
  }
  if (account.role === 'teacher' && (pos === 'youth_leader' || pos === 'head_teacher' || pos === 'general_supervisor')) {
    return {
      badgeLabel,
      workspaceLabel: pos === 'youth_leader'
        ? 'Nề nếp chuyên cần & Hoạt động toàn trường'
        : 'Điều phối chuyên môn khối, Nề nếp & Sự kiện',
      tone: 'indigo',
      groupKey: 'leadership'
    };
  }
  if (account.role === 'teacher') {
    return {
      badgeLabel,
      workspaceLabel: 'Điểm danh, Sổ chăm sóc & Phụ huynh lớp',
      tone: 'blue',
      groupKey: 'teacher'
    };
  }
  if (account.role === 'accountant') {
    return {
      badgeLabel,
      workspaceLabel: 'Học phí, Sổ quỹ đối soát & Chi lương',
      tone: 'emerald',
      groupKey: 'accountant'
    };
  }
  if (account.role === 'hr') {
    return {
      badgeLabel,
      workspaceLabel: 'Hồ sơ NS, Phân ca & Bảng chấm công',
      tone: 'rose',
      groupKey: 'hr'
    };
  }
  if (account.role === 'chef') {
    return {
      badgeLabel,
      workspaceLabel: pos === 'kitchen_helper'
        ? 'Suất ăn chia lớp, Dị ứng & Ca bếp'
        : 'Bếp hôm nay, Thực đơn tuần & Lưu mẫu 24h',
      tone: 'amber',
      groupKey: 'chef'
    };
  }
  if (account.role === 'guard') {
    if (pos === 'nurse') {
      return {
        badgeLabel,
        workspaceLabel: 'Cổng Nhân viên Y tế, Ca trực & Nội bộ',
        tone: 'cyan',
        groupKey: 'guard_and_ops'
      };
    }
    if (pos === 'cleaner') {
      return {
        badgeLabel,
        workspaceLabel: 'Cổng Tạp vụ tinh gọn (Chấm công & Lịch trực)',
        tone: 'teal',
        groupKey: 'guard_and_ops'
      };
    }
    if (pos === 'maintenance' || pos === 'driver') {
      return {
        badgeLabel,
        workspaceLabel: 'Cổng Vận hành kỹ thuật / Đưa đón & Ca trực',
        tone: 'slate',
        groupKey: 'guard_and_ops'
      };
    }
    return {
      badgeLabel,
      workspaceLabel: 'Trực cổng, Quét QR đón trẻ & An ninh',
      tone: 'teal',
      groupKey: 'guard_and_ops'
    };
  }
  return {
    badgeLabel,
    workspaceLabel: 'Không gian làm việc nội bộ',
    tone: 'slate',
    groupKey: 'teacher'
  };
}

export function resolveGroupKeyFromRoleAndPosition(role, position) {
  if (role === 'admin' && position === 'campus_admin') return 'leadership';
  if (role === 'principal') return 'leadership';
  if (role === 'teacher' && (position === 'youth_leader' || position === 'head_teacher' || position === 'general_supervisor')) {
    return 'leadership';
  }
  if (role === 'teacher') return 'teacher';
  if (role === 'accountant') return 'accountant';
  if (role === 'hr') return 'hr';
  if (role === 'chef') return 'chef';
  if (role === 'guard') return 'guard_and_ops';
  return 'teacher';
}

/**
 * Tự động chuyển Họ tên tiếng Việt thành gợi ý `@username` ngắn gọn, dễ nhớ.
 * Ví dụ: "Ngô Thị Phương Thảo" + position "teacher" -> "gv.phuongthao" hoặc "thao.ntp"
 */
export function suggestUsernameFromFullName(fullName = '', position = '') {
  const clean = String(fullName || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();

  if (!clean) return '';
  const parts = clean.split(/\s+/).filter(Boolean);
  const prefixByPos = {
    campus_admin: 'adph',
    principal: 'ht',
    vice_principal: 'pht',
    youth_leader: 'tpt',
    general_supervisor: 'tpt',
    head_teacher: 'ttcm',
    teacher: 'gv',
    assistant_teacher: 'bm',
    chief_accountant: 'ktt',
    accountant: 'kt',
    hr: 'ns',
    office_admin: 'hc',
    head_chef: 'tbep',
    chef: 'bep',
    kitchen_helper: 'bep',
    security: 'bv',
    nurse: 'yte',
    cleaner: 'tv',
    maintenance: 'ktv',
    driver: 'tx'
  }[position] || '';

  if (parts.length === 1) {
    return prefixByPos ? `${prefixByPos}.${parts[0]}` : parts[0];
  }
  const givenName = parts[parts.length - 1];
  const initials = parts.slice(0, -1).map((w) => w.charAt(0)).join('');
  const base = `${givenName}.${initials}`;
  return prefixByPos ? `${prefixByPos}.${base}` : base;
}

