/**
 * @fileoverview Bộ chọn Tháng / Năm chuẩn Tiếng Việt 100% (`MonthPickerInput`).
 * Thay thế hoàn toàn `<input type="month">` mặc định của trình duyệt để không bao giờ hiển thị
 * tiếng Anh ("December 2026", "Jan..Dec", "Clear", "This month") trên máy cài Chrome/Windows tiếng Anh.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  VI_MONTH_LABELS,
  buildSyntheticPickerEvent,
  computePopoverCoords,
  formatYmToVietnamese,
  getCurrentVnYm,
  resolvePickerPortalHost
} from './vietnamesePickerHelpers';
import './VietnameseDateMonthPicker.css';

const parseYearFromYm = (ym) => {
  const match = String(ym || '').match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  return match ? Number(match[1]) : Number(getCurrentVnYm().slice(0, 4));
};

/**
 * Ô chọn Tháng/Năm Tiếng Việt tương thích 1-1 với `<input type="month" value="YYYY-MM" onChange={...} />`.
 *
 * @param {Object} props
 * @param {string} [props.value] - Chuỗi tháng chuẩn `YYYY-MM` (ví dụ `"2026-12"`)
 * @param {(event: Object) => void} [props.onChange] - Nhận `{ target: { value: "YYYY-MM" } }`
 * @param {string} [props.min] - Giới hạn tháng nhỏ nhất (`YYYY-MM`)
 * @param {string} [props.max] - Giới hạn tháng lớn nhất (`YYYY-MM`)
 * @param {boolean} [props.required] - Trường bắt buộc
 * @param {boolean} [props.disabled] - Khóa tương tác
 * @param {string} [props.placeholder] - Nhãn gợi ý khi trống
 * @param {string} [props.className] - Class CSS bổ sung
 * @param {Object} [props.style] - Style bổ sung
 */
export default function MonthPickerInput({
  value = '',
  onChange,
  min,
  max,
  required = false,
  disabled = false,
  placeholder = 'Chọn tháng / năm',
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
  const [viewYear, setViewYear] = useState(() => parseYearFromYm(value));
  const [coords, setCoords] = useState({ top: 0, left: 0 });

  const currentVnYm = getCurrentVnYm();
  const displayText = formatYmToVietnamese(value);

  const emitValue = (nextYm) => {
    if (typeof onChange === 'function') {
      onChange(buildSyntheticPickerEvent({ value: nextYm, name, id }));
    }
  };

  const isMonthDisabled = (ymCandidate) => {
    if (min && /^\d{4}-\d{2}$/.test(min) && ymCandidate < min) return true;
    if (max && /^\d{4}-\d{2}$/.test(max) && ymCandidate > max) return true;
    return false;
  };

  const togglePopover = () => {
    if (disabled) return;
    if (open) {
      setOpen(false);
      return;
    }
    setViewYear(parseYearFromYm(value));
    setCoords(computePopoverCoords(triggerRef.current, 276, 262));
    setPortalHost(resolvePickerPortalHost(triggerRef.current));
    setOpen(true);
  };

  const closePopover = useCallback(() => {
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!open) return undefined;

    const handleReposition = () => {
      setCoords(computePopoverCoords(triggerRef.current, 276, 262));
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

  const minYear = min && /^\d{4}-\d{2}$/.test(min) ? Number(min.slice(0, 4)) : 1990;
  const maxYear = max && /^\d{4}-\d{2}$/.test(max) ? Number(max.slice(0, 4)) : 2100;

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
            aria-label="Chọn tháng và năm"
            className="kx-vi-picker-popover is-month"
            style={{ top: coords.top, left: coords.left }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="kx-vi-picker-header">
              <button
                type="button"
                data-no-progress="true"
                className="kx-vi-picker-nav-btn"
                aria-label="Năm trước"
                disabled={viewYear <= minYear}
                onClick={() => setViewYear((y) => y - 1)}
              >
                ‹
              </button>
              <span className="kx-vi-picker-title">Năm {viewYear}</span>
              <button
                type="button"
                data-no-progress="true"
                className="kx-vi-picker-nav-btn"
                aria-label="Năm sau"
                disabled={viewYear >= maxYear}
                onClick={() => setViewYear((y) => y + 1)}
              >
                ›
              </button>
            </div>

            <div className="kx-vi-month-grid">
              {VI_MONTH_LABELS.map((label, index) => {
                const mm = String(index + 1).padStart(2, '0');
                const candidateYm = `${viewYear}-${mm}`;
                const isSelected = value === candidateYm;
                const isCurrent = currentVnYm === candidateYm;
                const cellDisabled = isMonthDisabled(candidateYm);
                return (
                  <button
                    key={candidateYm}
                    type="button"
                    data-no-progress="true"
                    disabled={cellDisabled}
                    className={`kx-vi-month-cell ${isSelected ? 'is-selected' : ''} ${isCurrent ? 'is-current' : ''}`.trim()}
                    onClick={() => {
                      emitValue(candidateYm);
                      closePopover();
                    }}
                  >
                    {label}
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
                disabled={isMonthDisabled(currentVnYm)}
                className="kx-vi-picker-link-btn is-today"
                onClick={() => {
                  emitValue(currentVnYm);
                  closePopover();
                }}
              >
                Tháng này
              </button>
            </div>
          </div>,
          portalHost
        )}
    </span>
  );
}
