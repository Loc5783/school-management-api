/**
 * Bộ chuyển đổi Nhật ký Hệ thống sang Ngôn ngữ Tự nhiên Tiếng Việt.
 * Giúp Ban Giám hiệu, Quản trị phân hiệu, Nhân sự (HR) và Kế toán đọc hiểu ngay
 * "Ai đã làm gì, vào lúc nào, trên dữ liệu nào và thay đổi cụ thể ra sao"
 * mà không cần đọc mã kỹ thuật hay đường dẫn API.
 */

const ROLE_LABELS = {
  admin: 'Quản trị phân hiệu',
  principal: 'Hiệu trưởng / Ban giám hiệu',
  hr: 'Nhân sự & Hành chính (HR)',
  accountant: 'Kế toán tài chính',
  teacher: 'Giáo viên',
  chef: 'Bếp bán trú',
  guard: 'Bảo vệ cổng trường',
  parent: 'Phụ huynh học sinh',
  superadmin: 'Quản trị hệ thống tổng',
  system: 'Hệ thống tự động'
};

const CATEGORY_LABELS = {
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
  system: 'Cài đặt phân hiệu',
  reports: 'Báo cáo thống kê',
  audit: 'Nhật ký hoạt động'
};

const OPERATION_LABELS = {
  change: 'Cập nhật / Thay đổi',
  read: 'Xem dữ liệu',
  export: 'Xuất báo cáo',
  blocked: 'Bị chặn quyền'
};

const SCOPE_LABELS = {
  management: 'Quản lý toàn phân hiệu',
  self: 'Dữ liệu cá nhân của chính mình',
  scoped: 'Trong phạm vi lớp / bộ phận phụ trách'
};

const RESULT_LABELS = {
  allowed: 'Hợp lệ — Cho phép thực hiện',
  denied: 'Từ chối — Không đủ thẩm quyền',
  unavailable: 'Không tìm thấy hoặc ngoài phạm vi dữ liệu'
};

