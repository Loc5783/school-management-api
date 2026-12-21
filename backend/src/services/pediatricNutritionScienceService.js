'use strict';

/**
 * @fileoverview Động cơ Khoa học Dinh dưỡng Nhi khoa, Kiểm soát Tương kỵ Thực phẩm (VSATTP)
 * và Thuật toán Tự động Xếp Thực đơn Bán trú Thông minh 5 Ngày (`Pediatric Nutrition Science Service`).
 *
 * Cơ sở khoa học & pháp lý áp dụng:
 * 1. Nhu cầu Dinh dưỡng Khuyến nghị cho Người Việt Nam (Viện Dinh dưỡng Quốc gia - Bộ Y tế)
 *    và Quy định bữa ăn bán trú mầm non của Bộ Giáo dục & Đào tạo.
 * 2. Quyết định 1246/QĐ-BYT của Bộ Y tế về Chế độ Kiểm thực 3 bước và Lưu mẫu thức ăn 24 giờ
 *    (Món đặc/khô >= 100g, Món lỏng/canh/sữa >= 150ml, bảo quản 2°C – 8°C tối thiểu 24 giờ).
 * 3. Phân tầng An toàn Thực phẩm & Tương tác Sinh hóa Tiêu hóa ở trẻ nhỏ:
 *    - `hard_block` (Chặn cứng có căn cứ an toàn nhi khoa rõ ràng): Chỉ áp dụng cho
 *      nguy cơ ngộ độc Botulism từ mật ong ở trẻ < 1 tuổi (`HONEY_INFANT_BOTULISM`),
 *      nguy cơ hóc nghẹn theo kết cấu ở lớp Mầm cháo (`INFANT_CHOKING_TEXTURE`)
 *      và nguy cơ dị vật đường thở từ hạt nguyên ở lớp Nhà trẻ (`NURSERY_WHOLE_NUT_CHOKING`).
 *    - `caution` (Lưu ý tiêu hóa, hấp thu & đa dạng khẩu phần): Giáp xác kèm trái cây giàu tannin,
 *      trùng 2 món giáp xác cùng bữa, sữa bò uống cùng nước cam chua, cạnh tranh hấp thu Canxi – Sắt,
 *      kết tủa Canxi Oxalate hoặc trùng lặp nguyên liệu tinh bột/đạm.
 */

const DAY_KEYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
const {
    LEGAL_DOCUMENT_BY_CODE,
    MEAL_SCHEDULE_MODES,
    resolveNutritionStandard
} = require('../constants/nutritionLegalStandards');
const { extractDishAllergenCodes } = require('../utils/allergenFormatter');
const DAY_LABELS_VI = {
    monday: 'Thứ Hai',
    tuesday: 'Thứ Ba',
    wednesday: 'Thứ Tư',
    thursday: 'Thứ Năm',
    friday: 'Thứ Sáu'
};

/**
 * Chuẩn nhu cầu năng lượng & tỷ lệ sinh năng lượng P:L:G tại trường (chiếm 50–55% nhu cầu cả ngày của trẻ).
 */
const AGE_NUTRITION_PROFILES = {
    infant: {
        key: 'infant',
        label: 'Lớp Mầm Cháo / Nhũ nhi (6 – 18 tháng)',
        shortLabel: '6 – 18 tháng',
        minCalories: 500,
        maxCalories: 650,
        targetCalories: 580,
        proteinPctRange: [13, 18],
        fatPctRange: [35, 45],
        carbsPctRange: [42, 52],
        allowedDishAges: ['6-12m', '1-2', 'all'],
        textureRequirement: 'Xay nhuyễn / Rây mịn / Cháo hạt vỡ mềm, tuyệt đối không dùng mật ong và thực phẩm tròn cứng dễ hóc.'
    },
    nursery: {
        key: 'nursery',
        label: 'Khối Nhà trẻ (18 – 36 tháng)',
        shortLabel: 'Nhà trẻ 18–36 tháng',
        minCalories: 600,
        maxCalories: 720,
        targetCalories: 660,
        proteinPctRange: [13, 20],
        fatPctRange: [30, 40],
        carbsPctRange: [45, 55],
        allowedDishAges: ['6-12m', '1-2', '2-3', 'all'],
        textureRequirement: 'Cơm nát / Cháo / Súp mềm ẩm, thịt cá băm nhỏ hoặc thái mỏng < 0.5cm, lọc sạch xương và hạt.'
    },
    preschool: {
        key: 'preschool',
        label: 'Khối Mẫu giáo (3 – 6 tuổi)',
        shortLabel: 'Mẫu giáo 3–6 tuổi',
        minCalories: 730,
        maxCalories: 950,
        targetCalories: 830,
        proteinPctRange: [13, 20],
        fatPctRange: [25, 35],
        carbsPctRange: [50, 60],
        allowedDishAges: ['2-3', '3-4', '4-5', '5-6', 'all'],
        textureRequirement: 'Cơm dẻo mềm, thức ăn cắt hạt lựu hoặc miếng vừa muỗng (1–1.5cm) giúp rèn luyện cơ hàm.'
    },
    all: {
        key: 'all',
        label: 'Chuẩn Bán trú Toàn trường (18 tháng – 6 tuổi)',
        shortLabel: 'Toàn trường',
        minCalories: 680,
        maxCalories: 920,
        targetCalories: 790,
        proteinPctRange: [13, 20],
        fatPctRange: [25, 36],
        carbsPctRange: [48, 60],
        allowedDishAges: ['1-2', '2-3', '3-4', '4-5', '5-6', 'all'],
        textureRequirement: 'Chế biến chín mềm từ nguyên liệu chung, chia khay điều chỉnh độ thô riêng cho khối Nhà trẻ và Mẫu giáo.'
    }
};

// Một chuẩn năng lượng DUY NHẤT: lấy min/max/target theo chuẩn pháp lý (khung bán trú có ăn sáng mặc định),
// thay cho bộ số riêng trước đây (vd. Mẫu giáo 730 Kcal lệch với 840 Kcal của chuẩn pháp lý).
Object.values(AGE_NUTRITION_PROFILES).forEach((profile) => {
    const legal = resolveNutritionStandard(profile.key);
    if (legal?.minCalories) {
        profile.minCalories = legal.minCalories;
        profile.maxCalories = legal.maxCalories;
        profile.targetCalories = legal.targetCalories;
    }
});

/**
 * 5 Chế độ Dinh dưỡng Khoa học chuyên biệt trong trường mầm non.
 */
const DIETARY_REGIME_PROFILES = {
    balanced: {
        key: 'balanced',
        label: 'Cân đối Tiêu chuẩn (Bộ GD&ĐT)',
        description: 'Cân bằng 4 nhóm chất Đạm – Béo – Tinh bột – Vitamin & Khoáng chất, xoay vòng đa dạng nguồn đạm động vật và thực vật.',
        calorieFactor: 1.0
    },
    height_immunity: {
        key: 'height_immunity',
        label: 'Tăng Chiều cao & Đề kháng Hô hấp',
        description: 'Ưu tiên thực phẩm giàu Canxi sinh học, Vitamin D3, DHA/Omega-3, Kẽm và Vitamin A – C tự nhiên.',
        calorieFactor: 1.03
    },
    underweight_boost: {
        key: 'underweight_boost',
        label: 'Hỗ trợ Trẻ Nhẹ cân / Suy dinh dưỡng',
        description: 'Tăng đậm độ năng lượng lành mạnh từ dầu ô liu/gấc, sữa, phô mai, cá hồi, thịt bò và tinh bột dễ hấp thu mà không gây quá tải thể tích dạ dày.',
        calorieFactor: 1.1
    },
    weight_control: {
        key: 'weight_control',
        label: 'Kiểm soát Thừa cân / Béo phì',
        description: 'Đảm bảo đủ đạm nạc phát triển chiều cao nhưng tăng cường chất xơ hòa tan, rau xanh, đậu hạt và kiểm soát chất béo bão hòa / đường đơn.',
        calorieFactor: 0.9
    },
    gentle_digestion: {
        key: 'gentle_digestion',
        label: 'Thanh đạm / Dịu bụng & Hồi phục tiêu hóa',
        description: 'Ưu tiên món hầm mềm, cháo súp ấm, enzyme tiêu hóa tự nhiên (đu đủ, sữa chua men sống), hạn chế hải sản giáp xác và dầu mỡ.',
        calorieFactor: 0.95
    }
};

const round1 = (num) => Math.round((Number(num) || 0) * 10) / 10;

/**
 * Quy đổi định lượng nguyên liệu về gram/ml chuẩn để tính tồn kho và nhân khẩu phần.
 */
const toEquivalentGrams = (quantity, unit = '', ingredientName = '') => {
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) return 0;
    const u = String(unit || '').trim().toLowerCase();
    if (u === 'g' || u === 'gam' || u === 'gram' || u === 'ml') return qty;
    if (u === 'kg' || u === 'l' || u === 'lít' || u === 'lit' || u === 'liter') return qty * 1000;
    if (u === 'piece' || u === 'pcs' || u === 'quả' || u === 'qua' || u === 'cái' || u === 'cai') {
        if (/trứng/i.test(ingredientName)) return qty * 55;
        return qty * 90;
    }
    if (u === 'box' || u === 'hộp' || u === 'hop') {
        if (/sữa tươi/i.test(ingredientName)) return qty * 180;
        return qty * 100;
    }
    if (u === 'can' || u === 'lon') return qty * 180;
    if (u === 'pack' || u === 'gói' || u === 'goi') return qty * 50;
    return qty;
};

/**
 * Nhận diện tự động đặc tính sinh hóa, nhóm đạm chính, vi chất nổi bật và chế độ ăn phù hợp của 1 món ăn
 * từ tên món + danh sách nguyên liệu + dị nguyên. Giúp cả món chuẩn lẫn món riêng do trường tự tạo
 * đều có đầy đủ hồ sơ khoa học chi tiết.
 */
