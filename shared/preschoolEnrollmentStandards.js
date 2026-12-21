'use strict';

/**
 * @fileoverview [P1-7] Tiêu chuẩn Độ tuổi Khối lớp, Kết cấu Ăn, Sĩ số Tối đa & Định mức Giáo viên
 * theo Thông tư `52/2020/TT-BGDĐT` (Điều lệ Trường Mầm non — Bộ GD&ĐT), dùng chung cho Backend & Frontend.
 *
 * Nguyên tắc bất biến (Quyết định nghiệp vụ A5):
 * - CHỈ CẢNH BÁO (non-blocking warning), TUYỆT ĐỐI KHÔNG tự động chuyển lớp học sinh.
 * - Dung sai độ tuổi mặc định: `±6 tháng` quanh khung tháng tuổi chuẩn của khối lớp
 *   (cho phép từng trường tùy chỉnh qua `tenantConfig.preschoolStandards`).
 */

const MOET_AGE_GROUP_STANDARDS = Object.freeze({
  '6-12m': {
    label: 'Nhũ nhi 6–12 tháng',
    standardMinMonths: 6,
    standardMaxMonths: 12,
    standardMaxStudents: 15,
    minTeachers: 2,
    maxStudentsPerTeacher: 5
  },
  '1-2': {
    label: 'Nhà trẻ 12–24 tháng',
    standardMinMonths: 12,
    standardMaxMonths: 24,
    standardMaxStudents: 20,
    minTeachers: 2,
    maxStudentsPerTeacher: 7
  },
  '2-3': {
    label: 'Nhà trẻ 24–36 tháng',
    standardMinMonths: 24,
    standardMaxMonths: 36,
    standardMaxStudents: 25,
    minTeachers: 2,
    maxStudentsPerTeacher: 10
  },
  '3-4': {
    label: 'Mẫu giáo Bé 3–4 tuổi',
    standardMinMonths: 36,
    standardMaxMonths: 48,
    standardMaxStudents: 25,
    minTeachers: 2,
    maxStudentsPerTeacher: 15
  },
  '4-5': {
    label: 'Mẫu giáo Nhỡ 4–5 tuổi',
    standardMinMonths: 48,
    standardMaxMonths: 60,
    standardMaxStudents: 30,
    minTeachers: 2,
    maxStudentsPerTeacher: 15
  },
  '5-6': {
    label: 'Mẫu giáo Lớn 5–6 tuổi',
    standardMinMonths: 60,
    standardMaxMonths: 72,
    standardMaxStudents: 35,
    minTeachers: 2,
    maxStudentsPerTeacher: 18
  }
});

const DEFAULT_AGE_TOLERANCE_MONTHS = 6;

/**
 * Tính số tháng tuổi chính xác của trẻ tại thời điểm tham chiếu.
 * @param {string|Date|null|undefined} birthDate
 * @param {string|Date} [referenceDate]
 * @returns {number|null}
 */
function calculateAgeInMonths(birthDate, referenceDate = new Date()) {
  if (!birthDate) return null;
  const b = birthDate instanceof Date ? birthDate : new Date(birthDate);
  const ref = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
  if (Number.isNaN(b.getTime()) || Number.isNaN(ref.getTime())) return null;
  let months = (ref.getUTCFullYear() - b.getUTCFullYear()) * 12 + (ref.getUTCMonth() - b.getUTCMonth());
  if (ref.getUTCDate() < b.getUTCDate()) {
    months -= 1;
  }
  return months >= 0 && months <= 180 ? months : null;
}

/**
 * Định dạng tháng tuổi sang chuỗi Tiếng Việt dễ hiểu (`13 tháng` hoặc `4 tuổi 8 tháng`).
 * @param {number|null} months
 * @returns {string}
 */
function formatAgeInMonthsVi(months) {
  if (months == null || !Number.isFinite(months)) return '';
  if (months < 24) return `${months} tháng tuổi`;
  const years = Math.floor(months / 12);
  const rem = months % 12;
  return rem > 0 ? `${years} tuổi ${rem} tháng` : `${years} tuổi`;
}

/**
 * Đếm số giáo viên đứng lớp thực tế trên bản ghi `Classroom` (`homeroomTeacherId` + `teachers[]` không phải GV bộ môn).
 * @param {object|null} classroom
 * @returns {number}
 */
function countAssignedClassroomTeachers(classroom) {
  if (!classroom) return 0;
  const ids = new Set();
  if (classroom.homeroomTeacherId) {
    const hmId = typeof classroom.homeroomTeacherId === 'object'
      ? classroom.homeroomTeacherId._id || classroom.homeroomTeacherId
      : classroom.homeroomTeacherId;
    if (hmId) ids.add(String(hmId));
  }
  for (const entry of classroom.teachers || []) {
    if (!entry || entry.role === 'subject') continue;
    const tid = typeof entry.teacherId === 'object' ? entry.teacherId?._id : entry.teacherId;
    if (tid) ids.add(String(tid));
  }
  return ids.size;
}

/**
 * Đánh giá cảnh báo quy mô sĩ số & định mức giáo viên đứng lớp theo Thông tư 52/2020/TT-BGDĐT.
 * @param {object|null} classroom
 * @param {object} [options]
 * @param {number} [options.prospectiveStudents] - Sĩ số dự kiến sau khi thêm/chuyển
 * @param {object} [options.customStandards] - Cấu hình ngưỡng riêng của trường (nếu có)
 * @returns {Array<{ code: string, message: string }>}
 */
