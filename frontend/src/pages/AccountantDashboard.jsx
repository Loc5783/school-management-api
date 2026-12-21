import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../components/AppShell';
import UninvoicedStudentsBanner from '../components/finance/UninvoicedStudentsBanner';
import {
  closeAccountingPeriod,
  getAccountingPeriod,
  getAccountingProcurementOverview,
  getDebtReport,
  getFinanceReport,
  getOperatingExpenses,
  getPurchaseExpenses,
  reopenAccountingPeriod
} from '../api/finance';
import { getPayroll } from '../api/hr';
import { confirmAction } from '../utils/confirmDialog';
import { formatVietnamDate, formatVietnamPeriod } from '../utils/dateHelpers';
import { getStoredUser } from '../utils/storage';
import { isTenantModuleEnabled } from '../utils/tenantModules';
import './AccountantDashboard.css';

const currentMonth = () => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit'
  }).formatToParts(new Date());
  const year = parts.find((item) => item.type === 'year').value;
  const month = parts.find((item) => item.type === 'month').value;
  return `${year}-${month}`;
};
const shiftMonthStr = (ymStr, delta) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(ymStr || ''))) return currentMonth();
  const [yyyy, mm] = String(ymStr).split('-').map(Number);
  const next = new Date(yyyy, mm - 1 + delta, 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
};
const asPeriod = (month) => `${month.slice(5, 7)}-${month.slice(0, 4)}`;
const money = (amount) => `${new Intl.NumberFormat('vi-VN').format(Number(amount) || 0)} đ`;
const errorText = (error) => error?.response?.data?.message || (error?.response ? 'Không tải được số liệu.' : 'Không kết nối được máy chủ.');

