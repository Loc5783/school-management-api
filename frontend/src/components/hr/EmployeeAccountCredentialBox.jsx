/**
 * @fileoverview Khung Quản lý Tên tài khoản đăng nhập & Đặt lại Mật khẩu ngay trong Modal Sửa Nhân sự (`EmployeeAccountCredentialBox`).
 *
 * Mục đích nghiệp vụ (theo Điều 1.3 & 2 `AGENTS.md` — component con độc lập <= 350 dòng):
 * - Cho phép Quản trị trường (`admin`) và Nhân sự (`hr`) đổi trực tiếp **Tên tài khoản (`@username`)**
 *   và/hoặc **Đặt lại mật khẩu mới** cho nhân sự khi nhân sự quên mật khẩu hoặc cần đổi tên đăng nhập,
 *   kèm kiểm tra trùng toàn hệ thống theo thời gian thực (`checkAccountAvailability`).
 * - Trường hợp nhân sự chưa có tài khoản đăng nhập, cho phép bật cấp mới tài khoản ngay khi cập nhật hồ sơ.
 */

import { useEffect, useRef, useState } from 'react';
import Icon from '../Icon';
import { checkAccountAvailability } from '../../api/systemUsers';
import { MIN_PASSWORD_LENGTH, validatePasswordPolicy } from '../../utils/passwordPolicy';

/**
 * Hiển thị hộp quản lý thông tin đăng nhập của nhân sự đang chỉnh sửa trong phân hệ HR.
 *
 * @param {Object} props
 * @param {Object} props.editingEmployee - Hồ sơ nhân sự đang mở chỉnh sửa
 * @param {Object} props.form - State biểu mẫu nhân sự
 * @param {Function} props.setForm - Hàm cập nhật state biểu mẫu
 * @param {string} props.viewerRole - Vai trò người đang đăng nhập (`admin` | `hr`)
 * @param {Array<Object>} props.staffAccounts - Danh sách tài khoản nhân sự trong trường
 * @param {Function} props.chooseStaffAccount - Hàm đổi liên kết tài khoản có sẵn
 * @param {Object} props.roleText - Bản đồ nhãn vai trò hiển thị
 * @param {Function} props.generateInitialStaffPassword - Hàm sinh mật khẩu mạnh ngẫu nhiên
 */
