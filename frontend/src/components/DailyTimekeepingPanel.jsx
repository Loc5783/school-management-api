import { useEffect, useMemo, useState } from 'react';
import Icon from './Icon';
import { getDailyTimekeeping, recalculateAttendance } from '../api/timekeeping';
import { getStoredUser } from '../utils/storage';

const localDate = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

const clock = (value) =>
  value
    ? new Date(value).toLocaleTimeString('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        hour: '2-digit',
        minute: '2-digit'
      })
    : '—';

const STATUS_META = {
  present: { label: 'Đủ công', bg: '#DCFCE7', color: '#166534' },
  late: { label: 'Đi muộn (đủ lượt)', bg: '#FEF3C7', color: '#92400E' },
  incomplete: { label: 'Đang trong ca / Thiếu giờ ra', bg: '#E6F7F2', color: '#0F766E' },
  late_incomplete: { label: 'Đi muộn · Chưa ra ca', bg: '#FFEDD5', color: '#9A3412' },
  paid_leave: { label: 'Nghỉ phép hưởng lương', bg: '#EFFBD9', color: '#1B6B32' },
  unpaid_leave: { label: 'Nghỉ không lương', bg: '#FFF3C4', color: '#8A5200' },
  unmarked: { label: 'Chưa chấm công', bg: '#F5EDD8', color: '#52616E' }
};

