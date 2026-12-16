const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');
const mongoose = require('mongoose');
const Menu = require('../models/zone5_nutrition/Menu');
const MenuTemplate = require('../models/zone5_nutrition/MenuTemplate');
const MenuIngredient = require('../models/zone5_nutrition/MenuIngredient');
const Dish = require('../models/zone5_nutrition/Dish');
const ProcurementRequest = require('../models/zone6_procurement/ProcurementRequest');
const PurchaseOrder = require('../models/zone6_procurement/PurchaseOrder');
const SupplierDelivery = require('../models/zone3_school/SupplierDelivery');
const IngredientMaster = require('../models/zone5_nutrition/IngredientMaster');
const Inventory = require('../models/zone5_nutrition/Inventory');
const InventoryTransaction = require('../models/zone5_nutrition/InventoryTransaction');
const InventoryReconciliation = require('../models/zone5_nutrition/InventoryReconciliation');
const Supplier = require('../models/zone5_nutrition/Supplier');
const KitchenStaff = require('../models/zone5_nutrition/KitchenStaff');
const KitchenEquipment = require('../models/zone5_nutrition/KitchenEquipment');
const FoodSample = require('../models/zone5_nutrition/FoodSample');
const FoodInspection = require('../models/zone5_nutrition/FoodInspection');
const ClassMealCancellation = require('../models/zone5_nutrition/ClassMealCancellation');
const { expectedDishes } = require('./kitchenSafetyController');
const KitchenRequest = require('../models/zone5_nutrition/KitchenRequest');
const Classroom = require('../models/zone3_school/Classroom');
const { reviewMenuNutrition } = require('../services/menuNutritionReviewService');
const Student = require('../models/zone3_school/Student');
const User = require('../models/zone1_system/User');
const Employee = require('../models/zone2_hr/Employee');
const Notification = require('../models/zone1_system/Notification');
const {
    ALLERGEN_CODES,
    ALLERGEN_LABELS_VI,
    DIETARY_RESTRICTION_LABELS_VI,
    FOOD_TEXTURE_LABELS_VI,
    extractStudentDietaryProfile,
    formatNutritionUnitVi,
    normalizeRealKitchenDataForTenant,
    checkAllergyAndDiseaseConflicts,
    getSchoolAllergiesOverview,
    calculateDailyMealReport,
    calculateDailyServingPlan,
    cloneWeeklyMenu,
    getInventoryAlerts: fetchInventoryAlerts,
    normalizeAllergen
} = require('../services/nutritionService');
const { addWorkDays, getWorkDate, isValidWorkDate, startOfWorkDate } = require('../utils/dateHelpers');
const { isValidObjectId } = require('../utils/idValidation');
const { buildVietnameseSearchRegex } = require('../utils/vietnameseSearch');
const { canAccessClassroom, getTeacherClassroomIds } = require('../services/schoolDataAccessService');
const { getLinkedStudentIds } = require('../services/studentAccessService');
const {
    importInventory,
    exportInventoryFEFO,
    returnUnusedInventory,
    NEAR_EXPIRY_WINDOW_MS
} = require('../services/inventoryTransactionService');
const {
    SUPPLIER_CATEGORY_LABELS_VI,
    evaluateSupplierFoodSafetyCompliance,
    isSupplierCertRevoked
} = require('../services/kitchenSupplyChainService');
const { buildTenantFilter, resolveTenantContext, FAIL_CLOSED_FILTER } = require('../services/tenantFilterService');
const {
    MAIN_CAMPUS_CODE,
    findCampusInTenant,
    recordMatchesCampus,
    getReqCampusContext,
    resolveEffectiveReadCampus,
    buildCampusMongoCondition,
    mergeFilterWithCampus,
    assertCampusWriteAccess,
    getScopedClassroomIds
} = require('../services/campusScopeService');
const {
    NUTRIENT_FIELDS,
    SCHOOL_SELF_DECLARED_SOURCE,
    suggestAllergensFromName,
    parseIngredientNutritionInput
} = require('../services/ingredientNutritionInputService');
const {
    normalizeKitchenStaffCredentials,
    withKitchenStaffCompliance
} = require('../services/kitchenStaffComplianceService');

/**
 * Đổi lỗi kỹ thuật (Mongoose ValidationError/CastError) sang thông báo tiếng Việt;
 * lỗi nghiệp vụ tự tạo (có `statusCode`) giữ nguyên câu chữ. Không bao giờ trả nguyên văn lỗi nội bộ.
 */
const VALIDATION_FIELD_LABELS_VI = {
    type: 'Loại thiết bị',
    condition: 'Tình trạng thiết bị',
    category: 'Nhóm',
    position: 'Vị trí công việc',
    shift: 'Ca làm việc',
    status: 'Trạng thái',
    unit: 'Đơn vị tính',
    name: 'Tên',
    code: 'Mã',
    fullName: 'Họ tên',
    staffCode: 'Mã nhân viên bếp',
    phone: 'Số điện thoại'
};

const toVietnameseValidationMessage = (err, fallback) => {
    if (err?.statusCode && err.message) return err.message;
    if (err?.name === 'ValidationError' && err.errors) {
        const first = Object.values(err.errors)[0];
        const label = VALIDATION_FIELD_LABELS_VI[String(first?.path || '').split('.').pop()] || 'Một trường thông tin';
        if (first?.kind === 'enum') return `${fallback}: ${label} không nằm trong danh sách lựa chọn cho phép.`;
        if (first?.kind === 'required') return `${fallback}: vui lòng nhập ${label.toLocaleLowerCase('vi-VN')}.`;
        if (first?.name === 'CastError' || first?.kind === 'Number' || first?.kind === 'Date') {
            return `${fallback}: dữ liệu nhập sai định dạng (số / ngày).`;
        }
        return `${fallback}: dữ liệu chưa hợp lệ.`;
    }
    if (err?.name === 'CastError') return `${fallback}: dữ liệu nhập sai định dạng.`;
    return fallback;
};
const {
    NUTRITION_LEGAL_DOCUMENTS,
    MEAL_SCHEDULE_MODES,
    REGION_LABELS_VI,
    PRESCHOOL_NUTRITION_STANDARDS,
    computeDishNutritionFromIngredients,
    evaluateMacroBalance,
    ensurePlatformNutritionLibrarySeeded,
    backfillMenuMacrosIfNeeded
} = require('../services/platformNutritionLibraryService');
const {
    AGE_NUTRITION_PROFILES,
    DIETARY_REGIME_PROFILES,
    enrichDishScientificProfile,
    evaluateWeekMenuCompatibility,
    generateSmartWeeklyMenu
} = require('../services/pediatricNutritionScienceService');
const {
    DAY_MS,
    STORAGE_GROUP_REGULATIONS,
    STORAGE_TYPE_SUMMARY,
    DISPOSAL_REASON_OPTIONS,
    DISPOSAL_METHOD_OPTIONS,
    FOOD_SAMPLE_REGULATION_1246,
    resolveIngredientStoragePolicy,
    evaluateLotShelfLifeCompliance
} = require('../services/foodStorageRegulationService');

const resolveReqTenantId = (req) => {
    const ctx = resolveTenantContext(req);
    return ctx.isValid && ctx.isSaaS ? ctx.tenantId : null;
};

/**
 * Xây dựng bộ lọc truy vấn Món ăn kết hợp Kho Chuẩn Hệ thống (`tenantId: null, isSystemTemplate: true`)
 * và Món riêng của từng trường (`tenantId: ctx.tenantId`), đảm bảo fail-closed khi ngữ cảnh không hợp lệ.
 */
const buildSharedOrTenantDishFilter = (req) => {
    const ctx = resolveTenantContext(req);
    if (!ctx.isValid) return { ...FAIL_CLOSED_FILTER };
    if (ctx.isLegacy) return { tenantId: null };
    return { $or: [{ tenantId: ctx.tenantId }, { tenantId: null, isSystemTemplate: true }] };
};

/**
 * Xây dựng bộ lọc truy vấn Nguyên liệu kết hợp Bảng Chuẩn 100g Hệ thống (`tenantId: null, isSystemStandard: true`)
 * và Nguyên liệu riêng của từng trường (`tenantId: ctx.tenantId`).
 */
const buildSharedOrTenantIngredientFilter = (req) => {
    const ctx = resolveTenantContext(req);
    if (!ctx.isValid) return { ...FAIL_CLOSED_FILTER };
    if (ctx.isLegacy) return { tenantId: null };
    return { $or: [{ tenantId: ctx.tenantId }, { tenantId: null, isSystemStandard: true }] };
};

const roundMacro = (val) => Math.round((Number(val) || 0) * 10) / 10;

const MENU_DAY_OFFSETS = {
    monday: 0,
    tuesday: 1,
    wednesday: 2,
    thursday: 3,
    friday: 4,
    saturday: 5
};
const REQUIRED_MENU_WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];

const getIsoWeekNumber = (workDate) => {
    const [year, month, day] = workDate.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    const weekday = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - weekday);
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    return Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
};

const getSchoolYearForDate = (workDate) => {
    const [year, month] = workDate.split('-').map(Number);
    return month >= 8 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
};

const isMonday = (workDate) => new Date(`${workDate}T00:00:00.000Z`).getUTCDay() === 1;

const getDishReference = (dish, existing = {}) => ({
    dishId: dish._id,
    dishName: dish.name,
    calories: Number(dish.calories) || 0,
    protein: roundMacro(dish.protein),
    fat: roundMacro(dish.fat),
    carbs: roundMacro(dish.carbs),
    fiber: roundMacro(dish.fiber),
    calciumMg: roundMacro(dish.calciumMg),
    ironMg: roundMacro(dish.ironMg),
    zincMg: roundMacro(dish.zincMg),
    vitaminAMcg: Math.round(Number(dish.vitaminAMcg) || 0),
    vitaminCMg: roundMacro(dish.vitaminCMg),
    vitaminDMcg: roundMacro(dish.vitaminDMcg),
    sodiumMg: Math.round(Number(dish.sodiumMg) || 0),
    servingSizeGram: Number(dish.servingSizeGram) || 100,
    allergens: Array.isArray(dish.allergens) ? dish.allergens : [],
    isSystemTemplate: Boolean(dish.isSystemTemplate),
    notes: existing.notes || ''
});

const getMealItems = (meal = {}) => (
    Array.isArray(meal.items) && meal.items.length ? meal.items : (meal.dishId ? [meal] : [])
);

const getLunchItems = (lunch = {}, collectionKey, legacyKey) => (
    Array.isArray(lunch[collectionKey]) && lunch[collectionKey].length
        ? lunch[collectionKey]
        : (lunch[legacyKey]?.dishId ? [lunch[legacyKey]] : [])
);

const SUPERVISOR_POSITIONS = new Set(['head_teacher', 'youth_leader', 'general_supervisor']);

/**
 * Xác định tài khoản Giáo viên có giữ chức trách Tổng phụ trách / Quản lý chuyên môn hay không.
 * Nhóm này được quyền xem thực đơn toàn trường, giám sát sổ lưu mẫu 24h và phê duyệt thực đơn tuần cùng Hiệu trưởng.
 */
const isGeneralSupervisorUser = async (user, req = null) => {
    if (!user || user.role !== 'teacher') return false;
    const directPos = String(user.position || user.employeeInfo?.position || '').trim();
    if (SUPERVISOR_POSITIONS.has(directPos)) return true;
    const tenantFilter = req ? buildTenantFilter(req) : (user.tenantId ? { tenantId: user.tenantId } : {});
    const linkedEmp = await Employee.exists({
        userId: user._id,
        status: 'active',
        position: { $in: [...SUPERVISOR_POSITIONS] },
        ...tenantFilter
    });
    return Boolean(linkedEmp);
};

const isSchoolWideNutritionReader = async (user, req = null) => {
    if (['admin', 'principal', 'chef'].includes(user?.role)) return true;
    return isGeneralSupervisorUser(user, req);
};

const assertMenuApprover = async (req) => {
    if (['admin', 'principal'].includes(req.user?.role)) return;
    if (await isGeneralSupervisorUser(req.user, req)) return;
    const err = new Error('Chỉ Ban Giám hiệu hoặc Tổng phụ trách mới có quyền phê duyệt / trả sửa thực đơn');
    err.statusCode = 403;
    throw err;
};

const assertNutritionOversightReader = async (req) => {
    if (['admin', 'principal', 'chef', 'accountant'].includes(req.user?.role)) return;
    if (await isGeneralSupervisorUser(req.user, req)) return;
    const err = new Error('Bạn không có quyền truy cập dữ liệu giám sát bếp ăn toàn trường');
    err.statusCode = 403;
    throw err;
};

const escapeRegex = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getParentClassroomIds = async (user, req = null) => {
    const studentIds = getLinkedStudentIds(user);
    if (!studentIds.length) return [];
    const tenantFilter = req ? buildTenantFilter(req) : (user?.tenantId ? { tenantId: user.tenantId } : {});
    const classroomIds = await Student.distinct('classroomId', {
        ...tenantFilter,
        _id: { $in: studentIds },
        status: 'enrolled',
        classroomId: { $ne: null }
    });
    return classroomIds.map(String);
};

const getReadableClassroomIds = async (user, req = null) => {
    if (user?.role === 'parent') return getParentClassroomIds(user, req);
    const scopedIds = req ? await getScopedClassroomIds(req, buildTenantFilter(req)) : null;
    const scopedStrings = scopedIds !== null ? scopedIds.map(String) : null;
    if (await isSchoolWideNutritionReader(user, req)) {
        return scopedStrings;
    }
    if (user?.role === 'teacher') {
        const teacherIds = await getTeacherClassroomIds(user, req);
        if (scopedStrings === null) return teacherIds;
        const scopedSet = new Set(scopedStrings);
        return teacherIds.filter((id) => scopedSet.has(String(id)));
    }
    return [];
};

const assertValidObjectId = (value, label) => {
    if (!isValidObjectId(value)) {
        const error = new Error(`${label} không hợp lệ`);
        error.statusCode = 400;
        throw error;
    }
};

const assertReadableMenu = async (user, menu, req = null) => {
    const readableClassroomIds = await getReadableClassroomIds(user, req);
    if (readableClassroomIds !== null && !readableClassroomIds.includes(String(menu.classroomId))) {
        const error = new Error('Bạn không có quyền xem thực đơn của lớp này');
        error.statusCode = 403;
        throw error;
    }
    if (user?.role === 'parent' && menu.status !== 'published') {
        const error = new Error('Phụ huynh chỉ có thể xem thực đơn đã công bố');
        error.statusCode = 403;
        throw error;
    }
};

const assertMenuCampusWriteAccess = async (req, menu) => {
    const directCampus = menu?.campusCode || menu?.campus || '';
    if (directCampus) {
        return assertCampusWriteAccess(req, directCampus);
    }
    if (menu?.classroomId) {
        const cls = await Classroom.findOne({ _id: menu.classroomId, ...buildTenantFilter(req) })
            .select('campus campusCode')
            .lean();
        if (cls) {
            return assertCampusWriteAccess(req, cls.campusCode || cls.campus);
        }
    }
    return assertCampusWriteAccess(req, '');
};

const serializeMenuForParent = (menu) => {
    const raw = typeof menu.toObject === 'function' ? menu.toObject() : menu;
    const {
        allergyWarnings,
        medicalNotes,
        allergensExcluded,
        auditTrail,
        approvedBy,
        approvedByName,
        approvalNote,
        createdBy,
        createdByName,
        ...safeMenu
    } = raw;
    return safeMenu;
};

const getActorName = (user) => user?.profile?.fullName || user?.username || 'Người dùng';
const appendMenuAudit = (menu, user, action, fromStatus, toStatus, reason = '') => {
    menu.auditTrail.push({
        action,
        actorId: user._id,
        actorName: getActorName(user),
        fromStatus,
        toStatus,
        reason
    });
};

const validatePublishReadiness = (menu) => {
    const requiredDays = REQUIRED_MENU_WEEKDAYS;
    const isStandardMoet = menu.mealScheduleMode === 'standard_moet';
    const hasCompletePlan = requiredDays.every((dayName) => {
        const day = menu.days.find((entry) => entry.dayOfWeek === dayName);
        const mainItems = getLunchItems(day?.lunch, 'mainDishes', 'mainDish');
        const soupItems = getLunchItems(day?.lunch, 'soupDishes', 'soupDish');
        const mainIsPorridgeOrSoup = mainItems.some((m) =>
            /^(bột|cháo|súp|bún|phở|miến|hủ tiếu|bánh canh)/i.test(String(m?.dishName || '').trim())
        );
        if (isStandardMoet) {
            return mainItems.length > 0
                && (soupItems.length > 0 || mainIsPorridgeOrSoup)
                && getMealItems(day?.afternoonSnack).length > 0;
        }
        return getMealItems(day?.breakfast).length > 0
            && getMealItems(day?.morningSnack).length > 0
            && mainItems.length > 0
            && (soupItems.length > 0 || mainIsPorridgeOrSoup)
            && getMealItems(day?.afternoonSnack).length > 0;
    });
    if (!hasCompletePlan) {
        const error = new Error(
            isStandardMoet
                ? 'Khung chuẩn Bộ GD&ĐT (01/VBHN-BGDĐT) yêu cầu hoàn thiện đủ Bữa trưa và Bữa phụ chiều từ Thứ Hai đến Thứ Sáu trước khi gửi duyệt.'
                : 'Chỉ được gửi duyệt khi đã hoàn thiện đủ bữa phục vụ từ Thứ Hai đến Thứ Sáu.'
        );
        error.statusCode = 422;
        throw error;
    }
    const unresolvedWarnings = (menu.allergyWarnings || []).filter((warning) => !warning.resolved);
    if (unresolvedWarnings.length) {
        const samples = [...new Set(unresolvedWarnings.map((w) =>
            `${w.studentName || 'Trẻ'} - ${w.allergenMatched || w.allergenCode} - món "${w.dishName}"${w.replacementSafetyIssue ? ` (${w.replacementSafetyIssue})` : ''}`
        ))].slice(0, 5);
        const error = new Error(
            `Không thể gửi duyệt thực đơn khi còn ${unresolvedWarnings.length} cảnh báo dị ứng chưa được xử lý: ${samples.join('; ')}. Dị ứng nặng / sốc phản vệ phải chọn món thay thế cụ thể, an toàn với trẻ.`
        );
        error.statusCode = 422;
        throw error;
    }
};

// Chính sách thực đơn chung theo lớp: khi một bé đang theo học có dị ứng đã
// khai báo, món chứa dị nguyên đó không được phục vụ cho cả lớp. Không dùng
// cờ "đã xử lý" để lách chính sách này; suất thay thế là một thực đơn/lớp
// riêng, không phải cùng thực đơn chung.
const assertClassroomMenuIsAllergenSafe = async (classroomId, days, req = null) => {
    const tenantId = req?.tenantId || req?.user?.tenantId || null;
    const conflicts = await checkAllergyAndDiseaseConflicts(classroomId, days, tenantId);
    if (!conflicts.length) return;

    const dishes = [...new Set(conflicts.map((conflict) => conflict.dishName).filter(Boolean))];
    const allergens = [...new Set(conflicts.map((conflict) => conflict.allergenMatched).filter(Boolean))];
    const error = new Error(`Không thể lưu thực đơn chung của lớp vì có học sinh dị ứng ${allergens.join(', ')}. Hãy thay các món: ${dishes.join(', ')}.`);
    error.statusCode = 422;
    error.code = 'CLASSROOM_ALLERGEN_CONFLICT';
    error.conflicts = conflicts;
    throw error;
};

/**
 * Server-side source of truth for a menu: the client only selects dish IDs.
 * Names, calories and service dates are derived here so a stale browser cannot
 * create a menu that no longer matches the dish catalogue.
 */
const prepareMenuDays = async (days, startDate, req = null) => {
    if (!Array.isArray(days) || !days.length) return [];

    const seenDays = new Set();
    const dishIds = new Set();
    const dishNames = new Set();
    const collectDishId = (item) => {
        if (item?.dishId) dishIds.add(String(item.dishId));
        if (item?.dishName) dishNames.add(String(item.dishName).trim());
    };

    days.forEach((day) => {
        if (!Object.hasOwn(MENU_DAY_OFFSETS, day.dayOfWeek) || seenDays.has(day.dayOfWeek)) {
            throw new Error('Ngày phục vụ trong thực đơn không hợp lệ hoặc bị trùng');
        }
        seenDays.add(day.dayOfWeek);
        getMealItems(day.breakfast).forEach(collectDishId);
        getMealItems(day.morningSnack).forEach(collectDishId);
        getMealItems(day.afternoonSnack).forEach(collectDishId);
        getMealItems(day.dinner).forEach(collectDishId);
        [
            ['mainDishes', 'mainDish'],
            ['stirFryDishes', 'stirFryDish'],
            ['soupDishes', 'soupDish'],
            ['desserts', 'dessert']
        ].forEach(([collectionKey, legacyKey]) => getLunchItems(day.lunch, collectionKey, legacyKey).forEach(collectDishId));
    });

    const dishConditions = [];
    if (dishIds.size) dishConditions.push({ _id: { $in: [...dishIds] } });
    if (dishNames.size) dishConditions.push({ name: { $in: [...dishNames] } });
    const scopeFilter = req ? buildSharedOrTenantDishFilter(req) : { tenantId: null };
    const dishQuery = {
        status: 'active',
        $and: [scopeFilter, { $or: dishConditions }]
    };
    const dishes = dishConditions.length
        ? await Dish.find(dishQuery)
            .select('name calories protein fat carbs fiber calciumMg ironMg zincMg vitaminAMcg vitaminCMg vitaminDMcg sodiumMg servingSizeGram allergens isSystemTemplate')
            .lean()
        : [];
    const dishesById = new Map(dishes.map((dish) => [String(dish._id), dish]));
    const dishesByName = new Map();
    dishes.forEach((dish) => {
        const key = dish.name.trim().toLocaleLowerCase('vi-VN');
        if (!dishesByName.has(key) || !dish.isSystemTemplate) {
            dishesByName.set(key, dish);
        }
    });
    const hydrateItems = (items) => items.map((item) => {
        const nameKey = String(item.dishName || '').trim().toLocaleLowerCase('vi-VN');
        const dish = dishesById.get(String(item.dishId)) || dishesByName.get(nameKey);
        if (!dish) {
            throw new Error(`Món “${item.dishName || 'không xác định'}” không còn hoạt động trong danh mục. Hãy chọn món thay thế trước khi lưu.`);
        }
        return getDishReference(dish, item);
    });
    const summarizeMeal = (items, notes = '') => ({
        ...(items[0] || { dishName: '', calories: 0, protein: 0, fat: 0, carbs: 0 }),
        items,
        calories: items.reduce((total, item) => total + (Number(item.calories) || 0), 0),
        protein: roundMacro(items.reduce((total, item) => total + (Number(item.protein) || 0), 0)),
        fat: roundMacro(items.reduce((total, item) => total + (Number(item.fat) || 0), 0)),
        carbs: roundMacro(items.reduce((total, item) => total + (Number(item.carbs) || 0), 0)),
        notes
    });
    const summarizeLunchGroup = (items) => ({
        ...(items[0] || { dishName: '' }),
        items
    });

    return days
        .map((day) => {
            const breakfast = summarizeMeal(hydrateItems(getMealItems(day.breakfast)), day.breakfast?.notes);
            const morningSnack = summarizeMeal(hydrateItems(getMealItems(day.morningSnack)), day.morningSnack?.notes);
            const afternoonSnack = summarizeMeal(hydrateItems(getMealItems(day.afternoonSnack)), day.afternoonSnack?.notes);
            const dinner = summarizeMeal(hydrateItems(getMealItems(day.dinner)), day.dinner?.notes);
            const mainDishes = hydrateItems(getLunchItems(day.lunch, 'mainDishes', 'mainDish'));
            const stirFryDishes = hydrateItems(getLunchItems(day.lunch, 'stirFryDishes', 'stirFryDish'));
            const soupDishes = hydrateItems(getLunchItems(day.lunch, 'soupDishes', 'soupDish'));
            const desserts = hydrateItems(getLunchItems(day.lunch, 'desserts', 'dessert'));
            const allLunchItems = [...mainDishes, ...stirFryDishes, ...soupDishes, ...desserts];
            const lunchCalories = allLunchItems.reduce((total, item) => total + (Number(item.calories) || 0), 0);
            const lunchProtein = roundMacro(allLunchItems.reduce((total, item) => total + (Number(item.protein) || 0), 0));
            const lunchFat = roundMacro(allLunchItems.reduce((total, item) => total + (Number(item.fat) || 0), 0));
            const lunchCarbs = roundMacro(allLunchItems.reduce((total, item) => total + (Number(item.carbs) || 0), 0));

            const allDayItems = [
                ...(breakfast.items || []),
                ...(morningSnack.items || []),
                ...allLunchItems,
                ...(afternoonSnack.items || []),
                ...(dinner.items || [])
            ];

            return {
                dayOfWeek: day.dayOfWeek,
                date: startOfWorkDate(addWorkDays(startDate, MENU_DAY_OFFSETS[day.dayOfWeek])),
                breakfast,
                morningSnack,
                lunch: {
                    mainDish: summarizeLunchGroup(mainDishes),
                    stirFryDish: summarizeLunchGroup(stirFryDishes),
                    soupDish: summarizeLunchGroup(soupDishes),
                    dessert: summarizeLunchGroup(desserts),
                    mainDishes,
                    stirFryDishes,
                    soupDishes,
                    desserts,
                    calories: lunchCalories,
                    protein: lunchProtein,
                    fat: lunchFat,
                    carbs: lunchCarbs,
                    notes: day.lunch?.notes || ''
                },
                afternoonSnack,
                dinner,
                totalCalories: breakfast.calories + morningSnack.calories + lunchCalories + afternoonSnack.calories + dinner.calories,
                totalProtein: roundMacro(breakfast.protein + morningSnack.protein + lunchProtein + afternoonSnack.protein + dinner.protein),
                totalFat: roundMacro(breakfast.fat + morningSnack.fat + lunchFat + afternoonSnack.fat + dinner.fat),
                totalCarbs: roundMacro(breakfast.carbs + morningSnack.carbs + lunchCarbs + afternoonSnack.carbs + dinner.carbs),
                totalFiber: roundMacro(allDayItems.reduce((s, i) => s + (Number(i.fiber) || 0), 0)),
                totalCalciumMg: roundMacro(allDayItems.reduce((s, i) => s + (Number(i.calciumMg) || 0), 0)),
                totalIronMg: roundMacro(allDayItems.reduce((s, i) => s + (Number(i.ironMg) || 0), 0)),
                totalZincMg: roundMacro(allDayItems.reduce((s, i) => s + (Number(i.zincMg) || 0), 0)),
                totalVitaminAMcg: Math.round(allDayItems.reduce((s, i) => s + (Number(i.vitaminAMcg) || 0), 0)),
                totalVitaminCMg: roundMacro(allDayItems.reduce((s, i) => s + (Number(i.vitaminCMg) || 0), 0)),
                totalVitaminDMcg: roundMacro(allDayItems.reduce((s, i) => s + (Number(i.vitaminDMcg) || 0), 0)),
                totalSodiumMg: Math.round(allDayItems.reduce((s, i) => s + (Number(i.sodiumMg) || 0), 0))
            };
        })
        .sort((left, right) => MENU_DAY_OFFSETS[left.dayOfWeek] - MENU_DAY_OFFSETS[right.dayOfWeek]);
};

// ==========================================
// 1. QUẢN LÝ THỰC ĐƠN TUẦN THEO LỚP & DỊ ỨNG
// ==========================================

const getMenus = async (req, res) => {
    try {
        const tenantId = resolveReqTenantId(req);
        await ensurePlatformNutritionLibrarySeeded();
        await normalizeRealKitchenDataForTenant(tenantId);
        await backfillMenuMacrosIfNeeded(tenantId);
        const { classroomId, weekNumber, schoolYear, status, startDate } = req.query;
        if (
            (schoolYear !== undefined && typeof schoolYear !== 'string') ||
            (status !== undefined && typeof status !== 'string') ||
            (weekNumber !== undefined && typeof weekNumber !== 'string')
        ) {
            return res.status(400).json({ message: 'Tham số truy vấn thực đơn không hợp lệ' });
        }
        const query = { ...buildTenantFilter(req) };
        if (classroomId) assertValidObjectId(classroomId, 'ID lớp học');
        const readableClassroomIds = await getReadableClassroomIds(req.user, req);
        if (classroomId && readableClassroomIds && !readableClassroomIds.includes(String(classroomId))) {
            return res.status(403).json({ message: 'Bạn không có quyền xem thực đơn của lớp này' });
        }
        if (classroomId) query.classroomId = classroomId;
        else if (readableClassroomIds) query.classroomId = { $in: readableClassroomIds };
        if (weekNumber) {
            const parsedWeek = Number(weekNumber);
            if (!Number.isInteger(parsedWeek) || parsedWeek < 1 || parsedWeek > 54) {
                return res.status(400).json({ message: 'Tuần thực đơn không hợp lệ' });
            }
            query.weekNumber = parsedWeek;
        }
        if (schoolYear) query.schoolYear = schoolYear.trim();
        if (status && req.user.role !== 'parent') query.status = status.trim();
        if (req.user.role === 'parent') query.status = 'published';
        if (startDate && isValidWorkDate(startDate)) {
            query.startDate = {
                $gte: startOfWorkDate(startDate),
                $lt: startOfWorkDate(addWorkDays(startDate, 1))
            };
        }

        const menus = await Menu.find(query).sort({ weekNumber: -1, classroomId: 1 }).lean();

        // Đính kèm lịch báo cắt suất liên hoan/ngoại khóa đã hiệu lực trong phạm vi tuần thực đơn (1 truy vấn gộp, không N+1)
        let cancellationsByClass = new Map();
        if (menus.length > 0) {
            const classIds = [...new Set(menus.map((m) => String(m.classroomId)).filter(Boolean))];
            const dateKeys = menus.flatMap((m) => [
                m.startDate ? getWorkDate(m.startDate) : null,
                m.endDate ? getWorkDate(m.endDate) : null
            ]).filter(Boolean).sort();
            const minDateKey = dateKeys[0];
            const maxDateKey = dateKeys[dateKeys.length - 1];
            const parentStudentSet = req.user.role === 'parent'
                ? new Set(getLinkedStudentIds(req.user).map(String))
                : null;

            if (classIds.length && minDateKey && maxDateKey) {
                const cancelDocs = await ClassMealCancellation.find({
                    ...buildTenantFilter(req),
                    classroomId: { $in: classIds },
                    status: 'approved',
                    targetDateKey: { $gte: minDateKey, $lte: maxDateKey }
                })
                    .select('classroomId targetDateKey cancelledMeals scope studentIds title eventType billingPolicy')
                    .lean();

                cancelDocs.forEach((doc) => {
                    if (
                        parentStudentSet &&
                        doc.scope === 'selected_students' &&
                        !(doc.studentIds || []).some((sid) => parentStudentSet.has(String(sid)))
                    ) {
                        return;
                    }
                    const cid = String(doc.classroomId);
                    if (!cancellationsByClass.has(cid)) cancellationsByClass.set(cid, []);
                    cancellationsByClass.get(cid).push({
                        _id: doc._id,
                        targetDateKey: doc.targetDateKey,
                        cancelledMeals: doc.cancelledMeals,
                        scope: doc.scope,
                        title: doc.title,
                        eventType: doc.eventType,
                        billingPolicy: doc.billingPolicy
                    });
                });
            }
        }

        const hydratedMenus = menus.map((m) => {
            const startKey = m.startDate ? getWorkDate(m.startDate) : '';
            const endKey = m.endDate ? getWorkDate(m.endDate) : '';
            const activeMealCancellations = (cancellationsByClass.get(String(m.classroomId)) || []).filter(
                (c) => (!startKey || c.targetDateKey >= startKey) && (!endKey || c.targetDateKey <= endKey)
            );
            return { ...m, activeMealCancellations };
        });

        const data = req.user.role === 'parent' ? hydratedMenus.map(serializeMenuForParent) : hydratedMenus;
        res.json({ success: true, count: data.length, data });
    } catch (err) {
        logUnexpectedControllerError('Lỗi getMenus:', err);
        res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Không thể tải danh sách thực đơn' });
    }
};

const getMenuById = async (req, res) => {
    try {
        assertValidObjectId(req.params.id, 'ID thực đơn');
        const tenantFilter = buildTenantFilter(req);
        const menu = await Menu.findOne({ _id: req.params.id, ...tenantFilter }).lean();
        if (!menu) return res.status(404).json({ message: 'Không tìm thấy thực đơn' });
        await assertReadableMenu(req.user, menu, req);

        const startKey = menu.startDate ? getWorkDate(menu.startDate) : '';
        const endKey = menu.endDate ? getWorkDate(menu.endDate) : '';
        let activeMealCancellations = [];
        if (menu.classroomId && startKey && endKey) {
            const parentStudentSet = req.user.role === 'parent'
                ? new Set(getLinkedStudentIds(req.user).map(String))
                : null;
            const cancelDocs = await ClassMealCancellation.find({
                ...tenantFilter,
                classroomId: menu.classroomId,
                status: 'approved',
                targetDateKey: { $gte: startKey, $lte: endKey }
            })
                .select('targetDateKey cancelledMeals scope studentIds title eventType billingPolicy')
                .lean();
            activeMealCancellations = cancelDocs
                .filter((doc) =>
                    !parentStudentSet ||
                    doc.scope === 'entire_class' ||
                    (doc.studentIds || []).some((sid) => parentStudentSet.has(String(sid)))
                )
                .map(({ studentIds: _sids, ...safeDoc }) => safeDoc);
        }

        const hydrated = { ...menu, activeMealCancellations };
        res.json({ success: true, data: req.user.role === 'parent' ? serializeMenuForParent(hydrated) : hydrated });
    } catch (err) {
        res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Lỗi server khi lấy chi tiết thực đơn' });
    }
};

