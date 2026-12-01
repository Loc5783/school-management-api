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
import ExecutiveFinanceBar from '../components/ExecutiveFinanceBar';
import Icon from '../components/Icon';
import FeeSchedulePanel from '../components/FeeSchedulePanel';
import FinanceExcelImportModal from '../components/FinanceExcelImportModal';
import { generateClientId, getStoredUser } from '../utils/storage';
import './FinanceManagement.css';

const PERIOD_REGEX = /^(0[1-9]|1[0-2])-\d{4}$/;

const currentPeriod = () => {
  const d = new Date();
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
};

const shiftPeriod = (periodStr, deltaMonths) => {
  if (!PERIOD_REGEX.test(String(periodStr || ''))) return currentPeriod();
  const [mm, yyyy] = String(periodStr).split('-').map(Number);
  const nextDate = new Date(yyyy, mm - 1 + deltaMonths, 1);
  return `${String(nextDate.getMonth() + 1).padStart(2, '0')}-${nextDate.getFullYear()}`;
};

const priorPeriodOf = (periodStr) => shiftPeriod(periodStr, -1);

const formatPeriodLabel = (periodStr) => {
  if (!PERIOD_REGEX.test(String(periodStr || ''))) return periodStr || '—';
  const [mm, yyyy] = String(periodStr).split('-');
  return `Tháng ${Number(mm)}/${yyyy}`;
};

const periodToMonthInput = (periodStr) => {
  if (!PERIOD_REGEX.test(String(periodStr || ''))) return '';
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
    period: PERIOD_REGEX.test(requestedPeriod || '') ? requestedPeriod : currentPeriod()
  };
};

const money = (value) => `${new Intl.NumberFormat('vi-VN').format(Number(value) || 0)} đ`;

const STATUS_LABELS = {
  unpaid: 'Chưa nộp',
  partial: 'Nộp một phần',
  paid: 'Đã nộp đủ',
  cancelled: 'Đã hủy'
};

const STATUS_BADGE_CLASS = {
  paid: 'is-paid',
  partial: 'is-partial',
  unpaid: 'is-unpaid',
  cancelled: 'is-cancelled'
};

const ADJUSTMENT_TEXT = {
  discount: 'Giảm trừ học phí',
  surcharge: 'Khoản thu bổ sung',
  refund: 'Hoàn trả học phí'
};

const REFUND_STATUS_TEXT = {
  pending: 'Chờ Hiệu trưởng duyệt',
  approved: 'Đã duyệt · Chờ Kế toán chi',
  rejected: 'Đã từ chối',
  paid: 'Đã chi trả xong'
};

const dateText = (value) => (value ? new Date(value).toLocaleDateString('vi-VN') : '—');
const schoolToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const emptyAdjustment = () => ({
  type: 'discount',
  amount: '',
  reason: '',
  paidDate: schoolToday(),
  method: 'bank_transfer',
  transactionRef: '',
  documentNumber: ''
});

