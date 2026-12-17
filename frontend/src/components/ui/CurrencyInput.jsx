/**
 * Ô nhập tiền tệ VNĐ thông minh tự động chèn dấu chấm phân cách hàng nghìn (1.000.000) ngay khi gõ.
 * Tương thích 1-1 với <input type="number" value={...} onChange={(e) => ...} /> để thay thế an toàn
 * mà vẫn gửi chuỗi số sạch (ví dụ "1000000") về state biểu mẫu và API Backend.
 */
import { useLayoutEffect, useRef } from 'react';
import {
  formatVndDigitsWithDots,
  parseVndInputToRawDigits,
  resolveCursorByDigitCount,
} from '../../utils/currencyInputFormat';

/**
 * Component ô nhập số tiền VNĐ có dấu chấm hàng nghìn/triệu/tỷ.
 *
 * @param {object} props Thuộc tính component
 * @param {string|number} [props.value] Giá trị số hiện tại trong state (ví dụ 4300000 hoặc "4300000")
 * @param {Function} [props.onChange] Hàm nhận sự kiện giả lập `e.target.value` là chuỗi số sạch ("4300000")
 * @param {Function} [props.onValueChange] Callback phụ nhận `(rawDigitsString, numericValue)`
 * @param {boolean} [props.allowNegative=false] Cho phép nhập số âm
 * @param {number} [props.max] Giới hạn trần số tiền tối đa (tùy chọn)
 * @param {string} [props.className] Class CSS tùy biến
 * @param {object} [props.style] Inline style bổ sung
 * @returns {JSX.Element} Phần tử input tiền tệ chuẩn Kindexa
 */
export default function CurrencyInput({
  value,
  onChange,
  onValueChange,
  allowNegative = false,
  max,
  min,
  className = '',
  style,
  placeholder = '0',
  disabled = false,
  readOnly = false,
  name,
  id,
  required,
  autoFocus,
  'aria-label': ariaLabel,
  ...restProps
}) {
  const safeDomProps = { ...restProps };
  delete safeDomProps.step;
  delete safeDomProps.type;
  const inputRef = useRef(null);
  const pendingCaretDigitsRef = useRef(null);

  const displayValue = formatVndDigitsWithDots(value, { allowNegative });

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el || pendingCaretDigitsRef.current === null) return;
    if (document.activeElement === el) {
      const nextPos = resolveCursorByDigitCount(displayValue, pendingCaretDigitsRef.current);
      el.setSelectionRange(nextPos, nextPos);
    }
    pendingCaretDigitsRef.current = null;
  }, [displayValue]);

  const handleInputChange = (event) => {
    const rawTyped = event.target.value || '';
    const selectionStart = event.target.selectionStart ?? rawTyped.length;

    // Bước 1: Đếm số chữ số nằm trước con trỏ để giữ nguyên vị trí gõ khi chèn dấu chấm
    const textBeforeCaret = rawTyped.slice(0, selectionStart);
    const digitsBeforeCaret = (textBeforeCaret.match(/\d/g) || []).length;
    pendingCaretDigitsRef.current = digitsBeforeCaret;

    // Bước 2: Chuẩn hóa chuỗi số sạch để lưu vào state nghiệp vụ
    let cleanDigits = parseVndInputToRawDigits(rawTyped, { allowNegative });

    if (cleanDigits && cleanDigits !== '-') {
      const numericCandidate = Number(cleanDigits);
      if (Number.isFinite(max) && numericCandidate > max) {
        cleanDigits = String(Math.trunc(max));
      }
      if (Number.isFinite(min) && min >= 0 && numericCandidate < 0) {
        cleanDigits = '0';
      }
    }

    const numericValue = cleanDigits && cleanDigits !== '-' ? Number(cleanDigits) : 0;

    if (typeof onValueChange === 'function') {
      onValueChange(cleanDigits, numericValue);
    }

    if (typeof onChange === 'function') {
      onChange({
        ...event,
        target: {
          ...event.target,
          name: name ?? event.target.name,
          id: id ?? event.target.id,
          value: cleanDigits,
        },
        currentTarget: {
          ...event.currentTarget,
          name: name ?? event.currentTarget.name,
          id: id ?? event.currentTarget.id,
          value: cleanDigits,
        },
      });
    }
  };

  return (
    <input
      {...safeDomProps}
      ref={inputRef}
      id={id}
      name={name}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={displayValue}
      onChange={handleInputChange}
      placeholder={placeholder}
      disabled={disabled}
      readOnly={readOnly}
      required={required}
      autoFocus={autoFocus}
      aria-label={ariaLabel}
      className={`kx-currency-input ${className}`.trim()}
      style={{
        fontVariantNumeric: 'tabular-nums',
        letterSpacing: '0.01em',
        ...style,
      }}
    />
  );
}