// Chỉ trả về các thông tin cần thiết cho bếp để chuẩn bị suất thay thế.
// Không dùng endpoint danh sách học sinh chung để tránh lộ thêm hồ sơ cá nhân.
// Tài khoản bếp chỉ cần biết trẻ có lưu ý y tế và chế độ ăn phải theo, không cần tên bệnh
// (tối thiểu hóa dữ liệu sức khỏe nhạy cảm). Hạn chế chế độ ăn và dị ứng vẫn giữ nguyên.
const KITCHEN_MEDICAL_NOTE_MASK = 'Có lưu ý y tế — liên hệ nhân viên y tế trường';
const maskMedicalNoteForKitchen = (req, entry) => {
    if (!entry || req.user?.role !== 'chef' || !entry.medicalNote) return entry;
    entry.medicalNote = KITCHEN_MEDICAL_NOTE_MASK;
    entry.medicalNoteMasked = true;
    return entry;
};

const getClassroomDietaryAlerts = async (req, res) => {
    try {
        assertValidObjectId(req.params.id, 'ID lớp học');
        if (
            req.user.role === 'teacher'
            && !(await isGeneralSupervisorUser(req.user, req))
            && !(await canAccessClassroom(req.user, req.params.id, req))
        ) {
            return res.status(403).json({ message: 'Bạn không có quyền xem cảnh báo dinh dưỡng của lớp này' });
        }
        const classroom = await Classroom.findOne({ _id: req.params.id, ...buildTenantFilter(req) })
            .select('name campus campusCode')
            .lean();
        if (!classroom) return res.status(404).json({ message: 'Không tìm thấy lớp học' });
        if (req.user.role !== 'parent') {
            const targetCampus = resolveEffectiveReadCampus(req);
            if (targetCampus && !recordMatchesCampus(targetCampus, classroom.campus, classroom.campusCode)) {
                return res.status(403).json({ message: 'Lớp học không thuộc phạm vi phân hiệu của bạn' });
            }
        }

        const students = await Student.find({
            classroomId: classroom._id,
            ...buildTenantFilter(req),
            status: 'enrolled',
            $or: [
                { 'allergies.0': { $exists: true } },
                { 'dietaryRestrictions.0': { $exists: true } },
                { dietaryNote: { $exists: true, $ne: '' } },
                { foodTexture: { $in: ['soft_rice', 'porridge_pureed'] } },
                { mealProvisionMode: 'bring_own_meal' },
                { 'disease.name': { $exists: true, $ne: '' } }
            ]
        }).select('fullName allergies dietaryRestrictions dietaryNote foodTexture mealProvisionMode disease').lean();

        const alerts = students.map((student) => {
            const profile = extractStudentDietaryProfile(student);
            return {
                studentId: student._id,
                studentName: student.fullName,
                mealProvisionMode: student.mealProvisionMode || 'school_kitchen',
                allergies: profile.trueAllergies.map((al) => ({
                    allergen: al.allergenCode !== 'other' ? al.allergenCode : al.allergen,
                    allergenLabel: al.allergenLabel,
                    severity: al.severity || 'moderate',
                    note: al.note || ''
                })),
                dietaryRestrictions: profile.dietaryRestrictions.map((code) => ({
                    code,
                    label: DIETARY_RESTRICTION_LABELS_VI[code] || code
                })),
                foodTexture: profile.foodTexture,
                foodTextureLabel: FOOD_TEXTURE_LABELS_VI[profile.foodTexture] || 'Cơm thường',
                dietaryNote: profile.dietaryNote,
                medicalReviewRequired: Boolean(
                    profile.medicalCondition ||
                    profile.trueAllergies.some((a) => ['severe', 'anaphylaxis'].includes(a.severity))
                ),
                medicalNote: profile.medicalCondition || '',
                dietarySummary: [
                    ...profile.dietaryRestrictions.map((c) => DIETARY_RESTRICTION_LABELS_VI[c] || c),
                    profile.foodTexture !== 'regular' ? FOOD_TEXTURE_LABELS_VI[profile.foodTexture] : '',
                    profile.dietaryNote
                ]
                    .filter(Boolean)
                    .join(' · ')
            };
        });
        const blockedAllergens = [...new Set(
            alerts.flatMap((al) => (al.allergies || [])
                .map((allergy) => normalizeAllergen(allergy.allergen))
                .filter((allergen) => ALLERGEN_CODES.includes(allergen)))
        )];

        alerts.forEach((entry) => maskMedicalNoteForKitchen(req, entry));
        res.json({ success: true, classroomName: classroom.name, count: alerts.length, blockedAllergens, data: alerts });
    } catch (err) {
        res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Không thể tải cảnh báo dinh dưỡng của lớp' });
    }
};

const createMenu = async (req, res) => {
    try {
        const { classroomId, startDate, dietaryType, medicalNotes, allergensExcluded, days } = req.body;
        if (!classroomId || !startDate) {
            return res.status(400).json({ message: 'Vui lòng chọn lớp học và ngày Thứ Hai bắt đầu tuần thực đơn' });
        }
        if (!isValidWorkDate(startDate) || !isMonday(startDate)) {
            return res.status(400).json({ message: 'Ngày hiệu lực phải là Thứ Hai theo lịch của trường' });
        }

        assertValidObjectId(classroomId, 'ID lớp học');
        const classroom = await Classroom.findOne({ _id: classroomId, ...buildTenantFilter(req) });
        if (!classroom) return res.status(404).json({ message: 'Không tìm thấy lớp học' });
        const classCampus = assertCampusWriteAccess(req, classroom.campusCode || classroom.campus);

        const schoolYear = getSchoolYearForDate(startDate);
        const weekNumber = getIsoWeekNumber(startDate);
        const preparedDays = await prepareMenuDays(days, startDate, req);

        const existing = await Menu.findOne({ classroomId, schoolYear, weekNumber, status: { $ne: 'archived' }, ...buildTenantFilter(req) });
        if (existing) {
            return res.status(409).json({ message: `Lớp ${classroom.name} đã có thực đơn đang hoạt động cho tuần ${weekNumber}` });
        }

        const rawSubstitutions = Array.isArray(req.body?.allergySubstitutions) ? req.body.allergySubstitutions : null;
        const allowSeparateAllergyTray = Boolean(req.body?.allowSeparateAllergyTray) || Boolean(rawSubstitutions);
        const cleanSubstitutions = rawSubstitutions
            ? rawSubstitutions
                .map((sub) => ({
                    allergen: normalizeAllergen(sub?.allergen || sub?.allergenCode || ''),
                    dishId: isValidObjectId(sub?.dishId) ? sub.dishId : null,
                    replacementDishId: isValidObjectId(sub?.replacementDishId) ? sub.replacementDishId : null,
                    replacementDishName: String(sub?.replacementDishName || '').trim(),
                    note: String(sub?.note || '').trim()
                }))
                .filter((sub) => sub.allergen || sub.dishId)
            : [];

        let resolvedAllergyWarnings = [];
        if (allowSeparateAllergyTray) {
            const rawConflicts = await checkAllergyAndDiseaseConflicts(
                classroomId,
                preparedDays,
                req.tenantId || req.user?.tenantId,
                cleanSubstitutions
            );
            resolvedAllergyWarnings = rawConflicts.map((w) => ({
                ...w,
                ...resolveSharedMenuWarningFields(w)
            }));
        } else {
            await assertClassroomMenuIsAllergenSafe(classroomId, preparedDays, req);
        }
        const targetAgeGroup = resolveClassroomNutritionAgeKey(classroom);
        const compatibilityReport = await assertMenuFoodCompatibility(preparedDays, targetAgeGroup, req);

        const menu = await Menu.create({
            tenantId: req.tenantId || req.user?.tenantId,
            campusCode: classCampus.code,
            campus: classCampus.name,
            classroomId,
            className: classroom.name,
            schoolYear,
            weekNumber,
            startDate: startOfWorkDate(startDate),
            endDate: startOfWorkDate(addWorkDays(startDate, 4)),
            dietaryType: dietaryType || 'standard',
            mealScheduleMode: ['standard_moet', 'full_boarding_breakfast'].includes(req.body?.mealScheduleMode)
                ? req.body.mealScheduleMode
                : 'full_boarding_breakfast',
            sourceTemplateId: isValidObjectId(req.body?.sourceTemplateId) ? req.body.sourceTemplateId : null,
            sourceTemplateName: String(req.body?.sourceTemplateName || '').trim(),
            medicalNotes: medicalNotes || '',
            allergensExcluded: [...new Set((allergensExcluded || []).map(normalizeAllergen).filter((allergen) => ALLERGEN_CODES.includes(allergen)))],
            days: preparedDays,
            allergySubstitutions: cleanSubstitutions,
            allergyWarnings: resolvedAllergyWarnings,
            status: 'draft',
            createdBy: req.user._id,
            createdByName: req.user.profile?.fullName || req.user.username,
            auditTrail: [{
                action: 'created',
                actorId: req.user._id,
                actorName: getActorName(req.user),
                toStatus: 'draft'
            }]
        });

        res.status(201).json({
            success: true,
            message: 'Đã tạo thực đơn tuần thành công',
            allergyWarningsFound: resolvedAllergyWarnings.length,
            compatibilityWarnings: compatibilityReport.cautions,
            data: menu
        });
    } catch (err) {
        if (!err.statusCode || err.statusCode >= 500) logUnexpectedControllerError('Lỗi createMenu:', err);
        res.status(err.statusCode || 500).json({
            message: err.message || 'Không thể tạo thực đơn',
            code: err.code,
            conflicts: err.conflicts
        });
    }
};

const updateMenu = async (req, res) => {
    try {
        const { days, dietaryType, medicalNotes, allergensExcluded, status } = req.body;
        assertValidObjectId(req.params.id, 'ID thực đơn');
        const menu = await Menu.findOne({ _id: req.params.id, ...buildTenantFilter(req) });
        if (!menu) return res.status(404).json({ message: 'Không tìm thấy thực đơn' });
        await assertMenuCampusWriteAccess(req, menu);
        if (menu.status === 'published') {
            return res.status(409).json({ message: 'Thực đơn đã công bố là bản ghi bất biến. Hãy tạo thực đơn mới hoặc lưu trữ thực đơn này.' });
        }
        if (menu.status !== 'draft') {
            return res.status(409).json({ message: 'Chỉ được chỉnh sửa thực đơn ở trạng thái bản nháp' });
        }
        if (status !== undefined) {
            return res.status(400).json({ message: 'Không được đổi trạng thái bằng API cập nhật. Hãy dùng quy trình gửi duyệt hoặc duyệt thực đơn.' });
        }

        const isSharedMenuMode = Boolean(
            menu.sharedGroupKey
            || (menu.menuScope && menu.menuScope !== 'single_class')
            || Array.isArray(req.body?.allergySubstitutions)
            || (Array.isArray(menu.allergySubstitutions) && menu.allergySubstitutions.length > 0)
        );
        const shouldDetachSingleClass = Boolean(
            req.body?.detachFromSharedGroup === true
            || (menu.sharedGroupKey && req.body?.syncSharedGroup === false)
        );

        if (Array.isArray(req.body?.allergySubstitutions)) {
            menu.allergySubstitutions = req.body.allergySubstitutions.map((sub) => ({
                allergen: normalizeAllergen(sub.allergen || ''),
                dishId: isValidObjectId(sub.dishId) ? sub.dishId : null,
                dishName: String(sub.dishName || '').trim(),
                replacementDishId: isValidObjectId(sub.replacementDishId) ? sub.replacementDishId : null,
                replacementDishName: String(sub.replacementDishName || '').trim(),
                note: String(sub.note || '').trim()
            }));
        }

        if (days) {
            const startDate = getWorkDate(menu.startDate);
            const preparedDays = await prepareMenuDays(days, startDate, req);
            const tenantId = resolveReqTenantId(req);
            const classroomForAge = await Classroom.findOne({ _id: menu.classroomId, ...buildTenantFilter(req) })
                .select('name ageGroup')
                .lean();
            await assertMenuFoodCompatibility(preparedDays, resolveClassroomNutritionAgeKey(classroomForAge || {}), req);

            if (isSharedMenuMode) {
                const rawConflicts = await checkAllergyAndDiseaseConflicts(
                    menu.classroomId,
                    preparedDays,
                    tenantId,
                    menu.allergySubstitutions || []
                );
                menu.days = preparedDays;
                menu.allergyWarnings = rawConflicts.map((w) => ({
                    ...w,
                    ...resolveSharedMenuWarningFields(w)
                }));
                if (rawConflicts.length > 0 && menu.dietaryType === 'standard') {
                    menu.dietaryType = 'allergy_adjusted';
                }

                // Nếu sửa riêng 1 lớp (tách khỏi Thực đơn Chung toàn trường), gỡ sharedGroupKey của lớp đó để các lớp còn lại giữ nguyên bản chung
                if (shouldDetachSingleClass) {
                    menu.sharedGroupKey = null;
                    menu.menuScope = 'single_class';
                    menu.scopeLabel = `Thực đơn riêng Lớp ${menu.className || ''}`.trim();
                } else if (menu.sharedGroupKey && req.body?.syncSharedGroup !== false) {
                    const scopedSibClassIds = getReqCampusContext(req).isBranchLocked
                        ? await getScopedClassroomIds(req, buildTenantFilter(req))
                        : null;
                    const siblingMenus = await Menu.find({
                        ...buildTenantFilter(req),
                        sharedGroupKey: menu.sharedGroupKey,
                        status: 'draft',
                        _id: { $ne: menu._id },
                        ...(scopedSibClassIds !== null ? { classroomId: { $in: scopedSibClassIds } } : {})
                    }).select('_id classroomId dietaryType').lean();

                    if (siblingMenus.length > 0) {
                        const allSibConflicts = await checkAllergyAndDiseaseConflicts(
                            siblingMenus.map((s) => s.classroomId),
                            preparedDays,
                            tenantId,
                            menu.allergySubstitutions || []
                        );
                        const conflictsByClass = new Map();
                        for (const w of allSibConflicts) {
                            const cid = String(w.classroomId);
                            if (!conflictsByClass.has(cid)) conflictsByClass.set(cid, []);
                            conflictsByClass.get(cid).push({
                                ...w,
                                ...resolveSharedMenuWarningFields(w)
                            });
                        }

                        const actorName = getActorName(req.user);
                        const bulkOps = siblingMenus.map((sib) => {
                            const sibWarnings = conflictsByClass.get(String(sib.classroomId)) || [];
                            const sibDietary = sibWarnings.length > 0 ? 'allergy_adjusted' : (dietaryType || sib.dietaryType);
                            return {
                                updateOne: {
                                    filter: { _id: sib._id, ...buildTenantFilter(req), status: 'draft' },
                                    update: {
                                        $set: {
                                            days: preparedDays,
                                            allergySubstitutions: menu.allergySubstitutions,
                                            allergyWarnings: sibWarnings,
                                            dietaryType: sibDietary
                                        },
                                        $push: {
                                            auditTrail: {
                                                action: 'updated',
                                                actorId: req.user._id,
                                                actorName,
                                                fromStatus: 'draft',
                                                toStatus: 'draft',
                                                reason: 'Đồng bộ từ Thực đơn Chung'
                                            }
                                        }
                                    }
                                }
                            };
                        });
                        await Menu.bulkWrite(bulkOps, { ordered: false });
                    }
                }
            } else {
                await assertClassroomMenuIsAllergenSafe(menu.classroomId, preparedDays, req);
                menu.days = preparedDays;
                menu.allergyWarnings = [];
            }
        }
        if (dietaryType) menu.dietaryType = dietaryType;
        if (medicalNotes !== undefined) menu.medicalNotes = medicalNotes;
        if (allergensExcluded) {
            menu.allergensExcluded = [...new Set(allergensExcluded.map(normalizeAllergen).filter((allergen) => ALLERGEN_CODES.includes(allergen)))];
        }
        appendMenuAudit(menu, req.user, 'updated', 'draft', 'draft');

        await menu.save();

        res.json({
            success: true,
            message: 'Đã cập nhật thực đơn thành công',
            allergyWarningsFound: menu.allergyWarnings.length,
            data: menu
        });
    } catch (err) {
        if (!err.statusCode || err.statusCode >= 500) {
            logUnexpectedControllerError('Lỗi updateMenu:', err);
        }
        if (err.statusCode && err.statusCode < 500) {
            return res.status(err.statusCode).json({
                message: err.message,
                code: err.code,
                conflicts: err.conflicts
            });
        }
        const expectedDataError = err.name === 'ValidationError'
            || /món.*không còn hoạt động|ngày phục vụ|thực đơn phải chọn/i.test(err.message || '');
        res.status(expectedDataError ? 422 : 500).json({
            message: expectedDataError ? err.message : 'Không thể cập nhật thực đơn',
            code: err.code,
            conflicts: err.conflicts
        });
    }
};

const getMenuForWorkflow = async (id, req = null) => {
    assertValidObjectId(id, 'ID thực đơn');
    const filter = { _id: id, ...(req ? buildTenantFilter(req) : {}) };
    const menu = await Menu.findOne(filter);
    if (!menu) {
        const error = new Error('Không tìm thấy thực đơn');
        error.statusCode = 404;
        throw error;
    }
    if (req) {
        await assertMenuCampusWriteAccess(req, menu);
    }
    return menu;
};

/**
 * Gửi thông báo tự động theo quy trình Thực đơn tuần:
 * - submitted: Trưởng bếp/Phó bếp trình -> thông báo cho Hiệu trưởng & Tổng phụ trách.
 * - approved: Hiệu trưởng/Tổng phụ trách duyệt -> gửi xuống Bếp, Giáo viên phụ trách lớp & Phụ huynh lớp đó.
 * - returned: Trả sửa -> thông báo lại cho Bếp kèm lý do.
 */
const dispatchMenuNotifications = async (menu, actor, eventType, req, extraReason = '') => {
    try {
        const tenantFilter = buildTenantFilter(req);
        const tenantId = req.tenantId || actor?.tenantId || menu.tenantId || undefined;
        const actorName = getActorName(actor);
        const docs = [];
        const addNotif = (recipientId, title, message, link = '/nutrition?tab=menus') => {
            if (!recipientId || String(recipientId) === String(actor?._id)) return;
            docs.push({
                ...(tenantId ? { tenantId } : {}),
                recipientId,
                title,
                message,
                type: 'nutrition',
                link,
                createdBy: actor?._id,
                metadata: { menuId: menu._id, classroomId: menu.classroomId, weekNumber: menu.weekNumber, eventType }
            });
        };

        if (eventType === 'submitted') {
            const [principals, supervisorEmployees, supervisorUsers] = await Promise.all([
                User.find({ ...tenantFilter, status: 'active', role: 'principal' }).select('_id').lean(),
                Employee.find({
                    ...tenantFilter,
                    status: 'active',
                    position: { $in: [...SUPERVISOR_POSITIONS] },
                    userId: { $ne: null }
                }).select('userId').lean(),
                User.find({
                    ...tenantFilter,
                    status: 'active',
                    role: 'teacher',
                    'employeeInfo.position': { $in: [...SUPERVISOR_POSITIONS] }
                }).select('_id').lean()
            ]);
            const approverIds = new Set([
                ...principals.map((u) => String(u._id)),
                ...supervisorEmployees.map((e) => String(e.userId)),
                ...supervisorUsers.map((u) => String(u._id))
            ]);
            approverIds.forEach((uid) => {
                addNotif(
                    uid,
                    `Thực đơn chờ duyệt: ${menu.className} (Tuần ${menu.weekNumber})`,
                    `${actorName} đã lập và trình duyệt thực đơn bán trú Tuần ${menu.weekNumber} của lớp ${menu.className}.`
                );
            });
        } else if (eventType === 'approved') {
            const [chefs, classroom, enrolledStudents] = await Promise.all([
                User.find({ ...tenantFilter, status: 'active', role: 'chef' }).select('_id').lean(),
                Classroom.findOne({ _id: menu.classroomId, ...tenantFilter }).select('homeroomTeacherId teachers').lean(),
                Student.find({ ...tenantFilter, classroomId: menu.classroomId, status: 'enrolled' }).select('_id').lean()
            ]);

            const hasAllergyTrays = Array.isArray(menu.allergyWarnings) && menu.allergyWarnings.length > 0;
            const allergyDigest = hasAllergyTrays
                ? [...new Set(menu.allergyWarnings.map((w) => `${w.studentName} (dị ứng ${ALLERGEN_LABELS_VI[w.allergenCode] || w.allergenMatched} → ${w.replacementDishName || 'Khay riêng'})`))]
                    .slice(0, 4)
                    .join('; ')
                : '';

            chefs.forEach((chef) => {
                addNotif(
                    chef._id,
                    hasAllergyTrays
                        ? `Thực đơn đã duyệt & Lưu ý khay dị ứng: ${menu.className} (Tuần ${menu.weekNumber})`
                        : `Thực đơn đã duyệt: ${menu.className} (Tuần ${menu.weekNumber})`,
                    hasAllergyTrays
                        ? `${actorName} đã duyệt thực đơn Tuần ${menu.weekNumber} lớp ${menu.className}. Bếp lưu ý chuẩn bị KHAY ĂN RIÊNG cho: ${allergyDigest}.`
                        : `${actorName} đã phê duyệt & công bố thực đơn Tuần ${menu.weekNumber} của lớp ${menu.className}. Bếp có thể chuẩn bị thực phẩm theo lịch.`
                );
            });

            const rawTeacherCandidateIds = new Set();
            if (classroom?.homeroomTeacherId) rawTeacherCandidateIds.add(String(classroom.homeroomTeacherId));
            (classroom?.teachers || []).forEach((t) => {
                if (t?.teacherId) rawTeacherCandidateIds.add(String(t.teacherId));
            });

            // Chỉ gửi Notification cho các ID thực sự là tài khoản User đang hoạt động (tránh bản ghi mồ côi khi GV chưa cấp TK Web)
            const validTeacherUsers = rawTeacherCandidateIds.size > 0
                ? await User.find({
                    _id: { $in: [...rawTeacherCandidateIds] },
                    status: 'active',
                    ...tenantFilter
                }).select('_id').lean()
                : [];
            validTeacherUsers.forEach((u) => {
                addNotif(
                    u._id,
                    hasAllergyTrays
                        ? `CẢNH BÁO DỊ ỨNG & Thực đơn lớp ${menu.className} (Tuần ${menu.weekNumber})`
                        : `Thực đơn mới lớp ${menu.className} (Tuần ${menu.weekNumber})`,
                    hasAllergyTrays
                        ? `Thực đơn Tuần ${menu.weekNumber} đã công bố. LƯU Ý KHI CHIA SUẤT ĂN LỚP ${menu.className}: ${allergyDigest}.`
                        : `Thực đơn bán trú Tuần ${menu.weekNumber} của lớp ${menu.className} đã được ${actorName} phê duyệt và công bố.`
                );
            });

            if (enrolledStudents.length > 0) {
                const studentIds = enrolledStudents.map((s) => s._id);
                const parentUsers = await User.find({
                    ...tenantFilter,
                    status: 'active',
                    role: 'parent',
                    'parentInfo.studentIds': { $in: studentIds }
                }).select('_id').lean();
                parentUsers.forEach((parent) => {
                    addNotif(
                        parent._id,
                        `Thực đơn tuần mới của bé (${menu.className})`,
                        `Nhà trường đã công bố thực đơn bán trú Tuần ${menu.weekNumber} cho lớp ${menu.className}.`,
                        '/parent-portal'
                    );
                });
            }
        } else if (eventType === 'returned') {
            const chefs = await User.find({ ...tenantFilter, status: 'active', role: 'chef' }).select('_id').lean();
            chefs.forEach((chef) => {
                addNotif(
                    chef._id,
                    `Cần chỉnh sửa thực đơn: ${menu.className} (Tuần ${menu.weekNumber})`,
                    `${actorName} gửi trả thực đơn Tuần ${menu.weekNumber} của lớp ${menu.className} để điều chỉnh: ${extraReason}`
                );
            });
        }

        if (docs.length > 0) {
            const uniqueByRecipient = new Map();
            docs.forEach((d) => uniqueByRecipient.set(String(d.recipientId), d));
            await Notification.insertMany([...uniqueByRecipient.values()], { ordered: false });
        }
    } catch (notifErr) {
        logUnexpectedControllerError('Lỗi gửi thông báo thực đơn:', notifErr.message);
    }
};

// Thực đơn chung / có khay thay thế: cảnh báo mức thường được xử lý bằng khay chế biến riêng.
// Dị ứng NẶNG / SỐC PHẢN VỆ bắt buộc chọn món thay thế cụ thể (an toàn với trẻ) mới được coi là đã xử lý.
const GENERIC_ALLERGY_TRAY_VI = 'Khay ăn chế biến riêng không chứa dị nguyên';
const SEVERE_ALLERGY_LEVELS = new Set(['severe', 'anaphylaxis']);
const resolveSharedMenuWarningFields = (w = {}) => {
    // Đã chọn món thay thế nhưng món đó KHÔNG an toàn với trẻ -> phải sửa lựa chọn, không tự đổi sang khay chung
    if (w.replacementSafetyIssue) {
        return { replacementDishName: '', resolved: false };
    }
    const isSevereAllergy = w.warningType === 'allergy' && SEVERE_ALLERGY_LEVELS.has(w.severity);
    if (isSevereAllergy && !w.replacementDishId) {
        return { replacementDishName: w.replacementDishName || '', resolved: false };
    }
    return { replacementDishName: w.replacementDishName || GENERIC_ALLERGY_TRAY_VI, resolved: true };
};

// MỘT quy tắc cho mọi phạm vi (1 lớp / khối / toàn trường) khi gửi duyệt & phê duyệt: cùng trẻ, cùng món thì
// cùng kết quả. Dị ứng mức vừa/nhẹ xử lý bằng khay riêng; nặng/sốc phản vệ bắt buộc món thay thế cụ thể, an toàn.
const hydrateMenuAllergyWarningsForWorkflow = async (menu, tenantId = null) => {
    const freshWarnings = await checkAllergyAndDiseaseConflicts(
        menu.classroomId,
        menu.days,
        tenantId,
        menu.allergySubstitutions || []
    );
    return freshWarnings.map((w) => ({
        ...w,
        ...resolveSharedMenuWarningFields(w)
    }));
};

// Thẩm định dinh dưỡng khi gửi duyệt VÀ khi phê duyệt: chặn cứng lệch năng lượng nặng; các lệch chuẩn khác
// (kcal, P:L:G, lặp món) lưu thành lưu ý, người duyệt bắt buộc ghi giải trình mới được công bố.
const MIN_NUTRITION_JUSTIFICATION_LENGTH = 10;
const applyMenuNutritionReview = async (menu, req) => {
    const classroom = menu.classroomId
        ? await Classroom.findOne({ _id: menu.classroomId, ...buildTenantFilter(req) }).select('ageGroup').lean()
        : null;
    const review = reviewMenuNutrition(menu, classroom?.ageGroup || 'preschool');
    if (review.blockers.length) {
        const error = new Error(`Thực đơn chưa đạt định mức năng lượng tối thiểu: ${review.blockers.join('; ')}`);
        error.statusCode = 422;
        error.code = 'MENU_NUTRITION_BELOW_MINIMUM';
        throw error;
    }
    menu.nutritionReviewWarnings = review.warnings;
    return review;
};

