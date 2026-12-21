/**
 * @fileoverview Public Facade cho Module Lớp học & Điều phối Liên tục Giáo viên (`frontend/src/modules/classrooms/index.js`).
 */

export { default as ClassroomTeacherAssignModal } from './components/ClassroomTeacherAssignModal';
export { default as ClassroomStaffCell } from './components/ClassroomStaffCell';
export { default as ClassroomContinuityAlertBar } from './components/ClassroomContinuityAlertBar';
export {
  getTeacherContinuityOverview,
  reconcileTeacherContinuity
} from './api/teacherContinuityApi';
