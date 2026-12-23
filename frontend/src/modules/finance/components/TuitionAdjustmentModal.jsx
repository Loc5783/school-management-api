/**
 * Hộp thoại Lịch sử Điều chỉnh & Đề nghị Hoàn phí Học phí.
 * Chuẩn hóa ô nhập tiền tệ có dấu chấm hàng nghìn (1.000.000), tách bạch rõ
 * biểu mẫu điều chỉnh, bảng lịch sử biến động và quy trình duyệt / chi hoàn phí.
 */
import { createPortal } from 'react-dom';
import Icon from '../../../components/Icon';
import CurrencyInput from '../../../components/ui/CurrencyInput';
import DatePickerInput from '../../../components/ui/DatePickerInput';
import '../styles/financeModals.css';

/**
 * Hộp thoại quản lý giảm trừ, phụ thu và hoàn phí cho một phiếu thu học phí.
 *
 * @param {object} props Thuộc tính hộp thoại
 * @param {object|null} props.adjustment Bản ghi phiếu thu đang xem/điều chỉnh
 * @param {object} props.adjustmentForm Dữ liệu form điều chỉnh & chi hoàn phí
 * @param {Array} props.adjustments Danh sách lịch sử điều chỉnh của phiếu
 * @param {Array} props.refundRequests Danh sách hồ sơ đề nghị hoàn phí của phiếu
 * @param {string} props.error Thông báo lỗi nếu có
 * @param {boolean} props.adjustmentSubmitting Cờ đang xử lý giao dịch
 * @param {boolean} props.canManageInvoices Quyền lập điều chỉnh & chi trả hoàn phí (Kế toán/Admin)
 * @param {boolean} props.canReviewRefund Quyền xét duyệt hoàn phí (Hiệu trưởng/Admin)
 * @param {string} props.refundReviewNote Ghi chú xét duyệt hoàn phí
 * @param {Function} props.onRefundReviewNoteChange Cập nhật ghi chú duyệt hoàn phí
 * @param {Function} props.onChangeAdjustment Callback cập nhật `adjustmentForm`
 * @param {Function} props.onSubmitAdjustment Hàm lưu điều chỉnh / gửi đề nghị hoàn phí
 * @param {Function} props.onReviewRefund Hàm duyệt / từ chối đề nghị hoàn phí
 * @param {Function} props.onPayRefund Hàm xác nhận đã chi tiền hoàn phí
 * @param {Function} props.onClose Hàm đóng hộp thoại
 * @param {object} props.adjustmentText Bản đồ nhãn nghiệp vụ điều chỉnh
 * @param {object} props.refundStatusText Bản đồ nhãn trạng thái hoàn phí
 * @param {Function} props.getSafeStudentName Hàm lấy tên học sinh an toàn
 * @param {Function} props.money Hàm định dạng tiền tệ VNĐ
 * @param {Function} props.dateText Hàm định dạng ngày tháng tiếng Việt
 * @param {string} props.maxPaidDate Ngày tối đa cho phép chọn khi chi hoàn phí (YYYY-MM-DD)
 * @returns {JSX.Element|null} Portal hộp thoại điều chỉnh & hoàn phí
 */
