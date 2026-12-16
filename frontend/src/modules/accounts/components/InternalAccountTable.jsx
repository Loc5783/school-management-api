/**
 * @fileoverview Bảng Danh sách Tài khoản Nhân sự 5 cột chống tràn ngang (`InternalAccountTable.jsx`).
 * Gom thông tin định danh, liên hệ, chức danh, tài khoản/trạng thái và cụm thao tác gọn trong 1 khung nhìn.
 */
import Icon from '../../../components/Icon';
import AccountStatusBadge from '../../../components/AccountStatusBadge';
import {
  getEffectivePosition,
  getWorkspaceSummaryForAccount,
  isBranchLockedUser
} from '../../../utils/roleWorkspaceConfig';
import '../styles/accountTable.css';

/**
 * Định dạng thời gian đăng nhập gần nhất ngắn gọn (`HH:mm dd/MM`).
 * @param {string|Date|null|undefined} lastLogin
 * @returns {string}
 */
function formatCompactLastLogin(lastLogin) {
  if (!lastLogin) return 'Chưa ĐN';
  const parsed = new Date(lastLogin);
  if (Number.isNaN(parsed.getTime())) return 'Chưa ĐN';
  return parsed.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit'
  });
}

/**
 * Kiểm tra tài khoản mục tiêu có được bảo vệ (không cho phép người đang đăng nhập tự khóa/sửa vượt cấp).
 * @param {object} account
 * @param {object} guardCtx
 * @returns {boolean}
 */
function checkIsTargetProtected(account, guardCtx) {
  const { currentUserId, isHqAdmin, isBranchLocked, currentRole } = guardCtx;
  const isTargetBranchAdmin = account.role === 'admin' && isBranchLockedUser(account);

  return (
    String(account._id) === String(currentUserId) ||
    (account.role === 'admin' && !(isHqAdmin && isTargetBranchAdmin)) ||
    (isBranchLocked && account.role === 'principal' && getEffectivePosition(account) === 'principal') ||
    (currentRole === 'principal' && account.role === 'principal') ||
    (currentRole === 'hr' &&
      account.role === 'principal' &&
      getEffectivePosition(account) !== 'vice_principal')
  );
}

/**
 * Bảng hiển thị danh sách tài khoản nhân sự nội bộ gọn trong 5 cột.
 * @param {object} props
 * @returns {JSX.Element}
 */
