import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { getInternalAccountImpact } from '../api/systemUsers';

const MIN_REASON_LEN = 5;
const MAX_REASON_LEN = 300;

/**
 * Modal xác nhận Tạm ngưng / Mở lại / Thu hồi (Khóa) / Khôi phục tài khoản nội bộ.
 * - Khi Thu hồi (`revoke`): tải trước các dữ liệu đang gắn với tài khoản (lớp chủ nhiệm, lớp phụ,
 *   ca trực tương lai, máy chấm công) để người quản trị thấy rõ tác động trước khi bấm xác nhận.
 * - Bắt buộc nhập lý do (>= 5 ký tự) khi Tạm ngưng hoặc Thu hồi để lưu AuditLog.
 *
 * @param {object} props
 * @param {{ account: object, mode: 'suspend' | 'resume' | 'revoke' | 'restore' } | null} props.request
 * @param {boolean} props.submitting
 * @param {() => void} props.onClose
 * @param {(reason: string) => void} props.onConfirm
 */
export default function AccountAccessModal({ request, submitting = false, onClose, onConfirm }) {
  const [reason, setReason] = useState('');
  const [impactState, setImpactState] = useState({ key: '', loading: false, data: null });
  const [error, setError] = useState('');

  const mode = request?.mode || '';
  const account = request?.account || null;
  const needsReason = mode === 'suspend' || mode === 'revoke';
  const reqKey = request && account?._id ? `${account._id}:${mode}` : '';

  useEffect(() => {
    if (!reqKey || mode !== 'revoke') return undefined;
    let cancelled = false;
    getInternalAccountImpact(account._id)
      .then((res) => {
        if (!cancelled) setImpactState({ key: reqKey, loading: false, data: res.data?.data || null });
      })
      .catch(() => {
        if (!cancelled) setImpactState({ key: reqKey, loading: false, data: null });
      });
    return () => {
      cancelled = true;
    };
  }, [reqKey, account?._id, mode]);

  const impact = impactState.key === reqKey ? impactState.data : null;
  const loadingImpact = mode === 'revoke' && impactState.key !== reqKey;

  if (!request || !account) return null;

  const metaByMode = {
    suspend: {
      title: 'Tạm ngưng tài khoản',
      kicker: 'KHÓA TẠM THỜI QUYỀN ĐĂNG NHẬP',
      tone: 'warning',
      confirmLabel: 'Xác nhận Tạm ngưng',
      btnClass: 'button button-primary',
      desc: 'Nhân sự sẽ bị đăng xuất ngay và không đăng nhập được cho tới khi mở lại. Phân công lớp, ca trực và máy chấm công vẫn được giữ nguyên.'
    },
    resume: {
      title: 'Mở lại tài khoản',
      kicker: 'KÍCH HOẠT LẠI QUYỀN ĐĂNG NHẬP',
      tone: 'info',
      confirmLabel: 'Xác nhận Mở lại',
      btnClass: 'button button-primary',
      desc: 'Tài khoản sẽ hoạt động trở lại bình thường với đầy đủ phân công lớp và ca trực trước đó.'
    },
    revoke: {
      title: 'Thu hồi (Khóa) tài khoản',
      kicker: 'CẢNH BÁO THU HỒI QUYỀN TRUY CẬP',
      tone: 'danger',
      confirmLabel: 'Xác nhận Thu hồi & Khóa',
      btnClass: 'button button-danger',
      desc: 'Tài khoản sẽ bị khóa đăng nhập, tự động gỡ khỏi lớp đang phụ trách, hủy ca trực tương lai và tắt đồng bộ máy chấm công. Hồ sơ nhân sự & lịch sử công/lương vẫn được giữ nguyên.'
    },
    restore: {
      title: 'Khôi phục tài khoản đã thu hồi',
      kicker: 'MỞ KHÓA TÀI KHOẢN',
      tone: 'info',
      confirmLabel: 'Xác nhận Khôi phục',
      btnClass: 'button button-primary',
      desc: 'Tài khoản sẽ đăng nhập lại được. Lưu ý: các phân công lớp đã gỡ lúc thu hồi sẽ không tự gắn lại, cần phân công lại nếu cần.'
    }
  }[mode];

  const handleSubmit = (e) => {
    e.preventDefault();
    if (submitting) return;
    const clean = reason.trim();
    if (needsReason && (clean.length < MIN_REASON_LEN || clean.length > MAX_REASON_LEN)) {
      setError(`Vui lòng nhập lý do (${MIN_REASON_LEN}–${MAX_REASON_LEN} ký tự).`);
      return;
    }
    onConfirm(clean);
  };

  return createPortal(
    <div className="account-modal-backdrop" role="dialog" aria-modal="true" aria-label={metaByMode.title}>
      <form className="account-modal-card student-form" style={{ width: 'min(560px, 95vw)' }} onSubmit={handleSubmit} noValidate>
        <div className="account-modal-header">
          <div>
            <p className="card-kicker">{metaByMode.kicker}</p>
            <h2>{metaByMode.title}</h2>
          </div>
          <button type="button" className="button button-secondary modal-close-btn" disabled={submitting} onClick={onClose} aria-label="Đóng">
            <Icon name="close" size={18} />
          </button>
        </div>

        <div style={{ padding: '12px 14px', borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0', marginBottom: 14 }}>
          <strong style={{ fontSize: 15, color: '#0f172a' }}>{account.profile?.fullName || account.username}</strong>
          <div style={{ fontSize: 13.5, color: '#475569', marginTop: 2 }}>
            Tài khoản: <code>@{account.username}</code>
            {account.employeeId ? ` · Mã NV: ${account.employeeId}` : ''}
          </div>
        </div>

        <p style={{ margin: '0 0 14px', fontSize: 14, color: '#334155', lineHeight: 1.55 }}>{metaByMode.desc}</p>

        {mode === 'revoke' && (
          <div style={{ marginBottom: 14, padding: '12px 14px', borderRadius: 12, border: '1px solid #fecaca', background: '#fff5f5', fontSize: 13.5, color: '#7f1d1d' }}>
            <strong style={{ display: 'block', marginBottom: 6 }}>Dữ liệu liên quan sẽ bị ảnh hưởng:</strong>
            {loadingImpact ? (
              <span>Đang kiểm tra dữ liệu liên quan...</span>
            ) : impact ? (
              <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
                <li>Lớp chủ nhiệm sẽ gỡ: <strong>{impact.homeroomClasses?.length ? impact.homeroomClasses.join(', ') : 'Không có'}</strong></li>
                <li>Lớp phụ / hỗ trợ sẽ gỡ: <strong>{impact.supportClasses?.length ? impact.supportClasses.join(', ') : 'Không có'}</strong></li>
                <li>Ca trực tương lai sẽ hủy: <strong>{impact.futureShiftCount || 0} ca</strong></li>
                <li>Ánh xạ máy chấm công sẽ tắt: <strong>{impact.activeDeviceMappingCount || 0} thiết bị</strong></li>
              </ul>
            ) : (
              <span>Hệ thống sẽ tự động gỡ phân công lớp, ca trực tương lai và thiết bị chấm công (nếu có).</span>
            )}
          </div>
        )}

        {needsReason && (
          <label style={{ display: 'block', marginBottom: 12 }}>
            Lý do {mode === 'revoke' ? 'thu hồi' : 'tạm ngưng'} *
            <input
              autoFocus
              required
              maxLength={MAX_REASON_LEN}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError('');
              }}
              placeholder={mode === 'revoke' ? 'VD: Nhân sự nghỉ việc / chuyển công tác' : 'VD: Tạm nghỉ phép dài hạn, chờ xác minh'}
            />
          </label>
        )}

        {error && <div className="form-error" role="alert">{error}</div>}

        <div className="account-modal-actions">
          <button type="button" className="button button-secondary" disabled={submitting} onClick={onClose}>
            Hủy
          </button>
          <button type="submit" className={metaByMode.btnClass} disabled={submitting}>
            {submitting ? 'Đang xử lý...' : metaByMode.confirmLabel}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
