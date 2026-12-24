/**
 * @fileoverview Nhãn tiếng Việt & hàm định dạng thời gian chuẩn `Asia/Ho_Chi_Minh` cho Nhật ký Kiểm toán SuperAdmin.
 */

export const PLATFORM_ACTION_LABELS = {
  CREATE_SCHOOL_WITH_ADMIN: 'Khởi tạo trường học mới & Tài khoản Admin riêng',
  UPDATE_SCHOOL_CONFIG: 'Cập nhật cấu hình / Phân hệ / Mật khẩu trường',
  CREATE_SCHOOL_CAMPUS: 'Mở thêm phân hiệu / cơ sở cho trường',
  UPDATE_SCHOOL_CAMPUS: 'Cập nhật thông tin phân hiệu của trường',
  DELETE_SCHOOL_CAMPUS: 'Đóng / xóa phân hiệu của trường',
  LOCK_SCHOOL_CAMPUS: 'Khóa tạm ngưng phân hiệu của trường',
  UNLOCK_SCHOOL_CAMPUS: 'Mở khóa hoạt động lại phân hiệu của trường',
  SUSPEND_SCHOOL: 'Tạm ngưng hoạt động trường học & thu hồi phiên',
  REACTIVATE_SCHOOL: 'Kích hoạt mở lại hoạt động trường học',
  CLEAN_SCHOOL_TRANSACTIONS: 'Dọn sạch dữ liệu phát sinh / giao dịch thử của trường',
  WIPE_SCHOOL_BLANK: 'Xóa trắng toàn bộ dữ liệu trường (chỉ giữ vỏ trường & Admin gốc)',
  DELETE_SCHOOL_PERMANENTLY: 'Xóa vĩnh viễn Trường học & 100% tài khoản khỏi hệ thống',
  SEPARATE_CROSS_SCHOOL_DUPLICATE_ACCOUNTS: 'Tách tài khoản nhân sự trùng lặp liên trường',
  CROSS_SCHOOL_USERNAME_SEPARATED: 'Tách tên đăng nhập bị trùng liên trường',
  CHANGE_SUPERADMIN_PASSWORD: 'Đổi mật khẩu tài khoản SuperAdmin',
  SUPERADMIN_CREATE_SCHOOL_ACCOUNT: 'SuperAdmin cấp mới tài khoản cho trường',
  SUPERADMIN_UPDATE_SCHOOL_ACCOUNT: 'SuperAdmin cập nhật thông tin / tài khoản trường',
  ENTER_SCHOOL_WORKSPACE: 'Truy cập hỗ trợ kỹ thuật không gian trường',
  UPDATE_GLOBAL_SYSTEM_SETTINGS: 'Cập nhật Cấu hình Nền tảng SaaS',
  DISPATCH_SCHOOL_NOTIFICATION: 'Gửi thông báo hệ thống tới trường',
  UPDATE_SUPERADMIN_CREDENTIALS: 'Đổi thông tin bảo mật SuperAdmin',
  UPDATE_SUPERADMIN_PROFILE: 'Cập nhật hồ sơ cá nhân SuperAdmin',
  ENABLE_SUPERADMIN_2FA: 'Bật xác thực bảo mật 2 lớp (2FA) SuperAdmin',
  DISABLE_SUPERADMIN_2FA: 'Tắt xác thực bảo mật 2 lớp (2FA) SuperAdmin',
  SEND_SUPERADMIN_2FA_EMAIL_OTP: 'Gửi mã OTP xác thực 2FA qua Email SuperAdmin',
  TEST_SYSTEM_EMAIL_SMTP: 'Gửi thử Email kiểm tra kết nối SMTP hệ thống',
  DEACTIVATE_PLATFORM_MENU_TEMPLATE: 'Ngừng áp dụng Bộ Thực đơn Tuần Mẫu trong gợi ý trường',
  ACTIVATE_PLATFORM_MENU_TEMPLATE: 'Mở áp dụng lại Bộ Thực đơn Tuần Mẫu cho các trường',
  DELETE_PLATFORM_MENU_TEMPLATE: 'Xóa Bộ Thực đơn Tuần Mẫu tùy chỉnh khỏi thư viện',
  CREATE_TENANT: 'Tạo đơn vị trường (API Platform)',
  UPDATE_TENANT_STATUS: 'Đổi trạng thái cấp phép trường'
};

