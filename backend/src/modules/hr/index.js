'use strict';

/**
 * @fileoverview Cổng giao tiếp duy nhất (Public Facade) của phân hệ Nhân sự (`backend/src/modules/hr/index.js`).
 */
const {
  STAFF_PAYROLL_ACCOUNT_ROLES,
  OPERATIONAL_ADMIN_ROLES,
  ADMIN_NO_TIMEKEEPING_MESSAGE,
  isOperationalAdminRole
} = require('./hr.constants');

module.exports = {
  moduleKey: 'hr',
  STAFF_PAYROLL_ACCOUNT_ROLES,
  OPERATIONAL_ADMIN_ROLES,
  ADMIN_NO_TIMEKEEPING_MESSAGE,
  isOperationalAdminRole
};
