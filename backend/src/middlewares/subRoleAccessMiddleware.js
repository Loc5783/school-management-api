'use strict';

/**
 * @fileoverview Middleware phân quyền chi tiết theo Chức danh con (`Sub-Position RBAC`).
 *
 * Hệ thống tài khoản (`User.role`) gom nhóm theo 8 vai trò chính, trong khi hồ sơ nhân sự (`Employee.position` /
 * `User.employeeInfo.position`) phân tách rõ chức danh thực tế trong trường mầm non:
 * 1. `principal` gồm Hiệu trưởng (`principal`) và Phó Hiệu trưởng (`vice_principal` — phụ trách chuyên môn & bán trú,
 *    KHÔNG truy cập hoặc phê duyệt Tài chính, Sổ quỹ, Bảng lương tổng, Đơn đặt hàng, Thanh lý tài sản).
 * 2. `guard` gồm Nhân viên Bảo vệ (`security` hoặc mặc định trống) và nhóm nhân viên hỗ trợ phi an ninh
 *    (`nurse`, `cleaner`, `maintenance`, `driver` — KHÔNG truy cập trực cổng an ninh và đón trả trẻ).
 * 3. `chef` gồm Bếp trưởng / Đầu bếp chính (`head_chef`, `chef`) và Phụ bếp (`kitchen_helper` — KHÔNG xóa danh mục bếp,
 *    chốt sổ đối soát cuối ngày hoặc tạo/sửa đề xuất mua sắm tài sản).
 */

const mongoose = require('mongoose');
const Employee = require('../models/zone2_hr/Employee');
const { buildTenantFilter } = require('../services/tenantFilterService');

const VICE_PRINCIPAL_FINANCE_FORBIDDEN_MESSAGE =
  'Phó Hiệu trưởng phụ trách chuyên môn & bán trú, không có quyền truy cập hoặc phê duyệt nghiệp vụ Tài chính, Sổ quỹ và Bảng lương tổng';

const SECURITY_GUARD_ONLY_MESSAGE =
  'Chức năng trực cổng an ninh và xác thực đón trả trẻ chỉ dành cho Nhân viên Bảo vệ';

const KITCHEN_HELPER_MANAGEMENT_FORBIDDEN_MESSAGE =
  'Nhân viên Phụ bếp chỉ thực hiện nghiệp vụ chế biến, lưu mẫu và kiểm thực hằng ngày; các thao tác quản trị danh mục, chốt sổ cuối ngày và đề xuất mua sắm thuộc thẩm quyền Bếp trưởng';

const NON_SECURITY_GUARD_POSITIONS = Object.freeze(['nurse', 'cleaner', 'maintenance', 'driver']);
const NON_SECURITY_GUARD_POSITION_SET = new Set(NON_SECURITY_GUARD_POSITIONS);

/**
 * Tra cứu chức danh thực tế (`position`) của người dùng đang đăng nhập trong phạm vi `tenantId`.
 * Ưu tiên đọc từ `req.user.employeeInfo.position`, fallback truy vấn nhẹ `.select('position').lean()`
 * từ bảng `Employee` và cache vào `req._resolvedEmployeePosition` để tối đa chỉ tốn 1 truy vấn nhẹ mỗi request.
 *
 * @param {import('express').Request} req - Express HTTP request đã qua xác thực JWT.
 * @returns {Promise<string>} Mã chức danh viết thường (hoặc chuỗi rỗng nếu chưa gán).
 */
const resolveUserSubPosition = async (req) => {
  if (!req) return '';
  if (req._resolvedEmployeePosition !== undefined) {
    return req._resolvedEmployeePosition;
  }

  const directPos = String(
    req.user?.employeeInfo?.position || req.user?.position || ''
  )
    .trim()
    .toLowerCase();

  if (directPos) {
    req._resolvedEmployeePosition = directPos;
    return directPos;
  }

  if (req.user?._id && mongoose.isValidObjectId(req.user._id)) {
    const tenantFilter = buildTenantFilter(req, { failClosed: true });
    const emp = await Employee.findOne({
      ...tenantFilter,
      userId: req.user._id
    })
      .select('position')
      .lean();
    const fallbackPos = String(emp?.position || '').trim().toLowerCase();
    req._resolvedEmployeePosition = fallbackPos;
    return fallbackPos;
  }

  req._resolvedEmployeePosition = '';
  return '';
};

