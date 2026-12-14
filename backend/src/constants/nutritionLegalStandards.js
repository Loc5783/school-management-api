'use strict';

/**
 * @fileoverview Danh mục Văn bản Quy phạm Pháp luật, Tiêu chuẩn Quốc gia và Định mức Dinh dưỡng Mầm non Việt Nam.
 *
 * Dùng làm nguồn tham chiếu pháp lý chuẩn thanh tra thống nhất cho toàn bộ phân hệ Dinh dưỡng & Bếp ăn bán trú:
 * 1. Định mức năng lượng Kcal & tỷ lệ các chất sinh năng lượng P – L – G theo 2 chế độ tổ chức bữa ăn tại trường:
 *    - `standard_moet`: Khung chuẩn Công lập theo Văn bản hợp nhất số `01/VBHN-BGDĐT` & Thông tư `51/2020/TT-BGDĐT`
 *      (Mẫu giáo: 1 bữa chính + 1 bữa phụ = 50–55% nhu cầu ngày = 615–726 Kcal; Nhà trẻ 12–36m: 2 bữa chính + 1 bữa phụ = 60–70% = 600–651 Kcal;
 *       Nhà trẻ 6–12m: 60–70% = 420–490 Kcal).
 *    - `full_boarding_breakfast`: Khung Bán trú cả ngày có thêm Bữa sáng + Sữa tại trường (phổ biến tại trường tư thục / chất lượng cao),
 *      cộng thêm định mức Bữa sáng (20–25% nhu cầu cả ngày theo hướng dẫn phân bổ bữa ăn của Viện Dinh dưỡng Quốc gia – Bộ Y tế & QĐ 2195/QĐ-BGDĐT),
 *      đạt 70–80% tổng nhu cầu năng lượng cả ngày.
 * 2. Nhu cầu khuyến nghị vi chất dinh dưỡng hằng ngày (Canxi, Sắt, Kẽm, Vitamin A, D, C, Chất xơ & Giới hạn Natri/Muối)
 *    theo Thông tư `43/2014/TT-BYT`, Quyết định `2824/QĐ-BYT` và Bảng Nhu cầu Dinh dưỡng Khuyến nghị cho Người Việt Nam (Bộ Y tế – Viện Dinh dưỡng, 2016).
 * 3. Căn cứ Bảng Thành phần Thực phẩm Việt Nam (Viện Dinh dưỡng – Bộ Y tế, NXB Y học 2007 & cập nhật 2017) cho hàm lượng dinh dưỡng
 *    trên 100g phần ăn được và Tỷ lệ thải bỏ (`refusePct %`) khi quy đổi lượng thực phẩm mua thực tế đi chợ.
 * 4. Quy định Kiểm thực 3 bước & Lưu mẫu thức ăn 24 giờ theo Quyết định `1246/QĐ-BYT` ngày 31/03/2017 của Bộ Y tế.
 */

