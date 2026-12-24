import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../../../components/Icon';
import ClassroomCandidateRow from './ClassroomCandidateRow';
import ClassroomTeamSummaryBoard from './ClassroomTeamSummaryBoard';
import {
  DEFAULT_CAMPUS,
  extractStaleTeacherEntries,
  matchTeacherCandidateSearch,
  normalizeCampusKey,
  resolveCandidateAssignmentMeta
} from '../utils/teacherCandidateFilters';
import '../styles/classroomTeamBoard.css';
import '../styles/classroomTeacherModal.css';

/**
 * Hộp thoại phân công Đội ngũ đứng lớp thiết kế trực quan 2 vai trò:
 * - Bảng tóm tắt đôi ở trên tách rõ GV Chủ nhiệm (Xanh lá) & GV Phụ lớp / Bảo mẫu (Xanh dương).
 * - Danh sách nhân sự duy nhất ở dưới hỗ trợ tìm kiếm nhanh, lọc theo trạng thái rảnh
 *   và gán 1 chạm bằng 2 nút rõ ràng (`★ Chọn GVCN` / `+ GV phụ`).
 */
export default function ClassroomTeacherAssignModal({
  teacherAssignment,
  setTeacherAssignment,
  teacherAccounts,
  activeTeacherIdSet,
  isBranchLocked,
  assigningTeacher,
  error,
  onClose,
  onSubmit
}) {
  const [keyword, setKeyword] = useState('');
  const [quickFilter, setQuickFilter] = useState('all');
  const [showCrossCampus, setShowCrossCampus] = useState(false);

  const classroom = teacherAssignment?.classroom;
  const classCampusName = classroom?.campus || DEFAULT_CAMPUS;
  const classCampusKey = normalizeCampusKey(classCampusName);
  const selectedHomeroomId = String(teacherAssignment?.teacherId || '');
  const supportIds = useMemo(
    () => teacherAssignment?.supportTeacherIds || [],
    [teacherAssignment?.supportTeacherIds]
  );

  const campusScopedTeachers = useMemo(() => {
    if (!classroom) return [];
    if (!isBranchLocked && showCrossCampus) return teacherAccounts;
    return teacherAccounts.filter((t) => {
      const tid = String(t._id);
      const isPicked = tid === selectedHomeroomId || supportIds.includes(tid);
      return isPicked || normalizeCampusKey(t.campus) === classCampusKey;
    });
  }, [classroom, teacherAccounts, isBranchLocked, showCrossCampus, classCampusKey, selectedHomeroomId, supportIds]);

  const otherCampusCount = useMemo(
    () => teacherAccounts.filter((t) => normalizeCampusKey(t.campus) !== classCampusKey).length,
    [teacherAccounts, classCampusKey]
  );

  const decoratedCandidates = useMemo(() => {
    if (!classroom) return [];
    return campusScopedTeachers
      .map((teacher) => ({
        teacher,
        meta: resolveCandidateAssignmentMeta({
          teacher,
          classroomId: classroom._id,
          selectedHomeroomId,
          supportIds
        })
      }))
      .sort((a, b) => {
        if (a.meta.priorityRank !== b.meta.priorityRank) {
          return a.meta.priorityRank - b.meta.priorityRank;
        }
        return a.meta.fullName.localeCompare(b.meta.fullName, 'vi');
      });
  }, [campusScopedTeachers, classroom, selectedHomeroomId, supportIds]);

  if (!teacherAssignment || !classroom) return null;

  const selectedHomeroom = teacherAccounts.find((t) => String(t._id) === selectedHomeroomId);
  const selectedSupportTeachers = supportIds
    .map((sid) => teacherAccounts.find((t) => String(t._id) === String(sid)))
    .filter(Boolean);

  const { staleHomeroomInfo, staleSupportEntries } = extractStaleTeacherEntries({
    classroom,
    teacherAssignment,
    selectedHomeroom,
    activeTeacherIdSet
  });

  const availableCount = decoratedCandidates.filter((item) => item.meta.canBeHomeroom).length;
  const assistantCount = decoratedCandidates.filter((item) => item.meta.isAssistant).length;

  const visibleCandidates = decoratedCandidates.filter(({ teacher, meta }) => {
    if (quickFilter === 'available' && !meta.canBeHomeroom) return false;
    if (quickFilter === 'assistant' && !meta.isAssistant) return false;
    return matchTeacherCandidateSearch(keyword, teacher);
  });

  const handleSelectHomeroom = (tid) => {
    setTeacherAssignment((curr) => {
      const isSame = String(curr.teacherId || '') === tid;
      return {
        ...curr,
        teacherId: isSame ? '' : tid,
        supportTeacherIds: (curr.supportTeacherIds || []).filter((id) => id !== tid)
      };
    });
  };

  const handleToggleSupport = (tid) => {
    setTeacherAssignment((curr) => {
      const currentSupports = curr.supportTeacherIds || [];
      const wasHomeroom = String(curr.teacherId || '') === tid;
      const alreadySupport = currentSupports.includes(tid);
      return {
        ...curr,
        teacherId: wasHomeroom ? '' : curr.teacherId,
        supportTeacherIds: alreadySupport
          ? currentSupports.filter((id) => id !== tid)
          : [...currentSupports, tid]
      };
    });
  };

  const currentStudents = Number(classroom.statistics?.currentStudents || 0);

  return createPortal(
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !assigningTeacher) onClose();
      }}
    >
      <form className="content-card classroom-form classroom-modal kx-staff-modal" onSubmit={onSubmit}>
        <div className="kx-staff-modal-head">
          <div>
            <p className="card-kicker">PHÂN CÔNG ĐỘI NGŨ ĐỨNG LỚP · {classCampusName.toUpperCase()}</p>
            <div className="kx-staff-modal-title-row">
              <h2>
                {classroom.name}
                {classroom.fullName ? ` — ${classroom.fullName}` : ''}
              </h2>
              <span className="kx-staff-class-meta">
                Sĩ số: {currentStudents}/{classroom.maxSize} trẻ · {classroom.schoolYear}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="kx-modal-close-x"
            onClick={onClose}
            disabled={assigningTeacher}
            aria-label="Đóng hộp thoại"
            title="Đóng (Esc)"
          >
            ×
          </button>
        </div>

        {error && (
          <div className="form-error classroom-modal-error" role="alert" style={{ margin: 0 }}>
            {error}
          </div>
        )}

        <ClassroomTeamSummaryBoard
          selectedHomeroom={selectedHomeroom}
          staleHomeroomInfo={staleHomeroomInfo}
          selectedSupportTeachers={selectedSupportTeachers}
          staleSupportEntries={staleSupportEntries}
          onClearHomeroom={() => setTeacherAssignment((curr) => ({ ...curr, teacherId: '' }))}
          onRemoveSupport={(sid) =>
            setTeacherAssignment((curr) => ({
              ...curr,
              supportTeacherIds: (curr.supportTeacherIds || []).filter((x) => x !== sid)
            }))
          }
        />

        <div className="kx-picker-panel">
          <div className="kx-picker-toolbar">
            <div className="kx-picker-search">
              <Icon name="search" size={17} />
              <input
                type="text"
                name="teacherCandidateKeyword"
                aria-label="Tìm nhanh ứng viên giáo viên"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="Tìm nhanh theo họ tên, mã nhân viên hoặc @tài khoản..."
              />
              {keyword && (
                <button
                  type="button"
                  className="kx-picker-clear"
                  onClick={() => setKeyword('')}
                  aria-label="Xóa từ khóa tìm kiếm"
                >
                  ×
                </button>
              )}
            </div>

            <div className="kx-picker-filters">
              <div className="kx-filter-tabs" role="tablist" aria-label="Lọc nhanh ứng viên">
                <button
                  type="button"
                  className={`kx-filter-tab ${quickFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setQuickFilter('all')}
                >
                  Tất cả ({decoratedCandidates.length})
                </button>
                <button
                  type="button"
                  className={`kx-filter-tab ${quickFilter === 'available' ? 'active' : ''}`}
                  onClick={() => setQuickFilter('available')}
                >
                  Chưa chủ nhiệm ({availableCount})
                </button>
                <button
                  type="button"
                  className={`kx-filter-tab ${quickFilter === 'assistant' ? 'active' : ''}`}
                  onClick={() => setQuickFilter('assistant')}
                >
                  Bảo mẫu / GV phụ ({assistantCount})
                </button>
              </div>

              {!isBranchLocked && otherCampusCount > 0 && (
                <button
                  type="button"
                  className="button button-secondary button-sm"
                  onClick={() => setShowCrossCampus((v) => !v)}
                >
                  {showCrossCampus ? 'Chỉ hiện cùng cơ sở' : `+ Liên cơ sở (${otherCampusCount})`}
                </button>
              )}
            </div>
          </div>

          <div className="kx-candidate-list">
            {visibleCandidates.map(({ teacher, meta }) => (
              <ClassroomCandidateRow
                key={meta.tid}
                teacher={teacher}
                meta={meta}
                onSelectHomeroom={handleSelectHomeroom}
                onToggleSupport={handleToggleSupport}
              />
            ))}

            {visibleCandidates.length === 0 && (
              <div style={{ padding: '18px 12px', textAlign: 'center', color: '#64748b', fontSize: 13 }}>
                Không tìm thấy nhân sự phù hợp với bộ lọc hiện tại.
              </div>
            )}
          </div>
        </div>

        <div className="kx-staff-modal-footer">
          <span className="kx-staff-footer-summary">
            Chốt đội ngũ <strong>{classroom.name}</strong>:{' '}
            <strong style={{ color: '#15803d' }}>
              {teacherAssignment.teacherId ? '1 GV Chủ nhiệm' : '0 GV Chủ nhiệm'}
            </strong>
            {' · '}
            <strong style={{ color: '#1d4ed8' }}>{supportIds.length} GV Phụ lớp</strong>
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              className="button button-secondary"
              type="button"
              onClick={onClose}
              disabled={assigningTeacher}
            >
              Hủy
            </button>
            <button className="button button-primary" disabled={assigningTeacher}>
              {assigningTeacher ? 'Đang lưu...' : 'Lưu phân công'}
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body
  );
}
