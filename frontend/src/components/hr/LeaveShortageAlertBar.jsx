/**
 * @fileoverview Dải cảnh báo gọn khi có lớp thiếu giáo viên hoặc ca trực trống người thay trong ngày.
 */

import { formatLeaveDateVi } from './leaveUiHelpers';

const SHORTAGE_CARD_STYLE = {
  padding: '14px 18px',
  borderColor: '#FECACA',
  background: '#FFFBFB',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 14,
  flexWrap: 'wrap'
};

const PILL_RED_STYLE = {
  fontSize: 12.5,
  fontWeight: 700,
  padding: '2px 10px',
  borderRadius: 999,
  background: '#FEE2E2',
  color: '#991B1B'
};

const PILL_AMBER_STYLE = {
  fontSize: 12.5,
  fontWeight: 700,
  padding: '2px 10px',
  borderRadius: 999,
  background: '#FEF3C7',
  color: '#92400E'
};

const TAG_CLASS_STYLE = {
  fontSize: 12.5,
  fontWeight: 600,
  padding: '4px 10px',
  borderRadius: 8,
  background: '#FFFFFF',
  border: '1px solid #FCA5A5',
  color: '#7F1D1D'
};

const TAG_SHIFT_STYLE = {
  fontSize: 12.5,
  fontWeight: 600,
  padding: '4px 10px',
  borderRadius: 8,
  background: '#FFFFFF',
  border: '1px solid #FCD34D',
  color: '#78350F'
};

/**
 * Hiển thị cảnh báo gọn trên 1 khối duy nhất khi phát sinh lớp thiếu giáo viên hoặc ca trực trống.
 *
 * @param {Object} props
 * @param {string} props.date - Ngày kiểm tra (`YYYY-MM-DD`)
 * @param {Object | null} props.impact - Dữ liệu ảnh hưởng phân công từ API
 * @param {(date: string) => void} props.onOpenStaffing - Mở tab phân công người dạy thay
 */
export default function LeaveShortageAlertBar({ date, impact, onOpenStaffing }) {
  const teacherShortages = impact?.teacherShortages || [];
  const uncoveredShifts = impact?.uncoveredShifts || [];
  if (teacherShortages.length === 0 && uncoveredShifts.length === 0) return null;

  return (
    <section className="content-card" style={SHORTAGE_CARD_STYLE}>
      <div style={{ display: 'grid', gap: 6, flex: '1 1 420px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ color: '#991B1B', fontSize: 14.5 }}>
            Cần bố trí người dạy thay ngày {formatLeaveDateVi(date)}:
          </strong>
          {teacherShortages.length > 0 && (
            <span style={PILL_RED_STYLE}>
              {teacherShortages.length} lớp thiếu ({impact?.missingTeacherTotal || 0} GV)
            </span>
          )}
          {uncoveredShifts.length > 0 && (
            <span style={PILL_AMBER_STYLE}>{uncoveredShifts.length} ca trực trống</span>
          )}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {teacherShortages.map((cls) => (
            <span key={cls._id} style={TAG_CLASS_STYLE}>
              Lớp {cls.name}: thiếu {cls.missingTeachers} GV
            </span>
          ))}
          {uncoveredShifts.map((shift) => (
            <span key={shift._id} style={TAG_SHIFT_STYLE}>
              Ca {shift.name}: thiếu thay {shift.employeeName}
            </span>
          ))}
        </div>
      </div>
      <button type="button" className="button button-primary" onClick={() => onOpenStaffing(date)}>
        Mở phân công ngày này
      </button>
    </section>
  );
}