export default function EmployeeAccountCredentialBox({
  editingEmployee,
  form,
  setForm,
  viewerRole,
  staffAccounts = [],
  chooseStaffAccount,
  roleText = {},
  generateInitialStaffPassword
}) {
  const [showResetPwd, setShowResetPwd] = useState(false);
  const [liveUserCheck, setLiveUserCheck] = useState({
    checking: false,
    checked: false,
    available: true,
    message: '',
    suggestedUsername: ''
  });
  const reqSeqRef = useRef(0);

  const populatedAcc =
    editingEmployee?.userId && typeof editingEmployee.userId === 'object' ? editingEmployee.userId : null;
  const linkedAccount =
    staffAccounts.find((a) => String(a._id) === String(form.userId)) ||
    (populatedAcc && String(populatedAcc._id) === String(form.userId) ? populatedAcc : null);

  const currentLinkedUsername = linkedAccount?.username || '';
  const targetPos = editingEmployee?.position || linkedAccount?.employeeInfo?.position || '';
  const isProtectedFromHr =
    viewerRole === 'hr' &&
    linkedAccount &&
    (linkedAccount.role === 'admin' ||
      (linkedAccount.role === 'principal' && targetPos !== 'vice_principal'));

  const isCreatingNewOnEdit = !form.userId && Boolean(form.createAccountOnEdit);
  const typedUsername = String(form.accountUsername || '').trim().replace(/^@+/, '');
  const isUsernameChanged = Boolean(
    typedUsername &&
      (isCreatingNewOnEdit || (linkedAccount && typedUsername !== currentLinkedUsername))
  );

  useEffect(() => {
    const seq = ++reqSeqRef.current;
    if (!isUsernameChanged || typedUsername.length < 3) {
      const t = window.setTimeout(() => {
        setLiveUserCheck({ checking: false, checked: false, available: true, message: '', suggestedUsername: '' });
      }, 0);
      return () => window.clearTimeout(t);
    }

    const timer = window.setTimeout(async () => {
      setLiveUserCheck((prev) => ({ ...prev, checking: true }));
      try {
        const res = await checkAccountAvailability({
          username: typedUsername,
          ...(linkedAccount?._id ? { excludeId: linkedAccount._id } : {}),
          ...(editingEmployee?._id ? { excludeEmployeeId: editingEmployee._id } : {})
        });
        if (seq !== reqSeqRef.current) return;
        const u = res.data?.data?.username || {};
        setLiveUserCheck({
          checking: false,
          checked: Boolean(u.checked),
          available: u.available !== false,
          message: u.message || '',
          suggestedUsername: u.suggestedUsername || ''
        });
      } catch {
        if (seq !== reqSeqRef.current) return;
        setLiveUserCheck({ checking: false, checked: false, available: true, message: '', suggestedUsername: '' });
      }
    }, 300);

    return () => window.clearTimeout(timer);
  }, [isUsernameChanged, typedUsername, linkedAccount?._id, editingEmployee?._id]);

  const pwdPolicy = form.accountPassword
    ? validatePasswordPolicy(form.accountPassword, {
        username: typedUsername || currentLinkedUsername,
        email: form.email || ''
      })
    : { isValid: true, message: '' };

  return (
    <div
      className="form-wide"
      style={{
        padding: '14px 16px',
        borderRadius: 13,
        border: '1.5px solid #D8CEB2',
        background: '#FAF5E6',
        display: 'grid',
        gap: 12
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <strong style={{ fontSize: 13.5, color: '#165B2B', display: 'block' }}>
            Tài khoản đăng nhập &amp; Hỗ trợ đổi tên TK / mật khẩu
          </strong>
          <small style={{ fontSize: 12.2, color: '#475569' }}>
            {linkedAccount
              ? `Đang gắn tài khoản @${currentLinkedUsername} — có thể đổi tên tài khoản hoặc cấp lại mật khẩu khi nhân sự quên.`
              : 'Nhân sự này chưa gắn tài khoản đăng nhập. Bạn có thể chọn tài khoản sẵn có hoặc cấp mới ngay bên dưới.'}
          </small>
        </div>

        {!linkedAccount && (
          <button
            type="button"
            data-no-progress="true"
            className={`button ${isCreatingNewOnEdit ? 'button-secondary' : 'button-primary'}`}
            style={{ minHeight: 34, padding: '0 12px', fontSize: 12.3 }}
            onClick={() =>
              setForm((prev) => ({
                ...prev,
                createAccountOnEdit: !prev.createAccountOnEdit,
                accountUsername: !prev.createAccountOnEdit
                  ? (prev.accountUsername || String(prev.phone || '').replace(/\D/g, ''))
                  : '',
                accountPassword: !prev.createAccountOnEdit ? generateInitialStaffPassword() : ''
              }))
            }
          >
            {isCreatingNewOnEdit ? 'Chuyển sang gắn TK có sẵn' : '+ Cấp mới tài khoản ngay'}
          </button>
        )}
      </div>

      {!isCreatingNewOnEdit && (
        <label style={{ margin: 0 }}>
          Tài khoản đăng nhập liên kết
          <select
            value={form.userId}
            disabled={isProtectedFromHr}
            onChange={(e) => chooseStaffAccount(e.target.value)}
          >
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

      {isProtectedFromHr ? (
        <small style={{ color: '#92400E', fontWeight: 600, fontSize: 12.3 }}>
          Tài khoản Lãnh đạo / Quản trị trường chỉ do Quản trị trường hoặc SuperAdmin thay đổi thông tin đăng nhập.
        </small>
      ) : (linkedAccount || isCreatingNewOnEdit) && (
        <div className="student-form-grid" style={{ marginTop: 2 }}>
          <label style={{ margin: 0 }}>
            {isCreatingNewOnEdit ? 'Tên đăng nhập mới (@username) *' : 'Tên đăng nhập (@username)'}
            <input
              value={form.accountUsername}
              required={isCreatingNewOnEdit}
              minLength={3}
              maxLength={50}
              autoComplete="off"
              style={
                liveUserCheck.checked
                  ? { borderColor: liveUserCheck.available ? '#16a34a' : '#dc2626', background: '#FFFDF9' }
                  : { background: '#FFFDF9' }
              }
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  accountUsername: e.target.value.replace(/\s+/g, ''),
                  usernameTouched: true
                }))
              }
              placeholder={currentLinkedUsername || 'VD: gv.phuongthao'}
            />
            {liveUserCheck.checking ? (
              <small style={{ display: 'block', marginTop: 3, fontSize: 12, color: '#475569' }}>
                Đang kiểm tra trùng trên toàn hệ thống...
              </small>
            ) : liveUserCheck.checked ? (
              <small
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  flexWrap: 'wrap',
                  marginTop: 3,
                  fontSize: 12,
                  fontWeight: 700,
                  color: liveUserCheck.available ? '#15803d' : '#b91c1c'
                }}
              >
                <span>{liveUserCheck.available ? '✓ Tên đăng nhập hợp lệ, duy nhất toàn hệ thống' : liveUserCheck.message}</span>
                {!liveUserCheck.available && liveUserCheck.suggestedUsername && (
                  <button
                    type="button"
                    data-no-progress="true"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        accountUsername: liveUserCheck.suggestedUsername,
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
                    Dùng @{liveUserCheck.suggestedUsername}
                  </button>
                )}
              </small>
            ) : null}
          </label>

          <label style={{ margin: 0 }}>
            {isCreatingNewOnEdit
              ? `Mật khẩu khởi tạo (>= ${MIN_PASSWORD_LENGTH} ký tự) *`
              : 'Đặt lại mật khẩu mới (để trống nếu giữ nguyên)'}
            <div className="hr-pw-inline-wrap">
              <div className="hr-pw-inline-field">
                <input
                  type={showResetPwd ? 'text' : 'password'}
                  autoComplete="new-password"
                  required={isCreatingNewOnEdit}
                  minLength={form.accountPassword ? MIN_PASSWORD_LENGTH : 0}
                  value={form.accountPassword}
                  style={{ background: '#FFFDF9' }}
                  onChange={(e) => setForm((prev) => ({ ...prev, accountPassword: e.target.value }))}
                  placeholder={
                    isCreatingNewOnEdit
                      ? `Tối thiểu ${MIN_PASSWORD_LENGTH} ký tự`
                      : 'Nhập mật khẩu mới nếu nhân sự quên'
                  }
                />
                <button
                  type="button"
                  data-no-progress="true"
                  className="hr-pw-eye-btn"
                  onClick={() => setShowResetPwd((v) => !v)}
                  aria-label={showResetPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  <Icon name={showResetPwd ? 'eyeOff' : 'eye'} size={16} />
                </button>
              </div>
              <button
                type="button"
                data-no-progress="true"
                className="button button-secondary"
                onClick={() => {
                  setForm((prev) => ({ ...prev, accountPassword: generateInitialStaffPassword() }));
                  setShowResetPwd(true);
                }}
                style={{ minHeight: 38, padding: '0 10px', fontSize: 12.2, whiteSpace: 'nowrap' }}
                title="Sinh mật khẩu tạm ngẫu nhiên an toàn"
              >
                Tạo mật khẩu
              </button>
            </div>
            {form.accountPassword && !pwdPolicy.isValid && (
              <small style={{ display: 'block', marginTop: 3, fontSize: 12, fontWeight: 700, color: '#b91c1c' }}>
                {pwdPolicy.message}
              </small>
            )}
          </label>
        </div>
      )}
    </div>
  );
}
