import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getHrAudit, getHrAuditEntry, getHrAuditOptions } from '../api/hr';
import Icon from './Icon';
import ActorAutocompleteFilter from './audit/ActorAutocompleteFilter';
import DatePickerInput from './ui/DatePickerInput';
import { getVietnamToday } from '../utils/dateHelpers';
import {
  OPERATION_META,
  ROLE_BADGE_TONES,
  formatNaturalValueFallback,
  getCategoryLabelVi,
  getNaturalSubtitle,
  getNaturalTitle,
  getResultLabelVi,
  getRoleLabelVi,
  getScopeLabelVi
} from '../utils/auditDisplayHelpers';
import './HrAuditJournalPanel.css';

const PAGE_SIZE = 15;

/**
 * Bảng từ điển Việt hóa 100% mã vai trò, mã hành động nhạy cảm, tên trường kỹ thuật & giá trị trạng thái
 * nhằm đảm bảo không bao giờ để lọt chuỗi tiếng Anh thô (VD: VIEW_SENSITIVE_HR_FIELD, UNMASK_CCCD, bankAccount, idNumber...)
 * ra bảng Nhật ký hoạt động hoặc hộp thoại Chi tiết.
 */
const AUDIT_ROLE_VI_MAP = {
  super_admin: 'Quản trị Hệ thống',
  superadmin: 'Quản trị Hệ thống',
  system_admin: 'Quản trị Hệ thống',
  admin: 'Quản trị trường',
  school_admin: 'Quản trị trường',
  principal: 'Hiệu trưởng',
  vice_principal: 'Phó Hiệu trưởng',
  general_supervisor: 'Quản lý chuyên môn',
  head_teacher: 'Quản lý chuyên môn',
  youth_leader: 'Quản lý chuyên môn',
  hr: 'Nhân sự (HR)',
  hr_manager: 'Trưởng bộ phận Nhân sự (HR)',
  office_admin: 'Hành chính – Văn thư',
  accountant: 'Kế toán',
  chief_accountant: 'Kế toán trưởng',
  teacher: 'Giáo viên',
  assistant_teacher: 'Giáo viên phụ lớp / Bảo mẫu',
  chef: 'Nhân viên Bếp',
  head_chef: 'Bếp trưởng',
  sous_chef: 'Phó bếp',
  prep_cook: 'Nhân viên sơ chế / Nấu ăn',
  kitchen_helper: 'Phụ bếp / Cấp dưỡng',
  storekeeper: 'Thủ kho thực phẩm',
  dietitian: 'Nhân viên dinh dưỡng',
  cleaner: 'Tạp vụ / Vệ sinh',
  guard: 'Bảo vệ & An ninh',
  security: 'Bảo vệ & An ninh',
  nurse: 'Nhân viên Y tế',
  maintenance: 'Kỹ thuật / Bảo trì',
  driver: 'Tài xế đưa đón',
  parent: 'Phụ huynh',
  system: 'Hệ thống tự động'
};

const AUDIT_CATEGORY_VI_MAP = {
  hr: 'Hồ sơ Nhân sự',
  employees: 'Hồ sơ Nhân sự',
  employee: 'Hồ sơ Nhân sự',
  sensitive_hr: 'Bảo mật dữ liệu nhân sự nhạy cảm',
  privacy: 'Bảo mật dữ liệu nhạy cảm',
  payroll: 'Bảng lương & Phụ cấp',
  salary: 'Bảng lương & Phụ cấp',
  timekeeping: 'Chấm công nhân sự',
  attendance: 'Chấm công & Điểm danh',
  devices: 'Thiết bị chấm công',
  leave: 'Nghỉ phép nhân sự',
  staffing: 'Phân công công việc',
  users: 'Tài khoản & Phân quyền',
  accounts: 'Tài khoản & Bàn giao',
  auth: 'Đăng nhập & Bảo mật',
  security: 'An ninh & Phân quyền',
  permissions: 'Phân quyền truy cập',
  students: 'Hồ sơ Học sinh',
  classrooms: 'Lớp học',
  finance: 'Tài chính – Học phí',
  nutrition: 'Bếp ăn & Dinh dưỡng',
  kitchen: 'Bếp ăn bán trú',
  notifications: 'Thông báo nội bộ',
  internal: 'Truyền thông nội bộ',
  system: 'Hệ thống nhà trường',
  audit: 'Nhật ký kiểm toán'
};

const AUDIT_ACTION_VI_MAP = {
  VIEW_SENSITIVE_HR_FIELD: 'Mở xem trường thông tin nhân sự nhạy cảm',
  VIEW_SENSITIVE_HR_DATA: 'Mở xem dữ liệu nhân sự nhạy cảm',
  VIEW_SENSITIVE_HR_TABLE: 'Mở hiển thị thông tin nhạy cảm trên bảng nhân sự',
  VIEW_SENSITIVE_HR_ROW: 'Mở xem nhanh thông tin nhạy cảm của một nhân sự',
  LOG_SENSITIVE_HR_ACCESS: 'Ghi nhận lượt mở xem thông tin nhân sự nhạy cảm',
  SENSITIVE_HR_ACCESS: 'Truy cập thông tin nhân sự nhạy cảm',
  REVEAL_SENSITIVE_HR_FIELD: 'Mở che bảo mật (***) thông tin nhân sự nhạy cảm',
  REVEAL_SENSITIVE_FIELD: 'Mở che bảo mật (***) trường dữ liệu nhạy cảm',
  UNMASK_CCCD: 'Mở xem số Căn cước công dân (CCCD/CMND)',
  UNMASK_ID_CARD: 'Mở xem số Căn cước công dân (CCCD/CMND)',
  UNMASK_ID_NUMBER: 'Mở xem số định danh / CCCD nhân sự',
  UNMASK_PHONE: 'Mở xem số điện thoại nhân sự',
  UNMASK_EMAIL: 'Mở xem địa chỉ Email nhân sự',
  UNMASK_SALARY: 'Mở xem mức lương và phụ cấp nhân sự',
  UNMASK_BANK_ACCOUNT: 'Mở xem tài khoản ngân hàng nhận lương',
  UNMASK_TAX_CODE: 'Mở xem mã số thuế cá nhân',
  UNMASK_BHXH: 'Mở xem mã số Bảo hiểm xã hội',
  UNMASK_SENSITIVE_DATA: 'Mở xem thông tin bảo mật được che (***)',
  UNMASK_SENSITIVE_FIELD: 'Mở xem trường dữ liệu nhạy cảm',
  CREATE_EMPLOYEE: 'Tạo mới hồ sơ nhân sự',
  UPDATE_EMPLOYEE: 'Cập nhật hồ sơ nhân sự',
  DELETE_EMPLOYEE: 'Xóa / Lưu trữ hồ sơ nhân sự',
  RESIGN_EMPLOYEE: 'Chuyển trạng thái nhân sự nghỉ việc',
  MERGE_DUPLICATE_EMPLOYEES: 'Hợp nhất các hồ sơ nhân sự trùng lặp',
  SYNC_STAFF_ACCOUNTS: 'Đồng bộ tài khoản nội bộ sang hồ sơ nhân sự',
  UPLOAD_EMPLOYEE_MEDIA: 'Tải lên tệp minh chứng / ảnh thẻ nhân sự',
  DELETE_EMPLOYEE_MEDIA: 'Xóa tệp minh chứng hồ sơ nhân sự',
  VIEW_EMPLOYEES: 'Tra cứu danh sách hồ sơ nhân sự',
  VIEW_EMPLOYEE_LIST: 'Tra cứu danh sách hồ sơ nhân sự',
  VIEW_EMPLOYEE_DETAIL: 'Xem chi tiết hồ sơ nhân sự',
  VIEW_EMPLOYEE_HISTORY: 'Xem lịch sử thay đổi hồ sơ nhân sự',
  EXPORT_EMPLOYEES: 'Xuất tệp báo cáo danh sách nhân sự',
  EXPORT_HR_REPORT: 'Xuất báo cáo nhân sự',
  EXPORT_PAYROLL: 'Xuất tệp bảng lương nhân sự',
  EXPORT_TIMEKEEPING: 'Xuất tệp báo cáo chấm công',
  CREATE_USER: 'Tạo tài khoản đăng nhập mới',
  UPDATE_USER: 'Cập nhật thông tin tài khoản',
  DELETE_USER: 'Xóa tài khoản người dùng',
  LOCK_USER: 'Khóa tài khoản đăng nhập',
  UNLOCK_USER: 'Mở khóa tài khoản đăng nhập',
  RESET_PASSWORD: 'Đặt lại mật khẩu tài khoản',
  CHANGE_PASSWORD: 'Đổi mật khẩu đăng nhập',
  CHANGE_ROLE: 'Thay đổi vai trò phân quyền tài khoản',
  REISSUE_HANDOVER_PASSWORD: 'Cấp lại mật khẩu phiếu bàn giao tài khoản',
  MARK_HANDOVER_DELIVERED: 'Xác nhận đã bàn giao phiếu tài khoản',
  VIEW_HANDOVER_SLIPS: 'Tra cứu sổ phiếu bàn giao tài khoản',
  APPROVE_CORRECTION: 'Phê duyệt đơn chấm công bù',
  REJECT_CORRECTION: 'Từ chối đơn chấm công bù',
  CREATE_CORRECTION: 'Gửi đơn giải trình chấm công bù',
  RECALCULATE_ATTENDANCE: 'Tính lại dữ liệu chấm công trong ngày',
  APPROVE_LEAVE: 'Phê duyệt đơn xin nghỉ phép',
  REJECT_LEAVE: 'Từ chối đơn xin nghỉ phép',
  CREATE_LEAVE: 'Tạo đơn xin nghỉ phép',
  CANCEL_LEAVE: 'Hủy đơn xin nghỉ phép',
  UPDATE_STAFFING: 'Cập nhật phân công trực / đứng lớp',
  ASSIGN_STAFFING: 'Phân công công việc nhân sự',
  ACCESS_DENIED: 'Chặn truy cập vượt quyền phân công',
  PERMISSION_DENIED: 'Từ chối thao tác do không đủ thẩm quyền',
  FORBIDDEN: 'Chặn truy cập vượt phạm vi quyền hạn',
  BLOCKED_ACCESS: 'Hệ thống chặn truy cập trái phép',
  UNAUTHORIZED: 'Chưa xác thực phiên đăng nhập',
  LOGIN_SUCCESS: 'Đăng nhập hệ thống thành công',
  LOGIN_FAILED: 'Đăng nhập không thành công',
  LOGOUT: 'Đăng xuất khỏi hệ thống'
};

