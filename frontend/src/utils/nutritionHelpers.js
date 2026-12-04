import { useEffect, useRef } from 'react';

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

export const ALLERGEN_LABELS_VI = {
  gluten: 'Gluten / Lúa mì',
  wheat: 'Lúa mì',
  crustacean: 'Tôm, cua',
  shrimp: 'Tôm',
  seafood: 'Hải sản',
  fish: 'Cá',
  egg: 'Trứng',
  milk: 'Sữa bò',
  dairy: 'Sữa & chế phẩm sữa',
  peanut: 'Đậu phộng (Lạc)',
  soy: 'Đậu nành',
  sesame: 'Mè (Vừng)',
  tree_nut: 'Hạt cây (Óc chó, hạnh nhân)',
  mollusc: 'Nhuyễn thể (Ngao, sò)'
};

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
    barColor: '#237B3D'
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

let activeModalLockCount = 0;
let savedBodyOverflow = '';
const activeModalStack = [];

/**
 * Hook cô lập tương tác bên trong Modal:
 * - Khóa cuộn `document.body` theo bộ đếm tham chiếu an toàn (hỗ trợ cả modal lồng nhau, VD mở nút `(i)` trên trình lập thực đơn)
 * - Quản lý ngăn xếp `activeModalStack` để phím `Esc` chỉ đóng đúng hộp thoại đang nằm trên cùng (không đóng nhầm hộp thoại cha phía dưới)
 * - Bẫy tiêu điểm bàn phím `Tab / Shift+Tab` trong hộp thoại đang mở trên cùng
 */
export function useModalIsolation(isOpen, onClose, disabledClose = false) {
  const onCloseRef = useRef(onClose);
  const disabledCloseRef = useRef(disabledClose);

  useEffect(() => {
    onCloseRef.current = onClose;
    disabledCloseRef.current = disabledClose;
  }, [onClose, disabledClose]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const modalToken = Symbol('modal-layer');
    activeModalStack.push(modalToken);

    if (activeModalLockCount === 0 && typeof document !== 'undefined') {
      savedBodyOverflow = document.body.style.overflow || '';
      document.body.style.overflow = 'hidden';
    }
    activeModalLockCount += 1;

    const handleKeyDown = (event) => {
      // Chỉ lớp modal mở sau cùng (trên đỉnh ngăn xếp) mới xử lý phím Escape & Tab
      const isTopmostModal = activeModalStack[activeModalStack.length - 1] === modalToken;
      if (!isTopmostModal) return;

      if (event.key === 'Escape' && !disabledCloseRef.current) {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCloseRef.current?.();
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
      window.removeEventListener('keydown', handleKeyDown);
      const idx = activeModalStack.lastIndexOf(modalToken);
      if (idx !== -1) activeModalStack.splice(idx, 1);
      activeModalLockCount = Math.max(0, activeModalLockCount - 1);
      if (activeModalLockCount === 0 && typeof document !== 'undefined') {
        document.body.style.overflow = savedBodyOverflow;
      }
    };
  }, [isOpen]);
}

