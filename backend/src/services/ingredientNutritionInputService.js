'use strict';

/**
 * Chuẩn hóa & kiểm tra số liệu dinh dưỡng /100g do TRƯỜNG TỰ KHAI BÁO cho nguyên liệu riêng
 * (nguyên liệu chuẩn hệ thống lấy từ Bảng Thành phần Thực phẩm Việt Nam, không qua đây).
 */

const NUTRIENT_FIELDS = [
    { key: 'caloriesPer100g', label: 'Năng lượng (Kcal/100g)', max: 900 },
    { key: 'proteinPer100g', label: 'Chất đạm (g/100g)', max: 100 },
    { key: 'fatPer100g', label: 'Chất béo (g/100g)', max: 100 },
    { key: 'carbsPer100g', label: 'Chất bột đường (g/100g)', max: 100 },
    { key: 'fiberPer100g', label: 'Chất xơ (g/100g)', max: 100 },
    { key: 'calciumMgPer100g', label: 'Canxi (mg/100g)', max: 2500 },
    { key: 'ironMgPer100g', label: 'Sắt (mg/100g)', max: 100 },
    { key: 'zincMgPer100g', label: 'Kẽm (mg/100g)', max: 100 },
    { key: 'vitaminAMcgPer100g', label: 'Vitamin A (mcg/100g)', max: 30000 },
    { key: 'vitaminCMgPer100g', label: 'Vitamin C (mg/100g)', max: 3000 },
    { key: 'vitaminDMcgPer100g', label: 'Vitamin D (mcg/100g)', max: 300 },
    { key: 'sodiumMgPer100g', label: 'Natri (mg/100g)', max: 40000 }
];

const SCHOOL_SELF_DECLARED_SOURCE = {
    legalSourceCode: 'SCHOOL_SELF_DECLARED',
    legalSourceCitation: 'Trường tự khai báo (chưa đối chiếu Bảng Thành phần Thực phẩm Việt Nam - Viện Dinh dưỡng)'
};

// Gợi ý dị nguyên theo tên nguyên liệu (bếp vẫn có thể bỏ bớt khi sửa)
const ALLERGEN_NAME_HINTS = [
    { code: 'crustacean', pattern: /tôm|cua|ghẹ|tép|hùm/ },
    // So khớp nguyên từ: không nhầm "Quốc" (Hàn Quốc, quốc gia) thành "ốc"
    { code: 'mollusc', pattern: /(^|[^\p{L}])(nghêu|ngao|sò|ốc|hến|mực|bạch tuộc|hàu)(?!\p{L})/u },
    { code: 'fish', pattern: /(^|\s)cá(\s|$)|lươn|chạch|cá hồi|cá thu|cá basa|cá lóc|cá quả|cá rô|cá chép|nước mắm/ },
    { code: 'egg', pattern: /trứng/ },
    { code: 'milk', pattern: /sữa(?! đậu| hạt| gạo| dừa)|phô mai|bơ lạt|bơ động vật|váng sữa|kem tươi/ },
    { code: 'peanut', pattern: /đậu phộng|lạc(\s|$)/ },
    { code: 'tree_nut', pattern: /óc chó|hạnh nhân|hạt điều|hạt dẻ|mắc ca|hồ đào/ },
    { code: 'soy', pattern: /đậu nành|đậu phụ|đậu hũ|tào phớ|tàu hũ|sữa đậu|nước tương|xì dầu|tương/ },
    { code: 'gluten', pattern: /bột mì|lúa mì|bánh mì|mì sợi|(^|\s)mì(\s|$)|nui|mì ống|yến mạch|lúa mạch/ },
    { code: 'sesame', pattern: /(^|\s)mè(\s|$)|vừng/ }
];

const buildError = (message, statusCode = 422) => Object.assign(new Error(message), { statusCode });

const suggestAllergensFromName = (name = '') => {
    const text = String(name || '').toLocaleLowerCase('vi-VN');
    return ALLERGEN_NAME_HINTS.filter(({ pattern }) => pattern.test(text)).map(({ code }) => code);
};

/**
 * @param {object} body  dữ liệu gửi lên
 * @param {object} current  bản ghi hiện tại (khi cập nhật) để kiểm tra chéo đạm–béo–bột–kcal
 * @returns {object} các trường dinh dưỡng hợp lệ có trong body
 */
const parseIngredientNutritionInput = (body = {}, current = {}) => {
    const result = {};
    for (const { key, label, max } of NUTRIENT_FIELDS) {
        const raw = body[key];
        if (raw === undefined || raw === null || raw === '') continue;
        const num = typeof raw === 'boolean' || typeof raw === 'object' ? NaN : Number(raw);
        if (!Number.isFinite(num) || num < 0) throw buildError(`${label} phải là số không âm`);
        if (num > max) throw buildError(`${label} không hợp lý (tối đa ${max.toLocaleString('vi-VN')})`);
        result[key] = Math.round(num * 100) / 100;
    }

    const merged = { ...current, ...result };
    const p = Number(merged.proteinPer100g) || 0;
    const f = Number(merged.fatPer100g) || 0;
    const c = Number(merged.carbsPer100g) || 0;
    const fiber = Number(merged.fiberPer100g) || 0;
    if (p + f + c + fiber > 100) {
        throw buildError(`Tổng đạm + béo + bột đường + xơ (${Math.round((p + f + c + fiber) * 10) / 10}g) không thể vượt 100g trong 100g thực phẩm`);
    }
    const kcal = Number(merged.caloriesPer100g) || 0;
    const macroKcal = 4 * p + 9 * f + 4 * c;
    const touchedEnergy = ['caloriesPer100g', 'proteinPer100g', 'fatPer100g', 'carbsPer100g'].some((k) => k in result);
    // Chỉ so 2 chiều khi đã khai ĐỦ đạm, béo, bột đường; khai thiếu thì phần chưa khai chỉ có thể làm TĂNG năng lượng,
    // nên chỉ kiểm tra Kcal không thấp hơn phần năng lượng đã khai.
    const isDeclared = (key) => key in result
        || (Array.isArray(current.declaredNutrients) ? current.declaredNutrients.includes(key) : Number(current[key]) > 0);
    const hasAllMacros = ['proteinPer100g', 'fatPer100g', 'carbsPer100g'].every(isDeclared);
    if (touchedEnergy && kcal > 0 && macroKcal > 0) {
        const tolerance = Math.max(30, kcal * 0.2);
        const mismatch = hasAllMacros ? Math.abs(kcal - macroKcal) > tolerance : macroKcal - kcal > tolerance;
        if (mismatch) {
            throw buildError(
                `Năng lượng ${kcal} Kcal không khớp với đạm/béo/bột đường đã nhập (4×${p} + 9×${f} + 4×${c} = ${Math.round(macroKcal)} Kcal). Vui lòng kiểm tra lại số liệu.`
            );
        }
    }
    return result;
};

module.exports = {
    NUTRIENT_FIELDS,
    SCHOOL_SELF_DECLARED_SOURCE,
    suggestAllergensFromName,
    parseIngredientNutritionInput
};
