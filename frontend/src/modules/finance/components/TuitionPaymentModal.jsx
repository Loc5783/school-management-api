/**
 * Hộp thoại Ghi nhận Thu học phí dành cho Kế toán và Quản trị trường.
 * Tích hợp ô nhập tiền tệ tự động phân tách dấu chấm hàng nghìn (1.000.000),
 * nút điền nhanh 100% / 50% công nợ và bảng lịch sử các lần thu trước rõ ràng.
 */
import { createPortal } from 'react-dom';
import Icon from '../../../components/Icon';
import CurrencyInput from '../../../components/ui/CurrencyInput';
import '../styles/financeModals.css';

/**
 * Hộp thoại thu tiền học phí theo từng phiếu thu học sinh.
 *
 * @param {object} props Thuộc tính hộp thoại
 * @param {object|null} props.payment Trạng thái phiếu đang mở thu tiền (`{ invoice, amount, method, txnRef, note }`)
 * @param {Array} props.payments Danh sách các biên lai đã thu trước đó của phiếu này
 * @param {string} props.paymentError Thông báo lỗi nghiệp vụ nếu có
 * @param {boolean} props.paymentSubmitting Cờ khóa nút khi đang gửi API thu tiền
 * @param {boolean} props.exporting Cờ đang xuất file Excel lịch sử thu
 * @param {Function} props.onChangeField Callback `(field, value)` cập nhật dữ liệu form thu tiền
 * @param {Function} props.onSubmit Hàm xử lý submit form thu tiền
 * @param {Function} props.onClose Hàm đóng hộp thoại
 * @param {Function} props.onExportPayments Hàm xuất Excel lịch sử thu tiền
 * @param {Function} props.onOpenReceipt Hàm mở xem biên lai chi tiết theo `paymentId`
 * @param {Function} props.getSafeStudentName Hàm lấy tên hiển thị học sinh an toàn
 * @param {Function} props.money Hàm định dạng chuỗi tiền tệ VNĐ
 * @param {Function} props.dateText Hàm định dạng ngày thu tiếng Việt
 * @returns {JSX.Element|null} Portal hộp thoại thu học phí
 */
