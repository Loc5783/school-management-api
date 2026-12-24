'use strict';

/**
 * @fileoverview Bộ chuẩn hóa Nhóm dị nguyên & Định dạng Hiển thị Dị ứng dùng chung 1 nguồn
 * cho toàn bộ Backend và Frontend — [P0-2].
 *
 * Nguyên tắc cốt lõi:
 * 1. Luôn giữ NGUYÊN VĂN lời khai của phụ huynh / hồ sơ gốc, kèm nhóm dị nguyên đã chuẩn hóa:
 *    - "Cá biển" -> "Cá biển [Nhóm: Cá]"
 *    - "Hải sản (tôm, cua, mực)" -> "Hải sản (tôm, cua, mực) [Nhóm: Giáp xác, Nhuyễn thể]"
 * 2. Một chuỗi khai báo có thể khớp ĐỒNG THỜI nhiều nhóm dị nguyên (VD: vừa Giáp xác vừa Nhuyễn thể);
 *    tuyệt đối không dừng ở nhóm đầu tiên làm rơi mất chất gây dị ứng (như "mực").
 */

const {
  cleanDeclarationString,
  getEffectiveStudentAllergies,
  isNegativeHealthValue,
  stripVietnameseDiacritics
} = require('./healthDeclarationNormalizer');
const { createDishAllergySafetyHelpers } = require('./dishAllergySafety');

const ALLERGEN_CODES = Object.freeze([
  'gluten',
  'crustacean',
  'fish',
  'egg',
  'milk',
  'peanut',
  'soy',
  'sesame',
  'tree_nut',
  'mollusc'
]);

const ALLERGEN_GROUP_LABELS_VI = Object.freeze({
  gluten: 'Gluten / lúa mì',
  crustacean: 'Giáp xác',
  fish: 'Cá',
  egg: 'Trứng',
  milk: 'Sữa bò / Lactose',
  peanut: 'Đậu phộng / lạc',
  soy: 'Đậu nành',
  sesame: 'Mè / vừng',
  tree_nut: 'Hạt cây',
  mollusc: 'Nhuyễn thể'
});

const SEVERITY_LABELS_VI = Object.freeze({
  mild: 'Nhẹ',
  moderate: 'Vừa',
  severe: 'Nặng',
  anaphylaxis: 'Nguy cơ sốc phản vệ'
});

// Từ khóa nhận diện từng nhóm dị nguyên (đối chiếu theo ranh giới từ an toàn, không khớp nhầm chuỗi con)
const GROUP_ALIASES = Object.freeze({
  gluten: ['gluten', 'wheat', 'lúa mì', 'lua mi', 'bột mì', 'bot mi', 'lúa mạch', 'lua mach', 'yến mạch', 'celiac'],
  crustacean: ['crustacean', 'shrimp', 'prawn', 'crab', 'lobster', 'giáp xác', 'giap xac', 'tôm', 'tom', 'cua', 'ghẹ', 'ghe', 'tép', 'tep', 'bề bề'],
  fish: ['fish', 'cá', 'ca bien', 'cá biển', 'cá hồi', 'ca hoi', 'cá quả', 'cá lóc', 'cá thu', 'cá basa', 'cá trắm', 'cá chép', 'cá rô', 'cá ngừ', 'lươn'],
  egg: ['egg', 'eggs', 'trứng', 'trung', 'lòng đỏ', 'lòng trắng'],
  milk: ['milk', 'dairy', 'lactose', 'casein', 'whey', 'sữa bò', 'sua bo', 'sữa tươi', 'sua tuoi', 'phô mai', 'bơ sữa', 'sữa', 'sua'],
  peanut: ['peanut', 'peanuts', 'đậu phộng', 'dau phong', 'lạc', 'lac', 'bơ đậu phộng'],
  soy: ['soy', 'soya', 'soybean', 'đậu nành', 'dau nanh', 'đậu tương', 'đậu phụ', 'tào phớ'],
  sesame: ['sesame', 'mè', 'vừng', 'vung', 'dầu mè'],
  tree_nut: ['tree_nut', 'tree nut', 'hạt cây', 'hat cay', 'óc chó', 'oc cho', 'hạnh nhân', 'hanh nhan', 'hạt điều', 'hat dieu', 'mắc ca', 'macca', 'hạt dẻ', 'hạt thông', 'hạt phỉ'],
  mollusc: ['mollusc', 'mollusk', 'nhuyễn thể', 'nhuyen the', 'nghêu', 'ngheu', 'ngao', 'sò', 'so', 'ốc', 'oc', 'mực', 'muc', 'bạch tuộc', 'bach tuoc', 'hàu', 'hau', 'vẹm', 'hải sản có vỏ']
});

