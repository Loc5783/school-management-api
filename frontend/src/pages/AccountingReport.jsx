import { useCallback, useEffect, useState } from 'react';
import { confirmAction } from '../utils/confirmDialog';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import MonthPickerInput from '../components/ui/MonthPickerInput';
import {
  getAccountingReport,
  getAccountingPeriod,
  closeAccountingPeriod,
  reopenAccountingPeriod,
  exportAccountingReport
} from '../api/finance';
import './AccountingReport.css';
import { getStoredUser } from '../utils/storage';

const currentMonth = () => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit'
  }).formatToParts(new Date());
  return `${parts.find((item) => item.type === 'year').value}-${parts.find((item) => item.type === 'month').value}`;
};
const money = (value) => `${new Intl.NumberFormat('vi-VN').format(Number(value) || 0)} đ`;
const formatWorkDateVi = (value) => {
  const raw = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [yyyy, mm, dd] = raw.split('-');
    return `${dd}/${mm}/${yyyy}`;
  }
  return raw || '—';
};
const statusText = {
  matched: 'Khớp số',
  difference: 'Chênh lệch',
  stale: 'Sổ thay đổi',
  needs_review: 'Cần rà chứng từ',
  not_recorded: 'Chưa đối soát'
};
const csvCell = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  const safe = String(value ?? '').replaceAll('"', '""');
  return `"${/^[\s]*[=+@-]/.test(safe) ? `'${safe}` : safe}"`;
};

