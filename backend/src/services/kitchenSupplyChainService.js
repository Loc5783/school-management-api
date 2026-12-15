'use strict';

/**
 * @fileoverview Dịch vụ Chuỗi Cung ứng Đầu vào Bếp Bán trú (`UC-08` & `UC-09` — Nhánh KHOA):
 * 1. Đánh giá & cưỡng chế tuân thủ pháp lý Giấy chứng nhận VSATTP của Đối tác Nhà cung cấp (Luật ATTP 55/2010/QH12 & Bước 1 QĐ 1246/QĐ-BYT).
 * 2. Tính toán Bảng dự trù mua nguyên liệu theo ngày từ `Thực đơn đã công bố × Số suất từng bữa – Tồn kho khả dụng`,
 *    tự động bóc tách 2 luồng điều phối:
 *    - Nhánh Đồ tươi đi chợ theo ngày (`fresh`: thịt, cá, tôm, đậu phụ, rau lá...) -> Đưa thẳng vào Bếp chế biến trong ngày.
 *    - Nhánh Đồ lạnh trữ đông & Đồ khô (`chilled` / `frozen` / `dry`: sữa, mì, gạo, củ quả, đồ cấp đông...) -> Nhập vào Kho Lạnh / Khô xuất FEFO.
 * 3. Nghiệm thu nhận hàng 1 chạm từ Nhà cung cấp: Tự động nhập lô kho, xuất thẳng phần Đồ tươi dùng ngay vào ca Bếp hôm nay,
 *    cất phần trữ đông/đồ khô vào Kho và đồng bộ Đơn mua thực phẩm đã giao (`PurchaseOrder`) sang Kế toán (`/accounting/expenses`).
 */

const Supplier = require('../models/zone5_nutrition/Supplier');
const IngredientMaster = require('../models/zone5_nutrition/IngredientMaster');
const Inventory = require('../models/zone5_nutrition/Inventory');
const InventoryTransaction = require('../models/zone5_nutrition/InventoryTransaction');
const Dish = require('../models/zone5_nutrition/Dish');
const Menu = require('../models/zone5_nutrition/Menu');
const FoodInspection = require('../models/zone5_nutrition/FoodInspection');
const KitchenDayClosing = require('../models/zone5_nutrition/KitchenDayClosing');
const AccountingPeriod = require('../models/zone4_finance/AccountingPeriod');
const ProcurementRequest = require('../models/zone6_procurement/ProcurementRequest');
const PurchaseOrder = require('../models/zone6_procurement/PurchaseOrder');
const User = require('../models/zone1_system/User');
const Notification = require('../models/zone1_system/Notification');
const { calculateDailyServingPlan, formatNutritionUnitVi, resolveDailyMealBudget } = require('./nutritionService');
const { DAY_MS, resolveIngredientStoragePolicy } = require('./foodStorageRegulationService');
const { calculateLotStatus } = require('./inventoryTransactionService');
const {
    DEFAULT_SCHOOL_TIMEZONE,
    addWorkDays,
    getWorkDate,
    isValidWorkDate,
    startOfWorkDate
} = require('../utils/dateHelpers');
const { isValidObjectId } = require('../utils/idValidation');
const { runSafeTransaction } = require('../utils/safeTransaction');
const { buildCampusMongoCondition, mergeFilterWithCampus } = require('./campusScopeService');

const VSATTP_WARNING_DAYS = 30;

const SUPPLIER_CATEGORY_LABELS_VI = {
    meat: 'Thịt gia súc, gia cầm',
    seafood: 'Thủy hải sản (Cá, tôm...)',
    vegetable: 'Rau củ tươi',
    fruit: 'Trái cây tráng miệng',
    dry_grain: 'Gạo, mì, bún khô, ngũ cốc',
    dairy: 'Sữa & Chế phẩm sữa',
    spice: 'Gia vị, dầu ăn, nước mắm',
    equipment: 'Dụng cụ & Vật tư bếp',
    other: 'Mặt hàng khác'
};

const buildHttpError = (message, statusCode = 400, code = undefined) =>
    Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });

const buildServiceTenantFilter = (tenantId = null) => (tenantId ? { tenantId } : { tenantId: null });

const normalizeNameKey = (name = '') =>
    String(name || '')
        .toLocaleLowerCase('vi-VN')
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

/**
 * Đánh giá trạng thái hiệu lực Giấy chứng nhận VSATTP & tư cách cung ứng thực phẩm của Nhà cung cấp.
 *
 * @param {Object} supplier - Bản ghi `Supplier`
 * @param {Date} [nowDate] - Mốc thời gian kiểm tra
 * @returns {{
 *   isEligibleForImport: boolean,
 *   complianceStatus: 'valid' | 'expiring_soon' | 'expired_cert' | 'invalid_cert' | 'missing_cert_info' | 'suspended_or_inactive',
 *   labelVi: string,
 *   daysRemaining: number | null,
 *   certNumber: string,
 *   expiryDateKey: string | null
 * }}
 */
// Bản ghi cũ chưa có isRevoked: isValid === false trước đây chỉ do người dùng bỏ tích (thu hồi).
const isSupplierCertRevoked = (cert = {}) =>
    cert.isRevoked === true || (cert.isRevoked === undefined && cert.isValid === false);

const evaluateSupplierFoodSafetyCompliance = (supplier = {}, nowDate = new Date()) => {
    const todayKey = getWorkDate(nowDate, DEFAULT_SCHOOL_TIMEZONE);
    const todayStart = startOfWorkDate(todayKey, DEFAULT_SCHOOL_TIMEZONE);
    const cert = supplier.foodSafetyCert || {};
    const certNumber = String(cert.certNumber || '').trim();
    const expiryDate = cert.expiryDate ? new Date(cert.expiryDate) : null;
    const hasValidExpiry = expiryDate && !Number.isNaN(expiryDate.getTime());
    const expiryDateKey = hasValidExpiry ? getWorkDate(expiryDate, DEFAULT_SCHOOL_TIMEZONE) : null;

    if (supplier.status !== 'active') {
        return {
            isEligibleForImport: false,
            complianceStatus: 'suspended_or_inactive',
            labelVi: supplier.status === 'suspended' ? 'Đang tạm đình chỉ VSATTP' : 'Đã ngừng hợp tác',
            daysRemaining: null,
            certNumber,
            expiryDateKey
        };
    }

    const categories = Array.isArray(supplier.categories) ? supplier.categories : [];
    if (categories.length === 1 && categories[0] === 'equipment') {
        return {
            isEligibleForImport: false,
            complianceStatus: 'equipment_only',
            labelVi: 'Đối tác vật tư/thiết bị (Không cung ứng thực phẩm)',
            daysRemaining: null,
            certNumber,
            expiryDateKey
        };
    }

    if (isSupplierCertRevoked(cert)) {
        return {
            isEligibleForImport: false,
            complianceStatus: 'invalid_cert',
            labelVi: 'Giấy chứng nhận VSATTP không hợp lệ / bị thu hồi',
            daysRemaining: null,
            certNumber,
            expiryDateKey
        };
    }

    if (!certNumber) {
        return {
            isEligibleForImport: false,
            complianceStatus: 'missing_cert_info',
            labelVi: 'Thiếu số GCN VSATTP (Khóa nhập thực phẩm theo Luật ATTP)',
            daysRemaining: null,
            certNumber: '',
            expiryDateKey
        };
    }

    if (hasValidExpiry) {
        const expiryDayStart = startOfWorkDate(expiryDateKey, DEFAULT_SCHOOL_TIMEZONE);
        const daysRemaining = Math.round((expiryDayStart.getTime() - todayStart.getTime()) / DAY_MS);
        if (daysRemaining < 0) {
            return {
                isEligibleForImport: false,
                complianceStatus: 'expired_cert',
                labelVi: `Quá hạn Giấy VSATTP ${Math.abs(daysRemaining)} ngày (${expiryDateKey.split('-').reverse().join('/')})`,
                daysRemaining,
                certNumber,
                expiryDateKey
            };
        }
        if (daysRemaining <= VSATTP_WARNING_DAYS) {
            return {
                isEligibleForImport: true,
                complianceStatus: 'expiring_soon',
                labelVi: daysRemaining === 0
                    ? 'Giấy VSATTP hết hạn hôm nay'
                    : `Sắp hết hạn Giấy VSATTP (còn ${daysRemaining} ngày)`,
                daysRemaining,
                certNumber,
                expiryDateKey
            };
        }
        return {
            isEligibleForImport: true,
            complianceStatus: 'valid',
            labelVi: `Đạt chuẩn VSATTP (còn ${daysRemaining} ngày)`,
            daysRemaining,
            certNumber,
            expiryDateKey
        };
    }

    if (certNumber) {
        return {
            isEligibleForImport: true,
            complianceStatus: 'valid',
            labelVi: `Có GCN VSATTP (${certNumber})`,
            daysRemaining: null,
            certNumber,
            expiryDateKey: null
        };
    }

    return {
        isEligibleForImport: false,
        complianceStatus: 'missing_cert_info',
        labelVi: 'Thiếu số GCN VSATTP (Khóa nhập thực phẩm theo Luật ATTP)',
        daysRemaining: null,
        certNumber: '',
        expiryDateKey: null
    };
};