const AUDIT_FIELD_VI_MAP = {
  idCard: 'Số CCCD / CMND',
  idNumber: 'Số CCCD / Mã định danh',
  citizenId: 'Số Căn cước công dân',
  nationalId: 'Số định danh cá nhân',
  cccd: 'Số CCCD',
  cmnd: 'Số CMND',
  idCardIssueDate: 'Ngày cấp CCCD',
  idCardIssuePlace: 'Nơi cấp CCCD',
  bankAccount: 'Tài khoản ngân hàng nhận lương',
  'salaryConfig.bankAccount': 'Tài khoản ngân hàng nhận lương',
  bankName: 'Ngân hàng chi trả lương',
  'bankAccount.bankName': 'Ngân hàng chi trả lương',
  'salaryConfig.bankAccount.bankName': 'Ngân hàng chi trả lương',
  accountNumber: 'Số tài khoản ngân hàng',
  bankAccountNumber: 'Số tài khoản ngân hàng',
  'bankAccount.accountNumber': 'Số tài khoản ngân hàng',
  'salaryConfig.bankAccount.accountNumber': 'Số tài khoản ngân hàng',
  accountHolder: 'Chủ tài khoản ngân hàng',
  bankAccountHolder: 'Chủ tài khoản ngân hàng',
  'bankAccount.accountHolder': 'Chủ tài khoản ngân hàng',
  'salaryConfig.bankAccount.accountHolder': 'Chủ tài khoản ngân hàng',
  baseSalary: 'Lương cơ bản',
  salary: 'Mức lương',
  'salaryConfig.baseSalary': 'Lương cơ bản',
  positionAllowance: 'Phụ cấp chức vụ',
  'salaryConfig.positionAllowance': 'Phụ cấp chức vụ',
  lunchAllowance: 'Phụ cấp ăn trưa',
  'salaryConfig.lunchAllowance': 'Phụ cấp ăn trưa',
  standardWorkDays: 'Số ngày công chuẩn',
  'salaryConfig.standardWorkDays': 'Số ngày công chuẩn',
  lowMonthlySalaryConfirmed: 'Xác nhận lương tháng thấp',
  'salaryConfig.lowMonthlySalaryConfirmed': 'Xác nhận lương tháng thấp',
  salaryConfig: 'Cấu hình lương & ngân hàng',
  socialInsuranceNumber: 'Mã số BHXH',
  insuranceNumber: 'Mã số bảo hiểm',
  bhxh: 'Mã số BHXH',
  taxCode: 'Mã số thuế TNCN',
  personalTaxCode: 'Mã số thuế TNCN',
  mst: 'Mã số thuế',
  phone: 'Số điện thoại',
  phoneNumber: 'Số điện thoại',
  mobile: 'Số điện thoại',
  email: 'Địa chỉ Email',
  address: 'Địa chỉ nơi ở',
  hometown: 'Quê quán',
  ethnicity: 'Dân tộc',
  birthDate: 'Ngày sinh',
  dateOfBirth: 'Ngày sinh',
  dob: 'Ngày sinh',
  gender: 'Giới tính',
  fullName: 'Họ và tên',
  employeeName: 'Họ tên nhân sự',
  employeeCode: 'Mã nhân viên',
  employeeId: 'Mã hồ sơ nhân sự',
  staffCode: 'Mã nhân viên',
  campus: 'Phân hiệu / Cơ sở công tác',
  campusId: 'Phân hiệu / Cơ sở công tác',
  campusName: 'Tên phân hiệu',
  departmentCode: 'Mã Tổ / Bộ phận',
  departmentName: 'Tên Tổ / Bộ phận',
  departmentId: 'Tổ / Bộ phận',
  department: 'Tổ / Bộ phận',
  position: 'Chức danh / Vị trí',
  payrollRole: 'Nhóm tính lương',
  accountRole: 'Vai trò tài khoản',
  actorRole: 'Vai trò người thực hiện',
  role: 'Vai trò hệ thống',
  status: 'Trạng thái làm việc',
  userId: 'Tài khoản liên kết',
  username: 'Tên đăng nhập',
  password: 'Mật khẩu',
  passwordHash: 'Mật khẩu mã hóa',
  initialPassword: 'Mật khẩu bàn giao khởi tạo',
  contractType: 'Loại hợp đồng lao động',
  contractNumber: 'Số hợp đồng',
  contractSignedDate: 'Ngày ký hợp đồng',
  contractStartDate: 'Ngày hiệu lực hợp đồng',
  startDate: 'Ngày vào làm',
  endDate: 'Ngày kết thúc / hết hạn',
  qualification: 'Trình độ chuyên môn & Bằng cấp',
  'qualification.degree': 'Trình độ / Bằng cấp',
  degree: 'Trình độ / Bằng cấp',
  'qualification.major': 'Chuyên ngành đào tạo',
  major: 'Chuyên ngành đào tạo',
  'qualification.institution': 'Đơn vị đào tạo',
  institution: 'Đơn vị đào tạo',
  'qualification.graduationYear': 'Năm tốt nghiệp',
  graduationYear: 'Năm tốt nghiệp',
  'qualification.pedagogicalCert': 'Chứng chỉ nghiệp vụ',
  pedagogicalCert: 'Chứng chỉ nghiệp vụ',
  'qualification.certificatesNote': 'Ghi chú văn bằng chứng chỉ',
  certificatesNote: 'Ghi chú văn bằng chứng chỉ',
  healthCheck: 'Khám sức khỏe định kỳ',
  'healthCheck.status': 'Tình trạng sức khỏe',
  healthStatus: 'Tình trạng sức khỏe',
  'healthCheck.lastCheckDate': 'Ngày khám sức khỏe gần nhất',
  lastCheckDate: 'Ngày khám gần nhất',
  'healthCheck.expiryDate': 'Hạn khám sức khỏe lại',
  expiryDate: 'Ngày hết hạn',
  'healthCheck.facility': 'Cơ sở y tế khám',
  facility: 'Cơ sở y tế khám',
  familyInfo: 'Thông tin gia đình & Liên hệ khẩn cấp',
  'familyInfo.maritalStatus': 'Tình trạng hôn nhân',
  maritalStatus: 'Tình trạng hôn nhân',
  'familyInfo.spouseName': 'Họ tên vợ / chồng',
  spouseName: 'Họ tên vợ / chồng',
  'familyInfo.spousePhone': 'SĐT vợ / chồng',
  spousePhone: 'SĐT vợ / chồng',
  'familyInfo.childrenCount': 'Số con / Người phụ thuộc',
  childrenCount: 'Số con / Người phụ thuộc',
  'familyInfo.emergencyContactName': 'Người liên hệ khẩn cấp',
  emergencyContactName: 'Người liên hệ khẩn cấp',
  'familyInfo.emergencyContactRelation': 'Quan hệ liên hệ khẩn cấp',
  emergencyContactRelation: 'Quan hệ liên hệ khẩn cấp',
  'familyInfo.emergencyContactPhone': 'SĐT liên hệ khẩn cấp',
  emergencyContactPhone: 'SĐT liên hệ khẩn cấp',
  'familyInfo.familyNote': 'Ghi chú gia đình',
  familyNote: 'Ghi chú gia đình',
  avatarUrl: 'Ảnh thẻ nhân sự',
  mediaAttachments: 'Tệp minh chứng đính kèm',
  mediaAdded: 'Đính kèm tệp minh chứng mới',
  mediaRemoved: 'Xóa tệp minh chứng',
  notes: 'Ghi chú hồ sơ',
  reason: 'Lý do thực hiện',
  promotionNote: 'Ghi chú quyết định bổ nhiệm',
  releaseClassroomAssignments: 'Gỡ phân công đứng lớp cũ',
  teachers: 'Đội ngũ giáo viên đứng lớp',
  homeroomTeacherId: 'Giáo viên chủ nhiệm',
  homeroomTeacherName: 'Giáo viên chủ nhiệm',
  supportTeacherIds: 'Giáo viên phụ lớp',
  supportTeacherNames: 'Giáo viên phụ lớp',
  scope: 'Phạm vi dữ liệu mở xem',
  field: 'Trường thông tin',
  fields: 'Danh sách trường thông tin',
  sensitiveField: 'Trường thông tin nhạy cảm',
  sensitiveFields: 'Các trường thông tin nhạy cảm',
  targetType: 'Loại hồ sơ tác động',
  targetId: 'Mã định danh hồ sơ',
  ipAddress: 'Địa chỉ mạng (IP)',
  userAgent: 'Trình duyệt / Thiết bị'
};

