'use strict';

/**
 * @fileoverview [P1-6] Quy tắc thống nhất toàn hệ thống cho Lớp học có 0 học sinh.
 *
 * Nguyên tắc bất biến:
 * 1. Lớp đang có `0` học sinh (`studentCount <= 0`) luôn mang nhãn trạng thái `"Chưa có học sinh"`.
 * 2. Lớp `0` học sinh KHÔNG BAO GIỜ được tính là `"Điểm danh đủ"` hay `"Thiếu giáo viên"`.
 * 3. Mọi tỷ lệ hoàn thành vận hành theo lớp (lớp ổn định GV, lớp đã chốt điểm danh, lớp đã chốt báo bếp,
 *    lớp đã ghi sổ chăm sóc) đều loại lớp `0` học sinh khỏi mẫu số (`enrolledClassroomsCount`),
 *    đảm bảo số liệu trên trang Admin trường, Hiệu trưởng, Điểm danh và Bếp khớp nhau 100%.
 */

const EMPTY_CLASSROOM_LABEL = 'Chưa có học sinh';

/**
 * Kiểm tra lớp có học sinh đang theo học hay không.
 * @param {number} studentCount
 * @returns {boolean}
 */
function hasEnrolledStudentsInClass(studentCount) {
  return (Number(studentCount) || 0) > 0;
}

/**
 * Tổng hợp mẫu số lớp có học sinh và số lớp trống từ danh sách lớp bất kỳ.
 * @param {Array<object>} classes
 * @param {(cls: object) => number} getStudentCount
 * @returns {{ totalClassrooms: number, enrolledClassroomsCount: number, emptyClassroomsCount: number }}
 */
function summarizeClassroomEnrollmentBuckets(classes = [], getStudentCount = (c) => c?.enrolled || 0) {
  const list = Array.isArray(classes) ? classes : [];
  let enrolledClassroomsCount = 0;
  let emptyClassroomsCount = 0;
  for (const cls of list) {
    if (hasEnrolledStudentsInClass(getStudentCount(cls))) {
      enrolledClassroomsCount += 1;
    } else {
      emptyClassroomsCount += 1;
    }
  }
  return {
    totalClassrooms: list.length,
    enrolledClassroomsCount,
    emptyClassroomsCount
  };
}

module.exports = {
  EMPTY_CLASSROOM_LABEL,
  hasEnrolledStudentsInClass,
  summarizeClassroomEnrollmentBuckets
};
