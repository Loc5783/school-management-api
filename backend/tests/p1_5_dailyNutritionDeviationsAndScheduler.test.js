'use strict';

/**
 * @fileoverview [P1-5] Kiểm thử tự động phát hiện lệch chuẩn dinh dưỡng từng ngày kèm số lượng lệch,
 * chặn món (Nhũ nhi) khỏi bộ xếp tự động khối Mẫu giáo / Toàn trường, và hạn chế lặp món xuyên tuần.
 */

const { reviewMenuNutrition } = require('../src/services/menuNutritionReviewService');
const {
  isDishEligibleForAge,
  generateSmartWeeklyMenu
} = require('../src/services/pediatricNutritionScienceService');
const { VIETNAM_PRESCHOOL_DISHES } = require('../src/constants/vietnamPreschoolDishCatalog');

describe('[P1-5] Per-day Nutrition Deviation Alerts & Preschool Smart Menu Age/Repeat Guard', () => {
  test('1. Phát hiện chính xác 4 ngày lệch chuẩn trong báo cáo QA kèm con số lệch cụ thể', () => {
    const sampleMenu = {
      mealScheduleMode: 'full_boarding_breakfast',
      days: [
        // Thứ Hai: 823 Kcal, béo 21.2% (P=18%, F=21.2%, C=60.8% -> sửa C=58.8%, P=20%)
        { dayOfWeek: 'monday', totalCalories: 823, totalProtein: 41.15, totalFat: 19.38, totalCarbs: 121.0 },
        // Thứ Ba: 900 Kcal, béo 23.4%, bột 62.2% (đạm 14.4%)
        { dayOfWeek: 'tuesday', totalCalories: 900, totalProtein: 32.4, totalFat: 23.4, totalCarbs: 139.95 },
        // Thứ Tư: 900 Kcal, đạm 20.8%, béo 19.7%, bột 59.5%
        { dayOfWeek: 'wednesday', totalCalories: 900, totalProtein: 46.8, totalFat: 19.7, totalCarbs: 133.88 },
        // Thứ Năm: 900 Kcal, đạm 18.2%, béo 32.0%, bột 49.8%
        { dayOfWeek: 'thursday', totalCalories: 900, totalProtein: 40.95, totalFat: 32.0, totalCarbs: 112.05 },
        // Thứ Sáu: trong khoảng chuẩn
        { dayOfWeek: 'friday', totalCalories: 920, totalProtein: 39.1, totalFat: 30.6, totalCarbs: 133.0 }
      ]
    };

    const result = reviewMenuNutrition(sampleMenu, 'preschool');
    expect(result.blockers).toHaveLength(0);

    const joined = result.warnings.join('\n');
    expect(joined).toContain('Thứ Hai: 823 Kcal thấp hơn khoảng khuyến nghị 840–1056 Kcal (thiếu 17 Kcal)');
    expect(joined).toContain('Béo 21.2% (lệch -3.8% so với 25–35%)');
    expect(joined).toContain('Thứ Ba: tỷ lệ Béo 23.4% (lệch -1.6% so với 25–35%), Bột đường 62.2% (lệch +2.2% so với 52–60%)');
    expect(joined).toContain('Thứ Tư: tỷ lệ Đạm 20.8% (lệch +0.8% so với 13–20%), Béo 19.7% (lệch -5.3% so với 25–35%)');
    expect(joined).toContain('Thứ Năm: tỷ lệ Bột đường 49.8% (lệch -2.2% so với 52–60%)');
  });

  test('2. Không cho món (Nhũ nhi) / 6-12m lọt vào thực đơn Mẫu giáo hoặc thực đơn chung Toàn trường', () => {
    const infantSoup = VIETNAM_PRESCHOOL_DISHES.find((d) => d.code === 'HN_NN_16');
    expect(infantSoup).toBeDefined();
    expect(isDishEligibleForAge(infantSoup, 'infant')).toBe(true);
    expect(isDishEligibleForAge(infantSoup, 'preschool')).toBe(false);
    expect(isDishEligibleForAge(infantSoup, 'all')).toBe(false);

    const catalogWithIds = VIETNAM_PRESCHOOL_DISHES.map((d, idx) => ({
      ...d,
      _id: `dish_${idx}_${d.code}`,
      status: 'active'
    }));

    const generated = generateSmartWeeklyMenu({
      dishes: catalogWithIds,
      targetAgeGroup: 'preschool',
      mealScheduleMode: 'full_boarding_breakfast',
      seed: 20261221
    });

    const dishById = new Map(catalogWithIds.map((d) => [d._id, d]));
    const allPickedIds = Object.values(generated.planByIds || {})
      .flatMap((daySlots) => Object.values(daySlots).flat());
    const allPickedDishes = allPickedIds.map((id) => dishById.get(id)).filter(Boolean);

    expect(allPickedDishes.length).toBeGreaterThanOrEqual(25);
    const leakedInfantDishes = allPickedDishes.filter(
      (d) => String(d.code || '').startsWith('HN_NN_') || /nhũ nhi/i.test(d.name || '')
    );
    expect(leakedInfantDishes).toHaveLength(0);

    // Kiểm tra hạn chế lặp món xuyên toàn tuần (mỗi món trong kho 220 món chỉ xuất hiện tối đa 1 lần)
    const idCounts = new Map();
    for (const d of allPickedDishes) {
      idCounts.set(d._id, (idCounts.get(d._id) || 0) + 1);
    }
    const repeatedDishes = [...idCounts.entries()].filter(([, cnt]) => cnt > 1);
    expect(repeatedDishes).toHaveLength(0);
  });
});
