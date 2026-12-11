/**
 * Thanh điều phối Báo Bếp & Cắt Suất Trước 1 Ngày dành cho Cô giáo chủ nhiệm (và BGH)
 * dùng chung trên cả màn hình Điểm danh lớp (`/attendance/class/:classroomId`) và trang Thực đơn (`/nutrition`).
 *
 * Hiển thị rõ ràng:
 * - Sĩ số đi học -> Tổng suất Bếp nấu = Suất thường + Khay thay thế dị ứng (chỉ tách ngày trúng món)
 * - Số suất loại trừ (Liên hoan / Tự mang đồ ăn riêng)
 * - Nút 1 chạm "Chốt sĩ số báo Bếp sáng nay" (trước 08:30) + cảnh báo bổ sung trẻ đi muộn
 * - Nút mở hộp thoại "Báo cắt suất ngày tới (Liên hoan / Dã ngoại)"
 */
import { useCallback, useEffect, useState } from 'react';
import Icon from './Icon';
import ClassMealCancellationModal from './ClassMealCancellationModal';
import { confirmMorningClassMealReport, getDailyServingPlan } from '../api/nutrition';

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

export default function ClassKitchenReportBar({
  classroomId,
  className = '',
  dateKey,
  students = [],
  userRole = 'teacher',
  refreshSignal = 0,
  onFeedback,
  onCancellationChanged
}) {
  const effectiveDate = dateKey || getTodayVn();
  const isToday = effectiveDate === getTodayVn();
  const [classPlan, setClassPlan] = useState(null);
  const [loading, setLoading] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [localNotice, setLocalNotice] = useState(null);

  const loadPlan = useCallback(async () => {
    if (!classroomId) return;
    setLoading(true);
    try {
      const res = await getDailyServingPlan(effectiveDate);
      const breakdown = res.data?.data?.classBreakdown || [];
      const matched = breakdown.find((c) => String(c.classroomId) === String(classroomId)) || null;
      setClassPlan(matched);
    } catch {
      setClassPlan(null);
    } finally {
      setLoading(false);
    }
  }, [classroomId, effectiveDate]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadPlan();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadPlan, refreshSignal]);

  const handleConfirmMorningReport = async () => {
    if (!classroomId || reporting) return;
    setReporting(true);
    setLocalNotice(null);
    try {
      const res = await confirmMorningClassMealReport(classroomId, { date: effectiveDate });
      if (res.data?.classPlan) {
        setClassPlan(res.data.classPlan);
      } else {
        await loadPlan();
      }
      const msg = res.data?.message || 'Đã chốt sĩ số báo Bếp sáng nay thành công!';
      setLocalNotice({ type: 'success', text: msg });
      onFeedback?.('success', msg);
    } catch (err) {
      const errMsg = err.response?.data?.message || 'Không thể chốt báo Bếp lúc này.';
      setLocalNotice({ type: 'error', text: errMsg });
      onFeedback?.('error', errMsg);
    } finally {
      setReporting(false);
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

  return (
    <>
      <section
        aria-label="Thanh báo suất ăn cho Bếp và báo cắt suất liên hoan"
        style={{
          marginBottom: 14,
          padding: '12px 16px',
          borderRadius: 14,
          background: 'linear-gradient(180deg, #FFFDF7 0%, #F6FBE9 100%)',
          border: '1.5px solid #CBE5AE',
          display: 'grid',
          gap: 8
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
            {isToday && ['admin', 'principal', 'teacher'].includes(userRole) && (
              <button
                type="button"
                className={`button ${isConfirmed && lateAdditions === 0 ? 'button-secondary' : 'button-primary'}`}
                style={{ minHeight: 36, padding: '0 13px', fontSize: 13 }}
                disabled={reporting}
                onClick={handleConfirmMorningReport}
              >
                {reporting
                  ? 'Đang gửi Bếp...'
                  : isConfirmed && lateAdditions > 0
                    ? `Báo bổ sung +${lateAdditions} bé đi muộn`
                    : isConfirmed
                      ? `Đã chốt Bếp (${formatTimeVN(report.reportedAt)}) — Cập nhật lại`
                      : 'Chốt sĩ số báo Bếp sáng nay'}
              </button>
            )}

            {['admin', 'principal', 'chef', 'teacher'].includes(userRole) && (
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
              </button>
            )}
          </div>
        </div>

        {/* Hiển thị thông báo kết quả chốt báo Bếp trực tiếp trên thanh để giáo viên thấy ngay phản hồi */}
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

        {/* Hiển thị dòng nhắc tự động chốt 08:30, trạng thái đã chốt chính thức hoặc chi tiết khay riêng / liên hoan */}
        {(isConfirmed || isAutoLocked || lateAdditions > 0 || allergyTrays.length > 0 || bringOwnStudents.length > 0 || activeCancellations.length > 0 || pendingCancellations.length > 0) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 12.5, color: '#334155' }}>
            {isConfirmed && lateAdditions === 0 && (
              <span style={{ color: '#15803D', fontWeight: 700 }}>
                Đã xác nhận chốt sĩ số báo Bếp chính thức{report.reportedAt ? ` lúc ${formatTimeVN(report.reportedAt)}` : ''}.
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
            {activeCancellations.map((c) => (
              <span
                key={c._id}
                style={{
                  padding: '2px 9px',
                  borderRadius: 6,
                  background: '#FDF2F8',
                  color: '#9D174D',
                  fontWeight: 700
                }}
              >
                Đang áp dụng cắt suất: {c.title} ({c.scope === 'entire_class' ? 'Cả lớp' : `${c.studentCount} bé`})
              </span>
            ))}
            {pendingCancellations.map((c) => (
              <span
                key={c._id}
                style={{
                  padding: '2px 9px',
                  borderRadius: 6,
                  background: '#FEF3C7',
                  color: '#92400E',
                  fontWeight: 700
                }}
              >
                Phiếu cắt suất &ldquo;{c.title}&rdquo; gửi sau 16:00 đang chờ BGH / Bếp duyệt
              </span>
            ))}
          </div>
        )}
      </section>

      <ClassMealCancellationModal
        isOpen={cancelModalOpen}
        onClose={() => setCancelModalOpen(false)}
        classroomId={classroomId}
        className={classPlan?.className || className}
        students={students}
        userRole={userRole}
        onSuccess={() => {
          void loadPlan();
          onCancellationChanged?.();
        }}
      />
    </>
  );
}

