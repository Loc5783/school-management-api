import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon';
import CurrencyInput from './ui/CurrencyInput';
import DatePickerInput from './ui/DatePickerInput';
import { confirmAction } from '../utils/confirmDialog';
import {
  getDailyProcurementPlan,
  receiveDailyProcurementBatch
} from '../api/nutrition';
import '../styles/kitchenSupplyChain.css';

const getTodayYmd = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

const addDaysYmd = (ymd, delta) => {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
};

const formatVnd = (amount) => `${Math.round(Number(amount) || 0).toLocaleString('vi-VN')}đ`;

const formatDateVi = (ymd) => (ymd ? String(ymd).split('-').reverse().join('/') : '');

const HIGH_RISK_VSATTP_CATEGORIES = new Set([
  'meat',
  'seafood',
  'egg',
  'milk',
  'dairy',
  'fresh',
  'vegetable'
]);

const HIGH_RISK_VSATTP_NAME_RE = /trứng|sữa|thịt|cá|tôm|cua|mực|ngao|nghêu|hải sản|rau|đậu phụ/i;

/**
 * Xác định mặt hàng thuộc nhóm thực phẩm tươi sống / rủi ro cao bắt buộc Đối tác NCC còn hạn VSATTP
 * (không cho phép lách qua lựa chọn `__manual__` NCC lẻ).
 */
const requiresCertifiedVsattpSupplier = (item = {}, variant = '') => {
  if (variant === 'fresh' || item.procurementChannel === 'fresh_daily') return true;
  if (String(item.storageType || '').toLowerCase() === 'fresh') return true;
  const cat = String(item.supplierCategory || item.category || '').toLowerCase();
  if (HIGH_RISK_VSATTP_CATEGORIES.has(cat)) return true;
  return HIGH_RISK_VSATTP_NAME_RE.test(String(item.ingredientName || item.name || ''));
};

/**
 * Không gian Đi chợ Nguyên liệu Theo Ngày & Trữ đông (`UC-09` — Sơ đồ Bảng trắng Nhánh KHOA):
 * `Thực đơn tuần đã duyệt → Mua N.liệu theo ngày (Trữ đông) → [Nhánh 1: Đồ tươi vào thẳng Bếp] & [Nhánh 2: Đồ lạnh/Đồ khô vào Kho]`.
 * Tích hợp Biên bản Kiểm thực Bước 1 (Mẫu số 1 - QĐ 1246/QĐ-BYT Bộ Y tế) & Giao diện Thẻ cảm ứng Mobile/Tablet.
 */
