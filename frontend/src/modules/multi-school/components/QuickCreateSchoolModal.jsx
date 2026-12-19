/**
 * @fileoverview Modal Cấp phép Trường mới tối giản 1 màn hình (`QuickCreateSchoolModal`).
 * Người dùng chỉ cần nhập Tên trường học — hệ thống tự gợi ý Mã trường, @username Admin,
 * mật khẩu mạnh sẵn sàng bàn giao và gói cấu hình ổn định (không ép nhập SĐT/Địa chỉ hay đi qua 3 tab).
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../../../components/Icon';
import { checkSuperAdminAccountAvailability } from '../api/multiSchoolQuickApi';
import {
  QUICK_SCHOOL_PACKAGE_PRESETS,
  computeFutureDaysIso
} from '../utils/campusQuickUtils';
import QuickCreateOptionalDrawer from './QuickCreateOptionalDrawer';

/**
 * Hộp thoại Cấp phép Trường học mới gọn nhẹ trong 1 bước.
 *
 * @param {object} props
 * @param {object} props.createForm - State form khởi tạo trường
 * @param {Function} props.setCreateForm - Setter cập nhật state form
 * @param {boolean} props.creating - Trạng thái đang gửi request
 * @param {string} props.createError - Thông báo lỗi nếu có
 * @param {Function} props.onSubmit - Hàm submit khởi tạo trường
 * @param {Function} props.onClose - Đóng modal
 * @param {Function} props.suggestSchoolCodeFromName - Hàm tự gợi ý mã trường từ tên trường
 * @param {Function} props.generateRandomAdminPassword - Hàm sinh mật khẩu mạnh ngẫu nhiên
 * @param {number} [props.minPasswordLength=6] - Độ dài mật khẩu tối thiểu
 * @param {string[]} props.allModuleKeys - Toàn bộ mã phân hệ
 * @param {string[]} props.basicModuleKeys - Bộ phân hệ tiêu chuẩn + bếp/đón trả
 * @param {string[]} props.coreModuleKeys - Bộ phân hệ gói nền cốt lõi
 * @param {string} props.estimatedPriceLabel - Nhãn ước tính chi phí năm
 * @param {Function} [props.onSwitchAdvancedMode] - Chuyển sang chế độ tùy chọn lẻ 16 phân hệ & chiết khấu riêng
 */
