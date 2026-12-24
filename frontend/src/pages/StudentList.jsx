import { useCallback, useEffect, useMemo, useState } from 'react';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import CampusFilterBar from '../components/CampusFilterBar';
import Icon from '../components/Icon';
import StudentExcelImportModal from '../components/StudentExcelImportModal';
import { listStudents } from '../api/students';
import { autoSyncParentAccounts, previewAutoSyncParentAccounts } from '../api/systemUsers';
import { getSchoolCampuses } from '../api/multiSchool';
import api from '../api/axiosConfig';
import { AGE_GROUP_OPTIONS } from '../utils/preschoolOptions';
import { formatVietnamDate } from '../utils/dateHelpers';
import { getStoredUser } from '../utils/storage';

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

  // Đồng bộ bộ lọc & trang hiện tại lên thanh địa chỉ để khi xem Chi tiết / Thêm mới rồi bấm Quay lại vẫn giữ nguyên trang đang xem
  const [filters, setFilters] = useState(() => ({
    search: searchParams.get('search') || '',
    campus: searchParams.get('campus') || 'all',
    ageGroup: searchParams.get('ageGroup') || 'all',
    classroomId: searchParams.get('classroomId') || '',
    status: searchParams.get('status') || 'all',
    schoolYear: searchParams.get('schoolYear') || '',
    sortBy: 'createdAt',
    sortOrder: 'desc',
    page: Math.max(1, Number(searchParams.get('page')) || 1),
    limit: PAGE_SIZE
  }));

  const [campusesList, setCampusesList] = useState([]);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1, limit: PAGE_SIZE });
  const [state, setState] = useState({ loading: true, initialized: false, error: '' });
  const [showImportModal, setShowImportModal] = useState(false);
  const [showParentSyncModal, setShowParentSyncModal] = useState(false);
  const [parentSyncClassId, setParentSyncClassId] = useState('');
  const [parentSyncPreview, setParentSyncPreview] = useState(null);
  const [parentSyncLoading, setParentSyncLoading] = useState(false);
  const [parentSyncRunning, setParentSyncRunning] = useState(false);
  const [parentSyncResult, setParentSyncResult] = useState(null);
  const [parentSyncError, setParentSyncError] = useState('');
  const [pendingProfileRequestsCount, setPendingProfileRequestsCount] = useState(0);
  const user = getStoredUser();
  const role = user.role;
  const userPosition = String(user.position || user.employeeInfo?.position || '').trim().toLowerCase();
  const isSupervisorTeacher = role === 'teacher' && ['head_teacher', 'youth_leader', 'general_supervisor'].includes(userPosition);
  const isRegularTeacher = role === 'teacher' && !isSupervisorTeacher;
  const canAutoProvisionParents = ['admin', 'principal'].includes(role);
  const canReviewProfileRequests = ['admin', 'principal'].includes(role);

  useEffect(() => {
    if (!canReviewProfileRequests) return undefined;
    let active = true;
    api
      .get('/student-profile-change-requests', { params: { status: 'pending' } })
      .then((res) => {
        if (active) {
          const rows = Array.isArray(res.data?.data) ? res.data.data : [];
          setPendingProfileRequestsCount(rows.length);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [canReviewProfileRequests]);

  const debouncedSearch = useDebouncedValue(filters.search, 280);
  const effectiveFilters = useMemo(
    () => ({ ...filters, search: debouncedSearch }),
    [filters, debouncedSearch]
  );

  // Cập nhật query string mượt mà (replace: true) để không sinh rác lịch sử trình duyệt khi gõ tìm kiếm
  useEffect(() => {
    const nextParams = new URLSearchParams();
    if (effectiveFilters.search.trim()) nextParams.set('search', effectiveFilters.search.trim());
    if (effectiveFilters.campus && effectiveFilters.campus !== 'all') nextParams.set('campus', effectiveFilters.campus);
    if (effectiveFilters.ageGroup && effectiveFilters.ageGroup !== 'all') nextParams.set('ageGroup', effectiveFilters.ageGroup);
    if (effectiveFilters.classroomId) nextParams.set('classroomId', effectiveFilters.classroomId);
    if (effectiveFilters.status && effectiveFilters.status !== 'all') nextParams.set('status', effectiveFilters.status);
    if (effectiveFilters.schoolYear.trim()) nextParams.set('schoolYear', effectiveFilters.schoolYear.trim());
    if (effectiveFilters.page > 1) nextParams.set('page', String(effectiveFilters.page));

    if (nextParams.toString() !== searchParams.toString()) {
      setSearchParams(nextParams, { replace: true });
    }
  }, [effectiveFilters, searchParams, setSearchParams]);

  const load = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const response = await listStudents(effectiveFilters);
      setItems(response.data.data || []);
      setPagination(response.data.pagination || { page: effectiveFilters.page, total: 0, totalPages: 1, limit: PAGE_SIZE });
      setState({ loading: false, initialized: true, error: '' });
    } catch (err) {
      setState((prev) => ({
        ...prev,
        loading: false,
        error: err.response?.data?.message || 'Không thể tải danh sách học sinh.'
      }));
    }
  }, [effectiveFilters]);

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
    getSchoolCampuses()
      .then((r) => setCampusesList(r.data?.data?.campuses || []))
      .catch(() => {});
  }, []);

  const visibleClasses = classes.filter((c) => {
    if (filters.campus && filters.campus !== 'all') {
      if (String(c.campus || 'Cơ sở chính').trim().toLowerCase() !== filters.campus.toLowerCase()) {
        return false;
      }
    }
    if (filters.ageGroup && filters.ageGroup !== 'all') {
      if (String(c.ageGroup || '').trim() !== filters.ageGroup) {
        return false;
      }
    }
    return true;
  });
  const classCampusMap = new Map(classes.map((c) => [String(c._id), c.campus || 'Cơ sở chính']));

  const change = (key, value) =>
    setFilters((old) => ({ ...old, [key]: value, page: key === 'page' ? value : 1 }));

  const canWrite = ['admin', 'principal', 'hr'].includes(role) || isSupervisorTeacher;
  const canCreateDirect = ['admin', 'principal', 'hr'].includes(role) || isSupervisorTeacher;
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

  const fetchParentSyncPreview = useCallback(async (targetClassId = '') => {
    setParentSyncLoading(true);
    setParentSyncError('');
    try {
      const res = await previewAutoSyncParentAccounts(targetClassId);
      setParentSyncPreview(res.data?.data || null);
    } catch (err) {
      setParentSyncError(err.response?.data?.message || 'Không thể kiểm tra danh sách tài khoản phụ huynh.');
    } finally {
      setParentSyncLoading(false);
    }
  }, []);

  const openParentSyncDialog = () => {
    const defaultCls = filters.classroomId || '';
    setParentSyncClassId(defaultCls);
    setParentSyncResult(null);
    setParentSyncError('');
    setShowParentSyncModal(true);
    void fetchParentSyncPreview(defaultCls);
  };

  const handleConfirmParentAutoSync = async () => {
    if (parentSyncRunning) return;
    setParentSyncRunning(true);
    setParentSyncError('');
    try {
      const res = await autoSyncParentAccounts(parentSyncClassId);
      setParentSyncResult(res.data);
      setParentSyncPreview(res.data?.data || null);
    } catch (err) {
      setParentSyncError(err.response?.data?.message || 'Không thể tự động tạo tài khoản phụ huynh.');
    } finally {
      setParentSyncRunning(false);
    }
  };

  useEffect(() => {
    if (!showParentSyncModal) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [showParentSyncModal]);

  const totalCount = Number(pagination.total) || 0;
  const currentPage = Number(pagination.page) || filters.page || 1;
  const totalPages = Math.max(1, Number(pagination.totalPages) || 1);
  const startRow = items.length ? (currentPage - 1) * PAGE_SIZE + 1 : 0;
  const endRow = items.length ? Math.min(startRow + items.length - 1, totalCount || startRow + items.length - 1) : 0;

  return (
    <AppShell
      title={isRegularTeacher ? 'Hồ sơ Học sinh Lớp tôi' : 'Hồ sơ Học sinh'}
      subtitle={
        isRegularTeacher
          ? 'Tra cứu thông tin phụ huynh, dị ứng thực phẩm, cân đo chiều cao và tiêm chủng của học sinh lớp bạn.'
          : 'Tra cứu, lọc theo lớp học, nhập danh sách Excel và quản lý thông tin học sinh toàn trường.'
      }
      actions={
        canWrite && (!isRegularTeacher || classes.length > 0) && (
          <div className="toolbar-buttons student-list-actions">
            {canReviewProfileRequests && (
              <button
                type="button"
                className="button button-secondary"
                onClick={() => navigate('/student-profile-change-requests')}
              >
                <Icon name="card" size={17} />
                Yêu cầu sửa hồ sơ
                {pendingProfileRequestsCount > 0 && (
                  <span
                    style={{
                      marginLeft: 6,
                      padding: '1px 7px',
                      borderRadius: 999,
                      background: '#dc2626',
                      color: '#fff',
                      fontSize: 12,
                      fontWeight: 700
                    }}
                  >
                    {pendingProfileRequestsCount}
                  </span>
                )}
              </button>
            )}
            {canAutoProvisionParents && (
              <button
                type="button"
                className="button button-soft-violet"
                onClick={openParentSyncDialog}
              >
                <Icon name="shield" size={17} />
                Tự tạo TK Phụ huynh
              </button>
            )}
            {canCreateDirect && (
              <button
                type="button"
                className="button button-soft-blue"
                onClick={() => setShowImportModal(true)}
              >
                <Icon name="upload" size={17} />
                Nhập từ Excel
              </button>
            )}
            {canCreateDirect && (
              <button
                type="button"
                className="button button-emerald"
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
        <CampusFilterBar
          campuses={campusesList}
          selectedCampus={filters.campus || 'all'}
          onSelectCampus={(nextCampus) =>
            setFilters((old) => ({
              ...old,
              campus: nextCampus,
              classroomId: '',
              page: 1
            }))
          }
          canManageCampuses={role === 'admin'}
          compact
        />
        <div className="student-mobile-filter-bar">
          <button
            type="button"
            className="button button-secondary student-mobile-filter-toggle"
            onClick={() => setShowMobileFilters((v) => !v)}
          >
            <Icon name="filter" size={16} />
            <span>
              {showMobileFilters ? 'Thu gọn bộ lọc nâng cao' : 'Bộ lọc nâng cao (Khối tuổi, Lớp, Trạng thái)'}
            </span>
          </button>
        </div>
        <div className={`student-filter-grid ${showMobileFilters ? 'is-mobile-open' : 'is-mobile-collapsed'}`}>
          <label className="search-box">
            <Icon name="search" size={18} />
            <input
              name="studentSearch"
              value={filters.search}
              onChange={(e) => change('search', e.target.value)}
              placeholder="Tìm theo tên, mã HS hoặc mã định danh..."
            />
          </label>
          <select
            aria-label="Lọc theo khối tuổi"
            value={filters.ageGroup || 'all'}
            onChange={(e) =>
              setFilters((old) => ({
                ...old,
                ageGroup: e.target.value,
                classroomId: '',
                page: 1
              }))
            }
          >
            <option value="all">Tất cả khối tuổi</option>
            {AGE_GROUP_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Lọc theo lớp học"
            value={filters.classroomId}
            onChange={(e) => change('classroomId', e.target.value)}
          >
            <option value="">Tất cả lớp học</option>
            {visibleClasses.map((item) => (
              <option key={item._id} value={item._id}>
                {item.name}{campusesList.length > 1 && item.campus ? ` (${item.campus})` : ''}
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
          isRegularTeacher && classes.length === 0 ? (
            <div className="teacher-unassigned-card">
              <div className="teacher-unassigned-icon">
                <Icon name="students" size={28} />
              </div>
              <h3>Tài khoản của bạn chưa được phân công phụ trách lớp học</h3>
              <p>
                Vui lòng liên hệ Ban Giám hiệu hoặc Nhân sự (HR) gán lớp chủ nhiệm / đồng phụ trách trong phần{' '}
                <strong>Quản lý Khung Lớp học</strong> để xem danh sách học sinh lớp mình.
              </p>
            </div>
          ) : (
            <div className="empty-state">
              <strong>Chưa có học sinh nào phù hợp với bộ lọc</strong>
              <span>Hãy thử xóa từ khóa tìm kiếm, chọn &ldquo;Tất cả lớp học&rdquo; hoặc thêm hồ sơ mới.</span>
            </div>
          )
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
                        <small>
                          {student.gender === 'female' ? 'Nữ' : 'Nam'}
                          {student.nickname ? ` • Biệt danh: ${student.nickname}` : ''}
                        </small>
                        {(student.hasAllergyAlert || student.hasDietaryAlert) && (
                          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 4 }}>
                            {student.hasAllergyAlert && (
                              <span style={{ fontSize: 11.5, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: '#FEE2E2', color: '#991B1B' }}>
                                Lưu ý dị ứng
                              </span>
                            )}
                            {student.hasDietaryAlert && (
                              <span style={{ fontSize: 11.5, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: '#FEF3C7', color: '#92400E' }}>
                                Chế độ ăn riêng
                              </span>
                            )}
                          </div>
                        )}
                        {(student.primaryParentName || student.primaryParentPhone) && (
                          <small style={{ display: 'block', marginTop: 4, color: '#334155', fontWeight: 600 }}>
                            PH: {student.primaryParentName || 'Phụ huynh'}
                            {student.primaryParentPhone ? ` · ${student.primaryParentPhone}` : ''}
                          </small>
                        )}
                      </td>
                      <td>{student.identityCode || '—'}</td>
                      <td>
                        <strong>{student.currentClassName || '—'}</strong>
                        {campusesList.length > 1 && student.classroomId && (
                          <small style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 2, color: '#1B6B32', fontWeight: 700 }}>
                            <Icon name="mapPin" size={12} />
                            <span>{classCampusMap.get(String(student.classroomId)) || 'Cơ sở chính'}</span>
                          </small>
                        )}
                      </td>
                      <td>
                        {formatVietnamDate(student.birthDate, '—')}
                      </td>
                      <td>
                        <span className={`student-status ${student.status}`}>
                          {statusText[student.status] || student.status}
                        </span>
                      </td>
                      <td>
                        {role === 'accountant' ? (
                          <Link
                            className="button button-soft-blue"
                            to={`/finance?studentId=${student._id}`}
                          >
                            <Icon name="wallet" size={15} />
                            Xem học phí
                          </Link>
                        ) : (
                          <Link
                            className="button button-soft-blue"
                            to={`/students/${student._id}`}
                            state={{ returnTo: currentListUrl }}
                          >
                            <Icon name="eye" size={15} />
                            Xem hồ sơ
                          </Link>
                        )}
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

      {showParentSyncModal &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget && !parentSyncRunning) setShowParentSyncModal(false);
            }}
          >
            <section
              className="content-card student-form"
              style={{ width: 'min(640px, 100%)', maxHeight: '90vh', overflowY: 'auto' }}
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="card-heading">
                <div>
                  <p className="card-kicker">CẤP TÀI KHOẢN TỰ ĐỘNG SAU KHI NHẬP HỌC SINH</p>
                  <h2>Tự tạo &amp; Gộp tài khoản Phụ huynh</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={parentSyncRunning}
                  onClick={() => setShowParentSyncModal(false)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 10,
                  background: '#F2FCE2',
                  border: '1px solid #BCE784',
                  fontSize: 13.5,
                  color: '#165B2B',
                  lineHeight: 1.5,
                  marginBottom: 14
                }}
              >
                • Ưu tiên <strong>Phụ huynh 1</strong> làm tài khoản chính đại diện gia đình.<br />
                • Tên đăng nhập: <strong>Số điện thoại</strong> (hoặc <strong>Email</strong> nếu không có SĐT).<br />
                • Mật khẩu tạm khởi tạo: <strong>Tự sinh ngẫu nhiên 12 ký tự riêng từng tài khoản</strong> (xuất tại Phiếu bàn giao, bắt đổi ở lần đăng nhập đầu).<br />
                • Nếu học sinh mới trùng SĐT/Email với phụ huynh đã có tài khoản, hệ thống tự động <strong>cộng thêm con</strong> vào tài khoản đó.
              </div>

              <label style={{ display: 'block', marginBottom: 14, fontWeight: 700, fontSize: 13 }}>
                Phạm vi lớp học cần quét &amp; tạo tài khoản
                <select
                  value={parentSyncClassId}
                  disabled={parentSyncRunning || parentSyncLoading}
                  onChange={(e) => {
                    const val = e.target.value;
                    setParentSyncClassId(val);
                    setParentSyncResult(null);
                    void fetchParentSyncPreview(val);
                  }}
                  style={{ marginTop: 6, width: '100%' }}
                >
                  <option value="">Toàn bộ học sinh đang học trong trường</option>
                  {classes.map((cls) => (
                    <option key={cls._id} value={cls._id}>
                      Lớp {cls.name}
                    </option>
                  ))}
                </select>
              </label>

              {parentSyncError && <div className="form-error">{parentSyncError}</div>}

              {parentSyncResult && (
                <div className="timekeeping-notice success" style={{ marginBottom: 14 }}>
                  <Icon name="check" size={17} />
                  <span>{parentSyncResult.message}</span>
                </div>
              )}

              {parentSyncLoading ? (
                <div className="inline-loader">
                  <span className="loading-orb" />
                  Đang kiểm tra danh sách học sinh &amp; phụ huynh...
                </div>
              ) : (
                parentSyncPreview && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                      gap: 10,
                      marginBottom: 14
                    }}
                  >
                    <div style={{ padding: 12, borderRadius: 10, background: '#FAF3DF', border: '1px solid #DFD3B6' }}>
                      <small style={{ color: '#475569', fontWeight: 700 }}>Học sinh đã quét</small>
                      <div style={{ fontSize: 20, fontWeight: 800, color: '#0f172a' }}>
                        {parentSyncPreview.totalStudentsScanned}
                      </div>
                    </div>
                    <div style={{ padding: 12, borderRadius: 10, background: '#F2FCE2', border: '1px solid #9AE058' }}>
                      <small style={{ color: '#18622D', fontWeight: 700 }}>Tạo TK Phụ huynh mới</small>
                      <div style={{ fontSize: 20, fontWeight: 800, color: '#1B6B32' }}>
                        {parentSyncResult ? parentSyncPreview.createdCount : parentSyncPreview.estimatedNewAccountsCount}
                      </div>
                    </div>
                    <div style={{ padding: 12, borderRadius: 10, background: '#ecfdf5', border: '1px solid #6ee7b7' }}>
                      <small style={{ color: '#065f46', fontWeight: 700 }}>Gộp vào TK Phụ huynh cũ</small>
                      <div style={{ fontSize: 20, fontWeight: 800, color: '#047857' }}>
                        {parentSyncResult ? parentSyncPreview.linkedCount : parentSyncPreview.estimatedMergeIntoExistingCount}
                      </div>
                    </div>
                    <div style={{ padding: 12, borderRadius: 10, background: '#fffbeb', border: '1px solid #fcd34d' }}>
                      <small style={{ color: '#92400e', fontWeight: 700 }}>Gia đình ≥ 2 con</small>
                      <div style={{ fontSize: 20, fontWeight: 800, color: '#b45309' }}>
                        {parentSyncPreview.multiChildFamiliesCount}
                      </div>
                    </div>
                  </div>
                )
              )}

              {parentSyncPreview?.missingContactStudents?.length > 0 && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: '#fffbeb',
                    border: '1px solid #fcd34d',
                    fontSize: 12.5,
                    color: '#92400e',
                    marginBottom: 14
                  }}
                >
                  <strong>Lưu ý ({parentSyncPreview.missingContactCount} học sinh chưa khai báo SĐT &amp; Email phụ huynh):</strong>{' '}
                  {parentSyncPreview.missingContactStudents
                    .slice(0, 6)
                    .map((s) => `${s.fullName}${s.className ? ` (${s.className})` : ''}`)
                    .join(', ')}
                  {parentSyncPreview.missingContactCount > 6 ? '...' : ''}
                </div>
              )}

              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={parentSyncRunning}
                  onClick={() => setShowParentSyncModal(false)}
                >
                  Đóng
                </button>
                {role === 'admin' && parentSyncResult && (
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => {
                      setShowParentSyncModal(false);
                      navigate('/accounts?tab=handover');
                    }}
                  >
                    <Icon name="fileText" size={15} />
                    Mở Phiếu bàn giao TK →
                  </button>
                )}
                <button
                  type="button"
                  className="button button-primary"
                  disabled={parentSyncRunning || parentSyncLoading}
                  onClick={handleConfirmParentAutoSync}
                >
                  {parentSyncRunning ? 'Đang khởi tạo & gộp con...' : 'Xác nhận tự tạo & gộp TK Phụ huynh'}
                </button>
              </div>
            </section>
          </div>,
          document.body
        )}
    </AppShell>
  );
}