const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const hasWordMatch = (haystackLower, haystackAscii, alias) => {
  const aliasLower = alias.toLowerCase();
  const boundary = '(^|[\\s,;/()\\[\\].+-])';
  const endBoundary = '($|[\\s,;/()\\[\\].+-])';
  if (/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(aliasLower)) {
    return new RegExp(`${boundary}${escapeRegex(aliasLower)}${endBoundary}`, 'i').test(haystackLower);
  }
  const target = /^[a-z0-9_ ]+$/.test(aliasLower) ? haystackAscii : haystackLower;
  // Tránh khớp từ đơn không dấu 'ca' / 'so' / 'oc' / 'me' / 'trung' dễ đụng âm tiết tiếng Việt khác (VD: "thanh trùng", "tiệt trùng" != "trứng")
  if (['ca', 'so', 'oc', 'me', 'trung'].includes(aliasLower)) {
    return new RegExp(`${boundary}${escapeRegex(alias)}${endBoundary}`, 'i').test(haystackLower);
  }
  return new RegExp(`${boundary}${escapeRegex(aliasLower)}${endBoundary}`, 'i').test(target);
};

/**
 * Kiểm tra chuỗi có phải mã dị nguyên chuẩn nội bộ (`fish`, `crustacean`...) hay không.
 * @param {unknown} raw
 * @returns {boolean}
 */
const isStandardAllergenCode = (raw) =>
  ALLERGEN_CODES.includes(cleanDeclarationString(raw).toLowerCase());

/**
 * Bóc tách TẤT CẢ các nhóm dị nguyên chuẩn xuất hiện trong một chuỗi khai báo.
 * Ví dụ:
 * - `"Cá biển"` -> `['fish']`
 * - `"Hải sản (tôm, cua, mực)"` -> `['crustacean', 'mollusc']`
 * - `"Hải sản"` (không ghi chi tiết con gì) -> `['crustacean', 'mollusc', 'fish']`
 *
 * @param {unknown} rawText
 * @returns {Array<string>}
 */
const NON_EGG_TRUNG_PHRASES_REGEX =
  /\b(miền\s+trung|mien\s+trung|trung\s+bộ|trung\s+bo|trung\s+thu|trung\s+tâm|trung\s+tam|trung\s+bình|trung\s+binh|trung\s+hòa|trung\s+hoa|trung\s+quốc|trung\s+quoc|tập\s+trung|tap\s+trung|đặc\s+trưng|dac\s+trung)\b/gi;

const resolveAllergenGroups = (rawText) => {
  const cleaned = cleanDeclarationString(rawText);
  if (!cleaned || isNegativeHealthValue(cleaned)) return [];

  const lower = cleaned.toLowerCase();
  if (ALLERGEN_CODES.includes(lower)) return [lower];
  if (lower === 'other' || lower === 'khác' || lower === 'khac') return [];

  const ascii = stripVietnameseDiacritics(lower);
  const eggSafeLower = lower.replace(NON_EGG_TRUNG_PHRASES_REGEX, ' ');
  const eggSafeAscii = stripVietnameseDiacritics(eggSafeLower);
  const matched = [];

  for (const code of ALLERGEN_CODES) {
    // Tránh nhận nhầm "sữa hạt óc chó" là sữa bò (`milk`) khi chuỗi ghi rõ "sữa hạt / sữa đậu"
    if (code === 'milk' && /sữa\s+(hạt|đậu|gạo|yến mạch|hạnh nhân|óc chó)/i.test(lower) && !/sữa\s+bò|lactose|dairy/i.test(lower)) {
      continue;
    }
    const targetLower = code === 'egg' ? eggSafeLower : lower;
    const targetAscii = code === 'egg' ? eggSafeAscii : ascii;
    const aliases = GROUP_ALIASES[code] || [];
    if (aliases.some((alias) => targetLower === alias.toLowerCase() || hasWordMatch(targetLower, targetAscii, alias))) {
      matched.push(code);
    }
  }

  // Nếu phụ huynh chỉ ghi chung "Hải sản" / "Seafood" mà chưa liệt kê tôm/cua/mực/cá cụ thể -> bao phủ cả 3 nhóm hải sản để Bếp an toàn
  if (matched.length === 0 && /\b(hai san|seafood|shellfish)\b/.test(ascii)) {
    if (/\bshellfish\b/.test(ascii)) return ['crustacean', 'mollusc'];
    return ['crustacean', 'mollusc', 'fish'];
  }

  return matched;
};

