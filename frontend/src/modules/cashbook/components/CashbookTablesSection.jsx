import Icon from '../../../components/Icon';
import {
  METHOD_LABELS,
  RECONCILIATION_STATUS_LABELS,
  SOURCE_LABELS,
  formatVnd,
  formatWorkDateVi
} from '../utils/cashbookFormatters';

/**
 * Bảng đối chiếu dòng tiền theo ngày và bảng danh sách giao dịch chi tiết có phân trang.
 */
export default function CashbookTablesSection({
  state,
  today,
  canSave,
  exporting,
  onExport,
  onOpenDay,
  onPageChange
}) {
  const { page, total, totalPages } = state.pagination;

  return (
    <>
      <section className="content-card student-list-card">
        <div className="card-heading">
          <div>
            <p className="card-kicker">THEO NGÀY</p>
            <h2>Đối chiếu số thực tế</h2>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Ngày</th>
                <th>Thu nội bộ</th>
                <th>Chi nội bộ</th>
                <th>Vấn đề</th>
                <th>Trạng thái</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {state.daily.map((day) => {
                const statusKey = day.reconciliation?.status || 'not_recorded';
                const totalIn = day.cashIn + day.bankIn + day.walletIn;
                const totalOut = day.cashOut + day.bankOut + day.walletOut;
                const issueLabel = day.issues
                  ? `${day.issues} chứng từ cần rà`
                  : day.unknownAmount
                    ? 'Thiếu hình thức chi'
                    : '—';

                return (
                  <tr key={day.workDate}>
                    <td>{formatWorkDateVi(day.workDate)}</td>
                    <td>{formatVnd(totalIn)}</td>
                    <td>{formatVnd(totalOut)}</td>
                    <td>{issueLabel}</td>
                    <td>
                      <span className={`cashbook-status ${statusKey}`}>
                        {RECONCILIATION_STATUS_LABELS[statusKey]}
                      </span>
                    </td>
                    <td>
                      {canSave && day.workDate <= today && (
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={() => onOpenDay(day)}
                        >
                          {day.reconciliation ? 'Xem / sửa' : 'Nhập đối chiếu'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="content-card student-list-card">
        <div className="card-heading">
          <div>
            <p className="card-kicker">CHI TIẾT</p>
            <h2>{total} giao dịch trong khoảng ngày</h2>
          </div>
          <div className="classroom-actions">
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
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Ngày</th>
                <th>Nguồn</th>
                <th>Đối tượng</th>
                <th>Thu / chi</th>
                <th>Phương thức</th>
                <th>Mã / chứng từ</th>
                <th>Kiểm tra</th>
              </tr>
            </thead>
            <tbody>
              {state.rows.map((row) => (
                <tr key={`${row.source}-${row.id}`}>
                  <td>
                    {new Date(row.paidAt).toLocaleDateString('vi-VN', {
                      timeZone: 'Asia/Ho_Chi_Minh',
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric'
                    })}
                  </td>
                  <td>{SOURCE_LABELS[row.source]}</td>
                  <td>{row.party}</td>
                  <td>
                    {row.direction === 'in' ? '+' : '−'}
                    {formatVnd(row.amount)}
                  </td>
                  <td>{METHOD_LABELS[row.method] || row.method}</td>
                  <td>{row.reference || row.documentNumber || '—'}</td>
                  <td>{row.issue || '—'}</td>
                </tr>
              ))}
              {!state.rows.length && (
                <tr>
                  <td colSpan="7" className="history-empty">
                    {state.loading ? 'Đang tải...' : 'Chưa có giao dịch trong khoảng ngày này.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="table-pagination">
          <span>
            Trang {page}/{totalPages}
          </span>
          <div>
            <button type="button" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
              ‹ Trước
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
            >
              Sau ›
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
