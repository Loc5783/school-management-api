/**
 * @fileoverview Phân vùng Tab 1 ("1. Cá nhân & CCCD") tinh gọn của Modal Thêm/Cập nhật Nhân sự.
 * Gom 6 trường cốt lõi vừa gọn trong 1 màn hình không cần cuộn dọc khi tạo nhân sự mới,
 * kèm kiểm tra trùng `username` toàn hệ thống theo thời gian thực và icon mắt ẩn/hiện mật khẩu.
 */

import { useEffect, useRef, useState } from 'react';
import Icon from '../Icon';
import EmployeeOptionalIdentityDrawer from './EmployeeOptionalIdentityDrawer';
import { checkAccountAvailability } from '../../api/systemUsers';
import { DEFAULT_DEPARTMENT_BY_POSITION } from '../../utils/preschoolOptions';
import {
  ACCOUNT_ROLE_BY_POSITION,
  PROVISIONING_ROLE_GROUPS
} from '../../utils/roleWorkspaceConfig';

const ACCOUNT_MODES = [
  { value: 'create_new', label: 'Cấp luôn tài khoản' },
  { value: 'link_existing', label: 'Gắn tài khoản có sẵn' },
  { value: 'none', label: 'Chỉ lưu hồ sơ' }
];

/**
 * Hiển thị nội dung Tab 1 (Định danh, Tài khoản & CCCD) gọn sạch cho Modal Nhân sự.
 *
 * @param {Object} props - Thuộc tính điều khiển từ `EmployeeManagement`.
 */
