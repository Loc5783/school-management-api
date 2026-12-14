/**
 * @fileoverview Tiện ích Khoa học Dinh dưỡng Nhi khoa & Kiểm tra Tương kỵ Thực phẩm tức thì trên Frontend.
 * Đồng bộ quy tắc với `backend/src/services/pediatricNutritionScienceService.js` để hiển thị cảnh báo
 * trực tiếp ngay khi Bếp trưởng hoặc SuperAdmin bấm chọn từng món ăn trên lưới thực đơn.
 */

import { computeGrossPurchaseGramsClient, toEquivalentGrams } from './nutritionAnalytics';
import { formatUnitVi } from './nutritionHelpers';

export const DIETARY_REGIME_OPTIONS = [
  {
    value: 'balanced',
    label: 'Cân đối tiêu chuẩn (Bộ GD&ĐT)',
    shortLabel: 'Cân đối chuẩn',
    desc: 'Cân bằng 4 nhóm chất Đạm – Béo – Tinh bột – Vitamin, xoay vòng đa dạng đạm động vật & thực vật.'
  },
  {
    value: 'height_immunity',
    label: 'Tăng chiều cao & Đề kháng hô hấp',
    shortLabel: 'Chiều cao & Đề kháng',
    desc: 'Ưu tiên giàu Canxi sinh học, Vitamin D3, DHA/Omega-3, Kẽm và Vitamin A – C tự nhiên.'
  },
  {
    value: 'underweight_boost',
    label: 'Hỗ trợ trẻ nhẹ cân / Suy dinh dưỡng',
    shortLabel: 'Hỗ trợ nhẹ cân',
    desc: 'Tăng đậm độ năng lượng dễ hấp thu từ cá hồi, thịt bò, sữa, phô mai, yến mạch & dầu trẻ em.'
  },
  {
    value: 'weight_control',
    label: 'Kiểm soát thừa cân / Béo phì',
    shortLabel: 'Kiểm soát cân nặng',
    desc: 'Đủ đạm nạc phát triển chiều cao, giàu chất xơ rau xanh & đậu hạt, giảm béo bão hòa & đường đơn.'
  },
  {
    value: 'gentle_digestion',
    label: 'Thanh đạm / Dịu bụng hồi phục tiêu hóa',
    shortLabel: 'Thanh đạm dịu bụng',
    desc: 'Ưu tiên cháo/súp hạt sen, gà ta, rau ngót, đu đủ, sữa chua men sống; hạn chế hải sản giáp xác & dầu mỡ.'
  }
];

export const DIETARY_REGIME_LABELS_VI = Object.fromEntries(
  DIETARY_REGIME_OPTIONS.map((item) => [item.value, item.label])
);

export const DIETARY_REGIME_SHORT_LABELS_VI = Object.fromEntries(
  DIETARY_REGIME_OPTIONS.map((item) => [item.value, item.shortLabel])
);

// Nhãn khoảng năng lượng phải khớp DUY NHẤT bảng chuẩn (nutritionAnalytics.js / backend resolveNutritionStandard):
// khung chuẩn Bộ (trưa + xế) · khung bán trú có ăn sáng.
export const EXTENDED_AGE_GROUP_OPTIONS = [
  { value: 'preschool', label: 'Khối Mẫu giáo (3 – 6 tuổi · 615–726 Kcal chuẩn Bộ / 840–1.056 Kcal có ăn sáng)' },
  { value: 'nursery', label: 'Khối Nhà trẻ (18 – 36 tháng · 600–651 Kcal chuẩn Bộ / 650–800 Kcal có ăn sáng)' },
  { value: 'infant', label: 'Lớp Mầm Cháo / Nhũ nhi (6 – 18 tháng · 420–490 Kcal chuẩn Bộ / 480–640 Kcal có ăn sáng)' },
  { value: 'all', label: 'Chuẩn Bán trú Toàn trường (600–726 Kcal chuẩn Bộ / 680–1.020 Kcal có ăn sáng)' }
];