const submitMenuForApproval = async (req, res) => {
    try {
        const menu = await getMenuForWorkflow(req.params.id, req);
        if (menu.status !== 'draft') return res.status(409).json({ message: 'Chỉ bản nháp mới có thể gửi duyệt' });
        const tenantId = resolveReqTenantId(req);
        menu.allergyWarnings = await hydrateMenuAllergyWarningsForWorkflow(menu, tenantId);
        validatePublishReadiness(menu);
        await applyMenuNutritionReview(menu, req);

        let preparedSiblings = [];
        if (menu.sharedGroupKey && req.body?.syncSharedGroup !== false) {
            const scopedSibClassIds = getReqCampusContext(req).isBranchLocked
                ? await getScopedClassroomIds(req, buildTenantFilter(req))
                : null;
            const siblingDrafts = await Menu.find({
                ...buildTenantFilter(req),
                sharedGroupKey: menu.sharedGroupKey,
                status: 'draft',
                _id: { $ne: menu._id },
                ...(scopedSibClassIds !== null ? { classroomId: { $in: scopedSibClassIds } } : {})
            }).lean();

            if (siblingDrafts.length > 0) {
                const allSibConflicts = await checkAllergyAndDiseaseConflicts(
                    siblingDrafts.map((s) => s.classroomId),
                    menu.days,
                    tenantId,
                    menu.allergySubstitutions || []
                );
                const conflictsByClass = new Map();
                for (const w of allSibConflicts) {
                    const cid = String(w.classroomId);
                    if (!conflictsByClass.has(cid)) conflictsByClass.set(cid, []);
                    conflictsByClass.get(cid).push({
                        ...w,
                        ...resolveSharedMenuWarningFields(w)
                    });
                }

                preparedSiblings = siblingDrafts.map((sib) => {
                    const sibWarnings = conflictsByClass.get(String(sib.classroomId)) || [];
                    validatePublishReadiness({ days: sib.days, allergyWarnings: sibWarnings });
                    return { _id: sib._id, allergyWarnings: sibWarnings };
                });
            }
        }

        const noteText = String(req.body?.note || '');
        menu.status = 'pending_approval';
        menu.approvalNote = '';
        appendMenuAudit(menu, req.user, 'submitted', 'draft', 'pending_approval', noteText);
        await menu.save();

        if (preparedSiblings.length > 0) {
            const actorName = getActorName(req.user);
            await Menu.bulkWrite(
                preparedSiblings.map((sib) => ({
                    updateOne: {
                        filter: { _id: sib._id, ...buildTenantFilter(req), status: 'draft' },
                        update: {
                            $set: {
                                status: 'pending_approval',
                                approvalNote: '',
                                allergyWarnings: sib.allergyWarnings
                            },
                            $push: {
                                auditTrail: {
                                    action: 'submitted',
                                    actorId: req.user._id,
                                    actorName,
                                    fromStatus: 'draft',
                                    toStatus: 'pending_approval',
                                    reason: noteText
                                }
                            }
                        }
                    }
                })),
                { ordered: false }
            );
        }

        await dispatchMenuNotifications(menu, req.user, 'submitted', req);
        res.json({
            success: true,
            message: menu.nutritionReviewWarnings?.length
                ? `Đã gửi duyệt thực đơn (kèm ${menu.nutritionReviewWarnings.length} lưu ý dinh dưỡng cho người duyệt)`
                : 'Đã gửi thực đơn trình Ban Giám hiệu / Tổng phụ trách phê duyệt',
            data: menu
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({ message: err.message || 'Không thể gửi duyệt thực đơn' });
    }
};

// Mặc định admin được tự duyệt (trường nhỏ 1 người quản trị). Bật MENU_REQUIRE_SEPARATE_APPROVER=true
// để bắt buộc người duyệt khác người lập cho MỌI vai trò, kể cả admin.
const canSelfApproveMenu = (user) =>
    process.env.MENU_REQUIRE_SEPARATE_APPROVER !== 'true' && user?.role === 'admin';

const approveMenu = async (req, res) => {
    try {
        await assertMenuApprover(req);
        const menu = await getMenuForWorkflow(req.params.id, req);
        if (menu.status !== 'pending_approval') return res.status(409).json({ message: 'Chỉ thực đơn đang chờ duyệt mới có thể được công bố' });
        if (!canSelfApproveMenu(req.user) && String(menu.createdBy) === String(req.user._id)) {
            return res.status(403).json({ message: 'Người lập thực đơn không thể tự phê duyệt thực đơn của mình (nguyên tắc 4 mắt)' });
        }
        const tenantId = resolveReqTenantId(req);
        menu.allergyWarnings = await hydrateMenuAllergyWarningsForWorkflow(menu, tenantId);
        validatePublishReadiness(menu);
        await applyMenuNutritionReview(menu, req);

        const approvalNote = String(req.body?.note || '').trim();
        if (menu.nutritionReviewWarnings?.length && approvalNote.length < MIN_NUTRITION_JUSTIFICATION_LENGTH) {
            return res.status(422).json({
                code: 'MENU_NUTRITION_JUSTIFICATION_REQUIRED',
                message: `Thực đơn còn ${menu.nutritionReviewWarnings.length} lưu ý dinh dưỡng. Người duyệt phải ghi giải trình (ít nhất ${MIN_NUTRITION_JUSTIFICATION_LENGTH} ký tự) vào ô ghi chú phê duyệt: ${menu.nutritionReviewWarnings.join('; ')}`,
                nutritionReviewWarnings: menu.nutritionReviewWarnings
            });
        }
        const actorName = getActorName(req.user);

        let preparedSiblings = [];
        if (menu.sharedGroupKey && req.body?.syncSharedGroup === true) {
            const scopedSibClassIds = getReqCampusContext(req).isBranchLocked
                ? await getScopedClassroomIds(req, buildTenantFilter(req))
                : null;
            const siblingPendings = await Menu.find({
                ...buildTenantFilter(req),
                sharedGroupKey: menu.sharedGroupKey,
                status: 'pending_approval',
                _id: { $ne: menu._id },
                ...(scopedSibClassIds !== null ? { classroomId: { $in: scopedSibClassIds } } : {})
            }).lean();

            const eligibleSiblings = siblingPendings.filter(
                (sib) => canSelfApproveMenu(req.user) || String(sib.createdBy) !== String(req.user._id)
            );
            if (eligibleSiblings.length > 0) {
                const allSibConflicts = await checkAllergyAndDiseaseConflicts(
                    eligibleSiblings.map((s) => s.classroomId),
                    menu.days,
                    tenantId,
                    menu.allergySubstitutions || []
                );
                const conflictsByClass = new Map();
                for (const w of allSibConflicts) {
                    const cid = String(w.classroomId);
                    if (!conflictsByClass.has(cid)) conflictsByClass.set(cid, []);
                    conflictsByClass.get(cid).push({
                        ...w,
                        ...resolveSharedMenuWarningFields(w)
                    });
                }

                preparedSiblings = eligibleSiblings.map((sib) => {
                    const sibWarnings = conflictsByClass.get(String(sib.classroomId)) || [];
                    validatePublishReadiness({ days: sib.days, allergyWarnings: sibWarnings });
                    return { ...sib, allergyWarnings: sibWarnings };
                });
            }
        }

        menu.status = 'published';
        menu.approvedBy = req.user._id;
        menu.approvedByName = actorName;
        menu.approvalNote = approvalNote;
        appendMenuAudit(menu, req.user, 'approved', 'pending_approval', 'published', approvalNote);
        await menu.save();

        if (preparedSiblings.length > 0) {
            await Menu.bulkWrite(
                preparedSiblings.map((sib) => ({
                    updateOne: {
                        filter: { _id: sib._id, ...buildTenantFilter(req), status: 'pending_approval' },
                        update: {
                            $set: {
                                status: 'published',
                                approvedBy: req.user._id,
                                approvedByName: actorName,
                                approvalNote,
                                allergyWarnings: sib.allergyWarnings
                            },
                            $push: {
                                auditTrail: {
                                    action: 'approved',
                                    actorId: req.user._id,
                                    actorName,
                                    fromStatus: 'pending_approval',
                                    toStatus: 'published',
                                    reason: approvalNote
                                }
                            }
                        }
                    }
                })),
                { ordered: false }
            );
        }

        await Promise.all([
            dispatchMenuNotifications(menu, req.user, 'approved', req),
            ...preparedSiblings.map((sib) => dispatchMenuNotifications(sib, req.user, 'approved', req))
        ]);

        res.json({ success: true, message: 'Đã phê duyệt, công bố thực đơn và gửi thông báo đến các bộ phận liên quan', data: menu });
    } catch (err) {
        res.status(err.statusCode || 500).json({ message: err.message || 'Không thể phê duyệt thực đơn' });
    }
};

const returnMenuForRevision = async (req, res) => {
    try {
        await assertMenuApprover(req);
        const reason = String(req.body?.reason || '').trim();
        if (!reason) return res.status(400).json({ message: 'Vui lòng nêu lý do trả thực đơn để chỉnh sửa' });
        const menu = await getMenuForWorkflow(req.params.id, req);
        if (menu.status !== 'pending_approval') return res.status(409).json({ message: 'Chỉ thực đơn đang chờ duyệt mới có thể trả lại' });
        menu.status = 'draft';
        menu.approvalNote = reason;
        appendMenuAudit(menu, req.user, 'returned', 'pending_approval', 'draft', reason);
        await menu.save();

        if (menu.sharedGroupKey && req.body?.syncSharedGroup === true) {
            const scopedSibClassIds = getReqCampusContext(req).isBranchLocked
                ? await getScopedClassroomIds(req, buildTenantFilter(req))
                : null;
            await Menu.updateMany(
                {
                    ...buildTenantFilter(req),
                    sharedGroupKey: menu.sharedGroupKey,
                    status: 'pending_approval',
                    _id: { $ne: menu._id },
                    ...(scopedSibClassIds !== null ? { classroomId: { $in: scopedSibClassIds } } : {})
                },
                {
                    $set: { status: 'draft', approvalNote: reason },
                    $push: {
                        auditTrail: {
                            action: 'returned',
                            actorId: req.user._id,
                            actorName: getActorName(req.user),
                            fromStatus: 'pending_approval',
                            toStatus: 'draft',
                            reason
                        }
                    }
                }
            );
        }

        await dispatchMenuNotifications(menu, req.user, 'returned', req, reason);
        res.json({ success: true, message: 'Đã trả thực đơn về bộ phận Bếp để chỉnh sửa', data: menu });
    } catch (err) {
        res.status(err.statusCode || 500).json({ message: err.message || 'Không thể trả thực đơn' });
    }
};

const archiveMenu = async (req, res) => {
    try {
        await assertMenuApprover(req);
        const menu = await getMenuForWorkflow(req.params.id, req);
        if (menu.status === 'archived') return res.status(409).json({ message: 'Thực đơn này đã được lưu trữ' });
        const fromStatus = menu.status;
        const reason = String(req.body?.reason || '').trim();
        menu.status = 'archived';
        appendMenuAudit(menu, req.user, 'archived', fromStatus, 'archived', reason);
        await menu.save();

        if (menu.sharedGroupKey && req.body?.syncSharedGroup === true) {
            const scopedSibClassIds = getReqCampusContext(req).isBranchLocked
                ? await getScopedClassroomIds(req, buildTenantFilter(req))
                : null;
            await Menu.updateMany(
                {
                    ...buildTenantFilter(req),
                    sharedGroupKey: menu.sharedGroupKey,
                    status: { $ne: 'archived' },
                    _id: { $ne: menu._id },
                    ...(scopedSibClassIds !== null ? { classroomId: { $in: scopedSibClassIds } } : {})
                },
                {
                    $set: { status: 'archived' },
                    $push: {
                        auditTrail: {
                            action: 'archived',
                            actorId: req.user._id,
                            actorName: getActorName(req.user),
                            fromStatus,
                            toStatus: 'archived',
                            reason
                        }
                    }
                }
            );
        }

        res.json({ success: true, message: 'Đã lưu trữ thực đơn', data: menu });
    } catch (err) {
        res.status(err.statusCode || 500).json({ message: err.message || 'Không thể lưu trữ thực đơn' });
    }
};

const isNurseryClassroom = (cls = {}) => {
    const age = String(cls.ageGroup || '').toLowerCase();
    const name = String(cls.name || '').toLowerCase();
    return (
        /^(6-12m|1-2|2-3|18|24)/.test(age)
        || /^(nt|nhà trẻ|nha tre|cháo|cơm nát)/.test(name)
    );
};

const resolveClassroomNutritionAgeKey = (cls = {}) => {
    const age = String(cls.ageGroup || '').toLowerCase();
    const name = String(cls.name || '').toLowerCase();
    if (/^(6-12m|6-18)/.test(age) || /^(mầm cháo|nhũ nhi)/.test(name)) {
        return 'infant';
    }
    return isNurseryClassroom(cls) ? 'nursery' : 'preschool';
};

/**
 * Kiểm tra tương kỵ thực phẩm & an toàn lứa tuổi trên thực đơn tuần bằng 1 truy vấn gộp O(1).
 * Chặn cứng (`hard_block`) các cặp nguy cơ ngộ độc/dị ứng chéo/hóc nghẹn và trả danh sách cảnh báo tiêu hóa (`cautions`).
 */
const assertMenuFoodCompatibility = async (preparedDays = [], targetAgeGroup = 'preschool', req = null) => {
    const dishIdSet = new Set();
    for (const day of preparedDays || []) {
        const pushItems = (arr = []) => {
            for (const it of arr) {
                if (it?.dishId && isValidObjectId(it.dishId)) dishIdSet.add(String(it.dishId));
            }
        };
        pushItems(day?.breakfast?.items || (day?.breakfast?.dishId ? [day.breakfast] : []));
        pushItems(day?.morningSnack?.items || (day?.morningSnack?.dishId ? [day.morningSnack] : []));
        pushItems(day?.afternoonSnack?.items || (day?.afternoonSnack?.dishId ? [day.afternoonSnack] : []));
        pushItems(day?.lunch?.mainDishes || (day?.lunch?.mainDish?.dishId ? [day.lunch.mainDish] : []));
        pushItems(day?.lunch?.stirFryDishes || (day?.lunch?.stirFryDish?.dishId ? [day.lunch.stirFryDish] : []));
        pushItems(day?.lunch?.soupDishes || (day?.lunch?.soupDish?.dishId ? [day.lunch.soupDish] : []));
        pushItems(day?.lunch?.desserts || (day?.lunch?.dessert?.dishId ? [day.lunch.dessert] : []));
    }

    if (!dishIdSet.size) {
        return { valid: true, hardBlocks: [], cautions: [], dayReports: {} };
    }

    const dishes = await Dish.find({
        _id: { $in: [...dishIdSet] },
        ...(req ? buildSharedOrTenantDishFilter(req) : {})
    }).lean();

    const dishLookup = new Map(dishes.map((d) => [String(d._id), enrichDishScientificProfile(d)]));
    const report = evaluateWeekMenuCompatibility(preparedDays, dishLookup, targetAgeGroup);

    if (!report.valid && report.hardBlocks.length > 0) {
        const first = report.hardBlocks[0];
        const err = new Error(`${first.dayLabel}: ${first.message}`);
        err.statusCode = 422;
        err.code = 'FOOD_INCOMPATIBILITY_CONFLICT';
        err.conflicts = report.hardBlocks;
        throw err;
    }
    return report;
};

const SCOPE_LABELS_MAP = {
    school_wide: 'Thực đơn Chung Toàn trường',
    campus_wide: 'Thực đơn Chung Phân hiệu',
    preschool_group: 'Thực đơn Chung Khối Mẫu giáo (3–5 tuổi)',
    nursery_group: 'Thực đơn Chung Khối Nhà trẻ (< 3 tuổi)',
    single_class: 'Thực đơn riêng theo lớp'
};

/**
 * Lập trước Thực đơn Tuần Chung cho Toàn trường (hoặc tách Khối Nhà trẻ / Khối Mẫu giáo).
 * - Không chặn thực đơn chung của toàn trường khi 1 lớp có học sinh dị ứng.
 * - Tự động đối chiếu toàn bộ trẻ dị ứng từng lớp, gắn "Món thay thế khay riêng" (`allergySubstitutions`)
 *   và lưu cảnh báo đỏ xuống Bếp + Giáo viên lớp có bé dị ứng.
 */
const createBulkWeeklyMenus = async (req, res) => {
    try {
        const {
            startDate,
            days,
            classroomIds,
            applyToAll,
            campus: rawCampus,
            menuScope: rawScope,
            overwriteDrafts = true,
            allergySubstitutions: rawSubstitutions = [],
            autoSubmit = false,
            dietaryType = 'standard'
        } = req.body || {};

        if (!startDate || !isValidWorkDate(startDate) || !isMonday(startDate)) {
            return res.status(400).json({ message: 'Ngày bắt đầu tuần thực đơn phải là ngày Thứ Hai hợp lệ' });
        }
        if (rawCampus !== undefined && typeof rawCampus !== 'string') {
            return res.status(400).json({ message: 'Tham số phân hiệu không hợp lệ' });
        }

        const tenantFilter = buildTenantFilter(req);
        const campusCtx = getReqCampusContext(req);
        const rawCampusParam = String(req.body?.campusCode || rawCampus || req.query?.campusCode || req.query?.campus || '').trim();
        const cleanCampus = rawCampusParam && rawCampusParam.toLowerCase() !== 'all' ? rawCampusParam : '';

        // NOTE: Nếu tài khoản bị khóa phân hiệu (`isBranchLocked`), bắt buộc chỉ áp dụng lên các lớp thuộc phân hiệu đó,
        // tuyệt đối không ghi đè thực đơn của các lớp thuộc phân hiệu khác kể cả khi client gửi `school_wide` hoặc `applyToAll`.
        let effectiveTargetCampus = null;
        if (campusCtx.isBranchLocked) {
            if (cleanCampus) {
                assertCampusWriteAccess(req, cleanCampus);
            }
            effectiveTargetCampus = campusCtx.targetCampus;
        } else if (cleanCampus) {
            effectiveTargetCampus = assertCampusWriteAccess(req, cleanCampus).campus;
        } else if (rawScope === 'campus_wide') {
            effectiveTargetCampus = campusCtx.targetCampus;
        }

        const classroomQuery = mergeFilterWithCampus(
            { ...tenantFilter, status: 'active' },
            buildCampusMongoCondition(effectiveTargetCampus)
        );
        const allActiveClassrooms = await Classroom.find(classroomQuery)
            .select('_id name ageGroup campus campusCode')
            .sort({ name: 1 })
            .lean();

        if (!allActiveClassrooms.length) {
            return res.status(404).json({ message: 'Không tìm thấy lớp học đang hoạt động trong phạm vi phân hiệu đã chọn' });
        }

        let resolvedScope = ['school_wide', 'campus_wide', 'preschool_group', 'nursery_group'].includes(rawScope)
            ? rawScope
            : (Array.isArray(classroomIds) && classroomIds.length > 0 && !applyToAll ? 'single_class' : 'school_wide');
        if (campusCtx.isBranchLocked && resolvedScope === 'school_wide') {
            resolvedScope = 'campus_wide';
        }
        if (!campusCtx.isBranchLocked && effectiveTargetCampus && resolvedScope === 'school_wide') {
            resolvedScope = 'campus_wide';
        }

        let targetClassrooms = allActiveClassrooms;
        if (resolvedScope === 'nursery_group') {
            targetClassrooms = allActiveClassrooms.filter(isNurseryClassroom);
        } else if (resolvedScope === 'preschool_group') {
            targetClassrooms = allActiveClassrooms.filter((c) => !isNurseryClassroom(c));
        } else if (Array.isArray(classroomIds) && classroomIds.length > 0 && applyToAll === false) {
            classroomIds.forEach((cid) => assertValidObjectId(cid, 'ID lớp học'));
            const idSet = new Set(classroomIds.map(String));
            targetClassrooms = allActiveClassrooms.filter((c) => idSet.has(String(c._id)));
        }

        if (!targetClassrooms.length) {
            return res.status(404).json({ message: 'Không có lớp học nào thuộc nhóm khối đã chọn' });
        }

        const schoolYear = getSchoolYearForDate(startDate);
        const weekNumber = getIsoWeekNumber(startDate);
        const preparedDays = await prepareMenuDays(days, startDate, req);
        const tenantId = resolveReqTenantId(req);
        const bulkTargetAge = resolvedScope === 'nursery_group'
            ? 'nursery'
            : resolvedScope === 'preschool_group'
                ? 'preschool'
                : targetClassrooms.length === 1
                    ? resolveClassroomNutritionAgeKey(targetClassrooms[0])
                    : 'all';
        const compatibilityReport = await assertMenuFoodCompatibility(preparedDays, bulkTargetAge, req);
        const campusKeySuffix = effectiveTargetCampus
            ? `:${effectiveTargetCampus.code}`
            : '';
        const isSingleClassScope = resolvedScope === 'single_class';
        const sharedGroupKey = isSingleClassScope
            ? null
            : `SHARED:${schoolYear}:W${weekNumber}:${resolvedScope}${campusKeySuffix}`;
        const baseScopeLabel = SCOPE_LABELS_MAP[resolvedScope] || SCOPE_LABELS_MAP.school_wide;
        const scopeLabel = effectiveTargetCampus ? `${baseScopeLabel} — ${effectiveTargetCampus.name}` : baseScopeLabel;

        const resolvedMealScheduleMode = ['standard_moet', 'full_boarding_breakfast'].includes(req.body?.mealScheduleMode)
            ? req.body.mealScheduleMode
            : 'full_boarding_breakfast';

        // Kiểm tra điều kiện đủ 5 ngày phục vụ ngay từ đầu trước khi ghi DB khi bật gửi duyệt ngay
        if (autoSubmit) {
            validatePublishReadiness({
                days: preparedDays,
                allergyWarnings: [],
                mealScheduleMode: resolvedMealScheduleMode
            });
            // Gửi duyệt ngay cũng phải qua thẩm định năng lượng như gửi duyệt từng thực đơn
            const ageGroups = [...new Set(targetClassrooms.map((c) => c.ageGroup || 'preschool'))];
            const nutritionBlockers = ageGroups.flatMap((ageGroup) =>
                reviewMenuNutrition({ days: preparedDays, mealScheduleMode: resolvedMealScheduleMode }, ageGroup).blockers
            );
            if (nutritionBlockers.length) {
                return res.status(422).json({
                    code: 'MENU_NUTRITION_BELOW_MINIMUM',
                    message: `Thực đơn chưa đạt định mức năng lượng: ${[...new Set(nutritionBlockers)].join('; ')}`
                });
            }
        }

        const cleanSubstitutions = (Array.isArray(rawSubstitutions) ? rawSubstitutions : []).map((sub) => ({
            allergen: normalizeAllergen(sub.allergen || sub.allergenCode || ''),
            dishId: isValidObjectId(sub.dishId) ? sub.dishId : null,
            dishName: String(sub.dishName || '').trim(),
            replacementDishId: isValidObjectId(sub.replacementDishId) ? sub.replacementDishId : null,
            replacementDishName: String(sub.replacementDishName || '').trim(),
            note: String(sub.note || '').trim()
        }));

        // Quét toàn bộ xung đột dị ứng của tất cả lớp đích chỉ trong 1 truy vấn gộp (O(1) query)
        const allConflicts = await checkAllergyAndDiseaseConflicts(
            targetClassrooms.map((c) => c._id),
            preparedDays,
            tenantId,
            cleanSubstitutions
        );
        const conflictsByClass = new Map();
        for (const warning of allConflicts) {
            const cid = String(warning.classroomId);
            if (!conflictsByClass.has(cid)) conflictsByClass.set(cid, []);
            conflictsByClass.get(cid).push({
                ...warning,
                ...resolveSharedMenuWarningFields(warning)
            });
        }

        const existingMenus = await Menu.find({
            ...tenantFilter,
            classroomId: { $in: targetClassrooms.map((c) => c._id) },
            schoolYear,
            weekNumber,
            status: { $ne: 'archived' }
        }).lean();
        const existingMap = new Map(existingMenus.map((m) => [String(m.classroomId), m]));

        const skippedExisting = [];
        const allergyClassesSummary = [];
        const bulkUpdateOps = [];
        const docsToInsert = [];
        const touchedClassIds = [];
        const actorName = getActorName(req.user);
        const parsedStartDate = startOfWorkDate(startDate);
        const parsedEndDate = startOfWorkDate(addWorkDays(startDate, 4));
        const resolvedTemplateId = isValidObjectId(req.body?.sourceTemplateId) ? req.body.sourceTemplateId : null;
        const resolvedTemplateName = req.body?.sourceTemplateName !== undefined
            ? String(req.body.sourceTemplateName || '').trim()
            : undefined;

        for (const cls of targetClassrooms) {
            const existing = existingMap.get(String(cls._id));
            const classWarnings = conflictsByClass.get(String(cls._id)) || [];
            const effectiveDietaryType = classWarnings.length > 0 ? 'allergy_adjusted' : dietaryType;
            const targetStatus = autoSubmit ? 'pending_approval' : 'draft';
            const clsScopeLabel = isSingleClassScope ? `Thực đơn riêng Lớp ${cls.name}` : scopeLabel;
            const clsCampusObj = findCampusInTenant(req.tenant, cls.campusCode || cls.campus) || effectiveTargetCampus || campusCtx.targetCampus;
            const resolvedClsCampusCode = clsCampusObj?.code || cls.campusCode || MAIN_CAMPUS_CODE;
            const resolvedClsCampusName = clsCampusObj?.name || cls.campus || 'Cơ sở chính';

            if (classWarnings.length > 0) {
                allergyClassesSummary.push({
                    classroomId: cls._id,
                    className: cls.name,
                    studentsCount: new Set(classWarnings.map((w) => String(w.studentId))).size,
                    warnings: classWarnings
                });
            }

            if (existing) {
                if (!overwriteDrafts || ['published', 'archived'].includes(existing.status)) {
                    skippedExisting.push(cls.name);
                    continue;
                }
                const prevStatus = existing.status;
                touchedClassIds.push(cls._id);
                bulkUpdateOps.push({
                    updateOne: {
                        filter: { _id: existing._id, ...tenantFilter },
                        update: {
                            $set: {
                                days: preparedDays,
                                menuScope: resolvedScope,
                                campusCode: resolvedClsCampusCode,
                                campus: resolvedClsCampusName,
                                sharedGroupKey,
                                scopeLabel: clsScopeLabel,
                                sourceTemplateId: resolvedTemplateId || existing.sourceTemplateId || null,
                                sourceTemplateName: resolvedTemplateName !== undefined ? resolvedTemplateName : (existing.sourceTemplateName || ''),
                                mealScheduleMode: resolvedMealScheduleMode,
                                dietaryType: effectiveDietaryType,
                                allergySubstitutions: cleanSubstitutions,
                                allergyWarnings: classWarnings,
                                status: targetStatus
                            },
                            $push: {
                                auditTrail: {
                                    action: autoSubmit ? 'submitted' : 'updated',
                                    actorId: req.user._id,
                                    actorName,
                                    fromStatus: prevStatus,
                                    toStatus: targetStatus,
                                    reason: autoSubmit ? 'Cập nhật & gửi trình duyệt thực đơn' : `Cập nhật ${clsScopeLabel}`
                                }
                            }
                        }
                    }
                });
                continue;
            }

            const auditEntries = [{
                action: 'created',
                actorId: req.user._id,
                actorName,
                toStatus: 'draft',
                reason: clsScopeLabel
            }];
            if (autoSubmit) {
                auditEntries.push({
                    action: 'submitted',
                    actorId: req.user._id,
                    actorName,
                    fromStatus: 'draft',
                    toStatus: 'pending_approval',
                    reason: 'Lập trước thực đơn 1 tuần & trình duyệt'
                });
            }

            touchedClassIds.push(cls._id);
            docsToInsert.push({
                tenantId,
                campusCode: resolvedClsCampusCode,
                campus: resolvedClsCampusName,
                classroomId: cls._id,
                className: cls.name,
                schoolYear,
                weekNumber,
                startDate: parsedStartDate,
                endDate: parsedEndDate,
                dietaryType: effectiveDietaryType,
                menuScope: resolvedScope,
                sharedGroupKey,
                scopeLabel: clsScopeLabel,
                sourceTemplateId: resolvedTemplateId,
                sourceTemplateName: resolvedTemplateName || '',
                mealScheduleMode: resolvedMealScheduleMode,
                days: preparedDays,
                allergySubstitutions: cleanSubstitutions,
                allergyWarnings: classWarnings,
                status: targetStatus,
                createdBy: req.user._id,
                createdByName: actorName,
                auditTrail: auditEntries
            });
        }

        if (!touchedClassIds.length) {
            return res.status(409).json({
                message: `Tất cả lớp thuộc phạm vi đã chọn đều đã công bố thực đơn cho Tuần ${weekNumber}.`,
                skippedExisting,
                allergyBlocked: []
            });
        }

        await Promise.all([
            bulkUpdateOps.length > 0 ? Menu.bulkWrite(bulkUpdateOps, { ordered: false }) : Promise.resolve(),
            docsToInsert.length > 0 ? Menu.insertMany(docsToInsert, { ordered: false }) : Promise.resolve()
        ]);

        const savedMenus = await Menu.find({
            ...tenantFilter,
            classroomId: { $in: touchedClassIds },
            schoolYear,
            weekNumber,
            status: { $ne: 'archived' }
        }).sort({ className: 1 }).lean();

        if (autoSubmit && savedMenus.length > 0) {
            await dispatchMenuNotifications(savedMenus[0], req.user, 'submitted', req);
        }

        const summaryParts = [
            `Đã ${autoSubmit ? 'lập và gửi trình duyệt' : 'lưu nháp'} ${scopeLabel} Tuần ${weekNumber} đồng bộ cho ${savedMenus.length} lớp.`
        ];
        if (allergyClassesSummary.length > 0) {
            summaryParts.push(
                `Đã tự động gắn chế độ Khay ăn riêng cho ${allergyClassesSummary.length} lớp có học sinh dị ứng (${allergyClassesSummary.map((a) => a.className).join(', ')}).`
            );
        }
        if (skippedExisting.length) {
            summaryParts.push(`Giữ nguyên ${skippedExisting.length} lớp đã công bố trước đó.`);
        }

        return res.status(201).json({
            success: true,
            message: summaryParts.join(' '),
            data: savedMenus,
            sharedGroupKey,
            allergyClassesSummary,
            compatibilityWarnings: compatibilityReport.cautions,
            skippedExisting,
            allergyBlocked: []
        });
    } catch (err) {
        return res.status(err.statusCode || 400).json({ message: err.message || 'Không thể lập thực đơn tuần chung' });
    }
};

const getSchoolAllergiesOverviewController = async (req, res) => {
    try {
        await assertNutritionOversightReader(req);
        const tenantId = req.tenantId || req.user?.tenantId || null;
        const scopedClassIds = await getScopedClassroomIds(req, buildTenantFilter(req), { activeOnly: true });
        if (scopedClassIds !== null && scopedClassIds.length === 0) {
            return res.json({
                success: true,
                data: {
                    totalAllergicStudents: 0,
                    totalDietaryStudents: 0,
                    totalMedicalNoteStudents: 0,
                    totalStudentsWithAlerts: 0,
                    byAllergen: [],
                    byDietaryRestriction: [],
                    byClassroom: [],
                    students: []
                }
            });
        }
        const overview = await getSchoolAllergiesOverview(tenantId, scopedClassIds);
        (overview.students || []).forEach((entry) => maskMedicalNoteForKitchen(req, entry));
        (overview.byClassroom || []).forEach((bucket) => (bucket.students || []).forEach((entry) => maskMedicalNoteForKitchen(req, entry)));
        return res.json({ success: true, data: overview });
    } catch (err) {
        return res.status(err.statusCode || 500).json({ message: err.message || 'Không thể tải tổng hợp học sinh dị ứng toàn trường' });
    }
};

const cloneMenu = async (req, res) => {
    try {
        const {
            sourceMenuId,
            targetClassroomId: rawTargetClassroomId,
            classroomId,
            targetWeekNumber: rawWeekNumber,
            targetSchoolYear: rawSchoolYear,
            targetStartDate,
            targetEndDate: rawEndDate
        } = req.body || {};

        const targetClassroomId = rawTargetClassroomId || classroomId;
        const resolvedWeekNumber = rawWeekNumber || (targetStartDate && isValidWorkDate(targetStartDate) ? getIsoWeekNumber(targetStartDate) : undefined);
        const resolvedSchoolYear = rawSchoolYear || (targetStartDate && isValidWorkDate(targetStartDate) ? getSchoolYearForDate(targetStartDate) : undefined);
        const resolvedEndDate = rawEndDate || (targetStartDate && isValidWorkDate(targetStartDate) ? addWorkDays(targetStartDate, 4) : undefined);

        if (!sourceMenuId || !targetClassroomId || !resolvedWeekNumber) {
            return res.status(400).json({ message: 'Thiếu thông tin sao chép thực đơn' });
        }

        const tenantFilter = buildTenantFilter(req);
        if (isValidObjectId(sourceMenuId)) {
            const srcMenu = await Menu.findOne({ _id: sourceMenuId, ...tenantFilter }).select('classroomId status').lean();
            if (srcMenu) {
                await assertReadableMenu(req.user, srcMenu, req);
            }
        }
        let targetCampusInfo = null;
        if (isValidObjectId(targetClassroomId)) {
            const targetCls = await Classroom.findOne({ _id: targetClassroomId, ...tenantFilter })
                .select('campus campusCode')
                .lean();
            if (targetCls) {
                targetCampusInfo = assertCampusWriteAccess(req, targetCls.campusCode || targetCls.campus);
            }
        }

        const newMenu = await cloneWeeklyMenu(sourceMenuId, {
            targetClassroomId,
            targetSchoolYear: resolvedSchoolYear,
            targetWeekNumber: resolvedWeekNumber,
            targetStartDate,
            targetEndDate: resolvedEndDate,
            userId: req.user._id,
            userName: req.user.profile?.fullName || req.user.username,
            tenantId: req.tenantId || req.user?.tenantId
        });
        if (targetCampusInfo && newMenu?._id) {
            newMenu.campusCode = targetCampusInfo.code;
            newMenu.campus = targetCampusInfo.name;
            await Menu.updateOne(
                { _id: newMenu._id, ...tenantFilter },
                { $set: { campusCode: targetCampusInfo.code, campus: targetCampusInfo.name } }
            );
        }

        res.status(201).json({
            success: true,
            message: 'Đã sao chép thực đơn thành công',
            allergyWarningsFound: newMenu.allergyWarnings.length,
            data: newMenu
        });
    } catch (err) {
        res.status(err.statusCode || 400).json({ message: err.message || 'Không thể sao chép thực đơn' });
    }
};

const checkAllergiesDryRun = async (req, res) => {
    try {
        const { classroomId, days } = req.body;
        assertValidObjectId(classroomId, 'ID lớp học');
        const tenantFilter = buildTenantFilter(req);
        const targetCls = await Classroom.findOne({ _id: classroomId, ...tenantFilter })
            .select('campus campusCode')
            .lean();
        if (!targetCls) {
            return res.status(404).json({ message: 'Không tìm thấy lớp học trong phạm vi trường hiện tại' });
        }
        const effectiveCampus = resolveEffectiveReadCampus(req);
        if (effectiveCampus && !recordMatchesCampus(effectiveCampus, targetCls.campus, targetCls.campusCode)) {
            return res.status(403).json({ message: 'Lớp học không thuộc phạm vi phân hiệu của bạn' });
        }
        if (req.user.role === 'teacher' && !await canAccessClassroom(req.user, classroomId, req)) {
            return res.status(403).json({ message: 'Bạn không có quyền kiểm tra dị ứng của lớp này' });
        }
        const warnings = await checkAllergyAndDiseaseConflicts(classroomId, days, req.tenantId || req.user?.tenantId || null);
        res.json({ success: true, count: warnings.length, warnings });
    } catch (err) {
        res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Không thể kiểm tra xung đột dị ứng' });
    }
};

// ==========================================
// 2. QUẢN LÝ MÓN ĂN, THỰC ĐƠN MẪU & NGUYÊN LIỆU
// ==========================================

const getNutritionLegalStandardsController = async (req, res) => {
    try {
        return res.json({
            success: true,
            data: {
                legalDocuments: NUTRITION_LEGAL_DOCUMENTS,
                mealScheduleModes: MEAL_SCHEDULE_MODES,
                regionLabels: REGION_LABELS_VI,
                standards: PRESCHOOL_NUTRITION_STANDARDS,
                ageProfiles: AGE_NUTRITION_PROFILES,
                dietaryRegimes: DIETARY_REGIME_PROFILES
            }
        });
    } catch (err) {
        return res.status(500).json({ message: 'Không thể tải danh mục quy định pháp lý dinh dưỡng' });
    }
};

const getMenuTemplatesForSchool = async (req, res) => {
    try {
        await ensurePlatformNutritionLibrarySeeded();
        const query = { status: 'active' };
        if (req.query?.targetAgeGroup && ['all', 'infant', 'nursery', 'preschool'].includes(req.query.targetAgeGroup)) {
            query.targetAgeGroup = { $in: ['all', req.query.targetAgeGroup] };
        }
        if (req.query?.season && ['all_year', 'spring_summer', 'autumn_winter'].includes(req.query.season)) {
            query.season = { $in: ['all_year', req.query.season] };
        }
        if (req.query?.region && ['north', 'central', 'south', 'all_regions'].includes(req.query.region) && req.query.region !== 'all_regions') {
            query.region = { $in: ['all_regions', req.query.region] };
        }
        if (req.query?.mealScheduleMode && ['standard_moet', 'full_boarding_breakfast'].includes(req.query.mealScheduleMode)) {
            query.mealScheduleMode = req.query.mealScheduleMode;
        }
        const templates = await MenuTemplate.find(query)
            .sort({ isDefault: -1, targetAgeGroup: 1, name: 1 })
            .lean();
        const data = templates.map((tpl) => ({
            ...tpl,
            macroEvaluation: evaluateMacroBalance(
                tpl.averageNutrition || {},
                tpl.targetAgeGroup || 'preschool',
                tpl.mealScheduleMode || 'full_boarding_breakfast'
            )
        }));
        return res.json({
            success: true,
            count: data.length,
            standards: PRESCHOOL_NUTRITION_STANDARDS,
            mealScheduleModes: MEAL_SCHEDULE_MODES,
            legalDocuments: NUTRITION_LEGAL_DOCUMENTS,
            regionLabels: REGION_LABELS_VI,
            data
        });
    } catch (err) {
        return res.status(500).json({ message: 'Không thể tải danh sách Bộ Thực đơn Tuần Mẫu' });
    }
};

const getDishes = async (req, res) => {
    try {
        const ctx = resolveTenantContext(req);
        if (!ctx.isValid) {
            return res.status(403).json({ message: 'Ngữ cảnh trường học không hợp lệ' });
        }
        await ensurePlatformNutritionLibrarySeeded();
        await normalizeRealKitchenDataForTenant(resolveReqTenantId(req));
        const { category, search, scope } = req.query;
        if (search !== undefined && typeof search !== 'string') {
            return res.status(400).json({ message: 'Từ khóa tìm kiếm món ăn không hợp lệ' });
        }

        let scopeFilter;
        if (scope === 'platform') {
            scopeFilter = { tenantId: null, isSystemTemplate: true };
        } else if (scope === 'school') {
            scopeFilter = { ...buildTenantFilter(req), isSystemTemplate: { $ne: true } };
        } else {
            scopeFilter = buildSharedOrTenantDishFilter(req);
        }

        const query = { status: 'active', ...scopeFilter };
        if (category && typeof category === 'string') query.category = category;
        if (req.query?.region && ['north', 'central', 'south', 'all_regions'].includes(req.query.region) && req.query.region !== 'all_regions') {
            query.region = { $in: ['all_regions', req.query.region] };
        }
        if (req.query?.allergyAlternativeOnly === 'true' || req.query?.allergyAlternativeOnly === '1') {
            query.isAllergyAlternative = true;
        }
        if (typeof search === 'string' && search.trim()) {
            const vnPattern = buildVietnameseSearchRegex(search.trim().slice(0, 120));
            if (vnPattern) {
                query.name = { $regex: vnPattern, $options: 'i' };
            }
        }

        const rawDishes = await Dish.find(query).sort({ isSystemTemplate: 1, category: 1, name: 1 }).lean();
        const dishes = rawDishes.map(enrichDishScientificProfile);
        res.json({ success: true, count: dishes.length, data: dishes });
    } catch (err) {
        res.status(500).json({ message: 'Không thể lấy danh sách món ăn' });
    }
};

const getDishById = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID món ăn không hợp lệ' });
        }
        const dish = await Dish.findOne({ _id: req.params.id, ...buildSharedOrTenantDishFilter(req) }).lean();
        if (!dish) return res.status(404).json({ message: 'Không tìm thấy món ăn' });
        res.json({ success: true, data: enrichDishScientificProfile(dish) });
    } catch (err) {
        res.status(500).json({ message: 'Lỗi server' });
    }
};