export default function EmployeeIdentityTabSection({
  editingEmployee,
  form,
  setForm,
  role,
  isHqAdmin,
  payrollRoleFromAccountRole,
  showInitialPassword,
  setShowInitialPassword,
  generateInitialStaffPassword,
  staffAccounts = [],
  chooseStaffAccount,
  roleText = {},
  employeeCodeCheck = {},
  photoBarSlot = null
}) {
  const [usernameCheck, setUsernameCheck] = useState({
    checking: false,
    checked: false,
    available: true,
    message: '',
    suggestedUsername: ''
  });
  const usernameReqRef = useRef(0);

  useEffect(() => {
    const reqId = ++usernameReqRef.current;
    const rawUsername = String(form.accountUsername || '').trim();
    if (editingEmployee || form.accountMode !== 'create_new' || rawUsername.length < 3) {
      const clearTimer = window.setTimeout(() => {
        setUsernameCheck({ checking: false, checked: false, available: true, message: '', suggestedUsername: '' });
      }, 0);
      return () => window.clearTimeout(clearTimer);
    }

    const timer = window.setTimeout(async () => {
      setUsernameCheck((prev) => ({ ...prev, checking: true }));
      try {
        const res = await checkAccountAvailability({ username: rawUsername });
        if (reqId !== usernameReqRef.current) return;
        const u = res.data?.data?.username || {};
        setUsernameCheck({
          checking: false,
          checked: Boolean(u.checked),
          available: u.available !== false,
          message: u.message || '',
          suggestedUsername: u.suggestedUsername || ''
        });
      } catch {
        if (reqId !== usernameReqRef.current) return;
        setUsernameCheck({ checking: false, checked: false, available: true, message: '', suggestedUsername: '' });
      }
    }, 320);

    return () => window.clearTimeout(timer);
  }, [editingEmployee, form.accountMode, form.accountUsername]);

  return (
    <div className="student-form-grid">
      {photoBarSlot}
      {!editingEmployee && (
        <div className="hr-account-mode-strip">
          <span style={{ fontSize: 12.5, fontWeight: 700, color: '#334155' }}>Tài khoản đăng nhập:</span>
          <div className="hr-account-mode-pills" role="radiogroup" aria-label="Phương thức tài khoản đăng nhập">
            {ACCOUNT_MODES.map((opt) => (
              <button
                key={opt.value}
                type="button"
                data-no-progress="true"
                className={`hr-account-mode-pill ${form.accountMode === opt.value ? 'is-active' : ''}`}
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    accountMode: opt.value,
                    userId: opt.value === 'link_existing' ? prev.userId : '',
                    ...(opt.value === 'create_new' && prev.position
                      ? {
                          payrollRole:
                            ACCOUNT_ROLE_BY_POSITION[prev.position] || payrollRoleFromAccountRole(prev.accountRole)
                        }
                      : {})
                  }))
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <label>
        Họ và tên đầy đủ *
        <input
          value={form.fullName}
          onChange={(e) => setForm({ ...form, fullName: e.target.value })}
          placeholder="Nhập họ và tên nhân sự"
          required
        />
      </label>

      <label>
        Số điện thoại *
        <input
          value={form.phone}
          onChange={(e) => {
            const nextPhone = e.target.value;
            const normalizedDigits = nextPhone.replace(/\D/g, '');
            setForm((prev) => ({
              ...prev,
              phone: nextPhone,
              ...(!editingEmployee && prev.accountMode === 'create_new' && !prev.usernameTouched
                ? { accountUsername: normalizedDigits }
                : {})
            }));
          }}
          placeholder="VD: 0901 234 567"
          required
        />
      </label>

      {!editingEmployee && form.accountMode === 'create_new' && (
        <label>
          Chức vụ / Vị trí bổ nhiệm *
          <select
            value={form.position}
            required
            onChange={(e) => {
              const nextPos = e.target.value;
              const nextRole = ACCOUNT_ROLE_BY_POSITION[nextPos] || 'teacher';
              setForm((prev) => ({
                ...prev,
                position: nextPos,
                accountRole: nextRole,
                payrollRole: nextRole,
                departmentCode: DEFAULT_DEPARTMENT_BY_POSITION[nextPos] || prev.departmentCode
              }));
            }}
          >
            <option value="">-- Chọn chức vụ bổ nhiệm --</option>
            {PROVISIONING_ROLE_GROUPS.map((grp) => {
              const visiblePositions = grp.positions.filter(
                (p) =>
                  p.value !== 'campus_admin' &&
                  (role === 'admin' || !p.adminOnly) &&
                  (isHqAdmin || !p.hqAdminOnly)
              );
              if (!visiblePositions.length) return null;
              return (
                <optgroup key={grp.groupKey} label={grp.title}>
                  {visiblePositions.map((posOpt) => (
                    <option key={posOpt.value} value={posOpt.value}>
                      {posOpt.label}
                    </option>
                  ))}
                  {grp.groupKey === 'leadership' && <option value="general_supervisor">Tổng phụ trách</option>}
                </optgroup>
              );
            })}
          </select>
        </label>
      )}

      <label className={!editingEmployee && form.accountMode === 'create_new' ? undefined : 'form-wide'}>
        Mã nhân viên / Mã chấm công
        <input
          value={form.employeeCode}
          maxLength={40}
          aria-invalid={employeeCodeCheck.checked && !employeeCodeCheck.available ? 'true' : undefined}
          style={
            employeeCodeCheck.checked
              ? { borderColor: employeeCodeCheck.available ? '#16a34a' : '#dc2626' }
              : undefined
          }
          onChange={(e) => setForm({ ...form, employeeCode: e.target.value.toUpperCase() })}
          placeholder="Để trống tự đánh số hoặc nhập mã riêng"
        />
        {employeeCodeCheck.checking ? (
          <small style={{ display: 'block', marginTop: 3, fontSize: 12, color: '#475569' }}>Đang kiểm tra mã...</small>
        ) : employeeCodeCheck.checked ? (
          <small
            role={employeeCodeCheck.available ? undefined : 'alert'}
            style={{
              display: 'block',
              marginTop: 3,
              fontSize: 12,
              fontWeight: 700,
              color: employeeCodeCheck.available ? '#15803d' : '#b91c1c'
            }}
          >
            {employeeCodeCheck.available ? '✓ ' : ''}
            {employeeCodeCheck.message}
          </small>
        ) : null}
      </label>

      {!editingEmployee && form.accountMode === 'create_new' && (
        <>
          <label>
            Tên đăng nhập *
            <input
              value={form.accountUsername}
              style={
                usernameCheck.checked
                  ? { borderColor: usernameCheck.available ? '#16a34a' : '#dc2626' }
                  : undefined
              }
              onChange={(e) => setForm({ ...form, accountUsername: e.target.value.trim(), usernameTouched: true })}
              placeholder="Tự điền theo SĐT hoặc VD: gv.hoa"
            />
            {usernameCheck.checked && (
              <small
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  flexWrap: 'wrap',
                  marginTop: 3,
                  fontSize: 12,
                  fontWeight: 700,
                  color: usernameCheck.available ? '#15803d' : '#b91c1c'
                }}
              >
                <span>{usernameCheck.available ? '✓ Có thể dùng tên đăng nhập này' : usernameCheck.message}</span>
                {!usernameCheck.available && usernameCheck.suggestedUsername && (
                  <button
                    type="button"
                    data-no-progress="true"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        accountUsername: usernameCheck.suggestedUsername,
                        usernameTouched: true
                      }))
                    }
                    style={{
                      padding: '1px 8px',
                      borderRadius: 999,
                      border: '1px solid #16a34a',
                      background: '#f0fdf4',
                      color: '#15803d',
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    Dùng @{usernameCheck.suggestedUsername}
                  </button>
                )}
              </small>
            )}
          </label>

          <label>
            Mật khẩu khởi tạo *
            <div className="hr-pw-inline-wrap">
              <div className="hr-pw-inline-field">
                <input
                  type={showInitialPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={form.accountPassword}
                  onChange={(e) => setForm({ ...form, accountPassword: e.target.value })}
                  placeholder="Tối thiểu 6 ký tự"
                  required
                />
                <button
                  type="button"
                  data-no-progress="true"
                  className="hr-pw-eye-btn"
                  onClick={() => setShowInitialPassword((v) => !v)}
                  aria-label={showInitialPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  title={showInitialPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  <Icon name={showInitialPassword ? 'eyeOff' : 'eye'} size={16} />
                </button>
              </div>
              <button
                type="button"
                data-no-progress="true"
                className="button button-secondary"
                onClick={() => {
                  setForm((prev) => ({ ...prev, accountPassword: generateInitialStaffPassword() }));
                  setShowInitialPassword(true);
                }}
                style={{ minHeight: 38, padding: '0 10px', fontSize: 12.2, whiteSpace: 'nowrap' }}
                title="Sinh mật khẩu mạnh ngẫu nhiên"
              >
                Tạo mạnh
              </button>
            </div>
          </label>
        </>
      )}

      {(editingEmployee || form.accountMode === 'link_existing') && (
        <label className="form-wide">
          Tài khoản đăng nhập liên kết
          <select value={form.userId} onChange={(e) => chooseStaffAccount(e.target.value)}>
            <option value="">Chưa liên kết tài khoản</option>
            {staffAccounts.map((account) => {
              const unavailable = Boolean(
                account.employeeProfile && String(account.employeeProfile._id) !== String(editingEmployee?._id)
              );
              return (
                <option key={account._id} value={account._id} disabled={unavailable}>
                  {account.profile?.fullName || account.username} · @{account.username} ·{' '}
                  {roleText[account.role] || account.role}
                  {unavailable ? ' (đã gán)' : ''}
                </option>
              );
            })}
          </select>
        </label>
      )}

      <EmployeeOptionalIdentityDrawer editingEmployee={editingEmployee} form={form} setForm={setForm} />
    </div>
  );
}
