/**
 * Bộ Quy chuẩn Pháp lý về Bảo quản Kho Thực phẩm (Đồ tươi / Đồ khô / Đồ mát / Đông lạnh),
 * Định mức Số ngày Lưu kho Tối đa, Hạn Bắt buộc Tiêu hủy và Lưu mẫu Thức ăn 24 giờ
 * áp dụng cho Bếp ăn Tập thể Trường Mầm non tại Việt Nam.
 *
 * Căn cứ pháp lý hiện hành:
 * 1. Luật An toàn thực phẩm số 55/2010/QH12 (Điều 10, 28, 29, 30, 54 - Xử lý thực phẩm không bảo đảm ATTP).
 * 2. Quyết định số 1246/QĐ-BYT ngày 31/03/2017 của Bộ Y tế (Hướng dẫn thực hiện chế độ kiểm thực ba bước
 *    và lưu mẫu thức ăn: Mẫu số 1 kiểm nguyên liệu đầu vào, Mẫu số 5 sổ theo dõi lưu và hủy mẫu thức ăn >= 24h).
 * 3. Nghị định 155/2018/NĐ-CP & Thông tư liên tịch 13/2016/TTLT-BYT-BGDĐT (Điều kiện ATTP bếp ăn trường học).
 * 4. Nghị định 115/2018/NĐ-CP (sửa đổi, bổ sung bởi Nghị định 124/2021/NĐ-CP - Chế tài xử phạt vi phạm quy định
 *    kiểm thực 3 bước, lưu mẫu thức ăn và sử dụng nguyên liệu quá hạn sử dụng).
 * 5. Văn bản hợp nhất 01/VBHN-BGDĐT & TCVN 5603:2023 (Nguyên tắc chung về vệ sinh thực phẩm - FEFO/FIFO).
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Định mức bảo quản chuẩn cho từng phân nhóm thực phẩm trong kho bếp mầm non.
 * - `storageType`: 'fresh' (Đồ tươi) | 'chilled' (Đồ mát/Sữa) | 'frozen' (Đồ cấp đông) | 'dry' (Đồ khô & Gia vị)
 * - `maxStorageDays`: Số ngày lưu kho tối đa cho phép kể từ ngày nhập kho tại bếp ăn bán trú.
 * - `hardCapDays`: Trần tối đa tuyệt đối không được đặt hạn vượt quá (trừ khi đổi chế độ bảo quản hợp lệ).
 * - `nearExpiryDays`: Cảnh báo cận hạn trước bao nhiêu ngày để ưu tiên xuất FEFO hoặc xử lý cuối ngày.
 */
