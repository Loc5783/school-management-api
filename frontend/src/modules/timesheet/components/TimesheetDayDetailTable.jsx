/**
 * @fileoverview Bảng Chi tiết Giờ vào / Giờ ra & Số công từng ngày trong tháng (`TimesheetDayDetailTable.jsx`).
 * Học tập trực tiếp trải nghiệm `AttendanceDetailTable` từ JussStudio:
 * - Chế độ lọc nhanh "Ngày có phát sinh / bất thường" hoặc "Đủ tất cả ngày trong tháng".
 * - Gợi ý chọn nhanh khung giờ ca (`Cả ngày`, `Ca sáng`, `Ca chiều`) khi HR/BGH hiệu chỉnh giờ công.
 * - Nút "Gửi bù công" trực tiếp trên từng ngày thiếu giờ cho nhân sự tự tra cứu công cá nhân.
 */
import { useMemo, useState } from 'react';
import Icon from '../../../components/Icon';
import {
  overrideEmployeeDayTimekeeping,
  submitPersonalDayCorrection
} from '../api/timesheetApi';
import {
  OverrideDayModal,
  CorrectionRequestModal
} from './TimesheetDayActionModals';

const formatHHmm = (isoStr) => {
  if (!isoStr) return '--:--';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
};

const resolveStatusTone = (statusCode) => {
  if (statusCode === 'DONE' || statusCode === 'WORKING') return 'green';
  if (statusCode === 'HALF_DAY' || statusCode === 'LATE' || statusCode === 'PAID_LEAVE') return 'amber';
  if (statusCode === 'MISSING_CHECKOUT' || statusCode === 'LATE_EARLY' || statusCode === 'ABSENT') return 'rose';
  return 'muted';
};

