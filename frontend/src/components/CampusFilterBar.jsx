import { Link } from 'react-router-dom';
import Icon from './Icon';
import { getStoredUser } from '../utils/storage';
import { isBranchLockedUser } from '../utils/roleWorkspaceConfig';

/**
 * Thanh lọc nhanh theo Phân hiệu / Cơ sở trực thuộc (`CampusFilterBar`).
 *
 * - Tài khoản Cơ sở chính (`campusScope = 'all'`): Chuyển đổi 1 chạm giữa "Tất cả cơ sở" và từng Phân hiệu.
 * - Tài khoản khóa theo Phân hiệu con (`isBranchLocked = true`): Chỉ hiển thị duy nhất nhãn Phân hiệu của mình,
 *   ẩn hoàn toàn "Tất cả cơ sở" và các phân hiệu khác để đảm bảo cách ly giao diện tuyệt đối.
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
  const storedUser = getStoredUser();
  const branchLocked = isBranchLockedUser(storedUser);
  const lockedCampusCode = String(
    storedUser?.campusContext?.campusCode || storedUser?.campusCode || storedUser?.employeeInfo?.campusCode || ''
  )
    .trim()
    .toUpperCase();
  const lockedCampusName = String(
    storedUser?.campusContext?.campusName || storedUser?.campus || storedUser?.employeeInfo?.campus || ''
  ).trim();

  const normalizedCampuses = Array.isArray(campuses)
    ? campuses
        .map((item) => {
          if (typeof item === 'string') {
            return { code: item, name: item, isActive: true };
          }
          return {
            code: item?.code || item?.name || 'CS-CHINH',
            name: String(item?.name || 'Cơ sở chính').trim(),
            isActive: item?.isActive !== false && !item?.platformLocked
          };
        })
        .filter((item) => item.name)
    : [];

  let uniqueNames = [...new Map(normalizedCampuses.map((c) => [c.name.toLowerCase(), c])).values()];

  if (branchLocked) {
    const matched = uniqueNames.filter(
      (c) =>
        (lockedCampusCode && String(c.code || '').toUpperCase() === lockedCampusCode) ||
        (lockedCampusName && c.name.toLowerCase() === lockedCampusName.toLowerCase())
    );
    uniqueNames = matched.length
      ? [matched[0]]
      : lockedCampusName
        ? [{ code: lockedCampusCode || 'PH', name: lockedCampusName, isActive: true }]
        : uniqueNames.slice(0, 1);
  }

  if (uniqueNames.length === 0) return null;

  if (!branchLocked && uniqueNames.length === 1 && !canManageCampuses) {
    return null;
  }

  if (branchLocked) {
    const only = uniqueNames[0];
    return (
      <div
        role="region"
        aria-label="Phạm vi phân hiệu đang làm việc"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: compact ? '6px 12px' : '8px 14px',
          marginBottom: compact ? 8 : 12,
          borderRadius: 11,
          background: '#F4FBE8',
          border: '1px solid #C8E6A5'
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 800, color: '#14532D' }}>
          <Icon name="mapPin" size={14} />
          <span>Phân hiệu: {only.name}</span>
          {only.code && only.code !== only.name && (
            <code style={{ fontSize: 11.5, padding: '1px 7px', borderRadius: 999, background: '#DCFCE7', color: '#166534' }}>
              {only.code}
            </code>
          )}
        </span>
        <span style={{ fontSize: 12, fontWeight: 700, color: '#166534' }}>
          Phạm vi riêng cơ sở
        </span>
      </div>
    );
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
        padding: compact ? '7px 12px' : '9px 14px',
        marginBottom: compact ? 8 : 12,
        borderRadius: 12,
        background: 'linear-gradient(135deg, #F6FDE9 0%, #FFFDF6 100%)',
        border: '1px solid #CFE8B4'
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 7 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 800, color: '#14532D', marginRight: 2 }}>
          <Icon name="building" size={15} />
          <span>Phân hiệu:</span>
        </span>
        {uniqueNames.length > 1 && (
          <button
            type="button"
            data-no-progress="true"
            onClick={() => onSelectCampus?.('all')}
            style={{
              padding: '5px 12px',
              borderRadius: 999,
              fontSize: 12.5,
              fontWeight: 700,
              cursor: 'pointer',
              border: selectedCampus === 'all' ? '1.5px solid #1B6B32' : '1px solid #CBD5E1',
              background: selectedCampus === 'all' ? '#237B3D' : '#FFFFFF',
              color: selectedCampus === 'all' ? '#FFFFFF' : '#1E293B'
            }}
          >
            Toàn trường{totalCount !== null ? ` (${totalCount})` : ''}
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
                padding: '5px 12px',
                borderRadius: 999,
                fontSize: 12.5,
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
            fontSize: 12.5,
            fontWeight: 800,
            color: '#14532D',
            textDecoration: 'none',
            padding: '4px 10px',
            borderRadius: 8,
            background: '#EBF8DA',
            border: '1px solid #BCE784'
          }}
        >
          <Icon name="settings" size={13} />
          <span>Phân hiệu →</span>
        </Link>
      )}
    </div>
  );
}
