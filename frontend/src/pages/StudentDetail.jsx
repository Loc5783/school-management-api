import { useCallback, useEffect, useRef, useState } from 'react';
import { confirmAction } from '../utils/confirmDialog';
import { createPortal } from 'react-dom';
import { Link, useLocation, useParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import PageBackBar from '../components/PageBackBar';
import { ForbiddenPage, NotFoundPage } from '../components/routing/RouteStatusPages';
import EnrollmentStandardWarnings from '../components/students/EnrollmentStandardWarnings';
import { evaluateStudentEnrollmentWarnings } from '../utils/preschoolEnrollmentStandards';
import Icon from '../components/Icon';
import StudentRfidAssignModal from '../components/timekeeping/StudentRfidAssignModal';
import MonthPickerInput from '../components/ui/MonthPickerInput';
import {
  changeStudentStatus,
  deleteStudent,
  getStudent,
  transferStudentClassroom,
  getStudentTransferHistory,
  saveGrowthRecord,
  deleteGrowthRecord,
  addVaccinationRecord,
  deleteVaccinationRecord
} from '../api/students';
import { getVietnamToday } from '../utils/dateHelpers';
import api from '../api/axiosConfig';
import { generateClientId, getStoredUser } from '../utils/storage';
import { formatPickerRelationLabel } from '../utils/preschoolOptions';
import {
  HEALTH_DECLARATION_STATUS,
  getEffectiveStudentAllergies,
  getEffectiveStudentDisease,
  hasRealDietaryRestriction,
  normalizeDietaryDeclaration,
  resolveStudentHealthStatuses
} from '../utils/healthDeclarationNormalizer';
import { formatSingleAllergyDisplay } from '../utils/allergenFormatter';

const labels = { pending_admission: 'Chờ nhập học', enrolled: 'Đang theo học', temporarily_absent: 'Tạm nghỉ', withdrawn: 'Đã thôi học', transferred: 'Đã chuyển trường', graduated: 'Đã tốt nghiệp' };
const transitions = { pending_admission: ['enrolled', 'withdrawn'], enrolled: ['temporarily_absent', 'withdrawn', 'transferred', 'graduated'], temporarily_absent: ['enrolled', 'withdrawn', 'transferred'], withdrawn: [], transferred: [], graduated: [] };

const isIndeterminateError = (err) => {
  if (!err) return false;
  if (!err.response) return true;
  if (err.code === 'ECONNABORTED') return true;
  if ([502, 503, 504].includes(err.response.status)) return true;
  const msg = String(err.response.data?.message || '');
  if (err.response.status === 409 && msg.includes('đang được xử lý')) {
    return true;
  }
  return false;
};

const getCanonicalTransferPayload = (data) => ({
  toClassroomId: String(data.toClassroomId || ''),
  reason: String(data.reason || '').trim(),
  effectiveDate: String(data.effectiveDate || '').slice(0, 10)
});

const isSameTransferPayload = (p1, p2) => {
  if (!p1 || !p2) return false;
  return (
    p1.toClassroomId === p2.toClassroomId &&
    p1.reason === p2.reason &&
    p1.effectiveDate === p2.effectiveDate
  );
};

export default function StudentDetail() {
  const { id } = useParams();
  const location = useLocation();
  const backToListUrl =
    typeof location.state?.returnTo === 'string' && location.state.returnTo.startsWith('/')
      ? location.state.returnTo
      : '/students';
  const [student, setStudent] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [status, setStatus] = useState('');
  const [classes, setClasses] = useState([]);
  const [transferHistory, setTransferHistory] = useState([]);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferKey, setTransferKey] = useState(() => generateClientId());
  const [transferForm, setTransferForm] = useState(() => ({
    toClassroomId: '',
    reason: '',
    effectiveDate: getVietnamToday()
  }));
  const [transferring, setTransferring] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [transferError, setTransferError] = useState('');
  const [indeterminateOp, setIndeterminateOp] = useState(null);
  const [accessBlockStatus, setAccessBlockStatus] = useState(0);

  // Lifecycle, operation identity, and route tracking refs
  const transferringRef = useRef(false);
  const refreshingRef = useRef(false);
  const activeRefreshOpIdRef = useRef(null);
  const indeterminateOpRef = useRef(null);
  const loadSeqRef = useRef(0);
  const routeGenRef = useRef(0);
  const activeRouteIdRef = useRef(id);
  const activeTransferOpIdRef = useRef(null);
  const isMountedRef = useRef(true);
  const lastSubmittedPayloadRef = useRef(null);

  const role = getStoredUser()?.role || '';
  const manager = ['admin', 'principal'].includes(role);
  const canTransfer = ['admin', 'hr', 'principal'].includes(role);
  const canAssignRfidCard = ['admin', 'hr', 'principal'].includes(role);
  const canUpdateHealth = ['admin', 'principal', 'teacher'].includes(role);
  const [showRfidModal, setShowRfidModal] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);
  const [deletingStudent, setDeletingStudent] = useState(false);
  const [statusReasonModal, setStatusReasonModal] = useState(null);

  const currentYearMonth = getVietnamToday().slice(0, 7);
  const [growthForm, setGrowthForm] = useState({ month: currentYearMonth, weightKg: '', heightCm: '', note: '' });
  const [savingGrowth, setSavingGrowth] = useState(false);
  const [deletingGrowthId, setDeletingGrowthId] = useState('');
  const [vaxForm, setVaxForm] = useState({ vaccineName: '', doseNumber: 1, vaccinatedDate: getVietnamToday(), status: 'completed', facility: '', note: '' });
  const [savingVax, setSavingVax] = useState(false);
  const [deletingVaxId, setDeletingVaxId] = useState('');

  // Synchronize route generation and active route id
  useEffect(() => {
    isMountedRef.current = true;
    routeGenRef.current += 1;
    activeRouteIdRef.current = id;
    indeterminateOpRef.current = null;
    activeRefreshOpIdRef.current = null;
    refreshingRef.current = false;
    lastSubmittedPayloadRef.current = null;
    return () => {
      isMountedRef.current = false;
      routeGenRef.current += 1;
    };
  }, [id]);

  // Reset transfer modal state and indeterminate operation whenever route id changes
  const [prevId, setPrevId] = useState(id);
  if (prevId !== id) {
    setPrevId(id);
    setShowTransferModal(false);
    setStatusReasonModal(null);
    setTransferError('');
    setAccessBlockStatus(0);
    setIndeterminateOp(null);
    setRefreshing(false);
    setTransferKey(generateClientId());
    setTransferForm({
      toClassroomId: '',
      reason: '',
      effectiveDate: getVietnamToday()
    });
  }

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    const requestedId = id;
    const requestedGen = routeGenRef.current;

    try {
      // [P1-2] Tải hồ sơ gốc của học sinh TRƯỚC: nếu ngoài phạm vi lớp (403) hoặc không tồn tại (404)
      // thì dừng ngay lập tức, tuyệt đối không gọi thêm các API phụ (lịch sử chuyển lớp, danh sách lớp...).
      const studentRes = await getStudent(requestedId);

      const [historySettled, classSettled] = await Promise.allSettled([
        getStudentTransferHistory(requestedId),
        canTransfer ? api.get('/classrooms') : Promise.resolve({ data: { data: [] } })
      ]);

      const isCurrent =
        isMountedRef.current &&
        seq === loadSeqRef.current &&
        routeGenRef.current === requestedGen &&
        activeRouteIdRef.current === requestedId;

      if (!isCurrent) {
        return { student: null, transferHistory: [], classes: [], cancelled: true };
      }

      const data = studentRes.data?.data;
      setAccessBlockStatus(0);
      setError('');
      setStudent(data);
      if (data?.status) {
        setStatus(transitions[data.status]?.[0] || data.status);
      }
      const resolvedHistory =
        historySettled.status === 'fulfilled' ? historySettled.value?.data?.data || [] : [];
      const resolvedClasses =
        classSettled.status === 'fulfilled' ? classSettled.value?.data?.data || [] : [];
      setTransferHistory(resolvedHistory);
      if (canTransfer) {
        setClasses(resolvedClasses);
      }

      return {
        student: data,
        transferHistory: resolvedHistory,
        classes: resolvedClasses
      };
    } catch (err) {
      const isCurrent =
        isMountedRef.current &&
        seq === loadSeqRef.current &&
        routeGenRef.current === requestedGen &&
        activeRouteIdRef.current === requestedId;

      if (isCurrent) {
        const httpStatus = err.response?.status || 0;
        if (httpStatus === 403 || httpStatus === 404) {
          setAccessBlockStatus(httpStatus);
          setStudent(null);
        }
        setError(err.response?.data?.message || 'Không thể tải hồ sơ học sinh.');
      }
      throw err;
    }
  }, [id, canTransfer]);

  useEffect(() => {
    const timer = setTimeout(() => {
      load().catch(() => { });
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (!showTransferModal && !statusReasonModal) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (showTransferModal && !transferring && !refreshing) {
          setShowTransferModal(false);
        }
        if (statusReasonModal && !savingStatus && !deletingStudent) {
          setStatusReasonModal(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [showTransferModal, transferring, refreshing, statusReasonModal, savingStatus, deletingStudent]);

  const DEFAULT_REASON_BY_STATUS = {
    temporarily_absent: 'Gia đình xin bảo lưu / tạm nghỉ học ngắn hạn',
    withdrawn: 'Hồ sơ ngừng theo học theo đề nghị gia đình',
    transferred: 'Học sinh chuyển trường theo nơi cư trú của gia đình',
    graduated: 'Hoàn thành chương trình mẫu giáo cuối cấp'
  };

  const REASON_PRESETS_BY_STATUS = {
    temporarily_absent: [
      'Gia đình xin bảo lưu / tạm nghỉ học ngắn hạn',
      'Nghỉ điều trị sức khỏe dài ngày theo chỉ định bác sĩ',
      'Theo gia đình đi công tác xa tạm thời'
    ],
    withdrawn: [
      'Hồ sơ ngừng theo học theo đề nghị gia đình',
      'Gia đình thay đổi kế hoạch gửi trẻ',
      'Ngừng theo học và đã quyết toán học phí'
    ],
    transferred: [
      'Học sinh chuyển trường theo nơi cư trú của gia đình',
      'Chuyển sang cơ sở giáo dục khác theo nguyện vọng phụ huynh'
    ],
    graduated: [
      'Hoàn thành chương trình mẫu giáo 5–6 tuổi để vào lớp 1'
    ]
  };

  const saveStatus = async () => {
    if (savingStatus || deletingStudent) return;
    if (['temporarily_absent', 'withdrawn', 'transferred', 'graduated'].includes(status)) {
      setStatusReasonModal({
        mode: 'status',
        targetStatus: status,
        reason: DEFAULT_REASON_BY_STATUS[status] || '',
        modalError: ''
      });
      return;
    }
    setSavingStatus(true);
    setError('');
    try {
      await changeStudentStatus(id, { status, effectiveDate: new Date().toISOString() });
      setNotice('Đã cập nhật trạng thái hồ sơ học sinh.');
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Không thể đổi trạng thái.');
    } finally {
      setSavingStatus(false);
    }
  };

  const submitStatusReasonModal = async (event) => {
    event.preventDefault();
    if (!statusReasonModal || savingStatus || deletingStudent) return;
    const cleanReason = String(statusReasonModal.reason || '').trim();
    if (!cleanReason) {
      setStatusReasonModal((curr) => ({
        ...curr,
        modalError: 'Vui lòng nhập lý do chuyển trạng thái để lưu lịch sử hồ sơ.'
      }));
      return;
    }

    const isDeleteMode = statusReasonModal.mode === 'delete';
    const targetStatus = statusReasonModal.targetStatus;
    if (isDeleteMode) setDeletingStudent(true);
    else setSavingStatus(true);
    setError('');

    try {
      if (isDeleteMode) {
        await deleteStudent(id, cleanReason);
        setNotice('Đã chuyển hồ sơ học sinh sang trạng thái thôi học và dọn sạch các liên kết chờ.');
      } else {
        await changeStudentStatus(id, {
          status: targetStatus,
          reason: cleanReason,
          effectiveDate: new Date().toISOString()
        });
        setNotice(`Đã chuyển trạng thái hồ sơ học sinh sang "${labels[targetStatus] || targetStatus}".`);
      }
      setStatusReasonModal(null);
      await load();
    } catch (requestError) {
      const msg = requestError.response?.data?.message || 'Không thể cập nhật trạng thái hồ sơ.';
      setStatusReasonModal((curr) => (curr ? { ...curr, modalError: msg } : curr));
      setError(msg);
    } finally {
      if (isDeleteMode) setDeletingStudent(false);
      else setSavingStatus(false);
    }
  };

  const handleFieldChange = (field, value) => {
    setTransferForm((prev) => {
      const next = { ...prev, [field]: value };
      const nextCanonical = getCanonicalTransferPayload(next);
      if (
        lastSubmittedPayloadRef.current &&
        !isSameTransferPayload(nextCanonical, lastSubmittedPayloadRef.current)
      ) {
        setTransferKey(generateClientId());
        lastSubmittedPayloadRef.current = null;
        setTransferError('');
      }
      return next;
    });
  };

  const handleTransfer = async (e) => {
    e.preventDefault();
    if (transferringRef.current || transferring || refreshingRef.current || refreshing) return;
    if (!transferForm.toClassroomId) {
      setTransferError('Vui lòng chọn lớp chuyển đến');
      return;
    }
    if (!transferForm.reason.trim()) {
      setTransferError('Vui lòng nhập lý do chuyển lớp');
      return;
    }

    const opStudentId = id;
    const opRouteGen = routeGenRef.current;
    const opId = generateClientId();
    activeTransferOpIdRef.current = opId;

    let activeKey = indeterminateOp ? indeterminateOp.key : transferKey;
    const currentCanonical = getCanonicalTransferPayload(transferForm);
    const activePayload = indeterminateOp ? indeterminateOp.form : currentCanonical;

    // If retrying after a deterministic error with changed payload, ensure a fresh key
    if (!indeterminateOp && lastSubmittedPayloadRef.current && !isSameTransferPayload(currentCanonical, lastSubmittedPayloadRef.current)) {
      activeKey = generateClientId();
      setTransferKey(activeKey);
      lastSubmittedPayloadRef.current = null;
    }

    transferringRef.current = true;
    setTransferring(true);
    setTransferError('');

    try {
      const res = await transferStudentClassroom(opStudentId, activePayload, activeKey);

      // Verify route/generation is still active before touching UI state
      const isStillActiveRoute =
        isMountedRef.current &&
        routeGenRef.current === opRouteGen &&
        activeRouteIdRef.current === opStudentId;

      if (isStillActiveRoute) {
        setShowTransferModal(false);
        setIndeterminateOp(null);
        indeterminateOpRef.current = null;
        lastSubmittedPayloadRef.current = null;
        setTransferKey(generateClientId());
        setTransferForm({ toClassroomId: '', reason: '', effectiveDate: getVietnamToday() });
        setNotice(res.data?.message || 'Đã chuyển lớp học sinh thành công.');
        load().catch(() => { });
      }
    } catch (err) {
      const isStillActiveRoute =
        isMountedRef.current &&
        routeGenRef.current === opRouteGen &&
        activeRouteIdRef.current === opStudentId;

      if (isStillActiveRoute) {
        if (isIndeterminateError(err)) {
          const indet = { key: activeKey, form: activePayload };
          setIndeterminateOp(indet);
          indeterminateOpRef.current = indet;
          setTransferError('Yêu cầu đang được xử lý hoặc chưa rõ kết quả từ máy chủ do lỗi kết nối/timeout. Thao tác thử lại sẽ dùng cùng mã yêu cầu để bảo đảm an toàn dữ liệu.');
        } else {
          lastSubmittedPayloadRef.current = activePayload;
          setTransferError(err.response?.data?.message || 'Không thể chuyển lớp.');
        }
      }
    } finally {
      if (activeTransferOpIdRef.current === opId) {
        activeTransferOpIdRef.current = null;
        transferringRef.current = false;
        if (isMountedRef.current) {
          setTransferring(false);
        }
      }
    }
  };

  const handleResetIndeterminate = async () => {
    if (transferringRef.current || transferring || refreshingRef.current || refreshing) return;
    if (!indeterminateOpRef.current && !indeterminateOp) return;

    const confirmMsg =
      'CẢNH BÁO: Thao tác này chỉ bỏ theo dõi yêu cầu trên trình duyệt và KHÔNG hủy giao dịch trên máy chủ. ' +
      'Yêu cầu chuyển lớp trước đó có thể đã được máy chủ tiếp nhận và xử lý thành công. ' +
      'Nếu tiếp tục, bạn sẽ không thể thử lại bằng mã yêu cầu (idempotency key) ban đầu.\n\n' +
      'Bạn có chắc chắn muốn bỏ theo dõi yêu cầu cũ để nhập thông tin mới?';

    if (!(await confirmAction(confirmMsg))) {
      return;
    }

    const snapshotStudentId = id;
    const snapshotGen = routeGenRef.current;
    const snapshotOp = indeterminateOpRef.current || indeterminateOp;
    const refreshOpId = generateClientId();
    activeRefreshOpIdRef.current = refreshOpId;
    refreshingRef.current = true;
    setRefreshing(true);
    setTransferError('');

    try {
      const loadRes = await load();
      if (loadRes?.cancelled) {
        return;
      }

      const isStillActive =
        isMountedRef.current &&
        routeGenRef.current === snapshotGen &&
        activeRouteIdRef.current === snapshotStudentId &&
        activeRefreshOpIdRef.current === refreshOpId &&
        (indeterminateOpRef.current?.key === snapshotOp?.key || indeterminateOp?.key === snapshotOp?.key);

      if (!isStillActive) {
        return;
      }

      setIndeterminateOp(null);
      indeterminateOpRef.current = null;
      lastSubmittedPayloadRef.current = null;
      setTransferKey(generateClientId());
      setTransferForm({ toClassroomId: '', reason: '', effectiveDate: getVietnamToday() });
      setTransferError('');
    } catch {
      const isStillActive =
        isMountedRef.current &&
        routeGenRef.current === snapshotGen &&
        activeRouteIdRef.current === snapshotStudentId &&
        activeRefreshOpIdRef.current === refreshOpId;

      if (isStillActive) {
        setTransferError('Không thể tải lại dữ liệu mới nhất từ máy chủ để làm mới giao diện. Vui lòng thử lại sau.');
      }
    } finally {
      if (activeRefreshOpIdRef.current === refreshOpId) {
        activeRefreshOpIdRef.current = null;
        refreshingRef.current = false;
        if (isMountedRef.current) {
          setRefreshing(false);
        }
      }
    }
  };

  const remove = () => {
    if (deletingStudent || savingStatus) return;
    setStatusReasonModal({
      mode: 'delete',
      targetStatus: 'withdrawn',
      reason: DEFAULT_REASON_BY_STATUS.withdrawn,
      modalError: ''
    });
  };

  const handleSaveGrowth = async (e) => {
    e.preventDefault();
    if (savingGrowth) return;
    setSavingGrowth(true);
    setError('');
    try {
      const res = await saveGrowthRecord(id, {
        month: growthForm.month,
        weightKg: Number(growthForm.weightKg),
        heightCm: Number(growthForm.heightCm),
        note: growthForm.note
      });
      setStudent(res.data?.data || student);
      setNotice(res.data?.message || 'Đã cập nhật cân nặng – chiều cao theo tháng.');
      setGrowthForm((prev) => ({ ...prev, weightKg: '', heightCm: '', note: '' }));
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể lưu chỉ số cân nặng – chiều cao.');
    } finally {
      setSavingGrowth(false);
    }
  };

  const handleDeleteGrowth = async (recordId) => {
    if (!recordId || deletingGrowthId || savingGrowth) return;
    if (!(await confirmAction('Xóa bản ghi cân nặng – chiều cao tháng này?'))) return;
    setDeletingGrowthId(String(recordId));
    setError('');
    try {
      const res = await deleteGrowthRecord(id, recordId);
      setStudent(res.data?.data || student);
      setNotice('Đã xóa bản ghi cân đo tháng.');
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể xóa bản ghi cân đo.');
    } finally {
      setDeletingGrowthId('');
    }
  };

  const handleAddVaccination = async (e) => {
    e.preventDefault();
    if (savingVax) return;
    setSavingVax(true);
    setError('');
    try {
      const res = await addVaccinationRecord(id, {
        vaccineName: vaxForm.vaccineName,
        doseNumber: Number(vaxForm.doseNumber || 1),
        vaccinatedDate: vaxForm.vaccinatedDate || undefined,
        status: vaxForm.status,
        facility: vaxForm.facility,
        note: vaxForm.note
      });
      setStudent(res.data?.data || student);
      setNotice(res.data?.message || 'Đã lưu thông tin mũi tiêm chủng.');
      setVaxForm({ vaccineName: '', doseNumber: 1, vaccinatedDate: getVietnamToday(), status: 'completed', facility: '', note: '' });
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể thêm mũi tiêm chủng.');
    } finally {
      setSavingVax(false);
    }
  };

  const handleDeleteVaccination = async (vaxId) => {
    if (!vaxId || deletingVaxId || savingVax) return;
    if (!(await confirmAction('Xóa mũi tiêm chủng này khỏi hồ sơ?'))) return;
    setDeletingVaxId(String(vaxId));
    setError('');
    try {
      const res = await deleteVaccinationRecord(id, vaxId);
      setStudent(res.data?.data || student);
      setNotice('Đã xóa thông tin mũi tiêm.');
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể xóa mũi tiêm.');
    } finally {
      setDeletingVaxId('');
    }
  };

  const nextStatuses = transitions[student?.status] || [];

  // Filter eligible target classrooms (same schoolYear, active, not current classroom)
  const eligibleClasses = classes.filter((c) => {
    const isSameYear = !student?.schoolYear || !c.schoolYear || c.schoolYear === student.schoolYear;
    const isDifferentClass = String(c._id) !== String(student?.classroomId);
    const isActive = c.status === 'active';
    return isSameYear && isDifferentClass && isActive;
  });

  return (
    <AppShell
      title="Chi tiết Hồ sơ Học sinh"
      subtitle="Tổng quan hồ sơ cá nhân, y tế - tiêm chủng, điều chuyển lớp và lịch sử trạng thái."
      actions={
        student && ['admin', 'principal', 'teacher'].includes(role) ? (
          <div className="toolbar-buttons">
            <Link
              className="button button-emerald"
              to={`/students/${id}/edit`}
              state={{ returnTo: `/students/${id}`, listReturnTo: backToListUrl }}
            >
              <Icon name="edit" size={16} />
              Chỉnh sửa hồ sơ
            </Link>
          </div>
        ) : null
      }
    >
      <PageBackBar
        to={backToListUrl}
        label="Quay lại danh sách học sinh"
        breadcrumbs={[
          { label: 'Danh sách học sinh', to: backToListUrl },
          { label: student?.fullName || 'Chi tiết hồ sơ học sinh' }
        ]}
      />

      {accessBlockStatus === 403 ? (
        <ForbiddenPage
          title="Bạn không có quyền xem hồ sơ học sinh này"
          customMessage={error || 'Học sinh thuộc lớp khác ngoài phạm vi phân công của bạn.'}
          backTo={backToListUrl}
          backLabel="Về danh sách học sinh"
        />
      ) : accessBlockStatus === 404 ? (
        <NotFoundPage
          customMessage={error || 'Không tìm thấy hồ sơ học sinh hoặc mã hồ sơ không còn hiệu lực.'}
        />
      ) : (
      <section className="content-card student-detail">
        {error && <div className="form-error" role="alert">{error}</div>}
        {notice && <div className="timekeeping-notice success" role="status">{notice}</div>}
        {student && (() => {
          const currentCls = classes.find((c) => String(c._id) === String(student.classroomId)) || null;
          const profileWarnings = evaluateStudentEnrollmentWarnings({
            birthDate: student.birthDate,
            foodTexture: student.foodTexture || 'regular',
            classroom: currentCls
          });
          return <EnrollmentStandardWarnings warnings={profileWarnings} />;
        })()}
        {!student && !error && <div className="inline-loader"><span className="loading-orb" />Đang tải hồ sơ học sinh...</div>}
        {student && (
          <>
            <div className="student-profile-head">
              <div className="student-avatar large">{(student.fullName || '?').charAt(0)}</div>
              <div>
                <p className="card-kicker">{student.studentCode}</p>
                <h2>{student.fullName}</h2>
                <p>{student.currentClassName || 'Chưa xếp lớp'} · {labels[student.status]}</p>
              </div>
              <div className="student-head-actions">
                {canTransfer && ['enrolled', 'temporarily_absent'].includes(student.status) && (
                  <button
                    type="button"
                    className="button button-soft-amber"
                    onClick={() => { setTransferError(''); setShowTransferModal(true); }}
                  >
                    Chuyển lớp
                  </button>
                )}
                {['admin', 'principal', 'teacher'].includes(role) && (
                  <Link
                    className="button button-emerald"
                    to={`/students/${id}/edit`}
                    state={{ returnTo: `/students/${id}`, listReturnTo: backToListUrl }}
                  >
                    <Icon name="edit" size={16} />
                    Chỉnh sửa
                  </Link>
                )}
              </div>
            </div>

            <div className="student-detail-grid">
              <article>
                <h3>Thông tin tổng quan</h3>
                <dl>
                  <dt>Mã ID học sinh</dt><dd><strong>{student.studentCode || '—'}</strong></dd>
                  <dt>Thẻ từ đón trả (RFID)</dt>
                  <dd style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {student.attendanceCardId ? (
                      <strong style={{ color: '#15803d' }}>{student.attendanceCardId}</strong>
                    ) : (
                      <span style={{ color: '#64748b' }}>Chưa gắn thẻ từ</span>
                    )}
                    {canAssignRfidCard && (
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ minHeight: 26, padding: '0 9px', fontSize: 12 }}
                        onClick={() => setShowRfidModal(true)}
                      >
                        <Icon name="card" size={13} /> {student.attendanceCardId ? 'Đổi thẻ' : 'Gán thẻ từ'}
                      </button>
                    )}
                  </dd>
                  <dt>Tên thân mật ở nhà</dt><dd>{student.nickname || '—'}</dd>
                  <dt>Mã định danh</dt><dd>{student.identityCode || '—'}</dd>
                  <dt>Số thẻ BHYT</dt><dd><strong>{student.healthInsuranceCode || 'Chưa cập nhật'}</strong></dd>
                  <dt>Nhóm máu</dt><dd>{student.bloodType ? `Nhóm ${student.bloodType}` : 'Chưa xác định'}</dd>
                  <dt>Lớp học</dt><dd><strong>{student.currentClassName || '—'}</strong></dd>
                  <dt>Năm học</dt><dd>{student.schoolYear || '—'}</dd>
                  <dt>Ngày sinh</dt><dd>{student.birthDate ? new Date(student.birthDate).toLocaleDateString('vi-VN') : '—'}</dd>
                  <dt>Giới tính</dt><dd>{student.gender === 'female' ? 'Nữ' : 'Nam'}</dd>
                  <dt>Ngày nhập học</dt><dd>{student.admissionDate ? new Date(student.admissionDate).toLocaleDateString('vi-VN') : '—'}</dd>
                  <dt>Địa chỉ</dt><dd>{student.address || '—'}</dd>
                </dl>
              </article>

              {(() => {
                const cleanAllergies = getEffectiveStudentAllergies(student);
                const cleanDisease = getEffectiveStudentDisease(student);
                const cleanDietary = normalizeDietaryDeclaration(student);
                const healthStatuses = resolveStudentHealthStatuses(student);
                const hasAnySpecialAlert =
                  cleanAllergies.length > 0 || hasRealDietaryRestriction(student);

                return (
                  <article style={hasAnySpecialAlert ? { borderColor: '#f59e0b', background: '#fffbeb' } : undefined}>
                    <h3>Y tế, Dị ứng &amp; Chế độ ăn đặc thù</h3>
                    <p style={{ fontSize: '15.5px', color: '#0f172a' }}>
                      <b>Bảo hiểm y tế:</b> {student.healthInsuranceCode || 'Chưa cập nhật'} · <b>Nhóm máu:</b> {student.bloodType || 'Chưa rõ'}
                    </p>
                    <p style={{ fontSize: '15.5px', color: cleanAllergies.length ? '#9a3412' : '#0f172a', fontWeight: cleanAllergies.length ? 700 : 500 }}>
                      <b>Dị ứng thực phẩm / thuốc:</b>{' '}
                      {cleanAllergies.length
                        ? cleanAllergies
                          .map((item) => formatSingleAllergyDisplay(item, { includeSeverity: true }))
                          .filter(Boolean)
                          .join(' · ')
                        : healthStatuses.allergyStatus === HEALTH_DECLARATION_STATUS.CONFIRMED_NONE
                          ? 'Đã xác nhận không dị ứng'
                          : 'Chưa khai báo'}
                    </p>
                    <p style={{ fontSize: '15.5px', color: '#0f172a' }}>
                      <b>Chế độ ăn kiêng riêng:</b>{' '}
                      {cleanDietary.dietaryRestrictions.length
                        ? cleanDietary.dietaryRestrictions
                          .map((code) => ({
                            vegetarian: 'Ăn chay trường',
                            vegetarian_lunar: 'Ăn chay Rằm / Mùng 1',
                            no_pork: 'Chế độ ăn không thịt lợn',
                            no_beef: 'Chế độ ăn không thịt bò',
                            no_seafood: 'Chế độ ăn không hải sản',
                            no_allium: 'Kiêng hành, tỏi, hẹ',
                            low_sugar_no_spicy: 'Hạn chế đường, không cay',
                            g6pd_deficiency: 'Thiếu men G6PD'
                          }[code] || code))
                          .join(' · ')
                        : cleanDietary.status === HEALTH_DECLARATION_STATUS.CONFIRMED_NONE
                          ? 'Đã xác nhận không kiêng riêng'
                          : 'Không có'}
                      {cleanDietary.dietaryNote ? ` (${cleanDietary.dietaryNote})` : ''}
                    </p>
                    <p style={{ fontSize: '15.5px', color: '#0f172a' }}>
                      <b>Độ mềm thức ăn:</b>{' '}
                      {{
                        regular: 'Cơm thường',
                        soft_rice: 'Cơm nát / Thức ăn hầm mềm',
                        porridge_pureed: 'Ăn cháo / Đồ xay nhuyễn riêng'
                      }[cleanDietary.foodTexture || 'regular'] || 'Cơm thường'}
                    </p>
                    <p style={{ fontSize: '15.5px', color: '#0f172a' }}>
                      <b>Bệnh lý lưu ý:</b>{' '}
                      {cleanDisease
                        ? `${cleanDisease.name}${cleanDisease.description ? ` — ${cleanDisease.description}` : ''}`
                        : healthStatuses.medicalStatus === HEALTH_DECLARATION_STATUS.CONFIRMED_NONE
                          ? 'Đã xác nhận không có bệnh lý lưu ý'
                          : 'Chưa khai báo'}
                    </p>
                    <p
                      style={{
                        fontSize: '15px',
                        color:
                          student.parentalConsent?.consented &&
                          student.parentalConsent?.consentMethod !== 'excel_batch_verified'
                            ? '#166534'
                            : '#92400E',
                        fontWeight: 600
                      }}
                    >
                      <b>Đồng thuận xử lý dữ liệu (NĐ 356/2025):</b>{' '}
                      {(() => {
                        const pc = student.parentalConsent || {};
                        if (!pc.consented) {
                          return 'Chưa thu bằng chứng đồng thuận của Cha/Mẹ/Người giám hộ';
                        }
                        if (pc.consentMethod === 'excel_batch_verified' && !pc.guardianName) {
                          return `⚠ Ghi nhận gộp theo lô Excel cũ${pc.consentedByName ? ` (Người nhập: ${pc.consentedByName})` : ''} — Cần bổ sung phiếu ký của Cha/Mẹ`;
                        }
                        const relLabel =
                          { father: 'Bố', mother: 'Mẹ', guardian: 'Người giám hộ' }[pc.guardianRelationship] ||
                          'Phụ huynh';
                        const methodLabel =
                          {
                            paper_enrollment_form: 'Phiếu nhập học bản giấy có chữ ký',
                            parent_portal_online: 'Xác nhận trực tuyến trên Cổng Phụ huynh',
                            electronic_signature: 'Biên bản / Chữ ký điện tử',
                            school_verified_form: 'Phiếu xác nhận tại trường',
                            excel_signed_evidence: 'Đối chiếu phiếu ký gốc'
                          }[pc.consentMethod] || 'Phiếu xác nhận';
                        const timeText = pc.consentedAt
                          ? new Intl.DateTimeFormat('vi-VN', {
                              timeZone: 'Asia/Ho_Chi_Minh',
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit'
                            }).format(new Date(pc.consentedAt))
                          : '';
                        const guardianText = pc.guardianName
                          ? `${relLabel} ${pc.guardianName}`
                          : (pc.consentedByName || 'Phụ huynh');
                        return (
                          <>
                            ✓ Người đồng ý: <strong>{guardianText}</strong> · Hình thức: {methodLabel}
                            {timeText ? ` · Thời điểm: ${timeText}` : ''}
                            {pc.recordedByName ? ` · Nhân sự ghi nhận: ${pc.recordedByName}` : ''}
                            {pc.evidenceFileUrl ? ` · Bằng chứng: ${pc.evidenceFileUrl}` : ''}
                          </>
                        );
                      })()}
                    </p>
                    <p style={{ fontSize: '15.5px', color: '#0f172a' }}><b>Ghi chú của lớp:</b> {student.notes || '—'}</p>
                  </article>
                );
              })()}

              {role !== 'hr' && (
                <article>
                  <h3>Phụ huynh & Liên hệ khẩn cấp</h3>
                  {student.parents?.length ? (
                    <div className="student-picker-list" style={{ marginBottom: '10px' }}>
                      {student.parents.map((parent, idx) => {
                        const relLabel = { father: 'Bố', mother: 'Mẹ', guardian: 'Người giám hộ' }[parent.relationship] || 'Phụ huynh';
                        return (
                          <p key={`${parent.fullName}-${idx}`}>
                            <b>Phụ huynh {idx + 1} ({relLabel}):</b> {parent.fullName}
                            {parent.phone ? ` · ${parent.phone}` : ''}
                            {parent.email ? ` · ${parent.email}` : ''}
                          </p>
                        );
                      })}
                    </div>
                  ) : (
                    <p><b>Phụ huynh:</b> Chưa khai báo thông tin phụ huynh.</p>
                  )}
                  <p>
                    <b>Liên hệ khẩn cấp:</b> {student.emergencyContact?.name || 'Chưa cập nhật'}
                    {student.emergencyContact?.phone ? ` · ${student.emergencyContact.phone}` : ''}
                  </p>
                  {role === 'teacher' && (
                    <div className="student-picker-list" style={{ marginTop: '8px' }}>
                      {student.authorizedPickers?.length ? student.authorizedPickers.map((picker, index) => (
                        <p key={`${picker.fullName}-${index}`}>
                          <b>Người đón: {picker.fullName}</b> · {formatPickerRelationLabel(picker.relationship) || 'Người được phép đón'}{picker.phone ? ` · ${picker.phone}` : ''}
                        </p>
                      )) : <p>Chưa khai báo người được phép đón.</p>}
                    </div>
                  )}
                </article>
              )}

              {manager && (
                <article className="status-change">
                  <h3>Thay đổi trạng thái</h3>
                  {nextStatuses.length ? (
                    <>
                      <select value={status} onChange={(event) => setStatus(event.target.value)}>
                        {nextStatuses.map((key) => <option key={key} value={key}>{labels[key]}</option>)}
                      </select>
                      <button type="button" className="button button-primary" disabled={savingStatus || deletingStudent} onClick={saveStatus}>
                        {savingStatus ? 'Đang lưu...' : 'Lưu trạng thái'}
                      </button>
                    </>
                  ) : (
                    <p>Trạng thái này đã kết thúc. Muốn tiếp nhận lại, cần tạo quy trình/hồ sơ mới để lưu đúng lịch sử.</p>
                  )}
                </article>
              )}

              {manager && !['withdrawn', 'transferred', 'graduated'].includes(student.status) && (
                <article className="student-danger-zone">
                  <h3>Cho thôi học / Ngừng theo học</h3>
                  <p>Xóa mềm an toàn: hồ sơ, lịch sử điểm danh và học phí vẫn được giữ nguyên để đối soát; học sinh ngừng theo học và tự động tắt nhận diện máy chấm công.</p>
                  <button type="button" className="button button-danger" disabled={deletingStudent || savingStatus} onClick={remove}>
                    {deletingStudent ? 'Đang xử lý...' : 'Đánh dấu thôi học'}
                  </button>
                </article>
              )}
            </div>

            {/* Khu vực theo dõi Thể chất theo tháng & Sổ tiêm chủng */}
            <div style={{ marginTop: '24px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '18px', alignItems: 'start' }}>
              <section style={{ minWidth: 0, border: '1.5px solid #DFD3B6', borderRadius: '16px', padding: '18px', background: '#FFFDF7' }}>
                <div style={{ marginBottom: '12px' }}>
                  <p className="card-kicker">PHÁT TRIỂN THỂ CHẤT</p>
                  <h3 style={{ margin: '4px 0', color: '#0f172a', fontSize: '18px', fontWeight: 800 }}>Cân nặng & Chiều cao theo tháng</h3>
                  <p style={{ margin: 0, fontSize: '14px', color: '#334155', lineHeight: 1.5 }}>
                    Ghi nhận số đo định kỳ hàng tháng để theo dõi tốc độ tăng trưởng và thể trạng dinh dưỡng của trẻ.
                  </p>
                </div>

                {canUpdateHealth && (
                  <form className="student-form" onSubmit={handleSaveGrowth} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '12px', marginBottom: '14px', padding: '14px', borderRadius: '12px', background: '#F4FCE6', border: '1.5px solid #BCE784', boxShadow: 'none' }}>
                    <label style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a' }}>
                      Tháng đo *
                      <MonthPickerInput
                        required
                        value={growthForm.month}
                        onChange={(e) => setGrowthForm({ ...growthForm, month: e.target.value })}
                        style={{ width: '100%', marginTop: '5px' }}
                      />
                    </label>
                    <label style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a' }}>
                      Cân nặng (kg) *
                      <input
                        type="number"
                        step="0.1"
                        min="1"
                        max="120"
                        required
                        placeholder="VD: 14.5"
                        value={growthForm.weightKg}
                        onChange={(e) => setGrowthForm({ ...growthForm, weightKg: e.target.value })}
                        style={{ width: '100%', marginTop: '5px', fontSize: '14.5px' }}
                      />
                    </label>
                    <label style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a' }}>
                      Chiều cao (cm) *
                      <input
                        type="number"
                        step="0.1"
                        min="30"
                        max="200"
                        required
                        placeholder="VD: 96.5"
                        value={growthForm.heightCm}
                        onChange={(e) => setGrowthForm({ ...growthForm, heightCm: e.target.value })}
                        style={{ width: '100%', marginTop: '5px', fontSize: '14.5px' }}
                      />
                    </label>
                    <label style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a', gridColumn: '1 / -1' }}>
                      Nhận xét / Ghi chú tháng
                      <div style={{ display: 'flex', gap: '8px', marginTop: '5px', flexWrap: 'wrap' }}>
                        <input
                          placeholder="VD: Bé ăn ngon miệng, tăng 0.4kg"
                          value={growthForm.note}
                          onChange={(e) => setGrowthForm({ ...growthForm, note: e.target.value })}
                          style={{ flex: '1 1 200px', fontSize: '14.5px' }}
                        />
                        <button type="submit" className="button button-emerald" disabled={savingGrowth}>
                          <Icon name="check" size={16} />
                          {savingGrowth ? 'Đang lưu...' : 'Lưu chỉ số'}
                        </button>
                      </div>
                    </label>
                  </form>
                )}

                {student.growthRecords?.length ? (
                  <div className="table-wrap">
                    <table className="data-table kx-compact-subtable">
                      <thead>
                        <tr>
                          <th>Tháng</th>
                          <th>Cân nặng</th>
                          <th>Chiều cao</th>
                          <th>BMI &amp; Thể trạng</th>
                          {canUpdateHealth && <th style={{ width: 52 }} aria-label="Thao tác" />}
                        </tr>
                      </thead>
                      <tbody>
                        {student.growthRecords.map((rec, idx) => {
                          const prev = student.growthRecords[idx + 1];
                          const diffW = prev ? Number((rec.weightKg - prev.weightKg).toFixed(1)) : null;
                          const diffH = prev ? Number((rec.heightCm - prev.heightCm).toFixed(1)) : null;
                          return (
                            <tr key={rec._id || rec.month}>
                              <td style={{ whiteSpace: 'nowrap' }}><strong>{rec.month ? rec.month.split('-').reverse().join('/') : '—'}</strong></td>
                              <td style={{ whiteSpace: 'nowrap' }}>
                                <strong>{rec.weightKg} kg</strong>
                                {diffW !== null && (
                                  <small style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: diffW >= 0 ? '#15803d' : '#b45309' }}>
                                    {diffW >= 0 ? `+${diffW}` : diffW} kg
                                  </small>
                                )}
                              </td>
                              <td style={{ whiteSpace: 'nowrap' }}>
                                <strong>{rec.heightCm} cm</strong>
                                {diffH !== null && (
                                  <small style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: diffH >= 0 ? '#15803d' : '#475569' }}>
                                    {diffH >= 0 ? `+${diffH}` : diffH} cm
                                  </small>
                                )}
                              </td>
                              <td>
                                <div>BMI: <b>{rec.bmi || '—'}</b> · {rec.nutritionStatus || 'Bình thường'}</div>
                                {rec.note && <small style={{ color: '#334155', fontSize: '12.5px' }}>{rec.note}</small>}
                              </td>
                              {canUpdateHealth && (
                                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                  {rec._id && (
                                    <button
                                      type="button"
                                      className="button button-soft-amber"
                                      style={{ minHeight: '30px', padding: '0 10px', fontSize: '12px' }}
                                      disabled={Boolean(deletingGrowthId) || savingGrowth}
                                      aria-busy={deletingGrowthId === String(rec._id)}
                                      onClick={() => handleDeleteGrowth(rec._id)}
                                    >
                                      {deletingGrowthId === String(rec._id) ? 'Đang xóa...' : 'Xóa'}
                                    </button>
                                  )}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p style={{ margin: 0, fontSize: '14px', color: '#475569' }}>Chưa có bản ghi cân nặng – chiều cao theo tháng.</p>
                )}
              </section>

              <section style={{ minWidth: 0, border: '1.5px solid #DFD3B6', borderRadius: '16px', padding: '18px', background: '#FFFDF7' }}>
                <div style={{ marginBottom: '12px' }}>
                  <p className="card-kicker">Y TẾ HỌC ĐƯỜNG</p>
                  <h3 style={{ margin: '4px 0', color: '#0f172a', fontSize: '18px', fontWeight: 800 }}>Sổ theo dõi tiêm chủng</h3>
                  <p style={{ margin: 0, fontSize: '14px', color: '#334155', lineHeight: 1.5 }}>
                    Lưu trữ các mũi vắc-xin đã tiêm hoặc lịch hẹn tiêm nhắc lại của bé.
                  </p>
                </div>

                {canUpdateHealth && (
                  <form className="student-form" onSubmit={handleAddVaccination} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '12px', marginBottom: '14px', padding: '14px', borderRadius: '12px', background: '#F4FCE6', border: '1.5px solid #BCE784', boxShadow: 'none' }}>
                    <label style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a', gridColumn: 'span 2' }}>
                      Tên vắc-xin *
                      <input
                        list="preschool-vaccine-presets"
                        required
                        placeholder="VD: Sởi - Rubella, Viêm não Nhật Bản..."
                        value={vaxForm.vaccineName}
                        onChange={(e) => setVaxForm({ ...vaxForm, vaccineName: e.target.value })}
                        style={{ width: '100%', marginTop: '5px', fontSize: '14.5px' }}
                      />
                      <datalist id="preschool-vaccine-presets">
                        <option value="Lao (BCG)" />
                        <option value="Viêm gan B" />
                        <option value="6 trong 1 (Bạch hầu - Ho gà - Uốn ván - Bại liệt - Hib - VGB)" />
                        <option value="Sởi - Quai bị - Rubella (MMR)" />
                        <option value="Viêm não Nhật Bản" />
                        <option value="Thủy đậu" />
                        <option value="Phế cầu" />
                        <option value="Tiêu chảy cấp Rota" />
                        <option value="Cúm mùa" />
                      </datalist>
                    </label>
                    <label style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a' }}>
                      Mũi số *
                      <input
                        type="number"
                        min="1"
                        max="20"
                        required
                        value={vaxForm.doseNumber}
                        onChange={(e) => setVaxForm({ ...vaxForm, doseNumber: e.target.value })}
                        style={{ width: '100%', marginTop: '5px', fontSize: '14.5px' }}
                      />
                    </label>
                    <label style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a' }}>
                      Ngày tiêm
                      <input
                        type="date"
                        value={vaxForm.vaccinatedDate}
                        onChange={(e) => setVaxForm({ ...vaxForm, vaccinatedDate: e.target.value })}
                        style={{ width: '100%', marginTop: '5px', fontSize: '14.5px' }}
                      />
                    </label>
                    <label style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a' }}>
                      Trạng thái
                      <select
                        value={vaxForm.status}
                        onChange={(e) => setVaxForm({ ...vaxForm, status: e.target.value })}
                        style={{ width: '100%', marginTop: '5px', fontSize: '14.5px' }}
                      >
                        <option value="completed">Đã tiêm</option>
                        <option value="scheduled">Lịch hẹn</option>
                        <option value="missed">Tạm hoãn / Chưa tiêm</option>
                      </select>
                    </label>
                    {transferForm.toClassroomId && (() => {
                      const targetCls = eligibleClasses.find((c) => String(c._id) === String(transferForm.toClassroomId)) || null;
                      const transferWarnings = evaluateStudentEnrollmentWarnings({
                        birthDate: student.birthDate,
                        foodTexture: student.foodTexture || 'regular',
                        classroom: targetCls,
                        addingCount: 1
                      });
                      return transferWarnings.length > 0 ? (
                        <div className="form-wide">
                          <EnrollmentStandardWarnings warnings={transferWarnings} />
                        </div>
                      ) : null;
                    })()}
                    <label style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a', gridColumn: '1 / -1' }}>
                      Cơ sở tiêm / Ghi chú
                      <div style={{ display: 'flex', gap: '8px', marginTop: '5px', flexWrap: 'wrap' }}>
                        <input
                          placeholder="VD: Trạm y tế phường / VNVC"
                          value={vaxForm.facility}
                          onChange={(e) => setVaxForm({ ...vaxForm, facility: e.target.value })}
                          style={{ flex: '1 1 200px', fontSize: '14.5px' }}
                        />
                        <button type="submit" className="button button-emerald" disabled={savingVax}>
                          <Icon name="plus" size={16} />
                          {savingVax ? 'Đang lưu...' : 'Thêm mũi tiêm'}
                        </button>
                      </div>
                    </label>
                  </form>
                )}

                {student.vaccinations?.length ? (
                  <div className="table-wrap">
                    <table className="data-table kx-compact-subtable">
                      <thead>
                        <tr>
                          <th>Vắc-xin</th>
                          <th>Mũi</th>
                          <th>Ngày tiêm</th>
                          <th>Trạng thái</th>
                          {canUpdateHealth && <th style={{ width: 52 }} aria-label="Thao tác" />}
                        </tr>
                      </thead>
                      <tbody>
                        {student.vaccinations.map((v, idx) => (
                          <tr key={v._id || idx}>
                            <td>
                              <strong>{v.vaccineName}</strong>
                              {(v.facility || v.note) && (
                                <small style={{ display: 'block', color: '#64748b' }}>
                                  {[v.facility, v.note].filter(Boolean).join(' · ')}
                                </small>
                              )}
                            </td>
                            <td style={{ whiteSpace: 'nowrap' }}>Mũi {v.doseNumber || 1}</td>
                            <td style={{ whiteSpace: 'nowrap' }}>{v.vaccinatedDate ? new Date(v.vaccinatedDate).toLocaleDateString('vi-VN') : '—'}</td>
                            <td style={{ whiteSpace: 'nowrap' }}>
                              <span className={`student-status ${v.status === 'completed' ? 'enrolled' : 'temporarily_absent'}`}>
                                {v.status === 'completed' ? 'Đã tiêm' : v.status === 'scheduled' ? 'Lịch hẹn' : 'Chưa tiêm'}
                              </span>
                            </td>
                            {canUpdateHealth && (
                              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                {v._id && (
                                  <button
                                    type="button"
                                    className="button button-secondary"
                                    style={{ minHeight: '28px', padding: '0 8px', fontSize: '11px' }}
                                    disabled={Boolean(deletingVaxId) || savingVax}
                                    aria-busy={deletingVaxId === String(v._id)}
                                    onClick={() => handleDeleteVaccination(v._id)}
                                  >
                                    {deletingVaxId === String(v._id) ? 'Đang xóa...' : 'Xóa'}
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>Chưa có dữ liệu mũi tiêm chủng nào được khai báo.</p>
                )}
              </section>
            </div>

            {/* Transfer History Section */}
            {transferHistory.length > 0 && (
              <div style={{ marginTop: '24px', padding: '0 4px' }}>
                <h3 style={{ margin: '0 0 12px', color: '#165B2B', fontSize: '17px' }}>Lịch sử chuyển lớp</h3>
                <div style={{ display: 'grid', gap: '10px' }}>
                  {transferHistory.map((item) => (
                    <article key={item._id} style={{ border: '1px solid #DFD3B6', borderRadius: '10px', padding: '14px 18px', background: '#FFFDF7' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                        <strong style={{ color: '#1e293b' }}>
                          Lớp {item.fromClassName} → Lớp {item.toClassName}
                        </strong>
                        <small style={{ color: '#64748b' }}>
                          Hiệu lực: {new Date(item.effectiveDate).toLocaleDateString('vi-VN')}
                        </small>
                      </div>
                      <p style={{ margin: '4px 0', fontSize: '13px', color: '#475569' }}>
                        <b>Lý do:</b> {item.reason}
                      </p>
                      <small style={{ color: '#94a3b8' }}>
                        Người thực hiện: {item.transferredByName} · Năm học: {item.schoolYear}
                      </small>
                    </article>
                  ))}
                </div>
              </div>
            )}

            {/* Modal Portal xác nhận lý do chuyển trạng thái nghỉ học / bảo lưu / thôi học */}
            {statusReasonModal && createPortal(
              <div
                className="modal-backdrop"
                role="presentation"
                onClick={(e) => {
                  if (e.target === e.currentTarget && !savingStatus && !deletingStudent) {
                    setStatusReasonModal(null);
                  }
                }}
              >
                <form
                  className="content-card student-form hr-modal handover-modal"
                  style={{ width: 'min(560px, 95vw)' }}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="student-status-reason-title"
                  onClick={(e) => e.stopPropagation()}
                  onSubmit={submitStatusReasonModal}
                >
                  <div className="card-heading">
                    <div>
                      <p className="card-kicker">
                        {statusReasonModal.targetStatus === 'temporarily_absent'
                          ? 'BẢO LƯU / TẠM NGHỈ HỌC'
                          : 'XÁC NHẬN CHUYỂN TRẠNG THÁI HỒ SƠ'}
                      </p>
                      <h2 id="student-status-reason-title">
                        Chuyển sang &ldquo;{labels[statusReasonModal.targetStatus] || statusReasonModal.targetStatus}&rdquo; — {student.fullName}
                      </h2>
                    </div>
                    <button
                      type="button"
                      className="button button-secondary modal-close-btn"
                      aria-label="Đóng"
                      disabled={savingStatus || deletingStudent}
                      onClick={() => setStatusReasonModal(null)}
                    >
                      <Icon name="close" size={18} />
                    </button>
                  </div>

                  {statusReasonModal.modalError && (
                    <div className="form-error" role="alert">{statusReasonModal.modalError}</div>
                  )}

                  <div
                    role="note"
                    style={{
                      padding: '10px 13px',
                      borderRadius: 10,
                      background: ['withdrawn', 'transferred', 'graduated'].includes(statusReasonModal.targetStatus)
                        ? '#FEF2F2'
                        : '#FFFBEB',
                      border: ['withdrawn', 'transferred', 'graduated'].includes(statusReasonModal.targetStatus)
                        ? '1px solid #FCA5A5'
                        : '1px solid #FCD34D',
                      color: ['withdrawn', 'transferred', 'graduated'].includes(statusReasonModal.targetStatus)
                        ? '#991B1B'
                        : '#78350F',
                      fontSize: 13.5,
                      lineHeight: 1.5,
                      marginBottom: 12
                    }}
                  >
                    {['withdrawn', 'transferred', 'graduated'].includes(statusReasonModal.targetStatus)
                      ? 'Lưu ý: Trạng thái kết thúc sẽ giảm sĩ số lớp, tắt mã nhận diện trên máy chấm công và bảo toàn lịch sử điểm danh, học phí để đối soát.'
                      : 'Hồ sơ chuyển sang Tạm nghỉ / Bảo lưu vẫn giữ thông tin lớp học và có thể kích hoạt lại về Đang theo học khi trẻ quay lại trường.'}
                  </div>

                  {(REASON_PRESETS_BY_STATUS[statusReasonModal.targetStatus] || []).length > 0 && (
                    <div style={{ marginBottom: 10 }}>
                      <small style={{ display: 'block', fontWeight: 700, color: '#334155', marginBottom: 6 }}>
                        Chọn nhanh lý do thường gặp:
                      </small>
                      <div className="teacher-quick-chips" style={{ marginTop: 0 }}>
                        {(REASON_PRESETS_BY_STATUS[statusReasonModal.targetStatus] || []).map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            className="teacher-quick-chip"
                            onClick={() =>
                              setStatusReasonModal((curr) => ({ ...curr, reason: preset, modalError: '' }))
                            }
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <label className="form-wide" style={{ fontWeight: 700, color: '#0f172a' }}>
                    Lý do chuyển trạng thái *
                    <textarea
                      required
                      rows={3}
                      maxLength={500}
                      disabled={savingStatus || deletingStudent}
                      value={statusReasonModal.reason}
                      onChange={(e) =>
                        setStatusReasonModal((curr) => ({ ...curr, reason: e.target.value, modalError: '' }))
                      }
                      placeholder="Nhập lý do nghỉ học, bảo lưu hoặc chuyển trường..."
                      style={{ marginTop: 6 }}
                    />
                  </label>

                  <div className="form-actions" style={{ marginTop: 14 }}>
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={savingStatus || deletingStudent}
                      onClick={() => setStatusReasonModal(null)}
                    >
                      Hủy bỏ
                    </button>
                    <button
                      type="submit"
                      className={`button ${
                        ['withdrawn', 'transferred'].includes(statusReasonModal.targetStatus)
                          ? 'button-danger'
                          : 'button-primary'
                      }`}
                      disabled={savingStatus || deletingStudent}
                    >
                      {savingStatus || deletingStudent
                        ? 'Đang xử lý...'
                        : `Xác nhận ${labels[statusReasonModal.targetStatus] || 'lưu trạng thái'}`}
                    </button>
                  </div>
                </form>
              </div>,
              document.body
            )}

            {/* Transfer Modal */}
            {showTransferModal && createPortal(
              <div
                className="modal-backdrop"
                role="presentation"
                onClick={(e) => {
                  if (e.target === e.currentTarget && !transferring && !refreshing) {
                    setShowTransferModal(false);
                  }
                }}
              >
                <form
                  className="content-card student-form hr-modal handover-modal"
                  role="dialog"
                  aria-modal="true"
                  onClick={(e) => e.stopPropagation()}
                  onSubmit={handleTransfer}
                >
                  <div className="card-heading">
                    <div>
                      <p className="card-kicker">ĐIỀU CHUYỂN HỌC SINH</p>
                      <h2>Chuyển lớp cho học sinh {student.fullName}</h2>
                    </div>
                    <button
                      type="button"
                      className="button button-secondary modal-close-btn"
                      aria-label="Đóng cửa sổ chuyển lớp"
                      disabled={transferring || refreshing}
                      onClick={() => setShowTransferModal(false)}
                    >
                      <Icon name="close" size={18} />
                    </button>
                  </div>

                  {transferError && <div className="form-error" role="alert">{transferError}</div>}

                  {indeterminateOp && (
                    <div style={{ background: '#fef3c7', border: '1px solid #f59e0b', borderRadius: '8px', padding: '10px 14px', marginBottom: '14px', fontSize: '13px', color: '#92400e' }}>
                      <p style={{ margin: '0 0 6px', fontWeight: 600 }}>Thao tác trước đó chưa rõ kết quả phản hồi.</p>
                      <p style={{ margin: '0 0 8px' }}>
                        Nhấn &quot;Thử lại yêu cầu&quot; để gửi lại an toàn với cùng mã định danh (Idempotency-Key). Nút &quot;Bỏ theo dõi yêu cầu cũ &amp; Làm mới&quot; chỉ xóa trạng thái trên trình duyệt (không hủy giao dịch máy chủ).
                      </p>
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={transferring || refreshing}
                        style={{ padding: '4px 10px', fontSize: '12px' }}
                        onClick={handleResetIndeterminate}
                      >
                        {refreshing ? 'Đang làm mới...' : 'Bỏ theo dõi yêu cầu cũ & Làm mới'}
                      </button>
                    </div>
                  )}

                  <p style={{ margin: '0 0 14px', fontSize: '13px', color: '#64748b' }}>
                    Lớp hiện tại: <b>{student.currentClassName || 'Chưa rõ'}</b> (Năm học {student.schoolYear || '2025-2026'}). Dữ liệu điểm danh, chăm sóc, học phí cũ của học sinh vẫn được bảo toàn.
                  </p>

                  <div className="student-form-grid">
                    <label className="form-wide">
                      Chọn lớp chuyển đến (cùng năm học {student.schoolYear})
                      <select
                        required
                        disabled={transferring || refreshing || !!indeterminateOp}
                        value={transferForm.toClassroomId}
                        onChange={(e) => handleFieldChange('toClassroomId', e.target.value)}
                      >
                        <option value="">-- Chọn lớp tiếp nhận --</option>
                        {eligibleClasses.map((c) => {
                          const currentCount = c.statistics?.currentStudents || 0;
                          const max = c.maxSize || 25;
                          const isFull = currentCount >= max;
                          return (
                            <option key={c._id} value={c._id} disabled={isFull}>
                              {c.name} ({currentCount}/{max} học sinh) {isFull ? '— [Đã đầy sĩ số]' : ''}
                            </option>
                          );
                        })}
                      </select>
                    </label>
                    {transferForm.toClassroomId && (() => {
                      const targetCls = eligibleClasses.find((c) => String(c._id) === String(transferForm.toClassroomId)) || null;
                      const transferWarnings = evaluateStudentEnrollmentWarnings({
                        birthDate: student.birthDate,
                        foodTexture: student.foodTexture || 'regular',
                        classroom: targetCls,
                        addingCount: 1
                      });
                      return transferWarnings.length > 0 ? (
                        <div className="form-wide">
                          <EnrollmentStandardWarnings warnings={transferWarnings} />
                        </div>
                      ) : null;
                    })()}

                    <label className="form-wide">
                      Ngày hiệu lực chuyển lớp
                      <input
                        type="date"
                        required
                        disabled={transferring || refreshing || !!indeterminateOp}
                        value={transferForm.effectiveDate}
                        onChange={(e) => handleFieldChange('effectiveDate', e.target.value)}
                      />
                    </label>

                    <label className="form-wide">
                      Lý do chuyển lớp (bắt buộc)
                      <textarea
                        required
                        maxLength="1000"
                        rows="3"
                        disabled={transferring || refreshing || !!indeterminateOp}
                        value={transferForm.reason}
                        onChange={(e) => handleFieldChange('reason', e.target.value)}
                        placeholder="Ví dụ: Phụ huynh có đơn đề nghị chuyển lớp phù hợp với độ tuổi phát triển / chuyển sang lớp có bạn cùng khu vực..."
                      />
                    </label>
                  </div>

                  <div className="form-actions">
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={transferring || refreshing}
                      onClick={() => setShowTransferModal(false)}
                    >
                      Hủy bỏ
                    </button>
                    <button type="submit" className="button button-primary" disabled={transferring || refreshing}>
                      {transferring ? 'Đang chuyển...' : refreshing ? 'Đang làm mới...' : indeterminateOp ? 'Thử lại yêu cầu' : 'Xác nhận chuyển lớp'}
                    </button>
                  </div>
                </form>
              </div>,
              document.body
            )}
            {showRfidModal && student && (
              <StudentRfidAssignModal
                studentTarget={student}
                canSyncDevice={false}
                onClose={() => setShowRfidModal(false)}
                onSaved={async (updated, _shouldPush, msg) => {
                  setStudent((prev) =>
                    prev ? { ...prev, attendanceCardId: updated?.attendanceCardId || '' } : prev
                  );
                  setNotice(msg || 'Đã cập nhật mã thẻ từ đón trả cho học sinh!');
                }}
              />
            )}
          </>
        )}
      </section>
      )}
    </AppShell>
  );
}
