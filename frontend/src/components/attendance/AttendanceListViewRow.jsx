/**
 * @fileoverview Dòng học sinh ở chế độ xem "Danh sách" (`AttendanceListViewRow`) trên trang Điểm danh lớp.
 *
 * Khắc phục triệt để [BUG-02] & [BUG-16]:
 * 1. Hiển thị đầy đủ huy hiệu đỏ cảnh báo dị ứng (`summarizeAllergies`) giống hệt Bảng 3 cột.
 * 2. Hiển thị đầy đủ nút trả trẻ `Ra về` (kèm ngăn chọn người đón hợp lệ / `+ Người thân khác` & `Hoàn tác`)
 *    và khóa trả trẻ khi trẻ chưa được điểm danh có mặt (`P0-5`).
 * 3. Hiển thị trực tiếp thông báo lỗi kiểm tra SĐT / xác nhận phụ huynh ngay khi bấm hoặc nhập sai (`BUG-16`).
 */

import { useState } from 'react';
import Icon from '../Icon';
import AdHocPickerFields from '../pickup/AdHocPickerFields';
import {
  EMPTY_ADHOC_PICKER_DRAFT,
  validateAdHocPickerDraft
} from '../pickup/adHocPickerValidation';
import {
  MORNING_AND_LATE_NOTE_CHIPS,
  formatClockHHhMM,
  formatClockInputHHMM,
  summarizeAllergies
} from '../../utils/attendanceKanbanHelpers';

/**
 * Hiển thị 1 dòng học sinh trong chế độ Danh sách (`viewMode === 'list'`) với đầy đủ cảnh báo dị ứng và đón trả.
 */
