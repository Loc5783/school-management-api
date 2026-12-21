'use strict';

/**
 * @fileoverview [P1-7] Kiểm thử cảnh báo độ tuổi không khớp lớp, kết cấu ăn "Cơm thường" cho trẻ < 18 tháng,
 * vượt sĩ số khối tuổi và thiếu giáo viên theo Thông tư 52/2020/TT-BGDĐT (không tự chuyển lớp).
 */

const {
  evaluateStudentEnrollmentWarnings,
  evaluateClassroomCapacityAndStaffingWarnings
} = require('../src/utils/preschoolEnrollmentStandards');

describe('[P1-7] MOET Circular 52/2020/TT-BGDĐT Age, Texture, Headcount & Teacher Ratio Warnings', () => {
  const refDec2026 = new Date('2026-12-21T00:00:00Z');

  test('1. Cảnh báo khi trẻ sinh tháng 11/2025 (13 tháng tuổi) xếp vào lớp LP1E (3–4 tuổi) với "Cơm thường"', () => {
    const lp1e = {
      name: 'LP1E',
      ageGroup: '3-4',
      maxSize: 25,
      homeroomTeacherId: '6b0000000000000000000001',
      teachers: [
        { teacherId: '6b0000000000000000000001', role: 'homeroom' },
        { teacherId: '6b0000000000000000000002', role: 'support' }
      ],
      statistics: { currentStudents: 20 }
    };

    const warnings = evaluateStudentEnrollmentWarnings({
      birthDate: '2025-11-15',
      foodTexture: 'regular',
      classroom: lp1e,
      referenceDate: refDec2026
    });

    const codes = warnings.map((w) => w.code);
    expect(codes).toContain('INFANT_REGULAR_RICE_TEXTURE_RISK');
    expect(codes).toContain('AGE_CLASSROOM_MISMATCH');
  });

  test('2. Cảnh báo khi trẻ sinh tháng 03/2021 (5 tuổi 9 tháng = 69 tháng) xếp vào lớp 3–4 tuổi (chuẩn 36–48 tháng ±6)', () => {
    const lp1e = {
      name: 'LP1E',
      ageGroup: '3-4',
      homeroomTeacherId: '6b0000000000000000000001',
      teachers: [
        { teacherId: '6b0000000000000000000001', role: 'homeroom' },
        { teacherId: '6b0000000000000000000002', role: 'support' }
      ],
      statistics: { currentStudents: 20 }
    };

    const warnings = evaluateStudentEnrollmentWarnings({
      birthDate: '2021-03-03',
      foodTexture: 'regular',
      classroom: lp1e,
      referenceDate: refDec2026
    });

    expect(warnings.some((w) => w.code === 'AGE_CLASSROOM_MISMATCH')).toBe(true);
  });

  test('3. Cảnh báo lớp LP1C / LP1D có 60 trẻ nhưng chỉ có 1 giáo viên chủ nhiệm (vượt trần sĩ số TT 52 & thiếu GV phụ)', () => {
    const lp1c = {
      name: 'LP1C',
      ageGroup: '3-4',
      maxSize: 60,
      homeroomTeacherId: '6b0000000000000000000001',
      teachers: [{ teacherId: '6b0000000000000000000001', role: 'homeroom' }],
      statistics: { currentStudents: 60 }
    };

    const warnings = evaluateClassroomCapacityAndStaffingWarnings(lp1c);
    const codes = warnings.map((w) => w.code);
    expect(codes).toContain('EXCEEDS_MOET_AGE_HEADCOUNT');
    expect(codes).toContain('INSUFFICIENT_CLASSROOM_TEACHERS');
  });
});