const VALID_INGREDIENT_CATEGORIES = new Set(['meat', 'seafood', 'vegetable', 'fruit', 'dry_grain', 'dairy', 'spice', 'other']);
const VALID_INGREDIENT_UNITS = new Set(['kg', 'g', 'l', 'ml', 'piece', 'box', 'can', 'pack']);
const INGREDIENT_UNIT_ALIASES = {
    'kg': 'kg', 'gam': 'g', 'gram': 'g', 'g': 'g',
    'lit': 'l', 'lít': 'l', 'liter': 'l', 'l': 'l', 'ml': 'ml',
    'cai': 'piece', 'cái': 'piece', 'qua': 'piece', 'quả': 'piece', 'pcs': 'piece', 'piece': 'piece',
    'hop': 'box', 'hộp': 'box', 'box': 'box',
    'lon': 'can', 'can': 'can',
    'goi': 'pack', 'gói': 'pack', 'pack': 'pack'
};

const normalizeIngredientUnitCode = (unit) => {
    const raw = String(unit || '').trim().toLowerCase();
    return INGREDIENT_UNIT_ALIASES[raw] || raw;
};

const isCompatibleIngredientUnit = (itemUnit, masterUnit) => {
    const normItem = normalizeIngredientUnitCode(itemUnit);
    const normMaster = normalizeIngredientUnitCode(masterUnit);
    if (!normItem || normItem === normMaster) return true;
    const massUnits = new Set(['g', 'kg']);
    const volUnits = new Set(['ml', 'l']);
    if (massUnits.has(normItem) && massUnits.has(normMaster)) return true;
    if (volUnits.has(normItem) && volUnits.has(normMaster)) return true;
    return false;
};

// Khối lượng riêng (g/ml) gần đúng của nguyên liệu lỏng thường gặp trong bếp mầm non
const LIQUID_DENSITY_HINTS = [
    { pattern: /dầu/, density: 0.92 },
    { pattern: /nước mắm/, density: 1.2 },
    { pattern: /nước tương|xì dầu|tương/, density: 1.15 },
    { pattern: /mật ong/, density: 1.4 },
    { pattern: /giấm/, density: 1.01 },
    { pattern: /sữa/, density: 1.03 }
];
const MASS_TO_GRAM = { g: 1, kg: 1000 };
const VOLUME_TO_ML = { ml: 1, l: 1000 };

const convertMassVolumeForIngredient = (quantity, fromUnit, master = {}) => {
    const toUnit = normalizeIngredientUnitCode(master.unit);
    const name = String(master.name || '').toLocaleLowerCase('vi-VN');
    const density = (LIQUID_DENSITY_HINTS.find((h) => h.pattern.test(name)) || { density: 1 }).density;
    if (MASS_TO_GRAM[fromUnit] && VOLUME_TO_ML[toUnit]) {
        const ml = (quantity * MASS_TO_GRAM[fromUnit]) / density;
        return { quantity: Math.round(ml * 100) / 100, unit: 'ml' };
    }
    if (VOLUME_TO_ML[fromUnit] && MASS_TO_GRAM[toUnit]) {
        const g = quantity * VOLUME_TO_ML[fromUnit] * density;
        return { quantity: Math.round(g * 100) / 100, unit: 'g' };
    }
    return null;
};

const parseNonNegativeNumber = (value, label, fallback = 0) => {
    if (value === undefined || value === null || value === '') return fallback;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) {
        const err = new Error(`${label} phải là số hợp lệ và không được âm`);
        err.statusCode = 422;
        throw err;
    }
    return parsed;
};

const validateDishIngredients = async (items, req = null) => {
    if (!Array.isArray(items)) {
        const err = new Error('Danh sách nguyên liệu không hợp lệ');
        err.statusCode = 422;
        throw err;
    }
    if (items.length === 0) {
        return {
            ingredients: [],
            totals: { calories: 0, protein: 0, fat: 0, carbs: 0, servingSizeGram: 100 },
            allergens: []
        };
    }
    const ids = items.map((item) => String(item?.ingredientId || ''));
    if (ids.some((value) => !isValidObjectId(value)) || new Set(ids).size !== ids.length) {
        const err = new Error('Nguyên liệu phải thuộc danh mục và không được chọn trùng lặp trong cùng một món');
        err.statusCode = 422;
        throw err;
    }
    const masters = await IngredientMaster.find({
        _id: { $in: ids },
        status: 'active',
        ...(req ? buildSharedOrTenantIngredientFilter(req) : { tenantId: null })
    })
        .select('name code unit caloriesPer100g proteinPer100g fatPer100g carbsPer100g allergens isSystemStandard')
        .lean();
    const byId = new Map(masters.map((item) => [String(item._id), item]));

    const normalizedItems = items.map((item, index) => {
        const master = byId.get(ids[index]);
        let effectiveUnit = normalizeIngredientUnitCode(item.unit || master?.unit);
        let quantity = Number(item.quantity);
        if (!master || !Number.isFinite(quantity) || quantity <= 0) {
            const err = new Error('Định lượng hoặc đơn vị nguyên liệu trên một suất không hợp lệ');
            err.statusCode = 422;
            throw err;
        }
        if (!isCompatibleIngredientUnit(effectiveUnit, master.unit)) {
            // Gia vị lỏng (dầu, nước mắm...) công thức ghi g nhưng kho tính l (hoặc ngược lại): quy đổi theo khối lượng riêng
            const converted = convertMassVolumeForIngredient(quantity, effectiveUnit, master);
            if (!converted) {
                const err = new Error(
                    `Nguyên liệu "${master.name}": đơn vị công thức "${effectiveUnit}" không quy đổi được sang đơn vị kho "${master.unit}"`
                );
                err.statusCode = 422;
                throw err;
            }
            quantity = converted.quantity;
            effectiveUnit = converted.unit;
        }
        return {
            ingredientId: master._id,
            quantity,
            unit: effectiveUnit
        };
    });

    return computeDishNutritionFromIngredients(normalizedItems, byId);
};

const assertPlausibleSchoolDishNutrition = ({ calories, protein, fat, carbs, servingSizeGram, hasFullMacros = true }) => {
    if (servingSizeGram < 5 || servingSizeGram > 800) {
        const err = new Error('Khối lượng 1 khẩu phần mầm non phải nằm trong khoảng 5g đến 800g (g/ml).');
        err.statusCode = 422;
        throw err;
    }
    const macroSum = Math.round(((Number(protein) || 0) + (Number(fat) || 0) + (Number(carbs) || 0)) * 10) / 10;
    if (macroSum > servingSizeGram) {
        const err = new Error(
            `Tổng Đạm (${protein}g) + Béo (${fat}g) + Tinh bột (${carbs}g) = ${macroSum}g không thể lớn hơn khối lượng khẩu phần (${servingSizeGram}g).`
        );
        err.statusCode = 422;
        throw err;
    }
    // Giới hạn vật lý: không thực phẩm nào vượt 9 Kcal/g (chất béo nguyên chất).
    const physicalMaxKcal = Math.ceil(servingSizeGram * 9);
    if (calories > physicalMaxKcal) {
        const err = new Error(
            `Năng lượng (${calories} Kcal) vượt giới hạn vật lý của khẩu phần ${servingSizeGram}g (tối đa ${physicalMaxKcal} Kcal, tương đương 9 Kcal/g chất béo nguyên chất).`
        );
        err.statusCode = 422;
        throw err;
    }
    const expectedKcal = Math.round((Number(protein) || 0) * 4 + (Number(fat) || 0) * 9 + (Number(carbs) || 0) * 4);
    // Với món ít năng lượng (< 40 Kcal) vẫn kiểm tra cận trên theo biên tuyệt đối +40 Kcal.
    const maxAllowed = Math.max(Math.ceil(expectedKcal * 1.75), expectedKcal + 40);
    const minAllowed = expectedKcal >= 40 ? Math.floor(expectedKcal * 0.5) : 0;
    {
        if (calories < minAllowed || (hasFullMacros && calories > maxAllowed)) {
            const err = new Error(
                `Năng lượng (${calories} Kcal) mâu thuẫn với thành phần Đạm/Béo/Tinh bột (ước tính ~${expectedKcal} Kcal theo công thức 4P + 9L + 4G, biên độ hợp lệ ${minAllowed}–${maxAllowed} Kcal).`
            );
            err.statusCode = 422;
            throw err;
        }
    }
};

// Kiểm tra an toàn theo LỨA TUỔI ngay khi lưu món (không đợi tới lúc xếp thực đơn):
// - Mật ong: chống chỉ định trẻ < 12 tháng (Botulism nhũ nhi) -> chặn nếu món dành cho 6-12 tháng hoặc "mọi lứa tuổi".
// - Quả tròn nhỏ nguyên quả: chặn cho trẻ < 2 tuổi, cảnh báo với nhà trẻ 2-3 tuổi.
const AGE_GROUP_LABELS_VI = { '6-12m': '6-12 tháng', '1-2': '1-2 tuổi', 'all': 'mọi lứa tuổi (gồm trẻ dưới 2 tuổi)' };
const assessDishAgeSafety = (scientific = {}, ageGroup = []) => {
    // Chấp nhận cả chuỗi đơn ('2-3') lẫn mảng; bỏ trống mới coi là "mọi lứa tuổi".
    const ageList = (Array.isArray(ageGroup) ? ageGroup : [ageGroup]).map((a) => String(a || '').trim()).filter(Boolean);
    const ages = new Set(ageList.length ? ageList : ['all']);
    const tags = new Set(scientific.foodSafetyTags || []);
    const warnings = [];
    if (tags.has('honey_botulism_risk') && (ages.has('6-12m') || ages.has('all'))) {
        const err = new Error('Món có mật ong không được dùng cho trẻ dưới 12 tháng (nguy cơ ngộ độc Botulism nhũ nhi). Hãy chọn lứa tuổi từ 1 tuổi trở lên hoặc bỏ mật ong khỏi công thức.');
        err.statusCode = 422;
        err.code = 'HONEY_UNDER_12_MONTHS';
        throw err;
    }
    if (tags.has('whole_round_fruit_choking_risk')) {
        const blockedAges = ['6-12m', '1-2', 'all'].filter((a) => ages.has(a));
        if (blockedAges.length) {
            const err = new Error(`Quả tròn nhỏ để nguyên quả (nho, cà chua bi, nhãn, vải...) có nguy cơ hóc nghẹn cho trẻ dưới 2 tuổi, nhưng món đang áp dụng cho ${blockedAges.map((a) => AGE_GROUP_LABELS_VI[a]).join(', ')}. Hãy ghi rõ cách sơ chế (cắt/bổ tư, bỏ hạt) trong tên món, hoặc chỉ chọn các nhóm tuổi từ 2-3 tuổi trở lên.`);
            err.statusCode = 422;
            err.code = 'ROUND_FRUIT_CHOKING_RISK';
            throw err;
        }
        if (ages.has('2-3')) {
            warnings.push('Nhà trẻ 2-3 tuổi: cắt/bổ tư quả tròn nhỏ và bỏ hạt trước khi chia suất để phòng hóc nghẹn.');
        }
    }
    return warnings;
};

const createDish = async (req, res) => {
    try {
        const {
            _id: _ignoreId,
            tenantId: _ignoreTenant,
            status: _ignoreStatus,
            isSystemTemplate: _ignoreSys,
            ...safeBody
        } = req.body || {};
        const cleanName = String(safeBody.name || '').trim();
        if (!cleanName) {
            return res.status(400).json({ message: 'Vui lòng nhập tên món ăn' });
        }

        const allergens = [...new Set((safeBody.allergens || []).map(normalizeAllergen))];
        const invalidAllergens = allergens.filter((allergen) => allergen && !ALLERGEN_CODES.includes(allergen));
        if (invalidAllergens.length) {
            return res.status(400).json({ message: `Dị nguyên không hợp lệ: ${invalidAllergens.join(', ')}` });
        }
        const computed = await validateDishIngredients(safeBody.ingredients || [], req);
        const isAuto = safeBody.nutritionSourceMode === 'auto_from_ingredients' && computed.ingredients.length > 0;

        const calories = isAuto
            ? computed.totals.calories
            : Math.round(parseNonNegativeNumber(safeBody.calories, 'Năng lượng (Kcal)', computed.totals.calories));
        const protein = isAuto
            ? computed.totals.protein
            : roundMacro(parseNonNegativeNumber(safeBody.protein, 'Chất đạm (Protein)', computed.totals.protein));
        const fat = isAuto
            ? computed.totals.fat
            : roundMacro(parseNonNegativeNumber(safeBody.fat, 'Chất béo (Lipid)', computed.totals.fat));
        const carbs = isAuto
            ? computed.totals.carbs
            : roundMacro(parseNonNegativeNumber(safeBody.carbs ?? safeBody.carb, 'Chất bột đường (Glucid)', computed.totals.carbs));
        const servingSizeGram = Math.max(
            1,
            Math.round(parseNonNegativeNumber(safeBody.servingSizeGram, 'Khối lượng 1 suất', computed.totals.servingSizeGram || 100))
        );
        if (!isAuto) {
            const hasFullMacros =
                safeBody.protein !== undefined &&
                safeBody.fat !== undefined &&
                (safeBody.carbs !== undefined || safeBody.carb !== undefined);
            assertPlausibleSchoolDishNutrition({ calories, protein, fat, carbs, servingSizeGram, hasFullMacros });
        }

        const mergedAllergens = [...new Set([
            ...allergens.filter(Boolean),
            ...(isAuto ? computed.allergens.filter((al) => ALLERGEN_CODES.includes(al)) : [])
        ])];

        const scientific = enrichDishScientificProfile({
            ...safeBody,
            name: cleanName,
            calories,
            protein,
            fat,
            carbs,
            allergens: mergedAllergens,
            ingredients: computed.ingredients
        });
        const ageSafetyWarnings = assessDishAgeSafety(scientific, safeBody.ageGroup);

        const dish = await Dish.create({
            ...safeBody,
            name: cleanName,
            tenantId: resolveReqTenantId(req),
            isSystemTemplate: false,
            calories,
            protein,
            fat,
            carbs,
            fiber: isAuto ? (computed.totals.fiber || 0) : 0,
            calciumMg: isAuto ? (computed.totals.calciumMg || 0) : 0,
            ironMg: isAuto ? (computed.totals.ironMg || 0) : 0,
            zincMg: isAuto ? (computed.totals.zincMg || 0) : 0,
            vitaminAMcg: isAuto ? (computed.totals.vitaminAMcg || 0) : 0,
            vitaminCMg: isAuto ? (computed.totals.vitaminCMg || 0) : 0,
            vitaminDMcg: isAuto ? (computed.totals.vitaminDMcg || 0) : 0,
            sodiumMg: isAuto ? (computed.totals.sodiumMg || 0) : 0,
            servingSizeGram,
            grossPurchaseGram: isAuto ? (computed.totals.grossPurchaseGram || servingSizeGram) : servingSizeGram,
            nutritionSourceMode: isAuto ? 'auto_from_ingredients' : 'manual',
            allergens: mergedAllergens,
            ingredients: computed.ingredients,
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
            legalBasisCodes: scientific.legalBasisCodes,
            legalCitationSummary: scientific.legalCitationSummary
        });
        res.status(201).json({ success: true, message: 'Đã thêm món ăn mới của trường', ageSafetyWarnings, data: enrichDishScientificProfile(dish.toObject()) });
    } catch (err) {
        if (err?.code === 11000) {
            return res.status(409).json({ message: 'Tên món ăn này đã tồn tại trong danh mục riêng của trường' });
        }
        res.status(err.statusCode || 400).json({ message: err.message || 'Không thể tạo món ăn' });
    }
};

const updateDish = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID món ăn không hợp lệ' });
        }
        const sysDish = await Dish.exists({ _id: req.params.id, tenantId: null, isSystemTemplate: true });
        if (sysDish) {
            return res.status(403).json({
                message: 'Món ăn thuộc Kho Chuẩn Kindexa dùng chung toàn hệ thống. Vui lòng bấm "Nhân bản & Tùy chỉnh riêng" để tạo phiên bản riêng cho trường.'
            });
        }

        const existingDish = await Dish.findOne({
            _id: req.params.id,
            ...buildTenantFilter(req),
            isSystemTemplate: { $ne: true }
        }).lean();
        if (!existingDish) return res.status(404).json({ message: 'Không tìm thấy món ăn' });

        const allowedFields = [
            'name', 'category', 'ageGroup', 'calories', 'servingSizeGram',
            'protein', 'fat', 'carbs', 'allergens', 'ingredients',
            'recipe', 'nutritionSourceMode', 'nutritionQualityNote',
            'prepInstructions', 'cookingSteps', 'textureByAge',
            'sampleRetentionRule', 'suitableDietModes', 'micronutrientHighlights',
            'incompatibilities', 'foodSafetyNote'
        ];
        const updates = Object.fromEntries(
            allowedFields.filter((field) => req.body[field] !== undefined).map((field) => [field, req.body[field]])
        );
        if (updates.name !== undefined) {
            updates.name = String(updates.name).trim();
            if (!updates.name) return res.status(422).json({ message: 'Tên món ăn không được để trống' });
        }
        if (updates.calories !== undefined) updates.calories = Math.round(parseNonNegativeNumber(updates.calories, 'Năng lượng (Kcal)', existingDish.calories));
        if (updates.protein !== undefined) updates.protein = roundMacro(parseNonNegativeNumber(updates.protein, 'Chất đạm (Protein)', existingDish.protein));
        if (updates.fat !== undefined) updates.fat = roundMacro(parseNonNegativeNumber(updates.fat, 'Chất béo (Lipid)', existingDish.fat));
        if (updates.carbs !== undefined) updates.carbs = roundMacro(parseNonNegativeNumber(updates.carbs, 'Chất bột đường (Glucid)', existingDish.carbs));
        if (updates.servingSizeGram !== undefined) {
            updates.servingSizeGram = Math.max(1, Math.round(parseNonNegativeNumber(updates.servingSizeGram, 'Khối lượng 1 suất', existingDish.servingSizeGram || 100)));
        }

        if (updates.allergens) {
            const allergens = [...new Set(updates.allergens.map(normalizeAllergen).filter(Boolean))];
            const invalidAllergens = allergens.filter((allergen) => !ALLERGEN_CODES.includes(allergen));
            if (invalidAllergens.length) {
                return res.status(400).json({ message: `Dị nguyên không hợp lệ: ${invalidAllergens.join(', ')}` });
            }
            updates.allergens = allergens;
        }

        const effectiveSourceMode = updates.nutritionSourceMode || existingDish.nutritionSourceMode || 'manual';
        const ingredientsToCompute = updates.ingredients !== undefined
            ? updates.ingredients
            : (effectiveSourceMode === 'auto_from_ingredients' ? existingDish.ingredients : null);

        if (ingredientsToCompute !== null) {
            const computed = await validateDishIngredients(ingredientsToCompute || [], req);
            if (updates.ingredients !== undefined) {
                updates.ingredients = computed.ingredients;
            }
            if (effectiveSourceMode === 'auto_from_ingredients' && computed.ingredients.length > 0) {
                updates.calories = computed.totals.calories;
                updates.protein = computed.totals.protein;
                updates.fat = computed.totals.fat;
                updates.carbs = computed.totals.carbs;
                updates.fiber = computed.totals.fiber;
                updates.calciumMg = computed.totals.calciumMg;
                updates.ironMg = computed.totals.ironMg;
                updates.zincMg = computed.totals.zincMg;
                updates.vitaminAMcg = computed.totals.vitaminAMcg;
                updates.vitaminCMg = computed.totals.vitaminCMg;
                updates.vitaminDMcg = computed.totals.vitaminDMcg;
                updates.sodiumMg = computed.totals.sodiumMg;
                updates.grossPurchaseGram = computed.totals.grossPurchaseGram;
                if (req.body.servingSizeGram === undefined) {
                    updates.servingSizeGram = computed.totals.servingSizeGram;
                }
                updates.allergens = [...new Set([
                    ...(updates.allergens || existingDish.allergens || []),
                    ...computed.allergens.filter((al) => ALLERGEN_CODES.includes(al))
                ])];
            }
        }
        if (effectiveSourceMode !== 'auto_from_ingredients') {
            const hasFullMacros =
                (updates.protein !== undefined || existingDish.protein > 0) &&
                (updates.fat !== undefined || existingDish.fat > 0) &&
                (updates.carbs !== undefined || existingDish.carbs > 0);
            assertPlausibleSchoolDishNutrition({
                calories: updates.calories ?? existingDish.calories ?? 0,
                protein: updates.protein ?? existingDish.protein ?? 0,
                fat: updates.fat ?? existingDish.fat ?? 0,
                carbs: updates.carbs ?? existingDish.carbs ?? 0,
                servingSizeGram: updates.servingSizeGram ?? existingDish.servingSizeGram ?? 100,
                hasFullMacros
            });
        }
        const recomputedProfile = enrichDishScientificProfile(
            { ...existingDish, ...updates },
            { recomputeDerived: !Array.isArray(req.body.incompatibilities) }
        );
        const ageSafetyWarnings = assessDishAgeSafety(recomputedProfile, updates.ageGroup ?? existingDish.ageGroup);
        updates.primaryProteinGroup = recomputedProfile.primaryProteinGroup;
        updates.foodSafetyTags = recomputedProfile.foodSafetyTags;
        if (req.body.micronutrientHighlights === undefined) {
            updates.micronutrientHighlights = recomputedProfile.micronutrientHighlights;
        }
        if (req.body.incompatibilities === undefined) {
            updates.incompatibilities = recomputedProfile.incompatibilities;
        }

        const dish = await Dish.findOneAndUpdate(
            { _id: req.params.id, ...buildTenantFilter(req), isSystemTemplate: { $ne: true } },
            updates,
            { returnDocument: 'after', runValidators: true }
        );
        if (!dish) return res.status(404).json({ message: 'Không tìm thấy món ăn' });
        res.json({ success: true, message: 'Cập nhật món ăn thành công', ageSafetyWarnings, data: enrichDishScientificProfile(dish.toObject()) });
    } catch (err) {
        if (err?.code === 11000) {
            return res.status(409).json({ message: 'Tên món ăn bị trùng trong danh mục của trường' });
        }
        res.status(err.statusCode || 400).json({ message: err.message || 'Không thể cập nhật món ăn' });
    }
};

/**
 * Nhân bản 1 Món ăn từ Kho Chuẩn Hoa Nắng sang Món riêng của trường (`isSystemTemplate: false`)
 * để Bếp trưởng tự do điều chỉnh định lượng/gia vị riêng mà không ảnh hưởng các trường khác.
 */
const cloneSystemDishToSchool = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID món ăn gốc không hợp lệ' });
        }
        const sourceDish = await Dish.findOne({
            _id: req.params.id,
            ...buildSharedOrTenantDishFilter(req),
            status: 'active'
        }).lean();
        if (!sourceDish) {
            return res.status(404).json({ message: 'Không tìm thấy món ăn gốc để nhân bản' });
        }

        const tenantId = resolveReqTenantId(req);
        const tenantFilter = buildTenantFilter(req);
        const body = req.body || {};

        let desiredName = String(body.name !== undefined ? body.name : `${sourceDish.name} (Riêng của trường)`).trim();
        if (!desiredName) {
            return res.status(422).json({ message: 'Tên món ăn riêng của trường không được để trống' });
        }
        let suffix = 2;
        while (await Dish.exists({ ...tenantFilter, isSystemTemplate: { $ne: true }, name: desiredName })) {
            desiredName = `${String(body.name || sourceDish.name).trim()} (Riêng trường #${suffix})`;
            suffix += 1;
        }

        let ingredients = sourceDish.ingredients || [];
        let calories = Math.round(parseNonNegativeNumber(body.calories, 'Năng lượng (Kcal)', sourceDish.calories));
        let protein = roundMacro(parseNonNegativeNumber(body.protein, 'Chất đạm (Protein)', sourceDish.protein));
        let fat = roundMacro(parseNonNegativeNumber(body.fat, 'Chất béo (Lipid)', sourceDish.fat));
        let carbs = roundMacro(parseNonNegativeNumber(body.carbs, 'Chất bột đường (Glucid)', sourceDish.carbs));
        let servingSizeGram = Math.max(1, Math.round(parseNonNegativeNumber(body.servingSizeGram, 'Khối lượng 1 suất', sourceDish.servingSizeGram || 100)));
        let allergens = Array.isArray(body.allergens)
            ? [...new Set(body.allergens.map(normalizeAllergen).filter((al) => ALLERGEN_CODES.includes(al)))]
            : (sourceDish.allergens || []);

        const effectiveSourceMode = body.nutritionSourceMode || sourceDish.nutritionSourceMode || 'auto_from_ingredients';
        if (Array.isArray(body.ingredients)) {
            const computed = await validateDishIngredients(body.ingredients, req);
            ingredients = computed.ingredients;
            if (effectiveSourceMode === 'auto_from_ingredients' && computed.ingredients.length > 0) {
                calories = computed.totals.calories;
                protein = computed.totals.protein;
                fat = computed.totals.fat;
                carbs = computed.totals.carbs;
                if (body.servingSizeGram === undefined) servingSizeGram = computed.totals.servingSizeGram;
                allergens = [...new Set([...allergens, ...computed.allergens.filter((al) => ALLERGEN_CODES.includes(al))])];
            }
        }

        const enrichedClone = enrichDishScientificProfile(
            {
                ...sourceDish,
                ...body,
                name: desiredName,
                calories,
                protein,
                fat,
                carbs,
                allergens,
                ingredients
            },
            { recomputeDerived: true }
        );

        const cloned = await Dish.create({
            tenantId,
            isSystemTemplate: false,
            sourceTemplateId: sourceDish._id,
            name: desiredName,
            category: body.category || sourceDish.category,
            ageGroup: Array.isArray(body.ageGroup) && body.ageGroup.length ? body.ageGroup : sourceDish.ageGroup,
            calories,
            protein,
            fat,
            carbs,
            servingSizeGram,
            allergens,
            ingredients,
            nutritionSourceMode: effectiveSourceMode,
            nutritionQualityNote: body.nutritionQualityNote !== undefined ? String(body.nutritionQualityNote).trim() : (sourceDish.nutritionQualityNote || ''),
            recipe: body.recipe !== undefined ? String(body.recipe).trim() : (sourceDish.recipe || ''),
            prepInstructions: enrichedClone.prepInstructions,
            cookingSteps: enrichedClone.cookingSteps,
            textureByAge: enrichedClone.textureByAge,
            sampleRetentionRule: enrichedClone.sampleRetentionRule,
            primaryProteinGroup: enrichedClone.primaryProteinGroup,
            suitableDietModes: enrichedClone.suitableDietModes,
            micronutrientHighlights: enrichedClone.micronutrientHighlights,
            foodSafetyTags: enrichedClone.foodSafetyTags,
            incompatibilities: enrichedClone.incompatibilities,
            foodSafetyNote: enrichedClone.foodSafetyNote,
            status: 'active'
        });

        return res.status(201).json({
            success: true,
            message: `Đã nhân bản thành món riêng của trường: "${cloned.name}"`,
            data: cloned
        });
    } catch (err) {
        if (err?.code === 11000) {
            return res.status(409).json({ message: 'Tên món ăn riêng của trường vừa bị trùng, vui lòng thử lưu lại' });
        }
        return res.status(err.statusCode || 400).json({ message: err.message || 'Không thể nhân bản món ăn sang danh mục trường' });
    }
};

const buildDishMenuRefOrConditions = (id) => [
    { 'days.breakfast.dishId': id },
    { 'days.morningSnack.dishId': id },
    { 'days.afternoonSnack.dishId': id },
    { 'days.dinner.dishId': id },
    { 'days.breakfast.items.dishId': id },
    { 'days.morningSnack.items.dishId': id },
    { 'days.afternoonSnack.items.dishId': id },
    { 'days.dinner.items.dishId': id },
    { 'days.lunch.mainDish.dishId': id },
    { 'days.lunch.stirFryDish.dishId': id },
    { 'days.lunch.soupDish.dishId': id },
    { 'days.lunch.dessert.dishId': id },
    { 'days.lunch.mainDishes.dishId': id },
    { 'days.lunch.stirFryDishes.dishId': id },
    { 'days.lunch.soupDishes.dishId': id },
    { 'days.lunch.desserts.dishId': id },
    { 'allergySubstitutions.dishId': id },
    { 'allergySubstitutions.replacementDishId': id },
    { 'allergyWarnings.dishId': id },
    { 'allergyWarnings.replacementDishId': id }
];

const deleteDish = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID món ăn không hợp lệ' });
        }
        const sysDish = await Dish.exists({ _id: req.params.id, tenantId: null, isSystemTemplate: true });
        if (sysDish) {
            return res.status(403).json({
                message: 'Không thể xóa món ăn thuộc Kho Chuẩn Kindexa dùng chung cho toàn hệ thống.'
            });
        }
        const tenantFilter = buildTenantFilter(req);
        const dish = await Dish.findOne({ _id: req.params.id, ...tenantFilter, isSystemTemplate: { $ne: true } });
        if (!dish) return res.status(404).json({ message: 'Không tìm thấy món ăn' });

        const id = dish._id;
        const todayStart = startOfWorkDate(getWorkDate());
        const dishMenuRefOr = buildDishMenuRefOrConditions(id);

        // Chặn xóa hoặc ngừng món nếu đang nằm trong thực đơn đang mở/chờ duyệt hoặc thực đơn đã công bố còn hiệu lực
        const hasActiveMenuUsage = await Menu.exists({
            ...tenantFilter,
            $and: [
                {
                    $or: [
                        { status: { $in: ['draft', 'pending_approval'] } },
                        { status: 'published', endDate: { $gte: todayStart } }
                    ]
                },
                { $or: dishMenuRefOr }
            ]
        });
        if (hasActiveMenuUsage) {
            return res.status(409).json({
                message: 'Không thể xóa món ăn đang được sử dụng trong thực đơn đang mở, chờ duyệt hoặc đang công bố còn hiệu lực (kể cả khay thay thế dị ứng). Vui lòng thay thế món trong thực đơn trước.'
            });
        }

        const [hasHistoricalMenuUsage, hasMenuIngredientUsage, hasFoodSampleUsage] = await Promise.all([
            Menu.exists({
                ...tenantFilter,
                $or: dishMenuRefOr
            }),
            MenuIngredient.exists({ dishId: id, ...tenantFilter }),
            FoodSample.exists({ dishName: dish.name, ...tenantFilter })
        ]);

        if (hasHistoricalMenuUsage || hasMenuIngredientUsage || hasFoodSampleUsage) {
            dish.status = 'inactive';
            await dish.save();
            return res.json({
                success: true,
                action: 'deactivated',
                message: 'Món đã có lịch sử sử dụng trong thực đơn hoặc sổ lưu mẫu nên được ngừng sử dụng để bảo toàn dữ liệu và cảnh báo dị ứng.'
            });
        }

        await dish.deleteOne();
        res.json({ success: true, action: 'deleted', message: 'Đã xóa món ăn chưa được sử dụng.' });
    } catch (err) {
        res.status(400).json({ message: err.message || 'Không thể xóa món ăn' });
    }
};