export default function TuitionPaymentModal({
  payment,
  payments = [],
  paymentError = '',
  paymentSubmitting = false,
  exporting = false,
  onChangeField,
  onSubmit,
  onClose,
  onExportPayments,
  onOpenReceipt,
  getSafeStudentName,
  money,
  dateText,
}) {
  if (!payment?.invoice) return null;

  const totalAmount = Number(payment.invoice.totalAmount || 0);
  const paidAmount = Number(payment.invoice.paidAmount || 0);
  const remainingAmount = Math.max(0, totalAmount - paidAmount);
  const halfRemaining = Math.max(1, Math.round(remainingAmount / 2));

  return createPortal(
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !paymentSubmitting) {
          onClose();
        }
      }}
    >
      <div
        className="kx-fin-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Ghi nhận thu học phí"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="kx-fin-modal-header">
          <div>
            <p className="card-kicker">GHI NHẬN THU HỌC PHÍ</p>
            <h2>
              {getSafeStudentName(payment.invoice)} · Kỳ {payment.invoice.period}
            </h2>
            <p className="kx-fin-modal-sub">
              Nhập số tiền thực thu theo biên lai hoặc sao kê ngân hàng để hệ thống tự động trừ công nợ.
            </p>
          </div>
          <div className="kx-fin-modal-header-actions">
            <button
              type="button"
              className="button button-secondary"
              onClick={onExportPayments}
              disabled={exporting}
            >
              <Icon name="download" size={16} />
              {exporting ? 'Đang xuất...' : 'Xuất Excel'}
            </button>
            <button
              type="button"
              className="button button-secondary modal-close-btn"
              aria-label="Đóng hộp thoại"
              onClick={onClose}
              disabled={paymentSubmitting}
            >
              <Icon name="close" size={18} />
            </button>
          </div>
        </header>

        <div className="kx-fin-modal-body">
          <div className="kx-fin-balance-strip">
            <div className="kx-fin-balance-item">
              <small>Tổng phải thu kỳ này</small>
              <strong>{money(totalAmount)}</strong>
            </div>
            <div className="kx-fin-balance-item">
              <small>Đã thu trước đó</small>
              <strong>{money(paidAmount)}</strong>
            </div>
            <div className="kx-fin-balance-item is-highlight">
              <small>Số tiền còn phải thu</small>
              <strong>{money(remainingAmount)}</strong>
            </div>
          </div>

          {paymentError && (
            <div className="form-error" role="alert" style={{ margin: 0 }}>
              {paymentError}
            </div>
          )}

          <form className="kx-fin-form-card" onSubmit={onSubmit}>
            <div className="kx-fin-form-grid">
              <label className="kx-fin-field">
                <span>Số tiền thu lần này (VNĐ) *</span>
                <CurrencyInput
                  min={1}
                  max={remainingAmount || undefined}
                  value={payment.amount}
                  onChange={(e) => onChangeField('amount', e.target.value)}
                  placeholder="Ví dụ: 4.300.000"
                  required
                />
                {remainingAmount > 0 && (
                  <div className="kx-fin-quick-chips">
                    <button
                      type="button"
                      className="kx-fin-chip"
                      onClick={() => onChangeField('amount', String(remainingAmount))}
                    >
                      Thu đủ 100% ({money(remainingAmount)})
                    </button>
                    {remainingAmount >= 200000 && (
                      <button
                        type="button"
                        className="kx-fin-chip"
                        onClick={() => onChangeField('amount', String(halfRemaining))}
                      >
                        Thu 50% ({money(halfRemaining)})
                      </button>
                    )}
                  </div>
                )}
              </label>

              <label className="kx-fin-field">
                <span>Phương thức thanh toán</span>
                <select
                  value={payment.method}
                  onChange={(e) => onChangeField('method', e.target.value)}
                >
                  <option value="cash">Tiền mặt</option>
                  <option value="bank_transfer">Chuyển khoản ngân hàng</option>
                  <option value="ewallet">Ví điện tử</option>
                </select>
              </label>

              {payment.method !== 'cash' && (
                <label className="kx-fin-field kx-fin-field--wide">
                  <span>Mã giao dịch để đối soát sao kê *</span>
                  <input
                    value={payment.txnRef}
                    onChange={(e) => onChangeField('txnRef', e.target.value)}
                    placeholder="Nhập mã giao dịch trên sao kê ngân hàng / ví điện tử"
                    maxLength={120}
                    required
                  />
                </label>
              )}

              <label className="kx-fin-field kx-fin-field--wide">
                <span>Ghi chú thu tiền</span>
                <input
                  value={payment.note}
                  onChange={(e) => onChangeField('note', e.target.value)}
                  placeholder="Ví dụ: Phụ huynh nộp học phí tại phòng Kế toán"
                />
              </label>
            </div>

            <div className="kx-fin-submit-bar">
              <button
                type="button"
                className="button button-secondary"
                onClick={onClose}
                disabled={paymentSubmitting}
              >
                Hủy
              </button>
              <button type="submit" className="button button-primary" disabled={paymentSubmitting}>
                {paymentSubmitting ? 'Đang ghi nhận...' : 'Xác nhận thu tiền'}
              </button>
            </div>
          </form>

          <section className="kx-fin-history-section">
            <div className="kx-fin-history-head">
              <h3>Lịch sử các lần thu trước của phiếu này</h3>
              <span className="kx-fin-history-count">{payments.length} biên lai</span>
            </div>

            {payments.length === 0 ? (
              <div className="kx-fin-empty-box">
                Chưa có lần thu tiền nào trước đó cho phiếu học phí này.
              </div>
            ) : (
              <div className="kx-fin-table-box">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Số biên lai</th>
                      <th>Ngày thu</th>
                      <th>Số tiền</th>
                      <th>Đối soát</th>
                      <th>Biên lai</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.map((item) => (
                      <tr key={item._id}>
                        <td>
                          <strong>
                            {item.receiptNumber || `PT-${String(item._id || '').slice(-6).toUpperCase()}`}
                          </strong>
                        </td>
                        <td>{dateText(item.paidAt)}</td>
                        <td>
                          <span className="finance-money paid">{money(item.amount)}</span>
                        </td>
                        <td>{item.txnRef || (item.method === 'cash' ? 'Tiền mặt' : 'Chưa có mã')}</td>
                        <td>
                          <button
                            type="button"
                            className="button button-secondary"
                            style={{ minHeight: 34, padding: '0 11px', fontSize: 12 }}
                            onClick={() => onOpenReceipt(item._id)}
                          >
                            Xem biên lai
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>,
    document.body
  );
}
