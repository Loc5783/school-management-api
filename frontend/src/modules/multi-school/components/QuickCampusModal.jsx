/**
 * @fileoverview Modal Mở nhanh & Quản lý Phân hiệu trực tiếp từ từng dòng/thẻ trường trên `/multi-school`.
 * Thiết kế tối giản: chỉ cần nhập Tên phân hiệu (1 trường bắt buộc), các thông số còn lại dùng mặc định ổn định.
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../../../components/Icon';
import { confirmAction } from '../../../utils/confirmDialog';
import { notify } from '../../../utils/toast';
import {
  createSuperAdminSchoolCampus,
  deleteSuperAdminSchoolCampus,
  getSuperAdminSchoolCampuses,
  setSuperAdminSchoolCampusLock
} from '../api/multiSchoolQuickApi';
import {
  DEFAULT_CAMPUS_STABLE_CONFIG,
  suggestCampusCodeFromName
} from '../utils/campusQuickUtils';
import QuickCampusExistingList from './QuickCampusExistingList';

const INITIAL_FORM = {
  name: '',
  address: '',
  code: '',
  phone: '',
  maxClassrooms: DEFAULT_CAMPUS_STABLE_CONFIG.maxClassrooms,
  maxStudents: DEFAULT_CAMPUS_STABLE_CONFIG.maxStudents,
  maxStaff: DEFAULT_CAMPUS_STABLE_CONFIG.maxStaff
};

/**
 * Hộp thoại Mở nhanh Phân hiệu cho một trường học (dành cho SuperAdmin).
 *
 * @param {object} props
 * @param {object} props.school - Bản ghi trường học được chọn
 * @param {Function} props.onClose - Đóng modal
 * @param {Function} [props.onChanged] - Callback làm mới danh sách trường sau khi thêm/khóa/xóa phân hiệu
 * @param {Function} [props.onOpenAdvancedTab] - Mở tab Phân hiệu nâng cao trong Cấu hình gói nếu cần
 */
