/**
 * @fileoverview Trang Bảng Chấm Công Tổng Hợp Tháng (`/timesheet` — `MonthlyTimesheetPage.jsx`).
 *
 * Phân quyền chuẩn:
 * - HR (`hr`), Hiệu trưởng (`principal`), Admin (`admin`): Xem toàn bộ giờ vào/ra, giờ HC, công nửa ngày / cả ngày
 *   và bấm mở rộng từng dòng để kiểm tra / sửa giờ công từng ngày. Tuyệt đối KHÔNG hiển thị tiền lương cho HR.
 * - Kế toán (`accountant`): Xem đối chiếu ngày công & giờ làm thực tế trước khi chuyển sang `/payroll` tính lương.
 */
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../../../components/AppShell';
import Icon from '../../../components/Icon';
import SkeletonState from '../../../components/ui/SkeletonState';
import EmptyStateCard from '../../../components/ui/EmptyStateCard';
import { getStoredUser } from '../../../utils/storage';
import { getMonthlyTimesheetReport, resolveTimesheetApiError } from '../api/timesheetApi';
import TimesheetDayDetailTable from '../components/TimesheetDayDetailTable';
import '../styles/timesheet.css';

const now = new Date();

export default function MonthlyTimesheetPage() {
  const user = getStoredUser() || {};
  const role = user.role || '';
  const canOverride = ['admin', 'principal', 'hr'].includes(role);
  const canGoToPayroll = ['admin', 'principal', 'accountant'].includes(role);

  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [activityFilter, setActivityFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [report, setReport] = useState({
    period: { month: now.getMonth() + 1, year: now.getFullYear(), standardWorkDays: 26 },
    summary: { totalEmployees: 0, activeWorkers: 0, totalPresentDays: 0, totalNormalHours: 0, totalCong: 0, totalAlerts: 0 },
    rows: []
  });

  const loadReport = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const res = await getMonthlyTimesheetReport({ month, year });
      setReport(res.data?.data || { period: { month, year, standardWorkDays: 26 }, summary: {}, rows: [] });
    } catch (err) {
      setError(resolveTimesheetApiError(err, 'Không thể tải bảng chấm công tháng.'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [month, year]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setExpandedId(null);
      void loadReport();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadReport]);

  const shiftPeriod = (delta) => {
    const next = new Date(year, month - 1 + delta, 1);
    setMonth(next.getMonth() + 1);
    setYear(next.getFullYear());
  };

  const filteredRows = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return (report.rows || []).filter((r) => {
      if (activityFilter === 'WORKED' && r.actualPresentDays === 0 && r.totalCong === 0) return false;
      if (activityFilter === 'ALERTS' && r.lateCount === 0 && r.missingCheckoutCount === 0) return false;
      if (activityFilter === 'NO_WORK' && (r.actualPresentDays > 0 || r.totalCong > 0)) return false;
      if (!kw) return true;
      return (
        String(r.fullName || '').toLowerCase().includes(kw) ||
        String(r.employeeCode || '').toLowerCase().includes(kw) ||
        String(r.departmentName || '').toLowerCase().includes(kw)
      );
    });
  }, [report.rows, activityFilter, search]);

  return (
    <AppShell
      title="Bảng Chấm Công Tổng Hợp Tháng"
      actions={
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="button button-secondary" onClick={() => loadReport()} disabled={loading}>
            <Icon name="refresh" size={15} /> Làm mới
          </button>
          {canGoToPayroll && (
            <Link to="/payroll" className="button button-primary">
              <Icon name="money" size={15} /> Sang Bảng tính lương Kế toán →
            </Link>
          )}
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
            Công chuẩn tháng {month}/{year}: {report.period?.standardWorkDays || 26} công (trừ Chủ nhật)
          </span>
        </section>

        {error && <div className="form-error">{error}</div>}

        <section className="kx-ts-kpi-grid" aria-label="Tổng quan chấm công tháng">
          <article className="kx-ts-kpi-card">
            <small>1. Nhân sự trong bảng công</small>
            <strong>{report.summary?.totalEmployees || 0} nhân sự</strong>
            <span>{report.summary?.activeWorkers || 0} người đã phát sinh công trong kỳ</span>
          </article>
          <article className="kx-ts-kpi-card">
            <small>2. Tổng ngày đi làm thực tế</small>
            <strong>{report.summary?.totalPresentDays || 0} ngày</strong>
            <span>Dùng đối chiếu suất ăn trưa &amp; chuyên cần</span>
          </article>
          <article className="kx-ts-kpi-card">
            <small>3. Tổng giờ làm hành chính</small>
            <strong>{report.summary?.totalNormalHours || 0} giờ</strong>
            <span>Đã tự động trừ khung giờ nghỉ trưa 12:00–13:00</span>
          </article>
          <article className="kx-ts-kpi-card">
            <small>4. Tổng công tích lũy</small>
            <strong>{report.summary?.totalCong || 0} công</strong>
            <span>
              {report.summary?.totalAlerts || 0} lượt đi muộn / quên Check-out cần rà soát
            </span>
          </article>
        </section>

        <section className="content-card">
          <div className="card-heading">
            <div>
              <p className="card-kicker">QUẢN LÝ GIỜ VÀO / RA &amp; NGÀY CÔNG (TÁCH BIỆT BẢNG LƯƠNG)</p>
              <h2>Chi tiết công nhân sự Tháng {month}/{year} ({filteredRows.length})</h2>
              <p>Bấm vào một nhân sự bất kỳ để mở nhật ký giờ vào, giờ ra và số công từng ngày trong tháng.</p>
            </div>
          </div>

          <div className="kx-ts-filter-row">
            <label className="search-box" style={{ flex: '1 1 260px' }}>
              <Icon name="search" size={16} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm theo Họ tên, Mã nhân sự hoặc Tổ bộ phận..."
              />
            </label>
            <select value={activityFilter} onChange={(e) => setActivityFilter(e.target.value)}>
              <option value="ALL">Tất cả trạng thái công</option>
              <option value="WORKED">Đã có ngày đi làm</option>
              <option value="ALERTS">Có đi muộn / Quên Check-out</option>
              <option value="NO_WORK">Chưa phát sinh công</option>
            </select>
          </div>

          {loading ? (
            <div style={{ padding: '16px 20px' }}>
              <SkeletonState label="Đang tổng hợp bảng chấm công tháng..." cards={2} rows={4} asCard={false} />
            </div>
          ) : filteredRows.length === 0 ? (
            <div style={{ padding: '18px 20px' }}>
              <EmptyStateCard
                icon="clock"
                title="Không có dữ liệu nhân sự khớp bộ lọc"
                description="Hãy đổi bộ lọc trạng thái hoặc kiểm tra danh sách Hồ sơ Nhân sự."
              />
            </div>
          ) : (
            <div className="kx-ts-table-wrap">
              <table className="data-table kx-ts-table">
                <thead>
                  <tr>
                    <th style={{ width: '25%' }}>Nhân sự &amp; Mã NV</th>
                    <th style={{ width: '19%' }}>Tổ bộ phận / Cơ sở</th>
                    <th style={{ width: '11%' }}>Đi làm</th>
                    <th style={{ width: '11%' }}>Giờ HC</th>
                    <th style={{ width: '11%' }}>Phép lương</th>
                    <th style={{ width: '11%' }}>Muộn / Thiếu ra</th>
                    <th style={{ width: '12%', textAlign: 'right' }}>Tổng công</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => {
                    const isExpanded = expandedId === row.employeeId;
                    const alertCount = row.lateCount + row.missingCheckoutCount;
                    return (
                      <Fragment key={row.employeeId}>
                        <tr
                          className={`kx-ts-row-summary ${isExpanded ? 'is-expanded' : ''}`}
                          onClick={() => setExpandedId((cur) => (cur === row.employeeId ? null : row.employeeId))}
                        >
                          <td>
                            <strong>{row.fullName}</strong>
                            <small style={{ display: 'block', marginTop: 2 }}>
                              Mã NV: <b>{row.employeeCode}</b>
                            </small>
                          </td>
                          <td>
                            <span style={{ fontWeight: 700 }}>{row.departmentName}</span>
                            <small style={{ display: 'block', marginTop: 2 }}>{row.campus}</small>
                          </td>
                          <td>
                            <span className="kx-ts-pill blue">{row.actualPresentDays} ngày</span>
                          </td>
                          <td>
                            <strong>{row.normalHours}h</strong>
                          </td>
                          <td>{row.paidLeaveDays > 0 ? `${row.paidLeaveDays} công` : '—'}</td>
                          <td>
                            {alertCount > 0 ? (
                              <span className="kx-ts-pill amber">
                                {row.lateCount > 0 ? `${row.lateCount} muộn` : ''}
                                {row.lateCount > 0 && row.missingCheckoutCount > 0 ? ' · ' : ''}
                                {row.missingCheckoutCount > 0 ? `${row.missingCheckoutCount} thiếu ra` : ''}
                              </span>
                            ) : (
                              <span className="kx-ts-pill muted">Chuẩn giờ</span>
                            )}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <span className="kx-ts-cong-badge">
                              {row.totalCong} <small>/{row.standardWorkDays}</small>
                            </span>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="kx-ts-expand-row">
                            <td colSpan={7} className="kx-ts-expand-cell">
                              <div className="kx-ts-expand-inner">
                                <TimesheetDayDetailTable
                                  employeeRow={row}
                                  month={month}
                                  year={year}
                                  canOverride={canOverride}
                                  onChanged={() => loadReport(true)}
                                />
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
