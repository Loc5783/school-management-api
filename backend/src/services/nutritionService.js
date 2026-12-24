const Student = require('../models/zone3_school/Student');
const StudentAttendance = require('../models/zone3_school/StudentAttendance');
const StudentLeaveRequest = require('../models/zone3_school/StudentLeaveRequest');
const Classroom = require('../models/zone3_school/Classroom');
const Dish = require('../models/zone5_nutrition/Dish');
const Menu = require('../models/zone5_nutrition/Menu');
const MealServing = require('../models/zone5_nutrition/MealServing');
const ClassMealCancellation = require('../models/zone5_nutrition/ClassMealCancellation');
const Inventory = require('../models/zone5_nutrition/Inventory');
const IngredientMaster = require('../models/zone5_nutrition/IngredientMaster');
const InventoryTransaction = require('../models/zone5_nutrition/InventoryTransaction');
const Supplier = require('../models/zone5_nutrition/Supplier');
const FoodSample = require('../models/zone5_nutrition/FoodSample');
const FeeSchedule = require('../models/zone4_finance/FeeSchedule');
const Tenant = require('../models/zone1_system/Tenant');

// Số ngày ăn tính phí trong tháng (khớp quy ước hoàn tiền ăn trong financeController: mealFee / 22)
const MEAL_FEE_BILLABLE_DAYS_PER_MONTH = 22;
const { addWorkDays, getWorkDate, getWorkDateRange, startOfWorkDate, DEFAULT_SCHOOL_TIMEZONE } = require('../utils/dateHelpers');
const { enrichDishScientificProfile } = require('./pediatricNutritionScienceService');
const { resolveIngredientStoragePolicy, evaluateLotShelfLifeCompliance } = require('./foodStorageRegulationService');
const { MORNING_REPORT_CUTOFF_MINUTES_VN, getVietnamClockParts } = require('./mealReportingService');
const { getVietnameseLunarDate } = require('../utils/vietnameseLunarCalendar');
const {
    isNegativeHealthValue,
    normalizeAllergiesDeclaration,
    normalizeMedicalDeclaration,
    normalizeDietaryDeclaration,
    stripVietnameseDiacritics
} = require('../utils/healthDeclarationNormalizer');
const {
    resolveAllergenGroups,
    formatSingleAllergyDisplay,
    extractDishAllergenCodes,
    stripAllergenNegationClauses
} = require('../utils/allergenFormatter');

// Danh mục dị nguyên chuẩn hoá để dữ liệu món ăn và hồ sơ học sinh đối chiếu chính xác
const ALLERGEN_CODES = [
    'gluten', 'crustacean', 'fish', 'egg', 'milk',
    'peanut', 'soy', 'sesame', 'tree_nut', 'mollusc'
];

const ALLERGEN_ALIASES = {
    gluten: ['gluten', 'wheat', 'lúa mì', 'lua mi', 'bot mi', 'bột mì', 'celiac'],
    crustacean: ['crustacean', 'shrimp', 'crab', 'shellfish', 'seafood', 'tôm', 'tom', 'cua', 'ghẹ', 'giáp xác'],
    fish: ['fish', 'cá', 'cá hồi', 'ca hoi', 'cá quả', 'cá lóc', 'cá thu', 'cá basa'],
    egg: ['egg', 'trứng', 'trung'],
    milk: ['milk', 'dairy', 'lactose', 'sữa', 'sua', 'sữa bò', 'sua bo'],
    peanut: ['peanut', 'đậu phộng', 'dau phong', 'lạc'],
    soy: ['soy', 'soybean', 'đậu nành', 'dau nanh'],
    sesame: ['sesame', 'mè', 'vừng', 'vung'],
    tree_nut: ['tree_nut', 'hạt cây', 'hạnh nhân', 'hạt điều', 'óc chó'],
    mollusc: ['mollusc', 'nhuyễn thể', 'nghêu', 'ngao', 'sò', 'ốc', 'mực']
};

const ALLERGEN_LABELS_VI = {
    gluten: 'Gluten / Lúa mì',
    crustacean: 'Tôm, cua (Giáp xác)',
    fish: 'Cá',
    egg: 'Trứng',
    milk: 'Sữa bò / Lactose',
    peanut: 'Đậu phộng (Lạc)',
    soy: 'Đậu nành',
    sesame: 'Mè / Vừng',
    tree_nut: 'Hạt cây (Óc chó, Hạnh nhân, Điều...)',
    mollusc: 'Nghêu, sò, ốc, mực (Nhuyễn thể)'
};

const DIETARY_RESTRICTION_LABELS_VI = {
    vegetarian: 'Chế độ ăn chay trường',
    vegetarian_lunar: 'Chế độ ăn chay ngày Rằm / Mùng 1',
    no_pork: 'Chế độ ăn không thịt lợn',
    no_beef: 'Chế độ ăn không thịt bò',
    no_seafood: 'Chế độ ăn không hải sản (Tôm, cua, cá, nhuyễn thể)',
    no_allium: 'Kiêng hành, tỏi, hẹ',
    low_sugar_no_spicy: 'Hạn chế đường, không gia vị cay',
    g6pd_deficiency: 'Thiếu men G6PD (Kiêng đậu tằm, bạc hà)'
};

const FOOD_TEXTURE_LABELS_VI = {
    regular: 'Cơm thường',
    soft_rice: 'Cơm nát / Thức ăn hầm mềm',
    porridge_pureed: 'Ăn cháo / Đồ xay nhuyễn'
};

/**
 * Việt hóa hoàn toàn đơn vị tính nguyên liệu thực phẩm.
 * Ví dụ: `piece` với Trứng gà -> `quả`, với Bánh -> `cái`; `l` -> `lít`; `box` -> `hộp`.
 */
const formatNutritionUnitVi = (unit, itemName = '') => {
    const raw = String(unit || '').trim().toLowerCase();
    if (!raw) return 'đơn vị';
    if (raw === 'piece' || raw === 'pcs') {
        return /trứng|chanh|cam|quýt|táo|lê|chuối|cà chua|ổi|xoài|bưởi|dừa|bí/i.test(String(itemName || ''))
            ? 'quả'
            : 'cái';
    }
    const map = {
        kg: 'kg',
        g: 'g',
        l: 'lít',
        liter: 'lít',
        ml: 'ml',
        box: 'hộp',
        can: 'lon',
        pack: 'gói',
        bottle: 'chai',
        quả: 'quả',
        cái: 'cái',
        lít: 'lít',
        hộp: 'hộp',
        lon: 'lon',
        gói: 'gói',
        chai: 'chai'
    };
    return map[raw] || unit;
};

const cleanTestTag = (str = '') => String(str || '').replace(/\s*\((?:TN|Test|Thử nghiệm)\)\s*/gi, ' ').replace(/\s{2,}/g, ' ').trim();

// NOTE: Bắt buộc lọc tường minh `{ tenantId: null }` ở chế độ đơn trường (Legacy) thay vì `{}`
// để ngăn chặn rò rỉ dữ liệu chéo giữa các trường SaaS khi `tenantId` truyền vào là null.
const buildServiceTenantFilter = (tenantId = null) => (tenantId ? { tenantId } : { tenantId: null });

const normalizedTenantCache = new Map();
const NORMALIZE_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_NORMALIZE_CACHE_SIZE = 1000;

const setBoundedNormalizedCache = (key, timestamp) => {
    if (normalizedTenantCache.size >= MAX_NORMALIZE_CACHE_SIZE && !normalizedTenantCache.has(key)) {
        const oldestKey = normalizedTenantCache.keys().next().value;
        if (oldestKey !== undefined) normalizedTenantCache.delete(oldestKey);
    }
    normalizedTenantCache.set(key, timestamp);
};

/**
 * Tự động chuẩn hóa dữ liệu mẫu thử nghiệm sang dữ liệu thực tế tiếng Việt (an toàn theo từng `tenantId`):
 * - Gỡ bỏ hậu tố `(TN)` trên Món ăn, Nguyên liệu, Tồn kho, Nhật ký kho, Thực đơn, Mẫu lưu.
 * - Đổi tên `"NCC Thử nghiệm"` thành đơn vị cung ứng thực phẩm thực tế `"Công ty Thực phẩm Sạch An Việt"`.
 */
const normalizeRealKitchenDataForTenant = async (tenantId = null, force = false) => {
    // Tự động đổi tên dữ liệu (gỡ "(TN)", đổi "NCC Thử nghiệm" sang tên công ty) chỉ dành cho bản DEMO:
    // trên dữ liệu thật không được âm thầm sửa tên NCC / nguyên liệu. Gọi thủ công (force) vẫn chạy.
    if (!force && process.env.KITCHEN_DEMO_DATA_NORMALIZE !== 'true') {
        return { cleaned: false, skippedByPolicy: true };
    }
    const cacheKey = tenantId ? String(tenantId) : 'default';
    const isTestEnv = process.env.NODE_ENV === 'test';
    const lastCheckedAt = normalizedTenantCache.get(cacheKey) || 0;
    if (!force && !isTestEnv && Date.now() - lastCheckedAt < NORMALIZE_CACHE_TTL_MS) {
        return { cleaned: false, skippedByCache: true };
    }

    const tenantFilter = buildServiceTenantFilter(tenantId);
    const testPattern = /\((?:TN|Test|Thử nghiệm)\)|NCC Thử nghiệm/i;

    const [dirtyDishCount, dirtyIngCount, dirtyInvCount, dirtySupplierCount] = await Promise.all([
        Dish.countDocuments({ ...tenantFilter, isSystemTemplate: { $ne: true }, name: testPattern }),
        IngredientMaster.countDocuments({ ...tenantFilter, isSystemStandard: { $ne: true }, name: testPattern }),
        Inventory.countDocuments({
            ...tenantFilter,
            $or: [{ ingredientName: testPattern }, { supplierName: testPattern }]
        }),
        Supplier.countDocuments({ ...tenantFilter, name: testPattern })
    ]);

    if (dirtyDishCount + dirtyIngCount + dirtyInvCount + dirtySupplierCount === 0) {
        setBoundedNormalizedCache(cacheKey, Date.now());
        return { cleaned: false, updatedCount: 0 };
    }

    let updatedCount = 0;

    // 1. Làm sạch Món ăn riêng của trường (không chạm Kho Chuẩn Hệ thống)
    if (dirtyDishCount > 0) {
        const dirtyDishes = await Dish.find({ ...tenantFilter, isSystemTemplate: { $ne: true }, name: testPattern }).select('_id name ingredients').lean();
        const dishOps = dirtyDishes.map((d) => {
            const nextIngredients = Array.isArray(d.ingredients)
                ? d.ingredients.map((ing) => ({
                    ...ing,
                    ingredientName: cleanTestTag(ing.ingredientName)
                }))
                : d.ingredients;
            return {
                updateOne: {
                    filter: { _id: d._id, ...tenantFilter, isSystemTemplate: { $ne: true } },
                    update: { $set: { name: cleanTestTag(d.name), ingredients: nextIngredients } }
                }
            };
        });
        if (dishOps.length) {
            await Dish.bulkWrite(dishOps, { ordered: false });
            updatedCount += dishOps.length;
        }
    }

    // 2. Làm sạch Nguyên liệu gốc của trường (không chạm Bảng Chuẩn 100g Hệ thống)
    if (dirtyIngCount > 0) {
        const dirtyIngs = await IngredientMaster.find({ ...tenantFilter, isSystemStandard: { $ne: true }, name: testPattern }).select('_id name').lean();
        const ingOps = dirtyIngs.map((ing) => ({
            updateOne: {
                filter: { _id: ing._id, ...tenantFilter, isSystemStandard: { $ne: true } },
                update: { $set: { name: cleanTestTag(ing.name) } }
            }
        }));
        if (ingOps.length) {
            await IngredientMaster.bulkWrite(ingOps, { ordered: false });
            updatedCount += ingOps.length;
        }
    }

    // 3. Làm sạch Nhà cung cấp & Lô tồn kho & Giao dịch kho
    if (dirtySupplierCount > 0) {
        await Supplier.updateMany(
            { ...tenantFilter, name: /NCC Thử nghiệm/i },
            { $set: { name: 'Công ty Thực phẩm Sạch An Việt' } }
        );
    }

    if (dirtyInvCount > 0) {
        const dirtyLots = await Inventory.find({
            ...tenantFilter,
            $or: [{ ingredientName: testPattern }, { supplierName: testPattern }]
        }).select('_id ingredientName supplierName').lean();

        const invOps = dirtyLots.map((lot) => ({
            updateOne: {
                filter: { _id: lot._id },
                update: {
                    $set: {
                        ingredientName: cleanTestTag(lot.ingredientName),
                        supplierName: /NCC Thử nghiệm/i.test(lot.supplierName || '')
                            ? 'Công ty Thực phẩm Sạch An Việt'
                            : cleanTestTag(lot.supplierName)
                    }
                }
            }
        }));
        if (invOps.length) {
            await Inventory.bulkWrite(invOps, { ordered: false });
            updatedCount += invOps.length;
        }
    }

    const dirtyTxs = await InventoryTransaction.find({
        ...tenantFilter,
        $or: [{ ingredientName: testPattern }, { supplierName: testPattern }]
    }).select('_id ingredientName supplierName').limit(500).lean();

    if (dirtyTxs.length > 0) {
        await InventoryTransaction.bulkWrite(
            dirtyTxs.map((tx) => ({
                updateOne: {
                    filter: { _id: tx._id },
                    update: {
                        $set: {
                            ingredientName: cleanTestTag(tx.ingredientName),
                            supplierName: /NCC Thử nghiệm/i.test(tx.supplierName || '')
                                ? 'Công ty Thực phẩm Sạch An Việt'
                                : cleanTestTag(tx.supplierName || '')
                        }
                    }
                }
            })),
            { ordered: false }
        );
    }

    // 4. Làm sạch tên món nhúng sẵn trong Menu tuần & Sổ lưu mẫu
    const menusWithTestTag = await Menu.find({ ...tenantFilter }).select('_id days').limit(200).lean();
    const menuOps = [];
    for (const m of menusWithTestTag) {
        const rawJson = JSON.stringify(m.days || []);
        if (!testPattern.test(rawJson)) continue;
        const cleanedDays = JSON.parse(rawJson.replace(/\s*\((?:TN|Test|Thử nghiệm)\)/gi, ''));
        menuOps.push({
            updateOne: {
                filter: { _id: m._id },
                update: { $set: { days: cleanedDays } }
            }
        });
    }
    if (menuOps.length > 0) {
        await Menu.bulkWrite(menuOps, { ordered: false });
        updatedCount += menuOps.length;
    }

    const dirtySamples = await FoodSample.find({ ...tenantFilter, dishName: testPattern }).select('_id dishName').limit(200).lean();
    if (dirtySamples.length > 0) {
        await FoodSample.bulkWrite(
            dirtySamples.map((s) => ({
                updateOne: {
                    filter: { _id: s._id },
                    update: { $set: { dishName: cleanTestTag(s.dishName) } }
                }
            })),
            { ordered: false }
        );
    }

    setBoundedNormalizedCache(cacheKey, Date.now());
    return { cleaned: true, updatedCount };
};