const AUDIT_VALUE_VI_MAP = {
  true: 'Có',
  false: 'Không',
  null: 'Chưa thiết lập',
  undefined: 'Chưa thiết lập',
  none: 'Không có',
  male: 'Nam',
  female: 'Nữ',
  other: 'Khác',
  single: 'Độc thân',
  married: 'Đã kết hôn',
  active: 'Đang làm việc / Hoạt động',
  inactive: 'Ngừng hoạt động',
  locked: 'Đã khóa',
  suspended: 'Tạm khóa',
  on_leave: 'Đang nghỉ phép',
  resigned: 'Đã nghỉ việc',
  probation: 'Thử việc',
  fixed_1_year: 'Xác định thời hạn 1 năm',
  fixed_3_year: 'Xác định thời hạn 3 năm',
  indefinite: 'Không xác định thời hạn',
  row: 'Một dòng hồ sơ nhân sự',
  table: 'Toàn bộ bảng danh sách nhân sự',
  detail: 'Chi tiết hồ sơ nhân sự',
  modal: 'Cửa sổ chi tiết hồ sơ',
  all: 'Toàn trường',
  school: 'Toàn trường',
  tenant: 'Toàn trường',
  campus: 'Theo phân hiệu',
  self: 'Hồ sơ cá nhân',
  own: 'Hồ sơ cá nhân',
  success: 'Thành công',
  ok: 'Thành công',
  allowed: 'Được phép thực hiện',
  blocked: 'Đã chặn (Vượt quyền)',
  denied: 'Từ chối quyền truy cập',
  forbidden: 'Không đủ thẩm quyền',
  failed: 'Không thành công',
  error: 'Lỗi xử lý',
  pending: 'Chờ phê duyệt',
  approved: 'Đã phê duyệt',
  rejected: 'Đã từ chối',
  change: 'Thay đổi & cập nhật dữ liệu',
  read: 'Tra cứu & xem dữ liệu',
  export: 'Xuất tệp báo cáo',
  BOARD_OF_DIRECTORS: 'Ban Giám hiệu',
  NURSERY_BLOCK: 'Tổ Nhà trẻ',
  KINDERGARTEN_BLOCK: 'Tổ Mẫu giáo',
  SUBJECT_COORDINATION: 'Tổ Chuyên môn & Sự kiện',
  FINANCE_ACCOUNTING: 'Tổ Tài chính – Kế toán',
  HR_ADMINISTRATION: 'Tổ Nhân sự – Hành chính',
  BOARDING_KITCHEN: 'Tổ Bếp ăn Bán trú',
  HEALTH_MEDICAL: 'Tổ Y tế',
  SECURITY_OPERATIONS: 'Tổ An ninh & Vận hành',
  Employee: 'Hồ sơ nhân sự',
  employee: 'Hồ sơ nhân sự',
  User: 'Tài khoản hệ thống',
  user: 'Tài khoản hệ thống',
  EmployeeHistory: 'Lịch sử thay đổi hồ sơ nhân sự',
  HrAuditLog: 'Nhật ký kiểm toán nhân sự',
  AuditLog: 'Nhật ký hoạt động hệ thống',
  SecurityLog: 'Nhật ký bảo mật phân quyền',
  LeaveRequest: 'Đơn xin nghỉ phép',
  Attendance: 'Bảng chấm công',
  TimekeepingCorrection: 'Đơn chấm công bù',
  Payroll: 'Bảng lương nhân sự',
  Department: 'Tổ / Bộ phận',
  hr_audit: 'Nhật ký kiểm toán Nhân sự',
  employee_history: 'Lịch sử biến động hồ sơ',
  system_audit: 'Nhật ký Hệ thống',
  security_audit: 'Nhật ký Bảo mật',
  access_log: 'Nhật ký Truy cập',
  sensitive_access: 'Nhật ký mở xem dữ liệu nhạy cảm'
};

/**
 * Định dạng thời gian chuẩn Việt Nam `HH:mm dd/mm/yyyy` (GMT+7, luôn đủ 2 chữ số giờ/phút/ngày/tháng).
 */
const formatAuditDateTimeVi = (rawDate) => {
  if (!rawDate) {
    return { timeStr: '—', dateStr: '—', fullDateTimeStr: '—', relativeStr: '' };
  }
  const d = new Date(rawDate);
  if (Number.isNaN(d.getTime())) {
    return { timeStr: '—', dateStr: '—', fullDateTimeStr: '—', relativeStr: '' };
  }
  const parts = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour12: false
  }).formatToParts(d);
  const pick = (type) => parts.find((p) => p.type === type)?.value || '';
  const hh = pick('hour').padStart(2, '0');
  const mm = pick('minute').padStart(2, '0');
  const dd = pick('day').padStart(2, '0');
  const mo = pick('month').padStart(2, '0');
  const yyyy = pick('year');
  const timeStr = `${hh}:${mm}`;
  const dateStr = `${dd}/${mo}/${yyyy}`;
  const fullDateTimeStr = `${timeStr} ${dateStr}`;

  const diffMs = Date.now() - d.getTime();
  let relativeStr = '';
  if (diffMs >= 0) {
    const mins = Math.floor(diffMs / 60000);
    const hours = Math.floor(diffMs / 3600000);
    const days = Math.floor(diffMs / 86400000);
    if (mins < 1) relativeStr = 'Vừa xong';
    else if (mins < 60) relativeStr = `${mins} phút trước`;
    else if (hours < 24) relativeStr = `${hours} giờ trước`;
    else if (days === 1) relativeStr = 'Hôm qua';
    else if (days < 30) relativeStr = `${days} ngày trước`;
  }

  return { timeStr, dateStr, fullDateTimeStr, relativeStr };
};

