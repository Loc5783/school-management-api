import { useEffect } from 'react';
import { showToast, TOAST_TYPES } from '../utils/toast';

/**
 * @fileoverview Cầu nối tự động chuyển các banner phản hồi (lỗi / thành công / cảnh báo) trong trang & modal
 * thành toast góc dưới bên phải, đồng thời chuẩn hóa thông báo validation của trình duyệt sang tiếng Việt.
 *
 * Tại sao làm vậy (Why):
 * - Hàng trăm màn hình đang render lỗi dạng `<div className="form-error">` ở ĐẦU modal. Khi người dùng cuộn xuống
 *   cuối modal và bấm "Lưu", lỗi hiện ở phía trên nên họ tưởng hệ thống không phản hồi.
 * - Thay vì sửa tay từng màn hình (dễ sót), cầu nối theo dõi DOM: banner nào xuất hiện / đổi nội dung sẽ được
 *   bắn thành toast và ẩn bản gốc (nếu là banner ngắn, không có nút thao tác).
 *
 * NOTE:
 * - Banner có nút / liên kết / danh sách (VD danh sách dòng lỗi khi nhập Excel, nút "Thử lại") vẫn GIỮ NGUYÊN tại chỗ
 *   để người dùng thao tác, chỉ bắn thêm toast tóm tắt.
 * - Không áp dụng cho trang đăng nhập (lỗi nằm ngay cạnh nút) hoặc vùng gắn `data-toast="off"`.
 * - Màn hình mới có thể gọi trực tiếp `notify.error(...)` từ `utils/toast.js` thay vì render banner.
 */

const FEEDBACK_SELECTOR = [
  '.form-error',
  '.account-modal-error',
  '.accounting-error',
  '.kr-error',
  '.timekeeping-notice',
  '.nt-feedback-banner',
  '.bgh-error-banner',
  '[data-toast-feedback]'
].join(',');

const EXCLUDED_SCOPE_SELECTOR = '.login-page, .kx-toast-stack, [data-toast="off"]';
const KEEP_INLINE_CHILD_SELECTOR = 'button, a, input, select, textarea, ul, ol, table, details';
const CONTAINER_SELECTOR = 'form, [role="dialog"], [class*="modal"], [class*="drawer"]';
const MAX_HIDDEN_TEXT_LENGTH = 280;
const RESCAN_AFTER_ACTION_MS = 160;
const MAX_LABEL_LENGTH = 70;
const PRIMARY_ACTION_PATTERN = /primary|btn-save|submit|confirm/i;

const normalizeText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

/** Xác định mức độ thông báo dựa trên class/role của banner gốc. */
function resolveFeedbackType(el) {
  const cls = typeof el.className === 'string' ? el.className : '';
  if (/\bsuccess\b/.test(cls)) return TOAST_TYPES.SUCCESS;
  if (/\bwarning\b/.test(cls)) return TOAST_TYPES.WARNING;
  if (/\b(error|danger)\b/.test(cls) || el.matches('.form-error, .account-modal-error, .accounting-error')) {
    return TOAST_TYPES.ERROR;
  }
  if (el.matches('.kr-error')) return el.getAttribute('role') === 'status' ? TOAST_TYPES.WARNING : TOAST_TYPES.ERROR;
  if (/\binfo\b/.test(cls)) return TOAST_TYPES.INFO;
  return el.getAttribute('role') === 'alert' ? TOAST_TYPES.ERROR : TOAST_TYPES.INFO;
}

/** Banner chỉ được xét khi khối cha đang hiển thị (tránh bắn toast từ tab đang ẩn). */
const isParentVisible = (el) => Boolean(el.parentElement && el.parentElement.getClientRects().length > 0);

/** Lấy nhãn hiển thị của ô nhập để ghép vào câu thông báo validation. */
function resolveFieldLabel(field) {
  let labelEl = field.closest('label');
  if (!labelEl && field.id) {
    try {
      labelEl = document.querySelector(`label[for="${CSS.escape(field.id)}"]`);
    } catch {
      labelEl = null;
    }
  }
  if (!labelEl) {
    // Mẫu phổ biến trong dự án: <div><label>Tên</label><input/></div>
    const prev = field.previousElementSibling;
    if (prev && prev.tagName === 'LABEL') labelEl = prev;
  }
  let text = '';
  if (labelEl) {
    const clone = labelEl.cloneNode(true);
    clone.querySelectorAll('input, select, textarea, button, small, option').forEach((node) => node.remove());
    text = normalizeText(clone.textContent);
  }
  text = text || field.getAttribute('aria-label') || field.getAttribute('placeholder') || '';
  text = normalizeText(text).replace(/[*:]+\s*$/g, '').trim();
  return text.length > MAX_LABEL_LENGTH ? `${text.slice(0, MAX_LABEL_LENGTH - 1)}…` : text;
}

