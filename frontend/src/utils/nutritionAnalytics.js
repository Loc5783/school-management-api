/**
 * @fileoverview Tiện ích tính toán & đối chiếu cân đối dinh dưỡng mầm non chuẩn Pháp lý Việt Nam:
 * - Đa lượng: Năng lượng (Kcal), Đạm (P), Béo (L), Bột đường (G), Chất xơ (Fiber).
 * - Vi chất thiết yếu: Canxi (mg), Sắt (mg), Kẽm (mg), Vitamin A (mcg), Vitamin C (mg), Vitamin D (mcg), Natri (mg).
 * - Tỷ lệ thải bỏ đi chợ (`refusePct %`) theo Bảng Thành phần Thực phẩm Việt Nam (Bộ Y tế – Viện Dinh dưỡng, 2017).
 * - Hỗ trợ song song 2 Khung Bữa ăn Pháp lý:
 *   1. `standard_moet`: Chuẩn Công lập Bộ GD&ĐT theo VBHN `01/VBHN-BGDĐT` & Thông tư `51/2020/TT-BGDĐT` (Trưa + Phụ).
 *   2. `full_boarding_breakfast`: Bán trú Cả ngày có Bữa Sáng + Phụ sáng + Trưa + Xế (70–80% nhu cầu cả ngày).
 */