export default function DailyIngredientProcurementPanel({
  date: externalDate,
  canManage = false,
  onReceived,
  onFeedback
}) {
  const todayKey = useMemo(() => getTodayYmd(), []);
  const tomorrowKey = useMemo(() => addDaysYmd(todayKey, 1), [todayKey]);

  const [internalDate, setInternalDate] = useState(todayKey);
  const activeDate = externalDate || internalDate;
  const isPastDate = activeDate < todayKey;
  const isTooFarFuture = activeDate > addDaysYmd(todayKey, 7);
  const canReceiveForDate = canManage && !isPastDate && !isTooFarFuture;

  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState({ type: '', text: '' });
  const [submitting, setSubmitting] = useState(false);
  const [channelTab, setChannelTab] = useState('all'); // 'all' | 'fresh_daily' | 'cold_and_dry_storage'
  const [syncAccountingOrder, setSyncAccountingOrder] = useState(true);

  // Biên bản Kiểm thực Bước 1 (Mẫu số 1 - QĐ 1246/QĐ-BYT Bộ Y tế)
  const [deliveryNoteCode, setDeliveryNoteCode] = useState('');
  const [step1Check, setStep1Check] = useState({
    sourceVerified: true,
    packagingPassed: true,
    sensoryPassed: true
  });

  // Map trạng thái chỉnh sửa từng dòng theo ingredientId
  const [draftLines, setDraftLines] = useState({});

  const emitFeedback = useCallback(
    (type, text) => {
      setBanner({ type, text });
      if (typeof onFeedback === 'function') onFeedback(type, text);
    },
    [onFeedback]
  );

  const loadPlan = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getDailyProcurementPlan(activeDate);
      const data = res.data?.data || null;
      setPlan(data);

      const validSupplierIds = new Set(
        (data?.suppliers || [])
          .filter(
            (sup) =>
              sup &&
              sup._id &&
              sup.status !== 'inactive' &&
              sup.isActive !== false &&
              sup.vsattpCompliance?.isEligibleForImport !== false
          )
          .map((sup) => String(sup._id))
      );
      const allItems = [
        ...(data?.freshDailyItems || []),
        ...(data?.coldAndDryStorageItems || [])
      ];
      const nextDraft = {};
      allItems.forEach((item) => {
        if (!item.ingredientId) return;
        const key = String(item.ingredientId);
        const hasShortage = Number(item.shortageQuantity) > 0;
        const defaultDest =
          item.defaultDestination === 'direct_kitchen_use' && activeDate === todayKey
            ? 'direct_kitchen_use'
            : 'warehouse_storage';
        const suggestedSupId = item.suggestedSupplierId ? String(item.suggestedSupplierId) : '';
        const validSuggestedSupplierId =
          suggestedSupId && validSupplierIds.has(suggestedSupId) ? suggestedSupId : '';
        nextDraft[key] = {
          selected: hasShortage,
          quantity: hasShortage ? item.suggestedOrderQuantity : item.requiredQuantity,
          costPerUnit: item.unitPrice || 0,
          supplierId: validSuggestedSupplierId,
          manualSupplierName: '',
          dispatchMode:
            defaultDest === 'direct_kitchen_use'
              ? 'direct_kitchen'
              : item.storageType === 'frozen'
                ? 'warehouse_frozen'
                : 'warehouse_standard'
        };
      });
      setDraftLines(nextDraft);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể tính bảng dự trù đi chợ theo ngày.');
    } finally {
      setLoading(false);
    }
  }, [activeDate, todayKey]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadPlan();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadPlan]);

  const updateLine = (ingId, patch) => {
    const key = String(ingId);
    setDraftLines((prev) => ({
      ...prev,
      [key]: { ...(prev[key] || {}), ...patch }
    }));
  };

  const allItems = useMemo(
    () => [...(plan?.freshDailyItems || []), ...(plan?.coldAndDryStorageItems || [])],
    [plan]
  );

  const visibleFreshItems =
    channelTab === 'all' || channelTab === 'fresh_daily' ? plan?.freshDailyItems || [] : [];
  const visibleStorageItems =
    channelTab === 'all' || channelTab === 'cold_and_dry_storage'
      ? plan?.coldAndDryStorageItems || []
      : [];

  const selectedSummary = useMemo(() => {
    let selectedCount = 0;
    let directKitchenCount = 0;
    let warehouseCount = 0;
    let totalCost = 0;

    allItems.forEach((item) => {
      const line = draftLines[String(item.ingredientId)];
      if (!line?.selected) return;
      const qty = Number(line.quantity) || 0;
      if (qty <= 0) return;
      selectedCount += 1;
      if (line.dispatchMode === 'direct_kitchen' && activeDate === todayKey) {
        directKitchenCount += 1;
      } else {
        warehouseCount += 1;
      }
      totalCost += Math.round(qty * (Number(line.costPerUnit) || 0));
    });

    return { selectedCount, directKitchenCount, warehouseCount, totalCost };
  }, [allItems, draftLines, activeDate, todayKey]);

  const allStep1Passed =
    step1Check.sourceVerified && step1Check.packagingPassed && step1Check.sensoryPassed;

  const selectAllShortages = () => {
    setDraftLines((prev) => {
      const copy = { ...prev };
      allItems.forEach((item) => {
        const k = String(item.ingredientId);
        if (!copy[k]) return;
        const short = Number(item.shortageQuantity) > 0;
        copy[k] = {
          ...copy[k],
          selected: short,
          quantity: short ? item.suggestedOrderQuantity : copy[k].quantity
        };
      });
      return copy;
    });
  };

  const handlePrintSupplierOrderSheet = () => {
    if (!plan) return;
    const supById = new Map((plan.suppliers || []).map((s) => [String(s._id), s]));
    const grouped = new Map();

    allItems.forEach((item) => {
      const line = draftLines[String(item.ingredientId)];
      if (!line?.selected) return;
      const qty = Number(line.quantity) || 0;
      if (qty <= 0) return;
      const sup =
        line.supplierId && line.supplierId !== '__manual__'
          ? supById.get(String(line.supplierId))
          : null;
      const groupName = sup
        ? `[${sup.code}] ${sup.name} — SĐT: ${sup.phone}${sup.foodSafetyCert?.certNumber ? ` · GCN VSATTP: ${sup.foodSafetyCert.certNumber}` : ''}`
        : line.manualSupplierName?.trim() || 'Nhà cung cấp lẻ / Chưa gán đối tác';

      if (!grouped.has(groupName)) grouped.set(groupName, []);
      grouped.get(groupName).push({
        name: item.ingredientName,
        qty,
        unitVi: item.unitVi,
        price: Number(line.costPerUnit) || 0,
        total: Math.round(qty * (Number(line.costPerUnit) || 0)),
        channelLabel:
          line.dispatchMode === 'direct_kitchen' && activeDate === todayKey
            ? 'Đồ tươi → Giao thẳng Bếp nấu'
            : line.dispatchMode === 'warehouse_frozen'
              ? 'Cấp đông (-18°C) → Kho Lạnh'
              : 'Nhập Kho Mát / Kho Khô'
      });
    });

    if (grouped.size === 0) {
      emitFeedback('warning', 'Vui lòng tích chọn ít nhất 1 nguyên liệu cần mua để in phiếu đặt hàng.');
      return;
    }

    const win = window.open('', '_blank', 'width=920,height=720');
    if (!win) return;

    const sectionsHtml = [...grouped.entries()]
      .map(([supTitle, rows]) => {
        const subTotal = rows.reduce((s, r) => s + r.total, 0);
        const trs = rows
          .map(
            (r, idx) => `
            <tr>
              <td>${idx + 1}</td>
              <td><strong>${r.name}</strong></td>
              <td>${r.qty} ${r.unitVi}</td>
              <td>${r.channelLabel}</td>
              <td style="text-align:right">${formatVnd(r.price)}</td>
              <td style="text-align:right"><strong>${formatVnd(r.total)}</strong></td>
            </tr>`
          )
          .join('');
        return `
          <div style="margin-bottom:22px">
            <h3 style="margin:0 0 8px;color:#065F46">${supTitle}</h3>
            <table>
              <thead>
                <tr>
                  <th>#</th><th>Nguyên liệu</th><th>Số lượng đặt</th><th>Luồng điều phối</th><th>Đơn giá</th><th>Thành tiền</th>
                </tr>
              </thead>
              <tbody>${trs}</tbody>
              <tfoot>
                <tr><td colspan="5" style="text-align:right"><strong>Cộng theo NCC:</strong></td><td style="text-align:right"><strong>${formatVnd(subTotal)}</strong></td></tr>
              </tfoot>
            </table>
          </div>`;
      })
      .join('');

    win.document.write(`<!doctype html>
      <html lang="vi"><head><meta charset="utf-8" />
      <title>Phiếu Đặt Hàng Thực Phẩm Ngày ${formatDateVi(activeDate)}</title>
      <style>
        body { font-family: Arial, sans-serif; padding: 24px; color: #0F172A; }
        h1 { font-size: 19px; margin-bottom: 4px; }
        p { margin: 2px 0 14px; color: #475569; font-size: 13px; }
        table { width: 100%; border-collapse: collapse; font-size: 13px; }
        th, td { border: 1px solid #CBD5E1; padding: 7px 9px; text-align: left; }
        th { background: #F1F5F9; }
      </style></head><body>
      <h1>PHIẾU ĐẶT HÀNG & BIÊN BẢN KIỂM THỰC BƯỚC 1 (MẪU SỐ 1 - QĐ 1246/QĐ-BYT) — NGÀY ${formatDateVi(activeDate)}</h1>
      <p>Căn cứ Thực đơn tuần đã duyệt · Tổng số suất dự trù: <strong>${plan.servingsSummary?.totalServings || 0} suất</strong> (${plan.servingsSummary?.totalStandardServings ?? 0} suất thường · ${plan.servingsSummary?.totalAllergyTrays ?? 0} khay thay thế dị ứng · Đã trừ ${plan.servingsSummary?.totalExcludedServings ?? 0} suất cắt/nghỉ).</p>
      ${sectionsHtml}
      <div style="display:flex;justify-content:space-between;margin-top:32px;font-size:13px">
        <div><strong>Bếp trưởng kiểm thực Bước 1</strong><br/><br/><br/>(Ký, ghi rõ họ tên)</div>
        <div><strong>Đại diện Nhà cung cấp giao hàng</strong><br/><br/><br/>(Ký, ghi rõ họ tên)</div>
        <div><strong>Kế toán / Ban Giám hiệu đối soát</strong><br/><br/><br/>(Ký, ghi rõ họ tên)</div>
      </div>
      </body></html>`);
    win.document.close();
    win.focus();
    win.print();
  };

  const handleReceiveBatch = async () => {
    if (submitting || !canReceiveForDate) return;
    if (!allStep1Passed) {
      emitFeedback(
        'error',
        'Theo Mẫu số 1 QĐ 1246/QĐ-BYT: Phải xác nhận đạt cả 3 tiêu chí Kiểm thực Bước 1 (Nguồn gốc VSATTP, Bao bì nhãn mác, Cảm quan tươi mới) trước khi nhập thực phẩm.'
      );
      return;
    }

    const itemsPayload = [];
    for (const item of allItems) {
      const line = draftLines[String(item.ingredientId)];
      if (!line?.selected) continue;
      const qty = Number(line.quantity);
      if (!Number.isFinite(qty) || qty <= 0) continue;

      const isDirectKitchen = line.dispatchMode === 'direct_kitchen' && activeDate === todayKey;
      const isFrozen = line.dispatchMode === 'warehouse_frozen';
      const mustUseCertifiedSupplier = isDirectKitchen || requiresCertifiedVsattpSupplier(item);
      const cleanSupplierId =
        line.supplierId && line.supplierId !== '__manual__' ? line.supplierId : undefined;
      const manualName = String(line.manualSupplierName || '').trim();

      if (mustUseCertifiedSupplier && !cleanSupplierId) {
        emitFeedback(
          'error',
          `Mặt hàng tươi sống / rủi ro cao "${item.ingredientName}" bắt buộc phải chọn Đối tác Nhà cung cấp còn hạn VSATTP (không nhập NCC lẻ).`
        );
        return;
      }

      if (!cleanSupplierId && !manualName) {
        emitFeedback(
          'error',
          `Mặt hàng "${item.ingredientName}" chưa chọn Đối tác Nhà cung cấp đạt chuẩn VSATTP.`
        );
        return;
      }

      itemsPayload.push({
        ingredientId: item.ingredientId,
        quantity: qty,
        costPerUnit: Number(line.costPerUnit) || 0,
        supplierId: cleanSupplierId,
        supplierName: cleanSupplierId ? undefined : manualName,
        destination: isDirectKitchen ? 'direct_kitchen_use' : 'warehouse_storage',
        storageMode: isFrozen ? 'frozen' : 'standard',
        directUseQuantity: isDirectKitchen ? Math.min(qty, item.requiredQuantity || qty) : 0,
        mealType: 'lunch'
      });
    }

    if (!itemsPayload.length) {
      emitFeedback('warning', 'Vui lòng tích chọn ít nhất 1 mặt hàng có số lượng > 0 để nghiệm thu.');
      return;
    }

    const confirmed = await confirmAction({
      title: 'Xác nhận nghiệm thu thực phẩm',
      message: `Xác nhận nghiệm thu ${itemsPayload.length} mặt hàng thực phẩm ngày ${formatDateVi(activeDate)} (dự kiến ${formatVnd(selectedSummary.totalCost)})?\n\nHệ thống sẽ lưu Biên bản Kiểm thực Bước 1 (Mẫu số 1 - QĐ 1246/QĐ-BYT), cập nhật tồn kho / ca Bếp${syncAccountingOrder ? ' và đồng bộ sang Sổ chi Kế toán.' : '.'}`,
      confirmText: 'Xác nhận nghiệm thu',
      tone: 'info'
    });
    if (!confirmed) return;

    setSubmitting(true);
    try {
      const res = await receiveDailyProcurementBatch({
        serviceDate: activeDate,
        syncAccountingOrder,
        deliveryNoteCode: deliveryNoteCode.trim(),
        step1Check,
        items: itemsPayload
      });
      setDeliveryNoteCode('');
      emitFeedback('success', res.data?.message || 'Đã nghiệm thu nhận hàng thực phẩm thành công.');
      await loadPlan();
      if (typeof onReceived === 'function') onReceived();
    } catch (err) {
      emitFeedback(
        'error',
        err.response?.data?.message || 'Không thể nghiệm thu lô hàng thực phẩm lúc này.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const renderChannelTable = (variant, title, subtitle, textColor, items) => {
    if (!items.length) return null;
    const suppliers = plan?.suppliers || [];

    return (
      <div className={`ksc-channel-card ksc-channel-card--${variant}`}>
        <div className="ksc-channel-header">
          <div>
            <strong style={{ color: textColor, fontSize: 14.5 }}>{title}</strong>
            <div style={{ fontSize: 12.5, color: '#475569' }}>{subtitle}</div>
          </div>
          <span
            style={{
              padding: '4px 10px',
              borderRadius: 999,
              background: '#FFFFFF',
              color: textColor,
              fontWeight: 800,
              fontSize: 12,
              border: '1px solid #CBD5E1'
            }}
          >
            {items.filter((i) => i.shortageQuantity > 0).length}/{items.length} mặt hàng cần mua thêm
          </span>
        </div>

        <div className="finance-table-wrap">
          <table className="finance-table ksc-responsive-table" style={{ margin: 0 }}>
            <thead>
              <tr>
                {canReceiveForDate && <th style={{ width: 42 }}>Mua</th>}
                <th>Nguyên liệu &amp; Món dùng</th>
                <th>Cần nấu</th>
                <th>Tồn kho</th>
                <th>Thiếu</th>
                {canReceiveForDate && <th>SL Đặt / Nhập</th>}
                {canReceiveForDate && <th>Đơn giá (đ)</th>}
                <th>Đối tác NCC (Kiểm soát VSATTP)</th>
                <th>Luồng điều phối sau nghiệm thu</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const key = String(item.ingredientId);
                const line = draftLines[key] || {};
                const isShort = Number(item.shortageQuantity) > 0;
                return (
                  <tr
                    key={key}
                    style={{
                      background: line.selected ? '#F8FAFC' : undefined
                    }}
                  >
                    {canReceiveForDate && (
                      <td data-label="Chọn nghiệm thu">
                        <input
                          type="checkbox"
                          checked={Boolean(line.selected)}
                          onChange={(e) => updateLine(key, { selected: e.target.checked })}
                          style={{ width: 19, height: 19, accentColor: '#059669' }}
                          aria-label={`Chọn mua ${item.ingredientName}`}
                        />
                      </td>
                    )}
                    <td data-label="Nguyên liệu & Món">
                      <div>
                        <div style={{ fontWeight: 800, fontSize: 15, color: '#0F172A' }}>{item.ingredientName}</div>
                        <div style={{ fontSize: 13.5, color: '#334155', fontWeight: 500 }}>
                          {item.storageTypeLabelVi} (Lưu ≤ {item.maxStorageDays} ngày) · Món:{' '}
                          {(item.usedInDishes || []).slice(0, 3).join(', ')}
                        </div>
                      </div>
                    </td>
                    <td data-label="Định lượng cần nấu" style={{ fontWeight: 800, fontSize: 14.5, color: '#0F172A' }}>
                      {item.requiredQuantity} {item.unitVi}
                    </td>
                    <td data-label="Tồn kho còn hạn" style={{ fontSize: 14.5, color: '#0F172A', fontWeight: 600 }}>
                      {item.availableStockQuantity} {item.unitVi}
                      {Number(item.reservedForEarlierDaysQuantity) > 0 && (
                        <div style={{ fontSize: 11.8, color: '#92400E', fontWeight: 600 }}>
                          Đã giữ {item.reservedForEarlierDaysQuantity} {item.unitVi} cho ngày trước
                        </div>
                      )}
                    </td>
                    <td
                      data-label="Trạng thái thiếu/đủ"
                      style={{
                        fontWeight: 800,
                        fontSize: 14.5,
                        color: isShort ? '#B91C1C' : '#14532D'
                      }}
                    >
                      {isShort ? `Thiếu ${item.shortageQuantity} ${item.unitVi}` : 'Đủ kho'}
                    </td>

                    {canReceiveForDate && (
                      <td data-label="Số lượng đặt / nhập">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <input
                            type="number"
                            className="ksc-input"
                            min="0.01"
                            step="any"
                            aria-label={`Số lượng nhập ${item.ingredientName}`}
                            value={line.quantity ?? ''}
                            onChange={(e) =>
                              updateLine(key, {
                                quantity: e.target.value,
                                selected: Number(e.target.value) > 0 ? true : line.selected
                              })
                            }
                            style={{ width: 88 }}
                          />
                          <small style={{ color: '#475569', fontWeight: 700 }}>{item.unitVi}</small>
                        </div>
                      </td>
                    )}

                    {canReceiveForDate && (
                      <td data-label="Đơn giá (VNĐ)">
                        <CurrencyInput
                          className="ksc-input"
                          min={0}
                          aria-label={`Đơn giá ${item.ingredientName}`}
                          value={line.costPerUnit ?? 0}
                          onChange={(e) => updateLine(key, { costPerUnit: e.target.value })}
                          style={{ width: 118 }}
                        />
                      </td>
                    )}

                    <td data-label="Đối tác NCC (VSATTP)">
                      {canReceiveForDate ? (() => {
                        const mustUseCertified =
                          requiresCertifiedVsattpSupplier(item, variant) ||
                          (line.dispatchMode === 'direct_kitchen' && activeDate === todayKey);
                        const currentSupVal =
                          mustUseCertified && line.supplierId === '__manual__'
                            ? ''
                            : line.supplierId || '';
                        const hasEligibleSup = suppliers.some(
                          (sup) => sup.vsattpCompliance?.isEligibleForImport !== false
                        );
                        return (
                          <div style={{ display: 'grid', gap: 6, minWidth: 195 }}>
                            <select
                              className="ksc-select"
                              aria-label={`Nhà cung cấp cho ${item.ingredientName}`}
                              value={currentSupVal}
                              onChange={(e) => updateLine(key, { supplierId: e.target.value })}
                            >
                              <option value="">-- Chọn NCC đạt VSATTP --</option>
                              {suppliers.map((sup) => {
                                const eligible = sup.vsattpCompliance?.isEligibleForImport !== false;
                                return (
                                  <option key={sup._id} value={sup._id} disabled={!eligible}>
                                    {eligible ? '[Đạt VSATTP]' : '[Khóa]'} [{sup.code}] {sup.name}
                                  </option>
                                );
                              })}
                              {!mustUseCertified && (
                                <option value="__manual__">+ Nhập tên NCC lẻ...</option>
                              )}
                            </select>
                            {!mustUseCertified && line.supplierId === '__manual__' && (
                              <input
                                type="text"
                                className="ksc-input"
                                placeholder="Nhập tên đơn vị giao hàng..."
                                value={line.manualSupplierName || ''}
                                onChange={(e) =>
                                  updateLine(key, { manualSupplierName: e.target.value })
                                }
                              />
                            )}
                            {mustUseCertified && !hasEligibleSup && (
                              <small style={{ color: '#B91C1C', fontWeight: 700, fontSize: 11.8 }}>
                                Bắt buộc có NCC còn hạn VSATTP (thêm tại mục Đối tác VSATTP)
                              </small>
                            )}
                          </div>
                        );
                      })() : (
                        <span style={{ fontSize: 12.5 }}>
                          {item.suggestedSupplierName || (item.isSupplierMissing ? 'Chưa có NCC đúng nhóm hàng' : 'Theo đối tác chuẩn')}
                        </span>
                      )}
                    </td>

                    <td data-label="Luồng điều phối">
                      {canReceiveForDate ? (
                        <select
                          className="ksc-select"
                          aria-label={`Luồng điều phối ${item.ingredientName}`}
                          value={
                            activeDate !== todayKey && line.dispatchMode === 'direct_kitchen'
                              ? 'warehouse_standard'
                              : line.dispatchMode || 'warehouse_standard'
                          }
                          onChange={(e) => updateLine(key, { dispatchMode: e.target.value })}
                          style={{
                            fontWeight: 700,
                            color:
                              line.dispatchMode === 'direct_kitchen' && activeDate === todayKey
                                ? '#9A3412'
                                : line.dispatchMode === 'warehouse_frozen'
                                  ? '#1D4ED8'
                                  : '#065F46'
                          }}
                        >
                          {activeDate === todayKey && (
                            <option value="direct_kitchen">
                              Đồ tươi → Đưa thẳng vào Bếp nấu hôm nay
                            </option>
                          )}
                          <option value="warehouse_standard">
                            Nhập Kho Mát / Kho Khô (Xuất FEFO)
                          </option>
                          <option value="warehouse_frozen">
                            Cấp đông trữ lạnh (-18°C · Kho Lạnh)
                          </option>
                        </select>
                      ) : (
                        <span style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>
                          {item.defaultDestination === 'direct_kitchen_use' && activeDate === todayKey
                            ? 'Đưa thẳng vào Bếp'
                            : 'Nhập Kho Lạnh / Khô'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <section className="content-card ksc-stack" style={{ padding: '20px 24px' }}>
      {/* Header & chọn ngày đi chợ */}
      <div className="ksc-toolbar">
        <div>
          <p className="card-kicker" style={{ margin: '0 0 4px' }}>
            CHUỖI CUNG ỨNG ĐẦU VÀO BẾP · ĐI CHỢ THEO NGÀY
          </p>
          <h2 style={{ margin: '0 0 4px' }}>
            Dự trù &amp; Nghiệm thu Nguyên liệu Ngày {formatDateVi(activeDate)}
          </h2>
          <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>
            Thực đơn công bố × Sĩ số ăn thực tế − Tồn kho còn hạn (đã tách khay dị ứng &amp; trừ cắt suất).
          </p>
        </div>

        <div className="ksc-no-print" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          {!externalDate && (
            <>
              <button
                type="button"
                className={`button ${activeDate === todayKey ? 'button-primary' : 'button-secondary'}`}
                onClick={() => setInternalDate(todayKey)}
              >
                Hôm nay ({formatDateVi(todayKey)})
              </button>
              <button
                type="button"
                className={`button ${activeDate === tomorrowKey ? 'button-primary' : 'button-secondary'}`}
                onClick={() => setInternalDate(tomorrowKey)}
              >
                Đi chợ Ngày mai ({formatDateVi(tomorrowKey)})
              </button>
              <DatePickerInput
                className="ksc-input"
                aria-label="Chọn ngày đi chợ"
                value={activeDate}
                onChange={(e) => e.target.value && setInternalDate(e.target.value)}
              />
            </>
          )}
          <Link className="button button-secondary" to="/nutrition?tab=suppliers">
            <Icon name="shieldCheck" size={16} /> Đối tác VSATTP
          </Link>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => void loadPlan()}
            disabled={loading}
          >
            <Icon name="refresh" size={15} /> Tính lại
          </button>
        </div>
      </div>

      {isPastDate && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 10,
            background: '#F1F5F9',
            border: '1px solid #94A3B8',
            color: '#0F172A',
            fontSize: 14.5,
            fontWeight: 700
          }}
        >
          Ngày phục vụ {formatDateVi(activeDate)} đã qua — Đang ở chế độ tra cứu &amp; in phiếu đối chiếu (không cho phép nghiệm thu lùi ngày).
        </div>
      )}

      {banner.text && (
        <div
          className={`nt-feedback-banner ${
            banner.type === 'success'
              ? 'is-success'
              : banner.type === 'warning'
                ? 'is-warning'
                : 'is-error'
          }`}
          role={banner.type === 'error' ? 'alert' : 'status'}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner({ type: '', text: '' })} aria-label="Đóng thông báo">
            ✕
          </button>
        </div>
      )}

      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="finance-empty-box">
          <strong>Đang đối chiếu Thực đơn tuần, Khay thay thế dị ứng, Sĩ số từng bữa, Tồn kho FEFO và Đối tác VSATTP...</strong>
        </div>
      ) : plan ? (
        <>
          {/* Thanh lọc 2 nhánh theo sơ đồ bảng trắng */}
          <div
            className="ksc-toolbar ksc-no-print"
            style={{
              padding: '10px 14px',
              borderRadius: 10,
              background: '#F8FAFC',
              border: '1px solid #E2E8F0'
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                className={`finance-filter-pill ${channelTab === 'all' ? 'is-active' : ''}`}
                onClick={() => setChannelTab('all')}
              >
                Tất cả nguyên liệu ({allItems.length})
              </button>
              <button
                type="button"
                className={`finance-filter-pill ${channelTab === 'fresh_daily' ? 'is-active' : ''}`}
                onClick={() => setChannelTab('fresh_daily')}
              >
                <Icon name="leaf" size={15} /> Nhánh 1: Đồ tươi theo ngày → Vào Bếp ({plan.freshDailyItems?.length || 0})
              </button>
              <button
                type="button"
                className={`finance-filter-pill ${channelTab === 'cold_and_dry_storage' ? 'is-active' : ''}`}
                onClick={() => setChannelTab('cold_and_dry_storage')}
              >
                <Icon name="snowflake" size={15} /> Nhánh 2: Đồ lạnh trữ đông &amp; Đồ khô → Vào Kho ({plan.coldAndDryStorageItems?.length || 0})
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {canReceiveForDate && allItems.length > 0 && (
                <button type="button" className="button button-secondary" onClick={selectAllShortages}>
                  Chọn các mặt hàng thiếu
                </button>
              )}
              {allItems.length > 0 && (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={handlePrintSupplierOrderSheet}
                >
                  <Icon name="print" size={16} /> In Phiếu đặt hàng &amp; Mẫu số 1
                </button>
              )}
            </div>
          </div>

          {plan.missingMenus?.length > 0 && (
            <div
              style={{
                padding: '12px 15px',
                borderRadius: 10,
                background: '#FEF3C7',
                border: '1.5px solid #F59E0B',
                color: '#78350F',
                fontSize: 14.5
              }}
            >
              Chưa có thực đơn tuần đã công bố cho lớp: <strong>{plan.missingMenus.join(', ')}</strong>. Hãy phê duyệt thực đơn tuần để tính đủ 100% nguyên liệu toàn trường.
            </div>
          )}

          {plan.stockReservation?.reservedForDates?.length > 0 && (
            <div style={{ padding: '10px 14px', borderRadius: 10, background: '#EFF6FF', border: '1.5px solid #93C5FD', color: '#1E3A8A', fontSize: 13.5 }}>
              Tồn kho đã trừ phần giữ chỗ cho các ngày phục vụ trước: <strong>{plan.stockReservation.reservedForDates.map(formatDateVi).join(', ')}</strong>.
            </div>
          )}

          {plan.costEstimate?.isOverMealBudget && (
            <div style={{ padding: '10px 14px', borderRadius: 10, background: '#FEF2F2', border: '1.5px solid #FCA5A5', color: '#7F1D1D', fontSize: 13.5 }}>
              Dự toán nguyên liệu {plan.costEstimate.estimatedIngredientCost.toLocaleString('vi-VN')}đ VƯỢT định mức tiền ăn {plan.costEstimate.totalMealRevenueBudget.toLocaleString('vi-VN')}đ của ngày (theo Biểu phí tháng {plan.costEstimate.mealRatePeriod}). Hãy điều chỉnh thực đơn hoặc định lượng trước khi đặt hàng.
            </div>
          )}
          {plan.costEstimate?.mealRateSource === 'not_configured' && (
            <div style={{ padding: '10px 14px', borderRadius: 10, background: '#FFFBEB', border: '1.5px solid #FCD34D', color: '#78350F', fontSize: 13.5 }}>
              Chưa cấu hình tiền ăn trong Biểu phí tháng {plan.costEstimate.mealRatePeriod}: chưa thể so dự toán {plan.costEstimate.estimatedIngredientCost.toLocaleString('vi-VN')}đ với định mức.
            </div>
          )}
          {plan.unlinkedReplacementTrays?.length > 0 && (
            <div style={{ padding: '10px 14px', borderRadius: 10, background: '#FEF2F2', border: '1.5px solid #FCA5A5', color: '#7F1D1D', fontSize: 13.5 }}>
              Có {plan.unlinkedReplacementTrays.reduce((s, t) => s + t.trayCount, 0)} khay dị ứng chưa gắn món thay thế cụ thể (lớp {[...new Set(plan.unlinkedReplacementTrays.map((t) => t.className))].join(', ')}): đã trừ suất món gốc nhưng CHƯA tính nguyên liệu món thay thế. Hãy chọn món thay thế trong thực đơn.
            </div>
          )}

          {allItems.length === 0 ? (
            <div className="finance-empty-box">
              <strong>Chưa có định lượng nguyên liệu cần đi chợ cho ngày {formatDateVi(activeDate)}</strong>
              <p>
                Hãy kiểm tra Thực đơn tuần đã được Ban Giám hiệu phê duyệt công bố và các món ăn đã khai báo định lượng nguyên liệu.
              </p>
            </div>
          ) : (
            <div className="ksc-stack">
              {renderChannelTable(
                'fresh',
                'NHÁNH 1: ĐỒ TƯƠI THEO NGÀY → ĐƯA THẲNG VÀO BẾP',
                activeDate === todayKey
                  ? 'Ghi lô truy xuất, Sổ Kiểm thực Bước 1 và xuất thẳng lượng nấu hôm nay vào ca Bếp.'
                  : 'Chuẩn bị trước cho ca bếp tới: bảo quản tủ mát (0–4°C) hoặc cấp đông (-18°C).',
                '#9A3412',
                visibleFreshItems
              )}

              {renderChannelTable(
                'storage',
                'NHÁNH 2: ĐỒ LẠNH & ĐỒ KHÔ → NHẬP KHO XUẤT FEFO',
                'Nhập lưu trữ vào Kho Đồ lạnh / Kho Đồ khô theo hạn bảo quản để xuất dần FEFO.',
                '#1E3A8A',
                visibleStorageItems
              )}
            </div>
          )}

          {/* Thanh chốt Nghiệm thu 1 chạm, Kiểm thực Bước 1 (Mẫu số 1 QĐ 1246/QĐ-BYT) & Đồng bộ Kế toán */}
          {canReceiveForDate && allItems.length > 0 && (
            <div className="ksc-receipt-footer">
              <div className="ksc-step1-checks">
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14, color: '#14532D' }}>
                  <Icon name="clipboardCheck" size={17} />
                  <span>Kiểm thực Bước 1 (Mẫu số 1 - QĐ 1246/QĐ-BYT):</span>
                </strong>
                <label className="ksc-check-pill">
                  <input
                    type="checkbox"
                    checked={step1Check.sourceVerified}
                    onChange={(e) =>
                      setStep1Check((prev) => ({ ...prev, sourceVerified: e.target.checked }))
                    }
                  />
                  <span>Nguồn gốc &amp; GCN VSATTP hợp lệ</span>
                </label>
                <label className="ksc-check-pill">
                  <input
                    type="checkbox"
                    checked={step1Check.packagingPassed}
                    onChange={(e) =>
                      setStep1Check((prev) => ({ ...prev, packagingPassed: e.target.checked }))
                    }
                  />
                  <span>Bao bì / nhãn mác nguyên vẹn</span>
                </label>
                <label className="ksc-check-pill">
                  <input
                    type="checkbox"
                    checked={step1Check.sensoryPassed}
                    onChange={(e) =>
                      setStep1Check((prev) => ({ ...prev, sensoryPassed: e.target.checked }))
                    }
                  />
                  <span>Cảm quan tươi mới, không ôi dập</span>
                </label>
                <input
                  type="text"
                  className="ksc-input"
                  placeholder="Số HĐ / Phiếu giao NCC (tùy chọn)..."
                  value={deliveryNoteCode}
                  onChange={(e) => setDeliveryNoteCode(e.target.value)}
                  style={{ flex: 1, minWidth: 210, minHeight: 36 }}
                />
              </div>

              <div className="ksc-receipt-main">
                <div>
                  <div style={{ fontWeight: 800, color: '#065F46', fontSize: 14.5 }}>
                    Đã chọn {selectedSummary.selectedCount} mặt hàng ({selectedSummary.directKitchenCount} đồ tươi vào Bếp ·{' '}
                    {selectedSummary.warehouseCount} lô vào Kho Lạnh/Khô) — Dự kiến:{' '}
                    <span style={{ color: '#047857', fontSize: 16 }}>
                      {formatVnd(selectedSummary.totalCost)}
                    </span>
                  </div>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      marginTop: 5,
                      fontSize: 12.5,
                      color: '#166534',
                      cursor: 'pointer'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={syncAccountingOrder}
                      onChange={(e) => setSyncAccountingOrder(e.target.checked)}
                      style={{ width: 17, height: 17, accentColor: '#059669' }}
                    />
                    <span>
                      Tự động lập Đơn mua thực phẩm đã giao sang <strong>Sổ chi Kế toán (/accounting/expenses)</strong>
                    </span>
                  </label>
                </div>

                <button
                  type="button"
                  className="button button-primary"
                  disabled={submitting || selectedSummary.selectedCount === 0 || !allStep1Passed}
                  onClick={handleReceiveBatch}
                >
                  {submitting ? 'Đang nghiệm thu...' : '✓ Nghiệm thu & Nhập kho'}
                </button>
              </div>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
