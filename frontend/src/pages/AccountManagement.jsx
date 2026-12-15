import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import AccountHandoverTab from '../components/AccountHandoverTab';
import ParentAccountPanel from '../components/ParentAccountPanel';
import StudentProfileChangeRequests from './StudentProfileChangeRequests';
import {
  checkAccountAvailability,
  createInternalAccount,
  deactivateInternalAccount,
  getInternalAccounts,
  updateInternalAccount,
  changeInternalAccountAccess
} from '../api/systemUsers';
import AccountStatusBadge from '../components/AccountStatusBadge';
import AccountAccessModal from '../components/AccountAccessModal';
import { getStoredTenant, getStoredUser } from '../utils/storage';
import {
  POSITION_LABELS,
  PROVISIONING_ROLE_GROUPS,
  filterRoleGroupsByTenantModules,
  getEffectivePosition,
  getWorkspaceSummaryForAccount,
  isBranchLockedUser,
  resolveGroupKeyFromRoleAndPosition,
  resolveRoleFromPosition,
  suggestUsernameFromFullName
} from '../utils/roleWorkspaceConfig';
import { isTenantModuleEnabled } from '../utils/tenantModules';
import {
  DEPARTMENT_OPTIONS,
  DEFAULT_DEPARTMENT_BY_POSITION,
  buildCampusOptions,
  getDepartmentLabel,
  resolveDepartmentCode
} from '../utils/preschoolOptions';
import './AccountManagement.css';

const statusOptions = {
  active: 'Đang hoạt động',
  suspended: 'Tạm ngưng',
  inactive: 'Đã thu hồi'
};

const QUICK_ROLE_FILTERS = [
  { key: 'all', label: 'Tất cả vai trò', group: '', role: '', position: '' },
  { key: 'leadership', label: 'Ban Giám hiệu & Quản lý CM', group: 'leadership', role: '', position: '' },
  { key: 'teacher', label: 'Giáo viên & Bảo mẫu', group: 'classroom_teacher', role: '', position: '' },
  { key: 'accountant', label: 'Tài chính & Kế toán', group: '', role: 'accountant', position: '' },
  { key: 'hr', label: 'Nhân sự (HR)', group: '', role: 'hr', position: '' },
  { key: 'chef', label: 'Bếp ăn Bán trú', group: '', role: 'chef', position: '' },
  { key: 'guard', label: 'An ninh & Vận hành', group: '', role: 'guard', position: '' }
];

const evaluatePasswordStrength = (pwd) => {
  if (!pwd) return { level: 'none', text: 'Chưa nhập mật khẩu' };
  if (pwd.length < 8) return { level: 'weak', text: `Cần thêm ${8 - pwd.length} ký tự (tối thiểu 8 ký tự)` };
  const hasUpper = /[A-Z]/.test(pwd);
  const hasDigit = /[0-9]/.test(pwd);
  const hasSpecial = /[^A-Za-z0-9]/.test(pwd);
  if (pwd.length >= 9 && hasUpper && hasDigit && hasSpecial) {
    return { level: 'strong', text: 'Mật khẩu mạnh, an toàn bàn giao' };
  }
  return { level: 'medium', text: 'Hợp lệ (nên có thêm chữ hoa & ký tự đặc biệt)' };
};

const EMPTY_AVAILABILITY_STATE = {
  checking: false,
  username: { checked: false, available: true, validFormat: true, message: '' },
  email: { checked: false, available: true, validFormat: true, message: '' },
  employeeCode: { checked: false, available: true, validFormat: true, message: '' }
};

const createInitialForm = (defaultCampus = 'Cơ sở chính') => ({
  sourceMode: 'create_new',
  existingEmployeeId: '',
  employeeCode: '',
  fullName: '',
  username: '',
  usernameManuallyEdited: false,
  password: '',
  phone: '',
  email: '',
  campus: defaultCampus,
  departmentCode: 'KINDERGARTEN_BLOCK',
  groupKey: 'teacher',
  role: 'teacher',
  position: 'teacher',
  status: 'active',
  releaseClassroomAssignments: true
});

