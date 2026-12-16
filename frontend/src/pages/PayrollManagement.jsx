/* eslint-disable react-hooks/set-state-in-effect */
import { confirmAction } from '../utils/confirmDialog';
import { useEffect, useMemo, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import ExecutiveFinanceBar from '../components/ExecutiveFinanceBar';
import Icon from '../components/Icon';
import { AccountantSalaryConfigModal } from '../modules/timesheet';
import {
  generatePayroll,
  getPayroll,
  updatePayrollAdjustment,
  reopenConfirmedPayroll,
  updatePayrollStatus,
  exportPayroll
} from '../api/hr';
import { getStoredUser } from '../utils/storage';
import './FinanceManagement.css';

const money = (value) => `${new Intl.NumberFormat('vi-VN').format(Number(value) || 0)} đ`;
const currentMonth = new Date().getMonth() + 1;
const currentYear = new Date().getFullYear();

const schoolToday = () => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const value = (type) => parts.find((part) => part.type === type).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
};

const STATUS_TEXT = {
  draft: 'Kế toán lập nháp (Chờ đối soát)',
  reviewed: 'Chờ Hiệu trưởng duyệt',
  confirmed: 'Hiệu trưởng đã duyệt',
  paid: 'Đã chi trả lương'
};

const STATUS_BADGE_CLASS = {
  draft: 'is-cancelled',
  reviewed: 'is-partial',
  confirmed: 'is-approved',
  paid: 'is-paid'
};

const POSITION_TEXT = {
  principal: 'Hiệu trưởng',
  vice_principal: 'Phó hiệu trưởng',
  general_supervisor: 'Tổng phụ trách',
  youth_leader: 'Tổng phụ trách (Nề nếp & Sự kiện)',
  head_teacher: 'Quản lý Chuyên môn / Tổ trưởng',
  teacher: 'Giáo viên đứng lớp',
  assistant_teacher: 'Giáo viên phụ lớp / Bảo mẫu',
  chief_accountant: 'Kế toán trưởng',
  accountant: 'Kế toán trường',
  cashier: 'Thủ quỹ',
  hr: 'Trưởng bộ phận Nhân sự (HR)',
  office_admin: 'Hành chính - Văn thư',
  office_clerk: 'Giáo vụ / Văn thư',
  head_chef: 'Trưởng bếp bán trú',
  chef: 'Đầu bếp chính',
  kitchen_helper: 'Phụ bếp / Cấp dưỡng',
  security: 'Bảo vệ & An ninh',
  nurse: 'Nhân viên Y tế học đường',
  cleaner: 'Lao công / Tạp vụ',
  janitor: 'Tạp vụ / Vệ sinh',
  maintenance: 'Kỹ thuật / Bảo trì',
  driver: 'Tài xế xe đưa đón'
};

const PAYROLL_ROLE_TEXT = {
  principal: 'Ban Giám hiệu',
  teacher: 'Khối Giáo viên & Chuyên môn',
  accountant: 'Tài chính - Kế toán',
  chef: 'Bếp ăn Bán trú',
  guard: 'Vận hành & An ninh',
  hr: 'Nhân sự - Hành chính'
};

const DEFAULT_INSURANCE_BASIS_NOTE = 'Đối chiếu đúng cấu hình BHXH hợp đồng';

const getPayrollEmployeeName = (payrollItem) =>
  payrollItem?.employeeId?.fullName || payrollItem?.employeeName || 'Nhân sự đã lưu trữ';

const getPayrollEmployeeCode = (payrollItem) =>
  payrollItem?.employeeId?.employeeCode || payrollItem?.employeeCode || '—';

const isPayrollEmployeeInactive = (payrollItem) => {
  const empStatus = payrollItem?.employeeId?.status || payrollItem?.employeeStatus;
  if (empStatus && empStatus !== 'active') return true;
  return !payrollItem?.employeeId && Boolean(payrollItem?.employeeName);
};

