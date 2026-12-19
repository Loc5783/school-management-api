/**
 * @fileoverview Modal Khai báo & Cấu hình Phân hiệu tối giản (`frontend/src/modules/campuses`).
 * Chỉ hiển thị 3 trường cốt lõi (Tên phân hiệu *, Địa chỉ, Điện thoại); các thông số ổn định
 * (Mã tự sinh, Giờ mở–đóng 07:00–16:30, Người đại diện) được đặt sẵn giá trị chuẩn và thu gọn gọn gàng.
 */
import { createPortal } from 'react-dom';
import Icon from '../../../components/Icon';
import CampusLeaderAssignSection from './CampusLeaderAssignSection';

/**
 * Hộp thoại tạo mới / cấu hình phân hiệu & bổ nhiệm lãnh đạo cơ sở.
 *
 * @param {object} props
 * @param {object} props.campusModal - State dữ liệu phân hiệu đang mở
 * @param {Function} props.setCampusModal - Setter cập nhật state modal
 * @param {boolean} props.campusSaving - Trạng thái đang lưu
 * @param {string} props.campusModalError - Thông báo lỗi
 * @param {boolean} props.isBranchLocked - Tài khoản bị khóa theo phân hiệu lẻ
 * @param {boolean} props.isHqAdmin - Là Quản trị viên Trụ sở chính
 * @param {Array} props.staffCandidates - Danh sách nhân sự có thể bổ nhiệm
 * @param {Function} props.isBranchLockedUser - Kiểm tra user đã khóa phân hiệu chưa
 * @param {Function} props.suggestUsernameFromFullName - Tự gợi ý username từ họ tên
 * @param {boolean} [props.isQuotaFull=false] - Đã chạm trần số phân hiệu hiện tại
 * @param {number} [props.activeCampusesCount=1] - Số phân hiệu đang hoạt động
 * @param {number} [props.maxCampusesQuota=1] - Trần phân hiệu hiện tại
 * @param {Function} props.onClose - Đóng modal
 * @param {Function} props.onSubmit - Xử lý lưu cấu hình phân hiệu
 */
