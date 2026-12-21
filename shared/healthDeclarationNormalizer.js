'use strict';

/**
 * @fileoverview Bộ chuẩn hóa Dị ứng, Bệnh lý & Chế độ ăn uống dùng chung 1 nguồn duy nhất
 * cho cả Backend (Node.js/Mongoose/Excel) và Frontend (React/Vite) — [P0-1].
 */

const {
  HEALTH_DECLARATION_STATUS,
  VALID_ALLERGY_SEVERITIES,
  VALID_DIETARY_CODES,
  VALID_FOOD_TEXTURES,
  VALID_MEAL_MODES,
  NEGATIVE_ASCII_TOKENS,
  NEGATIVE_SYMBOL_TOKENS,
  AMBIGUOUS_ASCII_PATTERNS,
  FREE_TEXT_DIETARY_REGEX
} = require('./healthDeclarationTokens');

/**
 * Bỏ dấu tiếng Việt và chuẩn hóa khoảng trắng để so khớp từ khóa không phụ thuộc bộ gõ.
 * @param {unknown} raw
 * @returns {string}
 */
const stripVietnameseDiacritics = (raw) =>
  String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Làm sạch chuỗi khai báo cơ bản (bỏ ký tự điều khiển ẩn và gộp khoảng trắng thừa).
 * @param {unknown} raw
 * @returns {string}
 */
