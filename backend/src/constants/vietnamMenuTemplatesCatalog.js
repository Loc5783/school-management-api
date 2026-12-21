'use strict';

/**
 * @fileoverview Ngân hàng 12 Bộ Thực đơn Tuần Mẫu Mặc định Chuẩn Pháp lý Việt Nam.
 *
 * Bao phủ trọn vẹn:
 * - 2 Chế độ khung bữa ăn pháp lý:
 *   1. `full_boarding_breakfast`: Bán trú cả ngày có Bữa Sáng + Phụ sáng + Trưa + Xế (70–80% Kcal ngày).
 *   2. `standard_moet`: Chuẩn Công lập Bộ GD&ĐT theo VBHN `01/VBHN-BGDĐT` & TT `51/2020/TT-BGDĐT`
 *      (Mẫu giáo: Trưa + Xế = 615–726 Kcal; Nhà trẻ: Trưa + Xế chính + Phụ = 600–651 Kcal).
 * - Đủ 3 Miền Bắc – Trung – Nam, đủ các khối Nhũ nhi (6–18m), Nhà trẻ (18–36m), Mẫu giáo (3–6t),
 *   và đủ 5 chế độ dinh dưỡng khoa học (kể cả Thực đơn Khay Thay thế không Hải sản · Sữa bò · Trứng · Hạt cây).
 */