export const DESTRUCTIVE_PLATFORM_ACTIONS = new Set([
  'CLEAN_SCHOOL_TRANSACTIONS',
  'WIPE_SCHOOL_BLANK',
  'DELETE_SCHOOL_PERMANENTLY',
  'SUSPEND_SCHOOL'
]);

export const PURGE_MODE_OPTIONS = [
  {
    key: 'CLEAN_TRANSACTIONS',
    badge: 'Mức 1 · Giữ hồ sơ gốc',
    shortTitle: 'Dọn dữ liệu phát sinh',
    tone: '#B45309',
    bg: '#FFFBEB',
    border: '#F59E0B',
    deletedSummary: 'Xóa điểm danh, đón trả, học phí, thu-chi, chấm công, lương, thực đơn, lưu mẫu & log cũ.',
    keptSummary: 'Giữ nguyên: Học sinh, Lớp, Nhân sự & mọi Tài khoản',
    quickReasons: ['Dọn dữ liệu giao dịch chạy thử', 'Làm sạch kỳ test trước vận hành']
  },
  {
    key: 'WIPE_BLANK',
    badge: 'Mức 2 · Reset về số 0',
    shortTitle: 'Xóa trắng dữ liệu trường',
    tone: '#C2410C',
    bg: '#FFF7ED',
    border: '#EA580C',
    deletedSummary: 'Xóa toàn bộ giao dịch + Học sinh + Lớp + Nhân sự + Kho + mọi TK Giáo viên/Phụ huynh/HR/Kế toán.',
    keptSummary: 'Chỉ giữ: Vỏ Trường, Phân hiệu & TK Admin gốc',
    quickReasons: ['Xóa trắng bàn giao trường chạy chính thức', 'Reset dữ liệu trường thử nghiệm']
  },
  {
    key: 'DELETE_SCHOOL',
    badge: 'Mức 3 · Xóa khỏi hệ thống',
    shortTitle: 'Xóa vĩnh viễn Trường',
    tone: '#B91C1C',
    bg: '#FEF2F2',
    border: '#DC2626',
    singleOnly: true,
    deletedSummary: 'Xóa vĩnh viễn 100% dữ liệu, toàn bộ tài khoản (kể cả Admin trường) & hồ sơ Trường học.',
    keptSummary: 'Xóa hoàn toàn (chỉ lưu vết Nhật ký SuperAdmin)',
    quickReasons: ['Thu hồi & xóa trường thử nghiệm Demo', 'Xóa trường tạo nhầm không sử dụng']
  }
];