const STORAGE_GROUP_REGULATIONS = {
    fresh_meat_seafood: {
        code: 'fresh_meat_seafood',
        storageType: 'fresh',
        storageTypeLabelVi: 'Đồ tươi sống (Dùng ngắn ngày)',
        labelVi: 'Thịt, Cá, Tôm, Hải sản, Đậu phụ & Bún tươi',
        maxStorageDays: 1,
        hardCapDays: 2,
        nearExpiryDays: 0,
        recommendedTemp: '0°C – 4°C (Tủ mát sơ chế trong ngày)',
        defaultLocation: 'Kho mát thực phẩm tươi (0–4°C)',
        shelfRuleVi: 'Nhập sáng có kiểm thực Bước 1, chế biến dùng hết trong ngày (tối đa không quá 24–48 giờ ở 0–4°C). Nếu không dùng hết trong hạn phải lập biên bản tiêu hủy ngay, tuyệt đối không để qua ngày cho trẻ ăn.',
        legalBasisVi: 'Quyết định 1246/QĐ-BYT (Mẫu số 1 - Kiểm thực Bước 1) & Luật ATTP 55/2010/QH12'
    },
    fresh_leafy_veg: {
        code: 'fresh_leafy_veg',
        storageType: 'fresh',
        storageTypeLabelVi: 'Đồ tươi sống (Rau lá & Nấm tươi)',
        labelVi: 'Rau ăn lá, Rau thơm, Giá đỗ & Nấm tươi',
        maxStorageDays: 2,
        hardCapDays: 3,
        nearExpiryDays: 1,
        recommendedTemp: '4°C – 8°C (Ngăn mát rau tươi)',
        defaultLocation: 'Kho mát rau củ tươi (4–8°C)',
        shelfRuleVi: 'Nhặt sạch lá dập úa trước khi đưa vào tủ mát 4–8°C, lưu tối đa 1–2 ngày. Quá 2 ngày hoặc có dấu hiệu héo nhớt/dập nát bắt buộc loại bỏ, tiêu hủy.',
        legalBasisVi: 'Quyết định 1246/QĐ-BYT & TTLT 13/2016/TTLT-BYT-BGDĐT'
    },
    fresh_root_fruit: {
        code: 'fresh_root_fruit',
        storageType: 'fresh',
        storageTypeLabelVi: 'Đồ tươi (Củ quả & Trái cây)',
        labelVi: 'Rau củ vỏ cứng & Trái cây tươi tráng miệng',
        maxStorageDays: 7,
        hardCapDays: 14,
        nearExpiryDays: 2,
        recommendedTemp: '6°C – 12°C hoặc kệ thoáng mát',
        defaultLocation: 'Kho mát rau củ tươi (4–8°C)',
        shelfRuleVi: 'Kê trên giá thông thoáng cách sàn ≥ 15cm, lưu tối đa 5–7 ngày. Củ mọc mầm (khoai tây mọc mầm chứa Solanin), dập thối hoặc mốc vỏ bắt buộc tiêu hủy ngay.',
        legalBasisVi: 'Luật ATTP 55/2010/QH12 (Điều 10, 54) & TCVN 5603:2023'
    },
    fresh_egg: {
        code: 'fresh_egg',
        storageType: 'fresh',
        storageTypeLabelVi: 'Đồ tươi (Trứng gia cầm)',
        labelVi: 'Trứng gà, Trứng vịt, Trứng cút tươi',
        maxStorageDays: 10,
        hardCapDays: 15,
        nearExpiryDays: 2,
        recommendedTemp: '4°C – 8°C (Khay riêng trong tủ mát)',
        defaultLocation: 'Kho mát thực phẩm tươi (0–4°C)',
        shelfRuleVi: 'Xếp khay riêng tránh nhiễm chéo Salmonella, lưu tối đa 7–10 ngày ở 4–8°C (nhiệt độ phòng không quá 5–7 ngày). Trứng nứt vỡ, loãng lòng phải hủy bỏ.',
        legalBasisVi: 'Quyết định 1246/QĐ-BYT & TCVN 5603:2023'
    },
    chilled_dairy: {
        code: 'chilled_dairy',
        storageType: 'chilled',
        storageTypeLabelVi: 'Đồ bảo quản lạnh (Sữa & Chế phẩm)',
        labelVi: 'Sữa thanh trùng, Sữa chua, Phô mai, Váng sữa',
        maxStorageDays: 14,
        hardCapDays: 45,
        nearExpiryDays: 3,
        recommendedTemp: '2°C – 6°C (Tủ mát sữa chuyên dụng)',
        defaultLocation: 'Tủ mát sữa & chế phẩm (2–6°C)',
        shelfRuleVi: 'Bảo quản liên tục ở 2–6°C theo hạn nhà sản xuất (tối đa lưu kho tại trường 14 ngày với hàng lạnh ngắn ngày). Sản phẩm đã mở nắp phải dùng ngay trong bữa, hộp phồng móp phải hủy.',
        legalBasisVi: 'Nghị định 155/2018/NĐ-CP & Quyết định 1246/QĐ-BYT'
    },
    frozen_food: {
        code: 'frozen_food',
        storageType: 'frozen',
        storageTypeLabelVi: 'Đồ cấp đông sâu (≤ -18°C)',
        labelVi: 'Thịt, Cá, Thủy hải sản cấp đông có nhãn lô',
        maxStorageDays: 30,
        hardCapDays: 90,
        nearExpiryDays: 5,
        recommendedTemp: '≤ -18°C (Tủ đông chuyên dụng)',
        defaultLocation: 'Tủ đông thực phẩm (-18°C)',
        shelfRuleVi: 'Trữ đông liên tục ≤ -18°C có tem ngày nhập & HSD gốc, lưu tại bếp tối đa 30 ngày. Sau khi rã đông bắt buộc chế biến hết trong ngày, nghiêm cấm cấp đông lại.',
        legalBasisVi: 'TCVN 5603:2023 & Quyết định 1246/QĐ-BYT'
    },
    dry_grain_packaging: {
        code: 'dry_grain_packaging',
        storageType: 'dry',
        storageTypeLabelVi: 'Đồ khô (Gạo, Đậu hạt, Bún/Miến khô, Sữa bột/UHT)',
        labelVi: 'Gạo, Ngũ cốc, Đậu hạt, Nấm khô, Sữa hộp UHT/Bột',
        maxStorageDays: 90,
        hardCapDays: 365,
        nearExpiryDays: 7,
        recommendedTemp: '15°C – 25°C · Độ ẩm < 70%',
        defaultLocation: 'Kho khô thoáng mát (Kệ cách sàn ≥ 15cm)',
        shelfRuleVi: 'Xếp trên giá/pallet cách sàn ≥ 15–20cm, cách tường ≥ 20cm, cách trần ≥ 50cm; xuất kho theo nguyên tắc FEFO (Hết hạn trước xuất trước). Tuyệt đối tiêu hủy ngay nếu ẩm mốc, mối mọt (nguy cơ độc tố vi nấm Aflatoxin) hoặc quá hạn.',
        legalBasisVi: 'Luật ATTP 55/2010/QH12, Nghị định 155/2018/NĐ-CP & TCVN 5603:2023'
    },
    dry_spice_oil: {
        code: 'dry_spice_oil',
        storageType: 'dry',
        storageTypeLabelVi: 'Đồ khô (Gia vị, Dầu ăn, Nước mắm đóng chai)',
        labelVi: 'Dầu thực vật, Nước mắm, Muối i-ốt, Đường, Gia vị đóng gói',
        maxStorageDays: 180,
        hardCapDays: 365,
        nearExpiryDays: 14,
        recommendedTemp: '15°C – 25°C · Tránh ánh nắng trực tiếp',
        defaultLocation: 'Kho khô gia vị (Kệ kín nắp)',
        shelfRuleVi: 'Chỉ nhập gia vị có nhãn mác, nguồn gốc rõ ràng và còn hạn dùng. Đậy kín nắp sau khi mở, ghi ngày mở nắp; tiêu hủy ngay khi hết hạn hoặc biến màu/mùi khét.',
        legalBasisVi: 'Quyết định 1246/QĐ-BYT (Bước 1) & Nghị định 115/2018/NĐ-CP'
    }
};

