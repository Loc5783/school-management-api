'use strict';

/**
 * @fileoverview Ngân hàng 160 Nguyên liệu Thực phẩm Mầm non Chuẩn Quốc gia (trên 100g phần ăn được).
 *
 * Căn cứ pháp lý & chuyên môn:
 * - Bảng Thành phần Thực phẩm Việt Nam (Vietnamese Food Composition Table) — Viện Dinh dưỡng Quốc gia,
 *   Bộ Y tế (Nhà xuất bản Y học, 2007 & Ấn bản cập nhật 2017).
 * - Tỷ lệ thải bỏ (`refusePct %`) dùng để quy đổi từ Khối lượng thực phẩm sạch ăn được (Net weight)
 *   sang Khối lượng thực mua đi chợ (Gross purchase weight = Net / (1 - refusePct / 100)).
 */

const LEGAL_SOURCE_CODE = 'BANG_TPTP_VN_2017_BYT';
const LEGAL_SOURCE_CITATION = 'Bảng Thành phần Thực phẩm Việt Nam — Viện Dinh dưỡng Quốc gia (Bộ Y tế, 2017)';

/**
 * Hàm dựng bản ghi nguyên liệu chuẩn gọn sạch, nhất quán kiểu số và căn cứ pháp lý.
 */
const ing = (
    code,
    name,
    category,
    unit,
    [kcal, p, f, c, fiber, refusePct],
    [ca, fe, zn, vitA, vitC, vitD, na],
    standardPrice,
    allergens = [],
    vnFoodGroupLabel = ''
) => ({
    code,
    name,
    category,
    unit,
    caloriesPer100g: kcal,
    proteinPer100g: p,
    fatPer100g: f,
    carbsPer100g: c,
    fiberPer100g: fiber,
    refusePct,
    calciumMgPer100g: ca,
    ironMgPer100g: fe,
    zincMgPer100g: zn,
    vitaminAMcgPer100g: vitA,
    vitaminCMgPer100g: vitC,
    vitaminDMcgPer100g: vitD,
    sodiumMgPer100g: na,
    standardPrice,
    allergens,
    vnFoodGroupLabel,
    legalSourceCode: LEGAL_SOURCE_CODE,
    legalSourceCitation: LEGAL_SOURCE_CITATION
});