const normalizeText = (text) => {
    if (!text) return '';
    return String(text).toLowerCase().trim();
};

const escapeWordRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const normalizeAllergen = (value) => {
    if (isNegativeHealthValue(value)) return '';
    const normalized = normalizeText(value);
    if (!normalized) return '';
    if (ALLERGEN_CODES.includes(normalized)) return normalized;
    if (normalized === 'other' || normalized === 'khác' || normalized === 'khac') return 'other';

    // Bước 1: Khớp chính xác 100% tên alias trước (chống lỗi chuỗi con ngược như 'fish' nằm trong 'shellfish')
    for (const [code, aliases] of Object.entries(ALLERGEN_ALIASES)) {
        if (aliases.some((alias) => normalized === alias)) {
            return code;
        }
    }

    // Bước 2: Khớp theo ranh giới từ an toàn khi chuỗi đầu vào là cụm từ tiếng Việt dài (VD: 'dị ứng cá hồi', 'không dung nạp lactose')
    for (const [code, aliases] of Object.entries(ALLERGEN_ALIASES)) {
        const hit = aliases.some((alias) => {
            const pattern = new RegExp(`(^|[\\s,;/()-])${escapeWordRegex(alias)}($|[\\s,;/()-])`, 'i');
            return pattern.test(normalized);
        });
        if (hit) return code;
    }

    return normalized;
};

/**
 * Chuẩn hóa hồ sơ Dị ứng thực sự vs Chế độ ăn kiêng / Độ mềm / Bệnh lý G6PD của trẻ.
 * Hỗ trợ tự động bóc tách cả dữ liệu cũ đã lưu trong `allergies[allergen='Khác'].note` và `disease.name`
 * để các trường đang vận hành nhận được ngay cảnh báo chính xác mà không cần nhập lại.
 */
const extractStudentDietaryProfile = (student = {}) => {
    const trueAllergies = [];
    const cleanDietary = normalizeDietaryDeclaration(student);
    const cleanDisease = normalizeMedicalDeclaration(student.disease).disease;
    const { allergies: cleanStudentAllergies } = normalizeAllergiesDeclaration(student.allergies);
    const dietarySet = new Set(cleanDietary.dietaryRestrictions);
    let resolvedTexture = cleanDietary.foodTexture;
    const extraTextParts = [];

    if (cleanDietary.dietaryNote) extraTextParts.push(String(cleanDietary.dietaryNote));
    if (cleanDisease?.name) extraTextParts.push(String(cleanDisease.name));
    if (cleanDisease?.description) extraTextParts.push(String(cleanDisease.description));
    if (cleanDisease?.note) extraTextParts.push(String(cleanDisease.note));

    const classifyFreeTextDietary = (rawText) => {
        const txt = normalizeText(rawText);
        if (!txt) return false;
        let matchedAnyDietary = false;

        if (/ăn chay rằm|chay rằm|mùng 1|chay theo ngày/.test(txt)) {
            dietarySet.add('vegetarian_lunar');
            matchedAnyDietary = true;
        } else if (/ăn chay|chay trường|thuần chay/.test(txt)) {
            dietarySet.add('vegetarian');
            matchedAnyDietary = true;
        }
        if (/không ăn thịt lợn|không thịt lợn|kiêng thịt lợn|không ăn thịt heo|không thịt heo|kiêng thịt heo|halal/.test(txt)) {
            dietarySet.add('no_pork');
            matchedAnyDietary = true;
        }
        if (/không ăn thịt bò|không thịt bò|kiêng thịt bò/.test(txt)) {
            dietarySet.add('no_beef');
            matchedAnyDietary = true;
        }
        if (/toàn bộ hải sản|kiêng hải sản|không ăn hải sản/.test(txt)) {
            dietarySet.add('no_seafood');
            matchedAnyDietary = true;
        }
        if (/hành tỏi|kiêng hành|kiêng tỏi|không hành/.test(txt)) {
            dietarySet.add('no_allium');
            matchedAnyDietary = true;
        }
        if (/không cay|hạn chế đường|kiêng đường|ít đường|kiêng ngọt/.test(txt)) {
            dietarySet.add('low_sugar_no_spicy');
            matchedAnyDietary = true;
        }
        if (/g6pd|đậu tằm/.test(txt)) {
            dietarySet.add('g6pd_deficiency');
            matchedAnyDietary = true;
        }
        if (/ăn cháo|xay nhuyễn|đồ xay|ăn xay/.test(txt)) {
            resolvedTexture = 'porridge_pureed';
            matchedAnyDietary = true;
        } else if (/cơm nát|ăn mềm|thức ăn mềm/.test(txt) && resolvedTexture === 'regular') {
            resolvedTexture = 'soft_rice';
            matchedAnyDietary = true;
        }
        return matchedAnyDietary;
    };

    extraTextParts.forEach(classifyFreeTextDietary);

    for (const al of cleanStudentAllergies) {
        if (!al) continue;
        const rawAllergen = String(al.allergen || '').trim();
        const noteStr = isNegativeHealthValue(al.note) ? '' : String(al.note || '').trim();
        const isOther = /^kh[aá]c$|^other$/i.test(rawAllergen);

        if (isOther) {
            const wasDietary = classifyFreeTextDietary(noteStr || rawAllergen);
            if (!wasDietary && noteStr) {
                const matchedGroups = resolveAllergenGroups(noteStr);
                const codes = matchedGroups.length > 0 ? matchedGroups : ['other'];
                trueAllergies.push({
                    allergen: noteStr,
                    allergenCodes: codes,
                    allergenCode: codes[0],
                    allergenLabel: formatSingleAllergyDisplay({ allergen: 'Khác', note: noteStr }),
                    severity: al.severity || 'moderate',
                    note: '',
                    rawTerm: noteStr
                });
            }
        } else {
            if (noteStr) classifyFreeTextDietary(noteStr);
            const matchedGroups = resolveAllergenGroups(`${rawAllergen} ${noteStr}`.trim());
            const codes = matchedGroups.length > 0 ? matchedGroups : ['other'];
            trueAllergies.push({
                allergen: rawAllergen,
                allergenCodes: codes,
                allergenCode: codes[0],
                allergenLabel: formatSingleAllergyDisplay({ allergen: rawAllergen, note: noteStr }),
                severity: al.severity || 'moderate',
                note: '',
                rawTerm: `${rawAllergen} ${noteStr}`.trim()
            });
        }
    }

    // Khử trùng lặp chỉ khi nhãn hiển thị nguyên văn + nhóm hoàn toàn trùng nhau (tuyệt đối không gộp làm mất chữ "Cá biển" hay "mực") [P0-2]
    const dedupedAllergiesMap = new Map();
    for (const entry of trueAllergies) {
        const dedupKey = stripVietnameseDiacritics(entry.allergenLabel || entry.allergen);
        const existing = dedupedAllergiesMap.get(dedupKey);
        if (!existing) {
            dedupedAllergiesMap.set(dedupKey, { ...entry });
        } else {
            if (entry.severity === 'anaphylaxis' || (entry.severity === 'severe' && existing.severity !== 'anaphylaxis')) {
                existing.severity = entry.severity;
            } else if (entry.severity === 'moderate' && existing.severity === 'mild') {
                existing.severity = 'moderate';
            }
            existing.allergenCodes = [...new Set([...(existing.allergenCodes || []), ...(entry.allergenCodes || [])])];
        }
    }

    return {
        trueAllergies: [...dedupedAllergiesMap.values()],
        dietaryRestrictions: [...dietarySet],
        foodTexture: resolvedTexture,
        dietaryNote: cleanDietary.dietaryNote,
        medicalCondition: String(cleanDisease?.name || '').trim()
    };
};

const toMealItems = (meal = {}) => (
    Array.isArray(meal.items) && meal.items.length ? meal.items : (meal.dishId ? [meal] : [])
);

const toLunchItems = (lunch = {}, collectionKey, legacyKey) => (
    Array.isArray(lunch[collectionKey]) && lunch[collectionKey].length
        ? lunch[collectionKey]
        : (lunch[legacyKey]?.dishId ? [lunch[legacyKey]] : [])
);

/**
 * Kiểm tra cảnh báo dị ứng giữa thực đơn với hồ sơ học sinh đang theo học (của 1 lớp hoặc danh sách nhiều lớp).
 * Nếu có truyền `substitutions` (Món thay thế khay riêng), tự động gắn `replacementDishId` / `replacementDishName`
 * và đánh dấu `resolved = true` khi đã có phương án khay ăn riêng an toàn.
 */
// P06: Phân nhóm món thay thế chặt chẽ theo bản chất thực phẩm:
// - Đồ uống (beverage) CHỈ thay bằng đồ uống (không thay sữa hạt bằng bánh flan / đồ ăn đặc).
// - Món chính (main_course), món xào/phụ ăn kèm (stir_fry / side_dish), món canh (soup),
//   món phụ/điểm tâm (snack) và tráng miệng (dessert) được tách nhóm rõ ràng.
const REPLACEMENT_CATEGORY_GROUP = {
    main_course: 'main_course',
    stir_fry: 'side_dish',
    side_dish: 'side_dish',
    soup: 'soup',
    snack: 'snack',
    dessert: 'dessert',
    beverage: 'beverage'
};

const inferDishReplacementGroup = (dish = null) => {
    const cat = String(dish?.category || '').trim().toLowerCase();
    if (cat && REPLACEMENT_CATEGORY_GROUP[cat]) return REPLACEMENT_CATEGORY_GROUP[cat];
    const name = normalizeText(dish?.name || '');
    if (!name) return '';
    if (/^(sữa(?! chua)|nước ép|nước cam|nước chanh|sinh tố|trà )/.test(name)) return 'beverage';
    if (/^(canh |súp )/.test(name)) return 'soup';
    if (/^(bánh flan|flan |sữa chua|chè |trái cây|hoa quả|chuối|táo |lê |nho |đu đủ|dưa hấu)/.test(name)) return 'dessert';
    return cat || '';
};

const isReplacementCategoryCompatible = (repDoc, sourceDish) => {
    const repGroup = inferDishReplacementGroup(repDoc);
    const srcGroup = inferDishReplacementGroup(sourceDish);
    if (!repGroup || !srcGroup) return !repGroup && !srcGroup;
    return repGroup === srcGroup;
};

/** Trả về lý do món thay thế KHÔNG an toàn với toàn bộ dị nguyên, chế độ ăn và độ mềm của trẻ ('' nếu an toàn). */
const findReplacementSafetyIssue = (
    repDoc,
    profile = {},
    { isLunarFastingDay = false, mealType = '', treatSeaweedAsSeafood = false } = {}
) => {
    // [P0-4] Quét dị nguyên từ cả mã `allergens`, nguyên liệu VÀ tên món (đã bỏ mệnh đề phủ định),
    // tuyệt đối KHÔNG miễn trừ cho các món gắn cờ `isAllergyAlternative: true` (VD: HN_PS_02 chứa hạt cây).
    const repAllergens = new Set([
        ...(repDoc?.allergens || []).map(normalizeAllergen).filter(Boolean),
        ...extractDishAllergenCodes(repDoc)
    ]);
    const repFlags = new Set(repDoc?.dietaryFlags || []);
    const repPositiveText = normalizeText(
        `${stripAllergenNegationClauses(repDoc?.name || '')} ${(repDoc?.ingredients || [])
            .map((i) => stripAllergenNegationClauses(i?.ingredientName || ''))
            .join(' ')}`
    );
    for (const al of profile.trueAllergies || []) {
        const codes = Array.isArray(al.allergenCodes) && al.allergenCodes.length ? al.allergenCodes : [al.allergenCode];
        const hitCode = codes.find((c) => c && c !== 'other' && repAllergens.has(c));
        const rawLookup = normalizeText(al.rawTerm || al.note || al.allergen || '');
        const rawWordHit =
            rawLookup &&
            rawLookup.length >= 3 &&
            !ALLERGEN_CODES.includes(rawLookup) &&
            new RegExp(`(^|[\\s,;/()+-])${rawLookup.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}($|[\\s,;/()+-])`, 'i').test(repPositiveText);
        if (hitCode || rawWordHit) {
            return `Món thay thế "${repDoc.name}" cũng chứa dị nguyên ${al.allergenLabel || ALLERGEN_LABELS_VI[hitCode] || rawLookup || hitCode} của trẻ`;
        }
    }
    const rules = new Set(profile.dietaryRestrictions || []);
    const hit =
        (rules.has('vegetarian') && (repFlags.has('contains_animal_meat') || repAllergens.has('egg')) && 'vegetarian') ||
        (rules.has('vegetarian_lunar') && isLunarFastingDay && repFlags.has('contains_animal_meat') && 'vegetarian_lunar') ||
        (rules.has('no_pork') && repFlags.has('contains_pork') && 'no_pork') ||
        (rules.has('no_beef') && repFlags.has('contains_beef') && 'no_beef') ||
        (rules.has('no_seafood') &&
            (repFlags.has('contains_fish') || repFlags.has('contains_shellfish') || (treatSeaweedAsSeafood && repFlags.has('contains_seaweed'))) &&
            'no_seafood') ||
        (rules.has('no_allium') && repFlags.has('contains_allium') && 'no_allium') ||
        (rules.has('low_sugar_no_spicy') && repFlags.has('high_sugar_or_spicy') && 'low_sugar_no_spicy') ||
        (rules.has('g6pd_deficiency') && repFlags.has('contains_fava_bean') && 'g6pd_deficiency') ||
        '';
    if (hit) {
        return `Món thay thế "${repDoc.name}" không phù hợp chế độ ${DIETARY_RESTRICTION_LABELS_VI[hit]} của trẻ`;
    }

    // Kiểm tra đồng thời độ mềm thức ăn (foodTexture) của từng trẻ
    const repTexture = repDoc?.servingTextureLevel || 'regular';
    if (
        profile.foodTexture === 'porridge_pureed' &&
        repTexture === 'regular' &&
        ['breakfast', 'lunch.mainDish', 'lunch.stirFryDish', 'dinner'].includes(mealType)
    ) {
        return `Món thay thế "${repDoc.name}" không phù hợp độ mềm (${FOOD_TEXTURE_LABELS_VI.porridge_pureed}) của trẻ`;
    }
    if (
        profile.foodTexture === 'soft_rice' &&
        repTexture === 'regular' &&
        mealType === 'lunch.mainDish' &&
        /^cơm /i.test(String(repDoc?.name || '').trim())
    ) {
        return `Món thay thế "${repDoc.name}" là cơm thường, không phù hợp độ mềm (${FOOD_TEXTURE_LABELS_VI.soft_rice}) của trẻ`;
    }
    return '';
};

