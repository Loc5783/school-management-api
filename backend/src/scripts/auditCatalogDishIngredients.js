'use strict';

/**
 * @fileoverview Script Rà soát Chỉ đọc (Read-only Audit) Toàn bộ 220 Món ăn Kho Chuẩn Quốc gia — [P0-4].
 *
 * Mục đích:
 * - Đối chiếu tên từng món ăn trong `VIETNAM_PRESCHOOL_DISHES` (220 món) với danh sách `ingredientRefs`
 *   của món đó trong `VIETNAM_STANDARD_INGREDIENTS` (160 nguyên liệu).
 * - In danh sách các món có thành phần nêu trong tên món nhưng chưa khai báo (hoặc lệch) trong nguyên liệu
 *   để Ban Chuyên môn / Chủ hệ thống phê duyệt trước khi chỉnh sửa công thức định lượng.
 * - Tuyệt đối KHÔNG tự ý ghi đè DB sản xuất.
 *
 * Cách chạy:
 *   node backend/src/scripts/auditCatalogDishIngredients.js [--out <duong-dan-json>]
 */

const fs = require('fs');
const path = require('path');
const { VIETNAM_PRESCHOOL_DISHES } = require('../constants/vietnamPreschoolDishCatalog');
const { VIETNAM_STANDARD_INGREDIENTS } = require('../constants/vietnamFoodCompositionCatalog');
const { describeDishAllergyBadges } = require('../utils/allergenFormatter');

// Danh mục đầu dò đối chiếu từ khóa trong tên món -> từ khóa tương đương phải xuất hiện trong nguyên liệu
const INGREDIENT_NAME_PROBES = [
  { label: 'đậu đỏ', nameRe: /đậu đỏ/i, ingRe: /đậu đỏ/i, suggestedFix: 'Bổ sung NL_DAU_DO (Đậu đỏ hạt nhỏ) hoặc bỏ chữ "đậu đỏ" khỏi tên món' },
  { label: 'đậu xanh', nameRe: /đậu xanh/i, ingRe: /đậu xanh/i, suggestedFix: 'Bổ sung NL_DAU_XANH vào danh sách nguyên liệu' },
  { label: 'đậu đen', nameRe: /đậu đen/i, ingRe: /đậu đen/i, suggestedFix: 'Bổ sung NL_DAU_DEN vào danh sách nguyên liệu' },
  { label: 'hạt sen', nameRe: /hạt sen/i, ingRe: /hạt sen/i, suggestedFix: 'Bổ sung NL_HAT_SEN (Hạt sen tươi Huế) vào danh sách nguyên liệu' },
  { label: 'nấm hương / nấm đông cô', nameRe: /nấm hương|nấm đông cô/i, ingRe: /nấm hương|nấm đông cô/i, suggestedFix: 'Bổ sung NL_NAM_HUONG_MEM vào danh sách nguyên liệu' },
  { label: 'khoai tây', nameRe: /khoai tây/i, ingRe: /khoai tây/i, suggestedFix: 'Bổ sung NL_KHOAI_TAY vào danh sách nguyên liệu' },
  { label: 'cà rốt', nameRe: /cà rốt/i, ingRe: /cà rốt/i, suggestedFix: 'Bổ sung NL_CA_ROT vào danh sách nguyên liệu' },
  { label: 'dọc mùng (bạc hà)', nameRe: /dọc mùng/i, ingRe: /dọc mùng|bạc hà/i, suggestedFix: 'Bổ sung NL_BAC_HA_DOC_MUNG (hoặc bạc hà) vào danh sách nguyên liệu' },
  { label: 'chanh vàng / cam chanh', nameRe: /chanh vàng/i, ingRe: /chanh|cam/i, suggestedFix: 'Bổ sung nguyên liệu chanh vàng / NL_CAM_LE_TAO tạo sốt' },
  { label: 'quế', nameRe: /\bquế\b/i, ingRe: /quế/i, suggestedFix: 'Ghi rõ bột quế vào ghi chú gia vị hoặc đổi tên không ghi quế' },
  { label: 'sả tươi', nameRe: /gừng sả|\bsả\b/i, ingRe: /\bsả\b/i, suggestedFix: 'Bổ sung sả cây đập dập hoặc đồng bộ tên nhóm gia vị gừng sả' },
  { label: 'hành ngò', nameRe: /hành ngò/i, ingRe: /hành lá|ngò rí/i, suggestedFix: 'Bổ sung NL_HANH_NGO_THI_LA vào danh sách nguyên liệu' },
  { label: 'nước dừa / nước màu dừa', nameRe: /nước dừa|nước màu dừa/i, ingRe: /dừa/i, suggestedFix: 'Bổ sung NL_NUOC_COT_DUA_LOANG / nước dừa tươi vào danh sách nguyên liệu' },
  { label: 'lá dứa (lá nếp)', nameRe: /lá dứa/i, ingRe: /lá dứa|lá nếp/i, suggestedFix: 'Ghi rõ lá dứa tạo hương hoặc tách mã nguyên liệu lá dứa' },
  { label: 'bột rau câu (agar)', nameRe: /thạch rau câu/i, ingRe: /rau câu|agar/i, suggestedFix: 'Bổ sung bột rau câu Agar thực vật và nước dừa tươi vào danh sách nguyên liệu' }
];

