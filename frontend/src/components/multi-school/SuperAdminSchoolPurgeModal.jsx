import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../Icon';
import {
  executeSuperAdminSchoolPurge,
  previewSuperAdminSchoolPurge
} from '../../api/multiSchool';
import PurgeImpactWarningSection from './PurgeImpactWarningSection';
import { PURGE_MODE_OPTIONS } from './superAdminAuditConstants';

/**
 * Hộp thoại Cảnh báo Đa tầng cho SuperAdmin thực hiện:
 * Dọn dữ liệu phát sinh / Xóa trắng 1 hoặc nhiều trường / Xóa vĩnh viễn 1 trường.
 */
export default function SuperAdminSchoolPurgeModal({
  open,
  initialSchool = null,
  multiMode = false,
  schools = [],
  onClose,
  onCompleted
}) {
  const [selectedIds, setSelectedIds] = useState([]);
  const [mode, setMode] = useState('CLEAN_TRANSACTIONS');
  const [confirmText, setConfirmText] = useState('');
  const [reason, setReason] = useState('');
  const [superAdminPassword, setSuperAdminPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [preview, setPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return undefined;
    const timer = window.setTimeout(() => {
      const seedIds = initialSchool?._id
        ? [String(initialSchool._id)]
        : multiMode && schools.length > 0
          ? schools.filter((s) => s.isDemoTenant).map((s) => String(s._id))
          : [];
      setSelectedIds(seedIds);
      setMode('CLEAN_TRANSACTIONS');
      setConfirmText('');
      setReason('');
      setSuperAdminPassword('');
      setShowPass(false);
      setError('');
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, initialSchool, multiMode, schools]);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (selectedIds.length === 0) {
        setPreview(null);
        setLoadingPreview(false);
        return;
      }
      setLoadingPreview(true);
      previewSuperAdminSchoolPurge(selectedIds)
        .then((res) => {
          if (!cancelled) setPreview(res.data?.data || null);
        })
        .catch(() => {
          if (!cancelled) setPreview(null);
        })
        .finally(() => {
          if (!cancelled) setLoadingPreview(false);
        });
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, selectedIds]);

  const effectiveMode = selectedIds.length > 1 && mode === 'DELETE_SCHOOL' ? 'WIPE_BLANK' : mode;
  const activeOption = useMemo(
    () => PURGE_MODE_OPTIONS.find((m) => m.key === effectiveMode) || PURGE_MODE_OPTIONS[0],
    [effectiveMode]
  );

  const expectedCode = useMemo(() => {
    if (selectedIds.length > 1) return 'XOA TRANG';
    if (selectedIds.length === 1) {
      const matched =
        (initialSchool && String(initialSchool._id) === selectedIds[0] ? initialSchool : null) ||
        schools.find((s) => String(s._id) === selectedIds[0]) ||
        preview?.schools?.[0];
      return String(matched?.code || '').trim().toUpperCase();
    }
    return '';
  }, [selectedIds, initialSchool, schools, preview]);

  if (!open) return null;

  const isConfirmMatched = expectedCode && confirmText.trim().toUpperCase() === expectedCode;
  const canSubmit =
    selectedIds.length > 0 &&
    isConfirmMatched &&
    reason.trim().length >= 6 &&
    superAdminPassword.length >= 6 &&
    !submitting;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await executeSuperAdminSchoolPurge({
        schoolIds: selectedIds,
        mode: effectiveMode,
        confirmText: confirmText.trim(),
        reason: reason.trim(),
        superAdminPassword
      });
      if (onCompleted) {
        onCompleted(res.data?.message || 'Đã thực hiện thành công.', res.data?.data);
      }
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể thực hiện thao tác. Vui lòng kiểm tra lại mật khẩu & mã xác nhận.');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div className="account-modal-backdrop" onClick={() => !submitting && onClose()} role="presentation">
      <form
        className="account-modal-card"
        style={{ maxWidth: 690, width: '96%', maxHeight: '92vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
      >
        <div className="account-modal-head" style={{ alignItems: 'flex-start' }}>
          <div>
            <p className="card-kicker" style={{ color: '#B91C1C' }}>QUẢN TRỊ DỮ LIỆU CẤP CAO · CÓ GHI LOG &amp; ĐỊA CHỈ IP</p>
            <h3 style={{ margin: '4px 0 0' }}>
              {multiMode
                ? 'Dọn dữ liệu & Xóa trắng các Trường học'
                : `Dọn dữ liệu / Xóa trắng / Xóa trường ${initialSchool?.code ? `[${initialSchool.code}]` : ''}`}
            </h3>
          </div>
          <button
            type="button"
            className="modal-close-x-btn"
            aria-label="Đóng hộp thoại"
            disabled={submitting}
            onClick={onClose}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <PurgeImpactWarningSection
          multiMode={multiMode}
          initialSchool={initialSchool}
          schools={schools}
          selectedIds={selectedIds}
          effectiveMode={effectiveMode}
          loadingPreview={loadingPreview}
          preview={preview}
          onSelectIds={(ids) => { setSelectedIds(ids); setConfirmText(''); }}
          onToggleSchoolId={(id) => {
            const key = String(id);
            setSelectedIds((prev) => (prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]));
            setConfirmText('');
          }}
          onChangeMode={setMode}
        />

        {error && (
          <div className="form-error" style={{ marginBottom: 12 }}>
            <Icon name="alertCircle" size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="account-form-grid" style={{ gap: 12 }}>
          <label style={{ gridColumn: '1 / -1' }}>
            Lý do thực hiện (bắt buộc lưu Nhật ký Kiểm toán) *
            <input
              required
              minLength={6}
              maxLength={400}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ví dụ: Xóa trắng dữ liệu chạy thử để bàn giao trường vận hành chính thức..."
            />
          </label>

          <label>
            Gõ chính xác <strong style={{ color: '#B91C1C' }}>{expectedCode || 'MÃ TRƯỜNG'}</strong> để xác nhận *
            <input
              required
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={expectedCode ? `Nhập ${expectedCode}` : 'Chọn trường trước'}
              autoComplete="off"
            />
          </label>

          <label>
            Mật khẩu SuperAdmin hiện tại của bạn *
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                required
                type={showPass ? 'text' : 'password'}
                value={superAdminPassword}
                onChange={(e) => setSuperAdminPassword(e.target.value)}
                placeholder="Xác thực chính chủ SuperAdmin"
                autoComplete="current-password"
                style={{ width: '100%', paddingRight: 38 }}
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                style={{ position: 'absolute', right: 8, background: 'none', border: 'none', cursor: 'pointer', color: '#475569' }}
              >
                <Icon name={showPass ? 'eyeOff' : 'eye'} size={16} />
              </button>
            </div>
          </label>
        </div>

        <div className="account-modal-actions" style={{ marginTop: 16 }}>
          <button type="button" className="button button-secondary" disabled={submitting} onClick={onClose}>
            Hủy bỏ
          </button>
          <button
            type="submit"
            className="button button-danger"
            disabled={!canSubmit}
            style={{ background: activeOption.tone, color: '#FFFFFF', borderColor: activeOption.tone }}
          >
            <Icon name="trash" size={15} />
            {submitting
              ? 'Đang xử lý & ghi Nhật ký...'
              : effectiveMode === 'DELETE_SCHOOL'
                ? 'Xác nhận Xóa vĩnh viễn Trường'
                : effectiveMode === 'WIPE_BLANK'
                  ? `Xác nhận Xóa trắng (${selectedIds.length} trường)`
                  : `Xác nhận Dọn dữ liệu (${selectedIds.length} trường)`}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
