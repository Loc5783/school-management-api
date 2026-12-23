import { createPortal } from 'react-dom';
import Icon from '../../../components/Icon';
import CurrencyInput from '../../../components/ui/CurrencyInput';
import {
  CASHFLOW_FIELD_LABELS,
  CASHFLOW_KEYS,
  formatVnd,
  formatWorkDateVi
} from '../utils/cashbookFormatters';

/**
 * Hộp thoại nhập số liệu đối chiếu thực tế từ sổ quỹ / sao kê ngân hàng và xem lịch sử các lần chỉnh sửa.
 */
export default function CashbookReconciliationModal({
  selectedDay,
  form,
  onFormChange,
  saving,
  modalError,
  onClose,
  onSubmit
}) {
  if (!selectedDay) {
    return null;
  }

  return createPortal(
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) {
          onClose();
        }
      }}
    >
      <form
        className="content-card student-form cashbook-modal"
        role="dialog"
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
        onSubmit={onSubmit}
      >
        <div className="card-heading cashbook-modal-heading">
          <div>
            <p className="card-kicker">ĐỐI CHIẾU THỦ CÔNG</p>
            <h2>Ngày {formatWorkDateVi(selectedDay.workDate)}</h2>
            <p>Nhập tổng thực tế từ sổ quỹ/sao kê. Mọi lần sửa được lưu lịch sử và cần lý do.</p>
          </div>
          <button
            type="button"
            className="button button-secondary modal-close-btn"
            aria-label="Đóng hộp thoại"
            disabled={saving}
            onClick={onClose}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        {modalError && (
          <div className="form-error" role="alert">
            {modalError}
          </div>
        )}

        <div className="student-form-grid">
          {CASHFLOW_KEYS.map((key) => (
            <label key={key}>
              {CASHFLOW_FIELD_LABELS[key]}
              <CurrencyInput
                min={0}
                required
                value={form.actual[key]}
                onChange={(e) =>
                  onFormChange({
                    ...form,
                    actual: { ...form.actual, [key]: e.target.value }
                  })
                }
              />
              <small>
                Sổ nội bộ: {formatVnd(selectedDay[key])} · Chênh lệch:{' '}
                {formatVnd(Number(form.actual[key] || 0) - selectedDay[key])}
              </small>
            </label>
          ))}

          <label className="form-wide">
            Mã sổ quỹ / sao kê / chứng từ đối chiếu
            <input
              required
              maxLength="120"
              value={form.evidenceReference}
              onChange={(e) => onFormChange({ ...form, evidenceReference: e.target.value })}
            />
          </label>

          <label className="form-wide">
            Ghi chú
            <textarea
              maxLength="1000"
              value={form.note}
              onChange={(e) => onFormChange({ ...form, note: e.target.value })}
            />
          </label>

          {selectedDay.reconciliation && (
            <label className="form-wide">
              Lý do sửa bản đối soát
              <input
                required
                minLength="5"
                maxLength="500"
                value={form.changeReason}
                onChange={(e) => onFormChange({ ...form, changeReason: e.target.value })}
              />
            </label>
          )}
        </div>

        <div className="form-actions">
          <button
            type="button"
            className="button button-secondary"
            disabled={saving}
            onClick={onClose}
          >
            Hủy
          </button>
          <button className="button button-primary" disabled={saving}>
            {saving ? 'Đang lưu...' : 'Lưu đối chiếu'}
          </button>
        </div>

        {selectedDay.reconciliation?.history?.length > 0 && (
          <div className="cashbook-history">
            <strong>Lịch sử {selectedDay.reconciliation.history.length} lần lưu</strong>
            {selectedDay.reconciliation.history
              .slice()
              .reverse()
              .map((entry) => (
                <p key={entry.revision}>
                  Lần {entry.revision} · {entry.changedByName} ·{' '}
                  {new Date(entry.changedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false })} ·{' '}
                  {entry.changeReason || 'Lập lần đầu'}
                </p>
              ))}
          </div>
        )}
      </form>
    </div>,
    document.body
  );
}