const ACTION_TITLES = {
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
  PARENT_STUDENTS_LINKED: 'Liên kết thêm hồ sơ con vào tài khoản Phụ huynh',
  PARENT_ACCOUNTS_AUTO_SYNCED: 'Tự động tạo & gộp con cho tài khoản Phụ huynh',
  ACCOUNT_HANDOVER_PASSWORD_REISSUED: 'Cấp lại mật khẩu mặc định (123456) trên Phiếu bàn giao',
  SELF_PROFILE_UPDATED: 'Cập nhật thông tin hồ sơ cá nhân',

  // Hồ sơ nhân sự & Nghỉ phép
  EMPLOYEE_CREATED: 'Tiếp nhận & Tạo hồ sơ nhân sự mới',
  EMPLOYEE_UPDATED: 'Cập nhật thông tin hồ sơ nhân sự',
  EMPLOYEE_RESIGNED: 'Ghi nhận nhân sự nghỉ việc / Ngừng công tác',
  REVEAL_SENSITIVE_HR_DATA: 'Mở xem thông tin nhân sự nhạy cảm (Lương / CCCD / SĐT)',
  EMPLOYEE_LEAVE_CREATED: 'Gửi đơn xin nghỉ phép nhân sự',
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
  STUDENT_PROFILE_CHANGE_REQUESTED: 'Phụ huynh gửi yêu cầu chỉnh sửa hồ sơ học sinh',
  STUDENT_PROFILE_CHANGE_APPROVED: 'Duyệt yêu cầu cập nhật hồ sơ học sinh từ phụ huynh',
  STUDENT_PROFILE_CHANGE_REJECTED: 'Từ chối yêu cầu cập nhật hồ sơ học sinh',
  ADHOC_PICKER_HANDOVER_VERIFIED: 'Xác thực Phụ huynh & bàn giao trẻ cho người đón khác',
  SUPPLEMENTARY_MORNING_CHECKIN_ON_PICKUP: 'Bổ sung điểm danh sáng kèm lý do khi trả trẻ',
  MENU_SELF_APPROVED_WITH_REASON: 'Tự phê duyệt thực đơn tuần kèm giải trình trách nhiệm',
  PASSWORD_RESET_COMPLETED: 'Khôi phục mật khẩu qua mã xác nhận Email',
  ACCOUNT_2FA_UPDATED: 'Cập nhật cài đặt Xác thực 2 lớp (2FA) tài khoản',

  // Tài chính & Cài đặt trường & Máy chấm công
  FEE_SCHEDULE_IMPORTED: 'Nhập biểu phí thu đầu năm / định kỳ từ Excel',
  TUITION_INVOICE_IMPORTED: 'Nhập danh sách hóa đơn học phí từ Excel',
  SCHOOL_SYSTEM_SETTINGS_UPDATED: 'Cập nhật quy định & cài đặt vận hành trường',
  CAMPUS_CONFIG_UPDATED: 'Cập nhật thông tin hồ sơ phân hiệu trường',
  TIMEKEEPING_DEVICE_MANAGED: 'Thêm mới / Cập nhật cấu hình máy chấm công',
  BIOMETRIC_SYNC_EXECUTED: 'Đồng bộ mã chấm công & khuôn mặt xuống thiết bị',

  // Thông báo nội bộ & Bảng công tháng
  INTERNAL_ANNOUNCEMENT_SENT: 'Phát hành thông báo nội bộ tới nhân sự',
  MONTHLY_TIMESHEET_PUBLISHED: 'Công bố bảng chấm công tháng để nhân sự đối chiếu',
  MONTHLY_TIMESHEET_RESPONDED: 'Nhân sự xác nhận / phản hồi bảng công tháng',

  // Bằng cấp, Tuyển dụng, Đào tạo, Bàn giao, Yêu cầu cá nhân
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

  // Sự kiện Bảng lương (PayrollEvent)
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

const ACCESS_ROUTE_RULES = [
  [/\/system\/accounts\/handover-slips/, 'Tra cứu danh sách Phiếu bàn giao tài khoản & mật khẩu'],
  [/\/system\/accounts/, 'Xem danh sách Tài khoản nhân sự trong trường'],
  [/\/system\/parents\/auto-sync\/preview/, 'Kiểm tra trước danh sách tự tạo tài khoản Phụ huynh'],
  [/\/system\/parents/, 'Xem danh sách Tài khoản phụ huynh'],
  [/\/hr\/audit\/[^/]+\/[^/]+/, 'Xem chi tiết một bản ghi trong Nhật ký hoạt động'],
  [/\/hr\/audit/, 'Mở xem trang Nhật ký hoạt động phân hiệu'],
  [/\/hr\/internal\/my-announcements/, 'Xem hộp thư Thông báo nội bộ cá nhân'],
  [/\/hr\/internal\/my-timesheets/, 'Xem phiếu đối chiếu Bảng công cá nhân'],
  [/\/hr\/internal/, 'Xem quản lý Thông báo nội bộ & Bảng công tháng'],
  [/\/hr\/my-staffing/, 'Xem lịch Phân công lớp & Ca trực cá nhân'],
  [/\/hr\/staffing\/timetable/, 'Xem thời khóa biểu & lịch phân công tuần'],
  [/\/hr\/staffing/, 'Xem bảng Phân công giáo viên & Ca trực các lớp'],
  [/\/hr\/my-payroll/, 'Xem Phiếu lương cá nhân'],
  [/\/hr\/payroll\/export/, 'Xuất tệp Excel Bảng lương nhân sự tháng'],
  [/\/hr\/payroll/, 'Xem Bảng lương tổng hợp của nhân sự trường'],
  [/\/hr\/my-leave-requests/, 'Xem danh sách Đơn xin nghỉ phép của mình'],
  [/\/hr\/leave-requests/, 'Xem danh sách Đơn xin nghỉ phép nhân sự'],
  [/\/hr\/employees\/[^/]+\/history/, 'Xem lịch sử công tác của nhân sự'],
  [/\/hr\/employees\/[^/]+/, 'Xem chi tiết hồ sơ của một nhân sự'],
  [/\/hr\/employees/, 'Xem danh sách Hồ sơ nhân sự toàn trường'],
  [/\/hr\/departments/, 'Xem danh sách Tổ / Bộ phận chuyên môn'],
  [/\/hr\/staff-accounts/, 'Đối soát danh sách Tài khoản đăng nhập nhân sự'],
  [/\/hr\/credentials\/.*evidence/, 'Tải xem tệp minh chứng bằng cấp / chứng chỉ'],
  [/\/hr\/credentials/, 'Xem hồ sơ Bằng cấp & Chứng chỉ hành nghề'],
  [/\/hr\/recruitment/, 'Xem danh sách Nhu cầu tuyển dụng & Hồ sơ ứng viên'],
  [/\/hr\/development/, 'Xem kế hoạch Đào tạo & Đánh giá chuyên môn'],
  [/\/hr\/my-handovers/, 'Xem biên bản Bàn giao công việc của mình'],
  [/\/hr\/handovers/, 'Xem danh sách Biên bản bàn giao công việc'],
  [/\/hr\/personal-requests\/context/, 'Mở trang Hồ sơ & Yêu cầu cá nhân'],
  [/\/hr\/personal-requests\/mine/, 'Xem danh sách Yêu cầu cá nhân đã gửi'],
  [/\/hr\/personal-requests/, 'Xem danh sách Yêu cầu cập nhật hồ sơ của nhân viên'],
  [/\/hr\/reports\/export/, 'Xuất tệp Báo cáo thống kê nhân sự'],
  [/\/hr\/reports/, 'Xem Báo cáo thống kê nhân sự'],
  [/\/timekeeping\/overtime-rates/, 'Xem cấu hình Hệ số tính lương làm thêm giờ'],
  [/\/timekeeping\/devices/, 'Xem trạng thái kết nối Máy chấm công'],
  [/\/timekeeping/, 'Xem bảng theo dõi Chấm công nhân sự']
];

const FIELD_LABELS = {
  username: 'Tên đăng nhập',
  role: 'Vai trò hệ thống',
  status: 'Trạng thái',
  fullName: 'Họ và tên',
  'profile.fullName': 'Họ và tên',
  phone: 'Số điện thoại',
  'profile.phone': 'Số điện thoại',
  email: 'Địa chỉ Email',
  'profile.email': 'Địa chỉ Email',
  address: 'Địa chỉ liên hệ',
  'profile.address': 'Địa chỉ liên hệ',
  gender: 'Giới tính',
  birthDate: 'Ngày sinh',
  position: 'Chức danh công việc',
  'employeeInfo.position': 'Chức danh công việc',
  department: 'Tổ / Bộ phận',
  'employeeInfo.department': 'Tổ / Bộ phận',
  employeeCode: 'Mã nhân sự / Chấm công',
  'employeeInfo.employeeCode': 'Mã nhân sự / Chấm công',
  classroomIds: 'Danh sách lớp phụ trách',
  'employeeInfo.classroomIds': 'Danh sách lớp phụ trách',
  studentIds: 'Danh sách con liên kết',
  'parentInfo.studentIds': 'Danh sách con liên kết',
  classroomId: 'Lớp học',
  toClassroomId: 'Lớp chuyển đến',
  fromClassroomId: 'Lớp ban đầu',
  className: 'Tên lớp học',
  teachers: 'Đội ngũ giáo viên đứng lớp',
  homeroomTeacherId: 'Giáo viên chủ nhiệm',
  homeroomTeacherName: 'Giáo viên chủ nhiệm',
  supportTeacherIds: 'Giáo viên phụ lớp',
  supportTeacherNames: 'Giáo viên phụ lớp',
  assistantTeacherIds: 'Giáo viên đồng phụ trách',
  studentCode: 'Mã ID học sinh',
  schoolYear: 'Năm học',
  baseSalary: 'Lương cơ bản',
  netSalary: 'Thực lĩnh',
  totalIncome: 'Tổng thu nhập',
  deductions: 'Khoản khấu trừ',
  bonus: 'Thưởng / Phụ cấp thêm',
  totalWorkdays: 'Tổng ngày công',
  presentDays: 'Số ngày đi làm',
  leaveDays: 'Số ngày nghỉ phép',
  overtimeHours: 'Số giờ tăng ca',
  month: 'Tháng',
  year: 'Năm',
  period: 'Kỳ áp dụng',
  reason: 'Lý do',
  note: 'Ghi chú',
  reviewNote: 'Ý kiến phản hồi / phê duyệt',
  priority: 'Mức độ ưu tiên',
  category: 'Phân loại',
  recipientCount: 'Số người nhận thông báo',
  createdCount: 'Số tài khoản tạo mới',
  linkedCount: 'Số hồ sơ gộp thêm con',
  reissuedAt: 'Thời điểm cấp lại mật khẩu',
  mustChangePassword: 'Yêu cầu đổi mật khẩu lần đầu',
  leaveType: 'Loại nghỉ phép',
  startDate: 'Từ ngày',
  endDate: 'Đến ngày',
  totalDays: 'Tổng số ngày nghỉ',
  workDates: 'Danh sách ngày nghỉ tính công',
  rejectionReason: 'Lý do từ chối',
  approvedByName: 'Người phê duyệt',
  approvedAt: 'Thời điểm phê duyệt',
  departmentCode: 'Mã Tổ / Bộ phận',
  departmentName: 'Tên Tổ / Bộ phận',
  payrollRole: 'Nhóm tính lương',
  contractType: 'Loại hợp đồng',
  campus: 'Phân hiệu công tác'
};

const VALUE_TRANSLATIONS = {
  active: 'Đang hoạt động',
  inactive: 'Tạm khóa / Ngừng hoạt động',
  suspended: 'Đình chỉ tạm thời',
  revoked: 'Đã thu hồi quyền truy cập',
  on_leave: 'Đang nghỉ phép',
  resigned: 'Đã nghỉ việc',
  pending: 'Chờ duyệt',
  pending_approval: 'Chờ phê duyệt',
  approved: 'Đã phê duyệt',
  rejected: 'Đã từ chối',
  cancelled: 'Đã hủy',
  completed: 'Đã hoàn thành',
  confirmed: 'Đã xác nhận / Đã chốt',
  disputed: 'Báo có sai lệch',
  paid: 'Đã chi trả',
  draft: 'Bản nháp',
  published: 'Đã công bố',
  enrolled: 'Đang theo học',
  pending_admission: 'Chờ nhập học',
  temporarily_absent: 'Tạm nghỉ học',
  withdrawn: 'Đã thôi học',
  transferred: 'Đã chuyển trường',
  graduated: 'Đã ra trường',
  male: 'Nam',
  female: 'Nữ',
  other: 'Khác',
  probation: 'Hợp đồng Thử việc',
  fixed_1_year: 'Hợp đồng Xác định thời hạn 1 năm',
  fixed_3_year: 'Hợp đồng Xác định thời hạn 3 năm',
  indefinite: 'Hợp đồng Không xác định thời hạn',
  annual: 'Nghỉ phép năm',
  sick: 'Nghỉ ốm',
  maternity: 'Nghỉ thai sản',
  personal: 'Nghỉ việc riêng',
  unpaid: 'Nghỉ không hưởng lương',
  compensatory: 'Nghỉ bù',
  BOARD_OF_DIRECTORS: 'Ban Giám hiệu',
  NURSERY_BLOCK: 'Tổ Nhà trẻ (6 – 36 tháng)',
  KINDERGARTEN_BLOCK: 'Tổ Mẫu giáo (3 – 6 tuổi)',
  SUBJECT_COORDINATION: 'Tổ Chuyên môn, Năng khiếu & Sự kiện',
  FINANCE_ACCOUNTING: 'Tổ Tài chính – Kế toán',
  HR_ADMINISTRATION: 'Tổ Nhân sự – Hành chính – Văn thư',
  BOARDING_KITCHEN: 'Tổ Bếp ăn Bán trú & Dinh dưỡng',
  HEALTH_MEDICAL: 'Tổ Y tế Học đường',
  SECURITY_OPERATIONS: 'Tổ An ninh – Bảo trì – Đưa đón & Tạp vụ',
  homeroom_teacher: 'Giáo viên chủ nhiệm',
  assistant_teacher: 'Giáo viên phụ / Bảo mẫu',
  subject_teacher: 'Giáo viên bộ môn / Năng khiếu',
  head_teacher: 'Tổ trưởng chuyên môn',
  general_supervisor: 'Quản lý Chuyên môn / Tổng phụ trách',
  youth_leader: 'Tổng phụ trách (Nề nếp & Sự kiện)',
  vice_principal: 'Phó Hiệu trưởng',
  principal: 'Hiệu trưởng',
  chief_accountant: 'Kế toán trưởng',
  accountant: 'Kế toán',
  head_chef: 'Bếp trưởng',
  assistant_chef: 'Bếp phó / Nhân viên bếp',
  kitchen_helper: 'Phụ bếp / Cấp dưỡng',
  office_admin: 'Hành chính – Văn thư',
  nurse: 'Nhân viên Y tế học đường',
  security: 'Bảo vệ & An ninh cổng',
  security_guard: 'Nhân viên Bảo vệ',
  cleaner: 'Nhân viên Lao công / Tạp vụ',
  janitor: 'Nhân viên Tạp vụ',
  maintenance: 'Nhân viên Kỹ thuật / Bảo trì',
  driver: 'Tài xế xe đưa đón',
  hr: 'Nhân sự (HR)',
  admin: 'Quản trị phân hiệu',
  teacher: 'Giáo viên',
  chef: 'Bếp bán trú',
  guard: 'Bảo vệ',
  parent: 'Phụ huynh'
};

const FILTER_KEY_LABELS = {
  date: 'Ngày',
  workDate: 'Ngày làm việc',
  period: 'Kỳ',
  month: 'Tháng',
  year: 'Năm',
  fromMonth: 'Từ tháng',
  toMonth: 'Đến tháng',
  fromDate: 'Từ ngày',
  toDate: 'Đến ngày',
  status: 'Trạng thái',
  type: 'Phân loại',
  page: 'Trang',
  section: 'Phân mục',
  category: 'Nhóm dữ liệu',
  operation: 'Loại thao tác',
  role: 'Vai trò'
};

const formatRoleLabel = (role) => ROLE_LABELS[role] || (role ? String(role) : 'Chưa rõ vai trò');
const formatCategoryLabel = (category) => CATEGORY_LABELS[category] || (category ? String(category) : 'Nghiệp vụ chung');
const formatOperationLabel = (operation) => OPERATION_LABELS[operation] || 'Hoạt động hệ thống';
const formatScopeLabel = (scope) => SCOPE_LABELS[scope] || 'Theo phân quyền được giao';
const formatResultLabel = (result) => RESULT_LABELS[result] || 'Đã ghi nhận';

const formatFieldLabel = (fieldPath = '') => {
  if (FIELD_LABELS[fieldPath]) return FIELD_LABELS[fieldPath];
  const lastSegment = String(fieldPath).split('.').pop() || fieldPath;
  if (FIELD_LABELS[lastSegment]) return FIELD_LABELS[lastSegment];
  return String(fieldPath)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[._]/g, ' ')
    .replace(/^./, (ch) => ch.toUpperCase());
};

