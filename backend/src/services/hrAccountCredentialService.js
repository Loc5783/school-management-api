'use strict';

/**
 * @fileoverview Dịch vụ Quản lý & Cập nhật Thông tin Đăng nhập Nhân sự từ Phân hệ HR (`hrAccountCredentialService`).
 *
 * Đảm nhận (tuân thủ Điều 1.3 & 2 `AGENTS.md` — tách khỏi `hrController.js`, <= 350 dòng):
 * 1. Rà soát chống trùng toàn hệ thống cho `username`, `email` và `phone` của nhân viên khi tạo mới hoặc cập nhật hồ sơ HR.
 * 2. Cho phép Quản trị trường (`admin`) và Nhân sự (`hr`) đổi trực tiếp **Tên tài khoản (`username`)** và/hoặc
 *    **Đặt lại mật khẩu (`password`)** cho nhân viên ngay trong biểu mẫu Sửa Hồ sơ Nhân sự (`/hr`),
 *    hoặc cấp mới tài khoản đăng nhập cho nhân sự chưa có tài khoản.
 * 3. Đảm bảo phân quyền chặt chẽ: HR không thể đổi tên tài khoản hay đặt lại mật khẩu của Quản trị trường (`admin`)
 *    hoặc Hiệu trưởng (`principal`). Mọi thay đổi đều tăng `authVersion`, cập nhật `handoverSlip` và ghi `AuditLog`.
 */

const User = require('../models/zone1_system/User');
const AuditLog = require('../models/zone1_system/AuditLog');
const { hashPassword } = require('../utils/passwordHash');
const { validatePasswordPolicy, generateSecureTemporaryPassword } = require('../utils/passwordPolicy');
const { encryptHandoverPassword } = require('../utils/handoverCredentialCrypto');
const { normalizeAccountEmail } = require('./accountIdentityService');
const {
  validateStrictUsername,
  checkStaffGlobalIdentityConflict
} = require('./staffIdentityGuardService');

const ALLOWED_STAFF_ACCOUNT_ROLES = ['principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'];
const MAIN_CAMPUS_CODE = 'CS-CHINH';

const httpError = (message, statusCode = 400, extra = {}) =>
  Object.assign(new Error(message), { statusCode, ...extra });

/**
 * Kiểm tra thẩm quyền của người thao tác (`admin` / `hr`) trước khi đổi `username` hoặc `password` của tài khoản mục tiêu.
 *
 * @param {Object} actor - Bản ghi `User` đang đăng nhập
 * @param {Object} targetUser - Bản ghi `User` được liên kết với hồ sơ nhân sự
 * @param {Object|null} employee - Hồ sơ `Employee` hiện tại
 */
const assertHrCanModifyLinkedCredentials = (actor, targetUser, employee = null) => {
  if (!actor || !['admin', 'hr'].includes(actor.role)) {
    throw httpError('Bạn không có quyền thay đổi thông tin tài khoản đăng nhập của nhân sự.', 403);
  }
  if (targetUser.role === 'admin') {
    if (actor.role === 'hr') {
      throw httpError('Nhân sự (HR) không có quyền đổi tên đăng nhập hoặc mật khẩu của Quản trị trường.', 403);
    }
    if (targetUser.campusScope !== 'campus') {
      throw httpError('Vui lòng liên hệ Quản trị Hệ thống (SuperAdmin) để đổi thông tin tài khoản Quản trị trường gốc.', 409);
    }
  }
  if (actor.role === 'hr' && targetUser.role === 'principal') {
    const pos = employee?.position || targetUser.employeeInfo?.position || 'principal';
    if (pos !== 'vice_principal') {
      throw httpError('Nhân sự (HR) không có quyền đổi tên tài khoản hoặc mật khẩu của Hiệu trưởng.', 403);
    }
  }
};

/**
 * Kiểm tra chống trùng toàn hệ thống (`username`, `email`, `phone`) khi tạo mới nhân sự (`createEmployee`).
 *
 * @param {Object} params
 * @param {string} [params.accountUsername='']
 * @param {string} [params.email='']
 * @param {string} [params.phone='']
 * @param {Object} [params.tenantFilter={}]
 * @param {Object|null} [params.linkedUser=null]
 * @param {import('mongoose').ClientSession|null} [params.session=null]
 * @returns {Promise<void>}
 */
const assertNewEmployeeGlobalIdentityUnique = async ({
  accountUsername = '',
  email = '',
  phone = '',
  tenantFilter = {},
  linkedUser = null,
  session = null
}) => {
  if (accountUsername) {
    const uCheck = validateStrictUsername(accountUsername);
    if (!uCheck.valid) {
      throw httpError(uCheck.message, 422, { field: 'username' });
    }
  }
  const conflict = await checkStaffGlobalIdentityConflict({
    tenantFilter,
    username: accountUsername,
    email,
    staffPhone: phone,
    excludeUserId: linkedUser?._id || null,
    session
  });
  if (conflict.hasConflict) {
    throw httpError(conflict.message, 409, { code: conflict.code, field: conflict.field });
  }
};