const getIngredients = async (req, res) => {
    try {
        const tenantId = resolveReqTenantId(req);
        await normalizeRealKitchenDataForTenant(tenantId);
        const { category, includeStandard } = req.query;
        if (includeStandard === 'true') {
            await ensurePlatformNutritionLibrarySeeded();
        }
        const scopeFilter = includeStandard === 'true'
            ? buildSharedOrTenantIngredientFilter(req)
            : buildTenantFilter(req);
        const query = { status: 'active', ...scopeFilter };
        if (typeof category === 'string' && category.trim()) query.category = category.trim();
        const rawIngredients = await IngredientMaster.find(query).sort({ isSystemStandard: -1, category: 1, name: 1 }).lean();
        const ingredients = rawIngredients.map((ing) => {
            const policy = resolveIngredientStoragePolicy(ing);
            return {
                ...ing,
                storageType: ing.storageType || policy.storageType,
                storageTypeLabelVi: policy.storageTypeLabelVi,
                storageGroup: ing.storageGroup || policy.code,
                storageGroupLabelVi: policy.labelVi,
                maxStorageDays: ing.maxStorageDays || policy.maxStorageDays,
                hardCapDays: policy.hardCapDays,
                recommendedTemp: policy.recommendedTemp,
                defaultStorageLocation: policy.defaultLocation,
                shelfRuleVi: policy.shelfRuleVi,
                legalBasisVi: policy.legalBasisVi
            };
        });
        res.json({ success: true, count: ingredients.length, data: ingredients });
    } catch (err) {
        res.status(500).json({ message: 'Không thể lấy danh sách nguyên liệu' });
    }
};

const createIngredientCode = async (name, req = null) => {
    const normalizedName = String(name || 'NGUYEN_LIEU')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/Đ/g, 'D')
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 24) || 'NGUYEN_LIEU';
    const prefix = `NL_${normalizedName}`;
    let code = prefix;
    let sequence = 2;
    const filter = req ? buildTenantFilter(req) : { tenantId: null };

    while (await IngredientMaster.exists({ code, ...filter })) {
        code = `${prefix}_${sequence}`;
        sequence += 1;
    }
    return code;
};

const createImportBatchNumber = (ingredientId) => {
    const datePart = getWorkDate(new Date()).replaceAll('-', '');
    return `LOT-${datePart}-${String(ingredientId).slice(-5).toUpperCase()}-${String(Date.now()).slice(-6)}`;
};

const createIngredient = async (req, res) => {
    try {
        const { name, category, unit, minStockAlert, description } = req.body;
        const cleanName = String(name || '').trim();
        const cleanCategory = String(category || '').trim();
        const cleanUnit = normalizeIngredientUnitCode(unit);

        if (!cleanName || !cleanCategory || !cleanUnit) {
            return res.status(400).json({ message: 'Vui lòng nhập đầy đủ tên, nhóm và đơn vị tính của nguyên liệu' });
        }
        if (!VALID_INGREDIENT_CATEGORIES.has(cleanCategory)) {
            return res.status(422).json({ message: 'Nhóm nguyên liệu không hợp lệ (chọn: thịt, thủy hải sản, rau củ, trái cây, lương thực khô, sữa, gia vị, khác)' });
        }
        if (!VALID_INGREDIENT_UNITS.has(cleanUnit)) {
            return res.status(422).json({ message: 'Đơn vị tính không hợp lệ (chọn: kg, g, l, ml, cái/quả, hộp, lon, gói)' });
        }
        const parsedAlert = minStockAlert !== undefined && minStockAlert !== '' ? Number(minStockAlert) : 0;
        if (!Number.isFinite(parsedAlert) || parsedAlert < 0) {
            return res.status(422).json({ message: 'Ngưỡng cảnh báo tồn kho không được âm' });
        }

        const requestedGroup = String(req.body?.storageGroup || '').trim();
        const resolvedPolicy = resolveIngredientStoragePolicy({
            name: cleanName,
            category: cleanCategory,
            storageGroup: STORAGE_GROUP_REGULATIONS[requestedGroup] ? requestedGroup : ''
        });
        const customMaxDays = req.body?.maxStorageDays !== undefined && req.body?.maxStorageDays !== ''
            ? Number(req.body.maxStorageDays)
            : resolvedPolicy.maxStorageDays;
        const safeMaxDays = Number.isFinite(customMaxDays) && customMaxDays >= 1
            ? Math.min(Math.round(customMaxDays), resolvedPolicy.hardCapDays || 365)
            : resolvedPolicy.maxStorageDays;

        // Số liệu dinh dưỡng /100g do trường tự khai báo (12 chỉ số), kiểm tra hợp lý + ghi rõ nguồn
        const nutritionInput = parseIngredientNutritionInput(req.body || {});
        const requestedAllergens = Array.isArray(req.body?.allergens)
            ? [...new Set(req.body.allergens.map(normalizeAllergen).filter(Boolean))]
            : [];
        const invalidAllergens = requestedAllergens.filter((al) => !ALLERGEN_CODES.includes(al));
        if (invalidAllergens.length) {
            return res.status(422).json({ message: `Dị nguyên không hợp lệ: ${invalidAllergens.join(', ')}` });
        }
        const suggestedAllergens = suggestAllergensFromName(cleanName);

        const declaredNutrients = Object.keys(nutritionInput);
        const undeclaredNutrientLabels = NUTRIENT_FIELDS.filter(({ key }) => !declaredNutrients.includes(key)).map(({ label }) => label);
        const ingredient = await IngredientMaster.create({
            ...nutritionInput,
            declaredNutrients,
            ...SCHOOL_SELF_DECLARED_SOURCE,
            allergens: [...new Set([...requestedAllergens, ...suggestedAllergens])],
            tenantId: resolveReqTenantId(req),
            isSystemStandard: false,
            name: cleanName,
            code: req.body.code?.trim().toUpperCase() || await createIngredientCode(cleanName, req),
            category: cleanCategory,
            unit: cleanUnit,
            minStockAlert: parsedAlert,
            storageType: resolvedPolicy.storageType,
            storageGroup: resolvedPolicy.code,
            maxStorageDays: safeMaxDays,
            description: String(description || '').trim()
        });
        res.status(201).json({
            success: true,
            message: (suggestedAllergens.length
                ? `Đã thêm nguyên liệu mới (tự gắn dị nguyên theo tên: ${suggestedAllergens.join(', ')} - hãy kiểm tra lại)`
                : 'Đã thêm nguyên liệu mới')
                + (undeclaredNutrientLabels.length
                    ? `. Chưa khai ${undeclaredNutrientLabels.length}/${NUTRIENT_FIELDS.length} chỉ số dinh dưỡng (${undeclaredNutrientLabels.join(', ')}) — đang tính tạm bằng 0, hãy bổ sung.`
                    : ''),
            suggestedAllergens,
            undeclaredNutrients: undeclaredNutrientLabels,
            data: ingredient
        });
    } catch (err) {
        if (err?.code === 11000) {
            return res.status(409).json({ message: 'Mã nguyên liệu này đã tồn tại trong kho' });
        }
        res.status(err.statusCode || 400).json({
            message: toVietnameseValidationMessage(err, 'Dữ liệu nguyên liệu không hợp lệ, vui lòng kiểm tra lại thông tin')
        });
    }
};

const updateIngredient = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID nguyên liệu không hợp lệ' });
        }
        const isSysStandard = await IngredientMaster.exists({
            _id: req.params.id,
            tenantId: null,
            isSystemStandard: true
        });
        if (isSysStandard) {
            return res.status(403).json({
                message: 'Nguyên liệu thuộc Bảng Chuẩn Dinh dưỡng 100g của toàn hệ thống, không thể chỉnh sửa từ cấp trường.'
            });
        }

        const allowedFields = ['name', 'category', 'unit', 'minStockAlert', 'storageGroup', 'maxStorageDays', 'description', 'allergens'];
        const updates = Object.fromEntries(
            allowedFields
                .filter((field) => req.body[field] !== undefined)
                .map((field) => [
                    field,
                    field === 'minStockAlert' || field === 'maxStorageDays' ? Number(req.body[field]) : req.body[field]
                ])
        );
        if (updates.storageGroup !== undefined) {
            const sg = String(updates.storageGroup || '').trim();
            if (sg && !STORAGE_GROUP_REGULATIONS[sg]) {
                return res.status(422).json({ message: 'Nhóm quy chuẩn bảo quản kho không hợp lệ' });
            }
            if (sg && STORAGE_GROUP_REGULATIONS[sg]) {
                updates.storageType = STORAGE_GROUP_REGULATIONS[sg].storageType;
            }
        }
        if (updates.maxStorageDays !== undefined && (!Number.isFinite(updates.maxStorageDays) || updates.maxStorageDays < 1 || updates.maxStorageDays > 365)) {
            return res.status(422).json({ message: 'Định mức ngày lưu kho tối đa phải từ 1 đến 365 ngày' });
        }

        if (updates.name !== undefined) {
            updates.name = String(updates.name).trim();
            if (!updates.name) return res.status(422).json({ message: 'Tên nguyên liệu không được để trống' });
        }
        if (updates.category !== undefined && !VALID_INGREDIENT_CATEGORIES.has(String(updates.category))) {
            return res.status(422).json({ message: 'Nhóm nguyên liệu không hợp lệ' });
        }
        if (updates.unit !== undefined) {
            updates.unit = normalizeIngredientUnitCode(updates.unit);
            if (!VALID_INGREDIENT_UNITS.has(updates.unit)) {
                return res.status(422).json({ message: 'Đơn vị tính nguyên liệu không hợp lệ' });
            }
        }
        if (updates.minStockAlert !== undefined && (!Number.isFinite(updates.minStockAlert) || updates.minStockAlert < 0)) {
            return res.status(400).json({ message: 'Ngưỡng cảnh báo tồn không được âm' });
        }

        const tenantFilter = buildTenantFilter(req);
        const currentIngredient = await IngredientMaster.findOne({
            _id: req.params.id,
            ...tenantFilter,
            isSystemStandard: { $ne: true }
        }).lean();
        if (!currentIngredient) return res.status(404).json({ message: 'Không tìm thấy nguyên liệu' });

        Object.assign(updates, parseIngredientNutritionInput(req.body || {}, currentIngredient));
        if (NUTRIENT_FIELDS.some(({ key }) => key in updates)) {
            Object.assign(updates, SCHOOL_SELF_DECLARED_SOURCE);
            updates.declaredNutrients = [...new Set([
                ...(currentIngredient.declaredNutrients || []),
                ...NUTRIENT_FIELDS.map(({ key }) => key).filter((key) => key in updates)
            ])];
        }
        if (updates.allergens !== undefined) {
            const cleanAllergens = Array.isArray(updates.allergens)
                ? [...new Set(updates.allergens.map(normalizeAllergen).filter(Boolean))]
                : [];
            const invalidAllergens = cleanAllergens.filter((al) => !ALLERGEN_CODES.includes(al));
            if (invalidAllergens.length) {
                return res.status(422).json({ message: `Dị nguyên không hợp lệ: ${invalidAllergens.join(', ')}` });
            }
            updates.allergens = cleanAllergens;
        }

        if (updates.unit !== undefined && updates.unit !== currentIngredient.unit) {
            const [hasLots, hasTx, hasRecipe] = await Promise.all([
                Inventory.exists({ ingredientId: currentIngredient._id, ...tenantFilter }),
                InventoryTransaction.exists({ ingredientId: currentIngredient._id, ...tenantFilter }),
                Dish.exists({ 'ingredients.ingredientId': currentIngredient._id, ...tenantFilter })
            ]);
            if (hasLots || hasTx || hasRecipe) {
                return res.status(409).json({
                    message: 'Không thể đổi đơn vị tính khi nguyên liệu đã có lô hàng tồn kho, lịch sử xuất nhập hoặc công thức món ăn. Hãy tạo mã nguyên liệu mới.'
                });
            }
        }

        const ingredient = await IngredientMaster.findOneAndUpdate(
            { _id: currentIngredient._id, ...tenantFilter, isSystemStandard: { $ne: true } },
            updates,
            { returnDocument: 'after', runValidators: true }
        );
        if (!ingredient) return res.status(404).json({ message: 'Không tìm thấy nguyên liệu' });

        if (updates.name && ingredient.name !== currentIngredient.name) {
            await Promise.all([
                Dish.updateMany(
                    { ...tenantFilter, isSystemTemplate: { $ne: true }, 'ingredients.ingredientId': ingredient._id },
                    { $set: { 'ingredients.$[elem].ingredientName': ingredient.name } },
                    { arrayFilters: [{ 'elem.ingredientId': ingredient._id }] }
                ),
                Inventory.updateMany(
                    { ...tenantFilter, ingredientId: ingredient._id, status: { $in: ['available', 'near_expiry'] } },
                    { $set: { ingredientName: ingredient.name } }
                )
            ]);
        }

        res.json({ success: true, message: 'Đã cập nhật nguyên liệu', data: ingredient });
    } catch (err) {
        if (err?.code === 11000) {
            return res.status(409).json({ message: 'Mã nguyên liệu bị trùng lặp' });
        }
        res.status(err.statusCode || 400).json({
            message: toVietnameseValidationMessage(err, 'Không thể cập nhật nguyên liệu, vui lòng kiểm tra lại dữ liệu')
        });
    }
};

const deleteIngredient = async (req, res) => {
    try {
        assertValidObjectId(req.params.id, 'ID nguyên liệu');
        const isSysStandard = await IngredientMaster.exists({
            _id: req.params.id,
            tenantId: null,
            isSystemStandard: true
        });
        if (isSysStandard) {
            return res.status(403).json({
                message: 'Nguyên liệu thuộc Bảng Chuẩn Dinh dưỡng 100g của toàn hệ thống, không thể xóa từ cấp trường.'
            });
        }
        const tenantFilter = buildTenantFilter(req);
        const ingredient = await IngredientMaster.findOne({
            _id: req.params.id,
            ...tenantFilter,
            isSystemStandard: { $ne: true }
        });
        if (!ingredient) return res.status(404).json({ message: 'Không tìm thấy nguyên liệu' });

        const [hasAvailableStock, usedInActiveDish] = await Promise.all([
            Inventory.exists({
                ...tenantFilter,
                ingredientId: ingredient._id,
                quantity: { $gt: 0 },
                status: { $in: ['available', 'near_expiry'] }
            }),
            Dish.exists({
                ...tenantFilter,
                status: 'active',
                'ingredients.ingredientId': ingredient._id
            })
        ]);
        if (hasAvailableStock || usedInActiveDish) {
            return res.status(409).json({
                message: usedInActiveDish
                    ? 'Không thể xóa nguyên liệu đang nằm trong công thức của món ăn đang hoạt động. Vui lòng cập nhật công thức món ăn trước.'
                    : 'Không thể xóa nguyên liệu khi vẫn còn lô hàng tồn kho khả dụng. Vui lòng xuất dùng hoặc lập biên bản xử lý hết tồn kho trước.'
            });
        }

        const [hasInvHistory, hasTxHistory, hasDishHistory, hasMenuIngHistory] = await Promise.all([
            Inventory.exists({ ingredientId: ingredient._id, ...tenantFilter }),
            InventoryTransaction.exists({ ingredientId: ingredient._id, ...tenantFilter }),
            Dish.exists({ 'ingredients.ingredientId': ingredient._id, ...tenantFilter }),
            MenuIngredient.exists({ ingredientId: ingredient._id, ...tenantFilter })
        ]);

        if (hasInvHistory || hasTxHistory || hasDishHistory || hasMenuIngHistory) {
            ingredient.status = 'inactive';
            await ingredient.save();
            return res.json({
                success: true,
                action: 'deactivated',
                message: 'Nguyên liệu đã có lịch sử gắn với món ăn hoặc sổ kho nên được ngừng sử dụng để bảo toàn dữ liệu truy xuất.'
            });
        }

        await ingredient.deleteOne();
        res.json({ success: true, action: 'deleted', message: 'Đã xóa nguyên liệu chưa phát sinh dữ liệu kho.' });
    } catch (err) {
        res.status(err.statusCode || 400).json({ message: err.message || 'Không thể xóa nguyên liệu' });
    }
};

// ==========================================
// 3. QUẢN LÝ KHO THỰC PHẨM & XUẤT NHẬP
// ==========================================

const getInventoryList = async (req, res) => {
    try {
        await assertNutritionOversightReader(req);
        const tenantFilter = buildTenantFilter(req);
        await normalizeRealKitchenDataForTenant(req.tenantId || req.user?.tenantId || null);
        const resolvedTenantKey = String(req.tenantId || req.user?.tenantId || 'legacy');
        const nowMs = Date.now();
        if (!global.__inventoryStatusSyncAt) global.__inventoryStatusSyncAt = new Map();
        const lastSyncedMs = global.__inventoryStatusSyncAt.get(resolvedTenantKey) || 0;
        if (nowMs - lastSyncedMs >= 5 * 60 * 1000) {
            global.__inventoryStatusSyncAt.set(resolvedTenantKey, nowMs);
            const todayStart = startOfWorkDate(getWorkDate(new Date()));
            const threeDaysLater = new Date(nowMs + NEAR_EXPIRY_WINDOW_MS);
            await Promise.all([
                Inventory.updateMany(
                    { quantity: { $lte: 0 }, status: { $nin: ['disposed', 'depleted'] }, ...tenantFilter },
                    { $set: { status: 'depleted' } }
                ),
                // Cùng quy tắc với calculateLotStatus, theo ngày hiệu lực = mustDisposeDate (trần bảo quản) hoặc HSD nhãn
                Inventory.updateMany(
                    { quantity: { $gt: 0 }, status: { $nin: ['disposed', 'depleted'] }, ...tenantFilter, $expr: { $lt: [EFFECTIVE_EXPIRY_EXPR, todayStart] } },
                    { $set: { status: 'expired' } }
                ),
                Inventory.updateMany(
                    { quantity: { $gt: 0 }, status: 'available', ...tenantFilter, $expr: { $and: [{ $gte: [EFFECTIVE_EXPIRY_EXPR, todayStart] }, { $lte: [EFFECTIVE_EXPIRY_EXPR, threeDaysLater] }] } },
                    { $set: { status: 'near_expiry' } }
                ),
                Inventory.updateMany(
                    { quantity: { $gt: 0 }, status: 'near_expiry', ...tenantFilter, $expr: { $gt: [EFFECTIVE_EXPIRY_EXPR, threeDaysLater] } },
                    { $set: { status: 'available' } }
                )
            ]);
        }
        const todayStart = startOfWorkDate(getWorkDate(new Date()));
        const rawInventories = await Inventory.find(tenantFilter)
            .populate('ingredientId', 'category minStockAlert standardPrice storageType storageGroup maxStorageDays')
            .sort({ expiryDate: 1, createdAt: -1, _id: -1 })
            .limit(500)
            .lean();
        const inventories = rawInventories.map((lot) => {
            const ingRef = lot.ingredientId && typeof lot.ingredientId === 'object'
                ? lot.ingredientId
                : { name: lot.ingredientName };
            const inferredFrozen = lot.storageType === 'frozen' || /tủ đông|kho đông|cấp đông|-18/i.test(String(lot.storageLocation || ''))
                ? 'frozen'
                : '';
            const policy = resolveIngredientStoragePolicy(
                { ...ingRef, name: lot.ingredientName, storageGroup: lot.storageGroup || ingRef.storageGroup, maxStorageDays: lot.maxStorageDays || ingRef.maxStorageDays },
                inferredFrozen
            );
            const compliance = evaluateLotShelfLifeCompliance({
                importedAt: lot.importedAt || lot.createdAt,
                expiryDate: lot.expiryDate,
                policy,
                todayStart
            });
            // Trạng thái hiển thị dùng MỘT quy tắc tại cùng thời điểm (hạn nhãn + trần bảo quản theo nhóm),
            // không lấy trạng thái lưu DB vốn chỉ được cập nhật lệch nhau khi xuất/hoàn hoặc theo chu kỳ 5 phút.
            const isActiveLot = lot.quantity > 0 && !['disposed', 'depleted'].includes(lot.status);
            return {
                ...lot,
                status: isActiveLot ? compliance.computedStatus : lot.status,
                unitLabel: formatNutritionUnitVi(lot.unit, lot.ingredientName),
                storageType: compliance.storageType,
                storageTypeLabelVi: compliance.storageTypeLabelVi,
                storageGroup: compliance.storageGroup,
                storageGroupLabelVi: compliance.storageGroupLabelVi,
                maxStorageDays: compliance.maxStorageDays,
                hardCapDays: compliance.hardCapDays,
                recommendedTemp: lot.recommendedTemp || compliance.recommendedTemp,
                mustDisposeDate: lot.mustDisposeDate || compliance.mustDisposeDate,
                daysRemaining: compliance.daysRemaining,
                mustDisposeNow: lot.status !== 'disposed' && lot.quantity > 0 && compliance.mustDisposeNow,
                disposeDueToday: lot.status !== 'disposed' && lot.quantity > 0 && compliance.disposeDueToday,
                shelfRuleVi: compliance.shelfRuleVi,
                legalBasisVi: compliance.legalBasisVi
            };
        });
        res.json({ success: true, count: inventories.length, data: inventories });
    } catch (err) {
        res.status(500).json({ message: 'Không thể tải tồn kho' });
    }
};

const getTodayStart = () => startOfWorkDate(getWorkDate(new Date()));
const EFFECTIVE_EXPIRY_EXPR = { $ifNull: ['$mustDisposeDate', '$expiryDate'] };

const disposeInventoryLot = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID lô hàng không hợp lệ' });
        }
        const {
            reason,
            disposalReasonCode = 'expired_shelf_life',
            disposalMethod = 'Biến tính & bàn giao thu gom rác hữu cơ/sinh học theo quy định vệ sinh môi trường',
            witnessName = ''
        } = req.body || {};
        if (!String(reason || '').trim()) {
            return res.status(400).json({ message: 'Vui lòng ghi rõ lý do tiêu hủy thực phẩm quá hạn / hư hỏng' });
        }
        const lot = await Inventory.findOne({ _id: req.params.id, ...buildTenantFilter(req) });
        if (!lot) return res.status(404).json({ message: 'Không tìm thấy lô hàng' });
        if (lot.quantity <= 0 || ['depleted', 'disposed'].includes(lot.status)) {
            return res.status(409).json({ message: 'Lô hàng này đã được xử lý tiêu hủy hoặc không còn số lượng tồn' });
        }

        const actorName = req.user.profile?.fullName || req.user.username;
        const cleanReason = String(reason).trim();
        const cleanWitness = String(witnessName || '').trim().slice(0, 120);
        const cleanMethod = String(disposalMethod || '').trim().slice(0, 200);
        const cleanReasonCode = String(disposalReasonCode || 'expired_shelf_life').trim().slice(0, 60);

        const disposedQuantity = lot.quantity;
        lot.quantity = 0;
        lot.status = 'disposed';
        lot.disposedAt = new Date();
        lot.disposedBy = req.user._id;
        lot.disposedByName = actorName;
        lot.disposalReasonCode = cleanReasonCode;
        lot.disposalMethod = cleanMethod;
        lot.disposalWitnessName = cleanWitness;
        await lot.save();

        await InventoryTransaction.create({
            tenantId: req.tenantId || req.user?.tenantId,
            type: 'spoilage',
            ingredientId: lot.ingredientId,
            ingredientName: lot.ingredientName,
            batchNumber: lot.batchNumber,
            quantity: -disposedQuantity,
            unit: lot.unit,
            costPerUnit: lot.costPerUnit || 0,
            totalAmount: -(disposedQuantity * (lot.costPerUnit || 0)),
            supplierId: lot.supplierId,
            supplierName: lot.supplierName,
            storageLocation: lot.storageLocation,
            reason: cleanReason,
            disposalReasonCode: cleanReasonCode,
            disposalMethod: cleanMethod,
            witnessName: cleanWitness,
            performedBy: req.user._id,
            performedByName: actorName
        });
        res.json({
            success: true,
            message: 'Đã lập Biên bản tiêu hủy thực phẩm đúng quy định ATTP và trừ khỏi tồn kho khả dụng.',
            data: lot
        });
    } catch (err) {
        res.status(400).json({ message: err.message || 'Không thể xử lý tiêu hủy lô hàng' });
    }
};

/**
 * Tiêu hủy đồng loạt toàn bộ các lô thực phẩm đã quá hạn sử dụng / quá hạn lưu kho an toàn
 * kèm Biên bản tiêu hủy và chữ ký người chứng kiến (`POST /api/nutrition/inventory/dispose-expired`).
 */
const disposeExpiredInventoryLotsBulk = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req);
        const tenantId = req.tenantId || req.user?.tenantId || null;
        const {
            reason = 'Thực phẩm quá hạn sử dụng / quá định mức ngày lưu kho bếp mầm non',
            disposalReasonCode = 'expired_shelf_life',
            disposalMethod = 'Biến tính & bàn giao thu gom rác hữu cơ/sinh học theo quy định vệ sinh môi trường',
            witnessName = ''
        } = req.body || {};

        const cleanReason = String(reason || '').trim();
        if (!cleanReason) {
            return res.status(400).json({ message: 'Vui lòng nhập nội dung biên bản tiêu hủy thực phẩm quá hạn' });
        }

        const todayStart = getTodayStart();
        const expiredLots = await Inventory.find({
            ...tenantFilter,
            quantity: { $gt: 0 },
            status: { $nin: ['disposed', 'depleted'] },
            $or: [
                { expiryDate: { $lt: todayStart } },
                { mustDisposeDate: { $ne: null, $lt: todayStart } },
                { status: 'expired' }
            ]
        });

        if (!expiredLots.length) {
            return res.status(400).json({ message: 'Hiện không có lô thực phẩm nào quá hạn cần tiêu hủy trong kho.' });
        }

        const actorName = req.user.profile?.fullName || req.user.username;
        const cleanWitness = String(witnessName || '').trim().slice(0, 120);
        const cleanMethod = String(disposalMethod || '').trim().slice(0, 200);
        const cleanReasonCode = String(disposalReasonCode || 'expired_shelf_life').trim().slice(0, 60);
        const now = new Date();

        const invBulkOps = [];
        const txDocs = [];
        for (const lot of expiredLots) {
            const qty = Number(lot.quantity) || 0;
            if (qty <= 0) continue;
            invBulkOps.push({
                updateOne: {
                    filter: { _id: lot._id, ...tenantFilter },
                    update: {
                        $set: {
                            quantity: 0,
                            status: 'disposed',
                            disposedAt: now,
                            disposedBy: req.user._id,
                            disposedByName: actorName,
                            disposalReasonCode: cleanReasonCode,
                            disposalMethod: cleanMethod,
                            disposalWitnessName: cleanWitness
                        }
                    }
                }
            });
            txDocs.push({
                ...(tenantId ? { tenantId } : {}),
                type: 'spoilage',
                ingredientId: lot.ingredientId,
                ingredientName: lot.ingredientName,
                batchNumber: lot.batchNumber,
                quantity: -qty,
                unit: lot.unit,
                costPerUnit: lot.costPerUnit || 0,
                totalAmount: -(qty * (lot.costPerUnit || 0)),
                supplierId: lot.supplierId,
                supplierName: lot.supplierName,
                storageLocation: lot.storageLocation,
                reason: cleanReason,
                disposalReasonCode: cleanReasonCode,
                disposalMethod: cleanMethod,
                witnessName: cleanWitness,
                performedBy: req.user._id,
                performedByName: actorName
            });
        }

        if (invBulkOps.length) {
            await Inventory.bulkWrite(invBulkOps);
        }
        if (txDocs.length) {
            await InventoryTransaction.insertMany(txDocs);
        }

        return res.json({
            success: true,
            disposedCount: invBulkOps.length,
            message: `Đã lập biên bản tiêu hủy an toàn ${invBulkOps.length} lô thực phẩm quá hạn theo Luật ATTP & QĐ 1246/QĐ-BYT.`
        });
    } catch (err) {
        return res.status(500).json({ message: 'Không thể xử lý tiêu hủy đồng loạt các lô quá hạn' });
    }
};

const getStorageRegulationsController = async (_req, res) => {
    res.json({
        success: true,
        data: {
            storageGroups: Object.values(STORAGE_GROUP_REGULATIONS),
            storageTypes: Object.values(STORAGE_TYPE_SUMMARY),
            disposalReasons: DISPOSAL_REASON_OPTIONS,
            disposalMethods: DISPOSAL_METHOD_OPTIONS,
            foodSampleRegulation: FOOD_SAMPLE_REGULATION_1246
        }
    });
};

/**
 * Xây dựng ngữ cảnh người thực hiện giao dịch kho đã xác thực (an toàn cho cả Mongoose Document và plain object),
 * đảm bảo truyền đúng `tenantId` từ `req` mà không bao giờ tin tưởng `req.body.tenantId`.
 */
const buildInventoryActorContext = (req) => {
    const rawUser = typeof req.user?.toObject === 'function' ? req.user.toObject() : (req.user || {});
    return {
        ...rawUser,
        _id: req.user?._id || rawUser._id,
        username: req.user?.username || rawUser.username,
        role: req.user?.role || rawUser.role,
        profile: req.user?.profile || rawUser.profile,
        tenantId: req.tenantId || req.user?.tenantId || null
    };
};

/**
 * Chuẩn hóa phản hồi lỗi giao dịch kho, không để lọt thông điệp DB thô ra HTTP 400.
 */
const sendInventoryOperationError = (res, err, fallbackMessage) => {
    if (err?.code === 11000) {
        return res.status(409).json({
            message: 'Dữ liệu lô hàng hoặc giao dịch kho bị trùng lặp, vui lòng tải lại và kiểm tra.'
        });
    }
    if (err?.name === 'ValidationError') {
        const firstMsg = Object.values(err.errors || {})[0]?.message;
        return res.status(422).json({
            message: firstMsg || 'Dữ liệu giao dịch kho không đúng định dạng quy định.'
        });
    }
    if (err?.name === 'CastError') {
        return res.status(400).json({
            message: 'Định dạng mã định danh hoặc dữ liệu kho không hợp lệ.'
        });
    }
    if (Number.isInteger(err?.statusCode)) {
        return res.status(err.statusCode).json({
            message: err.message || fallbackMessage,
            ...(typeof err.code === 'string' ? { code: err.code } : {})
        });
    }
    return res.status(500).json({ message: fallbackMessage });
};

const returnUnusedFood = async (req, res) => {
    try {
        const result = await returnUnusedInventory(req.params.id, req.body || {}, buildInventoryActorContext(req));
        res.json({
            success: true,
            message: result.returnAdvisory
                ? `Đã cộng lại vào tồn kho. ${result.returnAdvisory}`
                : 'Đã cộng lại lượng nguyên liệu chưa sử dụng vào tồn kho.',
            returnAdvisory: result.returnAdvisory,
            data: result.inventory,
            transaction: result.transaction
        });
    } catch (err) {
        return sendInventoryOperationError(res, err, 'Không thể hoàn trả nguyên liệu, vui lòng thử lại sau.');
    }
};

const reconcileInventoryLot = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID lô hàng không hợp lệ' });
        }
        const actualQuantity = Number(req.body?.actualQuantity);
        if (!Number.isFinite(actualQuantity) || actualQuantity < 0) {
            return res.status(400).json({ message: 'Số lượng kiểm kê thực tế phải là số không âm' });
        }
        const lot = await Inventory.findOne({ _id: req.params.id, ...buildTenantFilter(req) });
        if (!lot) return res.status(404).json({ message: 'Không tìm thấy lô hàng' });
        if (lot.status === 'disposed') return res.status(422).json({ message: 'Lô hàng đã xử lý hủy, không thể kiểm kê lại' });
        if (actualQuantity > 0 && lot.expiryDate < getTodayStart()) {
            return res.status(422).json({ message: 'Lô hàng đã hết hạn không được ghi nhận tồn khả dụng; hãy xử lý hủy.' });
        }

        const systemQuantity = lot.quantity;
        const difference = actualQuantity - systemQuantity;
        lot.quantity = actualQuantity;
        lot.status = actualQuantity === 0 ? 'depleted' : 'available';
        await lot.save();
        const reconciliation = await InventoryReconciliation.create({
            tenantId: req.tenantId || req.user?.tenantId,
            inventoryId: lot._id,
            ingredientId: lot.ingredientId,
            ingredientName: lot.ingredientName,
            batchNumber: lot.batchNumber,
            systemQuantity,
            actualQuantity,
            difference,
            unit: lot.unit,
            notes: String(req.body.notes || '').trim(),
            countedBy: req.user._id,
            countedByName: req.user.profile?.fullName || req.user.username
        });
        if (difference !== 0) {
            await InventoryTransaction.create({
                tenantId: req.tenantId || req.user?.tenantId,
                type: 'adjustment', ingredientId: lot.ingredientId, ingredientName: lot.ingredientName,
                batchNumber: lot.batchNumber, quantity: difference, unit: lot.unit,
                costPerUnit: lot.costPerUnit || 0, totalAmount: difference * (lot.costPerUnit || 0),
                reason: `Kiểm kê: ${String(req.body.notes || 'Điều chỉnh theo số thực tế').trim()}`,
                performedBy: req.user._id, performedByName: req.user.profile?.fullName || req.user.username
            });
        }
        res.json({ success: true, message: 'Đã ghi nhận kiểm kê và điều chỉnh tồn kho.', data: reconciliation });
    } catch (err) {
        res.status(400).json({ message: err.message || 'Không thể kiểm kê lô hàng' });
    }
};

const getInventoryReconciliations = async (req, res) => {
    try {
        const records = await InventoryReconciliation.find(buildTenantFilter(req)).sort({ createdAt: -1 }).limit(100).lean();
        res.json({ success: true, count: records.length, data: records });
    } catch (err) {
        res.status(500).json({ message: 'Không thể tải lịch sử kiểm kê' });
    }
};

const HIGH_RISK_VSATTP_CATEGORIES = new Set([
    'meat',
    'seafood',
    'egg',
    'milk',
    'dairy',
    'fresh',
    'vegetable'
]);