const NUTRITION_LEGAL_DOCUMENTS = [
    {
        code: 'VBHN_01_2021_BGDDT',
        documentNumber: '01/VBHN-BGDĐT',
        documentType: 'Văn bản hợp nhất Thông tư',
        issuingAuthority: 'Bộ Giáo dục và Đào tạo',
        issuedDate: '2021-04-13',
        effectiveStatus: 'Đang có hiệu lực thi hành',
        shortTitle: 'VBHN 01/VBHN-BGDĐT (Chương trình Giáo dục Mầm non)',
        fullTitle: 'Văn bản hợp nhất số 01/VBHN-BGDĐT hợp nhất Thông tư ban hành Chương trình Giáo dục mầm non (17/2009/TT-BGDĐT, 28/2016/TT-BGDĐT, 51/2020/TT-BGDĐT)',
        scopeApplied: 'Quy định bắt buộc về chế độ sinh hoạt, số bữa ăn, nhu cầu năng lượng khuyến nghị tại trường và cơ cấu tỷ lệ chất sinh năng lượng Đạm (P) – Béo (L) – Tinh bột (G) cho trẻ Nhà trẻ (6–36 tháng) và Mẫu giáo (3–6 tuổi).',
        keyProvisions: [
            'Nhà trẻ 6–12 tháng: Nhu cầu cả ngày 600–700 Kcal; tại trường cung cấp 60–70% (~420–490 Kcal) gồm 2 bữa bột/cháo + 1 bữa phụ + sữa.',
            'Nhà trẻ 12–36 tháng: Nhu cầu cả ngày 930–1.000 Kcal; tại trường cung cấp 60–70% (600–651 Kcal) gồm 2 bữa chính + 1 bữa phụ; tỷ lệ P 13–20%, L 30–40%, G 47–50%.',
            'Mẫu giáo 3–6 tuổi (36–72 tháng): Nhu cầu cả ngày 1.230–1.320 Kcal; tại trường cung cấp 50–55% (615–726 Kcal cho 1 bữa chính + 1 bữa phụ); tỷ lệ P 13–20%, L 25–35%, G 52–60%.'
        ]
    },
    {
        code: 'TT_51_2020_BGDDT',
        documentNumber: '51/2020/TT-BGDĐT',
        documentType: 'Thông tư',
        issuingAuthority: 'Bộ trưởng Bộ Giáo dục và Đào tạo',
        issuedDate: '2020-12-31',
        effectiveStatus: 'Đang có hiệu lực (từ 31/03/2021)',
        shortTitle: 'Thông tư 51/2020/TT-BGDĐT (Chuẩn dinh dưỡng Mẫu giáo & Nhà trẻ)',
        fullTitle: 'Thông tư số 51/2020/TT-BGDĐT sửa đổi, bổ sung một số nội dung của Chương trình Giáo dục mầm non',
        scopeApplied: 'Chuẩn hóa nhu cầu năng lượng tại trường cho trẻ mẫu giáo (615–726 Kcal/ngày), tỷ lệ cân đối P:L:G và lượng nước uống khuyến nghị 1.6–2.0 lít/trẻ/ngày (kể cả trong thức ăn).',
        keyProvisions: [
            'Bữa trưa chính cung cấp 30–35% năng lượng cả ngày; bữa phụ cung cấp 15–20% năng lượng cả ngày.',
            'Cân đối nguồn đạm động vật và thực vật, đa dạng tối thiểu 4 nhóm thực phẩm trong mỗi bữa chính.'
        ]
    },
    {
        code: 'QD_2195_2022_BGDDT',
        documentNumber: '2195/QĐ-BGDĐT',
        documentType: 'Quyết định',
        issuingAuthority: 'Bộ Giáo dục và Đào tạo',
        issuedDate: '2022-08-10',
        effectiveStatus: 'Đang có hiệu lực áp dụng',
        shortTitle: 'Quyết định 2195/QĐ-BGDĐT (Tổ chức Bữa ăn Học đường)',
        fullTitle: 'Quyết định số 2195/QĐ-BGDĐT phê duyệt Hướng dẫn công tác tổ chức bữa ăn học đường kết hợp tăng cường hoạt động thể lực cho trẻ em, học sinh trong các cơ sở giáo dục mầm non và tiểu học',
        scopeApplied: 'Nguyên tắc xây dựng thực đơn tuần không lặp món, đa dạng thực phẩm theo mùa 3 miền, kiểm soát muối/đường tự do và phối hợp thực đơn cân bằng dinh dưỡng.',
        keyProvisions: [
            'Mỗi ngày phối hợp ít nhất 10–15 loại thực phẩm từ đủ 4 nhóm chất dinh dưỡng.',
            'Hạn chế thực phẩm chế biến sẵn nhiều muối/đường; nếu tổ chức thêm bữa sáng tại trường cần phân bổ thêm 20–25% nhu cầu năng lượng cả ngày.'
        ]
    },
    {
        code: 'BANG_TPTP_VN_2017_BYT',
        documentNumber: 'BTP-VDD-2007/2017',
        documentType: 'Tài liệu chuyên môn chuẩn Quốc gia',
        issuingAuthority: 'Viện Dinh dưỡng Quốc gia – Bộ Y tế (NXB Y học)',
        issuedDate: '2017-01-01',
        effectiveStatus: 'Chuẩn tra cứu Quốc gia hiện hành',
        shortTitle: 'Bảng Thành phần Thực phẩm Việt Nam (Bộ Y tế – Viện Dinh dưỡng, 2017)',
        fullTitle: 'Bảng Thành phần Thực phẩm Việt Nam (Vietnamese Food Composition Table – Viện Dinh dưỡng, Bộ Y tế, xuất bản 2007 & cập nhật 2017)',
        scopeApplied: 'Căn cứ gốc để tính toán Năng lượng (Kcal), Đạm (P), Béo (L), Bột đường (G), Chất xơ, Vi chất (Canxi, Sắt, Kẽm, Vitamin A, C, D, Natri) trên 100g phần ăn được và Tỷ lệ thải bỏ (%) khi đi chợ.',
        keyProvisions: [
            'Mọi chỉ số dinh dưỡng được tính trên 100g thực phẩm sạch ăn được (Net edible weight).',
            'Khối lượng mua chợ thực tế (Gross weight) = Khối lượng ăn được / (1 - Tỷ lệ thải bỏ % / 100).'
        ]
    },
    {
        code: 'RDA_VN_BYT_TT43_2016',
        documentNumber: '43/2014/TT-BYT & QĐ 2824/QĐ-BYT (Cập nhật 2016)',
        documentType: 'Thông tư & Quyết định Bộ Y tế',
        issuingAuthority: 'Bộ Y tế – Viện Dinh dưỡng Quốc gia',
        issuedDate: '2016-06-01',
        effectiveStatus: 'Đang áp dụng chuyên môn Quốc gia',
        shortTitle: 'Nhu cầu Dinh dưỡng Khuyến nghị cho Người Việt Nam (Bộ Y tế)',
        fullTitle: 'Bảng Nhu cầu Dinh dưỡng Khuyến nghị cho Người Việt Nam (Phụ lục Thông tư 43/2014/TT-BYT, Quyết định 2824/QĐ-BYT & Ấn bản Viện Dinh dưỡng – Bộ Y tế 2016)',
        scopeApplied: 'Định mức nhu cầu khuyến nghị hằng ngày (RNI) về Canxi, Sắt, Kẽm, Vitamin A, Vitamin D, Vitamin C và Chất xơ theo từng lứa tuổi trẻ em Việt Nam.',
        keyProvisions: [
            'Trẻ 1–3 tuổi (cả ngày): Canxi 500 mg, Sắt 7.7 mg (khẩu phần hấp thu trung bình 10%), Kẽm 4.1 mg, Vitamin A 400 mcg, Vitamin D 5 mcg (200 IU), Vitamin C 30 mg.',
            'Trẻ 4–6 tuổi (cả ngày): Canxi 600 mg, Sắt 8.4 mg (khẩu phần hấp thu trung bình 10%), Kẽm 5.1 mg, Vitamin A 450 mcg, Vitamin D 5 mcg (200 IU), Vitamin C 30 mg.'
        ]
    },
    {
        code: 'QD_1246_2017_BYT',
        documentNumber: '1246/QĐ-BYT',
        documentType: 'Quyết định',
        issuingAuthority: 'Bộ Y tế',
        issuedDate: '2017-03-31',
        effectiveStatus: 'Đang có hiệu lực bắt buộc',
        shortTitle: 'Quyết định 1246/QĐ-BYT (Kiểm thực 3 bước & Lưu mẫu 24h)',
        fullTitle: 'Quyết định số 1246/QĐ-BYT về việc ban hành Hướng dẫn thực hiện chế độ kiểm thực ba bước và lưu mẫu thức ăn đối với cơ sở kinh doanh dịch vụ ăn uống',
        scopeApplied: 'Quy trình kiểm soát an toàn thực phẩm bắt buộc tại bếp ăn bán trú trường mầm non (từ 30 suất ăn trở lên).',
        keyProvisions: [
            'Kiểm thực đủ 3 bước: (1) Trước khi chế biến nguyên liệu sống, (2) Trong quá trình chế biến nấu chín, (3) Trước khi chia suất cho trẻ ăn.',
            'Lưu mẫu bắt buộc từng món: Thức ăn đặc/khô tối thiểu >= 100g; Thức ăn lỏng/canh/sữa tối thiểu >= 150ml; bảo quản tủ lạnh riêng 2°C – 8°C tối thiểu đủ 24 giờ kèm tem niêm phong.'
        ]
    },
    {
        code: 'TTLT_13_2016_BYT_BGDDT',
        documentNumber: '13/2016/TTLT-BYT-BGDĐT',
        documentType: 'Thông tư liên tịch',
        issuingAuthority: 'Bộ Y tế – Bộ Giáo dục và Đào tạo',
        issuedDate: '2016-05-12',
        effectiveStatus: 'Đang có hiệu lực thi hành',
        shortTitle: 'TTLT 13/2016/TTLT-BYT-BGDĐT (Y tế & VSATTP Trường học)',
        fullTitle: 'Thông tư liên tịch số 13/2016/TTLT-BYT-BGDĐT quy định về công tác y tế trường học',
        scopeApplied: 'Quy chuẩn bếp ăn một chiều, nguồn nước ăn uống, khám sức khỏe nhân viên cấp dưỡng và theo dõi tình trạng dinh dưỡng – dị ứng thực phẩm học sinh.',
        keyProvisions: [
            'Bếp ăn trường học phải thiết kế theo nguyên tắc một chiều (khu tiếp nhận sống -> sơ chế -> chế biến chín -> chia suất), không để nhiễm chéo sống – chín.',
            'Theo dõi cân nặng, chiều cao định kỳ và quản lý chặt danh sách học sinh có cơ địa dị ứng thực phẩm.'
        ]
    },
    {
        code: 'WHO_NIN_CHILD_SODIUM_SAFETY',
        documentNumber: 'WHO-2012/2023 & Khuyến nghị VDD',
        documentType: 'Khuyến nghị Y khoa Quốc tế & Viện Dinh dưỡng',
        issuingAuthority: 'Tổ chức Y tế Thế giới (WHO) & Viện Dinh dưỡng Quốc gia',
        issuedDate: '2023-01-01',
        effectiveStatus: 'Khuyến nghị lâm sàng Nhi khoa',
        shortTitle: 'Khuyến nghị WHO & Viện Dinh dưỡng (Muối Natri, Đường & Phòng Botulism)',
        fullTitle: 'Khuyến nghị của WHO & Viện Dinh dưỡng Quốc gia về kiểm soát Natri (muối), Đường tự do và phòng ngừa ngộ độc/hóc nghẹn ở trẻ dưới 6 tuổi',
        scopeApplied: 'Kiểm soát lượng Natri/muối nêm trong món ăn trẻ nhỏ, chống ngộ độc Clostridium botulinum từ mật ong ở trẻ <12 tháng và phòng dị vật đường thở.',
        keyProvisions: [
            'Trẻ dưới 12 tháng: Không nêm muối/nước mắm công nghiệp vào bột cháo và tuyệt đối không dùng mật ong.',
            'Trẻ 1–3 tuổi: Tổng Natri tại trường khuyến nghị < 650 mg/ngày; Trẻ 3–6 tuổi: Tổng Natri tại trường khuyến nghị < 850 mg/ngày (nêm nhạt bảo vệ thận).'
        ]
    },
    {
        code: 'QD_3958_2025_BYT',
        documentNumber: '3958/QĐ-BYT',
        documentType: 'Quyết định',
        issuingAuthority: 'Bộ Y tế',
        issuedDate: '2025-12-25',
        effectiveStatus: 'Chưa đối chiếu văn bản gốc',
        shortTitle: 'Quyết định 3958/QĐ-BYT (Hướng dẫn dinh dưỡng đối với bữa ăn học đường)',
        fullTitle: 'Quyết định số 3958/QĐ-BYT ngày 25/12/2025 của Bộ Y tế về việc ban hành Hướng dẫn dinh dưỡng đối với bữa ăn học đường',
        sourceUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2026/05/26/q_3958qbyt_huong_dan_dinh_duong_bua_an_hoc_uong.pdf',
        scopeApplied: 'Ghi nhận thông tin ban hành từ nguồn công bố của Viện Dinh dưỡng / Bộ Y tế; chưa đối chiếu chi tiết toàn văn phụ lục để áp số liệu vào thư viện mầm non.',
        keyProvisions: []
    },
    {
        code: 'QD_4280_2022_BGDDT',
        documentNumber: '4280/QĐ-BGDĐT',
        documentType: 'Quyết định',
        issuingAuthority: 'Bộ Giáo dục và Đào tạo',
        issuedDate: '2022-12-14',
        effectiveStatus: 'Chưa đối chiếu văn bản gốc',
        shortTitle: 'Quyết định 4280/QĐ-BGDĐT (Hướng dẫn bữa ăn học đường cấp THCS)',
        fullTitle: 'Quyết định số 4280/QĐ-BGDĐT ngày 14/12/2022 của Bộ trưởng Bộ Giáo dục và Đào tạo về việc phê duyệt Hướng dẫn công tác tổ chức bữa ăn học đường kết hợp với tăng cường hoạt động thể lực cho học sinh trung học cơ sở',
        sourceUrl: 'https://www.haiphong.edu.vn/he-thong-van-ban/bo-gddt-ban-hanh-quyet-dinh-ve-viec-phe-duyet-huong-dan-cong-tac-to-chuc-bua-an/vbctmb/7634/3134',
        scopeApplied: 'Ghi nhận thông tin ban hành phục vụ tra cứu liên cấp (THCS); chưa đối chiếu toàn văn bản gốc và chưa nạp định mức THCS vào hệ thống mầm non.',
        keyProvisions: []
    }
];

