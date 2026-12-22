/**
 * @fileoverview Bảng Cảnh báo & Tách Tài khoản Trùng Liên Trường dành cho SuperAdmin (`CrossSchoolDuplicateBanner`).
 *
 * Mục đích nghiệp vụ (theo Điều 1.3 & 2 `AGENTS.md` — component độc lập <= 350 dòng):
 * - Tự động phát hiện các tài khoản hoặc nhân sự giữa các trường bị trùng `username`, `email` hoặc `SĐT nhân sự`.
 * - Hỗ trợ SuperAdmin bấm 1 chạm để tách tự động các `username` bị trùng (gắn hậu tố mã trường cho bản ghi tạo sau,
 *   giữ nguyên tài khoản gốc tạo trước) hoặc mở thẳng Modal quản lý tài khoản của trường để đổi tên TK / mật khẩu.
 */

import { useCallback, useEffect, useState } from 'react';
import Icon from '../Icon';
import { confirmAction } from '../../utils/confirmDialog';
import {
  getSuperAdminDuplicateAccounts,
  separateSuperAdminDuplicateAccounts
} from '../../api/multiSchool';

/**
 * Hiển thị thanh cảnh báo & công cụ tách tài khoản trùng liên trường trên màn hình SuperAdmin.
 *
 * @param {Object} props
 * @param {number} [props.refreshKey=0] - Khóa kích hoạt tải lại khi danh sách trường/tài khoản thay đổi
 * @param {Function} [props.onOpenSchoolAccounts] - Mở hộp thoại quản lý tài khoản của trường theo `schoolId`
 * @param {Function} [props.onSeparated] - Gọi lại sau khi tách thành công để làm mới Dashboard
 */
