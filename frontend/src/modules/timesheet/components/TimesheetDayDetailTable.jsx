/**
 * @fileoverview Khu vực Xem Chi tiết Công Đi Làm Theo Tháng (`TimesheetDayDetailTable.jsx`).
 * Hỗ trợ 2 chế độ: "Bảng dòng gọn 100% chiều ngang" và "Lưới lịch tháng 7 cột (Thứ Hai -> Chủ Nhật)".
 */
import { useMemo, useState } from 'react';
import Icon from '../../../components/Icon';
import { overrideEmployeeDayTimekeeping, submitPersonalDayCorrection } from '../api/timesheetApi';
import { OverrideDayModal, CorrectionRequestModal } from './TimesheetDayActionModals';
import TimesheetMonthCalendarGrid from './TimesheetMonthCalendarGrid';
import '../styles/timesheetDayView.css';

const formatHHmm = (isoStr) => {
  if (!isoStr) return '--:--';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false });
};

const resolveStatusTone = (statusCode) => {
  if (statusCode === 'DONE' || statusCode === 'WORKING') return 'green';
  if (statusCode === 'HALF_DAY' || statusCode === 'LATE' || statusCode === 'PAID_LEAVE') return 'amber';
  if (statusCode === 'MISSING_CHECKOUT' || statusCode === 'LATE_EARLY' || statusCode === 'ABSENT') return 'rose';
  return 'muted';
};

/**
 * Tách sạch tên ca và khung giờ để không bao giờ bị lặp `(06:30 - 16:00) (06:30–16:00)`.
 */
const extractCleanShiftInfo = (day = {}) => {
  if (day.shiftName && day.shiftHours) {
    return { title: day.shiftName, hours: day.isSunday ? '' : day.shiftHours };
  }
  const raw = String(day.shiftLabel || '').trim();
  const timeMatches = raw.match(/\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2}/g) || [];
  const hours = timeMatches.length > 0 ? timeMatches[0].replace(/\s*[-–]\s*/, '–') : '';
  const title = raw
    .replace(/\s*\([^)]*\d{1,2}:\d{2}[^)]*\)\s*/g, ' ')
    .replace(/\s*·\s*\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2}\s*/g, ' ')
    .replace(/^\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2}$/, '')
    .trim();
  return {
    title: title || (day.isSunday ? 'Nghỉ cuối tuần' : 'Ca Hành chính'),
    hours: day.isSunday ? '' : hours
  };
};

/**
 * Tách ngày `01/12` và thứ `T3` từ `day.dayLabel` (`"01/12 (T3)"`) để hiển thị trên 1 dòng gọn.
 */
const extractDateAndWeekday = (day = {}) => {
  const raw = String(day.dayLabel || '');
  const match = raw.match(/^(\d{2}\/\d{2})\s*\(([^)]+)\)/);
  if (match) return { dateText: match[1], weekdayText: match[2] };
  return { dateText: raw, weekdayText: '' };
};

