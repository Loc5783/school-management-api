/**
 * Thanh điều phối Báo Bếp & Cắt Suất Trước 1 Ngày dành cho Cô giáo chủ nhiệm (và BGH)
 * dùng chung trên cả màn hình Điểm danh lớp (`/attendance/class/:classroomId`) và trang Thực đơn (`/nutrition`).
 *
 * Hiển thị rõ ràng:
 * - Sĩ số đi học -> Tổng suất Bếp nấu = Suất thường + Khay thay thế dị ứng (chỉ tách ngày trúng món)
 * - Nhãn trạng thái "Giáo viên đã chốt chính thức" + thông báo Toast xác nhận (GV-02)
 * - Danh sách trực tiếp các Phiếu báo cắt suất đã đăng ký của lớp & Nút "Hủy phiếu cắt suất" (GV-12)
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import ClassMealCancellationModal from './ClassMealCancellationModal';
import { confirmAction } from '../utils/confirmDialog';
import {
  cancelMealCancellation,
  confirmMorningClassMealReport,
  confirmReceivedServings,
  getDailyServingPlan,
  getMealCancellations,
  getMealServingOperations
} from '../api/nutrition';

const MEAL_LABELS = {
  breakfast: 'Bữa sáng',
  morningSnack: 'Phụ sáng',
  lunch: 'Bữa trưa chính',
  afternoonSnack: 'Xế chiều'
};

const getTodayVn = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

const formatTimeVN = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const formatDateVN = (ymd) => {
  if (!ymd) return '—';
  const [y, m, d] = String(ymd).slice(0, 10).split('-');
  if (!y || !m || !d) return ymd;
  return `${d}/${m}/${y}`;
};

export default function ClassKitchenReportBar({
  classroomId,
  className = '',
  dateKey,
  students = [],
  userRole = 'teacher',
  refreshSignal = 0,
  onFeedback,
  onCancellationChanged,
  onPlanSynced
}) {
  const todayVn = getTodayVn();
  const effectiveDate = dateKey || todayVn;
  const isToday = effectiveDate === todayVn;
  const [classPlan, setClassPlan] = useState(null);
  const [servingRecord, setServingRecord] = useState(null);
  const [receivingMeals, setReceivingMeals] = useState(false);
  const [registeredCancellations, setRegisteredCancellations] = useState([]);
  const [loading, setLoading] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [cancellingId, setCancellingId] = useState('');
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [localNotice, setLocalNotice] = useState(null);
  const [toast, setToast] = useState(null);

  const triggerToast = useCallback((type, text) => {
    if (!text) return;
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const onPlanSyncedRef = useRef(onPlanSynced);
  useEffect(() => {
    onPlanSyncedRef.current = onPlanSynced;
  }, [onPlanSynced]);

  const loadPlanAndCancellations = useCallback(async () => {
    if (!classroomId) return;
    setLoading(true);
    try {
      const minStartDate = effectiveDate < todayVn ? effectiveDate : todayVn;
      const [planRes, cancelRes, opsRes] = await Promise.all([
        getDailyServingPlan(effectiveDate),
        getMealCancellations({
          classroomId,
          startDate: minStartDate
        }).catch(() => ({ data: { data: [] } })),
        getMealServingOperations(effectiveDate).catch(() => ({ data: { data: [] } }))
      ]);

      const breakdown = planRes.data?.data?.classBreakdown || [];
      const matched = breakdown.find((c) => String(c.classroomId) === String(classroomId)) || null;
      setClassPlan(matched);
      onPlanSyncedRef.current?.(matched);

      const opsList = Array.isArray(opsRes.data?.data) ? opsRes.data.data : [];
      setServingRecord(opsList.find((r) => String(r.classroomId) === String(classroomId)) || null);

      const rawList = Array.isArray(cancelRes.data?.data) ? cancelRes.data.data : [];
      const activeOrUpcoming = rawList
        .filter((item) => item.status !== 'cancelled')
        .sort((a, b) => String(a.targetDateKey || '').localeCompare(String(b.targetDateKey || '')));
      setRegisteredCancellations(activeOrUpcoming);
    } catch {
      setClassPlan(null);
    } finally {
      setLoading(false);
    }
  }, [classroomId, effectiveDate, todayVn]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadPlanAndCancellations();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadPlanAndCancellations, refreshSignal]);

  useEffect(() => {
    if (!isToday) return undefined;
    const onLive = (evt) => {
      if (evt?.detail?.type === 'KITCHEN_SERVING_SYNC') {
        void loadPlanAndCancellations();
      }
    };
    window.addEventListener('kindexa:campus-live-event', onLive);
    return () => window.removeEventListener('kindexa:campus-live-event', onLive);
  }, [isToday, loadPlanAndCancellations]);

  const handleConfirmClassReceivedMeals = async () => {
    if (!classroomId || !servingRecord?.deliveredCount || receivingMeals) return;
    setReceivingMeals(true);
    setLocalNotice(null);
    try {
      await confirmReceivedServings(classroomId, {
        date: effectiveDate,
        count: Number(servingRecord.deliveredCount),
        note: ''
      });
      await loadPlanAndCancellations();
      const msg = `Lớp đã ký nhận đủ ${servingRecord.deliveredCount} suất ăn từ Bếp thành công!`;
      setLocalNotice({ type: 'success', text: msg });
      triggerToast('success', msg);
      onFeedback?.('success', msg);
    } catch (err) {
      const errMsg = err.response?.data?.message || 'Không thể xác nhận nhận suất ăn.';
      setLocalNotice({ type: 'error', text: errMsg });
      triggerToast('error', errMsg);
      onFeedback?.('error', errMsg);
    } finally {
      setReceivingMeals(false);
    }
  };

  const handleConfirmMorningReport = async () => {
    if (!classroomId || reporting) return;
    setReporting(true);
    setLocalNotice(null);
    try {
      const res = await confirmMorningClassMealReport(classroomId, { date: effectiveDate });
      if (res.data?.classPlan) {
        setClassPlan(res.data.classPlan);
      } else {
        await loadPlanAndCancellations();
      }
      const msg = res.data?.message || 'Giáo viên đã chốt chính thức sĩ số báo Bếp sáng nay thành công!';
      setLocalNotice({ type: 'success', text: msg });
      triggerToast('success', msg);
      onFeedback?.('success', msg);
    } catch (err) {
      const errMsg = err.response?.data?.message || 'Không thể chốt báo Bếp lúc này.';
      setLocalNotice({ type: 'error', text: errMsg });
      triggerToast('error', errMsg);
      onFeedback?.('error', errMsg);
    } finally {
      setReporting(false);
    }
  };

  const handleCancelRegisteredSlip = async (item) => {
    if (!item?._id || cancellingId) return;
    const confirmed = await confirmAction(
      `Xác nhận hủy phiếu báo cắt suất "${item.title}" áp dụng ngày ${formatDateVN(item.targetDateKey)}? Số suất ăn sẽ được khôi phục lại cho Bếp bán trú.`
    );
    if (!confirmed) return;

    setCancellingId(String(item._id));
    setLocalNotice(null);
    try {
      const res = await cancelMealCancellation(item._id);
      const msg = res.data?.message || 'Đã hủy phiếu báo cắt suất và khôi phục lại số suất nấu cho Bếp.';
      await loadPlanAndCancellations();
      setLocalNotice({ type: 'success', text: msg });
      triggerToast('success', msg);
      onFeedback?.('success', msg);
      onCancellationChanged?.();
    } catch (err) {
      const errMsg = err.response?.data?.message || 'Không thể hủy phiếu báo cắt suất.';
      setLocalNotice({ type: 'error', text: errMsg });
      triggerToast('error', errMsg);
      onFeedback?.('error', errMsg);
    } finally {
      setCancellingId('');
    }
  };

  if (!classroomId) return null;

  const report = classPlan?.morningReport || {};
  const isConfirmed = report.status === 'teacher_confirmed';
  const isAutoLocked = report.status === 'auto_locked_0830';
  const lateAdditions = report.lateAdditionsCount || 0;
  const activeCancellations = classPlan?.activeCancellations || [];
  const pendingCancellations = classPlan?.pendingCancellations || [];
  const allergyTrays = classPlan?.activeAllergyTraysToday || [];
  const bringOwnStudents = classPlan?.bringOwnMealStudents || [];
  const canManageCancellation = ['admin', 'principal', 'chef', 'teacher'].includes(userRole);

  return (
    <>
      {toast &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="status"
            aria-live="polite"
            style={{
              position: 'fixed',
              top: 20,
              right: 20,
              zIndex: 9999,
              maxWidth: 440,
              padding: '12px 16px',
              borderRadius: 12,
              background: toast.type === 'error' ? '#991B1B' : '#065F46',
              color: '#FFFFFF',
              boxShadow: '0 14px 34px rgba(15, 23, 42, 0.25)',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontSize: 13.5,
              fontWeight: 700
            }}
          >
            <Icon name={toast.type === 'error' ? 'alertCircle' : 'checkCircle'} size={18} />
            <span style={{ flex: 1 }}>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              style={{
                border: 'none',
                background: 'transparent',
                color: '#E2E8F0',
                fontWeight: 800,
                cursor: 'pointer',
                fontSize: 15
              }}
              aria-label="Đóng thông báo"
            >
              ✕
            </button>
          </div>,
          document.body
        )}

      <section
        aria-label="Thanh báo suất ăn cho Bếp và báo cắt suất liên hoan"
        style={{
          marginBottom: 10,
          padding: '8px 14px',
          borderRadius: 12,
          background: 'linear-gradient(180deg, #FFFDF7 0%, #F6FBE9 100%)',
          border: '1.5px solid #CBE5AE',
          display: 'grid',
          gap: 7
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14, color: '#14532D' }}>
              <Icon name="utensils" size={15} />
              <span>Báo Bếp {classPlan?.className || className || 'Lớp'}:</span>
            </strong>

            {loading && !classPlan ? (
              <span style={{ fontSize: 13, color: '#64748B' }}>Đang đồng bộ số suất...</span>
            ) : classPlan ? (
              <>
                <span
                  style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    background: '#1E6A34',
                    color: '#FFFFFF',
                    fontWeight: 800,
                    fontSize: 13
                  }}
                >
                  Bếp nấu: {classPlan.recommendedServings} suất
                </span>
                <span
                  style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    background: '#FFFFFF',
                    border: '1px solid #BBF7D0',
                    color: '#166534',
                    fontWeight: 700,
                    fontSize: 12.5
                  }}
                >
                  {classPlan.standardServingsCount} suất thường
                </span>
                {isConfirmed && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '4px 11px',
                      borderRadius: 999,
                      background: '#DCFCE7',
                      border: '1.5px solid #22C55E',
                      color: '#14532D',
                      fontWeight: 800,
                      fontSize: 12.5
                    }}
                  >
                    <Icon name="checkCircle" size={14} />
                    <span>
                      Giáo viên đã chốt chính thức{report.reportedAt ? ` (${formatTimeVN(report.reportedAt)})` : ''}
                    </span>
                  </span>
                )}
                {classPlan.allergyTraysCount > 0 && (
                  <span
                    style={{
                      padding: '4px 10px',
                      borderRadius: 999,
                      background: '#FEF3C7',
                      border: '1px solid #FCD34D',
                      color: '#92400E',
                      fontWeight: 800,
                      fontSize: 12.5
                    }}
                    title={allergyTrays.map((t) => `${t.studentName}: ${t.summaryText}`).join(' | ')}
                  >
                    {classPlan.allergyTraysCount} khay thay thế dị ứng
                  </span>
                )}
                {classPlan.excludedServingsCount > 0 && (
                  <span
                    style={{
                      padding: '4px 10px',
                      borderRadius: 999,
                      background: '#FCE7F3',
                      border: '1px solid #F9A8D4',
                      color: '#9D174D',
                      fontWeight: 800,
                      fontSize: 12.5
                    }}
                  >
                    Đã trừ {classPlan.excludedServingsCount} suất (
                    {classPlan.cancelledByEventCount > 0 ? `${classPlan.cancelledByEventCount} cắt liên hoan` : ''}
                    {classPlan.cancelledByEventCount > 0 && classPlan.bringOwnMealCount > 0 ? ' · ' : ''}
                    {classPlan.bringOwnMealCount > 0 ? `${classPlan.bringOwnMealCount} tự mang đồ ăn` : ''})
                  </span>
                )}
                {classPlan.unmarkedCount > 0 && isToday && (
                  <span style={{ fontSize: 12.5, color: '#B45309', fontWeight: 700 }}>
                    (Còn {classPlan.unmarkedCount} bé chưa điểm danh)
                  </span>
                )}
              </>
            ) : null}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            {isToday && servingRecord?.deliveredAt && !servingRecord?.receivedAt && userRole === 'teacher' && (
              <button
                type="button"
                className="button button-primary"
                style={{ minHeight: 40, padding: '0 14px', fontSize: 13.5 }}
                disabled={receivingMeals}
                onClick={handleConfirmClassReceivedMeals}
              >
                <Icon name="check" size={15} />
                {receivingMeals
                  ? 'Đang xác nhận...'
                  : `Lớp ký nhận đủ ${servingRecord.deliveredCount} suất Bếp giao`}
              </button>
            )}
            {servingRecord?.receivedAt && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '5px 11px',
                  borderRadius: 999,
                  background: '#EAF7DC',
                  border: '1.5px solid #1E6F36',
                  color: '#143321',
                  fontWeight: 800,
                  fontSize: 12.5
                }}
              >
                <Icon name="checkCircle" size={14} /> Đã nhận {servingRecord.receivedCount} suất từ Bếp
              </span>
            )}
            {isToday && !servingRecord?.deliveredAt && ['admin', 'principal', 'teacher'].includes(userRole) && (
              <button
                type="button"
                className={`button ${isConfirmed && lateAdditions === 0 ? 'button-secondary' : 'button-primary'}`}
                style={{ minHeight: 38, padding: '0 13px', fontSize: 13 }}
                disabled={reporting}
                onClick={handleConfirmMorningReport}
              >
                {reporting
                  ? 'Đang gửi Bếp...'
                  : isConfirmed && lateAdditions > 0
                    ? `Báo bổ sung +${lateAdditions} bé đi muộn`
                    : isConfirmed
                      ? `Đã chốt Bếp (${formatTimeVN(report.reportedAt)}) — Cập nhật lại`
                      : 'Chốt sớm báo Bếp sáng nay'}
              </button>
            )}

            {canManageCancellation && (
              <button
                type="button"
                className="button button-secondary"
                style={{
                  minHeight: 36,
                  padding: '0 13px',
                  fontSize: 13,
                  borderColor: '#D97706',
                  background: '#FFFBEB',
                  color: '#92400E',
                  fontWeight: 800
                }}
                onClick={() => setCancelModalOpen(true)}
              >
                <Icon name="calendar" size={14} /> Báo cắt suất ngày tới (Liên hoan)
                {registeredCancellations.length > 0 && (
                  <span
                    style={{
                      marginLeft: 6,
                      padding: '1px 7px',
                      borderRadius: 999,
                      background: '#D97706',
                      color: '#FFFFFF',
                      fontSize: 11.5,
                      fontWeight: 800
                    }}
                  >
                    {registeredCancellations.length}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Hiển thị thông báo kết quả chốt báo Bếp / hủy phiếu cắt suất trực tiếp trên thanh */}
        {localNotice && (
          <div
            role="status"
            style={{
              padding: '7px 12px',
              borderRadius: 10,
              fontSize: 13,
              fontWeight: 700,
              background: localNotice.type === 'error' ? '#FEF2F2' : '#ECFDF5',
              border: `1px solid ${localNotice.type === 'error' ? '#FECACA' : '#86EFAC'}`,
              color: localNotice.type === 'error' ? '#991B1B' : '#166534'
            }}
          >
            {localNotice.text}
          </div>
        )}

        {/* Hiển thị dòng nhắc tự động chốt 08:30, trạng thái Giáo viên đã chốt chính thức hoặc chi tiết khay riêng */}
        {(isConfirmed || isAutoLocked || lateAdditions > 0 || allergyTrays.length > 0 || bringOwnStudents.length > 0 || activeCancellations.length > 0 || pendingCancellations.length > 0) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 12.5, color: '#334155' }}>
            {isConfirmed && lateAdditions === 0 && (
              <span style={{ color: '#15803D', fontWeight: 700 }}>
                Trạng thái: Giáo viên đã chốt chính thức sĩ số báo Bếp{report.reportedAt ? ` lúc ${formatTimeVN(report.reportedAt)}` : ''}.
              </span>
            )}
            {isAutoLocked && !isConfirmed && (
              <span style={{ color: '#B45309', fontWeight: 700 }}>
                Đã qua 08:30 sáng: Bếp đang tạm lấy tự động theo số trẻ đã điểm danh ({classPlan?.recommendedServings || 0} suất). Hãy bấm &ldquo;Chốt sĩ số báo Bếp&rdquo; để xác nhận chính thức.
              </span>
            )}
            {lateAdditions > 0 && (
              <span style={{ color: '#C2410C', fontWeight: 800 }}>
                Phát sinh +{lateAdditions} trẻ đến muộn sau lúc chốt Bếp (
                {(report.lateAdditionStudents || []).map((s) => s.studentName).join(', ')}) — Bấm nút cam ở trên để báo bổ sung suất!
              </span>
            )}
            {allergyTrays.length > 0 && (
              <span>
                <strong>Khay thay thế Bếp làm riêng hôm nay:</strong>{' '}
                {allergyTrays.map((t) => `${t.studentName} (${t.summaryText})`).join(' · ')}
              </span>
            )}
            {bringOwnStudents.length > 0 && (
              <span>
                <strong>Bé tự mang đồ ăn gia đình (đã cắt suất Bếp):</strong>{' '}
                {bringOwnStudents.map((b) => b.studentName).join(', ')}
              </span>
            )}
          </div>
        )}

        {/* Danh sách các Phiếu báo cắt suất đã đăng ký thu gọn gọn gàng để không che danh sách học sinh */}
        {registeredCancellations.length > 0 && (
          <details
            style={{
              padding: '8px 12px',
              borderRadius: 11,
              background: '#FFFFFF',
              border: '1px solid #E2D5B5'
            }}
          >
            <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 700, color: '#143321', listStyle: 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Icon name="calendar" size={14} />
                <span>Phiếu báo cắt suất đã đăng ký của lớp ({registeredCancellations.length}) — Bấm để xem / hủy</span>
              </span>
            </summary>
            <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
              {registeredCancellations.map((item) => {
                const mealText = (item.cancelledMeals || [])
                  .map((m) => MEAL_LABELS[m] || m)
                  .join(', ');
                const scopeText =
                  item.scope === 'entire_class'
                    ? 'Cả lớp'
                    : `${item.studentIds?.length || item.studentCount || 0} học sinh`;
                const statusMeta =
                  item.status === 'approved'
                    ? { label: 'Đã hiệu lực', bg: '#DCFCE7', color: '#166534', border: '#86EFAC' }
                    : item.status === 'pending_approval'
                      ? { label: 'Chờ duyệt ngoại lệ (>16h)', bg: '#FEF3C7', color: '#92400E', border: '#FCD34D' }
                      : { label: 'Từ chối', bg: '#FEE2E2', color: '#991B1B', border: '#FCA5A5' };
                const canCancelItem =
                  canManageCancellation && (item.status === 'approved' || item.status === 'pending_approval');

                return (
                  <div
                    key={item._id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 10,
                      padding: '8px 11px',
                      borderRadius: 9,
                      background: '#F8FAFC',
                      border: '1px solid #CBD5E1',
                      fontSize: 12.5
                    }}
                  >
                    <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                        <strong style={{ color: '#0F172A' }}>
                          Ngày {formatDateVN(item.targetDateKey)} — {item.title}
                        </strong>
                        <span
                          style={{
                            padding: '1px 8px',
                            borderRadius: 999,
                            background: statusMeta.bg,
                            border: `1px solid ${statusMeta.border}`,
                            color: statusMeta.color,
                            fontWeight: 800,
                            fontSize: 11.5
                          }}
                        >
                          {statusMeta.label}
                        </span>
                      </div>
                      <div style={{ color: '#475569' }}>
                        <span>Bữa cắt: <strong>{mealText || '—'}</strong></span>
                        {' · '}
                        <span>Phạm vi: <strong>{scopeText}</strong></span>
                        {item.reason ? ` · Lý do: ${item.reason}` : ''}
                      </div>
                    </div>

                    {canCancelItem && (
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{
                          minHeight: 31,
                          padding: '0 11px',
                          fontSize: 12,
                          borderColor: '#FCA5A5',
                          background: '#FEF2F2',
                          color: '#B91C1C',
                          fontWeight: 700
                        }}
                        disabled={Boolean(cancellingId)}
                        onClick={() => handleCancelRegisteredSlip(item)}
                      >
                        {cancellingId === String(item._id) ? 'Đang hủy...' : 'Hủy phiếu cắt suất'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </details>
        )}
      </section>

      <ClassMealCancellationModal
        isOpen={cancelModalOpen}
        onClose={() => setCancelModalOpen(false)}
        classroomId={classroomId}
        className={classPlan?.className || className}
        students={students}
        userRole={userRole}
        onSuccess={(_data, feedbackMsg) => {
          void loadPlanAndCancellations();
          if (feedbackMsg) {
            setLocalNotice({ type: 'success', text: feedbackMsg });
            triggerToast('success', feedbackMsg);
            onFeedback?.('success', feedbackMsg);
          }
          onCancellationChanged?.();
        }}
      />
    </>
  );
}
