/**
 * Bộ hỗ trợ hiển thị Nhật ký Hoạt động bằng ngôn ngữ tự nhiên phía Frontend.
 * Bảo đảm kể cả khi dữ liệu trả về từ bản ghi cũ chưa có trường dịch sẵn,
 * người dùng (Hiệu trưởng, Quản trị, HR, Kế toán) vẫn luôn đọc được câu tiếng Việt rõ nghĩa.
 */

export const ROLE_LABELS_VI = {
  admin: 'Quản trị viên nhà trường',
  principal: 'Hiệu trưởng / Ban giám hiệu',
  hr: 'Nhân sự & Hành chính (HR)',
  accountant: 'Kế toán tài chính',
  teacher: 'Giáo viên',
  chef: 'Bếp bán trú',
  guard: 'Bảo vệ cổng trường',
  parent: 'Phụ huynh học sinh',
  superadmin: 'Quản trị nền tảng SaaS',
  superadmin_support: 'Quản trị Tổng (Phiên hỗ trợ kỹ thuật)',
  system: 'Hệ thống tự động'
};

export const AUDIT_ACTION_LABELS_VI = {
  INTERNAL_ANNOUNCEMENT_SENT: 'Phát hành thông báo nội bộ toàn trường',
  INTERNAL_TIMESHEET_PUBLISHED: 'Công bố bảng chấm công nội bộ',
  SUPERADMIN_SUPPORT_SESSION_STARTED: 'Mở phiên hỗ trợ kỹ thuật từ Trung tâm SuperAdmin',
  EMPLOYEE_CREATED: 'Thêm mới hồ sơ nhân sự',
  EMPLOYEE_UPDATED: 'Cập nhật hồ sơ nhân sự',
  EMPLOYEE_RESIGNED: 'Ghi nhận nhân sự nghỉ việc',
  EMPLOYEE_LEAVE_CREATED: 'Gửi đơn xin nghỉ phép nhân sự',
  EMPLOYEE_LEAVE_REVIEWED: 'Phê duyệt / xử lý đơn nghỉ phép nhân sự',
  INTERNAL_ACCOUNT_CREATED: 'Cấp mới tài khoản nội bộ trường',
  INTERNAL_ACCOUNT_UPDATED: 'Cập nhật tài khoản & phân quyền nội bộ',
  INTERNAL_ACCOUNT_DEACTIVATED: 'Thu hồi (khóa) tài khoản nội bộ',
  INTERNAL_ACCOUNT_SUSPENDED: 'Tạm ngưng tài khoản nội bộ',
  INTERNAL_ACCOUNT_RESUMED: 'Mở lại tài khoản đang tạm ngưng',
  INTERNAL_ACCOUNT_RESTORED: 'Khôi phục tài khoản đã thu hồi',
  PARENT_ACCOUNT_CREATED: 'Cấp mới tài khoản phụ huynh',
  PARENT_ACCOUNT_UPDATED: 'Cập nhật tài khoản phụ huynh',
  PAYROLL_GENERATED: 'Khởi tạo bảng lương tháng',
  PAYROLL_CONFIRMED: 'Xác nhận chốt bảng lương tháng',
  PAYROLL_PAID: 'Chi trả lương nhân sự',
  PAYROLL_REOPENED: 'Mở khóa lại bảng lương tháng',
  ACCOUNTING_PERIOD_CLOSED: 'Khóa sổ kỳ kế toán',
  ACCOUNTING_PERIOD_REOPENED: 'Mở lại kỳ kế toán',
  STUDENT_CREATED: 'Tiếp nhận học sinh mới',
  STUDENT_UPDATED: 'Cập nhật hồ sơ học sinh',
  STUDENT_CLASS_TRANSFERRED: 'Điều chuyển lớp học sinh'
};

export const ROLE_BADGE_TONES = {
  admin: 'tone-violet',
  principal: 'tone-blue',
  hr: 'tone-emerald',
  accountant: 'tone-amber',
  teacher: 'tone-sky',
  chef: 'tone-orange',
  guard: 'tone-slate',
  parent: 'tone-teal',
  system: 'tone-slate'
};

