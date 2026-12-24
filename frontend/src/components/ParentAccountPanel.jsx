/**
 * Màn hình Quản lý Tài khoản Phụ huynh & Liên kết Đa Học sinh (không cần bước phê duyệt thủ công):
 * - Tích hợp khối "Tự động tạo & Đồng bộ Tài khoản Phụ huynh từ danh sách Học sinh":
 *   ưu tiên Phụ huynh 1 làm chính, lấy Số điện thoại (hoặc Email nếu không có SĐT) làm Tên đăng nhập,
 *   mật khẩu mặc định ban đầu `12345678`.
 * - Hỗ trợ đầy đủ mô hình 1 Phụ huynh – Nhiều Học sinh (anh/chị/em ruột học cùng trường gộp chung vào 1 tài khoản).
 */
import { confirmAction } from '../utils/confirmDialog';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import AppShell from './AppShell';
import AccountStatusBadge from './AccountStatusBadge';
import Icon from './Icon';
import StudentPagination from './StudentPagination';
import api from '../api/axiosConfig';
import {
  autoSyncParentAccounts,
  createParentAccount,
  getParentAccounts,
  linkParentStudents,
  previewAutoSyncParentAccounts,
  reissueAccountHandoverPassword,
  updateParentStatus
} from '../api/systemUsers';

const STATUS_LABEL = {
  active: 'Đang hoạt động',
  inactive: 'Đã thu hồi / Ngừng kích hoạt',
  suspended: 'Tạm khóa'
};

