import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import AppShell from '../components/AppShell';
import AccountStatusBadge from '../components/AccountStatusBadge';
import CampusFilterBar from '../components/CampusFilterBar';
import Icon from '../components/Icon';
import {
  archiveClassroom,
  assignHomeroomTeacher,
  createClassroom,
  getTeacherCandidates,
  listClassrooms,
  updateClassroom
} from '../api/classrooms';
import { getSchoolCampuses } from '../api/multiSchool';
import { getStoredTenant, getStoredUser } from '../utils/storage';
import { isBranchLockedUser, isGeneralSupervisorTeacher, POSITION_LABELS } from '../utils/roleWorkspaceConfig';
import { syncStoredTenantModules } from '../utils/tenantModules';
import { AGE_GROUP_OPTIONS, buildCampusOptions, formatAgeGroupLabel, SCHOOL_YEAR_OPTIONS } from '../utils/preschoolOptions';
import { matchesVietnameseKeyword } from '../utils/vietnameseSearch';

const EXCLUDED_TEACHER_POSITIONS = new Set([
  'principal',
  'vice_principal',
  'admin',
  'general_supervisor',
  'head_teacher',
  'youth_leader'
]);

const DEFAULT_CAMPUS = 'Cơ sở chính';

const blank = {
  name: '',
  fullName: '',
  campus: DEFAULT_CAMPUS,
  subject: '',
  ageGroup: '3-4',
  maxSize: 25,
  schoolYear: '2026-2027'
};