export default function AttendanceListViewRow({
  rowNumber,
  student,
  record = {},
  rosterItem = null,
  statuses = [],
  attendDate,
  isToday = false,
  hasPickups = false,
  busy = false,
  onUpdateRecord,
  onToggleQuickChip,
  onBuildVietnamCheckInIso,
  onOpenHistory,
  onCheckoutStudent,
  onUndoCheckout
}) {
  const currentStatus = record.status || null;
  const isPresentAtSchool = currentStatus === 'present' || currentStatus === 'late';
  const allergyText = summarizeAllergies(student);
  const checkInClock = formatClockHHhMM(record.checkInTime);
  const isDeparted = Boolean(rosterItem?.departed || record.checkOutTime);
  const checkOutClock = formatClockHHhMM(rosterItem?.departedAt || record.checkOutTime);
  const departedPicker = rosterItem?.departedPickerName || record.pickerName || '';

  const methodBadge =
    record.attendanceMethod === 'card'
      ? 'Thẻ từ'
      : record.attendanceMethod === 'face'
        ? 'Máy chấm công'
        : '';

  const pickerCandidates =
    Array.isArray(rosterItem?.pickerOptions) && rosterItem.pickerOptions.length > 0
      ? rosterItem.pickerOptions
      : Array.isArray(student?.pickupCandidates)
        ? student.pickupCandidates
        : [];

  const [handoverOpen, setHandoverOpen] = useState(false);
  const [selectedPickerKey, setSelectedPickerKey] = useState(pickerCandidates[0]?.key || '__custom__');
  const [adHocDraft, setAdHocDraft] = useState(EMPTY_ADHOC_PICKER_DRAFT);
  const [adHocError, setAdHocError] = useState('');

  const submitHandover = async () => {
    const chosen = pickerCandidates.find((c) => c.key === selectedPickerKey) || null;
    if (!chosen) {
      const errMsg = validateAdHocPickerDraft(adHocDraft);
      if (errMsg) {
        setAdHocError(errMsg);
        return;
      }
    }
    setAdHocError('');
    await onCheckoutStudent?.(student, record, {
      chosenOption: chosen,
      isAdHocPicker: !chosen,
      customFullName: adHocDraft.fullName.trim(),
      customPhone: adHocDraft.phone.trim(),
      customRelationship: (adHocDraft.relationship || 'Người thân').trim(),
      parentVerified: Boolean(adHocDraft.parentVerified),
      parentVerificationMethod: adHocDraft.parentVerificationMethod || 'phone_call',
      parentVerificationNote: adHocDraft.parentVerificationNote.trim()
    });
    setHandoverOpen(false);
  };

  return (
    <article className={`student-row ${busy ? 'is-busy' : ''}`}>
      <span className="row-number">{String(rowNumber).padStart(2, '0')}</span>
      <span className="student-avatar large">{String(student.fullName || 'B').charAt(0)}</span>

      <div className="student-details">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <strong>{student.fullName}</strong>
          {student.nickname && (
            <span style={{ fontSize: 12, fontWeight: 700, color: '#1B6B32' }}>({student.nickname})</span>
          )}
          <button
            type="button"
            onClick={() => onOpenHistory?.(student)}
            style={{
              border: '1px solid #D9CEB4',
              background: '#FFFDF6',
              color: '#237B3D',
              borderRadius: 999,
              fontSize: 11.5,
              fontWeight: 700,
              padding: '2px 9px',
              cursor: 'pointer'
            }}
            title="Xem lịch sử điểm danh của bé"
          >
            Lịch sử
          </button>
        </div>

        {allergyText && (
          <div style={{ marginTop: 4 }}>
            <span className="akb-mini-tag allergy">Dị ứng: {allergyText}</span>
          </div>
        )}

        <small style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
          <span>
            {student.gender === 'female' ? 'Nữ' : 'Nam'} · {student.studentCode}
          </span>
          {(methodBadge || checkInClock || checkOutClock || departedPicker) && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '1px 7px',
                borderRadius: 999,
                background: methodBadge ? '#EFFBD9' : '#FAF3DF',
                border: '1px solid #BCE784',
                color: '#1B6B32',
                fontWeight: 700,
                fontSize: 11.5
              }}
            >
              {methodBadge || 'Giờ lớp'}
              {checkInClock ? ` · Đến ${checkInClock}` : ''}
              {checkOutClock ? ` · Về ${checkOutClock}` : ''}
              {departedPicker ? ` (${departedPicker})` : ''}
            </span>
          )}
        </small>
      </div>

      <div className="status-controls" style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {statuses.map((status) => (
            <button
              key={status.value}
              type="button"
              onClick={() =>
                onUpdateRecord?.(student._id, {
                  status: status.value,
                  ...(['present', 'late'].includes(status.value) && !record.checkInTime
                    ? { checkInTime: new Date().toISOString() }
                    : {})
                })
              }
              className={`status-option ${status.value} ${currentStatus === status.value ? 'selected' : ''}`}
            >
              {status.short}
            </button>
          ))}
        </div>

        {hasPickups && isPresentAtSchool && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {isDeparted ? (
              <>
                <span className="akb-departed-pill">✓ Đã về {checkOutClock || ''}</span>
                {isToday && rosterItem?.confirmedPickupId && (
                  <button
                    type="button"
                    onClick={() => onUndoCheckout?.(student, rosterItem)}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: '#B45309',
                      fontWeight: 700,
                      fontSize: 11.5,
                      cursor: 'pointer',
                      textDecoration: 'underline',
                      padding: 0
                    }}
                  >
                    Hoàn tác
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                className="akb-checkout-btn"
                disabled={busy}
                onClick={() => {
                  setSelectedPickerKey(pickerCandidates[0]?.key || '__custom__');
                  setAdHocError('');
                  setHandoverOpen((v) => !v);
                }}
              >
                <Icon name="arrowRight" size={14} /> Ra về
              </button>
            )}
          </div>
        )}
      </div>

      <div className="student-row-note-col">
        {handoverOpen && !isDeparted && isPresentAtSchool && (
          <div className="akb-handover-drawer" style={{ marginBottom: 8 }}>
            <strong style={{ fontSize: 12, color: '#1B6B32' }}>Chọn người đón bé {student.fullName}:</strong>
            <div className="akb-picker-chips">
              {pickerCandidates.map((cand) => (
                <button
                  key={cand.key}
                  type="button"
                  className={`akb-picker-chip ${selectedPickerKey === cand.key ? 'selected' : ''}`}
                  onClick={() => {
                    setSelectedPickerKey(cand.key);
                    setAdHocError('');
                  }}
                >
                  {cand.fullName} ({cand.relationship})
                </button>
              ))}
              <button
                type="button"
                className={`akb-picker-chip ${selectedPickerKey === '__custom__' ? 'selected' : ''}`}
                onClick={() => setSelectedPickerKey('__custom__')}
              >
                + Người thân khác
              </button>
            </div>
            {selectedPickerKey === '__custom__' && (
              <>
                <AdHocPickerFields
                  compact
                  value={adHocDraft}
                  onChange={(next) => {
                    setAdHocDraft(next);
                    if (adHocError) setAdHocError('');
                  }}
                />
                {adHocError && (
                  <small role="alert" style={{ color: '#B91C1C', fontWeight: 700, fontSize: 11.5 }}>
                    ⚠ {adHocError}
                  </small>
                )}
              </>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
              <button type="button" className="akb-picker-chip" onClick={() => setHandoverOpen(false)}>
                Đóng
              </button>
              <button type="button" className="akb-picker-chip selected" disabled={busy} onClick={() => void submitHandover()}>
                ✓ Xác nhận trả trẻ
              </button>
            </div>
          </div>
        )}

        {currentStatus === 'late' && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
              marginBottom: 5,
              padding: '4px 8px',
              borderRadius: 8,
              background: '#FFFBEB',
              border: '1px solid #FCD34D',
              fontSize: 12
            }}
          >
            <strong style={{ color: '#92400E' }}>Đi muộn · Giờ đến:</strong>
            <input
              type="time"
              aria-label={`Giờ đến muộn của ${student.fullName}`}
              value={formatClockInputHHMM(record.checkInTime)}
              onChange={(e) => {
                const iso = onBuildVietnamCheckInIso?.(attendDate, e.target.value);
                if (iso) onUpdateRecord?.(student._id, { checkInTime: iso });
              }}
              style={{
                padding: '2px 6px',
                borderRadius: 6,
                border: '1px solid #D97706',
                fontSize: 12,
                fontWeight: 700,
                color: '#92400E',
                background: '#FFFFFF'
              }}
            />
          </div>
        )}

        <input
          className="note-input"
          name={`attendance_note_${student._id}`}
          value={record.note || ''}
          maxLength={500}
          onChange={(event) => onUpdateRecord?.(student._id, { note: event.target.value })}
          placeholder={
            currentStatus === 'late'
              ? 'Nhập lý do đi muộn & ghi chú sức khỏe đầu ngày...'
              : 'Ghi chú sức khỏe đầu ngày / dặn dò...'
          }
          style={currentStatus === 'late' ? { borderColor: '#F59E0B', background: '#FFFDF5' } : undefined}
        />

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {MORNING_AND_LATE_NOTE_CHIPS.map((chip) => {
            const activeChip = String(record.note || '').includes(chip);
            return (
              <button
                key={chip}
                type="button"
                onClick={() => onToggleQuickChip?.(student._id, chip)}
                style={{
                  border: `1px solid ${activeChip ? '#22C55E' : '#E5D9BE'}`,
                  background: activeChip ? '#DCFCE7' : '#FAF2DD',
                  color: activeChip ? '#14532D' : '#4B5E51',
                  fontWeight: activeChip ? 700 : 500,
                  fontSize: 11,
                  borderRadius: 6,
                  padding: '1px 6px',
                  cursor: 'pointer'
                }}
              >
                {activeChip ? `✓ ${chip}` : `+${chip}`}
              </button>
            );
          })}
        </div>
      </div>
    </article>
  );
}