const generateRandomParentTempPassword = () => {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$?';
  const all = upper + lower + digits + symbols;
  const pick = (pool) => pool[Math.floor(Math.random() * pool.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < 12) chars.push(pick(all));
  return chars.sort(() => Math.random() - 0.5).join('');
};

const createEmptyParentForm = () => ({
  fullName: '',
  phone: '',
  email: '',
  username: '',
  usernameManuallyEdited: false,
  password: generateRandomParentTempPassword(),
  registrationNote: '',
  selectedStudentIds: []
});

const normalizePhonePreview = (raw) => {
  if (!raw) return '';
  let cleaned = String(raw).replace(/[.\s()-]/g, '').trim();
  if (cleaned.startsWith('+84')) cleaned = `0${cleaned.slice(3)}`;
  else if (cleaned.startsWith('84') && cleaned.length >= 11) cleaned = `0${cleaned.slice(2)}`;
  else if (/^[35789]\d{8}$/.test(cleaned)) cleaned = `0${cleaned}`;
  return /^0\d{9,10}$/.test(cleaned) ? cleaned : '';
};

export default function ParentAccountManagement({
  embedded = false,
  onAccountIssued,
  onOpenHandoverTab
}) {
  const [parents, setParents] = useState([]);
  const [syncSummary, setSyncSummary] = useState(null);
  const [classrooms, setClassrooms] = useState([]);
  const [syncClassroomId, setSyncClassroomId] = useState('');
  const [previewingSync, setPreviewingSync] = useState(false);
  const [syncPreviewData, setSyncPreviewData] = useState(null);
  const [syncModalError, setSyncModalError] = useState('');
  const [syncingAuto, setSyncingAuto] = useState(false);

  const [parentSearch, setParentSearch] = useState('');
  const [parentQuickFilter, setParentQuickFilter] = useState('all'); // 'all' | 'multi' | 'unlinked'

  const [selectedClassFilter, setSelectedClassFilter] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [students, setStudents] = useState([]);
  const [knownStudentsById, setKnownStudentsById] = useState({});
  const [studentPage, setStudentPage] = useState(1);

  const [selectedId, setSelectedId] = useState('');
  const [studentIds, setStudentIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const studentRequestRef = useRef(0);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [createForm, setCreateForm] = useState(() => createEmptyParentForm());
  const [createStudentSearch, setCreateStudentSearch] = useState('');
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  const selectedParent = useMemo(
    () => parents.find((parent) => parent._id === selectedId) || null,
    [parents, selectedId]
  );

  const multiChildCount = useMemo(
    () => parents.filter((p) => (p.studentIds?.length || 0) >= 2).length,
    [parents]
  );

  const unlinkedParentCount = useMemo(
    () => parents.filter((p) => (p.studentIds?.length || 0) === 0).length,
    [parents]
  );

  const filteredParents = useMemo(() => {
    const q = parentSearch.trim().toLowerCase();
    return parents.filter((parent) => {
      const childCount = parent.studentIds?.length || 0;
      if (parentQuickFilter === 'multi' && childCount < 2) return false;
      if (parentQuickFilter === 'unlinked' && childCount > 0) return false;

      if (!q) return true;
      const matchSelf =
        (parent.profile?.fullName || '').toLowerCase().includes(q) ||
        (parent.username || '').toLowerCase().includes(q) ||
        (parent.profile?.phone || '').toLowerCase().includes(q) ||
        (parent.profile?.email || '').toLowerCase().includes(q);
      if (matchSelf) return true;

      return (parent.linkedStudents || []).some(
        (stu) =>
          (stu.fullName || '').toLowerCase().includes(q) ||
          (stu.studentCode || '').toLowerCase().includes(q) ||
          (stu.className || '').toLowerCase().includes(q)
      );
    });
  }, [parents, parentSearch, parentQuickFilter]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        (s.fullName || '').toLowerCase().includes(q) ||
        (s.studentCode || '').toLowerCase().includes(q) ||
        (s.className || '').toLowerCase().includes(q)
    );
  }, [students, studentSearch]);

  const currentStudentPage = Math.min(studentPage, Math.max(1, Math.ceil(filteredStudents.length / 10)));

  // Danh sách chi tiết các bé đang được gắn với tài khoản phụ huynh đang chọn (kể cả khi các bé học khác lớp)
  const resolvedSelectedChildren = useMemo(() => {
    const parentLinkedMap = new Map(
      (selectedParent?.linkedStudents || []).map((s) => [String(s._id), s])
    );
    return studentIds.map((sid) => {
      const key = String(sid);
      return (
        parentLinkedMap.get(key) ||
        knownStudentsById[key] || {
          _id: key,
          fullName: 'Học sinh đã liên kết',
          studentCode: '',
          className: ''
        }
      );
    });
  }, [selectedParent, studentIds, knownStudentsById]);

  const createModalFilteredStudents = useMemo(() => {
    const q = createStudentSearch.trim().toLowerCase();
    const list = Object.values(knownStudentsById);
    if (!q) return list.slice(0, 30);
    return list
      .filter(
        (s) =>
          (s.fullName || '').toLowerCase().includes(q) ||
          (s.studentCode || '').toLowerCase().includes(q) ||
          (s.className || '').toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [knownStudentsById, createStudentSearch]);

  const loadClassrooms = useCallback(async () => {
    try {
      const res = await api.get('/classrooms');
      setClassrooms(res.data?.data || res.data || []);
    } catch {
      setClassrooms([]);
    }
  }, []);

  const loadEligibleStudents = useCallback(async (classroomId = '') => {
    const requestId = ++studentRequestRef.current;
    setStudentsLoading(true);
    try {
      const baseParams = { status: 'enrolled', limit: 100, page: 1, sortBy: 'fullName', sortOrder: 'asc' };
      if (classroomId) baseParams.classroomId = classroomId;
      const firstResponse = await api.get('/students', { params: baseParams });
      let allItems = firstResponse.data?.data || [];
      const totalPages = Math.min(Number(firstResponse.data?.pagination?.totalPages) || 1, 5);

      if (totalPages > 1) {
        const extraPromises = [];
        for (let p = 2; p <= totalPages; p += 1) {
          extraPromises.push(api.get('/students', { params: { ...baseParams, page: p } }));
        }
        const extraResponses = await Promise.all(extraPromises);
        for (const extraRes of extraResponses) {
          if (Array.isArray(extraRes.data?.data)) {
            allItems = allItems.concat(extraRes.data.data);
          }
        }
      }

      if (studentRequestRef.current === requestId) {
        setStudents(allItems);
        setKnownStudentsById((prev) => {
          const next = { ...prev };
          for (const item of allItems) {
            if (item?._id) next[String(item._id)] = item;
          }
          return next;
        });
      }
    } catch (error) {
      if (studentRequestRef.current === requestId) {
        setStudents([]);
        setNotice({
          type: 'error',
          text: error.response?.data?.message || 'Không thể tải danh sách học sinh đang theo học.'
        });
      }
    } finally {
      if (studentRequestRef.current === requestId) {
        setStudentsLoading(false);
      }
    }
  }, []);

  const load = useCallback(
    async (preferredId = '') => {
      try {
        const parentResponse = await getParentAccounts({ includeSyncSummary: '1' });
        const accountList = parentResponse.data?.data || [];
        setParents(accountList);
        if (parentResponse.data?.syncSummary) {
          setSyncSummary(parentResponse.data.syncSummary);
        }

        // Bổ sung các học sinh đã gắn từ API phụ huynh vào bộ nhớ đệm hiển thị đa lớp
        setKnownStudentsById((prev) => {
          const next = { ...prev };
          for (const acc of accountList) {
            for (const stu of acc.linkedStudents || []) {
              if (stu?._id) next[String(stu._id)] = stu;
            }
          }
          return next;
        });

        const nextSelectedId =
          (preferredId && accountList.some((p) => p._id === preferredId) ? preferredId : '') ||
          accountList[0]?._id ||
          '';
        const nextSelectedParent = accountList.find((parent) => parent._id === nextSelectedId);
        setSelectedId(nextSelectedId);
        setStudentIds(nextSelectedParent?.studentIds || []);
        setSelectedClassFilter('');
        await loadEligibleStudents('');
      } catch (error) {
        setNotice({
          type: 'error',
          text: error.response?.data?.message || 'Không thể tải danh sách tài khoản phụ huynh.'
        });
      } finally {
        setLoading(false);
      }
    },
    [loadEligibleStudents]
  );

  useEffect(() => {
    const initialLoad = window.setTimeout(() => {
      void loadClassrooms();
      void load();
    }, 0);
    return () => window.clearTimeout(initialLoad);
  }, [load, loadClassrooms]);

  useEffect(() => {
    if (!showCreateModal && !syncPreviewData) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleEsc = (e) => {
      if (e.key !== 'Escape') return;
      if (syncPreviewData && !syncingAuto) {
        setSyncModalError('');
        setSyncPreviewData(null);
      } else if (showCreateModal && !creating) {
        setShowCreateModal(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleEsc);
    };
  }, [showCreateModal, creating, syncPreviewData, syncingAuto]);

  const handleOpenSyncPreview = async () => {
    if (previewingSync || syncingAuto) return;
    setPreviewingSync(true);
    setSyncModalError('');
    setNotice(null);
    try {
      const res = await previewAutoSyncParentAccounts(syncClassroomId);
      setSyncPreviewData(res.data?.data || {});
    } catch (error) {
      setNotice({
        type: 'error',
        text: error.response?.data?.message || 'Không thể tải thông tin xem trước đồng bộ tài khoản phụ huynh.'
      });
    } finally {
      setPreviewingSync(false);
    }
  };

  const handleConfirmAutoSync = async () => {
    if (syncingAuto) return;
    setSyncingAuto(true);
    setSyncModalError('');
    setNotice(null);
    try {
      const res = await autoSyncParentAccounts(syncClassroomId);
      const result = res.data?.data || {};
      setSyncModalError('');
      setSyncPreviewData(null);
      if (typeof onAccountIssued === 'function') {
        onAccountIssued(null);
      }
      await load(selectedId);
      setNotice({
        type: 'success',
        text: res.data?.message || 'Đã hoàn tất tự động tạo và gộp tài khoản Phụ huynh.',
        showHandoverCta: Boolean(onOpenHandoverTab && (result.createdCount > 0 || result.linkedCount > 0))
      });
    } catch (error) {
      const errMsg = error.response?.data?.message || 'Không thể tự động tạo tài khoản phụ huynh.';
      setSyncModalError(errMsg);
      setNotice({
        type: 'error',
        text: errMsg
      });
    } finally {
      setSyncingAuto(false);
    }
  };

  const toggleStudent = (id) => {
    const strId = String(id);
    setStudentIds((current) =>
      current.includes(strId) ? current.filter((value) => value !== strId) : [...current, strId]
    );
  };

  const selectParent = (parent) => {
    setStudentPage(1);
    setStudentSearch('');
    setSelectedId(parent._id);
    setStudentIds(parent.studentIds || []);
  };

  const handleClassFilterChange = async (classId) => {
    setSelectedClassFilter(classId);
    setStudentPage(1);
    await loadEligibleStudents(classId);
  };

  const saveLinks = async () => {
    if (!selectedParent || saving) return;
    if (
      studentIds.length === 0 &&
      (selectedParent.parentInfo?.studentIds?.length || selectedParent.students?.length) &&
      !(await confirmAction(
        `Xác nhận gỡ toàn bộ học sinh khỏi tài khoản phụ huynh "@${selectedParent.username}"?\nSau khi gỡ, phụ huynh này sẽ không còn xem được hồ sơ trẻ trên Cổng Phụ huynh.`
      ))
    ) {
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const res = await linkParentStudents(
        selectedParent._id,
        studentIds,
        'Nhà trường cập nhật danh sách học sinh liên kết với tài khoản phụ huynh'
      );
      await load(selectedParent._id);
      setNotice({
        type: 'success',
        text: res.data?.message || 'Đã lưu danh sách học sinh liên kết cho phụ huynh.'
      });
    } catch (error) {
      setNotice({
        type: 'error',
        text: error.response?.data?.message || 'Không thể lưu liên kết học sinh.'
      });
    } finally {
      setSaving(false);
    }
  };

  const reactivateParentAccount = async () => {
    if (saving || !selectedParent) return;
    if (
      !(await confirmAction(
        `Kích hoạt lại tài khoản phụ huynh "@${selectedParent.username}" (${selectedParent.profile?.fullName || selectedParent.username}) để phụ huynh có thể đăng nhập lại Cổng Phụ huynh?`
      ))
    ) {
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const response = await updateParentStatus(
        selectedParent._id,
        'active',
        'Kích hoạt lại tài khoản phụ huynh'
      );
      await load(selectedParent._id);
      setNotice({
        type: 'success',
        text: response.data?.message || `Đã kích hoạt lại tài khoản phụ huynh @${selectedParent.username}.`
      });
    } catch (error) {
      setNotice({
        type: 'error',
        text: error.response?.data?.message || 'Không thể kích hoạt lại tài khoản phụ huynh.'
      });
    } finally {
      setSaving(false);
    }
  };

  const toggleSuspendStatus = async () => {
    if (saving) return;
    if (!selectedParent) return;
    const nextStatus = selectedParent.status === 'suspended' ? 'active' : 'suspended';
    if (
      nextStatus === 'suspended' &&
      !(await confirmAction(`Tạm khóa đăng nhập của phụ huynh @${selectedParent.username}?`))
    ) {
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const response = await updateParentStatus(
        selectedParent._id,
        nextStatus,
        nextStatus === 'suspended' ? 'Tạm khóa tài khoản phụ huynh' : 'Mở lại tài khoản phụ huynh'
      );
      await load(selectedParent._id);
      setNotice({
        type: 'success',
        text: response.data?.message || 'Đã cập nhật trạng thái tài khoản phụ huynh.'
      });
    } catch (error) {
      setNotice({
        type: 'error',
        text: error.response?.data?.message || 'Không thể cập nhật trạng thái tài khoản.'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaultPassword = async () => {
    if (saving) return;
    if (!selectedParent) return;
    if (
      !(await confirmAction(
        `Cấp lại mật khẩu tạm thời bảo mật mới (tối thiểu 10 ký tự) cho phụ huynh "${selectedParent.profile?.fullName || selectedParent.username}" (@${selectedParent.username}) và xuất phiếu bàn giao mới?`
      ))
    ) {
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      await reissueAccountHandoverPassword(selectedParent._id, '');
      if (typeof onAccountIssued === 'function') {
        onAccountIssued({ _id: selectedParent._id });
      }
      setNotice({
        type: 'success',
        text: `Đã cấp mật khẩu tạm thời mới cho @${selectedParent.username}. Vui lòng mở tab Phiếu bàn giao để xem và gửi cho Phụ huynh.`,
        showHandoverCta: Boolean(onOpenHandoverTab)
      });
    } catch (error) {
      setNotice({
        type: 'error',
        text: error.response?.data?.message || 'Không thể cấp lại mật khẩu phụ huynh.'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCreatePhoneOrEmailChange = (field, value) => {
    setCreateForm((curr) => {
      const next = { ...curr, [field]: value };
      if (!curr.usernameManuallyEdited) {
        const autoPhone = normalizePhonePreview(next.phone);
        const autoEmail = next.email.trim().toLowerCase();
        next.username = autoPhone || autoEmail || '';
      }
      return next;
    });
  };

  const toggleCreateModalStudent = (sid) => {
    const key = String(sid);
    setCreateForm((curr) => ({
      ...curr,
      selectedStudentIds: curr.selectedStudentIds.includes(key)
        ? curr.selectedStudentIds.filter((id) => id !== key)
        : [...curr.selectedStudentIds, key]
    }));
  };

  const submitCreateParent = async (event) => {
    event.preventDefault();
    if (creating) return;
    setCreating(true);
    setCreateError('');

    const cleanPhone = createForm.phone.trim();
    const cleanEmail = createForm.email.trim().toLowerCase();
    const cleanUsername = createForm.username.trim();
    if (!cleanPhone && !cleanEmail && !cleanUsername) {
      setCreateError('Vui lòng nhập Số điện thoại hoặc Email của phụ huynh để làm tên đăng nhập.');
      setCreating(false);
      return;
    }

    try {
      const res = await createParentAccount({
        username: cleanUsername || undefined,
        password: createForm.password || generateRandomParentTempPassword(),
        profile: {
          fullName: createForm.fullName.trim(),
          phone: cleanPhone,
          email: cleanEmail
        },
        studentIds: createForm.selectedStudentIds,
        registrationNote: createForm.registrationNote.trim()
      });
      const created = res.data?.data;
      const mergedExisting = Boolean(res.data?.mergedExisting);
      setShowCreateModal(false);
      setCreateForm(createEmptyParentForm());
      setCreateStudentSearch('');
      if (typeof onAccountIssued === 'function' && !mergedExisting) {
        onAccountIssued(created);
      }
      await load(created?._id || '');
      setNotice({
        type: 'success',
        text:
          res.data?.message ||
          `Đã cấp tài khoản phụ huynh @${created?.username || cleanUsername} kèm mật khẩu tạm riêng trên Phiếu bàn giao.`,
        showHandoverCta: Boolean(onOpenHandoverTab && !mergedExisting)
      });
    } catch (error) {
      setCreateError(error.response?.data?.message || 'Không thể cấp tài khoản phụ huynh.');
    } finally {
      setCreating(false);
    }
  };

  const unlinkedReadyCount = syncSummary?.unlinkedReadyStudentCount || 0;
  const missingContactCount = syncSummary?.missingContactCount || 0;

  const content = (
    <>
      {notice && (
        <div
          className={`timekeeping-notice ${notice.type}`}
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 14
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Icon name={notice.type === 'success' ? 'check' : 'shield'} size={17} />
            {notice.text}
          </span>
          {notice.showHandoverCta && typeof onOpenHandoverTab === 'function' && (
            <button
              type="button"
              className="button button-primary"
              style={{ padding: '6px 14px', fontSize: 12.5 }}
              onClick={onOpenHandoverTab}
            >
              <Icon name="fileText" size={14} />
              Xem &amp; In Phiếu bàn giao →
            </button>
          )}
        </div>
      )}

      {/* Khối Tự động tạo & Gộp tài khoản Phụ huynh sau khi nhập danh sách Học sinh */}
      <section
        className="content-card"
        style={{
          padding: '18px 20px',
          marginBottom: 16,
          background: 'linear-gradient(135deg, #F2FCE2 0%, #FFFDF6 100%)',
          border: '1.5px solid #BCE784'
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 16,
            flexWrap: 'wrap'
          }}
        >
          <div style={{ flex: '1 1 460px' }}>
            <p className="card-kicker" style={{ color: '#1B6B32', margin: 0 }}>
              TỰ ĐỘNG CẤP TÀI KHOẢN TỪ DANH SÁCH HỌC SINH (KHÔNG CẦN DUYỆT)
            </p>
            <h3 style={{ margin: '4px 0 6px', fontSize: 17, color: '#0f172a' }}>
              Tự động tạo &amp; Gộp tài khoản Phụ huynh theo Số điện thoại / Email
            </h3>
            <p style={{ margin: 0, fontSize: 13.5, color: '#334155', lineHeight: 1.5 }}>
              Ưu tiên <strong>Phụ huynh 1</strong> làm đại diện chính · Tên đăng nhập là{' '}
              <strong>Số điện thoại</strong> (hoặc <strong>Email</strong> nếu chưa có SĐT) · Mỗi tài khoản được tự sinh{' '}
              <strong>mật khẩu tạm ngẫu nhiên 12 ký tự</strong> in trên Phiếu bàn giao (bắt buộc đổi ở lần đăng nhập đầu).
              Nếu học sinh mới trùng SĐT/Email với phụ huynh đã có tài khoản, hệ thống tự động{' '}
              <strong>cộng thêm con</strong> vào tài khoản đó.
            </p>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
              <span
                style={{
                  padding: '5px 11px',
                  borderRadius: 999,
                  background: '#FFFDF7',
                  border: '1px solid #DFD3B6',
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: '#0f172a'
                }}
              >
                Tổng TK Phụ huynh: <strong>{parents.length}</strong>
              </span>
              <span
                style={{
                  padding: '5px 11px',
                  borderRadius: 999,
                  background: '#ecfdf5',
                  border: '1px solid #6ee7b7',
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: '#065f46'
                }}
              >
                Gia đình nhiều con (≥ 2 bé): <strong>{multiChildCount}</strong>
              </span>
              {unlinkedReadyCount > 0 && (
                <span
                  style={{
                    padding: '5px 11px',
                    borderRadius: 999,
                    background: '#E5F7CA',
                    border: '1px solid #82D62E',
                    fontSize: 12.5,
                    fontWeight: 800,
                    color: '#165B2B'
                  }}
                >
                  Cần tạo / gộp tự động: <strong>{unlinkedReadyCount} học sinh</strong>
                </span>
              )}
              {missingContactCount > 0 && (
                <span
                  style={{
                    padding: '5px 11px',
                    borderRadius: 999,
                    background: '#fffbeb',
                    border: '1px solid #fcd34d',
                    fontSize: 12.5,
                    fontWeight: 700,
                    color: '#92400e'
                  }}
                >
                  Thiếu SĐT &amp; Email PH: <strong>{missingContactCount} HS</strong>
                </span>
              )}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              minWidth: 270,
              background: '#FFFDF7',
              padding: 12,
              borderRadius: 12,
              border: '1px solid #E5F7CA'
            }}
          >
            <select
              value={syncClassroomId}
              onChange={(e) => setSyncClassroomId(e.target.value)}
              disabled={syncingAuto}
              aria-label="Chọn phạm vi lớp để đồng bộ tài khoản phụ huynh"
              style={{
                minHeight: 38,
                padding: '0 10px',
                borderRadius: 8,
                border: '1px solid #DFD3B6',
                fontSize: 13,
                fontWeight: 600,
                color: '#0f172a'
              }}
            >
              <option value="">Toàn trường (Tất cả lớp đang học)</option>
              {classrooms.map((cls) => (
                <option key={cls._id} value={cls._id}>
                  Lớp {cls.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="button button-primary"
              disabled={previewingSync || syncingAuto}
              onClick={handleOpenSyncPreview}
              style={{ justifyContent: 'center' }}
            >
              <Icon name="users" size={16} />
              {previewingSync
                ? 'Đang kiểm tra đồng bộ...'
                : unlinkedReadyCount > 0
                  ? `Đồng bộ TK Phụ huynh (${unlinkedReadyCount} HS)`
                  : 'Đồng bộ TK Phụ huynh'}
            </button>
          </div>
        </div>
      </section>

      {loading ? (
        <div className="page-loader">
          <span className="loading-orb" />
          Đang tải danh sách tài khoản phụ huynh...
        </div>
      ) : (
        <section className="parent-approval-layout">
          {/* CỘT TRÁI: DANH SÁCH TÀI KHOẢN PHỤ HUYNH & CÁC CON */}
          <article className="content-card parent-list-card">
            <div
              className="card-heading"
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
            >
              <div>
                <p className="card-kicker">DANH SÁCH PHỤ HUYNH</p>
                <h2>{filteredParents.length} tài khoản</h2>
              </div>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => {
                  setCreateError('');
                  setCreateForm(createEmptyParentForm());
                  setCreateStudentSearch('');
                  setShowCreateModal(true);
                }}
              >
                <Icon name="plus" size={15} /> Cấp lẻ / Gộp con
              </button>
            </div>

            <div style={{ display: 'grid', gap: 10, padding: '14px 20px 12px', borderBottom: '1px solid #EAE0C8' }}>
              <input
                type="search"
                value={parentSearch}
                onChange={(e) => setParentSearch(e.target.value)}
                placeholder="Tìm tên PH, SĐT, Email hoặc tên con..."
                style={{
                  width: '100%',
                  minHeight: 38,
                  padding: '0 12px',
                  borderRadius: 9,
                  border: '1px solid #DFD3B6',
                  fontSize: 13
                }}
              />
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[
                  { key: 'all', label: `Tất cả (${parents.length})` },
                  { key: 'multi', label: `Nhiều con ≥ 2 (${multiChildCount})` },
                  ...(unlinkedParentCount > 0
                    ? [{ key: 'unlinked', label: `Chưa gắn bé (${unlinkedParentCount})` }]
                    : [])
                ].map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setParentQuickFilter(chip.key)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 999,
                      border: parentQuickFilter === chip.key ? '1px solid #237B3D' : '1px solid #cbd5e1',
                      background: parentQuickFilter === chip.key ? '#237B3D' : '#FAF3DF',
                      color: parentQuickFilter === chip.key ? '#ffffff' : '#334155',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="parent-account-list">
              {filteredParents.length ? (
                filteredParents.map((parent) => {
                  const childList = parent.linkedStudents || [];
                  const childCount = childList.length || parent.studentIds?.length || 0;
                  const childrenPreview = childList.length
                    ? childList
                        .map((c) => `${c.fullName}${c.className ? ` (${c.className})` : ''}`)
                        .join(', ')
                    : '';

                  return (
                    <button
                      key={parent._id}
                      type="button"
                      className={parent._id === selectedId ? 'parent-account active' : 'parent-account'}
                      onClick={() => selectParent(parent)}
                    >
                      <span className="avatar">{parent.profile?.fullName?.charAt(0) || 'P'}</span>
                      <span style={{ minWidth: 0 }}>
                        <strong>{parent.profile?.fullName || parent.username}</strong>
                        <small style={{ display: 'block' }}>
                          TK: <b>{parent.username}</b>
                          {parent.profile?.email && parent.profile.email !== parent.username
                            ? ` · ${parent.profile.email}`
                            : ''}
                        </small>
                        <small
                          style={{
                            display: 'block',
                            color: childCount >= 2 ? '#1B6B32' : childCount === 1 ? '#047857' : '#b45309',
                            fontWeight: 700,
                            marginTop: 2
                          }}
                        >
                          {childCount > 0
                            ? `${childCount} con: ${childrenPreview || `${childCount} hồ sơ`}`
                            : 'Chưa gắn học sinh'}
                        </small>
                      </span>
                      <i
                        className={`parent-status ${
                          parent.status === 'suspended' || parent.status === 'inactive'
                            ? 'suspended'
                            : 'active'
                        }`}
                        style={
                          parent.status === 'inactive'
                            ? { background: '#fee2e2', color: '#991b1b', borderColor: '#fca5a5' }
                            : undefined
                        }
                      >
                        {STATUS_LABEL[parent.status] || 'Đang hoạt động'}
                      </i>
                    </button>
                  );
                })
              ) : (
                <p className="history-empty">
                  {parents.length === 0
                    ? 'Chưa có tài khoản phụ huynh nào. Bấm nút "Đồng bộ TK Phụ huynh" ở khung phía trên để xem trước và tạo tự động từ danh sách học sinh.'
                    : 'Không tìm thấy tài khoản phụ huynh phù hợp với từ khóa lọc.'}
                </p>
              )}
            </div>
          </article>

          {/* CỘT PHẢI: CHI TIẾT TÀI KHOẢN & QUẢN LÝ NHIỀU CON TRONG TRƯỜNG */}
          <article className="content-card parent-review-card">
            {selectedParent ? (
              <>
                <div
                  className="card-heading"
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}
                >
                  <div>
                    <p className="card-kicker">THÔNG TIN ĐĂNG NHẬP &amp; LIÊN KẾT CON</p>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <h2 style={{ margin: 0 }}>{selectedParent.profile?.fullName || selectedParent.username}</h2>
                      <AccountStatusBadge
                        status={selectedParent.status || 'active'}
                        info={selectedParent.accessStatusInfo}
                        compact
                      />
                    </div>
                    <p className="parent-contact">
                      Tên đăng nhập: <strong>{selectedParent.username}</strong>
                      {selectedParent.profile?.phone ? ` · SĐT: ${selectedParent.profile.phone}` : ''}
                      {selectedParent.profile?.email ? ` · Email: ${selectedParent.profile.email}` : ''}
                    </p>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={handleResetDefaultPassword}
                      disabled={saving}
                      title="Cấp mật khẩu tạm ngẫu nhiên bảo mật mới và tạo Phiếu bàn giao"
                    >
                      Cấp lại MK tạm
                    </button>
                    {typeof onOpenHandoverTab === 'function' && (
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={onOpenHandoverTab}
                      >
                        <Icon name="fileText" size={15} />
                        Phiếu bàn giao
                      </button>
                    )}
                    {selectedParent.status === 'inactive' ? (
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={reactivateParentAccount}
                        disabled={saving}
                      >
                        <Icon name="check" size={15} />
                        Kích hoạt lại
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={toggleSuspendStatus}
                        disabled={saving}
                      >
                        {selectedParent.status === 'suspended' ? 'Mở khóa TK' : 'Tạm khóa TK'}
                      </button>
                    )}
                  </div>
                </div>

                {selectedParent.status === 'inactive' && (
                  <div
                    role="alert"
                    style={{
                      margin: '0 22px 12px',
                      padding: '10px 14px',
                      borderRadius: 10,
                      background: '#fef2f2',
                      border: '1px solid #fca5a5',
                      color: '#991b1b',
                      fontSize: 13,
                      fontWeight: 600,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8
                    }}
                  >
                    <Icon name="alertCircle" size={16} />
                    <span>
                      Tài khoản phụ huynh này đang ở trạng thái <strong>Đã thu hồi / Ngừng kích hoạt</strong> (ví dụ sau khi tất cả học sinh liên kết thôi học). Bấm <strong>&ldquo;Kích hoạt lại&rdquo;</strong> nếu bé quay lại theo học tại trường.
                    </span>
                  </div>
                )}

                <div className="parent-review-body">
                  {/* Danh sách các con đang gắn với tài khoản phụ huynh này (hiển thị xuyên suốt mọi lớp) */}
                  <div
                    style={{
                      padding: '12px 14px',
                      borderRadius: 12,
                      background: '#FAF3DF',
                      border: '1px solid #DFD3B6',
                      marginBottom: 14
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                        marginBottom: 8
                      }}
                    >
                      <strong style={{ fontSize: 13.5, color: '#0f172a' }}>
                        Các bé đang gắn với tài khoản này ({resolvedSelectedChildren.length} học sinh):
                      </strong>
                      {resolvedSelectedChildren.length >= 2 && (
                        <span
                          style={{
                            padding: '2px 9px',
                            borderRadius: 999,
                            background: '#E5F7CA',
                            color: '#165B2B',
                            fontSize: 11.5,
                            fontWeight: 800
                          }}
                        >
                          Gia đình nhiều con học cùng trường
                        </span>
                      )}
                    </div>

                    {resolvedSelectedChildren.length > 0 ? (
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {resolvedSelectedChildren.map((child) => (
                          <span
                            key={child._id}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 8,
                              padding: '6px 10px',
                              borderRadius: 9,
                              background: '#FFFDF7',
                              border: '1px solid #9AE058',
                              fontSize: 13,
                              color: '#0f172a'
                            }}
                          >
                            <span>
                              <strong>{child.fullName}</strong>
                              {child.studentCode ? ` · ${child.studentCode}` : ''}
                              {child.className ? ` (${child.className})` : ''}
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleStudent(child._id)}
                              aria-label={`Gỡ liên kết ${child.fullName}`}
                              title="Gỡ bé khỏi tài khoản này"
                              style={{
                                border: 'none',
                                background: '#fee2e2',
                                color: '#b91c1c',
                                borderRadius: 6,
                                width: 22,
                                height: 22,
                                fontWeight: 800,
                                cursor: 'pointer'
                              }}
                            >
                              ✕
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>
                        Chưa có học sinh nào được gắn. Hãy tích chọn học sinh ở danh sách bên dưới rồi bấm &ldquo;Lưu liên kết&rdquo;.
                      </p>
                    )}
                  </div>

                  <div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 12,
                        flexWrap: 'wrap',
                        marginBottom: 10
                      }}
                    >
                      <h3 style={{ margin: 0, fontSize: 15 }}>
                        Chọn thêm / điều chỉnh học sinh liên kết
                      </h3>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <select
                          value={selectedClassFilter}
                          onChange={(e) => handleClassFilterChange(e.target.value)}
                          style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #DFD3B6', fontSize: 13 }}
                        >
                          <option value="">Tất cả lớp đang học</option>
                          {classrooms.map((cls) => (
                            <option key={cls._id} value={cls._id}>
                              {cls.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="search"
                          value={studentSearch}
                          onChange={(e) => {
                            setStudentSearch(e.target.value);
                            setStudentPage(1);
                          }}
                          placeholder="Tìm tên hoặc mã ID học sinh..."
                          style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #DFD3B6', fontSize: 13 }}
                        />
                      </div>
                    </div>

                    {studentsLoading ? (
                      <div className="inline-loader">
                        <span className="loading-orb" />
                        Đang tải danh sách học sinh...
                      </div>
                    ) : (
                      <div className="parent-student-checklist">
                        {filteredStudents.length ? (
                          filteredStudents
                            .slice((currentStudentPage - 1) * 10, currentStudentPage * 10)
                            .map((student) => (
                              <label key={student._id}>
                                <input
                                  type="checkbox"
                                  checked={studentIds.includes(String(student._id))}
                                  onChange={() => toggleStudent(student._id)}
                                />
                                <span>
                                  <strong>{student.fullName}</strong>
                                  <small>
                                    {student.studentCode ? `Mã ID: ${student.studentCode} · ` : ''}
                                    {student.className || 'Chưa xếp lớp'}
                                  </small>
                                </span>
                              </label>
                            ))
                        ) : (
                          <p className="history-empty">Không tìm thấy học sinh phù hợp.</p>
                        )}
                        <StudentPagination
                          total={filteredStudents.length}
                          page={currentStudentPage}
                          onChange={setStudentPage}
                        />
                      </div>
                    )}
                  </div>

                  <div className="parent-actions">
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={saveLinks}
                      disabled={saving}
                    >
                      <Icon name="check" size={16} />
                      {saving ? 'Đang lưu...' : `Lưu danh sách con liên kết (${studentIds.length} bé)`}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="empty-state">
                <strong>
                  Chọn một tài khoản phụ huynh bên trái hoặc bấm &ldquo;Đồng bộ TK Phụ huynh&rdquo; để xem trước và cấp tài khoản tự động theo danh sách học sinh
                </strong>
              </div>
            )}
          </article>
        </section>
      )}

      {/* MODAL XEM TRƯỚC KẾT QUẢ ĐỒNG BỘ TÀI KHOẢN PHỤ HUYNH (ADM-07) */}
      {syncPreviewData &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget && !syncingAuto) {
                setSyncModalError('');
                setSyncPreviewData(null);
              }
            }}
          >
            <section
              className="content-card student-form hr-modal"
              style={{ width: 'min(580px, 100%)', maxHeight: '90vh', overflowY: 'auto' }}
              role="dialog"
              aria-modal="true"
              aria-labelledby="parent-sync-preview-title"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="card-heading">
                <div>
                  <p className="card-kicker">XEM TRƯỚC KẾT QUẢ ĐỒNG BỘ (CHƯA GHI DỮ LIỆU)</p>
                  <h2 id="parent-sync-preview-title">Đồng bộ Tài khoản Phụ huynh</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={syncingAuto}
                  onClick={() => {
                    setSyncModalError('');
                    setSyncPreviewData(null);
                  }}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              {syncModalError && (
                <div className="form-error" role="alert" style={{ marginBottom: 12 }}>
                  {syncModalError}
                </div>
              )}

              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: 10,
                  background: '#FAF3DF',
                  border: '1px solid #DFD3B6',
                  fontSize: 13,
                  color: '#0f172a',
                  marginBottom: 14
                }}
              >
                Phạm vi quét:{' '}
                <strong>
                  {syncClassroomId
                    ? `Lớp ${classrooms.find((c) => String(c._id) === String(syncClassroomId))?.name || ''}`
                    : 'Toàn trường (Tất cả học sinh đang học)'}
                </strong>{' '}
                · Tổng quét: <strong>{syncPreviewData.totalStudentsScanned || 0}</strong> học sinh (đã có TK:{' '}
                <strong>{syncPreviewData.alreadyLinkedStudentCount || 0}</strong> HS).
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
                  gap: 10,
                  marginBottom: 14
                }}
              >
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    background: '#F2FCE2',
                    border: '1.5px solid #BCE784'
                  }}
                >
                  <small style={{ display: 'block', color: '#165B2B', fontWeight: 700 }}>
                    TK Phụ huynh sẽ tạo mới
                  </small>
                  <strong style={{ fontSize: 22, color: '#14532d' }}>
                    {syncPreviewData.estimatedNewAccountsCount || 0}
                  </strong>
                  <span style={{ display: 'block', fontSize: 12, color: '#334155' }}>tài khoản mới</span>
                </div>

                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    background: '#ecfdf5',
                    border: '1.5px solid #6ee7b7'
                  }}
                >
                  <small style={{ display: 'block', color: '#065f46', fontWeight: 700 }}>
                    Liên kết thêm con
                  </small>
                  <strong style={{ fontSize: 22, color: '#065f46' }}>
                    {syncPreviewData.estimatedMergeIntoExistingCount || 0}
                  </strong>
                  <span style={{ display: 'block', fontSize: 12, color: '#334155' }}>học sinh gộp vào TK đã có</span>
                </div>

                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    background: '#fffbeb',
                    border: '1.5px solid #fcd34d'
                  }}
                >
                  <small style={{ display: 'block', color: '#92400e', fontWeight: 700 }}>
                    Mật khẩu mặc định cấp mới
                  </small>
                  <code
                    style={{
                      display: 'inline-block',
                      marginTop: 4,
                      fontSize: 18,
                      fontWeight: 800,
                      color: '#92400e'
                    }}
                  >
                    {syncPreviewData.defaultPassword || 'Ngẫu nhiên 12 ký tự riêng từng TK'}
                  </code>
                  <span style={{ display: 'block', fontSize: 12, color: '#334155' }}>không đổi MK tài khoản cũ</span>
                </div>
              </div>

              {(syncPreviewData.missingContactCount || 0) > 0 && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: '#fff7ed',
                    border: '1px solid #fed7aa',
                    fontSize: 12.5,
                    color: '#9a3412',
                    marginBottom: 14
                  }}
                >
                  Lưu ý: Có <strong>{syncPreviewData.missingContactCount}</strong> học sinh chưa khai báo Số điện thoại hoặc Email Phụ huynh nên chưa thể tự cấp tài khoản.
                </div>
              )}

              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={syncingAuto}
                  onClick={() => {
                    setSyncModalError('');
                    setSyncPreviewData(null);
                  }}
                >
                  Hủy
                </button>
                <button
                  type="button"
                  className="button button-primary"
                  disabled={syncingAuto}
                  onClick={handleConfirmAutoSync}
                >
                  <Icon name="check" size={15} />
                  {syncingAuto ? 'Đang thực thi đồng bộ...' : 'Xác nhận đồng bộ'}
                </button>
              </div>
            </section>
          </div>,
          document.body
        )}

      {/* MODAL CẤP LẺ / GỘP THÊM CON VÀO TÀI KHOẢN PHỤ HUYNH */}
      {showCreateModal &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget && !creating) setShowCreateModal(false);
            }}
          >
            <form
              className="content-card student-form hr-modal"
              style={{ width: 'min(680px, 100%)', maxHeight: '90vh', overflowY: 'auto' }}
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              onSubmit={submitCreateParent}
            >
              <div className="card-heading">
                <div>
                  <p className="card-kicker">NHÀ TRƯỜNG CẤP TRỰC TIẾP (KÍCH HOẠT NGAY)</p>
                  <h2>Cấp tài khoản Phụ huynh / Gộp thêm con</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={creating}
                  onClick={() => setShowCreateModal(false)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              {createError && <div className="form-error">{createError}</div>}

              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: '#F2FCE2',
                  border: '1px solid #BCE784',
                  fontSize: 12.5,
                  color: '#165B2B',
                  marginBottom: 14
                }}
              >
                Nhập <strong>Số điện thoại</strong> hoặc <strong>Email</strong> của Phụ huynh 1 để tự động làm Tên đăng nhập (kèm <strong>mật khẩu tạm ngẫu nhiên 12 ký tự</strong> in trên Phiếu bàn giao). Nếu SĐT/Email đã có tài khoản trong trường, hệ thống tự động <strong>cộng thêm bé đã chọn</strong> vào tài khoản đó.
              </div>

              <div className="student-form-grid">
                <label>
                  Họ và tên Phụ huynh *
                  <input
                    required
                    maxLength="120"
                    value={createForm.fullName}
                    onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })}
                    placeholder="Ví dụ: Nguyễn Văn Hùng"
                  />
                </label>
                <label>
                  Số điện thoại (ưu tiên làm TK)
                  <input
                    value={createForm.phone}
                    onChange={(e) => handleCreatePhoneOrEmailChange('phone', e.target.value)}
                    placeholder="Ví dụ: 0901234567"
                  />
                </label>
                <label>
                  Email (làm TK nếu không có SĐT)
                  <input
                    type="email"
                    value={createForm.email}
                    onChange={(e) => handleCreatePhoneOrEmailChange('email', e.target.value)}
                    placeholder="Ví dụ: phuhuynh@gmail.com"
                  />
                </label>
                <label>
                  Tên đăng nhập (SĐT hoặc Email) *
                  <input
                    required
                    minLength="3"
                    maxLength="120"
                    value={createForm.username}
                    onChange={(e) =>
                      setCreateForm({
                        ...createForm,
                        username: e.target.value,
                        usernameManuallyEdited: true
                      })
                    }
                    placeholder="Tự động điền từ SĐT hoặc Email"
                  />
                </label>
                <label className="form-wide">
                  Mật khẩu tạm bàn giao (tối thiểu 10 ký tự) *
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      type={showCreatePassword ? 'text' : 'password'}
                      required
                      minLength="10"
                      maxLength="72"
                      value={createForm.password}
                      onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => setShowCreatePassword((v) => !v)}
                    >
                      {showCreatePassword ? 'Ẩn' : 'Hiện'}
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => setCreateForm((c) => ({ ...c, password: generateRandomParentTempPassword() }))}
                    >
                      Tạo mật khẩu ngẫu nhiên
                    </button>
                  </div>
                </label>

                <div className="form-wide">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      marginBottom: 6
                    }}
                  >
                    <span style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>
                      Chọn con theo học tại trường ({createForm.selectedStudentIds.length} bé đã chọn)
                    </span>
                    <input
                      type="search"
                      value={createStudentSearch}
                      onChange={(e) => setCreateStudentSearch(e.target.value)}
                      placeholder="Tìm nhanh tên hoặc mã bé..."
                      style={{
                        width: 220,
                        padding: '5px 10px',
                        borderRadius: 8,
                        border: '1px solid #DFD3B6',
                        fontSize: 12.5
                      }}
                    />
                  </div>
                  <div
                    style={{
                      maxHeight: 165,
                      overflowY: 'auto',
                      border: '1px solid #DFD3B6',
                      borderRadius: 10,
                      padding: 8,
                      display: 'grid',
                      gap: 6,
                      background: '#FAF3DF'
                    }}
                  >
                    {createModalFilteredStudents.length ? (
                      createModalFilteredStudents.map((stu) => (
                        <label
                          key={stu._id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            fontSize: 13,
                            padding: '4px 6px',
                            borderRadius: 6,
                            background: '#FFFDF7',
                            cursor: 'pointer'
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={createForm.selectedStudentIds.includes(String(stu._id))}
                            onChange={() => toggleCreateModalStudent(stu._id)}
                          />
                          <span>
                            <strong>{stu.fullName}</strong>
                            {stu.studentCode ? ` · ${stu.studentCode}` : ''}
                            {stu.className ? ` (${stu.className})` : ''}
                          </span>
                        </label>
                      ))
                    ) : (
                      <small style={{ color: '#64748b' }}>Không tìm thấy học sinh khớp từ khóa.</small>
                    )}
                  </div>
                </div>
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={creating}
                  onClick={() => setShowCreateModal(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={creating}>
                  {creating ? 'Đang xử lý...' : 'Xác nhận cấp / gộp tài khoản'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </>
  );

  return embedded ? (
    content
  ) : (
    <AppShell
      title="Quản lý Tài khoản Phụ huynh"
      subtitle="Nhà trường cấp tự động từ danh sách học sinh (SĐT/Email Phụ huynh 1, sinh mật khẩu tạm bảo mật tại Phiếu bàn giao & bắt đổi lần đầu) và gộp chung nhiều con vào một tài khoản."
    >
      {content}
    </AppShell>
  );
}