/**
 * Kiểm tra bắt buộc Đối tác Nhà cung cấp đủ điều kiện pháp lý VSATTP trước khi cho phép nhập thực phẩm.
 *
 * @param {string|ObjectId} supplierId
 * @param {Object} tenantFilter
 * @param {Date} [nowDate]
 */
const assertSupplierEligibleForFoodImport = async (supplierId, tenantFilter, nowDate = new Date()) => {
    if (!supplierId || !isValidObjectId(supplierId)) {
        throw buildHttpError('ID nhà cung cấp không hợp lệ', 400);
    }
    const supplier = await Supplier.findOne({ _id: supplierId, ...tenantFilter }).lean();
    if (!supplier) {
        throw buildHttpError('Nhà cung cấp không tồn tại trong phạm vi trường học', 404);
    }
    const compliance = evaluateSupplierFoodSafetyCompliance(supplier, nowDate);
    if (!compliance.isEligibleForImport) {
        throw buildHttpError(
            `Theo Luật ATTP 55/2010/QH12 & Bước 1 Kiểm thực QĐ 1246/QĐ-BYT: Không thể nhận thực phẩm từ đối tác "${supplier.name}" (${compliance.labelVi}). Vui lòng cập nhật gia hạn Giấy chứng nhận VSATTP hoặc chọn đối tác đạt chuẩn khác.`,
            422,
            'SUPPLIER_VSATTP_BLOCKED'
        );
    }
    return { supplier, compliance };
};

const toBaseUnitAmount = (quantity, unit) => {
    const num = Number(quantity);
    if (!Number.isFinite(num) || num < 0) return null;
    const raw = String(unit || '').trim().toLowerCase();
    if (raw === 'kg') return { amount: num * 1000, baseUnit: 'g' };
    if (['l', 'lit', 'lít', 'liter'].includes(raw)) return { amount: num * 1000, baseUnit: 'ml' };
    return { amount: num, baseUnit: raw || unit };
};

const fromBaseToTargetUnit = (baseAmount, baseUnit, targetUnit) => {
    const targetRaw = String(targetUnit || '').trim().toLowerCase();
    if (baseUnit === 'g' && targetRaw === 'kg') return Math.round((baseAmount / 1000) * 1000) / 1000;
    if (baseUnit === 'ml' && ['l', 'lit', 'lít', 'liter'].includes(targetRaw)) {
        return Math.round((baseAmount / 1000) * 1000) / 1000;
    }
    if (baseUnit === targetRaw || !targetRaw) return Math.round(baseAmount * 1000) / 1000;
    return null;
};

const inferSupplierCategoryFromIngredient = (ingredient = {}, storagePolicy = {}) => {
    const text = `${ingredient.name || ''} ${ingredient.category || ''}`.toLocaleLowerCase('vi-VN');
    if (/sữa|phô mai|sữa chua|bơ|váng sữa/.test(text)) return 'dairy';
    if (/tôm|cá|cua|mực|ngao|nghêu|hải sản/.test(text)) return 'seafood';
    if (/thịt|gà|bò|lợn|heo|chim|vịt|trứng/.test(text)) return 'meat';
    if (/chuối|táo|cam|quýt|xoài|dưa hấu|đu đủ|ổi|lê|thanh long|trái cây|hoa quả/.test(text)) return 'fruit';
    if (/rau|cải|mồng tơi|ngót|muống|bí|cà rốt|khoai|cà chua|su hào|bắp cải|nấm|đậu phụ/.test(text)) return 'vegetable';
    if (/mắm|muối|đường|dầu ăn|hành|tỏi|gia vị|hạt nêm/.test(text)) return 'spice';
    if (storagePolicy.storageType === 'dry' || /gạo|nếp|mì|miến|bún khô|phở khô|đậu xanh|đậu đen|hạt sen|bột/.test(text)) {
        return 'dry_grain';
    }
    return 'other';
};

const toMealItems = (meal = {}) =>
    Array.isArray(meal?.items) && meal.items.length ? meal.items : (meal?.dishId ? [meal] : []);

const toLunchItems = (lunch = {}, listKey, legacyKey) =>
    Array.isArray(lunch?.[listKey]) && lunch[listKey].length
        ? lunch[listKey]
        : (lunch?.[legacyKey]?.dishId ? [lunch[legacyKey]] : []);

/**
 * Tính Bảng Dự trù & Mua Nguyên liệu Theo Ngày / Trữ đông (`UC-09`),
 * tự động bóc tách 2 luồng đúng sơ đồ bảng trắng:
 * - `freshDailyItems` (`storageType === 'fresh'`): Đồ tươi đi chợ ngày (thịt, cá, tôm, rau...) -> Đưa thẳng vào Bếp nấu.
 * - `coldAndDryStorageItems` (`chilled` / `frozen` / `dry`): Đồ trữ đông & Đồ khô (sữa, mì, gạo...) -> Nhập vào Kho Lạnh / Khô.
 */
const MAX_STOCK_RESERVATION_DAYS = 7;

