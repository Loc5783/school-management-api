import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import {
  addBulkInvoiceItem,
  adjustInvoice,
  cancelInvoice,
  createClassInvoices,
  createRefundRequest,
  previewClassInvoices,
  getDebtReport,
  getFinanceClassrooms,
  getFinanceReport,
  getInvoiceAdjustments,
  getInvoices,
  getPayments,
  getReceipt,
  getRefundRequests,
  payRefundRequest,
  recordPayment,
  reviewRefundRequest,
  sendDebtReminders,
  exportInvoices,
  exportFeeSchedules,
  exportDebts,
  exportPayments
} from '../api/finance';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import FeeSchedulePanel from '../components/FeeSchedulePanel';
import FinanceExcelImportModal from '../components/FinanceExcelImportModal';
import { generateClientId, getStoredUser } from '../utils/storage';

const currentPeriod = () => {
  const d = new Date();
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
};

const priorPeriodOf = (periodStr) => {
  if (!/^(0[1-9]|1[0-2])-\d{4}$/.test(String(periodStr || ''))) return '';
  const [mm, yyyy] = String(periodStr).split('-').map(Number);
  const prevMonth = mm === 1 ? 12 : mm - 1;
  const prevYear = mm === 1 ? yyyy - 1 : yyyy;
  return `${String(prevMonth).padStart(2, '0')}-${prevYear}`;
};

const periodToMonthInput = (periodStr) => {
  if (!/^(0[1-9]|1[0-2])-\d{4}$/.test(String(periodStr || ''))) return '';
  const [mm, yyyy] = String(periodStr).split('-');
  return `${yyyy}-${mm}`;
};

const monthInputToPeriod = (monthVal) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(monthVal || ''))) return '';
  const [yyyy, mm] = String(monthVal).split('-');
  return `${mm}-${yyyy}`;
};

const initialFinanceView = () => {
  const params = new URLSearchParams(window.location.search);
  const requestedTab = params.get('tab');
  const requestedPeriod = params.get('period');
  return {
    tab: ['invoices', 'refunds', 'schedules', 'create', 'debts', 'report'].includes(requestedTab) ? requestedTab : 'invoices',
    period: /^(0[1-9]|1[0-2])-\d{4}$/.test(requestedPeriod || '') ? requestedPeriod : currentPeriod()
  };
};

const money = (value) => new Intl.NumberFormat('vi-VN').format(value || 0) + ' đ';
const statusText = { unpaid: 'Chưa thu', partial: 'Thu một phần', paid: 'Đã thu đủ', cancelled: 'Đã hủy' };
const adjustmentText = { discount: 'Giảm trừ', surcharge: 'Thu thêm', refund: 'Hoàn tiền' };
const dateText = (value) => (value ? new Date(value).toLocaleDateString('vi-VN') : '—');
const schoolToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const emptyAdjustment = () => ({ type: 'discount', amount: '', reason: '', paidDate: schoolToday(), method: 'bank_transfer', transactionRef: '', documentNumber: '' });

