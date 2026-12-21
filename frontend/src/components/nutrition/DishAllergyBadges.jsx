import Icon from '../Icon';
import { describeDishAllergyBadges } from '../../utils/allergenFormatter';

/**
 * Hiển thị bộ nhãn dị nguyên tường minh cho món ăn ([P0-4]):
 * - Thay thế hoàn toàn nhãn chung "Khay Dị ứng" bằng:
 *   + "Thay thế cho: ..." (màu xanh lá nhẹ, chỉ liệt kê nhóm dị nguyên món thực sự thay thế)
 *   + "Chứa: ..." (màu cảnh báo đỏ/cam rõ nét, liệt kê đầy đủ nhóm dị nguyên có trong món)
 *
 * @param {{
 *   dish: object,
 *   size?: 'compact' | 'regular',
 *   showContains?: boolean,
 *   showReplaces?: boolean
 * }} props
 */
export default function DishAllergyBadges({
  dish,
  size = 'regular',
  showContains = true,
  showReplaces = true
}) {
  const { replacesBadgeText, containsBadgeText } = describeDishAllergyBadges(dish);
  if ((!showReplaces || !replacesBadgeText) && (!showContains || !containsBadgeText)) {
    return null;
  }

  const isCompact = size === 'compact';
  const baseStyle = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: isCompact ? 4 : 5,
    fontSize: isCompact ? 10.5 : 13,
    fontWeight: 800,
    padding: isCompact ? '2px 7px' : '4px 10px',
    borderRadius: 999,
    lineHeight: 1.25
  };

  return (
    <>
      {showReplaces && replacesBadgeText && (
        <span
          style={{
            ...baseStyle,
            background: '#ECFDF5',
            color: '#14532D',
            border: '1px solid #86EFAC'
          }}
          title="Nhóm dị nguyên món này dùng để thay thế (vẫn cần đối chiếu mục Chứa dị nguyên của từng trẻ)"
        >
          {!isCompact && <Icon name="shieldCheck" size={14} />}
          <span>{replacesBadgeText}</span>
        </span>
      )}
      {showContains && containsBadgeText && (
        <span
          style={{
            ...baseStyle,
            background: '#FEF2F2',
            color: '#991B1B',
            border: '1px solid #FCA5A5'
          }}
          title="Cảnh báo nhóm chất gây dị ứng có trong món ăn này"
        >
          {!isCompact && <Icon name="alertTriangle" size={14} />}
          <span>{containsBadgeText}</span>
        </span>
      )}
    </>
  );
}