const calculateDailyProcurementPlan = async ({
    dateKey,
    tenantId = null,
    classroomIds = null,
    nowDate = new Date(),
    skipStockReservation = false
}) => {
    const resolvedDate = dateKey || getWorkDate(nowDate, DEFAULT_SCHOOL_TIMEZONE);
    if (!isValidWorkDate(resolvedDate)) {
        throw buildHttpError('Ngày lập dự trù mua nguyên liệu không hợp lệ (YYYY-MM-DD)', 400);
    }

    const todayKey = getWorkDate(nowDate, DEFAULT_SCHOOL_TIMEZONE);
    const isFutureDate = resolvedDate > todayKey;
    const serviceDayStart = startOfWorkDate(resolvedDate, DEFAULT_SCHOOL_TIMEZONE);
    const nextDayStart = startOfWorkDate(addWorkDays(resolvedDate, 1, DEFAULT_SCHOOL_TIMEZONE), DEFAULT_SCHOOL_TIMEZONE);
    const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
        new Date(`${resolvedDate}T00:00:00.000Z`).getUTCDay()
    ];

    const tenantFilter = buildServiceTenantFilter(tenantId);
    const sharedOrTenantDishFilter = tenantId
        ? { $or: [{ tenantId }, { tenantId: null, isSystemTemplate: true }] }
        : { tenantId: null };
    const sharedOrTenantIngFilter = tenantId
        ? { $or: [{ tenantId }, { tenantId: null, isSystemStandard: true }] }
        : { tenantId: null };

    // Bước 1: Gom toàn bộ dữ liệu Thực đơn, Suất ăn từng bữa, Kho & Đối tác NCC trong 1 lượt Promise.all (không N+1)
    const menuScopeFilter = Array.isArray(classroomIds) ? { classroomId: { $in: classroomIds } } : {};
    const [servingPlan, publishedMenus, activeLots, allIngredients, rawSuppliers] = await Promise.all([
        calculateDailyServingPlan(resolvedDate, classroomIds, tenantId, { nowDate }),
        Menu.find({
            ...tenantFilter,
            ...menuScopeFilter,
            status: 'published',
            startDate: { $lt: nextDayStart },
            endDate: { $gte: serviceDayStart }
        })
            .select('classroomId className days mealScheduleMode allergySubstitutions allergyWarnings')
            .lean(),
        Inventory.find({
            ...tenantFilter,
            quantity: { $gt: 0 },
            status: { $in: ['available', 'near_expiry'] },
            expiryDate: { $gte: serviceDayStart }
        })
            .select('ingredientId ingredientName quantity unit costPerUnit storageType expiryDate')
            .lean(),
        IngredientMaster.find({
            ...sharedOrTenantIngFilter,
            status: 'active'
        })
            .select('_id tenantId isSystemStandard code name category unit standardPrice minStockAlert refusePct')
            .lean(),
        Supplier.find(tenantFilter).sort({ rating: -1, name: 1 }).lean()
    ]);

    const suppliers = rawSuppliers.map((sup) => ({
        ...sup,
        vsattpCompliance: evaluateSupplierFoodSafetyCompliance(sup, nowDate)
    }));
    const eligibleSuppliers = suppliers.filter((s) => s.vsattpCompliance.isEligibleForImport);

    // Ưu tiên nguyên liệu riêng của trường nếu trùng tên/code với nguyên liệu chuẩn hệ thống
    const ingById = new Map();
    const ingByNameKey = new Map();
    allIngredients.forEach((ing) => {
        ingById.set(String(ing._id), ing);
        const nk = normalizeNameKey(ing.name);
        if (nk && (!ingByNameKey.has(nk) || !ing.isSystemStandard)) {
            ingByNameKey.set(nk, ing);
        }
    });

    // Nạp công thức các món xuất hiện trong ngày đang dự trù
    const menuByClass = new Map(publishedMenus.map((m) => [String(m.classroomId), m]));
    const dishIdSet = new Set();
    const dishNameSet = new Set();
    publishedMenus.forEach((menu) => {
        const dayObj = (menu.days || []).find((d) => d.dayOfWeek === weekday);
        if (!dayObj) return;
        const collect = (it) => {
            if (it?.dishId && isValidObjectId(it.dishId)) dishIdSet.add(String(it.dishId));
            if (it?.dishName) dishNameSet.add(String(it.dishName).trim());
        };
        ['breakfast', 'morningSnack', 'afternoonSnack', 'dinner'].forEach((m) => toMealItems(dayObj[m]).forEach(collect));
        [
            ['mainDishes', 'mainDish'],
            ['stirFryDishes', 'stirFryDish'],
            ['soupDishes', 'soupDish'],
            ['desserts', 'dessert']
        ].forEach(([lk, ok]) => toLunchItems(dayObj.lunch, lk, ok).forEach(collect));
        (menu.allergySubstitutions || []).forEach((sub) => {
            if (sub?.replacementDishId && isValidObjectId(sub.replacementDishId)) {
                dishIdSet.add(String(sub.replacementDishId));
            }
            if (sub?.replacementDishName) {
                dishNameSet.add(String(sub.replacementDishName).trim());
            }
        });
    });

    (servingPlan.classBreakdown || []).forEach((cls) => {
        Object.values(cls.mealBreakdown || {}).forEach((mInfo) => {
            [...(mInfo.allergyTrays || []), ...(mInfo.projectedAllergyTrays || [])].forEach((tray) => {
                (tray.conflicts || []).forEach((hit) => {
                    if (hit?.replacementDishId && isValidObjectId(hit.replacementDishId)) {
                        dishIdSet.add(String(hit.replacementDishId));
                    }
                    if (hit?.replacementDishName) {
                        dishNameSet.add(String(hit.replacementDishName).trim());
                    }
                });
            });
        });
    });

    const dishOr = [];
    if (dishIdSet.size) dishOr.push({ _id: { $in: [...dishIdSet] } });
    if (dishNameSet.size) dishOr.push({ name: { $in: [...dishNameSet] } });
    const dishes = dishOr.length
        ? await Dish.find({ status: 'active', $and: [sharedOrTenantDishFilter, { $or: dishOr }] })
            .select('_id name ingredients isSystemTemplate')
            .lean()
        : [];

    const dishById = new Map(dishes.map((d) => [String(d._id), d]));
    const dishByName = new Map();
    dishes.forEach((d) => {
        const k = String(d.name || '').trim().toLocaleLowerCase('vi-VN');
        if (!dishByName.has(k) || !d.isSystemTemplate) dishByName.set(k, d);
    });

    // Bước 2: Nếu tra cứu sáng sớm hôm nay khi toàn trường chưa điểm danh bé nào, dùng số suất dự kiến đi chợ (`projectedServings`)
    const useProjectedMode =
        isFutureDate ||
        (resolvedDate === todayKey &&
            servingPlan.totalStudentsPresent === 0 &&
            servingPlan.totalUnmarkedStudents > 0);

    const requiredMap = new Map();
    const missingMenus = [];
    const unlinkedReplacementTrays = [];

    (servingPlan.classBreakdown || []).forEach((cls) => {
        const menu = menuByClass.get(String(cls.classroomId));
        const dayObj = menu?.days?.find((d) => d.dayOfWeek === weekday);
        const classTargetServings = useProjectedMode ? cls.projectedServings : cls.recommendedServings;
        if (!dayObj) {
            if (classTargetServings > 0) missingMenus.push(cls.className);
            return;
        }

        const mealSlots = [
            { mealKey: 'breakfast', items: toMealItems(dayObj.breakfast) },
            { mealKey: 'morningSnack', items: toMealItems(dayObj.morningSnack) },
            {
                mealKey: 'lunch',
                items: [
                    ...toLunchItems(dayObj.lunch, 'mainDishes', 'mainDish'),
                    ...toLunchItems(dayObj.lunch, 'stirFryDishes', 'stirFryDish'),
                    ...toLunchItems(dayObj.lunch, 'soupDishes', 'soupDish'),
                    ...toLunchItems(dayObj.lunch, 'desserts', 'dessert')
                ]
            },
            { mealKey: 'afternoonSnack', items: toMealItems(dayObj.afternoonSnack) },
            { mealKey: 'dinner', items: toMealItems(dayObj.dinner) }
        ];

        const addDishIngredientsForServings = (dish, servingsCount) => {
            if (!dish?.ingredients?.length || !(servingsCount > 0)) return;
            dish.ingredients.forEach((ingLine) => {
                const master =
                    (ingLine.ingredientId && ingById.get(String(ingLine.ingredientId))) ||
                    ingByNameKey.get(normalizeNameKey(ingLine.ingredientName));
                const converted = toBaseUnitAmount(ingLine.quantity, ingLine.unit || master?.unit);
                if (!converted || !(converted.amount > 0)) return;

                const refusePct = Math.min(85, Math.max(0, Number(ingLine.refusePct ?? master?.refusePct ?? 0) || 0));
                const grossPerChild = refusePct > 0 ? converted.amount / (1 - refusePct / 100) : converted.amount;

                const resolvedMaster = master || (ingLine.ingredientId ? ingById.get(String(ingLine.ingredientId)) : null);
                const nameKey = normalizeNameKey(resolvedMaster?.name || ingLine.ingredientName);
                const groupKey = `${nameKey || String(resolvedMaster?._id || ingLine.ingredientId)}:${converted.baseUnit}`;

                if (!requiredMap.has(groupKey)) {
                    requiredMap.set(groupKey, {
                        groupKey,
                        master: resolvedMaster,
                        ingredientId: resolvedMaster?._id || ingLine.ingredientId || null,
                        ingredientName: resolvedMaster?.name || ingLine.ingredientName || 'Nguyên liệu',
                        nameKey,
                        baseUnit: converted.baseUnit,
                        requiredBaseAmount: 0,
                        usedInDishes: new Set()
                    });
                }
                const entry = requiredMap.get(groupKey);
                entry.requiredBaseAmount += grossPerChild * servingsCount;
                entry.usedInDishes.add(dish.name);
            });
        };

        mealSlots.forEach(({ mealKey, items }) => {
            const mealInfo = cls.mealBreakdown?.[mealKey];
            const mealServings = mealInfo
                ? Number((useProjectedMode ? mealInfo.projectedServings : mealInfo.kitchenServings) || 0)
                : Number(classTargetServings || 0);
            if (!(mealServings > 0)) return;

            // Đối chiếu các khay dị ứng có món thay thế cụ thể để giảm đúng số suất món gốc & cộng đúng số suất món thay thế
            const activeTrays = mealInfo
                ? (useProjectedMode ? mealInfo.projectedAllergyTrays : mealInfo.allergyTrays) || []
                : [];
            const substitutedCountByDishKey = new Map();
            const replacementCountByDish = new Map();
            let unlinkedReplacementTrayCount = 0;

            activeTrays.forEach((tray) => {
                const seenSourceDish = new Set();
                let trayHasUnlinkedDish = false;
                (tray.conflicts || []).forEach((hit) => {
                    const srcKey = hit.dishId
                        ? `id:${String(hit.dishId)}`
                        : `name:${String(hit.dishName || '').trim().toLocaleLowerCase('vi-VN')}`;
                    if (seenSourceDish.has(srcKey)) return;
                    seenSourceDish.add(srcKey);

                    // P06: Phương án thay thế bị loại (có replacementSafetyIssue) -> KHÔNG được dùng để cộng nguyên liệu thay thế
                    // và KHÔNG dùng phương án bị loại này khi trừ nguyên liệu đi chợ.
                    if (hit?.replacementSafetyIssue) {
                        trayHasUnlinkedDish = true;
                        return;
                    }

                    const repDish = (hit?.replacementDishId && dishById.get(String(hit.replacementDishId))) || null;

                    // Trẻ trong khay dị ứng hợp lệ KHÔNG ăn món gốc: trừ suất món gốc để không mua dư.
                    substitutedCountByDishKey.set(srcKey, (substitutedCountByDishKey.get(srcKey) || 0) + 1);
                    if (!repDish) {
                        trayHasUnlinkedDish = true;
                        return;
                    }
                    const repKey = String(repDish._id);
                    replacementCountByDish.set(repKey, {
                        dish: repDish,
                        count: (replacementCountByDish.get(repKey)?.count || 0) + 1
                    });
                });
                // Đếm theo KHAY (1 trẻ / 1 bữa), không theo số món gốc bị trùng trong khay
                if (trayHasUnlinkedDish) unlinkedReplacementTrayCount += 1;
            });

            items.forEach((item) => {
                const dish =
                    (item?.dishId && dishById.get(String(item.dishId))) ||
                    dishByName.get(String(item?.dishName || '').trim().toLocaleLowerCase('vi-VN'));
                if (!dish?.ingredients?.length) return;

                const subById = item?.dishId ? substitutedCountByDishKey.get(`id:${String(item.dishId)}`) || 0 : 0;
                const subByName =
                    substitutedCountByDishKey.get(
                        `name:${String(item?.dishName || dish.name || '').trim().toLocaleLowerCase('vi-VN')}`
                    ) || 0;
                const deductedTrays = Math.max(subById, subByName);
                const effectiveDishServings = Math.max(0, mealServings - deductedTrays);
                addDishIngredientsForServings(dish, effectiveDishServings);
            });

            for (const { dish: repDish, count } of replacementCountByDish.values()) {
                addDishIngredientsForServings(repDish, Math.min(mealServings, count));
            }
            if (unlinkedReplacementTrayCount > 0) {
                unlinkedReplacementTrays.push({
                    classroomId: cls.classroomId,
                    className: cls.className,
                    mealKey,
                    trayCount: unlinkedReplacementTrayCount
                });
            }
        });
    });

    // Bước 3: Tổng hợp tồn kho khả dụng theo cả ID và tên chuẩn hóa
    const stockByIdBase = new Map();
    const stockByNameBase = new Map();
    activeLots.forEach((lot) => {
        const conv = toBaseUnitAmount(lot.quantity, lot.unit);
        if (!conv) return;
        if (lot.ingredientId) {
            const ik = `${String(lot.ingredientId)}:${conv.baseUnit}`;
            stockByIdBase.set(ik, (stockByIdBase.get(ik) || 0) + conv.amount);
        }
        const nk = normalizeNameKey(lot.ingredientName);
        if (nk) {
            const nameKey = `${nk}:${conv.baseUnit}`;
            stockByNameBase.set(nameKey, (stockByNameBase.get(nameKey) || 0) + conv.amount);
        }
    });

    // Bước 3b: Giữ chỗ tồn kho cho các ngày phục vụ TRƯỚC ngày đang dự trù (đã có thực đơn duyệt):
    // cùng một lượng tồn kho không được tính cho nhiều ngày. Hôm nay chỉ giữ chỗ khi bếp chưa xuất kho cho ngày hôm nay.
    const reservedByIdBase = new Map();
    const reservedByNameBase = new Map();
    const reservedForDates = [];
    if (isFutureDate && !skipStockReservation) {
        const todayExported = await InventoryTransaction.exists({
            ...tenantFilter,
            type: 'export',
            mealDate: { $gte: startOfWorkDate(todayKey, DEFAULT_SCHOOL_TIMEZONE), $lt: startOfWorkDate(addWorkDays(todayKey, 1, DEFAULT_SCHOOL_TIMEZONE), DEFAULT_SCHOOL_TIMEZONE) }
        });
        let cursor = todayExported ? addWorkDays(todayKey, 1, DEFAULT_SCHOOL_TIMEZONE) : todayKey;
        let guard = 0;
        while (cursor < resolvedDate && guard < MAX_STOCK_RESERVATION_DAYS) {
            guard += 1;
            const earlierPlan = await calculateDailyProcurementPlan({
                dateKey: cursor,
                tenantId,
                classroomIds,
                nowDate,
                skipStockReservation: true
            });
            const earlierItems = [...earlierPlan.freshDailyItems, ...earlierPlan.coldAndDryStorageItems];
            if (earlierItems.length) reservedForDates.push(cursor);
            earlierItems.forEach((item) => {
                const conv = toBaseUnitAmount(item.requiredQuantity, item.unit);
                if (!conv) return;
                if (item.ingredientId) {
                    const ik = `${String(item.ingredientId)}:${conv.baseUnit}`;
                    reservedByIdBase.set(ik, (reservedByIdBase.get(ik) || 0) + conv.amount);
                }
                const nk = normalizeNameKey(item.ingredientName);
                if (nk) {
                    const nameKey = `${nk}:${conv.baseUnit}`;
                    reservedByNameBase.set(nameKey, (reservedByNameBase.get(nameKey) || 0) + conv.amount);
                }
            });
            cursor = addWorkDays(cursor, 1, DEFAULT_SCHOOL_TIMEZONE);
        }
    }

    const freshDailyItems = [];
    const coldAndDryStorageItems = [];

    for (const entry of requiredMap.values()) {
        const master = entry.master;
        const storagePolicy = resolveIngredientStoragePolicy(master || { name: entry.ingredientName });
        const grossStockBase =
            (entry.ingredientId && stockByIdBase.get(`${String(entry.ingredientId)}:${entry.baseUnit}`)) ??
            (entry.nameKey ? stockByNameBase.get(`${entry.nameKey}:${entry.baseUnit}`) : 0) ??
            0;
        const reservedBase =
            (entry.ingredientId && reservedByIdBase.get(`${String(entry.ingredientId)}:${entry.baseUnit}`)) ??
            (entry.nameKey ? reservedByNameBase.get(`${entry.nameKey}:${entry.baseUnit}`) : 0) ??
            0;
        const stockBase = Math.max(0, grossStockBase - reservedBase);

        const shortageBase = Math.max(0, entry.requiredBaseAmount - stockBase);
        const masterUnit = master?.unit || (entry.baseUnit === 'g' ? 'kg' : entry.baseUnit === 'ml' ? 'l' : entry.baseUnit);

        const requiredInMasterUnit =
            fromBaseToTargetUnit(entry.requiredBaseAmount, entry.baseUnit, masterUnit) ??
            Math.round(entry.requiredBaseAmount * 1000) / 1000;
        const availableInMasterUnit =
            fromBaseToTargetUnit(stockBase, entry.baseUnit, masterUnit) ??
            Math.round(stockBase * 1000) / 1000;
        const shortageInMasterUnit =
            fromBaseToTargetUnit(shortageBase, entry.baseUnit, masterUnit) ??
            Math.round(shortageBase * 1000) / 1000;

        const supplierCategory = inferSupplierCategoryFromIngredient(master || { name: entry.ingredientName }, storagePolicy);
        // Chỉ gợi ý NCC đúng nhóm hàng; không có thì để trống và báo thiếu NCC (không gán NCC sai nhóm).
        const suggestedSupplier =
            eligibleSuppliers.find((s) => (s.categories || []).includes(supplierCategory)) || null;

        const isFreshDaily = storagePolicy.storageType === 'fresh';
        const standardPrice = Number(master?.standardPrice || 0);
        const suggestedOrderQty = shortageInMasterUnit > 0
            ? (isFreshDaily
                ? Math.round(shortageInMasterUnit * 100) / 100
                : Math.max(Math.ceil(shortageInMasterUnit * 10) / 10, Number(master?.minStockAlert) || 0))
            : 0;

        const formattedItem = {
            ingredientId: entry.ingredientId,
            ingredientName: entry.ingredientName,
            unit: masterUnit,
            unitVi: formatNutritionUnitVi(masterUnit, entry.ingredientName),
            storageType: storagePolicy.storageType,
            storageTypeLabelVi: storagePolicy.storageTypeLabelVi,
            maxStorageDays: storagePolicy.maxStorageDays,
            recommendedTemp: storagePolicy.recommendedTemp,
            defaultStorageLocation: storagePolicy.defaultLocation,
            procurementChannel: isFreshDaily ? 'fresh_daily' : 'cold_and_dry_storage',
            defaultDestination: isFreshDaily ? 'direct_kitchen_use' : 'warehouse_storage',
            requiredQuantity: requiredInMasterUnit,
            availableStockQuantity: availableInMasterUnit,
            reservedForEarlierDaysQuantity:
                fromBaseToTargetUnit(Math.min(reservedBase, grossStockBase), entry.baseUnit, masterUnit) ??
                Math.round(Math.min(reservedBase, grossStockBase) * 1000) / 1000,
            shortageQuantity: shortageInMasterUnit,
            suggestedOrderQuantity: suggestedOrderQty,
            unitPrice: standardPrice,
            estimatedCost: Math.round(suggestedOrderQty * standardPrice),
            supplierCategory,
            supplierCategoryLabelVi: SUPPLIER_CATEGORY_LABELS_VI[supplierCategory] || 'Thực phẩm',
            suggestedSupplierId: suggestedSupplier?._id || null,
            suggestedSupplierName: suggestedSupplier?.name || '',
            isSupplierMissing: !suggestedSupplier,
            usedInDishes: [...entry.usedInDishes]
        };

        if (isFreshDaily) {
            freshDailyItems.push(formattedItem);
        } else {
            coldAndDryStorageItems.push(formattedItem);
        }
    }

    const byShortageFirst = (a, b) =>
        (b.shortageQuantity > 0 ? 1 : 0) - (a.shortageQuantity > 0 ? 1 : 0) ||
        a.ingredientName.localeCompare(b.ingredientName, 'vi');

    freshDailyItems.sort(byShortageFirst);
    coldAndDryStorageItems.sort(byShortageFirst);

    // Dự toán chi phí TRƯỚC khi mua: giá trị nguyên liệu cần cho ngày (kể cả phần lấy từ kho) so với định mức tiền ăn.
    const allPlanItems = [...freshDailyItems, ...coldAndDryStorageItems];
    const mealBudget = await resolveDailyMealBudget(
        tenantFilter,
        resolvedDate,
        (servingPlan.classBreakdown || []).map((cls) => ({
            classroomId: cls.classroomId,
            className: cls.className,
            servings: useProjectedMode ? cls.projectedServings : cls.recommendedServings
        }))
    );
    const estimatedIngredientCost = Math.round(
        allPlanItems.reduce((sum, item) => sum + (Number(item.requiredQuantity) || 0) * (Number(item.unitPrice) || 0), 0)
    );
    const costEstimate = {
        estimatedIngredientCost,
        estimatedPurchaseCost: allPlanItems.reduce((sum, item) => sum + (item.estimatedCost || 0), 0),
        totalMealRevenueBudget: mealBudget.totalMealRevenueBudget,
        standardMealRatePerStudent: mealBudget.standardMealRatePerStudent,
        mealRateSource: mealBudget.mealRateSource,
        mealRatePeriod: mealBudget.mealRatePeriod,
        classesMissingMealRate: mealBudget.classesMissingMealRate,
        isOverMealBudget: mealBudget.totalMealRevenueBudget > 0 && estimatedIngredientCost > mealBudget.totalMealRevenueBudget
    };

    return {
        dateKey: resolvedDate,
        calculationBasis: useProjectedMode ? 'projected_headcount' : 'live_attendance',
        servingsSummary: (() => {
            // Tóm tắt theo Bữa trưa (bữa chính quyết định đi chợ) thay vì cộng "suất đại diện" lẫn nhiều bữa;
            // ngày tương lai dùng số khay dị ứng DỰ KIẾN (trẻ chưa điểm danh nên số khay thực tế luôn = 0).
            const lunch = servingPlan.totalsByMeal?.lunch || {};
            const lunchServings = useProjectedMode ? (lunch.projectedServings || 0) : (lunch.kitchenServings || 0);
            const lunchTrays = useProjectedMode ? (lunch.projectedAllergyTrays || 0) : (lunch.allergyTrays || 0);
            return {
                totalServings: lunchServings,
                totalStandardServings: Math.max(0, lunchServings - lunchTrays),
                totalAllergyTrays: lunchTrays,
                totalExcludedServings: useProjectedMode ? (lunch.projectedExcludedServings || 0) : (lunch.excludedServings || 0),
                servingsByMeal: Object.fromEntries(
                    Object.entries(servingPlan.totalsByMeal || {}).map(([mealKey, info]) => [mealKey, {
                        servings: useProjectedMode ? info.projectedServings : info.kitchenServings,
                        allergyTrays: useProjectedMode ? info.projectedAllergyTrays : info.allergyTrays
                    }])
                )
            };
        })(),
        missingMenus,
        unlinkedReplacementTrays,
        costEstimate,
        stockReservation: { reservedForDates },
        freshDailyItems,
        coldAndDryStorageItems,
        suppliers: suppliers.map((s) => ({
            _id: s._id,
            code: s.code,
            name: s.name,
            phone: s.phone,
            contactPerson: s.contactPerson,
            categories: s.categories || [],
            rating: s.rating || 5,
            status: s.status,
            foodSafetyCert: s.foodSafetyCert || {},
            vsattpCompliance: s.vsattpCompliance
        }))
    };
};