const NUTRITION_DATASET_METADATA = {
    version: '2017.1-VDD-BTP',
    effectiveDate: '2017-01-01',
    sourceReference: 'Bảng Thành phần Thực phẩm Việt Nam (Viện Dinh dưỡng – Bộ Y tế, 2007 & cập nhật 2017); định mức mầm non theo VBHN 01/VBHN-BGDĐT & TT 51/2020/TT-BGDĐT',
    supportedAgeScope: 'Mầm non (6 tháng – 6 tuổi: Nhũ nhi, Nhà trẻ, Mẫu giáo)',
    notes: 'Số liệu thành phần dinh dưỡng trong catalog giữ nguyên theo Bảng TPTP Việt Nam 2007/2017, chưa thay đổi theo QĐ 3958/QĐ-BYT.'
};

const LEGAL_DOCUMENT_BY_CODE = Object.fromEntries(
    NUTRITION_LEGAL_DOCUMENTS.map((doc) => [doc.code, doc])
);

/**
 * Hai chế độ khung bữa ăn bán trú hợp chuẩn pháp lý Việt Nam:
 * 1. `standard_moet`: Chuẩn tối thiểu tại Văn bản hợp nhất `01/VBHN-BGDĐT` & Thông tư `51/2020/TT-BGDĐT` (không tính bữa sáng tại trường).
 * 2. `full_boarding_breakfast`: Bán trú cả ngày có tổ chức ăn Sáng + Phụ sáng + Trưa + Xế/Sữa tại trường (70–80% nhu cầu cả ngày).
 */