const HIGH_RISK_VSATTP_NAME_PATTERN = /trứng|sữa|thịt|cá|tôm|cua|mực|ngao|nghêu|hải sản|rau|đậu phụ/i;

/**
 * Kiểm tra bắt buộc số suất đã nấu phải là số nguyên dương (> 0) — chặn lưu 0 suất hoặc số âm (DB-03).
 *
 * @param {unknown} rawValue - Giá trị số suất nấu gửi từ client
 * @returns {number} Số suất hợp lệ (> 0)
 */
const assertPositiveCookedCount = (rawValue) => {
    const parsed = Number(rawValue);
    if (rawValue === '' || rawValue === null || rawValue === undefined || !Number.isFinite(parsed) || !Number.isSafeInteger(parsed) || parsed <= 0) {
        const err = new Error('Số suất đã nấu phải lớn hơn 0.');
        err.statusCode = 422;
        throw err;
    }
    return parsed;
};

const importStock = async (req, res) => {
    try {
        const tenantId = req.tenantId || req.user?.tenantId || null;
        const body = req.body || {};
        const rawSupplierId = body.supplierId !== undefined && body.supplierId !== null
            ? String(body.supplierId).trim()
            : '';

        // Chặn lách lựa chọn '__manual__' (NCC lẻ không có hồ sơ VSATTP) gửi thẳng lên API (DB-06 & DB-12)
        if (rawSupplierId === '__manual__') {
            return res.status(422).json({
                code: 'SUPPLIER_VSATTP_REQUIRED',
                message: 'Theo Quyết định 1246/QĐ-BYT & Luật ATTP: Không được phép nhập nhà cung cấp lẻ không có Giấy chứng nhận VSATTP. Vui lòng chọn Đối tác Nhà cung cấp còn hạn VSATTP.'
            });
        }

        const parsedQty = Number(body.quantity);
        if (!rawSupplierId && Number.isFinite(parsedQty) && parsedQty > 0 && isValidObjectId(body.ingredientId)) {
            const ingDoc = await IngredientMaster.findOne({
                _id: body.ingredientId,
                ...buildSharedOrTenantIngredientFilter(req)
            })
                .select('name category storageType storageGroup maxStorageDays')
                .lean();

            if (ingDoc) {
                const inferredMode = body.storageMode
                    || (/tủ đông|kho đông|cấp đông|-18/i.test(String(body.storageLocation || '')) ? 'frozen' : '');
                const policy = resolveIngredientStoragePolicy(ingDoc, inferredMode);
                const isHighRiskFood =
                    policy.storageType === 'fresh'
                    || HIGH_RISK_VSATTP_CATEGORIES.has(String(ingDoc.category || '').toLowerCase())
                    || HIGH_RISK_VSATTP_NAME_PATTERN.test(String(ingDoc.name || ''));

                if (isHighRiskFood) {
                    const hasRegisteredSuppliers = Boolean(await Supplier.exists(buildTenantFilter(req)));
                    if (policy.storageType === 'fresh' || hasRegisteredSuppliers) {
                        return res.status(422).json({
                            code: 'SUPPLIER_VSATTP_REQUIRED',
                            message: `Theo Quyết định 1246/QĐ-BYT & Luật ATTP 55/2010/QH12: Nhóm thực phẩm tươi sống / rủi ro cao ("${ingDoc.name}") bắt buộc phải chọn Đối tác Nhà cung cấp có Giấy chứng nhận VSATTP còn hiệu lực (không được nhập NCC lẻ tự do).`
                        });
                    }
                }
            }
        }

        const { tenantId: _untrustedBodyTenantId, ...safeImportBody } = body;
        const result = await importInventory(
            { ...safeImportBody, supplierId: rawSupplierId || undefined },
            buildInventoryActorContext(req),
            createImportBatchNumber
        );
        res.status(201).json({ success: true, message: 'Đã nhập kho thành công', data: result.inventory, transaction: result.transaction });
    } catch (err) {
        return sendInventoryOperationError(res, err, 'Không thể xử lý nhập kho thực phẩm, vui lòng thử lại sau.');
    }
};

/**
 * Tự động gửi thông báo chuông cảnh báo tồn kho (chống trùng lặp mỗi ngày theo `deduplicationKey`)
 * tới Trưởng/Phó bếp (`chef`), Hiệu trưởng (`principal`), Kế toán (`accountant`) và Quản trị trường (`admin`).
 */
const dispatchAutoInventoryNotifications = async (alerts, req) => {
    try {
        const urgentCount =
            (alerts.depletedAlerts?.length || 0)
            + (alerts.lowStockAlerts?.length || 0)
            + (alerts.expiredItems?.length || 0)
            + (alerts.expiringItems?.length || 0);
        if (urgentCount === 0) return;

        const tenantFilter = buildTenantFilter(req);
        const tenantId = req.tenantId || req.user?.tenantId || null;
        const todayKey = getWorkDate(new Date());

        const recipients = await User.find({
            ...tenantFilter,
            status: 'active',
            role: { $in: ['admin', 'principal', 'accountant', 'chef'] }
        }).select('_id role').lean();
        if (!recipients.length) return;

        const lowNames = [
            ...(alerts.depletedAlerts || []).map((i) => `${i.name} (đã hết)`),
            ...(alerts.lowStockAlerts || []).map((i) => `${i.name} (còn ${i.currentStock} ${i.unitVi || i.unit})`)
        ].slice(0, 4);

        const expiryNames = [
            ...(alerts.expiredItems || []).map((i) => `${i.ingredientName} (quá hạn)`),
            ...(alerts.expiringItems || []).map((i) => `${i.ingredientName} (cận hạn)`)
        ].slice(0, 3);

        const detailParts = [];
        if (lowNames.length) detailParts.push(`Sắp hết / Cạn kho: ${lowNames.join(', ')}`);
        if (expiryNames.length) detailParts.push(`Hạn dùng: ${expiryNames.join(', ')}`);

        const docs = recipients.map((u) => ({
            ...(tenantId ? { tenantId } : {}),
            recipientId: u._id,
            title: `Cảnh báo Kho Bếp bán trú (${urgentCount} mặt hàng cần xử lý)`,
            message: `${detailParts.join(' · ')}. Vui lòng kiểm tra kho và lên phương án nhập bổ sung kịp thời.`,
            type: 'nutrition',
            link: u.role === 'accountant' ? '/accounting/expenses' : '/nutrition?tab=inventory',
            deduplicationKey: `inv-auto:${String(tenantId || 'default')}:${todayKey}:${String(u._id)}`
        }));

        await Notification.insertMany(docs, { ordered: false }).catch(() => {});
    } catch {
        // Không làm gián đoạn luồng đọc/xuất kho nếu gửi thông báo phụ gặp lỗi
    }
};

const exportStock = async (req, res) => {
    try {
        const { tenantId: _untrustedBodyTenantId, ...safeExportBody } = req.body || {};
        const transaction = await exportInventoryFEFO(safeExportBody, buildInventoryActorContext(req));
        const unitVi = formatNutritionUnitVi(transaction.unit, transaction.ingredientName);

        // Kiểm tra tồn kho ngay sau khi xuất để tự động báo động nếu chạm ngưỡng sắp hết
        fetchInventoryAlerts(req.tenantId || req.user?.tenantId)
            .then((alerts) => dispatchAutoInventoryNotifications(alerts, req))
            .catch(() => {});

        res.json({
            success: true,
            message: `Đã xuất kho ${transaction.quantity} ${unitVi} ${transaction.ingredientName}`,
            data: transaction
        });
    } catch (err) {
        return sendInventoryOperationError(res, err, 'Không thể xử lý xuất kho thực phẩm, vui lòng thử lại sau.');
    }
};

const getInventoryAlertsController = async (req, res) => {
    try {
        await assertNutritionOversightReader(req);
        const tenantId = req.tenantId || req.user?.tenantId;
        await normalizeRealKitchenDataForTenant(tenantId);
        const alerts = await fetchInventoryAlerts(tenantId);
        void dispatchAutoInventoryNotifications(alerts, req);
        res.json({ success: true, data: alerts });
    } catch (err) {
        res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Lỗi tải cảnh báo tồn kho' });
    }
};

/**
 * Nút 1 chạm "Báo sắp hết & Đề xuất nhập bổ sung khẩn":
 * - Tự động lập phiếu `KitchenRequest` (`ingredient_purchase`, mức ưu tiên cao) cho các mặt hàng sắp hết / cạn kho.
 * - Bắn thông báo tức thời tới Hiệu trưởng (`principal`), Kế toán (`accountant`), Quản trị trường (`admin`) và Trưởng bếp (`chef`).
 */
const reportInventoryShortageController = async (req, res) => {
    try {
        await assertNutritionOversightReader(req);
        const tenantId = req.tenantId || req.user?.tenantId || null;
        const tenantFilter = buildTenantFilter(req);
        const { ingredientIds } = req.body || {};
        const cleanNote = typeof req.body?.note === 'string' ? req.body.note.trim() : '';

        const alerts = await fetchInventoryAlerts(tenantId);
        const idSet = Array.isArray(ingredientIds) && ingredientIds.length > 0
            ? new Set(ingredientIds.map(String))
            : null;

        const targetItems = (alerts.stockLevels || []).filter((item) => {
            if (idSet) return idSet.has(String(item.ingredientId));
            return item.tier === 'critical' || item.tier === 'warning';
        });

        if (!targetItems.length) {
            return res.status(400).json({
                message: 'Hiện tất cả mặt hàng trong kho đều đang đủ dùng hoặc dồi dào, chưa có mặt hàng nào chạm ngưỡng sắp hết.'
            });
        }

        const requestItems = targetItems.map((it) => {
            const qty = Number(it.recommendedOrderQty) > 0 ? Number(it.recommendedOrderQty) : Math.max(Number(it.minStockAlert) || 5, 5);
            const price = Number(it.standardPrice) || 0;
            return {
                name: `${it.name} (Tồn hiện tại: ${it.currentStock} ${it.unitVi})`,
                quantity: qty,
                unit: it.unitVi || formatNutritionUnitVi(it.unit, it.name),
                estimatedCost: Math.round(qty * price)
            };
        });

        const totalEstimatedCost = requestItems.reduce((sum, x) => sum + (x.estimatedCost || 0), 0);
        const actorName = getActorName(req.user);
        const requestCode = `NK-${getWorkDate(new Date()).replaceAll('-', '')}-${String(Date.now()).slice(-4)}`;
        const title = cleanNote
            ? `Đề xuất nhập bổ sung thực phẩm: ${cleanNote.slice(0, 160)}`
            : `Báo cáo thực phẩm sắp hết & Đề xuất nhập kho khẩn (${targetItems.length} mặt hàng)`;

        const createdRequest = await KitchenRequest.create({
            tenantId,
            requestCode,
            requestType: 'ingredient_purchase',
            title,
            requestedBy: req.user._id,
            requestedByName: actorName,
            items: requestItems,
            totalEstimatedCost,
            priority: 'high',
            neededByDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
            status: 'pending'
        });

        const recipients = await User.find({
            ...tenantFilter,
            status: 'active',
            role: { $in: ['admin', 'principal', 'accountant', 'chef'] }
        }).select('_id role').lean();

        const itemBrief = targetItems
            .slice(0, 5)
            .map((i) => `${i.name} (còn ${i.currentStock} ${i.unitVi})`)
            .join(', ');

        if (recipients.length > 0) {
            await Notification.insertMany(
                recipients.map((u) => ({
                    ...(tenantId ? { tenantId } : {}),
                    recipientId: u._id,
                    createdBy: req.user._id,
                    title: `Đề xuất nhập kho thực phẩm khẩn (${requestCode})`,
                    message: `${actorName} vừa gửi cảnh báo thực phẩm sắp hết / cạn kho (${itemBrief}) và lập phiếu đề xuất mua bổ sung để Ban Giám hiệu & Kế toán phê duyệt ngay.`,
                    type: 'nutrition',
                    link: u.role === 'accountant' ? '/accounting/expenses' : '/nutrition?tab=inventory'
                })),
                { ordered: false }
            ).catch(() => {});
        }

        return res.status(201).json({
            success: true,
            message: `Đã gửi cảnh báo khẩn và lập phiếu đề xuất nhập bổ sung (${requestCode}) tới Hiệu trưởng, Kế toán và Quản trị trường!`,
            data: createdRequest,
            notifiedCount: recipients.length
        });
    } catch (err) {
        return res.status(err.statusCode || 500).json({ message: err.message || 'Không thể gửi báo cáo cảnh báo tồn kho' });
    }
};

const normalizeKitchenRealDataController = async (req, res) => {
    try {
        const tenantId = req.tenantId || req.user?.tenantId || null;
        const result = await normalizeRealKitchenDataForTenant(tenantId, true);
        return res.json({
            success: true,
            message: 'Đã chuẩn hóa dữ liệu thực phẩm, tên món ăn và đơn vị tính tiếng Việt.',
            data: result
        });
    } catch (err) {
        return res.status(500).json({ message: err.message || 'Không thể chuẩn hóa dữ liệu bếp ăn' });
    }
};

const getTransactions = async (req, res) => {
    try {
        await assertNutritionOversightReader(req);
        const { type, startDate, endDate } = req.query;
        const query = { ...buildTenantFilter(req) };
        if (typeof type === 'string' && type.trim()) query.type = type.trim();
        if (startDate || endDate) {
            const rangeStart = startDate || endDate;
            const rangeEnd = endDate || startDate;
            if (!isValidWorkDate(rangeStart) || !isValidWorkDate(rangeEnd) || rangeStart > rangeEnd) {
                return res.status(400).json({ message: 'Khoảng ngày tra cứu không hợp lệ' });
            }
            query.createdAt = {
                $gte: startOfWorkDate(rangeStart),
                $lt: startOfWorkDate(addWorkDays(rangeEnd, 1))
            };
        }
        const transactions = await InventoryTransaction.find(query).sort({ createdAt: -1 }).limit(100).lean();
        res.json({ success: true, count: transactions.length, data: transactions, range: { startDate: startDate || null, endDate: endDate || null } });
    } catch (err) {
        res.status(500).json({ message: 'Không thể lấy lịch sử kho' });
    }
};

// ==========================================
// 4. NHÀ CUNG CẤP (SUPPLIERS)
// ==========================================

const sanitizeSupplierPayload = (rawBody = {}, isCreate = false) => {
    const { tenantId: _ignoredTenant, _id: _ignoredId, vsattpCompliance: _ignoredCalc, categoryLabelsVi: _ignoredLabels, ...safeBody } = rawBody || {};
    if (safeBody.code !== undefined) {
        safeBody.code = String(safeBody.code || '').trim().toUpperCase();
    }
    if (safeBody.name !== undefined) {
        safeBody.name = String(safeBody.name || '').trim();
    }
    if (safeBody.phone !== undefined) {
        safeBody.phone = String(safeBody.phone || '').trim();
    }
    if (isCreate && (!safeBody.name || !safeBody.code || !safeBody.phone)) {
        const err = new Error('Vui lòng nhập đủ Mã đối tác, Tên nhà cung cấp và Số điện thoại liên hệ');
        err.statusCode = 400;
        throw err;
    }
    if (safeBody.categories !== undefined) {
        const validCats = Object.keys(SUPPLIER_CATEGORY_LABELS_VI);
        const rawCats = Array.isArray(safeBody.categories) ? safeBody.categories.map((c) => String(c || '').trim()) : null;
        const invalidCats = rawCats ? rawCats.filter((c) => !validCats.includes(c)) : ['(không phải danh sách)'];
        if (invalidCats.length) {
            const err = new Error(
                `Nhóm hàng cung ứng không hợp lệ: ${invalidCats.join(', ')}. Chỉ chọn trong: ${Object.values(SUPPLIER_CATEGORY_LABELS_VI).join(', ')}`
            );
            err.statusCode = 422;
            throw err;
        }
        safeBody.categories = [...new Set(rawCats)];
        if (!safeBody.categories.length) {
            const err = new Error('Vui lòng chọn ít nhất 1 nhóm hàng cung ứng cho nhà cung cấp');
            err.statusCode = 422;
            throw err;
        }
    }
    if (safeBody.foodSafetyCert && typeof safeBody.foodSafetyCert === 'object') {
        const cert = { ...safeBody.foodSafetyCert };
        cert.certNumber = String(cert.certNumber || '').trim();
        cert.issuingAuthority = String(cert.issuingAuthority || '').trim();
        cert.issuedDate = cert.issuedDate ? new Date(cert.issuedDate) : null;
        cert.expiryDate = cert.expiryDate ? new Date(cert.expiryDate) : null;
        if (cert.issuedDate && Number.isNaN(cert.issuedDate.getTime())) {
            const err = new Error('Ngày cấp Giấy chứng nhận VSATTP không hợp lệ');
            err.statusCode = 400;
            throw err;
        }
        if (cert.expiryDate && Number.isNaN(cert.expiryDate.getTime())) {
            const err = new Error('Ngày hết hạn Giấy chứng nhận VSATTP không hợp lệ');
            err.statusCode = 400;
            throw err;
        }
        if (cert.issuedDate && cert.expiryDate && cert.issuedDate > cert.expiryDate) {
            const err = new Error('Ngày cấp Giấy chứng nhận VSATTP không được lớn hơn ngày hết hạn');
            err.statusCode = 422;
            throw err;
        }
        // Hiệu lực do máy chủ tính, KHÔNG nhận từ client: còn số GCN, có hạn và chưa quá hạn, không bị thu hồi.
        cert.isRevoked = cert.isRevoked === true || cert.isRevoked === 'true';
        const todayStart = startOfWorkDate(getWorkDate(new Date()));
        cert.isValid = Boolean(!cert.isRevoked && cert.certNumber && cert.expiryDate && cert.expiryDate >= todayStart);
        safeBody.foodSafetyCert = cert;
    }
    return safeBody;
};

const enrichSupplierRecord = (sup) => {
    const vsattpCompliance = evaluateSupplierFoodSafetyCompliance(sup);
    const cert = sup.foodSafetyCert || {};
    return {
        ...sup,
        // Trả hiệu lực tính theo NGÀY HIỆN TẠI (giá trị lưu có thể đã cũ khi GCN hết hạn sau ngày lưu)
        foodSafetyCert: {
            ...cert,
            isRevoked: isSupplierCertRevoked(cert),
            isValid: ['valid', 'expiring_soon'].includes(vsattpCompliance.complianceStatus)
        },
        categoryLabelsVi: (sup.categories || []).map((c) => SUPPLIER_CATEGORY_LABELS_VI[c] || c),
        vsattpCompliance
    };
};

const getSuppliers = async (req, res) => {
    try {
        const suppliers = await Supplier.find(buildTenantFilter(req)).sort({ status: 1, name: 1 }).lean();
        const enriched = suppliers.map(enrichSupplierRecord);
        const summary = {
            total: enriched.length,
            validCount: enriched.filter((s) => s.vsattpCompliance.complianceStatus === 'valid').length,
            expiringSoonCount: enriched.filter((s) => s.vsattpCompliance.complianceStatus === 'expiring_soon').length,
            blockedCount: enriched.filter((s) => !s.vsattpCompliance.isEligibleForImport).length,
            missingCertCount: enriched.filter((s) => s.vsattpCompliance.complianceStatus === 'missing_cert_info').length
        };
        res.json({
            success: true,
            count: enriched.length,
            summary,
            categoryOptions: SUPPLIER_CATEGORY_LABELS_VI,
            data: enriched
        });
    } catch (err) {
        res.status(500).json({ message: 'Không thể lấy danh sách nhà cung cấp' });
    }
};

const createSupplier = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req);
        const safeBody = sanitizeSupplierPayload(req.body, true);
        if (await Supplier.exists({ ...tenantFilter, code: safeBody.code })) {
            return res.status(409).json({ message: 'Mã đối tác nhà cung cấp đã tồn tại trong phạm vi trường' });
        }
        const supplier = await Supplier.create({
            ...safeBody,
            tenantId: req.tenantId || req.user?.tenantId
        });
        res.status(201).json({
            success: true,
            message: 'Đã thêm đối tác nhà cung cấp thực phẩm mới',
            data: enrichSupplierRecord(supplier.toObject())
        });
    } catch (err) {
        if (err?.code === 11000) {
            return res.status(409).json({ message: 'Mã đối tác nhà cung cấp đã tồn tại trong phạm vi trường' });
        }
        res.status(err.statusCode || 400).json({ message: err.message || 'Không thể tạo nhà cung cấp' });
    }
};

const updateSupplier = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'ID nhà cung cấp không hợp lệ' });
        const tenantFilter = buildTenantFilter(req);
        const currentSupplier = await Supplier.findOne({ _id: req.params.id, ...tenantFilter });
        if (!currentSupplier) return res.status(404).json({ message: 'Không tìm thấy nhà cung cấp' });

        const safeBody = sanitizeSupplierPayload(req.body, false);
        if (
            safeBody.code &&
            safeBody.code !== currentSupplier.code &&
            (await Supplier.exists({ ...tenantFilter, code: safeBody.code, _id: { $ne: currentSupplier._id } }))
        ) {
            return res.status(409).json({ message: 'Mã đối tác nhà cung cấp đã tồn tại trong phạm vi trường' });
        }
        const supplier = await Supplier.findOneAndUpdate(
            { _id: currentSupplier._id, ...tenantFilter },
            { $set: safeBody },
            { returnDocument: 'after', runValidators: true }
        );
        if (!supplier) return res.status(404).json({ message: 'Không tìm thấy nhà cung cấp' });

        if (safeBody.name && supplier.name !== currentSupplier.name) {
            await Promise.all([
                PurchaseOrder.updateMany(
                    { ...tenantFilter, supplierId: supplier._id, status: 'ordered' },
                    { $set: { supplierName: supplier.name } }
                ),
                Inventory.updateMany(
                    { ...tenantFilter, supplierId: supplier._id, status: { $in: ['available', 'near_expiry'] } },
                    { $set: { supplierName: supplier.name } }
                )
            ]);
        }

        res.json({
            success: true,
            message: 'Cập nhật đối tác nhà cung cấp thành công',
            data: enrichSupplierRecord(supplier.toObject())
        });
    } catch (err) {
        if (err?.code === 11000) {
            return res.status(409).json({ message: 'Mã đối tác nhà cung cấp đã tồn tại trong phạm vi trường' });
        }
        res.status(err.statusCode || 400).json({ message: err.message || 'Không thể cập nhật nhà cung cấp' });
    }
};

const deleteSupplier = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID nhà cung cấp không hợp lệ' });
        }
        const tenantFilter = buildTenantFilter(req);
        const supplier = await Supplier.findOne({ _id: req.params.id, ...tenantFilter });
        if (!supplier) return res.status(404).json({ message: 'Không tìm thấy nhà cung cấp' });

        const [hasOpenOrder, hasUnpaidDebtOrder, hasActiveKitchenRequest] = await Promise.all([
            PurchaseOrder.exists({
                supplierId: supplier._id,
                status: { $in: ['pending', 'ordered'] },
                ...tenantFilter
            }),
            PurchaseOrder.exists({
                supplierId: supplier._id,
                status: 'delivered',
                totalAmount: { $gt: 0 },
                $expr: { $lt: [{ $ifNull: ['$paidAmount', 0] }, '$totalAmount'] },
                ...tenantFilter
            }),
            KitchenRequest.exists({
                'items.supplierId': supplier._id,
                status: { $in: ['pending', 'approved'] },
                ...tenantFilter
            })
        ]);

        if (hasOpenOrder || hasUnpaidDebtOrder || hasActiveKitchenRequest) {
            const blockerReason = hasOpenOrder
                ? 'đang có đơn đặt hàng chờ giao'
                : hasUnpaidDebtOrder
                    ? 'đang còn đơn hàng đã giao nhưng chưa thanh toán hết công nợ'
                    : 'đang có phiếu đề xuất mua sắm bếp chờ xử lý / chưa hoàn tất';
            return res.status(409).json({
                message: `Không thể xóa hoặc ngừng hợp tác nhà cung cấp "${supplier.name}" vì ${blockerReason}. Vui lòng tất toán hoặc hoàn tất chứng từ trước.`
            });
        }

        const [inInv, inPo, inReq, inDeliv] = await Promise.all([
            Inventory.exists({ supplierId: supplier._id, ...tenantFilter }),
            PurchaseOrder.exists({ supplierId: supplier._id, ...tenantFilter }),
            KitchenRequest.exists({ 'items.supplierId': supplier._id, ...tenantFilter }),
            SupplierDelivery.exists({ supplierId: supplier._id, ...tenantFilter })
        ]);

        if (inInv || inPo || inReq || inDeliv) {
            supplier.status = 'inactive';
            await supplier.save();
            return res.json({
                success: true,
                action: 'deactivated',
                message: 'Nhà cung cấp đã có lịch sử giao hàng/nhập kho nên được chuyển sang Ngừng hợp tác để bảo toàn chứng từ truy xuất.',
                data: supplier
            });
        }

        await supplier.deleteOne();
        return res.json({
            success: true,
            action: 'deleted',
            message: 'Đã xóa nhà cung cấp chưa phát sinh chứng từ.'
        });
    } catch {
        return res.status(500).json({ message: 'Không thể xóa nhà cung cấp lúc này' });
    }
};

// ==========================================
// 5. THIẾT BỊ CHUNG NHÀ BẾP (EQUIPMENT)
// ==========================================

const getEquipments = async (req, res) => {
    try {
        const equipments = await KitchenEquipment.find(buildTenantFilter(req)).sort({ condition: 1, name: 1 }).lean();
        res.json({ success: true, count: equipments.length, data: equipments });
    } catch (err) {
        res.status(500).json({ message: 'Không thể lấy danh sách thiết bị bếp' });
    }
};

const createEquipment = async (req, res) => {
    try {
        const { _id: _ignoreId, tenantId: _ignoreTenant, ...safeBody } = req.body || {};
        if (!String(safeBody.name || '').trim() || !String(safeBody.code || '').trim()) {
            return res.status(400).json({ message: 'Vui lòng nhập đầy đủ Tên thiết bị và Mã thiết bị bếp.' });
        }
        const eq = await KitchenEquipment.create({
            ...safeBody,
            name: String(safeBody.name).trim(),
            code: String(safeBody.code).trim().toUpperCase(),
            tenantId: req.tenantId || req.user?.tenantId
        });
        res.status(201).json({ success: true, message: 'Đã thêm thiết bị nhà bếp mới', data: eq });
    } catch (err) {
        if (err && err.code === 11000) {
            return res.status(409).json({ message: 'Mã thiết bị bếp này đã tồn tại trong danh mục thiết bị của trường.' });
        }
        res.status(err?.statusCode || 400).json({ message: toVietnameseValidationMessage(err, 'Không thể tạo thiết bị bếp') });
    }
};

/**
 * Cập nhật thông tin thiết bị nhà bếp (`PUT /api/nutrition/equipment/:id`).
 * Đảm bảo cách ly dữ liệu theo `tenantId`.
 */
const updateEquipment = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID thiết bị bếp không hợp lệ' });
        }
        const { _id: _ignoreId, tenantId: _ignoreTenant, maintenanceLogs: _ignoreLogs, ...safeBody } = req.body || {};
        if (safeBody.code !== undefined) {
            safeBody.code = String(safeBody.code || '').trim().toUpperCase();
        }
        if (safeBody.name !== undefined) {
            safeBody.name = String(safeBody.name || '').trim();
        }
        const eq = await KitchenEquipment.findOneAndUpdate(
            { _id: req.params.id, ...buildTenantFilter(req) },
            { $set: safeBody },
            { returnDocument: 'after', runValidators: true }
        );
        if (!eq) return res.status(404).json({ message: 'Không tìm thấy thiết bị bếp' });
        res.json({ success: true, message: 'Đã cập nhật thông tin thiết bị bếp', data: eq });
    } catch (err) {
        if (err && err.code === 11000) {
            return res.status(409).json({ message: 'Mã thiết bị bếp này đã tồn tại trong danh mục thiết bị của trường.' });
        }
        res.status(err?.statusCode || 400).json({ message: toVietnameseValidationMessage(err, 'Không thể cập nhật thiết bị bếp') });
    }
};

/**
 * Xóa thiết bị nhà bếp nhập nhầm (`DELETE /api/nutrition/equipment/:id`).
 * Nếu thiết bị đã phát sinh nhật ký bảo trì / vệ sinh thì chặn xóa cứng để bảo toàn hồ sơ VSATTP.
 */
const deleteEquipment = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID thiết bị bếp không hợp lệ' });
        }
        const tenantFilter = buildTenantFilter(req);
        const eq = await KitchenEquipment.findOne({
            _id: req.params.id,
            ...tenantFilter
        });
        if (!eq) return res.status(404).json({ message: 'Không tìm thấy thiết bị bếp' });

        if (Array.isArray(eq.maintenanceLogs) && eq.maintenanceLogs.length > 0) {
            return res.status(409).json({
                message: `Thiết bị "${eq.name}" đã có ${eq.maintenanceLogs.length} lượt ghi nhận vệ sinh / bảo dưỡng nên không thể xóa vĩnh viễn. Vui lòng chuyển trạng thái thiết bị sang Ngừng sử dụng (inactive) để bảo toàn lịch sử bảo trì.`
            });
        }

        await eq.deleteOne();
        return res.json({ success: true, action: 'deleted', message: `Đã xóa thiết bị "${eq.name}" khỏi danh mục bếp.` });
    } catch {
        return res.status(500).json({ message: 'Không thể xóa thiết bị bếp lúc này' });
    }
};

const logEquipmentMaintenance = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID thiết bị bếp không hợp lệ' });
        }
        const { description, cost, technician, notes, newCondition, markSanitizedToday, nextMaintenanceDate } = req.body || {};
        if (!String(description || '').trim()) {
            return res.status(400).json({ message: 'Vui lòng nhập nội dung vệ sinh hoặc bảo dưỡng thiết bị.' });
        }
        const eq = await KitchenEquipment.findOne({ _id: req.params.id, ...buildTenantFilter(req) });
        if (!eq) return res.status(404).json({ message: 'Không tìm thấy thiết bị' });

        const previousNextMaintenanceDate = eq.nextMaintenanceDate || null;
        let resolvedNextMaintenanceDate = previousNextMaintenanceDate;
        if (nextMaintenanceDate) {
            const parsedNext = new Date(nextMaintenanceDate);
            if (Number.isNaN(parsedNext.getTime())) {
                return res.status(400).json({ message: 'Ngày bảo dưỡng kế tiếp không hợp lệ.' });
            }
            resolvedNextMaintenanceDate = parsedNext;
        }
        eq.maintenanceLogs.push({
            maintenanceDate: new Date(),
            description: String(description).trim(),
            cost: Number(cost || 0),
            technician: String(technician || '').trim(),
            notes: String(notes || '').trim(),
            previousNextMaintenanceDate,
            nextMaintenanceDate: resolvedNextMaintenanceDate,
            recordedBy: req.user?._id
        });

        if (newCondition) eq.condition = newCondition;
        if (markSanitizedToday) eq.lastSanitizedDate = new Date();
        // Chỉ đổi hạn kế tiếp khi người dùng nhập ngày mới; không tự dời lịch
        eq.nextMaintenanceDate = resolvedNextMaintenanceDate;
        await eq.save();

        res.json({ success: true, message: 'Đã ghi nhận nhật ký vệ sinh / bảo dưỡng thiết bị', data: eq });
    } catch {
        res.status(400).json({ message: 'Lỗi ghi nhận bảo dưỡng thiết bị' });
    }
};

// ==========================================
// 6. NHÂN VIÊN NHÀ BẾP & VSATTP (STAFF)
// ==========================================

const getKitchenStaffList = async (req, res) => {
    try {
        const staffList = await KitchenStaff.find(buildTenantFilter(req)).sort({ position: 1, fullName: 1 }).lean();
        const nowDate = new Date();
        const data = staffList.map((s) => withKitchenStaffCompliance(s, nowDate));
        res.json({
            success: true,
            count: data.length,
            complianceSummary: {
                eligible: data.filter((s) => s.compliance.isEligibleForDirectFoodHandling).length,
                missingOrExpired: data.filter((s) => !s.compliance.isEligibleForDirectFoodHandling).length,
                expiringSoon: data.filter((s) => s.compliance.foodSafety.status === 'expiring_soon' || s.compliance.healthCheck.status === 'expiring_soon').length
            },
            data
        });
    } catch {
        res.status(500).json({ message: 'Không thể lấy danh sách nhân viên bếp' });
    }
};

const createKitchenStaff = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req);
        const { tenantId: _ignoredTenant, _id: _ignoredId, compliance: _ignoredCompliance, ...safeBody } = req.body || {};
        Object.assign(safeBody, normalizeKitchenStaffCredentials(req.body || {}));
        if (safeBody.userId === '') delete safeBody.userId;
        if (safeBody.userId) {
            if (!isValidObjectId(safeBody.userId) || !(await User.exists({ _id: safeBody.userId, ...tenantFilter }))) {
                return res.status(422).json({ message: 'Tài khoản nhân viên liên kết không hợp lệ hoặc không thuộc cơ sở trường' });
            }
        }
        const staff = await KitchenStaff.create({
            ...safeBody,
            tenantId: req.tenantId || req.user?.tenantId
        });
        res.status(201).json({ success: true, message: 'Đã thêm nhân viên bếp mới', data: withKitchenStaffCompliance(staff) });
    } catch (err) {
        if (err && err.code === 11000) {
            return res.status(409).json({ message: 'Mã thành viên bếp này đã tồn tại trong Tổ Bếp của trường.' });
        }
        res.status(err.statusCode || 400).json({ message: toVietnameseValidationMessage(err, 'Không thể tạo nhân viên bếp') });
    }
};