export default function DailyTimekeepingPanel() {
  const [date, setDate] = useState(localDate);
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [recalculating, setRecalculating] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const role = getStoredUser()?.role || '';
  const canRecalculate = ['admin', 'principal'].includes(role);

  useEffect(() => {
    let active = true;
    getDailyTimekeeping(date)
      .then((response) => {
        if (!active) return;
        setRows(response.data.data?.rows || []);
        setSummary(response.data.data?.summary || null);
        setError('');
      })
      .catch((err) => {
        if (active) setError(err.response?.data?.message || 'Không tải được bảng công.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [date, reloadTick]);

  const handleRecalculateDay = async () => {
    setRecalculating(true);
    setNotice('');
    setError('');
    try {
      await recalculateAttendance(date);
      setLoading(true);
      setReloadTick((n) => n + 1);
      setNotice(`Đã tổng hợp và đối soát lại bảng công ngày ${date.split('-').reverse().join('/')}.`);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể tính lại công cho ngày này.');
    } finally {
      setRecalculating(false);
    }
  };

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((item) => {
      if (q) {
        const hay = `${item.employeeName || ''} ${item.employeeCode || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (statusFilter === 'checked_in') return Boolean(item.record?.checkInTime);
      if (statusFilter === 'completed') return Boolean(item.record?.checkInTime && item.record?.checkOutTime);
      if (statusFilter === 'late') return (item.lateMinutes || 0) > 0;
      if (statusFilter === 'leave') return Boolean(item.leave && !item.record?.checkInTime);
      if (statusFilter === 'unmarked') return !item.record?.checkInTime && !item.leave;
      return true;
    });
  }, [rows, query, statusFilter]);

  const kpi = summary || {
    total: rows.length,
    checkedIn: rows.filter((r) => Boolean(r.record?.checkInTime)).length,
    completed: rows.filter((r) => Boolean(r.record?.checkInTime && r.record?.checkOutTime)).length,
    late: rows.filter((r) => (r.lateMinutes || 0) > 0).length,
    onLeave: rows.filter((r) => Boolean(r.leave && !r.record?.checkInTime)).length,
    unmarked: rows.filter((r) => !r.record?.checkInTime && !r.leave).length
  };

  return (
    <section className="content-card student-list-card daily-timekeeping-card">
      <div className="card-heading" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <p className="card-kicker">ĐỐI CHIẾU CA & CHẤM CÔNG TOÀN TRƯỜNG</p>
          <h2>Bảng công nhân sự theo ngày ({kpi.total} nhân sự)</h2>
          <p>Tổng hợp đồng thời chấm công máy khuôn mặt Hikvision, Kiosk, Web và đơn nghỉ phép đã duyệt.</p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 700, color: '#1E293B' }}>
            <span>Ngày công</span>
            <input
              type="date"
              value={date}
              onChange={(event) => {
                setLoading(true);
                setNotice('');
                setDate(event.target.value);
              }}
            />
          </label>
          {canRecalculate && (
            <button
              type="button"
              className="button button-secondary"
              disabled={recalculating || loading}
              onClick={handleRecalculateDay}
            >
              <Icon name="refresh" size={15} />
              {recalculating ? 'Đang tổng hợp...' : 'Tính lại công ngày'}
            </button>
          )}
        </div>
      </div>

      <div className="dtk-kpi-grid" role="group" aria-label="Bộ lọc nhanh theo trạng thái chấm công">
        {[
          { key: 'all', label: 'Tổng nhân sự', value: kpi.total, color: '#0F172A', bg: '#FAF2DD' },
          { key: 'checked_in', label: 'Đã vào ca', value: kpi.checkedIn, color: '#14532D', bg: '#DCFCE7' },
          { key: 'completed', label: 'Đủ giờ vào/ra', value: kpi.completed, color: '#0F766E', bg: '#E6F7F2' },
          { key: 'late', label: 'Đi muộn', value: kpi.late, color: '#92400E', bg: '#FEF3C7' },
          { key: 'leave', label: 'Nghỉ có phép', value: kpi.onLeave, color: '#166534', bg: '#EFFBD9' },
          { key: 'unmarked', label: 'Chưa chấm công', value: kpi.unmarked, color: '#334155', bg: '#F5EDD8' }
        ].map((box) => (
          <button
            type="button"
            key={box.key}
            className="dtk-kpi-card"
            onClick={() => setStatusFilter(box.key)}
            style={{
              border: statusFilter === box.key ? `2px solid ${box.color}` : '1px solid #DFD3B6',
              background: box.bg
            }}
          >
            <div className="dtk-kpi-label">{box.label}</div>
            <div className="dtk-kpi-value" style={{ color: box.color }}>{box.value}</div>
          </button>
        ))}
      </div>

      <div className="dtk-filter-bar">
        <label className="search-box">
          <Icon name="search" size={17} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo họ tên hoặc mã nhân sự..."
          />
        </label>
        <select
          aria-label="Lọc theo trạng thái chấm công"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="all">Tất cả trạng thái ({kpi.total})</option>
          <option value="checked_in">Đã có giờ vào ({kpi.checkedIn})</option>
          <option value="completed">Đã đủ giờ vào & ra ({kpi.completed})</option>
          <option value="late">Đi muộn ({kpi.late})</option>
          <option value="leave">Nghỉ phép ({kpi.onLeave})</option>
          <option value="unmarked">Chưa chấm công ({kpi.unmarked})</option>
        </select>
      </div>

      {error && <p className="form-error">{error}</p>}
      {notice && (
        <div className="timekeeping-notice success">
          <Icon name="check" size={16} />
          {notice}
        </div>
      )}

      {loading ? (
        <p className="history-empty">Đang tải bảng công toàn trường...</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Nhân viên</th>
                <th>Ca phân công</th>
                <th>Giờ vào</th>
                <th>Giờ ra</th>
                <th>Đi muộn</th>
                <th>Về sớm</th>
                <th>Làm thêm dự kiến</th>
                <th>Tình trạng</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((item) => {
                const stKey =
                  item.attendanceStatus ||
                  (item.record?.checkInTime && item.record?.checkOutTime
                    ? 'present'
                    : item.record?.checkInTime
                      ? 'incomplete'
                      : 'unmarked');
                const meta = STATUS_META[stKey] || STATUS_META.unmarked;
                return (
                  <tr key={`${item.employeeId}-${item.shift?.name || 'none'}`}>
                    <td>
                      <strong>{item.employeeName}</strong>
                      <small style={{ display: 'block', color: '#64748B' }}>
                        {item.employeeCode || 'Chưa cấp mã'}
                        {!item.userId ? ' · Chưa cấp TK Web' : ''}
                      </small>
                    </td>
                    <td>
                      {item.shift
                        ? `${item.shift.name} · ${item.shift.startTime}–${item.shift.endTime}`
                        : 'Giờ hành chính (08:00)'}
                    </td>
                    <td>{clock(item.record?.checkInTime)}</td>
                    <td>{clock(item.record?.checkOutTime)}</td>
                    <td>{item.lateMinutes ? `${item.lateMinutes} phút` : '—'}</td>
                    <td>{item.earlyLeaveMinutes ? `${item.earlyLeaveMinutes} phút` : '—'}</td>
                    <td>{item.overtimeMinutes ? `${item.overtimeMinutes} phút` : '—'}</td>
                    <td>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '4px 10px',
                          borderRadius: 999,
                          fontSize: 12.5,
                          fontWeight: 700,
                          background: meta.bg,
                          color: meta.color
                        }}
                      >
                        {meta.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {!filteredRows.length && (
                <tr>
                  <td colSpan="8" className="history-empty">
                    Không có nhân sự phù hợp bộ lọc trong ngày này.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
