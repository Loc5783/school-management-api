'use strict';

/**
 * Dịch vụ Quản lý Thư viện Dinh dưỡng Chuẩn Toàn Hệ thống (Platform Nutrition Library Service)
 *
 * Nhiệm vụ:
 * 1. Quản lý Bảng Nguyên liệu Dinh dưỡng Chuẩn 100g (`tenantId = null, isSystemStandard = true`)
 *    dựa trên Bảng Thành phần Thực phẩm Việt Nam (Viện Dinh dưỡng Quốc gia).
 * 2. Quản lý Kho Món ăn Chuẩn Hoa Nắng (`tenantId = null, isSystemTemplate = true`) để mọi trường
 *    thành viên dùng chung trực tiếp hoặc "Nhân bản & Tùy chỉnh riêng cho trường".
 * 3. Quản lý Bộ Thực đơn Tuần Mẫu Mặc định (`MenuTemplate`) theo Độ tuổi & Mùa để Bếp trưởng
 *    áp dụng nhanh 1 chạm rồi điều chỉnh linh hoạt.
 * 4. Tự động quy đổi định lượng nguyên liệu (g, kg, ml, l, quả, hộp) sang hàm lượng Kcal, Đạm (P),
 *    Béo (L), Tinh bột (G) trên 1 khẩu phần trẻ và đánh giá tỷ lệ cân đối P:L:G chuẩn Bộ GD&ĐT.
 */

const IngredientMaster = require('../models/zone5_nutrition/IngredientMaster');
const Dish = require('../models/zone5_nutrition/Dish');
const MenuTemplate = require('../models/zone5_nutrition/MenuTemplate');
const Menu = require('../models/zone5_nutrition/Menu');
const { enrichDishScientificProfile } = require('./pediatricNutritionScienceService');

// Định mức khuyến nghị bữa ăn bán trú tại trường theo Thông tư của Bộ GD&ĐT
const PRESCHOOL_NUTRITION_STANDARDS = {
    infant: {
        key: 'infant',
        label: 'Mầm cháo / Nhũ nhi (6 – 18 tháng)',
        minCalories: 500,
        maxCalories: 650,
        proteinPctRange: [13, 18],
        fatPctRange: [35, 45],
        carbsPctRange: [42, 52]
    },
    nursery: {
        key: 'nursery',
        label: 'Nhà trẻ (18 – 36 tháng)',
        minCalories: 600,
        maxCalories: 720,
        proteinPctRange: [13, 20],
        fatPctRange: [30, 40],
        carbsPctRange: [45, 55]
    },
    preschool: {
        key: 'preschool',
        label: 'Mẫu giáo (3 – 6 tuổi)',
        minCalories: 730,
        maxCalories: 950,
        proteinPctRange: [13, 20],
        fatPctRange: [25, 35],
        carbsPctRange: [50, 60]
    },
    all: {
        key: 'all',
        label: 'Toàn trường (Mầm non Bán trú)',
        minCalories: 680,
        maxCalories: 920,
        proteinPctRange: [13, 20],
        fatPctRange: [25, 38],
        carbsPctRange: [48, 60]
    }
};

// 30 Nguyên liệu thực phẩm mầm non chuẩn Việt Nam (thông số trên 100g thực phẩm ăn được)
const DEFAULT_STANDARD_INGREDIENTS = [
    { code: 'NL_GAO_TE', name: 'Gạo tẻ thơm dẻo', category: 'dry_grain', unit: 'g', caloriesPer100g: 344, proteinPer100g: 7.9, fatPer100g: 1.0, carbsPer100g: 75.9, standardPrice: 22, allergens: [] },
    { code: 'NL_YEN_MACH', name: 'Yến mạch cán mịn', category: 'dry_grain', unit: 'g', caloriesPer100g: 379, proteinPer100g: 13.2, fatPer100g: 6.5, carbsPer100g: 67.7, standardPrice: 85, allergens: ['gluten'] },
    { code: 'NL_BUN_PHO', name: 'Bánh phở / Bún tươi sạch', category: 'dry_grain', unit: 'g', caloriesPer100g: 143, proteinPer100g: 3.2, fatPer100g: 0.4, carbsPer100g: 31.8, standardPrice: 25, allergens: [] },
    { code: 'NL_NUI_RAU_CU', name: 'Nui sao rau củ', category: 'dry_grain', unit: 'g', caloriesPer100g: 352, proteinPer100g: 11.5, fatPer100g: 1.5, carbsPer100g: 73.0, standardPrice: 65, allergens: ['gluten'] },
    { code: 'NL_BANH_BAO', name: 'Bột mì / Vỏ bánh mềm', category: 'dry_grain', unit: 'g', caloriesPer100g: 346, proteinPer100g: 10.3, fatPer100g: 1.1, carbsPer100g: 73.6, standardPrice: 35, allergens: ['gluten'] },
    { code: 'NL_HAT_SEN', name: 'Hạt sen tươi Huế', category: 'dry_grain', unit: 'g', caloriesPer100g: 104, proteinPer100g: 4.5, fatPer100g: 0.5, carbsPer100g: 20.4, standardPrice: 140, allergens: [] },
    { code: 'NL_DAU_XANH', name: 'Đậu xanh cà vỏ', category: 'dry_grain', unit: 'g', caloriesPer100g: 328, proteinPer100g: 23.4, fatPer100g: 2.4, carbsPer100g: 53.1, standardPrice: 58, allergens: [] },

    { code: 'NL_THIT_HEO_THAN', name: 'Thịt heo thăn nạc mềm', category: 'meat', unit: 'g', caloriesPer100g: 165, proteinPer100g: 19.5, fatPer100g: 9.5, carbsPer100g: 0, standardPrice: 155, allergens: [] },
    { code: 'NL_THIT_GA_TA', name: 'Ức / Đùi gà ta lọc xương', category: 'meat', unit: 'g', caloriesPer100g: 172, proteinPer100g: 21.4, fatPer100g: 9.2, carbsPer100g: 0, standardPrice: 145, allergens: [] },
    { code: 'NL_THIT_BO_MEM', name: 'Thịt bò thăn mềm', category: 'meat', unit: 'g', caloriesPer100g: 162, proteinPer100g: 21.0, fatPer100g: 8.4, carbsPer100g: 0, standardPrice: 280, allergens: [] },
    { code: 'NL_TRUNG_GA', name: 'Trứng gà ta sạch', category: 'meat', unit: 'piece', caloriesPer100g: 166, proteinPer100g: 14.8, fatPer100g: 11.6, carbsPer100g: 0.5, standardPrice: 3800, allergens: ['egg'] },

    { code: 'NL_CA_HOI', name: 'Cá hồi phi lê giàu DHA', category: 'seafood', unit: 'g', caloriesPer100g: 208, proteinPer100g: 20.4, fatPer100g: 13.4, carbsPer100g: 0, standardPrice: 460, allergens: ['fish'] },
    { code: 'NL_CA_LOC_DONG', name: 'Cá quả / Cá điêu hồng lọc xương', category: 'seafood', unit: 'g', caloriesPer100g: 118, proteinPer100g: 19.2, fatPer100g: 4.2, carbsPer100g: 0, standardPrice: 160, allergens: ['fish'] },
    { code: 'NL_TOM_SU', name: 'Tôm sú tươi bóc nõn', category: 'seafood', unit: 'g', caloriesPer100g: 99, proteinPer100g: 20.1, fatPer100g: 1.4, carbsPer100g: 0.9, standardPrice: 310, allergens: ['crustacean'] },

    { code: 'NL_SUA_TUOI', name: 'Sữa tươi tiệt trùng ít đường', category: 'dairy', unit: 'ml', caloriesPer100g: 68, proteinPer100g: 3.2, fatPer100g: 3.6, carbsPer100g: 5.8, standardPrice: 38, allergens: ['milk'] },
    { code: 'NL_SUA_CHUA', name: 'Sữa chua men sống tự nhiên', category: 'dairy', unit: 'g', caloriesPer100g: 86, proteinPer100g: 3.7, fatPer100g: 3.0, carbsPer100g: 11.2, standardPrice: 65, allergens: ['milk'] },
    { code: 'NL_PHO_MAI', name: 'Phô mai giàu Canxi', category: 'dairy', unit: 'g', caloriesPer100g: 318, proteinPer100g: 18.5, fatPer100g: 25.0, carbsPer100g: 3.5, standardPrice: 290, allergens: ['milk'] },
    { code: 'NL_DAU_PHU_NON', name: 'Đậu phụ non mịn', category: 'other', unit: 'g', caloriesPer100g: 95, proteinPer100g: 10.9, fatPer100g: 5.4, carbsPer100g: 0.7, standardPrice: 35, allergens: ['soy'] },
    { code: 'NL_SUA_HAT_OC_CHO', name: 'Sữa hạt óc chó hạnh nhân', category: 'dairy', unit: 'ml', caloriesPer100g: 72, proteinPer100g: 2.6, fatPer100g: 4.5, carbsPer100g: 5.4, standardPrice: 55, allergens: ['tree_nut'] },

    { code: 'NL_BI_DO', name: 'Bí đỏ hồ lô', category: 'vegetable', unit: 'g', caloriesPer100g: 40, proteinPer100g: 1.2, fatPer100g: 0.3, carbsPer100g: 8.4, standardPrice: 24, allergens: [] },
    { code: 'NL_CA_ROT', name: 'Cà rốt Đà Lạt', category: 'vegetable', unit: 'g', caloriesPer100g: 39, proteinPer100g: 1.5, fatPer100g: 0.2, carbsPer100g: 8.0, standardPrice: 28, allergens: [] },
    { code: 'NL_KHOAI_TAY', name: 'Khoai tây vàng bở', category: 'vegetable', unit: 'g', caloriesPer100g: 93, proteinPer100g: 2.0, fatPer100g: 0.1, carbsPer100g: 21.0, standardPrice: 32, allergens: [] },
    { code: 'NL_BONG_CAI_XANH', name: 'Bông cải xanh (Súp lơ)', category: 'vegetable', unit: 'g', caloriesPer100g: 34, proteinPer100g: 3.0, fatPer100g: 0.4, carbsPer100g: 6.0, standardPrice: 52, allergens: [] },
    { code: 'NL_RAU_NGOT', name: 'Rau ngót / Mồng tơi non', category: 'vegetable', unit: 'g', caloriesPer100g: 35, proteinPer100g: 4.8, fatPer100g: 0.4, carbsPer100g: 3.4, standardPrice: 30, allergens: [] },
    { code: 'NL_BI_DAO_SU_SU', name: 'Bí đao / Su su non', category: 'vegetable', unit: 'g', caloriesPer100g: 22, proteinPer100g: 0.8, fatPer100g: 0.1, carbsPer100g: 4.6, standardPrice: 22, allergens: [] },
    { code: 'NL_BAP_NGOT_DAU_HL', name: 'Bắp ngọt & Đậu Hà Lan', category: 'vegetable', unit: 'g', caloriesPer100g: 86, proteinPer100g: 4.2, fatPer100g: 1.1, carbsPer100g: 15.8, standardPrice: 58, allergens: [] },

    { code: 'NL_CHUOI_CHIN', name: 'Chuối tiêu chín trứng cuốc', category: 'fruit', unit: 'g', caloriesPer100g: 92, proteinPer100g: 1.5, fatPer100g: 0.2, carbsPer100g: 21.8, standardPrice: 28, allergens: [] },
    { code: 'NL_DU_DU_XOAI', name: 'Đu đủ / Xoài chín ngọt', category: 'fruit', unit: 'g', caloriesPer100g: 52, proteinPer100g: 0.8, fatPer100g: 0.2, carbsPer100g: 12.2, standardPrice: 35, allergens: [] },
    { code: 'NL_CAM_LE_TAO', name: 'Cam sành / Lê / Táo ngọt', category: 'fruit', unit: 'g', caloriesPer100g: 49, proteinPer100g: 0.7, fatPer100g: 0.2, carbsPer100g: 11.4, standardPrice: 55, allergens: [] },
    { code: 'NL_DAU_OLIU_TRE_EM', name: 'Dầu ô liu / Dầu gấc trẻ em', category: 'spice', unit: 'ml', caloriesPer100g: 884, proteinPer100g: 0, fatPer100g: 99.8, carbsPer100g: 0, standardPrice: 220, allergens: [] }
];