/**
 * Nghiệm thu nhận hàng 1 chạm từ Đối tác Nhà cung cấp (`POST /api/nutrition/procurement/receive-batch`):
 * - Bắt buộc kiểm tra Nhà cung cấp còn hạn Giấy chứng nhận VSATTP.
 * - Với dòng `destination = 'direct_kitchen_use'` (Đồ tươi mua theo ngày đưa vào Bếp nấu ngay trong ngày hôm nay):
 *   Ghi nhận lô nhập kho truy xuất nguồn gốc VÀ tự động xuất lượng nấu trong ngày vào ca Bếp (phần dư nếu có giữ lại tủ mát/trữ đông).
 * - Với dòng `destination = 'warehouse_storage'` (Đồ trữ đông / Đồ khô):
 *   Nhập thẳng vào Kho Đồ lạnh / Đồ khô theo đúng hạn bảo quản pháp lý để xuất dần theo FEFO.
 * - Tự động sinh Đơn mua thực phẩm đã giao (`PurchaseOrder` `status = 'delivered'`) theo từng Nhà cung cấp để Kế toán đối soát chi tại `/accounting/expenses`.
 */
const receiveDailyProcurementBatch = async ({
    payload = {},
    actorUser,
    tenantFilter,
    tenantId = null,
    createBatchNumber,
    nowDate = new Date(),
    campusInfo = null
}) => {
    const todayKey = getWorkDate(nowDate, DEFAULT_SCHOOL_TIMEZONE);
    const todayStart = startOfWorkDate(todayKey, DEFAULT_SCHOOL_TIMEZONE);
    const serviceDate = payload.serviceDate || todayKey;
    if (!isValidWorkDate(serviceDate)) {
        throw buildHttpError('Ngày nghiệm thu nguyên liệu không hợp lệ (YYYY-MM-DD)', 400);
    }
    if (serviceDate < todayKey) {
        throw buildHttpError(
            `Không được phép nghiệm thu lùi ngày cho ca bếp đã qua (${serviceDate.split('-').reverse().join('/')}).`,
            409,
            'PAST_SERVICE_DATE'
        );
    }
    const maxFutureDate = addWorkDays(todayKey, 7, DEFAULT_SCHOOL_TIMEZONE);
    if (serviceDate > maxFutureDate) {
        throw buildHttpError(
            'Chỉ được nghiệm thu nguyên liệu cho ngày hôm nay hoặc chuẩn bị trữ kho trước tối đa 7 ngày.',
            422,
            'SERVICE_DATE_TOO_FAR'
        );
    }

    const rawItems = Array.isArray(payload.items) ? payload.items : [];
    if (!rawItems.length) {
        throw buildHttpError('Vui lòng chọn ít nhất 1 mặt hàng nguyên liệu để nghiệm thu nhận hàng', 400);
    }
    if (rawItems.length > 100) {
        throw buildHttpError('Mỗi đợt nghiệm thu tối đa 100 dòng nguyên liệu', 422);
    }

    // Kiểm tra biểu mẫu Kiểm thực Bước 1 (Mẫu số 1 - QĐ 1246/QĐ-BYT Bộ Y tế)
    const step1CheckInput = payload.step1Check && typeof payload.step1Check === 'object' ? payload.step1Check : {};
    const step1Checks = {
        sourceVerified: step1CheckInput.sourceVerified !== false,
        packagingPassed: step1CheckInput.packagingPassed !== false,
        sensoryPassed: step1CheckInput.sensoryPassed !== false
    };
    if (!step1Checks.sourceVerified || !step1Checks.packagingPassed || !step1Checks.sensoryPassed) {
        throw buildHttpError(
            'Theo Mẫu số 1 Quyết định 1246/QĐ-BYT (Bộ Y tế): Nghiêm cấm tiếp nhận lô nguyên liệu không đạt kiểm tra nguồn gốc, bao bì nhãn mác hoặc cảm quan tươi sống. Vui lòng lập biên bản từ chối nhận hàng từ Nhà cung cấp.',
            422,
            'STEP1_INSPECTION_REJECTED'
        );
    }
    const deliveryNoteCode = String(payload.deliveryNoteCode || '').trim().slice(0, 80);

    // Chốt chặn vòng đời: Ca bếp phân hiệu đã chốt sổ cuối ngày (`KitchenDayClosing`) hoặc Kỳ kế toán đã khóa (`AccountingPeriod`)
    const currentAccountingMonth = todayKey.slice(0, 7);
    const closingCampusCond = campusInfo?.campus
        ? buildCampusMongoCondition(campusInfo.campus)
        : (campusInfo?.code ? { campusCode: campusInfo.code } : {});
    const closingQuery = mergeFilterWithCampus({ ...tenantFilter, dateKey: serviceDate }, closingCampusCond);
    const [isKitchenClosed, isAccountingClosed] = await Promise.all([
        KitchenDayClosing.exists(closingQuery),
        payload.syncAccountingOrder !== false
            ? AccountingPeriod.exists({ ...tenantFilter, month: currentAccountingMonth, status: 'closed' })
            : Promise.resolve(false)
    ]);
    if (isKitchenClosed) {
        throw buildHttpError(
            `Ca bếp ngày ${serviceDate.split('-').reverse().join('/')} đã chốt sổ đối chiếu cuối ngày, không thể nghiệm thu phát sinh thêm nguyên liệu vào ca bếp này.`,
            409,
            'KITCHEN_DAY_CLOSED'
        );
    }
    if (isAccountingClosed) {
        throw buildHttpError(
            `Kỳ kế toán tháng ${currentAccountingMonth} đã khóa sổ, không thể tự động phát sinh chứng từ mua thực phẩm mới. Vui lòng mở khóa kỳ kế toán hoặc bỏ chọn đồng bộ sổ chi.`,
            409,
            'ACCOUNTING_PERIOD_LOCKED'
        );
    }

    // Bước 1: Kiểm duyệt toàn bộ Nhà cung cấp & Nguyên liệu trước khi thực hiện giao dịch kho (Fail-Fast All-or-Nothing)
    const uniqueSupplierIds = [...new Set(rawItems.map((it) => it?.supplierId).filter(Boolean).map(String))];
    const verifiedSuppliersMap = new Map();
    for (const supId of uniqueSupplierIds) {
        const { supplier } = await assertSupplierEligibleForFoodImport(supId, tenantFilter, nowDate);
        verifiedSuppliersMap.set(String(supplier._id), supplier);
    }

    const sanitizedLines = rawItems.map((line, idx) => {
        const qty = Number(line?.quantity);
        const unitCost = Number(line?.costPerUnit ?? line?.unitPrice ?? 0);
        if (!line?.ingredientId || !isValidObjectId(line.ingredientId)) {
            throw buildHttpError(`Dòng nguyên liệu #${idx + 1}: ID nguyên liệu không hợp lệ`, 400);
        }
        if (!Number.isFinite(qty) || qty <= 0) {
            throw buildHttpError(`Dòng nguyên liệu #${idx + 1}: Số lượng nghiệm thu phải lớn hơn 0`, 422);
        }
        if (!Number.isFinite(unitCost) || unitCost < 0) {
            throw buildHttpError(`Dòng nguyên liệu #${idx + 1}: Đơn giá không được âm`, 422);
        }

        const supDoc = line.supplierId ? verifiedSuppliersMap.get(String(line.supplierId)) : null;
        const resolvedSupplierName = supDoc?.name || String(line.supplierName || '').trim();
        if (!resolvedSupplierName) {
            throw buildHttpError(
                `Dòng nguyên liệu #${idx + 1}: Vui lòng chọn Đối tác Nhà cung cấp để đảm bảo truy xuất nguồn gốc Bước 1`,
                422
            );
        }

        const destination = line.destination === 'direct_kitchen_use' ? 'direct_kitchen_use' : 'warehouse_storage';
        const storageMode = line.storageMode === 'frozen' ? 'frozen' : 'standard';
        const rawDirectQty = line.directUseQuantity !== undefined ? Number(line.directUseQuantity) : qty;
        const directUseQty =
            destination === 'direct_kitchen_use' && serviceDate === todayKey
                ? Math.min(qty, Math.max(0, Number.isFinite(rawDirectQty) ? rawDirectQty : qty))
                : 0;

        return {
            ingredientId: line.ingredientId,
            supplierId: supDoc?._id || undefined,
            supplierName: resolvedSupplierName,
            quantity: Math.round(qty * 1000) / 1000,
            unitCost: Math.round(unitCost),
            destination,
            storageMode,
            directUseQty: Math.round(directUseQty * 1000) / 1000,
            mealType: ['breakfast', 'morningSnack', 'lunch', 'afternoonSnack'].includes(line.mealType)
                ? line.mealType
                : 'lunch',
            expiryDate: line.expiryDate || undefined,
            storageLocation: line.storageLocation || undefined
        };
    });

    // Tiền kiểm sự tồn tại, trạng thái hoạt động và hạn sử dụng của toàn bộ dòng nguyên liệu để không bao giờ ghi dở dang giữa chừng
    const uniqueIngredientIds = [...new Set(sanitizedLines.map((l) => String(l.ingredientId)))];
    const serviceDayStart = startOfWorkDate(serviceDate, DEFAULT_SCHOOL_TIMEZONE);
    const expiryWarnings = [];
    const sharedOrTenantIngCheck = tenantId
        ? { $or: [{ tenantId }, { tenantId: null, isSystemStandard: true }] }
        : { tenantId: null };
    const foundIngredients = await IngredientMaster.find({
        _id: { $in: uniqueIngredientIds },
        ...sharedOrTenantIngCheck
    })
        .select('_id name status isSystemStandard category unit storageGroup maxStorageDays')
        .lean();
    const preCheckIngMap = new Map(foundIngredients.map((ing) => [String(ing._id), ing]));

    sanitizedLines.forEach((line, idx) => {
        const ingDoc = preCheckIngMap.get(String(line.ingredientId));
        if (!ingDoc) {
            throw buildHttpError(`Dòng nguyên liệu #${idx + 1}: Không tìm thấy nguyên liệu trong danh mục trường`, 404);
        }
        if (ingDoc.status === 'inactive') {
            throw buildHttpError(
                `Dòng nguyên liệu #${idx + 1}: Nguyên liệu "${ingDoc.name}" đã ngừng sử dụng, không thể nghiệm thu nhập mới`,
                422
            );
        }
        if (line.expiryDate) {
            const parsedExp = new Date(line.expiryDate);
            if (Number.isNaN(parsedExp.getTime())) {
                throw buildHttpError(`Dòng nguyên liệu #${idx + 1}: Hạn sử dụng không hợp lệ`, 400);
            }
            if (parsedExp < todayStart) {
                throw buildHttpError(
                    `Dòng nguyên liệu #${idx + 1}: Nghiêm cấm nhập thực phẩm "${ingDoc.name}" đã quá hạn sử dụng theo Mẫu số 1 QĐ 1246/QĐ-BYT`,
                    422,
                    'EXPIRED_ON_IMPORT'
                );
            }
        }
        // Hạn dùng (khai báo, hoặc hạn mặc định theo nhóm bảo quản khi bỏ trống) phải còn tới NGÀY PHỤC VỤ:
        // không nhận hàng sẽ hết hạn trước bữa ăn mà lô này được mua cho.
        const effectiveExpiry = line.expiryDate
            ? new Date(line.expiryDate)
            : new Date(todayStart.getTime() + resolveIngredientStoragePolicy(ingDoc, line.storageMode).maxStorageDays * DAY_MS);
        const expiryKey = getWorkDate(effectiveExpiry, DEFAULT_SCHOOL_TIMEZONE);
        // Hết hạn ĐÚNG/TRƯỚC 00:00 ngày phục vụ cũng là đã hết hạn khi nấu -> chặn như hạn ngày trước.
        if (expiryKey < serviceDate || effectiveExpiry.getTime() <= serviceDayStart.getTime()) {
            const fmt = (k) => k.split('-').reverse().join('/');
            throw buildHttpError(
                `Dòng nguyên liệu #${idx + 1}: "${ingDoc.name}" có hạn dùng ${fmt(expiryKey)}${line.expiryDate ? '' : ' (hạn mặc định theo nhóm bảo quản)'}, sớm hơn ngày phục vụ ${fmt(serviceDate)}. Không nhận hàng sẽ hết hạn trước bữa ăn; hãy mua gần ngày nấu hơn, chọn Cấp đông hoặc nhập đúng hạn dùng ghi trên bao bì.`,
                422,
                'EXPIRES_BEFORE_SERVICE_DATE'
            );
        }
        if (expiryKey === serviceDate) {
            expiryWarnings.push({
                line: idx + 1,
                ingredientId: String(ingDoc._id),
                ingredientName: ingDoc.name,
                expiryDate: effectiveExpiry,
                code: 'EXPIRES_ON_SERVICE_DATE',
                message: `"${ingDoc.name}" hết hạn ngay trong ngày phục vụ ${serviceDate.split('-').reverse().join('/')}: phải chế biến hết trong ngày, không lưu kho hoặc hoàn kho phần dư.`
            });
        }
    });

    // NOTE: `req.user` có thể là Mongoose Document — spread trực tiếp `{ ...doc }` sẽ làm mất
    // `_id`/`profile` (nằm trong `_doc`), khiến tầng kho trả 401. Chuẩn hóa về object thuần trước.
    const plainActor = typeof actorUser?.toObject === 'function'
        ? actorUser.toObject()
        : (actorUser?._doc ? { ...actorUser._doc } : { ...(actorUser || {}) });
    const userCtx = {
        ...plainActor,
        _id: actorUser?._id || plainActor._id,
        tenantId: tenantId || actorUser?.tenantId || plainActor.tenantId || null
    };
    if (!userCtx._id) {
        throw buildHttpError('Không xác định được người thực hiện giao dịch nghiệm thu kho', 401);
    }
    const actorName = actorUser?.profile?.fullName || plainActor?.profile?.fullName || actorUser?.username || plainActor?.username || 'Bếp trưởng';
    const actorAudit = {
        performedBy: userCtx._id,
        performedByName: actorName
    };

    // Bước 2–4: Thực thi toàn bộ Nhập lô kho, Xuất thẳng FEFO đồ tươi, Tạo PurchaseOrder & Ghi Sổ Kiểm thực Bước 1
    // trong CÙNG MỘT MongoDB Transaction nguyên tử ACID (rollback toàn bộ nếu bất kỳ bước nào gặp lỗi).
    const txResult = await runSafeTransaction(async (session) => {
        const sessionOpt = session ? { session } : undefined;

        // Tái kiểm tra khóa ca bếp phân hiệu & khóa kỳ kế toán bên trong Transaction chống race condition
        const txKitchenClosed = await KitchenDayClosing.exists(closingQuery).session(session);
        if (txKitchenClosed) {
            throw buildHttpError(
                `Ca bếp ngày ${serviceDate.split('-').reverse().join('/')} đã chốt sổ đối chiếu cuối ngày, không thể nghiệm thu phát sinh thêm nguyên liệu vào ca bếp này.`,
                409,
                'KITCHEN_DAY_CLOSED'
            );
        }
        if (payload.syncAccountingOrder !== false) {
            const txAccountingClosed = await AccountingPeriod.exists({
                ...tenantFilter,
                month: currentAccountingMonth,
                status: 'closed'
            }).session(session);
            if (txAccountingClosed) {
                throw buildHttpError(
                    `Kỳ kế toán tháng ${currentAccountingMonth} đã khóa sổ, không thể tự động phát sinh chứng từ mua thực phẩm mới. Vui lòng mở khóa kỳ kế toán hoặc bỏ chọn đồng bộ sổ chi.`,
                    409,
                    'ACCOUNTING_PERIOD_LOCKED'
                );
            }
        }

        const importedResults = [];
        const directExportTransactions = [];
        const orderBucketBySupplier = new Map();
        const parsedServiceMealDate = new Date(serviceDate);

        // Bước 2: Nhập lô kho & tự động xuất thẳng phần Đồ tươi nấu ngay trong ngày vào ca Bếp trên cùng session
        for (const line of sanitizedLines) {
            let resolvedIngredientId = line.ingredientId;
            let ingredient = await IngredientMaster.findOne({ _id: line.ingredientId, ...tenantFilter })
                .session(session)
                .lean();

            if (!ingredient && tenantId) {
                const sysIng = await IngredientMaster.findOne({
                    _id: line.ingredientId,
                    tenantId: null,
                    isSystemStandard: true,
                    status: 'active'
                })
                    .session(session)
                    .lean();
                if (sysIng) {
                    const schoolIng = await IngredientMaster.findOneAndUpdate(
                        { tenantId, code: sysIng.code },
                        {
                            $setOnInsert: {
                                tenantId,
                                isSystemStandard: false,
                                name: sysIng.name,
                                code: sysIng.code,
                                category: sysIng.category,
                                unit: sysIng.unit,
                                caloriesPer100g: sysIng.caloriesPer100g || 0,
                                proteinPer100g: sysIng.proteinPer100g || 0,
                                fatPer100g: sysIng.fatPer100g || 0,
                                carbsPer100g: sysIng.carbsPer100g || 0,
                                standardPrice: sysIng.standardPrice || 0,
                                minStockAlert: sysIng.minStockAlert || 5,
                                allergens: sysIng.allergens || [],
                                description: sysIng.description || '',
                                status: 'active'
                            }
                        },
                        { upsert: true, returnDocument: 'after', ...(sessionOpt || {}) }
                    ).lean();
                    ingredient = schoolIng;
                    resolvedIngredientId = schoolIng._id;
                }
            }

            if (!ingredient) {
                throw buildHttpError('Không tìm thấy nguyên liệu trong danh mục trường', 404);
            }
            if (ingredient.status === 'inactive') {
                throw buildHttpError(`Nguyên liệu "${ingredient.name}" đã ngừng sử dụng, không thể nghiệm thu nhập mới`, 422);
            }

            const inferredMode = line.storageMode
                || (/tủ đông|kho đông|cấp đông|-18/i.test(String(line.storageLocation || '')) ? 'frozen' : '');
            const storagePolicy = resolveIngredientStoragePolicy(ingredient, inferredMode);
            const resolvedStorageLocation = String(line.storageLocation || storagePolicy.defaultLocation || '').trim();
            if (!resolvedStorageLocation) {
                throw buildHttpError('Vui lòng chọn vị trí bảo quản cho lô hàng', 400);
            }

            const defaultExpiry = new Date(todayStart.getTime() + storagePolicy.maxStorageDays * DAY_MS);
            const parsedExpiryDate = line.expiryDate ? new Date(line.expiryDate) : defaultExpiry;
            const hardCapExpiryDate = new Date(
                todayStart.getTime() + (storagePolicy.hardCapDays || storagePolicy.maxStorageDays) * DAY_MS
            );
            const mustDisposeDate = storagePolicy.storageType === 'fresh' && parsedExpiryDate > hardCapExpiryDate
                ? hardCapExpiryDate
                : parsedExpiryDate;
            const lotStatus = calculateLotStatus(line.quantity, mustDisposeDate);
            const resolvedBatchNumber = String(createBatchNumber(resolvedIngredientId)).trim();

            const inventory = await Inventory.findOneAndUpdate(
                { ingredientId: resolvedIngredientId, batchNumber: resolvedBatchNumber, ...tenantFilter },
                {
                    $inc: { quantity: line.quantity },
                    $set: {
                        costPerUnit: line.unitCost,
                        supplierId: line.supplierId,
                        supplierName: line.supplierName,
                        storageLocation: resolvedStorageLocation,
                        storageType: storagePolicy.storageType,
                        storageGroup: storagePolicy.code,
                        maxStorageDays: storagePolicy.maxStorageDays,
                        mustDisposeDate,
                        recommendedTemp: storagePolicy.recommendedTemp,
                        status: lotStatus
                    },
                    $setOnInsert: {
                        ...(tenantId ? { tenantId } : {}),
                        ingredientName: ingredient.name,
                        unit: ingredient.unit,
                        importedAt: nowDate,
                        expiryDate: parsedExpiryDate
                    }
                },
                { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true, ...(sessionOpt || {}) }
            );

            const [importTransaction] = await InventoryTransaction.create([{
                ...(tenantId ? { tenantId } : {}),
                type: 'import',
                ingredientId: resolvedIngredientId,
                ingredientName: ingredient.name,
                batchNumber: resolvedBatchNumber,
                quantity: line.quantity,
                unit: ingredient.unit,
                costPerUnit: line.unitCost,
                totalAmount: line.quantity * line.unitCost,
                supplierId: line.supplierId,
                supplierName: line.supplierName,
                storageLocation: resolvedStorageLocation,
                reason: `Nhập kho (${storagePolicy.storageTypeLabelVi} · Định mức lưu tối đa ${storagePolicy.maxStorageDays} ngày)`,
                ...actorAudit,
                lotAllocations: [{
                    inventoryId: inventory._id,
                    batchNumber: resolvedBatchNumber,
                    quantity: line.quantity,
                    unit: ingredient.unit,
                    costPerUnit: line.unitCost,
                    totalAmount: line.quantity * line.unitCost,
                    expiryDate: inventory.expiryDate,
                    storageLocation: resolvedStorageLocation
                }]
            }], sessionOpt);

            if (line.directUseQty > 0) {
                const candidateLots = await Inventory.find({
                    ingredientId: resolvedIngredientId,
                    ...tenantFilter,
                    quantity: { $gt: 0 },
                    status: { $in: ['available', 'near_expiry'] },
                    expiryDate: { $gte: todayStart },
                    $or: [{ mustDisposeDate: null }, { mustDisposeDate: { $gte: todayStart } }]
                })
                    .sort({ expiryDate: 1, createdAt: 1, _id: 1 })
                    .session(session);

                let remaining = line.directUseQty;
                let exportTotalAmount = 0;
                const lotAllocations = [];

                for (const lot of candidateLots) {
                    if (remaining <= 0) break;
                    const deducted = Math.min(lot.quantity, remaining);
                    lot.quantity = Math.round((lot.quantity - deducted) * 10000) / 10000;
                    lot.status = calculateLotStatus(lot.quantity, lot.mustDisposeDate || lot.expiryDate);
                    await lot.save(sessionOpt);

                    // Cập nhật tham chiếu lô vừa nhập nếu FEFO trừ trúng chính lô đó để warehouseStoredCount phản ánh đúng tồn cuối
                    if (String(lot._id) === String(inventory._id)) {
                        inventory.quantity = lot.quantity;
                        inventory.status = lot.status;
                    }

                    remaining = Math.round((remaining - deducted) * 10000) / 10000;
                    const allocationAmount = deducted * (lot.costPerUnit || 0);
                    exportTotalAmount += allocationAmount;
                    lotAllocations.push({
                        inventoryId: lot._id,
                        batchNumber: lot.batchNumber,
                        quantity: deducted,
                        unit: lot.unit,
                        costPerUnit: lot.costPerUnit || 0,
                        totalAmount: allocationAmount,
                        expiryDate: lot.expiryDate,
                        storageLocation: lot.storageLocation || ''
                    });
                }

                if (remaining > 0) {
                    throw buildHttpError(
                        `Tồn kho không đủ để xuất chế biến! Hiện còn ${line.directUseQty - remaining} ${ingredient.unit}, yêu cầu xuất ${line.directUseQty} ${ingredient.unit}`,
                        409
                    );
                }

                const [expTx] = await InventoryTransaction.create([{
                    ...(tenantId ? { tenantId } : {}),
                    type: 'export',
                    ingredientId: resolvedIngredientId,
                    ingredientName: ingredient.name,
                    quantity: line.directUseQty,
                    unit: ingredient.unit,
                    costPerUnit: exportTotalAmount / line.directUseQty,
                    totalAmount: exportTotalAmount,
                    mealDate: parsedServiceMealDate,
                    mealType: line.mealType,
                    reason: `Nghiệm thu Đồ tươi theo ngày (${line.supplierName}) đưa thẳng vào Bếp chế biến`,
                    lotAllocations,
                    ...actorAudit
                }], sessionOpt);
                directExportTransactions.push(expTx);
            }

            importedResults.push({
                inventory,
                importTransaction,
                destination: line.destination,
                directUseQty: line.directUseQty,
                mealType: line.mealType,
                supplierName: line.supplierName,
                hasValidQuarantineCert: Boolean(line.supplierId)
            });

            const lineTotal = Math.round(line.quantity * line.unitCost);
            if (payload.syncAccountingOrder !== false && lineTotal > 0) {
                const supKey = line.supplierId ? String(line.supplierId) : `NAME:${line.supplierName}`;
                if (!orderBucketBySupplier.has(supKey)) {
                    orderBucketBySupplier.set(supKey, {
                        supplierId: line.supplierId || null,
                        supplierName: line.supplierName,
                        lines: [],
                        totalAmount: 0
                    });
                }
                const bucket = orderBucketBySupplier.get(supKey);
                bucket.lines.push({
                    ingredientName: inventory.ingredientName,
                    quantity: line.quantity,
                    unit: inventory.unit,
                    unitVi: formatNutritionUnitVi(inventory.unit, inventory.ingredientName),
                    unitCost: line.unitCost,
                    lineTotal,
                    destination: line.destination
                });
                bucket.totalAmount += lineTotal;
            }
        }

        // Bước 3: Tự động sinh Đơn mua thực phẩm đã giao (`PurchaseOrder` `status: 'delivered'`) trong cùng Transaction
        const createdPurchaseOrders = [];
        const dateCompact = serviceDate.replaceAll('-', '');

        for (const bucket of orderBucketBySupplier.values()) {
            if (!(bucket.totalAmount > 0)) continue;

            const reqItems = bucket.lines.map((l) => {
                // NOTE: Schema PurchaseOrder yêu cầu quantity >= 1, nên nếu mua lẻ < 1 kg (VD: 0.5 kg)
                // thì chuẩn hóa thành 1 lô định lượng "0.5 kg <Tên NL>" với đúng thành tiền thực tế.
                const normalizedOrderQty = l.quantity >= 1 ? l.quantity : 1;
                const normalizedUnitPrice = l.quantity >= 1 ? l.unitCost : l.lineTotal;
                const displayLabel = l.quantity >= 1
                    ? `${l.ingredientName} (${l.unitVi})`
                    : `${l.quantity} ${l.unitVi} ${l.ingredientName}`;
                return {
                    reqLine: {
                        itemName: displayLabel,
                        quantity: normalizedOrderQty,
                        unit: l.unitVi,
                        estimatedPrice: normalizedUnitPrice,
                        totalEstimated: l.lineTotal,
                        note: l.destination === 'direct_kitchen_use' ? 'Đồ tươi đưa thẳng vào Bếp' : 'Nhập Kho Lạnh / Đồ khô'
                    },
                    poLine: {
                        itemName: displayLabel,
                        quantity: normalizedOrderQty,
                        unitPrice: normalizedUnitPrice,
                        totalPrice: l.lineTotal,
                        note: l.destination === 'direct_kitchen_use' ? 'Đồ tươi nấu trong ngày' : 'Trữ Kho Lạnh / Khô'
                    }
                };
            });

            const [procReq] = await ProcurementRequest.create([{
                ...(tenantId ? { tenantId } : {}),
                campusCode: campusInfo?.code || 'CS-CHINH',
                campus: campusInfo?.name || 'Cơ sở chính',
                requesterId: userCtx._id,
                requesterName: actorName,
                requesterDepartment: 'Bếp ăn Bán trú',
                category: 'food',
                items: reqItems.map((x) => x.reqLine),
                totalEstimatedCost: bucket.totalAmount,
                urgency: 'normal',
                reason: `Nghiệm thu nguyên liệu thực phẩm Bếp ngày ${serviceDate} từ ${bucket.supplierName}`,
                status: 'purchased',
                approverLevel1: userCtx._id,
                approverLevel1Name: actorName,
                approverLevel1At: nowDate
            }], sessionOpt);

            const orderCode = `TP-${dateCompact}-${String(Date.now()).slice(-5)}-${createdPurchaseOrders.length + 1}`;
            const [po] = await PurchaseOrder.create([{
                ...(tenantId ? { tenantId } : {}),
                orderCode,
                requestId: procReq._id,
                supplierId: bucket.supplierId,
                supplierName: bucket.supplierName,
                orderDate: nowDate,
                expectedDelivery: nowDate,
                items: reqItems.map((x) => x.poLine),
                totalAmount: bucket.totalAmount,
                paidAmount: 0,
                status: 'delivered',
                createdBy: userCtx._id,
                note: `Đơn thực phẩm Bếp đã nghiệm thu Bước 1 ngày ${serviceDate}${deliveryNoteCode ? ` (Số HĐ/Phiếu giao: ${deliveryNoteCode})` : ''}`
            }], sessionOpt);
            createdPurchaseOrders.push(po);
        }

        // Bước 4: Tự động ghi nhận vào Sổ Kiểm thực Bước 1 (Mẫu số 1 - QĐ 1246/QĐ-BYT Bộ Y tế) trong cùng Transaction
        const syncedStep1Meals = [];
        if (serviceDate === todayKey && importedResults.length > 0) {
            const rawEntriesByMeal = new Map();
            importedResults.forEach((resItem) => {
                const mKey = resItem.mealType || 'lunch';
                if (!rawEntriesByMeal.has(mKey)) rawEntriesByMeal.set(mKey, []);
                rawEntriesByMeal.get(mKey).push({
                    ingredientName: resItem.inventory.ingredientName,
                    supplierName: resItem.supplierName,
                    quantity: Number(resItem.directUseQty > 0 ? resItem.directUseQty : resItem.inventory.quantity) || 0,
                    unit: resItem.inventory.unit,
                    sensoryCondition: 'Tươi mới, màu sắc & mùi vị tự nhiên đạt chuẩn',
                    packagingAndLabel: deliveryNoteCode
                        ? `Bao bì nguyên vẹn, chứng từ giao nhận: ${deliveryNoteCode}`
                        : 'Bao bì nguyên vẹn, truy xuất lô nhập kho đầy đủ',
                    quarantineCertificate: resItem.hasValidQuarantineCert,
                    decision: 'accept',
                    checkTime: nowDate
                });
            });

            const step1Note = `Nghiệm thu Bước 1 (${importedResults.length} lô nguyên liệu${deliveryNoteCode ? ` · Phiếu giao: ${deliveryNoteCode}` : ''})`;
            for (const [mType, rawList] of rawEntriesByMeal.entries()) {
                const existingInsp = await FoodInspection.findOne({
                    ...tenantFilter,
                    mealDateKey: todayKey,
                    mealType: mType
                }).session(session);
                if (!existingInsp) {
                    await FoodInspection.create([{
                        ...(tenantId ? { tenantId } : {}),
                        mealDateKey: todayKey,
                        mealDate: todayStart,
                        mealType: mType,
                        stage: 'raw_checked',
                        step1Check: {
                            ...step1Checks,
                            note: step1Note,
                            checkTime: nowDate
                        },
                        step1_rawIngredients: rawList,
                        stageHistory: [
                            {
                                stage: 'step1',
                                passed: true,
                                note: step1Note,
                                userId: userCtx._id,
                                at: nowDate
                            }
                        ],
                        inspectorId: userCtx._id,
                        inspectorName: actorName,
                        notes: step1Note
                    }], sessionOpt);
                    syncedStep1Meals.push(mType);
                } else {
                    existingInsp.step1_rawIngredients.push(...rawList);
                    if (!existingInsp.step1Check?.checkTime && existingInsp.stage === 'held') {
                        existingInsp.step1Check = {
                            ...step1Checks,
                            note: step1Note,
                            checkTime: nowDate
                        };
                        existingInsp.stage = 'raw_checked';
                        existingInsp.stageHistory.push({
                            stage: 'step1',
                            passed: true,
                            note: step1Note,
                            userId: userCtx._id,
                            at: nowDate
                        });
                    }
                    await existingInsp.save(sessionOpt);
                    syncedStep1Meals.push(mType);
                }
            }
        }

        return {
            importedResults,
            directExportTransactions,
            createdPurchaseOrders,
            syncedStep1Meals
        };
    }, 'MongoDB phải chạy Replica Set hoặc sharded cluster để nghiệm thu lô nguyên liệu bếp an toàn ACID');

    const {
        importedResults,
        directExportTransactions,
        createdPurchaseOrders,
        syncedStep1Meals
    } = txResult;

    // Bước 5: Gửi thông báo liên thông cho Kế toán sau khi Transaction đã commit thành công
    if (createdPurchaseOrders.length > 0) {
        const accountants = await User.find({
            ...tenantFilter,
            status: 'active',
            role: { $in: ['accountant', 'admin'] }
        }).select('_id').lean();

        const totalPoValue = createdPurchaseOrders.reduce((s, o) => s + (o.totalAmount || 0), 0);
        const orderCodesText = createdPurchaseOrders.map((o) => o.orderCode).join(', ');
        if (accountants.length > 0) {
            await Notification.insertMany(
                accountants
                    .filter((u) => String(u._id) !== String(userCtx._id))
                    .map((u) => ({
                        ...(tenantId ? { tenantId } : {}),
                        recipientId: u._id,
                        createdBy: userCtx._id,
                        title: `Chứng từ nghiệm thu thực phẩm Bếp (${orderCodesText})`,
                        message: `${actorName} vừa nghiệm thu ${importedResults.length} mặt hàng thực phẩm (Tổng: ${totalPoValue.toLocaleString('vi-VN')}đ). Đã đồng bộ sang Sổ chi mua sắm để Kế toán thanh toán NCC.`,
                        type: 'finance',
                        link: '/accounting/expenses'
                    })),
                { ordered: false }
            ).catch(() => { });
        }
    }

    return {
        serviceDate,
        importedCount: importedResults.length,
        directKitchenUsedCount: directExportTransactions.length,
        warehouseStoredCount: importedResults.filter((r) => r.destination === 'warehouse_storage' || r.inventory.quantity > 0).length,
        syncedStep1Meals,
        purchaseOrders: createdPurchaseOrders,
        importedLots: importedResults.map((r) => r.inventory),
        directExports: directExportTransactions,
        expiryWarnings
    };
};

module.exports = {
    SUPPLIER_CATEGORY_LABELS_VI,
    VSATTP_WARNING_DAYS,
    evaluateSupplierFoodSafetyCompliance,
    isSupplierCertRevoked,
    assertSupplierEligibleForFoodImport,
    calculateDailyProcurementPlan,
    receiveDailyProcurementBatch
};

