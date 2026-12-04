/**
 * @fileoverview Tiện ích tính toán & đánh giá cân đối dinh dưỡng mầm non (Kcal, Đạm P, Béo L, Tinh bột G)
 * theo quy chuẩn dinh dưỡng bữa ăn bán trú của Bộ Giáo dục & Đào tạo Việt Nam.
 */

export const PRESCHOOL_NUTRITION_STANDARDS = {
  infant: {
    key: 'infant',
    label: 'Lớp Mầm Cháo / Nhũ nhi (6 – 18 tháng)',
    shortLabel: 'Mầm cháo 6–18 tháng',
    minCalories: 500,
    maxCalories: 650,
    proteinPctRange: [13, 18],
    fatPctRange: [35, 45],
    carbsPctRange: [42, 52]
  },
  nursery: {
    key: 'nursery',
    label: 'Khối Nhà trẻ (18 – 36 tháng)',
    shortLabel: 'Nhà trẻ < 3 tuổi',
    minCalories: 600,
    maxCalories: 720,
    proteinPctRange: [13, 20],
    fatPctRange: [30, 40],
    carbsPctRange: [45, 55]
  },
  preschool: {
    key: 'preschool',
    label: 'Khối Mẫu giáo (3 – 6 tuổi)',
    shortLabel: 'Mẫu giáo 3–6 tuổi',
    minCalories: 730,
    maxCalories: 950,
    proteinPctRange: [13, 20],
    fatPctRange: [25, 35],
    carbsPctRange: [50, 60]
  },
  all: {
    key: 'all',
    label: 'Chuẩn Bán trú Toàn trường',
    shortLabel: 'Toàn trường',
    minCalories: 680,
    maxCalories: 920,
    proteinPctRange: [13, 20],
    fatPctRange: [25, 36],
    carbsPctRange: [48, 60]
  }
};

export const DISH_CATEGORY_LABELS_VI = {
  main_course: 'Món chính / Sáng / Trưa',
  stir_fry: 'Rau củ xào / Luộc',
  soup: 'Canh / Súp',
  snack: 'Bữa phụ / Xế chiều',
  dessert: 'Tráng miệng / Hoa quả',
  beverage: 'Sữa & Thức uống',
  side_dish: 'Món ăn kèm'
};

export const SEASON_LABELS_VI = {
  spring_summer: 'Mùa Xuân – Hè (Thanh mát)',
  autumn_winter: 'Mùa Thu – Đông (Ấm bụng)',
  all_year: 'Áp dụng Quanh năm'
};

export const TARGET_AGE_LABELS_VI = {
  infant: 'Lớp Mầm Cháo (6 – 18 tháng)',
  nursery: 'Khối Nhà trẻ (18 – 36 tháng)',
  preschool: 'Khối Mẫu giáo (3 – 6 tuổi)',
  all: 'Toàn trường (Nhà trẻ & Mẫu giáo)'
};

export const ALLERGEN_LABELS_VI = {
  gluten: 'Gluten / Lúa mì',
  crustacean: 'Tôm, cua',
  fish: 'Cá',
  egg: 'Trứng',
  milk: 'Sữa bò / Lactose',
  peanut: 'Đậu phộng',
  soy: 'Đậu nành',
  sesame: 'Mè / Vừng',
  tree_nut: 'Hạt cây (Óc chó, Hạnh nhân)',
  mollusc: 'Nghêu, sò, mực'
};

const round1 = (val) => Math.round((Number(val) || 0) * 10) / 10;

/**
 * Quy đổi định lượng nguyên liệu 1 suất ăn sang gram tương đương để nhân với hàm lượng dinh dưỡng / 100g.
 */
