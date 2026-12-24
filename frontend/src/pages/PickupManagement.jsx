import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { confirmAction } from '../utils/confirmDialog';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import DatePickerInput from '../components/ui/DatePickerInput';
import StudentPagination from '../components/StudentPagination';
import { formatVietnamDate } from '../utils/dateHelpers';
import AdHocPickerFields from '../components/pickup/AdHocPickerFields';
import PickerPortraitUploadField from '../components/pickup/PickerPortraitUploadField';
import {
  EMPTY_ADHOC_PICKER_DRAFT,
  validateAdHocPickerDraft
} from '../components/pickup/adHocPickerValidation';
import SupplementaryAttendanceModal from '../components/pickup/SupplementaryAttendanceModal';
import { createBulkAttendance } from '../api/attendance';
import api from '../api/axiosConfig';
import { getStoredUser } from '../utils/storage';
import { PICKER_RELATION_OPTIONS, VEHICLE_TYPE_OPTIONS, formatPickerRelationLabel } from '../utils/preschoolOptions';
import {
  cancelScheduledPickup,
  confirmScheduledPickup,
  createPickupRequest,
  directHandoverPickup,
  getClassroomPickupRoster,
  getPickupClassrooms,
  getPickups,
  requestGuardPickupOtp,
  saveParentAuthorizedPickers,
  searchGuardStudents,
  undoHandoverPickup,
  verifyGuardPickupOtp
} from '../api/pickups';

const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

const dateText = (value) => formatVietnamDate(value, '—');
const prefixBeName = (rawName = '') => {
  const clean = String(rawName || '').trim();
  return /^bé\s+/i.test(clean) ? clean : `bé ${clean}`;
};
const statusText = { scheduled: 'Chờ bàn giao', confirmed: 'Đã bàn giao', cancelled: 'Đã hủy' };
const attendanceBadgeText = {
  present: 'Có mặt',
  late: 'Đi muộn',
  absent: 'Vắng không phép',
  absent_permission: 'Nghỉ có phép',
  unmarked: 'Chưa điểm danh sáng'
};
const CUSTOM_PICKER_KEY = '__CUSTOM__';
const emptyPicker = {
  fullName: '',
  phone: '',
  relationship: '',
  identityCard: '',
  photoURL: '',
  vehicleType: '',
  vehiclePlate: '',
  isActive: true
};
const emptyOtpPicker = { studentId: '', fullName: '', phone: '', relationship: '', identityCardLast4: '', photoURL: '', vehicleType: '', vehiclePlate: '' };
const maskLast4Display = (raw) => {
  const digits = String(raw || '').replace(/^\*+/, '').replace(/\D/g, '');
  return digits ? `***${digits.slice(-4)}` : 'Chưa cập nhật';
};