const formatAuditFieldValue = (val) => {
  if (val === null || val === undefined || val === '') return 'Chưa thiết lập';
  if (typeof val === 'boolean') return val ? 'Có / Đang bật' : 'Không / Đang tắt';
  if (typeof val === 'number') {
    if (Math.abs(val) >= 100000) return `${val.toLocaleString('vi-VN')} đ`;
    return val.toLocaleString('vi-VN');
  }
  if (val instanceof Date) {
    return val.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return 'Danh sách trống (0 mục)';
    const allIds = val.every((item) => typeof item === 'string' && /^[a-f0-9]{24}$/i.test(item));
    if (allIds) return `${val.length} hồ sơ liên kết`;
    return val.map((item) => formatAuditFieldValue(item)).join(', ');
  }
  if (typeof val === 'object') {
    const entries = Object.entries(val).slice(0, 6);
    if (!entries.length) return 'Không có dữ liệu';
    return entries.map(([k, v]) => `${formatFieldLabel(k)}: ${formatAuditFieldValue(v)}`).join(' · ');
  }
  const str = String(val).trim();
  if (VALUE_TRANSLATIONS[str]) return VALUE_TRANSLATIONS[str];
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const [y, m, d] = str.split('-');
    return `${d}/${m}/${y}`;
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(str)) {
    const parsed = new Date(str);
    if (Number.isFinite(+parsed)) {
      return parsed.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });
    }
  }
  if (/^[a-f0-9]{24}$/i.test(str)) {
    return `Mã hồ sơ #${str.slice(-6).toUpperCase()}`;
  }
  return str;
};