const ACTION_CODE_REGEX = /\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\b/g;
const ISO_DATETIME_REGEX = /\b(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?Z?)?\b/g;
const ISO_DATE_ONLY_REGEX = /\b(\d{4})-(\d{2})-(\d{2})\b/g;

const SORTED_FIELD_TOKENS = Object.entries(AUDIT_FIELD_VI_MAP)
  .filter(([key]) => /^[a-zA-Z][a-zA-Z0-9.]+$/.test(key) && key.length >= 4)
  .sort((a, b) => b[0].length - a[0].length);

const humanizeUnknownActionCodeVi = (code = '') => {
  if (AUDIT_ACTION_VI_MAP[code]) return AUDIT_ACTION_VI_MAP[code];
  if (AUDIT_VALUE_VI_MAP[code]) return AUDIT_VALUE_VI_MAP[code];
  const upper = String(code).toUpperCase();
  if (upper.startsWith('UNMASK_')) {
    const tail = upper.replace('UNMASK_', '').toLowerCase();
    const mappedField =
      AUDIT_FIELD_VI_MAP[tail] ||
      (tail.includes('cccd') || tail.includes('id') ? 'Số CCCD / CMND' : tail.includes('bank') ? 'Tài khoản ngân hàng' : 'thông tin bảo mật');
    return `Mở xem ${mappedField}`;
  }
  if (upper.startsWith('VIEW_SENSITIVE_')) return 'Mở xem thông tin nhân sự nhạy cảm';
  if (upper.startsWith('VIEW_')) return 'Tra cứu dữ liệu hệ thống';
  if (upper.startsWith('CREATE_')) return 'Tạo mới dữ liệu';
  if (upper.startsWith('UPDATE_')) return 'Cập nhật thông tin hồ sơ';
  if (upper.startsWith('DELETE_')) return 'Xóa bản ghi dữ liệu';
  if (upper.startsWith('EXPORT_')) return 'Xuất tệp báo cáo';
  if (upper.startsWith('APPROVE_')) return 'Phê duyệt yêu cầu nghiệp vụ';
  if (upper.startsWith('REJECT_')) return 'Từ chối yêu cầu nghiệp vụ';
  return code;
};

/**
 * Làm sạch và Việt hóa toàn diện một chuỗi hiển thị trên bảng Nhật ký / Modal chi tiết,
 * thay thế triệt để mã hành động UPPER_SNAKE_CASE, tên trường camelCase, mã vai trò & ngày ISO.
 */
const vietnamizeAuditText = (rawText) => {
  if (rawText === null || rawText === undefined) return '—';
  const trimmed = String(rawText).trim();
  if (!trimmed) return '—';

  if (AUDIT_ACTION_VI_MAP[trimmed]) return AUDIT_ACTION_VI_MAP[trimmed];
  if (AUDIT_FIELD_VI_MAP[trimmed]) return AUDIT_FIELD_VI_MAP[trimmed];
  if (AUDIT_ROLE_VI_MAP[trimmed]) return AUDIT_ROLE_VI_MAP[trimmed];
  if (AUDIT_CATEGORY_VI_MAP[trimmed]) return AUDIT_CATEGORY_VI_MAP[trimmed];
  if (AUDIT_VALUE_VI_MAP[trimmed]) return AUDIT_VALUE_VI_MAP[trimmed];

  let out = trimmed;

  // 1. Đổi dấu thời gian ISO lồng trong chuỗi sang HH:mm dd/mm/yyyy hoặc dd/mm/yyyy
  out = out.replace(ISO_DATETIME_REGEX, (full) => {
    const parsed = formatAuditDateTimeVi(full);
    return parsed.fullDateTimeStr !== '—' ? parsed.fullDateTimeStr : full;
  });
  out = out.replace(ISO_DATE_ONLY_REGEX, '$3/$2/$1');

  // 2. Đổi các cặp key: value kỹ thuật phổ biến trong filterSummary / subtitle
  out = out
    .replace(/\bscope\s*[:=]\s*row\b/gi, 'Phạm vi: Một dòng nhân sự')
    .replace(/\bscope\s*[:=]\s*table\b/gi, 'Phạm vi: Toàn bộ bảng nhân sự')
    .replace(/\bscope\s*[:=]\s*detail\b/gi, 'Phạm vi: Hồ sơ chi tiết')
    .replace(/\b(?:sensitiveFields?|fields?)\s*[:=]\s*/gi, 'Trường thông tin: ')
    .replace(/\bactorRole\s*[:=]\s*/gi, 'Vai trò: ')
    .replace(/\btargetType\s*[:=]\s*/gi, 'Đối tượng: ')
    .replace(/\boperation\s*[:=]\s*/gi, 'Nhóm thao tác: ')
    .replace(/\bcategory\s*[:=]\s*/gi, 'Phân hệ: ')
    .replace(/\bstatus\s*[:=]\s*/gi, 'Trạng thái: ');

  // 3. Đổi mọi mã hành động / hằng số UPPER_SNAKE_CASE (VD: VIEW_SENSITIVE_HR_FIELD, UNMASK_CCCD...)
  out = out.replace(ACTION_CODE_REGEX, (match) => humanizeUnknownActionCodeVi(match));

  // 4. Đổi các tên trường nhạy cảm camelCase (VD: bankAccount, idNumber, idCard, baseSalary...)
  for (const [fieldKey, labelVi] of SORTED_FIELD_TOKENS) {
    if (out.includes(fieldKey)) {
      const escaped = fieldKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(`(?<![@/\\w-])${escaped}(?![\\w-])`, 'g'), labelVi);
    }
  }

  // 5. Đổi mã vai trò tiếng Anh đứng độc lập sau dấu hai chấm / ngoặc
  out = out.replace(
    /(Vai trò:\s*|role:\s*|\()(\b(?:super_admin|school_admin|vice_principal|general_supervisor|chief_accountant|head_chef|kitchen_helper|assistant_teacher|admin|principal|teacher|accountant|chef|guard|hr|nurse|parent)\b)/gi,
    (_, prefix, roleCode) => {
      const cleanPrefix = /^role:/i.test(prefix) ? 'Vai trò: ' : prefix;
      return `${cleanPrefix}${AUDIT_ROLE_VI_MAP[roleCode.toLowerCase()] || roleCode}`;
    }
  );

  return out;
};

const resolveRoleLabelVi = (roleCode, fallbackLabel) => {
  const codeKey = String(roleCode || '').trim().toLowerCase();
  if (AUDIT_ROLE_VI_MAP[codeKey]) return AUDIT_ROLE_VI_MAP[codeKey];
  const fbKey = String(fallbackLabel || '').trim().toLowerCase();
  if (AUDIT_ROLE_VI_MAP[fbKey]) return AUDIT_ROLE_VI_MAP[fbKey];
  const helperVal = getRoleLabelVi(roleCode, fallbackLabel);
  const helperKey = String(helperVal || '').trim().toLowerCase();
  if (AUDIT_ROLE_VI_MAP[helperKey]) return AUDIT_ROLE_VI_MAP[helperKey];
  return vietnamizeAuditText(helperVal || fallbackLabel || roleCode || 'Nhân sự trường');
};