/** Lập bảng tra món thay thế: ưu tiên (món gốc, dị nguyên) -> món gốc; bản ghi cũ chỉ theo dị nguyên làm dự phòng. */
const buildSubstitutionLookup = (substitutions = [], dishLookupMap = {}) => {
    const subByDishId = new Map();
    const subByAllergen = new Map();
    (substitutions || []).forEach((sub) => {
        if (!sub) return;
        const hasExplicitRepId = Boolean(sub.replacementDishId);
        const catalogRepDoc = hasExplicitRepId ? dishLookupMap[String(sub.replacementDishId)] || null : null;
        const repName = catalogRepDoc?.name || String(sub.replacementDishName || '').trim();
        const effectiveRepDoc = catalogRepDoc || (repName ? enrichDishScientificProfile({ name: repName }) : null);
        const normalizedSub = {
            replacementDishId: catalogRepDoc?._id || sub.replacementDishId || null,
            replacementDishName: repName,
            repDoc: effectiveRepDoc,
            isCatalogDish: Boolean(catalogRepDoc),
            missingCatalogDish: hasExplicitRepId && !catalogRepDoc
        };
        const subAllergenKey = sub.allergen || sub.allergenCode;
        if (sub.dishId) {
            if (subAllergenKey) subByDishId.set(`${String(sub.dishId)}|${normalizeAllergen(subAllergenKey)}`, normalizedSub);
            if (!subByDishId.has(String(sub.dishId))) subByDishId.set(String(sub.dishId), normalizedSub);
        } else if (subAllergenKey) {
            subByAllergen.set(normalizeAllergen(subAllergenKey), normalizedSub);
        }
    });
    return { subByDishId, subByAllergen };
};

/**
 * Tính cờ `resolved` thống nhất 100% giữa kiểm tra thực đơn tuần và khay ăn ngày.
 * - Mọi phương án thay thế bị từ chối (`replacementSafetyIssue` khác rỗng) -> `false`.
 * - Cảnh báo chế độ ăn / độ mềm không bị từ chối phương án thay thế -> `true` (đã có hướng dẫn khay riêng mặc định).
 * - Dị ứng nặng / nguy cơ sốc phản vệ (`severe`, `anaphylaxis`) -> bắt buộc phải chọn món thay thế cụ thể thuộc danh mục món ăn.
 */
const computeConflictResolvedFlag = ({ warningType, severity, matchedSub, replacementSafetyIssue }) => {
    if (replacementSafetyIssue) return false;
    if (warningType !== 'allergy') return true;
    if (['severe', 'anaphylaxis'].includes(severity)) return Boolean(matchedSub?.isCatalogDish);
    return Boolean(matchedSub?.replacementDishName);
};

/**
 * Chọn món thay thế cho 1 xung đột của 1 trẻ. Dùng CHUNG cho kiểm tra thực đơn tuần, suất ăn ngày và kế hoạch đi chợ.
 * Món thay thế (kể cả gắn đúng mã món gốc hay bản ghi cũ gắn theo dị nguyên) phải tồn tại trong danh mục khi có ID,
 * CÙNG NHÓM THỰC PHẨM và an toàn với TOÀN BỘ dị nguyên, chế độ ăn và độ mềm của trẻ.
 */
const matchSafeReplacement = ({
    item,
    dishDoc,
    code,
    profile,
    lookup,
    isLunarFastingDay = false,
    mealType = '',
    treatSeaweedAsSeafood = false
}) => {
    const { subByDishId, subByAllergen } = lookup;
    const directSub = (item?.dishId &&
        (subByDishId.get(`${String(item.dishId)}|${code}`) || subByDishId.get(String(item.dishId)))) || null;
    const legacyByAllergen = !directSub ? (subByAllergen.get(code) || null) : null;
    let matchedSub = directSub || legacyByAllergen;
    const hadCandidate = Boolean(matchedSub);
    let replacementSafetyIssue = '';
    if (matchedSub?.missingCatalogDish) {
        replacementSafetyIssue = 'Món thay thế đã chọn không tồn tại trong danh mục món ăn hợp lệ của trường';
    } else if (matchedSub?.repDoc && matchedSub.isCatalogDish && !isReplacementCategoryCompatible(matchedSub.repDoc, dishDoc)) {
        replacementSafetyIssue = `Món thay thế "${matchedSub.repDoc.name}" khác nhóm thực phẩm với "${dishDoc?.name || item?.dishName || ''}"`;
    } else if (matchedSub?.repDoc && !matchedSub.isCatalogDish) {
        // Bản ghi chỉ có chuỗi tên (ví dụ "Khay ăn riêng không chứa cá" hoặc tên món nháp):
        // nếu suy ra rõ nhóm thực phẩm khác nhau (vd sữa thay bằng bánh flan) hoặc chứa dị nguyên/kiêng khem thì chặn.
        const repInferredGroup = inferDishReplacementGroup(matchedSub.repDoc);
        const srcInferredGroup = inferDishReplacementGroup(dishDoc);
        if (repInferredGroup && srcInferredGroup && repInferredGroup !== srcInferredGroup) {
            replacementSafetyIssue = `Món thay thế "${matchedSub.replacementDishName}" khác nhóm thực phẩm với "${dishDoc?.name || item?.dishName || ''}"`;
        } else {
            replacementSafetyIssue = findReplacementSafetyIssue(matchedSub.repDoc, profile, {
                isLunarFastingDay,
                mealType,
                treatSeaweedAsSeafood
            });
        }
    } else if (matchedSub?.repDoc) {
        replacementSafetyIssue = findReplacementSafetyIssue(matchedSub.repDoc, profile, {
            isLunarFastingDay,
            mealType,
            treatSeaweedAsSeafood
        });
    }
    if (replacementSafetyIssue) matchedSub = null;
    const replacementSelectionState = matchedSub
        ? 'accepted'
        : (hadCandidate ? 'rejected' : 'unselected');
    return { matchedSub, replacementSafetyIssue, replacementSelectionState };
};

const resolveTreatSeaweedAsSeafood = async (tenantId = null, options = {}) => {
    if (typeof options?.treatSeaweedAsSeafood === 'boolean') return options.treatSeaweedAsSeafood;
    if (!tenantId) return false;
    try {
        const tenant = await Tenant.findById(tenantId).select('config settings').lean();
        return Boolean(tenant?.config?.treatSeaweedAsSeafood ?? tenant?.settings?.treatSeaweedAsSeafood);
    } catch {
        return false;
    }
};

const checkAllergyAndDiseaseConflicts = async (classroomIdOrIds, days = [], tenantId = null, substitutions = [], options = {}) => {
    if (!classroomIdOrIds || !days || !days.length) return [];
    const tenantFilter = buildServiceTenantFilter(tenantId);
    const classIdArray = Array.isArray(classroomIdOrIds) ? classroomIdOrIds : [classroomIdOrIds];
    if (!classIdArray.length) return [];
    const treatSeaweedAsSeafood = await resolveTreatSeaweedAsSeafood(tenantId, options);

    const [students, classrooms] = await Promise.all([
        Student.find({
            ...tenantFilter,
            classroomId: classIdArray.length === 1 ? classIdArray[0] : { $in: classIdArray },
            status: 'enrolled'
        }).select('fullName classroomId className allergies dietaryRestrictions dietaryNote foodTexture disease').lean(),
        Classroom.find({
            ...tenantFilter,
            _id: classIdArray.length === 1 ? classIdArray[0] : { $in: classIdArray }
        }).select('_id name').lean()
    ]);

    if (!students.length) return [];
    const classMap = new Map(classrooms.map((c) => [String(c._id), c.name]));

    // Thu thập danh sách dishId (bao gồm cả món thay thế nếu có) trong 1 lần truy vấn duy nhất
    const dishIdSet = new Set();
    days.forEach((day) => {
        ['breakfast', 'morningSnack', 'afternoonSnack', 'dinner'].forEach((meal) => {
            toMealItems(day[meal]).forEach((item) => {
                if (item.dishId) dishIdSet.add(String(item.dishId));
            });
        });
        [
            ['mainDishes', 'mainDish'],
            ['stirFryDishes', 'stirFryDish'],
            ['soupDishes', 'soupDish'],
            ['desserts', 'dessert']
        ].forEach(([collectionKey, legacyKey]) => {
            toLunchItems(day.lunch, collectionKey, legacyKey).forEach((item) => {
                if (item.dishId) dishIdSet.add(String(item.dishId));
            });
        });
    });

    (substitutions || []).forEach((sub) => {
        if (sub?.replacementDishId) dishIdSet.add(String(sub.replacementDishId));
    });

    const dishLookupMap = {};
    if (dishIdSet.size > 0) {
        const sharedOrTenantFilter = tenantId
            ? { $or: [{ tenantId }, { tenantId: null, isSystemTemplate: true }] }
            : { tenantId: null };
        const dishes = await Dish.find({ ...sharedOrTenantFilter, _id: { $in: Array.from(dishIdSet) } })
            .select('name category allergens ingredients dietaryFlags servingTextureLevel prepInstructions cookingSteps')
            .lean();
        dishes.forEach((d) => {
            dishLookupMap[String(d._id)] = enrichDishScientificProfile(d);
        });
    }

    const substitutionLookup = buildSubstitutionLookup(substitutions, dishLookupMap);

    const warnings = [];

    const studentProfiles = students.map((st) => ({
        student: st,
        profile: extractStudentDietaryProfile(st)
    }));

    days.forEach((day) => {
        // Ăn chay Rằm / Mùng 1: chỉ áp dụng đúng ngày âm lịch. Thiếu ngày cụ thể thì vẫn cảnh báo (an toàn).
        const dayLunarDate = day?.date ? getVietnameseLunarDate(day.date) : null;
        const isLunarFastingDayForMenu = dayLunarDate ? (dayLunarDate.day === 1 || dayLunarDate.day === 15) : true;
        const mealItems = [
            ...toMealItems(day.breakfast).map((item) => ({ type: 'breakfast', item })),
            ...toMealItems(day.morningSnack).map((item) => ({ type: 'morningSnack', item })),
            ...toLunchItems(day.lunch, 'mainDishes', 'mainDish').map((item) => ({ type: 'lunch.mainDish', item })),
            ...toLunchItems(day.lunch, 'stirFryDishes', 'stirFryDish').map((item) => ({ type: 'lunch.stirFryDish', item })),
            ...toLunchItems(day.lunch, 'soupDishes', 'soupDish').map((item) => ({ type: 'lunch.soupDish', item })),
            ...toLunchItems(day.lunch, 'desserts', 'dessert').map((item) => ({ type: 'lunch.dessert', item })),
            ...toMealItems(day.afternoonSnack).map((item) => ({ type: 'afternoonSnack', item })),
            ...toMealItems(day.dinner).map((item) => ({ type: 'dinner', item }))
        ];

        mealItems.forEach(({ type: mealType, item }) => {
            if (!item || (!item.dishName && !item.dishId)) return;

            const dishDoc = item.dishId ? dishLookupMap[String(item.dishId)] : enrichDishScientificProfile({ name: item.dishName || '' });
            const dishName = item.dishName || dishDoc?.name || '';
            const dishAllergens = [...new Set((dishDoc?.allergens || item.allergens || []).map(normalizeAllergen).filter(Boolean))];
            const dishFlags = new Set(dishDoc?.dietaryFlags || []);
            const dishTexture = dishDoc?.servingTextureLevel || 'regular';
            const dishFullText = normalizeText(
                `${dishName} ${(dishDoc?.ingredients || []).map((i) => i.ingredientName || '').join(' ')}`
            );

            studentProfiles.forEach(({ student, profile }) => {
                const resolvedClassName = classMap.get(String(student.classroomId)) || student.className || '';
                const pushConflict = ({
                    code,
                    label,
                    severity = 'moderate',
                    warningType = 'allergy',
                    defaultAction = ''
                }) => {
                    const { matchedSub, replacementSafetyIssue, replacementSelectionState } = matchSafeReplacement({
                        item,
                        dishDoc,
                        code,
                        profile,
                        lookup: substitutionLookup,
                        isLunarFastingDay: isLunarFastingDayForMenu,
                        mealType,
                        treatSeaweedAsSeafood
                    });
                    const resolvedReplacementName = replacementSafetyIssue
                        ? ''
                        : (matchedSub?.replacementDishName || defaultAction);
                    warnings.push({
                        studentId: student._id,
                        studentName: student.fullName,
                        classroomId: student.classroomId,
                        className: resolvedClassName,
                        warningType,
                        allergenMatched: label,
                        allergenCode: code,
                        severity,
                        diseaseMatched: warningType !== 'allergy' ? label : null,
                        dishId: item.dishId || dishDoc?._id || null,
                        dishName,
                        dayOfWeek: day.dayOfWeek,
                        mealType,
                        replacementDishId: matchedSub?.isCatalogDish ? matchedSub.replacementDishId : null,
                        replacementDishName: resolvedReplacementName,
                        replacementSafetyIssue,
                        replacementSelectionState,
                        resolved: computeConflictResolvedFlag({
                            warningType,
                            severity,
                            matchedSub,
                            replacementSafetyIssue
                        })
                    });
                };

                // 1. Đối chiếu Dị nguyên chuẩn & Đa nhóm dị nguyên (VD: "Hải sản (tôm, cua, mực)" -> cả crustacean & mollusc) [P0-2]
                for (const al of profile.trueAllergies) {
                    const codes = Array.isArray(al.allergenCodes) && al.allergenCodes.length ? al.allergenCodes : [al.allergenCode];
                    const matchedStdCodes = codes.filter((c) => c && c !== 'other' && dishAllergens.includes(c));
                    if (matchedStdCodes.length > 0) {
                        matchedStdCodes.forEach((hitCode) => {
                            pushConflict({
                                code: hitCode,
                                label: al.allergenLabel || ALLERGEN_LABELS_VI[hitCode] || al.allergen,
                                severity: al.severity || 'moderate',
                                warningType: 'allergy'
                            });
                        });
                    } else if (codes.includes('other')) {
                        const rawLookup = al.rawTerm || al.note || al.allergen || '';
                        if (rawLookup && dishFullText.includes(normalizeText(rawLookup))) {
                            pushConflict({
                                code: 'other',
                                label: al.allergenLabel || al.allergen,
                                severity: al.severity || 'moderate',
                                warningType: 'allergy'
                            });
                        }
                    }
                }

                // 2. Đối chiếu Chế độ ăn kiêng riêng (Ăn chay, Không thịt lợn, Không thịt bò, Không hải sản, Hành tỏi, Ít đường/cay, G6PD)
                for (const rule of profile.dietaryRestrictions) {
                    if (rule === 'vegetarian' && (dishFlags.has('contains_animal_meat') || dishAllergens.includes('egg'))) {
                        pushConflict({
                            code: 'vegetarian',
                            label: DIETARY_RESTRICTION_LABELS_VI.vegetarian,
                            severity: 'moderate',
                            warningType: 'dietary',
                            defaultAction: 'Bố trí khay ăn chay riêng (đậu phụ / nấm / rau củ)'
                        });
                    } else if (rule === 'vegetarian_lunar' && dishFlags.has('contains_animal_meat')) {
                        if (!isLunarFastingDayForMenu) continue;
                        pushConflict({
                            code: 'vegetarian_lunar',
                            label: dayLunarDate
                                ? `${DIETARY_RESTRICTION_LABELS_VI.vegetarian_lunar} (${dayLunarDate.day === 1 ? 'Mùng 1' : 'Rằm'} tháng ${dayLunarDate.month}${dayLunarDate.isLeapMonth ? ' nhuận' : ''} Âm lịch)`
                                : DIETARY_RESTRICTION_LABELS_VI.vegetarian_lunar,
                            severity: 'mild',
                            warningType: 'dietary',
                            defaultAction: dayLunarDate
                                ? 'Bố trí khay chay riêng (đậu phụ / nấm / rau củ) cho ngày ăn chay Âm lịch'
                                : 'Đổi sang khay chay nếu trùng ngày Rằm / Mùng 1 Âm lịch'
                        });
                    } else if (rule === 'no_pork' && dishFlags.has('contains_pork')) {
                        pushConflict({
                            code: 'no_pork',
                            label: DIETARY_RESTRICTION_LABELS_VI.no_pork,
                            severity: 'moderate',
                            warningType: 'dietary',
                            defaultAction: 'Đổi sang khay đạm gà / cá / bò không chứa thịt lợn'
                        });
                    } else if (rule === 'no_beef' && dishFlags.has('contains_beef')) {
                        pushConflict({
                            code: 'no_beef',
                            label: DIETARY_RESTRICTION_LABELS_VI.no_beef,
                            severity: 'moderate',
                            warningType: 'dietary',
                            defaultAction: 'Đổi sang khay đạm gà / heo / cá không chứa thịt bò'
                        });
                    } else if (
                        rule === 'no_seafood' &&
                        (dishFlags.has('contains_fish') || dishFlags.has('contains_shellfish') || (treatSeaweedAsSeafood && dishFlags.has('contains_seaweed')))
                    ) {
                        pushConflict({
                            code: 'no_seafood',
                            label: DIETARY_RESTRICTION_LABELS_VI.no_seafood,
                            severity: 'severe',
                            warningType: 'dietary',
                            defaultAction: 'Đổi sang khay thịt gà / thịt heo không hải sản'
                        });
                    } else if (rule === 'no_allium' && dishFlags.has('contains_allium')) {
                        pushConflict({
                            code: 'no_allium',
                            label: DIETARY_RESTRICTION_LABELS_VI.no_allium,
                            severity: 'mild',
                            warningType: 'dietary',
                            defaultAction: 'Múc riêng phần trước khi phi/nêm hành tỏi'
                        });
                    } else if (rule === 'low_sugar_no_spicy' && dishFlags.has('high_sugar_or_spicy')) {
                        pushConflict({
                            code: 'low_sugar_no_spicy',
                            label: DIETARY_RESTRICTION_LABELS_VI.low_sugar_no_spicy,
                            severity: 'mild',
                            warningType: 'dietary',
                            defaultAction: 'Phục vụ suất giảm đường / trái cây tươi ít ngọt, không cay'
                        });
                    } else if (rule === 'g6pd_deficiency' && dishFlags.has('contains_fava_bean')) {
                        pushConflict({
                            code: 'g6pd_deficiency',
                            label: DIETARY_RESTRICTION_LABELS_VI.g6pd_deficiency,
                            severity: 'severe',
                            warningType: 'medical_diet',
                            defaultAction: 'Tuyệt đối thay món không chứa đậu tằm / bạc hà (G6PD)'
                        });
                    }
                }

                // 3. Đối chiếu Độ mềm / Độ thô thức ăn (Trẻ ăn cháo / đồ xay nhuyễn khi lớp ăn cơm hạt / món xào miếng)
                if (
                    profile.foodTexture === 'porridge_pureed' &&
                    dishTexture === 'regular' &&
                    ['breakfast', 'lunch.mainDish', 'lunch.stirFryDish'].includes(mealType)
                ) {
                    pushConflict({
                        code: 'texture_porridge_pureed',
                        label: FOOD_TEXTURE_LABELS_VI.porridge_pureed,
                        severity: 'moderate',
                        warningType: 'texture',
                        defaultAction: 'Chuyển sang khay cháo mềm hoặc xay nhuyễn riêng cho bé'
                    });
                } else if (
                    profile.foodTexture === 'soft_rice' &&
                    dishTexture === 'regular' &&
                    mealType === 'lunch.mainDish' &&
                    /^cơm /i.test(dishName)
                ) {
                    pushConflict({
                        code: 'texture_soft_rice',
                        label: FOOD_TEXTURE_LABELS_VI.soft_rice,
                        severity: 'mild',
                        warningType: 'texture',
                        defaultAction: 'Phục vụ suất cơm nát / thức ăn băm nhỏ hầm mềm'
                    });
                }
            });
        });
    });

    return warnings;
};

