/**
 * Hộp thoại Cô giáo chủ nhiệm (hoặc BGH / Bếp trưởng) Báo cắt suất ăn trước 1 ngày
 * phục vụ các buổi Liên hoan lớp, Dã ngoại, Sinh nhật tháng...
 *
 * - Hỗ trợ chọn nhanh bữa cắt (Chỉ Bữa trưa / Chỉ Bữa xế / Cả ngày) & chọn Cả lớp hoặc Từng bé.
 * - Hiển thị trực quan mốc khóa sổ 16:00 ngày hôm trước (sau 16:00 tự chuyển sang xin duyệt ngoại lệ).
 * - Tích hợp chọn chế độ đối soát tài chính với Kế toán (Chuyển sang quỹ liên hoan lớp vs Hoàn/trừ tiền ăn theo tỷ trọng bữa).
 */
import { confirmAction } from '../utils/confirmDialog';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import DatePickerInput from './ui/DatePickerInput';
import {
  cancelMealCancellation,
  createMealCancellation,
  getMealCancellations
} from '../api/nutrition';
import { listStudents } from '../api/students';
import { useModalIsolation } from '../utils/nutritionHelpers';

const MEAL_OPTIONS = [
  { key: 'breakfast', label: 'Bữa sáng (25%)', weight: 0.25 },
  { key: 'morningSnack', label: 'Phụ sáng', weight: 0 },
  { key: 'lunch', label: 'Bữa trưa chính (50%)', weight: 0.5 },
  { key: 'afternoonSnack', label: 'Xế chiều (25%)', weight: 0.25 }
];

const EVENT_TYPE_OPTIONS = [
  { value: 'class_party', label: 'Liên hoan lớp' },
  { value: 'birthday_event', label: 'Sinh nhật tháng của lớp' },
  { value: 'field_trip', label: 'Dã ngoại / Ngoại khóa ngoài trường' },
  { value: 'school_event', label: 'Sự kiện chung nhà trường' },
  { value: 'other', label: 'Hoạt động riêng khác' }
];

const getVietnamNowInfo = () => {
  const now = new Date();
  const dateKey = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value || 0);
  const minute = Number(parts.find((p) => p.type === 'minute')?.value || 0);
  return { dateKey, minutesOfDay: hour * 60 + minute };
};

const shiftDateKey = (dateKey, deltaDays) => {
  const [y, m, d] = String(dateKey || '').split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return utc.toISOString().slice(0, 10);
};

const formatDateVN = (ymd) => {
  if (!ymd) return '—';
  const [y, m, d] = String(ymd).slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
};