export default function TuitionAdjustmentModal({
  adjustment,
  adjustmentForm,
  adjustments = [],
  refundRequests = [],
  error = '',
  adjustmentSubmitting = false,
  canManageInvoices = false,
  canReviewRefund = false,
  refundReviewNote = '',
  onRefundReviewNoteChange,
  onChangeAdjustment,
  onSubmitAdjustment,
  onReviewRefund,
  onPayRefund,
  onClose,
  adjustmentText = {},
  refundStatusText = {},
  getSafeStudentName,
  money,
  dateText,
  maxPaidDate,
}) {
  if (!adjustment) return null;

  return createPortal(
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !adjustmentSubmitting) {
          onClose();
        }
      }}
    >
      <div
        className="kx-fin-modal kx-fin-modal--wide"
        role="dialog"
        aria-modal="true"
        aria-label="Lịch sử điều chỉnh và hoàn phí"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="kx-fin-modal-header">
          <div>
            <p className="card-kicker">LỊCH SỬ ĐIỀU CHỈNH &amp; HOÀN PHÍ</p>
            <h2>
              {getSafeStudentName(adjustment)} · Kỳ {adjustment.period}
            </h2>
            <p className="kx-fin-modal-sub">
              Quy trình hoàn phí: Kế toán lập đề nghị ➔ Hiệu trưởng phê duyệt ➔ Kế toán chi trả &amp; ghi số chứng từ.
            </p>
          </div>
          <div className="kx-fin-modal-header-actions">
            <button
              type="button"
              className="button button-secondary modal-close-btn"
              aria-label="Đóng hộp thoại"
              disabled={adjustmentSubmitting}
              onClick={onClose}
            >
              <Icon name="close" size={18} />
            </button>
          </div>
        </header>

        <div className="kx-fin-modal-body">
          {error && (
            <div className="form-error" role="alert" style={{ margin: 0 }}>
              {error}
            </div>
          )}

          {canManageInvoices && (
            <form className="kx-fin-form-card" onSubmit={onSubmitAdjustment}>
              <div className="kx-fin-form-grid">
                <label className="kx-fin-field">
                  <span>Loại nghiệp vụ điều chỉnh</span>
                  <select
                    value={adjustmentForm.type}
                    onChange={(e) => onChangeAdjustment({ type: e.target.value })}
                  >
                    <option value="discount">Giảm trừ học phí</option>
                    <option value="surcharge">Thu thêm khoản phát sinh</option>
                    <option value="refund">Lập đề nghị hoàn tiền trình Hiệu trưởng</option>
                  </select>
                </label>

                <label className="kx-fin-field">
                  <span>Số tiền điều chỉnh (VNĐ) *</span>
                  <CurrencyInput
                    min={1}
                    value={adjustmentForm.amount}
                    onChange={(e) => onChangeAdjustment({ amount: e.target.value })}
                    placeholder="Ví dụ: 500.000"
                    required
                  />
                </label>

                <label className="kx-fin-field kx-fin-field--wide">
                  <span>Lý do chi tiết (tối thiểu 5 ký tự) *</span>
                  <textarea
                    value={adjustmentForm.reason}
                    onChange={(e) => onChangeAdjustment({ reason: e.target.value })}
                    minLength={5}
                    maxLength={1000}
                    placeholder="Ghi rõ căn cứ miễn giảm, phụ thu hoặc hoàn trả tiền ăn..."
                    required
                  />
                </label>
              </div>

              <div className="kx-fin-submit-bar">
                <button type="submit" className="button button-primary" disabled={adjustmentSubmitting}>
                  {adjustmentSubmitting
                    ? 'Đang lưu...'
                    : adjustmentForm.type === 'refund'
                      ? 'Gửi đề nghị trình Hiệu trưởng duyệt'
                      : 'Lưu điều chỉnh'}
                </button>
              </div>
            </form>
          )}

          <section className="kx-fin-history-section">
            <div className="kx-fin-history-head">
              <h3>Biến động điều chỉnh trên phiếu</h3>
              <span className="kx-fin-history-count">{adjustments.length} bản ghi</span>
            </div>

            {adjustments.length === 0 ? (
              <div className="kx-fin-empty-box">Phiếu thu này chưa có biến động điều chỉnh nào.</div>
            ) : (
              <div className="kx-fin-table-box">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Ngày ghi nhận</th>
                      <th>Nghiệp vụ</th>
                      <th>Số tiền</th>
                      <th>Lý do</th>
                      <th>Người thực hiện</th>
                    </tr>
                  </thead>
                  <tbody>
                    {adjustments.map((item) => (
                      <tr key={item._id}>
                        <td>{dateText(item.paidAt || item.createdAt)}</td>
                        <td>
                          <strong>{adjustmentText[item.type] || item.type}</strong>
                        </td>
                        <td>
                          <span className="finance-money">{money(item.amount)}</span>
                        </td>
                        <td>{item.reason}</td>
                        <td>{item.recordedByName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="kx-fin-history-section">
            <div className="kx-fin-history-head">
              <h3>Hồ sơ đề nghị hoàn phí &amp; Trạng thái chi trả</h3>
              <span className="kx-fin-history-count">{refundRequests.length} đề nghị</span>
            </div>

            {refundRequests.length === 0 ? (
              <div className="kx-fin-empty-box">Chưa có đề nghị hoàn phí nào cho phiếu thu này.</div>
            ) : (
              refundRequests.map((request) => (
                <div key={request._id} className="kx-fin-refund-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <strong style={{ fontSize: 15.5, color: '#13261C' }}>
                      Đề nghị hoàn: {money(request.amount)}
                    </strong>
                    <span
                      className={`finance-badge ${
                        request.status === 'paid'
                          ? 'is-paid'
                          : request.status === 'approved'
                            ? 'is-approved'
                            : request.status === 'rejected'
                              ? 'is-unpaid'
                              : 'is-partial'
                      }`}
                    >
                      {refundStatusText[request.status] || request.status}
                    </span>
                  </div>

                  <p style={{ margin: 0, color: '#1E293B', fontSize: 13.5, lineHeight: 1.5 }}>
                    <strong>Lý do:</strong> {request.reason} · <strong>Người trình:</strong>{' '}
                    {request.requestedByName} ({dateText(request.createdAt)})
                  </p>

                  {request.reviewedByName && (
                    <p style={{ margin: 0, color: '#334155', fontSize: 13 }}>
                      <strong>Người duyệt:</strong> {request.reviewedByName} · Ghi chú:{' '}
                      {request.reviewNote || 'Không ghi chú'}
                    </p>
                  )}

                  {request.status === 'pending' && canReviewRefund && (
                    <div style={{ display: 'grid', gap: 10, paddingTop: 8, borderTop: '1px dashed #E5DEC9' }}>
                      <label className="kx-fin-field">
                        <span>Ghi chú phê duyệt hoặc lý do từ chối (tối thiểu 5 ký tự nếu từ chối)</span>
                        <input
                          maxLength={500}
                          value={refundReviewNote}
                          onChange={(event) => onRefundReviewNoteChange(event.target.value)}
                        />
                      </label>
                      <div className="kx-fin-submit-bar" style={{ borderTop: 0, paddingTop: 0 }}>
                        <button
                          type="button"
                          className="button button-danger"
                          disabled={adjustmentSubmitting}
                          onClick={() => onReviewRefund(request, 'rejected')}
                        >
                          Từ chối
                        </button>
                        <button
                          type="button"
                          className="button button-approve-solid"
                          disabled={adjustmentSubmitting}
                          onClick={() => onReviewRefund(request, 'approved')}
                        >
                          Đồng ý duyệt hoàn phí
                        </button>
                      </div>
                    </div>
                  )}

                  {request.status === 'approved' && canManageInvoices && (
                    <div className="kx-fin-form-grid" style={{ paddingTop: 8, borderTop: '1px dashed #E5DEC9' }}>
                      <label className="kx-fin-field">
                        <span>Ngày chi thực tế</span>
                        <DatePickerInput
                          max={maxPaidDate}
                          value={adjustmentForm.paidDate}
                          onChange={(event) => onChangeAdjustment({ paidDate: event.target.value })}
                        />
                      </label>
                      <label className="kx-fin-field">
                        <span>Phương thức chi</span>
                        <select
                          value={adjustmentForm.method}
                          onChange={(event) =>
                            onChangeAdjustment({ method: event.target.value, transactionRef: '' })
                          }
                        >
                          <option value="bank_transfer">Chuyển khoản ngân hàng</option>
                          <option value="cash">Tiền mặt</option>
                        </select>
                      </label>
                      <label className="kx-fin-field">
                        <span>Số chứng từ chi *</span>
                        <input
                          maxLength={120}
                          placeholder="VD: PC-2026-015"
                          value={adjustmentForm.documentNumber}
                          onChange={(event) => onChangeAdjustment({ documentNumber: event.target.value })}
                        />
                      </label>
                      {adjustmentForm.method === 'bank_transfer' && (
                        <label className="kx-fin-field">
                          <span>Mã giao dịch ngân hàng *</span>
                          <input
                            maxLength={120}
                            placeholder="Mã trên sao kê ngân hàng"
                            value={adjustmentForm.transactionRef}
                            onChange={(event) => onChangeAdjustment({ transactionRef: event.target.value })}
                          />
                        </label>
                      )}
                      <div className="kx-fin-field--wide kx-fin-submit-bar" style={{ borderTop: 0, paddingTop: 0 }}>
                        <button
                          type="button"
                          className="button button-primary"
                          disabled={adjustmentSubmitting}
                          onClick={() => onPayRefund(request)}
                        >
                          Xác nhận đã chi trả cho phụ huynh
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
          </section>
        </div>
      </div>
    </div>,
    document.body
  );
}
