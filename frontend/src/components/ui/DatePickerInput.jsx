/**
 * @fileoverview Bộ chọn Ngày / Tháng / Năm chuẩn Tiếng Việt 100% (`DatePickerInput`).
 * Hỗ trợ đầy đủ:
 * - Gõ trực tiếp `DD/MM/YYYY` từ bàn phím (tự chèn dấu `/`, kiểm tra ngày hợp lệ).
 * - Chọn nhanh **Tháng** & **Năm** bằng menu thả xuống (không phải bấm mũi tên hàng chục lần).
 * - Tùy chọn khóa Thứ Bảy & Chủ Nhật (`disableWeekends`) cho nghiệp vụ xin nghỉ học mầm non.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  VI_MONTH_LABELS,
  VI_WEEKDAY_LABELS,
  buildPickerYearOptions,
  buildSyntheticPickerEvent,
  buildVietnameseCalendarCells,
  computePopoverCoords,
  formatTypingDateDraft,
  formatYmdToVietnamese,
  getTodayVnYmd,
  isWeekendYmd,
  parseVietnameseTypedDate,
  resolvePickerPortalHost
} from './vietnamesePickerHelpers';
import './VietnameseDateMonthPicker.css';
import './VietnameseDatePickerControls.css';

const parseYearMonthFromYmd = (ymd) => {
  const match = String(ymd || '').match(/^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
  if (match) return { year: Number(match[1]), month: Number(match[2]) };
  const today = getTodayVnYmd();
  return { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
};

/**
 * Ô chọn Ngày/Tháng/Năm Tiếng Việt tương thích 1-1 với `<input type="date" value="YYYY-MM-DD" onChange={...} />`.
 *
 * @param {Object} props
 * @param {string} [props.value] - Chuỗi ngày chuẩn `YYYY-MM-DD`
 * @param {(event: Object) => void} [props.onChange] - Nhận `{ target: { value: "YYYY-MM-DD" } }`
 * @param {string} [props.min] - Ngày nhỏ nhất (`YYYY-MM-DD`)
 * @param {string} [props.max] - Ngày lớn nhất (`YYYY-MM-DD`)
 * @param {boolean} [props.disableWeekends] - Khóa chọn Thứ Bảy & Chủ Nhật
 * @param {boolean} [props.required] - Trường bắt buộc
 * @param {boolean} [props.disabled] - Khóa tương tác
 * @param {string} [props.placeholder] - Gợi ý khi chưa chọn ngày
 */
