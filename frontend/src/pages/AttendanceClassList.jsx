import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import api from '../api/axiosConfig';
import { getDailyClassAttendanceOverview } from '../api/attendance';
import AppShell from '../components/AppShell';
import CampusFilterBar from '../components/CampusFilterBar';
import Icon from '../components/Icon';
import DatePickerInput from '../components/ui/DatePickerInput';
import { getSchoolCampuses } from '../api/multiSchool';
import { formatAgeGroupLabel } from '../utils/preschoolOptions';
import { isGeneralSupervisorTeacher } from '../utils/roleWorkspaceConfig';
import { getStoredUser } from '../utils/storage';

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

export default function AttendanceClassList() {
  const location = useLocation();
  const navigate = useNavigate();
  const storedUser = getStoredUser() || {};
  const role = storedUser.role || '';
  const isSupervisor = isGeneralSupervisorTeacher(storedUser);
  const todayStr = getVietnamToday();

  const initialDate = (() => {
    const sp = new URLSearchParams(location.search);
    const d = sp.get('date');
    return d && d <= todayStr ? d : todayStr;
  })();

  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [classrooms, setClassrooms] = useState([]);
  const [schoolCampuses, setSchoolCampuses] = useState([]);
  const [overviewByClass, setOverviewByClass] = useState({});
  const [schoolSummary, setSchoolSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [query, setQuery] = useState('');
  const [campusFilter, setCampusFilter] = useState('all');

  useEffect(() => {
    let active = true;
    let redirected = false;
    const searchParams = new URLSearchParams(location.search);
    const forceShowList = searchParams.get('list') === '1';

    Promise.all([
      api.get('/classrooms'),
      getDailyClassAttendanceOverview(selectedDate).catch(() => null),
      getSchoolCampuses().catch(() => null)
    ])
      .then(([res, overviewRes, campusesRes]) => {
        if (!active) return;
        const list = res.data?.data || [];
        if (campusesRes?.data?.data?.campuses) {
          setSchoolCampuses(campusesRes.data.data.campuses);
        }
        // Nếu Giáo viên phụ trách đúng 1 lớp (GVCN hoặc GV phụ lớp, không phải Tổng phụ trách), mở thẳng Bảng điểm danh lớp đó và giữ skeleton đến khi chuyển trang xong
        if (role === 'teacher' && !isSupervisor && list.length === 1 && list[0]?._id && !forceShowList) {
          redirected = true;
          const qs = selectedDate && selectedDate !== todayStr ? `?date=${selectedDate}` : '';
          navigate(`/attendance/class/${list[0]._id}${qs}`, { replace: true });
          return;
        }
        const ovPayload = overviewRes?.data?.data || null;
        const ovMap = {};
        (ovPayload?.classes || []).forEach((item) => {
          ovMap[String(item.classroomId)] = item;
        });
        setOverviewByClass(ovMap);
        setSchoolSummary(ovPayload?.schoolSummary || null);
        setError('');
        setClassrooms(list);
      })
      .catch((err) => {
        if (active) {
          setError(err.response?.data?.message || 'Không thể tải danh sách lớp học. Vui lòng thử lại.');
        }
      })
      .finally(() => {
        if (active && !redirected) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [role, isSupervisor, navigate, location.search, selectedDate, todayStr, reloadTick]);

  const handleDateChange = (nextDate) => {
    const safe = nextDate && nextDate <= todayStr ? nextDate : todayStr;
    setLoading(true);
    setSelectedDate(safe);
    const sp = new URLSearchParams(location.search);
    if (safe && safe !== todayStr) sp.set('date', safe);
    else sp.delete('date');
    const qs = sp.toString();
    navigate(`/attendance${qs ? `?${qs}` : ''}`, { replace: true });
  };

  const handleRetryLoad = () => {
    setLoading(true);
    setError('');
    setReloadTick((n) => n + 1);
  };

  const cleanClassSearch = useMemo(() => {
    const sp = new URLSearchParams(location.search);
    sp.delete('list');
    if (selectedDate && selectedDate !== todayStr) sp.set('date', selectedDate);
    else sp.delete('date');
    const qs = sp.toString();
    return qs ? `?${qs}` : '';
  }, [location.search, selectedDate, todayStr]);

  const campusOptionsForBar = useMemo(() => {
    if (Array.isArray(schoolCampuses) && schoolCampuses.length > 0) {
      return schoolCampuses;
    }
    return [...new Set(classrooms.map((c) => String(c.campus || 'Cơ sở chính').trim()).filter(Boolean))];
  }, [schoolCampuses, classrooms]);

  const visibleClasses = classrooms.filter((item) => {
    if (campusFilter !== 'all') {
      const itemCampus = String(item.campus || 'Cơ sở chính').trim().toLowerCase();
      if (itemCampus !== campusFilter.toLowerCase()) return false;
    }
    return `${item.name} ${item.fullName || ''}`.toLowerCase().includes(query.toLowerCase());
  });

  return (
    <AppShell title="Điểm danh & Chuyên cần các lớp">
      {/* Thanh chỉ số chuyên cần 1 dòng gọn gàng trên mọi màn hình */}
      {schoolSummary && !loading && (
        <div
          className="content-card"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '10px 16px',
            marginBottom: 12
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', fontSize: 13.5 }}>
            <span style={{ padding: '4px 11px', borderRadius: 999, background: '#F8FAFC', border: '1px solid #CBD5E1', fontWeight: 700 }}>
              Tổng sĩ số: <strong>{schoolSummary.totalStudents || 0}</strong> bé
            </span>
            <span style={{ padding: '4px 11px', borderRadius: 999, background: '#DCFCE7', border: '1px solid #86EFAC', color: '#166534', fontWeight: 800 }}>
              Đi học: {schoolSummary.arrivedCount || 0} ({schoolSummary.checkedOutCount || 0} đã về)
            </span>
            <span style={{ padding: '4px 11px', borderRadius: 999, background: '#FEF3C7', border: '1px solid #FCD34D', color: '#92400E', fontWeight: 800 }}>
              Chưa ĐD: {schoolSummary.unmarkedCount || 0}
            </span>
            <span style={{ padding: '4px 11px', borderRadius: 999, background: '#FEE2E2', border: '1px solid #FCA5A5', color: '#991B1B', fontWeight: 800 }}>
              Nghỉ: {schoolSummary.absentCount || 0}
            </span>
          </div>
        </div>
      )}

      <section className="content-card class-list-card">
        <div className="list-toolbar" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div>
            <p className="card-kicker">DANH SÁCH LỚP HỌC</p>
            <h2>{loading ? 'Đang tải lớp học...' : `${visibleClasses.length} lớp đang hoạt động`}</h2>
          </div>

          <div className="toolbar-buttons" style={{ flexWrap: 'wrap', gap: 8 }}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '3px 6px',
                borderRadius: 999,
                background: '#FAF3DF',
                border: '1px solid #D9CEB4'
              }}
            >
              <button
                type="button"
                onClick={() => handleDateChange(shiftDateKey(selectedDate, -1))}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: '50%',
                  border: 'none',
                  background: '#FFFDF6',
                  color: '#237B3D',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
                title="Ngày trước"
              >
                ‹
              </button>
              <DatePickerInput
                className="is-compact-inline"
                max={todayStr}
                value={selectedDate}
                aria-label="Chọn ngày xem điểm danh"
                onChange={(e) => handleDateChange(e.target.value)}
              />
              <button
                type="button"
                disabled={selectedDate >= todayStr}
                onClick={() => handleDateChange(shiftDateKey(selectedDate, 1))}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: '50%',
                  border: 'none',
                  background: '#FFFDF6',
                  color: '#237B3D',
                  fontWeight: 800,
                  cursor: selectedDate >= todayStr ? 'not-allowed' : 'pointer',
                  opacity: selectedDate >= todayStr ? 0.4 : 1
                }}
                title="Ngày sau"
              >
                ›
              </button>
            </div>

            {['admin', 'principal', 'teacher'].includes(role) && (
              <Link className="button button-soft-blue" to="/attendance/reports">
                <Icon name="chart" size={17} />
                Báo cáo vắng mặt
              </Link>
            )}
            {['admin', 'principal', 'teacher'].includes(role) && (
              <Link className="button button-soft-amber" to="/attendance/leave-requests">
                <Icon name="attendance" size={17} />
                {role === 'teacher'
                  ? isSupervisor
                    ? 'Đơn xin nghỉ các lớp'
                    : 'Đơn nghỉ lớp tôi'
                  : 'Duyệt đơn nghỉ'}
                {schoolSummary?.pendingLeaveCount > 0 && (
                  <span
                    style={{
                      marginLeft: 4,
                      padding: '1px 7px',
                      borderRadius: 999,
                      background: '#D97706',
                      color: '#fff',
                      fontSize: 11.5,
                      fontWeight: 800
                    }}
                  >
                    {schoolSummary.pendingLeaveCount}
                  </span>
                )}
              </Link>
            )}
            <label className="search-box">
              <Icon name="search" size={18} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm lớp học..." />
            </label>
          </div>
        </div>

        <div style={{ padding: '0 22px 10px' }}>
          <CampusFilterBar
            campuses={campusOptionsForBar}
            selectedCampus={campusFilter}
            onSelectCampus={setCampusFilter}
            totalCount={classrooms.length}
            canManageCampuses={role === 'admin'}
            compact
          />
        </div>

        {loading ? (
          <div className="inline-loader">
            <span className="loading-orb" />
            Đang lấy danh sách lớp...
          </div>
        ) : error ? (
          <div className="empty-state">
            <p className="form-error" style={{ marginBottom: 10 }}>
              {error}
            </p>
            <button type="button" className="button button-secondary" onClick={handleRetryLoad}>
              <Icon name="refresh" size={16} /> Thử tải lại
            </button>
          </div>
        ) : visibleClasses.length ? (
          <div className="class-grid">
            {visibleClasses.map((cls, index) => {
              const ov = overviewByClass[String(cls._id)];
              const total = ov ? ov.totalStudents : cls.statistics?.currentStudents || 0;
              const unmarked = ov ? ov.unmarkedCount : total;
              const arrived = ov ? ov.arrivedCount : 0;
              const absent = ov ? ov.absentCount : 0;
              const checkedPercent = total > 0 ? Math.round(((total - unmarked) / total) * 100) : 0;

              return (
                <Link
                  key={cls._id}
                  to={`/attendance/class/${cls._id}${cleanClassSearch}`}
                  className="class-card"
                  style={{ alignItems: 'flex-start' }}
                >
                  <span className={`class-symbol symbol-${index % 4}`}>{cls.name?.charAt(0) || 'L'}</span>
                  <div className="class-info" style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <h3 style={{ fontSize: '18px', color: '#0f172a', margin: 0 }}>{cls.name}</h3>
                      {cls.campus && (
                        <span
                          style={{
                            fontSize: '11.5px',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: 999,
                            background: '#EFFBD9',
                            border: '1px solid #C5E4B3',
                            color: '#1B6B32'
                          }}
                        >
                          {cls.campus}
                        </span>
                      )}
                      <span
                        style={{
                          fontSize: '11.5px',
                          fontWeight: 800,
                          padding: '2px 9px',
                          borderRadius: 999,
                          background: '#F1F5F9',
                          border: '1px solid #CBD5E1',
                          color: '#1E293B',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        Sĩ số: {total}/{cls.maxSize || 25}
                      </span>
                      {ov?.pendingLeaveCount > 0 && (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            fontSize: '12px',
                            fontWeight: 800,
                            padding: '3px 9px',
                            borderRadius: 999,
                            background: '#FEF3C7',
                            color: '#92400E'
                          }}
                        >
                          <Icon name="mail" size={13} />
                          <span>{ov.pendingLeaveCount} đơn nghỉ</span>
                        </span>
                      )}
                    </div>

                    <p
                      style={{
                        fontSize: '13.5px',
                        color: '#475569',
                        margin: '4px 0 8px',
                        whiteSpace: 'normal',
                        overflow: 'visible',
                        textOverflow: 'clip',
                        lineHeight: 1.45
                      }}
                    >
                      {cls.fullName || (cls.ageGroup ? formatAgeGroupLabel(cls.ageGroup) : 'Chưa gắn khối tuổi')}
                      {cls.schoolYear ? ` · NH ${cls.schoolYear}` : ''}
                    </p>

                    {/* Nhãn trạng thái 3 cột thu gọn ngay trên từng thẻ lớp */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                      {total === 0 ? (
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 800,
                            padding: '2px 9px',
                            borderRadius: 999,
                            background: '#F1F5F9',
                            color: '#475569'
                          }}
                        >
                          Chưa có học sinh
                        </span>
                      ) : (
                        <>
                          <span
                            style={{
                              fontSize: 11.5,
                              fontWeight: 800,
                              padding: '2px 8px',
                              borderRadius: 999,
                              background: unmarked > 0 ? '#FFEDD5' : '#F1F5F9',
                              color: unmarked > 0 ? '#C2410C' : '#64748B'
                            }}
                          >
                            Chưa điểm danh: {unmarked}
                          </span>
                          <span
                            style={{
                              fontSize: 11.5,
                              fontWeight: 800,
                              padding: '2px 8px',
                              borderRadius: 999,
                              background: '#DCFCE7',
                              color: '#15803D'
                            }}
                          >
                            Đi học: {arrived}
                          </span>
                          <span
                            style={{
                              fontSize: 11.5,
                              fontWeight: 800,
                              padding: '2px 8px',
                              borderRadius: 999,
                              background: absent > 0 ? '#FEE2E2' : '#F1F5F9',
                              color: absent > 0 ? '#B91C1C' : '#64748B'
                            }}
                          >
                            Nghỉ học: {absent}
                          </span>
                        </>
                      )}
                    </div>

                    <div
                      style={{
                        height: 6,
                        borderRadius: 999,
                        background: '#EFE8D5',
                        overflow: 'hidden'
                      }}
                    >
                      <div
                        style={{
                          width: `${checkedPercent}%`,
                          height: '100%',
                          background: checkedPercent === 100 ? '#1E8E5A' : '#D97706',
                          transition: 'width 0.25s ease'
                        }}
                      />
                    </div>
                  </div>
                  <span className="round-arrow">
                    <Icon name="chevronRight" size={18} />
                  </span>
                </Link>
              );
            })}
          </div>
        ) : role === 'teacher' && classrooms.length === 0 ? (
          <div className="teacher-unassigned-card">
            <Icon name="classes" size={30} />
            <h3>Tài khoản của bạn chưa được phân công phụ trách lớp học</h3>
            <p>
              Vui lòng báo Ban Giám hiệu hoặc Nhân sự (HR) gán lớp chủ nhiệm / phụ trách để bắt đầu điểm danh và trả trẻ
              hằng ngày.
            </p>
          </div>
        ) : (
          <div className="empty-state">
            <span className="empty-icon">
              <Icon name="classes" />
            </span>
            <strong>Không tìm thấy lớp học</strong>
            <p>Thử tìm bằng tên lớp khác hoặc kiểm tra dữ liệu lớp.</p>
          </div>
        )}
      </section>
    </AppShell>
  );
}
