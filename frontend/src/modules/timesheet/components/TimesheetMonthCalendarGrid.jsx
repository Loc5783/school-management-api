/**
 * @fileoverview Lưới Lịch Công Tháng 7 Cột (Thứ Hai → Chủ Nhật) trực quan 1 màn hình (`TimesheetMonthCalendarGrid.jsx`).
 *
 * Giúp HR, Hiệu trưởng, Kế toán và từng Nhân sự nhìn trọn 30–31 ngày công trong tháng không cần cuộn dài:
 * - Màu sắc phân tách rõ: Đủ công (Xanh lá), Đi muộn / Nửa ngày / Nghỉ phép (Vàng hổ phách), Quên Check-out / Vắng (Đỏ hồng), Chủ nhật (Kem nhạt).
 * - Hỗ trợ bấm trực tiếp vào ô ngày để Sửa giờ (HR/BGH) hoặc Gửi đơn bù công (Nhân sự).
 */

import '../styles/timesheetCalendar.css';

const WEEKDAY_HEADERS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật'];

const toMondayFirstIndex = (vnDayOfWeek) => (vnDayOfWeek === 0 ? 6 : vnDayOfWeek - 1);

const resolveTileModifier = (day) => {
  if (day.isFuture || day.statusCode === 'PRE_HIRE') return 'is-future';
  if (day.statusCode === 'DONE' || day.statusCode === 'WORKING') return 'is-good';
  if (day.statusCode === 'LATE' || day.statusCode === 'HALF_DAY' || day.statusCode === 'PAID_LEAVE') {
    return 'is-warn';
  }
  if (day.statusCode === 'MISSING_CHECKOUT' || day.statusCode === 'LATE_EARLY' || day.statusCode === 'ABSENT') {
    return 'is-alert';
  }
  if (day.isSunday) return 'is-sunday';
  return 'is-idle';
};

/**
 * Hiển thị bảng lịch tháng 7 cột chuẩn Thứ Hai -> Chủ Nhật.
 */
export default function TimesheetMonthCalendarGrid({
  days = [],
  formatHHmm,
  canOverride = false,
  isPersonalView = false,
  onOverrideDay,
  onCorrectionDay
}) {
  if (!days.length) return null;

  const firstOffset = toMondayFirstIndex(days[0]?.dayOfWeek ?? 1);
  const leadingBlanks = Array.from({ length: firstOffset }, (_, idx) => `blank-start-${idx}`);

  return (
    <div className="kx-ts-cal-wrap">
      <div className="kx-ts-cal-legend">
        <span><i className="dot good" /> Đủ công đúng giờ</span>
        <span><i className="dot warn" /> Đi muộn / 0.5 công / Phép</span>
        <span><i className="dot alert" /> Thiếu giờ ra / Vắng</span>
        <span><i className="dot sun" /> Chủ nhật / Chưa tới ngày</span>
      </div>

      <div className="kx-ts-cal-scroll">
        <div className="kx-ts-cal-grid" role="grid" aria-label="Lịch chấm công theo tháng">
          {WEEKDAY_HEADERS.map((label, idx) => (
            <div
              key={label}
              className={`kx-ts-cal-weekday ${idx === 6 ? 'is-sun-head' : ''}`}
            >
              {label}
            </div>
          ))}

          {leadingBlanks.map((key) => (
            <div key={key} className="kx-ts-cal-cell is-blank" aria-hidden="true" />
          ))}

          {days.map((day) => {
            const dayNum = String(day.dateKey || '').split('-')[2] || '';
            const modifier = resolveTileModifier(day);
            const hasTime = Boolean(day.checkInTime || day.checkOutTime);
            const showEdit = canOverride && !day.isFuture;
            const showRequest = isPersonalView && day.canRequestCorrection;

            return (
              <div
                key={day.dateKey}
                className={`kx-ts-cal-cell ${modifier}`}
              >
                <div className="kx-ts-cal-cell-top">
                  <strong className="kx-ts-cal-daynum">{dayNum}</strong>
                  <div className="kx-ts-cal-top-badges">
                    {day.dailyCong > 0 ? (
                      <span className="kx-ts-cal-cong">{day.dailyCong} công</span>
                    ) : day.isSunday ? (
                      <span className="kx-ts-cal-subtag">CN</span>
                    ) : null}
                    {showEdit && (
                      <button
                        type="button"
                        className="kx-ts-cal-action"
                        onClick={() => onOverrideDay?.(day)}
                        title={`Sửa giờ ngày ${day.dayLabel}`}
                      >
                        Sửa
                      </button>
                    )}
                    {showRequest && (
                      <button
                        type="button"
                        className="kx-ts-cal-action is-amber"
                        onClick={() => onCorrectionDay?.(day)}
                      >
                        Bù công
                      </button>
                    )}
                  </div>
                </div>

                {hasTime ? (
                  <div className="kx-ts-cal-times">
                    <span>{formatHHmm(day.checkInTime)} → {formatHHmm(day.checkOutTime)}</span>
                    {day.normalHours > 0 && <small>{day.normalHours}h HC</small>}
                  </div>
                ) : (
                  <div className="kx-ts-cal-empty-time">
                    {day.isFuture || day.statusCode === 'PRE_HIRE' ? '—' : day.isSunday ? 'Nghỉ tuần' : '--:--'}
                  </div>
                )}

                <div className="kx-ts-cal-foot">
                  <span className="kx-ts-cal-status" title={day.note || day.statusLabel}>
                    {day.statusLabel}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
