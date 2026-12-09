import { useState } from 'react';
import AppShell from './AppShell';
import Icon from './Icon';
import { kioskCheckIn } from '../api/timekeeping';
import { automaticCheckIn } from '../api/attendance';

/**
 * Bàn điều hành Trạm Check-in Nhân sự (Mã định danh / Thẻ nhân viên) & Điểm danh Thẻ từ RFID Học sinh.
 * Thiết kế 2 cột cân đối, tương phản cao, thao tác 1 chạm rõ ràng cho bộ phận Nhân sự (HR), Quản trị và Bảo vệ trực cổng.
 */
export default function KioskAttendancePanel({ embedded = false, onStatsChange = null }) {
  const [mode, setMode] = useState('employee-code');
  const [message, setMessage] = useState(null);
  const [employeeCode, setEmployeeCode] = useState('');
  const [studentCardCode, setStudentCardCode] = useState('');
  const [attendanceAction, setAttendanceAction] = useState('check-in');
  const [submittingCode, setSubmittingCode] = useState(false);
  const [submittingCard, setSubmittingCard] = useState(false);
  const [activity, setActivity] = useState([]);

  const updateActivityList = (updater) => {
    setActivity((prev) => {
      const next = updater(prev);
      if (onStatsChange) {
        const staff = next.filter((x) => x.subjectType === 'staff').length;
        const students = next.filter((x) => x.subjectType === 'student').length;
        onStatsChange({ total: next.length, staff, students });
      }
      return next;
    });
  };

  const changeMode = (nextMode) => {
    setMode(nextMode);
    setMessage(null);
  };

  const submitEmployeeCode = async (event) => {
    event.preventDefault();
    if (!employeeCode.trim()) {
      setMessage({ type: 'error', text: 'Vui lòng nhập hoặc quét mã định danh nhân sự.' });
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
      updateActivityList((current) =>
        [
          {
            id: result.event._id,
            name: result.employee.name,
            codeLabel: `Mã NS: ${result.employee.employeeId}`,
            duplicate: isDuplicate,
            action: attendanceAction,
            subjectType: 'staff',
            subjectLabel: 'Nhân sự',
            time: result.event.occurredAt
          },
          ...current.filter((item) => item.id !== result.event._id)
        ].slice(0, 12)
      );
      if (!isDuplicate) setEmployeeCode('');
    } catch (error) {
      setMessage({
        type: 'error',
        text: error.response?.data?.message || 'Không thể ghi nhận chấm công bằng mã nhân sự.'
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
        text: response.data?.message || 'Đã ghi nhận điểm danh học sinh đến trường.'
      });
      if (att) {
        updateActivityList((current) =>
          [
            {
              id: att._id,
              name: att.studentName || 'Học sinh',
              codeLabel: att.className ? `Lớp ${att.className}` : `Mã: ${cleanCard}`,
              duplicate: isDuplicate,
              action: 'student-in',
              subjectType: 'student',
              subjectLabel: 'Học sinh',
              time: att.checkInTime || new Date().toISOString()
            },
            ...current.filter((item) => item.id !== att._id)
          ].slice(0, 12)
        );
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
    <div
      className="kiosk-station-grid"
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1.2fr) minmax(320px, 0.85fr)',
        gap: 18,
        alignItems: 'start'
      }}
    >
      {/* CỘT TRÁI: BÀN ĐIỀU HÀNH GHI NHẬN TRỰC TIẾP */}
      <section className="content-card" style={{ padding: '22px 24px', display: 'grid', gap: 18 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            paddingBottom: 14,
            borderBottom: '1px solid #EAE0C8'
          }}
        >
          <div>
            <p className="card-kicker">BÀN GHI NHẬN TRỰC TIẾP TẠI TRƯỜNG / CỔNG</p>
            <h2 style={{ margin: '4px 0 0', fontSize: 20, color: '#0F172A' }}>
              Xác thực Chấm công Nhân sự &amp; Quẹt thẻ Học sinh
            </h2>
          </div>
          <span className="scanner-online">
            <i /> Trạm sẵn sàng
          </span>
        </div>

        {/* Chuyển chế độ: Mã nhân sự vs Thẻ từ học sinh */}
        <div
          role="tablist"
          aria-label="Chọn đối tượng ghi nhận tại trạm"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 8,
            padding: 6,
            borderRadius: 14,
            background: '#F4ECD6',
            border: '1px solid #DFD3B6'
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'employee-code'}
            onClick={() => changeMode('employee-code')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              minHeight: 42,
              padding: '0 14px',
              borderRadius: 10,
              border: mode === 'employee-code' ? '1px solid #1F7337' : '1px solid transparent',
              background:
                mode === 'employee-code'
                  ? 'linear-gradient(135deg, #2D8E47 0%, #1F7337 100%)'
                  : 'transparent',
              color: mode === 'employee-code' ? '#FFFFFF' : '#1E293B',
              fontSize: 14,
              fontWeight: 800,
              cursor: 'pointer'
            }}
          >
            <Icon name="users" size={16} />
            <span>Chấm công Nhân sự (Mã / Thẻ)</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mode === 'card'}
            onClick={() => changeMode('card')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              minHeight: 42,
              padding: '0 14px',
              borderRadius: 10,
              border: mode === 'card' ? '1px solid #1F7337' : '1px solid transparent',
              background:
                mode === 'card'
                  ? 'linear-gradient(135deg, #2D8E47 0%, #1F7337 100%)'
                  : 'transparent',
              color: mode === 'card' ? '#FFFFFF' : '#1E293B',
              fontSize: 14,
              fontWeight: 800,
              cursor: 'pointer'
            }}
          >
            <Icon name="card" size={16} />
            <span>Điểm danh Học sinh (Thẻ RFID)</span>
          </button>
        </div>

        {mode === 'employee-code' ? (
          <form onSubmit={submitEmployeeCode} style={{ display: 'grid', gap: 16 }}>
            <div>
              <span
                style={{
                  display: 'block',
                  fontSize: 13.5,
                  fontWeight: 800,
                  color: '#1E293B',
                  marginBottom: 8
                }}
              >
                1. Chọn thao tác ghi nhận ca làm việc
              </span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                {[
                  {
                    value: 'check-in',
                    title: 'Vào ca làm việc',
                    desc: 'Ghi nhận giờ bắt đầu ca trong ngày',
                    icon: 'checkCircle'
                  },
                  {
                    value: 'check-out',
                    title: 'Ra ca & Chốt giờ',
                    desc: 'Ghi nhận giờ tan ca và tổng hợp công',
                    icon: 'clock'
                  }
                ].map((opt) => {
                  const selected = attendanceAction === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setAttendanceAction(opt.value)}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 10,
                        padding: '13px 15px',
                        borderRadius: 13,
                        border: selected ? '2px solid #237B3D' : '1.5px solid #DFD3B6',
                        background: selected ? '#EFFBD9' : '#FFFDF8',
                        textAlign: 'left',
                        cursor: 'pointer'
                      }}
                    >
                      <span
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 10,
                          background: selected ? '#237B3D' : '#F3EAD2',
                          color: selected ? '#FFFFFF' : '#1E293B',
                          display: 'grid',
                          placeItems: 'center',
                          flexShrink: 0
                        }}
                      >
                        <Icon name={opt.icon} size={17} />
                      </span>
                      <div>
                        <strong style={{ display: 'block', fontSize: 14.5, color: '#0F172A' }}>
                          {opt.title}
                        </strong>
                        <small style={{ display: 'block', marginTop: 2, fontSize: 12.5, color: '#334155' }}>
                          {opt.desc}
                        </small>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="station-employee-code"
                style={{
                  display: 'block',
                  fontSize: 13.5,
                  fontWeight: 800,
                  color: '#1E293B',
                  marginBottom: 8
                }}
              >
                2. Quét thẻ nhân sự hoặc nhập Mã nhân viên *
              </label>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <input
                  id="station-employee-code"
                  value={employeeCode}
                  onChange={(event) => setEmployeeCode(event.target.value.toUpperCase())}
                  placeholder="Nhập mã nhân viên (VD: NV-2026-001 hoặc 5) rồi nhấn Enter..."
                  autoComplete="off"
                  autoFocus
                  maxLength={50}
                  style={{
                    flex: '1 1 260px',
                    minHeight: 46,
                    padding: '0 15px',
                    borderRadius: 12,
                    border: '1.5px solid #94A3B8',
                    background: '#FFFFFF',
                    fontSize: 15,
                    fontWeight: 700,
                    color: '#0F172A'
                  }}
                />
                <button
                  className="button button-primary"
                  type="submit"
                  disabled={submittingCode}
                  style={{ minHeight: 46, padding: '0 22px', fontSize: 14.5 }}
                >
                  <Icon name="check" size={17} />
                  {submittingCode
                    ? 'Đang ghi nhận...'
                    : attendanceAction === 'check-out'
                      ? 'Ghi nhận Ra ca'
                      : 'Ghi nhận Vào ca'}
                </button>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 10,
                padding: '12px 14px',
                borderRadius: 12,
                background: '#F4FBE8',
                border: '1px solid #C5E4B3',
                fontSize: 13.2,
                color: '#14532D',
                lineHeight: 1.5
              }}
            >
              <Icon name="shieldCheck" size={17} />
              <span>
                <strong>Liên thông đa nguồn:</strong> Nhân sự quẹt khuôn mặt Hikvision buổi sáng hoặc chấm công trong Hồ sơ cá nhân, buổi chiều ghi nhận Ra ca tại trạm này vẫn tự động khớp đủ cặp giờ vào/ra.
              </span>
            </div>
          </form>
        ) : (
          <form onSubmit={submitStudentCard} style={{ display: 'grid', gap: 16 }}>
            <div>
              <label
                htmlFor="station-student-card"
                style={{
                  display: 'block',
                  fontSize: 13.5,
                  fontWeight: 800,
                  color: '#1E293B',
                  marginBottom: 8
                }}
              >
                Quẹt thẻ từ RFID / NFC hoặc nhập Mã định danh Học sinh *
              </label>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <input
                  id="station-student-card"
                  value={studentCardCode}
                  onChange={(event) => setStudentCardCode(event.target.value.toUpperCase())}
                  placeholder="Đưa thẻ vào đầu đọc USB RFID hoặc nhập Mã học sinh (VD: HS-2026-0001)..."
                  autoComplete="off"
                  autoFocus
                  maxLength={50}
                  style={{
                    flex: '1 1 260px',
                    minHeight: 46,
                    padding: '0 15px',
                    borderRadius: 12,
                    border: '1.5px solid #94A3B8',
                    background: '#FFFFFF',
                    fontSize: 15,
                    fontWeight: 700,
                    color: '#0F172A'
                  }}
                />
                <button
                  className="button button-primary"
                  type="submit"
                  disabled={submittingCard}
                  style={{ minHeight: 46, padding: '0 22px', fontSize: 14.5 }}
                >
                  <Icon name="check" size={17} />
                  {submittingCard ? 'Đang điểm danh...' : 'Điểm danh đến trường'}
                </button>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 10,
                padding: '12px 14px',
                borderRadius: 12,
                background: '#F4FBE8',
                border: '1px solid #C5E4B3',
                fontSize: 13.2,
                color: '#14532D',
                lineHeight: 1.5
              }}
            >
              <Icon name="shieldCheck" size={17} />
              <span>
                <strong>Đồng bộ tức thời:</strong> Ngay khi quẹt thẻ, hệ thống tự động đánh dấu học sinh có mặt trên Sổ điểm danh lớp, cộng suất ăn Bếp bán trú và thông báo cho Phụ huynh.
              </span>
            </div>
          </form>
        )}

        {message && (
          <div className={`scan-message ${message.type}`} style={{ margin: 0 }}>
            <Icon name={message.type === 'success' ? 'check' : 'alertCircle'} size={18} />
            <span>{message.text}</span>
          </div>
        )}
      </section>

      {/* CỘT PHẢI: NHẬT KÝ LƯỢT GHI NHẬN TRỰC TIẾP TRONG PHIÊN */}
      <aside className="content-card" style={{ padding: '22px 24px', display: 'grid', gap: 14 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            paddingBottom: 14,
            borderBottom: '1px solid #EAE0C8'
          }}
        >
          <div>
            <p className="card-kicker">NHẬT KÝ TẠI TRẠM</p>
            <h2 style={{ margin: '4px 0 0', fontSize: 18.5, color: '#0F172A' }}>
              Lượt ghi nhận gần nhất ({activity.length})
            </h2>
          </div>
          {activity.length > 0 && (
            <button
              type="button"
              className="button button-secondary"
              style={{ minHeight: 34, padding: '0 11px', fontSize: 12.5 }}
              onClick={() => updateActivityList(() => [])}
            >
              Làm sạch phiên
            </button>
          )}
        </div>

        {activity.length > 0 ? (
          <div style={{ display: 'grid', gap: 10, maxHeight: 420, overflowY: 'auto' }}>
            {activity.map((item) => (
              <article
                key={item.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: '11px 13px',
                  borderRadius: 12,
                  background: '#FAF3DF',
                  border: '1px solid #E2D6BA'
                }}
              >
                <span
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 11,
                    background: item.subjectType === 'student' ? '#E0F2FE' : '#EFFBD9',
                    color: item.subjectType === 'student' ? '#075985' : '#14532D',
                    fontWeight: 800,
                    fontSize: 15,
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0
                  }}
                >
                  {String(item.name || 'N').trim().charAt(0).toUpperCase()}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <strong style={{ display: 'block', fontSize: 14, color: '#0F172A' }}>{item.name}</strong>
                  <small style={{ display: 'block', marginTop: 2, fontSize: 12.8, color: '#334155' }}>
                    {item.codeLabel} ·{' '}
                    {new Date(item.time).toLocaleTimeString('vi-VN', {
                      timeZone: 'Asia/Ho_Chi_Minh',
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit'
                    })}
                  </small>
                </div>
                <span
                  style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 800,
                    whiteSpace: 'nowrap',
                    background: item.duplicate
                      ? '#FEF3C7'
                      : item.action === 'check-out'
                        ? '#E0F2FE'
                        : '#DCFCE7',
                    color: item.duplicate
                      ? '#92400E'
                      : item.action === 'check-out'
                        ? '#075985'
                        : '#166534'
                  }}
                >
                  {item.duplicate
                    ? 'Đã ghi trước đó'
                    : item.action === 'student-in'
                      ? 'Đến lớp'
                      : item.action === 'check-out'
                        ? 'Ra ca'
                        : 'Vào ca'}
                </span>
              </article>
            ))}
          </div>
        ) : (
          <div
            style={{
              padding: '32px 18px',
              borderRadius: 14,
              background: '#FAF3DF',
              border: '1px dashed #D8CCB0',
              textAlign: 'center',
              display: 'grid',
              gap: 8,
              justifyItems: 'center'
            }}
          >
            <span
              style={{
                width: 44,
                height: 44,
                borderRadius: 13,
                background: '#EFFBD9',
                color: '#1B6B32',
                display: 'grid',
                placeItems: 'center'
              }}
            >
              <Icon name="clock" size={22} />
            </span>
            <strong style={{ fontSize: 14.5, color: '#0F172A' }}>Chưa phát sinh lượt quẹt trong phiên này</strong>
            <p style={{ margin: 0, fontSize: 13.2, color: '#475569', lineHeight: 1.5, maxWidth: 280 }}>
              Nhập mã nhân sự hoặc quẹt thẻ RFID học sinh ở khung bên trái để ghi nhận thời gian thực.
            </p>
          </div>
        )}
      </aside>
    </div>
  );

  return embedded ? (
    content
  ) : (
    <AppShell
      title="Trạm Check-in & Điểm danh Thẻ từ"
      subtitle="Ghi nhận trực tiếp giờ vào/ra ca của nhân sự và điểm danh thẻ từ RFID của học sinh."
    >
      {content}
    </AppShell>
  );
}