const resolveCategoryLabelVi = (catCode, fallbackLabel, categoryOptions = []) => {
  const codeKey = String(catCode || '').trim().toLowerCase();
  if (AUDIT_CATEGORY_VI_MAP[codeKey]) return AUDIT_CATEGORY_VI_MAP[codeKey];
  const helperVal = getCategoryLabelVi(catCode, fallbackLabel, categoryOptions);
  const helperKey = String(helperVal || '').trim().toLowerCase();
  if (AUDIT_CATEGORY_VI_MAP[helperKey]) return AUDIT_CATEGORY_VI_MAP[helperKey];
  return vietnamizeAuditText(helperVal || fallbackLabel || catCode || 'Hệ thống nhà trường');
};

const resolveFieldLabelVi = (fieldKey, fieldLabel) => {
  const cleanKey = String(fieldKey || '').trim();
  if (AUDIT_FIELD_VI_MAP[cleanKey]) return AUDIT_FIELD_VI_MAP[cleanKey];
  const cleanLabel = String(fieldLabel || '').trim();
  if (cleanLabel && AUDIT_FIELD_VI_MAP[cleanLabel]) return AUDIT_FIELD_VI_MAP[cleanLabel];
  if (cleanLabel && cleanLabel !== cleanKey) return vietnamizeAuditText(cleanLabel);
  const lastSegment = cleanKey.includes('.') ? cleanKey.split('.').pop() : cleanKey;
  if (AUDIT_FIELD_VI_MAP[lastSegment]) return AUDIT_FIELD_VI_MAP[lastSegment];
  return vietnamizeAuditText(cleanLabel || cleanKey);
};

const resolveDiffValueVi = (formattedText, rawValue) => {
  if (formattedText !== null && formattedText !== undefined && String(formattedText).trim() !== '') {
    return vietnamizeAuditText(formattedText);
  }
  if (rawValue === null || rawValue === undefined || rawValue === '') return 'Chưa thiết lập';
  if (typeof rawValue === 'boolean') return rawValue ? 'Có' : 'Không';
  if (typeof rawValue === 'object') {
    if (Array.isArray(rawValue)) {
      return rawValue.length ? rawValue.map((v) => resolveDiffValueVi('', v)).join(', ') : 'Trống';
    }
    const entries = Object.entries(rawValue)
      .filter(([, v]) => v !== null && v !== undefined && v !== '')
      .map(([k, v]) => `${resolveFieldLabelVi(k, '')}: ${resolveDiffValueVi('', v)}`);
    return entries.length ? entries.join(' · ') : 'Chưa thiết lập';
  }
  const str = String(rawValue).trim();
  if (AUDIT_VALUE_VI_MAP[str]) return AUDIT_VALUE_VI_MAP[str];
  if (AUDIT_ROLE_VI_MAP[str.toLowerCase()]) return AUDIT_ROLE_VI_MAP[str.toLowerCase()];
  return vietnamizeAuditText(formatNaturalValueFallback(rawValue));
};