// 42 Món ăn Chuẩn Hoa Nắng trải đủ 7 khung bữa mầm non, gắn mã nguyên liệu chuẩn để tự tính chính xác P-L-G
const DEFAULT_PLATFORM_DISHES = [
    // --- 1. BỮA SÁNG (breakfast: main_course / side_dish) ---
    {
        code: 'HN_BS_01',
        name: 'Cháo gà ta nấm hương hạt sen',
        category: 'main_course',
        ageGroup: ['all'],
        servingSizeGram: 200,
        nutritionQualityNote: 'Đạm dễ hấp thu từ gà ta kết hợp hạt sen giúp bé ấm bụng và tiêu hóa tốt buổi sáng.',
        recipe: 'Ninh gạo tẻ với hạt sen tươi chín nhừ, xào thơm thịt gà băm nhỏ, thêm dầu gấc trẻ em khi tắt bếp.',
        ingredientRefs: [
            { code: 'NL_GAO_TE', quantity: 26 },
            { code: 'NL_THIT_GA_TA', quantity: 28 },
            { code: 'NL_HAT_SEN', quantity: 18 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 3.5 }
        ]
    },
    {
        code: 'HN_BS_02',
        name: 'Phở bò tươi hầm xương rau củ',
        category: 'main_course',
        ageGroup: ['2-3', '3-4', '4-5', '5-6', 'all'],
        servingSizeGram: 215,
        nutritionQualityNote: 'Bổ sung Sắt và Kẽm tự nhiên từ thịt bò thăn mềm, nước dùng ngọt thanh từ củ quả.',
        recipe: 'Trần bánh phở mềm cắt ngắn vừa miệng bé, chan nước dùng hầm củ cải cà rốt và thịt bò băm/thái mỏng.',
        ingredientRefs: [
            { code: 'NL_BUN_PHO', quantity: 78 },
            { code: 'NL_THIT_BO_MEM', quantity: 30 },
            { code: 'NL_CA_ROT', quantity: 25 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 3 }
        ]
    },
    {
        code: 'HN_BS_03',
        name: 'Cháo cá hồi bí đỏ phô mai',
        category: 'main_course',
        ageGroup: ['all'],
        servingSizeGram: 195,
        nutritionQualityNote: 'Giàu Omega-3 (DHA), Vitamin A và Canxi hỗ trợ phát triển thị lực, trí não và chiều cao.',
        recipe: 'Hấp cá hồi khử tanh bằng gừng nhạt, nấu cháo bí đỏ mịn, khuấy phô mai tan đều trước khi múc ra bát.',
        ingredientRefs: [
            { code: 'NL_GAO_TE', quantity: 24 },
            { code: 'NL_CA_HOI', quantity: 24 },
            { code: 'NL_BI_DO', quantity: 38 },
            { code: 'NL_PHO_MAI', quantity: 8 }
        ]
    },
    {
        code: 'HN_BS_04',
        name: 'Nui sao rau củ hầm thịt heo bằm',
        category: 'main_course',
        ageGroup: ['2-3', '3-4', '4-5', '5-6', 'all'],
        servingSizeGram: 215,
        nutritionQualityNote: 'Nui rau củ nhiều màu kích thích vị giác, cung cấp tinh bột phức và đạm nạc cân đối.',
        recipe: 'Luộc nui sao mềm vừa tới, nấu súp thịt heo thăn bằm cùng cà rốt và bắp ngọt.',
        ingredientRefs: [
            { code: 'NL_NUI_RAU_CU', quantity: 30 },
            { code: 'NL_THIT_HEO_THAN', quantity: 30 },
            { code: 'NL_CA_ROT', quantity: 25 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 3.5 }
        ]
    },
    {
        code: 'HN_BS_05',
        name: 'Cháo yến mạch thịt bò bằm rau ngót',
        category: 'main_course',
        ageGroup: ['all'],
        servingSizeGram: 195,
        nutritionQualityNote: 'Giàu chất xơ hòa tan Beta-glucan từ yến mạch và chất sắt từ thịt bò + rau ngót.',
        recipe: 'Nấu yến mạch cán mịn với nước dùng rau củ, cho thịt bò băm nhuyễn và rau ngót xay mịn vào đảo chín.',
        ingredientRefs: [
            { code: 'NL_YEN_MACH', quantity: 26 },
            { code: 'NL_THIT_BO_MEM', quantity: 26 },
            { code: 'NL_RAU_NGOT', quantity: 25 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 3.5 }
        ]
    },
    {
        code: 'HN_BS_06',
        name: 'Súp gà ngô non nấm hương trứng gà',
        category: 'main_course',
        ageGroup: ['all'],
        servingSizeGram: 190,
        nutritionQualityNote: 'Mềm ấm dễ nuốt cho cả khối Nhà trẻ và Mẫu giáo, giàu đạm sinh học giá trị cao.',
        recipe: 'Xé sợi mịn ức gà ta, nấu cùng bắp ngọt hạt mềm, tạo vân trứng gà mỏng và thêm dầu mè trẻ em.',
        ingredientRefs: [
            { code: 'NL_THIT_GA_TA', quantity: 28 },
            { code: 'NL_BAP_NGOT_DAU_HL', quantity: 40 },
            { code: 'NL_TRUNG_GA', quantity: 0.4 },
            { code: 'NL_GAO_TE', quantity: 14 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 3 }
        ]
    },
    {
        code: 'HN_BS_07',
        name: 'Cháo tôm sú tươi mồng tơi mịn',
        category: 'main_course',
        ageGroup: ['all'],
        servingSizeGram: 195,
        nutritionQualityNote: 'Cung cấp Canxi tự nhiên từ tôm sú và chất nhầy mát ruột từ rau mồng tơi non.',
        recipe: 'Tôm sú bóc nõn băm nhỏ xào chín tới, nấu cháo gạo tẻ mềm rồi cho mồng tơi thái chỉ vào sôi đều.',
        ingredientRefs: [
            { code: 'NL_GAO_TE', quantity: 26 },
            { code: 'NL_TOM_SU', quantity: 30 },
            { code: 'NL_RAU_NGOT', quantity: 28 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 3.5 }
        ]
    },

    // --- 2. PHỤ SÁNG & BỮA XẾ (snack / beverage) ---
    {
        code: 'HN_PS_01',
        name: 'Sữa tươi tiệt trùng ít đường (150ml)',
        category: 'beverage',
        ageGroup: ['all'],
        servingSizeGram: 150,
        nutritionQualityNote: 'Bổ sung Canxi, Vitamin D3 và chất béo sữa chuẩn hóa cho khung xương của trẻ.',
        recipe: 'Phục vụ sữa tươi tiệt trùng ở nhiệt độ phòng (hoặc ủ ấm nhẹ 38°C vào mùa đông).',
        ingredientRefs: [{ code: 'NL_SUA_TUOI', quantity: 150 }]
    },
    {
        code: 'HN_PS_02',
        name: 'Sữa hạt óc chó hạnh nhân đậu đỏ',
        category: 'beverage',
        ageGroup: ['2-3', '3-4', '4-5', '5-6', 'all'],
        servingSizeGram: 140,
        nutritionQualityNote: 'Chất béo thực vật không bão hòa tốt cho não bộ, phù hợp cả trẻ bất dung nạp Lactose.',
        recipe: 'Nấu chín sữa hạt óc chó hạnh nhân mịn, vị ngọt dịu tự nhiên.',
        ingredientRefs: [{ code: 'NL_SUA_HAT_OC_CHO', quantity: 140 }]
    },
    {
        code: 'HN_PS_03',
        name: 'Nước cam sành tươi pha ấm',
        category: 'beverage',
        ageGroup: ['all'],
        servingSizeGram: 140,
        nutritionQualityNote: 'Giàu Vitamin C tự nhiên giúp tăng đề kháng hô hấp và hỗ trợ hấp thu Sắt buổi trưa.',
        recipe: 'Vắt cam sành tươi, lọc hạt kỹ, pha thêm chút nước ấm cho vừa vị trẻ mầm non.',
        ingredientRefs: [{ code: 'NL_CAM_LE_TAO', quantity: 140 }]
    },
    {
        code: 'HN_PS_04',
        name: 'Bánh bao sữa nhân thịt heo trứng cút',
        category: 'snack',
        ageGroup: ['2-3', '3-4', '4-5', '5-6', 'all'],
        servingSizeGram: 95,
        nutritionQualityNote: 'Cung cấp năng lượng bền bỉ cho buổi chiều vận động ngoài trời của bé.',
        recipe: 'Hấp nóng bánh bao bột mềm nhân thịt heo nạc băm và trứng.',
        ingredientRefs: [
            { code: 'NL_BANH_BAO', quantity: 40 },
            { code: 'NL_THIT_HEO_THAN', quantity: 25 },
            { code: 'NL_SUA_TUOI', quantity: 30 }
        ]
    },
    {
        code: 'HN_PS_05',
        name: 'Chè đậu xanh hạt sen đường phèn nhạt',
        category: 'snack',
        ageGroup: ['all'],
        servingSizeGram: 160,
        nutritionQualityNote: 'Thanh nhiệt, giàu đạm thực vật, Magie và chất xơ hòa tan giúp bé mát trong.',
        recipe: 'Ninh mềm đậu xanh cà vỏ và hạt sen Huế, nêm nhạt vừa ăn, không chứa dị nguyên phổ biến.',
        ingredientRefs: [
            { code: 'NL_DAU_XANH', quantity: 28 },
            { code: 'NL_HAT_SEN', quantity: 25 }
        ]
    },
    {
        code: 'HN_PS_06',
        name: 'Bánh flan trứng sữa tươi hấp mềm',
        category: 'snack',
        ageGroup: ['all'],
        servingSizeGram: 100,
        nutritionQualityNote: 'Mềm mịn tan trong miệng, giàu Canxi và Choline từ lòng đỏ trứng gà.',
        recipe: 'Khuấy đều trứng gà ta và sữa tươi, lọc mịn qua rây rồi hấp cách thủy lửa nhỏ.',
        ingredientRefs: [
            { code: 'NL_TRUNG_GA', quantity: 0.6 },
            { code: 'NL_SUA_TUOI', quantity: 80 }
        ]
    },
    {
        code: 'HN_PS_07',
        name: 'Súp bí đỏ kem sữa tươi ấm',
        category: 'snack',
        ageGroup: ['all'],
        servingSizeGram: 160,
        nutritionQualityNote: 'Giàu Beta-Carotene tốt cho mắt và niêm mạc hô hấp, kết cấu sánh mịn cho cả trẻ nhỏ.',
        recipe: 'Hấp chín bí đỏ xay nhuyễn cùng sữa tươi ấm và vài giọt dầu ô liu.',
        ingredientRefs: [
            { code: 'NL_BI_DO', quantity: 90 },
            { code: 'NL_SUA_TUOI', quantity: 65 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 3 }
        ]
    },
    {
        code: 'HN_PS_08',
        name: 'Cháo sườn non đậu Hà Lan xế chiều',
        category: 'snack',
        ageGroup: ['all'],
        servingSizeGram: 180,
        nutritionQualityNote: 'Bữa xế ấm bụng giúp bé không bị đói trước giờ bố mẹ đón (16:30 – 17:30).',
        recipe: 'Hầm thịt heo mềm cùng gạo tẻ và đậu Hà Lan nghiền mịn.',
        ingredientRefs: [
            { code: 'NL_GAO_TE', quantity: 28 },
            { code: 'NL_THIT_HEO_THAN', quantity: 28 },
            { code: 'NL_BAP_NGOT_DAU_HL', quantity: 25 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 3 }
        ]
    },

    // --- 3. BỮA TRƯA: MÓN MẶN CHÍNH + CƠM MỀM (main_course) ---
    {
        code: 'HN_TM_01',
        name: 'Cơm mềm & Thịt heo viên hầm củ quả',
        category: 'main_course',
        ageGroup: ['all'],
        servingSizeGram: 215,
        nutritionQualityNote: 'Món chính cân bằng trọn vẹn Tinh bột (Gạo tẻ) – Đạm (Heo thăn) – Vitamin từ cà rốt khoai tây.',
        recipe: 'Nấu cơm dẻo mềm theo độ tuổi; thịt heo nạc quết dẻo vo viên nhỏ hầm mềm với khoai tây và cà rốt.',
        ingredientRefs: [
            { code: 'NL_GAO_TE', quantity: 45 },
            { code: 'NL_THIT_HEO_THAN', quantity: 42 },
            { code: 'NL_KHOAI_TAY', quantity: 28 },
            { code: 'NL_CA_ROT', quantity: 22 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 4 }
        ]
    },
    {
        code: 'HN_TM_02',
        name: 'Cơm mềm & Ức gà áp chảo sốt cam mật ong',
        category: 'main_course',
        ageGroup: ['1-2', '2-3', '3-4', '4-5', '5-6'],
        servingSizeGram: 205,
        nutritionQualityNote: 'Giàu đạm nạc giúp phát triển cơ bắp, sốt cam tươi thơm dịu giúp bé ăn ngon miệng.',
        recipe: 'Cơm trắng nấu mềm; ức gà thái hạt lựu mềm áp chảo dầu ô liu sốt cam tươi.',
        ingredientRefs: [
            { code: 'NL_GAO_TE', quantity: 45 },
            { code: 'NL_THIT_GA_TA', quantity: 45 },
            { code: 'NL_CAM_LE_TAO', quantity: 22 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 4 }
        ]
    },
    {
        code: 'HN_TM_03',
        name: 'Cơm mềm & Cá hồi sốt bơ chanh vàng',
        category: 'main_course',
        ageGroup: ['all'],
        servingSizeGram: 200,
        nutritionQualityNote: 'Nguồn DHA, EPA và chất béo tốt tối ưu cho phát triển trí não trẻ lứa tuổi vàng 1–6 tuổi.',
        recipe: 'Phi lê cá hồi kiểm tra sạch xương 100%, áp chảo chín mềm rưới sốt chanh cam dịu nhẹ ăn kèm cơm dẻo.',
        ingredientRefs: [
            { code: 'NL_GAO_TE', quantity: 44 },
            { code: 'NL_CA_HOI', quantity: 42 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 3.5 }
        ]
    },
    {
        code: 'HN_TM_04',
        name: 'Cơm mềm & Thịt bò hầm khoai tây cà rốt',
        category: 'main_course',
        ageGroup: ['all'],
        servingSizeGram: 215,
        nutritionQualityNote: 'Giàu Sắt heme chống thiếu máu dinh dưỡng, thịt bò hầm mềm tơi dễ nhai cho trẻ.',
        recipe: 'Thịt bò thăn thái nhỏ hầm mềm cùng khoai tây vàng và cà rốt, chan nước sốt sánh lên cơm mềm.',
        ingredientRefs: [
            { code: 'NL_GAO_TE', quantity: 44 },
            { code: 'NL_THIT_BO_MEM', quantity: 42 },
            { code: 'NL_KHOAI_TAY', quantity: 32 },
            { code: 'NL_CA_ROT', quantity: 22 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 4 }
        ]
    },
    {
        code: 'HN_TM_05',
        name: 'Cơm mềm & Trứng cuộn thịt bằm hấp vân mây',
        category: 'main_course',
        ageGroup: ['all'],
        servingSizeGram: 200,
        nutritionQualityNote: 'Kết hợp đạm trứng và đạm thịt heo hài hòa axit amin thiết yếu, rất mềm cho trẻ nhỏ.',
        recipe: 'Thịt heo băm trộn mộc nhĩ cà rốt cuộn trứng gà hấp chín mềm, cắt khoanh tròn ăn kèm cơm dẻo.',
        ingredientRefs: [
            { code: 'NL_GAO_TE', quantity: 44 },
            { code: 'NL_TRUNG_GA', quantity: 0.6 },
            { code: 'NL_THIT_HEO_THAN', quantity: 30 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 3.5 }
        ]
    },
    {
        code: 'HN_TM_06',
        name: 'Cơm mềm & Tôm sú rim thịt heo nạc mềm',
        category: 'main_course',
        ageGroup: ['2-3', '3-4', '4-5', '5-6', 'all'],
        servingSizeGram: 200,
        nutritionQualityNote: 'Giàu Canxi, Phốt pho và Đạm kép từ tôm sú tươi & thịt thăn nạc.',
        recipe: 'Tôm sú bóc vỏ rút chỉ băm/cắt hạt lựu rim mềm cùng thịt thăn heo và dầu gấc đỏ đẹp mắt.',
        ingredientRefs: [
            { code: 'NL_GAO_TE', quantity: 45 },
            { code: 'NL_TOM_SU', quantity: 30 },
            { code: 'NL_THIT_HEO_THAN', quantity: 25 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 4 }
        ]
    },
    {
        code: 'HN_TM_07',
        name: 'Cơm mềm & Cá quả phi lê om đậu phụ non',
        category: 'main_course',
        ageGroup: ['all'],
        servingSizeGram: 205,
        nutritionQualityNote: 'Đạm cá đồng lành tính kết hợp đậu phụ non mềm mịn, ít béo xấu và rất dễ tiêu hóa.',
        recipe: 'Cá quả lọc sạch xương hoàn toàn, om mềm cùng đậu phụ non và cà chua bỏ vỏ bỏ hạt.',
        ingredientRefs: [
            { code: 'NL_GAO_TE', quantity: 44 },
            { code: 'NL_CA_LOC_DONG', quantity: 38 },
            { code: 'NL_DAU_PHU_NON', quantity: 35 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 4 }
        ]
    },
    {
        code: 'HN_TM_08',
        name: 'Cơm nát hầm gà ta & hạt sen (Khối Nhà trẻ)',
        category: 'main_course',
        ageGroup: ['6-12m', '1-2', '2-3', 'all'],
        servingSizeGram: 175,
        nutritionQualityNote: 'Thiết kế riêng kết cấu mềm ẩm cho trẻ 18–36 tháng tập nhai chuyển tiếp từ cháo sang cơm.',
        recipe: 'Nấu cơm nát tỷ lệ nước 1:2.2, trộn thịt gà ta băm mềm hầm hạt sen và dầu ô liu trẻ em.',
        ingredientRefs: [
            { code: 'NL_GAO_TE', quantity: 22 },
            { code: 'NL_THIT_GA_TA', quantity: 24 },
            { code: 'NL_HAT_SEN', quantity: 8 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 3 }
        ]
    },

    // --- 4. BỮA TRƯA: RAU CỦ XÀO / HẤP MỀM (stir_fry / side_dish) ---
    {
        code: 'HN_RX_01',
        name: 'Bông cải xanh & Cà rốt xào dầu ô liu',
        category: 'stir_fry',
        ageGroup: ['all'],
        servingSizeGram: 85,
        nutritionQualityNote: 'Giàu chất xơ, Vitamin K, Folate và chất chống oxy hóa giúp ngừa táo bón ở trẻ.',
        recipe: 'Chần nhanh bông cải xanh và cà rốt thái mỏng cho mềm ngọt, đảo nhanh với dầu ô liu.',
        ingredientRefs: [
            { code: 'NL_BONG_CAI_XANH', quantity: 50 },
            { code: 'NL_CA_ROT', quantity: 30 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 3 }
        ]
    },
    {
        code: 'HN_RX_02',
        name: 'Đậu Hà Lan xào bắp ngọt mềm',
        category: 'stir_fry',
        ageGroup: ['2-3', '3-4', '4-5', '5-6', 'all'],
        servingSizeGram: 80,
        nutritionQualityNote: 'Vị ngọt tự nhiên trẻ rất thích, giàu Vitamin nhóm B và chất xơ thực vật.',
        recipe: 'Hấp chín mềm hạt bắp ngọt và đậu Hà Lan non rồi xào nhanh với dầu thực vật trẻ em.',
        ingredientRefs: [
            { code: 'NL_BAP_NGOT_DAU_HL', quantity: 75 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 3 }
        ]
    },
    {
        code: 'HN_RX_03',
        name: 'Su su non & Cà rốt xào thịt nạc băm',
        category: 'stir_fry',
        ageGroup: ['all'],
        servingSizeGram: 90,
        nutritionQualityNote: 'Mềm ngọt tự nhiên, giúp trẻ làm quen ăn rau củ dễ dàng.',
        recipe: 'Su su và cà rốt bào sợi ngắn hoặc thái mỏng hầm mềm cùng chút thịt heo băm.',
        ingredientRefs: [
            { code: 'NL_BI_DAO_SU_SU', quantity: 55 },
            { code: 'NL_CA_ROT', quantity: 20 },
            { code: 'NL_THIT_HEO_THAN', quantity: 12 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 2 }
        ]
    },
    {
        code: 'HN_RX_04',
        name: 'Đậu phụ non sốt cà rốt bí đỏ mịn',
        category: 'stir_fry',
        ageGroup: ['all'],
        servingSizeGram: 90,
        nutritionQualityNote: 'Mềm tan cho trẻ nhỏ, bổ sung Isoflavone tự nhiên và tiền chất Vitamin A.',
        recipe: 'Đậu phụ non cắt vuông nhỏ om nhẹ trong sốt bí đỏ cà rốt nghiền mịn.',
        ingredientRefs: [
            { code: 'NL_DAU_PHU_NON', quantity: 50 },
            { code: 'NL_BI_DO', quantity: 35 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 2 }
        ]
    },
    {
        code: 'HN_RX_05',
        name: 'Khoai tây nghiền sữa tươi phô mai',
        category: 'side_dish',
        ageGroup: ['all'],
        servingSizeGram: 85,
        nutritionQualityNote: 'Tăng cường năng lượng và chất béo tốt cho các bé nhẹ cân hoặc cần phục hồi thể lực.',
        recipe: 'Hấp chín khoai tây vàng, tán mịn với sữa tươi ấm và phô mai.',
        ingredientRefs: [
            { code: 'NL_KHOAI_TAY', quantity: 55 },
            { code: 'NL_SUA_TUOI', quantity: 25 },
            { code: 'NL_PHO_MAI', quantity: 6 }
        ]
    },

    // --- 5. BỮA TRƯA: MÓN CANH / SÚP (soup) ---
    {
        code: 'HN_CA_01',
        name: 'Canh rau ngót nấu thịt heo bằm',
        category: 'soup',
        ageGroup: ['all'],
        servingSizeGram: 120,
        nutritionQualityNote: 'Thanh mát giải nhiệt, giàu Vitamin C, Canxi thực vật và chất xơ mịn.',
        recipe: 'Rau ngót tuốt lá non vò mềm hoặc thái nhỏ nấu cùng thịt thăn heo bằm ngọt nước.',
        ingredientRefs: [
            { code: 'NL_RAU_NGOT', quantity: 45 },
            { code: 'NL_THIT_HEO_THAN', quantity: 18 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 2 }
        ]
    },
    {
        code: 'HN_CA_02',
        name: 'Canh bí đao nấu tôm sú bóc nõn',
        category: 'soup',
        ageGroup: ['all'],
        servingSizeGram: 120,
        nutritionQualityNote: 'Bù nước và khoáng chất ngày nắng, vị ngọt thanh tự nhiên từ tôm tươi.',
        recipe: 'Tôm sú băm nhỏ xào sơ, nấu cùng bí đao xanh thái hạt lựu mềm.',
        ingredientRefs: [
            { code: 'NL_BI_DAO_SU_SU', quantity: 60 },
            { code: 'NL_TOM_SU', quantity: 20 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 2 }
        ]
    },
    {
        code: 'HN_CA_03',
        name: 'Canh bí đỏ hầm xương & thịt gà băm',
        category: 'soup',
        ageGroup: ['all'],
        servingSizeGram: 125,
        nutritionQualityNote: 'Ngọt bùi giàu năng lượng và Vitamin A giúp sáng mắt, ấm bụng ngày mưa lạnh.',
        recipe: 'Hầm bí đỏ hồ lô mềm tơi cùng thịt gà ta băm nhỏ.',
        ingredientRefs: [
            { code: 'NL_BI_DO', quantity: 65 },
            { code: 'NL_THIT_GA_TA', quantity: 18 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 2 }
        ]
    },
    {
        code: 'HN_CA_04',
        name: 'Canh mồng tơi nấu thịt bò bằm mềm',
        category: 'soup',
        ageGroup: ['all'],
        servingSizeGram: 120,
        nutritionQualityNote: 'Hỗ trợ nhu động ruột khỏe mạnh, phòng ngừa táo bón hiệu quả cho trẻ mầm non.',
        recipe: 'Mồng tơi thái nhỏ nấu vừa chín tới với thịt bò thăn băm nhuyễn.',
        ingredientRefs: [
            { code: 'NL_RAU_NGOT', quantity: 45 },
            { code: 'NL_THIT_BO_MEM', quantity: 18 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 2 }
        ]
    },
    {
        code: 'HN_CA_05',
        name: 'Canh đậu phụ non rong biển thịt bằm',
        category: 'soup',
        ageGroup: ['all'],
        servingSizeGram: 120,
        nutritionQualityNote: 'Bổ sung I-ốt, khoáng vi lượng và đạm đậu nành thanh nhẹ.',
        recipe: 'Nấu nước dùng thịt nạc băm, thả đậu phụ non cắt hạt lựu nhỏ sôi nhẹ.',
        ingredientRefs: [
            { code: 'NL_DAU_PHU_NON', quantity: 45 },
            { code: 'NL_THIT_HEO_THAN', quantity: 15 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 2 }
        ]
    },
    {
        code: 'HN_CA_06',
        name: 'Canh khoai tây cà rốt hầm sườn nạc',
        category: 'soup',
        ageGroup: ['all'],
        servingSizeGram: 130,
        nutritionQualityNote: 'Giàu tinh bột dễ tiêu và khoáng chất, dùng được làm món thay thế an toàn không hải sản.',
        recipe: 'Khoai tây và cà rốt cắt hạt lựu hầm mềm ngọt với thịt heo thăn.',
        ingredientRefs: [
            { code: 'NL_KHOAI_TAY', quantity: 45 },
            { code: 'NL_CA_ROT', quantity: 30 },
            { code: 'NL_THIT_HEO_THAN', quantity: 18 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 2 }
        ]
    },

    // --- 6. TRÁNG MIỆNG & HOA QUẢ TƯƠI (dessert) ---
    {
        code: 'HN_TR_01',
        name: 'Chuối tiêu chín ngọt',
        category: 'dessert',
        ageGroup: ['all'],
        servingSizeGram: 75,
        nutritionQualityNote: 'Giàu Kali, Vitamin B6 và Prebiotic hỗ trợ lợi khuẩn đường ruột của bé.',
        recipe: 'Chọn chuối chín đều tự nhiên, bóc vỏ cắt khoanh tròn vừa miệng đối với lớp Nhà trẻ.',
        ingredientRefs: [{ code: 'NL_CHUOI_CHIN', quantity: 75 }]
    },
    {
        code: 'HN_TR_02',
        name: 'Đu đủ chín đỏ cắt hạt lựu',
        category: 'dessert',
        ageGroup: ['all'],
        servingSizeGram: 90,
        nutritionQualityNote: 'Chứa enzyme Papain tự nhiên hỗ trợ tiêu hóa đạm bữa trưa và giàu Vitamin A, C.',
        recipe: 'Gọt vỏ sạch, bỏ hạt, cắt miếng vuông mềm vừa muỗng xúc của trẻ.',
        ingredientRefs: [{ code: 'NL_DU_DU_XOAI', quantity: 90 }]
    },
    {
        code: 'HN_TR_03',
        name: 'Sữa chua men sống tự nhiên (1 hộp)',
        category: 'dessert',
        ageGroup: ['all'],
        servingSizeGram: 100,
        nutritionQualityNote: 'Cung cấp hàng tỷ lợi khuẩn Probiotics tăng cường miễn dịch tiêu hóa.',
        recipe: 'Để hết lạnh sâu khoảng 10 phút trước khi cho trẻ dùng sau bữa trưa 20 phút.',
        ingredientRefs: [{ code: 'NL_SUA_CHUA', quantity: 100 }]
    },
    {
        code: 'HN_TR_04',
        name: 'Lê ngọt gọt vỏ / Táo hấp quế dịu nhẹ',
        category: 'dessert',
        ageGroup: ['all'],
        servingSizeGram: 85,
        nutritionQualityNote: 'Thanh giọng, dịu cổ họng khi giao mùa, giàu chất xơ Pectin.',
        recipe: 'Gọt vỏ bỏ lõi, cắt lát mỏng (hoặc hấp chín mềm cho khối Nhà trẻ và mùa đông).',
        ingredientRefs: [{ code: 'NL_CAM_LE_TAO', quantity: 85 }]
    },

    // --- 7. BỮA XẾ CHIỀU BỔ SUNG ĐỦ ĐA DẠNG 5 NGÀY ---
    {
        code: 'HN_BX_01',
        name: 'Sữa tươi ấm & Chuối chín (Combo Xế)',
        category: 'snack',
        ageGroup: ['all'],
        servingSizeGram: 210,
        nutritionQualityNote: 'Bù đắp chuẩn 15–20% năng lượng buổi chiều với tỷ lệ Canxi – Kali – Tinh bột cân đối.',
        recipe: '150ml sữa tươi tiệt trùng ít đường dùng kèm nửa quả chuối tiêu chín.',
        ingredientRefs: [
            { code: 'NL_SUA_TUOI', quantity: 150 },
            { code: 'NL_CHUOI_CHIN', quantity: 60 }
        ]
    },
    {
        code: 'HN_BX_02',
        name: 'Bún thang gà xé mềm buổi xế',
        category: 'snack',
        ageGroup: ['2-3', '3-4', '4-5', '5-6', 'all'],
        servingSizeGram: 185,
        nutritionQualityNote: 'Bữa xế mặn nhẹ giàu đạm giúp trẻ no lâu, cân bằng với các ngày ăn xế ngọt.',
        recipe: 'Bún tươi trần nước sôi, chan nước dùng gà trong ngọt cùng gà xé nhỏ và trứng tráng thái chỉ.',
        ingredientRefs: [
            { code: 'NL_BUN_PHO', quantity: 75 },
            { code: 'NL_THIT_GA_TA', quantity: 28 },
            { code: 'NL_TRUNG_GA', quantity: 0.3 },
            { code: 'NL_DAU_OLIU_TRE_EM', quantity: 2 }
        ]
    },
    {
        code: 'HN_BX_03',
        name: 'Sữa chua trái cây tươi dầm mềm',
        category: 'snack',
        ageGroup: ['all'],
        servingSizeGram: 150,
        nutritionQualityNote: 'Kết hợp men vi sinh sữa chua cùng Vitamin tươi từ đu đủ & chuối chín.',
        recipe: 'Trộn sữa chua men sống cùng đu đủ chín và chuối cắt hạt lựu nhỏ.',
        ingredientRefs: [
            { code: 'NL_SUA_CHUA', quantity: 90 },
            { code: 'NL_DU_DU_XOAI', quantity: 40 },
            { code: 'NL_CHUOI_CHIN', quantity: 25 }
        ]
    },
    {
        code: 'HN_BX_04',
        name: 'Cháo yến mạch sữa tươi bí đỏ',
        category: 'snack',
        ageGroup: ['all'],
        servingSizeGram: 185,
        nutritionQualityNote: 'Món xế chiều giàu năng lượng, chất béo sữa và chất xơ mềm cho trẻ nhỏ.',
        recipe: 'Nấu chín yến mạch với bí đỏ nghiền mịn, khuấy thêm sữa tươi tiệt trùng khi vừa ấm.',
        ingredientRefs: [
            { code: 'NL_YEN_MACH', quantity: 28 },
            { code: 'NL_BI_DO', quantity: 45 },
            { code: 'NL_SUA_TUOI', quantity: 90 }
        ]
    }
];