export default function AccountingReport() {
  const [month, setMonth] = useState(currentMonth);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [periodState, setPeriodState] = useState(null);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const role = getStoredUser()?.role || '';
  const canClose = ['admin', 'principal', 'accountant'].includes(role);
  const canReopen = ['admin', 'principal'].includes(role);
  const isFutureMonth = month > currentMonth();

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    setError('');
    try {
      await exportAccountingReport(month);
    } catch (err) {
      setError(err.message || 'Không thể xuất Excel báo cáo kế toán.');
    } finally {
      setExporting(false);
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [summary, period] = await Promise.all([getAccountingReport(month), getAccountingPeriod(month)]);
      setReport(summary.data.data);
      setPeriodState(period.data.data);
      setError('');
    } catch (requestError) {
      setReport(null);
      setPeriodState(null);
      setError(requestError.response?.data?.message || 'Không tải được báo cáo kế toán.');
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    const timer = window.setTimeout(load, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const changePeriod = async () => {
    if (reason.trim().length < 10) {
      setError('Cần nhập căn cứ hoặc lý do ít nhất 10 ký tự.');
      return;
    }
    const closing = periodState?.status !== 'closed';
    if (
      !(await confirmAction(
        closing
          ? `Khóa sổ kỳ kế toán ${month}? Sau khi khóa, chỉ Hiệu trưởng hoặc Quản trị trường mới có quyền mở lại.`
          : `Mở lại kỳ kế toán ${month}? Thao tác sẽ được lưu vào lịch sử kiểm toán.`
      ))
    ) {
      return;
    }
    setSubmitting(true);
    try {
      if (closing) await closeAccountingPeriod(month, reason.trim());
      else await reopenAccountingPeriod(month, reason.trim());
      setReason('');
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Không thể cập nhật trạng thái kỳ.');
    } finally {
      setSubmitting(false);
    }
  };

  const downloadCsv = () => {
    if (!report) return;
    const rows = [
      ['Báo cáo kế toán', report.month],
      ['Phải thu hóa đơn kỳ', report.invoicePeriod.billed],
      ['Đã thu cho hóa đơn kỳ đến hiện tại', report.invoicePeriod.paidToDate],
      ['Còn phải thu hóa đơn kỳ', report.invoicePeriod.remaining],
      ['Thu học phí thực ghi trong tháng', report.cashFlow.tuitionIncome],
      ['Hoàn học phí thực ghi trong tháng', report.cashFlow.tuitionRefundOutflow],
      ['Chi mua sắm thực ghi trong tháng', report.cashFlow.purchaseOutflow],
      ['Chi vận hành thực ghi trong tháng', report.cashFlow.operatingOutflow],
      ['Chi lương thực ghi trong tháng', report.cashFlow.payrollOutflow],
      ['Chênh lệch thu - chi đã ghi sổ', report.cashFlow.recordedNet],
      [],
      ['Lớp', 'Số hóa đơn', 'Phải thu', 'Đã thu đến hiện tại', 'Còn phải thu'],
      ...report.invoicePeriod.byClass.map((item) => [item.className, item.invoices, item.billed, item.paidToDate, item.remaining]),
      [],
      ['Ngày', 'Thu tiền mặt', 'Thu ngân hàng', 'Thu ví', 'Chi tiền mặt', 'Chi ngân hàng', 'Chi ví', 'Chưa rõ phương thức', 'Số chứng từ cần rà'],
      ...report.cashFlow.daily.map((item) => [
        formatWorkDateVi(item.workDate),
        item.cashIn,
        item.bankIn,
        item.walletIn,
        item.cashOut,
        item.bankOut,
        item.walletOut,
        item.unknownAmount,
        item.issues
      ])
    ];
    const blob = new Blob([`\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`], {
      type: 'text/csv;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bao-cao-ke-toan-${report.month}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const isClosed = periodState?.status === 'closed';
  const showPeriodForm = (!isClosed && canClose && !isFutureMonth) || (isClosed && canReopen);

  return (
    <AppShell title="Báo cáo kế toán" subtitle="Tổng hợp thu học phí, chi vận hành, bảng lương và đối soát quỹ theo kỳ.">
      <div className="accounting-report">
        <section className="content-card accounting-report-toolbar">
          <div>
            <p className="card-kicker">BÁO CÁO TỔNG HỢP</p>
            <h2>Tháng {month.slice(5, 7)}/{month.slice(0, 4)}</h2>
          </div>
          <div className="accounting-report-actions">
            <label>
              Chọn tháng
              <MonthPickerInput
                value={month}
                onChange={(event) => {
                  if (event.target.value) setMonth(event.target.value);
                }}
                required
              />
            </label>
            <button type="button" className="button button-secondary" onClick={handleExport} disabled={exporting || loading}>
              <Icon name="download" size={16} />
              {exporting ? 'Đang xuất...' : 'Xuất Excel'}
            </button>
            <button type="button" className="button button-secondary" onClick={load} disabled={loading}>
              <Icon name="refresh" size={16} />
              Làm mới
            </button>
            <button type="button" className="button button-primary" onClick={downloadCsv} disabled={!report || loading}>
              Tải CSV
            </button>
          </div>
        </section>

        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        {loading && <section className="content-card accounting-report-loading">Đang tổng hợp báo cáo...</section>}
        {!loading && report && (
          <>
            <section className="content-card accounting-report-period">
              <div>
                <p className="card-kicker">TRẠNG THÁI & KHÓA KỲ KẾ TOÁN</p>
                <h2>{isClosed ? 'Kỳ đã khóa sổ' : 'Kỳ đang mở sổ'}</h2>
                <p>
                  {isClosed
                    ? 'Kỳ kế toán đã khóa sổ. Cần Hiệu trưởng hoặc Quản trị trường mở lại trước khi chỉnh sửa dữ liệu.'
                    : isFutureMonth
                      ? 'Không khóa sổ đối với tháng ở tương lai.'
                      : 'Chốt sổ khi đã rà soát đối soát quỹ và hoàn tất chi lương của kỳ.'}
                </p>
                {periodState?.sourceChanged && (
                  <p className="accounting-report-warning">Dữ liệu nguồn của kỳ đã thay đổi so với lúc chốt. Cần rà soát.</p>
                )}
              </div>
              {showPeriodForm && (
                <div className="accounting-report-period-action">
                  <label>
                    Căn cứ / lý do
                    <textarea
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      maxLength={500}
                      placeholder="Nhập ít nhất 10 ký tự"
                    />
                  </label>
                  <button type="button" className="button button-primary" disabled={submitting} onClick={changePeriod}>
                    {submitting ? 'Đang xử lý...' : isClosed ? 'Mở lại kỳ' : 'Khóa kỳ kế toán'}
                  </button>
                </div>
              )}
              <div className="accounting-report-history">
                <strong>Lịch sử thao tác</strong>
                {periodState?.history?.length ? (
                  [...periodState.history].reverse().map((entry, index) => (
                    <p key={`${entry.revision}-${index}`}>
                      {entry.action === 'closed' ? 'Khóa kỳ' : 'Mở lại'} · {entry.actorName} ·{' '}
                      {new Date(entry.at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false })} · {entry.reason}
                    </p>
                  ))
                ) : (
                  <p>Chưa có thao tác khóa kỳ.</p>
                )}
              </div>
            </section>

            <section className="content-card accounting-report-section">
              <div className="card-heading">
                <div>
                  <p className="card-kicker">HÓA ĐƠN THUỘC KỲ</p>
                  <h2>Học phí kỳ {report.period}</h2>
                  <p>{report.invoicePeriod.count} phiếu học phí trong kỳ</p>
                </div>
              </div>
              <div className="accounting-report-metrics">
                {[
                  ['Phải thu', report.invoicePeriod.billed],
                  ['Đã thu đến hiện tại', report.invoicePeriod.paidToDate],
                  ['Còn phải thu', report.invoicePeriod.remaining],
                  ['Trong đó quá hạn', report.invoicePeriod.overdue]
                ].map(([label, value]) => (
                  <div key={label}>
                    <small>{label}</small>
                    <strong>{money(value)}</strong>
                  </div>
                ))}
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Lớp</th>
                      <th>Hóa đơn</th>
                      <th>Phải thu</th>
                      <th>Đã thu đến hiện tại</th>
                      <th>Còn phải thu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.invoicePeriod.byClass.map((item) => (
                      <tr key={item.classroomId}>
                        <td>{item.className}</td>
                        <td>{item.invoices}</td>
                        <td>{money(item.billed)}</td>
                        <td>{money(item.paidToDate)}</td>
                        <td>{money(item.remaining)}</td>
                      </tr>
                    ))}
                    {!report.invoicePeriod.byClass.length && (
                      <tr>
                        <td colSpan="5">Chưa có hóa đơn kỳ này.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="content-card accounting-report-section">
              <div className="card-heading">
                <div>
                  <p className="card-kicker">DÒNG TIỀN TRONG THÁNG</p>
                  <h2>Thu – chi đã ghi sổ</h2>
                </div>
              </div>
              <div className="accounting-report-metrics">
                {[
                  ['Thu học phí', report.cashFlow.tuitionIncome],
                  ['Hoàn học phí', report.cashFlow.tuitionRefundOutflow],
                  ['Chi mua sắm', report.cashFlow.purchaseOutflow],
                  ['Chi vận hành', report.cashFlow.operatingOutflow],
                  ['Chi lương', report.cashFlow.payrollOutflow],
                  ['Chênh lệch ghi sổ', report.cashFlow.recordedNet]
                ].map(([label, value]) => (
                  <div key={label}>
                    <small>{label}</small>
                    <strong>{money(value)}</strong>
                  </div>
                ))}
              </div>
              <div className="accounting-report-methods">
                <div>
                  Tiền mặt: thu {money(report.cashFlow.byMethod.cashIn)} · chi {money(report.cashFlow.byMethod.cashOut)}
                </div>
                <div>
                  Chuyển khoản: thu {money(report.cashFlow.byMethod.bankIn)} · chi {money(report.cashFlow.byMethod.bankOut)}
                </div>
                <div>
                  Ví điện tử: thu {money(report.cashFlow.byMethod.walletIn)} · chi {money(report.cashFlow.byMethod.walletOut)}
                </div>
              </div>
              {(report.cashFlow.byMethod.issues > 0 || report.cashFlow.byMethod.unknownAmount > 0) && (
                <p className="accounting-report-warning">
                  {report.cashFlow.byMethod.issues} chứng từ cần rà; {money(report.cashFlow.byMethod.unknownAmount)} chưa xác định phương thức.
                </p>
              )}
            </section>

            <section className="content-card accounting-report-section">
              <div className="card-heading">
                <div>
                  <p className="card-kicker">BẢNG LƯƠNG THUỘC KỲ</p>
                  <h2>Tình trạng lương tháng {month.slice(5, 7)}/{month.slice(0, 4)}</h2>
                  <p>
                    {report.payrollPeriod.count} phiếu lương · Tổng thực nhận {money(report.payrollPeriod.totalNet)}
                  </p>
                </div>
              </div>
              <div className="accounting-report-metrics">
                {[
                  ['Nháp', report.payrollPeriod.byStatus.draft],
                  ['Kế toán đã đối soát', report.payrollPeriod.byStatus.reviewed],
                  ['Hiệu trưởng đã duyệt', report.payrollPeriod.byStatus.confirmed],
                  ['Đã ghi nhận chi', report.payrollPeriod.byStatus.paid]
                ].map(([label, item]) => (
                  <div key={label}>
                    <small>{label}</small>
                    <strong>{item.count} phiếu</strong>
                    <span>{money(item.amount)}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="content-card accounting-report-section">
              <div className="card-heading">
                <div>
                  <p className="card-kicker">CHẤT LƯỢNG ĐỐI SOÁT</p>
                  <h2>Ngày có giao dịch</h2>
                </div>
              </div>
              <div className="accounting-report-status">
                {Object.entries(statusText).map(([key, label]) => (
                  <div key={key}>
                    <strong>{report.cashFlow.reconciliation[key]}</strong>
                    <span>{label}</span>
                  </div>
                ))}
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Ngày</th>
                      <th>Thu</th>
                      <th>Chi</th>
                      <th>Chứng từ cần rà</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.cashFlow.daily.map((item) => (
                      <tr key={item.workDate}>
                        <td>{formatWorkDateVi(item.workDate)}</td>
                        <td>{money(item.cashIn + item.bankIn + item.walletIn)}</td>
                        <td>{money(item.cashOut + item.bankOut + item.walletOut)}</td>
                        <td>{item.issues}</td>
                      </tr>
                    ))}
                    {!report.cashFlow.daily.length && (
                      <tr>
                        <td colSpan="4">Chưa có giao dịch trong tháng.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