export default function AccountantDashboard() {
  const role = getStoredUser()?.role || '';
  const canClosePeriod = ['admin', 'principal', 'accountant'].includes(role);
  const canReopenPeriod = ['admin', 'principal'].includes(role);
  const hasHr = isTenantModuleEnabled('hr');
  const hasProcurement = isTenantModuleEnabled('procurement');
  const [month, setMonth] = useState(currentMonth);
  const [reloadKey, setReloadKey] = useState(0);
  const [periodReason, setPeriodReason] = useState('');
  const [periodSubmitting, setPeriodSubmitting] = useState(false);
  const [periodNotice, setPeriodNotice] = useState({ type: '', text: '' });
  const [state, setState] = useState({
    loading: true,
    finance: null,
    debts: null,
    payroll: null,
    procurement: null,
    expenses: null,
    operating: null,
    periodState: null,
    errors: {}
  });
  const load = useCallback(async () => {
    setState((old) => ({ ...old, loading: true, errors: {} }));
    const period = asPeriod(month);
    const [year, monthNumber] = month.split('-').map(Number);
    const [finance, debts, payroll, procurement, expenses, operating, periodRes] = await Promise.allSettled([
      getFinanceReport(period),
      getDebtReport({ period }),
      hasHr ? getPayroll({ month: monthNumber, year }) : Promise.resolve({ data: { data: { payrolls: [] } } }),
      hasProcurement ? getAccountingProcurementOverview(period) : Promise.resolve({ data: { data: { requests: [], orders: [] } } }),
      getPurchaseExpenses(period),
      getOperatingExpenses(month),
      getAccountingPeriod(month)
    ]);
    setState({
      loading: false,
      finance: finance.status === 'fulfilled' ? finance.value.data.data : null,
      debts: debts.status === 'fulfilled' ? debts.value.data : null,
      payroll: payroll.status === 'fulfilled' ? payroll.value.data.data : null,
      procurement: procurement.status === 'fulfilled' ? procurement.value.data.data : null,
      expenses: expenses.status === 'fulfilled' ? expenses.value.data.summary : null,
      operating: operating.status === 'fulfilled' ? operating.value.data.summary : null,
      periodState: periodRes.status === 'fulfilled' ? periodRes.value.data.data : { month, status: 'open', history: [] },
      errors: {
        ...(finance.status === 'rejected' && { finance: errorText(finance.reason) }),
        ...(debts.status === 'rejected' && { debts: errorText(debts.reason) }),
        ...(payroll.status === 'rejected' && { payroll: errorText(payroll.reason) }),
        ...(procurement.status === 'rejected' && { procurement: errorText(procurement.reason) }),
        ...(expenses.status === 'rejected' && { expenses: errorText(expenses.reason) }),
        ...(operating.status === 'rejected' && { operating: errorText(operating.reason) })
      }
    });
  }, [month, hasHr, hasProcurement]);

  useEffect(() => {
    const timer = window.setTimeout(load, 0);
    return () => window.clearTimeout(timer);
  }, [load, reloadKey]);

  const handleTogglePeriod = async () => {
    if (periodSubmitting) return;
    const trimmed = periodReason.trim();
    if (trimmed.length < 10) {
      setPeriodNotice({ type: 'error', text: 'Vui lòng nhập căn cứ / lý do tối thiểu 10 ký tự.' });
      return;
    }
    const isClosed = state.periodState?.status === 'closed';
    const monthLabel = `${month.slice(5, 7)}/${month.slice(0, 4)}`;
    const ok = await confirmAction(
      isClosed
        ? `Xác nhận MỞ LẠI kỳ kế toán tháng ${monthLabel}? Thao tác sẽ được ghi vào nhật ký kiểm toán.`
        : `Xác nhận KHÓA SỔ kỳ kế toán tháng ${monthLabel}? Sau khi khóa, chỉ Hiệu trưởng hoặc Quản trị trường mới có thể mở lại.`
    );
    if (!ok) return;
    setPeriodSubmitting(true);
    setPeriodNotice({ type: '', text: '' });
    try {
      const res = isClosed
        ? await reopenAccountingPeriod(month, trimmed)
        : await closeAccountingPeriod(month, trimmed);
      setPeriodReason('');
      setPeriodNotice({ type: 'success', text: res.data?.message || (isClosed ? 'Đã mở lại kỳ kế toán.' : 'Đã khóa sổ kỳ kế toán.') });
      await load();
    } catch (err) {
      setPeriodNotice({ type: 'error', text: err.response?.data?.message || 'Không thể cập nhật trạng thái kỳ kế toán.' });
    } finally {
      setPeriodSubmitting(false);
    }
  };

  const payrolls = state.payroll?.payrolls || [];
  const draftCount = payrolls.filter((item) => item.status === 'draft').length;
  const reviewedCount = payrolls.filter((item) => item.status === 'reviewed').length;
  const awaitingPayment = payrolls.filter((item) => item.status === 'confirmed');
  const payableAmount = awaitingPayment.reduce((sum, item) => sum + (Number(item.netSalary) || 0), 0);
  const paidPayrolls = payrolls.filter((item) => item.status === 'paid');
  const paidPayrollAmount = paidPayrolls.reduce((sum, item) => sum + (Number(item.netSalary) || 0), 0);
  const period = asPeriod(month);
  const monthLabel = `${month.slice(5, 7)}/${month.slice(0, 4)}`;
  const isPeriodClosed = state.periodState?.status === 'closed';
  const isFutureMonth = month > currentMonth();
  const latestHistory = state.periodState?.history?.length
    ? state.periodState.history[state.periodState.history.length - 1]
    : null;

  const [selectedYearNum, selectedMonthNum] = month.split('-').map(Number);
  const yearOptions = Array.from({ length: 7 }, (_, idx) => new Date().getFullYear() - 3 + idx);

  return <AppShell title="Tổng quan kế toán" subtitle="Thu học phí, công nợ, chi vận hành và khóa sổ kỳ kế toán">
    <div className="accounting-dashboard">
      <section className="content-card accounting-toolbar">
        <div>
          <p className="card-kicker">SỔ KẾ TOÁN</p>
          <h2>Kỳ tháng {monthLabel}</h2>
        </div>
        <div className="accounting-toolbar-actions">
          <div className="accounting-period-picker" role="group" aria-label="Chọn kỳ kế toán">
            <button
              type="button"
              className="button button-secondary accounting-step-btn"
              onClick={() => {
                setMonth(shiftMonthStr(month, -1));
                setPeriodNotice({ type: '', text: '' });
              }}
            >
              ‹ Tháng trước
            </button>
            <select
              aria-label="Chọn tháng kế toán"
              value={selectedMonthNum}
              onChange={(event) => {
                const nextMm = String(event.target.value).padStart(2, '0');
                setMonth(`${selectedYearNum}-${nextMm}`);
                setPeriodNotice({ type: '', text: '' });
              }}
            >
              {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                <option key={m} value={m}>Tháng {m}</option>
              ))}
            </select>
            <select
              aria-label="Chọn năm kế toán"
              value={selectedYearNum}
              onChange={(event) => {
                const nextMm = String(selectedMonthNum).padStart(2, '0');
                setMonth(`${event.target.value}-${nextMm}`);
                setPeriodNotice({ type: '', text: '' });
              }}
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>Năm {y}</option>
              ))}
            </select>
            <button
              type="button"
              className="button button-secondary accounting-step-btn"
              onClick={() => {
                setMonth(shiftMonthStr(month, 1));
                setPeriodNotice({ type: '', text: '' });
              }}
            >
              Tháng sau ›
            </button>
          </div>
          <button type="button" className="button button-secondary" disabled={state.loading} onClick={() => setReloadKey((value) => value + 1)}>Làm mới</button>
        </div>
      </section>

      {state.loading && <section className="content-card accounting-loading">Đang tổng hợp số liệu kỳ {formatVietnamPeriod(period)}...</section>}
      {!state.loading && <>
        <section
          className={`content-card accounting-period-card ${isPeriodClosed ? 'is-closed' : 'is-open'}`}
        >
          <div style={{ flex: '1 1 280px' }}>
            <p className="card-kicker">TRẠNG THÁI & KHÓA KỲ KẾ TOÁN</p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
              <h2 style={{ margin: 0 }}>Tháng {monthLabel}</h2>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  padding: '4px 12px',
                  borderRadius: 999,
                  fontSize: 12.5,
                  fontWeight: 700,
                  background: isPeriodClosed ? '#FEF3C7' : '#DCFCE7',
                  color: isPeriodClosed ? '#92400E' : '#166534',
                  border: `1px solid ${isPeriodClosed ? '#F59E0B' : '#86EFAC'}`
                }}
              >
                {isPeriodClosed ? 'Đã khóa sổ' : 'Đang mở sổ'}
              </span>
            </div>
            {latestHistory ? (
              <small style={{ display: 'block', marginTop: 6, color: '#475569' }}>
                {latestHistory.action === 'closed' ? 'Khóa sổ bởi' : 'Mở lại bởi'} <strong>{latestHistory.actorName}</strong> ({new Date(latestHistory.at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false })}) · {latestHistory.reason}
              </small>
            ) : (
              <small style={{ display: 'block', marginTop: 6, color: '#475569' }}>
                {isFutureMonth
                  ? 'Tháng tương lai — chỉ khóa sổ cho tháng hiện tại hoặc các tháng đã qua.'
                  : 'Chốt sổ khi đã rà soát xong đối soát quỹ và hoàn tất chi lương trong kỳ.'}
              </small>
            )}
          </div>

          {((!isPeriodClosed && canClosePeriod && !isFutureMonth) || (isPeriodClosed && canReopenPeriod)) ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, flex: '1 1 360px', justifyContent: 'flex-end' }}>
              <input
                type="text"
                maxLength={500}
                value={periodReason}
                onChange={(e) => setPeriodReason(e.target.value)}
                placeholder={isPeriodClosed ? 'Nhập lý do mở lại kỳ (tối thiểu 10 ký tự)...' : 'Nhập căn cứ khóa kỳ kế toán (tối thiểu 10 ký tự)...'}
                aria-label="Căn cứ khóa hoặc mở lại kỳ kế toán"
                style={{
                  flex: '1 1 240px',
                  minHeight: 40,
                  padding: '0 12px',
                  borderRadius: 10,
                  border: '1.5px solid #CBD5E1',
                  fontSize: 13.5
                }}
              />
              <button
                type="button"
                className={`button ${isPeriodClosed ? 'button-secondary' : 'button-primary'}`}
                disabled={periodSubmitting}
                onClick={handleTogglePeriod}
              >
                {periodSubmitting ? 'Đang xử lý...' : isPeriodClosed ? 'Mở lại kỳ' : 'Khóa kỳ kế toán'}
              </button>
            </div>
          ) : isPeriodClosed && !canReopenPeriod ? (
            <small style={{ color: '#92400E', fontWeight: 600 }}>
              Kỳ kế toán đã khóa sổ. Cần Hiệu trưởng hoặc Quản trị trường mở lại nếu phát sinh điều chỉnh.
            </small>
          ) : null}

          {periodNotice.text && (
            <div
              className={periodNotice.type === 'error' ? 'form-error' : 'form-success'}
              role={periodNotice.type === 'error' ? 'alert' : 'status'}
              style={{ width: '100%', margin: 0 }}
            >
              {periodNotice.text}
            </div>
          )}
        </section>

        <UninvoicedStudentsBanner coverage={state.finance?.coverage} period={period} />

        <div className="accounting-metrics">
          <article className="content-card"><small>PHẢI THU HỌC PHÍ</small><strong>{state.finance ? money(state.finance.totalAmount) : '—'}</strong><span>{state.finance?.totalInvoices ?? '—'} phiếu học phí</span><Link to={`/finance?tab=report&period=${period}`}>Xem báo cáo →</Link></article>
          <article className="content-card"><small>ĐÃ GHI NHẬN THU</small><strong>{state.finance ? money(state.finance.totalPaid) : '—'}</strong><span>Đã thu trong kỳ {formatVietnamPeriod(period)}</span><Link to={`/finance?tab=invoices&period=${period}`}>Xem phiếu học phí →</Link></article>
          <article className="content-card"><small>CÒN PHẢI THU</small><strong>{state.finance ? money(state.finance.totalRemaining) : '—'}</strong><span>Công nợ học phí kỳ {formatVietnamPeriod(period)}</span><Link to={`/finance?tab=debts&period=${period}`}>Xem công nợ →</Link></article>
          <article className="content-card accounting-metric-warning"><small>NỢ QUÁ HẠN</small><strong>{state.debts ? money(state.debts.summary?.overdueDebt) : '—'}</strong><span>{state.debts?.summary?.invoices ?? '—'} phiếu còn nợ</span><Link to={`/finance?tab=debts&period=${period}`}>Xem danh sách →</Link></article>
        </div>
        <div className="accounting-quick-links">
          <Link className="button button-primary" to={`/finance?tab=create&period=${period}`}>＋ Tạo kỳ thu tiền {formatVietnamPeriod(period)}</Link>
          <Link className="button button-secondary" to="/accounting/cashbook">Mở sổ đối soát thu – chi →</Link>
          <Link className="button button-secondary" to="/accounting/report">Xem báo cáo kế toán →</Link>
        </div>
        {(state.errors.finance || state.errors.debts) && <p className="accounting-error" role="alert">{state.errors.finance && `Báo cáo thu: ${state.errors.finance}. `}{state.errors.debts && `Công nợ: ${state.errors.debts}.`}</p>}
        <section className="content-card accounting-section">
          <div className="accounting-section-heading"><div><p className="card-kicker">THU HỌC PHÍ</p><h2>Đối chiếu theo lớp</h2></div><Link className="button button-primary" to={`/finance?period=${period}`}>Mở sổ học phí kỳ {formatVietnamPeriod(period)}</Link></div>
          {state.finance?.byClass?.length ? <div className="accounting-table-wrap"><table><thead><tr><th>Lớp</th><th>Phiếu học phí</th><th>Phải thu</th><th>Đã thu</th><th>Còn lại</th></tr></thead><tbody>{state.finance.byClass.map((item) => <tr key={item._id}><td>{item.className}</td><td>{item.totalStudents}</td><td>{money(item.totalAmount)}</td><td>{money(item.paidAmount)}</td><td>{money(item.totalAmount - item.paidAmount)}</td></tr>)}</tbody></table></div> : <p className="accounting-empty">{state.errors.finance ? 'Chưa tải được báo cáo thu.' : 'Chưa có phiếu học phí trong kỳ này.'}</p>}
        </section>
        {hasProcurement && (
          <section className="content-card accounting-section">
            <div className="accounting-section-heading"><div><p className="card-kicker">ĐỀ XUẤT & ĐẶT HÀNG</p><h2>Khoản dự kiến cần theo dõi</h2></div><Link className="button button-secondary" to="/accounting/expenses">Mở sổ chi mua sắm</Link></div>
            {state.errors.procurement ? <p className="accounting-error" role="alert">{state.errors.procurement}</p> : <><div className="accounting-procurement-summary"><div><small>Đề xuất đang chờ duyệt</small><strong>{state.procurement?.requests?.length || 0}</strong><span>Ước tính {money(state.procurement?.pendingEstimate)}</span></div><div><small>Đơn đã đặt, chờ giao</small><strong>{state.procurement?.orders?.length || 0}</strong><span>Giá trị đặt {money(state.procurement?.orderedCommitment)}</span></div></div><div className="accounting-table-wrap"><table><thead><tr><th>Nguồn</th><th>Người đề xuất / Nhà cung cấp</th><th>Trạng thái</th><th>Giá trị dự kiến</th></tr></thead><tbody>{state.procurement?.requests?.map((item) => <tr key={item._id}><td>Đề xuất · {formatVietnamDate(item.createdAt)}</td><td>{item.requesterName}</td><td>{item.status === 'approved_l1' ? 'Đã duyệt bước 1' : 'Chờ duyệt'}</td><td>{money(item.totalEstimatedCost)}</td></tr>)}{state.procurement?.orders?.map((item) => <tr key={item._id}><td>Đơn {item.orderCode}</td><td>{item.supplierName}</td><td>Đã đặt, chờ giao</td><td>{money(item.totalAmount)}</td></tr>)}{!state.procurement?.requests?.length && !state.procurement?.orders?.length && <tr><td colSpan="4">Không có đề xuất chờ duyệt hoặc đơn chờ giao trong kỳ.</td></tr>}</tbody></table></div></>}
          </section>
        )}
        <section className="content-card accounting-section">
          <div className="accounting-section-heading"><div><p className="card-kicker">THỰC CHI</p><h2>Chi mua sắm đã ghi nhận kỳ {formatVietnamPeriod(period)}</h2></div><Link className="button button-secondary" to="/accounting/expenses">Xem chứng từ</Link></div>
          {state.errors.expenses ? <p className="accounting-error" role="alert">Sổ chi: {state.errors.expenses}</p> : <div className="accounting-expense-total"><strong>{money(state.expenses?.total)}</strong><span>{state.expenses?.count || 0} chứng từ đã ghi nhận</span></div>}
        </section>
        <section className="content-card accounting-section">
          <div className="accounting-section-heading"><div><p className="card-kicker">THỰC CHI</p><h2>Chi vận hành tháng {monthLabel}</h2></div><Link className="button button-secondary" to="/accounting/operating-expenses">Mở sổ chi vận hành</Link></div>
          {state.errors.operating ? <p className="accounting-error" role="alert">Sổ chi vận hành: {state.errors.operating}</p> : <div className="accounting-expense-total"><strong>{money(state.operating?.total)}</strong><span>{state.operating?.count || 0} chứng từ đã ghi nhận</span></div>}
        </section>
        {hasHr && (
          <section className="content-card accounting-section">
            <div className="accounting-section-heading"><div><p className="card-kicker">BẢNG LƯƠNG</p><h2>Việc kế toán cần theo dõi</h2></div><Link className="button button-secondary" to="/payroll">Mở bảng lương</Link></div>
            {state.errors.payroll ? <p className="accounting-error" role="alert">Bảng lương: {state.errors.payroll}</p> : <div className="accounting-payroll-grid"><div><small>Nháp cần đối soát</small><strong>{draftCount}</strong></div><div><small>Chờ hiệu trưởng xác nhận</small><strong>{reviewedCount}</strong></div><div><small>Đã duyệt, chờ chi</small><strong>{awaitingPayment.length}</strong><span>{money(payableAmount)}</span></div><div><small>Phiếu kỳ này đã chi</small><strong>{paidPayrolls.length}</strong><span>{money(paidPayrollAmount)}</span></div><div><small>Cần kiểm tra mức lương</small><strong>{state.payroll?.summary?.salaryReviewCount || 0}</strong>{state.payroll?.summary?.unconfiguredSalaryCount > 0 && <span style={{ color: '#b45309', fontWeight: 700 }}>{state.payroll.summary.unconfiguredSalaryCount} NS chưa thiết lập lương</span>}</div></div>}
          </section>
        )}
      </>}
    </div>
  </AppShell>;
}