const VIETNAM_STANDARD_INGREDIENTS = [
    // =========================================================================
    // NHÓM 1: NGŨ CỐC, KHOAI CỦ, ĐẬU HẠT & SẢN PHẨM CHẾ BIẾN (`dry_grain` — 28 mã)
    // (Giữ nguyên 100% 7 mã gốc NL_GAO_TE..NL_DAU_XANH để tương thích ngược)
    // =========================================================================
    ing('NL_GAO_TE', 'Gạo tẻ thơm dẻo (Gạo máy)', 'dry_grain', 'g', [344, 7.9, 1.0, 75.9, 0.4, 0], [30, 1.3, 1.5, 0, 0, 0, 5], 24, [], 'Nhóm 1 — Ngũ cốc & sản phẩm chế biến'),
    ing('NL_YEN_MACH', 'Yến mạch cán mịn nguyên cám', 'dry_grain', 'g', [379, 13.2, 6.5, 67.7, 10.1, 0], [52, 4.3, 3.6, 0, 0, 0, 6], 85, ['gluten'], 'Nhóm 1 — Ngũ cốc & sản phẩm chế biến'),
    ing('NL_BUN_PHO', 'Bánh phở / Bún tươi sạch', 'dry_grain', 'g', [143, 3.2, 0.4, 31.8, 0.3, 0], [14, 0.5, 0.4, 0, 0, 0, 18], 25, [], 'Nhóm 1 — Ngũ cốc & sản phẩm chế biến'),
    ing('NL_NUI_RAU_CU', 'Nui sao rau củ tự nhiên', 'dry_grain', 'g', [352, 11.5, 1.5, 73.0, 2.8, 0], [24, 1.4, 1.2, 22, 0, 0, 12], 65, ['gluten'], 'Nhóm 1 — Ngũ cốc & sản phẩm chế biến'),
    ing('NL_BANH_BAO', 'Bột mì / Vỏ bánh bao mềm', 'dry_grain', 'g', [346, 10.3, 1.1, 73.6, 2.4, 0], [29, 1.2, 0.8, 0, 0, 0, 8], 35, ['gluten'], 'Nhóm 1 — Ngũ cốc & sản phẩm chế biến'),
    ing('NL_HAT_SEN', 'Hạt sen tươi Huế bỏ tâm', 'dry_grain', 'g', [104, 4.5, 0.5, 20.4, 1.9, 6], [44, 1.2, 1.1, 0, 15, 0, 4], 140, [], 'Nhóm 3 — Hạt & quả giàu đạm béo'),
    ing('NL_DAU_XANH', 'Đậu xanh cà vỏ hạt tiêu', 'dry_grain', 'g', [328, 23.4, 2.4, 53.1, 4.7, 0], [64, 4.8, 2.7, 11, 4, 0, 6], 58, [], 'Nhóm 3 — Đậu đỗ & hạt giàu đạm'),
    ing('NL_GAO_NEP', 'Gạo nếp cái hoa vàng', 'dry_grain', 'g', [346, 8.2, 1.5, 74.9, 0.6, 0], [32, 1.2, 1.6, 0, 0, 0, 6], 34, [], 'Nhóm 1 — Ngũ cốc & sản phẩm chế biến'),
    ing('NL_GAO_LUT_NON', 'Gạo lứt non xát dối mềm', 'dry_grain', 'g', [348, 8.5, 2.7, 72.8, 3.4, 0], [33, 1.8, 2.0, 0, 0, 0, 7], 36, [], 'Nhóm 1 — Ngũ cốc & sản phẩm chế biến'),
    ing('NL_BOT_GAO_TE', 'Bột gạo tẻ mịn nấu bột nhũ nhi', 'dry_grain', 'g', [353, 6.9, 0.8, 79.4, 0.4, 0], [18, 0.8, 1.1, 0, 0, 0, 4], 42, [], 'Nhóm 1 — Ngũ cốc & sản phẩm chế biến'),
    ing('NL_HU_TIEU', 'Bánh hủ tiếu / Bánh canh sợi mềm', 'dry_grain', 'g', [156, 3.0, 0.5, 34.8, 0.4, 0], [16, 0.6, 0.5, 0, 0, 0, 22], 28, [], 'Nhóm 1 — Ngũ cốc & sản phẩm chế biến'),
    ing('NL_MI_CHU_TRUNG', 'Mì Chũ / Mì trứng sợi nhỏ', 'dry_grain', 'g', [358, 11.2, 2.1, 73.5, 1.8, 0], [28, 1.6, 1.1, 18, 0, 0.2, 45], 55, ['gluten', 'egg'], 'Nhóm 1 — Ngũ cốc & sản phẩm chế biến'),
    ing('NL_MIEN_DONG', 'Miến dong nguyên chất Điện Biên', 'dry_grain', 'g', [332, 0.6, 0.1, 82.2, 1.5, 0], [38, 1.4, 0.3, 0, 0, 0, 10], 75, [], 'Nhóm 2 — Khoai củ & sản phẩm chế biến'),
    ing('NL_BANH_MI_MEM', 'Bánh mì sandwich gối mềm', 'dry_grain', 'g', [259, 8.2, 3.1, 49.6, 2.3, 0], [42, 1.6, 0.9, 0, 0, 0, 310], 55, ['gluten', 'milk'], 'Nhóm 1 — Ngũ cốc & sản phẩm chế biến'),
    ing('NL_BOT_NANG_SAN', 'Bột năng / Bột sắn dây tinh khiết', 'dry_grain', 'g', [340, 0.5, 0.1, 84.3, 0.8, 0], [18, 1.2, 0.2, 0, 0, 0, 4], 65, [], 'Nhóm 2 — Khoai củ & sản phẩm chế biến'),
    ing('NL_KHOAI_LANG_NGHE', 'Khoai lang mật / Khoai lang Nhật', 'dry_grain', 'g', [119, 0.8, 0.2, 28.5, 1.3, 15], [34, 1.0, 0.3, 455, 23, 0, 31], 28, [], 'Nhóm 2 — Khoai củ giàu Beta-Carotene'),
    ing('NL_KHOAI_MON_SO', 'Khoai môn / Khoai sọ dẻo', 'dry_grain', 'g', [109, 1.8, 0.1, 25.2, 1.2, 16], [44, 1.2, 0.8, 5, 4, 0, 11], 38, [], 'Nhóm 2 — Khoai củ & sản phẩm chế biến'),
    ing('NL_KHOAI_MO_TIM', 'Khoai mỡ tím miền Nam', 'dry_grain', 'g', [108, 1.7, 0.2, 24.9, 1.5, 18], [28, 0.9, 0.5, 12, 6, 0, 10], 40, [], 'Nhóm 2 — Khoai củ & sản phẩm chế biến'),
    ing('NL_BAP_NEP_TUOI', 'Ngô nếp / Bắp ngọt tách hạt', 'dry_grain', 'g', [96, 3.4, 1.4, 19.6, 2.1, 35], [9, 0.6, 0.6, 18, 7, 0, 12], 32, [], 'Nhóm 1 — Ngũ cốc tươi'),
    ing('NL_DAU_DO', 'Đậu đỏ hạt nhỏ (Xích tiểu đậu)', 'dry_grain', 'g', [324, 21.8, 1.6, 55.7, 5.2, 0], [72, 5.4, 3.1, 3, 2, 0, 8], 55, [], 'Nhóm 3 — Đậu đỗ & hạt giàu đạm'),
    ing('NL_DAU_DEN', 'Đậu đen xanh lòng', 'dry_grain', 'g', [325, 24.2, 1.7, 53.3, 6.1, 0], [56, 6.1, 3.4, 5, 3, 0, 7], 56, [], 'Nhóm 3 — Đậu đỗ & hạt giàu đạm'),
    ing('NL_DAU_HA_LAN_HAT', 'Đậu Hà Lan hạt tươi mềm', 'dry_grain', 'g', [81, 5.4, 0.4, 14.5, 5.1, 5], [25, 1.5, 1.2, 38, 40, 0, 5], 68, [], 'Nhóm 3 — Đậu đỗ & hạt giàu đạm'),
    ing('NL_HAT_KE_NEP', 'Hạt kê nếp vàng bổ tỳ', 'dry_grain', 'g', [331, 10.5, 2.9, 66.8, 2.2, 0], [22, 3.2, 1.7, 8, 0, 0, 5], 62, [], 'Nhóm 1 — Ngũ cốc nguyên hạt'),
    ing('NL_DAU_GA_CHICKPEA', 'Đậu gà hữu cơ ninh mềm', 'dry_grain', 'g', [364, 19.3, 6.0, 60.6, 12.2, 0], [105, 6.2, 3.4, 6, 4, 0, 24], 95, [], 'Nhóm 3 — Đậu đỗ & hạt giàu đạm'),
    ing('NL_HAT_OC_CHO_XAY', 'Hạt óc chó tách vỏ xay mịn', 'dry_grain', 'g', [654, 15.2, 65.2, 13.7, 6.7, 0], [98, 2.9, 3.1, 2, 1.3, 0, 2], 320, ['tree_nut'], 'Nhóm 3 — Hạt giàu Omega-3'),
    ing('NL_HAT_HANH_NHAN_XAY', 'Hạnh nhân bóc vỏ lụa xay mịn', 'dry_grain', 'g', [579, 21.2, 49.9, 21.6, 12.5, 0], [269, 3.7, 3.1, 0, 0, 0, 1], 290, ['tree_nut'], 'Nhóm 3 — Hạt giàu Canxi & Vitamin E'),
    ing('NL_ME_DEN_VUNG', 'Vừng (Mè) đen / trắng rang chín giã mịn', 'dry_grain', 'g', [573, 20.1, 49.7, 23.4, 11.8, 0], [975, 14.6, 7.8, 3, 0, 0, 11], 115, ['sesame'], 'Nhóm 3 — Hạt siêu giàu Canxi'),
    ing('NL_DAU_PHONG_MEM', 'Lạc (Đậu phộng) nhân hầm mềm / xay', 'dry_grain', 'g', [567, 25.8, 49.2, 16.1, 8.5, 0], [92, 4.6, 3.3, 0, 0, 0, 18], 65, ['peanut'], 'Nhóm 3 — Đậu đỗ & hạt giàu đạm'),

    // =========================================================================
    // NHÓM 2: THỊT GIA SÚC, GIA CẦM & TRỨNG (`meat` — 24 mã)
    // (Giữ nguyên 4 mã gốc NL_THIT_HEO_THAN..NL_TRUNG_GA)
    // =========================================================================
    ing('NL_THIT_HEO_THAN', 'Thịt heo thăn nạc mềm', 'meat', 'g', [139, 19.0, 7.0, 0, 0, 2], [7, 1.0, 2.2, 2, 0, 0.3, 55], 155, [], 'Nhóm 6 — Thịt & sản phẩm chế biến'),
    ing('NL_THIT_GA_TA', 'Ức / Đùi gà ta lọc xương', 'meat', 'g', [172, 20.3, 10.1, 0, 0, 5], [12, 1.5, 1.8, 42, 0, 0.2, 70], 145, [], 'Nhóm 6 — Thịt gia cầm'),
    ing('NL_THIT_BO_MEM', 'Thịt bò thăn loại 1 mềm', 'meat', 'g', [118, 21.0, 3.8, 0, 0, 2], [12, 3.6, 4.4, 8, 0, 0.1, 62], 280, [], 'Nhóm 6 — Thịt giàu Sắt Heme & Kẽm'),
    ing('NL_TRUNG_GA', 'Trứng gà ta sạch (cả quả)', 'meat', 'piece', [166, 14.8, 11.6, 0.5, 0, 14], [55, 2.7, 1.3, 700, 0, 2.0, 142], 3800, ['egg'], 'Nhóm 8 — Trứng & sản phẩm'),
    ing('NL_LONG_DO_TRUNG_GA', 'Lòng đỏ trứng gà ta (cho bé 6–12m)', 'meat', 'g', [327, 13.6, 29.8, 1.0, 0, 0], [134, 7.0, 3.7, 960, 0, 5.4, 51], 190, ['egg'], 'Nhóm 8 — Trứng giàu Choline & Vitamin D'),
    ing('NL_TRUNG_CUT', 'Trứng chim cút bóc vỏ', 'meat', 'g', [170, 13.1, 12.4, 1.0, 0, 12], [64, 3.6, 1.5, 300, 0, 1.4, 141], 125, ['egg'], 'Nhóm 8 — Trứng & sản phẩm'),
    ing('NL_THIT_HEO_NAC_VAI', 'Thịt heo nạc vai giòn mềm', 'meat', 'g', [165, 18.2, 10.2, 0, 0, 2], [9, 1.4, 2.5, 2, 0, 0.4, 58], 150, [], 'Nhóm 6 — Thịt & sản phẩm chế biến'),
    ing('NL_THIT_BA_CHI_RUT', 'Thịt ba chỉ rút sườn ít mỡ (kho tàu)', 'meat', 'g', [260, 16.5, 21.5, 0, 0, 3], [9, 1.5, 1.9, 5, 0, 0.5, 60], 160, [], 'Nhóm 6 — Thịt & sản phẩm chế biến'),
    ing('NL_SUON_NON_HEO', 'Sườn non heo thăn nhiều thịt', 'meat', 'g', [187, 17.5, 12.8, 0, 0, 28], [18, 1.4, 2.3, 4, 0, 0.3, 65], 185, [], 'Nhóm 6 — Thịt & xương hầm'),
    ing('NL_MOC_GIO_SONG', 'Giò sống / Mọc heo tươi không hàn the', 'meat', 'g', [178, 17.8, 11.4, 1.2, 0, 0], [14, 1.2, 2.0, 3, 0, 0.2, 340], 175, [], 'Nhóm 6 — Thịt & sản phẩm chế biến'),
    ing('NL_CHA_LUA_SACH', 'Chả lụa (Giò lụa) nạc heo truyền thống', 'meat', 'g', [168, 19.2, 9.5, 1.5, 0, 0], [16, 1.3, 1.9, 0, 0, 0.2, 380], 185, [], 'Nhóm 6 — Thịt & sản phẩm chế biến'),
    ing('NL_RUOC_HEO_NHAT', 'Ruốc (Chà bông) thăn heo nhạt trẻ em', 'meat', 'g', [369, 53.0, 14.5, 6.2, 0, 0], [32, 3.8, 4.2, 0, 0, 0.2, 420], 350, [], 'Nhóm 6 — Thịt & sản phẩm chế biến'),
    ing('NL_THIT_BO_BAP_HAM', 'Thịt bò bắp hoa hầm mềm', 'meat', 'g', [126, 20.5, 4.8, 0, 0, 4], [14, 3.8, 4.8, 6, 0, 0.1, 68], 270, [], 'Nhóm 6 — Thịt giàu Sắt Heme & Kẽm'),
    ing('NL_THIT_BE_NON', 'Thịt bê non thăn mềm', 'meat', 'g', [109, 20.0, 3.0, 0, 0, 3], [14, 2.8, 3.5, 5, 0, 0.1, 75], 295, [], 'Nhóm 6 — Thịt dễ tiêu hóa'),
    ing('NL_UC_GA_PHI_LE', 'Ức gà ta phi lê không da', 'meat', 'g', [120, 22.5, 2.8, 0, 0, 0], [13, 0.9, 1.1, 9, 0, 0.1, 63], 135, [], 'Nhóm 6 — Thịt gia cầm nạc'),
    ing('NL_THIT_CHIM_BO_CAU', 'Thịt chim bồ câu non lọc xương', 'meat', 'g', [142, 21.8, 6.0, 0, 0, 15], [18, 3.9, 2.6, 26, 0, 0.2, 68], 340, [], 'Nhóm 6 — Thịt gia cầm bổ dưỡng'),
    ing('NL_THIT_VIT_XIEM', 'Thịt vịt xiêm (ngan) nạc khử gừng', 'meat', 'g', [162, 18.8, 9.6, 0, 0, 8], [15, 2.7, 2.1, 35, 0, 0.2, 74], 150, [], 'Nhóm 6 — Thịt gia cầm'),
    ing('NL_TIM_HEO_SACH', 'Tim heo tươi sạch thái mỏng', 'meat', 'g', [89, 15.1, 3.2, 0, 0, 5], [7, 5.9, 1.9, 9, 3, 0.2, 85], 210, [], 'Nhóm 6 — Giàu Sắt & CoQ10'),
    ing('NL_GAN_GA_SACH', 'Gan gà sạch khử sữa (giàu Sắt & Vit A)', 'meat', 'g', [119, 18.2, 4.8, 0.9, 0, 3], [11, 9.0, 3.2, 3290, 18, 1.2, 72], 120, [], 'Nhóm 6 — Siêu giàu Sắt & Vitamin A'),
    ing('NL_XUONG_GA_HEO_HAM', 'Nước cốt hầm xương gà / xương ống ngọt tự nhiên', 'meat', 'ml', [18, 2.4, 0.8, 0.2, 0, 0], [18, 0.2, 0.3, 0, 0, 0, 35], 15, [], 'Nhóm 6 — Nước dùng tự nhiên'),
    ing('NL_TRUNG_VIT_SACH', 'Trứng vịt sạch nấu chín kỹ', 'meat', 'g', [184, 13.0, 14.2, 1.0, 0, 13], [71, 3.2, 1.4, 360, 0, 1.8, 146], 85, ['egg'], 'Nhóm 8 — Trứng & sản phẩm'),
    ing('NL_THIT_CHIM_CUT', 'Thịt chim cút nạc hầm mềm', 'meat', 'g', [134, 21.8, 4.5, 0, 0, 18], [16, 4.2, 2.7, 20, 0, 0.2, 55], 260, [], 'Nhóm 6 — Thịt gia cầm bổ dưỡng'),
    ing('NL_THIT_HEO_XAY_MEM', 'Thịt nạc dăm heo xay mịn', 'meat', 'g', [158, 18.6, 9.2, 0, 0, 0], [8, 1.3, 2.3, 2, 0, 0.3, 56], 152, [], 'Nhóm 6 — Thịt & sản phẩm chế biến'),
    ing('NL_CHA_CA_THAC_LAT_VIEN', 'Chả cá thác lát quết tươi', 'meat', 'g', [132, 18.5, 5.2, 2.6, 0, 0], [58, 1.1, 1.0, 14, 0, 0.8, 260], 240, ['fish'], 'Nhóm 7 — Thủy sản chế biến tươi'),

    // =========================================================================
    // NHÓM 3: THỦY SẢN & HẢI SẢN NƯỚC NGỌT / MẶN (`seafood` — 20 mã)
    // (Giữ nguyên 3 mã gốc NL_CA_HOI, NL_CA_LOC_DONG, NL_TOM_SU)
    // =========================================================================
    ing('NL_CA_HOI', 'Cá hồi phi lê giàu DHA', 'seafood', 'g', [208, 20.4, 13.4, 0, 0, 4], [13, 1.1, 0.8, 50, 0, 11.0, 59], 460, ['fish'], 'Nhóm 7 — Thủy sản giàu Omega-3 & Vit D'),
    ing('NL_CA_LOC_DONG', 'Cá quả (Cá lóc đồng) lọc sạch xương', 'seafood', 'g', [97, 18.2, 2.7, 0, 0, 38], [90, 0.5, 1.1, 15, 0, 1.2, 62], 165, ['fish'], 'Nhóm 7 — Thủy sản nước ngọt'),
    ing('NL_TOM_SU', 'Tôm sú tươi bóc nõn rút chỉ', 'seafood', 'g', [99, 20.1, 1.4, 0.9, 0, 35], [79, 1.6, 1.5, 18, 0, 0.4, 148], 310, ['crustacean'], 'Nhóm 7 — Giáp xác giàu Canxi'),
    ing('NL_CA_DIEU_HONG', 'Cá điêu hồng phi lê sạch xương', 'seafood', 'g', [112, 19.5, 3.6, 0, 0, 36], [42, 0.8, 0.9, 14, 0, 1.5, 54], 150, ['fish'], 'Nhóm 7 — Thủy sản nước ngọt'),
    ing('NL_CA_BASA_PHILE', 'Cá basa phi lê trắng mềm miền Nam', 'seafood', 'g', [124, 17.0, 5.8, 0, 0, 3], [18, 0.6, 0.7, 12, 0, 1.4, 58], 115, ['fish'], 'Nhóm 7 — Thủy sản nước ngọt'),
    ing('NL_CA_CHEP_TUOI', 'Cá chép đồng lọc thịt nấu cháo', 'seafood', 'g', [96, 16.0, 3.6, 0, 0, 42], [17, 0.9, 1.5, 21, 1, 2.5, 50], 155, ['fish'], 'Nhóm 7 — Thủy sản nước ngọt'),
    ing('NL_CA_RO_DONG', 'Cá rô đồng gỡ thịt lọc xương kỹ', 'seafood', 'g', [126, 19.1, 5.5, 0, 0, 48], [105, 1.2, 1.6, 22, 0, 1.6, 65], 195, ['fish'], 'Nhóm 7 — Thủy sản đồng quê'),
    ing('NL_CA_TRAM_CO', 'Cá trắm cỏ phi lê thân dày', 'seafood', 'g', [91, 17.0, 2.6, 0, 0, 38], [52, 0.8, 1.1, 15, 0, 1.2, 52], 145, ['fish'], 'Nhóm 7 — Thủy sản nước ngọt'),
    ing('NL_CA_THU_AO', 'Cá thu tươi phi lê không xương dăm', 'seafood', 'g', [166, 18.2, 10.3, 0, 0, 22], [35, 1.4, 1.2, 38, 0, 7.6, 89], 265, ['fish'], 'Nhóm 7 — Cá biển giàu DHA'),
    ing('NL_CA_NUC_KHO_NHU', 'Cá nục tươi kho nhừ rục xương miền Trung', 'seafood', 'g', [111, 20.2, 3.3, 0, 0, 32], [85, 1.8, 1.3, 25, 0, 4.2, 95], 130, ['fish'], 'Nhóm 7 — Cá biển giàu Canxi'),
    ing('NL_CA_CHEM_VUOC', 'Cá chẽm (Cá vược) phi lê ngọt thanh', 'seafood', 'g', [97, 18.4, 2.0, 0, 0, 35], [24, 0.6, 0.8, 18, 0, 2.8, 68], 245, ['fish'], 'Nhóm 7 — Cá nước lợ lành tính'),
    ing('NL_CA_THAC_LAT', 'Thịt cá thác lát nạo nguyên chất', 'seafood', 'g', [117, 18.8, 4.2, 0, 0, 5], [67, 1.1, 1.0, 16, 0, 1.0, 64], 255, ['fish'], 'Nhóm 7 — Thủy sản miền Nam/Trung'),
    ing('NL_LUON_DONG', 'Thịt lươn đồng lọc xương khử nghệ', 'seafood', 'g', [184, 18.7, 11.7, 0, 0, 30], [39, 1.6, 2.1, 900, 0, 2.3, 78], 320, ['fish'], 'Nhóm 7 — Thủy sản giàu Vitamin A & Sắt'),
    ing('NL_TOM_DONG_DAT', 'Tôm đồng / Tôm đất bóc vỏ băm mịn', 'seafood', 'g', [90, 18.4, 1.8, 0, 0, 40], [120, 1.8, 1.7, 20, 0, 0.4, 132], 240, ['crustacean'], 'Nhóm 7 — Thủy sản siêu giàu Canxi'),
    ing('NL_CUA_DONG_LOC', 'Thịt riêu cua đồng giã lọc kỹ sạch mảnh vỏ', 'seafood', 'g', [89, 12.3, 3.3, 2.0, 0, 52], [420, 3.8, 2.8, 35, 0, 0.5, 195], 185, ['crustacean'], 'Nhóm 7 — Thủy sản siêu giàu Canxi'),
    ing('NL_GHE_TUOI_GO', 'Thịt ghẹ biển tươi gỡ kỹ sạch vỏ', 'seafood', 'g', [87, 18.1, 1.5, 0, 0, 55], [141, 1.6, 3.8, 12, 0, 0.3, 230], 390, ['crustacean'], 'Nhóm 7 — Giáp xác giàu Kẽm & Canxi'),
    ing('NL_THIT_NGHEU_NGAO', 'Thịt nghêu (ngao) sạch cát băm mềm', 'seafood', 'g', [74, 12.8, 1.4, 2.6, 0, 72], [92, 6.8, 2.3, 45, 0, 0.2, 180], 160, ['mollusc'], 'Nhóm 7 — Nhuyễn thể giàu Sắt & Kẽm'),
    ing('NL_THIT_HAU_SUA', 'Thịt hàu sữa nấu chín kỹ giàu Kẽm', 'seafood', 'g', [81, 10.9, 2.3, 4.2, 0, 75], [68, 5.5, 16.6, 65, 3, 0.8, 175], 220, ['mollusc'], 'Nhóm 7 — Nhuyễn thể siêu giàu Kẽm'),
    ing('NL_MUC_TUOI_MEM', 'Mực ống tươi khía hoa hấp mềm (MG lớn)', 'seafood', 'g', [73, 16.3, 0.9, 0, 0, 18], [14, 0.6, 1.5, 10, 0, 0, 165], 240, ['mollusc'], 'Nhóm 7 — Thủy hải sản'),
    ing('NL_RONG_BIEN_WAKAME', 'Rong biển Wakame tách muối nấu canh', 'seafood', 'g', [45, 3.0, 0.6, 9.1, 3.6, 0], [150, 2.2, 0.4, 18, 3, 0, 190], 380, [], 'Nhóm 4 — Tảo & rong biển giàu I-ốt'),

    // =========================================================================
    // NHÓM 4: SỮA, CHẾ PHẨM SỮA, ĐẬU PHỤ & SỮA HẠT THAY THẾ (`dairy` & `other` — 20 mã)
    // (Giữ nguyên 5 mã gốc NL_SUA_TUOI..NL_SUA_HAT_OC_CHO)
    // =========================================================================
    ing('NL_SUA_TUOI', 'Sữa tươi tiệt trùng ít đường', 'dairy', 'ml', [68, 3.2, 3.6, 5.8, 0, 0], [120, 0.1, 0.4, 46, 1, 1.0, 44], 38, ['milk'], 'Nhóm 9 — Sữa & chế phẩm sữa'),
    ing('NL_SUA_CHUA', 'Sữa chua men sống tự nhiên', 'dairy', 'g', [86, 3.7, 3.0, 11.2, 0, 0], [125, 0.1, 0.5, 32, 1, 0.4, 48], 65, ['milk'], 'Nhóm 9 — Sữa lên men Probiotics'),
    ing('NL_PHO_MAI', 'Phô mai giàu Canxi tiệt trùng', 'dairy', 'g', [318, 18.5, 25.0, 3.5, 0, 0], [680, 0.4, 2.8, 245, 0, 0.8, 520], 290, ['milk'], 'Nhóm 9 — Chế phẩm sữa giàu Canxi'),
    ing('NL_DAU_PHU_NON', 'Đậu phụ non mịn (Tàu hũ non)', 'other', 'g', [76, 8.2, 4.2, 1.6, 0.3, 0], [115, 1.8, 0.8, 0, 0, 0, 9], 35, ['soy'], 'Nhóm 3 — Chế phẩm đậu nành'),
    ing('NL_SUA_HAT_OC_CHO', 'Sữa hạt óc chó hạnh nhân (Thay thế dị ứng sữa bò)', 'dairy', 'ml', [72, 2.6, 4.5, 5.4, 0.9, 0], [95, 0.6, 0.5, 0, 0, 0.8, 18], 55, ['tree_nut'], 'Nhóm 9 — Sữa hạt thực vật'),
    ing('NL_SUA_THANH_TRUNG_KD', 'Sữa tươi thanh trùng không đường 100%', 'dairy', 'ml', [62, 3.3, 3.5, 4.6, 0, 0], [122, 0.1, 0.4, 48, 1, 1.1, 42], 42, ['milk'], 'Nhóm 9 — Sữa & chế phẩm sữa'),
    ing('NL_SUA_CONG_THUC_PHA', 'Sữa công thức chuẩn độ tuổi pha ấm (6–24m)', 'dairy', 'ml', [67, 1.6, 3.5, 7.3, 0.3, 0], [78, 1.1, 0.7, 62, 9, 1.4, 24], 52, ['milk'], 'Nhóm 9 — Sữa công thức nhũ nhi & nhà trẻ'),
    ing('NL_SUA_CHUA_UONG_MEN', 'Sữa chua uống men sống lợi khuẩn ít đường', 'dairy', 'ml', [64, 1.4, 0.5, 13.2, 0, 0], [52, 0.1, 0.2, 10, 0, 0.3, 28], 48, ['milk'], 'Nhóm 9 — Sữa lên men Probiotics'),
    ing('NL_PHO_MAI_TACH_MUOI', 'Phô mai hữu cơ tách muối (cho trẻ < 24 tháng)', 'dairy', 'g', [285, 17.5, 22.0, 3.2, 0, 0], [640, 0.3, 2.5, 220, 0, 0.9, 95], 360, ['milk'], 'Nhóm 9 — Phô mai tách muối nhũ nhi'),
    ing('NL_BO_LAT_ANCHOR', 'Bơ lạt động vật nguyên chất (Không muối)', 'dairy', 'g', [717, 0.9, 81.1, 0.1, 0, 0], [24, 0.0, 0.1, 684, 0, 1.5, 11], 295, ['milk'], 'Nhóm 5 — Chất béo sữa tự nhiên'),
    ing('NL_DAU_PHU_TRANG', 'Đậu phụ trắng mềm truyền thống', 'other', 'g', [95, 10.9, 5.4, 0.7, 0.4, 0], [138, 2.2, 1.1, 0, 0, 0, 8], 30, ['soy'], 'Nhóm 3 — Chế phẩm đậu nành'),
    ing('NL_SUA_DAU_NANH_SOI', 'Sữa đậu nành tươi nấu sôi kỹ (>= 100°C)', 'dairy', 'ml', [54, 3.6, 2.0, 5.4, 0.6, 0], [28, 1.1, 0.4, 2, 0, 0, 12], 25, ['soy'], 'Nhóm 3 — Chế phẩm đậu nành'),
    ing('NL_TAO_PHO_MEM', 'Tào phớ (Tàu hũ) mềm mịn ấm', 'other', 'g', [58, 4.8, 2.6, 4.0, 0.2, 0], [68, 1.2, 0.5, 0, 0, 0, 6], 28, ['soy'], 'Nhóm 3 — Chế phẩm đậu nành'),
    ing('NL_SUA_GAO_LUT_SEN', 'Sữa gạo lứt hạt sen ấm (Không sữa bò, không hạt cây)', 'dairy', 'ml', [65, 1.8, 1.2, 11.8, 0.7, 0], [32, 0.6, 0.4, 0, 2, 0, 10], 40, [], 'Nhóm 9 — Thức uống thực vật thay thế sữa bò'),
    ing('NL_SUA_DAU_XANH_NEP', 'Sữa đậu xanh lá dứa ít đường (Thay thế sữa bò)', 'dairy', 'ml', [70, 3.1, 1.4, 11.4, 0.9, 0], [36, 0.9, 0.5, 4, 1, 0, 12], 35, [], 'Nhóm 9 — Thức uống thực vật thay thế sữa bò'),
    ing('NL_NUOC_COT_DUA_LOANG', 'Nước cốt dừa tươi nấu chín loãng dịu', 'other', 'ml', [154, 1.6, 15.2, 3.2, 1.1, 0], [16, 1.4, 0.6, 0, 2, 0, 15], 55, [], 'Nhóm 3 — Hạt & quả có dầu miền Nam'),
    ing('NL_NAM_HUONG_MEM', 'Nấm hương (Nấm đông cô) tươi thái mịn', 'other', 'g', [38, 2.5, 0.4, 6.8, 2.5, 8], [11, 1.1, 1.0, 0, 2, 0.5, 9], 125, [], 'Nhóm 4 — Nấm ăn tự nhiên'),
    ing('NL_NAM_ROM_TUOI', 'Nấm rơm búp tươi miền Nam', 'other', 'g', [35, 3.6, 0.3, 4.6, 1.9, 6], [14, 1.2, 0.9, 0, 4, 0.4, 12], 95, [], 'Nhóm 4 — Nấm ăn tự nhiên'),
    ing('NL_NAM_DUI_GA_KIM', 'Nấm đùi gà / Nấm kim châm cắt hạt lựu', 'other', 'g', [37, 3.1, 0.4, 6.1, 2.8, 5], [8, 1.0, 0.8, 0, 2, 0.3, 8], 85, [], 'Nhóm 4 — Nấm ăn tự nhiên'),
    ing('NL_MOC_NHI_THAI_MIN', 'Mộc nhĩ (Nấm mèo) ngâm nở băm thật nhuyễn', 'other', 'g', [32, 1.5, 0.2, 6.5, 3.5, 5], [36, 5.6, 0.6, 0, 0, 0.2, 10], 110, [], 'Nhóm 4 — Nấm giàu Sắt thực vật'),

    // =========================================================================
    // NHÓM 5: RAU XANH & CỦ QUẢ TƯƠI 3 MIỀN (`vegetable` — 36 mã)
    // (Giữ nguyên 7 mã gốc NL_BI_DO..NL_BAP_NGOT_DAU_HL)
    // =========================================================================
    ing('NL_BI_DO', 'Bí đỏ (Bí ngô) hồ lô dẻo ngọt', 'vegetable', 'g', [40, 1.2, 0.3, 8.4, 1.1, 18.3], [24, 0.5, 0.3, 390, 8, 0, 4], 24, [], 'Nhóm 4 — Rau củ giàu Beta-Carotene'),
    ing('NL_CA_ROT', 'Cà rốt Đà Lạt tươi', 'vegetable', 'g', [39, 1.5, 0.2, 8.0, 1.4, 15], [43, 0.8, 0.3, 840, 8, 0, 52], 28, [], 'Nhóm 4 — Rau củ siêu giàu Vitamin A'),
    ing('NL_KHOAI_TAY', 'Khoai tây vàng Đà Lạt (loại củ lành không mầm)', 'vegetable', 'g', [93, 2.0, 0.1, 21.0, 1.0, 15], [10, 1.2, 0.3, 2, 10, 0, 7], 32, [], 'Nhóm 2 — Khoai củ tươi'),
    ing('NL_BONG_CAI_XANH', 'Bông cải xanh (Súp lơ xanh)', 'vegetable', 'g', [34, 3.0, 0.4, 6.0, 2.6, 32], [47, 0.9, 0.4, 155, 89, 0, 33], 52, [], 'Nhóm 4 — Rau siêu giàu Vitamin C & Chất xơ'),
    ing('NL_RAU_NGOT', 'Rau ngót non tuốt lá', 'vegetable', 'g', [35, 5.3, 0.4, 3.4, 2.5, 23], [169, 2.7, 0.9, 865, 185, 0, 18], 32, [], 'Nhóm 4 — Rau lá siêu giàu Canxi, Sắt & Vit C'),
    ing('NL_BI_DAO_SU_SU', 'Bí đao (Bí xanh) non bỏ ruột', 'vegetable', 'g', [18, 0.6, 0.1, 3.8, 0.9, 20], [26, 0.3, 0.2, 5, 16, 0, 4], 20, [], 'Nhóm 4 — Quả củ thanh mát'),
    ing('NL_BAP_NGOT_DAU_HL', 'Hỗn hợp Bắp ngọt & Đậu Hà Lan non', 'vegetable', 'g', [86, 4.2, 1.1, 15.8, 3.4, 8], [18, 1.1, 0.9, 28, 22, 0, 8], 58, [], 'Nhóm 4 — Rau củ hạt non'),
    ing('NL_MONG_TOI_NON', 'Rau mồng tơi lá non nhớt mềm', 'vegetable', 'g', [19, 2.0, 0.3, 2.2, 2.5, 28], [176, 1.6, 0.5, 420, 72, 0, 24], 26, [], 'Nhóm 4 — Rau lá giàu chất nhầy nhuận tràng'),
    ing('NL_RAU_DAY_NON', 'Rau đay non nấu canh cua', 'vegetable', 'g', [28, 2.8, 0.3, 3.6, 2.8, 30], [182, 2.4, 0.6, 495, 77, 0, 16], 28, [], 'Nhóm 4 — Rau lá siêu giàu Canxi'),
    ing('NL_RAU_DEN_DO', 'Rau dền đỏ / Dền cơm non', 'vegetable', 'g', [41, 3.5, 0.5, 5.8, 1.8, 29], [267, 5.4, 0.9, 460, 80, 0, 22], 26, [], 'Nhóm 4 — Rau lá siêu giàu Sắt & Canxi'),
    ing('NL_CAI_BO_XOI', 'Cải bó xôi (Rau chân vịt / Bina)', 'vegetable', 'g', [23, 2.9, 0.4, 3.6, 2.2, 20], [99, 2.7, 0.5, 469, 28, 0, 79], 55, [], 'Nhóm 4 — Rau lá giàu Folate & Sắt'),
    ing('NL_CAI_NGOT_CHIP', 'Cải ngọt / Cải chíp (Bok choy) non', 'vegetable', 'g', [20, 1.8, 0.2, 2.8, 1.2, 18], [105, 1.2, 0.3, 220, 45, 0, 42], 28, [], 'Nhóm 4 — Rau lá giàu Canxi'),
    ing('NL_CAI_THAO_MEM', 'Cải thảo non ngọt mềm', 'vegetable', 'g', [16, 1.2, 0.2, 2.4, 1.0, 14], [48, 0.6, 0.2, 18, 27, 0, 29], 24, [], 'Nhóm 4 — Rau bắp mềm dễ nhai'),
    ing('NL_CAI_BE_XANH_NON', 'Cải xanh non nấu cá thác lát', 'vegetable', 'g', [22, 2.2, 0.3, 2.9, 1.6, 22], [112, 1.5, 0.4, 260, 52, 0, 32], 26, [], 'Nhóm 4 — Rau lá miền Nam/Bắc'),
    ing('NL_BAP_CAI_TRANG', 'Bắp cải trắng thái chỉ mềm', 'vegetable', 'g', [29, 1.8, 0.1, 5.4, 1.6, 18], [48, 1.1, 0.2, 8, 30, 0, 18], 22, [], 'Nhóm 4 — Rau bắp tươi'),
    ing('NL_SUP_LO_TRANG', 'Súp lơ trắng (Bông cải trắng)', 'vegetable', 'g', [25, 2.0, 0.3, 4.9, 2.0, 35], [22, 0.6, 0.3, 2, 48, 0, 30], 46, [], 'Nhóm 4 — Rau bông giàu Vitamin C'),
    ing('NL_SU_SU_NON', 'Su su non Đà Lạt gọt vỏ', 'vegetable', 'g', [19, 0.8, 0.1, 3.9, 1.2, 16], [17, 0.4, 0.3, 4, 8, 0, 2], 22, [], 'Nhóm 4 — Củ quả ngọt lành'),
    ing('NL_SU_HAO_NON', 'Su hào non ngọt giòn hầm mềm', 'vegetable', 'g', [27, 1.7, 0.1, 5.2, 1.5, 28], [32, 0.5, 0.2, 3, 42, 0, 20], 24, [], 'Nhóm 4 — Củ quả mùa Thu Đông'),
    ing('NL_CU_CAI_TRANG', 'Củ cải trắng ngọt hầm nước dùng', 'vegetable', 'g', [21, 1.1, 0.1, 4.0, 1.2, 16], [36, 0.5, 0.2, 0, 24, 0, 28], 22, [], 'Nhóm 4 — Củ quả thanh nhiệt'),
    ing('NL_CU_DEN_DO', 'Củ dền đỏ Đà Lạt', 'vegetable', 'g', [43, 1.6, 0.2, 9.6, 2.8, 18], [16, 0.8, 0.4, 2, 6, 0, 76], 34, [], 'Nhóm 4 — Củ giàu Folate'),
    ing('NL_CA_CHUA_CHIN', 'Cà chua chín đỏ bóc vỏ bỏ hạt', 'vegetable', 'g', [20, 0.9, 0.2, 4.0, 0.8, 8], [12, 0.6, 0.2, 85, 40, 0, 6], 28, [], 'Nhóm 4 — Quả giàu Lycopene & Vit C'),
    ing('NL_BI_NGOI_XANH', 'Bí ngòi xanh / vàng non mềm', 'vegetable', 'g', [17, 1.2, 0.3, 3.1, 1.0, 8], [16, 0.4, 0.3, 18, 18, 0, 8], 38, [], 'Nhóm 4 — Quả non mềm dễ nuốt'),
    ing('NL_BAU_SAO_NON', 'Bầu sao non ngọt mát', 'vegetable', 'g', [14, 0.6, 0.1, 2.9, 0.6, 18], [22, 0.3, 0.2, 2, 11, 0, 3], 20, [], 'Nhóm 4 — Quả thanh nhiệt mùa hè'),
    ing('NL_MUOP_HUONG', 'Mướp hương non thơm ngọt', 'vegetable', 'g', [18, 0.9, 0.1, 3.6, 0.8, 22], [18, 0.4, 0.2, 22, 8, 0, 3], 24, [], 'Nhóm 4 — Quả mềm trơn dễ nuốt'),
    ing('NL_DAU_CO_VE', 'Đậu cô-ve non tước kỹ xơ hai bên', 'vegetable', 'g', [31, 1.8, 0.2, 7.0, 2.7, 12], [37, 1.0, 0.3, 35, 16, 0, 6], 34, [], 'Nhóm 4 — Quả đậu giàu chất xơ'),
    ing('NL_DAU_BAP_NON', 'Đậu bắp non miền Nam thái mỏng', 'vegetable', 'g', [33, 1.9, 0.2, 7.5, 3.2, 14], [82, 0.6, 0.6, 36, 23, 0, 7], 32, [], 'Nhóm 4 — Quả giàu chất nhầy bảo vệ ruột'),
    ing('NL_BAC_HA_DOC_MUNG', 'Bạc hà (Dọc mùng) nấu canh chua miền Nam', 'vegetable', 'g', [14, 0.5, 0.1, 3.0, 1.1, 22], [42, 0.5, 0.2, 6, 8, 0, 12], 24, [], 'Nhóm 4 — Rau thân nấu canh chua'),
    ing('NL_GIA_DO_SACH', 'Giá đỗ xanh ủ nước sạch', 'vegetable', 'g', [44, 5.5, 0.2, 5.3, 1.8, 4], [38, 1.4, 0.9, 6, 15, 0, 7], 25, [], 'Nhóm 4 — Mầm đậu giàu Enzyme & Vit C'),
    ing('NL_MANG_TAY_XANH', 'Măng tây xanh non gọt gốc', 'vegetable', 'g', [20, 2.2, 0.1, 3.9, 2.1, 28], [24, 2.1, 0.5, 38, 12, 0, 2], 115, [], 'Nhóm 4 — Rau cao cấp giàu Folate'),
    ing('NL_HANH_TAY_NGOT', 'Hành tây Đà Lạt hầm ngọt tự nhiên', 'vegetable', 'g', [40, 1.1, 0.1, 9.3, 1.7, 10], [23, 0.2, 0.2, 0, 7, 0, 4], 28, [], 'Nhóm 4 — Củ gia vị tạo ngọt tự nhiên'),
    ing('NL_RAU_LANG_NON', 'Đọt rau lang non luộc mềm nhuận tràng', 'vegetable', 'g', [32, 2.6, 0.3, 5.4, 2.6, 28], [102, 1.8, 0.4, 310, 22, 0, 18], 22, [], 'Nhóm 4 — Rau lá nhuận tràng'),
    ing('NL_HOA_THIEN_LY', 'Hoa thiên lý tươi ngọt mát', 'vegetable', 'g', [34, 2.8, 0.4, 5.6, 2.4, 10], [52, 1.2, 1.1, 185, 38, 0, 8], 78, [], 'Nhóm 4 — Hoa ăn được giàu Kẽm & Vit C'),
    ing('NL_KHO_QUA_NON', 'Khổ qua (Mướp đắng) trắng non hầm nhạt (MG lớn)', 'vegetable', 'g', [17, 1.0, 0.2, 3.7, 2.0, 20], [19, 0.5, 0.8, 24, 65, 0, 5], 28, [], 'Nhóm 4 — Quả thanh nhiệt miền Nam'),
    ing('NL_RAU_MUONG_NON', 'Ngọn rau muống non nhặt kỹ', 'vegetable', 'g', [25, 3.2, 0.2, 2.5, 2.1, 28], [100, 1.4, 0.4, 420, 28, 0, 45], 20, [], 'Nhóm 4 — Rau lá phổ thông'),
    ing('NL_CHUOI_XANH_NAU', 'Chuối tiêu xanh gọt vỏ nấu om mềm', 'vegetable', 'g', [82, 1.2, 0.2, 19.2, 2.4, 35], [22, 0.7, 0.2, 15, 12, 0, 4], 18, [], 'Nhóm 4 — Quả tinh bột kháng tốt cho ruột'),
    ing('NL_HANH_NGO_THI_LA', 'Hành lá, Ngò rí, Thì là, Lá lốt thơm thái nhuyễn', 'vegetable', 'g', [28, 2.1, 0.3, 4.5, 1.8, 18], [85, 1.8, 0.4, 280, 42, 0, 22], 45, [], 'Nhóm 4 — Rau gia vị giàu tinh dầu kháng khuẩn'),

    // =========================================================================
    // NHÓM 6: TRÁI CÂY CHÍN THEO MÙA 3 MIỀN (`fruit` — 20 mã)
    // (Giữ nguyên 3 mã gốc NL_CHUOI_CHIN, NL_DU_DU_XOAI, NL_CAM_LE_TAO)
    // =========================================================================
    ing('NL_CHUOI_CHIN', 'Chuối tiêu chín trứng cuốc', 'fruit', 'g', [92, 1.5, 0.2, 21.8, 1.8, 32], [8, 0.6, 0.2, 12, 6, 0, 2], 28, [], 'Nhóm 4 — Quả chín giàu Kali & Prebiotic'),
    ing('NL_DU_DU_XOAI', 'Đu đủ chín đỏ ngọt mềm', 'fruit', 'g', [39, 0.8, 0.2, 9.2, 1.4, 26], [40, 0.6, 0.1, 210, 54, 0, 4], 32, [], 'Nhóm 4 — Quả chín giàu Enzyme Papain & Vit A'),
    ing('NL_CAM_LE_TAO', 'Cam sành chín ngọt vắt nước / tách múi', 'fruit', 'g', [45, 0.9, 0.2, 10.4, 1.4, 29], [34, 0.4, 0.1, 25, 48, 0, 2], 45, [], 'Nhóm 4 — Quả chín giàu Vitamin C'),
    ing('NL_XOAI_CAT_CHIN', 'Xoài cát Hòa Lộc chín ngọt (không chua)', 'fruit', 'g', [69, 0.7, 0.3, 16.2, 1.6, 28], [11, 0.4, 0.1, 380, 36, 0, 2], 65, [], 'Nhóm 4 — Quả chín miền Nam giàu Beta-Carotene'),
    ing('NL_TAO_NGOT_GOT_VO', 'Táo đỏ ngọt gọt sạch vỏ bỏ hạt', 'fruit', 'g', [52, 0.3, 0.2, 13.8, 2.0, 16], [6, 0.2, 0.1, 3, 5, 0, 1], 68, [], 'Nhóm 4 — Quả giàu Pectin hòa tan'),
    ing('NL_LE_DUONG_GOT_VO', 'Lê đường / Lê Hàn Quốc gọt vỏ bỏ hạt', 'fruit', 'g', [46, 0.4, 0.1, 11.8, 2.2, 18], [9, 0.2, 0.1, 1, 4, 0, 2], 65, [], 'Nhóm 4 — Quả mọng thanh mát dịu họng'),
    ing('NL_THANH_LONG_DO', 'Thanh long ruột đỏ chín ngọt', 'fruit', 'g', [50, 1.1, 0.4, 11.0, 2.5, 35], [18, 1.2, 0.3, 8, 9, 0, 4], 38, [], 'Nhóm 4 — Quả giàu chất xơ chống táo bón'),
    ing('NL_DUA_HAU_BO_HAT', 'Dưa hấu đỏ ngọt bỏ sạch 100% hạt', 'fruit', 'g', [30, 0.6, 0.2, 7.6, 0.4, 46], [7, 0.2, 0.1, 28, 8, 0, 1], 24, [], 'Nhóm 4 — Quả giải nhiệt mùa hè'),
    ing('NL_DUA_LUOI_VANG', 'Dưa lưới (Dưa vàng) chín mềm thơm', 'fruit', 'g', [34, 0.8, 0.2, 8.2, 0.9, 38], [9, 0.2, 0.2, 169, 36, 0, 16], 58, [], 'Nhóm 4 — Quả giàu Vitamin A & C'),
    ing('NL_BO_SAP_CHIN', 'Bơ sáp Đắk Lắk chín dẻo giàu béo tốt', 'fruit', 'g', [160, 2.0, 14.7, 8.5, 6.7, 30], [12, 0.6, 0.6, 7, 10, 0, 7], 68, [], 'Nhóm 4 — Quả giàu chất béo không bão hòa MUFA'),
    ing('NL_HONG_XIEM_SAPOCHE', 'Hồng xiêm (Sapoche) chín mềm bỏ sạch hạt', 'fruit', 'g', [83, 0.5, 1.1, 19.9, 5.3, 22], [21, 0.8, 0.1, 3, 14, 0, 12], 45, [], 'Nhóm 4 — Quả chín miền Nam'),
    ing('NL_VU_SUA_CHIN', 'Thịt vú sữa Lò Rèn chín ngọt nạo muỗng', 'fruit', 'g', [67, 1.0, 1.6, 14.6, 1.9, 45], [22, 0.5, 0.2, 4, 9, 0, 6], 62, [], 'Nhóm 4 — Quả chín miền Nam'),
    ing('NL_QUYT_DUONG_NGOT', 'Quýt đường ngọt bóc xơ bỏ hạt', 'fruit', 'g', [47, 0.8, 0.2, 11.2, 1.6, 26], [35, 0.4, 0.1, 34, 32, 0, 2], 52, [], 'Nhóm 4 — Quả có múi giàu Vitamin C'),
    ing('NL_BUOI_NGOT_TACH_TEP', 'Bưởi da xanh / Bưởi Phúc Trạch tách tép bỏ hạt', 'fruit', 'g', [38, 0.7, 0.1, 9.5, 1.1, 48], [23, 0.3, 0.1, 14, 61, 0, 1], 55, [], 'Nhóm 4 — Quả có múi siêu giàu Vitamin C'),
    ing('NL_CHUOI_TAY_SU', 'Chuối tây (Chuối sứ) chín hấp / ăn tươi', 'fruit', 'g', [89, 1.3, 0.3, 21.2, 2.0, 30], [10, 0.5, 0.2, 10, 8, 0, 2], 26, [], 'Nhóm 4 — Quả chín phổ thông'),
    ing('NL_DAU_TAY_CHIN', 'Dâu tây Đà Lạt chín ngọt cắt nhỏ', 'fruit', 'g', [32, 0.7, 0.3, 7.7, 2.0, 6], [16, 0.4, 0.1, 1, 58, 0, 1], 165, [], 'Nhóm 4 — Quả mọng giàu Vitamin C'),
    ing('NL_NHO_KHONG_HAT_CAT_TU', 'Nho ngọt không hạt cắt dọc làm tư (Chống hóc)', 'fruit', 'g', [69, 0.7, 0.2, 18.1, 0.9, 5], [10, 0.4, 0.1, 3, 4, 0, 2], 135, [], 'Nhóm 4 — Quả mọng cắt dọc an toàn'),
    ing('NL_OI_MEM_BO_HAT', 'Ổi lê chín mềm gọt vỏ bỏ hoàn toàn ruột hạt', 'fruit', 'g', [60, 2.1, 0.6, 12.8, 5.2, 25], [18, 0.3, 0.2, 31, 180, 0, 2], 32, [], 'Nhóm 4 — Quả siêu giàu Vitamin C (chỉ cho MG)'),
    ing('NL_THOM_DUA_CHIN_NGOT', 'Thơm (Dứa) chín mật bỏ mắt nấu canh chua', 'fruit', 'g', [50, 0.5, 0.1, 13.1, 1.4, 42], [13, 0.3, 0.1, 3, 47, 0, 1], 28, [], 'Nhóm 4 — Quả nấu canh kích thích tiêu hóa'),
    ing('NL_THIT_GAC_TUOI', 'Thịt gấc chín đỏ nấu xôi / cháo sáng mắt', 'fruit', 'g', [122, 2.1, 7.9, 10.5, 1.8, 65], [36, 1.1, 0.5, 2700, 38, 0, 6], 65, [], 'Nhóm 4 — Quả siêu giàu Beta-Carotene & Lycopene'),

    // =========================================================================
    // NHÓM 7: DẦU ĂN TRẺ EM & GIA VỊ TỰ NHIÊN KIỂM SOÁT NATRI (`spice` — 12 mã)
    // (Giữ nguyên mã gốc NL_DAU_OLIU_TRE_EM)
    // =========================================================================
    ing('NL_DAU_OLIU_TRE_EM', 'Dầu ô liu Extra Virgin trẻ em', 'spice', 'ml', [884, 0, 99.8, 0, 0, 0], [1, 0.4, 0, 0, 0, 0, 2], 220, [], 'Nhóm 5 — Dầu thực vật giàu Omega-9'),
    ing('NL_DAU_GAC_TRE_EM', 'Dầu gấc ép lạnh trẻ em giàu Tiền Vitamin A', 'spice', 'ml', [884, 0, 99.8, 0, 0, 0], [0, 0, 0, 1850, 0, 0, 0], 260, [], 'Nhóm 5 — Dầu thực vật giàu Beta-Carotene'),
    ing('NL_DAU_CA_HOI_TRE_EM', 'Dầu cá hồi tinh luyện khử mùi giàu DHA', 'spice', 'ml', [895, 0, 99.5, 0, 0, 0], [0, 0, 0, 95, 0, 18.0, 0], 320, ['fish'], 'Nhóm 5 — Dầu giàu DHA/EPA & Vitamin D'),
    ing('NL_DAU_ME_THOM', 'Dầu mè (Dầu vừng) nguyên chất trẻ em', 'spice', 'ml', [884, 0, 99.8, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0], 210, ['sesame'], 'Nhóm 5 — Dầu thực vật thơm dịu'),
    ing('NL_DAU_THUC_VAT_TINH', 'Dầu đậu nành / Dầu hướng dương tinh luyện', 'spice', 'ml', [884, 0, 99.9, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0], 58, [], 'Nhóm 5 — Dầu thực vật nấu chín'),
    ing('NL_NUOC_MAM_NHI_NHAT', 'Nước mắm nhĩ cá cơm truyền thống giảm mặn trẻ em', 'spice', 'ml', [65, 12.5, 0, 3.5, 0, 0], [42, 1.2, 0.6, 0, 0, 0, 4200], 135, ['fish'], 'Nhóm 11 — Gia vị kiểm soát chặt Natri (>12m)'),
    ing('NL_MUOI_IOT_VI_LUONG', 'Muối I-ốt tinh khiết (chỉ dùng vi lượng >12m)', 'spice', 'g', [0, 0, 0, 0, 0, 0], [24, 0.3, 0, 0, 0, 0, 38758], 18, [], 'Nhóm 11 — Khoáng I-ốt kiểm soát nghiêm ngặt'),
    ing('NL_DUONG_PHEN_NHAT', 'Đường phèn kết tinh thanh mát (dùng hạn chế)', 'spice', 'g', [386, 0, 0, 99.2, 0, 0], [2, 0.1, 0, 0, 0, 0, 1], 48, [], 'Nhóm 10 — Đường kiểm soát <5% Kcal ngày'),
    ing('NL_GUNG_NGHE_TUOI', 'Gừng tươi / Nghệ tươi khử tanh kháng viêm', 'spice', 'g', [80, 1.8, 0.8, 17.8, 2.0, 15], [16, 0.6, 0.3, 0, 5, 0, 13], 55, [], 'Nhóm 11 — Gia vị thảo mộc tự nhiên'),
    ing('NL_HANH_TOI_PHI', 'Hành tím & Tỏi ta tươi băm phi thơm', 'spice', 'g', [118, 4.5, 0.3, 24.8, 1.8, 14], [32, 1.2, 0.8, 0, 14, 0, 16], 65, [], 'Nhóm 11 — Gia vị kháng sinh tự nhiên Allicin'),
    ing('NL_ME_CHUA_SAU_CHIN', 'Cốt me chín / Quả sấu lọc thịt nấu canh chua thanh', 'spice', 'g', [115, 1.6, 0.3, 26.5, 2.8, 35], [54, 1.8, 0.2, 6, 12, 0, 18], 60, [], 'Nhóm 11 — Gia vị chua tự nhiên an toàn'),
    ing('NL_MAT_ONG_HOA_RUNG', 'Mật ong hoa tự nhiên (CHỈ dùng cho trẻ >= 12 tháng)', 'spice', 'g', [304, 0.3, 0, 82.4, 0.2, 0], [6, 0.4, 0.2, 0, 0.5, 0, 4], 195, [], 'Nhóm 10 — Mật ong (Chống chỉ định < 12 tháng)')
];

module.exports = {
    VIETNAM_STANDARD_INGREDIENTS
};

