/**
 * @fileoverview [P1-7] Hộp cảnh báo phi chặn (non-blocking) khi độ tuổi trẻ không khớp khối lớp,
 * kết cấu ăn "Cơm thường" cho trẻ < 18 tháng, hoặc lớp vượt sĩ số / thiếu giáo viên theo TT 52/2020/TT-BGDĐT.
 */
import Icon from '../Icon';

/**
 * Hiển thị danh sách cảnh báo kiểm tra độ tuổi & định mức sĩ số lớp học.
 * @param {object} props
 * @param {Array<{ code?: string, message: string }>} [props.warnings]
 * @param {string} [props.title]
 * @returns {JSX.Element|null}
 */
export default function EnrollmentStandardWarnings({
  warnings = [],
  title = 'Lưu ý kiểm tra độ tuổi, chế độ ăn & định mức lớp (TT 52/2020/TT-BGDĐT)'
}) {
  if (!Array.isArray(warnings) || warnings.length === 0) return null;

  return (
    <div
      role="status"
      style={{
        padding: '11px 14px',
        borderRadius: 12,
        background: '#FFFBEB',
        border: '1.5px solid #F59E0B',
        color: '#78350F',
        fontSize: 13.2,
        lineHeight: 1.5,
        marginTop: 8,
        marginBottom: 10
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 800, color: '#92400E', marginBottom: 4 }}>
        <Icon name="alertTriangle" size={16} />
        <span>{title}</span>
      </div>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        {warnings.map((w, idx) => (
          <li key={w.code ? `${w.code}-${idx}` : idx}>{w.message || String(w)}</li>
        ))}
      </ul>
    </div>
  );
}