const inferScientificSignals = (dish = {}, { recomputeDerived = false } = {}) => {
    const name = String(dish.name || '').toLocaleLowerCase('vi-VN');
    const ingNames = (dish.ingredients || [])
        .map((i) => String(i.ingredientName || i.code || i.ingredientCode || '').toLocaleLowerCase('vi-VN'))
        .join(' | ');
    const combined = `${name} | ${ingNames}`;
    const allergens = new Set((dish.allergens || []).map((a) => String(a || '').toLowerCase()));
    const tags = new Set(recomputeDerived ? [] : (dish.foodSafetyTags || []).map((t) => String(t || '').toLowerCase()));

    // 1. Nhóm đạm chủ đạo
    let primaryProteinGroup = !recomputeDerived && dish.primaryProteinGroup && dish.primaryProteinGroup !== 'none'
        ? dish.primaryProteinGroup
        : 'none';

    if (primaryProteinGroup === 'none') {
        if (/tôm|cua|ghẹ|bề bề|crustacean/.test(combined) || allergens.has('crustacean')) primaryProteinGroup = 'crustacean';
        else if (/cá hồi|cá quả|cá lóc|cá điêu hồng|cá thu|cá |lươn/.test(combined) || allergens.has('fish')) primaryProteinGroup = 'fish';
        else if (/thịt bò|bò bằm|bò hầm|bê /.test(combined)) primaryProteinGroup = 'beef';
        else if (/gà ta|ức gà|đùi gà|chim câu|vịt/.test(combined)) primaryProteinGroup = 'poultry';
        else if (/thịt heo|thịt nạc|sườn|thịt bằm|thịt viên/.test(combined)) primaryProteinGroup = 'pork';
        else if (/trứng gà|trứng cút|flan trứng/.test(combined)) primaryProteinGroup = 'egg';
        else if (/đậu phụ|đậu hũ|đậu xanh|đậu đỏ|óc chó|hạnh nhân|sữa hạt/.test(combined)) primaryProteinGroup = 'plant_soy';
        else if (/sữa tươi|sữa chua|phô mai/.test(combined)) primaryProteinGroup = 'dairy';
    }

    // 2. Thẻ đặc tính sinh hóa thực phẩm (Food Safety & Interaction Tags)
    if (/mật ong/.test(combined)) tags.add('honey_botulism_risk');
    // Quả tròn nhỏ để nguyên quả (nho, cà chua bi, việt quất, nhãn, vải, chôm chôm) -> nguy cơ hóc nghẹn ở trẻ nhỏ
    if (/(^|[\s,(])(nho|cà chua bi|việt quất|nhãn|vải|chôm chôm)([\s,)]|$)/.test(combined)
        && !/cắt|bổ|thái|xay|ép|nghiền|nước |sinh tố|mứt|bỏ hạt|nhãn nhục|khô|canh|hầm|nấu|sốt/.test(combined)) {
        tags.add('whole_round_fruit_choking_risk');
    }
    if (/óc chó|hạnh nhân|đậu phộng|lạc|hạt điều|mè/.test(combined) || allergens.has('tree_nut') || allergens.has('peanut')) {
        tags.add('nut_allergen');
        if (!/sữa hạt|xay mịn|nghiền/.test(combined)) tags.add('whole_nut_choking_risk');
    }
    if (/nui|phở|bún|bánh bao/.test(combined)) tags.add('chewy_solid_texture');
    if (/cam |chanh|quất|bưởi|dứa|thơm|xoài chua|sốt cam/.test(combined)) {
        if (/nước cam|cam sành|chanh/.test(combined) && dish.category === 'beverage') {
            tags.add('acidic_citrus_drink');
        }
        tags.add('vitamin_c_acidic');
    }
    if (/hồng |ổi |nho |trà /.test(combined)) tags.add('high_tannin_fruit');
    if (/sữa tươi/.test(combined)) tags.add('cow_milk_fluid');
    if (/sữa chua/.test(combined)) tags.add('fermented_probiotic_dairy');
    if (/phô mai/.test(combined)) tags.add('calcium_rich_cheese');
    if (allergens.has('milk') || /sữa tươi|sữa chua|phô mai/.test(combined)) tags.add('high_calcium_dairy');
    if (/tôm|cua|nghêu|sò|ốc/.test(combined) || allergens.has('crustacean') || allergens.has('mollusc')) {
        tags.add('crustacean_shellfish');
    }
    if (/cá hồi|cá quả|cá lóc|cá /.test(combined) || allergens.has('fish')) tags.add('fish_seafood');
    if (/thịt bò|gan /.test(combined)) tags.add('heme_iron_rich');
    if (/gan /.test(combined)) tags.add('animal_liver');
    if (/đậu phụ|đậu nành|tào phớ/.test(combined) || allergens.has('soy')) tags.add('soy_tofu');
    if (/đậu xanh|đậu hà lan|đậu đỏ/.test(combined)) tags.add('legume_saponin_cook_thoroughly');
    if (/mồng tơi|rau ngót|cải bó xôi|rau dền|bina/.test(combined)) tags.add('oxalate_leafy_greens');
    if (/khoai tây/.test(combined)) tags.add('potato_solanine_check');
    if (/cà rốt/.test(combined)) tags.add('carrot_beta_carotene');
    if (/củ cải/.test(combined)) tags.add('white_radish');
    if (/bí đỏ/.test(combined)) tags.add('pumpkin_beta_carotene');
    if (/trứng/.test(combined) || allergens.has('egg')) tags.add('egg_protein');
    if (/chuối/.test(combined)) tags.add('potassium_banana');
    if (/đu đủ/.test(combined)) tags.add('papain_papaya');
    if (/cháo|súp/.test(name)) tags.add('soft_porridge_soup');

    // 3. Vi chất nổi bật
    const micronutrients = new Set(recomputeDerived ? [] : (dish.micronutrientHighlights || []));
    if (micronutrients.size === 0) {
        if (/cá hồi|óc chó/.test(combined)) micronutrients.add('Omega-3 (DHA/EPA) phát triển trí não');
        if (tags.has('heme_iron_rich') || /rau ngót/.test(combined)) micronutrients.add('Sắt Heme & Kẽm phòng thiếu máu');
        if (tags.has('high_calcium_dairy') || tags.has('crustacean_shellfish')) micronutrients.add('Canxi & Phốt pho phát triển chiều cao');
        if (tags.has('carrot_beta_carotene') || tags.has('pumpkin_beta_carotene') || /dầu gấc/.test(combined)) {
            micronutrients.add('Tiền chất Vitamin A (Beta-Carotene) sáng mắt');
        }
        if (tags.has('vitamin_c_acidic') || /bông cải|đu đủ|rau ngót/.test(combined)) {
            micronutrients.add('Vitamin C & Chất chống oxy hóa tăng đề kháng');
        }
        if (/yến mạch|đậu xanh|bông cải|su su|mồng tơi|chuối|lê|táo/.test(combined)) {
            micronutrients.add('Chất xơ hòa tan & Prebiotic ngừa táo bón');
        }
        if (tags.has('fermented_probiotic_dairy')) {
            micronutrients.add('Lợi khuẩn Probiotics bảo vệ đường ruột');
        }
        if (/hạt sen|trứng/.test(combined)) {
            micronutrients.add('Choline & Vitamin nhóm B giúp ngủ ngon');
        }
        if (micronutrients.size === 0) {
            micronutrients.add('Cân bằng Năng lượng & Axit amin thiết yếu');
        }
    }

    // 4. Các chế độ dinh dưỡng khoa học phù hợp
    const dietModes = new Set(recomputeDerived ? [] : (dish.suitableDietModes || []));
    if (dietModes.size === 0) {
        dietModes.add('balanced');
        const kcal = Number(dish.calories) || 0;
        const fat = Number(dish.fat) || 0;
        if (tags.has('high_calcium_dairy') || tags.has('crustacean_shellfish') || /cá hồi|bông cải|cam |trứng|thịt bò/.test(combined)) {
            dietModes.add('height_immunity');
        }
        if (kcal >= 140 || fat >= 4.5 || /phô mai|sữa tươi|cá hồi|thịt bò|yến mạch|khoai tây|bánh bao|flan/.test(combined)) {
            dietModes.add('underweight_boost');
        }
        if (fat <= 5.5 && !/flan|bánh bao|phô mai|đường/.test(name)) {
            dietModes.add('weight_control');
        }
        if (!tags.has('crustacean_shellfish') && !/chiên|rán|áp chảo/.test(name) && /cháo|súp|hạt sen|gà ta|rau ngót|bí đao|đu đủ|lê |táo|sữa chua|đậu phụ|thịt heo/.test(combined)) {
            dietModes.add('gentle_digestion');
        }
    }

    // 5. Suy diễn Nhãn thành phần kiêng khem (dietaryFlags) & Độ thô mặc định (servingTextureLevel) cho đối chiếu Hồ sơ đặc biệt của trẻ
    const fullRecipeText = [
        combined,
        String(dish.prepInstructions || '').toLocaleLowerCase('vi-VN'),
        ...(Array.isArray(dish.cookingSteps) ? dish.cookingSteps.map((s) => String(s || '').toLocaleLowerCase('vi-VN')) : []),
        ...(Array.isArray(dish.ingredients) ? dish.ingredients.map((i) => String(i?.ingredientCode || '').toLowerCase()) : [])
    ].join(' | ');

    // Cờ chế độ ăn hoàn toàn do máy suy ra (không có chỗ nhập tay): LUÔN tính lại từ công thức hiện tại,
    // không dùng lại cờ đã lưu lúc nạp thư viện (có thể sai theo quy tắc cũ, vd. mã cà rốt NL_CA_ROT bị coi là cá).
    const dietaryFlags = new Set();
    {
        const hasPork =
            primaryProteinGroup === 'pork' ||
            /thịt heo|thịt lợn|sườn non|sườn heo|giò lụa|giò heo|chà bông heo|thăn heo|nạc vai|mỡ heo|nl_thit_heo|nl_suon_heo|nl_gio_lua/.test(fullRecipeText);
        const hasBeef =
            primaryProteinGroup === 'beef' ||
            /thịt bò|bắp bò|thăn bò|bò bằm|bò viên|gan bò|nl_thit_bo|nl_gan_bo/.test(fullRecipeText);
        const hasPoultry =
            primaryProteinGroup === 'poultry' ||
            // `nl_thit_ga(?!c)`: không nhầm mã quả gấc NL_THIT_GAC_TUOI thành thịt gà
            /thịt gà|gà ta|ức gà|đùi gà|thịt vịt|chim cút|thịt ngan|nl_thit_ga(?!c)|nl_thit_vit|nl_chim_cut/.test(fullRecipeText);
        const hasFish =
            primaryProteinGroup === 'fish' ||
            allergens.has('fish') ||
            // `nl_ca_(?!rot|chua)`: mã cà rốt NL_CA_ROT / cà chua NL_CA_CHUA_* không phải cá
            /cá hồi|cá quả|cá lóc|cá thu|cá basa|cá trắm|cá chép|cá rô|cá điêu hồng|cá ngừ|cá cơm|chả cá|ruốc cá|nl_ca_(?!rot|chua)/.test(fullRecipeText);
        const hasShellfish =
            primaryProteinGroup === 'crustacean' ||
            allergens.has('crustacean') ||
            allergens.has('mollusc') ||
            /tôm |tôm sú|tôm thẻ|tôm đồng|cua đồng|thịt cua|ghẹ|nghêu|ngao|sò |mực|hàu|hến|nl_tom|nl_cua|nl_ngheu|nl_muc|nl_hau/.test(fullRecipeText) ||
            // "ốc" phải là 1 từ riêng (không khớp "Hàn Quốc", "quốc gia")
            /(^|[^\p{L}])ốc /u.test(fullRecipeText);

        if (hasPork) dietaryFlags.add('contains_pork');
        if (hasBeef) dietaryFlags.add('contains_beef');
        if (hasPoultry) dietaryFlags.add('contains_poultry');
        if (hasFish) dietaryFlags.add('contains_fish');
        if (hasShellfish) dietaryFlags.add('contains_shellfish');
        if (/rong biển|wakame|tảo biển|nl_rong_bien/.test(fullRecipeText)) {
            dietaryFlags.add('contains_seaweed');
        }
        if (hasPork || hasBeef || hasPoultry || hasFish || hasShellfish || /lươn|thịt ếch|nước hầm xương|xương ống/.test(fullRecipeText)) {
            dietaryFlags.add('contains_animal_meat');
        }
        if (/hành lá|hành tây|hành tím|hành khô|hành phi|tỏi|hẹ|kiệu|nl_hanh|nl_toi/.test(fullRecipeText)) {
            dietaryFlags.add('contains_allium');
        }
        if (/đậu tằm|fava|bạc hà|menthol/.test(fullRecipeText)) {
            dietaryFlags.add('contains_fava_bean');
        }
        if (/chè |bánh ngọt|sữa đặc|mật ong|đường phèn|đường kính|flan|kem |cay|ớt |tiêu đen|sa tế/.test(fullRecipeText)) {
            dietaryFlags.add('high_sugar_or_spicy');
        }
    }

    const catLower = String(dish.category || '').toLowerCase();
    const servingTextureLevel =
        (!recomputeDerived && ['regular', 'soft_rice', 'porridge_pureed'].includes(dish.servingTextureLevel))
            ? dish.servingTextureLevel
            : (catLower === 'beverage' || /^(bột |cháo |súp |sữa |nước |sinh tố|sữa chua|flan|tàu hũ|đậu hũ non)/i.test(name) || /xay nhuyễn|nghiền mịn/i.test(name))
                ? 'porridge_pureed'
                : (catLower === 'soup' || /^(bún |phở |miến |mì |nui |hủ tiếu|bánh canh|bánh đúc|bánh bao|khoai .* nghiền|đu đủ|chuối|xoài|bơ |dưa hấu|thanh long)/i.test(name))
                    ? 'soft_rice'
                    : 'regular';

    return {
        primaryProteinGroup,
        foodSafetyTags: [...tags],
        dietaryFlags: [...dietaryFlags],
        servingTextureLevel,
        micronutrientHighlights: [...micronutrients],
        suitableDietModes: [...dietModes]
    };
};

/**
 * Sinh tự động quy trình Sơ chế, Các bước nấu chuẩn mầm non, Độ thô theo lứa tuổi,
 * Quy chuẩn Lưu mẫu 24h (QĐ 1246/QĐ-BYT) và Hồ sơ Kỵ thực phẩm chi tiết cho một món ăn.
 */
