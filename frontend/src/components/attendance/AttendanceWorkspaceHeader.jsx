/**
 * Thanh điều hướng và bộ công cụ lọc chuyên biệt cho phân hệ Điểm danh lớp học.
 * NOTE: Tuân thủ đúng ranh giới nghiệp vụ Điểm danh — chỉ hiển thị các tác vụ thuộc
 * Điểm danh & Ra về, Đơn xin nghỉ và Báo cáo vắng/chuyên cần; không trộn lẫn Thực đơn bán trú,
 * Sổ chăm sóc hay Bàn giao QR/OTP vào màn hình điểm danh.
 */
import { Link } from 'react-router-dom';
import Icon from '../Icon';
import DatePickerInput from '../ui/DatePickerInput';

/**
 * Hiển thị thanh tab Điểm danh và thanh công cụ chọn ngày, chuyển lớp, tìm kiếm, đổi chế độ xem.
 *
 * @param {object} props
 * @param {string} props.role Vai trò người dùng hiện tại (`admin`, `principal`, `teacher`...)
 * @param {number} props.pendingLeavesCount Số đơn xin nghỉ chờ duyệt của lớp trong ngày đang xem
 * @param {string} props.attendDate Ngày điểm danh định dạng `YYYY-MM-DD`
 * @param {string} props.todayStr Ngày hiện tại theo múi giờ Việt Nam `YYYY-MM-DD`
 * @param {boolean} props.isToday Cờ đánh dấu đang xem ngày hôm nay
 * @param {(nextDate: string) => void} props.onDateChange Hàm đổi ngày điểm danh
 * @param {(dateKey: string, deltaDays: number) => string} props.shiftDateKey Hàm cộng/trừ ngày
 * @param {string} props.classroomId ID lớp học đang mở
 * @param {Array<object>} props.classOverviewList Danh sách lớp để chuyển nhanh
 * @param {(nextClassroomId: string) => void} props.onClassSwitch Hàm đổi lớp nhanh
 * @param {number} props.arrivedCount Số học sinh đi học (có mặt + đi muộn)
 * @param {number} props.totalCount Tổng sĩ số lớp
 * @param {number} props.checkedOutCount Số học sinh đã ra về
 * @param {number} props.absentCount Số học sinh nghỉ học
 * @param {number} props.unmarkedCount Số học sinh chưa điểm danh
 * @param {string} props.query Từ khóa tìm kiếm học sinh
 * @param {(nextQuery: string) => void} props.onQueryChange Hàm cập nhật từ khóa tìm kiếm
 * @param {boolean} props.saving Trạng thái đang lưu dữ liệu để khóa nút chống bấm đúp
 * @param {() => void} props.onMarkAllPresent Hàm điểm danh nhanh tất cả học sinh chưa chọn sang Đi học
 * @param {'board'|'list'} props.viewMode Chế độ hiển thị (`board` 3 cột hoặc `list` bảng)
 * @param {(mode: 'board'|'list') => void} props.onViewModeChange Hàm chuyển chế độ hiển thị
 * @returns {JSX.Element}
 */