export default function ClassroomManagement() {
  const storedUser = getStoredUser() || {};
  const role = storedUser.role || '';
  const isSupervisor = isGeneralSupervisorTeacher(storedUser);
  const canManage = ['admin', 'principal'].includes(role) || isSupervisor;
  const canAssignTeacher = ['admin', 'principal', 'hr'].includes(role) || isSupervisor;
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(blank);
  const [editingId, setEditingId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [showArchived, setShowArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [archivingId, setArchivingId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [teacherAccounts, setTeacherAccounts] = useState([]);
  const [teacherCandidatesLoaded, setTeacherCandidatesLoaded] = useState(false);
  const [teacherAssignment, setTeacherAssignment] = useState(null);
  const [homeroomDropdownOpen, setHomeroomDropdownOpen] = useState(false);
  const [homeroomSearch, setHomeroomSearch] = useState('');
  const [supportSearch, setSupportSearch] = useState('');
  const [assigningTeacher, setAssigningTeacher] = useState(false);
  const [campusesList, setCampusesList] = useState([]);
  const [campusFilter, setCampusFilter] = useState('all');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [response, staffResponse, campusResponse] = await Promise.all([
        listClassrooms(showArchived),
        canAssignTeacher
          ? getTeacherCandidates().catch(() => ({ data: { data: [] } }))
          : Promise.resolve({ data: { data: [] } }),
        getSchoolCampuses().catch(() => ({ data: { data: { campuses: [] } } }))
      ]);
      if (campusResponse.data?.data?.school) {
        syncStoredTenantModules(campusResponse.data.data.school);
      }
      setCampusesList(campusResponse.data?.data?.campuses || []);
      setItems(response.data.data || []);
      setTeacherAccounts(
        (staffResponse.data.data || []).filter((account) => {
          if (account.role !== 'teacher' || account.status !== 'active') return false;
          const pos = String(account.position || account.employeeInfo?.position || '').trim().toLowerCase();
          return !EXCLUDED_TEACHER_POSITIONS.has(pos);
        })
      );
      setTeacherCandidatesLoaded(Boolean(canAssignTeacher));
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể tải danh sách lớp.');
    } finally {
      setLoading(false);
    }
  }, [showArchived, canAssignTeacher]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const activeTeacherIdSet = useMemo(
    () => new Set(teacherAccounts.map((acc) => String(acc._id))),
    [teacherAccounts]
  );

  const campusOptions = useMemo(
    () => buildCampusOptions(getStoredTenant(), campusesList),
    [campusesList]
  );
  const currentUserObj = getStoredUser() || {};
  const isBranchLocked = isBranchLockedUser(currentUserObj) && !currentUserObj.isVendorSupport;

  const countsByCampus = useMemo(() => {
    const map = new Map();
    items.forEach((cls) => {
      const cName = String(cls.campus || DEFAULT_CAMPUS).trim().toLowerCase();
      map.set(cName, (map.get(cName) || 0) + 1);
    });
    return map;
  }, [items]);

  const filteredItems = useMemo(() => {
    if (campusFilter === 'all') return items;
    return items.filter(
      (cls) => String(cls.campus || DEFAULT_CAMPUS).trim().toLowerCase() === campusFilter.toLowerCase()
    );
  }, [items, campusFilter]);

  const summary = useMemo(() => filteredItems.reduce((result, item) => ({
    active: result.active + (item.status === 'active' ? 1 : 0),
    students: result.students + (item.status === 'active' ? Number(item.statistics?.currentStudents || 0) : 0),
    capacity: result.capacity + (item.status === 'active' ? Number(item.maxSize || 0) : 0)
  }), { active: 0, students: 0, capacity: 0 }), [filteredItems]);

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const closeForm = useCallback(() => { setShowForm(false); setEditingId(null); setForm(blank); setError(''); }, []);

  useEffect(() => {
    if (!showForm && !teacherAssignment && !archiveTarget) return undefined;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        if (showForm && !saving) closeForm();
        if (teacherAssignment && !assigningTeacher) setTeacherAssignment(null);
        if (archiveTarget && !archivingId) setArchiveTarget(null);
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [showForm, teacherAssignment, archiveTarget, saving, assigningTeacher, archivingId, closeForm]);

  const openCreate = () => {
    setEditingId(null);
    const defaultCampusName =
      campusFilter !== 'all' ? campusFilter : (campusOptions[0] || DEFAULT_CAMPUS);
    setForm({
      ...blank,
      campus: defaultCampusName
    });
    setError('');
    setNotice('');
    setShowForm(true);
  };

  const edit = (item) => {
    setEditingId(item._id);
    setForm({
      name: item.name,
      fullName: item.fullName || '',
      campus: item.campus || DEFAULT_CAMPUS,
      subject: item.subject || '',
      ageGroup: item.ageGroup,
      maxSize: item.maxSize,
      schoolYear: item.schoolYear
    });
    setError('');
    setNotice('');
    setShowForm(true);
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const yrMatch = String(form.schoolYear || '').trim().match(/^(\d{4})-(\d{4})$/);
    if (!yrMatch || Number(yrMatch[2]) !== Number(yrMatch[1]) + 1) {
      setError('Năm học phải theo dạng YYYY-YYYY liên tiếp (ví dụ: 2026-2027).');
      return;
    }
    // Kiểm tra nhanh trùng MÃ LỚP ngay trên trình duyệt (cùng phân hiệu + năm học) để báo đúng ô cần sửa.
    // NOTE: Backend vẫn kiểm tra lại khi lưu; "Tên lớp" (tên hiển thị đầy đủ) được phép trùng.
    const cleanCode = String(form.name || '').trim().toLowerCase();
    const targetCampus = String(form.campus || DEFAULT_CAMPUS).trim().toLowerCase();
    const duplicateClass = items.find(
      (cls) =>
        cls.status !== 'archived' &&
        String(cls._id) !== String(editingId || '') &&
        String(cls.name || '').trim().toLowerCase() === cleanCode &&
        String(cls.campus || DEFAULT_CAMPUS).trim().toLowerCase() === targetCampus &&
        String(cls.schoolYear || '') === String(form.schoolYear || '')
    );
    if (cleanCode && duplicateClass) {
      setError(
        `Mã lớp "${form.name.trim()}" đã tồn tại tại ${form.campus || DEFAULT_CAMPUS} trong năm học ${form.schoolYear}. Vui lòng nhập mã lớp khác (VD: ${form.name.trim()}-A, ${form.name.trim()}-B).`
      );
      document.querySelector('[data-classroom-code-input]')?.focus();
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (editingId) await updateClassroom(editingId, form);
      else await createClassroom(form);
      const message = editingId
        ? `Đã cập nhật thành công thông tin lớp "${form.name}" (${form.campus || DEFAULT_CAMPUS}). Dữ liệu Điểm danh, Sổ chăm sóc và Biểu phí đã được đồng bộ.`
        : `Đã tạo lớp học mới "${form.name}" (${form.campus || DEFAULT_CAMPUS}, sĩ số tối đa ${form.maxSize} trẻ) thành công!`;
      closeForm();
      setNotice(message);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể lưu lớp học.');
    } finally {
      setSaving(false);
    }
  };

  const requestArchive = (item) => {
    if (archivingId || saving) return;
    setError('');
    setArchiveTarget(item);
  };

  const confirmArchive = async () => {
    if (!archiveTarget || archivingId || saving) return;
    const item = archiveTarget;
    setArchivingId(item._id);
    setError('');
    setNotice('');
    try {
      await archiveClassroom(item._id);
      setArchiveTarget(null);
      setNotice(`Đã lưu trữ lớp "${item.name}" thành công và giải phóng phân công giáo viên.`);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể lưu trữ lớp học.');
      setArchiveTarget(null);
    } finally {
      setArchivingId('');
    }
  };

  const openTeacherAssignment = (classroom) => {
    const homeroom = classroom.teachers?.find((assignment) => assignment.role === 'homeroom');
    const fallbackHomeroomId = classroom.homeroomTeacherId?._id || classroom.homeroomTeacherId || '';
    const homeroomStr = homeroom?.teacherId ? String(homeroom.teacherId) : String(fallbackHomeroomId || '');
    const supportIds = (classroom.teachers || [])
      .filter((assignment) => assignment.role === 'support' && assignment.teacherId && String(assignment.teacherId) !== homeroomStr)
      .map((assignment) => String(assignment.teacherId));
    setTeacherAssignment({
      classroom,
      teacherId: homeroomStr,
      supportTeacherIds: supportIds
    });
    setError('');
    setNotice('');
  };

  const submitTeacherAssignment = async (event) => {
    event.preventDefault();
    if (!teacherAssignment || assigningTeacher) return;
    setAssigningTeacher(true);
    setError('');
    try {
      await assignHomeroomTeacher(
        teacherAssignment.classroom._id,
        teacherAssignment.teacherId || null,
        (teacherAssignment.supportTeacherIds || []).filter((id) => id !== teacherAssignment.teacherId)
      );
      setTeacherAssignment(null);
      setNotice(teacherAssignment.teacherId ? 'Đã phân công giáo viên chủ nhiệm.' : 'Đã bỏ phân công giáo viên chủ nhiệm.');
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể phân công giáo viên chủ nhiệm.');
    } finally {
      setAssigningTeacher(false);
    }
  };

  const actions = canManage ? (
    <button type="button" className="button button-primary classroom-create-button" onClick={openCreate}>
      <Icon name="plus" size={17} />Tạo lớp mới
    </button>
  ) : null;

  return (
    <AppShell title={isBranchLocked ? 'Lớp học Phân hiệu' : 'Quản lý Lớp học'} actions={actions}>
      {notice && (
        <div
          className="timekeeping-notice success"
          role="status"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 14, fontWeight: 700 }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Icon name="check" size={18} />
            <span>{notice}</span>
          </span>
          <button type="button" className="button button-secondary" style={{ minHeight: 32, padding: '0 10px' }} onClick={() => setNotice('')}>
            Đã rõ
          </button>
        </div>
      )}
      {error && !showForm && !teacherAssignment && !archiveTarget && (
        <div
          className="timekeeping-notice error"
          role="alert"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 14, fontWeight: 700 }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Icon name="alertCircle" size={18} />
            <span>{error}</span>
          </span>
          <button type="button" className="button button-secondary" style={{ minHeight: 32, padding: '0 10px' }} onClick={() => setError('')}>
            Đóng
          </button>
        </div>
      )}

      <section className="classroom-summary" aria-label="Tổng quan lớp học">
        <article><span className="classroom-summary-icon blue"><Icon name="classes" size={20} /></span><div><small>Lớp đang hoạt động</small><strong>{summary.active}</strong></div></article>
        <article><span className="classroom-summary-icon purple"><Icon name="students" size={20} /></span><div><small>Học sinh đang xếp lớp</small><strong>{summary.students}</strong></div></article>
        <article><span className="classroom-summary-icon green"><Icon name="chart" size={20} /></span><div><small>Tổng sức chứa</small><strong>{summary.capacity}</strong></div></article>
      </section>

      <CampusFilterBar
        campuses={campusesList.length ? campusesList : campusOptions}
        selectedCampus={campusFilter}
        onSelectCampus={setCampusFilter}
        countsByCampus={countsByCampus}
        totalCount={items.length}
        canManageCampuses={role === 'admin'}
      />

      <section className="content-card classroom-list classroom-list-full">
        <div className="card-heading classroom-list-heading">
          <div>
            <p className="card-kicker">DANH SÁCH LỚP HỌC CỦA TRƯỜNG</p>
            <h2>{filteredItems.length} lớp {showArchived ? 'được tìm thấy' : 'đang hiển thị'}</h2>
            <p>Theo dõi chương trình, nhóm tuổi (Nhà trẻ & Mẫu giáo), năm học và sĩ số từng lớp.</p>
          </div>
          <div className="toolbar-buttons">
            <label className="archive-filter">
              <input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />
              <span>Hiện lớp đã lưu trữ</span>
            </label>
          </div>
        </div>
        {loading ? (
          <div className="empty-state">Đang tải lớp học...</div>
        ) : filteredItems.length ? (
          <div className="student-table-wrap">
            <table className="data-table classroom-table">
              <thead>
                <tr>
                  <th>Lớp học</th>
                  <th>Phân hiệu</th>
                  <th>Nhóm tuổi</th>
                  <th>Chương trình</th>
                  <th>Năm học</th>
                  <th>Sĩ số</th>
                  <th>Giáo viên chủ nhiệm</th>
                  <th>Trạng thái</th>
                  {canAssignTeacher && <th>Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item) => {
                  const current = Number(item.statistics?.currentStudents || 0);
                  const percent = Math.min(100, Math.round((current / Math.max(1, Number(item.maxSize || 1))) * 100));
                  const homeroom = item.teachers?.find((assignment) => assignment.role === 'homeroom');
                  const homeroomId = String(
                    homeroom?.teacherId?._id ||
                      homeroom?.teacherId ||
                      item.homeroomTeacherId?._id ||
                      item.homeroomTeacherId ||
                      ''
                  );
                  const fallbackTeacherName =
                    item.homeroomTeacherId?.profile?.fullName ||
                    item.homeroomTeacherId?.username ||
                    '';
                  const homeroomDisplayName = homeroom?.teacherName || fallbackTeacherName;
                  const rawHomeroomStatus =
                    item.homeroomTeacherId?.status ||
                    homeroom?.teacherStatus ||
                    homeroom?.status ||
                    (item.status === 'active' &&
                    teacherCandidatesLoaded &&
                    homeroomId &&
                    !activeTeacherIdSet.has(homeroomId)
                      ? 'inactive'
                      : 'active');
                  const supportAssignments = (item.teachers || []).filter((t) => t.role === 'support');
                  return (
                    <tr key={item._id}>
                      <td>
                        <div className="classroom-name-cell">
                          <span className="classroom-symbol">{item.name.charAt(0).toUpperCase()}</span>
                          <span>
                            <strong>{item.name}</strong>
                            <small>{item.fullName || 'Chưa có tên đầy đủ'}</small>
                          </span>
                        </div>
                      </td>
                      <td>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '4px 10px',
                            borderRadius: 999,
                            background: '#EBF8DA',
                            color: '#14532D',
                            fontSize: 12.5,
                            fontWeight: 700
                          }}
                        >
                          <Icon name="mapPin" size={13} />
                          <span>{item.campus || DEFAULT_CAMPUS}</span>
                        </span>
                      </td>
                      <td>{formatAgeGroupLabel(item.ageGroup)}</td>
                      <td>
                        <span className={item.subject ? 'classroom-subject' : 'classroom-muted'}>
                          {item.subject || 'Chưa phân theo môn'}
                        </span>
                      </td>
                      <td>{item.schoolYear}</td>
                      <td>
                        <div className="classroom-capacity">
                          <span><b>{current}</b> / {item.maxSize} trẻ</span>
                          <i><em style={{ width: `${percent}%` }} /></i>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                          <span className={homeroomDisplayName ? 'classroom-subject' : 'classroom-muted'}>
                            {homeroomDisplayName || (homeroomId ? 'Giáo viên đã ngừng hoạt động' : 'Chưa phân công')}
                          </span>
                          {homeroomId && ['suspended', 'inactive', 'locked'].includes(rawHomeroomStatus) && (
                            <AccountStatusBadge status={rawHomeroomStatus} compact />
                          )}
                        </div>
                        {supportAssignments.length > 0 && (
                          <small className="finance-subtext" style={{ marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                            <span>Phụ lớp:</span>
                            {supportAssignments.map((t, idx) => {
                              const supId = String(t.teacherId?._id || t.teacherId || '');
                              const supStatus =
                                t.teacherId?.status ||
                                t.teacherStatus ||
                                t.status ||
                                (item.status === 'active' &&
                                teacherCandidatesLoaded &&
                                supId &&
                                !activeTeacherIdSet.has(supId)
                                  ? 'inactive'
                                  : 'active');
                              return (
                                <span key={supId || idx} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                  <span>{t.teacherName || 'Giáo viên'}</span>
                                  {['suspended', 'inactive', 'locked'].includes(supStatus) && (
                                    <AccountStatusBadge status={supStatus} compact />
                                  )}
                                  {idx < supportAssignments.length - 1 ? <span>,</span> : null}
                                </span>
                              );
                            })}
                          </small>
                        )}
                      </td>
                      <td>
                        <span className={`student-status ${item.status === 'archived' ? 'withdrawn' : 'enrolled'}`}>
                          {item.status === 'archived' ? 'Đã lưu trữ' : 'Đang hoạt động'}
                        </span>
                      </td>
                      {canAssignTeacher && (
                        <td>
                          <div className="classroom-actions">
                            <button type="button" className="button button-secondary" onClick={() => openTeacherAssignment(item)} disabled={item.status === 'archived' || Boolean(archivingId)}>Gán giáo viên</button>
                            {canManage && (
                              <>
                                <button type="button" className="button button-secondary" onClick={() => edit(item)} disabled={item.status === 'archived' || Boolean(archivingId)}>Sửa</button>
                                <button type="button" className="button button-danger" onClick={() => requestArchive(item)} disabled={item.status === 'archived' || archivingId === item._id}>{archivingId === item._id ? 'Đang lưu trữ...' : 'Lưu trữ'}</button>
                              </>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state classroom-empty">
            <span><Icon name="classes" size={30} /></span>
            <strong>Chưa có lớp học</strong>
            <p>{canManage ? 'Bấm “Tạo lớp mới” để bắt đầu.' : 'Nhà trường chưa khai báo lớp học.'}</p>
          </div>
        )}
      </section>

      {/* Render Modal qua Portal ra document.body để luôn phủ kín màn hình, không bao giờ bị kéo che */}
      {showForm && createPortal(
        <div className="modal-backdrop" role="presentation">
          <form className="content-card classroom-form classroom-modal" onSubmit={submit}>
            <div className="card-heading">
              <div>
                <p className="card-kicker">{editingId ? 'CẬP NHẬT LỚP' : 'TẠO LỚP MỚI'}</p>
                <h2>{editingId ? `Sửa ${form.name}` : 'Thông tin lớp học'}</h2>
                <p>Nhập thông tin vận hành của lớp Nhà trẻ (từ 6 tháng tuổi) hoặc Mẫu giáo.</p>
              </div>
              <button className="button button-secondary" type="button" onClick={closeForm} disabled={saving}>Đóng</button>
            </div>
            {error && <p className="form-error classroom-modal-error">{error}</p>}
            <div
              role="note"
              style={{
                padding: '8px 12px',
                borderRadius: 10,
                background: '#FFFBEB',
                border: '1px solid #FCD34D',
                color: '#78350F',
                fontSize: 13,
                display: 'flex',
                alignItems: 'center',
                gap: 8
              }}
            >
              <Icon name="alertCircle" size={16} />
              <span>
                {editingId
                  ? 'Cập nhật lớp sẽ đồng bộ ngay sang Điểm danh, Sổ chăm sóc, Suất ăn Bếp và Biểu phí.'
                  : 'Lớp mới sẽ hiển thị ngay để xếp học sinh, gán giáo viên và lập thực đơn bán trú.'}
              </span>
            </div>
            <div className="classroom-form-fields">
              <label>
                <span className="field-label-inline">
                  Mã lớp <span className="field-required">*</span>
                </span>
                <input data-classroom-code-input required maxLength="80" value={form.name} onChange={(event) => set('name', event.target.value)} placeholder="Ví dụ: NT 6-12A hoặc MGL 5-6A" />
              </label>
              <label>
                <span className="field-label-inline">
                  Tên lớp <span className="field-optional">(tên hiển thị đầy đủ)</span>
                </span>
                <input maxLength="120" value={form.fullName} onChange={(event) => set('fullName', event.target.value)} placeholder="Ví dụ: Lớp Chồi A1 — Nhà trẻ 6–12 tháng" />
              </label>
              <label>
                <span className="field-label-inline">
                  Phân hiệu / Cơ sở trực thuộc <span className="field-required">*</span>
                </span>
                <select
                  value={form.campus || campusOptions[0] || DEFAULT_CAMPUS}
                  disabled={isBranchLocked}
                  onChange={(event) => set('campus', event.target.value)}
                >
                  {(isBranchLocked
                    ? campusOptions
                    : [...new Set([...campusOptions, ...(form.campus ? [form.campus] : [])])]
                  ).map((cpName) => (
                    <option key={cpName} value={cpName}>
                      {cpName}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="field-label-inline">
                  Nhóm tuổi <span className="field-required">*</span>
                </span>
                <select value={form.ageGroup} onChange={(event) => set('ageGroup', event.target.value)}>
                  {AGE_GROUP_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </label>
              <label>
                <span className="field-label-inline">
                  Sĩ số tối đa <span className="field-required">*</span>
                </span>
                <input required type="number" min="1" max="60" value={form.maxSize} onChange={(event) => set('maxSize', event.target.value)} />
              </label>
              <label>
                <span className="field-label-inline">
                  Năm học <span className="field-required">*</span>
                </span>
                <select value={form.schoolYear} onChange={(event) => set('schoolYear', event.target.value)}>
                  {[...new Set([...SCHOOL_YEAR_OPTIONS, ...(form.schoolYear ? [form.schoolYear] : [])])].map((yr) => (
                    <option key={yr} value={yr}>{yr}</option>
                  ))}
                </select>
              </label>
              <label className="form-wide">
                <span className="field-label-inline">
                  Môn học / chương trình phụ trách <span className="field-optional">(không bắt buộc)</span>
                </span>
                <input maxLength="120" value={form.subject} onChange={(event) => set('subject', event.target.value)} placeholder="Để trống nếu lớp chưa phân theo môn" />
              </label>
            </div>
            <div className="form-actions">
              <button className="button button-secondary" type="button" onClick={closeForm} disabled={saving}>Hủy</button>
              <button className="button button-primary" disabled={saving}>
                {saving ? 'Đang lưu...' : editingId ? 'Lưu thay đổi' : 'Tạo lớp học'}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {teacherAssignment && (() => {
        const selectedHomeroom = teacherAccounts.find((t) => String(t._id) === String(teacherAssignment.teacherId || ''));
        const originalHomeroomEntry = teacherAssignment.classroom.teachers?.find((a) => a.role === 'homeroom');
        const staleHomeroomInfo =
          teacherAssignment.teacherId && !selectedHomeroom
            ? {
                id: String(teacherAssignment.teacherId),
                name:
                  originalHomeroomEntry?.teacherName ||
                  teacherAssignment.classroom.homeroomTeacherId?.profile?.fullName ||
                  teacherAssignment.classroom.homeroomTeacherId?.username ||
                  'Giáo viên không còn hoạt động',
                status:
                  teacherAssignment.classroom.homeroomTeacherId?.status ||
                  originalHomeroomEntry?.teacherStatus ||
                  originalHomeroomEntry?.status ||
                  'inactive'
              }
            : null;
        const staleSupportEntries = (teacherAssignment.supportTeacherIds || [])
          .filter((sid) => !activeTeacherIdSet.has(String(sid)))
          .map((sid) => {
            const matched = (teacherAssignment.classroom.teachers || []).find(
              (a) => a.role === 'support' && String(a.teacherId?._id || a.teacherId || '') === String(sid)
            );
            return {
              id: String(sid),
              name: matched?.teacherName || 'Giáo viên không còn hoạt động',
              status: matched?.teacherId?.status || matched?.teacherStatus || matched?.status || 'inactive'
            };
          });
        const filteredHomeroomOptions = teacherAccounts.filter((t) =>
          matchesVietnameseKeyword(homeroomSearch, [
            t.profile?.fullName,
            t.username,
            t.employeeCode,
            POSITION_LABELS[t.position]
          ])
        );
        const filteredSupportOptions = teacherAccounts
          .filter((t) => String(t._id) !== String(teacherAssignment.teacherId || ''))
          .filter((t) =>
            matchesVietnameseKeyword(supportSearch, [
              t.profile?.fullName,
              t.username,
              t.employeeCode,
              POSITION_LABELS[t.position]
            ])
          );
        const closeTeacherModal = () => {
          setTeacherAssignment(null);
          setHomeroomDropdownOpen(false);
          setHomeroomSearch('');
          setSupportSearch('');
        };

        return createPortal(
          <div className="modal-backdrop" role="presentation">
            <form className="content-card classroom-form classroom-modal" style={{ width: 'min(640px, 96vw)' }} onSubmit={submitTeacherAssignment}>
              <div className="card-heading">
                <div>
                  <p className="card-kicker">PHÂN CÔNG GIÁO VIÊN ĐỨNG LỚP</p>
                  <h2>
                    {teacherAssignment.classroom.name}
                    {teacherAssignment.classroom.fullName ? ` — ${teacherAssignment.classroom.fullName}` : ''}
                  </h2>
                  <p>Mỗi giáo viên chỉ chủ nhiệm một lớp đang hoạt động trong cùng năm học.</p>
                </div>
                <button className="button button-secondary" type="button" onClick={closeTeacherModal} disabled={assigningTeacher}>Đóng</button>
              </div>
              {error && <p className="form-error classroom-modal-error">{error}</p>}
              <div
                role="note"
                style={{
                  padding: '8px 12px',
                  borderRadius: 10,
                  background: '#FFFBEB',
                  border: '1px solid #FCD34D',
                  color: '#78350F',
                  fontSize: 13,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: 12
                }}
              >
                <Icon name="alertCircle" size={16} />
                <span>
                  Chỉ phân công Giáo viên / Bảo mẫu trực tiếp đứng lớp (không gán BGH hoặc Tổng phụ trách).
                </span>
              </div>

              {/* 1. CHỌN GIÁO VIÊN CHỦ NHIỆM CHÍNH (CUSTOM SEARCHABLE DROPDOWN) */}
              <div style={{ marginBottom: 18 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <strong style={{ fontSize: 14, color: '#0F172A' }}>1. Giáo viên chủ nhiệm chính</strong>
                  {(selectedHomeroom || staleHomeroomInfo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setTeacherAssignment((curr) => ({ ...curr, teacherId: '' }));
                        setHomeroomDropdownOpen(false);
                      }}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: '#DC2626',
                        fontSize: 12.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                        padding: '2px 6px'
                      }}
                    >
                      Gỡ GVCN
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setHomeroomDropdownOpen((open) => !open)}
                  style={{
                    width: '100%',
                    minHeight: 52,
                    padding: '10px 14px',
                    borderRadius: 12,
                    border: homeroomDropdownOpen ? '2px solid #1B6B32' : '1.5px solid #CBD5E1',
                    background: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    cursor: 'pointer',
                    textAlign: 'left',
                    boxShadow: homeroomDropdownOpen ? '0 0 0 3px rgba(27, 107, 50, 0.12)' : 'none'
                  }}
                >
                  {selectedHomeroom ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <span
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 10,
                          background: '#DCFCE7',
                          color: '#14532D',
                          fontWeight: 800,
                          fontSize: 14,
                          display: 'grid',
                          placeItems: 'center',
                          flexShrink: 0
                        }}
                      >
                        {String(selectedHomeroom.profile?.fullName || selectedHomeroom.username || 'G').charAt(0).toUpperCase()}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 14.5, fontWeight: 700, color: '#0F172A', lineHeight: 1.3 }}>
                          {selectedHomeroom.profile?.fullName || selectedHomeroom.username}
                        </div>
                        <div style={{ fontSize: 12.5, color: '#475569', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <span>{POSITION_LABELS[selectedHomeroom.position] || 'Giáo viên'}</span>
                          <span>·</span>
                          <span>
                            {selectedHomeroom.hasAccount === false
                              ? `Mã NV: ${selectedHomeroom.employeeCode || selectedHomeroom.username}`
                              : `@${selectedHomeroom.username}`}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : staleHomeroomInfo ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flexWrap: 'wrap' }}>
                      <span
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 10,
                          background: '#FEE2E2',
                          color: '#991B1B',
                          fontWeight: 800,
                          fontSize: 14,
                          display: 'grid',
                          placeItems: 'center',
                          flexShrink: 0
                        }}
                      >
                        !
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 14.5, fontWeight: 700, color: '#991B1B', lineHeight: 1.3, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span>{staleHomeroomInfo.name}</span>
                          <AccountStatusBadge status={staleHomeroomInfo.status} compact />
                        </div>
                        <div style={{ fontSize: 12.5, color: '#B91C1C', fontWeight: 600 }}>
                          Giáo viên không còn hoạt động — bấm chọn giáo viên khác hoặc bấm &ldquo;Gỡ GVCN&rdquo;
                        </div>
                      </div>
                    </div>
                  ) : (
                    <span style={{ fontSize: 14.5, color: '#64748B', fontWeight: 600 }}>
                      -- Chọn Giáo viên chủ nhiệm chính --
                    </span>
                  )}
                  <Icon name={homeroomDropdownOpen ? 'chevronUp' : 'chevronDown'} size={18} />
                </button>

                {homeroomDropdownOpen && (
                  <div
                    style={{
                      marginTop: 6,
                      borderRadius: 14,
                      border: '1.5px solid #CBD5E1',
                      background: '#FFFFFF',
                      boxShadow: '0 14px 32px rgba(15, 23, 42, 0.12)',
                      overflow: 'hidden'
                    }}
                  >
                    <div style={{ padding: '10px 12px', borderBottom: '1px solid #E2E8F0', background: '#FAF7F0', display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Icon name="search" size={16} />
                      <input
                        type="text"
                        autoFocus
                        value={homeroomSearch}
                        onChange={(e) => setHomeroomSearch(e.target.value)}
                        placeholder="Tìm nhanh giáo viên theo họ tên, mã NV hoặc @username..."
                        style={{
                          flex: 1,
                          border: 'none',
                          background: 'transparent',
                          outline: 'none',
                          fontSize: 14,
                          color: '#0F172A'
                        }}
                      />
                      {homeroomSearch && (
                        <button
                          type="button"
                          onClick={() => setHomeroomSearch('')}
                          style={{ border: 'none', background: 'transparent', color: '#64748B', cursor: 'pointer', fontWeight: 700 }}
                        >
                          ✕
                        </button>
                      )}
                    </div>

                    <div style={{ maxHeight: 230, overflowY: 'auto', padding: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <button
                        type="button"
                        onClick={() => {
                          setTeacherAssignment((curr) => ({ ...curr, teacherId: '' }));
                          setHomeroomDropdownOpen(false);
                        }}
                        style={{
                          width: '100%',
                          padding: '9px 12px',
                          borderRadius: 10,
                          border: 'none',
                          background: !teacherAssignment.teacherId ? '#F1F5F9' : 'transparent',
                          color: '#475569',
                          fontSize: 13.5,
                          fontWeight: 600,
                          textAlign: 'left',
                          cursor: 'pointer'
                        }}
                      >
                        — Chưa phân công Giáo viên chủ nhiệm —
                      </button>

                      {filteredHomeroomOptions.length === 0 ? (
                        <div style={{ padding: '16px 12px', textAlign: 'center', color: '#64748B', fontSize: 13.5 }}>
                          Không tìm thấy giáo viên nào khớp &ldquo;{homeroomSearch}&rdquo;.
                        </div>
                      ) : (
                        filteredHomeroomOptions.map((teacher) => {
                          const tid = String(teacher._id);
                          const isSelected = tid === String(teacherAssignment.teacherId || '');
                          const busyClass =
                            teacher.currentHomeroomClass &&
                              String(teacher.currentHomeroomClass._id) !== String(teacherAssignment.classroom._id)
                              ? teacher.currentHomeroomClass
                              : null;
                          return (
                            <button
                              key={tid}
                              type="button"
                              onClick={() => {
                                setTeacherAssignment((current) => ({
                                  ...current,
                                  teacherId: tid,
                                  supportTeacherIds: (current.supportTeacherIds || []).filter((id) => id !== tid)
                                }));
                                setHomeroomDropdownOpen(false);
                              }}
                              style={{
                                width: '100%',
                                padding: '9px 12px',
                                borderRadius: 10,
                                border: isSelected ? '1.5px solid #1B6B32' : '1px solid transparent',
                                background: isSelected ? '#ECFDF5' : 'transparent',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 10,
                                cursor: 'pointer',
                                textAlign: 'left'
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                                <span
                                  style={{
                                    width: 32,
                                    height: 32,
                                    borderRadius: 9,
                                    background: isSelected ? '#1B6B32' : '#E2E8F0',
                                    color: isSelected ? '#FFFFFF' : '#334155',
                                    fontWeight: 800,
                                    fontSize: 13,
                                    display: 'grid',
                                    placeItems: 'center',
                                    flexShrink: 0
                                  }}
                                >
                                  {String(teacher.profile?.fullName || teacher.username || 'G').charAt(0).toUpperCase()}
                                </span>
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>
                                    {teacher.profile?.fullName || teacher.username}
                                  </div>
                                  <div style={{ fontSize: 12, color: '#475569', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 1 }}>
                                    <span style={{ color: '#1B6B32', fontWeight: 700 }}>
                                      {POSITION_LABELS[teacher.position] || 'Giáo viên'}
                                    </span>
                                    <span>·</span>
                                    <span>
                                      {teacher.hasAccount === false
                                        ? `Mã NV: ${teacher.employeeCode || teacher.username} (Chưa cấp TK Web)`
                                        : `@${teacher.username}`}
                                    </span>
                                    {busyClass && (
                                      <span style={{ color: '#B45309', fontWeight: 700 }}>
                                        · Đang CN: {busyClass.name}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              {isSelected && (
                                <span style={{ color: '#1B6B32', flexShrink: 0 }}>
                                  <Icon name="check" size={18} />
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
                <small className="field-help">Mỗi giáo viên chỉ chủ nhiệm chính 1 lớp đang hoạt động trong năm học.</small>
              </div>

              {/* 2. GIÁO VIÊN PHỤ LỚP / BẢO MẪU */}
              <div style={{ padding: '14px 16px', borderRadius: 14, background: '#FAF7F0', border: '1px solid #E2D6BA' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
                  <strong style={{ fontSize: 14, color: '#0F172A' }}>
                    2. Giáo viên phụ lớp / Bảo mẫu ({(teacherAssignment.supportTeacherIds || []).length} đã chọn)
                  </strong>
                  {teacherAccounts.length > 4 && (
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: 9, padding: '4px 10px' }}>
                      <Icon name="search" size={14} />
                      <input
                        type="text"
                        value={supportSearch}
                        onChange={(e) => setSupportSearch(e.target.value)}
                        placeholder="Lọc giáo viên phụ lớp..."
                        style={{ border: 'none', outline: 'none', fontSize: 13, width: 170, background: 'transparent' }}
                      />
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, maxHeight: 160, overflowY: 'auto' }}>
                  {staleSupportEntries.map((stale) => (
                    <button
                      key={stale.id}
                      type="button"
                      onClick={() =>
                        setTeacherAssignment((curr) => ({
                          ...curr,
                          supportTeacherIds: (curr.supportTeacherIds || []).filter((x) => String(x) !== stale.id)
                        }))
                      }
                      title="Tài khoản giáo viên này không còn hoạt động — bấm để gỡ khỏi lớp"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 7,
                        padding: '8px 13px',
                        borderRadius: 10,
                        border: '1.5px solid #EF4444',
                        background: '#FEF2F2',
                        color: '#991B1B',
                        fontSize: 13.5,
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      <span>{stale.name}</span>
                      <AccountStatusBadge status={stale.status} compact />
                      <span style={{ fontSize: 12.5, fontWeight: 800 }}>× Gỡ</span>
                    </button>
                  ))}
                  {filteredSupportOptions.map((teacher) => {
                    const tid = String(teacher._id);
                    const checked = (teacherAssignment.supportTeacherIds || []).includes(tid);
                    return (
                      <button
                        key={tid}
                        type="button"
                        onClick={() =>
                          setTeacherAssignment((curr) => ({
                            ...curr,
                            supportTeacherIds: checked
                              ? (curr.supportTeacherIds || []).filter((x) => x !== tid)
                              : [...(curr.supportTeacherIds || []), tid]
                          }))
                        }
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 7,
                          padding: '8px 13px',
                          borderRadius: 10,
                          border: checked ? '1.5px solid #1B6B32' : '1.5px solid #CBD5E1',
                          background: checked ? '#DCFCE7' : '#FFFFFF',
                          color: checked ? '#14532D' : '#1E293B',
                          fontSize: 13.5,
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        <Icon name={checked ? 'check' : 'plus'} size={14} />
                        <span>{teacher.profile?.fullName || teacher.username}</span>
                        <span style={{ fontSize: 12, fontWeight: 600, opacity: 0.8 }}>
                          ({teacher.hasAccount === false ? `Mã ${teacher.employeeCode || teacher.username}` : `@${teacher.username}`})
                        </span>
                      </button>
                    );
                  })}
                  {filteredSupportOptions.length === 0 && (
                    <small className="field-help" style={{ margin: 0 }}>
                      {supportSearch
                        ? `Không tìm thấy giáo viên phụ lớp nào khớp "${supportSearch}".`
                        : 'Chưa có thêm giáo viên / bảo mẫu nào khác đang hoạt động.'}
                    </small>
                  )}
                </div>
                <small className="field-help" style={{ marginTop: 8 }}>
                  Giáo viên phụ lớp được phép ghi Sổ chăm sóc lớp, Điểm danh &amp; xem Thực đơn/Dị ứng của lớp được gán.
                </small>
              </div>

              <div className="form-actions">
                <button className="button button-secondary" type="button" onClick={closeTeacherModal} disabled={assigningTeacher}>Hủy</button>
                <button className="button button-primary" disabled={assigningTeacher}>{assigningTeacher ? 'Đang lưu...' : 'Lưu phân công'}</button>
              </div>
            </form>
          </div>,
          document.body
        );
      })()}
      {archiveTarget && createPortal(
        <div className="modal-backdrop" role="presentation">
          <div className="content-card classroom-form classroom-modal" role="alertdialog" aria-modal="true" aria-labelledby="archive-classroom-title">
            <div className="card-heading">
              <div>
                <p className="card-kicker" style={{ color: '#B91C1C' }}>CẢNH BÁO LƯU TRỮ DỮ LIỆU LỚP HỌC</p>
                <h2 id="archive-classroom-title">Xác nhận lưu trữ lớp &ldquo;{archiveTarget.name}&rdquo;</h2>
                <p>Phân hiệu: <strong>{archiveTarget.campus || DEFAULT_CAMPUS}</strong> · Năm học: <strong>{archiveTarget.schoolYear}</strong></p>
              </div>
              <button className="button button-secondary" type="button" onClick={() => setArchiveTarget(null)} disabled={Boolean(archivingId)}>Đóng</button>
            </div>

            {Number(archiveTarget.statistics?.currentStudents || 0) > 0 ? (
              <div
                role="alert"
                style={{
                  padding: '14px 16px',
                  borderRadius: 12,
                  background: '#FEF2F2',
                  border: '1.5px solid #EF4444',
                  color: '#991B1B',
                  fontSize: 14,
                  lineHeight: 1.55
                }}
              >
                <strong>Không thể lưu trữ lớp lúc này!</strong>
                <p style={{ margin: '6px 0 0' }}>
                  Lớp <strong>{archiveTarget.name}</strong> hiện vẫn còn{' '}
                  <strong>{archiveTarget.statistics?.currentStudents} học sinh</strong> đang theo học.
                  Vui lòng điều chuyển hết học sinh sang lớp khác trước khi thực hiện lưu trữ.
                </p>
              </div>
            ) : (
              <div
                style={{
                  padding: '14px 16px',
                  borderRadius: 12,
                  background: '#FFFBEB',
                  border: '1.5px solid #F59E0B',
                  color: '#78350F',
                  fontSize: 14,
                  lineHeight: 1.6
                }}
              >
                <strong>Vui lòng kiểm tra kỹ các tác động trước khi xác nhận:</strong>
                <ul style={{ margin: '8px 0 0 18px', padding: 0 }}>
                  <li>Lớp sẽ được chuyển sang trạng thái <strong>Đã lưu trữ</strong> và ẩn khỏi danh sách xếp lớp / điểm danh mới.</li>
                  <li>Hệ thống tự động gỡ phân công Giáo viên chủ nhiệm &amp; Giáo viên phụ lớp hiện tại.</li>
                  <li>Toàn bộ lịch sử điểm danh, thực đơn và học phí cũ vẫn được giữ nguyên để đối chiếu.</li>
                </ul>
              </div>
            )}

            <div className="form-actions">
              <button className="button button-secondary" type="button" onClick={() => setArchiveTarget(null)} disabled={Boolean(archivingId)}>
                Hủy bỏ
              </button>
              <button
                className="button button-danger"
                type="button"
                onClick={confirmArchive}
                disabled={Boolean(archivingId) || Number(archiveTarget.statistics?.currentStudents || 0) > 0}
              >
                {archivingId ? 'Đang lưu trữ...' : 'Xác nhận lưu trữ lớp'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </AppShell>
  );
}
