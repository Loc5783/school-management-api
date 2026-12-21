import { useEffect } from 'react';

/**
 * Danh sách toàn bộ class lớp phủ nền (backdrop/overlay) của các Modal trong hệ thống.
 * Mọi Modal đều được render qua `createPortal(..., document.body)` để phủ kín cả Sidebar và Header.
 */
const MODAL_BACKDROP_SELECTOR = [
  '.modal-backdrop',
  '.account-modal-backdrop',
  '.report-modal-backdrop',
  '.asset-modal-backdrop',
  '.nutrition-modal-backdrop',
  '.hik-modal-backdrop',
  '.audit-modal-backdrop',
  '.hn-guide-modal-backdrop',
  '.hr-journal-overlay',
  '.hr-lightbox-backdrop',
  '.student-excel-import-modal-overlay'
].join(', ');

/**
 * Bộ bảo vệ tương tác & khóa cuộn toàn cục cho Modal (`ModalInteractionGuard`).
 *
 * Nhiệm vụ:
 * 1. Tự động phát hiện mọi Modal đang mở trong `document.body`.
 * 2. Khóa cuộn trang nền (`html` & `body` `overflow: hidden`) kèm bù độ rộng thanh cuộn để tránh giật bố cục.
 * 3. Gán thuộc tính `inert` và `aria-hidden="true"` lên `#root` (bao gồm cả Sidebar, Header và bảng dữ liệu)
 *    để người dùng chỉ có thể cuộn, bấm chuột và nhấn phím `Tab` bên trong Modal đang mở trên cùng.
 * 4. Khi có nhiều Modal xếp chồng (ví dụ: xem trước tài liệu mở đè lên Modal hồ sơ), tự động khóa Modal bên dưới
 *    và khôi phục tuần tự ngay khi đóng.
 */
/**
 * Dịch toàn bộ thông báo kiểm tra ràng buộc HTML5 mặc định của trình duyệt sang tiếng Việt rõ nghĩa,
 * đảm bảo không bao giờ xuất hiện tooltip tiếng Anh ("Please fill out this field", "Value must be...")
 * ngay cả khi trình duyệt/hệ điều hành của người dùng đặt ngôn ngữ tiếng Anh.
 */
function buildVietnameseValidityMessage(target) {
  const validity = target?.validity;
  if (!validity || validity.valid) return '';

  const tag = String(target.tagName || '').toUpperCase();
  const type = String(target.type || '').toLowerCase();

  if (validity.valueMissing) {
    if (tag === 'SELECT') return 'Vui lòng chọn một mục trong danh sách.';
    if (type === 'checkbox' || type === 'radio') return 'Vui lòng tích chọn mục bắt buộc này.';
    if (type === 'file') return 'Vui lòng chọn tệp đính kèm.';
    if (type === 'date' || type === 'month' || type === 'time') return 'Vui lòng chọn thời gian hợp lệ.';
    return 'Vui lòng điền thông tin vào trường bắt buộc này.';
  }
  if (validity.typeMismatch) {
    if (type === 'email') return 'Vui lòng nhập địa chỉ email hợp lệ (ví dụ: ten@truong.edu.vn).';
    if (type === 'url') return 'Vui lòng nhập đường dẫn hợp lệ (bắt đầu bằng http:// hoặc https://).';
    return 'Định dạng thông tin nhập vào chưa hợp lệ.';
  }
  if (validity.badInput) {
    return 'Vui lòng nhập giá trị số hợp lệ.';
  }
  if (validity.rangeUnderflow) {
    return `Giá trị phải lớn hơn hoặc bằng ${target.min}.`;
  }
  if (validity.rangeOverflow) {
    return `Giá trị không được vượt quá ${target.max}.`;
  }
  if (validity.tooShort) {
    return `Vui lòng nhập tối thiểu ${target.minLength} ký tự.`;
  }
  if (validity.tooLong) {
    return `Nội dung không được vượt quá ${target.maxLength} ký tự.`;
  }
  if (validity.stepMismatch) {
    return 'Giá trị nhập vào chưa đúng bước nhảy quy định.';
  }
  if (validity.patternMismatch) {
    return target.title || 'Định dạng thông tin chưa đúng quy định.';
  }
  return '';
}

