import { useCallback, useEffect, useState } from 'react';
import Icon from './Icon';
import {
  confirmReceivedServings,
  getDailyServingPlan,
  getMealServingOperations,
  recordCookedServings,
  recordDeliveredServings
} from '../api/nutrition';
import './MealServingOperations.css';
import { kitchenErrorMessage } from '../utils/kitchenErrorMessage';

const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

export default function MealServingOperations({ role, date: providedDate, classes: providedClasses }) {
  const [ownDate, setOwnDate] = useState(today);
  const date = providedDate || ownDate;
  const [classes, setClasses] = useState([]);
  const [records, setRecords] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [state, setState] = useState({ loading: true, saving: false, error: '', notice: '' });
  const canEdit = date === today();

  const load = useCallback(async () => {
    const [operations, plan] = await Promise.all([
      getMealServingOperations(date),
      providedClasses ? Promise.resolve(null) : getDailyServingPlan(date)
    ]);
    setRecords(operations.data.data || []);
    setClasses(providedClasses || plan.data.data?.classBreakdown || []);
    setState((old) => ({ ...old, loading: false, error: '' }));
  }, [date, providedClasses]);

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

  const changeDraft = (classroomId, patch) =>
    setDrafts((old) => ({ ...old, [classroomId]: { ...old[classroomId], ...patch } }));

  const submit = async (classroomId, action, defaultCount) => {
    const draft = drafts[classroomId] || {};
    const count = draft.count === undefined ? defaultCount : Number(draft.count);
    if (draft.count === '' || !Number.isSafeInteger(count) || count < 0) {
      setState((old) => ({
        ...old,
        error: 'Số suất phải là số nguyên không âm; không được để trống.',
        notice: ''
      }));
      return;
    }
    const payload = { date, count, note: String(draft.note || '').trim() };
    setState((old) => ({ ...old, saving: true, error: '', notice: '' }));
    try {
      if (action === 'cooked') await recordCookedServings(classroomId, payload);
      if (action === 'delivered') await recordDeliveredServings(classroomId, payload);
      if (action === 'received') await confirmReceivedServings(classroomId, payload);
      setDrafts((old) => ({ ...old, [classroomId]: {} }));
      setState((old) => ({ ...old, loading: true, saving: false, notice: 'Đã xác nhận lưu số suất ăn thành công.' }));
      load().catch(() =>
        setState((old) => ({
          ...old,
          loading: false,
          error: 'Đã lưu số suất, nhưng chưa tải lại được sổ. Hãy làm mới trang trước khi thao tác tiếp.',
          notice: ''
        }))
      );
    } catch (error) {
      setState((old) => ({
        ...old,
        saving: false,
        error: kitchenErrorMessage(error, 'Không thể lưu số suất.'),
        notice: ''
      }));
    }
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
        {!providedDate && (
          <label style={{ fontWeight: 700, color: '#0f172a', fontSize: '14px' }}>
            Ngày phục vụ
            <input
              type="date"
              value={ownDate}
              onChange={(event) => {
                setOwnDate(event.target.value);
                setState((old) => ({ ...old, loading: true, error: '', notice: '' }));
              }}
            />
          </label>
        )}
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
            const action =
              role === 'chef'
                ? record?.deliveredAt
                  ? ''
                  : drafts[id]?.mode || (record ? 'delivered' : 'cooked')
                : role === 'teacher' && record?.deliveredAt && !record?.receivedAt
                  ? 'received'
                  : '';
            const suggested =
              action === 'cooked'
                ? classroom.recommendedServings
                : action === 'delivered'
                  ? record.cookedCount
                  : record?.deliveredCount;
            const draft = drafts[id] || {};

            return (
              <article key={id} style={{ border: '1.5px solid #DFD3B6', borderRadius: '14px' }}>
                <div className="meal-serving-class">
                  <div>
                    <strong style={{ fontSize: '17px', color: '#0f172a' }}>Lớp {classroom.className}</strong>
                    <small style={{ fontSize: '13.5px', color: '#334155', fontWeight: 600 }}>
                      {classroom.unmarkedCount > 0
                        ? `⚠ Còn ${classroom.unmarkedCount} trẻ chưa điểm danh sáng`
                        : '✓ Đã điểm danh buổi sáng đầy đủ'}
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
                        : record
                          ? 'Bếp đã nấu, chờ giao'
                          : 'Bếp chưa ghi nấu'}
                  </span>
                </div>

                <div className="meal-serving-counts">
                  <div>
                    <small style={{ color: '#334155', fontWeight: 700 }}>Có mặt điểm danh</small>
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

                {record?.plannedAtCook !== undefined && record.plannedAtCook !== classroom.recommendedServings && (
                  <p className="meal-serving-change" style={{ fontSize: '14px', fontWeight: 600 }}>
                    Lưu ý: Sĩ số điểm danh thay đổi từ {record.plannedAtCook} suất (lúc nấu) sang{' '}
                    {classroom.recommendedServings} suất hiện tại.
                  </p>
                )}

                {role === 'chef' && canEdit && record && !record.deliveredAt && (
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

                {canEdit && action && (
                  <div className="meal-serving-form">
                    <label style={{ fontWeight: 700, color: '#0f172a', fontSize: '14px' }}>
                      Số suất thực nhận
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={draft.count ?? suggested}
                        onChange={(event) => changeDraft(id, { count: event.target.value })}
                        style={{ fontSize: '15px', fontWeight: 700 }}
                      />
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
                      disabled={state.saving}
                      onClick={() => submit(id, action, suggested)}
                    >
                      {actionButtonLabel[action]}
                    </button>
                  </div>
                )}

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