// 4 Bộ Thực đơn Tuần Mẫu Mặc định (Thứ Hai -> Thứ Sáu) tham chiếu qua mã món ăn chuẩn `HN_*`
const DEFAULT_MENU_TEMPLATES = [
    {
        code: 'TPL_MG_XUAN_HE',
        name: 'Thực đơn Mẫu giáo Chuẩn Mùa Xuân – Hè (Thanh mát & Đủ chất)',
        targetAgeGroup: 'preschool',
        season: 'spring_summer',
        isDefault: true,
        description: 'Thiết kế cân đối cho trẻ 3–6 tuổi vào mùa nắng: ưu tiên các món canh giải nhiệt (rau ngót, bí đao, mồng tơi), trái cây giàu Vitamin C và xoay vòng đủ Đạm Thịt – Cá hồi – Tôm – Trứng – Gia cầm không trùng lặp cả tuần.',
        nutritionGoalNote: 'Đạt ~780–860 Kcal/ngày · Tỷ lệ chuẩn P:L:G của Bộ GD&ĐT (Đạm 15–18%, Béo 26–32%, Tinh bột 52–58%).',
        plan: {
            monday: {
                breakfast: ['HN_BS_01'],
                morningSnack: ['HN_PS_01'],
                mainDishes: ['HN_TM_01'],
                stirFryDishes: ['HN_RX_01'],
                soupDishes: ['HN_CA_01'],
                desserts: ['HN_TR_01'],
                afternoonSnack: ['HN_PS_05']
            },
            tuesday: {
                breakfast: ['HN_BS_02'],
                morningSnack: ['HN_PS_03'],
                mainDishes: ['HN_TM_03'],
                stirFryDishes: ['HN_RX_02'],
                soupDishes: ['HN_CA_05'],
                desserts: ['HN_TR_02'],
                afternoonSnack: ['HN_PS_04']
            },
            wednesday: {
                breakfast: ['HN_BS_04'],
                morningSnack: ['HN_PS_02'],
                mainDishes: ['HN_TM_02'],
                stirFryDishes: ['HN_RX_03'],
                soupDishes: ['HN_CA_02'],
                desserts: ['HN_TR_03'],
                afternoonSnack: ['HN_PS_08']
            },
            thursday: {
                breakfast: ['HN_BS_07'],
                morningSnack: ['HN_PS_01'],
                mainDishes: ['HN_TM_04'],
                stirFryDishes: ['HN_RX_04'],
                soupDishes: ['HN_CA_04'],
                desserts: ['HN_TR_04'],
                afternoonSnack: ['HN_PS_06']
            },
            friday: {
                breakfast: ['HN_BS_06'],
                morningSnack: ['HN_PS_03'],
                mainDishes: ['HN_TM_05'],
                stirFryDishes: ['HN_RX_01'],
                soupDishes: ['HN_CA_03'],
                desserts: ['HN_TR_01'],
                afternoonSnack: ['HN_BX_03']
            }
        }
    },
    {
        code: 'TPL_MG_THU_DONG',
        name: 'Thực đơn Mẫu giáo Tăng Đề Kháng Mùa Thu – Đông (Ấm bụng)',
        targetAgeGroup: 'preschool',
        season: 'autumn_winter',
        isDefault: true,
        description: 'Tăng cường nhóm món hầm ấm nóng, súp ngô gà, bò hầm củ quả, cá hồi và nước cam ấm giúp trẻ giữ nhiệt tốt và tăng sức đề kháng đường hô hấp khi giao mùa.',
        nutritionGoalNote: 'Đạt ~800–890 Kcal/ngày · Giàu Kẽm, Sắt, Vitamin A & C, tỷ lệ béo lành mạnh giữ ấm cơ thể.',
        plan: {
            monday: {
                breakfast: ['HN_BS_02'],
                morningSnack: ['HN_PS_01'],
                mainDishes: ['HN_TM_04'],
                stirFryDishes: ['HN_RX_01'],
                soupDishes: ['HN_CA_03'],
                desserts: ['HN_TR_01'],
                afternoonSnack: ['HN_PS_04']
            },
            tuesday: {
                breakfast: ['HN_BS_03'],
                morningSnack: ['HN_PS_03'],
                mainDishes: ['HN_TM_02'],
                stirFryDishes: ['HN_RX_03'],
                soupDishes: ['HN_CA_06'],
                desserts: ['HN_TR_04'],
                afternoonSnack: ['HN_PS_07']
            },
            wednesday: {
                breakfast: ['HN_BS_06'],
                morningSnack: ['HN_PS_02'],
                mainDishes: ['HN_TM_01'],
                stirFryDishes: ['HN_RX_02'],
                soupDishes: ['HN_CA_01'],
                desserts: ['HN_TR_02'],
                afternoonSnack: ['HN_BX_02']
            },
            thursday: {
                breakfast: ['HN_BS_05'],
                morningSnack: ['HN_PS_01'],
                mainDishes: ['HN_TM_06'],
                stirFryDishes: ['HN_RX_04'],
                soupDishes: ['HN_CA_05'],
                desserts: ['HN_TR_03'],
                afternoonSnack: ['HN_BX_04']
            },
            friday: {
                breakfast: ['HN_BS_01'],
                morningSnack: ['HN_PS_03'],
                mainDishes: ['HN_TM_03'],
                stirFryDishes: ['HN_RX_05'],
                soupDishes: ['HN_CA_04'],
                desserts: ['HN_TR_04'],
                afternoonSnack: ['HN_PS_06']
            }
        }
    },
    {
        code: 'TPL_NT_AN_MEM',
        name: 'Thực đơn Nhà trẻ 18 – 36 tháng (Ăn mềm, Cơm nát & Cháo mịn)',
        targetAgeGroup: 'nursery',
        season: 'all_year',
        isDefault: true,
        description: 'Chuyên biệt cho khối Nhà trẻ: kết cấu mềm mịn dễ nhai nuốt (cháo cá hồi phô mai, súp gà ngô non, cơm nát hầm hạt sen, đậu phụ non, bánh flan hấp), tỷ lệ chất béo tốt 30–38% đúng chuẩn sinh lý trẻ dưới 3 tuổi.',
        nutritionGoalNote: 'Đạt ~640–730 Kcal/ngày · Tỷ lệ chất béo lành mạnh cao hỗ trợ hoàn thiện hệ thần kinh trẻ nhỏ.',
        plan: {
            monday: {
                breakfast: ['HN_BS_03'],
                morningSnack: ['HN_PS_03'],
                mainDishes: ['HN_TM_08'],
                stirFryDishes: ['HN_RX_04'],
                soupDishes: ['HN_CA_01'],
                desserts: ['HN_TR_02'],
                afternoonSnack: ['HN_PS_06']
            },
            tuesday: {
                breakfast: ['HN_BS_06'],
                morningSnack: ['HN_PS_03'],
                mainDishes: ['HN_TM_08'],
                stirFryDishes: ['HN_RX_04'],
                soupDishes: ['HN_CA_03'],
                desserts: ['HN_TR_02'],
                afternoonSnack: ['HN_PS_07']
            },
            wednesday: {
                breakfast: ['HN_BS_05'],
                morningSnack: ['HN_PS_03'],
                mainDishes: ['HN_TM_08'],
                stirFryDishes: ['HN_RX_03'],
                soupDishes: ['HN_CA_05'],
                desserts: ['HN_TR_03'],
                afternoonSnack: ['HN_PS_07']
            },
            thursday: {
                breakfast: ['HN_BS_01'],
                morningSnack: ['HN_PS_03'],
                mainDishes: ['HN_TM_08'],
                stirFryDishes: ['HN_RX_04'],
                soupDishes: ['HN_CA_06'],
                desserts: ['HN_TR_04'],
                afternoonSnack: ['HN_PS_06']
            },
            friday: {
                breakfast: ['HN_BS_07'],
                morningSnack: ['HN_PS_03'],
                mainDishes: ['HN_TM_08'],
                stirFryDishes: ['HN_RX_01'],
                soupDishes: ['HN_CA_04'],
                desserts: ['HN_TR_02'],
                afternoonSnack: ['HN_BX_03']
            }
        }
    },
    {
        code: 'TPL_CHIEU_CAO_TRI_NAO',
        name: 'Thực đơn Toàn trường Phát triển Chiều cao & Trí não (DHA + Canxi)',
        targetAgeGroup: 'all',
        season: 'all_year',
        isDefault: true,
        description: 'Thực đơn dùng chung toàn trường tối ưu hóa nguồn Canxi – Vitamin D – Omega-3 từ Cá hồi, Tôm sú, Sữa tươi, Sữa chua, Phô mai và Sữa hạt óc chó hạnh nhân.',
        nutritionGoalNote: 'Đạt ~840–895 Kcal/ngày · Tối ưu tỷ lệ Canxi/Phốt pho và axit béo chưa no chuỗi dài.',
        plan: {
            monday: {
                breakfast: ['HN_BS_03'],
                morningSnack: ['HN_PS_01'],
                mainDishes: ['HN_TM_02'],
                stirFryDishes: ['HN_RX_01'],
                soupDishes: ['HN_CA_02'],
                desserts: ['HN_TR_03'],
                afternoonSnack: ['HN_BX_03']
            },
            tuesday: {
                breakfast: ['HN_BS_07'],
                morningSnack: ['HN_PS_02'],
                mainDishes: ['HN_TM_04'],
                stirFryDishes: ['HN_RX_05'],
                soupDishes: ['HN_CA_01'],
                desserts: ['HN_TR_01'],
                afternoonSnack: ['HN_PS_06']
            },
            wednesday: {
                breakfast: ['HN_BS_02'],
                morningSnack: ['HN_PS_01'],
                mainDishes: ['HN_TM_03'],
                stirFryDishes: ['HN_RX_02'],
                soupDishes: ['HN_CA_05'],
                desserts: ['HN_TR_02'],
                afternoonSnack: ['HN_PS_06']
            },
            thursday: {
                breakfast: ['HN_BS_04'],
                morningSnack: ['HN_PS_03'],
                mainDishes: ['HN_TM_06'],
                stirFryDishes: ['HN_RX_04'],
                soupDishes: ['HN_CA_03'],
                desserts: ['HN_TR_03'],
                afternoonSnack: ['HN_PS_07']
            },
            friday: {
                breakfast: ['HN_BS_01'],
                morningSnack: ['HN_PS_02'],
                mainDishes: ['HN_TM_07'],
                stirFryDishes: ['HN_RX_01'],
                soupDishes: ['HN_CA_06'],
                desserts: ['HN_TR_04'],
                afternoonSnack: ['HN_BX_02']
            }
        }
    }
];