/**
 * Tổng hợp danh sách toàn bộ học sinh có dị ứng / lưu ý y tế ăn uống của các lớp trong trường
 * để Bếp trưởng thiết lập "Món thay thế khay riêng" ngay khi lập Thực đơn Chung.
 */
const getSchoolAllergiesOverview = async (tenantId = null, classroomIds = null) => {
    const tenantFilter = buildServiceTenantFilter(tenantId);
    const classQuery = { status: 'active', ...tenantFilter };
    if (Array.isArray(classroomIds) && classroomIds.length > 0) {
        classQuery._id = { $in: classroomIds };
    }

    const classrooms = await Classroom.find(classQuery).select('_id name ageGroup').sort({ name: 1 }).lean();
    const activeIds = classrooms.map((c) => c._id);
    if (!activeIds.length) {
        return { totalStudentsWithAlerts: 0, byAllergen: [], byClassroom: [], students: [] };
    }

    const classMap = new Map(classrooms.map((c) => [String(c._id), c]));
    const students = await Student.find({
        ...tenantFilter,
        classroomId: { $in: activeIds },
        status: 'enrolled',
        $or: [
            { 'allergies.0': { $exists: true } },
            { 'dietaryRestrictions.0': { $exists: true } },
            { dietaryNote: { $exists: true, $ne: '' } },
            { foodTexture: { $in: ['soft_rice', 'porridge_pureed'] } },
            { mealProvisionMode: 'bring_own_meal' },
            { 'disease.name': { $exists: true, $ne: '' } }
        ]
    })
        .select('_id fullName classroomId className allergies dietaryRestrictions dietaryNote foodTexture mealProvisionMode disease')
        .sort({ className: 1, fullName: 1 })
        .lean();

    const allergenBucket = new Map();
    const dietaryBucket = new Map();
    const classBucket = new Map();
    let totalAllergicStudents = 0;
    let totalDietaryStudents = 0;
    let totalMedicalNoteStudents = 0;

    const formattedStudents = [];
    for (const st of students) {
        const cls = classMap.get(String(st.classroomId));
        const className = cls?.name || st.className || 'Chưa rõ lớp';
        const profile = extractStudentDietaryProfile(st);

        const hasAllergy = profile.trueAllergies.length > 0;
        const hasDietary =
            profile.dietaryRestrictions.length > 0 ||
            profile.foodTexture !== 'regular' ||
            Boolean(profile.dietaryNote) ||
            st.mealProvisionMode === 'bring_own_meal';
        const hasMedical = Boolean(profile.medicalCondition);

        // Bỏ qua học sinh có dữ liệu cũ ghi "Không" sau khi đã chuẩn hóa về rỗng [P0-1]
        if (!hasAllergy && !hasDietary && !hasMedical) continue;

        if (hasAllergy) totalAllergicStudents += 1;
        if (profile.dietaryRestrictions.length > 0 || profile.foodTexture !== 'regular' || profile.dietaryNote) {
            totalDietaryStudents += 1;
        }
        if (hasMedical) totalMedicalNoteStudents += 1;

        profile.trueAllergies.forEach((al) => {
            const codes = Array.isArray(al.allergenCodes) && al.allergenCodes.length ? al.allergenCodes : [al.allergenCode];
            codes.filter(Boolean).forEach((code) => {
                if (!allergenBucket.has(code)) {
                    allergenBucket.set(code, {
                        allergenCode: code,
                        allergenLabel: ALLERGEN_LABELS_VI[code] || al.allergenLabel,
                        students: []
                    });
                }
                const bucket = allergenBucket.get(code);
                if (!bucket.students.some((x) => String(x.studentId) === String(st._id))) {
                    bucket.students.push({
                        studentId: st._id,
                        studentName: st.fullName,
                        classroomId: st.classroomId,
                        className,
                        verbatimLabel: al.allergenLabel,
                        severity: al.severity || 'moderate',
                        requiresMedicalReview: ['severe', 'anaphylaxis'].includes(al.severity)
                    });
                }
            });
        });

        profile.dietaryRestrictions.forEach((dCode) => {
            const dLabel = DIETARY_RESTRICTION_LABELS_VI[dCode] || dCode;
            if (!dietaryBucket.has(dCode)) {
                dietaryBucket.set(dCode, {
                    dietaryCode: dCode,
                    dietaryLabel: dLabel,
                    students: []
                });
            }
            const bucket = dietaryBucket.get(dCode);
            if (!bucket.students.some((x) => String(x.studentId) === String(st._id))) {
                bucket.students.push({
                    studentId: st._id,
                    studentName: st.fullName,
                    classroomId: st.classroomId,
                    className
                });
            }
        });

        if (profile.foodTexture !== 'regular') {
            const tKey = `texture_${profile.foodTexture}`;
            const tLabel = FOOD_TEXTURE_LABELS_VI[profile.foodTexture];
            if (!dietaryBucket.has(tKey)) {
                dietaryBucket.set(tKey, {
                    dietaryCode: tKey,
                    dietaryLabel: tLabel,
                    students: []
                });
            }
            dietaryBucket.get(tKey).students.push({
                studentId: st._id,
                studentName: st.fullName,
                classroomId: st.classroomId,
                className
            });
        }

        const entry = {
            studentId: st._id,
            studentName: st.fullName,
            classroomId: st.classroomId,
            className,
            mealProvisionMode: st.mealProvisionMode || 'school_kitchen',
            hasTrueAllergy: profile.trueAllergies.length > 0,
            requiresMedicalReview: profile.trueAllergies.some((a) => ['severe', 'anaphylaxis'].includes(a.severity)),
            allergies: profile.trueAllergies,
            dietaryRestrictions: profile.dietaryRestrictions.map((c) => ({
                code: c,
                label: DIETARY_RESTRICTION_LABELS_VI[c] || c
            })),
            foodTexture: profile.foodTexture,
            foodTextureLabel: FOOD_TEXTURE_LABELS_VI[profile.foodTexture] || 'Cơm thường',
            dietaryNote: profile.dietaryNote,
            medicalNote: profile.medicalCondition
        };

        if (!classBucket.has(String(st.classroomId))) {
            classBucket.set(String(st.classroomId), {
                classroomId: st.classroomId,
                className,
                students: []
            });
        }
        classBucket.get(String(st.classroomId)).students.push(entry);
        formattedStudents.push(entry);
    }

    return {
        totalAllergicStudents,
        totalDietaryStudents,
        totalMedicalNoteStudents,
        totalStudentsWithAlerts: formattedStudents.length,
        byAllergen: [...allergenBucket.values()],
        byDietaryRestriction: [...dietaryBucket.values()],
        byClassroom: [...classBucket.values()],
        students: formattedStudents
    };
};

/**
 * Đánh giá xung đột thực đơn trong ngày cho danh sách học sinh cụ thể của 1 lớp (in-memory, không sinh N+1 query).
 */
