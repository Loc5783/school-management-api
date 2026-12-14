import { useCallback, useEffect, useMemo, useState } from 'react';
import { confirmAction } from '../utils/confirmDialog';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api from '../api/axiosConfig';
import {
  getAttendanceByClass,
  getStudentAttendance,
  createBulkAttendance,
  updateAttendance,
  getLeaveRequests,
  reviewLeaveRequest,
  getDailyClassAttendanceOverview
} from '../api/attendance';
import {
  getClassroomPickupRoster,
  directHandoverPickup,
  undoHandoverPickup
} from '../api/pickups';
import AppShell from '../components/AppShell';
import PageBackBar from '../components/PageBackBar';
import Icon from '../components/Icon';
import StudentPagination from '../components/StudentPagination';
import {
  BunnyCarrotEmptyIllustration,
  KiteChildEmptyIllustration,
  UnmarkedStudentCard,
  PresentStudentCard,
  AbsentStudentCard
} from '../components/AttendanceKanbanComponents';
import { MORNING_AND_LATE_NOTE_CHIPS, formatClockInputHHMM } from '../utils/attendanceKanbanHelpers';
import PickupManagement from './PickupManagement';
import ClassKitchenReportBar from '../components/ClassKitchenReportBar';
import { getStoredUser } from '../utils/storage';
import { isTenantModuleEnabled } from '../utils/tenantModules';
import '../styles/attendanceKanban.css';

const statuses = [
  { value: 'present', short: 'Có mặt' },
  { value: 'late', short: 'Muộn' },
  { value: 'absent', short: 'Vắng' },
  { value: 'absent_permission', short: 'Có phép' }
];

const STATUS_LABELS = {
  present: 'Có mặt',
  late: 'Đi muộn',
  absent: 'Vắng không phép',
  absent_permission: 'Nghỉ có phép'
};

const VIEW_MODE_STORAGE_KEY = 'hoanang_attendance_view_mode';

const getVietnamToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

const shiftDateKey = (dateKey, deltaDays) => {
  const [y, m, d] = String(dateKey || '').split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return utc.toISOString().slice(0, 10);
};

const buildVietnamCheckInIso = (dateKey, hhmm) => {
  if (!/^\d{2}:\d{2}$/.test(String(hhmm || ''))) return null;
  const dt = new Date(`${dateKey}T${hhmm}:00+07:00`);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
};

