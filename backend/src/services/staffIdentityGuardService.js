'use strict';

/**
 * @fileoverview Dịch vụ Bảo vệ Định danh Duy nhất Toàn Hệ thống cho Tài khoản & Nhân sự (`staffIdentityGuardService`).
 *
 * Đảm bảo trên toàn bộ nền tảng SaaS Đa Trường (`User` + `PlatformAdmin` + `Employee`):
 * 1. `username` (Tên đăng nhập): Duy nhất tuyệt đối trên mọi trường (không phân biệt hoa/thường), định dạng chặt chẽ.
 * 2. `email` (Email nhân sự / tài khoản): Duy nhất tuyệt đối trên mọi trường (`User.profile.email`, `PlatformAdmin.email`, `Employee.email`).
 * 3. `staffPhone` (Số điện thoại nhân viên): Duy nhất tuyệt đối giữa mọi nhân sự & tài khoản nội bộ trên toàn hệ thống
 *    (`User` có `role !== 'parent'`, `User.username` dạng SĐT và `Employee.phone`), chuẩn hóa đầu số `+84` -> `0`.
 * 4. Cách ly thông tin Multi-Tenant: Khi trùng với trường khác, chỉ báo đã tồn tại trên hệ thống, tuyệt đối không lộ tên trường hay PII.
 */

const mongoose = require('mongoose');
const User = require('../models/zone1_system/User');
const PlatformAdmin = require('../models/zone1_system/PlatformAdmin');
const Employee = require('../models/zone2_hr/Employee');
const {
  EMAIL_PATTERN,
  escapeRegex,
  normalizeLoginUsername,
  normalizeAccountEmail,
  checkAccountIdentityConflict
} = require('./accountIdentityService');
const { validateVietnamesePhoneStrict } = require('../utils/vietnamInputValidators');

const STRICT_USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,50}$/;
const RESERVED_USERNAMES = new Set([
  'superadmin',
  'platform_admin',
  'system',
  'root',
  'null',
  'undefined',
  'api',
  'webhook',
  'localhost'
]);

/**
 * Chuẩn hóa số điện thoại Việt Nam về chuỗi chữ số chuẩn đầu `0` (VD: `+84 912.345.678` -> `0912345678`).
 *
 * @param {unknown} rawPhone
 * @returns {string}
 */
const normalizeStaffPhoneCanonical = (rawPhone) => {
  if (typeof rawPhone !== 'string' && typeof rawPhone !== 'number') return '';
  const trimmed = String(rawPhone).trim();
  if (!trimmed) return '';
  let digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('84') && (digits.length === 11 || digits.length === 12)) {
    digits = `0${digits.slice(2)}`;
  }
  return digits;
};

/**
 * Sinh biểu thức chính quy khớp mọi cách gõ khoảng trắng/dấu chấm/gạch/+84 của cùng một số điện thoại.
 *
 * @param {string} canonicalDigits - Chuỗi số đã chuẩn hóa (VD: `0912345678`)
 * @returns {RegExp|null}
 */
const buildPhoneLooseMatchRegex = (canonicalDigits) => {
  if (!canonicalDigits || canonicalDigits.length < 8) return null;
  const tail = canonicalDigits.startsWith('0') ? canonicalDigits.slice(1) : canonicalDigits;
  const tailPattern = tail.split('').join('[\\s.\\-()]*');
  return new RegExp(`^(?:\\+?84|0)[\\s.\\-()]*${tailPattern}$`);
};

/**
 * Kiểm duyệt chặt chẽ định dạng `username` khi tạo mới hoặc đổi tên đăng nhập.
 *
 * @param {unknown} rawUsername
 * @param {{ allowReservedForSuperAdmin?: boolean }} [options]
 * @returns {{ valid: boolean, normalized: string, message: string }}
 */