export const toEquivalentGrams = (quantity, unit = '', ingredientName = '') => {
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  const u = String(unit || '').trim().toLowerCase();
  if (u === 'g' || u === 'gam' || u === 'gram' || u === 'ml') return qty;
  if (u === 'kg' || u === 'l' || u === 'lit' || u === 'lít' || u === 'liter') return qty * 1000;
  if (u === 'piece' || u === 'pcs' || u === 'quả' || u === 'qua' || u === 'cái' || u === 'cai') {
    if (/trứng/i.test(ingredientName)) return qty * 55;
    return qty * 90;
  }
  if (u === 'box' || u === 'hộp' || u === 'hop') {
    if (/sữa tươi/i.test(ingredientName)) return qty * 180;
    return qty * 100;
  }
  if (u === 'can' || u === 'lon') return qty * 180;
  if (u === 'bottle' || u === 'chai') return qty * 250;
  if (u === 'pack' || u === 'gói' || u === 'goi') return qty * 50;
  return qty;
};

/**
 * Tính toán tức thì trên giao diện Kcal, Đạm (g), Béo (g), Tinh bột (g) và Dị nguyên từ danh sách nguyên liệu.
 */
export const computeDishNutritionClient = (rawIngredients = [], masterIngredients = []) => {
  const masterById = new Map(
    (masterIngredients || []).map((m) => [String(m._id), m])
  );
  let calories = 0;
  let protein = 0;
  let fat = 0;
  let carbs = 0;
  let totalGrams = 0;
  const allergenSet = new Set();
  const rows = [];

  (rawIngredients || []).forEach((item, rowIndex) => {
    const master = masterById.get(String(item?.ingredientId || ''));
    const qty = Number(item?.quantity);
    if (!master || !Number.isFinite(qty) || qty <= 0) return;

    const unit = item.unit || master.unit || 'g';
    const grams = toEquivalentGrams(qty, unit, master.name);
    const factor = grams / 100;

    const p = round1((Number(master.proteinPer100g) || 0) * factor);
    const f = round1((Number(master.fatPer100g) || 0) * factor);
    const c = round1((Number(master.carbsPer100g) || 0) * factor);
    const rawKcal = (Number(master.caloriesPer100g) || 0) * factor;
    const itemKcal = Math.round(rawKcal > 0 ? rawKcal : (p * 4 + f * 9 + c * 4));

    calories += itemKcal;
    protein += p;
    fat += f;
    carbs += c;
    totalGrams += grams;
    (master.allergens || []).forEach((al) => {
      if (al) allergenSet.add(al);
    });

    rows.push({
      rowIndex,
      ingredientId: master._id,
      ingredientName: master.name,
      quantity: qty,
      unit,
      grams: Math.round(grams),
      calories: itemKcal,
      protein: p,
      fat: f,
      carbs: c
    });
  });

  return {
    rows,
    calories: Math.round(calories),
    protein: round1(protein),
    fat: round1(fat),
    carbs: round1(carbs),
    servingSizeGram: Math.max(50, Math.round(totalGrams || 100)),
    allergens: [...allergenSet]
  };
};

/**
 * Rút trích danh sách các món ăn của 1 ngày trong Menu hoặc MenuTemplate.
 */
export const extractDayMealItems = (day = {}) => {
  if (!day) return [];
  const pickSimple = (meal) => {
    if (!meal) return [];
    if (Array.isArray(meal)) return meal;
    if (Array.isArray(meal.items) && meal.items.length) return meal.items;
    if (meal.dishId || meal.dishName) return [meal];
    return [];
  };
  const pickLunch = (arrKey, singleKey) => {
    const lunch = day.lunch || {};
    if (Array.isArray(lunch[arrKey]) && lunch[arrKey].length) return lunch[arrKey];
    if (lunch[singleKey]?.dishId || lunch[singleKey]?.dishName) return [lunch[singleKey]];
    return [];
  };
  return [
    ...pickSimple(day.breakfast),
    ...pickSimple(day.morningSnack),
    ...pickLunch('mainDishes', 'mainDish'),
    ...pickLunch('stirFryDishes', 'stirFryDish'),
    ...pickLunch('soupDishes', 'soupDish'),
    ...pickLunch('desserts', 'dessert'),
    ...pickSimple(day.afternoonSnack)
  ];
};

/**
 * Tổng hợp dinh dưỡng 1 ngày phục vụ (Kcal, Đạm, Béo, Tinh bột), hỗ trợ tra cứu bù từ danh mục món `dishById`
 * nếu bản ghi cũ chỉ lưu `dishId` hoặc chỉ mới có `calories`.
 */