export default function QuickCreateSchoolModal({
  createForm,
  setCreateForm,
  creating,
  createError,
  onSubmit,
  onClose,
  suggestSchoolCodeFromName,
  generateRandomAdminPassword,
  minPasswordLength = 6,
  allModuleKeys = [],
  basicModuleKeys = [],
  coreModuleKeys = [],
  estimatedPriceLabel = '',
  onSwitchAdvancedMode
}) {
  const [selectedPresetId, setSelectedPresetId] = useState('full');
  const [showPass, setShowPass] = useState(true);
  const [userCheck, setUserCheck] = useState({ checking: false, checked: false, available: true, message: '', suggestedUsername: '' });

  const currentAdminUser = String(createForm.adminUsername || '').trim();
  const isUsernameTouched = Boolean(createForm.adminUsernameTouched);

  useEffect(() => {
    if (!currentAdminUser || currentAdminUser.length < 3) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setUserCheck((p) => ({ ...p, checking: true }));
      checkSuperAdminAccountAvailability({ username: currentAdminUser })
        .then((res) => {
          if (cancelled) return;
          const u = res.data?.data?.username || {};
          if (!isUsernameTouched && u.checked && !u.available && u.suggestedUsername) {
            setCreateForm((prev) => ({ ...prev, adminUsername: u.suggestedUsername }));
            setUserCheck({ checking: false, checked: true, available: true, message: 'Tên tài khoản hợp lệ, duy nhất trên toàn hệ thống', suggestedUsername: '' });
            return;
          }
          setUserCheck({
            checking: false,
            checked: Boolean(u.checked),
            available: u.available !== false,
            message: u.message || '',
            suggestedUsername: u.suggestedUsername || ''
          });
        })
        .catch(() => {
          if (!cancelled) setUserCheck((p) => ({ ...p, checking: false }));
        });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [currentAdminUser, isUsernameTouched, setCreateForm]);

  const applyPreset = (preset) => {
    setSelectedPresetId(preset.id);
    const nextModules =
      preset.mode === 'core'
        ? [...coreModuleKeys]
        : preset.mode === 'basic'
          ? [...basicModuleKeys]
          : [...allModuleKeys];
    setCreateForm((prev) => ({
      ...prev,
      subscriptionPlan: preset.subscriptionPlan,
      maxCampuses: preset.maxCampuses,
      maxStudents: preset.maxStudents,
      maxStaff: preset.maxStaff,
      licenseExpiresAt: preset.trialDays ? computeFutureDaysIso(preset.trialDays) : '',
      enabledModules: nextModules
    }));
  };

  return createPortal(
    <div
      className="account-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Cấp phép trường học mới"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !creating) onClose();
      }}
    >
      <form
        className="account-modal-card student-form sa-quick-create-school-card"
        autoComplete="off"
        noValidate
        onSubmit={onSubmit}
      >
        <div className="account-modal-header sa-clean-modal-header" style={{ marginBottom: 12 }}>
          <div>
            <p className="card-kicker">CẤP PHÉP NHANH TRONG 1 BƯỚC</p>
            <div className="sa-modal-title-row">
              <h2>Khởi tạo trường học mới</h2>
              {createForm.code && <span className="sa-school-code-pill">{createForm.code}</span>}
            </div>
          </div>
          <button
            type="button"
            className="button button-secondary modal-close-btn"
            disabled={creating}
            onClick={onClose}
            aria-label="Đóng"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        {createError && (
          <div className="account-modal-error" role="alert" style={{ marginBottom: 12 }}>
            <Icon name="alertCircle" size={16} />
            <span>{createError}</span>
          </div>
        )}

        <div style={{ display: 'grid', gap: 12 }}>
          <div className="sa-form-section-card" style={{ padding: '14px 16px', display: 'grid', gap: 10 }}>
            <div className="sa-quick-grid-2">
              <label style={{ margin: 0 }}>
                Tên trường học *
                <input
                  required
                  autoFocus
                  autoComplete="off"
                  maxLength={160}
                  placeholder="VD: Trường Mầm non Bình Minh"
                  value={createForm.name}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    setCreateForm((prev) => {
                      const autoCode = prev.codeTouched ? prev.code : suggestSchoolCodeFromName(nextName);
                      const autoAdminUser = prev.adminUsernameTouched
                        ? prev.adminUsername
                        : autoCode
                          ? `admin_${autoCode.toLowerCase().replace(/[^a-z0-9]/g, '')}`
                          : 'admin';
                      return {
                        ...prev,
                        name: nextName,
                        code: autoCode,
                        adminUsername: autoAdminUser
                      };
                    });
                  }}
                />
              </label>

              <label style={{ margin: 0 }}>
                Mã định danh trường * (tự gợi ý)
                <input
                  required
                  autoComplete="off"
                  maxLength={20}
                  placeholder="VD: BINHMINH"
                  value={createForm.code}
                  onChange={(e) => {
                    const clean = e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
                    setCreateForm((prev) => ({
                      ...prev,
                      code: clean,
                      codeTouched: true,
                      adminUsername: prev.adminUsernameTouched
                        ? prev.adminUsername
                        : clean
                          ? `admin_${clean.toLowerCase().replace(/[^a-z0-9]/g, '')}`
                          : 'admin'
                    }));
                  }}
                />
              </label>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: 12.8, fontWeight: 700, color: '#334155' }}>Chọn gói vận hành chuẩn</span>
                {onSwitchAdvancedMode && (
                  <button type="button" className="sa-link-inline-btn" onClick={onSwitchAdvancedMode}>
                    Tùy chọn lẻ từng Add-on &amp; chiết khấu →
                  </button>
                )}
              </div>
              <div className="sa-quick-preset-grid">
                {QUICK_SCHOOL_PACKAGE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`sa-quick-preset-card ${selectedPresetId === preset.id ? 'active' : ''}`}
                    onClick={() => applyPreset(preset)}
                  >
                    <div className="sa-quick-preset-head">
                      <strong>{preset.title}</strong>
                      <span className="sa-quick-preset-badge">{preset.badge}</span>
                    </div>
                    <small>{preset.desc}</small>
                    <small style={{ fontWeight: 700, color: '#166534' }}>
                      {preset.maxCampuses} phân hiệu · {preset.maxStudents} HS · {preset.maxStaff} NS
                    </small>
                  </button>
                ))}
              </div>
            </div>

            <div className="sa-quick-admin-strip">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: 13, color: '#14532D' }}>
                  Tài khoản Admin trường (duy nhất toàn hệ thống, đăng nhập không cần mã trường)
                </strong>
              </div>
              <div className="sa-quick-grid-2">
                <label style={{ margin: 0 }}>
                  Tên đăng nhập Admin *
                  <input
                    required
                    autoComplete="off"
                    value={createForm.adminUsername}
                    onChange={(e) =>
                      setCreateForm((prev) => ({
                        ...prev,
                        adminUsername: e.target.value.trim(),
                        adminUsernameTouched: true
                      }))
                    }
                  />
                  {currentAdminUser.length >= 3 && userCheck.checked && (
                    <small style={{ display: 'block', marginTop: 4, fontWeight: 700, color: userCheck.available ? '#15803D' : '#DC2626' }}>
                      {userCheck.available ? '✓ ' : '✗ '}{userCheck.message}
                      {!userCheck.available && userCheck.suggestedUsername && (
                        <button
                          type="button"
                          className="sa-link-inline-btn"
                          style={{ marginLeft: 6 }}
                          onClick={() => setCreateForm((p) => ({ ...p, adminUsername: userCheck.suggestedUsername }))}
                        >
                          Dùng @{userCheck.suggestedUsername}
                        </button>
                      )}
                    </small>
                  )}
                </label>

                <label style={{ margin: 0 }}>
                  Mật khẩu bàn giao *
                  <div className="password-field-group" style={{ marginTop: 0 }}>
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      minLength={minPasswordLength}
                      autoComplete="new-password"
                      value={createForm.adminPassword}
                      onChange={(e) => setCreateForm((prev) => ({ ...prev, adminPassword: e.target.value }))}
                    />
                    <button type="button" className="password-field-btn" onClick={() => setShowPass((v) => !v)}>
                      {showPass ? 'Ẩn' : 'Hiện'}
                    </button>
                    <button
                      type="button"
                      className="password-field-btn"
                      title="Đổi mật khẩu ngẫu nhiên khác"
                      onClick={() => {
                        setCreateForm((prev) => ({
                          ...prev,
                          adminPassword: generateRandomAdminPassword(minPasswordLength)
                        }));
                        setShowPass(true);
                      }}
                    >
                      <Icon name="refresh" size={14} />
                    </button>
                  </div>
                </label>
              </div>
            </div>

            <QuickCreateOptionalDrawer createForm={createForm} setCreateForm={setCreateForm} />
          </div>

          <div className="account-modal-actions sa-modal-footer-bar" style={{ marginTop: 2 }}>
            <div className="sa-modal-footer-summary">
              <span className="sa-footer-count-pill">
                {createForm.enabledModules.length}/{allModuleKeys.length} tính năng · {createForm.maxCampuses} cơ sở
              </span>
              {estimatedPriceLabel && <span className="sa-footer-price-text">{estimatedPriceLabel}</span>}
            </div>

            <div className="sa-modal-footer-btns">
              <button type="button" className="button button-secondary" disabled={creating} onClick={onClose}>
                Hủy
              </button>
              <button
                type="submit"
                className="button button-primary"
                disabled={creating || (userCheck.checked && !userCheck.available)}
              >
                <Icon name="check" size={16} />
                {creating ? 'Đang khởi tạo...' : 'Tạo trường & Nhận phiếu bàn giao'}
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>,
    document.body
  );
}
