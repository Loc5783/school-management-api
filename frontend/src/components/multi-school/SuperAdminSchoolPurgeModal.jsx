import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../Icon';
import {
  executeSuperAdminSchoolPurge,
  previewSuperAdminSchoolPurge
} from '../../api/multiSchool';
import PurgeImpactWarningSection from './PurgeImpactWarningSection';
import { PURGE_MODE_OPTIONS } from './superAdminAuditConstants';
import './SuperAdminSchoolPurgeModal.css';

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
  const [autofillUnlocked, setAutofillUnlocked] = useState(false);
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
      setAutofillUnlocked(false);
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

  const isConfirmMatched = Boolean(expectedCode && confirmText.trim().toUpperCase() === expectedCode);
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
    <div
      className="account-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Dọn dữ liệu và xóa trường học"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <form
        className="account-modal-card student-form sa-purge-modal-card"
        autoComplete="off"
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
      >
        <div className="account-modal-header sa-clean-modal-header sa-purge-header">
          <div style={{ minWidth: 0 }}>
            <p className="sa-purge-kicker">
              <Icon name="shield" size={12} />
              <span>QUẢN TRỊ DỮ LIỆU CẤP CAO · CÓ LƯU LOG &amp; ĐỊA CHỈ IP</span>
            </p>
            <div className="sa-modal-title-row" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: 20 }}>
                {multiMode ? 'Dọn dữ liệu & Xóa trắng các Trường' : 'Dọn dữ liệu & Xóa Trường học'}
              </h2>
              {!multiMode && initialSchool?.code && (
                <span className="sa-school-code-pill">{initialSchool.code}</span>
              )}
              {multiMode && (
                <span className="sa-school-code-pill">{selectedIds.length} trường đã chọn</span>
              )}
            </div>
            {!multiMode && initialSchool && (
              <p className="sa-purge-subtitle">
                Đơn vị đang chọn: <strong>{initialSchool.displayName || initialSchool.name}</strong>
              </p>
            )}
          </div>

          <button
            type="button"
            className="button button-secondary modal-close-btn"
            aria-label="Đóng hộp thoại"
            disabled={submitting}
            onClick={onClose}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <PurgeImpactWarningSection
          multiMode={multiMode}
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
          <div className="account-modal-error form-error" role="alert" style={{ marginBottom: 12 }}>
            <Icon name="alertCircle" size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="sa-purge-form-card">
          <div className="sa-purge-field">
            <div className="sa-purge-field-label-row">
              <span className="sa-purge-field-title">Lý do thực hiện (bắt buộc lưu Nhật ký Kiểm toán) *</span>
              <div className="sa-purge-reason-chips">
                {(activeOption.quickReasons || []).map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    className="sa-purge-reason-chip"
                    onClick={() => setReason(sample)}
                  >
                    + {sample}
                  </button>
                ))}
              </div>
            </div>
            <input
              required
              minLength={6}
              maxLength={400}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Nhập lý do cụ thể (tối thiểu 6 ký tự) hoặc chọn nhanh gợi ý bên trên..."
            />
          </div>

          <div className="sa-purge-grid-2">
            <div className="sa-purge-field">
              <span className="sa-purge-field-title">
                Nhập mã xác nhận{' '}
                {expectedCode ? (
                  <span
                    className="sa-purge-code-badge"
                    title="Bấm để điền mã xác nhận"
                    onClick={() => setConfirmText(expectedCode)}
                  >
                    {expectedCode}
                  </span>
                ) : (
                  <strong>MÃ TRƯỜNG</strong>
                )}{' '}
                *
              </span>
              <input
                required
                name="kindexa_purge_confirm_school_code"
                readOnly={!autofillUnlocked}
                onFocus={() => setAutofillUnlocked(true)}
                className={isConfirmMatched ? 'is-matched' : ''}
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={expectedCode ? `Gõ chính xác: ${expectedCode}` : 'Chọn trường trước'}
                autoComplete="off"
              />
            </div>

            <div className="sa-purge-field">
              <span className="sa-purge-field-title">Mật khẩu SuperAdmin hiện tại *</span>
              <div className="sa-purge-pass-wrap">
                <input
                  required
                  name="kindexa_purge_verify_sa_secret"
                  readOnly={!autofillUnlocked}
                  onFocus={() => setAutofillUnlocked(true)}
                  type={showPass ? 'text' : 'password'}
                  value={superAdminPassword}
                  onChange={(e) => setSuperAdminPassword(e.target.value)}
                  placeholder="Nhập mật khẩu SuperAdmin của bạn"
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  className="sa-purge-eye-btn"
                  onClick={() => setShowPass((v) => !v)}
                  aria-label={showPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  <Icon name={showPass ? 'eyeOff' : 'eye'} size={16} />
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="account-modal-actions sa-purge-footer">
          <span className="sa-purge-footer-note">
            Khóa bảo vệ 3 lớp · Tự động lưu Người thực hiện, Thời gian &amp; IP.
          </span>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <button type="button" className="button button-secondary" disabled={submitting} onClick={onClose}>
              Hủy bỏ
            </button>
            <button
              type="submit"
              className="button button-danger"
              disabled={!canSubmit}
              style={{
                background: canSubmit ? activeOption.tone : '#E2E8F0',
                color: canSubmit ? '#FFFFFF' : '#64748B',
                borderColor: canSubmit ? activeOption.tone : '#CBD5E1',
                fontWeight: 800
              }}
            >
              <Icon name="trash" size={15} />
              {submitting
                ? 'Đang xử lý & ghi Log...'
                : effectiveMode === 'DELETE_SCHOOL'
                  ? 'Xác nhận Xóa vĩnh viễn Trường'
                  : effectiveMode === 'WIPE_BLANK'
                    ? `Xác nhận Xóa trắng (${selectedIds.length} trường)`
                    : `Xác nhận Dọn dữ liệu (${selectedIds.length} trường)`}
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body
  );
}
