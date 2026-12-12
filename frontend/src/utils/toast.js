/**
 * @fileoverview API thông báo nổi (toast) dùng chung toàn ứng dụng Kindexa.
 *
 * Mục đích:
 * - Hiển thị cảnh báo / lỗi / thành công ở GÓC DƯỚI BÊN PHẢI màn hình, luôn nhìn thấy dù người dùng
 *   đang cuộn tới cuối modal dài (trước đây banner lỗi nằm đầu modal nên bị che khuất).
 * - Gọi được từ bất kỳ đâu (component, util, interceptor) mà không cần Context:
 *   `notify.error('...')`, `notify.success('...')`.
 *
 * NOTE: `ToastHost` (gắn 1 lần tại `App.jsx`) đăng ký listener. Khi chưa có host (VD môi trường test),
 * thông báo được xếp hàng đợi và hiển thị ngay khi host gắn vào.
 */

export const TOAST_TYPES = Object.freeze({
  SUCCESS: 'success',
  ERROR: 'error',
  WARNING: 'warning',
  INFO: 'info'
});

/** Thời gian tự ẩn (ms) theo mức độ — lỗi giữ lâu hơn để người lớn tuổi kịp đọc. */
export const TOAST_DURATION_MS = Object.freeze({
  success: 4500,
  info: 5500,
  warning: 8000,
  error: 9000
});

/** Chặn lặp: cùng 1 nội dung trong khoảng này chỉ hiện 1 lần. */
const DEDUPE_WINDOW_MS = 1500;
const MAX_MESSAGE_LENGTH = 320;

let activeListener = null;
let pendingQueue = [];
const recentMessages = new Map();
let toastSeq = 0;

/**
 * Đăng ký handler hiển thị toast (chỉ `ToastHost` gọi).
 *
 * @param {((toast: object) => void) | null} listener
 */
export function registerToastListener(listener) {
  activeListener = typeof listener === 'function' ? listener : null;
  if (activeListener && pendingQueue.length) {
    const queued = pendingQueue;
    pendingQueue = [];
    queued.forEach((item) => activeListener(item));
  }
}

const normalizeText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

/**
 * Hiển thị 1 toast.
 *
 * @param {{ type?: string, message: string, title?: string, durationMs?: number }} input
 * @returns {number|null} id của toast hoặc null nếu bị bỏ qua (rỗng / trùng lặp).
 */
export function showToast(input) {
  const raw = typeof input === 'string' ? { message: input } : (input || {});
  let message = normalizeText(raw.message);
  if (!message) return null;
  if (message.length > MAX_MESSAGE_LENGTH) message = `${message.slice(0, MAX_MESSAGE_LENGTH - 1)}…`;

  const type = Object.values(TOAST_TYPES).includes(raw.type) ? raw.type : TOAST_TYPES.INFO;
  const dedupeKey = `${type}|${message}`;
  const now = Date.now();
  const lastShownAt = recentMessages.get(dedupeKey);
  if (lastShownAt && now - lastShownAt < DEDUPE_WINDOW_MS) return null;
  recentMessages.set(dedupeKey, now);
  // Dọn bộ nhớ chặn lặp để Map không phình mãi theo thời gian.
  if (recentMessages.size > 60) {
    recentMessages.forEach((at, key) => {
      if (now - at > DEDUPE_WINDOW_MS) recentMessages.delete(key);
    });
  }

  toastSeq += 1;
  const toast = {
    id: toastSeq,
    type,
    message,
    title: normalizeText(raw.title),
    durationMs: Number.isFinite(raw.durationMs) ? raw.durationMs : TOAST_DURATION_MS[type]
  };
  if (activeListener) activeListener(toast);
  else pendingQueue = [...pendingQueue.slice(-4), toast];
  return toast.id;
}

export const notify = Object.freeze({
  show: showToast,
  success: (message, title) => showToast({ type: TOAST_TYPES.SUCCESS, message, title }),
  error: (message, title) => showToast({ type: TOAST_TYPES.ERROR, message, title }),
  warning: (message, title) => showToast({ type: TOAST_TYPES.WARNING, message, title }),
  info: (message, title) => showToast({ type: TOAST_TYPES.INFO, message, title })
});

export default notify;

