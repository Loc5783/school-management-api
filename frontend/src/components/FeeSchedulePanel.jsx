import { useEffect, useMemo, useState } from 'react';
import { confirmAction } from '../utils/confirmDialog';
import { formatVietnamDate, formatVietnamPeriod } from '../utils/dateHelpers';
import { deleteFeeSchedule, getFeeSchedules, saveFeeSchedule } from '../api/finance';
import CurrencyInput from './ui/CurrencyInput';
import DatePickerInput from './ui/DatePickerInput';
import './FeeSchedulePanel.css';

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

const money = (value) => `${new Intl.NumberFormat('vi-VN').format(Number(value) || 0)} đ`;

const defaultDueDateForPeriod = (periodStr) => {
  const match = String(periodStr || '').match(/^(0[1-9]|1[0-2])-(\d{4})$/);
  if (!match) return '';
  return `${match[2]}-${match[1]}-10`;
};

const priorPeriodOf = (periodStr) => {
  const match = String(periodStr || '').match(/^(0[1-9]|1[0-2])-(\d{4})$/);
  if (!match) return '';
  const mm = Number(match[1]);
  const yyyy = Number(match[2]);
  const prev = new Date(yyyy, mm - 2, 1);
  return `${String(prev.getMonth() + 1).padStart(2, '0')}-${prev.getFullYear()}`;
};

const makeEmpty = (periodStr) => ({
  classroomId: '',
  tuitionBase: 1500000,
  mealFee: 600000,
  busFee: 0,
  extraFee: 0,
  discount: 0,
  dueDate: defaultDueDateForPeriod(periodStr),
  note: ''
});