export const NUTRITION_LEGAL_DOCUMENTS_CLIENT = [
  {
    code: 'VBHN_01_2021_BGDDT',
    documentNumber: '01/VBHN-BGDĐT',
    issuingAuthority: 'Bộ Giáo dục và Đào tạo',
    issuedDate: '13/04/2021',
    shortTitle: 'VBHN 01/VBHN-BGDĐT — Chương trình Giáo dục Mầm non',
    scopeApplied: 'Quy định bắt buộc số bữa ăn, nhu cầu năng lượng Kcal tại trường và tỷ lệ chất sinh năng lượng P – L – G cho Nhà trẻ (6–36 tháng) và Mẫu giáo (3–6 tuổi).',
    keyProvisions: [
      'Nhà trẻ 6–12 tháng: Cả ngày 600–700 Kcal; tại trường 60–70% (~420–490 Kcal), P 13–20%, L 30–40%, G 47–50%.',
      'Nhà trẻ 12–36 tháng: Cả ngày 930–1.000 Kcal; tại trường 60–70% (600–651 Kcal, 2 bữa chính + 1 bữa phụ), P 13–20%, L 30–40%, G 47–50%.',
      'Mẫu giáo 3–6 tuổi: Cả ngày 1.230–1.320 Kcal; tại trường 50–55% (615–726 Kcal cho 1 bữa chính + 1 bữa phụ), P 13–20%, L 25–35%, G 52–60%.'
    ]
  },
  {
    code: 'TT_51_2020_BGDDT',
    documentNumber: '51/2020/TT-BGDĐT',
    issuingAuthority: 'Bộ trưởng Bộ GD&ĐT',
    issuedDate: '31/12/2020',
    shortTitle: 'Thông tư 51/2020/TT-BGDĐT — Chuẩn Dinh dưỡng Mẫu giáo & Nhà trẻ',
    scopeApplied: 'Sửa đổi, bổ sung chế độ dinh dưỡng bán trú: Bữa trưa 30–35% năng lượng ngày, Bữa phụ 15–20%, nước uống 1.6–2.0 lít/trẻ/ngày.',
    keyProvisions: [
      'Đảm bảo tối thiểu 4 nhóm thực phẩm trong bữa chính, phối hợp hài hòa đạm động vật và đạm thực vật.',
      'Nếu trường tổ chức thêm Bữa sáng tại trường thì cộng thêm 20–25% nhu cầu cả ngày (đạt 70–80% tổng Kcal ngày).'
    ]
  },
  {
    code: 'QD_2195_2022_BGDDT',
    documentNumber: '2195/QĐ-BGDĐT',
    issuingAuthority: 'Bộ Giáo dục và Đào tạo',
    issuedDate: '10/08/2022',
    shortTitle: 'Quyết định 2195/QĐ-BGDĐT — Hướng dẫn Tổ chức Bữa ăn Học đường',
    scopeApplied: 'Nguyên tắc xây dựng thực đơn tuần không lặp món, đa dạng 10–15 thực phẩm/ngày theo mùa 3 miền Bắc – Trung – Nam.',
    keyProvisions: [
      'Không lặp lại món ăn chính trong tuần; hạn chế tối đa thực phẩm chế biến sẵn nhiều muối và đường đơn.',
      'Áp dụng ngân hàng thực đơn cân bằng dinh dưỡng mầm non phù hợp nguồn thực phẩm địa phương.'
    ]
  },
  {
    code: 'BANG_TPTP_VN_2017_BYT',
    documentNumber: 'BTP-VDD-2007/2017',
    issuingAuthority: 'Viện Dinh dưỡng Quốc gia – Bộ Y tế (NXB Y học)',
    issuedDate: '2007 & Cập nhật 2017',
    shortTitle: 'Bảng Thành phần Thực phẩm Việt Nam (Bộ Y tế – Viện Dinh dưỡng)',
    scopeApplied: 'Căn cứ chuẩn quốc gia để quy đổi Kcal, P – L – G, Chất xơ, 7 Vi chất trên 100g phần ăn được và Tỷ lệ thải bỏ (%) khi đi chợ.',
    keyProvisions: [
      'Toàn bộ chỉ số dinh dưỡng được tính trên 100g phần thực phẩm sạch ăn được (Net edible weight).',
      'Khối lượng mua thực tế đi chợ (Gross weight) = Khối lượng sạch ăn được / (1 − Tỷ lệ thải bỏ % / 100).'
    ]
  },
  {
    code: 'RDA_VN_BYT_TT43_2016',
    documentNumber: '43/2014/TT-BYT & QĐ 2824/QĐ-BYT (Cập nhật 2016)',
    issuingAuthority: 'Bộ Y tế – Viện Dinh dưỡng Quốc gia',
    issuedDate: '24/11/2014 & 2016',
    shortTitle: 'Bảng Nhu cầu Dinh dưỡng Khuyến nghị cho Người Việt Nam (RDA)',
    scopeApplied: 'Định mức khuyến nghị hằng ngày về Canxi, Sắt, Kẽm, Vitamin A, Vitamin D, Vitamin C cho trẻ em Việt Nam.',
    keyProvisions: [
      'Trẻ 1–3 tuổi (cả ngày): Canxi 500mg · Sắt 7.7mg · Kẽm 4.1mg · Vitamin A 400mcg · Vitamin D 5mcg (200 IU) · Vitamin C 30mg.',
      'Trẻ 4–6 tuổi (cả ngày): Canxi 600mg · Sắt 8.4mg · Kẽm 5.1mg · Vitamin A 450mcg · Vitamin D 5mcg (200 IU) · Vitamin C 30mg.'
    ]
  },
  {
    code: 'QD_1246_2017_BYT',
    documentNumber: '1246/QĐ-BYT',
    issuingAuthority: 'Bộ Y tế',
    issuedDate: '31/03/2017',
    shortTitle: 'Quyết định 1246/QĐ-BYT — Kiểm thực 3 bước & Lưu mẫu 24 giờ',
    scopeApplied: 'Quy định bắt buộc đối với bếp ăn bán trú trường mầm non (từ 30 suất ăn trở lên).',
    keyProvisions: [
      'Thực hiện sổ Kiểm thực 3 bước: Trước khi chế biến – Trong khi chế biến – Trước khi trẻ ăn.',
      'Lưu mẫu thức ăn từng món: Món đặc >= 100g, Món lỏng >= 150ml, bảo quản tủ riêng 2°C – 8°C tối thiểu đủ 24 giờ có niêm phong.'
    ]
  },
  {
    code: 'TTLT_13_2016_BYT_BGDDT',
    documentNumber: '13/2016/TTLT-BYT-BGDĐT',
    issuingAuthority: 'Bộ Y tế – Bộ Giáo dục và Đào tạo',
    issuedDate: '12/05/2016',
    shortTitle: 'Thông tư liên tịch 13/2016/TTLT-BYT-BGDĐT — Y tế Trường học',
    scopeApplied: 'Quy định bếp ăn một chiều chống nhiễm chéo sống – chín, khám sức khỏe cấp dưỡng và quản lý dị ứng học đường.',
    keyProvisions: [
      'Bếp ăn bố trí theo quy trình một chiều; tách khay ăn an toàn riêng cho học sinh có hồ sơ dị ứng thực phẩm.'
    ]
  },
  {
    code: 'WHO_NIN_CHILD_SODIUM_SAFETY',
    documentNumber: 'WHO-2012/2023 & Khuyến nghị VDD',
    issuingAuthority: 'Tổ chức Y tế Thế giới (WHO) & Viện Dinh dưỡng',
    issuedDate: '2023',
    shortTitle: 'Khuyến nghị Nhi khoa WHO & Viện Dinh dưỡng (Muối, Đường & Botulism)',
    scopeApplied: 'Kiểm soát Natri bảo vệ thận trẻ nhỏ, chống ngộ độc Botulism mật ong (<12m) và phòng hóc nghẹn.',
    keyProvisions: [
      'Trẻ < 12 tháng: Không nêm muối công nghiệp, tuyệt đối cấm mật ong; Trẻ 1–3 tuổi: Natri tại trường < 650mg; 3–6 tuổi < 850mg.'
    ]
  }
];

