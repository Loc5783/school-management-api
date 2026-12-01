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
export default function ModalInteractionGuard() {
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;

    let isScrollLocked = false;
    let savedBodyPaddingRight = '';

    const syncModalIsolation = () => {
      const rootEl = document.getElementById('root');
      const allBackdrops = Array.from(document.body.querySelectorAll(MODAL_BACKDROP_SELECTOR)).filter(
        (el) => window.getComputedStyle(el).display !== 'none'
      );

      if (allBackdrops.length > 0) {
        if (!isScrollLocked) {
          const scrollbarWidth = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
          savedBodyPaddingRight = document.body.style.paddingRight;
          if (scrollbarWidth > 0) {
            document.body.style.paddingRight = `${scrollbarWidth}px`;
          }
          isScrollLocked = true;
        }

        document.documentElement.setAttribute('data-hn-modal-open', 'true');
        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';

        // Xác định Modal nằm trên cùng theo z-index và thứ tự DOM
        const sortedBackdrops = allBackdrops
          .map((el, domIndex) => ({
            el,
            domIndex,
            zIndex: Number.parseInt(window.getComputedStyle(el).zIndex, 10) || 0
          }))
          .sort((a, b) => (a.zIndex !== b.zIndex ? a.zIndex - b.zIndex : a.domIndex - b.domIndex));

        const topBackdrop = sortedBackdrops[sortedBackdrops.length - 1].el;

        // Khóa toàn bộ tương tác chuột, cuộn và bàn phím trên #root (Sidebar + Header + Nội dung trang)
        if (rootEl && !rootEl.contains(topBackdrop)) {
          rootEl.inert = true;
          rootEl.setAttribute('aria-hidden', 'true');
        }

        for (const item of sortedBackdrops) {
          if (item.el === topBackdrop) {
            item.el.inert = false;
            item.el.removeAttribute('aria-hidden');
          } else {
            item.el.inert = true;
            item.el.setAttribute('aria-hidden', 'true');
          }
        }

        // Thu hồi focus nếu đang nằm ngoài Modal trên cùng (tránh nhấn Space/Enter kích hoạt nút nền)
        const activeEl = document.activeElement;
        if (activeEl && activeEl !== document.body && !topBackdrop.contains(activeEl)) {
          activeEl.blur?.();
        }
      } else {
        document.documentElement.removeAttribute('data-hn-modal-open');
        document.documentElement.style.overflow = '';
        document.body.style.overflow = '';

        if (isScrollLocked) {
          document.body.style.paddingRight = savedBodyPaddingRight;
          isScrollLocked = false;
        }

        if (rootEl) {
          rootEl.inert = false;
          rootEl.removeAttribute('aria-hidden');
        }
      }
    };

    syncModalIsolation();

    let resyncTimer = null;
    const observer = new MutationObserver(() => {
      syncModalIsolation();
      // Chạy thêm 1 nhịp kiểm chứng sau khi toàn bộ React passive useEffect cleanups đã chạy xong,
      // ngăn triệt để việc một component cũ ghi đè ngược overflow='hidden' hoặc #root.inert=true.
      if (resyncTimer) window.clearTimeout(resyncTimer);
      resyncTimer = window.setTimeout(syncModalIsolation, 0);
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    return () => {
      if (resyncTimer) window.clearTimeout(resyncTimer);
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

