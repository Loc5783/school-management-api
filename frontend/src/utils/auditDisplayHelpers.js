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
  // Tài khoản & Phân quyền
  INTERNAL_ACCOUNT_CREATED: 'Cấp tài khoản đăng nhập mới cho nhân sự',
  INTERNAL_ACCOUNT_ROLE_CHANGED: 'Thay đổi vai trò / Thăng chức tài khoản nhân sự',
  INTERNAL_ACCOUNT_UPDATED: 'Cập nhật thông tin tài khoản nhân sự',
  INTERNAL_ACCOUNT_DEACTIVATED: 'Khóa / Thu hồi quyền đăng nhập của nhân sự',
  INTERNAL_ACCOUNT_SUSPENDED: 'Tạm ngưng tài khoản đăng nhập nội bộ',
  INTERNAL_ACCOUNT_RESUMED: 'Mở lại tài khoản nội bộ đang tạm ngưng',
  INTERNAL_ACCOUNT_RESTORED: 'Khôi phục tài khoản nội bộ đã thu hồi',
  SUPERADMIN_SUPPORT_SESSION_STARTED: 'Mở phiên hỗ trợ kỹ thuật từ Trung tâm SuperAdmin',
  USER_STATUS_CHANGED: 'Thay đổi trạng thái kích hoạt tài khoản',
  PARENT_ACCOUNT_CREATED: 'Tạo tài khoản mới cho Phụ huynh học sinh',
  PARENT_ACCOUNT_UPDATED: 'Cập nhật tài khoản Phụ huynh',
  PARENT_STUDENTS_LINKED: 'Liên kết thêm hồ sơ con vào tài khoản Phụ huynh',
  PARENT_ACCOUNTS_AUTO_SYNCED: 'Tự động tạo & gộp con cho tài khoản Phụ huynh',
  ACCOUNT_HANDOVER_PASSWORD_REISSUED: 'Cấp lại mật khẩu mặc định trên Phiếu bàn giao',
  SELF_PROFILE_UPDATED: 'Cập nhật thông tin hồ sơ cá nhân',

  // Hồ sơ nhân sự & Nghỉ phép
  EMPLOYEE_CREATED: 'Tiếp nhận & Tạo hồ sơ nhân sự mới',
  EMPLOYEE_UPDATED: 'Cập nhật thông tin hồ sơ nhân sự',
  EMPLOYEE_RESIGNED: 'Ghi nhận nhân sự nghỉ việc / Ngừng công tác',
  REVEAL_SENSITIVE_HR_DATA: 'Mở xem thông tin nhân sự nhạy cảm (Lương / CCCD / SĐT)',
  EMPLOYEE_LEAVE_CREATED: 'Gửi đơn xin nghỉ phép nhân sự',
  EMPLOYEE_LEAVE_REVIEWED: 'Phê duyệt / xử lý đơn nghỉ phép nhân sự',
  EMPLOYEE_LEAVE_APPROVED: 'Phê duyệt đơn xin nghỉ phép của nhân sự',
  EMPLOYEE_LEAVE_REJECTED: 'Từ chối đơn xin nghỉ phép của nhân sự',

  // Phân công lớp & Ca trực
  CLASSROOM_STAFF_ASSIGNED: 'Phân công giáo viên phụ trách lớp học',
  STAFF_SHIFT_CREATED: 'Xếp ca trực mới cho nhân sự',
  STAFF_SHIFT_CANCELLED: 'Hủy lịch ca trực của nhân sự',
  STAFF_REPLACEMENT_CREATED: 'Phân công giáo viên dạy thay / trực thay',
  STAFF_REPLACEMENT_CANCELLED: 'Hủy lịch phân công dạy thay',

  // Học sinh & Lớp học
  STUDENT_CREATED: 'Tiếp nhận & Tạo mới hồ sơ học sinh',
  STUDENT_UPDATED: 'Cập nhật thông tin hồ sơ học sinh',
  STUDENT_STATUS_CHANGED: 'Thay đổi trạng thái theo học của học sinh',
  STUDENT_TRANSFERRED: 'Điều chuyển học sinh sang lớp học khác',
  STUDENT_CLASS_TRANSFERRED: 'Điều chuyển học sinh sang lớp học khác',
  STUDENT_PROFILE_CHANGE_REQUESTED: 'Phụ huynh gửi yêu cầu chỉnh sửa hồ sơ học sinh',
  STUDENT_PROFILE_CHANGE_APPROVED: 'Duyệt yêu cầu cập nhật hồ sơ học sinh từ phụ huynh',
  STUDENT_PROFILE_CHANGE_REJECTED: 'Từ chối yêu cầu cập nhật hồ sơ học sinh',
  ADHOC_PICKER_HANDOVER_VERIFIED: 'Xác thực Phụ huynh & bàn giao trẻ cho người đón khác',
  SUPPLEMENTARY_MORNING_CHECKIN_ON_PICKUP: 'Bổ sung điểm danh sáng kèm lý do khi trả trẻ',
  MENU_SELF_APPROVED_WITH_REASON: 'Tự phê duyệt thực đơn tuần kèm giải trình trách nhiệm',
  PASSWORD_RESET_COMPLETED: 'Khôi phục mật khẩu qua mã xác nhận Email',
  ACCOUNT_2FA_UPDATED: 'Cập nhật cài đặt Xác thực 2 lớp (2FA) tài khoản',
  USER_CREDENTIALS_UPDATED: 'Đổi tên đăng nhập / đặt lại mật khẩu tài khoản nhân sự',
  CROSS_SCHOOL_USERNAME_SEPARATED: 'Tách tên đăng nhập trùng liên trường',
  // Tài chính, Kế toán, Cài đặt trường & Máy chấm công
  FEE_SCHEDULE_IMPORTED: 'Nhập biểu phí thu đầu năm / định kỳ từ Excel',
  TUITION_INVOICE_IMPORTED: 'Nhập danh sách hóa đơn học phí từ Excel',
  ACCOUNTING_PERIOD_CLOSED: 'Khóa sổ kỳ kế toán',
  ACCOUNTING_PERIOD_REOPENED: 'Mở lại kỳ kế toán',
  SCHOOL_SYSTEM_SETTINGS_UPDATED: 'Cập nhật quy định & cài đặt vận hành trường',
  CAMPUS_CONFIG_UPDATED: 'Cập nhật thông tin hồ sơ phân hiệu trường',
  TIMEKEEPING_DEVICE_MANAGED: 'Thêm mới / Cập nhật cấu hình máy chấm công',
  BIOMETRIC_SYNC_EXECUTED: 'Đồng bộ mã chấm công & khuôn mặt xuống thiết bị',

  // Thông báo nội bộ & Bảng công tháng
  INTERNAL_ANNOUNCEMENT_SENT: 'Phát hành thông báo nội bộ tới nhân sự',
  INTERNAL_TIMESHEET_PUBLISHED: 'Công bố bảng chấm công tháng để nhân sự đối chiếu',
  MONTHLY_TIMESHEET_PUBLISHED: 'Công bố bảng chấm công tháng để nhân sự đối chiếu',
  MONTHLY_TIMESHEET_RESPONDED: 'Nhân sự xác nhận / phản hồi bảng công tháng',

  // Bằng cấp, Tuyển dụng, Đào tạo, Đánh giá, Bàn giao, Yêu cầu cá nhân
  CREDENTIAL_REQUIREMENT_UPDATED: 'Cập nhật danh mục chứng chỉ bắt buộc theo vị trí',
  CREDENTIAL_POLICY_UPDATED: 'Cập nhật quy chế kiểm soát hạn chứng chỉ hành nghề',
  EMPLOYEE_CREDENTIAL_UPDATED: 'Cập nhật hồ sơ bằng cấp / chứng chỉ của nhân sự',
  EMPLOYEE_CREDENTIAL_REVIEWED: 'Xác minh & phê duyệt bằng cấp chứng chỉ nhân sự',
  HIRING_NEED_CREATED: 'Tạo đề xuất nhu cầu tuyển dụng nhân sự mới',
  HIRING_NEED_UPDATED: 'Cập nhật trạng thái nhu cầu tuyển dụng',
  APPLICANT_CREATED: 'Tiếp nhận hồ sơ ứng viên dự tuyển mới',
  APPLICANT_UPDATED: 'Cập nhật thông tin hồ sơ ứng viên',
  APPLICANT_INTERVIEW_UPDATED: 'Cập nhật lịch / kết quả phỏng vấn ứng viên',
  APPLICANT_RECOMMENDED: 'Đề xuất tiếp nhận ứng viên đạt phỏng vấn',
  APPLICANT_DECIDED: 'Ra quyết định tuyển dụng ứng viên',
  APPLICANT_ONBOARDING_UPDATED: 'Cập nhật tiến độ hội nhập nhân sự mới',
  APPLICANT_LINKED_TO_EMPLOYEE: 'Chuyển hồ sơ ứng viên trúng tuyển thành nhân sự chính thức',
  TRAINING_UPDATED: 'Tạo / Cập nhật khóa bồi dưỡng chuyên môn',
  TRAINING_RESULT_UPDATED: 'Ghi nhận kết quả tham gia đào tạo của nhân sự',
  TRAINING_COMPLETED: 'Hoàn tất khóa đào tạo nội bộ',
  TRAINING_CANCELLED: 'Hủy lịch khóa đào tạo nội bộ',
  STAFF_REVIEW_UPDATED: 'Cập nhật phiếu đánh giá nhân sự định kỳ',
  STAFF_REVIEW_PROFESSIONAL: 'Tổ chuyên môn nhận xét đánh giá giáo viên',
  STAFF_REVIEW_FINALIZED: 'Chốt kết quả đánh giá thi đua nhân sự',
  STAFF_REVIEW_PLAN_COMPLETED: 'Hoàn thành kế hoạch bồi dưỡng sau đánh giá',
  STAFF_HANDOVER_CREATED: 'Tạo biên bản bàn giao công việc nhân sự',
  STAFF_HANDOVER_UPDATED: 'Cập nhật hạng mục bàn giao công việc',
  STAFF_HANDOVER_ITEM_ACKNOWLEDGED: 'Xác nhận đã tiếp nhận hạng mục bàn giao',
  STAFF_HANDOVER_SCHEDULED: 'Chốt lịch bàn giao công việc',
  STAFF_HANDOVER_CANCELLED: 'Hủy biên bản bàn giao công việc',
  STAFF_HANDOVER_COMPLETED: 'Hoàn tất toàn bộ biên bản bàn giao công việc',
  STAFF_PERSONAL_REQUEST_CREATED: 'Nhân sự gửi phiếu đề nghị cập nhật thông tin cá nhân',
  STAFF_PERSONAL_REQUEST_CANCELLED: 'Nhân sự hủy phiếu đề nghị cá nhân',
  STAFF_PERSONAL_REQUEST_PROCESSED: 'Phòng Nhân sự xử lý phiếu đề nghị của nhân viên',
  CREATE_EVALUATION_PERIOD: 'Tạo kỳ đánh giá nhân sự mới',
  OPEN_EVALUATION_PERIOD: 'Mở kỳ đánh giá nhân sự',
  CLOSE_EVALUATION_PERIOD: 'Đóng kỳ đánh giá nhân sự',
  EVALUATION_PERIOD_CREATED: 'Tạo kỳ đánh giá nhân sự mới',
  EVALUATION_PERIOD_OPENED: 'Mở kỳ đánh giá nhân sự',
  EVALUATION_PERIOD_CLOSED: 'Đóng kỳ đánh giá nhân sự',

  // Sự kiện Bảng lương (PayrollEvent & mã viết hoa tương thích)
  PAYROLL_GENERATED: 'Khởi tạo bảng lương nhân sự tháng',
  PAYROLL_CONFIRMED: 'Phê duyệt & chốt khóa bảng lương tháng',
  PAYROLL_PAID: 'Xác nhận đã chi trả lương cho nhân sự',
  PAYROLL_REOPENED: 'Mở khóa lại bảng lương tháng để điều chỉnh',
  generated: 'Khởi tạo bảng lương nhân sự tháng',
  adjusted: 'Điều chỉnh khoản cộng / trừ trên phiếu lương',
  reviewed: 'Gửi bảng lương tháng sang bước rà soát',
  confirmed: 'Phê duyệt & chốt khóa bảng lương tháng',
  paid: 'Xác nhận đã chi trả lương cho nhân sự',
  reopened: 'Mở khóa lại bảng lương tháng để điều chỉnh',

  // Sự kiện Chấm công (AttendanceAuditLog & AuditLog)
  MANUAL_CHECK_IN: 'Chấm công vào ca thủ công / Quét mã tại Kiosk trường',
  MANUAL_CHECK_OUT: 'Chấm công ra ca thủ công / Quét mã tại Kiosk trường',
  MANUAL_TIMEKEEPING_OVERRIDE: 'Ghi đè / hiệu chỉnh dữ liệu chấm công thủ công',
  CORRECTION_CREATED: 'Gửi yêu cầu hiệu chỉnh giờ chấm công',
  CORRECTION_APPROVED: 'Phê duyệt yêu cầu hiệu chỉnh giờ chấm công',
  CORRECTION_REJECTED: 'Từ chối yêu cầu hiệu chỉnh giờ chấm công',
  ADJUSTMENT_DRAFT_CREATED: 'Tạo bản nháp điều chỉnh công',
  ADJUSTMENT_UPDATED: 'Cập nhật phiếu điều chỉnh công',
  ADJUSTMENT_SUBMITTED: 'Gửi trình duyệt phiếu điều chỉnh công',
  ADJUSTMENT_CANCELLED: 'Hủy phiếu điều chỉnh công',
  ADJUSTMENT_REVOKED: 'Thu hồi điều chỉnh công đã duyệt',
  RAW_ATTENDANCE_INGESTED: 'Nhận dữ liệu quét vân tay / khuôn mặt từ máy chấm công',
  RECALCULATION_QUEUED: 'Đưa dữ liệu chấm công vào hàng đợi tính lại công',
  TIMEKEEPING_MIGRATED: 'Chuyển đổi dữ liệu lịch sử chấm công',
  ATTENDANCE_RECALCULATED: 'Hệ thống tính toán lại tổng công trong ngày',
  MIDNIGHT_SYNC_STARTED: 'Bắt đầu đồng bộ chốt công tự động cuối ngày',
  MIDNIGHT_SYNC_COMPLETED: 'Hoàn tất đồng bộ chốt công tự động cuối ngày',
  ATTENDANCE_FINALIZED: 'Chốt khóa sổ chấm công kỳ',
  ATTENDANCE_REOPENED: 'Mở khóa lại sổ chấm công kỳ',
  OVERTIME_REQUESTED: 'Đăng ký làm thêm giờ (tăng ca)',
  OVERTIME_APPROVED: 'Phê duyệt giờ làm thêm cho nhân sự',
  OVERTIME_REJECTED: 'Từ chối đăng ký làm thêm giờ',
  OVERTIME_RATE_SET: 'Cập nhật hệ số tính lương làm thêm giờ'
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