export const PROTEIN_GROUP_LABELS_VI = {
  pork: 'Đạm Thịt heo thăn',
  beef: 'Đạm Thịt bò (giàu Sắt Heme)',
  poultry: 'Đạm Gia cầm (Gà ta)',
  fish: 'Đạm Cá (giàu DHA/Omega-3)',
  crustacean: 'Đạm Hải sản giáp xác (Tôm/Cua)',
  egg: 'Đạm Trứng gia cầm',
  plant_soy: 'Đạm Thực vật & Hạt dinh dưỡng',
  dairy: 'Đạm Sữa & Chế phẩm sữa',
  none: 'Nhóm Rau củ / Trái cây / Tinh bột'
};

export const DISH_AGE_TAG_LABELS_VI = {
  '6-12m': '6–12 tháng',
  '1-2': '1–2 tuổi',
  '2-3': '2–3 tuổi',
  '3-4': '3–4 tuổi',
  '4-5': '4–5 tuổi',
  '5-6': '5–6 tuổi',
  all: 'Mọi độ tuổi mầm non (chỉnh độ thô theo khối)'
};

/**
 * Đảm bảo mọi món ăn trên giao diện (kể cả món vừa tạo nhanh chưa qua reload) đều có đủ hồ sơ khoa học.
 */
export const ensureClientDishScientific = (dish = {}) => {
  if (!dish) return {};
  const name = String(dish.name || '').toLocaleLowerCase('vi-VN');
  const ingText = (dish.ingredients || [])
    .map((i) => String(i.ingredientName || i.ingredientCode || '').toLocaleLowerCase('vi-VN'))
    .join(' | ');
  const combined = `${name} | ${ingText}`;
  const allergens = new Set((dish.allergens || []).map((a) => String(a || '').toLowerCase()));
  const tags = new Set((dish.foodSafetyTags || []).map((t) => String(t || '').toLowerCase()));

  if (/mật ong/.test(combined)) tags.add('honey_botulism_risk');
  if (/óc chó|hạnh nhân|đậu phộng|lạc|hạt điều|mè/.test(combined) || allergens.has('tree_nut') || allergens.has('peanut') || allergens.has('sesame')) {
    tags.add('nut_allergen');
    if (!/sữa hạt|xay mịn|nghiền/.test(combined)) tags.add('whole_nut_choking_risk');
  }
  if (/nui|phở|bún|bánh bao/.test(combined)) tags.add('chewy_solid_texture');
  if (/nước cam|cam sành|chanh/.test(combined) && dish.category === 'beverage') tags.add('acidic_citrus_drink');
  if (/hồng |ổi |nho |trà /.test(combined)) tags.add('high_tannin_fruit');
  if (/sữa tươi/.test(combined)) tags.add('cow_milk_fluid');
  if (/sữa chua/.test(combined)) tags.add('fermented_probiotic_dairy');
  if (allergens.has('milk') || /sữa tươi|sữa chua|phô mai/.test(combined)) tags.add('high_calcium_dairy');
  if (/tôm|cua|nghêu|sò|ốc/.test(combined) || allergens.has('crustacean') || allergens.has('mollusc')) {
    tags.add('crustacean_shellfish');
  }
  if (/cá hồi|cá quả|cá lóc|cá /.test(combined) || allergens.has('fish')) tags.add('fish_seafood');
  if (/thịt bò|gan /.test(combined)) tags.add('heme_iron_rich');
  if (/đậu phụ|đậu nành/.test(combined) || allergens.has('soy')) tags.add('soy_tofu');
  if (/đậu xanh|đậu hà lan|đậu đỏ/.test(combined)) tags.add('legume_saponin_cook_thoroughly');
  if (/mồng tơi|rau ngót|cải bó xôi|rau dền/.test(combined)) tags.add('oxalate_leafy_greens');
  if (/khoai tây/.test(combined)) tags.add('potato_solanine_check');
  if (/bí đỏ/.test(combined)) tags.add('pumpkin_beta_carotene');
  if (/trứng/.test(combined) || allergens.has('egg')) tags.add('egg_protein');

  let primaryProteinGroup = dish.primaryProteinGroup && dish.primaryProteinGroup !== 'none' ? dish.primaryProteinGroup : 'none';
  if (primaryProteinGroup === 'none') {
    if (tags.has('crustacean_shellfish')) primaryProteinGroup = 'crustacean';
    else if (tags.has('fish_seafood')) primaryProteinGroup = 'fish';
    else if (/thịt bò/.test(combined)) primaryProteinGroup = 'beef';
    else if (/gà ta|ức gà|đùi gà/.test(combined)) primaryProteinGroup = 'poultry';
    else if (/thịt heo|thịt nạc|sườn|thịt bằm|thịt viên/.test(combined)) primaryProteinGroup = 'pork';
    else if (tags.has('egg_protein')) primaryProteinGroup = 'egg';
    else if (tags.has('soy_tofu') || /đậu xanh|hạt óc chó/.test(combined)) primaryProteinGroup = 'plant_soy';
    else if (tags.has('high_calcium_dairy')) primaryProteinGroup = 'dairy';
  }

  return {
    ...dish,
    primaryProteinGroup,
    foodSafetyTags: [...tags]
  };
};