const cleanDeclarationString = (raw) => {
  if (raw == null || typeof raw === 'object' || typeof raw === 'boolean') return '';
  return String(raw)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Kiểm tra một chuỗi có mang nghĩa "Không có / Rỗng" hay không.
 * NOTE: Chỉ khớp toàn bộ token (không khớp chuỗi con), nên "Không dung nạp lactose" luôn trả về `false`.
 * @param {unknown} raw
 * @returns {boolean}
 */
const isNegativeHealthValue = (raw) => {
  const cleaned = cleanDeclarationString(raw);
  if (!cleaned) return true;
  if (NEGATIVE_SYMBOL_TOKENS.has(cleaned)) return true;

  const unwrapped = cleaned
    .replace(/^[([{'"`]+|[)\]}'"`.!;:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!unwrapped) return true;
  if (NEGATIVE_SYMBOL_TOKENS.has(unwrapped)) return true;

  return NEGATIVE_ASCII_TOKENS.has(stripVietnameseDiacritics(unwrapped));
};

/**
 * Kiểm tra giá trị y tế/dị ứng có mơ hồ ("?", "Chưa rõ", "Đang hỏi PH"...) hay không
 * để script chuẩn hóa dữ liệu KHÔNG tự ý xóa mà xuất ra cho người có trách nhiệm xác nhận.
 * @param {unknown} raw
 * @returns {boolean}
 */
const isAmbiguousHealthValue = (raw) => {
  const cleaned = cleanDeclarationString(raw);
  if (!cleaned || isNegativeHealthValue(cleaned)) return false;
  const ascii = stripVietnameseDiacritics(cleaned);
  return AMBIGUOUS_ASCII_PATTERNS.some((pattern) => pattern.test(ascii));
};

/**
 * Tách danh sách dị ứng ngăn cách bởi dấu `,` hoặc `;` nhưng bảo toàn nguyên vẹn nội dung trong ngoặc đơn `(...)`.
 * @param {string} text
 * @returns {Array<string>}
 */
const splitTopLevelHealthItems = (text) => {
  const src = cleanDeclarationString(text);
  if (!src) return [];
  const parts = [];
  let current = '';
  let depth = 0;
  for (const ch of src) {
    if (ch === '(' || ch === '[') depth += 1;
    else if ((ch === ')' || ch === ']') && depth > 0) depth -= 1;

    if ((ch === ',' || ch === ';') && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
};

/**
 * Chuẩn hóa khai báo Dị ứng từ chuỗi Excel, mảng Form hoặc dữ liệu DB.
 * @param {unknown} rawInput
 * @param {{ explicitConfirmedNone?: boolean, declaredStatus?: string }} [options]
 * @returns {{ status: string, allergies: Array<{allergen: string, severity: string, note: string}>, ambiguousItems: Array<string> }}
 */
const normalizeAllergiesDeclaration = (rawInput, options = {}) => {
  const { explicitConfirmedNone = false, declaredStatus = '' } = options;
  let sawExplicitNegative = false;
  const allergies = [];
  const ambiguousItems = [];

  const rawEntries = typeof rawInput === 'string'
    ? (isNegativeHealthValue(rawInput)
        ? (cleanDeclarationString(rawInput) ? [{ allergen: rawInput }] : [])
        : splitTopLevelHealthItems(rawInput).map((token) => ({ allergen: token })))
    : Array.isArray(rawInput)
      ? rawInput
      : [];

  for (const entry of rawEntries) {
    if (entry == null) continue;
    const rawObj = typeof entry === 'string' ? { allergen: entry } : entry;
    const allergen = cleanDeclarationString(rawObj.allergen);
    const rawNote = cleanDeclarationString(rawObj.note || rawObj.reaction);
    const note = isNegativeHealthValue(rawNote) ? '' : rawNote;
    if (rawNote && !note) sawExplicitNegative = true;

    const isOtherPlaceholder = /^kh[aá]c$|^other$/i.test(allergen);
    if (isOtherPlaceholder) {
      if (!note) {
        if (rawNote) sawExplicitNegative = true;
        continue;
      }
      if (isAmbiguousHealthValue(note)) ambiguousItems.push(note);
      const sev = String(rawObj.severity || '').trim();
      allergies.push({
        allergen: 'Khác',
        severity: VALID_ALLERGY_SEVERITIES.has(sev) ? sev : 'moderate',
        note
      });
      continue;
    }

    if (isNegativeHealthValue(allergen)) {
      if (allergen) sawExplicitNegative = true;
      if (!note) continue;
      if (isAmbiguousHealthValue(note)) ambiguousItems.push(note);
      const sev = String(rawObj.severity || '').trim();
      allergies.push({
        allergen: note,
        severity: VALID_ALLERGY_SEVERITIES.has(sev) ? sev : 'moderate',
        note: ''
      });
      continue;
    }

    if (isAmbiguousHealthValue(allergen)) ambiguousItems.push(allergen);
    const sev = String(rawObj.severity || '').trim();
    allergies.push({
      allergen,
      severity: VALID_ALLERGY_SEVERITIES.has(sev) ? sev : 'moderate',
      ...(note ? { note } : { note: '' })
    });
  }

  let status = HEALTH_DECLARATION_STATUS.UNREPORTED;
  if (allergies.length > 0) {
    status = HEALTH_DECLARATION_STATUS.HAS_CONDITION;
  } else if (
    explicitConfirmedNone ||
    declaredStatus === HEALTH_DECLARATION_STATUS.CONFIRMED_NONE ||
    sawExplicitNegative
  ) {
    status = HEALTH_DECLARATION_STATUS.CONFIRMED_NONE;
  }

  return { status, allergies, ambiguousItems };
};

/**
 * Chuẩn hóa khai báo Bệnh lý y tế (`disease`).
 * @param {unknown} rawDisease
 * @param {{ explicitConfirmedNone?: boolean, declaredStatus?: string }} [options]
 * @returns {{ status: string, disease: object, ambiguousItems: Array<string> }}
 */
const normalizeMedicalDeclaration = (rawDisease, options = {}) => {
  const { explicitConfirmedNone = false, declaredStatus = '' } = options;
  let sawExplicitNegative = false;
  const ambiguousItems = [];

  const src = typeof rawDisease === 'string'
    ? { name: rawDisease, description: '', medication: '', note: '' }
    : (rawDisease && typeof rawDisease === 'object' ? rawDisease : {});

  const cleanField = (val) => {
    const str = cleanDeclarationString(val);
    if (!str) return '';
    if (isNegativeHealthValue(str)) {
      sawExplicitNegative = true;
      return '';
    }
    if (isAmbiguousHealthValue(str)) ambiguousItems.push(str);
    return str;
  };

  let name = cleanField(src.name).slice(0, 200);
  let description = cleanField(src.description).slice(0, 500);
  const medication = cleanField(src.medication).slice(0, 300);
  const note = cleanField(src.note).slice(0, 500);

  if (name && description && stripVietnameseDiacritics(name) === stripVietnameseDiacritics(description)) {
    description = '';
  }
  if (!name && description) {
    name = description.slice(0, 200);
    description = '';
  }

  if (!name && !description && !medication && !note) {
    const status = (
      explicitConfirmedNone ||
      declaredStatus === HEALTH_DECLARATION_STATUS.CONFIRMED_NONE ||
      sawExplicitNegative
    )
      ? HEALTH_DECLARATION_STATUS.CONFIRMED_NONE
      : HEALTH_DECLARATION_STATUS.UNREPORTED;
    return { status, disease: {}, ambiguousItems };
  }

  return {
    status: HEALTH_DECLARATION_STATUS.HAS_CONDITION,
    disease: { name, description, medication, note },
    ambiguousItems
  };
};

/**
 * Chuẩn hóa khai báo Chế độ ăn đặc thù (`dietaryRestrictions`, `dietaryNote`, `foodTexture`, `mealProvisionMode`).
 */
const normalizeDietaryDeclaration = (rawInput = {}, options = {}) => {
  const { explicitConfirmedNone = false, declaredStatus = '' } = options;
  const list = Array.isArray(rawInput?.dietaryRestrictions) ? rawInput.dietaryRestrictions : [];
  const dietaryRestrictions = [
    ...new Set(list.map((c) => cleanDeclarationString(c)).filter((c) => VALID_DIETARY_CODES.has(c)))
  ];

  const rawNote = cleanDeclarationString(rawInput?.dietaryNote);
  const isNegNote = Boolean(rawNote && isNegativeHealthValue(rawNote));
  const dietaryNote = isNegNote ? '' : rawNote.slice(0, 500);

  const rawTex = cleanDeclarationString(rawInput?.foodTexture);
  const foodTexture = VALID_FOOD_TEXTURES.has(rawTex) ? rawTex : 'regular';

  const rawMode = cleanDeclarationString(rawInput?.mealProvisionMode);
  const mealProvisionMode = VALID_MEAL_MODES.has(rawMode) ? rawMode : 'school_kitchen';

  const hasCondition =
    dietaryRestrictions.length > 0 ||
    Boolean(dietaryNote) ||
    foodTexture !== 'regular' ||
    mealProvisionMode === 'bring_own_meal';

  let status = HEALTH_DECLARATION_STATUS.UNREPORTED;
  if (hasCondition) {
    status = HEALTH_DECLARATION_STATUS.HAS_CONDITION;
  } else if (
    explicitConfirmedNone ||
    declaredStatus === HEALTH_DECLARATION_STATUS.CONFIRMED_NONE ||
    isNegNote
  ) {
    status = HEALTH_DECLARATION_STATUS.CONFIRMED_NONE;
  }

  return { status, dietaryRestrictions, dietaryNote, foodTexture, mealProvisionMode };
};

const getEffectiveStudentAllergies = (student) => {
  const { allergies } = normalizeAllergiesDeclaration(student?.allergies);
  return allergies.filter(
    (item) => !(/^kh[aá]c$|^other$/i.test(item.allergen) && item.note && FREE_TEXT_DIETARY_REGEX.test(item.note))
  );
};

const hasRealAllergy = (student) => getEffectiveStudentAllergies(student).length > 0;

const getEffectiveStudentDisease = (student) => {
  const { status, disease } = normalizeMedicalDeclaration(student?.disease);
  return status === HEALTH_DECLARATION_STATUS.HAS_CONDITION ? disease : null;
};

const hasRealMedicalCondition = (student) => Boolean(getEffectiveStudentDisease(student));

const hasRealDietaryRestriction = (student) => {
  const norm = normalizeDietaryDeclaration(student);
  if (norm.status === HEALTH_DECLARATION_STATUS.HAS_CONDITION) return true;
  const { allergies } = normalizeAllergiesDeclaration(student?.allergies);
  return allergies.some(
    (item) => /^kh[aá]c$|^other$/i.test(item.allergen) && item.note && FREE_TEXT_DIETARY_REGEX.test(item.note)
  );
};

const resolveStudentHealthStatuses = (student) => {
  const stored = student?.healthDeclarations || {};
  const al = normalizeAllergiesDeclaration(student?.allergies, { declaredStatus: stored.allergyStatus });
  const med = normalizeMedicalDeclaration(student?.disease, { declaredStatus: stored.medicalStatus });
  const diet = normalizeDietaryDeclaration(student, { declaredStatus: stored.dietaryStatus });
  return {
    allergyStatus: hasRealAllergy(student)
      ? HEALTH_DECLARATION_STATUS.HAS_CONDITION
      : al.status === HEALTH_DECLARATION_STATUS.HAS_CONDITION
        ? HEALTH_DECLARATION_STATUS.UNREPORTED
        : al.status,
    medicalStatus: med.status,
    dietaryStatus: hasRealDietaryRestriction(student) ? HEALTH_DECLARATION_STATUS.HAS_CONDITION : diet.status
  };
};

module.exports = {
  HEALTH_DECLARATION_STATUS,
  stripVietnameseDiacritics,
  cleanDeclarationString,
  isNegativeHealthValue,
  isAmbiguousHealthValue,
  splitTopLevelHealthItems,
  normalizeAllergiesDeclaration,
  normalizeMedicalDeclaration,
  normalizeDietaryDeclaration,
  getEffectiveStudentAllergies,
  getEffectiveStudentDisease,
  hasRealAllergy,
  hasRealMedicalCondition,
  hasRealDietaryRestriction,
  resolveStudentHealthStatuses
};