/**
 * Định dạng hiển thị thống nhất cho 1 mục dị ứng:
 * Luôn giữ nguyên văn lời khai của phụ huynh kèm `[Nhóm: ...]` đã chuẩn hóa.
 *
 * @param {string|object} entry
 * @param {{ includeSeverity?: boolean }} [options]
 * @returns {string}
 */
const formatSingleAllergyDisplay = (entry, options = {}) => {
  const { includeSeverity = false } = options;
  if (!entry) return '';

  const obj = typeof entry === 'string' ? { allergen: entry } : entry;
  const rawAllergen = cleanDeclarationString(obj.allergen);
  const rawLabelFallback = cleanDeclarationString(
    String(obj.rawTerm || obj.allergenLabel || '').replace(/\s*\[Nhóm:[^\]]+\]\s*$/i, '')
  );
  const rawNote = cleanDeclarationString(obj.note);
  const effectiveNote = rawNote || (rawLabelFallback && stripVietnameseDiacritics(rawLabelFallback) !== stripVietnameseDiacritics(rawAllergen) ? rawLabelFallback : '');
  const cleanNote = isNegativeHealthValue(effectiveNote) ? '' : effectiveNote;

  if ((!rawAllergen || isNegativeHealthValue(rawAllergen)) && !cleanNote) return '';

  const isOtherPlaceholder = /^kh[aá]c$|^other$/i.test(rawAllergen);
  const isCode = isStandardAllergenCode(rawAllergen);

  let baseText = '';
  if (isCode) {
    const code = rawAllergen.toLowerCase();
    if (cleanNote) {
      const multiGroups = resolveAllergenGroups(`${code} ${cleanNote}`);
      const groupList = multiGroups.length > 0 ? multiGroups : [code];
      const groupText = groupList.map((g) => ALLERGEN_GROUP_LABELS_VI[g] || g).join(', ');
      const sameAsSingleGroup =
        groupList.length === 1 &&
        stripVietnameseDiacritics(cleanNote) === stripVietnameseDiacritics(groupText);
      baseText = sameAsSingleGroup ? cleanNote : `${cleanNote} [Nhóm: ${groupText}]`;
    } else {
      baseText = ALLERGEN_GROUP_LABELS_VI[code] || rawAllergen;
    }
  } else {
    const verbatimCore = isOtherPlaceholder ? cleanNote : rawAllergen;
    const extraDetail = !isOtherPlaceholder && cleanNote ? ` (${cleanNote})` : '';
    const verbatimFull = `${verbatimCore}${extraDetail}`.trim();
    if (!verbatimFull) return '';

    const groups = resolveAllergenGroups(`${verbatimCore} ${cleanNote}`.trim());
    if (groups.length > 0) {
      const groupText = groups.map((g) => ALLERGEN_GROUP_LABELS_VI[g]).join(', ');
      const sameAsGroup =
        groups.length === 1 &&
        stripVietnameseDiacritics(verbatimCore) === stripVietnameseDiacritics(groupText);
      baseText = sameAsGroup ? verbatimFull : `${verbatimFull} [Nhóm: ${groupText}]`;
    } else {
      baseText = `${verbatimFull} [Nhóm: Khác]`;
    }
  }

  if (!includeSeverity) return baseText;
  const sevKey = String(obj.severity || 'moderate').trim();
  const sevLabel = SEVERITY_LABELS_VI[sevKey] || SEVERITY_LABELS_VI.moderate;
  return `${baseText} · Mức độ: ${sevLabel}`;
};