/** Dịch trạng thái `ValidityState` sang câu tiếng Việt rõ ràng. */
function buildValidationMessage(field) {
  const label = resolveFieldLabel(field);
  const named = label ? `«${label}»` : 'Trường này';
  const { validity } = field;
  const isChoice = field.tagName === 'SELECT' || field.type === 'checkbox' || field.type === 'radio';
  if (validity.valueMissing) return isChoice ? `Vui lòng chọn ${named}.` : `Vui lòng nhập ${named}.`;
  if (validity.badInput) return `${named} phải là số hợp lệ.`;
  if (validity.typeMismatch) {
    if (field.type === 'email') return `${named} chưa đúng định dạng email (VD: tenban@gmail.com).`;
    if (field.type === 'url') return `${named} chưa đúng định dạng đường dẫn (bắt đầu bằng http:// hoặc https://).`;
    return `${named} chưa đúng định dạng.`;
  }
  if (validity.rangeUnderflow) return `${named} phải từ ${field.min} trở lên.`;
  if (validity.rangeOverflow) return `${named} không được vượt quá ${field.max}.`;
  if (validity.tooShort) return `${named} cần tối thiểu ${field.minLength} ký tự (hiện có ${field.value.length}).`;
  if (validity.tooLong) return `${named} chỉ được tối đa ${field.maxLength} ký tự.`;
  if (validity.stepMismatch) return `${named} chưa đúng bước giá trị cho phép (bước ${field.step}).`;
  if (validity.patternMismatch) return field.title ? `${named}: ${field.title}` : `${named} chưa đúng định dạng yêu cầu.`;
  if (validity.customError && field.validationMessage) return field.validationMessage;
  return `${named} chưa hợp lệ, vui lòng kiểm tra lại.`;
}

/**
 * Component không render gì — chỉ gắn các listener toàn cục. Gắn 1 lần tại `App.jsx`.
 */