/**
 * Quy đổi định lượng nguyên liệu trên 1 suất ăn của bé sang số gram tương đương để nhân với bảng dinh dưỡng 100g.
 * Ví dụ: 0.05 kg -> 50g; 180 ml -> 180g; 1 quả trứng -> 55g; 1 hộp sữa chua -> 100g.
 */
const toEquivalentGrams = (quantity, unit = '', ingredientName = '') => {
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) return 0;
    const u = String(unit || '').trim().toLowerCase();
    if (u === 'g' || u === 'ml') return qty;
    if (u === 'kg' || u === 'l' || u === 'lít') return qty * 1000;
    if (u === 'piece' || u === 'quả' || u === 'cái') {
        if (/trứng/i.test(ingredientName)) return qty * 55;
        return qty * 90;
    }
    if (u === 'box' || u === 'hộp') {
        if (/sữa tươi/i.test(ingredientName)) return qty * 180;
        return qty * 100;
    }
    if (u === 'pack' || u === 'gói') return qty * 50;
    return qty;
};

const round1 = (num) => Math.round((Number(num) || 0) * 10) / 10;

/**
 * Tính toán chi tiết Kcal, Đạm (g), Béo (g), Tinh bột (g) và Dị nguyên của món ăn từ danh sách nguyên liệu.
 *
 * @param {Array} rawIngredients Danh sách `{ ingredientId, quantity, unit }`
 * @param {Map} masterById Map `ingredientId -> IngredientMaster`
 * @returns {Object} `{ ingredients, totals: { calories, protein, fat, carbs, servingSizeGram }, allergens }`
 */