function evaluateClassroomCapacityAndStaffingWarnings(classroom, options = {}) {
  if (!classroom) return [];
  const warnings = [];
  const std = MOET_AGE_GROUP_STANDARDS[classroom.ageGroup] || null;
  const currentCount =
    options.prospectiveStudents != null
      ? Number(options.prospectiveStudents)
      : Number(classroom.statistics?.currentStudents || 0);
  if (currentCount <= 0) return warnings;

  const configuredStandardCap =
    Number(options.customStandards?.maxStudentsByAgeGroup?.[classroom.ageGroup]) ||
    std?.standardMaxStudents ||
    35;

  if (currentCount > configuredStandardCap) {
    warnings.push({
      code: 'EXCEEDS_MOET_AGE_HEADCOUNT',
      message: `Lớp ${classroom.name} có sĩ số ${currentCount} trẻ, vượt ngưỡng khuyến nghị ${configuredStandardCap} trẻ của khối ${std?.label || classroom.ageGroup || 'Mầm non'} (TT 52/2020/TT-BGDĐT).`
    });
  }

  const teacherCount = countAssignedClassroomTeachers(classroom);
  const minRequiredTeachers = Math.max(
    Number(options.customStandards?.minTeachersPerClass) || std?.minTeachers || 2,
    Number(classroom.requiredTeachers || 0)
  );
  const ratioRecommendedTeachers = std?.maxStudentsPerTeacher
    ? Math.ceil(currentCount / std.maxStudentsPerTeacher)
    : minRequiredTeachers;
  const recommendedTeachers = Math.max(minRequiredTeachers, ratioRecommendedTeachers);

  if (teacherCount < minRequiredTeachers) {
    warnings.push({
      code: 'INSUFFICIENT_CLASSROOM_TEACHERS',
      message: `Lớp ${classroom.name} (${currentCount} trẻ) hiện chỉ có ${teacherCount} giáo viên đứng lớp (khuyến nghị tối thiểu ${recommendedTeachers} giáo viên chủ nhiệm & phụ lớp để đảm bảo an toàn trẻ).`
    });
  } else if (teacherCount < recommendedTeachers) {
    warnings.push({
      code: 'HIGH_STUDENT_TO_TEACHER_RATIO',
      message: `Lớp ${classroom.name} có tỷ lệ ${currentCount} trẻ / ${teacherCount} giáo viên (khuyến nghị bố trí ${recommendedTeachers} giáo viên cho sĩ số này).`
    });
  }

  return warnings;
}

/**
 * Đánh giá cảnh báo không khớp độ tuổi / kết cấu ăn / quá tải lớp khi thêm, sửa, nhập Excel hoặc chuyển lớp cho trẻ.
 *
 * @param {object} params
 * @param {string|Date} params.birthDate
 * @param {string} [params.foodTexture]
 * @param {object|null} params.classroom
 * @param {number} [params.addingCount]
 * @param {Date} [params.referenceDate]
 * @param {object} [params.customStandards]
 * @returns {Array<{ code: string, message: string }>}
 */
function evaluateStudentEnrollmentWarnings({
  birthDate,
  foodTexture = 'regular',
  classroom = null,
  addingCount = 0,
  referenceDate = new Date(),
  customStandards = null
} = {}) {
  const warnings = [];
  const ageMonths = calculateAgeInMonths(birthDate, referenceDate);

  if (ageMonths != null && ageMonths < 18 && (!foodTexture || foodTexture === 'regular')) {
    warnings.push({
      code: 'INFANT_REGULAR_RICE_TEXTURE_RISK',
      message: `Trẻ mới ${formatAgeInMonthsVi(ageMonths)} nhưng đang để kết cấu ăn "Cơm thường" — cần kiểm tra chuyển sang "Ăn cháo / Đồ xay nhuyễn" hoặc "Cơm nát" để phòng hóc nghẹn.`
    });
  }

  if (classroom && ageMonths != null && classroom.ageGroup && MOET_AGE_GROUP_STANDARDS[classroom.ageGroup]) {
    const std = MOET_AGE_GROUP_STANDARDS[classroom.ageGroup];
    const tolerance =
      Number(customStandards?.ageToleranceMonths) >= 0
        ? Number(customStandards.ageToleranceMonths)
        : DEFAULT_AGE_TOLERANCE_MONTHS;
    const minAllowed = Math.max(0, std.standardMinMonths - tolerance);
    const maxAllowed = std.standardMaxMonths + tolerance;

    if (ageMonths < minAllowed || ageMonths > maxAllowed) {
      warnings.push({
        code: 'AGE_CLASSROOM_MISMATCH',
        message: `Độ tuổi của trẻ (${formatAgeInMonthsVi(ageMonths)}) lệch quá ±${tolerance} tháng so với khung lớp ${classroom.name} (${std.label}: chuẩn ${std.standardMinMonths}–${std.standardMaxMonths} tháng). Hệ thống giữ nguyên lớp bạn chọn — vui lòng kiểm tra lại nếu xếp nhầm.`
      });
    }
  }

  if (classroom) {
    const currentCount = Number(classroom.statistics?.currentStudents || 0) + Number(addingCount || 0);
    warnings.push(
      ...evaluateClassroomCapacityAndStaffingWarnings(classroom, {
        prospectiveStudents: currentCount,
        customStandards
      })
    );
  }

  return warnings;
}

module.exports = {
  MOET_AGE_GROUP_STANDARDS,
  DEFAULT_AGE_TOLERANCE_MONTHS,
  calculateAgeInMonths,
  formatAgeInMonthsVi,
  countAssignedClassroomTeachers,
  evaluateClassroomCapacityAndStaffingWarnings,
  evaluateStudentEnrollmentWarnings
};