const STORAGE_TYPE_SUMMARY = {
    fresh: {
        key: 'fresh',
        labelVi: 'Đồ tươi sống',
        shortVi: 'Đồ tươi',
        badgeBg: '#ECFDF5',
        badgeColor: '#065F46'
    },
    chilled: {
        key: 'chilled',
        labelVi: 'Đồ bảo quản mát',
        shortVi: 'Đồ mát',
        badgeBg: '#E0F2FE',
        badgeColor: '#075985'
    },
    frozen: {
        key: 'frozen',
        labelVi: 'Đồ đông lạnh (-18°C)',
        shortVi: 'Đông lạnh',
        badgeBg: '#EEF2FF',
        badgeColor: '#3730A3'
    },
    dry: {
        key: 'dry',
        labelVi: 'Đồ khô & Đóng gói',
        shortVi: 'Đồ khô',
        badgeBg: '#FEF3C7',
        badgeColor: '#92400E'
    }
};

const DISPOSAL_REASON_OPTIONS = [
    {
        code: 'expired_shelf_life',
        labelVi: 'Quá hạn lưu kho quy định / Hết hạn sử dụng trên nhãn'
    },
    {
        code: 'sensory_spoilage',
        labelVi: 'Biến đổi cảm quan (Ôi thiu, dập úa, ẩm mốc, mối mọt, mùi lạ)'
    },
    {
        code: 'damaged_packaging',
        labelVi: 'Rách hở bao bì, phồng hộp, mất tem nhãn truy xuất'
    },
    {
        code: 'cold_chain_breach',
        labelVi: 'Sự cố mất nhiệt độ tủ bảo quản / Đã rã đông dư cuối ngày'
    },
    {
        code: 'step1_rejected_return',
        labelVi: 'Loại bỏ / Trả nhà cung cấp ngay tại Bước 1 Kiểm thực đầu vào'
    }
];