const validateStrictUsername = (rawUsername, { allowReservedForSuperAdmin = false } = {}) => {
  const clean = normalizeLoginUsername(rawUsername, { stripLeadingAt: true });
  if (!clean) {
    return { valid: false, normalized: '', message: 'Vui lòng nhập tên đăng nhập.' };
  }
  if (clean.length < 3 || clean.length > 50) {
    return { valid: false, normalized: clean, message: 'Tên đăng nhập phải từ 3 đến 50 ký tự.' };
  }
  if (!STRICT_USERNAME_REGEX.test(clean)) {
    return {
      valid: false,
      normalized: clean,
      message: 'Tên đăng nhập chỉ gồm chữ cái không dấu (a–z), chữ số (0–9), dấu chấm (.), gạch ngang (-) hoặc gạch dưới (_).'
    };
  }
  if (/^[._-]|[._-]$/.test(clean) || /[._-]{2,}/.test(clean)) {
    return {
      valid: false,
      normalized: clean,
      message: 'Tên đăng nhập không được bắt đầu/kết thúc bằng dấu chấm, gạch hoặc lặp hai ký tự đặc biệt liên tiếp.'
    };
  }
  if (!allowReservedForSuperAdmin && RESERVED_USERNAMES.has(clean.toLowerCase())) {
    return {
      valid: false,
      normalized: clean,
      message: `Tên đăng nhập "${clean}" là từ khóa hệ thống được bảo lưu. Vui lòng chọn tên khác.`
    };
  }
  return { valid: true, normalized: clean, message: '' };
};

const extractTenantIdStr = (tenantFilter = {}) => {
  const raw = tenantFilter?.tenantId;
  if (!raw) return '';
  return mongoose.isValidObjectId(raw) ? String(raw) : '';
};

/**
 * Kiểm tra toàn diện xung đột `username`, `email` và `staffPhone` trên TOÀN BỘ HỆ THỐNG (`User` + `PlatformAdmin` + `Employee`).
 *
 * @param {Object} params
 * @param {Object} [params.tenantFilter={}] - Bộ lọc tenant hiện tại để phân biệt trùng nội bộ vs trùng chéo trường
 * @param {string} [params.username=''] - Tên tài khoản cần kiểm tra
 * @param {string} [params.email=''] - Email cần kiểm tra
 * @param {string} [params.staffPhone=''] - Số điện thoại nhân viên cần kiểm tra (bỏ trống nếu là phụ huynh)
 * @param {string|import('mongoose').Types.ObjectId|null} [params.excludeUserId=null] - Bỏ qua `User` đang chỉnh sửa
 * @param {string|import('mongoose').Types.ObjectId|null} [params.excludeEmployeeId=null] - Bỏ qua `Employee` đang chỉnh sửa
 * @param {string|import('mongoose').Types.ObjectId|null} [params.excludePlatformAdminId=null] - Bỏ qua `PlatformAdmin` đang sửa
 * @param {boolean} [params.ignoreParentEmailMatch=false] - Cho phép gộp con cùng trường cho phụ huynh
 * @param {import('mongoose').ClientSession|null} [params.session=null] - Phiên giao dịch MongoDB
 * @returns {Promise<Object>}
 */