export const OPERATION_META = {
  change: {
    label: 'Cập nhật / Thay đổi',
    shortLabel: 'Thay đổi dữ liệu',
    icon: 'edit',
    badgeClass: 'op-change'
  },
  read: {
    label: 'Xem dữ liệu',
    shortLabel: 'Xem dữ liệu',
    icon: 'eye',
    badgeClass: 'op-read'
  },
  export: {
    label: 'Xuất báo cáo',
    shortLabel: 'Xuất tệp Excel',
    icon: 'download',
    badgeClass: 'op-export'
  },
  blocked: {
    label: 'Bị chặn quyền',
    shortLabel: 'Cảnh báo bị chặn',
    icon: 'alertTriangle',
    badgeClass: 'op-blocked'
  }
};

export const CATEGORY_LABELS_VI = {
  accounts: 'Tài khoản & Phân quyền',
  profile: 'Hồ sơ nhân sự',
  students: 'Học sinh & Lớp học',
  payroll: 'Lương & Phụ cấp',
  timekeeping: 'Chấm công & Bảng công',
  devices: 'Máy chấm công & Sinh trắc',
  staffing: 'Phân công lớp & Ca trực',
  leave: 'Nghỉ phép nhân sự',
  credentials: 'Bằng cấp & Chứng chỉ',
  recruitment: 'Tuyển dụng nhân sự',
  development: 'Đào tạo & Đánh giá',
  handover: 'Bàn giao công việc',
  requests: 'Yêu cầu cá nhân',
  internal: 'Thông báo nội bộ',
  finance: 'Tài chính & Học phí',
  system: 'Cài đặt nhà trường',
  reports: 'Báo cáo thống kê',
  audit: 'Nhật ký hoạt động'
};

const SCOPE_LABELS_VI = {
  management: 'Quản lý toàn trường',
  self: 'Hồ sơ cá nhân của chính mình',
  scoped: 'Trong phạm vi lớp / bộ phận phụ trách'
};

const RESULT_LABELS_VI = {
  allowed: 'Hợp lệ — Cho phép thực hiện',
  denied: 'Từ chối — Không đủ thẩm quyền',
  unavailable: 'Không tìm thấy hoặc ngoài phạm vi dữ liệu'
};

const FALLBACK_ROUTE_TITLES = [
  [/\/system\/accounts\/handover-slips/, 'Tra cứu Phiếu bàn giao tài khoản & mật khẩu'],
  [/\/system\/accounts/, 'Xem danh sách Tài khoản nhân sự trong trường'],
  [/\/system\/parents/, 'Xem danh sách Tài khoản phụ huynh'],
  [/\/hr\/audit/, 'Mở xem Nhật ký hoạt động nhà trường'],
  [/\/hr\/internal\/my-announcements/, 'Xem hộp thư Thông báo nội bộ cá nhân'],
  [/\/hr\/internal\/my-timesheets/, 'Xem phiếu đối chiếu Bảng công cá nhân'],
  [/\/hr\/internal/, 'Xem quản lý Thông báo nội bộ & Bảng công'],
  [/\/hr\/my-staffing/, 'Xem lịch Phân công lớp & Ca trực cá nhân'],
  [/\/hr\/staffing/, 'Xem bảng Phân công giáo viên & Ca trực các lớp'],
  [/\/hr\/my-payroll/, 'Xem Phiếu lương cá nhân'],
  [/\/hr\/payroll\/export/, 'Xuất tệp Excel Bảng lương tháng'],
  [/\/hr\/payroll/, 'Xem Bảng lương nhân sự toàn trường'],
  [/\/hr\/leave-requests|\/hr\/my-leave-requests/, 'Xem danh sách Đơn xin nghỉ phép'],
  [/\/hr\/employees/, 'Xem danh sách Hồ sơ nhân sự trường'],
  [/\/timekeeping/, 'Xem dữ liệu Chấm công nhân sự']
];

export const getRoleLabelVi = (role, serverLabel) =>
  serverLabel && !ROLE_LABELS_VI[serverLabel]
    ? serverLabel
    : ROLE_LABELS_VI[role] || serverLabel || 'Nhân sự trường';

