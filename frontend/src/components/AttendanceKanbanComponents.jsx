/**
 * Bộ thành phần hiển thị Bảng Điểm Danh & Ra Về 3 Cột (Kanban Kindexa).
 * Tách độc lập phần hiển thị thẻ học sinh (Chưa điểm danh / Đi học / Nghỉ học) và
 * biểu tượng trạng thái trống để giữ trang AttendanceDetail gọn sạch, dễ bảo trì.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import {
  MORNING_AND_LATE_NOTE_CHIPS,
  formatClockHHhMM,
  formatClockInputHHMM,
  summarizeAllergies
} from '../utils/attendanceKanbanHelpers';

/**
 * Biểu tượng trạng thái rỗng tối giản, chuyên nghiệp khi cột đã xử lý xong.
 */
export function BunnyCarrotEmptyIllustration() {
  return (
    <div aria-hidden="true" className="akb-empty-icon-box">
      <Icon name="clipboardCheck" size={26} />
    </div>
  );
}

/**
 * Biểu tượng trạng thái rỗng tối giản khi lớp không có học sinh nghỉ học.
 */
export function KiteChildEmptyIllustration() {
  return (
    <div aria-hidden="true" className="akb-empty-icon-box">
      <Icon name="checkCircle" size={26} />
    </div>
  );
}

function StudentAvatar({ student }) {
  const initial = String(student?.fullName || 'B').trim().split(/\s+/).pop()?.charAt(0) || 'B';
  return (
    <span className={`akb-avatar ${student?.gender === 'female' ? 'female' : ''}`}>
      {student?.avatar ? <img src={student.avatar} alt={student.fullName} /> : initial.toUpperCase()}
    </span>
  );
}

function StudentCardSubtitle({ student }) {
  const nickname = String(student?.nickname || '').trim();
  return (
    <div className="akb-student-sub">
      <span>{student?.studentCode || '—'}</span>
      {nickname && (
        <>
          <span>•</span>
          <span className="akb-nickname-pill">{nickname}</span>
        </>
      )}
    </div>
  );
}

/**
 * Thẻ học sinh trong cột 1: Chưa điểm danh (chạm 1 nút lưu ngay lập tức).
 */
export function UnmarkedStudentCard({ student, leaveReq, busy, onQuickMark, onOpenHistory }) {
  const allergyText = summarizeAllergies(student);

  return (
    <article className={`akb-card ${busy ? 'busy' : ''}`}>
      <div className="akb-card-top">
        <div className="akb-student-ident">
          <StudentAvatar student={student} />
          <div className="akb-student-meta">
            <div className="akb-student-name">{student.fullName}</div>
            <StudentCardSubtitle student={student} />
          </div>
        </div>
        <button
          type="button"
          className="akb-dots-btn"
          title="Xem lịch sử chuyên cần"
          onClick={() => onOpenHistory(student)}
        >
          i
        </button>
      </div>

      {(allergyText || leaveReq) && (
        <div className="akb-tag-row">
          {allergyText && <span className="akb-mini-tag allergy">Dị ứng: {allergyText}</span>}
          {leaveReq && (
            <span className="akb-mini-tag leave">
              PH xin nghỉ ({leaveReq.status === 'approved' ? 'Đã duyệt' : 'Chờ duyệt'}): {leaveReq.reason}
            </span>
          )}
        </div>
      )}

      <div className="akb-quick-actions">
        <button
          type="button"
          className="akb-qbtn present"
          onClick={() => onQuickMark(student, 'present')}
        >
          Đi học
        </button>
        <button
          type="button"
          className="akb-qbtn late"
          onClick={() => onQuickMark(student, 'late')}
        >
          Đi muộn
        </button>
        <button
          type="button"
          className="akb-qbtn excused"
          onClick={() =>
            onQuickMark(
              student,
              'absent_permission',
              leaveReq?.reason ? `Nghỉ có phép: ${leaveReq.reason}` : undefined
            )
          }
        >
          Có phép
        </button>
        <button
          type="button"
          className="akb-qbtn absent"
          onClick={() => onQuickMark(student, 'absent')}
        >
          Vắng
        </button>
      </div>
    </article>
  );
}

