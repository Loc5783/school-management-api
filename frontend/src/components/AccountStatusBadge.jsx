import Icon from './Icon';

/**
 * Nhãn trạng thái tài khoản dùng chung (Quản lý tài khoản, Hồ sơ nhân sự, ...).
 * NOTE: Màu sắc và chữ phải nhất quán toàn hệ thống để người dùng nhận ra ngay tài khoản đã bị thu hồi.
 */
const ACCOUNT_STATUS_META = Object.freeze({
  active: { label: 'Đang hoạt động', color: '#166534', bg: '#dcfce7', border: '#86efac', icon: 'checkCircle' },
  suspended: { label: 'Tạm ngưng', color: '#92400e', bg: '#fef3c7', border: '#fcd34d', icon: 'clock' },
  inactive: { label: 'Đã thu hồi', color: '#991b1b', bg: '#fee2e2', border: '#fca5a5', icon: 'lock' },
  locked: { label: 'Bị khóa', color: '#991b1b', bg: '#fee2e2', border: '#fca5a5', icon: 'lock' }
});

const formatShortDateTime = (value) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/**
 * @param {object} props
 * @param {string} props.status - active | suspended | inactive | locked
 * @param {object|null} [props.info] - `accessStatusInfo` (lý do, thời điểm, người thao tác).
 * @param {boolean} [props.compact] - Chỉ hiện nhãn, không hiện dòng lý do.
 */
export default function AccountStatusBadge({ status, info = null, compact = false }) {
  const meta = ACCOUNT_STATUS_META[status] || ACCOUNT_STATUS_META.active;
  const showDetail = !compact && status !== 'active' && info && (info.reason || info.changedAt);
  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', gap: 3, alignItems: 'flex-start' }}>
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          padding: '3px 10px',
          borderRadius: 999,
          border: `1px solid ${meta.border}`,
          background: meta.bg,
          color: meta.color,
          fontSize: 13,
          fontWeight: 800,
          whiteSpace: 'nowrap'
        }}
      >
        <Icon name={meta.icon} size={13} />
        {meta.label}
      </span>
      {showDetail && (
        <small style={{ fontSize: 12, color: '#475569', lineHeight: 1.4, maxWidth: 220 }}>
          {formatShortDateTime(info.changedAt)}
          {info.changedByName ? ` · ${info.changedByName}` : ''}
          {info.reason ? <span style={{ display: 'block', color: meta.color, fontWeight: 600 }}>Lý do: {info.reason}</span> : null}
        </small>
      )}
    </span>
  );
}