/**
 * Tìm danh sách các món ăn cụ thể trong kho hiện tại KỴ KẾT HỢP TRỰC TIẾP với món đang xem trong thẻ (i).
 */
export const findConflictingDishesInCatalog = (targetDish = {}, catalogDishes = []) => {
  const src = ensureClientDishScientific(targetDish);
  const srcTags = new Set(src.foodSafetyTags || []);
  const results = [];

  for (const rawOther of catalogDishes || []) {
    if (!rawOther || String(rawOther._id) === String(src._id)) continue;
    const other = ensureClientDishScientific(rawOther);
    const oTags = new Set(other.foodSafetyTags || []);

    if (
      (srcTags.has('crustacean_shellfish') && oTags.has('high_tannin_fruit')) ||
      (srcTags.has('high_tannin_fruit') && oTags.has('crustacean_shellfish'))
    ) {
      results.push({
        dish: other,
        severity: 'caution',
        reason: 'Lưu ý tiêu hóa: nên tách trái cây nhiều tannin khỏi bữa có tôm/cua (cách 45–60 phút) cho trẻ có hệ tiêu hóa nhạy cảm.'
      });
      continue;
    }

    if (
      (srcTags.has('crustacean_shellfish') && oTags.has('acidic_citrus_drink')) ||
      (srcTags.has('acidic_citrus_drink') && oTags.has('crustacean_shellfish'))
    ) {
      results.push({
        dish: other,
        severity: 'caution',
        reason: 'Lưu ý tiêu hóa: hạn chế uống nước cam/trái cây chua ngay cùng bữa hải sản giáp xác ở trẻ bụng yếu (nên giãn cách 45–60 phút).'
      });
      continue;
    }

    if (srcTags.has('crustacean_shellfish') && oTags.has('crustacean_shellfish')) {
      results.push({
        dish: other,
        severity: 'caution',
        reason: 'Lưu ý cân đối đạm & tiêu hóa: trùng 2 món giáp xác (Tôm/Cua) cùng bữa dễ gây ngán và thiếu đa dạng nhóm đạm.'
      });
      continue;
    }

    if (
      (srcTags.has('cow_milk_fluid') && oTags.has('acidic_citrus_drink')) ||
      (srcTags.has('acidic_citrus_drink') && oTags.has('cow_milk_fluid'))
    ) {
      results.push({
        dish: other,
        severity: 'caution',
        reason: 'Lưu ý tiêu hóa: nên giãn cách sữa bò tươi và nước cam/chanh chua khoảng 45–60 phút để hạn chế đầy bụng ở trẻ nhạy cảm.'
      });
      continue;
    }

    if (
      (srcTags.has('heme_iron_rich') && oTags.has('cow_milk_fluid')) ||
      (srcTags.has('cow_milk_fluid') && oTags.has('heme_iron_rich'))
    ) {
      results.push({
        dish: other,
        severity: 'caution',
        reason: 'Canxi liều cao trong sữa tươi cạnh tranh hấp thu Sắt Heme (cần dùng cách nhau tối thiểu 60 phút).'
      });
      continue;
    }

    if (
      (srcTags.has('soy_tofu') && oTags.has('oxalate_leafy_greens')) ||
      (srcTags.has('oxalate_leafy_greens') && oTags.has('soy_tofu'))
    ) {
      results.push({
        dish: other,
        severity: 'caution',
        reason: 'Oxalate trong rau kết hợp Canxi trong đậu phụ tạo Canxi Oxalate khó tan, giảm hấp thu khoáng chất.'
      });
    }
  }

  return results;
};

