import { useCallback, useEffect, useMemo, useState } from 'react';
import { confirmAction } from '../utils/confirmDialog';
import AppShell from '../components/AppShell';
import ExecutiveFinanceBar from '../components/ExecutiveFinanceBar';
import Icon from '../components/Icon';
import CurrencyInput from '../components/ui/CurrencyInput';
import DatePickerInput from '../components/ui/DatePickerInput';
import { formatVietnamDate } from '../utils/dateHelpers';
import {
  createOperatingExpenseRequest,
  getOperatingExpenseRequests,
  getOperatingExpenses,
  recordDirectOperatingExpense,
  recordOperatingExpense,
  reviewOperatingExpenseRequest,
  exportOperatingExpenses
} from '../api/finance';
import { generateClientId, getStoredUser } from '../utils/storage';
import './AccountingExpenses.css';
import './FinanceManagement.css';

const todaySchool = () => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const part = (type) => parts.find((item) => item.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
};

const shiftYearMonth = (ymStr, delta) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(ymStr || ''))) return todaySchool().slice(0, 7);
  const [yyyy, mm] = String(ymStr).split('-').map(Number);
  const next = new Date(yyyy, mm - 1 + delta, 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
};

const money = (value) => `${new Intl.NumberFormat('vi-VN').format(Number(value) || 0)} đ`;

const CATEGORIES = {
  utilities: 'Điện, nước, internet',
  rent: 'Thuê mặt bằng cơ sở',
  maintenance: 'Bảo trì, sửa chữa CSVC',
  services: 'Dịch vụ vận hành trường',
  other: 'Chi vận hành khác'
};

const REQUEST_STATUS_TEXT = {
  pending: 'Chờ Hiệu trưởng duyệt',
  approved: 'Đã duyệt · Chờ Kế toán chi',
  rejected: 'Đã từ chối',
  paid: 'Đã chi & ghi sổ'
};

const blankRequest = () => ({
  category: 'utilities',
  payee: '',
  description: '',
  amount: '',
  paidAt: todaySchool(),
  method: 'bank_transfer',
  transactionRef: '',
  documentNumber: '',
  note: '',
  requestKey: generateClientId()
});

const blankPayment = () => ({
  requestId: '',
  paidAt: todaySchool(),
  method: 'bank_transfer',
  transactionRef: '',
  documentNumber: '',
  note: '',
  idempotencyKey: generateClientId()
});