const DISPOSAL_METHOD_OPTIONS = [
    {
        code: 'bio_waste_treatment',
        labelVi: 'Biến tính & bàn giao thu gom rác hữu cơ/sinh học theo quy định vệ sinh môi trường'
    },
    {
        code: 'return_supplier_record',
        labelVi: 'Lập biên bản trả lại nhà cung cấp (có chữ ký đối chứng)'
    },
    {
        code: 'sealed_destruction',
        labelVi: 'Niêm phong biệt trữ & tiêu hủy dưới sự giám sát của Y tế / BGH'
    }
];

/**
 * Chuẩn pháp lý Lưu mẫu thức ăn 24h theo Quyết định 1246/QĐ-BYT (Mẫu số 5) & NĐ 115/2018/NĐ-CP.
 */
const FOOD_SAMPLE_REGULATION_1246 = {
    code: 'QD_1246_2017_BYT_MAU_SO_5',
    titleVi: 'Quyết định số 1246/QĐ-BYT ngày 31/03/2017 của Bộ Y tế (Phụ lục — Mẫu số 5: Biểu mẫu theo dõi lưu và hủy mẫu thức ăn)',
    penaltyCitationVi: 'Nghị định 115/2018/NĐ-CP (Điều 15, sửa đổi bởi Nghị định 124/2021/NĐ-CP): Xử phạt vi phạm không thực hiện hoặc thực hiện không đúng quy định về kiểm thực 3 bước và lưu mẫu thức ăn.',
    minServingsThreshold: 30,
    minSolidWeightGram: 100,
    minLiquidVolumeMl: 150,
    minTempCelsius: 2,
    maxTempCelsius: 8,
    minRetentionHours: 24,
    maxRecommendedRetentionHours: 48,
    rulesVi: [
        'Tất cả món ăn của bữa bán trú (kể cả món mặn, xào, canh, cơm/cháo, tráng miệng, sữa/đồ ăn phụ) đều phải lấy mẫu riêng từng hộp trước khi ăn hoặc trước khi chia về lớp.',
        'Định lượng mẫu tối thiểu: Thức ăn đặc, khô, rau, quả ≥ 100 gam (g); Thức ăn lỏng (canh, súp, cháo loãng, sữa, nước uống) ≥ 150 mililit (ml).',
        'Dụng cụ lưu mẫu phải có nắp đậy kín, đã rửa sạch và tiệt trùng; dán nhãn niêm phong có chữ ký người lấy mẫu & người chứng kiến.',
        'Bảo quản mẫu lưu trong tủ lạnh chuyên dụng riêng biệt ở nhiệt độ từ 2°C đến 8°C liên tục ít nhất 24 giờ.',
        'Sau đủ 24 giờ, nếu không có nghi ngờ ngộ độc thực phẩm hoặc yêu cầu của cơ quan y tế thì tiến hành hủy mẫu, ghi rõ giờ hủy và người hủy vào Sổ Mẫu số 5 (không để mẫu cũ tồn đọng quá 48 giờ gây nhiễm chéo tủ lưu mẫu).'
    ]
};

/**
 * Tự động phân loại Nhóm bảo quản kho (Đồ tươi / Đồ khô / Đồ mát / Đông lạnh)
 * và định mức số ngày lưu tối đa cho bất kỳ nguyên liệu nào.
 *
 * @param {Object} ingredient - Bản ghi `IngredientMaster` hoặc thông tin `{ name, category, storageGroup, maxStorageDays }`
 * @param {String} [storageModeOverride] - Cho phép Bếp chọn `'frozen'` khi nhập thịt/cá cấp đông `-18°C`
 * @returns {Object} Quy chuẩn lưu kho đầy đủ
 */
