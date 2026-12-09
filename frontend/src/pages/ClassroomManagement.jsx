import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import AppShell from '../components/AppShell';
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
import { isGeneralSupervisorTeacher } from '../utils/roleWorkspaceConfig';
import { syncStoredTenantModules } from '../utils/tenantModules';
import { AGE_GROUP_OPTIONS, buildCampusOptions, formatAgeGroupLabel, SCHOOL_YEAR_OPTIONS } from '../utils/preschoolOptions';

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
  const [teacherAssignment, setTeacherAssignment] = useState(null);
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
      setTeacherAccounts((staffResponse.data.data || []).filter((account) => account.role === 'teacher' && account.status === 'active'));
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể tải danh sách lớp.');
    } finally {
      setLoading(false);
    }
  }, [showArchived, canAssignTeacher]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const campusOptions = useMemo(
    () => buildCampusOptions(getStoredTenant(), campusesList),
    [campusesList]
  );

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
    <AppShell title="Lớp học" subtitle="Quản lý danh sách lớp học của trường, nhóm tuổi (từ 6 tháng tuổi), sĩ số và phân công giáo viên." actions={actions}>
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
                  const fallbackTeacherName =
                    item.homeroomTeacherId?.profile?.fullName ||
                    item.homeroomTeacherId?.username ||
                    '';
                  const homeroomDisplayName = homeroom?.teacherName || fallbackTeacherName;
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
                        <span className={homeroomDisplayName ? 'classroom-subject' : 'classroom-muted'}>
                          {homeroomDisplayName || 'Chưa phân công'}
                        </span>
                        {(item.teachers || []).filter((t) => t.role === 'support').length > 0 && (
                          <small className="finance-subtext" style={{ marginTop: 2 }}>
                            Phụ lớp:{' '}
                            {(item.teachers || [])
                              .filter((t) => t.role === 'support')
                              .map((t) => t.teacherName || 'Giáo viên')
                              .join(', ')}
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
                padding: '12px 14px',
                borderRadius: 12,
                background: '#FFFBEB',
                border: '1.5px solid #F59E0B',
                color: '#78350F',
                fontSize: 13.5,
                lineHeight: 1.5,
                display: 'flex',
                alignItems: 'flex-start',
                gap: 10
              }}
            >
              <Icon name="alertCircle" size={18} />
              <span>
                <strong>Lưu ý tác động dữ liệu:</strong>{' '}
                {editingId
                  ? 'Thay đổi mã lớp, tên lớp, phân hiệu, nhóm tuổi hoặc sĩ số tối đa sẽ cập nhật ngay trên Điểm danh, Sổ chăm sóc, Suất ăn Bếp và Biểu phí Học phí của học sinh trong lớp.'
                  : 'Lớp học mới sau khi tạo sẽ xuất hiện ngay để xếp học sinh, nhập từ Excel, gán Giáo viên chủ nhiệm và lập thực đơn bán trú.'}
              </span>
            </div>
            <div className="classroom-form-fields">
              <label>
                <span className="field-label-inline">
                  Mã lớp <span className="field-required">*</span>
                </span>
                <input required maxLength="80" value={form.name} onChange={(event) => set('name', event.target.value)} placeholder="Ví dụ: NT 6-12A hoặc MGL 5-6A" />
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
                  onChange={(event) => set('campus', event.target.value)}
                >
                  {[...new Set([...campusOptions, ...(form.campus ? [form.campus] : [])])].map((cpName) => (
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

      {teacherAssignment && createPortal(
        <div className="modal-backdrop" role="presentation">
          <form className="content-card classroom-form classroom-modal" onSubmit={submitTeacherAssignment}>
            <div className="card-heading">
              <div>
                <p className="card-kicker">PHÂN CÔNG GIÁO VIÊN</p>
                <h2>{teacherAssignment.classroom.name}</h2>
                <p>Mỗi giáo viên chỉ chủ nhiệm một lớp đang hoạt động trong cùng năm học.</p>
              </div>
              <button className="button button-secondary" type="button" onClick={() => setTeacherAssignment(null)} disabled={assigningTeacher}>Đóng</button>
            </div>
            {error && <p className="form-error classroom-modal-error">{error}</p>}
            <div
              role="note"
              style={{
                padding: '12px 14px',
                borderRadius: 12,
                background: '#FFFBEB',
                border: '1.5px solid #F59E0B',
                color: '#78350F',
                fontSize: 13.5,
                lineHeight: 1.5,
                display: 'flex',
                alignItems: 'flex-start',
                gap: 10
              }}
            >
              <Icon name="alertCircle" size={18} />
              <span>
                <strong>Lưu ý phân công lớp:</strong> Thay đổi Giáo viên chủ nhiệm hoặc Giáo viên phụ lớp sẽ cập nhật ngay quyền điểm danh, ghi Sổ chăm sóc bé và nhắn tin Phụ huynh của lớp này.
              </span>
            </div>
            <div className="classroom-form-fields">
              <label className="form-wide">
                Giáo viên chủ nhiệm chính
                <select
                  value={teacherAssignment.teacherId}
                  onChange={(event) => {
                    const nextHomeroom = event.target.value;
                    setTeacherAssignment((current) => ({
                      ...current,
                      teacherId: nextHomeroom,
                      supportTeacherIds: (current.supportTeacherIds || []).filter((id) => id !== nextHomeroom)
                    }));
                  }}
                >
                  <option value="">-- Chưa phân công --</option>
                  {teacherAccounts.map((teacher) => (
                    <option key={teacher._id} value={teacher._id}>
                      {teacher.profile?.fullName || teacher.username} ·{' '}
                      {teacher.hasAccount === false
                        ? `Mã NV: ${teacher.employeeCode || teacher.username} (Chưa cấp TK Web)`
                        : `@${teacher.username}`}
                    </option>
                  ))}
                </select>
                <small className="field-help">Mỗi giáo viên chỉ chủ nhiệm chính 1 lớp đang hoạt động trong năm học.</small>
              </label>

              <div className="form-wide" style={{ marginTop: 8 }}>
                <strong style={{ display: 'block', fontSize: 13.5, color: '#0f172a', marginBottom: 6 }}>
                  Giáo viên phụ lớp / Bảo mẫu (có thể chọn nhiều cô cùng chăm sóc lớp)
                </strong>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {teacherAccounts
                    .filter((t) => String(t._id) !== String(teacherAssignment.teacherId || ''))
                    .map((teacher) => {
                      const tid = String(teacher._id);
                      const checked = (teacherAssignment.supportTeacherIds || []).includes(tid);
                      return (
                        <button
                          key={tid}
                          type="button"
                          className={`finance-filter-pill ${checked ? 'is-active' : ''}`}
                          onClick={() =>
                            setTeacherAssignment((curr) => ({
                              ...curr,
                              supportTeacherIds: checked
                                ? (curr.supportTeacherIds || []).filter((x) => x !== tid)
                                : [...(curr.supportTeacherIds || []), tid]
                            }))
                          }
                        >
                          {checked ? '✓ ' : '+ '}
                          {teacher.profile?.fullName || teacher.username}{' '}
                          {teacher.hasAccount === false
                            ? `(Mã NV: ${teacher.employeeCode || teacher.username})`
                            : `(@${teacher.username})`}
                        </button>
                      );
                    })}
                  {teacherAccounts.filter((t) => String(t._id) !== String(teacherAssignment.teacherId || '')).length === 0 && (
                    <small className="field-help">Chưa có thêm tài khoản giáo viên nào khác đang hoạt động.</small>
                  )}
                </div>
                <small className="field-help">
                  Giáo viên phụ lớp được phép ghi Sổ chăm sóc lớp, Điểm danh &amp; xem Thực đơn/Dị ứng của lớp được gán.
                </small>
              </div>
            </div>
            <div className="form-actions">
              <button className="button button-secondary" type="button" onClick={() => setTeacherAssignment(null)} disabled={assigningTeacher}>Hủy</button>
              <button className="button button-primary" disabled={assigningTeacher}>{assigningTeacher ? 'Đang lưu...' : 'Lưu phân công'}</button>
            </div>
          </form>
        </div>,
        document.body
      )}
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