export const SCHOOL_ACTION_LABELS = {
  SCHOOL_SYSTEM_SETTINGS_UPDATED: 'Cập nhật Cài đặt Vận hành Nhà trường',
  CAMPUS_CONFIG_UPDATED: 'Cập nhật Thông tin Nhà trường',
  SUSPEND_SCHOOL: 'Tạm ngưng hoạt động trường học & thu hồi phiên',
  REACTIVATE_SCHOOL: 'Kích hoạt mở lại hoạt động trường học',
  INTERNAL_ACCOUNT_CREATED: 'Tạo tài khoản nhân sự nội bộ (Giám đốc/GV/Bếp...)',
  INTERNAL_ACCOUNT_UPDATED: 'Cập nhật tài khoản nhân sự nội bộ',
  INTERNAL_ACCOUNT_ROLE_CHANGED: 'Đổi vai trò tài khoản nội bộ',
  INTERNAL_ACCOUNT_DEACTIVATED: 'Thu hồi tài khoản nhân sự',
  INTERNAL_ACCOUNT_SUSPENDED: 'Tạm ngưng tài khoản nhân sự',
  INTERNAL_ACCOUNT_RESUMED: 'Mở lại tài khoản nhân sự',
  INTERNAL_ACCOUNT_RESTORED: 'Khôi phục tài khoản nhân sự',
  USER_STATUS_CHANGED: 'Cập nhật trạng thái tài khoản người dùng',
  PARENT_ACCOUNT_CREATED: 'Kích hoạt tài khoản Phụ huynh',
  PARENT_STUDENTS_LINKED: 'Liên kết con cho Phụ huynh',
  PARENT_ACCOUNTS_AUTO_SYNCED: 'Đồng bộ tự động tài khoản Phụ huynh từ DS học sinh',
  ACCOUNT_HANDOVER_PASSWORD_REISSUED: 'Cấp lại mật khẩu bàn giao tài khoản',
  EMPLOYEE_ACCOUNT_CREDENTIALS_UPDATED: 'Đổi tên đăng nhập / mật khẩu tài khoản nhân sự',
  USER_CREDENTIALS_UPDATED: 'Đổi tên đăng nhập / đặt lại mật khẩu tài khoản',
  ACCOUNT_2FA_UPDATED: 'Cập nhật xác thực bảo mật 2 lớp (2FA)',
  PASSWORD_RESET_COMPLETED: 'Khôi phục mật khẩu tài khoản thành công',
  EMPLOYEE_SALARY_CONFIG_UPDATED: 'Cập nhật mức lương & phụ cấp nhân sự',
  MENU_SELF_APPROVED_WITH_REASON: 'Phê duyệt thực đơn tuần (kèm lý do kiêm nhiệm)',
  SUPPLEMENTARY_MORNING_CHECKIN_ON_PICKUP: 'Bổ sung điểm danh sáng khi bàn giao trả trẻ',
  ADHOC_PICKER_HANDOVER_VERIFIED: 'Xác thực bàn giao người đón ủy quyền đột xuất',
  CLASSROOM_CONTINUITY_RECONCILED: 'Điều phối giáo viên đứng lớp thay thế',
  EMPLOYEE_CREATED: 'Tạo hồ sơ nhân sự mới',
  EMPLOYEE_UPDATED: 'Cập nhật hồ sơ nhân sự',
  EMPLOYEE_RESIGNED: 'Nhân sự nghỉ việc / Thu hồi TK',
  SELF_PROFILE_UPDATED: 'Nhân sự tự cập nhật hồ sơ cá nhân',
  REVEAL_SENSITIVE_HR_DATA: 'Tra cứu dữ liệu nhạy cảm hồ sơ nhân sự',
  SUPERADMIN_CREATE_SCHOOL_ACCOUNT: 'SuperAdmin cấp tài khoản cho trường',
  SUPERADMIN_UPDATE_SCHOOL_ACCOUNT: 'SuperAdmin cập nhật tài khoản trường',
  TIMEKEEPING_DEVICE_MANAGED: 'Cấu hình máy chấm công / Cầu nối LAN',
  BIOMETRIC_SYNC_EXECUTED: 'Đồng bộ khuôn mặt 2 chiều với máy chấm công',
  CLASSROOM_STAFF_ASSIGNED: 'Phân công giáo viên phụ trách lớp',
  STUDENT_CREATED: 'Tiếp nhận hồ sơ học sinh mới',
  STUDENT_UPDATED: 'Cập nhật hồ sơ học sinh',
  STUDENT_STATUS_CHANGED: 'Đổi trạng thái theo học của học sinh',
  STUDENT_TRANSFERRED: 'Điều chuyển lớp học sinh',
  STUDENT_PROFILE_CHANGE_REQUESTED: 'Phụ huynh gửi yêu cầu cập nhật hồ sơ học sinh',
  STUDENT_PROFILE_CHANGE_APPROVED: 'Duyệt yêu cầu cập nhật hồ sơ học sinh',
  STUDENT_PROFILE_CHANGE_REJECTED: 'Từ chối yêu cầu cập nhật hồ sơ học sinh',
  TUITION_INVOICE_IMPORTED: 'Import / Phát hành hóa đơn học phí',
  FEE_SCHEDULE_IMPORTED: 'Cập nhật biểu phí năm học',
  RAW_ATTENDANCE_INGESTED: 'Tiếp nhận quẹt máy chấm công / điểm danh',
  ATTENDANCE_RECALCULATED: 'Tính công tự động trong ngày',
  MANUAL_CHECK_IN: 'Chấm công trực tiếp trên ứng dụng',
  MANUAL_TIMEKEEPING_OVERRIDE: 'Điều chỉnh / ghi đè chấm công thủ công',
  PROCESSED: 'Đồng bộ chấm công / điểm danh thành công',
  RECEIVED_RAW: 'Đã nhận gói tin (Chờ ánh xạ mã người dùng)',
  REJECTED: 'Từ chối gói tin Webhook',
  IGNORED: 'Bỏ qua gói tin trùng lặp',
  FAILED: 'Lỗi xử lý gói tin Webhook',
  INTERNAL_ANNOUNCEMENT_SENT: 'Gửi thông báo nội bộ trong trường',
  SUPERADMIN_SUPPORT_SESSION_STARTED: 'SuperAdmin mở phiên hỗ trợ kỹ thuật',
  EMPLOYEE_LEAVE_CREATED: 'Nhân sự tạo đơn xin nghỉ phép',
  EMPLOYEE_LEAVE_APPROVED: 'Duyệt đơn nghỉ phép nhân sự',
  EMPLOYEE_LEAVE_REJECTED: 'Từ chối đơn nghỉ phép nhân sự',
  ATTENDANCE_CORRECTION_CREATED: 'Gửi đơn giải trình / bù công',
  ATTENDANCE_CORRECTION_APPROVED: 'Duyệt đơn bù công nhân sự',
  ATTENDANCE_CORRECTION_REJECTED: 'Từ chối đơn bù công nhân sự',
  SHIFT_ASSIGNED: 'Phân công ca làm / lịch trực',
  CLASSROOM_CREATED: 'Tạo mới lớp học',
  CLASSROOM_UPDATED: 'Cập nhật thông tin lớp học',
  CLASSROOM_ARCHIVED: 'Lưu trữ / khóa lớp học',
  STUDENT_BULK_IMPORTED: 'Nhập danh sách học sinh từ Excel',
  TUITION_PAYMENT_RECORDED: 'Ghi nhận thu học phí',
  ACCOUNTING_PERIOD_CLOSED: 'Khóa sổ kỳ kế toán',
  PAYROLL_GENERATED: 'Lập bảng lương tháng',
  PAYROLL_APPROVED: 'Phê duyệt bảng lương tháng',
  MENU_PUBLISHED: 'Công bố thực đơn tuần',
  FOOD_SAMPLE_LOGGED: 'Ghi nhận lưu mẫu thức ăn 24h',
  DAILY_CARE_LOGGED: 'Cập nhật sổ chăm sóc bé hằng ngày',
  PICKUP_QR_VERIFIED: 'Xác thực mã QR đón trả trẻ'
};

