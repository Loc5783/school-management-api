import { Link } from 'react-router-dom';
import Icon from './Icon';

/**
 * Thanh lọc nhanh theo Phân hiệu / Cơ sở trực thuộc (`CampusFilterBar`).
 *
 * Giúp các trường có từ 2 phân hiệu trở lên (hoặc đang quản lý nhiều cơ sở)
 * chuyển đổi góc nhìn Lớp học, Học sinh, Nhân sự, Điểm danh và Thực đơn Bếp chỉ với 1 chạm,
 * đồng thời cung cấp lối tắt nhanh sang trang Quản lý Phân hiệu cho Admin trường.
 */
export default function CampusFilterBar({
  campuses = [],
  selectedCampus = 'all',
  onSelectCampus,
  countsByCampus = null,
  totalCount = null,
  canManageCampuses = false,
  compact = false
}) {
  const normalizedCampuses = Array.isArray(campuses)
    ? campuses
        .map((item) => {
          if (typeof item === 'string') {
            return { code: item, name: item, isActive: true };
          }
          return {
            code: item?.code || item?.name || 'CS-CHINH',
            name: String(item?.name || 'Cơ sở chính').trim(),
            isActive: item?.isActive !== false
          };
        })
        .filter((item) => item.name)
    : [];

  const uniqueNames = [...new Map(normalizedCampuses.map((c) => [c.name.toLowerCase(), c])).values()];
  if (uniqueNames.length === 0) return null;

  // Nếu trường chỉ có 1 cơ sở và không phải Admin -> hiển thị tinh gọn không chiếm diện tích
  if (uniqueNames.length === 1 && !canManageCampuses) {
    return null;
  }

  return (
    <div
      role="region"
      aria-label="Lọc dữ liệu theo phân hiệu"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        padding: compact ? '8px 12px' : '10px 16px',
        marginBottom: compact ? 10 : 14,
        borderRadius: 12,
        background: 'linear-gradient(135deg, #F6FDE9 0%, #FFFDF6 100%)',
        border: '1px solid #CFE8B4'
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13.5, fontWeight: 800, color: '#14532D', marginRight: 2 }}>
          <Icon name="building" size={15} />
          <span>Phân hiệu:</span>
        </span>
        {uniqueNames.length > 1 && (
          <button
            type="button"
            data-no-progress="true"
            onClick={() => onSelectCampus?.('all')}
            style={{
              padding: '6px 13px',
              borderRadius: 999,
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
              border: selectedCampus === 'all' ? '1.5px solid #1B6B32' : '1px solid #CBD5E1',
              background: selectedCampus === 'all' ? '#237B3D' : '#FFFFFF',
              color: selectedCampus === 'all' ? '#FFFFFF' : '#1E293B'
            }}
          >
            Tất cả cơ sở{totalCount !== null ? ` (${totalCount})` : ''}
          </button>
        )}
        {uniqueNames.map((cp) => {
          const safeSelected = String(selectedCampus || 'all');
          const isSelected =
            uniqueNames.length === 1 ||
            (safeSelected !== 'all' && safeSelected.toLowerCase() === cp.name.toLowerCase());
          const countVal =
            countsByCampus && typeof countsByCampus.get === 'function'
              ? countsByCampus.get(cp.name.toLowerCase())
              : countsByCampus?.[cp.name];

          return (
            <button
              key={cp.code || cp.name}
              type="button"
              data-no-progress="true"
              onClick={() => {
                if (uniqueNames.length > 1) {
                  onSelectCampus?.(isSelected ? 'all' : cp.name);
                }
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '6px 13px',
                borderRadius: 999,
                fontSize: 13,
                fontWeight: 700,
                cursor: uniqueNames.length > 1 ? 'pointer' : 'default',
                border: isSelected ? '1.5px solid #1B6B32' : '1px solid #CBD5E1',
                background: isSelected ? (uniqueNames.length === 1 ? '#EBF8DA' : '#237B3D') : '#FFFFFF',
                color: isSelected ? (uniqueNames.length === 1 ? '#14532D' : '#FFFFFF') : '#1E293B',
                opacity: cp.isActive === false ? 0.68 : 1
              }}
            >
              <Icon name="mapPin" size={13} />
              <span>
                {cp.name}
                {countVal !== undefined ? ` (${countVal})` : ''}
                {cp.isActive === false ? ' · Tạm ngưng' : ''}
              </span>
            </button>
          );
        })}
      </div>

      {canManageCampuses && (
        <Link
          to="/campuses"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 13,
            fontWeight: 800,
            color: '#14532D',
            textDecoration: 'none',
            padding: '6px 12px',
            borderRadius: 9,
            background: '#EBF8DA',
            border: '1px solid #A8DB6A',
            whiteSpace: 'nowrap'
          }}
        >
          <Icon name="settings" size={14} />
          <span>Quản lý Phân hiệu ({uniqueNames.length})</span>
        </Link>
      )}
    </div>
  );
}