const evaluateDayStudentMealConflicts = (
    students = [],
    dayObj = null,
    substitutions = [],
    dishLookupMap = {},
    serviceDate = null,
    options = {}
) => {
    if (!dayObj || !students.length) return new Map();

    const treatSeaweedAsSeafood = Boolean(options?.treatSeaweedAsSeafood);
    const substitutionLookup = buildSubstitutionLookup(substitutions, dishLookupMap);
    // Ăn chay Rằm / Mùng 1 Âm lịch: tách khay chay đúng ngày âm lịch của ngày phục vụ
    const serviceLunarDate = serviceDate || dayObj.date ? getVietnameseLunarDate(serviceDate || dayObj.date) : null;
    const isLunarFastingServiceDay = Boolean(serviceLunarDate && (serviceLunarDate.day === 1 || serviceLunarDate.day === 15));

    const mealEntries = [
        ...toMealItems(dayObj.breakfast).map((item) => ({ baseMeal: 'breakfast', slotType: 'breakfast', item })),
        ...toMealItems(dayObj.morningSnack).map((item) => ({ baseMeal: 'morningSnack', slotType: 'morningSnack', item })),
        ...toLunchItems(dayObj.lunch, 'mainDishes', 'mainDish').map((item) => ({ baseMeal: 'lunch', slotType: 'lunch.mainDish', item })),
        ...toLunchItems(dayObj.lunch, 'stirFryDishes', 'stirFryDish').map((item) => ({ baseMeal: 'lunch', slotType: 'lunch.stirFryDish', item })),
        ...toLunchItems(dayObj.lunch, 'soupDishes', 'soupDish').map((item) => ({ baseMeal: 'lunch', slotType: 'lunch.soupDish', item })),
        ...toLunchItems(dayObj.lunch, 'desserts', 'dessert').map((item) => ({ baseMeal: 'lunch', slotType: 'lunch.dessert', item })),
        ...toMealItems(dayObj.afternoonSnack).map((item) => ({ baseMeal: 'afternoonSnack', slotType: 'afternoonSnack', item })),
        ...toMealItems(dayObj.dinner).map((item) => ({ baseMeal: 'dinner', slotType: 'dinner', item }))
    ];

    const conflictsByStudent = new Map();
    const profiles = students.map((st) => ({ student: st, profile: extractStudentDietaryProfile(st) }));

    mealEntries.forEach(({ baseMeal, slotType, item }) => {
        if (!item || (!item.dishName && !item.dishId)) return;
        const dishDoc = item.dishId
            ? dishLookupMap[String(item.dishId)] || enrichDishScientificProfile({ name: item.dishName || '', allergens: item.allergens || [] })
            : enrichDishScientificProfile({ name: item.dishName || '', allergens: item.allergens || [] });
        const dishName = item.dishName || dishDoc?.name || '';
        const dishAllergens = [...new Set((dishDoc?.allergens || item.allergens || []).map(normalizeAllergen).filter(Boolean))];
        const dishFlags = new Set(dishDoc?.dietaryFlags || []);
        const dishTexture = dishDoc?.servingTextureLevel || 'regular';
        const dishFullText = normalizeText(`${dishName} ${(dishDoc?.ingredients || []).map((i) => i.ingredientName || '').join(' ')}`);

        profiles.forEach(({ student, profile }) => {
            const sid = String(student._id);
            const recordHit = (code, label, severity, warningType, defaultAction) => {
                const { matchedSub, replacementSafetyIssue, replacementSelectionState } = matchSafeReplacement({
                    item,
                    dishDoc,
                    code,
                    profile,
                    lookup: substitutionLookup,
                    isLunarFastingDay: isLunarFastingServiceDay,
                    mealType: slotType,
                    treatSeaweedAsSeafood
                });
                const resolved = computeConflictResolvedFlag({
                    warningType,
                    severity,
                    matchedSub,
                    replacementSafetyIssue
                });
                const replacementDishName = replacementSafetyIssue
                    ? ''
                    : (matchedSub?.replacementDishName || defaultAction || 'Khay chế biến riêng không chứa dị nguyên');
                if (!conflictsByStudent.has(sid)) conflictsByStudent.set(sid, []);
                const existingHits = conflictsByStudent.get(sid);
                const dedupKey = `${slotType}::${String(item.dishId || dishDoc?._id || dishName)}::${label}`;
                if (existingHits.some((h) => `${h.mealType}::${String(h.dishId || h.dishName)}::${h.label}` === dedupKey)) {
                    return;
                }
                existingHits.push({
                    baseMeal,
                    mealType: slotType,
                    dishId: item.dishId || dishDoc?._id || null,
                    dishName,
                    code,
                    label,
                    severity,
                    warningType,
                    replacementDishId: matchedSub?.isCatalogDish ? matchedSub.replacementDishId : null,
                    replacementDishName,
                    replacementSafetyIssue,
                    replacementSelectionState,
                    resolved
                });
            };

            for (const al of profile.trueAllergies) {
                const codes = Array.isArray(al.allergenCodes) && al.allergenCodes.length ? al.allergenCodes : [al.allergenCode];
                const matchedStdCodes = codes.filter((c) => c && c !== 'other' && dishAllergens.includes(c));
                if (matchedStdCodes.length > 0) {
                    const subPreferredCode = matchedStdCodes.find((c) =>
                        substitutionLookup?.byAllergenAndDish?.has?.(`${c}::${String(item.dishId || '')}`) ||
                        substitutionLookup?.byAllergen?.has?.(c)
                    ) || matchedStdCodes[0];
                    recordHit(subPreferredCode, al.allergenLabel || ALLERGEN_LABELS_VI[subPreferredCode] || al.allergen, al.severity || 'moderate', 'allergy', '');
                } else if (codes.includes('other')) {
                    const rawLookup = al.rawTerm || al.note || al.allergen || '';
                    if (rawLookup && dishFullText.includes(normalizeText(rawLookup))) {
                        recordHit('other', al.allergenLabel || al.allergen, al.severity || 'moderate', 'allergy', '');
                    }
                }
            }

            for (const rule of profile.dietaryRestrictions) {
                if (rule === 'vegetarian' && (dishFlags.has('contains_animal_meat') || dishAllergens.includes('egg'))) {
                    recordHit('vegetarian', DIETARY_RESTRICTION_LABELS_VI.vegetarian, 'moderate', 'dietary', 'Khay ăn chay riêng');
                } else if (rule === 'vegetarian_lunar' && isLunarFastingServiceDay && dishFlags.has('contains_animal_meat')) {
                    recordHit(
                        'vegetarian_lunar',
                        `${DIETARY_RESTRICTION_LABELS_VI.vegetarian_lunar} (${serviceLunarDate.day === 1 ? 'Mùng 1' : 'Rằm'} tháng ${serviceLunarDate.month} Âm lịch)`,
                        'mild',
                        'dietary',
                        'Khay chay riêng (đậu phụ / nấm / rau củ) cho ngày ăn chay Âm lịch'
                    );
                } else if (rule === 'no_pork' && dishFlags.has('contains_pork')) {
                    recordHit('no_pork', DIETARY_RESTRICTION_LABELS_VI.no_pork, 'moderate', 'dietary', 'Đổi sang khay đạm gà / cá / bò');
                } else if (rule === 'no_beef' && dishFlags.has('contains_beef')) {
                    recordHit('no_beef', DIETARY_RESTRICTION_LABELS_VI.no_beef, 'moderate', 'dietary', 'Đổi sang khay đạm gà / heo / cá');
                } else if (
                    rule === 'no_seafood' &&
                    (dishFlags.has('contains_fish') || dishFlags.has('contains_shellfish') || (treatSeaweedAsSeafood && dishFlags.has('contains_seaweed')))
                ) {
                    recordHit('no_seafood', DIETARY_RESTRICTION_LABELS_VI.no_seafood, 'severe', 'dietary', 'Đổi sang khay thịt gà / heo');
                } else if (rule === 'no_allium' && dishFlags.has('contains_allium')) {
                    recordHit('no_allium', DIETARY_RESTRICTION_LABELS_VI.no_allium, 'mild', 'dietary', 'Múc riêng trước khi nêm hành tỏi');
                } else if (rule === 'low_sugar_no_spicy' && dishFlags.has('high_sugar_or_spicy')) {
                    recordHit('low_sugar_no_spicy', DIETARY_RESTRICTION_LABELS_VI.low_sugar_no_spicy, 'mild', 'dietary', 'Suất giảm đường, không cay');
                } else if (rule === 'g6pd_deficiency' && dishFlags.has('contains_fava_bean')) {
                    recordHit('g6pd_deficiency', DIETARY_RESTRICTION_LABELS_VI.g6pd_deficiency, 'severe', 'medical_diet', 'Thay món an toàn G6PD');
                }
            }

            if (profile.foodTexture === 'porridge_pureed' && dishTexture === 'regular' && ['breakfast', 'lunch.mainDish', 'lunch.stirFryDish'].includes(slotType)) {
                recordHit('texture_porridge_pureed', FOOD_TEXTURE_LABELS_VI.porridge_pureed, 'moderate', 'texture', 'Khay cháo mềm / xay nhuyễn riêng');
            } else if (profile.foodTexture === 'soft_rice' && dishTexture === 'regular' && slotType === 'lunch.mainDish' && /^cơm /i.test(dishName)) {
                recordHit('texture_soft_rice', FOOD_TEXTURE_LABELS_VI.soft_rice, 'mild', 'texture', 'Suất cơm nát hầm mềm');
            }
        });
    });

    return conflictsByStudent;
};

/**
 * Lập kế hoạch suất ăn theo lớp từ sĩ số, điểm danh, đơn xin nghỉ phép, phiếu báo cắt suất liên hoan
 * và tách chính xác Suất thường vs Khay thay thế dị ứng (chỉ tách khi trúng món) vs Tự mang đồ ăn riêng (`bring_own_meal`).
 */
