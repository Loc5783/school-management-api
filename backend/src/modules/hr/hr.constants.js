'use strict';

/**
 * @fileoverview Quy tắc phân tách Tài khoản Quản trị Vận hành Trường (`admin`) và Tài khoản Nhân sự (`hr.constants.js`).
 *
 * Quy tắc nghiệp vụ cốt lõi:
 * - Tài khoản `admin` (Quản trị viên Nhà trường & Quản trị Phân hiệu) chỉ dùng để quản trị vận hành hệ thống
 *   (cấu hình trường/phân hiệu, khung lớp học, cấp tài khoản, thiết bị, báo cáo).
 * - Tài khoản `admin` KHÔNG tham gia chấm công, KHÔNG xếp ca trực, KHÔNG gắn hồ sơ `Employee` và KHÔNG đưa vào bảng lương.
 * - Cá nhân giữ tài khoản `admin` nếu đồng thời làm việc hưởng lương tại trường sẽ sử dụng một tài khoản nhân sự cá nhân riêng.
 */

const STAFF_PAYROLL_ACCOUNT_ROLES = Object.freeze([
  'principal',
  'teacher',
  'accountant',
  'chef',
  'guard',
  'hr'
]);

const OPERATIONAL_ADMIN_ROLES = Object.freeze(['admin', 'superadmin']);

const ADMIN_NO_TIMEKEEPING_MESSAGE =
  'Tài khoản Quản trị viên Nhà trường chỉ dùng để quản trị vận hành hệ thống, không tham gia chấm công hay bảng lương. Vui lòng sử dụng tài khoản nhân sự cá nhân riêng.';

/**
 * Kiểm tra vai trò có phải là Tài khoản Quản trị Vận hành (miễn trừ chấm công & bảng lương) hay không.
 * @param {string|null|undefined} role
 * @returns {boolean}
 */
function isOperationalAdminRole(role) {
  return OPERATIONAL_ADMIN_ROLES.includes(String(role || '').trim());
}

module.exports = {
  STAFF_PAYROLL_ACCOUNT_ROLES,
  OPERATIONAL_ADMIN_ROLES,
  ADMIN_NO_TIMEKEEPING_MESSAGE,
  isOperationalAdminRole
};
