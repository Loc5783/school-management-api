import Icon from '../Icon';

/**
 * @fileoverview Thành phần Trạng thái Trống chuẩn hóa (`EmptyStateCard`).
 * Hiển thị minh họa biểu tượng nhẹ nhàng, tiêu đề rõ nghĩa, gợi ý bước tiếp theo và nút hành động (CTA).
 *
 * @param {object} props
 * @param {string} [props.icon='clipboardCheck'] - Tên biểu tượng trong `Icon.jsx`
 * @param {string} props.title - Tiêu đề ngắn gọn mô tả trạng thái chưa có dữ liệu
 * @param {string} [props.description] - Giải thích thân thiện hoặc hướng dẫn thao tác tiếp theo
 * @param {React.ReactNode} [props.actions] - Nút CTA (Link hoặc button)
 * @returns {JSX.Element}
 */
export default function EmptyStateCard({
  icon = 'clipboardCheck',
  title,
  description = '',
  actions = null
}) {
  return (
    <div className="kx-empty-card" role="region" aria-label={title}>
      <span className="kx-empty-icon" aria-hidden="true">
        <Icon name={icon} size={22} />
      </span>
      <strong className="kx-empty-title">{title}</strong>
      {description && <p className="kx-empty-desc">{description}</p>}
      {actions && <div className="kx-empty-actions">{actions}</div>}
    </div>
  );
}