/**
 * Chạy kiểm toán chỉ đọc toàn bộ 220 món ăn chuẩn.
 * @returns {{
 *   auditedAt: string,
 *   totalDishes: number,
 *   totalAllergyAlternativeDishes: number,
 *   mismatchCount: number,
 *   mismatches: Array<object>
 * }}
 */
const runCatalogDishIngredientAudit = () => {
  const ingByCode = new Map(VIETNAM_STANDARD_INGREDIENTS.map((i) => [i.code, i]));
  const mismatches = [];

  for (const dish of VIETNAM_PRESCHOOL_DISHES) {
    const resolvedIngredients = (dish.ingredientRefs || []).map((ref) => {
      const master = ingByCode.get(ref.code);
      const qty = ref.quantity ?? ref.amount ?? '';
      return {
        code: ref.code,
        name: master ? master.name : ref.code,
        quantity: master && qty !== '' ? `${qty}${master.unit || 'g'}` : String(qty),
        allergens: master ? master.allergens || [] : []
      };
    });

    const combinedIngText = resolvedIngredients.map((i) => i.name).join(' | ');
    const missingItems = [];
    const suggestions = [];

    for (const probe of INGREDIENT_NAME_PROBES) {
      if (probe.nameRe.test(dish.name) && !probe.ingRe.test(combinedIngText)) {
        missingItems.push(probe.label);
        suggestions.push(probe.suggestedFix);
      }
    }

    // Trường hợp ngược: Nguyên liệu chứa chất gây dị ứng (óc chó / dầu mè) nhưng tên món không nêu rõ
    if (
      /sữa hạt hạnh nhân/i.test(dish.name) &&
      !/óc chó/i.test(dish.name) &&
      /óc chó/i.test(combinedIngText)
    ) {
      missingItems.push('nguyên liệu có thêm "óc chó" chưa nêu trong tên món');
      suggestions.push('Tách mã sữa hạnh nhân riêng hoặc ghi rõ "óc chó & hạnh nhân" trên tên món');
    }

    if (
      dish.isAllergyAlternative &&
      !/dầu mè|vừng|mè/i.test(dish.name) &&
      resolvedIngredients.some((i) => (i.allergens || []).includes('sesame'))
    ) {
      missingItems.push('món có cờ thay thế nhưng nguyên liệu dùng Dầu mè (chứa dị nguyên mè/vừng)');
      suggestions.push('Đổi NL_DAU_ME_THOM sang NL_DAU_OLIU_TRE_EM hoặc ghi rõ trên tên món');
    }

    if (missingItems.length > 0) {
      const badges = describeDishAllergyBadges({
        ...dish,
        ingredients: resolvedIngredients.map((i) => ({
          ingredientCode: i.code,
          ingredientName: i.name,
          allergens: i.allergens
        }))
      });
      mismatches.push({
        code: dish.code,
        name: dish.name,
        category: dish.category,
        isAllergyAlternative: Boolean(dish.isAllergyAlternative),
        replacesBadgeText: badges.replacesBadgeText,
        containsBadgeText: badges.containsBadgeText,
        currentIngredients: resolvedIngredients.map((i) => `${i.code}: ${i.name} (${i.quantity})`),
        discrepancies: missingItems,
        suggestedFixes: suggestions
      });
    }
  }

  return {
    auditedAt: new Date().toISOString(),
    totalDishes: VIETNAM_PRESCHOOL_DISHES.length,
    totalAllergyAlternativeDishes: VIETNAM_PRESCHOOL_DISHES.filter((d) => d.isAllergyAlternative).length,
    mismatchCount: mismatches.length,
    mismatches
  };
};

if (require.main === module) {
  const report = runCatalogDishIngredientAudit();
  const outIdx = process.argv.indexOf('--out');
  if (outIdx !== -1 && process.argv[outIdx + 1]) {
    const outPath = path.resolve(process.argv[outIdx + 1]);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
  }

  process.stdout.write(
    `[P0-4 Audit] Đã rà soát ${report.totalDishes} món ăn chuẩn (${report.totalAllergyAlternativeDishes} món thay thế). ` +
      `Phát hiện ${report.mismatchCount} món cần duyệt đối chiếu tên ↔ nguyên liệu:\n`
  );
  for (const item of report.mismatches) {
    process.stdout.write(
      `  - ${item.code} | ${item.name}\n` +
        `    + Chênh lệch: ${item.discrepancies.join('; ')}\n` +
        `    + Nguyên liệu hiện tại: ${item.currentIngredients.join(' | ')}\n` +
        `    + Đề xuất xử lý: ${item.suggestedFixes.join('; ')}\n`
    );
  }
}

module.exports = {
  runCatalogDishIngredientAudit
};