const computeDishNutritionFromIngredients = (rawIngredients = [], masterById = new Map()) => {
    const computedRows = [];
    let totalCalories = 0;
    let totalProtein = 0;
    let totalFat = 0;
    let totalCarbs = 0;
    let totalGrams = 0;
    const allergenSet = new Set();

    for (const row of rawIngredients) {
        if (!row) continue;
        const master = masterById.get(String(row.ingredientId));
        if (!master) continue;
        const qty = Number(row.quantity);
        if (!Number.isFinite(qty) || qty <= 0) continue;

        const effectiveUnit = row.unit || master.unit || 'g';
        const grams = toEquivalentGrams(qty, effectiveUnit, master.name);
        const factor = grams / 100;

        const protein = round1((Number(master.proteinPer100g) || 0) * factor);
        const fat = round1((Number(master.fatPer100g) || 0) * factor);
        const carbs = round1((Number(master.carbsPer100g) || 0) * factor);
        const rawCal = (Number(master.caloriesPer100g) || 0) * factor;
        const fallbackCal = protein * 4 + fat * 9 + carbs * 4;
        const calories = Math.round(rawCal > 0 ? rawCal : fallbackCal);

        totalCalories += calories;
        totalProtein += protein;
        totalFat += fat;
        totalCarbs += carbs;
        totalGrams += grams;

        (master.allergens || []).forEach((al) => {
            if (al) allergenSet.add(String(al).trim().toLowerCase());
        });

        computedRows.push({
            ingredientId: master._id,
            ingredientCode: master.code || '',
            ingredientName: master.name,
            quantity: qty,
            unit: effectiveUnit,
            calories,
            protein,
            fat,
            carbs
        });
    }

    return {
        ingredients: computedRows,
        totals: {
            calories: Math.round(totalCalories),
            protein: round1(totalProtein),
            fat: round1(totalFat),
            carbs: round1(totalCarbs),
            servingSizeGram: Math.max(50, Math.round(totalGrams || 100))
        },
        allergens: [...allergenSet]
    };
};

