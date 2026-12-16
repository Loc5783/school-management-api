'use strict';

/**
 * @fileoverview Dịch vụ Thiết lập & Tra cứu Định mức Lương Hợp đồng dành riêng cho Kế toán (`timesheetSalaryConfig.service.js`).
 *
 * Nghiệp vụ tách quyền (Segregation of Duties):
 * - HR chỉ quản lý hồ sơ nhân sự & bảng chấm công giờ/ngày; tuyệt đối không xem hay chỉnh sửa định mức lương.
 * - Kế toán (`accountant`) và Quản trị trường (`admin`) quản lý `salaryConfig` (Lương cơ bản, Phụ cấp chức vụ,
 *   Phụ cấp ăn trưa, Ngày công chuẩn, Tài khoản ngân hàng nhận lương) qua giao dịch ACID kèm `AuditLog`.
 */

const mongoose = require('mongoose');
const Employee = require('../../../models/zone2_hr/Employee');
const User = require('../../../models/zone1_system/User');
const AuditLog = require('../../../models/zone1_system/AuditLog');
const {
  resolveEffectiveReadCampus,
  buildCampusMongoCondition,
  mergeFilterWithCampus,
  assertCampusWriteAccess
} = require('../../../services/campusScopeService');
const { runSafeTransaction } = require('../../../utils/safeTransaction');
const { isOperationalAdminRole } = require('../../hr');

const httpErr = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

/**
 * Danh sách Định mức Lương hợp đồng nhân sự trong trường/phân hiệu cho Kế toán (`accountant`), Hiệu trưởng & `admin`.
 * @param {{ req: object, tenantFilter: object }} params
 * @returns {Promise<Array<object>>}
 */
async function listSalaryConfigsForAccountant({ req, tenantFilter }) {
  const targetCampus = resolveEffectiveReadCampus(req);
  const baseFilter = { status: { $ne: 'resigned' }, ...tenantFilter };
  const empFilter = targetCampus
    ? mergeFilterWithCampus(baseFilter, buildCampusMongoCondition(targetCampus))
    : baseFilter;

  const rawList = await Employee.find(empFilter)
    .select('employeeCode fullName position payrollRole departmentName campus status salaryConfig userId')
    .populate({ path: 'userId', match: tenantFilter, select: 'username role' })
    .sort({ fullName: 1 })
    .lean();

  return rawList
    .filter((e) => !isOperationalAdminRole(e.userId?.role))
    .map((e) => ({
      _id: e._id,
      employeeCode: e.employeeCode,
      fullName: e.fullName,
      position: e.position,
      payrollRole: e.payrollRole,
      departmentName: e.departmentName || '',
      campus: e.campus || 'Cơ sở chính',
      status: e.status,
      salaryConfig: {
        baseSalary: Number(e.salaryConfig?.baseSalary || 0),
        positionAllowance: Number(e.salaryConfig?.positionAllowance || 0),
        lunchAllowance: Number(e.salaryConfig?.lunchAllowance || 0),
        standardWorkDays: Number(e.salaryConfig?.standardWorkDays || 26),
        bankAccount: e.salaryConfig?.bankAccount || { bankName: '', accountNumber: '', accountHolder: '' }
      }
    }));
}

/**
 * Cập nhật Định mức Lương hợp đồng cho một nhân sự bởi Kế toán (`accountant`) hoặc `admin`.
 * @param {{ req: object, tenantFilter: object, employeeId: string, body: object }} params
 * @returns {Promise<object>}
 */
async function updateSalaryConfigByAccountant({ req, tenantFilter, employeeId, body = {} }) {
  if (!mongoose.isValidObjectId(employeeId)) throw httpErr('ID nhân sự không hợp lệ.', 400);
  const baseSalary = Math.round(Number(body.baseSalary ?? 0));
  const positionAllowance = Math.round(Number(body.positionAllowance ?? 0));
  const lunchAllowance = Math.round(Number(body.lunchAllowance ?? 0));
  const standardWorkDays = Number(body.standardWorkDays || 26);

  if (!Number.isSafeInteger(baseSalary) || baseSalary < 0 || baseSalary > 1000000000) {
    throw httpErr('Lương cơ bản tháng phải từ 0 đến 1.000.000.000 đ.', 422);
  }
  if ([positionAllowance, lunchAllowance].some((v) => !Number.isSafeInteger(v) || v < 0 || v > 1000000000)) {
    throw httpErr('Phụ cấp phải là số nguyên không âm.', 422);
  }
  if (!Number.isInteger(standardWorkDays) || standardWorkDays < 1 || standardWorkDays > 31) {
    throw httpErr('Ngày công chuẩn phải từ 1 đến 31.', 422);
  }

  return runSafeTransaction(async (session) => {
    const emp = await Employee.findOne({ _id: employeeId, ...tenantFilter }).session(session);
    if (!emp) throw httpErr('Không tìm thấy hồ sơ nhân sự trong trường.', 404);
    assertCampusWriteAccess(req, emp.campusCode || emp.campus);

    const before = { ...(emp.salaryConfig?.toObject?.() || emp.salaryConfig || {}) };
    emp.salaryConfig = {
      ...before,
      baseSalary,
      positionAllowance,
      lunchAllowance,
      standardWorkDays,
      lowMonthlySalaryConfirmed: true,
      ...(body.bankAccount && typeof body.bankAccount === 'object'
        ? {
            bankAccount: {
              bankName: String(body.bankAccount.bankName || '').trim(),
              accountNumber: String(body.bankAccount.accountNumber || '').trim(),
              accountHolder: String(body.bankAccount.accountHolder || '').trim().toUpperCase()
            }
          }
        : {})
    };
    await emp.save({ session });

    if (emp.userId) {
      await User.updateOne(
        { _id: emp.userId, ...tenantFilter },
        { $set: { 'employeeInfo.baseSalary': baseSalary } },
        { session }
      );
    }

    await AuditLog.create(
      [
        {
          ...(emp.tenantId ? { tenantId: emp.tenantId } : {}),
          actorId: req.user._id,
          actorUsername: req.user.username || 'accountant',
          action: 'EMPLOYEE_SALARY_CONFIG_UPDATED',
          targetType: 'Employee',
          targetId: emp._id,
          before,
          after: emp.salaryConfig
        }
      ],
      { session }
    );

    return emp;
  }, 'Cần MongoDB Replica Set để cập nhật định mức lương an toàn');
}

module.exports = {
  listSalaryConfigsForAccountant,
  updateSalaryConfigByAccountant
};