const formatFilterSummaryList = (filters) => {
  if (!filters || typeof filters !== 'object') return [];
  return Object.entries(filters)
    .filter(([key, value]) => value !== undefined && value !== null && value !== '' && !(key === 'page' && String(value) === '1'))
    .map(([key, value]) => {
      const keyLabel = FILTER_KEY_LABELS[key] || formatFieldLabel(key);
      const valLabel = key === 'category'
        ? formatCategoryLabel(value)
        : key === 'operation'
          ? formatOperationLabel(value)
          : formatAuditFieldValue(value);
      return `${keyLabel}: ${valLabel}`;
    });
};

const describeAccessAction = (row) => {
  const route = String(row.route || '');
  const matched = ACCESS_ROUTE_RULES.find(([regex]) => regex.test(route));
  let baseTitle = matched ? matched[1] : `Xem dữ liệu mục ${row.targetLabel || formatCategoryLabel(row.category)}`;

  if (row.operation === 'blocked') {
    const cleanTarget = matched
      ? matched[1].replace(/^(Xem|Tra cứu|Mở xem)\s+/i, '')
      : (row.targetLabel || formatCategoryLabel(row.category));
    baseTitle = `Hệ thống chặn truy cập vào ${cleanTarget}`;
  } else if (row.operation === 'export' && !/Xuất tệp/i.test(baseTitle)) {
    baseTitle = `Xuất tệp dữ liệu ${row.targetLabel || formatCategoryLabel(row.category)}`;
  }

  const recordCount = Array.isArray(row.recordIds) ? row.recordIds.length : 0;
  const filterItems = formatFilterSummaryList(row.filters);

  let subtitle = '';
  if (row.operation === 'blocked') {
    subtitle = row.result === 'denied'
      ? 'Tài khoản không thuộc nhóm vai trò được phép mở mục này.'
      : 'Hồ sơ được yêu cầu không tồn tại hoặc nằm ngoài phạm vi quản lý.';
  } else if (recordCount > 0) {
    subtitle = `Đã hiển thị ${recordCount} hồ sơ thuộc phạm vi được phân quyền`;
  } else {
    subtitle = `Đã mở trang tra cứu (${formatScopeLabel(row.scope).toLowerCase()})`;
  }

  if (filterItems.length > 0) {
    subtitle += ` · Lọc theo: ${filterItems.slice(0, 3).join(', ')}`;
  }

  return { title: baseTitle, subtitle, filterItems };
};

