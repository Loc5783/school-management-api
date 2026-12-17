'use strict';

/**
 * @fileoverview Khai báo định tuyến cho Module Cảnh báo Giáo viên Nghỉ làm & Xử lý Thiếu Dữ liệu Lớp học.
 */

const express = require('express');
const schoolAuthMiddleware = require('../../saas/middlewares/schoolAuthMiddleware');
const { getRequestSaasMode, isFinanceAllowed } = require('../../saas/utils/saasMode');
const roleCheck = require('../../middlewares/roleCheckMiddleware');
const Employee = require('../../models/zone2_hr/Employee');
const { SUPERVISOR_TEACHER_POSITIONS } = require('./teacherContinuity.constants');
const {
  getContinuityOverview,
  reconcileContinuityData
} = require('./teacherContinuity.controller');

const router = express.Router();
const supervisorSet = new Set(SUPERVISOR_TEACHER_POSITIONS);

router.use((req, res, next) => {
  if (!isFinanceAllowed(getRequestSaasMode(req))) {
    return next('router');
  }
  return next();
});

/**
 * Middleware chỉ cho phép Quản trị trường (`admin`), Ban Giám hiệu (`principal`), Nhân sự (`hr`)
 * và Tổng phụ trách / Tổ trưởng chuyên môn (`head_teacher`, `youth_leader`, `general_supervisor`)
 * thực thi đồng bộ dữ liệu thiếu hoặc đôn GV phụ tiếp quản chủ nhiệm.
 */
const allowContinuityManagers = async (req, res, next) => {
  try {
    const role = req.user?.role;
    if (['admin', 'principal', 'hr'].includes(role)) {
      return next();
    }
    if (role === 'teacher') {
      const directPos = String(req.user?.employeeInfo?.position || req.user?.position || '').trim().toLowerCase();
      if (supervisorSet.has(directPos)) return next();

      if (req.user?._id) {
        const empFilter = req.user.tenantId
          ? { tenantId: req.user.tenantId, userId: req.user._id, status: 'active' }
          : { tenantId: null, userId: req.user._id, status: 'active' };
        const emp = await Employee.findOne(empFilter).select('position').lean();
        if (supervisorSet.has(String(emp?.position || '').trim().toLowerCase())) {
          return next();
        }
      }
    }
    return res.status(403).json({
      success: false,
      message: 'Chỉ Nhân sự (HR), Tổng phụ trách, Ban Giám hiệu hoặc Quản trị trường mới có quyền xử lý điều phối lớp thiếu giáo viên.'
    });
  } catch (err) {
    return next(err);
  }
};

router.use(schoolAuthMiddleware);

router.get(
  '/overview',
  roleCheck(['admin', 'principal', 'hr', 'teacher']),
  getContinuityOverview
);

router.post(
  '/reconcile',
  allowContinuityManagers,
  reconcileContinuityData
);

module.exports = router;
