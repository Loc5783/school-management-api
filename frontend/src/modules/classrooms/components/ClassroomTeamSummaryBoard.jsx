import AccountStatusBadge from '../../../components/AccountStatusBadge';
import {
  DEFAULT_CAMPUS,
  describeTeacherSpecialty,
  getTeacherInitials
} from '../utils/teacherCandidateFilters';

/**
 * Bảng tóm tắt trực quan 2 cột đặt ngay đầu Modal Phân công Đội ngũ:
 * - Cột trái (Xanh lá): Giáo viên Chủ nhiệm chính (tối đa 1 người).
 * - Cột phải (Xanh dương): Giáo viên Phụ lớp / Bảo mẫu / GV Bộ môn (nhiều người).
 *
 * @param {object} props
 * @param {object|undefined} props.selectedHomeroom
 * @param {object|null} props.staleHomeroomInfo
 * @param {Array<object>} props.selectedSupportTeachers
 * @param {Array<object>} props.staleSupportEntries
 * @param {Function} props.onClearHomeroom
 * @param {Function} props.onRemoveSupport
 */
export default function ClassroomTeamSummaryBoard({
  selectedHomeroom,
  staleHomeroomInfo,
  selectedSupportTeachers,
  staleSupportEntries,
  onClearHomeroom,
  onRemoveSupport
}) {
  const homeroomName =
    selectedHomeroom?.profile?.fullName || selectedHomeroom?.username || '';
  const homeroomSpecialty = selectedHomeroom
    ? describeTeacherSpecialty(selectedHomeroom).label
    : '';
  const totalSupportCount =
    selectedSupportTeachers.length + staleSupportEntries.length;

  return (
    <div className="kx-team-board" aria-label="Đội ngũ hiện tại của lớp">
      {/* Khối 1: Giáo viên Chủ nhiệm chính */}
      <section className="kx-role-box is-homeroom">
        <div className="kx-role-box-header">
          <span className="kx-role-pill homeroom">★ GV CHỦ NHIỆM</span>
          <span className="kx-role-quota">
            {selectedHomeroom ? '1 / 1 người' : 'Tối đa 1 người'}
          </span>
        </div>

        {selectedHomeroom ? (
          <div className="kx-homeroom-selected">
            <div className="kx-person-mini">
              <span className="kx-avatar-badge homeroom">
                {getTeacherInitials(homeroomName)}
              </span>
              <div className="kx-person-mini-text">
                <strong>{homeroomName}</strong>
                <small>
                  {homeroomSpecialty} · {selectedHomeroom.campus || DEFAULT_CAMPUS}
                </small>
              </div>
            </div>
            <button
              type="button"
              className="kx-unassign-btn"
              onClick={onClearHomeroom}
              title="Gỡ Giáo viên chủ nhiệm khỏi lớp này"
            >
              Gỡ
            </button>
          </div>
        ) : staleHomeroomInfo ? (
          <div className="kx-homeroom-selected is-stale">
            <div className="kx-person-mini">
              <div className="kx-person-mini-text">
                <strong style={{ color: '#991b1b' }}>{staleHomeroomInfo.name}</strong>
                <small>
                  <AccountStatusBadge status={staleHomeroomInfo.status} compact />
                </small>
              </div>
            </div>
            <button
              type="button"
              className="kx-unassign-btn"
              onClick={onClearHomeroom}
            >
              Gỡ
            </button>
          </div>
        ) : (
          <div className="kx-role-empty">
            <span>
              Chưa có GV Chủ nhiệm — bấm <strong>Chọn GVCN</strong> ở danh sách dưới.
            </span>
          </div>
        )}
      </section>

      {/* Khối 2: Giáo viên Phụ lớp / Bảo mẫu */}
      <section className="kx-role-box is-support">
        <div className="kx-role-box-header">
          <span className="kx-role-pill support">GV PHỤ LỚP / BẢO MẪU</span>
          <span className="kx-role-quota">{totalSupportCount} đã chọn</span>
        </div>

        {totalSupportCount > 0 ? (
          <div className="kx-support-chip-list">
            {staleSupportEntries.map((stale) => (
              <span key={stale.id} className="kx-support-chip is-stale">
                <span>{stale.name} (Ngừng HĐ)</span>
                <button
                  type="button"
                  onClick={() => onRemoveSupport(stale.id)}
                  aria-label={`Gỡ ${stale.name}`}
                >
                  ×
                </button>
              </span>
            ))}
            {selectedSupportTeachers.map((teacher) => {
              const tid = String(teacher._id);
              const tName = teacher.profile?.fullName || teacher.username;
              return (
                <span key={tid} className="kx-support-chip">
                  <span>{tName}</span>
                  <button
                    type="button"
                    onClick={() => onRemoveSupport(tid)}
                    aria-label={`Bỏ chọn ${tName}`}
                    title="Gỡ khỏi danh sách GV phụ lớp"
                  >
                    ×
                  </button>
                </span>
              );
            })}
          </div>
        ) : (
          <div className="kx-role-empty">
            <span>
              Chưa có GV Phụ lớp — bấm <strong>+ GV phụ</strong> ở danh sách dưới.
            </span>
          </div>
        )}
      </section>
    </div>
  );
}