export default function PickupManagement({ embedded = false, classroomId = '', filterDate = '' }) {
  const [searchParams] = useSearchParams();
  const role = getStoredUser()?.role || '';
  const isParent = role === 'parent';
  const isGuard = role === 'guard';

  const [students, setStudents] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [pickupDate, setPickupDate] = useState(filterDate || today());
  const [records, setRecords] = useState([]);
  const [recordPage, setRecordPage] = useState(1);
  const [pickers, setPickers] = useState([]);
  const [pickerDirectory, setPickerDirectory] = useState([]);
  const [form, setForm] = useState({ pickerId: '', expectedPickupTime: '', note: '' });
  const [pickerForm, setPickerForm] = useState(emptyPicker);
  const [pickerToRemove, setPickerToRemove] = useState(null);
  const [confirmationRecord, setConfirmationRecord] = useState(null);
  const [identityVerified, setIdentityVerified] = useState(false);
  const [confirmationNote, setConfirmationNote] = useState('');
  const [photoCompared, setPhotoCompared] = useState(false);
  const [vehicleCompared, setVehicleCompared] = useState(false);
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [otpStudents, setOtpStudents] = useState([]);
  const [otpSearch, setOtpSearch] = useState('');
  const [otpForm, setOtpForm] = useState(emptyOtpPicker);
  const [otpChallenge, setOtpChallenge] = useState(null);
  const [otpCode, setOtpCode] = useState('');
  const [recordSearch, setRecordSearch] = useState('');
  const [recordStatus, setRecordStatus] = useState('');
  const [state, setState] = useState({ loading: true, saving: false, error: '', success: '' });

  // Luồng trả trẻ trực tiếp 1 chạm tại lớp cho Giáo viên / Bảo vệ / BGH
  const [classrooms, setClassrooms] = useState([]);
  const [selectedClassId, setSelectedClassId] = useState(classroomId || '');
  const [rosterData, setRosterData] = useState(null);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [onlyPresentStudents, setOnlyPresentStudents] = useState(true);
  const [rosterSearch, setRosterSearch] = useState('');
  const [selectedPickerByStudent, setSelectedPickerByStudent] = useState({});
  const [customPickerByStudent, setCustomPickerByStudent] = useState({});
  const [handoverStudentId, setHandoverStudentId] = useState('');
  const [supplementaryModalStudent, setSupplementaryModalStudent] = useState(null);
  const recordsReqRef = useRef(0);
  const studentsRef = useRef(students);

  useEffect(() => {
    studentsRef.current = students;
  }, [students]);

  const selected = useMemo(() => students.find((item) => item._id === selectedId), [students, selectedId]);
  const activeClassId = classroomId || selectedClassId;
  const isTodaySelected = pickupDate === today();

  useEffect(() => {
    if (filterDate) {
      setPickupDate(filterDate);
    }
  }, [filterDate]);

  useEffect(() => {
    if (classroomId) {
      setSelectedClassId(classroomId);
    }
  }, [classroomId]);

  const loadClassroomsForStaff = useCallback(async () => {
    if (isParent || isGuard || classroomId) return;
    try {
      const res = await getPickupClassrooms();
      const list = res.data?.data || [];
      setClassrooms(list);
      const preferredNonEmpty = list.find(
        (c) => Number(c.studentCount ?? c.enrolledCount ?? c.statistics?.currentStudents ?? 0) > 0
      );
      setSelectedClassId((prev) => prev || preferredNonEmpty?._id || list[0]?._id || '');
    } catch {
      // Không chặn trang nếu nhân sự không có danh sách lớp riêng
    }
  }, [isParent, isGuard, classroomId]);

  const loadRoster = useCallback(async (targetClassroomId) => {
    if (isParent || isGuard || !targetClassroomId) {
      setRosterData(null);
      return;
    }
    setRosterLoading(true);
    try {
      const res = await getClassroomPickupRoster(targetClassroomId, pickupDate);
      const data = res.data?.data || null;
      setRosterData(data);
      if (data?.roster) {
        setSelectedPickerByStudent((prev) => {
          const next = { ...prev };
          for (const item of data.roster) {
            const sid = String(item.studentId);
            if (next[sid]) continue;
            const pickerOpts = Array.isArray(item?.pickerOptions) ? item.pickerOptions : [];
            if (item.scheduledPickup?.picker?.pickerId) {
              const matched = pickerOpts.find((opt) => opt.pickerId === String(item.scheduledPickup.picker.pickerId));
              if (matched) {
                next[sid] = matched.key;
                continue;
              }
            }
            next[sid] = pickerOpts[0]?.key || CUSTOM_PICKER_KEY;
          }
          return next;
        });
      }
    } catch {
      setRosterData(null);
    } finally {
      setRosterLoading(false);
    }
  }, [isParent, isGuard, pickupDate]);

  const loadStudents = useCallback(async () => {
    if (!isParent) return;
    const response = await api.get('/students', { params: { status: 'all', limit: 100, sortBy: 'fullName' } });
    const items = response.data.data || [];
    const firstId = items[0]?._id || '';
    if (firstId) {
      try {
        const detailRes = await api.get(`/students/${firstId}`);
        const detailItem = detailRes.data?.data;
        if (detailItem) {
          setStudents(items.map((st) => (st._id === firstId ? detailItem : st)));
          setSelectedId((value) => value || firstId);
          return;
        }
      } catch {
        // Fallback giữ danh sách tóm tắt nếu chi tiết tạm lỗi
      }
    }
    setStudents(items);
    setSelectedId((value) => value || firstId);
  }, [isParent]);

  const loadRecords = useCallback(async () => {
    const reqSeq = ++recordsReqRef.current;
    const targetStudentId = isParent ? selectedId : '';
    const isManagerOverview = ['admin', 'principal'].includes(role) && !classroomId;
    const response = await getPickups({
      pickupDate,
      ...(activeClassId && !isParent && !isGuard && !isManagerOverview ? { classroomId: activeClassId } : {}),
      ...(isParent && targetStudentId ? { studentId: targetStudentId } : {})
    });
    if (reqSeq !== recordsReqRef.current) return;
    setRecords(response.data.data || []);
    if (isParent) {
      if (Array.isArray(response.data?.pickerDirectory)) {
        setPickerDirectory(response.data.pickerDirectory);
      } else {
        setPickerDirectory([]);
      }
      const pendingList = response.data?.pendingAuthorizedPickers;
      if (Array.isArray(pendingList) && pendingList.length > 0) {
        setPickers(
          pendingList.map((p) => ({
            ...p,
            _forStudentId: targetStudentId,
            isPendingApproval: true
          }))
        );
      } else {
        // NOTE: Đồng bộ sạch danh sách người đón theo đúng học sinh đang chọn khi pendingAuthorizedPickers rỗng,
        // tránh giữ nhầm người đón chờ duyệt của con trước sang con sau.
        const currentStudent = studentsRef.current.find((st) => String(st._id) === String(targetStudentId));
        setPickers(Array.isArray(currentStudent?.authorizedPickers) ? currentStudent.authorizedPickers : []);
      }
    }
  }, [isParent, isGuard, role, classroomId, pickupDate, selectedId, activeClassId]);

  const load = useCallback(async () => {
    try {
      setState((old) => ({ ...old, loading: true, error: '' }));
      await Promise.all([loadStudents(), loadClassroomsForStaff(), loadRecords()]);
      if (!isParent && !isGuard && activeClassId) {
        await loadRoster(activeClassId);
      }
      setState((old) => ({ ...old, loading: false }));
    } catch (error) {
      setState({ loading: false, saving: false, success: '', error: error.response?.data?.message || 'Không thể tải lịch đón trẻ.' });
    }
  }, [loadRecords, loadStudents, loadClassroomsForStaff, loadRoster, isParent, isGuard, activeClassId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  // Tự động làm mới danh sách đón trả trẻ trong ngày khi bé quét mặt/thẻ ra về ở cổng Hikvision
  useEffect(() => {
    if (!isTodaySelected) return undefined;
    const onLiveGate = (evt) => {
      const detail = evt?.detail;
      if (detail?.type !== 'STUDENT_GATE_SCAN') return;
      if (!isParent && activeClassId && detail.classroomId && String(detail.classroomId) !== String(activeClassId)) {
        return;
      }
      void loadRecords();
      if (!isParent && activeClassId) {
        void loadRoster(activeClassId);
      }
    };
    window.addEventListener('hoanang:campus-live-event', onLiveGate);
    return () => window.removeEventListener('hoanang:campus-live-event', onLiveGate);
  }, [isTodaySelected, isParent, activeClassId, loadRecords, loadRoster]);

  useEffect(() => {
    if (!isParent || !selectedId) return undefined;
    const currentItem = students.find((st) => st._id === selectedId);
    if (!currentItem || Array.isArray(currentItem.authorizedPickers)) return undefined;
    let cancelled = false;
    api
      .get(`/students/${selectedId}`)
      .then((res) => {
        const detail = res.data?.data;
        if (!cancelled && detail) {
          setStudents((prev) => prev.map((st) => (st._id === selectedId ? detail : st)));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isParent, selectedId, students]);

  useEffect(() => {
    if (selected) {
      setPickers((curr) => {
        // Giữ danh sách chờ duyệt mới nhất chỉ khi thuộc đúng học sinh đang chọn
        if (
          curr.length > 0 &&
          curr.some((item) => item.isPendingApproval && String(item._forStudentId) === String(selected._id))
        ) {
          return curr;
        }
        return selected.authorizedPickers || [];
      });
    }
  }, [selected]);

  // Khóa cuộn trang bên ngoài và hỗ trợ phím Esc cho cả 3 hộp thoại Modal trong màn hình Đón trả trẻ
  const hasActiveModal = Boolean(confirmationRecord || showOtpModal || pickerToRemove != null || supplementaryModalStudent);
  useEffect(() => {
    if (!hasActiveModal) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleEsc = (e) => {
      if (e.key !== 'Escape' || state.saving || handoverStudentId) return;
      if (supplementaryModalStudent) setSupplementaryModalStudent(null);
      else if (confirmationRecord) setConfirmationRecord(null);
      else if (showOtpModal) setShowOtpModal(false);
      else if (pickerToRemove != null) setPickerToRemove(null);
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleEsc);
    };
  }, [hasActiveModal, confirmationRecord, showOtpModal, pickerToRemove, supplementaryModalStudent, state.saving, handoverStudentId]);

  const handleDirectHandover = async (rosterItem, supplementaryAttendance = null) => {
    const sid = String(rosterItem.studentId);
    if (handoverStudentId) return;

    // [P0-5] Không cho phép trả trẻ khi bé chưa được điểm danh sáng (hoặc đang ghi vắng):
    // bắt buộc mở hộp thoại bổ sung điểm danh kèm lý do trước.
    if (!rosterItem.isPresentToday && !supplementaryAttendance?.confirmed) {
      setSupplementaryModalStudent(rosterItem);
      return;
    }

    const optionsList = Array.isArray(rosterItem?.pickerOptions) ? rosterItem.pickerOptions : [];
    const chosenKey = selectedPickerByStudent[sid] || optionsList[0]?.key || CUSTOM_PICKER_KEY;
    const chosenOption = optionsList.find((opt) => opt.key === chosenKey);
    const customInfo = {
      ...EMPTY_ADHOC_PICKER_DRAFT,
      ...(customPickerByStudent[sid] || {})
    };

    if (chosenKey === CUSTOM_PICKER_KEY || !chosenOption) {
      const adHocErr = validateAdHocPickerDraft(customInfo);
      if (adHocErr) {
        setState((old) => ({ ...old, error: `${rosterItem.fullName}: ${adHocErr}`, success: '' }));
        return;
      }
    }

    setHandoverStudentId(sid);
    setState((old) => ({ ...old, error: '', success: '' }));
    try {
      const payload = {
        studentId: rosterItem.studentId,
        pickupDate,
        ...(supplementaryAttendance?.confirmed ? { supplementaryAttendance } : {}),
        ...(chosenOption
          ? {
              pickerKey: chosenOption.key,
              pickerId: chosenOption.pickerId || undefined,
              pickerFullName: chosenOption.fullName,
              pickerPhone: chosenOption.phone,
              pickerRelationship: chosenOption.relationship
            }
          : {
              isAdHocPicker: true,
              pickerKey: CUSTOM_PICKER_KEY,
              pickerFullName: String(customInfo.fullName || '').trim(),
              pickerPhone: String(customInfo.phone || '').trim(),
              pickerRelationship: String(customInfo.relationship || 'Người thân').trim(),
              parentVerified: Boolean(customInfo.parentVerified),
              parentVerificationMethod: customInfo.parentVerificationMethod || 'phone_call',
              parentVerificationNote: String(customInfo.parentVerificationNote || '').trim()
            })
      };
      const res = await directHandoverPickup(payload);
      setSupplementaryModalStudent(null);
      await Promise.all([loadRoster(activeClassId), loadRecords()]);
      setState((old) => ({ ...old, success: res.data?.message || `Đã xác nhận trả ${prefixBeName(rosterItem.fullName)}.` }));
    } catch (error) {
      setState((old) => ({
        ...old,
        error: error.response?.data?.message || 'Không thể xác nhận trả trẻ.',
        success: ''
      }));
    } finally {
      setHandoverStudentId('');
    }
  };

  const handleSaveSupplementaryAttendanceOnly = async (supData) => {
    if (!supplementaryModalStudent || !activeClassId || handoverStudentId) return;
    const sid = String(supplementaryModalStudent.studentId);
    setHandoverStudentId(sid);
    setState((old) => ({ ...old, error: '', success: '' }));
    try {
      const checkInIso = new Date(`${pickupDate}T${supData.checkInTime || '07:45'}:00+07:00`).toISOString();
      await createBulkAttendance({
        classroomId: activeClassId,
        attendDate: pickupDate,
        records: [
          {
            studentId: supplementaryModalStudent.studentId,
            status: supData.status || 'present',
            checkInTime: checkInIso,
            note: `[Bổ sung điểm danh]: ${supData.reason}`
          }
        ]
      });
      const studentName = supplementaryModalStudent.fullName;
      setSupplementaryModalStudent(null);
      await loadRoster(activeClassId);
      setState((old) => ({
        ...old,
        success: `Đã bổ sung điểm danh sáng cho ${prefixBeName(studentName)}. Nút Trả trẻ đã được mở khóa.`
      }));
    } catch (error) {
      setState((old) => ({
        ...old,
        error: error.response?.data?.message || 'Không thể lưu điểm danh bổ sung.',
        success: ''
      }));
    } finally {
      setHandoverStudentId('');
    }
  };

  const handleUndoHandover = async (rosterItem) => {
    if (!rosterItem.confirmedPickupId || handoverStudentId) return;
    const ok = (await confirmAction(
      `Hoàn tác trạng thái đã đón của ${prefixBeName(rosterItem.fullName)} (do bấm nhầm hoặc cần chọn lại người đón)?`
    ));
    if (!ok) return;

    const sid = String(rosterItem.studentId);
    setHandoverStudentId(sid);
    setState((old) => ({ ...old, error: '', success: '' }));
    try {
      const res = await undoHandoverPickup(rosterItem.confirmedPickupId, 'Hoàn tác thao tác trả trẻ tại lớp');
      await Promise.all([loadRoster(activeClassId), loadRecords()]);
      setState((old) => ({ ...old, success: res.data?.message || `Đã hoàn tác trạng thái đón của ${prefixBeName(rosterItem.fullName)}.` }));
    } catch (error) {
      setState((old) => ({
        ...old,
        error: error.response?.data?.message || 'Không thể hoàn tác bàn giao.',
        success: ''
      }));
    } finally {
      setHandoverStudentId('');
    }
  };

  const persistPickersImmediately = async (nextPickers, successMsg, autoSelectNewPicker = false) => {
    if (!selected) return false;
    try {
      setState((old) => ({ ...old, saving: true, error: '', success: '' }));
      const cleanList = nextPickers.map((picker) => {
        const rest = { ...picker };
        const rawId = rest._id;
        delete rest._id;
        delete rest.isPendingApproval;
        delete rest._forStudentId;
        return String(rawId || '').startsWith('new-') ? rest : { _id: rawId, ...rest };
      });
      const res = await saveParentAuthorizedPickers(selected._id, cleanList);
      const savedPickers = (res.data?.data?.authorizedPickers || cleanList).map((p) => ({
        ...p,
        _forStudentId: selected._id,
        isPendingApproval: true
      }));
      setPickers(savedPickers);
      if (Array.isArray(res.data?.data?.pickerDirectory)) {
        const dir = res.data.data.pickerDirectory;
        setPickerDirectory(dir);
        if (autoSelectNewPicker) {
          const newestPending = [...dir].reverse().find((opt) => opt.isPendingApproval);
          if (newestPending) {
            setForm((prev) => ({ ...prev, pickerId: newestPending.optionValue }));
          }
        }
      } else {
        await loadRecords();
      }
      setState({
        loading: false,
        saving: false,
        error: '',
        success: res.data?.message || successMsg
      });
      return true;
    } catch (error) {
      setState((old) => ({
        ...old,
        saving: false,
        error: error.response?.data?.message || 'Không thể lưu người được ủy quyền.',
        success: ''
      }));
      return false;
    }
  };

  const addAndSubmitPicker = async () => {
    if (state.saving || !selected) return;
    if (!pickerForm.fullName.trim()) {
      setState((old) => ({ ...old, error: 'Vui lòng nhập họ tên người được ủy quyền đón bé.', success: '' }));
      return;
    }
    const cleanPhone = String(pickerForm.phone || '').trim();
    if (!cleanPhone || !/^[0-9+().\s-]{8,20}$/.test(cleanPhone) || cleanPhone.replace(/\D/g, '').length < 8) {
      setState((old) => ({ ...old, error: 'Vui lòng nhập số điện thoại hợp lệ (từ 8–15 chữ số) của người đón.', success: '' }));
      return;
    }
    if (!String(pickerForm.relationship || '').trim()) {
      setState((old) => ({ ...old, error: 'Vui lòng chọn mối quan hệ của người đón với bé.', success: '' }));
      return;
    }
    const cleanIdCard = String(pickerForm.identityCard || '').replace(/\s+/g, '').trim();
    if (!cleanIdCard || !/^(\d{4}|\d{9}|\d{12})$/.test(cleanIdCard)) {
      setState((old) => ({
        ...old,
        error: 'Vui lòng nhập Số CCCD hợp lệ của người đón (9 số, 12 số hoặc 4 số cuối).',
        success: ''
      }));
      return;
    }

    const nextPickers = [
      ...pickers,
      {
        ...pickerForm,
        fullName: pickerForm.fullName.trim(),
        phone: cleanPhone,
        identityCard: cleanIdCard,
        _id: `new-${Date.now()}`
      }
    ];
    const ok = await persistPickersImmediately(
      nextPickers,
      'Đã lưu và gửi nhà trường phê duyệt người đón mới. Bạn có thể đặt lịch hẹn đón trong mục Người đón hôm nay.',
      true
    );
    if (ok) {
      setPickerForm(emptyPicker);
    }
  };

  const togglePickerActive = async (index, isActive) => {
    const updated = pickers.map((entry, idx) => (idx === index ? { ...entry, isActive } : entry));
    setPickers(updated);
    await persistPickersImmediately(updated, 'Đã cập nhật trạng thái người đón và gửi nhà trường phê duyệt.');
  };

  const removePicker = async () => {
    if (state.saving) return;
    if (pickerToRemove == null || !selected) return;
    const remaining = pickers.filter((_, index) => index !== pickerToRemove);
    const ok = await persistPickersImmediately(
      remaining,
      'Đã gửi yêu cầu xóa người được ủy quyền để nhà trường phê duyệt.'
    );
    if (ok) {
      setPickerToRemove(null);
    }
  };

  const parentSelectablePickers = useMemo(() => {
    if (pickerDirectory.length > 0) return pickerDirectory;
    const fallback = [];
    const seen = new Set();
    for (let idx = 0; idx < (selected?.parents || []).length; idx += 1) {
      const p = selected.parents[idx];
      if (!p?.fullName) continue;
      const key = `${p.fullName.toLowerCase()}|${String(p.phone || '').slice(-4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      fallback.push({
        optionValue: `parent:${idx}`,
        fullName: p.fullName,
        relationship: p.relationship === 'father' ? 'Bố' : p.relationship === 'mother' ? 'Mẹ' : 'Phụ huynh',
        isPendingApproval: false
      });
    }
    for (const pk of pickers) {
      if (!pk || pk.isActive === false || !pk.fullName) continue;
      const key = `${pk.fullName.toLowerCase()}|${String(pk.phone || '').slice(-4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      fallback.push({
        optionValue: pk.isPendingApproval ? `pending:${pk._id}` : String(pk._id),
        fullName: pk.fullName,
        relationship: pk.relationship || 'Người được ủy quyền',
        isPendingApproval: Boolean(pk.isPendingApproval)
      });
    }
    return fallback;
  }, [pickerDirectory, selected, pickers]);

  const submitPickup = async (event) => {
    event.preventDefault();
    if (state.saving) return;
    if (!selected) {
      setState((old) => ({ ...old, error: 'Vui lòng chọn học sinh cần đăng ký đón.', success: '' }));
      return;
    }
    if (!form.pickerId) {
      setState((old) => ({ ...old, error: 'Vui lòng chọn người đón hôm nay trong danh sách.', success: '' }));
      return;
    }
    try {
      setState((old) => ({ ...old, saving: true, error: '', success: '' }));
      const res = await createPickupRequest({ studentId: selected._id, pickupDate, ...form });
      setForm({ pickerId: '', expectedPickupTime: '', note: '' });
      await loadRecords();
      setState({
        loading: false,
        saving: false,
        error: '',
        success: res.data?.message || 'Đã tạo lịch đón trẻ và sinh Mã QR bàn giao hôm nay.'
      });
    } catch (error) {
      setState((old) => ({ ...old, saving: false, error: error.response?.data?.message || 'Không thể đăng ký đón trẻ.', success: '' }));
    }
  };

  const confirm = async (id) => {
    if (state.saving) return;
    try {
      setState((old) => ({ ...old, saving: true, error: '', success: '' }));
      await confirmScheduledPickup(id, { identityVerified, confirmationNote, photoCompared, vehicleCompared });
      await Promise.all([loadRecords(), activeClassId ? loadRoster(activeClassId) : Promise.resolve()]);
      setConfirmationRecord(null);
      setState({ loading: false, saving: false, error: '', success: 'Đã xác nhận bàn giao trẻ và gửi thông báo cho phụ huynh.' });
    } catch (error) {
      setState((old) => ({ ...old, saving: false, error: error.response?.data?.message || 'Không thể xác nhận bàn giao.', success: '' }));
    }
  };

  const searchOtpStudents = async () => {
    try {
      const response = await searchGuardStudents({ search: otpSearch, page: 1 });
      setOtpStudents(response.data.data || []);
    } catch (error) {
      setState((old) => ({ ...old, error: error.response?.data?.message || 'Không thể tìm học sinh.' }));
    }
  };

  const requestOtp = async (event) => {
    event.preventDefault();
    if (state.saving) return;
    try {
      setState((old) => ({ ...old, saving: true, error: '', success: '' }));
      const response = await requestGuardPickupOtp(otpForm);
      setOtpChallenge(response.data.data);
      setState((old) => ({ ...old, saving: false, success: response.data.message }));
    } catch (error) {
      setState((old) => ({ ...old, saving: false, error: error.response?.data?.message || 'Không thể gửi OTP.' }));
    }
  };

  const verifyOtp = async () => {
    if (state.saving) return;
    try {
      setState((old) => ({ ...old, saving: true, error: '', success: '' }));
      await verifyGuardPickupOtp(otpChallenge.challengeId, otpCode);
      await Promise.all([loadRecords(), activeClassId ? loadRoster(activeClassId) : Promise.resolve()]);
      setShowOtpModal(false);
      setOtpChallenge(null);
      setOtpCode('');
      setOtpForm(emptyOtpPicker);
      setState((old) => ({ ...old, saving: false, success: 'OTP hợp lệ. Đã tạo lịch đón thay trong hôm nay.' }));
    } catch (error) {
      setState((old) => ({ ...old, saving: false, error: error.response?.data?.message || 'Không thể xác nhận OTP.' }));
    }
  };

  const cancel = async (id) => {
    if (state.saving) return;
    if (!(await confirmAction('Xác nhận hủy lịch đón trẻ đã đăng ký này? Mã QR đón trẻ gắn với lịch này cũng sẽ hết hiệu lực.'))) return;
    try {
      setState((old) => ({ ...old, saving: true, error: '', success: '' }));
      await cancelScheduledPickup(id, {});
      await loadRecords();
      setState({ loading: false, saving: false, error: '', success: 'Đã hủy lịch đón trẻ.' });
    } catch (error) {
      setState((old) => ({ ...old, saving: false, error: error.response?.data?.message || 'Không thể hủy lịch đón trẻ.', success: '' }));
    }
  };

  const visibleRoster = useMemo(() => {
    const items = rosterData?.roster || [];
    const hasAnyMorningPresent = items.some((it) => it.isPresentToday);
    return items.filter((it) => {
      if (onlyPresentStudents && hasAnyMorningPresent && !it.isPresentToday && !it.departed) {
        return false;
      }
      if (rosterSearch.trim()) {
        const q = rosterSearch.trim().toLocaleLowerCase('vi');
        return `${it.fullName} ${it.studentCode || ''}`.toLocaleLowerCase('vi').includes(q);
      }
      return true;
    });
  }, [rosterData, onlyPresentStudents, rosterSearch]);

  const visibleRecords = records.filter(
    (record) =>
      (!searchParams.get('studentId') || String(record.studentId) === searchParams.get('studentId')) &&
      (!recordStatus || record.status === recordStatus) &&
      `${record.studentName} ${record.className} ${record.picker?.fullName}`.toLocaleLowerCase('vi').includes(recordSearch.toLocaleLowerCase('vi'))
  );
  const currentRecordPage = Math.min(recordPage, Math.max(1, Math.ceil(visibleRecords.length / 10)));

  const content = (
    <>
      {state.error && <div className="form-error">{state.error}</div>}
      {state.success && <div className="timekeeping-notice success">{state.success}</div>}

      {!embedded && (
        <section className="pickup-toolbar content-card">
          <label>
            Ngày đón
            <DatePickerInput
              value={pickupDate}
              onChange={(event) => {
                setPickupDate(event.target.value);
                setRecordPage(1);
                setState((old) => ({ ...old, error: '', success: '' }));
              }}
            />
          </label>
          {!isParent && !isGuard && classrooms.length > 0 && (
            <label>
              Lớp trả trẻ nhanh
              <select
                value={selectedClassId}
                onChange={(event) => {
                  setSelectedClassId(event.target.value);
                  setRecordPage(1);
                  setState((old) => ({ ...old, error: '', success: '' }));
                }}
              >
                {classrooms.map((cls) => (
                  <option key={cls._id} value={cls._id}>
                    {cls.name} {cls.campus && cls.campus !== 'Cơ sở chính' ? `(${cls.campus})` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          {isParent && students.length > 1 && (
            <label>
              Học sinh
              <select
                value={selectedId}
                onChange={(event) => {
                  setSelectedId(event.target.value);
                  setRecordPage(1);
                  setPickers([]);
                  setPickerDirectory([]);
                  setForm({ pickerId: '', expectedPickupTime: '', note: '' });
                  setPickerForm(emptyPicker);
                  setState((old) => ({ ...old, error: '', success: '' }));
                }}
              >
                {students.map((student) => (
                  <option key={student._id} value={student._id}>
                    {student.fullName} · {student.currentClassName || 'Chưa xếp lớp'}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!isParent && (
            <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <button type="button" className="button button-secondary" onClick={load} disabled={state.loading}>
                <Icon name="refresh" size={16} /> Làm mới
              </button>
              <button
                type="button"
                className="button button-soft-violet"
                onClick={() => {
                  setShowOtpModal(true);
                  setOtpChallenge(null);
                  void searchOtpStudents();
                }}
              >
                <Icon name="phone" size={16} /> Xác thực OTP Phụ huynh
              </button>
            </div>
          )}
        </section>
      )}

      {/* KHU VỰC XÁC THỰC ĐÓN TRẢ TRẺ DÀNH RIÊNG CHO BẢO VỆ TRỰC CỔNG */}
      {isGuard && (
        <section className="content-card" style={{ marginBottom: '18px' }}>
          <div className="card-heading" style={{ flexWrap: 'wrap', gap: 12 }}>
            <div>
              <p className="card-kicker">AN NINH CỔNG TRƯỜNG · ĐỐI CHIẾU NGƯỜI ĐÓN</p>
              <h2>Đối chiếu Người đón Ủy quyền hoặc Xác thực OTP Phụ huynh</h2>
              <p>
                Bảo vệ kiểm tra CCCD / danh sách người đón đã đăng ký bên dưới; trường hợp người thân phát sinh đột xuất chưa có trong danh sách, bấm gửi &amp; xác thực Mã OTP 6 số với Phụ huynh.
              </p>
            </div>
            <button
              type="button"
              className="button button-primary"
              disabled={!isTodaySelected || state.saving}
              onClick={() => {
                setShowOtpModal(true);
                setOtpChallenge(null);
                void searchOtpStudents();
              }}
            >
              <Icon name="phone" size={16} /> Gửi &amp; Xác thực Mã OTP
            </button>
          </div>
        </section>
      )}

      {/* BẢNG TRẢ TRẺ 1 CHẠM TẠI LỚP CHO GIÁO VIÊN & BAN GIÁM HIỆU (ẨN HOÀN TOÀN ĐỐI VỚI BẢO VỆ - BV-06) */}
      {!isParent && !isGuard && activeClassId && (
        <section className="content-card student-list-card" style={{ marginBottom: '18px' }}>
          <div className="list-toolbar" style={{ flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <p className="card-kicker">TRẢ TRẺ TRỰC TIẾP TẠI LỚP</p>
              <h2>
                {rosterData?.classroom?.name ? `Lớp ${rosterData.classroom.name}` : 'Danh sách trả trẻ'} · Ngày {dateText(pickupDate)}
              </h2>
              <p>
                Chọn Bố/Mẹ hoặc người được ủy quyền trong hồ sơ rồi bấm <strong>Trả trẻ</strong> (không bắt buộc phụ huynh phải đặt lịch trước trên web).
              </p>
            </div>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
              {rosterData?.summary && (
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', fontSize: '13px' }}>
                  <span className="student-status enrolled">Có mặt: {rosterData.summary.presentCount}</span>
                  <span className="student-status temporarily_absent">Chờ đón: {rosterData.summary.waitingCount}</span>
                  <span className="student-status pickup-confirmed">Đã về: {rosterData.summary.departedCount}</span>
                </div>
              )}
              {embedded && (
                <button
                  type="button"
                  className="button button-soft-violet"
                  onClick={() => {
                    setShowOtpModal(true);
                    setOtpChallenge(null);
                    void searchOtpStudents();
                  }}
                >
                  <Icon name="phone" size={15} /> Người đón lạ (OTP)
                </button>
              )}
            </div>
          </div>

          <div className="student-filters" style={{ padding: '0 22px 14px', display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
            <label className="search-box" style={{ minWidth: '240px' }}>
              <Icon name="search" size={16} />
              <input
                value={rosterSearch}
                onChange={(e) => setRosterSearch(e.target.value)}
                placeholder="Tìm tên bé hoặc mã học sinh..."
              />
            </label>
            <label className="kx-inline-checkbox-label">
              <input
                type="checkbox"
                checked={onlyPresentStudents}
                onChange={(e) => setOnlyPresentStudents(e.target.checked)}
              />
              <span>Ưu tiên hiện trẻ có mặt hôm nay</span>
            </label>
            {rosterData?.summary?.presentCount === 0 && rosterData?.summary?.totalStudents > 0 && (
              <small style={{ color: '#b45309', fontWeight: 600 }}>
                Lưu ý: Lớp chưa ghi nhận điểm danh buổi sáng nên đang hiển thị toàn bộ học sinh của lớp.
              </small>
            )}
          </div>

          {rosterLoading ? (
            <div className="inline-loader"><span className="loading-orb" />Đang tải danh sách lớp...</div>
          ) : visibleRoster.length > 0 ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Học sinh</th>
                    <th>Điểm danh sáng</th>
                    <th>Người đón (Bố / Mẹ / Ủy quyền)</th>
                    <th>Trạng thái / Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRoster.map((item) => {
                    const sid = String(item.studentId);
                    const pickerOpts = Array.isArray(item?.pickerOptions) ? item.pickerOptions : [];
                    const selectedKey = selectedPickerByStudent[sid] || pickerOpts[0]?.key || CUSTOM_PICKER_KEY;
                    const isCustom = selectedKey === CUSTOM_PICKER_KEY;
                    const customVal = customPickerByStudent[sid] || { fullName: '', relationship: 'Người thân', phone: '' };
                    const isSubmittingThis = handoverStudentId === sid;

                    return (
                      <tr key={sid}>
                        <td>
                          <strong>{item.fullName}</strong>
                          <small style={{ display: 'block', color: '#64748b' }}>Mã HS: {item.studentCode}</small>
                          {item.scheduledPickup && !item.departed && (
                            <span style={{ display: 'inline-block', marginTop: '4px', fontSize: '12px', color: '#0369a1', fontWeight: 600 }}>
                              PH hẹn đón: {item.scheduledPickup.picker?.fullName}
                              {item.scheduledPickup.expectedPickupTime ? ` (${item.scheduledPickup.expectedPickupTime})` : ''}
                            </span>
                          )}
                        </td>
                        <td>
                          <span className={`status-badge ${item.attendanceStatus === 'unmarked' ? 'absent_permission' : item.attendanceStatus}`}>
                            <i />
                            {attendanceBadgeText[item.attendanceStatus] || item.attendanceStatus}
                          </span>
                        </td>
                        <td>
                          {item.departed ? (
                            <div>
                              <strong>{item.departedPickerName || 'Phụ huynh'}</strong>
                              {item.departedRelationship && <small> ({item.departedRelationship})</small>}
                            </div>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxWidth: '340px' }}>
                              <select
                                value={selectedKey}
                                disabled={!isTodaySelected || isSubmittingThis}
                                onChange={(e) => setSelectedPickerByStudent((prev) => ({ ...prev, [sid]: e.target.value }))}
                                style={{ padding: '7px 10px', borderRadius: '8px', border: '1px solid #DFD3B6' }}
                              >
                                {pickerOpts.map((opt) => (
                                  <option key={opt.key} value={opt.key}>
                                    {opt.relationship}: {opt.fullName}{opt.phone ? ` · ${opt.phone}` : ''}
                                  </option>
                                ))}
                                <option value={CUSTOM_PICKER_KEY}>+ Nhập người đón khác...</option>
                              </select>
                              {isCustom && (
                                <AdHocPickerFields
                                  value={customVal}
                                  onChange={(nextDraft) =>
                                    setCustomPickerByStudent((prev) => ({
                                      ...prev,
                                      [sid]: nextDraft
                                    }))
                                  }
                                />
                              )}
                            </div>
                          )}
                        </td>
                        <td>
                          {item.departed ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <div>
                                <span className="student-status enrolled">
                                  ✓ Đã đón {item.departedAt ? new Date(item.departedAt).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' }) : ''}
                                </span>
                                {item.departedConfirmedBy && (
                                  <small style={{ display: 'block', color: '#64748b', marginTop: '3px' }}>
                                    GV: {item.departedConfirmedBy}
                                  </small>
                                )}
                              </div>
                              {isTodaySelected && item.confirmedPickupId && (
                                <button
                                  type="button"
                                  className="button button-soft-amber"
                                  disabled={Boolean(handoverStudentId)}
                                  onClick={() => handleUndoHandover(item)}
                                  title="Hoàn tác nếu bấm nhầm học sinh hoặc chọn nhầm người đón"
                                  style={{ padding: '4px 12px', fontSize: '13px' }}
                                >
                                  {isSubmittingThis ? 'Đang xử lý...' : 'Hoàn tác'}
                                </button>
                              )}
                            </div>
                          ) : item.isPresentToday ? (
                            <button
                              type="button"
                              className="button button-emerald"
                              disabled={!isTodaySelected || Boolean(handoverStudentId)}
                              onClick={() => handleDirectHandover(item)}
                            >
                              <Icon name="check" size={16} />
                              {isSubmittingThis ? 'Đang lưu...' : 'Trả trẻ'}
                            </button>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                              <button
                                type="button"
                                className="button button-soft-amber"
                                disabled={!isTodaySelected || Boolean(handoverStudentId)}
                                onClick={() => setSupplementaryModalStudent(item)}
                                title="Cần bổ sung điểm danh có mặt kèm lý do trước khi được trả trẻ"
                              >
                                <Icon name="alertTriangle" size={15} />
                                Bổ sung điểm danh
                              </button>
                              <small style={{ color: '#92400E', fontSize: 11.5, fontWeight: 600 }}>
                                Khóa trả trẻ khi chưa điểm danh
                              </small>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state compact">Không có học sinh phù hợp trong danh sách trả trẻ.</div>
          )}
        </section>
      )}

      {isParent && selected && (
        <section className="pickup-parent-grid">
          <article className="content-card pickup-card">
            <div className="card-heading">
              <div>
                <p className="card-kicker">DANH SÁCH ỦY QUYỀN</p>
                <h2>Người được phép đón {selected.fullName}</h2>
              </div>
              <span className="history-count">{pickers.filter((item) => item.isActive !== false).length} người hoạt động</span>
            </div>
            <p className="pickup-help">Bố/Mẹ trong hồ sơ đã được thêm sẵn. Bạn có thể đăng ký thêm Ông/Bà hoặc người thân được phép đón bé.</p>
            <div className="pickup-picker-list">
              {pickers.length ? pickers.map((picker, index) => (
                <article key={picker._id || index}>
                  {picker.photoURL ? <img className="pickup-picker-avatar" src={picker.photoURL} alt={picker.fullName} /> : <span className="student-avatar">{picker.fullName?.charAt(0) || 'N'}</span>}
                  <div>
                    <strong>
                      {picker.fullName}
                      {picker.isPendingApproval && (
                        <span
                          style={{
                            display: 'inline-block',
                            marginLeft: 8,
                            padding: '2px 8px',
                            borderRadius: 6,
                            background: '#FEF3C7',
                            color: '#92400E',
                            fontSize: 11.5,
                            fontWeight: 700
                          }}
                        >
                          Chờ duyệt · Đối chiếu CCCD gốc
                        </span>
                      )}
                    </strong>
                    <small>
                      {formatPickerRelationLabel(picker.relationship) || 'Người được ủy quyền'}
                      {picker.phone ? ` · SĐT: ${picker.phone}` : ''}
                      {picker.identityCard ? ` · CCCD: ***${String(picker.identityCard).replace(/\D/g, '').slice(-4)}` : ''}
                    </small>
                    {(picker.vehicleType || picker.vehiclePlate) && <small>{picker.vehicleType || 'Phương tiện'} · {picker.vehiclePlate || 'Chưa có biển số'}</small>}
                  </div>
                  <label className="pickup-active">
                    <input
                      type="checkbox"
                      disabled={state.saving}
                      checked={picker.isActive !== false}
                      onChange={(event) => togglePickerActive(index, event.target.checked)}
                    /> Hoạt động
                  </label>
                  <button
                    type="button"
                    disabled={state.saving}
                    aria-label={`Xóa ${picker.fullName}`}
                    onClick={() => {
                      setState((old) => (old.error ? { ...old, error: '' } : old));
                      setPickerToRemove(index);
                    }}
                  >
                    ×
                  </button>
                </article>
              )) : <div className="empty-state compact">Chưa khai báo thêm người đón ủy quyền (Bố/Mẹ trong hồ sơ đã có sẵn bên phải).</div>}
            </div>
            <div className="pickup-picker-form">
              <label>Họ và tên *<input value={pickerForm.fullName} maxLength="120" onChange={(event) => setPickerForm({ ...pickerForm, fullName: event.target.value })} placeholder="Ví dụ: Nguyễn Văn Hùng" /></label>
              <label>
                Quan hệ *
                <select value={pickerForm.relationship} onChange={(event) => setPickerForm({ ...pickerForm, relationship: event.target.value })}>
                  <option value="">Chọn quan hệ</option>
                  {PICKER_RELATION_OPTIONS.map((rel) => (
                    <option key={rel} value={rel}>{rel}</option>
                  ))}
                </select>
              </label>
              <label>Số điện thoại *<input value={pickerForm.phone} maxLength="15" onChange={(event) => setPickerForm({ ...pickerForm, phone: event.target.value })} placeholder="0901 234 567" /></label>
              <label>
                Số CCCD (9, 12 số hoặc 4 số cuối) *
                <input
                  inputMode="numeric"
                  maxLength="12"
                  value={pickerForm.identityCard}
                  onChange={(event) => setPickerForm({ ...pickerForm, identityCard: event.target.value.replace(/\D/g, '') })}
                  placeholder="Nhập 12 số hoặc 4 số cuối CCCD"
                />
              </label>
              <PickerPortraitUploadField
                photoURL={pickerForm.photoURL}
                disabled={state.saving}
                onChange={(nextPhoto) => setPickerForm({ ...pickerForm, photoURL: nextPhoto })}
              />
              <label>
                Phương tiện
                <select value={pickerForm.vehicleType} onChange={(event) => setPickerForm({ ...pickerForm, vehicleType: event.target.value })}>
                  {VEHICLE_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </label>
              <label>Biển số xe<input value={pickerForm.vehiclePlate} maxLength="20" onChange={(event) => setPickerForm({ ...pickerForm, vehiclePlate: event.target.value.toUpperCase() })} /></label>
              <div className="form-actions" style={{ gridColumn: '1 / -1', marginTop: 4 }}>
                <button type="button" className="button button-primary" disabled={state.saving} onClick={addAndSubmitPicker}>
                  <Icon name="check" size={16} />
                  {state.saving ? 'Đang lưu & gửi duyệt...' : 'Lưu & Gửi duyệt người đón'}
                </button>
              </div>
              <p className="pickup-add-help" style={{ gridColumn: '1 / -1' }}>
                Lưu 1 chạm lên hệ thống. Trong thời gian chờ nhà trường duyệt hồ sơ, bạn vẫn có thể chọn người đón này ở khung <strong>Người đón hôm nay</strong> để báo lịch đón (Giáo viên &amp; Bảo vệ sẽ đối chiếu CCCD gốc khi bàn giao bé).
              </p>
            </div>
          </article>

          <article className="content-card pickup-card">
            <div className="card-heading">
              <div>
                <p className="card-kicker">ĐẶT LỊCH HẸN ĐÓN TRONG NGÀY</p>
                <h2>Người đón hôm nay</h2>
              </div>
            </div>
            <form className="student-form-grid pickup-request-form" onSubmit={submitPickup}>
              <label className="form-wide">
                Người đón hôm nay
                <select value={form.pickerId} onChange={(event) => setForm({ ...form, pickerId: event.target.value })} required>
                  <option value="">-- Chọn Bố/Mẹ hoặc người đón ủy quyền --</option>
                  {parentSelectablePickers.map((opt) => (
                    <option key={opt.optionValue} value={opt.optionValue}>
                      {opt.fullName} · {formatPickerRelationLabel(opt.relationship) || 'Người đón'}
                      {opt.isPendingApproval ? ' [Chờ duyệt — Đối chiếu CCCD gốc tại cổng]' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <div>
                <span style={{ display: 'block', fontWeight: 700, fontSize: 13.5, color: '#2B3A2F', marginBottom: 6 }}>
                  Giờ dự kiến (24 giờ)
                </span>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 6, alignItems: 'center' }}>
                  <select
                    aria-label="Giờ đón dự kiến (06–20 giờ)"
                    value={form.expectedPickupTime ? String(form.expectedPickupTime).split(':')[0] || '' : ''}
                    onChange={(event) => {
                      const nextHour = event.target.value;
                      if (!nextHour) {
                        setForm({ ...form, expectedPickupTime: '' });
                        return;
                      }
                      const curMin = form.expectedPickupTime ? String(form.expectedPickupTime).split(':')[1] || '00' : '00';
                      setForm({ ...form, expectedPickupTime: `${nextHour}:${curMin}` });
                    }}
                  >
                    <option value="">-- Giờ --</option>
                    {['06', '07', '08', '09', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20'].map((hh) => (
                      <option key={hh} value={hh}>{hh} giờ</option>
                    ))}
                  </select>
                  <strong style={{ color: '#4B5E51' }}>:</strong>
                  <select
                    aria-label="Phút đón dự kiến"
                    disabled={!form.expectedPickupTime}
                    value={form.expectedPickupTime ? String(form.expectedPickupTime).split(':')[1] || '00' : '00'}
                    onChange={(event) => {
                      const curHour = String(form.expectedPickupTime || '16:00').split(':')[0] || '16';
                      setForm({ ...form, expectedPickupTime: `${curHour}:${event.target.value}` });
                    }}
                  >
                    {['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'].map((mm) => (
                      <option key={mm} value={mm}>{mm} phút</option>
                    ))}
                  </select>
                </div>
                <small style={{ display: 'block', marginTop: 4, color: '#5A6D60', fontSize: 12 }}>Ví dụ: 16 giờ : 30 phút hoặc 17 giờ : 00 phút (tùy chọn).</small>
              </div>
              <label>Ngày đón<input value={dateText(pickupDate)} readOnly /></label>
              <label className="form-wide">Ghi chú cho giáo viên &amp; bảo vệ<textarea value={form.note} maxLength="500" onChange={(event) => setForm({ ...form, note: event.target.value })} placeholder="Ví dụ: Hôm nay Ông ngoại đón bé lúc 16h30." /></label>
              <div className="form-actions form-wide">
                <button className="button button-primary" disabled={state.saving || !parentSelectablePickers.length}>
                  {state.saving ? 'Đang lưu lịch hẹn...' : 'Báo lịch người đón hôm nay'}
                </button>
              </div>
            </form>
          </article>
        </section>
      )}

      <section className="content-card pickup-history">
        <div className="card-heading" style={{ flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <p className="card-kicker">NHẬT KÝ BÀN GIAO & HẸN ĐÓN</p>
            <h2>{isParent ? 'Lịch sử đón của con' : `Nhật ký đón trả ngày ${dateText(pickupDate)}`}</h2>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            {!isParent && (
              <>
                <input
                  value={recordSearch}
                  onChange={(event) => {
                    setRecordSearch(event.target.value);
                    setRecordPage(1);
                  }}
                  placeholder="Lọc nhật ký..."
                  style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #DFD3B6' }}
                />
                <select
                  value={recordStatus}
                  onChange={(event) => {
                    setRecordStatus(event.target.value);
                    setRecordPage(1);
                  }}
                  style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #DFD3B6' }}
                >
                  <option value="">Tất cả trạng thái</option>
                  {Object.entries(statusText).map(([key, label]) => (
                    <option key={key} value={key}>{label}</option>
                  ))}
                </select>
              </>
            )}
            <span className="history-count">{visibleRecords.length} lượt</span>
          </div>
        </div>

        {state.loading ? (
          <div className="inline-loader"><span className="loading-orb" />Đang tải lịch đón...</div>
        ) : visibleRecords.length ? (
          <div className="pickup-record-list">
            {visibleRecords.slice((currentRecordPage - 1) * 10, currentRecordPage * 10).map((record) => (
              <article key={record._id}>
                <div className="pickup-record-main">
                  <span className="student-avatar">{record.studentName?.charAt(0) || 'B'}</span>
                  <div>
                    <strong>{record.studentName}</strong>
                    <small>
                      {record.className} · Người đón: <b>{record.picker?.fullName}</b>
                      {record.picker?.relationship ? ` (${formatPickerRelationLabel(record.picker.relationship)})` : ''}
                      {isGuard && record.picker?.phone ? ` · SĐT: ${maskLast4Display(record.picker.phone)}` : ''}
                      {isGuard && record.picker?.identityCardLast4 ? ` · CCCD: ${maskLast4Display(record.picker.identityCardLast4)}` : ''}
                    </small>
                    {record.isPendingPickerApproval && (
                      <div
                        style={{
                          marginTop: 6,
                          padding: '6px 10px',
                          borderRadius: 8,
                          background: '#FEF3C7',
                          border: '1.5px solid #F59E0B',
                          color: '#92400E',
                          fontSize: 12.5,
                          fontWeight: 800
                        }}
                      >
                        Người đón mới chờ duyệt — Bắt buộc đối chiếu CCCD gốc tại cổng
                      </div>
                    )}
                    {record.note && <em>{record.note}</em>}
                    {isParent && record.status === 'scheduled' && (
                      <div
                        style={{
                          marginTop: 6,
                          padding: '7px 11px',
                          borderRadius: 8,
                          background: '#EFFBD9',
                          border: '1px solid #BCE784',
                          color: '#166534',
                          fontSize: 13,
                          fontWeight: 700
                        }}
                      >
                        {record.isPendingPickerApproval
                          ? 'Đã gửi lịch đón — Người đón vui lòng mang CCCD gốc để đối chiếu tại cổng trường.'
                          : 'Đã báo lịch đón tới Giáo viên lớp & Bảo vệ cổng trường.'}
                      </div>
                    )}
                  </div>
                </div>
                <div className="pickup-record-time">
                  <small>{record.status === 'confirmed' ? 'Giờ đón' : 'Dự kiến'}</small>
                  <strong>
                    {record.status === 'confirmed' && record.confirmedAt
                      ? new Date(record.confirmedAt).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })
                      : (record.expectedPickupTime || '—')}
                  </strong>
                </div>
                <span className={`student-status pickup-${record.status}`}>{statusText[record.status]}</span>
                <div className="pickup-record-actions">
                  {record.status === 'scheduled' && isParent && (
                    <button type="button" className="button button-secondary" disabled={state.saving} onClick={() => cancel(record._id)}>
                      Hủy
                    </button>
                  )}
                  {record.status === 'scheduled' && !isParent && (
                    <button
                      type="button"
                      className="button button-primary"
                      disabled={state.saving || !isTodaySelected}
                      onClick={() => {
                        setConfirmationRecord(record);
                        setIdentityVerified(false);
                        setPhotoCompared(false);
                        setVehicleCompared(false);
                        setConfirmationNote('');
                      }}
                    >
                      Đối chiếu &amp; Bàn giao
                    </button>
                  )}
                  {record.status === 'confirmed' && (
                    <small>{record.confirmedByName}</small>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-state compact">Chưa có nhật ký bàn giao trong ngày đã chọn.</div>
        )}
        <StudentPagination total={visibleRecords.length} page={currentRecordPage} onChange={setRecordPage} />
      </section>

      {confirmationRecord && createPortal(
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pickup-verification-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !state.saving) setConfirmationRecord(null);
          }}
        >
          <section className="content-card pickup-confirm-modal pickup-identity-modal" onClick={(e) => e.stopPropagation()}>
            <div className="card-heading" style={{ padding: '0 0 10px' }}>
              <div>
                <p className="card-kicker">XÁC MINH AN TOÀN ĐÓN TRẺ</p>
                <h2 id="pickup-verification-title">Đối chiếu trước khi bàn giao</h2>
              </div>
              <button
                type="button"
                className="button button-secondary modal-close-btn"
                aria-label="Đóng"
                disabled={state.saving}
                onClick={() => setConfirmationRecord(null)}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            <p style={{ fontSize: '15px', color: '#0f172a' }}>Học sinh: <strong>{confirmationRecord.studentName}</strong> · {confirmationRecord.className}</p>
            {confirmationRecord.isPendingPickerApproval && (
              <div
                style={{
                  marginBottom: 12,
                  padding: '10px 14px',
                  borderRadius: 10,
                  background: '#FEF3C7',
                  border: '2px solid #F59E0B',
                  color: '#92400E',
                  fontSize: 13.5,
                  fontWeight: 800
                }}
              >
                ⚠ Người đón mới chờ duyệt — Bắt buộc đối chiếu CCCD gốc tại cổng
              </div>
            )}
            <div className="pickup-identity-grid">
              <div>
                {confirmationRecord.picker?.photoURL
                  ? <img src={confirmationRecord.picker.photoURL} alt={`Ảnh ${confirmationRecord.picker.fullName}`} />
                  : <span className="pickup-photo-placeholder"><Icon name="users" size={32} />Chưa lưu ảnh</span>}
              </div>
              <div>
                <p>Người đón: <strong>{confirmationRecord.picker?.fullName}</strong> · {formatPickerRelationLabel(confirmationRecord.picker?.relationship) || 'Người được ủy quyền'}</p>
                <p>Điện thoại: {isGuard ? maskLast4Display(confirmationRecord.picker?.phone) : (confirmationRecord.picker?.phone || 'Chưa khai báo')}</p>
                <p>CCCD (4 số cuối): {isGuard ? maskLast4Display(confirmationRecord.picker?.identityCardLast4) : (confirmationRecord.picker?.identityCardLast4 || 'Chưa khai báo')}</p>
                <p>Phương tiện: {confirmationRecord.picker?.vehicleType || 'Chưa khai báo'} · <strong>{confirmationRecord.picker?.vehiclePlate || 'Không có biển số'}</strong></p>
                <span className={`student-status ${confirmationRecord.isPendingPickerApproval ? 'temporarily_absent' : 'enrolled'}`}>
                  {confirmationRecord.authorizationMethod === 'otp'
                    ? 'Đã được phụ huynh xác nhận OTP'
                    : confirmationRecord.isPendingPickerApproval
                      ? 'Người đón mới chờ duyệt · Đối chiếu CCCD gốc'
                      : 'Người đón đã đăng ký hợp lệ'}
                </span>
              </div>
            </div>
            {state.error && <div className="form-error">{state.error}</div>}
            <label className="pickup-verify-check">
              <input type="checkbox" checked={identityVerified} onChange={(event) => setIdentityVerified(event.target.checked)} /> Tôi đã đối chiếu họ tên, số điện thoại và giấy tờ người đón.
            </label>
            {confirmationRecord.picker?.photoURL && (
              <label className="pickup-verify-check">
                <input type="checkbox" checked={photoCompared} onChange={(event) => setPhotoCompared(event.target.checked)} /> Tôi đã đối chiếu người thực tế với ảnh đã lưu.
              </label>
            )}
            {confirmationRecord.picker?.vehiclePlate && (
              <label className="pickup-verify-check">
                <input type="checkbox" checked={vehicleCompared} onChange={(event) => setVehicleCompared(event.target.checked)} /> Tôi đã đối chiếu phương tiện và biển số xe.
              </label>
            )}
            <label className="guard-resolution">
              Ghi chú bàn giao
              <textarea maxLength={500} value={confirmationNote} onChange={(event) => setConfirmationNote(event.target.value)} />
            </label>
            <div className="form-actions">
              <button type="button" className="button button-secondary" data-no-progress="true" disabled={state.saving} onClick={() => setConfirmationRecord(null)}>Quay lại</button>
              <button
                type="button"
                className="button button-emerald"
                disabled={state.saving || !identityVerified || (confirmationRecord.picker?.photoURL && !photoCompared) || (confirmationRecord.picker?.vehiclePlate && !vehicleCompared)}
                onClick={() => confirm(confirmationRecord._id)}
              >
                <Icon name="check" size={17} />
                {state.saving ? 'Đang xác nhận...' : 'Xác nhận đã bàn giao'}
              </button>
            </div>
          </section>
        </div>,
        document.body
      )}

      {showOtpModal && createPortal(
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !state.saving) setShowOtpModal(false);
          }}
        >
          <section className="content-card pickup-confirm-modal pickup-otp-modal" onClick={(e) => e.stopPropagation()}>
            <div className="card-heading">
              <div>
                <p className="card-kicker">NGƯỜI ĐÓN THAY MỘT LẦN</p>
                <h2>Xác nhận bằng OTP phụ huynh</h2>
              </div>
              <button
                type="button"
                className="button button-secondary modal-close-btn"
                aria-label="Đóng"
                data-no-progress="true"
                disabled={state.saving}
                onClick={() => setShowOtpModal(false)}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            {state.error && <div className="form-error guard-inline-message" style={{ margin: '14px 24px 0' }}>{state.error}</div>}
            {!otpChallenge ? (
              <form className="student-form student-form-grid" onSubmit={requestOtp}>
                <label className="form-wide">
                  Tìm học sinh
                  <div className="pickup-otp-search">
                    <input value={otpSearch} onChange={(event) => setOtpSearch(event.target.value)} placeholder="Nhập tên hoặc mã học sinh..." />
                    <button type="button" className="button button-secondary" onClick={searchOtpStudents}>Tìm</button>
                  </div>
                </label>
                <label className="form-wide">
                  Học sinh *
                  <select value={otpForm.studentId} onChange={(event) => setOtpForm({ ...otpForm, studentId: event.target.value })} required>
                    <option value="">-- Chọn học sinh cần đón --</option>
                    {otpStudents.map((student) => <option key={student._id} value={student._id}>{student.fullName} · {student.className}</option>)}
                  </select>
                </label>
                <label>Họ tên người đón *<input value={otpForm.fullName} placeholder="VD: Nguyễn Văn Hùng" onChange={(event) => setOtpForm({ ...otpForm, fullName: event.target.value })} required /></label>
                <label>Số điện thoại *<input value={otpForm.phone} placeholder="VD: 0912 345 678" onChange={(event) => setOtpForm({ ...otpForm, phone: event.target.value })} required /></label>
                <label>
                  Quan hệ với bé
                  <select value={otpForm.relationship} onChange={(event) => setOtpForm({ ...otpForm, relationship: event.target.value })}>
                    <option value="">-- Chọn quan hệ --</option>
                    {PICKER_RELATION_OPTIONS.map((rel) => (
                      <option key={rel} value={rel}>{rel}</option>
                    ))}
                  </select>
                </label>
                <label>4 số cuối CCCD<input value={otpForm.identityCardLast4} maxLength="4" placeholder="VD: 6789" onChange={(event) => setOtpForm({ ...otpForm, identityCardLast4: event.target.value.replace(/\D/g, '') })} /></label>
                <label className="form-wide">URL ảnh người đón (tùy chọn)<input type="url" value={otpForm.photoURL} onChange={(event) => setOtpForm({ ...otpForm, photoURL: event.target.value })} placeholder="https://..." /></label>
                <label>
                  Phương tiện đưa đón
                  <select value={otpForm.vehicleType} onChange={(event) => setOtpForm({ ...otpForm, vehicleType: event.target.value })}>
                    {VEHICLE_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </label>
                <label>Biển số xe<input value={otpForm.vehiclePlate} placeholder="VD: 29B1-123.45" onChange={(event) => setOtpForm({ ...otpForm, vehiclePlate: event.target.value.toUpperCase() })} /></label>
                <div className="form-actions form-wide">
                  <button type="button" className="button button-secondary" data-no-progress="true" onClick={() => setShowOtpModal(false)}>Hủy</button>
                  <button type="submit" className="button button-primary" disabled={state.saving}>
                    {state.saving ? 'Đang gửi OTP...' : 'Gửi OTP cho phụ huynh'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="pickup-otp-verify">
                <span className="parent-payment-icon"><Icon name="phone" size={26} /></span>
                <h3>OTP đã gửi trong thông báo phụ huynh</h3>
                <p>Mã có hiệu lực 10 phút. Chỉ tiếp tục khi phụ huynh chủ động cung cấp mã.</p>
                <label>Mã OTP 6 số<input inputMode="numeric" maxLength="6" value={otpCode} onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, ''))} /></label>
                <button type="button" className="button button-primary" disabled={state.saving || otpCode.length !== 6} onClick={verifyOtp}>
                  {state.saving ? 'Đang xác nhận...' : 'Xác nhận OTP và tạo lịch đón'}
                </button>
              </div>
            )}
          </section>
        </div>,
        document.body
      )}

      {pickerToRemove != null && createPortal(
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="remove-picker-title">
          <section className="content-card pickup-confirm-modal">
            <span className="parent-payment-icon"><Icon name="alertCircle" size={26} /></span>
            <p className="card-kicker">XÁC NHẬN XÓA</p>
            <h2 id="remove-picker-title">Xóa người được ủy quyền?</h2>
            <p>{pickers[pickerToRemove]?.fullName} sẽ bị xóa khỏi danh sách ủy quyền ngay sau khi bạn xác nhận.</p>
            {state.error && (
              <div className="form-error" role="alert">
                {state.error}
              </div>
            )}
            <div className="form-actions">
              <button type="button" className="button button-secondary" disabled={state.saving} onClick={() => setPickerToRemove(null)}>Giữ lại</button>
              <button type="button" className="button button-danger" disabled={state.saving} onClick={removePicker}>{state.saving ? 'Đang xóa...' : 'Xóa người này'}</button>
            </div>
          </section>
        </div>,
        document.body
      )}

      <SupplementaryAttendanceModal
        studentItem={supplementaryModalStudent}
        pickupDateLabel={dateText(pickupDate)}
        submitting={Boolean(handoverStudentId)}
        onClose={() => {
          if (!handoverStudentId) setSupplementaryModalStudent(null);
        }}
        onConfirmAttendanceOnly={handleSaveSupplementaryAttendanceOnly}
        onConfirmAndHandover={(supData) => {
          if (supplementaryModalStudent) {
            void handleDirectHandover(supplementaryModalStudent, supData);
          }
        }}
      />
    </>
  );

  if (embedded) {
    return <div className="pickup-management-embedded">{content}</div>;
  }

  return (
    <AppShell
      title={isParent ? 'Đón trẻ & ủy quyền' : 'Đón trả trẻ hàng ngày'}
      subtitle={
        isParent
          ? 'Khai báo người được phép đón và theo dõi việc bàn giao con an toàn.'
          : 'Chọn nhanh Bố/Mẹ/Người được ủy quyền để trả trẻ 1 chạm tại lớp hoặc xác thực OTP khi có người lạ đón thay.'
      }
    >
      {content}
    </AppShell>
  );
}