export default function FinanceManagement() {
  const currentUser = getStoredUser();
  const role = currentUser?.role || '';
  const isPrincipalRole = role === 'principal';
  const canCancel = ['admin', 'principal'].includes(role);
  const canReviewRefund = ['admin', 'principal'].includes(role);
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
  const [debtSummary, setDebtSummary] = useState({ invoices: 0, totalDebt: 0, overdueDebt: 0 });
  const [report, setReport] = useState(null);
  const [debtPagination, setDebtPagination] = useState({ page: 1, total: 0, totalPages: 1 });
  const [debtSubFilter, setDebtSubFilter] = useState('all'); // 'all' | 'overdue'
  const [debtSearch, setDebtSearch] = useState('');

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
  const [refundStatusFilter, setRefundStatusFilter] = useState('pending'); // 'pending' | 'approved' | 'all'
  const [refundReviewNote, setRefundReviewNote] = useState('');
  const [inlineRefundNotes, setInlineRefundNotes] = useState({});
  const [inlineReviewingId, setInlineReviewingId] = useState('');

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

  // Ánh xạ mã lớp / ID lớp sang tên lớp dễ đọc cho Hiệu trưởng
  const classroomLookup = useMemo(() => {
    const byId = new Map();
    const byCode = new Map();
    for (const c of classrooms) {
      if (c?._id) byId.set(String(c._id), c);
      if (c?.code) byCode.set(String(c.code).trim().toUpperCase(), c);
      if (c?.name) byCode.set(String(c.name).trim().toUpperCase(), c);
    }
    return { byId, byCode };
  }, [classrooms]);

  const formatClassLabel = useCallback((rawClassName, classroomId) => {
    const matched =
      (classroomId && classroomLookup.byId.get(String(classroomId))) ||
      (rawClassName && classroomLookup.byCode.get(String(rawClassName).trim().toUpperCase()));
    if (matched) {
      if (matched.code && matched.name && matched.name !== matched.code) {
        return `${matched.name} (${matched.code})`;
      }
      return matched.name || rawClassName || 'Chưa xếp lớp';
    }
    if (!rawClassName) return 'Chưa xếp lớp';
    return /^Lớp\s/i.test(rawClassName) ? rawClassName : `Lớp ${rawClassName}`;
  }, [classroomLookup]);

  const loadRefundQueue = useCallback(async () => {
    try {
      const result = await getRefundRequests();
      setRefundQueue(result.data.data || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể tải danh sách đề nghị hoàn phí.');
    }
  }, []);

  // Tải đồng bộ toàn bộ số liệu của kỳ đang chọn để 4 thẻ KPI & số đếm trên từng Tab luôn khớp nhau
  const load = useCallback(async (nextFilters = filters) => {
    setLoading(true);
    setError('');
    try {
      const [classRes, invoiceRes, debtRes, reportRes, refundRes] = await Promise.all([
        getFinanceClassrooms(),
        getInvoices({ ...nextFilters, limit: 20 }),
        getDebtReport({
          period: nextFilters.period,
          classroomId: nextFilters.classroomId,
          page: nextFilters.debtPage,
          limit: 15
        }),
        getFinanceReport(nextFilters.period).catch(() => ({ data: { data: null } })),
        getRefundRequests().catch(() => ({ data: { data: [] } }))
      ]);
      setClassrooms(classRes.data.data || []);
      setInvoices(invoiceRes.data.data || []);
      setInvoicePagination(invoiceRes.data.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 });
      setDebts(debtRes.data.data || []);
      setDebtSummary(debtRes.data.summary || { invoices: 0, totalDebt: 0, overdueDebt: 0 });
      setDebtPagination(debtRes.data.pagination || { page: 1, total: 0, totalPages: 1 });
      setReport(reportRes.data?.data || null);
      setRefundQueue(refundRes.data?.data || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể tải dữ liệu học phí và công nợ.');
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

  const handleExportInvoices = async (customParams) => {
    if (exporting) return;
    setExporting(true);
    setError('');
    try {
      await exportInvoices(customParams || filters);
    } catch (err) {
      setError(err.message || 'Không thể xuất Excel danh sách thu học phí.');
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
      setError(err.message || 'Không thể xuất Excel biểu phí mẫu.');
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

  const changePage = (page) => setFilters((current) => ({ ...current, page }));
  const changeDebtPage = (debtPage) => setFilters((current) => ({ ...current, debtPage }));

  const updateSharedPeriod = (nextPeriod) => {
    if (!PERIOD_REGEX.test(nextPeriod)) return;
    setFilters((current) => ({ ...current, period: nextPeriod, page: 1, debtPage: 1 }));
  };

  const updateSharedClassroom = (classroomId) => {
    setFilters((current) => ({ ...current, classroomId, page: 1, debtPage: 1 }));
  };

  // Tổng hợp số liệu đồng bộ trên 4 thẻ KPI đầu trang
  const pendingRefundRequests = useMemo(
    () => refundQueue.filter((item) => item.status === 'pending'),
    [refundQueue]
  );
  const approvedRefundRequests = useMemo(
    () => refundQueue.filter((item) => item.status === 'approved'),
    [refundQueue]
  );
  const pendingRefundAmount = useMemo(
    () => pendingRefundRequests.reduce((sum, item) => sum + (Number(item.amount) || 0), 0),
    [pendingRefundRequests]
  );

  // Khi lọc theo 1 lớp cụ thể, ưu tiên lấy số liệu của đúng lớp đó từ report.byClass để các thẻ KPI phản ánh sát lớp đang chọn
  const selectedClassroomObj = useMemo(
    () => classrooms.find((c) => String(c._id) === String(filters.classroomId)) || null,
    [classrooms, filters.classroomId]
  );

  const overviewMetrics = useMemo(() => {
    if (selectedClassroomObj && report?.byClass?.length) {
      const matchedRow = report.byClass.find(
        (r) =>
          String(r._id) === String(selectedClassroomObj._id) ||
          String(r.className).trim().toUpperCase() === String(selectedClassroomObj.code || selectedClassroomObj.name).trim().toUpperCase()
      );
      if (matchedRow) {
        const totalAmt = Number(matchedRow.totalAmount) || 0;
        const paidAmt = Number(matchedRow.paidAmount) || 0;
        const rate = totalAmt > 0 ? Math.round((paidAmt / totalAmt) * 100) : 0;
        return {
          totalInvoices: Number(matchedRow.totalStudents) || 0,
          totalAmount: totalAmt,
          totalPaid: paidAmt,
          totalRemaining: Math.max(0, totalAmt - paidAmt),
          paidCount: Number(matchedRow.paidCount) || 0,
          collectionRate: rate
        };
      }
    }

    const totalAmt = Number(report?.totalAmount) || 0;
    const paidAmt = Number(report?.totalPaid) || 0;
    const remainingAmt = report ? Number(report.totalRemaining) || 0 : Number(debtSummary.totalDebt) || 0;
    const rate = totalAmt > 0 ? Math.round((paidAmt / totalAmt) * 100) : 0;
    const paidStudentsCount = (report?.byClass || []).reduce((sum, item) => sum + (Number(item.paidCount) || 0), 0);

    return {
      totalInvoices: report ? Number(report.totalInvoices) || 0 : Number(invoicePagination.total) || 0,
      totalAmount: totalAmt,
      totalPaid: paidAmt,
      totalRemaining: remainingAmt,
      paidCount: paidStudentsCount,
      collectionRate: rate
    };
  }, [selectedClassroomObj, report, debtSummary.totalDebt, invoicePagination.total]);

  const filteredDebts = useMemo(() => {
    const keyword = debtSearch.trim().toLowerCase();
    return debts.filter((item) => {
      if (debtSubFilter === 'overdue' && !item.overdue) return false;
      if (keyword && !String(item.studentName || '').toLowerCase().includes(keyword)) return false;
      return true;
    });
  }, [debts, debtSubFilter, debtSearch]);

  const visibleRefundQueue = useMemo(() => {
    if (refundStatusFilter === 'pending') return pendingRefundRequests;
    if (refundStatusFilter === 'approved') return approvedRefundRequests;
    return refundQueue;
  }, [refundQueue, refundStatusFilter, pendingRefundRequests, approvedRefundRequests]);

  const filteredClassReportRows = useMemo(() => {
    const rows = report?.byClass || [];
    if (!selectedClassroomObj) return rows;
    return rows.filter(
      (r) =>
        String(r._id) === String(selectedClassroomObj._id) ||
        String(r.className).trim().toUpperCase() === String(selectedClassroomObj.code || selectedClassroomObj.name).trim().toUpperCase()
    );
  }, [report, selectedClassroomObj]);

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
        setNotice('Đã tạo bản xem trước học phí & đối soát ngày nghỉ có phép kỳ trước. Bạn có thể chỉnh trực tiếp số tiền trừ từng bé nếu cần rồi bấm Xác nhận phát hành hóa đơn.');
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
    setPayment({
      invoice,
      amount: Math.max(0, invoice.totalAmount - invoice.paidAmount),
      method: 'cash',
      txnRef: '',
      note: '',
      idempotencyKey: generateClientId()
    });
    try {
      const res = await getPayments(invoice._id);
      setPayments(res.data.data || []);
    } catch {
      setPayments([]);
    }
  };

  const changePayment = (key, value) => {
    setPaymentError('');
    setPayment((current) => ({
      ...current,
      [key]: value,
      ...(key === 'method' ? { txnRef: '' } : {}),
      idempotencyKey: generateClientId()
    }));
  };

  const submitPayment = async (event) => {
    event.preventDefault();
    if (paymentSubmitting) return;
    setPaymentSubmitting(true);
    setPaymentError('');
    try {
      const res = await recordPayment(
        {
          invoiceId: payment.invoice._id,
          amount: Number(payment.amount),
          method: payment.method,
          txnRef: payment.txnRef.trim(),
          note: payment.note
        },
        payment.idempotencyKey
      );
      setNotice(res.data.message || 'Đã ghi nhận thanh toán.');
      setPayment(null);
      await load();
    } catch (err) {
      setPaymentError(
        err.response?.data?.message ||
          (err.request
            ? 'Chưa rõ yêu cầu đã được ghi nhận hay chưa. Giữ nguyên thông tin và bấm thử lại; hệ thống dùng cùng mã yêu cầu để tránh thu trùng.'
            : 'Không thể ghi nhận thu tiền.')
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
      setError('Không thể tải lịch sử điều chỉnh/hoàn phí.');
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
          ? await createRefundRequest({
              invoiceId: adjustment._id,
              amount: Number(adjustmentForm.amount),
              reason: adjustmentForm.reason
            })
          : await adjustInvoice(adjustment._id, {
              type: adjustmentForm.type,
              amount: Number(adjustmentForm.amount),
              reason: adjustmentForm.reason
            });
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

  // Xử lý duyệt / từ chối hoàn phí ngay trong Modal
  const reviewRefundInModal = async (request, decision) => {
    if (adjustmentSubmitting) return;
    const trimmedNote = refundReviewNote.trim();
    if (decision === 'rejected' && trimmedNote.length < 5) {
      setError('Khi từ chối hoàn phí, vui lòng nhập lý do tối thiểu 5 ký tự để Kế toán nắm rõ.');
      return;
    }
    setAdjustmentSubmitting(true);
    setError('');
    try {
      const result = await reviewRefundRequest(request._id, decision, trimmedNote);
      setNotice(result.data.message);
      setRefundReviewNote('');
      await refreshAdjustment(adjustment._id);
      await loadRefundQueue();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể xử lý đề nghị hoàn phí.');
    } finally {
      setAdjustmentSubmitting(false);
    }
  };

  // Xử lý duyệt / từ chối hoàn phí trực tiếp ngay trên Tab "Duyệt hoàn phí" (không bắt Hiệu trưởng mở Modal con)
  const handleInlineRefundReview = async (request, decision) => {
    if (inlineReviewingId) return;
    const noteText = String(inlineRefundNotes[request._id] || '').trim();
    if (decision === 'rejected' && noteText.length < 5) {
      setError('Vui lòng nhập lý do từ chối tối thiểu 5 ký tự vào ô ghi chú trước khi bấm Từ chối.');
      return;
    }
    if (
      decision === 'approved' &&
      !window.confirm(
        `Xác nhận PHÊ DUYỆT hoàn phí ${money(request.amount)} cho học sinh ${request.invoice?.studentName || ''}?`
      )
    ) {
      return;
    }
    setInlineReviewingId(request._id);
    setError('');
    setNotice('');
    try {
      const result = await reviewRefundRequest(request._id, decision, noteText);
      setNotice(result.data.message || (decision === 'approved' ? 'Đã phê duyệt đề nghị hoàn phí.' : 'Đã từ chối đề nghị hoàn phí.'));
      setInlineRefundNotes((prev) => ({ ...prev, [request._id]: '' }));
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể xử lý đề nghị hoàn phí.');
    } finally {
      setInlineReviewingId('');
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
        {
          paidDate: adjustmentForm.paidDate,
          method: adjustmentForm.method,
          transactionRef: adjustmentForm.transactionRef,
          documentNumber: adjustmentForm.documentNumber
        },
        adjustmentKey.current
      );
      setNotice(result.data.message);
      adjustmentKey.current = null;
      await refreshAdjustment(adjustment._id);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể ghi chi hoàn phí.');
    } finally {
      setAdjustmentSubmitting(false);
    }
  };

  const [cancellingId, setCancellingId] = useState('');
  const [remindingDebts, setRemindingDebts] = useState(false);

  const handleCancel = async (invoice) => {
    if (cancellingId) return;
    const reason = window.prompt(
      `Xác nhận HỦY phiếu học phí của học sinh "${invoice.studentName}" (kỳ ${invoice.period})?\n\nLưu ý: Chỉ hủy được khi phiếu chưa phát sinh thanh toán, điều chỉnh hoặc yêu cầu hoàn phí.\nVui lòng nhập lý do hủy (tối thiểu 5 ký tự):`
    );
    if (reason === null) return;
    if (reason.trim().length < 5) {
      const msg = 'Vui lòng nhập lý do hủy phiếu rõ ràng (ít nhất 5 ký tự).';
      setError(msg);
      if (invoiceDetail && String(invoiceDetail._id) === String(invoice._id)) {
        window.alert(msg);
      }
      return;
    }
    setCancellingId(invoice._id);
    try {
      const res = await cancelInvoice(invoice._id, reason.trim());
      setNotice(res.data.message || 'Đã hủy phiếu học phí.');
      if (invoiceDetail && String(invoiceDetail._id) === String(invoice._id)) {
        setInvoiceDetail(null);
      }
      await load();
    } catch (err) {
      const errMsg = err.response?.data?.message || 'Không thể hủy phiếu học phí.';
      setError(errMsg);
      if (invoiceDetail && String(invoiceDetail._id) === String(invoice._id)) {
        window.alert(errMsg);
      }
    } finally {
      setCancellingId('');
    }
  };

  const invoiceLines = (invoice) =>
    [
      ['Học phí chính', invoice.tuitionBase],
      ['Tiền ăn bán trú', invoice.mealFee],
      ['Tiền xe đưa đón', invoice.busFee],
      ['Khoản thu khác', invoice.extraFee],
      ...(invoice.additionalItems || []).map((item) => [item.name, item.amount]),
      ['Giảm trừ / Khấu trừ tiền ăn nghỉ phép', invoice.discount ? -invoice.discount : 0]
    ].filter(([, amount]) => Number(amount) !== 0);

  const remindDebts = async (overdueOnly) => {
    if (!debtSummary.invoices || remindingDebts) return;
    if (
      !window.confirm(
        `Gửi nhắc ${overdueOnly ? 'các khoản quá hạn' : 'toàn bộ công nợ'} kỳ ${filters.period} cho phụ huynh đã liên kết? Mỗi khoản chỉ được nhắc tối đa 1 lần trong ngày.`
      )
    ) {
      return;
    }
    setRemindingDebts(true);
    try {
      const res = await sendDebtReminders({ period: filters.period, classroomId: filters.classroomId, overdueOnly });
      setNotice(
        `${res.data.message}${
          res.data.data?.unlinkedInvoices ? ` (${res.data.data.unlinkedInvoices} phiếu chưa có tài khoản phụ huynh liên kết).` : ''
        }`
      );
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể gửi thông báo nhắc nợ.');
    } finally {
      setRemindingDebts(false);
    }
  };

  const showSharedOverview = ['invoices', 'debts', 'refunds', 'report'].includes(tab);
  const pageTitle = isPrincipalRole ? 'Học phí, Công nợ & Duyệt Hoàn phí' : 'Quản lý Học phí, Công nợ & Hoàn phí';
  const pageSubtitle = isPrincipalRole
    ? 'Theo dõi kết quả thu học phí theo tháng, kiểm soát danh sách học sinh còn nợ và phê duyệt đề nghị hoàn phí.'
    : 'Thiết lập biểu phí đầu tháng, tự động trừ lùi tiền ăn nghỉ phép, ghi nhận thu tiền và quản lý công nợ.';

  return (
    <AppShell title={pageTitle} subtitle={pageSubtitle}>
      <ExecutiveFinanceBar
        current="finance"
        badgeText={
          pendingRefundRequests.length > 0
            ? `${pendingRefundRequests.length} đề nghị hoàn phí chờ duyệt`
            : `${formatPeriodLabel(filters.period)} · Đạt ${overviewMetrics.collectionRate}%`
        }
      />

      <div className="finance-workspace">
        {error && <div className="form-error" role="alert">{error}</div>}
        {notice && <div className="form-success" role="status">{notice}</div>}

        {/* Thanh chọn Kỳ thu & Lớp học đồng bộ xuyên suốt 4 Tab giám sát */}
        {showSharedOverview && (
          <section className="finance-shared-bar" aria-label="Bộ lọc kỳ thu và lớp học dùng chung">
            <div className="finance-shared-controls">
              <div className="finance-control-group">
                <span>Kỳ thu học phí đang xem</span>
                <div className="finance-period-stepper">
                  <button
                    type="button"
                    className="finance-step-btn"
                    onClick={() => updateSharedPeriod(shiftPeriod(filters.period, -1))}
                    title="Chuyển về tháng trước"
                  >
                    ‹ Tháng trước
                  </button>
                  <input
                    type="month"
                    aria-label="Chọn tháng thu học phí"
                    value={periodToMonthInput(filters.period)}
                    onChange={(e) => {
                      const nextPeriod = monthInputToPeriod(e.target.value);
                      if (nextPeriod) updateSharedPeriod(nextPeriod);
                    }}
                  />
                  <button
                    type="button"
                    className="finance-step-btn"
                    onClick={() => updateSharedPeriod(shiftPeriod(filters.period, 1))}
                    title="Chuyển sang tháng tiếp theo"
                  >
                    Tháng sau ›
                  </button>
                </div>
              </div>

              <label className="finance-control-group">
                <span>Phạm vi lớp học</span>
                <select
                  className="finance-class-select"
                  value={filters.classroomId}
                  onChange={(e) => updateSharedClassroom(e.target.value)}
                >
                  <option value="">Tất cả các lớp ({classrooms.length} lớp)</option>
                  {classrooms.map((item) => (
                    <option key={item._id} value={item._id}>
                      {item.code && item.name !== item.code ? `${item.name} (${item.code})` : item.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="finance-shared-actions">
              {(filters.classroomId || filters.status || filters.search) && (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setFilters((curr) => ({ ...curr, classroomId: '', status: '', search: '', page: 1, debtPage: 1 }))}
                >
                  Xóa lọc lớp / tìm kiếm
                </button>
              )}
              <button type="button" className="button button-secondary" onClick={() => load()} disabled={loading}>
                <Icon name="refresh" size={16} />
                {loading ? 'Đang cập nhật...' : 'Làm mới số liệu'}
              </button>
            </div>
          </section>
        )}

        {/* 4 Thẻ chỉ số Tổng quan đồng bộ — Bấm vào thẻ nào chuyển ngay sang Tab tương ứng */}
        {showSharedOverview && (
          <section className="finance-kpi-grid" aria-label="Tổng quan tài chính học phí trong kỳ">
            <button
              type="button"
              className={`finance-kpi-card ${tab === 'invoices' ? 'is-selected' : ''}`}
              onClick={() => changeTab('invoices')}
            >
              <div className="finance-kpi-top">
                <span className="finance-kpi-label">1. Tổng phải thu ({formatPeriodLabel(filters.period)})</span>
                <span className="finance-kpi-tag">{overviewMetrics.totalInvoices} phiếu</span>
              </div>
              <strong className="finance-kpi-value">{money(overviewMetrics.totalAmount)}</strong>
              <span className="finance-kpi-sub">
                {selectedClassroomObj ? `Đang lọc riêng: ${selectedClassroomObj.name}` : 'Tổng học phí & tiền ăn toàn trường'}
              </span>
            </button>

            <button
              type="button"
              className={`finance-kpi-card ${tab === 'report' ? 'is-selected' : ''}`}
              onClick={() => changeTab('report')}
            >
              <div className="finance-kpi-top">
                <span className="finance-kpi-label">2. Đã thực thu vào quỹ</span>
                <span className="finance-kpi-tag">Đạt {overviewMetrics.collectionRate}%</span>
              </div>
              <strong className="finance-kpi-value text-emerald">{money(overviewMetrics.totalPaid)}</strong>
              <div className="finance-progress-track" aria-hidden="true">
                <div
                  className={`finance-progress-fill ${
                    overviewMetrics.collectionRate >= 80
                      ? ''
                      : overviewMetrics.collectionRate >= 50
                        ? 'is-mid'
                        : 'is-low'
                  }`}
                  style={{ width: `${Math.min(100, overviewMetrics.collectionRate)}%` }}
                />
              </div>
              <span className="finance-kpi-sub">
                {overviewMetrics.paidCount}/{overviewMetrics.totalInvoices} học sinh đã đóng đủ 100%
              </span>
            </button>

            <button
              type="button"
              className={`finance-kpi-card ${tab === 'debts' ? 'is-selected' : ''}`}
              onClick={() => changeTab('debts')}
            >
              <div className="finance-kpi-top">
                <span className="finance-kpi-label">3. Công nợ chưa thu</span>
                <span className="finance-kpi-tag">{debtPagination.total || 0} HS nợ</span>
              </div>
              <strong className={`finance-kpi-value ${debtSummary.totalDebt > 0 ? 'text-crimson' : ''}`}>
                {money(debtSummary.totalDebt)}
              </strong>
              <span className="finance-kpi-sub">
                {debtSummary.overdueDebt > 0
                  ? `Quá hạn nộp: ${money(debtSummary.overdueDebt)}`
                  : 'Tất cả khoản chưa thu vẫn đang trong hạn'}
              </span>
            </button>

            <button
              type="button"
              className={`finance-kpi-card ${tab === 'refunds' ? 'is-selected' : ''} ${
                pendingRefundRequests.length > 0 ? 'tone-warning' : ''
              }`}
              onClick={() => changeTab('refunds')}
            >
              <div className="finance-kpi-top">
                <span className="finance-kpi-label">4. Hoàn phí chờ duyệt</span>
                <span className="finance-kpi-tag">
                  {pendingRefundRequests.length > 0 ? 'Cần duyệt' : 'Đã xử lý hết'}
                </span>
              </div>
              <strong className={`finance-kpi-value ${pendingRefundRequests.length > 0 ? 'text-amber' : ''}`}>
                {pendingRefundRequests.length} đề nghị
              </strong>
              <span className="finance-kpi-sub">
                {pendingRefundRequests.length > 0
                  ? `Tổng tiền chờ Hiệu trưởng duyệt: ${money(pendingRefundAmount)}`
                  : approvedRefundRequests.length > 0
                    ? `${approvedRefundRequests.length} khoản đã duyệt đang chờ Kế toán chi`
                    : 'Không có đề nghị hoàn phí nào tồn đọng'}
              </span>
            </button>
          </section>
        )}

        {/* Thanh Tab điều hướng đồng bộ có gắn số lượng trực quan */}
        <section className="finance-tabs-card">
          <div className="finance-tabs-row" role="tablist" aria-label="Các mục quản lý và phê duyệt học phí">
            {[
              {
                key: 'invoices',
                label: 'Danh sách thu học phí',
                badge: invoicePagination.total,
                urgent: false
              },
              {
                key: 'debts',
                label: 'Học sinh còn nợ',
                badge: debtPagination.total || 0,
                urgent: debtSummary.overdueDebt > 0
              },
              {
                key: 'refunds',
                label: isPrincipalRole ? 'Duyệt hoàn phí' : 'Hoàn trả học phí',
                badge: pendingRefundRequests.length,
                urgent: pendingRefundRequests.length > 0
              },
              {
                key: 'report',
                label: 'Tổng hợp theo lớp',
                badge: `${filteredClassReportRows.length || classrooms.length} lớp`,
                urgent: false
              },
              ...(canManageInvoices
                ? [
                    { key: 'create', label: 'Lập học phí đầu tháng', badge: null, urgent: false },
                    { key: 'schedules', label: 'Biểu phí mẫu', badge: null, urgent: false }
                  ]
                : [])
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={tab === item.key}
                className={`finance-tab-btn ${tab === item.key ? 'is-active' : ''}`}
                onClick={() => changeTab(item.key)}
              >
                <span>{item.label}</span>
                {item.badge !== null && (
                  <span className={`finance-tab-badge ${item.urgent ? 'is-urgent' : ''}`}>{item.badge}</span>
                )}
              </button>
            ))}
          </div>
        </section>

        {/* ================= TAB 1: DANH SÁCH THU HỌC PHÍ ================= */}
        {tab === 'invoices' && (
          <section className="finance-panel">
            <div className="finance-panel-header">
              <div className="finance-panel-title">
                <p className="card-kicker">PHIẾU THU HỌC PHÍ HỌC SINH</p>
                <h2>
                  Danh sách thu {formatPeriodLabel(filters.period)}
                  {selectedClassroomObj ? ` · ${selectedClassroomObj.name}` : ''}
                </h2>
                <p>
                  Tra cứu số tiền phải đóng, số tiền phụ huynh đã nộp và tình trạng thanh toán của từng học sinh.
                </p>
              </div>
              <div className="classroom-actions">
                {canManageInvoices && (
                  <button type="button" className="button button-secondary" onClick={() => setImportModal('invoices')}>
                    <Icon name="upload" size={16} />
                    Nhập Excel
                  </button>
                )}
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => handleExportInvoices()}
                  disabled={exporting}
                >
                  <Icon name="download" size={16} />
                  {exporting ? 'Đang xuất...' : 'Xuất Excel'}
                </button>
                {canManageInvoices && (
                  <button type="button" className="button button-primary" onClick={openBulkItem}>
                    <Icon name="plus" size={16} />
                    Thêm khoản thu chung
                  </button>
                )}
              </div>
            </div>

            <div className="finance-subfilter-bar">
              <div className="finance-pill-group" role="group" aria-label="Lọc nhanh theo trạng thái đóng học phí">
                {[
                  ['', 'Tất cả trạng thái'],
                  ['unpaid', 'Chưa nộp'],
                  ['partial', 'Nộp một phần'],
                  ['paid', 'Đã nộp đủ'],
                  ['cancelled', 'Đã hủy']
                ].map(([statusKey, label]) => (
                  <button
                    key={statusKey || 'all'}
                    type="button"
                    className={`finance-filter-pill ${filters.status === statusKey ? 'is-active' : ''}`}
                    onClick={() => setFilters((curr) => ({ ...curr, status: statusKey, page: 1 }))}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <input
                type="search"
                className="finance-search-input"
                value={filters.search}
                onChange={(e) => setFilters((curr) => ({ ...curr, search: e.target.value, page: 1 }))}
                placeholder="Tìm nhanh theo họ tên học sinh..."
                aria-label="Tìm học sinh theo tên"
              />
            </div>

            {loading ? (
              <div className="inline-loader">
                <span className="loading-orb" />
                Đang tải danh sách phiếu thu học phí...
              </div>
            ) : (
              <>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Học sinh & Lớp</th>
                        <th>Kỳ thu</th>
                        <th>Tổng phải thu</th>
                        <th>Đã nộp</th>
                        <th>Còn nợ</th>
                        <th>Trạng thái</th>
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoices.length ? (
                        invoices.map((item) => {
                          const remaining = Math.max(0, (Number(item.totalAmount) || 0) - (Number(item.paidAmount) || 0));
                          return (
                            <tr key={item._id}>
                              <td>
                                <div className="finance-student-cell">
                                  <strong>{item.studentName}</strong>
                                  <span>
                                    {formatClassLabel(item.className, item.classroomId)}
                                    {item.additionalItems?.length ? ` · Có ${item.additionalItems.length} khoản thu thêm` : ''}
                                  </span>
                                </div>
                              </td>
                              <td>
                                <strong>{item.period}</strong>
                              </td>
                              <td>
                                <span className="finance-money">{money(item.totalAmount)}</span>
                              </td>
                              <td>
                                <span className={`finance-money ${item.paidAmount > 0 ? 'paid' : 'zero'}`}>
                                  {money(item.paidAmount)}
                                </span>
                              </td>
                              <td>
                                <span className={`finance-money ${remaining > 0 && item.status !== 'cancelled' ? 'debt' : 'zero'}`}>
                                  {item.status === 'cancelled' ? '0 đ' : money(remaining)}
                                </span>
                              </td>
                              <td>
                                <span className={`finance-badge ${STATUS_BADGE_CLASS[item.status] || 'is-cancelled'}`}>
                                  {STATUS_LABELS[item.status] || item.status}
                                </span>
                              </td>
                              <td>
                                <div className="classroom-actions">
                                  <button
                                    type="button"
                                    className="button button-secondary"
                                    onClick={() => setInvoiceDetail(item)}
                                  >
                                    Xem phiếu thu
                                  </button>
                                  {canCollect && item.status !== 'paid' && item.status !== 'cancelled' && (
                                    <button
                                      type="button"
                                      className="button button-primary"
                                      onClick={() => openPayment(item)}
                                    >
                                      Thu tiền
                                    </button>
                                  )}
                                  {item.status !== 'cancelled' && (
                                    <button
                                      type="button"
                                      className="button button-secondary"
                                      onClick={() => openAdjustment(item)}
                                    >
                                      {canManageInvoices ? 'Điều chỉnh / Hoàn phí' : 'Lịch sử điều chỉnh'}
                                    </button>
                                  )}
                                  {/* Admin vẫn có thể hủy nhanh nếu cần; Hiệu trưởng thực hiện hủy an toàn bên trong cửa sổ Xem phiếu thu để tránh bấm nhầm */}
                                  {role === 'admin' && item.status === 'unpaid' && (
                                    <button
                                      type="button"
                                      className="button button-danger"
                                      disabled={Boolean(cancellingId)}
                                      aria-busy={cancellingId === item._id}
                                      onClick={() => handleCancel(item)}
                                    >
                                      {cancellingId === item._id ? 'Đang hủy...' : 'Hủy phiếu'}
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan="7" className="history-empty">
                            Không có phiếu thu học phí nào khớp bộ lọc trong {formatPeriodLabel(filters.period)}.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="finance-pagination">
                  <span>
                    Đang hiển thị{' '}
                    <strong>
                      {invoices.length ? (invoicePagination.page - 1) * invoicePagination.limit + 1 : 0}–
                      {Math.min(invoicePagination.page * invoicePagination.limit, invoicePagination.total)}
                    </strong>{' '}
                    trên tổng số <strong>{invoicePagination.total}</strong> phiếu học phí
                  </span>
                  <div>
                    <button
                      type="button"
                      disabled={invoicePagination.page <= 1}
                      onClick={() => changePage(invoicePagination.page - 1)}
                    >
                      ‹ Trang trước
                    </button>
                    <span>
                      Trang <strong>{invoicePagination.page}</strong> / {invoicePagination.totalPages || 1}
                    </span>
                    <button
                      type="button"
                      disabled={invoicePagination.page >= invoicePagination.totalPages}
                      onClick={() => changePage(invoicePagination.page + 1)}
                    >
                      Trang sau ›
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>
        )}

        {/* ================= TAB 2: HỌC SINH CÒN NỢ ================= */}
        {tab === 'debts' && (
          <section className="finance-panel">
            <div className="finance-panel-header">
              <div className="finance-panel-title">
                <p className="card-kicker">THEO DÕI CÔNG NỢ CHƯA THU</p>
                <h2>
                  {money(debtSummary.totalDebt)} cần thu trong {formatPeriodLabel(filters.period)}
                </h2>
                <p>
                  {debtSummary.overdueDebt > 0
                    ? `Trong đó có ${money(debtSummary.overdueDebt)} đã quá hạn thanh toán cần ưu tiên đôn đốc.`
                    : 'Hiện tại tất cả các khoản chưa nộp đều đang trong hạn thanh toán quy định của nhà trường.'}
                </p>
              </div>
              <div className="classroom-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={handleExportDebts}
                  disabled={exporting}
                >
                  <Icon name="download" size={16} />
                  {exporting ? 'Đang xuất...' : 'Xuất Excel công nợ'}
                </button>
                {canManageInvoices && (
                  <>
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={!debtSummary.invoices || remindingDebts}
                      aria-busy={remindingDebts}
                      onClick={() => remindDebts(false)}
                    >
                      {remindingDebts ? 'Đang gửi...' : 'Nhắc toàn bộ phụ huynh'}
                    </button>
                    <button
                      type="button"
                      className="button button-primary"
                      disabled={!debtSummary.overdueDebt || remindingDebts}
                      aria-busy={remindingDebts}
                      onClick={() => remindDebts(true)}
                    >
                      {remindingDebts ? 'Đang gửi...' : 'Nhắc riêng khoản quá hạn'}
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="finance-subfilter-bar">
              <div className="finance-pill-group" role="group" aria-label="Lọc tình trạng hạn công nợ">
                <button
                  type="button"
                  className={`finance-filter-pill ${debtSubFilter === 'all' ? 'is-active' : ''}`}
                  onClick={() => setDebtSubFilter('all')}
                >
                  Tất cả khoản còn nợ ({debtPagination.total || 0})
                </button>
                <button
                  type="button"
                  className={`finance-filter-pill ${debtSubFilter === 'overdue' ? 'is-active' : ''}`}
                  onClick={() => setDebtSubFilter('overdue')}
                >
                  Chỉ khoản đã quá hạn
                </button>
              </div>

              <input
                type="search"
                className="finance-search-input"
                value={debtSearch}
                onChange={(e) => setDebtSearch(e.target.value)}
                placeholder="Tìm tên học sinh trong trang này..."
                aria-label="Tìm tên học sinh còn nợ"
              />
            </div>

            {loading ? (
              <div className="inline-loader">
                <span className="loading-orb" />
                Đang tải danh sách công nợ...
              </div>
            ) : (
              <>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Học sinh & Lớp</th>
                        <th>Kỳ thu</th>
                        <th>Hạn nộp tiền</th>
                        <th>Tổng phải thu</th>
                        <th>Đã nộp</th>
                        <th>Số tiền còn nợ</th>
                        <th>Tình trạng hạn</th>
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDebts.length ? (
                        filteredDebts.map((item) => (
                          <tr key={item._id}>
                            <td>
                              <div className="finance-student-cell">
                                <strong>{item.studentName}</strong>
                                <span>{formatClassLabel(item.className, item.classroomId)}</span>
                              </div>
                            </td>
                            <td>
                              <strong>{item.period}</strong>
                            </td>
                            <td>{dateText(item.dueDate)}</td>
                            <td>
                              <span className="finance-money">{money(item.totalAmount)}</span>
                            </td>
                            <td>
                              <span className={`finance-money ${item.paidAmount > 0 ? 'paid' : 'zero'}`}>
                                {money(item.paidAmount)}
                              </span>
                            </td>
                            <td>
                              <span className="finance-money debt">{money(item.remainingAmount)}</span>
                            </td>
                            <td>
                              <span className={`finance-badge ${item.overdue ? 'is-overdue' : 'is-paid'}`}>
                                {item.overdue ? 'Đã quá hạn nộp' : 'Đang trong hạn'}
                              </span>
                            </td>
                            <td>
                              <div className="classroom-actions">
                                <button
                                  type="button"
                                  className="button button-secondary"
                                  onClick={() => setInvoiceDetail(item)}
                                >
                                  Xem phiếu thu
                                </button>
                                {canCollect && (
                                  <button
                                    type="button"
                                    className="button button-primary"
                                    onClick={() => openPayment(item)}
                                  >
                                    Thu tiền
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan="8" className="history-empty">
                            Không có học sinh nào còn nợ phù hợp với bộ lọc trong {formatPeriodLabel(filters.period)}.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {debtPagination.total > 0 && (
                  <div className="finance-pagination">
                    <span>
                      Tổng cộng <strong>{debtPagination.total}</strong> học sinh còn nợ · Trang{' '}
                      <strong>{debtPagination.page}</strong> / {debtPagination.totalPages || 1}
                    </span>
                    <div>
                      <button
                        type="button"
                        disabled={debtPagination.page <= 1}
                        onClick={() => changeDebtPage(debtPagination.page - 1)}
                      >
                        ‹ Trang trước
                      </button>
                      <button
                        type="button"
                        disabled={debtPagination.page >= debtPagination.totalPages}
                        onClick={() => changeDebtPage(debtPagination.page + 1)}
                      >
                        Trang sau ›
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {/* ================= TAB 3: DUYỆT HOÀN PHÍ ================= */}
        {tab === 'refunds' && (
          <section className="finance-panel">
            <div className="finance-panel-header">
              <div className="finance-panel-title">
                <p className="card-kicker">PHÊ DUYỆT HOÀN TRẢ HỌC PHÍ & TIỀN ĂN</p>
                <h2>
                  {isPrincipalRole ? 'Xét duyệt đề nghị hoàn phí cho phụ huynh' : 'Quản lý đề nghị hoàn phí & chi trả'}
                </h2>
                <p>
                  Áp dụng khi trẻ thôi học giữa chừng hoặc thừa tiền ăn bán trú cần hoàn trả lại bằng tiền mặt/chuyển khoản.
                </p>
              </div>
              <div className="classroom-actions">
                <button type="button" className="button button-secondary" onClick={loadRefundQueue}>
                  <Icon name="refresh" size={16} />
                  Làm mới danh sách
                </button>
              </div>
            </div>

            <div className="finance-guide-banner" aria-label="Quy trình 3 bước hoàn trả học phí">
              <div className={`finance-guide-step ${canManageInvoices ? 'is-highlight' : ''}`}>
                <span className="finance-guide-num">1</span>
                <div>
                  <strong>Kế toán kiểm tra & lập đề nghị</strong>
                  <span>Đối chiếu số tiền phụ huynh đã đóng và ghi rõ lý do cần hoàn phí.</span>
                </div>
              </div>
              <div className={`finance-guide-step ${isPrincipalRole ? 'is-highlight' : ''}`}>
                <span className="finance-guide-num">2</span>
                <div>
                  <strong>Hiệu trưởng xét duyệt tại đây</strong>
                  <span>Kiểm tra lý do, số tiền hoàn và bấm Đồng ý duyệt hoặc Từ chối ngay bên dưới.</span>
                </div>
              </div>
              <div className="finance-guide-step">
                <span className="finance-guide-num">3</span>
                <div>
                  <strong>Kế toán chi tiền & lưu chứng từ</strong>
                  <span>Chỉ sau khi Hiệu trưởng duyệt, Kế toán mới được phép chi trả thực tế cho phụ huynh.</span>
                </div>
              </div>
            </div>

            <div className="finance-subfilter-bar">
              <div className="finance-pill-group" role="group" aria-label="Lọc trạng thái đề nghị hoàn phí">
                <button
                  type="button"
                  className={`finance-filter-pill ${refundStatusFilter === 'pending' ? 'is-active' : ''}`}
                  onClick={() => setRefundStatusFilter('pending')}
                >
                  Chờ Hiệu trưởng duyệt ({pendingRefundRequests.length})
                </button>
                <button
                  type="button"
                  className={`finance-filter-pill ${refundStatusFilter === 'approved' ? 'is-active' : ''}`}
                  onClick={() => setRefundStatusFilter('approved')}
                >
                  Đã duyệt · Chờ Kế toán chi ({approvedRefundRequests.length})
                </button>
                <button
                  type="button"
                  className={`finance-filter-pill ${refundStatusFilter === 'all' ? 'is-active' : ''}`}
                  onClick={() => setRefundStatusFilter('all')}
                >
                  Tất cả đang xử lý ({refundQueue.length})
                </button>
              </div>
            </div>

            {visibleRefundQueue.length > 0 ? (
              <div className="finance-refund-list">
                {visibleRefundQueue.map((request) => {
                  const isBusy = inlineReviewingId === request._id;
                  return (
                    <article
                      key={request._id}
                      className={`finance-refund-card ${
                        request.status === 'pending' ? 'is-pending' : 'is-approved'
                      }`}
                    >
                      <div>
                        <div className="finance-refund-head">
                          <strong className="finance-refund-student">
                            {request.invoice?.studentName || 'Học sinh'}
                          </strong>
                          <span className="finance-kpi-tag">
                            {formatClassLabel(request.invoice?.className, request.invoice?.classroomId)}
                          </span>
                          <span
                            className={`finance-badge ${
                              request.status === 'pending' ? 'is-partial' : 'is-approved'
                            }`}
                          >
                            {REFUND_STATUS_TEXT[request.status] || request.status}
                          </span>
                        </div>

                        <div className="finance-refund-meta">
                          <span>Kỳ hóa đơn gốc: <strong>{request.invoice?.period || '—'}</strong></span>
                          <span>Phụ huynh đã nộp: <strong>{money(request.invoice?.paidAmount || 0)}</strong></span>
                          <span>Người trình: <strong>{request.requestedByName}</strong> ({dateText(request.createdAt)})</span>
                        </div>

                        <p className="finance-refund-reason">
                          <strong>Lý do đề nghị hoàn phí:</strong> {request.reason || 'Không có mô tả chi tiết'}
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
                          <small>Số tiền đề nghị hoàn trả</small>
                          <strong>{money(request.amount)}</strong>
                        </div>

                        {request.status === 'pending' && canReviewRefund && (
                          <>
                            <input
                              type="text"
                              maxLength={500}
                              className="finance-refund-note-input"
                              placeholder="Ghi chú duyệt hoặc lý do từ chối (tối thiểu 5 ký tự)..."
                              aria-label="Ghi chú phê duyệt hoặc lý do từ chối hoàn phí"
                              value={inlineRefundNotes[request._id] || ''}
                              onChange={(e) =>
                                setInlineRefundNotes((prev) => ({ ...prev, [request._id]: e.target.value }))
                              }
                            />
                            <div className="finance-refund-actions">
                              <button
                                type="button"
                                className="button button-approve-solid"
                                disabled={Boolean(inlineReviewingId)}
                                aria-busy={isBusy}
                                onClick={() => handleInlineRefundReview(request, 'approved')}
                              >
                                <Icon name="check" size={16} />
                                {isBusy ? 'Đang xử lý...' : 'Đồng ý duyệt'}
                              </button>
                              <button
                                type="button"
                                className="button button-danger"
                                disabled={Boolean(inlineReviewingId)}
                                onClick={() => handleInlineRefundReview(request, 'rejected')}
                              >
                                Từ chối
                              </button>
                              <button
                                type="button"
                                className="button button-secondary"
                                onClick={() =>
                                  openAdjustment({
                                    _id: request.invoiceId,
                                    studentName: request.invoice?.studentName || 'Học sinh',
                                    period: request.invoice?.period || ''
                                  })
                                }
                              >
                                Xem hồ sơ gốc
                              </button>
                            </div>
                          </>
                        )}

                        {request.status === 'pending' && !canReviewRefund && (
                          <div className="finance-refund-actions">
                            <button
                              type="button"
                              className="button button-secondary"
                              onClick={() =>
                                openAdjustment({
                                  _id: request.invoiceId,
                                  studentName: request.invoice?.studentName || 'Học sinh',
                                  period: request.invoice?.period || ''
                                })
                              }
                            >
                              Xem chi tiết yêu cầu
                            </button>
                          </div>
                        )}

                        {request.status === 'approved' && (
                          <div className="finance-refund-actions">
                            {canManageInvoices ? (
                              <button
                                type="button"
                                className="button button-primary"
                                onClick={() =>
                                  openAdjustment({
                                    _id: request.invoiceId,
                                    studentName: request.invoice?.studentName || 'Học sinh',
                                    period: request.invoice?.period || ''
                                  })
                                }
                              >
                                Nhập chứng từ chi tiền
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="button button-secondary"
                                onClick={() =>
                                  openAdjustment({
                                    _id: request.invoiceId,
                                    studentName: request.invoice?.studentName || 'Học sinh',
                                    period: request.invoice?.period || ''
                                  })
                                }
                              >
                                Xem chi tiết đã duyệt
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="finance-empty-box">
                <span className="finance-empty-icon" aria-hidden="true">
                  <Icon name="check" size={24} />
                </span>
                <strong>
                  {refundStatusFilter === 'pending'
                    ? 'Hiện không có đề nghị hoàn phí nào chờ Hiệu trưởng duyệt'
                    : 'Không có hồ sơ hoàn phí nào trong mục này'}
                </strong>
                <p>
                  Khi Kế toán gửi đề nghị hoàn trả tiền ăn hoặc học phí cho phụ huynh, hồ sơ sẽ hiển thị rõ ràng tại đây để Hiệu trưởng xét duyệt chỉ với 1 thao tác.
                </p>
              </div>
            )}
          </section>
        )}

        {/* ================= TAB 4: TỔNG HỢP THEO LỚP ================= */}
        {tab === 'report' && (
          <section className="finance-panel">
            <div className="finance-panel-header">
              <div className="finance-panel-title">
                <p className="card-kicker">BÁO CÁO KẾT QUẢ THU HỌC PHÍ TỪNG LỚP</p>
                <h2>Tổng hợp tiến độ thu {formatPeriodLabel(report?.period || filters.period)}</h2>
                <p>
                  So sánh nhanh tiến độ thu học phí, số học sinh đã nộp đủ và số tiền còn nợ giữa các lớp trong trường.
                </p>
              </div>
              <div className="classroom-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => handleExportInvoices({ period: filters.period, format: 'report' })}
                  disabled={exporting}
                >
                  <Icon name="download" size={16} />
                  {exporting ? 'Đang xuất...' : 'Xuất Excel báo cáo lớp'}
                </button>
              </div>
            </div>

            {report && filteredClassReportRows.length > 0 ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Lớp học</th>
                      <th>Số phiếu thu</th>
                      <th>Tổng phải thu</th>
                      <th>Đã thực thu</th>
                      <th>Còn nợ</th>
                      <th>Học sinh nộp đủ</th>
                      <th>Tỷ lệ hoàn thành</th>
                      <th>Chi tiết lớp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredClassReportRows.map((item) => {
                      const totalAmt = Number(item.totalAmount) || 0;
                      const paidAmt = Number(item.paidAmount) || 0;
                      const remainAmt = Math.max(0, totalAmt - paidAmt);
                      const pct = totalAmt > 0 ? Math.round((paidAmt / totalAmt) * 100) : 0;
                      const matchedClass =
                        classroomLookup.byId.get(String(item._id)) ||
                        classroomLookup.byCode.get(String(item.className || '').trim().toUpperCase());

                      return (
                        <tr key={item._id || item.className}>
                          <td>
                            <div className="finance-student-cell">
                              <strong>{formatClassLabel(item.className, item._id)}</strong>
                            </div>
                          </td>
                          <td>
                            <strong>{item.totalStudents} học sinh</strong>
                          </td>
                          <td>
                            <span className="finance-money">{money(totalAmt)}</span>
                          </td>
                          <td>
                            <span className="finance-money paid">{money(paidAmt)}</span>
                          </td>
                          <td>
                            <span className={`finance-money ${remainAmt > 0 ? 'debt' : 'zero'}`}>
                              {money(remainAmt)}
                            </span>
                          </td>
                          <td>
                            <span className={`finance-badge ${item.paidCount >= item.totalStudents ? 'is-paid' : 'is-partial'}`}>
                              {item.paidCount}/{item.totalStudents} HS
                            </span>
                          </td>
                          <td>
                            <div className="finance-class-progress">
                              <div>
                                <div
                                  className={`finance-progress-fill ${
                                    pct >= 80 ? '' : pct >= 50 ? 'is-mid' : 'is-low'
                                  }`}
                                  style={{ width: `${Math.min(100, pct)}%` }}
                                />
                              </div>
                              <b>{pct}%</b>
                            </div>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="button button-secondary"
                              onClick={() => {
                                if (matchedClass?._id) {
                                  updateSharedClassroom(String(matchedClass._id));
                                }
                                changeTab('invoices');
                              }}
                            >
                              Xem DS lớp
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="finance-table-foot">
                    <tr>
                      <td>TỔNG CỘNG {selectedClassroomObj ? 'LỚP ĐANG CHỌN' : 'TOÀN TRƯỜNG'}</td>
                      <td>{overviewMetrics.totalInvoices} học sinh</td>
                      <td>{money(overviewMetrics.totalAmount)}</td>
                      <td style={{ color: '#065f46' }}>{money(overviewMetrics.totalPaid)}</td>
                      <td style={{ color: overviewMetrics.totalRemaining > 0 ? '#991b1b' : '#0f172a' }}>
                        {money(overviewMetrics.totalRemaining)}
                      </td>
                      <td>
                        {overviewMetrics.paidCount}/{overviewMetrics.totalInvoices} HS
                      </td>
                      <td>Đạt {overviewMetrics.collectionRate}%</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <div className="finance-empty-box">
                <strong>Chưa có số liệu tổng hợp theo lớp cho {formatPeriodLabel(filters.period)}</strong>
                <p>
                  Kỳ thu này chưa phát sinh phiếu học phí hoặc không có lớp khớp bộ lọc. Vui lòng chọn tháng khác ở thanh trên cùng.
                </p>
              </div>
            )}
          </section>
        )}

        {/* ================= TAB 5 (KẾ TOÁN/ADMIN): BIỂU PHÍ MẪU ================= */}
        {tab === 'schedules' && canManageInvoices && (
          <>
            <section className="content-card student-list-card">
              <div className="list-toolbar">
                <div>
                  <p className="card-kicker">BIỂU PHÍ CHUẨN</p>
                  <h2>Thiết lập mức thu mẫu theo tháng</h2>
                </div>
                <div className="classroom-actions">
                  <button type="button" className="button button-secondary" onClick={() => setImportModal('schedules')}>
                    <Icon name="upload" size={16} />
                    Nhập Excel
                  </button>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={handleExportSchedules}
                    disabled={exporting}
                  >
                    <Icon name="download" size={16} />
                    {exporting ? 'Đang xuất...' : 'Xuất Excel'}
                  </button>
                </div>
              </div>
              <div className="student-filter-grid">
                <label>
                  Chọn tháng áp dụng biểu phí
                  <input
                    type="month"
                    value={periodToMonthInput(filters.period)}
                    onChange={(event) => {
                      const nextPeriod = monthInputToPeriod(event.target.value);
                      if (nextPeriod) updateSharedPeriod(nextPeriod);
                    }}
                  />
                </label>
              </div>
            </section>
            {PERIOD_REGEX.test(filters.period) ? (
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
                    additionalItems: (item.additionalItems || []).map(({ name, amount }) => ({
                      name,
                      amount: String(amount)
                    })),
                    discount: String(item.discount),
                    dueDate: item.dueDate.slice(0, 10),
                    note: item.note || ''
                  }));
                  changeTab('create');
                  setNotice(
                    `Đã nạp mức thu ${item.classroomName || 'tất cả lớp'}. Bấm Xem trước để hệ thống đối soát ngày nghỉ có phép kỳ trước.`
                  );
                }}
              />
            ) : (
              <div className="form-error">Vui lòng chọn tháng thu hợp lệ.</div>
            )}
          </>
        )}

        {/* ================= TAB 6 (KẾ TOÁN/ADMIN): LẬP HỌC PHÍ ĐẦU THÁNG ================= */}
        {tab === 'create' && canManageInvoices && (
          <section className="content-card student-form">
            <div className="card-heading">
              <div>
                <p className="card-kicker">LẬP HỌC PHÍ ĐẦU THÁNG</p>
                <h2>Phát hành phiếu thu học phí & tự động trừ tiền ăn nghỉ phép</h2>
              </div>
            </div>
            <form className="student-form-grid" onSubmit={submitInvoices}>
              <label>
                Lớp áp dụng *
                <select
                  value={form.applyToAll ? '__all__' : form.classroomId}
                  onChange={(e) => {
                    setStudentCreditOverrides({});
                    setForm({
                      ...form,
                      applyToAll: e.target.value === '__all__',
                      classroomId: e.target.value === '__all__' ? '' : e.target.value
                    });
                  }}
                  required
                >
                  <option value="">Chọn lớp</option>
                  <option value="__all__">Tất cả lớp đang hoạt động</option>
                  {classrooms.map((item) => (
                    <option key={item._id} value={item._id}>
                      {item.name}
                    </option>
                  ))}
                </select>
                <small>
                  {form.applyToAll
                    ? 'Áp dụng cho toàn bộ học sinh đang theo học ở tất cả lớp.'
                    : 'Chỉ tạo hóa đơn cho học sinh đang theo học của lớp đã chọn.'}
                </small>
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
                <small>
                  Kỳ hóa đơn: <strong>{form.period}</strong>
                </small>
              </label>

              <label>
                Học phí chính (VNĐ) *
                <input
                  type="number"
                  min="0"
                  value={form.tuitionBase}
                  onChange={(e) => setForm({ ...form, tuitionBase: e.target.value })}
                  placeholder="VD: 1500000"
                  required
                />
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
                <input
                  type="number"
                  min="0"
                  value={form.busFee}
                  onChange={(e) => setForm({ ...form, busFee: e.target.value })}
                />
              </label>

              <label>
                Giảm trừ chung (VNĐ)
                <input
                  type="number"
                  min="0"
                  value={form.discount}
                  onChange={(e) => setForm({ ...form, discount: e.target.value })}
                />
              </label>

              <label>
                Hạn thanh toán *
                <input
                  type="date"
                  value={form.dueDate}
                  onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                  required
                />
              </label>

              <div
                className="form-wide content-card"
                style={{ padding: '16px 18px', background: '#f8fafc', border: '1px solid #cbd5e1', boxShadow: 'none' }}
              >
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    marginBottom: form.deductPriorMeal ? '12px' : 0
                  }}
                >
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
                      <small>
                        Hệ thống đếm số buổi <strong>Nghỉ có phép</strong> trong tháng {form.creditPeriod || 'trước'}.
                      </small>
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
                        placeholder={
                          Number(form.mealFee) > 0
                            ? `Mặc định tự tính: ${new Intl.NumberFormat('vi-VN').format(Math.round(Number(form.mealFee) / 22))} đ/ngày`
                            : 'VD: 35000 hoặc 40000'
                        }
                      />
                      <small>Để trống để tự chia Tiền ăn / 22 ngày, hoặc nhập mức cố định của trường (VD: 35.000 đ).</small>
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
                    <input
                      aria-label={`Tên khoản thu thêm ${index + 1}`}
                      value={item.name}
                      onChange={(e) => updateAdditionalItem(index, 'name', e.target.value)}
                      placeholder="Tên khoản thu, ví dụ: Đồng phục"
                      required
                    />
                    <input
                      aria-label={`Số tiền khoản thu thêm ${index + 1}`}
                      type="number"
                      min="1"
                      value={item.amount}
                      onChange={(e) => updateAdditionalItem(index, 'amount', e.target.value)}
                      placeholder="Số tiền (VNĐ)"
                      required
                    />
                    <button
                      type="button"
                      className="button button-danger"
                      onClick={() => removeAdditionalItem(index)}
                      aria-label={`Xóa khoản thu ${index + 1}`}
                    >
                      Xóa
                    </button>
                  </div>
                ))}
                <button type="button" className="button button-secondary invoice-add-item" onClick={addAdditionalItem}>
                  ＋ Thêm khoản thu
                </button>
              </div>

              <label className="form-wide">
                Ghi chú trên phiếu thu
                <textarea
                  value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                  placeholder="Nội dung ghi chú chung cho kỳ thu này"
                />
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
                  {issuingInvoices
                    ? 'Đang xử lý...'
                    : activePreview
                      ? 'Xác nhận phát hành hóa đơn'
                      : '1. Xem trước & Đối soát ngày nghỉ'}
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
                  {activePreview.studentCount} học sinh · Tổng thực thu:{' '}
                  {money(livePreviewSummary ? livePreviewSummary.totalAmount : activePreview.totalAmount)}
                </h2>
                <p>
                  Mức chuẩn trước khấu trừ: {money(activePreview.perStudent)} / HS
                  {activePreview.dailyMealCreditRate > 0
                    ? ` · Đơn giá hoàn ăn kỳ ${activePreview.mealCreditPeriod}: ${money(activePreview.dailyMealCreditRate)}/ngày`
                    : ''}
                  {livePreviewSummary?.totalDeduction > 0
                    ? ` · Tổng trừ tiền ăn: −${money(livePreviewSummary.totalDeduction)}`
                    : ''}
                </p>
              </div>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Lớp</th>
                    <th>Học sinh đang học</th>
                    <th>Đã có hóa đơn kỳ này</th>
                  </tr>
                </thead>
                <tbody>
                  {activePreview.byClass.map((item) => (
                    <tr key={item.classroomId}>
                      <td>
                        <strong>{item.name}</strong>
                      </td>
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
                  <h3 style={{ margin: 0, fontSize: '15.5px', color: '#0f172a' }}>
                    Chi tiết tiền ăn trừ lùi & số phải thu từng học sinh (có thể sửa tay nếu cần)
                  </h3>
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
                            <td>
                              <strong>{row.fullName}</strong>
                            </td>
                            <td>{formatClassLabel(row.className)}</td>
                            <td>
                              {row.absentDays > 0 ? (
                                <span className="finance-badge is-partial">{row.absentDays} ngày</span>
                              ) : (
                                <span style={{ color: '#475569', fontWeight: 600 }}>0 ngày</span>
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
                                style={{ width: '155px', padding: '6px 10px', borderRadius: '8px', border: '1.5px solid #64748b' }}
                              />
                            </td>
                            <td>
                              <span className="finance-money">{money(row.effectiveTotal)}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            <p style={{ padding: '14px 24px 20px', margin: 0, color: '#1e293b', fontWeight: 600 }}>
              {activePreview.canCreate
                ? 'Số liệu đã sẵn sàng. Bấm nút "Xác nhận phát hành hóa đơn" phía trên để lưu chính thức.'
                : 'Không thể lập: lớp trống hoặc đã có hóa đơn trong kỳ này. Hãy kiểm tra lại trước khi tiếp tục.'}
            </p>
          </section>
        )}
      </div>

      {/* ================= CÁC HỘP THOẠI MODAL ================= */}
      {canManageInvoices &&
        bulkItem &&
        createPortal(
          <div className="modal-backdrop">
            <form className="content-card student-form finance-invoice-detail" onSubmit={submitBulkItem}>
              <div className="card-heading">
                <div>
                  <p className="card-kicker">BỔ SUNG KHOẢN THU HÀNG LOẠT</p>
                  <h2>Thêm vào các phiếu học phí đã lập</h2>
                  <p>Khoản thu được cộng trực tiếp vào phiếu học phí chưa hủy, không tạo trùng phiếu mới.</p>
                </div>
                <button type="button" className="button button-secondary" onClick={() => setBulkItem(null)}>
                  Đóng
                </button>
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
                  <select
                    value={bulkItem.classroomId}
                    onChange={(e) => setBulkItem({ ...bulkItem, classroomId: e.target.value })}
                  >
                    <option value="">Tất cả lớp</option>
                    {classrooms.map((item) => (
                      <option key={item._id} value={item._id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Tên khoản thu
                  <input
                    value={bulkItem.name}
                    onChange={(e) => setBulkItem({ ...bulkItem, name: e.target.value })}
                    placeholder="Ví dụ: Dã ngoại / Học phẩm đầu kỳ"
                    maxLength="120"
                    required
                  />
                </label>
                <label>
                  Số tiền / học sinh (VNĐ)
                  <input
                    type="number"
                    min="1"
                    value={bulkItem.amount}
                    onChange={(e) => setBulkItem({ ...bulkItem, amount: e.target.value })}
                    placeholder="100000"
                    required
                  />
                </label>
                <label className="form-wide">
                  Lý do / ghi chú
                  <textarea
                    value={bulkItem.reason}
                    onChange={(e) => setBulkItem({ ...bulkItem, reason: e.target.value })}
                    placeholder="Ví dụ: Thu bổ sung theo thông báo nhà trường..."
                    maxLength="1000"
                  />
                </label>
              </div>
              <div className="form-actions">
                <button className="button button-primary" disabled={bulkSubmitting}>
                  {bulkSubmitting ? 'Đang bổ sung...' : 'Thêm vào phiếu thu phù hợp'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Modal Xem Chi tiết Phiếu thu học phí */}
      {invoiceDetail &&
        createPortal(
          <div
            className="modal-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) setInvoiceDetail(null);
            }}
          >
            <section className="content-card student-form finance-invoice-detail">
              <div className="card-heading">
                <div>
                  <p className="card-kicker">CHI TIẾT PHIẾU THU HỌC PHÍ</p>
                  <h2>
                    {invoiceDetail.studentName} · Kỳ {invoiceDetail.period}
                  </h2>
                  <p>
                    {formatClassLabel(invoiceDetail.className, invoiceDetail.classroomId)} · Trạng thái:{' '}
                    <strong>{STATUS_LABELS[invoiceDetail.status] || invoiceDetail.status}</strong>
                  </p>
                </div>
                <button type="button" className="button button-secondary" onClick={() => setInvoiceDetail(null)}>
                  Đóng
                </button>
              </div>

              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Khoản thu / giảm trừ</th>
                      <th>Số tiền</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoiceLines(invoiceDetail).map(([name, amount], index) => (
                      <tr key={`${name}-${index}`}>
                        <td>{name}</td>
                        <td className={amount < 0 ? 'finance-amount-discount' : 'finance-money'}>
                          {amount < 0 ? `− ${money(Math.abs(amount))}` : money(amount)}
                        </td>
                      </tr>
                    ))}
                    <tr className="finance-invoice-total">
                      <td>Tổng phải thu</td>
                      <td>{money(invoiceDetail.totalAmount)}</td>
                    </tr>
                    <tr>
                      <td>
                        <strong>Đã nộp</strong>
                      </td>
                      <td>
                        <span className="finance-money paid">{money(invoiceDetail.paidAmount || 0)}</span>
                      </td>
                    </tr>
                    <tr>
                      <td>
                        <strong>Còn phải nộp</strong>
                      </td>
                      <td>
                        <span className="finance-money debt">
                          {invoiceDetail.status === 'cancelled'
                            ? '0 đ'
                            : money(Math.max(0, (invoiceDetail.totalAmount || 0) - (invoiceDetail.paidAmount || 0)))}
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {invoiceDetail.note && (
                <p className="finance-invoice-note">
                  <strong>Ghi chú phiếu thu:</strong> {invoiceDetail.note}
                </p>
              )}

              {/* Khu vực hủy phiếu an toàn dành cho Hiệu trưởng / Admin (chỉ hiện với phiếu chưa thu đồng nào) */}
              {canCancel && invoiceDetail.status === 'unpaid' && (
                <div className="finance-modal-danger-zone">
                  <p>Phiếu này chưa phát sinh thu tiền. Nếu lập nhầm đối tượng, bạn có thể hủy phiếu tại đây.</p>
                  <button
                    type="button"
                    className="button button-danger"
                    disabled={Boolean(cancellingId)}
                    onClick={() => handleCancel(invoiceDetail)}
                  >
                    {cancellingId === invoiceDetail._id ? 'Đang hủy phiếu...' : 'Hủy phiếu thu này'}
                  </button>
                </div>
              )}
            </section>
          </div>,
          document.body
        )}

      {/* Modal Thu tiền học phí (Kế toán / Admin) */}
      {payment &&
        createPortal(
          <div className="modal-backdrop">
            <form className="content-card student-form" onSubmit={submitPayment}>
              <div className="card-heading">
                <div>
                  <p className="card-kicker">GHI NHẬN THU HỌC PHÍ</p>
                  <h2>
                    {payment.invoice.studentName} · Kỳ {payment.invoice.period}
                  </h2>
                  <p>
                    Số tiền còn phải thu:{' '}
                    <strong>{money(payment.invoice.totalAmount - payment.invoice.paidAmount)}</strong>
                  </p>
                </div>
                <div className="classroom-actions">
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={handleExportPayments}
                    disabled={exporting}
                  >
                    <Icon name="download" size={16} />
                    {exporting ? 'Đang xuất...' : 'Xuất Excel'}
                  </button>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setPayment(null)}
                    disabled={paymentSubmitting}
                  >
                    Đóng
                  </button>
                </div>
              </div>
              {paymentError && (
                <div className="form-error" role="alert">
                  {paymentError}
                </div>
              )}
              <div className="student-form-grid">
                <label>
                  Số tiền thu lần này (VNĐ)
                  <input
                    type="number"
                    min="1"
                    max={payment.invoice.totalAmount - payment.invoice.paidAmount}
                    value={payment.amount}
                    onChange={(e) => changePayment('amount', e.target.value)}
                    required
                  />
                </label>
                <label>
                  Phương thức thanh toán
                  <select value={payment.method} onChange={(e) => changePayment('method', e.target.value)}>
                    <option value="cash">Tiền mặt</option>
                    <option value="bank_transfer">Chuyển khoản ngân hàng</option>
                    <option value="ewallet">Ví điện tử</option>
                  </select>
                </label>
                {payment.method !== 'cash' && (
                  <label className="form-wide">
                    Mã giao dịch để đối soát sao kê
                    <input
                      value={payment.txnRef}
                      onChange={(e) => changePayment('txnRef', e.target.value)}
                      placeholder="Nhập mã giao dịch trên sao kê / ví điện tử"
                      maxLength="120"
                      required
                    />
                  </label>
                )}
                <label className="form-wide">
                  Ghi chú thu tiền
                  <input
                    value={payment.note}
                    onChange={(e) => changePayment('note', e.target.value)}
                    placeholder="Ví dụ: Phụ huynh nộp tại phòng Kế toán"
                  />
                </label>
              </div>
              <div className="form-actions">
                <button className="button button-primary" disabled={paymentSubmitting}>
                  {paymentSubmitting ? 'Đang ghi nhận...' : 'Xác nhận thu tiền'}
                </button>
              </div>
              <div className="table-wrap">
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
                        <td>{item.receiptNumber || `PT-LEGACY-${item._id.slice(-6)}`}</td>
                        <td>{dateText(item.paidAt)}</td>
                        <td>
                          <span className="finance-money paid">{money(item.amount)}</span>
                        </td>
                        <td>{item.txnRef || (item.method === 'cash' ? 'Tiền mặt' : 'Chưa có mã')}</td>
                        <td>
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => openReceipt(item._id)}
                          >
                            Xem biên lai
                          </button>
                        </td>
                      </tr>
                    ))}
                    {!payments.length && (
                      <tr>
                        <td colSpan="5" className="history-empty">
                          Chưa có lần thu tiền nào trước đó.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Modal Lịch sử Điều chỉnh & Hồ sơ Hoàn phí của từng Phiếu thu */}
      {adjustment &&
        createPortal(
          <div className="modal-backdrop">
            <div className="content-card student-form" style={{ width: 'min(760px, 100%)' }}>
              <div className="card-heading">
                <div>
                  <p className="card-kicker">LỊCH SỬ ĐIỀU CHỈNH & HOÀN PHÍ</p>
                  <h2>
                    {adjustment.studentName} · Kỳ {adjustment.period}
                  </h2>
                  <p>
                    Quy trình hoàn phí: Kế toán lập đề nghị ➔ Hiệu trưởng phê duyệt ➔ Kế toán chi trả & ghi số chứng từ.
                  </p>
                </div>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={adjustmentSubmitting}
                  onClick={() => {
                    adjustmentKey.current = null;
                    setAdjustment(null);
                  }}
                >
                  Đóng
                </button>
              </div>
              {error && (
                <div className="form-error" role="alert">
                  {error}
                </div>
              )}
              {canManageInvoices && (
                <form onSubmit={submitAdjustment}>
                  <div className="student-form-grid">
                    <label>
                      Loại nghiệp vụ điều chỉnh
                      <select
                        value={adjustmentForm.type}
                        onChange={(e) => changeAdjustment({ type: e.target.value })}
                      >
                        <option value="discount">Giảm trừ học phí</option>
                        <option value="surcharge">Thu thêm khoản phát sinh</option>
                        <option value="refund">Lập đề nghị hoàn tiền trình Hiệu trưởng</option>
                      </select>
                    </label>
                    <label>
                      Số tiền (VNĐ)
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={adjustmentForm.amount}
                        onChange={(e) => changeAdjustment({ amount: e.target.value })}
                        required
                      />
                    </label>
                    <label className="form-wide">
                      Lý do chi tiết (tối thiểu 5 ký tự)
                      <textarea
                        value={adjustmentForm.reason}
                        onChange={(e) => changeAdjustment({ reason: e.target.value })}
                        minLength="5"
                        maxLength="1000"
                        required
                      />
                    </label>
                  </div>
                  <div className="form-actions">
                    <button className="button button-primary" disabled={adjustmentSubmitting}>
                      {adjustmentSubmitting
                        ? 'Đang lưu...'
                        : adjustmentForm.type === 'refund'
                          ? 'Gửi đề nghị trình Hiệu trưởng duyệt'
                          : 'Lưu điều chỉnh'}
                    </button>
                  </div>
                </form>
              )}

              <div className="table-wrap" style={{ marginTop: 14 }}>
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
                          <strong>{ADJUSTMENT_TEXT[item.type] || item.type}</strong>
                        </td>
                        <td>
                          <span className="finance-money">{money(item.amount)}</span>
                        </td>
                        <td>{item.reason}</td>
                        <td>{item.recordedByName}</td>
                      </tr>
                    ))}
                    {!adjustments.length && (
                      <tr>
                        <td colSpan="5" className="history-empty">
                          Phiếu thu này chưa có biến động điều chỉnh nào.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="card-heading" style={{ paddingLeft: 0, paddingRight: 0 }}>
                <div>
                  <p className="card-kicker">ĐỀ NGHỊ HOÀN PHÍ CỦA PHIẾU NÀY</p>
                  <h3>Trạng thái xét duyệt & chi trả</h3>
                </div>
              </div>

              {refundRequests.map((request) => (
                <div
                  key={request._id}
                  className="content-card"
                  style={{ padding: 16, marginBottom: 12, border: '1.5px solid #cbd5e1' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <strong style={{ fontSize: 16, color: '#0f172a' }}>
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
                      {REFUND_STATUS_TEXT[request.status] || request.status}
                    </span>
                  </div>
                  <p style={{ margin: '8px 0', color: '#1e293b', fontSize: 14 }}>
                    <strong>Lý do:</strong> {request.reason} · <strong>Người trình:</strong> {request.requestedByName} (
                    {dateText(request.createdAt)})
                  </p>
                  {request.reviewedByName && (
                    <p style={{ margin: '4px 0 8px', color: '#334155', fontSize: 13.5 }}>
                      <strong>Người duyệt:</strong> {request.reviewedByName} · Ghi chú:{' '}
                      {request.reviewNote || 'Không ghi chú'}
                    </p>
                  )}

                  {request.status === 'pending' && canReviewRefund && (
                    <div style={{ marginTop: 10 }}>
                      <label>
                        Ghi chú phê duyệt hoặc lý do từ chối (tối thiểu 5 ký tự nếu từ chối)
                        <input
                          maxLength="500"
                          value={refundReviewNote}
                          onChange={(event) => setRefundReviewNote(event.target.value)}
                        />
                      </label>
                      <div className="form-actions">
                        <button
                          type="button"
                          className="button button-danger"
                          disabled={adjustmentSubmitting}
                          onClick={() => reviewRefundInModal(request, 'rejected')}
                        >
                          Từ chối
                        </button>
                        <button
                          type="button"
                          className="button button-approve-solid"
                          disabled={adjustmentSubmitting}
                          onClick={() => reviewRefundInModal(request, 'approved')}
                        >
                          Đồng ý duyệt hoàn phí
                        </button>
                      </div>
                    </div>
                  )}

                  {request.status === 'approved' && canManageInvoices && (
                    <div className="student-form-grid" style={{ marginTop: 12 }}>
                      <label>
                        Ngày chi thực tế
                        <input
                          type="date"
                          max={schoolToday()}
                          value={adjustmentForm.paidDate}
                          onChange={(event) => changeAdjustment({ paidDate: event.target.value })}
                        />
                      </label>
                      <label>
                        Phương thức chi
                        <select
                          value={adjustmentForm.method}
                          onChange={(event) => changeAdjustment({ method: event.target.value, transactionRef: '' })}
                        >
                          <option value="bank_transfer">Chuyển khoản ngân hàng</option>
                          <option value="cash">Tiền mặt</option>
                        </select>
                      </label>
                      <label>
                        Số chứng từ chi *
                        <input
                          maxLength="120"
                          placeholder="VD: PC-2026-015"
                          value={adjustmentForm.documentNumber}
                          onChange={(event) => changeAdjustment({ documentNumber: event.target.value })}
                        />
                      </label>
                      {adjustmentForm.method === 'bank_transfer' && (
                        <label>
                          Mã giao dịch ngân hàng *
                          <input
                            maxLength="120"
                            placeholder="Mã trên sao kê ngân hàng"
                            value={adjustmentForm.transactionRef}
                            onChange={(event) => changeAdjustment({ transactionRef: event.target.value })}
                          />
                        </label>
                      )}
                      <div className="form-actions form-wide">
                        <button
                          type="button"
                          className="button button-primary"
                          disabled={adjustmentSubmitting}
                          onClick={() => payRefund(request)}
                        >
                          Xác nhận đã chi trả cho phụ huynh
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {!refundRequests.length && (
                <p style={{ color: '#334155', fontSize: 14 }}>Chưa có đề nghị hoàn phí nào cho phiếu thu này.</p>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* Modal Biên lai Thu học phí */}
      {receipt &&
        createPortal(
          <div
            className="modal-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) setReceipt(null);
            }}
          >
            <section className="content-card student-form finance-receipt">
              <div className="card-heading">
                <div>
                  <p className="card-kicker">BIÊN LAI THU HỌC PHÍ</p>
                  <h2>{receipt.receiptNumber}</h2>
                </div>
                <button type="button" className="button button-secondary" onClick={() => setReceipt(null)}>
                  Đóng
                </button>
              </div>
              <div className="finance-receipt-body">
                <p>
                  <span>Học sinh</span>
                  <strong>{receipt.studentName}</strong>
                </p>
                <p>
                  <span>Lớp / kỳ thu</span>
                  <strong>
                    {formatClassLabel(receipt.className)} · {receipt.period}
                  </strong>
                </p>
                <p>
                  <span>Ngày thu</span>
                  <strong>{dateText(receipt.paidAt)}</strong>
                </p>
                <p>
                  <span>Hình thức</span>
                  <strong>
                    {{ cash: 'Tiền mặt', bank_transfer: 'Chuyển khoản', ewallet: 'Ví điện tử' }[receipt.method]}
                  </strong>
                </p>
                <p>
                  <span>Số tiền đã thu</span>
                  <strong>{money(receipt.amount)}</strong>
                </p>
                <p>
                  <span>Còn lại sau lần thu</span>
                  <strong>{money(receipt.totalAmount - receipt.paidAmount)}</strong>
                </p>
                {receipt.additionalItems?.length > 0 && (
                  <p className="finance-receipt-items">
                    <span>Khoản thu thêm</span>
                    <strong>
                      {receipt.additionalItems.map((item) => `${item.name}: ${money(item.amount)}`).join(' · ')}
                    </strong>
                  </p>
                )}
                {receipt.txnRef && (
                  <p>
                    <span>Mã giao dịch</span>
                    <strong>{receipt.txnRef}</strong>
                  </p>
                )}
                {receipt.note && (
                  <p>
                    <span>Ghi chú</span>
                    <strong>{receipt.note}</strong>
                  </p>
                )}
              </div>
              <div className="form-actions">
                <button type="button" className="button button-secondary" onClick={() => window.print()}>
                  In biên lai
                </button>
              </div>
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
