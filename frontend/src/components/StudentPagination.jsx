export const STUDENTS_PER_PAGE = 10;

/**
 * Thanh điều khiển phân trang dùng chung (Học sinh, Nhân sự, Phiếu bàn giao tài khoản...).
 * Mặc định giữ `itemLabel = 'học sinh'` để tương thích ngược cho trang Học sinh, đồng thời hỗ trợ cả prop `label` cũ.
 */
export default function StudentPagination({
  total,
  page,
  onChange,
  itemLabel,
  label,
  pageSize = STUDENTS_PER_PAGE
}) {
  const resolvedLabel = itemLabel ?? label ?? 'học sinh';
  const safeSize = Math.max(1, Number(pageSize) || STUDENTS_PER_PAGE);
  const pages = Math.max(1, Math.ceil(total / safeSize));
  const current = Math.min(Math.max(1, page), pages);
  if (!total) return null;
  return (
    <nav className="student-page-controls" aria-label={`Phân trang ${resolvedLabel}`}>
      <span>
        {(current - 1) * safeSize + 1}–{Math.min(current * safeSize, total)} / {total} {resolvedLabel} · Trang {current}/
        {pages}
      </span>
      <div>
        <button
          type="button"
          className="button button-secondary"
          disabled={current <= 1}
          onClick={() => onChange(current - 1)}
        >
          Trước
        </button>
        <button
          type="button"
          className="button button-secondary"
          disabled={current >= pages}
          onClick={() => onChange(current + 1)}
        >
          Sau
        </button>
      </div>
    </nav>
  );
}
