import { useState } from 'react';
import AppShell from './AppShell';
import Icon from './Icon';
import { kioskCheckIn } from '../api/timekeeping';
import { automaticCheckIn } from '../api/attendance';
import { getStoredUser } from '../utils/storage';

/**
 * Trạm ghi nhận chấm công nhân viên bằng mã định danh và điểm danh quẹt thẻ RFID/NFC / QR học sinh.
 */
export default function SmartAttendance({ embedded = false, defaultEmployeeCode = '' }) {
  const storedUser = getStoredUser();
  const isOperator = ['admin', 'principal', 'guard', 'hr'].includes(storedUser?.role);
  const initialStaffCode = !isOperator
    ? String(defaultEmployeeCode || storedUser?.employeeInfo?.employeeId || '').toUpperCase()
    : '';

  const [mode, setMode] = useState('employee-code');
  const [message, setMessage] = useState(null);
  const [employeeCode, setEmployeeCode] = useState(initialStaffCode);
  const [studentCardCode, setStudentCardCode] = useState('');
  const [attendanceAction, setAttendanceAction] = useState('check-in');
  const [submittingCode, setSubmittingCode] = useState(false);
  const [submittingCard, setSubmittingCard] = useState(false);
  const [activity, setActivity] = useState([]);

  const changeMode = (nextMode) => {
    setMode(nextMode);
    setMessage(null);
  };

  const submitEmployeeCode = async (event) => {
    event.preventDefault();
    if (!employeeCode.trim()) {
      setMessage({ type: 'error', text: 'Vui lòng nhập mã nhân viên.' });
      return;
    }
    setSubmittingCode(true);
    setMessage(null);
    try {
      const response = await kioskCheckIn(employeeCode.trim(), attendanceAction);
      const result = response.data.data;
      const isDuplicate = Boolean(response.data?.alreadyCheckedIn || result?.duplicate);
      setMessage({
        type: isDuplicate ? 'info' : 'success',
        text: response.data.message
      });
      setActivity((current) => [
        {
          id: result.event._id,
          name: result.employee.name,
          employeeId: result.employee.employeeId,
          duplicate: isDuplicate,
          action: attendanceAction,
          subjectLabel: 'Nhân sự',
          time: result.event.occurredAt
        },
        ...current.filter((item) => item.id !== result.event._id)
      ].slice(0, 8));
      if (!isDuplicate && isOperator) setEmployeeCode('');
    } catch (error) {
      setMessage({
        type: 'error',
        text: error.response?.data?.message || 'Không thể ghi nhận chấm công bằng mã.'
      });
    } finally {
      setSubmittingCode(false);
    }
  };

  const submitStudentCard = async (event) => {
    event.preventDefault();
    const cleanCard = studentCardCode.trim();
    if (!cleanCard) {
      setMessage({ type: 'error', text: 'Vui lòng quẹt thẻ RFID hoặc nhập mã thẻ / mã học sinh.' });
      return;
    }
    setSubmittingCard(true);
    setMessage(null);
    try {
      const response = await automaticCheckIn(cleanCard, 'card');
      const att = response.data?.data;
      const isDuplicate = Boolean(response.data?.alreadyCheckedIn);
      setMessage({
        type: isDuplicate ? 'info' : 'success',
        text: response.data?.message || 'Đã ghi nhận điểm danh học sinh.'
      });
      if (att) {
        setActivity((current) => [
          {
            id: att._id,
            name: att.studentName || 'Học sinh',
            employeeId: att.className || cleanCard,
            duplicate: isDuplicate,
            action: 'student-in',
            subjectLabel: 'Học sinh',
            time: att.checkInTime || new Date().toISOString()
          },
          ...current.filter((item) => item.id !== att._id)
        ].slice(0, 8));
      }
      setStudentCardCode('');
    } catch (error) {
      setMessage({
        type: 'error',
        text: error.response?.data?.message || 'Không tìm thấy học sinh gắn với mã thẻ / mã định danh này.'
      });
    } finally {
      setSubmittingCard(false);
    }
  };

  const content = (
    <>
      <div className="smart-layout device-layout">
        <section className="smart-scanner-card">
          <div className="scanner-heading">
            <div>
              <p className="card-kicker">TRẠM CHECK-IN</p>
              <h2>Chọn phương thức xác thực</h2>
            </div>
            <span className="scanner-online"><i />Hệ thống sẵn sàng</span>
          </div>

          <div className="method-tabs">
            <button type="button" className={mode === 'employee-code' ? 'active' : ''} onClick={() => changeMode('employee-code')}>
              <Icon name="clock" />Mã nhân viên
            </button>
            <button type="button" className={mode === 'card' ? 'active' : ''} onClick={() => changeMode('card')}>
              <Icon name="card" />Quẹt thẻ học sinh
            </button>
          </div>

          {mode === 'employee-code' && (
            <div className="kiosk-mode">
              <span className="kiosk-icon"><Icon name="clock" size={28} /></span>
              <p className="card-kicker">DÀNH CHO NHÂN VIÊN</p>
              <h3>Ghi nhận giờ vào / ra ca</h3>
              <p>Nhập mã nhân viên được cấp (hoặc mã thẻ nhân viên) để ghi nhận thời gian vào ca hoặc ra ca trực tiếp.</p>
              <form onSubmit={submitEmployeeCode} className="kiosk-code-form">
                <div className="kiosk-code-grid">
                  <div className="kiosk-field-group">
                    <label htmlFor="attendance-action">Loại ghi nhận</label>
                    <select
                      id="attendance-action"
                      value={attendanceAction}
                      onChange={(event) => setAttendanceAction(event.target.value)}
                    >
                      <option value="check-in">Vào ca làm việc</option>
                      <option value="check-out">Ra ca &amp; Chốt giờ</option>
                    </select>
                  </div>
                  <div className="kiosk-field-group">
                    <label htmlFor="employee-code">Mã nhân viên</label>
                    <input
                      id="employee-code"
                      value={employeeCode}
                      onChange={(event) => setEmployeeCode(event.target.value.toUpperCase())}
                      placeholder="VD: NV-2026-001 hoặc 1234"
                      autoComplete="off"
                      autoFocus
                      maxLength="50"
                    />
                  </div>
                </div>
                <button className="button button-primary kiosk-submit-btn" type="submit" disabled={submittingCode}>
                  <Icon name="check" size={17} />
                  {submittingCode ? 'Đang ghi nhận...' : `Xác nhận ${attendanceAction === 'check-out' ? 'ra ca' : 'vào ca'}`}
                </button>
              </form>
              <p className="scanner-hint">
                <Icon name="shield" size={16} />
                <span>Hỗ trợ liên thông: Sáng quẹt mặt Hikvision / chấm Web, chiều bấm Ra ca tại đây vẫn khớp giờ đầy đủ.</span>
              </p>
            </div>
          )}

          {mode === 'card' && (
            <div className="kiosk-mode">
              <span className="kiosk-icon"><Icon name="card" size={28} /></span>
              <p className="card-kicker">ĐẦU ĐỌC THẺ RFID / MÃ HỌC SINH</p>
              <h3>Điểm danh học sinh qua thẻ từ hoặc mã số</h3>
              <p>Đưa thẻ vào đầu đọc USB RFID/NFC (tự động gửi Enter) hoặc nhập trực tiếp Mã thẻ / Mã học sinh để điểm danh đến lớp.</p>
              <form onSubmit={submitStudentCard} className="kiosk-code-form">
                <div className="kiosk-field-group">
                  <label htmlFor="student-card-code">Mã thẻ RFID hoặc Mã học sinh</label>
                  <div className="kiosk-inline-row">
                    <input
                      id="student-card-code"
                      value={studentCardCode}
                      onChange={(event) => setStudentCardCode(event.target.value.toUpperCase())}
                      placeholder="Quẹt thẻ hoặc nhập VD: 26270001"
                      autoComplete="off"
                      autoFocus
                      maxLength="50"
                    />
                    <button className="button button-primary" type="submit" disabled={submittingCard}>
                      <Icon name="check" size={17} />
                      {submittingCard ? 'Đang điểm danh...' : 'Điểm danh đến trường'}
                    </button>
                  </div>
                </div>
              </form>
              <p className="scanner-hint">
                <Icon name="shield" size={16} />
                <span>Tự động cập nhật vào sổ điểm danh lớp, báo suất ăn bếp và gửi thông báo cho Phụ huynh.</span>
              </p>
            </div>
          )}

          {message && (
            <div className={`scan-message ${message.type}`}>
              <Icon name={message.type === 'success' ? 'check' : 'attendance'} size={17} />
              {message.text}
            </div>
          )}
        </section>

        <aside className="scan-activity content-card">
          <div className="activity-heading">
            <div>
              <p className="card-kicker">PHIÊN LÀM VIỆC NÀY</p>
              <h2>Lượt chấm công vừa ghi nhận</h2>
            </div>
            <span>{activity.length}</span>
          </div>
          {activity.length ? (
            <div className="scan-log">
              {activity.map((item) => (
                <article key={item.id}>
                  <span className="student-avatar">{item.name.charAt(0)}</span>
                  <div>
                    <strong>{item.name}</strong>
                    <small>
                      {item.employeeId} ·{' '}
                      {item.action === 'student-in'
                        ? 'Đến lớp'
                        : item.action === 'check-out'
                          ? 'Ra ca'
                          : 'Vào ca'}{' '}
                      ·{' '}
                      {new Date(item.time).toLocaleTimeString('vi-VN', {
                        timeZone: 'Asia/Ho_Chi_Minh',
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </small>
                  </div>
                  <span className={`log-status ${item.duplicate ? 'duplicate' : ''}`}>{item.duplicate ? 'Đã có' : 'Đã ghi'}</span>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <span className="empty-icon"><Icon name="attendance" /></span>
              <strong>Chưa có lượt chấm công</strong>
              <p>Nhập mã nhân viên hoặc quẹt thẻ học sinh để ghi nhận trực tiếp.</p>
            </div>
          )}
        </aside>
      </div>
      <section className="setup-note">
        <Icon name="shield" size={19} />
        <div>
          <strong>Đồng bộ thiết bị & Ghi nhận có kiểm soát</strong>
          <p>Dữ liệu từ máy chấm công chuyên dụng (ISAPI), đầu đọc thẻ RFID và Kiosk mã nhân viên được tự động đối soát minh bạch theo thời gian thực.</p>
        </div>
      </section>
    </>
  );

  return embedded ? content : (
    <AppShell title="Điểm danh tự động" subtitle="Trạm ghi nhận học sinh và chấm công nhân viên bằng thiết bị hoặc mã định danh.">
      {content}
    </AppShell>
  );
}