export default function QuickCampusModal({ school, onClose, onChanged, onOpenAdvancedTab }) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [campuses, setCampuses] = useState([]);
  const [activeCount, setActiveCount] = useState(school?.activeCampusCount ?? 1);
  const [maxCampuses, setMaxCampuses] = useState(school?.quotas?.maxCampuses || 3);

  const [form, setForm] = useState(INITIAL_FORM);
  const [autoExpandQuota, setAutoExpandQuota] = useState(true);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyCampusId, setBusyCampusId] = useState('');

  const schoolId = school?._id;
  const fallbackMaxCampuses = school?.quotas?.maxCampuses || 1;

  useEffect(() => {
    if (!schoolId) return undefined;
    let cancelled = false;
    getSuperAdminSchoolCampuses(schoolId)
      .then((res) => {
        if (cancelled) return;
        const data = res.data?.data || {};
        setCampuses(data.campuses || []);
        setActiveCount(data.activeCount ?? 1);
        setMaxCampuses(data.schoolQuotas?.maxCampuses || fallbackMaxCampuses);
        setLoadError('');
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err.response?.data?.message || 'Không tải được danh sách phân hiệu của trường.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [schoolId, fallbackMaxCampuses]);

  if (!school) return null;

  const isQuotaFull = activeCount >= maxCampuses;
  const previewCode = form.code.trim() || (form.name.trim() ? suggestCampusCodeFromName(form.name) : 'Tự động');

  const syncAfterChange = (data, message) => {
    if (Array.isArray(data?.campuses)) setCampuses(data.campuses);
    if (data?.activeCount != null) setActiveCount(data.activeCount);
    if (data?.schoolQuotas?.maxCampuses) setMaxCampuses(data.schoolQuotas.maxCampuses);
    if (message) notify.success(message);
    onChanged?.();
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (submitting) return;
    const cleanName = form.name.trim();
    if (!cleanName) {
      setFormError('Vui lòng nhập Tên phân hiệu mới (VD: Cơ sở 2 - Mỹ Đình).');
      return;
    }
    if (isQuotaFull && !autoExpandQuota) {
      setFormError(`Trường đã đạt ${activeCount}/${maxCampuses} phân hiệu. Hãy tích chọn tự động nâng hạn mức để mở thêm.`);
      return;
    }

    setSubmitting(true);
    setFormError('');
    try {
      const res = await createSuperAdminSchoolCampus(school._id, {
        name: cleanName,
        address: form.address.trim(),
        code: form.code.trim().toUpperCase() || undefined,
        phone: form.phone.trim(),
        maxClassrooms: Math.max(1, Number(form.maxClassrooms) || 20),
        maxStudents: Math.max(0, Number(form.maxStudents) || 0),
        maxStaff: Math.max(0, Number(form.maxStaff) || 0),
        autoExpandQuota: isQuotaFull && autoExpandQuota
      });
      setForm(INITIAL_FORM);
      syncAfterChange(res.data?.data, res.data?.message || `Đã mở phân hiệu "${cleanName}".`);
    } catch (err) {
      setFormError(err.response?.data?.message || 'Không thể mở phân hiệu mới.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleLock = async (cp) => {
    if (busyCampusId) return;
    const nextLocked = !cp.platformLocked;
    if (!nextLocked && activeCount >= maxCampuses) {
      notify.warning(`Trường đã dùng đủ ${maxCampuses}/${maxCampuses} phân hiệu. Hãy mở cài đặt hạn mức để tăng trần trước.`);
      return;
    }
    const ok = await confirmAction({
      title: nextLocked ? 'Khóa tạm thời phân hiệu?' : 'Mở khóa phân hiệu?',
      message: nextLocked
        ? `Khóa phân hiệu "${cp.name}" (${cp.code})? Tài khoản thuộc riêng cơ sở này sẽ tạm dừng truy cập.`
        : `Mở khóa lại phân hiệu "${cp.name}" (${cp.code})?`,
      confirmText: nextLocked ? 'Khóa phân hiệu' : 'Mở khóa',
      tone: nextLocked ? 'danger' : 'warning'
    });
    if (!ok) return;

    setBusyCampusId(cp._id || cp.code);
    try {
      const res = await setSuperAdminSchoolCampusLock(school._id, cp._id || cp.code, {
        locked: nextLocked,
        reason: nextLocked ? 'SuperAdmin khóa điều chỉnh quy mô phân hiệu' : ''
      });
      syncAfterChange(res.data?.data, res.data?.message);
    } catch (err) {
      notify.error(err.response?.data?.message || 'Không thể đổi trạng thái khóa phân hiệu.');
    } finally {
      setBusyCampusId('');
    }
  };

  const handleDeleteEmpty = async (cp) => {
    if (busyCampusId || cp.code === 'CS-CHINH') return;
    const ok = await confirmAction({
      title: 'Xóa phân hiệu trống?',
      message: `Xóa phân hiệu "${cp.name}" (${cp.code})? Chỉ áp dụng khi cơ sở chưa có lớp học, học sinh và nhân sự.`,
      confirmText: 'Xóa phân hiệu',
      tone: 'danger'
    });
    if (!ok) return;

    setBusyCampusId(cp._id || cp.code);
    try {
      const res = await deleteSuperAdminSchoolCampus(school._id, cp._id || cp.code);
      syncAfterChange(res.data?.data, res.data?.message);
    } catch (err) {
      notify.error(err.response?.data?.message || 'Không thể xóa phân hiệu này.');
    } finally {
      setBusyCampusId('');
    }
  };

  return createPortal(
    <div
      className="account-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Mở phân hiệu cho ${school.name}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <form className="account-modal-card student-form sa-quick-modal-card" autoComplete="off" onSubmit={handleCreate}>
        <div className="account-modal-header sa-clean-modal-header" style={{ marginBottom: 12 }}>
          <div>
            <p className="card-kicker">MỞ THÊM &amp; ĐIỀU PHỐI PHÂN HIỆU</p>
            <div className="sa-modal-title-row">
              <h2>{school.name}</h2>
              <span className="sa-school-code-pill">{school.code}</span>
              <span className="student-status enrolled">{activeCount}/{maxCampuses} cơ sở</span>
            </div>
          </div>
          <button
            type="button"
            className="button button-secondary modal-close-btn"
            disabled={submitting}
            onClick={onClose}
            aria-label="Đóng"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        {formError && (
          <div className="account-modal-error" role="alert" style={{ marginBottom: 10 }}>
            <Icon name="alertCircle" size={16} />
            <span>{formError}</span>
          </div>
        )}

        <div className="sa-form-section-card" style={{ padding: '14px 16px', display: 'grid', gap: 10 }}>
          <div className="sa-quick-grid-2">
            <label style={{ margin: 0 }}>
              Tên phân hiệu mới *
              <input
                required
                autoFocus
                maxLength={120}
                placeholder="VD: Cơ sở 2 - Mỹ Đình"
                value={form.name}
                onChange={(e) => {
                  setForm((p) => ({ ...p, name: e.target.value }));
                  if (formError) setFormError('');
                }}
              />
            </label>
            <label style={{ margin: 0 }}>
              Địa chỉ cơ sở (có thể nhập sau)
              <input
                maxLength={300}
                placeholder="VD: Số 18 Mỹ Đình, Hà Nội"
                value={form.address}
                onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
              />
            </label>
          </div>

          <div className="sa-quick-default-strip">
            <span>
              Mã cơ sở: <strong>{previewCode}</strong> · Mặc định ổn định: <strong>20 lớp</strong> · Đón trả{' '}
              <strong>07:00–16:30</strong> · Dùng chung trần HS/NS trường
            </span>
          </div>

          {isQuotaFull && (
            <label className="sa-quick-quota-expand-banner">
              <input
                type="checkbox"
                checked={autoExpandQuota}
                onChange={(e) => setAutoExpandQuota(e.target.checked)}
              />
              <span>
                Trường đang đạt trần <strong>{activeCount}/{maxCampuses} phân hiệu</strong>. Tự động nâng hạn mức lên{' '}
                <strong>{activeCount + 1} phân hiệu</strong> và mở cơ sở mới ngay.
              </span>
            </label>
          )}

          <details className="sa-optional-drawer">
            <summary>
              <span>Tùy chỉnh mã riêng, SĐT hoặc giới hạn lớp (không bắt buộc)</span>
              <span style={{ fontSize: 11.5, color: '#64748B' }}>Mở rộng ▾</span>
            </summary>
            <div className="sa-quick-grid-3">
              <label style={{ margin: 0 }}>
                Mã phân hiệu riêng
                <input
                  maxLength={20}
                  placeholder="Tự sinh nếu để trống"
                  value={form.code}
                  onChange={(e) => setForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                />
              </label>
              <label style={{ margin: 0 }}>
                Điện thoại cơ sở
                <input
                  maxLength={20}
                  placeholder="VD: 0243 888 9999"
                  value={form.phone}
                  onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                />
              </label>
              <label style={{ margin: 0 }}>
                Số lớp tối đa
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={form.maxClassrooms}
                  onChange={(e) => setForm((p) => ({ ...p, maxClassrooms: e.target.value }))}
                />
              </label>
            </div>
          </details>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="submit" className="button button-primary" disabled={submitting}>
              <Icon name="plus" size={15} />
              {submitting ? 'Đang mở phân hiệu...' : '+ Mở phân hiệu ngay'}
            </button>
          </div>
        </div>

        <QuickCampusExistingList
          campuses={campuses}
          loading={loading}
          loadError={loadError}
          busyCampusId={busyCampusId}
          onToggleLock={handleToggleLock}
          onDeleteEmpty={handleDeleteEmpty}
          onOpenAdvanced={
            onOpenAdvancedTab
              ? () => {
                  onClose();
                  onOpenAdvancedTab(school);
                }
              : undefined
          }
        />
      </form>
    </div>,
    document.body
  );
}
