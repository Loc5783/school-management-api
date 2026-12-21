/**
 * @fileoverview Trung tâm kiểm soát Phân hệ & Gói Add-on cấp Trường (`tenant.enabledModules`).
 *
 * Nguyên tắc đồng bộ 100% giữa Backend (`schoolAuthMiddleware.js` + `superAdminControlService.js`) và Frontend:
 * - Gói Nền (Core — mặc định có ở mọi trường):
 *   `classrooms`, `students`, `attendance`, `accounts`, `reports`, `notifications`
 * - Gói Mở rộng (Add-ons — chỉ hiển thị Menu Sidebar, Tab nội trang & mở Route khi trường được cấp phép):
 *   `daily_care`, `pickups`, `guard`, `nutrition`, `timekeeping`, `hr`, `finance`, `procurement`, `chat`, `feedback`
 */

import { getStoredTenant } from './storage';

export const CORE_MODULE_KEYS = Object.freeze([
  'classrooms',
  'students',
  'attendance',
  'accounts',
  'reports',
  'notifications'
]);

export const MODULE_METADATA = Object.freeze({
  classrooms: {
    label: 'Quản lý Lớp học của trường',
    tier: 'core',
    description: 'Mở lớp học theo độ tuổi, định mức sĩ số và gán giáo viên phụ trách lớp.'
  },
  students: {
    label: 'Hồ sơ & Sức khỏe Học sinh',
    tier: 'core',
    description: 'Quản lý lý lịch trẻ, cân đo tăng trưởng, tiêm chủng, dị ứng và nhập/xuất Excel.'
  },
  attendance: {
    label: 'Điểm danh Lớp & Đơn xin nghỉ',
    tier: 'core',
    description: 'Ghi nhận điểm danh đến lớp hằng ngày, báo cáo chuyên cần và duyệt đơn xin nghỉ.'
  },
  accounts: {
    label: 'Cấp phát Tài khoản & Phân quyền',
    tier: 'core',
    description: 'Cấp tài khoản đăng nhập cho Ban Giám hiệu, Giáo viên, Nhân viên và Phụ huynh.'
  },
  reports: {
    label: 'Sổ điều hành Giám đốc & Báo cáo',
    tier: 'core',
    description: 'Bảng tổng hợp số liệu điều hành toàn trường cho Hiệu trưởng và Phó Hiệu trưởng.'
  },
  notifications: {
    label: 'Bảng tin & Thông báo Nội bộ',
    tier: 'core',
    description: 'Phát thông báo công vụ nội bộ trường và chuông nhắc việc theo vai trò.'
  },
  daily_care: {
    label: 'Sổ Bé Ngoan & Chăm sóc Hằng ngày',
    tier: 'addon',
    description: 'Cập nhật bữa ăn, giấc ngủ trưa, vệ sinh và nhận xét hằng ngày gửi Phụ huynh.'
  },
  pickups: {
    label: 'Đón trả trẻ An toàn & Mã QR',
    tier: 'addon',
    description: 'Quản lý danh sách người đón hợp lệ, quét mã QR và xác thực OTP đón thay một lần.'
  },
  guard: {
    label: 'An ninh Trực cổng, Khách & Sự cố',
    tier: 'addon',
    description: 'Sổ trực cổng bảo vệ, kiểm soát khách ra vào, nhận giao hàng, sự cố & bàn giao ca.'
  },
  nutrition: {
    label: 'Bếp ăn Bán trú, Thực đơn & Lưu mẫu 24h',
    tier: 'addon',
    description: 'Chốt suất nấu tự động theo điểm danh, cảnh báo dị ứng, thực đơn tuần, kho & lưu mẫu 24h.'
  },
  timekeeping: {
    label: 'Máy chấm công Khuôn mặt & Cầu nối LAN',
    tier: 'addon',
    description: 'Kết nối máy chấm công nhận diện khuôn mặt ISAPI, đồng bộ ảnh 2 chiều & chấm công nhân sự.'
  },
  hr: {
    label: 'Hồ sơ Nhân sự, Phân ca & Bảng lương',
    tier: 'addon',
    description: 'Quản lý hợp đồng nhân sự, phân công ca trực/dạy thay, nghỉ phép nhân viên & tính lương.'
  },
  finance: {
    label: 'Thu Học phí, Kế toán & Sổ quỹ',
    tier: 'addon',
    description: 'Thiết lập biểu phí, phát hành hóa đơn tháng, trừ tiền ăn nghỉ có phép, sổ quỹ & công nợ.'
  },
  procurement: {
    label: 'Cơ sở vật chất & Mua sắm Vật tư',
    tier: 'addon',
    description: 'Quản lý tài sản phòng học/nhà bếp, đề xuất mua sắm học cụ và theo dõi bảo trì.'
  },
  chat: {
    label: 'Tin nhắn Trực tiếp Giáo viên – Phụ huynh',
    tier: 'addon',
    description: 'Kênh trao đổi trực tiếp 1-1 và bảng tin lớp học giữa Giáo viên và Phụ huynh.'
  },
  feedback: {
    label: 'Phản hồi Phụ huynh & Duyệt sửa Hồ sơ',
    tier: 'addon',
    description: 'Tiếp nhận góp ý từ Phụ huynh và phê duyệt yêu cầu cập nhật thông tin hồ sơ trẻ.'
  }
});