export const MEAL_SCHEDULE_MODE_OPTIONS = [
  {
    value: 'full_boarding_breakfast',
    label: 'Bán trú Cả ngày (Có Bữa Sáng + Sữa · 70–80% Kcal ngày)',
    shortLabel: 'Bán trú cả ngày (Có ăn sáng)',
    legalCitation: 'VBHN 01/VBHN-BGDĐT + Phân bổ bữa sáng 20–25% theo Viện Dinh dưỡng (Bộ Y tế) & QĐ 2195/QĐ-BGDĐT'
  },
  {
    value: 'standard_moet',
    label: 'Chuẩn Công lập Bộ GD&ĐT (Không ăn sáng · Trưa + Phụ: 50–70% Kcal ngày)',
    shortLabel: 'Chuẩn 01/VBHN-BGDĐT (Không ăn sáng)',
    legalCitation: 'Văn bản hợp nhất số 01/VBHN-BGDĐT (13/04/2021) & Thông tư 51/2020/TT-BGDĐT'
  }
];

export const STANDARDS_BY_SCHEDULE_MODE = {
  standard_moet: {
    infant: {
      key: 'infant',
      label: 'Nhũ nhi / Nhà trẻ nhỏ (6 – 12 tháng · Chuẩn Bộ)',
      shortLabel: '6–12m (Chuẩn Bộ)',
      fullDayRange: '600–700 Kcal',
      schoolShare: '60–70%',
      minCalories: 420,
      maxCalories: 490,
      proteinPctRange: [13, 20],
      fatPctRange: [30, 40],
      carbsPctRange: [47, 50],
      legalCitation: 'VBHN 01/VBHN-BGDĐT (Nhà trẻ 6–12 tháng)',
      micronutrientTargets: { calciumMg: 260, ironMg: 5.5, zincMg: 2.6, vitaminAMcg: 260, vitaminCMg: 18, fiberG: 3, maxSodiumMg: 320 }
    },
    nursery: {
      key: 'nursery',
      label: 'Khối Nhà trẻ (18 – 36 tháng · Chuẩn Bộ GD&ĐT)',
      shortLabel: 'Nhà trẻ 18–36m (Chuẩn Bộ)',
      fullDayRange: '930–1.000 Kcal',
      schoolShare: '60–70% (2 chính + 1 phụ)',
      minCalories: 600,
      maxCalories: 651,
      proteinPctRange: [13, 20],
      fatPctRange: [30, 40],
      carbsPctRange: [47, 50],
      legalCitation: 'Phần II VBHN 01/VBHN-BGDĐT (600–651 Kcal tại trường)',
      micronutrientTargets: { calciumMg: 325, ironMg: 5.0, zincMg: 2.7, vitaminAMcg: 260, vitaminCMg: 20, fiberG: 6, maxSodiumMg: 600 }
    },
    preschool: {
      key: 'preschool',
      label: 'Khối Mẫu giáo (3 – 6 tuổi · Chuẩn Bộ GD&ĐT)',
      shortLabel: 'Mẫu giáo 3–6t (Chuẩn Bộ)',
      fullDayRange: '1.230–1.320 Kcal',
      schoolShare: '50–55% (1 chính + 1 phụ)',
      minCalories: 615,
      maxCalories: 726,
      proteinPctRange: [13, 20],
      fatPctRange: [25, 35],
      carbsPctRange: [52, 60],
      legalCitation: 'Thông tư 51/2020/TT-BGDĐT & VBHN 01/VBHN-BGDĐT (615–726 Kcal tại trường)',
      micronutrientTargets: { calciumMg: 330, ironMg: 4.5, zincMg: 2.8, vitaminAMcg: 245, vitaminCMg: 18, fiberG: 8, maxSodiumMg: 750 }
    },
    all: {
      key: 'all',
      label: 'Toàn trường — Khung Chuẩn Bộ GD&ĐT (Trưa + Phụ)',
      shortLabel: 'Toàn trường (Chuẩn Bộ)',
      fullDayRange: '930–1.320 Kcal',
      schoolShare: '50–70%',
      minCalories: 600,
      maxCalories: 726,
      proteinPctRange: [13, 20],
      fatPctRange: [25, 38],
      carbsPctRange: [47, 60],
      legalCitation: 'VBHN 01/VBHN-BGDĐT & Thông tư 51/2020/TT-BGDĐT',
      micronutrientTargets: { calciumMg: 325, ironMg: 4.8, zincMg: 2.8, vitaminAMcg: 250, vitaminCMg: 18, fiberG: 7, maxSodiumMg: 700 }
    }
  },
  full_boarding_breakfast: {
    infant: {
      key: 'infant',
      label: 'Lớp Mầm Cháo / Nhũ nhi (6 – 18 tháng · Cả ngày)',
      shortLabel: 'Mầm cháo 6–18m (Có ăn sáng)',
      fullDayRange: '650–820 Kcal',
      schoolShare: '70–80% (Sáng + Trưa + Xế + Sữa)',
      minCalories: 480,
      maxCalories: 640,
      proteinPctRange: [13, 20],
      fatPctRange: [32, 42],
      carbsPctRange: [45, 52],
      legalCitation: 'VBHN 01/VBHN-BGDĐT + Bảng RDA Bộ Y tế (TT 43/2014/TT-BYT)',
      micronutrientTargets: { calciumMg: 350, ironMg: 6.2, zincMg: 3.0, vitaminAMcg: 300, vitaminCMg: 22, fiberG: 4, maxSodiumMg: 380 }
    },
    nursery: {
      key: 'nursery',
      label: 'Khối Nhà trẻ (18 – 36 tháng · Có ăn sáng)',
      shortLabel: 'Nhà trẻ < 3 tuổi (Có ăn sáng)',
      fullDayRange: '930–1.000 Kcal',
      schoolShare: '70–80% (Sáng + Phụ + Trưa + Xế)',
      minCalories: 650,
      maxCalories: 800,
      proteinPctRange: [13, 20],
      fatPctRange: [30, 40],
      carbsPctRange: [47, 55],
      legalCitation: 'VBHN 01/VBHN-BGDĐT + Phân bổ bữa sáng Viện Dinh dưỡng (Bộ Y tế)',
      micronutrientTargets: { calciumMg: 380, ironMg: 5.8, zincMg: 3.2, vitaminAMcg: 310, vitaminCMg: 24, fiberG: 8, maxSodiumMg: 680 }
    },
    preschool: {
      key: 'preschool',
      label: 'Khối Mẫu giáo (3 – 6 tuổi · Có ăn sáng)',
      shortLabel: 'Mẫu giáo 3–6 tuổi (Có ăn sáng)',
      fullDayRange: '1.230–1.320 Kcal',
      schoolShare: '70–80% (Sáng + Phụ + Trưa + Xế)',
      minCalories: 840,
      maxCalories: 1056,
      proteinPctRange: [13, 20],
      fatPctRange: [25, 35],
      carbsPctRange: [52, 60],
      legalCitation: 'TT 51/2020/TT-BGDĐT (01/VBHN-BGDĐT) + QĐ 2195/QĐ-BGDĐT & Bảng RDA Bộ Y tế',
      micronutrientTargets: { calciumMg: 450, ironMg: 6.3, zincMg: 3.8, vitaminAMcg: 340, vitaminCMg: 24, fiberG: 10, maxSodiumMg: 850 }
    },
    all: {
      key: 'all',
      label: 'Chuẩn Bán trú Toàn trường (Có ăn sáng)',
      shortLabel: 'Toàn trường (Có ăn sáng)',
      fullDayRange: '930–1.320 Kcal',
      schoolShare: '70–80%',
      minCalories: 680,
      maxCalories: 1020,
      proteinPctRange: [13, 20],
      fatPctRange: [25, 38],
      carbsPctRange: [48, 60],
      legalCitation: 'VBHN 01/VBHN-BGDĐT + QĐ 2195/QĐ-BGDĐT & Bảng RDA Bộ Y tế 2016',
      micronutrientTargets: { calciumMg: 420, ironMg: 6.0, zincMg: 3.5, vitaminAMcg: 325, vitaminCMg: 24, fiberG: 9, maxSodiumMg: 800 }
    }
  }
};

