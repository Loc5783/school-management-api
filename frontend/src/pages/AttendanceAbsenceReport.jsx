import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/axiosConfig';
import { getSchoolCampuses } from '../api/multiSchool';
import AppShell from '../components/AppShell';
import CampusFilterBar from '../components/CampusFilterBar';
import PageBackBar from '../components/PageBackBar';
import Icon from '../components/Icon';
import DatePickerInput from '../components/ui/DatePickerInput';
import StudentPagination from '../components/StudentPagination';
import { getVietnamToday } from '../utils/dateHelpers';
import { getStoredUser } from '../utils/storage';

const shiftIsoDate = (baseIso, offsetDays) => {
  const date = new Date(`${baseIso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
};

export default function AttendanceAbsenceReport() {
  const today = getVietnamToday();
  const role = getStoredUser()?.role || '';
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState(() => ({
    startDate: shiftIsoDate(today, -29),
    endDate: today,
    campus: 'all',
    classroomId: ''
  }));
  const [classrooms, setClassrooms] = useState([]);
  const [campusesList, setCampusesList] = useState([]);
  const [report, setReport] = useState(null);
  const [state, setState] = useState({ loading: true, error: '' });

  const loadReport = useCallback(async (activeFilters) => {
    setState({ loading: true, error: '' });
    try {
      const queryParams = {
        startDate: activeFilters.startDate,
        endDate: activeFilters.endDate,
        ...(activeFilters.classroomId ? { classroomId: activeFilters.classroomId } : {}),
        ...(activeFilters.campus && activeFilters.campus !== 'all' ? { campus: activeFilters.campus } : {})
      };
      const reportRes = await api.get('/attendance/reports/absence', { params: queryParams });
      setReport(reportRes.data?.data || null);
      setState({ loading: false, error: '' });
    } catch (err) {
      setState({
        loading: false,
        error: err.response?.data?.message || 'Không thể tổng hợp báo cáo chuyên cần.'
      });
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .get('/classrooms')
      .then((classesRes) => {
        if (active) setClassrooms(classesRes.data?.data || []);
      })
      .catch(() => {});
    getSchoolCampuses()
      .then((campusesRes) => {
        if (active) setCampusesList(campusesRes.data?.data?.campuses || []);
      })
      .catch(() => {});
    const timer = window.setTimeout(() => {
      void loadReport(filters);
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
    // Chỉ tự tải lần đầu khi mở trang; các lần đổi ngày bấm "Xem báo cáo" hoặc chọn mốc nhanh
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visibleClassrooms = useMemo(
    () =>
      filters.campus && filters.campus !== 'all'
        ? classrooms.filter(
            (c) => String(c.campus || 'Cơ sở chính').trim().toLowerCase() === filters.campus.toLowerCase()
          )
        : classrooms,
    [classrooms, filters.campus]
  );

  const campusOptionsForBar = useMemo(() => {
    if (Array.isArray(campusesList) && campusesList.length > 0) return campusesList;
    return [...new Set(classrooms.map((c) => String(c.campus || 'Cơ sở chính').trim()).filter(Boolean))];
  }, [campusesList, classrooms]);

  const applyQuickRange = (daysBack) => {
    const next = {
      ...filters,
      startDate: shiftIsoDate(today, -daysBack),
      endDate: today
    };
    setFilters(next);
    setPage(1);
    void loadReport(next);
  };

  const currentPage = Math.min(page, Math.max(1, Math.ceil((report?.students?.length || 0) / 10)));
  const totalRecords = Number(report?.totals?.totalRecords ?? 0);
  const attendedCount = Number(report?.totals?.attended ?? 0);
  const attendanceRate =
    typeof report?.totals?.attendanceRate === 'number'
      ? report.totals.attendanceRate
      : totalRecords > 0
        ? Math.round((attendedCount / totalRecords) * 1000) / 10
        : 0;

  return (
    <AppShell
      title="Báo cáo Vắng mặt & Chuyên cần"
      subtitle="Theo dõi số lượt nghỉ không phép, nghỉ có phép và đi muộn của học sinh theo khoảng thời gian."
      actions={
        <Link to="/attendance" className="button button-soft-blue">
          <Icon name="arrowLeft" size={16} />
          Về Điểm danh lớp
        </Link>
      }
    >
      <PageBackBar
        to="/attendance"
        label="Quay lại Điểm danh các lớp"
        breadcrumbs={[
          { label: 'Điểm danh các lớp', to: '/attendance' },
          { label: 'Báo cáo vắng mặt & chuyên cần' }
        ]}
      />

      {state.error && <div className="form-error">{state.error}</div>}

      <section className="content-card student-list-card">
        <div className="list-toolbar">
          <div>
            <p className="card-kicker">THỐNG KÊ CHUYÊN CẦN LỚP HỌC</p>
            <h2>Tổng hợp lượt vắng mặt &amp; đi muộn</h2>
          </div>
          <div className="teacher-quick-chips">
            <button type="button" className="teacher-quick-chip" onClick={() => applyQuickRange(6)}>
              7 ngày qua
            </button>
            <button type="button" className="teacher-quick-chip" onClick={() => applyQuickRange(29)}>
              30 ngày qua
            </button>
          </div>
        </div>

        <CampusFilterBar
          campuses={campusOptionsForBar}
          selectedCampus={filters.campus || 'all'}
          onSelectCampus={(nextCampus) => {
            const next = { ...filters, campus: nextCampus, classroomId: '' };
            setFilters(next);
            setPage(1);
            void loadReport(next);
          }}
          totalCount={classrooms.length}
          canManageCampuses={role === 'admin'}
          compact
        />

        <div className="student-filter-grid" style={{ alignItems: 'end' }}>
          <label style={{ fontSize: 13.5, fontWeight: 700, color: '#0f172a' }}>
            Từ ngày
            <DatePickerInput
              value={filters.startDate}
              onChange={(e) => {
                setFilters({ ...filters, startDate: e.target.value });
                setPage(1);
              }}
              style={{ marginTop: 4 }}
            />
          </label>
          <label style={{ fontSize: 13.5, fontWeight: 700, color: '#0f172a' }}>
            Đến ngày
            <DatePickerInput
              value={filters.endDate}
              onChange={(e) => {
                setFilters({ ...filters, endDate: e.target.value });
                setPage(1);
              }}
              style={{ marginTop: 4 }}
            />
          </label>
          <label style={{ fontSize: 13.5, fontWeight: 700, color: '#0f172a' }}>
            Lớp học
            <select
              value={filters.classroomId}
              onChange={(e) => {
                setFilters({ ...filters, classroomId: e.target.value });
                setPage(1);
              }}
              style={{ marginTop: 4 }}
            >
              <option value="">Tất cả lớp được phân quyền</option>
              {visibleClassrooms.map((item) => (
                <option key={item._id} value={item._id}>
                  {item.name}{item.campus ? ` (${item.campus})` : ''}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button button-emerald"
            onClick={() => {
              setPage(1);
              void loadReport(filters);
            }}
            disabled={state.loading}
          >
            <Icon name="search" size={17} />
            Xem báo cáo
          </button>
        </div>

        {state.loading ? (
          <div className="inline-loader">
            <span className="loading-orb" />
            Đang tổng hợp dữ liệu điểm danh...
          </div>
        ) : (
          <>
            <div className="parent-summary-grid" style={{ marginBottom: 16 }}>
              <article style={{ border: '1.5px solid #86efac', background: '#ecfdf5' }}>
                <div>
                  <small style={{ color: '#14532d', fontWeight: 700, fontSize: 13 }}>Tỷ lệ chuyên cần</small>
                  <strong style={{ color: '#15803d', fontSize: 22 }}>{attendanceRate}%</strong>
                  <small style={{ display: 'block', color: '#166534', fontSize: 12, marginTop: 2 }}>
                    {totalRecords > 0
                      ? `${attendedCount}/${totalRecords} lượt có mặt`
                      : 'Chưa phát sinh lượt điểm danh'}
                  </small>
                </div>
              </article>
              <article style={{ border: '1.5px solid #fecaca', background: '#fef2f2' }}>
                <div>
                  <small style={{ color: '#991b1b', fontWeight: 700, fontSize: 13 }}>Vắng không phép</small>
                  <strong style={{ color: '#b91c1c', fontSize: 22 }}>{report?.totals?.absent || 0} lượt</strong>
                </div>
              </article>
              <article style={{ border: '1.5px solid #fcd34d', background: '#fffbeb' }}>
                <div>
                  <small style={{ color: '#92400e', fontWeight: 700, fontSize: 13 }}>Nghỉ có phép</small>
                  <strong style={{ color: '#b45309', fontSize: 22 }}>{report?.totals?.permitted || 0} lượt</strong>
                </div>
              </article>
              <article style={{ border: '1.5px solid #BCE784', background: '#F2FCE2' }}>
                <div>
                  <small style={{ color: '#18622D', fontWeight: 700, fontSize: 13 }}>Đi muộn</small>
                  <strong style={{ color: '#1B6B32', fontSize: 22 }}>{report?.totals?.late || 0} lượt</strong>
                </div>
              </article>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Học sinh</th>
                    <th>Lớp</th>
                    <th>Vắng không phép</th>
                    <th>Nghỉ có phép</th>
                    <th>Đi muộn</th>
                    <th>Tổng lượt</th>
                  </tr>
                </thead>
                <tbody>
                  {report?.students?.length ? (
                    report.students.slice((currentPage - 1) * 10, currentPage * 10).map((item) => (
                      <tr key={item.studentId}>
                        <td>
                          <strong style={{ fontSize: 15, color: '#0f172a' }}>{item.studentName}</strong>
                        </td>
                        <td>
                          <strong style={{ color: '#1B6B32' }}>{item.className}</strong>
                        </td>
                        <td style={{ fontWeight: 700, color: item.absent > 0 ? '#b91c1c' : '#64748b' }}>
                          {item.absent}
                        </td>
                        <td style={{ fontWeight: 700, color: item.permitted > 0 ? '#b45309' : '#64748b' }}>
                          {item.permitted}
                        </td>
                        <td style={{ fontWeight: 700, color: item.late > 0 ? '#1B6B32' : '#64748b' }}>
                          {item.late}
                        </td>
                        <td>
                          <strong style={{ fontSize: 15, color: '#0f172a' }}>{item.total}</strong>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="6" style={{ textAlign: 'center', padding: '22px 12px', fontSize: 14.5, color: '#475569' }}>
                        Lớp đi học đầy đủ — không có lượt vắng hoặc đi muộn trong khoảng thời gian đã chọn.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <StudentPagination total={report?.students?.length || 0} page={currentPage} onChange={setPage} />
          </>
        )}
      </section>
    </AppShell>
  );
}