const checkStaffGlobalIdentityConflict = async ({
  tenantFilter = {},
  username = '',
  email = '',
  staffPhone = '',
  excludeUserId = null,
  excludeEmployeeId = null,
  excludePlatformAdminId = null,
  ignoreParentEmailMatch = false,
  session = null
}) => {
  const currentTenantStr = extractTenantIdStr(tenantFilter);
  const cleanUsername = normalizeLoginUsername(username, { stripLeadingAt: true });
  const cleanEmail = normalizeAccountEmail(email);
  const canonicalPhone = normalizeStaffPhoneCanonical(staffPhone);

  let resolvedExcludeUserId =
    excludeUserId && mongoose.isValidObjectId(excludeUserId)
      ? new mongoose.Types.ObjectId(String(excludeUserId))
      : null;
  const resolvedExcludeEmpId =
    excludeEmployeeId && mongoose.isValidObjectId(excludeEmployeeId)
      ? new mongoose.Types.ObjectId(String(excludeEmployeeId))
      : null;

  // Nếu đang sửa hồ sơ Employee mà caller chưa truyền excludeUserId, tự tra userId liên kết của chính Employee đó
  if (resolvedExcludeEmpId && !resolvedExcludeUserId) {
    const empLinkQuery = Employee.findById(resolvedExcludeEmpId).select('userId').lean();
    const empLink = session ? await empLinkQuery.session(session) : await empLinkQuery;
    if (empLink?.userId && mongoose.isValidObjectId(empLink.userId)) {
      resolvedExcludeUserId = new mongoose.Types.ObjectId(String(empLink.userId));
    }
  }

  // Bước 1: Kiểm tra `username` và `email` trên bảng `User` + `PlatformAdmin` toàn hệ thống
  if (cleanUsername || cleanEmail) {
    const baseConflict = await checkAccountIdentityConflict({
      tenantFilter,
      username: cleanUsername,
      email: cleanEmail,
      excludeUserId: resolvedExcludeUserId,
      excludePlatformAdminId,
      ignoreParentEmailMatch,
      session
    });
    if (baseConflict.hasConflict) {
      return { ...baseConflict, phoneAvailable: true };
    }
  }

  // Bước 2: Kiểm tra `email` (hoặc `username` dạng email) trên bảng `Employee` của mọi trường (kể cả nhân sự chưa cấp User)
  const emailCandidates = [];
  if (cleanEmail) emailCandidates.push(cleanEmail);
  if (cleanUsername && EMAIL_PATTERN.test(cleanUsername)) emailCandidates.push(cleanUsername.toLowerCase());

  if (emailCandidates.length > 0) {
    const empEmailFilter = {
      email: { $in: emailCandidates.map((em) => new RegExp(`^${escapeRegex(em)}$`, 'i')) }
    };
    const ninEmpIds = [];
    if (resolvedExcludeEmpId) ninEmpIds.push(resolvedExcludeEmpId);
    if (ninEmpIds.length) empEmailFilter._id = { $nin: ninEmpIds };
    if (resolvedExcludeUserId) empEmailFilter.userId = { $ne: resolvedExcludeUserId };

    const empMailQuery = Employee.findOne(empEmailFilter)
      .select('_id tenantId employeeCode fullName email')
      .lean();
    const empMailDup = session ? await empMailQuery.session(session) : await empMailQuery;
    if (empMailDup) {
      const sameTenant = currentTenantStr && empMailDup.tenantId && String(empMailDup.tenantId) === currentTenantStr;
      const hitField = cleanEmail ? 'email' : 'username';
      return {
        hasConflict: true,
        field: hitField,
        code: hitField === 'email' ? 'DUPLICATE_EMAIL' : 'DUPLICATE_USERNAME',
        message: sameTenant
          ? `Địa chỉ Email "${empMailDup.email}" đã gắn với hồ sơ nhân sự ${empMailDup.fullName} (Mã NV: ${empMailDup.employeeCode}) trong trường.`
          : `Địa chỉ Email "${cleanEmail || cleanUsername}" đã được sử dụng cho nhân sự trên hệ thống. Vui lòng dùng Email khác.`,
        usernameAvailable: hitField !== 'username',
        emailAvailable: hitField !== 'email',
        phoneAvailable: true,
        conflictAccount: sameTenant
          ? { _id: empMailDup._id, username: empMailDup.employeeCode, role: 'employee', email: empMailDup.email }
          : { _id: null, username: '', role: 'external', email: cleanEmail }
      };
    }
  }

  // Bước 3: Kiểm tra Số điện thoại nhân viên (`staffPhone`) trên toàn hệ thống (`User` nhân sự + `Employee` mọi trường)
  const usernameAsDigits = cleanUsername && /^\d{9,12}$/.test(cleanUsername)
    ? normalizeStaffPhoneCanonical(cleanUsername)
    : '';
  const phoneDigitsToCheck = canonicalPhone || usernameAsDigits;

  if (phoneDigitsToCheck && phoneDigitsToCheck.length >= 9) {
    const phoneRegex = buildPhoneLooseMatchRegex(phoneDigitsToCheck);
    if (phoneRegex) {
      const userPhoneFilter = {
        ...(resolvedExcludeUserId ? { _id: { $ne: resolvedExcludeUserId } } : {}),
        $or: [
          { role: { $ne: 'parent' }, 'profile.phone': phoneRegex },
          { username: phoneDigitsToCheck }
        ]
      };
      const empPhoneFilter = {
        ...(resolvedExcludeEmpId ? { _id: { $ne: resolvedExcludeEmpId } } : {}),
        ...(resolvedExcludeUserId ? { userId: { $ne: resolvedExcludeUserId } } : {}),
        phone: phoneRegex
      };

      const uPhoneQuery = User.findOne(userPhoneFilter)
        .select('_id tenantId username role profile.phone profile.fullName')
        .lean();
      const ePhoneQuery = Employee.findOne(empPhoneFilter)
        .select('_id tenantId employeeCode fullName phone')
        .lean();
      const [uPhoneDup, ePhoneDup] = session
        ? [await uPhoneQuery.session(session), await ePhoneQuery.session(session)]
        : await Promise.all([uPhoneQuery, ePhoneQuery]);

      const hit = uPhoneDup || ePhoneDup;
      if (hit) {
        const sameTenant = currentTenantStr && hit.tenantId && String(hit.tenantId) === currentTenantStr;
        const isPhoneOnUsernameOnly = !canonicalPhone && Boolean(usernameAsDigits);
        const field = isPhoneOnUsernameOnly ? 'username' : 'phone';
        const code = isPhoneOnUsernameOnly ? 'DUPLICATE_USERNAME' : 'DUPLICATE_STAFF_PHONE';
        const displayPhone = staffPhone ? String(staffPhone).trim() : phoneDigitsToCheck;
        const sameSchoolOwner = uPhoneDup
          ? `@${uPhoneDup.username} (${uPhoneDup.profile?.fullName || uPhoneDup.role})`
          : `${ePhoneDup.fullName} (Mã NV: ${ePhoneDup.employeeCode})`;

        return {
          hasConflict: true,
          field,
          code,
          message: sameTenant
            ? `Số điện thoại nhân sự "${displayPhone}" đã gắn với ${sameSchoolOwner} trong trường. Vui lòng kiểm tra lại.`
            : `Số điện thoại nhân sự "${displayPhone}" đã được đăng ký trên hệ thống. Mỗi nhân sự sử dụng một số điện thoại riêng biệt.`,
          usernameAvailable: field !== 'username',
          emailAvailable: true,
          phoneAvailable: field !== 'phone',
          conflictAccount: sameTenant
            ? { _id: hit._id, username: uPhoneDup?.username || ePhoneDup?.employeeCode || '', role: uPhoneDup?.role || 'employee' }
            : { _id: null, username: '', role: 'external' }
        };
      }
    }
  }

  return {
    hasConflict: false,
    field: null,
    code: null,
    message: '',
    usernameAvailable: true,
    emailAvailable: true,
    phoneAvailable: true,
    conflictAccount: null
  };
};

