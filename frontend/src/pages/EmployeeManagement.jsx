/* eslint-disable react-hooks/set-state-in-effect */
import { confirmAction, alertDialog } from '../utils/confirmDialog';
import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams, useNavigate } from 'react-router-dom';
import AppShell from '../components/AppShell';
import CampusFilterBar from '../components/CampusFilterBar';
import Icon from '../components/Icon';
import CurrencyInput from '../components/ui/CurrencyInput';
import StudentPagination from '../components/StudentPagination';
import StaffingPanel from '../components/StaffingPanel';
import StudentTransferPanel from '../components/StudentTransferPanel';
import DailyTimekeepingPanel from '../components/DailyTimekeepingPanel';
import EmployeeLeavePanel from '../components/EmployeeLeavePanel';
import InternalCommunicationPanel from '../components/InternalCommunicationPanel';
import HrAuditJournalPanel from '../components/HrAuditJournalPanel';
import TimekeepingDevicePanel from '../components/TimekeepingDevicePanel';
import { HrAccountSeparationPanel } from '../modules/hr';
import {
  createEmployee,
  deleteEmployeeMedia,
  getEmployees,
  getEmployeeHistory,
  getStaffAccounts,
  logSensitiveHrAccess,
  mergeDuplicateEmployees,
  syncStaffAccounts,
  updateEmployee,
  uploadEmployeeMedia
} from '../api/hr';
import {
  getPendingCorrections,
  approveCorrection,
  rejectCorrection,
  recalculateAttendance
} from '../api/timekeeping';
import { getStoredTenant, getStoredUser } from '../utils/storage';
import { toVietnamDateInput } from '../utils/dateHelpers';
import { isTenantModuleEnabled, syncStoredTenantModules } from '../utils/tenantModules';
import { getSchoolCampuses } from '../api/multiSchool';
import { checkAccountAvailability } from '../api/systemUsers';
import {
  BANK_OPTIONS,
  DEGREE_OPTIONS,
  DEPARTMENT_OPTIONS,
  DEFAULT_DEPARTMENT_BY_POSITION,
  ETHNICITY_OPTIONS,
  FAMILY_RELATION_OPTIONS,
  HR_HEALTH_STATUS_OPTIONS,
  HR_MEDIA_CATEGORY_OPTIONS,
  ID_CARD_ISSUE_PLACE_OPTIONS,
  PEDAGOGICAL_CERT_SUGGESTIONS,
  buildCampusOptions,
  formatBankLabel,
  formatDegreeLabel,
  formatFamilyRelationLabel,
  formatHrHealthStatusLabel,
  formatHrMediaCategoryLabel,
  formatIdCardIssuePlaceLabel,
  getDepartmentLabel,
  resolveDepartmentCode
} from '../utils/preschoolOptions';
import {
  formatMaskedCode,
  formatMaskedEmail,
  formatMaskedMoney,
  formatMaskedPhone
} from '../utils/privacyMask';
import {
  ACCOUNT_ROLE_BY_POSITION,
  PROVISIONING_ROLE_GROUPS,
  isBranchLockedUser,
  isVicePrincipal
} from '../utils/roleWorkspaceConfig';
import AccountStatusBadge from '../components/AccountStatusBadge';
import EmployeeDetailModal, { EmployeeAvatar } from '../components/EmployeeDetailModal';
import './PersonalProfile.css';
import '../styles/employeeModals.css';

const money = (value) => `${new Intl.NumberFormat('vi-VN').format(value || 0)} đ`;
const LOW_MONTHLY_SALARY = 1000000;
const salaryInMonth = (form) => Number(form.baseSalary || 0) * (form.salaryUnit === 'daily' ? Number(form.standardWorkDays || 26) : 1);

const positionText = {
  campus_admin: 'Admin Phân hiệu',
  principal: 'Hiệu trưởng',
  vice_principal: 'Phó phụ trách / Phó hiệu trưởng',
  general_supervisor: 'Tổng phụ trách',
  head_teacher: 'Quản lý Chuyên môn / Tổng phụ trách',
  youth_leader: 'Tổng phụ trách (Nề nếp & Sự kiện)',
  teacher: 'Giáo viên chủ nhiệm',
  assistant_teacher: 'Giáo viên phụ lớp / Bảo mẫu',
  chief_accountant: 'Kế toán trưởng',
  accountant: 'Kế toán học phí',
  head_chef: 'Trưởng bếp bán trú',
  chef: 'Đầu bếp chính',
  kitchen_helper: 'Phụ bếp / Cấp dưỡng',
  hr: 'Trưởng bộ phận Nhân sự (HR)',
  office_admin: 'Hành chính - Văn thư',
  security: 'Bảo vệ & An ninh',
  nurse: 'Nhân viên Y tế',
  cleaner: 'Lao công / Tạp vụ',
  maintenance: 'Kỹ thuật / Bảo trì',
  driver: 'Tài xế đưa đón'
};

const roleText = {
  admin: 'Quản trị trường',
  principal: 'Hiệu trưởng',
  teacher: 'Giáo viên',
  accountant: 'Kế toán',
  chef: 'Nhân viên bếp',
  guard: 'Bảo vệ',
  hr: 'Nhân sự (HR)'
};

const payrollRoleText = {
  principal: 'Ban giám hiệu',
  teacher: 'Giáo viên',
  accountant: 'Kế toán',
  chef: 'Nhân viên bếp',
  guard: 'Bảo vệ',
  hr: 'Nhân sự (HR)'
};

const statusText = {
  active: 'Đang làm việc',
  on_leave: 'Đang nghỉ phép',
  resigned: 'Đã nghỉ việc'
};

const payrollRoleFromAccountRole = (role) => ({
  admin: 'principal',
  principal: 'principal',
  teacher: 'teacher',
  accountant: 'accountant',
  chef: 'chef',
  guard: 'guard',
  hr: 'hr'
}[role] || 'teacher');

const suggestNextSequentialEmployeeCode = (employeeList = []) => {
  const used = new Set();
  let maxNvSeq = 0;
  for (const emp of employeeList) {
    const code = String(emp?.employeeCode || '').trim().toUpperCase();
    if (!code) continue;
    used.add(code);
    const match = code.match(/^NV0*(\d+)$/);
    if (match) {
      const seq = Number.parseInt(match[1], 10);
      if (Number.isSafeInteger(seq) && seq > maxNvSeq) maxNvSeq = seq;
    }
  }
  let nextSeq = maxNvSeq + 1;
  let candidate = `NV${String(nextSeq).padStart(3, '0')}`;
  while (used.has(candidate)) {
    nextSeq += 1;
    candidate = `NV${String(nextSeq).padStart(3, '0')}`;
  }
  return candidate;
};

const generateInitialStaffPassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `Kd@${suffix}9`;
};

const emptyEmployeeForm = {
  accountMode: 'create_new',
  accountUsername: '',
  accountPassword: '12345678',
  accountRole: 'teacher',
  usernameTouched: false,
  userId: '',
  employeeCode: '',
  fullName: '',
  gender: '',
  birthDate: '',
  ethnicity: 'Kinh',
  hometown: '',
  idCard: '',
  idCardIssueDate: '',
  idCardIssuePlace: '',
  socialInsuranceNumber: '',
  taxCode: '',
  phone: '',
  email: '',
  address: '',
  campus: 'Cơ sở chính',
  departmentCode: '',
  position: '',
  payrollRole: 'teacher',
  status: 'active',
  degree: '',
  major: '',
  institution: '',
  graduationYear: '',
  pedagogicalCert: '',
  certificatesNote: '',
  healthStatus: '',
  healthLastCheckDate: '',
  healthExpiryDate: '',
  healthFacility: '',
  notes: '',
  maritalStatus: '',
  spouseName: '',
  spousePhone: '',
  childrenCount: 0,
  emergencyContactName: '',
  emergencyContactRelation: '',
  emergencyContactPhone: '',
  familyNote: '',
  baseSalary: '',
  positionAllowance: 0,
  lunchAllowance: 0,
  bankName: '',
  accountNumber: '',
  accountHolder: '',
  salaryUnit: 'monthly',
  standardWorkDays: 26,
  lowMonthlySalaryConfirmed: false,
  startDate: '',
  contractType: '',
  contractNumber: '',
  contractSignedDate: '',
  contractStartDate: '',
  endDate: '',
  releaseClassroomAssignments: true,
  promotionNote: ''
};

const profileDate = (value) => toVietnamDateInput(value);
const contractTypeText = {
  probation: 'Thử việc',
  fixed_1_year: 'Xác định 1 năm',
  fixed_3_year: 'Xác định 3 năm',
  indefinite: 'Không xác định thời hạn'
};

const genderText = {
  male: 'Nam',
  female: 'Nữ',
  other: 'Khác'
};

const profileFieldText = {
  employeeCode: 'Mã nhân viên',
  fullName: 'Họ và tên',
  gender: 'Giới tính',
  birthDate: 'Ngày sinh',
  ethnicity: 'Dân tộc',
  hometown: 'Quê quán',
  idCard: 'Số CCCD',
  idCardIssueDate: 'Ngày cấp CCCD',
  idCardIssuePlace: 'Nơi cấp CCCD',
  taxCode: 'Mã số thuế',
  socialInsuranceNumber: 'Mã số BHXH',
  phone: 'Số điện thoại',
  email: 'Email',
  address: 'Địa chỉ',
  campus: 'Phân hiệu công tác',
  departmentCode: 'Tổ / Bộ phận',
  departmentName: 'Tên Tổ / Bộ phận',
  position: 'Chức danh',
  payrollRole: 'Nhóm tính lương',
  qualification: 'Trình độ chuyên môn & Chứng chỉ',
  healthCheck: 'Khám sức khỏe định kỳ',
  notes: 'Ghi chú nhân sự',
  mediaAdded: 'Đính kèm đa phương tiện',
  mediaRemoved: 'Xóa tệp đa phương tiện',
  familyInfo: 'Thông tin gia đình & khẩn cấp',
  salaryConfig: 'Cấu hình lương & ngân hàng',
  startDate: 'Ngày vào làm',
  contractType: 'Loại hợp đồng',
  contractNumber: 'Số hợp đồng',
  contractSignedDate: 'Ngày ký hợp đồng',
  contractStartDate: 'Ngày hiệu lực',
  endDate: 'Ngày hết hạn',
  status: 'Tình trạng làm việc',
  userId: 'Tài khoản liên kết',
  baseSalary: 'Lương cơ bản / tháng',
  standardWorkDays: 'Số ngày công chuẩn',
  lowMonthlySalaryConfirmed: 'Xác nhận lương tháng thấp'
};

/**
 * Việt hóa giá trị trong lịch sử thay đổi hồ sơ nhân sự để người dùng không nhìn thấy mã kỹ thuật thô.
 */