export default function CrossSchoolDuplicateBanner({
  refreshKey = 0,
  onOpenSchoolAccounts,
  onSeparated
}) {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [separating, setSeparating] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [feedback, setFeedback] = useState(null);

  const loadDuplicates = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getSuperAdminDuplicateAccounts();
      setReport(res.data?.data || null);
    } catch {
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDuplicates();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadDuplicates, refreshKey]);

  const handleAutoSeparateUsernames = async () => {
    if (separating || !report?.counts?.totalRenameProposals) return;
    const confirmed = await confirmAction(
      `Xác nhận tự động tách ${report.counts.totalRenameProposals} tài khoản đang bị trùng tên đăng nhập giữa các trường?\n\n• Tài khoản tạo sớm nhất của mỗi nhóm được giữ nguyên.\n• Các tài khoản tạo sau ở trường khác sẽ được gắn thêm hậu tố mã trường (VD: @dophuongthao_caodangnam), giữ nguyên mật khẩu hiện tại và ghi Nhật ký Kiểm toán.`
    );
    if (!confirmed) return;

    setSeparating(true);
    setFeedback(null);
    try {
      const res = await separateSuperAdminDuplicateAccounts({ dryRun: false });
      const payload = res.data?.data || null;
      setReport(payload);
      setFeedback({
        type: 'success',
        text: res.data?.message || `Đã tách thành công ${payload?.appliedCount || 0} tài khoản trùng tên đăng nhập.`
      });
      onSeparated?.();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Không thể tách tự động tài khoản trùng. Vui lòng thử lại.'
      });
    } finally {
      setSeparating(false);
    }
  };

  if (!report?.hasDuplicates && !feedback) {
    return null;
  }

  const counts = report?.counts || { usernames: 0, emails: 0, staffPhones: 0, totalRenameProposals: 0 };

  return (
    <section
      aria-label="Cảnh báo tài khoản trùng lặp giữa các trường"
      style={{
        margin: '0 24px 18px',
        padding: '16px 20px',
        borderRadius: 16,
        border: '1.5px solid #F59E0B',
        background: 'linear-gradient(180deg, #FFFBEB 0%, #FEF3C7 100%)',
        boxShadow: '0 6px 18px rgba(180, 83, 9, 0.08)'
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 380px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span
              style={{
                padding: '2px 9px',
                borderRadius: 999,
                background: '#D97706',
                color: '#fff',
                fontSize: 11.5,
                fontWeight: 800
              }}
            >
              KIỂM SOÁT ĐỊNH DANH LIÊN TRƯỜNG
            </span>
            <strong style={{ fontSize: 15, color: '#78350F' }}>
              {report?.hasDuplicates
                ? `Phát hiện thông tin tài khoản nhân sự đang trùng giữa các trường (${counts.usernames} nhóm tên TK · ${counts.emails} Email · ${counts.staffPhones} SĐT)`
                : 'Đã xử lý xong các tên đăng nhập bị trùng giữa các trường'}
            </strong>
          </div>
          <p style={{ margin: '5px 0 0', fontSize: 13, color: '#92400E', lineHeight: 1.5 }}>
            Để đăng nhập một bước không cần nhập Mã trường, mỗi tài khoản nhân sự phải có Tên đăng nhập, Email và Số điện thoại riêng biệt trên toàn hệ thống.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {counts.totalRenameProposals > 0 && (
            <button
              type="button"
              className="button button-primary"
              disabled={separating || loading}
              onClick={handleAutoSeparateUsernames}
            >
              <Icon name="check" size={15} />{' '}
              {separating ? 'Đang tách tài khoản...' : `Tách tự động ${counts.totalRenameProposals} tên TK trùng`}
            </button>
          )}
          <button
            type="button"
            className="button button-secondary"
            disabled={loading || separating}
            onClick={loadDuplicates}
          >
            <Icon name="refresh" size={14} /> Quét lại
          </button>
          {report?.hasDuplicates && (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? 'Thu gọn' : 'Xem chi tiết'}
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={feedback.type === 'error' ? 'form-error' : 'timekeeping-notice success'}
          style={{ marginTop: 12 }}
        >
          {feedback.text}
        </div>
      )}

      {expanded && report?.hasDuplicates && (
        <div style={{ marginTop: 14, display: 'grid', gap: 10 }}>
          {report.duplicateUsernames?.map((grp) => (
            <div
              key={`u-${grp.key}`}
              style={{
                padding: '10px 14px',
                borderRadius: 11,
                background: '#FFFDF8',
                border: '1px solid #FCD34D'
              }}
            >
              <strong style={{ fontSize: 13, color: '#92400E' }}>
                Trùng tên đăng nhập <code>@{grp.key}</code> ({grp.count} tài khoản):
              </strong>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                {grp.accounts.map((acc) => (
                  <span
                    key={acc.accountId}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '4px 10px',
                      borderRadius: 8,
                      background: acc.action === 'keep' ? '#ECFDF5' : '#FEF3C7',
                      border: `1px solid ${acc.action === 'keep' ? '#86EFAC' : '#F59E0B'}`,
                      fontSize: 12.5
                    }}
                  >
                    <b>[{acc.schoolCode}]</b> {acc.fullName} (<code>@{acc.username}</code>
                    {acc.action === 'rename' ? (
                      <> → gợi ý tách thành <code style={{ color: '#166534', fontWeight: 800 }}>@{acc.proposedUsername}</code></>
                    ) : (
                      ' · giữ nguyên'
                    )}
                    )
                    {acc.schoolId && onOpenSchoolAccounts && (
                      <button
                        type="button"
                        onClick={() => onOpenSchoolAccounts(acc.schoolId)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: '#1D4ED8',
                          fontWeight: 700,
                          textDecoration: 'underline',
                          cursor: 'pointer',
                          padding: 0
                        }}
                      >
                        Sửa TK
                      </button>
                    )}
                  </span>
                ))}
              </div>
            </div>
          ))}

          {report.duplicateEmails?.map((grp) => (
            <div
              key={`e-${grp.email}`}
              style={{ padding: '10px 14px', borderRadius: 11, background: '#FFFDF8', border: '1px solid #FDE68A' }}
            >
              <strong style={{ fontSize: 13, color: '#92400E' }}>
                Trùng Email <code>{grp.email}</code> ({grp.count} bản ghi):
              </strong>{' '}
              <span style={{ fontSize: 12.5, color: '#334155' }}>
                {grp.records.map((r, i) => (
                  <span key={`${r.recordId}-${i}`}>
                    {i > 0 ? ' · ' : ''}
                    <b>[{r.schoolCode}]</b> {r.fullName} ({r.username})
                    {r.schoolId && onOpenSchoolAccounts && (
                      <button
                        type="button"
                        onClick={() => onOpenSchoolAccounts(r.schoolId)}
                        style={{ marginLeft: 4, border: 'none', background: 'none', color: '#1D4ED8', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer', padding: 0 }}
                      >
                        Đổi
                      </button>
                    )}
                  </span>
                ))}
              </span>
            </div>
          ))}

          {report.duplicateStaffPhones?.map((grp) => (
            <div
              key={`p-${grp.phone}`}
              style={{ padding: '10px 14px', borderRadius: 11, background: '#FFFDF8', border: '1px solid #FDE68A' }}
            >
              <strong style={{ fontSize: 13, color: '#92400E' }}>
                Trùng SĐT nhân sự <code>{grp.phone}</code> ({grp.count} hồ sơ):
              </strong>{' '}
              <span style={{ fontSize: 12.5, color: '#334155' }}>
                {grp.records.map((r, i) => (
                  <span key={`${r.recordId}-${i}`}>
                    {i > 0 ? ' · ' : ''}
                    <b>[{r.schoolCode}]</b> {r.fullName} ({r.identifier})
                    {r.schoolId && onOpenSchoolAccounts && (
                      <button
                        type="button"
                        onClick={() => onOpenSchoolAccounts(r.schoolId)}
                        style={{ marginLeft: 4, border: 'none', background: 'none', color: '#1D4ED8', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer', padding: 0 }}
                      >
                        Đổi
                      </button>
                    )}
                  </span>
                ))}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