/**
 * [P3-7] Tóm tắt chi tiết thay đổi phân công giáo viên lớp học: ghi rõ lớp nào, GVCN từ ai sang ai, GV phụ từ ai sang ai.
 * @param {object} before
 * @param {object} after
 * @returns {string}
 */
const summarizeClassroomStaffAssignment = (before = {}, after = {}) => {
  const className = after?.name || before?.name || after?.code || before?.code || '';
  const extractTeam = (doc) => {
    const list = Array.isArray(doc?.teachers) ? doc.teachers : [];
    const homeroom = list.find((t) => t?.role === 'homeroom')?.teacherName || 'Chưa phân công';
    const supports = list
      .filter((t) => t?.role === 'support' && t?.teacherName)
      .map((t) => t.teacherName);
    return {
      homeroom,
      supportText: supports.length > 0 ? supports.join(', ') : 'Không có'
    };
  };
  const prev = extractTeam(before);
  const next = extractTeam(after);
  const segments = [];
  if (prev.homeroom !== next.homeroom || prev.supportText === next.supportText) {
    segments.push(`GV chủ nhiệm: ${prev.homeroom} → ${next.homeroom}`);
  }
  if (prev.supportText !== next.supportText) {
    segments.push(`GV phụ lớp: ${prev.supportText} → ${next.supportText}`);
  }
  return `${className ? `Lớp ${className} — ` : ''}${segments.join(' · ')}`.trim();
};

