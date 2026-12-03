import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api from '../api/axiosConfig';
import {
  getAttendanceByClass,
  getStudentAttendance,
  createBulkAttendance,
  updateAttendance
} from '../api/attendance';
import AppShell from '../components/AppShell';
import PageBackBar from '../components/PageBackBar';
import Icon from '../components/Icon';
import StudentPagination from '../components/StudentPagination';
import PickupManagement from './PickupManagement';
import { getStoredUser } from '../utils/storage';
import { isTenantModuleEnabled } from '../utils/tenantModules';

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

const QUICK_HEALTH_CHIPS = ['Sốt nhẹ', 'Ho/Sổ mũi', 'Có gửi thuốc', 'Gia đình đón sớm'];

const getVietnamToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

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
  const role = getStoredUser()?.role || '';

  const activeTab = hasPickups && searchParams.get('tab') === 'departure' ? 'departure' : 'arrival';
  const urlDate = searchParams.get('date');

  const [students, setStudents] = useState([]);
  const [attendanceMap, setAttendanceMap] = useState({});
  const [savedSnapshotMap, setSavedSnapshotMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [notice, setNotice] = useState(null);
  const [page, setPage] = useState(1);

  const [historyStudent, setHistoryStudent] = useState(null);
  const [historyRows, setHistoryRows] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const todayStr = getVietnamToday();
  const rawAttendDate = urlDate || todayStr;
  const attendDate = rawAttendDate > todayStr ? todayStr : rawAttendDate;

  const refreshClassAttendanceOnly = useCallback(async () => {
    try {
      const attendanceRes = await getAttendanceByClass(classroomId, attendDate);
      const map = {};
      const snap = {};
      (attendanceRes.data.data || []).forEach((record) => {
        const sid = String(record.studentId);
        map[sid] = record;
        snap[sid] = { status: record.status, note: record.note || '' };
      });
      setAttendanceMap((prev) => {
        const merged = { ...prev };
        Object.entries(map).forEach(([sid, serverRec]) => {
          merged[sid] = serverRec;
        });
        return merged;
      });
      setSavedSnapshotMap(snap);
    } catch {
      // Giữ nguyên state hiện tại nếu mất mạng tạm thời
    }
  }, [classroomId, attendDate]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setNotice(null);
      try {
        const [studentRes, attendanceRes] = await Promise.all([
          api.get('/students', { params: { classroomId, status: 'enrolled', limit: 100 } }),
          getAttendanceByClass(classroomId, attendDate)
        ]);
        if (!active) return;
        const list = studentRes.data.data || [];
        const map = {};
        const snap = {};
        (attendanceRes.data.data || []).forEach((record) => {
          const sid = String(record.studentId);
          map[sid] = record;
          snap[sid] = { status: record.status, note: record.note || '' };
        });
        setStudents(list);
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
  }, [classroomId, attendDate]);

  // Tự động cập nhật ngay khi có học sinh quét mặt Hikvision ở cổng trường (SSE live event)
  useEffect(() => {
    if (attendDate !== todayStr) return undefined;
    const onLiveGateEvent = (evt) => {
      if (evt?.detail?.type === 'STUDENT_GATE_SCAN') {
        void refreshClassAttendanceOnly();
      }
    };
    window.addEventListener('hoanang:campus-live-event', onLiveGateEvent);
    return () => window.removeEventListener('hoanang:campus-live-event', onLiveGateEvent);
  }, [attendDate, todayStr, refreshClassAttendanceOnly]);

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

  const markAllPresent = () => {
    const unmarkedExists = students.some((student) => !attendanceMap[student._id]?.status);
    if (unmarkedExists) {
      // Điền thông minh "Có mặt" cho các bé chưa chọn, giữ nguyên bé đã quẹt mặt Đi muộn hoặc đã có Đơn xin nghỉ phép
      setAttendanceMap((old) =>
        Object.fromEntries(
          students.map((student) => {
            const cur = old[student._id];
            if (cur?.status) return [student._id, cur];
            return [student._id, { ...cur, studentId: student._id, status: 'present' }];
          })
        )
      );
      setNotice({
        type: 'success',
        text: 'Đã điền nhanh "Có mặt" cho các học sinh chưa điểm danh (giữ nguyên các bé Đi muộn / Có phép).'
      });
      return;
    }

    setAttendanceMap((old) =>
      Object.fromEntries(
        students.map((student) => [
          student._id,
          { ...old[student._id], studentId: student._id, status: 'present' }
        ])
      )
    );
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
      const ok = window.confirm(
        `Còn ${unmarkedStudents.length} học sinh chưa được chọn trạng thái điểm danh. Bạn có muốn tiếp tục lưu cho ${students.length - unmarkedStudents.length} học sinh đã chọn?`
      );
      if (!ok) return;
    }

    const records = [];
    const updates = [];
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
          updates.push({ id: record._id, status: record.status, note: cleanNote });
        }
      } else {
        records.push({ studentId: student._id, status: record.status, note: cleanNote });
      }
    });

    if (markedCount === 0) {
      setNotice({ type: 'error', text: 'Chưa có học sinh nào được chọn điểm danh để lưu.' });
      return;
    }

    if (!records.length && !updates.length) {
      setNotice({
        type: 'success',
        text: `Bảng điểm danh đã được đồng bộ đầy đủ (${presentStudents.length} có mặt, ${lateStudents.length} muộn, ${absentStudents.length} vắng).`
      });
      return;
    }

    setSaving(true);
    setNotice(null);
    try {
      if (records.length) {
        await createBulkAttendance({ classroomId, attendDate, records });
      }
      if (updates.length) {
        await Promise.all(
          updates.map((item) => updateAttendance(item.id, { status: item.status, note: item.note }))
        );
      }
      setNotice({
        type: 'success',
        text: `Đã lưu điểm danh thành công (${presentStudents.length} có mặt, ${absentStudents.length} vắng, ${lateStudents.length} muộn).`
      });
    } catch (err) {
      setNotice({ type: 'error', text: err.response?.data?.message || 'Lưu điểm danh chưa thành công.' });
    } finally {
      await refreshClassAttendanceOnly();
      setSaving(false);
    }
  };

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students.filter((s) => {
      if (q) {
        const hay = `${s.fullName || ''} ${s.studentCode || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const st = attendanceMap[s._id]?.status || '';
      if (statusFilter === 'unmarked') return !st;
      if (statusFilter === 'present') return st === 'present';
      if (statusFilter === 'late') return st === 'late';
      if (statusFilter === 'absent') return st === 'absent' || st === 'absent_permission';
      return true;
    });
  }, [students, query, statusFilter, attendanceMap]);

  const currentPage = Math.min(page, Math.max(1, Math.ceil(visible.length / 10)));

  const presentCount = students.filter((s) => attendanceMap[s._id]?.status === 'present').length;
  const lateCount = students.filter((s) => attendanceMap[s._id]?.status === 'late').length;
  const arrivedCount = presentCount + lateCount;
  const absentCount = students.filter((s) => {
    const st = attendanceMap[s._id]?.status;
    return st === 'absent' || st === 'absent_permission';
  }).length;
  const unmarkedCount = students.filter((s) => !attendanceMap[s._id]?.status).length;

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
      title={hasPickups ? 'Điểm danh & Đón trả trẻ' : 'Điểm danh lớp học'}
      subtitle={
        hasPickups
          ? 'Tiếp nhận học sinh đến lớp (tự động từ máy khuôn mặt hoặc giáo viên chọn) và xác minh bàn giao trả trẻ buổi chiều.'
          : 'Ghi nhận sĩ số học sinh có mặt, đi muộn hoặc nghỉ có phép theo từng ngày.'
      }
      actions={
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {['admin', 'principal', 'teacher'].includes(role) && (
            <>
              <Link className="button button-soft-amber" to="/attendance/leave-requests">
                <Icon name="attendance" size={16} />
                {role === 'teacher' ? 'Đơn xin nghỉ lớp' : 'Duyệt đơn nghỉ'}
              </Link>
              <Link className="button button-soft-blue" to="/attendance/reports">
                <Icon name="chart" size={16} />
                Báo cáo vắng
              </Link>
            </>
          )}
          <button type="button" className="button button-secondary" onClick={() => navigate(backListPath)}>
            <Icon name="arrowLeft" size={16} />
            Danh sách lớp
          </button>
        </div>
      }
    >
      <PageBackBar
        to={backListPath}
        label="Quay lại danh sách lớp điểm danh"
        breadcrumbs={[
          { label: 'Điểm danh các lớp', to: backListPath },
          { label: hasPickups ? 'Điểm danh & Đón trả trẻ' : 'Điểm danh lớp học' }
        ]}
      />

      {loading ? (
        <section className="content-card">
          <div className="inline-loader">
            <span className="loading-orb" />
            Đang chuẩn bị danh sách điểm danh...
          </div>
        </section>
      ) : (
        <>
          {notice && (
            <div className={`timekeeping-notice ${notice.type === 'success' ? 'success' : 'error'}`}>
              {notice.text}
            </div>
          )}

          {hasPickups && (
            <div className="teacher-mode-tabs" role="tablist" aria-label="Luồng đón và trả trẻ">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'arrival'}
                className={`teacher-mode-tab ${activeTab === 'arrival' ? 'active-blue' : ''}`}
                onClick={() => setTab('arrival')}
              >
                <Icon name="attendance" size={19} />
                <span>1. Điểm Danh Đón Trẻ Sáng ({arrivedCount}/{students.length} đến lớp)</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'departure'}
                className={`teacher-mode-tab ${activeTab === 'departure' ? 'active-emerald' : ''}`}
                onClick={() => setTab('departure')}
              >
                <Icon name="users" size={19} />
                <span>2. Bàn Giao Trả Trẻ Chiều</span>
              </button>
            </div>
          )}

          <div className="attendance-topline" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            {activeTab === 'arrival' && (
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
            )}

            <div className="toolbar-buttons">
              <label className="check-date">
                {activeTab === 'arrival' ? 'Ngày điểm danh' : 'Ngày đón trẻ'}
                <input
                  type="date"
                  max={todayStr}
                  value={attendDate}
                  onChange={(event) => handleDateChange(event.target.value)}
                />
              </label>
              {activeTab === 'arrival' && (
                <div className="attendance-summary">
                  <span>
                    <b>{presentCount}</b> có mặt · <b>{absentCount}</b> vắng
                    {lateCount > 0 && <> · <b>{lateCount}</b> muộn</>}
                    {unmarkedCount > 0 && (
                      <>
                        {' '}
                        · <b style={{ color: '#d97706' }}>{unmarkedCount}</b> chưa điểm danh
                      </>
                    )}
                  </span>
                  <div>
                    <i style={{ width: `${students.length ? (arrivedCount / students.length) * 100 : 0}%` }} />
                  </div>
                </div>
              )}
            </div>
          </div>

          {activeTab === 'arrival' ? (
            <>
              <section className="content-card roster-card">
                <div className="list-toolbar">
                  <div>
                    <p className="card-kicker" style={{ color: '#1B6B32', fontWeight: 800 }}>
                      TIẾP NHẬN ĐẦU NGÀY
                    </p>
                    <h2 style={{ fontSize: '20px', color: '#0f172a' }}>
                      Danh sách lớp ({students.length} học sinh)
                    </h2>
                  </div>
                  <div className="toolbar-buttons">
                    <button type="button" className="button button-soft-emerald" onClick={markAllPresent}>
                      <Icon name="check" size={17} />
                      {unmarkedCount > 0 ? `Điền Có mặt (${unmarkedCount} bé chưa chọn)` : 'Chọn tất cả Có mặt'}
                    </button>
                    <button type="button" className="button button-emerald" onClick={handleSubmit} disabled={saving}>
                      <Icon name="check" size={18} />
                      {saving ? 'Đang lưu...' : 'Lưu bảng điểm danh'}
                    </button>
                    <label className="search-box">
                      <Icon name="search" size={18} />
                      <input
                        value={query}
                        onChange={(event) => {
                          setQuery(event.target.value);
                          setPage(1);
                        }}
                        placeholder="Tìm tên hoặc mã học sinh..."
                      />
                    </label>
                  </div>
                </div>
                <div className="roster-list">
                  {visible.slice((currentPage - 1) * 10, currentPage * 10).map((student, index) => {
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
                              onClick={() => updateRecord(student._id, { status: status.value })}
                              className={`status-option ${status.value} ${currentStatus === status.value ? 'selected' : ''}`}
                            >
                              {status.short}
                            </button>
                          ))}
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 210 }}>
                          <input
                            className="note-input"
                            value={record.note || ''}
                            maxLength={500}
                            onChange={(event) => updateRecord(student._id, { note: event.target.value })}
                            placeholder="Ghi chú sức khỏe / dặn dò..."
                          />
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                            {QUICK_HEALTH_CHIPS.map((chip) => (
                              <button
                                key={chip}
                                type="button"
                                onClick={() => toggleQuickChip(student._id, chip)}
                                style={{
                                  border: '1px solid #E5D9BE',
                                  background: '#FAF2DD',
                                  color: '#4B5E51',
                                  fontSize: 11,
                                  borderRadius: 6,
                                  padding: '1px 6px',
                                  cursor: 'pointer'
                                }}
                              >
                                +{chip}
                              </button>
                            ))}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
                {!visible.length && (
                  <div className="empty-state compact">
                    <strong>Không tìm thấy học sinh phù hợp bộ lọc</strong>
                  </div>
                )}
                <StudentPagination total={visible.length} page={currentPage} onChange={setPage} />
              </section>
              <div className="form-actions">
                <button type="button" className="button button-emerald" onClick={handleSubmit} disabled={saving}>
                  <Icon name="check" size={18} />
                  {saving ? 'Đang lưu...' : 'Lưu bảng điểm danh hôm nay'}
                </button>
              </div>
            </>
          ) : (
            <section className="attendance-departure-section">
              <PickupManagement embedded classroomId={classroomId} filterDate={attendDate} />
            </section>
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
