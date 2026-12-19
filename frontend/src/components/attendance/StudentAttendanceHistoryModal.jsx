/**
 * Hộp thoại tra cứu lịch sử chuyên cần cá nhân của từng học sinh ngay trên màn hình Điểm danh lớp.
 */
import { createPortal } from 'react-dom';
import Icon from '../Icon';

const STATUS_LABELS = {
  present: 'Có mặt',
  late: 'Đi muộn',
  absent: 'Vắng không phép',
  absent_permission: 'Nghỉ có phép'
};

/**
 * Hiển thị modal lịch sử điểm danh của một học sinh với nút đóng góc phải chuẩn hệ thống.
 *
 * @param {object} props
 * @param {object|null} props.student Hồ sơ học sinh đang xem lịch sử
 * @param {Array<object>} props.historyRows Danh sách bản ghi điểm danh theo ngày
 * @param {boolean} props.loading Cờ đang tải dữ liệu lịch sử
 * @param {() => void} props.onClose Hàm đóng modal
 * @param {(iso?: string) => string} props.formatDateVN Hàm định dạng ngày theo giờ Việt Nam
 * @param {(iso?: string) => string} props.formatClockTime Hàm định dạng giờ:phút theo giờ Việt Nam
 * @returns {JSX.Element|null}
 */
export default function StudentAttendanceHistoryModal({
  student,
  historyRows = [],
  loading = false,
  onClose,
  formatDateVN,
  formatClockTime
}) {
  if (!student) return null;

  return createPortal(
    <div className="account-modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="account-modal-card"
        style={{ width: 'min(760px, 95vw)', maxHeight: '88vh', display: 'flex', flexDirection: 'column' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="account-modal-header">
          <div>
            <p className="card-kicker">LỊCH SỬ CHUYÊN CẦN CÁ NHÂN</p>
            <h2>
              {student.fullName} ({student.studentCode})
              {student.nickname ? ` • ${student.nickname}` : ''}
            </h2>
          </div>
          <button
            type="button"
            className="button button-secondary modal-close-btn"
            aria-label="Đóng lịch sử chuyên cần"
            onClick={onClose}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div style={{ overflowY: 'auto', padding: '4px 0 8px' }}>
          {loading ? (
            <div className="inline-loader">
              <span className="loading-orb" />
              Đang tải lịch sử chuyên cần...
            </div>
          ) : historyRows.length === 0 ? (
            <div className="empty-state compact">Chưa có lịch sử điểm danh cho học sinh này.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Ngày học</th>
                    <th>Trạng thái</th>
                    <th>Giờ đến</th>
                    <th>Giờ về &amp; Người đón</th>
                    <th>Ghi chú</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRows.map((item) => (
                    <tr key={item._id}>
                      <td>
                        <strong>{formatDateVN(item.attendDate)}</strong>
                      </td>
                      <td>
                        <span
                          className={`student-status ${
                            ['present', 'late'].includes(item.status) ? 'enrolled' : 'temporarily_absent'
                          }`}
                        >
                          {STATUS_LABELS[item.status] || item.status}
                        </span>
                      </td>
                      <td>{formatClockTime(item.checkInTime) || '—'}</td>
                      <td>
                        {item.checkOutTime
                          ? `${formatClockTime(item.checkOutTime)}${item.pickerName ? ` · ${item.pickerName}` : ''}`
                          : '—'}
                      </td>
                      <td>{item.note || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