const enrichDishScientificProfile = (rawDish = {}, options = {}) => {
    const recomputeDerived = Boolean(options?.recomputeDerived);
    if (!recomputeDerived && rawDish && rawDish._scientificEnriched === true) {
        return rawDish;
    }
    const signals = inferScientificSignals(rawDish, { recomputeDerived });
    const cat = rawDish.category || 'main_course';
    const name = String(rawDish.name || 'Món ăn');
    const nameLower = name.toLocaleLowerCase('vi-VN');
    const tags = new Set(signals.foodSafetyTags);

    // 1. Sơ chế chuẩn VSATTP bếp 1 chiều
    const hasIngredients = Array.isArray(rawDish.ingredients) && rawDish.ingredients.length > 0;
    let prepInstructions = rawDish.prepInstructions || '';
    if (!prepInstructions) {
        if (!hasIngredients && rawDish.nutritionSourceMode === 'manual') {
            prepInstructions = 'Chưa khai báo định lượng nguyên liệu chi tiết — vui lòng bổ sung nguyên liệu để hệ thống gợi ý quy trình sơ chế chuẩn VSATTP.';
        } else if (tags.has('fish_seafood')) {
            prepInstructions = 'Kiểm thực tươi sống đầu vào; rửa cá nhanh với nước muối loãng/gừng tươi khử tanh, dùng nhíp kiểm tra kỹ 100% không còn xương dăm trước khi đưa vào khu chế biến chín.';
        } else if (tags.has('crustacean_shellfish')) {
            prepInstructions = 'Chọn tôm tươi sống có nguồn gốc truy xuất rõ ràng; bóc sạch vỏ cứng, đầu nhọn và rút bỏ hoàn toàn chỉ đen lưng tôm; băm/thái theo độ tuổi lớp.';
        } else if (signals.primaryProteinGroup === 'pork' || signals.primaryProteinGroup === 'beef' || signals.primaryProteinGroup === 'poultry') {
            prepInstructions = 'Thịt tươi đạt chuẩn kiểm dịch thú y, rửa sạch để ráo trên bàn inox khu sống riêng biệt; lọc bỏ hoàn toàn gân dai, mỡ thừa và xương vụn trước khi băm/thái.';
        } else if (cat === 'dessert' || cat === 'beverage') {
            prepInstructions = 'Ngâm rửa trái cây dưới vòi nước sạch chảy, tráng nước đun sôi để nguội; gọt sạch vỏ, bỏ hạt hoàn toàn (hoặc kiểm tra hạn sử dụng & độ nguyên vẹn bao bì sữa).';
        } else {
            prepInstructions = 'Nhặt bỏ lá già/cuống cứng, ngâm rửa rau củ tối thiểu 3 lần nước sạch dưới vòi chảy; gọt vỏ củ quả (tuyệt đối loại bỏ củ khoai tây mọc mầm hoặc ngả vỏ xanh).';
        }
    }

    // 2. Các bước nấu chuẩn bếp mầm non
    let cookingSteps = Array.isArray(rawDish.cookingSteps) && rawDish.cookingSteps.length > 0
        ? rawDish.cookingSteps
        : [];
    if (cookingSteps.length === 0) {
        const baseRecipe = String(rawDish.recipe || '').trim();
        if (cat === 'beverage' || (cat === 'dessert' && !/hấp|nấu|chè/.test(nameLower))) {
            cookingSteps = [
                'Bước 1 (Kiểm tra cảm quan): Đối chiếu độ tươi chín tự nhiên hoặc hạn sử dụng, tem niêm phong lô hàng tại bàn chia khu chín.',
                baseRecipe ? `Bước 2 (Chuẩn bị phục vụ): ${baseRecipe}` : 'Bước 2 (Chuẩn bị phục vụ): Cắt miếng vừa miệng bé bằng dao thớt inox tiệt trùng riêng cho đồ ăn chín/trái cây.',
                'Bước 3 (Kiểm soát nhiệt độ): Đảm bảo thức uống/tráng miệng ở nhiệt độ phòng hoặc ấm nhẹ (25°C – 38°C), không cho trẻ ăn đồ lạnh sâu trực tiếp từ tủ mát.',
                'Bước 4 (Lưu mẫu & Chia khay): Trích mẫu lưu 24h bằng dụng cụ vô trùng trước khi chia về các lớp và dùng ngay trong vòng 30–45 phút.'
            ];
        } else {
            cookingSteps = [
                'Bước 1 (Xử lý nhiệt nguyên liệu chính): Làm chín kỹ thực phẩm giàu đạm trên bếp chuyên dụng khu nấu chín, đảm bảo nhiệt độ tâm thực phẩm đạt từ 75°C – 100°C.',
                baseRecipe ? `Bước 2 (Phối trộn & Nấu chín mềm): ${baseRecipe}` : 'Bước 2 (Phối trộn & Nấu chín mềm): Hầm/nấu mềm cùng rau củ tươi cắt theo lứa tuổi, hớt bọt giữ vị ngọt tự nhiên.',
                'Bước 3 (Nêm nhạt chuẩn Nhi khoa & Dầu trẻ em): Nêm rất nhạt (dưới 0.3g muối/bữa cho trẻ <3 tuổi), tắt bếp mới bổ sung dầu ô liu/dầu gấc trẻ em để bảo toàn Vitamin A, D, E và Omega-3.',
                'Bước 4 (Kiểm thực bước 2 & Chia suất nóng): Lưu mẫu 24h ngay tại nồi trước khi chia vào khay inox có nắp giữ ấm (>= 60°C) chuyển xuống từng lớp.'
            ];
        }
    }

    // 3. Độ thô theo lứa tuổi
    const textureByAge = {
        infant: rawDish.textureByAge?.infant || '',
        nursery: rawDish.textureByAge?.nursery || '',
        preschool: rawDish.textureByAge?.preschool || ''
    };
    if (!textureByAge.infant) {
        if (tags.has('honey_botulism_risk')) {
            textureByAge.infant = 'CHỐNG CHỈ ĐỊNH cho trẻ dưới 12 tháng tuổi (có thành phần mật ong — nguy cơ ngộ độc Botulism nhũ nhi).';
        } else if (tags.has('whole_nut_choking_risk') || tags.has('chewy_solid_texture')) {
            textureByAge.infant = 'Không phục vụ nguyên dạng cho trẻ < 15 tháng; cần đổi sang cháo/súp mịn tương đương để phòng hóc nghẹn.';
        } else if (cat === 'beverage') {
            textureByAge.infant = 'Dùng muỗng nhỏ hoặc cốc tập uống có nắp cho trẻ từ 12–18 tháng (sữa bò tươi chỉ dùng cho trẻ >= 12 tháng).';
        } else {
            textureByAge.infant = 'Xay nhuyễn hoặc tán qua rây mịn / cháo hạt vỡ tỷ lệ 1:7 tùy giai đoạn 6–12 tháng hay 12–18 tháng.';
        }
    }
    if (!textureByAge.nursery) {
        if (cat === 'beverage') {
            textureByAge.nursery = 'Rót cốc 120–140ml ở nhiệt độ ấm nhẹ, giáo viên quan sát trẻ uống từ từ khi ngồi yên.';
        } else if (/cơm mềm/.test(nameLower)) {
            textureByAge.nursery = 'Nấu chế độ Cơm nát (tỷ lệ gạo:nước 1:2.0 – 1:2.2), thịt cá băm nhỏ < 0.4cm trộn sốt mềm ẩm dễ nuốt.';
        } else {
            textureByAge.nursery = 'Ninh chín mềm nhừ, rau củ và đạm cắt hạt lựu siêu nhỏ (0.3 – 0.5cm) hoặc băm mịn, tuyệt đối không để sợi dài.';
        }
    }
    if (!textureByAge.preschool) {
        if (cat === 'beverage') {
            textureByAge.preschool = 'Suất chuẩn 140–150ml, hướng dẫn trẻ uống sau bữa chính 20–30 phút, không vừa chạy nhảy vừa uống.';
        } else {
            textureByAge.preschool = 'Cơm dẻo mềm vừa phải, thức ăn thái lát mỏng hoặc viên nhỏ 1.0 – 1.5cm giúp trẻ 3–6 tuổi rèn kỹ năng nhai kỹ.';
        }
    }

    // 4. Quy chuẩn lưu mẫu thức ăn 24h (Quyết định 1246/QĐ-BYT)
    const isLiquid = cat === 'soup' || cat === 'beverage' || /cháo|súp|chè/.test(nameLower);
    const sampleRetentionRule = rawDish.sampleRetentionRule || (
        isLiquid
            ? 'Lưu mẫu món lỏng tối thiểu 150ml trong hộp thủy tinh/inox tiệt trùng có nắp kín, dán nhãn ngày-giờ-người lấy mẫu, bảo quản tủ mát chuyên dụng 2°C – 8°C tối thiểu đủ 24 giờ (QĐ 1246/QĐ-BYT).'
            : 'Lưu mẫu món đặc/tráng miệng tối thiểu 100g trong hộp tiệt trùng riêng biệt, niêm phong ghi rõ ca nấu & người lấy mẫu, bảo quản ở 2°C – 8°C tối thiểu đủ 24 giờ trước khi hủy mẫu (QĐ 1246/QĐ-BYT).'
    );

    // 5. Danh sách tương kỵ / kỵ kết hợp chi tiết để hiển thị trong thẻ (i)
    const incompatibilities = !recomputeDerived && Array.isArray(rawDish.incompatibilities) && rawDish.incompatibilities.length > 0
        ? [...rawDish.incompatibilities]
        : [];

    if (incompatibilities.length === 0) {
        if (tags.has('honey_botulism_risk')) {
            incompatibilities.push({
                targetLabel: 'Trẻ nhũ nhi dưới 12 tháng tuổi & Sữa đậu nành nóng',
                severity: 'hard_block',
                timingRule: 'Tuyệt đối không dùng cho trẻ < 12 tháng',
                reason: 'Mật ong có thể chứa nha bào vi khuẩn Clostridium botulinum mà hệ vi sinh ruột của trẻ dưới 1 tuổi chưa khống chế được; axit hữu cơ trong mật ong cũng dễ kết tủa đạm đậu nành.',
                symptomRisk: 'Nguy cơ ngộ độc thần kinh Botulism ở trẻ dưới 1 tuổi hoặc đầy bụng khó tiêu.'
            });
        }
        if (tags.has('crustacean_shellfish')) {
            incompatibilities.push(
                {
                    targetLabel: 'Trái cây chua giàu Tannin & Vitamin C liều cao (Hồng giòn, Ổi xanh, Nho chua, Nước cam chua sát bữa)',
                    severity: 'caution',
                    timingRule: 'Khuyến nghị tách khỏi bữa có hải sản giáp xác (cách 45–60 phút) cho trẻ tiêu hóa nhạy cảm',
                    reason: 'Lưu ý dân gian / tiêu hóa: đạm giàu Canxi trong tôm cua kết hợp lượng lớn tannin ở trẻ bụng yếu có thể gây khó tiêu nhẹ; không phải căn cứ ngộ độc nên chỉ cảnh báo, không chặn cứng thực đơn.',
                    symptomRisk: 'Có thể gây đầy bụng nhẹ hoặc khó tiêu ở trẻ có hệ tiêu hóa nhạy cảm.'
                },
                {
                    targetLabel: 'Món giáp xác / hải sản thứ 2 trong cùng bữa hoặc 2 bữa liền nhau',
                    severity: 'caution',
                    timingRule: 'Khuyến nghị tối đa 1 món giáp xác/bữa để đa dạng nhóm đạm',
                    reason: 'Lưu ý tiêu hóa & cân đối khẩu phần: ghép 2 món tôm/cua cùng bữa dễ gây ngán, thiếu đa dạng nhóm đạm và có thể làm trẻ bụng yếu đầy hơi.',
                    symptomRisk: 'Có thể gây đầy bụng nhẹ hoặc kém đa dạng axit amin nếu lặp đạm giáp xác liên tục.'
                }
            );
        }
        if (tags.has('fish_seafood')) {
            incompatibilities.push({
                targetLabel: 'Trái cây nhiều nhựa chát/Tannin (Hồng, Lựu, Ổi xanh) & Sữa bò tươi ngay trong bữa ăn',
                severity: 'caution',
                timingRule: 'Tránh dùng chung ngay trong 1 bữa; dùng cách nhau >= 60 phút',
                reason: 'Tannin kết hợp đạm cá gây se niêm mạc ruột và khó tiêu; uống sữa bò ngay sau bữa cá dễ gây tanh lợm giọng, đầy bụng ở trẻ nhỏ.',
                symptomRisk: 'Đầy hơi, lợm giọng nôn trớ ở trẻ có cơ địa nhạy cảm.'
            });
        }
        if (tags.has('cow_milk_fluid')) {
            incompatibilities.push(
                {
                    targetLabel: 'Nước cam chua, Nước chanh, Dứa/Xoài chua (Thực phẩm pH axit < 4.6)',
                    severity: 'caution',
                    timingRule: 'Không uống chung hoặc sát nhau dưới 45–60 phút',
                    reason: 'Axit citric và axit hữu cơ làm kết tủa 80% đạm sữa bò (Casein) thành mảng vón cục cứng trước khi xuống ruột non.',
                    symptomRisk: 'Đầy trướng bụng, ợ chua, nôn trớ sữa vón cục và tiêu chảy thẩm thấu ở trẻ nhỏ.'
                },
                {
                    targetLabel: 'Bữa chính giàu Sắt Heme cao (Thịt bò hầm, Gan động vật) dùng ngay cùng lúc',
                    severity: 'caution',
                    timingRule: 'Nên bố trí sữa vào Phụ sáng (9h) hoặc Bữa xế (14h30), cách bữa trưa >= 60 phút',
                    reason: 'Hàm lượng Canxi cao trong sữa bò cạnh tranh trực tiếp với Sắt trên kênh vận chuyển DMT1 ở niêm mạc tá tràng.',
                    symptomRisk: 'Làm giảm 30–40% hiệu suất hấp thu Sắt dự trữ của trẻ.'
                }
            );
        }
        if (tags.has('acidic_citrus_drink')) {
            incompatibilities.push(
                {
                    targetLabel: 'Sữa bò tươi tiệt trùng & Hải sản giáp xác (Tôm, Cua)',
                    severity: 'caution',
                    timingRule: 'Nên giãn cách bữa có sữa bò hoặc tôm/cua khoảng 45–60 phút',
                    reason: 'Lưu ý tiêu hóa: axit trái cây có thể làm đạm sữa Casein vón nhẹ trong dạ dày và không nên uống lúc bụng rỗng ở trẻ có hệ tiêu hóa nhạy cảm.',
                    symptomRisk: 'Có thể gây đầy bụng nhẹ hoặc ợ chua ở trẻ nhỏ có cơ địa nhạy cảm.'
                }
            );
        }
        if (tags.has('heme_iron_rich')) {
            incompatibilities.push({
                targetLabel: 'Sữa bò tươi / Trà / Thực phẩm giàu Canxi hoặc Phytate liều cao ngay cùng bữa',
                severity: 'caution',
                timingRule: 'Uống sữa cách bữa thịt bò tối thiểu 60 phút; nên ăn kèm trái cây giàu Vitamin C nhẹ sau bữa 20 phút',
                reason: 'Canxi và Tannin ức chế hấp thu Sắt từ thịt bò; ngược lại Vitamin C nhẹ (đu đủ, cam ngọt tráng miệng) giúp tăng hấp thu Sắt.',
                symptomRisk: 'Giảm hấp thu vi chất Sắt và gây nặng bụng nếu kết hợp chồng chéo đạm béo.'
            });
        }
        if (tags.has('soy_tofu')) {
            incompatibilities.push({
                targetLabel: 'Rau chứa nhiều Axit Oxalic (Cải bó xôi, Rau dền, Mồng tơi lượng lớn) & Sữa đậu nành chưa sôi kỹ',
                severity: 'caution',
                timingRule: 'Hạn chế ghép dày đặc trong cùng bữa trưa; bắt buộc nấu chín sôi kỹ >= 100°C',
                reason: 'Canxi/Magie trong đậu phụ kết hợp Oxalate tạo kết tủa Canxi Oxalate không tan; đậu nành sống chứa Saponin & Trypsin inhibitor.',
                symptomRisk: 'Giảm hấp thu Canxi; nếu chế phẩm đậu chưa sôi kỹ sẽ gây buồn nôn, đau bụng ngộ độc giả.'
            });
        }
        if (tags.has('potato_solanine_check')) {
            incompatibilities.push({
                targetLabel: 'Khoai tây mọc mầm / vỏ ngả xanh (Độc tố Solanine) & Ghép trùng 2–3 món khoai/chuối tiêu quá no cùng bữa',
                severity: 'caution',
                timingRule: 'Loại bỏ 100% củ mọc mầm từ khâu kiểm thực bước 1; không xếp 2 món khoai tây cùng bữa',
                reason: 'Khoai tây mọc mầm/vỏ xanh chứa Alcaloid độc Solanine bền nhiệt không bị hủy hết khi nấu thường; ghép nhiều tinh bột đặc gây đầy trướng.',
                symptomRisk: 'Solanine gây ngộ độc cấp (rát họng, nôn mửa, tiêu chảy); trùng tinh bột gây đầy hơi bỏ bữa xế.'
            });
        }
        if (tags.has('egg_protein')) {
            incompatibilities.push({
                targetLabel: 'Sữa đậu nành uống cùng lúc & Quả hồng giòn / Trà chát',
                severity: 'caution',
                timingRule: 'Không dùng chung trong cùng 1 bữa phụ; trứng phải chín hoàn toàn 100% (không lòng đào)',
                reason: 'Trypsin inhibitor còn sót trong đậu nành và Tannin cản trở phân giải Albumin lòng trắng trứng; trứng lòng đào tiềm ẩn vi khuẩn Salmonella.',
                symptomRisk: 'Đầy bụng khó tiêu; nguy cơ nhiễm khuẩn tiêu hóa Salmonella nếu trứng chưa chín kỹ.'
            });
        }
        if (incompatibilities.length === 0) {
            incompatibilities.push({
                targetLabel: 'Thực phẩm ôi thiu, trái cây chát nhiều nhựa hoặc lặp trùng nguyên liệu trong cùng bữa',
                severity: 'caution',
                timingRule: 'Đảm bảo nguyên tắc ăn chín uống sôi & đa dạng nhóm chất trong bữa',
                reason: 'Món ăn thuộc nhóm lành tính, dễ tiêu hóa cho trẻ mầm non; chỉ cần tránh kết hợp trùng lặp nguyên liệu gây ngán và mất cân đối P:L:G.',
                symptomRisk: 'Không có xung đột sinh hóa đặc hiệu nếu tuân thủ đúng quy trình bếp một chiều.'
            });
        }
    }

    const foodSafetyNote = rawDish.foodSafetyNote || (
        tags.has('potato_solanine_check')
            ? 'Kiểm thực Bước 1: Tuyệt đối loại bỏ củ khoai tây có mầm, mắt đen hoặc vỏ chuyển màu xanh (phòng ngộ độc Solanine).'
            : tags.has('legume_saponin_cook_thoroughly')
                ? 'Kiểm thực Bước 2: Các loại hạt đậu phải ninh sôi kỹ hoàn toàn ở 100°C tối thiểu 5–10 phút để khử sạch Saponin tự nhiên.'
                : tags.has('egg_protein')
                    ? 'Kiểm thực Bước 2: Chế biến trứng chín hoàn toàn 100%, tuyệt đối không phục vụ trứng lòng đào cho trẻ mầm non (phòng nhiễm khuẩn Salmonella).'
                    : 'Tuân thủ bếp ăn một chiều: Dao thớt sống – chín tách biệt, thức ăn sau khi nấu chín chuyển đến lớp trong vòng < 2 giờ và giữ ấm >= 60°C.'
    );

    const enrichedResult = {
        ...rawDish,
        prepInstructions,
        cookingSteps,
        textureByAge,
        sampleRetentionRule,
        primaryProteinGroup: signals.primaryProteinGroup,
        suitableDietModes: signals.suitableDietModes,
        micronutrientHighlights: signals.micronutrientHighlights,
        foodSafetyTags: signals.foodSafetyTags,
        dietaryFlags: signals.dietaryFlags,
        servingTextureLevel: signals.servingTextureLevel,
        incompatibilities,
        foodSafetyNote,
        legalBasisCodes: Array.isArray(rawDish.legalBasisCodes) && rawDish.legalBasisCodes.length > 0
            ? rawDish.legalBasisCodes
            : [
                'VBHN_01_2021_BGDDT',
                'TT_51_2020_BGDDT',
                'BANG_TPTP_VN_2017_BYT',
                'QD_1246_2017_BYT',
                ...(tags.has('honey_botulism_risk') || tags.has('whole_nut_choking_risk') ? ['WHO_NIN_CHILD_SODIUM_SAFETY'] : [])
            ],
        legalCitationSummary:
            rawDish.legalCitationSummary ||
            'VBHN 01/VBHN-BGDĐT (TT 51/2020/TT-BGDĐT), Bảng TPTP Việt Nam (Bộ Y tế 2017) & QĐ 1246/QĐ-BYT'
    };
    Object.defineProperty(enrichedResult, '_scientificEnriched', {
        value: true,
        enumerable: false,
        configurable: true
    });
    return enrichedResult;
};