const VIETNAM_MENU_TEMPLATES = [
    // 1–4: Giữ nguyên mã 4 bộ gốc (nâng cấp thêm thông tin vùng miền & căn cứ pháp lý)
    {
        code: 'TPL_MG_XUAN_HE',
        name: '1. Mẫu giáo Chuẩn Mùa Xuân – Hè (Bán trú Cả ngày · Thanh mát)',
        targetAgeGroup: 'preschool',
        dietaryRegime: 'balanced',
        season: 'spring_summer',
        region: 'all_regions',
        mealScheduleMode: 'full_boarding_breakfast',
        isDefault: true,
        legalCitationSummary: 'VBHN 01/VBHN-BGDĐT (TT 51/2020/TT-BGDĐT) + Phân bổ ăn sáng Viện Dinh dưỡng (70–80% Kcal ngày)',
        description: 'Thiết kế cân đối cho trẻ 3–6 tuổi ăn cả ngày tại trường vào mùa nắng: ưu tiên canh giải nhiệt (rau ngót, bí đao, cua đồng, canh chua), trái cây giàu Vitamin C và xoay vòng đủ 5 nguồn đạm không lặp trong tuần.',
        nutritionGoalNote: 'Đạt ~860–940 Kcal/ngày · Cân đối P 15–18% : L 26–32% : G 52–58% chuẩn Bộ GD&ĐT.',
        plan: {
            monday: { breakfast: ['HN_BS_01'], morningSnack: ['HN_PS_01'], mainDishes: ['HN_TM_01'], stirFryDishes: ['HN_RX_01'], soupDishes: ['HN_CA_01'], desserts: ['HN_TR_01'], afternoonSnack: ['HN_PS_05'] },
            tuesday: { breakfast: ['HN_BS_02'], morningSnack: ['HN_PS_03'], mainDishes: ['HN_TM_03'], stirFryDishes: ['HN_RX_02'], soupDishes: ['HN_CA_05'], desserts: ['HN_TR_02'], afternoonSnack: ['HN_PS_04'] },
            wednesday: { breakfast: ['HN_BS_04'], morningSnack: ['HN_PS_02'], mainDishes: ['HN_TM_33'], stirFryDishes: ['HN_RX_03'], soupDishes: ['HN_CA_02'], desserts: ['HN_TR_03'], afternoonSnack: ['HN_PS_08'] },
            thursday: { breakfast: ['HN_BS_07'], morningSnack: ['HN_PS_01'], mainDishes: ['HN_TM_04'], stirFryDishes: ['HN_RX_04'], soupDishes: ['HN_CA_04'], desserts: ['HN_TR_04'], afternoonSnack: ['HN_PS_06'] },
            friday: { breakfast: ['HN_BS_06'], morningSnack: ['HN_PS_03'], mainDishes: ['HN_TM_05'], stirFryDishes: ['HN_RX_01'], soupDishes: ['HN_CA_03'], desserts: ['HN_TR_05'], afternoonSnack: ['HN_BX_03'] }
        }
    },
    {
        code: 'TPL_MG_THU_DONG',
        name: '2. Mẫu giáo Tăng Đề Kháng Mùa Thu – Đông (Bán trú Cả ngày · Ấm bụng)',
        targetAgeGroup: 'preschool',
        dietaryRegime: 'height_immunity',
        season: 'autumn_winter',
        region: 'all_regions',
        mealScheduleMode: 'full_boarding_breakfast',
        isDefault: true,
        legalCitationSummary: 'VBHN 01/VBHN-BGDĐT + Bảng RDA Vi chất Bộ Y tế (TT 43/2014/TT-BYT)',
        description: 'Tăng cường nhóm món hầm ấm nóng, súp ngô gà, bò hầm củ quả, cá hồi và cam ấm giúp trẻ giữ nhiệt tốt và tăng sức đề kháng đường hô hấp khi giao mùa.',
        nutritionGoalNote: 'Đạt ~860–960 Kcal/ngày · Giàu Kẽm, Sắt Heme, Vitamin A & C, chất béo lành mạnh.',
        plan: {
            monday: { breakfast: ['HN_BS_02'], morningSnack: ['HN_PS_01'], mainDishes: ['HN_TM_04'], stirFryDishes: ['HN_RX_01'], soupDishes: ['HN_CA_03'], desserts: ['HN_TR_01'], afternoonSnack: ['HN_PS_04'] },
            tuesday: { breakfast: ['HN_BS_03'], morningSnack: ['HN_PS_29'], mainDishes: ['HN_TM_10'], stirFryDishes: ['HN_RX_03'], soupDishes: ['HN_CA_06'], desserts: ['HN_TR_04'], afternoonSnack: ['HN_PS_07'] },
            wednesday: { breakfast: ['HN_BS_06'], morningSnack: ['HN_PS_02'], mainDishes: ['HN_TM_01'], stirFryDishes: ['HN_RX_02'], soupDishes: ['HN_CA_01'], desserts: ['HN_TR_02'], afternoonSnack: ['HN_BX_02'] },
            thursday: { breakfast: ['HN_BS_05'], morningSnack: ['HN_PS_01'], mainDishes: ['HN_TM_06'], stirFryDishes: ['HN_RX_04'], soupDishes: ['HN_CA_05'], desserts: ['HN_TR_03'], afternoonSnack: ['HN_BX_04'] },
            friday: { breakfast: ['HN_BS_01'], morningSnack: ['HN_PS_03'], mainDishes: ['HN_TM_03'], stirFryDishes: ['HN_RX_05'], soupDishes: ['HN_CA_04'], desserts: ['HN_TR_14'], afternoonSnack: ['HN_PS_09'] }
        }
    },
    {
        code: 'TPL_NT_AN_MEM',
        name: '3. Nhà trẻ 18 – 36 tháng (Cơm nát, Cháo mịn & Tỷ lệ Béo 30–40%)',
        targetAgeGroup: 'nursery',
        dietaryRegime: 'balanced',
        season: 'all_year',
        region: 'all_regions',
        mealScheduleMode: 'full_boarding_breakfast',
        isDefault: true,
        legalCitationSummary: 'Phần II Chương trình Nhà trẻ — VBHN 01/VBHN-BGDĐT (P 13–20% · L 30–40% · G 47–50%)',
        description: 'Chuyên biệt cho khối Nhà trẻ: kết cấu mềm mịn dễ nhai nuốt (cháo cá hồi phô mai, súp gà ngô non, cơm nát hầm hạt sen/cá chẽm/bò băm), tỷ lệ chất béo tốt 30–38% đúng chuẩn sinh lý trẻ dưới 3 tuổi.',
        nutritionGoalNote: 'Đạt ~680–770 Kcal/ngày · Tỷ lệ chất béo lành mạnh cao hỗ trợ myelin hóa thần kinh trẻ nhỏ.',
        plan: {
            monday: { breakfast: ['HN_BS_03'], morningSnack: ['HN_PS_29'], mainDishes: ['HN_TM_08'], stirFryDishes: ['HN_RX_04'], soupDishes: ['HN_CA_01'], desserts: ['HN_TR_02'], afternoonSnack: ['HN_PS_06'] },
            tuesday: { breakfast: ['HN_BS_06'], morningSnack: ['HN_PS_03'], mainDishes: ['HN_TM_41'], stirFryDishes: ['HN_RX_18'], soupDishes: ['HN_CA_03'], desserts: ['HN_TR_01'], afternoonSnack: ['HN_PS_07'] },
            wednesday: { breakfast: ['HN_BS_05'], morningSnack: ['HN_PS_01'], mainDishes: ['HN_TM_43'], stirFryDishes: ['HN_RX_03'], soupDishes: ['HN_CA_05'], desserts: ['HN_TR_03'], afternoonSnack: ['HN_PS_21'] },
            thursday: { breakfast: ['HN_BS_01'], morningSnack: ['HN_PS_29'], mainDishes: ['HN_TM_44'], stirFryDishes: ['HN_RX_04'], soupDishes: ['HN_CA_06'], desserts: ['HN_TR_04'], afternoonSnack: ['HN_PS_06'] },
            friday: { breakfast: ['HN_BS_07'], morningSnack: ['HN_PS_01'], mainDishes: ['HN_TM_46'], stirFryDishes: ['HN_RX_01'], soupDishes: ['HN_CA_04'], desserts: ['HN_TR_05'], afternoonSnack: ['HN_BX_03'] }
        }
    },
    {
        code: 'TPL_CHIEU_CAO_TRI_NAO',
        name: '4. Toàn trường Phát triển Chiều cao & Trí não (Giàu Canxi, Vit D & DHA)',
        targetAgeGroup: 'all',
        dietaryRegime: 'height_immunity',
        season: 'all_year',
        region: 'all_regions',
        mealScheduleMode: 'full_boarding_breakfast',
        isDefault: true,
        legalCitationSummary: 'VBHN 01/VBHN-BGDĐT + Bảng Nhu cầu Khuyến nghị Canxi & Vit D Bộ Y tế 2016',
        description: 'Tối ưu hóa nguồn Canxi – Vitamin D – Omega-3 – Kẽm từ Cá hồi, Cua đồng, Tôm sú, Hàu sữa, Sữa tươi thanh trùng, Sữa chua và Phô mai.',
        nutritionGoalNote: 'Đạt ~840–930 Kcal/ngày · Đáp ứng >75% nhu cầu Canxi (450–500mg) & Vitamin D tại trường.',
        plan: {
            monday: { breakfast: ['HN_BS_03'], morningSnack: ['HN_PS_24'], mainDishes: ['HN_TM_10'], stirFryDishes: ['HN_RX_01'], soupDishes: ['HN_CA_07'], desserts: ['HN_TR_03'], afternoonSnack: ['HN_BX_03'] },
            tuesday: { breakfast: ['HN_BS_10'], morningSnack: ['HN_PS_02'], mainDishes: ['HN_TM_04'], stirFryDishes: ['HN_RX_05'], soupDishes: ['HN_CA_01'], desserts: ['HN_TR_01'], afternoonSnack: ['HN_PS_06'] },
            wednesday: { breakfast: ['HN_BS_02'], morningSnack: ['HN_PS_01'], mainDishes: ['HN_TM_03'], stirFryDishes: ['HN_RX_13'], soupDishes: ['HN_CA_05'], desserts: ['HN_TR_02'], afternoonSnack: ['HN_PS_17'] },
            thursday: { breakfast: ['HN_BS_30'], morningSnack: ['HN_PS_03'], mainDishes: ['HN_TM_06'], stirFryDishes: ['HN_RX_08'], soupDishes: ['HN_CA_03'], desserts: ['HN_TR_03'], afternoonSnack: ['HN_PS_07'] },
            friday: { breakfast: ['HN_BS_01'], morningSnack: ['HN_PS_30'], mainDishes: ['HN_TM_22'], stirFryDishes: ['HN_RX_01'], soupDishes: ['HN_CA_15'], desserts: ['HN_TR_05'], afternoonSnack: ['HN_BX_02'] }
        }
    },

    // =========================================================================
    // 8 BỘ THỰC ĐƠN TUẦN MẪU MỚI: CHUẨN CÔNG LẬP BỘ GD&ĐT, NHŨ NHI & ĐẶC SẢN 3 MIỀN
    // =========================================================================
    {
        code: 'TPL_MG_CONG_LAP_CHUAN_BO',
        name: '5. Mẫu giáo Chuẩn Công lập Bộ GD&ĐT (1 Bữa Trưa + 1 Bữa Phụ · 615–726 Kcal)',
        targetAgeGroup: 'preschool',
        dietaryRegime: 'balanced',
        season: 'all_year',
        region: 'all_regions',
        mealScheduleMode: 'standard_moet',
        isDefault: true,
        legalCitationSummary: 'Thông tư 51/2020/TT-BGDĐT & Mục III VBHN 01/VBHN-BGDĐT (50–55% nhu cầu cả ngày = 615–726 Kcal)',
        description: 'Thiết kế đúng chuẩn kiểm định trường công lập (trẻ ăn sáng tại gia đình): gồm 01 Bữa chính trưa đủ 4 món (Cơm + Mặn + Xào + Canh + Tráng miệng) và 01 Bữa phụ chiều đạt chuẩn 615–726 Kcal/ngày.',
        nutritionGoalNote: 'Trong khoảng khuyến nghị 625–720 Kcal/ngày · Tỷ lệ P 13–20% · L 25–35% · G 52–60% (TT 51/2020/TT-BGDĐT).',
        plan: {
            monday: { breakfast: [], morningSnack: [], mainDishes: ['HN_TM_09'], stirFryDishes: ['HN_RX_01'], soupDishes: ['HN_CA_01'], desserts: ['HN_TR_01'], afternoonSnack: ['HN_BX_01'] },
            tuesday: { breakfast: [], morningSnack: [], mainDishes: ['HN_TM_03'], stirFryDishes: ['HN_RX_06'], soupDishes: ['HN_CA_19'], desserts: ['HN_TR_02'], afternoonSnack: ['HN_PS_08'] },
            wednesday: { breakfast: [], morningSnack: [], mainDishes: ['HN_TM_10'], stirFryDishes: ['HN_RX_07'], soupDishes: ['HN_CA_07'], desserts: ['HN_TR_05'], afternoonSnack: ['HN_PS_04'] },
            thursday: { breakfast: [], morningSnack: [], mainDishes: ['HN_TM_04'], stirFryDishes: ['HN_RX_08'], soupDishes: ['HN_CA_15'], desserts: ['HN_TR_03'], afternoonSnack: ['HN_BX_04'] },
            friday: { breakfast: [], morningSnack: [], mainDishes: ['HN_TM_06'], stirFryDishes: ['HN_RX_03'], soupDishes: ['HN_CA_03'], desserts: ['HN_TR_06'], afternoonSnack: ['HN_BX_02'] }
        }
    },
    {
        code: 'TPL_NT_CONG_LAP_CHUAN_BO',
        name: '6. Nhà trẻ 12 – 36 tháng Chuẩn Công lập Bộ GD&ĐT (2 Bữa Chính + 1 Phụ · 600–651 Kcal)',
        targetAgeGroup: 'nursery',
        dietaryRegime: 'balanced',
        season: 'all_year',
        region: 'all_regions',
        mealScheduleMode: 'standard_moet',
        isDefault: true,
        legalCitationSummary: 'Phần II VBHN 01/VBHN-BGDĐT (60–70% nhu cầu cả ngày 930–1.000 Kcal = 600–651 Kcal)',
        description: 'Áp dụng đúng cấu trúc bữa ăn Nhà trẻ của Bộ GD&ĐT khi trẻ ăn sáng ở nhà: 01 Phụ sáng nhẹ + 01 Bữa chính trưa (cơm nát/canh) + 01 Bữa chính chiều (cháo/súp giàu đạm béo).',
        nutritionGoalNote: 'Đạt chuẩn 600–651 Kcal/ngày · Đạm 13–20% · Béo 30–40% · Tinh bột 47–50% theo VBHN 01/VBHN-BGDĐT.',
        plan: {
            monday: { breakfast: [], morningSnack: ['HN_PS_29'], mainDishes: ['HN_TM_08'], stirFryDishes: ['HN_RX_04'], soupDishes: ['HN_CA_01'], desserts: ['HN_TR_02'], afternoonSnack: ['HN_PS_19'] },
            tuesday: { breakfast: [], morningSnack: ['HN_PS_03'], mainDishes: ['HN_TM_43'], stirFryDishes: ['HN_RX_18'], soupDishes: ['HN_CA_03'], desserts: ['HN_TR_03'], afternoonSnack: ['HN_PS_08'] },
            wednesday: { breakfast: [], morningSnack: ['HN_PS_01'], mainDishes: ['HN_TM_44'], stirFryDishes: ['HN_RX_03'], soupDishes: ['HN_CA_15'], desserts: ['HN_TR_01'], afternoonSnack: ['HN_PS_23'] },
            thursday: { breakfast: [], morningSnack: ['HN_PS_29'], mainDishes: ['HN_TM_45'], stirFryDishes: ['HN_RX_23'], soupDishes: ['HN_CA_06'], desserts: ['HN_TR_05'], afternoonSnack: ['HN_BX_04'] },
            friday: { breakfast: [], morningSnack: ['HN_PS_01'], mainDishes: ['HN_TM_41'], stirFryDishes: ['HN_RX_01'], soupDishes: ['HN_CA_04'], desserts: ['HN_TR_04'], afternoonSnack: ['HN_PS_21'] }
        }
    },
    {
        code: 'TPL_NHU_NHI_6_12_THANG',
        name: '7. Lớp Nhũ nhi 6 – 12 tháng (Bột & Cháo Rây Mịn · Không Muối · Không Mật ong)',
        targetAgeGroup: 'infant',
        dietaryRegime: 'gentle_digestion',
        season: 'all_year',
        region: 'all_regions',
        mealScheduleMode: 'full_boarding_breakfast',
        isDefault: true,
        legalCitationSummary: 'VBHN 01/VBHN-BGDĐT (Nhóm 6–12 tháng ~420–560 Kcal) & Khuyến nghị WHO không muối/mật ong <12m',
        description: 'Dành riêng cho lớp nhận trẻ 6–12 tháng: 100% sử dụng sữa công thức chuẩn độ tuổi và phô mai tách muối (không dùng sữa bò tươi, không mật ong, không hạt nguyên), kết cấu bột/cháo rây mịn.',
        nutritionGoalNote: 'Đạt ~480–560 Kcal/ngày · Kiểm soát Natri < 300mg, giàu Sắt & DHA cho giai đoạn ăn dặm.',
        plan: {
            monday: { breakfast: ['HN_NN_01'], morningSnack: ['HN_NN_17'], mainDishes: ['HN_NN_03'], stirFryDishes: [], soupDishes: [], desserts: ['HN_NN_20'], afternoonSnack: ['HN_NN_15'] },
            tuesday: { breakfast: ['HN_NN_02'], morningSnack: ['HN_NN_17'], mainDishes: ['HN_NN_04'], stirFryDishes: [], soupDishes: [], desserts: ['HN_NN_19'], afternoonSnack: ['HN_NN_16'] },
            wednesday: { breakfast: ['HN_NN_07'], morningSnack: ['HN_NN_17'], mainDishes: ['HN_NN_06'], stirFryDishes: [], soupDishes: [], desserts: ['HN_NN_20'], afternoonSnack: ['HN_NN_18'] },
            thursday: { breakfast: ['HN_NN_12'], morningSnack: ['HN_NN_17'], mainDishes: ['HN_NN_05'], stirFryDishes: [], soupDishes: [], desserts: ['HN_NN_19'], afternoonSnack: ['HN_NN_15'] },
            friday: { breakfast: ['HN_NN_09'], morningSnack: ['HN_NN_17'], mainDishes: ['HN_NN_08'], stirFryDishes: [], soupDishes: [], desserts: ['HN_NN_20'], afternoonSnack: ['HN_NN_16'] }
        }
    },
    {
        code: 'TPL_MIEN_BAC_CHUAN_VI',
        name: '8. Thực đơn Bản sắc Ẩm thực Miền Bắc (Phở, Bún riêu, Chả cá, Canh cua rau đay)',
        targetAgeGroup: 'preschool',
        dietaryRegime: 'balanced',
        season: 'all_year',
        region: 'north',
        mealScheduleMode: 'full_boarding_breakfast',
        isDefault: false,
        legalCitationSummary: 'QĐ 2195/QĐ-BGDĐT (Ngân hàng thực đơn cân bằng dinh dưỡng Miền Bắc) & VBHN 01/VBHN-BGDĐT',
        description: 'Tuyển chọn các món ăn thân thuộc với khẩu vị trẻ em miền Bắc từ Ngân hàng Bữa ăn Học đường: Phở gà Hà Nội, Bún mọc, Bún thang, Đậu phụ nhồi thịt sốt cà chua, Canh cua mồng tơi mướp hương.',
        nutritionGoalNote: 'Đạt ~860–940 Kcal/ngày · Giàu rau củ theo mùa đồng bằng Bắc Bộ, dễ mua nguyên liệu tươi mỗi sáng.',
        plan: {
            monday: { breakfast: ['HN_BS_08'], morningSnack: ['HN_PS_01'], mainDishes: ['HN_TM_09'], stirFryDishes: ['HN_RX_07'], soupDishes: ['HN_CA_07'], desserts: ['HN_TR_01'], afternoonSnack: ['HN_PS_05'] },
            tuesday: { breakfast: ['HN_BS_09'], morningSnack: ['HN_PS_03'], mainDishes: ['HN_TM_11'], stirFryDishes: ['HN_RX_03'], soupDishes: ['HN_CA_19'], desserts: ['HN_TR_02'], afternoonSnack: ['HN_PS_04'] },
            wednesday: { breakfast: ['HN_BS_13'], morningSnack: ['HN_PS_26'], mainDishes: ['HN_TM_13'], stirFryDishes: ['HN_RX_14'], soupDishes: ['HN_CA_18'], desserts: ['HN_TR_03'], afternoonSnack: ['HN_PS_08'] },
            thursday: { breakfast: ['HN_BS_02'], morningSnack: ['HN_PS_01'], mainDishes: ['HN_TM_14'], stirFryDishes: ['HN_RX_13'], soupDishes: ['HN_CA_17'], desserts: ['HN_TR_13'], afternoonSnack: ['HN_PS_10'] },
            friday: { breakfast: ['HN_BS_15'], morningSnack: ['HN_PS_29'], mainDishes: ['HN_TM_16'], stirFryDishes: ['HN_RX_11'], soupDishes: ['HN_CA_01'], desserts: ['HN_TR_20'], afternoonSnack: ['HN_BX_02'] }
        }
    },
    {
        code: 'TPL_MIEN_TRUNG_CHUAN_VI',
        name: '9. Thực đơn Bản sắc Ẩm thực Miền Trung (Mì Quảng, Bún bò không cay, Cá thu, Chè bắp)',
        targetAgeGroup: 'preschool',
        dietaryRegime: 'balanced',
        season: 'all_year',
        region: 'central',
        mealScheduleMode: 'full_boarding_breakfast',
        isDefault: false,
        legalCitationSummary: 'QĐ 2195/QĐ-BGDĐT (Ngân hàng thực đơn cân bằng dinh dưỡng Miền Trung) & VBHN 01/VBHN-BGDĐT',
        description: 'Phù hợp khẩu vị và nguồn thủy hải sản tươi dồi dào của các tỉnh miền Trung (loại bỏ hoàn toàn vị cay, giảm mặn): Bún bò Huế dầu gấc, Mì Quảng gà trứng cút, Cá thu sốt cà, Cá nục kho rục xương, Chè bắp Hội An.',
        nutritionGoalNote: 'Đạt ~850–940 Kcal/ngày · Giàu I-ốt, Omega-3 biển tự nhiên và nghệ tươi bảo vệ đường ruột.',
        plan: {
            monday: { breakfast: ['HN_BS_19'], morningSnack: ['HN_PS_01'], mainDishes: ['HN_TM_22'], stirFryDishes: ['HN_RX_15'], soupDishes: ['HN_CA_13'], desserts: ['HN_TR_01'], afternoonSnack: ['HN_PS_11'] },
            tuesday: { breakfast: ['HN_BS_18'], morningSnack: ['HN_PS_29'], mainDishes: ['HN_TM_23'], stirFryDishes: ['HN_RX_17'], soupDishes: ['HN_CA_20'], desserts: ['HN_TR_02'], afternoonSnack: ['HN_PS_06'] },
            wednesday: { breakfast: ['HN_BS_20'], morningSnack: ['HN_PS_02'], mainDishes: ['HN_TM_27'], stirFryDishes: ['HN_RX_06'], soupDishes: ['HN_CA_10'], desserts: ['HN_TR_06'], afternoonSnack: ['HN_PS_05'] },
            thursday: { breakfast: ['HN_BS_21'], morningSnack: ['HN_PS_01'], mainDishes: ['HN_TM_24'], stirFryDishes: ['HN_RX_01'], soupDishes: ['HN_CA_15'], desserts: ['HN_TR_03'], afternoonSnack: ['HN_PS_22'] },
            friday: { breakfast: ['HN_BS_22'], morningSnack: ['HN_PS_03'], mainDishes: ['HN_TM_21'], stirFryDishes: ['HN_RX_08'], soupDishes: ['HN_CA_03'], desserts: ['HN_TR_14'], afternoonSnack: ['HN_BX_03'] }
        }
    },
    {
        code: 'TPL_MIEN_NAM_CHUAN_VI',
        name: '10. Thực đơn Bản sắc Ẩm thực Miền Nam (Hủ tiếu, Cá basa kho tộ, Canh chua, Khoai mỡ)',
        targetAgeGroup: 'preschool',
        dietaryRegime: 'balanced',
        season: 'all_year',
        region: 'south',
        mealScheduleMode: 'full_boarding_breakfast',
        isDefault: false,
        legalCitationSummary: 'QĐ 2195/QĐ-BGDĐT (Ngân hàng thực đơn cân bằng dinh dưỡng Miền Nam) & VBHN 01/VBHN-BGDĐT',
        description: 'Gần gũi khẩu vị các tỉnh phía Nam & ĐBSCL (kiểm soát đường vừa phải): Hủ tiếu Nam Vang, Bánh canh sườn, Thịt kho trứng cút nước dừa, Cá basa phi lê kho tộ, Canh khoai mỡ tím, Sinh tố bơ – xoài cát.',
        nutritionGoalNote: 'Đạt ~870–950 Kcal/ngày · Tận dụng nguồn cá đồng không xương và trái cây nhiệt đới tươi chín.',
        plan: {
            monday: { breakfast: ['HN_BS_24'], morningSnack: ['HN_PS_24'], mainDishes: ['HN_TM_29'], stirFryDishes: ['HN_RX_12'], soupDishes: ['HN_CA_08'], desserts: ['HN_TR_05'], afternoonSnack: ['HN_PS_13'] },
            tuesday: { breakfast: ['HN_BS_28'], morningSnack: ['HN_PS_31'], mainDishes: ['HN_TM_30'], stirFryDishes: ['HN_RX_19'], soupDishes: ['HN_CA_12'], desserts: ['HN_TR_10'], afternoonSnack: ['HN_PS_17'] },
            wednesday: { breakfast: ['HN_BS_25'], morningSnack: ['HN_PS_02'], mainDishes: ['HN_TM_33'], stirFryDishes: ['HN_RX_20'], soupDishes: ['HN_CA_09'], desserts: ['HN_TR_06'], afternoonSnack: ['HN_PS_12'] },
            thursday: { breakfast: ['HN_BS_26'], morningSnack: ['HN_PS_01'], mainDishes: ['HN_TM_34'], stirFryDishes: ['HN_RX_01'], soupDishes: ['HN_CA_24'], desserts: ['HN_TR_08'], afternoonSnack: ['HN_PS_18'] },
            friday: { breakfast: ['HN_BS_27'], morningSnack: ['HN_PS_25'], mainDishes: ['HN_TM_36'], stirFryDishes: ['HN_RX_28'], soupDishes: ['HN_CA_01'], desserts: ['HN_TR_09'], afternoonSnack: ['HN_PS_14'] }
        }
    },
    {
        code: 'TPL_HO_TRO_SUY_DINH_DUONG',
        name: '11. Thực đơn Chuyên biệt Phục hồi Trẻ Nhẹ cân / Thấp còi (Đậm độ Năng lượng Cao)',
        targetAgeGroup: 'all',
        dietaryRegime: 'underweight_boost',
        season: 'all_year',
        region: 'all_regions',
        mealScheduleMode: 'full_boarding_breakfast',
        isDefault: false,
        legalCitationSummary: 'Hướng dẫn Phòng chống Suy dinh dưỡng Trẻ em dưới 5 tuổi — Viện Dinh dưỡng (Bộ Y tế)',
        description: 'Tăng đậm độ Kcal trên cùng thể tích bát ăn (không bắt trẻ ăn quá no gây nôn trớ) nhờ bổ sung cá hồi, thịt bò, chim câu, phô mai, bơ sáp, dầu gấc/ô liu và sữa.',
        nutritionGoalNote: 'Đạt ~920–1.030 Kcal/ngày · Giàu Kẽm sinh học kích thích thèm ăn tự nhiên và đạm giá trị sinh học cao.',
        plan: {
            monday: { breakfast: ['HN_BS_03'], morningSnack: ['HN_PS_01'], mainDishes: ['HN_TM_04'], stirFryDishes: ['HN_RX_05'], soupDishes: ['HN_CA_03'], desserts: ['HN_TR_18'], afternoonSnack: ['HN_PS_08'] },
            tuesday: { breakfast: ['HN_BS_13'], morningSnack: ['HN_PS_03'], mainDishes: ['HN_TM_06'], stirFryDishes: ['HN_RX_18'], soupDishes: ['HN_CA_01'], desserts: ['HN_TR_05'], afternoonSnack: ['HN_PS_17'] },
            wednesday: { breakfast: ['HN_BS_34'], morningSnack: ['HN_PS_02'], mainDishes: ['HN_TM_20'], stirFryDishes: ['HN_RX_01'], soupDishes: ['HN_CA_12'], desserts: ['HN_TR_03'], afternoonSnack: ['HN_PS_04'] },
            thursday: { breakfast: ['HN_BS_30'], morningSnack: ['HN_PS_01'], mainDishes: ['HN_TM_03'], stirFryDishes: ['HN_RX_28'], soupDishes: ['HN_CA_16'], desserts: ['HN_TR_01'], afternoonSnack: ['HN_PS_21'] },
            friday: { breakfast: ['HN_BS_25'], morningSnack: ['HN_PS_29'], mainDishes: ['HN_TM_40'], stirFryDishes: ['HN_RX_02'], soupDishes: ['HN_CA_30'], desserts: ['HN_TR_02'], afternoonSnack: ['HN_BX_04'] }
        }
    },
    {
        code: 'TPL_AN_TOAN_DA_DI_UNG',
        name: '12. Thực đơn Khay Thay thế (Không Hải sản · Không Sữa bò · Không Trứng · Không Hạt cây)',
        targetAgeGroup: 'all',
        dietaryRegime: 'gentle_digestion',
        season: 'all_year',
        region: 'all_regions',
        mealScheduleMode: 'full_boarding_breakfast',
        isDefault: false,
        legalCitationSummary: 'TTLT 13/2016/TTLT-BYT-BGDĐT (Quản lý an toàn thực phẩm & cơ địa dị ứng học đường)',
        description: 'Thực đơn mẫu cứu cánh cho Bếp trưởng khi tách khay ăn riêng cho các bé có cơ địa dị ứng phức hợp (dị ứng đạm sữa bò, tôm cua, cá, trứng, lạc/hạt cây) mà vẫn đảm bảo đủ Kcal, Sắt và Canxi thực vật.',
        nutritionGoalNote: 'Đạt ~780–860 Kcal/ngày · Loại trừ hoàn toàn Sữa bò, Trứng, Giáp xác, Cá, Đậu phộng & Hạt cây.',
        plan: {
            monday: { breakfast: ['HN_BS_01'], morningSnack: ['HN_PS_27'], mainDishes: ['HN_TM_01'], stirFryDishes: ['HN_RX_01'], soupDishes: ['HN_CA_01'], desserts: ['HN_TR_01'], afternoonSnack: ['HN_PS_05'] },
            tuesday: { breakfast: ['HN_BS_32'], morningSnack: ['HN_PS_03'], mainDishes: ['HN_TM_04'], stirFryDishes: ['HN_RX_23'], soupDishes: ['HN_CA_19'], desserts: ['HN_TR_02'], afternoonSnack: ['HN_PS_15'] },
            wednesday: { breakfast: ['HN_BS_33'], morningSnack: ['HN_PS_28'], mainDishes: ['HN_TM_10'], stirFryDishes: ['HN_RX_07'], soupDishes: ['HN_CA_15'], desserts: ['HN_TR_05'], afternoonSnack: ['HN_PS_19'] },
            thursday: { breakfast: ['HN_BS_12'], morningSnack: ['HN_PS_29'], mainDishes: ['HN_TM_09'], stirFryDishes: ['HN_RX_15'], soupDishes: ['HN_CA_12'], desserts: ['HN_TR_06'], afternoonSnack: ['HN_PS_10'] },
            friday: { breakfast: ['HN_BS_16'], morningSnack: ['HN_PS_27'], mainDishes: ['HN_TM_50'], stirFryDishes: ['HN_RX_25'], soupDishes: ['HN_CA_28'], desserts: ['HN_TR_08'], afternoonSnack: ['HN_PS_05'] }
        }
    }
];

module.exports = {
    VIETNAM_MENU_TEMPLATES
};

