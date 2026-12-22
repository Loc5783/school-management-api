import { useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../Icon';

/**
 * Hộp thoại Bổ sung Điểm danh Sáng kèm Lý do bắt buộc trước khi mở khóa Trả trẻ — [P0-5].
 */
export default function SupplementaryAttendanceModal({
  studentItem,
  pickupDateLabel,
  submitting = false,
  onClose,
  onConfirmAttendanceOnly,
  onConfirmAndHandover
}) {
  const [status, setStatus] = useState('present');
  const [checkInTime, setCheckInTime] = useState('07:45');
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState('');

  if (!studentItem) return null;

  const validate = () => {
    const cleanReason = reason.trim();
    if (cleanReason.length < 6) {
      setLocalError('Vui lòng nhập lý do bổ sung điểm danh rõ ràng (tối thiểu 6 ký tự).');
      return null;
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(checkInTime)) {
      setLocalError('Giờ đến lớp phải đúng định dạng HH:mm (ví dụ 07:45).');
      return null;
    }
    setLocalError('');
    return {
      confirmed: true,
      status,
      checkInTime,
      reason: cleanReason
    };
  };

  const handleAttendanceOnly = () => {
    const data = validate();
    if (!data) return;
    onConfirmAttendanceOnly?.(data);
  };

  const handleAttendanceAndHandover = () => {
    const data = validate();
    if (!data) return;
    onConfirmAndHandover?.(data);
  };

  return createPortal(
    <div
      className="account-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sup-att-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose?.();
      }}
    >
      <div
        className="account-modal-card"
        style={{ maxWidth: 540, width: 'min(540px, 94vw)', padding: '24px 28px', boxSizing: 'border-box' }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 12,
            marginBottom: 14
          }}
        >
          <div>
            <p className="card-kicker" style={{ color: '#B45309', marginBottom: 4 }}>
              CHỐT CHẶN AN TOÀN ĐÓN TRẢ TRẺ
            </p>
            <h3 id="sup-att-modal-title" style={{ margin: 0, fontSize: 19, color: '#1E293B' }}>
              Bổ sung điểm danh cho {studentItem.fullName}
            </h3>
            <p style={{ margin: '6px 0 0', fontSize: 13.5, color: '#475569', lineHeight: 1.45 }}>
              Bé <strong>{studentItem.fullName}</strong> ({studentItem.studentCode || 'HS'}) hiện chưa có ghi nhận có mặt sáng{' '}
              {pickupDateLabel}. Hệ thống khóa trả trẻ cho đến khi bổ sung điểm danh kèm lý do xác minh.
            </p>
          </div>
          <button
            type="button"
            className="modal-close-x"
            aria-label="Đóng hộp thoại"
            disabled={submitting}
            onClick={onClose}
            style={{
              width: 34,
              height: 34,
              borderRadius: 9,
              border: '1px solid #DFD3B6',
              background: '#FFFDF9',
              cursor: 'pointer',
              fontSize: 18,
              fontWeight: 700
            }}
          >
            ×
          </button>
        </div>

        {localError && <div className="form-error" style={{ marginBottom: 12 }}>{localError}</div>}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13.5, fontWeight: 700 }}>
            Trạng thái đến lớp *
            <select
              value={status}
              disabled={submitting}
              onChange={(e) => setStatus(e.target.value)}
              style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #DFD3B6' }}
            >
              <option value="present">Có mặt đúng giờ</option>
              <option value="late">Đi muộn</option>
            </select>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13.5, fontWeight: 700 }}>
            Giờ đến thực tế *
            <input
              type="time"
              value={checkInTime}
              disabled={submitting}
              onChange={(e) => setCheckInTime(e.target.value)}
              style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #DFD3B6' }}
            />
          </label>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13.5, fontWeight: 700, marginBottom: 16 }}>
          Lý do bổ sung điểm danh (lưu nhật ký kiểm toán) *
          <textarea
            rows={3}
            disabled={submitting}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="VD: Phụ huynh đưa bé đến lúc 08:15 sau giờ cô điểm danh đầu giờ..."
            style={{ padding: '9px 11px', borderRadius: 8, border: '1px solid #DFD3B6', resize: 'vertical' }}
          />
        </label>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="button button-secondary" disabled={submitting} onClick={onClose}>
            Hủy
          </button>
          <button
            type="button"
            className="button button-soft-amber"
            disabled={submitting}
            onClick={handleAttendanceOnly}
          >
            {submitting ? 'Đang lưu...' : 'Chỉ bổ sung điểm danh'}
          </button>
          <button
            type="button"
            className="button button-emerald"
            disabled={submitting}
            onClick={handleAttendanceAndHandover}
          >
            <Icon name="check" size={15} />
            {submitting ? 'Đang xử lý...' : 'Bổ sung & Trả trẻ ngay'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
