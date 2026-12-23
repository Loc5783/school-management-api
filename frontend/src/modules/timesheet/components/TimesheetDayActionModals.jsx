/**
 * @fileoverview Hộp thoại Hiệu chỉnh giờ công (HR/BGH) & Gửi đơn bổ sung công cá nhân (`TimesheetDayActionModals.jsx`).
 */
import { createPortal } from 'react-dom';
import Icon from '../../../components/Icon';

const SHIFT_PRESETS = [
  { label: 'Cả ngày (07:30 – 17:00)', checkIn: '07:30', checkOut: '17:00' },
  { label: 'Ca sáng (07:30 – 12:00)', checkIn: '07:30', checkOut: '12:00' },
  { label: 'Ca chiều (13:00 – 17:00)', checkIn: '13:00', checkOut: '17:00' }
];

export function OverrideDayModal({
  editingDay,
  employeeRow,
  editForm,
  setEditForm,
  modalErr,
  submitting,
  onClose,
  onSubmit
}) {
  if (!editingDay) return null;
  return createPortal(
    <div className="modal-backdrop" role="presentation">
      <section className="kx-ts-modal-card" role="dialog" aria-modal="true" style={{ position: 'relative' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <h3 style={{ margin: '0 0 4px', color: '#13261C' }}>
              Hiệu chỉnh giờ công ngày {editingDay.dayLabel}
            </h3>
            <p style={{ margin: '0 0 12px', fontSize: 13, color: '#3B4E44' }}>
              Nhân sự: <strong>{employeeRow?.fullName}</strong> ({employeeRow?.employeeCode})
            </p>
          </div>
          <button type="button" className="button button-secondary modal-close-btn" aria-label="Đóng hộp thoại" disabled={submitting} onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="kx-ts-preset-chips">
          {SHIFT_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              className="kx-ts-preset-chip"
              onClick={() => setEditForm((f) => ({ ...f, checkInTime: p.checkIn, checkOutTime: p.checkOut }))}
            >
              {p.label}
            </button>
          ))}
        </div>
        {modalErr && <div className="form-error" style={{ marginBottom: 10 }}>{modalErr}</div>}
        <form onSubmit={onSubmit} style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 700 }}>
              Giờ vào ca *
              <input
                type="time"
                required
                value={editForm.checkInTime}
                onChange={(e) => setEditForm({ ...editForm, checkInTime: e.target.value })}
              />
            </label>
            <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 700 }}>
              Giờ ra ca
              <input
                type="time"
                value={editForm.checkOutTime}
                onChange={(e) => setEditForm({ ...editForm, checkOutTime: e.target.value })}
              />
            </label>
          </div>
          <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 700 }}>
            Lý do hiệu chỉnh (tối thiểu 5 ký tự) *
            <textarea
              rows="2"
              required
              minLength={5}
              placeholder="VD: Máy chấm công mất điện đầu giờ sáng, xác nhận theo sổ trực cổng"
              value={editForm.reason}
              onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })}
            />
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="button button-secondary" onClick={onClose} disabled={submitting}>
              Hủy
            </button>
            <button type="submit" className="button button-primary" disabled={submitting}>
              {submitting ? 'Đang lưu...' : 'Lưu giờ công'}
            </button>
          </div>
        </form>
      </section>
    </div>,
    document.body
  );
}

export function CorrectionRequestModal({
  correctionDay,
  corrForm,
  setCorrForm,
  modalErr,
  submitting,
  onClose,
  onSubmit
}) {
  if (!correctionDay) return null;
  return createPortal(
    <div className="modal-backdrop" role="presentation">
      <section className="kx-ts-modal-card" role="dialog" aria-modal="true" style={{ position: 'relative' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <h3 style={{ margin: '0 0 4px', color: '#13261C' }}>
              Gửi đơn bổ sung công ngày {correctionDay.dayLabel}
            </h3>
            <p style={{ margin: '0 0 12px', fontSize: 13, color: '#3B4E44' }}>
              Đơn sẽ gửi tới bộ phận Nhân sự (HR) / Ban Giám hiệu phê duyệt để tự động cộng công.
            </p>
          </div>
          <button type="button" className="button button-secondary modal-close-btn" aria-label="Đóng hộp thoại" disabled={submitting} onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </div>
        {modalErr && <div className="form-error" style={{ marginBottom: 10 }}>{modalErr}</div>}
        <form onSubmit={onSubmit} style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 10 }}>
            <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 700 }}>
              Loại bổ sung *
              <select
                value={corrForm.adjustmentType}
                onChange={(e) => setCorrForm({ ...corrForm, adjustmentType: e.target.value })}
              >
                <option value="MISSING_CHECK_IN">Quên chấm Giờ vào ca</option>
                <option value="MISSING_CHECK_OUT">Quên chấm Giờ ra ca</option>
              </select>
            </label>
            <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 700 }}>
              Giờ đề nghị *
              <input
                type="time"
                required
                value={corrForm.requestedTime}
                onChange={(e) => setCorrForm({ ...corrForm, requestedTime: e.target.value })}
              />
            </label>
          </div>
          <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 700 }}>
            Lý do giải trình *
            <textarea
              rows="2"
              required
              placeholder="VD: Đón trẻ sớm tại cổng phụ nên quên quẹt khuôn mặt lúc ra về"
              value={corrForm.reason}
              onChange={(e) => setCorrForm({ ...corrForm, reason: e.target.value })}
            />
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="button button-secondary" onClick={onClose} disabled={submitting}>
              Hủy
            </button>
            <button type="submit" className="button button-primary" disabled={submitting}>
              {submitting ? 'Đang gửi...' : 'Gửi duyệt bổ sung'}
            </button>
          </div>
        </form>
      </section>
    </div>,
    document.body
  );
}
