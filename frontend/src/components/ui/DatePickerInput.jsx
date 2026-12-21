/**
 * @fileoverview Bộ chọn Ngày / Tháng / Năm chuẩn Tiếng Việt 100% (`DatePickerInput`).
 * Hiển thị định dạng Việt Nam `DD/MM/YYYY`, lịch Thứ Hai -> Chủ Nhật (`T2..CN`),
 * nút `Xóa` & `Hôm nay` bằng Tiếng Việt, không phụ thuộc ngôn ngữ cài đặt của Chrome/Windows.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  VI_WEEKDAY_LABELS,
  buildSyntheticPickerEvent,
  buildVietnameseCalendarCells,
  computePopoverCoords,
  formatYmdToVietnamese,
  getTodayVnYmd,
  resolvePickerPortalHost
} from './vietnamesePickerHelpers';
import './VietnameseDateMonthPicker.css';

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
 * @param {string} [props.value] - Chuỗi ngày chuẩn `YYYY-MM-DD` (ví dụ `"2026-12-10"`)
 * @param {(event: Object) => void} [props.onChange] - Nhận `{ target: { value: "YYYY-MM-DD" } }`
 * @param {string} [props.min] - Ngày nhỏ nhất (`YYYY-MM-DD`)
 * @param {string} [props.max] - Ngày lớn nhất (`YYYY-MM-DD`)
 * @param {boolean} [props.required] - Trường bắt buộc
 * @param {boolean} [props.disabled] - Khóa tương tác
 * @param {string} [props.placeholder] - Gợi ý khi chưa chọn ngày
 * @param {string} [props.className] - Class CSS bổ sung
 * @param {Object} [props.style] - Style bổ sung
 */
export default function DatePickerInput({
  value = '',
  onChange,
  min,
  max,
  required = false,
  disabled = false,
  placeholder = 'Chọn ngày (dd/mm/yyyy)',
  className = '',
  style,
  name,
  id,
  title,
  'aria-label': ariaLabel
}) {
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [portalHost, setPortalHost] = useState(null);
  const [viewCursor, setViewCursor] = useState(() => parseYearMonthFromYmd(value));
  const [coords, setCoords] = useState({ top: 0, left: 0 });

  const todayYmd = getTodayVnYmd();
  const displayText = formatYmdToVietnamese(value);

  const emitValue = (nextYmd) => {
    if (typeof onChange === 'function') {
      onChange(buildSyntheticPickerEvent({ value: nextYmd, name, id }));
    }
  };

  const isDateDisabled = (ymdCandidate) => {
    if (min && /^\d{4}-\d{2}-\d{2}$/.test(min) && ymdCandidate < min) return true;
    if (max && /^\d{4}-\d{2}-\d{2}$/.test(max) && ymdCandidate > max) return true;
    return false;
  };

  const shiftMonth = (delta) => {
    setViewCursor((prev) => {
      const d = new Date(prev.year, prev.month - 1 + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() + 1 };
    });
  };

  const togglePopover = () => {
    if (disabled) return;
    if (open) {
      setOpen(false);
      return;
    }
    setViewCursor(parseYearMonthFromYmd(value));
    setCoords(computePopoverCoords(triggerRef.current, 296, 326));
    setPortalHost(resolvePickerPortalHost(triggerRef.current));
    setOpen(true);
  };

  const closePopover = useCallback(() => {
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!open) return undefined;

    const handleReposition = () => {
      setCoords(computePopoverCoords(triggerRef.current, 296, 326));
    };

    const handlePointerDown = (event) => {
      const target = event.target;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      closePopover();
    };

    const handleKeyDownCapture = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closePopover();
        triggerRef.current?.focus();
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

  const calendarCells = open ? buildVietnameseCalendarCells(viewCursor.year, viewCursor.month) : [];

  return (
    <span className={`kx-vi-picker-wrap ${className}`.trim()} style={style}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        data-no-progress="true"
        disabled={disabled}
        title={title}
        aria-label={ariaLabel || placeholder}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`kx-vi-picker-trigger ${open ? 'is-open' : ''}`.trim()}
        onClick={togglePopover}
      >
        <span className={`kx-vi-picker-text ${displayText ? '' : 'is-placeholder'}`.trim()}>
          {displayText || placeholder}
        </span>
        <span className="kx-vi-picker-icon" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
        </span>
      </button>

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
              <span className="kx-vi-picker-title">
                Tháng {viewCursor.month} / {viewCursor.year}
              </span>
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