export const LOG_TYPE_TITLES = {
  school_audit: 'Nhật ký Nghiệp vụ từng trường',
  webhook: 'Nhật ký Webhook Máy chấm công',
  attendance_audit: 'Nhật ký Tính công & Ca làm',
  platform: 'Nhật ký Cấp Hệ thống (SuperAdmin)'
};

export const ACTOR_ROLE_LABELS = {
  superadmin: 'Quản trị Tổng',
  superadmin_support: 'SuperAdmin (Hỗ trợ kỹ thuật)',
  admin: 'Admin trường',
  principal: 'Ban Giám hiệu',
  teacher: 'Giáo viên',
  accountant: 'Kế toán',
  hr: 'Nhân sự (HR)',
  chef: 'Bếp ăn',
  guard: 'Bảo vệ / Vận hành',
  parent: 'Phụ huynh',
  device_webhook: 'Máy chấm công (Webhook)',
  system: 'Hệ thống tự động'
};

const vnDateTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour12: false
});

/**
 * Định dạng thời điểm chuẩn Việt Nam `HH:mm:ss DD/MM/YYYY` cho Nhật ký Kiểm toán.
 *
 * @param {string|Date} val
 * @returns {string}
 */
export const formatAuditDateTime = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  const parts = vnDateTimeFormatter.formatToParts(d);
  const getPart = (type) => parts.find((p) => p.type === type)?.value || '';
  return `${getPart('hour')}:${getPart('minute')}:${getPart('second')} ${getPart('day')}/${getPart('month')}/${getPart('year')}`;
};
