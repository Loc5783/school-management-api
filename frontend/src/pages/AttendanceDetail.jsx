import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api from '../api/axiosConfig';
import AppShell from '../components/AppShell';
import PageBackBar from '../components/PageBackBar';
import Icon from '../components/Icon';
import StudentPagination from '../components/StudentPagination';
import PickupManagement from './PickupManagement';
import { isTenantModuleEnabled } from '../utils/tenantModules';

const statuses = [
  { value: 'present', short: 'Có mặt' },
  { value: 'late', short: 'Muộn' },
  { value: 'absent', short: 'Vắng' },
  { value: 'absent_permission', short: 'Có phép' },
];

const getVietnamToday = () => {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
};

export default function AttendanceDetail() {
  const { classroomId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const hasPickups = isTenantModuleEnabled('pickups');

  const activeTab = hasPickups && searchParams.get('tab') === 'departure' ? 'departure' : 'arrival';
  const urlDate = searchParams.get('date');

  const [students, setStudents] = useState([]);
  const [attendanceMap, setAttendanceMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState(null); // { type: 'success' | 'error', text: string }
  const [page, setPage] = useState(1);

  // Single Source of Truth từ URL: đồng bộ 2 chiều hoàn toàn tự nhiên khi Back/Forward
  const attendDate = urlDate || getVietnamToday();

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setNotice(null);
      try {
        const [studentRes, attendanceRes] = await Promise.all([
          api.get('/students', { params: { classroomId, status: 'enrolled', limit: 100 } }),
          api.get(`/attendance/class/${classroomId}`, { params: { date: attendDate } }),
        ]);
        if (!active) return;
        const list = studentRes.data.data || [];
        const map = {};
        (attendanceRes.data.data || []).forEach((record) => {
          map[String(record.studentId)] = record;
        });
        setStudents(list);
        setAttendanceMap(map);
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

  const updateRecord = (studentId, values) => {
    setAttendanceMap((old) => ({
      ...old,
      [studentId]: {
        ...old[studentId],
        studentId,
        ...values,
      },
    }));
  };

  const handleDateChange = (newDate) => {
    setPage(1);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (newDate) {
        next.set('date', newDate);
      } else {
        next.delete('date');
      }
      return next;
    });
  };

  const markAllPresent = () => {
    // Kiểm tra xem đã có học sinh nào bị đánh dấu trạng thái khác 'present' chưa
    const hasNonPresent = students.some((student) => {
      const st = attendanceMap[student._id]?.status;
      return st && st !== 'present';
    });

    if (hasNonPresent) {
      const ok = window.confirm(
        'Một số học sinh đã được đánh dấu vắng hoặc muộn. Bạn có chắc chắn muốn đặt lại tất cả học sinh thành "Có mặt"?'
      );
      if (!ok) return;
    }

    setAttendanceMap((old) =>
      Object.fromEntries(
        students.map((student) => [
          student._id,
          { ...old[student._id], studentId: student._id, status: 'present' },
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
    students.forEach((student) => {
      const record = attendanceMap[student._id];
      if (!record?.status) return;
      if (record._id) {
        updates.push({ id: record._id, status: record.status, note: record.note || '' });
      } else {
        records.push({ studentId: student._id, status: record.status, note: record.note || '' });
      }
    });

    if (!records.length && !updates.length) {
      setNotice({ type: 'error', text: 'Chưa có học sinh nào được chọn điểm danh để lưu.' });
      return;
    }

    setSaving(true);
    setNotice(null);
    try {
      if (records.length) {
        await api.post('/attendance/bulk', { classroomId, attendDate, records });
      }
      if (updates.length) {
        await Promise.all(
          updates.map((item) => api.put(`/attendance/${item.id}`, { status: item.status, note: item.note }))
        );
      }
      setNotice({
        type: 'success',
        text: `Đã lưu điểm danh thành công (${presentStudents.length} có mặt, ${absentStudents.length} vắng, ${lateStudents.length} muộn).`
      });
    } catch (err) {
      setNotice({ type: 'error', text: err.response?.data?.message || 'Lưu điểm danh chưa thành công.' });
    } finally {
      // Luôn đồng bộ lại _id từ máy chủ ngay cả khi 1 thao tác phụ gặp lỗi giữa chừng
      try {
        const attendanceRes = await api.get(`/attendance/class/${classroomId}`, { params: { date: attendDate } });
        const map = {};
        (attendanceRes.data.data || []).forEach((record) => {
          map[String(record.studentId)] = record;
        });
        setAttendanceMap(map);
      } catch {
        // Giữ nguyên state hiện tại nếu mất mạng
      }
      setSaving(false);
    }
  };

  const visible = useMemo(
    () => students.filter((s) => s.fullName.toLowerCase().includes(query.toLowerCase())),
    [students, query]
  );
  const currentPage = Math.min(page, Math.max(1, Math.ceil(visible.length / 10)));

  // Đếm chính xác từng loại trạng thái, không mặc định 'present'
  const presentCount = students.filter((s) => attendanceMap[s._id]?.status === 'present').length;
  const absentCount = students.filter((s) => {
    const st = attendanceMap[s._id]?.status;
    return st === 'absent' || st === 'absent_permission';
  }).length;
  const lateCount = students.filter((s) => attendanceMap[s._id]?.status === 'late').length;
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
          ? 'Tiếp nhận học sinh đến lớp (đón trẻ) và xác minh bàn giao khi ra về (trả trẻ).'
          : 'Ghi nhận sĩ số học sinh có mặt, đi muộn hoặc nghỉ có phép theo từng ngày.'
      }
      actions={
        <button type="button" className="button button-secondary" onClick={() => navigate(backListPath)}>
          <Icon name="arrowLeft" size={16} />
          Danh sách lớp
        </button>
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

          {/* Tab Switcher phân màu rõ nét: Đón trẻ buổi sáng (Xanh dương) vs Trả trẻ buổi chiều (Xanh ngọc) */}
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
                <span>1. Điểm Danh Đón Trẻ Sáng ({presentCount}/{students.length} có mặt)</span>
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

          <div className="attendance-topline" style={{ justifyContent: 'flex-end' }}>
            <div className="toolbar-buttons">
          <label className="check-date">
            {activeTab === 'arrival' ? 'Ngày điểm danh' : 'Ngày đón trẻ'}
            <input
              type="date"
              value={attendDate}
              onChange={(event) => handleDateChange(event.target.value)}
            />
          </label>
          {activeTab === 'arrival' && (
            <div className="attendance-summary">
              <span>
                <b>{presentCount}</b> có mặt · <b>{absentCount}</b> vắng{lateCount > 0 && <> · <b>{lateCount}</b> muộn</>}{unmarkedCount > 0 && <> · <b style={{ color: '#d97706' }}>{unmarkedCount}</b> chưa điểm danh</>}
              </span>
              <div>
                <i style={{ width: `${students.length ? (presentCount / students.length) * 100 : 0}%` }} />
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
                <p className="card-kicker" style={{ color: '#1B6B32', fontWeight: 800 }}>TIẾP NHẬN ĐẦU NGÀY</p>
                <h2 style={{ fontSize: '20px', color: '#0f172a' }}>Danh sách lớp ({students.length} học sinh)</h2>
              </div>
              <div className="toolbar-buttons">
                <button type="button" className="button button-soft-emerald" onClick={markAllPresent}>
                  <Icon name="check" size={17} />
                  Chọn tất cả Có mặt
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
                    placeholder="Tìm tên học sinh..."
                  />
                </label>
              </div>
            </div>
            <div className="roster-list">
              {visible.slice((currentPage - 1) * 10, currentPage * 10).map((student, index) => {
                const record = attendanceMap[student._id] || {};
                const currentStatus = record.status || null;
                return (
                  <article className="student-row" key={student._id}>
                    <span className="row-number">
                      {String((currentPage - 1) * 10 + index + 1).padStart(2, '0')}
                    </span>
                    <span className="student-avatar large">{student.fullName.charAt(0)}</span>
                    <div className="student-details">
                      <strong>{student.fullName}</strong>
                      <small>
                        {student.gender === 'female' ? 'Nữ' : 'Nam'} · {student.studentCode}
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
                    <input
                      className="note-input"
                      value={record.note || ''}
                      onChange={(event) => updateRecord(student._id, { note: event.target.value })}
                      placeholder="Ghi chú (nếu có)"
                    />
                  </article>
                );
              })}
            </div>
            {!visible.length && (
              <div className="empty-state compact">
                <strong>Không tìm thấy học sinh phù hợp</strong>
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
    </AppShell>
  );
}