const calculateDailyServingPlan = async (date, classroomIds = null, tenantId = null, options = {}) => {
    const targetDate = date ? new Date(date) : new Date();
    if (Number.isNaN(targetDate.getTime())) {
        throw Object.assign(new Error('Ngày tra cứu kế hoạch suất ăn không hợp lệ'), { statusCode: 400 });
    }
    const nowRef = options.nowDate ? new Date(options.nowDate) : new Date();
    const vnClock = getVietnamClockParts(nowRef);
    const dateKey = getWorkDate(targetDate, DEFAULT_SCHOOL_TIMEZONE);
    const { start: dayStart, end: dayEnd } = getWorkDateRange(dateKey, DEFAULT_SCHOOL_TIMEZONE);
    const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
        new Date(`${dateKey}T00:00:00.000Z`).getUTCDay()
    ];

    const tenantFilter = buildServiceTenantFilter(tenantId);
    const classroomQuery = { ...tenantFilter, status: 'active' };
    if (Array.isArray(classroomIds)) classroomQuery._id = { $in: classroomIds };

    const classrooms = await Classroom.find(classroomQuery).select('name fullName campus').lean();
    const activeClassroomIds = classrooms.map((item) => item._id);

    // Bước 1: Truy vấn song song toàn bộ dữ liệu liên quan trong 1 vòng I/O (không N+1)
    const [students, attendances, approvedLeaves, mealCancellations, publishedMenus, mealServings] = await Promise.all([
        Student.find({
            ...tenantFilter,
            classroomId: { $in: activeClassroomIds },
            status: 'enrolled'
        })
            .select('_id fullName classroomId allergies dietaryRestrictions dietaryNote foodTexture mealProvisionMode disease')
            .lean(),
        StudentAttendance.find({
            ...tenantFilter,
            classroomId: { $in: activeClassroomIds },
            $or: [
                { attendanceDateKey: dateKey },
                { attendDate: { $gte: dayStart, $lt: dayEnd } }
            ]
        })
            .select('studentId classroomId status checkInTime checkOutTime skipAfternoonSnack updatedAt createdAt')
            .lean(),
        StudentLeaveRequest.find({
            ...tenantFilter,
            classroomId: { $in: activeClassroomIds },
            status: 'approved',
            startDate: { $lte: dateKey },
            endDate: { $gte: dateKey }
        })
            .select('studentId classroomId reason')
            .lean(),
        ClassMealCancellation.find({
            ...tenantFilter,
            classroomId: { $in: activeClassroomIds },
            targetDateKey: dateKey,
            status: { $in: ['approved', 'pending_approval'] }
        }).lean(),
        Menu.find({
            ...tenantFilter,
            classroomId: { $in: activeClassroomIds },
            status: 'published',
            startDate: { $lt: dayEnd },
            endDate: { $gte: dayStart }
        })
            .select('classroomId days allergySubstitutions allergyWarnings mealScheduleMode')
            .lean(),
        MealServing.find({
            ...tenantFilter,
            classroomId: { $in: activeClassroomIds },
            dateKey
        }).lean()
    ]);

    // Bước 2: Nạp 1 lần danh mục món ăn của ngày đang tra cứu để đối chiếu dị ứng chính xác từng bữa
    const menuByClassroom = new Map(publishedMenus.map((m) => [String(m.classroomId), m]));
    const dishIdSet = new Set();
    publishedMenus.forEach((menu) => {
        const dayObj = (menu.days || []).find((d) => d.dayOfWeek === weekday);
        if (!dayObj) return;
        ['breakfast', 'morningSnack', 'afternoonSnack'].forEach((meal) => {
            toMealItems(dayObj[meal]).forEach((it) => { if (it?.dishId) dishIdSet.add(String(it.dishId)); });
        });
        [
            ['mainDishes', 'mainDish'],
            ['stirFryDishes', 'stirFryDish'],
            ['soupDishes', 'soupDish'],
            ['desserts', 'dessert']
        ].forEach(([cKey, lKey]) => {
            toLunchItems(dayObj.lunch, cKey, lKey).forEach((it) => { if (it?.dishId) dishIdSet.add(String(it.dishId)); });
        });
        (menu.allergySubstitutions || []).forEach((sub) => {
            if (sub?.replacementDishId) dishIdSet.add(String(sub.replacementDishId));
        });
    });

    const treatSeaweedAsSeafood = await resolveTreatSeaweedAsSeafood(tenantId);

    const dishLookupMap = {};
    if (dishIdSet.size > 0) {
        const sharedOrTenantFilter = tenantId
            ? { $or: [{ tenantId }, { tenantId: null, isSystemTemplate: true }] }
            : { tenantId: null };
        const dishDocs = await Dish.find({ ...sharedOrTenantFilter, _id: { $in: [...dishIdSet] } })
            .select('name category allergens ingredients dietaryFlags servingTextureLevel')
            .lean();
        dishDocs.forEach((d) => {
            dishLookupMap[String(d._id)] = enrichDishScientificProfile(d);
        });
    }

    const attendanceByStudent = new Map(attendances.map((item) => [String(item.studentId), item]));
    const leaveByStudent = new Map(approvedLeaves.map((item) => [String(item.studentId), item]));
    const servingByClassroom = new Map(mealServings.map((item) => [String(item.classroomId), item]));

    const cancellationsByClassroom = new Map();
    mealCancellations.forEach((c) => {
        const key = String(c.classroomId);
        if (!cancellationsByClassroom.has(key)) cancellationsByClassroom.set(key, []);
        cancellationsByClassroom.get(key).push(c);
    });

    const studentsByClassroom = students.reduce((result, student) => {
        const key = String(student.classroomId);
        if (!result[key]) result[key] = [];
        result[key].push(student);
        return result;
    }, {});

    const MEAL_SLOTS = ['breakfast', 'morningSnack', 'lunch', 'afternoonSnack'];

    // Bước 3: Tính toán số suất Bếp cho từng lớp (Suất thường | Khay thay thế dị ứng | Đã cắt / Tự mang đồ riêng)
    const classBreakdown = classrooms.map((classroom) => {
        const cid = String(classroom._id);
        const classStudents = studentsByClassroom[cid] || [];
        const classMenu = menuByClassroom.get(cid) || null;
        const todayMenuDay = classMenu ? (classMenu.days || []).find((d) => d.dayOfWeek === weekday) : null;
        const classCancellations = cancellationsByClassroom.get(cid) || [];
        const approvedCancellations = classCancellations.filter((c) => c.status === 'approved');
        const pendingCancellations = classCancellations.filter((c) => c.status === 'pending_approval');
        const servingDoc = servingByClassroom.get(cid) || null;

        const conflictsByStudent = evaluateDayStudentMealConflicts(
            classStudents,
            todayMenuDay,
            classMenu?.allergySubstitutions || [],
            dishLookupMap,
            dateKey,
            { treatSeaweedAsSeafood }
        );

        const presentStudents = [];
        const absentStudents = [];
        const unmarkedStudents = [];
        const presentAllergyStudents = [];
        const expectedAllergyStudents = [];
        const bringOwnMealPresentStudents = [];
        const approvedLeaveStudents = [];
        let lateStudents = 0;

        classStudents.forEach((student) => {
            const sid = String(student._id);
            const attendance = attendanceByStudent.get(sid);
            const approvedLeave = leaveByStudent.get(sid);
            const compactStudent = { studentId: student._id, studentName: student.fullName };
            const isBringOwnMeal = student.mealProvisionMode === 'bring_own_meal';
            const profile = extractStudentDietaryProfile(student);
            const hasDeclaredSpecialDiet =
                profile.trueAllergies.length > 0 ||
                profile.dietaryRestrictions.length > 0 ||
                profile.foodTexture !== 'regular';
            const hasAnyKitchenHealthAlert =
                hasDeclaredSpecialDiet ||
                Boolean(profile.dietaryNote) ||
                Boolean(profile.medicalCondition);

            if (approvedLeave) {
                approvedLeaveStudents.push({ ...compactStudent, reason: approvedLeave.reason });
            }

            const isMarkedAbsent =
                attendance && !['present', 'late'].includes(attendance.status);
            if (hasAnyKitchenHealthAlert && !isMarkedAbsent && !( !attendance && approvedLeave )) {
                const todayHits = conflictsByStudent.get(sid) || [];
                expectedAllergyStudents.push({
                    studentId: student._id,
                    studentName: student.fullName,
                    classroomId: classroom._id,
                    className: classroom.name || classroom.fullName || 'Chưa rõ',
                    attendanceState: !attendance ? 'unmarked' : attendance.status,
                    mealProvisionMode: student.mealProvisionMode || 'school_kitchen',
                    hasTrueAllergy: profile.trueAllergies.length > 0,
                    allergies: profile.trueAllergies,
                    allergens: profile.trueAllergies.map((a) => a.allergenLabel),
                    dietaryRestrictions: profile.dietaryRestrictions.map((c) => ({
                        code: c,
                        label: DIETARY_RESTRICTION_LABELS_VI[c] || c
                    })),
                    foodTexture: profile.foodTexture,
                    foodTextureLabel: FOOD_TEXTURE_LABELS_VI[profile.foodTexture] || 'Cơm thường',
                    dietaryNote: profile.dietaryNote,
                    medicalNote: profile.medicalCondition,
                    medicalReviewRequired: Boolean(
                        profile.medicalCondition ||
                        profile.trueAllergies.some((a) => ['severe', 'anaphylaxis'].includes(a.severity))
                    ),
                    hasTodayMenuConflict: todayHits.length > 0,
                    todayConflicts: todayHits
                });
            }

            if (!attendance) {
                unmarkedStudents.push({
                    ...compactStudent,
                    hasApprovedLeave: Boolean(approvedLeave)
                });
            } else if (['present', 'late'].includes(attendance.status)) {
                const checkInAt = attendance.checkInTime || attendance.updatedAt || attendance.createdAt || null;
                presentStudents.push({
                    ...compactStudent,
                    status: attendance.status,
                    checkInAt,
                    skipAfternoonSnack: Boolean(attendance.skipAfternoonSnack),
                    mealProvisionMode: student.mealProvisionMode || 'school_kitchen'
                });
                if (attendance.status === 'late') lateStudents += 1;

                if (isBringOwnMeal) {
                    bringOwnMealPresentStudents.push({
                        studentId: student._id,
                        studentName: student.fullName,
                        dietaryNote: profile.dietaryNote || 'Phụ huynh chuẩn bị hộp đồ ăn riêng'
                    });
                } else if (hasDeclaredSpecialDiet) {
                    const todayHits = conflictsByStudent.get(sid) || [];
                    presentAllergyStudents.push({
                        studentId: student._id,
                        studentName: student.fullName,
                        allergens: profile.trueAllergies.map((a) => a.allergenLabel),
                        dietaryLabels: [
                            ...profile.dietaryRestrictions.map((c) => DIETARY_RESTRICTION_LABELS_VI[c] || c),
                            ...(profile.foodTexture !== 'regular' ? [FOOD_TEXTURE_LABELS_VI[profile.foodTexture]] : [])
                        ],
                        hasTodayMenuConflict: todayHits.length > 0,
                        todayConflicts: todayHits
                    });
                }
            } else {
                absentStudents.push({ ...compactStudent, status: attendance.status });
            }
        });

        const presentIdSet = new Set(presentStudents.map((s) => String(s.studentId)));
        const bringOwnMealPresentSet = new Set(bringOwnMealPresentStudents.map((s) => String(s.studentId)));
        const earlyCheckoutAfternoonSkipSet = new Set(
            presentStudents.filter((s) => s.skipAfternoonSnack).map((s) => String(s.studentId))
        );
        const baseProjectedExcludedSet = new Set();
        classStudents.forEach((st) => {
            const sid = String(st._id);
            if (leaveByStudent.has(sid) || st.mealProvisionMode === 'bring_own_meal') {
                baseProjectedExcludedSet.add(sid);
            }
        });

        // Tính chi tiết cho từng bữa trong ngày (Sáng, Phụ sáng, Trưa, Xế chiều)
        const mealBreakdown = {};
        MEAL_SLOTS.forEach((mealKey) => {
            const cancelledEventStudentIds = new Set();
            const projectedMealExcludedSet = new Set(baseProjectedExcludedSet);
            const mealCancelReasons = [];

            approvedCancellations.forEach((cancelDoc) => {
                if (!(cancelDoc.cancelledMeals || []).includes(mealKey)) return;
                mealCancelReasons.push(cancelDoc.title);
                if (cancelDoc.scope === 'entire_class') {
                    presentIdSet.forEach((sid) => cancelledEventStudentIds.add(sid));
                    classStudents.forEach((st) => projectedMealExcludedSet.add(String(st._id)));
                } else {
                    (cancelDoc.studentIds || []).forEach((rawId) => {
                        const sid = String(rawId);
                        if (presentIdSet.has(sid)) cancelledEventStudentIds.add(sid);
                        projectedMealExcludedSet.add(sid);
                    });
                }
            });

            const mealSpecificEarlySkip = mealKey === 'afternoonSnack' ? earlyCheckoutAfternoonSkipSet : new Set();
            const excludedSet = new Set([...bringOwnMealPresentSet, ...cancelledEventStudentIds, ...mealSpecificEarlySkip]);
            const kitchenServings = Math.max(0, presentStudents.length - excludedSet.size);
            const projectedMealServings = Math.max(0, classStudents.length - projectedMealExcludedSet.size);

            // Chỉ tách khay riêng cho những trẻ có mặt, KHÔNG bị cắt suất bữa này, VÀ trúng món dị ứng/chế độ ăn của bữa này
            const mealAllergyTrays = [];
            presentAllergyStudents.forEach((alSt) => {
                const sid = String(alSt.studentId);
                if (excludedSet.has(sid)) return;
                const mealHits = (alSt.todayConflicts || []).filter((h) => h.baseMeal === mealKey);
                if (mealHits.length > 0) {
                    const uniqueReplacements = [...new Set(mealHits.map((h) => h.replacementDishName).filter(Boolean))];
                    const uniqueTriggers = [...new Set(mealHits.map((h) => `${h.dishName} (${h.label})`))];
                    mealAllergyTrays.push({
                        studentId: alSt.studentId,
                        studentName: alSt.studentName,
                        triggersText: uniqueTriggers.join('; '),
                        replacementSummary: uniqueReplacements.join(' / ') || 'Khay chế biến riêng an toàn',
                        conflicts: mealHits
                    });
                }
            });

            // Dự kiến khay riêng cho ngày tương lai / sáng sớm chưa điểm danh (dựa trên sĩ số trừ đơn nghỉ phép, cắt suất và tự mang đồ)
            const projectedAllergyTrays = [];
            classStudents.forEach((st) => {
                const sid = String(st._id);
                if (projectedMealExcludedSet.has(sid) || st.mealProvisionMode === 'bring_own_meal') return;
                const stHits = (conflictsByStudent.get(sid) || []).filter((h) => h.baseMeal === mealKey);
                if (stHits.length > 0) {
                    projectedAllergyTrays.push({
                        studentId: st._id,
                        studentName: st.fullName,
                        conflicts: stHits
                    });
                }
            });

            const standardServingsCount = Math.max(0, kitchenServings - mealAllergyTrays.length);
            mealBreakdown[mealKey] = {
                mealType: mealKey,
                presentCount: presentStudents.length,
                kitchenServings,
                projectedServings: projectedMealServings,
                standardServingsCount,
                allergyTraysCount: mealAllergyTrays.length,
                allergyTrays: mealAllergyTrays,
                projectedAllergyTraysCount: projectedAllergyTrays.length,
                projectedAllergyTrays,
                excludedTotalCount: excludedSet.size,
                projectedExcludedCount: projectedMealExcludedSet.size,
                cancelledByEventCount: cancelledEventStudentIds.size,
                earlyCheckoutSkipCount: mealSpecificEarlySkip.size,
                bringOwnMealCount: [...bringOwnMealPresentSet].filter((id) => !cancelledEventStudentIds.has(id)).length,
                isEntireClassCancelled: approvedCancellations.some(
                    (c) => c.scope === 'entire_class' && (c.cancelledMeals || []).includes(mealKey)
                ),
                cancellationTitles: [...new Set(mealCancelReasons)]
            };
        });

        // Tổng hợp khay ăn riêng trong toàn bộ các bữa hôm nay (để hiển thị rõ trên thẻ Bếp của lớp)
        const activeAllergyTraysToday = [];
        presentAllergyStudents.forEach((alSt) => {
            const sid = String(alSt.studentId);
            const activeHits = (alSt.todayConflicts || []).filter((hit) => {
                const mealInfo = mealBreakdown[hit.baseMeal];
                if (!mealInfo) return false;
                const isCancelledForMeal = approvedCancellations.some(
                    (c) =>
                        (c.cancelledMeals || []).includes(hit.baseMeal) &&
                        (c.scope === 'entire_class' || (c.studentIds || []).some((id) => String(id) === sid))
                );
                return !isCancelledForMeal && !bringOwnMealPresentSet.has(sid);
            });
            if (activeHits.length > 0) {
                activeAllergyTraysToday.push({
                    studentId: alSt.studentId,
                    studentName: alSt.studentName,
                    conflicts: activeHits,
                    summaryText: activeHits
                        .map((h) => `${h.dishName} [${h.label} → ${h.replacementDishName}]`)
                        .join('; ')
                });
            }
        });

        // Số suất chuẩn bị đại diện cho lớp:
        // - Mặc định lấy Bữa trưa chính bán trú (`lunch`).
        // - Trường hợp lớp CHỈ cắt riêng Bữa trưa (VD: liên hoan trưa) nhưng vẫn ăn Bữa sáng / Bữa xế từ Bếp,
        //   tự động lấy bữa còn phục vụ có số suất cao nhất để Bếp vẫn theo dõi nấu & giao nhận đúng,
        //   đồng thời giữ bất biến toán học `standardServingsCount + allergyTraysCount === recommendedServings`.
        const activeScheduleMeals = classMenu?.mealScheduleMode === 'standard_moet'
            ? ['lunch', 'afternoonSnack']
            : ['lunch', 'afternoonSnack', 'breakfast', 'morningSnack'];
        let representativeMealKey = 'lunch';
        if (mealBreakdown.lunch.kitchenServings === 0) {
            const fallbackMeal = activeScheduleMeals.find((m) => (mealBreakdown[m]?.kitchenServings || 0) > 0);
            if (fallbackMeal) representativeMealKey = fallbackMeal;
        }
        const primaryMeal = mealBreakdown[representativeMealKey];
        const recommendedServings = primaryMeal.kitchenServings;
        const allergyTraysCount = Math.min(recommendedServings, activeAllergyTraysToday.length);
        const standardServingsCount = Math.max(0, recommendedServings - allergyTraysCount);
        const excludedServingsCount = primaryMeal.excludedTotalCount;

        // Dự kiến suất ăn cho ngày tương lai (hoặc sáng sớm chưa điểm danh xong): Sĩ số - Đơn nghỉ phép đã duyệt - Cắt suất - Tự mang đồ
        // Bữa đại diện của chế độ dự kiến phải tính theo số DỰ KIẾN (không theo điểm danh thực tế),
        // để khi cả lớp cắt Bữa trưa thì thẻ lớp ghi rõ đang hiển thị bữa nào thay vì gắn nhãn "trưa".
        let projectedRepresentativeMealKey = 'lunch';
        if (mealBreakdown.lunch.projectedServings === 0) {
            const fallbackProjectedMeal = activeScheduleMeals.find((m) => (mealBreakdown[m]?.projectedServings || 0) > 0);
            if (fallbackProjectedMeal) projectedRepresentativeMealKey = fallbackProjectedMeal;
        }
        const projectedServings = mealBreakdown[projectedRepresentativeMealKey].projectedServings;

        // Xác định trạng thái Chốt báo Bếp buổi sáng (mốc 08:30) & Trẻ đi muộn phát sinh sau khi chốt
        let morningReportStatus = 'awaiting_teacher_confirm';
        if (servingDoc?.teacherReportedAt) {
            morningReportStatus = 'teacher_confirmed';
        } else if (dateKey > vnClock.dateKey) {
            morningReportStatus = 'future_date';
        } else if (dateKey < vnClock.dateKey) {
            morningReportStatus = 'past_date';
        } else if (vnClock.minutesOfDay >= MORNING_REPORT_CUTOFF_MINUTES_VN) {
            morningReportStatus = 'auto_locked_0830';
        }

        let lateAdditionsCount = 0;
        let lateAdditionStudents = [];
        if (servingDoc?.teacherReportedAt) {
            const reportedAtMs = new Date(servingDoc.teacherReportedAt).getTime();
            const reportedKitchenCount =
                (Number(servingDoc.reportedStandardCount) || 0) + (Number(servingDoc.reportedAllergyTrayCount) || 0);
            lateAdditionStudents = presentStudents.filter((st) => {
                if (bringOwnMealPresentSet.has(String(st.studentId))) return false;
                const isCancelledRepMeal = approvedCancellations.some(
                    (c) =>
                        (c.cancelledMeals || []).includes(representativeMealKey) &&
                        (c.scope === 'entire_class' || (c.studentIds || []).some((id) => String(id) === String(st.studentId)))
                );
                if (isCancelledRepMeal) return false;
                return st.checkInAt && new Date(st.checkInAt).getTime() > reportedAtMs + 1000;
            });
            lateAdditionsCount = Math.max(
                lateAdditionStudents.length,
                Math.max(0, recommendedServings - reportedKitchenCount)
            );
        }

        return {
            classroomId: classroom._id,
            className: classroom.name || classroom.fullName || 'Chưa rõ',
            campus: classroom.campus || 'Cơ sở chính',
            hasPublishedMenuToday: Boolean(todayMenuDay),
            representativeMealKey,
            projectedRepresentativeMealKey,
            isLunchCancelledForEntireClass: mealBreakdown.lunch.isEntireClassCancelled,
            lunchKitchenServings: mealBreakdown.lunch.kitchenServings,
            lunchProjectedServings: mealBreakdown.lunch.projectedServings,
            totalEnrolledStudents: classStudents.length,
            actualPresentStudents: presentStudents.length,
            lateStudents,
            absentCount: absentStudents.length,
            approvedLeaveCount: approvedLeaveStudents.length,
            unmarkedCount: unmarkedStudents.length,
            recommendedServings,
            projectedServings,
            standardServingsCount,
            allergyTraysCount,
            activeAllergyTraysToday,
            excludedServingsCount,
            cancelledByEventCount: primaryMeal.cancelledByEventCount,
            bringOwnMealCount: bringOwnMealPresentStudents.length,
            bringOwnMealStudents: bringOwnMealPresentStudents,
            presentAllergyStudents,
            expectedAllergyStudents,
            mealBreakdown,
            activeCancellations: approvedCancellations.map((c) => ({
                _id: c._id,
                cancellationCode: c.cancellationCode,
                title: c.title,
                eventType: c.eventType,
                cancelledMeals: c.cancelledMeals,
                scope: c.scope,
                studentCount: c.scope === 'entire_class' ? classStudents.length : (c.studentIds || []).length,
                studentNames: c.studentNames || [],
                billingPolicy: c.billingPolicy,
                mealCreditWeight: c.mealCreditWeight,
                createdByName: c.createdByName
            })),
            pendingCancellations: pendingCancellations.map((c) => ({
                _id: c._id,
                cancellationCode: c.cancellationCode,
                title: c.title,
                cancelledMeals: c.cancelledMeals,
                scope: c.scope,
                studentCount: c.scope === 'entire_class' ? classStudents.length : (c.studentIds || []).length,
                billingPolicy: c.billingPolicy,
                createdByName: c.createdByName,
                createdAt: c.createdAt
            })),
            morningReport: {
                status: morningReportStatus,
                reportedAt: servingDoc?.teacherReportedAt || null,
                reportedByName: servingDoc?.teacherReportedByName || '',
                reportedKitchenServings:
                    servingDoc?.teacherReportedAt != null
                        ? (Number(servingDoc.reportedStandardCount) || 0) + (Number(servingDoc.reportedAllergyTrayCount) || 0)
                        : null,
                note: servingDoc?.teacherReportNote || '',
                lateAdditionsCount,
                lateAdditionStudents: lateAdditionStudents.map((s) => ({
                    studentId: s.studentId,
                    studentName: s.studentName,
                    checkInAt: s.checkInAt
                }))
            },
            hasEnrolledStudents: classStudents.length > 0,
            emptyStatusLabel: classStudents.length > 0 ? '' : 'Chưa có học sinh',
            attendanceComplete: classStudents.length > 0 && unmarkedStudents.length === 0,
            presentStudentIds: presentStudents.map((student) => student.studentId),
            absentStudents,
            unmarkedStudents
        };
    }).sort((left, right) => left.className.localeCompare(right.className, 'vi'));

    const totalEnrolledStudents = classBreakdown.reduce((sum, item) => sum + item.totalEnrolledStudents, 0);
    const totalStudentsPresent = classBreakdown.reduce((sum, item) => sum + item.actualPresentStudents, 0);
    const totalAbsentStudents = classBreakdown.reduce((sum, item) => sum + item.absentCount, 0);
    const totalUnmarkedStudents = classBreakdown.reduce((sum, item) => sum + item.unmarkedCount, 0);
    const totalAllergyTrays = classBreakdown.reduce((sum, item) => sum + item.allergyTraysCount, 0);
    const totalProjectedAllergyTrays = classBreakdown.reduce(
        (sum, item) =>
            sum +
            (item.mealBreakdown?.[item.projectedRepresentativeMealKey || 'lunch']?.projectedAllergyTraysCount || 0),
        0
    );

    // [P0-3] Chỉ được phép báo "Không có cảnh báo" khi TẤT CẢ các lớp có học sinh đều đã điểm danh xong 100%
    const nonEmptyClasses = classBreakdown.filter((item) => item.totalEnrolledStudents > 0);
    const unmarkedClassesCount = nonEmptyClasses.filter((item) => item.unmarkedCount > 0).length;
    const allNonEmptyClassesAttended =
        nonEmptyClasses.length > 0 && unmarkedClassesCount === 0 && totalUnmarkedStudents === 0;
    const allExpectedAllergyStudents = classBreakdown.flatMap((item) => item.expectedAllergyStudents || []);
    const presentAllergyAlertCount = allExpectedAllergyStudents.filter((st) =>
        ['present', 'late'].includes(st.attendanceState)
    ).length;

    let allergyCardStatus;
    if (nonEmptyClasses.length === 0) {
        allergyCardStatus = {
            state: 'no_enrolled_students',
            isWarning: true,
            isSafeToDeclareNoAlert: false,
            message: 'Chưa đủ dữ liệu: chưa có lớp nào có học sinh xếp lớp'
        };
    } else if (!allNonEmptyClassesAttended) {
        allergyCardStatus = {
            state: 'incomplete_attendance',
            isWarning: true,
            isSafeToDeclareNoAlert: false,
            message: `Chưa đủ dữ liệu: còn ${totalUnmarkedStudents} trẻ chưa điểm danh`
        };
    } else if (presentAllergyAlertCount > 0 || totalAllergyTrays > 0) {
        allergyCardStatus = {
            state: 'has_alerts',
            isWarning: true,
            isSafeToDeclareNoAlert: false,
            message: `${presentAllergyAlertCount || totalAllergyTrays} trẻ cần lưu ý ăn uống hôm nay`
        };
    } else {
        allergyCardStatus = {
            state: 'verified_safe',
            isWarning: false,
            isSafeToDeclareNoAlert: true,
            message: 'Không có cảnh báo dị ứng hôm nay'
        };
    }

    return {
        date: targetDate,
        dateKey,
        morningCutoffTime: '08:30',
        cancelCutoffTime: '16:00',
        totalEnrolledStudents,
        totalStudentsPresent,
        totalAbsentStudents,
        totalUnmarkedStudents,
        unmarkedClassesCount,
        nonEmptyClassesCount: nonEmptyClasses.length,
        allNonEmptyClassesAttended,
        totalProjectedAllergyTrays,
        expectedAllergyStudents: allExpectedAllergyStudents,
        allergyCardStatus,
        totalRecommendedServings: classBreakdown.reduce((sum, item) => sum + item.recommendedServings, 0),
        totalProjectedServings: classBreakdown.reduce((sum, item) => sum + item.projectedServings, 0),
        totalStandardServings: classBreakdown.reduce((sum, item) => sum + item.standardServingsCount, 0),
        totalAllergyTrays,
        // Số suất đã trừ tính theo BỮA TRƯA (lớp cắt cả bữa trưa có bữa đại diện là bữa xế -> không được ra 0)
        totalExcludedServings: classBreakdown.reduce((sum, item) => sum + (item.mealBreakdown?.lunch?.excludedTotalCount || 0), 0),
        // Tổng theo đúng từng bữa: tổng "đại diện" ở trên cộng lẫn bữa xế của lớp đã cắt trưa với bữa trưa của lớp khác,
        // nên Bếp/đi chợ phải dùng các tổng theo bữa dưới đây (đặc biệt `lunch`).
        totalsByMeal: MEAL_SLOTS.reduce((acc, mealKey) => {
            acc[mealKey] = classBreakdown.reduce((sum, item) => {
                const info = item.mealBreakdown?.[mealKey] || {};
                sum.kitchenServings += info.kitchenServings || 0;
                sum.projectedServings += info.projectedServings || 0;
                sum.standardServingsCount += info.standardServingsCount || 0;
                sum.allergyTrays += info.allergyTraysCount || 0;
                sum.allergyTraysCount += info.allergyTraysCount || 0;
                sum.projectedAllergyTrays += info.projectedAllergyTraysCount || 0;
                sum.excludedServings += info.excludedTotalCount || 0;
                sum.projectedExcludedServings += info.projectedExcludedCount || 0;
                sum.earlyCheckoutSkipCount += info.earlyCheckoutSkipCount || 0;
                return sum;
            }, {
                kitchenServings: 0,
                projectedServings: 0,
                standardServingsCount: 0,
                allergyTrays: 0,
                allergyTraysCount: 0,
                projectedAllergyTrays: 0,
                excludedServings: 0,
                projectedExcludedServings: 0,
                earlyCheckoutSkipCount: 0
            });
            return acc;
        }, {}),
        totalBringOwnMealStudents: classBreakdown.reduce((sum, item) => sum + item.bringOwnMealCount, 0),
        totalLateAdditions: classBreakdown.reduce((sum, item) => sum + (item.morningReport?.lateAdditionsCount || 0), 0),
        confirmedClassesCount: nonEmptyClasses.filter((item) => item.morningReport?.status === 'teacher_confirmed').length,
        emptyClassesCount: classBreakdown.length - nonEmptyClasses.length,
        pendingLateCancellationsCount: classBreakdown.reduce((sum, item) => sum + (item.pendingCancellations?.length || 0), 0),
        classBreakdown
    };
};

