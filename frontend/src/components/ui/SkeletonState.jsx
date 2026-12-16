/**
 * @fileoverview Thành phần hiển thị khung xương tải dữ liệu chuẩn hóa (`SkeletonState`).
 * Thay thế các dòng chữ thô "Đang tải..." bằng hiệu ứng shimmer ấm áp đồng bộ nhận diện Kindexa.
 *
 * @param {object} props
 * @param {string} [props.label] - Thông điệp trạng thái tải thân thiện tiếng Việt
 * @param {number} [props.cards=4] - Số ô chỉ số giả lập (0 nếu chỉ hiển thị dòng văn bản)
 * @param {number} [props.rows=3] - Số dòng dữ liệu giả lập bên dưới
 * @param {boolean} [props.asCard=true] - Bọc trong khung `.content-card`
 * @returns {JSX.Element}
 */
export default function SkeletonState({
  label = 'Đang tải dữ liệu...',
  cards = 4,
  rows = 3,
  asCard = true
}) {
  const safeCards = Math.max(0, Math.min(8, Number(cards) || 0));
  const safeRows = Math.max(1, Math.min(10, Number(rows) || 1));

  return (
    <div
      className={`${asCard ? 'content-card ' : ''}kx-skeleton-wrap`.trim()}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="kx-skeleton-header">
        <div className="kx-skeleton-line" style={{ width: '38%', height: 18 }} />
        <div className="kx-skeleton-line" style={{ width: 110, height: 30, borderRadius: 999 }} />
      </div>

      {safeCards > 0 && (
        <div className="kx-skeleton-grid">
          {Array.from({ length: safeCards }).map((_, idx) => (
            <div key={`sk-card-${idx}`} className="kx-skeleton-block" />
          ))}
        </div>
      )}

      <div style={{ display: 'grid', gap: 10 }}>
        {Array.from({ length: safeRows }).map((_, idx) => (
          <div
            key={`sk-row-${idx}`}
            className="kx-skeleton-line"
            style={{ width: idx === safeRows - 1 ? '68%' : '100%', height: 16 }}
          />
        ))}
      </div>

      {label && <p className="kx-skeleton-caption">{label}</p>}
    </div>
  );
}