export default function FeedbackToastBridge() {
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined;

    // Ghi nhớ nội dung đã bắn toast theo từng phần tử để không lặp khi React re-render.
    const seenText = new WeakMap();
    let rafId = 0;
    let lastInvalidAt = 0;

    /**
     * Quét toàn bộ banner phản hồi đang có trên trang.
     * @param {Element|null} actionScope - Khi người dùng vừa bấm nút trong 1 form/modal, các lỗi KHÔNG đổi chữ
     *   trong cùng phạm vi đó vẫn được nhắc lại (VD bấm "Lưu" lần 2 với cùng 1 lỗi validation).
     */
    const scan = (actionScope = null) => {
      rafId = 0;
      document.querySelectorAll(FEEDBACK_SELECTOR).forEach((el) => {
        if (el.closest(EXCLUDED_SCOPE_SELECTOR)) return;
        if (el.parentElement?.closest(FEEDBACK_SELECTOR)) return;
        const text = normalizeText(el.textContent);
        const previous = seenText.get(el);
        if (!text) {
          seenText.set(el, '');
          return;
        }
        const type = resolveFeedbackType(el);
        const isRepeatAfterAction = Boolean(
          actionScope && previous === text && actionScope.contains(el)
          && (type === TOAST_TYPES.ERROR || type === TOAST_TYPES.WARNING)
        );
        if (previous === text && !isRepeatAfterAction) return;
        if (!isParentVisible(el)) return;
        seenText.set(el, text);
        const keepInline = text.length > MAX_HIDDEN_TEXT_LENGTH || Boolean(el.querySelector(KEEP_INLINE_CHILD_SELECTOR));
        el.setAttribute('data-kx-toasted', keepInline ? 'mirrored' : 'hidden');
        showToast({ type, message: text });
      });
    };

    const scheduleScan = () => {
      if (!rafId) rafId = window.requestAnimationFrame(() => scan());
    };

    // Chỉ kích hoạt quét DOM khi biến động thực sự chạm vào phần tử thông báo/lỗi (FEEDBACK_SELECTOR),
    // tránh quét lại toàn bộ document trên mỗi ký tự người dùng gõ trong ô input hoặc khi render bảng lớn.
    const handleMutations = (mutations) => {
      for (let i = 0; i < mutations.length; i += 1) {
        const m = mutations[i];
        if (m.type === 'characterData') {
          if (m.target.parentElement?.closest?.(FEEDBACK_SELECTOR)) {
            scheduleScan();
            return;
          }
        } else if (m.type === 'childList') {
          if (m.target instanceof Element && m.target.closest(FEEDBACK_SELECTOR)) {
            scheduleScan();
            return;
          }
          for (let j = 0; j < m.addedNodes.length; j += 1) {
            const node = m.addedNodes[j];
            if (
              node instanceof Element &&
              (node.matches(FEEDBACK_SELECTOR) || Boolean(node.querySelector(FEEDBACK_SELECTOR)))
            ) {
              scheduleScan();
              return;
            }
          }
        }
      }
    };

    const observer = new MutationObserver(handleMutations);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    scheduleScan();

    // Người dùng bấm nút trong form/modal => sau khi React cập nhật state, nhắc lại lỗi còn tồn tại.
    const handleAction = (event) => {
      const button = event.target instanceof Element ? event.target.closest('button, [type="submit"]') : null;
      // Chỉ nhắc lại lỗi khi bấm nút GỬI / LƯU (submit hoặc nút chính), không nhắc khi bấm tab, bật/tắt, thêm dòng...
      const isPrimaryAction = Boolean(button && (button.type === 'submit' || PRIMARY_ACTION_PATTERN.test(button.className || '')));
      if (event.type !== 'submit' && !isPrimaryAction) return;
      const scope = event.type === 'submit' ? event.target : button.closest(CONTAINER_SELECTOR);
      if (!(scope instanceof Element)) return;
      window.setTimeout(() => scan(scope), RESCAN_AFTER_ACTION_MS);
    };

    // Thay bong bóng validation mặc định của trình duyệt (tiếng Anh, dễ bị che trong modal) bằng toast tiếng Việt.
    const handleInvalid = (event) => {
      const field = event.target;
      if (!(field instanceof HTMLElement) || field.closest(EXCLUDED_SCOPE_SELECTOR)) return;
      event.preventDefault();
      field.classList.add('kx-field-invalid');
      field.setAttribute('aria-invalid', 'true');
      const now = Date.now();
      // Chỉ báo & cuộn tới Ô LỖI ĐẦU TIÊN của mỗi lần bấm gửi, tránh dồn hàng loạt toast.
      if (now - lastInvalidAt < 400) return;
      lastInvalidAt = now;
      showToast({ type: TOAST_TYPES.WARNING, title: 'Thông tin chưa hợp lệ', message: buildValidationMessage(field) });
      try {
        field.scrollIntoView({ block: 'center', behavior: 'smooth' });
        field.focus({ preventScroll: true });
      } catch {
        field.focus();
      }
    };

    const clearInvalidMark = (event) => {
      const field = event.target;
      if (!(field instanceof HTMLElement) || !field.classList.contains('kx-field-invalid')) return;
      if (typeof field.checkValidity === 'function' && field.checkValidity()) {
        field.classList.remove('kx-field-invalid');
        field.removeAttribute('aria-invalid');
      }
    };

    // Chống lăn chuột vô tình làm đổi số tiền / định lượng khi ô số đang được focus.
    const handleWheel = (event) => {
      const field = event.target;
      if (field instanceof HTMLInputElement && field.type === 'number' && document.activeElement === field) {
        field.blur();
      }
    };

    document.addEventListener('click', handleAction, true);
    document.addEventListener('submit', handleAction, true);
    document.addEventListener('invalid', handleInvalid, true);
    document.addEventListener('input', clearInvalidMark, true);
    document.addEventListener('change', clearInvalidMark, true);
    document.addEventListener('wheel', handleWheel, { capture: true, passive: true });

    return () => {
      observer.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
      document.removeEventListener('click', handleAction, true);
      document.removeEventListener('submit', handleAction, true);
      document.removeEventListener('invalid', handleInvalid, true);
      document.removeEventListener('input', clearInvalidMark, true);
      document.removeEventListener('change', clearInvalidMark, true);
      document.removeEventListener('wheel', handleWheel, { capture: true });
    };
  }, []);

  return null;
}