/**
 * Đánh giá tỷ lệ cân đối năng lượng sinh từ 3 chất Đạm (4 kcal/g) – Béo (9 kcal/g) – Tinh bột (4 kcal/g)
 * so với chuẩn dinh dưỡng bán trú mầm non Bộ GD&ĐT.
 */
const evaluateMacroBalance = ({ calories = 0, protein = 0, fat = 0, carbs = 0 }, targetGroup = 'preschool') => {
    const standard = PRESCHOOL_NUTRITION_STANDARDS[targetGroup] || PRESCHOOL_NUTRITION_STANDARDS.preschool;
    const pKcal = (Number(protein) || 0) * 4;
    const fKcal = (Number(fat) || 0) * 9;
    const cKcal = (Number(carbs) || 0) * 4;
    const macroKcalSum = pKcal + fKcal + cKcal;

    const proteinPct = macroKcalSum > 0 ? round1((pKcal / macroKcalSum) * 100) : 0;
    const fatPct = macroKcalSum > 0 ? round1((fKcal / macroKcalSum) * 100) : 0;
    const carbsPct = macroKcalSum > 0 ? round1(Math.max(0, 100 - proteinPct - fatPct)) : 0;

    const cal = Math.round(Number(calories) || macroKcalSum || 0);
    const calOk = cal >= standard.minCalories * 0.85 && cal <= standard.maxCalories * 1.15;
    const pOk = proteinPct >= standard.proteinPctRange[0] - 2 && proteinPct <= standard.proteinPctRange[1] + 4;
    const fOk = fatPct >= standard.fatPctRange[0] - 4 && fatPct <= standard.fatPctRange[1] + 5;

    let status = 'balanced';
    let statusLabel = 'Đạt chuẩn cân đối Bộ GD&ĐT';
    if (cal === 0) {
        status = 'empty';
        statusLabel = 'Chưa chọn món';
    } else if (!calOk) {
        status = cal < standard.minCalories * 0.85 ? 'low_energy' : 'high_energy';
        statusLabel = cal < standard.minCalories * 0.85 ? 'Năng lượng hơi thấp so với chuẩn bán trú' : 'Năng lượng cao hơn định mức khuyến nghị';
    } else if (!pOk || !fOk) {
        status = 'adjust_macro';
        statusLabel = 'Đủ Kcal · Có thể cân chỉnh thêm tỷ lệ Đạm/Béo';
    }

    return {
        calories: cal,
        protein: round1(protein),
        fat: round1(fat),
        carbs: round1(carbs),
        proteinPct,
        fatPct,
        carbsPct,
        standard,
        status,
        statusLabel
    };
};