/**
 * Đánh giá tương kỵ thực phẩm, độ tuổi an toàn và trùng lặp nguyên liệu của 1 ngày thực đơn.
 *
 * @param {Object} daySlots `{ breakfast: [dish], morningSnack: [dish], mainDishes: [dish], stirFryDishes: [dish], soupDishes: [dish], desserts: [dish], afternoonSnack: [dish] }`
 * @param {String} targetAgeGroup `'infant' | 'nursery' | 'preschool' | 'all'`
 * @returns {{ hardBlocks: Array, cautions: Array, isSafeForAuto: boolean }}
 */
const evaluateDayFoodCompatibility = (daySlots = {}, targetAgeGroup = 'preschool') => {
    const hardBlocks = [];
    const cautions = [];

    const enrichList = (arr = []) => (Array.isArray(arr) ? arr.filter(Boolean).map(enrichDishScientificProfile) : []);
    const breakfast = enrichList(daySlots.breakfast);
    const morningSnack = enrichList(daySlots.morningSnack);
    const mainDishes = enrichList(daySlots.mainDishes);
    const stirFryDishes = enrichList(daySlots.stirFryDishes);
    const soupDishes = enrichList(daySlots.soupDishes);
    const desserts = enrichList(daySlots.desserts);
    const afternoonSnack = enrichList(daySlots.afternoonSnack);

    const lunchAll = [...mainDishes, ...stirFryDishes, ...soupDishes, ...desserts];
    const allDay = [
        ...breakfast.map((d) => ({ dish: d, slotLabel: 'Bữa sáng' })),
        ...morningSnack.map((d) => ({ dish: d, slotLabel: 'Phụ sáng (9h)' })),
        ...lunchAll.map((d) => ({ dish: d, slotLabel: 'Bữa trưa' })),
        ...afternoonSnack.map((d) => ({ dish: d, slotLabel: 'Bữa xế chiều' }))
    ];

    const hasTag = (dish, tag) => Array.isArray(dish.foodSafetyTags) && dish.foodSafetyTags.includes(tag);

    // 1. Kiểm tra an toàn lứa tuổi (Chặn cứng Mật ong <1 tuổi & Hóc nghẹn ở lớp Mầm cháo/Nhà trẻ)
    for (const { dish, slotLabel } of allDay) {
        if (targetAgeGroup === 'infant' && hasTag(dish, 'honey_botulism_risk')) {
            hardBlocks.push({
                code: 'HONEY_INFANT_BOTULISM',
                severity: 'hard_block',
                slotLabel,
                dishes: [dish.name],
                message: `Chặn an toàn lứa tuổi: "${dish.name}" có mật ong, tuyệt đối chống chỉ định cho trẻ < 12–18 tháng (nguy cơ ngộ độc Botulism nhũ nhi).`
            });
        }
        if (targetAgeGroup === 'infant' && (hasTag(dish, 'whole_nut_choking_risk') || hasTag(dish, 'chewy_solid_texture'))) {
            hardBlocks.push({
                code: 'INFANT_CHOKING_TEXTURE',
                severity: 'hard_block',
                slotLabel,
                dishes: [dish.name],
                message: `Chặn nguy cơ hóc nghẹn: "${dish.name}" có kết cấu sợi/bột đặc/hạt không phù hợp cho lớp Mầm cháo 6–18 tháng.`
            });
        }
        if (targetAgeGroup === 'nursery' && hasTag(dish, 'whole_nut_choking_risk')) {
            hardBlocks.push({
                code: 'NURSERY_WHOLE_NUT_CHOKING',
                severity: 'hard_block',
                slotLabel,
                dishes: [dish.name],
                message: `Chặn nguy cơ dị vật đường thở: "${dish.name}" chứa hạt thô không an toàn cho trẻ Nhà trẻ dưới 36 tháng.`
            });
        }
    }

    // 2. Kiểm tra tương kỵ trong cùng 1 khung bữa (Sáng / Phụ sáng / Trưa / Xế)
    const mealGroups = [
        { label: 'Bữa sáng', items: breakfast },
        { label: 'Phụ sáng (9h)', items: morningSnack },
        { label: 'Bữa trưa', items: lunchAll },
        { label: 'Bữa xế chiều', items: afternoonSnack }
    ];

    for (const group of mealGroups) {
        const items = group.items;
        if (items.length < 2) continue;

        // 2a. Hải sản giáp xác + Trái cây giàu Tannin (Hồng, Ổi xanh, Nho chát, Trà) -> HARD BLOCK; với Nước cam chua -> CAUTION (vẫn tự động loại khi Random)
        const crustaceanDishes = items.filter((d) => hasTag(d, 'crustacean_shellfish'));
        const tanninDishes = items.filter((d) => hasTag(d, 'high_tannin_fruit'));
        const acidicCitrusDishes = items.filter((d) => hasTag(d, 'acidic_citrus_drink'));
        if (crustaceanDishes.length > 0 && tanninDishes.length > 0) {
            // Chỉ là LƯU Ý (khuyến nghị dân gian, chưa có bằng chứng ngộ độc): không chặn cứng việc lập thực đơn
            cautions.push({
                code: 'CRUSTACEAN_TANNIN_CONFLICT',
                severity: 'caution',
                slotLabel: group.label,
                dishes: [crustaceanDishes[0].name, tanninDishes[0].name],
                message: `Lưu ý tiêu hóa (${group.label}): Nên tách "${tanninDishes[0].name}" (nhiều tannin) khỏi bữa có "${crustaceanDishes[0].name}" (cách 45–60 phút) cho trẻ có hệ tiêu hóa nhạy cảm.`
            });
        } else if (crustaceanDishes.length > 0 && acidicCitrusDishes.length > 0) {
            cautions.push({
                code: 'CRUSTACEAN_ACID_CITRUS_CAUTION',
                severity: 'caution',
                slotLabel: group.label,
                dishes: [crustaceanDishes[0].name, acidicCitrusDishes[0].name],
                message: `Lưu ý tiêu hóa (${group.label}): Hạn chế dùng "${acidicCitrusDishes[0].name}" ngay trong bữa có "${crustaceanDishes[0].name}" ở trẻ có hệ tiêu hóa nhạy cảm (nên uống cách bữa 45–60 phút).`
            });
        }

        // 2b. Trùng 2 món Hải sản giáp xác trong cùng bữa -> CAUTION (lưu ý tiêu hóa & đa dạng đạm, không chặn cứng)
        if (crustaceanDishes.length >= 2) {
            cautions.push({
                code: 'DOUBLE_CRUSTACEAN_SAME_MEAL',
                severity: 'caution',
                slotLabel: group.label,
                dishes: crustaceanDishes.map((d) => d.name),
                message: `Lưu ý tiêu hóa & cân đối đạm (${group.label}): "${crustaceanDishes[0].name}" và "${crustaceanDishes[1].name}" cùng thuộc nhóm hải sản giáp xác (Tôm/Cua); nên đổi 1 món sang nhóm đạm khác để đa dạng dưỡng chất và dễ tiêu hóa.`
            });
        }

        // 2c. Sữa bò tươi + Nước cam chua trong cùng khung bữa -> CAUTION (lưu ý tiêu hóa, không chặn cứng)
        const cowMilkDishes = items.filter((d) => hasTag(d, 'cow_milk_fluid'));
        const citrusDrinks = items.filter((d) => hasTag(d, 'acidic_citrus_drink'));
        if (cowMilkDishes.length > 0 && citrusDrinks.length > 0) {
            cautions.push({
                code: 'COW_MILK_CITRUS_CURDLING',
                severity: 'caution',
                slotLabel: group.label,
                dishes: [cowMilkDishes[0].name, citrusDrinks[0].name],
                message: `Lưu ý tiêu hóa (${group.label}): Nên giãn cách thời gian dùng "${cowMilkDishes[0].name}" và "${citrusDrinks[0].name}" (khoảng 45–60 phút) để hạn chế axit trái cây làm vón nhẹ đạm sữa gây đầy bụng ở trẻ nhạy cảm.`
            });
        }

        // 2d. Sữa đậu nành + Trứng trong cùng 1 khung bữa -> CAUTION
        const soyDrinks = items.filter((d) => hasTag(d, 'soy_tofu') && d.category === 'beverage');
        const eggDishes = items.filter((d) => hasTag(d, 'egg_protein'));
        if (soyDrinks.length > 0 && eggDishes.length > 0) {
            cautions.push({
                code: 'SOY_MILK_EGG_DIGESTION',
                severity: 'caution',
                slotLabel: group.label,
                dishes: [soyDrinks[0].name, eggDishes[0].name],
                message: `Lưu ý hấp thu (${group.label}): Kết hợp "${soyDrinks[0].name}" và "${eggDishes[0].name}" dễ gây đầy hơi và giảm phân giải đạm trứng ở trẻ nhỏ.`
            });
        }

        // 2e. Đậu phụ + Rau giàu Oxalate dày đặc cùng bữa trưa -> CAUTION
        const tofuDishes = items.filter((d) => hasTag(d, 'soy_tofu'));
        const oxalateDishes = items.filter((d) => hasTag(d, 'oxalate_leafy_greens'));
        if (tofuDishes.length > 0 && oxalateDishes.length > 0) {
            cautions.push({
                code: 'TOFU_OXALATE_CALCIUM_LOSS',
                severity: 'caution',
                slotLabel: group.label,
                dishes: [tofuDishes[0].name, oxalateDishes[0].name],
                message: `Lưu ý hấp thu vi chất (${group.label}): "${tofuDishes[0].name}" ăn cùng "${oxalateDishes[0].name}" có thể tạo kết tủa Canxi Oxalate làm giảm hấp thu Canxi.`
            });
        }

        // 2f. Thịt bò giàu Sắt heme + Sữa bò tươi ngay cùng bữa -> CAUTION
        const ironDishes = items.filter((d) => hasTag(d, 'heme_iron_rich'));
        if (ironDishes.length > 0 && cowMilkDishes.length > 0) {
            cautions.push({
                code: 'IRON_CALCIUM_COMPETITION',
                severity: 'caution',
                slotLabel: group.label,
                dishes: [ironDishes[0].name, cowMilkDishes[0].name],
                message: `Cạnh tranh vi chất (${group.label}): Canxi trong "${cowMilkDishes[0].name}" làm giảm hấp thu Sắt từ "${ironDishes[0].name}". Nên dời sữa sang bữa phụ cách >= 60 phút.`
            });
        }
    }

    // 3. Kiểm tra sát giờ giữa Bữa sáng (07:30–08:00) và Phụ sáng (09:00): Sữa bò tươi liền kề Nước cam chua hoặc Tôm/Cua liền kề Nước cam chua
    const morningPair = [...breakfast, ...morningSnack];
    if (breakfast.length > 0 && morningSnack.length > 0) {
        const bHasMilk = breakfast.some((d) => hasTag(d, 'cow_milk_fluid'));
        const msHasCitrus = morningSnack.some((d) => hasTag(d, 'acidic_citrus_drink'));
        const bHasCitrus = breakfast.some((d) => hasTag(d, 'acidic_citrus_drink'));
        const msHasMilk = morningSnack.some((d) => hasTag(d, 'cow_milk_fluid'));
        if ((bHasMilk && msHasCitrus) || (bHasCitrus && msHasMilk)) {
            cautions.push({
                code: 'ADJACENT_MILK_CITRUS_MORNING',
                severity: 'caution',
                slotLabel: 'Sáng ↔ Phụ sáng',
                dishes: morningPair.map((d) => d.name),
                message: 'Lưu ý giãn cách giờ ăn: Sữa bò tươi và Nước cam chua bố trí liền kề Sáng – Phụ 9h cần đảm bảo giãn cách tối thiểu 60 phút để tránh vón cục Casein.'
            });
        }
        const bHasCrustacean = breakfast.some((d) => hasTag(d, 'crustacean_shellfish'));
        if (bHasCrustacean && msHasCitrus) {
            cautions.push({
                code: 'ADJACENT_SHRIMP_CITRUS_MORNING',
                severity: 'caution',
                slotLabel: 'Sáng ↔ Phụ sáng',
                dishes: [breakfast.find((d) => hasTag(d, 'crustacean_shellfish')).name, morningSnack.find((d) => hasTag(d, 'acidic_citrus_drink')).name],
                message: 'Lưu ý tiêu hóa: Bữa sáng ăn Tôm/Hải sản giáp xác không nên uống liền Nước cam chua ở bữa Phụ 9h cho trẻ có bụng yếu.'
            });
        }
    }

    // 4. Kiểm tra trùng lặp nguyên liệu đặc trưng ngay trong Bữa trưa (Món mặn – Món xào – Món canh)
    const lunchCooked = [...mainDishes, ...stirFryDishes, ...soupDishes];
    const checkRepeatedLunchFeature = (tagOrRegex, labelVi) => {
        const matched = lunchCooked.filter((d) =>
            typeof tagOrRegex === 'string'
                ? hasTag(d, tagOrRegex)
                : tagOrRegex.test(String(d.name || '').toLocaleLowerCase('vi-VN'))
        );
        if (matched.length >= 2) {
            cautions.push({
                code: `LUNCH_DUPLICATE_${labelVi.toUpperCase().replace(/\s+/g, '_')}`,
                severity: 'caution',
                slotLabel: 'Bữa trưa',
                dishes: matched.map((d) => d.name),
                message: `Trùng nguyên liệu bữa trưa: Có ${matched.length} món cùng dùng ${labelVi} (${matched.map((d) => d.name).join(' + ')}), dễ gây ngán và thiếu đa dạng vi chất.`
            });
        }
    };
    checkRepeatedLunchFeature('potato_solanine_check', 'Khoai tây');
    checkRepeatedLunchFeature('pumpkin_beta_carotene', 'Bí đỏ');
    checkRepeatedLunchFeature('soy_tofu', 'Đậu phụ');

    // 5. Kiểm tra quá tải Giáp xác cả ngày & lặp nhóm đạm chính Sáng – Trưa
    const allDayCrustaceans = allDay.filter(({ dish }) => hasTag(dish, 'crustacean_shellfish'));
    if (allDayCrustaceans.length >= 2 && !cautions.some((c) => c.code === 'DOUBLE_CRUSTACEAN_SAME_MEAL')) {
        cautions.push({
            code: 'MULTIPLE_CRUSTACEAN_IN_DAY',
            severity: 'caution',
            slotLabel: 'Cả ngày',
            dishes: allDayCrustaceans.map((x) => x.dish.name),
            message: `Lặp hải sản giáp xác trong ngày (${allDayCrustaceans.map((x) => x.dish.name).join(' & ')}): Chỉ nên phục vụ tối đa 1 bữa tôm/cua mỗi ngày cho trẻ mầm non.`
        });
    }

    if (breakfast[0] && mainDishes[0]) {
        const bp = breakfast[0].primaryProteinGroup;
        const lp = mainDishes[0].primaryProteinGroup;
        if (bp && bp !== 'none' && bp !== 'dairy' && bp === lp) {
            cautions.push({
                code: 'SAME_PROTEIN_BREAKFAST_LUNCH',
                severity: 'caution',
                slotLabel: 'Sáng & Trưa',
                dishes: [breakfast[0].name, mainDishes[0].name],
                message: `Trùng nhóm đạm chính Sáng – Trưa ("${breakfast[0].name}" & "${mainDishes[0].name}"): Nên đổi nhóm đạm để đa dạng axit amin cho bé.`
            });
        }
    }

    return {
        hardBlocks,
        cautions,
        isSafeForAuto: hardBlocks.length === 0 && cautions.length === 0
    };
};