const shiftIsoDate = (baseIso, offsetDays) => {
  const date = new Date(`${baseIso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
};

const EMPTY_DRAFT = {
  search: '',
  actorRole: '',
  actorId: '',
  category: '',
  operation: '',
  fromDate: '',
  toDate: ''
};

export default function HrAuditJournalPanel() {
  const today = getVietnamToday();
  const [options, setOptions] = useState({
    categories: [],
    roles: [],
    actors: [],
    permissions: []
  });
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [query, setQuery] = useState({ page: 1, pageSize: PAGE_SIZE });
  const [data, setData] = useState({
    rows: [],
    total: 0,
    page: 1,
    pageSize: PAGE_SIZE,
    summary: { total: 0, change: 0, read: 0, export: 0, blocked: 0 }
  });
  const [loading, setLoading] = useState(true);
  const [loadingEntryKey, setLoadingEntryKey] = useState('');
  const [error, setError] = useState('');
  const [entry, setEntry] = useState(null);

  const dialogRef = useRef(null);
  const closeBtnRef = useRef(null);

  // 1. Tải danh mục bộ lọc (Nhóm nghiệp vụ, Vai trò, Nhân sự trong trường)
  useEffect(() => {
    let alive = true;
    getHrAuditOptions()
      .then((res) => {
        if (!alive) return;
        const payload = res.data?.data || {};
        setOptions({
          categories: payload.categories || [],
          roles: payload.roles || [],
          actors: payload.actors || [],
          permissions: payload.permissions || []
        });
      })
      .catch(() => {
        if (alive) setError('Không thể tải danh mục bộ lọc nhật ký.');
      });
    return () => {
      alive = false;
    };
  }, []);

  // 2. Tải danh sách Nhật ký hoạt động
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
    }, 0);

    getHrAudit(query, controller.signal)
      .then((res) => {
        const payload = res.data?.data || {};
        setData({
          rows: payload.rows || [],
          total: Number(payload.total) || 0,
          page: Number(payload.page) || query.page || 1,
          pageSize: Number(payload.pageSize) || PAGE_SIZE,
          summary: payload.summary || {
            total: Number(payload.total) || 0,
            change: 0,
            read: 0,
            export: 0,
            blocked: 0
          }
        });
        setError('');
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err.response?.data?.message || 'Không thể tải danh sách nhật ký hoạt động.');
        setLoading(false);
      });

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  // 3. Cô lập tương tác tuyệt đối khi Modal Chi tiết đang mở:
  // - Khóa cuộn html + body
  // - Đặt inert cho #root để vô hiệu hóa toàn bộ click/hover/tab bên ngoài modal
  // - Giữ tiêu điểm bàn phím (Focus Trap) gói gọn bên trong hộp thoại
  useEffect(() => {
    if (!entry) return undefined;

    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const appRoot = document.getElementById('root');
    const prevInert = appRoot ? appRoot.inert : false;
    const prevAriaHidden = appRoot ? appRoot.getAttribute('aria-hidden') : null;
    if (appRoot) {
      appRoot.inert = true;
      appRoot.setAttribute('aria-hidden', 'true');
    }

    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 10);

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setEntry(null);
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      if (appRoot) {
        appRoot.inert = prevInert;
        if (prevAriaHidden === null) appRoot.removeAttribute('aria-hidden');
        else appRoot.setAttribute('aria-hidden', prevAriaHidden);
      }
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [entry]);

  // Lọc danh sách nhân sự hiển thị trong ô chọn theo vai trò đang chọn
  const filteredActors = useMemo(() => {
    if (!draft.actorRole) return options.actors;
    return options.actors.filter((actor) => actor.role === draft.actorRole);
  }, [options.actors, draft.actorRole]);

  const applyInstantFilter = (patch) => {
    const nextDraft = { ...draft, ...patch };
    setDraft(nextDraft);
    const cleaned = Object.fromEntries(
      Object.entries(nextDraft).filter(([, val]) => String(val || '').trim() !== '')
    );
    setQuery({ ...cleaned, page: 1, pageSize: PAGE_SIZE });
  };

  const handleSubmitFilters = (event) => {
    event.preventDefault();
    applyInstantFilter({});
  };

  const handleResetFilters = () => {
    setDraft(EMPTY_DRAFT);
    setQuery({ page: 1, pageSize: PAGE_SIZE });
  };

  const applyQuickDateRange = (daysBack) => {
    const fromDate = daysBack === 0 ? today : shiftIsoDate(today, -daysBack);
    applyInstantFilter({ fromDate, toDate: today });
  };

  const openDetailModal = async (row) => {
    const rowKey = `${row.source}-${row._id}`;
    if (loadingEntryKey) return;
    setLoadingEntryKey(rowKey);
    try {
      const res = await getHrAuditEntry(row.source, row._id);
      setEntry(res.data?.data || row);
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể tải chi tiết bản ghi hoạt động.');
    } finally {
      setLoadingEntryKey('');
    }
  };

  const activeOp = query.operation || '';
  const summary = data.summary || { total: data.total, change: 0, read: 0, export: 0, blocked: 0 };
  const currentPage = Number(query.page) || 1;
  const totalPages = Math.max(1, Math.ceil((data.total || 0) / PAGE_SIZE));
  const startRow = data.rows.length ? (currentPage - 1) * PAGE_SIZE + 1 : 0;
  const endRow = data.rows.length ? Math.min(startRow + data.rows.length - 1, data.total) : 0;
  const hasActiveFilter = Object.values(draft).some((v) => String(v || '').trim() !== '');

  return (
    <div className="audit-journal">
      {/* 1. 4 Thẻ chỉ số nhanh — Nhấn vào để lọc ngay theo nhóm sự kiện */}
      <section className="audit-kpi-grid" aria-label="Tổng quan nhật ký hoạt động">
        <button
          type="button"
          className={`audit-kpi-card kpi-total ${activeOp === '' ? 'is-active' : ''}`}
          onClick={() => applyInstantFilter({ operation: '' })}
        >
          <div className="audit-kpi-meta">
            <span>Tổng hoạt động ghi nhận</span>
            <strong>{Number(summary?.total || 0).toLocaleString('vi-VN')}</strong>
            <small>Toàn bộ lịch sử trong kỳ đang chọn</small>
          </div>
          <div className="audit-kpi-icon">
            <Icon name="activity" size={22} />
          </div>
        </button>

        <button
          type="button"
          className={`audit-kpi-card kpi-change ${activeOp === 'change' ? 'is-active' : ''}`}
          onClick={() => applyInstantFilter({ operation: activeOp === 'change' ? '' : 'change' })}
        >
          <div className="audit-kpi-meta">
            <span>Thay đổi &amp; Cấp phát dữ liệu</span>
            <strong style={{ color: '#047857' }}>{Number(summary?.change || 0).toLocaleString('vi-VN')}</strong>
            <small>Tạo mới, sửa hồ sơ, đổi quyền, chốt lương</small>
          </div>
          <div className="audit-kpi-icon">
            <Icon name="edit" size={21} />
          </div>
        </button>

        <button
          type="button"
          className={`audit-kpi-card kpi-read ${activeOp === 'read' ? 'is-active' : ''}`}
          onClick={() => applyInstantFilter({ operation: activeOp === 'read' ? '' : 'read' })}
        >
          <div className="audit-kpi-meta">
            <span>Lượt tra cứu &amp; Xuất báo cáo</span>
            <strong style={{ color: '#1B6B32' }}>
              {(Number(summary?.read || 0) + Number(summary?.export || 0)).toLocaleString('vi-VN')}
            </strong>
            <small>
              {Number(summary?.export || 0) > 0
                ? `Trong đó có ${summary.export} lượt xuất tệp Excel`
                : 'Các lượt mở xem danh sách & hồ sơ'}
            </small>
          </div>
          <div className="audit-kpi-icon">
            <Icon name="eye" size={21} />
          </div>
        </button>

        <button
          type="button"
          className={`audit-kpi-card kpi-blocked ${Number(summary?.blocked || 0) > 0 ? 'has-alerts' : ''} ${
            activeOp === 'blocked' ? 'is-active' : ''
          }`}
          onClick={() => applyInstantFilter({ operation: activeOp === 'blocked' ? '' : 'blocked' })}
        >
          <div className="audit-kpi-meta">
            <span>Truy cập vượt quyền bị chặn</span>
            <strong style={{ color: Number(summary?.blocked || 0) > 0 ? '#b91c1c' : '#0f172a' }}>
              {Number(summary?.blocked || 0).toLocaleString('vi-VN')}
            </strong>
            <small>
              {summary.blocked > 0
                ? 'Nhấn để kiểm tra các lượt bị từ chối quyền'
                : 'An toàn — Không có truy cập trái phép'}
            </small>
          </div>
          <div className="audit-kpi-icon">
            <Icon name={summary.blocked > 0 ? 'alertTriangle' : 'shieldCheck'} size={22} />
          </div>
        </button>
      </section>

      {/* 2. Bộ lọc thông minh bằng ngôn ngữ tự nhiên */}
      <form className="audit-filter-panel" onSubmit={handleSubmitFilters}>
        <div className="audit-quick-bar">
          <div className="audit-op-pills" role="tablist" aria-label="Chọn nhanh loại hoạt động">
            <button
              type="button"
              className={`audit-op-pill ${activeOp === '' ? 'active-all' : ''}`}
              onClick={() => applyInstantFilter({ operation: '' })}
            >
              <Icon name="grid" size={16} />
              Tất cả hoạt động
            </button>
            <button
              type="button"
              className={`audit-op-pill ${activeOp === 'change' ? 'active-change' : ''}`}
              onClick={() => applyInstantFilter({ operation: 'change' })}
            >
              <Icon name="edit" size={16} />
              Chỉ xem Thay đổi quan trọng
            </button>
            <button
              type="button"
              className={`audit-op-pill ${activeOp === 'read' ? 'active-read' : ''}`}
              onClick={() => applyInstantFilter({ operation: 'read' })}
            >
              <Icon name="eye" size={16} />
              Lượt mở xem dữ liệu
            </button>
            <button
              type="button"
              className={`audit-op-pill ${activeOp === 'export' ? 'active-export' : ''}`}
              onClick={() => applyInstantFilter({ operation: 'export' })}
            >
              <Icon name="download" size={16} />
              Xuất báo cáo
            </button>
            <button
              type="button"
              className={`audit-op-pill ${activeOp === 'blocked' ? 'active-blocked' : ''}`}
              onClick={() => applyInstantFilter({ operation: 'blocked' })}
            >
              <Icon name="alertTriangle" size={16} />
              Cảnh báo bị chặn
            </button>
          </div>

          <div className="audit-date-presets">
            <span>Mốc thời gian nhanh:</span>
            <button
              type="button"
              className={`audit-preset-btn ${
                draft.fromDate === today && draft.toDate === today ? 'is-selected' : ''
              }`}
              onClick={() => applyQuickDateRange(0)}
            >
              Hôm nay
            </button>
            <button
              type="button"
              className={`audit-preset-btn ${
                draft.fromDate === shiftIsoDate(today, -6) && draft.toDate === today ? 'is-selected' : ''
              }`}
              onClick={() => applyQuickDateRange(6)}
            >
              7 ngày qua
            </button>
            <button
              type="button"
              className={`audit-preset-btn ${
                draft.fromDate === shiftIsoDate(today, -29) && draft.toDate === today ? 'is-selected' : ''
              }`}
              onClick={() => applyQuickDateRange(29)}
            >
              30 ngày qua
            </button>
          </div>
        </div>

        <div className="audit-filter-grid">
          <label className="audit-field">
            Tìm kiếm tự nhiên (Tên người, việc đã làm, từ khóa)
            <div className="audit-search-input-wrap">
              <Icon name="search" size={18} />
              <input
                type="text"
                placeholder="VD: Nguyễn Danh Hòa, cấp tài khoản, mật khẩu, phụ huynh, lương..."
                value={draft.search}
                onChange={(e) => setDraft({ ...draft, search: e.target.value })}
              />
            </div>
          </label>

          <label className="audit-field">
            Vai trò người thực hiện
            <select
              value={draft.actorRole}
              onChange={(e) => {
                const nextRole = e.target.value;
                applyInstantFilter({ actorRole: nextRole, actorId: '' });
              }}
            >
              <option value="">Tất cả vai trò trong trường</option>
              {options.roles.map((r) => (
                <option key={r.value} value={r.value}>
                  {resolveRoleLabelVi(r.value, r.label)}
                </option>
              ))}
            </select>
          </label>

          <div className="audit-field">
            <span>Chọn đích danh người thao tác</span>
            <ActorAutocompleteFilter
              actors={filteredActors}
              selectedActorId={draft.actorId}
              resolveRoleLabel={resolveRoleLabelVi}
              onSelectActor={(nextActorId) => applyInstantFilter({ actorId: nextActorId })}
            />
          </div>

          <label className="audit-field">
            Nhóm nghiệp vụ / Dữ liệu
            <select
              value={draft.category}
              onChange={(e) => applyInstantFilter({ category: e.target.value })}
            >
              <option value="">Tất cả phân hệ được cấp quyền</option>
              {options.categories.map((cat) => (
                <option key={cat.value} value={cat.value}>
                  {resolveCategoryLabelVi(cat.value, cat.label, options.categories)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="audit-filter-row-dates">
          <label className="audit-field">
            Từ ngày
            <DatePickerInput
              value={draft.fromDate}
              max={draft.toDate || undefined}
              onChange={(e) => setDraft({ ...draft, fromDate: e.target.value })}
            />
          </label>

          <label className="audit-field">
            Đến ngày
            <DatePickerInput
              value={draft.toDate}
              min={draft.fromDate || undefined}
              onChange={(e) => setDraft({ ...draft, toDate: e.target.value })}
            />
          </label>

          <div style={{ fontSize: 13.5, color: '#475569', paddingBottom: 6 }}>
            Mặc định hiển thị hoạt động trong <strong>7 ngày gần nhất</strong> (tối đa tra cứu 366 ngày/lần).
          </div>

          <div className="audit-filter-actions">
            {hasActiveFilter && (
              <button
                type="button"
                className="button button-soft-amber"
                onClick={handleResetFilters}
              >
                <Icon name="refresh" size={16} />
                Xóa bộ lọc
              </button>
            )}
            <button type="submit" className="button button-emerald" disabled={loading}>
              <Icon name="search" size={17} />
              {loading ? 'Đang lọc...' : 'Tra cứu nhật ký'}
            </button>
          </div>
        </div>
      </form>

      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}

      {/* 3. Bảng danh sách hoạt động trình bày bằng câu tiếng Việt tự nhiên */}
      <section className="audit-list-card">
        <div className="audit-list-head">
          <div>
            <h3>Danh sách hoạt động đã ghi nhận ({data.total.toLocaleString('vi-VN')} sự kiện)</h3>
            <p>
              Mọi thao tác được diễn giải thành ngôn ngữ tự nhiên giúp Ban Giám hiệu và Quản trị viên nắm bắt ngay ai đã làm gì.
            </p>
          </div>
          <button
            type="button"
            className="button button-secondary"
            disabled={loading}
            onClick={() => setQuery((prev) => ({ ...prev }))}
          >
            <Icon name="refresh" size={16} />
            Làm mới
          </button>
        </div>

        {loading && !data.rows.length ? (
          <div className="inline-loader" style={{ padding: 28 }}>
            <span className="loading-orb" />
            Đang tải nhật ký hoạt động của trường...
          </div>
        ) : !data.rows.length ? (
          <div className="empty-state" style={{ margin: 20 }}>
            <strong>Không có hoạt động nào khớp với bộ lọc hiện tại</strong>
            <span>
              Hãy thử chọn lại &ldquo;Tất cả hoạt động&rdquo;, mở rộng khoảng ngày tra cứu hoặc bấm &ldquo;Xóa bộ lọc&rdquo;.
            </span>
          </div>
        ) : (
          <div className={`audit-table-wrap ${loading ? 'hn-table-updating' : ''}`}>
            <table className="audit-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Người thực hiện</th>
                  <th>Loại tác động &amp; Phân hệ</th>
                  <th>Nội dung công việc đã thực hiện</th>
                  <th style={{ textAlign: 'right' }}>Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => {
                  const rowKey = `${row.source}-${row._id}`;
                  const { fullDateTimeStr, relativeStr } = formatAuditDateTimeVi(row.occurredAt);
                  const roleLabel = resolveRoleLabelVi(row.actorRole, row.actorRoleLabel);
                  const roleTone = ROLE_BADGE_TONES[row.actorRole] || 'tone-slate';
                  const opMeta = OPERATION_META[row.operation] || OPERATION_META.read;
                  const catLabel = resolveCategoryLabelVi(
                    row.category,
                    row.categoryLabel,
                    options.categories
                  );
                  const titleText = vietnamizeAuditText(
                    AUDIT_ACTION_VI_MAP[row.action] || getNaturalTitle(row)
                  );
                  const subtitleText = vietnamizeAuditText(getNaturalSubtitle(row));
                  const actorDisplayName = vietnamizeAuditText(row.actorName || 'Hệ thống');
                  const avatarInitial = String(actorDisplayName || 'H')
                    .trim()
                    .charAt(0)
                    .toUpperCase();

                  return (
                    <tr
                      key={rowKey}
                      className={row.operation === 'blocked' ? 'row-blocked' : ''}
                    >
                      <td className="audit-time-cell">
                        <strong>{fullDateTimeStr}</strong>
                        {relativeStr && <small>{relativeStr}</small>}
                      </td>

                      <td>
                        <div className="audit-actor-cell">
                          <div className="audit-actor-avatar" aria-hidden="true">
                            {avatarInitial}
                          </div>
                          <div className="audit-actor-info">
                            <strong>{actorDisplayName}</strong>
                            <span className={`audit-role-badge ${roleTone}`}>{roleLabel}</span>
                          </div>
                        </div>
                      </td>

                      <td>
                        <span className={`audit-op-badge ${opMeta.badgeClass}`}>
                          <Icon name={opMeta.icon} size={14} />
                          {opMeta.label}
                        </span>
                        <span className="audit-category-sub">{catLabel}</span>
                      </td>

                      <td style={{ maxWidth: 460 }}>
                        <strong className="audit-story-title">{titleText}</strong>
                        <span className="audit-story-sub">{subtitleText}</span>
                      </td>

                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          className="button button-soft-blue"
                          disabled={Boolean(loadingEntryKey)}
                          onClick={() => openDetailModal(row)}
                        >
                          <Icon name="eye" size={16} />
                          {loadingEntryKey === rowKey ? 'Đang mở...' : 'Xem chi tiết'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {data.total > 0 && (
          <footer className="audit-pagination">
            <span>
              Đang hiển thị <strong>{startRow}–{endRow}</strong> trên tổng số{' '}
              <strong>{data.total.toLocaleString('vi-VN')}</strong> hoạt động
            </span>
            <div className="audit-pagination-btns">
              <button
                type="button"
                className="button button-secondary"
                disabled={loading || currentPage <= 1}
                onClick={() => setQuery({ ...query, page: currentPage - 1 })}
              >
                ‹ Trang trước
              </button>
              <span style={{ fontWeight: 700, padding: '0 8px' }}>
                Trang {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                className="button button-secondary"
                disabled={loading || currentPage >= totalPages}
                onClick={() => setQuery({ ...query, page: currentPage + 1 })}
              >
                Trang sau ›
              </button>
            </div>
          </footer>
        )}
      </section>

      {/* 4. Chú giải Quy chế phân quyền & Bảo mật nhật ký */}
      <details className="audit-policy-box">
        <summary>Quy chế bảo mật &amp; Phạm vi quyền xem Nhật ký hoạt động</summary>
        <div className="audit-policy-grid">
          {options.permissions.map((item) => (
            <div key={item.role} className="audit-policy-item">
              <strong>{resolveRoleLabelVi(item.role, item.roleLabel || item.role)}</strong>
              <span>{vietnamizeAuditText(item.scope)}</span>
            </div>
          ))}
        </div>
        <p style={{ margin: '10px 0 0', fontSize: 13.5, color: '#475569' }}>
          • Nhật ký hệ thống là dữ liệu bất biến (chỉ cho phép tra cứu, không có nút chỉnh sửa hoặc xóa bỏ).<br />
          • Mật khẩu, mã OTP, khóa bảo mật và dữ liệu sinh trắc học không bao giờ xuất hiện trong nhật ký; số CCCD và tài khoản ngân hàng tự động được ẩn bớt ký tự.
        </p>
      </details>

      {/* 5. MODAL CHI TIẾT NHẬT KÝ — CÔ LẬP TƯƠNG TÁC TUYỆT ĐỐI */}
      {entry &&
        createPortal(
          <div
            className="audit-modal-backdrop"
            role="presentation"
            onWheel={(e) => {
              if (dialogRef.current && !dialogRef.current.contains(e.target)) {
                e.preventDefault();
              }
            }}
          >
            <section
              ref={dialogRef}
              className="audit-modal-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="audit-detail-modal-title"
              onClick={(e) => e.stopPropagation()}
            >
              <header className="audit-modal-header">
                <div>
                  <p className="card-kicker" style={{ margin: 0 }}>
                    PHIẾU CHI TIẾT HOẠT ĐỘNG HỆ THỐNG
                  </p>
                  <h2 id="audit-detail-modal-title">
                    {vietnamizeAuditText(AUDIT_ACTION_VI_MAP[entry.action] || getNaturalTitle(entry))}
                  </h2>
                </div>
                <button
                  ref={closeBtnRef}
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng cửa sổ chi tiết nhật ký"
                  onClick={() => setEntry(null)}
                >
                  <Icon name="close" size={18} />
                </button>
              </header>

              <div className="audit-modal-body">
                {/* Tóm tắt bằng câu tiếng Việt hoàn chỉnh */}
                <div
                  className={`audit-modal-sentence ${
                    entry.operation === 'blocked'
                      ? 'is-blocked'
                      : entry.operation === 'change'
                        ? 'is-change'
                        : ''
                  }`}
                >
                  {(() => {
                    const ts = formatAuditDateTimeVi(entry.occurredAt);
                    const roleVi = resolveRoleLabelVi(entry.actorRole, entry.actorRoleLabel);
                    const resVi = vietnamizeAuditText(getResultLabelVi(entry.result, entry.resultLabel));
                    const titleVi = vietnamizeAuditText(
                      AUDIT_ACTION_VI_MAP[entry.action] || getNaturalTitle(entry)
                    );
                    return (
                      <>
                        Vào lúc <strong>{ts.fullDateTimeStr}</strong>,{' '}
                        <strong>{vietnamizeAuditText(entry.actorName || 'Hệ thống')}</strong> (<em>{roleVi}</em>) đã thực hiện thao tác{' '}
                        <strong>&ldquo;{titleVi}&rdquo;</strong>. Trạng thái xử lý của hệ thống:{' '}
                        <strong>{resVi}</strong>.
                      </>
                    );
                  })()}
                </div>

                {/* 4 ô thông tin cốt lõi rõ ràng */}
                <div className="audit-modal-meta-grid">
                  <div className="audit-modal-meta-box">
                    <span>Người thực hiện</span>
                    <strong>{vietnamizeAuditText(entry.actorName || 'Hệ thống')}</strong>
                    <small>
                      Vai trò: {resolveRoleLabelVi(entry.actorRole, entry.actorRoleLabel)}
                      {entry.actorUsername ? ` · Tài khoản: @${entry.actorUsername}` : ''}
                    </small>
                  </div>

                  <div className="audit-modal-meta-box">
                    <span>Thời điểm ghi nhận</span>
                    <strong>{formatAuditDateTimeVi(entry.occurredAt).fullDateTimeStr}</strong>
                    <small>Định dạng chuẩn HH:mm dd/mm/yyyy (Múi giờ Việt Nam GMT+7)</small>
                  </div>

                  <div className="audit-modal-meta-box">
                    <span>Phân loại &amp; Nghiệp vụ</span>
                    <strong>{(OPERATION_META[entry.operation] || OPERATION_META.read).label}</strong>
                    <small>
                      Phân hệ:{' '}
                      {resolveCategoryLabelVi(
                        entry.category,
                        entry.categoryLabel,
                        options.categories
                      )}
                    </small>
                  </div>

                  <div className="audit-modal-meta-box">
                    <span>Kết quả &amp; Phạm vi quyền</span>
                    <strong
                      style={{
                        color: entry.operation === 'blocked' ? '#b91c1c' : '#047857'
                      }}
                    >
                      {vietnamizeAuditText(getResultLabelVi(entry.result, entry.resultLabel))}
                    </strong>
                    <small>
                      Phạm vi: {vietnamizeAuditText(getScopeLabelVi(entry.scope, entry.scopeLabel))}
                    </small>
                  </div>
                </div>

                {/* Ghi chú / Lý do nghiệp vụ nếu có */}
                {entry.reason && (
                  <div className="audit-context-card">
                    <strong>Lý do / Ghi chú đi kèm thao tác:</strong>
                    <div style={{ marginTop: 4 }}>{vietnamizeAuditText(entry.reason)}</div>
                  </div>
                )}

                {/* Bảng đối chiếu Trước -> Sau cho các thao tác Thay đổi dữ liệu */}
                {Array.isArray(entry.formattedChanges || entry.changes) &&
                (entry.formattedChanges || entry.changes).length > 0 ? (
                  <div className="audit-changes-section">
                    <h3>Chi tiết thông tin thay đổi (Trước → Sau)</h3>
                    <div className="audit-table-wrap" style={{ border: '1px solid #DFD3B6', borderRadius: 12 }}>
                      <table className="audit-table">
                        <thead>
                          <tr>
                            <th>Thông tin được cập nhật</th>
                            <th>Giá trị trước đó</th>
                            <th>Giá trị mới sau khi lưu</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(entry.formattedChanges || entry.changes).map((item) => (
                            <tr key={item.field}>
                              <td>
                                <strong>{resolveFieldLabelVi(item.field, item.fieldLabel)}</strong>
                              </td>
                              <td>
                                <span className="audit-diff-before">
                                  {resolveDiffValueVi(item.beforeText, item.before)}
                                </span>
                              </td>
                              <td>
                                <span className="audit-diff-after">
                                  {resolveDiffValueVi(item.afterText, item.after)}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="audit-context-card">
                    <strong>Chi tiết ngữ cảnh thực hiện:</strong>
                    <ul style={{ margin: '8px 0 0', paddingLeft: 20 }}>
                      <li>
                        {entry.operation === 'blocked' ? (
                          <span>
                            Hệ thống đã tự động ngăn chặn yêu cầu này để bảo vệ dữ liệu theo quy chế phân quyền.
                          </span>
                        ) : Array.isArray(entry.recordIds) && entry.recordIds.length > 0 ? (
                          <span>
                            Số lượng hồ sơ được hệ thống trích xuất hiển thị:{' '}
                            <strong>{entry.recordIds.length} hồ sơ</strong>.
                          </span>
                        ) : (
                          <span>
                            Thao tác tra cứu / mở xem dữ liệu, không làm thay đổi dữ liệu gốc của hồ sơ.
                          </span>
                        )}
                      </li>
                      <li>
                        Điều kiện bộ lọc / phạm vi thực hiện:{' '}
                        <strong>
                          {Array.isArray(entry.filterSummary) && entry.filterSummary.length > 0
                            ? entry.filterSummary.map((f) => vietnamizeAuditText(f)).join(' · ')
                            : 'Xem mặc định (không áp bộ lọc phụ)'}
                        </strong>
                      </li>
                    </ul>
                  </div>
                )}

                {/* Khu vực đối soát kỹ thuật được thu gọn và kèm chú thích tiếng Việt rõ ràng */}
                <details className="audit-tech-details">
                  <summary>Thông tin mã định danh đối soát nội bộ (dành cho quản trị hệ thống)</summary>
                  <div style={{ marginTop: 8, lineHeight: 1.6 }}>
                    <div>• Mã định danh bản ghi: <code>{String(entry._id)}</code></div>
                    <div>
                      • Phân vùng nhật ký: <strong>{vietnamizeAuditText(entry.source)}</strong>
                    </div>
                    {entry.targetType && (
                      <div>
                        • Đối tượng dữ liệu: <strong>{vietnamizeAuditText(entry.targetType)}</strong>
                        {entry.targetId ? ` (Mã hồ sơ: ${String(entry.targetId)})` : ''}
                      </div>
                    )}
                    {entry.action && (
                      <div>
                        • Nghiệp vụ ghi nhận: <strong>{vietnamizeAuditText(entry.action)}</strong>
                      </div>
                    )}
                  </div>
                </details>
              </div>

              <footer className="audit-modal-footer">
                <span style={{ fontSize: 13, color: '#475569' }}>
                  Nhấn phím <strong>Esc</strong> hoặc bấm nút Đóng để quay lại danh sách nhật ký.
                </span>
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => setEntry(null)}
                >
                  Đóng cửa sổ
                </button>
              </footer>
            </section>
          </div>,
          document.body
        )}
    </div>
  );
}