export const MODULE_LABELS = Object.freeze(
  Object.fromEntries(Object.entries(MODULE_METADATA).map(([k, v]) => [k, v.label]))
);

/**
 * Bản đồ ánh xạ đường dẫn tĩnh (`pathname`) sang danh sách mã Module bắt buộc phải bật.
 */
export const ROUTE_MODULE_MAP = Object.freeze({
  '/students': ['students'],
  '/classrooms': ['classrooms'],
  '/attendance': ['attendance'],
  '/daily-care': ['daily_care'],
  '/parent-care': ['daily_care'],
  '/accounts': ['accounts'],
  '/timekeeping': ['timekeeping'],
  '/timesheet': [{ anyOf: ['hr', 'timekeeping'] }],
  '/my-timesheet': [{ anyOf: ['hr', 'timekeeping'] }],
  '/devices': ['timekeeping'],
  '/hr': ['hr'],
  '/employees': ['hr'],
  '/payroll': [{ anyOf: ['hr', 'finance'] }],
  '/my-payroll': ['hr'],
  '/my-staffing': ['hr'],
  '/my-leave-requests': ['hr'],
  '/finance': ['finance'],
  '/accounting': ['finance'],
  '/kitchen': ['nutrition'],
  '/nutrition': ['nutrition'],
  '/guard': ['guard'],
  '/pickups': ['pickups'],
  '/facilities': ['procurement'],
  '/assets': ['procurement'],
  '/principal': ['reports'],
  '/dashboard': ['reports'],
  '/reports': ['reports'],
  '/internal-notices': ['notifications'],
  '/notices': ['notifications'],
  '/student-profile-change-requests': ['students'],
  '/parent-feedback': ['feedback'],
  '/messages': ['chat']
});

/**
 * Bản đồ ánh xạ chuyên sâu cho các liên kết có tham số `?tab=...` lồng ghép nhiều phân hệ.
 */
const QUERY_TAB_MODULE_MAP = Object.freeze({
  '/accounts:profile-requests': ['accounts', 'feedback'],
  '/accounts:parents': ['accounts'],
  '/accounts:handover': ['accounts'],
  '/hr:timekeeping': ['hr', 'timekeeping'],
  '/hr:devices': ['hr', 'timekeeping'],
  '/hr:transfers': ['hr', 'students'],
  '/hr:internal': ['hr', 'notifications'],
  '/hr:payroll': ['hr'],
  '/profile:timekeeping': ['timekeeping'],
  '/profile:leave': ['hr'],
  '/profile:schedule': ['hr'],
  '/profile:payroll': ['hr'],
  '/reports:finance': ['reports', 'finance'],
  '/reports:attendance': ['reports', 'attendance'],
  '/parent-portal:finance': ['finance'],
  '/parent-portal:menu': ['nutrition'],
  '/parent-portal:announcements': ['chat'],
  '/parent-portal:attendance': ['attendance'],
  '/parent-portal:leave': ['attendance'],
  '/parent-dashboard:finance': ['finance'],
  '/parent-dashboard:menu': ['nutrition'],
  '/parent-dashboard:announcements': ['chat'],
  '/parent-dashboard:attendance': ['attendance'],
  '/parent-dashboard:leave': ['attendance']
});

/**
 * Kiểm tra 1 mã phân hệ (`moduleKey`) hoặc mảng mã phân hệ có đang được kích hoạt cho trường hiện tại hay không.
 *
 * @param {string | string[] | null | undefined} moduleKeyOrList
 * @param {object | null} [tenantObj] - Mặc định tự đọc từ `getStoredTenant()` nếu không truyền vào.
 * @returns {boolean}
 */