const resolveIngredientStoragePolicy = (ingredient = {}, storageModeOverride = '') => {
    const explicitMode = String(storageModeOverride || '').trim().toLowerCase();
    if (explicitMode === 'frozen' || explicitMode === 'frozen_food') {
        return { ...STORAGE_GROUP_REGULATIONS.frozen_food };
    }

    const explicitGroup = String(ingredient?.storageGroup || '').trim();
    if (explicitGroup && STORAGE_GROUP_REGULATIONS[explicitGroup] && !explicitMode) {
        const base = STORAGE_GROUP_REGULATIONS[explicitGroup];
        const customDays = Number(ingredient?.maxStorageDays);
        return {
            ...base,
            maxStorageDays: Number.isFinite(customDays) && customDays > 0
                ? Math.min(customDays, base.hardCapDays)
                : base.maxStorageDays
        };
    }

    const name = String(ingredient?.name || ingredient?.ingredientName || '').toLowerCase().trim();
    const category = String(ingredient?.category || '').toLowerCase().trim();

    // 1. Nhận diện thực phẩm cấp đông ghi rõ trong tên
    if (/đông lạnh|cấp đông/.test(name)) {
        return { ...STORAGE_GROUP_REGULATIONS.frozen_food };
    }

    // 2. Nhận diện Trứng gia cầm tươi
    if (/trứng gà|trứng vịt|trứng cút|^trứng\b/.test(name)) {
        return { ...STORAGE_GROUP_REGULATIONS.fresh_egg };
    }

    // 3. Nhận diện Đồ khô (nấm hương khô, mộc nhĩ khô, tôm khô, bún khô, miến dong, phở khô, sữa bột, sữa hộp UHT...)
    if (/khô\b|miến|mộc nhĩ|hạt sen khô|đậu xanh|đậu đỏ|đậu đen|đậu nành hạt|hạt điều|óc chó|hạnh nhân|vừng|mè|yến mạch|bột mì|bột năng|bột gạo|gạo |nếp |sữa bột|sữa đặc/.test(name)) {
        return { ...STORAGE_GROUP_REGULATIONS.dry_grain_packaging };
    }

    // 4. Nhận diện Đậu phụ tươi / Bún tươi / Phở tươi / Bánh cuốn tươi -> Đồ tươi dùng trong ngày!
    if (/đậu phụ|đậu hũ|bún tươi|phở tươi|bánh phở|giò sống|mọc sống/.test(name)) {
        return { ...STORAGE_GROUP_REGULATIONS.fresh_meat_seafood };
    }

    // 5. Phân loại theo `category` chuẩn của IngredientMaster
    if (category === 'meat' || category === 'seafood') {
        return { ...STORAGE_GROUP_REGULATIONS.fresh_meat_seafood };
    }

    if (category === 'dairy') {
        if (/sữa hộp|tiệt trùng|uht|sữa bột|sữa đặc|sữa hạt đóng hộp/.test(name)) {
            return { ...STORAGE_GROUP_REGULATIONS.dry_grain_packaging };
        }
        return { ...STORAGE_GROUP_REGULATIONS.chilled_dairy };
    }

    if (category === 'vegetable') {
        // Phân biệt Rau ăn lá / giá đỗ / nấm tươi (1-2 ngày) vs Củ quả vỏ cứng (5-7 ngày)
        if (/bí đỏ|bí xanh|bí đao|cà rốt|khoai tây|khoai lang|khoai sọ|khoai môn|su hào|củ cải|su su|hành tây|củ dền|ngô ngọt|bắp mỹ|cà chua/.test(name)) {
            return { ...STORAGE_GROUP_REGULATIONS.fresh_root_fruit };
        }
        return { ...STORAGE_GROUP_REGULATIONS.fresh_leafy_veg };
    }

    if (category === 'fruit') {
        return { ...STORAGE_GROUP_REGULATIONS.fresh_root_fruit };
    }

    if (category === 'dry_grain') {
        return { ...STORAGE_GROUP_REGULATIONS.dry_grain_packaging };
    }

    if (category === 'spice') {
        // Hành lá, rau mùi, thì là, gừng/tỏi/hành khô
        if (/hành lá|rau mùi|ngò|thì là|húng|tía tô|hành hoa/.test(name)) {
            return { ...STORAGE_GROUP_REGULATIONS.fresh_leafy_veg };
        }
        return { ...STORAGE_GROUP_REGULATIONS.dry_spice_oil };
    }

    // Fallback an toàn cho nhóm `other`
    if (/thịt|cá |tôm|cua|mực|ngao|nghêu|hến|lươn|ếch|gà |vịt |bò |heo |lợn |sườn|gan |tim /.test(name)) {
        return { ...STORAGE_GROUP_REGULATIONS.fresh_meat_seafood };
    }
    if (/rau |cải |mồng tơi|rền|muống|ngót|xà lách|nấm |giá đỗ/.test(name)) {
        return { ...STORAGE_GROUP_REGULATIONS.fresh_leafy_veg };
    }
    if (/dầu |mắm|muối|đường|hạt nêm|bột ngọt|nước tương|xì dầu|giấm/.test(name)) {
        return { ...STORAGE_GROUP_REGULATIONS.dry_spice_oil };
    }

    return { ...STORAGE_GROUP_REGULATIONS.dry_grain_packaging };
};