export const summarizeDayNutrition = (day = {}, dishById = null) => {
  if (!day) return { calories: 0, protein: 0, fat: 0, carbs: 0 };

  const storedProtein = Number(day.totalProtein) || 0;
  const storedFat = Number(day.totalFat) || 0;
  const storedCarbs = Number(day.totalCarbs) || 0;
  const storedCalories = Number(day.totalCalories) || 0;
  const items = extractDayMealItems(day);
  const hasLiveCatalog = dishById instanceof Map && dishById.size > 0;

  // Khi không truyền danh mục món trực tiếp (ví dụ màn hình Phụ huynh chỉ đọc dữ liệu công bố),
  // ưu tiên sử dụng thông số đã được Backend chốt sẵn trên bản ghi ngày.
  if (!hasLiveCatalog && storedCalories > 0 && storedProtein + storedFat + storedCarbs > 0) {
    return {
      calories: Math.round(storedCalories),
      protein: round1(storedProtein),
      fat: round1(storedFat),
      carbs: round1(storedCarbs)
    };
  }

  // Khi đang chỉnh sửa thực đơn hoặc có truyền `dishById`, tính trực tiếp từ danh sách món hiện tại
  // để Kcal & P:L:G nhảy số tức thì ngay khi Bếp trưởng tích/bỏ món ăn.
  let cal = 0;
  let p = 0;
  let f = 0;
  let c = 0;

  for (const item of items) {
    const refId = typeof item === 'string' ? item : String(item?.dishId || '');
    const dish = hasLiveCatalog ? dishById.get(refId) : null;
    const itemCal = Number(dish?.calories) || Number(item?.calories) || 0;
    const itemP = Number(dish?.protein) || Number(item?.protein) || 0;
    const itemF = Number(dish?.fat) || Number(item?.fat) || 0;
    const itemC = Number(dish?.carbs) || Number(item?.carbs) || 0;

    cal += itemCal;
    if (itemP + itemF + itemC > 0) {
      p += itemP;
      f += itemF;
      c += itemC;
    } else if (itemCal > 0) {
      p += (itemCal * 0.16) / 4;
      f += (itemCal * 0.28) / 9;
      c += (itemCal * 0.56) / 4;
    }
  }

  const finalCal = items.length > 0 ? Math.round(cal) : (hasLiveCatalog ? 0 : Math.round(storedCalories));
  if (finalCal > 0 && p + f + c === 0) {
    if (storedProtein + storedFat + storedCarbs > 0) {
      p = storedProtein;
      f = storedFat;
      c = storedCarbs;
    } else {
      p = (finalCal * 0.16) / 4;
      f = (finalCal * 0.28) / 9;
      c = (finalCal * 0.56) / 4;
    }
  }

  return {
    calories: finalCal,
    protein: round1(p),
    fat: round1(f),
    carbs: round1(c)
  };
};

/**
 * Tính trung bình dinh dưỡng trên ngày của cả tuần (Thứ Hai -> Thứ Sáu).
 */
export const summarizeWeekNutrition = (days = [], dishById = null) => {
  const daySummaries = (days || [])
    .map((d) => summarizeDayNutrition(d, dishById))
    .filter((s) => s.calories > 0);
  if (!daySummaries.length) {
    return { calories: 0, protein: 0, fat: 0, carbs: 0, activeDaysCount: 0 };
  }
  const n = daySummaries.length;
  return {
    calories: Math.round(daySummaries.reduce((acc, s) => acc + s.calories, 0) / n),
    protein: round1(daySummaries.reduce((acc, s) => acc + s.protein, 0) / n),
    fat: round1(daySummaries.reduce((acc, s) => acc + s.fat, 0) / n),
    carbs: round1(daySummaries.reduce((acc, s) => acc + s.carbs, 0) / n),
    activeDaysCount: n
  };
};

/**
 * Đánh giá tỷ lệ sinh năng lượng P:L:G (Đạm 4 kcal/g · Béo 9 kcal/g · Tinh bột 4 kcal/g)
 * đối chiếu với chuẩn bán trú mầm non Bộ GD&ĐT.
 */
