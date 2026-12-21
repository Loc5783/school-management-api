'use strict';

/**
 * @fileoverview Bộ hằng số, từ khóa phủ định & mẫu nhận diện giá trị mơ hồ cho Khai báo Y tế / Dị ứng / Chế độ ăn [P0-1].
 */

const HEALTH_DECLARATION_STATUS = Object.freeze({
  UNREPORTED: 'unreported',
  CONFIRMED_NONE: 'confirmed_none',
  HAS_CONDITION: 'has_condition'
});

const VALID_ALLERGY_SEVERITIES = new Set(['mild', 'moderate', 'severe', 'anaphylaxis']);

const VALID_DIETARY_CODES = new Set([
  'vegetarian',
  'vegetarian_lunar',
  'no_pork',
  'no_beef',
  'no_seafood',
  'no_allium',
  'low_sugar_no_spicy',
  'g6pd_deficiency'
]);

const VALID_FOOD_TEXTURES = new Set(['regular', 'soft_rice', 'porridge_pureed']);
const VALID_MEAL_MODES = new Set(['school_kitchen', 'bring_own_meal']);

// Tập từ khóa phủ định không dấu (sau khi đã chuẩn hóa chữ thường + bỏ dấu tiếng Việt)
const NEGATIVE_ASCII_TOKENS = new Set([
  'khong',
  'khong co',
  'ko',
  'ko co',
  'k',
  'k co',
  'khong di ung',
  'khong co di ung',
  'khong ghi nhan',
  'khong benh',
  'khong benh ly',
  'khong co benh',
  'khong co benh ly',
  'khong an kieng',
  'binh thuong',
  'none',
  'no',
  'n/a',
  'na',
  'nil',
  'null'
]);

const NEGATIVE_SYMBOL_TOKENS = new Set(['-', '--', '---', '–', '—', '_', '/', '.', '()', '[]']);

const AMBIGUOUS_ASCII_PATTERNS = [
  /^\?+$/,
  /^\.{2,}$/,
  /^chua ro\b/,
  /^chua biet\b/,
  /^khong ro\b/,
  /^dang hoi\b/,
  /^hoi lai\b/,
  /^cho xac nhan\b/,
  /^dang theo doi\b/,
  /^theo doi\b/
];

const FREE_TEXT_DIETARY_REGEX =
  /ăn chay|chay rằm|chay trường|thuần chay|không ăn thịt lợn|không thịt lợn|kiêng thịt lợn|không ăn thịt heo|không thịt heo|kiêng thịt heo|halal|không ăn thịt bò|không thịt bò|kiêng thịt bò|kiêng hải sản|không ăn hải sản|toàn bộ hải sản|kiêng hành|kiêng tỏi|không hành|hành tỏi|không cay|hạn chế đường|kiêng đường|ít đường|kiêng ngọt|g6pd|đậu tằm|ăn cháo|xay nhuyễn|đồ xay|ăn xay|cơm nát|ăn mềm|thức ăn mềm/i;

module.exports = {
  HEALTH_DECLARATION_STATUS,
  VALID_ALLERGY_SEVERITIES,
  VALID_DIETARY_CODES,
  VALID_FOOD_TEXTURES,
  VALID_MEAL_MODES,
  NEGATIVE_ASCII_TOKENS,
  NEGATIVE_SYMBOL_TOKENS,
  AMBIGUOUS_ASCII_PATTERNS,
  FREE_TEXT_DIETARY_REGEX
};
