/**
 * @fileoverview Khung cảnh báo Dị ứng Thực phẩm & Bệnh lý Y tế dành cho Giáo viên đứng lớp khi chia suất ăn (`TeacherMealAllergyBanner`).
 *
 * Khắc phục triệt để [BUG-01]: Bắt buộc dùng chung một nguồn chuẩn hóa `formatStudentAllergyLabels`
 * để luôn giữ nguyên văn chất gây dị ứng Phụ huynh khai báo (ví dụ `"Hải sản (tôm, cua, mực)"`)
 * kèm nhóm chuẩn hóa, tuyệt đối không làm mất chữ `"mực"` hoặc lặp `"Sữa bò, Sữa bò"`.
 */

import { formatStudentAllergyLabels } from '../../utils/allergenFormatter';

/**
 * Hiển thị danh sách học sinh có lưu ý dị ứng / chế độ ăn riêng ngay đầu trang Thực đơn của Giáo viên.
 *
 * @param {{ alerts: Array<object> }} props
 */
export default function TeacherMealAllergyBanner({ alerts = [] }) {
  const safeAlerts = Array.isArray(alerts) ? alerts : [];
  const hasAlerts = safeAlerts.length > 0;

  return (
    <section
      style={{
        padding: '14px 18px',
        borderRadius: 14,
        border: hasAlerts ? '1.5px solid #f59e0b' : '1.5px solid #34d399',
        background: hasAlerts ? '#fffbeb' : '#ecfdf5',
        color: '#0f172a'
      }}
    >
      {hasAlerts ? (
        <>
          <strong style={{ display: 'block', fontSize: 15, color: '#92400e', marginBottom: 8 }}>
            LƯU Ý KHI CHIA SUẤT ĂN — Lớp có {safeAlerts.length} học sinh dị ứng / bệnh lý cần chú ý:
          </strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {safeAlerts.map((al) => {
              const formattedAllergens = formatStudentAllergyLabels(
                Array.isArray(al.rawAllergies) && al.rawAllergies.length > 0
                  ? al.rawAllergies
                  : al.allergies || al
              );
              const allergenText = formattedAllergens.join(', ');
              return (
                <span
                  key={al.studentId}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 9,
                    background: '#FFFDF7',
                    border: '1.5px solid #fbbf24',
                    fontSize: 14,
                    fontWeight: 700,
                    color: '#0f172a'
                  }}
                >
                  <span style={{ color: '#b91c1c' }}>{al.studentName}:</span>{' '}
                  {[
                    allergenText ? `Dị ứng: ${allergenText}` : '',
                    al.dietarySummary ? `Chế độ ăn: ${al.dietarySummary}` : '',
                    al.medicalNote ? `Lưu ý y tế: ${al.medicalNote}` : ''
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              );
            })}
          </div>
        </>
      ) : (
        <strong style={{ fontSize: 14.5, color: '#065f46' }}>
          ✓ Lớp hiện không có học sinh nào khai báo dị ứng thực phẩm hay kiêng khem đặc biệt.
        </strong>
      )}
    </section>
  );
}