/**
 * Xử lý kiểm tra trùng toàn cục (`email`, `phone`, `username`) và cập nhật/khởi tạo thông tin đăng nhập
 * ngay trong giao dịch `updateEmployee` của phân hệ HR.
 *
 * @param {Object} params
 * @param {Object} params.currentActor - Người thực hiện (`admin` hoặc `hr`)
 * @param {Object} params.currentEmployee - Hồ sơ `Employee` trước khi sửa
 * @param {Object} params.nextData - Dữ liệu `Employee` sau khi gộp các trường thay đổi
 * @param {Object|null} params.linkedUser - Tài khoản `User` đang gắn với hồ sơ nhân sự (nếu có)
 * @param {Object} params.body - Payload gửi từ client (`accountUsername`, `accountPassword`, `createAccount`, `accountRole`)
 * @param {{ code: string, name: string }} params.resolvedCampus - Phân hiệu hợp lệ của nhân sự
 * @param {Object} params.tenantFilter - Bộ lọc `{ tenantId }`
 * @param {import('mongoose').ClientSession|null} [params.session=null] - Phiên giao dịch MongoDB
 * @returns {Promise<{ linkedUser: Object|null, credentialHandover: Object|null }>}
 */
const syncAndUpdateEmployeeCredentialsInHr = async ({
  currentActor,
  currentEmployee,
  nextData,
  linkedUser,
  body = {},
  resolvedCampus,
  tenantFilter = {},
  session = null
}) => {
  const hasUsernameInput = typeof body.accountUsername === 'string' && body.accountUsername.trim() !== '';
  const requestedUsername = hasUsernameInput ? body.accountUsername.trim() : '';
  const hasPasswordInput = typeof body.accountPassword === 'string' && body.accountPassword.trim() !== '';
  const requestedPassword = hasPasswordInput ? body.accountPassword.trim() : '';
  const wantsCreateNewAccount = !linkedUser && body.createAccount === true;

  if (requestedUsername) {
    const uCheck = validateStrictUsername(requestedUsername);
    if (!uCheck.valid) {
      throw httpError(uCheck.message, 422, { field: 'username' });
    }
  }

  // Bước 1: Luôn kiểm tra chống trùng toàn hệ thống cho SĐT nhân viên, Email nhân viên và Tên đăng nhập mới (nếu có)
  const effectiveUsernameToCheck =
    wantsCreateNewAccount
      ? requestedUsername
      : (linkedUser && requestedUsername && requestedUsername !== linkedUser.username ? requestedUsername : '');

  const identityConflict = await checkStaffGlobalIdentityConflict({
    tenantFilter,
    username: effectiveUsernameToCheck,
    email: nextData.email || '',
    staffPhone: nextData.phone || '',
    excludeUserId: linkedUser?._id || null,
    excludeEmployeeId: currentEmployee._id,
    session
  });
  if (identityConflict.hasConflict) {
    throw httpError(identityConflict.message, 409, {
      code: identityConflict.code,
      field: identityConflict.field
    });
  }

  const targetTenantId = currentEmployee.tenantId || tenantFilter.tenantId || null;

  // Bước 2: Trường hợp nhân sự chưa có tài khoản và HR/Admin bật "Cấp mới tài khoản đăng nhập" ngay khi sửa hồ sơ
  if (wantsCreateNewAccount) {
    if (!requestedUsername) {
      throw httpError('Vui lòng nhập Tên đăng nhập để cấp tài khoản cho nhân sự.', 422, { field: 'username' });
    }
    const cleanUsername = validateStrictUsername(requestedUsername).normalized;
    const rawPass = requestedPassword || generateSecureTemporaryPassword(12);
    const pwdCheck = validatePasswordPolicy(rawPass, {
      username: cleanUsername,
      email: nextData.email || ''
    });
    if (!pwdCheck.isValid) {
      throw httpError(pwdCheck.message, 422, { field: 'password' });
    }

    const requestedRole = typeof body.accountRole === 'string' && body.accountRole.trim()
      ? body.accountRole.trim()
      : String(nextData.payrollRole || 'teacher').trim();
    if (!ALLOWED_STAFF_ACCOUNT_ROLES.includes(requestedRole)) {
      throw httpError('Vai trò tài khoản đăng nhập không hợp lệ.', 422);
    }
    if (currentActor.role === 'hr' && requestedRole === 'principal' && nextData.position !== 'vice_principal') {
      throw httpError('Nhân sự (HR) không có quyền cấp tài khoản Hiệu trưởng.', 403);
    }

    const passwordHash = await hashPassword(rawPass);
    const cleanEmail = normalizeAccountEmail(nextData.email);
    const actorFullName = currentActor.profile?.fullName || currentActor.username || 'Nhân sự';
    const [createdUser] = await User.create(
      [
        {
          tenantId: targetTenantId,
          username: cleanUsername,
          passwordHash,
          role: requestedRole,
          permissions: [],
          campusScope: resolvedCampus?.code && resolvedCampus.code !== MAIN_CAMPUS_CODE ? 'campus' : '',
          employeeInfo: {
            employeeId: nextData.employeeCode || currentEmployee.employeeCode,
            position: nextData.position || currentEmployee.position,
            campus: resolvedCampus?.name || currentEmployee.campus || 'Cơ sở chính',
            campusCode: resolvedCampus?.code || currentEmployee.campusCode || MAIN_CAMPUS_CODE
          },
          profile: {
            fullName: String(nextData.fullName || cleanUsername).trim(),
            phone: String(nextData.phone || '').trim(),
            email: cleanEmail
          },
          handoverSlip: {
            issuedAt: new Date(),
            issuedBy: currentActor._id,
            issuedByName: actorFullName,
            issueType: 'new_account',
            encryptedPassword: encryptHandoverPassword(targetTenantId, rawPass),
            deliveredAt: null,
            deliveredByName: '',
            passwordChangedByUser: false
          },
          status: nextData.status === 'resigned' ? 'inactive' : 'active',
          authVersion: 0
        }
      ],
      session ? { session } : {}
    );

    await AuditLog.create(
      [
        {
          ...(targetTenantId ? { tenantId: targetTenantId } : {}),
          actorId: currentActor._id,
          actorUsername: currentActor.username,
          action: 'INTERNAL_ACCOUNT_CREATED',
          targetType: 'User',
          targetId: createdUser._id,
          after: {
            username: createdUser.username,
            role: createdUser.role,
            employeeCode: nextData.employeeCode || currentEmployee.employeeCode
          }
        }
      ],
      session ? { session } : {}
    );

    return {
      linkedUser: createdUser,
      credentialHandover: {
        action: 'created',
        username: createdUser.username,
        temporaryPassword: rawPass,
        fullName: nextData.fullName || currentEmployee.fullName
      }
    };
  }

  // Bước 3: Trường hợp nhân sự ĐÃ có tài khoản liên kết và Admin/HR đổi `username` hoặc đặt lại `password`
  if (linkedUser && (effectiveUsernameToCheck || hasPasswordInput)) {
    assertHrCanModifyLinkedCredentials(currentActor, linkedUser, currentEmployee);

    const prevUsername = linkedUser.username;
    const nextUsername = effectiveUsernameToCheck
      ? validateStrictUsername(effectiveUsernameToCheck).normalized
      : linkedUser.username;

    if (hasPasswordInput) {
      if (String(linkedUser._id) === String(currentActor._id)) {
        throw httpError('Vui lòng đổi mật khẩu của chính bạn tại mục Hồ sơ cá nhân.', 409);
      }
      const pwdCheck = validatePasswordPolicy(requestedPassword, {
        username: nextUsername,
        email: nextData.email || linkedUser.profile?.email || ''
      });
      if (!pwdCheck.isValid) {
        throw httpError(pwdCheck.message, 422, { field: 'password' });
      }
      linkedUser.passwordHash = await hashPassword(requestedPassword);
      linkedUser.handoverSlip = {
        issuedAt: new Date(),
        issuedBy: currentActor._id,
        issuedByName: currentActor.profile?.fullName || currentActor.username || 'Nhân sự',
        issueType: 'password_reset',
        encryptedPassword: encryptHandoverPassword(targetTenantId, requestedPassword),
        deliveredAt: null,
        deliveredByName: '',
        passwordChangedByUser: false
      };
    }

    linkedUser.username = nextUsername;
    linkedUser.authVersion = (linkedUser.authVersion || 0) + 1;
    await linkedUser.save(session ? { session } : {});

    await AuditLog.create(
      [
        {
          ...(targetTenantId ? { tenantId: targetTenantId } : {}),
          actorId: currentActor._id,
          actorUsername: currentActor.username,
          action: 'USER_CREDENTIALS_UPDATED',
          targetType: 'User',
          targetId: linkedUser._id,
          before: { username: prevUsername },
          after: {
            username: nextUsername,
            passwordReset: hasPasswordInput,
            authVersion: linkedUser.authVersion
          },
          reason: 'Cập nhật tên đăng nhập / đặt lại mật khẩu từ Hồ sơ Nhân sự'
        }
      ],
      session ? { session } : {}
    );

    return {
      linkedUser,
      credentialHandover: {
        action: hasPasswordInput && nextUsername !== prevUsername
          ? 'renamed_and_reset'
          : (hasPasswordInput ? 'password_reset' : 'renamed'),
        previousUsername: prevUsername,
        username: nextUsername,
        temporaryPassword: hasPasswordInput ? requestedPassword : null,
        fullName: nextData.fullName || currentEmployee.fullName
      }
    };
  }

  return { linkedUser, credentialHandover: null };
};

module.exports = {
  assertHrCanModifyLinkedCredentials,
  assertNewEmployeeGlobalIdentityUnique,
  syncAndUpdateEmployeeCredentialsInHr
};
