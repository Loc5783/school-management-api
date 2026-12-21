/**
 * @fileoverview [P1-4] Thanh nhắc việc tự động khi tuần hiện tại hoặc tuần kế tiếp chưa có thực đơn được duyệt công bố.
 */
import { Link } from 'react-router-dom';
import Icon from '../Icon';

/**
 * Hiển thị cảnh báo / nhắc việc tiến độ lập và phê duyệt thực đơn tuần.
 *
 * @param {object} props
 * @param {Array<object>} [props.reminders] - Danh sách nhắc việc từ `scheduleReminders`
 * @param {Function} [props.onSelectWeek] - Hàm chuyển nhanh sang tuần cần lập/duyệt (trên trang Thực đơn)
 * @param {string} [props.actionLinkTo] - Đường dẫn mở trang Thực đơn (trên trang Hiệu trưởng / Bếp)
 * @returns {JSX.Element|null}
 */
export default function MenuApprovalReminderBanner({
  reminders = [],
  onSelectWeek = null,
  actionLinkTo = '/nutrition'
}) {
  if (!Array.isArray(reminders) || reminders.length === 0) return null;

  return (
    <section
      aria-label="Nhắc việc lập và phê duyệt thực đơn tuần"
      style={{ display: 'grid', gap: 8, marginBottom: 14 }}
    >
      {reminders.map((item) => {
        const isUrgent = item.severity === 'urgent';
        const bg = isUrgent ? '#FEF2F2' : '#FFFBEB';
        const border = isUrgent ? '#FCA5A5' : '#FCD34D';
        const titleColor = isUrgent ? '#991B1B' : '#92400E';
        const textColor = isUrgent ? '#7F1D1D' : '#78350F';

        return (
          <div
            key={item.key || item.weekStart}
            role="status"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              padding: '11px 15px',
              borderRadius: 12,
              background: bg,
              border: `1px solid ${border}`
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 240, flex: 1 }}>
              <span
                style={{
                  color: titleColor,
                  marginTop: 2,
                  flexShrink: 0
                }}
              >
                <Icon name="alertTriangle" size={18} />
              </span>
              <div>
                <strong style={{ display: 'block', fontSize: 13.5, color: titleColor }}>
                  {item.title}
                </strong>
                <span style={{ display: 'block', fontSize: 12.8, color: textColor, marginTop: 2 }}>
                  {item.message}
                </span>
              </div>
            </div>

            {typeof onSelectWeek === 'function' ? (
              <button
                type="button"
                className={isUrgent ? 'button button-primary' : 'button button-secondary'}
                style={{ minHeight: 34, padding: '5px 12px', fontSize: 12.5, flexShrink: 0 }}
                onClick={() => onSelectWeek(item.weekStart)}
              >
                {item.pendingApprovalClassesCount > 0
                  ? `Mở tuần ${item.rangeLabel} để duyệt`
                  : `Mở tuần ${item.rangeLabel} để lập`}
              </button>
            ) : (
              <Link
                to={`${actionLinkTo}?week=${encodeURIComponent(item.weekStart)}`}
                className={isUrgent ? 'button button-primary' : 'button button-secondary'}
                style={{ minHeight: 34, padding: '5px 12px', fontSize: 12.5, flexShrink: 0 }}
              >
                {item.pendingApprovalClassesCount > 0 ? 'Mở phê duyệt ngay →' : 'Kiểm tra thực đơn →'}
              </Link>
            )}
          </div>
        );
      })}
    </section>
  );
}
