import { useEffect } from 'react';

/**
 * Việt hóa hoàn toàn đơn vị tính nguyên liệu & món ăn bán trú mầm non.
 * Ví dụ: `piece` với Trứng gà -> `quả`, với Bánh -> `cái`; `l` -> `lít`; `box` -> `hộp`.
 */
export const formatUnitVi = (unit, itemName = '') => {
  const raw = String(unit || '').trim().toLowerCase();
  if (!raw) return 'đơn vị';
  if (raw === 'piece' || raw === 'pcs') {
    return /trứng|chanh|cam|quýt|táo|lê|chuối|cà chua|ổi|xoài|bưởi|dừa|bí/i.test(String(itemName || ''))
      ? 'quả'
      : 'cái';
  }
  const map = {
    kg: 'kg',
    g: 'g',
    l: 'lít',
    liter: 'lít',
    ml: 'ml',
    box: 'hộp',
    can: 'lon',
    pack: 'gói',
    bottle: 'chai',
    quả: 'quả',
    cái: 'cái',
    lít: 'lít',
    hộp: 'hộp',
    lon: 'lon',
    gói: 'gói',
    chai: 'chai'
  };
  return map[raw] || unit;
};

/**
 * Loại bỏ hậu tố thử nghiệm `(TN)` hoặc nhà cung cấp mẫu nếu còn sót trong dữ liệu hiển thị.
 */
export const cleanFoodLabel = (text = '') =>
  String(text || '')
    .replace(/\s*\((?:TN|Test|Thử nghiệm)\)\s*/gi, ' ')
    .replace(/^NCC Thử nghiệm$/i, 'Công ty Thực phẩm Sạch An Việt')
    .replace(/\s{2,}/g, ' ')
    .trim();

export const STOCK_TIER_META = {
  abundant: {
    label: 'Còn nhiều (Dồi dào)',
    shortLabel: 'Còn nhiều',
    cls: 'tier-abundant',
    barColor: '#059669'
  },
  adequate: {
    label: 'Đủ dùng ổn định',
    shortLabel: 'Đủ dùng',
    cls: 'tier-adequate',
    barColor: '#2563eb'
  },
  warning: {
    label: 'Sắp hết / Cận hạn',
    shortLabel: 'Sắp hết',
    cls: 'tier-warning',
    barColor: '#d97706'
  },
  critical: {
    label: 'Đã cạn / Quá hạn',
    shortLabel: 'Khẩn cấp',
    cls: 'tier-critical',
    barColor: '#dc2626'
  }
};

/**
 * Hook cô lập tương tác tuyệt đối bên trong Modal:
 * - Khóa cuộn html & body
 * - Đặt `inert = true` trên `#root` để không thể bấm, cuộn hoặc Tab ra ngoài nền trang / Sidebar
 * - Hỗ trợ phím `Esc` và bẫy tiêu điểm bàn phím `Tab / Shift+Tab` trong hộp thoại đang mở
 */
export function useModalIsolation(isOpen, onClose, disabledClose = false) {
  useEffect(() => {
    if (!isOpen) return undefined;

    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const appRoot = document.getElementById('root');
    const prevInert = appRoot ? appRoot.inert : false;
    const prevAriaHidden = appRoot ? appRoot.getAttribute('aria-hidden') : null;
    if (appRoot) {
      appRoot.inert = true;
      appRoot.setAttribute('aria-hidden', 'true');
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !disabledClose) {
        event.preventDefault();
        onClose?.();
        return;
      }

      if (event.key === 'Tab') {
        const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
        const activeDialog = dialogs.length ? dialogs[dialogs.length - 1] : null;
        if (!activeDialog) return;

        const focusables = activeDialog.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      if (appRoot) {
        appRoot.inert = prevInert;
        if (prevAriaHidden === null) appRoot.removeAttribute('aria-hidden');
        else appRoot.setAttribute('aria-hidden', prevAriaHidden);
      }
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, disabledClose]);
}