export const PRESCHOOL_NUTRITION_STANDARDS = STANDARDS_BY_SCHEDULE_MODE.full_boarding_breakfast;

export const REGION_LABELS_VI = {
  all_regions: 'Toàn quốc (3 Miền)',
  north: 'Miền Bắc',
  central: 'Miền Trung',
  south: 'Miền Nam'
};

export const REGION_OPTIONS_VI = [
  { value: 'all_regions', label: 'Tất cả 3 Miền (Toàn quốc)' },
  { value: 'north', label: 'Ẩm thực Miền Bắc' },
  { value: 'central', label: 'Ẩm thực Miền Trung' },
  { value: 'south', label: 'Ẩm thực Miền Nam' }
];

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
  infant: 'Lớp Mầm Cháo / Nhũ nhi (6 – 18 tháng)',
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

export const resolveClientNutritionStandard = (targetGroup = 'preschool', mealScheduleMode = 'full_boarding_breakfast') => {
  const modeMap = STANDARDS_BY_SCHEDULE_MODE[mealScheduleMode] || STANDARDS_BY_SCHEDULE_MODE.full_boarding_breakfast;
  const normalizedTarget =
    targetGroup === 'nursery_group' || targetGroup === '1-2' || targetGroup === '2-3'
      ? 'nursery'
      : targetGroup === 'preschool_group' || targetGroup === '3-4' || targetGroup === '4-5' || targetGroup === '5-6'
        ? 'preschool'
        : targetGroup === 'school_wide'
          ? 'all'
          : targetGroup === '6-12m' || targetGroup === 'infant'
            ? 'infant'
            : modeMap[targetGroup]
              ? targetGroup
              : 'preschool';
  return modeMap[normalizedTarget];
};