export function isTenantModuleEnabled(moduleKeyOrList, tenantObj = undefined) {
  if (!moduleKeyOrList) return true;
  if (
    typeof moduleKeyOrList === 'object' &&
    !Array.isArray(moduleKeyOrList) &&
    Array.isArray(moduleKeyOrList.anyOf)
  ) {
    const anyKeys = moduleKeyOrList.anyOf.filter(Boolean);
    return anyKeys.length === 0 || anyKeys.some((mk) => isTenantModuleEnabled(mk, tenantObj));
  }
  const requiredList = Array.isArray(moduleKeyOrList) ? moduleKeyOrList.filter(Boolean) : [moduleKeyOrList];
  if (requiredList.length === 0) return true;

  const resolvedTenant = tenantObj !== undefined ? tenantObj : getStoredTenant();
  // Chế độ đơn trường Legacy hoặc Admin Tổng chưa vào ngữ cảnh trường cụ thể -> mở đầy đủ
  if (!resolvedTenant) return true;

  const hasExplicitModules = Array.isArray(resolvedTenant.enabledModules);
  if (!resolvedTenant.moduleGateConfigured && !hasExplicitModules) {
    return true;
  }
  if (!hasExplicitModules) return true;

  const activeSet = new Set(resolvedTenant.enabledModules);
  return requiredList.every((rule) => {
    if (rule && typeof rule === 'object' && Array.isArray(rule.anyOf)) {
      const anyKeys = rule.anyOf.filter(Boolean);
      return anyKeys.length === 0 || anyKeys.some((mk) => activeSet.has(mk));
    }
    return activeSet.has(rule);
  });
}

/**
 * Phân giải danh sách mã phân hệ cần thiết cho một đường dẫn đích (hỗ trợ cả `?tab=...`).
 *
 * @param {string} targetTo - Ví dụ: `'/nutrition'`, `'/hr?tab=devices'`, `'/accounts?tab=profile-requests'`
 * @returns {string[]}
 */
export function resolveRequiredModulesForTarget(targetTo) {
  const raw = String(targetTo || '').trim();
  if (!raw) return [];

  const [rawPath, rawSearch = ''] = raw.split('?');
  const cleanPath = rawPath || '/';

  if (rawSearch) {
    const params = new URLSearchParams(rawSearch);
    const tab = params.get('tab');
    if (tab) {
      const compositeKey = `${cleanPath}:${tab}`;
      if (QUERY_TAB_MODULE_MAP[compositeKey]) {
        return QUERY_TAB_MODULE_MAP[compositeKey];
      }
    }
  }

  for (const [prefix, requiredModules] of Object.entries(ROUTE_MODULE_MAP)) {
    if (cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)) {
      return requiredModules;
    }
  }

  return [];
}

/**
 * Kiểm tra một mục Menu / Đường dẫn điều hướng có được phép hiển thị và truy cập theo gói Add-on của trường hay không.
 *
 * @param {string} targetTo
 * @param {object | null} [tenantObj]
 * @returns {boolean}
 */
export function isRouteAllowedByTenant(targetTo, tenantObj = undefined) {
  const requiredModules = resolveRequiredModulesForTarget(targetTo);
  if (requiredModules.length === 0) return true;
  return isTenantModuleEnabled(requiredModules, tenantObj);
}

/**
 * Đồng bộ danh sách `enabledModules` mới nhất vào `localStorage.tenant` và phát sự kiện `tenant-updated`
 * để thanh Sidebar (`AppShell`) cùng toàn bộ các trang đang mở tự động ẩn/hiện tức thì không cần F5/đăng nhập lại.
 *
 * @param {object | null | undefined} incomingSchoolOrTenant
 */
export function syncStoredTenantModules(incomingSchoolOrTenant) {
  if (!incomingSchoolOrTenant || typeof incomingSchoolOrTenant !== 'object') return;
  if (!Array.isArray(incomingSchoolOrTenant.enabledModules)) return;

  const currentTenant = getStoredTenant();
  if (!currentTenant) return;

  const incomingCode = incomingSchoolOrTenant.code || currentTenant.code;
  if (currentTenant.code && incomingCode && currentTenant.code !== incomingCode) {
    return;
  }

  const nextModules = incomingSchoolOrTenant.enabledModules;
  const nextGate =
    incomingSchoolOrTenant.moduleGateConfigured !== undefined
      ? Boolean(incomingSchoolOrTenant.moduleGateConfigured)
      : true;

  const prevJson = JSON.stringify(currentTenant.enabledModules || []);
  const nextJson = JSON.stringify(nextModules);
  const prevGate = Boolean(currentTenant.moduleGateConfigured);

  if (prevJson === nextJson && prevGate === nextGate) {
    return;
  }

  try {
    const updated = {
      ...currentTenant,
      enabledModules: nextModules,
      moduleGateConfigured: nextGate,
      ...(Array.isArray(incomingSchoolOrTenant.campuses)
        ? { campuses: incomingSchoolOrTenant.campuses }
        : {}),
      ...(incomingSchoolOrTenant.quotas ? { quotas: incomingSchoolOrTenant.quotas } : {})
    };
    localStorage.setItem('tenant', JSON.stringify(updated));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('tenant-updated'));
    }
  } catch {
    // Bỏ qua nếu trình duyệt chặn ghi localStorage trong chế độ riêng tư
  }
}