const updateKitchenStaff = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'ID nhân viên bếp không hợp lệ' });
        const tenantFilter = buildTenantFilter(req);
        const { tenantId: _ignoredTenant, _id: _ignoredId, compliance: _ignoredCompliance, ...safeBody } = req.body || {};
        Object.assign(safeBody, normalizeKitchenStaffCredentials(req.body || {}));
        if (safeBody.userId === '') safeBody.userId = null;
        if (safeBody.userId) {
            if (!isValidObjectId(safeBody.userId) || !(await User.exists({ _id: safeBody.userId, ...tenantFilter }))) {
                return res.status(422).json({ message: 'Tài khoản nhân viên liên kết không hợp lệ hoặc không thuộc cơ sở trường' });
            }
        }
        const staff = await KitchenStaff.findOneAndUpdate(
            { _id: req.params.id, ...tenantFilter },
            { $set: safeBody },
            { returnDocument: 'after', runValidators: true }
        );
        if (!staff) return res.status(404).json({ message: 'Không tìm thấy nhân viên bếp' });
        res.json({ success: true, message: 'Cập nhật nhân viên bếp thành công', data: withKitchenStaffCompliance(staff) });
    } catch (err) {
        if (err && err.code === 11000) {
            return res.status(409).json({ message: 'Mã thành viên bếp này đã tồn tại trong Tổ Bếp của trường.' });
        }
        res.status(err.statusCode || 400).json({ message: toVietnameseValidationMessage(err, 'Không thể cập nhật nhân viên bếp') });
    }
};

/**
 * Xóa bản ghi thành viên Tổ Bếp nhập nhầm hoặc chuyển sang ngừng hoạt động nếu đã đứng tên sổ ATTP (`DELETE /api/nutrition/staff/:id`).
 */
const deleteKitchenStaff = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID nhân viên bếp không hợp lệ' });
        }
        const tenantFilter = buildTenantFilter(req);
        const staff = await KitchenStaff.findOne({
            _id: req.params.id,
            ...tenantFilter
        }).lean();
        if (!staff) return res.status(404).json({ message: 'Không tìm thấy thành viên bếp' });

        const cleanFullName = String(staff.fullName || '').trim();
        const exactNameRegex = cleanFullName ? { $regex: `^${escapeRegex(cleanFullName)}$`, $options: 'i' } : null;

        const sampleOrConditions = [
            ...(staff.userId ? [{ storedBy: staff.userId }, { disposedBy: staff.userId }] : []),
            ...(exactNameRegex
                ? [
                    { storedByName: exactNameRegex },
                    { disposedByName: exactNameRegex },
                    { witnessName: exactNameRegex },
                    { disposeWitnessName: exactNameRegex }
                ]
                : [])
        ];
        const inspectionOrConditions = [
            ...(staff.userId ? [{ inspectorId: staff.userId }, { 'stageHistory.userId': staff.userId }] : []),
            ...(exactNameRegex ? [{ inspectorName: exactNameRegex }] : [])
        ];

        const [inFoodSample, inFoodInspection] = await Promise.all([
            sampleOrConditions.length > 0
                ? FoodSample.exists({ ...tenantFilter, $or: sampleOrConditions })
                : Promise.resolve(null),
            inspectionOrConditions.length > 0
                ? FoodInspection.exists({ ...tenantFilter, $or: inspectionOrConditions })
                : Promise.resolve(null)
        ]);

        if (inFoodSample || inFoodInspection) {
            const deactivated = await KitchenStaff.findOneAndUpdate(
                { _id: staff._id, ...tenantFilter },
                { $set: { status: 'inactive' } },
                { returnDocument: 'after' }
            ).lean();
            return res.json({
                success: true,
                action: 'deactivated',
                message: `Thành viên "${staff.fullName}" đã đứng tên trong Sổ lưu mẫu 24h hoặc Sổ kiểm thực 3 bước nên được chuyển sang Ngừng hoạt động (inactive) để bảo toàn hồ sơ pháp lý QĐ 1246/QĐ-BYT.`,
                data: withKitchenStaffCompliance(deactivated)
            });
        }

        await KitchenStaff.deleteOne({ _id: staff._id, ...tenantFilter });
        return res.json({
            success: true,
            action: 'deleted',
            message: `Đã xóa hồ sơ thành viên "${staff.fullName}" khỏi Tổ Bếp.`
        });
    } catch {
        return res.status(500).json({ message: 'Không thể xóa thành viên bếp lúc này' });
    }
};

/**
 * Đồng bộ tự động nhân sự thuộc Bộ phận Bếp từ Hồ sơ Nhân sự (`Employee`) và Tài khoản (`role: 'chef'`)
 * vào danh sách Tổ Bếp (`POST /api/nutrition/staff/sync-from-hr`).
 * - Cập nhật đồng bộ cả các bản ghi `KitchenStaff` đã tồn tại (họ tên, SĐT, chức vụ, và chuyển `status = 'inactive'`
 *   khi hồ sơ `Employee` đã `resigned` hoặc tài khoản `User` không còn `active`).
 * - Thêm mới các nhân sự bếp đang làm việc chưa có trong Tổ Bếp.
 * // NOTE: Gom truy vấn bằng `Promise.all` và ghi hàng loạt bằng `bulkWrite` / `insertMany` để tránh N+1.
 */
const syncKitchenStaffFromHr = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req);
        const tenantId = req.tenantId || req.user?.tenantId || null;

        // Bước 1: Đọc danh sách Tổ Bếp hiện tại, toàn bộ Nhân sự khối Bếp (kể cả đã nghỉ việc) và toàn bộ Tài khoản role chef
        const [existingStaff, baseKitchenEmployees, baseChefUsers] = await Promise.all([
            KitchenStaff.find(tenantFilter)
                .select('_id userId staffCode fullName phone position status')
                .lean(),
            Employee.find({
                ...tenantFilter,
                $or: [
                    { position: { $in: ['head_chef', 'chef', 'kitchen_helper'] } },
                    { departmentCode: 'KITCHEN' }
                ]
            })
                .select('userId employeeCode fullName phone position departmentCode status')
                .lean(),
            User.find({
                ...tenantFilter,
                role: 'chef'
            })
                .select('_id username role status profile employeeInfo')
                .lean()
        ]);

        // Bổ sung 1 lượt truy vấn gộp ($in) nếu có thành viên Tổ Bếp cũ đã chuyển bộ phận/đổi role để vẫn đồng bộ được trạng thái
        const seenEmpCodes = new Set(baseKitchenEmployees.map((e) => String(e.employeeCode || '').toUpperCase()).filter(Boolean));
        const seenEmpUserIds = new Set(baseKitchenEmployees.map((e) => (e.userId ? String(e.userId) : '')).filter(Boolean));
        const seenUserIds = new Set(baseChefUsers.map((u) => String(u._id)));

        const extraStaffUserIds = existingStaff
            .map((s) => (s.userId ? String(s.userId) : ''))
            .filter((uid) => uid && (!seenEmpUserIds.has(uid) || !seenUserIds.has(uid)));
        const extraEmpLinkedUserIds = baseKitchenEmployees
            .map((e) => (e.userId ? String(e.userId) : ''))
            .filter((uid) => uid && !seenUserIds.has(uid));
        const missingUserIdsToFetch = [...new Set([...extraStaffUserIds, ...extraEmpLinkedUserIds])].filter(
            (uid) => !seenUserIds.has(uid)
        );
        const missingCodesToFetch = existingStaff
            .map((s) => String(s.staffCode || '').toUpperCase())
            .filter((code) => code && !seenEmpCodes.has(code));
        const missingEmpUserIdsToFetch = existingStaff
            .map((s) => (s.userId ? String(s.userId) : ''))
            .filter((uid) => uid && !seenEmpUserIds.has(uid));

        const [extraEmployees, extraUsers] = await Promise.all([
            missingCodesToFetch.length > 0 || missingEmpUserIdsToFetch.length > 0
                ? Employee.find({
                    ...tenantFilter,
                    $or: [
                        ...(missingCodesToFetch.length > 0 ? [{ employeeCode: { $in: missingCodesToFetch } }] : []),
                        ...(missingEmpUserIdsToFetch.length > 0 ? [{ userId: { $in: missingEmpUserIdsToFetch } }] : [])
                    ]
                })
                    .select('userId employeeCode fullName phone position departmentCode status')
                    .lean()
                : Promise.resolve([]),
            missingUserIdsToFetch.length > 0
                ? User.find({
                    ...tenantFilter,
                    _id: { $in: missingUserIdsToFetch }
                })
                    .select('_id username role status profile employeeInfo')
                    .lean()
                : Promise.resolve([])
        ]);

        const allEmployees = [...baseKitchenEmployees, ...extraEmployees];
        const allUsers = [...baseChefUsers, ...extraUsers];

        const empByUserId = new Map();
        const empByCode = new Map();
        for (const emp of allEmployees) {
            if (emp.userId) empByUserId.set(String(emp.userId), emp);
            const code = String(emp.employeeCode || '').trim().toUpperCase();
            if (code) empByCode.set(code, emp);
        }
        const userById = new Map(allUsers.map((u) => [String(u._id), u]));

        let hasHeadChef = existingStaff.some((s) => s.position === 'head_chef' && s.status !== 'inactive' && s.status !== 'resigned');

        const mapHrPosToKitchenPos = (pos, currentKitchenPos = '') => {
            if (pos === 'head_chef') {
                hasHeadChef = true;
                return 'head_chef';
            }
            if (pos === 'chef') {
                if (currentKitchenPos === 'head_chef' || currentKitchenPos === 'sous_chef') {
                    return currentKitchenPos;
                }
                if (!hasHeadChef) {
                    hasHeadChef = true;
                    return 'head_chef';
                }
                return 'sous_chef';
            }
            if (pos === 'cleaner') return 'cleaner';
            if (pos === 'kitchen_helper') return 'prep_cook';
            return currentKitchenPos || 'prep_cook';
        };

        // Bước 2: Cập nhật đồng bộ các bản ghi KitchenStaff đã tồn tại (họ tên, SĐT, chức vụ, trạng thái inactive nếu resigned/inactive)
        const bulkUpdateOps = [];
        const usedUserIds = new Set();
        const usedCodes = new Set();

        for (const staff of existingStaff) {
            const staffUid = staff.userId ? String(staff.userId) : '';
            const staffCode = String(staff.staffCode || '').trim().toUpperCase();
            if (staffUid) usedUserIds.add(staffUid);
            if (staffCode) usedCodes.add(staffCode);

            const matchedEmp = (staffUid && empByUserId.get(staffUid)) || (staffCode && empByCode.get(staffCode)) || null;
            const resolvedUid = staffUid || (matchedEmp?.userId ? String(matchedEmp.userId) : '');
            if (resolvedUid) usedUserIds.add(resolvedUid);
            const matchedUser = resolvedUid ? userById.get(resolvedUid) : null;

            if (!matchedEmp && !matchedUser) continue;

            const nextFullName = String(matchedEmp?.fullName || matchedUser?.profile?.fullName || staff.fullName || '').trim() || staff.fullName;
            const syncedPhone = String(matchedEmp?.phone || matchedUser?.profile?.phone || '').trim();
            const nextPhone = syncedPhone || staff.phone || 'Chưa cập nhật';
            const nextPosition = matchedEmp?.position
                ? mapHrPosToKitchenPos(matchedEmp.position, staff.position)
                : (matchedUser?.employeeInfo?.position
                    ? mapHrPosToKitchenPos(matchedUser.employeeInfo.position, staff.position)
                    : staff.position);

            let nextStatus = staff.status || 'active';
            const isEmpResigned = Boolean(matchedEmp && matchedEmp.status === 'resigned');
            const isUserInactive = Boolean(matchedUser && matchedUser.status !== 'active');
            if (isEmpResigned || isUserInactive) {
                nextStatus = 'inactive';
            } else if (matchedEmp?.status === 'on_leave') {
                nextStatus = 'on_leave';
            } else {
                nextStatus = 'active';
            }

            const setFields = {};
            if (nextFullName !== staff.fullName) setFields.fullName = nextFullName;
            if (nextPhone !== staff.phone) setFields.phone = nextPhone;
            if (nextPosition !== staff.position) setFields.position = nextPosition;
            if (nextStatus !== staff.status) setFields.status = nextStatus;
            if (!staff.userId && matchedEmp?.userId) setFields.userId = matchedEmp.userId;

            if (Object.keys(setFields).length > 0) {
                bulkUpdateOps.push({
                    updateOne: {
                        filter: { _id: staff._id, ...tenantFilter },
                        update: { $set: setFields }
                    }
                });
            }
        }

        if (bulkUpdateOps.length > 0) {
            await KitchenStaff.bulkWrite(bulkUpdateOps, { ordered: false });
        }

        // Bước 3: Thêm mới các nhân sự bếp đang làm việc (chưa resigned & tài khoản nếu có phải đang active)
        const docsToInsert = [];
        let autoSeq = existingStaff.length + 1;

        const allocateUniqueCode = (preferred) => {
            const candidate = String(preferred || '').trim().toUpperCase();
            if (candidate && !usedCodes.has(candidate)) {
                usedCodes.add(candidate);
                return candidate;
            }
            while (usedCodes.has(`BEP-${String(autoSeq).padStart(2, '0')}`)) {
                autoSeq += 1;
            }
            const generated = `BEP-${String(autoSeq).padStart(2, '0')}`;
            usedCodes.add(generated);
            autoSeq += 1;
            return generated;
        };

        for (const emp of baseKitchenEmployees) {
            if (emp.status === 'resigned') continue;
            const uid = emp.userId ? String(emp.userId) : '';
            if (uid) {
                const linkedUsr = userById.get(uid);
                if (linkedUsr && linkedUsr.status !== 'active') continue;
            }
            const empCode = String(emp.employeeCode || '').trim().toUpperCase();
            if ((uid && usedUserIds.has(uid)) || (empCode && usedCodes.has(empCode))) continue;
            if (uid) usedUserIds.add(uid);

            docsToInsert.push({
                ...(tenantId ? { tenantId } : {}),
                ...(emp.userId ? { userId: emp.userId } : {}),
                fullName: emp.fullName || 'Nhân viên Bếp',
                staffCode: allocateUniqueCode(empCode),
                phone: String(emp.phone || '').trim() || 'Chưa cập nhật',
                position: mapHrPosToKitchenPos(emp.position),
                shift: 'full_day',
                status: emp.status === 'on_leave' ? 'on_leave' : 'active'
            });
        }

        // Bước 4: Bổ sung các tài khoản có role `chef` đang active chưa có hồ sơ Employee tương ứng
        for (const usr of baseChefUsers) {
            if (usr.status !== 'active') continue;
            const uid = String(usr._id);
            if (usedUserIds.has(uid)) continue;
            usedUserIds.add(uid);

            const posHint = usr.employeeInfo?.position || 'chef';
            docsToInsert.push({
                ...(tenantId ? { tenantId } : {}),
                userId: usr._id,
                fullName: usr.profile?.fullName || usr.username || 'Cán bộ Bếp',
                staffCode: allocateUniqueCode(''),
                phone: String(usr.profile?.phone || '').trim() || 'Chưa cập nhật',
                position: mapHrPosToKitchenPos(posHint),
                shift: 'full_day',
                status: 'active'
            });
        }

        if (docsToInsert.length > 0) {
            await KitchenStaff.insertMany(docsToInsert, { ordered: false });
        }

        const updatedList = await KitchenStaff.find(tenantFilter).sort({ position: 1, fullName: 1 }).lean();
        return res.json({
            success: true,
            syncedCount: docsToInsert.length,
            updatedCount: bulkUpdateOps.length,
            count: updatedList.length,
            message: docsToInsert.length > 0 || bulkUpdateOps.length > 0
                ? `Đã đồng bộ Tổ Bếp thành công (thêm mới ${docsToInsert.length}, cập nhật ${bulkUpdateOps.length} nhân sự).`
                : 'Tất cả nhân sự bếp và tài khoản Bếp của trường đều đã đồng bộ mới nhất trong Tổ Bếp.',
            data: updatedList.map((s) => withKitchenStaffCompliance(s))
        });
    } catch (err) {
        return res.status(500).json({ message: toVietnameseValidationMessage(err, 'Không thể đồng bộ nhân sự bếp từ hồ sơ trường') });
    }
};

// ==========================================
// 7. LƯU MẪU THỨC ĂN 24H & KIỂM THỰC 3 BƯỚC
// ==========================================

const getFoodSamples = async (req, res) => {
    try {
        await assertNutritionOversightReader(req);
        const tenantFilter = buildTenantFilter(req);
        const query = { ...tenantFilter };
        if (req.query.date && isValidWorkDate(req.query.date)) {
            query.mealDate = {
                $gte: startOfWorkDate(req.query.date),
                $lt: startOfWorkDate(addWorkDays(req.query.date, 1))
            };
        }
        if (req.query.status && ['stored', 'disposed_normal', 'sent_to_lab', 'investigating'].includes(req.query.status)) {
            query.status = req.query.status;
        }
        const targetCampus = resolveEffectiveReadCampus(req);
        const finalSampleQuery = mergeFilterWithCampus(query, buildCampusMongoCondition(targetCampus));
        const samples = await FoodSample.find(finalSampleQuery).sort({ mealDate: -1, createdAt: -1 }).limit(200).lean();
        const nowMs = Date.now();
        let readyToDisposeCount = 0;
        let overdueCount = 0;
        samples.forEach((s) => {
            if (s.status !== 'stored') return;
            const ageHours = (nowMs - new Date(s.storedAt || s.createdAt).getTime()) / (3600 * 1000);
            if (ageHours >= 24) readyToDisposeCount += 1;
            if (ageHours >= 48) overdueCount += 1;
        });
        res.json({
            success: true,
            count: samples.length,
            readyToDisposeCount,
            overdueCount,
            regulation: FOOD_SAMPLE_REGULATION_1246,
            data: samples
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Không thể lấy sổ lưu mẫu thức ăn' });
    }
};

const LIQUID_SAMPLE_PATTERN = /\b(canh|súp|sup|cháo|chao|sữa|sua|nước|nuoc|chè|che|bún|phở|miến|bánh canh)\b/i;

const createFoodSample = async (req, res) => {
    try {
        const {
            sampleCode,
            mealDate,
            mealType,
            dishName,
            dishCategory,
            sampleWeightGram,
            sampleUnit = 'g',
            storageTemperature,
            storageFridge,
            sensoryEvaluation,
            sealCode,
            witnessName,
            servingsCount,
            isSterileContainer = true,
            notes
        } = req.body || {};
        if (typeof sampleCode !== 'string' || typeof dishName !== 'string' || !sampleCode.trim() || !dishName.trim() || !mealDate || !mealType) {
            return res.status(400).json({ message: 'Thiếu thông tin lưu mẫu thức ăn' });
        }
        if (typeof storageFridge !== 'string' || !storageFridge.trim() || storageFridge.trim().length > 100) {
            return res.status(400).json({ message: 'Cần nhập đúng tên tủ thực tế đang lưu mẫu' });
        }
        if (!isValidWorkDate(mealDate) || mealDate !== getWorkDate() || !['breakfast', 'morningSnack', 'lunch', 'afternoonSnack'].includes(mealType)) {
            return res.status(400).json({ message: 'Chỉ ghi mẫu cho bữa ăn trong ngày hiện tại' });
        }
        const amount = Number(sampleWeightGram);
        const temperature = Number(storageTemperature);
        if (!['g', 'ml'].includes(sampleUnit) || !Number.isFinite(amount) || amount < (sampleUnit === 'ml' ? 150 : 100)
            || !Number.isFinite(temperature) || temperature < 2 || temperature > 8) {
            return res.status(400).json({ message: 'Theo Quyết định 1246/QĐ-BYT: Mẫu đặc tối thiểu 100 g, mẫu lỏng tối thiểu 150 ml; nhiệt độ tủ lưu mẫu 2–8°C' });
        }
        if (req.body?.cookedCount !== undefined) {
            assertPositiveCookedCount(req.body.cookedCount);
        }
        if (servingsCount !== undefined && servingsCount !== null && servingsCount !== '') {
            assertPositiveCookedCount(servingsCount);
        }
        if (isSterileContainer === false) {
            return res.status(400).json({ message: 'Dụng cụ chứa mẫu lưu bắt buộc phải có nắp đậy kín và đã tiệt trùng theo QĐ 1246/QĐ-BYT' });
        }

        const writeCampus = assertCampusWriteAccess(req, req.body?.campusCode || req.body?.campus);
        const tenantFilter = buildTenantFilter(req);
        const sampleCampusCond = buildCampusMongoCondition(writeCampus.campus);
        const isScopedWrite = getReqCampusContext(req).isBranchLocked || Boolean(req.body?.campusCode || req.body?.campus);
        const dishes = await expectedDishes(mealDate, req, isScopedWrite ? writeCampus.campus : null);
        const normalizedDishName = dishName.trim().toLocaleLowerCase('vi');
        let isPublishedDishToday = dishes.expected[mealType].some((name) => name.toLocaleLowerCase('vi') === normalizedDishName);

        // Cho phép lấy mẫu trước giờ ăn sáng / trước khi giáo viên hoàn tất điểm danh nếu món nằm trong thực đơn đã công bố của ngày hôm nay (kể cả món thay thế khay dị ứng & cơm trắng ăn kèm)
        if (!isPublishedDishToday) {
            const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date(`${mealDate}T00:00:00.000Z`).getUTCDay()];
            let scopedMenuClassFilter = {};
            if (isScopedWrite) {
                const clsDocs = await Classroom.find(mergeFilterWithCampus({ ...tenantFilter }, sampleCampusCond))
                    .select('_id')
                    .lean();
                scopedMenuClassFilter = { classroomId: { $in: clsDocs.map((c) => c._id) } };
            }
            const publishedTodayMenus = await Menu.find({
                ...tenantFilter,
                ...scopedMenuClassFilter,
                status: 'published',
                startDate: { $lt: startOfWorkDate(addWorkDays(mealDate, 1)) },
                endDate: { $gte: startOfWorkDate(mealDate) }
            }).lean();

            const isStapleAccompaniment = publishedTodayMenus.length > 0
                && /^(cơm trắng|cơm mềm|cơm nát|cháo trắng)$/i.test(dishName.trim());

            if (isStapleAccompaniment) {
                isPublishedDishToday = true;
            } else {
                for (const m of publishedTodayMenus) {
                    const dayObj = (m.days || []).find((d) => d.dayOfWeek === weekday);
                    if (!dayObj) continue;
                    const dayItems = mealType === 'lunch'
                        ? [
                            ...getLunchItems(dayObj.lunch, 'mainDishes', 'mainDish'),
                            ...getLunchItems(dayObj.lunch, 'stirFryDishes', 'stirFryDish'),
                            ...getLunchItems(dayObj.lunch, 'soupDishes', 'soupDish'),
                            ...getLunchItems(dayObj.lunch, 'desserts', 'dessert')
                        ]
                        : getMealItems(dayObj[mealType]);
                    const matchedDirect = dayItems.some(
                        (it) => String(it.dishName || '').trim().toLocaleLowerCase('vi') === normalizedDishName
                    );
                    const matchedAllergyReplacement = (m.allergyWarnings || []).some(
                        (w) => String(w.replacementDishName || '').trim().toLocaleLowerCase('vi') === normalizedDishName
                    ) || (m.allergySubstitutions || []).some(
                        (s) => String(s.replacementDishName || '').trim().toLocaleLowerCase('vi') === normalizedDishName
                    );
                    if (matchedDirect || matchedAllergyReplacement) {
                        isPublishedDishToday = true;
                        break;
                    }
                }
            }
        }

        if (!isPublishedDishToday) {
            return res.status(409).json({ message: 'Món này không nằm trong thực đơn đã phê duyệt & công bố của bữa ăn hôm nay. Hãy kiểm tra lại thực đơn tuần.' });
        }

        const existing = await FoodSample.exists(
            mergeFilterWithCampus(
                {
                    mealDate: { $gte: startOfWorkDate(mealDate), $lt: startOfWorkDate(addWorkDays(mealDate, 1)) },
                    mealType,
                    dishName: String(dishName).trim(),
                    ...tenantFilter
                },
                sampleCampusCond
            )
        );
        if (existing) return res.status(409).json({ message: 'Món này đã được niêm phong lưu mẫu trong bữa hôm nay' });

        const storedNow = new Date();
        const sample = await FoodSample.create({
            tenantId: req.tenantId || req.user?.tenantId,
            campusCode: writeCampus.code,
            campus: writeCampus.name,
            sampleCode: String(sampleCode).trim().toUpperCase(),
            mealDate: new Date(mealDate),
            mealType,
            dishName: dishName.trim(),
            dishCategory: dishCategory || 'Món chính',
            sampleWeightGram: amount,
            sampleUnit,
            storageTemperature: temperature,
            storageFridge: storageFridge.trim(),
            storedAt: storedNow,
            minDisposeAt: new Date(storedNow.getTime() + 24 * 60 * 60 * 1000),
            storedBy: req.user._id,
            storedByName: req.user.profile?.fullName || req.user.username,
            sealCode: typeof sealCode === 'string' ? sealCode.trim().slice(0, 80) : '',
            witnessName: typeof witnessName === 'string' ? witnessName.trim().slice(0, 120) : '',
            servingsCount: Number.isFinite(Number(servingsCount)) && Number(servingsCount) >= 0 ? Number(servingsCount) : 30,
            isSterileContainer: Boolean(isSterileContainer),
            sensoryEvaluation: sensoryEvaluation || { color: 'Đạt chuẩn', smell: 'Thơm tự nhiên, không mùi lạ', taste: 'Bình thường' },
            notes: notes || ''
        });

        res.status(201).json({ success: true, message: `Đã niêm phong & lưu mẫu 24h món "${dishName}" đúng quy định QĐ 1246/QĐ-BYT`, data: sample });
    } catch (err) {
        res.status(err.statusCode || (err.code === 11000 ? 409 : 500)).json({ message: err.statusCode ? err.message : (err.code === 11000 ? 'Mã mẫu vừa được sử dụng. Hãy thử lưu lại.' : 'Không thể lưu mẫu lúc này. Vui lòng thử lại.') });
    }
};

/**
 * Niêm phong & ghi sổ lưu mẫu 24h đồng loạt cho các món ăn của bữa / ngày hiện tại
 * theo đúng Mẫu số 5 - Quyết định 1246/QĐ-BYT (`POST /api/nutrition/food-samples/bulk-create`).
 */
const bulkCreateFoodSamples = async (req, res) => {
    try {
        const {
            items = [],
            storageTemperature = 4,
            storageFridge = 'Tủ lưu mẫu chuyên dụng 01',
            witnessName = '',
            servingsCount = 30,
            isSterileContainer = true,
            notes = ''
        } = req.body || {};

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ message: 'Danh sách món cần niêm phong lưu mẫu không được để trống' });
        }
        const temperature = Number(storageTemperature);
        if (!Number.isFinite(temperature) || temperature < 2 || temperature > 8) {
            return res.status(400).json({ message: 'Nhiệt độ tủ lưu mẫu bắt buộc từ 2°C đến 8°C theo Quyết định 1246/QĐ-BYT' });
        }
        if (!String(storageFridge || '').trim()) {
            return res.status(400).json({ message: 'Vui lòng chọn tên tủ lưu mẫu chuyên dụng' });
        }
        if (req.body?.cookedCount !== undefined) {
            assertPositiveCookedCount(req.body.cookedCount);
        }
        if (req.body?.servingsCount !== undefined && req.body?.servingsCount !== null && req.body?.servingsCount !== '') {
            assertPositiveCookedCount(req.body.servingsCount);
        }
        if (isSterileContainer === false) {
            return res.status(400).json({ message: 'Dụng cụ chứa mẫu lưu bắt buộc phải có nắp kín tiệt trùng theo QĐ 1246/QĐ-BYT' });
        }

        const writeCampus = assertCampusWriteAccess(req, req.body?.campusCode || req.body?.campus);
        const sampleCampusCond = buildCampusMongoCondition(writeCampus.campus);
        const isScopedWrite = getReqCampusContext(req).isBranchLocked || Boolean(req.body?.campusCode || req.body?.campus);
        const today = getWorkDate();
        const tenantFilter = buildTenantFilter(req);
        const tenantId = req.tenantId || req.user?.tenantId || null;

        let scopedMenuClassFilter = {};
        if (isScopedWrite) {
            const clsDocs = await Classroom.find(mergeFilterWithCampus({ ...tenantFilter }, sampleCampusCond))
                .select('_id')
                .lean();
            scopedMenuClassFilter = { classroomId: { $in: clsDocs.map((c) => c._id) } };
        }

        // Xác thực các món thuộc thực đơn đã công bố của hôm nay
        const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date(`${today}T00:00:00.000Z`).getUTCDay()];
        const publishedTodayMenus = await Menu.find({
            ...tenantFilter,
            ...scopedMenuClassFilter,
            status: 'published',
            startDate: { $lt: startOfWorkDate(addWorkDays(today, 1)) },
            endDate: { $gte: startOfWorkDate(today) }
        }).lean();

        if (!publishedTodayMenus.length) {
            return res.status(409).json({ message: 'Chưa có thực đơn đã phê duyệt & công bố cho ngày hôm nay để lưu mẫu.' });
        }

        const allowedKeys = new Set();
        for (const m of publishedTodayMenus) {
            const dayObj = (m.days || []).find((d) => d.dayOfWeek === weekday);
            if (!dayObj) continue;
            for (const meal of ['breakfast', 'morningSnack', 'lunch', 'afternoonSnack']) {
                const dayItems = meal === 'lunch'
                    ? [
                        ...getLunchItems(dayObj.lunch, 'mainDishes', 'mainDish'),
                        ...getLunchItems(dayObj.lunch, 'stirFryDishes', 'stirFryDish'),
                        ...getLunchItems(dayObj.lunch, 'soupDishes', 'soupDish'),
                        ...getLunchItems(dayObj.lunch, 'desserts', 'dessert')
                    ]
                    : getMealItems(dayObj[meal]);
                dayItems.forEach((it) => {
                    if (it?.dishName?.trim()) {
                        allowedKeys.add(`${meal}:${it.dishName.trim().toLocaleLowerCase('vi')}`);
                    }
                });
            }
            (m.allergyWarnings || []).forEach((w) => {
                const baseMeal = String(w.mealType || 'lunch').split('.')[0];
                if (w.replacementDishName?.trim()) {
                    allowedKeys.add(`${baseMeal}:${w.replacementDishName.trim().toLocaleLowerCase('vi')}`);
                }
            });
        }

        const existingSamples = await FoodSample.find(
            mergeFilterWithCampus(
                {
                    ...tenantFilter,
                    mealDate: { $gte: startOfWorkDate(today), $lt: startOfWorkDate(addWorkDays(today, 1)) }
                },
                sampleCampusCond
            )
        ).select('mealType dishName').lean();
        const existingSet = new Set(
            existingSamples.map((s) => `${s.mealType}:${String(s.dishName || '').trim().toLocaleLowerCase('vi')}`)
        );

        const storedNow = new Date();
        const minDisposeAt = new Date(storedNow.getTime() + 24 * 60 * 60 * 1000);
        const dateCompact = today.replaceAll('-', '');
        const mealPrefix = { breakfast: 'BS', morningSnack: 'PS', lunch: 'BT', afternoonSnack: 'XC' };
        const actorName = req.user.profile?.fullName || req.user.username;
        const docsToInsert = [];

        items.forEach((rawItem, idx) => {
            const mealType = String(rawItem?.mealType || 'lunch').trim();
            const dishName = String(rawItem?.dishName || '').trim();
            if (!dishName || !['breakfast', 'morningSnack', 'lunch', 'afternoonSnack'].includes(mealType)) return;
            const lookupKey = `${mealType}:${dishName.toLocaleLowerCase('vi')}`;
            if (existingSet.has(lookupKey)) return;
            const isStaple = /^(cơm trắng|cơm mềm|cơm nát|cháo trắng)$/i.test(dishName);
            if (!allowedKeys.has(lookupKey) && !isStaple) return;

            existingSet.add(lookupKey);
            const isLiquid = rawItem.sampleUnit === 'ml' || (!rawItem.sampleUnit && LIQUID_SAMPLE_PATTERN.test(dishName));
            const unit = isLiquid ? 'ml' : 'g';
            const minReq = unit === 'ml' ? 150 : 100;
            const weight = Math.max(minReq, Number(rawItem.sampleWeightGram) || minReq);
            const seq = String(idx + 1).padStart(2, '0');
            const stamp = `${String(Date.now()).slice(-4)}${seq}`;

            const campusCodeTag = writeCampus.code && writeCampus.code !== MAIN_CAMPUS_CODE
                ? `-${writeCampus.code}`
                : '';

            docsToInsert.push({
                ...(tenantId ? { tenantId } : {}),
                campusCode: writeCampus.code,
                campus: writeCampus.name,
                sampleCode: `MAU${campusCodeTag}-${dateCompact}-${mealPrefix[mealType] || 'BT'}-${stamp}`,
                sealCode: `NP${campusCodeTag}-${dateCompact}-${stamp}`,
                mealDate: new Date(today),
                mealType,
                dishName,
                dishCategory: rawItem.dishCategory || 'Món thực đơn bán trú',
                sampleWeightGram: weight,
                sampleUnit: unit,
                storageTemperature: temperature,
                storageFridge: String(storageFridge).trim().slice(0, 100),
                storedAt: storedNow,
                minDisposeAt,
                storedBy: req.user._id,
                storedByName: actorName,
                witnessName: String(witnessName || '').trim().slice(0, 120),
                servingsCount: Number.isFinite(Number(servingsCount)) && Number(servingsCount) >= 0 ? Number(servingsCount) : 30,
                isSterileContainer: true,
                sensoryEvaluation: { color: 'Đạt chuẩn', smell: 'Thơm tự nhiên, không mùi lạ', taste: 'Bình thường' },
                notes: String(notes || '').trim()
            });
        });

        if (!docsToInsert.length) {
            return res.status(409).json({
                message: 'Tất cả các món hợp lệ của ngày hôm nay đã được niêm phong lưu mẫu đủ.'
            });
        }

        const created = await FoodSample.insertMany(docsToInsert);
        return res.status(201).json({
            success: true,
            createdCount: created.length,
            message: `Đã niêm phong & ghi Sổ Mẫu số 5 (QĐ 1246/QĐ-BYT) cho ${created.length} hộp mẫu thức ăn ở ${temperature}°C.`,
            data: created
        });
    } catch (err) {
        return res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Không thể lưu mẫu đồng loạt lúc này' });
    }
};