const formatHistoryFieldValue = (key, rawVal) => {
  if (rawVal === null || rawVal === undefined || rawVal === '') return 'Chưa thiết lập';
  if (key === 'gender') return genderText[rawVal] || String(rawVal);
  if (key === 'position') return positionText[rawVal] || String(rawVal);
  if (key === 'payrollRole') return payrollRoleText[rawVal] || String(rawVal);
  if (key === 'contractType') return contractTypeText[rawVal] || String(rawVal);
  if (key === 'status') return statusText[rawVal] || String(rawVal);
  if (key === 'departmentCode') return getDepartmentLabel(rawVal) || String(rawVal);
  if (key === 'idCardIssuePlace') return formatIdCardIssuePlaceLabel(rawVal) || String(rawVal);
  if (key === 'baseSalary') return money(Number(rawVal) || 0);
  if (key === 'lowMonthlySalaryConfirmed') return rawVal ? 'Đã xác nhận' : 'Chưa xác nhận';
  if (key === 'userId') return rawVal ? 'Đã gắn tài khoản' : 'Chưa gắn tài khoản';
  if (['birthDate', 'idCardIssueDate', 'startDate', 'contractSignedDate', 'contractStartDate', 'endDate'].includes(key)) {
    const parsed = new Date(rawVal);
    return Number.isNaN(parsed.getTime()) ? String(rawVal) : parsed.toLocaleDateString('vi-VN');
  }
  if (key === 'qualification' && typeof rawVal === 'object') {
    const parts = [
      formatDegreeLabel(rawVal.degree),
      rawVal.major,
      rawVal.institution,
      rawVal.graduationYear ? `TN ${rawVal.graduationYear}` : '',
      rawVal.pedagogicalCert
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : 'Chưa thiết lập';
  }
  if (key === 'healthCheck' && typeof rawVal === 'object') {
    const parts = [
      rawVal.status ? formatHrHealthStatusLabel(rawVal.status) : '',
      rawVal.lastCheckDate ? `Khám: ${new Date(rawVal.lastCheckDate).toLocaleDateString('vi-VN')}` : '',
      rawVal.expiryDate ? `Hạn: ${new Date(rawVal.expiryDate).toLocaleDateString('vi-VN')}` : ''
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : 'Chưa thiết lập';
  }
  if (key === 'familyInfo' && typeof rawVal === 'object') {
    const maritalMap = { single: 'Độc thân', married: 'Đã kết hôn', other: 'Khác' };
    const parts = [
      maritalMap[rawVal.maritalStatus] || '',
      rawVal.emergencyContactName
        ? `Khẩn cấp: ${rawVal.emergencyContactName}${rawVal.emergencyContactRelation ? ` (${formatFamilyRelationLabel(rawVal.emergencyContactRelation)})` : ''}`
        : ''
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : 'Chưa thiết lập';
  }
  if (key === 'salaryConfig' && typeof rawVal === 'object') {
    const bank = rawVal.bankAccount?.bankName ? formatBankLabel(rawVal.bankAccount.bankName) : '';
    const parts = [
      rawVal.baseSalary != null ? `CB: ${money(Number(rawVal.baseSalary) || 0)}` : '',
      bank ? `NH: ${bank}` : ''
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : 'Chưa thiết lập';
  }
  if (typeof rawVal === 'object') {
    return Object.entries(rawVal)
      .filter(([, v]) => v != null && v !== '')
      .map(([k, v]) => `${profileFieldText[k] || k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)
      .join(' · ') || 'Chưa thiết lập';
  }
  return String(rawVal);
};

export default function EmployeeManagement() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const initialUser = getStoredUser() || {};
  const userRole = initialUser?.role || '';
  const hasTimekeeping = isTenantModuleEnabled('timekeeping');
  const hasStudentTransfer = isTenantModuleEnabled('students') && isTenantModuleEnabled('classrooms');
  const hasNotifications = isTenantModuleEnabled('notifications');
  const initialTab = searchParams.get('tab') || 'employees';
  const validTabs = [
    'employees',
    'staffing',
    ...(hasStudentTransfer ? ['transfers'] : []),
    ...(hasTimekeeping ? ['timekeeping', 'devices', 'corrections'] : []),
    'leave',
    ...(hasNotifications ? ['internal'] : []),
    ...(['admin', 'principal', 'hr'].includes(userRole) ? ['audit'] : [])
  ];
  const [tab, setTab] = useState(validTabs.includes(initialTab) ? initialTab : 'employees');

  useEffect(() => {
    if (searchParams.get('tab') === 'payroll') {
      navigate('/payroll', { replace: true });
    }
  }, [searchParams, navigate]);

  const [staffingDate, setStaffingDate] = useState('');
  const [employees, setEmployees] = useState([]);
  const [staffAccounts, setStaffAccounts] = useState([]);
  const [declaredCampuses, setDeclaredCampuses] = useState([]);
  const [campusFilter, setCampusFilter] = useState('all');
  const campusOptions = useMemo(
    () => buildCampusOptions(getStoredTenant(), declaredCampuses),
    [declaredCampuses]
  );
  const [pendingCorrections, setPendingCorrections] = useState([]);
  const [selectedRecalcDate, setSelectedRecalcDate] = useState('');
  const [notice, setNotice] = useState(null); // { type: 'success' | 'error', text: '' }
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [modalSection, setModalSection] = useState('identity');
  const [editingEmployee, setEditingEmployee] = useState(null);
  const [profileHistory, setProfileHistory] = useState(null);
  const [form, setForm] = useState(emptyEmployeeForm);
  const [showInitialPassword, setShowInitialPassword] = useState(false);
  // Kiểm tra trực tiếp trùng Mã nhân viên trong toàn trường (mọi phân hiệu) khi đang gõ
  const [employeeCodeCheck, setEmployeeCodeCheck] = useState({ checking: false, checked: false, available: true, message: '' });
  const employeeCodeReqRef = useRef(0);

  // Bộ lọc tìm kiếm nhanh, chế độ che thông tin nhạy cảm (***) & phân trang ngay trên bảng Nhân sự
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [accountFilter, setAccountFilter] = useState('all');
  const [empPage, setEmpPage] = useState(1);
  const [mergingDuplicates, setMergingDuplicates] = useState(false);
  const [showSensitiveTable, setShowSensitiveTable] = useState(false);
  const [revealedRowIds, setRevealedRowIds] = useState(() => new Set());

  // Modal từ chối đơn chấm công bù (thay thế hoàn toàn window.prompt trình duyệt)
  const [rejectingCorrection, setRejectingCorrection] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState('');
  const [rejectSaving, setRejectSaving] = useState(false);
  const [processingCorrectionId, setProcessingCorrectionId] = useState('');
  const [recalculatingDate, setRecalculatingDate] = useState(false);
  const [syncingStaff, setSyncingStaff] = useState(false);
  const [deletingFormMediaId, setDeletingFormMediaId] = useState('');

  // Modal tóm tắt Phiếu bàn giao tài khoản mới ngay sau khi tạo nhân sự cấp TK thành công
  const [handoverSummary, setHandoverSummary] = useState(null);
  const [copiedHandover, setCopiedHandover] = useState(false);
  const [operationalAdmins, setOperationalAdmins] = useState([]);

  // Trạng thái chọn Ảnh thẻ & Tệp đa phương tiện chờ tải lên trong Modal Thêm/Sửa
  const [pendingAvatarFile, setPendingAvatarFile] = useState(null);
  const [pendingAvatarPreview, setPendingAvatarPreview] = useState('');
  const [pendingMediaQueue, setPendingMediaQueue] = useState([]);
  const [draftMediaCategory, setDraftMediaCategory] = useState('DEGREE_CERT');
  const [draftMediaTitle, setDraftMediaTitle] = useState('');

  const toggleRowSensitive = useCallback((emp) => {
    const empId = emp?._id || emp;
    const key = String(empId);
    setRevealedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
        logSensitiveHrAccess({
          scope: 'row',
          employeeId: key,
          employeeCode: emp?.employeeCode || '',
          employeeName: emp?.fullName || ''
        }).catch(() => { });
      }
      return next;
    });
  }, []);

  const handleEmployeeMediaUpdated = useCallback((employeeId, mediaPayload = {}) => {
    setEmployees((prev) =>
      prev.map((emp) =>
        String(emp._id) === String(employeeId)
          ? {
            ...emp,
            avatarUrl: mediaPayload.avatarUrl ?? emp.avatarUrl,
            mediaAttachments: mediaPayload.mediaAttachments ?? emp.mediaAttachments
          }
          : emp
      )
    );
    setProfileHistory((prev) =>
      prev && String(prev.employee?._id) === String(employeeId)
        ? {
          ...prev,
          employee: {
            ...prev.employee,
            avatarUrl: mediaPayload.avatarUrl ?? prev.employee.avatarUrl,
            mediaAttachments: mediaPayload.mediaAttachments ?? prev.employee.mediaAttachments
          }
        }
        : prev
    );
    setEditingEmployee((prev) =>
      prev && String(prev._id) === String(employeeId)
        ? {
          ...prev,
          avatarUrl: mediaPayload.avatarUrl ?? prev.avatarUrl,
          mediaAttachments: mediaPayload.mediaAttachments ?? prev.mediaAttachments
        }
        : prev
    );
  }, []);

  const storedUser = getStoredUser() || {};
  const role = storedUser.role || '';
  const isVendorSupport = Boolean(storedUser.isVendorSupport || localStorage.getItem('superadmin_token'));
  const isBranchLocked = isBranchLockedUser(storedUser) && !isVendorSupport;
  const isHqAdmin = role === 'admin' && !isBranchLocked;
  const isVicePrincipalUser = isVicePrincipal(storedUser);
  const hideSalaryForViewer = isVicePrincipalUser || role === 'hr';
  const canOperateHr = ['admin', 'hr'].includes(role);
  const canManageHr = canOperateHr;
  const canReviewHr = canOperateHr || role === 'principal';
  const canViewHrDetail = canOperateHr || role === 'principal';
  // NOTE: HR và Hiệu trưởng/Admin cùng duyệt phiếu bổ sung công (backend chặn HR duyệt phiếu của BGH/Admin).
  const canApproveTimekeeping = ['admin', 'principal', 'hr'].includes(role) && !isVicePrincipalUser;

  const isExecutiveOrProtectedForHr = useCallback(
    (emp) => {
      if (role !== 'hr' || !emp) return false;
      return (
        ['admin', 'principal'].includes(emp.userId?.role) ||
        emp.payrollRole === 'principal' ||
        ['principal', 'vice_principal'].includes(emp.position)
      );
    },
    [role]
  );

  const isCorrectionProtectedForHr = useCallback(
    (req) => {
      if (role !== 'hr' || !req) return false;
      const reqUserId = String(req.userId?._id || req.userId || '');
      if (reqUserId && storedUser._id && reqUserId === String(storedUser._id)) return true;
      const directRole = req.userId?.role || req.userRole || req.role || '';
      if (['admin', 'principal'].includes(directRole)) return true;
      const matchedEmp = employees.find(
        (e) =>
          (reqUserId && String(e.userId?._id || e.userId || '') === reqUserId) ||
          (req.employeeId && String(e._id) === String(req.employeeId?._id || req.employeeId))
      );
      if (matchedEmp) {
        return (
          ['admin', 'principal'].includes(matchedEmp.userId?.role) ||
          matchedEmp.payrollRole === 'principal' ||
          ['principal', 'vice_principal'].includes(matchedEmp.position)
        );
      }
      return false;
    },
    [role, storedUser._id, employees]
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [employeeRes, correctionRes, staffAccountRes, campusRes] = await Promise.all([
        getEmployees(),
        canReviewHr && hasTimekeeping
          ? getPendingCorrections().catch(() => ({ data: { data: [] } }))
          : Promise.resolve({ data: { data: [] } }),
        canManageHr ? getStaffAccounts() : Promise.resolve({ data: { data: [] } }),
        getSchoolCampuses().catch(() => ({ data: { data: { campuses: [] } } }))
      ]);
      if (campusRes.data?.data?.school) {
        syncStoredTenantModules(campusRes.data.data.school);
      }
      setEmployees((employeeRes.data.data || []).filter((emp) => emp.userId?.role !== 'admin'));
      setPendingCorrections(correctionRes.data.data || []);
      setStaffAccounts((staffAccountRes.data.data || []).filter((acc) => acc.role !== 'admin'));
      setOperationalAdmins(staffAccountRes.data?.operationalAdmins || []);
      setDeclaredCampuses(campusRes.data?.data?.campuses || []);
      return true;
    } catch (err) {
      setNotice({ type: 'error', text: err.response?.data?.message || 'Không thể tải dữ liệu nhân sự.' });
      return false;
    } finally {
      setLoading(false);
    }
  }, [canManageHr, canReviewHr, hasTimekeeping]);

  useEffect(() => { load(); }, [load]);

  // NOTE: Mã nhân viên là duy nhất trong toàn trường và dùng chung bộ nhớ ID với mã học sinh trên máy chấm công.
  // Khi sửa mà giữ nguyên mã cũ thì không cần kiểm tra.
  useEffect(() => {
    const rawCode = String(form.employeeCode || '').trim().toUpperCase();
    const isUnchanged = Boolean(editingEmployee) && rawCode === String(editingEmployee.employeeCode || '').trim().toUpperCase();
    const reqId = ++employeeCodeReqRef.current;
    if (!showForm || !canManageHr || !rawCode || isUnchanged) {
      const resetTimer = window.setTimeout(() => {
        setEmployeeCodeCheck({ checking: false, checked: false, available: true, message: '' });
      }, 0);
      return () => window.clearTimeout(resetTimer);
    }
    const timer = window.setTimeout(async () => {
      setEmployeeCodeCheck((prev) => ({ ...prev, checking: true }));
      try {
        const res = await checkAccountAvailability({
          employeeCode: rawCode,
          ...(editingEmployee?._id ? { excludeEmployeeId: editingEmployee._id } : {}),
          ...(editingEmployee?.userId ? { excludeId: String(editingEmployee.userId?._id || editingEmployee.userId) } : {})
        });
        if (reqId !== employeeCodeReqRef.current) return;
        const result = res.data?.data?.employeeCode || {};
        setEmployeeCodeCheck({
          checking: false,
          checked: Boolean(result.checked),
          available: result.available !== false,
          message: result.message || ''
        });
      } catch {
        // Không chặn thao tác nếu kiểm tra nhanh lỗi mạng — backend vẫn kiểm tra trùng khi lưu.
        if (reqId !== employeeCodeReqRef.current) return;
        setEmployeeCodeCheck({ checking: false, checked: false, available: true, message: '' });
      }
    }, 320);
    return () => window.clearTimeout(timer);
  }, [showForm, canManageHr, form.employeeCode, editingEmployee]);

  useEffect(() => {
    const allowed = [
      'employees',
      ...(hasTimekeeping ? ['timekeeping', 'corrections'] : []),
      ...(canReviewHr && hasTimekeeping ? ['devices'] : []),
      ...(canReviewHr ? ['audit'] : []),
      ...(canReviewHr ? ['staffing'] : []),
      ...(canManageHr && hasStudentTransfer ? ['transfers'] : []),
      ...(canManageHr && hasNotifications ? ['internal'] : []),
      ...(canReviewHr ? ['leave'] : [])
    ];
    setTab(allowed.includes(initialTab) ? initialTab : 'employees');
  }, [initialTab, canManageHr, canReviewHr, role, hasTimekeeping, hasStudentTransfer, hasNotifications]);

  const changeTab = (nextTab) => {
    setTab(nextTab);
    setSearchParams({ tab: nextTab });
  };

  const submitEmployee = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      if (!String(form.fullName || '').trim() || !String(form.phone || '').trim()) {
        setModalSection('identity');
        setFormError('Vui lòng nhập đầy đủ Họ và tên kèm Số điện thoại ở mục 1.');
        return;
      }
      if (!String(form.position || '').trim()) {
        setModalSection(!editingEmployee && form.accountMode === 'create_new' ? 'identity' : 'work');
        setFormError('Vui lòng chọn rõ Chức vụ / Vị trí bổ nhiệm cho nhân sự.');
        return;
      }
      const cleanPhoneDigits = String(form.phone || '').replace(/\D/g, '');
      if (!/^[0-9+().\s-]{8,20}$/.test(String(form.phone || '').trim()) || cleanPhoneDigits.length < 9 || cleanPhoneDigits.length > 15) {
        setModalSection('identity');
        setFormError('Số điện thoại nhân sự không hợp lệ (cần từ 9–15 chữ số).');
        return;
      }
      const cleanIdCard = String(form.idCard || '').trim();
      if (String(form.employeeCode || '').trim() && employeeCodeCheck.checked && !employeeCodeCheck.available) {
        setModalSection('identity');
        setFormError(employeeCodeCheck.message || 'Mã nhân viên này đã được dùng trong trường.');
        return;
      }
      if (cleanIdCard && !/^(?:\d{9}|\d{12})$/.test(cleanIdCard)) {
        setModalSection('identity');
        setFormError('Số CCCD/CMND phải gồm đúng 9 hoặc 12 chữ số.');
        return;
      }
      const monthlySalary = hideSalaryForViewer
        ? Number(editingEmployee?.salaryConfig?.baseSalary || 0)
        : salaryInMonth(form);
      if (!hideSalaryForViewer) {
        if (!Number.isSafeInteger(monthlySalary) || monthlySalary < 0) {
          setModalSection('salary');
          setFormError('Mức lương phải là số nguyên VND hợp lệ.');
          return;
        }
        if (monthlySalary > 0 && monthlySalary < LOW_MONTHLY_SALARY && !form.lowMonthlySalaryConfirmed) {
          setModalSection('salary');
          setFormError('Hãy xác nhận rõ đây là lương theo tháng, hoặc đổi sang nhập tiền một công.');
          return;
        }
      }
      const isCreatingAccountInline = !editingEmployee && form.accountMode === 'create_new';
      if (isCreatingAccountInline) {
        if (String(form.accountUsername || '').trim().length < 3 || /\s/.test(String(form.accountUsername || '').trim())) {
          setModalSection('identity');
          setFormError('Tên đăng nhập phải từ 3 ký tự trở lên và không chứa khoảng trắng.');
          return;
        }
        if (String(form.accountPassword || '').length < 6) {
          setModalSection('identity');
          setFormError('Mật khẩu tài khoản khởi tạo phải từ 6 ký tự trở lên.');
          return;
        }
      }
      if (
        editingEmployee &&
        form.status === 'resigned' &&
        editingEmployee.status !== 'resigned' &&
        !(await confirmAction(
          `Xác nhận chuyển nhân sự "${form.fullName || editingEmployee.fullName}" sang trạng thái ĐÃ NGHỈ VIỆC?\n\nLưu ý quan trọng:\n• Hệ thống sẽ tự động khóa tài khoản đăng nhập liên kết.\n• Tự động giải phóng phân công Giáo viên chủ nhiệm lớp học, hủy ca trực tương lai và tắt nhận diện máy chấm công.\n• Lịch sử công và lương cũ vẫn được bảo toàn nguyên vẹn.`
        ))
      ) {
        return;
      }
      const resolvedAccountRole = ACCOUNT_ROLE_BY_POSITION[form.position] || form.accountRole || 'teacher';
      const resolvedPayrollRole = ACCOUNT_ROLE_BY_POSITION[form.position] || form.payrollRole || 'teacher';
      const payload = {
        ...form,
        payrollRole: resolvedPayrollRole,
        gender: form.gender || null,
        birthDate: form.birthDate || null,
        idCard: String(form.idCard || '').trim(),
        idCardIssueDate: form.idCardIssueDate || null,
        idCardIssuePlace: String(form.idCardIssuePlace || '').trim(),
        socialInsuranceNumber: String(form.socialInsuranceNumber || '').trim(),
        taxCode: String(form.taxCode || '').trim(),
        hometown: String(form.hometown || '').trim(),
        ethnicity: String(form.ethnicity || 'Kinh').trim(),
        campus: String(form.campus || 'Cơ sở chính').trim(),
        departmentCode: form.departmentCode || resolveDepartmentCode('', form.position),
        departmentName: getDepartmentLabel(form.departmentCode, form.position),
        status: editingEmployee ? (form.status || editingEmployee.status || 'active') : 'active',
        notes: String(form.notes || '').trim(),
        ...(editingEmployee
          ? {
            releaseClassroomAssignments: Boolean(form.releaseClassroomAssignments),
            promotionNote: String(form.promotionNote || '').trim()
          }
          : {}),
        qualification: {
          degree: String(form.degree || '').trim(),
          major: String(form.major || '').trim(),
          institution: String(form.institution || '').trim(),
          pedagogicalCert: String(form.pedagogicalCert || '').trim(),
          certificatesNote: String(form.certificatesNote || '').trim(),
          ...(form.graduationYear ? { graduationYear: Number(form.graduationYear) } : {})
        },
        healthCheck: {
          status: form.healthStatus || '',
          lastCheckDate: form.healthLastCheckDate || null,
          expiryDate: form.healthExpiryDate || null,
          facility: String(form.healthFacility || '').trim()
        },
        familyInfo: {
          maritalStatus: form.maritalStatus || '',
          spouseName: String(form.spouseName || '').trim(),
          spousePhone: String(form.spousePhone || '').trim(),
          childrenCount: Number(form.childrenCount || 0),
          emergencyContactName: String(form.emergencyContactName || '').trim(),
          emergencyContactRelation: String(form.emergencyContactRelation || '').trim(),
          emergencyContactPhone: String(form.emergencyContactPhone || '').trim(),
          familyNote: String(form.familyNote || '').trim()
        },
        userId: form.accountMode === 'link_existing' || editingEmployee ? (form.userId || '') : '',
        ...(isCreatingAccountInline
          ? {
            createAccount: true,
            accountUsername: String(form.accountUsername || '').trim(),
            accountPassword: String(form.accountPassword || '123456'),
            accountRole: resolvedAccountRole
          }
          : {}),
        salaryConfig: {
          ...(editingEmployee?.salaryConfig || {}),
          ...(hideSalaryForViewer
            ? {}
            : {
              baseSalary: monthlySalary,
              positionAllowance: Math.max(0, Math.round(Number(form.positionAllowance || 0))),
              lunchAllowance: Math.max(0, Math.round(Number(form.lunchAllowance || 0))),
              lowMonthlySalaryConfirmed:
                monthlySalary > 0 && monthlySalary < LOW_MONTHLY_SALARY ? form.lowMonthlySalaryConfirmed : false
            }),
          bankAccount: {
            bankName: String(form.bankName || '').trim(),
            accountNumber: String(form.accountNumber || '').trim(),
            accountHolder: String(form.accountHolder || '').trim().toUpperCase()
          },
          standardWorkDays: Number(form.standardWorkDays)
        }
      };
      let savedRes;
      if (editingEmployee) savedRes = await updateEmployee(editingEmployee._id, payload);
      else savedRes = await createEmployee(payload);

      const savedEmployeeId = savedRes?.data?.data?._id || editingEmployee?._id;
      let mediaUploadWarn = '';

      if (savedEmployeeId && (pendingAvatarFile || pendingMediaQueue.length > 0)) {
        const uploadTasks = [];
        if (pendingAvatarFile) {
          const avatarFd = new FormData();
          avatarFd.append('category', 'AVATAR');
          avatarFd.append('title', `Ảnh thẻ — ${String(form.fullName || '').trim()}`);
          avatarFd.append('setAsAvatar', 'true');
          avatarFd.append('mediaFile', pendingAvatarFile);
          uploadTasks.push(uploadEmployeeMedia(savedEmployeeId, avatarFd));
        }
        for (const qItem of pendingMediaQueue) {
          const mediaFd = new FormData();
          mediaFd.append('category', qItem.category || 'OTHER');
          if (qItem.title) mediaFd.append('title', qItem.title);
          mediaFd.append('setAsAvatar', qItem.category === 'AVATAR' ? 'true' : 'false');
          mediaFd.append('mediaFile', qItem.file);
          uploadTasks.push(uploadEmployeeMedia(savedEmployeeId, mediaFd));
        }
        const results = await Promise.allSettled(uploadTasks);
        const failedCount = results.filter((r) => r.status === 'rejected').length;
        if (failedCount > 0) {
          mediaUploadWarn = ` (Lưu ý: ${failedCount} tệp đính kèm không tải lên được do sai định dạng hoặc vượt 15MB).`;
        }
      }

      if (pendingAvatarPreview) {
        URL.revokeObjectURL(pendingAvatarPreview);
      }
      const createdLoginSnapshot = isCreatingAccountInline
        ? {
          fullName: savedRes?.data?.data?.fullName || String(form.fullName || '').trim(),
          employeeCode: savedRes?.data?.data?.employeeCode || String(form.employeeCode || '').trim(),
          positionLabel: positionText[form.position] || form.position || '',
          username: String(form.accountUsername || '').trim(),
          password: String(form.accountPassword || '')
        }
        : null;

      setPendingAvatarFile(null);
      setPendingAvatarPreview('');
      setPendingMediaQueue([]);
      setShowForm(false);
      setFormError('');
      setEditingEmployee(null);
      setForm(emptyEmployeeForm);
      if (createdLoginSnapshot) {
        setCopiedHandover(false);
        setHandoverSummary(createdLoginSnapshot);
      }
      await load();
      setNotice({
        type: 'success',
        text: `${editingEmployee
          ? 'Đã cập nhật hồ sơ và dữ liệu đa phương tiện nhân sự.'
          : isCreatingAccountInline
            ? `Đã tạo đồng thời hồ sơ nhân sự và tài khoản đăng nhập @${String(form.accountUsername).trim()} thành công.`
            : 'Đã tạo hồ sơ nhân sự mới thành công.'
          }${mediaUploadWarn}`
      });
    } catch (err) {
      setFormError(err.response?.data?.message || 'Không thể lưu hồ sơ nhân viên.');
    } finally {
      setSaving(false);
    }
  };

  const resetMediaDrafts = useCallback(() => {
    setPendingAvatarFile(null);
    setPendingAvatarPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
    setPendingMediaQueue([]);
    setDraftMediaCategory('DEGREE_CERT');
    setDraftMediaTitle('');
  }, []);

  const closeEmployeeFormModal = useCallback(() => {
    if (saving) return;
    resetMediaDrafts();
    setShowForm(false);
    setEditingEmployee(null);
    setForm(emptyEmployeeForm);
    setFormError('');
  }, [resetMediaDrafts, saving]);

  const openEmployeeForm = (employee = null, account = null, initialSection = 'identity') => {
    resetMediaDrafts();
    setFormError('');
    setModalSection(initialSection || 'identity');
    const populatedAccount = employee?.userId && typeof employee.userId === 'object' ? employee.userId : null;
    const linkedAccount = account || staffAccounts.find((item) => String(item._id) === String(populatedAccount?._id || employee?.userId)) || populatedAccount;
    const fam = employee?.familyInfo || linkedAccount?.profile?.familyInfo || {};
    const qual = employee?.qualification || {};
    const health = employee?.healthCheck || {};
    const bank = employee?.salaryConfig?.bankAccount || {};
    setEditingEmployee(employee);
    setShowInitialPassword(false);
    const suggestedCode = !employee && !linkedAccount ? suggestNextSequentialEmployeeCode(employees) : '';
    const initialPos = employee?.position || linkedAccount?.employeeInfo?.position || linkedAccount?.suggestedPosition || '';
    const rawInitialDept = employee?.departmentCode || employee?.departmentName || linkedAccount?.employeeInfo?.departmentCode || '';
    setForm({
      accountMode: employee || linkedAccount ? 'link_existing' : 'create_new',
      accountUsername: '',
      accountPassword: '12345678',
      accountRole: linkedAccount?.role || 'teacher',
      usernameTouched: false,
      userId: String(linkedAccount?._id || employee?.userId?._id || employee?.userId || ''),
      employeeCode: employee?.employeeCode || linkedAccount?.employeeInfo?.employeeId || suggestedCode,
      fullName: employee?.fullName || linkedAccount?.profile?.fullName || '',
      gender: employee?.gender || linkedAccount?.profile?.gender || '',
      birthDate: profileDate(employee?.birthDate || linkedAccount?.profile?.birthDate),
      ethnicity: employee?.ethnicity || linkedAccount?.profile?.ethnicity || 'Kinh',
      hometown: employee?.hometown || linkedAccount?.profile?.hometown || '',
      idCard: employee?.idCard || linkedAccount?.profile?.idCard || '',
      idCardIssueDate: profileDate(employee?.idCardIssueDate || linkedAccount?.profile?.idCardIssueDate),
      idCardIssuePlace: employee?.idCardIssuePlace || linkedAccount?.profile?.idCardIssuePlace || '',
      socialInsuranceNumber: employee?.socialInsuranceNumber || '',
      taxCode: employee?.taxCode || '',
      phone: employee?.phone || linkedAccount?.profile?.phone || '',
      email: employee?.email || linkedAccount?.profile?.email || '',
      address: employee?.address || linkedAccount?.profile?.address || '',
      campus: employee?.campus || campusOptions[0] || 'Cơ sở chính',
      departmentCode: rawInitialDept || initialPos ? resolveDepartmentCode(rawInitialDept, initialPos) : '',
      status: employee?.status || 'active',
      degree: qual.degree || '',
      major: qual.major || '',
      institution: qual.institution || '',
      graduationYear: qual.graduationYear || '',
      pedagogicalCert: qual.pedagogicalCert || '',
      certificatesNote: qual.certificatesNote || '',
      healthStatus: health.status || '',
      healthLastCheckDate: profileDate(health.lastCheckDate),
      healthExpiryDate: profileDate(health.expiryDate),
      healthFacility: health.facility || '',
      notes: employee?.notes || '',
      maritalStatus: fam.maritalStatus || '',
      spouseName: fam.spouseName || '',
      spousePhone: fam.spousePhone || '',
      childrenCount: fam.childrenCount ?? 0,
      emergencyContactName: fam.emergencyContactName || '',
      emergencyContactRelation: fam.emergencyContactRelation || '',
      emergencyContactPhone: fam.emergencyContactPhone || '',
      familyNote: fam.familyNote || '',
      startDate: profileDate(employee?.startDate),
      contractType: employee?.contractType || '',
      contractNumber: employee?.contractNumber || '',
      contractSignedDate: profileDate(employee?.contractSignedDate),
      contractStartDate: profileDate(employee?.contractStartDate),
      endDate: profileDate(employee?.endDate),
      position: initialPos,
      payrollRole: linkedAccount?.role
        ? payrollRoleFromAccountRole(linkedAccount.role)
        : (employee?.payrollRole || linkedAccount?.suggestedPayrollRole || 'teacher'),
      baseSalary: employee?.salaryConfig?.baseSalary ?? linkedAccount?.employeeInfo?.baseSalary ?? '',
      positionAllowance: employee?.salaryConfig?.positionAllowance ?? 0,
      lunchAllowance: employee?.salaryConfig?.lunchAllowance ?? 0,
      bankName: bank.bankName || '',
      accountNumber: bank.accountNumber || '',
      accountHolder: bank.accountHolder || '',
      salaryUnit: 'monthly',
      standardWorkDays: employee?.salaryConfig?.standardWorkDays || 26,
      lowMonthlySalaryConfirmed: employee?.salaryConfig?.lowMonthlySalaryConfirmed === true,
      releaseClassroomAssignments: true,
      promotionNote: ''
    });
    setShowForm(true);
  };

  const chooseStaffAccount = (userId) => {
    const account = staffAccounts.find((item) => String(item._id) === String(userId));
    setForm((current) => ({
      ...current,
      userId,
      employeeCode: current.employeeCode || account?.employeeInfo?.employeeId || '',
      fullName: account?.profile?.fullName || current.fullName,
      phone: account?.profile?.phone || current.phone,
      email: account?.profile?.email || current.email,
      position: account?.employeeInfo?.position || account?.suggestedPosition || current.position,
      payrollRole: account?.suggestedPayrollRole || payrollRoleFromAccountRole(account?.role),
      baseSalary: current.baseSalary || account?.employeeInfo?.baseSalary || '',
      lowMonthlySalaryConfirmed: false
    }));
  };

  const unlinkedAccounts = staffAccounts.filter((account) => !account.employeeProfile);

  const synchronizeStaffAccounts = async () => {
    if (!unlinkedAccounts.length || syncingStaff) return;
    if (!(await confirmAction(`Tạo và liên kết hồ sơ nhân sự cho ${unlinkedAccounts.length} tài khoản nội bộ đang hoạt động? Phụ huynh không bao giờ được đưa vào bảng lương.`))) return;
    setSyncingStaff(true);
    try {
      const response = await syncStaffAccounts();
      await load();
      const needsSalary = (response.data.data?.created || []).filter((item) => !item.salaryConfigured).length;
      setNotice({
        type: 'success',
        text: `${response.data.message}.${needsSalary ? ` Có ${needsSalary} hồ sơ cần thiết lập mức lương trước khi tính lương.` : ''}`
      });
    } catch (err) {
      setNotice({ type: 'error', text: err.response?.data?.message || 'Không thể đồng bộ tài khoản nội bộ.' });
    } finally {
      setSyncingStaff(false);
    }
  };

  const handleApproveCorrection = async (id) => {
    if (processingCorrectionId || rejectSaving) return;
    if (!(await confirmAction('Bạn có chắc chắn muốn duyệt đơn chấm công bù này?'))) return;
    setProcessingCorrectionId(String(id));
    try {
      const request = pendingCorrections.find((item) => item._id === id);
      await approveCorrection(id, request?.version);
      // NOTE: Chỉ gọi `recalculateAttendance` khi tài khoản là `admin` hoặc `principal` để tránh phát sinh lỗi 403 trong Nhật ký Kiểm toán với `hr` (backend đã tự tính lại cho nhân sự đó).
      if (request?.workDate && ['admin', 'principal'].includes(role)) {
        const ymd = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Ho_Chi_Minh',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).format(new Date(request.workDate));
        await recalculateAttendance(ymd).catch(() => { });
      }
      await load();
      setNotice({ type: 'success', text: 'Đã duyệt đơn chấm công bù và cập nhật ngay vào bảng công.' });
    } catch (err) {
      setNotice({ type: 'error', text: err.response?.data?.message || 'Lỗi khi duyệt đơn chấm công.' });
    } finally {
      setProcessingCorrectionId('');
    }
  };

  const openRejectCorrectionModal = (id) => {
    const request = pendingCorrections.find((item) => item._id === id);
    if (!request) return;
    setRejectingCorrection(request);
    setRejectReason('');
    setRejectError('');
  };

  const submitRejectCorrection = async (event) => {
    event.preventDefault();
    if (!rejectingCorrection || rejectSaving) return;
    const cleanReason = rejectReason.trim();
    if (cleanReason.length < 5) {
      setRejectError('Vui lòng nhập lý do từ chối ít nhất 5 ký tự.');
      return;
    }
    setRejectSaving(true);
    setRejectError('');
    try {
      await rejectCorrection(rejectingCorrection._id, rejectingCorrection.version, cleanReason);
      setRejectingCorrection(null);
      setRejectReason('');
      await load();
      setNotice({ type: 'success', text: 'Đã từ chối đơn chấm công bù.' });
    } catch (err) {
      setRejectError(err.response?.data?.message || 'Lỗi khi từ chối đơn chấm công.');
    } finally {
      setRejectSaving(false);
    }
  };

  const handleCopyHandoverInfo = async () => {
    if (!handoverSummary) return;
    const content = [
      'PHIẾU BÀN GIAO TÀI KHOẢN NHÂN SỰ MỚI',
      `Họ và tên: ${handoverSummary.fullName}`,
      `Mã nhân viên: ${handoverSummary.employeeCode || '—'}`,
      ...(handoverSummary.positionLabel ? [`Chức vụ: ${handoverSummary.positionLabel}`] : []),
      `Tên đăng nhập: ${handoverSummary.username}`,
      `Mật khẩu khởi tạo: ${handoverSummary.password}`
    ].join('\n');
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(content);
      } else {
        const area = document.createElement('textarea');
        area.value = content;
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
      }
      setCopiedHandover(true);
    } catch {
      setNotice({ type: 'error', text: 'Không thể tự động sao chép, vui lòng bôi đen để chép thông tin.' });
    }
  };

  const handleRecalculateAttendance = async () => {
    if (recalculatingDate) return;
    if (!selectedRecalcDate) {
      (await alertDialog('Vui lòng chọn ngày cần tính lại chấm công.'));
      return;
    }
    if (!(await confirmAction(`Bạn có chắc chắn muốn tính lại dữ liệu chấm công ngày ${selectedRecalcDate}?`))) return;
    setRecalculatingDate(true);
    try {
      await recalculateAttendance(selectedRecalcDate);
      await load();
      setNotice({ type: 'success', text: `Đã tính lại công ngày ${selectedRecalcDate} thành công.` });
    } catch (err) {
      setNotice({ type: 'error', text: err.response?.data?.message || 'Lỗi khi tính lại chấm công.' });
    } finally {
      setRecalculatingDate(false);
    }
  };

  const openProfileHistory = async (employee) => {
    try {
      const response = await getEmployeeHistory(employee._id);
      setProfileHistory({ employee, records: response.data.data || [], createdAt: response.data.createdAt });
    } catch (error) {
      setNotice({ type: 'error', text: error.response?.data?.message || 'Không thể tải lịch sử hồ sơ.' });
    }
  };

  const duplicatePairCount = useMemo(() => {
    const activeList = employees.filter((e) => e.status !== 'resigned');
    const unlinked = activeList.filter((e) => !e.userId);
    const linked = activeList.filter((e) => Boolean(e.userId));
    const usedIds = new Set();
    let count = 0;
    const normText = (v) => String(v || '').trim().toLowerCase();
    const normPhone = (v) => String(v || '').replace(/\D/g, '');
    for (const lk of linked) {
      const uCode = String(lk.userId?.username || '').trim().toUpperCase();
      const lPhone = normPhone(lk.phone);
      const lName = normText(lk.fullName);
      const matched = unlinked.find((ul) => {
        if (usedIds.has(ul._id)) return false;
        const cCode = String(ul.employeeCode || '').trim().toUpperCase();
        if (uCode && cCode && cCode === uCode) return true;
        if (lPhone.length >= 8 && normPhone(ul.phone) === lPhone && lName && normText(ul.fullName) === lName) return true;
        return Boolean(lName && normText(ul.fullName) === lName && !(Number(lk.salaryConfig?.baseSalary) > 0) && Number(ul.salaryConfig?.baseSalary) > 0);
      });
      if (matched) {
        usedIds.add(matched._id);
        count += 1;
      }
    }
    return count;
  }, [employees]);

  const handleMergeDuplicates = async () => {
    if (mergingDuplicates) return;
    if (!(await confirmAction(`Hệ thống sẽ gộp ${duplicatePairCount} cặp hồ sơ nhân sự bị trùng SĐT/Họ tên (giữ nguyên mã NV gốc, mức lương, hợp đồng và tài khoản đăng nhập). Tiếp tục?`))) return;
    setMergingDuplicates(true);
    try {
      const response = await mergeDuplicateEmployees();
      await load();
      setEmpPage(1);
      setNotice({ type: 'success', text: response.data?.message || 'Đã gộp các hồ sơ nhân sự trùng lặp.' });
    } catch (err) {
      setNotice({ type: 'error', text: err.response?.data?.message || 'Không thể gộp hồ sơ trùng lặp.' });
    } finally {
      setMergingDuplicates(false);
    }
  };

  const availableFilterCampuses = useMemo(() => {
    const seen = new Set();
    const list = [];
    const pushCampus = (raw) => {
      const clean = String(raw || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    campusOptions.forEach(pushCampus);
    employees.forEach((emp) => pushCampus(emp?.campus || 'Cơ sở chính'));
    if (!list.length) pushCampus('Cơ sở chính');
    return list;
  }, [campusOptions, employees]);

  const empCountsByCampus = useMemo(() => {
    const map = new Map();
    employees.forEach((emp) => {
      const cName = String(emp.campus || 'Cơ sở chính').trim().toLowerCase();
      map.set(cName, (map.get(cName) || 0) + 1);
    });
    return map;
  }, [employees]);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return employees.filter((item) => {
      if (campusFilter !== 'all') {
        const empCampus = String(item.campus || 'Cơ sở chính').trim().toLowerCase();
        if (empCampus !== campusFilter.toLowerCase()) return false;
      }
      const effectiveRole = item.userId?.role ? payrollRoleFromAccountRole(item.userId.role) : item.payrollRole;
      if (roleFilter !== 'all' && effectiveRole !== roleFilter) return false;
      if (departmentFilter !== 'all') {
        const empDeptCode = resolveDepartmentCode(
          item.departmentCode || item.departmentName || item.departmentId?.name,
          item.position
        );
        if (empDeptCode !== departmentFilter) return false;
      }
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (accountFilter === 'linked' && !item.userId) return false;
      if (accountFilter === 'unlinked' && item.userId) return false;
      if (!q) return true;
      return (
        String(item.fullName || '').toLowerCase().includes(q) ||
        String(item.employeeCode || '').toLowerCase().includes(q) ||
        String(item.phone || '').toLowerCase().includes(q) ||
        String(item.email || '').toLowerCase().includes(q) ||
        String(item.userId?.username || '').toLowerCase().includes(q)
      );
    });
  }, [employees, campusFilter, searchQuery, roleFilter, departmentFilter, statusFilter, accountFilter]);

  const EMP_PAGE_SIZE = 12;
  const currentEmpPage = Math.min(empPage, Math.max(1, Math.ceil(filteredEmployees.length / EMP_PAGE_SIZE)));
  const pagedEmployees = useMemo(
    () => filteredEmployees.slice((currentEmpPage - 1) * EMP_PAGE_SIZE, currentEmpPage * EMP_PAGE_SIZE),
    [filteredEmployees, currentEmpPage]
  );
  const hasActiveEmpFilters = Boolean(
    searchQuery.trim() ||
    campusFilter !== 'all' ||
    roleFilter !== 'all' ||
    departmentFilter !== 'all' ||
    statusFilter !== 'all' ||
    accountFilter !== 'all'
  );

  const activeCount = employees.filter((item) => item.status === 'active').length;

  const resolveDisplayPosition = (item) => {
    if (item.userId?.role === 'admin') {
      if (item.position === 'campus_admin' || isBranchLockedUser(item.userId)) return 'Admin Phân hiệu';
      return item.position === 'vice_principal' ? 'Phó hiệu trưởng (QT)' : 'Quản trị trường';
    }
    return positionText[item.position] || item.position || 'Nhân viên';
  };

  // Gom 9 tab rời rạc xuống đúng 4 nhóm chức năng chính để giao diện gọn trong 1 màn hình (1366x768 & Mobile)
  const hrNavGroups = [
    {
      id: 'roster',
      label: '1. Hồ sơ & Phân công',
      icon: 'users',
      subTabs: [
        ['employees', `Hồ sơ nhân sự (${employees.length})`, 'users'],
        ...(canReviewHr ? [['staffing', 'Phân công & Lịch dạy', 'classes']] : []),
        ...(canManageHr && hasStudentTransfer ? [['transfers', 'Chuyển lớp học sinh', 'students']] : [])
      ]
    },
    ...(hasTimekeeping
      ? [
        {
          id: 'timekeeping_hub',
          label: '2. Chấm công & Thiết bị',
          icon: 'clock',
          subTabs: [
            ['timekeeping', 'Chấm công ngày', 'clock'],
            ...(canReviewHr ? [['devices', 'Máy chấm công', 'shield']] : [])
          ]
        }
      ]
      : []),
    ...(canReviewHr || hasTimekeeping
      ? [
        {
          id: 'approvals',
          label: `3. Đơn bù công & Nghỉ phép${pendingCorrections.length ? ` (${pendingCorrections.length})` : ''}`,
          icon: 'calendar',
          subTabs: [
            ...(hasTimekeeping ? [['corrections', `Đơn bù công (${pendingCorrections.length})`, 'clock']] : []),
            ...(canReviewHr ? [['leave', 'Đơn nghỉ phép', 'calendar']] : [])
          ]
        }
      ]
      : []),
    ...((canManageHr && hasNotifications) || canReviewHr
      ? [
        {
          id: 'logs',
          label: '4. Thông báo & Nhật ký',
          icon: 'fileText',
          subTabs: [
            ...(canManageHr && hasNotifications ? [['internal', 'Thông báo nội bộ', 'bell']] : []),
            ...(canReviewHr ? [['audit', 'Nhật ký & Quyền dữ liệu', 'fileText']] : [])
          ]
        }
      ]
      : [])
  ].filter((g) => g.subTabs.length > 0);

  const activeHrGroup =
    hrNavGroups.find((g) => g.subTabs.some(([subKey]) => subKey === tab)) || hrNavGroups[0];

  return (
    <AppShell
      title={isBranchLocked ? 'Nhân sự Phân hiệu' : 'Quản trị Nhân sự'}
      actions={(
        <div className="toolbar-buttons">
          <button type="button" className="button button-secondary" onClick={load} disabled={loading}>
            <Icon name="refresh" size={15} /> Làm mới
          </button>
          {canOperateHr && tab === 'employees' && (
            <button type="button" className="button button-primary" onClick={() => openEmployeeForm()}>
              <Icon name="plus" size={15} /> Thêm nhân sự
            </button>
          )}
        </div>
      )}
    >
      <section className="hr-workspace">
        {notice && (
          <div className={notice.type === 'error' ? 'form-error' : 'timekeeping-notice success'} role={notice.type === 'error' ? 'alert' : 'status'}>
            <Icon name={notice.type === 'error' ? 'alertCircle' : 'check'} size={16} />
            <span>{notice.text}</span>
          </div>
        )}

        {/* Thanh điều hướng 4 nhóm chính + chỉ số nhanh trên 1 dải gọn */}
        <nav className="timekeeping-hub" aria-label="4 nhóm quản trị nhân sự" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div className="timekeeping-hub-tabs" role="tablist" style={{ flex: '1 1 auto' }}>
              {hrNavGroups.map((grp) => {
                const isGrpActive = activeHrGroup?.id === grp.id;
                return (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isGrpActive}
                    key={grp.id}
                    className={isGrpActive ? 'active' : ''}
                    onClick={() => changeTab(grp.subTabs[0][0])}
                  >
                    <Icon name={grp.icon} size={16} />
                    <span>{grp.label}</span>
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 12.5, padding: '4px 6px' }}>
              <span style={{ padding: '4px 10px', borderRadius: 999, background: '#F2FCE2', border: '1px solid #BCE784', fontWeight: 700, color: '#166534' }}>
                Đang làm: {activeCount}/{employees.length}
              </span>
              {pendingCorrections.length > 0 && (
                <button
                  type="button"
                  onClick={() => changeTab('corrections')}
                  style={{ padding: '4px 10px', borderRadius: 999, background: '#FEF3C7', border: '1px solid #FCD34D', fontWeight: 800, color: '#92400E', cursor: 'pointer', fontSize: 12.5 }}
                >
                  Chờ duyệt bù công: {pendingCorrections.length}
                </button>
              )}
            </div>
          </div>

          {activeHrGroup && activeHrGroup.subTabs.length > 1 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: '8px 4px 2px' }}>
              {activeHrGroup.subTabs.map(([subKey, subLabel, subIcon]) => (
                <button
                  key={subKey}
                  type="button"
                  onClick={() => changeTab(subKey)}
                  className={tab === subKey ? 'button button-primary' : 'button button-secondary'}
                  style={{ minHeight: 32, padding: '4px 12px', fontSize: 12.5, borderRadius: 999 }}
                >
                  <Icon name={subIcon} size={13} />
                  <span>{subLabel}</span>
                </button>
              ))}
            </div>
          )}
        </nav>

        {tab === 'employees' && (
          <section className="content-card student-list-card">
            <div className="list-toolbar" style={{ paddingBottom: 8 }}>
              <div>
                <h2 style={{ margin: 0 }}>Danh sách Nhân sự ({filteredEmployees.length})</h2>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                {!isVicePrincipalUser && (
                  <button
                    type="button"
                    data-no-progress="true"
                    className={`hr-privacy-toggle-btn ${showSensitiveTable ? 'is-revealed' : ''}`}
                    onClick={() => {
                      const willReveal = !showSensitiveTable;
                      setShowSensitiveTable(willReveal);
                      setRevealedRowIds(new Set());
                      if (willReveal) {
                        logSensitiveHrAccess({ scope: 'table' }).catch(() => { });
                      }
                    }}
                  >
                    <Icon name={showSensitiveTable ? 'eyeOff' : 'eye'} size={15} />
                    {hideSalaryForViewer
                      ? (showSensitiveTable ? 'Ẩn SĐT & CCCD (***)' : 'Hiện SĐT & CCCD')
                      : (showSensitiveTable ? 'Ẩn lương & SĐT (***)' : 'Hiện lương & SĐT')}
                  </button>
                )}
              </div>
            </div>

            <div className="student-filters">
              <label className="search-box">
                <Icon name="search" size={16} />
                <input
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setEmpPage(1);
                  }}
                  placeholder="Tìm theo họ tên, mã nhân viên, SĐT, email hoặc tài khoản..."
                />
              </label>
              {!isBranchLocked && (
                <select
                  aria-label="Lọc theo phân hiệu / cơ sở làm việc"
                  value={campusFilter}
                  onChange={(e) => {
                    setCampusFilter(e.target.value);
                    setEmpPage(1);
                  }}
                >
                  <option value="all">Tất cả phân hiệu ({employees.length})</option>
                  {availableFilterCampuses.map((cpName) => {
                    const count = empCountsByCampus.get(cpName.toLowerCase()) || 0;
                    return (
                      <option key={cpName} value={cpName}>
                        {cpName} ({count})
                      </option>
                    );
                  })}
                </select>
              )}
              <select
                aria-label="Lọc theo bộ phận chuyên môn"
                value={departmentFilter}
                onChange={(e) => {
                  setDepartmentFilter(e.target.value);
                  setEmpPage(1);
                }}
              >
                <option value="all">Tất cả bộ phận</option>
                <option value="BOARD_OF_DIRECTORS">Ban Giám hiệu</option>
                <option value="NURSERY_BLOCK">Tổ Nhà trẻ</option>
                <option value="KINDERGARTEN_BLOCK">Tổ Mẫu giáo</option>
                <option value="SUBJECT_COORDINATION">Tổ Chuyên môn &amp; Sự kiện</option>
                <option value="FINANCE_ACCOUNTING">Tổ Tài chính – Kế toán</option>
                <option value="HR_ADMINISTRATION">Tổ Nhân sự – Hành chính</option>
                <option value="BOARDING_KITCHEN">Tổ Bếp ăn Bán trú</option>
                <option value="HEALTH_MEDICAL">Tổ Y tế</option>
                <option value="SECURITY_OPERATIONS">Tổ An ninh &amp; Vận hành</option>
              </select>
              <select
                value={roleFilter}
                onChange={(e) => {
                  setRoleFilter(e.target.value);
                  setEmpPage(1);
                }}
              >
                <option value="all">Tất cả nhóm vai trò</option>
                <option value="principal">Ban giám hiệu / Quản trị</option>
                <option value="teacher">Giáo viên</option>
                <option value="accountant">Kế toán</option>
                <option value="chef">Nhân viên bếp</option>
                <option value="guard">Bảo vệ &amp; Vận hành</option>
                <option value="hr">Nhân sự (HR)</option>
              </select>
              <select
                value={accountFilter}
                onChange={(e) => {
                  setAccountFilter(e.target.value);
                  setEmpPage(1);
                }}
              >
                <option value="all">Tất cả liên kết TK</option>
                <option value="linked">Đã gắn tài khoản</option>
                <option value="unlinked">Chưa gắn tài khoản</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setEmpPage(1);
                }}
              >
                <option value="all">Tất cả trạng thái</option>
                <option value="active">Đang làm việc</option>
                <option value="on_leave">Đang nghỉ phép</option>
                <option value="resigned">Đã nghỉ việc</option>
              </select>
              {hasActiveEmpFilters && (
                <button
                  type="button"
                  className="button button-secondary"
                  data-no-progress="true"
                  onClick={() => {
                    setSearchQuery('');
                    setCampusFilter('all');
                    setDepartmentFilter('all');
                    setRoleFilter('all');
                    setAccountFilter('all');
                    setStatusFilter('all');
                    setEmpPage(1);
                  }}
                >
                  Xóa lọc
                </button>
              )}
            </div>

            <div style={{ padding: '12px 22px 0' }}>
              <CampusFilterBar
                campuses={declaredCampuses.length > 1 ? declaredCampuses : availableFilterCampuses}
                selectedCampus={campusFilter}
                onSelectCampus={(next) => {
                  setCampusFilter(next);
                  setEmpPage(1);
                }}
                countsByCampus={empCountsByCampus}
                totalCount={employees.length}
                canManageCampuses={role === 'admin'}
                compact
              />
            </div>

            {canReviewHr && duplicatePairCount > 0 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '12px',
                  margin: '14px 22px 4px',
                  padding: '12px 16px',
                  borderRadius: '12px',
                  border: '1px solid #fde68a',
                  background: '#fffbeb',
                  color: '#92400e',
                  fontSize: '13px'
                }}
              >
                <span>
                  Phát hiện <strong>{duplicatePairCount} cặp hồ sơ nhân sự trùng nhau</strong> (giữa hồ sơ lương gốc và tài khoản mới đồng bộ). Bấm để hợp nhất giữ nguyên lương, hợp đồng &amp; tài khoản.
                </span>
                <button
                  type="button"
                  className="button button-primary"
                  disabled={mergingDuplicates}
                  onClick={handleMergeDuplicates}
                >
                  {mergingDuplicates ? 'Đang gộp hồ sơ...' : `Gộp ${duplicatePairCount} cặp hồ sơ trùng`}
                </button>
              </div>
            )}

            {loading ? (
              <div className="inline-loader">Đang tải danh sách nhân sự...</div>
            ) : (
              <>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>MÃ NV</th>
                        <th>HỌ TÊN &amp; LIÊN HỆ</th>
                        <th>TÀI KHOẢN</th>
                        <th>CHỨC DANH / TỔ BỘ PHẬN</th>
                        <th>HỢP ĐỒNG &amp; HỒ SƠ</th>
                        {!hideSalaryForViewer && <th>LƯƠNG CƠ BẢN</th>}
                        <th>TRẠNG THÁI</th>
                        {canViewHrDetail && <th>THAO TÁC</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {pagedEmployees.length ? pagedEmployees.map((item) => {
                        const effectiveRole = item.userId?.role ? payrollRoleFromAccountRole(item.userId.role) : item.payrollRole;
                        const baseSalary = Number(item.salaryConfig?.baseSalary || 0);
                        const isRowRevealed = !isVicePrincipalUser && (showSensitiveTable || revealedRowIds.has(String(item._id)));
                        const mediaCount = item.mediaAttachments?.length || 0;
                        const deptLabel = item.departmentName || getDepartmentLabel(item.departmentCode, item.position);
                        return (
                          <tr key={item._id}>
                            <td><strong>{item.employeeCode || '—'}</strong></td>
                            <td>
                              <div className="hr-emp-row-cell">
                                <EmployeeAvatar employee={item} />
                                <div>
                                  <strong>{item.fullName || 'Chưa cập nhật tên'}</strong>
                                  <small style={{ display: 'block', color: '#475569' }}>
                                    {formatMaskedPhone(item.phone, isRowRevealed, 'Chưa có SĐT')}
                                    {item.email ? ` · ${formatMaskedEmail(item.email, isRowRevealed)}` : ''}
                                  </small>
                                  {(item.idCard || item.birthDate) && (
                                    <small style={{ display: 'block', color: '#64748b' }}>
                                      {item.idCard ? `CCCD: ${formatMaskedCode(item.idCard, isRowRevealed)}` : ''}
                                      {item.idCard && item.birthDate ? ' · ' : ''}
                                      {item.birthDate ? `NS: ${new Date(item.birthDate).toLocaleDateString('vi-VN')}` : ''}
                                    </small>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td>
                              {item.userId ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                                  <strong>@{item.userId.username}</strong>
                                  <small style={{ display: 'block' }}>{roleText[item.userId.role] || item.userId.role}</small>
                                  {item.userId.status && item.userId.status !== 'active' && (
                                    <AccountStatusBadge status={item.userId.status} compact />
                                  )}
                                </div>
                              ) : (
                                <span className="account-unlinked">Chưa liên kết</span>
                              )}
                            </td>
                            <td>
                              <strong>{resolveDisplayPosition(item)}</strong>
                              <small style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', color: '#334155', marginTop: 2 }}>
                                <span>{deptLabel || payrollRoleText[effectiveRole] || payrollRoleText.teacher}</span>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                                  · <Icon name="mapPin" size={13} /> {item.campus || 'Cơ sở chính'}
                                </span>
                              </small>
                            </td>
                            <td>
                              <div>{contractTypeText[item.contractType] || 'Chưa cập nhật'}</div>
                              <small style={{ display: 'block', color: '#64748b' }}>
                                {item.startDate ? `Vào làm: ${new Date(item.startDate).toLocaleDateString('vi-VN')}` : 'Chưa ghi ngày vào'}
                                {mediaCount > 0 ? ` · ${mediaCount} tệp` : ''}
                              </small>
                            </td>
                            {!hideSalaryForViewer && (
                              <td>
                                {baseSalary > 0 ? (
                                  isRowRevealed ? (
                                    <strong>{money(baseSalary)}</strong>
                                  ) : (
                                    <span className="hr-masked-pill" title="Đang ẩn bảo mật — bấm biểu tượng con mắt để xem">
                                      {formatMaskedMoney(baseSalary, false)}
                                    </span>
                                  )
                                ) : (
                                  <span style={{ color: '#b45309', fontSize: '12px', fontWeight: 600 }}>Chưa thiết lập</span>
                                )}
                              </td>
                            )}
                            <td>
                              <span className={`student-status ${item.status === 'active' ? 'enrolled' : item.status === 'resigned' ? 'withdrawn' : 'temporarily_absent'}`}>
                                {statusText[item.status] || 'Đang làm việc'}
                              </span>
                            </td>
                            {canViewHrDetail && (
                              <td>
                                <div className="classroom-actions" style={{ alignItems: 'center' }}>
                                  {!isVicePrincipalUser && !showSensitiveTable && (
                                    <button
                                      type="button"
                                      data-no-progress="true"
                                      className={`hr-row-eye-btn ${revealedRowIds.has(String(item._id)) ? 'active' : ''}`}
                                      onClick={() => toggleRowSensitive(item)}
                                      title={revealedRowIds.has(String(item._id)) ? 'Ẩn lại lương & SĐT dòng này' : 'Xem nhanh lương & SĐT dòng này'}
                                    >
                                      <Icon name={revealedRowIds.has(String(item._id)) ? 'eyeOff' : 'eye'} size={15} />
                                    </button>
                                  )}
                                  <button type="button" className="button button-secondary" onClick={() => openProfileHistory(item)}>
                                    Chi tiết
                                  </button>
                                  {canOperateHr && item.status !== 'resigned' && !isExecutiveOrProtectedForHr(item) && (
                                    <button type="button" className="button button-secondary department-edit" onClick={() => openEmployeeForm(item)}>
                                      Sửa
                                    </button>
                                  )}
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      }) : (
                        <tr>
                          <td colSpan={(canViewHrDetail ? 8 : 7) - (hideSalaryForViewer ? 1 : 0)} className="history-empty">
                            Không tìm thấy hồ sơ nhân sự phù hợp.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <StudentPagination
                  total={filteredEmployees.length}
                  page={currentEmpPage}
                  pageSize={EMP_PAGE_SIZE}
                  onChange={setEmpPage}
                  itemLabel="nhân sự"
                />
              </>
            )}

            {canOperateHr && (
              <HrAccountSeparationPanel
                unlinkedAccounts={unlinkedAccounts}
                operationalAdmins={operationalAdmins}
                roleText={roleText}
                syncingStaff={syncingStaff}
                onSyncStaff={synchronizeStaffAccounts}
                onSetupIndividual={(account) => openEmployeeForm(null, account)}
              />
            )}
          </section>
        )}

        {tab === 'staffing' && canReviewHr && <StaffingPanel employees={employees} initialDate={staffingDate} />}
        {tab === 'transfers' && canManageHr && <StudentTransferPanel />}
        {tab === 'internal' && canManageHr && <InternalCommunicationPanel />}
        {tab === 'audit' && canReviewHr && <HrAuditJournalPanel />}
        {tab === 'leave' && canReviewHr && (
          <EmployeeLeavePanel
            canApprove={canReviewHr}
            onOpenStaffing={(date) => { setStaffingDate(date); changeTab('staffing'); }}
          />
        )}

        {tab === 'timekeeping' && (
          <div className="timekeeping-management-container">
            {pendingCorrections.length > 0 && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  flexWrap: 'wrap',
                  padding: '10px 14px',
                  marginBottom: 12,
                  borderRadius: 12,
                  background: '#FFFBEB',
                  border: '1px solid #FCD34D',
                  fontSize: 13
                }}
              >
                <strong style={{ color: '#92400E' }}>
                  Có {pendingCorrections.length} đơn bù công đang chờ phê duyệt
                </strong>
                <button type="button" className="button button-primary" style={{ padding: '5px 12px', fontSize: 12.5 }} onClick={() => changeTab('corrections')}>
                  Mở duyệt đơn bù công →
                </button>
              </div>
            )}
            {canReviewHr && <DailyTimekeepingPanel />}
            {['admin', 'principal'].includes(role) && (
              <section className="content-card" style={{ marginTop: 14, padding: '14px 18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div>
                    <strong style={{ fontSize: 14 }}>Tính lại ngày chấm công đã chốt</strong>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <input
                      type="date"
                      value={selectedRecalcDate}
                      onChange={(e) => setSelectedRecalcDate(e.target.value)}
                      style={{ padding: '6px 10px', border: '1px solid #ddd', borderRadius: 8 }}
                    />
                    <button type="button" className="button button-primary" disabled={recalculatingDate} onClick={handleRecalculateAttendance}>
                      <Icon name="refresh" size={15} /> {recalculatingDate ? 'Đang tính...' : 'Tính lại công'}
                    </button>
                  </div>
                </div>
              </section>
            )}
          </div>
        )}

        {tab === 'corrections' && (
          <div className="timekeeping-management-container">
            <section className="content-card student-list-card">
              <div className="card-heading">
                <div>
                  <p className="card-kicker">PHÊ DUYỆT CHẤM CÔNG</p>
                  <h2>Đơn bù công chờ duyệt ({pendingCorrections.length})</h2>
                </div>
              </div>
              {pendingCorrections.length === 0 ? (
                <div className="empty-state"><strong>Không có đơn chấm công bù chờ duyệt</strong></div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>NHÂN VIÊN</th>
                        <th>NGÀY CẦN BÙ</th>
                        <th>GIỜ ĐỀ NGHỊ</th>
                        <th>LÝ DO</th>
                        {canApproveTimekeeping && <th>THAO TÁC</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {pendingCorrections.map((req) => (
                        <tr key={req._id}>
                          <td><strong>{req.employeeName}</strong></td>
                          <td>{new Date(req.workDate).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</td>
                          <td><span className="badge-time">{req.requestedTime || req.requestedCheckInTime || '—'}</span></td>
                          <td>{req.reason}</td>
                          {canApproveTimekeeping && (
                            <td>
                              {isCorrectionProtectedForHr(req) ? (
                                <span style={{ fontSize: 12.5, color: '#64748b', fontWeight: 600 }}>
                                  Chờ BGH / Quản trị duyệt
                                </span>
                              ) : (
                                <div className="leave-actions">
                                  <button
                                    type="button"
                                    className="button button-primary"
                                    disabled={Boolean(processingCorrectionId) || rejectSaving}
                                    onClick={() => handleApproveCorrection(req._id)}
                                  >
                                    <Icon name="check" size={16} />{' '}
                                    {processingCorrectionId === String(req._id) ? 'Đang duyệt...' : 'Duyệt'}
                                  </button>
                                  <button
                                    type="button"
                                    className="button button-secondary"
                                    disabled={Boolean(processingCorrectionId) || rejectSaving}
                                    onClick={() => openRejectCorrectionModal(req._id)}
                                  >
                                    <Icon name="x" size={16} /> Từ chối
                                  </button>
                                </div>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'devices' && <TimekeepingDevicePanel />}
      </section>

      {/* MODAL THÊM / CẬP NHẬT HỒ SƠ NHÂN SỰ (KHÔNG TỰ ĐÓNG KHI BẤM RA NGOÀI BACKDROP) */}
      {showForm && createPortal(
        <div
          className="account-modal-backdrop"
          role="presentation"
        >
          <form
            className="account-modal-card student-form hr-modern-modal"
            onSubmit={submitEmployee}
          >
            <header className="hr-modern-modal-hero">
              <div className="hr-modern-hero-top">
                <div className="hr-modern-identity">
                  {pendingAvatarPreview ? (
                    <span className="hr-modern-avatar-lg">
                      <img src={pendingAvatarPreview} alt="Xem trước ảnh thẻ" />
                    </span>
                  ) : (
                    <EmployeeAvatar
                      employee={editingEmployee || { fullName: form.fullName, employeeCode: form.employeeCode }}
                      className="hr-modern-avatar-lg"
                    />
                  )}
                  <div className="hr-modern-title-block">
                    <p className="card-kicker" style={{ margin: 0 }}>HỒ SƠ NHÂN SỰ, PHÁP LÝ &amp; ĐA PHƯƠNG TIỆN</p>
                    <h2>{editingEmployee ? `Cập nhật hồ sơ: ${editingEmployee.fullName}` : 'Thêm nhân sự mới vào trường'}</h2>
                    <div className="hr-modern-badges">
                      {form.position ? (
                        <>
                          <span className="hr-pill blue">{positionText[form.position] || form.position}</span>
                          <span className="hr-pill">
                            {getDepartmentLabel(form.departmentCode, form.position) || 'Chưa phân tổ'}
                          </span>
                        </>
                      ) : (
                        <span className="hr-pill amber">
                          Chưa chọn chức vụ · Vui lòng chọn vị trí bổ nhiệm
                        </span>
                      )}
                      <span className="hr-pill">{form.campus || 'Cơ sở chính'}</span>
                    </div>
                  </div>
                </div>

                <div className="hr-modern-hero-actions">
                  <button
                    type="button"
                    data-no-progress="true"
                    className="button button-secondary"
                    disabled={saving}
                    onClick={closeEmployeeFormModal}
                  >
                    Đóng
                  </button>
                </div>
              </div>
            </header>

            <nav className="hr-modern-tabs" role="tablist">
              {[
                ['identity', '1. Cá nhân & CCCD', 'users', null],
                ['work', '2. Công tác & Bằng cấp', 'classes', null],
                ['family', '3. Gia đình & Khẩn cấp', 'phone', null],
                ['salary', hideSalaryForViewer ? '4. Công & Ngân hàng' : '4. Lương & Ngân hàng', 'money', null],
                [
                  'multimedia',
                  '5. Hồ sơ đính kèm',
                  'image',
                  (editingEmployee?.mediaAttachments?.length || 0) + pendingMediaQueue.length
                ]
              ].map(([secKey, secLabel, secIcon, badgeNum]) => (
                <button
                  key={secKey}
                  type="button"
                  role="tab"
                  aria-selected={modalSection === secKey}
                  data-no-progress="true"
                  className={`hr-modern-tab-btn ${modalSection === secKey ? 'active' : ''}`}
                  onClick={() => setModalSection(secKey)}
                >
                  <Icon name={secIcon} size={15} />
                  <span>{secLabel}</span>
                  {badgeNum > 0 && <span className="hr-modern-tab-count">{badgeNum}</span>}
                </button>
              ))}
            </nav>

            <div className="hr-modern-body">
              {formError && <p className="form-error" role="alert" style={{ marginBottom: 14 }}>{formError}</p>}

              {/* PHẦN 1: TÀI KHOẢN, ẢNH THẺ, CÁ NHÂN & ĐỊNH DANH CCCD */}
              {modalSection === 'identity' && (
                <div className="student-form-grid">
                  <div className="hr-form-avatar-picker">
                    {pendingAvatarPreview ? (
                      <span className="hr-emp-avatar-sm" style={{ width: 52, height: 52, borderRadius: 14 }}>
                        <img src={pendingAvatarPreview} alt="Ảnh thẻ mới" />
                      </span>
                    ) : (
                      <EmployeeAvatar
                        employee={editingEmployee || { fullName: form.fullName, employeeCode: form.employeeCode }}
                        className="hr-emp-avatar-sm"
                      />
                    )}
                    <div style={{ flex: 1, minWidth: 180 }}>
                      <strong style={{ display: 'block', fontSize: 13.5, color: '#0f172a' }}>
                        Ảnh thẻ nhân sự
                      </strong>
                      <small style={{ color: '#64748b' }}>
                        JPG, PNG, WebP (tối đa 15MB).
                      </small>
                    </div>
                    <label
                      className="button button-secondary"
                      style={{ margin: 0, cursor: 'pointer', fontSize: 12.5 }}
                    >
                      <Icon name="camera" size={15} /> Chọn ảnh thẻ
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          if (!file) return;
                          setPendingAvatarPreview((prev) => {
                            if (prev) URL.revokeObjectURL(prev);
                            return URL.createObjectURL(file);
                          });
                          setPendingAvatarFile(file);
                        }}
                      />
                    </label>
                  </div>

                  {!editingEmployee && (
                    <label className="form-wide">
                      Phương thức tài khoản đăng nhập
                      <select
                        value={form.accountMode}
                        onChange={(e) => {
                          const nextMode = e.target.value;
                          setForm((prev) => ({
                            ...prev,
                            accountMode: nextMode,
                            userId: nextMode === 'link_existing' ? prev.userId : '',
                            ...(nextMode === 'create_new' && prev.position
                              ? {
                                payrollRole: ACCOUNT_ROLE_BY_POSITION[prev.position] || payrollRoleFromAccountRole(prev.accountRole)
                              }
                              : {})
                          }));
                        }}
                      >
                        <option value="create_new">Tạo đồng thời Hồ sơ &amp; Tài khoản đăng nhập (Khuyên dùng)</option>
                        <option value="link_existing">Gắn với tài khoản nội bộ có sẵn</option>
                        <option value="none">Chỉ lưu hồ sơ (chưa cấp tài khoản)</option>
                      </select>
                    </label>
                  )}

                  {!editingEmployee && form.accountMode === 'create_new' && (
                    <>
                      <label>
                        Chức vụ / Vị trí bổ nhiệm *
                        <select
                          value={form.position}
                          required
                          onChange={(e) => {
                            const nextPos = e.target.value;
                            const nextRole = ACCOUNT_ROLE_BY_POSITION[nextPos] || 'teacher';
                            setForm((prev) => ({
                              ...prev,
                              position: nextPos,
                              accountRole: nextRole,
                              payrollRole: nextRole,
                              departmentCode: DEFAULT_DEPARTMENT_BY_POSITION[nextPos] || prev.departmentCode
                            }));
                          }}
                        >
                          <option value="">-- Chọn chức vụ / vị trí bổ nhiệm --</option>
                          {PROVISIONING_ROLE_GROUPS.map((grp) => {
                            const visiblePositions = grp.positions.filter(
                              (p) =>
                                p.value !== 'campus_admin' &&
                                (role === 'admin' || !p.adminOnly) &&
                                (isHqAdmin || !p.hqAdminOnly)
                            );
                            if (!visiblePositions.length) return null;
                            return (
                              <optgroup key={grp.groupKey} label={grp.title}>
                                {visiblePositions.map((posOpt) => (
                                  <option key={posOpt.value} value={posOpt.value}>
                                    {posOpt.label}
                                  </option>
                                ))}
                                {grp.groupKey === 'leadership' && (
                                  <option value="general_supervisor">Tổng phụ trách</option>
                                )}
                              </optgroup>
                            );
                          })}
                        </select>
                      </label>
                      <label>
                        Tên đăng nhập *
                        <input
                          value={form.accountUsername}
                          onChange={(e) => setForm({ ...form, accountUsername: e.target.value.trim(), usernameTouched: true })}
                          placeholder="Tự điền theo SĐT hoặc nhập VD: gv.hoa"
                        />
                      </label>
                      <label className="form-wide">
                        Mật khẩu khởi tạo *
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          <input
                            type={showInitialPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            value={form.accountPassword}
                            onChange={(e) => setForm({ ...form, accountPassword: e.target.value })}
                            placeholder="Tối thiểu 6 ký tự (mặc định 12345678)"
                            style={{ flex: '1 1 220px' }}
                            required
                          />
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => setShowInitialPassword((v) => !v)}
                            style={{ minHeight: 40, padding: '0 12px' }}
                          >
                            {showInitialPassword ? 'Ẩn' : 'Hiện'}
                          </button>
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => {
                              setForm((prev) => ({ ...prev, accountPassword: generateInitialStaffPassword() }));
                              setShowInitialPassword(true);
                            }}
                            style={{ minHeight: 40, padding: '0 12px' }}
                          >
                            Tạo mật khẩu mạnh
                          </button>
                        </div>
                      </label>
                    </>
                  )}

                  {(editingEmployee || form.accountMode === 'link_existing') && (
                    <label className="form-wide">
                      Tài khoản đăng nhập liên kết
                      <select value={form.userId} onChange={(e) => chooseStaffAccount(e.target.value)}>
                        <option value="">Chưa liên kết tài khoản</option>
                        {staffAccounts.map((account) => {
                          const unavailable = Boolean(account.employeeProfile && String(account.employeeProfile._id) !== String(editingEmployee?._id));
                          return (
                            <option key={account._id} value={account._id} disabled={unavailable}>
                              {account.profile?.fullName || account.username} · @{account.username} · {roleText[account.role] || account.role}
                              {unavailable ? ' (đã gán)' : ''}
                            </option>
                          );
                        })}
                      </select>
                    </label>
                  )}

                  <label>
                    Mã nhân viên / Mã chấm công
                    <input
                      value={form.employeeCode}
                      maxLength={40}
                      aria-invalid={employeeCodeCheck.checked && !employeeCodeCheck.available ? 'true' : undefined}
                      style={
                        employeeCodeCheck.checked
                          ? { borderColor: employeeCodeCheck.available ? '#16a34a' : '#dc2626' }
                          : undefined
                      }
                      onChange={(e) => setForm({ ...form, employeeCode: e.target.value.toUpperCase() })}
                      placeholder="Để trống tự đánh số hoặc nhập mã riêng"
                    />
                    {employeeCodeCheck.checking ? (
                      <small style={{ display: 'block', marginTop: 4, fontSize: 13, color: '#475569' }}>Đang kiểm tra mã trong trường...</small>
                    ) : employeeCodeCheck.checked ? (
                      <small
                        role={employeeCodeCheck.available ? undefined : 'alert'}
                        style={{ display: 'block', marginTop: 4, fontSize: 13, fontWeight: 700, color: employeeCodeCheck.available ? '#15803d' : '#b91c1c' }}
                      >
                        {employeeCodeCheck.available ? '✓ ' : ''}{employeeCodeCheck.message}
                      </small>
                    ) : null}
                  </label>
                  <label>
                    Họ và tên đầy đủ *
                    <input
                      value={form.fullName}
                      onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                      placeholder="Nhập họ và tên đầy đủ"
                      required
                    />
                  </label>

                  <label>
                    Ngày tháng năm sinh
                    <input
                      type="date"
                      value={form.birthDate}
                      onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                    />
                  </label>
                  <label>
                    Giới tính
                    <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
                      <option value="">-- Chọn giới tính --</option>
                      <option value="female">Nữ</option>
                      <option value="male">Nam</option>
                      <option value="other">Khác</option>
                    </select>
                  </label>

                  <label>
                    Số điện thoại *
                    <input
                      value={form.phone}
                      onChange={(e) => {
                        const nextPhone = e.target.value;
                        const normalizedDigits = nextPhone.replace(/\D/g, '');
                        setForm((prev) => ({
                          ...prev,
                          phone: nextPhone,
                          ...(!editingEmployee && prev.accountMode === 'create_new' && !prev.usernameTouched
                            ? { accountUsername: normalizedDigits }
                            : {})
                        }));
                      }}
                      placeholder="VD: 0901 234 567"
                      required
                    />
                  </label>
                  <label>
                    Email liên hệ
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      placeholder="email@truong.edu.vn"
                    />
                  </label>

                  <label>
                    Số CCCD / CMND (9 hoặc 12 số)
                    <input
                      maxLength={12}
                      inputMode="numeric"
                      value={form.idCard}
                      onChange={(e) => setForm({ ...form, idCard: e.target.value.replace(/\s+/g, '') })}
                      placeholder="9 hoặc 12 chữ số (VD: 001095012345)"
                    />
                  </label>
                  <label>
                    Ngày cấp CCCD
                    <input
                      type="date"
                      value={form.idCardIssueDate}
                      onChange={(e) => setForm({ ...form, idCardIssueDate: e.target.value })}
                    />
                  </label>
                  <label className="form-wide">
                    Nơi cấp CCCD
                    <select
                      value={form.idCardIssuePlace}
                      onChange={(e) => setForm({ ...form, idCardIssuePlace: e.target.value })}
                    >
                      {ID_CARD_ISSUE_PLACE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Mã số BHXH
                    <input
                      value={form.socialInsuranceNumber}
                      onChange={(e) => setForm({ ...form, socialInsuranceNumber: e.target.value })}
                      placeholder="Mã số bảo hiểm xã hội"
                    />
                  </label>
                  <label>
                    Mã số thuế TNCN
                    <input
                      value={form.taxCode}
                      onChange={(e) => setForm({ ...form, taxCode: e.target.value })}
                      placeholder="Mã số thuế cá nhân"
                    />
                  </label>

                  <label>
                    Dân tộc
                    <select
                      value={form.ethnicity || 'Kinh'}
                      onChange={(e) => setForm({ ...form, ethnicity: e.target.value })}
                    >
                      {ETHNICITY_OPTIONS.map((eth) => (
                        <option key={eth} value={eth}>
                          {eth}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Quê quán / Thường trú
                    <input
                      value={form.hometown}
                      onChange={(e) => setForm({ ...form, hometown: e.target.value })}
                      placeholder="Tỉnh / Thành phố quê quán"
                    />
                  </label>

                  <label className="form-wide">
                    Địa chỉ nơi ở hiện tại
                    <input
                      value={form.address}
                      onChange={(e) => setForm({ ...form, address: e.target.value })}
                      placeholder="Số nhà, đường/phố, phường/xã, quận/huyện"
                    />
                  </label>
                </div>
              )}

              {/* PHẦN 2: CHỨC VỤ, BỔ NHIỆM / THĂNG CHỨC, SƯ PHẠM, SỨC KHỎE & HỢP ĐỒNG */}
              {modalSection === 'work' && (
                <div className="student-form-grid">
                  <label>
                    Chức vụ / Vị trí bổ nhiệm *
                    <select
                      value={form.position}
                      required
                      onChange={(e) => {
                        const nextPos = e.target.value;
                        const nextRole = ACCOUNT_ROLE_BY_POSITION[nextPos] || 'teacher';
                        setForm({
                          ...form,
                          position: nextPos,
                          accountRole: nextRole,
                          payrollRole: nextRole,
                          departmentCode: DEFAULT_DEPARTMENT_BY_POSITION[nextPos] || form.departmentCode
                        });
                      }}
                    >
                      <option value="">-- Chọn chức vụ / vị trí bổ nhiệm --</option>
                      {PROVISIONING_ROLE_GROUPS.map((grp) => {
                        const visiblePositions = grp.positions.filter(
                          (p) =>
                            ((role === 'admin' || !p.adminOnly) && (isHqAdmin || !p.hqAdminOnly)) ||
                            editingEmployee?.position === p.value
                        );
                        const includeLegacyYouthLeader =
                          grp.groupKey === 'leadership' && editingEmployee?.position === 'youth_leader';
                        if (!visiblePositions.length && !includeLegacyYouthLeader) return null;
                        return (
                          <optgroup key={grp.groupKey} label={grp.title}>
                            {visiblePositions.map((posOpt) => (
                              <option key={posOpt.value} value={posOpt.value}>
                                {posOpt.label}
                              </option>
                            ))}
                            {grp.groupKey === 'leadership' && editingEmployee?.position === 'general_supervisor' && (
                              <option value="general_supervisor">Tổng phụ trách</option>
                            )}
                            {includeLegacyYouthLeader && (
                              <option value="youth_leader">Tổng phụ trách (Nề nếp &amp; Sự kiện)</option>
                            )}
                          </optgroup>
                        );
                      })}
                    </select>
                  </label>
                  <label>
                    Phân hiệu / Cơ sở *
                    <select
                      value={form.campus || campusOptions[0] || 'Cơ sở chính'}
                      disabled={isBranchLocked}
                      onChange={(e) => setForm({ ...form, campus: e.target.value })}
                    >
                      {(isBranchLocked
                        ? campusOptions
                        : [...new Set([...campusOptions, ...(form.campus ? [form.campus] : [])])]
                      ).map((cpName) => (
                        <option key={cpName} value={cpName}>
                          {cpName}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Nhóm tính lương (tự động)
                    <input
                      readOnly
                      value={
                        form.position
                          ? payrollRoleText[ACCOUNT_ROLE_BY_POSITION[form.position] || form.payrollRole] || 'Giáo viên'
                          : 'Tự động theo chức vụ'
                      }
                      style={{ background: '#FAF3DF', fontWeight: 700, color: form.position ? '#165B2B' : '#64748b' }}
                    />
                  </label>

                  {editingEmployee && form.position !== editingEmployee.position && (
                    <div
                      className="form-wide"
                      style={{
                        padding: '14px 16px',
                        borderRadius: 12,
                        border: '1px solid #9AE058',
                        background: 'linear-gradient(135deg, #F2FCE2 0%, #FFF9E6 100%)',
                        display: 'grid',
                        gap: 10
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <div style={{ fontSize: 13, color: '#165B2B', lineHeight: 1.5 }}>
                          <strong style={{ display: 'block', fontSize: 13.5 }}>
                            Quyết định bổ nhiệm / thay đổi chức vụ nhân sự
                          </strong>
                          Chuyển từ <b>{positionText[editingEmployee.position] || editingEmployee.position}</b> sang{' '}
                          <b style={{ color: '#237B3D' }}>{positionText[form.position] || form.position}</b>
                          {editingEmployee.userId?.username
                            ? ` — tự động đồng bộ vai trò & giao diện cho tài khoản @${editingEmployee.userId.username}.`
                            : '.'}
                        </div>
                        {!hideSalaryForViewer && (
                          <button
                            type="button"
                            data-no-progress="true"
                            className="button button-secondary"
                            style={{ minHeight: 34, fontSize: 12 }}
                            onClick={() => setModalSection('salary')}
                          >
                            Điều chỉnh lương &amp; phụ cấp →
                          </button>
                        )}
                      </div>

                      <label style={{ margin: 0 }}>
                        Số quyết định / Ghi chú bổ nhiệm (lưu nhật ký kiểm toán)
                        <input
                          value={form.promotionNote || ''}
                          onChange={(e) => setForm({ ...form, promotionNote: e.target.value })}
                          placeholder="VD: QĐ số 18/QĐ-MN bổ nhiệm Phó Hiệu trưởng chuyên môn từ tháng 12/2026"
                        />
                      </label>

                      {(editingEmployee.userId?.role === 'teacher' ||
                        ACCOUNT_ROLE_BY_POSITION[editingEmployee.position] === 'teacher') &&
                        (ACCOUNT_ROLE_BY_POSITION[form.position] || 'teacher') !== 'teacher' && (
                          <label
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 9,
                              margin: 0,
                              fontSize: 12.5,
                              fontWeight: 600,
                              color: '#1e293b',
                              cursor: 'pointer'
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(form.releaseClassroomAssignments)}
                              onChange={(e) =>
                                setForm({ ...form, releaseClassroomAssignments: e.target.checked })
                              }
                            />
                            <span>
                              Tự động gỡ phân công đứng lớp hiện tại (nếu có) để bàn giao sang vị trí mới.
                            </span>
                          </label>
                        )}
                    </div>
                  )}

                  <label>
                    Tổ / Bộ phận chuyên môn
                    <select
                      value={form.departmentCode}
                      onChange={(e) => setForm({ ...form, departmentCode: e.target.value })}
                    >
                      {DEPARTMENT_OPTIONS.map((dept) => (
                        <option key={dept.value} value={dept.value}>
                          {dept.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Ngày vào làm việc
                    <input
                      type="date"
                      value={form.startDate}
                      onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                    />
                  </label>
                  <label>
                    Tình trạng làm việc
                    {editingEmployee ? (
                      <select
                        value={form.status || 'active'}
                        onChange={(e) => setForm({ ...form, status: e.target.value })}
                      >
                        <option value="active">Đang làm việc</option>
                        <option value="on_leave">Đang nghỉ phép / Thai sản</option>
                        <option value="resigned">Đã nghỉ việc (Khóa TK &amp; gỡ lớp)</option>
                      </select>
                    ) : (
                      <input value="Đang làm việc" readOnly />
                    )}
                  </label>

                  <label>
                    Trình độ / Bằng cấp chuyên môn
                    <select
                      value={form.degree}
                      onChange={(e) => setForm({ ...form, degree: e.target.value })}
                    >
                      {DEGREE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Chuyên ngành &amp; Năm tốt nghiệp
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 95px', gap: 8 }}>
                      <input
                        value={form.major}
                        onChange={(e) => setForm({ ...form, major: e.target.value })}
                        placeholder="VD: Giáo dục Mầm non"
                      />
                      <input
                        type="number"
                        min={1970}
                        max={2100}
                        value={form.graduationYear}
                        onChange={(e) => setForm({ ...form, graduationYear: e.target.value })}
                        placeholder="Năm TN"
                      />
                    </div>
                  </label>

                  <label>
                    Trường / Đơn vị đào tạo
                    <input
                      value={form.institution}
                      onChange={(e) => setForm({ ...form, institution: e.target.value })}
                      placeholder="VD: ĐH Sư phạm Hà Nội / CĐ Sư phạm TW"
                    />
                  </label>
                  <label>
                    Chứng chỉ Nghiệp vụ Mầm non / VSATTP
                    <input
                      list="hr-pedagogical-cert-list"
                      value={form.pedagogicalCert}
                      onChange={(e) => setForm({ ...form, pedagogicalCert: e.target.value })}
                      placeholder="Chọn hoặc nhập chứng chỉ nghiệp vụ"
                    />
                    <datalist id="hr-pedagogical-cert-list">
                      {PEDAGOGICAL_CERT_SUGGESTIONS.map((cert) => (
                        <option key={cert} value={cert} />
                      ))}
                    </datalist>
                  </label>

                  <label>
                    Tình trạng Khám sức khỏe định kỳ
                    <select
                      value={form.healthStatus}
                      onChange={(e) => setForm({ ...form, healthStatus: e.target.value })}
                    >
                      {HR_HEALTH_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Ngày khám SK &amp; Ngày hết hạn khám lại
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <input
                        type="date"
                        title="Ngày khám sức khỏe gần nhất"
                        value={form.healthLastCheckDate}
                        onChange={(e) => setForm({ ...form, healthLastCheckDate: e.target.value })}
                      />
                      <input
                        type="date"
                        title="Ngày hết hạn giấy khám sức khỏe"
                        value={form.healthExpiryDate}
                        onChange={(e) => setForm({ ...form, healthExpiryDate: e.target.value })}
                      />
                    </div>
                  </label>

                  <label>
                    Loại hợp đồng lao động
                    <select value={form.contractType} onChange={(e) => setForm({ ...form, contractType: e.target.value })}>
                      <option value="">Chưa cập nhật</option>
                      <option value="probation">Thử việc</option>
                      <option value="fixed_1_year">Xác định 1 năm</option>
                      <option value="fixed_3_year">Xác định 3 năm</option>
                      <option value="indefinite">Không xác định thời hạn</option>
                    </select>
                  </label>
                  <label>
                    Số hợp đồng
                    <input
                      value={form.contractNumber}
                      onChange={(e) => setForm({ ...form, contractNumber: e.target.value })}
                      placeholder="Số / ký hiệu hợp đồng"
                    />
                  </label>

                  <label>
                    Ngày ký hợp đồng
                    <input
                      type="date"
                      value={form.contractSignedDate}
                      onChange={(e) => setForm({ ...form, contractSignedDate: e.target.value })}
                    />
                  </label>
                  <label>
                    Ngày hiệu lực &amp; Hết hạn HĐ
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <input
                        type="date"
                        title="Ngày hiệu lực hợp đồng"
                        value={form.contractStartDate}
                        onChange={(e) => setForm({ ...form, contractStartDate: e.target.value })}
                      />
                      <input
                        type="date"
                        title="Ngày hết hạn hợp đồng"
                        value={form.endDate}
                        disabled={form.contractType === 'indefinite'}
                        onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                      />
                    </div>
                  </label>

                  <label className="form-wide">
                    Ghi chú sức khỏe &amp; chuyên môn
                    <input
                      value={form.notes}
                      onChange={(e) => setForm({ ...form, notes: e.target.value })}
                      placeholder="VD: Khám SK tại BV Hồng Ngọc · Giáo viên giỏi..."
                    />
                  </label>
                </div>
              )}

              {/* PHẦN 3: GIA ĐÌNH & NGƯỜI LIÊN HỆ KHẨN CẤP */}
              {modalSection === 'family' && (
                <div className="student-form-grid">
                  <label>
                    Tình trạng hôn nhân
                    <select value={form.maritalStatus} onChange={(e) => setForm({ ...form, maritalStatus: e.target.value })}>
                      <option value="">-- Chọn tình trạng --</option>
                      <option value="single">Độc thân</option>
                      <option value="married">Đã kết hôn</option>
                      <option value="other">Khác</option>
                    </select>
                  </label>
                  <label>
                    Số con / Người phụ thuộc
                    <input
                      type="number"
                      min={0}
                      max={20}
                      value={form.childrenCount}
                      onChange={(e) => setForm({ ...form, childrenCount: e.target.value })}
                    />
                  </label>

                  <label>
                    Họ tên Vợ / Chồng
                    <input
                      value={form.spouseName}
                      onChange={(e) => setForm({ ...form, spouseName: e.target.value })}
                      placeholder="Nhập họ tên vợ/chồng (nếu có)"
                    />
                  </label>
                  <label>
                    SĐT Vợ / Chồng
                    <input
                      value={form.spousePhone}
                      onChange={(e) => setForm({ ...form, spousePhone: e.target.value })}
                      placeholder="VD: 0987 654 321"
                    />
                  </label>

                  <label>
                    Người liên hệ khẩn cấp
                    <input
                      value={form.emergencyContactName}
                      onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })}
                      placeholder="Họ tên người thân báo tin khẩn"
                    />
                  </label>
                  <label>
                    Quan hệ &amp; SĐT khẩn cấp
                    <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8 }}>
                      <select
                        value={form.emergencyContactRelation}
                        onChange={(e) => setForm({ ...form, emergencyContactRelation: e.target.value })}
                      >
                        {FAMILY_RELATION_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <input
                        value={form.emergencyContactPhone}
                        onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })}
                        placeholder="SĐT khẩn cấp"
                      />
                    </div>
                  </label>

                  <label className="form-wide">
                    Ghi chú gia đình / giảm trừ
                    <input
                      value={form.familyNote}
                      onChange={(e) => setForm({ ...form, familyNote: e.target.value })}
                      placeholder="VD: Giảm trừ 1 người phụ thuộc..."
                    />
                  </label>
                </div>
              )}

              {/* PHẦN 4: MỨC LƯƠNG, PHỤ CẤP & TÀI KHOẢN NGÂN HÀNG */}
              {modalSection === 'salary' && (
                <div className="student-form-grid">
                  {hideSalaryForViewer ? (
                    <div
                      className="form-wide"
                      style={{
                        padding: '12px 16px',
                        borderRadius: 12,
                        background: '#FAF3DF',
                        border: '1px solid #DFD3B6',
                        color: '#3B4E40',
                        fontSize: 13
                      }}
                    >
                      <strong>Phân quyền bảo mật tiền lương:</strong> Bộ phận Nhân sự (HR) chỉ cập nhật số công chuẩn và tài khoản ngân hàng nhận lương. Định mức lương &amp; phụ cấp do bộ phận Kế toán và Ban Giám hiệu quản lý riêng.
                    </div>
                  ) : (
                    <>
                      <div
                        className="form-wide"
                        style={{
                          padding: '12px 16px',
                          borderRadius: 12,
                          background: 'linear-gradient(135deg, #ecfdf5 0%, #f0fdf4 100%)',
                          border: '1px solid #86efac',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 10
                        }}
                      >
                        <div>
                          <small style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#15803d' }}>
                            TỔNG THU NHẬP ĐỊNH MỨC THÁNG (LƯƠNG CB + PHỤ CẤP)
                          </small>
                          <strong style={{ fontSize: 18, color: '#14532d' }}>
                            {money(
                              salaryInMonth(form) +
                              Math.max(0, Number(form.positionAllowance || 0)) +
                              Math.max(0, Number(form.lunchAllowance || 0))
                            )}
                          </strong>
                        </div>
                        <span style={{ fontSize: 12.5, color: '#166534' }}>
                          Tự động ẩn <code>***</code> trên bảng chung sau khi lưu
                        </span>
                      </div>

                      <label>
                        Đơn vị nhập lương
                        <select
                          value={form.salaryUnit}
                          onChange={(e) => setForm({ ...form, salaryUnit: e.target.value, baseSalary: '', lowMonthlySalaryConfirmed: false })}
                        >
                          <option value="monthly">Lương theo tháng</option>
                          <option value="daily">Tiền một công</option>
                        </select>
                      </label>
                      <label>
                        {form.salaryUnit === 'daily' ? 'Tiền một công (VNĐ)' : 'Lương cơ bản / tháng (VNĐ)'}
                        <CurrencyInput
                          min={0}
                          value={form.baseSalary}
                          onChange={(e) => setForm({ ...form, baseSalary: e.target.value, lowMonthlySalaryConfirmed: false })}
                          placeholder="0"
                        />
                        <small>
                          {form.salaryUnit === 'daily'
                            ? `Quy đổi: ${money(salaryInMonth(form))}/tháng`
                            : `~${money(Number(form.baseSalary || 0) / Number(form.standardWorkDays || 26))}/công`}
                        </small>
                      </label>

                      <label>
                        Phụ cấp chức vụ / tháng (VNĐ)
                        <CurrencyInput
                          min={0}
                          value={form.positionAllowance}
                          onChange={(e) => setForm({ ...form, positionAllowance: e.target.value })}
                        />
                      </label>
                      <label>
                        Phụ cấp ăn trưa / tháng (VNĐ)
                        <CurrencyInput
                          min={0}
                          value={form.lunchAllowance}
                          onChange={(e) => setForm({ ...form, lunchAllowance: e.target.value })}
                        />
                      </label>
                    </>
                  )}

                  <label>
                    Số công chuẩn mỗi tháng
                    <input
                      type="number"
                      min="1"
                      max="31"
                      step="1"
                      value={form.standardWorkDays}
                      onChange={(e) => setForm({ ...form, standardWorkDays: e.target.value, lowMonthlySalaryConfirmed: false })}
                    />
                  </label>
                  <label>
                    Ngân hàng chi trả lương
                    <select
                      value={form.bankName}
                      onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                    >
                      {BANK_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Số tài khoản nhận lương
                    <input
                      value={form.accountNumber}
                      onChange={(e) => setForm({ ...form, accountNumber: e.target.value })}
                      placeholder="Nhập số tài khoản"
                    />
                  </label>
                  <label>
                    Chủ tài khoản (In hoa không dấu)
                    <input
                      value={form.accountHolder}
                      onChange={(e) => setForm({ ...form, accountHolder: e.target.value.toUpperCase() })}
                      placeholder="VD: NGUYEN THI MINH"
                    />
                  </label>

                  {!hideSalaryForViewer && salaryInMonth(form) > 0 && salaryInMonth(form) < LOW_MONTHLY_SALARY && (
                    <div className="form-wide salary-unit-warning">
                      <strong>Kiểm tra đơn vị lương</strong>
                      <p>
                        {money(salaryInMonth(form))}/tháng tương đương khoảng {money(salaryInMonth(form) / Number(form.standardWorkDays || 26))}/công. Nếu đây là tiền một công, hãy chọn “Tiền một công” ở trên.
                      </p>
                      <label>
                        <input
                          type="checkbox"
                          checked={form.lowMonthlySalaryConfirmed}
                          onChange={(e) => setForm({ ...form, lowMonthlySalaryConfirmed: e.target.checked })}
                        />
                        Tôi xác nhận đây thực sự là lương cả tháng.
                      </label>
                    </div>
                  )}
                </div>
              )}

              {/* PHẦN 5: HỒ SƠ ĐA PHƯƠNG TIỆN & MINH CHỨNG (ẢNH CCCD, BẰNG CẤP, PDF, VIDEO/AUDIO) */}
              {modalSection === 'multimedia' && (
                <div>
                  <div className="hr-media-upload-box">
                    <strong style={{ display: 'block', fontSize: 14, color: '#0f172a', marginBottom: 4 }}>
                      <Icon name="upload" size={15} /> Đính kèm tệp minh chứng hồ sơ
                    </strong>
                    <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#475569' }}>
                      Hỗ trợ Ảnh, PDF, Video, Audio (tối đa 15MB/tệp) — tự tải lên khi bấm Lưu.
                    </p>
                    <div className="hr-media-upload-grid">
                      <label style={{ fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
                        Phân loại hồ sơ
                        <select
                          value={draftMediaCategory}
                          onChange={(e) => setDraftMediaCategory(e.target.value)}
                          style={{ marginTop: 5, width: '100%' }}
                        >
                          {HR_MEDIA_CATEGORY_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label style={{ fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
                        Ghi chú / Tên giấy tờ
                        <input
                          value={draftMediaTitle}
                          onChange={(e) => setDraftMediaTitle(e.target.value)}
                          placeholder="VD: Giấy khám SK 2026"
                          style={{ marginTop: 5, width: '100%' }}
                        />
                      </label>

                      <label
                        className="button button-secondary"
                        style={{ margin: 0, cursor: 'pointer', justifyContent: 'center' }}
                      >
                        <Icon name="plus" size={15} /> Chọn tệp từ thiết bị
                        <input
                          type="file"
                          multiple
                          accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,video/mp4,video/webm,audio/mpeg,audio/wav,audio/ogg"
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            const selected = Array.from(e.target.files || []);
                            if (!selected.length) return;
                            const additions = selected.map((f, idx) => ({
                              localId: `${Date.now()}_${idx}_${f.name}`,
                              category: draftMediaCategory,
                              title: draftMediaTitle.trim() || f.name,
                              file: f
                            }));
                            setPendingMediaQueue((prev) => [...prev, ...additions]);
                            setDraftMediaTitle('');
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  {pendingMediaQueue.length > 0 && (
                    <div style={{ marginBottom: 16 }}>
                      <strong style={{ display: 'block', fontSize: 13, color: '#1B6B32', marginBottom: 8 }}>
                        Tệp mới chờ tải lên khi bấm Lưu ({pendingMediaQueue.length}):
                      </strong>
                      <div style={{ display: 'grid', gap: 8 }}>
                        {pendingMediaQueue.map((q) => (
                          <div
                            key={q.localId}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 10,
                              padding: '9px 12px',
                              borderRadius: 10,
                              background: '#F2FCE2',
                              border: '1px solid #BCE784',
                              fontSize: 13
                            }}
                          >
                            <div>
                              <strong>{q.title}</strong>{' '}
                              <span style={{ color: '#475569' }}>
                                ({formatHrMediaCategoryLabel(q.category)} · {Math.max(1, Math.round(q.file.size / 1024))} KB)
                              </span>
                            </div>
                            <button
                              type="button"
                              data-no-progress="true"
                              className="button button-secondary"
                              style={{ padding: '4px 9px', fontSize: 12 }}
                              onClick={() =>
                                setPendingMediaQueue((prev) => prev.filter((x) => x.localId !== q.localId))
                              }
                            >
                              Bỏ chọn
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {editingEmployee?.mediaAttachments?.length > 0 && (
                    <div>
                      <strong style={{ display: 'block', fontSize: 13, color: '#334155', marginBottom: 8 }}>
                        Tệp đa phương tiện đã lưu trong hồ sơ ({editingEmployee.mediaAttachments.length}):
                      </strong>
                      <div style={{ display: 'grid', gap: 8 }}>
                        {editingEmployee.mediaAttachments.map((att) => (
                          <div
                            key={String(att._id)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 10,
                              padding: '9px 12px',
                              borderRadius: 10,
                              background: '#FAF3DF',
                              border: '1px solid #DFD3B6',
                              fontSize: 13
                            }}
                          >
                            <div>
                              <span className="hr-pill blue" style={{ marginRight: 8 }}>
                                {att.mediaType?.toUpperCase()}
                              </span>
                              <strong>{att.title || formatHrMediaCategoryLabel(att.category)}</strong>{' '}
                              <small style={{ color: '#64748b' }}>
                                ({formatHrMediaCategoryLabel(att.category)})
                              </small>
                            </div>
                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ padding: '4px 9px', fontSize: 12, color: '#be123c' }}
                              disabled={Boolean(deletingFormMediaId) || saving}
                              onClick={async () => {
                                if (deletingFormMediaId || saving) return;
                                if (!(await confirmAction(`Xóa tệp "${att.title}" khỏi hồ sơ?`))) return;
                                setDeletingFormMediaId(String(att._id));
                                try {
                                  const res = await deleteEmployeeMedia(editingEmployee._id, att._id);
                                  handleEmployeeMediaUpdated(editingEmployee._id, res.data?.data || {});
                                } catch (err) {
                                  setFormError(err.response?.data?.message || 'Không thể xóa tệp đính kèm.');
                                } finally {
                                  setDeletingFormMediaId('');
                                }
                              }}
                            >
                              <Icon name="trash" size={14} />{' '}
                              {deletingFormMediaId === String(att._id) ? 'Đang xóa...' : 'Xóa'}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <footer className="hr-modern-footer">
              <span style={{ fontSize: 12.5, color: '#64748b' }}>
                {pendingAvatarFile || pendingMediaQueue.length > 0
                  ? `Lưu kèm ${(pendingAvatarFile ? 1 : 0) + pendingMediaQueue.length} tệp đính kèm mới`
                  : 'Thông tin nhạy cảm tự động ẩn (***) trên bảng chung'}
              </span>
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  type="button"
                  data-no-progress="true"
                  className="button button-secondary"
                  disabled={saving}
                  onClick={closeEmployeeFormModal}
                >
                  Hủy bỏ
                </button>
                <button type="submit" className="button button-primary" disabled={saving} aria-busy={saving}>
                  {saving
                    ? 'Đang lưu hồ sơ & tải tệp...'
                    : editingEmployee
                      ? 'Lưu thay đổi hồ sơ'
                      : 'Lưu hồ sơ nhân sự'}
                </button>
              </div>
            </footer>
          </form>
        </div>,
        document.body
      )}

      {/* MODAL TỪ CHỐI ĐƠN CHẤM CÔNG BÙ (THAY THẾ WINDOW.PROMPT) */}
      {rejectingCorrection &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget && !rejectSaving) {
                setRejectingCorrection(null);
              }
            }}
          >
            <form
              className="content-card student-form hr-modal"
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              onSubmit={submitRejectCorrection}
            >
              <div className="card-heading">
                <div>
                  <p className="card-kicker">TỪ CHỐI ĐƠN CHẤM CÔNG BÙ</p>
                  <h2>{rejectingCorrection.employeeName}</h2>
                  <p>
                    Ngày công:{' '}
                    {new Date(rejectingCorrection.workDate).toLocaleDateString('vi-VN', {
                      timeZone: 'Asia/Ho_Chi_Minh'
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={rejectSaving}
                  onClick={() => setRejectingCorrection(null)}
                >
                  Đóng
                </button>
              </div>
              {rejectError && (
                <div className="form-error" role="alert">
                  {rejectError}
                </div>
              )}
              <label className="form-wide" style={{ padding: '0 20px' }}>
                Lý do từ chối (tối thiểu 5 ký tự) *
                <textarea
                  required
                  minLength={5}
                  maxLength={500}
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Nhập lý do từ chối đơn chấm công bù để nhân sự nắm rõ..."
                />
              </label>
              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={rejectSaving}
                  onClick={() => setRejectingCorrection(null)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={rejectSaving}>
                  {rejectSaving ? 'Đang xử lý...' : 'Xác nhận từ chối'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* MODAL PHIẾU BÀN GIAO TÀI KHOẢN MỚI SAU KHI TẠO NHÂN SỰ CẤP TÀI KHOẢN */}
      {handoverSummary &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget) setHandoverSummary(null);
            }}
          >
            <section
              className="content-card student-form hr-modal"
              role="dialog"
              aria-modal="true"
              aria-label="Phiếu bàn giao tài khoản mới"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="card-heading">
                <div>
                  <p className="card-kicker">CẤP TÀI KHOẢN ĐĂNG NHẬP THÀNH CÔNG</p>
                  <h2>Phiếu bàn giao tài khoản mới</h2>
                  <p>Sao chép thông tin đăng nhập để gửi nhân sự hoặc in tại Sổ bàn giao tài khoản.</p>
                </div>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setHandoverSummary(null)}
                >
                  Đóng
                </button>
              </div>

              <div
                style={{
                  margin: '0 22px 16px',
                  padding: '14px 16px',
                  borderRadius: 12,
                  background: '#FAF3DF',
                  border: '1px solid #DFD3B6',
                  display: 'grid',
                  gap: 10,
                  fontSize: 14
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <span style={{ color: '#475569' }}>Họ và tên</span>
                  <strong>{handoverSummary.fullName}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <span style={{ color: '#475569' }}>Mã nhân viên</span>
                  <strong>{handoverSummary.employeeCode || '—'}</strong>
                </div>
                {handoverSummary.positionLabel && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <span style={{ color: '#475569' }}>Chức vụ</span>
                    <strong>{handoverSummary.positionLabel}</strong>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <span style={{ color: '#475569' }}>Tên đăng nhập</span>
                  <strong style={{ color: '#165B2B' }}>{handoverSummary.username}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <span style={{ color: '#475569' }}>Mật khẩu khởi tạo</span>
                  <code
                    style={{
                      padding: '2px 8px',
                      borderRadius: 6,
                      background: '#fff',
                      border: '1px solid #cbd5e1',
                      fontWeight: 700,
                      color: '#0f172a'
                    }}
                  >
                    {handoverSummary.password}
                  </code>
                </div>
              </div>

              <div className="form-actions" style={{ flexWrap: 'wrap', gap: 10 }}>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={handleCopyHandoverInfo}
                >
                  <Icon name={copiedHandover ? 'check' : 'fileText'} size={15} />
                  {copiedHandover ? 'Đã sao chép thông tin' : 'Sao chép thông tin'}
                </button>
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => {
                    setHandoverSummary(null);
                    navigate('/accounts?tab=handover');
                  }}
                >
                  <Icon name="shield" size={15} />
                  Mở Sổ bàn giao tài khoản
                </button>
              </div>
            </section>
          </div>,
          document.body
        )}

      {/* MODAL XEM CHI TIẾT HỒ SƠ, ĐA PHƯƠNG TIỆN & LỊCH SỬ (BẤM RA NGOÀI LÀ TẮT) */}
      <EmployeeDetailModal
        profileHistory={profileHistory}
        onClose={() => setProfileHistory(null)}
        onEditEmployee={openEmployeeForm}
        onEmployeeMediaUpdated={handleEmployeeMediaUpdated}
        canOperateHr={canOperateHr}
        actorRole={role}
        resolveDisplayPosition={resolveDisplayPosition}
        payrollRoleText={payrollRoleText}
        profileFieldText={profileFieldText}
        formatHistoryFieldValue={formatHistoryFieldValue}
      />
    </AppShell>
  );
}