export default function AttendanceWorkspaceHeader({
  role,
  pendingLeavesCount = 0,
  attendDate,
  todayStr,
  isToday,
  onDateChange,
  shiftDateKey,
  classroomId,
  classOverviewList = [],
  onClassSwitch,
  arrivedCount = 0,
  totalCount = 0,
  checkedOutCount = 0,
  absentCount = 0,
  unmarkedCount = 0,
  query = '',
  onQueryChange,
  saving = false,
  onMarkAllPresent,
  viewMode = 'board',
  onViewModeChange
}) {
  const canViewAttendanceSubPages = ['admin', 'principal', 'teacher'].includes(role);

  return (
    <>
      <nav className="akb-hub-nav" aria-label="Điều hướng nghiệp vụ điểm danh">
        <div className="akb-hub-pills">
          <span className="akb-hub-pill active" aria-current="page">
            <Icon name="attendance" size={16} />
            Điểm danh &amp; Ra về
          </span>

          {canViewAttendanceSubPages && (
            <Link className="akb-hub-pill" to="/attendance/leave-requests">
              <Icon name="clipboard" size={16} />
              Đơn xin nghỉ
              {pendingLeavesCount > 0 && (
                <span className="akb-hub-badge">{pendingLeavesCount}</span>
              )}
            </Link>
          )}

          {canViewAttendanceSubPages && (
            <Link className="akb-hub-pill" to="/attendance/reports">
              <Icon name="chart" size={16} />
              Báo cáo vắng
            </Link>
          )}
        </div>
      </nav>

      <div className="akb-toolbar">
        <div className="akb-toolbar-left">
          <div className="akb-date-stepper">
            <button
              type="button"
              className="akb-date-step-btn"
              title="Ngày hôm trước"
              onClick={() => onDateChange(shiftDateKey(attendDate, -1))}
            >
              ‹
            </button>
            <DatePickerInput
              className="akb-date-input is-compact-inline"
              max={todayStr}
              value={attendDate}
              aria-label="Chọn ngày điểm danh"
              onChange={(event) => onDateChange(event.target.value)}
            />
            <button
              type="button"
              className="akb-date-step-btn"
              title="Ngày kế tiếp"
              disabled={attendDate >= todayStr}
              onClick={() => onDateChange(shiftDateKey(attendDate, 1))}
            >
              ›
            </button>
          </div>

          {!isToday && (
            <button
              type="button"
              className="akb-today-chip"
              onClick={() => onDateChange(todayStr)}
            >
              Về Hôm nay
            </button>
          )}

          {classOverviewList.length > 0 && (
            <select
              aria-label="Chuyển nhanh lớp học"
              className="akb-class-select"
              value={classroomId}
              onChange={(e) => onClassSwitch(e.target.value)}
            >
              {classOverviewList.map((cls) => (
                <option key={cls.classroomId} value={cls.classroomId}>
                  {cls.name} ({cls.arrivedCount ?? 0}/{cls.totalStudents ?? 0} đi học)
                </option>
              ))}
            </select>
          )}

          <span
            className="akb-metric-chip"
            title="Tổng hợp sĩ số điểm danh của lớp trong ngày đang xem"
          >
            <Icon name="checkCircle" size={14} /> Có mặt: <b>{arrivedCount}/{totalCount}</b>
            {checkedOutCount > 0 ? ` · Đã về: ${checkedOutCount}` : ''}
            {absentCount > 0 ? ` · Nghỉ: ${absentCount}` : ''}
          </span>
        </div>

        <div className="akb-toolbar-right">
          <label className="akb-search-box">
            <Icon name="search" size={16} />
            <input
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Tìm tên bé, biệt danh, mã HS..."
            />
          </label>

          {unmarkedCount > 0 && (
            <button
              type="button"
              className="button button-emerald"
              disabled={saving}
              onClick={onMarkAllPresent}
            >
              <Icon name="check" size={16} />
              Điểm danh tất cả Đi học ({unmarkedCount})
            </button>
          )}

          <div className="akb-view-toggle" role="group" aria-label="Chế độ hiển thị">
            <button
              type="button"
              className={`akb-view-btn ${viewMode === 'board' ? 'active' : ''}`}
              onClick={() => onViewModeChange('board')}
              title="Chế độ thẻ phân nhóm trạng thái"
            >
              <Icon name="grid" size={14} />
              <span className="akb-label-desktop">Bảng 3 cột</span>
              <span className="akb-label-mobile">Theo nhóm</span>
            </button>
            <button
              type="button"
              className={`akb-view-btn ${viewMode === 'list' ? 'active' : ''}`}
              onClick={() => onViewModeChange('list')}
              title="Chế độ Bảng danh sách truyền thống"
            >
              <Icon name="menu" size={14} /> Danh sách
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
