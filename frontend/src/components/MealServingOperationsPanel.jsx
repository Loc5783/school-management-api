import { useCallback, useEffect, useState } from 'react';
import Icon from './Icon';
import DatePickerInput from './ui/DatePickerInput';
import {
  confirmReceivedServings,
  getDailyServingPlan,
  getMealServingOperations,
  recordCookedServings,
  recordDeliveredServings
} from '../api/nutrition';
import './MealServingOperationsPanel.css';
import { kitchenErrorMessage } from '../utils/kitchenErrorMessage';

const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

export default function MealServingOperationsPanel({
  role,
  date: providedDate,
  campus = '',
  classes: providedClasses,
  publishedClassIds = null
}) {
  const [ownDate, setOwnDate] = useState(today);
  const date = providedDate || ownDate;
  const [classes, setClasses] = useState([]);
  const [records, setRecords] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [cardFeedback, setCardFeedback] = useState({});
  const [state, setState] = useState({ loading: true, saving: false, error: '', notice: '' });
  const canEdit = date === today();

  const load = useCallback(async () => {
    const campusParams = campus && campus !== 'all' ? { campus } : {};
    const [operations, plan] = await Promise.all([
      getMealServingOperations(date, campusParams),
      providedClasses ? Promise.resolve(null) : getDailyServingPlan(date, campusParams)
    ]);
    setRecords(operations.data.data || []);
    setClasses(providedClasses || plan.data.data?.classBreakdown || []);
    setState((old) => ({ ...old, loading: false, error: '' }));
  }, [date, campus, providedClasses]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      load().catch((error) =>
        setState((old) => ({
          ...old,
          loading: false,
          error: kitchenErrorMessage(error, 'Không tải được sổ giao suất ăn.')
        }))
      );
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const changeDraft = (classroomId, patch) => {
    setDrafts((old) => ({ ...old, [classroomId]: { ...old[classroomId], ...patch } }));
    setCardFeedback((old) => (old[classroomId] ? { ...old, [classroomId]: null } : old));
  };

  const submit = async (classroomId, action, defaultCount) => {
    if (state.saving) return;
    const draft = drafts[classroomId] || {};
    const rawStr = draft.count === undefined ? String(defaultCount ?? '') : String(draft.count).trim();
    const count = Number(rawStr);
    const actionLabelText =
      action === 'cooked'
        ? 'Số suất đã nấu'
        : action === 'delivered'
          ? 'Số suất giao xuống lớp'
          : 'Số suất lớp thực nhận';
    if (rawStr === '' || !Number.isFinite(count) || !Number.isSafeInteger(count) || count <= 0) {
      const msg = `${actionLabelText} phải lớn hơn 0.`;
      setCardFeedback((old) => ({ ...old, [classroomId]: { type: 'error', text: msg } }));
      setState((old) => ({ ...old, error: msg, notice: '' }));
      return;
    }
    const payload = { date, count, note: String(draft.note || '').trim() };
    setCardFeedback((old) => ({ ...old, [classroomId]: null }));
    setState((old) => ({ ...old, saving: true, error: '', notice: '' }));
    try {
      if (action === 'cooked') await recordCookedServings(classroomId, payload);
      if (action === 'delivered') await recordDeliveredServings(classroomId, payload);
      if (action === 'received') await confirmReceivedServings(classroomId, payload);
      setDrafts((old) => ({ ...old, [classroomId]: {} }));
      const okMsg =
        action === 'cooked'
          ? `Đã ghi nhận Bếp nấu ${count} suất cho lớp.`
          : action === 'delivered'
            ? `Đã xác nhận giao ${count} suất xuống lớp.`
            : `Đã xác nhận lớp nhận đủ ${count} suất ăn.`;
      setCardFeedback((old) => ({ ...old, [classroomId]: { type: 'success', text: okMsg } }));
      setState((old) => ({ ...old, loading: true, saving: false, notice: okMsg }));
      load().catch(() =>
        setState((old) => ({
          ...old,
          loading: false,
          error: 'Đã lưu số suất, nhưng chưa tải lại được sổ. Hãy làm mới trang trước khi thao tác tiếp.',
          notice: ''
        }))
      );
    } catch (error) {
      const errMsg = kitchenErrorMessage(error, 'Không thể lưu số suất.');
      setCardFeedback((old) => ({ ...old, [classroomId]: { type: 'error', text: errMsg } }));
      setState((old) => ({
        ...old,
        saving: false,
        error: errMsg,
        notice: ''
      }));
    }
  };

  const handleBulkKitchenAction = async (bulkAction) => {
    if (state.saving || !canEdit) return;
    const eligible = classes.filter((cls) => {
      const id = String(cls.classroomId);
      const isPub = !publishedClassIds || publishedClassIds.has(id);
      if (!isPub) return false;
      const rec = records.find((r) => String(r.classroomId) === id);
      if (bulkAction === 'cooked') {
        return (!rec || rec.cookedCount === null || rec.cookedCount === undefined) && (cls.recommendedServings || 0) > 0;
      }
      return rec && rec.cookedCount > 0 && !rec.deliveredAt;
    });
    if (!eligible.length) {
      setState((old) => ({
        ...old,
        notice: bulkAction === 'cooked' ? 'Không còn lớp nào chờ ghi nhận suất đã nấu.' : 'Không còn lớp nào chờ bàn giao suất xuống lớp.',
        error: ''
      }));
      return;
    }
    setState((old) => ({ ...old, saving: true, error: '', notice: '' }));
    let okCount = 0;
    let firstErr = '';
    for (const cls of eligible) {
      const id = String(cls.classroomId);
      const rec = records.find((r) => String(r.classroomId) === id);
      const count = bulkAction === 'cooked' ? Number(cls.recommendedServings || 0) : Number(rec?.cookedCount || 0);
      try {
        if (bulkAction === 'cooked') await recordCookedServings(id, { date, count, note: '' });
        else await recordDeliveredServings(id, { date, count, note: '' });
        okCount += 1;
      } catch (err) {
        if (!firstErr) firstErr = kitchenErrorMessage(err, `Lỗi lớp ${cls.className}`);
      }
    }
    await load().catch(() => {});
    setState((old) => ({
      ...old,
      saving: false,
      error: firstErr,
      notice: okCount > 0
        ? (bulkAction === 'cooked'
            ? `Đã ghi nhận nấu hàng loạt cho ${okCount} lớp theo đúng định mức báo Bếp.`
            : `Đã xác nhận giao suất hàng loạt xuống ${okCount} lớp.`)
        : ''
    }));
  };

  const actionButtonLabel = {
    cooked: 'Ghi nhận đã nấu',
    delivered: 'Xác nhận giao xuống lớp',
    received: '✓ Xác nhận lớp đã nhận đủ suất'
  };

  return (
    <section className="content-card meal-serving-operations">
      <div className="meal-serving-heading">
        <div>
          <p className="card-kicker">SỔ GIAO NHẬN SUẤT ĂN HẰNG NGÀY</p>
          <h2>{role === 'teacher' ? 'Xác nhận số suất ăn lớp đã nhận' : 'Nấu và giao suất ăn theo lớp'}</h2>
          <p style={{ fontSize: '14.5px', color: '#334155' }}>
            Đối chiếu rõ ràng: Điểm danh sáng → Số suất Bếp nấu → Số suất Bếp giao → Giáo viên lớp xác nhận nhận.
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          {canEdit && ['chef', 'admin', 'principal'].includes(role) && (
            <>
              <button
                type="button"
                className="button button-primary"
                disabled={state.saving}
                onClick={() => handleBulkKitchenAction('cooked')}
              >
                <Icon name="check" size={15} /> Chốt đã nấu hàng loạt
              </button>
              <button
                type="button"
                className="button button-secondary"
                disabled={state.saving}
                onClick={() => handleBulkKitchenAction('delivered')}
              >
                <Icon name="truck" size={15} /> Giao xuống lớp hàng loạt
              </button>
            </>
          )}
          {!providedDate && (
            <label style={{ fontWeight: 700, color: '#0f172a', fontSize: '14px' }}>
              Ngày phục vụ
              <DatePickerInput
                value={ownDate}
                onChange={(event) => {
                  setOwnDate(event.target.value);
                  setState((old) => ({ ...old, loading: true, error: '', notice: '' }));
                }}
              />
            </label>
          )}
        </div>
      </div>

      {state.error && (
        <div className="form-error" role="alert">
          {state.error}
        </div>
      )}
      {state.notice && (
        <div className="timekeeping-notice success" role="status">
          <Icon name="check" size={17} />
          {state.notice}
        </div>
      )}

      {state.loading ? (
        <p className="meal-serving-empty" style={{ fontSize: '15px', color: '#334155' }}>
          Đang tải sổ giao nhận suất ăn...
        </p>
      ) : (
        <div className="meal-serving-list">
          {classes.map((classroom) => {
            const id = String(classroom.classroomId);
            const record = records.find((item) => String(item.classroomId) === id);
            const hasCooked = record && record.cookedCount !== null && record.cookedCount !== undefined;
            const isKitchenOperator = ['chef', 'admin', 'principal'].includes(role);
            const action =
              isKitchenOperator
                ? record?.deliveredAt
                  ? ''
                  : drafts[id]?.mode || (hasCooked ? 'delivered' : 'cooked')
                : role === 'teacher' && record?.deliveredAt && !record?.receivedAt
                  ? 'received'
                  : '';
            const suggested =
              action === 'cooked'
                ? classroom.recommendedServings
                : action === 'delivered'
                  ? record?.cookedCount
                  : record?.deliveredCount;
            const draft = drafts[id] || {};
            const reportInfo = classroom.morningReport || {};
            const lateAdditionsCount = reportInfo.lateAdditionsCount || 0;
            const allergyTrays = classroom.activeAllergyTraysToday || [];
            const bringOwnList = classroom.bringOwnMealStudents || [];
            const activeCancels = classroom.activeCancellations || [];

            return (
              <article key={id} style={{ border: '1.5px solid #DFD3B6', borderRadius: '14px' }}>
                <div className="meal-serving-class">
                  <div>
                    <strong style={{ fontSize: '17px', color: '#0f172a' }}>Lớp {classroom.className}</strong>
                    <small style={{ fontSize: '13.5px', color: '#334155', fontWeight: 600, display: 'block' }}>
                      {reportInfo.status === 'teacher_confirmed'
                        ? `Cô ${reportInfo.reportedByName || 'chủ nhiệm'} đã chốt báo Bếp`
                        : reportInfo.status === 'auto_locked_0830'
                          ? 'Đã qua 08:30 (Tự động lấy số điểm danh hiện tại)'
                          : classroom.unmarkedCount > 0
                            ? `Còn ${classroom.unmarkedCount} trẻ chưa điểm danh sáng`
                            : 'Đã điểm danh buổi sáng đầy đủ'}
                    </small>
                  </div>
                  <span
                    style={{
                      padding: '6px 12px',
                      borderRadius: '999px',
                      fontWeight: 800,
                      fontSize: '13px',
                      background: record?.receivedAt ? '#ecfdf5' : record?.deliveredAt ? '#fef3c7' : '#f1f5f9',
                      color: record?.receivedAt ? '#065f46' : record?.deliveredAt ? '#92400e' : '#334155',
                      border: `1px solid ${
                        record?.receivedAt ? '#34d399' : record?.deliveredAt ? '#fbbf24' : '#cbd5e1'
                      }`
                    }}
                  >
                    {record?.receivedAt
                      ? '✓ Lớp đã nhận suất'
                      : record?.deliveredAt
                        ? 'Chờ Giáo viên xác nhận'
                        : hasCooked
                          ? 'Bếp đã nấu, chờ giao'
                          : 'Bếp chưa ghi nấu'}
                  </span>
                </div>

                {/* Dải phân tách rõ Suất thường vs Khay thay thế dị ứng vs Đã trừ cắt suất / tự mang đồ ăn */}
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 8,
                    marginTop: 8,
                    marginBottom: 4,
                    fontSize: '12.8px'
                  }}
                >
                  <span
                    style={{
                      padding: '3px 10px',
                      borderRadius: 999,
                      background: '#ECFDF5',
                      color: '#065F46',
                      fontWeight: 800
                    }}
                  >
                    Suất thường: {classroom.standardServingsCount ?? classroom.recommendedServings}
                  </span>
                  {(classroom.allergyTraysCount || 0) > 0 && (
                    <span
                      style={{
                        padding: '3px 10px',
                        borderRadius: 999,
                        background: '#FEF3C7',
                        color: '#92400E',
                        fontWeight: 800
                      }}
                    >
                      Khay thay thế dị ứng: {classroom.allergyTraysCount}
                    </span>
                  )}
                  {(classroom.excludedServingsCount || 0) > 0 && (
                    <span
                      style={{
                        padding: '3px 10px',
                        borderRadius: 999,
                        background: '#FCE7F3',
                        color: '#9D174D',
                        fontWeight: 800
                      }}
                    >
                      Đã cắt / Mang đồ riêng: {classroom.excludedServingsCount}
                    </span>
                  )}
                  {lateAdditionsCount > 0 && (
                    <span
                      style={{
                        padding: '3px 10px',
                        borderRadius: 999,
                        background: '#FFEDD5',
                        color: '#9A3412',
                        border: '1px solid #FB923C',
                        fontWeight: 800
                      }}
                    >
                      +{lateAdditionsCount} bé đi muộn bổ sung sau khi chốt (
                      {(reportInfo.lateAdditionStudents || []).map((s) => s.studentName).join(', ')})
                    </span>
                  )}
                </div>

                {(allergyTrays.length > 0 || bringOwnList.length > 0 || activeCancels.length > 0) && (
                  <div
                    style={{
                      padding: '8px 11px',
                      borderRadius: 9,
                      background: '#FFFDF7',
                      border: '1px dashed #D97706',
                      fontSize: '12.8px',
                      color: '#334155',
                      marginBottom: 8,
                      display: 'grid',
                      gap: 4
                    }}
                  >
                    {allergyTrays.length > 0 && (
                      <div>
                        <strong style={{ color: '#92400E' }}>Khay làm riêng cho lớp:</strong>{' '}
                        {allergyTrays.map((t) => `${t.studentName} (${t.summaryText})`).join(' · ')}
                      </div>
                    )}
                    {bringOwnList.length > 0 && (
                      <div>
                        <strong style={{ color: '#075985' }}>Tự mang đồ ăn gia đình (đã trừ khỏi suất Bếp):</strong>{' '}
                        {bringOwnList.map((b) => b.studentName).join(', ')}
                      </div>
                    )}
                    {activeCancels.map((c) => (
                      <div key={c._id} style={{ color: '#9D174D', fontWeight: 700 }}>
                        Phiếu báo cắt suất: {c.title} ({c.scope === 'entire_class' ? 'Cả lớp' : `${c.studentCount} bé`})
                      </div>
                    ))}
                  </div>
                )}

                <div className="meal-serving-counts">
                  <div>
                    <small style={{ color: '#334155', fontWeight: 700 }}>Bếp cần nấu</small>
                    <strong style={{ fontSize: '20px', color: '#1B6B32' }}>{classroom.recommendedServings}</strong>
                  </div>
                  <div>
                    <small style={{ color: '#334155', fontWeight: 700 }}>Bếp đã nấu</small>
                    <strong style={{ fontSize: '20px', color: '#0f172a' }}>{record?.cookedCount ?? '—'}</strong>
                  </div>
                  <div>
                    <small style={{ color: '#334155', fontWeight: 700 }}>Bếp đã giao</small>
                    <strong style={{ fontSize: '20px', color: '#b45309' }}>{record?.deliveredCount ?? '—'}</strong>
                  </div>
                  <div>
                    <small style={{ color: '#334155', fontWeight: 700 }}>Lớp đã nhận</small>
                    <strong style={{ fontSize: '20px', color: '#047857' }}>{record?.receivedCount ?? '—'}</strong>
                  </div>
                </div>

                {record?.plannedAtCook !== null &&
                  record?.plannedAtCook !== undefined &&
                  record.plannedAtCook !== classroom.recommendedServings && (
                    <p className="meal-serving-change" style={{ fontSize: '14px', fontWeight: 600 }}>
                      Lưu ý: Số suất báo Bếp thay đổi từ {record.plannedAtCook} suất (lúc nấu) sang{' '}
                      {classroom.recommendedServings} suất hiện tại.
                    </p>
                  )}

                {isKitchenOperator && canEdit && hasCooked && !record.deliveredAt && (
                  <button
                    type="button"
                    className="button button-soft-blue"
                    onClick={() =>
                      changeDraft(id, { mode: action === 'cooked' ? 'delivered' : 'cooked', count: '', note: '' })
                    }
                  >
                    {action === 'cooked' ? 'Chuyển sang giao xuống lớp' : 'Sửa lại số suất đã nấu'}
                  </button>
                )}

                {publishedClassIds instanceof Set && !publishedClassIds.has(id) && isKitchenOperator && (
                  <p
                    role="status"
                    style={{
                      margin: '8px 0 4px',
                      padding: '8px 11px',
                      borderRadius: 9,
                      background: '#FFFBEB',
                      border: '1px solid #FCD34D',
                      color: '#92400E',
                      fontSize: '13.2px',
                      fontWeight: 700
                    }}
                  >
                    Lớp {classroom.className} chưa có Thực đơn Tuần đã công bố cho ngày này — cần Ban Giám hiệu phê duyệt thực đơn trước khi chốt suất đã nấu.
                  </p>
                )}

                {cardFeedback[id] && (
                  <div
                    role={cardFeedback[id].type === 'error' ? 'alert' : 'status'}
                    style={{
                      margin: '8px 0 4px',
                      padding: '8px 12px',
                      borderRadius: 9,
                      fontSize: '13.5px',
                      fontWeight: 700,
                      background: cardFeedback[id].type === 'error' ? '#FEF2F2' : '#ECFDF5',
                      border: `1px solid ${cardFeedback[id].type === 'error' ? '#FECACA' : '#86EFAC'}`,
                      color: cardFeedback[id].type === 'error' ? '#991B1B' : '#166534'
                    }}
                  >
                    {cardFeedback[id].text}
                  </div>
                )}

                {canEdit && action && (() => {
                  const rawInputStr =
                    draft.count === undefined ? String(suggested ?? '') : String(draft.count).trim();
                  const parsedInputNum = Number(rawInputStr);
                  const hasUserTyped = draft.count !== undefined;
                  const actionFieldLabel =
                    action === 'cooked'
                      ? 'Số suất đã nấu'
                      : action === 'delivered'
                        ? 'Số suất giao xuống lớp'
                        : 'Số suất thực nhận';
                  const isInvalidCount =
                    rawInputStr === '' ||
                    !Number.isFinite(parsedInputNum) ||
                    !Number.isSafeInteger(parsedInputNum) ||
                    parsedInputNum <= 0;
                  const inlineCountError =
                    isInvalidCount && hasUserTyped
                      ? `${actionFieldLabel} phải lớn hơn 0.`
                      : '';

                  return (
                    <div className="meal-serving-form">
                      <label style={{ fontWeight: 700, color: '#0f172a', fontSize: '14px' }}>
                        {actionFieldLabel}
                        <input
                          type="number"
                          min="1"
                          max="500"
                          step="1"
                          aria-invalid={Boolean(inlineCountError)}
                          value={draft.count ?? (suggested ?? '')}
                          onChange={(event) => {
                            // NOTE: Giữ nguyên giá trị người dùng vừa nhập (kể cả số âm hoặc 0) để hiển thị lỗi rõ ràng, tuyệt đối không tự ép về '0'.
                            changeDraft(id, { count: event.target.value });
                          }}
                          style={{
                            fontSize: '15px',
                            fontWeight: 700,
                            borderColor: inlineCountError ? '#DC2626' : undefined
                          }}
                        />
                        {inlineCountError && (
                          <small
                            role="alert"
                            style={{
                              display: 'block',
                              marginTop: 4,
                              color: '#B91C1C',
                              fontSize: '12.8px',
                              fontWeight: 700
                            }}
                          >
                            {inlineCountError}
                          </small>
                        )}
                      </label>
                      <label style={{ fontWeight: 700, color: '#0f172a', fontSize: '14px' }}>
                        Ghi chú (nếu lệch số suất)
                        <input
                          maxLength="500"
                          value={draft.note || ''}
                          onChange={(event) => changeDraft(id, { note: event.target.value })}
                          placeholder="Ví dụ: Có 1 bé đến muộn bổ sung suất"
                          style={{ fontSize: '14.5px' }}
                        />
                      </label>
                      <button
                        type="button"
                        className={`button ${action === 'received' ? 'button-emerald' : 'button-primary'}`}
                        disabled={state.saving || isInvalidCount}
                        onClick={() => submit(id, action, suggested)}
                      >
                        {actionButtonLabel[action]}
                      </button>
                    </div>
                  );
                })()}

                {role === 'teacher' && !record?.deliveredAt && (
                  <p style={{ margin: '10px 0 0', fontSize: '14px', color: '#475569', fontWeight: 600 }}>
                    Bộ phận Bếp chưa bàn giao suất ăn xuống lớp. Khi Bếp bấm giao, nút xác nhận nhận suất màu xanh sẽ hiện tại đây.
                  </p>
                )}
              </article>
            );
          })}
          {!classes.length && (
            <div className="teacher-unassigned-card">
              <h3>Chưa có lớp học để xác nhận suất ăn</h3>
              <p>Tài khoản giáo viên sẽ hiển thị sổ nhận suất ăn ngay khi được phân công lớp phụ trách.</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