/**
 * Chuẩn hóa dữ liệu 5 ngày của Bộ Thực đơn Tuần Mẫu từ danh sách Món ăn (tính tổng Kcal, P, L, G từng bữa/ngày/tuần).
 */
const hydrateTemplateDaysFromDishes = (rawDays = [], dishMapByIdOrCode = new Map()) => {
    const orderedKeys = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
    const mapItem = (ref) => {
        const key = typeof ref === 'string' ? ref : String(ref?.dishId || ref?.code || '');
        const dish = dishMapByIdOrCode.get(key);
        if (!dish) return null;
        return {
            dishId: dish._id,
            dishName: dish.name,
            calories: Number(dish.calories) || 0,
            protein: Number(dish.protein) || 0,
            fat: Number(dish.fat) || 0,
            carbs: Number(dish.carbs) || 0,
            servingSizeGram: Number(dish.servingSizeGram) || 100,
            allergens: Array.isArray(dish.allergens) ? dish.allergens : []
        };
    };

    const sumItems = (items = []) => ({
        items,
        calories: Math.round(items.reduce((s, x) => s + (x.calories || 0), 0)),
        protein: round1(items.reduce((s, x) => s + (x.protein || 0), 0)),
        fat: round1(items.reduce((s, x) => s + (x.fat || 0), 0)),
        carbs: round1(items.reduce((s, x) => s + (x.carbs || 0), 0))
    });

    const days = [];
    for (const dayKey of orderedKeys) {
        const src = Array.isArray(rawDays)
            ? rawDays.find((d) => d.dayOfWeek === dayKey) || {}
            : rawDays?.[dayKey] || {};

        const extractList = (val) => {
            if (!val) return [];
            if (Array.isArray(val)) return val.map(mapItem).filter(Boolean);
            if (Array.isArray(val.items)) return val.items.map(mapItem).filter(Boolean);
            if (val.dishId) return [mapItem(val)].filter(Boolean);
            return [];
        };

        const breakfast = sumItems(extractList(src.breakfast));
        const morningSnack = sumItems(extractList(src.morningSnack));
        const afternoonSnack = sumItems(extractList(src.afternoonSnack));

        const mainDishes = extractList(src.lunch?.mainDishes || src.mainDishes);
        const stirFryDishes = extractList(src.lunch?.stirFryDishes || src.stirFryDishes);
        const soupDishes = extractList(src.lunch?.soupDishes || src.soupDishes);
        const desserts = extractList(src.lunch?.desserts || src.desserts);
        const allLunch = [...mainDishes, ...stirFryDishes, ...soupDishes, ...desserts];
        const lunchSum = sumItems(allLunch);

        const totalCalories = breakfast.calories + morningSnack.calories + lunchSum.calories + afternoonSnack.calories;
        const totalProtein = round1(breakfast.protein + morningSnack.protein + lunchSum.protein + afternoonSnack.protein);
        const totalFat = round1(breakfast.fat + morningSnack.fat + lunchSum.fat + afternoonSnack.fat);
        const totalCarbs = round1(breakfast.carbs + morningSnack.carbs + lunchSum.carbs + afternoonSnack.carbs);

        days.push({
            dayOfWeek: dayKey,
            breakfast,
            morningSnack,
            lunch: {
                mainDishes,
                stirFryDishes,
                soupDishes,
                desserts,
                calories: lunchSum.calories,
                protein: lunchSum.protein,
                fat: lunchSum.fat,
                carbs: lunchSum.carbs
            },
            afternoonSnack,
            totalCalories,
            totalProtein,
            totalFat,
            totalCarbs
        });
    }

    const validDays = days.filter((d) => d.totalCalories > 0);
    const divisor = validDays.length || 1;
    const averageNutrition = {
        calories: Math.round(validDays.reduce((s, d) => s + d.totalCalories, 0) / divisor),
        protein: round1(validDays.reduce((s, d) => s + d.totalProtein, 0) / divisor),
        fat: round1(validDays.reduce((s, d) => s + d.totalFat, 0) / divisor),
        carbs: round1(validDays.reduce((s, d) => s + d.totalCarbs, 0) / divisor)
    };

    return { days, averageNutrition };
};

let libraryBootstrapDone = false;
let bootstrapInFlightPromise = null;

/**
 * Khởi tạo tự động (Idempotent + In-flight Lock + BulkWrite) Thư viện Nguyên liệu Chuẩn,
 * 42 Món ăn Chuẩn Hoa Nắng và 4 Bộ Thực đơn Tuần Mẫu Mặc định của SuperAdmin.
 */
const runPlatformNutritionSeed = async ({ force = false } = {}) => {
    const [existingSysDishCount, existingTemplateCount] = await Promise.all([
        Dish.countDocuments({ tenantId: null, isSystemTemplate: true }),
        MenuTemplate.countDocuments({})
    ]);

    if (!force && existingSysDishCount >= 30 && existingTemplateCount >= 4) {
        libraryBootstrapDone = true;
        return { alreadySeeded: true, dishCount: existingSysDishCount, templateCount: existingTemplateCount };
    }

    // Bước 1: BulkWrite 30 Nguyên liệu Chuẩn (cô lập tuyệt đối trên tenantId = null, isSystemStandard = true)
    await IngredientMaster.bulkWrite(
        DEFAULT_STANDARD_INGREDIENTS.map((item) => ({
            updateOne: {
                filter: { tenantId: null, isSystemStandard: true, code: item.code },
                update: {
                    $set: {
                        name: item.name,
                        category: item.category,
                        unit: item.unit,
                        caloriesPer100g: item.caloriesPer100g,
                        proteinPer100g: item.proteinPer100g,
                        fatPer100g: item.fatPer100g,
                        carbsPer100g: item.carbsPer100g,
                        standardPrice: item.standardPrice || 0,
                        allergens: item.allergens || [],
                        isSystemStandard: true,
                        status: 'active'
                    },
                    $setOnInsert: {
                        tenantId: null,
                        minStockAlert: 5,
                        description: 'Nguyên liệu chuẩn dinh dưỡng Hoa Nắng (Bảng thành phần thực phẩm Việt Nam)'
                    }
                },
                upsert: true
            }
        })),
        { ordered: false }
    );

    const stdIngredients = await IngredientMaster.find({
        tenantId: null,
        isSystemStandard: true,
        code: { $in: DEFAULT_STANDARD_INGREDIENTS.map((i) => i.code) }
    }).lean();

    const ingByCode = new Map(stdIngredients.map((i) => [i.code, i]));
    const masterById = new Map(stdIngredients.map((m) => [String(m._id), m]));

    // Bước 2: BulkWrite 42 Món ăn Chuẩn Hoa Nắng (tenantId = null, isSystemTemplate = true)
    const dishOps = DEFAULT_PLATFORM_DISHES.map((def) => {
        const rawIngredients = (def.ingredientRefs || [])
            .map((ref) => {
                const ing = ingByCode.get(ref.code);
                if (!ing) return null;
                return { ingredientId: ing._id, quantity: ref.quantity, unit: ing.unit };
            })
            .filter(Boolean);

        const computed = computeDishNutritionFromIngredients(rawIngredients, masterById);
        const scientific = enrichDishScientificProfile({
            ...def,
            calories: computed.totals.calories,
            protein: computed.totals.protein,
            fat: computed.totals.fat,
            carbs: computed.totals.carbs,
            allergens: computed.allergens,
            ingredients: computed.ingredients
        });
        return {
            updateOne: {
                filter: {
                    tenantId: null,
                    isSystemTemplate: true,
                    code: def.code
                },
                update: {
                    $set: {
                        code: def.code,
                        name: def.name,
                        category: def.category,
                        ageGroup: def.ageGroup || ['all'],
                        servingSizeGram: computed.totals.servingSizeGram || def.servingSizeGram,
                        calories: computed.totals.calories,
                        protein: computed.totals.protein,
                        fat: computed.totals.fat,
                        carbs: computed.totals.carbs,
                        allergens: computed.allergens,
                        ingredients: computed.ingredients,
                        nutritionSourceMode: 'auto_from_ingredients',
                        nutritionQualityNote: def.nutritionQualityNote || '',
                        recipe: def.recipe || '',
                        prepInstructions: scientific.prepInstructions,
                        cookingSteps: scientific.cookingSteps,
                        textureByAge: scientific.textureByAge,
                        sampleRetentionRule: scientific.sampleRetentionRule,
                        primaryProteinGroup: scientific.primaryProteinGroup,
                        suitableDietModes: scientific.suitableDietModes,
                        micronutrientHighlights: scientific.micronutrientHighlights,
                        foodSafetyTags: scientific.foodSafetyTags,
                        incompatibilities: scientific.incompatibilities,
                        foodSafetyNote: scientific.foodSafetyNote,
                        status: 'active'
                    },
                    $setOnInsert: {
                        tenantId: null,
                        isSystemTemplate: true
                    }
                },
                upsert: true
            }
        };
    });

    await Dish.bulkWrite(dishOps, { ordered: false });

    const seededDishes = await Dish.find({
        tenantId: null,
        isSystemTemplate: true,
        code: { $in: DEFAULT_PLATFORM_DISHES.map((d) => d.code) }
    }).lean();

    const dishLookup = new Map();
    for (const d of seededDishes) {
        if (d.code) dishLookup.set(d.code, d);
        dishLookup.set(String(d._id), d);
    }

    // Bước 3: BulkWrite 4 Bộ Thực đơn Tuần Mẫu Mặc định (MenuTemplate)
    const tplOps = DEFAULT_MENU_TEMPLATES.map((tpl) => {
        const { days, averageNutrition } = hydrateTemplateDaysFromDishes(tpl.plan, dishLookup);
        return {
            updateOne: {
                filter: { code: tpl.code },
                update: {
                    $set: {
                        name: tpl.name,
                        description: tpl.description,
                        targetAgeGroup: tpl.targetAgeGroup,
                        season: tpl.season,
                        nutritionGoalNote: tpl.nutritionGoalNote,
                        days,
                        averageNutrition,
                        isDefault: Boolean(tpl.isDefault),
                        status: 'active'
                    },
                    $setOnInsert: {
                        createdByName: 'SuperAdmin Hệ thống Hoa Nắng'
                    }
                },
                upsert: true
            }
        };
    });

    await MenuTemplate.bulkWrite(tplOps, { ordered: false });

    libraryBootstrapDone = true;
    return {
        seeded: true,
        ingredientsCount: ingByCode.size,
        dishesCount: DEFAULT_PLATFORM_DISHES.length,
        templatesCount: DEFAULT_MENU_TEMPLATES.length
    };
};