export default function AccountManagement() {
  const [searchParams, setSearchParams] = useSearchParams();
  const storedUser = getStoredUser() || {};
  const [storedTenant, setStoredTenant] = useState(() => getStoredTenant());
  const currentRole = storedUser.role;
  const currentUserId = storedUser._id || storedUser.id;
  const isVendorSupport = Boolean(storedUser.isVendorSupport || localStorage.getItem('superadmin_token'));
  const isBranchLocked = isBranchLockedUser(storedUser) && !isVendorSupport;
  const isAdmin = currentRole === 'admin';
  const isHqAdmin = isAdmin && !isBranchLocked;
  const canAssignPrincipal = isAdmin;
  const isModuleEnabled = useCallback(
    (moduleKey) => isTenantModuleEnabled(moduleKey, storedTenant),
    [storedTenant]
  );
  const hasStudentsModule = isModuleEnabled('students');

  useEffect(() => {
    const syncTenant = () => setStoredTenant(getStoredTenant());
    window.addEventListener('tenant-updated', syncTenant);
    window.addEventListener('storage', syncTenant);
    return () => {
      window.removeEventListener('tenant-updated', syncTenant);
      window.removeEventListener('storage', syncTenant);
    };
  }, []);

  const [serverCampuses, setServerCampuses] = useState([]);
  const campusOptions = useMemo(
    () => buildCampusOptions(storedTenant, serverCampuses),
    [storedTenant, serverCampuses]
  );
  const defaultCampusName = campusOptions[0] || 'Cơ sở chính';

  const [editingAccount, setEditingAccount] = useState(null);

  const availableRoleGroups = useMemo(
    () =>
      filterRoleGroupsByTenantModules(
        PROVISIONING_ROLE_GROUPS,
        storedTenant,
        editingAccount?.role || '',
        canAssignPrincipal,
        editingAccount ? getEffectivePosition(editingAccount) : '',
        isHqAdmin
      ),
    [canAssignPrincipal, isHqAdmin, storedTenant, editingAccount]
  );

  const tabParam = searchParams.get('tab');
  const activeTab = useMemo(() => {
    if (tabParam === 'handover') return 'handover';
    if (isAdmin) {
      if (tabParam === 'parents' && hasStudentsModule) return 'parents';
      if ((tabParam === 'profile-requests' || tabParam === 'profiles') && isModuleEnabled('students')) return 'profile-requests';
    }
    return 'internal';
  }, [isAdmin, tabParam, hasStudentsModule, isModuleEnabled]);

  const setTab = (newTab) => {
    const nextParams = new URLSearchParams(searchParams);
    if (newTab === 'internal') {
      nextParams.delete('tab');
    } else {
      nextParams.set('tab', newTab);
    }
    setSearchParams(nextParams);
  };

  const [accounts, setAccounts] = useState([]);
  const [summary, setSummary] = useState(null);
  const [unlinkedEmployees, setUnlinkedEmployees] = useState([]);
  const [candidateSearch, setCandidateSearch] = useState('');
  const [form, setForm] = useState(() => createInitialForm(defaultCampusName));
  const [showModal, setShowModal] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [lastIssuedAccountId, setLastIssuedAccountId] = useState('');
  const [handoverRefreshKey, setHandoverRefreshKey] = useState(0);
  const [copiedUsernameId, setCopiedUsernameId] = useState('');
  const [modalError, setModalError] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 12, total: 0, totalPages: 0 });
  const [searchQuery, setSearchQuery] = useState('');
  const [quickFilterKey, setQuickFilterKey] = useState('all');
  const [statusFilter, setStatusFilter] = useState('');
  const [campusFilter, setCampusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);
  const [highlightedAccountId, setHighlightedAccountId] = useState(null);
  const [availability, setAvailability] = useState(EMPTY_AVAILABILITY_STATE);
  const [accessModalReq, setAccessModalReq] = useState(null);
  const [accessSubmitting, setAccessSubmitting] = useState(false);

  const modalRef = useRef(null);
  const triggerRef = useRef(null);
  const usernameInputRef = useRef(null);
  const emailInputRef = useRef(null);
  const employeeCodeInputRef = useRef(null);
  const availabilityReqRef = useRef(0);
  const accountRequestRef = useRef(0);
  const savingRef = useRef(false);

  useEffect(() => {
    savingRef.current = saving;
  }, [saving]);

  const activeQuickFilter = useMemo(
    () => QUICK_ROLE_FILTERS.find((f) => f.key === quickFilterKey) || QUICK_ROLE_FILTERS[0],
    [quickFilterKey]
  );

  const visibleQuickRoleFilters = useMemo(
    () =>
      QUICK_ROLE_FILTERS.filter((chip) => {
        if (chip.key === quickFilterKey) return true;
        if (chip.key === 'accountant') return isTenantModuleEnabled('finance', storedTenant);
        if (chip.key === 'hr') return isTenantModuleEnabled('hr', storedTenant);
        if (chip.key === 'chef') return isTenantModuleEnabled('nutrition', storedTenant);
        return true;
      }),
    [storedTenant, quickFilterKey]
  );

  const load = useCallback(async () => {
    const requestId = ++accountRequestRef.current;
    setLoading(true);
    try {
      const response = await getInternalAccounts({
        page,
        limit: 12,
        includeMeta: '1',
        ...(activeQuickFilter.group ? { group: activeQuickFilter.group } : {}),
        ...(activeQuickFilter.role ? { role: activeQuickFilter.role } : {}),
        ...(activeQuickFilter.position ? { position: activeQuickFilter.position } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(!isBranchLocked && campusFilter ? { campus: campusFilter } : {}),
        ...(searchQuery.trim() ? { search: searchQuery.trim() } : {})
      });
      if (requestId !== accountRequestRef.current) return;
      setAccounts(response.data?.data || []);
      if (response.data?.summary) {
        setSummary(response.data.summary);
      }
      if (Array.isArray(response.data?.unlinkedEmployees)) {
        setUnlinkedEmployees(response.data.unlinkedEmployees);
      }
      if (Array.isArray(response.data?.campuses) && response.data.campuses.length > 0) {
        setServerCampuses(response.data.campuses);
      }
      setPagination(response.data?.pagination || { page: 1, limit: 12, total: 0, totalPages: 0 });
    } catch (error) {
      if (requestId !== accountRequestRef.current) return;
      setNotice({
        type: 'error',
        text: error.response?.data?.message || 'Không thể tải danh sách tài khoản nhân sự.'
      });
    } finally {
      if (requestId === accountRequestRef.current) {
        setLoading(false);
      }
    }
  }, [page, activeQuickFilter, statusFilter, campusFilter, isBranchLocked, searchQuery]);

  useEffect(() => {
    if (activeTab !== 'internal') return;
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeTab, load]);

  const dismissModal = useCallback(() => {
    setShowModal(false);
    setEditingAccount(null);
    setForm(createInitialForm(defaultCampusName));
    setCandidateSearch('');
    setModalError('');
    setAvailability(EMPTY_AVAILABILITY_STATE);
  }, [defaultCampusName]);

  const closeModal = useCallback(() => {
    if (savingRef.current) return;
    dismissModal();
  }, [dismissModal]);

  const openCreateModal = (e, defaultSourceMode = 'create_new') => {
    triggerRef.current = e?.currentTarget || document.activeElement;
    setEditingAccount(null);
    const nextForm = createInitialForm(defaultCampusName);
    nextForm.sourceMode = defaultSourceMode === 'link_existing' && unlinkedEmployees.length > 0
      ? 'link_existing'
      : 'create_new';
    setForm(nextForm);
    setCandidateSearch('');
    setModalError('');
    setAvailability(EMPTY_AVAILABILITY_STATE);
    setShowModal(true);
  };

  const handleSelectRoleGroup = (group) => {
    setForm((curr) => {
      const matchedPosObj =
        group.positions.find((p) => p.value === curr.position) ||
        group.positions.find((p) => p.value === group.defaultPosition) ||
        group.positions[0];
      const nextPos = matchedPosObj ? matchedPosObj.value : group.defaultPosition;
      const nextRole = matchedPosObj?.role || resolveRoleFromPosition(nextPos, group.role);
      const autoUsername =
        !editingAccount && !curr.usernameManuallyEdited && curr.fullName.trim()
          ? suggestUsernameFromFullName(curr.fullName, nextPos)
          : curr.username;
      return {
        ...curr,
        groupKey: group.groupKey,
        role: nextRole,
        position: nextPos,
        departmentCode: DEFAULT_DEPARTMENT_BY_POSITION[nextPos] || curr.departmentCode,
        username: autoUsername
      };
    });
  };

  const handleSelectPosition = (positionValue) => {
    setForm((curr) => {
      const currentGroup = availableRoleGroups.find((g) => g.groupKey === curr.groupKey);
      const posObj = currentGroup?.positions.find((p) => p.value === positionValue);
      const nextRole = posObj?.role || resolveRoleFromPosition(positionValue, curr.role);
      const autoUsername =
        !editingAccount && !curr.usernameManuallyEdited && curr.fullName.trim()
          ? suggestUsernameFromFullName(curr.fullName, positionValue)
          : curr.username;
      return {
        ...curr,
        role: nextRole,
        position: positionValue,
        departmentCode: DEFAULT_DEPARTMENT_BY_POSITION[positionValue] || curr.departmentCode,
        username: autoUsername
      };
    });
  };

  const handleSelectExistingEmployee = (emp) => {
    if (!emp) {
      setForm((curr) => ({
        ...curr,
        existingEmployeeId: '',
        employeeCode: ''
      }));
      return;
    }
    const safePos = !canAssignPrincipal && emp.position === 'principal'
      ? 'vice_principal'
      : (emp.position || 'teacher');
    const safeRole = resolveRoleFromPosition(safePos, 'teacher');
    const groupKey = resolveGroupKeyFromRoleAndPosition(safeRole, safePos);
    const suggestedUser = suggestUsernameFromFullName(emp.fullName, safePos);
    const safeCampus = campusOptions.includes(emp.campus) ? emp.campus : defaultCampusName;

    setForm((curr) => ({
      ...curr,
      sourceMode: 'link_existing',
      existingEmployeeId: emp._id,
      employeeCode: emp.employeeCode || '',
      fullName: emp.fullName || '',
      phone: emp.phone || curr.phone,
      email: emp.email || curr.email,
      campus: safeCampus,
      departmentCode: resolveDepartmentCode(emp.departmentCode || emp.departmentName, safePos),
      groupKey,
      role: safeRole,
      position: safePos,
      username: curr.usernameManuallyEdited && curr.username ? curr.username : suggestedUser
    }));
  };

  const openEditModal = (account, e) => {
    triggerRef.current = e?.currentTarget || document.activeElement;
    setEditingAccount(account);
    const resolvedPos = getEffectivePosition(account) || 'teacher';
    const resolvedGroup = resolveGroupKeyFromRoleAndPosition(account.role, resolvedPos);
    const resolvedCampus =
      account.campus && account.campus !== storedTenant?.name
        ? account.campus
        : defaultCampusName;
    setForm({
      sourceMode: 'create_new',
      existingEmployeeId: '',
      employeeCode: account.employeeId || '',
      fullName: account.profile?.fullName || '',
      username: account.username || '',
      usernameManuallyEdited: true,
      password: '',
      phone: account.profile?.phone || '',
      email: account.profile?.email || '',
      campus: resolvedCampus,
      departmentCode: resolveDepartmentCode(account.departmentCode || account.departmentName, resolvedPos),
      groupKey: resolvedGroup,
      role: account.role,
      position: resolvedPos,
      status: account.status || 'active',
      releaseClassroomAssignments: true
    });
    setModalError('');
    setAvailability(EMPTY_AVAILABILITY_STATE);
    setShowModal(true);
  };

  // Kiểm tra trực tiếp trùng Tên tài khoản, Email & Mã nhân sự theo thời gian thực (debounce 320ms) khi Modal mở.
  // NOTE: Mã nhân sự chỉ kiểm tra khi TẠO MỚI hồ sơ (liên kết hồ sơ có sẵn / sửa tài khoản thì giữ mã cũ).
  useEffect(() => {
    if (!showModal) return undefined;
    const rawUser = form.username.trim().replace(/^@+/, '');
    const rawMail = form.email.trim().toLowerCase();
    const rawEmpCode =
      !editingAccount && form.sourceMode === 'create_new' ? form.employeeCode.trim().toUpperCase() : '';

    if (!rawUser && !rawMail && !rawEmpCode) {
      const resetTimer = window.setTimeout(() => {
        setAvailability(EMPTY_AVAILABILITY_STATE);
      }, 0);
      return () => window.clearTimeout(resetTimer);
    }

    const reqId = ++availabilityReqRef.current;
    const debounceTimer = window.setTimeout(async () => {
      setAvailability((prev) => ({ ...prev, checking: true }));
      try {
        const res = await checkAccountAvailability({
          ...(rawUser ? { username: rawUser } : {}),
          ...(rawMail ? { email: rawMail } : {}),
          ...(rawEmpCode ? { employeeCode: rawEmpCode } : {}),
          ...(editingAccount?._id ? { excludeId: editingAccount._id } : {})
        });
        if (reqId !== availabilityReqRef.current) return;
        const payload = res.data?.data || {};
        setAvailability({
          checking: false,
          username: payload.username || EMPTY_AVAILABILITY_STATE.username,
          email: payload.email || EMPTY_AVAILABILITY_STATE.email,
          employeeCode: payload.employeeCode || EMPTY_AVAILABILITY_STATE.employeeCode
        });
      } catch {
        if (reqId !== availabilityReqRef.current) return;
        setAvailability((prev) => ({ ...prev, checking: false }));
      }
    }, 320);

    return () => window.clearTimeout(debounceTimer);
  }, [showModal, form.username, form.email, form.employeeCode, form.sourceMode, editingAccount]);

  useEffect(() => {
    if (!showModal) return undefined;
    if (!triggerRef.current) {
      triggerRef.current = document.activeElement;
    }
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !savingRef.current) {
        closeModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      if (triggerRef.current && typeof triggerRef.current.focus === 'function') {
        triggerRef.current.focus();
      }
    };
  }, [showModal, closeModal]);

  const handleFullNameChange = (value) => {
    setForm((curr) => {
      const nextUsername =
        !editingAccount && !curr.usernameManuallyEdited
          ? suggestUsernameFromFullName(value, curr.position)
          : curr.username;
      return {
        ...curr,
        fullName: value,
        username: nextUsername
      };
    });
  };

  const generateQuickPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    let pass = 'Kd@';
    for (let i = 0; i < 6; i += 1) {
      pass += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setForm((current) => ({ ...current, password: pass }));
    setShowPassword(true);
  };

  const copyUsername = async (username, id) => {
    try {
      await navigator.clipboard.writeText(username);
      setCopiedUsernameId(id);
      window.setTimeout(() => setCopiedUsernameId(''), 1800);
    } catch {
      // ignore clipboard block
    }
  };

  const selectedGroupMeta = useMemo(
    () => availableRoleGroups.find((g) => g.groupKey === form.groupKey) || availableRoleGroups[0],
    [availableRoleGroups, form.groupKey]
  );

  const selectedPositionMeta = useMemo(
    () =>
      selectedGroupMeta?.positions.find((p) => p.value === form.position) ||
      selectedGroupMeta?.positions[0] || { value: form.position, label: POSITION_LABELS[form.position] || form.role, duty: '' },
    [selectedGroupMeta, form.position, form.role]
  );

  const filteredCandidates = useMemo(() => {
    const q = candidateSearch.trim().toLowerCase();
    if (!q) return unlinkedEmployees;
    return unlinkedEmployees.filter(
      (emp) =>
        (emp.fullName || '').toLowerCase().includes(q) ||
        (emp.employeeCode || '').toLowerCase().includes(q) ||
        (emp.phone || '').toLowerCase().includes(q)
    );
  }, [unlinkedEmployees, candidateSearch]);

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;

    const cleanUsername = form.username.trim().replace(/^@+/, '');
    const cleanPhone = form.phone.trim();
    const cleanEmail = form.email.trim().toLowerCase();
    if (!editingAccount && !cleanPhone) {
      setModalError('Vui lòng nhập Số điện thoại liên hệ của nhân sự để phục vụ liên lạc nội bộ và hỗ trợ tài khoản.');
      return;
    }
    if (availability.username.checked && !availability.username.available) {
      setModalError(availability.username.message || 'Tên tài khoản này đã tồn tại trên hệ thống.');
      usernameInputRef.current?.focus();
      return;
    }
    if (cleanEmail && availability.email.checked && !availability.email.available) {
      setModalError(availability.email.message || 'Địa chỉ Email này đã tồn tại trên hệ thống.');
      emailInputRef.current?.focus();
      return;
    }
    if (
      !editingAccount &&
      form.sourceMode === 'create_new' &&
      form.employeeCode.trim() &&
      availability.employeeCode.checked &&
      !availability.employeeCode.available
    ) {
      setModalError(availability.employeeCode.message || 'Mã nhân sự này đã được dùng trong trường.');
      employeeCodeInputRef.current?.focus();
      return;
    }

    setSaving(true);
    setModalError('');
    const positionLabel = POSITION_LABELS[form.position] || selectedPositionMeta.label;

    try {
      if (editingAccount) {
        const payload = {
          username: cleanUsername,
          role: form.role,
          position: form.position,
          campus: form.campus.trim(),
          ...(form.role === 'admin' && form.position === 'campus_admin' ? { campusScope: 'campus' } : {}),
          departmentCode: form.departmentCode,
          departmentName: getDepartmentLabel(form.departmentCode, form.position),
          status: form.status,
          ...(editingAccount.role === 'teacher' && form.role !== 'teacher' && form.releaseClassroomAssignments
            ? { releaseClassroomAssignments: true }
            : {}),
          profile: {
            fullName: form.fullName.trim(),
            phone: cleanPhone,
            email: cleanEmail
          }
        };
        if (form.password) payload.password = form.password;
        await updateInternalAccount(editingAccount._id, payload);
        if (form.password) {
          setLastIssuedAccountId(editingAccount._id);
          setHandoverRefreshKey((k) => k + 1);
        }
        setNotice({
          type: 'success',
          text: form.password
            ? `Đã cập nhật tài khoản & mật khẩu bàn giao mới cho @${cleanUsername} (${positionLabel}).`
            : `Đã cập nhật tài khoản @${cleanUsername} (${positionLabel}).`,
          showHandoverCta: Boolean(form.password)
        });
      } else {
        const createPayload = {
          username: cleanUsername,
          password: form.password,
          role: form.role,
          position: form.position,
          campus: form.campus.trim(),
          ...(form.role === 'admin' && form.position === 'campus_admin' ? { campusScope: 'campus' } : {}),
          departmentCode: form.departmentCode,
          departmentName: getDepartmentLabel(form.departmentCode, form.position),
          ...(form.sourceMode === 'link_existing' && form.existingEmployeeId
            ? { existingEmployeeId: form.existingEmployeeId }
            : {}),
          ...(form.sourceMode === 'create_new' && form.employeeCode.trim()
            ? { employeeCode: form.employeeCode.trim().toUpperCase() }
            : {}),
          profile: {
            fullName: form.fullName.trim(),
            phone: cleanPhone,
            email: cleanEmail
          }
        };
        const createRes = await createInternalAccount(createPayload);
        const createdAccount = createRes.data?.data;
        if (createdAccount?._id) {
          setHighlightedAccountId(createdAccount._id);
          setLastIssuedAccountId(createdAccount._id);
        }
        setHandoverRefreshKey((k) => k + 1);
        setNotice({
          type: 'success',
          text:
            form.sourceMode === 'link_existing' && form.existingEmployeeId
              ? `Đã cấp tài khoản @${cleanUsername} (${positionLabel}) và liên kết với hồ sơ nhân sự ${createdAccount?.employeeId || ''}.`
              : `Đã cấp tài khoản @${cleanUsername} (${positionLabel}) kèm hồ sơ nhân sự mới.`,
          showHandoverCta: true
        });
      }
      setShowPassword(false);
      dismissModal();
      if (page !== 1) setPage(1);
      else await load();
    } catch (error) {
      const serverField = error.response?.data?.field;
      const serverMessage =
        error.response?.data?.message || 'Không thể lưu tài khoản. Vui lòng kiểm tra lại thông tin vừa nhập.';
      setModalError(serverMessage);
      if (serverField === 'username') {
        setAvailability((prev) => ({
          ...prev,
          username: { checked: true, validFormat: true, available: false, message: serverMessage }
        }));
        usernameInputRef.current?.focus();
      } else if (serverField === 'email') {
        setAvailability((prev) => ({
          ...prev,
          email: { checked: true, validFormat: true, available: false, message: serverMessage }
        }));
        emailInputRef.current?.focus();
      } else if (serverField === 'employeeCode' || /Mã (ID|nhân viên|nhân sự)/i.test(serverMessage)) {
        setAvailability((prev) => ({
          ...prev,
          employeeCode: { checked: true, validFormat: true, available: false, message: serverMessage }
        }));
        employeeCodeInputRef.current?.focus();
      }
    } finally {
      setSaving(false);
    }
  };

  const openAccessModal = (account, mode) => {
    const isCurrentLoggedInAdmin =
      isAdmin &&
      (String(account._id) === String(currentUserId) ||
        (storedUser.username && account.username === storedUser.username));
    if (isCurrentLoggedInAdmin) {
      setNotice({
        type: 'error',
        text: 'Không thể tự tạm ngưng, thu hồi hoặc khóa tài khoản Quản trị viên đang đăng nhập.'
      });
      window.scrollTo?.({ top: 0, behavior: 'smooth' });
      return;
    }
    setAccessModalReq({ account, mode });
  };

  const handleConfirmAccessAction = async (reason) => {
    if (!accessModalReq || accessSubmitting) return;
    const { account, mode } = accessModalReq;
    setAccessSubmitting(true);
    setNotice(null);
    try {
      let res;
      if (mode === 'revoke') {
        res = await deactivateInternalAccount(account._id, reason);
      } else {
        res = await changeInternalAccountAccess(account._id, mode, reason);
      }
      setAccessModalReq(null);
      setNotice({
        type: 'success',
        text: res?.data?.message || `Đã cập nhật trạng thái tài khoản @${account.username}.`
      });
      await load();
    } catch (error) {
      setNotice({
        type: 'error',
        text: error.response?.data?.message || 'Không thể cập nhật trạng thái quyền truy cập tài khoản.'
      });
    } finally {
      setAccessSubmitting(false);
    }
  };

  const totalAccountsCount = summary?.totalAll ?? pagination.total;
  const activeAccountsCount = summary?.activeCount ?? accounts.filter((a) => a.status === 'active').length;
  const managementCount =
    (summary?.byRole?.principal || 0) + (summary?.byRole?.accountant || 0) + (summary?.byRole?.hr || 0);
  const teachingKitchenCount = (summary?.byRole?.teacher || 0) + (summary?.byRole?.chef || 0);
  const opsStaffCount = summary?.byRole?.guard || 0;
  const unlinkedCount = summary?.unlinkedEmployeeCount ?? unlinkedEmployees.length;
  const pwdStrength = evaluatePasswordStrength(form.password);

  return (
    <AppShell
      title={isBranchLocked ? 'Tài khoản Nhân sự Phân hiệu' : 'Tài khoản & Phân quyền Vai trò'}
      actions={
        activeTab === 'internal' ? (
          <button
            type="button"
            className="button button-primary"
            onClick={(e) => openCreateModal(e, 'create_new')}
          >
            <Icon name="plus" size={16} />
            Cấp tài khoản nhân sự
          </button>
        ) : null
      }
    >
      {notice && (
        <div
          className={`timekeeping-notice ${notice.type}`}
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Icon name={notice.type === 'success' ? 'check' : 'shield'} size={17} />
            {notice.text}
          </span>
          {notice.showHandoverCta && activeTab !== 'handover' && (
            <button
              type="button"
              className="button button-primary"
              style={{ padding: '6px 14px', fontSize: 12.5 }}
              onClick={() => setTab('handover')}
            >
              <Icon name="fileText" size={14} />
              Mở Phiếu bàn giao vừa cấp →
            </button>
          )}
        </div>
      )}

      <div className="account-tabs" role="tablist" style={{ marginBottom: 16 }}>
        <button
          type="button"
          className={activeTab === 'internal' ? 'active' : ''}
          onClick={() => setTab('internal')}
        >
          <Icon name="shield" size={16} />
          Tài khoản Nhân sự ({totalAccountsCount})
        </button>
        {isAdmin && hasStudentsModule && (
          <button
            type="button"
            className={activeTab === 'parents' ? 'active' : ''}
            onClick={() => setTab('parents')}
          >
            <Icon name="users" size={16} />
            Tài khoản Phụ huynh
          </button>
        )}
        <button
          type="button"
          className={activeTab === 'handover' ? 'active' : ''}
          onClick={() => setTab('handover')}
        >
          <Icon name="fileText" size={16} />
          Phiếu bàn giao Tài khoản
        </button>
        {isAdmin && isModuleEnabled('students') && (
          <button
            type="button"
            className={activeTab === 'profile-requests' ? 'active' : ''}
            onClick={() => setTab('profile-requests')}
          >
            <Icon name="card" size={16} />
            Duyệt cập nhật hồ sơ
          </button>
        )}
      </div>

      {activeTab === 'parents' && isAdmin && hasStudentsModule && (
        <section className="account-parent-workspace">
          <ParentAccountPanel
            embedded
            onAccountIssued={(created) => {
              if (created?._id) setLastIssuedAccountId(created._id);
              setHandoverRefreshKey((k) => k + 1);
            }}
            onOpenHandoverTab={() => setTab('handover')}
          />
        </section>
      )}

      {activeTab === 'handover' && (
        <AccountHandoverTab
          isAdmin={isAdmin}
          focusAccountId={lastIssuedAccountId}
          refreshTrigger={handoverRefreshKey}
          onFeedback={(type, text) => setNotice({ type, text })}
        />
      )}

      {activeTab === 'profile-requests' && isAdmin && isModuleEnabled('students') && (
        <section className="account-parent-workspace">
          <StudentProfileChangeRequests embedded />
        </section>
      )}

      {activeTab === 'internal' && (
        <div className="account-management-single-column">
          {/* Thanh 4 chỉ số tổng quan toàn phân hiệu */}
          <section className="acc-kpi-strip" aria-label="Tổng quan tài khoản phân hiệu">
            <article className="acc-kpi-card">
              <div>
                <small>Tổng tài khoản nội bộ</small>
                <strong>{totalAccountsCount}</strong>
                <span className="acc-kpi-sub">{activeAccountsCount} tài khoản đang hoạt động</span>
              </div>
              <span className="acc-kpi-icon blue"><Icon name="shield" size={20} /></span>
            </article>

            <article className="acc-kpi-card">
              <div>
                <small>Điều hành, Kế toán & HR</small>
                <strong>{managementCount}</strong>
                <span className="acc-kpi-sub">Hiệu trưởng · Kế toán · Nhân sự</span>
              </div>
              <span className="acc-kpi-icon violet"><Icon name="chart" size={20} /></span>
            </article>

            <article className="acc-kpi-card">
              <div>
                <small>Chuyên môn & Bán trú</small>
                <strong>{teachingKitchenCount}</strong>
                <span className="acc-kpi-sub">Tổng phụ trách · Giáo viên · Bếp</span>
              </div>
              <span className="acc-kpi-icon amber"><Icon name="students" size={20} /></span>
            </article>

            <article className="acc-kpi-card">
              <div>
                <small>Nhân viên Vận hành</small>
                <strong>{opsStaffCount}</strong>
                <span className="acc-kpi-sub">Bảo vệ · Y tế · Lao công · Kỹ thuật</span>
              </div>
              <span className="acc-kpi-icon teal"><Icon name="users" size={20} /></span>
            </article>
          </section>

          {/* Gợi ý 1 chạm nếu còn hồ sơ nhân sự chưa có tài khoản đăng nhập */}
          {unlinkedCount > 0 && (
            <div className="acc-unlinked-banner">
              <div>
                <strong>Phát hiện {unlinkedCount} hồ sơ nhân sự chưa được cấp tài khoản đăng nhập</strong>
                <p>
                  Bao gồm nhân sự mới nhập hoặc vừa kéo từ máy chấm công khuôn mặt về Web. Bạn có thể bấm chọn để cấp tài khoản ngay mà không cần gõ lại thông tin.
                </p>
              </div>
              <button
                type="button"
                className="button button-primary"
                onClick={(e) => openCreateModal(e, 'link_existing')}
              >
                <Icon name="users" size={16} />
                Chọn nhân sự & Cấp tài khoản ({unlinkedCount})
              </button>
            </div>
          )}

          <section className="content-card account-list-card full-width">
            <div className="card-heading account-list-header">
              <div>
                <p className="card-kicker">PHÂN QUYỀN TÁCH BIỆT THEO CHỨC TRÁCH</p>
                <h2>Danh sách Tài khoản Nhân sự ({pagination.total})</h2>
              </div>
              <div className="account-header-actions">
                <button
                  type="button"
                  className="button button-primary account-create-btn"
                  onClick={(e) => openCreateModal(e, 'create_new')}
                >
                  <Icon name="plus" size={16} />
                  Cấp tài khoản nhân sự
                </button>
              </div>
            </div>

            {/* Thanh tìm kiếm đa năng */}
            <div style={{ padding: '14px 23px 10px', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
              <label className="search-box" style={{ flex: '1 1 280px' }}>
                <Icon name="search" size={16} />
                <input
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Tìm theo Họ tên, @username, Số điện thoại, Email hoặc Mã nhân sự..."
                />
              </label>

              {!isBranchLocked && campusOptions.length > 1 && (
                <select
                  value={campusFilter}
                  onChange={(e) => {
                    setCampusFilter(e.target.value);
                    setPage(1);
                  }}
                  style={{
                    height: 39,
                    padding: '0 12px',
                    borderRadius: 9,
                    border: '1px solid #DFD3B6',
                    background: '#FFFDF7',
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: '#334155'
                  }}
                >
                  <option value="">Tất cả phân hiệu</option>
                  {campusOptions.map((cpName) => (
                    <option key={cpName} value={cpName}>
                      {cpName}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                style={{
                  height: 39,
                  padding: '0 12px',
                  borderRadius: 9,
                  border: '1px solid #DFD3B6',
                  background: '#FFFDF7',
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: '#334155'
                }}
              >
                <option value="">Tất cả trạng thái</option>
                <option value="active">Đang hoạt động</option>
                <option value="suspended">Tạm ngưng</option>
                <option value="inactive">Đã thu hồi</option>
              </select>
            </div>

            {/* Dải Chip lọc nhanh theo từng nhóm chức năng */}
            <div className="acc-role-chips" role="tablist" aria-label="Lọc nhanh theo nhóm vai trò">
              {visibleQuickRoleFilters.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  className={`acc-role-chip ${quickFilterKey === chip.key ? 'active' : ''}`}
                  onClick={() => {
                    setQuickFilterKey(chip.key);
                    setPage(1);
                  }}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {loading ? (
              <div className="inline-loader">
                <span className="loading-orb" />
                Đang tải danh sách tài khoản...
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table account-table">
                  <thead>
                    <tr>
                      <th>Nhân sự &amp; Mã định danh</th>
                      <th>Điện thoại &amp; Email liên hệ</th>
                      <th>Chức danh &amp; Giao diện được cấp</th>
                      <th>Tài khoản đăng nhập</th>
                      <th>Hoạt động</th>
                      <th>Trạng thái</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {accounts.length ? (
                      accounts.map((account) => {
                        const avatarLetter = String(account.profile?.fullName || account.username || 'U')
                          .trim()
                          .charAt(0)
                          .toUpperCase();
                        const wsSummary = getWorkspaceSummaryForAccount(account);
                        const hasPhone = Boolean(account.profile?.phone);
                        const hasEmail = Boolean(account.profile?.email);

                        return (
                          <tr
                            key={account._id}
                            className={account._id === highlightedAccountId ? 'account-row-new' : ''}
                          >
                            <td>
                              <div className="acc-person-cell">
                                {account.faceDataUrl ? (
                                  <img
                                    src={account.faceDataUrl}
                                    alt={account.profile?.fullName || account.username}
                                    className="acc-face-thumb"
                                  />
                                ) : (
                                  <span className={`acc-avatar-fallback tone-${wsSummary.tone}`}>
                                    {avatarLetter}
                                  </span>
                                )}
                                <div>
                                  <div className="account-name-cell">
                                    <strong>{account.profile?.fullName || account.username}</strong>
                                    {account._id === highlightedAccountId && (
                                      <span className="account-new-pill">Vừa cấp</span>
                                    )}
                                  </div>
                                  <div className="acc-meta-line">
                                    {account.role === 'admin' ? (
                                      <span className="acc-emp-code">Quản trị hệ thống</span>
                                    ) : account.employeeId ? (
                                      <span className="acc-emp-code">Mã NV: {account.employeeId}</span>
                                    ) : (
                                      <span className="account-unlinked">Chưa gắn mã NV</span>
                                    )}
                                    {account.campus && <span>· {account.campus}</span>}
                                    {account.departmentName && <span>· {account.departmentName}</span>}
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td>
                              <div className="acc-contact-stack">
                                {hasPhone ? (
                                  <span className="acc-contact-item">{account.profile.phone}</span>
                                ) : (
                                  <span className="acc-contact-missing">Chưa có SĐT</span>
                                )}
                                {hasEmail ? (
                                  <span className="acc-contact-sub">{account.profile.email}</span>
                                ) : (
                                  <span className="acc-contact-missing">Chưa cập nhật Email</span>
                                )}
                              </div>
                            </td>

                            <td>
                              <span className={`acc-position-pill tone-${wsSummary.tone}`}>
                                {wsSummary.badgeLabel}
                              </span>
                              <span className="acc-workspace-caption">{wsSummary.workspaceLabel}</span>
                            </td>

                            <td style={{ whiteSpace: 'nowrap' }}>
                              <button
                                type="button"
                                className="acc-username-btn"
                                title="Bấm để sao chép tên đăng nhập"
                                onClick={() => copyUsername(account.username, account._id)}
                              >
                                @{account.username}
                                <Icon name={copiedUsernameId === account._id ? 'check' : 'copy'} size={12} />
                              </button>
                            </td>

                            <td style={{ whiteSpace: 'nowrap', fontSize: 12, color: '#64748b' }}>
                              {account.lastLogin
                                ? new Date(account.lastLogin).toLocaleString('vi-VN', {
                                  day: '2-digit',
                                  month: '2-digit',
                                  hour: '2-digit',
                                  minute: '2-digit'
                                })
                                : 'Chưa đăng nhập'}
                            </td>

                            <td>
                              <AccountStatusBadge status={account.status} info={account.accessStatusInfo} />
                            </td>

                            <td>
                              {(() => {
                                const isTargetBranchAdmin = account.role === 'admin' && isBranchLockedUser(account);
                                const isTargetProtected =
                                  String(account._id) === String(currentUserId) ||
                                  (account.role === 'admin' && !(isHqAdmin && isTargetBranchAdmin)) ||
                                  (isBranchLocked && account.role === 'principal' && getEffectivePosition(account) === 'principal') ||
                                  (currentRole === 'principal' && account.role === 'principal') ||
                                  (currentRole === 'hr' &&
                                    account.role === 'principal' &&
                                    getEffectivePosition(account) !== 'vice_principal');
                                return (
                                  <div className="account-row-actions">
                                    <button
                                      type="button"
                                      className="button button-secondary"
                                      onClick={(e) => openEditModal(account, e)}
                                      disabled={saving || accessSubmitting || isTargetProtected}
                                    >
                                      Sửa / Bổ nhiệm
                                    </button>
                                    {account.status === 'active' && (
                                      <>
                                        <button
                                          type="button"
                                          className="button button-secondary"
                                          onClick={() => openAccessModal(account, 'suspend')}
                                          disabled={saving || accessSubmitting || isTargetProtected}
                                        >
                                          Tạm ngưng
                                        </button>
                                        <button
                                          type="button"
                                          className="button button-danger"
                                          onClick={() => openAccessModal(account, 'revoke')}
                                          disabled={saving || accessSubmitting || isTargetProtected}
                                        >
                                          Thu hồi
                                        </button>
                                      </>
                                    )}
                                    {account.status === 'suspended' && (
                                      <>
                                        <button
                                          type="button"
                                          className="button button-primary"
                                          onClick={() => openAccessModal(account, 'resume')}
                                          disabled={saving || accessSubmitting || isTargetProtected}
                                        >
                                          Mở lại
                                        </button>
                                        <button
                                          type="button"
                                          className="button button-danger"
                                          onClick={() => openAccessModal(account, 'revoke')}
                                          disabled={saving || accessSubmitting || isTargetProtected}
                                        >
                                          Thu hồi
                                        </button>
                                      </>
                                    )}
                                    {account.status === 'inactive' && (
                                      <button
                                        type="button"
                                        className="button button-primary"
                                        onClick={() => openAccessModal(account, 'restore')}
                                        disabled={saving || accessSubmitting || isTargetProtected}
                                      >
                                        Khôi phục
                                      </button>
                                    )}
                                  </div>
                                );
                              })()}
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan="7" className="history-empty" style={{ textAlign: 'center', padding: '32px 16px' }}>
                          Không tìm thấy tài khoản nhân sự nào khớp với bộ lọc hiện tại.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {pagination.totalPages > 1 && (
              <div className="account-pagination">
                <span>
                  Hiển thị {(pagination.page - 1) * pagination.limit + 1}–
                  {Math.min(pagination.page * pagination.limit, pagination.total)} / {pagination.total} tài khoản
                </span>
                <div>
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={page <= 1 || loading}
                    onClick={() => setPage((current) => current - 1)}
                  >
                    ← Trang trước
                  </button>
                  <strong>
                    Trang {pagination.page}/{pagination.totalPages}
                  </strong>
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={page >= pagination.totalPages || loading}
                    onClick={() => setPage((current) => current + 1)}
                  >
                    Trang sau →
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* MODAL CẤP PHÁT / CHỈNH SỬA TÀI KHOẢN NHÂN SỰ MỚI (Bấm ra ngoài KHÔNG tắt) */}
      {showModal &&
        createPortal(
          <div className="modal-backdrop account-modal-backdrop" role="presentation">
            <section
              className="content-card account-modal-card acc-modal-wide"
              ref={modalRef}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="account-modal-title"
              tabIndex={-1}
            >
              <div className="card-heading account-modal-header">
                <div>
                  <p className="card-kicker">
                    {editingAccount ? 'CẬP NHẬT PHÂN QUYỀN & THÔNG TIN LIÊN HỆ' : 'CẤP PHÁT TÀI KHOẢN THEO CHỨC TRÁCH'}
                  </p>
                  <h2 id="account-modal-title">
                    {editingAccount
                      ? `Chỉnh sửa tài khoản @${editingAccount.username}`
                      : 'Cấp tài khoản nhân sự & Gán giao diện vai trò'}
                  </h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  onClick={closeModal}
                  disabled={saving}
                  aria-label="Đóng"
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              {modalError && (
                <div className="form-error account-modal-error">
                  <Icon name="shield" size={16} />
                  <span>{modalError}</span>
                </div>
              )}

              <form className="student-form account-modal-form" autoComplete="off" onSubmit={submit}>
                {/* KHU 1: CHỌN NGUỒN HỒ SƠ NHÂN SỰ (Tạo mới vs Gắn nhân sự sẵn có — không lộ tiền lương) */}
                {!editingAccount && unlinkedEmployees.length > 0 && (
                  <div>
                    <div className="acc-source-Segment" role="tablist">
                      <button
                        type="button"
                        className={`acc-source-tab ${form.sourceMode === 'create_new' ? 'active' : ''}`}
                        onClick={() =>
                          setForm((curr) => ({
                            ...curr,
                            sourceMode: 'create_new',
                            existingEmployeeId: '',
                            employeeCode: ''
                          }))
                        }
                      >
                        <Icon name="plus" size={15} />
                        Tạo mới nhân sự &amp; tài khoản
                      </button>
                      <button
                        type="button"
                        className={`acc-source-tab ${form.sourceMode === 'link_existing' ? 'active' : ''}`}
                        onClick={() =>
                          setForm((curr) => ({
                            ...curr,
                            sourceMode: 'link_existing'
                          }))
                        }
                      >
                        <Icon name="users" size={15} />
                        Chọn nhân sự sẵn có chưa cấp TK ({unlinkedEmployees.length})
                      </button>
                    </div>

                    {form.sourceMode === 'link_existing' && (
                      <div className="acc-candidate-picker">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 12.5, color: '#1e293b' }}>
                            Chọn nhân viên để tự động điền Họ tên, Mã NV &amp; Chức danh (giữ nguyên hợp đồng nhân sự):
                          </strong>
                          <input
                            type="search"
                            value={candidateSearch}
                            onChange={(e) => setCandidateSearch(e.target.value)}
                            placeholder="Tìm nhanh theo tên, mã NV, SĐT..."
                            style={{
                              width: 240,
                              height: 34,
                              padding: '0 10px',
                              borderRadius: 8,
                              border: '1px solid #DFD3B6',
                              fontSize: 12.5,
                              background: '#FFFDF7'
                            }}
                          />
                        </div>

                        <div className="acc-candidate-grid">
                          {filteredCandidates.length ? (
                            filteredCandidates.map((emp) => {
                              const isSelected = String(form.existingEmployeeId) === String(emp._id);
                              return (
                                <button
                                  key={emp._id}
                                  type="button"
                                  className={`acc-candidate-card ${isSelected ? 'selected' : ''}`}
                                  onClick={() => handleSelectExistingEmployee(emp)}
                                >
                                  {emp.faceDataUrl ? (
                                    <img src={emp.faceDataUrl} alt={emp.fullName} className="acc-face-thumb" style={{ width: 36, height: 36 }} />
                                  ) : (
                                    <span className="acc-avatar-fallback tone-blue" style={{ width: 36, height: 36, fontSize: 13 }}>
                                      {(emp.fullName || 'N').charAt(0).toUpperCase()}
                                    </span>
                                  )}
                                  <div style={{ minWidth: 0 }}>
                                    <strong>{emp.fullName}</strong>
                                    <small>
                                      Mã: {emp.employeeCode} · {POSITION_LABELS[emp.position] || 'Nhân sự'}
                                    </small>
                                    {emp.phone && <small>{emp.phone}</small>}
                                  </div>
                                </button>
                              );
                            })
                          ) : (
                            <p style={{ margin: '8px 0', fontSize: 12.5, color: '#64748b' }}>
                              Không tìm thấy nhân sự khớp từ khóa.
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* KHU 2: CHỌN NHÓM VAI TRÒ & CHỨC DANH THỰC TẾ + XEM TRƯỚC GIAO DIỆN */}
                <div>
                  <div className="acc-section-label">
                    <span>1. Chọn Vai trò &amp; Chức trách thực tế trong trường *</span>
                    <span style={{ fontWeight: 600, textTransform: 'none', color: '#237B3D' }}>
                      Đang gán: {selectedPositionMeta.label}
                    </span>
                  </div>

                  <div className="acc-role-selector-layout">
                    <div>
                      <div className="acc-role-cards-grid">
                        {availableRoleGroups.map((group) => {
                          const isSelected = form.groupKey === group.groupKey;
                          return (
                            <button
                              key={group.groupKey}
                              type="button"
                              className={`acc-role-card ${isSelected ? 'selected' : ''}`}
                              onClick={() => handleSelectRoleGroup(group)}
                            >
                              <span className="acc-role-card-icon">
                                <Icon name={group.icon} size={16} />
                              </span>
                              <div>
                                <strong>{group.title}</strong>
                                <small>{group.shortDesc}</small>
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {/* Chọn Chức danh cụ thể bên trong nhóm vai trò */}
                      {selectedGroupMeta && (
                        <div className="acc-subposition-box">
                          <span style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>
                            Chọn vị trí công việc cụ thể của nhân sự (quyết định giao diện hiển thị):
                          </span>
                          <div className="acc-subposition-pills">
                            {selectedGroupMeta.positions.map((pos) => (
                              <button
                                key={pos.value}
                                type="button"
                                className={`acc-subposition-pill ${form.position === pos.value ? 'active' : ''}`}
                                onClick={() => handleSelectPosition(pos.value)}
                              >
                                {pos.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Khung xem trước trực quan không gian giao diện của tài khoản */}
                    {selectedGroupMeta && (
                      <aside className="acc-role-preview-panel" aria-label="Xem trước quyền hạn tài khoản">
                        <div>
                          <span className="card-kicker" style={{ color: '#1B6B32', margin: 0 }}>
                            GIAO DIỆN SẼ HIỂN THỊ CHO TÀI KHOẢN NÀY
                          </span>
                          <h4>{selectedPositionMeta.label}</h4>
                          <p className="acc-role-preview-duty">{selectedPositionMeta.duty}</p>
                          <ul className="acc-preview-list">
                            {(selectedPositionMeta.allowedModules || selectedGroupMeta.allowedModules).map((mod) => (
                              <li key={mod}>{mod}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="acc-preview-isolation">
                          <strong>Cách ly bảo mật:</strong> {selectedPositionMeta.isolatedNote || selectedGroupMeta.isolatedNote}
                        </div>
                      </aside>
                    )}
                  </div>

                  {editingAccount && editingAccount.role === 'teacher' && form.role !== 'teacher' && (
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        marginTop: 12,
                        padding: '11px 14px',
                        borderRadius: 11,
                        border: '1px solid #BCE784',
                        background: '#F2FCE2',
                        fontSize: 12.5,
                        fontWeight: 600,
                        color: '#165B2B',
                        cursor: 'pointer'
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(form.releaseClassroomAssignments)}
                        onChange={(e) =>
                          setForm((c) => ({ ...c, releaseClassroomAssignments: e.target.checked }))
                        }
                      />
                      <span>
                        Tự động gỡ phân công đứng lớp hiện tại (nếu có) để bàn giao và thăng chức / chuyển sang bộ phận mới ({selectedPositionMeta.label}).
                      </span>
                    </label>
                  )}
                </div>

                {/* KHU 3: THÔNG TIN NHÂN SỰ & LIÊN HỆ CẦN THIẾT */}
                <div>
                  <div className="acc-section-label">
                    <span>2. Thông tin Hồ sơ &amp; Liên hệ cần thiết</span>
                  </div>
                  <div className="acc-fields-grid-3">
                    <label>
                      Họ và tên nhân sự *
                      <input
                        autoComplete="off"
                        value={form.fullName}
                        onChange={(e) => handleFullNameChange(e.target.value)}
                        placeholder="Ví dụ: Ngô Thị Phương Thảo"
                        required
                      />
                    </label>

                    <label>
                      Số điện thoại liên hệ {!editingAccount ? '*' : ''}
                      <input
                        type="tel"
                        autoComplete="off"
                        value={form.phone}
                        onChange={(e) => setForm((c) => ({ ...c, phone: e.target.value }))}
                        placeholder="Ví dụ: 0912 345 678"
                        required={!editingAccount}
                      />
                    </label>

                    <label>
                      Email đăng nhập &amp; liên hệ
                      <input
                        ref={emailInputRef}
                        type="email"
                        autoComplete="off"
                        className={
                          form.email.trim() && availability.email.checked
                            ? availability.email.available
                              ? 'acc-input-valid'
                              : 'acc-input-conflict'
                            : ''
                        }
                        value={form.email}
                        onChange={(e) => {
                          setForm((c) => ({ ...c, email: e.target.value }));
                          if (modalError) setModalError('');
                        }}
                        placeholder="Ví dụ: phuongthao@truong.edu.vn"
                      />
                      {form.email.trim() && (
                        availability.checking ? (
                          <span className="acc-field-status checking">Đang kiểm tra Email trên hệ thống...</span>
                        ) : availability.email.checked ? (
                          <span className={`acc-field-status ${availability.email.available ? 'ok' : 'error'}`}>
                            <Icon name={availability.email.available ? 'check' : 'alertCircle'} size={14} />
                            <span>{availability.email.message}</span>
                          </span>
                        ) : null
                      )}
                    </label>
                  </div>

                  <div className="acc-fields-grid-3" style={{ marginTop: 12 }}>
                    <label>
                      Mã nhân sự / Mã máy chấm công
                      <input
                        ref={employeeCodeInputRef}
                        autoComplete="off"
                        maxLength={40}
                        className={
                          form.employeeCode.trim() && availability.employeeCode.checked
                            ? availability.employeeCode.available
                              ? 'acc-input-valid'
                              : 'acc-input-conflict'
                            : ''
                        }
                        value={form.employeeCode}
                        onChange={(e) => {
                          setForm((c) => ({ ...c, employeeCode: e.target.value.toUpperCase() }));
                          if (modalError) setModalError('');
                        }}
                        placeholder="Để trống tự cấp (VD: GV012)"
                        disabled={Boolean(editingAccount || (form.sourceMode === 'link_existing' && form.existingEmployeeId))}
                      />
                      {!editingAccount && form.sourceMode === 'create_new' && form.employeeCode.trim() && (
                        availability.checking ? (
                          <span className="acc-field-status checking">Đang kiểm tra mã trong trường...</span>
                        ) : availability.employeeCode.checked ? (
                          <span className={`acc-field-status ${availability.employeeCode.available ? 'ok' : 'error'}`}>
                            <Icon name={availability.employeeCode.available ? 'check' : 'alertCircle'} size={14} />
                            <span>
                              {availability.employeeCode.message}
                              {!availability.employeeCode.available && availability.employeeCode.validFormat
                                ? ' Nếu đúng người này, hãy chọn liên kết hồ sơ nhân sự có sẵn.'
                                : ''}
                            </span>
                          </span>
                        ) : null
                      )}
                    </label>

                    <label>
                      Tổ / Bộ phận phụ trách
                      <select
                        value={form.departmentCode}
                        onChange={(e) => setForm((c) => ({ ...c, departmentCode: e.target.value }))}
                      >
                        {DEPARTMENT_OPTIONS.map((dept) => (
                          <option key={dept.value} value={dept.value}>
                            {dept.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label>
                      Phân hiệu / Cơ sở làm việc
                      <select
                        value={form.campus || campusOptions[0] || 'Cơ sở chính'}
                        disabled={isBranchLocked}
                        onChange={(e) => setForm((c) => ({ ...c, campus: e.target.value }))}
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
                  </div>
                </div>

                {/* KHU 4: THÔNG TIN ĐĂNG NHẬP & BẢO MẬT */}
                <div>
                  <div className="acc-section-label">
                    <span>3. Tài khoản đăng nhập &amp; Mật khẩu bàn giao</span>
                  </div>
                  <div className="acc-fields-grid-2">
                    <label>
                      Tên đăng nhập (@username) *
                      <div className="acc-inline-input-btn">
                        <input
                          ref={usernameInputRef}
                          autoComplete="off"
                          className={
                            form.username.trim() && availability.username.checked
                              ? availability.username.available
                                ? 'acc-input-valid'
                                : 'acc-input-conflict'
                              : ''
                          }
                          value={form.username}
                          onChange={(e) => {
                            setForm((c) => ({
                              ...c,
                              username: e.target.value,
                              usernameManuallyEdited: true
                            }));
                            if (modalError) setModalError('');
                          }}
                          placeholder="Ví dụ: gv.phuongthao"
                          minLength="3"
                          maxLength="50"
                          required
                        />
                        {!editingAccount && (
                          <button
                            type="button"
                            className="password-field-btn"
                            onClick={() =>
                              setForm((c) => ({
                                ...c,
                                username: suggestUsernameFromFullName(c.fullName, c.position),
                                usernameManuallyEdited: false
                              }))
                            }
                            title="Gợi ý tự động theo họ tên & chức danh"
                          >
                            Gợi ý mã
                          </button>
                        )}
                      </div>
                      {form.username.trim() && (
                        availability.checking ? (
                          <span className="acc-field-status checking">Đang kiểm tra tên tài khoản...</span>
                        ) : availability.username.checked ? (
                          <span className={`acc-field-status ${availability.username.available ? 'ok' : 'error'}`}>
                            <Icon name={availability.username.available ? 'check' : 'alertCircle'} size={14} />
                            <span>{availability.username.message}</span>
                          </span>
                        ) : null
                      )}
                    </label>

                    {editingAccount ? (
                      <label>
                        Trạng thái hoạt động của tài khoản
                        <select
                          value={form.status}
                          onChange={(e) => setForm((c) => ({ ...c, status: e.target.value }))}
                        >
                          {Object.entries(statusOptions).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <div
                        style={{
                          padding: '10px 14px',
                          borderRadius: 11,
                          background: '#FAF3DF',
                          border: '1px solid #DFD3B6',
                          fontSize: 12.5,
                          color: '#334155',
                          alignSelf: 'start',
                          lineHeight: 1.5
                        }}
                      >
                        Nhân sự có thể đăng nhập bằng <strong>@{form.username.trim().replace(/^@+/, '') || 'username'}</strong>
                        {form.email.trim() ? <> hoặc Email <strong>{form.email.trim().toLowerCase()}</strong></> : <> hoặc <strong>Email cá nhân</strong></>}; hệ thống tự mở đúng màn hình <strong>{selectedPositionMeta.label}</strong>.
                      </div>
                    )}
                  </div>

                  <label className="form-wide" style={{ marginTop: 12, display: 'block' }}>
                    {editingAccount
                      ? 'Đặt lại mật khẩu mới (để trống nếu giữ nguyên mật khẩu hiện tại)'
                      : 'Mật khẩu khởi tạo bàn giao (tối thiểu 8 ký tự) *'}
                    <div className="password-field-group">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={form.password}
                        onChange={(e) => setForm((c) => ({ ...c, password: e.target.value }))}
                        minLength={editingAccount && !form.password ? 0 : 8}
                        maxLength="72"
                        placeholder={
                          editingAccount
                            ? 'Để trống nếu không đổi mật khẩu'
                            : 'Nhập tối thiểu 8 ký tự hoặc bấm Tạo mật khẩu mạnh'
                        }
                        required={!editingAccount}
                      />
                      <button
                        type="button"
                        className="password-field-btn"
                        onClick={() => setShowPassword((v) => !v)}
                      >
                        <Icon name={showPassword ? 'eyeOff' : 'eye'} size={15} />
                        {showPassword ? 'Ẩn' : 'Hiện'}
                      </button>
                      <button
                        type="button"
                        className="password-field-btn"
                        onClick={generateQuickPassword}
                      >
                        Tạo mật khẩu mạnh
                      </button>
                    </div>
                    {(form.password || !editingAccount) && (
                      <div className="acc-pwd-meter" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <span className={`acc-pwd-bars ${pwdStrength.level}`}>
                            <i />
                            <i />
                            <i />
                          </span>
                          <span style={{ color: pwdStrength.level === 'weak' ? '#dc2626' : '#475569' }}>
                            {pwdStrength.text}
                          </span>
                        </span>
                        <span style={{ fontSize: 12, color: '#166534', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Icon name="shield" size={13} />
                          Mã hóa băm một chiều bcrypt (12 vòng)
                        </span>
                      </div>
                    )}
                  </label>
                </div>

                <div className="form-actions account-modal-actions">
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={closeModal}
                    disabled={saving}
                  >
                    Hủy bỏ
                  </button>
                  <button
                    type="submit"
                    className="button button-primary"
                    disabled={saving}
                  >
                    <Icon name="check" size={16} />
                    {saving
                      ? 'Đang xử lý...'
                      : editingAccount
                        ? 'Lưu cập nhật tài khoản'
                        : `Cấp tài khoản ${selectedPositionMeta.label}`}
                  </button>
                </div>
              </form>
            </section>
          </div>,
          document.body
        )}
      <AccountAccessModal
        request={accessModalReq}
        submitting={accessSubmitting}
        onClose={() => !accessSubmitting && setAccessModalReq(null)}
        onConfirm={handleConfirmAccessAction}
      />
    </AppShell>
  );
}