/**
 * Kiểm tra trực tuyến tính hợp lệ và duy nhất của Số điện thoại nhân sự cho các API `/check-availability`.
 *
 * @param {Object} params
 * @param {string} [params.rawPhone='']
 * @param {Object} [params.tenantFilter={}]
 * @param {string|null} [params.excludeUserId=null]
 * @param {string|null} [params.excludeEmployeeId=null]
 * @returns {Promise<Object>}
 */
const checkStaffPhoneLiveAvailability = async ({
  rawPhone = '',
  tenantFilter = {},
  excludeUserId = null,
  excludeEmployeeId = null
}) => {
  const trimmed = typeof rawPhone === 'string' ? rawPhone.trim() : '';
  if (!trimmed) {
    return { value: '', checked: false, validFormat: true, available: true, message: '' };
  }
  const phoneValid = validateVietnamesePhoneStrict(trimmed, { fieldLabel: 'Số điện thoại nhân sự' });
  if (!phoneValid.valid) {
    return {
      value: trimmed,
      checked: true,
      validFormat: false,
      available: false,
      message: phoneValid.message
    };
  }
  const conflict = await checkStaffGlobalIdentityConflict({
    tenantFilter,
    staffPhone: phoneValid.cleaned,
    excludeUserId,
    excludeEmployeeId
  });
  return {
    value: phoneValid.cleaned,
    checked: true,
    validFormat: true,
    available: !conflict.hasConflict,
    message: conflict.hasConflict
      ? conflict.message
      : 'Số điện thoại hợp lệ, chưa trùng với nhân sự nào trên hệ thống'
  };
};

module.exports = {
  STRICT_USERNAME_REGEX,
  normalizeStaffPhoneCanonical,
  buildPhoneLooseMatchRegex,
  validateStrictUsername,
  checkStaffGlobalIdentityConflict,
  checkStaffPhoneLiveAvailability
};