export default function TimesheetDayDetailTable({
  employeeRow,
  month,
  year,
  canOverride = false,
  isPersonalView = false,
  onChanged
}) {
  const [viewMode, setViewMode] = useState(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) return 'list';
    return isPersonalView ? 'calendar' : 'list';
  }); // 'list' | 'calendar'
  const [showAllDays, setShowAllDays] = useState(false);
  const [editingDay, setEditingDay] = useState(null);
  const [editForm, setEditForm] = useState({ checkInTime: '07:30', checkOutTime: '17:00', reason: '' });
  const [correctionDay, setCorrectionDay] = useState(null);
  const [corrForm, setCorrForm] = useState({ adjustmentType: 'MISSING_CHECK_OUT', requestedTime: '17:00', reason: '' });
  const [submitting, setSubmitting] = useState(false);
  const [modalErr, setModalErr] = useState('');

  const allDays = useMemo(() => employeeRow?.days || [], [employeeRow]);

  const visibleDays = useMemo(() => {
    if (showAllDays) return allDays;
    const active = allDays.filter(
      (d) =>
        Boolean(d.checkInTime || d.checkOutTime || d.dailyCong > 0) ||
        ['MISSING_CHECKOUT', 'PAID_LEAVE', 'UNPAID_LEAVE', 'LATE', 'LATE_EARLY'].includes(d.statusCode)
    );
    return active.length > 0 ? active : allDays.filter((d) => !d.isFuture && d.statusCode !== 'PRE_HIRE');
  }, [allDays, showAllDays]);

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
      <div className="kx-ts-detail-banner">
        <div className="kx-ts-detail-title-group">
          <div className="kx-ts-detail-title">
            Bảng công chi tiết tháng {month}/{year} — {employeeRow?.fullName}
          </div>
          <div className="kx-ts-detail-metrics">
            <span className="kx-ts-pill blue">Đi làm: {employeeRow?.actualPresentDays || 0} ngày</span>
            <span className="kx-ts-pill muted">Giờ HC: {employeeRow?.normalHours || 0}h</span>
            {(employeeRow?.lateCount || 0) > 0 && (
              <span className="kx-ts-pill amber">Đi muộn: {employeeRow.lateCount} buổi</span>
            )}
            {(employeeRow?.missingCheckoutCount || 0) > 0 && (
              <span className="kx-ts-pill rose">Thiếu giờ ra: {employeeRow.missingCheckoutCount}</span>
            )}
            <span className="kx-ts-pill green">
              Tổng công: {employeeRow?.totalCong || 0} / {employeeRow?.standardWorkDays || 26} công
            </span>
          </div>
        </div>

        <div className="kx-ts-detail-controls">
          <div className="kx-ts-view-seg" role="tablist" aria-label="Chế độ xem bảng công">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'list'}
              className={`kx-ts-view-btn ${viewMode === 'list' ? 'is-active' : ''}`}
              onClick={() => setViewMode('list')}
            >
              ☰ Bảng dòng gọn
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'calendar'}
              className={`kx-ts-view-btn ${viewMode === 'calendar' ? 'is-active' : ''}`}
              onClick={() => setViewMode('calendar')}
            >
              <Icon name="calendar" size={13} /> Lưới lịch tháng
            </button>
          </div>

          {viewMode === 'list' && (
            <button
              type="button"
              className="button button-secondary button-sm"
              onClick={() => setShowAllDays((v) => !v)}
            >
              {showAllDays ? `Đang hiện đủ ${allDays.length} ngày` : `Xem đủ ${allDays.length || 30} ngày`}
            </button>
          )}
        </div>
      </div>

      {viewMode === 'calendar' ? (
        <TimesheetMonthCalendarGrid
          days={allDays}
          formatHHmm={formatHHmm}
          canOverride={canOverride}
          isPersonalView={isPersonalView}
          onOverrideDay={openOverride}
          onCorrectionDay={openCorrection}
        />
      ) : (
        <div className="kx-ts-day-table-shell">
          <table className="kx-ts-day-table">
            <thead>
              <tr>
                <th>Ngày &amp; Thứ</th>
                <th>Ca áp dụng</th>
                <th>Giờ vào → Giờ ra</th>
                <th>Giờ HC</th>
                <th>Công ngày</th>
                <th>Trạng thái &amp; Ghi chú</th>
                {(canOverride || isPersonalView) && <th style={{ textAlign: 'right' }}>Thao tác</th>}
              </tr>
            </thead>
            <tbody>
              {visibleDays.map((day) => {
                const { dateText, weekdayText } = extractDateAndWeekday(day);
                const shiftInfo = extractCleanShiftInfo(day);
                const hasCheck = Boolean(day.checkInTime || day.checkOutTime);
                return (
                  <tr key={day.dateKey} className={day.isSunday ? 'is-sunday' : ''}>
                    <td>
                      <div className="kx-ts-day-cell-date">
                        <strong>{dateText}</strong>
                        {weekdayText && (
                          <span className={`kx-ts-weekday-chip ${day.isSunday ? 'is-sun' : ''}`}>
                            {weekdayText}
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      <div className="kx-ts-shift-inline">
                        <span className="kx-ts-shift-name">{shiftInfo.title}</span>
                        {shiftInfo.hours && <span className="kx-ts-shift-hours">{shiftInfo.hours}</span>}
                      </div>
                    </td>
                    <td>
                      <span className={`kx-ts-time-pair ${hasCheck ? '' : 'is-empty'}`}>
                        <span>{formatHHmm(day.checkInTime)}</span>
                        <span style={{ opacity: 0.55 }}>→</span>
                        <span>{formatHHmm(day.checkOutTime)}</span>
                      </span>
                    </td>
                    <td style={{ whiteSpace: 'nowrap', fontWeight: 700 }}>
                      {day.normalHours > 0 ? `${day.normalHours} giờ` : '—'}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {day.dailyCong > 0 ? (
                        <span className="kx-ts-pill green">{day.dailyCong} công</span>
                      ) : (
                        <span style={{ color: '#64748B', fontWeight: 600 }}>0 công</span>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span className={`kx-ts-pill ${resolveStatusTone(day.statusCode)}`}>
                          {day.statusLabel}
                        </span>
                        {day.note && (
                          <small style={{ color: '#3E5247', fontSize: 12 }}>
                            {day.note}
                          </small>
                        )}
                      </div>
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
                );
              })}
            </tbody>
          </table>
        </div>
      )}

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
