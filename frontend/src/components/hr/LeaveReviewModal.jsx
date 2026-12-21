/**
 * @fileoverview Hộp thoại xác nhận Duyệt hoặc Từ chối đơn xin nghỉ phép của nhân sự.
 */

import { createPortal } from 'react-dom';
import { LEAVE_TYPE_LABEL, formatLeaveDateVi } from './leaveUiHelpers';

const CLOSE_BTN_STYLE = {
  width: 36,
  height: 36,
  borderRadius: 10,
  border: '1px solid #D8E2D1',
  background: '#FFFFFF',
  color: '#374151',
  fontSize: 18,
  fontWeight: 700,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0
};

/**
 * Modal phê duyệt hoặc từ chối đơn xin nghỉ phép nhân sự.
 *
 * @param {Object} props
 * @param {{ item: Object, approved: boolean } | null} props.review - Thông tin đơn đang xử lý
 * @param {string} props.reviewNote - Lý do từ chối
 * @param {boolean} props.saving - Cờ khóa nút chống bấm đúp khi đang gửi API
 * @param {(val: string) => void} props.onChangeNote - Cập nhật lý do từ chối
 * @param {() => void} props.onClose - Đóng hộp thoại
 * @param {(e: import('react').FormEvent) => void} props.onSubmit - Gửi quyết định duyệt/từ chối
 */
export default function LeaveReviewModal({ review, reviewNote, saving, onChangeNote, onClose, onSubmit }) {
  if (!review) return null;

  return createPortal(
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <form
        className="content-card student-form hr-modal"
        role="dialog"
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
        onSubmit={onSubmit}
      >
        <div className="card-heading" style={{ alignItems: 'flex-start' }}>
          <div>
            <p className="card-kicker">{review.approved ? 'PHÊ DUYỆT ĐƠN NGHỈ' : 'TỪ CHỐI ĐƠN NGHỈ'}</p>
            <h2>{review.item.employeeName}</h2>
            <p>
              {formatLeaveDateVi(review.item.startDate)} – {formatLeaveDateVi(review.item.endDate)} · {review.item.totalDays} ngày (
              {LEAVE_TYPE_LABEL[review.item.leaveType] || review.item.leaveType})
            </p>
          </div>
          <button type="button" aria-label="Đóng hộp thoại" disabled={saving} onClick={onClose} style={CLOSE_BTN_STYLE}>
            ✕
          </button>
        </div>

        <p style={{ margin: '0 0 12px', color: '#4B5563', fontSize: 14 }}>
          {review.approved
            ? 'Đơn được duyệt sẽ tự động cập nhật ngay cảnh báo thiếu giáo viên đứng lớp và ca trực theo ngày.'
            : 'Vui lòng nhập rõ lý do từ chối để nhân sự nhận thông báo điều chỉnh kế hoạch công việc.'}
        </p>

        {!review.approved && (
          <label style={{ display: 'grid', gap: 6, fontWeight: 600 }}>
            Lý do từ chối *
            <textarea
              rows={3}
              minLength={5}
              maxLength={500}
              required
              placeholder="Nhập lý do từ chối (tối thiểu 5 ký tự)..."
              value={reviewNote}
              onChange={(event) => onChangeNote(event.target.value)}
              style={{ width: '100%' }}
            />
          </label>
        )}

        <div className="form-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
          <button type="button" className="button button-secondary" disabled={saving} onClick={onClose}>
            Hủy
          </button>
          <button type="submit" className="button button-primary" disabled={saving}>
            {saving ? 'Đang xử lý...' : review.approved ? 'Xác nhận duyệt' : 'Xác nhận từ chối'}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
