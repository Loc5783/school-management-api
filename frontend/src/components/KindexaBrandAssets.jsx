/**
 * Các thành phần hiển thị nhận diện thương hiệu Kindexa – Hệ thống Quản lý Mầm non dùng chung trên Web.
 */
import { KINDEXA_ASSETS } from '../constants/kindexaDesignTokens';

/**
 * Cụm Logo thương hiệu dùng trên thanh điều hướng bên trái (Sidebar) và màn hình quản trị trung tâm.
 * @param {object} props
 * @param {string} [props.title='Kindexa']
 * @param {string} [props.subtitle='Mầm Non · Nuôi dưỡng']
 * @param {number} [props.iconSize=42]
 */
export function KindexaBrandMark({
  title = 'Kindexa',
  subtitle = 'Mầm Non · Nuôi dưỡng',
  iconSize = 42,
}) {
  return (
    <>
      <span className="brand-mark hn-brand-sprout-mark" style={{ width: iconSize, height: iconSize }}>
        <img
          src={KINDEXA_ASSETS.logos.appIconRounded}
          alt="Biểu tượng Kindexa"
          width={iconSize}
          height={iconSize}
          loading="eager"
          decoding="async"
        />
      </span>
      <span className="hn-brand-wordmark">
        <strong>{title}</strong>
        <small>{subtitle}</small>
      </span>
    </>
  );
}

/**
 * Thẻ Trạng thái trống (Empty State) chuẩn hóa của Kindexa.
 * @param {object} props
 * @param {'empty'|'noResults'|'offline'|'reading'|'wave'|'success'} [props.variant='empty']
 * @param {string} props.title - Tiêu đề thông báo chính
 * @param {string} [props.description] - Dòng giải thích phụ
 * @param {import('react').ReactNode} [props.action] - Nút thao tác kèm theo (nếu có)
 * @param {number} [props.size=84] - Kích thước biểu tượng SVG
 */
export function KindexaEmptyState({
  variant = 'empty',
  title,
  description,
  action = null,
  size = 84,
}) {
  const src = KINDEXA_ASSETS.mascot2D[variant] || KINDEXA_ASSETS.mascot2D.empty;
  return (
    <div className="hn-empty-mascot-state" role="status">
      <div className="hn-empty-mascot-wrap">
        <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" aria-hidden="true" />
      </div>
      {title && <strong className="hn-empty-mascot-title">{title}</strong>}
      {description && <p className="hn-empty-mascot-desc">{description}</p>}
      {action && <div className="hn-empty-mascot-action">{action}</div>}
    </div>
  );
}

export const HoaNangBrandMark = KindexaBrandMark;
export const HoaNangEmptyState = KindexaEmptyState;

