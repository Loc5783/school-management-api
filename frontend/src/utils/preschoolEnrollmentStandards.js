/**
 * @fileoverview [P1-7] Cầu nối ES Module phía Frontend cho bộ tiêu chuẩn độ tuổi & sĩ số lớp học mầm non.
 */
import standards from '../../../shared/preschoolEnrollmentStandards.js';

export const {
  MOET_AGE_GROUP_STANDARDS,
  DEFAULT_AGE_TOLERANCE_MONTHS,
  calculateAgeInMonths,
  formatAgeInMonthsVi,
  countAssignedClassroomTeachers,
  evaluateClassroomCapacityAndStaffingWarnings,
  evaluateStudentEnrollmentWarnings
} = standards;

export default standards;
