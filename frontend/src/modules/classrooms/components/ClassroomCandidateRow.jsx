import {
  DEFAULT_CAMPUS,
  getTeacherInitials
} from '../utils/teacherCandidateFilters';

/**
 * Một dòng nhân sự trong danh sách chọn của Modal Phân công Đội ngũ Lớp học.
 * Cung cấp 2 nút thao tác trực tiếp, tách biệt rõ ràng:
 * - Nút 1 (Xanh lá): Bổ nhiệm / Gỡ Giáo viên Chủ nhiệm (`GVCN`).
 * - Nút 2 (Xanh dương): Thêm / Gỡ Giáo viên Phụ lớp (`GV phụ`).
 *
 * @param {object} props
 * @param {object} props.teacher
 * @param {object} props.meta
 * @param {Function} props.onSelectHomeroom
 * @param {Function} props.onToggleSupport
 */
export default function ClassroomCandidateRow({
  teacher,
  meta,
  onSelectHomeroom,
  onToggleSupport
}) {
  const rowTone = meta.isCurrentHomeroom
    ? 'is-homeroom'
    : meta.isCurrentSupport
      ? 'is-support'
      : '';
  const avatarTone = meta.isCurrentHomeroom
    ? 'homeroom'
    : meta.isCurrentSupport
      ? 'support'
      : '';

  return (
    <div className={`kx-candidate-row ${rowTone}`}>
      <div className="kx-person-mini">
        <span className={`kx-avatar-badge ${avatarTone}`}>
          {getTeacherInitials(meta.fullName)}
        </span>
        <div className="kx-person-mini-text">
          <strong>
            {meta.fullName}{' '}
            <span style={{ fontWeight: 500, fontSize: 12, color: '#64748b' }}>
              ({meta.identityCode} · {teacher.campus || DEFAULT_CAMPUS})
            </span>
          </strong>
          <div className="kx-candidate-meta-tags">
            <span
              className={`kx-meta-tag ${
                meta.isAssistant ? 'specialty-assistant' : 'specialty-teacher'
              }`}
            >
              {meta.specialtyLabel}
            </span>
            {meta.isCurrentHomeroom ? (
              <span className="kx-meta-tag status-homeroom">★ GV Chủ nhiệm lớp này</span>
            ) : meta.isCurrentSupport ? (
              <span className="kx-meta-tag status-support">✓ GV Phụ lớp này</span>
            ) : meta.otherHomeroomClass ? (
              <span className="kx-meta-tag status-busy">
                Đang chủ nhiệm {meta.otherHomeroomClass.name}
              </span>
            ) : meta.otherSupportClasses.length > 0 ? (
              <span className="kx-meta-tag status-support">
                Đang phụ: {meta.otherSupportClasses.map((c) => c.name).join(', ')}
              </span>
            ) : (
              <span className="kx-meta-tag status-free">Chưa nhận lớp</span>
            )}
          </div>
        </div>
      </div>

      <div className="kx-candidate-actions">
        <button
          type="button"
          disabled={!meta.canBeHomeroom}
          onClick={() => onSelectHomeroom(meta.tid)}
          className={`kx-assign-btn homeroom ${meta.isCurrentHomeroom ? 'active' : ''}`}
          title={
            !meta.canBeHomeroom
              ? `Giáo viên đang chủ nhiệm lớp ${meta.otherHomeroomClass?.name}`
              : meta.isCurrentHomeroom
                ? 'Bấm để gỡ vai trò GV Chủ nhiệm'
                : 'Bổ nhiệm làm Giáo viên Chủ nhiệm chính của lớp'
          }
        >
          {meta.isCurrentHomeroom
            ? '✓ GV Chủ nhiệm'
            : !meta.canBeHomeroom
              ? `Đã CN ${meta.otherHomeroomClass?.name}`
              : '★ Chọn GVCN'}
        </button>

        <button
          type="button"
          onClick={() => onToggleSupport(meta.tid)}
          className={`kx-assign-btn support ${meta.isCurrentSupport ? 'active' : ''}`}
          title={
            meta.isCurrentSupport
              ? 'Bấm để gỡ khỏi danh sách GV Phụ lớp'
              : meta.isCurrentHomeroom
                ? 'Chuyển giáo viên này từ GV Chủ nhiệm sang GV Phụ lớp'
                : 'Thêm làm Giáo viên Phụ lớp / Bảo mẫu hỗ trợ'
          }
        >
          {meta.isCurrentSupport
            ? '✓ GV Phụ lớp'
            : meta.isCurrentHomeroom
              ? 'Đổi sang GV phụ'
              : '+ GV phụ'}
        </button>
      </div>
    </div>
  );
}