export default function FinanceManagement() {
  const role = getStoredUser().role;
  const canCancel = ['admin', 'principal'].includes(role);
  const canManageInvoices = ['admin', 'accountant'].includes(role);
  const canCollect = canManageInvoices;
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const validTabs = ['invoices', 'refunds', 'schedules', 'create', 'debts', 'report'];
  const resolvedTab = requestedTab && validTabs.includes(requestedTab) ? requestedTab : 'invoices';
  const tab = !canManageInvoices && ['create', 'schedules'].includes(resolvedTab) ? 'invoices' : resolvedTab;

  const changeTab = (key) => {
    const nextParams = new URLSearchParams(searchParams);
    if (key === 'invoices') {
      nextParams.delete('tab');
    } else {
      nextParams.set('tab', key);
    }
    setSearchParams(nextParams);
  };

  const [classrooms, setClassrooms] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [invoicePagination, setInvoicePagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [debts, setDebts] = useState([]);
  const [debtSummary, setDebtSummary] = useState({ totalDebt: 0, overdueDebt: 0 });
  const [report, setReport] = useState(null);
  const [debtPagination, setDebtPagination] = useState({ page: 1, total: 0, totalPages: 1 });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [importModal, setImportModal] = useState(null);
  const [payment, setPayment] = useState(null);
  const [payments, setPayments] = useState([]);
  const [receipt, setReceipt] = useState(null);
  const [invoiceDetail, setInvoiceDetail] = useState(null);
  const [paymentError, setPaymentError] = useState('');
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [bulkItem, setBulkItem] = useState(null);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [invoicePreview, setInvoicePreview] = useState(null);
  const [studentCreditOverrides, setStudentCreditOverrides] = useState({});
  const [issuingInvoices, setIssuingInvoices] = useState(false);
  const [adjustment, setAdjustment] = useState(null);
  const [adjustments, setAdjustments] = useState([]);
  const [adjustmentForm, setAdjustmentForm] = useState(emptyAdjustment);
  const [refundRequests, setRefundRequests] = useState([]);
  const [refundQueue, setRefundQueue] = useState([]);
  const [refundReviewNote, setRefundReviewNote] = useState('');
  const adjustmentKey = useRef(null);
  const [adjustmentSubmitting, setAdjustmentSubmitting] = useState(false);
  const changeAdjustment = (changes) => {
    adjustmentKey.current = null;
    setAdjustmentForm((current) => ({ ...current, ...changes }));
  };

  const [filters, setFilters] = useState(() => ({
    period: initialFinanceView().period,
    classroomId: '',
    status: '',
    search: '',
    page: 1,
    debtPage: 1
  }));

  const [form, setForm] = useState(() => {
    const initPeriod = currentPeriod();
    return {
      classroomId: '',
      applyToAll: false,
      period: initPeriod,
      tuitionBase: '',
      mealFee: '0',
      busFee: '0',
      extraFee: '0',
      additionalItems: [],
      discount: '0',
      dueDate: new Date(new Date().getFullYear(), new Date().getMonth() + 1, 5).toISOString().slice(0, 10),
      note: '',
      deductPriorMeal: true,
      creditPeriod: priorPeriodOf(initPeriod),
      dailyMealCreditRate: ''
    };
  });

  const handleExportInvoices = async (customParams) => {
    if (exporting) return;
    setExporting(true);
    setError('');
    try {
      await exportInvoices(customParams || filters);
    } catch (err) {
      setError(err.message || 'Không thể xuất Excel hóa đơn.');
    } finally {
      setExporting(false);
    }
  };

  const handleExportSchedules = async () => {
    if (exporting) return;
    setExporting(true);
    setError('');
    try {
      await exportFeeSchedules(filters.period);
    } catch (err) {
      setError(err.message || 'Không thể xuất Excel mức thu.');
    } finally {
      setExporting(false);
    }
  };

  const handleExportDebts = async () => {
    if (exporting) return;
    setExporting(true);
    setError('');
    try {
      await exportDebts({ period: filters.period, classroomId: filters.classroomId });
    } catch (err) {
      setError(err.message || 'Không thể xuất Excel công nợ.');
    } finally {
      setExporting(false);
    }
  };

  const handleExportPayments = async () => {
    if (exporting || !payment?.invoice?._id) return;
    setExporting(true);
    setError('');
    try {
      await exportPayments({ invoiceId: payment.invoice._id });
    } catch (err) {
      setError(err.message || 'Không thể xuất Excel lịch sử thu tiền.');
    } finally {
      setExporting(false);
    }
  };

  const loadRefundQueue = useCallback(async () => {
    try {
      const result = await getRefundRequests();
      setRefundQueue(result.data.data || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể tải danh sách yêu cầu hoàn tiền.');
    }
  }, []);

  useEffect(() => {
    if (tab === 'refunds') {
      const timer = window.setTimeout(loadRefundQueue, 0);
      return () => window.clearTimeout(timer);
    }
  }, [tab, loadRefundQueue]);

  const load = useCallback(async (nextFilters = filters) => {
    setLoading(true);
    setError('');
    try {
      const [classRes, invoiceRes, debtRes, reportRes] = await Promise.all([
        getFinanceClassrooms(),
        getInvoices({ ...nextFilters, limit: 20 }),
        getDebtReport({ period: nextFilters.period, classroomId: nextFilters.classroomId, page: nextFilters.debtPage, limit: 10 }),
        getFinanceReport(nextFilters.period).catch(() => ({ data: { data: null } }))
      ]);
      const loadedInvoices = invoiceRes.data.data || [];
      setClassrooms(classRes.data.data || []);
      setInvoices(loadedInvoices);
      setInvoicePagination(invoiceRes.data.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 });
      setDebts(debtRes.data.data || []);
      setDebtSummary(debtRes.data.summary || { totalDebt: 0, overdueDebt: 0 });
      setDebtPagination(debtRes.data.pagination || { page: 1, total: 0, totalPages: 1 });
      setReport(reportRes.data?.data || null);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể tải dữ liệu tài chính.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const changePage = (page) => setFilters((current) => ({ ...current, page }));
  const changeDebtPage = (debtPage) => setFilters((current) => ({ ...current, debtPage }));

  const baseInvoicePayload = () => ({
    classroomId: form.applyToAll ? undefined : form.classroomId,
    applyToAll: form.applyToAll,
    period: form.period,
    tuitionBase: Number(form.tuitionBase),
    mealFee: Number(form.mealFee),
    busFee: Number(form.busFee),
    extraFee: Number(form.extraFee),
    additionalItems: form.additionalItems.map((item) => ({ name: item.name, amount: Number(item.amount) })),
    discount: Number(form.discount),
    dueDate: form.dueDate,
    note: form.note,
    deductPriorMeal: form.deductPriorMeal !== false,
    creditPeriod: form.deductPriorMeal !== false ? (form.creditPeriod || priorPeriodOf(form.period)) : '',
    ...(form.deductPriorMeal !== false && Number(form.dailyMealCreditRate) > 0
      ? { dailyMealCreditRate: Number(form.dailyMealCreditRate) }
      : {})
  });

  const invoiceFingerprint = JSON.stringify(baseInvoicePayload());
  const activePreview = invoicePreview?.fingerprint === invoiceFingerprint ? invoicePreview.data : null;

  // Tính toán trực tiếp tổng tiền sau khi Kế toán gõ điều chỉnh từng học sinh trên bảng Xem trước
  const livePreviewSummary = useMemo(() => {
    if (!activePreview) return null;
    const perStudent = Number(activePreview.perStudent || 0);
    const rows = (activePreview.studentCredits || []).map((row) => {
      const sid = String(row.studentId);
      const hasOverride = Object.prototype.hasOwnProperty.call(studentCreditOverrides, sid) && studentCreditOverrides[sid] !== '';
      const rawDeduction = hasOverride ? Number(studentCreditOverrides[sid]) : Number(row.appliedDeduction || 0);
      const safeDeduction = Number.isFinite(rawDeduction) && rawDeduction >= 0
        ? Math.min(perStudent, Math.round(rawDeduction))
        : 0;
      const finalTotal = Math.max(0, perStudent - safeDeduction);
      return {
        ...row,
        hasOverride,
        effectiveDeduction: safeDeduction,
        effectiveTotal: finalTotal
      };
    });
    const totalAmount = rows.length
      ? rows.reduce((sum, r) => sum + r.effectiveTotal, 0)
      : Number(activePreview.totalAmount || 0);
    const totalDeduction = rows.reduce((sum, r) => sum + r.effectiveDeduction, 0);
    return { rows, totalAmount, totalDeduction };
  }, [activePreview, studentCreditOverrides]);

  const submitInvoices = async (event) => {
    event.preventDefault();
    if (issuingInvoices) return;
    setError('');
    setNotice('');
    setIssuingInvoices(true);
    try {
      const cleanOverrides = {};
      for (const [sid, val] of Object.entries(studentCreditOverrides)) {
        if (val !== '' && Number.isFinite(Number(val)) && Number(val) >= 0) {
          cleanOverrides[sid] = Math.round(Number(val));
        }
      }
      const payload = {
        ...baseInvoicePayload(),
        ...(Object.keys(cleanOverrides).length > 0 ? { studentCreditOverrides: cleanOverrides } : {})
      };

      if (!activePreview) {
        const result = await previewClassInvoices(payload);
        setStudentCreditOverrides({});
        setInvoicePreview({ fingerprint: invoiceFingerprint, data: result.data.data });
        setNotice('Đã tạo bản xem trước học phí & đối soát ngày nghỉ có phép kỳ trước. Bạn có thể chỉnh trực tiếp số tiền trừ từng bé nếu cần rồi bấm Xác nhận lập hóa đơn.');
        return;
      }
      if (!activePreview.canCreate) {
        setError('Không thể lập hóa đơn: kỳ này đã có hóa đơn hoặc không có học sinh đang theo học.');
        return;
      }
      const displayTotal = livePreviewSummary ? livePreviewSummary.totalAmount : activePreview.totalAmount;
      const accepted = window.confirm(
        `Lập ${activePreview.studentCount} hóa đơn kỳ ${form.period} cho ${activePreview.byClass.length} lớp, tổng phải thu ${money(displayTotal)}?`
      );
      if (!accepted) return;
      const res = await createClassInvoices(payload);
      setInvoicePreview(null);
      setStudentCreditOverrides({});
      setNotice(res.data.message || 'Đã lập hóa đơn học phí.');
      changeTab('invoices');
      await load();
    } catch (err) {
      setInvoicePreview(null);
      setError(err.response?.data?.message || 'Không thể xem trước hoặc lập hóa đơn. Vui lòng thử lại.');
    } finally {
      setIssuingInvoices(false);
    }
  };

  const addAdditionalItem = () => setForm((current) => ({ ...current, additionalItems: [...current.additionalItems, { name: '', amount: '' }] }));
  const updateAdditionalItem = (index, key, value) =>
    setForm((current) => ({
      ...current,
      additionalItems: current.additionalItems.map((item, itemIndex) => (itemIndex === index ? { ...item, [key]: value } : item))
    }));
  const removeAdditionalItem = (index) =>
    setForm((current) => ({
      ...current,
      additionalItems: current.additionalItems.filter((_, itemIndex) => itemIndex !== index)
    }));

  const openBulkItem = () => setBulkItem({ period: filters.period, classroomId: filters.classroomId, name: '', amount: '', reason: '' });
  const submitBulkItem = async (event) => {
    event.preventDefault();
    if (bulkSubmitting) return;
    if (!window.confirm(`Thêm khoản “${bulkItem.name}” vào tất cả hóa đơn chưa hủy của ${bulkItem.classroomId ? 'lớp đã chọn' : 'toàn bộ các lớp'} trong kỳ ${bulkItem.period}?`)) return;
    setBulkSubmitting(true);
    try {
      const res = await addBulkInvoiceItem({ ...bulkItem, amount: Number(bulkItem.amount) });
      setNotice(res.data.message || 'Đã bổ sung khoản thu.');
      setBulkItem(null);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể bổ sung khoản thu hàng loạt.');
    } finally {
      setBulkSubmitting(false);
    }
  };

  const openPayment = async (invoice) => {
    setPaymentError('');
    setPayment({ invoice, amount: Math.max(0, invoice.totalAmount - invoice.paidAmount), method: 'cash', txnRef: '', note: '', idempotencyKey: generateClientId() });
    try {
      const res = await getPayments(invoice._id);
      setPayments(res.data.data || []);
    } catch {
      setPayments([]);
    }
  };

  const changePayment = (key, value) => {
    setPaymentError('');
    setPayment((current) => ({ ...current, [key]: value, ...(key === 'method' ? { txnRef: '' } : {}), idempotencyKey: generateClientId() }));
  };

  const submitPayment = async (event) => {
    event.preventDefault();
    if (paymentSubmitting) return;
    setPaymentSubmitting(true);
    setPaymentError('');
    try {
      const res = await recordPayment({ invoiceId: payment.invoice._id, amount: Number(payment.amount), method: payment.method, txnRef: payment.txnRef.trim(), note: payment.note }, payment.idempotencyKey);
      setNotice(res.data.message || 'Đã ghi nhận thanh toán.');
      setPayment(null);
      await load();
    } catch (err) {
      setPaymentError(
        err.response?.data?.message ||
          (err.request ? 'Chưa rõ yêu cầu đã được ghi nhận hay chưa. Giữ nguyên thông tin và bấm thử lại; hệ thống dùng cùng mã yêu cầu để tránh thu trùng.' : 'Không thể ghi nhận thu tiền.')
      );
    } finally {
      setPaymentSubmitting(false);
    }
  };

  const openReceipt = async (paymentId) => {
    try {
      const res = await getReceipt(paymentId);
      setReceipt(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể lấy biên lai.');
    }
  };

  const refreshAdjustment = async (invoiceId) => {
    const [history, requests] = await Promise.all([getInvoiceAdjustments(invoiceId), getRefundRequests(invoiceId)]);
    setAdjustments(history.data.data || []);
    setRefundRequests(requests.data.data || []);
  };

  const openAdjustment = async (invoice) => {
    setAdjustment(invoice);
    setError('');
    setAdjustmentForm(emptyAdjustment());
    setRefundReviewNote('');
    try {
      await refreshAdjustment(invoice._id);
    } catch {
      setAdjustments([]);
      setRefundRequests([]);
      setError('Không thể tải lịch sử điều chỉnh/hoàn tiền.');
    }
  };

  const submitAdjustment = async (event) => {
    event.preventDefault();
    if (adjustmentSubmitting) return;
    setAdjustmentSubmitting(true);
    setError('');
    try {
      const result =
        adjustmentForm.type === 'refund'
          ? await createRefundRequest({ invoiceId: adjustment._id, amount: Number(adjustmentForm.amount), reason: adjustmentForm.reason })
          : await adjustInvoice(adjustment._id, { type: adjustmentForm.type, amount: Number(adjustmentForm.amount), reason: adjustmentForm.reason });
      setNotice(result.data.message || 'Đã ghi nhận yêu cầu.');
      await refreshAdjustment(adjustment._id);
      setAdjustmentForm(emptyAdjustment());
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể lưu điều chỉnh.');
    } finally {
      setAdjustmentSubmitting(false);
    }
  };

  const reviewRefund = async (request, decision) => {
    if (adjustmentSubmitting) return;
    setAdjustmentSubmitting(true);
    setError('');
    try {
      const result = await reviewRefundRequest(request._id, decision, refundReviewNote.trim());
      setNotice(result.data.message);
      setRefundReviewNote('');
      await refreshAdjustment(adjustment._id);
      await loadRefundQueue();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể xử lý yêu cầu.');
    } finally {
      setAdjustmentSubmitting(false);
    }
  };

  const payRefund = async (request) => {
    if (adjustmentSubmitting) return;
    setAdjustmentSubmitting(true);
    setError('');
    try {
      if (!adjustmentKey.current) adjustmentKey.current = generateClientId();
      const result = await payRefundRequest(
        request._id,
        { paidDate: adjustmentForm.paidDate, method: adjustmentForm.method, transactionRef: adjustmentForm.transactionRef, documentNumber: adjustmentForm.documentNumber },
        adjustmentKey.current
      );
      setNotice(result.data.message);
      adjustmentKey.current = null;
      await refreshAdjustment(adjustment._id);
      await loadRefundQueue();
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể ghi chi hoàn tiền.');
    } finally {
      setAdjustmentSubmitting(false);
    }
  };

  const [cancellingId, setCancellingId] = useState('');
  const [remindingDebts, setRemindingDebts] = useState(false);

  const handleCancel = async (invoice) => {
    if (cancellingId) return;
    const reason = window.prompt(`Nhập lý do hủy hóa đơn của ${invoice.studentName}:`);
    if (reason === null) return;
    setCancellingId(invoice._id);
    try {
      const res = await cancelInvoice(invoice._id, reason);
      setNotice(res.data.message || 'Đã hủy hóa đơn.');
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể hủy hóa đơn.');
    } finally {
      setCancellingId('');
    }
  };

  const invoiceLines = (invoice) =>
    [
      ['Học phí chính', invoice.tuitionBase],
      ['Tiền ăn', invoice.mealFee],
      ['Tiền xe', invoice.busFee],
      ['Khoản thu khác (cũ)', invoice.extraFee],
      ...(invoice.additionalItems || []).map((item) => [item.name, item.amount]),
      ['Giảm trừ / Khấu trừ tiền ăn', invoice.discount ? -invoice.discount : 0]
    ].filter(([, amount]) => Number(amount) !== 0);

  const remindDebts = async (overdueOnly) => {
    if (!debtSummary.invoices || remindingDebts) return;
    if (!window.confirm(`Gửi nhắc ${overdueOnly ? 'các khoản quá hạn' : 'toàn bộ công nợ'} kỳ ${filters.period} cho phụ huynh đã liên kết? Mỗi khoản chỉ được nhắc một lần trong ngày.`)) return;
    setRemindingDebts(true);
    try {
      const res = await sendDebtReminders({ period: filters.period, classroomId: filters.classroomId, overdueOnly });
      setNotice(`${res.data.message}${res.data.data?.unlinkedInvoices ? ` ${res.data.data.unlinkedInvoices} hóa đơn chưa có phụ huynh liên kết nên không gửi được.` : ''}`);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể gửi nhắc nợ.');
    } finally {
      setRemindingDebts(false);
    }
  };

  return (
    <AppShell title="Tài chính học phí" subtitle="Lập học phí đầu tháng (tự động trừ lùi tiền ăn nghỉ có phép tháng trước), thu tiền và theo dõi công nợ.">
      {error && <div className="form-error">{error}</div>}
      {notice && <div className="form-success">{notice}</div>}

      <section className="content-card timekeeping-hub">
        <div className="timekeeping-hub-tabs">
          {[
            ['invoices', 'Hóa đơn học phí'],
            ['create', 'Lập học phí đầu tháng'],
            ['schedules', 'Thiết lập mức thu mẫu'],
            ['debts', 'Công nợ'],
            ['refunds', 'Duyệt hoàn tiền'],
            ['report', 'Báo cáo kỳ thu']
          ]
            .filter(([key]) => canManageInvoices || !['schedules', 'create'].includes(key))
            .map(([key, label]) => (
              <button key={key} className={tab === key ? 'active' : ''} onClick={() => changeTab(key)}>
                {label}
              </button>
            ))}
        </div>
      </section>

      {tab === 'refunds' && (
        <section className="content-card student-list-card">
          <div className="list-toolbar">
            <div>
              <p className="card-kicker">HOÀN TIỀN HỌC PHÍ</p>
              <h2>Yêu cầu chờ xử lý</h2>
              <p>Kỳ hóa đơn có thể đã chốt; khoản hoàn chỉ ghi vào tháng thực chi sau khi được duyệt.</p>
            </div>
            <button type="button" className="button button-secondary" onClick={loadRefundQueue}>Làm mới</button>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Học sinh · lớp</th><th>Kỳ hóa đơn</th><th>Số tiền</th><th>Người đề nghị</th><th>Trạng thái</th><th></th></tr>
              </thead>
              <tbody>
                {refundQueue.map((request) => (
                  <tr key={request._id}>
                    <td>{request.invoice?.studentName || 'Hóa đơn không còn tồn tại'} · {request.invoice?.className || ''}</td>
                    <td>{request.invoice?.period || '—'}</td>
                    <td>{money(request.amount)}</td>
                    <td>{request.requestedByName}</td>
                    <td>{request.status === 'pending' ? 'Chờ duyệt' : 'Đã duyệt, chờ chi'}</td>
                    <td>
                      <button type="button" className="button button-secondary" onClick={() => openAdjustment({ _id: request.invoiceId, studentName: request.invoice?.studentName || 'Hóa đơn', period: request.invoice?.period || '' })}>
                        Mở yêu cầu
                      </button>
                    </td>
                  </tr>
                ))}
                {!refundQueue.length && <tr><td colSpan="6" className="history-empty">Không có yêu cầu đang chờ.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'schedules' && canManageInvoices && (
        <>
          <section className="content-card student-list-card">
            <div className="list-toolbar">
              <div><p className="card-kicker">MỨC THU</p><h2>Thiết lập mức thu mẫu theo tháng</h2></div>
              <div className="classroom-actions">
                <button type="button" className="button button-secondary" onClick={() => setImportModal('schedules')}><Icon name="upload" size={16} />Nhập Excel</button>
                <button type="button" className="button button-secondary" onClick={handleExportSchedules} disabled={exporting}><Icon name="download" size={16} />{exporting ? 'Đang xuất...' : 'Xuất Excel'}</button>
              </div>
            </div>
            <div className="student-filter-grid">
              <label>
                Chọn tháng thu
                <input
                  type="month"
                  value={periodToMonthInput(filters.period)}
                  onChange={(event) => {
                    const nextPeriod = monthInputToPeriod(event.target.value);
                    if (nextPeriod) setFilters({ ...filters, period: nextPeriod, page: 1, debtPage: 1 });
                  }}
                />
              </label>
            </div>
          </section>
          {/^(0[1-9]|1[0-2])-\d{4}$/.test(filters.period) ? (
            <FeeSchedulePanel
              period={filters.period}
              classrooms={classrooms}
              onUse={(item) => {
                setForm((prev) => ({
                  ...prev,
                  classroomId: item.classroomId || '',
                  applyToAll: !item.classroomId,
                  period: item.period,
                  creditPeriod: priorPeriodOf(item.period),
                  tuitionBase: String(item.tuitionBase),
                  mealFee: String(item.mealFee),
                  busFee: String(item.busFee),
                  extraFee: String(item.extraFee),
                  additionalItems: (item.additionalItems || []).map(({ name, amount }) => ({ name, amount: String(amount) })),
                  discount: String(item.discount),
                  dueDate: item.dueDate.slice(0, 10),
                  note: item.note || ''
                }));
                changeTab('create');
                setNotice(`Đã nạp mức thu ${item.classroomName || 'tất cả lớp'}. Bấm Xem trước để hệ thống đối soát ngày nghỉ có phép kỳ trước.`);
              }}
            />
          ) : (
            <div className="form-error">Vui lòng chọn tháng thu hợp lệ.</div>
          )}
        </>
      )}

      {tab === 'invoices' && (
        <section className="content-card student-list-card">
          <div className="list-toolbar">
            <div><p className="card-kicker">HÓA ĐƠN HỌC PHÍ</p><h2>Danh sách thu theo tháng ({filters.period})</h2></div>
            <div className="classroom-actions">
              <button type="button" className="button button-secondary" onClick={() => load()} disabled={loading}><Icon name="refresh" size={16} />Làm mới</button>
              {canManageInvoices && <button type="button" className="button button-secondary" onClick={() => setImportModal('invoices')}><Icon name="upload" size={16} />Nhập Excel</button>}
              <button type="button" className="button button-secondary" onClick={() => handleExportInvoices()} disabled={exporting}><Icon name="download" size={16} />{exporting ? 'Đang xuất...' : 'Xuất Excel'}</button>
              {canManageInvoices && <button type="button" className="button button-primary" onClick={openBulkItem}><Icon name="plus" size={16} />Thêm khoản chung</button>}
            </div>
          </div>
          <div className="student-filter-grid">
            <label>
              Tháng thu
              <input
                type="month"
                value={periodToMonthInput(filters.period)}
                onChange={(e) => {
                  const nextPeriod = monthInputToPeriod(e.target.value);
                  if (nextPeriod) setFilters({ ...filters, period: nextPeriod, page: 1, debtPage: 1 });
                }}
              />
            </label>
            <label>
              Lớp
              <select value={filters.classroomId} onChange={(e) => setFilters({ ...filters, classroomId: e.target.value, page: 1, debtPage: 1 })}>
                <option value="">Tất cả lớp</option>
                {classrooms.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
              </select>
            </label>
            <label>
              Trạng thái
              <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value, page: 1 })}>
                <option value="">Tất cả</option>
                {Object.entries(statusText).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label>
              Tìm học sinh
              <input value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value, page: 1 })} placeholder="Tên học sinh..." />
            </label>
          </div>
          {loading ? (
            <div className="inline-loader"><span className="loading-orb" />Đang tải...</div>
          ) : (
            <>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Học sinh</th><th>Kỳ</th><th>Phải thu</th><th>Đã thu</th><th>Còn nợ</th><th>Trạng thái</th><th>Thao tác</th></tr>
                  </thead>
                  <tbody>
                    {invoices.length ? invoices.map((item) => (
                      <tr key={item._id}>
                        <td>
                          <strong>{item.studentName}</strong>
                          <small>{item.className}{item.additionalItems?.length ? ` · ${item.additionalItems.length} khoản thu thêm` : ''}</small>
                        </td>
                        <td>{item.period}</td>
                        <td>{money(item.totalAmount)}</td>
                        <td>{money(item.paidAmount)}</td>
                        <td>{money(item.totalAmount - item.paidAmount)}</td>
                        <td>
                          <span className={`student-status ${item.status === 'paid' ? 'enrolled' : item.status === 'partial' ? 'temporarily_absent' : 'withdrawn'}`}>
                            {statusText[item.status]}
                          </span>
                        </td>
                        <td>
                          <div className="classroom-actions">
                            <button className="button button-secondary" onClick={() => setInvoiceDetail(item)}>Chi tiết</button>
                            {item.status !== 'cancelled' && (
                              <button className="button button-secondary" onClick={() => openAdjustment(item)}>
                                {canManageInvoices ? 'Điều chỉnh' : 'Lịch sử / Duyệt hoàn'}
                              </button>
                            )}
                            {canCollect && item.status !== 'paid' && item.status !== 'cancelled' && (
                              <button className="button button-primary" onClick={() => openPayment(item)}>Thu tiền</button>
                            )}
                            {canCancel && item.status === 'unpaid' && (
                              <button
                                className="button button-danger"
                                disabled={Boolean(cancellingId)}
                                aria-busy={cancellingId === item._id}
                                onClick={() => handleCancel(item)}
                              >
                                {cancellingId === item._id ? 'Đang hủy...' : 'Hủy'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )) : (
                      <tr><td colSpan="7" className="history-empty">Chưa có hóa đơn phù hợp trong tháng {filters.period}.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="finance-pagination">
                <span>
                  Hiển thị {invoices.length ? (invoicePagination.page - 1) * invoicePagination.limit + 1 : 0}–{Math.min(invoicePagination.page * invoicePagination.limit, invoicePagination.total)} / {invoicePagination.total} hóa đơn
                </span>
                <div>
                  <button disabled={invoicePagination.page <= 1} onClick={() => changePage(invoicePagination.page - 1)}>‹ Trước</button>
                  <span>Trang {invoicePagination.page}/{invoicePagination.totalPages || 1}</span>
                  <button disabled={invoicePagination.page >= invoicePagination.totalPages} onClick={() => changePage(invoicePagination.page + 1)}>Sau ›</button>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {tab === 'create' && canManageInvoices && (
        <section className="content-card student-form">
          <div className="card-heading">
            <div>
              <p className="card-kicker">LẬP HỌC PHÍ ĐẦU THÁNG</p>
              <h2>Tạo hóa đơn học phí & tự động trừ tiền ăn nghỉ có phép</h2>
            </div>
          </div>
          <form className="student-form-grid" onSubmit={submitInvoices}>
            <label>
              Lớp áp dụng *
              <select
                value={form.applyToAll ? '__all__' : form.classroomId}
                onChange={(e) => {
                  setStudentCreditOverrides({});
                  setForm({ ...form, applyToAll: e.target.value === '__all__', classroomId: e.target.value === '__all__' ? '' : e.target.value });
                }}
                required
              >
                <option value="">Chọn lớp</option>
                <option value="__all__">Tất cả lớp đang hoạt động</option>
                {classrooms.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
              </select>
              <small>{form.applyToAll ? 'Áp dụng cho toàn bộ học sinh đang theo học ở tất cả lớp.' : 'Chỉ tạo hóa đơn cho học sinh đang theo học của lớp đã chọn.'}</small>
            </label>

            <label>
              Tháng thu học phí *
              <input
                type="month"
                value={periodToMonthInput(form.period)}
                onChange={(e) => {
                  const nextPeriod = monthInputToPeriod(e.target.value);
                  if (!nextPeriod) return;
                  setStudentCreditOverrides({});
                  setForm((prev) => ({
                    ...prev,
                    period: nextPeriod,
                    creditPeriod: priorPeriodOf(nextPeriod)
                  }));
                }}
                required
              />
              <small>Kỳ hóa đơn: <strong>{form.period}</strong></small>
            </label>

            <label>
              Học phí chính (VNĐ) *
              <input type="number" min="0" value={form.tuitionBase} onChange={(e) => setForm({ ...form, tuitionBase: e.target.value })} placeholder="VD: 1500000" required />
            </label>

            <label>
              Tiền ăn trọn tháng (VNĐ)
              <input
                type="number"
                min="0"
                value={form.mealFee}
                onChange={(e) => {
                  setStudentCreditOverrides({});
                  setForm({ ...form, mealFee: e.target.value });
                }}
                placeholder="VD: 880000"
              />
            </label>

            <label>
              Tiền xe đưa đón (VNĐ)
              <input type="number" min="0" value={form.busFee} onChange={(e) => setForm({ ...form, busFee: e.target.value })} />
            </label>

            <label>
              Giảm trừ chung (VNĐ)
              <input type="number" min="0" value={form.discount} onChange={(e) => setForm({ ...form, discount: e.target.value })} />
            </label>

            <label>
              Hạn thanh toán *
              <input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} required />
            </label>

            <div className="form-wide content-card" style={{ padding: '16px 18px', background: '#f8fafc', border: '1px solid #e2e8f0', boxShadow: 'none' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, cursor: 'pointer', marginBottom: form.deductPriorMeal ? '12px' : 0 }}>
                <input
                  type="checkbox"
                  checked={form.deductPriorMeal}
                  onChange={(e) => {
                    setStudentCreditOverrides({});
                    setForm({ ...form, deductPriorMeal: e.target.checked });
                  }}
                />
                Tự động trừ lùi tiền ăn các ngày bé nghỉ có phép của kỳ trước
              </label>

              {form.deductPriorMeal && (
                <div className="student-form-grid" style={{ padding: 0 }}>
                  <label>
                    Tháng điểm danh dùng để trừ tiền ăn
                    <input
                      type="month"
                      value={periodToMonthInput(form.creditPeriod)}
                      onChange={(e) => {
                        const nextCredit = monthInputToPeriod(e.target.value);
                        if (!nextCredit) return;
                        setStudentCreditOverrides({});
                        setForm({ ...form, creditPeriod: nextCredit });
                      }}
                    />
                    <small>Hệ thống đếm số buổi <strong>Nghỉ có phép</strong> trong tháng {form.creditPeriod || 'trước'}.</small>
                  </label>
                  <label>
                    Đơn giá hoàn tiền ăn / 1 ngày nghỉ có phép (VNĐ)
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      value={form.dailyMealCreditRate}
                      onChange={(e) => {
                        setStudentCreditOverrides({});
                        setForm({ ...form, dailyMealCreditRate: e.target.value });
                      }}
                      placeholder={Number(form.mealFee) > 0 ? `Mặc định tự tính: ${new Intl.NumberFormat('vi-VN').format(Math.round(Number(form.mealFee) / 22))} đ/ngày` : 'VD: 35000 hoặc 40000'}
                    />
                    <small>Để trống để tự chia Tiền ăn / 22 ngày, hoặc nhập mức cố định của trường (VD: 35.000đ).</small>
                  </label>
                </div>
              )}
            </div>

            <div className="form-wide invoice-extra-items">
              <div>
                <label>Các khoản thu thêm đầu kỳ (nếu có)</label>
                <small>Ví dụ: Đồng phục, học phẩm, dã ngoại, BHYT.</small>
              </div>
              {form.additionalItems.map((item, index) => (
                <div className="invoice-extra-row" key={index}>
                  <input aria-label={`Tên khoản thu thêm ${index + 1}`} value={item.name} onChange={(e) => updateAdditionalItem(index, 'name', e.target.value)} placeholder="Tên khoản thu, ví dụ: Đồng phục" required />
                  <input aria-label={`Số tiền khoản thu thêm ${index + 1}`} type="number" min="1" value={item.amount} onChange={(e) => updateAdditionalItem(index, 'amount', e.target.value)} placeholder="Số tiền (VNĐ)" required />
                  <button type="button" className="button button-danger" onClick={() => removeAdditionalItem(index)} aria-label={`Xóa khoản thu ${index + 1}`}>Xóa</button>
                </div>
              ))}
              <button type="button" className="button button-secondary invoice-add-item" onClick={addAdditionalItem}>＋ Thêm khoản thu</button>
            </div>

            <label className="form-wide">
              Ghi chú trên phiếu thu
              <textarea value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Nội dung ghi chú chung cho kỳ thu này" />
            </label>

            <div className="form-actions form-wide">
              {activePreview && (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => {
                    setInvoicePreview(null);
                    setStudentCreditOverrides({});
                  }}
                  disabled={issuingInvoices}
                >
                  Đặt lại xem trước
                </button>
              )}
              <button className="button button-primary" disabled={issuingInvoices}>
                {issuingInvoices ? 'Đang xử lý...' : activePreview ? 'Xác nhận phát hành hóa đơn' : '1. Xem trước & Đối soát ngày nghỉ'}
              </button>
            </div>
          </form>
        </section>
      )}

      {tab === 'create' && canManageInvoices && activePreview && (
        <section className="content-card student-list-card">
          <div className="card-heading">
            <div>
              <p className="card-kicker">BẢNG ĐỐI SOÁT TRƯỚC KHI PHÁT HÀNH HÓA ĐƠN</p>
              <h2>
                {activePreview.studentCount} học sinh · Tổng thực thu: {money(livePreviewSummary ? livePreviewSummary.totalAmount : activePreview.totalAmount)}
              </h2>
              <p>
                Mức chuẩn trước khấu trừ: {money(activePreview.perStudent)} / HS
                {activePreview.dailyMealCreditRate > 0 ? ` · Đơn giá hoàn ăn kỳ ${activePreview.mealCreditPeriod}: ${money(activePreview.dailyMealCreditRate)}/ngày` : ''}
                {livePreviewSummary?.totalDeduction > 0 ? ` · Tổng trừ tiền ăn: −${money(livePreviewSummary.totalDeduction)}` : ''}
              </p>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Lớp</th><th>Học sinh đang học</th><th>Đã có hóa đơn kỳ này</th></tr>
              </thead>
              <tbody>
                {activePreview.byClass.map((item) => (
                  <tr key={item.classroomId}>
                    <td><strong>{item.name}</strong></td>
                    <td>{item.studentCount}</td>
                    <td>{item.existingCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {livePreviewSummary?.rows?.length > 0 && (
            <>
              <div style={{ padding: '16px 24px 6px' }}>
                <h3 style={{ margin: 0, fontSize: '15px' }}>Chi tiết tiền ăn trừ lùi & số phải thu từng học sinh (có thể sửa tay nếu cần)</h3>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Học sinh</th>
                      <th>Lớp</th>
                      <th>Nghỉ có phép ({activePreview.mealCreditPeriod || 'kỳ trước'})</th>
                      <th>Số tiền trừ tiền ăn (VNĐ)</th>
                      <th>Thành tiền phải thu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {livePreviewSummary.rows.map((row) => {
                      const sid = String(row.studentId);
                      const inputVal = Object.prototype.hasOwnProperty.call(studentCreditOverrides, sid)
                        ? studentCreditOverrides[sid]
                        : String(row.appliedDeduction || 0);
                      return (
                        <tr key={sid}>
                          <td><strong>{row.fullName}</strong></td>
                          <td>{row.className}</td>
                          <td>
                            {row.absentDays > 0 ? (
                              <span className="student-status temporarily_absent">{row.absentDays} ngày</span>
                            ) : (
                              <span style={{ color: '#64748b' }}>0 ngày</span>
                            )}
                          </td>
                          <td>
                            <input
                              type="number"
                              min="0"
                              max={activePreview.perStudent}
                              step="1000"
                              value={inputVal}
                              onChange={(e) =>
                                setStudentCreditOverrides((prev) => ({
                                  ...prev,
                                  [sid]: e.target.value
                                }))
                              }
                              style={{ width: '145px', padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                            />
                          </td>
                          <td><strong>{money(row.effectiveTotal)}</strong></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <p style={{ padding: '14px 24px 20px', margin: 0 }}>
            {activePreview.canCreate
              ? 'Số liệu đã sẵn sàng. Bấm nút "Xác nhận phát hành hóa đơn" phía trên để lưu chính thức.'
              : 'Không thể lập: lớp trống hoặc đã có hóa đơn trong kỳ này. Hãy kiểm tra lại trước khi tiếp tục.'}
          </p>
        </section>
      )}

      {tab === 'debts' && (
        <section className="content-card student-list-card">
          <div className="card-heading">
            <div>
              <p className="card-kicker">CÔNG NỢ KỲ {filters.period}</p>
              <h2>{money(debtSummary.totalDebt)} cần thu</h2>
              <p>Quá hạn: {money(debtSummary.overdueDebt)}</p>
            </div>
            <div className="classroom-actions">
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                Tháng:
                <input
                  type="month"
                  value={periodToMonthInput(filters.period)}
                  onChange={(e) => {
                    const nextPeriod = monthInputToPeriod(e.target.value);
                    if (nextPeriod) setFilters({ ...filters, period: nextPeriod, page: 1, debtPage: 1 });
                  }}
                />
              </label>
              <button type="button" className="button button-secondary" onClick={handleExportDebts} disabled={exporting}><Icon name="download" size={16} />{exporting ? 'Đang xuất...' : 'Xuất Excel'}</button>
              {canManageInvoices && (
                <>
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={remindingDebts}
                    aria-busy={remindingDebts}
                    onClick={() => remindDebts(false)}
                  >
                    {remindingDebts ? 'Đang gửi nhắc...' : 'Nhắc toàn bộ'}
                  </button>
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={!debtSummary.overdueDebt || remindingDebts}
                    aria-busy={remindingDebts}
                    onClick={() => remindDebts(true)}
                  >
                    {remindingDebts ? 'Đang gửi nhắc...' : 'Nhắc quá hạn'}
                  </button>
                </>
              )}
            </div>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Học sinh</th><th>Kỳ</th><th>Hạn thanh toán</th><th>Còn phải thu</th><th>Trạng thái</th></tr></thead>
              <tbody>
                {debts.length ? debts.map((item) => (
                  <tr key={item._id}>
                    <td><strong>{item.studentName}</strong><small>{item.className}</small></td>
                    <td>{item.period}</td>
                    <td>{dateText(item.dueDate)}</td>
                    <td>{money(item.remainingAmount)}</td>
                    <td><span className={`student-status ${item.overdue ? 'withdrawn' : 'enrolled'}`}>{item.overdue ? 'Quá hạn' : 'Trong hạn'}</span></td>
                  </tr>
                )) : <tr><td colSpan="5" className="history-empty">Không có công nợ trong kỳ {filters.period}.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'debts' && debtPagination.total > 0 && (
        <div className="table-pagination">
          <span>{debtPagination.total} khoản công nợ · Trang {debtPagination.page}/{debtPagination.totalPages}</span>
          <div>
            <button type="button" disabled={debtPagination.page <= 1} onClick={() => changeDebtPage(debtPagination.page - 1)}>‹ Trước</button>
            <button type="button" disabled={debtPagination.page >= debtPagination.totalPages} onClick={() => changeDebtPage(debtPagination.page + 1)}>Sau ›</button>
          </div>
        </div>
      )}

      {tab === 'report' && (report ? (
        <>
          <section className="parent-summary-grid">
            {[
              ['Hóa đơn', report.totalInvoices],
              ['Phải thu', money(report.totalAmount)],
              ['Đã thu', money(report.totalPaid)],
              ['Còn phải thu', money(report.totalRemaining)]
            ].map(([label, value]) => (
              <article key={label}><div><small>{label}</small><strong>{value || 0}</strong></div></article>
            ))}
          </section>
          <section className="content-card student-list-card">
            <div className="card-heading">
              <div><p className="card-kicker">BÁO CÁO THEO LỚP</p><h2>Kỳ thu {report.period || filters.period}</h2></div>
              <div className="classroom-actions">
                <input
                  type="month"
                  value={periodToMonthInput(filters.period)}
                  onChange={(e) => {
                    const nextPeriod = monthInputToPeriod(e.target.value);
                    if (nextPeriod) setFilters({ ...filters, period: nextPeriod, page: 1, debtPage: 1 });
                  }}
                />
                <button type="button" className="button button-secondary" onClick={() => handleExportInvoices({ period: filters.period, format: 'report' })} disabled={exporting}>
                  <Icon name="download" size={16} />{exporting ? 'Đang xuất...' : 'Xuất Excel'}
                </button>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Lớp</th><th>Số hóa đơn</th><th>Phải thu</th><th>Đã thu</th><th>Còn nợ</th><th>Đã thu đủ</th></tr></thead>
                <tbody>
                  {report.byClass?.length ? report.byClass.map((item) => (
                    <tr key={item._id}>
                      <td>{item.className}</td>
                      <td>{item.totalStudents}</td>
                      <td>{money(item.totalAmount)}</td>
                      <td>{money(item.paidAmount)}</td>
                      <td>{money(item.totalAmount - item.paidAmount)}</td>
                      <td>{item.paidCount}/{item.totalStudents}</td>
                    </tr>
                  )) : <tr><td colSpan="6" className="history-empty">Chưa có dữ liệu theo lớp cho kỳ thu này.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <section className="content-card student-list-card">
          <div className="card-heading">
            <div><p className="card-kicker">BÁO CÁO KỲ THU</p><h2>Kỳ thu {filters.period}</h2></div>
          </div>
          <div className="history-empty" style={{ padding: '36px 16px', textAlign: 'center' }}>
            Báo cáo tổng hợp kỳ thu chưa khả dụng trong chế độ vận hành hiện tại hoặc chưa phát sinh hóa đơn. Vui lòng đối soát qua danh sách Hóa đơn học phí.
          </div>
        </section>
      ))}

      {canManageInvoices && bulkItem && createPortal(
        <div className="modal-backdrop">
          <form className="content-card student-form finance-invoice-detail" onSubmit={submitBulkItem}>
            <div className="card-heading">
              <div>
                <p className="card-kicker">BỔ SUNG KHOẢN THU HÀNG LOẠT</p>
                <h2>Thêm vào các hóa đơn đã lập</h2>
                <p>Khoản thu được cộng vào hóa đơn chưa hủy, không tạo hóa đơn mới.</p>
              </div>
              <button type="button" className="button button-secondary" onClick={() => setBulkItem(null)}>Đóng</button>
            </div>
            <div className="student-form-grid">
              <label>
                Tháng thu
                <input
                  type="month"
                  value={periodToMonthInput(bulkItem.period)}
                  onChange={(e) => {
                    const nextPeriod = monthInputToPeriod(e.target.value);
                    if (nextPeriod) setBulkItem({ ...bulkItem, period: nextPeriod });
                  }}
                  required
                />
              </label>
              <label>
                Lớp học
                <select value={bulkItem.classroomId} onChange={(e) => setBulkItem({ ...bulkItem, classroomId: e.target.value })}>
                  <option value="">Tất cả lớp</option>
                  {classrooms.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
                </select>
              </label>
              <label>Tên khoản thu<input value={bulkItem.name} onChange={(e) => setBulkItem({ ...bulkItem, name: e.target.value })} placeholder="Ví dụ: Hội chữ thập đỏ" maxLength="120" required /></label>
              <label>Số tiền / học sinh<input type="number" min="1" value={bulkItem.amount} onChange={(e) => setBulkItem({ ...bulkItem, amount: e.target.value })} placeholder="100000" required /></label>
              <label className="form-wide">Lý do / ghi chú<textarea value={bulkItem.reason} onChange={(e) => setBulkItem({ ...bulkItem, reason: e.target.value })} placeholder="Ví dụ: Thu bổ sung theo thông báo số..." maxLength="1000" /></label>
            </div>
            <div className="form-actions"><button className="button button-primary" disabled={bulkSubmitting}>{bulkSubmitting ? 'Đang bổ sung...' : 'Thêm vào hóa đơn phù hợp'}</button></div>
          </form>
        </div>,
        document.body
      )}

      {/* Modal chỉ xem Chi tiết Hóa đơn (không sửa/xóa -> bấm ra ngoài tắt) */}
      {invoiceDetail && createPortal(
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInvoiceDetail(null);
          }}
        >
          <section className="content-card student-form finance-invoice-detail">
            <div className="card-heading">
              <div>
                <p className="card-kicker">CHI TIẾT HÓA ĐƠN</p>
                <h2>{invoiceDetail.studentName} · {invoiceDetail.period}</h2>
                <p>{invoiceDetail.className}</p>
              </div>
              <button className="button button-secondary" onClick={() => setInvoiceDetail(null)}>Đóng</button>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Khoản thu / giảm trừ</th><th>Số tiền</th></tr></thead>
                <tbody>
                  {invoiceLines(invoiceDetail).map(([name, amount], index) => (
                    <tr key={`${name}-${index}`}>
                      <td>{name}</td>
                      <td className={amount < 0 ? 'finance-amount-discount' : ''}>{amount < 0 ? `− ${money(Math.abs(amount))}` : money(amount)}</td>
                    </tr>
                  ))}
                  <tr className="finance-invoice-total"><td>Tổng phải thu</td><td>{money(invoiceDetail.totalAmount)}</td></tr>
                </tbody>
              </table>
            </div>
            {invoiceDetail.note && <p className="finance-invoice-note"><strong>Ghi chú:</strong> {invoiceDetail.note}</p>}
          </section>
        </div>,
        document.body
      )}

      {payment && createPortal(
        <div className="modal-backdrop">
          <form className="content-card student-form" onSubmit={submitPayment}>
            <div className="card-heading">
              <div>
                <p className="card-kicker">THU TIỀN</p>
                <h2>{payment.invoice.studentName} · {payment.invoice.period}</h2>
                <p>Còn phải thu: {money(payment.invoice.totalAmount - payment.invoice.paidAmount)}</p>
              </div>
              <div className="classroom-actions">
                <button type="button" className="button button-secondary" onClick={handleExportPayments} disabled={exporting}><Icon name="download" size={16} />{exporting ? 'Đang xuất...' : 'Xuất Excel'}</button>
                <button type="button" className="button button-secondary" onClick={() => setPayment(null)} disabled={paymentSubmitting}>Đóng</button>
              </div>
            </div>
            {paymentError && <div className="form-error" role="alert">{paymentError}</div>}
            <div className="student-form-grid">
              <label>Số tiền thu<input type="number" min="1" max={payment.invoice.totalAmount - payment.invoice.paidAmount} value={payment.amount} onChange={(e) => changePayment('amount', e.target.value)} required /></label>
              <label>
                Phương thức
                <select value={payment.method} onChange={(e) => changePayment('method', e.target.value)}>
                  <option value="cash">Tiền mặt</option>
                  <option value="bank_transfer">Chuyển khoản</option>
                  <option value="ewallet">Ví điện tử</option>
                </select>
              </label>
              {payment.method !== 'cash' && <label className="form-wide">Mã giao dịch để đối soát<input value={payment.txnRef} onChange={(e) => changePayment('txnRef', e.target.value)} placeholder="Mã giao dịch trên sao kê / ví điện tử" maxLength="120" required /></label>}
              <label className="form-wide">Ghi chú<input value={payment.note} onChange={(e) => changePayment('note', e.target.value)} placeholder="Ví dụ: Phụ huynh nộp tại quầy" /></label>
            </div>
            <div className="form-actions"><button className="button button-primary" disabled={paymentSubmitting}>{paymentSubmitting ? 'Đang ghi nhận...' : 'Xác nhận thu tiền'}</button></div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Biên lai</th><th>Ngày thu</th><th>Số tiền</th><th>Đối soát</th><th></th></tr></thead>
                <tbody>
                  {payments.map((item) => (
                    <tr key={item._id}>
                      <td>{item.receiptNumber || `PT-LEGACY-${item._id.slice(-6)}`}</td>
                      <td>{dateText(item.paidAt)}</td>
                      <td>{money(item.amount)}</td>
                      <td>{item.txnRef || (item.method === 'cash' ? 'Tiền mặt' : 'Chưa có mã')}</td>
                      <td><button type="button" className="button button-secondary" onClick={() => openReceipt(item._id)}>Xem biên lai</button></td>
                    </tr>
                  ))}
                  {!payments.length && <tr><td colSpan="5" className="history-empty">Chưa có lần thu nào.</td></tr>}
                </tbody>
              </table>
            </div>
          </form>
        </div>,
        document.body
      )}

      {adjustment && createPortal(
        <div className="modal-backdrop">
          <div className="content-card student-form">
            <div className="card-heading">
              <div>
                <p className="card-kicker">ĐIỀU CHỈNH HÓA ĐƠN</p>
                <h2>{adjustment.studentName} · {adjustment.period}</h2>
                <p>Hoàn tiền: kế toán đề nghị → hiệu trưởng/admin duyệt → kế toán ghi chứng từ chi. Hóa đơn kỳ cũ vẫn giữ kỳ gốc.</p>
              </div>
              <button type="button" className="button button-secondary" disabled={adjustmentSubmitting} onClick={() => { adjustmentKey.current = null; setAdjustment(null); }}>Đóng</button>
            </div>
            {error && <div className="form-error" role="alert">{error}</div>}
            {canManageInvoices && (
              <form onSubmit={submitAdjustment}>
                <div className="student-form-grid">
                  <label>
                    Loại nghiệp vụ
                    <select value={adjustmentForm.type} onChange={(e) => changeAdjustment({ type: e.target.value })}>
                      <option value="discount">Giảm trừ hóa đơn</option>
                      <option value="surcharge">Thu thêm</option>
                      <option value="refund" disabled={!canManageInvoices}>Đề nghị hoàn tiền</option>
                    </select>
                  </label>
                  <label>Số tiền<input type="number" min="1" step="1" value={adjustmentForm.amount} onChange={(e) => changeAdjustment({ amount: e.target.value })} required /></label>
                  <label className="form-wide">Lý do<textarea value={adjustmentForm.reason} onChange={(e) => changeAdjustment({ reason: e.target.value })} minLength="5" maxLength="1000" required /></label>
                </div>
                <div className="form-actions"><button className="button button-primary" disabled={adjustmentSubmitting}>{adjustmentSubmitting ? 'Đang lưu...' : adjustmentForm.type === 'refund' ? 'Gửi yêu cầu duyệt' : 'Lưu điều chỉnh'}</button></div>
              </form>
            )}
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Thời gian</th><th>Nghiệp vụ</th><th>Số tiền</th><th>Lý do</th><th>Người thực hiện</th></tr></thead>
                <tbody>
                  {adjustments.map((item) => (
                    <tr key={item._id}>
                      <td>{dateText(item.paidAt || item.createdAt)}</td>
                      <td>{adjustmentText[item.type]}</td>
                      <td>{money(item.amount)}</td>
                      <td>{item.reason}</td>
                      <td>{item.recordedByName}</td>
                    </tr>
                  ))}
                  {!adjustments.length && <tr><td colSpan="5" className="history-empty">Chưa có điều chỉnh.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="card-heading"><div><p className="card-kicker">QUY TRÌNH HOÀN TIỀN</p><h3>Yêu cầu và phê duyệt</h3></div></div>
            {refundRequests.map((request) => (
              <div key={request._id} className="content-card" style={{ padding: 16, marginBottom: 12 }}>
                <strong>{money(request.amount)} · {({ pending: 'Chờ duyệt', approved: 'Đã duyệt, chờ chi', rejected: 'Đã từ chối', paid: 'Đã chi' })[request.status]}</strong>
                <p>{request.reason} · Người đề nghị: {request.requestedByName} · {dateText(request.createdAt)}</p>
                {request.reviewedByName && <p>Người duyệt: {request.reviewedByName} · {request.reviewNote || 'Không ghi chú'}</p>}
                {request.status === 'pending' && ['admin', 'principal'].includes(role) && (
                  <div>
                    <label>Ghi chú phê duyệt / lý do từ chối<input maxLength="500" value={refundReviewNote} onChange={(event) => setRefundReviewNote(event.target.value)} /></label>
                    <div className="form-actions">
                      <button type="button" className="button button-secondary" disabled={adjustmentSubmitting} onClick={() => reviewRefund(request, 'rejected')}>Từ chối</button>
                      <button type="button" className="button button-primary" disabled={adjustmentSubmitting} onClick={() => reviewRefund(request, 'approved')}>Duyệt hoàn tiền</button>
                    </div>
                  </div>
                )}
                {request.status === 'approved' && canManageInvoices && (
                  <div className="student-form-grid">
                    <label>Ngày chi thực tế<input type="date" max={schoolToday()} value={adjustmentForm.paidDate} onChange={(event) => changeAdjustment({ paidDate: event.target.value })} /></label>
                    <label>
                      Phương thức
                      <select value={adjustmentForm.method} onChange={(event) => changeAdjustment({ method: event.target.value, transactionRef: '' })}>
                        <option value="bank_transfer">Chuyển khoản</option>
                        <option value="cash">Tiền mặt</option>
                      </select>
                    </label>
                    <label>Số chứng từ chi<input maxLength="120" value={adjustmentForm.documentNumber} onChange={(event) => changeAdjustment({ documentNumber: event.target.value })} /></label>
                    {adjustmentForm.method === 'bank_transfer' && <label>Mã giao dịch ngân hàng<input maxLength="120" value={adjustmentForm.transactionRef} onChange={(event) => changeAdjustment({ transactionRef: event.target.value })} /></label>}
                    <div className="form-actions form-wide"><button type="button" className="button button-primary" disabled={adjustmentSubmitting} onClick={() => payRefund(request)}>Xác nhận đã chi</button></div>
                  </div>
                )}
              </div>
            ))}
            {!refundRequests.length && <p>Chưa có yêu cầu hoàn tiền cho hóa đơn này.</p>}
          </div>
        </div>,
        document.body
      )}

      {/* Modal chỉ xem Biên lai Thu học phí (không sửa/xóa -> bấm ra ngoài tắt) */}
      {receipt && createPortal(
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setReceipt(null);
          }}
        >
          <section className="content-card student-form finance-receipt">
            <div className="card-heading">
              <div><p className="card-kicker">BIÊN LAI THU HỌC PHÍ</p><h2>{receipt.receiptNumber}</h2></div>
              <button className="button button-secondary" onClick={() => setReceipt(null)}>Đóng</button>
            </div>
            <div className="finance-receipt-body">
              <p><span>Học sinh</span><strong>{receipt.studentName}</strong></p>
              <p><span>Lớp / kỳ thu</span><strong>{receipt.className} · {receipt.period}</strong></p>
              <p><span>Ngày thu</span><strong>{dateText(receipt.paidAt)}</strong></p>
              <p><span>Hình thức</span><strong>{{ cash: 'Tiền mặt', bank_transfer: 'Chuyển khoản', ewallet: 'Ví điện tử' }[receipt.method]}</strong></p>
              <p><span>Số tiền đã thu</span><strong>{money(receipt.amount)}</strong></p>
              <p><span>Còn lại sau lần thu</span><strong>{money(receipt.totalAmount - receipt.paidAmount)}</strong></p>
              {receipt.additionalItems?.length > 0 && <p className="finance-receipt-items"><span>Khoản thu thêm</span><strong>{receipt.additionalItems.map((item) => `${item.name}: ${money(item.amount)}`).join(' · ')}</strong></p>}
              {receipt.txnRef && <p><span>Mã giao dịch</span><strong>{receipt.txnRef}</strong></p>}
              {receipt.note && <p><span>Ghi chú</span><strong>{receipt.note}</strong></p>}
            </div>
            <div className="form-actions"><button className="button button-secondary" onClick={() => window.print()}>In biên lai</button></div>
          </section>
        </div>,
        document.body
      )}

      {importModal && (
        <FinanceExcelImportModal
          isOpen={Boolean(importModal)}
          type={importModal === 'schedules' ? 'fee_schedule' : 'invoice'}
          period={filters.period}
          onClose={() => setImportModal(null)}
          onSuccess={async () => {
            setNotice('Nhập dữ liệu Excel thành công.');
            setImportModal(null);
            await load();
          }}
        />
      )}
    </AppShell>
  );
}
