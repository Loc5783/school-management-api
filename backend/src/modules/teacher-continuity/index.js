'use strict';

/**
 * @fileoverview Cổng Giao tiếp Duy nhất (Public Facade) của Module Cảnh báo Giáo viên Nghỉ làm
 * & Xử lý Thiếu Dữ liệu Lớp học (`backend/src/modules/teacher-continuity/index.js`).
 */

const { registerBackendModule } = require('../moduleRegistry');
const { isFinanceAllowed } = require('../../saas/utils/saasMode');
const teacherContinuityRouter = require('./teacherContinuity.routes');
const {
  SUPERVISOR_TEACHER_POSITIONS,
  TEACHER_ABSENCE_EVENTS,
  CONTINUITY_STATUS,
  CONTINUITY_SEVERITY
} = require('./teacherContinuity.constants');
const {
  collectAffectedClassroomsBeforeTeacherChange,
  dispatchTeacherAbsenceAlerts
} = require('./services/teacherAbsenceAlert.service');
const {
  analyzeClassroomContinuity
} = require('./services/classroomDataContinuity.service');
const {
  reconcileMissingClassroomTeacherData
} = require('./services/classroomDataReconcile.service');

const teacherContinuityModule = registerBackendModule({
  moduleKey: 'teacher-continuity',
  licenseModuleKey: 'classrooms',
  mountPaths: ['/api/v1/teacher-continuity', '/api/teacher-continuity'],
  isAllowedInMode: isFinanceAllowed,
  router: teacherContinuityRouter,
  publicServices: {
    collectAffectedClassroomsBeforeTeacherChange,
    dispatchTeacherAbsenceAlerts,
    analyzeClassroomContinuity,
    reconcileMissingClassroomTeacherData
  }
});

module.exports = {
  moduleKey: 'teacher-continuity',
  teacherContinuityModule,
  router: teacherContinuityRouter,
  publicServices: teacherContinuityModule.publicServices,
  SUPERVISOR_TEACHER_POSITIONS,
  TEACHER_ABSENCE_EVENTS,
  CONTINUITY_STATUS,
  CONTINUITY_SEVERITY,
  collectAffectedClassroomsBeforeTeacherChange,
  dispatchTeacherAbsenceAlerts,
  analyzeClassroomContinuity,
  reconcileMissingClassroomTeacherData
};