export default function ModalInteractionGuard() {
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;

    const handleInvalidCapture = (event) => {
      const target = event?.target;
      if (!target || typeof target.setCustomValidity !== 'function') return;
      // Chỉ tự động dịch khi component chưa chủ động gán customError riêng
      if (target.validity?.customError && target.dataset?.hnAutoValidity !== '1') return;
      const viMsg = buildVietnameseValidityMessage(target);
      if (viMsg) {
        target.dataset.hnAutoValidity = '1';
        target.setCustomValidity(viMsg);
      }
    };

    const clearAutoValidityCapture = (event) => {
      const target = event?.target;
      if (!target || typeof target.setCustomValidity !== 'function') return;
      if (target.dataset?.hnAutoValidity === '1') {
        delete target.dataset.hnAutoValidity;
        target.setCustomValidity('');
      }
    };

    const handleEscapeKeyDown = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const openBackdrops = Array.from(document.body.querySelectorAll(MODAL_BACKDROP_SELECTOR)).filter(
        (el) => window.getComputedStyle(el).display !== 'none'
      );
      if (!openBackdrops.length) return;

      const sorted = openBackdrops
        .map((el, domIndex) => ({
          el,
          domIndex,
          zIndex: Number.parseInt(window.getComputedStyle(el).zIndex, 10) || 0
        }))
        .sort((a, b) => (a.zIndex !== b.zIndex ? a.zIndex - b.zIndex : a.domIndex - b.domIndex));
      const topBackdrop = sorted[sorted.length - 1].el;

      // Chờ 1 tick để các Modal đã tự gắn listener Escape riêng xử lý trước, tránh đóng kép
      window.setTimeout(() => {
        if (!document.body.contains(topBackdrop)) return;
        if (window.getComputedStyle(topBackdrop).display === 'none') return;

        const explicitCloseBtn = topBackdrop.querySelector(
          '[data-modal-close]:not(:disabled), .modal-close:not(:disabled), .sa-modal-close:not(:disabled), .account-modal-close:not(:disabled), .report-modal-close:not(:disabled), .nutrition-modal-close:not(:disabled), .hik-modal-close:not(:disabled), button[aria-label*="Đóng"]:not(:disabled), button[title*="Đóng"]:not(:disabled)'
        );
        if (explicitCloseBtn) {
          explicitCloseBtn.click();
          return;
        }

        const candidateButtons = Array.from(
          topBackdrop.querySelectorAll('button:not([type="submit"]):not(:disabled)')
        );
        const cancelBtn = candidateButtons.find((btn) => {
          const text = (btn.textContent || '').replace(/\s+/g, ' ').trim();
          return ['×', '✕', 'Đóng', 'Hủy', 'Hủy bỏ', 'Đóng cửa sổ', 'Thoát'].includes(text);
        });
        if (cancelBtn) {
          cancelBtn.click();
        }
      }, 0);
    };

    document.addEventListener('invalid', handleInvalidCapture, true);
    document.addEventListener('input', clearAutoValidityCapture, true);
    document.addEventListener('change', clearAutoValidityCapture, true);
    document.addEventListener('keydown', handleEscapeKeyDown);

    let isScrollLocked = false;
    let hadOpenModal = false;
    let savedBodyPaddingRight = '';

    const nodeTouchesModalBackdrop = (node) => {
      if (!(node instanceof Element)) return false;
      return node.matches(MODAL_BACKDROP_SELECTOR) || Boolean(node.querySelector(MODAL_BACKDROP_SELECTOR));
    };

    const syncModalIsolation = () => {
      const rootEl = document.getElementById('root');
      const candidateBackdrops = document.body.querySelectorAll(MODAL_BACKDROP_SELECTOR);
      const allBackdrops = candidateBackdrops.length
        ? Array.from(candidateBackdrops).filter((el) => window.getComputedStyle(el).display !== 'none')
        : [];

      if (allBackdrops.length > 0) {
        hadOpenModal = true;
        if (!isScrollLocked) {
          const scrollbarWidth = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
          savedBodyPaddingRight = document.body.style.paddingRight;
          if (scrollbarWidth > 0) {
            document.body.style.paddingRight = `${scrollbarWidth}px`;
          }
          isScrollLocked = true;
        }

        if (document.documentElement.style.overflow !== 'hidden') {
          document.documentElement.style.overflow = 'hidden';
        }
        if (document.body.style.overflow !== 'hidden') {
          document.body.style.overflow = 'hidden';
        }

        // Xác định Modal nằm trên cùng theo z-index và thứ tự DOM
        const sortedBackdrops =
          allBackdrops.length === 1
            ? [{ el: allBackdrops[0], domIndex: 0, zIndex: 0 }]
            : allBackdrops
                .map((el, domIndex) => ({
                  el,
                  domIndex,
                  zIndex: Number.parseInt(window.getComputedStyle(el).zIndex, 10) || 0
                }))
                .sort((a, b) => (a.zIndex !== b.zIndex ? a.zIndex - b.zIndex : a.domIndex - b.domIndex));

        const topBackdrop = sortedBackdrops[sortedBackdrops.length - 1].el;
        const isTopModalOutsideRoot = Boolean(rootEl && !rootEl.contains(topBackdrop));

        // Chỉ khóa pointer-events trên #root khi Modal nằm ngoài #root (qua createPortal) để không bao giờ gây đơ click
        if (isTopModalOutsideRoot) {
          if (document.documentElement.getAttribute('data-hn-modal-open') !== 'true') {
            document.documentElement.setAttribute('data-hn-modal-open', 'true');
          }
          if (!rootEl.inert) rootEl.inert = true;
          if (rootEl.getAttribute('aria-hidden') !== 'true') rootEl.setAttribute('aria-hidden', 'true');
        } else {
          document.documentElement.removeAttribute('data-hn-modal-open');
          if (rootEl) {
            if (rootEl.inert) rootEl.inert = false;
            rootEl.removeAttribute('aria-hidden');
          }
        }

        for (const item of sortedBackdrops) {
          if (item.el === topBackdrop) {
            if (item.el.inert) item.el.inert = false;
            item.el.removeAttribute('aria-hidden');
          } else {
            if (!item.el.inert) item.el.inert = true;
            item.el.setAttribute('aria-hidden', 'true');
          }
        }

        // Thu hồi focus nếu đang nằm ngoài Modal trên cùng (tránh nhấn Space/Enter kích hoạt nút nền)
        const activeEl = document.activeElement;
        if (activeEl && activeEl !== document.body && !topBackdrop.contains(activeEl)) {
          activeEl.blur?.();
        }
      } else if (hadOpenModal || isScrollLocked || document.documentElement.hasAttribute('data-hn-modal-open')) {
        hadOpenModal = false;
        document.documentElement.removeAttribute('data-hn-modal-open');
        document.documentElement.style.overflow = '';
        document.body.style.overflow = '';

        if (isScrollLocked) {
          document.body.style.paddingRight = savedBodyPaddingRight;
          isScrollLocked = false;
        }

        if (rootEl) {
          if (rootEl.inert) rootEl.inert = false;
          rootEl.removeAttribute('aria-hidden');
        }
      }
    };

    syncModalIsolation();

    let rafId = 0;
    const scheduleModalSync = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        syncModalIsolation();
      });
    };

    const observer = new MutationObserver((mutations) => {
      // Bỏ qua O(1) các biến động DOM thông thường (gõ chữ, nhảy đồng hồ, cập nhật bảng) nếu không đụng tới lớp phủ Modal
      if (!hadOpenModal && !isScrollLocked) {
        let hasModalMutation = false;
        for (let i = 0; i < mutations.length && !hasModalMutation; i += 1) {
          const m = mutations[i];
          for (let j = 0; j < m.addedNodes.length; j += 1) {
            if (nodeTouchesModalBackdrop(m.addedNodes[j])) {
              hasModalMutation = true;
              break;
            }
          }
        }
        if (!hasModalMutation) return;
      }
      scheduleModalSync();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    return () => {
      document.removeEventListener('invalid', handleInvalidCapture, true);
      document.removeEventListener('input', clearAutoValidityCapture, true);
      document.removeEventListener('change', clearAutoValidityCapture, true);
      document.removeEventListener('keydown', handleEscapeKeyDown);
      if (rafId) window.cancelAnimationFrame(rafId);
      observer.disconnect();
      document.documentElement.removeAttribute('data-hn-modal-open');
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
      if (isScrollLocked) {
        document.body.style.paddingRight = savedBodyPaddingRight;
      }
      const rootEl = document.getElementById('root');
      if (rootEl) {
        rootEl.inert = false;
        rootEl.removeAttribute('aria-hidden');
      }
    };
  }, []);

  return null;
}