export default function OperatingExpenses() {
  const role = getStoredUser()?.role || '';
  const isPrincipalRole = role === 'principal';
  const canCreateOrPay = ['admin', 'accountant'].includes(role);
  const canDirectRecord = ['admin', 'principal'].includes(role);
  const canReviewExpense = ['admin', 'principal'].includes(role);

  const [month, setMonth] = useState(() => todaySchool().slice(0, 7));
  const [page, setPage] = useState(1);
  const [directMode, setDirectMode] = useState(() => role === 'principal');
  const [requestForm, setRequestForm] = useState(blankRequest);
  const [paymentForm, setPaymentForm] = useState(blankPayment);
  const [requestFilter, setRequestFilter] = useState('active');
  const [requestPage, setRequestPage] = useState(1);
  const [requests, setRequests] = useState({ rows: [], totalPages: 1, total: 0 });
  const [reviewNotes, setReviewNotes] = useState({});
  const [state, setState] = useState({
    loading: true,
    rows: [],
    summary: { count: 0, total: 0 },
    totalPages: 1
  });
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    setError('');
    try {
      await exportOperatingExpenses(month);
    } catch (err) {
      setError(err.message || 'Không thể xuất Excel sổ chi vận hành.');
    } finally {
      setExporting(false);
    }
  };

  const load = useCallback(async () => {
    setState((current) => ({ ...current, loading: true }));
    try {
      const [response, requestResponse] = await Promise.all([
        getOperatingExpenses(month, page),
        getOperatingExpenseRequests(requestFilter, requestPage)
      ]);
      setState({
        loading: false,
        rows: response.data.data || [],
        summary: response.data.summary || { count: 0, total: 0 },
        totalPages: response.data.pagination?.totalPages || 1
      });
      setRequests({
        rows: requestResponse.data.data || [],
        totalPages: requestResponse.data.pagination?.totalPages || 1,
        total: requestResponse.data.pagination?.total || 0
      });
      setError('');
    } catch (requestError) {
      setState((current) => ({ ...current, loading: false }));
      setError(requestError.response?.data?.message || 'Không tải được dữ liệu đề nghị chi vận hành.');
    }
  }, [month, page, requestFilter, requestPage]);

  useEffect(() => {
    const timer = window.setTimeout(load, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const pendingItems = useMemo(() => requests.rows.filter((r) => r.status === 'pending'), [requests.rows]);
  const approvedWaitingPayItems = useMemo(
    () => requests.rows.filter((r) => r.status === 'approved'),
    [requests.rows]
  );
  const pendingAmountTotal = useMemo(
    () => pendingItems.reduce((sum, r) => sum + (Number(r.amount) || 0), 0),
    [pendingItems]
  );

  const changeRequest = (key, value) => {
    setError('');
    setRequestForm((current) => ({
      ...current,
      [key]: value,
      ...(key === 'method' && value === 'cash' ? { transactionRef: '' } : {}),
      requestKey: generateClientId()
    }));
  };

  const changePayment = (key, value) => {
    setError('');
    setPaymentForm((current) => ({
      ...current,
      [key]: value,
      ...(key === 'method' && value === 'cash' ? { transactionRef: '' } : {}),
      idempotencyKey: generateClientId()
    }));
  };

  const submitRequest = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (canDirectRecord && directMode) {
      if (
        !(await confirmAction(
          `Xác nhận GHI PHIẾU CHI TRỰC TIẾP ${money(requestForm.amount)} cho "${requestForm.payee.trim()}" vào sổ quỹ (tạo + duyệt + ghi sổ trong 1 bước)?`
        ))
      ) {
        return;
      }
      setSaving(true);
      setError('');
      setNotice('');
      try {
        const response = await recordDirectOperatingExpense(
          {
            category: requestForm.category,
            payee: requestForm.payee.trim(),
            description: requestForm.description.trim(),
            amount: Number(requestForm.amount),
            paidAt: requestForm.paidAt,
            method: requestForm.method,
            documentNumber: requestForm.documentNumber.trim(),
            transactionRef: requestForm.method === 'cash' ? '' : requestForm.transactionRef.trim(),
            note: requestForm.note.trim()
          },
          requestForm.requestKey
        );
        setNotice(response.data.message || 'Đã tạo, duyệt và ghi phiếu chi vận hành trực tiếp vào sổ quỹ.');
        setRequestForm(blankRequest());
        setPage(1);
        await load();
      } catch (requestError) {
        setError(requestError.response?.data?.message || 'Không thể ghi phiếu chi trực tiếp. Vui lòng kiểm tra lại.');
      } finally {
        setSaving(false);
      }
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await createOperatingExpenseRequest(
        {
          category: requestForm.category,
          payee: requestForm.payee.trim(),
          description: requestForm.description.trim(),
          amount: Number(requestForm.amount)
        },
        requestForm.requestKey
      );
      setNotice(response.data.message || 'Đã gửi đề nghị chi trình Hiệu trưởng phê duyệt.');
      setRequestForm(blankRequest());
      setRequestFilter('active');
      setRequestPage(1);
      await load();
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
          'Chưa rõ đề nghị đã gửi chưa. Giữ nguyên biểu mẫu và thử lại để tránh gửi trùng.'
      );
    } finally {
      setSaving(false);
    }
  };

  const review = async (request, decision) => {
    if (saving) return;
    const trimmedNote = String(reviewNotes[request._id] || '').trim();
    if (decision === 'rejected' && trimmedNote.length < 5) {
      setError('Khi từ chối đề nghị chi, vui lòng nhập lý do tối thiểu 5 ký tự để Kế toán nắm rõ.');
      return;
    }
    if (
      decision === 'approved' &&
      !(await confirmAction(`Xác nhận PHÊ DUYỆT khoản chi ${money(request.amount)} cho "${request.payee}"?`))
    ) {
      return;
    }
    if (
      decision === 'rejected' &&
      !(await confirmAction(`Xác nhận TỪ CHỐI đề nghị chi ${money(request.amount)} cho "${request.payee}"?`))
    ) {
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await reviewOperatingExpenseRequest(request._id, decision, trimmedNote);
      setNotice(response.data.message);
      setReviewNotes((current) => ({ ...current, [request._id]: '' }));
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Không thể xử lý đề nghị chi vận hành.');
    } finally {
      setSaving(false);
    }
  };

  const submitPayment = async (event) => {
    event.preventDefault();
    if (saving || !paymentForm.requestId) return;
    const selected = requests.rows.find((item) => item._id === paymentForm.requestId);
    if (
      !selected ||
      !(await confirmAction(`Xác nhận đã chi ${money(selected.amount)} cho ${selected.payee}? Kiểm tra chứng từ trước khi ghi sổ.`))
    ) {
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await recordOperatingExpense(
        {
          requestId: selected._id,
          paidAt: paymentForm.paidAt,
          method: paymentForm.method,
          transactionRef: paymentForm.transactionRef.trim(),
          documentNumber: paymentForm.documentNumber.trim(),
          note: paymentForm.note.trim()
        },
        paymentForm.idempotencyKey
      );
      setNotice(response.data.message || 'Đã ghi nhận khoản chi vào sổ kế toán.');
      setPaymentForm(blankPayment());
      setPage(1);
      await load();
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
          'Chưa rõ khoản chi đã ghi nhận chưa. Giữ nguyên biểu mẫu và thử lại để tránh ghi trùng.'
      );
    } finally {
      setSaving(false);
    }
  };

  const monthDisplay = `${Number(month.slice(5, 7))}/${month.slice(0, 4)}`;
  const pageTitle = isPrincipalRole ? 'Phê duyệt Đề nghị Chi vận hành' : 'Quản lý Đề nghị & Sổ chi Vận hành';
  const pageSubtitle = isPrincipalRole
    ? 'Xét duyệt các đề nghị chi điện, nước, sửa chữa cơ sở vật chất và dịch vụ vận hành do Kế toán trình.'
    : 'Lập đề nghị trình Hiệu trưởng phê duyệt và ghi sổ chứng từ chi điện, nước, bảo trì, dịch vụ nhà trường.';

  return (
    <AppShell title={pageTitle} subtitle={pageSubtitle}>
      <ExecutiveFinanceBar
        current="expenses"
        badgeText={
          pendingItems.length > 0
            ? `${pendingItems.length} đề nghị chi đang chờ duyệt`
            : `Tháng ${monthDisplay} · Đã chi ${money(state.summary.total)}`
        }
      />

      <div className="finance-workspace">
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

        {/* Thanh chọn Tháng & Làm mới đồng bộ */}
        <section className="finance-shared-bar" aria-label="Chọn tháng đối soát sổ chi vận hành">
          <div className="finance-shared-controls">
            <div className="finance-control-group">
              <span>Tháng sổ chi vận hành đang xem</span>
              <div className="finance-period-stepper">
                <button
                  type="button"
                  className="finance-step-btn"
                  onClick={() => {
                    setMonth(shiftYearMonth(month, -1));
                    setPage(1);
                  }}
                >
                  ‹ Tháng trước
                </button>
                <select
                  className="finance-class-select"
                  aria-label="Chọn tháng chi vận hành"
                  style={{ minWidth: 118 }}
                  value={Number(month.split('-')[1]) || new Date().getMonth() + 1}
                  onChange={(event) => {
                    const [yyyy] = month.split('-');
                    setMonth(`${yyyy}-${String(event.target.value).padStart(2, '0')}`);
                    setPage(1);
                  }}
                >
                  {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                    <option key={m} value={m}>Tháng {m}</option>
                  ))}
                </select>
                <select
                  className="finance-class-select"
                  aria-label="Chọn năm chi vận hành"
                  style={{ minWidth: 116 }}
                  value={Number(month.split('-')[0]) || new Date().getFullYear()}
                  onChange={(event) => {
                    const [, mm] = month.split('-');
                    setMonth(`${event.target.value}-${mm || '01'}`);
                    setPage(1);
                  }}
                >
                  {Array.from({ length: 7 }, (_, idx) => new Date().getFullYear() - 3 + idx).map((y) => (
                    <option key={y} value={y}>Năm {y}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="finance-step-btn"
                  onClick={() => {
                    setMonth(shiftYearMonth(month, 1));
                    setPage(1);
                  }}
                >
                  Tháng sau ›
                </button>
              </div>
            </div>
          </div>

          <div className="finance-shared-actions">
            <button type="button" className="button button-secondary" onClick={handleExport} disabled={exporting}>
              <Icon name="download" size={16} />
              {exporting ? 'Đang xuất...' : 'Xuất Excel sổ chi'}
            </button>
            <button type="button" className="button button-secondary" onClick={load} disabled={state.loading}>
              <Icon name="refresh" size={16} />
              Làm mới
            </button>
          </div>
        </section>

        {/* 3 Thẻ chỉ số Tổng quan */}
        <section
          className="finance-kpi-grid"
          style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}
          aria-label="Tổng quan chi vận hành"
        >
          <div className={`finance-kpi-card ${pendingItems.length > 0 ? 'tone-warning' : ''}`} style={{ cursor: 'default' }}>
            <div className="finance-kpi-top">
              <span className="finance-kpi-label">1. Đề nghị chờ Hiệu trưởng duyệt</span>
              <span className="finance-kpi-tag">{pendingItems.length > 0 ? 'Cần duyệt' : 'Đã hết'}</span>
            </div>
            <strong className={`finance-kpi-value ${pendingItems.length > 0 ? 'text-amber' : ''}`}>
              {pendingItems.length} đề nghị
            </strong>
            <span className="finance-kpi-sub">
              {pendingItems.length > 0
                ? `Tổng số tiền đề nghị chờ duyệt: ${money(pendingAmountTotal)}`
                : 'Không có đề nghị chi nào đang chờ Hiệu trưởng'}
            </span>
          </div>

          <div className="finance-kpi-card" style={{ cursor: 'default' }}>
            <div className="finance-kpi-top">
              <span className="finance-kpi-label">2. Đã duyệt · Chờ Kế toán chi</span>
              <span className="finance-kpi-tag">Đã thông qua</span>
            </div>
            <strong className="finance-kpi-value">{approvedWaitingPayItems.length} khoản</strong>
            <span className="finance-kpi-sub">Kế toán kiểm tra hóa đơn thực tế và ghi chứng từ chi</span>
          </div>

          <div className="finance-kpi-card" style={{ cursor: 'default' }}>
            <div className="finance-kpi-top">
              <span className="finance-kpi-label">3. Tổng đã thực chi Tháng {monthDisplay}</span>
              <span className="finance-kpi-tag">{state.summary.count} chứng từ</span>
            </div>
            <strong className="finance-kpi-value text-emerald">{money(state.summary.total)}</strong>
            <span className="finance-kpi-sub">Không bao gồm quỹ lương và hoàn trả học phí</span>
          </div>
        </section>

        {/* Bước 1: Lập đề nghị chi (Kế toán) hoặc Ghi phiếu chi trực tiếp 1 bước (Admin / Hiệu trưởng) */}
        {(canCreateOrPay || canDirectRecord) && (
          <section className="content-card student-form">
            <div className="card-heading" style={{ flexWrap: 'wrap', gap: 12 }}>
              <div>
                <p className="card-kicker">
                  {canDirectRecord && directMode
                    ? 'GHI PHIẾU CHI TRỰC TIẾP · BAN GIÁM HIỆU'
                    : 'BƯỚC 1 · LẬP ĐỀ NGHỊ CHI TRÌNH DUYỆT'}
                </p>
                <h2>
                  {canDirectRecord && directMode
                    ? 'Ghi phiếu chi vận hành trực tiếp vào sổ quỹ'
                    : 'Gửi Hiệu trưởng xét duyệt khoản chi'}
                </h2>
                <p>
                  {canDirectRecord && directMode
                    ? 'Tạo đề nghị, phê duyệt và ghi chứng từ chi vận hành vào sổ quỹ ngay trong 1 bước.'
                    : 'Đề nghị chỉ ghi vào sổ chi thực tế sau khi được Hiệu trưởng duyệt và Kế toán hoàn tất thanh toán.'}
                </p>
              </div>
              {canDirectRecord && (
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 14px',
                    borderRadius: 10,
                    background: directMode ? '#EFFBD9' : '#F8FAFC',
                    border: `1.5px solid ${directMode ? '#4EB33A' : '#CBD5E1'}`,
                    fontWeight: 700,
                    fontSize: 13.5,
                    color: '#0F172A',
                    cursor: isPrincipalRole ? 'default' : 'pointer'
                  }}
                >
                  <input
                    type="checkbox"
                    checked={directMode}
                    disabled={isPrincipalRole}
                    onChange={(e) => setDirectMode(e.target.checked)}
                  />
                  Ghi phiếu chi trực tiếp (1 bước)
                </label>
              )}
            </div>
            <form className="student-form-grid" onSubmit={submitRequest}>
              <label>
                Nhóm khoản chi
                <select
                  value={requestForm.category}
                  onChange={(event) => changeRequest('category', event.target.value)}
                >
                  {Object.entries(CATEGORIES).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Đơn vị / Người nhận tiền *
                <input
                  required
                  maxLength="160"
                  value={requestForm.payee}
                  onChange={(event) => changeRequest('payee', event.target.value)}
                  placeholder="Ví dụ: Công ty Điện lực / Thợ sửa chữa..."
                />
              </label>
              <label className="form-wide">
                Nội dung chi cụ thể *
                <input
                  required
                  maxLength="500"
                  value={requestForm.description}
                  onChange={(event) => changeRequest('description', event.target.value)}
                  placeholder="Ví dụ: Thanh toán tiền điện trường tháng 11/2026"
                />
              </label>
              <label>
                Số tiền chi (VNĐ) *
                <CurrencyInput
                  required
                  min={1}
                  value={requestForm.amount}
                  onChange={(event) => changeRequest('amount', event.target.value)}
                />
              </label>

              {canDirectRecord && directMode && (
                <>
                  <label>
                    Ngày thực chi *
                    <DatePickerInput
                      required
                      max={todaySchool()}
                      value={requestForm.paidAt}
                      onChange={(event) => changeRequest('paidAt', event.target.value)}
                    />
                  </label>
                  <label>
                    Hình thức thanh toán
                    <select
                      value={requestForm.method}
                      onChange={(event) => changeRequest('method', event.target.value)}
                    >
                      <option value="bank_transfer">Chuyển khoản ngân hàng</option>
                      <option value="cash">Tiền mặt</option>
                    </select>
                  </label>
                  <label>
                    Số chứng từ chi *
                    <input
                      required
                      maxLength="120"
                      value={requestForm.documentNumber}
                      onChange={(event) => changeRequest('documentNumber', event.target.value)}
                      placeholder="VD: PC-2026-001"
                    />
                  </label>
                  {requestForm.method === 'bank_transfer' && (
                    <label>
                      Mã giao dịch ngân hàng *
                      <input
                        required
                        maxLength="120"
                        value={requestForm.transactionRef}
                        onChange={(event) => changeRequest('transactionRef', event.target.value)}
                        placeholder="Mã giao dịch trên sao kê"
                      />
                    </label>
                  )}
                  <label className="form-wide">
                    Ghi chú bổ sung
                    <input
                      maxLength="500"
                      value={requestForm.note}
                      onChange={(event) => changeRequest('note', event.target.value)}
                    />
                  </label>
                </>
              )}

              <div className="form-actions form-wide" style={{ gap: 10 }}>
                <button className="button button-primary" disabled={saving}>
                  {saving
                    ? 'Đang xử lý...'
                    : canDirectRecord && directMode
                      ? 'Ghi phiếu chi trực tiếp'
                      : 'Gửi trình Hiệu trưởng phê duyệt'}
                </button>
                {canDirectRecord && !directMode && (
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={saving}
                    onClick={() => setDirectMode(true)}
                  >
                    Chuyển sang Ghi phiếu chi trực tiếp
                  </button>
                )}
              </div>
            </form>
          </section>
        )}

        {/* Bước 2: Danh sách Phê duyệt đề nghị chi vận hành */}
        <section className="finance-panel">
          <div className="finance-panel-header">
            <div className="finance-panel-title">
              <p className="card-kicker">PHÊ DUYỆT ĐỀ NGHỊ CHI VẬN HÀNH</p>
              <h2>Danh sách đề nghị chi nhà trường</h2>
              <p>
                Hiệu trưởng xem nội dung, số tiền và bấm Đồng ý duyệt hoặc Từ chối trực tiếp trên từng khoản đề nghị.
              </p>
            </div>
          </div>

          <div className="finance-subfilter-bar">
            <div className="finance-pill-group" role="group" aria-label="Lọc danh sách đề nghị chi">
              <button
                type="button"
                className={`finance-filter-pill ${requestFilter === 'active' ? 'is-active' : ''}`}
                onClick={() => {
                  setRequestFilter('active');
                  setRequestPage(1);
                }}
              >
                Đang cần xử lý ({pendingItems.length + approvedWaitingPayItems.length})
              </button>
              <button
                type="button"
                className={`finance-filter-pill ${requestFilter === 'all' ? 'is-active' : ''}`}
                onClick={() => {
                  setRequestFilter('all');
                  setRequestPage(1);
                }}
              >
                Xem toàn bộ lịch sử đề nghị
              </button>
            </div>
          </div>

          {requests.rows.length > 0 ? (
            <div className="finance-refund-list">
              {requests.rows.map((request) => (
                <article
                  key={request._id}
                  className={`finance-refund-card ${
                    request.status === 'pending' ? 'is-pending' : request.status === 'approved' ? 'is-approved' : ''
                  }`}
                >
                  <div>
                    <div className="finance-refund-head">
                      <strong className="finance-refund-student">
                        {CATEGORIES[request.category] || request.category}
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
                        {REQUEST_STATUS_TEXT[request.status] || request.status}
                      </span>
                    </div>

                    <div className="finance-refund-meta">
                      <span>
                        Đơn vị nhận: <strong>{request.payee}</strong>
                      </span>
                      <span>
                        Người trình: <strong>{request.requestedByName}</strong> (
                        {formatVietnamDate(request.createdAt)})
                      </span>
                    </div>

                    <p className="finance-refund-reason">
                      <strong>Nội dung chi:</strong> {request.description}
                    </p>

                    {request.reviewedByName && (
                      <div className="finance-refund-meta" style={{ marginTop: 8, marginBottom: 0 }}>
                        <span>
                          Người duyệt: <strong>{request.reviewedByName}</strong> · Ghi chú:{' '}
                          {request.reviewNote || 'Đồng ý theo đề nghị'}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="finance-refund-side">
                    <div className="finance-refund-amount-box">
                      <small>Số tiền đề nghị chi</small>
                      <strong>{money(request.amount)}</strong>
                    </div>

                    {request.status === 'pending' && canReviewExpense && (
                      <>
                        <input
                          type="text"
                          aria-label="Ghi chú duyệt hoặc lý do từ chối"
                          maxLength="500"
                          className="finance-refund-note-input"
                          placeholder="Ghi chú duyệt hoặc lý do từ chối (tối thiểu 5 ký tự)..."
                          value={reviewNotes[request._id] || ''}
                          onChange={(event) =>
                            setReviewNotes((current) => ({ ...current, [request._id]: event.target.value }))
                          }
                        />
                        <div className="finance-refund-actions">
                          <button
                            type="button"
                            className="button button-approve-solid"
                            disabled={saving}
                            onClick={() => review(request, 'approved')}
                          >
                            <Icon name="check" size={16} />
                            Đồng ý duyệt chi
                          </button>
                          <button
                            type="button"
                            className="button button-danger"
                            disabled={saving}
                            onClick={() => review(request, 'rejected')}
                          >
                            Từ chối
                          </button>
                        </div>
                      </>
                    )}

                    {request.status === 'approved' && canCreateOrPay && (
                      <div className="finance-refund-actions">
                        <button
                          type="button"
                          className="button button-primary"
                          onClick={() => setPaymentForm({ ...blankPayment(), requestId: request._id })}
                        >
                          Nhập chứng từ đã chi
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="finance-empty-box">
              <span className="finance-empty-icon" aria-hidden="true">
                <Icon name="check" size={24} />
              </span>
              <strong>Hiện không có đề nghị chi vận hành nào đang chờ xử lý</strong>
              <p>Tất cả đề nghị chi điện, nước, bảo trì và dịch vụ nhà trường đều đã được giải quyết xong.</p>
            </div>
          )}

          {requests.total > 20 && (
            <div className="finance-pagination">
              <span>
                Trang <strong>{requestPage}</strong> / {requests.totalPages} · Tổng {requests.total} đề nghị
              </span>
              <div>
                <button type="button" disabled={requestPage <= 1} onClick={() => setRequestPage(requestPage - 1)}>
                  ‹ Trang trước
                </button>
                <button
                  type="button"
                  disabled={requestPage >= requests.totalPages}
                  onClick={() => setRequestPage(requestPage + 1)}
                >
                  Trang sau ›
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Bước 3 (Chỉ Kế toán / Admin): Ghi chứng từ chi thực tế */}
        {canCreateOrPay && paymentForm.requestId && (
          <section className="content-card student-form">
            <div className="card-heading">
              <div>
                <p className="card-kicker">BƯỚC 3 · GHI NHẬN CHỨNG TỪ ĐÃ CHI</p>
                <h2>
                  {money(requests.rows.find((item) => item._id === paymentForm.requestId)?.amount)} ·{' '}
                  {requests.rows.find((item) => item._id === paymentForm.requestId)?.payee}
                </h2>
                <p>Chỉ ghi sổ khi tiền đã thực tế chuyển đi hoặc chi tiền mặt có phiếu chi ký nhận đầy đủ.</p>
              </div>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setPaymentForm(blankPayment())}
              >
                Đóng
              </button>
            </div>
            <form className="student-form-grid" onSubmit={submitPayment}>
              <label>
                Ngày thực chi *
                <DatePickerInput
                  required
                  max={todaySchool()}
                  value={paymentForm.paidAt}
                  onChange={(event) => changePayment('paidAt', event.target.value)}
                />
              </label>
              <label>
                Hình thức thanh toán
                <select
                  value={paymentForm.method}
                  onChange={(event) => changePayment('method', event.target.value)}
                >
                  <option value="bank_transfer">Chuyển khoản ngân hàng</option>
                  <option value="cash">Tiền mặt</option>
                </select>
              </label>
              <label>
                Số chứng từ chi *
                <input
                  required
                  maxLength="120"
                  value={paymentForm.documentNumber}
                  onChange={(event) => changePayment('documentNumber', event.target.value)}
                  placeholder="VD: PC-2026-001"
                />
              </label>
              {paymentForm.method === 'bank_transfer' && (
                <label>
                  Mã giao dịch ngân hàng *
                  <input
                    required
                    maxLength="120"
                    value={paymentForm.transactionRef}
                    onChange={(event) => changePayment('transactionRef', event.target.value)}
                    placeholder="Mã giao dịch trên sao kê"
                  />
                </label>
              )}
              <label className="form-wide">
                Ghi chú bổ sung
                <input
                  maxLength="500"
                  value={paymentForm.note}
                  onChange={(event) => changePayment('note', event.target.value)}
                />
              </label>
              <div className="form-actions form-wide">
                <button className="button button-primary" disabled={saving}>
                  {saving ? 'Đang ghi sổ...' : 'Xác nhận đã chi tiền'}
                </button>
              </div>
            </form>
          </section>
        )}

        {/* Sổ lịch sử chi thực tế trong tháng */}
        <section className="finance-panel">
          <div className="finance-panel-header">
            <div className="finance-panel-title">
              <p className="card-kicker">SỔ CHI VẬN HÀNH ĐÃ GHI NHẬN</p>
              <h2>
                {state.summary.count} chứng từ đã thực chi trong Tháng {monthDisplay}
              </h2>
              <p>Đối chiếu đầy đủ ngày chi, đơn vị nhận, số tiền và mã chứng từ phê duyệt trong hệ thống.</p>
            </div>
          </div>

          {state.rows.some((item) => !item.approvalRequestId) && (
            <p className="accounting-legacy-note" style={{ marginTop: 14 }}>
              Lưu ý: Có chứng từ cũ nhập trước khi áp dụng quy trình duyệt điện tử; cần đối chiếu chứng từ giấy lưu tại phòng Kế toán.
            </p>
          )}

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ngày chi</th>
                  <th>Nhóm & Nội dung chi</th>
                  <th>Đơn vị / Người nhận</th>
                  <th>Số tiền đã chi</th>
                  <th>Số chứng từ & Căn cứ</th>
                  <th>Người ghi sổ</th>
                </tr>
              </thead>
              <tbody>
                {state.rows.map((item) => (
                  <tr key={item._id}>
                    <td>
                      <strong>
                        {formatVietnamDate(item.paidAt)}
                      </strong>
                    </td>
                    <td>
                      <div className="finance-student-cell">
                        <strong>{CATEGORIES[item.category] || item.category}</strong>
                        <span>{item.description}</span>
                      </div>
                    </td>
                    <td>
                      <strong>{item.payee}</strong>
                    </td>
                    <td>
                      <span className="finance-money debt">{money(item.amount)}</span>
                    </td>
                    <td>
                      <div className="finance-student-cell">
                        <strong>{item.documentNumber}</strong>
                        <span>
                          {item.approvalReference}
                          {item.transactionRef ? ` · GD: ${item.transactionRef}` : ''}
                          {!item.approvalRequestId ? ' · Chứng từ nhập thủ công' : ' · Đã duyệt trên hệ thống'}
                        </span>
                      </div>
                    </td>
                    <td>{item.recordedByName}</td>
                  </tr>
                ))}
                {!state.rows.length && (
                  <tr>
                    <td colSpan="6" className="history-empty">
                      {state.loading ? 'Đang tải dữ liệu sổ chi...' : `Chưa phát sinh chứng từ chi nào trong Tháng ${monthDisplay}.`}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {state.summary.count > 0 && (
            <div className="finance-pagination">
              <span>
                Trang <strong>{page}</strong> / {state.totalPages}
              </span>
              <div>
                <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  ‹ Trang trước
                </button>
                <button type="button" disabled={page >= state.totalPages} onClick={() => setPage(page + 1)}>
                  Trang sau ›
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