/**
 * Kiểm tra tương kỵ trên toàn bộ thực đơn 5 ngày (Thứ Hai -> Thứ Sáu).
 */
const evaluateWeekMenuCompatibility = (daysPlan = [], dishLookup = new Map(), targetAgeGroup = 'preschool') => {
    const dayReports = {};
    const allHardBlocks = [];
    const allCautions = [];

    const resolveDishList = (rawList = []) =>
        (Array.isArray(rawList) ? rawList : [])
            .map((item) => {
                if (!item) return null;
                if (typeof item === 'string') return dishLookup.get(item) || null;
                if (item.name && item.category) return item;
                const id = String(item.dishId || item._id || item.code || '');
                return dishLookup.get(id) || null;
            })
            .filter(Boolean);

    for (const dayKey of DAY_KEYS) {
        const dayObj = Array.isArray(daysPlan)
            ? daysPlan.find((d) => d.dayOfWeek === dayKey) || {}
            : daysPlan?.[dayKey] || {};

        const extractSlot = (val) => {
            if (!val) return [];
            if (Array.isArray(val)) return resolveDishList(val);
            if (Array.isArray(val.items)) return resolveDishList(val.items);
            if (val.dishId) return resolveDishList([val]);
            return [];
        };

        const slots = {
            breakfast: extractSlot(dayObj.breakfast),
            morningSnack: extractSlot(dayObj.morningSnack),
            mainDishes: extractSlot(dayObj.lunch?.mainDishes || dayObj.mainDishes),
            stirFryDishes: extractSlot(dayObj.lunch?.stirFryDishes || dayObj.stirFryDishes),
            soupDishes: extractSlot(dayObj.lunch?.soupDishes || dayObj.soupDishes),
            desserts: extractSlot(dayObj.lunch?.desserts || dayObj.desserts),
            afternoonSnack: extractSlot(dayObj.afternoonSnack)
        };

        const report = evaluateDayFoodCompatibility(slots, targetAgeGroup);
        dayReports[dayKey] = report;

        report.hardBlocks.forEach((b) => allHardBlocks.push({ ...b, dayOfWeek: dayKey, dayLabel: DAY_LABELS_VI[dayKey] }));
        report.cautions.forEach((c) => allCautions.push({ ...c, dayOfWeek: dayKey, dayLabel: DAY_LABELS_VI[dayKey] }));
    }

    return {
        valid: allHardBlocks.length === 0,
        hardBlocks: allHardBlocks,
        cautions: allCautions,
        dayReports
    };
};

/**
 * Tạo bộ sinh số giả ngẫu nhiên có hạt giống (Mulberry32) để vừa hỗ trợ Random đa dạng mỗi lần bấm,
 * vừa cho phép kiểm thử đơn vị (unit test) lặp lại chính xác 100%.
 */
