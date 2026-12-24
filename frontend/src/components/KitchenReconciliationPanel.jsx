import { useCallback, useEffect, useState } from 'react';
import { confirmAction } from '../utils/confirmDialog';
import { Link } from 'react-router-dom';
import { closeKitchenReconciliation, getKitchenReconciliation } from '../api/nutrition';
import './KitchenReconciliationPanel.css';
import { kitchenErrorMessage } from '../utils/kitchenErrorMessage';

const MIN_EXPLANATION_LEN = 5;
const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
const shown = (value) => (value === null || value === undefined ? '—' : value);
const movementLabels = {
  export: 'Xuất chế biến',
  return: 'Hoàn nguyên liệu',
  spoilage: 'Hủy lô',
  adjustment: 'Điều chỉnh kiểm kê'
};
const mealLabels = {
  breakfast: 'Bữa sáng',
  morningSnack: 'Phụ sáng',
  lunch: 'Bữa trưa',
  afternoonSnack: 'Phụ chiều'
};

export default function KitchenReconciliationPanel({ date, role, campus = '' }) {
  const [report, setReport] = useState(null);
  const [note, setNote] = useState('');
  const [leftover, setLeftover] = useState(0);
  const [disposed, setDisposed] = useState(0);
  const [state, setState] = useState({ loading: true, saving: false, error: '', notice: '' });
  const load = useCallback(async () => {
    try {
      const response = await getKitchenReconciliation(date, campus && campus !== 'all' ? { campus } : {});
      setReport(response.data.data);
      setState((old) => ({ ...old, loading: false, error: '' }));
      return response.data.data;
    } catch (error) {
      setReport(null);
      setState((old) => ({
        ...old,
        loading: false,
        error: kitchenErrorMessage(error, 'Không cập nhật được đối chiếu cuối ngày.'),
        notice: ''
      }));
      throw error;
    }
  }, [date, campus]);

  useEffect(() => {
    let active = true;
    getKitchenReconciliation(date, campus && campus !== 'all' ? { campus } : {})
      .then((response) => {
        if (active) {
          setReport(response.data.data);
          setState((old) => ({ ...old, loading: false, error: '' }));
        }
      })
      .catch((error) => {
        if (active) {
          setReport(null);
          setState((old) => ({
            ...old,
            loading: false,
            error: kitchenErrorMessage(error, 'Không tải được đối chiếu cuối ngày.')
          }));
        }
      });
    return () => {
      active = false;
    };
  }, [date, campus]);

  const close = async () => {
    if (state.saving) return;
    const warningsList = report?.warnings || [];
    const confirmText =
      warningsList.length > 0
        ? `Chốt & bàn giao bếp ngày ${date} kèm biên bản giải trình (${warningsList.length} cảnh báo)? Số liệu suất ăn sẽ khóa sau khi chốt.`
        : `Chốt báo cáo bếp ngày ${date}? Số liệu suất ăn sẽ không thể sửa sau khi chốt.`;
    if (!(await confirmAction(confirmText))) return;
    setState((old) => ({ ...old, saving: true, error: '', notice: '' }));
    try {
      const response = await closeKitchenReconciliation({
        date,
        ...(campus && campus !== 'all' ? { campus } : {}),
        note: note.trim(),
        leftoverCookedCount: Number(leftover),
        disposedCookedCount: Number(disposed)
      });
      setReport((old) => (old ? { ...old, closing: response.data.data } : old));
      setState((old) => ({ ...old, saving: false, notice: 'Đã chốt & lưu biên bản bàn giao cuối ngày.' }));
    } catch (error) {
      setState((old) => ({
        ...old,
        saving: false,
        error: kitchenErrorMessage(error, 'Không thể chốt ngày. Vui lòng kiểm tra lại.'),
        notice: ''
      }));
    }
  };

  const warnings = report?.warnings || [];
  const blockers = report?.blockers || [];
  const skippedUnpublished = report?.skippedUnpublishedClasses || [];
  const undeliveredCooked = report
    ? Math.max(0, (report?.totals?.cooked || 0) - (report?.totals?.delivered || 0))
    : 0;
  const requiresExplanation = Boolean(
    report && (warnings.length > 0 || report.hasVariance || Number(disposed) > 0)
  );
  const trimmedNoteLen = note.trim().length;
  const isNoteValid = !requiresExplanation || trimmedNoteLen >= MIN_EXPLANATION_LEN;
  const areCountsValid =
    leftover !== '' &&
    disposed !== '' &&
    Number.isSafeInteger(Number(leftover)) &&
    Number.isSafeInteger(Number(disposed)) &&
    Number(leftover) >= 0 &&
    Number(disposed) >= 0 &&
    Number(leftover) + Number(disposed) === undeliveredCooked;

  return (
    <section className="content-card kitchen-reconciliation">
      <div className="chef-section-heading">
        <div>
          <p className="card-kicker">ĐỐI CHIẾU CUỐI NGÀY</p>
          <h2>Suất ăn &amp; sổ kho</h2>
        </div>
        <button
          type="button"
          className="button button-secondary"
          disabled={state.loading || state.saving}
          onClick={() => {
            setState((old) => ({ ...old, loading: true, error: '' }));
            load().catch(() => {});
          }}
        >
          Làm mới
        </button>
      </div>
      {state.loading && <p className="chef-empty">Đang tải đối chiếu...</p>}
      {state.error && (
        <p className="kr-error" role="alert">
          {state.error}
        </p>
      )}
      {state.notice && (
        <p className="kr-success" role="status">
          {state.notice}
        </p>
      )}
      {report && (
        <>
          {report.closing && (
            <div className="kr-closed" style={{ flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 18px' }}>
                <strong>Đã chốt lúc {new Date(report.closing.closedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false })}</strong>
                <span>
                  Suất nấu chưa giao còn lại: {report.closing.leftoverCookedCount} · Đã hủy:{' '}
                  {report.closing.disposedCookedCount}
                </span>
              </div>
              <span>
                <strong>Ghi chú / Giải trình bàn giao:</strong>{' '}
                {report.closing.explanationNote ?? report.closing.note ?? 'Không có'}
              </span>
              {report.closing.recordedWarnings?.length > 0 && (
                <div style={{ fontSize: 12.5, color: '#92400E', marginTop: 2 }}>
                  <strong>Cảnh báo ghi nhận trong biên bản chốt:</strong>{' '}
                  {report.closing.recordedWarnings.join(' · ')}
                </div>
              )}
            </div>
          )}

          <p className="kr-hint">
            Chỉ đối chiếu các lớp đã áp thực đơn công bố trong ngày.{' '}
            {report.closing
              ? 'Bản chốt bên dưới lưu số liệu tại thời điểm bàn giao.'
              : 'Nếu còn cảnh báo kiểm thực hoặc chênh lệch suất, nhập lý do giải trình để hoàn tất chốt sổ.'}
          </p>

          {!report.closing && skippedUnpublished.length > 0 && (
            <div
              role="status"
              style={{
                margin: '0 23px 14px',
                padding: '9px 13px',
                borderRadius: 10,
                background: '#F8FAFC',
                border: '1px solid #CBD5E1',
                color: '#334155',
                fontSize: 13
              }}
            >
              Không tính vào điều kiện chốt ngày {skippedUnpublished.length} lớp chưa có thực đơn công bố hôm nay:{' '}
              <strong>{skippedUnpublished.join(', ')}</strong>.
            </div>
          )}

          {!report.closing && report.safety?.length > 0 && (
            <div className="kr-safety">
              {report.safety.map((meal) => (
                <span
                  key={meal.mealType}
                  className={meal.ready && !meal.allergyConflicts ? 'is-ready' : 'is-pending'}
                >
                  {mealLabels[meal.mealType] || meal.mealType}:{' '}
                  {meal.allergyConflicts
                    ? `${meal.allergyConflicts} xung đột dị ứng chưa xử lý`
                    : meal.ready
                      ? 'đã kiểm thực'
                      : 'chưa hoàn tất kiểm thực'}
                </span>
              ))}
              {(report?.totals?.allergyTrays || 0) > 0 && (
                <span className="is-ready">
                  Khay thay thế dị ứng an toàn hôm nay: {report.totals.allergyTrays} khay
                </span>
              )}
            </div>
          )}

          <div className="kr-scroll">
            <table>
              <thead>
                <tr>
                  <th>Lớp</th>
                  <th>Theo điểm danh</th>
                  <th>Đã nấu</th>
                  <th>Đã giao</th>
                  <th>Lớp nhận</th>
                  <th>Ghi chú chênh lệch</th>
                </tr>
              </thead>
              <tbody>
                {(report?.closing?.rows || report?.rows || []).map((row) => {
                  const isUnpublishedSkipped = row.isScopedForMenu === false && row.cooked === null;
                  const rowVariance =
                    !isUnpublishedSkipped &&
                    row.cooked !== null &&
                    row.cooked !== undefined &&
                    (row.planned !== row.cooked ||
                      row.cooked !== row.delivered ||
                      row.delivered !== row.received);
                  return (
                    <tr key={row.classroomId} className={rowVariance ? 'kr-variance' : ''}>
                      <td>{row.className}</td>
                      <td>{isUnpublishedSkipped ? '—' : row.planned}</td>
                      <td>{shown(row.cooked)}</td>
                      <td>{shown(row.delivered)}</td>
                      <td>{shown(row.received)}</td>
                      <td>
                        {row.notes?.map((entry) => entry.note).join('; ') ||
                          (isUnpublishedSkipped
                            ? 'Chưa áp thực đơn công bố (bỏ qua đối chiếu)'
                            : row.cooked === null && row.planned === 0
                              ? 'Không có suất'
                              : '—')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="kr-stock">
            <div className="chef-section-heading">
              <div>
                <p className="card-kicker">PHÁT SINH SỔ KHO</p>
                <h3>Nguyên liệu ghi sổ trong ngày</h3>
              </div>
              <Link className="button button-secondary" to="/nutrition?tab=inventory">
                Xem phiếu kho
              </Link>
            </div>
            <p className="kr-hint">
              Xuất, hoàn trả, hủy lô và điều chỉnh kiểm kê theo thời điểm ghi sổ.
            </p>
            <div className="kr-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Nguyên liệu</th>
                    <th>Xuất</th>
                    <th>Hoàn trả</th>
                    <th>Hủy lô</th>
                    <th>Điều chỉnh</th>
                  </tr>
                </thead>
                <tbody>
                  {(report?.closing?.stockMovements || report?.stockMovements || []).map((item) => (
                    <tr key={`${item.ingredientId}-${item.unit}`}>
                      <td>{item.ingredientName}</td>
                      <td>
                        {item.exported} {item.unit}
                      </td>
                      <td>
                        {item.returned} {item.unit}
                      </td>
                      <td>
                        {item.spoiled} {item.unit}
                      </td>
                      <td>
                        {item.adjusted || 0} {item.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!(report?.closing?.stockMovements || report?.stockMovements || []).length && (
                <p className="chef-empty">Chưa có phát sinh xuất, hoàn, hủy hoặc điều chỉnh nguyên liệu trong ngày.</p>
              )}
            </div>
            {(report?.closing?.stockTransactions || report?.stockTransactions || []).length > 0 && (
              <details className="kr-transactions">
                <summary>
                  Đối chiếu từng phiếu và lô ({(report?.closing?.stockTransactions || report?.stockTransactions || []).length})
                </summary>
                <div className="kr-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Thời điểm</th>
                        <th>Loại phiếu</th>
                        <th>Nguyên liệu</th>
                        <th>Số lượng</th>
                        <th>Lô / phiếu nguồn</th>
                        <th>Lý do</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(report?.closing?.stockTransactions || report?.stockTransactions || []).map((item) => (
                        <tr key={item.transactionId}>
                          <td>{new Date(item.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false })}</td>
                          <td>{movementLabels[item.type] || item.type}</td>
                          <td>{item.ingredientName}</td>
                          <td>
                            {item.quantity} {item.unit}
                          </td>
                          <td>
                            {item.lotAllocations
                              ?.map((lot) => `${lot.batchNumber}: ${lot.quantity} ${lot.unit}`)
                              .join('; ') ||
                              item.batchNumber ||
                              '—'}
                            {item.sourceExportTransactionId && (
                              <small className="kr-source">Hoàn từ phiếu {item.sourceExportTransactionId}</small>
                            )}
                          </td>
                          <td>{item.reason || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
          </div>

          {!report.closing && (
            <div className="kr-footer">
              {blockers.length > 0 && (
                <div className="kr-blockers" role="status">
                  <strong>Chưa thể chốt:</strong>
                  <ul>
                    {blockers.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {blockers.length === 0 && warnings.length > 0 && (
                <div
                  className="kr-blockers"
                  role="status"
                  style={{ background: '#FFFBEB', border: '1px solid #FCD34D', color: '#92400E' }}
                >
                  <strong>Cảnh báo cần giải trình trước khi chốt ngày ({warnings.length}):</strong>
                  <ul>
                    {warnings.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                  <small style={{ display: 'block', marginTop: 6, color: '#78350F', fontWeight: 600 }}>
                    Bếp trưởng vẫn có thể chốt &amp; bàn giao ngày khi nhập rõ Lý do giải trình (≥ {MIN_EXPLANATION_LEN}{' '}
                    ký tự) bên dưới để lưu vào biên bản.
                  </small>
                </div>
              )}

              <p className="kr-hint">
                Có {undeliveredCooked} suất đã nấu nhưng chưa giao lớp. Ghi số suất còn lại và số suất thực tế đã hủy.
              </p>
              <div className="kr-counts">
                <label>
                  Suất nấu còn lại
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={leftover}
                    onChange={(event) => setLeftover(event.target.value)}
                  />
                </label>
                <label>
                  Suất nấu đã hủy
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={disposed}
                    onChange={(event) => setDisposed(event.target.value)}
                  />
                </label>
              </div>
              {!areCountsValid && (
                <p className="kr-error" role="status" style={{ margin: 0 }}>
                  Tổng suất còn lại và đã hủy phải đúng bằng số suất nấu chưa giao ({undeliveredCooked} suất).
                </p>
              )}

              <label htmlFor="kr-note">
                Ghi chú / Lý do giải trình chốt ngày{' '}
                {requiresExplanation
                  ? `(bắt buộc ≥ ${MIN_EXPLANATION_LEN} ký tự do có cảnh báo / chênh lệch)`
                  : '(nếu có)'}
              </label>
              <textarea
                id="kr-note"
                value={note}
                maxLength={2000}
                onChange={(event) => setNote(event.target.value)}
                placeholder={
                  requiresExplanation
                    ? 'Nhập lý do giải trình (tối thiểu 5 ký tự) để hoàn tất chốt & lưu biên bản...'
                    : 'Ghi chú bàn giao ca bếp cuối ngày (tùy chọn)...'
                }
              />
              {requiresExplanation && trimmedNoteLen > 0 && trimmedNoteLen < MIN_EXPLANATION_LEN && (
                <small role="alert" style={{ color: '#B91C1C', fontWeight: 700 }}>
                  Lý do giải trình chốt ngày phải có ít nhất {MIN_EXPLANATION_LEN} ký tự.
                </small>
              )}

              <button
                type="button"
                className="button button-primary"
                disabled={
                  !['chef', 'admin', 'principal'].includes(role) ||
                  date !== today() ||
                  state.saving ||
                  blockers.length > 0 ||
                  !isNoteValid ||
                  !areCountsValid
                }
                onClick={close}
              >
                {state.saving ? 'Đang chốt...' : 'Chốt & bàn giao ngày'}
              </button>
              {date !== today() && <small>Chỉ chốt được ngày phục vụ hiện tại.</small>}
            </div>
          )}
        </>
      )}
    </section>
  );
}
