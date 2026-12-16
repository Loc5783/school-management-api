/**
 * @fileoverview Custom Hook quản lý toàn bộ trạng thái tải, phân trang, xuất Excel và lưu đối soát của Sổ quỹ.
 */

import { useCallback, useEffect, useState } from 'react';
import { getStoredUser } from '../../../utils/storage';
import {
  fetchCashbook,
  submitDailyReconciliation,
  downloadCashbookExcel
} from '../api/cashbookApi';
import {
  CASHFLOW_KEYS,
  buildBlankActualForm,
  getSchoolTodayYmd
} from '../utils/cashbookFormatters';

/**
 * Điều phối dữ liệu và thao tác cho màn hình Sổ quỹ & Đối soát Thu – Chi.
 *
 * @returns {Object} Trạng thái giao diện và các hàm xử lý sự kiện
 */
export function useCashbook() {
  const role = getStoredUser()?.role || '';
  const canSave = ['admin', 'accountant'].includes(role);
  const today = getSchoolTodayYmd();
  const initialFrom = `${today.slice(0, 7)}-01`;

  const [filter, setFilter] = useState({ from: initialFrom, to: today });
  const [query, setQuery] = useState({ from: initialFrom, to: today, page: 1 });
  const [state, setState] = useState({
    loading: true,
    rows: [],
    daily: [],
    overall: {},
    pagination: { page: 1, total: 0, totalPages: 1 }
  });
  const [selectedDay, setSelectedDay] = useState(null);
  const [form, setForm] = useState({
    actual: buildBlankActualForm(),
    evidenceReference: '',
    note: '',
    changeReason: ''
  });
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [notice, setNotice] = useState('');

  const loadCashbook = useCallback(async () => {
    setState((current) => ({ ...current, loading: true }));
    try {
      const response = await fetchCashbook(query);
      setState({
        loading: false,
        rows: response.data.data || [],
        daily: response.data.daily || [],
        overall: response.data.overall || {},
        pagination: response.data.pagination || { page: 1, total: 0, totalPages: 1 }
      });
      setError('');
    } catch (reqErr) {
      setState((current) => ({ ...current, loading: false }));
      setError(reqErr.response?.data?.message || 'Không tải được sổ đối soát.');
    }
  }, [query]);

  useEffect(() => {
    const timer = window.setTimeout(loadCashbook, 0);
    return () => window.clearTimeout(timer);
  }, [loadCashbook]);

  const handleApplyFilter = () => setQuery({ ...filter, page: 1 });
  const handlePageChange = (nextPage) => setQuery((prev) => ({ ...prev, page: nextPage }));

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    setError('');
    try {
      await downloadCashbookExcel({ from: filter.from, to: filter.to });
    } catch (err) {
      setError(err.message || 'Không thể xuất Excel sổ quỹ / đối soát.');
    } finally {
      setExporting(false);
    }
  };

  const openDayModal = (day) => {
    setSelectedDay(day);
    setModalError('');
    setForm({
      actual: Object.fromEntries(
        CASHFLOW_KEYS.map((key) => [key, String(day.reconciliation?.actual?.[key] ?? day[key] ?? 0)])
      ),
      evidenceReference: day.reconciliation?.evidenceReference || '',
      note: day.reconciliation?.note || '',
      changeReason: ''
    });
  };

  const closeDayModal = () => {
    if (!saving) {
      setSelectedDay(null);
    }
  };

  const handleSaveReconciliation = async (event) => {
    event.preventDefault();
    if (!selectedDay || saving) return;

    setSaving(true);
    setModalError('');
    setNotice('');
    try {
      const response = await submitDailyReconciliation({
        workDate: selectedDay.workDate,
        actual: Object.fromEntries(CASHFLOW_KEYS.map((key) => [key, Number(form.actual[key])])),
        evidenceReference: form.evidenceReference.trim(),
        note: form.note.trim(),
        changeReason: form.changeReason.trim(),
        expectedRevision: selectedDay.reconciliation?.revision || 0
      });
      setSelectedDay(null);
      setNotice(response.data.message || 'Đã lưu đối soát.');
      await loadCashbook();
    } catch (reqErr) {
      setModalError(
        reqErr.response?.data?.message ||
          'Không thể lưu đối soát. Hãy kiểm tra mạng và tải lại trước khi thử lại.'
      );
    } finally {
      setSaving(false);
    }
  };

  return {
    today,
    canSave,
    filter,
    setFilter,
    state,
    selectedDay,
    form,
    setForm,
    saving,
    exporting,
    error,
    modalError,
    notice,
    handleApplyFilter,
    handlePageChange,
    handleExport,
    openDayModal,
    closeDayModal,
    handleSaveReconciliation
  };
}