const disposeFoodSample = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'ID mẫu lưu không hợp lệ' });
        const {
            status = 'disposed_normal',
            notes,
            disposeWitnessName = '',
            disposalMethod = 'Hủy bỏ vệ sinh & tiệt trùng lại hộp lưu mẫu theo Mẫu số 5 - QĐ 1246/QĐ-BYT'
        } = req.body || {};
        const sample = await FoodSample.findOne({ _id: req.params.id, ...buildTenantFilter(req) });
        if (!sample) return res.status(404).json({ message: 'Không tìm thấy mẫu lưu' });
        assertCampusWriteAccess(req, sample.campusCode || sample.campus);

        if (!['stored', 'investigating'].includes(sample.status)) {
            return res.status(409).json({ message: 'Mẫu này không còn ở trạng thái đang lưu hoặc đang niêm phong kiểm tra' });
        }
        if (!['disposed_normal', 'sent_to_lab', 'investigating'].includes(status)) {
            return res.status(400).json({ message: 'Trạng thái xử lý mẫu không hợp lệ' });
        }
        // Quy định VSATTP Mầm non: Hủy mẫu thường bắt buộc đủ >= 24h; nhưng khi nghi ngờ sự cố ATTP được niêm phong gửi xét nghiệm ngay
        if (status === 'disposed_normal' && Date.now() - new Date(sample.storedAt).getTime() < 24 * 60 * 60 * 1000) {
            return res.status(409).json({ message: 'Chỉ được hủy mẫu bình thường sau ít nhất 24 giờ kể từ lúc lưu' });
        }
        sample.status = status;
        if (status === 'disposed_normal' || status === 'sent_to_lab') {
            sample.disposedAt = new Date();
            sample.disposedBy = req.user._id;
            sample.disposedByName = req.user.profile?.fullName || req.user.username;
            sample.disposeWitnessName = String(disposeWitnessName || '').trim().slice(0, 120);
            sample.disposalMethod = String(disposalMethod || '').trim().slice(0, 200);
        }
        if (notes) sample.notes = (sample.notes ? sample.notes + ' | ' : '') + String(notes).trim();

        await sample.save();
        const statusMsg = status === 'sent_to_lab'
            ? 'Đã ghi nhận bàn giao mẫu đi kiểm nghiệm VSATTP'
            : status === 'investigating'
                ? 'Đã niêm phong mẫu lưu để phục vụ kiểm tra sự cố'
                : 'Đã xử lý hủy mẫu lưu an toàn sau 24h';
        res.json({ success: true, message: statusMsg, data: sample });
    } catch (err) {
        res.status(err.statusCode || 400).json({
            message: err.statusCode ? err.message : 'Không thể cập nhật trạng thái mẫu thức ăn'
        });
    }
};

/**
 * Hủy an toàn đồng loạt toàn bộ các mẫu thức ăn đã lưu đủ >= 24 giờ và không có sự cố ATTP
 * (`POST /api/nutrition/food-samples/bulk-dispose`), cập nhật đầy đủ vào Sổ Mẫu số 5 - QĐ 1246/QĐ-BYT.
 */
const bulkDisposeReadyFoodSamples = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req);
        const {
            disposeWitnessName = '',
            disposalMethod = 'Hủy bỏ vệ sinh & tiệt trùng lại hộp lưu mẫu theo Mẫu số 5 - QĐ 1246/QĐ-BYT',
            notes = 'Đã lưu đủ ≥ 24 giờ, không phát sinh sự cố ngộ độc thực phẩm; tiến hành hủy mẫu an toàn'
        } = req.body || {};

        const cutoff24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const writeCampus = assertCampusWriteAccess(req, req.body?.campusCode || req.body?.campus);
        const isScopedDispose = getReqCampusContext(req).isBranchLocked || Boolean(req.body?.campusCode || req.body?.campus);
        const disposeQuery = mergeFilterWithCampus(
            {
                ...tenantFilter,
                status: 'stored',
                storedAt: { $lte: cutoff24h }
            },
            isScopedDispose ? buildCampusMongoCondition(writeCampus.campus) : {}
        );
        const readySamples = await FoodSample.find(disposeQuery).select('_id notes').lean();

        if (!readySamples.length) {
            return res.status(400).json({ message: 'Hiện chưa có mẫu lưu nào đạt đủ ≥ 24 giờ để hủy đồng loạt.' });
        }

        const actorName = req.user.profile?.fullName || req.user.username;
        const now = new Date();
        const cleanWitness = String(disposeWitnessName || '').trim().slice(0, 120);
        const cleanMethod = String(disposalMethod || '').trim().slice(0, 200);
        const cleanNote = String(notes || '').trim();

        const ops = readySamples.map((s) => ({
            updateOne: {
                filter: { _id: s._id, ...tenantFilter, status: 'stored' },
                update: {
                    $set: {
                        status: 'disposed_normal',
                        disposedAt: now,
                        disposedBy: req.user._id,
                        disposedByName: actorName,
                        disposeWitnessName: cleanWitness,
                        disposalMethod: cleanMethod,
                        notes: s.notes ? `${s.notes} | ${cleanNote}` : cleanNote
                    }
                }
            }
        }));

        await FoodSample.bulkWrite(ops);
        return res.json({
            success: true,
            disposedCount: ops.length,
            message: `Đã hủy an toàn ${ops.length} mẫu thức ăn đủ ≥ 24h và ghi Sổ Mẫu số 5 (QĐ 1246/QĐ-BYT).`
        });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            message: err.statusCode ? err.message : 'Không thể hủy đồng loạt các mẫu lưu đã đủ 24 giờ'
        });
    }
};

const getFoodInspections = async (req, res) => {
    try {
        await assertNutritionOversightReader(req);
        const inspections = await FoodInspection.find(buildTenantFilter(req)).sort({ mealDate: -1, createdAt: -1 }).limit(50).lean();
        res.json({ success: true, count: inspections.length, data: inspections });
    } catch (err) {
        res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Không thể lấy sổ kiểm thực 3 bước' });
    }
};

const createFoodInspection = async (req, res) => {
    res.status(410).json({ message: 'Vui lòng ghi kiểm thực lần lượt từng bước trên trang Bếp hôm nay' });
};

// ==========================================
// 8. TÀI CHÍNH NHÀ ĂN & ĐỀ XUẤT MUA SẮM (FINANCE)
// ==========================================

const getDailyFinancialReport = async (req, res) => {
    try {
        const { date } = req.query;
        const tenantId = req.tenantId || req.user?.tenantId;
        const scopedClassIds = await getScopedClassroomIds(req, buildTenantFilter(req), { activeOnly: true });
        const report = await calculateDailyMealReport(date, tenantId);
        if (scopedClassIds !== null) {
            const scopedPlan = await calculateDailyServingPlan(date, scopedClassIds, tenantId);
            const totalIngredientCost = report.totalIngredientCost || 0;
            const totalRecommendedServings = scopedPlan.totalRecommendedServings || 0;
            const totalMealRevenueBudget = (report.standardMealRatePerStudent || 0) * totalRecommendedServings;
            const actualCostPerStudent = totalRecommendedServings > 0
                ? Math.round(totalIngredientCost / totalRecommendedServings)
                : 0;
            return res.json({
                success: true,
                data: {
                    ...report,
                    ...scopedPlan,
                    totalMealRevenueBudget,
                    actualCostPerStudent,
                    balance: totalMealRevenueBudget - totalIngredientCost,
                    budgetUtilizationPercent: totalMealRevenueBudget > 0
                        ? Math.round((totalIngredientCost / totalMealRevenueBudget) * 1000) / 10
                        : 0,
                    isOverMealBudget: totalMealRevenueBudget > 0 && totalIngredientCost > totalMealRevenueBudget
                }
            });
        }
        res.json({ success: true, data: report });
    } catch (err) {
        logUnexpectedControllerError('Lỗi tính toán báo cáo tài chính nhà ăn:', err);
        res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Không thể tạo báo cáo tài chính suất ăn' });
    }
};

const getDailyServingPlan = async (req, res) => {
    try {
        const date = req.query.date || new Date().toISOString();
        const isSchoolWide = await isSchoolWideNutritionReader(req.user, req);
        const scopedClassIds = await getScopedClassroomIds(req, buildTenantFilter(req), { activeOnly: true });
        let classroomIds = scopedClassIds;
        if (req.user.role === 'teacher' && !isSchoolWide) {
            const teacherClassIds = await getTeacherClassroomIds(req.user, req);
            if (scopedClassIds !== null) {
                const scopedSet = new Set(scopedClassIds.map(String));
                classroomIds = teacherClassIds.filter((id) => scopedSet.has(String(id)));
            } else {
                classroomIds = teacherClassIds;
            }
        }
        const report = await calculateDailyServingPlan(date, classroomIds, req.tenantId || req.user?.tenantId);
        res.json({ success: true, data: report });
    } catch (err) {
        logUnexpectedControllerError('Lỗi getDailyServingPlan:', err);
        res.status(500).json({ success: false, message: 'Không thể lập kế hoạch suất ăn theo lớp' });
    }
};

const getKitchenRequests = async (req, res) => {
    try {
        const { status } = req.query;
        const query = { ...buildTenantFilter(req) };
        if (typeof status === 'string' && status.trim()) query.status = status.trim();
        const requests = await KitchenRequest.find(query).sort({ createdAt: -1 }).lean();
        res.json({ success: true, count: requests.length, data: requests });
    } catch (err) {
        res.status(500).json({ message: 'Không thể lấy danh sách đề xuất nhà bếp' });
    }
};

const createKitchenRequest = async (req, res) => {
    try {
        const { requestCode, requestType, title, items, priority, neededByDate } = req.body;
        if (!requestCode || !title || !Array.isArray(items) || !items.length) {
            return res.status(400).json({ message: 'Thiếu thông tin đề xuất mua sắm' });
        }
        const tenantFilter = buildTenantFilter(req);
        const tenantId = req.tenantId || req.user?.tenantId || null;
        const supplierIds = [...new Set(items.map((it) => it?.supplierId).filter(Boolean).map(String))];
        if (supplierIds.length > 0) {
            if (supplierIds.some((sid) => !isValidObjectId(sid))) {
                return res.status(422).json({ message: 'ID nhà cung cấp trong danh sách mặt hàng không hợp lệ' });
            }
            const validCount = await Supplier.countDocuments({ _id: { $in: supplierIds }, ...tenantFilter });
            if (validCount !== supplierIds.length) {
                return res.status(422).json({ message: 'Nhà cung cấp được chọn không tồn tại trong phạm vi trường' });
            }
        }

        const sanitizedItems = items.map((it) => ({
            ...it,
            supplierId: it?.supplierId && isValidObjectId(it.supplierId) ? it.supplierId : undefined
        }));
        const totalEstimatedCost = sanitizedItems.reduce((sum, it) => sum + (Number(it.estimatedCost) || 0), 0);
        const requesterName = req.user.profile?.fullName || req.user.username;

        const request = await KitchenRequest.create({
            ...(tenantId ? { tenantId } : {}),
            requestCode: String(requestCode).trim().toUpperCase(),
            requestType: requestType || 'ingredient_purchase',
            title,
            requestedBy: req.user._id,
            requestedByName: requesterName,
            items: sanitizedItems,
            totalEstimatedCost,
            priority: priority || 'medium',
            neededByDate: neededByDate ? new Date(neededByDate) : null,
            status: 'pending'
        });

        // Gửi thông báo trình duyệt tới Hiệu trưởng & Quản trị trường trong cùng tenant
        try {
            const approvers = await User.find({
                ...tenantFilter,
                status: 'active',
                role: { $in: ['principal', 'admin'] },
                _id: { $ne: req.user._id }
            }).select('_id').lean();
            if (approvers.length > 0) {
                const costText = totalEstimatedCost > 0 ? ` (Dự toán: ${totalEstimatedCost.toLocaleString('vi-VN')}đ)` : '';
                await Notification.insertMany(
                    approvers.map((u) => ({
                        ...(tenantId ? { tenantId } : {}),
                        recipientId: u._id,
                        createdBy: req.user._id,
                        title: `Đề xuất bếp chờ phê duyệt (${request.requestCode})`,
                        message: `${requesterName} vừa gửi phiếu đề xuất "${request.title}"${costText} trình Ban Giám hiệu phê duyệt.`,
                        type: 'nutrition',
                        link: '/nutrition?tab=equipment',
                        metadata: { kitchenRequestId: request._id, requestCode: request.requestCode }
                    })),
                    { ordered: false }
                );
            }
        } catch (notifyErr) {
            logUnexpectedControllerError('Không thể gửi thông báo trình duyệt đề xuất bếp:', notifyErr);
        }

        res.status(201).json({ success: true, message: 'Đã gửi đề xuất mua sắm cho nhà bếp', data: request });
    } catch (err) {
        res.status(400).json({ message: err.message || 'Lỗi gửi đề xuất' });
    }
};

const approveKitchenRequest = async (req, res) => {
    try {
        assertValidObjectId(req.params.id, 'ID phiếu đề xuất');
        const { status, approvalNotes } = req.body || {};
        if (!['approved', 'rejected'].includes(status)) {
            return res.status(400).json({ message: 'Trạng thái chỉ có thể là approved hoặc rejected' });
        }

        const tenantFilter = buildTenantFilter(req);
        const request = await KitchenRequest.findOne({ _id: req.params.id, ...tenantFilter });
        if (!request) return res.status(404).json({ message: 'Không tìm thấy phiếu đề xuất' });
        if (request.status !== 'pending') {
            return res.status(409).json({ message: 'Phiếu đề xuất này đã được xử lý trước đó' });
        }

        const now = new Date();
        request.status = status;
        request.approvedBy = req.user._id;
        request.approvedByName = req.user.profile?.fullName || req.user.username;
        request.approvalNotes = String(approvalNotes || '').trim().slice(0, 500);
        await request.save();

        const tenantId = req.tenantId || req.user?.tenantId || request.tenantId || null;

        // Khi phê duyệt đề xuất bếp: tự động liên thông sang ProcurementRequest (status: 'approved_l2') để Kế toán lập PurchaseOrder
        let linkedProcurementRequestId = null;
        if (status === 'approved' && Array.isArray(request.items) && request.items.length > 0) {
            try {
                const codeMarker = `[${request.requestCode}]`;
                const existingProcReq = await ProcurementRequest.findOne({
                    ...tenantFilter,
                    reason: { $regex: `^${escapeRegex(codeMarker)}` }
                }).select('_id').lean();

                if (existingProcReq) {
                    linkedProcurementRequestId = existingProcReq._id;
                } else {
                    const mappedCategory = ['equipment_repair', 'equipment_new', 'cleaning_supplies'].includes(request.requestType)
                        ? 'equipment'
                        : 'food';
                    const mappedUrgency = request.priority === 'urgent'
                        ? 'critical'
                        : request.priority === 'high'
                            ? 'urgent'
                            : 'normal';
                    const mappedItems = request.items.map((it) => {
                        const rawQty = Number(it.quantity) || 1;
                        const normalizedQty = rawQty >= 1 ? rawQty : 1;
                        const totalEst = Math.max(0, Number(it.estimatedCost) || 0);
                        const unitEst = rawQty >= 1 ? Math.round(totalEst / rawQty) : totalEst;
                        const itemName = rawQty >= 1
                            ? String(it.name || 'Mặt hàng bếp').trim()
                            : `${rawQty} ${it.unit || ''} ${String(it.name || 'Mặt hàng bếp').trim()}`.trim();
                        return {
                            itemName,
                            quantity: normalizedQty,
                            unit: String(it.unit || 'lô').trim(),
                            estimatedPrice: unitEst,
                            totalEstimated: totalEst,
                            note: String(it.notes || '').trim()
                        };
                    });

                    const writeCampus = assertCampusWriteAccess(req, '');
                    const createdProc = await ProcurementRequest.create({
                        ...(tenantId ? { tenantId } : {}),
                        campusCode: writeCampus.code,
                        campus: writeCampus.name,
                        requesterId: request.requestedBy,
                        requesterName: request.requestedByName,
                        requesterDepartment: 'Bếp ăn Bán trú',
                        category: mappedCategory,
                        items: mappedItems,
                        totalEstimatedCost: Number(request.totalEstimatedCost) || 0,
                        urgency: mappedUrgency,
                        reason: `${codeMarker} ${request.title}`.slice(0, 1000),
                        status: 'approved_l2',
                        approverLevel1: req.user._id,
                        approverLevel1Name: request.approvedByName,
                        approverLevel1At: now,
                        approverLevel2: req.user._id,
                        approverLevel2Name: request.approvedByName,
                        approverLevel2At: now,
                        approvalNote: request.approvalNotes || ''
                    });
                    linkedProcurementRequestId = createdProc._id;
                }
            } catch (procErr) {
                logUnexpectedControllerError('Không thể tự động tạo đề xuất mua sắm liên thông từ bếp:', procErr);
            }
        }

        // Gửi thông báo kết quả phê duyệt về cho người lập phiếu (Bếp trưởng) và Kế toán (khi được duyệt) trong cùng tenant
        try {
            const noteSuffix = request.approvalNotes ? ` Ghi chú: ${request.approvalNotes}` : '';
            const notifDocs = [];
            const seenRecipientIds = new Set();

            if (request.requestedBy && String(request.requestedBy) !== String(req.user._id)) {
                seenRecipientIds.add(String(request.requestedBy));
                notifDocs.push({
                    ...(tenantId ? { tenantId } : {}),
                    recipientId: request.requestedBy,
                    title: status === 'approved' ? 'Đề xuất mua sắm bếp đã được duyệt' : 'Đề xuất mua sắm bếp bị từ chối',
                    message: `Phiếu "${request.title || request.requestCode}" đã được ${request.approvedByName} ${status === 'approved' ? 'phê duyệt' : 'từ chối'}.${noteSuffix}`,
                    type: 'nutrition',
                    link: '/nutrition?tab=equipment',
                    createdBy: req.user._id,
                    metadata: { kitchenRequestId: request._id, procurementRequestId: linkedProcurementRequestId }
                });
            }

            if (status === 'approved') {
                const accountants = await User.find({
                    ...tenantFilter,
                    status: 'active',
                    role: 'accountant',
                    _id: { $ne: req.user._id }
                }).select('_id').lean();
                const costText = request.totalEstimatedCost > 0
                    ? ` (Dự toán: ${Number(request.totalEstimatedCost).toLocaleString('vi-VN')}đ)`
                    : '';
                for (const acc of accountants) {
                    if (seenRecipientIds.has(String(acc._id))) continue;
                    seenRecipientIds.add(String(acc._id));
                    notifDocs.push({
                        ...(tenantId ? { tenantId } : {}),
                        recipientId: acc._id,
                        title: `Đề xuất mua sắm Bếp đã duyệt (${request.requestCode})`,
                        message: `${request.approvedByName} đã phê duyệt phiếu đề xuất "${request.title}"${costText} của bộ phận Bếp. Đã liên thông sang Mua sắm & Kế toán để lập đơn đặt hàng.`,
                        type: 'finance',
                        link: '/accounting/expenses',
                        createdBy: req.user._id,
                        metadata: { kitchenRequestId: request._id, procurementRequestId: linkedProcurementRequestId }
                    });
                }
            }

            if (notifDocs.length > 0) {
                await Notification.insertMany(notifDocs, { ordered: false });
            }
        } catch (notifyErr) {
            logUnexpectedControllerError('Không thể gửi thông báo duyệt phiếu đề xuất bếp:', notifyErr);
        }

        res.json({ success: true, message: `Đã ${status === 'approved' ? 'duyệt' : 'từ chối'} đề xuất`, data: request });
    } catch (err) {
        res.status(err.statusCode || 400).json({ message: err.statusCode ? err.message : 'Lỗi duyệt phiếu đề xuất' });
    }
};

const getKitchenClassrooms = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req);
        const readableClassroomIds = await getReadableClassroomIds(req.user, req);
        const filter = {
            status: 'active',
            ...tenantFilter,
            ...(readableClassroomIds !== null ? { _id: { $in: readableClassroomIds } } : {})
        };
        if (typeof req.query.schoolYear === 'string' && req.query.schoolYear.trim()) {
            filter.schoolYear = req.query.schoolYear.trim();
        }
        const classrooms = await Classroom.find(filter)
            .select('_id name ageGroup schoolYear status')
            .sort({ schoolYear: -1, name: 1 })
            .lean();
        return res.json({ success: true, data: classrooms, count: classrooms.length });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message || 'Lỗi lấy danh sách lớp cho nhà bếp' });
    }
};

/**
 * Tự động xếp Thực đơn Tuần Thông minh 5 ngày cho Bếp Nhà trường (`POST /api/nutrition/menus/auto-generate`).
 * Hỗ trợ đủ 2 chế độ:
 * 1. `inventoryMode = 'use_inventory'`: Xếp theo tồn kho thực tế còn hạn (FEFO) nhân theo sĩ số học sinh thực tế.
 * 2. `inventoryMode = 'ignore_inventory'`: Xếp tối ưu dinh dưỡng không phụ thuộc kho, kèm bảng dự trù nguyên liệu thiếu.
 * // NOTE: Cách ly nghiêm ngặt theo `buildTenantFilter(req)` trên toàn bộ lớp, học sinh và kho thực phẩm.
 */
const autoGenerateSchoolWeeklyMenu = async (req, res) => {
    try {
        const ctx = resolveTenantContext(req);
        if (!ctx.isValid) {
            return res.status(403).json({ message: 'Ngữ cảnh trường học không hợp lệ' });
        }
        await ensurePlatformNutritionLibrarySeeded();
        const tenantFilter = buildTenantFilter(req);
        const {
            targetAgeGroup: rawAgeGroup,
            dietaryRegime = 'balanced',
            mealScheduleMode = 'full_boarding_breakfast',
            region = 'all_regions',
            season = 'all_year',
            inventoryMode = 'ignore_inventory',
            strictStockOnly = false,
            applyScope = 'school_wide',
            classroomId = null,
            dishScope = 'all',
            respectSchoolAllergies = true,
            excludedAllergens = [],
            headcountOverride = null,
            seed = null
        } = req.body || {};

        if (!DIETARY_REGIME_PROFILES[dietaryRegime]) {
            return res.status(422).json({ message: 'Chế độ dinh dưỡng không hợp lệ' });
        }
        if (!['use_inventory', 'ignore_inventory'].includes(inventoryMode)) {
            return res.status(422).json({ message: 'Chế độ đối chiếu kho không hợp lệ' });
        }

        const dishFilter = dishScope === 'school'
            ? { ...tenantFilter, isSystemTemplate: { $ne: true }, status: 'active' }
            : dishScope === 'platform'
                ? { tenantId: null, isSystemTemplate: true, status: 'active' }
                : { ...buildSharedOrTenantDishFilter(req), status: 'active' };

        const autoMenuTargetCampus = resolveEffectiveReadCampus(req, req.body?.campusCode || req.body?.campus);
        const autoMenuClassQuery = mergeFilterWithCampus(
            { ...tenantFilter, status: 'active' },
            buildCampusMongoCondition(autoMenuTargetCampus)
        );
        const [dishes, inventoryLots, ingredients, allClassrooms] = await Promise.all([
            Dish.find(dishFilter).lean(),
            Inventory.find({
                ...tenantFilter,
                status: { $in: ['available', 'near_expiry'] },
                quantity: { $gt: 0 }
            }).lean(),
            IngredientMaster.find({
                ...buildSharedOrTenantIngredientFilter(req),
                status: 'active'
            }).lean(),
            Classroom.find(autoMenuClassQuery)
                .select('_id name ageGroup maxSize capacity statistics.currentStudents')
                .lean()
        ]);

        // Xác định các lớp đích để tính đúng sĩ số thực tế & độ tuổi mục tiêu
        let targetClassrooms = allClassrooms;
        if (applyScope === 'nursery_group') {
            targetClassrooms = allClassrooms.filter(isNurseryClassroom);
        } else if (applyScope === 'preschool_group') {
            targetClassrooms = allClassrooms.filter((c) => !isNurseryClassroom(c));
        } else if (applyScope === 'single' && classroomId && isValidObjectId(classroomId)) {
            targetClassrooms = allClassrooms.filter((c) => String(c._id) === String(classroomId));
        }

        const resolvedAgeGroup = AGE_NUTRITION_PROFILES[rawAgeGroup]
            ? rawAgeGroup
            : applyScope === 'nursery_group'
                ? 'nursery'
                : applyScope === 'preschool_group'
                    ? 'preschool'
                    : targetClassrooms.length === 1
                        ? resolveClassroomNutritionAgeKey(targetClassrooms[0])
                        : 'all';

        const targetClassIds = targetClassrooms.map((c) => c._id);
        const enrolledStudents = targetClassIds.length > 0
            ? await Student.find({
                ...tenantFilter,
                classroomId: { $in: targetClassIds },
                status: 'enrolled'
            }).select('_id allergies').lean()
            : [];

        const fallbackCapacity = targetClassrooms.reduce(
            (sum, c) => sum + (Number(c.statistics?.currentStudents) || Number(c.maxSize) || Number(c.capacity) || 25),
            0
        ) || 30;
        const resolvedHeadcount = Number(headcountOverride) > 0
            ? Math.round(Number(headcountOverride))
            : (enrolledStudents.length > 0 ? enrolledStudents.length : fallbackCapacity);

        const detectedSchoolAllergenCodes = [...new Set(
            enrolledStudents.flatMap((st) =>
                (st.allergies || [])
                    .map((a) => normalizeAllergen(a?.allergen || ''))
                    .filter((code) => ALLERGEN_CODES.includes(code))
            )
        )];

        const effectiveExcludedAllergens = [
            ...new Set([
                ...(Array.isArray(excludedAllergens) ? excludedAllergens.map(normalizeAllergen) : []),
                ...(respectSchoolAllergies === 'exclude_completely' ? detectedSchoolAllergenCodes : [])
            ])
        ].filter(Boolean);

        const generated = generateSmartWeeklyMenu({
            dishes,
            inventoryLots,
            ingredientsMaster: ingredients,
            targetAgeGroup: resolvedAgeGroup,
            dietaryRegime,
            mealScheduleMode: ['standard_moet', 'full_boarding_breakfast'].includes(mealScheduleMode)
                ? mealScheduleMode
                : 'full_boarding_breakfast',
            region: ['north', 'central', 'south', 'all_regions'].includes(region) ? region : 'all_regions',
            season: ['all_year', 'spring_summer', 'autumn_winter'].includes(season) ? season : 'all_year',
            inventoryMode,
            strictStockOnly: Boolean(strictStockOnly),
            headcount: resolvedHeadcount,
            excludedAllergens: effectiveExcludedAllergens,
            schoolAllergies: detectedSchoolAllergenCodes,
            seed
        });

        if (inventoryMode === 'use_inventory' && strictStockOnly && generated.meta.totalSelectedMeals === 0) {
            return res.status(422).json({
                code: 'EMPTY_OR_INSUFFICIENT_STOCK',
                message: `Kho thực phẩm hiện tại của trường đang trống hoặc chưa đủ 100% định lượng nguyên liệu cho ${resolvedHeadcount} suất của bất kỳ món ăn nào. Vui lòng bỏ tích "Chỉ lấy món đủ 100% kho" để hệ thống kết hợp tồn kho hiện có kèm bảng dự trù mua thêm, hoặc nhập kho thực phẩm trước.`
            });
        }

        const modeLabel = inventoryMode === 'use_inventory'
            ? `Theo tồn kho (${generated.meta.stockCoveragePercent}% món đủ nguyên liệu kho cho ${resolvedHeadcount} suất)`
            : `Tối ưu dinh dưỡng (${generated.averageNutrition.calories} Kcal/ngày · ${generated.meta.dietaryRegimeLabel})`;

        return res.json({
            success: true,
            message: `Đã tự động xếp thực đơn tuần thông minh: ${modeLabel}`,
            data: generated
        });
    } catch (error) {
        logUnexpectedControllerError('Lỗi autoGenerateSchoolWeeklyMenu:', error);
        return res.status(500).json({ message: 'Không thể tự động xếp thực đơn tuần thông minh' });
    }
};

/**
 * Kiểm tra nhanh (Dry-Run) tương kỵ thực phẩm & an toàn lứa tuổi cho thực đơn đang soạn.
 */
const checkMenuCompatibilityDryRun = async (req, res) => {
    try {
        const ctx = resolveTenantContext(req);
        if (!ctx.isValid) {
            return res.status(403).json({ message: 'Ngữ cảnh trường học không hợp lệ' });
        }
        const { days = [], targetAgeGroup = 'preschool' } = req.body || {};
        const dishIdSet = new Set();
        const collectIds = (val) => {
            if (!val) return;
            const arr = Array.isArray(val) ? val : (Array.isArray(val.items) ? val.items : (val.dishId ? [val] : []));
            for (const x of arr) {
                const id = typeof x === 'string' ? x : String(x?.dishId || x?._id || '');
                if (isValidObjectId(id)) dishIdSet.add(id);
            }
        };
        const dayEntries = Array.isArray(days) ? days : Object.values(days || {});
        for (const d of dayEntries) {
            collectIds(d?.breakfast);
            collectIds(d?.morningSnack);
            collectIds(d?.afternoonSnack);
            collectIds(d?.lunch?.mainDishes || d?.mainDishes);
            collectIds(d?.lunch?.stirFryDishes || d?.stirFryDishes);
            collectIds(d?.lunch?.soupDishes || d?.soupDishes);
            collectIds(d?.lunch?.desserts || d?.desserts);
        }

        const dishes = dishIdSet.size > 0
            ? await Dish.find({
                _id: { $in: [...dishIdSet] },
                ...buildSharedOrTenantDishFilter(req),
                status: 'active'
            }).lean()
            : [];
        const dishLookup = new Map(dishes.map((d) => [String(d._id), enrichDishScientificProfile(d)]));
        const report = evaluateWeekMenuCompatibility(days, dishLookup, targetAgeGroup);
        return res.json({ success: true, data: report });
    } catch (error) {
        return res.status(500).json({ message: 'Không thể kiểm tra tương kỵ thực đơn' });
    }
};

module.exports = {
    // Menu
    getMenus,
    getMenuById,
    getClassroomDietaryAlerts,
    getKitchenClassrooms,
    createMenu,
    createBulkWeeklyMenus,
    autoGenerateSchoolWeeklyMenu,
    checkMenuCompatibilityDryRun,
    getSchoolAllergiesOverviewController,
    updateMenu,
    submitMenuForApproval,
    approveMenu,
    returnMenuForRevision,
    archiveMenu,
    cloneMenu,
    checkAllergiesDryRun,
    // Dishes, Templates & Ingredients
    getNutritionLegalStandardsController,
    getMenuTemplatesForSchool,
    getDishes,
    getDishById,
    createDish,
    updateDish,
    cloneSystemDishToSchool,
    deleteDish,
    getIngredients,
    createIngredient,
    updateIngredient,
    deleteIngredient,
    // Inventory
    getStorageRegulationsController,
    getInventoryList,
    importStock,
    exportStock,
    disposeInventoryLot,
    disposeExpiredInventoryLotsBulk,
    returnUnusedFood,
    reconcileInventoryLot,
    getInventoryReconciliations,
    getInventoryAlertsController,
    reportInventoryShortageController,
    normalizeKitchenRealDataController,
    getTransactions,
    // Suppliers
    getSuppliers,
    createSupplier,
    updateSupplier,
    deleteSupplier,
    // Equipment
    getEquipments,
    createEquipment,
    updateEquipment,
    deleteEquipment,
    logEquipmentMaintenance,
    // Staff
    getKitchenStaffList,
    createKitchenStaff,
    updateKitchenStaff,
    deleteKitchenStaff,
    syncKitchenStaffFromHr,
    // Safety & Samples
    getFoodSamples,
    createFoodSample,
    bulkCreateFoodSamples,
    disposeFoodSample,
    bulkDisposeReadyFoodSamples,
    getFoodInspections,
    createFoodInspection,
    // Finance & Requests
    getDailyFinancialReport,
    getDailyServingPlan,
    getKitchenRequests,
    createKitchenRequest,
    approveKitchenRequest,
    assertPositiveCookedCount
};
