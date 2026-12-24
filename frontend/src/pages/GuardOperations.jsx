import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../api/axiosConfig';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import DatePickerInput from '../components/ui/DatePickerInput';
import SkeletonState from '../components/ui/SkeletonState';
import { formatVietnamDate } from '../utils/dateHelpers';
import StudentPagination from '../components/StudentPagination';
import { GuardDeliveryPanel, GuardEmergencyPanel, GuardReportPanel } from '../components/GuardAdvancedPanels';
import { confirmAction } from '../utils/confirmDialog';
import { queueGuardOperation, syncGuardQueue, safeReadGuardQueue } from '../utils/guardOfflineQueue';
import { isGeneralSupervisorTeacher } from '../utils/roleWorkspaceConfig';
import { getStoredUser } from '../utils/storage';
import { isRouteAllowedByTenant } from '../utils/tenantModules';

const localDate = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
const dateTimeText = (value) => {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour12: false
  }).formatToParts(parsed);
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  return `${get('hour')}:${get('minute')} ${get('day')}/${get('month')}/${get('year')}`;
};
const formatMaskedLast4 = (last4) => {
  const digits = String(last4 || '').replace(/^\*+/, '').trim();
  return digits ? `***${digits.slice(-4)}` : 'Chưa cập nhật';
};
const isValidPhoneInput = (rawPhone) => {
  const value = String(rawPhone || '').trim();
  if (!value) return true;
  if (!/^[0-9+().\s-]{8,20}$/.test(value)) return false;
  const digits = value.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15;
};
const incidentCategory = { unauthorized_person: 'Người lạ', invalid_picker: 'Người đón không hợp lệ', child_safety: 'An toàn trẻ', accident: 'Tai nạn', lost_property: 'Mất tài sản', equipment: 'Thiết bị', fire: 'Cháy / khói', traffic: 'Giao thông', other: 'Khác' };
const incidentStatus = { open: 'Mới ghi nhận', in_progress: 'Đang xử lý', handed_over: 'Đã bàn giao', closed: 'Đã đóng' };
const shiftText = { morning: 'Ca sáng', afternoon: 'Ca chiều', evening: 'Ca tối' };

const initialVisitor = { fullName: '', phone: '', organization: '', purpose: '', hostName: '', allowedArea: '', identityLast4: '', vehiclePlate: '', badgeNumber: '', note: '' };
const initialIncident = { category: 'unauthorized_person', severity: 'normal', location: 'Cổng chính', description: '', actionTaken: '', studentId: '' };
const initialHandover = { shiftName: 'morning', receiverId: '', keysAndEquipment: '', notes: '' };