const formatClockTime = (value) => {
  if (!value) return '';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const formatDateVN = (value) => {
  if (!value) return '—';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
};

export default function AttendanceDetail() {
  const { classroomId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const hasPickups = isTenantModuleEnabled('pickups');
  const hasDailyCare = isTenantModuleEnabled('daily_care');
  const hasNutrition = isTenantModuleEnabled('nutrition');
  const hasMessages = isTenantModuleEnabled('chat');
  const role = getStoredUser()?.role || '';
  const canMessageParent = hasMessages && role === 'teacher';

  const activeTab = hasPickups && searchParams.get('tab') === 'departure' ? 'departure' : 'arrival';
  const urlDate = searchParams.get('date');

  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem(VIEW_MODE_STORAGE_KEY) === 'list' ? 'list' : 'board';
    } catch {
      return 'board';
    }
  });

  const [classOverviewList, setClassOverviewList] = useState([]);
  const [students, setStudents] = useState([]);
  const [attendanceMap, setAttendanceMap] = useState({});
  const [savedSnapshotMap, setSavedSnapshotMap] = useState({});
  const [pickupRosterMap, setPickupRosterMap] = useState({});
  const [leaveRequests, setLeaveRequests] = useState([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyStudentIds, setBusyStudentIds] = useState({});
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [presentSubTab, setPresentSubTab] = useState('all'); // 'all' | 'staying' | 'departed'
  const [absentSubTab, setAbsentSubTab] = useState('all'); // 'all' | 'excused' | 'unexcused'
  const [mobileColTab, setMobileColTab] = useState('unmarked'); // 'unmarked' | 'present' | 'absent'
  const [notice, setNotice] = useState(null);
  const [page, setPage] = useState(1);

  const [historyStudent, setHistoryStudent] = useState(null);
  const [historyRows, setHistoryRows] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const todayStr = getVietnamToday();
  const rawAttendDate = urlDate || todayStr;
  const attendDate = rawAttendDate > todayStr ? todayStr : rawAttendDate;
  const isToday = attendDate === todayStr;

  const changeViewMode = (mode) => {
    setViewMode(mode);
    try {
      localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
    } catch {
      // Bỏ qua nếu trình duyệt chặn localStorage
    }
  };

  const setStudentBusy = (studentId, busy) => {
    const sid = String(studentId);
    setBusyStudentIds((prev) => {
      if (!busy) {
        const next = { ...prev };
        delete next[sid];
        return next;
      }
      return { ...prev, [sid]: true };
    });
  };

  const refreshClassOverview = useCallback(async () => {
    try {
      const res = await getDailyClassAttendanceOverview(attendDate);
      setClassOverviewList(res.data?.data?.classes || []);
    } catch {
      // Fallback lấy danh sách lớp cơ bản nếu API overview tạm gián đoạn
      try {
        const fallback = await api.get('/classrooms');
        setClassOverviewList(
          (fallback.data?.data || []).map((c) => ({
            classroomId: c._id,
            name: c.name,
            totalStudents: c.statistics?.currentStudents || 0,
            arrivedCount: 0
          }))
        );
      } catch {
        // Giữ nguyên danh sách lớp hiện có
      }
    }
  }, [attendDate]);

  const refreshPickupRosterSafe = useCallback(async () => {
    if (!hasPickups || !['admin', 'principal', 'teacher', 'guard'].includes(role)) {
      setPickupRosterMap({});
      return;
    }
    try {
      const res = await getClassroomPickupRoster(classroomId, attendDate);
      const roster = res.data?.data?.roster || [];
      const map = {};
      roster.forEach((item) => {
        map[String(item.studentId)] = item;
      });
      setPickupRosterMap(map);
    } catch {
      setPickupRosterMap({});
    }
  }, [hasPickups, role, classroomId, attendDate]);

  const refreshLeaveRequestsSafe = useCallback(async () => {
    if (!['admin', 'principal', 'teacher'].includes(role)) {
      setLeaveRequests([]);
      return;
    }
    try {
      const res = await getLeaveRequests({
        classroomId,
        startDate: attendDate,
        endDate: attendDate
      });
      setLeaveRequests(res.data?.data || []);
    } catch {
      setLeaveRequests([]);
    }
  }, [role, classroomId, attendDate]);

  const refreshClassAttendanceOnly = useCallback(async () => {
    try {
      const attendanceRes = await getAttendanceByClass(classroomId, attendDate);
      const map = {};
      const snap = {};
      (attendanceRes.data.data || []).forEach((record) => {
        const sid = String(record.studentId);
        map[sid] = record;
        snap[sid] = { status: record.status, note: record.note || '', checkInTime: record.checkInTime || '' };
      });
      // Bảo toàn các dòng giáo viên đang gõ dở ở chế độ Danh sách chưa bấm Lưu
      setAttendanceMap((prev) => {
        const merged = {};
        Object.entries(map).forEach(([sid, serverRec]) => {
          const prevRec = prev[sid];
          const prevSaved = savedSnapshotMap[sid];
          const hasUnsavedLocalEdit =
            viewMode === 'list' && prevRec
              ? prevSaved
                ? prevRec.status !== prevSaved.status ||
                  (prevRec.note || '') !== (prevSaved.note || '') ||
                  (prevRec.checkInTime || '') !== (prevSaved.checkInTime || '')
                : Boolean(prevRec.status || prevRec.note)
              : false;

          if (hasUnsavedLocalEdit) {
            merged[sid] = {
              ...serverRec,
              status: prevRec.status || serverRec.status,
              note: prevRec.note !== undefined ? prevRec.note : serverRec.note,
              checkInTime: prevRec.checkInTime || serverRec.checkInTime
            };
          } else {
            merged[sid] = serverRec;
          }
        });
        return merged;
      });
      setSavedSnapshotMap(snap);
    } catch {
      // Giữ nguyên state hiện tại nếu mất mạng tạm thời
    }
  }, [classroomId, attendDate, savedSnapshotMap, viewMode]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setNotice(null);
      try {
        const [studentRes, attendanceRes] = await Promise.all([
          api.get('/students', { params: { classroomId, status: 'enrolled', limit: 120, includePickupContext: 'true' } }),
          getAttendanceByClass(classroomId, attendDate),
          refreshClassOverview(),
          refreshPickupRosterSafe(),
          refreshLeaveRequestsSafe()
        ]);
        if (!active) return;
        const list = studentRes.data.data || [];
        const existingIdSet = new Set(list.map((s) => String(s._id)));
        const historicalExtraStudents = [];
        const map = {};
        const snap = {};
        (attendanceRes.data.data || []).forEach((record) => {
          const sid = String(record.studentId);
          map[sid] = record;
          snap[sid] = { status: record.status, note: record.note || '', checkInTime: record.checkInTime || '' };
          if (!existingIdSet.has(sid)) {
            existingIdSet.add(sid);
            historicalExtraStudents.push({
              _id: sid,
              fullName: record.studentName || 'Học sinh (đã chuyển lớp)',
              studentCode: 'Lịch sử lớp',
              gender: 'male',
              isHistoricalMember: true
            });
          }
        });
        setStudents([...list, ...historicalExtraStudents]);
        setAttendanceMap(map);
        setSavedSnapshotMap(snap);
      } catch (err) {
        if (active) {
          setNotice({ type: 'error', text: err.response?.data?.message || 'Không thể tải dữ liệu điểm danh.' });
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [classroomId, attendDate, refreshClassOverview, refreshPickupRosterSafe, refreshLeaveRequestsSafe]);

  // Tự động cập nhật ngay khi có học sinh thuộc lớp quét mặt Hikvision ở cổng trường (SSE live event)
  useEffect(() => {
    if (!isToday) return undefined;
    const onLiveGateEvent = (evt) => {
      const detail = evt?.detail;
      if (detail?.type !== 'STUDENT_GATE_SCAN') return;
      if (detail.classroomId && String(detail.classroomId) !== String(classroomId)) return;
      void refreshClassAttendanceOnly();
      void refreshPickupRosterSafe();
      void refreshClassOverview();
    };
    window.addEventListener('hoanang:campus-live-event', onLiveGateEvent);
    return () => window.removeEventListener('hoanang:campus-live-event', onLiveGateEvent);
  }, [isToday, classroomId, refreshClassAttendanceOnly, refreshPickupRosterSafe, refreshClassOverview]);

  const openStudentHistory = async (student) => {
    setHistoryStudent(student);
    setHistoryRows([]);
    setHistoryLoading(true);
    try {
      const res = await getStudentAttendance(student._id);
      setHistoryRows(res.data?.data || []);
    } catch {
      setHistoryRows([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    if (!historyStudent) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setHistoryStudent(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [historyStudent]);

  // Thao tác 1 chạm trên Bảng 3 cột Kanban (lưu ngay lập tức, chuyển cột tức thì)
  const handleKanbanQuickMark = async (student, targetStatus, customNote) => {
    const sid = String(student._id);
    if (busyStudentIds[sid]) return;
    setStudentBusy(sid, true);
    setNotice(null);

    const existingRecord = attendanceMap[sid];
    const nextNote = customNote !== undefined ? customNote : existingRecord?.note || '';

    // Cập nhật lạc quan (Optimistic UI) giúp thẻ chuyển cột mượt ngay lập tức, hoàn nguyên nếu lỗi mạng
    if (targetStatus === 'late' && mobileColTab === 'unmarked') {
      setMobileColTab('present');
    }
    const prevRecord = existingRecord ? { ...existingRecord } : undefined;
    setAttendanceMap((prev) => ({
      ...prev,
      [sid]: {
        ...(prev[sid] || {}),
        studentId: student._id,
        status: targetStatus,
        note: nextNote,
        checkInTime:
          ['present', 'late'].includes(targetStatus)
            ? prev[sid]?.checkInTime || new Date().toISOString()
            : null
      }
    }));

    try {
      if (student.isHistoricalMember && existingRecord?._id) {
        await updateAttendance(existingRecord._id, { status: targetStatus, note: nextNote });
      } else {
        await createBulkAttendance({
          classroomId,
          attendDate,
          records: [{ studentId: student._id, status: targetStatus, note: nextNote }],
          upsertExisting: true
        });
      }
      await Promise.all([refreshClassAttendanceOnly(), refreshPickupRosterSafe(), refreshClassOverview()]);
    } catch (err) {
      setAttendanceMap((prev) => {
        const reverted = { ...prev };
        if (prevRecord) reverted[sid] = prevRecord;
        else delete reverted[sid];
        return reverted;
      });
      setNotice({
        type: 'error',
        text: err.response?.data?.message || `Không thể cập nhật điểm danh cho bé ${student.fullName}.`
      });
    } finally {
      setStudentBusy(sid, false);
    }
  };

  const handleKanbanSaveNote = async (student, record, nextNote) => {
    const sid = String(student._id);
    if (!record?.status || busyStudentIds[sid]) return;
    setStudentBusy(sid, true);
    try {
      if (record._id) {
        await updateAttendance(record._id, { note: nextNote });
      } else {
        await createBulkAttendance({
          classroomId,
          attendDate,
          records: [{ studentId: student._id, status: record.status, note: nextNote }],
          upsertExisting: true
        });
      }
      await refreshClassAttendanceOnly();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể lưu ghi chú điểm danh.'
      });
    } finally {
      setStudentBusy(sid, false);
    }
  };

  const handleKanbanSaveCheckInClock = async (student, record, hhmm) => {
    const sid = String(student._id);
    if (!record?._id || busyStudentIds[sid]) return;
    const iso = buildVietnamCheckInIso(attendDate, hhmm);
    if (!iso) return;
    setStudentBusy(sid, true);
    try {
      await updateAttendance(record._id, { checkInTime: iso });
      await refreshClassAttendanceOnly();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể cập nhật giờ đến lớp.'
      });
    } finally {
      setStudentBusy(sid, false);
    }
  };

  const handleKanbanResetUnmarked = async (student, record) => {
    const sid = String(student._id);
    if (!record?._id || busyStudentIds[sid]) return;
    setStudentBusy(sid, true);
    setNotice(null);
    try {
      await updateAttendance(record._id, { resetToUnmarked: true });
      await Promise.all([refreshClassAttendanceOnly(), refreshPickupRosterSafe(), refreshClassOverview()]);
    } catch (err) {
      setNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể hoàn tác về trạng thái Chưa điểm danh.'
      });
    } finally {
      setStudentBusy(sid, false);
    }
  };

  const handleKanbanCheckoutStudent = async (student, record, pickerPayload) => {
    const sid = String(student._id);
    if (busyStudentIds[sid]) return;
    setStudentBusy(sid, true);
    setNotice(null);
    try {
      const { chosenOption, customFullName, customRelationship } = pickerPayload;
      if (hasPickups && isToday) {
        await directHandoverPickup({
          studentId: student._id,
          pickupDate: attendDate,
          ...(chosenOption
            ? {
                pickerKey: chosenOption.key,
                pickerId: chosenOption.pickerId || undefined,
                pickerFullName: chosenOption.fullName,
                pickerPhone: chosenOption.phone || '',
                pickerRelationship: chosenOption.relationship || 'Phụ huynh'
              }
            : {
                pickerFullName: customFullName,
                pickerRelationship: customRelationship || 'Người thân'
              })
        });
      } else if (record?._id) {
        const fallbackIso = isToday ? new Date().toISOString() : buildVietnamCheckInIso(attendDate, '16:30');
        const pickerLabel = chosenOption
          ? `${chosenOption.fullName} (${chosenOption.relationship})`
          : `${customFullName} (${customRelationship || 'Người thân'})`;
        await updateAttendance(record._id, {
          checkOutTime: fallbackIso,
          pickerName: pickerLabel
        });
      }
      await Promise.all([refreshClassAttendanceOnly(), refreshPickupRosterSafe(), refreshClassOverview()]);
      setNotice({ type: 'success', text: `Đã xác nhận bé ${student.fullName} ra về an toàn.` });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err.response?.data?.message || `Không thể xác nhận trả bé ${student.fullName}.`
      });
    } finally {
      setStudentBusy(sid, false);
    }
  };

  const handleKanbanUndoCheckout = async (student, rosterItem) => {
    const sid = String(student._id);
    if (!rosterItem?.confirmedPickupId || busyStudentIds[sid]) return;
    const ok = (await confirmAction(`Hoàn tác trạng thái Đã về của bé ${student.fullName}?`));
    if (!ok) return;
    setStudentBusy(sid, true);
    try {
      await undoHandoverPickup(rosterItem.confirmedPickupId, 'Hoàn tác thao tác trả trẻ trên bảng điểm danh');
      await Promise.all([refreshClassAttendanceOnly(), refreshPickupRosterSafe(), refreshClassOverview()]);
      setNotice({ type: 'success', text: `Đã hoàn tác trạng thái ra về của bé ${student.fullName}.` });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể hoàn tác bàn giao.'
      });
    } finally {
      setStudentBusy(sid, false);
    }
  };

  const handleApproveLeaveInline = async (leaveReq) => {
    setSaving(true);
    setNotice(null);
    try {
      if (['admin', 'principal'].includes(role)) {
        await reviewLeaveRequest(leaveReq._id, {
          decision: 'approved',
          reviewNote: 'Duyệt nhanh trực tiếp từ Bảng điểm danh lớp'
        });
      } else {
        await createBulkAttendance({
          classroomId,
          attendDate,
          records: [
            {
              studentId: leaveReq.studentId,
              status: 'absent_permission',
              note: `Nghỉ có phép: ${leaveReq.reason}`
            }
          ],
          upsertExisting: true
        });
      }
      await Promise.all([
        refreshClassAttendanceOnly(),
        refreshLeaveRequestsSafe(),
        refreshPickupRosterSafe(),
        refreshClassOverview()
      ]);
      setNotice({
        type: 'success',
        text: `Đã ghi nhận Nghỉ có phép cho bé ${leaveReq.studentName}.`
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể xử lý đơn xin nghỉ.'
      });
    } finally {
      setSaving(false);
    }
  };

  const updateRecord = (studentId, values) => {
    setAttendanceMap((old) => ({
      ...old,
      [studentId]: {
        ...old[studentId],
        studentId,
        ...values
      }
    }));
  };

  const toggleQuickChip = (studentId, chipText) => {
    const curNote = String(attendanceMap[studentId]?.note || '').trim();
    if (curNote.includes(chipText)) return;
    const nextNote = curNote ? `${curNote}; ${chipText}` : chipText;
    updateRecord(studentId, { note: nextNote });
  };

  const handleDateChange = (newDate) => {
    const safeDate = newDate && newDate > todayStr ? todayStr : newDate;
    setPage(1);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (safeDate) {
        next.set('date', safeDate);
      } else {
        next.delete('date');
      }
      return next;
    });
  };

  const handleClassSwitch = (nextClassroomId) => {
    if (!nextClassroomId || String(nextClassroomId) === String(classroomId)) return;
    const qs = searchParams.toString();
    navigate(`/attendance/class/${nextClassroomId}${qs ? `?${qs}` : ''}`);
  };

  // Điểm danh tất cả Đi học: Ở Bảng 3 cột lưu thẳng 1 chạm lên Server; ở Danh sách điền nhanh vào bảng
  const markAllPresent = async () => {
    if (viewMode === 'board') {
      const unmarkedTargets = students.filter((s) => !s.isHistoricalMember && !attendanceMap[s._id]?.status);
      if (!unmarkedTargets.length) {
        setNotice({ type: 'success', text: 'Tất cả học sinh trong lớp đã được điểm danh đầy đủ.' });
        return;
      }
      setSaving(true);
      setNotice(null);
      try {
        await createBulkAttendance({
          classroomId,
          attendDate,
          records: unmarkedTargets.map((s) => ({ studentId: s._id, status: 'present', note: '' })),
          upsertExisting: true
        });
        await Promise.all([refreshClassAttendanceOnly(), refreshPickupRosterSafe(), refreshClassOverview()]);
        setNotice({
          type: 'success',
          text: `Đã điểm danh "Đi học" cho ${unmarkedTargets.length} bé chưa điểm danh.`
        });
      } catch (err) {
        setNotice({
          type: 'error',
          text: err.response?.data?.message || 'Không thể điểm danh hàng loạt.'
        });
      } finally {
        setSaving(false);
      }
      return;
    }

    setAttendanceMap((old) =>
      Object.fromEntries(
        students.map((student) => {
          const cur = old[student._id];
          if (cur?.status === 'late' || cur?.status === 'absent_permission') {
            return [student._id, cur];
          }
          return [student._id, { ...cur, studentId: student._id, status: 'present' }];
        })
      )
    );
    setNotice({
      type: 'success',
      text: 'Đã điền nhanh "Có mặt" cho các học sinh trong lớp. Nhấn "Lưu bảng điểm danh" để hoàn tất.'
    });
  };

  const handleSubmit = async () => {
    if (saving) return;
    const presentStudents = students.filter((s) => attendanceMap[s._id]?.status === 'present');
    const absentStudents = students.filter((s) => {
      const st = attendanceMap[s._id]?.status;
      return st === 'absent' || st === 'absent_permission';
    });
    const lateStudents = students.filter((s) => attendanceMap[s._id]?.status === 'late');
    const unmarkedStudents = students.filter((s) => !attendanceMap[s._id]?.status);

    if (unmarkedStudents.length > 0) {
      const ok = (await confirmAction(
        `Còn ${unmarkedStudents.length} học sinh chưa được chọn trạng thái điểm danh. Bạn có muốn tiếp tục lưu cho ${students.length - unmarkedStudents.length} học sinh đã chọn?`
      ));
      if (!ok) return;
    }

    const batchRecords = [];
    const historicalUpdates = [];
    const checkInUpdates = [];
    let markedCount = 0;

    students.forEach((student) => {
      const sid = String(student._id);
      const record = attendanceMap[sid];
      if (!record?.status) return;
      markedCount += 1;
      const cleanNote = record.note || '';
      if (record._id) {
        const orig = savedSnapshotMap[sid];
        if (!orig || orig.status !== record.status || (orig.note || '') !== cleanNote) {
          if (student.isHistoricalMember) {
            historicalUpdates.push({ id: record._id, status: record.status, note: cleanNote });
          } else {
            batchRecords.push({ studentId: student._id, status: record.status, note: cleanNote });
          }
        }
        if (
          ['present', 'late'].includes(record.status) &&
          record.checkInTime &&
          orig &&
          record.checkInTime !== orig.checkInTime
        ) {
          checkInUpdates.push({ id: record._id, checkInTime: record.checkInTime });
        }
      } else if (!student.isHistoricalMember) {
        batchRecords.push({ studentId: student._id, status: record.status, note: cleanNote });
      }
    });

    if (markedCount === 0) {
      setNotice({ type: 'error', text: 'Chưa có học sinh nào được chọn điểm danh để lưu.' });
      return;
    }

    if (!batchRecords.length && !historicalUpdates.length && !checkInUpdates.length) {
      setNotice({
        type: 'success',
        text: `Bảng điểm danh đã được đồng bộ đầy đủ (${presentStudents.length} có mặt, ${lateStudents.length} muộn, ${absentStudents.length} vắng).`
      });
      return;
    }

    setSaving(true);
    setNotice(null);
    try {
      if (batchRecords.length) {
        await createBulkAttendance({
          classroomId,
          attendDate,
          records: batchRecords,
          upsertExisting: true
        });
      }
      if (historicalUpdates.length) {
        await Promise.all(
          historicalUpdates.map((item) => updateAttendance(item.id, { status: item.status, note: item.note }))
        );
      }
      if (checkInUpdates.length) {
        await Promise.all(
          checkInUpdates.map((item) => updateAttendance(item.id, { checkInTime: item.checkInTime }))
        );
      }
      await Promise.all([refreshClassAttendanceOnly(), refreshPickupRosterSafe(), refreshClassOverview()]);
      setNotice({
        type: 'success',
        text: `Đã lưu điểm danh thành công (${presentStudents.length} có mặt, ${absentStudents.length} vắng, ${lateStudents.length} muộn).`
      });
    } catch (err) {
      setNotice({ type: 'error', text: err.response?.data?.message || 'Lưu điểm danh chưa thành công.' });
    } finally {
      setSaving(false);
    }
  };

  // Ánh xạ Đơn xin nghỉ theo học sinh cho ngày đang xem
  const leaveByStudentMap = useMemo(() => {
    const map = {};
    leaveRequests.forEach((req) => {
      if (req.status === 'cancelled' || req.status === 'rejected') return;
      const sid = String(req.studentId);
      if (!map[sid] || req.status === 'pending') {
        map[sid] = req;
      }
    });
    return map;
  }, [leaveRequests]);

  const pendingLeavesForBanner = useMemo(
    () =>
      leaveRequests.filter((req) => {
        if (req.status !== 'pending') return false;
        const att = attendanceMap[String(req.studentId)];
        return att?.status !== 'absent_permission';
      }),
    [leaveRequests, attendanceMap]
  );

  // Lọc học sinh theo ô tìm kiếm (hỗ trợ cả Tên, Mã HS và Tên thân mật ở nhà)
  const queryFilteredStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) => {
      const hay = `${s.fullName || ''} ${s.nickname || ''} ${s.studentCode || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [students, query]);

  const visibleListRows = useMemo(() => {
    return queryFilteredStudents.filter((s) => {
      const st = attendanceMap[s._id]?.status || '';
      if (statusFilter === 'unmarked') return !st;
      if (statusFilter === 'present') return st === 'present';
      if (statusFilter === 'late') return st === 'late';
      if (statusFilter === 'absent') return st === 'absent' || st === 'absent_permission';
      return true;
    });
  }, [queryFilteredStudents, statusFilter, attendanceMap]);

  const currentPage = Math.min(page, Math.max(1, Math.ceil(visibleListRows.length / 10)));

  // Các con số tổng hợp toàn lớp (không phụ thuộc từ khóa tìm kiếm để header luôn chuẩn xác)
  const totalCount = students.length;
  const presentCount = students.filter((s) => attendanceMap[s._id]?.status === 'present').length;
  const lateCount = students.filter((s) => attendanceMap[s._id]?.status === 'late').length;
  const arrivedCount = presentCount + lateCount;
  const absentPermissionCount = students.filter((s) => attendanceMap[s._id]?.status === 'absent_permission').length;
  const absentUnexcusedCount = students.filter((s) => attendanceMap[s._id]?.status === 'absent').length;
  const absentCount = absentPermissionCount + absentUnexcusedCount;
  const unmarkedCount = students.filter((s) => !attendanceMap[s._id]?.status).length;

  const isStudentDeparted = useCallback(
    (sid) => Boolean(pickupRosterMap[sid]?.departed || attendanceMap[sid]?.checkOutTime),
    [pickupRosterMap, attendanceMap]
  );

  const arrivedStudentsAll = useMemo(
    () =>
      students.filter((s) => {
        const st = attendanceMap[s._id]?.status;
        return st === 'present' || st === 'late';
      }),
    [students, attendanceMap]
  );

  const checkedOutCount = useMemo(
    () => arrivedStudentsAll.filter((s) => isStudentDeparted(String(s._id))).length,
    [arrivedStudentsAll, isStudentDeparted]
  );
  const stayingCount = Math.max(0, arrivedCount - checkedOutCount);

  const presentAllergyCount = useMemo(
    () =>
      arrivedStudentsAll.filter(
        (s) => Boolean(s.hasAllergyAlert) || (Array.isArray(s.allergies) && s.allergies.length > 0)
      ).length,
    [arrivedStudentsAll]
  );

  // Dữ liệu hiển thị cho 3 cột Kanban (áp dụng bộ lọc từ khóa & sub-tab từng cột)
  const kanbanUnmarkedList = useMemo(
    () => queryFilteredStudents.filter((s) => !attendanceMap[s._id]?.status),
    [queryFilteredStudents, attendanceMap]
  );

  const kanbanPresentList = useMemo(() => {
    return queryFilteredStudents.filter((s) => {
      const st = attendanceMap[s._id]?.status;
      if (st !== 'present' && st !== 'late') return false;
      const departed = isStudentDeparted(String(s._id));
      if (presentSubTab === 'staying') return !departed;
      if (presentSubTab === 'departed') return departed;
      return true;
    });
  }, [queryFilteredStudents, attendanceMap, presentSubTab, isStudentDeparted]);

  const kanbanAbsentList = useMemo(() => {
    return queryFilteredStudents.filter((s) => {
      const st = attendanceMap[s._id]?.status;
      if (st !== 'absent' && st !== 'absent_permission') return false;
      if (absentSubTab === 'excused') return st === 'absent_permission';
      if (absentSubTab === 'unexcused') return st === 'absent';
      return true;
    });
  }, [queryFilteredStudents, attendanceMap, absentSubTab]);

  const currentClassMeta = useMemo(
    () => classOverviewList.find((c) => String(c.classroomId) === String(classroomId)),
    [classOverviewList, classroomId]
  );

  const setTab = (tabName) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (tabName === 'departure') {
        next.set('tab', 'departure');
      } else {
        next.delete('tab');
      }
      return next;
    });
  };

  const backListPath = `/attendance?list=1${urlDate ? `&date=${urlDate}` : ''}`;

  return (
    <AppShell
      title={
        currentClassMeta?.name
          ? `Điểm danh & Nuôi dạy trẻ — ${currentClassMeta.name}`
          : hasPickups
            ? 'Điểm danh & Đón trả trẻ'
            : 'Điểm danh lớp học'
      }
      subtitle="Theo dõi trực quan trẻ Chưa điểm danh · Đi học (Chưa về / Đã về) · Nghỉ học, đồng bộ tức thì với Bếp ăn, Máy khuôn mặt và Sổ liên lạc Phụ huynh."
      actions={
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className="button button-secondary" onClick={() => navigate(backListPath)}>
            <Icon name="arrowLeft" size={16} />
            Danh sách tất cả lớp
          </button>
        </div>
      }
    >
      <PageBackBar
        to={backListPath}
        label="Quay lại danh sách lớp điểm danh"
        breadcrumbs={[
          { label: 'Điểm danh các lớp', to: backListPath },
          { label: currentClassMeta?.name || 'Bảng điểm danh lớp' }
        ]}
      />

      {/* Thanh Sub-Navigation không gian lớp học đồng bộ như các nền tảng Mầm non hiện đại */}
      <nav className="akb-hub-nav" aria-label="Không gian nghiệp vụ lớp học">
        <div className="akb-hub-pills">
          <button
            type="button"
            className={`akb-hub-pill ${activeTab === 'arrival' ? 'active' : ''}`}
            onClick={() => setTab('arrival')}
          >
            <Icon name="attendance" size={16} />
            Điểm danh &amp; Ra về
          </button>
          {hasPickups && (
            <button
              type="button"
              className={`akb-hub-pill ${activeTab === 'departure' ? 'active' : ''}`}
              onClick={() => setTab('departure')}
            >
              <Icon name="users" size={16} />
              Bàn giao QR / OTP
            </button>
          )}
          {hasDailyCare && ['admin', 'principal', 'teacher'].includes(role) && (
            <Link className="akb-hub-pill" to={`/daily-care?classroomId=${classroomId}`}>
              <Icon name="heart" size={16} />
              Sổ chăm sóc &amp; Nhận xét
            </Link>
          )}
          {hasNutrition && ['admin', 'principal', 'teacher', 'chef'].includes(role) && (
            <>
              <Link className="akb-hub-pill" to="/nutrition">
                <Icon name="nutrition" size={16} />
                Bán trú &amp; Thực đơn
              </Link>
              <Link className="akb-hub-pill" to="/nutrition?tab=servings">
                <Icon name="utensils" size={16} />
                Xác nhận Suất ăn Lớp
              </Link>
            </>
          )}
          {canMessageParent && (
            <Link className="akb-hub-pill" to="/messages">
              <Icon name="chat" size={16} />
              Tương tác Phụ huynh
            </Link>
          )}
          {['admin', 'principal', 'teacher'].includes(role) && (
            <Link className="akb-hub-pill" to="/attendance/leave-requests">
              <Icon name="clipboard" size={16} />
              Đơn xin nghỉ
              {pendingLeavesForBanner.length > 0 && (
                <span className="akb-hub-badge">{pendingLeavesForBanner.length}</span>
              )}
            </Link>
          )}
          {['admin', 'principal', 'teacher'].includes(role) && (
            <Link className="akb-hub-pill" to="/attendance/reports">
              <Icon name="chart" size={16} />
              Báo cáo vắng
            </Link>
          )}
        </div>
      </nav>

      {/* Thanh điều khiển thông minh: Bộ nhảy ngày + Đổi lớp nhanh + Báo suất bếp + Tìm kiếm + Đổi chế độ xem */}
      <div className="akb-toolbar">
        <div className="akb-toolbar-left">
          <div className="akb-date-stepper">
            <button
              type="button"
              className="akb-date-step-btn"
              title="Ngày hôm trước"
              onClick={() => handleDateChange(shiftDateKey(attendDate, -1))}
            >
              ‹
            </button>
            <input
              type="date"
              className="akb-date-input"
              max={todayStr}
              value={attendDate}
              onChange={(event) => handleDateChange(event.target.value)}
            />
            <button
              type="button"
              className="akb-date-step-btn"
              title="Ngày kế tiếp"
              disabled={attendDate >= todayStr}
              onClick={() => handleDateChange(shiftDateKey(attendDate, 1))}
            >
              ›
            </button>
          </div>

          {!isToday && (
            <button
              type="button"
              className="akb-today-chip"
              onClick={() => handleDateChange(todayStr)}
            >
              Về Hôm nay
            </button>
          )}

          {classOverviewList.length > 0 && (
            <select
              aria-label="Chuyển nhanh lớp học"
              className="akb-class-select"
              value={classroomId}
              onChange={(e) => handleClassSwitch(e.target.value)}
            >
              {classOverviewList.map((cls) => (
                <option key={cls.classroomId} value={cls.classroomId}>
                  {cls.name} ({cls.arrivedCount ?? 0}/{cls.totalStudents ?? 0} đi học)
                </option>
              ))}
            </select>
          )}

          <span
            className="akb-metric-chip"
            title="Số suất ăn thực tế đồng bộ sang phân hệ Bếp dinh dưỡng (Có mặt + Đi muộn)"
          >
            <Icon name="utensils" size={14} /> Báo bếp: <b>{arrivedCount}/{totalCount}</b> suất
          </span>

          {presentAllergyCount > 0 && (
            <span
              className="akb-metric-chip allergy"
              title="Số học sinh có cơ địa dị ứng thực phẩm đang có mặt tại lớp hôm nay"
            >
              <Icon name="alertTriangle" size={14} /> {presentAllergyCount} bé dị ứng đi học
            </span>
          )}
        </div>

        {activeTab === 'arrival' && (
          <div className="akb-toolbar-right">
            <label className="akb-search-box">
              <Icon name="search" size={16} />
              <input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(1);
                }}
                placeholder="Tìm tên bé, biệt danh, mã HS..."
              />
            </label>

            {unmarkedCount > 0 && (
              <button
                type="button"
                className="button button-soft-emerald"
                disabled={saving}
                onClick={markAllPresent}
              >
                <Icon name="check" size={16} />
                Điểm danh tất cả Đi học ({unmarkedCount})
              </button>
            )}

            <div className="akb-view-toggle" role="group" aria-label="Chế độ hiển thị">
              <button
                type="button"
                className={`akb-view-btn ${viewMode === 'board' ? 'active' : ''}`}
                onClick={() => changeViewMode('board')}
                title="Chế độ Bảng 3 cột trực quan"
              >
                <Icon name="grid" size={14} /> Bảng 3 cột
              </button>
              <button
                type="button"
                className={`akb-view-btn ${viewMode === 'list' ? 'active' : ''}`}
                onClick={() => changeViewMode('list')}
                title="Chế độ Bảng danh sách truyền thống"
              >
                <Icon name="menu" size={14} /> Danh sách
              </button>
            </div>
          </div>
        )}
      </div>

      {loading ? (
        <section className="content-card">
          <div className="inline-loader">
            <span className="loading-orb" />
            Đang tải bảng điểm danh lớp học...
          </div>
        </section>
      ) : (
        <>
          {notice && (
            <div className={`timekeeping-notice ${notice.type === 'success' ? 'success' : 'error'}`}>
              {notice.text}
            </div>
          )}

          {hasNutrition && activeTab === 'arrival' && ['admin', 'principal', 'teacher'].includes(role) && (
            <ClassKitchenReportBar
              classroomId={classroomId}
              className={currentClassMeta?.name || ''}
              dateKey={attendDate}
              students={students}
              userRole={role}
              refreshSignal={arrivedCount * 1000 + unmarkedCount}
              onFeedback={(type, text) => setNotice({ type: type === 'error' ? 'error' : 'success', text })}
            />
          )}

          {/* Cảnh báo nhanh Đơn xin nghỉ phép Phụ huynh gửi trong ngày */}
          {activeTab === 'arrival' && pendingLeavesForBanner.length > 0 && (
            <div className="akb-leave-banner">
              <div className="akb-leave-banner-head">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Icon name="mail" size={15} />
                  <span>Có {pendingLeavesForBanner.length} đơn xin nghỉ phép hôm nay đang chờ ghi nhận</span>
                </span>
                <Link to="/attendance/leave-requests" style={{ color: '#1B6B32', fontSize: 12.5 }}>
                  Xem tất cả đơn nghỉ →
                </Link>
              </div>
              <div className="akb-leave-items">
                {pendingLeavesForBanner.map((req) => (
                  <div key={req._id} className="akb-leave-item">
                    <strong>{req.studentName}</strong>
                    <span>— Lý do: {req.reason}</span>
                    <button
                      type="button"
                      className="akb-today-chip"
                      disabled={saving}
                      onClick={() => handleApproveLeaveInline(req)}
                    >
                      {['admin', 'principal'].includes(role)
                        ? '✓ Duyệt đơn & Ghi phép'
                        : '✓ Ghi nhận Nghỉ có phép'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'departure' ? (
            <section className="attendance-departure-section">
              <PickupManagement embedded classroomId={classroomId} filterDate={attendDate} />
            </section>
          ) : viewMode === 'board' ? (
            /* ==================== CHẾ ĐỘ 1: BẢNG 3 CỘT KANBAN HIỆN ĐẠI ==================== */
            <>
              <div className="akb-mobile-col-tabs" role="tablist" aria-label="Chuyển cột trên màn hình nhỏ">
                <button
                  type="button"
                  className={`akb-mobile-col-tab ${mobileColTab === 'unmarked' ? 'active' : ''}`}
                  onClick={() => setMobileColTab('unmarked')}
                >
                  Chưa ĐD ({unmarkedCount})
                </button>
                <button
                  type="button"
                  className={`akb-mobile-col-tab ${mobileColTab === 'present' ? 'active' : ''}`}
                  onClick={() => setMobileColTab('present')}
                >
                  Đi học ({arrivedCount})
                </button>
                <button
                  type="button"
                  className={`akb-mobile-col-tab ${mobileColTab === 'absent' ? 'active' : ''}`}
                  onClick={() => setMobileColTab('absent')}
                >
                  Nghỉ học ({absentCount})
                </button>
              </div>

              <div className="akb-board-grid">
              {/* CỘT 1: CHƯA ĐIỂM DANH */}
              <section
                className={`akb-column ${mobileColTab !== 'unmarked' ? 'mobile-hidden' : ''}`}
                aria-label="Cột học sinh chưa điểm danh"
              >
                <header className="akb-col-header unmarked">
                  <div className="akb-col-title">
                    <span className="akb-col-icon"><Icon name="clock" size={16} /></span>
                    <span>Chưa điểm danh</span>
                  </div>
                  <span className="akb-col-count">
                    {unmarkedCount}/{totalCount}
                  </span>
                </header>

                <div className="akb-col-body">
                  {kanbanUnmarkedList.length === 0 ? (
                    <div className="akb-empty-state">
                      <BunnyCarrotEmptyIllustration />
                      <p>Không có bé nào chưa điểm danh.</p>
                      {query && unmarkedCount > 0 && (
                        <small>Đang lọc theo từ khóa &ldquo;{query}&rdquo;.</small>
                      )}
                    </div>
                  ) : (
                    kanbanUnmarkedList.map((student) => (
                      <UnmarkedStudentCard
                        key={student._id}
                        student={student}
                        leaveReq={leaveByStudentMap[String(student._id)]}
                        busy={Boolean(busyStudentIds[String(student._id)])}
                        onQuickMark={handleKanbanQuickMark}
                        onOpenHistory={openStudentHistory}
                      />
                    ))
                  )}
                </div>
              </section>

              {/* CỘT 2: ĐI HỌC (TẤT CẢ / CHƯA VỀ / ĐÃ VỀ) */}
              <section
                className={`akb-column ${mobileColTab !== 'present' ? 'mobile-hidden' : ''}`}
                aria-label="Cột học sinh đi học"
              >
                <header className="akb-col-header present">
                  <div className="akb-col-title">
                    <span className="akb-col-icon"><Icon name="checkCircle" size={16} /></span>
                    <span>Đi học</span>
                  </div>
                  <span className="akb-col-count">
                    {arrivedCount}/{totalCount}
                  </span>
                </header>

                <div className="akb-subtabs" role="tablist">
                  <button
                    type="button"
                    className={`akb-subtab ${presentSubTab === 'all' ? 'active-present' : ''}`}
                    onClick={() => setPresentSubTab('all')}
                  >
                    Tất cả ({arrivedCount})
                  </button>
                  <button
                    type="button"
                    className={`akb-subtab ${presentSubTab === 'staying' ? 'active-present' : ''}`}
                    onClick={() => setPresentSubTab('staying')}
                  >
                    Chưa về ({stayingCount})
                  </button>
                  <button
                    type="button"
                    className={`akb-subtab ${presentSubTab === 'departed' ? 'active-present' : ''}`}
                    onClick={() => setPresentSubTab('departed')}
                  >
                    Đã về ({checkedOutCount})
                  </button>
                </div>

                <div className="akb-col-body">
                  {kanbanPresentList.length === 0 ? (
                    <div className="akb-empty-state">
                      <BunnyCarrotEmptyIllustration />
                      <p>
                        {presentSubTab === 'departed'
                          ? 'Chưa có bé nào ra về.'
                          : presentSubTab === 'staying' && arrivedCount > 0
                            ? 'Tất cả các bé đi học hôm nay đã được đón về an toàn!'
                            : 'Chưa có bé nào được ghi nhận đi học.'}
                      </p>
                    </div>
                  ) : (
                    kanbanPresentList.map((student) => {
                      const sid = String(student._id);
                      return (
                        <PresentStudentCard
                          key={sid}
                          student={student}
                          record={attendanceMap[sid]}
                          rosterItem={pickupRosterMap[sid]}
                          busy={Boolean(busyStudentIds[sid])}
                          isToday={isToday}
                          hasPickups={hasPickups}
                          canMessageParent={canMessageParent}
                          onQuickMark={handleKanbanQuickMark}
                          onSaveNote={handleKanbanSaveNote}
                          onSaveCheckInClock={handleKanbanSaveCheckInClock}
                          onCheckoutStudent={handleKanbanCheckoutStudent}
                          onUndoCheckout={handleKanbanUndoCheckout}
                          onResetUnmarked={handleKanbanResetUnmarked}
                          onOpenHistory={openStudentHistory}
                          onNavigateMessages={() => navigate('/messages')}
                        />
                      );
                    })
                  )}
                </div>
              </section>

              {/* CỘT 3: NGHỈ HỌC (TẤT CẢ / CÓ PHÉP / KHÔNG PHÉP) */}
              <section
                className={`akb-column ${mobileColTab !== 'absent' ? 'mobile-hidden' : ''}`}
                aria-label="Cột học sinh nghỉ học"
              >
                <header className="akb-col-header absent">
                  <div className="akb-col-title">
                    <span className="akb-col-icon"><Icon name="fileText" size={16} /></span>
                    <span>Nghỉ học</span>
                  </div>
                  <span className="akb-col-count">
                    {absentCount}/{totalCount}
                  </span>
                </header>

                {absentCount > 0 && (
                  <div className="akb-subtabs" role="tablist">
                    <button
                      type="button"
                      className={`akb-subtab ${absentSubTab === 'all' ? 'active-absent' : ''}`}
                      onClick={() => setAbsentSubTab('all')}
                    >
                      Tất cả ({absentCount})
                    </button>
                    <button
                      type="button"
                      className={`akb-subtab ${absentSubTab === 'excused' ? 'active-absent' : ''}`}
                      onClick={() => setAbsentSubTab('excused')}
                    >
                      Có phép ({absentPermissionCount})
                    </button>
                    <button
                      type="button"
                      className={`akb-subtab ${absentSubTab === 'unexcused' ? 'active-absent' : ''}`}
                      onClick={() => setAbsentSubTab('unexcused')}
                    >
                      Không phép ({absentUnexcusedCount})
                    </button>
                  </div>
                )}

                <div className="akb-col-body">
                  {kanbanAbsentList.length === 0 ? (
                    <div className="akb-empty-state">
                      <KiteChildEmptyIllustration />
                      <p>Không có bé nào nghỉ học.</p>
                    </div>
                  ) : (
                    kanbanAbsentList.map((student) => {
                      const sid = String(student._id);
                      return (
                        <AbsentStudentCard
                          key={sid}
                          student={student}
                          record={attendanceMap[sid]}
                          leaveReq={leaveByStudentMap[sid]}
                          busy={Boolean(busyStudentIds[sid])}
                          canMessageParent={canMessageParent}
                          onQuickMark={handleKanbanQuickMark}
                          onSaveNote={handleKanbanSaveNote}
                          onResetUnmarked={handleKanbanResetUnmarked}
                          onOpenHistory={openStudentHistory}
                          onNavigateMessages={() => navigate('/messages')}
                        />
                      );
                    })
                  )}
                </div>
              </section>
              </div>
            </>
          ) : (
            /* ==================== CHẾ ĐỘ 2: DANH SÁCH BẢNG TRUYỀN THỐNG ==================== */
            <>
              <div className="attendance-topline" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {[
                    { key: 'all', label: `Tất cả (${students.length})` },
                    { key: 'unmarked', label: `Chưa chọn (${unmarkedCount})` },
                    { key: 'present', label: `Có mặt (${presentCount})` },
                    { key: 'late', label: `Đi muộn (${lateCount})` },
                    { key: 'absent', label: `Vắng / Phép (${absentCount})` }
                  ].map((pill) => (
                    <button
                      key={pill.key}
                      type="button"
                      onClick={() => {
                        setStatusFilter(pill.key);
                        setPage(1);
                      }}
                      style={{
                        padding: '6px 12px',
                        borderRadius: 999,
                        fontSize: 13,
                        fontWeight: 700,
                        cursor: 'pointer',
                        border: statusFilter === pill.key ? '1.5px solid #237B3D' : '1px solid #D9CEB4',
                        background: statusFilter === pill.key ? '#237B3D' : '#FFFDF6',
                        color: statusFilter === pill.key ? '#fff' : '#334155'
                      }}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>

                <button type="button" className="button button-emerald" onClick={handleSubmit} disabled={saving}>
                  <Icon name="check" size={18} />
                  {saving ? 'Đang lưu...' : 'Lưu bảng điểm danh'}
                </button>
              </div>

              <section className="content-card roster-card">
                <div className="roster-list">
                  {visibleListRows.slice((currentPage - 1) * 10, currentPage * 10).map((student, index) => {
                    const record = attendanceMap[student._id] || {};
                    const currentStatus = record.status || null;
                    const checkInClock = formatClockTime(record.checkInTime);
                    const checkOutClock = formatClockTime(record.checkOutTime);
                    const methodBadge =
                      record.attendanceMethod === 'face'
                        ? 'Khuôn mặt'
                        : record.attendanceMethod === 'card'
                          ? 'Thẻ từ'
                          : record.attendanceMethod === 'qr'
                            ? 'Mã QR'
                            : '';

                    return (
                      <article className="student-row" key={student._id}>
                        <span className="row-number">
                          {String((currentPage - 1) * 10 + index + 1).padStart(2, '0')}
                        </span>
                        <span className="student-avatar large">{student.fullName.charAt(0)}</span>
                        <div className="student-details">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <strong>{student.fullName}</strong>
                            {student.nickname && (
                              <span style={{ fontSize: 12, fontWeight: 700, color: '#1B6B32' }}>
                                ({student.nickname})
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => openStudentHistory(student)}
                              style={{
                                border: '1px solid #D9CEB4',
                                background: '#FFFDF6',
                                color: '#237B3D',
                                borderRadius: 999,
                                fontSize: 11.5,
                                fontWeight: 700,
                                padding: '1px 8px',
                                cursor: 'pointer'
                              }}
                              title="Xem lịch sử điểm danh của bé"
                            >
                              Lịch sử
                            </button>
                          </div>
                          <small>
                            {student.gender === 'female' ? 'Nữ' : 'Nam'} · {student.studentCode}
                            {(methodBadge || checkInClock || checkOutClock || record.pickerName) && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  marginLeft: 8,
                                  padding: '1px 7px',
                                  borderRadius: 999,
                                  background: methodBadge ? '#EFFBD9' : '#FAF3DF',
                                  border: '1px solid #BCE784',
                                  color: '#1B6B32',
                                  fontWeight: 700,
                                  fontSize: 11.5
                                }}
                              >
                                {methodBadge || 'Giờ lớp'}
                                {checkInClock ? ` · Đến ${checkInClock}` : ''}
                                {checkOutClock ? ` · Về ${checkOutClock}` : ''}
                                {record.pickerName ? ` (${record.pickerName})` : ''}
                              </span>
                            )}
                          </small>
                        </div>
                        <div className="status-controls">
                          {statuses.map((status) => (
                            <button
                              key={status.value}
                              type="button"
                              onClick={() =>
                                updateRecord(student._id, {
                                  status: status.value,
                                  ...(['present', 'late'].includes(status.value) && !record.checkInTime
                                    ? { checkInTime: new Date().toISOString() }
                                    : {})
                                })
                              }
                              className={`status-option ${status.value} ${currentStatus === status.value ? 'selected' : ''}`}
                            >
                              {status.short}
                            </button>
                          ))}
                        </div>
                        <div className="student-row-note-col">
                          {currentStatus === 'late' && (
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 8,
                                flexWrap: 'wrap',
                                marginBottom: 5,
                                padding: '4px 8px',
                                borderRadius: 8,
                                background: '#FFFBEB',
                                border: '1px solid #FCD34D',
                                fontSize: 12
                              }}
                            >
                              <strong style={{ color: '#92400E' }}>Đi muộn · Giờ đến:</strong>
                              <input
                                type="time"
                                aria-label={`Giờ đến muộn của ${student.fullName}`}
                                value={formatClockInputHHMM(record.checkInTime)}
                                onChange={(e) => {
                                  const iso = buildVietnamCheckInIso(attendDate, e.target.value);
                                  if (iso) {
                                    updateRecord(student._id, { checkInTime: iso });
                                  }
                                }}
                                style={{
                                  padding: '2px 6px',
                                  borderRadius: 6,
                                  border: '1px solid #D97706',
                                  fontSize: 12,
                                  fontWeight: 700,
                                  color: '#92400E',
                                  background: '#FFFFFF'
                                }}
                              />
                            </div>
                          )}
                          <input
                            className="note-input"
                            value={record.note || ''}
                            maxLength={500}
                            onChange={(event) => updateRecord(student._id, { note: event.target.value })}
                            placeholder={
                              currentStatus === 'late'
                                ? 'Nhập lý do đi muộn & ghi chú sức khỏe đầu ngày...'
                                : 'Ghi chú sức khỏe đầu ngày / dặn dò...'
                            }
                            style={
                              currentStatus === 'late'
                                ? { borderColor: '#F59E0B', background: '#FFFDF5' }
                                : undefined
                            }
                          />
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                            {MORNING_AND_LATE_NOTE_CHIPS.map((chip) => {
                              const activeChip = String(record.note || '').includes(chip);
                              return (
                                <button
                                  key={chip}
                                  type="button"
                                  onClick={() => toggleQuickChip(student._id, chip)}
                                  style={{
                                    border: `1px solid ${activeChip ? '#22C55E' : '#E5D9BE'}`,
                                    background: activeChip ? '#DCFCE7' : '#FAF2DD',
                                    color: activeChip ? '#14532D' : '#4B5E51',
                                    fontWeight: activeChip ? 700 : 500,
                                    fontSize: 11,
                                    borderRadius: 6,
                                    padding: '1px 6px',
                                    cursor: 'pointer'
                                  }}
                                >
                                  {activeChip ? `✓ ${chip}` : `+${chip}`}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
                {!visibleListRows.length && (
                  <div className="empty-state compact">
                    <strong>Không tìm thấy học sinh phù hợp bộ lọc</strong>
                  </div>
                )}
                <StudentPagination total={visibleListRows.length} page={currentPage} onChange={setPage} />
              </section>
              <div className="form-actions">
                <button type="button" className="button button-emerald" onClick={handleSubmit} disabled={saving}>
                  <Icon name="check" size={18} />
                  {saving ? 'Đang lưu...' : 'Lưu bảng điểm danh hôm nay'}
                </button>
              </div>
            </>
          )}
        </>
      )}

      {historyStudent &&
        createPortal(
          <div className="account-modal-backdrop" onClick={() => setHistoryStudent(null)} role="presentation">
            <div
              className="account-modal-card"
              style={{ width: 'min(760px, 95vw)', maxHeight: '88vh', display: 'flex', flexDirection: 'column' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="account-modal-header">
                <div>
                  <p className="card-kicker">LỊCH SỬ CHUYÊN CẦN CÁ NHÂN</p>
                  <h2>
                    {historyStudent.fullName} ({historyStudent.studentCode})
                    {historyStudent.nickname ? ` • ${historyStudent.nickname}` : ''}
                  </h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  onClick={() => setHistoryStudent(null)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
              <div style={{ overflowY: 'auto', padding: '4px 0 8px' }}>
                {historyLoading ? (
                  <div className="inline-loader">
                    <span className="loading-orb" />
                    Đang tải lịch sử chuyên cần...
                  </div>
                ) : historyRows.length === 0 ? (
                  <div className="empty-state compact">Chưa có lịch sử điểm danh cho học sinh này.</div>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Ngày học</th>
                          <th>Trạng thái</th>
                          <th>Giờ đến</th>
                          <th>Giờ về &amp; Người đón</th>
                          <th>Ghi chú</th>
                        </tr>
                      </thead>
                      <tbody>
                        {historyRows.map((item) => (
                          <tr key={item._id}>
                            <td>
                              <strong>{formatDateVN(item.attendDate)}</strong>
                            </td>
                            <td>
                              <span
                                className={`student-status ${
                                  ['present', 'late'].includes(item.status) ? 'enrolled' : 'temporarily_absent'
                                }`}
                              >
                                {STATUS_LABELS[item.status] || item.status}
                              </span>
                            </td>
                            <td>{formatClockTime(item.checkInTime) || '—'}</td>
                            <td>
                              {item.checkOutTime
                                ? `${formatClockTime(item.checkOutTime)}${item.pickerName ? ` · ${item.pickerName}` : ''}`
                                : '—'}
                            </td>
                            <td>{item.note || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              <div className="form-actions" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
                <button type="button" className="button button-secondary" onClick={() => setHistoryStudent(null)}>
                  Đóng
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </AppShell>
  );
}
