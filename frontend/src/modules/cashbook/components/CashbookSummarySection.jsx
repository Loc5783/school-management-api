import Icon from '../../../components/Icon';
import DatePickerInput from '../../../components/ui/DatePickerInput';
import { SUMMARY_CARD_DEFINITIONS, formatVnd } from '../utils/cashbookFormatters';

/**
 * Thanh bộ lọc khoảng ngày, nút xuất Excel và 6 thẻ tổng hợp dòng tiền của Sổ quỹ.
 */
export default function CashbookSummarySection({
  filter,
  onFilterChange,
  onApplyFilter,
  onExport,
  exporting,
  error,
  notice,
  totals
}) {
  return (
    <>
      <section className="content-card cashbook-toolbar">
        <div>
          <p className="card-kicker">SỔ DÒNG TIỀN NỘI BỘ</p>
          <h2>Tra cứu giao dịch</h2>
          <p>
            Khớp số nhập tay không đồng nghĩa ngân hàng đã xác nhận. Lương tính theo ngày chi trả, không theo tháng lương.
          </p>
        </div>
        <div className="cashbook-filters">
          <label>
            Từ ngày
            <DatePickerInput
              value={filter.from}
              max={filter.to || undefined}
              onChange={(e) => onFilterChange({ ...filter, from: e.target.value })}
            />
          </label>
          <label>
            Đến ngày
            <DatePickerInput
              value={filter.to}
              min={filter.from || undefined}
              onChange={(e) => onFilterChange({ ...filter, to: e.target.value })}
            />
          </label>
          <button type="button" className="button button-primary" onClick={onApplyFilter}>
            Xem sổ
          </button>
          <button
            type="button"
            className="button button-secondary"
            onClick={onExport}
            disabled={exporting}
          >
            <Icon name="download" size={16} />
            {exporting ? 'Đang xuất...' : 'Xuất Excel'}
          </button>
        </div>
      </section>

      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="form-success" role="status">
          {notice}
        </div>
      )}

      <section className="cashbook-totals">
        {SUMMARY_CARD_DEFINITIONS.map(([label, fieldKey]) => (
          <article className="content-card" key={fieldKey}>
            <small>{label}</small>
            <strong>{formatVnd(totals[fieldKey])}</strong>
          </article>
        ))}
      </section>

      {(totals.issues > 0 || totals.unknownAmount > 0) && (
        <div className="form-error" role="alert">
          {totals.issues || 0} giao dịch cần rà chứng từ; {formatVnd(totals.unknownAmount)} chưa xác định hình thức thanh toán. Các khoản này không được tự phân vào tiền mặt/ngân hàng.
        </div>
      )}
    </>
  );
}