const describeChangeAction = (row, rawChangedFieldNames = []) => {
  const baseTitle = ACTION_TITLES[row.action] || row.targetLabel || `Cập nhật dữ liệu ${formatCategoryLabel(row.category)}`;
  const assignedClassName =
    row.action === 'CLASSROOM_STAFF_ASSIGNED'
      ? (row.after?.name || row.before?.name || '')
      : '';
  const title = assignedClassName
    ? `Phân công giáo viên phụ trách lớp ${assignedClassName}`
    : baseTitle;
  const translatedFields = rawChangedFieldNames
    .slice(0, 4)
    .map((f) => formatFieldLabel(f));

  const parts = [];
  if (row.reason) {
    parts.push(row.reason.startsWith('Lớp ') ? row.reason : `Ghi chú: ${row.reason}`);
  } else if (row.action === 'CLASSROOM_STAFF_ASSIGNED' && (row.before || row.after)) {
    parts.push(summarizeClassroomStaffAssignment(row.before || {}, row.after || {}));
  }
  if (translatedFields.length > 0) {
    const extraCount = rawChangedFieldNames.length > 4 ? ` (+${rawChangedFieldNames.length - 4} mục khác)` : '';
    parts.push(`Nội dung tác động: ${translatedFields.join(', ')}${extraCount}`);
  }
  if (!parts.length) {
    parts.push(`Đã ghi nhận thành công vào phân hệ ${formatCategoryLabel(row.category)}`);
  }

  return {
    title,
    subtitle: parts.join(' · '),
    filterItems: []
  };
};