export default function GuardOperations() {
  const storedUser = getStoredUser() || {};
  const role = storedUser.role || '';
  const isManager = ['admin', 'principal'].includes(role);
  const isSupervisor = isGeneralSupervisorTeacher(storedUser);
  const isGateBoothStaff = role === 'guard';
  const canOperateGate = isGateBoothStaff;
  const canResolveEmergency = ['guard', 'admin', 'principal'].includes(role) || isSupervisor;
  const [searchParams, setSearchParams] = useSearchParams();
  const currentTabParam = searchParams.get('tab');

  // NOTE: Tách rõ các tab thao tác bốt trực cổng (chỉ dành cho Bảo vệ) và các tab giám sát an ninh (BGH / Tổng phụ trách).
  const allowedTabs = useMemo(() => [
    'overview',
    ...(isGateBoothStaff ? ['gate'] : []),
    ...(!isSupervisor ? ['visitors'] : []),
    'incidents',
    ...(isGateBoothStaff ? ['handover', 'deliveries'] : []),
    'emergency',
    ...(isManager ? ['reports'] : [])
  ], [isGateBoothStaff, isSupervisor, isManager]);

  const activeTab = allowedTabs.includes(currentTabParam) ? currentTabParam : 'overview';

  const setActiveTab = useCallback((nextTab) => {
    const tabToSet = allowedTabs.includes(nextTab) ? nextTab : 'overview';
    // Dọn thông báo cũ khi chuyển tab để tránh giữ lỗi từ form khác (BV-07)
    setState((old) => (old.error || old.success ? { ...old, error: '', success: '' } : old));
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (tabToSet === 'overview') {
        next.delete('tab');
      } else {
        next.set('tab', tabToSet);
      }
      return next;
    }, { replace: true });
  }, [allowedTabs, setSearchParams]);

  // Clean legacy/removed tabs (e.g. ?tab=gate for guard) safely without reload or loop
  useEffect(() => {
    if (currentTabParam && !allowedTabs.includes(currentTabParam)) {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete('tab');
        return next;
      }, { replace: true });
    }
  }, [currentTabParam, allowedTabs, setSearchParams]);

  const [date, setDate] = useState(localDate());
  const [dashboard, setDashboard] = useState(null);
  const [visitors, setVisitors] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [handovers, setHandovers] = useState([]);
  const [receivers, setReceivers] = useState([]);
  const [emergencyMode, setEmergencyMode] = useState(null);
  const [autoOpenEmergencyResolve, setAutoOpenEmergencyResolve] = useState(false);
  const [acceptanceNotes, setAcceptanceNotes] = useState({});
  const [incidentNotes, setIncidentNotes] = useState({});
  const [incidentFilter, setIncidentFilter] = useState('open'); // 'open' | 'all'
  const [expandedIncidentId, setExpandedIncidentId] = useState('');
  const [instructionModal, setInstructionModal] = useState({ incident: null, note: '', error: '' });
  const [visitorForm, setVisitorForm] = useState(initialVisitor);
  const [incidentForm, setIncidentForm] = useState(initialIncident);
  const [handoverForm, setHandoverForm] = useState(initialHandover);
  const [queueState, setQueueState] = useState(() => {
    const inspect = safeReadGuardQueue();
    return { count: inspect.queue.length, error: inspect.error };
  });
  const [state, setState] = useState({ loading: true, saving: false, error: '', success: '' });

  // Admin-only gate state
  const [gateEvents, setGateEvents] = useState([]);
  const [liveScanBanner, setLiveScanBanner] = useState(null);
  const [gatePage, setGatePage] = useState(1);
  const [students, setStudents] = useState([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [searchPage, setSearchPage] = useState(1);
  const [studentPagination, setStudentPagination] = useState({ total: 0, totalPages: 1 });
  const [qrResult, setQrResult] = useState(null);
  const [gateCardCode, setGateCardCode] = useState('');

  const load = useCallback(async () => {
    setState((old) => ({ ...old, loading: true, error: '' }));
    try {
      const calls = [
        api.get('/guard/dashboard', { params: { date } }),
        api.get('/guard/visitors', { params: { date } }),
        api.get('/guard/incidents'),
        api.get('/guard/handovers', { params: { date } }),
        api.get('/guard/receivers'),
        api.get('/guard/emergency-mode')
      ];
      if (canOperateGate) {
        calls.push(api.get('/guard/gate-events', { params: { date } }));
      }
      const results = await Promise.all(calls);
      const [dashboardRes, visitorRes, incidentRes, handoverRes, receiverRes, emergencyRes] = results;
      setDashboard(dashboardRes.data.data);
      setVisitors(visitorRes.data.data || []);
      setIncidents(incidentRes.data.data || []);
      setHandovers(handoverRes.data.data || []);
      setReceivers(receiverRes.data.data || []);
      setEmergencyMode(emergencyRes.data.data || null);
      if (canOperateGate && results[6]) {
        setGateEvents(results[6].data.data || []);
      }
      setState((old) => ({ ...old, loading: false }));
      return true;
    } catch (error) {
      setState((old) => ({ ...old, loading: false, error: error.response?.data?.message || 'Không thể tải dữ liệu trực cổng.' }));
      return false;
    }
  }, [date, canOperateGate]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30000);
    return () => clearInterval(timer);
  }, [load]);

  // Nhận luồng sự kiện điểm danh khuôn mặt trực tiếp theo thời gian thực tại cổng phân hiệu
  useEffect(() => {
    const onLiveEvent = (evt) => {
      const item = evt?.detail;
      const isGateScan =
        item &&
        (item.type === 'STUDENT_GATE_SCAN' ||
          item.type === 'EMPLOYEE_GATE_SCAN' ||
          item.category === 'STUDENT_GATE_SCAN' ||
          item.subjectType === 'STUDENT' ||
          item.subjectType === 'EMPLOYEE');
      if (!isGateScan) return;
      setLiveScanBanner(item);
      if (document.visibilityState === 'visible') {
        void load();
      }
    };
    window.addEventListener('hoanang:campus-live-event', onLiveEvent);
    return () => window.removeEventListener('hoanang:campus-live-event', onLiveEvent);
  }, [load]);

  // Tra cứu nhanh học sinh tại cổng (Bảo vệ, Hiệu trưởng, Admin)
  useEffect(() => {
    if (!canOperateGate || activeTab !== 'gate') return;
    let cancelled = false;
    setStudentsLoading(true);
    const timer = setTimeout(async () => {
      try {
        const response = await api.get('/guard/students', { params: { search, page: searchPage, date } });
        if (!cancelled) {
          setStudents(response.data.data || []);
          setStudentPagination(response.data.pagination || { total: 0, totalPages: 1 });
        }
      } catch (error) {
        if (!cancelled) {
          setStudents([]);
          setState((old) => ({ ...old, error: error.response?.data?.message || 'Không thể tìm học sinh.' }));
        }
      } finally {
        if (!cancelled) setStudentsLoading(false);
      }
    }, 220);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [search, searchPage, date, canOperateGate, activeTab]);

  const runAction = async (action, success, offlineFallback = null) => {
    if (date !== localDate()) { setState((old) => ({ ...old, error: 'Ngày đã chọn chỉ dùng xem lịch sử. Chọn hôm nay để ghi nhận ca trực.' })); return false; }
    setState((old) => ({ ...old, saving: true, error: '', success: '' }));
    try { await action(); const refreshed = await load(); setState((old) => ({ ...old, loading: false, saving: false, success: refreshed ? success : `${success} Chưa tải lại được dữ liệu, hãy bấm Làm mới.` })); return true; }
    catch (error) {
      if (!error.response && offlineFallback) {
        try {
          const queue = await queueGuardOperation(offlineFallback.operation, offlineFallback.payload);
          setQueueState({ count: queue.length, error: null });
          setState((old) => ({ ...old, loading: false, saving: false, error: '', success: 'Mất kết nối: thao tác đã được lưu trên thiết bị và sẽ đồng bộ khi có mạng.' }));
          return true;
        } catch (storageErr) {
          const inspect = safeReadGuardQueue();
          setQueueState({ count: inspect.queue.length, error: inspect.error || storageErr });
          setState((old) => ({ ...old, loading: false, saving: false, success: '', error: storageErr.message || 'Không thể lưu thao tác vào bộ nhớ cục bộ.' }));
          return false;
        }
      }
      setState((old) => ({ ...old, loading: false, saving: false, success: '', error: error.response?.data?.message || 'Không thể thực hiện thao tác.' })); return false;
    }
  };

  const recordGate = (student, method = 'manual') => {
    const clientEventId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const occurredAt = new Date().toISOString();
    const payload = { studentId: student._id, direction: 'arrival', method, clientEventId, occurredAt };
    return runAction(
      () => api.post('/guard/gate-events', payload),
      `Đã ghi nhận ${student.fullName} vào trường.`,
      { operation: 'gate', payload }
    );
  };
  const resolveQr = async (code) => {
    try {
      setState((old) => ({ ...old, saving: true, error: '', success: '' }));
      const response = await api.post('/guard/qr/resolve', { code });
      setQrResult(response.data.data);
      setState((old) => ({ ...old, saving: false }));
    } catch (error) {
      setQrResult(null);
      setState((old) => ({ ...old, saving: false, error: error.response?.data?.message || 'Không thể kiểm tra mã QR.' }));
    }
  };

  const submitVisitor = async (event) => {
    event.preventDefault();
    if (!visitorForm.fullName.trim() || !visitorForm.hostName.trim() || !visitorForm.purpose.trim()) {
      setState((old) => ({ ...old, error: 'Vui lòng nhập đầy đủ Họ và tên khách, Người cần gặp và Mục đích làm việc.', success: '' }));
      return;
    }
    if (visitorForm.phone && !isValidPhoneInput(visitorForm.phone)) {
      setState((old) => ({ ...old, error: 'Số điện thoại khách không hợp lệ (cần từ 8–15 chữ số).', success: '' }));
      return;
    }
    if (visitorForm.identityLast4 && !/^\d{4}$/.test(visitorForm.identityLast4)) {
      setState((old) => ({ ...old, error: 'Giấy tờ tùy thân chỉ nhập đúng 4 chữ số cuối.', success: '' }));
      return;
    }
    const clientEventId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const occurredAt = new Date().toISOString();
    const payload = { ...visitorForm, clientEventId, occurredAt };
    if (await runAction(() => api.post('/guard/visitors', payload), 'Đã ghi nhận khách vào trường.', { operation: 'visitor', payload })) {
      setVisitorForm(initialVisitor);
    }
  };
  const checkoutVisitor = (id) => runAction(() => api.patch(`/guard/visitors/${id}/check-out`), 'Đã ghi nhận khách rời trường.');
  const submitIncident = async (event) => {
    event.preventDefault();
    if (!incidentForm.location.trim() || !incidentForm.description.trim()) {
      setState((old) => ({ ...old, error: 'Vui lòng nhập đầy đủ Vị trí xảy ra và Nội dung chi tiết sự cố.', success: '' }));
      return;
    }
    const clientEventId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const occurredAt = new Date().toISOString();
    const payload = { ...incidentForm, studentId: incidentForm.studentId || null, clientEventId, occurredAt };
    if (await runAction(() => api.post('/guard/incidents', payload), 'Đã ghi nhận sự cố.', { operation: 'incident', payload })) {
      setIncidentForm(initialIncident);
    }
  };
  const changeIncident = async (id, status, incidentItem = null) => {
    if (state.saving) return false;
    const resolutionText = String(incidentNotes[id] ?? incidentItem?.resolutionNote ?? '').trim();
    if (status === 'closed') {
      if (!resolutionText) {
        setState((old) => ({
          ...old,
          error: 'Vui lòng nhập ghi chú kết quả xử lý trước khi đóng sự cố.',
          success: ''
        }));
        return false;
      }
      const catLabel = incidentCategory[incidentItem?.category] || 'An ninh';
      const locLabel = incidentItem?.location || 'trường';
      const confirmed = await confirmAction(
        `Xác nhận ĐÓNG sự cố "${catLabel}" tại ${locLabel}? Sự cố sau khi đóng sẽ khóa chỉnh sửa.`
      );
      if (!confirmed) return false;
    }
    return runAction(
      () => api.patch(`/guard/incidents/${id}`, { status, resolutionNote: resolutionText }),
      status === 'closed' ? 'Đã đóng sự cố an ninh.' : 'Đã cập nhật sự cố.'
    );
  };

  const openInstructionModal = (incident) => {
    if (state.saving || !incident) return;
    setInstructionModal({ incident, note: '', error: '' });
  };

  useEffect(() => {
    if (!instructionModal.incident) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !state.saving) {
        setInstructionModal({ incident: null, note: '', error: '' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [instructionModal.incident, state.saving]);

  const submitManagementInstruction = async (event) => {
    event.preventDefault();
    const target = instructionModal.incident;
    if (!target || state.saving) return;
    const trimmedNote = instructionModal.note.trim();
    if (!trimmedNote) {
      setInstructionModal((prev) => ({ ...prev, error: 'Vui lòng nhập nội dung chỉ đạo xử lý của Ban Giám hiệu.' }));
      return;
    }
    setState((old) => ({ ...old, saving: true, error: '', success: '' }));
    setInstructionModal((prev) => ({ ...prev, error: '' }));
    try {
      const needsAck = ['serious', 'emergency'].includes(target.severity) && !target.acknowledgedAt && target.status !== 'closed';
      if (needsAck) {
        await api.patch(`/guard/incidents/${target._id}/acknowledge`);
      }
      await api.patch(`/guard/incidents/${target._id}/management-instruction`, { note: trimmedNote });
      setInstructionModal({ incident: null, note: '', error: '' });
      await load();
      setState((old) => ({
        ...old,
        loading: false,
        saving: false,
        success: needsAck
          ? 'Đã tiếp nhận cảnh báo và lưu chỉ đạo xử lý của Ban Giám hiệu.'
          : 'Đã lưu chỉ đạo xử lý của Ban Giám hiệu.'
      }));
    } catch (error) {
      const errMsg = error.response?.data?.message || 'Không thể lưu chỉ đạo của Ban Giám hiệu.';
      setInstructionModal((prev) => ({ ...prev, error: errMsg }));
      setState((old) => ({ ...old, saving: false, error: errMsg }));
    }
  };
  const submitHandover = async (event) => {
    event.preventDefault();
    if (state.saving) return;
    if (!handoverForm.receiverId) {
      setState((old) => ({ ...old, error: 'Vui lòng chọn bảo vệ hoặc quản lý nhận bàn giao ca.', success: '' }));
      return;
    }
    const targetReceiver = uniqueReceivers.find((r) => String(r._id) === String(handoverForm.receiverId));
    const shiftLabel = shiftText[handoverForm.shiftName] || handoverForm.shiftName;
    const confirmed = await confirmAction(
      `Xác nhận gửi biên bản bàn giao ${shiftLabel} cho ${targetReceiver?.name || 'người nhận đã chọn'}?`
    );
    if (!confirmed) return;
    if (await runAction(() => api.post('/guard/handovers', handoverForm), 'Đã lưu bàn giao ca trực.')) {
      setHandoverForm(initialHandover);
    }
  };
  const acceptHandover = async (handoverItem) => {
    const id = handoverItem?._id || handoverItem;
    if (!id || state.saving) return false;
    const shiftLabel = shiftText[handoverItem?.shiftName] || 'ca trực';
    const senderName =
      handoverItem?.handedOverBy?.profile?.fullName ||
      handoverItem?.handedOverByName ||
      'Nhân sự bàn giao ca';
    const rawReceiverId = handoverItem?.receiverId?._id || handoverItem?.receiverId || '';
    const isManagerTakeOver =
      isManager && String(rawReceiverId) !== String(storedUser._id || storedUser.id || '');
    const confirmMsg = isManagerTakeOver
      ? `Tài khoản người nhận chỉ định đã ngừng hoạt động. Xác nhận Quản lý tiếp nhận và xử lý biên bản bàn giao ${shiftLabel} từ ${senderName}?`
      : `Xác nhận ĐÃ NHẬN BÀN GIAO ${shiftLabel} từ ${senderName}?`;
    if (!(await confirmAction(confirmMsg))) return false;
    return runAction(
      () => api.patch(`/guard/handovers/${id}/accept`, { acceptanceNote: acceptanceNotes[id] || '' }),
      'Đã xác nhận nhận ca trực.'
    );
  };
  const syncOffline = useCallback(async () => {
    if (!navigator.onLine) return;
    const inspect = safeReadGuardQueue();
    if (!inspect.success) {
      setQueueState({ count: 0, error: inspect.error });
      setState((old) => ({ ...old, error: inspect.error.message }));
      return;
    }
    setQueueState({ count: inspect.queue.length, error: null });
    if (!inspect.queue.length) return;
    try {
      const result = await syncGuardQueue();
      const afterInspect = safeReadGuardQueue();
      setQueueState({ count: afterInspect.queue.length, error: afterInspect.error || (result.corrupted ? new Error(result.error) : null) });
      if (result.error && !result.inProgress) {
        setState((old) => ({ ...old, error: result.error }));
      } else if (result.synced) {
        await load();
        setState((old) => ({
          ...old,
          success: `Đã đồng bộ ${result.synced} thao tác lưu khi mất mạng.`,
          error: result.remaining?.length ? `${result.remaining.length} thao tác chưa thể đồng bộ.` : (result.storageError || '')
        }));
      }
    } catch (err) {
      setState((old) => ({ ...old, error: err.message || 'Không thể đồng bộ hàng đợi.' }));
    }
  }, [load]);
  useEffect(() => {
    const handleOnline = () => { void syncOffline(); };
    const handleStorage = (event) => {
      if (event.key && event.key.startsWith('school_guard_offline_queue_v1_')) {
        const inspect = safeReadGuardQueue();
        setQueueState({ count: inspect.queue.length, error: inspect.error });
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('storage', handleStorage);
    void syncOffline();
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('storage', handleStorage);
    };
  }, [syncOffline]);

  const summary = dashboard?.summary || {};
  const priorityCount = dashboard?.priorityIncidents?.length || 0;
  const openIncidentCount = summary.openIncidents || 0;
  const uniqueReceivers = useMemo(() => {
    const seenIds = new Set();
    const list = [];
    for (const r of receivers) {
      const id = String(r?._id || '');
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);
      list.push(r);
    }
    return list;
  }, [receivers]);
  const activeGuardOrManagerIds = useMemo(() => {
    const ids = new Set(uniqueReceivers.map((r) => String(r._id)));
    if (['guard', 'admin', 'principal'].includes(role) && (storedUser._id || storedUser.id)) {
      ids.add(String(storedUser._id || storedUser.id));
    }
    return ids;
  }, [uniqueReceivers, role, storedUser._id, storedUser.id]);
  const gateSecurityMeta = useMemo(() => {
    if (emergencyMode) {
      return { tone: 'red', title: 'CẢNH BÁO KHẨN CẤP', sub: String(emergencyMode?.level || '').toUpperCase() };
    }
    if (priorityCount > 0) {
      return { tone: 'red', title: 'Cần chú ý khẩn', sub: `${priorityCount} sự cố chờ BGH tiếp nhận` };
    }
    if (openIncidentCount > 0) {
      return { tone: 'orange', title: 'Đang theo dõi', sub: `${openIncidentCount} sự cố chưa đóng` };
    }
    return { tone: 'green', title: 'Bình thường', sub: 'Không có sự cố tồn đọng' };
  }, [emergencyMode, priorityCount, openIncidentCount]);
  const canOpenPickups = (canOperateGate || isManager) && isRouteAllowedByTenant('/pickups');
  const canOpenTimekeeping = isRouteAllowedByTenant('/timekeeping');
  const tabs = useMemo(() => [
    ['overview', isGateBoothStaff ? 'Tổng quan ca trực' : 'Tổng quan an ninh', 'grid'],
    ...(isGateBoothStaff ? [['gate', 'Đón trả tại cổng', 'attendance']] : []),
    ...(!isSupervisor ? [['visitors', 'Khách ra vào', 'users']] : []),
    ...(isGateBoothStaff ? [['deliveries', 'Giao nhận hàng', 'card']] : []),
    ['incidents', 'Sự cố an ninh', 'alertCircle'],
    ...(isGateBoothStaff ? [['handover', 'Bàn giao ca', 'clock']] : []),
    ['emergency', 'Khẩn cấp', 'shield'],
    ...(isManager ? [['reports', 'Báo cáo an ninh', 'chart']] : [])
  ], [isGateBoothStaff, isSupervisor, isManager]);

  return <AppShell title={isGateBoothStaff ? 'Trực cổng trường' : 'Giám sát An ninh & Sự cố cổng'} subtitle={isGateBoothStaff ? 'Kiểm soát khách ra vào, sự cố an ninh, xử lý khẩn cấp và bàn giao ca an toàn.' : 'Theo dõi tình hình an ninh cổng trường, khách ra vào, sự cố và cảnh báo khẩn cấp.'}>
    {state.error && <div className="form-error guard-notice">{state.error}</div>}
    {state.success && <div className="timekeeping-notice success guard-notice">{state.success}</div>}
    {liveScanBanner && (
      <div className="timekeeping-notice success guard-notice" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          <Icon name="checkCircle" size={18} />
          <div>
            <strong>Vừa ghi nhận tại cổng: {liveScanBanner.title}</strong>
            <div style={{ fontSize: 13.5, marginTop: 2 }}>{liveScanBanner.message}</div>
          </div>
        </div>
        <button type="button" className="button button-secondary" onClick={() => setLiveScanBanner(null)}>Đã rõ</button>
      </div>
    )}
    <div className="guard-live-toolbar" style={{ flexWrap: 'wrap', gap: 10 }}><span>{navigator.onLine ? (date === localDate() ? 'Dữ liệu tự cập nhật mỗi 30 giây' : 'Đang xem lịch sử — các thao tác ghi nhận chỉ áp dụng hôm nay') : 'Đang mất mạng — thao tác hợp lệ sẽ được lưu tạm trên thiết bị'}{queueState.error ? <b className="guard-offline-count error">Lỗi hàng đợi: {queueState.error.message}</b> : (queueState.count > 0 && <b className="guard-offline-count">{queueState.count} thao tác chờ đồng bộ</b>)}</span><div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginLeft: 'auto' }}><label className="guard-date-filter" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, margin: 0, fontWeight: 700, fontSize: 13 }}><span>Ngày xem</span><DatePickerInput value={date} onChange={(event) => { setDate(event.target.value); setGatePage(1); setState((old) => ({ ...old, error: '', success: '' })); }} /></label>{queueState.count > 0 && !queueState.error && <button className="button button-secondary" disabled={!navigator.onLine || state.saving} onClick={syncOffline}>Đồng bộ ngay</button>}<button className="button button-secondary" disabled={state.loading || !navigator.onLine} onClick={load}>Làm mới dữ liệu</button></div></div>
    {emergencyMode && (
      <div className="guard-global-emergency" role="region" aria-label="Cảnh báo chế độ khẩn cấp đang bật">
        <span><Icon name="alertCircle" size={20} /></span>
        <strong>KHẨN CẤP: {emergencyMode.title}</strong>
        <small>{emergencyMode.instructions}</small>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginLeft: 'auto' }}>
          <button
            type="button"
            className="button button-secondary"
            style={{ minHeight: 34, padding: '0 12px', fontSize: 12.5 }}
            onClick={() => setActiveTab('emergency')}
          >
            Xem hướng dẫn
          </button>
          {canResolveEmergency && (
            <button
              type="button"
              className="button button-primary"
              style={{ minHeight: 34, padding: '0 12px', fontSize: 12.5 }}
              onClick={() => {
                setAutoOpenEmergencyResolve(true);
                setActiveTab('emergency');
              }}
            >
              Giải tỏa báo động khẩn cấp
            </button>
          )}
        </div>
      </div>
    )}
    <nav className="guard-tabs" aria-label="Nghiệp vụ trực cổng">{tabs.map(([key, label, icon]) => <button type="button" key={key} className={activeTab === key ? 'active' : ''} onClick={() => setActiveTab(key)}><Icon name={icon} size={17} />{label}</button>)}</nav>

    {state.loading && !dashboard ? <SkeletonState label="Đang tải ca trực & nhật ký cổng..." cards={4} rows={4} /> : <>
      {activeTab === 'overview' && <div className="guard-overview">
        <section className="content-card guard-priority-panel"><div className="card-heading"><div><p className="card-kicker">CẢNH BÁO ƯU TIÊN (KHẨN CẤP & NGHIÊM TRỌNG)</p><h2>{priorityCount} sự cố khẩn/nghiêm trọng chờ quản lý tiếp nhận</h2></div><button className="button button-secondary" onClick={() => setActiveTab('incidents')}>Xem sự cố</button></div><div className="guard-priority-list">{priorityCount ? dashboard.priorityIncidents.map((item) => <article key={item._id} className={item.severity}><div><strong>{item.severity === 'emergency' ? 'KHẨN CẤP' : 'NGHIÊM TRỌNG'} · {item.location}</strong><p>{item.description}</p><small>{dateTimeText(item.createdAt)} · {item.reminderCount || 0} lần nhắc</small></div>{isManager && <button className="button button-primary" disabled={state.saving} onClick={() => openInstructionModal(item)}>Tiếp nhận & Chỉ đạo</button>}</article>) : <p>Không có cảnh báo khẩn/nghiêm trọng đang chờ tiếp nhận.</p>}</div></section>
        <section className="guard-metrics">
          <article><span className="purple"><Icon name="users" /></span><div><small>KHÁCH TRONG TRƯỜNG</small><strong>{summary.visitorsInside || 0}</strong><em>đang lưu trú</em></div></article>
          <article><span className="red"><Icon name="alertCircle" /></span><div><small>TỔNG SỰ CỐ CHƯA ĐÓNG</small><strong>{openIncidentCount}</strong><em>mọi mức độ cần xử lý</em></div></article>
          <article><span className="orange"><Icon name="clock" /></span><div><small>BÀN GIAO CA HÔM NAY</small><strong>{handovers.length || 0}</strong><em>biên bản ghi nhận</em></div></article>
          <article><span className={gateSecurityMeta.tone}><Icon name="shield" /></span><div><small>AN NINH CỔNG</small><strong>{gateSecurityMeta.title}</strong><em>{gateSecurityMeta.sub}</em></div></article>
        </section>
        <section className="guard-quick-actions content-card"><div className="card-heading"><div><p className="card-kicker">THAO TÁC NHANH</p><h2>Nhiệm vụ trực cổng</h2></div></div><div>{canOperateGate && <button onClick={() => setActiveTab('gate')}><Icon name="attendance" />Đón trả & Thẻ từ</button>}{(canOperateGate || isSupervisor) && <button onClick={() => setActiveTab('visitors')}><Icon name="users" />Đăng ký khách</button>}{canOperateGate && <button onClick={() => setActiveTab('deliveries')}><Icon name="card" />Giao nhận hàng</button>}<button onClick={() => setActiveTab('incidents')}><Icon name="alertCircle" />Báo sự cố</button><button onClick={() => setActiveTab('handover')}><Icon name="clock" />Bàn giao ca</button><button onClick={() => setActiveTab('emergency')}><Icon name="shield" />Xử lý khẩn cấp</button>{canOpenTimekeeping && <Link to="/timekeeping"><Icon name="card" />Trạm Check-in</Link>}</div></section>
        <div className="guard-overview-grid">
          <section className="content-card"><div className="card-heading"><div><p className="card-kicker">VIỆC CẦN XỬ LÝ</p><h2>Cảnh báo sự cố trong ca</h2></div><button className="button button-secondary" onClick={() => setActiveTab('incidents')}>Xem chi tiết</button></div><div className="guard-alert-list">{dashboard?.incidents?.slice(0, 5).map((item) => <button key={item._id} onClick={() => setActiveTab('incidents')}><Icon name="alertCircle" /><span><strong>{incidentCategory[item.category]}</strong><small>{item.location} · {incidentStatus[item.status]}</small></span></button>)}{!dashboard?.incidents?.length && <div className="empty-state compact">Không có sự cố nào cần xử lý.</div>}</div></section>
          <section className="content-card">
            <div className="card-heading">
              <div><p className="card-kicker">KHÁCH ĐANG Ở TRƯỜNG</p><h2>Lưu trú hiện tại</h2></div>
              <button className="button button-secondary" onClick={() => setActiveTab('visitors')}>Sổ khách</button>
            </div>
            <div className="guard-visitor-list">
              {visitors.filter((item) => item.status === 'inside').slice(0, 4).map((item) => (
                <article key={item._id} className={item.status}>
                  <div>
                    <strong>{item.fullName}</strong>
                    <small>{item.organization || 'Khách cá nhân'} · gặp {item.hostName}</small>
                  </div>
                  <div>
                    <small>Vào {dateTimeText(item.checkInAt)}</small>
                    {canOperateGate && <button className="button button-secondary" disabled={state.saving} onClick={() => checkoutVisitor(item._id)}>Xác nhận ra</button>}
                  </div>
                </article>
              ))}
              {!visitors.some((item) => item.status === 'inside') && <div className="empty-state compact">Hiện không có khách nào trong trường.</div>}
            </div>
          </section>
        </div>
      </div>}

      {activeTab === 'gate' && canOperateGate && (
        <section className="guard-workspace guard-gate-workspace">
          <article className="content-card guard-qr-panel">
            <div className="card-heading">
              <div><p className="card-kicker">THẺ TỪ HỌC SINH &amp; ĐỐI CHIẾU NGƯỜI ĐÓN</p><h2>Quẹt thẻ từ (RFID) hoặc nhập mã học sinh</h2></div>
              <span className="history-count">Đối chiếu trực tiếp máy chủ</span>
            </div>
            <div className="guard-qr-layout" style={{ gridTemplateColumns: '1fr', gap: 14 }}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = gateCardCode.trim();
                  if (clean) void resolveQr(clean);
                }}
                style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}
              >
                <input
                  value={gateCardCode}
                  disabled={state.saving || date !== localDate()}
                  onChange={(e) => setGateCardCode(e.target.value)}
                  placeholder="Chạm thẻ từ học sinh lên đầu đọc hoặc nhập mã thẻ / mã học sinh..."
                  style={{ flex: '1 1 260px', height: 42, padding: '0 14px', borderRadius: 10, border: '1.5px solid #D6C8A5', background: '#FFFFFF', fontSize: 14 }}
                />
                <button
                  type="submit"
                  className="button button-primary"
                  disabled={state.saving || date !== localDate() || !gateCardCode.trim()}
                >
                  <Icon name="card" size={16} /> Đối chiếu thẻ từ
                </button>
              </form>
              <div className="guard-qr-result">
                {qrResult?.type === 'student' && <article style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="student-avatar large">{(qrResult.student?.fullName || 'H').charAt(0)}</span>
                    <div style={{ flex: 1 }}>
                      <p className="card-kicker">HỌC SINH</p>
                      <h3>{qrResult.student.fullName}</h3>
                      <small>{qrResult.student.studentCode} · {qrResult.student.className}</small>
                      <span className={`student-status ${qrResult.student.gateStatus === 'arrival' ? 'enrolled' : 'temporarily_absent'}`}>{qrResult.student.gateStatus === 'arrival' ? 'Đang ở trường' : qrResult.student.gateStatus === 'departure' ? 'Đã rời trường' : 'Chưa ghi nhận'}</span>
                    </div>
                  </div>
                  {qrResult.student.authorizedPickers?.length > 0 && (
                    <div style={{ padding: '8px 10px', borderRadius: 10, background: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: 12.5 }}>
                      <strong style={{ display: 'block', marginBottom: 4, color: '#0F172A' }}>Người đón hợp lệ:</strong>
                      {qrResult.student.authorizedPickers.map((p, idx) => (
                        <div key={p._id || idx} style={{ marginTop: 3, color: '#334155' }}>
                          <b>{p.fullName}</b> ({p.relationship}) — SĐT: {formatMaskedLast4(p.phoneLast4)} · CCCD: {formatMaskedLast4(p.identityCardLast4)}
                          {p.isPendingApproval && (
                            <span style={{ display: 'inline-block', marginLeft: 6, padding: '1px 7px', borderRadius: 6, background: '#FEF3C7', color: '#92400E', fontWeight: 700, fontSize: 11.5 }}>
                              Người đón mới chờ duyệt — Bắt buộc đối chiếu CCCD gốc tại cổng
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {qrResult.student.gateStatus === 'not_recorded' && <button className="button button-primary" disabled={state.saving} onClick={() => recordGate(qrResult.student, 'qr')}>Ghi nhận vào trường</button>}
                    {qrResult.student.gateStatus === 'arrival' && canOpenPickups && <Link className="button button-secondary" to={`/pickups?studentId=${qrResult.student._id}`}>Kiểm tra người đón</Link>}
                  </div>
                </article>}
                {qrResult?.type === 'pickup' && <article style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="student-avatar large">{qrResult.pickup.picker?.fullName?.charAt(0)}</span>
                    <div style={{ flex: 1 }}>
                      <p className="card-kicker">NGƯỜI ĐÓN TRẺ</p>
                      <h3>{qrResult.pickup.picker?.fullName}</h3>
                      <small>Đón {qrResult.pickup.studentName} · {qrResult.pickup.className}</small>
                      <small style={{ display: 'block', marginTop: 2 }}>
                        SĐT: {formatMaskedLast4(qrResult.pickup.picker?.phone)} · CCCD: {formatMaskedLast4(qrResult.pickup.picker?.identityCardLast4)}
                      </small>
                      <span className="student-status enrolled">QR hợp lệ hôm nay</span>
                    </div>
                  </div>
                  {qrResult.pickup.isPendingPickerApproval && (
                    <div style={{ padding: '8px 12px', borderRadius: 10, background: '#FEF3C7', border: '1.5px solid #F59E0B', color: '#92400E', fontSize: 12.5, fontWeight: 800 }}>
                      Người đón mới chờ duyệt — Bắt buộc đối chiếu CCCD gốc tại cổng
                    </div>
                  )}
                  {canOpenPickups && <Link className="button button-primary" to={`/pickups?studentId=${qrResult.pickup.studentId}&qrVerified=1`}>Mở đối chiếu bàn giao</Link>}
                </article>}
                {!qrResult && <div className="empty-state compact"><span className="empty-icon"><Icon name="card" /></span><strong>Chưa có lượt quẹt thẻ từ</strong><p>Quẹt thẻ từ học sinh hoặc tra cứu theo tên bên dưới để đối chiếu người đón hợp lệ.</p></div>}
              </div>
            </div>
          </article>
          <article className="content-card guard-search-panel">
            <div className="card-heading"><div><p className="card-kicker">KIỂM SOÁT CỔNG</p><h2>Tìm học sinh</h2></div></div>
            <label className="guard-search"><Icon name="search" /><input name="guardStudentSearch" value={search} onChange={(event) => { setSearch(event.target.value); setSearchPage(1); }} placeholder="Nhập tên (có/không dấu), mã học sinh hoặc mã thẻ..." /></label>
            <div className="guard-student-results">
              {studentsLoading && students.length === 0 ? (
                <SkeletonState label="Đang tải danh sách học sinh & trạng thái cổng..." cards={0} rows={4} asCard={false} />
              ) : students.length === 0 ? (
                <div className="empty-state compact">Không tìm thấy học sinh khớp từ khóa.</div>
              ) : null}
              {students.map((student) => <article key={student._id} style={{ alignItems: 'flex-start' }}>
                <span className="student-avatar large">{(student?.fullName || 'H').charAt(0)}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{student.fullName}</strong>
                    <span
                      className={`student-status ${
                        student.gateStatus === 'arrival'
                          ? 'enrolled'
                          : student.gateStatus === 'departure'
                            ? 'withdrawn'
                            : 'temporarily_absent'
                      }`}
                    >
                      {student.gateStatusLabel ||
                        (student.gateStatus === 'arrival'
                          ? 'Đang ở trường'
                          : student.gateStatus === 'departure'
                            ? 'Đã bàn giao rời trường'
                            : 'Chưa vào trường')}
                    </span>
                  </div>
                  <small style={{ display: 'block' }}>{student.studentCode} · {student.className || 'Chưa xếp lớp'}</small>
                  {student.authorizedPickers?.length > 0 ? (
                    <div style={{ marginTop: 6, padding: '6px 9px', borderRadius: 8, background: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: 12 }}>
                      <strong style={{ display: 'block', color: '#0F172A', marginBottom: 2 }}>Người đón hợp lệ:</strong>
                      {student.authorizedPickers.map((picker, idx) => (
                        <div key={picker._id || idx} style={{ color: '#334155', lineHeight: 1.45 }}>
                          • <b>{picker.fullName}</b> ({picker.relationship}) — SĐT: {formatMaskedLast4(picker.phoneLast4)} · CCCD: {formatMaskedLast4(picker.identityCardLast4)}
                          {picker.isPendingApproval && (
                            <span style={{ display: 'inline-block', marginLeft: 6, padding: '1px 6px', borderRadius: 5, background: '#FEF3C7', color: '#92400E', fontWeight: 700, fontSize: 11 }}>
                              Chờ duyệt · Đối chiếu CCCD gốc
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <small style={{ display: 'block', marginTop: 4, color: '#64748B' }}>Chưa cập nhật người đón hợp lệ</small>
                  )}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                  {(!student.gateStatus || student.gateStatus === 'not_recorded') && (
                    <button
                      className="button button-primary"
                      disabled={state.saving || date !== localDate()}
                      onClick={() => recordGate(student)}
                    >
                      Ghi nhận vào trường
                    </button>
                  )}
                  {student.gateStatus === 'arrival' && (
                    canOpenPickups ? (
                      <Link className="button button-secondary" to={`/pickups?studentId=${student._id}`}>
                        Kiểm tra người đón
                      </Link>
                    ) : (
                      <span style={{ fontSize: 12, fontWeight: 700, color: '#15803D' }}>✓ Đã có mặt tại trường</span>
                    )
                  )}
                  {student.gateStatus === 'departure' && (
                    <span style={{ fontSize: 12, fontWeight: 700, color: '#475569' }}>
                      {student.departedAt ? `Đã về lúc ${dateTimeText(student.departedAt)}` : 'Đã rời trường'}
                    </span>
                  )}
                  {student.gateStatus === 'absent' && (
                    <span style={{ fontSize: 12, fontWeight: 700, color: '#B45309' }}>
                      {student.gateStatusLabel || 'Báo nghỉ hôm nay'}
                    </span>
                  )}
                </div>
              </article>)}
            </div>
            <div className="guard-live-toolbar">
              <span>{studentPagination.total} học sinh · Trang {searchPage}/{studentPagination.totalPages}</span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="button button-secondary" disabled={searchPage <= 1} onClick={() => setSearchPage(searchPage - 1)}>Trang trước</button>
                <button className="button button-secondary" disabled={searchPage >= studentPagination.totalPages} onClick={() => setSearchPage(searchPage + 1)}>Trang sau</button>
              </div>
            </div>
          </article>
          <article className="content-card">
            <div className="card-heading"><div><p className="card-kicker">NHẬT KÝ CỔNG</p><h2>{gateEvents.length} lượt ngày {formatVietnamDate(date)}</h2></div></div>
            <div className="guard-log-list">
              {gateEvents.length ? gateEvents.slice((gatePage - 1) * 10, gatePage * 10).map((item) => <article key={item._id}>
                <span className={`guard-event-icon ${item.direction}`}><Icon name={item.direction === 'arrival' ? 'arrowRight' : 'logout'} /></span>
                <div><strong>{item.studentName}</strong><small>{item.className} · {item.recordedByName}</small></div>
                <span><b>{item.direction === 'arrival' ? 'Vào trường' : 'Rời trường'}</b><small>{dateTimeText(item.occurredAt)}</small></span>
              </article>) : <div className="empty-state compact">Chưa có sự kiện qua cổng.</div>}
            </div>
            <StudentPagination total={gateEvents.length} page={gatePage} onChange={setGatePage} label="lượt qua cổng" />
          </article>
        </section>
      )}

      {activeTab === 'visitors' && <section className="guard-workspace">
        {canOperateGate && <form className="content-card student-form guard-form" onSubmit={submitVisitor}><div className="card-heading"><div><p className="card-kicker">KHÁCH VÀO TRƯỜNG</p><h2>Đăng ký lượt khách</h2></div></div>{state.error && <div className="form-error guard-inline-message">{state.error}</div>}{state.success && <div className="timekeeping-notice success guard-inline-message">{state.success}</div>}<div className="student-form-grid"><label>Họ và tên *<input value={visitorForm.fullName} onChange={(event) => setVisitorForm({ ...visitorForm, fullName: event.target.value })} maxLength="120" required /></label><label>Số điện thoại<input value={visitorForm.phone} onChange={(event) => setVisitorForm({ ...visitorForm, phone: event.target.value })} placeholder="VD: 0912345678" /></label><label>Đơn vị<input value={visitorForm.organization} onChange={(event) => setVisitorForm({ ...visitorForm, organization: event.target.value })} /></label><label>Người cần gặp *<input value={visitorForm.hostName} onChange={(event) => setVisitorForm({ ...visitorForm, hostName: event.target.value })} required /></label><label className="form-wide">Mục đích *<input value={visitorForm.purpose} onChange={(event) => setVisitorForm({ ...visitorForm, purpose: event.target.value })} required /></label><label>Khu vực được phép đến<input value={visitorForm.allowedArea} onChange={(event) => setVisitorForm({ ...visitorForm, allowedArea: event.target.value })} /></label><label>Số thẻ khách<input value={visitorForm.badgeNumber} onChange={(event) => setVisitorForm({ ...visitorForm, badgeNumber: event.target.value })} /></label><label>4 số cuối giấy tờ<input value={visitorForm.identityLast4} maxLength="4" onChange={(event) => setVisitorForm({ ...visitorForm, identityLast4: event.target.value.replace(/\D/g, '') })} /></label><label>Biển số xe<input value={visitorForm.vehiclePlate} onChange={(event) => setVisitorForm({ ...visitorForm, vehiclePlate: event.target.value })} /></label></div><div className="form-actions"><button className="button button-primary" disabled={state.saving}>Ghi nhận khách vào</button></div></form>}
        <article className="content-card"><div className="card-heading"><div><p className="card-kicker">SỔ KHÁCH HÔM NAY</p><h2>{visitors.filter((item) => item.status === 'inside').length} khách đang ở trường</h2></div></div><div className="guard-visitor-list">{visitors.length ? visitors.map((item) => <article key={item._id} className={item.status}><div><strong>{item.fullName}</strong><small>{item.organization || 'Khách cá nhân'} · gặp {item.hostName}</small><p>{item.purpose}</p></div><div><span className={`student-status ${item.status === 'inside' ? 'temporarily_absent' : 'enrolled'}`}>{item.status === 'inside' ? 'Đang ở trường' : 'Đã rời trường'}</span><small>Vào {dateTimeText(item.checkInAt)}{item.checkOutAt ? ` · Ra ${dateTimeText(item.checkOutAt)}` : ''}</small>{item.status === 'inside' && canOperateGate && <button className="button button-secondary" disabled={state.saving} onClick={() => checkoutVisitor(item._id)}>Xác nhận rời trường</button>}</div></article>) : <div className="empty-state compact">Chưa có khách trong ngày.</div>}</div></article>
      </section>}

      {activeTab === 'deliveries' && canOperateGate && <GuardDeliveryPanel date={date} onOfflineQueued={() => { const ins = safeReadGuardQueue(); setQueueState({ count: ins.queue.length, error: ins.error }); }} />}

      {activeTab === 'emergency' && (
        <GuardEmergencyPanel
          autoOpenResolve={autoOpenEmergencyResolve}
          onConsumeAutoOpen={() => setAutoOpenEmergencyResolve(false)}
          onChanged={async (msg) => {
            await load();
            if (msg) {
              setState((old) => ({ ...old, error: '', success: msg }));
            }
          }}
        />
      )}

      {activeTab === 'reports' && isManager && <GuardReportPanel />}

      {activeTab === 'incidents' && (
        <section className="guard-workspace guard-incident-workspace">
          {canOperateGate && (
            <div className="guard-workspace-column">
              <form className="content-card student-form guard-form" onSubmit={submitIncident}>
                <div className="card-heading">
                  <div>
                    <p className="card-kicker">AN NINH TRƯỜNG HỌC</p>
                    <h2>Ghi nhận sự cố mới</h2>
                  </div>
                </div>
                {state.error && <div className="form-error guard-inline-message">{state.error}</div>}
                {state.success && <div className="timekeeping-notice success guard-inline-message">{state.success}</div>}
                <div className="student-form-grid">
                  <label>
                    Loại sự cố
                    <select
                      value={incidentForm.category}
                      onChange={(event) => setIncidentForm({ ...incidentForm, category: event.target.value })}
                    >
                      {Object.entries(incidentCategory).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Mức độ
                    <select
                      value={incidentForm.severity}
                      onChange={(event) => setIncidentForm({ ...incidentForm, severity: event.target.value })}
                    >
                      <option value="normal">Thông thường</option>
                      <option value="serious">Nghiêm trọng</option>
                      <option value="emergency">Khẩn cấp</option>
                    </select>
                  </label>
                  <label className="form-wide">
                    Vị trí *
                    <input
                      value={incidentForm.location}
                      onChange={(event) => setIncidentForm({ ...incidentForm, location: event.target.value })}
                      required
                    />
                  </label>
                  <label className="form-wide">
                    Nội dung *
                    <textarea
                      value={incidentForm.description}
                      onChange={(event) => setIncidentForm({ ...incidentForm, description: event.target.value })}
                      maxLength="2000"
                      required
                    />
                  </label>
                  <label className="form-wide">
                    Biện pháp đã thực hiện
                    <textarea
                      value={incidentForm.actionTaken}
                      onChange={(event) => setIncidentForm({ ...incidentForm, actionTaken: event.target.value })}
                      maxLength="1000"
                    />
                  </label>
                </div>
                <div className="form-actions">
                  <button
                    className={`button ${incidentForm.severity === 'emergency' ? 'button-danger' : 'button-primary'}`}
                    disabled={state.saving}
                  >
                    {state.saving ? 'Đang gửi...' : 'Gửi báo cáo sự cố'}
                  </button>
                </div>
              </form>
            </div>
          )}

          <div className="guard-workspace-column">
            <article className="content-card">
              <div className="card-heading" style={{ flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <p className="card-kicker">THEO DÕI & CHỈ ĐẠO XỬ LÝ</p>
                  <h2>
                    {incidents.filter((item) => item.status !== 'closed').length} sự cố đang mở
                  </h2>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`button ${incidentFilter === 'open' ? 'button-primary' : 'button-secondary'}`}
                    style={{ minHeight: 34, padding: '0 12px', fontSize: 12.5 }}
                    onClick={() => setIncidentFilter('open')}
                  >
                    Chưa đóng ({incidents.filter((i) => i.status !== 'closed').length})
                  </button>
                  <button
                    type="button"
                    className={`button ${incidentFilter === 'all' ? 'button-primary' : 'button-secondary'}`}
                    style={{ minHeight: 34, padding: '0 12px', fontSize: 12.5 }}
                    onClick={() => setIncidentFilter('all')}
                  >
                    Tất cả ({incidents.length})
                  </button>
                </div>
              </div>

              {(() => {
                const displayedIncidents = incidents
                  .filter((item) => (incidentFilter === 'open' ? item.status !== 'closed' : true))
                  .sort((a, b) => {
                    const aUrgent = ['serious', 'emergency'].includes(a.severity) && !a.acknowledgedAt && a.status !== 'closed' ? 1 : 0;
                    const bUrgent = ['serious', 'emergency'].includes(b.severity) && !b.acknowledgedAt && b.status !== 'closed' ? 1 : 0;
                    return bUrgent - aUrgent;
                  });

                if (!displayedIncidents.length) {
                  return (
                    <div className="guard-empty-note spacious">
                      <Icon name="shield" size={20} />
                      <span>
                        <strong>{incidentFilter === 'open' ? 'Không có sự cố đang mở' : 'Chưa có sự cố được ghi nhận'}</strong>
                        <small>Mọi sự cố an ninh mới phát sinh và chỉ đạo của Ban Giám hiệu sẽ hiển thị tập trung tại đây.</small>
                      </span>
                    </div>
                  );
                }

                return (
                  <div className="guard-incident-list">
                    {displayedIncidents.map((item) => {
                      const isExpanded = expandedIncidentId === item._id;
                      const needsManagerAck = ['serious', 'emergency'].includes(item.severity) && !item.acknowledgedAt && item.status !== 'closed';
                      return (
                        <article key={item._id} className={item.severity}>
                          <header>
                            <div>
                              <span>{incidentCategory[item.category]}</span>
                              <strong>{item.location}</strong>
                            </div>
                            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                              {needsManagerAck && (
                                <span
                                  style={{
                                    padding: '2px 8px',
                                    borderRadius: 999,
                                    background: '#FEE2E2',
                                    color: '#991B1B',
                                    fontSize: 11.5,
                                    fontWeight: 800
                                  }}
                                >
                                  Chờ BGH tiếp nhận
                                </span>
                              )}
                              <span className={`guard-severity ${item.severity}`}>
                                {item.severity === 'normal' ? 'Thông thường' : item.severity === 'serious' ? 'Nghiêm trọng' : 'Khẩn cấp'}
                              </span>
                            </div>
                          </header>

                          <p>{item.description}</p>
                          {item.actionTaken && (
                            <p style={{ fontSize: 13, color: '#334155', margin: '4px 0 0' }}>
                              <strong>Biện pháp ban đầu:</strong> {item.actionTaken}
                            </p>
                          )}
                          {item.resolutionNote && (
                            <p style={{ fontSize: 13, color: '#14532D', margin: '4px 0 0' }}>
                              <strong>Kết quả xử lý:</strong> {item.resolutionNote}
                            </p>
                          )}
                          {item.acknowledgedAt && (
                            <small style={{ display: 'block', marginTop: 4, color: '#0369A1', fontWeight: 600 }}>
                              ✓ {item.acknowledgedByName} đã tiếp nhận lúc {dateTimeText(item.acknowledgedAt)}
                            </small>
                          )}

                          {Array.isArray(item.managementNotes) && item.managementNotes.length > 0 && (
                            <div
                              style={{
                                marginTop: 8,
                                padding: '8px 12px',
                                borderRadius: 10,
                                background: '#EFFBD9',
                                border: '1px solid #AEDD7A',
                                display: 'grid',
                                gap: 6
                              }}
                            >
                              <strong style={{ fontSize: 12.5, color: '#166534' }}>
                                Chỉ đạo của Ban Giám hiệu ({item.managementNotes.length}):
                              </strong>
                              {item.managementNotes.map((mn, idx) => (
                                <div key={mn._id || idx} style={{ fontSize: 13, color: '#0F172A' }}>
                                  <div>{mn.note}</div>
                                  <small style={{ color: '#475569' }}>
                                    {mn.authorName} · {dateTimeText(mn.createdAt)}
                                  </small>
                                </div>
                              ))}
                            </div>
                          )}

                          <footer style={{ flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                            <small>
                              {dateTimeText(item.createdAt)} · {item.reportedByName}
                            </small>
                            <span>{incidentStatus[item.status]}</span>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginLeft: 'auto' }}>
                              {isManager && item.status !== 'closed' && (
                                <button
                                  type="button"
                                  className="button button-primary"
                                  style={{ minHeight: 32, padding: '0 10px', fontSize: 12.5 }}
                                  disabled={state.saving}
                                  onClick={() => openInstructionModal(item)}
                                >
                                  {needsManagerAck ? 'Tiếp nhận & Chỉ đạo' : 'Chỉ đạo xử lý'}
                                </button>
                              )}
                              {canOperateGate && item.status !== 'closed' && (
                                <button
                                  type="button"
                                  className="button button-secondary"
                                  style={{ minHeight: 32, padding: '0 10px', fontSize: 12.5 }}
                                  disabled={state.saving}
                                  onClick={() => setExpandedIncidentId((curr) => (curr === item._id ? '' : item._id))}
                                >
                                  {isExpanded ? 'Thu gọn' : 'Cập nhật xử lý'}
                                </button>
                              )}
                            </div>
                          </footer>

                          {isExpanded && item.status !== 'closed' && (
                            <div className="guard-resolution" style={{ marginTop: 10 }}>
                              <label>
                                Ghi chú kết quả xử lý / bàn giao
                                <textarea
                                  maxLength={1000}
                                  value={incidentNotes[item._id] ?? item.resolutionNote ?? ''}
                                  onChange={(event) =>
                                    setIncidentNotes((old) => ({ ...old, [item._id]: event.target.value }))
                                  }
                                  placeholder="Nhập tình hình xử lý thực tế tại hiện trường..."
                                />
                              </label>
                              <div className="form-actions" style={{ gap: 8 }}>
                                {item.status === 'open' && (
                                  <button
                                    type="button"
                                    className="button button-secondary"
                                    disabled={state.saving}
                                    onClick={() => changeIncident(item._id, 'in_progress', item)}
                                  >
                                    Nhận xử lý
                                  </button>
                                )}
                                {item.status !== 'handed_over' && (
                                  <button
                                    type="button"
                                    className="button button-secondary"
                                    disabled={state.saving}
                                    onClick={() => changeIncident(item._id, 'handed_over', item)}
                                  >
                                    Bàn giao quản lý
                                  </button>
                                )}
                                {isManager && (
                                  <button
                                    type="button"
                                    className="button button-primary"
                                    disabled={state.saving || needsManagerAck}
                                    title={needsManagerAck ? 'Cần bấm Tiếp nhận & Chỉ đạo trước khi đóng sự cố nghiêm trọng/khẩn cấp' : ''}
                                    onClick={() => changeIncident(item._id, 'closed', item)}
                                  >
                                    Đóng sự cố
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                );
              })()}
            </article>
          </div>
        </section>
      )}

      {activeTab === 'handover' && <section className="guard-workspace">
        {canOperateGate && <form className="content-card student-form guard-form" onSubmit={submitHandover}><div className="card-heading"><div><p className="card-kicker">KẾT THÚC CA TRỰC</p><h2>Lập biên bản bàn giao</h2></div></div>{state.error && <div className="form-error guard-inline-message">{state.error}</div>}{state.success && <div className="timekeeping-notice success guard-inline-message">{state.success}</div>}<div className="guard-handover-snapshot"><span><small>Khách còn trong trường</small><strong>{summary.visitorsInside || 0}</strong></span><span><small>Tổng sự cố chưa đóng (mọi mức độ)</small><strong>{summary.openIncidents || 0}</strong></span></div><div className="student-form-grid"><label>Ca trực<select value={handoverForm.shiftName} onChange={(event) => setHandoverForm({ ...handoverForm, shiftName: event.target.value })}><option value="morning">Ca sáng</option><option value="afternoon">Ca chiều</option><option value="evening">Ca tối</option></select></label><label>Người nhận bàn giao *<select value={handoverForm.receiverId} onChange={(event) => setHandoverForm({ ...handoverForm, receiverId: event.target.value })} required><option value="">Chọn bảo vệ hoặc quản lý</option>{uniqueReceivers.map((receiver) => <option key={receiver._id} value={receiver._id}>{receiver.name} · {receiver.role === 'guard' ? 'Bảo vệ' : receiver.role === 'principal' ? 'Hiệu trưởng' : 'Admin'}</option>)}</select><small>Quản lý có thể nhận bàn giao khi chưa có bảo vệ ca sau.</small></label><label className="form-wide">Chìa khóa và thiết bị<textarea value={handoverForm.keysAndEquipment} onChange={(event) => setHandoverForm({ ...handoverForm, keysAndEquipment: event.target.value })} /></label><label className="form-wide">Ghi chú cần tiếp tục xử lý<textarea value={handoverForm.notes} onChange={(event) => setHandoverForm({ ...handoverForm, notes: event.target.value })} /></label></div><div className="form-actions"><button className="button button-primary" disabled={state.saving || !uniqueReceivers.length}>Gửi bàn giao ca</button></div></form>}
        <article className="content-card"><div className="card-heading"><div><p className="card-kicker">LỊCH SỬ BÀN GIAO</p><h2>{handovers.length} biên bản trong ngày</h2></div></div><div className="guard-handover-list">{handovers.length ? handovers.map((item) => {
          const currentUid = String(storedUser._id || storedUser.id || '');
          const rawSenderId = String(item.handedOverBy?._id || item.handedOverBy || '');
          const rawReceiverId = String(item.receiverId?._id || item.receiverId || '');
          const senderName = item.handedOverBy?.profile?.fullName || item.handedOverByName || 'Nhân sự đã lưu trữ';
          const receiverName = item.receiverId?.profile?.fullName || item.receiverName || 'Người nhận đã lưu trữ';
          const isSenderRevoked = Boolean(
            (item.handedOverByStatus && item.handedOverByStatus !== 'active') ||
              (item.handedOverBy?.status && item.handedOverBy.status !== 'active') ||
              (!state.loading && rawSenderId && activeGuardOrManagerIds.size > 0 && !activeGuardOrManagerIds.has(rawSenderId))
          );
          const isReceiverRevoked = Boolean(
            (item.receiverStatus && item.receiverStatus !== 'active') ||
              (item.receiverId?.status && item.receiverId.status !== 'active') ||
              item.receiverRevoked ||
              (!state.loading && rawReceiverId && activeGuardOrManagerIds.size > 0 && !activeGuardOrManagerIds.has(rawReceiverId))
          );
          const isDesignatedReceiver = Boolean(rawReceiverId) && rawReceiverId === currentUid;
          const canManagerOverride = isManager && rawSenderId !== currentUid && (!rawReceiverId || isReceiverRevoked);
          const canAcceptHandover = item.status === 'pending' && (isDesignatedReceiver || canManagerOverride);

          return (
            <article key={item._id}>
              <header>
                <strong>{shiftText[item.shiftName] || item.shiftName}</strong>
                <span>{item.status === 'accepted' ? `Đã nhận ${dateTimeText(item.acceptedAt)}` : rawReceiverId ? 'Chờ nhận ca' : 'Biên bản cũ'} · {dateTimeText(item.handedOverAt)}</span>
              </header>
              <p>
                <b>{senderName}</b>
                {isSenderRevoked && <small style={{ marginLeft: 4, color: '#b91c1c', fontWeight: 700 }}>(TK đã thu hồi)</small>} bàn giao cho{' '}
                <b>{receiverName}</b>
                {isReceiverRevoked && <small style={{ marginLeft: 4, color: '#b91c1c', fontWeight: 700 }}>(TK đã thu hồi)</small>}
              </p>
              <div><span>{item.visitorsRemaining} khách</span><span>{item.openIncidents} sự cố</span></div>
              <details>
                <summary>Chi tiết tại thời điểm bàn giao</summary>
                <p>Chìa khóa / thiết bị: {item.keysAndEquipment || 'Chưa ghi chú'}</p>
                {item.visitorsSnapshot?.map((visitor) => <p key={visitor.visitorId}>Khách: {visitor.fullName} · gặp {visitor.hostName}</p>)}
                {item.incidentsSnapshot?.map((incident) => <p key={incident.incidentId}>Sự cố: {incident.location} · {incident.description}</p>)}
              </details>
              {item.acceptanceNote && <small>Người nhận ghi chú: {item.acceptanceNote}</small>}
              {canAcceptHandover && (
                <div className="guard-acceptance">
                  {canManagerOverride && !isDesignatedReceiver && (
                    <small style={{ display: 'block', marginBottom: 6, color: '#b45309', fontWeight: 700 }}>
                      Tài khoản người nhận chỉ định không còn hoạt động — Ban Giám hiệu / Quản trị viên có thể tiếp nhận thay biên bản này.
                    </small>
                  )}
                  <label>
                    Ghi chú khi nhận ca
                    <textarea
                      maxLength={500}
                      value={acceptanceNotes[item._id] || ''}
                      onChange={(event) => setAcceptanceNotes((old) => ({ ...old, [item._id]: event.target.value }))}
                    />
                  </label>
                  <button type="button" className="button button-primary" disabled={state.saving} onClick={() => acceptHandover(item)}>
                    {state.saving ? 'Đang xác nhận...' : 'Xác nhận đã nhận ca'}
                  </button>
                </div>
              )}
              {item.notes && <small>{item.notes}</small>}
            </article>
          );
        }) : <div className="empty-state compact">Chưa có biên bản bàn giao trong ngày.</div>}</div></article>
      </section>}
    </>}

    {instructionModal.incident &&
      createPortal(
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bgh-instruction-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !state.saving) {
              setInstructionModal({ incident: null, note: '', error: '' });
            }
          }}
        >
          <form
            className="content-card student-form"
            style={{ width: 'min(540px, calc(100% - 28px))' }}
            onSubmit={submitManagementInstruction}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="card-heading">
              <div>
                <p className="card-kicker">TIẾP NHẬN & ĐIỀU HÀNH AN NINH</p>
                <h2 id="bgh-instruction-modal-title">Chỉ đạo xử lý của Ban Giám hiệu</h2>
                <p>
                  {incidentCategory[instructionModal.incident.category]} · {instructionModal.incident.location}
                </p>
              </div>
              <button
                type="button"
                className="button button-secondary modal-close-btn"
                aria-label="Đóng hộp thoại"
                disabled={state.saving}
                onClick={() => setInstructionModal({ incident: null, note: '', error: '' })}
              >
                <Icon name="close" size={18} />
              </button>
            </div>

            <div style={{ padding: '0 22px', fontSize: 13.5, color: '#334155' }}>
              <strong>Nội dung sự cố:</strong> {instructionModal.incident.description}
            </div>

            {instructionModal.error && (
              <div className="form-error" role="alert" style={{ margin: '12px 22px 0' }}>
                {instructionModal.error}
              </div>
            )}

            <div className="student-form-grid">
              <label className="form-wide">
                Nội dung chỉ đạo xử lý *
                <textarea
                  rows={4}
                  maxLength={1000}
                  required
                  value={instructionModal.note}
                  onChange={(e) => setInstructionModal((prev) => ({ ...prev, note: e.target.value, error: '' }))}
                  placeholder="Ví dụ: Yêu cầu bảo vệ lập biên bản sự việc, kiểm tra camera cổng chính và báo cáo kết quả cho Hiệu trưởng..."
                />
              </label>
            </div>

            <div className="form-actions">
              <button
                type="button"
                className="button button-secondary"
                disabled={state.saving}
                onClick={() => setInstructionModal({ incident: null, note: '', error: '' })}
              >
                Hủy
              </button>
              <button type="submit" className="button button-primary" disabled={state.saving}>
                {state.saving ? 'Đang lưu chỉ đạo...' : 'Xác nhận tiếp nhận & Gửi chỉ đạo'}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}
  </AppShell>;
}