export default function TimesheetDayDetailTable({
  employeeRow,
  month,
  year,
  canOverride = false,
  isPersonalView = false,
  onChanged
}) {
  const [showAllDays, setShowAllDays] = useState(isPersonalView);
  const [editingDay, setEditingDay] = useState(null);
  const [editForm, setEditForm] = useState({ checkInTime: '07:30', checkOutTime: '17:00', reason: '' });
  const [correctionDay, setCorrectionDay] = useState(null);
  const [corrForm, setCorrForm] = useState({ adjustmentType: 'MISSING_CHECK_OUT', requestedTime: '17:00', reason: '' });
  const [submitting, setSubmitting] = useState(false);
  const [modalErr, setModalErr] = useState('');

  const visibleDays = useMemo(() => {
    const all = employeeRow?.days || [];
    if (showAllDays) return all;
    const active = all.filter(
      (d) =>
        Boolean(d.checkInTime || d.checkOutTime || d.dailyCong > 0) ||
        ['MISSING_CHECKOUT', 'PAID_LEAVE', 'UNPAID_LEAVE', 'LATE', 'LATE_EARLY'].includes(d.statusCode)
    );
    return active.length > 0 ? active : all.filter((d) => !d.isFuture);
  }, [employeeRow, showAllDays]);

  const openOverride = (day) => {
    setModalErr('');
    setEditingDay(day);
    setEditForm({
      checkInTime: day.checkInTime ? formatHHmm(day.checkInTime) : '07:30',
      checkOutTime: day.checkOutTime ? formatHHmm(day.checkOutTime) : '17:00',
      reason: ''
    });
  };

  const openCorrection = (day) => {
    setModalErr('');
    const missingIn = !day.checkInTime;
    setCorrectionDay(day);
    setCorrForm({
      adjustmentType: missingIn ? 'MISSING_CHECK_IN' : 'MISSING_CHECK_OUT',
      requestedTime: missingIn ? '07:30' : '17:00',
      reason: ''
    });
  };

  const submitOverride = async (e) => {
    e.preventDefault();
    if (!editingDay || submitting) return;
    setSubmitting(true);
    setModalErr('');
    try {
      await overrideEmployeeDayTimekeeping({
        employeeId: employeeRow.employeeId,
        workDate: editingDay.dateKey,
        checkInTime: editForm.checkInTime,
        checkOutTime: editForm.checkOutTime || undefined,
        reason: editForm.reason.trim()
      });
      setEditingDay(null);
      if (onChanged) await onChanged();
    } catch (err) {
      setModalErr(err.response?.data?.message || 'Không thể lưu hiệu chỉnh giờ công.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitCorrection = async (e) => {
    e.preventDefault();
    if (!correctionDay || submitting) return;
    setSubmitting(true);
    setModalErr('');
    try {
      await submitPersonalDayCorrection({
        workDate: correctionDay.dateKey,
        adjustmentType: corrForm.adjustmentType,
        requestedTime: corrForm.requestedTime,
        reason: corrForm.reason.trim()
      });
      setCorrectionDay(null);
      if (onChanged) await onChanged('Đã gửi đơn bổ sung công chờ HR / Hiệu trưởng phê duyệt.');
    } catch (err) {
      setModalErr(err.response?.data?.message || 'Không thể gửi đơn bổ sung công.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="kx-ts-day-head">
        <div>
          <strong style={{ fontSize: 14, color: '#13261C' }}>
            Nhật ký giờ công tháng {month}/{year} — {employeeRow?.fullName}
          </strong>
          <span style={{ marginLeft: 10, fontSize: 12.5, color: '#3E5247', fontWeight: 600 }}>
            Đi làm: {employeeRow?.actualPresentDays || 0} ngày · Giờ HC: {employeeRow?.normalHours || 0}h · Tổng công:{' '}
            <b>{employeeRow?.totalCong || 0}</b>/{employeeRow?.standardWorkDays || 26} công
          </span>
        </div>
        <button
          type="button"
          className="button button-secondary button-sm"
          onClick={() => setShowAllDays((v) => !v)}
        >
          <Icon name="calendar" size={14} />
          {showAllDays ? 'Chỉ hiện ngày có công' : `Xem đủ ${employeeRow?.days?.length || 30} ngày`}
        </button>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table className="kx-ts-day-table">
          <thead>
            <tr>
              <th>Ngày &amp; Thứ</th>
              <th>Khung ca</th>
              <th>Giờ vào</th>
              <th>Giờ ra</th>
              <th>Giờ HC</th>
              <th>Công ngày</th>
              <th>Trạng thái &amp; Ghi chú</th>
              {(canOverride || isPersonalView) && <th style={{ textAlign: 'right' }}>Thao tác</th>}
            </tr>
          </thead>
          <tbody>
            {visibleDays.map((day) => (
              <tr key={day.dateKey} className={day.isSunday ? 'is-sunday' : ''}>
                <td><strong>{day.dayLabel}</strong></td>
                <td>{day.shiftLabel}</td>
                <td><strong>{formatHHmm(day.checkInTime)}</strong></td>
                <td><strong>{formatHHmm(day.checkOutTime)}</strong></td>
                <td>{day.normalHours > 0 ? `${day.normalHours}h` : '—'}</td>
                <td>
                  {day.dailyCong > 0 ? (
                    <span className="kx-ts-pill green">{day.dailyCong} công</span>
                  ) : (
                    <span style={{ color: '#5A6C62' }}>0</span>
                  )}
                </td>
                <td>
                  <span className={`kx-ts-pill ${resolveStatusTone(day.statusCode)}`}>
                    {day.statusLabel}
                  </span>
                  {day.note && (
                    <small style={{ display: 'block', marginTop: 3, color: '#3E5247', fontSize: 11.5 }}>
                      {day.note}
                    </small>
                  )}
                </td>
                {(canOverride || isPersonalView) && (
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {canOverride && !day.isFuture && (
                      <button
                        type="button"
                        className="button button-secondary button-sm"
                        onClick={() => openOverride(day)}
                      >
                        Sửa giờ
                      </button>
                    )}
                    {isPersonalView && day.canRequestCorrection && (
                      <button
                        type="button"
                        className="button button-amber button-sm"
                        onClick={() => openCorrection(day)}
                      >
                        Gửi bù công
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <OverrideDayModal
        editingDay={editingDay}
        employeeRow={employeeRow}
        editForm={editForm}
        setEditForm={setEditForm}
        modalErr={modalErr}
        submitting={submitting}
        onClose={() => setEditingDay(null)}
        onSubmit={submitOverride}
      />

      <CorrectionRequestModal
        correctionDay={correctionDay}
        corrForm={corrForm}
        setCorrForm={setCorrForm}
        modalErr={modalErr}
        submitting={submitting}
        onClose={() => setCorrectionDay(null)}
        onSubmit={submitCorrection}
      />
    </div>
  );
}