export const getCategoryLabelVi = (category, serverLabel, optionsCategories = []) => {
  if (serverLabel && !CATEGORY_LABELS_VI[serverLabel]) return serverLabel;
  if (CATEGORY_LABELS_VI[category]) return CATEGORY_LABELS_VI[category];
  const matched = optionsCategories.find((item) => item.value === category);
  return matched?.label || category || 'Nghiệp vụ chung';
};

export const getScopeLabelVi = (scope, serverLabel) =>
  serverLabel || SCOPE_LABELS_VI[scope] || 'Theo phân quyền được giao';

export const getResultLabelVi = (result, serverLabel) =>
  serverLabel || RESULT_LABELS_VI[result] || 'Đã ghi nhận thành công';

export const getNaturalTitle = (row) => {
  if (row?.naturalTitle && !/^[A-Z0-9_]{6,}$/.test(String(row.naturalTitle).trim())) {
    return row.naturalTitle;
  }
  const rawAction = String(row?.action || row?.naturalTitle || '').trim();
  if (rawAction && AUDIT_ACTION_LABELS_VI[rawAction]) {
    return AUDIT_ACTION_LABELS_VI[rawAction];
  }
  const route = String(row?.route || '');
  const matchedRoute = FALLBACK_ROUTE_TITLES.find(([regex]) => regex.test(route));
  if (matchedRoute) {
    return row?.operation === 'blocked'
      ? `Hệ thống chặn truy cập: ${matchedRoute[1]}`
      : matchedRoute[1];
  }
  if (row?.targetLabel) {
    return row.operation === 'change'
      ? `Cập nhật ${row.targetLabel.toLowerCase()}`
      : `Xem ${row.targetLabel.toLowerCase()}`;
  }
  return 'Hoạt động nghiệp vụ trên hệ thống';
};

export const getNaturalSubtitle = (row) => {
  if (row?.naturalSubtitle) return row.naturalSubtitle;
  if (row?.operation === 'blocked') {
    return 'Tài khoản không có quyền truy cập mục dữ liệu này.';
  }
  if (Array.isArray(row?.changes) && row.changes.length > 0 && typeof row.changes[0] === 'string') {
    return `Đã cập nhật ${row.changes.length} thông tin trên hồ sơ`;
  }
  const count = Array.isArray(row?.recordIds) ? row.recordIds.length : 0;
  if (count > 0) {
    return `Đã hiển thị ${count} hồ sơ thuộc phạm vi được phân quyền`;
  }
  return `Thực hiện trong phạm vi ${getScopeLabelVi(row?.scope).toLowerCase()}`;
};

export const formatAuditTimestamp = (value) => {
  if (!value) return { timeStr: '—', dateStr: '—', relativeStr: '' };
  const date = new Date(value);
  if (!Number.isFinite(+date)) return { timeStr: '—', dateStr: '—', relativeStr: '' };

  const timeStr = date.toLocaleTimeString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  const dateStr = date.toLocaleDateString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });

  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  let relativeStr = '';
  if (diffSec >= 0 && diffSec < 60) relativeStr = 'Vừa xong';
  else if (diffSec >= 60 && diffSec < 3600) relativeStr = `${Math.floor(diffSec / 60)} phút trước`;
  else if (diffSec >= 3600 && diffSec < 86400) relativeStr = `${Math.floor(diffSec / 3600)} giờ trước`;
  else if (diffSec >= 86400 && diffSec < 86400 * 7) relativeStr = `${Math.floor(diffSec / 86400)} ngày trước`;

  return { timeStr, dateStr, relativeStr };
};

export const formatNaturalValueFallback = (value) => {
  if (value === null || value === undefined || value === '') return 'Chưa thiết lập';
  if (typeof value === 'boolean') return value ? 'Có / Đang bật' : 'Không / Đang tắt';
  if (typeof value === 'number') return value.toLocaleString('vi-VN');
  if (typeof value === 'object') {
    const entries = Object.entries(value);
    if (!entries.length) return 'Không có điều kiện phụ';
    return entries.map(([k, v]) => `${k}: ${v}`).join(' · ');
  }
  return String(value);
};