/**
 * Định dạng danh sách dị ứng của một học sinh thành mảng chuỗi thống nhất dùng chung cho mọi trang.
 * @param {Array<object>|object} studentOrAllergies
 * @param {{ includeSeverity?: boolean }} [options]
 * @returns {Array<string>}
 */
const GENERIC_GROUP_LABEL_ASCII_TO_CODE = Object.freeze({
  gluten: 'gluten',
  'gluten / lua mi': 'gluten',
  'lua mi': 'gluten',
  crustacean: 'crustacean',
  'giap xac': 'crustacean',
  fish: 'fish',
  ca: 'fish',
  egg: 'egg',
  trung: 'egg',
  milk: 'milk',
  sua: 'milk',
  'sua bo': 'milk',
  'sua bo / lactose': 'milk',
  peanut: 'peanut',
  'dau phong': 'peanut',
  'dau phong / lac': 'peanut',
  soy: 'soy',
  'dau nanh': 'soy',
  sesame: 'sesame',
  me: 'sesame',
  'me / vung': 'sesame',
  tree_nut: 'tree_nut',
  'hat cay': 'tree_nut',
  mollusc: 'mollusc',
  'nhuyen the': 'mollusc'
});

const formatStudentAllergyLabels = (studentOrAllergies, options = {}) => {
  const studentObj = Array.isArray(studentOrAllergies)
    ? { allergies: studentOrAllergies }
    : (studentOrAllergies || {});
  const effective = getEffectiveStudentAllergies(studentObj);

  // Bước 1: Thu thập các nhóm dị nguyên đã được bao phủ bởi dòng khai báo nguyên văn chi tiết của Phụ huynh
  const coveredByDetailedEntry = new Set();
  const staged = [];

  for (const item of effective) {
    const formatted = formatSingleAllergyDisplay(item, options);
    if (!formatted) continue;

    const obj = typeof item === 'string' ? { allergen: item } : (item || {});
    const rawAllergen = cleanDeclarationString(obj.allergen);
    const rawLabelFallback = cleanDeclarationString(
      String(obj.rawTerm || obj.allergenLabel || '').replace(/\s*\[Nhóm:[^\]]+\]\s*$/i, '')
    );
    const rawNote = cleanDeclarationString(obj.note);
    const effectiveNote = rawNote || (rawLabelFallback && stripVietnameseDiacritics(rawLabelFallback) !== stripVietnameseDiacritics(rawAllergen) ? rawLabelFallback : '');
    const cleanNote = isNegativeHealthValue(effectiveNote) ? '' : effectiveNote;
    const asciiAllergen = stripVietnameseDiacritics(rawAllergen);
    const genericGroupCode = !cleanNote ? (GENERIC_GROUP_LABEL_ASCII_TO_CODE[asciiAllergen] || '') : '';
    const isGenericGroupOnly = Boolean(genericGroupCode);

    if (!isGenericGroupOnly) {
      const verbatimGroups = resolveAllergenGroups(`${rawAllergen} ${cleanNote}`.trim());
      for (const g of verbatimGroups) {
        coveredByDetailedEntry.add(g);
      }
    }

    staged.push({
      formatted,
      isGenericGroupOnly,
      genericGroupCode
    });
  }

  // Bước 2: Bỏ các nhãn nhóm đơn lẻ bị trùng lặp khi dòng nguyên văn chi tiết đã gắn kèm [Nhóm: ...] tương ứng
  const seen = new Set();
  const result = [];
  for (const entry of staged) {
    if (entry.isGenericGroupOnly && coveredByDetailedEntry.has(entry.genericGroupCode)) {
      continue;
    }
    const dedupKey = stripVietnameseDiacritics(entry.formatted);
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    result.push(entry.formatted);
  }
  return result;
};

const dishAllergySafetyHelpers = createDishAllergySafetyHelpers({
  ALLERGEN_CODES,
  resolveAllergenGroups
});

module.exports = {
  ALLERGEN_CODES,
  ALLERGEN_GROUP_LABELS_VI,
  SEVERITY_LABELS_VI,
  isStandardAllergenCode,
  resolveAllergenGroups,
  formatSingleAllergyDisplay,
  formatStudentAllergyLabels,
  ...dishAllergySafetyHelpers
};
