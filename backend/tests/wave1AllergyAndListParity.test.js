'use strict';

/**
 * @fileoverview Kiểm thử tự động Đợt 1 (P0 An toàn Dị ứng & Chuẩn hóa Món ăn) — [BUG-01, BUG-12, UI-18].
 */

const {
  extractDishAllergenCodes,
  formatStudentAllergyLabels,
  resolveAllergenGroups
} = require('../src/utils/allergenFormatter');

describe('Wave 1 (P0 Safety): Allergen Deduplication, Raw Verbatim Preservation & Pasteurized Milk Fix', () => {
  test('BUG-12: Sữa tươi thanh trùng / tiệt trùng 100% chỉ nhận diện đúng dị nguyên "milk", tuyệt đối không khớp nhầm "trùng" thành "trứng" (egg)', () => {
    const pasteurizedMilk = {
      code: 'HN_PS_24',
      name: 'Sữa tươi thanh trùng không đường 100% (150ml)',
      ingredients: [{ name: 'Sữa tươi thanh trùng không đường 100%', allergens: ['milk'] }]
    };
    const uhtMilk = {
      code: 'HN_PS_01',
      name: 'Sữa tươi tiệt trùng ít đường (150ml)',
      ingredients: [{ name: 'Sữa tươi tiệt trùng', allergens: ['milk'] }]
    };

    expect(extractDishAllergenCodes(pasteurizedMilk)).toEqual(['milk']);
    expect(extractDishAllergenCodes(uhtMilk)).toEqual(['milk']);
    expect(resolveAllergenGroups('Sữa tươi thanh trùng 100%')).toEqual(['milk']);

    const centralRegionSweetSoup = {
      code: 'HN_MT_09',
      name: 'Chè bắp non Cẩm Nam nước cốt dừa dịu (Miền Trung)',
      ingredients: [{ name: 'Bắp nếp non' }, { name: 'Nước cốt dừa' }]
    };
    const centralRegionPumpkin = {
      code: 'HN_MT_14',
      name: 'Bí đỏ hồ lô hầm đậu phộng xay mịn miền Trung',
      ingredients: [{ name: 'Bí đỏ hồ lô' }, { name: 'Đậu phộng' }]
    };
    expect(extractDishAllergenCodes(centralRegionSweetSoup)).toEqual([]);
    expect(extractDishAllergenCodes(centralRegionPumpkin)).toEqual(['peanut']);
    expect(resolveAllergenGroups('di ung trung')).toEqual(['egg']);
  });

  test('BUG-12 regression: Các món thực sự có trứng gà / trứng cút vẫn được nhận diện đầy đủ mã "egg"', () => {
    const flan = {
      code: 'HN_PS_06',
      name: 'Bánh flan trứng sữa tươi hấp mềm',
      ingredients: [{ name: 'Trứng gà ta' }, { name: 'Sữa tươi' }]
    };
    expect(extractDishAllergenCodes(flan)).toEqual(expect.arrayContaining(['egg', 'milk']));
  });

  test('BUG-01 & UI-18: Bảo toàn 100% chữ "mực" trong "Hải sản (tôm, cua, mực)" và loại bỏ nhãn nhóm đơn lẻ bị lặp phía trước', () => {
    const studentMinhAn = {
      allergies: [
        { allergen: 'crustacean', severity: 'moderate' },
        { allergen: 'mollusc', severity: 'moderate' },
        { allergen: 'Khác', note: 'Hải sản (tôm, cua, mực)', severity: 'moderate' }
      ]
    };

    const labels = formatStudentAllergyLabels(studentMinhAn);
    expect(labels).toEqual(['Hải sản (tôm, cua, mực) [Nhóm: Giáp xác, Nhuyễn thể]']);
    expect(labels[0]).toContain('mực');

    const studentHoangNam = {
      allergies: [
        { allergen: 'Sữa', severity: 'moderate' },
        { allergen: 'milk', severity: 'moderate' },
        { allergen: 'Khác', note: 'Sữa bò tươi', severity: 'moderate' }
      ]
    };
    expect(formatStudentAllergyLabels(studentHoangNam)).toEqual(['Sữa bò tươi [Nhóm: Sữa bò / Lactose]']);
  });

  test('Tương thích ngược: Học sinh chỉ tích chọn nhóm chuẩn (không nhập ghi chú Khác) vẫn hiển thị nhãn nhóm chuẩn', () => {
    expect(formatStudentAllergyLabels([{ allergen: 'peanut' }])).toEqual(['Đậu phộng / lạc']);
    expect(formatStudentAllergyLabels([{ allergen: 'Không' }])).toEqual([]);
  });
});
