/**
 * Bộ thành phần hiển thị Bảng Điểm Danh & Ra Về 3 Cột (Kanban Mầm non Hoa Nắng).
 * Tách độc lập phần hiển thị thẻ học sinh (Chưa điểm danh / Đi học / Nghỉ học) và
 * hình minh họa SVG thuần Việt để giữ trang AttendanceDetail gọn sạch, dễ bảo trì.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  QUICK_HEALTH_CHIPS,
  formatClockHHhMM,
  formatClockInputHHMM,
  summarizeAllergies
} from '../utils/attendanceKanbanHelpers';

/**
 * Minh họa SVG Thỏ con vui vẻ & Củ cà rốt khi lớp đã điểm danh 100% học sinh.
 */
export function BunnyCarrotEmptyIllustration() {
  return (
    <svg viewBox="0 0 180 140" fill="none" aria-hidden="true">
      <ellipse cx="90" cy="122" rx="58" ry="9" fill="#F3EAD3" />
      {/* Thân và tai thỏ hồng kem ấm áp */}
      <path
        d="M52 52C44 30 50 16 58 18C66 20 68 38 66 54"
        fill="#FADADD"
        stroke="#F2A7B3"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path
        d="M68 50C68 27 78 14 85 18C92 22 86 41 80 55"
        fill="#FADADD"
        stroke="#F2A7B3"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <ellipse cx="57" cy="36" rx="3.5" ry="11" fill="#F59FB0" transform="rotate(-14 57 36)" />
      <ellipse cx="78" cy="35" rx="3.5" ry="11" fill="#F59FB0" transform="rotate(12 78 35)" />
      {/* Chân sau & đuôi bông */}
      <circle cx="40" cy="92" r="8" fill="#FFF5F7" stroke="#F2A7B3" strokeWidth="2" />
      <ellipse cx="66" cy="88" rx="26" ry="20" fill="#FFE4E8" stroke="#F2A7B3" strokeWidth="2.5" />
      {/* Đầu thỏ */}
      <circle cx="76" cy="68" r="21" fill="#FFE9EC" stroke="#F2A7B3" strokeWidth="2.5" />
      {/* Đôi mắt cười híp */}
      <path d="M68 65L73 68L68 71" stroke="#5B3A42" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M86 65L81 68L86 71" stroke="#5B3A42" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="65" cy="74" r="3.5" fill="#F7A1B5" opacity="0.7" />
      <circle cx="88" cy="74" r="3.5" fill="#F7A1B5" opacity="0.7" />
      <path d="M74 74Q77 77 80 74" stroke="#5B3A42" strokeWidth="2" strokeLinecap="round" />
      {/* Tay vươn tới củ cà rốt */}
      <ellipse cx="96" cy="83" rx="9" ry="5" fill="#FFE4E8" stroke="#F2A7B3" strokeWidth="2" transform="rotate(-15 96 83)" />
      {/* Củ cà rốt tươi */}
      <g transform="translate(116, 62) rotate(18)">
        <path d="M12 0C10 -10 4 -14 2 -10C0 -6 6 -2 10 2" fill="#237B3D" />
        <path d="M14 0C16 -11 22 -13 23 -8C24 -4 18 0 14 2" fill="#34A853" />
        <path
          d="M5 4C5 1 21 1 21 4L16 36C15 40 11 40 10 36L5 4Z"
          fill="#FB923C"
          stroke="#EA580C"
          strokeWidth="2"
        />
        <path d="M9 12H16M10 20H15M11 28H15" stroke="#FED7AA" strokeWidth="1.8" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/**
 * Minh họa SVG Em bé thả diều rạng rỡ khi lớp không có bé nào nghỉ học.
 */
export function KiteChildEmptyIllustration() {
  return (
    <svg viewBox="0 0 180 140" fill="none" aria-hidden="true">
      <ellipse cx="86" cy="124" rx="54" ry="8" fill="#F3EAD3" />
      {/* Dây diều uốn lượn */}
      <path
        d="M96 76C112 68 118 54 130 44"
        stroke="#94A3B8"
        strokeWidth="1.8"
        strokeDasharray="3 3"
        strokeLinecap="round"
      />
      {/* Cánh diều sắc màu */}
      <g transform="translate(122, 16)">
        <polygon points="18,0 34,18 18,38 2,18" fill="#F97316" />
        <polygon points="18,0 34,18 18,18" fill="#38BDF8" />
        <polygon points="2,18 18,18 18,38" fill="#FACC15" />
        <path d="M18 38C15 45 22 49 18 55" stroke="#F43F5E" strokeWidth="2" strokeLinecap="round" />
      </g>
      {/* Em bé mầm non vui tươi */}
      <circle cx="74" cy="52" r="16" fill="#FDE2C8" stroke="#E5B895" strokeWidth="2" />
      <path d="M58 49C58 36 88 35 90 49C84 44 66 44 58 49Z" fill="#3B82F6" />
      <circle cx="69" cy="53" r="2" fill="#1E293B" />
      <circle cx="80" cy="53" r="2" fill="#1E293B" />
      <path d="M70 59Q74.5 63 79 59" stroke="#DC2626" strokeWidth="2.2" strokeLinecap="round" />
      {/* Áo xanh Hoa Nắng & tay vẫy cao */}
      <path d="M62 68H86L90 95H58L62 68Z" fill="#237B3D" />
      <path d="M60 72L48 60" stroke="#FDE2C8" strokeWidth="5.5" strokeLinecap="round" />
      <path d="M88 72L100 62" stroke="#FDE2C8" strokeWidth="5.5" strokeLinecap="round" />
      <path d="M66 95L62 115" stroke="#334155" strokeWidth="5.5" strokeLinecap="round" />
      <path d="M82 95L88 113" stroke="#334155" strokeWidth="5.5" strokeLinecap="round" />
    </svg>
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
          {allergyText && <span className="akb-mini-tag allergy">⚠️ Dị ứng: {allergyText}</span>}
          {leaveReq && (
            <span className="akb-mini-tag leave">
              📩 PH xin nghỉ ({leaveReq.status === 'approved' ? 'Đã duyệt' : 'Chờ duyệt'}): {leaveReq.reason}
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
          ✓ Đi học
        </button>
        <button
          type="button"
          className="akb-qbtn late"
          onClick={() => onQuickMark(student, 'late')}
        >
          ⏰ Muộn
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, right: 0 });
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(record?.note || '');
  const [editingClock, setEditingClock] = useState(false);
  const [clockDraft, setClockDraft] = useState(formatClockInputHHMM(record?.checkInTime));
  const [handoverOpen, setHandoverOpen] = useState(false);

  const pickerCandidates =
    Array.isArray(rosterItem?.pickerOptions) && rosterItem.pickerOptions.length > 0
      ? rosterItem.pickerOptions
      : Array.isArray(student?.pickupCandidates)
        ? student.pickupCandidates
        : [];

  const [selectedPickerKey, setSelectedPickerKey] = useState(pickerCandidates[0]?.key || '__custom__');
  const [customPickerName, setCustomPickerName] = useState('');
  const [customPickerRel, setCustomPickerRel] = useState('Người thân');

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
      ? '📷 Khuôn mặt'
      : record?.attendanceMethod === 'card'
        ? '💳 Thẻ từ'
        : record?.attendanceMethod === 'qr'
          ? '📱 Mã QR'
          : '';

  const submitHandover = async () => {
    const chosen = pickerCandidates.find((c) => c.key === selectedPickerKey) || null;
    if (!chosen && !customPickerName.trim()) return;
    await onCheckoutStudent(student, record, {
      chosenOption: chosen,
      customFullName: customPickerName.trim(),
      customRelationship: customPickerRel.trim() || 'Người thân'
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
                    ⏰ Đánh dấu Đi muộn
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
                  📄 Chuyển sang Nghỉ có phép
                </button>
                <button
                  type="button"
                  className="akb-dots-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onQuickMark(student, 'absent', record?.note);
                  }}
                >
                  ✕ Chuyển sang Vắng không phép
                </button>
                <button
                  type="button"
                  className="akb-dots-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenHistory(student);
                  }}
                >
                  📅 Xem lịch sử chuyên cần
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
                    💬 Nhắn tin Phụ huynh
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
          {record?.status === 'late' && <span className="akb-mini-tag late">⏰ Đi muộn</span>}
          {gateMethodLabel && <span className="akb-mini-tag gate">{gateMethodLabel}</span>}
          {allergyText && <span className="akb-mini-tag allergy">⚠️ Dị ứng: {allergyText}</span>}
          {scheduledPickup && !isDeparted && (
            <span className="akb-mini-tag leave">
              📅 PH hẹn đón: {scheduledPickup.picker?.fullName || 'Phụ huynh'}
            </span>
          )}
        </div>
      )}

      <div className="akb-present-mid">
        <div className="akb-arrival-time">
          <span>Đi học:</span>
          {editingClock ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <input
                type="time"
                value={clockDraft}
                onChange={(e) => setClockDraft(e.target.value)}
                style={{ padding: '2px 6px', borderRadius: 6, border: '1px solid #237B3D', fontSize: 12.5 }}
              />
              <button
                type="button"
                className="akb-today-chip"
                onClick={() => {
                  onSaveCheckInClock(student, record, clockDraft);
                  setEditingClock(false);
                }}
              >
                Lưu
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="akb-arrival-clock-btn"
              title="Bấm để chỉnh giờ đến lớp"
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
            <span style={{ color: '#D97706' }}>➡</span> Ra về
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
          onClick={() => {
            if (!editingNote) setNoteDraft(record?.note || '');
            setEditingNote((v) => !v);
          }}
        >
          <span className="akb-note-plus">+</span>
          <span>{record?.note ? `Ghi chú: ${record.note}` : 'Thêm ghi chú'}</span>
        </button>
      </div>

      {editingNote && (
        <div className="akb-note-editor">
          <input
            value={noteDraft}
            maxLength={500}
            placeholder="Nhập ghi chú sức khỏe, gửi thuốc, đón sớm..."
            onChange={(e) => setNoteDraft(e.target.value)}
          />
          <div className="akb-health-chips">
            {QUICK_HEALTH_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                className="akb-health-chip"
                onClick={() =>
                  setNoteDraft((prev) => (prev.includes(chip) ? prev : prev ? `${prev}; ${chip}` : chip))
                }
              >
                +{chip}
              </button>
            ))}
          </div>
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
              Lưu ghi chú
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
          {isExcused ? '📄 Nghỉ có phép' : '⚠️ Vắng không phép'}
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
              💬 Hỏi thăm PH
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