/**
 * Tính toán hạn lưu kho tối đa cho phép và ngày bắt buộc tiêu hủy của một lô hàng.
 *
 * @param {Object} params
 * @param {Date|String} params.importedAt - Thời điểm nhập kho
 * @param {Date|String} [params.expiryDate] - Hạn sử dụng do người nhập truyền lên / trên bao bì NSX
 * @param {Object} params.policy - Kết quả từ `resolveIngredientStoragePolicy`
 * @param {Date} params.todayStart - Mốc 00:00 ngày làm việc hiện tại
 * @returns {Object} `{ effectiveExpiryDate, maxAllowedExpiryDate, daysRemaining, lotComplianceStatus, mustDisposeNow }`
 */
const evaluateLotShelfLifeCompliance = ({ importedAt, expiryDate, policy, todayStart }) => {
    const resolvedPolicy = policy || STORAGE_GROUP_REGULATIONS.dry_grain_packaging;
    const baseImportDate = importedAt ? new Date(importedAt) : new Date();
    const importDayStart = new Date(Date.UTC(
        baseImportDate.getUTCFullYear(),
        baseImportDate.getUTCMonth(),
        baseImportDate.getUTCDate()
    ));
    const maxDays = Number(resolvedPolicy.maxStorageDays) || 7;
    const maxAllowedExpiryDate = new Date(importDayStart.getTime() + maxDays * DAY_MS);

    const rawExpiry = expiryDate ? new Date(expiryDate) : maxAllowedExpiryDate;
    const hardCapExpiryDate = new Date(importDayStart.getTime() + (resolvedPolicy.hardCapDays || maxDays) * DAY_MS);
    const exceedsRecommendedDays = rawExpiry.getTime() > maxAllowedExpiryDate.getTime();
    const exceedsHardCapDays = rawExpiry.getTime() > hardCapExpiryDate.getTime();
    // Ngày bắt buộc tiêu hủy lấy mốc sớm hơn giữa HSD trên nhãn và trần an toàn của nhóm thực phẩm tươi sống
    const effectiveDisposeDate = resolvedPolicy.storageType === 'fresh' && rawExpiry > hardCapExpiryDate
        ? hardCapExpiryDate
        : rawExpiry;
    const refToday = todayStart || new Date();

    const diffDays = Math.floor((effectiveDisposeDate.getTime() - refToday.getTime()) / DAY_MS);
    const nearWindow = Math.max(3, Number(resolvedPolicy.nearExpiryDays ?? 3));

    let lotStatus = 'available';
    if (effectiveDisposeDate < refToday) {
        lotStatus = 'expired';
    } else if (diffDays <= nearWindow) {
        lotStatus = 'near_expiry';
    }

    return {
        storageType: resolvedPolicy.storageType,
        storageTypeLabelVi: resolvedPolicy.storageTypeLabelVi,
        storageGroup: resolvedPolicy.code,
        storageGroupLabelVi: resolvedPolicy.labelVi,
        maxStorageDays: maxDays,
        hardCapDays: resolvedPolicy.hardCapDays || maxDays,
        nearExpiryDays: Number(resolvedPolicy.nearExpiryDays ?? 1),
        recommendedTemp: resolvedPolicy.recommendedTemp,
        defaultLocation: resolvedPolicy.defaultLocation,
        shelfRuleVi: resolvedPolicy.shelfRuleVi,
        legalBasisVi: resolvedPolicy.legalBasisVi,
        recommendedMaxExpiryDate: maxAllowedExpiryDate,
        mustDisposeDate: effectiveDisposeDate,
        exceedsRecommendedDays,
        exceedsHardCapDays,
        daysRemaining: diffDays,
        mustDisposeNow: effectiveDisposeDate < refToday,
        disposeDueToday: diffDays === 0,
        computedStatus: lotStatus
    };
};

module.exports = {
    DAY_MS,
    STORAGE_GROUP_REGULATIONS,
    STORAGE_TYPE_SUMMARY,
    DISPOSAL_REASON_OPTIONS,
    DISPOSAL_METHOD_OPTIONS,
    FOOD_SAMPLE_REGULATION_1246,
    resolveIngredientStoragePolicy,
    evaluateLotShelfLifeCompliance
};
