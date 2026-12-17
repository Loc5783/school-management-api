'use strict';

/**
 * @fileoverview Hằng số nghiệp vụ cho Module Cảnh báo Giáo viên Nghỉ làm & Đảm bảo Liên tục Dữ liệu Lớp học.
 */

const SUPERVISOR_TEACHER_POSITIONS = Object.freeze([
  'general_supervisor',
  'youth_leader',
  'head_teacher'
]);

const LEADERSHIP_POSITIONS = Object.freeze([
  'principal',
  'vice_principal'
]);

const TEACHER_ABSENCE_EVENTS = Object.freeze({
  LEAVE_REQUESTED: 'LEAVE_REQUESTED',
  LEAVE_APPROVED: 'LEAVE_APPROVED',
  ON_LEAVE: 'ON_LEAVE',
  RESIGNED: 'RESIGNED',
  ROLE_TRANSFERRED: 'ROLE_TRANSFERRED',
  ACCOUNT_SUSPENDED: 'ACCOUNT_SUSPENDED',
  ACCOUNT_REVOKED: 'ACCOUNT_REVOKED',
  HANDOVER_SCHEDULED: 'HANDOVER_SCHEDULED',
  HANDOVER_COMPLETED: 'HANDOVER_COMPLETED',
  REPLACEMENT_ASSIGNED: 'REPLACEMENT_ASSIGNED'
});

const CONTINUITY_STATUS = Object.freeze({
  HEALTHY: 'healthy',
  UNASSIGNED_CRITICAL: 'unassigned_critical',
  UNASSIGNED_EMPTY: 'unassigned_empty',
  MISSING_HOMEROOM_COVERED: 'missing_homeroom_covered',
  HOMEROOM_ABSENT_TODAY: 'homeroom_absent_today',
  SUPPORT_ABSENT_TODAY: 'support_absent_today',
  SHORTAGE_TODAY: 'shortage_today',
  ORPHAN_REFERENCE: 'orphan_reference'
});

const CONTINUITY_SEVERITY = Object.freeze({
  CRITICAL: 'critical',
  WARNING: 'warning',
  INFO: 'info',
  OK: 'ok'
});

module.exports = {
  SUPERVISOR_TEACHER_POSITIONS,
  LEADERSHIP_POSITIONS,
  TEACHER_ABSENCE_EVENTS,
  CONTINUITY_STATUS,
  CONTINUITY_SEVERITY
};
