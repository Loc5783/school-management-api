'use strict';

/**
 * @fileoverview HTTP Controller của Module Bảng Chấm Công Tháng & Định mức Lương Kế toán (`timesheet.controller.js`).
 * Giới hạn nghiêm ngặt <= 150 dòng theo Điều 2 `AGENTS.md`.
 */

const { buildTenantFilter, InvalidTenantContextError } = require('../../services/tenantFilterService');
const { logUnexpectedControllerError } = require('../../utils/controllerErrorLogger');
const {
  getMonthlyTimesheetReport,
  getMyMonthlyTimesheet
} = require('./services/timesheetReport.service');
const {
  listSalaryConfigsForAccountant,
  updateSalaryConfigByAccountant
} = require('./services/timesheetSalaryConfig.service');

const handleControllerError = (res, error, fallbackMsg) => {
  if (error instanceof InvalidTenantContextError || error?.name === 'InvalidTenantContextError') {
    return res.status(403).json({ message: 'Không thể truy cập dữ liệu ngoài phạm vi trường học.' });
  }
  const status = error?.statusCode || 500;
  if (status >= 500) {
    logUnexpectedControllerError('[TimesheetModule]', error);
  }
  return res.status(status).json({ message: status < 500 ? error.message : fallbackMsg });
};

/**
 * GET `/api/v1/timekeeping/timesheet/monthly`
 * Xem Bảng chấm công tổng hợp tháng (HR, Kế toán, Hiệu trưởng, Admin — không có trường lương).
 */
const getMonthlyTimesheet = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const data = await getMonthlyTimesheetReport({ req, tenantFilter, query: req.query || {} });
    return res.json({ message: 'Lấy bảng chấm công tháng thành công', data });
  } catch (error) {
    return handleControllerError(res, error, 'Không thể tải bảng chấm công tháng.');
  }
};

/**
 * GET `/api/v1/timekeeping/timesheet/me`
 * Nhân sự xem Bảng chấm công tháng cá nhân của chính mình.
 */
const getPersonalMonthlyTimesheet = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const data = await getMyMonthlyTimesheet({ user: req.user, tenantFilter, query: req.query || {} });
    return res.json({ message: 'Lấy bảng chấm công cá nhân thành công', data });
  } catch (error) {
    return handleControllerError(res, error, 'Không thể tải bảng chấm công cá nhân.');
  }
};

/**
 * GET `/api/v1/timekeeping/payroll-salary-configs`
 * Kế toán / Hiệu trưởng / Admin xem danh sách định mức lương hợp đồng của nhân sự.
 */
const getAccountantSalaryConfigs = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const data = await listSalaryConfigsForAccountant({ req, tenantFilter });
    return res.json({ message: 'Lấy danh sách định mức lương thành công', data });
  } catch (error) {
    return handleControllerError(res, error, 'Không thể tải danh sách định mức lương.');
  }
};

/**
 * PATCH `/api/v1/timekeeping/payroll-salary-configs/:employeeId`
 * Kế toán / Admin thiết lập hoặc cập nhật mức lương cơ bản & phụ cấp hợp đồng cho nhân sự.
 */
const patchAccountantSalaryConfig = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const updated = await updateSalaryConfigByAccountant({
      req,
      tenantFilter,
      employeeId: req.params.employeeId,
      body: req.body || {}
    });
    return res.json({
      message: `Đã cập nhật định mức lương cho ${updated.fullName} thành công.`,
      data: updated
    });
  } catch (error) {
    return handleControllerError(res, error, 'Không thể cập nhật định mức lương nhân sự.');
  }
};

module.exports = {
  getMonthlyTimesheet,
  getPersonalMonthlyTimesheet,
  getAccountantSalaryConfigs,
  patchAccountantSalaryConfig
};
