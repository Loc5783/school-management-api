/**
 * @fileoverview Điều phối hộp thoại xác nhận & cảnh báo chuẩn Kindexa thay thế `window.confirm` / `window.alert`.
 *
 * Mục đích:
 * - Cung cấp API dạng Promise (`await confirmAction(...)`) gọn gàng để mọi màn hình và modal
 *   dùng chung 1 hộp thoại tiếng Việt có độ tương phản cao, chữ to dễ đọc cho nhân sự lớn tuổi / cận thị.
 * - Tự động dự phòng gọi `window.confirm` / `window.alert` nếu `ConfirmDialogHost` chưa được gắn (VD môi trường test).
 */

let activeListener = null;

/**
 * Đăng ký handler hiển thị từ `ConfirmDialogHost`.
 *
 * @param {((request: object) => void) | null} listener
 */
export function registerConfirmDialogListener(listener) {
  activeListener = typeof listener === 'function' ? listener : null;
}

const normalizeDialogInput = (input, defaults) => {
  if (typeof input === 'string') {
    const raw = input.trim();
    const isDanger = /xóa|xoá|hủy|huỷ|khóa|khoá|thu hồi|ngưng|ngừng|lưu trữ|nghỉ việc|thanh lý/i.test(raw);
    return {
      ...defaults,
      message: raw,
      tone: defaults.tone || (isDanger ? 'danger' : 'warning')
    };
  }
  return {
    ...defaults,
    ...(input || {})
  };
};

/**
 * Hiển thị hộp thoại xác nhận chuẩn Kindexa thay thế `window.confirm`.
 *
 * @param {string | { title?: string, message: string, confirmText?: string, cancelText?: string, tone?: 'danger' | 'warning' | 'info' }} input
 * @returns {Promise<boolean>}
 */
export function confirmAction(input) {
  const payload = normalizeDialogInput(input, {
    mode: 'confirm',
    title: 'Xác nhận thao tác',
    message: '',
    confirmText: 'Xác nhận',
    cancelText: 'Hủy bỏ',
    tone: undefined
  });

  if (!activeListener) {
    return Promise.resolve(window.confirm(payload.message));
  }

  return new Promise((resolve) => {
    activeListener({
      ...payload,
      resolve
    });
  });
}

/**
 * Hiển thị hộp thoại thông báo chuẩn Kindexa thay thế `window.alert`.
 *
 * @param {string | { title?: string, message: string, confirmText?: string, tone?: 'danger' | 'warning' | 'info' }} input
 * @returns {Promise<void>}
 */
export function alertDialog(input) {
  const payload = normalizeDialogInput(input, {
    mode: 'alert',
    title: 'Thông báo hệ thống',
    message: '',
    confirmText: 'Đã hiểu',
    tone: 'info'
  });

  if (!activeListener) {
    window.alert(payload.message);
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    activeListener({
      ...payload,
      resolve: () => resolve()
    });
  });
}