export default function ClassMealCancellationModal({
  isOpen,
  onClose,
  classroomId,
  className = '',
  students = [],
  userRole = 'teacher',
  onSuccess
}) {
  const vnNow = useMemo(() => getVietnamNowInfo(), []);
  const tomorrowKey = useMemo(() => shiftDateKey(vnNow.dateKey, 1), [vnNow.dateKey]);
  const isPrivileged = ['admin', 'principal', 'chef'].includes(userRole);

  const [targetDateKey, setTargetDateKey] = useState(tomorrowKey);
  const [cancelledMeals, setCancelledMeals] = useState(['lunch']);
  const [scope, setScope] = useState('entire_class');
  const [selectedStudentIds, setSelectedStudentIds] = useState([]);
  const [studentQuery, setStudentQuery] = useState('');
  const [eventType, setEventType] = useState('class_party');
  const [title, setTitle] = useState('Liên hoan lớp');
  const [reason, setReason] = useState('');
  const [billingPolicy, setBillingPolicy] = useState('convert_to_party_fund');

  const [existingList, setExistingList] = useState([]);
  const [fetchedStudents, setFetchedStudents] = useState([]);
  const [loadingList, setLoadingList] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useModalIsolation(isOpen, onClose, submitting);

  const rosterStudents = useMemo(
    () => (Array.isArray(students) && students.length > 0 ? students : fetchedStudents),
    [students, fetchedStudents]
  );

  const loadExisting = useCallback(async () => {
    if (!isOpen || !classroomId) return;
    setLoadingList(true);
    setError('');
    try {
      const needFetchRoster = (!Array.isArray(students) || students.length === 0) && userRole !== 'chef';
      const [res, rosterRes] = await Promise.all([
        getMealCancellations({
          classroomId,
          startDate: vnNow.dateKey
        }),
        needFetchRoster
          ? listStudents({ classroomId, status: 'enrolled', limit: 200 }).catch(() => null)
          : Promise.resolve(null)
      ]);
      const sorted = (res.data?.data || [])
        .filter((item) => item.status !== 'cancelled')
        .sort((a, b) => String(a.targetDateKey || '').localeCompare(String(b.targetDateKey || '')));
      setExistingList(sorted);
      if (rosterRes) {
        const list = rosterRes.data?.data || rosterRes.data?.students || [];
        if (Array.isArray(list)) setFetchedStudents(list);
      }
    } catch {
      setExistingList([]);
    } finally {
      setLoadingList(false);
    }
  }, [isOpen, classroomId, vnNow.dateKey, students, userRole]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const timer = window.setTimeout(() => {
      void loadExisting();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isOpen, loadExisting]);

  const isAfterCutoff16h = useMemo(() => {
    const nowInfo = getVietnamNowInfo();
    const dayBeforeTarget = shiftDateKey(targetDateKey, -1);
    if (nowInfo.dateKey > dayBeforeTarget) return true;
    if (nowInfo.dateKey === dayBeforeTarget && nowInfo.minutesOfDay > 16 * 60) return true;
    return false;
  }, [targetDateKey]);

  const computedCreditPercent = useMemo(() => {
    if (billingPolicy !== 'refund_to_parent') return 0;
    const sum = cancelledMeals.reduce((acc, key) => {
      const opt = MEAL_OPTIONS.find((m) => m.key === key);
      return acc + (opt?.weight || 0);
    }, 0);
    return Math.min(100, Math.round(sum * 100));
  }, [cancelledMeals, billingPolicy]);

  const filteredStudents = useMemo(() => {
    const q = studentQuery.trim().toLocaleLowerCase('vi-VN');
    if (!q) return rosterStudents;
    return rosterStudents.filter((s) =>
      String(s.fullName || s.studentName || '')
        .toLocaleLowerCase('vi-VN')
        .includes(q)
    );
  }, [rosterStudents, studentQuery]);

  const toggleMeal = (mealKey) => {
    setCancelledMeals((prev) =>
      prev.includes(mealKey) ? prev.filter((m) => m !== mealKey) : [...prev, mealKey]
    );
  };

  const toggleStudent = (sid) => {
    const strId = String(sid);
    setSelectedStudentIds((prev) =>
      prev.includes(strId) ? prev.filter((x) => x !== strId) : [...prev, strId]
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || !classroomId) return;
    if (!cancelledMeals.length) {
      setError('Vui lòng chọn ít nhất 1 bữa ăn cần báo cắt suất.');
      return;
    }
    if (scope === 'selected_students' && selectedStudentIds.length === 0) {
      setError('Vui lòng tích chọn ít nhất 1 học sinh hoặc chuyển sang chế độ Cắt cả lớp.');
      return;
    }

    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const res = await createMealCancellation({
        classroomId,
        targetDateKey,
        cancelledMeals,
        scope,
        studentIds: scope === 'selected_students' ? selectedStudentIds : [],
        eventType,
        title: title.trim() || 'Liên hoan lớp',
        reason: reason.trim(),
        billingPolicy
      });
      const msg = res.data?.message || 'Đã gửi phiếu báo cắt suất ăn thành công.';
      setNotice(msg);
      await loadExisting();
      onSuccess?.(res.data?.data, msg);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể lưu phiếu báo cắt suất.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelExisting = async (item) => {
    if (submitting) return;
    if (
      !(await confirmAction(
        `Xác nhận hủy phiếu báo cắt suất "${item.title}" ngày ${formatDateVN(item.targetDateKey)}? Số suất ăn sẽ được khôi phục lại cho Bếp bán trú.`
      ))
    ) {
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const res = await cancelMealCancellation(item._id);
      const msg = res.data?.message || 'Đã hủy phiếu báo cắt suất và khôi phục lại số suất nấu cho Bếp.';
      setNotice(msg);
      await loadExisting();
      onSuccess?.(null, msg);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể hủy phiếu báo cắt suất.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose?.();
      }}
    >
      <div
        className="content-card student-form nt-wide-modal nt-modal-shell"
        role="dialog"
        aria-modal="true"
        aria-label="Báo cắt suất ăn trước 1 ngày cho lớp"
        style={{ maxWidth: 740 }}
      >
        <div className="card-heading nt-modal-header">
          <div>
            <p className="card-kicker">PHỐI HỢP LỚP HỌC &amp; BẾP BÁN TRÚ · KHÓA SỔ 16:00 HÔM TRƯỚC</p>
            <h2>Báo cắt suất ăn trước 1 ngày — {className || 'Lớp học'}</h2>
          </div>
          <button
            type="button"
            className="button button-secondary modal-close-btn"
            aria-label="Đóng"
            disabled={submitting}
            onClick={onClose}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="nt-modal-body" style={{ display: 'grid', gap: 14 }}>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          {notice && (
            <div className="timekeeping-notice success" role="status">
              {notice}
            </div>
          )}

          {/* Chỉ báo trạng thái khóa sổ 16:00 hôm trước */}
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 10,
              background: !isAfterCutoff16h || isPrivileged ? '#ECFDF5' : '#FFFBEB',
              border: `1.5px solid ${!isAfterCutoff16h || isPrivileged ? '#6EE7B7' : '#FCD34D'}`,
              fontSize: 13,
              color: '#0F172A'
            }}
          >
            {!isAfterCutoff16h || isPrivileged ? (
              <strong style={{ color: '#065F46' }}>
                ✓ Đang trong hạn báo trước 16:00: Phiếu gửi xong sẽ có hiệu lực ngay với Bếp và thông báo tới Phụ huynh.
              </strong>
            ) : (
              <strong style={{ color: '#92400E' }}>
                Đã qua mốc 16:00 ngày hôm trước: Phiếu vẫn gửi được nhưng sẽ ở trạng thái &ldquo;Chờ BGH / Bếp trưởng duyệt ngoại lệ&rdquo; (để kiểm tra Bếp đã đặt thực phẩm tươi chưa).
              </strong>
            )}
          </div>

          <div className="form-grid">
            <label>
              Ngày áp dụng cắt suất *
              <DatePickerInput
                required
                min={isPrivileged ? vnNow.dateKey : tomorrowKey}
                value={targetDateKey}
                onChange={(e) => setTargetDateKey(e.target.value)}
              />
            </label>

            <label>
              Loại hoạt động của lớp *
              <select
                value={eventType}
                onChange={(e) => {
                  const nextType = e.target.value;
                  setEventType(nextType);
                  const preset = EVENT_TYPE_OPTIONS.find((o) => o.value === nextType);
                  if (preset) {
                    setTitle(preset.label);
                  }
                }}
              >
                {EVENT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="full-width">
              Tiêu đề hiển thị cho Bếp &amp; Phụ huynh *
              <input
                type="text"
                required
                maxLength={160}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ví dụ: Liên hoan buffet lớp cuối tháng / Đi dã ngoại trang trại"
              />
            </label>
          </div>

          {/* Chọn bữa cần cắt */}
          <div style={{ padding: '12px 14px', borderRadius: 12, background: '#FAF6EA', border: '1px solid #DFD3B6' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
              <strong style={{ fontSize: 13.5, color: '#0F172A' }}>1. Chọn các bữa cần cắt suất Bếp *</strong>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="finance-filter-pill"
                  onClick={() => setCancelledMeals(['lunch'])}
                >
                  Chỉ Bữa trưa (50%)
                </button>
                <button
                  type="button"
                  className="finance-filter-pill"
                  onClick={() => setCancelledMeals(['afternoonSnack'])}
                >
                  Chỉ Bữa xế (25%)
                </button>
                <button
                  type="button"
                  className="finance-filter-pill"
                  onClick={() => setCancelledMeals(['breakfast', 'morningSnack', 'lunch', 'afternoonSnack'])}
                >
                  Cả ngày (100%)
                </button>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              {MEAL_OPTIONS.map((meal) => {
                const checked = cancelledMeals.includes(meal.key);
                return (
                  <label
                    key={meal.key}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 7,
                      padding: '6px 12px',
                      borderRadius: 9,
                      background: checked ? '#EBF7DA' : '#FFFFFF',
                      border: `1.5px solid ${checked ? '#237B3D' : '#CBD5E1'}`,
                      fontWeight: 700,
                      fontSize: 13,
                      cursor: 'pointer'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMeal(meal.key)}
                    />
                    {meal.label}
                  </label>
                );
              })}
            </div>
          </div>

          {/* Chọn phạm vi Cả lớp hoặc Từng bé */}
          <div style={{ padding: '12px 14px', borderRadius: 12, background: '#FFFFFF', border: '1px solid #E2E8F0' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <strong style={{ fontSize: 13.5, color: '#0F172A', marginRight: 6 }}>2. Phạm vi học sinh cắt suất:</strong>
              <button
                type="button"
                className={`finance-filter-pill ${scope === 'entire_class' ? 'is-active' : ''}`}
                onClick={() => setScope('entire_class')}
              >
                Cả lớp ({rosterStudents.length || 'toàn bộ'} học sinh)
              </button>
              {rosterStudents.length > 0 && (
                <button
                  type="button"
                  className={`finance-filter-pill ${scope === 'selected_students' ? 'is-active' : ''}`}
                  onClick={() => setScope('selected_students')}
                >
                  Chọn từng bé ({selectedStudentIds.length} bé)
                </button>
              )}
            </div>

            {scope === 'selected_students' && rosterStudents.length > 0 && (
              <div style={{ marginTop: 10 }}>
                <input
                  type="search"
                  value={studentQuery}
                  onChange={(e) => setStudentQuery(e.target.value)}
                  placeholder="Tìm nhanh tên bé trong lớp..."
                  style={{ marginBottom: 8, maxWidth: 280 }}
                />
                <div
                  style={{
                    maxHeight: 150,
                    overflowY: 'auto',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))',
                    gap: 6
                  }}
                >
                  {filteredStudents.map((st) => {
                    const sid = String(st._id || st.studentId);
                    const checked = selectedStudentIds.includes(sid);
                    return (
                      <label
                        key={sid}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '5px 8px',
                          borderRadius: 8,
                          background: checked ? '#F0FDF4' : '#F8FAFC',
                          border: `1px solid ${checked ? '#4ADE80' : '#E2E8F0'}`,
                          fontSize: 12.5,
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleStudent(sid)}
                        />
                        <span>{st.fullName || st.studentName}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Chế độ đối soát tiền ăn với Kế toán */}
          <div style={{ padding: '12px 14px', borderRadius: 12, background: '#F8FCF3', border: '1px solid #CFE8B4' }}>
            <strong style={{ display: 'block', fontSize: 13.5, color: '#1E6A34', marginBottom: 8 }}>
              3. Phương án đối soát định mức tiền ăn với Kế toán *
            </strong>
            <div style={{ display: 'grid', gap: 8 }}>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', fontSize: 13 }}>
                <input
                  type="radio"
                  name="billingPolicy"
                  checked={billingPolicy === 'convert_to_party_fund'}
                  onChange={() => setBillingPolicy('convert_to_party_fund')}
                  style={{ marginTop: 3 }}
                />
                <span>
                  <strong>Dùng định mức tiền ăn hôm đó đổi sang kinh phí liên hoan lớp</strong> (Bếp không nấu suất thường, không hoàn/trừ trên hóa đơn học phí).
                </span>
              </label>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', fontSize: 13 }}>
                <input
                  type="radio"
                  name="billingPolicy"
                  checked={billingPolicy === 'refund_to_parent'}
                  onChange={() => setBillingPolicy('refund_to_parent')}
                  style={{ marginTop: 3 }}
                />
                <span>
                  <strong>Hoàn / khấu trừ tiền ăn cho Phụ huynh vào kỳ thu kế tiếp</strong>{' '}
                  <span style={{ color: '#15803D', fontWeight: 800 }}>
                    (Tự động quy đổi {computedCreditPercent || 0}% đơn giá ngày ăn bán trú)
                  </span>
                </span>
              </label>
            </div>
          </div>

          <label>
            Ghi chú thêm cho Bếp trưởng (tùy chọn)
            <input
              type="text"
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ví dụ: Lớp tự đặt tiệc ngọt lúc 14h30, nhờ Bếp vẫn giữ bình nước ấm cho lớp..."
            />
          </label>

          <div className="form-actions" style={{ justifyContent: 'flex-end', marginTop: 2 }}>
            <button type="button" className="button button-secondary" disabled={submitting} onClick={onClose}>
              Đóng
            </button>
            <button type="submit" className="button button-primary" disabled={submitting}>
              <Icon name="send" size={15} />
              {submitting ? 'Đang gửi phiếu...' : 'Xác nhận gửi phiếu báo cắt suất'}
            </button>
          </div>

          {/* Danh sách các phiếu báo cắt suất đã đăng ký của lớp (GV-12) */}
          <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: 12 }}>
            <strong style={{ display: 'block', fontSize: 13.5, color: '#334155', marginBottom: 8 }}>
              Phiếu báo cắt suất đã đăng ký của lớp ({existingList.length})
            </strong>
            {loadingList ? (
              <small style={{ color: '#64748B' }}>Đang tải lịch cắt suất...</small>
            ) : existingList.length === 0 ? (
              <small style={{ color: '#64748B' }}>Chưa có phiếu báo cắt suất nào từ hôm nay trở đi.</small>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {existingList.map((item) => (
                  <div
                    key={item._id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 8,
                      padding: '9px 12px',
                      borderRadius: 9,
                      background: '#F8FAFC',
                      border: '1px solid #CBD5E1',
                      fontSize: 12.8
                    }}
                  >
                    <div style={{ display: 'grid', gap: 2 }}>
                      <strong>
                        Ngày {formatDateVN(item.targetDateKey)} — {item.title}
                      </strong>
                      <div style={{ color: '#475569' }}>
                        Bữa cắt:{' '}
                        <strong>
                          {(item.cancelledMeals || [])
                            .map((m) => MEAL_OPTIONS.find((o) => o.key === m)?.label.split(' (')[0] || m)
                            .join(', ')}
                        </strong>{' '}
                        · Phạm vi:{' '}
                        <strong>
                          {item.scope === 'entire_class' ? 'Cả lớp' : `${item.studentIds?.length || 0} học sinh`}
                        </strong>{' '}
                        ·{' '}
                        {item.billingPolicy === 'refund_to_parent'
                          ? `Hoàn ${Math.round((item.mealCreditWeight || 0) * 100)}% ngày ăn`
                          : 'Đổi sang quỹ liên hoan'}
                      </div>
                      {item.reason && (
                        <div style={{ color: '#64748B', fontSize: 12.2 }}>
                          Lý do / Ghi chú: {item.reason}
                        </div>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <span
                        className={`finance-status-pill ${
                          item.status === 'approved'
                            ? 'is-paid'
                            : item.status === 'pending_approval'
                              ? 'is-partial'
                              : 'is-unpaid'
                        }`}
                      >
                        {item.status === 'approved'
                          ? 'Đã hiệu lực'
                          : item.status === 'pending_approval'
                            ? 'Chờ duyệt >16h'
                            : 'Từ chối'}
                      </span>
                      {(item.status === 'approved' || item.status === 'pending_approval') && (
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
                          disabled={submitting}
                          onClick={() => handleCancelExisting(item)}
                        >
                          Hủy phiếu cắt suất
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

