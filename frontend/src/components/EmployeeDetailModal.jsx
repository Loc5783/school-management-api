import { useCallback, useEffect, useMemo, useState } from 'react';
import { confirmAction } from '../utils/confirmDialog';
import { createPortal } from 'react-dom';
import { getVietnamToday, toVietnamDateInput } from '../utils/dateHelpers';
import {
  deleteEmployeeMedia,
  fetchEmployeeMediaBlob,
  logSensitiveHrAccess,
  parseBlobError,
  uploadEmployeeMedia
} from '../api/hr';
import {
  HR_MEDIA_CATEGORY_OPTIONS,
  formatBankLabel,
  formatDegreeLabel,
  formatFamilyRelationLabel,
  formatHrHealthStatusLabel,
  formatHrMediaCategoryLabel,
  formatIdCardIssuePlaceLabel,
  getDepartmentLabel
} from '../utils/preschoolOptions';
import {
  formatMaskedAuditField,
  formatMaskedCode,
  formatMaskedEmail,
  formatMaskedMoney,
  formatMaskedPhone
} from '../utils/privacyMask';

import AccountStatusBadge from './AccountStatusBadge';
import Icon from './Icon';
import { getStoredUser } from '../utils/storage';
import { isVicePrincipal } from '../utils/roleWorkspaceConfig';
// Bộ nhớ đệm Blob URL có giới hạn kích thước (LRU = 40) để tránh rò rỉ bộ nhớ trình duyệt khi mở nhiều hồ sơ
const MAX_MEDIA_BLOB_CACHE = 40;
const mediaBlobUrlCache = new Map();

function putMediaBlobCache(key, blobUrl) {
  if (mediaBlobUrlCache.has(key)) {
    const prevUrl = mediaBlobUrlCache.get(key);
    if (prevUrl && prevUrl !== blobUrl) {
      URL.revokeObjectURL(prevUrl);
    }
    mediaBlobUrlCache.delete(key);
  } else if (mediaBlobUrlCache.size >= MAX_MEDIA_BLOB_CACHE) {
    const oldestKey = mediaBlobUrlCache.keys().next().value;
    const oldestUrl = mediaBlobUrlCache.get(oldestKey);
    if (oldestUrl) URL.revokeObjectURL(oldestUrl);
    mediaBlobUrlCache.delete(oldestKey);
  }
  mediaBlobUrlCache.set(key, blobUrl);
}

function revokeAndDeleteMediaBlobCache(key) {
  const prevUrl = mediaBlobUrlCache.get(key);
  if (prevUrl) {
    URL.revokeObjectURL(prevUrl);
  }
  mediaBlobUrlCache.delete(key);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (evt) => {
    if (evt.key === 'token' && !evt.newValue) {
      mediaBlobUrlCache.forEach((url) => URL.revokeObjectURL(url));
      mediaBlobUrlCache.clear();
    }
  });
}
// Lấy ngày hiện tại theo múi giờ Việt Nam tại thời điểm render (không đóng băng theo UTC lúc tải trang)

/**
 * Hook nội bộ tải an toàn tệp đa phương tiện của nhân sự qua JWT (`axiosConfig`) và trả về `blob:` URL.
 */
