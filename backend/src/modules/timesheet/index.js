'use strict';

/**
 * @fileoverview Cổng Giao tiếp Duy nhất (Public Facade) của Module Bảng Chấm Công Tháng (`backend/src/modules/timesheet/index.js`).
 */

const { registerBackendModule } = require('../moduleRegistry');
const { isHrAllowed } = require('../../saas/utils/saasMode');
const timesheetRouter = require('./timesheet.routes');
const {
  getVnDayOfWeek,
  buildMonthCalendarMeta,
  calculateWorkHoursWithLunchBreak,
  calculateDailyWorkCong,
  evaluateDailyTimesheetEntry
} = require('./services/timesheetCalculation.service');
const {
  getMonthlyTimesheetReport,
  getMyMonthlyTimesheet
} = require('./services/timesheetReport.service');
const {
  listSalaryConfigsForAccountant,
  updateSalaryConfigByAccountant
} = require('./services/timesheetSalaryConfig.service');
const controller = require('./timesheet.controller');

const timesheetModule = registerBackendModule({
  moduleKey: 'timesheet',
  licenseModuleKey: 'timekeeping',
  mountPaths: ['/api/v1/timekeeping', '/api/timekeeping'],
  isAllowedInMode: isHrAllowed,
  router: timesheetRouter,
  publicServices: {
    buildMonthCalendarMeta,
    calculateWorkHoursWithLunchBreak,
    calculateDailyWorkCong,
    evaluateDailyTimesheetEntry,
    getMonthlyTimesheetReport,
    getMyMonthlyTimesheet,
    listSalaryConfigsForAccountant,
    updateSalaryConfigByAccountant
  }
});

module.exports = {
  timesheetModule,
  router: timesheetRouter,
  publicServices: timesheetModule.publicServices,
  ...controller,
  getVnDayOfWeek,
  buildMonthCalendarMeta,
  calculateWorkHoursWithLunchBreak,
  calculateDailyWorkCong,
  evaluateDailyTimesheetEntry
};