const MEAL_SCHEDULE_MODES = {
    standard_moet: {
        key: 'standard_moet',
        label: 'Khung Chuẩn Bộ GD&ĐT (Trưa + Bữa phụ · 50–70% nhu cầu ngày)',
        shortLabel: 'Chuẩn 01/VBHN-BGDĐT (Không ăn sáng)',
        legalCitation: 'Văn bản hợp nhất số 01/VBHN-BGDĐT (13/04/2021) & Thông tư 51/2020/TT-BGDĐT',
        description: 'Áp dụng cho trường công lập hoặc cơ sở trẻ ăn sáng tại nhà: Mẫu giáo 1 bữa chính + 1 bữa phụ (50–55% Kcal ngày = 615–726 Kcal); Nhà trẻ 2 bữa chính + 1 bữa phụ (60–70% Kcal ngày = 600–651 Kcal).',
        standardsByAge: {
            infant: {
                key: 'infant',
                label: 'Nhũ nhi / Nhà trẻ nhỏ (6 – 12 tháng)',
                shortLabel: '6–12 tháng (Chuẩn Bộ)',
                fullDayCaloriesRange: [600, 700],
                schoolSharePctRange: [60, 70],
                minCalories: 420,
                maxCalories: 490,
                targetCalories: 450,
                proteinPctRange: [13, 20],
                fatPctRange: [30, 40],
                carbsPctRange: [47, 50],
                mealsStructure: '2 bữa bột/cháo + 1 bữa phụ + sữa theo độ tuổi',
                legalCitation: 'Mục Chế độ sinh hoạt Nhà trẻ — VBHN 01/VBHN-BGDĐT & QĐ 2824/QĐ-BYT',
                micronutrientTargets: {
                    calciumMg: 260,
                    ironMg: 5.5,
                    zincMg: 2.6,
                    vitaminAMcg: 260,
                    vitaminCMg: 18,
                    vitaminDMcg: 3.2,
                    fiberG: 3,
                    maxSodiumMg: 320
                }
            },
            nursery: {
                key: 'nursery',
                label: 'Khối Nhà trẻ (12 – 36 tháng)',
                shortLabel: 'Nhà trẻ 12–36m (Chuẩn Bộ)',
                fullDayCaloriesRange: [930, 1000],
                schoolSharePctRange: [60, 70],
                minCalories: 600,
                maxCalories: 651,
                targetCalories: 625,
                proteinPctRange: [13, 20],
                fatPctRange: [30, 40],
                carbsPctRange: [47, 50],
                mealsStructure: '2 bữa chính (trưa 30–35%, chiều 25–30%) + 1 bữa phụ (5–10%)',
                legalCitation: 'Phần II Chương trình Giáo dục Nhà trẻ — VBHN 01/VBHN-BGDĐT',
                micronutrientTargets: {
                    calciumMg: 325,
                    ironMg: 5.0,
                    zincMg: 2.7,
                    vitaminAMcg: 260,
                    vitaminCMg: 20,
                    vitaminDMcg: 3.2,
                    fiberG: 6,
                    maxSodiumMg: 600
                }
            },
            preschool: {
                key: 'preschool',
                label: 'Khối Mẫu giáo (3 – 6 tuổi / 36 – 72 tháng)',
                shortLabel: 'Mẫu giáo 3–6t (Chuẩn Bộ)',
                fullDayCaloriesRange: [1230, 1320],
                schoolSharePctRange: [50, 55],
                minCalories: 615,
                maxCalories: 726,
                targetCalories: 675,
                proteinPctRange: [13, 20],
                fatPctRange: [25, 35],
                carbsPctRange: [52, 60],
                mealsStructure: '1 bữa chính trưa (30–35%) + 1 bữa phụ chiều (15–20%)',
                legalCitation: 'Thông tư 51/2020/TT-BGDĐT & Phần III VBHN 01/VBHN-BGDĐT',
                micronutrientTargets: {
                    calciumMg: 330,
                    ironMg: 4.5,
                    zincMg: 2.8,
                    vitaminAMcg: 245,
                    vitaminCMg: 18,
                    vitaminDMcg: 2.8,
                    fiberG: 8,
                    maxSodiumMg: 750
                }
            },
            all: {
                key: 'all',
                label: 'Toàn trường — Khung Chuẩn Bộ GD&ĐT (Trưa + Phụ)',
                shortLabel: 'Toàn trường (Chuẩn Bộ)',
                fullDayCaloriesRange: [930, 1320],
                schoolSharePctRange: [50, 70],
                minCalories: 600,
                maxCalories: 726,
                targetCalories: 665,
                proteinPctRange: [13, 20],
                fatPctRange: [25, 38],
                carbsPctRange: [47, 60],
                mealsStructure: 'Khung bữa trưa + bữa phụ chuẩn VBHN 01/VBHN-BGDĐT',
                legalCitation: 'VBHN 01/VBHN-BGDĐT & Thông tư 51/2020/TT-BGDĐT',
                micronutrientTargets: {
                    calciumMg: 325,
                    ironMg: 4.8,
                    zincMg: 2.8,
                    vitaminAMcg: 250,
                    vitaminCMg: 18,
                    vitaminDMcg: 3.0,
                    fiberG: 7,
                    maxSodiumMg: 700
                }
            }
        }
    },
    full_boarding_breakfast: {
        key: 'full_boarding_breakfast',
        label: 'Khung Bán trú Cả ngày (Có Bữa Sáng + Phụ sáng + Trưa + Xế · 70–80% nhu cầu ngày)',
        shortLabel: 'Bán trú cả ngày (Có ăn sáng)',
        legalCitation: 'VBHN 01/VBHN-BGDĐT + Phân bổ bữa sáng 20–25% theo Viện Dinh dưỡng (Bộ Y tế) & QĐ 2195/QĐ-BGDĐT',
        description: 'Áp dụng cho trường tư thục / bán trú cả ngày tổ chức đủ Bữa sáng + Phụ sáng (9h) + Bữa trưa + Bữa xế & Sữa tại trường, đáp ứng 70–80% tổng nhu cầu năng lượng cả ngày của trẻ.',
        standardsByAge: {
            infant: {
                key: 'infant',
                label: 'Lớp Mầm Cháo / Nhũ nhi (6 – 18 tháng · Có ăn sáng)',
                shortLabel: 'Mầm cháo 6–18m (Cả ngày)',
                fullDayCaloriesRange: [650, 820],
                schoolSharePctRange: [70, 80],
                minCalories: 480,
                maxCalories: 640,
                targetCalories: 560,
                proteinPctRange: [13, 20],
                fatPctRange: [32, 42],
                carbsPctRange: [45, 52],
                mealsStructure: 'Sáng cháo/bột + Phụ sáng sữa + Trưa cháo rây + Xế chiều mềm',
                legalCitation: 'VBHN 01/VBHN-BGDĐT + Bảng RDA Bộ Y tế (TT 43/2014/TT-BYT)',
                micronutrientTargets: {
                    calciumMg: 350,
                    ironMg: 6.2,
                    zincMg: 3.0,
                    vitaminAMcg: 300,
                    vitaminCMg: 22,
                    vitaminDMcg: 3.8,
                    fiberG: 4,
                    maxSodiumMg: 380
                }
            },
            nursery: {
                key: 'nursery',
                label: 'Khối Nhà trẻ (18 – 36 tháng · Có ăn sáng)',
                shortLabel: 'Nhà trẻ 18–36m (Cả ngày)',
                fullDayCaloriesRange: [930, 1000],
                schoolSharePctRange: [70, 80],
                minCalories: 650,
                maxCalories: 800,
                targetCalories: 725,
                proteinPctRange: [13, 20],
                fatPctRange: [30, 40],
                carbsPctRange: [47, 55],
                mealsStructure: 'Bữa sáng (20%) + Phụ sáng (5–10%) + Bữa trưa (30–35%) + Bữa xế (15–20%)',
                legalCitation: 'VBHN 01/VBHN-BGDĐT + Khuyến nghị phân bổ bữa ăn Viện Dinh dưỡng (Bộ Y tế)',
                micronutrientTargets: {
                    calciumMg: 380,
                    ironMg: 5.8,
                    zincMg: 3.2,
                    vitaminAMcg: 310,
                    vitaminCMg: 24,
                    vitaminDMcg: 3.8,
                    fiberG: 8,
                    maxSodiumMg: 680
                }
            },
            preschool: {
                key: 'preschool',
                label: 'Khối Mẫu giáo (3 – 6 tuổi · Có ăn sáng)',
                shortLabel: 'Mẫu giáo 3–6t (Cả ngày)',
                fullDayCaloriesRange: [1230, 1320],
                schoolSharePctRange: [70, 80],
                minCalories: 840,
                maxCalories: 1056,
                targetCalories: 930,
                proteinPctRange: [13, 20],
                fatPctRange: [25, 35],
                carbsPctRange: [52, 60],
                mealsStructure: 'Bữa sáng (20–25%) + Phụ sáng (5–8%) + Bữa trưa (30–35%) + Bữa xế & Sữa (15%)',
                legalCitation: 'TT 51/2020/TT-BGDĐT (01/VBHN-BGDĐT) + QĐ 2195/QĐ-BGDĐT & Bảng RDA Bộ Y tế',
                micronutrientTargets: {
                    calciumMg: 450,
                    ironMg: 6.3,
                    zincMg: 3.8,
                    vitaminAMcg: 340,
                    vitaminCMg: 24,
                    vitaminDMcg: 3.8,
                    fiberG: 10,
                    maxSodiumMg: 850
                }
            },
            all: {
                key: 'all',
                label: 'Toàn trường Bán trú Cả ngày (Có ăn sáng)',
                shortLabel: 'Toàn trường (Có ăn sáng)',
                fullDayCaloriesRange: [930, 1320],
                schoolSharePctRange: [70, 80],
                minCalories: 680,
                maxCalories: 1020,
                targetCalories: 840,
                proteinPctRange: [13, 20],
                fatPctRange: [25, 38],
                carbsPctRange: [48, 60],
                mealsStructure: 'Đầy đủ Bữa sáng + Phụ sáng + Trưa (Mặn, Xào, Canh, Tráng miệng) + Xế chiều',
                legalCitation: 'VBHN 01/VBHN-BGDĐT + QĐ 2195/QĐ-BGDĐT & Bảng RDA Bộ Y tế 2016',
                micronutrientTargets: {
                    calciumMg: 420,
                    ironMg: 6.0,
                    zincMg: 3.5,
                    vitaminAMcg: 325,
                    vitaminCMg: 24,
                    vitaminDMcg: 3.8,
                    fiberG: 9,
                    maxSodiumMg: 800
                }
            }
        }
    }
};

