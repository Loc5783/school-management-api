/**
 * @fileoverview Trang Bảng Chấm Công Cá Nhân (`/my-timesheet` — `MyTimesheetPage.jsx`).
 * Cho phép mọi nhân sự trong trường (Giáo viên, Bếp, Kế toán, Bảo vệ, Nhân sự, Ban Giám hiệu)
 * theo dõi minh bạch giờ vào/ra, số giờ làm, công ngày (1.0 / 0.5), ngày phép và gửi đơn bổ sung công.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../../../components/AppShell';
import Icon from '../../../components/Icon';
import SkeletonState from '../../../components/ui/SkeletonState';
import EmptyStateCard from '../../../components/ui/EmptyStateCard';
import { getMyMonthlyTimesheet, resolveTimesheetApiError } from '../api/timesheetApi';
import TimesheetDayDetailTable from '../components/TimesheetDayDetailTable';
import '../styles/timesheet.css';

const now = new Date();

export default function MyTimesheetPage() {
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [payload, setPayload] = useState({
    period: { month: now.getMonth() + 1, year: now.getFullYear(), standardWorkDays: 26 },
    timesheet: null
  });

  const loadMine = useCallback(async (msg = '') => {
    setLoading(true);
    setError('');
    if (typeof msg === 'string' && msg) setNotice(msg);
    try {
      const res = await getMyMonthlyTimesheet({ month, year });
      setPayload(res.data?.data || { period: { month, year, standardWorkDays: 26 }, timesheet: null });
    } catch (err) {
      setError(resolveTimesheetApiError(err, 'Không thể tải bảng chấm công cá nhân.'));
    } finally {
      setLoading(false);
    }
  }, [month, year]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadMine();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadMine]);

  const shiftPeriod = (delta) => {
    const next = new Date(year, month - 1 + delta, 1);
    setMonth(next.getMonth() + 1);
    setYear(next.getFullYear());
  };

  const ts = payload.timesheet;

  return (
    <AppShell
      title="Bảng Chấm Công Của Tôi"
      actions={
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="button button-secondary" onClick={() => loadMine()} disabled={loading}>
            <Icon name="refresh" size={15} /> Làm mới
          </button>
          <Link to="/profile?tab=leave" className="button button-soft">
            <Icon name="calendar" size={15} /> Đơn nghỉ phép
          </Link>
        </div>
      }
    >
      <div className="kx-ts-workspace">
        <section className="kx-ts-toolbar-card">
          <div className="kx-ts-period-group">
            <button type="button" className="button button-secondary button-sm" onClick={() => shiftPeriod(-1)}>
              ‹ Tháng trước
            </button>
            <select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>Tháng {m}</option>
              ))}
            </select>
            <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {[year - 1, year, year + 1].map((y) => (
                <option key={y} value={y}>Năm {y}</option>
              ))}
            </select>
            <button type="button" className="button button-secondary button-sm" onClick={() => shiftPeriod(1)}>
              Tháng sau ›
            </button>
          </div>
          <span className="kx-ts-pill green">
            Công chuẩn kỳ {month}/{year}: {payload.period?.standardWorkDays || 26} công
          </span>
        </section>

        {notice && (
          <div className="timekeeping-notice success">
            <Icon name="checkCircle" size={16} /> <span>{notice}</span>
          </div>
        )}
        {error && <div className="form-error">{error}</div>}

        {loading ? (
          <SkeletonState label="Đang tải bảng chấm công cá nhân..." cards={4} rows={5} />
        ) : !ts ? (
          <EmptyStateCard
            icon="clock"
            title="Chưa có dữ liệu chấm công cá nhân"
            description="Dữ liệu sẽ tự động cập nhật khi bạn chấm công qua máy khuôn mặt / thẻ từ tại trường."
          />
        ) : (
          <>
            <section className="kx-ts-kpi-grid" aria-label="Thống kê công cá nhân">
              <article className="kx-ts-kpi-card">
                <small>1. Ngày đi làm thực tế</small>
                <strong>{ts.actualPresentDays} ngày</strong>
                <span>Tổng thời gian làm: {ts.normalHours} giờ HC</span>
              </article>
              <article className="kx-ts-kpi-card">
                <small>2. Công làm việc trực tiếp</small>
                <strong>{ts.workCong} công</strong>
                <span>Gồm ngày đủ công (1.0) &amp; nửa ngày (0.5)</span>
              </article>
              <article className="kx-ts-kpi-card">
                <small>3. Nghỉ phép hưởng lương</small>
                <strong>{ts.paidLeaveDays} công</strong>
                <span>
                  {ts.unpaidLeaveDays > 0 ? `Nghỉ không lương: ${ts.unpaidLeaveDays} ngày` : 'Không có ngày nghỉ trừ lương'}
                </span>
              </article>
              <article className="kx-ts-kpi-card">
                <small>4. Tổng công tích lũy tháng</small>
                <strong>
                  {ts.totalCong} / {ts.standardWorkDays} công
                </strong>
                <span>
                  {ts.lateCount + ts.missingCheckoutCount > 0
                    ? `${ts.lateCount} lần đi muộn · ${ts.missingCheckoutCount} ngày thiếu giờ ra`
                    : ts.actualPresentDays === 0 && ts.totalCong === 0
                      ? 'Chưa phát sinh dữ liệu chấm công trong kỳ'
                      : 'Chuyên cần tốt — Không thiếu lượt chấm'}
                </span>
              </article>
            </section>

            <section className="content-card" style={{ padding: '18px 20px' }}>
              <TimesheetDayDetailTable
                employeeRow={ts}
                month={month}
                year={year}
                isPersonalView
                onChanged={(msg) => loadMine(msg)}
              />
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