/**
 * Định mức tiền ăn trong ngày theo Biểu phí của trường (FeeSchedule.mealFee theo tháng, quy ra ngày = mealFee / 22
 * giống phần hoàn tiền ăn của Kế toán). Biểu phí riêng của lớp ưu tiên hơn biểu phí toàn trường.
 * @param {Array<{classroomId, className, servings}>} classServings
 */
const resolveDailyMealBudget = async (tenantFilter, dateKey, classServings = []) => {
    const [yy, mm] = dateKey.split('-');
    const feeSchedules = await FeeSchedule.find({ ...tenantFilter, period: `${mm}-${yy}` })
        .select('classroomId mealFee')
        .lean();
    const schoolWideFee = feeSchedules.find((f) => !f.classroomId && Number(f.mealFee) > 0) || null;
    const feeByClass = new Map(feeSchedules.filter((f) => f.classroomId).map((f) => [String(f.classroomId), f]));
    let totalMealRevenueBudget = 0;
    let servingsWithRate = 0;
    const classesMissingMealRate = [];
    classServings.forEach((cls) => {
        const fee = feeByClass.get(String(cls.classroomId)) || schoolWideFee;
        const dailyRate = fee && Number(fee.mealFee) > 0 ? Math.round(Number(fee.mealFee) / MEAL_FEE_BILLABLE_DAYS_PER_MONTH) : 0;
        if (!dailyRate) {
            if (cls.servings > 0) classesMissingMealRate.push(cls.className);
            return;
        }
        totalMealRevenueBudget += dailyRate * (cls.servings || 0);
        servingsWithRate += cls.servings || 0;
    });
    return {
        totalMealRevenueBudget,
        servingsWithRate,
        classesMissingMealRate,
        standardMealRatePerStudent: servingsWithRate > 0 ? Math.round(totalMealRevenueBudget / servingsWithRate) : 0,
        mealRateSource: feeSchedules.some((f) => Number(f.mealFee) > 0) ? 'fee_schedule' : 'not_configured',
        mealRatePeriod: `${mm}-${yy}`
    };
};

/**
 * Tính toán số suất ăn và chi phí nguyên liệu xuất kho trong ngày.
 */
const calculateDailyMealReport = async (date, tenantId = null) => {
    const targetDate = date ? new Date(date) : new Date();
    if (Number.isNaN(targetDate.getTime())) {
        throw Object.assign(new Error('Ngày báo cáo chi phí bữa ăn không hợp lệ'), { statusCode: 400 });
    }
    const servingPlan = await calculateDailyServingPlan(targetDate, null, tenantId);
    const { dateKey, totalStudentsPresent, totalRecommendedServings, classBreakdown } = servingPlan;

    const { start: startOfDay, end: endOfDay } = getWorkDateRange(dateKey, DEFAULT_SCHOOL_TIMEZONE);

    const tenantFilter = buildServiceTenantFilter(tenantId);
    const exportTransactions = await InventoryTransaction.find({
        ...tenantFilter,
        type: 'export',
        createdAt: { $gte: startOfDay, $lt: endOfDay }
    }).sort({ createdAt: -1 }).lean();

    const totalIngredientCost = exportTransactions.reduce((sum, item) => sum + (item.totalAmount || 0), 0);

    const {
        totalMealRevenueBudget,
        classesMissingMealRate,
        standardMealRatePerStudent,
        mealRateSource,
        mealRatePeriod
    } = await resolveDailyMealBudget(
        tenantFilter,
        dateKey,
        classBreakdown.map((cls) => ({ classroomId: cls.classroomId, className: cls.className, servings: cls.recommendedServings }))
    );
    const actualCostPerStudent = totalRecommendedServings > 0 ? Math.round(totalIngredientCost / totalRecommendedServings) : 0;
    const balance = totalMealRevenueBudget - totalIngredientCost;
    const budgetUtilizationPercent = totalMealRevenueBudget > 0
        ? Math.round((totalIngredientCost / totalMealRevenueBudget) * 1000) / 10
        : 0;
    const mealCostBreakdown = Object.values(exportTransactions.reduce((summary, transaction) => {
        const key = transaction.mealType || 'general';
        if (!summary[key]) summary[key] = { mealType: key, cost: 0, transactions: 0 };
        summary[key].cost += Number(transaction.totalAmount) || 0;
        summary[key].transactions += 1;
        return summary;
    }, {}));

    return {
        dateKey,
        date: targetDate,
        ...servingPlan,
        totalStudentsPresent,
        classBreakdown,
        standardMealRatePerStudent,
        mealRateSource,
        mealRatePeriod,
        classesMissingMealRate,
        isOverMealBudget: totalMealRevenueBudget > 0 && totalIngredientCost > totalMealRevenueBudget,
        totalMealRevenueBudget,
        totalIngredientCost,
        actualCostPerStudent,
        balance,
        budgetUtilizationPercent,
        exportTransactionsCount: exportTransactions.length,
        mealCostBreakdown,
        recentExpenseTransactions: exportTransactions.slice(0, 10).map((transaction) => ({
            _id: transaction._id,
            ingredientName: transaction.ingredientName,
            batchNumber: transaction.batchNumber || '',
            quantity: transaction.quantity,
            unit: transaction.unit,
            unitVi: formatNutritionUnitVi(transaction.unit, transaction.ingredientName),
            totalAmount: transaction.totalAmount,
            mealType: transaction.mealType,
            className: transaction.className || '',
            reason: transaction.reason || '',
            createdAt: transaction.createdAt,
            performedByName: transaction.performedByName || ''
        }))
    };
};