const ensurePlatformNutritionLibrarySeeded = async ({ force = false } = {}) => {
    if (process.env.NODE_ENV === 'test' && !force) {
        return { skippedInTest: true };
    }
    if (libraryBootstrapDone && !force) {
        return { cached: true };
    }
    if (bootstrapInFlightPromise && !force) {
        return bootstrapInFlightPromise;
    }

    const promise = runPlatformNutritionSeed({ force }).finally(() => {
        if (bootstrapInFlightPromise === promise) {
            bootstrapInFlightPromise = null;
        }
    });
    bootstrapInFlightPromise = promise;
    return promise;
};

/**
 * Bổ sung tự động thông số Đạm (P) - Béo (L) - Tinh bột (G) cho các thực đơn tuần đã tạo trước đó
 * của trường để giao diện Bếp, Hiệu trưởng, Giáo viên và Phụ huynh hiển thị ngay biểu đồ dinh dưỡng đầy đủ.
 * // NOTE: Cách ly nghiêm ngặt theo `tenantId` (nếu `tenantId === null` ở Legacy thì lọc `{ tenantId: null }`,
 * // chỉ quét toàn bộ DB khi script quản trị truyền tường minh `scopeAllTenants = true`).
 */
const MAX_HYDRATED_CACHE_SIZE = 1000;
const hydratedMenuTenantsCache = new Set();

const rememberHydratedKey = (key) => {
    if (hydratedMenuTenantsCache.size >= MAX_HYDRATED_CACHE_SIZE) {
        const oldest = hydratedMenuTenantsCache.values().next().value;
        hydratedMenuTenantsCache.delete(oldest);
    }
    hydratedMenuTenantsCache.add(key);
};

const backfillMenuMacrosIfNeeded = async (tenantId = null, force = false, { scopeAllTenants = false } = {}) => {
    const cacheKey = scopeAllTenants ? '__ALL_TENANTS__' : (tenantId ? String(tenantId) : '__LEGACY_NULL__');
    if (!force && hydratedMenuTenantsCache.has(cacheKey)) return;

    const filter = scopeAllTenants ? {} : (tenantId ? { tenantId } : { tenantId: null });
    const menusMissingMacros = await Menu.find({
        ...filter,
        'days.0': { $exists: true },
        'days.0.totalCalories': { $gt: 0 },
        $or: [
            { 'days.0.totalProtein': { $exists: false } },
            { 'days.0.totalProtein': 0 }
        ]
    }).limit(200).lean();

    if (!menusMissingMacros.length) {
        rememberHydratedKey(cacheKey);
        return;
    }

    const dishQuery = scopeAllTenants
        ? {}
        : (tenantId
            ? { $or: [{ tenantId }, { tenantId: null, isSystemTemplate: true }] }
            : { tenantId: null });

    const allDishes = await Dish.find(dishQuery)
        .select('_id tenantId name calories protein fat carbs servingSizeGram allergens isSystemTemplate')
        .lean();

    const byId = new Map(allDishes.map((d) => [String(d._id), d]));
    const sysByName = new Map();
    const tenantByName = new Map();
    for (const d of allDishes) {
        const key = String(d.name || '').trim().toLocaleLowerCase('vi-VN');
        if (d.isSystemTemplate) {
            sysByName.set(key, d);
        } else {
            const tidKey = `${d.tenantId ? String(d.tenantId) : 'null'}::${key}`;
            tenantByName.set(tidKey, d);
        }
    }

    const enrichItem = (item, menuTenantId) => {
        if (!item) return item;
        const nameKey = String(item.dishName || '').trim().toLocaleLowerCase('vi-VN');
        const tidKey = `${menuTenantId ? String(menuTenantId) : 'null'}::${nameKey}`;
        const dish = (item.dishId && byId.get(String(item.dishId)))
            || tenantByName.get(tidKey)
            || sysByName.get(nameKey);
        if (!dish) {
            // Ước tính hợp lý P-L-G từ Kcal nếu món lịch sử không còn trong danh mục (tỷ lệ chuẩn 16% : 28% : 56%)
            const kcal = Number(item.calories) || 0;
            return {
                ...item,
                calories: kcal,
                protein: Number(item.protein) > 0 ? item.protein : round1((kcal * 0.16) / 4),
                fat: Number(item.fat) > 0 ? item.fat : round1((kcal * 0.28) / 9),
                carbs: Number(item.carbs) > 0 ? item.carbs : round1((kcal * 0.56) / 4)
            };
        }
        const kcal = Number(dish.calories) || Number(item.calories) || 0;
        const hasDishMacros = (Number(dish.protein) || 0) + (Number(dish.fat) || 0) + (Number(dish.carbs) || 0) > 0;
        return {
            ...item,
            dishId: item.dishId || dish._id,
            dishName: item.dishName || dish.name,
            calories: kcal,
            protein: hasDishMacros ? Number(dish.protein) || 0 : round1((kcal * 0.16) / 4),
            fat: hasDishMacros ? Number(dish.fat) || 0 : round1((kcal * 0.28) / 9),
            carbs: hasDishMacros ? Number(dish.carbs) || 0 : round1((kcal * 0.56) / 4),
            servingSizeGram: Number(dish.servingSizeGram) || 100,
            allergens: Array.isArray(dish.allergens) ? dish.allergens : [],
            isSystemTemplate: Boolean(dish.isSystemTemplate)
        };
    };

    const sumMealGroup = (mealObj = {}, menuTenantId = null) => {
        const rawItems = Array.isArray(mealObj.items) && mealObj.items.length
            ? mealObj.items
            : (mealObj.dishId || mealObj.dishName ? [mealObj] : []);
        const items = rawItems.map((it) => enrichItem(it, menuTenantId));
        const calories = Math.round(items.reduce((s, i) => s + (Number(i.calories) || 0), 0));
        const protein = round1(items.reduce((s, i) => s + (Number(i.protein) || 0), 0));
        const fat = round1(items.reduce((s, i) => s + (Number(i.fat) || 0), 0));
        const carbs = round1(items.reduce((s, i) => s + (Number(i.carbs) || 0), 0));
        return {
            ...mealObj,
            ...(items[0] ? { dishId: items[0].dishId, dishName: items[0].dishName } : {}),
            items,
            calories,
            protein,
            fat,
            carbs
        };
    };

    const bulkOps = [];
    for (const menu of menusMissingMacros) {
        const menuTid = menu.tenantId || null;
        const plainDays = (menu.days || []).map((day) => {
            const breakfast = sumMealGroup(day.breakfast || {}, menuTid);
            const morningSnack = sumMealGroup(day.morningSnack || {}, menuTid);
            const afternoonSnack = sumMealGroup(day.afternoonSnack || {}, menuTid);

            const extractLunch = (arrKey, singleKey) => {
                const raw = Array.isArray(day.lunch?.[arrKey]) && day.lunch[arrKey].length
                    ? day.lunch[arrKey]
                    : (day.lunch?.[singleKey]?.dishId || day.lunch?.[singleKey]?.dishName ? [day.lunch[singleKey]] : []);
                return raw.map((it) => enrichItem(it, menuTid));
            };

            const mainDishes = extractLunch('mainDishes', 'mainDish');
            const stirFryDishes = extractLunch('stirFryDishes', 'stirFryDish');
            const soupDishes = extractLunch('soupDishes', 'soupDish');
            const desserts = extractLunch('desserts', 'dessert');
            const allLunch = [...mainDishes, ...stirFryDishes, ...soupDishes, ...desserts];

            const lunchCalories = Math.round(allLunch.reduce((s, i) => s + (Number(i.calories) || 0), 0));
            const lunchProtein = round1(allLunch.reduce((s, i) => s + (Number(i.protein) || 0), 0));
            const lunchFat = round1(allLunch.reduce((s, i) => s + (Number(i.fat) || 0), 0));
            const lunchCarbs = round1(allLunch.reduce((s, i) => s + (Number(i.carbs) || 0), 0));

            return {
                ...day,
                breakfast,
                morningSnack,
                lunch: {
                    ...(day.lunch || {}),
                    mainDishes,
                    stirFryDishes,
                    soupDishes,
                    desserts,
                    calories: lunchCalories,
                    protein: lunchProtein,
                    fat: lunchFat,
                    carbs: lunchCarbs
                },
                afternoonSnack,
                totalCalories: breakfast.calories + morningSnack.calories + lunchCalories + afternoonSnack.calories,
                totalProtein: round1(breakfast.protein + morningSnack.protein + lunchProtein + afternoonSnack.protein),
                totalFat: round1(breakfast.fat + morningSnack.fat + lunchFat + afternoonSnack.fat),
                totalCarbs: round1(breakfast.carbs + morningSnack.carbs + lunchCarbs + afternoonSnack.carbs)
            };
        });

        bulkOps.push({
            updateOne: {
                filter: { _id: menu._id },
                update: { $set: { days: plainDays } }
            }
        });
    }

    if (bulkOps.length > 0) {
        await Menu.bulkWrite(bulkOps, { ordered: false });
    }
    rememberHydratedKey(cacheKey);
};

module.exports = {
    PRESCHOOL_NUTRITION_STANDARDS,
    DEFAULT_STANDARD_INGREDIENTS,
    DEFAULT_PLATFORM_DISHES,
    DEFAULT_MENU_TEMPLATES,
    toEquivalentGrams,
    computeDishNutritionFromIngredients,
    evaluateMacroBalance,
    hydrateTemplateDaysFromDishes,
    ensurePlatformNutritionLibrarySeeded,
    backfillMenuMacrosIfNeeded
};

