/**
 * Các thành phần hiển thị nhận diện thương hiệu Hoa Nắng School – Mầm Non dùng chung trên Web.
 * Kết hợp hài hòa:
 *  - Biểu tượng Mầm Xanh 3D bóng mượt (`glass_app_icon_transparent_512.webp` / `app_icon_rounded_512.png`) cho Logo & Hero
 *  - Bộ Mascot Vector 2D sắc nét (`state_empty.svg`, `wave.svg`, `reading.svg`...) cho Trạng thái trống (Empty States)
 */
import { HOA_NANG_ASSETS } from '../constants/hoaNangDesignTokens';

/**
 * Cụm Logo thương hiệu dùng trên thanh điều hướng bên trái (Sidebar) và màn hình quản trị trung tâm.
 * @param {object} props
 * @param {string} [props.title='Hoa Nắng School']
 * @param {string} [props.subtitle='Mầm Non · Nuôi dưỡng']
 * @param {number} [props.iconSize=42]
 */
export function HoaNangBrandMark({
  title = 'Hoa Nắng School',
  subtitle = 'Mầm Non · Nuôi dưỡng',
  iconSize = 42,
}) {
  return (
    <>
      <span className="brand-mark hn-brand-sprout-mark" style={{ width: iconSize, height: iconSize }}>
        <img
          src={HOA_NANG_ASSETS.logos.appIconRounded}
          alt="Biểu tượng Mầm Xanh Hoa Nắng School"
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
 * Thẻ Trạng thái trống (Empty State) chuẩn hóa với Mascot 2D Vector của Hoa Nắng.
 * @param {object} props
 * @param {'empty'|'noResults'|'offline'|'reading'|'wave'|'success'} [props.variant='empty']
 * @param {string} props.title - Tiêu đề thông báo chính
 * @param {string} [props.description] - Dòng giải thích phụ
 * @param {import('react').ReactNode} [props.action] - Nút thao tác kèm theo (nếu có)
 * @param {number} [props.size=84] - Kích thước mascot SVG
 */
export function HoaNangEmptyState({
  variant = 'empty',
  title,
  description,
  action = null,
  size = 84,
}) {
  const src = HOA_NANG_ASSETS.mascot2D[variant] || HOA_NANG_ASSETS.mascot2D.empty;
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

