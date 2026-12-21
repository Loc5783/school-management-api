import AccountStatusBadge from '../../../components/AccountStatusBadge';
import '../styles/classroomTeamBoard.css';

/**
 * Ô hiển thị Đội ngũ đứng lớp trên bảng Quản lý Lớp học (`/classrooms`):
 * Tách rõ 2 dòng có nhãn màu riêng cho Giáo viên Chủ nhiệm (`GVCN` - xanh lá)
 * và Giáo viên Phụ lớp / Bảo mẫu (`GV phụ` - xanh dương), kèm cảnh báo thiếu người.
 *
 * @param {object} props
 * @param {object} props.classroom
 * @param {boolean} props.teacherCandidatesLoaded
 * @param {Set<string>} props.activeTeacherIdSet
 * @param {object|null} props.classContinuity
 */
export default function ClassroomStaffCell({
  classroom,
  teacherCandidatesLoaded,
  activeTeacherIdSet,
  classContinuity
}) {
  const homeroom = classroom.teachers?.find((assignment) => assignment.role === 'homeroom');
  const homeroomId = String(
    homeroom?.teacherId?._id ||
      homeroom?.teacherId ||
      classroom.homeroomTeacherId?._id ||
      classroom.homeroomTeacherId ||
      ''
  );
  const fallbackTeacherName =
    classroom.homeroomTeacherId?.profile?.fullName ||
    classroom.homeroomTeacherId?.username ||
    '';
  const homeroomDisplayName = homeroom?.teacherName || fallbackTeacherName;

  const rawHomeroomStatus =
    classroom.homeroomTeacherId?.status ||
    homeroom?.teacherStatus ||
    homeroom?.status ||
    (classroom.status === 'active' &&
    teacherCandidatesLoaded &&
    homeroomId &&
    !activeTeacherIdSet.has(homeroomId)
      ? 'inactive'
      : 'active');

  const supportAssignments = (classroom.teachers || []).filter((t) => t.role === 'support');

  return (
    <div className="kx-table-staff-cell">
      <div className="kx-table-staff-line">
        {homeroomDisplayName || homeroomId ? (
          <>
            <span className="kx-staff-role-tag homeroom">GVCN</span>
            <strong style={{ fontSize: 13.5, color: '#0f172a' }}>
              {homeroomDisplayName || 'GV đã ngừng hoạt động'}
            </strong>
            {homeroomId && ['suspended', 'inactive', 'locked'].includes(rawHomeroomStatus) && (
              <AccountStatusBadge status={rawHomeroomStatus} compact />
            )}
          </>
        ) : (
          <span className="kx-staff-role-tag empty">Chưa có GVCN</span>
        )}
      </div>

      {supportAssignments.length > 0 && (
        <div className="kx-table-staff-line">
          <span className="kx-staff-role-tag support">
            GV phụ ({supportAssignments.length})
          </span>
          <span style={{ fontSize: 12.5, color: '#334155', fontWeight: 600 }}>
            {supportAssignments.map((t, idx) => {
              const supId = String(t.teacherId?._id || t.teacherId || '');
              const supStatus =
                t.teacherId?.status ||
                t.teacherStatus ||
                t.status ||
                (classroom.status === 'active' &&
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
                  {idx < supportAssignments.length - 1 ? <span>,&nbsp;</span> : null}
                </span>
              );
            })}
          </span>
        </div>
      )}

      {classContinuity &&
        classContinuity.continuityStatus !== 'healthy' &&
        classContinuity.continuityStatus !== 'unassigned_empty' && (
          <div className="kx-table-staff-line">
            <span
              className={`kx-inline-continuity-tag ${
                classContinuity.severity === 'critical' ? 'critical' : 'warning'
              }`}
            >
              {classContinuity.statusHeadline}
            </span>
            {classContinuity.activeSubstitutes?.length > 0 && (
              <span className="kx-inline-continuity-tag sub">
                Dạy thay: {classContinuity.activeSubstitutes.map((s) => s.name).join(', ')}
              </span>
            )}
          </div>
        )}
    </div>
  );
}