/**
 * Quy đổi định lượng nguyên liệu 1 suất ăn sang gram phần ăn được tương đương.
 */
export const toEquivalentGrams = (quantity, unit = '', ingredientName = '') => {
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  const u = String(unit || '').trim().toLowerCase();
  if (u === 'g' || u === 'gam' || u === 'gram' || u === 'ml') return qty;
  if (u === 'kg' || u === 'l' || u === 'lit' || u === 'lít' || u === 'liter') return qty * 1000;
  if (u === 'piece' || u === 'pcs' || u === 'quả' || u === 'qua' || u === 'cái' || u === 'cai') {
    if (/trứng cút/i.test(ingredientName)) return qty * 11;
    if (/trứng/i.test(ingredientName)) return qty * 50;
    return qty * 90;
  }
  if (u === 'box' || u === 'hộp' || u === 'hop') {
    if (/sữa tươi|thanh trùng/i.test(ingredientName)) return qty * 180;
    return qty * 100;
  }
  if (u === 'can' || u === 'lon') return qty * 180;
  if (u === 'bottle' || u === 'chai') return qty * 250;
  if (u === 'pack' || u === 'gói' || u === 'goi') return qty * 50;
  return qty;
};

export const computeGrossPurchaseGramsClient = (edibleGrams, refusePct = 0) => {
  const net = Math.max(0, Number(edibleGrams) || 0);
  const safeRefuse = Math.min(85, Math.max(0, Number(refusePct) || 0));
  if (safeRefuse <= 0) return round1(net);
  return round1(net / (1 - safeRefuse / 100));
};

/**
 * Tính toán tức thì trên giao diện Kcal, P – L – G, Chất xơ, 7 Vi chất, Khối lượng đi chợ và Dị nguyên từ nguyên liệu.
 */
export const computeDishNutritionClient = (rawIngredients = [], masterIngredients = []) => {
  const masterById = new Map((masterIngredients || []).map((m) => [String(m._id), m]));
  let calories = 0;
  let protein = 0;
  let fat = 0;
  let carbs = 0;
  let fiber = 0;
  let calciumMg = 0;
  let ironMg = 0;
  let zincMg = 0;
  let vitaminAMcg = 0;
  let vitaminCMg = 0;
  let vitaminDMcg = 0;
  let sodiumMg = 0;
  let totalGrams = 0;
  let totalGrossGrams = 0;
  const allergenSet = new Set();
  const rows = [];

  (rawIngredients || []).forEach((item, rowIndex) => {
    const master = masterById.get(String(item?.ingredientId || ''));
    const qty = Number(item?.quantity);
    if (!master || !Number.isFinite(qty) || qty <= 0) return;

    const unit = item.unit || master.unit || 'g';
    const grams = toEquivalentGrams(qty, unit, master.name);
    const refusePct = Math.min(85, Math.max(0, Number(master.refusePct) || 0));
    const grossGrams = computeGrossPurchaseGramsClient(grams, refusePct);
    const factor = grams / 100;

    const p = round1((Number(master.proteinPer100g) || 0) * factor);
    const f = round1((Number(master.fatPer100g) || 0) * factor);
    const c = round1((Number(master.carbsPer100g) || 0) * factor);
    const fb = round1((Number(master.fiberPer100g) || 0) * factor);
    const ca = round1((Number(master.calciumMgPer100g) || 0) * factor);
    const fe = round1((Number(master.ironMgPer100g) || 0) * factor);
    const zn = round1((Number(master.zincMgPer100g) || 0) * factor);
    const vitA = Math.round((Number(master.vitaminAMcgPer100g) || 0) * factor);
    const vitC = round1((Number(master.vitaminCMgPer100g) || 0) * factor);
    const vitD = round1((Number(master.vitaminDMcgPer100g) || 0) * factor);
    const na = Math.round((Number(master.sodiumMgPer100g) || 0) * factor);

    const rawKcal = (Number(master.caloriesPer100g) || 0) * factor;
    const itemKcal = Math.round(rawKcal > 0 ? rawKcal : (p * 4 + f * 9 + c * 4));

    calories += itemKcal;
    protein += p;
    fat += f;
    carbs += c;
    fiber += fb;
    calciumMg += ca;
    ironMg += fe;
    zincMg += zn;
    vitaminAMcg += vitA;
    vitaminCMg += vitC;
    vitaminDMcg += vitD;
    sodiumMg += na;
    totalGrams += grams;
    totalGrossGrams += grossGrams;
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
      refusePct,
      grossGrams: Math.round(grossGrams),
      calories: itemKcal,
      protein: p,
      fat: f,
      carbs: c,
      fiber: fb,
      calciumMg: ca,
      ironMg: fe
    });
  });

  return {
    rows,
    calories: Math.round(calories),
    protein: round1(protein),
    fat: round1(fat),
    carbs: round1(carbs),
    fiber: round1(fiber),
    calciumMg: round1(calciumMg),
    ironMg: round1(ironMg),
    zincMg: round1(zincMg),
    vitaminAMcg: Math.round(vitaminAMcg),
    vitaminCMg: round1(vitaminCMg),
    vitaminDMcg: round1(vitaminDMcg),
    sodiumMg: Math.round(sodiumMg),
    servingSizeGram: Math.max(50, Math.round(totalGrams || 100)),
    grossPurchaseGram: Math.max(50, Math.round(totalGrossGrams || totalGrams || 100)),
    allergens: [...allergenSet]
  };
};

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
    ...pickSimple(day.afternoonSnack),
    ...pickSimple(day.dinner)
  ];
};

