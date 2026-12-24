import { useCallback, useEffect, useMemo, useState } from 'react';
import { confirmAction } from '../utils/confirmDialog';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon';
import CurrencyInput from '../components/ui/CurrencyInput';
import DatePickerInput from '../components/ui/DatePickerInput';
import { HoaNangBrandMark } from '../components/KindexaBrandAssets';
import RoleFeatureGuideModal from '../components/RoleFeatureGuideModal';
import {
  SaasRevenueBreakdownDonut,
  SchoolComparisonBarChart
} from '../components/SuperAdminCharts';
import { formatCompactVnd } from '../utils/currencyFormatters';
import {
  validateVietnamesePersonName,
  validateVietnamesePhoneStrict,
  validateVietnameseAddress
} from '../utils/vietnamInputValidators';
import SuperAdminSchoolReportModal from '../components/SuperAdminSchoolReportModal';
import SuperAdminSchoolAccountsModal from '../components/SuperAdminSchoolAccountsModal';
import SuperAdminUsageAnalyticsPanel from '../components/SuperAdminUsageAnalyticsPanel';
import SuperAdminSettingsPanel from '../components/SuperAdminSettingsPanel';
import SuperAdminPersonalSecurityPanel from '../components/SuperAdminPersonalSecurityPanel';
import SuperAdminAuditPanel from '../components/SuperAdminAuditPanel';
import SuperAdminNutritionLibraryPanel from '../components/SuperAdminNutritionLibraryPanel';
import {
  getSuperAdminSchools,
  searchSuperAdminSchoolsLookup,
  createSchoolWithAdmin,
  updateSchoolAndAdmin,
  toggleSuperAdminSchoolStatus,
  enterSchoolWorkspace,
  dispatchSuperAdminNotification
} from '../api/multiSchool';
import SuperAdminCampusQuotaPanel from '../components/SuperAdminCampusQuotaPanel';
import CrossSchoolDuplicateBanner from '../components/multi-school/CrossSchoolDuplicateBanner';
import SuperAdminSchoolPurgeModal from '../components/multi-school/SuperAdminSchoolPurgeModal';
import {
  QuickCampusModal,
  QuickCreateSchoolModal,
  useCreateSchoolDraft
} from '../modules/multi-school';
import { getStoredSuperAdminUser, getStoredUser } from '../utils/storage';
import './MultiSchoolManagement.css';

const DEFAULT_MODULE_CATALOG = [
  {
    key: 'classrooms',
    group: 'Lớp học & Học sinh',
    label: 'Quản lý Lớp học',
    desc: 'Tạo lớp, nhóm tuổi, sĩ số & phân công giáo viên',
    required: false
  },
  {
    key: 'students',
    group: 'Lớp học & Học sinh',
    label: 'Hồ sơ & Y tế Học sinh',
    desc: 'Tiếp nhận bé, nhập Excel, dị ứng & chuyển lớp',
    required: false
  },
  {
    key: 'attendance',
    group: 'Lớp học & Học sinh',
    label: 'Điểm danh & Đơn xin nghỉ',
    desc: 'Điểm danh hằng ngày, thống kê vắng & duyệt nghỉ phép',
    required: false
  },
  {
    key: 'daily_care',
    group: 'Lớp học & Học sinh',
    label: 'Sổ chăm sóc hằng ngày',
    desc: 'Cập nhật ăn, ngủ, vệ sinh gửi Phụ huynh cuối ngày',
    required: false
  },
  {
    key: 'pickups',
    group: 'An ninh, Bán trú & Chấm công',
    label: 'Đón trả trẻ bằng Mã QR',
    desc: 'Người đón hợp lệ & quét QR bàn giao trẻ an toàn',
    required: false
  },
  {
    key: 'guard',
    group: 'An ninh, Bán trú & Chấm công',
    label: 'An ninh Trực cổng',
    desc: 'Sổ khách ra vào, giao nhận thực phẩm & trực cổng',
    required: false
  },
  {
    key: 'nutrition',
    group: 'An ninh, Bán trú & Chấm công',
    label: 'Bếp ăn, Thực đơn & Lưu mẫu',
    desc: 'Thực đơn tuần, suất nấu, kho thực phẩm & lưu mẫu 24h',
    required: false
  },
  {
    key: 'timekeeping',
    group: 'An ninh, Bán trú & Chấm công',
    label: 'Máy chấm công Khuôn mặt',
    desc: 'Kết nối máy Hikvision, đồng bộ khuôn mặt & Webhook',
    required: false
  },
  {
    key: 'accounts',
    group: 'Nhân sự, Phân quyền & Tài chính',
    label: 'Tài khoản & Phân quyền',
    desc: 'Cấp tài khoản Ban giám hiệu, Giáo viên, Nhân sự & Phụ huynh',
    required: false
  },
  {
    key: 'hr',
    group: 'Nhân sự, Phân quyền & Tài chính',
    label: 'Nhân sự, Phân ca & Lương',
    desc: 'Hồ sơ nhân viên, ca trực, nghỉ phép & tính lương tháng',
    required: false
  },
  {
    key: 'finance',
    group: 'Nhân sự, Phân quyền & Tài chính',
    label: 'Học phí, Kế toán & Sổ quỹ',
    desc: 'Phát hành phiếu thu, gạch nợ, hoàn tiền ăn & sổ quỹ',
    required: false
  },
  {
    key: 'procurement',
    group: 'Nhân sự, Phân quyền & Tài chính',
    label: 'Tài sản & Mua sắm vật tư',
    desc: 'Quản lý thiết bị lớp/bếp, đề xuất mua sắm & bảo trì',
    required: false
  },
  {
    key: 'reports',
    group: 'Điều hành Giám đốc & Tương tác Phụ huynh',
    label: 'Điều hành & Báo cáo trường',
    desc: 'Bảng điều hành Hiệu trưởng, giao việc & báo cáo tổng hợp',
    required: false
  },
  {
    key: 'chat',
    group: 'Điều hành Giám đốc & Tương tác Phụ huynh',
    label: 'Tin nhắn Giáo viên – Phụ huynh',
    desc: 'Nhắn tin trao đổi trực tiếp 1-1 giữa giáo viên và phụ huynh',
    required: false
  },
  {
    key: 'feedback',
    group: 'Điều hành Giám đốc & Tương tác Phụ huynh',
    label: 'Góp ý & Duyệt sửa hồ sơ',
    desc: 'Tiếp nhận góp ý và duyệt yêu cầu cập nhật từ phụ huynh',
    required: false
  },
  {
    key: 'notifications',
    group: 'Điều hành Giám đốc & Tương tác Phụ huynh',
    label: 'Bảng tin & Thông báo trường',
    desc: 'Đăng bản tin toàn trường và gửi thông báo tự động',
    required: false
  }
];

const COMPACT_MODULE_META = new Map(DEFAULT_MODULE_CATALOG.map((m) => [m.key, m]));

const MODULE_GROUPS = [
  { key: 'Lớp học & Học sinh', shortTitle: 'Lớp học & Học sinh' },
  { key: 'An ninh, Bán trú & Chấm công', shortTitle: 'An ninh, Bán trú & Chấm công' },
  { key: 'Nhân sự, Phân quyền & Tài chính', shortTitle: 'Nhân sự & Tài chính' },
  { key: 'Điều hành Giám đốc & Tương tác Phụ huynh', shortTitle: 'Điều hành & Phụ huynh' }
];

/**
 * Webhook máy chấm công BẮT BUỘC có khóa bí mật riêng của trường (`/api/attendance/webhook/token/<khóa>/<mã>`).
 * NOTE: SuperAdmin không được xem khóa — Admin trường tự lấy / đổi khóa và tự test tại "Cài đặt máy chấm công".
 */
const WEBHOOK_SECRET_PLACEHOLDER = '<KHÓA-BÍ-MẬT-CỦA-TRƯỜNG>';
const buildSchoolWebhookTemplate = (code) =>
  `${window.location.origin}/api/attendance/webhook/token/${WEBHOOK_SECRET_PLACEHOLDER}/${code || '<MÃ-TRƯỜNG>'}`;

/** Dòng trạng thái kết nối Webhook của 1 trường (không lộ khóa bí mật). */
function SchoolWebhookStatusLine({ school, compact = false }) {
  const hasSecret = Boolean(school?.hasWebhookSecret);
  const webhookMaskPath = `/api/attendance/webhook/token/<khóa bí mật>/${school?.code || ''}`;
  return (
    <div className="sa-quick-webhook-line">
      <code style={{ fontSize: compact ? 11.5 : 12 }} title={webhookMaskPath}>
        {webhookMaskPath}
      </code>
      <span style={{ fontSize: 12, fontWeight: 700, color: hasSecret ? '#15803d' : '#b45309', lineHeight: 1.35 }}>
        {hasSecret ? '✓ Trường đã tạo khóa kết nối' : '• Trường chưa tạo khóa kết nối'}
        {!compact && ` · ${school?.webhook?.totalEvents || 0} lượt đẩy`}
      </span>
    </div>
  );
}

const isSameModuleSet = (listA = [], listB = []) => {
  const setA = new Set(listA);
  const setB = new Set(listB);
  if (setA.size !== setB.size) return false;
  for (const k of setA) {
    if (!setB.has(k)) return false;
  }
  return true;
};

const computeFutureDateIso = (years = 1) => {
  const d = new Date();
  d.setFullYear(d.getFullYear() + Number(years || 1));
  return d.toISOString().slice(0, 10);
};

const PLAN_LABELS = {
  professional: 'Gói Toàn diện (Professional)',
  standard: 'Gói Tiêu chuẩn',
  enterprise: 'Gói Mở rộng Cao cấp (Enterprise)',
  trial: 'Gói Dùng thử 30 ngày'
};

const SCHOOLS_PAGE_SIZE = 8;

const CORE_ONLY_PRESET_MODULES = [
  'classrooms',
  'students',
  'attendance',
  'accounts',
  'notifications',
  'feedback',
  'reports'
];

const BASIC_PRESET_MODULES = [
  'classrooms',
  'students',
  'attendance',
  'daily_care',
  'pickups',
  'nutrition',
  'accounts',
  'notifications',
  'feedback',
  'reports'
];

const suggestSchoolCodeFromName = (name = '') => {
  const clean = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/truong|mam|non|co|so/gi, ' ')
    .toUpperCase()
    .replace(/[^A-Z0-9\s-]/g, ' ')
    .trim();
  if (!clean) return '';
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length <= 2) {
    return words.join('-').slice(0, 16);
  }
  return `${words.slice(0, 2).join('')}-${words[words.length - 1]}`.slice(0, 18);
};

const formatCurrency = (val) => `${new Intl.NumberFormat('vi-VN').format(Number(val) || 0)} đ`;