/**
 * Lấy định mức dinh dưỡng chuẩn pháp lý theo nhóm tuổi và chế độ khung bữa ăn.
 */
const resolveNutritionStandard = (ageGroup = 'preschool', mealScheduleMode = 'full_boarding_breakfast') => {
    const normalizedMode = MEAL_SCHEDULE_MODES[mealScheduleMode] ? mealScheduleMode : 'full_boarding_breakfast';
    const modeObj = MEAL_SCHEDULE_MODES[normalizedMode];
    const normalizedAge =
        ageGroup === 'infant' || ageGroup === '6-12m'
            ? 'infant'
            : ageGroup === 'nursery' || ageGroup === 'nursery_group' || ageGroup === '1-2' || ageGroup === '2-3'
                ? 'nursery'
                : ageGroup === 'all' || ageGroup === 'school_wide'
                    ? 'all'
                    : 'preschool';
    return {
        ...modeObj.standardsByAge[normalizedAge],
        mealScheduleMode: normalizedMode,
        mealScheduleModeLabel: modeObj.shortLabel
    };
};

const REGION_LABELS_VI = {
    north: 'Ẩm thực Miền Bắc',
    central: 'Ẩm thực Miền Trung',
    south: 'Ẩm thực Miền Nam',
    all_regions: 'Phổ biến Toàn quốc (3 Miền)'
};

module.exports = {
    NUTRITION_LEGAL_DOCUMENTS,
    LEGAL_DOCUMENT_BY_CODE,
    MEAL_SCHEDULE_MODES,
    REGION_LABELS_VI,
    NUTRITION_DATASET_METADATA,
    resolveNutritionStandard
};