export default function FeeSchedulePanel({
  period,
  classrooms,
  onApply,
  onUse,
  onNotice = () => {},
  onError = () => {},
  onOpenImport,
  onExport,
  exporting
}) {
  const handleApplySchedule = onApply || onUse || (() => {});
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(() => makeEmpty(period));
  const [saving, setSaving] = useState(false);
  const [copyingPrev, setCopyingPrev] = useState(false);
  const [deletingId, setDeletingId] = useState('');

  const activeClassroomMap = useMemo(() => {
    const map = new Map();
    for (const cls of classrooms || []) {
      if (cls?._id) map.set(String(cls._id), cls);
    }
    return map;
  }, [classrooms]);

  const resolveScheduleClassInfo = (item) => {
    const rawId = item?.classroomId?._id || item?.classroomId || '';
    if (!rawId) {
      return {
        label: item?.classroomName || 'Tất cả lớp (Mặc định)',
        isArchived: false
      };
    }
    const activeCls = activeClassroomMap.get(String(rawId));
    const explicitInactive =
      (item?.classroomStatus && item.classroomStatus !== 'active') ||
      (item?.classroomId?.status && item.classroomId.status !== 'active');
    const missingFromActiveList = Array.isArray(classrooms) && !activeCls;
    return {
      label: activeCls?.name || item?.classroomId?.name || item?.classroomName || 'Lớp học lưu trữ',
      isArchived: Boolean(explicitInactive || missingFromActiveList)
    };
  };

  const load = () => getFeeSchedules(period).then((res) => setItems(res.data.data || [])).catch(() => setItems([]));

  useEffect(() => {
    load();
  }, [period]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    onError('');
    try {
      const res = await saveFeeSchedule({ ...form, period });
      onNotice(res.data.message || 'Đã lưu biểu phí mẫu thành công.');
      setForm(makeEmpty(period));
      await load();
    } catch (err) {
      onError(err.response?.data?.message || 'Không thể lưu mức thu.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyPreviousMonth = async () => {
    const prevPeriod = priorPeriodOf(period);
    if (!prevPeriod || copyingPrev || saving || Boolean(deletingId)) return;
    const confirmed = await confirmAction(
      `Xác nhận sao chép biểu phí mẫu từ kỳ trước (${formatVietnamPeriod(prevPeriod)}) sang kỳ ${formatVietnamPeriod(period)}?`
    );
    if (!confirmed) return;
    setCopyingPrev(true);
    onError('');
    try {
      const prevRes = await getFeeSchedules(prevPeriod);
      const prevList = prevRes.data?.data || [];
      if (!prevList.length) {
        onError(`Không tìm thấy biểu phí mẫu nào ở kỳ trước (${formatVietnamPeriod(prevPeriod)}) để sao chép.`);
        return;
      }
      const nextDueDate = defaultDueDateForPeriod(period);
      for (const sch of prevList) {
        await saveFeeSchedule({
          period,
          classroomId: sch.classroomId?._id || sch.classroomId || '',
          tuitionBase: sch.tuitionBase || 0,
          mealFee: sch.mealFee || 0,
          busFee: sch.busFee || 0,
          extraFee: sch.extraFee || 0,
          discount: sch.discount || 0,
          dueDate: nextDueDate,
          note: sch.note || '',
          additionalItems: sch.additionalItems || []
        });
      }
      await load();
      onNotice(`Đã sao chép ${prevList.length} biểu phí mẫu từ kỳ ${formatVietnamPeriod(prevPeriod)} sang kỳ ${formatVietnamPeriod(period)}.`);
    } catch (err) {
      onError(err.response?.data?.message || 'Không thể sao chép biểu phí kỳ trước.');
    } finally {
      setCopyingPrev(false);
    }
  };

  const remove = async (item) => {
    if (deletingId || saving || copyingPrev) return;
    const { label } = resolveScheduleClassInfo(item);
    if (!(await confirmAction(`Xóa mức thu mẫu của "${label}" kỳ ${formatVietnamPeriod(item.period)}?`))) return;
    setDeletingId(String(item._id));
    onError('');
    try {
      const res = await deleteFeeSchedule(item._id);
      onNotice(res.data.message);
      await load();
    } catch (err) {
      onError(err.response?.data?.message || 'Không thể xóa mức thu.');
    } finally {
      setDeletingId('');
    }
  };

  const previewSum = Math.max(
    0,
    (Number(form.tuitionBase) || 0) +
      (Number(form.mealFee) || 0) +
      (Number(form.busFee) || 0) +
      (Number(form.extraFee) || 0) -
      (Number(form.discount) || 0)
  );

  return (
    <section className="content-card finance-form-card">
      <div className="card-heading fee-schedule-card-heading">
        <div>
          <p className="card-kicker">BƯỚC CHUẨN BỊ BIỂU PHÍ CHUẨN</p>
          <h2>Biểu phí mẫu kỳ {formatVietnamPeriod(period)}</h2>
          <p className="fee-schedule-subtitle">
            Thiết lập mức thu chuẩn cho toàn trường hoặc riêng từng khối/lớp (Nhà trẻ, Mẫu giáo) trước khi phát hành kỳ thu tiền.
          </p>
        </div>
        <div className="fee-schedule-header-actions">
          <button
            type="button"
            className="button button-soft-emerald"
            onClick={handleCopyPreviousMonth}
            disabled={copyingPrev || saving || Boolean(deletingId)}
          >
            {copyingPrev ? 'Đang sao chép...' : `Sao chép từ kỳ ${formatVietnamPeriod(priorPeriodOf(period))}`}
          </button>
          {onOpenImport && (
            <button type="button" className="button button-secondary" onClick={onOpenImport}>
              Nhập từ Excel
            </button>
          )}
          {onExport && (
            <button type="button" className="button button-secondary" onClick={onExport} disabled={exporting}>
              {exporting ? 'Đang xuất...' : 'Xuất Excel'}
            </button>
          )}
        </div>
      </div>

      <form className="student-form-grid fee-schedule-form-grid" onSubmit={submit}>
        <label>
          Phạm vi áp dụng
          <select value={form.classroomId} onChange={(e) => setForm({ ...form, classroomId: e.target.value })}>
            <option value="">Tất cả lớp (Mặc định toàn trường)</option>
            {classrooms.map((item) => (
              <option key={item._id} value={item._id}>
                Riêng lớp: {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Hạn đóng tiền dự kiến *
          <DatePickerInput required value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
        </label>
        <label>
          Học phí chính
          <CurrencyInput min={0} value={form.tuitionBase} onChange={(e) => setForm({ ...form, tuitionBase: e.target.value })} />
          <small style={{ color: '#1B6B32', fontWeight: 700 }}>{money(form.tuitionBase)}</small>
        </label>
        <label>
          Tiền ăn bán trú (22 ngày chuẩn)
          <CurrencyInput min={0} value={form.mealFee} onChange={(e) => setForm({ ...form, mealFee: e.target.value })} />
          <small style={{ color: '#1B6B32', fontWeight: 700 }}>{money(form.mealFee)}</small>
        </label>
        <label>
          Tiền xe đưa đón
          <CurrencyInput min={0} value={form.busFee} onChange={(e) => setForm({ ...form, busFee: e.target.value })} />
          <small style={{ color: '#64748b' }}>{money(form.busFee)}</small>
        </label>
        <label>
          Khoản thu khác (năng khiếu/học phẩm)
          <CurrencyInput min={0} value={form.extraFee} onChange={(e) => setForm({ ...form, extraFee: e.target.value })} />
          <small style={{ color: '#64748b' }}>{money(form.extraFee)}</small>
        </label>
        <label>
          Miễn giảm mặc định
          <CurrencyInput min={0} value={form.discount} onChange={(e) => setForm({ ...form, discount: e.target.value })} />
          <small style={{ color: '#b91c1c' }}>- {money(form.discount)}</small>
        </label>
        <label>
          Ghi chú biểu phí
          <input value={form.note} maxLength={300} placeholder="VD: Khối Nhà trẻ 18–36 tháng..." onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </label>
        <div className="form-wide fee-schedule-summary-bar">
          <span className="fee-schedule-summary-text">
            Tổng mức thu chuẩn / 1 học sinh: <strong>{money(previewSum)}</strong>
          </span>
          <button className="button button-primary" disabled={saving}>
            {saving ? 'Đang lưu...' : 'Lưu biểu phí mẫu'}
          </button>
        </div>
      </form>

      <div className="fee-schedule-list-section">
        <div className="fee-schedule-list-head">
          <strong>Danh sách biểu phí mẫu đã lưu kỳ {formatVietnamPeriod(period)}</strong>
          <span className="fee-schedule-count-pill">{items.length} biểu phí</span>
        </div>

        <div className="student-table-wrap fee-schedule-list">
          <table className="data-table">
            <thead>
              <tr>
                <th>Phạm vi áp dụng</th>
                <th>Học phí</th>
                <th>Tiền ăn</th>
                <th>Khác &amp; Giảm trừ</th>
                <th>Tổng chuẩn/bé</th>
                <th>Hạn đóng</th>
                <th>Thao tác nhanh</th>
              </tr>
            </thead>
            <tbody>
              {items.length ? (
                items.map((item) => {
                  const classInfo = resolveScheduleClassInfo(item);
                  const isDeletingRow = deletingId === String(item._id);
                  return (
                    <tr key={item._id}>
                      <td>
                        <div className="fee-schedule-scope-cell">
                          <strong>
                            {classInfo.label}
                            {classInfo.isArchived && (
                              <span style={archivedClassTagStyle}>(Lớp đã lưu trữ)</span>
                            )}
                          </strong>
                          {item.note && <small>{item.note}</small>}
                        </div>
                      </td>
                      <td>{money(item.tuitionBase)}</td>
                      <td>{money(item.mealFee)}</td>
                      <td>
                        +{money((item.busFee || 0) + (item.extraFee || 0))} / -{money(item.discount || 0)}
                      </td>
                      <td>
                        <strong style={{ color: '#15803D' }}>{money(item.totalAmount)}</strong>
                      </td>
                      <td>{formatVietnamDate(item.dueDate, '—')}</td>
                      <td>
                        <div className="classroom-actions">
                          <button
                            type="button"
                            className="button button-primary"
                            disabled={Boolean(deletingId) || classInfo.isArchived}
                            title={classInfo.isArchived ? 'Lớp đã lưu trữ nên không thể áp dụng tạo kỳ thu mới' : undefined}
                            onClick={() => handleApplySchedule(item)}
                          >
                            Dùng tạo kỳ thu →
                          </button>
                          <button
                            type="button"
                            className="button button-danger"
                            disabled={Boolean(deletingId) || saving || copyingPrev}
                            aria-busy={isDeletingRow}
                            onClick={() => remove(item)}
                          >
                            {isDeletingRow ? 'Đang xóa...' : 'Xóa'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan="7" className="fee-schedule-empty-cell">
                    Chưa có biểu phí mẫu cho kỳ {formatVietnamPeriod(period)}. Bạn có thể bấm &ldquo;Sao chép từ kỳ {formatVietnamPeriod(priorPeriodOf(period))}&rdquo; hoặc lưu mẫu mới ở trên.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