export default function CampusConfigModal({
  campusModal,
  setCampusModal,
  campusSaving,
  campusModalError,
  isBranchLocked,
  isHqAdmin,
  staffCandidates = [],
  isBranchLockedUser,
  suggestUsernameFromFullName,
  isQuotaFull = false,
  activeCampusesCount = 1,
  maxCampusesQuota = 1,
  onClose,
  onSubmit
}) {
  if (!campusModal) return null;

  const isCreate = campusModal.mode === 'create';
  const showLeaderAssign = isHqAdmin && !isCreate && campusModal.originalCode !== 'CS-CHINH';

  return createPortal(
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !campusSaving) onClose();
      }}
    >
      <form
        className="content-card classroom-form classroom-modal"
        style={{ maxWidth: 620 }}
        role="dialog"
        aria-modal="true"
        onSubmit={onSubmit}
      >
        <div className="card-heading" style={{ marginBottom: 10, alignItems: 'flex-start', flexWrap: 'nowrap', gap: 12 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <p className="card-kicker">
              {isCreate ? 'MỞ PHÂN HIỆU MỚI' : `CẤU HÌNH PHÂN HIỆU · ${campusModal.originalCode}`}
            </p>
            <h2>{isCreate ? 'Khai báo Phân hiệu nhanh' : campusModal.name}</h2>
          </div>
          <button
            type="button"
            className="button button-secondary modal-close-btn"
            style={{ width: 36, height: 36, minHeight: 36, padding: 0, flexShrink: 0 }}
            disabled={campusSaving}
            onClick={onClose}
            aria-label="Đóng"
            title="Đóng"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        {campusModalError && <p className="form-error">{campusModalError}</p>}

        {isCreate && isQuotaFull && (
          <label
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
              padding: '9px 12px',
              marginBottom: 10,
              borderRadius: 10,
              background: '#FEFCE8',
              border: '1px solid #FDE047',
              fontSize: 12.8,
              color: '#713F12'
            }}
          >
            <input
              type="checkbox"
              checked={campusModal.autoExpandQuota !== false}
              onChange={(e) => setCampusModal({ ...campusModal, autoExpandQuota: e.target.checked })}
              style={{ width: 16, height: 16, marginTop: 2, accentColor: '#1B6B32' }}
            />
            <span>
              Trường đang dùng <strong>{activeCampusesCount}/{maxCampusesQuota} cơ sở</strong>. Tự động nâng hạn mức lên{' '}
              <strong>{activeCampusesCount + 1} cơ sở</strong> và khởi tạo ngay.
            </span>
          </label>
        )}

        <div className="classroom-form-fields">
          <label>
            <span className="field-label-inline">
              Tên phân hiệu <span className="field-required">*</span>
            </span>
            <input
              required
              autoFocus={isCreate}
              maxLength={120}
              disabled={isBranchLocked}
              placeholder="VD: Cơ sở 2 - Mỹ Đình"
              value={campusModal.name}
              onChange={(e) => setCampusModal({ ...campusModal, name: e.target.value })}
            />
          </label>
          <label>
            Điện thoại cơ sở (tùy chọn)
            <input
              maxLength={25}
              placeholder="VD: 0243 888 9999"
              value={campusModal.phone}
              onChange={(e) => setCampusModal({ ...campusModal, phone: e.target.value })}
            />
          </label>
          <label className="form-wide">
            Địa chỉ phân hiệu (tùy chọn)
            <input
              maxLength={300}
              placeholder="VD: Số 18 Nguyễn Cơ Thạch, Hà Nội"
              value={campusModal.address}
              onChange={(e) => setCampusModal({ ...campusModal, address: e.target.value })}
            />
          </label>
        </div>

        <details
          style={{
            marginTop: 10,
            padding: '8px 12px',
            borderRadius: 10,
            border: '1px dashed #CBD5E1',
            background: '#FCFBF7'
          }}
        >
          <summary style={{ cursor: 'pointer', fontSize: 12.8, fontWeight: 700, color: '#334155' }}>
            Giờ hoạt động &amp; thông tin phụ (Mặc định ổn định: {campusModal.openTime || '07:00'} – {campusModal.closeTime || '16:30'})
          </summary>
          <div className="classroom-form-fields" style={{ marginTop: 10 }}>
            <label>
              Mã phân hiệu {isCreate ? '(tự sinh nếu trống)' : ''}
              <input
                maxLength={24}
                disabled={!isCreate}
                placeholder="VD: CS2-MY-DINH"
                value={campusModal.code}
                onChange={(e) => setCampusModal({ ...campusModal, code: e.target.value.toUpperCase() })}
              />
            </label>
            <label>
              Người đại diện hiển thị
              <input
                maxLength={120}
                placeholder="Tự điền theo Phó phụ trách nếu trống"
                value={campusModal.managerName}
                onChange={(e) => setCampusModal({ ...campusModal, managerName: e.target.value })}
              />
            </label>
            <label>
              Giờ mở cửa đón trẻ
              <input
                type="time"
                value={campusModal.openTime}
                onChange={(e) => setCampusModal({ ...campusModal, openTime: e.target.value })}
              />
            </label>
            <label>
              Giờ đóng cửa trả trẻ
              <input
                type="time"
                value={campusModal.closeTime}
                onChange={(e) => setCampusModal({ ...campusModal, closeTime: e.target.value })}
              />
            </label>
          </div>
        </details>

        {showLeaderAssign && (
          <CampusLeaderAssignSection
            campusModal={campusModal}
            setCampusModal={setCampusModal}
            staffCandidates={staffCandidates}
            isBranchLockedUser={isBranchLockedUser}
            suggestUsernameFromFullName={suggestUsernameFromFullName}
          />
        )}

        <div className="form-actions" style={{ marginTop: 14 }}>
          <button type="button" className="button button-secondary" disabled={campusSaving} onClick={onClose}>
            Hủy
          </button>
          <button type="submit" className="button button-primary" disabled={campusSaving}>
            {campusSaving ? 'Đang lưu...' : isCreate ? '+ Mở phân hiệu' : 'Lưu cấu hình'}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