/**
 * Kiểm tra tương kỵ tức thì cho 1 ngày thực đơn trên giao diện thiết kế (0ms).
 */
export const evaluateClientDayCompatibility = (daySlots = {}, dishById = new Map(), targetAgeGroup = 'preschool') => {
  const resolveList = (idsOrItems = []) =>
    (Array.isArray(idsOrItems) ? idsOrItems : [])
      .map((x) => {
        const id = typeof x === 'string' ? x : String(x?.dishId || x?._id || '');
        const found = dishById.get(id) || (x?.name ? x : null);
        return found ? ensureClientDishScientific(found) : null;
      })
      .filter(Boolean);

  const breakfast = resolveList(daySlots.breakfast);
  const morningSnack = resolveList(daySlots.morningSnack);
  const mainDishes = resolveList(daySlots.mainDishes);
  const stirFryDishes = resolveList(daySlots.stirFryDishes);
  const soupDishes = resolveList(daySlots.soupDishes);
  const desserts = resolveList(daySlots.desserts);
  const afternoonSnack = resolveList(daySlots.afternoonSnack);

  const lunchAll = [...mainDishes, ...stirFryDishes, ...soupDishes, ...desserts];
  const allDay = [
    ...breakfast.map((d) => ({ dish: d, slotLabel: 'Bữa sáng' })),
    ...morningSnack.map((d) => ({ dish: d, slotLabel: 'Phụ sáng' })),
    ...lunchAll.map((d) => ({ dish: d, slotLabel: 'Bữa trưa' })),
    ...afternoonSnack.map((d) => ({ dish: d, slotLabel: 'Bữa xế' }))
  ];

  const hardBlocks = [];
  const cautions = [];
  const hasTag = (d, t) => (d.foodSafetyTags || []).includes(t);

  for (const { dish, slotLabel } of allDay) {
    if (targetAgeGroup === 'infant' && hasTag(dish, 'honey_botulism_risk')) {
      hardBlocks.push({
        slotLabel,
        message: `Chặn an toàn lứa tuổi (${slotLabel}): "${dish.name}" có mật ong, chống chỉ định cho trẻ < 12–18 tháng (nguy cơ Botulism).`
      });
    }
    if (targetAgeGroup === 'infant' && (hasTag(dish, 'whole_nut_choking_risk') || hasTag(dish, 'chewy_solid_texture'))) {
      hardBlocks.push({
        slotLabel,
        message: `Nguy cơ hóc nghẹn (${slotLabel}): "${dish.name}" có kết cấu sợi/đặc/hạt không an toàn cho lớp Mầm cháo.`
      });
    }
    if (targetAgeGroup === 'nursery' && hasTag(dish, 'whole_nut_choking_risk')) {
      hardBlocks.push({
        slotLabel,
        message: `Chặn nguy cơ dị vật đường thở (${slotLabel}): "${dish.name}" chứa hạt thô không an toàn cho trẻ Nhà trẻ dưới 36 tháng.`
      });
    }
  }

  const mealGroups = [
    { label: 'Bữa sáng', items: breakfast },
    { label: 'Phụ sáng', items: morningSnack },
    { label: 'Bữa trưa', items: lunchAll },
    { label: 'Bữa xế', items: afternoonSnack }
  ];

  for (const grp of mealGroups) {
    if (grp.items.length < 2) continue;
    const crust = grp.items.filter((d) => hasTag(d, 'crustacean_shellfish'));
    const tannin = grp.items.filter((d) => hasTag(d, 'high_tannin_fruit'));
    const acid = grp.items.filter((d) => hasTag(d, 'acidic_citrus_drink'));
    if (crust.length > 0 && tannin.length > 0) {
      cautions.push({
        slotLabel: grp.label,
        message: `Lưu ý tiêu hóa (${grp.label}): Nên tách "${tannin[0].name}" (nhiều tannin) khỏi bữa có "${crust[0].name}" khoảng 45–60 phút cho trẻ tiêu hóa nhạy cảm.`
      });
    } else if (crust.length > 0 && acid.length > 0) {
      cautions.push({
        slotLabel: grp.label,
        message: `Lưu ý tiêu hóa (${grp.label}): Hạn chế uống "${acid[0].name}" ngay cùng bữa "${crust[0].name}" (nên giãn cách 45–60 phút).`
      });
    }
    if (crust.length >= 2) {
      cautions.push({
        slotLabel: grp.label,
        message: `Lưu ý tiêu hóa & cân đối đạm (${grp.label}): "${crust[0].name}" và "${crust[1].name}" trùng nhóm hải sản giáp xác trong cùng bữa.`
      });
    }
    const milk = grp.items.filter((d) => hasTag(d, 'cow_milk_fluid'));
    const citrus = grp.items.filter((d) => hasTag(d, 'acidic_citrus_drink'));
    if (milk.length > 0 && citrus.length > 0) {
      cautions.push({
        slotLabel: grp.label,
        message: `Lưu ý tiêu hóa (${grp.label}): Nên giãn cách "${milk[0].name}" và "${citrus[0].name}" khoảng 45–60 phút để tránh đầy bụng ở trẻ nhạy cảm.`
      });
    }
    const tofu = grp.items.filter((d) => hasTag(d, 'soy_tofu'));
    const oxa = grp.items.filter((d) => hasTag(d, 'oxalate_leafy_greens'));
    if (tofu.length > 0 && oxa.length > 0) {
      cautions.push({
        slotLabel: grp.label,
        message: `Lưu ý hấp thu (${grp.label}): "${tofu[0].name}" + "${oxa[0].name}" có thể giảm hấp thu Canxi do Oxalate.`
      });
    }
    const soyDrinks = grp.items.filter((d) => hasTag(d, 'soy_tofu') && d.category === 'beverage');
    const eggDishes = grp.items.filter((d) => hasTag(d, 'egg_protein'));
    if (soyDrinks.length > 0 && eggDishes.length > 0) {
      cautions.push({
        slotLabel: grp.label,
        message: `Lưu ý tiêu hóa (${grp.label}): "${soyDrinks[0].name}" dùng chung "${eggDishes[0].name}" dễ gây đầy hơi ở trẻ nhỏ.`
      });
    }
    const ironDishes = grp.items.filter((d) => hasTag(d, 'heme_iron_rich'));
    if (ironDishes.length > 0 && milk.length > 0) {
      cautions.push({
        slotLabel: grp.label,
        message: `Cạnh tranh vi chất (${grp.label}): Canxi trong "${milk[0].name}" làm giảm hấp thu Sắt từ "${ironDishes[0].name}".`
      });
    }
  }

  if (breakfast.length > 0 && morningSnack.length > 0) {
    const bMilk = breakfast.some((d) => hasTag(d, 'cow_milk_fluid'));
    const msCit = morningSnack.some((d) => hasTag(d, 'acidic_citrus_drink'));
    const bCit = breakfast.some((d) => hasTag(d, 'acidic_citrus_drink'));
    const msMilk = morningSnack.some((d) => hasTag(d, 'cow_milk_fluid'));
    if ((bMilk && msCit) || (bCit && msMilk)) {
      cautions.push({
        slotLabel: 'Sáng ↔ Phụ sáng',
        message: 'Lưu ý giãn cách: Sữa bò tươi và Nước cam chua liền kề Sáng – Phụ 9h cần cách nhau >= 60 phút.'
      });
    }
    const bCrust = breakfast.some((d) => hasTag(d, 'crustacean_shellfish'));
    if (bCrust && msCit) {
      cautions.push({
        slotLabel: 'Sáng ↔ Phụ sáng',
        message: 'Lưu ý tiêu hóa: Bữa sáng ăn Tôm/Hải sản giáp xác không nên uống liền Nước cam chua ở bữa Phụ 9h.'
      });
    }
  }

  const allDayCrustaceans = allDay.filter(({ dish }) => hasTag(dish, 'crustacean_shellfish'));
  if (allDayCrustaceans.length >= 2 && !cautions.some((c) => /trùng nhóm hải sản giáp xác/.test(c.message))) {
    cautions.push({
      slotLabel: 'Cả ngày',
      message: `Lặp hải sản giáp xác trong ngày (${allDayCrustaceans.map((x) => x.dish.name).join(' & ')}): Chỉ nên phục vụ tối đa 1 bữa tôm/cua/ngày.`
    });
  }

  const lunchCooked = [...mainDishes, ...stirFryDishes, ...soupDishes];
  for (const [tag, lbl] of [
    ['potato_solanine_check', 'Khoai tây'],
    ['pumpkin_beta_carotene', 'Bí đỏ'],
    ['soy_tofu', 'Đậu phụ']
  ]) {
    const dup = lunchCooked.filter((d) => hasTag(d, tag));
    if (dup.length >= 2) {
      cautions.push({
        slotLabel: 'Bữa trưa',
        message: `Trùng nguyên liệu ${lbl} trong bữa trưa (${dup.map((d) => d.name).join(' + ')}).`
      });
    }
  }

  if (breakfast[0] && mainDishes[0]) {
    const bp = breakfast[0].primaryProteinGroup;
    const lp = mainDishes[0].primaryProteinGroup;
    if (bp && bp !== 'none' && bp !== 'dairy' && bp === lp) {
      cautions.push({
        slotLabel: 'Sáng & Trưa',
        message: `Lặp cùng nhóm đạm Sáng – Trưa ("${breakfast[0].name}" & "${mainDishes[0].name}").`
      });
    }
  }

  return { hardBlocks, cautions, valid: hardBlocks.length === 0 };
};