function useAuthenticatedEmployeeMediaUrl(employeeId, mediaItem = null, directUrl = '') {
  const mediaItemId = mediaItem?._id ? String(mediaItem._id) : '';
  const rawExternal = mediaItem?.externalUrl || directUrl || '';
  const isInternalApiPath =
    rawExternal.includes('/api/hr/employees/') && rawExternal.includes('/media/');

  const resolvedMediaId = useMemo(() => {
    if (mediaItemId) return mediaItemId;
    if (isInternalApiPath) {
      const match = rawExternal.match(/\/media\/([a-fA-F0-9]{24})\/file/);
      return match ? match[1] : '';
    }
    return '';
  }, [isInternalApiPath, mediaItemId, rawExternal]);

  const directPublicUrl =
    rawExternal && !isInternalApiPath && /^(https?:|data:|blob:)/i.test(rawExternal)
      ? rawExternal
      : '';

  const cacheKey = employeeId && resolvedMediaId ? `${employeeId}:${resolvedMediaId}` : '';
  const [asyncBlobEntry, setAsyncBlobEntry] = useState({ key: '', url: '' });

  useEffect(() => {
    if (directPublicUrl || !cacheKey || !employeeId || !resolvedMediaId) {
      return undefined;
    }
    if (mediaBlobUrlCache.has(cacheKey)) {
      return undefined;
    }

    let cancelled = false;
    fetchEmployeeMediaBlob(employeeId, resolvedMediaId)
      .then((res) => {
        const blobUrl = URL.createObjectURL(res.data);
        putMediaBlobCache(cacheKey, blobUrl);
        if (!cancelled) {
          setAsyncBlobEntry({ key: cacheKey, url: blobUrl });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAsyncBlobEntry({ key: cacheKey, url: '' });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, directPublicUrl, employeeId, resolvedMediaId]);

  if (directPublicUrl) return directPublicUrl;
  if (!cacheKey) return '';
  if (mediaBlobUrlCache.has(cacheKey)) return mediaBlobUrlCache.get(cacheKey) || '';
  return asyncBlobEntry.key === cacheKey ? asyncBlobEntry.url : '';
}

/**
 * Thành phần hiển thị Ảnh đại diện nhân sự có hỗ trợ tải qua kênh xác thực JWT.
 */
export function EmployeeAvatar({ employee, className = 'hr-emp-avatar-sm', onClick }) {
  const avatarSrc = useAuthenticatedEmployeeMediaUrl(
    employee?._id,
    null,
    employee?.avatarUrl || ''
  );
  const initial = String(employee?.fullName || employee?.employeeCode || 'NV')
    .trim()
    .charAt(0)
    .toUpperCase();

  return (
    <span
      className={`${className}${onClick && avatarSrc ? ' clickable' : ''}`}
      onClick={onClick && avatarSrc ? () => onClick(avatarSrc) : undefined}
      title={onClick && avatarSrc ? 'Bấm để phóng to ảnh thẻ nhân sự' : undefined}
    >
      {avatarSrc ? <img src={avatarSrc} alt={employee?.fullName || 'Ảnh nhân sự'} /> : initial}
    </span>
  );
}

/**
 * Thẻ hiển thị từng tệp trong Kho Hồ sơ Đa phương tiện (Ảnh / PDF / Video / Audio).
 */
function MediaGalleryCard({ employeeId, item, canManageHr, onPreview, onDelete, deletingId }) {
  const mediaUrl = useAuthenticatedEmployeeMediaUrl(employeeId, item);
  const sizeLabel = item.sizeBytes
    ? item.sizeBytes >= 1024 * 1024
      ? `${(item.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.round(item.sizeBytes / 1024))} KB`
    : 'Liên kết ngoài';

  const uploadedDate = item.uploadedAt
    ? new Date(item.uploadedAt).toLocaleDateString('vi-VN')
    : '';

  return (
    <article className="hr-media-card">
      <div
        className={`hr-media-thumb ${
          item.mediaType === 'pdf' ? 'doc-bg' : item.mediaType === 'audio' ? 'audio-bg' : ''
        }`}
      >
        <span className="hr-media-type-tag">{item.mediaType.toUpperCase()}</span>

        {item.mediaType === 'image' &&
          (mediaUrl ? (
            <img
              src={mediaUrl}
              alt={item.title}
              onClick={() => onPreview({ item, url: mediaUrl })}
            />
          ) : (
            <span style={{ color: '#94a3b8', fontSize: 12 }}>Đang tải ảnh...</span>
          ))}

        {item.mediaType === 'video' &&
          (mediaUrl ? (
            <video src={mediaUrl} controls preload="metadata" />
          ) : (
            <Icon name="video" size={34} />
          ))}

        {item.mediaType === 'audio' &&
          (mediaUrl ? (
            <audio src={mediaUrl} controls style={{ width: '100%' }} />
          ) : (
            <Icon name="volume2" size={34} />
          ))}

        {item.mediaType === 'pdf' && (
          <div style={{ textAlign: 'center', padding: 12 }}>
            <Icon name="fileText" size={38} />
            <div style={{ fontSize: 12, fontWeight: 700, marginTop: 6 }}>Tài liệu PDF</div>
          </div>
        )}
      </div>

      <div className="hr-media-meta">
        <small>{formatHrMediaCategoryLabel(item.category)}</small>
        <strong>{item.title || formatHrMediaCategoryLabel(item.category)}</strong>
        <span>
          {sizeLabel}
          {uploadedDate ? ` · Tải lên ${uploadedDate}` : ''}
        </span>

        <div className="hr-media-actions">
          {mediaUrl &&
            (item.mediaType === 'image' ||
              item.mediaType === 'pdf' ||
              item.mediaType === 'video') && (
              <button
                type="button"
                data-no-progress="true"
                className="button button-secondary"
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={() => onPreview({ item, url: mediaUrl })}
              >
                <Icon name="eye" size={14} /> Xem lớn
              </button>
            )}
          {mediaUrl && (
            <a
              href={mediaUrl}
              download={item.title || item.filename || 'ho-so-nhan-su'}
              target="_blank"
              rel="noreferrer"
              className="button button-secondary"
              style={{ padding: '5px 10px', fontSize: 12, textDecoration: 'none' }}
            >
              <Icon name="download" size={14} /> Tải về
            </a>
          )}
          {canManageHr && (
            <button
              type="button"
              className="button button-secondary"
              style={{ padding: '5px 10px', fontSize: 12, color: '#be123c' }}
              disabled={deletingId === String(item._id)}
              onClick={() => onDelete(item)}
            >
              <Icon name="trash" size={14} />
              {deletingId === String(item._id) ? 'Đang xóa...' : 'Xóa'}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

const MARITAL_LABELS = {
  single: 'Độc thân',
  married: 'Đã kết hôn',
  other: 'Khác'
};

const GENDER_LABELS = {
  male: 'Nam',
  female: 'Nữ',
  other: 'Khác'
};

const CONTRACT_LABELS = {
  probation: 'Hợp đồng Thử việc',
  fixed_1_year: 'Hợp đồng Xác định 1 năm',
  fixed_3_year: 'Hợp đồng Xác định 3 năm',
  indefinite: 'Hợp đồng Không xác định thời hạn'
};

const STATUS_LABELS = {
  active: 'Đang làm việc',
  on_leave: 'Đang nghỉ phép',
  resigned: 'Đã nghỉ việc'
};

const formatViDate = (val) => {
  if (!val) return 'Chưa cập nhật';
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? 'Chưa cập nhật' : d.toLocaleDateString('vi-VN');
};

const calcAge = (birthDate) => {
  const birthYmd = toVietnamDateInput(birthDate);
  if (!birthYmd) return null;
  const currentYear = Number(getVietnamToday().slice(0, 4));
  const birthYear = Number(birthYmd.slice(0, 4));
  const diffYears = currentYear - birthYear;
  return diffYears > 0 && diffYears < 100 ? diffYears : null;
};

function EmployeeDetailModalBody({
  employee,
  records,
  createdAt,
  onClose,
  onEditEmployee,
  onEmployeeMediaUpdated,
  canOperateHr,
  actorRole,
  resolveDisplayPosition,
  payrollRoleText,
  profileFieldText,
  formatHistoryFieldValue
}) {
  const employeeId = employee._id;
  const employeeFullName = employee.fullName;
  const isVicePrincipalViewer = isVicePrincipal(getStoredUser());

  // Mặc định luôn BẬT chế độ ẩn thông tin nhạy cảm (***) mỗi khi mở Modal
  const [revealSensitive, setRevealSensitive] = useState(false);
  const [activeTab, setActiveTab] = useState('overview');
  const [lightbox, setLightbox] = useState(null);

  const handleToggleRevealSensitive = useCallback(
    (viewScope = 'detail_modal') => {
      setRevealSensitive((prev) => {
        const next = !prev;
        if (next && employeeId) {
          logSensitiveHrAccess({
            scope: viewScope,
            employeeId,
            employeeCode: employee.employeeCode || '',
            employeeName: employeeFullName || ''
          }).catch(() => {});
        }
        return next;
      });
    },
    [employee.employeeCode, employeeFullName, employeeId]
  );

  // Trạng thái tải tệp đa phương tiện trực tiếp ngay trong Modal
  const [uploadCategory, setUploadCategory] = useState('DEGREE_CERT');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadMode, setUploadMode] = useState('file');
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadExternalUrl, setUploadExternalUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const [mediaNotice, setMediaNotice] = useState(null);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (lightbox) {
          setLightbox(null);
        } else if (!uploading) {
          onClose?.();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightbox, uploading, onClose]);

  const completeness = useMemo(() => {
    const checks = [
      [Boolean(employee.fullName && employee.phone), 'SĐT liên hệ'],
      [Boolean(employee.birthDate && employee.gender), 'Ngày sinh & Giới tính'],
      [Boolean(employee.idCard), 'Số CCCD'],
      [Boolean(employee.address), 'Địa chỉ cư trú'],
      [Boolean(employee.contractType), 'Hợp đồng lao động'],
      [Boolean(employee.qualification?.degree), 'Trình độ bằng cấp'],
      [
        Boolean(employee.healthCheck?.lastCheckDate || employee.healthCheck?.status === 'fit'),
        'Khám sức khỏe định kỳ'
      ],
      [Boolean(Number(employee.salaryConfig?.baseSalary) > 0), 'Mức lương cơ bản'],
      [
        Boolean(employee.familyInfo?.emergencyContactName && employee.familyInfo?.emergencyContactPhone),
        'Liên hệ khẩn cấp'
      ],
      [Boolean((employee.mediaAttachments || []).length > 0 || employee.avatarUrl), 'Tệp hồ sơ / Ảnh thẻ']
    ];
    const doneCount = checks.filter(([ok]) => ok).length;
    const missing = checks.filter(([ok]) => !ok).map(([, label]) => label);
    return {
      percent: Math.round((doneCount / checks.length) * 100),
      missing
    };
  }, [employee]);

  const handleUploadSubmit = useCallback(
    async (e) => {
      e.preventDefault();
      if (!employeeId || uploading) return;
      setMediaNotice(null);

      if (uploadMode === 'file' && !uploadFile) {
        setMediaNotice({
          type: 'error',
          text: 'Vui lòng chọn tệp Ảnh, PDF, Video hoặc Âm thanh từ thiết bị.'
        });
        return;
      }
      if (uploadMode === 'url' && !uploadExternalUrl.trim()) {
        setMediaNotice({
          type: 'error',
          text: 'Vui lòng nhập đường dẫn đa phương tiện (https://...).'
        });
        return;
      }

      setUploading(true);
      try {
        let payload;
        if (uploadMode === 'file') {
          payload = new FormData();
          payload.append('category', uploadCategory);
          if (uploadTitle.trim()) payload.append('title', uploadTitle.trim());
          payload.append('setAsAvatar', uploadCategory === 'AVATAR' ? 'true' : 'false');
          payload.append('mediaFile', uploadFile);
        } else {
          payload = {
            category: uploadCategory,
            title: uploadTitle.trim(),
            externalUrl: uploadExternalUrl.trim(),
            setAsAvatar: uploadCategory === 'AVATAR'
          };
        }

        const res = await uploadEmployeeMedia(employeeId, payload);
        const updatedData = res.data?.data || {};
        onEmployeeMediaUpdated?.(employeeId, updatedData);
        setUploadFile(null);
        setUploadTitle('');
        setUploadExternalUrl('');
        setMediaNotice({
          type: 'success',
          text: res.data?.message || 'Đã đính kèm tệp đa phương tiện thành công.'
        });
      } catch (err) {
        const msg = await parseBlobError(err);
        setMediaNotice({ type: 'error', text: msg || 'Không thể tải tệp đa phương tiện lên.' });
      } finally {
        setUploading(false);
      }
    },
    [
      employeeId,
      onEmployeeMediaUpdated,
      uploadCategory,
      uploadExternalUrl,
      uploadFile,
      uploadMode,
      uploadTitle,
      uploading
    ]
  );

  const handleDeleteMedia = useCallback(
    async (mediaItem) => {
      if (!employeeId || deletingId) return;
      if (
        !(await confirmAction(
          `Xóa tệp "${mediaItem.title || 'Đính kèm'}" khỏi hồ sơ của ${employeeFullName}?`
        ))
      ) {
        return;
      }
      setDeletingId(String(mediaItem._id));
      setMediaNotice(null);
      try {
        const res = await deleteEmployeeMedia(employeeId, mediaItem._id);
        revokeAndDeleteMediaBlobCache(`${employeeId}:${mediaItem._id}`);
        onEmployeeMediaUpdated?.(employeeId, res.data?.data || {});
        setMediaNotice({ type: 'success', text: 'Đã xóa tệp đính kèm khỏi hồ sơ.' });
      } catch (err) {
        setMediaNotice({
          type: 'error',
          text: err.response?.data?.message || 'Không thể xóa tệp đa phương tiện.'
        });
      } finally {
        setDeletingId('');
      }
    },
    [deletingId, employeeFullName, employeeId, onEmployeeMediaUpdated]
  );

  const fam = employee.familyInfo || {};
  const qual = employee.qualification || {};
  const health = employee.healthCheck || {};
  const sal = employee.salaryConfig || {};
  const bank = sal.bankAccount || {};
  const attachments = employee.mediaAttachments || [];
  const age = calcAge(employee.birthDate);
  const totalMonthlyComp =
    Number(sal.baseSalary || 0) +
    Number(sal.positionAllowance || 0) +
    Number(sal.lunchAllowance || 0);

  const expiryIso = toVietnamDateInput(health.expiryDate);
  const todayVnKey = getVietnamToday();
  const isHealthExpired =
    health.status === 'expired' || Boolean(expiryIso && expiryIso < todayVnKey);

  return createPortal(
    <>
      <div
        className="account-modal-backdrop"
        role="presentation"
        onClick={(e) => {
          if (e.target === e.currentTarget && !uploading && !lightbox) {
            onClose?.();
          }
        }}
      >
        <section
          className="account-modal-card hr-modern-modal"
          aria-label={`Hồ sơ nhân sự ${employee.fullName}`}
        >
          {/* HERO HEADER */}
          <header className="hr-modern-modal-hero">
            <div className="hr-modern-hero-top">
              <div className="hr-modern-identity">
                <EmployeeAvatar
                  employee={employee}
                  className="hr-modern-avatar-lg"
                  onClick={(src) =>
                    setLightbox({
                      item: { title: `Ảnh chân dung — ${employee.fullName}`, mediaType: 'image' },
                      url: src
                    })
                  }
                />
                <div className="hr-modern-title-block">
                  <p className="card-kicker" style={{ margin: 0 }}>HỒ SƠ NHÂN SỰ CHI TIẾT</p>
                  <h2>{employee.fullName}</h2>
                  <div className="hr-modern-badges">
                    <span className="hr-pill blue">Mã NV: {employee.employeeCode || '—'}</span>
                    <span className="hr-pill">{resolveDisplayPosition(employee)}</span>
                    <span
                      className={`hr-pill ${
                        employee.status === 'active'
                          ? 'emerald'
                          : employee.status === 'resigned'
                            ? 'rose'
                            : 'amber'
                      }`}
                    >
                      {STATUS_LABELS[employee.status] || 'Đang làm việc'}
                    </span>
                    <span className="hr-pill">
                      {employee.userId?.username ? `@${employee.userId.username}` : 'Chưa gắn tài khoản'}
                    </span>
                    {employee.userId && typeof employee.userId === 'object' && employee.userId.status && (
                      <AccountStatusBadge
                        status={employee.userId.status}
                        info={employee.userId.accessStatusInfo}
                      />
                    )}
                  </div>
                </div>
              </div>

              <div className="hr-modern-hero-actions">
                {!isVicePrincipalViewer && (
                  <button
                    type="button"
                    data-no-progress="true"
                    className={`hr-privacy-toggle-btn ${revealSensitive ? 'is-revealed' : ''}`}
                    onClick={() => handleToggleRevealSensitive('detail_modal')}
                    title="Bật/tắt hiển thị Lương, Số điện thoại, CCCD và Số tài khoản"
                  >
                    <Icon name={revealSensitive ? 'eyeOff' : 'eye'} size={15} />
                    {revealSensitive ? 'Ẩn thông tin nhạy cảm (***)' : 'Hiện thông tin nhạy cảm'}
                  </button>
                )}
                {canOperateHr &&
                  employee.status !== 'resigned' &&
                  !(
                    actorRole === 'hr' &&
                    (['admin', 'principal'].includes(employee.userId?.role) ||
                      employee.payrollRole === 'principal' ||
                      ['principal', 'vice_principal'].includes(employee.position))
                  ) && (
                    <>
                      <button
                        type="button"
                        data-no-progress="true"
                        className="button button-secondary"
                        onClick={() => {
                          onClose?.();
                          onEditEmployee?.(employee, null, 'work');
                        }}
                        title="Thăng chức, bổ nhiệm hoặc điều chuyển vị trí công tác & vai trò tài khoản"
                      >
                        <Icon name="shield" size={15} /> Thăng chức / Bổ nhiệm
                      </button>
                      <button
                        type="button"
                        data-no-progress="true"
                        className="button button-primary"
                        onClick={() => {
                          onClose?.();
                          onEditEmployee?.(employee, null, 'identity');
                        }}
                      >
                        <Icon name="edit" size={15} /> Chỉnh sửa
                      </button>
                    </>
                  )}
                <button
                  type="button"
                  data-no-progress="true"
                  className="button button-secondary modal-close-btn"
                  style={{ width: 36, height: 36, minHeight: 36, padding: 0, flexShrink: 0 }}
                  aria-label="Đóng chi tiết nhân sự"
                  title="Đóng"
                  disabled={uploading}
                  onClick={onClose}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
            </div>

            <div className="hr-completeness-bar-wrap">
              <div className="hr-completeness-left">
                <div className="hr-completeness-label">
                  <span>Mức độ đầy đủ thông tin hồ sơ mầm non</span>
                  <strong>{completeness.percent}%</strong>
                </div>
                <div className="hr-completeness-track">
                  <div className="hr-completeness-fill" style={{ width: `${completeness.percent}%` }} />
                </div>
              </div>
              <div className="hr-completeness-missing">
                {completeness.missing.length === 0 ? (
                  <strong style={{ color: '#15803d' }}>✓ Hồ sơ đã đầy đủ các mục chuẩn</strong>
                ) : (
                  <span>
                    Cần bổ sung: <strong>{completeness.missing.slice(0, 3).join(', ')}</strong>
                    {completeness.missing.length > 3 ? ` (+${completeness.missing.length - 3} mục)` : ''}
                  </span>
                )}
              </div>
            </div>
          </header>

          {/* THANH TAB ĐIỀU HƯỚNG */}
          <nav className="hr-modern-tabs" role="tablist">
            {[
              ['overview', 'Cá nhân & Pháp lý', 'users', null],
              ['work_salary', 'Công tác, Sức khỏe & Lương', 'classes', null],
              ['multimedia', 'Đa phương tiện & Minh chứng', 'image', attachments.length],
              ['history', 'Lịch sử cập nhật', 'clock', records.length]
            ].map(([key, label, icon, badgeCount]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={activeTab === key}
                data-no-progress="true"
                className={`hr-modern-tab-btn ${activeTab === key ? 'active' : ''}`}
                onClick={() => setActiveTab(key)}
              >
                <Icon name={icon} size={15} />
                <span>{label}</span>
                {badgeCount !== null && <span className="hr-modern-tab-count">{badgeCount}</span>}
              </button>
            ))}
          </nav>

          {/* NỘI DUNG TỪNG TAB */}
          <div className="hr-modern-body">
            {/* TAB 1: CÁ NHÂN, LIÊN HỆ, PHÁP LÝ & GIA ĐÌNH */}
            {activeTab === 'overview' && (
              <div className="hr-detail-sections">
                <section className="hr-detail-card">
                  <div className="hr-detail-card-head">
                    <h3><Icon name="users" size={16} /> Thông tin Cá nhân &amp; Liên hệ</h3>
                    <span style={{ fontSize: 12, color: '#64748b' }}>
                      {revealSensitive ? 'Đang hiển thị đầy đủ' : 'Đang che SĐT & Email bằng ***'}
                    </span>
                  </div>
                  <div className="hr-detail-grid">
                    <div className="hr-detail-field">
                      <small>Ngày tháng năm sinh</small>
                      <strong className={!employee.birthDate ? 'muted' : ''}>
                        {formatViDate(employee.birthDate)}
                        {age ? ` (${age} tuổi)` : ''}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Giới tính &amp; Dân tộc</small>
                      <strong>
                        {GENDER_LABELS[employee.gender] || 'Chưa cập nhật'} · {employee.ethnicity || 'Kinh'}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Số điện thoại liên hệ</small>
                      <strong className={!employee.phone ? 'muted' : ''}>
                        {formatMaskedPhone(employee.phone, revealSensitive, 'Chưa cập nhật')}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Email công việc / cá nhân</small>
                      <strong className={!employee.email ? 'muted' : ''}>
                        {formatMaskedEmail(employee.email, revealSensitive, 'Chưa cập nhật')}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Quê quán / Thường trú</small>
                      <strong className={!employee.hometown ? 'muted' : ''}>
                        {employee.hometown || 'Chưa cập nhật'}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Địa chỉ nơi ở hiện tại</small>
                      <strong className={!employee.address ? 'muted' : ''}>
                        {employee.address || 'Chưa cập nhật'}
                      </strong>
                    </div>
                  </div>
                </section>

                <section className="hr-detail-card">
                  <div className="hr-detail-card-head">
                    <h3><Icon name="card" size={16} /> Định danh Pháp lý, Bảo hiểm &amp; Thuế</h3>
                  </div>
                  <div className="hr-detail-grid">
                    <div className="hr-detail-field">
                      <small>Số Căn cước công dân (CCCD)</small>
                      <strong className={!employee.idCard ? 'muted' : ''}>
                        {formatMaskedCode(employee.idCard, revealSensitive, 'Chưa cập nhật CCCD')}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Ngày cấp &amp; Cơ quan cấp CCCD</small>
                      <strong className={!employee.idCardIssueDate && !employee.idCardIssuePlace ? 'muted' : ''}>
                        {employee.idCardIssueDate ? formatViDate(employee.idCardIssueDate) : '—'}
                        {employee.idCardIssuePlace ? ` · ${formatIdCardIssuePlaceLabel(employee.idCardIssuePlace)}` : ''}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Mã số Bảo hiểm xã hội (BHXH)</small>
                      <strong className={!employee.socialInsuranceNumber ? 'muted' : ''}>
                        {formatMaskedCode(employee.socialInsuranceNumber, revealSensitive, 'Chưa cập nhật')}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Mã số thuế TNCN</small>
                      <strong className={!employee.taxCode ? 'muted' : ''}>
                        {formatMaskedCode(employee.taxCode, revealSensitive, 'Chưa cập nhật')}
                      </strong>
                    </div>
                  </div>
                </section>

                <section className="hr-detail-card">
                  <div className="hr-detail-card-head">
                    <h3><Icon name="phone" size={16} /> Gia đình &amp; Người liên hệ Khẩn cấp</h3>
                  </div>
                  <div className="hr-detail-grid">
                    <div className="hr-detail-field">
                      <small>Tình trạng hôn nhân</small>
                      <strong className={!fam.maritalStatus ? 'muted' : ''}>
                        {MARITAL_LABELS[fam.maritalStatus] || 'Chưa cập nhật'}
                        {Number(fam.childrenCount) > 0 ? ` · ${fam.childrenCount} con phụ thuộc` : ''}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Họ tên &amp; SĐT Vợ / Chồng</small>
                      <strong className={!fam.spouseName ? 'muted' : ''}>
                        {fam.spouseName
                          ? `${fam.spouseName}${fam.spousePhone ? ` (${formatMaskedPhone(fam.spousePhone, revealSensitive)})` : ''}`
                          : 'Chưa cập nhật'}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Người liên hệ khẩn cấp</small>
                      <strong className={!fam.emergencyContactName ? 'muted' : ''}>
                        {fam.emergencyContactName
                          ? `${fam.emergencyContactName}${fam.emergencyContactRelation ? ` (${formatFamilyRelationLabel(fam.emergencyContactRelation)})` : ''}`
                          : 'Chưa cập nhật'}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Số điện thoại báo tin khẩn</small>
                      <strong className={!fam.emergencyContactPhone ? 'muted' : ''}>
                        {formatMaskedPhone(fam.emergencyContactPhone, revealSensitive, 'Chưa cập nhật')}
                      </strong>
                    </div>
                    {fam.familyNote && (
                      <div className="hr-detail-field wide">
                        <small>Ghi chú hoàn cảnh / Giảm trừ gia cảnh</small>
                        <strong>{fam.familyNote}</strong>
                      </div>
                    )}
                  </div>
                </section>
              </div>
            )}

            {/* TAB 2: CÔNG TÁC, BẰNG CẤP, SỨC KHỎE & LƯƠNG */}
            {activeTab === 'work_salary' && (
              <div className="hr-detail-sections">
                <section className="hr-detail-card">
                  <div className="hr-detail-card-head">
                    <h3><Icon name="building" size={16} /> Vị trí Công tác &amp; Hợp đồng Lao động</h3>
                  </div>
                  <div className="hr-detail-grid">
                    <div className="hr-detail-field">
                      <small>Phân hiệu công tác</small>
                      <strong>{employee.campus || 'Cơ sở chính'}</strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Tổ / Bộ phận chuyên môn</small>
                      <strong>
                        {employee.departmentName ||
                          getDepartmentLabel(employee.departmentCode, employee.position) ||
                          'Chưa phân tổ'}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Chức danh &amp; Nhóm tính lương</small>
                      <strong>
                        {resolveDisplayPosition(employee)} ·{' '}
                        {payrollRoleText[employee.payrollRole] || 'Giáo viên'}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Ngày vào làm việc</small>
                      <strong className={!employee.startDate ? 'muted' : ''}>
                        {formatViDate(employee.startDate)}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Loại hợp đồng &amp; Số hiệu</small>
                      <strong className={!employee.contractType ? 'muted' : ''}>
                        {CONTRACT_LABELS[employee.contractType] || 'Chưa cập nhật hợp đồng'}
                        {employee.contractNumber ? ` (#${employee.contractNumber})` : ''}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Thời hạn hiệu lực hợp đồng</small>
                      <strong className={!employee.contractStartDate && !employee.endDate ? 'muted' : ''}>
                        {employee.contractStartDate ? formatViDate(employee.contractStartDate) : '—'} →{' '}
                        {employee.contractType === 'indefinite'
                          ? 'Không thời hạn'
                          : employee.endDate
                            ? formatViDate(employee.endDate)
                            : '—'}
                      </strong>
                    </div>
                  </div>
                </section>

                <section className="hr-detail-card">
                  <div className="hr-detail-card-head">
                    <h3><Icon name="shieldCheck" size={16} /> Bằng cấp Sư phạm &amp; Khám Sức khỏe Mầm non</h3>
                    {isHealthExpired && (
                      <span className="hr-pill rose">Cần cập nhật giấy khám sức khỏe</span>
                    )}
                  </div>
                  <div className="hr-detail-grid">
                    <div className="hr-detail-field">
                      <small>Trình độ chuyên môn</small>
                      <strong className={!qual.degree ? 'muted' : ''}>
                        {formatDegreeLabel(qual.degree) || 'Chưa cập nhật'}
                        {qual.graduationYear ? ` (TN ${qual.graduationYear})` : ''}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Chuyên ngành &amp; Đơn vị đào tạo</small>
                      <strong className={!qual.major && !qual.institution ? 'muted' : ''}>
                        {[qual.major, qual.institution].filter(Boolean).join(' · ') || 'Chưa cập nhật'}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Chứng chỉ Nghiệp vụ Mầm non / VSATTP</small>
                      <strong className={!qual.pedagogicalCert ? 'muted' : ''}>
                        {qual.pedagogicalCert || 'Chưa cập nhật'}
                      </strong>
                    </div>
                    <div className="hr-detail-field">
                      <small>Khám sức khỏe định kỳ</small>
                      <strong className={!health.status && !health.lastCheckDate ? 'muted' : ''}>
                        {formatHrHealthStatusLabel(health.status)}
                        {health.lastCheckDate ? ` · Khám: ${formatViDate(health.lastCheckDate)}` : ''}
                        {health.expiryDate ? ` (Hạn: ${formatViDate(health.expiryDate)})` : ''}
                      </strong>
                    </div>
                    {(qual.certificatesNote || health.facility || employee.notes) && (
                      <div className="hr-detail-field wide">
                        <small>Ghi chú chuyên môn &amp; Cơ sở y tế</small>
                        <strong>
                          {[
                            health.facility ? `Nơi khám SK: ${health.facility}` : '',
                            qual.certificatesNote,
                            employee.notes
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </strong>
                      </div>
                    )}
                  </div>
                </section>

                {!isVicePrincipalViewer && (
                  <section className="hr-detail-card highlight-salary">
                    <div className="hr-detail-card-head">
                      <h3><Icon name="money" size={16} /> Chế độ Lương, Phụ cấp &amp; Tài khoản Ngân hàng</h3>
                      <button
                        type="button"
                        data-no-progress="true"
                        className="hr-privacy-toggle-btn"
                        style={{ padding: '4px 10px', fontSize: 12 }}
                        onClick={() => handleToggleRevealSensitive('detail_salary')}
                      >
                        <Icon name={revealSensitive ? 'eyeOff' : 'eye'} size={14} />
                        {revealSensitive ? 'Ẩn số lương' : 'Hiện số lương'}
                      </button>
                    </div>
                    <div className="hr-detail-grid">
                      <div className="hr-detail-field">
                        <small>Lương cơ bản / tháng ({sal.standardWorkDays || 26} công)</small>
                        <strong>{formatMaskedMoney(sal.baseSalary, revealSensitive)}</strong>
                      </div>
                      <div className="hr-detail-field">
                        <small>Phụ cấp chức vụ + Ăn trưa</small>
                        <strong>
                          {Number(sal.positionAllowance || 0) + Number(sal.lunchAllowance || 0) > 0
                            ? formatMaskedMoney(
                                Number(sal.positionAllowance || 0) + Number(sal.lunchAllowance || 0),
                                revealSensitive
                              )
                            : '0 đ'}
                        </strong>
                      </div>
                      <div className="hr-detail-field">
                        <small>Tổng thu nhập định mức / tháng</small>
                        <strong style={{ color: '#15803d' }}>
                          {formatMaskedMoney(totalMonthlyComp, revealSensitive)}
                        </strong>
                      </div>
                      <div className="hr-detail-field">
                        <small>Tài khoản ngân hàng nhận lương</small>
                        <strong className={!bank.accountNumber && !bank.bankName ? 'muted' : ''}>
                          {bank.accountNumber || bank.bankName
                            ? `${formatBankLabel(bank.bankName) || 'Ngân hàng'} · STK: ${formatMaskedCode(bank.accountNumber, revealSensitive, '—')}${bank.accountHolder ? ` (${bank.accountHolder})` : ''}`
                            : 'Chưa cập nhật tài khoản ngân hàng'}
                        </strong>
                      </div>
                    </div>
                  </section>
                )}
              </div>
            )}

            {/* TAB 3: KHO HỒ SƠ ĐA PHƯƠNG TIỆN & MINH CHỨNG */}
            {activeTab === 'multimedia' && (
              <div>
                {mediaNotice && (
                  <div
                    className={mediaNotice.type === 'error' ? 'form-error' : 'timekeeping-notice success'}
                    style={{ marginBottom: 14 }}
                  >
                    <Icon name={mediaNotice.type === 'error' ? 'alertCircle' : 'check'} size={16} />
                    <span>{mediaNotice.text}</span>
                  </div>
                )}

                {canOperateHr && (
                  <form className="hr-media-upload-box" onSubmit={handleUploadSubmit}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 8,
                        marginBottom: 10
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: 14, color: '#0f172a' }}>
                          <Icon name="upload" size={15} /> Đính kèm Hồ sơ Đa phương tiện mới
                        </strong>
                        <p style={{ margin: '2px 0 0', fontSize: 12.5, color: '#475569' }}>
                          Hỗ trợ Ảnh (JPG, PNG, WebP), Tài liệu PDF (Hợp đồng, Bằng cấp, Giấy khám SK), Video (MP4, WebM) &amp; Âm thanh (MP3, WAV) tối đa 15MB/tệp.
                        </p>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          data-no-progress="true"
                          className={`button ${uploadMode === 'file' ? 'button-primary' : 'button-secondary'}`}
                          style={{ padding: '5px 11px', fontSize: 12 }}
                          onClick={() => setUploadMode('file')}
                        >
                          Tải tệp từ máy
                        </button>
                        <button
                          type="button"
                          data-no-progress="true"
                          className={`button ${uploadMode === 'url' ? 'button-primary' : 'button-secondary'}`}
                          style={{ padding: '5px 11px', fontSize: 12 }}
                          onClick={() => setUploadMode('url')}
                        >
                          Gắn liên kết URL
                        </button>
                      </div>
                    </div>

                    <div className="hr-media-upload-grid">
                      <label style={{ fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
                        Loại hồ sơ / Minh chứng
                        <select
                          value={uploadCategory}
                          onChange={(e) => setUploadCategory(e.target.value)}
                          style={{ marginTop: 5, width: '100%' }}
                        >
                          {HR_MEDIA_CATEGORY_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label style={{ fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
                        Tên hiển thị (Tùy chọn)
                        <input
                          value={uploadTitle}
                          onChange={(e) => setUploadTitle(e.target.value)}
                          placeholder="VD: Bằng ĐH Sư phạm Hà Nội 2023"
                          style={{ marginTop: 5, width: '100%' }}
                        />
                      </label>

                      {uploadMode === 'file' ? (
                        <label style={{ fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
                          Chọn tệp đa phương tiện *
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,video/mp4,video/webm,audio/mpeg,audio/wav,audio/ogg"
                            onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                            style={{ marginTop: 5, width: '100%' }}
                          />
                        </label>
                      ) : (
                        <label style={{ fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
                          Đường dẫn tệp (https://...) *
                          <input
                            type="url"
                            value={uploadExternalUrl}
                            onChange={(e) => setUploadExternalUrl(e.target.value)}
                            placeholder="https://..."
                            style={{ marginTop: 5, width: '100%' }}
                          />
                        </label>
                      )}

                      <button type="submit" className="button button-primary" disabled={uploading}>
                        <Icon name="upload" size={15} />
                        {uploading ? 'Đang tải lên...' : 'Đính kèm vào hồ sơ'}
                      </button>
                    </div>
                  </form>
                )}

                {attachments.length > 0 ? (
                  <div className="hr-media-gallery">
                    {attachments.map((item) => (
                      <MediaGalleryCard
                        key={String(item._id)}
                        employeeId={employee._id}
                        item={item}
                        canManageHr={canOperateHr}
                        onPreview={setLightbox}
                        onDelete={handleDeleteMedia}
                        deletingId={deletingId}
                      />
                    ))}
                  </div>
                ) : (
                  <div
                    style={{
                      padding: '32px 20px',
                      textAlign: 'center',
                      borderRadius: 14,
                      background: '#FAF3DF',
                      border: '1px dashed #cbd5e1',
                      color: '#64748b'
                    }}
                  >
                    <Icon name="image" size={32} />
                    <strong style={{ display: 'block', marginTop: 8, color: '#334155' }}>
                      Chưa có tệp đa phương tiện nào được đính kèm
                    </strong>
                    <p style={{ margin: '4px auto 0', maxWidth: 460, fontSize: 13 }}>
                      Bộ phận Nhân sự có thể tải lên Ảnh thẻ chân dung, Ảnh CCCD 2 mặt, Bằng cấp sư phạm, Giấy khám sức khỏe định kỳ, Hợp đồng PDF hoặc Video tiết dạy mẫu của nhân sự tại đây.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: TIMELINE LỊCH SỬ CẬP NHẬT HỒ SƠ */}
            {activeTab === 'history' && (
              <div>
                {records.length > 0 ? (
                  <div className="hr-timeline">
                    {records.map((record) => {
                      const toneClass =
                        record.action === 'EMPLOYEE_CREATED'
                          ? 'created'
                          : record.action === 'EMPLOYEE_RESIGNED'
                            ? 'resigned'
                            : '';
                      const title =
                        record.action === 'EMPLOYEE_CREATED'
                          ? 'Khởi tạo hồ sơ nhân sự'
                          : record.action === 'EMPLOYEE_RESIGNED'
                            ? 'Nghỉ việc / Thu hồi tài khoản'
                            : 'Cập nhật thông tin hồ sơ';

                      return (
                        <article key={record._id} className={`hr-timeline-item ${toneClass}`}>
                          <div className="hr-timeline-head">
                            <strong style={{ fontSize: 14, color: '#0f172a' }}>{title}</strong>
                            <small style={{ color: '#64748b', fontWeight: 600 }}>
                              @{record.actorUsername} · {new Date(record.occurredAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false })}
                            </small>
                          </div>
                          {record.reason && (
                            <p style={{ margin: '4px 0', fontSize: 12.8, color: '#475569' }}>
                              Ghi chú: <strong>{record.reason}</strong>
                            </p>
                          )}
                          <div className="hr-timeline-changes">
                            {Object.entries(record.after || {}).map(([key, value]) => (
                              <div key={key} className="hr-timeline-diff">
                                <b>{profileFieldText[key] || key}:</b>{' '}
                                <span style={{ color: '#64748b' }}>
                                  {formatMaskedAuditField(
                                    key,
                                    record.before?.[key],
                                    revealSensitive,
                                    formatHistoryFieldValue
                                  )}
                                </span>{' '}
                                →{' '}
                                <strong style={{ color: '#0f172a' }}>
                                  {formatMaskedAuditField(
                                    key,
                                    value,
                                    revealSensitive,
                                    formatHistoryFieldValue
                                  )}
                                </strong>
                              </div>
                            ))}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div
                    style={{
                      padding: '24px 18px',
                      borderRadius: 12,
                      background: '#FAF3DF',
                      border: '1px solid #DFD3B6',
                      color: '#64748b',
                      fontSize: 13.5
                    }}
                  >
                    Hồ sơ được khởi tạo ngày <strong>{formatViDate(createdAt)}</strong>; chưa có lịch sử chỉnh sửa phát sinh.
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* LIGHTBOX XEM TRƯỚC ĐA PHƯƠNG TIỆN (ẢNH / PDF / VIDEO) */}
      {lightbox && (
        <div
          className="hr-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightbox(null);
          }}
        >
          <div className="hr-lightbox-bar">
            <strong>{lightbox.item?.title || 'Xem trước hồ sơ đa phương tiện'}</strong>
            <div style={{ display: 'flex', gap: 8 }}>
              <a
                href={lightbox.url}
                download={lightbox.item?.title || 'ho-so-nhan-su'}
                target="_blank"
                rel="noreferrer"
                className="button button-secondary"
              >
                <Icon name="download" size={15} /> Mở / Tải tệp
              </a>
              <button
                type="button"
                data-no-progress="true"
                className="button button-primary"
                onClick={() => setLightbox(null)}
              >
                <Icon name="close" size={15} /> Đóng xem trước
              </button>
            </div>
          </div>
          <div className="hr-lightbox-stage">
            {lightbox.item?.mediaType === 'pdf' ? (
              <iframe src={lightbox.url} title={lightbox.item?.title || 'Tài liệu PDF'} />
            ) : lightbox.item?.mediaType === 'video' ? (
              <video src={lightbox.url} controls autoPlay />
            ) : (
              <img src={lightbox.url} alt={lightbox.item?.title || 'Hình ảnh hồ sơ'} />
            )}
          </div>
        </div>
      )}
    </>,
    document.body
  );
}

/**
 * Wrapper tự động đặt lại toàn bộ trạng thái bảo mật (***) và tab khi mở sang nhân sự khác.
 */
export default function EmployeeDetailModal(props) {
  const emp = props.profileHistory?.employee;
  if (!emp) return null;
  return (
    <EmployeeDetailModalBody
      key={String(emp._id)}
      employee={emp}
      records={props.profileHistory?.records || []}
      createdAt={props.profileHistory?.createdAt}
      onClose={props.onClose}
      onEditEmployee={props.onEditEmployee}
      onEmployeeMediaUpdated={props.onEmployeeMediaUpdated}
      canOperateHr={props.canOperateHr}
      actorRole={props.actorRole}
      resolveDisplayPosition={props.resolveDisplayPosition}
      payrollRoleText={props.payrollRoleText}
      profileFieldText={props.profileFieldText}
      formatHistoryFieldValue={props.formatHistoryFieldValue}
    />
  );
}
