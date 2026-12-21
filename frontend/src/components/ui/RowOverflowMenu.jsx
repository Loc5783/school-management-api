import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * @fileoverview [P2-1] Menu gom nhóm thao tác phụ ("⋯") trên dòng bảng dữ liệu.
 * Render qua `createPortal` ra `document.body` để không bị cắt khuất bởi khung `.table-wrap { overflow-x: auto }`.
 *
 * @param {{
 *   label?: string,
 *   items: Array<{ key: string, label: string, onClick: () => void, danger?: boolean, disabled?: boolean }>
 * }} props
 */
export default function RowOverflowMenu({ label = 'Thao tác khác', items = [] }) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, right: 16 });
  const triggerRef = useRef(null);
  const menuRef = useRef(null);

  const visibleItems = items.filter(Boolean);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (event) => {
      if (
        triggerRef.current?.contains(event.target) ||
        menuRef.current?.contains(event.target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleCloseOnScrollOrEsc = (event) => {
      if (event.type === 'keydown' && event.key !== 'Escape') return;
      setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('scroll', handleCloseOnScrollOrEsc, true);
    window.addEventListener('resize', handleCloseOnScrollOrEsc);
    window.addEventListener('keydown', handleCloseOnScrollOrEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('scroll', handleCloseOnScrollOrEsc, true);
      window.removeEventListener('resize', handleCloseOnScrollOrEsc);
      window.removeEventListener('keydown', handleCloseOnScrollOrEsc);
    };
  }, [open]);

  if (visibleItems.length === 0) return null;

  const toggleMenu = () => {
    if (!open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      setCoords({
        top: Math.min(window.innerHeight - 140, rect.bottom + 6),
        right: Math.max(12, window.innerWidth - rect.right)
      });
    }
    setOpen((prev) => !prev);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="button button-secondary kx-row-more-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={toggleMenu}
      >
        ⋯
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            className="kx-row-more-menu"
            style={{ top: coords.top, right: coords.right }}
          >
            {visibleItems.map((item) => (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                disabled={Boolean(item.disabled)}
                className={`kx-row-more-item ${item.danger ? 'is-danger' : ''}`}
                onClick={() => {
                  setOpen(false);
                  item.onClick?.();
                }}
              >
                {item.label}
              </button>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}
