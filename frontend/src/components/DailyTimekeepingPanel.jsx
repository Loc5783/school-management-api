import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import DatePickerInput from './ui/DatePickerInput';
import { confirmAction } from '../utils/confirmDialog';
import {
  getDailyTimekeeping,
  manualTimekeepingOverride,
  recalculateAttendance
} from '../api/timekeeping';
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

const toHHmm = (value) => {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(parsed);
};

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

  // Trạng thái Modal Hiệu chỉnh giờ công thủ công (HR-10)
  const [showOverrideModal, setShowOverrideModal] = useState(false);
  const [overrideSaving, setOverrideSaving] = useState(false);
  const [overrideError, setOverrideError] = useState('');
  const [overrideForm, setOverrideForm] = useState({
    employeeId: '',
    workDate: localDate(),
    checkInTime: '07:30',
    checkOutTime: '17:00',
    reason: ''
  });

  const role = getStoredUser()?.role || '';
  const canRecalculate = ['admin', 'principal'].includes(role);
  const canOverrideTimekeeping = ['admin', 'principal', 'hr'].includes(role);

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

  const employeeOptions = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const r of rows) {
      const id = String(r.employeeId || '');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      list.push({
        employeeId: id,
        employeeName: r.employeeName,
        employeeCode: r.employeeCode || '',
        shiftStart: r.shift?.startTime || '07:30',
        shiftEnd: r.shift?.endTime || '17:00',
        record: r.record || null
      });
    }
    return list;
  }, [rows]);

  const openOverrideModal = (rowItem = null) => {
    const targetEmp = rowItem
      ? {
          employeeId: String(rowItem.employeeId),
          shiftStart: rowItem.shift?.startTime || '07:30',
          shiftEnd: rowItem.shift?.endTime || '17:00',
          record: rowItem.record || null
        }
      : employeeOptions[0] || null;

    setOverrideError('');
    setOverrideForm({
      employeeId: targetEmp?.employeeId || '',
      workDate: date || localDate(),
      checkInTime: targetEmp?.record?.checkInTime
        ? toHHmm(targetEmp.record.checkInTime)
        : targetEmp?.shiftStart || '07:30',
      checkOutTime: targetEmp?.record?.checkOutTime
        ? toHHmm(targetEmp.record.checkOutTime)
        : targetEmp?.shiftEnd || '17:00',
      reason: ''
    });
    setShowOverrideModal(true);
  };

  const handleSelectOverrideEmployee = (nextEmployeeId) => {
    const found = employeeOptions.find((opt) => opt.employeeId === String(nextEmployeeId));
    setOverrideForm((prev) => ({
      ...prev,
      employeeId: nextEmployeeId,
      checkInTime: found?.record?.checkInTime
        ? toHHmm(found.record.checkInTime)
        : found?.shiftStart || prev.checkInTime || '07:30',
      checkOutTime: found?.record?.checkOutTime
        ? toHHmm(found.record.checkOutTime)
        : found?.shiftEnd || prev.checkOutTime || '17:00'
    }));
  };

  const parseTimeToMinutes = (hhmm) => {
    const match = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return null;
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (h < 0 || h > 23 || m < 0 || m > 59) return null;
    return h * 60 + m;
  };

  const submitManualOverride = async (event) => {
    event.preventDefault();
    if (overrideSaving) return;
    setOverrideError('');

    if (!overrideForm.employeeId) {
      setOverrideError('Vui lòng chọn nhân sự cần hiệu chỉnh giờ công.');
      return;
    }
    if (!overrideForm.workDate) {
      setOverrideError('Vui lòng chọn ngày chấm công.');
      return;
    }
    if (overrideForm.workDate > localDate()) {
      setOverrideError('Không thể hiệu chỉnh giờ chấm công cho ngày trong tương lai.');
      return;
    }
    if (!overrideForm.checkInTime) {
      setOverrideError('Vui lòng nhập giờ vào ca (định dạng HH:mm).');
      return;
    }
    if (overrideForm.checkOutTime) {
      const inMins = parseTimeToMinutes(overrideForm.checkInTime);
      const outMins = parseTimeToMinutes(overrideForm.checkOutTime);
      if (
        inMins !== null &&
        outMins !== null ? outMins <= inMins : overrideForm.checkOutTime <= overrideForm.checkInTime
      ) {
        setOverrideError('Giờ ra ca phải lớn hơn giờ vào ca trong cùng ngày.');
        return;
      }
    }
    const cleanReason = String(overrideForm.reason || '').trim();
    if (cleanReason.length < 5) {
      setOverrideError('Vui lòng nhập lý do hiệu chỉnh ít nhất 5 ký tự.');
      return;
    }

    setOverrideSaving(true);
    try {
      const res = await manualTimekeepingOverride({
        employeeId: overrideForm.employeeId,
        workDate: overrideForm.workDate,
        checkInTime: overrideForm.checkInTime,
        checkOutTime: overrideForm.checkOutTime || '',
        reason: cleanReason
      });
      setShowOverrideModal(false);
      setNotice(
        res.data?.message ||
          `Đã hiệu chỉnh giờ công ngày ${overrideForm.workDate.split('-').reverse().join('/')} thành công.`
      );
      setError('');
      setLoading(true);
      if (overrideForm.workDate !== date) {
        setDate(overrideForm.workDate);
      } else {
        setReloadTick((n) => n + 1);
      }
    } catch (err) {
      setOverrideError(err.response?.data?.message || 'Không thể lưu hiệu chỉnh giờ công.');
    } finally {
      setOverrideSaving(false);
    }
  };

  const handleRecalculateDay = async () => {
    if (recalculating || loading) return;
    const formattedDate = date ? date.split('-').reverse().join('/') : '';
    const confirmed = await confirmAction(
      `Xác nhận tính lại bảng công toàn trường ngày ${formattedDate}? Hệ thống sẽ tổng hợp và đối soát lại toàn bộ lượt chấm công và đơn nghỉ phép trong ngày.`
    );
    if (!confirmed) return;
    setRecalculating(true);
    setNotice('');
    setError('');
    try {
      await recalculateAttendance(date);
      setLoading(true);
      setReloadTick((n) => n + 1);
      setNotice(`Đã tổng hợp và đối soát lại bảng công ngày ${formattedDate}.`);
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
          <p className="card-kicker">ĐỐI CHIẾU CA &amp; CHẤM CÔNG TOÀN TRƯỜNG</p>
          <h2>Bảng công nhân sự theo ngày ({kpi.total} nhân sự)</h2>
          <p>Tổng hợp đồng thời chấm công máy khuôn mặt Hikvision, Kiosk, Web và đơn nghỉ phép đã duyệt.</p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 700, color: '#1E293B' }}>
            <span>Ngày công</span>
            <DatePickerInput
              value={date}
              onChange={(event) => {
                setLoading(true);
                setNotice('');
                setDate(event.target.value);
              }}
            />
          </label>
          {canOverrideTimekeeping && (
            <button
              type="button"
              className="button button-primary"
              disabled={loading || employeeOptions.length === 0}
              onClick={() => openOverrideModal(null)}
            >
              <Icon name="edit" size={15} />
              Hiệu chỉnh giờ công
            </button>
          )}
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
          <option value="completed">Đã đủ giờ vào &amp; ra ({kpi.completed})</option>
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
                {canOverrideTimekeeping && <th>Thao tác</th>}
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
                    {canOverrideTimekeeping && (
                      <td>
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ padding: '5px 10px', fontSize: 12.5 }}
                          onClick={() => openOverrideModal(item)}
                        >
                          <Icon name="edit" size={14} /> Sửa giờ
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
              {!filteredRows.length && (
                <tr>
                  <td colSpan={canOverrideTimekeeping ? '9' : '8'} className="history-empty">
                    Không có nhân sự phù hợp bộ lọc trong ngày này.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* MODAL PORTAL HIỆU CHỈNH GIỜ VÀO/RA THỦ CÔNG KÈM LÝ DO */}
      {showOverrideModal &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget && !overrideSaving) {
                setShowOverrideModal(false);
              }
            }}
          >
            <form
              className="content-card student-form hr-modal"
              role="dialog"
              aria-modal="true"
              aria-label="Hiệu chỉnh giờ chấm công nhân sự"
              onClick={(e) => e.stopPropagation()}
              onSubmit={submitManualOverride}
            >
              <div className="card-heading">
                <div>
                  <p className="card-kicker">ĐỐI SOÁT &amp; HIỆU CHỈNH CHẤM CÔNG</p>
                  <h2>Hiệu chỉnh giờ công nhân sự</h2>
                  <p>Cập nhật giờ vào/ra thực tế và tự động ghi nhật ký kiểm toán.</p>
                </div>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={overrideSaving}
                  onClick={() => setShowOverrideModal(false)}
                >
                  Đóng
                </button>
              </div>

              {overrideError && (
                <div className="form-error" role="alert">
                  {overrideError}
                </div>
              )}

              <div className="student-form-grid">
                <label className="form-wide">
                  Nhân viên *
                  <select
                    required
                    value={overrideForm.employeeId}
                    onChange={(e) => handleSelectOverrideEmployee(e.target.value)}
                  >
                    <option value="">-- Chọn nhân viên cần hiệu chỉnh --</option>
                    {employeeOptions.map((opt) => (
                      <option key={opt.employeeId} value={opt.employeeId}>
                        {opt.employeeName} {opt.employeeCode ? `(${opt.employeeCode})` : ''}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="form-wide">
                  Ngày chấm công *
                  <DatePickerInput
                    required
                    max={localDate()}
                    value={overrideForm.workDate}
                    onChange={(e) => setOverrideForm({ ...overrideForm, workDate: e.target.value })}
                  />
                </label>

                <label>
                  Giờ vào ca (HH:mm) *
                  <input
                    type="time"
                    required
                    value={overrideForm.checkInTime}
                    onChange={(e) => setOverrideForm({ ...overrideForm, checkInTime: e.target.value })}
                  />
                </label>

                <label>
                  Giờ ra ca (HH:mm)
                  <input
                    type="time"
                    value={overrideForm.checkOutTime}
                    onChange={(e) => setOverrideForm({ ...overrideForm, checkOutTime: e.target.value })}
                  />
                </label>

                <label className="form-wide">
                  Lý do hiệu chỉnh (tối thiểu 5 ký tự) *
                  <textarea
                    required
                    minLength={5}
                    maxLength={500}
                    rows={3}
                    value={overrideForm.reason}
                    onChange={(e) => setOverrideForm({ ...overrideForm, reason: e.target.value })}
                    placeholder="VD: Máy chấm công mất kết nối đầu giờ sáng, đối chiếu theo sổ trực cổng..."
                  />
                </label>
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={overrideSaving}
                  onClick={() => setShowOverrideModal(false)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="button button-primary"
                  disabled={overrideSaving}
                  aria-busy={overrideSaving}
                >
                  {overrideSaving ? 'Đang lưu...' : 'Lưu hiệu chỉnh giờ công'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </section>
  );
}
