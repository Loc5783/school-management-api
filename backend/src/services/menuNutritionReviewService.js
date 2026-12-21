'use strict';

const { resolveNutritionStandard } = require('../constants/nutritionLegalStandards');

const REQUIRED_WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
const DAY_LABELS_VI = { monday: 'Thứ Hai', tuesday: 'Thứ Ba', wednesday: 'Thứ Tư', thursday: 'Thứ Năm', friday: 'Thứ Sáu' };
// Cùng dung sai với bảng cân đối dinh dưỡng ở giao diện (nutritionAnalytics.js)
const KCAL_LOW_FACTOR = 0.9;
const KCAL_HIGH_FACTOR = 1.12;
// Lệch chuẩn nặng -> chặn cứng, không cho gửi duyệt / công bố dù có giải trình
const KCAL_BLOCK_LOW_FACTOR = 0.75;
const KCAL_BLOCK_HIGH_FACTOR = 1.5;
const MAX_SAME_LUNCH_DISH_PER_WEEK = 2;

// Thực đơn lưu song song `mainDishes` và trường cũ `mainDish` (= món đầu): chỉ dùng trường cũ khi mảng rỗng,
// tránh đếm trùng 1 món thành 2 lần.
const toLunchMainItems = (lunch = {}) => (
    Array.isArray(lunch.mainDishes) && lunch.mainDishes.length
        ? lunch.mainDishes
        : (lunch.mainDish && (lunch.mainDish.dishId || lunch.mainDish.dishName) ? [lunch.mainDish] : [])
);

/**
 * Thẩm định dinh dưỡng thực đơn tuần theo MỘT chuẩn pháp lý duy nhất (resolveNutritionStandard theo
 * nhóm tuổi + khung bữa): năng lượng, tỷ lệ P:L:G và lặp món chính bữa trưa.
 * @returns {{ standard, blockers: string[], warnings: string[] }}
 */
const reviewMenuNutrition = (menu = {}, ageGroup = 'preschool') => {
    const standard = resolveNutritionStandard(ageGroup, menu.mealScheduleMode);
    const blockers = [];
    const warnings = [];
    const days = Array.isArray(menu.days) ? menu.days : [];

    REQUIRED_WEEKDAYS.forEach((dow) => {
        const day = days.find((d) => d.dayOfWeek === dow);
        if (!day) return;
        const label = DAY_LABELS_VI[dow];
        const kcal = Number(day.totalCalories) || 0;
        if (kcal < standard.minCalories * KCAL_BLOCK_LOW_FACTOR) {
            blockers.push(`${label}: chỉ đạt ${Math.round(kcal)} Kcal, dưới 75% mức tối thiểu ${standard.minCalories} Kcal (kiểm tra món thiếu số liệu dinh dưỡng hoặc thiếu bữa)`);
            return;
        }
        if (kcal > standard.maxCalories * KCAL_BLOCK_HIGH_FACTOR) {
            blockers.push(`${label}: ${Math.round(kcal)} Kcal, vượt 150% mức tối đa ${standard.maxCalories} Kcal (kiểm tra định lượng hoặc số liệu dinh dưỡng của món)`);
            return;
        }
        if (kcal < standard.minCalories) {
            const diff = Math.round(standard.minCalories - kcal);
            warnings.push(`${label}: ${Math.round(kcal)} Kcal thấp hơn khoảng khuyến nghị ${standard.minCalories}–${standard.maxCalories} Kcal (thiếu ${diff} Kcal)`);
        } else if (kcal > standard.maxCalories) {
            const diff = Math.round(kcal - standard.maxCalories);
            warnings.push(`${label}: ${Math.round(kcal)} Kcal vượt khoảng khuyến nghị ${standard.minCalories}–${standard.maxCalories} Kcal (vượt +${diff} Kcal)`);
        }
        const p = Number(day.totalProtein) || 0;
        const f = Number(day.totalFat) || 0;
        const c = Number(day.totalCarbs) || 0;
        const macroKcal = 4 * p + 9 * f + 4 * c;
        if (macroKcal > 0) {
            const pct = (v) => Math.round(v * 1000 / macroKcal) / 10;
            const ratios = [
                ['Đạm', pct(4 * p), standard.proteinPctRange],
                ['Béo', pct(9 * f), standard.fatPctRange],
                ['Bột đường', pct(4 * c), standard.carbsPctRange]
            ];
            const off = ratios.filter(([, v, range]) => Array.isArray(range) && (v < range[0] || v > range[1]));
            if (off.length) {
                const detail = off
                    .map(([n, v, r]) => {
                        const delta = v < r[0]
                            ? `-${Math.round((r[0] - v) * 10) / 10}%`
                            : `+${Math.round((v - r[1]) * 10) / 10}%`;
                        return `${n} ${v}% (lệch ${delta} so với ${r[0]}–${r[1]}%)`;
                    })
                    .join(', ');
                warnings.push(`${label}: tỷ lệ ${detail}`);
            }
        }
    });

    const lunchDishCount = new Map();
    days.filter((d) => REQUIRED_WEEKDAYS.includes(d.dayOfWeek)).forEach((day) => {
        toLunchMainItems(day.lunch || {}).forEach((item) => {
            const key = item.dishId ? String(item.dishId) : String(item.dishName || '').trim().toLowerCase();
            if (!key) return;
            const entry = lunchDishCount.get(key) || { name: item.dishName || key, count: 0 };
            entry.count += 1;
            lunchDishCount.set(key, entry);
        });
    });
    lunchDishCount.forEach(({ name, count }) => {
        if (count > MAX_SAME_LUNCH_DISH_PER_WEEK) {
            warnings.push(`Món chính bữa trưa "${name}" lặp ${count} lần/tuần (khuyến nghị tối đa ${MAX_SAME_LUNCH_DISH_PER_WEEK})`);
        }
    });

    return { standard, blockers, warnings };
};

module.exports = { reviewMenuNutrition };