/**
 * Làm giàu bản ghi nhật ký bằng các trường ngôn ngữ tự nhiên tiếng Việt.
 */
const enrichAuditNaturalLanguage = (row, isDetail = false) => {
  const actorRoleLabel = formatRoleLabel(row.actorRole);
  const categoryLabel = formatCategoryLabel(row.category);
  const operationLabel = formatOperationLabel(row.operation);
  const scopeLabel = formatScopeLabel(row.scope);
  const resultLabel = formatResultLabel(row.result);

  const rawFieldNames = Array.isArray(row.changes)
    ? row.changes.map((item) => (typeof item === 'string' ? item : item.field)).filter(Boolean)
    : [];

  const natural = row.source === 'access'
    ? describeAccessAction(row)
    : describeChangeAction(row, rawFieldNames);

  const naturalSentence = `${row.actorName || 'Người dùng'} (${actorRoleLabel}) đã thực hiện: ${natural.title}.`;

  const formattedChanges = isDetail && Array.isArray(row.changes)
    ? row.changes.map((item) => ({
      field: item.field,
      fieldLabel: formatFieldLabel(item.field),
      before: item.before,
      after: item.after,
      beforeText: formatAuditFieldValue(item.before),
      afterText: formatAuditFieldValue(item.after)
    }))
    : undefined;

  return {
    actorRoleLabel,
    categoryLabel,
    operationLabel,
    scopeLabel,
    resultLabel,
    naturalTitle: natural.title,
    naturalSubtitle: natural.subtitle,
    naturalSentence,
    filterSummary: natural.filterItems,
    ...(formattedChanges ? { formattedChanges } : {})
  };
};

module.exports = {
  ROLE_LABELS,
  CATEGORY_LABELS,
  OPERATION_LABELS,
  formatRoleLabel,
  formatCategoryLabel,
  formatOperationLabel,
  formatFieldLabel,
  formatAuditFieldValue,
  summarizeClassroomStaffAssignment,
  enrichAuditNaturalLanguage
};