/**
 * Quy đổi định lượng đi chợ và ước tính chi phí nguyên liệu cho `servingsCount` học sinh.
 */
export const calculateScaledIngredientsForServings = (dish = {}, servingsCount = 30, masterIngredients = []) => {
  const n = Math.max(1, Math.min(2000, Math.round(Number(servingsCount) || 1)));
  const masterById = new Map((masterIngredients || []).map((m) => [String(m._id), m]));
  const masterByName = new Map(
    (masterIngredients || []).map((m) => [String(m.name || '').trim().toLocaleLowerCase('vi-VN'), m])
  );

  let estimatedTotalCostVnd = 0;
  let totalNetGramsAll = 0;
  let totalGrossGramsAll = 0;

  const rows = (dish.ingredients || []).map((ing) => {
    const master =
      masterById.get(String(ing.ingredientId || '')) ||
      masterByName.get(String(ing.ingredientName || '').trim().toLocaleLowerCase('vi-VN'));

    const perChildQty = Number(ing.quantity) || 0;
    const rawTotalQty = perChildQty * n;
    const unitLower = String(ing.unit || master?.unit || 'g').toLowerCase();
    const gramsPerChild = toEquivalentGrams(perChildQty, unitLower, ing.ingredientName);
    const totalGrams = gramsPerChild * n;

    const refusePct = Math.min(85, Math.max(0, Number(ing.refusePct ?? master?.refusePct ?? 0)));
    const grossGramsPerChild = computeGrossPurchaseGramsClient(gramsPerChild, refusePct);
    const totalGrossGrams = grossGramsPerChild * n;
    totalNetGramsAll += totalGrams;
    totalGrossGramsAll += totalGrossGrams;

    const unitVi = formatUnitVi(unitLower, ing.ingredientName);
    const isDiscreteUnit = ['piece', 'pcs', 'quả', 'cái', 'box', 'hộp', 'can', 'lon', 'pack', 'gói', 'bottle', 'chai'].includes(unitLower);

    let scaledDisplay = `${Math.round(rawTotalQty * 10) / 10} ${unitVi}`;
    let grossPurchaseDisplay = scaledDisplay;

    if (['g', 'gam', 'gram', 'kg'].includes(unitLower)) {
      scaledDisplay = totalGrams >= 1000
        ? `${(totalGrams / 1000).toFixed(2)} kg`
        : `${Math.round(totalGrams)} g`;
      grossPurchaseDisplay = totalGrossGrams >= 1000
        ? `${(totalGrossGrams / 1000).toFixed(2)} kg`
        : `${Math.round(totalGrossGrams)} g`;
    } else if (['ml', 'l', 'lit', 'lít', 'liter'].includes(unitLower)) {
      scaledDisplay = totalGrams >= 1000
        ? `${(totalGrams / 1000).toFixed(2)} lít`
        : `${Math.round(totalGrams)} ml`;
      grossPurchaseDisplay = totalGrossGrams >= 1000
        ? `${(totalGrossGrams / 1000).toFixed(2)} lít`
        : `${Math.round(totalGrossGrams)} ml`;
    } else if (isDiscreteUnit) {
      const roundedUnits = Math.ceil(rawTotalQty);
      scaledDisplay = Math.abs(roundedUnits - rawTotalQty) > 0.05
        ? `${roundedUnits} ${unitVi} (thực ăn ${rawTotalQty.toFixed(1)})`
        : `${roundedUnits} ${unitVi}`;
      grossPurchaseDisplay = `${roundedUnits} ${unitVi}`;
    }

    let rowCost = 0;
    const stdPrice = Number(master?.standardPrice) || 0;
    if (stdPrice > 0) {
      if (isDiscreteUnit) {
        const unitPriceVnd = stdPrice < 500 ? stdPrice * 1000 : stdPrice;
        rowCost = Math.ceil(rawTotalQty) * unitPriceVnd;
      } else {
        // Tính chi phí đi chợ dựa trên khối lượng thực mua (đã tính bù tỷ lệ thải bỏ vỏ/cuống/xương)
        const pricePerKgOrLiterVnd = stdPrice < 1000 ? stdPrice * 1000 : stdPrice;
        rowCost = (totalGrossGrams / 1000) * pricePerKgOrLiterVnd;
      }
    }
    estimatedTotalCostVnd += rowCost;

    return {
      ingredientName: ing.ingredientName || master?.name || 'Nguyên liệu',
      ingredientCode: ing.ingredientCode || master?.code || '',
      perChildQty,
      unit: ing.unit || master?.unit || 'g',
      refusePct,
      scaledDisplay,
      grossPurchaseDisplay,
      caloriesPerChild: ing.calories || 0,
      proteinPerChild: ing.protein || 0,
      calciumMgPerChild: ing.calciumMg || 0,
      ironMgPerChild: ing.ironMg || 0,
      estimatedCostVnd: Math.round(rowCost)
    };
  });

  return {
    servingsCount: n,
    rows,
    totalNetKg: Math.round((totalNetGramsAll / 1000) * 100) / 100,
    totalGrossKg: Math.round((totalGrossGramsAll / 1000) * 100) / 100,
    estimatedTotalCostVnd: Math.round(estimatedTotalCostVnd),
    estimatedPerChildCostVnd: Math.round(estimatedTotalCostVnd / n)
  };
};
