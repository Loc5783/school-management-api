'use strict';

/**
 * @fileoverview Bộ suy luận & kiểm duyệt An toàn Dị nguyên trên Món ăn dùng chung 1 nguồn
 * cho cả Backend và Frontend — [P0-4].
 *
 * Nguyên tắc bắt buộc:
 * 1. Bỏ nhãn chung mơ hồ "Khay Dị ứng"; luôn hiển thị cụ thể:
 *    - "Thay thế cho: ..." (chỉ liệt kê nhóm dị nguyên món này thực sự thay thế và KHÔNG chứa)
 *    - "Chứa: ..." (liệt kê đầy đủ nhóm dị nguyên có trong món theo cả mã `allergens`, nguyên liệu và tên món)
 * 2. Khi xếp khay thay thế cho trẻ, TUYỆT ĐỐI chặn mọi món có chứa chất trẻ dị ứng,
 *    kể cả khi món đó được gắn cờ `isAllergyAlternative: true`.
 */

const {
  cleanDeclarationString,
  getEffectiveStudentAllergies,
  isNegativeHealthValue,
  stripVietnameseDiacritics
} = require('./healthDeclarationNormalizer');

const ALLERGEN_SHORT_LABELS_VI = Object.freeze({
  milk: 'sữa bò',
  egg: 'trứng',
  fish: 'cá',
  crustacean: 'tôm, cua',
  mollusc: 'nhuyễn thể',
  peanut: 'đậu phộng',
  tree_nut: 'hạt cây',
  soy: 'đậu nành',
  gluten: 'gluten',
  sesame: 'mè / vừng'
});

/**
 * Loại bỏ các cụm phủ định / mục đích thay thế trong ngoặc hoặc mệnh đề ("Không sữa bò", "Thay thế sữa bò"...)
 * trước khi quét tên món/nguyên liệu để tránh nhận nhầm chất được thay thế thành chất có trong món.
 *
 * @param {unknown} rawText
 * @returns {string}
 */