/**
 * Thẻ học sinh trong cột 2: Đi học (hiển thị giờ đến, nút Ra về 1 chạm, Thêm ghi chú, Menu •••).
 */
export function PresentStudentCard({
  student,
  record,
  rosterItem,
  busy,
  isToday,
  hasPickups,
  canMessageParent,
  onQuickMark,
  onSaveNote,
  onSaveCheckInClock,
  onCheckoutStudent,
  onUndoCheckout,
  onResetUnmarked,
  onOpenHistory,
  onNavigateMessages
}) {
  const isLate = record?.status === 'late';
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, right: 0 });
  const [editingNote, setEditingNote] = useState(() => Boolean(record?.status === 'late' && !record?.note));
  const [noteDraft, setNoteDraft] = useState(record?.note || '');
  const [editingClock, setEditingClock] = useState(false);
  const [clockDraft, setClockDraft] = useState(formatClockInputHHMM(record?.checkInTime));
  const [handoverOpen, setHandoverOpen] = useState(false);

  // Tự động mở ô nhập lý do đi muộn ngay khi học sinh vừa được chuyển sang trạng thái Đi muộn và chưa có ghi chú (GV-10)
  const prevStatusRef = useRef(record?.status);
  useEffect(() => {
    if (record?.status === 'late' && prevStatusRef.current !== 'late' && !record?.note) {
      setNoteDraft(record?.note || '');
      setEditingNote(true);
    }
    prevStatusRef.current = record?.status;
  }, [record?.status, record?.note]);

  const chipOptions = useMemo(() => MORNING_AND_LATE_NOTE_CHIPS, []);

  const pickerCandidates =
    Array.isArray(rosterItem?.pickerOptions) && rosterItem.pickerOptions.length > 0
      ? rosterItem.pickerOptions
      : Array.isArray(student?.pickupCandidates)
        ? student.pickupCandidates
        : [];

  const [selectedPickerKey, setSelectedPickerKey] = useState(pickerCandidates[0]?.key || '__custom__');
  const [customPickerName, setCustomPickerName] = useState('');
  const [customPickerRel, setCustomPickerRel] = useState('Người thân');
  const [skipAfternoonSnack, setSkipAfternoonSnack] = useState(false);

  const menuBtnRef = useRef(null);
  const portalMenuRef = useRef(null);

  const toggleDotsMenu = () => {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    const rect = menuBtnRef.current?.getBoundingClientRect();
    if (rect) {
      const estHeight = 230;
      const openUpward = rect.bottom + estHeight > window.innerHeight - 12 && rect.top > estHeight;
      setMenuPos({
        top: openUpward ? Math.max(12, rect.top - estHeight + 16) : rect.bottom + 6,
        right: Math.max(12, window.innerWidth - rect.right)
      });
    }
    setMenuOpen(true);
  };

  useEffect(() => {
    if (!menuOpen) return undefined;
    const closeOnOutside = (e) => {
      if (
        menuBtnRef.current &&
        !menuBtnRef.current.contains(e.target) &&
        (!portalMenuRef.current || !portalMenuRef.current.contains(e.target))
      ) {
        setMenuOpen(false);
      }
    };
    const closeOnScrollOrEsc = (e) => {
      if (e.type === 'keydown' && e.key !== 'Escape') return;
      setMenuOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutside);
    window.addEventListener('scroll', closeOnScrollOrEsc, true);
    window.addEventListener('resize', closeOnScrollOrEsc);
    window.addEventListener('keydown', closeOnScrollOrEsc);
    return () => {
      document.removeEventListener('mousedown', closeOnOutside);
      window.removeEventListener('scroll', closeOnScrollOrEsc, true);
      window.removeEventListener('resize', closeOnScrollOrEsc);
      window.removeEventListener('keydown', closeOnScrollOrEsc);
    };
  }, [menuOpen]);

  const allergyText = summarizeAllergies(student);
  const arrivalClock = formatClockHHhMM(record?.checkInTime) || '07h45';
  const isDeparted = Boolean(rosterItem?.departed || record?.checkOutTime);
  const departedClock = formatClockHHhMM(rosterItem?.departedAt || record?.checkOutTime);
  const departedPicker = rosterItem?.departedPickerName || record?.pickerName || '';
  const scheduledPickup = rosterItem?.scheduledPickup || null;

  const gateMethodLabel =
    record?.attendanceMethod === 'face'
      ? 'Nhận diện khuôn mặt'
      : record?.attendanceMethod === 'card'
        ? 'Thẻ từ'
        : record?.attendanceMethod === 'qr'
          ? 'Mã QR'
          : '';

  const submitHandover = async () => {
    const chosen = pickerCandidates.find((c) => c.key === selectedPickerKey) || null;
    if (!chosen && !customPickerName.trim()) return;
    await onCheckoutStudent(student, record, {
      chosenOption: chosen,
      customFullName: customPickerName.trim(),
      customRelationship: customPickerRel.trim() || 'Người thân',
      skipAfternoonSnack
    });
    setHandoverOpen(false);
  };

  return (
    <article className={`akb-card ${busy ? 'busy' : ''}`}>
      <div className="akb-card-top">
        <div className="akb-student-ident">
          <StudentAvatar student={student} />
          <div className="akb-student-meta">
            <div className="akb-student-name">{student.fullName}</div>
            <StudentCardSubtitle student={student} />
          </div>
        </div>

        <div className="akb-dots-wrap">
          <button
            ref={menuBtnRef}
            type="button"
            className="akb-dots-btn"
            aria-label="Tùy chọn học sinh"
            onClick={toggleDotsMenu}
          >
            •••
          </button>
          {menuOpen &&
            createPortal(
              <div
                ref={portalMenuRef}
                className="akb-dots-menu"
                style={{ top: menuPos.top, right: menuPos.right }}
              >
                {record?.status === 'late' ? (
                  <button
                    type="button"
                    className="akb-dots-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onQuickMark(student, 'present', record?.note);
                    }}
                  >
                    ✓ Đổi sang Đi học đúng giờ
                  </button>
                ) : (
                  <button
                    type="button"
                    className="akb-dots-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onQuickMark(student, 'late', record?.note);
                    }}
                  >
                    Đánh dấu Đi muộn
                  </button>
                )}
                <button
                  type="button"
                  className="akb-dots-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onQuickMark(student, 'absent_permission', record?.note);
                  }}
                >
                  Chuyển sang Nghỉ có phép
                </button>
                <button
                  type="button"
                  className="akb-dots-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onQuickMark(student, 'absent', record?.note);
                  }}
                >
                  Chuyển sang Vắng không phép
                </button>
                <button
                  type="button"
                  className="akb-dots-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenHistory(student);
                  }}
                >
                  Xem lịch sử chuyên cần
                </button>
                {canMessageParent && (
                  <button
                    type="button"
                    className="akb-dots-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onNavigateMessages(student);
                    }}
                  >
                    Nhắn tin Phụ huynh
                  </button>
                )}
                {record?._id && !isDeparted && (
                  <button
                    type="button"
                    className="akb-dots-item danger"
                    onClick={() => {
                      setMenuOpen(false);
                      onResetUnmarked(student, record);
                    }}
                  >
                    ↩ Hoàn tác về Chưa điểm danh
                  </button>
                )}
              </div>,
              document.body
            )}
        </div>
      </div>

      {(record?.status === 'late' || gateMethodLabel || allergyText || scheduledPickup) && (
        <div className="akb-tag-row">
          {record?.status === 'late' && <span className="akb-mini-tag late">Đi muộn</span>}
          {gateMethodLabel && <span className="akb-mini-tag gate">{gateMethodLabel}</span>}
          {allergyText && <span className="akb-mini-tag allergy">Dị ứng: {allergyText}</span>}
          {scheduledPickup && !isDeparted && (
            <span className="akb-mini-tag leave">
              PH hẹn đón: {scheduledPickup.picker?.fullName || 'Phụ huynh'}
            </span>
          )}
        </div>
      )}

      <div className="akb-present-mid">
        <div className="akb-arrival-time">
          <span style={isLate ? { color: '#B45309', fontWeight: 700 } : undefined}>
            {isLate ? 'Giờ đến muộn:' : 'Đi học:'}
          </span>
          {editingClock ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <input
                type="time"
                aria-label="Giờ học sinh đến lớp"
                value={clockDraft}
                onChange={(e) => setClockDraft(e.target.value)}
                style={{
                  padding: '2px 6px',
                  borderRadius: 6,
                  border: `1px solid ${isLate ? '#D97706' : '#237B3D'}`,
                  fontSize: 12.5
                }}
              />
              <button
                type="button"
                className="akb-today-chip"
                onClick={() => {
                  onSaveCheckInClock(student, record, clockDraft);
                  setEditingClock(false);
                }}
              >
                Lưu giờ
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="akb-arrival-clock-btn"
              title="Bấm để chỉnh giờ đến lớp"
              style={
                isLate
                  ? {
                      background: '#FEF3C7',
                      borderColor: '#F59E0B',
                      color: '#92400E',
                      fontWeight: 800
                    }
                  : undefined
              }
              onClick={() => {
                setClockDraft(formatClockInputHHMM(record?.checkInTime));
                setEditingClock(true);
              }}
            >
              {arrivalClock}
            </button>
          )}
        </div>

        {isDeparted ? (
          <div className="akb-departed-box">
            <span className="akb-departed-pill">✓ Đã về {departedClock || ''}</span>
            <span className="akb-departed-sub">
              {departedPicker ? `Đón: ${departedPicker}` : 'Đã bàn giao'}
              {isToday && hasPickups && rosterItem?.confirmedPickupId && (
                <>
                  {' · '}
                  <button
                    type="button"
                    onClick={() => onUndoCheckout(student, rosterItem)}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: '#B45309',
                      fontWeight: 700,
                      fontSize: 11,
                      cursor: 'pointer',
                      padding: 0,
                      textDecoration: 'underline'
                    }}
                  >
                    Hoàn tác
                  </button>
                </>
              )}
            </span>
          </div>
        ) : (
          <button
            type="button"
            className="akb-checkout-btn"
            onClick={() => {
              setSelectedPickerKey(pickerCandidates[0]?.key || '__custom__');
              setHandoverOpen((v) => !v);
            }}
          >
            <Icon name="arrowRight" size={14} /> Ra về
          </button>
        )}
      </div>

      {handoverOpen && !isDeparted && (
        <div className="akb-handover-drawer">
          <strong style={{ fontSize: 12, color: '#1B6B32' }}>Chọn người đón bé {student.fullName}:</strong>
          <div className="akb-picker-chips">
            {pickerCandidates.map((cand) => (
              <button
                key={cand.key}
                type="button"
                className={`akb-picker-chip ${selectedPickerKey === cand.key ? 'selected' : ''}`}
                onClick={() => setSelectedPickerKey(cand.key)}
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
            <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 6 }}>
              <input
                placeholder="Họ tên người đón *"
                value={customPickerName}
                onChange={(e) => setCustomPickerName(e.target.value)}
                style={{ padding: '6px 8px', borderRadius: 7, border: '1px solid #D9CEB4', fontSize: 12 }}
              />
              <input
                placeholder="Quan hệ (Ông/Bà/Cô...)"
                value={customPickerRel}
                onChange={(e) => setCustomPickerRel(e.target.value)}
                style={{ padding: '6px 8px', borderRadius: 7, border: '1px solid #D9CEB4', fontSize: 12 }}
              />
            </div>
          )}
          {isToday && new Date().getHours() < 14 && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 700, color: '#92400E', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 8, padding: '6px 9px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={skipAfternoonSnack}
                onChange={(e) => setSkipAfternoonSnack(e.target.checked)}
                style={{ width: 16, height: 16 }}
              />
              <span>Cắt suất ăn xế chiều hôm nay (bé về sớm trước 13:30)</span>
            </label>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button
              type="button"
              className="akb-picker-chip"
              onClick={() => setHandoverOpen(false)}
            >
              Đóng
            </button>
            <button
              type="button"
              className="akb-picker-chip selected"
              disabled={selectedPickerKey === '__custom__' && !customPickerName.trim()}
              onClick={submitHandover}
            >
              ✓ Xác nhận trả trẻ
            </button>
          </div>
        </div>
      )}

      <div className="akb-card-foot">
        <button
          type="button"
          className="akb-add-note-btn"
          style={
            isLate
              ? {
                  color: '#92400E',
                  fontWeight: 700,
                  background: '#FFFBEB',
                  border: '1px dashed #F59E0B',
                  borderRadius: 8,
                  padding: '5px 9px',
                  width: '100%',
                  justifyContent: 'flex-start'
                }
              : undefined
          }
          onClick={() => {
            if (!editingNote) setNoteDraft(record?.note || '');
            setEditingNote((v) => !v);
          }}
        >
          <span className="akb-note-plus">{record?.note ? '✎' : '+'}</span>
          <span>
            {record?.note
              ? `${isLate ? 'Lý do đi muộn / Sức khỏe' : 'Ghi chú'}: ${record.note}`
              : isLate
                ? 'Nhập lý do đi muộn & sức khỏe đầu ngày'
                : 'Thêm ghi chú sức khỏe đầu ngày'}
          </span>
        </button>
      </div>

      {editingNote && (
        <div
          className="akb-note-editor"
          style={
            isLate
              ? {
                  background: '#FFFBEB',
                  border: '1px solid #FCD34D',
                  borderRadius: 10,
                  padding: '9px 10px'
                }
              : undefined
          }
        >
          <small
            style={{
              display: 'block',
              fontSize: 11.5,
              fontWeight: 800,
              color: isLate ? '#92400E' : '#1E6A34',
              marginBottom: 4
            }}
          >
            {isLate ? 'Lý do / Ghi chú đi muộn & Sức khỏe đầu ngày:' : 'Ghi chú sức khỏe đầu ngày:'}
          </small>
          <input
            value={noteDraft}
            maxLength={500}
            aria-label={isLate ? 'Lý do đi muộn và ghi chú sức khỏe' : 'Ghi chú sức khỏe đầu ngày'}
            placeholder={
              isLate
                ? 'Nhập lý do đi muộn (VD: đi tiêm về muộn, kẹt xe) & tình trạng sức khỏe...'
                : 'Nhập ghi chú sức khỏe đầu ngày, gửi thuốc, đón sớm...'
            }
            onChange={(e) => setNoteDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onSaveNote(student, record, noteDraft);
                setEditingNote(false);
              }
            }}
          />
          <div className="akb-health-chips">
            {chipOptions.map((chip) => {
              const activeChip = noteDraft.includes(chip);
              return (
                <button
                  key={chip}
                  type="button"
                  className="akb-health-chip"
                  style={
                    activeChip
                      ? {
                          background: '#DCFCE7',
                          borderColor: '#22C55E',
                          color: '#14532D',
                          fontWeight: 700
                        }
                      : undefined
                  }
                  onClick={() =>
                    setNoteDraft((prev) => (prev.includes(chip) ? prev : prev ? `${prev}; ${chip}` : chip))
                  }
                >
                  {activeChip ? `✓ ${chip}` : `+ ${chip}`}
                </button>
              );
            })}
          </div>
          {isToday && new Date().getHours() < 14 && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 700, color: '#92400E', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 8, padding: '6px 9px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={skipAfternoonSnack}
                onChange={(e) => setSkipAfternoonSnack(e.target.checked)}
                style={{ width: 16, height: 16 }}
              />
              <span>Cắt suất ăn xế chiều hôm nay (bé về sớm trước 13:30)</span>
            </label>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button type="button" className="akb-picker-chip" onClick={() => setEditingNote(false)}>
              Đóng
            </button>
            <button
              type="button"
              className="akb-picker-chip selected"
              onClick={() => {
                onSaveNote(student, record, noteDraft);
                setEditingNote(false);
              }}
            >
              {isLate ? 'Lưu ghi chú đi muộn' : 'Lưu ghi chú'}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

/**
 * Thẻ học sinh trong cột 3: Nghỉ học (phân rõ Nghỉ có phép / Không phép, hiển thị lý do PH và nút Bé đã đến lớp).
 */
export function AbsentStudentCard({
  student,
  record,
  leaveReq,
  busy,
  canMessageParent,
  onQuickMark,
  onSaveNote,
  onResetUnmarked,
  onOpenHistory,
  onNavigateMessages
}) {
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(record?.note || '');
  const isExcused = record?.status === 'absent_permission';

  return (
    <article className={`akb-card ${busy ? 'busy' : ''}`}>
      <div className="akb-card-top">
        <div className="akb-student-ident">
          <StudentAvatar student={student} />
          <div className="akb-student-meta">
            <div className="akb-student-name">{student.fullName}</div>
            <StudentCardSubtitle student={student} />
          </div>
        </div>
        <button
          type="button"
          className="akb-dots-btn"
          title="Xem lịch sử chuyên cần"
          onClick={() => onOpenHistory(student)}
        >
          i
        </button>
      </div>

      <div className="akb-tag-row">
        <span className={`akb-mini-tag ${isExcused ? 'leave' : 'allergy'}`}>
          {isExcused ? 'Nghỉ có phép' : 'Vắng không phép'}
        </span>
        <button
          type="button"
          className="akb-health-chip"
          onClick={() =>
            onQuickMark(student, isExcused ? 'absent' : 'absent_permission', record?.note)
          }
        >
          Đổi sang {isExcused ? 'Không phép' : 'Có phép'}
        </button>
      </div>

      {leaveReq?.reason && !String(record?.note || '').includes(leaveReq.reason) && (
        <p style={{ margin: '7px 0 0', fontSize: 12, color: '#92400E', background: '#FFFBEB', padding: '5px 8px', borderRadius: 8 }}>
          Đơn PH: {leaveReq.reason}
        </p>
      )}

      <div className="akb-present-mid">
        <button
          type="button"
          className="akb-qbtn present"
          style={{ padding: '6px 12px' }}
          onClick={() => onQuickMark(student, 'present', record?.note)}
        >
          ✓ Bé đã đến lớp
        </button>
        <div style={{ display: 'flex', gap: 6 }}>
          {canMessageParent && (
            <button
              type="button"
              className="akb-picker-chip"
              onClick={() => onNavigateMessages(student)}
            >
              Hỏi thăm PH
            </button>
          )}
          {record?._id && (
            <button
              type="button"
              className="akb-picker-chip"
              title="Đưa về cột Chưa điểm danh"
              onClick={() => onResetUnmarked(student, record)}
            >
              ↩
            </button>
          )}
        </div>
      </div>

      <div className="akb-card-foot">
        <button
          type="button"
          className="akb-add-note-btn"
          onClick={() => {
            if (!editingNote) setNoteDraft(record?.note || '');
            setEditingNote((v) => !v);
          }}
        >
          <span className="akb-note-plus">+</span>
          <span>{record?.note ? `Lý do: ${record.note}` : 'Thêm lý do nghỉ / ghi chú'}</span>
        </button>
      </div>

      {editingNote && (
        <div className="akb-note-editor">
          <input
            value={noteDraft}
            maxLength={500}
            placeholder="VD: Gia đình báo bé sốt nhẹ, xin nghỉ 1 ngày..."
            onChange={(e) => setNoteDraft(e.target.value)}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button type="button" className="akb-picker-chip" onClick={() => setEditingNote(false)}>
              Hủy
            </button>
            <button
              type="button"
              className="akb-picker-chip selected"
              onClick={() => {
                onSaveNote(student, record, noteDraft);
                setEditingNote(false);
              }}
            >
              Lưu lý do
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