/**
 * Tổng hợp dinh dưỡng & vi chất 1 ngày phục vụ.
 */
export const summarizeDayNutrition = (day = {}, dishById = null) => {
  if (!day) {
    return {
      calories: 0, protein: 0, fat: 0, carbs: 0,
      fiber: 0, calciumMg: 0, ironMg: 0, zincMg: 0, vitaminAMcg: 0, vitaminCMg: 0, vitaminDMcg: 0, sodiumMg: 0
    };
  }

  const storedProtein = Number(day.totalProtein) || 0;
  const storedFat = Number(day.totalFat) || 0;
  const storedCarbs = Number(day.totalCarbs) || 0;
  const storedCalories = Number(day.totalCalories) || 0;
  const items = extractDayMealItems(day);
  const hasLiveCatalog = dishById instanceof Map && dishById.size > 0;

  if (!hasLiveCatalog && storedCalories > 0 && storedProtein + storedFat + storedCarbs > 0) {
    return {
      calories: Math.round(storedCalories),
      protein: round1(storedProtein),
      fat: round1(storedFat),
      carbs: round1(storedCarbs),
      fiber: round1(day.totalFiber || 0),
      calciumMg: round1(day.totalCalciumMg || 0),
      ironMg: round1(day.totalIronMg || 0),
      zincMg: round1(day.totalZincMg || 0),
      vitaminAMcg: Math.round(Number(day.totalVitaminAMcg) || 0),
      vitaminCMg: round1(day.totalVitaminCMg || 0),
      vitaminDMcg: round1(day.totalVitaminDMcg || 0),
      sodiumMg: Math.round(Number(day.totalSodiumMg) || 0)
    };
  }

  let cal = 0;
  let p = 0;
  let f = 0;
  let c = 0;
  let fb = 0;
  let ca = 0;
  let fe = 0;
  let zn = 0;
  let vitA = 0;
  let vitC = 0;
  let vitD = 0;
  let na = 0;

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

    fb += Number(dish?.fiber) || Number(item?.fiber) || 0;
    ca += Number(dish?.calciumMg) || Number(item?.calciumMg) || 0;
    fe += Number(dish?.ironMg) || Number(item?.ironMg) || 0;
    zn += Number(dish?.zincMg) || Number(item?.zincMg) || 0;
    vitA += Number(dish?.vitaminAMcg) || Number(item?.vitaminAMcg) || 0;
    vitC += Number(dish?.vitaminCMg) || Number(item?.vitaminCMg) || 0;
    vitD += Number(dish?.vitaminDMcg) || Number(item?.vitaminDMcg) || 0;
    na += Number(dish?.sodiumMg) || Number(item?.sodiumMg) || 0;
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
    carbs: round1(c),
    fiber: round1(fb),
    calciumMg: round1(ca),
    ironMg: round1(fe),
    zincMg: round1(zn),
    vitaminAMcg: Math.round(vitA),
    vitaminCMg: round1(vitC),
    vitaminDMcg: round1(vitD),
    sodiumMg: Math.round(na)
  };
};

/**
 * Tính trung bình dinh dưỡng & vi chất trên ngày của cả tuần (Thứ Hai -> Thứ Sáu).
 */
