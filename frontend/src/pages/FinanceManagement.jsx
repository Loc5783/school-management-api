import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { confirmAction, alertDialog } from '../utils/confirmDialog';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import {
  addBulkInvoiceItem,
  adjustInvoice,
  cancelInvoice,
  createClassInvoices,
  createSingleStudentInvoice,
  createRefundRequest,
  previewClassInvoices,
  getDebtReport,
  getFeeSchedules,
  getFinanceClassrooms,
  getFinanceStudents,
  getFinanceReport,
  getInvoiceAdjustments,
  getInvoices,
  getPayments,
  getReceipt,
  getRefundRequests,
  notifyTuitionPeriod,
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
import CampusFilterBar from '../components/CampusFilterBar';
import ExecutiveFinanceBar from '../components/ExecutiveFinanceBar';
import Icon from '../components/Icon';
import FeeSchedulePanel from '../components/FeeSchedulePanel';
import FinanceExcelImportModal from '../components/FinanceExcelImportModal';
import { generateClientId, getStoredUser } from '../utils/storage';
import { isBranchLockedUser } from '../utils/roleWorkspaceConfig';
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

const periodToDefaultDueDate = (periodStr) => {
  if (!PERIOD_REGEX.test(String(periodStr || ''))) return '';
  const [mm, yyyy] = String(periodStr).split('-');
  return `${yyyy}-${mm}-10`;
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

const getSafeStudentName = (record) =>
  record?.studentName ||
  record?.studentId?.fullName ||
  record?.student?.fullName ||
  record?.invoice?.studentName ||
  record?.invoice?.studentId?.fullName ||
  'Học sinh lưu trữ';

const isStudentWithdrawn = (record) => {
  const stStatus =
    record?.studentStatus ||
    record?.studentId?.status ||
    record?.student?.status ||
    record?.invoice?.studentStatus ||
    record?.invoice?.studentId?.status;
  return Boolean(stStatus && !['enrolled', 'active'].includes(stStatus));
};

const withdrawnTagStyle = {
  display: 'inline-block',
  marginLeft: 6,
  padding: '1px 7px',
  borderRadius: 999,
  fontSize: 11.5,
  fontWeight: 700,
  background: '#fef2f2',
  color: '#b91c1c',
  border: '1px solid #fecaca',
  verticalAlign: 'middle'
};

const archivedClassTagStyle = {
  display: 'inline-block',
  marginLeft: 6,
  padding: '1px 7px',
  borderRadius: 999,
  fontSize: 11.5,
  fontWeight: 700,
  background: '#fffbeb',
  color: '#b45309',
  border: '1px solid #fde68a',
  verticalAlign: 'middle'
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
  const canCancel = ['admin', 'principal', 'accountant'].includes(role);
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
  const [debtSummary, setDebtSummary] = useState({ invoices: 0, partialInvoices: 0, totalDebt: 0, overdueDebt: 0 });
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
  const [notifyingPeriod, setNotifyingPeriod] = useState(false);
  const [savedFormSchedules, setSavedFormSchedules] = useState([]);
  const [singleStudentsList, setSingleStudentsList] = useState([]);
  const [previewSearch, setPreviewSearch] = useState('');
  const [previewOnlyCredit, setPreviewOnlyCredit] = useState(false);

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
    campus: '',
    classroomId: '',
    status: '',
    search: '',
    page: 1,
    debtPage: 1
  }));

  const [form, setForm] = useState(() => {
    const initPeriod = initialFinanceView().period;
    return {
      scopeMode: 'all', // 'all' | 'classroom' | 'student'
      classroomId: '',
      studentId: '',
      applyToAll: true,
      useSavedClassSchedules: true,
      notifyParents: true,
      period: initPeriod,
      tuitionBase: '1500000',
      mealFee: '600000',
      busFee: '0',
      extraFee: '0',
      additionalItems: [],
      discount: '0',
      dueDate: periodToDefaultDueDate(initPeriod),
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
    const rawId = classroomId?._id || classroomId;
    const matched =
      (rawId && classroomLookup.byId.get(String(rawId))) ||
      (rawClassName && classroomLookup.byCode.get(String(rawClassName).trim().toUpperCase()));
    if (matched) {
      if (matched.code && matched.name && matched.name !== matched.code) {
        return `${matched.name} (${matched.code})`;
      }
      return matched.name || rawClassName || 'Chưa xếp lớp';
    }
    const fallbackName = classroomId?.name || rawClassName;
    if (!fallbackName) return 'Chưa xếp lớp';
    return /^Lớp\s/i.test(fallbackName) ? fallbackName : `Lớp ${fallbackName}`;
  }, [classroomLookup]);

  const isClassroomArchived = useCallback(
    (rawClassName, classroomId, explicitStatus) => {
      if (explicitStatus && explicitStatus !== 'active') return true;
      if (classroomId?.status && classroomId.status !== 'active') return true;
      if (loading || classrooms.length === 0) return false;
      const rawId = classroomId?._id || classroomId;
      if (rawId) return !classroomLookup.byId.has(String(rawId));
      if (rawClassName) {
        return !classroomLookup.byCode.has(String(rawClassName).trim().toUpperCase());
      }
      return false;
    },
    [classroomLookup, classrooms.length, loading]
  );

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
          campus: nextFilters.campus,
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
      setDebtSummary(debtRes.data.summary || { invoices: 0, partialInvoices: 0, totalDebt: 0, overdueDebt: 0 });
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
      await exportDebts({ period: filters.period, campus: filters.campus, classroomId: filters.classroomId });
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
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('period', nextPeriod);
      return next;
    });
  };

  // Đồng bộ kỳ thu từ URL (?period=MM-YYYY) khi chuyển hướng từ Tổng quan Hiệu trưởng / Kế toán / Chuông thông báo
  const urlPeriodParam = searchParams.get('period');
  useEffect(() => {
    if (!urlPeriodParam || !PERIOD_REGEX.test(urlPeriodParam) || urlPeriodParam === filters.period) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setFilters((curr) => ({ ...curr, period: urlPeriodParam, page: 1, debtPage: 1 }));
      setForm((curr) => ({
        ...curr,
        period: urlPeriodParam,
        creditPeriod: priorPeriodOf(urlPeriodParam),
        dueDate: periodToDefaultDueDate(urlPeriodParam)
      }));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [urlPeriodParam, filters.period]);

  // Nạp sẵn danh sách Biểu phí mẫu của kỳ đang chọn trong Tab Tạo kỳ thu để Kế toán chọn 1 chạm
  useEffect(() => {
    if (tab !== 'create' || !canManageInvoices || !PERIOD_REGEX.test(form.period)) return;
    getFeeSchedules(form.period)
      .then((res) => setSavedFormSchedules(res.data?.data || []))
      .catch(() => setSavedFormSchedules([]));
  }, [tab, canManageInvoices, form.period]);

  // Nạp danh sách học sinh của lớp khi chọn chế độ lập phiếu cho 1 học sinh lẻ (giữa tháng)
  useEffect(() => {
    if (tab !== 'create' || form.scopeMode !== 'student' || !canManageInvoices) return;
    getFinanceStudents(form.classroomId ? { classroomId: form.classroomId } : {})
      .then((res) => setSingleStudentsList(res.data?.data || []))
      .catch(() => setSingleStudentsList([]));
  }, [tab, form.scopeMode, form.classroomId, canManageInvoices]);

  const updateSharedCampus = (campus) => {
    setFilters((current) => ({ ...current, campus, classroomId: '', page: 1, debtPage: 1 }));
  };

  const updateSharedClassroom = (classroomId) => {
    setFilters((current) => ({ ...current, classroomId, page: 1, debtPage: 1 }));
  };

  const campusOptions = useMemo(() => {
    const list = [...new Set(classrooms.map((c) => String(c?.campus || 'Cơ sở chính').trim()).filter(Boolean))];
    return list.length ? list : ['Cơ sở chính'];
  }, [classrooms]);

  const filteredClassroomsByCampus = useMemo(() => {
    if (!filters.campus) return classrooms;
    return classrooms.filter((c) => String(c?.campus || 'Cơ sở chính').trim() === filters.campus);
  }, [classrooms, filters.campus]);

  // Khi lọc theo 1 lớp cụ thể, ưu tiên lấy số liệu của đúng lớp đó từ report.byClass để các thẻ KPI phản ánh sát lớp đang chọn
  const selectedClassroomObj = useMemo(
    () => classrooms.find((c) => String(c._id) === String(filters.classroomId)) || null,
    [classrooms, filters.classroomId]
  );

  // Lọc danh sách hoàn phí đồng bộ theo kỳ thu (filters.period), phân hiệu và lớp đang chọn (KT-02)
  const scopedRefundQueue = useMemo(() => {
    return refundQueue.filter((item) => {
      if (filters.period && item.invoice?.period && item.invoice.period !== filters.period) {
        return false;
      }
      if (selectedClassroomObj && item.invoice?.className) {
        const invCls = String(item.invoice.className).trim().toUpperCase();
        const selName = String(selectedClassroomObj.name || '').trim().toUpperCase();
        const selCode = String(selectedClassroomObj.code || '').trim().toUpperCase();
        if (invCls !== selName && (!selCode || invCls !== selCode)) return false;
      } else if (filters.campus && item.invoice?.className) {
        const allowedNames = new Set(
          filteredClassroomsByCampus
            .flatMap((c) => [String(c.name || '').trim().toUpperCase(), String(c.code || '').trim().toUpperCase()])
            .filter(Boolean)
        );
        if (allowedNames.size > 0 && !allowedNames.has(String(item.invoice.className).trim().toUpperCase())) {
          return false;
        }
      }
      return true;
    });
  }, [refundQueue, filters.period, filters.campus, selectedClassroomObj, filteredClassroomsByCampus]);

  // Tổng hợp số liệu đồng bộ trên 4 thẻ KPI đầu trang
  const pendingRefundRequests = useMemo(
    () => scopedRefundQueue.filter((item) => item.status === 'pending'),
    [scopedRefundQueue]
  );
  const approvedRefundRequests = useMemo(
    () => scopedRefundQueue.filter((item) => item.status === 'approved'),
    [scopedRefundQueue]
  );
  const paidRefundRequests = useMemo(
    () => scopedRefundQueue.filter((item) => item.status === 'paid'),
    [scopedRefundQueue]
  );
  const pendingRefundAmount = useMemo(
    () => pendingRefundRequests.reduce((sum, item) => sum + (Number(item.amount) || 0), 0),
    [pendingRefundRequests]
  );
  const paidRefundAmount = useMemo(
    () => paidRefundRequests.reduce((sum, item) => sum + (Number(item.amount) || 0), 0),
    [paidRefundRequests]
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
        const partialCountForClass =
          matchedRow.partialCount != null
            ? Number(matchedRow.partialCount) || 0
            : Number(debtSummary.partialInvoices) || 0;
        return {
          totalInvoices: Number(matchedRow.totalStudents) || 0,
          totalAmount: totalAmt,
          totalPaid: paidAmt,
          totalRemaining: Math.max(0, totalAmt - paidAmt),
          paidCount: Number(matchedRow.paidCount) || 0,
          partialCount: partialCountForClass,
          collectionRate: rate
        };
      }
    }

    if (filters.campus && report?.byClass?.length) {
      const campusClassIdSet = new Set(filteredClassroomsByCampus.map((c) => String(c._id)));
      const campusClassNameSet = new Set(
        filteredClassroomsByCampus
          .flatMap((c) => [String(c.name || '').trim().toUpperCase(), String(c.code || '').trim().toUpperCase()])
          .filter(Boolean)
      );
      const campusRows = report.byClass.filter(
        (r) => campusClassIdSet.has(String(r._id)) || campusClassNameSet.has(String(r.className || '').trim().toUpperCase())
      );
      const totalInvoices = campusRows.reduce((sum, r) => sum + (Number(r.totalStudents) || 0), 0);
      const totalAmt = campusRows.reduce((sum, r) => sum + (Number(r.totalAmount) || 0), 0);
      const paidAmt = campusRows.reduce((sum, r) => sum + (Number(r.paidAmount) || 0), 0);
      const paidCount = campusRows.reduce((sum, r) => sum + (Number(r.paidCount) || 0), 0);
      const rate = totalAmt > 0 ? Math.round((paidAmt / totalAmt) * 100) : 0;
      return {
        totalInvoices,
        totalAmount: totalAmt,
        totalPaid: paidAmt,
        totalRemaining: Math.max(0, totalAmt - paidAmt),
        paidCount,
        partialCount: Number(debtSummary.partialInvoices) || 0,
        collectionRate: rate
      };
    }

    const totalAmt = Number(report?.totalAmount) || 0;
    const paidAmt = Number(report?.totalPaid) || 0;
    const remainingAmt = report ? Number(report.totalRemaining) || 0 : Number(debtSummary.totalDebt) || 0;
    const rate = totalAmt > 0 ? Math.round((paidAmt / totalAmt) * 100) : 0;
    const paidStudentsCount = report?.statusCounts?.paid != null
      ? Number(report.statusCounts.paid) || 0
      : (report?.byClass || []).reduce((sum, item) => sum + (Number(item.paidCount) || 0), 0);
    const partialStudentsCount = Number(report?.statusCounts?.partial) || 0;

    return {
      totalInvoices: report ? Number(report.totalInvoices) || 0 : Number(invoicePagination.total) || 0,
      totalAmount: totalAmt,
      totalPaid: paidAmt,
      totalRemaining: remainingAmt,
      paidCount: paidStudentsCount,
      partialCount: partialStudentsCount,
      collectionRate: rate
    };
  }, [selectedClassroomObj, filters.campus, filteredClassroomsByCampus, report, debtSummary.totalDebt, debtSummary.partialInvoices, invoicePagination.total]);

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
    return scopedRefundQueue;
  }, [scopedRefundQueue, refundStatusFilter, pendingRefundRequests, approvedRefundRequests]);

  const filteredClassReportRows = useMemo(() => {
    const rows = report?.byClass || [];
    if (selectedClassroomObj) {
      return rows.filter(
        (r) =>
          String(r._id) === String(selectedClassroomObj._id) ||
          String(r.className).trim().toUpperCase() === String(selectedClassroomObj.code || selectedClassroomObj.name).trim().toUpperCase()
      );
    }
    if (filters.campus) {
      const campusClassIdSet = new Set(filteredClassroomsByCampus.map((c) => String(c._id)));
      const campusClassNameSet = new Set(
        filteredClassroomsByCampus
          .flatMap((c) => [String(c.name || '').trim().toUpperCase(), String(c.code || '').trim().toUpperCase()])
          .filter(Boolean)
      );
      return rows.filter(
        (r) => campusClassIdSet.has(String(r._id)) || campusClassNameSet.has(String(r.className || '').trim().toUpperCase())
      );
    }
    return rows;
  }, [report, selectedClassroomObj, filters.campus, filteredClassroomsByCampus]);

  const baseInvoicePayload = () => ({
    classroomId: form.applyToAll ? undefined : form.classroomId,
    applyToAll: form.applyToAll,
    useSavedClassSchedules: Boolean(form.applyToAll && form.useSavedClassSchedules),
    period: form.period,
    tuitionBase: Number(form.tuitionBase) || 0,
    mealFee: Number(form.mealFee) || 0,
    busFee: Number(form.busFee) || 0,
    extraFee: Number(form.extraFee) || 0,
    additionalItems: form.additionalItems.map((item) => ({ name: item.name, amount: Number(item.amount) })),
    discount: Number(form.discount) || 0,
    dueDate: form.dueDate,
    note: form.note,
    deductPriorMeal: form.deductPriorMeal !== false,
    creditPeriod: form.deductPriorMeal !== false ? (form.creditPeriod || priorPeriodOf(form.period)) : '',
    ...(form.deductPriorMeal !== false && Number(form.dailyMealCreditRate) > 0
      ? { dailyMealCreditRate: Number(form.dailyMealCreditRate) }
      : {})
  });

  const invoiceFingerprint = JSON.stringify({ scopeMode: form.scopeMode, studentId: form.studentId, ...baseInvoicePayload() });
  const activePreview = invoicePreview?.fingerprint === invoiceFingerprint ? invoicePreview.data : null;

  // Tính toán trực tiếp tổng tiền sau khi Kế toán gõ điều chỉnh từng học sinh trên bảng Xem trước
  const livePreviewSummary = useMemo(() => {
    if (!activePreview) return null;
    const defaultPerStudent = Number(activePreview.perStudent || 0);
    const rows = (activePreview.studentCredits || []).map((row) => {
      const sid = String(row.studentId);
      const rowBase = Number(row.baseTotal ?? defaultPerStudent);
      const hasOverride = Object.prototype.hasOwnProperty.call(studentCreditOverrides, sid) && studentCreditOverrides[sid] !== '';
      const rawDeduction = hasOverride ? Number(studentCreditOverrides[sid]) : Number(row.appliedDeduction || 0);
      const safeDeduction = Number.isFinite(rawDeduction) && rawDeduction >= 0
        ? Math.min(rowBase, Math.round(rawDeduction))
        : 0;
      const finalTotal = Math.max(0, rowBase - safeDeduction);
      return {
        ...row,
        rowBase,
        hasOverride,
        effectiveDeduction: safeDeduction,
        effectiveTotal: finalTotal
      };
    });
    const billableRows = rows.filter((r) => !r.alreadyIssued);
    const totalAmount = billableRows.length
      ? billableRows.reduce((sum, r) => sum + r.effectiveTotal, 0)
      : Number(activePreview.totalAmount || 0);
    const totalDeduction = billableRows.reduce((sum, r) => sum + r.effectiveDeduction, 0);
    return { rows, billableRows, totalAmount, totalDeduction };
  }, [activePreview, studentCreditOverrides]);

  const handleNotifyBillingPeriod = async () => {
    if (notifyingPeriod) return;
    const scopeLabel = selectedClassroomObj
      ? `lớp ${selectedClassroomObj.name}`
      : 'toàn bộ học sinh có phiếu thu chưa tất toán';
    const confirmed = await confirmAction(
      `Xác nhận gửi thông báo kỳ thu học phí ${formatPeriodLabel(filters.period)} tới Phụ huynh của ${scopeLabel}? (Hệ thống tự động bỏ qua các phụ huynh đã nhận thông báo kỳ này).`
    );
    if (!confirmed) return;
    setNotifyingPeriod(true);
    setError('');
    setNotice('');
    try {
      const res = await notifyTuitionPeriod({
        period: filters.period,
        ...(filters.classroomId ? { classroomId: filters.classroomId } : {})
      });
      setNotice(res.data?.message || `Đã gửi thông báo kỳ thu học phí ${filters.period} tới Phụ huynh.`);
      window.dispatchEvent(new CustomEvent('hoanang:notifications-updated'));
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể gửi thông báo kỳ thu học phí.');
    } finally {
      setNotifyingPeriod(false);
    }
  };

  const submitInvoices = async (event) => {
    if (event?.preventDefault) event.preventDefault();
    if (issuingInvoices) return;
    setError('');
    setNotice('');
    setIssuingInvoices(true);
    try {
      // Trường hợp 1: Phát hành phiếu thu lẻ cho 1 học sinh nhập học giữa tháng
      if (form.scopeMode === 'student') {
        if (!form.studentId) {
          setError('Vui lòng chọn học sinh cần lập phiếu thu học phí.');
          return;
        }
        const singleRes = await createSingleStudentInvoice({
          ...baseInvoicePayload(),
          studentId: form.studentId,
          notifyParents: Boolean(form.notifyParents)
        });
        setNotice(singleRes.data?.message || 'Đã tạo phiếu thu học phí cho học sinh.');
        window.dispatchEvent(new CustomEvent('hoanang:notifications-updated'));
        updateSharedPeriod(form.period);
        changeTab('invoices');
        await load({ ...filters, period: form.period, page: 1 });
        return;
      }

      // Trường hợp 2: Phát hành hàng loạt cho 1 lớp hoặc toàn trường (2 bước: Xem trước -> Xác nhận phát hành)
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
        setPreviewSearch('');
        setPreviewOnlyCredit(false);
        setInvoicePreview({ fingerprint: invoiceFingerprint, data: result.data.data });
        setNotice('Đã đối soát tự động sĩ số & ngày nghỉ có phép. Vui lòng kiểm tra bảng bên dưới rồi bấm "Phát hành kỳ thu học phí".');
        return;
      }

      const canIssueNow = Boolean(activePreview.canCreate || activePreview.canCreateSupplement);
      if (!canIssueNow) {
        setError(`Tất cả ${activePreview.studentCount} học sinh trong phạm vi chọn đã được lập phiếu thu kỳ ${form.period}.`);
        return;
      }

      const res = await createClassInvoices({
        ...payload,
        skipExisting: Boolean(activePreview.existingCount > 0),
        notifyParents: Boolean(form.notifyParents)
      });
      setInvoicePreview(null);
      setStudentCreditOverrides({});
      setNotice(res.data.message || 'Đã phát hành kỳ thu học phí thành công.');
      window.dispatchEvent(new CustomEvent('hoanang:notifications-updated'));
      updateSharedPeriod(form.period);
      changeTab('invoices');
      await load({ ...filters, period: form.period, page: 1 });
    } catch (err) {
      setInvoicePreview(null);
      setError(err.response?.data?.message || 'Không thể xem trước hoặc phát hành kỳ thu. Vui lòng thử lại.');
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

  const openBulkItem = () => {
    setError('');
    setBulkItem({ period: filters.period, classroomId: filters.classroomId, name: '', amount: '', reason: '' });
  };
  const submitBulkItem = async (event) => {
    event.preventDefault();
    if (bulkSubmitting) return;
    if (!(await confirmAction(`Thêm khoản “${bulkItem.name}” vào tất cả hóa đơn chưa hủy của ${bulkItem.classroomId ? 'lớp đã chọn' : 'toàn bộ các lớp'} trong kỳ ${bulkItem.period}?`))) return;
    setBulkSubmitting(true);
    setError('');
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
    const studentLabel = getSafeStudentName(adjustment);
    const confirmMsg =
      decision === 'approved'
        ? `Xác nhận PHÊ DUYỆT hoàn phí ${money(request.amount)} cho học sinh ${studentLabel}?`
        : `Xác nhận TỪ CHỐI đề nghị hoàn phí ${money(request.amount)} của học sinh ${studentLabel}?`;
    if (!(await confirmAction(confirmMsg))) {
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
    const studentLabel = getSafeStudentName(request);
    const confirmMsg =
      decision === 'approved'
        ? `Xác nhận PHÊ DUYỆT hoàn phí ${money(request.amount)} cho học sinh ${studentLabel}?`
        : `Xác nhận TỪ CHỐI đề nghị hoàn phí ${money(request.amount)} của học sinh ${studentLabel}?`;
    if (!(await confirmAction(confirmMsg))) {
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
  const [cancelModal, setCancelModal] = useState({ invoice: null, reason: '', error: '' });
  const [remindingDebts, setRemindingDebts] = useState(false);

  const handleRequestCancel = async (invoice) => {
    if (cancellingId || !invoice) return;
    if (invoice.status === 'paid' || invoice.status === 'partial' || Number(invoice.paidAmount) > 0) {
      const blockedMsg = 'Không thể hủy hóa đơn đã phát sinh giao dịch thu tiền. Vui lòng sử dụng chức năng Điều chỉnh / Hoàn phí.';
      setError(blockedMsg);
      await alertDialog(blockedMsg);
      return;
    }
    setCancelModal({ invoice, reason: '', error: '' });
  };

  const submitCancelInvoice = async (event) => {
    event.preventDefault();
    const targetInvoice = cancelModal.invoice;
    if (!targetInvoice || cancellingId) return;
    const trimmedReason = cancelModal.reason.trim();
    if (trimmedReason.length < 5) {
      setCancelModal((prev) => ({ ...prev, error: 'Vui lòng nhập lý do hủy phiếu rõ ràng (ít nhất 5 ký tự).' }));
      return;
    }
    setCancellingId(targetInvoice._id);
    setCancelModal((prev) => ({ ...prev, error: '' }));
    try {
      const res = await cancelInvoice(targetInvoice._id, trimmedReason);
      setNotice(res.data.message || 'Đã hủy phiếu học phí.');
      setCancelModal({ invoice: null, reason: '', error: '' });
      if (invoiceDetail && String(invoiceDetail._id) === String(targetInvoice._id)) {
        setInvoiceDetail(null);
      }
      await load();
    } catch (err) {
      const errMsg = err.response?.data?.message || 'Không thể hủy phiếu học phí.';
      setCancelModal((prev) => ({ ...prev, error: errMsg }));
      setError(errMsg);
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
      !(await confirmAction(
        `Gửi nhắc ${overdueOnly ? 'các khoản quá hạn' : 'toàn bộ công nợ'} kỳ ${filters.period} cho phụ huynh đã liên kết? Mỗi khoản chỉ được nhắc tối đa 1 lần trong ngày.`
      ))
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
        <CampusFilterBar
          campuses={campusOptions}
          selectedCampus={filters.campus || 'all'}
          onSelectCampus={(next) => updateSharedCampus(next === 'all' ? '' : next)}
          canManageCampuses={role === 'admin' && !isBranchLockedUser(getStoredUser())}
        />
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
                <span>Phân hiệu</span>
                <select
                  className="finance-class-select"
                  aria-label="Lọc theo phân hiệu"
                  value={filters.campus}
                  onChange={(e) => updateSharedCampus(e.target.value)}
                  style={{ minWidth: 175 }}
                >
                  <option value="">Tất cả phân hiệu ({campusOptions.length})</option>
                  {campusOptions.map((campusName) => (
                    <option key={campusName} value={campusName}>
                      {campusName}
                    </option>
                  ))}
                </select>
              </label>

              <label className="finance-control-group">
                <span>Phạm vi lớp học</span>
                <select
                  className="finance-class-select"
                  value={filters.classroomId}
                  onChange={(e) => updateSharedClassroom(e.target.value)}
                >
                  <option value="">Tất cả các lớp ({filteredClassroomsByCampus.length} lớp)</option>
                  {filteredClassroomsByCampus.map((item) => (
                    <option key={item._id} value={item._id}>
                      {item.code && item.name !== item.code ? `${item.name} (${item.code})` : item.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="finance-shared-actions">
              {(filters.campus || filters.classroomId || filters.status || filters.search) && (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setFilters((curr) => ({ ...curr, campus: '', classroomId: '', status: '', search: '', page: 1, debtPage: 1 }))}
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
                <span className="finance-kpi-tag">Thu đạt {overviewMetrics.collectionRate}% số tiền</span>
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
                {overviewMetrics.paidCount}/{overviewMetrics.totalInvoices} phiếu đã tất toán đủ
                {overviewMetrics.partialCount > 0 ? ` (${overviewMetrics.partialCount} phiếu đóng một phần)` : ''}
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
                    : paidRefundRequests.length > 0
                      ? `Đã chi hoàn trả ${paidRefundRequests.length} khoản (${money(paidRefundAmount)})`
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
                    { key: 'schedules', label: 'Biểu phí mẫu', badge: null, urgent: false },
                    { key: 'create', label: '＋ Tạo kỳ thu tiền', badge: null, urgent: false }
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
                {['admin', 'principal', 'accountant'].includes(role) && invoices.length > 0 && (
                  <button
                    type="button"
                    className="button button-soft-emerald"
                    onClick={handleNotifyBillingPeriod}
                    disabled={notifyingPeriod}
                    title="Gửi thông báo kỳ thu học phí lịch sự đầu tháng tới Phụ huynh (chỉ gửi cho phụ huynh chưa nhận thông báo kỳ này)"
                  >
                    <Icon name="bell" size={16} />
                    {notifyingPeriod ? 'Đang gửi thông báo...' : 'Gửi thông báo kỳ thu'}
                  </button>
                )}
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
                placeholder="Tìm theo tên học sinh (có/không dấu) hoặc mã HS..."
                aria-label="Tìm học sinh theo tên hoặc mã học sinh"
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
                        <th className="col-actions-sticky">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoices.length ? (
                        invoices.map((item) => {
                          const remaining = Math.max(0, (Number(item.totalAmount) || 0) - (Number(item.paidAmount) || 0));
                          const studentInactive = isStudentWithdrawn(item);
                          const classArchived = isClassroomArchived(item.className, item.classroomId, item.classroomStatus);
                          const cannotDirectCancel = Number(item.paidAmount) > 0 || item.status !== 'unpaid';
                          return (
                            <tr key={item._id}>
                              <td>
                                <div className="finance-student-cell">
                                  <strong>
                                    {getSafeStudentName(item)}
                                    {studentInactive && <span style={withdrawnTagStyle}>(Đã thôi học)</span>}
                                  </strong>
                                  <span>
                                    {item.studentCode ? `${item.studentCode} · ` : ''}
                                    {formatClassLabel(item.className, item.classroomId)}
                                    {classArchived && <span style={archivedClassTagStyle}>(Lớp đã lưu trữ)</span>}
                                    {item.additionalItems?.length ? ` · +${item.additionalItems.length} khoản` : ''}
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
                              <td className="col-actions-sticky">
                                <div
                                  className="classroom-actions"
                                  style={{ gap: 6, flexWrap: 'nowrap', justifyContent: 'flex-end' }}
                                >
                                  <button
                                    type="button"
                                    className="button button-secondary"
                                    style={{ minHeight: 34, padding: '0 10px', fontSize: 12.5, whiteSpace: 'nowrap' }}
                                    onClick={() => setInvoiceDetail(item)}
                                  >
                                    Chi tiết
                                  </button>
                                  {canCollect && item.status !== 'paid' && item.status !== 'cancelled' && (
                                    <button
                                      type="button"
                                      className="button button-primary"
                                      style={{ minHeight: 34, padding: '0 10px', fontSize: 12.5, whiteSpace: 'nowrap' }}
                                      onClick={() => openPayment(item)}
                                    >
                                      Thu tiền
                                    </button>
                                  )}
                                  {item.status !== 'cancelled' && (
                                    <button
                                      type="button"
                                      className="button button-secondary"
                                      style={{ minHeight: 34, padding: '0 10px', fontSize: 12.5, whiteSpace: 'nowrap' }}
                                      onClick={() => openAdjustment(item)}
                                    >
                                      {canManageInvoices ? 'Điều chỉnh' : 'LS điều chỉnh'}
                                    </button>
                                  )}
                                  {canCancel && item.status !== 'cancelled' && (
                                    <button
                                      type="button"
                                      className="button button-danger"
                                      style={{ minHeight: 34, padding: '0 10px', fontSize: 12.5, whiteSpace: 'nowrap' }}
                                      disabled={Boolean(cancellingId) || cannotDirectCancel}
                                      title={
                                        cannotDirectCancel
                                          ? 'Phiếu đã phát sinh thu tiền hoặc không ở trạng thái Chưa nộp nên không thể hủy trực tiếp'
                                          : 'Hủy phiếu thu chưa phát sinh giao dịch'
                                      }
                                      aria-busy={cancellingId === item._id}
                                      onClick={() => handleRequestCancel(item)}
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
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '14px 0' }}>
                              <span>
                                {filters.status || filters.search
                                  ? `Không có phiếu thu học phí nào khớp bộ lọc trong ${formatPeriodLabel(filters.period)}.`
                                  : `Chưa phát hành kỳ thu học phí cho ${formatPeriodLabel(filters.period)}.`}
                              </span>
                              {canManageInvoices && !filters.status && !filters.search && (
                                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                                  <button
                                    type="button"
                                    className="button button-primary"
                                    onClick={() => {
                                      setForm((prev) => ({
                                        ...prev,
                                        period: filters.period,
                                        creditPeriod: priorPeriodOf(filters.period),
                                        dueDate: periodToDefaultDueDate(filters.period)
                                      }));
                                      changeTab('create');
                                    }}
                                  >
                                    ＋ Tạo kỳ thu tiền {formatPeriodLabel(filters.period)}
                                  </button>
                                  <button
                                    type="button"
                                    className="button button-secondary"
                                    onClick={() => changeTab('schedules')}
                                  >
                                    Thiết lập Biểu phí mẫu
                                  </button>
                                </div>
                              )}
                            </div>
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
                        <th className="col-actions-sticky">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDebts.length ? (
                        filteredDebts.map((item) => (
                          <tr key={item._id}>
                            <td>
                              <div className="finance-student-cell">
                                <strong>
                                  {getSafeStudentName(item)}
                                  {isStudentWithdrawn(item) && <span style={withdrawnTagStyle}>(Đã thôi học)</span>}
                                </strong>
                                <span>
                                  {formatClassLabel(item.className, item.classroomId)}
                                  {isClassroomArchived(item.className, item.classroomId, item.classroomStatus) && (
                                    <span style={archivedClassTagStyle}>(Lớp đã lưu trữ)</span>
                                  )}
                                </span>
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
                            <td className="col-actions-sticky">
                              <div className="classroom-actions" style={{ gap: 6, flexWrap: 'nowrap', justifyContent: 'flex-end' }}>
                                <button
                                  type="button"
                                  className="button button-secondary"
                                  style={{ minHeight: 34, padding: '0 10px', fontSize: 12.5, whiteSpace: 'nowrap' }}
                                  onClick={() => setInvoiceDetail(item)}
                                >
                                  Chi tiết
                                </button>
                                {canCollect && (
                                  <button
                                    type="button"
                                    className="button button-primary"
                                    style={{ minHeight: 34, padding: '0 10px', fontSize: 12.5, whiteSpace: 'nowrap' }}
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
                  Tất cả đang xử lý ({scopedRefundQueue.length})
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
                            {getSafeStudentName(request)}
                            {isStudentWithdrawn(request) && <span style={withdrawnTagStyle}>(Đã thôi học)</span>}
                          </strong>
                          <span className="finance-kpi-tag">
                            {formatClassLabel(request.invoice?.className, request.invoice?.classroomId)}
                            {isClassroomArchived(
                              request.invoice?.className,
                              request.invoice?.classroomId,
                              request.invoice?.classroomStatus
                            ) && ' (Lớp đã lưu trữ)'}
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
                              <strong>
                                {formatClassLabel(item.className, item._id)}
                                {isClassroomArchived(item.className, item._id, item.classroomStatus) && (
                                  <span style={archivedClassTagStyle}>(Lớp đã lưu trữ)</span>
                                )}
                              </strong>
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
            <section className="finance-schedule-period-card">
              <div className="finance-schedule-period-copy">
                <p className="card-kicker">BIỂU PHÍ CHUẨN THEO KỲ</p>
                <h2>Thiết lập mức thu mẫu theo tháng</h2>
                <p>
                  Chọn tháng áp dụng để cấu hình biểu phí chuẩn toàn trường hoặc mức thu riêng cho từng lớp học.
                </p>
              </div>
              <div className="finance-control-group">
                <span>Chọn tháng áp dụng biểu phí</span>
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
                    aria-label="Chọn tháng áp dụng biểu phí"
                    value={periodToMonthInput(filters.period)}
                    onChange={(event) => {
                      const nextPeriod = monthInputToPeriod(event.target.value);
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
            </section>
            {PERIOD_REGEX.test(filters.period) ? (
              <FeeSchedulePanel
                key={filters.period}
                period={filters.period}
                classrooms={classrooms}
                onNotice={setNotice}
                onError={setError}
                onOpenImport={() => setImportModal('schedules')}
                onExport={handleExportSchedules}
                exporting={exporting}
                onApply={(item) => {
                  setForm((prev) => ({
                    ...prev,
                    scopeMode: item.classroomId ? 'classroom' : 'all',
                    classroomId: item.classroomId || '',
                    applyToAll: !item.classroomId,
                    period: item.period,
                    creditPeriod: priorPeriodOf(item.period),
                    tuitionBase: String(item.tuitionBase || 0),
                    mealFee: String(item.mealFee || 0),
                    busFee: String(item.busFee || 0),
                    extraFee: String(item.extraFee || 0),
                    additionalItems: (item.additionalItems || []).map(({ name, amount }) => ({
                      name,
                      amount: String(amount)
                    })),
                    discount: String(item.discount || 0),
                    dueDate: item.dueDate ? String(item.dueDate).slice(0, 10) : periodToDefaultDueDate(item.period),
                    note: item.note || ''
                  }));
                  changeTab('create');
                  setNotice(
                    `Đã nạp biểu phí "${item.classroomName || 'Tất cả lớp'}". Bấm "Xem trước & Đối soát ngày nghỉ" để kiểm tra trước khi phát hành.`
                  );
                }}
              />
            ) : (
              // NOTE: Giữ hiển thị tại chỗ (không chuyển toast) vì đây là nội dung thay thế cho cả khu biểu phí.
              <div className="form-error" data-toast="off">Vui lòng chọn tháng thu hợp lệ.</div>
            )}
          </>
        )}

        {/* ================= TAB TẠO KỲ THU TIỀN (KẾ TOÁN/ADMIN): QUY TRÌNH 3 BƯỚC ĐƠN GIẢN ================= */}
        {tab === 'create' && canManageInvoices && (
          <section className="content-card student-form">
            <div className="card-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <p className="card-kicker">TẠO KỲ THU TIỀN HỌC PHÍ ĐẦU THÁNG</p>
                <h2>Phát hành kỳ thu {formatPeriodLabel(form.period)} &amp; Gửi thông báo Phụ huynh</h2>
                <p style={{ margin: '4px 0 0', fontSize: 13.5, color: '#475569' }}>
                  Quy trình 3 bước gọn nhẹ: Chọn biểu phí → Tự động đối soát ngày nghỉ ăn từ Bảng điểm danh → Phát hành &amp; gửi thông báo đồng bộ.
                </p>
              </div>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => changeTab('schedules')}
              >
                Quản lý Biểu phí mẫu →
              </button>
            </div>

            {/* Thanh tiến trình 3 bước trực quan */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 10,
                marginBottom: 18
              }}
            >
              {[
                {
                  step: '1',
                  title: 'Chọn Kỳ thu & Mức thu chuẩn',
                  desc: 'Áp dụng cho toàn trường, từng lớp hoặc 1 bé nhập học mới',
                  active: true
                },
                {
                  step: '2',
                  title: 'Đối soát Ngày nghỉ ăn tự động',
                  desc: `Tự động đếm ngày Nghỉ có phép kỳ ${form.creditPeriod || 'trước'} để trừ tiền ăn`,
                  active: Boolean(activePreview || form.scopeMode === 'student')
                },
                {
                  step: '3',
                  title: 'Thông báo Phụ huynh & Phát hành',
                  desc: form.notifyParents
                    ? 'Tự động báo Chuông & Cổng Phụ huynh + Hiệu trưởng'
                    : 'Lưu nội bộ trước, gửi thông báo sau',
                  active: Boolean(activePreview)
                }
              ].map((s) => (
                <div
                  key={s.step}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 12,
                    border: s.active ? '1.5px solid #237B3D' : '1px solid #E5DEC9',
                    background: s.active ? '#F2FCF6' : '#FAF6EA'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, color: '#14532D', fontSize: 13.5 }}>
                    <span
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: '50%',
                        background: s.active ? '#237B3D' : '#CBD5E1',
                        color: '#fff',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 12
                      }}
                    >
                      {s.step}
                    </span>
                    <span>{s.title}</span>
                  </div>
                  <small style={{ display: 'block', marginTop: 4, color: '#475569', fontSize: 12 }}>{s.desc}</small>
                </div>
              ))}
            </div>

            {/* Hộp nạp nhanh Biểu phí mẫu đã lưu của kỳ này */}
            {savedFormSchedules.length > 0 && (
              <div
                style={{
                  padding: '12px 16px',
                  marginBottom: 16,
                  borderRadius: 12,
                  background: '#FFFDF6',
                  border: '1px solid #D9CEB4',
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8
                }}
              >
                <strong style={{ fontSize: 13, color: '#1B6B32' }}>Chọn nhanh biểu phí đã lưu kỳ {form.period}:</strong>
                {savedFormSchedules.map((sch) => (
                  <button
                    key={sch._id}
                    type="button"
                    className="button button-soft-emerald"
                    style={{ padding: '5px 12px', fontSize: 12.5 }}
                    onClick={() => {
                      setStudentCreditOverrides({});
                      setInvoicePreview(null);
                      setForm((prev) => ({
                        ...prev,
                        scopeMode: sch.classroomId ? 'classroom' : 'all',
                        classroomId: sch.classroomId || '',
                        applyToAll: !sch.classroomId,
                        tuitionBase: String(sch.tuitionBase || 0),
                        mealFee: String(sch.mealFee || 0),
                        busFee: String(sch.busFee || 0),
                        extraFee: String(sch.extraFee || 0),
                        discount: String(sch.discount || 0),
                        dueDate: sch.dueDate ? String(sch.dueDate).slice(0, 10) : periodToDefaultDueDate(prev.period),
                        note: sch.note || ''
                      }));
                    }}
                  >
                    {sch.classroomName || 'Tất cả lớp'} ({money(sch.totalAmount)})
                  </button>
                ))}
              </div>
            )}

            <form className="student-form-grid" onSubmit={submitInvoices}>
              <label>
                Tháng thu học phí *
                <input
                  type="month"
                  value={periodToMonthInput(form.period)}
                  onChange={(e) => {
                    const nextPeriod = monthInputToPeriod(e.target.value);
                    if (!nextPeriod) return;
                    setStudentCreditOverrides({});
                    setInvoicePreview(null);
                    setForm((prev) => ({
                      ...prev,
                      period: nextPeriod,
                      creditPeriod: priorPeriodOf(nextPeriod),
                      dueDate: periodToDefaultDueDate(nextPeriod)
                    }));
                  }}
                  required
                />
                <small>
                  Kỳ thu: <strong>{formatPeriodLabel(form.period)} ({form.period})</strong>
                </small>
              </label>

              <label>
                Phạm vi phát hành *
                <select
                  value={form.scopeMode}
                  onChange={(e) => {
                    const nextMode = e.target.value;
                    setStudentCreditOverrides({});
                    setInvoicePreview(null);
                    setForm((prev) => ({
                      ...prev,
                      scopeMode: nextMode,
                      applyToAll: nextMode === 'all',
                      classroomId: nextMode === 'all' ? '' : prev.classroomId,
                      studentId: ''
                    }));
                  }}
                >
                  <option value="all">Toàn trường — Tất cả các lớp đang hoạt động</option>
                  <option value="classroom">Theo lớp — Chọn 1 lớp cụ thể</option>
                  <option value="student">Học sinh lẻ — Nhập học giữa tháng / Lập bổ sung</option>
                </select>
                <small>
                  {form.scopeMode === 'all'
                    ? 'Tự động bỏ qua những bé đã có phiếu thu kỳ này (không lo lập trùng).'
                    : form.scopeMode === 'classroom'
                      ? 'Phát hành cho các bé đang theo học thuộc lớp được chọn.'
                      : 'Tạo nhanh 1 phiếu thu cho bé mới nhập học giữa tháng.'}
                </small>
              </label>

              {form.scopeMode !== 'all' && (
                <label>
                  Chọn lớp học {form.scopeMode === 'classroom' ? '*' : '(lọc nhanh)'}
                  <select
                    value={form.classroomId}
                    required={form.scopeMode === 'classroom'}
                    onChange={(e) => {
                      setStudentCreditOverrides({});
                      setInvoicePreview(null);
                      setForm((prev) => ({
                        ...prev,
                        classroomId: e.target.value,
                        studentId: ''
                      }));
                    }}
                  >
                    <option value="">{form.scopeMode === 'student' ? '— Tất cả lớp —' : '— Chọn lớp học —'}</option>
                    {classrooms.map((item) => (
                      <option key={item._id} value={item._id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {form.scopeMode === 'student' && (
                <label>
                  Chọn học sinh cần lập phiếu *
                  <select
                    value={form.studentId}
                    required
                    onChange={(e) => setForm((prev) => ({ ...prev, studentId: e.target.value }))}
                  >
                    <option value="">— Chọn học sinh ({singleStudentsList.length} bé) —</option>
                    {singleStudentsList.map((st) => (
                      <option key={st._id} value={st._id}>
                        {st.fullName} ({st.studentCode}){st.className ? ` · ${st.className}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label>
                Hạn thanh toán *
                <input
                  type="date"
                  value={form.dueDate}
                  onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                  required
                />
                <small>Hiển thị rõ trên Phiếu báo học phí gửi Phụ huynh.</small>
              </label>

              {form.scopeMode === 'all' && savedFormSchedules.some((s) => s.classroomId) && (
                <div className="form-wide" style={{ padding: '10px 14px', borderRadius: 10, background: '#EFFBD9', border: '1px solid #C5E4B3' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: '#14532D', cursor: 'pointer', margin: 0 }}>
                    <input
                      type="checkbox"
                      checked={form.useSavedClassSchedules !== false}
                      onChange={(e) => {
                        setInvoicePreview(null);
                        setForm((prev) => ({ ...prev, useSavedClassSchedules: e.target.checked }));
                      }}
                    />
                    Tự động áp dụng Biểu phí mẫu riêng cho từng lớp đã lưu (các lớp còn lại dùng mức chuẩn bên dưới)
                  </label>
                </div>
              )}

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
                <small style={{ color: '#1B6B32', fontWeight: 700 }}>{money(form.tuitionBase)}</small>
              </label>

              <label>
                Tiền ăn bán trú trọn tháng (VNĐ)
                <input
                  type="number"
                  min="0"
                  value={form.mealFee}
                  onChange={(e) => {
                    setStudentCreditOverrides({});
                    setForm({ ...form, mealFee: e.target.value });
                  }}
                  placeholder="VD: 600000"
                />
                <small style={{ color: '#1B6B32', fontWeight: 700 }}>{money(form.mealFee)}</small>
              </label>

              <label>
                Tiền xe đưa đón (VNĐ)
                <input
                  type="number"
                  min="0"
                  value={form.busFee}
                  onChange={(e) => setForm({ ...form, busFee: e.target.value })}
                />
                <small>{money(form.busFee)}</small>
              </label>

              <label>
                Khoản thu định kỳ khác (VNĐ)
                <input
                  type="number"
                  min="0"
                  value={form.extraFee}
                  onChange={(e) => setForm({ ...form, extraFee: e.target.value })}
                  placeholder="Năng khiếu, bán trú chiều..."
                />
                <small>{money(form.extraFee)}</small>
              </label>

              <label>
                Miễn giảm chung (VNĐ)
                <input
                  type="number"
                  min="0"
                  value={form.discount}
                  onChange={(e) => setForm({ ...form, discount: e.target.value })}
                />
                <small style={{ color: '#b91c1c' }}>− {money(form.discount)}</small>
              </label>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  padding: '12px 16px',
                  borderRadius: 12,
                  background: '#F4FBF6',
                  border: '1px solid #BCE784'
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 700, color: '#475569' }}>MỨC THU CHUẨN TRƯỚC TRỪ TIỀN ĂN / 1 BÉ</span>
                <strong style={{ fontSize: 20, color: '#15803D', marginTop: 2 }}>
                  {money(
                    Math.max(
                      0,
                      (Number(form.tuitionBase) || 0) +
                        (Number(form.mealFee) || 0) +
                        (Number(form.busFee) || 0) +
                        (Number(form.extraFee) || 0) +
                        form.additionalItems.reduce((s, it) => s + (Number(it.amount) || 0), 0) -
                        (Number(form.discount) || 0)
                    )
                  )}
                </strong>
              </div>

              {/* BƯỚC 2: ĐỐI SOÁT TIỀN ĂN NGHỈ PHÉP */}
              <div
                className="form-wide content-card"
                style={{ padding: '16px 18px', background: '#FAF3DF', border: '1px solid #DFD3B6', boxShadow: 'none' }}
              >
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontWeight: 800,
                    color: '#1E293B',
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
                  Bước 2 — Tự động đồng bộ Điểm danh để trừ tiền ăn những ngày bé Nghỉ có phép kỳ trước
                </label>

                {form.deductPriorMeal && (
                  <div className="student-form-grid" style={{ padding: 0 }}>
                    <label>
                      Tháng điểm danh dùng đối soát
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
                        Tự động tổng hợp từ Bảng điểm danh lớp của tháng <strong>{form.creditPeriod || 'trước'}</strong>.
                      </small>
                    </label>
                    <label>
                      Đơn giá hoàn ăn / 1 ngày nghỉ có phép (VNĐ)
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
                            ? `Tự tính: ${new Intl.NumberFormat('vi-VN').format(Math.round(Number(form.mealFee) / 22))} đ/ngày`
                            : 'VD: 35000'
                        }
                      />
                      <small>Để trống để tự chia Tiền ăn / 22 ngày chuẩn, hoặc nhập mức hoàn ăn cố định của trường.</small>
                    </label>
                  </div>
                )}
              </div>

              <div className="form-wide invoice-extra-items">
                <div>
                  <label>Khoản thu đầu năm / sự kiện kèm theo (nếu có)</label>
                  <small>Ví dụ: Đồng phục, học phẩm đầu năm, dã ngoại, Bảo hiểm y tế.</small>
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
                  ＋ Thêm dòng khoản thu
                </button>
              </div>

              <label className="form-wide">
                Lời nhắn / Ghi chú chung trên phiếu báo thu
                <textarea
                  value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                  placeholder="VD: Kính gửi Quý Phụ huynh thông báo học phí tháng mới. Nhà trường trân trọng cảm ơn!"
                />
              </label>

              {/* BƯỚC 3: TUỲ CHỌN GỬI THÔNG BÁO PHỤ HUYNH & BAN GIÁM HIỆU */}
              <div
                className="form-wide"
                style={{
                  padding: '15px 18px',
                  borderRadius: 14,
                  background: form.notifyParents ? '#EFFBD9' : '#F8FAFC',
                  border: form.notifyParents ? '1.5px solid #237B3D' : '1px solid #CBD5E1'
                }}
              >
                <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer', margin: 0 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(form.notifyParents)}
                    onChange={(e) => setForm((prev) => ({ ...prev, notifyParents: e.target.checked }))}
                    style={{ marginTop: 3 }}
                  />
                  <div>
                    <strong style={{ fontSize: 14, color: '#0F172A' }}>
                      Bước 3 — Gửi ngay &ldquo;Thông báo kỳ thu học phí {form.period}&rdquo; tới Phụ huynh &amp; Ban Giám hiệu khi phát hành
                    </strong>
                    <small style={{ display: 'block', marginTop: 4, color: '#334155', lineHeight: 1.5 }}>
                      {form.notifyParents
                        ? 'Phụ huynh nhận thông báo lịch sự đầu kỳ qua Chuông thông báo & Cổng Phụ huynh (hiển thị chi tiết các khoản thu và tiền ăn nghỉ phép được trừ); Hiệu trưởng nhận báo cáo tổng hợp kỳ thu.'
                        : 'Chỉ lưu danh sách phiếu thu nội bộ để Kế toán kiểm tra lại trước. Bạn có thể bấm nút "Gửi thông báo kỳ thu" ở tab Danh sách thu bất kỳ lúc nào.'}
                    </small>
                  </div>
                </label>
              </div>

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
                    Chỉnh lại thông số
                  </button>
                )}
                <button className="button button-primary" disabled={issuingInvoices}>
                  {issuingInvoices
                    ? 'Đang xử lý...'
                    : form.scopeMode === 'student'
                      ? `✓ Phát hành phiếu thu lẻ${form.notifyParents ? ' & Báo Phụ huynh' : ''}`
                      : activePreview
                        ? `✓ Phát hành ${activePreview.newStudentsCount ?? activePreview.studentCount} phiếu thu học phí`
                        : 'Xem trước & Đối soát ngày nghỉ →'}
                </button>
              </div>
            </form>
          </section>
        )}

        {tab === 'create' && canManageInvoices && activePreview && (
          <section className="content-card student-list-card">
            <div className="card-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <p className="card-kicker">BƯỚC 2 &amp; 3: KIỂM TRA BẢNG ĐỐI SOÁT TRƯỚC KHI PHÁT HÀNH</p>
                <h2>
                  Sẽ phát hành <strong>{activePreview.newStudentsCount ?? activePreview.studentCount}</strong> phiếu thu mới · Tổng thực thu:{' '}
                  <span style={{ color: '#15803D' }}>
                    {money(livePreviewSummary ? livePreviewSummary.totalAmount : activePreview.totalAmount)}
                  </span>
                </h2>
                <p>
                  Mức chuẩn: {money(activePreview.perStudent)} / bé
                  {activePreview.dailyMealCreditRate > 0
                    ? ` · Đơn giá hoàn ăn kỳ ${activePreview.mealCreditPeriod}: ${money(activePreview.dailyMealCreditRate)}/ngày`
                    : ''}
                  {livePreviewSummary?.totalDeduction > 0
                    ? ` · Tổng trừ tiền ăn nghỉ phép: −${money(livePreviewSummary.totalDeduction)}`
                    : ''}
                </p>
              </div>
            </div>

            {activePreview.existingCount > 0 && activePreview.newStudentsCount > 0 && (
              <div
                style={{
                  margin: '0 24px 14px',
                  padding: '12px 16px',
                  borderRadius: 12,
                  background: '#FFFBEB',
                  border: '1px solid #FCD34D',
                  color: '#92400E',
                  fontSize: 13.5,
                  fontWeight: 600
                }}
              >
                ℹ️ Phát hiện <strong>{activePreview.existingCount}</strong> bé đã có phiếu thu kỳ {form.period}. Hệ thống sẽ{' '}
                <strong>tự động giữ nguyên không lập trùng</strong> và chỉ phát hành bổ sung cho{' '}
                <strong>{activePreview.newStudentsCount} bé mới</strong> chưa có phiếu thu.
              </div>
            )}

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Lớp học</th>
                    <th>Biểu phí áp dụng</th>
                    <th>Sĩ số đang học</th>
                    <th>Đã có phiếu thu</th>
                    <th>Sẽ lập mới đợt này</th>
                  </tr>
                </thead>
                <tbody>
                  {(activePreview?.byClass || []).map((item) => (
                    <tr key={item.classroomId}>
                      <td>
                        <strong>{item.name}</strong>
                      </td>
                      <td>
                        {item.hasCustomSchedule ? (
                          <span className="finance-badge is-paid">Biểu phí riêng của lớp</span>
                        ) : (
                          <span>Mức chuẩn chung</span>
                        )}
                      </td>
                      <td>{item.studentCount}</td>
                      <td>{item.existingCount}</td>
                      <td>
                        <strong style={{ color: '#15803D' }}>
                          {Math.max(0, item.studentCount - item.existingCount)} phiếu
                        </strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {livePreviewSummary?.rows?.length > 0 && (
              <>
                <div
                  style={{
                    padding: '16px 24px 10px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 10
                  }}
                >
                  <h3 style={{ margin: 0, fontSize: '15.5px', color: '#0f172a' }}>
                    Chi tiết từng học sinh &amp; khấu trừ tiền ăn (có thể chỉnh tay nếu cần)
                  </h3>
                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={previewOnlyCredit}
                        onChange={(e) => setPreviewOnlyCredit(e.target.checked)}
                      />
                      Chỉ hiện bé được trừ tiền ăn
                    </label>
                    <input
                      type="search"
                      value={previewSearch}
                      onChange={(e) => setPreviewSearch(e.target.value)}
                      placeholder="Tìm tên bé hoặc lớp..."
                      style={{ padding: '6px 12px', borderRadius: 999, border: '1px solid #CBD5E1', fontSize: 12.5 }}
                    />
                  </div>
                </div>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Học sinh</th>
                        <th>Lớp</th>
                        <th>Trạng thái kỳ {form.period}</th>
                        <th>Nghỉ có phép ({activePreview.mealCreditPeriod || 'kỳ trước'})</th>
                        <th>Số tiền trừ tiền ăn (VNĐ)</th>
                        <th>Thành tiền phải thu</th>
                      </tr>
                    </thead>
                    <tbody>
                      {livePreviewSummary.rows
                        .filter((row) => {
                          if (previewOnlyCredit && !(row.absentDays > 0 || row.effectiveDeduction > 0)) return false;
                          if (previewSearch.trim()) {
                            const kw = previewSearch.trim().toLowerCase();
                            if (!`${row.fullName} ${row.className} ${row.studentCode || ''}`.toLowerCase().includes(kw)) {
                              return false;
                            }
                          }
                          return true;
                        })
                        .map((row) => {
                          const sid = String(row.studentId);
                          const inputVal = Object.prototype.hasOwnProperty.call(studentCreditOverrides, sid)
                            ? studentCreditOverrides[sid]
                            : String(row.appliedDeduction || 0);
                          return (
                            <tr key={sid} style={row.alreadyIssued ? { opacity: 0.6 } : undefined}>
                              <td>
                                <strong>{row.fullName}</strong>
                              </td>
                              <td>{formatClassLabel(row.className)}</td>
                              <td>
                                {row.alreadyIssued ? (
                                  <span className="finance-badge is-cancelled">Đã có phiếu (Bỏ qua)</span>
                                ) : (
                                  <span className="finance-badge is-paid">Sẽ phát hành</span>
                                )}
                              </td>
                              <td>
                                {row.absentDays > 0 ? (
                                  <span className="finance-badge is-partial">{row.absentDays} ngày</span>
                                ) : (
                                  <span style={{ color: '#64748b', fontWeight: 600 }}>0 ngày</span>
                                )}
                              </td>
                              <td>
                                <input
                                  type="number"
                                  min="0"
                                  max={row.rowBase}
                                  step="1000"
                                  disabled={row.alreadyIssued}
                                  value={inputVal}
                                  onChange={(e) =>
                                    setStudentCreditOverrides((prev) => ({
                                      ...prev,
                                      [sid]: e.target.value
                                    }))
                                  }
                                  style={{ width: '145px', padding: '6px 10px', borderRadius: '8px', border: '1.5px solid #94a3b8' }}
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

            {/* Thanh hành động chốt phát hành ngay cuối bảng để Kế toán không phải cuộn ngược lên trên */}
            <div
              style={{
                padding: '16px 24px 20px',
                borderTop: '1px solid #E5DEC9',
                background: '#FAF6EA',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12
              }}
            >
              <div>
                <strong style={{ color: '#0F172A', fontSize: 14 }}>
                  {activePreview.canCreate || activePreview.canCreateSupplement
                    ? `Sẵn sàng phát hành ${activePreview.newStudentsCount ?? activePreview.studentCount} phiếu thu · ${
                        form.notifyParents ? 'Có gửi thông báo ngay tới Phụ huynh' : 'Chưa gửi thông báo Phụ huynh'
                      }`
                    : `Tất cả ${activePreview.studentCount} học sinh đã có phiếu thu trong kỳ ${form.period}.`}
                </strong>
              </div>
              {(activePreview.canCreate || activePreview.canCreateSupplement) && (
                <button
                  type="button"
                  className="button button-primary"
                  disabled={issuingInvoices}
                  onClick={submitInvoices}
                >
                  {issuingInvoices
                    ? 'Đang phát hành...'
                    : `✓ Xác nhận phát hành ${activePreview.newStudentsCount ?? activePreview.studentCount} phiếu thu`}
                </button>
              )}
            </div>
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
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={bulkSubmitting}
                  onClick={() => setBulkItem(null)}
                >
                  Đóng
                </button>
              </div>
              {error && (
                <div className="form-error" role="alert">
                  {error}
                </div>
              )}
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
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={bulkSubmitting}
                  onClick={() => setBulkItem(null)}
                >
                  Hủy
                </button>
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
                    {getSafeStudentName(invoiceDetail)}
                    {isStudentWithdrawn(invoiceDetail) && <span style={withdrawnTagStyle}>(Đã thôi học)</span>} · Kỳ{' '}
                    {invoiceDetail.period}
                  </h2>
                  <p>
                    {formatClassLabel(invoiceDetail.className, invoiceDetail.classroomId)}
                    {isClassroomArchived(
                      invoiceDetail.className,
                      invoiceDetail.classroomId,
                      invoiceDetail.classroomStatus
                    ) && <span style={archivedClassTagStyle}>(Lớp đã lưu trữ)</span>}{' '}
                    · Trạng thái: <strong>{STATUS_LABELS[invoiceDetail.status] || invoiceDetail.status}</strong>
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

              {/* Khu vực hủy phiếu an toàn dành cho Admin, Ban Giám hiệu và Kế toán */}
              {canCancel && invoiceDetail.status !== 'cancelled' && (
                <div className="finance-modal-danger-zone">
                  <p>
                    {invoiceDetail.status === 'unpaid' && !(Number(invoiceDetail.paidAmount) > 0)
                      ? 'Phiếu này chưa phát sinh thu tiền. Nếu lập nhầm đối tượng, bạn có thể hủy phiếu tại đây.'
                      : 'Phiếu này đã phát sinh giao dịch thu tiền nên không thể hủy trực tiếp; vui lòng sử dụng chức năng Điều chỉnh / Hoàn phí.'}
                  </p>
                  <button
                    type="button"
                    className="button button-danger"
                    disabled={
                      Boolean(cancellingId) ||
                      Number(invoiceDetail.paidAmount) > 0 ||
                      invoiceDetail.status !== 'unpaid'
                    }
                    onClick={() => handleRequestCancel(invoiceDetail)}
                  >
                    {cancellingId === invoiceDetail._id ? 'Đang hủy phiếu...' : 'Hủy phiếu thu này'}
                  </button>
                </div>
              )}
            </section>
          </div>,
          document.body
        )}

      {/* Modal Portal nhập lý do Hủy phiếu học phí (KT-11) */}
      {cancelModal.invoice &&
        createPortal(
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-invoice-modal-title"
            onClick={(e) => {
              if (e.target === e.currentTarget && !cancellingId) {
                setCancelModal({ invoice: null, reason: '', error: '' });
              }
            }}
          >
            <form
              className="content-card student-form finance-invoice-detail"
              style={{ width: 'min(520px, calc(100% - 28px))' }}
              onSubmit={submitCancelInvoice}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="card-heading">
                <div>
                  <p className="card-kicker">XÁC NHẬN HỦY PHIẾU HỌC PHÍ</p>
                  <h2 id="cancel-invoice-modal-title">
                    {cancelModal.invoice.studentName} · Kỳ {cancelModal.invoice.period}
                  </h2>
                  <p>
                    Chỉ hủy được phiếu chưa phát sinh thu tiền, điều chỉnh hoặc yêu cầu hoàn phí. Lý do hủy sẽ được lưu vào nhật ký kiểm toán.
                  </p>
                </div>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={Boolean(cancellingId)}
                  onClick={() => setCancelModal({ invoice: null, reason: '', error: '' })}
                >
                  Đóng
                </button>
              </div>

              {cancelModal.error && (
                <div className="form-error" role="alert">
                  {cancelModal.error}
                </div>
              )}

              <div className="student-form-grid">
                <label className="form-wide">
                  Lý do hủy phiếu học phí * (tối thiểu 5 ký tự)
                  <textarea
                    rows={3}
                    minLength={5}
                    maxLength={500}
                    required
                    value={cancelModal.reason}
                    onChange={(e) => setCancelModal((prev) => ({ ...prev, reason: e.target.value, error: '' }))}
                    placeholder="Ví dụ: Lập nhầm biểu phí học sinh mới nhập học giữa tháng..."
                  />
                </label>
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={Boolean(cancellingId)}
                  onClick={() => setCancelModal({ invoice: null, reason: '', error: '' })}
                >
                  Giữ lại phiếu
                </button>
                <button type="submit" className="button button-danger" disabled={Boolean(cancellingId)}>
                  {cancellingId ? 'Đang hủy phiếu...' : 'Xác nhận hủy phiếu'}
                </button>
              </div>
            </form>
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
                    {getSafeStudentName(payment.invoice)} · Kỳ {payment.invoice.period}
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
                        <td>{item.receiptNumber || `PT-${String(item._id || '').slice(-6).toUpperCase()}`}</td>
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
                    {getSafeStudentName(adjustment)} · Kỳ {adjustment.period}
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
                  style={{ padding: 16, marginBottom: 12, border: '1.5px solid #DFD3B6' }}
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
                  <strong>{getSafeStudentName(receipt)}</strong>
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
