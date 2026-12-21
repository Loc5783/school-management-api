/**
 * @fileoverview Custom hook trì hoãn cập nhật giá trị tìm kiếm (`useDebouncedValue`) để ngăn trình duyệt
 * bắn hàng chục truy vấn Regex vào MongoDB trên từng nhịp gõ phím khi danh sách có 3.000–4.000+ bản ghi.
 */

import { useEffect, useState } from 'react';

/**
 * Trả về giá trị đã được trì hoãn `delayMs` mili-giây sau khi người dùng ngừng gõ.
 * Nếu chuỗi bị xóa rỗng (`''`), cập nhật nhanh ở khung tiếp theo để hiển thị lại danh sách gốc tức thì.
 *
 * @template T
 * @param {T} value - Giá trị gốc thay đổi theo từng phím bấm
 * @param {number} [delayMs=280] - Thời gian chờ sau phím bấm cuối (mặc định 280ms)
 * @returns {T}
 */
export default function useDebouncedValue(value, delayMs = 280) {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const effectiveDelay = value === '' ? 0 : delayMs;
    const timer = window.setTimeout(() => {
      setDebounced(value);
    }, effectiveDelay);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
