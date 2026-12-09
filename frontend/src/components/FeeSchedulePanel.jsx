import { useEffect, useState } from 'react';
import { confirmAction } from '../utils/confirmDialog';
import { deleteFeeSchedule, getFeeSchedules, saveFeeSchedule } from '../api/finance';
import './FeeSchedulePanel.css';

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
    if (!prevPeriod || copyingPrev) return;
    setCopyingPrev(true);
    onError('');
    try {
      const prevRes = await getFeeSchedules(prevPeriod);
      const prevList = prevRes.data?.data || [];
      if (!prevList.length) {
        onError(`Không tìm thấy biểu phí mẫu nào ở kỳ trước (${prevPeriod}) để sao chép.`);
        return;
      }
      const nextDueDate = defaultDueDateForPeriod(period);
      for (const sch of prevList) {
        await saveFeeSchedule({
          period,
          classroomId: sch.classroomId || '',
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
      onNotice(`Đã sao chép ${prevList.length} biểu phí mẫu từ kỳ ${prevPeriod} sang kỳ ${period}.`);
    } catch (err) {
      onError(err.response?.data?.message || 'Không thể sao chép biểu phí kỳ trước.');
    } finally {
      setCopyingPrev(false);
    }
  };

  const remove = async (item) => {
    if (!(await confirmAction(`Xóa mức thu mẫu của ${item.classroomName || 'Tất cả lớp'} kỳ ${item.period}?`))) return;
    try {
      const res = await deleteFeeSchedule(item._id);
      onNotice(res.data.message);
      await load();
    } catch (err) {
      onError(err.response?.data?.message || 'Không thể xóa mức thu.');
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
      <div className="card-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <p className="card-kicker">BƯỚC CHUẨN BỊ BIỂU PHÍ CHUẨN</p>
          <h2>Biểu phí mẫu kỳ {period}</h2>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
            Thiết lập mức thu chuẩn cho toàn trường hoặc riêng từng khối/lớp (Nhà trẻ, Mẫu giáo) trước khi phát hành kỳ thu tiền.
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            className="button button-soft-emerald"
            onClick={handleCopyPreviousMonth}
            disabled={copyingPrev}
          >
            {copyingPrev ? 'Đang sao chép...' : `Sao chép từ kỳ ${priorPeriodOf(period)}`}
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

      <form className="student-form-grid" onSubmit={submit}>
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
          <input
            type="date"
            required
            value={form.dueDate}
            onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
          />
        </label>
        <label>
          Học phí chính
          <input type="number" min="0" value={form.tuitionBase} onChange={(e) => setForm({ ...form, tuitionBase: e.target.value })} />
          <small style={{ color: '#1B6B32', fontWeight: 700 }}>{money(form.tuitionBase)}</small>
        </label>
        <label>
          Tiền ăn bán trú (22 ngày chuẩn)
          <input type="number" min="0" value={form.mealFee} onChange={(e) => setForm({ ...form, mealFee: e.target.value })} />
          <small style={{ color: '#1B6B32', fontWeight: 700 }}>{money(form.mealFee)}</small>
        </label>
        <label>
          Tiền xe đưa đón
          <input type="number" min="0" value={form.busFee} onChange={(e) => setForm({ ...form, busFee: e.target.value })} />
          <small style={{ color: '#64748b' }}>{money(form.busFee)}</small>
        </label>
        <label>
          Khoản thu khác (năng khiếu/học phẩm)
          <input type="number" min="0" value={form.extraFee} onChange={(e) => setForm({ ...form, extraFee: e.target.value })} />
          <small style={{ color: '#64748b' }}>{money(form.extraFee)}</small>
        </label>
        <label>
          Miễn giảm mặc định
          <input type="number" min="0" value={form.discount} onChange={(e) => setForm({ ...form, discount: e.target.value })} />
          <small style={{ color: '#b91c1c' }}>- {money(form.discount)}</small>
        </label>
        <label>
          Ghi chú biểu phí
          <input value={form.note} maxLength={300} placeholder="VD: Khối Nhà trẻ 18–36 tháng..." onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </label>
        <div
          className="full-width"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            padding: '12px 16px',
            borderRadius: 12,
            background: '#F4FBF6',
            border: '1px solid #C5E4B3'
          }}
        >
          <span style={{ fontSize: 14, color: '#1E293B' }}>
            Tổng mức thu chuẩn / 1 học sinh: <strong style={{ fontSize: 17, color: '#15803D' }}>{money(previewSum)}</strong>
          </span>
          <button className="button button-primary" disabled={saving}>
            {saving ? 'Đang lưu...' : 'Lưu biểu phí mẫu'}
          </button>
        </div>
      </form>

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
              items.map((item) => (
                <tr key={item._id}>
                  <td>
                    <strong>{item.classroomName || 'Tất cả lớp (Mặc định)'}</strong>
                    {item.note && <small style={{ display: 'block', color: '#64748b' }}>{item.note}</small>}
                  </td>
                  <td>{money(item.tuitionBase)}</td>
                  <td>{money(item.mealFee)}</td>
                  <td>
                    +{money((item.busFee || 0) + (item.extraFee || 0))} / -{money(item.discount || 0)}
                  </td>
                  <td>
                    <strong style={{ color: '#15803D' }}>{money(item.totalAmount)}</strong>
                  </td>
                  <td>{new Date(item.dueDate).toLocaleDateString('vi-VN')}</td>
                  <td>
                    <div className="classroom-actions">
                      <button type="button" className="button button-primary" onClick={() => handleApplySchedule(item)}>
                        Dùng tạo kỳ thu →
                      </button>
                      <button type="button" className="button button-danger" onClick={() => remove(item)}>
                        Xóa
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan="7" className="history-empty">
                  Chưa có biểu phí mẫu cho kỳ {period}. Bạn có thể bấm &ldquo;Sao chép từ kỳ {priorPeriodOf(period)}&rdquo; hoặc lưu mẫu mới ở trên.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
