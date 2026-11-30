import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import StudentExcelImportModal from '../components/StudentExcelImportModal';
import { listStudents } from '../api/students';
import api from '../api/axiosConfig';
import { getStoredUser } from '../utils/storage';

const DEFAULT_CAMPUS = 'Cơ sở chính';
const PAGE_SIZE = 10;

const statusText = {
  pending_admission: 'Chờ nhập học',
  enrolled: 'Đang theo học',
  temporarily_absent: 'Tạm nghỉ',
  withdrawn: 'Đã thôi học',
  transferred: 'Đã chuyển trường',
  graduated: 'Đã tốt nghiệp'
};

export default function StudentList() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const [items, setItems] = useState([]);
  const [classes, setClasses] = useState([]);
  const [campusFilter, setCampusFilter] = useState(() => searchParams.get('campus') || 'all');

  // Đồng bộ bộ lọc & trang hiện tại lên thanh địa chỉ để khi xem Chi tiết / Thêm mới rồi bấm Quay lại vẫn giữ nguyên trang đang xem
  const [filters, setFilters] = useState(() => ({
    search: searchParams.get('search') || '',
    classroomId: searchParams.get('classroomId') || '',
    status: searchParams.get('status') || 'all',
    schoolYear: searchParams.get('schoolYear') || '',
    sortBy: 'createdAt',
    sortOrder: 'desc',
    page: Math.max(1, Number(searchParams.get('page')) || 1),
    limit: PAGE_SIZE
  }));

  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1, limit: PAGE_SIZE });
  const [state, setState] = useState({ loading: true, initialized: false, error: '' });
  const [showImportModal, setShowImportModal] = useState(false);
  const role = getStoredUser().role;

  // Cập nhật query string mượt mà (replace: true) để không sinh rác lịch sử trình duyệt khi gõ tìm kiếm
  useEffect(() => {
    const nextParams = new URLSearchParams();
    if (filters.search.trim()) nextParams.set('search', filters.search.trim());
    if (campusFilter && campusFilter !== 'all') nextParams.set('campus', campusFilter);
    if (filters.classroomId) nextParams.set('classroomId', filters.classroomId);
    if (filters.status && filters.status !== 'all') nextParams.set('status', filters.status);
    if (filters.schoolYear.trim()) nextParams.set('schoolYear', filters.schoolYear.trim());
    if (filters.page > 1) nextParams.set('page', String(filters.page));

    if (nextParams.toString() !== searchParams.toString()) {
      setSearchParams(nextParams, { replace: true });
    }
  }, [filters, campusFilter, searchParams, setSearchParams]);

  const load = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const response = await listStudents(filters);
      setItems(response.data.data || []);
      setPagination(response.data.pagination || { page: filters.page, total: 0, totalPages: 1, limit: PAGE_SIZE });
      setState({ loading: false, initialized: true, error: '' });
    } catch (err) {
      setState((prev) => ({
        ...prev,
        loading: false,
        error: err.response?.data?.message || 'Không thể tải danh sách học sinh.'
      }));
    }
  }, [filters]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    api
      .get('/classrooms')
      .then((r) => setClasses(r.data.data || []))
      .catch(() => {});
  }, []);

  const campusOptions = useMemo(() => {
    const unique = new Set();
    classes.forEach((cls) => unique.add(cls.campus?.trim() || DEFAULT_CAMPUS));
    return [...unique];
  }, [classes]);

  const visibleClasses = useMemo(() => {
    if (campusFilter === 'all') return classes;
    return classes.filter((cls) => (cls.campus?.trim() || DEFAULT_CAMPUS) === campusFilter);
  }, [classes, campusFilter]);

  const change = (key, value) =>
    setFilters((old) => ({ ...old, [key]: value, page: key === 'page' ? value : 1 }));

  const canWrite = ['admin', 'principal', 'teacher'].includes(role);
  const canCreateDirect = ['admin', 'principal', 'teacher'].includes(role);
  const currentListUrl = `${location.pathname}${location.search || ''}`;

  const handleImportSuccess = (_createdStudents, targetClassId) => {
    setFilters((old) => ({
      ...old,
      classroomId: targetClassId || '',
      status: 'all',
      search: '',
      page: 1,
      sortBy: 'createdAt',
      sortOrder: 'desc'
    }));
  };

  const totalCount = Number(pagination.total) || 0;
  const currentPage = Number(pagination.page) || filters.page || 1;
  const totalPages = Math.max(1, Number(pagination.totalPages) || 1);
  const startRow = items.length ? (currentPage - 1) * PAGE_SIZE + 1 : 0;
  const endRow = items.length ? Math.min(startRow + items.length - 1, totalCount || startRow + items.length - 1) : 0;

  return (
    <AppShell
      title="Hồ sơ Học sinh"
      subtitle="Tra cứu, lọc theo lớp học, nhập danh sách Excel và quản lý thông tin học sinh toàn trường."
      actions={
        canWrite && (
          <div className="toolbar-buttons student-list-actions">
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setShowImportModal(true)}
            >
              <Icon name="upload" size={17} />
              Nhập từ Excel
            </button>
            {canCreateDirect && (
              <button
                type="button"
                className="button button-primary"
                onClick={() => navigate('/students/new', { state: { returnTo: currentListUrl } })}
              >
                <Icon name="plus" size={17} />
                Thêm học sinh
              </button>
            )}
          </div>
        )
      }
    >
      <section className="content-card student-list-card">
        <div className="student-filter-grid">
          <label className="search-box">
            <Icon name="search" size={18} />
            <input
              value={filters.search}
              onChange={(e) => change('search', e.target.value)}
              placeholder="Tìm theo tên, mã HS hoặc mã định danh..."
            />
          </label>
          {campusOptions.length > 1 && (
            <select
              aria-label="Lọc theo phân hiệu"
              value={campusFilter}
              onChange={(e) => {
                setCampusFilter(e.target.value);
                change('classroomId', '');
              }}
            >
              <option value="all">Tất cả phân hiệu</option>
              {campusOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Lọc theo lớp học"
            value={filters.classroomId}
            onChange={(e) => change('classroomId', e.target.value)}
          >
            <option value="">Tất cả lớp học</option>
            {visibleClasses.map((item) => (
              <option key={item._id} value={item._id}>
                {item.name}
                {campusOptions.length > 1 ? ` (${item.campus || DEFAULT_CAMPUS})` : ''}
              </option>
            ))}
          </select>
          <select
            aria-label="Lọc theo trạng thái học tập"
            value={filters.status}
            onChange={(e) => change('status', e.target.value)}
          >
            <option value="all">Tất cả trạng thái</option>
            {Object.entries(statusText).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <input
            value={filters.schoolYear}
            onChange={(e) => change('schoolYear', e.target.value)}
            placeholder="Năm học (VD: 2026-2027)"
          />
        </div>

        {/* Chỉ hiển thị khung tải toàn phần ở lần mở đầu tiên; khi bấm chuyển trang giữ nguyên bảng để không bị giật khung nhìn */}
        {state.loading && !state.initialized ? (
          <div className="inline-loader">
            <span className="loading-orb" />
            Đang tải danh sách học sinh...
          </div>
        ) : state.error ? (
          <div className="empty-state error">
            <strong>{state.error}</strong>
            <button type="button" className="button button-secondary" onClick={load}>
              Thử lại
            </button>
          </div>
        ) : !items.length && !state.loading ? (
          <div className="empty-state">
            <strong>Chưa có học sinh nào phù hợp với bộ lọc</strong>
            <span>Hãy thử xóa từ khóa tìm kiếm, chọn &ldquo;Tất cả lớp học&rdquo; hoặc thêm hồ sơ mới.</span>
          </div>
        ) : (
          <div className={state.loading ? 'hn-table-updating' : ''}>
            <div className="student-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Mã ID HS</th>
                    <th>Họ tên học sinh</th>
                    <th>Mã định danh</th>
                    <th>Lớp học</th>
                    <th>Ngày sinh</th>
                    <th>Trạng thái</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((student) => (
                    <tr key={student._id}>
                      <td>
                        <strong>{student.studentCode}</strong>
                      </td>
                      <td>
                        <strong>{student.fullName}</strong>
                        <small>{student.gender === 'female' ? 'Nữ' : 'Nam'}</small>
                      </td>
                      <td>{student.identityCode || '—'}</td>
                      <td>
                        <strong>{student.currentClassName || '—'}</strong>
                      </td>
                      <td>
                        {student.birthDate ? new Date(student.birthDate).toLocaleDateString('vi-VN') : '—'}
                      </td>
                      <td>
                        <span className={`student-status ${student.status}`}>
                          {statusText[student.status] || student.status}
                        </span>
                      </td>
                      <td>
                        <Link
                          className="button button-secondary"
                          to={`/students/${student._id}`}
                          state={{ returnTo: currentListUrl }}
                        >
                          Xem hồ sơ
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="finance-pagination" style={{ marginTop: 12, paddingLeft: 4, paddingRight: 4 }}>
              <span>
                Đang hiển thị <strong>{startRow}–{endRow}</strong> trên tổng số <strong>{totalCount}</strong> học sinh
                {state.loading ? ' · Đang chuyển trang...' : ''}
              </span>
              <div>
                <button
                  type="button"
                  disabled={state.loading || filters.page <= 1}
                  onClick={() => change('page', Math.max(1, filters.page - 1))}
                >
                  ‹ Trang trước
                </button>
                <span>
                  Trang <strong>{currentPage}</strong> / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={state.loading || filters.page >= totalPages}
                  onClick={() => change('page', Math.min(totalPages, filters.page + 1))}
                >
                  Trang sau ›
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {canWrite && (
        <StudentExcelImportModal
          isOpen={showImportModal}
          onClose={() => setShowImportModal(false)}
          defaultClassroomId={filters.classroomId}
          classrooms={classes}
          onSuccess={handleImportSuccess}
        />
      )}
    </AppShell>
  );
}