export const summarizeWeekNutrition = (days = [], dishById = null) => {
  const daySummaries = (days || [])
    .map((d) => summarizeDayNutrition(d, dishById))
    .filter((s) => s.calories > 0);
  if (!daySummaries.length) {
    return {
      calories: 0, protein: 0, fat: 0, carbs: 0,
      fiber: 0, calciumMg: 0, ironMg: 0, zincMg: 0, vitaminAMcg: 0, vitaminCMg: 0, vitaminDMcg: 0, sodiumMg: 0,
      activeDaysCount: 0
    };
  }
  const n = daySummaries.length;
  return {
    calories: Math.round(daySummaries.reduce((acc, s) => acc + s.calories, 0) / n),
    protein: round1(daySummaries.reduce((acc, s) => acc + s.protein, 0) / n),
    fat: round1(daySummaries.reduce((acc, s) => acc + s.fat, 0) / n),
    carbs: round1(daySummaries.reduce((acc, s) => acc + s.carbs, 0) / n),
    fiber: round1(daySummaries.reduce((acc, s) => acc + (s.fiber || 0), 0) / n),
    calciumMg: round1(daySummaries.reduce((acc, s) => acc + (s.calciumMg || 0), 0) / n),
    ironMg: round1(daySummaries.reduce((acc, s) => acc + (s.ironMg || 0), 0) / n),
    zincMg: round1(daySummaries.reduce((acc, s) => acc + (s.zincMg || 0), 0) / n),
    vitaminAMcg: Math.round(daySummaries.reduce((acc, s) => acc + (s.vitaminAMcg || 0), 0) / n),
    vitaminCMg: round1(daySummaries.reduce((acc, s) => acc + (s.vitaminCMg || 0), 0) / n),
    vitaminDMcg: round1(daySummaries.reduce((acc, s) => acc + (s.vitaminDMcg || 0), 0) / n),
    sodiumMg: Math.round(daySummaries.reduce((acc, s) => acc + (s.sodiumMg || 0), 0) / n),
    activeDaysCount: n
  };
};