const formatUptime = (seconds) => {
  const s = Math.max(0, Number(seconds) || 0);
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days} ngày ${hours} giờ`;
  if (hours > 0) return `${hours} giờ ${mins} phút`;
  return `${mins} phút`;
};

const formatShortDate = (val) => {
  if (!val) return 'Chưa đăng nhập';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
};

const generateRandomAdminPassword = (minLen = 10) => {
  const targetLen = Math.max(10, Number(minLen) || 10);
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let pass = 'Hn@';
  for (let i = pass.length; i < targetLen; i += 1) {
    pass += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return pass;
};

const serializeAddonOverrides = (overrideMapObj = {}) =>
  Object.entries(overrideMapObj || {})
    .filter(([k, v]) => k && v && ['free', 'per_student_year', 'flat_school_year'].includes(v.pricingMode))
    .map(([moduleKey, v]) => ({
      moduleKey,
      pricingMode: v.pricingMode,
      price: v.pricingMode === 'free' ? 0 : Math.max(0, Math.round(Number(v.price) || 0))
    }));

const makeEmptyCreateForm = (standards = {}, allModuleKeys = []) => ({
  code: '',
  codeTouched: false,
  name: '',
  representativeName: '',
  contactPhone: '',
  contactEmail: '',
  address: '',
  subscriptionPlan: 'professional',
  licenseExpiresAt: '',
  adminUsername: 'admin',
  adminUsernameTouched: false,
  adminPassword: generateRandomAdminPassword(),
  adminFullName: '',
  adminPhone: '',
  maxCampuses: standards.defaultMaxCampusesPerSchool || 3,
  maxStudents: standards.defaultMaxStudentsPerSchool || 800,
  maxStaff: standards.defaultMaxStaffPerSchool || 200,
  useCustomBasePrice: false,
  customBasePricePerStudentYear: '',
  discountPercent: 0,
  billingNote: '',
  addonOverrides: {},
  enabledModules: allModuleKeys.length ? [...allModuleKeys] : DEFAULT_MODULE_CATALOG.map((m) => m.key)
});

const VALID_SUPERADMIN_SECTIONS = new Set([
  'overview',
  'analytics',
  'schools',
  'nutrition_library',
  'audit',
  'settings',
  'profile'
]);

export default function MultiSchoolManagement() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [superUser, setSuperUser] = useState(() => getStoredSuperAdminUser() || getStoredUser());
  const rawTabParam = searchParams.get('tab') || '';
  const activeSection = VALID_SUPERADMIN_SECTIONS.has(rawTabParam) ? rawTabParam : 'overview';
  const setActiveSection = useCallback(
    (nextSection, { replace = false } = {}) => {
      const target = VALID_SUPERADMIN_SECTIONS.has(nextSection) ? nextSection : 'overview';
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (target === 'overview') next.delete('tab');
          else next.set('tab', target);
          return next;
        },
        { replace }
      );
    },
    [setSearchParams]
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [summary, setSummary] = useState({
    totalSchools: 0,
    activeSchools: 0,
    suspendedSchools: 0,
    trialSchools: 0,
    paidSchools: 0,
    totalCampuses: 0,
    totalClassrooms: 0,
    totalCapacity: 0,
    totalStudents: 0,
    totalBillableStudents: 0,
    totalStaff: 0,
    totalStaffPresentToday: 0,
    totalActiveAccounts: 0,
    totalInternalAccounts: 0,
    totalParentAccounts: 0,
    overallOccupancyPercent: 0,
    overallAttendanceTodayPercent: 0,
    totalContractedArr: 0,
    estimatedMrr: 0,
    totalCoreArr: 0,
    totalAddonArr: 0,
    totalPerStudentAddonArr: 0,
    totalFlatAddonArr: 0,
    totalPotentialTrialArr: 0,
    alertCount: 0
  });
  const [addonAdoption, setAddonAdoption] = useState([]);
  const [saasPricing, setSaasPricing] = useState(null);
  const [roleDistribution, setRoleDistribution] = useState([]);
  const [systemHealth, setSystemHealth] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [moduleCatalog, setModuleCatalog] = useState(DEFAULT_MODULE_CATALOG);
  const [systemSettings, setSystemSettings] = useState(null);
  const [settingsReloadTick, setSettingsReloadTick] = useState(0);
  const [schools, setSchools] = useState([]);
  const [topSchools, setTopSchools] = useState([]);
  const [recentSchools, setRecentSchools] = useState([]);
  const [schoolsPage, setSchoolsPage] = useState(1);
  const [schoolsPagination, setSchoolsPagination] = useState({
    page: 1,
    limit: SCHOOLS_PAGE_SIZE,
    total: 0,
    totalPages: 1
  });
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [dispatchLookupQuery, setDispatchLookupQuery] = useState('');
  const [dispatchSchoolOptions, setDispatchSchoolOptions] = useState([]);

  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [handoverCard, setHandoverCard] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [includeDemoSchools, setIncludeDemoSchools] = useState(false);
  const [enteringId, setEnteringId] = useState('');
  const [reportSchoolId, setReportSchoolId] = useState(null);
  const [accountModalSchool, setAccountModalSchool] = useState(null);

  // Điều phối chuyển sang tab Nhật ký của từng trường cụ thể
  const [auditJumpSchoolId, setAuditJumpSchoolId] = useState('all');
  const [auditJumpLogType, setAuditJumpLogType] = useState('school_audit');

  // Modal Tạo Trường Mới (lưu giữ bản nháp tự động qua useCreateSchoolDraft — chống mất dữ liệu khi click ra ngoài hoặc chuyển 3 tab, CRT-02)
  const [showCreateModal, setShowCreateModal] = useState(false);
  const allCatalogModuleKeys = useMemo(() => moduleCatalog.map((m) => m.key), [moduleCatalog]);
  const {
    createForm,
    setCreateForm,
    createAdvancedMode,
    setCreateAdvancedMode,
    createModalTab,
    setCreateModalTab,
    isCreateDraftDirty,
    resetCreateDraft,
    userCheck: createAdminUserCheck
  } = useCreateSchoolDraft({
    makeEmptyCreateForm,
    preschoolStandards: systemSettings?.preschoolStandards,
    allModuleKeys: allCatalogModuleKeys,
    isModalOpen: showCreateModal
  });
  const [showCreatePass, setShowCreatePass] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Modal Sửa Trường / Phân quyền / Tài khoản Admin Trường
  const [editingSchool, setEditingSchool] = useState(null);
  const [editModalTab, setEditModalTab] = useState('permissions');
  const [showCustomPricingBox, setShowCustomPricingBox] = useState(false);
  const [activePriceEditorKey, setActivePriceEditorKey] = useState('');
  const [editForm, setEditForm] = useState({
    name: '',
    representativeName: '',
    contactPhone: '',
    contactEmail: '',
    address: '',
    subscriptionPlan: 'professional',
    licenseExpiresAt: '',
    status: 'active',
    suspendedReason: '',
    adminUsername: 'admin',
    adminFullName: '',
    adminPhone: '',
    newAdminPassword: '',
    maxCampuses: 10,
    maxStudents: 800,
    maxStaff: 200,
    useCustomBasePrice: false,
    customBasePricePerStudentYear: '',
    discountPercent: 0,
    billingNote: '',
    addonOverrides: {},
    enabledModules: DEFAULT_MODULE_CATALOG.map((m) => m.key)
  });
  const [showEditPass, setShowEditPass] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');

  // Modal Kiểm tra nhanh Webhook theo mã trường cho SuperAdmin

  // Modal Gửi Thông báo Hệ thống / Cấp phép xuống đúng Trường được chọn
  const [showDispatchModal, setShowDispatchModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [dispatchForm, setDispatchForm] = useState({
    targetScope: 'single',
    schoolId: '',
    type: 'system',
    title: '',
    message: ''
  });
  const [dispatching, setDispatching] = useState(false);
  const [dispatchError, setDispatchError] = useState('');

  // Modal Tạm ngưng / Kích hoạt mở lại hoạt động Trường học (SA-06)
  const [statusModalSchool, setStatusModalSchool] = useState(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusSubmitting, setStatusSubmitting] = useState(false);
  const [statusModalError, setStatusModalError] = useState('');

  // Modal Xác nhận Lý do Phiên Hỗ trợ Kỹ thuật Trường học (SA-07 — thay cho window.prompt)
  const [supportModalSchool, setSupportModalSchool] = useState(null);
  const [supportReasonInput, setSupportReasonInput] = useState('');
  const [supportModalError, setSupportModalError] = useState('');

  // Modal Mở nhanh Phân hiệu 1 bước
  const [quickCampusSchool, setQuickCampusSchool] = useState(null);
  const [purgeModalState, setPurgeModalState] = useState({
    open: false,
    initialSchool: null,
    multiMode: false
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 260);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getSuperAdminSchools({
        page: schoolsPage,
        limit: SCHOOLS_PAGE_SIZE,
        search: debouncedSearch || undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        includeDemo: includeDemoSchools ? '1' : undefined
      });
      const payload = res.data?.data || {};
      setSummary((prev) => ({ ...prev, ...(payload.summary || {}) }));
      setAddonAdoption(payload.addonAdoption || []);
      setSaasPricing(payload.saasPricing || payload.settings?.saasPricing || null);
      setRoleDistribution(payload.roleDistribution || []);
      setSystemHealth(payload.systemHealth || null);
      setAlerts(payload.alerts || []);
      if (Array.isArray(payload.moduleCatalog) && payload.moduleCatalog.length > 0) {
        setModuleCatalog(payload.moduleCatalog);
      }
      if (payload.settings) {
        setSystemSettings(payload.settings);
      }
      setSchools(payload.schools || []);
      setTopSchools(payload.topSchools || payload.schools || []);
      setRecentSchools(payload.recentSchools || (payload.schools || []).slice(0, 6));
      if (payload.pagination) {
        setSchoolsPagination(payload.pagination);
      }
    } catch (err) {
      if (err.response?.status === 401) {
        localStorage.removeItem('superadmin_token');
        localStorage.removeItem('superadmin_user');
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        localStorage.removeItem('last_school_code');
        navigate('/login', { replace: true });
        return;
      }
      if (err.response?.data?.code === 'SUPERADMIN_2FA_SETUP_REQUIRED') {
        setActiveSection('profile');
      }
      setNotice({ type: 'error', text: err.response?.data?.message || 'Không thể tải dữ liệu điều hành hệ thống.' });
    } finally {
      setLoading(false);
    }
  }, [navigate, schoolsPage, debouncedSearch, statusFilter, includeDemoSchools, setActiveSection]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  // Cuộn về đầu trang mỗi khi chuyển mục SuperAdmin (C-05)
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    const mainEl = document.querySelector('.main-content');
    if (mainEl) mainEl.scrollTop = 0;
  }, [activeSection]);

  const handleSelectSection = (nextSection) => {
    setNotice(null);
    setActiveSection(nextSection);
  };

  // Tự ẩn banner thành công sau 6 giây để tránh dính sang thao tác khác (M-04)
  useEffect(() => {
    if (!notice || notice.type === 'error') return undefined;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const handleLogout = () => {
    localStorage.removeItem('superadmin_token');
    localStorage.removeItem('superadmin_user');
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('tenant');
    localStorage.removeItem('last_school_code');
    navigate('/login', { replace: true });
  };

  useEffect(() => {
    if (
      !showCreateModal &&
      !editingSchool &&
      !showDispatchModal &&
      !statusModalSchool &&
      !supportModalSchool
    ) {
      return undefined;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (statusModalSchool && !statusSubmitting) setStatusModalSchool(null);
        else if (supportModalSchool && !enteringId) setSupportModalSchool(null);
        else if (showCreateModal && !creating) setShowCreateModal(false);
        else if (editingSchool && !savingEdit) setEditingSchool(null);
        else if (showDispatchModal && !dispatching) setShowDispatchModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    showCreateModal,
    editingSchool,
    showDispatchModal,
    statusModalSchool,
    supportModalSchool,
    creating,
    savingEdit,
    dispatching,
    statusSubmitting,
    enteringId
  ]);

  const openDispatchNotificationModal = (school = null) => {
    setDispatchError('');
    setDispatchLookupQuery('');
    const fallbackList = recentSchools.length ? recentSchools : schools;
    const initialChoices = school
      ? [school, ...fallbackList.filter((s) => String(s._id) !== String(school._id))]
      : fallbackList;
    setDispatchSchoolOptions(initialChoices);
    setDispatchForm({
      targetScope: 'single',
      schoolId: school?._id || initialChoices[0]?._id || '',
      type: 'system',
      title: '',
      message: ''
    });
    setShowDispatchModal(true);
  };

  useEffect(() => {
    if (!showDispatchModal) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchSuperAdminSchoolsLookup({ q: dispatchLookupQuery.trim(), status: 'active', limit: 30 })
        .then((res) => {
          if (!cancelled && Array.isArray(res.data?.data)) {
            setDispatchSchoolOptions(res.data.data);
          }
        })
        .catch(() => {});
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showDispatchModal, dispatchLookupQuery]);

  const handleDispatchNotification = async (e) => {
    e.preventDefault();
    if (dispatching) return;
    setDispatching(true);
    setDispatchError('');
    try {
      const res = await dispatchSuperAdminNotification({
        targetScope: dispatchForm.targetScope,
        schoolId: dispatchForm.targetScope === 'single' ? dispatchForm.schoolId : undefined,
        type: dispatchForm.type,
        title: dispatchForm.title.trim(),
        message: dispatchForm.message.trim()
      });
      setShowDispatchModal(false);
      setNotice({ type: 'success', text: res.data?.message || 'Đã gửi thông báo hệ thống tới trường thành công.' });
    } catch (err) {
      setDispatchError(err.response?.data?.message || 'Không thể gửi thông báo tới trường.');
    } finally {
      setDispatching(false);
    }
  };

  const copyText = async (key, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(''), 2300);
    } catch {
      // Bỏ qua nếu trình duyệt chặn clipboard
    }
  };

  const openSchoolLogs = (schoolId = 'all', logType = 'school_audit') => {
    setAuditJumpSchoolId(schoolId || 'all');
    setAuditJumpLogType(logType);
    setActiveSection('audit');
  };

  const openCreateModal = () => {
    setCreateError('');
    setShowCreatePass(true);
    setActivePriceEditorKey('');
    // Chỉ khởi tạo trắng khi chưa có bản nháp đang nhập dở; nếu đang nhập dở mà click ra ngoài rồi mở lại thì giữ nguyên 100% (CRT-02)
    if (!isCreateDraftDirty && !createAdvancedMode) {
      resetCreateDraft();
      setShowCustomPricingBox(false);
    }
    setShowCreateModal(true);
  };

  const handleResetCreateFormDraft = () => {
    setCreateError('');
    setShowCustomPricingBox(false);
    setActivePriceEditorKey('');
    resetCreateDraft();
  };

  const toggleCreateModule = (modKey) => {
    setCreateForm((prev) => {
      const exists = prev.enabledModules.includes(modKey);
      if (exists && prev.enabledModules.length <= 1) return prev;
      return {
        ...prev,
        enabledModules: exists
          ? prev.enabledModules.filter((k) => k !== modKey)
          : [...prev.enabledModules, modKey]
      };
    });
  };

  const toggleModuleGroup = (setFormState, groupItems = []) => {
    const groupKeys = groupItems.map((m) => m.key);
    if (!groupKeys.length) return;
    setFormState((prev) => {
      const current = prev.enabledModules || [];
      const allEnabled = groupKeys.every((k) => current.includes(k));
      if (!allEnabled) {
        const merged = Array.from(new Set([...current, ...groupKeys]));
        return { ...prev, enabledModules: merged };
      }
      const remaining = current.filter((k) => !groupKeys.includes(k));
      if (remaining.length === 0) {
        return { ...prev, enabledModules: [groupKeys[0]] };
      }
      return { ...prev, enabledModules: remaining };
    });
  };

  const handleCreateSchool = async (e) => {
    e.preventDefault();
    if (creating) return;
    const cleanCode = createForm.code.trim().toUpperCase();
    const cleanName = createForm.name.trim();
    const cleanPhone = createForm.contactPhone.trim();
    const cleanEmail = createForm.contactEmail.trim();
    const cleanUser = createForm.adminUsername.trim();
    const plainPass = createForm.adminPassword;
    const minPassLen = systemSettings?.securityPolicy?.minPasswordLength || 6;

    if (cleanName.length < 2) {
      setCreateModalTab('info');
      setCreateError('Vui lòng nhập Tên trường học (tối thiểu 2 ký tự).');
      return;
    }
    if (!/^[A-Z0-9_-]{3,20}$/.test(cleanCode)) {
      setCreateModalTab('info');
      setCreateError('Mã trường chỉ gồm chữ in hoa, số, gạch nối/dưới (3–20 ký tự, VD: BINHMINH-HN).');
      return;
    }
    const phoneCheck = validateVietnamesePhoneStrict(cleanPhone, {
      allowLandlineOrHotline: true,
      fieldLabel: 'Số điện thoại liên hệ trường'
    });
    if (!phoneCheck.valid) {
      setCreateModalTab('info');
      setCreateError(phoneCheck.message);
      return;
    }
    const addrCheck = validateVietnameseAddress(createForm.address || '', {
      fieldLabel: 'Địa chỉ trường',
      maxLength: 300
    });
    if (!addrCheck.valid) {
      setCreateModalTab('info');
      setCreateError(addrCheck.message);
      return;
    }
    const repCheck = validateVietnamesePersonName(createForm.representativeName || '', {
      required: false,
      fieldLabel: 'Tên người đại diện trường'
    });
    if (!repCheck.valid) {
      setCreateModalTab('info');
      setCreateError(repCheck.message);
      return;
    }
    const adminNameCheck = validateVietnamesePersonName(createForm.adminFullName || '', {
      required: false,
      fieldLabel: 'Họ tên Admin trường'
    });
    if (!adminNameCheck.valid) {
      setCreateModalTab('admin');
      setCreateError(adminNameCheck.message);
      return;
    }
    const adminPhoneCheck = validateVietnamesePhoneStrict(createForm.adminPhone || '', {
      fieldLabel: 'SĐT Admin trường'
    });
    if (!adminPhoneCheck.valid) {
      setCreateModalTab('admin');
      setCreateError(adminPhoneCheck.message);
      return;
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setCreateModalTab('info');
      setCreateError('Email liên hệ chưa đúng định dạng.');
      return;
    }
    const reqMaxCampuses = Number(createForm.maxCampuses);
    if (!Number.isInteger(reqMaxCampuses) || reqMaxCampuses < 1 || reqMaxCampuses > 100) {
      setCreateModalTab('info');
      setCreateError('Hạn mức Số phân hiệu / cơ sở tối đa phải là số nguyên từ 1 đến 100.');
      return;
    }
    const reqMaxStudents = Number(createForm.maxStudents);
    if (!Number.isInteger(reqMaxStudents) || reqMaxStudents < 1 || reqMaxStudents < 10 || reqMaxStudents > 20000) {
      setCreateModalTab('info');
      setCreateError(
        reqMaxStudents < 1
          ? 'Hạn mức Học sinh tối đa phải từ 1 trở lên (tối thiểu 10 học sinh theo gói cấp phép).'
          : 'Hạn mức Học sinh tối đa phải là số nguyên từ 10 đến 20.000.'
      );
      return;
    }
    const reqMaxEmployees = Number(createForm.maxStaff);
    if (!Number.isInteger(reqMaxEmployees) || reqMaxEmployees < 1 || reqMaxEmployees < 5 || reqMaxEmployees > 5000) {
      setCreateModalTab('info');
      setCreateError(
        reqMaxEmployees < 1
          ? 'Hạn mức Nhân sự tối đa phải từ 1 trở lên (tối thiểu 5 nhân sự theo gói cấp phép).'
          : 'Hạn mức Nhân sự tối đa phải là số nguyên từ 5 đến 5.000.'
      );
      return;
    }
    if (!/^[a-zA-Z0-9._-]{3,50}$/.test(cleanUser)) {
      setCreateModalTab('admin');
      setCreateError('Tên đăng nhập Admin chỉ gồm chữ không dấu, số, dấu chấm/gạch (3–50 ký tự).');
      return;
    }
    if (plainPass.length < minPassLen) {
      setCreateModalTab('admin');
      setCreateError(`Mật khẩu Admin trường cần tối thiểu ${minPassLen} ký tự.`);
      return;
    }
    setCreating(true);
    setCreateError('');
    try {
      const res = await createSchoolWithAdmin({
        code: cleanCode,
        name: createForm.name.trim(),
        representativeName: createForm.representativeName.trim(),
        contactPhone: createForm.contactPhone.trim(),
        contactEmail: createForm.contactEmail.trim(),
        address: createForm.address.trim(),
        subscriptionPlan: createForm.subscriptionPlan,
        licenseExpiresAt: createForm.licenseExpiresAt || null,
        adminUsername: cleanUser,
        adminPassword: plainPass,
        requirePasswordChangeOnFirstLogin: true,
        adminFullName: (createForm.adminFullName || createForm.representativeName).trim(),
        adminPhone: (createForm.adminPhone || createForm.contactPhone).trim(),
        adminEmail: createForm.contactEmail.trim(),
        enabledModules: createForm.enabledModules,
        quotas: {
          maxCampuses: Number(createForm.maxCampuses),
          maxStudents: Number(createForm.maxStudents),
          maxStaff: Number(createForm.maxStaff)
        },
        saasBilling: {
          useCustomBasePrice: Boolean(createForm.useCustomBasePrice),
          customBasePricePerStudentYear: createForm.useCustomBasePrice
            ? Number(createForm.customBasePricePerStudentYear || 0)
            : null,
          discountPercent: Number(createForm.discountPercent || 0),
          billingNote: createForm.billingNote,
          addonOverrides: serializeAddonOverrides(createForm.addonOverrides)
        }
      });
      const handoverSnapshot = {
        schoolCode: cleanCode,
        schoolName: createForm.name.trim(),
        username: cleanUser,
        password: plainPass,
        webhookUrl: buildSchoolWebhookTemplate(cleanCode)
      };
      setShowCreateModal(false);
      handleResetCreateFormDraft();
      setHandoverCard(handoverSnapshot);
      await load();
      setNotice({ type: 'success', text: res.data?.message || 'Đã khởi tạo trường học mới kèm tài khoản Admin riêng.' });
    } catch (err) {
      const msg = err.response?.data?.message || 'Không thể khởi tạo trường học mới.';
      if (/(tên trường|mã trường|hạn mức|phân hiệu|học sinh|nhân sự|email|điện thoại|địa chỉ)/i.test(msg)) {
        setCreateModalTab('info');
      }
      setCreateError(msg);
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (school, initialTab = 'permissions') => {
    const fullSchool =
      schools.find((s) => String(s._id) === String(school._id)) ||
      topSchools.find((s) => String(s._id) === String(school._id)) ||
      recentSchools.find((s) => String(s._id) === String(school._id)) ||
      school;
    const overrideObj = {};
    for (const ov of fullSchool.saasBilling?.addonOverrides || []) {
      if (ov?.moduleKey && ['free', 'per_student_year', 'flat_school_year'].includes(ov.pricingMode)) {
        overrideObj[ov.moduleKey] = {
          pricingMode: ov.pricingMode,
          price: ov.pricingMode === 'free' ? 0 : Math.max(0, Number(ov.price) || 0)
        };
      }
    }
    const hasCustomPricing =
      Boolean(fullSchool.saasBilling?.useCustomBasePrice) || Number(fullSchool.saasBilling?.discountPercent || 0) > 0;
    setEditingSchool(fullSchool);
    setEditModalTab(['permissions', 'info', 'campuses', 'admin'].includes(initialTab) ? initialTab : 'permissions');
    setShowCustomPricingBox(hasCustomPricing);
    setActivePriceEditorKey('');
    setShowEditPass(false);
    setEditForm({
      name: fullSchool.name || '',
      representativeName: fullSchool.representativeName || fullSchool.primaryAdmin?.fullName || '',
      contactPhone: fullSchool.contactPhone || fullSchool.primaryAdmin?.phone || '',
      contactEmail: fullSchool.contactEmail || fullSchool.primaryAdmin?.email || '',
      address: fullSchool.address || fullSchool.campuses?.[0]?.address || '',
      subscriptionPlan: fullSchool.subscriptionPlan || 'professional',
      isDemoTenant: Boolean(fullSchool.isDemoTenant),
      licenseExpiresAt: fullSchool.licenseExpiresAt
        ? new Date(fullSchool.licenseExpiresAt).toISOString().slice(0, 10)
        : '',
      status: fullSchool.status || 'active',
      suspendedReason: fullSchool.suspendedReason || '',
      adminUsername: fullSchool.primaryAdmin?.username || `admin_${String(fullSchool.code || '').toLowerCase()}`,
      adminFullName: fullSchool.primaryAdmin?.fullName || '',
      adminPhone: fullSchool.primaryAdmin?.phone || '',
      newAdminPassword: '',
      maxCampuses: fullSchool.quotas?.maxCampuses || 3,
      maxStudents: fullSchool.quotas?.maxStudents || 800,
      maxStaff: fullSchool.quotas?.maxStaff || 200,
      useCustomBasePrice: Boolean(fullSchool.saasBilling?.useCustomBasePrice),
      customBasePricePerStudentYear:
        fullSchool.saasBilling?.customBasePricePerStudentYear ?? (saasPricing?.basePricePerStudentYear || 100000),
      discountPercent: fullSchool.saasBilling?.discountPercent || 0,
      billingNote: fullSchool.saasBilling?.billingNote || '',
      addonOverrides: overrideObj,
      enabledModules: Array.isArray(fullSchool.enabledModules)
        ? [...fullSchool.enabledModules]
        : moduleCatalog.map((m) => m.key)
    });
    setEditError('');
  };

  const toggleEditModule = (modKey) => {
    setEditForm((prev) => {
      const exists = prev.enabledModules.includes(modKey);
      if (exists && prev.enabledModules.length <= 1) return prev;
      return {
        ...prev,
        enabledModules: exists
          ? prev.enabledModules.filter((k) => k !== modKey)
          : [...prev.enabledModules, modKey]
      };
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingSchool || savingEdit) return;
    if (!String(editForm.name || '').trim() || String(editForm.name).trim().length < 2) {
      setEditModalTab('info');
      setEditError('Tên trường học phải có tối thiểu 2 ký tự.');
      return;
    }
    const editPhoneCheck = validateVietnamesePhoneStrict(editForm.contactPhone || '', {
      allowLandlineOrHotline: true,
      fieldLabel: 'Số điện thoại liên hệ trường'
    });
    if (!editPhoneCheck.valid) {
      setEditModalTab('info');
      setEditError(editPhoneCheck.message);
      return;
    }
    const editAddrCheck = validateVietnameseAddress(editForm.address || '', {
      fieldLabel: 'Địa chỉ trường',
      maxLength: 300
    });
    if (!editAddrCheck.valid) {
      setEditModalTab('info');
      setEditError(editAddrCheck.message);
      return;
    }
    const editRepCheck = validateVietnamesePersonName(editForm.representativeName || '', {
      required: false,
      fieldLabel: 'Tên người đại diện trường'
    });
    if (!editRepCheck.valid) {
      setEditModalTab('info');
      setEditError(editRepCheck.message);
      return;
    }
    if (String(editForm.adminFullName || '').trim()) {
      const editAdminNameCheck = validateVietnamesePersonName(editForm.adminFullName, {
        fieldLabel: 'Họ tên Admin trường'
      });
      if (!editAdminNameCheck.valid) {
        setEditModalTab('admin');
        setEditError(editAdminNameCheck.message);
        return;
      }
    }
    if (String(editForm.adminPhone || '').trim()) {
      const editAdminPhoneCheck = validateVietnamesePhoneStrict(editForm.adminPhone, {
        fieldLabel: 'SĐT Admin trường'
      });
      if (!editAdminPhoneCheck.valid) {
        setEditModalTab('admin');
        setEditError(editAdminPhoneCheck.message);
        return;
      }
    }
    const cleanEditEmail = String(editForm.contactEmail || '').trim();
    if (cleanEditEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEditEmail)) {
      setEditModalTab('info');
      setEditError('Email liên hệ chưa đúng định dạng.');
      return;
    }
    const reqMaxCampuses = Number(editForm.maxCampuses);
    if (!Number.isInteger(reqMaxCampuses) || reqMaxCampuses < 1 || reqMaxCampuses > 100) {
      setEditModalTab('campuses');
      setEditError('Số phân hiệu tối đa phải là số nguyên từ 1 đến 100.');
      return;
    }
    // NOTE: Chỉ so với phân hiệu ĐANG HOẠT ĐỘNG; phân hiệu đã khóa không tính vào hạn mức.
    const activeCampusCount = editingSchool.activeCampusCount ?? (editingSchool.campusCount || 1);
    if (reqMaxCampuses < activeCampusCount) {
      setEditModalTab('campuses');
      setEditError(
        `Trường đang có ${activeCampusCount} phân hiệu hoạt động. Hãy khóa bớt ${activeCampusCount - reqMaxCampuses} phân hiệu bên dưới trước khi giảm còn ${reqMaxCampuses}.`
      );
      return;
    }
    const reqMaxStu = Number(editForm.maxStudents);
    if (!Number.isInteger(reqMaxStu) || reqMaxStu < 1 || reqMaxStu < 10 || reqMaxStu > 20000) {
      setEditModalTab('info');
      setEditError(
        reqMaxStu < 1
          ? 'Hạn mức Học sinh tối đa phải từ 1 trở lên (tối thiểu 10 học sinh).'
          : 'Hạn mức Học sinh tối đa phải là số nguyên từ 10 đến 20.000.'
      );
      return;
    }
    if (editingSchool.studentCount > 0 && reqMaxStu < editingSchool.studentCount) {
      setEditModalTab('info');
      setEditError(
        `Không thể hạ hạn mức học sinh (${reqMaxStu}) thấp hơn số học sinh hiện có (${editingSchool.studentCount}).`
      );
      return;
    }
    const reqMaxStaff = Number(editForm.maxStaff);
    if (!Number.isInteger(reqMaxStaff) || reqMaxStaff < 1 || reqMaxStaff < 5 || reqMaxStaff > 5000) {
      setEditModalTab('info');
      setEditError(
        reqMaxStaff < 1
          ? 'Hạn mức Nhân sự tối đa phải từ 1 trở lên (tối thiểu 5 nhân sự).'
          : 'Hạn mức Nhân sự tối đa phải là số nguyên từ 5 đến 5.000.'
      );
      return;
    }
    if (editingSchool.staffCount > 0 && reqMaxStaff < editingSchool.staffCount) {
      setEditModalTab('info');
      setEditError(
        `Không thể hạ hạn mức nhân sự (${reqMaxStaff}) thấp hơn số nhân sự hiện có (${editingSchool.staffCount}).`
      );
      return;
    }
    if (editForm.status === 'suspended' && String(editForm.suspendedReason || '').trim().length < 5) {
      setEditModalTab('info');
      setEditError('Vui lòng nhập lý do tạm ngưng trường học (tối thiểu 5 ký tự) để lưu nhật ký kiểm toán.');
      return;
    }
    if (
      editForm.status === 'suspended' &&
      editingSchool.status !== 'suspended' &&
      !(await confirmAction(
        `Xác nhận TẠM NGƯNG hoạt động trường "${editForm.name || editingSchool.name}"?\n\nLý do: ${String(editForm.suspendedReason).trim()}\nCảnh báo: Toàn bộ phiên đăng nhập của tài khoản thuộc trường này sẽ bị thu hồi ngay lập tức.`
      ))
    ) {
      return;
    }
    setSavingEdit(true);
    setEditError('');
    const plainResetPass = editForm.newAdminPassword.trim();
    const cleanAdminUser = editForm.adminUsername.trim();
    try {
      await updateSchoolAndAdmin(editingSchool._id, {
        name: editForm.name,
        representativeName: editForm.representativeName,
        contactPhone: editForm.contactPhone,
        contactEmail: editForm.contactEmail,
        address: editForm.address,
        subscriptionPlan: editForm.subscriptionPlan,
        isDemoTenant: Boolean(editForm.isDemoTenant),
        licenseExpiresAt: editForm.licenseExpiresAt || null,
        status: editForm.status,
        suspendedReason: editForm.status === 'suspended' ? String(editForm.suspendedReason || '').trim() : '',
        adminUsername: cleanAdminUser,
        adminFullName: editForm.adminFullName,
        adminPhone: editForm.adminPhone,
        newAdminPassword: plainResetPass,
        enabledModules: editForm.enabledModules,
        quotas: {
          maxCampuses: Number(editForm.maxCampuses),
          maxStudents: Number(editForm.maxStudents),
          maxStaff: Number(editForm.maxStaff)
        },
        saasBilling: {
          useCustomBasePrice: Boolean(editForm.useCustomBasePrice),
          customBasePricePerStudentYear: editForm.useCustomBasePrice
            ? Number(editForm.customBasePricePerStudentYear || 0)
            : null,
          discountPercent: Number(editForm.discountPercent || 0),
          billingNote: editForm.billingNote,
          addonOverrides: serializeAddonOverrides(editForm.addonOverrides)
        }
      });
      if (plainResetPass) {
        setHandoverCard({
          schoolCode: editingSchool.code,
          schoolName: editForm.name,
          username: cleanAdminUser,
          password: plainResetPass,
          webhookUrl: buildSchoolWebhookTemplate(editingSchool.code)
        });
      }
      setEditingSchool(null);
      await load();
      setNotice({ type: 'success', text: 'Đã lưu cấu hình trường học, tài khoản Admin riêng và phân hệ chức năng.' });
    } catch (err) {
      const msg = err.response?.data?.message || 'Không thể lưu cập nhật.';
      if (/phân hiệu/i.test(msg)) {
        setEditModalTab('campuses');
      } else if (/(tên trường|hạn mức|học sinh|nhân sự|email|điện thoại|địa chỉ|tạm ngưng)/i.test(msg)) {
        setEditModalTab('info');
      }
      setEditError(msg);
    } finally {
      setSavingEdit(false);
    }
  };

  const openStatusToggleModal = (school) => {
    const fullSchool =
      schools.find((s) => String(s._id) === String(school._id)) ||
      topSchools.find((s) => String(s._id) === String(school._id)) ||
      recentSchools.find((s) => String(s._id) === String(school._id)) ||
      school;
    setStatusModalSchool(fullSchool);
    setStatusReason(fullSchool.status === 'active' ? 'Tạm dừng theo đề nghị của Ban Giám hiệu' : '');
    setStatusModalError('');
  };

  const handleConfirmToggleSchoolStatus = async (e) => {
    e.preventDefault();
    if (!statusModalSchool || statusSubmitting) return;
    const isSuspending = statusModalSchool.status === 'active';
    const cleanReason = statusReason.trim();
    if (isSuspending && cleanReason.length < 5) {
      setStatusModalError('Vui lòng nhập lý do tạm ngưng trường học (tối thiểu 5 ký tự).');
      return;
    }
    setStatusSubmitting(true);
    setStatusModalError('');
    try {
      const res = await toggleSuperAdminSchoolStatus(statusModalSchool._id, {
        status: isSuspending ? 'suspended' : 'active',
        reason: cleanReason
      });
      setStatusModalSchool(null);
      await load();
      setNotice({
        type: 'success',
        text:
          res.data?.message ||
          (isSuspending
            ? `Đã tạm ngưng trường ${statusModalSchool.name} và thu hồi phiên đăng nhập.`
            : `Đã kích hoạt mở lại trường ${statusModalSchool.name}.`)
      });
    } catch (err) {
      setStatusModalError(err.response?.data?.message || 'Không thể cập nhật trạng thái hoạt động của trường.');
    } finally {
      setStatusSubmitting(false);
    }
  };

  const handleEnterSchool = (school) => {
    if (enteringId) return;
    setSupportModalSchool(school);
    setSupportReasonInput('Hỗ trợ cấu hình ban đầu & kiểm tra kỹ thuật theo yêu cầu của Nhà trường');
    setSupportModalError('');
  };

  const handleConfirmEnterSchool = async (e) => {
    e.preventDefault();
    if (!supportModalSchool || enteringId) return;
    const supportReason = supportReasonInput.trim();
    if (supportReason.length < 6) {
      setSupportModalError(
        'Vui lòng nhập lý do hỗ trợ kỹ thuật cụ thể (tối thiểu 6 ký tự) để lưu Nhật ký Kiểm toán.'
      );
      return;
    }

    setEnteringId(supportModalSchool._id);
    setSupportModalError('');
    try {
      const res = await enterSchoolWorkspace(supportModalSchool._id, { supportReason });
      const { token, tenant, user } = res.data || {};
      if (token && user) {
        const currentSuperToken = localStorage.getItem('superadmin_token') || localStorage.getItem('token');
        if (currentSuperToken) {
          localStorage.setItem('superadmin_token', currentSuperToken);
          localStorage.setItem('superadmin_user', JSON.stringify(superUser));
        }
        localStorage.setItem('token', token);
        localStorage.setItem('user', JSON.stringify(user));
        if (tenant) {
          localStorage.setItem('tenant', JSON.stringify(tenant));
        } else {
          localStorage.removeItem('tenant');
        }
        window.dispatchEvent(new Event('user-updated'));
        window.dispatchEvent(new Event('tenant-updated'));
        setSupportModalSchool(null);
        navigate('/campuses');
      }
    } catch (err) {
      setSupportModalError(err.response?.data?.message || 'Không thể chuyển vào không gian trường này.');
    } finally {
      setEnteringId('');
    }
  };

  const filteredSchools = schools;

  const addonCatalogMap = useMemo(() => {
    const list = saasPricing?.addonCatalog || [];
    return new Map(list.map((a) => [a.moduleKey, a]));
  }, [saasPricing]);

  const setFormAddonOverride = (setter, moduleKey, stdAddon, nextMode, nextPrice) => {
    const cleanMode = ['free', 'per_student_year', 'flat_school_year'].includes(nextMode)
      ? nextMode
      : stdAddon.pricingMode;
    const cleanPrice = cleanMode === 'free' ? 0 : Math.max(0, Math.round(Number(nextPrice) || 0));
    setter((prev) => ({
      ...prev,
      addonOverrides: {
        ...(prev.addonOverrides || {}),
        [moduleKey]: {
          pricingMode: cleanMode,
          price: cleanPrice
        }
      }
    }));
  };

  const resetFormAddonOverride = (setter, moduleKey) => {
    setter((prev) => {
      const next = { ...(prev.addonOverrides || {}) };
      delete next[moduleKey];
      return { ...prev, addonOverrides: next };
    });
  };

  const estimateModalBilling = (formState, actualStudents = 0, schoolMinStudentsOverride = null) => {
    const stdBase = saasPricing?.basePricePerStudentYear ?? 100000;
    const minStu = schoolMinStudentsOverride != null
      ? Number(schoolMinStudentsOverride) || 0
      : (saasPricing?.minBillableStudentsPerSchool ?? 30);
    const unitBase = formState.useCustomBasePrice
      ? Math.max(0, Number(formState.customBasePricePerStudentYear) || 0)
      : stdBase;
    const billableStudents = Math.max(Number(actualStudents) || 0, minStu);
    const coreArr = billableStudents * unitBase;

    let addonArr = 0;
    let addonCount = 0;
    let customAddonCount = 0;
    for (const modKey of formState.enabledModules || []) {
      const addon = addonCatalogMap.get(modKey);
      if (addon) {
        addonCount += 1;
        const ov = formState.addonOverrides?.[modKey];
        if (ov) customAddonCount += 1;
        const effMode = ov?.pricingMode || addon.pricingMode;
        const effPrice = ov ? (effMode === 'free' ? 0 : Math.max(0, Number(ov.price) || 0)) : addon.price;
        if (effMode !== 'free') {
          addonArr += effMode === 'flat_school_year' ? effPrice : billableStudents * effPrice;
        }
      }
    }
    const subtotal = coreArr + addonArr;
    const discPct = Math.min(100, Math.max(0, Number(formState.discountPercent) || 0));
    const netArr = Math.max(0, Math.round(subtotal * (1 - discPct / 100)));
    return {
      billableStudents,
      unitBase,
      coreArr,
      addonArr,
      addonCount,
      customAddonCount,
      discPct,
      netArr,
      isTrial: formState.subscriptionPlan === 'trial'
    };
  };

  const renderModalModuleCard = (mod, formState, setFormState, toggleFn) => {
    const checked = formState.enabledModules.includes(mod.key);
    const compactMeta = COMPACT_MODULE_META.get(mod.key);
    const shortLabel = compactMeta?.label || mod.label;
    const shortDesc = compactMeta?.desc || mod.desc;
    const addonCfg = addonCatalogMap.get(mod.key);
    const ov = addonCfg ? formState.addonOverrides?.[mod.key] : null;
    const effMode = ov?.pricingMode || addonCfg?.pricingMode || 'per_student_year';
    const effPrice = ov ? (effMode === 'free' ? 0 : Number(ov.price ?? 0)) : Number(addonCfg?.price ?? 0);
    const isPriceOpen = activePriceEditorKey === mod.key;

    return (
      <div key={mod.key} className={`sa-module-card-box ${checked ? 'checked' : ''}`}>
        <div className="sa-module-card-row">
          <label className="sa-module-card-top">
            <input
              type="checkbox"
              checked={checked}
              onChange={() => toggleFn(mod.key)}
            />
            <span className="sa-module-card-copy">
              <strong className="sa-module-card-title">{shortLabel}</strong>
              {shortDesc && <small className="sa-module-item-desc">{shortDesc}</small>}
            </span>
          </label>

          <div className="sa-module-card-side">
            {addonCfg ? (
              <>
                <span
                  className={`sa-addon-price-pill ${effMode === 'free' || effPrice <= 0 ? 'is-free' : ''} ${ov ? 'is-custom' : ''}`}
                  title={ov ? 'Đang áp dụng mức giá riêng cho trường này' : 'Mức giá Add-on chuẩn hệ thống'}
                >
                  {effMode === 'free' || effPrice <= 0
                    ? 'Miễn phí 0đ'
                    : effMode === 'flat_school_year'
                      ? `${ov ? 'Riêng ' : ''}+${formatCompactVnd(effPrice)}/năm`
                      : `${ov ? 'Riêng ' : ''}+${formatCompactVnd(effPrice)}/HS`}
                </span>
                {checked && (
                  <button
                    type="button"
                    className={`sa-addon-price-edit-chip ${isPriceOpen ? 'active' : ''}`}
                    data-no-progress="true"
                    onClick={() => setActivePriceEditorKey(isPriceOpen ? '' : mod.key)}
                  >
                    {isPriceOpen ? 'Đóng' : ov ? 'Sửa giá' : 'Đổi giá'}
                  </button>
                )}
              </>
            ) : (
              <span className="sa-core-pill">Gói Nền</span>
            )}
          </div>
        </div>

        {checked && addonCfg && isPriceOpen && (
          <div className={`sa-module-inline-price-bar ${ov ? 'is-overridden' : ''}`}>
            <button
              type="button"
              className={`sa-quick-free-chip ${effMode === 'free' ? 'active' : ''}`}
              data-no-progress="true"
              onClick={() => setFormAddonOverride(setFormState, mod.key, addonCfg, 'free', 0)}
            >
              Tặng 0đ
            </button>

            <div className="sa-module-inline-price-inputs">
              <select
                aria-label={`Kiểu tính giá ${shortLabel}`}
                value={effMode}
                onChange={(e) => {
                  const nextM = e.target.value;
                  const suggestedPrice =
                    nextM === 'free'
                      ? 0
                      : nextM === addonCfg.pricingMode
                        ? addonCfg.price
                        : nextM === 'flat_school_year'
                          ? Math.max(400000, effPrice > 100000 ? effPrice : (effPrice || 15000) * 30)
                          : effPrice > 100000
                            ? 15000
                            : effPrice || 15000;
                  setFormAddonOverride(setFormState, mod.key, addonCfg, nextM, suggestedPrice);
                }}
              >
                <option value="per_student_year">Theo HS / năm</option>
                <option value="flat_school_year">Trọn gói / năm</option>
                <option value="free">Miễn phí (0 đ)</option>
              </select>
              {effMode !== 'free' && (
                <CurrencyInput
                  min={0}
                  aria-label={`Đơn giá Add-on ${shortLabel}`}
                  value={effPrice}
                  onChange={(e) =>
                    setFormAddonOverride(setFormState, mod.key, addonCfg, effMode, e.target.value)
                  }
                />
              )}
              {ov && (
                <button
                  type="button"
                  className="sa-reset-override-btn"
                  data-no-progress="true"
                  title={`Khôi phục giá chuẩn (${formatCurrency(addonCfg.price)})`}
                  onClick={() => resetFormAddonOverride(setFormState, mod.key)}
                >
                  ↺ Chuẩn
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderPermissionsTabPanel = (formState, setFormState, toggleFn, onOpenGlobalPricing) => {
    const corePresetKeys = saasPricing?.coreModules?.length
      ? saasPricing.coreModules
      : CORE_ONLY_PRESET_MODULES;
    const basicPresetKeys = BASIC_PRESET_MODULES;
    const allModuleKeys = moduleCatalog.map((m) => m.key);
    const isCoreActive = isSameModuleSet(formState.enabledModules, corePresetKeys);
    const isBasicActive = isSameModuleSet(formState.enabledModules, basicPresetKeys);
    const isAllActive = isSameModuleSet(formState.enabledModules, allModuleKeys);
    const stdBasePrice = saasPricing?.basePricePerStudentYear ?? 100000;
    const hasCustomDeal =
      Boolean(formState.useCustomBasePrice) || Number(formState.discountPercent || 0) > 0;

    return (
      <div className="sa-perm-panel-stack">
        {/* THANH CHỌN NHANH GÓI & ƯU ĐÃI GIÁ TRONG 1 DÒNG GỌN NHẸ */}
        <div className="sa-perm-toolbar">
          <div className="sa-preset-bar">
            <span className="sa-preset-caption">Chọn nhanh:</span>
            <button
              type="button"
              className={`sa-preset-btn ${isCoreActive ? 'active' : ''}`}
              data-no-progress="true"
              onClick={() => setFormState((p) => ({ ...p, enabledModules: [...corePresetKeys] }))}
            >
              Gói Nền ({corePresetKeys.length})
            </button>
            <button
              type="button"
              className={`sa-preset-btn ${isBasicActive ? 'active' : ''}`}
              data-no-progress="true"
              onClick={() => setFormState((p) => ({ ...p, enabledModules: [...basicPresetKeys] }))}
            >
              Tiêu chuẩn + Bếp &amp; Đón trả ({basicPresetKeys.length})
            </button>
            <button
              type="button"
              className={`sa-preset-btn ${isAllActive ? 'active' : ''}`}
              data-no-progress="true"
              onClick={() => setFormState((p) => ({ ...p, enabledModules: [...allModuleKeys] }))}
            >
              Đầy đủ tất cả ({allModuleKeys.length})
            </button>
          </div>

          <button
            type="button"
            className={`sa-deal-toggle-btn ${showCustomPricingBox || hasCustomDeal ? 'active' : ''}`}
            data-no-progress="true"
            onClick={() => setShowCustomPricingBox((v) => !v)}
          >
            <Icon name="money" size={14} />
            <span>
              {hasCustomDeal
                ? `Ưu đãi riêng${Number(formState.discountPercent) > 0 ? ` (−${formState.discountPercent}%)` : ''}`
                : 'Đơn giá & Chiết khấu'}
            </span>
            <Icon name={showCustomPricingBox ? 'chevronUp' : 'chevronDown'} size={14} />
          </button>
        </div>

        {/* NGĂN TÙY CHỈNH ĐƠN GIÁ NỀN & CHIẾT KHẤU (MỞ KHI CẦN, KHÔNG CHIẾM DIỆN TÍCH MẶC ĐỊNH) */}
        {showCustomPricingBox && (
          <div className="sa-custom-pricing-drawer">
            <div className="sa-custom-pricing-grid">
              <div className="sa-custom-switch-box">
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(formState.useCustomBasePrice)}
                  className={`sa-clean-switch ${formState.useCustomBasePrice ? 'on' : ''}`}
                  data-no-progress="true"
                  onClick={() =>
                    setFormState((p) => ({
                      ...p,
                      useCustomBasePrice: !p.useCustomBasePrice,
                      customBasePricePerStudentYear:
                        p.customBasePricePerStudentYear || stdBasePrice
                    }))
                  }
                >
                  <span className="sa-clean-switch-knob" />
                </button>
                <div
                  className="sa-custom-switch-copy"
                  onClick={() =>
                    setFormState((p) => ({
                      ...p,
                      useCustomBasePrice: !p.useCustomBasePrice,
                      customBasePricePerStudentYear:
                        p.customBasePricePerStudentYear || stdBasePrice
                    }))
                  }
                >
                  <strong>Đơn giá Gói Nền riêng</strong>
                  <small>Chuẩn hệ thống: {formatCurrency(stdBasePrice)}/HS/năm</small>
                </div>
              </div>

              <label>
                Đơn giá Gói Nền / HS / năm (đ)
                <CurrencyInput
                  min={0}
                  disabled={!formState.useCustomBasePrice}
                  value={
                    formState.useCustomBasePrice
                      ? formState.customBasePricePerStudentYear
                      : stdBasePrice
                  }
                  onChange={(e) =>
                    setFormState({ ...formState, customBasePricePerStudentYear: e.target.value })
                  }
                />
              </label>

              <label>
                Chiết khấu hợp đồng (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={formState.discountPercent}
                  onChange={(e) => setFormState({ ...formState, discountPercent: e.target.value })}
                />
              </label>
            </div>

            <div className="sa-custom-pricing-foot">
              <span>Mẹo: Bấm <strong>&quot;Đổi giá&quot;</strong> trên từng thẻ Add-on bên dưới nếu muốn tặng 0đ hoặc đặt giá riêng cho trường.</span>
              <button
                type="button"
                className="sa-link-inline-btn"
                data-no-progress="true"
                onClick={onOpenGlobalPricing}
              >
                Mở bảng giá chuẩn hệ thống ↗
              </button>
            </div>
          </div>
        )}

        {/* 4 NHÓM TÍNH NĂNG GỌN GÀNG, ĐỒNG ĐỀU CHIỀU CAO, BẬT/TẮT CẢ NHÓM 1 CHẠM */}
        <div className="sa-module-groups-wrap">
          {MODULE_GROUPS.map((grp) => {
            const groupItems = moduleCatalog.filter((m) => (m.group || 'Lớp học & Học sinh') === grp.key);
            if (!groupItems.length) return null;
            const enabledInGroup = groupItems.filter((m) => formState.enabledModules.includes(m.key)).length;
            const allGroupOn = enabledInGroup === groupItems.length;

            return (
              <div key={grp.key} className="sa-module-group-block">
                <div className="sa-module-group-title">
                  <span>{grp.shortTitle}</span>
                  <div className="sa-module-group-actions">
                    <span className="sa-module-group-counter">
                      {enabledInGroup}/{groupItems.length} bật
                    </span>
                    <button
                      type="button"
                      className={`sa-group-toggle-btn ${allGroupOn ? 'is-all-on' : ''}`}
                      data-no-progress="true"
                      onClick={() => toggleModuleGroup(setFormState, groupItems)}
                    >
                      {allGroupOn ? 'Tắt nhóm' : 'Bật cả nhóm'}
                    </button>
                  </div>
                </div>
                <div className="superadmin-module-grid">
                  {groupItems.map((mod) =>
                    renderModalModuleCard(mod, formState, setFormState, toggleFn)
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const navItems = [
    {
      id: 'overview',
      label: 'Tổng quan Hệ thống',
      icon: 'chart',
      theme: 'system',
      badge: alerts.length > 0 ? alerts.length : null,
      alertBadge: alerts.length > 0
    },
    {
      id: 'analytics',
      label: 'Báo cáo Tăng trưởng & Doanh thu',
      icon: 'activity',
      theme: 'finance',
      badge: null,
      alertBadge: false
    },
    {
      id: 'schools',
      label: 'Quản lý Trường & Tài khoản',
      icon: 'classes',
      theme: 'student',
      badge: summary.totalSchools || 0,
      alertBadge: false
    },
    {
      id: 'nutrition_library',
      label: 'Kho Món ăn & Thực đơn Mẫu',
      icon: 'utensils',
      theme: 'student',
      badge: 'Chuẩn',
      alertBadge: false
    },
    {
      id: 'audit',
      label: 'Nhật ký Từng Trường & Log',
      icon: 'fileText',
      theme: 'personal',
      badge: null,
      alertBadge: false
    },
    {
      id: 'settings',
      label: 'Cấu hình chung Hệ thống',
      icon: 'settings',
      theme: 'ops',
      badge: null,
      alertBadge: false
    }
  ];

  const sectionTitleMap = {
    overview: {
      title: 'Tổng quan Hệ thống Đa Trường'
    },
    analytics: {
      title: 'Báo cáo Tăng trưởng & Doanh thu'
    },
    schools: {
      title: 'Quản lý Trường & Tài khoản'
    },
    nutrition_library: {
      title: 'Kho Món ăn Chuẩn & Thực đơn Tuần Mẫu Mặc định'
    },
    audit: {
      title: 'Nhật ký Hệ thống & Webhook'
    },
    settings: {
      title: 'Cấu hình Hệ thống'
    },
    profile: {
      title: 'Tài khoản & Bảo mật Cá nhân'
    }
  };

  const renderSidebarContent = (isMobile = false) => (
    <>
      {isMobile ? (
        <div className="mobile-sidebar-header">
          <div className="brand">
            <HoaNangBrandMark title="Kindexa" subtitle="Trung tâm Đa Trường" iconSize={42} />
          </div>
          <button type="button" className="mobile-nav-close" onClick={() => setMobileNavOpen(false)} aria-label="Đóng menu">
            <Icon name="close" size={20} />
          </button>
        </div>
      ) : (
        <div className="brand">
          <HoaNangBrandMark title="Kindexa" subtitle="Trung tâm Đa Trường" iconSize={44} />
        </div>
      )}

      <div className="school-tenant-badge" title="Quyền Quản trị Tổng toàn hệ thống">
        <span className="tenant-status-dot" />
        <div className="tenant-info-text">
          <span className="tenant-school-name">Quản trị Tổng Hệ thống</span>
          <span className="tenant-school-code">SUPERADMIN · {summary.activeSchools}/{summary.totalSchools} TRƯỜNG</span>
        </div>
      </div>

      <nav className="sidebar-nav" aria-label="Điều hướng trung tâm SuperAdmin">
        <p className="nav-label">ĐIỀU HÀNH TOÀN HỆ THỐNG</p>
        {navItems.map((item) => {
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                handleSelectSection(item.id);
                if (isMobile) setMobileNavOpen(false);
              }}
              className={`nav-link nav-link-theme-${item.theme} ${active ? 'active' : ''}`}
              style={{ width: '100%', textAlign: 'left', border: 'none', background: active ? undefined : 'transparent', cursor: 'pointer' }}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
              {item.badge != null && (
                <span className={`superadmin-nav-pill-count ${item.alertBadge ? 'alert' : ''}`}>
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="sidebar-bottom">
        <button
          type="button"
          className={`sidebar-profile-utility-btn ${activeSection === 'profile' ? 'active' : ''}`.trim()}
          onClick={() => {
            handleSelectSection('profile');
            if (isMobile) setMobileNavOpen(false);
          }}
          title="Quản lý Hồ sơ, Gmail cá nhân, Đổi mật khẩu & Xác thực 2 lớp (2FA)"
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '10px 14px',
            marginBottom: 8,
            borderRadius: 12,
            border: activeSection === 'profile' ? '1.5px solid #15803D' : '1px solid #D8CA9E',
            background: activeSection === 'profile' ? '#DCFCE7' : '#FFFDF7',
            color: '#14532D',
            fontSize: 13,
            fontWeight: 800,
            cursor: 'pointer'
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Icon name="shieldCheck" size={16} />
            <span>Tài khoản &amp; Bảo mật cá nhân</span>
          </span>
          <Icon name="chevronRight" size={14} />
        </button>
        <button type="button" className="sidebar-logout" onClick={handleLogout} title="Đăng xuất khỏi hệ thống">
          <Icon name="logout" size={17} />
          <span>Đăng xuất</span>
        </button>
      </div>
    </>
  );

  const activeMeta = sectionTitleMap[activeSection] || sectionTitleMap.overview;

  return (
    <div className="app-shell">
      {mobileNavOpen && (
        <div className="mobile-nav-backdrop" onClick={() => setMobileNavOpen(false)} role="presentation">
          <aside className="sidebar mobile-sidebar" onClick={(e) => e.stopPropagation()}>
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      <aside className="sidebar desktop-sidebar">
        {renderSidebarContent(false)}
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="topbar-copy">
            <div className="topbar-title-row">
              <button
                type="button"
                className="mobile-menu-toggle"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Mở menu điều hướng"
              >
                <Icon name="menu" size={22} />
              </button>
              <div className="topbar-heading-stack">
                <h1 title={activeMeta.title}>{activeMeta.title}</h1>
              </div>
            </div>
          </div>

          <div className="topbar-actions">
            <div className="toolbar-buttons">
              <button
                type="button"
                className="button button-secondary"
                onClick={async () => {
                  await load();
                  setSettingsReloadTick((n) => n + 1);
                }}
                disabled={loading}
                aria-busy={loading}
                title="Làm mới số liệu"
              >
                <Icon name="refresh" size={15} /> {loading ? 'Đang tải...' : 'Làm mới'}
              </button>
              {schools.length > 0 && (
                <button type="button" className="button button-secondary" onClick={() => openDispatchNotificationModal(schools[0])} title="Gửi thông báo tới các trường">
                  <Icon name="bell" size={15} /> Thông báo
                </button>
              )}
              <button type="button" className="button button-primary" onClick={openCreateModal}>
                <Icon name="plus" size={16} /> {isCreateDraftDirty ? 'Tiếp tục tạo trường (Nháp)' : 'Cấp phép trường'}
              </button>
            </div>
            <div className="topbar-utility-group">
              <button
                type="button"
                className="topbar-guide-btn"
                data-no-progress="true"
                onClick={() => setShowGuideModal(true)}
                title="Mở cẩm nang hướng dẫn cấp phép trường mới & giải thích trường dữ liệu SuperAdmin"
              >
                <span className="topbar-guide-qmark" aria-hidden="true">?</span>
                <span>Hướng dẫn</span>
              </button>
              <button
                type="button"
                className={`topbar-profile topbar-profile-role-superadmin ${activeSection === 'profile' ? 'active' : ''}`.trim()}
                onClick={() => handleSelectSection('profile')}
                title="Mở Tài khoản & Bảo mật Cá nhân (Đổi mật khẩu, Gmail nhận mã & 2FA)"
              >
                <span className="topbar-profile-avatar topbar-avatar-superadmin" aria-hidden="true">
                  <span>{(superUser?.username || 'A').charAt(0).toUpperCase()}</span>
                  <i className="topbar-profile-status-dot" />
                </span>
                <span className="topbar-profile-meta">
                  <strong className="topbar-profile-name">@{superUser?.username || 'admin'}</strong>
                    <small className="topbar-profile-role">
                      <i className="topbar-role-dot" aria-hidden="true" />
                      <span>SuperAdmin Nền tảng</span>
                    </small>
                </span>
                <span className="topbar-profile-chevron" aria-hidden="true">
                  <Icon name="chevronRight" size={14} />
                </span>
              </button>
            </div>
          </div>
        </header>

        {systemSettings?.systemBanner?.enabled && systemSettings.systemBanner.message && (
          <div className={`system-global-banner ${systemSettings.systemBanner.level || 'info'}`}>
            <Icon name="alertCircle" size={17} />
            <span>
              <strong>System Banner toàn nền tảng:</strong> {systemSettings.systemBanner.message}
            </span>
          </div>
        )}

        {systemSettings?.maintenanceMode?.enabled && (
          <div className="system-global-banner critical">
            <Icon name="shield" size={17} />
            <span>
              <strong>CHẾ ĐỘ BẢO TRÌ ĐANG BẬT:</strong> Người dùng tại các trường đang tạm ngưng đăng nhập ({systemSettings.maintenanceMode.message})
            </span>
          </div>
        )}

        <CrossSchoolDuplicateBanner
          refreshKey={schoolsPagination.total + schools.length}
          onSeparated={() => void load()}
          onOpenSchoolAccounts={(targetSchoolId) => {
            const matched =
              schools.find((s) => String(s._id) === String(targetSchoolId)) ||
              topSchools.find((s) => String(s._id) === String(targetSchoolId)) ||
              { _id: targetSchoolId };
            setAccountModalSchool(matched);
          }}
        />

        <div className="page-content">
          {notice && (
            <div className={notice.type === 'error' ? 'form-error' : 'timekeeping-notice success'} style={{ marginBottom: '18px' }}>
              <Icon name={notice.type === 'error' ? 'alertCircle' : 'check'} size={17} />
              <span>{notice.text}</span>
            </div>
          )}

          {/* PHIẾU BÀN GIAO NHANH TÀI KHOẢN ADMIN TRƯỜNG & URL WEBHOOK */}
          {handoverCard && (
            <div className="credential-handover-card">
              <div style={{ flex: '1 1 480px' }}>
                <h3>✓ Phiếu bàn giao Tài khoản Admin & Đường dẫn Webhook cho {handoverCard.schoolName} ({handoverCard.schoolCode})</h3>
                <div className="credential-handover-grid" style={{ marginBottom: 6 }}>
                  <span>Mã trường: <code>{handoverCard.schoolCode}</code></span>
                  <span>Tài khoản Admin trường: <code>{handoverCard.username}</code></span>
                  <span>Mật khẩu: <code>{handoverCard.password}</code></span>
                </div>
                <div className="credential-handover-grid">
                  <span>Webhook chấm công & điểm danh HS: <code>POST {handoverCard.webhookUrl}</code></span>
                </div>
                <small style={{ display: 'block', marginTop: 6, color: '#166534' }}>
                  * Thay <code>{WEBHOOK_SECRET_PLACEHOLDER}</code> bằng khóa bí mật mà Admin trường lấy tại <strong>Cài đặt máy chấm công</strong>.
                </small>
                <small style={{ display: 'block', marginTop: 6, color: '#166534' }}>
                  * Gửi thông tin này cho Quản trị viên của trường. Sau khi đăng nhập, Admin trường vào mục <strong>Tài khoản & Phân quyền</strong> để tự tạo tài khoản <strong>Ban Giám đốc/Hiệu trưởng, Giáo viên, Đầu bếp, Kế toán, Nhân sự, Bảo vệ</strong>.
                </small>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() =>
                    copyText(
                      'handover',
                      [
                        `Trường: ${handoverCard.schoolName} (${handoverCard.schoolCode})`,
                        `Đăng nhập tại: ${window.location.origin}/login`,
                        `Tên đăng nhập Admin trường: ${handoverCard.username}`,
                        `Mật khẩu: ${handoverCard.password}`,
                        `Webhook máy chấm công & điểm danh HS: ${handoverCard.webhookUrl}`,
                        `(Thay ${WEBHOOK_SECRET_PLACEHOLDER} bằng khóa bí mật lấy tại Cài đặt máy chấm công của trường)`
                      ].join('\n')
                    )
                  }
                >
                  <Icon name="copy" size={15} /> {copiedKey === 'handover' ? 'Đã sao chép trọn bộ!' : 'Sao chép gửi cho trường'}
                </button>
                <button type="button" className="button button-secondary" onClick={() => setHandoverCard(null)}>
                  Đóng phiếu
                </button>
              </div>
            </div>
          )}

          {/* ================================================================
              MỤC 1: DASHBOARD TỔNG QUAN, BIỂU ĐỒ KINH TẾ & HỖ TRỢ NHANH
             ================================================================ */}
          {activeSection === 'overview' && (
            <div>
              <div className="superadmin-kpi-grid">
                <article className="superadmin-kpi-card">
                  <span className="superadmin-kpi-icon blue"><Icon name="shield" size={21} /></span>
                  <div className="superadmin-kpi-body">
                    <small>ĐƠN VỊ TRƯỜNG TRÊN NỀN TẢNG</small>
                    <strong>{summary.activeSchools} / {summary.totalSchools} trường</strong>
                    <span className="superadmin-kpi-sub">
                      {summary.paidSchools || 0} chính thức · {summary.trialSchools || 0} dùng thử · {summary.suspendedSchools || 0} tạm khóa
                    </span>
                  </div>
                </article>

                <article className="superadmin-kpi-card">
                  <span className="superadmin-kpi-icon purple"><Icon name="students" size={21} /></span>
                  <div className="superadmin-kpi-body">
                    <small>SỬ DỤNG HẠN MỨC GÓI (QUOTA HS)</small>
                    <strong>{summary.totalStudents} / {summary.totalStudentQuota || 800} HS</strong>
                    <span className="superadmin-kpi-sub">
                      {summary.totalClassrooms} lớp · Đạt {summary.overallStudentQuotaPercent || 0}% tổng hạn mức cấp
                    </span>
                  </div>
                </article>

                <article className="superadmin-kpi-card">
                  <span className="superadmin-kpi-icon teal"><Icon name="users" size={21} /></span>
                  <div className="superadmin-kpi-body">
                    <small>TÀI KHOẢN SỬ DỤNG PHẦN MỀM</small>
                    <strong>{summary.totalActiveAccounts} tài khoản</strong>
                    <span className="superadmin-kpi-sub">
                      {summary.totalInternalAccounts || 0} tài khoản nhân sự · {summary.totalParentAccounts || 0} phụ huynh
                    </span>
                  </div>
                </article>

                <article className="superadmin-kpi-card">
                  <span className="superadmin-kpi-icon amber"><Icon name="money" size={21} /></span>
                  <div className="superadmin-kpi-body">
                    <small>DOANH THU BẢN QUYỀN NĂM (ARR)</small>
                    <strong>{formatCurrency(summary.totalContractedArr || 0)}</strong>
                    <span className="superadmin-kpi-sub">
                      ~{formatCurrency(summary.estimatedMrr || 0)}/tháng · {summary.totalBillableStudents || 0} HS tính phí
                      {summary.totalOverdueArr > 0
                        ? ` · Quá hạn tách riêng: ${formatCurrency(summary.totalOverdueArr)}`
                        : ` (tối thiểu ${systemSettings?.saasPricing?.minBillableStudentsPerSchool ?? 30} HS/trường)`}
                    </span>
                  </div>
                </article>

                <article className="superadmin-kpi-card">
                  <span className="superadmin-kpi-icon green"><Icon name="clock" size={21} /></span>
                  <div className="superadmin-kpi-body">
                    <small>ĐỒNG BỘ WEBHOOK PHẦN CỨNG</small>
                    <strong>{summary.totalWebhookEvents || 0} lượt đẩy</strong>
                    <span className="superadmin-kpi-sub">
                      {summary.totalDevices || 0} máy chấm công kết nối theo mã trường
                    </span>
                  </div>
                </article>

                <article className="superadmin-kpi-card">
                  <span className={`superadmin-kpi-icon ${alerts.length > 0 ? 'rose' : 'green'}`}>
                    <Icon name={alerts.length > 0 ? 'alertCircle' : 'check'} size={21} />
                  </span>
                  <div className="superadmin-kpi-body">
                    <small>CẢNH BÁO CẤP PHÉP & HẠ TẦNG</small>
                    <strong>{alerts.length} lưu ý kỹ thuật</strong>
                    <span className="superadmin-kpi-sub">
                      Chỉ báo Quota gói, lỗi Webhook & sức khỏe Server
                    </span>
                  </div>
                </article>
              </div>

              {/* BIỂU ĐỒ TỔNG QUAN TÀI KHOẢN & DOANH THU BẢN QUYỀN SAAS */}
              <div className="superadmin-two-col">
                <section className="content-card" style={{ padding: '20px 22px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
                    <div>
                      <p className="card-kicker">QUY MÔ KHÁCH HÀNG TRƯỜNG HỌC</p>
                      <h2 style={{ margin: '2px 0 0' }}>Tài khoản sử dụng &amp; Giá trị Bản quyền từng trường</h2>
                    </div>
                    <button type="button" className="button button-secondary" onClick={() => setActiveSection('analytics')}>
                      Báo cáo Tăng trưởng &amp; Bảng giá →
                    </button>
                  </div>
                  <SchoolComparisonBarChart
                    schools={topSchools.length ? topSchools : schools}
                    totalSchools={summary.totalSchools || schools.length}
                  />
                </section>

                <section className="content-card" style={{ padding: '20px 22px' }}>
                  <p className="card-kicker">DOANH THU PHẦN MỀM SAAS (ARR)</p>
                  <h2 style={{ margin: '2px 0 6px' }}>Cơ cấu Gói Nền theo Học sinh &amp; Các Gói Add-on</h2>
                  <SaasRevenueBreakdownDonut
                    coreArr={summary.totalCoreArr || 0}
                    perStudentAddonArr={summary.totalPerStudentAddonArr || 0}
                    flatAddonArr={summary.totalFlatAddonArr || 0}
                    netArr={summary.totalEstimatedArr || 0}
                    potentialTrialArr={summary.totalPotentialTrialArr || 0}
                  />
                </section>
              </div>

              {/* TRUNG TÂM HỖ TRỢ NHANH CÁC TRƯỜNG (HIỂN THỊ TỐI ĐA 6 TRƯỜNG MỚI / HOẠT ĐỘNG GẦN NHẤT ĐỂ MƯỢT MÀ VỚI HÀNG NGHÌN TRƯỜNG) */}
              {(recentSchools.length > 0 || schools.length > 0) && (
                <section className="sa-quick-support-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                    <div>
                      <p className="card-kicker" style={{ color: '#1B6B32' }}>HỖ TRỢ KỸ THUẬT &amp; BÀN GIAO NHANH CHO CÁC TRƯỜNG</p>
                      <h2 style={{ margin: '2px 0 4px', color: '#0f172a' }}>
                        Trường hoạt động gần nhất ({Math.min(6, (recentSchools.length ? recentSchools : schools).length)} / {summary.totalSchools || schools.length} trường)
                      </h2>
                      <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>
                        Thao tác 1 chạm: Quản lý tài khoản Admin của từng trường, xem trạng thái kết nối Webhook, kiểm tra Log hoặc vào hỗ trợ trực tiếp.
                      </p>
                    </div>
                    <button type="button" className="button button-secondary" onClick={() => setActiveSection('schools')}>
                      Tra cứu toàn bộ {summary.totalSchools || schools.length} trường →
                    </button>
                  </div>

                  <div className="sa-quick-support-grid">
                    {(recentSchools.length ? recentSchools : schools).slice(0, 6).map((s) => {
                      return (
                        <article key={s._id} className="sa-quick-school-box">
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                            <div>
                              <strong style={{ color: '#1B6B32', fontSize: 14 }}>{s.code}</strong> · <strong>{s.name}</strong>
                              <small style={{ display: 'block', color: '#64748b', marginTop: 2 }}>
                                Admin trường: <strong>{s.primaryAdmin ? `@${s.primaryAdmin.username}` : 'Chưa có'}</strong> · Mức dùng phân hệ: <strong>{s.usage?.usageScorePercent || 0}%</strong>
                              </small>
                            </div>
                            <span
                              className={`student-status ${
                                s.status !== 'active' || s.isExpired
                                  ? 'withdrawn'
                                  : s.isExpiringSoon
                                    ? 'temporarily_absent'
                                    : 'enrolled'
                              }`}
                              title={s.contractStatusDetail || ''}
                            >
                              {s.contractStatusLabel || (s.status === 'active' ? 'Hoạt động' : 'Tạm ngưng')}
                            </span>
                          </div>

                          <SchoolWebhookStatusLine school={s} />

                          <div className="classroom-actions" style={{ flexWrap: 'wrap', marginTop: 'auto' }}>
                            <button
                              type="button"
                              className="button button-secondary sa-btn-open-campus"
                              onClick={() => setQuickCampusSchool(s)}
                            >
                              <Icon name="plus" size={14} /> Mở phân hiệu ({s.activeCampusCount ?? (s.campusCount || 1)}/{s.quotas?.maxCampuses || 3})
                            </button>
                            <button type="button" className="button button-secondary" onClick={() => setAccountModalSchool(s)}>
                              Quản lý Tài khoản ({s.accountStats?.totalAccounts || 0})
                            </button>
                            <button type="button" className="button button-secondary" onClick={() => openEditModal(s)}>
                              Cấu hình gói
                            </button>
                            <button type="button" className="button button-secondary" onClick={() => openDispatchNotificationModal(s)}>
                              Gửi thông báo riêng
                            </button>
                            <button type="button" className="button button-secondary" onClick={() => openSchoolLogs(s._id, 'school_audit')}>
                              Xem Log
                            </button>
                            <button
                              type="button"
                              className={`button ${s.status === 'active' ? 'button-danger' : 'button-primary'}`}
                              onClick={() => openStatusToggleModal(s)}
                            >
                              {s.status === 'active' ? 'Tạm ngưng trường' : 'Kích hoạt lại'}
                            </button>
                            {s.status === 'active' && (
                              <button
                                type="button"
                                className="button button-primary"
                                disabled={Boolean(enteringId)}
                                onClick={() => handleEnterSchool(s)}
                              >
                                {enteringId === s._id ? 'Đang mở...' : 'Vào hỗ trợ'}
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}

              <div className="superadmin-two-col">
                {/* KHỐI HIỆU NĂNG & SỨC KHỎE HỆ THỐNG */}
                <section className="content-card" style={{ padding: '20px 22px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                    <div>
                      <p className="card-kicker">HIỆU NĂNG HẠ TẦNG & BẢO MẬT</p>
                      <h2 style={{ margin: '2px 0 0' }}>Sức khỏe Máy chủ & Cơ sở dữ liệu</h2>
                    </div>
                    <span className={`student-status ${systemHealth?.status === 'healthy' ? 'enrolled' : 'withdrawn'}`}>
                      {systemHealth?.status === 'healthy' ? 'Hệ thống Ổn định' : 'Cần kiểm tra DB'}
                    </span>
                  </div>

                  {systemHealth ? (
                    <div className="superadmin-health-grid">
                      <div className="superadmin-health-box">
                        <small>ĐỘ TRỄ KẾT NỐI MONGODB</small>
                        <strong style={{ color: '#15803d' }}>
                          {systemHealth.database?.pingMs != null ? `${systemHealth.database.pingMs} ms` : '—'}
                        </strong>
                        <small style={{ marginTop: '4px' }}>DB: {systemHealth.database?.name}</small>
                      </div>

                      <div className="superadmin-health-box">
                        <small>THỜI GIAN HOẠT ĐỘNG (UPTIME)</small>
                        <strong>{formatUptime(systemHealth.uptimeSeconds)}</strong>
                        <small style={{ marginTop: '4px' }}>
                          Node {systemHealth.nodeVersion} · {systemHealth.cpuCores} nhân CPU
                        </small>
                      </div>

                      <div className="superadmin-health-box">
                        <small>BỘ NHỚ RAM MÁY CHỦ ({systemHealth.memory?.systemUsedPercent || 0}%)</small>
                        <strong>
                          {systemHealth.memory?.systemUsedMb} / {systemHealth.memory?.systemTotalMb} MB
                        </strong>
                        <div className="superadmin-progress-track">
                          <div
                            className={`superadmin-progress-fill ${
                              (systemHealth.memory?.systemUsedPercent || 0) > 85 ? 'rose' : 'blue'
                            }`}
                            style={{ width: `${Math.min(100, systemHealth.memory?.systemUsedPercent || 0)}%` }}
                          />
                        </div>
                      </div>

                      <div className="superadmin-health-box">
                        <small>TIẾN TRÌNH BACKEND & LÁ CHẮN BOT</small>
                        <strong>RSS {systemHealth.memory?.processRssMb} MB · Heap {systemHealth.memory?.heapUsedMb} MB</strong>
                        <small style={{ marginTop: '4px', color: systemHealth.antiBotShieldEnabled ? '#15803d' : '#b45309' }}>
                          {systemHealth.antiBotShieldEnabled
                            ? 'Lá chắn Anti-Bot & Chống Scanner đang bật'
                            : 'Lá chắn Anti-Bot đang tắt'}
                        </small>
                      </div>
                    </div>
                  ) : (
                    <div className="inline-loader">Đang đo thông số máy chủ...</div>
                  )}
                </section>

                {/* KHỐI GIÁM SÁT HẠN MỨC CẤP PHÉP & KỸ THUẬT NỀN TẢNG */}
                <section className="content-card" style={{ padding: '20px 22px' }}>
                  <p className="card-kicker">GIÁM SÁT CẤP PHÉP GÓI PHẦN MỀM & TÍCH HỢP KỸ THUẬT</p>
                  <h2 style={{ margin: '2px 0 4px' }}>Lưu ý Hạ tầng & Hạn mức Quota ({alerts.length})</h2>
                  <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#64748b' }}>
                    Các thông báo vận hành nội bộ (như nhắc điểm danh học sinh, bếp ăn, phản hồi phụ huynh) được gửi trực tiếp vào chuông thông báo của riêng từng trường sử dụng.
                  </p>

                  {alerts.length === 0 ? (
                    <div style={{ padding: '26px 12px', textAlign: 'center', color: '#15803d', fontWeight: 600, background: '#f0fdf4', borderRadius: 12, border: '1px solid #bbf7d0' }}>
                      ✓ Hạ tầng phân phối phần mềm, hạn mức Quota và kết nối Webhook của tất cả các trường đều hoạt động ổn định.
                    </div>
                  ) : (
                    <div className="superadmin-alert-list">
                      {alerts.map((al, idx) => (
                        <div key={`${al.schoolId || 'sys'}-${al.category}-${idx}`} className={`superadmin-alert-item ${al.severity}`}>
                          <div>
                            <strong style={{ display: 'block', fontSize: '13.5px', color: '#0f172a' }}>
                              [{al.schoolCode}] {al.title}
                            </strong>
                            <small style={{ color: '#475569' }}>{al.detail}</small>
                          </div>
                          {al.schoolId && (
                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ whiteSpace: 'nowrap', padding: '6px 11px', fontSize: '12px' }}
                              onClick={() => openEditModal({ _id: al.schoolId })}
                            >
                              Cấu hình gói
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* BẢNG XẾP HẠNG & SO SÁNH HIỆU SUẤT TOP TRƯỜNG TIÊU BIỂU */}
              <section className="content-card student-list-card">
                <div className="list-toolbar">
                  <div>
                    <p className="card-kicker">BẢNG XẾP HẠNG QUY MÔ SỬ DỤNG &amp; HỢP ĐỒNG CÁC TRƯỜNG TIÊU BIỂU</p>
                    <h2>
                      Top {(topSchools.length ? topSchools : schools).length} / {summary.totalSchools || schools.length} trường dẫn đầu trên nền tảng
                    </h2>
                    <p>Bấm <strong>&quot;Báo cáo 360°&quot;</strong> để xem chi tiết tài khoản từng bộ phận, các gói Add-on đang bật hoặc mở mục Quản lý Trường để phân trang toàn bộ.</p>
                  </div>
                  <button type="button" className="button button-secondary" onClick={() => setActiveSection('schools')}>
                    Danh sách toàn bộ ({summary.totalSchools || schools.length} trường) →
                  </button>
                </div>

                {loading ? (
                  <div className="inline-loader">Đang tổng hợp báo cáo các trường...</div>
                ) : (topSchools.length ? topSchools : schools).length === 0 ? (
                  <div className="multi-school-empty-state">
                    <span className="multi-school-empty-icon"><Icon name="classes" size={28} /></span>
                    <h3>Chưa có trường học nào trong hệ thống</h3>
                    <p>Hãy tạo trường đầu tiên và cấp tài khoản Admin riêng cho trường để bắt đầu thu thập chỉ số vận hành.</p>
                    <button type="button" className="button button-primary" onClick={openCreateModal}>
                      <Icon name="plus" size={16} /> Tạo trường học đầu tiên
                    </button>
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table sa-clean-table">
                      <thead>
                        <tr>
                          <th>Trường học</th>
                          <th>Học sinh tính phí &amp; Quota</th>
                          <th>Tài khoản đang sử dụng</th>
                          <th>Gói Nền &amp; Add-on / Phí năm</th>
                          <th>Hoạt động &amp; Webhook</th>
                          <th>Trạng thái</th>
                          <th>Báo cáo &amp; Điều hành</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(topSchools.length ? topSchools : schools).map((s) => (
                          <tr key={s._id}>
                            <td>
                              <strong style={{ color: '#1B6B32' }}>{s.code}</strong> · <strong>{s.displayName || s.name}</strong>
                              {s.isDemoTenant && (
                                <span
                                  style={{
                                    marginLeft: 6,
                                    padding: '2px 7px',
                                    borderRadius: 999,
                                    fontSize: 11,
                                    fontWeight: 800,
                                    background: '#FEF3C7',
                                    color: '#92400E',
                                    border: '1px solid #FCD34D'
                                  }}
                                >
                                  Dữ liệu thử (Demo)
                                </span>
                              )}
                              <small style={{ display: 'block', color: '#64748b' }}>
                                {s.classCount} lớp · {PLAN_LABELS[s.subscriptionPlan] || 'Gói Toàn diện'}
                                {s.address ? ` · ${s.address}` : ''}
                              </small>
                            </td>
                            <td style={{ minWidth: '155px' }}>
                              <div>
                                <strong>{s.saasBilling?.billableStudents || s.studentCount}</strong> HS tính phí ({s.studentCount}/{s.quotas?.maxStudents || 800} thực tế)
                              </div>
                              <div className="superadmin-progress-track">
                                <div className="superadmin-progress-fill blue" style={{ width: `${s.usage?.studentQuotaPercent || 0}%` }} />
                              </div>
                            </td>
                            <td style={{ minWidth: '155px' }}>
                              <div>
                                <strong>{s.accountStats?.activeAccounts || 0} TK đang dùng</strong>
                              </div>
                              <small style={{ color: '#64748b' }}>
                                {s.accountStats?.internalActiveAccounts || 0} nhân sự · {s.accountStats?.parentAccounts || 0} phụ huynh
                              </small>
                            </td>
                            <td style={{ minWidth: '175px' }}>
                              <div>
                                <strong style={{ color: s.isExpired ? '#b91c1c' : '#15803d' }}>
                                  {s.saasBilling?.isTrial
                                    ? 'Dùng thử (0 đ)'
                                    : `${formatCurrency(s.saasBilling?.contractedArr ?? 0)}/năm`}
                                </strong>
                                {s.isExpired && (s.saasBilling?.overdueArr || 0) > 0 && (
                                  <small style={{ display: 'block', color: '#b91c1c', fontWeight: 700 }}>
                                    Quá hạn: {formatCurrency(s.saasBilling.overdueArr)}
                                  </small>
                                )}
                              </div>
                              <small style={{ color: '#475569' }}>
                                {s.saasBilling?.activeCoreCount || 7} Core · <strong>+{s.saasBilling?.activeAddonCount || 0} Add-on</strong>
                              </small>
                            </td>
                            <td style={{ whiteSpace: 'nowrap', fontSize: '12.5px' }}>
                              {formatShortDate(s.accountStats?.lastActivityAt)}
                              <small style={{ display: 'block', color: '#475569' }}>
                                {s.accountStats?.activeAccounts || 0} TK hoạt động · Webhook: {s.webhook?.totalEvents || 0}
                              </small>
                            </td>
                            <td>
                              <span
                                className={`student-status ${
                                  s.status !== 'active' || s.isExpired
                                    ? 'withdrawn'
                                    : s.isExpiringSoon
                                      ? 'temporarily_absent'
                                      : 'enrolled'
                                }`}
                                title={s.contractStatusDetail || ''}
                              >
                                {s.contractStatusLabel || (s.status === 'active' ? 'Hoạt động' : 'Tạm ngưng')}
                              </span>
                            </td>
                            <td>
                              <div className="classroom-actions" style={{ flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  className="button button-secondary sa-btn-open-campus"
                                  onClick={() => setQuickCampusSchool(s)}
                                >
                                  <Icon name="plus" size={13} /> Phân hiệu ({s.activeCampusCount ?? (s.campusCount || 1)}/{s.quotas?.maxCampuses || 3})
                                </button>
                                <button
                                  type="button"
                                  className="button button-secondary"
                                  onClick={() => openSchoolLogs(s._id, 'school_audit')}
                                >
                                  Log trường
                                </button>
                                <button
                                  type="button"
                                  className="button button-secondary"
                                  onClick={() => setReportSchoolId(s._id)}
                                >
                                  Báo cáo 360°
                                </button>
                                <button
                                  type="button"
                                  className={`button ${s.status === 'active' ? 'button-danger' : 'button-primary'}`}
                                  onClick={() => openStatusToggleModal(s)}
                                >
                                  {s.status === 'active' ? 'Tạm ngưng' : 'Kích hoạt lại'}
                                </button>
                                <button
                                  type="button"
                                  className="button button-danger"
                                  title="Dọn dữ liệu chạy thử, xóa trắng dữ liệu trường hoặc xóa vĩnh viễn trường"
                                  onClick={() => setPurgeModalState({ open: true, initialSchool: s, multiMode: false })}
                                >
                                  <Icon name="trash" size={13} /> Dọn / Xóa
                                </button>
                                {s.status === 'active' && (
                                  <button
                                    type="button"
                                    className="button button-primary"
                                    disabled={Boolean(enteringId)}
                                    onClick={() => handleEnterSchool(s)}
                                  >
                                    {enteringId === s._id ? 'Đang mở...' : 'Vào điều hành'}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ================================================================
              MỤC 2: BÁO CÁO TỔNG KẾT TĂNG TRƯỞNG, TÀI KHOẢN & DOANH THU BẢN QUYỀN SAAS
             ================================================================ */}
          {activeSection === 'analytics' && (
            <SuperAdminUsageAnalyticsPanel
              summary={summary}
              addonAdoption={addonAdoption}
              saasPricing={saasPricing}
              roleDistribution={roleDistribution}
              schools={schools}
              includeDemoSchools={includeDemoSchools}
              onOpenReport={(id) => setReportSchoolId(id)}
              onOpenConfig={openEditModal}
              onOpenAccounts={(s) => setAccountModalSchool(s)}
              onToggleStatus={openStatusToggleModal}
              onEnterSchool={handleEnterSchool}
              onPricingSaved={load}
            />
          )}

          {/* ================================================================
              MỤC 3: QUẢN LÝ DANH SÁCH TRƯỜNG, ACCOUNT TỪNG TRƯỜNG & WEBHOOK
             ================================================================ */}
          {activeSection === 'schools' && (
            <div>
              {/* 4 THẺ TỔNG HỢP NHANH ACCOUNT & ĐƠN VỊ TRƯỜNG TOÀN NỀN TẢNG */}
              <div className="classroom-summary-grid">
                <article>
                  <span><Icon name="classes" size={21} /></span>
                  <div>
                    <small>ĐƠN VỊ TRƯỜNG ĐỘC LẬP</small>
                    <strong>{summary.activeSchools} / {summary.totalSchools} trường</strong>
                  </div>
                </article>
                <article>
                  <span className="summary-badge purple"><Icon name="shield" size={21} /></span>
                  <div>
                    <small>TÀI KHOẢN ADMIN TRƯỜNG</small>
                    <strong>
                      {(roleDistribution.find((r) => r.role === 'admin')?.active ?? summary.activeSchools) || 0} Admin riêng
                    </strong>
                  </div>
                </article>
                <article>
                  <span className="summary-badge green"><Icon name="users" size={21} /></span>
                  <div>
                    <small>TÀI KHOẢN NỘI BỘ CÁC TRƯỜNG</small>
                    <strong>
                      {summary.totalInternalAccounts || 0} tài khoản nhân sự
                    </strong>
                  </div>
                </article>
                <article>
                  <span className="summary-badge amber"><Icon name="clock" size={21} /></span>
                  <div>
                    <small>PHỤ HUYNH &amp; WEBHOOK ĐỒNG BỘ</small>
                    <strong>
                      {summary.totalParentAccounts || 0} PH · {summary.totalWebhookEvents || 0} lượt quẹt
                    </strong>
                  </div>
                </article>
              </div>

              <section className="content-card student-list-card">
                <div className="list-toolbar" style={{ flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <p className="card-kicker">QUẢN TRỊ ĐƠN VỊ TRƯỜNG ĐỘC LẬP, TÀI KHOẢN TỪNG TRƯỜNG &amp; ĐỒNG BỘ WEBHOOK</p>
                    <h2>
                      Danh sách Trường học trên Nền tảng ({schoolsPagination.total ?? filteredSchools.length} trường)
                    </h2>
                    <p style={{ maxWidth: 820, lineHeight: 1.55 }}>
                      Mỗi trường là một đơn vị hoàn toàn độc lập với dữ liệu riêng và <strong>Tài khoản Quản trị viên Nhà trường</strong> chỉ quản lý đúng trường đó. Hệ thống hỗ trợ phân trang, tìm kiếm tức thời hàng nghìn trường trên toàn nền tảng.
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <button
                      type="button"
                      className="button button-danger"
                      onClick={() => setPurgeModalState({ open: true, initialSchool: null, multiMode: true })}
                      title="Dọn dữ liệu chạy thử hoặc xóa trắng cùng lúc một hay nhiều trường học (có cảnh báo & ghi nhật ký IP)"
                    >
                      <Icon name="eraser" size={15} /> Dọn / Xóa trắng các trường
                    </button>
                    <button type="button" className="button button-primary" onClick={openCreateModal}>
                      {isCreateDraftDirty ? '+ Tiếp tục Khởi tạo trường (Đang có nháp)' : '+ Khởi tạo trường mới'}
                    </button>
                  </div>
                </div>

                <div className="student-filters" style={{ padding: '0 22px 16px', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                  <label className="search-box" style={{ flex: '1 1 320px' }}>
                    <Icon name="search" size={16} />
                    <input
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setSchoolsPage(1);
                      }}
                      placeholder="Tìm theo mã trường, tên trường, địa chỉ, SĐT hoặc @username Admin..."
                    />
                  </label>
                  <select
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value);
                      setSchoolsPage(1);
                    }}
                    style={{ padding: '10px 14px', borderRadius: '10px', border: '1px solid #DFD3B6', background: '#FFFDF7', fontWeight: 600 }}
                  >
                    <option value="all">Tất cả trạng thái ({summary.totalSchools ?? schoolsPagination.total})</option>
                    <option value="active">Đang hoạt động ({summary.activeSchools || 0})</option>
                    <option value="expiring_soon">↳ Sắp hết hạn trong 30 ngày ({summary.expiringSoonSchools || 0})</option>
                    <option value="expired">Quá hạn hợp đồng ({summary.expiredSchools || 0})</option>
                    <option value="suspended">Tạm ngưng ({summary.suspendedSchools || 0})</option>
                    {(summary.terminatedSchools || 0) > 0 && (
                      <option value="terminated">Đã đóng hợp đồng ({summary.terminatedSchools})</option>
                    )}
                  </select>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 7,
                      padding: '8px 12px',
                      borderRadius: 10,
                      border: '1px solid #DFD3B6',
                      background: includeDemoSchools ? '#FEF3C7' : '#FFFDF7',
                      fontSize: 12.8,
                      fontWeight: 700,
                      color: '#334155',
                      cursor: 'pointer'
                    }}
                    title="Trường đánh dấu Dữ liệu thử / Demo mặc định được ẩn khỏi số liệu kinh doanh thật (ARR, sĩ số, tài khoản)"
                  >
                    <input
                      type="checkbox"
                      checked={includeDemoSchools}
                      onChange={(e) => {
                        setIncludeDemoSchools(e.target.checked);
                        setSchoolsPage(1);
                      }}
                    />
                    <span>
                      Hiện cả trường thử nghiệm / Demo ({summary.demoSchoolsTotalInDb || 0})
                    </span>
                  </label>
                </div>

                {loading ? (
                  <div className="inline-loader">Đang tải danh sách trường học &amp; tài khoản...</div>
                ) : filteredSchools.length === 0 ? (
                  <div style={{ padding: '36px 20px', textAlign: 'center', color: '#64748b' }}>
                    Không có trường học nào khớp điều kiện tìm kiếm.
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table sa-clean-table">
                      <thead>
                        <tr>
                          <th>Đơn vị Trường học</th>
                          <th>Tài khoản của Trường (Admin &amp; Nhân sự)</th>
                          <th>Webhook Máy chấm công &amp; Điểm danh</th>
                          <th>Quy mô &amp; Gói cấp phép</th>
                          <th>Thao tác Điều hành</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredSchools.map((s) => {
                          const rc = s.accountStats?.roleCounts || {};
                          const staffAccCount =
                            (rc.principal || 0) +
                            (rc.teacher || 0) +
                            (rc.chef || 0) +
                            (rc.accountant || 0) +
                            (rc.hr || 0) +
                            (rc.guard || 0);
                          const activeAcc = s.accountStats?.activeAccounts ?? s.accountStats?.totalAccounts ?? 0;
                          const totalAcc = s.accountStats?.totalAccounts || 0;
                          const quotaPercent = s.quotas?.maxStudents > 0
                            ? Math.min(100, Math.round((s.studentCount / s.quotas.maxStudents) * 100))
                            : 0;

                          return (
                            <tr key={s._id}>
                              <td>
                                <div className="sa-school-identity">
                                  <div className="sa-school-code-row">
                                    <span className="sa-school-code-pill">{s.code}</span>
                                    <span className="sa-plan-badge">
                                      {PLAN_LABELS[s.subscriptionPlan] || 'Gói Toàn diện'}
                                    </span>
                                    {s.isDemoTenant && (
                                      <span
                                        style={{
                                          padding: '2px 8px',
                                          borderRadius: 999,
                                          fontSize: 11,
                                          fontWeight: 800,
                                          background: '#FEF3C7',
                                          color: '#92400E',
                                          border: '1px solid #FCD34D'
                                        }}
                                      >
                                        Dữ liệu thử (Demo)
                                      </span>
                                    )}
                                    <span
                                      className={`student-status ${
                                        s.status !== 'active' || s.isExpired
                                          ? 'withdrawn'
                                          : s.isExpiringSoon
                                            ? 'temporarily_absent'
                                            : 'enrolled'
                                      }`}
                                      title={s.contractStatusDetail || ''}
                                    >
                                      {s.contractStatusLabel || (s.status === 'active' ? 'Hoạt động' : s.status === 'suspended' ? 'Tạm ngưng' : 'Đã đóng')}
                                    </span>
                                  </div>
                                  <strong className="sa-school-title">{s.displayName || s.name}</strong>
                                  {s.status === 'suspended' && s.suspendedReason && (
                                    <small style={{ color: '#be123c', fontWeight: 700 }}>
                                      Lý do tạm ngưng: {s.suspendedReason}
                                    </small>
                                  )}
                                  {s.address && <small>Địa chỉ: {s.address}</small>}
                                  <small>
                                    {[
                                      s.representativeName ? `Đại diện: ${s.representativeName}` : '',
                                      s.contactPhone ? `SĐT: ${s.contactPhone}` : '',
                                      s.contactEmail || ''
                                    ]
                                      .filter(Boolean)
                                      .join(' · ') || `${s.classCount} lớp học`}
                                  </small>
                                </div>
                              </td>

                              <td>
                                <div className="sa-school-account-card">
                                  <div className="sa-school-account-top">
                                    {s.primaryAdmin ? (
                                      <div className="sa-user-identity-cell">
                                        <span className="sa-user-avatar is-admin">
                                          {String(s.primaryAdmin.username || 'A').charAt(0).toUpperCase()}
                                        </span>
                                        <div style={{ minWidth: 0 }}>
                                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                            <code className="sa-username-code">@{s.primaryAdmin.username}</code>
                                            <button
                                              type="button"
                                              className="sa-mini-icon-btn"
                                              title="Sao chép username Admin trường"
                                              onClick={() => copyText(`adm-${s._id}`, s.primaryAdmin.username)}
                                            >
                                              <Icon name={copiedKey === `adm-${s._id}` ? 'check' : 'copy'} size={12} />
                                            </button>
                                          </div>
                                          <small style={{ marginTop: 3 }}>
                                            {s.primaryAdmin.fullName || 'Quản trị trường'} · ĐN gần nhất: {formatShortDate(s.primaryAdmin.lastLogin)}
                                          </small>
                                        </div>
                                      </div>
                                    ) : (
                                      <span className="account-unlinked">Chưa cấp tài khoản Admin</span>
                                    )}
                                  </div>

                                  <div className="sa-account-role-summary-line">
                                    <span className="sa-account-mini-tag">
                                      Admin: <strong>{rc.admin || (s.primaryAdmin ? 1 : 0)}</strong>
                                    </span>
                                    <span className="sa-account-mini-tag">
                                      Nhân sự: <strong>{staffAccCount}</strong>
                                    </span>
                                    <span className="sa-account-mini-tag">
                                      Phụ huynh: <strong>{rc.parent || 0}</strong>
                                    </span>
                                  </div>

                                  <button
                                    type="button"
                                    className="button sa-account-manage-btn"
                                    onClick={() => setAccountModalSchool(s)}
                                  >
                                    <Icon name="users" size={14} /> Quản lý Tài khoản ({activeAcc} hoạt động{totalAcc > activeAcc ? ` / ${totalAcc} cấp` : ''})
                                  </button>
                                </div>
                              </td>

                              <td>
                                <div className="sa-webhook-cell-box">
                                  <SchoolWebhookStatusLine school={s} compact />
                                  <div style={{ marginTop: 7, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                                    <button
                                      type="button"
                                      className="button button-secondary"
                                      style={{ padding: '2px 9px', minHeight: 27, fontSize: 11.5 }}
                                      onClick={() => openSchoolLogs(s._id, 'webhook')}
                                    >
                                      Xem log
                                    </button>
                                    <span style={{ fontSize: 11.5, color: '#64748b', fontWeight: 600 }}>
                                      {s.webhook?.totalEvents || 0} lượt đẩy
                                    </span>
                                  </div>
                                </div>
                              </td>

                              <td style={{ minWidth: 195 }}>
                                <div>
                                  <strong>{s.studentCount}</strong> / {s.quotas?.maxStudents || 800} học sinh
                                </div>
                                <div className="superadmin-progress-track" style={{ margin: '6px 0' }}>
                                  <div className="superadmin-progress-fill blue" style={{ width: `${quotaPercent}%` }} />
                                </div>
                                <button
                                  type="button"
                                  className="sa-campus-pill-trigger"
                                  onClick={() => setQuickCampusSchool(s)}
                                  title="Bấm để mở thêm hoặc quản lý phân hiệu của trường này"
                                >
                                  <Icon name="mapPin" size={12} />
                                  <span>
                                    {s.activeCampusCount ?? (s.campusCount || 1)}/{s.quotas?.maxCampuses || 3} cơ sở
                                    {s.lockedCampusCount > 0 ? ` (${s.lockedCampusCount} khóa)` : ''}
                                  </span>
                                  <span className="sa-campus-pill-plus">+ Mở</span>
                                </button>
                                <small style={{ display: 'block' }}>
                                  {s.classCount} lớp · {s.staffCount}/{s.quotas?.maxStaff || 200} hồ sơ NS ·{' '}
                                  <strong>{s.enabledModules?.length || moduleCatalog.length}/{moduleCatalog.length}</strong> quyền
                                </small>
                                <small style={{ color: s.enabledModules?.includes('classrooms') !== false ? '#15803d' : '#b45309' }}>
                                  {s.enabledModules?.includes('classrooms') !== false
                                    ? '✓ Đã cấp quyền Quản lý Lớp'
                                    : '• Đang khóa Quản lý Lớp'}
                                </small>
                              </td>

                              <td>
                                <div className="sa-school-actions-grid">
                                  <button
                                    type="button"
                                    className="button button-secondary sa-btn-open-campus"
                                    onClick={() => setQuickCampusSchool(s)}
                                  >
                                    <Icon name="plus" size={13} /> Mở cơ sở
                                  </button>
                                  <button type="button" className="button button-secondary" onClick={() => openEditModal(s)}>
                                    Cấu hình gói
                                  </button>
                                  <button type="button" className="button button-secondary" onClick={() => setReportSchoolId(s._id)}>
                                    Báo cáo 360°
                                  </button>
                                  <button type="button" className="button button-secondary" onClick={() => openSchoolLogs(s._id, 'school_audit')}>
                                    Xem Log
                                  </button>
                                  <button type="button" className="button button-secondary" onClick={() => openDispatchNotificationModal(s)}>
                                    Gửi TB
                                  </button>
                                  <button
                                    type="button"
                                    className="button button-danger"
                                    title="Dọn dữ liệu phát sinh, xóa trắng dữ liệu trường hoặc xóa vĩnh viễn trường học"
                                    onClick={() => setPurgeModalState({ open: true, initialSchool: s, multiMode: false })}
                                  >
                                    <Icon name="trash" size={13} /> Dọn / Xóa
                                  </button>
                                  {s.status === 'active' ? (
                                    <>
                                      <button
                                        type="button"
                                        className="button button-danger button-enter-wide"
                                        onClick={() => openStatusToggleModal(s)}
                                      >
                                        <Icon name="lock" size={13} /> Tạm ngưng trường
                                      </button>
                                      <button
                                        type="button"
                                        className="button button-primary button-enter-wide"
                                        disabled={Boolean(enteringId)}
                                        onClick={() => handleEnterSchool(s)}
                                      >
                                        <Icon name="arrowRight" size={14} />{' '}
                                        {enteringId === s._id ? 'Đang mở...' : 'Vào không gian trường'}
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      className="button button-primary button-enter-wide"
                                      onClick={() => openStatusToggleModal(s)}
                                    >
                                      <Icon name="unlock" size={14} /> Kích hoạt lại trường
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {!loading && schoolsPagination.totalPages > 1 && (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      flexWrap: 'wrap',
                      padding: '14px 22px',
                      borderTop: '1px solid #e2e8f0',
                      background: '#FAF3DF'
                    }}
                  >
                    <span style={{ fontSize: 13, fontWeight: 600, color: '#334155' }}>
                      Hiển thị {(schoolsPagination.page - 1) * schoolsPagination.limit + 1}–
                      {Math.min(schoolsPagination.page * schoolsPagination.limit, schoolsPagination.total)} trên tổng số{' '}
                      <strong>{schoolsPagination.total}</strong> trường độc lập
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={schoolsPagination.page <= 1}
                        onClick={() => setSchoolsPage((p) => Math.max(1, p - 1))}
                      >
                        ← Trang trước
                      </button>
                      <span style={{ fontSize: 13, fontWeight: 800, color: '#165B2B', padding: '0 8px' }}>
                        Trang {schoolsPagination.page} / {schoolsPagination.totalPages}
                      </span>
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={schoolsPagination.page >= schoolsPagination.totalPages}
                        onClick={() => setSchoolsPage((p) => Math.min(schoolsPagination.totalPages, p + 1))}
                      >
                        Trang sau →
                      </button>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ================================================================
              MỤC 3B: KHO MÓN ĂN CHUẨN & BỘ THỰC ĐƠN TUẦN MẪU MẶC ĐỊNH
             ================================================================ */}
          {activeSection === 'nutrition_library' && <SuperAdminNutritionLibraryPanel />}

          {/* ================================================================
              MỤC 4: NHẬT KÝ TỪNG TRƯỜNG, WEBHOOK & BẢO MẬT SUPERADMIN
             ================================================================ */}
          {activeSection === 'audit' && (
            <SuperAdminAuditPanel
              key={`${auditJumpSchoolId}-${auditJumpLogType}`}
              superUser={superUser}
              schools={schools}
              totalSchoolsCount={summary.totalSchools || schoolsPagination.total}
              initialSchoolId={auditJumpSchoolId}
              initialLogType={auditJumpLogType}
              onSuperUserUpdated={(nextUser) => setSuperUser(nextUser)}
            />
          )}

          {/* ================================================================
              MỤC 5: CẤU HÌNH NỀN TẢNG PHÂN PHỐI PHẦN MỀM & GMAIL SMTP HỆ THỐNG
             ================================================================ */}
          {activeSection === 'settings' && (
            <SuperAdminSettingsPanel
              key={`${systemSettings ? 'loaded' : 'loading'}-${settingsReloadTick}`}
              initialSettings={systemSettings}
              schools={schools}
              totalSchools={summary.totalSchools || schools.length}
              superUser={superUser}
              onNavigateSection={(sec) => {
                handleSelectSection(sec);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onSaved={(nextSettings) => {
                if (nextSettings) setSystemSettings(nextSettings);
                void load();
              }}
            />
          )}

          {/* ================================================================
              MỤC 6: TÀI KHOẢN & BẢO MẬT CÁ NHÂN QUẢN TRỊ TỔNG (@admin)
             ================================================================ */}
          {activeSection === 'profile' && (
            <SuperAdminPersonalSecurityPanel
              superUser={superUser}
              systemEmailConfig={systemSettings?.emailConfig || null}
              onSuperUserUpdated={(nextUser) => setSuperUser(nextUser)}
              onNavigateSection={(sec) => {
                handleSelectSection(sec);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}
        </div>
      </main>

      {/* MODAL GỬI THÔNG BÁO HỆ THỐNG ĐÍCH DANH CHO TỪNG TRƯỜNG SỬ DỤNG (Bấm ngoài KHÔNG tắt) */}
      {showDispatchModal && createPortal(
        <div
          className="account-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Gửi thông báo tới trường sử dụng"
        >
          <form
            className="account-modal-card student-form"
            style={{ width: 'min(640px, 96vw)' }}
            autoComplete="off"
            noValidate
            onSubmit={handleDispatchNotification}
          >
            <div className="account-modal-header">
              <div>
                <p className="card-kicker">THÔNG BÁO TỪ ĐƠN VỊ CUNG CẤP PHẦN MỀM XUỐNG TRƯỜNG</p>
                <h2>Gửi thông báo tới trường sử dụng</h2>
              </div>
              <button
                type="button"
                className="button button-secondary modal-close-btn"
                disabled={dispatching}
                onClick={() => setShowDispatchModal(false)}
              >
                <Icon name="close" size={18} />
              </button>
            </div>

            <p style={{ margin: '0 0 14px', fontSize: 13, color: '#475569', lineHeight: 1.55 }}>
              Thông báo của trường nào sẽ <strong>chỉ gửi vào Chuông thông báo nội bộ của đúng trường đó</strong> (dành cho Admin &amp; Ban Giám hiệu của trường nhận), tuyệt đối không hiển thị sang các trường khác.
            </p>

            {dispatchError && (
              <div className="account-modal-error" role="alert">
                <Icon name="alertCircle" size={16} />
                <span>{dispatchError}</span>
              </div>
            )}

            <div className="student-form-grid">
              <label className="form-wide">
                Phạm vi gửi thông báo
                <select
                  value={dispatchForm.targetScope}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, targetScope: e.target.value })}
                >
                  <option value="single">Chỉ gửi riêng cho 1 trường được chọn</option>
                  <option value="all">Thông báo bảo trì / nâng cấp chung tất cả trường</option>
                </select>
              </label>

              <label className="form-wide">
                Loại thông báo
                <select
                  value={dispatchForm.type}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, type: e.target.value })}
                >
                  <option value="system">Thông báo cấp phép / nâng cấp tính năng</option>
                  <option value="warning">Lưu ý hạn mức gói / bảo trì kỹ thuật</option>
                </select>
              </label>

              {dispatchForm.targetScope === 'single' && (
                <div className="form-wide" style={{ display: 'grid', gap: 8 }}>
                  <label>
                    Tìm nhanh đơn vị trường nhận thông báo (hỗ trợ hàng nghìn trường)
                    <input
                      value={dispatchLookupQuery}
                      onChange={(e) => setDispatchLookupQuery(e.target.value)}
                      placeholder="Gõ mã trường hoặc tên trường..."
                    />
                  </label>
                  <label>
                    Chọn đơn vị trường nhận thông báo *
                    <select
                      required
                      value={dispatchForm.schoolId}
                      onChange={(e) => setDispatchForm({ ...dispatchForm, schoolId: e.target.value })}
                    >
                      {dispatchSchoolOptions.map((s) => (
                        <option key={s._id} value={s._id}>
                          [{s.code}] {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              <label className="form-wide">
                Tiêu đề thông báo *
                <input
                  required
                  maxLength={160}
                  placeholder="VD: Thông báo nâng hạn mức học sinh / Cập nhật phân hệ mới"
                  value={dispatchForm.title}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, title: e.target.value })}
                />
              </label>

              <label className="form-wide">
                Nội dung chi tiết gửi Ban Quản trị trường *
                <textarea
                  required
                  maxLength={1500}
                  placeholder="Nhập nội dung thông báo dành riêng cho trường..."
                  value={dispatchForm.message}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, message: e.target.value })}
                />
              </label>
            </div>

            <div className="account-modal-actions">
              <button type="button" className="button button-secondary" disabled={dispatching} onClick={() => setShowDispatchModal(false)}>
                Hủy
              </button>
              <button type="submit" className="button button-primary" disabled={dispatching}>
                <Icon name="send" size={15} /> {dispatching ? 'Đang gửi...' : 'Gửi thông báo xuống trường'}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* MODAL XEM BÁO CÁO CHI TIẾT 360° TỪNG TRƯỜNG */}
      {reportSchoolId && (
        <SuperAdminSchoolReportModal
          schoolId={reportSchoolId}
          moduleCatalog={moduleCatalog}
          onClose={() => setReportSchoolId(null)}
          onEnterWorkspace={handleEnterSchool}
          onOpenConfig={openEditModal}
          onToggleStatus={openStatusToggleModal}
        />
      )}

      {/* MODAL TẠM NGƯNG / KÍCH HOẠT MỞ LẠI HOẠT ĐỘNG TRƯỜNG HỌC (SA-06) */}
      {statusModalSchool && createPortal(
        <div
          className="account-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={
            statusModalSchool.status === 'active'
              ? `Tạm ngưng trường ${statusModalSchool.name}`
              : `Kích hoạt lại trường ${statusModalSchool.name}`
          }
        >
          <form
            className="account-modal-card student-form"
            style={{ width: 'min(580px, 96vw)' }}
            autoComplete="off"
            noValidate
            onSubmit={handleConfirmToggleSchoolStatus}
          >
            <div className="account-modal-header sa-clean-modal-header">
              <div>
                <p className="card-kicker" style={{ color: statusModalSchool.status === 'active' ? '#be123c' : '#15803d' }}>
                  {statusModalSchool.status === 'active'
                    ? 'KHÓA PHIÊN & TẠM NGƯNG HOẠT ĐỘNG ĐƠN VỊ TRƯỜNG'
                    : 'KHÔI PHỤC TRUY CẬP ĐƠN VỊ TRƯỜNG HỌC'}
                </p>
                <div className="sa-modal-title-row">
                  <h2>
                    {statusModalSchool.status === 'active' ? 'Tạm ngưng trường' : 'Kích hoạt lại trường'}
                  </h2>
                  <span className="sa-school-code-pill">{statusModalSchool.code}</span>
                </div>
              </div>
              <button
                type="button"
                className="button button-secondary modal-close-btn"
                disabled={statusSubmitting}
                onClick={() => setStatusModalSchool(null)}
                aria-label="Đóng"
              >
                <Icon name="close" size={18} />
              </button>
            </div>

            {statusModalSchool.status === 'active' ? (
              <div
                style={{
                  marginBottom: 14,
                  padding: '12px 14px',
                  borderRadius: 12,
                  background: '#fff1f2',
                  border: '1px solid #fecdd3',
                  color: '#9f1239',
                  fontSize: 13,
                  lineHeight: 1.55
                }}
              >
                <strong>{statusModalSchool.name} ({statusModalSchool.code}):</strong> Khi xác nhận tạm ngưng,{' '}
                <strong>toàn bộ phiên đăng nhập đang mở</strong> của Admin, Ban Giám hiệu, Giáo viên, Nhân sự và Phụ huynh thuộc trường này sẽ bị thu hồi ngay lập tức. Toàn bộ dữ liệu của trường được bảo toàn nguyên vẹn.
              </div>
            ) : (
              <div
                style={{
                  marginBottom: 14,
                  padding: '12px 14px',
                  borderRadius: 12,
                  background: '#f0fdf4',
                  border: '1px solid #bbf7d0',
                  color: '#14532d',
                  fontSize: 13,
                  lineHeight: 1.55
                }}
              >
                <strong>{statusModalSchool.name} ({statusModalSchool.code})</strong> đang ở trạng thái tạm ngưng
                {statusModalSchool.suspendedReason ? ` với lý do: "${statusModalSchool.suspendedReason}"` : ''}. Sau khi kích hoạt lại, toàn bộ tài khoản của trường sẽ đăng nhập hoạt động bình thường.
              </div>
            )}

            {statusModalError && (
              <div className="account-modal-error" role="alert" style={{ marginBottom: 12 }}>
                <Icon name="alertCircle" size={16} />
                <span>{statusModalError}</span>
              </div>
            )}

            {statusModalSchool.status === 'active' ? (
              <div style={{ display: 'grid', gap: 10 }}>
                <div className="sa-quick-date-chips">
                  <span>Lý do mẫu:</span>
                  {[
                    'Kiểm thử khóa phiên bảo mật định kỳ',
                    'Tạm khóa chờ gia hạn hợp đồng bản quyền',
                    'Tạm dừng theo đề nghị của Ban Giám hiệu'
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      data-no-progress="true"
                      onClick={() => {
                        setStatusReason(sample);
                        setStatusModalError('');
                      }}
                    >
                      {sample}
                    </button>
                  ))}
                </div>

                <label className="form-wide">
                  Lý do tạm ngưng trường *
                  <textarea
                    required
                    rows={3}
                    maxLength={300}
                    placeholder="Nhập lý do tạm ngưng (tối thiểu 5 ký tự) để thông báo rõ cho trường và lưu Nhật ký Kiểm toán..."
                    value={statusReason}
                    onChange={(e) => {
                      setStatusReason(e.target.value);
                      if (statusModalError) setStatusModalError('');
                    }}
                  />
                </label>
              </div>
            ) : (
              <label className="form-wide">
                Ghi chú kích hoạt lại (tùy chọn)
                <input
                  maxLength={300}
                  placeholder="VD: Đã hoàn tất kiểm tra bảo mật / Đã gia hạn hợp đồng"
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                />
              </label>
            )}

            <div className="account-modal-actions" style={{ marginTop: 16 }}>
              <button
                type="button"
                className="button button-secondary"
                disabled={statusSubmitting}
                onClick={() => setStatusModalSchool(null)}
              >
                Hủy
              </button>
              <button
                type="submit"
                className={`button ${statusModalSchool.status === 'active' ? 'button-danger' : 'button-primary'}`}
                disabled={statusSubmitting}
              >
                <Icon name={statusModalSchool.status === 'active' ? 'lock' : 'unlock'} size={15} />{' '}
                {statusSubmitting
                  ? 'Đang xử lý...'
                  : statusModalSchool.status === 'active'
                    ? 'Xác nhận Tạm ngưng trường'
                    : 'Kích hoạt lại trường'}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* MODAL XÁC NHẬN PHIÊN HỖ TRỢ KỸ THUẬT TRƯỜNG HỌC (SA-07) */}
      {supportModalSchool && createPortal(
        <div
          className="account-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Vào phiên hỗ trợ ${supportModalSchool.name}`}
        >
          <form
            className="account-modal-card student-form"
            style={{ width: 'min(580px, 96vw)' }}
            autoComplete="off"
            noValidate
            onSubmit={handleConfirmEnterSchool}
          >
            <div className="account-modal-header sa-clean-modal-header">
              <div>
                <p className="card-kicker">PHIÊN HỖ TRỢ KỸ THUẬT CÓ KIỂM TOÁN</p>
                <div className="sa-modal-title-row">
                  <h2>Vào hỗ trợ trường: {supportModalSchool.name}</h2>
                  <span className="sa-school-code-pill">{supportModalSchool.code}</span>
                </div>
              </div>
              <button
                type="button"
                className="button button-secondary modal-close-btn"
                disabled={Boolean(enteringId)}
                onClick={() => setSupportModalSchool(null)}
                aria-label="Đóng"
              >
                <Icon name="close" size={18} />
              </button>
            </div>

            <p style={{ margin: '0 0 12px', fontSize: 13, color: '#475569', lineHeight: 1.55 }}>
              Mọi thao tác trong phiên hỗ trợ sẽ được ghi vết rõ danh tính <strong>SuperAdmin @{superUser?.username || 'admin'} (Phiên hỗ trợ)</strong> trong Nhật ký Kiểm toán của cả Nền tảng và Nhà trường.
            </p>

            {supportModalError && (
              <div className="account-modal-error" role="alert" style={{ marginBottom: 12 }}>
                <Icon name="alertCircle" size={16} />
                <span>{supportModalError}</span>
              </div>
            )}

            <div style={{ display: 'grid', gap: 10 }}>
              <div className="sa-quick-date-chips">
                <span>Chọn nhanh:</span>
                {[
                  'Hỗ trợ cấu hình ban đầu theo yêu cầu Nhà trường',
                  'Kiểm tra cấu hình phân hiệu theo phiếu hỗ trợ #UAT-01',
                  'Kiểm tra đồng bộ máy chấm công & điểm danh'
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    data-no-progress="true"
                    onClick={() => {
                      setSupportReasonInput(sample);
                      setSupportModalError('');
                    }}
                  >
                    {sample}
                  </button>
                ))}
              </div>

              <label className="form-wide">
                Lý do hỗ trợ kỹ thuật (đã điền sẵn mẫu kiểm toán) *
                <textarea
                  required
                  rows={2}
                  maxLength={300}
                  placeholder="Nhập lý do cụ thể (tối thiểu 6 ký tự, kèm mã phiếu hỗ trợ nếu có)..."
                  value={supportReasonInput}
                  onChange={(e) => {
                    setSupportReasonInput(e.target.value);
                    if (supportModalError) setSupportModalError('');
                  }}
                />
              </label>
            </div>

            <div className="account-modal-actions" style={{ marginTop: 16 }}>
              <button
                type="button"
                className="button button-secondary"
                disabled={Boolean(enteringId)}
                onClick={() => setSupportModalSchool(null)}
              >
                Hủy
              </button>
              <button type="submit" className="button button-primary" disabled={Boolean(enteringId)}>
                <Icon name="arrowRight" size={15} />{' '}
                {enteringId ? 'Đang mở không gian trường...' : 'Xác nhận vào hỗ trợ'}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* MODAL QUẢN LÝ CHI TIẾT ACCOUNT CỦA TỪNG TRƯỜNG */}
      {accountModalSchool && (
        <SuperAdminSchoolAccountsModal
          school={accountModalSchool}
          onClose={() => setAccountModalSchool(null)}
          onChanged={load}
        />
      )}


      {/* MODAL MỞ NHANH & ĐIỀU PHỐI PHÂN HIỆU 1 CHẠM */}
      {quickCampusSchool && (
        <QuickCampusModal
          school={quickCampusSchool}
          onClose={() => setQuickCampusSchool(null)}
          onChanged={load}
          onOpenAdvancedTab={(target) => openEditModal(target, 'campuses')}
        />
      )}

      {/* MODAL KHỞI TẠO TRƯỜNG MỚI — MẶC ĐỊNH MỞ CHẾ ĐỘ TỐI GIẢN 1 BƯỚC */}
      {showCreateModal && !createAdvancedMode && (() => {
        const est = estimateModalBilling(createForm, 0);
        const estLabel = est.isTrial
          ? `Dùng thử 0 đ (Sau thử: ${formatCurrency(est.netArr)}/năm)`
          : `Ước tính: ${formatCurrency(est.netArr)}/năm`;
        return (
          <QuickCreateSchoolModal
            createForm={createForm}
            setCreateForm={setCreateForm}
            creating={creating}
            createError={createError}
            onSubmit={handleCreateSchool}
            onClose={() => setShowCreateModal(false)}
            suggestSchoolCodeFromName={suggestSchoolCodeFromName}
            generateRandomAdminPassword={generateRandomAdminPassword}
            minPasswordLength={systemSettings?.securityPolicy?.minPasswordLength || 10}
            allModuleKeys={allCatalogModuleKeys}
            basicModuleKeys={BASIC_PRESET_MODULES}
            coreModuleKeys={saasPricing?.coreModules?.length ? saasPricing.coreModules : CORE_ONLY_PRESET_MODULES}
            estimatedPriceLabel={estLabel}
            isDraftDirty={isCreateDraftDirty}
            onResetDraft={handleResetCreateFormDraft}
            userCheck={createAdminUserCheck}
            onSwitchAdvancedMode={() => {
              setCreateAdvancedMode(true);
              setCreateModalTab(createForm.name.trim() ? 'permissions' : 'info');
            }}
          />
        );
      })()}

      {/* MODAL KHỞI TẠO TRƯỜNG MỚI (CHẾ ĐỘ TÙY CHỈNH NÂNG CAO 3 TAB) */}
      {showCreateModal && createAdvancedMode && createPortal(
        <div
          className="account-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Thêm trường học mới"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !creating) setShowCreateModal(false);
          }}
        >
          <form
            className="account-modal-card student-form sa-modal-wide sa-school-config-modal"
            autoComplete="off"
            noValidate
            onSubmit={handleCreateSchool}
          >
            <div className="account-modal-header sa-clean-modal-header">
              <div>
                <p className="card-kicker">CẤP PHÉP TRƯỜNG MỚI · CHẾ ĐỘ TÙY CHỈNH CHI TIẾT 3 TAB · TỰ GIỮ BẢN NHÁP</p>
                <div className="sa-modal-title-row">
                  <h2>Thêm trường học vào hệ thống</h2>
                  {createForm.code && <span className="sa-school-code-pill">{createForm.code}</span>}
                  <button
                    type="button"
                    className="sa-link-inline-btn"
                    onClick={() => setCreateAdvancedMode(false)}
                  >
                    ← Quay lại tạo nhanh 1 bước
                  </button>
                  {isCreateDraftDirty && (
                    <button
                      type="button"
                      className="sa-link-inline-btn"
                      disabled={creating}
                      onClick={handleResetCreateFormDraft}
                      title="Xóa dữ liệu đang nhập dở để làm lại từ đầu"
                    >
                      ↺ Làm mới form
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                className="button button-secondary modal-close-btn"
                disabled={creating}
                onClick={() => setShowCreateModal(false)}
                aria-label="Đóng"
              >
                <Icon name="close" size={18} />
              </button>
            </div>

            {/* THANH TAB ĐIỀU HƯỚNG 3 BƯỚC RÕ RÀNG */}
            <div className="sa-modal-tabs" role="tablist" aria-label="Các bước cấu hình trường mới">
              <button
                type="button"
                role="tab"
                aria-selected={createModalTab === 'info'}
                className={`sa-modal-tab-btn ${createModalTab === 'info' ? 'active' : ''}`}
                data-no-progress="true"
                onClick={() => setCreateModalTab('info')}
              >
                <Icon name="building" size={15} />
                <span>1. Thông tin &amp; Hạn mức</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={createModalTab === 'permissions'}
                className={`sa-modal-tab-btn ${createModalTab === 'permissions' ? 'active' : ''}`}
                data-no-progress="true"
                onClick={() => setCreateModalTab('permissions')}
              >
                <Icon name="shieldCheck" size={15} />
                <span>2. Phân quyền Tính năng</span>
                <b className="sa-tab-badge">{createForm.enabledModules.length}/{moduleCatalog.length}</b>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={createModalTab === 'admin'}
                className={`sa-modal-tab-btn ${createModalTab === 'admin' ? 'active' : ''}`}
                data-no-progress="true"
                onClick={() => setCreateModalTab('admin')}
              >
                <Icon name="users" size={15} />
                <span>3. Tài khoản Admin</span>
                <b className="sa-tab-badge">@{createForm.adminUsername || 'admin'}</b>
              </button>
            </div>

            {createError && (
              <div className="account-modal-error" role="alert" style={{ marginBottom: 12 }}>
                <Icon name="alertCircle" size={16} />
                <span>{createError}</span>
              </div>
            )}

            {/* TAB 1: THÔNG TIN TRƯỜNG & HẠN MỨC QUY MÔ */}
            {createModalTab === 'info' && (
              <div className="sa-tab-body-stack">
                <div className="sa-form-section-card">
                  <div className="sa-form-section-head">
                    <strong>Hồ sơ Trường học &amp; Liên hệ</strong>
                    <small style={{ color: '#64748b' }}>Mã trường và tài khoản Admin tự động gợi ý theo tên</small>
                  </div>

                  <div className="student-form-grid" style={{ padding: 0 }}>
                    <label>
                      Tên trường học *
                      <input
                        required
                        autoComplete="off"
                        maxLength={160}
                        placeholder="VD: Trường Mầm non Bình Minh"
                        value={createForm.name}
                        onChange={(e) => {
                          const nextName = e.target.value;
                          setCreateForm((prev) => {
                            const autoCode = prev.codeTouched ? prev.code : suggestSchoolCodeFromName(nextName);
                            const autoAdminUser = prev.adminUsernameTouched
                              ? prev.adminUsername
                              : autoCode
                                ? `admin_${autoCode.toLowerCase().replace(/[^a-z0-9]/g, '')}`
                                : 'admin';
                            return {
                              ...prev,
                              name: nextName,
                              code: autoCode,
                              adminUsername: autoAdminUser
                            };
                          });
                        }}
                      />
                    </label>

                    <label>
                      Mã định danh Trường *
                      <input
                        required
                        autoComplete="off"
                        maxLength={20}
                        placeholder="VD: BINHMINH-CG"
                        value={createForm.code}
                        onChange={(e) => {
                          const clean = e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
                          setCreateForm((prev) => ({
                            ...prev,
                            code: clean,
                            codeTouched: true,
                            adminUsername: prev.adminUsernameTouched
                              ? prev.adminUsername
                              : clean
                                ? `admin_${clean.toLowerCase().replace(/[^a-z0-9]/g, '')}`
                                : 'admin'
                          }));
                        }}
                      />
                    </label>
                  </div>

                  <div className="sa-form-grid-3">
                    <label>
                      Người đại diện / Hiệu trưởng
                      <input
                        autoComplete="off"
                        maxLength={120}
                        placeholder="VD: Cô Nguyễn Thị Minh"
                        value={createForm.representativeName}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          setCreateForm((prev) => ({
                            ...prev,
                            representativeName: nextVal,
                            adminFullName:
                              !prev.adminFullNameTouched || prev.adminFullName === prev.representativeName
                                ? nextVal
                                : prev.adminFullName
                          }));
                        }}
                      />
                    </label>

                    <label>
                      Số điện thoại liên hệ
                      <input
                        type="tel"
                        autoComplete="off"
                        maxLength={25}
                        placeholder="VD: 0912 345 678 (tùy chọn)"
                        value={createForm.contactPhone}
                        onChange={(e) => setCreateForm((prev) => ({ ...prev, contactPhone: e.target.value }))}
                      />
                    </label>

                    <label>
                      Email liên hệ
                      <input
                        type="email"
                        name="school_office_contact_email"
                        autoComplete="off"
                        placeholder="vanphong@ten-truong.edu.vn"
                        value={createForm.contactEmail}
                        onChange={(e) => setCreateForm({ ...createForm, contactEmail: e.target.value })}
                      />
                    </label>
                  </div>

                  <label className="form-wide" style={{ display: 'block' }}>
                    Địa chỉ trường
                    <input
                      autoComplete="off"
                      maxLength={300}
                      placeholder="VD: Số 18 Cầu Giấy, Hà Nội (tùy chọn)"
                      value={createForm.address}
                      onChange={(e) => setCreateForm({ ...createForm, address: e.target.value })}
                    />
                  </label>
                </div>

                <div className="sa-form-section-card">
                  <div className="sa-form-section-head">
                    <strong>Gói Bản quyền &amp; Hạn mức Quy mô</strong>
                    <div className="sa-quick-date-chips">
                      <span>Hạn nhanh:</span>
                      <button
                        type="button"
                        data-no-progress="true"
                        onClick={() => setCreateForm((p) => ({ ...p, licenseExpiresAt: computeFutureDateIso(1) }))}
                      >
                        +1 năm
                      </button>
                      <button
                        type="button"
                        data-no-progress="true"
                        onClick={() => setCreateForm((p) => ({ ...p, licenseExpiresAt: computeFutureDateIso(2) }))}
                      >
                        +2 năm
                      </button>
                      <button
                        type="button"
                        data-no-progress="true"
                        onClick={() => setCreateForm((p) => ({ ...p, licenseExpiresAt: '' }))}
                      >
                        Không giới hạn
                      </button>
                    </div>
                  </div>

                  <div className="student-form-grid" style={{ padding: 0 }}>
                    <label>
                      Gói cấp phép
                      <select
                        value={createForm.subscriptionPlan}
                        onChange={(e) => setCreateForm({ ...createForm, subscriptionPlan: e.target.value })}
                      >
                        {Object.entries(PLAN_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label>
                      Ngày hết hạn bản quyền (trống = không thời hạn)
                      <DatePickerInput
                        value={createForm.licenseExpiresAt}
                        onChange={(e) => setCreateForm({ ...createForm, licenseExpiresAt: e.target.value })}
                      />
                    </label>
                  </div>

                  <div className="sa-form-grid-3">
                    <label>
                      Số cơ sở tối đa *
                      <input
                        type="number"
                        required
                        min={1}
                        max={100}
                        value={createForm.maxCampuses}
                        onChange={(e) => setCreateForm({ ...createForm, maxCampuses: e.target.value })}
                      />
                    </label>

                    <label>
                      Học sinh tối đa *
                      <input
                        type="number"
                        required
                        min={10}
                        max={20000}
                        value={createForm.maxStudents}
                        onChange={(e) => setCreateForm({ ...createForm, maxStudents: e.target.value })}
                      />
                    </label>

                    <label>
                      Nhân sự tối đa *
                      <input
                        type="number"
                        required
                        min={5}
                        max={5000}
                        value={createForm.maxStaff}
                        onChange={(e) => setCreateForm({ ...createForm, maxStaff: e.target.value })}
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: PHÂN QUYỀN TÍNH NĂNG & GÓI ADD-ON */}
            {createModalTab === 'permissions' &&
              renderPermissionsTabPanel(createForm, setCreateForm, toggleCreateModule, () => {
                setShowCreateModal(false);
                setActiveSection('settings');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              })}

            {/* TAB 3: TÀI KHOẢN ADMIN BÀN GIAO CHO TRƯỜNG */}
            {createModalTab === 'admin' && (
              <div className="sa-tab-body-stack">
                <div className="sa-form-section-card">
                  <div className="sa-form-section-head">
                    <strong>Tài khoản Quản trị viên Nhà trường</strong>
                    <small style={{ color: '#64748b' }}>Chỉ quản lý dữ liệu độc lập của riêng trường này</small>
                  </div>

                  <div className="student-form-grid" style={{ padding: 0 }}>
                    <label>
                      Tên đăng nhập Admin *
                      <input
                        required
                        name="new_school_admin_username"
                        autoComplete="off"
                        placeholder="VD: admin_binhminh"
                        value={createForm.adminUsername}
                        onChange={(e) =>
                          setCreateForm({
                            ...createForm,
                            adminUsername: e.target.value.trim(),
                            adminUsernameTouched: true
                          })
                        }
                      />
                      {String(createForm.adminUsername || '').trim().length >= 3 && createAdminUserCheck.checked && (
                        <span className={`sa-live-avail-hint ${createAdminUserCheck.available ? 'is-ok' : 'is-error'}`}>
                          {createAdminUserCheck.available ? '✓ ' : '✗ '}{createAdminUserCheck.message}
                          {!createAdminUserCheck.available && createAdminUserCheck.suggestedUsername && (
                            <button
                              type="button"
                              className="sa-link-inline-btn"
                              style={{ marginLeft: 6 }}
                              onClick={() =>
                                setCreateForm((p) => ({ ...p, adminUsername: createAdminUserCheck.suggestedUsername }))
                              }
                            >
                              Dùng @{createAdminUserCheck.suggestedUsername}
                            </button>
                          )}
                        </span>
                      )}
                    </label>

                    <label>
                      Họ tên người nhận bàn giao
                      <input
                        autoComplete="off"
                        placeholder="VD: Nguyễn Thị Minh"
                        value={createForm.adminFullName}
                        onChange={(e) =>
                          setCreateForm((prev) => ({
                            ...prev,
                            adminFullName: e.target.value,
                            adminFullNameTouched: Boolean(e.target.value.trim())
                          }))
                        }
                      />
                    </label>
                  </div>

                  <label className="form-wide" style={{ display: 'block' }}>
                    Mật khẩu khởi tạo bàn giao *
                    <div className="password-field-group">
                      <input
                        type={showCreatePass ? 'text' : 'password'}
                        name="new_school_admin_password"
                        autoComplete="new-password"
                        data-lpignore="true"
                        data-1p-ignore="true"
                        required
                        minLength={systemSettings?.securityPolicy?.minPasswordLength || 6}
                        placeholder={`Tối thiểu ${systemSettings?.securityPolicy?.minPasswordLength || 6} ký tự`}
                        value={createForm.adminPassword}
                        onChange={(e) => setCreateForm({ ...createForm, adminPassword: e.target.value })}
                      />
                      <button type="button" className="password-field-btn" onClick={() => setShowCreatePass((v) => !v)}>
                        <Icon name={showCreatePass ? 'eyeOff' : 'eye'} size={15} /> {showCreatePass ? 'Ẩn' : 'Hiện'}
                      </button>
                      <button
                        type="button"
                        className="password-field-btn"
                        onClick={() => {
                          setCreateForm((prev) => ({
                            ...prev,
                            adminPassword: generateRandomAdminPassword(systemSettings?.securityPolicy?.minPasswordLength)
                          }));
                          setShowCreatePass(true);
                        }}
                      >
                        <Icon name="refresh" size={14} /> Tạo tự động
                      </button>
                    </div>
                  </label>
                </div>

                {createForm.code && (
                  <div className="sa-webhook-preview-strip">
                    <div>
                      <strong>Cổng Webhook Máy chấm công của trường</strong>
                      <code>{buildSchoolWebhookTemplate(createForm.code)}</code>
                      <small style={{ display: 'block', marginTop: 4, color: '#475569', fontSize: 12.5 }}>
                        Khóa bí mật được tạo riêng cho trường. Admin trường lấy đường dẫn đầy đủ &amp; tự kiểm tra tại Cài đặt máy chấm công.
                      </small>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* THANH TÓM TẮT & LƯU CỐ ĐỊNH CUỐI MODAL */}
            {(() => {
              const est = estimateModalBilling(createForm, 0);
              return (
                <div className="account-modal-actions sa-modal-footer-bar">
                  <div className="sa-modal-footer-summary">
                    <span className="sa-footer-count-pill">
                      {createForm.enabledModules.length}/{moduleCatalog.length} tính năng
                    </span>
                    <span className="sa-footer-price-text">
                      {est.isTrial
                        ? `Dùng thử 0 đ (Sau thử: ${formatCurrency(est.netArr)}/năm)`
                        : `Ước tính: ${formatCurrency(est.netArr)}/năm`}
                    </span>
                  </div>

                  <div className="sa-modal-footer-btns">
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={creating}
                      onClick={() => setShowCreateModal(false)}
                    >
                      Đóng tạm
                    </button>
                    {createModalTab !== 'admin' && (
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={creating}
                        onClick={() =>
                          setCreateModalTab((prev) => (prev === 'info' ? 'permissions' : 'admin'))
                        }
                      >
                        Tiếp theo →
                      </button>
                    )}
                    <button
                      type="submit"
                      className="button button-primary"
                      disabled={creating || (createAdminUserCheck.checked && !createAdminUserCheck.available)}
                    >
                      <Icon name="check" size={16} />
                      {creating ? 'Đang khởi tạo...' : 'Tạo trường & Bàn giao'}
                    </button>
                  </div>
                </div>
              );
            })()}
          </form>
        </div>,
        document.body
      )}

      {/* MODAL CẤU HÌNH TRƯỜNG & PHÂN QUYỀN — GỌN NHẸ, 3 TAB RÕ RÀNG, 1 CHẠM LƯU NGAY */}
      {editingSchool && createPortal(
        <div className="account-modal-backdrop" role="dialog" aria-modal="true" aria-label={`Cấu hình trường ${editingSchool.name}`}>
          <form
            className="account-modal-card student-form sa-modal-wide sa-school-config-modal"
            autoComplete="off"
            noValidate
            onSubmit={handleSaveEdit}
          >
            <div className="account-modal-header sa-clean-modal-header">
              <div>
                <p className="card-kicker">CẤU HÌNH TRƯỜNG &amp; PHÂN QUYỀN</p>
                <div className="sa-modal-title-row">
                  <h2>{editingSchool.name}</h2>
                  <span className="sa-school-code-pill">{editingSchool.code}</span>
                  <span className={`student-status ${editForm.status === 'active' ? 'enrolled' : 'withdrawn'}`}>
                    {editForm.status === 'active' ? 'Hoạt động' : 'Tạm ngưng'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="button button-secondary modal-close-btn"
                disabled={savingEdit}
                onClick={() => setEditingSchool(null)}
                aria-label="Đóng"
              >
                <Icon name="close" size={18} />
              </button>
            </div>

            {/* THANH TAB 3 KHU VỰC RÕ RÀNG — MỞ THẲNG PHÂN QUYỀN ĐỂ GIẢM CUỘN */}
            <div className="sa-modal-tabs" role="tablist" aria-label="Khu vực cấu hình trường">
              <button
                type="button"
                role="tab"
                aria-selected={editModalTab === 'permissions'}
                className={`sa-modal-tab-btn ${editModalTab === 'permissions' ? 'active' : ''}`}
                data-no-progress="true"
                onClick={() => setEditModalTab('permissions')}
              >
                <Icon name="shieldCheck" size={15} />
                <span>Phân quyền &amp; Gói</span>
                <b className="sa-tab-badge">{editForm.enabledModules.length}/{moduleCatalog.length}</b>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={editModalTab === 'info'}
                className={`sa-modal-tab-btn ${editModalTab === 'info' ? 'active' : ''}`}
                data-no-progress="true"
                onClick={() => setEditModalTab('info')}
              >
                <Icon name="building" size={15} />
                <span>Thông tin &amp; Hạn mức</span>
                <b className="sa-tab-badge">{editForm.maxStudents} HS</b>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={editModalTab === 'campuses'}
                className={`sa-modal-tab-btn ${editModalTab === 'campuses' ? 'active' : ''}`}
                data-no-progress="true"
                onClick={() => setEditModalTab('campuses')}
              >
                <Icon name="mapPin" size={15} />
                <span>Phân hiệu</span>
                <b className="sa-tab-badge">
                  {editingSchool.activeCampusCount ?? (editingSchool.campusCount || 1)}/{editForm.maxCampuses || '?'}
                </b>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={editModalTab === 'admin'}
                className={`sa-modal-tab-btn ${editModalTab === 'admin' ? 'active' : ''}`}
                data-no-progress="true"
                onClick={() => setEditModalTab('admin')}
              >
                <Icon name="users" size={15} />
                <span>Tài khoản Admin &amp; Kết nối</span>
                <b className="sa-tab-badge">@{editForm.adminUsername || 'admin'}</b>
              </button>
            </div>

            {editError && (
              <div className="account-modal-error" role="alert" style={{ marginBottom: 12 }}>
                <Icon name="alertCircle" size={16} />
                <span>{editError}</span>
              </div>
            )}

            {/* TAB 1 (MẶC ĐỊNH): PHÂN QUYỀN TÍNH NĂNG & GÓI ADD-ON */}
            {editModalTab === 'permissions' &&
              renderPermissionsTabPanel(editForm, setEditForm, toggleEditModule, () => {
                setEditingSchool(null);
                setActiveSection('settings');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              })}

            {/* TAB 2: THÔNG TIN TRƯỜNG, TRẠNG THÁI & HẠN MỨC QUY MÔ */}
            {editModalTab === 'info' && (
              <div className="sa-tab-body-stack">
                <div className="sa-form-section-card">
                  <div className="sa-form-section-head">
                    <strong>Hồ sơ Trường học &amp; Trạng thái</strong>
                  </div>

                  <div className="student-form-grid" style={{ padding: 0 }}>
                    <label>
                      Tên trường học *
                      <input
                        required
                        autoComplete="off"
                        value={editForm.name}
                        onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                      />
                    </label>

                    <label>
                      Trạng thái hoạt động
                      <select
                        value={editForm.status}
                        onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                      >
                        <option value="active">Đang hoạt động bình thường</option>
                        <option value="suspended">Tạm ngưng truy cập toàn trường</option>
                      </select>
                    </label>
                  </div>

                  {editForm.status === 'suspended' && (
                    <label className="form-wide" style={{ display: 'block' }}>
                      Lý do tạm ngưng trường *
                      <input
                        required
                        maxLength={300}
                        placeholder="Nhập lý do tạm ngưng (tối thiểu 5 ký tự, VD: Kiểm thử khóa phiên bảo mật định kỳ)"
                        value={editForm.suspendedReason || ''}
                        onChange={(e) => setEditForm({ ...editForm, suspendedReason: e.target.value })}
                      />
                    </label>
                  )}

                  <div className="sa-form-grid-3">
                    <label>
                      Người đại diện / Hiệu trưởng
                      <input
                        autoComplete="off"
                        value={editForm.representativeName}
                        onChange={(e) => setEditForm({ ...editForm, representativeName: e.target.value })}
                        placeholder="VD: Cô Nguyễn Thị Minh"
                      />
                    </label>

                    <label>
                      Số điện thoại liên hệ
                      <input
                        type="tel"
                        autoComplete="off"
                        value={editForm.contactPhone}
                        onChange={(e) => setEditForm({ ...editForm, contactPhone: e.target.value })}
                        placeholder="VD: 0912 345 678"
                      />
                    </label>

                    <label>
                      Email liên hệ
                      <input
                        type="email"
                        name="edit_school_office_email"
                        autoComplete="off"
                        value={editForm.contactEmail}
                        onChange={(e) => setEditForm({ ...editForm, contactEmail: e.target.value })}
                      />
                    </label>
                  </div>

                  <label className="form-wide" style={{ display: 'block' }}>
                    Địa chỉ trường
                    <input
                      autoComplete="off"
                      value={editForm.address}
                      onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                      placeholder="Nhập địa chỉ trường học"
                    />
                  </label>

                  <label
                    className="form-wide"
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 10,
                      padding: '10px 12px',
                      borderRadius: 10,
                      border: '1px solid #FCD34D',
                      background: editForm.isDemoTenant ? '#FEF3C7' : '#FFFDF7',
                      cursor: 'pointer'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(editForm.isDemoTenant)}
                      onChange={(e) => setEditForm({ ...editForm, isDemoTenant: e.target.checked })}
                      style={{ marginTop: 3 }}
                    />
                    <span style={{ fontSize: 13, lineHeight: 1.45, color: '#334155' }}>
                      <strong style={{ display: 'block', color: '#92400E' }}>
                        Đánh dấu là Trường Dữ liệu thử / Demo (ẩn khỏi số liệu thật)
                      </strong>
                      Khi bật cờ này, trường sẽ được loại khỏi Doanh thu ARR, tổng học sinh và tổng tài khoản kinh doanh thật theo mặc định (vẫn có thể bật bộ lọc &ldquo;Hiện cả trường thử nghiệm / Demo&rdquo; để kiểm tra).
                    </span>
                  </label>
                </div>

                <div className="sa-form-section-card">
                  <div className="sa-form-section-head">
                    <strong>Gói Bản quyền &amp; Hạn mức Quy mô</strong>
                    <div className="sa-quick-date-chips">
                      <span>Gia hạn nhanh:</span>
                      <button
                        type="button"
                        data-no-progress="true"
                        onClick={() => setEditForm((p) => ({ ...p, licenseExpiresAt: computeFutureDateIso(1) }))}
                      >
                        +1 năm
                      </button>
                      <button
                        type="button"
                        data-no-progress="true"
                        onClick={() => setEditForm((p) => ({ ...p, licenseExpiresAt: computeFutureDateIso(2) }))}
                      >
                        +2 năm
                      </button>
                      <button
                        type="button"
                        data-no-progress="true"
                        onClick={() => setEditForm((p) => ({ ...p, licenseExpiresAt: '' }))}
                      >
                        Không giới hạn
                      </button>
                    </div>
                  </div>

                  <div className="student-form-grid" style={{ padding: 0 }}>
                    <label>
                      Gói cấp phép
                      <select
                        value={editForm.subscriptionPlan}
                        onChange={(e) => setEditForm({ ...editForm, subscriptionPlan: e.target.value })}
                      >
                        {Object.entries(PLAN_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label>
                      Thời hạn bản quyền
                      <DatePickerInput
                        value={editForm.licenseExpiresAt}
                        onChange={(e) => setEditForm({ ...editForm, licenseExpiresAt: e.target.value })}
                      />
                      <small style={{ color: '#64748b', fontWeight: 600 }}>
                        {editForm.licenseExpiresAt
                          ? `Hết hạn: ${editForm.licenseExpiresAt.split('-').reverse().join('/')}`
                          : 'Không giới hạn thời gian'}
                      </small>
                    </label>
                  </div>

                  <div className="student-form-grid" style={{ padding: 0 }}>
                    <label>
                      Học sinh tối đa ({editingSchool.studentCount || 0} đang học)
                      <input
                        type="number"
                        min={10}
                        max={20000}
                        value={editForm.maxStudents}
                        onChange={(e) => setEditForm({ ...editForm, maxStudents: e.target.value })}
                      />
                    </label>

                    <label>
                      Nhân sự tối đa ({editingSchool.staffCount || 0} hiện có)
                      <input
                        type="number"
                        min={5}
                        max={5000}
                        value={editForm.maxStaff}
                        onChange={(e) => setEditForm({ ...editForm, maxStaff: e.target.value })}
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: HẠN MỨC & KHÓA / MỞ KHÓA TỪNG PHÂN HIỆU */}
            {editModalTab === 'campuses' && (
              <SuperAdminCampusQuotaPanel
                school={editingSchool}
                maxCampuses={editForm.maxCampuses}
                onMaxCampusesChange={(value) => setEditForm((prev) => ({ ...prev, maxCampuses: value }))}
                disabled={savingEdit}
                onCampusesChanged={(campusData) => {
                  // Đồng bộ số phân hiệu đang hoạt động để kiểm tra hạn mức khi bấm "Lưu cấu hình".
                  setEditingSchool((prev) =>
                    prev
                      ? {
                          ...prev,
                          activeCampusCount: campusData.activeCount,
                          lockedCampusCount: campusData.campuses.filter((c) => c.platformLocked).length
                        }
                      : prev
                  );
                  load();
                }}
              />
            )}

            {/* TAB 4: TÀI KHOẢN ADMIN TRƯỜNG & CỔNG WEBHOOK */}
            {editModalTab === 'admin' && (
              <div className="sa-tab-body-stack">
                <div className="sa-form-section-card">
                  <div className="sa-form-section-head">
                    <strong>Tài khoản Admin riêng của Trường</strong>
                    <button
                      type="button"
                      className="sa-link-inline-btn"
                      data-no-progress="true"
                      onClick={() => {
                        const targetSchool = editingSchool;
                        setEditingSchool(null);
                        setAccountModalSchool(targetSchool);
                      }}
                    >
                      Quản lý toàn bộ tài khoản trường này →
                    </button>
                  </div>

                  <div className="student-form-grid" style={{ padding: 0 }}>
                    <label>
                      Tên đăng nhập Admin
                      <div className="password-field-group" style={{ marginTop: 0 }}>
                        <input
                          name="edit_school_admin_username"
                          autoComplete="off"
                          value={editForm.adminUsername}
                          onChange={(e) => setEditForm({ ...editForm, adminUsername: e.target.value })}
                        />
                        <button
                          type="button"
                          className="password-field-btn"
                          onClick={() => copyText('edit-adm-user', editForm.adminUsername)}
                        >
                          <Icon name={copiedKey === 'edit-adm-user' ? 'check' : 'copy'} size={14} />
                          {copiedKey === 'edit-adm-user' ? 'Đã chép' : 'Chép'}
                        </button>
                      </div>
                    </label>

                    <label>
                      Họ tên Admin trường
                      <input
                        autoComplete="off"
                        value={editForm.adminFullName}
                        onChange={(e) => setEditForm({ ...editForm, adminFullName: e.target.value })}
                      />
                    </label>
                  </div>

                  <label className="form-wide" style={{ display: 'block' }}>
                    Đặt lại mật khẩu mới (để trống nếu giữ nguyên)
                    <div className="password-field-group">
                      <input
                        type={showEditPass ? 'text' : 'password'}
                        name="edit_school_admin_new_password"
                        autoComplete="new-password"
                        data-lpignore="true"
                        data-1p-ignore="true"
                        placeholder="Nhập mật khẩu mới nếu cần cấp lại cho trường"
                        value={editForm.newAdminPassword}
                        onChange={(e) => setEditForm({ ...editForm, newAdminPassword: e.target.value })}
                      />
                      <button type="button" className="password-field-btn" onClick={() => setShowEditPass((v) => !v)}>
                        <Icon name={showEditPass ? 'eyeOff' : 'eye'} size={15} /> {showEditPass ? 'Ẩn' : 'Hiện'}
                      </button>
                      <button
                        type="button"
                        className="password-field-btn"
                        onClick={() => {
                          setEditForm((prev) => ({
                            ...prev,
                            newAdminPassword: generateRandomAdminPassword(systemSettings?.securityPolicy?.minPasswordLength)
                          }));
                          setShowEditPass(true);
                        }}
                      >
                        <Icon name="refresh" size={14} /> Tạo tự động
                      </button>
                    </div>
                  </label>
                </div>

                <div className="sa-webhook-preview-strip">
                  <div>
                    <strong>Cổng Webhook Máy chấm công &amp; Điểm danh của trường</strong>
                    <code>{buildSchoolWebhookTemplate(editingSchool.code)}</code>
                    <small style={{ display: 'block', marginTop: 4, color: '#475569', fontSize: 12.5 }}>
                      {editingSchool.hasWebhookSecret
                        ? '✓ Trường đã tạo khóa kết nối. '
                        : '• Trường chưa tạo khóa kết nối. '}
                      Khóa bí mật chỉ Admin trường xem được và tự kiểm tra tại Cài đặt máy chấm công.
                    </small>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => {
                        const id = editingSchool._id;
                        setEditingSchool(null);
                        openSchoolLogs(id, 'webhook');
                      }}
                    >
                      Xem nhật ký Webhook
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* THANH TÓM TẮT PHÍ & NÚT LƯU 1 CHẠM TỪ BẤT KỲ TAB NÀO */}
            {(() => {
              const schoolCustomMin = editingSchool?.saasBilling?.useCustomMinStudents
                ? editingSchool.saasBilling.effectiveMinStudents
                : null;
              const est = estimateModalBilling(editForm, editingSchool?.studentCount || 0, schoolCustomMin);
              return (
                <div className="account-modal-actions sa-modal-footer-bar">
                  <div className="sa-modal-footer-summary">
                    <span className="sa-footer-count-pill">
                      {editForm.enabledModules.length}/{moduleCatalog.length} tính năng
                    </span>
                    <span className="sa-footer-price-text">
                      {est.isTrial
                        ? `Đang dùng thử (Quy đổi: ${formatCurrency(est.netArr)}/năm)`
                        : `${formatCurrency(est.netArr)} / năm (${est.billableStudents} HS${est.discPct > 0 ? ` · −${est.discPct}%` : ''})`}
                    </span>
                  </div>

                  <div className="sa-modal-footer-btns">
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={savingEdit}
                      onClick={() => setEditingSchool(null)}
                    >
                      Hủy
                    </button>
                    <button type="submit" className="button button-primary" disabled={savingEdit}>
                      <Icon name="check" size={16} />
                      {savingEdit ? 'Đang lưu...' : 'Lưu cấu hình'}
                    </button>
                  </div>
                </div>
              );
            })()}
          </form>
        </div>,
        document.body
      )}
      <SuperAdminSchoolPurgeModal
        open={purgeModalState.open}
        initialSchool={purgeModalState.initialSchool}
        multiMode={purgeModalState.multiMode}
        schools={filteredSchools.length > 0 ? filteredSchools : schools}
        onClose={() => setPurgeModalState({ open: false, initialSchool: null, multiMode: false })}
        onCompleted={(msg) => {
          setNotice({ type: 'success', text: msg });
          void load();
        }}
      />
      <RoleFeatureGuideModal
        open={showGuideModal}
        onClose={() => setShowGuideModal(false)}
        currentPathname="/multi-school"
        currentRole="superadmin"
      />
    </div>
  );
}
