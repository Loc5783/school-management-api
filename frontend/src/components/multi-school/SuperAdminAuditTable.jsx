import {
  ACTOR_ROLE_LABELS,
  DESTRUCTIVE_PLATFORM_ACTIONS,
  formatAuditDateTime,
  PLATFORM_ACTION_LABELS,
  SCHOOL_ACTION_LABELS
} from './superAdminAuditConstants';

const formatActorHandle = (rawActor) => {
  const s = String(rawActor || '').trim();
  if (!s) return '@system';
  if (s.includes('@')) return s.replace(/^@+(?=[^@\s]+\s+@)/, '');
  return `@${s.replace(/^@+/, '')}`;
};

/**
 * Bảng hiển thị danh sách bản ghi Nhật ký SuperAdmin (cấp nền tảng có Địa chỉ IP & cấp trường học).
 */
export default function SuperAdminAuditTable({ logType, logs = [] }) {
  return (
    <div className="table-wrap">
      <table className="data-table sa-clean-table">
        <thead>
          <tr>
            <th>Thời gian (GMT+7)</th>
            {logType !== 'platform' && <th>Trường học</th>}
            <th>Người thực hiện</th>
            {logType === 'platform' && <th>Địa chỉ IP</th>}
            <th>Sự kiện / Hành động</th>
            <th>Chi tiết ghi nhận</th>
          </tr>
        </thead>
        <tbody>
          {logs.length === 0 ? (
            <tr>
              <td colSpan={5} style={{ textAlign: 'center', color: '#64748b', padding: '30px 0' }}>
                Chưa có bản ghi nhật ký nào khớp điều kiện lọc hiện tại.
              </td>
            </tr>
          ) : logType === 'platform' ? (
            logs.map((log) => {
              const resolvedIp = log.ipAddress || log.details?.ipAddress || '';
              const isDestructive = DESTRUCTIVE_PLATFORM_ACTIONS.has(log.action);
              return (
                <tr key={log._id}>
                  <td style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                    {formatAuditDateTime(log.occurredAt || log.createdAt)}
                  </td>
                  <td>
                    <strong>{formatActorHandle(log.actorUsername)}</strong>
                    {log.actorFullName && log.actorFullName !== log.actorUsername && (
                      <small style={{ display: 'block', color: '#475569' }}>{log.actorFullName}</small>
                    )}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {resolvedIp ? (
                      <code
                        title={log.userAgent ? `Thiết bị / Trình duyệt: ${log.userAgent}` : 'Địa chỉ IP thực hiện thao tác'}
                        style={{ padding: '3px 8px', borderRadius: 6, background: '#F1F5F9', color: '#0F172A', fontSize: 12, fontWeight: 700 }}
                      >
                        {resolvedIp}
                      </code>
                    ) : (
                      <span style={{ color: '#94a3b8', fontSize: 12 }}>Nội bộ / Cũ</span>
                    )}
                  </td>
                  <td>
                    <span className={`student-status ${isDestructive ? 'withdrawn' : 'enrolled'}`}>
                      {PLATFORM_ACTION_LABELS[log.action] || SCHOOL_ACTION_LABELS[log.action] || log.action}
                    </span>
                  </td>
                  <td style={{ fontSize: 12.5, color: '#334155' }}>
                    <div>
                      {[
                        log.details?.code ? `Mã trường: ${log.details.code}` : '',
                        log.details?.name ? log.details.name : '',
                        typeof log.details?.totalDeletedRecords === 'number'
                          ? `Đã xóa: ${log.details.totalDeletedRecords.toLocaleString('vi-VN')} bản ghi`
                          : '',
                        Array.isArray(log.details?.preservedAdmins) && log.details.preservedAdmins.length > 0
                          ? `Giữ lại Admin: @${log.details.preservedAdmins.join(', @')}`
                          : '',
                        log.details?.adminUsername
                          ? `${log.details?.createdRole ? ACTOR_ROLE_LABELS[log.details.createdRole] || 'Tài khoản' : 'Admin trường'}: @${String(log.details.adminUsername).replace(/^@+/, '')}`
                          : '',
                        log.details?.asSchoolAdmin ? `Phiên hỗ trợ: @${log.details.asSchoolAdmin}` : '',
                        log.details?.reason || log.details?.supportReason
                          ? `Lý do: ${log.details.reason || log.details.supportReason}`
                          : ''
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                    {Array.isArray(log.details?.changes) && log.details.changes.length > 0 && (
                      <div style={{ marginTop: 4, fontSize: 12, color: '#1B6B32', fontWeight: 600 }}>
                        {log.details.changes
                          .map((c) => `${c.label || c.field}: ${c.before ?? '—'} → ${c.after ?? '—'}`)
                          .join(' · ')}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })
          ) : (
            logs.map((log) => (
              <tr key={log._id}>
                <td style={{ whiteSpace: 'nowrap' }}>{formatAuditDateTime(log.occurredAt || log.createdAt)}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <strong style={{ color: '#1B6B32' }}>{log.schoolCode}</strong>
                  {log.schoolName && <small>{log.schoolName}</small>}
                </td>
                <td>
                  <strong>{log.logType === 'webhook' ? log.actorUsername : formatActorHandle(log.actorUsername)}</strong>
                  {log.actorRole && <small>{ACTOR_ROLE_LABELS[log.actorRole] || log.actorRole}</small>}
                </td>
                <td>
                  <span
                    className={`student-status ${
                      log.action === 'FAILED'
                        ? 'withdrawn'
                        : log.action === 'RECEIVED_RAW'
                          ? 'temporarily_absent'
                          : 'enrolled'
                    }`}
                  >
                    {SCHOOL_ACTION_LABELS[log.action] || PLATFORM_ACTION_LABELS[log.action] || log.action}
                  </span>
                </td>
                <td style={{ fontSize: 12.5, color: '#334155' }}>
                  {log.personCode && (
                    <div>
                      Mã quẹt: <strong>{log.personCode}</strong>
                      {log.personName ? ` (${log.personName})` : ''}
                      {log.verifyMode ? ` · ${log.verifyMode}` : ''}
                    </div>
                  )}
                  <div>{log.summary}</div>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