export default function DatePickerInput({
  value = '',
  onChange,
  min,
  max,
  disableWeekends = false,
  required = false,
  disabled = false,
  placeholder = 'dd/mm/yyyy',
  className = '',
  style,
  name,
  id,
  title,
  'aria-label': ariaLabel
}) {
  const wrapRef = useRef(null);
  const inputRef = useRef(null);
  const popoverRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [portalHost, setPortalHost] = useState(null);
  const [viewCursor, setViewCursor] = useState(() => parseYearMonthFromYmd(value));
  const [coords, setCoords] = useState({ top: 0, left: 0 });
  const [typedDraft, setTypedDraft] = useState(null);

  const todayYmd = getTodayVnYmd();
  const formattedValue = formatYmdToVietnamese(value);
  const inputText = typedDraft !== null ? typedDraft : formattedValue;

  const isDateDisabled = useCallback(
    (ymdCandidate) => {
      if (!ymdCandidate) return false;
      if (min && /^\d{4}-\d{2}-\d{2}$/.test(min) && ymdCandidate < min) return true;
      if (max && /^\d{4}-\d{2}-\d{2}$/.test(max) && ymdCandidate > max) return true;
      if (disableWeekends && isWeekendYmd(ymdCandidate)) return true;
      return false;
    },
    [min, max, disableWeekends]
  );

  const emitValue = (nextYmd) => {
    setTypedDraft(null);
    if (typeof onChange === 'function') {
      onChange(buildSyntheticPickerEvent({ value: nextYmd, name, id }));
    }
  };

  const openPopover = () => {
    if (disabled) return;
    setViewCursor(parseYearMonthFromYmd(value));
    setCoords(computePopoverCoords(wrapRef.current, 304, 336));
    setPortalHost(resolvePickerPortalHost(wrapRef.current));
    setOpen(true);
  };

  const closePopover = useCallback(() => {
    setOpen(false);
  }, []);

  const togglePopover = () => {
    if (disabled) return;
    if (open) closePopover();
    else openPopover();
  };

  const shiftMonth = (delta) => {
    setViewCursor((prev) => {
      const d = new Date(prev.year, prev.month - 1 + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() + 1 };
    });
  };

  const handleTypedChange = (event) => {
    const masked = formatTypingDateDraft(event.target.value, inputText);
    setTypedDraft(masked);
    if (!masked && !required) {
      emitValue('');
      return;
    }
    const parsedYmd = parseVietnameseTypedDate(masked);
    if (parsedYmd && masked.length >= 8 && !isDateDisabled(parsedYmd)) {
      setViewCursor(parseYearMonthFromYmd(parsedYmd));
      if (masked.length === 10) {
        emitValue(parsedYmd);
      }
    }
  };

  const commitTypedDraft = () => {
    if (typedDraft === null) return;
    const trimmed = typedDraft.trim();
    if (!trimmed) {
      if (!required) emitValue('');
      else setTypedDraft(null);
      return;
    }
    const parsedYmd = parseVietnameseTypedDate(trimmed);
    if (parsedYmd && !isDateDisabled(parsedYmd)) {
      emitValue(parsedYmd);
    } else {
      setTypedDraft(null);
    }
  };

  const handleInputKeyDown = (event) => {
    if (event.key === 'Enter') {
      const parsedYmd = typedDraft !== null ? parseVietnameseTypedDate(typedDraft) : null;
      if (parsedYmd && !isDateDisabled(parsedYmd)) {
        event.preventDefault();
        emitValue(parsedYmd);
        closePopover();
      }
    } else if (event.key === 'ArrowDown' && !open) {
      event.preventDefault();
      openPopover();
    }
  };

  useEffect(() => {
    if (!open) return undefined;
    const handleReposition = () => {
      setCoords(computePopoverCoords(wrapRef.current, 304, 336));
    };
    const handlePointerDown = (event) => {
      const target = event.target;
      if (wrapRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      closePopover();
    };
    const handleKeyDownCapture = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closePopover();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    document.addEventListener('mousedown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDownCapture, true);
    return () => {
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
      document.removeEventListener('mousedown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDownCapture, true);
    };
  }, [open, closePopover]);

  const yearOptions = useMemo(() => buildPickerYearOptions(viewCursor.year), [viewCursor.year]);
  const calendarCells = open ? buildVietnameseCalendarCells(viewCursor.year, viewCursor.month) : [];

  return (
    <span ref={wrapRef} className={`kx-vi-picker-wrap ${className}`.trim()} style={style}>
      <span className={`kx-vi-picker-trigger is-editable ${open ? 'is-open' : ''} ${disabled ? 'is-disabled' : ''}`.trim()}>
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          disabled={disabled}
          title={title}
          aria-label={ariaLabel || placeholder}
          placeholder={placeholder}
          value={inputText}
          className="kx-vi-picker-direct-input"
          onFocus={() => {
            if (!open) openPopover();
          }}
          onChange={handleTypedChange}
          onBlur={commitTypedDraft}
          onKeyDown={handleInputKeyDown}
        />
        <button
          type="button"
          data-no-progress="true"
          disabled={disabled}
          aria-label="Mở lịch chọn ngày tháng năm"
          aria-haspopup="dialog"
          aria-expanded={open}
          className="kx-vi-picker-cal-btn"
          onClick={togglePopover}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
        </button>
      </span>

      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          className="kx-vi-picker-hidden-input"
          name={name}
          value={value || ''}
          required={required}
          onChange={() => {}}
        />
      )}

      {open &&
        portalHost &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Chọn ngày tháng năm"
            className="kx-vi-picker-popover is-date"
            style={{ top: coords.top, left: coords.left }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="kx-vi-picker-header">
              <button
                type="button"
                data-no-progress="true"
                className="kx-vi-picker-nav-btn"
                aria-label="Tháng trước"
                onClick={() => shiftMonth(-1)}
              >
                ‹
              </button>
              <div className="kx-vi-picker-select-group">
                <select
                  aria-label="Chọn tháng"
                  className="kx-vi-picker-select"
                  value={viewCursor.month}
                  onChange={(e) =>
                    setViewCursor((prev) => ({ ...prev, month: Number(e.target.value) }))
                  }
                >
                  {VI_MONTH_LABELS.map((label, idx) => (
                    <option key={label} value={idx + 1}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Chọn năm"
                  className="kx-vi-picker-select is-year"
                  value={viewCursor.year}
                  onChange={(e) =>
                    setViewCursor((prev) => ({ ...prev, year: Number(e.target.value) }))
                  }
                >
                  {yearOptions.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                data-no-progress="true"
                className="kx-vi-picker-nav-btn"
                aria-label="Tháng sau"
                onClick={() => shiftMonth(1)}
              >
                ›
              </button>
            </div>

            <div className="kx-vi-weekdays">
              {VI_WEEKDAY_LABELS.map((wd) => (
                <span key={wd}>{wd}</span>
              ))}
            </div>

            <div className="kx-vi-day-grid">
              {calendarCells.map((cell) => {
                const isSelected = value === cell.ymd;
                const isToday = todayYmd === cell.ymd;
                const cellDisabled = isDateDisabled(cell.ymd);
                return (
                  <button
                    key={cell.ymd}
                    type="button"
                    data-no-progress="true"
                    disabled={cellDisabled}
                    title={disableWeekends && isWeekendYmd(cell.ymd) ? 'Thứ Bảy / Chủ Nhật nghỉ cuối tuần' : undefined}
                    className={`kx-vi-day-cell ${cell.outside ? 'is-outside' : ''} ${isSelected ? 'is-selected' : ''} ${isToday ? 'is-today' : ''}`.trim()}
                    onClick={() => {
                      emitValue(cell.ymd);
                      closePopover();
                    }}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            <div className="kx-vi-picker-footer">
              {!required && value ? (
                <button
                  type="button"
                  data-no-progress="true"
                  className="kx-vi-picker-link-btn is-clear"
                  onClick={() => {
                    emitValue('');
                    closePopover();
                  }}
                >
                  Xóa
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                data-no-progress="true"
                disabled={isDateDisabled(todayYmd)}
                className="kx-vi-picker-link-btn is-today"
                onClick={() => {
                  emitValue(todayYmd);
                  closePopover();
                }}
              >
                Hôm nay
              </button>
            </div>
          </div>,
          portalHost
        )}
    </span>
  );
}