const createSeededRng = (seedInput) => {
    let seed = typeof seedInput === 'number' && Number.isFinite(seedInput)
        ? Math.floor(seedInput) >>> 0
        : Math.floor(Date.now() + Math.random() * 1e9) >>> 0;
    return () => {
        seed |= 0;
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
};

/**
 * Chuẩn hóa khóa định danh nguyên liệu thống nhất giữa Kho chuẩn (`NL_*`, tên ghép có dấu `/`)
 * và lô hàng nhập kho thực tế của nhà trường (`ingredientId`, `ingredientCode`, tên rút gọn).
 */
const CORE_INGREDIENT_SYNONYMS = [
    ['NL_GAO_TE', /gạo tẻ|gạo thơm/],
    ['NL_YEN_MACH', /yến mạch/],
    ['NL_BUN_PHO', /bánh phở|bún tươi/],
    ['NL_NUI_RAU_CU', /nui/],
    ['NL_BANH_BAO', /bột mì|vỏ bánh|bánh bao/],
    ['NL_HAT_SEN', /hạt sen/],
    ['NL_DAU_XANH', /đậu xanh/],
    ['NL_THIT_HEO_THAN', /thịt heo|thịt lợn|sườn non|thịt nạc/],
    ['NL_THIT_GA_TA', /gà ta|ức gà|đùi gà|thịt gà/],
    ['NL_THIT_BO_MEM', /thịt bò/],
    ['NL_TRUNG_GA', /trứng gà/],
    ['NL_CA_HOI', /cá hồi/],
    ['NL_CA_LOC_DONG', /cá quả|cá lóc|cá điêu hồng/],
    ['NL_TOM_SU', /tôm sú|tôm tươi/],
    ['NL_SUA_TUOI', /sữa tươi/],
    ['NL_SUA_CHUA', /sữa chua/],
    ['NL_PHO_MAI', /phô mai/],
    ['NL_DAU_PHU_NON', /đậu phụ|đậu hũ/],
    ['NL_SUA_HAT_OC_CHO', /óc chó|hạnh nhân|sữa hạt/],
    ['NL_BI_DO', /bí đỏ/],
    ['NL_CA_ROT', /cà rốt/],
    ['NL_KHOAI_TAY', /khoai tây/],
    ['NL_BONG_CAI_XANH', /bông cải|súp lơ/],
    ['NL_RAU_NGOT', /rau ngót|mồng tơi/],
    ['NL_BI_DAO_SU_SU', /bí đao|su su/],
    ['NL_BAP_NGOT_DAU_HL', /bắp ngọt|ngô ngọt|đậu hà lan/],
    ['NL_CHUOI_CHIN', /chuối/],
    ['NL_DU_DU_XOAI', /đu đủ|xoài/],
    ['NL_CAM_LE_TAO', /cam sành|cam tươi|lê ngọt|táo ngọt/],
    ['NL_DAU_OLIU_TRE_EM', /dầu ô liu|dầu gấc|dầu ăn trẻ em/]
];

const resolveCanonicalStockKey = ({ ingredientId, ingredientCode, ingredientName }, masterById = new Map()) => {
    const master = ingredientId ? masterById.get(String(ingredientId)) : null;
    const rawCode = String(ingredientCode || master?.code || '').trim().toUpperCase();
    if (rawCode && rawCode.startsWith('NL_')) return `CODE:${rawCode}`;

    const normName = String(ingredientName || master?.name || '').trim().toLocaleLowerCase('vi-VN');
    if (normName) {
        for (const [stdCode, regex] of CORE_INGREDIENT_SYNONYMS) {
            if (regex.test(normName)) return `CODE:${stdCode}`;
        }
    }
    if (rawCode) return `CODE:${rawCode}`;
    if (normName) return `NAME:${normName}`;
    if (ingredientId) return `ID:${String(ingredientId)}`;
    return '';
};

/**
 * Tính toán bản đồ tồn kho khả dụng theo nguyên liệu (FEFO: lọc lô còn hạn, ưu tiên lô cận hạn).
 * Khớp chuẩn xác qua `ingredientId`, `ingredientCode`, tên chuẩn hóa và từ đồng nghĩa tiếng Việt.
 */
const buildAvailableInventoryPool = (inventoryLots = [], ingredientsMaster = [], referenceDate = new Date()) => {
    const refTime = referenceDate instanceof Date ? referenceDate.getTime() : new Date(referenceDate).getTime();
    const nearExpiryThreshold = refTime + 7 * 24 * 60 * 60 * 1000;

    const masterById = new Map();
    for (const ing of ingredientsMaster || []) {
        masterById.set(String(ing._id), ing);
    }

    const stockByBucketGrams = new Map();
    const nearExpiryBuckets = new Set();

    for (const lot of inventoryLots || []) {
        if (!lot) continue;
        if (!['available', 'near_expiry'].includes(lot.status)) continue;
        const expTime = lot.expiryDate ? new Date(lot.expiryDate).getTime() : Infinity;
        if (expTime < refTime - 24 * 60 * 60 * 1000) continue;
        const qty = Number(lot.quantity) || 0;
        if (qty <= 0) continue;

        const idStr = String(lot.ingredientId || '');
        const master = masterById.get(idStr);
        const ingName = lot.ingredientName || master?.name || '';
        const bucketKey = resolveCanonicalStockKey(
            { ingredientId: idStr, ingredientCode: lot.ingredientCode || master?.code, ingredientName: ingName },
            masterById
        );
        if (!bucketKey) continue;

        const grams = toEquivalentGrams(qty, lot.unit || master?.unit || 'g', ingName);
        stockByBucketGrams.set(bucketKey, (stockByBucketGrams.get(bucketKey) || 0) + grams);

        if (lot.status === 'near_expiry' || expTime <= nearExpiryThreshold) {
            nearExpiryBuckets.add(bucketKey);
        }
    }

    return {
        masterById,
        stockByNameGrams: stockByBucketGrams,
        nearExpiryNames: nearExpiryBuckets,
        totalAvailableLots: (inventoryLots || []).filter((l) => ['available', 'near_expiry'].includes(l?.status) && Number(l?.quantity) > 0).length
    };
};

/**
 * Kiểm tra xem 1 món ăn có đủ nguyên liệu trong tồn kho ảo còn lại cho `headcount` học sinh hay không.
 */
const checkDishStockAvailability = (dish, virtualStockByBucket, headcount = 30, masterById = new Map()) => {
    const ings = Array.isArray(dish.ingredients) ? dish.ingredients : [];
    if (ings.length === 0) {
        return { canCookFromStock: false, coverageRatio: 0, usesNearExpiry: false, requiredByKey: [] };
    }

    let matchedCount = 0;
    const requiredByKey = [];
    for (const item of ings) {
        const bucketKey = resolveCanonicalStockKey(item, masterById);
        const perChildGrams = toEquivalentGrams(item.quantity, item.unit || 'g', item.ingredientName);
        const totalNeededGrams = perChildGrams * Math.max(1, headcount);
        const availableGrams = virtualStockByBucket.get(bucketKey) || 0;

        requiredByKey.push({
            nKey: bucketKey,
            ingredientId: item.ingredientId,
            ingredientCode: item.ingredientCode || '',
            ingredientName: item.ingredientName,
            unit: item.unit || 'g',
            neededGrams: totalNeededGrams,
            availableGrams
        });

        if (availableGrams + 0.01 >= totalNeededGrams) {
            matchedCount += 1;
        }
    }

    const coverageRatio = matchedCount / ings.length;
    return {
        canCookFromStock: matchedCount === ings.length,
        coverageRatio,
        requiredByKey
    };
};

const isInfantSpecificDish = (dish = {}) => {
    const code = String(dish.code || '').trim().toUpperCase();
    const name = String(dish.name || '');
    if (code.startsWith('HN_NN_')) return true;
    if (/nhũ nhi|mầm cháo|6\s*[-–]\s*12|6\s*[-–]\s*18|sữa công thức|bột gạo.*mịn|rây mịn/i.test(name)) {
        return true;
    }
    const dishAges = Array.isArray(dish.ageGroup) ? dish.ageGroup.filter(Boolean) : [];
    if (dishAges.length > 0 && dishAges.every((a) => a === '6-12m' || a === '1-2')) {
        return true;
    }
    return false;
};

/**
 * Kiểm tra món ăn có phù hợp độ tuổi mục tiêu hay không.
 */
const isDishEligibleForAge = (dish, targetAgeGroup = 'preschool') => {
    const enriched = enrichDishScientificProfile(dish);
    const tags = new Set(enriched.foodSafetyTags || []);
    const dishAges = Array.isArray(enriched.ageGroup) && enriched.ageGroup.length ? enriched.ageGroup : ['all'];

    if (targetAgeGroup === 'infant') {
        if (tags.has('honey_botulism_risk') || tags.has('whole_nut_choking_risk') || tags.has('chewy_solid_texture')) {
            return false;
        }
        // Với lớp mầm cháo 6-18 tháng, món chính buổi sáng/trưa chỉ chọn cháo/súp/cơm nát mềm
        if (enriched.category === 'main_course' && !/cháo|súp|cơm nát|mịn|hầm mềm/.test(String(enriched.name || '').toLocaleLowerCase('vi-VN'))) {
            return false;
        }
        return dishAges.some((a) => ['6-12m', '1-2', 'all'].includes(a));
    }

    if (targetAgeGroup === 'nursery') {
        if (tags.has('whole_nut_choking_risk')) return false;
        if (/^HN_NN_/i.test(String(enriched.code || '')) || /bột gạo.*mịn|sữa công thức|\(nhũ nhi\)/i.test(enriched.name || '')) {
            return false;
        }
        return dishAges.some((a) => ['1-2', '2-3', 'all'].includes(a));
    }

    if (targetAgeGroup === 'preschool') {
        // Tuyệt đối không đưa món Nhũ nhi (6-12m / rây mịn / sữa công thức) hoặc Cơm nát Nhà trẻ vào thực đơn Mẫu giáo
        if (isInfantSpecificDish(enriched)) return false;
        if (/khối nhà trẻ|cơm nát/i.test(enriched.name || '')) return false;
        return dishAges.some((a) => ['3-4', '4-5', '5-6', 'all'].includes(a));
    }

    // Chế độ thực đơn chung toàn trường ('all'): loại trừ món chuyên biệt nhũ nhi và cơm nát riêng nhà trẻ
    if (isInfantSpecificDish(enriched)) return false;
    if (/khối nhà trẻ|cơm nát/i.test(enriched.name || '')) return false;
    return dishAges.some((a) => ['2-3', '3-4', '4-5', '5-6', 'all'].includes(a));
};

/**
 * Chấm điểm mức độ phù hợp của 1 món ăn với Chế độ Dinh dưỡng, Mùa, Dị ứng và FEFO Tồn kho.
 */
const scoreDishForRegime = (dish, {
    slotKey,
    dietaryRegime = 'balanced',
    season = 'all_year',
    excludedAllergenSet = new Set(),
    nearExpiryNames = new Set(),
    stockInfo = null,
    inventoryMode = 'ignore_inventory',
    schoolDishBonus = 0
}) => {
    let score = 50;
    const nameLower = String(dish.name || '').toLocaleLowerCase('vi-VN');
    const modes = new Set(dish.suitableDietModes || []);

    // Ưu tiên món ăn riêng do chính nhà trường xây dựng khi bật chế độ ưu tiên món trường
    if (!dish.isSystemTemplate && schoolDishBonus !== 0) {
        score += schoolDishBonus;
    }

    // Ưu tiên khớp chế độ dinh dưỡng
    if (modes.has(dietaryRegime)) score += 28;
    else if (dietaryRegime !== 'balanced') score -= 12;

    if (dietaryRegime === 'weight_control') {
        if ((Number(dish.fat) || 0) <= 4.5) score += 12;
        if (/rau|bông cải|bí đao|su su|đậu|cá quả|ức gà|lê|táo|đu đủ/.test(nameLower)) score += 14;
        if (/flan|phô mai|bánh bao/.test(nameLower)) score -= 18;
    } else if (dietaryRegime === 'underweight_boost') {
        score += Math.min(22, Math.round((Number(dish.calories) || 0) / 12));
    } else if (dietaryRegime === 'height_immunity') {
        if ((dish.foodSafetyTags || []).some((t) => ['high_calcium_dairy', 'crustacean_shellfish', 'fish_seafood', 'vitamin_c_acidic'].includes(t))) {
            score += 18;
        }
    } else if (dietaryRegime === 'gentle_digestion') {
        if ((dish.foodSafetyTags || []).includes('crustacean_shellfish')) score -= 35;
        if (/cháo|súp|hạt sen|rau ngót|bí đao|đu đủ|sữa chua|gà ta/.test(nameLower)) score += 16;
    }

    // Ưu tiên theo mùa
    if (season === 'spring_summer' && /rau ngót|bí đao|mồng tơi|đậu xanh|sữa chua|đu đủ|cam |bún/.test(nameLower)) {
        score += 10;
    } else if (season === 'autumn_winter' && /hầm|súp|bí đỏ|thịt bò|cá hồi|gừng|quế|ấm|yến mạch/.test(nameLower)) {
        score += 10;
    }

    // Phân biệt món mặn bữa sáng (cháo/phở/nui/súp/miến/xôi/bánh...) vs món mặn bữa trưa (cơm mềm hoặc món mặn riêng của trường)
    const isMorningStyleName = /cháo|phở|bún|nui|súp|miến|mì |xôi|bánh cuốn|bánh mì|bánh bao|bánh canh|hủ tiếu/.test(nameLower);
    const isMorningOnlyPrefix = /^(cháo|phở|bún|nui|miến|mì |xôi|bánh cuốn|bánh mì|bánh bao|bánh canh|hủ tiếu)\b/.test(nameLower);
    if (slotKey === 'breakfast') {
        if (isMorningStyleName) score += 35;
        else if (!dish.isSystemTemplate && !/^cơm /.test(nameLower)) score += 28;
        if (/^cơm /.test(nameLower)) score -= 40;
    }
    if (slotKey === 'mainDishes') {
        if (/^cơm /.test(nameLower)) score += 35;
        else if (isMorningOnlyPrefix) score -= 25;
        else if (!dish.isSystemTemplate) score += 35;
    }

    // Phạt nặng nếu chứa dị nguyên cần loại trừ
    const hasBlockedAllergen = (dish.allergens || []).some((al) => excludedAllergenSet.has(String(al).toLowerCase()));
    if (hasBlockedAllergen) {
        score -= 45;
    }

    // Ưu tiên Kho thực phẩm & giải phóng hàng sắp cận hạn (FEFO)
    if (inventoryMode === 'use_inventory' && stockInfo) {
        if (stockInfo.canCookFromStock) {
            score += 60;
        } else {
            score += Math.round((stockInfo.coverageRatio || 0) * 25) - 45;
        }
        const usesNearExpiry = (dish.ingredients || []).some((i) =>
            nearExpiryNames.has(resolveCanonicalStockKey(i))
        );
        if (usesNearExpiry && stockInfo.coverageRatio > 0) {
            score += 24;
        }
    }

    return score;
};

/**
 * Chọn ngẫu nhiên có trọng số (Weighted Random Choice) trong nhóm ứng viên điểm cao nhất
 * để mỗi lần bấm Random ra thực đơn mới mẻ nhưng luôn nằm trong nhóm tối ưu khoa học.
 */
const pickWeightedTopCandidate = (scoredCandidates = [], rng = Math.random, topK = 5) => {
    if (!scoredCandidates.length) return null;
    const sorted = [...scoredCandidates].sort((a, b) => b.score - a.score);
    const pool = sorted.slice(0, Math.min(topK, sorted.length));
    const minScore = pool[pool.length - 1].score;
    const weights = pool.map((item) => Math.max(1, item.score - minScore + 6));
    const totalWeight = weights.reduce((s, w) => s + w, 0);
    let roll = rng() * totalWeight;
    for (let i = 0; i < pool.length; i += 1) {
        roll -= weights[i];
        if (roll <= 0) return pool[i].dish;
    }
    return pool[0].dish;
};

/**
 * Thuật toán Tự động Xếp Thực đơn Tuần Thông minh 5 Ngày (Monte-Carlo Multi-Constraint Planner).
 *
 * Đảm bảo đồng thời:
 * 1. Đúng độ tuổi (`infant`, `nursery`, `preschool`, `all`) và mục tiêu Kcal + tỷ lệ P:L:G chuẩn Bộ GD&ĐT.
 * 2. Đúng chế độ dinh dưỡng (`balanced`, `height_immunity`, `underweight_boost`, `weight_control`, `gentle_digestion`).
 * 3. Sạch 100% vi phạm tương kỵ `hard_block` và tối thiểu hóa (về 0) cảnh báo `caution`.
 * 4. Đa dạng 5 ngày: Không lặp lại món mặn chính bữa trưa hay món sáng trong cả tuần, luân phiên nhóm đạm.
 * 5. Hỗ trợ đủ 2 chế độ Kho:
 *    - `'use_inventory'`: Xếp theo tồn kho thực tế còn hạn (FEFO) cho `headcount` học sinh; tự báo cáo tỷ lệ đáp ứng kho.
 *    - `'ignore_inventory'`: Xếp tối ưu dinh dưỡng không phụ thuộc kho, kèm bảng dự trù nguyên liệu thiếu cần mua thêm.
 */
const generateSmartWeeklyMenu = ({
    dishes = [],
    inventoryLots = [],
    ingredientsMaster = [],
    targetAgeGroup = 'preschool',
    dietaryRegime = 'balanced',
    mealScheduleMode = 'full_boarding_breakfast',
    region = 'all_regions',
    season = 'all_year',
    inventoryMode = 'ignore_inventory',
    strictStockOnly = false,
    headcount = 30,
    excludedAllergens = [],
    schoolAllergies = [],
    schoolDishBonus = 0,
    randomizeDayOrder = false,
    seed = null
} = {}) => {
    const normalizedScheduleMode = MEAL_SCHEDULE_MODES[mealScheduleMode] ? mealScheduleMode : 'full_boarding_breakfast';
    const legalStandard = resolveNutritionStandard(targetAgeGroup, normalizedScheduleMode);
    const ageProfile = AGE_NUTRITION_PROFILES[targetAgeGroup] || AGE_NUTRITION_PROFILES.preschool;
    const regimeProfile = DIETARY_REGIME_PROFILES[dietaryRegime] || DIETARY_REGIME_PROFILES.balanced;
    const targetDailyKcal = Math.round((legalStandard.targetCalories || ageProfile.targetCalories) * regimeProfile.calorieFactor);
    const excludedAllergenSet = new Set((excludedAllergens || []).map((a) => String(a || '').toLowerCase()));
    const rng = createSeededRng(seed);

    // Bước 1: Làm giàu hồ sơ khoa học và lọc danh sách món ăn hoạt động phù hợp lứa tuổi
    const activeDishes = (dishes || [])
        .filter((d) => d && d.status !== 'inactive')
        .map(enrichDishScientificProfile);

    let ageEligibleDishes = activeDishes.filter((d) => isDishEligibleForAge(d, targetAgeGroup));
    if (ageEligibleDishes.length < 7) {
        // Dự phòng an toàn nếu kho riêng của trường có quá ít món gắn nhãn tuổi (vẫn chặn cứng món sai lứa tuổi nhũ nhi/mật ong)
        ageEligibleDishes = activeDishes.filter((d) => {
            if (targetAgeGroup === 'infant' && (d.foodSafetyTags || []).includes('honey_botulism_risk')) return false;
            if ((targetAgeGroup === 'preschool' || targetAgeGroup === 'all') && isInfantSpecificDish(d)) return false;
            return true;
        });
    }

    const inventoryPool = buildAvailableInventoryPool(inventoryLots, ingredientsMaster);

    const slotDefinitions = normalizedScheduleMode === 'standard_moet'
        ? [
            // Chuẩn VBHN 01/VBHN-BGDĐT & TT 51/2020/TT-BGDĐT (trẻ ăn sáng tại nhà):
            // Mẫu giáo: 1 bữa chính trưa + 1 bữa phụ chiều; Nhà trẻ: Phụ sáng nhẹ + 2 bữa chính trưa & chiều.
            ...(targetAgeGroup === 'nursery' || targetAgeGroup === 'infant'
                ? [{ key: 'morningSnack', cats: ['beverage', 'snack', 'dessert'], required: false }]
                : []),
            { key: 'mainDishes', cats: ['main_course'], required: true },
            { key: 'soupDishes', cats: ['soup'], required: true },
            { key: 'stirFryDishes', cats: ['stir_fry', 'side_dish'], required: false },
            { key: 'desserts', cats: ['dessert'], required: false },
            { key: 'afternoonSnack', cats: ['snack', 'beverage'], required: true }
        ]
        : [
            { key: 'breakfast', cats: ['main_course', 'snack', 'side_dish'], required: true },
            { key: 'mainDishes', cats: ['main_course'], required: true },
            { key: 'soupDishes', cats: ['soup'], required: true },
            { key: 'stirFryDishes', cats: ['stir_fry', 'side_dish'], required: false },
            { key: 'morningSnack', cats: ['beverage', 'snack', 'dessert'], required: true },
            { key: 'desserts', cats: ['dessert'], required: false },
            { key: 'afternoonSnack', cats: ['snack', 'beverage'], required: true }
        ];

    // Chạy tối ưu 16 phương án ngẫu nhiên độc lập, giữ lại phương án có điểm cân bằng Kcal + P:L:G + Đa dạng + Tồn kho cao nhất
    const TRIAL_COUNT = 16;
    let bestCandidateResult = null;

    for (let trial = 0; trial < TRIAL_COUNT; trial += 1) {
        const virtualStock = new Map(inventoryPool.stockByNameGrams);
        const usedIdsGlobal = new Set();
        const usedIdsBySlot = {
            breakfast: new Set(),
            morningSnack: new Set(),
            mainDishes: new Set(),
            stirFryDishes: new Set(),
            soupDishes: new Set(),
            desserts: new Set(),
            afternoonSnack: new Set()
        };
        let lastDayMainProtein = '';
        let stockMatchedMeals = 0;
        let totalSelectedMeals = 0;
        let fallbackOutOfStockMeals = 0;

        const weekPlan = {};
        let totalPenalty = 0;

        const trialDayKeys = [...DAY_KEYS];
        if (randomizeDayOrder) {
            for (let i = trialDayKeys.length - 1; i > 0; i -= 1) {
                const j = Math.floor(rng() * (i + 1));
                const tmp = trialDayKeys[i];
                trialDayKeys[i] = trialDayKeys[j];
                trialDayKeys[j] = tmp;
            }
        }

        for (const dayKey of trialDayKeys) {
            const dayChosen = {
                breakfast: [],
                morningSnack: [],
                mainDishes: [],
                stirFryDishes: [],
                soupDishes: [],
                desserts: [],
                afternoonSnack: []
            };

            for (const slot of slotDefinitions) {
                let pool = ageEligibleDishes.filter((d) => slot.cats.includes(d.category));
                if (slot.key === 'breakfast') {
                    const morningPreferred = pool.filter((d) => !/^cơm /i.test(d.name || ''));
                    if (morningPreferred.length > 0) pool = morningPreferred;
                } else if (slot.key === 'mainDishes') {
                    const isMorningOnlyDish = (d) =>
                        /^(cháo|phở|bún|nui|miến|mì |xôi|bánh cuốn|bánh mì|bánh bao|bánh canh|hủ tiếu)\b/i.test(d.name || '');
                    const lunchPreferred = targetAgeGroup === 'infant'
                        ? pool
                        : pool.filter((d) => /^cơm /i.test(d.name || '') || (!d.isSystemTemplate && !isMorningOnlyDish(d)) || d.calories >= 160);
                    if (lunchPreferred.length > 0) pool = lunchPreferred;
                }

                // Hạn chế tối đa lặp món xuyên suốt cả tuần trên TOÀN BỘ các bữa (không để món phụ sáng Thứ Hai lặp ở xế Thứ Tư)
                const unusedGlobal = pool.filter((d) => !usedIdsGlobal.has(String(d._id)));
                const usedSetForSlot = usedIdsBySlot[slot.key] || null;
                if (unusedGlobal.length > 0) {
                    pool = unusedGlobal;
                } else if (usedSetForSlot) {
                    const unusedInSlot = pool.filter((d) => !usedSetForSlot.has(String(d._id)));
                    if (unusedInSlot.length > 0) pool = unusedInSlot;
                }

                // Kiểm tra tương kỵ tức thì với các món đã chọn trước đó trong cùng ngày
                const compatibleCandidates = [];
                const cautionFallbackCandidates = [];

                for (const candidate of pool) {
                    // Không chọn trùng y hệt 1 món 2 lần trong cùng 1 ngày
                    const alreadyInDay = Object.values(dayChosen).some((arr) =>
                        arr.some((picked) => String(picked._id) === String(candidate._id))
                    );
                    if (alreadyInDay) continue;

                    const testSlots = {
                        ...dayChosen,
                        [slot.key]: [candidate]
                    };
                    const compat = evaluateDayFoodCompatibility(testSlots, targetAgeGroup);
                    if (compat.hardBlocks.length > 0) continue; // Chặn tuyệt đối 100% hard_block!

                    const stockInfo = checkDishStockAvailability(candidate, virtualStock, headcount, inventoryPool.masterById);
                    if (inventoryMode === 'use_inventory' && strictStockOnly && !stockInfo.canCookFromStock) {
                        continue;
                    }

                    let score = scoreDishForRegime(candidate, {
                        slotKey: slot.key,
                        dietaryRegime,
                        season,
                        excludedAllergenSet,
                        nearExpiryNames: inventoryPool.nearExpiryNames,
                        stockInfo,
                        inventoryMode,
                        schoolDishBonus
                    });

                    // Ưu tiên hương vị vùng miền nếu nhà trường chọn cụ thể Bắc / Trung / Nam
                    if (region && region !== 'all_regions') {
                        if (candidate.region === region) score += 26;
                        else if (candidate.region === 'all_regions') score += 8;
                    }

                    // Xoay vòng đạm giữa Thứ Hai -> Thứ Sáu
                    if (slot.key === 'mainDishes' && candidate.primaryProteinGroup && candidate.primaryProteinGroup === lastDayMainProtein) {
                        score -= 22;
                    }

                    // Điều tiết năng lượng bữa phụ chiều để tổng Kcal ngày bám sát chuẩn độ tuổi
                    const currentDayKcal = Object.values(dayChosen)
                        .flat()
                        .reduce((s, d) => s + (Number(d.calories) || 0), 0);
                    if (['desserts', 'afternoonSnack'].includes(slot.key)) {
                        const projectedKcal = currentDayKcal + (Number(candidate.calories) || 0);
                        const kcalDiff = Math.abs(projectedKcal - targetDailyKcal);
                        score -= Math.round(kcalDiff / 14);
                    }

                    const entry = { dish: candidate, score, stockInfo, cautionCount: compat.cautions.length };
                    if (compat.cautions.length === 0) {
                        compatibleCandidates.push(entry);
                    } else {
                        entry.score -= compat.cautions.length * 30;
                        cautionFallbackCandidates.push(entry);
                    }
                }

                let finalPool = compatibleCandidates.length > 0 ? compatibleCandidates : cautionFallbackCandidates;

                // Nếu ở chế độ Theo Tồn Kho, ưu tiên tuyệt đối nhóm món nấu đủ 100% từ kho trước
                if (inventoryMode === 'use_inventory' && finalPool.length > 0) {
                    const inStockOnly = finalPool.filter((c) => c.stockInfo?.canCookFromStock);
                    if (inStockOnly.length > 0) {
                        finalPool = inStockOnly;
                    }
                }

                const chosen = pickWeightedTopCandidate(finalPool, rng, 4);
                if (chosen) {
                    if (usedIdsGlobal.has(String(chosen._id))) {
                        totalPenalty += 90;
                    }
                    usedIdsGlobal.add(String(chosen._id));
                    dayChosen[slot.key] = [chosen];
                    totalSelectedMeals += 1;

                    if (usedSetForSlot) usedSetForSlot.add(String(chosen._id));
                    if (slot.key === 'mainDishes' && chosen.primaryProteinGroup) {
                        lastDayMainProtein = chosen.primaryProteinGroup;
                    }

                    const chosenStock = checkDishStockAvailability(chosen, virtualStock, headcount, inventoryPool.masterById);
                    if (chosenStock.canCookFromStock) {
                        stockMatchedMeals += 1;
                        // Trừ lùi tồn kho ảo cho các ngày tiếp theo trong tuần
                        for (const reqItem of chosenStock.requiredByKey) {
                            const remain = Math.max(0, (virtualStock.get(reqItem.nKey) || 0) - reqItem.neededGrams);
                            virtualStock.set(reqItem.nKey, remain);
                        }
                    } else if (inventoryMode === 'use_inventory') {
                        fallbackOutOfStockMeals += 1;
                        // Trừ phần tồn kho hiện có nếu đáp ứng một phần
                        for (const reqItem of chosenStock.requiredByKey) {
                            if (virtualStock.has(reqItem.nKey)) {
                                const remain = Math.max(0, (virtualStock.get(reqItem.nKey) || 0) - reqItem.neededGrams);
                                virtualStock.set(reqItem.nKey, remain);
                            }
                        }
                    }
                } else if (slot.required) {
                    totalPenalty += 250;
                }
            }

            const dayCompat = evaluateDayFoodCompatibility(dayChosen, targetAgeGroup);
            totalPenalty += dayCompat.hardBlocks.length * 1000 + dayCompat.cautions.length * 45;

            const dayDishesFlat = Object.values(dayChosen).flat();
            const dayKcal = dayDishesFlat.reduce((s, d) => s + (Number(d.calories) || 0), 0);
            totalPenalty += Math.abs(dayKcal - targetDailyKcal) * 0.35;
            if (dayKcal < legalStandard.minCalories) {
                totalPenalty += (legalStandard.minCalories - dayKcal) * 1.4;
            } else if (dayKcal > legalStandard.maxCalories) {
                totalPenalty += (dayKcal - legalStandard.maxCalories) * 1.4;
            }
            const dayP = dayDishesFlat.reduce((s, d) => s + (Number(d.protein) || 0), 0);
            const dayF = dayDishesFlat.reduce((s, d) => s + (Number(d.fat) || 0), 0);
            const dayC = dayDishesFlat.reduce((s, d) => s + (Number(d.carbs) || 0), 0);
            const macroKcal = dayP * 4 + dayF * 9 + dayC * 4;
            if (macroKcal > 0) {
                const pPct = (dayP * 400) / macroKcal;
                const fPct = (dayF * 900) / macroKcal;
                const cPct = (dayC * 400) / macroKcal;
                if (pPct < legalStandard.proteinPctRange[0]) totalPenalty += (legalStandard.proteinPctRange[0] - pPct) * 12;
                if (pPct > legalStandard.proteinPctRange[1]) totalPenalty += (pPct - legalStandard.proteinPctRange[1]) * 12;
                if (fPct < legalStandard.fatPctRange[0]) totalPenalty += (legalStandard.fatPctRange[0] - fPct) * 12;
                if (fPct > legalStandard.fatPctRange[1]) totalPenalty += (fPct - legalStandard.fatPctRange[1]) * 12;
                if (cPct < legalStandard.carbsPctRange[0]) totalPenalty += (legalStandard.carbsPctRange[0] - cPct) * 12;
                if (cPct > legalStandard.carbsPctRange[1]) totalPenalty += (cPct - legalStandard.carbsPctRange[1]) * 12;
            }

            weekPlan[dayKey] = dayChosen;
        }

        if (inventoryMode === 'use_inventory') {
            totalPenalty += fallbackOutOfStockMeals * 40;
        }

        if (!bestCandidateResult || totalPenalty < bestCandidateResult.totalPenalty) {
            bestCandidateResult = {
                weekPlan,
                totalPenalty,
                stockMatchedMeals,
                totalSelectedMeals,
                fallbackOutOfStockMeals
            };
        }
    }

    const chosenWeek = bestCandidateResult?.weekPlan || {};

    // Bước 2: Tính toán Bảng dự trù nguyên liệu tuần & Chênh lệch cần nhập thêm so với Kho hiện tại
    const weeklyIngredientDemand = new Map();

    for (const dayKey of DAY_KEYS) {
        const dayObj = chosenWeek[dayKey] || {};
        const dayDishes = Object.values(dayObj).flat();
        for (const dish of dayDishes) {
            for (const ing of dish.ingredients || []) {
                const nKey = resolveCanonicalStockKey(ing, inventoryPool.masterById);
                if (!nKey) continue;
                const grams = toEquivalentGrams(ing.quantity, ing.unit || 'g', ing.ingredientName) * Math.max(1, headcount);
                const prev = weeklyIngredientDemand.get(nKey) || {
                    ingredientName: ing.ingredientName,
                    ingredientCode: ing.ingredientCode || '',
                    totalNeededGrams: 0,
                    unit: ['ml', 'l', 'lít'].includes(String(ing.unit || '').toLowerCase()) ? 'ml' : 'g'
                };
                prev.totalNeededGrams += grams;
                weeklyIngredientDemand.set(nKey, prev);
            }
        }
    }

    const shoppingShortages = [];
    for (const [nKey, demand] of weeklyIngredientDemand.entries()) {
        const availableGrams = inventoryPool.stockByNameGrams.get(nKey) || 0;
        const shortageGrams = Math.max(0, Math.round(demand.totalNeededGrams - availableGrams));
        if (shortageGrams > 0) {
            const displayUnit = demand.unit === 'ml' ? 'lít' : 'kg';
            shoppingShortages.push({
                ingredientName: demand.ingredientName,
                ingredientCode: demand.ingredientCode,
                neededTotalDisplay: round1(demand.totalNeededGrams / 1000),
                availableInStockDisplay: round1(availableGrams / 1000),
                shortageToBuyDisplay: round1(shortageGrams / 1000),
                displayUnit
            });
        }
    }

    // Bước 3: Tự động gợi ý Món thay thế Khay ăn riêng nếu trường/lớp có trẻ dị ứng
    const usedDishesMap = new Map();
    for (const dayKey of DAY_KEYS) {
        for (const d of Object.values(chosenWeek[dayKey] || {}).flat()) {
            usedDishesMap.set(String(d._id), d);
        }
    }

    const activeSchoolAllergens = Array.isArray(schoolAllergies)
        ? schoolAllergies.map((g) => String(g.allergenCode || g || '').toLowerCase()).filter(Boolean)
        : [];

    const suggestedSubstitutions = [];
    const activeAllergenSet = new Set(activeSchoolAllergens);
    for (const alCode of activeAllergenSet) {
        const conflictingDishes = [...usedDishesMap.values()].filter((d) =>
            extractDishAllergenCodes(d).includes(alCode)
        );
        // [P0-4] Gợi ý món thay thế RIÊNG cho từng món gốc, cùng nhóm món và chặn mọi món chứa chất dị ứng đang xét
        // (kể cả khi món đó có cờ `isAllergyAlternative: true`, ưu tiên món tránh đồng thời mọi dị nguyên của trường).
        conflictingDishes.forEach((sourceDish) => {
            const targetCategory = sourceDish.category;
            const isSafeForCurrent = (d) => !extractDishAllergenCodes(d).includes(alCode);
            const isSafeForAllSchool = (d) =>
                extractDishAllergenCodes(d).every((code) => !activeAllergenSet.has(code));
            const safeAlternative =
                ageEligibleDishes.find((d) => d.isAllergyAlternative && d.category === targetCategory && isSafeForAllSchool(d)) ||
                ageEligibleDishes.find((d) => d.isAllergyAlternative && d.category === targetCategory && isSafeForCurrent(d)) ||
                ageEligibleDishes.find((d) => d.category === targetCategory && isSafeForAllSchool(d)) ||
                ageEligibleDishes.find((d) => d.category === targetCategory && isSafeForCurrent(d));
            suggestedSubstitutions.push({
                allergen: alCode,
                dishId: sourceDish._id,
                dishIds: [sourceDish._id],
                dishName: sourceDish.name,
                replacementDishId: safeAlternative?._id || null,
                replacementDishName: safeAlternative?.name || `Khay chế biến riêng không chứa ${alCode}`
            });
        });
    }

    // Bước 4: Chuẩn hóa cấu trúc ngày trả về tương thích 100% với cả MenuTemplate (SuperAdmin) và Menu (Bếp trường)
    const dishLookup = new Map(activeDishes.map((d) => [String(d._id), d]));
    const compatibilityReport = evaluateWeekMenuCompatibility(chosenWeek, dishLookup, targetAgeGroup);

    const serializedPlanByIds = {};
    const serializedMenuDays = [];
    let weekCalSum = 0;
    let weekProSum = 0;
    let weekFatSum = 0;
    let weekCarbSum = 0;
    let activeDays = 0;

    const toMealItem = (d) => ({
        dishId: d._id,
        dishName: d.name,
        isSystemTemplate: Boolean(d.isSystemTemplate),
        calories: Number(d.calories) || 0,
        protein: Number(d.protein) || 0,
        fat: Number(d.fat) || 0,
        carbs: Number(d.carbs) || 0,
        servingSizeGram: Number(d.servingSizeGram) || 100,
        allergens: d.allergens || []
    });

    const sumMeal = (arr) => {
        const items = arr.map(toMealItem);
        return {
            items,
            calories: Math.round(items.reduce((s, x) => s + x.calories, 0)),
            protein: round1(items.reduce((s, x) => s + x.protein, 0)),
            fat: round1(items.reduce((s, x) => s + x.fat, 0)),
            carbs: round1(items.reduce((s, x) => s + x.carbs, 0))
        };
    };

    for (const dayKey of DAY_KEYS) {
        const dayObj = chosenWeek[dayKey] || {};
        serializedPlanByIds[dayKey] = {
            breakfast: (dayObj.breakfast || []).map((d) => String(d._id)),
            morningSnack: (dayObj.morningSnack || []).map((d) => String(d._id)),
            mainDishes: (dayObj.mainDishes || []).map((d) => String(d._id)),
            stirFryDishes: (dayObj.stirFryDishes || []).map((d) => String(d._id)),
            soupDishes: (dayObj.soupDishes || []).map((d) => String(d._id)),
            desserts: (dayObj.desserts || []).map((d) => String(d._id)),
            afternoonSnack: (dayObj.afternoonSnack || []).map((d) => String(d._id))
        };

        const breakfast = sumMeal(dayObj.breakfast || []);
        const morningSnack = sumMeal(dayObj.morningSnack || []);
        const afternoonSnack = sumMeal(dayObj.afternoonSnack || []);
        const mainDishes = (dayObj.mainDishes || []).map(toMealItem);
        const stirFryDishes = (dayObj.stirFryDishes || []).map(toMealItem);
        const soupDishes = (dayObj.soupDishes || []).map(toMealItem);
        const desserts = (dayObj.desserts || []).map(toMealItem);
        const allLunch = [...mainDishes, ...stirFryDishes, ...soupDishes, ...desserts];
        const lunchCal = Math.round(allLunch.reduce((s, x) => s + x.calories, 0));
        const lunchPro = round1(allLunch.reduce((s, x) => s + x.protein, 0));
        const lunchFat = round1(allLunch.reduce((s, x) => s + x.fat, 0));
        const lunchCarb = round1(allLunch.reduce((s, x) => s + x.carbs, 0));

        const totalCalories = breakfast.calories + morningSnack.calories + lunchCal + afternoonSnack.calories;
        const totalProtein = round1(breakfast.protein + morningSnack.protein + lunchPro + afternoonSnack.protein);
        const totalFat = round1(breakfast.fat + morningSnack.fat + lunchFat + afternoonSnack.fat);
        const totalCarbs = round1(breakfast.carbs + morningSnack.carbs + lunchCarb + afternoonSnack.carbs);

        if (totalCalories > 0) {
            activeDays += 1;
            weekCalSum += totalCalories;
            weekProSum += totalProtein;
            weekFatSum += totalFat;
            weekCarbSum += totalCarbs;
        }

        serializedMenuDays.push({
            dayOfWeek: dayKey,
            breakfast,
            morningSnack,
            lunch: {
                mainDishes,
                stirFryDishes,
                soupDishes,
                desserts,
                calories: lunchCal,
                protein: lunchPro,
                fat: lunchFat,
                carbs: lunchCarb
            },
            afternoonSnack,
            totalCalories,
            totalProtein,
            totalFat,
            totalCarbs
        });
    }

    const avgDivisor = activeDays || 1;
    const averageNutrition = {
        calories: Math.round(weekCalSum / avgDivisor),
        protein: round1(weekProSum / avgDivisor),
        fat: round1(weekFatSum / avgDivisor),
        carbs: round1(weekCarbSum / avgDivisor)
    };

    const totalMeals = bestCandidateResult?.totalSelectedMeals || 0;
    const stockMatched = bestCandidateResult?.stockMatchedMeals || 0;

    return {
        meta: {
            targetAgeGroup: ageProfile.key,
            ageLabel: legalStandard.label || ageProfile.label,
            textureRequirement: ageProfile.textureRequirement,
            mealScheduleMode: normalizedScheduleMode,
            mealScheduleModeLabel: legalStandard.mealScheduleModeLabel,
            legalCitation: legalStandard.legalCitation,
            minCaloriesStandard: legalStandard.minCalories,
            maxCaloriesStandard: legalStandard.maxCalories,
            region: region || 'all_regions',
            dietaryRegime: regimeProfile.key,
            dietaryRegimeLabel: regimeProfile.label,
            dietaryDescription: regimeProfile.description,
            season,
            inventoryMode,
            strictStockOnly: Boolean(strictStockOnly),
            headcount: Math.max(1, Number(headcount) || 30),
            availableInventoryLots: inventoryPool.totalAvailableLots,
            totalSelectedMeals: totalMeals,
            stockMatchedMeals: stockMatched,
            stockCoveragePercent: totalMeals > 0 ? Math.round((stockMatched / totalMeals) * 100) : 0,
            legalBasisCodes: ['VBHN_01_2021_BGDDT', 'TT_51_2020_BGDDT', 'QD_2195_2022_BGDDT', 'BANG_TPTP_VN_2017_BYT', 'QD_1246_2017_BYT'],
            legalCitationSummary: legalStandard.legalCitation,
            referencedLegalDocs: ['VBHN_01_2021_BGDDT', 'TT_51_2020_BGDDT', 'BANG_TPTP_VN_2017_BYT', 'QD_1246_2017_BYT']
                .map((c) => LEGAL_DOCUMENT_BY_CODE[c])
                .filter(Boolean)
        },
        averageNutrition,
        planByIds: serializedPlanByIds,
        days: serializedMenuDays,
        compatibilityReport,
        shoppingShortages: shoppingShortages.slice(0, 30),
        suggestedSubstitutions
    };
};

module.exports = {
    AGE_NUTRITION_PROFILES,
    DIETARY_REGIME_PROFILES,
    createSeededRng,
    enrichDishScientificProfile,
    isDishEligibleForAge,
    evaluateDayFoodCompatibility,
    evaluateWeekMenuCompatibility,
    buildAvailableInventoryPool,
    generateSmartWeeklyMenu
};