const formatDeltaPctVi = (delta) => {
  const rounded = Math.round(delta * 10) / 10;
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${String(rounded.toFixed(1)).replace('.', ',')}%`;
};

/**
 * Đánh giá tỷ lệ sinh năng lượng P:L:G (Đạm 4 kcal/g · Béo 9 kcal/g · Tinh bột 4 kcal/g)
 * đối chiếu trực tiếp với khoảng khuyến nghị bán trú mầm non Việt Nam (`standard_moet` vs `full_boarding_breakfast`).
 */
export const evaluateMacroBalanceClient = (
  { calories = 0, protein = 0, fat = 0, carbs = 0 } = {},
  targetGroup = 'preschool',
  mode = 'daily',
  mealScheduleMode = 'full_boarding_breakfast'
) => {
  const standard = resolveClientNutritionStandard(targetGroup, mealScheduleMode);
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
      deviations: [],
      standard,
      legalCitation: 'Bảng TPTP Việt Nam — Viện Dinh dưỡng (Bộ Y tế, 2017) & VBHN 01/VBHN-BGDĐT',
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
      deviations: [],
      standard,
      legalCitation: standard.legalCitation,
      status: 'empty',
      statusLabel: 'Chưa chọn món ăn'
    };
  }

  const deviations = [];
  if (displayCal < standard.minCalories) {
    const diff = displayCal - standard.minCalories;
    deviations.push({
      metric: 'calories',
      direction: 'low',
      delta: diff,
      badgeText: `Thiếu ${Math.abs(diff)} Kcal (${diff} Kcal)`
    });
  } else if (displayCal > standard.maxCalories) {
    const diff = displayCal - standard.maxCalories;
    deviations.push({
      metric: 'calories',
      direction: 'high',
      delta: diff,
      badgeText: `Vượt +${diff} Kcal`
    });
  }

  if (proteinPct < standard.proteinPctRange[0]) {
    const diff = round1(proteinPct - standard.proteinPctRange[0]);
    deviations.push({
      metric: 'protein',
      direction: 'low',
      delta: diff,
      badgeText: `Đạm thấp ${formatDeltaPctVi(diff)}`
    });
  } else if (proteinPct > standard.proteinPctRange[1]) {
    const diff = round1(proteinPct - standard.proteinPctRange[1]);
    deviations.push({
      metric: 'protein',
      direction: 'high',
      delta: diff,
      badgeText: `Đạm cao ${formatDeltaPctVi(diff)}`
    });
  }

  if (fatPct < standard.fatPctRange[0]) {
    const diff = round1(fatPct - standard.fatPctRange[0]);
    deviations.push({
      metric: 'fat',
      direction: 'low',
      delta: diff,
      badgeText: `Béo thấp ${formatDeltaPctVi(diff)}`
    });
  } else if (fatPct > standard.fatPctRange[1]) {
    const diff = round1(fatPct - standard.fatPctRange[1]);
    deviations.push({
      metric: 'fat',
      direction: 'high',
      delta: diff,
      badgeText: `Béo cao ${formatDeltaPctVi(diff)}`
    });
  }

  if (carbsPct < standard.carbsPctRange[0]) {
    const diff = round1(carbsPct - standard.carbsPctRange[0]);
    deviations.push({
      metric: 'carbs',
      direction: 'low',
      delta: diff,
      badgeText: `Bột thấp ${formatDeltaPctVi(diff)}`
    });
  } else if (carbsPct > standard.carbsPctRange[1]) {
    const diff = round1(carbsPct - standard.carbsPctRange[1]);
    deviations.push({
      metric: 'carbs',
      direction: 'high',
      delta: diff,
      badgeText: `Bột cao ${formatDeltaPctVi(diff)}`
    });
  }

  const calOk = displayCal >= standard.minCalories && displayCal <= standard.maxCalories;
  let status = 'balanced';
  let statusLabel = `Trong khoảng khuyến nghị (${standard.minCalories}–${standard.maxCalories} Kcal)`;
  if (!calOk) {
    status = displayCal < standard.minCalories ? 'low_energy' : 'high_energy';
    statusLabel = deviations.map((d) => d.badgeText).join(' · ');
  } else if (deviations.length > 0) {
    status = 'adjust_macro';
    statusLabel = `Đủ Kcal · Lệch: ${deviations.map((d) => d.badgeText).join(', ')}`;
  }

  return {
    calories: displayCal,
    protein: round1(effectiveP),
    fat: round1(effectiveF),
    carbs: round1(effectiveC),
    proteinPct,
    fatPct,
    carbsPct,
    deviations,
    standard,
    legalCitation: standard.legalCitation,
    status,
    statusLabel
  };
};

/**
 * Đếm số ngày trong tuần có ít nhất 1 chỉ số (Kcal hoặc Đạm/Béo/Bột) nằm ngoài khoảng khuyến nghị.
 */
export const countDaysWithNutritionDeviations = (
  days = [],
  dishById = null,
  targetGroup = 'preschool',
  mealScheduleMode = 'full_boarding_breakfast'
) =>
  (days || []).reduce((count, day) => {
    const dayNut = summarizeDayNutrition(day, dishById);
    if (!dayNut || dayNut.calories <= 0) return count;
    const evalDay = evaluateMacroBalanceClient(dayNut, targetGroup, 'daily', mealScheduleMode);
    return count + (evalDay.deviations.length > 0 ? 1 : 0);
  }, 0);

const readBuilderSlotDishIds = (day, slotKey) => {
  if (!day) return [];
  if (slotKey.startsWith('lunch.')) {
    const subKey = slotKey.split('.')[1];
    const legacyMap = {
      mainDishes: 'mainDish',
      stirFryDishes: 'stirFryDish',
      soupDishes: 'soupDish',
      desserts: 'dessert'
    };
    const arr =
      Array.isArray(day.lunch?.[subKey]) && day.lunch[subKey].length
        ? day.lunch[subKey]
        : day.lunch?.[legacyMap[subKey]]?.dishId
          ? [day.lunch[legacyMap[subKey]]]
          : [];
    return arr.map((x) => String(x.dishId)).filter(Boolean);
  }
  const arr =
    Array.isArray(day[slotKey]?.items) && day[slotKey].items.length
      ? day[slotKey].items
      : day[slotKey]?.dishId
        ? [day[slotKey]]
        : [];
  return arr.map((x) => String(x.dishId)).filter(Boolean);
};

/**
 * Kiểm tra một ngày trong thực đơn tuần đã có đủ bữa bắt buộc theo khung bữa ăn pháp lý hay chưa
 * (tự động nhận diện món chính dạng Bột / Cháo / Súp / Bún / Phở / Miến / Bánh canh không cần thêm bát canh phụ).
 */
export const isWeeklyDayCompleteForMode = (day, mealScheduleMode = 'full_boarding_breakfast', dishById = null) => {
  if (!day) return false;
  const mainIds = readBuilderSlotDishIds(day, 'lunch.mainDishes');
  const soupIds = readBuilderSlotDishIds(day, 'lunch.soupDishes');
  const mainIsLiquidOrSoupBowl =
    dishById instanceof Map &&
    mainIds.some((id) =>
      /^(bột|cháo|súp|bún|phở|miến|hủ tiếu|bánh canh)/i.test(String(dishById.get(id)?.name || '').trim())
    );
  if (mealScheduleMode === 'standard_moet') {
    return (
      mainIds.length > 0 &&
      (soupIds.length > 0 || mainIsLiquidOrSoupBowl) &&
      readBuilderSlotDishIds(day, 'afternoonSnack').length > 0
    );
  }
  return (
    readBuilderSlotDishIds(day, 'breakfast').length > 0 &&
    readBuilderSlotDishIds(day, 'morningSnack').length > 0 &&
    mainIds.length > 0 &&
    (soupIds.length > 0 || mainIsLiquidOrSoupBowl) &&
    readBuilderSlotDishIds(day, 'afternoonSnack').length > 0
  );
};