export default function InternalAccountTable({
  accounts,
  highlightedAccountId,
  copiedUsernameId,
  currentUserId,
  currentRole,
  isHqAdmin,
  isBranchLocked,
  saving,
  accessSubmitting,
  onCopyUsername,
  onOpenEdit,
  onOpenAccessModal
}) {
  const guardCtx = { currentUserId, isHqAdmin, isBranchLocked, currentRole };

  return (
    <div className="table-wrap kx-acc-table-wrap">
      <table className="data-table account-table kx-acc-table">
        <colgroup>
          <col className="col-person" />
          <col className="col-contact" />
          <col className="col-role" />
          <col className="col-login" />
          <col className="col-actions" />
        </colgroup>
        <thead>
          <tr>
            <th>Nhân sự &amp; Đơn vị</th>
            <th>Liên hệ</th>
            <th>Chức danh &amp; Quyền</th>
            <th>Tài khoản &amp; Trạng thái</th>
            <th className="th-actions">Thao tác</th>
          </tr>
        </thead>
        <tbody>
          {accounts.length ? (
            accounts.map((account) => {
              const fullName = account.profile?.fullName || account.username || 'Nhân sự';
              const avatarLetter = String(fullName).trim().charAt(0).toUpperCase();
              const wsSummary = getWorkspaceSummaryForAccount(account);
              const phone = account.profile?.phone || '';
              const email = account.profile?.email || '';
              const isProtected = checkIsTargetProtected(account, guardCtx);
              const isDisabled = saving || accessSubmitting || isProtected;

              return (
                <tr
                  key={account._id}
                  className={account._id === highlightedAccountId ? 'account-row-new' : ''}
                >
                  <td>
                    <div className="kx-acc-person">
                      {account.faceDataUrl ? (
                        <img src={account.faceDataUrl} alt={fullName} className="acc-face-thumb" />
                      ) : (
                        <span className={`acc-avatar-fallback tone-${wsSummary.tone}`}>
                          {avatarLetter}
                        </span>
                      )}
                      <div className="kx-acc-person-body">
                        <div className="kx-acc-name-row">
                          <strong>{fullName}</strong>
                          {account._id === highlightedAccountId && (
                            <span className="account-new-pill">Vừa cấp</span>
                          )}
                        </div>
                        <div className="kx-acc-meta-tags">
                          {account.role === 'admin' ? (
                            <span
                              className="kx-acc-admin-ops-pill"
                              title="Tài khoản quản trị vận hành trường — Không tham gia chấm công và bảng lương"
                            >
                              Admin vận hành · Không chấm công
                            </span>
                          ) : account.employeeId ? (
                            <span className="acc-emp-code">Mã NV: {account.employeeId}</span>
                          ) : (
                            <span className="account-unlinked">Chưa gắn mã</span>
                          )}
                          {account.campus && <span>· {account.campus}</span>}
                        </div>
                        {account.role !== 'admin' && account.departmentName && (
                          <span className="kx-acc-dept-line" title={account.departmentName}>
                            {account.departmentName}
                          </span>
                        )}
                      </div>
                    </div>
                  </td>

                  <td>
                    <div className="kx-acc-contact">
                      {phone ? (
                        <span className="kx-acc-phone">{phone}</span>
                      ) : (
                        <span className="acc-contact-missing">Chưa có SĐT</span>
                      )}
                      {email ? (
                        <span className="kx-acc-email" title={email}>
                          {email}
                        </span>
                      ) : (
                        <span className="acc-contact-missing">Chưa có Email</span>
                      )}
                    </div>
                  </td>

                  <td>
                    <div className="kx-acc-role-cell">
                      <span className={`acc-position-pill tone-${wsSummary.tone}`}>
                        {wsSummary.badgeLabel}
                      </span>
                      <span className="kx-acc-scope-desc" title={wsSummary.workspaceLabel}>
                        {wsSummary.workspaceLabel}
                      </span>
                    </div>
                  </td>

                  <td>
                    <div className="kx-acc-login-stack">
                      <button
                        type="button"
                        className="acc-username-btn"
                        title={`Sao chép @${account.username}`}
                        onClick={() => onCopyUsername(account.username, account._id)}
                      >
                        <span className="kx-acc-username-text">@{account.username}</span>
                        <Icon name={copiedUsernameId === account._id ? 'check' : 'copy'} size={12} />
                      </button>
                      <div className="kx-acc-status-meta">
                        <AccountStatusBadge
                          status={account.status}
                          info={account.accessStatusInfo}
                          compact
                        />
                        <span className="kx-acc-last-login" title="Lần đăng nhập gần nhất">
                          · {formatCompactLastLogin(account.lastLogin)}
                        </span>
                      </div>
                    </div>
                  </td>

                  <td className="td-actions">
                    <div className="kx-acc-actions">
                      <button
                        type="button"
                        className="button button-secondary"
                        title="Sửa thông tin hoặc bổ nhiệm vai trò"
                        onClick={(e) => onOpenEdit(account, e)}
                        disabled={isDisabled}
                      >
                        Sửa
                      </button>
                      {account.status === 'active' && (
                        <>
                          <button
                            type="button"
                            className="button button-amber"
                            onClick={() => onOpenAccessModal(account, 'suspend')}
                            disabled={isDisabled}
                          >
                            Tạm ngưng
                          </button>
                          <button
                            type="button"
                            className="button button-danger"
                            onClick={() => onOpenAccessModal(account, 'revoke')}
                            disabled={isDisabled}
                          >
                            Thu hồi
                          </button>
                        </>
                      )}
                      {account.status === 'suspended' && (
                        <>
                          <button
                            type="button"
                            className="button button-primary"
                            onClick={() => onOpenAccessModal(account, 'resume')}
                            disabled={isDisabled}
                          >
                            Mở lại
                          </button>
                          <button
                            type="button"
                            className="button button-danger"
                            onClick={() => onOpenAccessModal(account, 'revoke')}
                            disabled={isDisabled}
                          >
                            Thu hồi
                          </button>
                        </>
                      )}
                      {account.status === 'inactive' && (
                        <button
                          type="button"
                          className="button button-primary"
                          onClick={() => onOpenAccessModal(account, 'restore')}
                          disabled={isDisabled}
                        >
                          Khôi phục
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })
          ) : (
            <tr>
              <td colSpan="5" className="history-empty" style={{ textAlign: 'center', padding: '32px 16px' }}>
                Không tìm thấy tài khoản nhân sự nào khớp với bộ lọc hiện tại.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