const CLONE_DAY_OFFSETS = {
    monday: 0,
    tuesday: 1,
    wednesday: 2,
    thursday: 3,
    friday: 4
};

/**
 * Sao chép thực đơn tuần sang lớp khác hoặc tuần khác
 */
const cloneWeeklyMenu = async (sourceMenuId, {
    targetClassroomId,
    targetSchoolYear,
    targetWeekNumber,
    targetStartDate,
    targetEndDate,
    userId,
    userName,
    tenantId = null
}) => {
    const tenantFilter = buildServiceTenantFilter(tenantId);
    const source = await Menu.findOne({ _id: sourceMenuId, ...tenantFilter }).lean();
    if (!source) {
        throw Object.assign(new Error('Không tìm thấy thực đơn nguồn'), { statusCode: 404 });
    }

    const targetClassroom = await Classroom.findOne({ _id: targetClassroomId, ...tenantFilter }).lean();
    if (!targetClassroom) {
        throw Object.assign(new Error('Không tìm thấy lớp học đích'), { statusCode: 404 });
    }

    const existing = await Menu.findOne({
        ...tenantFilter,
        classroomId: targetClassroomId,
        schoolYear: targetSchoolYear || source.schoolYear,
        weekNumber: targetWeekNumber,
        status: { $ne: 'archived' }
    }).lean();
    if (existing) {
        throw Object.assign(
            new Error(`Đã tồn tại thực đơn tuần ${targetWeekNumber} cho lớp ${targetClassroom.name}`),
            { statusCode: 409 }
        );
    }

    const parsedStart = targetStartDate ? new Date(targetStartDate) : new Date(source.startDate);
    const parsedEnd = targetEndDate ? new Date(targetEndDate) : new Date(source.endDate);
    if (Number.isNaN(parsedStart.getTime()) || Number.isNaN(parsedEnd.getTime())) {
        throw Object.assign(new Error('Ngày bắt đầu hoặc kết thúc thực đơn sao chép không hợp lệ'), { statusCode: 400 });
    }

    const startWorkDate = getWorkDate(parsedStart, DEFAULT_SCHOOL_TIMEZONE);
    const remappedDays = (source.days || []).map((day) => {
        const offset = CLONE_DAY_OFFSETS[day.dayOfWeek];
        return {
            ...day,
            date: offset !== undefined
                ? startOfWorkDate(addWorkDays(startWorkDate, offset), DEFAULT_SCHOOL_TIMEZONE)
                : day.date
        };
    });

    const allergyWarnings = await checkAllergyAndDiseaseConflicts(
        targetClassroomId,
        remappedDays,
        tenantId,
        source.allergySubstitutions || []
    );

    const newMenu = await Menu.create({
        tenantId: tenantId || null,
        classroomId: targetClassroomId,
        className: targetClassroom.name,
        schoolYear: targetSchoolYear || source.schoolYear,
        weekNumber: targetWeekNumber,
        startDate: parsedStart,
        endDate: parsedEnd,
        dietaryType: source.dietaryType,
        menuScope: 'single_class',
        sourceTemplateId: source.sourceTemplateId || null,
        sourceTemplateName: source.sourceTemplateName || '',
        allergySubstitutions: source.allergySubstitutions || [],
        medicalNotes: source.medicalNotes || '',
        allergensExcluded: source.allergensExcluded || [],
        days: remappedDays,
        allergyWarnings,
        status: 'draft',
        createdBy: userId,
        createdByName: userName,
        auditTrail: [{
            action: 'created',
            actorId: userId,
            actorName: userName || 'Người dùng',
            toStatus: 'draft',
            reason: `Sao chép từ thực đơn tuần ${source.weekNumber}`
        }]
    });

    return newMenu;
};

/**
 * Đánh giá tồn kho toàn diện theo 4 mức trực quan:
 * - `abundant` (Đang dồi dào / Còn nhiều): > 150% ngưỡng an toàn & không cận hạn
 * - `adequate` (Đủ dùng ổn định): > 100% đến 150% ngưỡng an toàn
 * - `warning` (Sắp hết / Cận hạn ≤ 3 ngày): 0 < tồn ≤ ngưỡng an toàn hoặc có lô cận hạn
 * - `critical` (Đã cạn kho / Đã hết hạn): tồn = 0 hoặc còn lô quá hạn chưa hủy
 */
const getInventoryAlerts = async (tenantId = null) => {
    const tenantFilter = buildServiceTenantFilter(tenantId);
    const now = new Date();
    const threeDaysLater = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
    const todayStart = startOfWorkDate(getWorkDate(now, DEFAULT_SCHOOL_TIMEZONE));

    const [expiredItems, expiringItems, masterIngredients, activeLots] = await Promise.all([
        Inventory.find({
            ...tenantFilter,
            quantity: { $gt: 0 },
            status: { $nin: ['disposed', 'depleted'] },
            expiryDate: { $lt: todayStart }
        }).populate('ingredientId', 'name unit minStockAlert').lean(),
        Inventory.find({
            ...tenantFilter,
            quantity: { $gt: 0 },
            status: { $nin: ['disposed', 'depleted'] },
            expiryDate: { $gte: todayStart, $lte: threeDaysLater }
        }).populate('ingredientId', 'name unit minStockAlert').lean(),
        IngredientMaster.find({
            ...tenantFilter,
            isSystemStandard: { $ne: true },
            status: 'active'
        }).sort({ name: 1 }).lean(),
        Inventory.find({
            ...tenantFilter,
            quantity: { $gt: 0 },
            status: { $nin: ['disposed', 'depleted'] }
        })
            .select('ingredientId ingredientName quantity unit expiryDate importedAt createdAt storageLocation storageType storageGroup maxStorageDays status costPerUnit')
            .lean()
    ]);

    const masterMap = new Map(masterIngredients.map((m) => [String(m._id), m]));
    const storageBreakdown = {
        freshLotsCount: 0,
        chilledLotsCount: 0,
        frozenLotsCount: 0,
        dryLotsCount: 0,
        mustDisposeNowLotsCount: 0,
        disposeDueTodayLotsCount: 0
    };

    const lotSummaryByIngredient = new Map();
    for (const lot of activeLots) {
        const key = String(lot.ingredientId);
        const masterDoc = masterMap.get(key) || { name: lot.ingredientName };
        const inferredFrozen = lot.storageType === 'frozen' || /tủ đông|kho đông|cấp đông|-18/i.test(String(lot.storageLocation || '')) ? 'frozen' : '';
        const policy = resolveIngredientStoragePolicy(masterDoc, inferredFrozen);
        const compliance = evaluateLotShelfLifeCompliance({
            importedAt: lot.importedAt || lot.createdAt,
            expiryDate: lot.expiryDate,
            policy,
            todayStart
        });

        if (compliance.storageType === 'fresh') storageBreakdown.freshLotsCount += 1;
        else if (compliance.storageType === 'chilled') storageBreakdown.chilledLotsCount += 1;
        else if (compliance.storageType === 'frozen') storageBreakdown.frozenLotsCount += 1;
        else storageBreakdown.dryLotsCount += 1;

        if (compliance.mustDisposeNow) storageBreakdown.mustDisposeNowLotsCount += 1;
        else if (compliance.disposeDueToday) storageBreakdown.disposeDueTodayLotsCount += 1;

        if (!lotSummaryByIngredient.has(key)) {
            lotSummaryByIngredient.set(key, {
                validStock: 0,
                expiredLotsCount: 0,
                nearExpiryLotsCount: 0,
                validLotsCount: 0,
                nearestExpiryDate: null,
                locations: new Set()
            });
        }
        const bucket = lotSummaryByIngredient.get(key);
        const expDate = lot.expiryDate ? new Date(lot.expiryDate) : null;

        if (expDate && expDate < todayStart) {
            bucket.expiredLotsCount += 1;
        } else {
            bucket.validStock += Number(lot.quantity) || 0;
            bucket.validLotsCount += 1;
            if (expDate && expDate <= threeDaysLater) {
                bucket.nearExpiryLotsCount += 1;
            }
            if (expDate && (!bucket.nearestExpiryDate || expDate < bucket.nearestExpiryDate)) {
                bucket.nearestExpiryDate = expDate;
            }
            if (lot.storageLocation) bucket.locations.add(lot.storageLocation);
        }
    }

    const lowStockAlerts = [];
    const depletedAlerts = [];
    const stockLevels = [];
    const tierCounts = { abundant: 0, adequate: 0, warning: 0, critical: 0 };

    for (const master of masterIngredients) {
        const key = String(master._id);
        const masterPolicy = resolveIngredientStoragePolicy(master);
        const bucket = lotSummaryByIngredient.get(key) || {
            validStock: 0,
            expiredLotsCount: 0,
            nearExpiryLotsCount: 0,
            validLotsCount: 0,
            nearestExpiryDate: null,
            locations: new Set()
        };
        const totalStock = Number(bucket.validStock.toFixed(3));
        const effectiveMin = Number(master.minStockAlert) > 0 ? Number(master.minStockAlert) : 5;
        const unitVi = formatNutritionUnitVi(master.unit, master.name);

        // Giữ tương thích ngược tuyệt đối với lowStockAlerts cũ (0 < totalStock <= minStockAlert)
        if (totalStock > 0 && totalStock <= master.minStockAlert) {
            lowStockAlerts.push({
                ingredientId: master._id,
                name: master.name,
                code: master.code,
                unit: master.unit,
                unitVi,
                currentStock: totalStock,
                minStockAlert: master.minStockAlert,
                recommendedOrderQty: Math.max(effectiveMin * 2 - totalStock, effectiveMin),
                standardPrice: master.standardPrice || 0
            });
        } else if (totalStock <= 0) {
            depletedAlerts.push({
                ingredientId: master._id,
                name: master.name,
                code: master.code,
                unit: master.unit,
                unitVi,
                currentStock: 0,
                minStockAlert: master.minStockAlert,
                recommendedOrderQty: Math.max(effectiveMin * 2, 10),
                standardPrice: master.standardPrice || 0
            });
        }

        let tier = 'abundant';
        let tierLabel = 'Còn nhiều (Dồi dào)';
        if (totalStock <= 0 || bucket.expiredLotsCount > 0) {
            tier = 'critical';
            tierLabel = totalStock <= 0 ? 'Đã hết sạch kho' : 'Có lô đã quá hạn';
        } else if (totalStock <= effectiveMin || bucket.nearExpiryLotsCount > 0) {
            tier = 'warning';
            tierLabel = totalStock <= effectiveMin ? 'Sắp hết — Cần nhập thêm' : 'Cận hạn dùng (≤ 3 ngày)';
        } else if (totalStock <= effectiveMin * 1.5) {
            tier = 'adequate';
            tierLabel = 'Đủ dùng ổn định';
        }

        tierCounts[tier] += 1;
        const ratioPercent = Math.min(200, Math.round((totalStock / effectiveMin) * 100));

        stockLevels.push({
            ingredientId: master._id,
            name: master.name,
            code: master.code,
            category: master.category,
            storageType: masterPolicy.storageType,
            storageTypeLabelVi: masterPolicy.storageTypeLabelVi,
            storageGroup: masterPolicy.code,
            storageGroupLabelVi: masterPolicy.labelVi,
            maxStorageDays: masterPolicy.maxStorageDays,
            recommendedTemp: masterPolicy.recommendedTemp,
            shelfRuleVi: masterPolicy.shelfRuleVi,
            unit: master.unit,
            unitVi,
            standardPrice: master.standardPrice || 0,
            currentStock: totalStock,
            minStockAlert: effectiveMin,
            ratioPercent,
            tier,
            tierLabel,
            validLotsCount: bucket.validLotsCount,
            nearExpiryLotsCount: bucket.nearExpiryLotsCount,
            expiredLotsCount: bucket.expiredLotsCount,
            nearestExpiryDate: bucket.nearestExpiryDate,
            locations: [...bucket.locations].join(', '),
            recommendedOrderQty: Number(Math.max(effectiveMin * 2 - totalStock, effectiveMin).toFixed(2))
        });
    }

    const tierPriority = { critical: 0, warning: 1, adequate: 2, abundant: 3 };
    stockLevels.sort((a, b) => {
        if (tierPriority[a.tier] !== tierPriority[b.tier]) {
            return tierPriority[a.tier] - tierPriority[b.tier];
        }
        return a.name.localeCompare(b.name, 'vi');
    });

    return {
        expiredItems,
        expiringItems,
        lowStockAlerts,
        depletedAlerts,
        stockLevels,
        tierCounts,
        storageBreakdown
    };
};

module.exports = {
    ALLERGEN_CODES,
    ALLERGEN_LABELS_VI,
    DIETARY_RESTRICTION_LABELS_VI,
    FOOD_TEXTURE_LABELS_VI,
    extractStudentDietaryProfile,
    formatNutritionUnitVi,
    cleanTestTag,
    normalizeRealKitchenDataForTenant,
    checkAllergyAndDiseaseConflicts,
    evaluateDayStudentMealConflicts,
    getSchoolAllergiesOverview,
    calculateDailyMealReport,
    resolveDailyMealBudget,
    calculateDailyServingPlan,
    cloneWeeklyMenu,
    getInventoryAlerts,
    normalizeAllergen
};