const stripAllergenNegationClauses = (rawText) => {
  const cleaned = cleanDeclarationString(rawText);
  if (!cleaned) return '';
  return cleaned
    .replace(/\([^)]*(?:không|thay\s*thế|loại\s*trừ|tách)[^)]*\)/gi, ' ')
    .replace(/\b(?:không\s+chứa|không\s+dùng|không\s+có|không|thay\s+thế\s+cho|thay\s+thế\s+dị\s+ứng|thay\s+thế)\s+[^,.;/()]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Tạo bộ hàm kiểm tra dị nguyên món ăn dựa trên hàm `resolveAllergenGroups` từ `allergenFormatter`.
 * @param {{ ALLERGEN_CODES: ReadonlyArray<string>, resolveAllergenGroups: (raw: unknown) => Array<string> }} deps
 */
const createDishAllergySafetyHelpers = ({ ALLERGEN_CODES, resolveAllergenGroups }) => {
  /**
   * Bóc tách toàn bộ mã nhóm dị nguyên thực sự CÓ TRONG MÓN ĂN (kết hợp mảng `allergens`,
   * danh sách `ingredients` và tên món đã khử mệnh đề phủ định).
   *
   * @param {object} dish
   * @returns {Array<string>}
   */
  const extractDishAllergenCodes = (dish) => {
    if (!dish || typeof dish !== 'object') return [];
    const found = new Set();

    const addFromList = (arr) => {
      if (!Array.isArray(arr)) return;
      for (const item of arr) {
        for (const code of resolveAllergenGroups(item)) {
          found.add(code);
        }
      }
    };

    addFromList(dish.allergens);

    if (Array.isArray(dish.ingredients)) {
      for (const ing of dish.ingredients) {
        if (!ing) continue;
        addFromList(ing.allergens);
        const positiveIngName = stripAllergenNegationClauses(ing.ingredientName || ing.name || '');
        for (const code of resolveAllergenGroups(positiveIngName)) {
          found.add(code);
        }
      }
    }

    const positiveDishName = stripAllergenNegationClauses(dish.name || dish.dishName || '');
    for (const code of resolveAllergenGroups(positiveDishName)) {
      found.add(code);
    }

    return ALLERGEN_CODES.filter((code) => found.has(code));
  };

  /**
   * Suy luận danh sách nhóm dị nguyên mà một món thay thế (`isAllergyAlternative`) dùng để thay thế.
   * Không bao giờ trả về nhóm dị nguyên mà chính món đó đang chứa.
   *
   * @param {object} dish
   * @param {Array<string>} [precomputedContains]
   * @returns {Array<string>}
   */
  const inferDishReplacedAllergens = (dish, precomputedContains = null) => {
    if (!dish || typeof dish !== 'object') return [];
    const explicitReplaces = Array.isArray(dish.replacesAllergens) ? dish.replacesAllergens : [];
    if (!dish.isAllergyAlternative && explicitReplaces.length === 0) return [];

    const containsSet = new Set(precomputedContains || extractDishAllergenCodes(dish));
    const candidates = new Set();

    for (const raw of explicitReplaces) {
      for (const code of resolveAllergenGroups(raw)) {
        if (!containsSet.has(code)) candidates.add(code);
      }
    }

    if (candidates.size === 0) {
      const contextText = `${dish.name || ''} ${dish.nutritionQualityNote || ''}`;
      const ascii = stripVietnameseDiacritics(contextText);

      // Bắt các cụm nêu rõ mục đích thay thế / không chứa trong tên hoặc ghi chú dinh dưỡng của món
      if (/(sua bo|lactose|dam sua|khong sua)/i.test(ascii)) candidates.add('milk');
      if (/(khong hai san|di ung hai san)/i.test(ascii)) {
        candidates.add('crustacean');
        candidates.add('mollusc');
        candidates.add('fish');
      }
      if (/(khong trung|di ung.*trung)/i.test(ascii)) candidates.add('egg');
      if (/(khong dau nanh|di ung.*dau nanh)/i.test(ascii)) candidates.add('soy');
      if (/(khong hat cay|di ung.*hat cay|oc cho\/hanh nhan|oc cho, hanh nhan)/i.test(ascii)) {
        candidates.add('tree_nut');
      }
      if (/(khong dau phong|khong lac)/i.test(ascii)) candidates.add('peanut');
      if (/(khong gluten|khong lua mi)/i.test(ascii)) candidates.add('gluten');

      // Nếu món có cờ `isAllergyAlternative` nhưng ghi chú chung theo nhóm bữa ăn -> gán theo nhóm thực phẩm chuẩn
      if (candidates.size === 0) {
        const category = String(dish.category || '').toLowerCase();
        const defaultsByCategory =
          category === 'beverage'
            ? ['milk']
            : category === 'main_course' || category === 'soup'
              ? ['crustacean', 'mollusc', 'fish', 'egg', 'milk']
              : ['milk', 'egg', 'gluten'];
        for (const code of defaultsByCategory) {
          candidates.add(code);
        }
      }
    }

    return ALLERGEN_CODES.filter((code) => candidates.has(code) && !containsSet.has(code));
  };

  /**
   * Tạo bộ nhãn hiển thị tường minh cho món ăn (thay thế hoàn toàn nhãn chung "Khay Dị ứng"):
   * - `replacesBadgeText`: ví dụ `"Thay thế cho: sữa bò"`
   * - `containsBadgeText`: ví dụ `"Chứa: hạt cây"`
   *
   * @param {object} dish
   * @returns {{
   *   containsCodes: Array<string>,
   *   containsLabels: Array<string>,
   *   containsBadgeText: string,
   *   replacesCodes: Array<string>,
   *   replacesLabels: Array<string>,
   *   replacesBadgeText: string
   * }}
   */
  const describeDishAllergyBadges = (dish) => {
    const containsCodes = extractDishAllergenCodes(dish);
    const containsLabels = containsCodes.map((c) => ALLERGEN_SHORT_LABELS_VI[c] || c);
    const replacesCodes = inferDishReplacedAllergens(dish, containsCodes);
    const replacesLabels = replacesCodes.map((c) => ALLERGEN_SHORT_LABELS_VI[c] || c);

    return {
      containsCodes,
      containsLabels,
      containsBadgeText: containsLabels.length > 0 ? `Chứa: ${containsLabels.join(', ')}` : '',
      replacesCodes,
      replacesLabels,
      replacesBadgeText: replacesLabels.length > 0 ? `Thay thế cho: ${replacesLabels.join(', ')}` : ''
    };
  };

  /**
   * Kiểm tra một món ăn (dù là món thường hay `isAllergyAlternative: true`) có chứa chất gây dị ứng
   * đối với một học sinh / danh sách dị ứng cụ thể hay không.
   *
   * @param {object} dish
   * @param {object|Array<object|string>} studentOrAllergies
   * @returns {{ hasConflict: boolean, matchedCodes: Array<string>, matchedTerms: Array<string> }}
   */
  const evaluateDishConflictForStudent = (dish, studentOrAllergies) => {
    if (!dish) return { hasConflict: false, matchedCodes: [], matchedTerms: [] };
    const dishCodes = new Set(extractDishAllergenCodes(dish));
    const positiveSearchText = stripVietnameseDiacritics(
      `${stripAllergenNegationClauses(dish.name || dish.dishName || '')} ${
        Array.isArray(dish.ingredients)
          ? dish.ingredients.map((i) => stripAllergenNegationClauses(i?.ingredientName || i?.name || '')).join(' ')
          : ''
      }`
    );

    const studentObj = Array.isArray(studentOrAllergies)
      ? { allergies: studentOrAllergies }
      : (studentOrAllergies || {});
    const entries = getEffectiveStudentAllergies(studentObj);

    const matchedCodes = new Set();
    const matchedTerms = new Set();

    for (const entry of entries) {
      const rawAllergen = cleanDeclarationString(entry?.allergen);
      const rawNote = cleanDeclarationString(entry?.note);
      const combined = `${isNegativeHealthValue(rawAllergen) ? '' : rawAllergen} ${
        isNegativeHealthValue(rawNote) ? '' : rawNote
      }`.trim();
      if (!combined) continue;

      const groups = resolveAllergenGroups(combined);
      for (const g of groups) {
        if (dishCodes.has(g)) {
          matchedCodes.add(g);
          matchedTerms.add(ALLERGEN_SHORT_LABELS_VI[g] || g);
        }
      }

      // Đối chiếu thêm nguyên văn chất dị ứng ngoài 10 nhóm chuẩn (VD: "đậu đỏ", "thịt bò", "mật ong", "dâu tây")
      const candidateRaw = /^kh[aá]c$|^other$/i.test(rawAllergen) ? rawNote : rawAllergen;
      const asciiTerm = stripVietnameseDiacritics(candidateRaw);
      if (asciiTerm && asciiTerm.length >= 3 && !ALLERGEN_CODES.includes(asciiTerm)) {
        const escaped = asciiTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp(`(^|[\\s,;/()+-])${escaped}($|[\\s,;/()+-])`, 'i').test(positiveSearchText)) {
          matchedTerms.add(candidateRaw);
        }
      }
    }

    return {
      hasConflict: matchedCodes.size > 0 || matchedTerms.size > 0,
      matchedCodes: [...matchedCodes],
      matchedTerms: [...matchedTerms]
    };
  };

  return {
    ALLERGEN_SHORT_LABELS_VI,
    stripAllergenNegationClauses,
    extractDishAllergenCodes,
    inferDishReplacedAllergens,
    describeDishAllergyBadges,
    evaluateDishConflictForStudent
  };
};

module.exports = {
  ALLERGEN_SHORT_LABELS_VI,
  stripAllergenNegationClauses,
  createDishAllergySafetyHelpers
};