/**
 * Kiểm tra người gọi hiện tại có phải Phó Hiệu trưởng (`role === 'principal'` & `position === 'vice_principal'`) hay không.
 *
 * @param {import('express').Request} req
 * @returns {Promise<boolean>}
 */
const isVicePrincipal = async (req) => {
  if (req?.user?.role !== 'principal') return false;
  const pos = await resolveUserSubPosition(req);
  return pos === 'vice_principal';
};

/**
 * Kiểm tra người gọi hiện tại có phải Nhân viên hỗ trợ phi an ninh (`nurse`, `cleaner`, `maintenance`, `driver`) hay không.
 * // NOTE: Tài khoản `role === 'guard'` có `position === 'security'` hoặc trống `position` mặc định là Bảo vệ cổng.
 *
 * @param {import('express').Request} req
 * @returns {Promise<boolean>}
 */
const isNonSecuritySupportStaff = async (req) => {
  if (req?.user?.role !== 'guard') return false;
  const pos = await resolveUserSubPosition(req);
  return Boolean(pos && NON_SECURITY_GUARD_POSITION_SET.has(pos));
};

/**
 * Kiểm tra người gọi hiện tại có phải Nhân viên Phụ bếp (`role === 'chef'` & `position === 'kitchen_helper'`) hay không.
 *
 * @param {import('express').Request} req
 * @returns {Promise<boolean>}
 */
const isKitchenHelper = async (req) => {
  if (req?.user?.role !== 'chef') return false;
  const pos = await resolveUserSubPosition(req);
  return pos === 'kitchen_helper';
};

/**
 * Middleware chặn Phó Hiệu trưởng truy cập hoặc phê duyệt nghiệp vụ Tài chính, Sổ quỹ, Kỳ kế toán và Bảng lương tổng.
 */
const rejectVicePrincipalFinance = async (req, res, next) => {
  try {
    if (await isVicePrincipal(req)) {
      return res.status(403).json({
        success: false,
        message: VICE_PRINCIPAL_FINANCE_FORBIDDEN_MESSAGE
      });
    }
    return next();
  } catch (err) {
    return next(err);
  }
};

/**
 * Middleware chỉ cho phép Nhân viên Bảo vệ (chặn Y tế, Tạp vụ, Bảo trì, Tài xế thuộc nhóm `role === 'guard'`)
 * thao tác trực cổng an ninh và xác thực đón trả trẻ.
 */
const requireSecurityGuardForGateAndPickup = async (req, res, next) => {
  try {
    if (await isNonSecuritySupportStaff(req)) {
      return res.status(403).json({
        success: false,
        message: SECURITY_GUARD_ONLY_MESSAGE
      });
    }
    return next();
  } catch (err) {
    return next(err);
  }
};

/**
 * Middleware chặn Phụ bếp (`kitchen_helper`) thực hiện các thao tác quản trị cấp Bếp trưởng
 * (xóa danh mục, quản trị nhân sự tổ bếp, chốt sổ đối soát cuối ngày, đề xuất mua sắm tài sản).
 */
const rejectKitchenHelperManagement = async (req, res, next) => {
  try {
    if (await isKitchenHelper(req)) {
      return res.status(403).json({
        success: false,
        message: KITCHEN_HELPER_MANAGEMENT_FORBIDDEN_MESSAGE
      });
    }
    return next();
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  NON_SECURITY_GUARD_POSITIONS,
  NON_SECURITY_GUARD_POSITION_SET,
  VICE_PRINCIPAL_FINANCE_FORBIDDEN_MESSAGE,
  SECURITY_GUARD_ONLY_MESSAGE,
  KITCHEN_HELPER_MANAGEMENT_FORBIDDEN_MESSAGE,
  resolveUserSubPosition,
  isVicePrincipal,
  isNonSecuritySupportStaff,
  isKitchenHelper,
  rejectVicePrincipalFinance,
  requireSecurityGuardForGateAndPickup,
  rejectKitchenHelperManagement
};
