import { formatSingleAllergyDisplay, SEVERITY_LABELS_VI } from '../../utils/allergenFormatter';
import './ChefAllergyRosterCard.css';

/**
 * Khung theo dõi An toàn Dị ứng & Chế độ ăn trên màn hình Bếp trưởng [P0-3]:
 * - Khi còn bất kỳ lớp nào có học sinh chưa điểm danh xong: hiển thị nổi bật cảnh báo
 *   "Chưa đủ dữ liệu: còn X trẻ chưa điểm danh" và liệt kê đầy đủ danh sách trẻ dị ứng DỰ KIẾN theo sĩ số.
 * - Câu "Không có cảnh báo dị ứng hôm nay" CHỈ xuất hiện khi mọi lớp có học sinh đã điểm danh xong 100%.
 *
 * @param {object} props
 * @param {object} props.plan
 * @param {Array<object>} props.presentWarnings
 * @param {Array<object>} props.expectedWarnings
 * @param {number} props.totalEnrolledAllergyStudents
 */
export default function ChefAllergyRosterCard({
  plan,
  presentWarnings = [],
  expectedWarnings = [],
  totalEnrolledAllergyStudents = 0
}) {
  const allAttended = Boolean(plan?.allNonEmptyClassesAttended);
  const unmarkedCount = Number(plan?.totalUnmarkedStudents || 0);
  const nonEmptyCount = Number(plan?.nonEmptyClassesCount ?? (plan?.classBreakdown || []).filter((c) => c.totalEnrolledStudents > 0).length);

  // Khi chưa điểm danh xong -> dùng danh sách dự kiến theo sĩ số (gồm cả trẻ đã điểm danh + trẻ chưa điểm danh)
  const displayedStudents = allAttended ? presentWarnings : expectedWarnings;

  return (
    <section
      className="content-card chef-warnings"
      style={!allAttended || displayedStudents.length > 0 ? { borderColor: '#F59E0B' } : undefined}
    >
      <div className="chef-section-heading">
        <div>
          <p className="card-kicker">
            {allAttended ? 'ĐÃ ĐỐI CHIẾU ĐIỂM DANH CÁC LỚP' : 'CẢNH BÁO · CHƯA CHỐT ĐỦ ĐIỂM DANH SÁNG'}
          </p>
          <h2>
            {allAttended
              ? `Cảnh báo dị ứng & chế độ ăn hôm nay (${presentWarnings.length} trẻ có mặt)`
              : `Danh sách dị ứng & chế độ ăn dự kiến theo sĩ số (${expectedWarnings.length} trẻ)`}
          </h2>
        </div>
        <span>
          {allAttended
            ? `${presentWarnings.length} trẻ có mặt${totalEnrolledAllergyStudents > 0 ? ` / ${totalEnrolledAllergyStudents} trẻ dị ứng toàn trường` : ''}`
            : `Dự kiến ${expectedWarnings.length} trẻ · Đã có mặt ${presentWarnings.length}`}
        </span>
      </div>

      {!allAttended && (
        <div className="chef-incomplete-banner" role="alert">
          {nonEmptyCount === 0 ? (
            <strong>Chưa đủ dữ liệu: chưa có lớp nào có học sinh xếp lớp.</strong>
          ) : (
            <>
              <strong>Chưa đủ dữ liệu: còn {unmarkedCount} trẻ chưa điểm danh</strong>
              {plan?.unmarkedClassesCount ? ` (${plan.unmarkedClassesCount} lớp chưa hoàn tất điểm danh sáng). ` : '. '}
              <span>
                Bếp cần chủ động chuẩn bị phương án khay riêng theo danh sách dự kiến từ sĩ số lớp dưới đây cho đến khi các lớp chốt xong điểm danh.
              </span>
            </>
          )}
        </div>
      )}

      {displayedStudents.length > 0 ? (
        <div className="chef-warning-list">
          {displayedStudents.map((student) => {
            const dietaryTags = [
              ...(student.dietaryRestrictions || []).map((d) => d.label || d.code),
              student.foodTexture && student.foodTexture !== 'regular' ? student.foodTextureLabel : '',
              student.dietaryNote || ''
            ]
              .filter(Boolean)
              .join(' · ');
            const isPresent = ['present', 'late'].includes(student.attendanceState);

            return (
              <article key={`roster-${student.classroomId}-${student.studentId}`}>
                <div>
                  <strong>{student.studentName}</strong>
                  <small>{student.className}</small>
                  <span className={`chef-att-state-pill ${isPresent ? 'present' : 'unmarked'}`}>
                    {isPresent ? 'Đã điểm danh có mặt' : 'Dự kiến · Chưa điểm danh'}
                  </span>
                </div>
                <div>
                  {student.allergies?.length > 0 && (
                    <p>
                      <b>Dị ứng:</b>{' '}
                      {student.allergies
                        .map((allergy) =>
                          [
                            allergy.allergenLabel || formatSingleAllergyDisplay(allergy),
                            `Mức độ: ${SEVERITY_LABELS_VI[allergy.severity] || allergy.severity || 'Vừa'}`
                          ]
                            .filter(Boolean)
                            .join(' · ')
                        )
                        .join('; ')}
                    </p>
                  )}
                  {(student.dietarySummary || dietaryTags) && (
                    <p>
                      <b>Chế độ ăn / Độ thô:</b> {student.dietarySummary || dietaryTags}
                    </p>
                  )}
                  {student.medicalReviewRequired && student.medicalNote && (
                    <p>
                      <b>Cần xác nhận với y tế trường:</b> {student.medicalNote}
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <p className="chef-empty">
          {!allAttended
            ? nonEmptyCount === 0
              ? 'Chưa đủ dữ liệu học sinh xếp lớp để kết luận an toàn dị ứng.'
              : `Chưa đủ dữ liệu: còn ${unmarkedCount} trẻ chưa điểm danh (hiện chưa có hồ sơ dị ứng nào trong danh sách dự kiến).`
            : 'Không có cảnh báo dị ứng hôm nay.'}
        </p>
      )}

      <p className="chef-safety-note">
        Lưu ý bệnh lý cần xác nhận với Y tế trường &amp; Ban Giám hiệu trước khi đổi chế độ ăn.
      </p>
    </section>
  );
}