const resignedTagStyle = {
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

export default function PayrollManagement() {
  const currentUser = getStoredUser();
  const role = currentUser?.role || '';
  const isPrincipalRole = role === 'principal';
  const canConfirm = ['admin', 'principal'].includes(role);
  const canReview = ['admin', 'accountant'].includes(role);
  const canCalculatePayroll = ['admin', 'accountant'].includes(role);
  const [showSalaryConfigModal, setShowSalaryConfigModal] = useState(false);

  const [searchParams, setSearchParams] = useSearchParams();
  const defaultTabForRole = isPrincipalRole ? 'approvals' : 'sheets';
  const initialTab = searchParams.get('tab') || defaultTabForRole;
  const [tab, setTab] = useState(
    ['sheets', 'adjustments', 'approvals', 'payment'].includes(initialTab) ? initialTab : defaultTabForRole
  );

  const [payrolls, setPayrolls] = useState([]);
  const [payrollSummary, setPayrollSummary] = useState({ totalEmployees: 0, totalNet: 0, byRole: [] });
  const [period, setPeriod] = useState({ month: currentMonth, year: currentYear });
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchKeyword, setSearchKeyword] = useState('');
  const [successNotice, setSuccessNotice] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [loading, setLoading] = useState(true);

  const [adjustingPayroll, setAdjustingPayroll] = useState(null);
  const [adjustmentError, setAdjustmentError] = useState('');
  const [reviewingPayroll, setReviewingPayroll] = useState(null);
  const [reviewForm, setReviewForm] = useState({
    insuranceConfirmed: true,
    insuranceBasisNote: DEFAULT_INSURANCE_BASIS_NOTE
  });
  const [reviewError, setReviewError] = useState('');
  const [reopeningPayroll, setReopeningPayroll] = useState(null);
  const [payingPayroll, setPayingPayroll] = useState(null);
  const [payForm, setPayForm] = useState({
    paymentMethod: 'bank_transfer',
    paymentReference: '',
    paidDate: schoolToday()
  });
  const [payError, setPayError] = useState('');
  const [paySaving, setPaySaving] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [reopenError, setReopenError] = useState('');
  const [adjustmentForm, setAdjustmentForm] = useState({
    bonus: 0,
    advancePayment: 0,
    otherDeduction: 0,
    insurance: 0,
    insuranceBasisNote: '',
    insuranceConfirmed: false,
    note: ''
  });
  const [exportingPayroll, setExportingPayroll] = useState(false);
  const [calculatingPayroll, setCalculatingPayroll] = useState(false);
  const [statusBusyId, setStatusBusyId] = useState('');
  const [batchApproving, setBatchApproving] = useState(false);
  const [adjustmentSaving, setAdjustmentSaving] = useState(false);
  const [reopenSaving, setReopenSaving] = useState(false);

  const allowedTabs = useMemo(
    () =>
      role === 'hr'
        ? ['sheets']
        : role === 'accountant'
          ? ['sheets', 'adjustments', 'approvals', 'payment']
          : role === 'principal'
            ? ['approvals', 'sheets']
            : ['sheets', 'adjustments', 'approvals', 'payment'],
    [role]
  );

  useEffect(() => {
    if (!allowedTabs.includes(tab)) {
      const fallback = allowedTabs[0] || 'sheets';
      setTab(fallback);
      setSearchParams({ tab: fallback });
    }
  }, [tab, allowedTabs, setSearchParams]);

  const loadPayroll = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const response = await getPayroll(period);
      setPayrolls(response.data.data.payrolls || []);
      setPayrollSummary(response.data.data.summary || { totalEmployees: 0, totalNet: 0, byRole: [] });
    } catch (err) {
      setErrorMessage(err.response?.data?.message || err.message || 'Không thể tải bảng lương.');
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    loadPayroll();
  }, [loadPayroll]);

  const changeTab = (next) => {
    setTab(next);
    setSearchParams({ tab: next });
  };

  const shiftPayrollMonth = (delta) => {
    setPeriod((curr) => {
      const nextDate = new Date(curr.year, curr.month - 1 + delta, 1);
      return { month: nextDate.getMonth() + 1, year: nextDate.getFullYear() };
    });
  };

  const reviewedPayrolls = useMemo(() => payrolls.filter((p) => p.status === 'reviewed'), [payrolls]);
  const draftCount = useMemo(() => payrolls.filter((p) => p.status === 'draft').length, [payrolls]);
  const confirmedCount = useMemo(() => payrolls.filter((p) => p.status === 'confirmed').length, [payrolls]);
  const paidCount = useMemo(() => payrolls.filter((p) => p.status === 'paid').length, [payrolls]);

  const visiblePayrolls = useMemo(() => {
    const kw = searchKeyword.trim().toLowerCase();
    return payrolls.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (kw) {
        const name = String(getPayrollEmployeeName(p)).toLowerCase();
        const code = String(getPayrollEmployeeCode(p)).toLowerCase();
        if (!name.includes(kw) && !code.includes(kw)) return false;
      }
      return true;
    });
  }, [payrolls, statusFilter, searchKeyword]);

  const handleExportPayroll = async () => {
    if (exportingPayroll) return;
    setExportingPayroll(true);
    setSuccessNotice('');
    setErrorMessage('');
    try {
      await exportPayroll(period);
      setSuccessNotice(`Đã xuất file Excel bảng lương tháng ${period.month}/${period.year} thành công.`);
    } catch (err) {
      setErrorMessage(err.message || err.response?.data?.message || 'Không thể xuất file Excel bảng lương.');
    } finally {
      setExportingPayroll(false);
    }
  };

  const calculatePayroll = async () => {
    if (calculatingPayroll) return;
    const confirmed = await confirmAction(
      `Xác nhận tính bảng lương tự động cho tháng ${period.month}/${period.year}? Hệ thống sẽ tổng hợp dữ liệu chấm công và cập nhật các phiếu lương nháp trong kỳ.`
    );
    if (!confirmed) return;
    setCalculatingPayroll(true);
    setSuccessNotice('');
    setErrorMessage('');
    try {
      const res = await generatePayroll(period);
      await loadPayroll();
      const generatedCount = res.data?.data?.results?.length || 0;
      const serverMsg = res.data?.message || `Đã tổng hợp bảng lương tháng ${period.month}/${period.year}.`;
      if (generatedCount === 0) {
        setErrorMessage(serverMsg);
      } else {
        setSuccessNotice(serverMsg);
      }
    } catch (err) {
      setErrorMessage(err.response?.data?.message || err.message || 'Không thể tổng hợp bảng lương.');
    } finally {
      setCalculatingPayroll(false);
    }
  };

  const openReviewModal = (payrollItem) => {
    if (!payrollItem) return;
    setReviewError('');
    setReviewForm({
      insuranceConfirmed: true,
      insuranceBasisNote: String(payrollItem.insuranceBasisNote || '').trim() || DEFAULT_INSURANCE_BASIS_NOTE
    });
    setReviewingPayroll(payrollItem);
  };

  const submitReviewPayroll = async (event) => {
    event.preventDefault();
    if (!reviewingPayroll || statusBusyId || batchApproving) return;
    if (!reviewForm.insuranceConfirmed) {
      setReviewError('Vui lòng tích xác nhận đã đối chiếu khoản trích BHXH trước khi chuyển duyệt.');
      return;
    }
    const cleanBasis = String(reviewForm.insuranceBasisNote || '').trim() || DEFAULT_INSURANCE_BASIS_NOTE;
    setStatusBusyId(reviewingPayroll._id);
    setReviewError('');
    setSuccessNotice('');
    setErrorMessage('');
    try {
      await updatePayrollStatus(reviewingPayroll._id, {
        status: 'reviewed',
        insuranceConfirmed: true,
        insuranceBasisNote: cleanBasis
      });
      setReviewingPayroll(null);
      await loadPayroll();
      setSuccessNotice(`Đã đối soát BHXH và chuyển phiếu lương sang: ${STATUS_TEXT.reviewed}`);
    } catch (err) {
      setReviewError(err.response?.data?.message || err.message || 'Không thể xác nhận đối soát phiếu lương.');
    } finally {
      setStatusBusyId('');
    }
  };

  const handleUpdateStatus = async (payrollId, status, payrollItem = null) => {
    if (statusBusyId || batchApproving) return;
    if (status === 'confirmed') {
      const empLabel = getPayrollEmployeeName(payrollItem);
      const netText = payrollItem ? ` (Thực lĩnh: ${money(payrollItem.netSalary)})` : '';
      const confirmed = await confirmAction(
        `Xác nhận PHÊ DUYỆT phiếu lương tháng ${period.month}/${period.year} của ${empLabel}${netText}?`
      );
      if (!confirmed) return;
    }
    setStatusBusyId(payrollId);
    setSuccessNotice('');
    setErrorMessage('');
    try {
      await updatePayrollStatus(payrollId, { status });
      await loadPayroll();
      setSuccessNotice(`Đã cập nhật trạng thái phiếu lương sang: ${STATUS_TEXT[status] || status}`);
    } catch (err) {
      setErrorMessage(err.response?.data?.message || err.message || 'Không thể cập nhật trạng thái phiếu lương.');
    } finally {
      setStatusBusyId('');
    }
  };

  // Duyệt nhanh toàn bộ phiếu lương đã được Kế toán đối soát để Hiệu trưởng không phải bấm lẻ từng dòng
  const handleBatchApproveReviewed = async () => {
    if (!canConfirm || batchApproving || reviewedPayrolls.length === 0) return;
    const totalBatchNet = reviewedPayrolls.reduce((sum, item) => sum + (Number(item.netSalary) || 0), 0);
    const confirmed = (await confirmAction(
      `Xác nhận PHÊ DUYỆT toàn bộ ${reviewedPayrolls.length} phiếu lương đã đối soát của tháng ${period.month}/${period.year} (Tổng thực lĩnh: ${money(totalBatchNet)})?`
    ));
    if (!confirmed) return;

    setBatchApproving(true);
    setSuccessNotice('');
    setErrorMessage('');
    let approvedOk = 0;
    try {
      for (const item of reviewedPayrolls) {
        await updatePayrollStatus(item._id, { status: 'confirmed' });
        approvedOk += 1;
      }
      await loadPayroll();
      setSuccessNotice(`Đã phê duyệt thành công ${approvedOk} phiếu lương tháng ${period.month}/${period.year}.`);
    } catch (err) {
      await loadPayroll();
      setErrorMessage(
        err.response?.data?.message ||
          `Đã duyệt ${approvedOk}/${reviewedPayrolls.length} phiếu, phát sinh lỗi ở phiếu tiếp theo. Vui lòng kiểm tra lại.`
      );
    } finally {
      setBatchApproving(false);
    }
  };

  const submitPayPayroll = async (event) => {
    event.preventDefault();
    if (!payingPayroll || paySaving) return;
    setPayError('');
    if (!payForm.paidDate || payForm.paidDate > schoolToday()) {
      setPayError('Ngày chi trả lương không hợp lệ hoặc vượt quá ngày hiện tại.');
      return;
    }
    if (!payForm.paymentReference.trim()) {
      setPayError('Vui lòng nhập mã giao dịch ngân hàng hoặc số phiếu chi tiền mặt.');
      return;
    }
    setPaySaving(true);
    setSuccessNotice('');
    setErrorMessage('');
    try {
      await updatePayrollStatus(payingPayroll._id, {
        status: 'paid',
        paymentMethod: payForm.paymentMethod,
        paymentReference: payForm.paymentReference.trim(),
        paidDate: payForm.paidDate
      });
      setPayingPayroll(null);
      await loadPayroll();
      setSuccessNotice('Đã ghi nhận chi trả lương thành công.');
    } catch (err) {
      setPayError(err.response?.data?.message || err.message || 'Không thể ghi nhận chi trả.');
    } finally {
      setPaySaving(false);
    }
  };

  const openPayrollAdjustment = (item) => {
    setAdjustmentError('');
    setAdjustingPayroll(item);
    setAdjustmentForm({
      bonus: item.allowances?.other || 0,
      advancePayment: item.deductions?.advancePayment || 0,
      otherDeduction: item.deductions?.other || 0,
      insurance: item.deductions?.insurance || 0,
      insuranceBasisNote: String(item.insuranceBasisNote || '').trim() || DEFAULT_INSURANCE_BASIS_NOTE,
      insuranceConfirmed: canReview && item.status === 'draft' ? true : Boolean(item.insuranceConfirmed),
      note: item.note || ''
    });
  };

  const saveAdjustment = async (event) => {
    event.preventDefault();
    if (adjustmentSaving) return;
    setAdjustmentSaving(true);
    setAdjustmentError('');
    try {
      const cleanBasisNote = adjustmentForm.insuranceConfirmed
        ? String(adjustmentForm.insuranceBasisNote || '').trim() || DEFAULT_INSURANCE_BASIS_NOTE
        : String(adjustmentForm.insuranceBasisNote || '').trim();
      await updatePayrollAdjustment(adjustingPayroll._id, {
        allowances: { other: Number(adjustmentForm.bonus) || 0 },
        deductions: {
          insurance: Number(adjustmentForm.insurance) || 0,
          advancePayment: Number(adjustmentForm.advancePayment) || 0,
          other: Number(adjustmentForm.otherDeduction) || 0
        },
        insuranceBasisNote: cleanBasisNote,
        insuranceConfirmed: Boolean(adjustmentForm.insuranceConfirmed),
        note: adjustmentForm.note
      });
      setAdjustingPayroll(null);
      await loadPayroll();
      setSuccessNotice('Đã cập nhật điều chỉnh, căn cứ BHXH và tính lại thực lĩnh.');
    } catch (err) {
      setAdjustmentError(err.response?.data?.message || err.message || 'Không thể điều chỉnh bảng lương.');
    } finally {
      setAdjustmentSaving(false);
    }
  };

  const submitReopen = async (event) => {
    event.preventDefault();
    if (!reopeningPayroll || reopenSaving) return;
    setReopenError('');
    if (reopenReason.trim().length < 10) {
      setReopenError('Vui lòng nhập lý do mở lại phiếu lương tối thiểu 10 ký tự.');
      return;
    }
    setReopenSaving(true);
    setSuccessNotice('');
    setErrorMessage('');
    try {
      const res = await reopenConfirmedPayroll(reopeningPayroll._id, { reason: reopenReason.trim() });
      setReopeningPayroll(null);
      setReopenReason('');
      setReopenError('');
      await loadPayroll();
      setSuccessNotice(res.data?.message || 'Đã mở lại phiếu lương thành công.');
    } catch (err) {
      setReopenError(err.response?.data?.message || err.message || 'Không thể mở lại phiếu lương.');
    } finally {
      setReopenSaving(false);
    }
  };

  const pageTitle = isPrincipalRole ? 'Phê duyệt Bảng lương Nhân sự' : 'Quản lý Bảng lương & Chi trả';
  const pageSubtitle = isPrincipalRole
    ? 'Kiểm tra tổng quỹ lương thực lĩnh theo tháng và phê duyệt các phiếu lương đã được Kế toán đối soát.'
    : 'Tổng hợp bảng công tính lương, điều chỉnh phụ cấp - BHXH, trình Hiệu trưởng duyệt và ghi nhận chi trả.';

  return (
    <AppShell title={pageTitle} subtitle={pageSubtitle}>
      <ExecutiveFinanceBar
        current="payroll"
        badgeText={
          reviewedPayrolls.length > 0
            ? `${reviewedPayrolls.length} phiếu lương chờ Hiệu trưởng duyệt`
            : `Tháng ${period.month}/${period.year} · ${payrolls.length} nhân sự`
        }
      />

      <section className="finance-workspace">
        {errorMessage && (
          <div className="form-error" role="alert">
            {errorMessage}
          </div>
        )}
        {successNotice && (
          <div className="form-success" role="status">
            {successNotice}
          </div>
        )}

        {/* Thanh chọn Kỳ lương đồng bộ chữ lớn */}
        <section className="finance-shared-bar" aria-label="Chọn kỳ lương tháng và năm">
          <div className="finance-shared-controls">
            <div className="finance-control-group">
              <span>Kỳ lương nhân sự đang xem</span>
              <div className="finance-period-stepper">
                <button type="button" className="finance-step-btn" onClick={() => shiftPayrollMonth(-1)}>
                  ‹ Tháng trước
                </button>
                <select
                  aria-label="Chọn tháng tính lương"
                  className="finance-class-select"
                  style={{ minWidth: '140px' }}
                  value={period.month}
                  onChange={(e) => setPeriod((p) => ({ ...p, month: Number(e.target.value) }))}
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                    <option key={m} value={m}>
                      Tháng {m}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Chọn năm tính lương"
                  className="finance-class-select"
                  style={{ minWidth: '130px' }}
                  value={period.year}
                  onChange={(e) => setPeriod((p) => ({ ...p, year: Number(e.target.value) }))}
                >
                  {[currentYear - 1, currentYear, currentYear + 1].map((y) => (
                    <option key={y} value={y}>
                      Năm {y}
                    </option>
                  ))}
                </select>
                <button type="button" className="finance-step-btn" onClick={() => shiftPayrollMonth(1)}>
                  Tháng sau ›
                </button>
              </div>
            </div>
          </div>

          <div className="finance-shared-actions">
            <Link to="/timesheet" className="button button-soft">
              <Icon name="clock" size={16} />
              Đối chiếu Bảng chấm công
            </Link>
            {(canCalculatePayroll || canConfirm) && (
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setShowSalaryConfigModal(true)}
              >
                <Icon name="settings" size={16} />
                Định mức lương HĐ
              </button>
            )}
            {canCalculatePayroll && (
              <button
                type="button"
                className="button button-primary"
                disabled={calculatingPayroll}
                aria-busy={calculatingPayroll}
                onClick={calculatePayroll}
              >
                <Icon name="clock" size={16} />
                {calculatingPayroll ? 'Đang tính lương...' : 'Tính & Tổng hợp lương tháng này'}
              </button>
            )}
            <button
              type="button"
              className="button button-secondary"
              disabled={exportingPayroll || payrolls.length === 0}
              onClick={handleExportPayroll}
            >
              <Icon name="download" size={16} />
              {exportingPayroll ? 'Đang xuất...' : 'Xuất Excel'}
            </button>
            <button type="button" className="button button-secondary" onClick={loadPayroll} disabled={loading}>
              <Icon name="refresh" size={16} />
              Làm mới
            </button>
          </div>
        </section>

        {/* 4 Thẻ chỉ số Tổng quan đồng bộ */}
        <section className="finance-kpi-grid" aria-label="Tổng quan quỹ lương tháng">
          <button
            type="button"
            className={`finance-kpi-card ${statusFilter === 'all' ? 'is-selected' : ''}`}
            onClick={() => setStatusFilter('all')}
          >
            <div className="finance-kpi-top">
              <span className="finance-kpi-label">1. Nhân sự trong bảng lương</span>
              <span className="finance-kpi-tag">Tháng {period.month}/{period.year}</span>
            </div>
            <strong className="finance-kpi-value">{payrollSummary.totalEmployees || payrolls.length} nhân sự</strong>
            <span className="finance-kpi-sub">{draftCount} phiếu nháp đang chờ Kế toán đối soát</span>
          </button>

          <button
            type="button"
            className="finance-kpi-card"
            onClick={() => changeTab('sheets')}
          >
            <div className="finance-kpi-top">
              <span className="finance-kpi-label">2. Tổng quỹ lương thực lĩnh</span>
              <span className="finance-kpi-tag">
                {payrolls.length === 0
                  ? 'Chưa lập'
                  : paidCount === payrolls.length
                    ? 'Đã thực chi 100%'
                    : paidCount > 0
                      ? `Đã chi ${paidCount}/${payrolls.length}`
                      : 'Dự chi (Chưa chi trả)'}
              </span>
            </div>
            <strong className="finance-kpi-value text-emerald">{money(payrollSummary.totalNet)}</strong>
            <span className="finance-kpi-sub">
              {paidCount > 0
                ? `Đã chi trả ${paidCount}/${payrolls.length} phiếu · Đã cộng phụ cấp & trừ BHXH`
                : 'Quỹ lương dự kiến sau cộng phụ cấp và khấu trừ BHXH / tạm ứng'}
            </span>
          </button>

          <button
            type="button"
            className={`finance-kpi-card ${statusFilter === 'reviewed' ? 'is-selected' : ''} ${
              reviewedPayrolls.length > 0 ? 'tone-warning' : ''
            }`}
            onClick={() => {
              if (canConfirm || canReview) changeTab('approvals');
              setStatusFilter('reviewed');
            }}
          >
            <div className="finance-kpi-top">
              <span className="finance-kpi-label">3. Chờ Hiệu trưởng duyệt</span>
              <span className="finance-kpi-tag">{reviewedPayrolls.length > 0 ? 'Cần duyệt' : 'Đã hết'}</span>
            </div>
            <strong className={`finance-kpi-value ${reviewedPayrolls.length > 0 ? 'text-amber' : ''}`}>
              {reviewedPayrolls.length} phiếu lương
            </strong>
            <span className="finance-kpi-sub">
              {reviewedPayrolls.length > 0
                ? 'Kế toán đã đối soát xong — bấm để xét duyệt'
                : 'Không có phiếu lương nào đang chờ duyệt'}
            </span>
          </button>

          <button
            type="button"
            className={`finance-kpi-card ${statusFilter === 'confirmed' ? 'is-selected' : ''}`}
            onClick={() => setStatusFilter(statusFilter === 'confirmed' ? 'all' : 'confirmed')}
          >
            <div className="finance-kpi-top">
              <span className="finance-kpi-label">4. Đã duyệt & Chi trả</span>
              <span className="finance-kpi-tag">{paidCount} đã chi</span>
            </div>
            <strong className="finance-kpi-value">{confirmedCount + paidCount} phiếu</strong>
            <span className="finance-kpi-sub">
              {confirmedCount} chờ chi · {paidCount} đã chuyển khoản / tiền mặt
            </span>
          </button>
        </section>

        {/* Thanh Tab đồng bộ */}
        <section className="finance-tabs-card">
          <div className="finance-tabs-row" role="tablist">
            {(isPrincipalRole
              ? [
                  {
                    key: 'approvals',
                    label: 'Phê duyệt bảng lương',
                    badge: reviewedPayrolls.length,
                    urgent: reviewedPayrolls.length > 0
                  },
                  {
                    key: 'sheets',
                    label: 'Xem chi tiết bảng tính lương',
                    badge: payrolls.length,
                    urgent: false
                  }
                ]
              : [
                  { key: 'sheets', label: 'Bảng tính lương', badge: payrolls.length, urgent: false },
                  ...(canReview
                    ? [{ key: 'adjustments', label: 'Điều chỉnh phụ cấp & BHXH', badge: null, urgent: false }]
                    : []),
                  ...(canReview || canConfirm
                    ? [
                        {
                          key: 'approvals',
                          label: 'Đối soát & Phê duyệt',
                          badge: reviewedPayrolls.length + draftCount,
                          urgent: reviewedPayrolls.length > 0
                        }
                      ]
                    : []),
                  ...(canReview
                    ? [{ key: 'payment', label: 'Ghi nhận chi trả lương', badge: confirmedCount, urgent: false }]
                    : [])
                ]
            ).map((item) => (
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

        {/* Bảng dữ liệu chính */}
        <section className="finance-panel">
          <div className="finance-panel-header">
            <div className="finance-panel-title">
              <p className="card-kicker">QUY TRÌNH BẢNG LƯƠNG THÁNG {period.month}/{period.year}</p>
              <h2>
                {tab === 'approvals'
                  ? 'Danh sách xét duyệt phiếu lương nhân sự'
                  : tab === 'adjustments'
                    ? 'Điều chỉnh thưởng, phụ cấp, tạm ứng và BHXH'
                    : tab === 'payment'
                      ? 'Ghi nhận chi trả lương nhân viên'
                      : `Chi tiết bảng lương Tháng ${period.month}/${period.year}`}
              </h2>
              <p>
                Quy trình chuẩn 4 bước: 1. HR quản lý Bảng chấm công ➔ 2. Kế toán tính lương &amp; đối soát BHXH ➔ 3. Hiệu trưởng phê duyệt ➔ 4. Kế toán chi trả.
              </p>
            </div>

            {canConfirm && reviewedPayrolls.length > 0 && (
              <div className="classroom-actions">
                <button
                  type="button"
                  className="button button-approve-solid"
                  disabled={batchApproving || Boolean(statusBusyId)}
                  aria-busy={batchApproving}
                  onClick={handleBatchApproveReviewed}
                >
                  <Icon name="check" size={16} />
                  {batchApproving
                    ? 'Đang phê duyệt hàng loạt...'
                    : `Duyệt toàn bộ (${reviewedPayrolls.length} phiếu đã đối soát)`}
                </button>
              </div>
            )}
          </div>

          <div className="finance-subfilter-bar">
            <div className="finance-pill-group" role="group" aria-label="Lọc trạng thái phiếu lương">
              {[
                ['all', `Tất cả (${payrolls.length})`],
                ['reviewed', `Chờ Hiệu trưởng duyệt (${reviewedPayrolls.length})`],
                ['draft', `Chờ Kế toán đối soát (${draftCount})`],
                ['confirmed', `Đã duyệt - Chờ chi (${confirmedCount})`],
                ['paid', `Đã chi trả (${paidCount})`]
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`finance-filter-pill ${statusFilter === key ? 'is-active' : ''}`}
                  onClick={() => setStatusFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <input
              type="search"
              className="finance-search-input"
              value={searchKeyword}
              onChange={(e) => setSearchKeyword(e.target.value)}
              placeholder="Tìm theo tên hoặc mã nhân viên..."
              aria-label="Tìm nhân viên trong bảng lương"
            />
          </div>

          {loading ? (
            <div className="inline-loader">
              <span className="loading-orb" />
              Đang tải dữ liệu bảng lương...
            </div>
          ) : payrolls.length === 0 ? (
            <div className="finance-empty-box">
              <strong>Chưa có bảng lương cho tháng {period.month}/{period.year}</strong>
              <p>
                Bộ phận Kế toán chưa phát hành bảng lương cho kỳ này. Bạn có thể kiểm tra &ldquo;Định mức lương HĐ&rdquo;, đối chiếu &ldquo;Bảng chấm công&rdquo; rồi bấm khởi tạo bảng lương ngay bên dưới.
              </p>
              {canCalculatePayroll && (
                <button
                  type="button"
                  className="button button-primary"
                  disabled={calculatingPayroll}
                  aria-busy={calculatingPayroll}
                  onClick={calculatePayroll}
                >
                  {calculatingPayroll
                    ? 'Đang tính lương...'
                    : `Tính & Khởi tạo bảng lương tháng ${period.month}/${period.year}`}
                </button>
              )}
            </div>
          ) : visiblePayrolls.length === 0 ? (
            <div className="finance-empty-box">
              <strong>Không có phiếu lương nào khớp bộ lọc đang chọn</strong>
              <p>Hãy bấm chọn &ldquo;Tất cả&rdquo; để xem toàn bộ danh sách nhân sự trong tháng.</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Nhân viên</th>
                    <th>Bộ phận / Chức danh</th>
                    <th>Ngày công</th>
                    <th>Lương cơ bản</th>
                    <th>Phụ cấp / Thưởng</th>
                    <th>Khấu trừ / BHXH</th>
                    <th>Thực lĩnh</th>
                    <th>Trạng thái</th>
                    <th className="col-actions-sticky">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {visiblePayrolls.map((p) => {
                    const totalAllowances =
                      (p.allowances?.position || 0) +
                      (p.allowances?.overtime || 0) +
                      (p.allowances?.meal || 0) +
                      (p.allowances?.other || 0);
                    const totalDeductions =
                      (p.deductions?.insurance || 0) +
                      (p.deductions?.advancePayment || 0) +
                      (p.deductions?.other || 0);

                    return (
                      <tr key={p._id}>
                        <td>
                          <div className="finance-student-cell">
                            <strong>
                              {getPayrollEmployeeName(p)}
                              {isPayrollEmployeeInactive(p) && (
                                <span style={resignedTagStyle}>(Đã nghỉ việc)</span>
                              )}
                            </strong>
                            <span>Mã NV: {getPayrollEmployeeCode(p)}</span>
                          </div>
                        </td>
                        <td>
                          <div className="finance-student-cell">
                            <strong>{POSITION_TEXT[p.employeeId?.position || p.position] || p.employeeId?.position || p.position || 'Nhân sự'}</strong>
                            <span>{PAYROLL_ROLE_TEXT[p.payrollRole] || p.payrollRole}</span>
                          </div>
                        </td>
                        <td>
                          <div className="finance-student-cell">
                            <span>
                              <strong>{p.actualWorkDays || 0}</strong> / {p.standardWorkDays || 26} công
                            </span>
                            {p.paidLeaveDays > 0 && (
                              <span style={{ color: '#1B6B32', fontWeight: 700 }}>
                                +{p.paidLeaveDays} ngày phép hưởng lương
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <span className="finance-money">{money(p.baseSalary)}</span>
                        </td>
                        <td>
                          <span className="finance-money paid">+{money(totalAllowances)}</span>
                        </td>
                        <td>
                          <span className={`finance-money ${totalDeductions > 0 ? 'debt' : 'zero'}`}>
                            −{money(totalDeductions)}
                          </span>
                        </td>
                        <td>
                          <span className="finance-money" style={{ fontSize: '15.5px', color: '#165B2B' }}>
                            {money(p.netSalary)}
                          </span>
                        </td>
                        <td>
                          <span className={`finance-badge ${STATUS_BADGE_CLASS[p.status] || 'is-cancelled'}`}>
                            {STATUS_TEXT[p.status] || p.status}
                          </span>
                        </td>
                        <td className="col-actions-sticky">
                          <div className="classroom-actions">
                            {tab === 'adjustments' && p.status !== 'confirmed' && p.status !== 'paid' && (
                              <button
                                type="button"
                                className="button button-secondary"
                                onClick={() => openPayrollAdjustment(p)}
                              >
                                Sửa phụ cấp / BHXH
                              </button>
                            )}

                            {tab === 'approvals' && (
                              <>
                                {p.status === 'draft' && canReview && (
                                  <button
                                    type="button"
                                    className="button button-primary"
                                    disabled={Boolean(statusBusyId) || batchApproving}
                                    aria-busy={statusBusyId === p._id}
                                    onClick={() => openReviewModal(p)}
                                  >
                                    {statusBusyId === p._id ? 'Đang lưu...' : 'Xác nhận đã đối soát'}
                                  </button>
                                )}
                                {p.status === 'reviewed' && canConfirm && (
                                  <button
                                    type="button"
                                    className="button button-approve-solid"
                                    disabled={Boolean(statusBusyId) || batchApproving}
                                    aria-busy={statusBusyId === p._id}
                                    onClick={() => handleUpdateStatus(p._id, 'confirmed', p)}
                                  >
                                    {statusBusyId === p._id ? 'Đang duyệt...' : 'Đồng ý duyệt'}
                                  </button>
                                )}
                                {p.status === 'confirmed' && canConfirm && (
                                  <button
                                    type="button"
                                    className="button button-danger"
                                    disabled={Boolean(statusBusyId) || batchApproving}
                                    onClick={() => {
                                      setReopenError('');
                                      setReopeningPayroll(p);
                                    }}
                                  >
                                    Mở lại phiếu
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="button button-secondary"
                                  onClick={() => openPayrollAdjustment(p)}
                                >
                                  Xem chi tiết
                                </button>
                              </>
                            )}

                            {tab === 'payment' && (
                              <>
                                {p.status === 'confirmed' && canReview && (
                                  <button
                                    type="button"
                                    className="button button-primary"
                                    onClick={() => {
                                      setPayError('');
                                      setPayingPayroll(p);
                                    }}
                                  >
                                    Ghi nhận chi trả
                                  </button>
                                )}
                                {p.status === 'paid' && (
                                  <span className="finance-badge is-paid">Đã thanh toán</span>
                                )}
                              </>
                            )}

                            {tab === 'sheets' && (
                              <button
                                type="button"
                                className="button button-secondary"
                                onClick={() => openPayrollAdjustment(p)}
                              >
                                Xem chi tiết
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Modal: Xem chi tiết / Điều chỉnh Phiếu lương */}
        {adjustingPayroll &&
          createPortal(
            <div className="modal-backdrop">
              <form className="content-card student-form hr-modal" onSubmit={saveAdjustment}>
                <div className="card-heading">
                  <div>
                    <p className="card-kicker">
                      {canReview && adjustingPayroll.status !== 'confirmed' && adjustingPayroll.status !== 'paid'
                        ? 'ĐIỀU CHỈNH PHIẾU LƯƠNG'
                        : 'CHI TIẾT PHIẾU LƯƠNG NHÂN VIÊN'}
                    </p>
                    <h2>
                      {getPayrollEmployeeName(adjustingPayroll)}
                      {isPayrollEmployeeInactive(adjustingPayroll) && (
                        <span style={resignedTagStyle}>(Đã nghỉ việc)</span>
                      )}
                    </h2>
                    <p>
                      Tháng {period.month}/{period.year} · Thực lĩnh:{' '}
                      <strong>{money(adjustingPayroll.netSalary)}</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setAdjustingPayroll(null)}
                  >
                    Đóng
                  </button>
                </div>

                {adjustmentError && (
                  <div className="form-error" role="alert">
                    {adjustmentError}
                  </div>
                )}

                <div className="student-form-grid">
                  <label>
                    Thưởng / Phụ cấp khác (VNĐ)
                    <input
                      type="number"
                      min="0"
                      step="10000"
                      disabled={!canReview || ['confirmed', 'paid'].includes(adjustingPayroll.status)}
                      value={adjustmentForm.bonus}
                      onChange={(e) => setAdjustmentForm({ ...adjustmentForm, bonus: e.target.value })}
                    />
                  </label>

                  <label>
                    Tạm ứng lương đã nhận (VNĐ)
                    <input
                      type="number"
                      min="0"
                      step="10000"
                      disabled={!canReview || ['confirmed', 'paid'].includes(adjustingPayroll.status)}
                      value={adjustmentForm.advancePayment}
                      onChange={(e) => setAdjustmentForm({ ...adjustmentForm, advancePayment: e.target.value })}
                    />
                  </label>

                  <label>
                    Khấu trừ bảo hiểm BHXH, BHYT (VNĐ)
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      disabled={!canReview || ['confirmed', 'paid'].includes(adjustingPayroll.status)}
                      value={adjustmentForm.insurance}
                      onChange={(e) => setAdjustmentForm({ ...adjustmentForm, insurance: e.target.value })}
                    />
                  </label>

                  <label>
                    Khấu trừ khác (VNĐ)
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      disabled={!canReview || ['confirmed', 'paid'].includes(adjustingPayroll.status)}
                      value={adjustmentForm.otherDeduction}
                      onChange={(e) => setAdjustmentForm({ ...adjustmentForm, otherDeduction: e.target.value })}
                    />
                  </label>

                  <label className="form-wide">
                    Ghi chú căn cứ đối chiếu BHXH *
                    <input
                      type="text"
                      maxLength={300}
                      disabled={!canReview || adjustingPayroll.status !== 'draft'}
                      value={adjustmentForm.insuranceBasisNote}
                      onChange={(e) =>
                        setAdjustmentForm({ ...adjustmentForm, insuranceBasisNote: e.target.value })
                      }
                      placeholder={DEFAULT_INSURANCE_BASIS_NOTE}
                    />
                  </label>

                  <label
                    className="form-wide"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: '#F2FCE2',
                      border: '1px solid #BCE784',
                      cursor: !canReview || adjustingPayroll.status !== 'draft' ? 'default' : 'pointer',
                      fontWeight: 600,
                      color: '#165B2B'
                    }}
                  >
                    <input
                      type="checkbox"
                      disabled={!canReview || adjustingPayroll.status !== 'draft'}
                      checked={Boolean(adjustmentForm.insuranceConfirmed)}
                      onChange={(e) =>
                        setAdjustmentForm({
                          ...adjustmentForm,
                          insuranceConfirmed: e.target.checked,
                          insuranceBasisNote:
                            e.target.checked && !String(adjustmentForm.insuranceBasisNote || '').trim()
                              ? DEFAULT_INSURANCE_BASIS_NOTE
                              : adjustmentForm.insuranceBasisNote
                        })
                      }
                    />
                    <span>Xác nhận đã đối chiếu đúng mức trích nộp BHXH, BHYT theo hợp đồng</span>
                  </label>

                  <label className="form-wide">
                    Ghi chú diễn giải
                    <textarea
                      rows={2}
                      maxLength={300}
                      disabled={!canReview || ['confirmed', 'paid'].includes(adjustingPayroll.status)}
                      value={adjustmentForm.note}
                      onChange={(e) => setAdjustmentForm({ ...adjustmentForm, note: e.target.value })}
                      placeholder="Ghi chú lý do thưởng hoặc khấu trừ (nếu có)..."
                    />
                  </label>
                </div>

                <div className="form-actions">
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={adjustmentSaving}
                    onClick={() => setAdjustingPayroll(null)}
                  >
                    Đóng
                  </button>
                  {canReview && adjustingPayroll.status === 'draft' && (
                    <button
                      type="submit"
                      className="button button-primary"
                      disabled={adjustmentSaving}
                      aria-busy={adjustmentSaving}
                    >
                      {adjustmentSaving ? 'Đang lưu...' : 'Lưu điều chỉnh'}
                    </button>
                  )}
                </div>
              </form>
            </div>,
            document.body
          )}

        {/* Modal: Kế toán xác nhận đối soát BHXH & Trình Hiệu trưởng duyệt */}
        {reviewingPayroll &&
          createPortal(
            <div
              className="modal-backdrop"
              role="presentation"
              onClick={(e) => {
                if (e.target === e.currentTarget && !statusBusyId) {
                  setReviewingPayroll(null);
                }
              }}
            >
              <form
                className="content-card student-form hr-modal"
                role="dialog"
                aria-modal="true"
                onClick={(e) => e.stopPropagation()}
                onSubmit={submitReviewPayroll}
              >
                <div className="card-heading">
                  <div>
                    <p className="card-kicker">ĐỐI SOÁT BHXH &amp; CHUYỂN DUYỆT LƯƠNG</p>
                    <h2>
                      {getPayrollEmployeeName(reviewingPayroll)}
                      {isPayrollEmployeeInactive(reviewingPayroll) && (
                        <span style={resignedTagStyle}>(Đã nghỉ việc)</span>
                      )}
                    </h2>
                    <p>
                      Tháng {period.month}/{period.year} · Khấu trừ BHXH:{' '}
                      <strong>{money(reviewingPayroll.deductions?.insurance || 0)}</strong> · Thực lĩnh:{' '}
                      <strong>{money(reviewingPayroll.netSalary)}</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={Boolean(statusBusyId)}
                    onClick={() => setReviewingPayroll(null)}
                  >
                    Đóng
                  </button>
                </div>

                {reviewError && (
                  <div className="form-error" role="alert">
                    {reviewError}
                  </div>
                )}

                <div className="student-form-grid">
                  <label className="form-wide">
                    Ghi chú căn cứ đối chiếu BHXH *
                    <input
                      type="text"
                      required
                      maxLength={300}
                      value={reviewForm.insuranceBasisNote}
                      onChange={(e) => setReviewForm({ ...reviewForm, insuranceBasisNote: e.target.value })}
                      placeholder={DEFAULT_INSURANCE_BASIS_NOTE}
                    />
                  </label>

                  <label
                    className="form-wide"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: '#F2FCE2',
                      border: '1px solid #BCE784',
                      cursor: 'pointer',
                      fontWeight: 600,
                      color: '#165B2B'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(reviewForm.insuranceConfirmed)}
                      onChange={(e) =>
                        setReviewForm({
                          ...reviewForm,
                          insuranceConfirmed: e.target.checked,
                          insuranceBasisNote:
                            e.target.checked && !String(reviewForm.insuranceBasisNote || '').trim()
                              ? DEFAULT_INSURANCE_BASIS_NOTE
                              : reviewForm.insuranceBasisNote
                        })
                      }
                    />
                    <span>Xác nhận đã đối chiếu đúng mức trích BHXH, BHYT và số công tính lương</span>
                  </label>
                </div>

                <div className="form-actions">
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={Boolean(statusBusyId)}
                    onClick={() => setReviewingPayroll(null)}
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    className="button button-primary"
                    disabled={Boolean(statusBusyId) || !reviewForm.insuranceConfirmed}
                    aria-busy={statusBusyId === reviewingPayroll._id}
                  >
                    {statusBusyId === reviewingPayroll._id ? 'Đang chuyển duyệt...' : 'Xác nhận đã đối soát'}
                  </button>
                </div>
              </form>
            </div>,
            document.body
          )}

        {/* Modal: Chi trả lương */}
        {payingPayroll &&
          createPortal(
            <div className="modal-backdrop">
              <form className="content-card student-form hr-modal" onSubmit={submitPayPayroll}>
                <div className="card-heading">
                  <div>
                    <p className="card-kicker">GHI NHẬN CHI TRẢ LƯƠNG</p>
                    <h2>
                      {getPayrollEmployeeName(payingPayroll)}
                      {isPayrollEmployeeInactive(payingPayroll) && (
                        <span style={resignedTagStyle}>(Đã nghỉ việc)</span>
                      )}
                    </h2>
                    <p>
                      Số tiền thực chi: <strong>{money(payingPayroll.netSalary)}</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={paySaving}
                    onClick={() => setPayingPayroll(null)}
                  >
                    Đóng
                  </button>
                </div>

                {payError && (
                  <div className="form-error" role="alert">
                    {payError}
                  </div>
                )}

                <div className="student-form-grid">
                  <label>
                    Phương thức thanh toán
                    <select
                      value={payForm.paymentMethod}
                      onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })}
                    >
                      <option value="bank_transfer">Chuyển khoản ngân hàng</option>
                      <option value="cash">Tiền mặt</option>
                    </select>
                  </label>

                  <label>
                    Ngày chi trả
                    <input
                      type="date"
                      required
                      max={schoolToday()}
                      value={payForm.paidDate}
                      onChange={(e) => setPayForm({ ...payForm, paidDate: e.target.value })}
                    />
                  </label>

                  <label className="form-wide">
                    Mã giao dịch / Số phiếu chi *
                    <input
                      type="text"
                      required
                      maxLength={120}
                      placeholder="VD: FT261023948293 hoặc Số phiếu chi tiền mặt..."
                      value={payForm.paymentReference}
                      onChange={(e) => setPayForm({ ...payForm, paymentReference: e.target.value })}
                    />
                  </label>
                </div>

                <div className="form-actions">
                  <button type="submit" className="button button-primary" disabled={paySaving}>
                    {paySaving ? 'Đang lưu...' : 'Xác nhận đã thanh toán'}
                  </button>
                </div>
              </form>
            </div>,
            document.body
          )}

        {/* Modal: Mở lại phiếu lương */}
        {reopeningPayroll &&
          createPortal(
            <div className="modal-backdrop">
              <form className="content-card student-form hr-modal" onSubmit={submitReopen}>
                <div className="card-heading">
                  <div>
                    <p className="card-kicker">MỞ LẠI PHIẾU LƯƠNG</p>
                    <h2>Mở lại phiếu lương đã duyệt</h2>
                    <p>
                      Nhân viên: {getPayrollEmployeeName(reopeningPayroll)}
                      {isPayrollEmployeeInactive(reopeningPayroll) ? ' (Đã nghỉ việc)' : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={reopenSaving}
                    onClick={() => setReopeningPayroll(null)}
                  >
                    Đóng
                  </button>
                </div>

                {reopenError && (
                  <div className="form-error" role="alert">
                    {reopenError}
                  </div>
                )}

                <label className="form-wide" style={{ padding: '0 20px' }}>
                  Lý do mở lại (bắt buộc, tối thiểu 10 ký tự)
                  <textarea
                    required
                    minLength={10}
                    maxLength={500}
                    rows={3}
                    value={reopenReason}
                    onChange={(e) => setReopenReason(e.target.value)}
                    placeholder="Nhập lý do cần mở lại để Kế toán/HR đối soát lại ngày công hoặc phụ cấp..."
                  />
                </label>

                <div className="form-actions">
                  <button
                    type="submit"
                    className="button button-danger"
                    disabled={reopenSaving}
                    aria-busy={reopenSaving}
                  >
                    {reopenSaving ? 'Đang mở lại...' : 'Xác nhận mở lại phiếu'}
                  </button>
                </div>
              </form>
            </div>,
            document.body
          )}

        <AccountantSalaryConfigModal
          open={showSalaryConfigModal}
          canEdit={canCalculatePayroll}
          onClose={() => setShowSalaryConfigModal(false)}
          onSaved={() => {
            setSuccessNotice('Đã cập nhật định mức lương hợp đồng. Bạn có thể bấm "Tính & Tổng hợp lương tháng này" để áp dụng.');
            loadPayroll();
          }}
        />
      </section>
    </AppShell>
  );
}