export const evaluateMacroBalanceClient = (
  { calories = 0, protein = 0, fat = 0, carbs = 0 } = {},
  targetGroup = 'preschool',
  mode = 'daily'
) => {
  const normalizedTarget = targetGroup === 'nursery_group'
    ? 'nursery'
    : targetGroup === 'preschool_group'
      ? 'preschool'
      : targetGroup === 'school_wide'
        ? 'all'
        : (PRESCHOOL_NUTRITION_STANDARDS[targetGroup] ? targetGroup : 'preschool');

  const standard = PRESCHOOL_NUTRITION_STANDARDS[normalizedTarget];
  const cal = Math.round(Number(calories) || 0);
  const effectiveP = Number(protein) > 0 ? Number(protein) : (cal > 0 && Number(fat) + Number(carbs) === 0 ? (cal * 0.16) / 4 : 0);
  const effectiveF = Number(fat) > 0 ? Number(fat) : (cal > 0 && Number(protein) + Number(carbs) === 0 ? (cal * 0.28) / 9 : 0);
  const effectiveC = Number(carbs) > 0 ? Number(carbs) : (cal > 0 && Number(protein) + Number(fat) === 0 ? (cal * 0.56) / 4 : 0);

  const pKcal = effectiveP * 4;
  const fKcal = effectiveF * 9;
  const cKcal = effectiveC * 4;
  const macroSum = pKcal + fKcal + cKcal;

  const proteinPct = macroSum > 0 ? round1((pKcal / macroSum) * 100) : 0;
  const fatPct = macroSum > 0 ? round1((fKcal / macroSum) * 100) : 0;
  const carbsPct = macroSum > 0 ? round1(Math.max(0, 100 - proteinPct - fatPct)) : 0;
  const displayCal = Math.round(cal || macroSum || 0);

  if (mode === 'dish') {
    return {
      calories: displayCal,
      protein: round1(effectiveP),
      fat: round1(effectiveF),
      carbs: round1(effectiveC),
      proteinPct,
      fatPct,
      carbsPct,
      standard,
      status: displayCal > 0 ? 'balanced' : 'empty',
      statusLabel: displayCal > 0 ? 'Khẩu phần 1 suất trẻ' : 'Chưa có thông số'
    };
  }

  if (displayCal === 0) {
    return {
      calories: 0,
      protein: 0,
      fat: 0,
      carbs: 0,
      proteinPct: 0,
      fatPct: 0,
      carbsPct: 0,
      standard,
      status: 'empty',
      statusLabel: 'Chưa chọn món ăn'
    };
  }

  const calOk = displayCal >= standard.minCalories * 0.85 && displayCal <= standard.maxCalories * 1.15;
  const pOk = proteinPct >= standard.proteinPctRange[0] - 3 && proteinPct <= standard.proteinPctRange[1] + 5;
  const fOk = fatPct >= standard.fatPctRange[0] - 5 && fatPct <= standard.fatPctRange[1] + 6;

  let status = 'balanced';
  let statusLabel = `Đạt chuẩn Bộ GD&ĐT (${standard.minCalories}–${standard.maxCalories} Kcal)`;
  if (!calOk) {
    status = displayCal < standard.minCalories * 0.85 ? 'low_energy' : 'high_energy';
    statusLabel = displayCal < standard.minCalories * 0.85
      ? `Chưa đủ định mức bán trú (${standard.minCalories}–${standard.maxCalories} Kcal)`
      : `Cao hơn khuyến nghị (${standard.minCalories}–${standard.maxCalories} Kcal)`;
  } else if (!pOk || !fOk) {
    status = 'adjust_macro';
    statusLabel = 'Đủ năng lượng · Gợi ý cân chỉnh thêm tỷ lệ Đạm/Béo';
  }

  return {
    calories: displayCal,
    protein: round1(effectiveP),
    fat: round1(effectiveF),
    carbs: round1(effectiveC),
    proteinPct,
    fatPct,
    carbsPct,
    standard,
    status,
    statusLabel
  };
};

