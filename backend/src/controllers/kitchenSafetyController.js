const Menu = require('../models/zone5_nutrition/Menu');
const FoodSample = require('../models/zone5_nutrition/FoodSample');
const FoodInspection = require('../models/zone5_nutrition/FoodInspection');
const MealServing = require('../models/zone5_nutrition/MealServing');
const Classroom = require('../models/zone3_school/Classroom');
const Employee = require('../models/zone2_hr/Employee');
const { calculateDailyServingPlan, checkAllergyAndDiseaseConflicts } = require('../services/nutritionService');
const { addWorkDays, getWorkDate, isValidWorkDate, startOfWorkDate } = require('../utils/dateHelpers');
const { buildTenantFilter } = require('../services/tenantFilterService');
const {
    resolveEffectiveReadCampus,
    buildCampusMongoCondition,
    mergeFilterWithCampus,
    assertCampusWriteAccess,
    getScopedClassroomIds
} = require('../services/campusScopeService');

const MEALS = ['breakfast', 'morningSnack', 'lunch', 'afternoonSnack'];
const fail = (message, status = 400) => Object.assign(new Error(message), { status, statusCode: status });
const sendError = (res, error) => {
    const status = error.status || error.statusCode || (error.code === 11000 ? 409 : 500);
    return res.status(status).json({
        message: (error.status || error.statusCode)
            ? error.message
            : error.code === 11000
                ? 'Bữa ăn vừa được cập nhật; tải lại trang'
                : 'Không thể ghi nhận an toàn thực phẩm'
    });
};
const dateRange = (date) => ({ $gte: startOfWorkDate(date), $lt: startOfWorkDate(addWorkDays(date, 1)) });
const getMealItems = (day, mealType) => {
    const simple = (meal) => meal?.items?.length ? meal.items : meal?.dishId ? [meal] : [];
    const lunch = (list, legacy) => day.lunch?.[list]?.length ? day.lunch[list] : day.lunch?.[legacy]?.dishId ? [day.lunch[legacy]] : [];
    if (mealType !== 'lunch') return simple(day[mealType]);
    return [...lunch('mainDishes', 'mainDish'), ...lunch('stirFryDishes', 'stirFryDish'), ...lunch('soupDishes', 'soupDish'), ...lunch('desserts', 'dessert')];
};
const expectedDishes = async (date, req = null, overrideCampus = null) => {
    const tenantFilter = req ? buildTenantFilter(req) : {};
    const tenantId = req?.tenantId || req?.user?.tenantId || null;
    let scopedClassIds = null;
    if (overrideCampus) {
        const clsDocs = await Classroom.find(
            mergeFilterWithCampus({ ...tenantFilter }, buildCampusMongoCondition(overrideCampus))
        ).select('_id').lean();
        scopedClassIds = clsDocs.map((c) => c._id);
    } else if (req) {
        scopedClassIds = await getScopedClassroomIds(req, tenantFilter);
    }
    const plan = await calculateDailyServingPlan(date, scopedClassIds, tenantId);
    const planByClass = new Map(plan.classBreakdown.map((item) => [String(item.classroomId), item]));
    const cookedFilter = {
        dateKey: date,
        ...tenantFilter,
        cookedCount: { $gt: 0 },
        ...(scopedClassIds !== null ? { classroomId: { $in: scopedClassIds } } : {})
    };
    const cooked = await MealServing.find(cookedFilter).select('classroomId').lean();
    const activeClassIds = [...new Set([...plan.classBreakdown.filter((item) => item.recommendedServings > 0).map((item) => String(item.classroomId)), ...cooked.map((item) => String(item.classroomId))])];
    const menus = await Menu.find({ classroomId: { $in: activeClassIds }, ...tenantFilter, status: 'published', startDate: { $lt: dateRange(date).$lt }, endDate: { $gte: dateRange(date).$gte } }).lean();
    const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date(`${date}T00:00:00.000Z`).getUTCDay()];
    const missingMenus = activeClassIds.filter((id) => !menus.some((menu) => String(menu.classroomId) === String(id) && menu.days?.some((day) => day.dayOfWeek === weekday)));
    const names = Object.fromEntries(MEALS.map((meal) => [meal, new Set()]));
    menus.forEach((menu) => {
        const day = menu.days?.find((item) => item.dayOfWeek === weekday);
        if (!day) return;
        const clsPlan = planByClass.get(String(menu.classroomId));
        MEALS.forEach((meal) => {
            const mealInfo = clsPlan?.mealBreakdown?.[meal];
            // Nếu lớp đã báo cắt suất 100% bữa này (0 suất Bếp nấu do sự kiện/liên hoan), không bắt buộc kiểm thực & lưu mẫu bữa không nấu đó
            if (mealInfo && mealInfo.kitchenServings === 0 && (mealInfo.isEntireClassCancelled || mealInfo.cancelledByEventCount > 0)) {
                return;
            }
            getMealItems(day, meal).forEach((item) => {
                if (item.dishName?.trim()) names[meal].add(item.dishName.trim());
            });
        });
    });
    const conflicts = await Promise.all(menus.map(async (menu) => {
        const day = menu.days?.find((item) => item.dayOfWeek === weekday);
        if (!day) return [];
        const isSharedOrSubMode = Boolean(
            menu.sharedGroupKey
            || (menu.menuScope && menu.menuScope !== 'single_class')
            || (Array.isArray(menu.allergySubstitutions) && menu.allergySubstitutions.length > 0)
        );
        if (isSharedOrSubMode) return [];
        const raw = await checkAllergyAndDiseaseConflicts(menu.classroomId, [day], tenantId, menu.allergySubstitutions || []);
        return raw.filter((w) => !w.resolved);
    }));
    return { expected: Object.fromEntries(MEALS.map((meal) => [meal, [...names[meal]].sort((a, b) => a.localeCompare(b, 'vi'))])), missingMenus: missingMenus.length,
        allergyConflicts: Object.fromEntries(MEALS.map((meal) => [meal, conflicts.flat().filter((item) => item.mealType?.split('.')[0] === meal).length])) };
};

const getKitchenSafetyDay = async (req, res) => {
    try {
        if (req.user?.role === 'teacher') {
            const supervisorPositions = ['head_teacher', 'youth_leader', 'general_supervisor'];
            const directPos = String(req.user.position || req.user.employeeInfo?.position || '').trim();
            const isSup = supervisorPositions.includes(directPos) || Boolean(await Employee.exists({
                userId: req.user._id,
                status: 'active',
                position: { $in: supervisorPositions },
                ...buildTenantFilter(req)
            }));
            if (!isSup) throw fail('Bạn không có quyền truy cập sổ an toàn thực phẩm toàn trường', 403);
        }
        const date = req.query.date || getWorkDate();
        if (!isValidWorkDate(date)) throw fail('Ngày không hợp lệ');
        const tenantFilter = buildTenantFilter(req);
        const targetCampus = resolveEffectiveReadCampus(req);
        const scopedClassIds = await getScopedClassroomIds(req, tenantFilter);
        const sampleFilter = mergeFilterWithCampus(
            { mealDate: dateRange(date), ...tenantFilter },
            buildCampusMongoCondition(targetCampus)
        );
        const menuFilter = {
            ...tenantFilter,
            ...(scopedClassIds !== null ? { classroomId: { $in: scopedClassIds } } : {}),
            status: 'published',
            startDate: { $lt: dateRange(date).$lt },
            endDate: { $gte: dateRange(date).$gte }
        };
        const [inspections, samples, dishes, publishedMenusToday] = await Promise.all([
            FoodInspection.find({ mealDate: dateRange(date), ...tenantFilter }).sort({ mealType: 1 }).lean(),
            FoodSample.find(sampleFilter).sort({ mealType: 1, dishName: 1 }).lean(),
            expectedDishes(date, req, targetCampus),
            Menu.find(menuFilter).select('days allergySubstitutions allergyWarnings').lean()
        ]);
        const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date(`${date}T00:00:00.000Z`).getUTCDay()];
        const publishedByMeal = Object.fromEntries(MEALS.map((m) => [m, new Set(dishes.expected[m] || [])]));
        const allergyTrayDishes = new Set();
        publishedMenusToday.forEach((menu) => {
            const day = menu.days?.find((item) => item.dayOfWeek === weekday);
            if (!day) return;
            MEALS.forEach((meal) => {
                getMealItems(day, meal).forEach((it) => {
                    if (it?.dishName?.trim()) publishedByMeal[meal].add(it.dishName.trim());
                });
            });
            (menu.allergyWarnings || []).forEach((w) => {
                if ((!w.dayOfWeek || w.dayOfWeek === weekday) && w.replacementDishName && w.dishId) {
                    const baseMeal = String(w.mealType || 'lunch').split('.')[0];
                    if (publishedByMeal[baseMeal] && !/khay ăn chế biến riêng|đổi sang|phục vụ suất|chuyển sang|múc riêng/i.test(w.replacementDishName)) {
                        allergyTrayDishes.add(`${baseMeal}:${w.replacementDishName.trim()}`);
                    }
                }
            });
        });
        const publishedExpected = Object.fromEntries(
            MEALS.map((m) => [m, [...publishedByMeal[m]].sort((a, b) => a.localeCompare(b, 'vi'))])
        );
        res.json({
            success: true,
            data: {
                date,
                inspections,
                samples,
                ...dishes,
                publishedExpected,
                allergyTrayDishes: [...allergyTrayDishes]
            }
        });
    } catch (error) { sendError(res, error); }
};

const recordKitchenSafetyStep = async (req, res) => {
    try {
        const date = req.body?.date;
        const mealType = req.params.mealType;
        const step = Number(req.params.step);
        if (!isValidWorkDate(date) || date !== getWorkDate()) throw fail('Chỉ ghi kiểm thực của ngày hiện tại');
        if (!MEALS.includes(mealType) || ![1, 2, 3].includes(step)) throw fail('Bữa hoặc bước kiểm thực không hợp lệ');
        const checks = req.body?.checks;
        if (!checks || typeof checks !== 'object' || Array.isArray(checks)) throw fail('Danh sách mục kiểm tra không hợp lệ');
        const required = step === 1 ? ['sourceVerified', 'packagingPassed', 'sensoryPassed']
            : step === 2 ? ['kitchenHygiene', 'equipmentHygiene', 'staffHygiene', 'rawCookedSeparated', 'cookingVerified']
                : ['sensoryPassed', 'utensilsHygiene'];
        if (required.some((field) => typeof checks[field] !== 'boolean')) throw fail('Cần xác nhận từng mục kiểm tra');
        const passed = required.every((field) => checks[field]);
        const noteInput = req.body?.note ?? '';
        if (typeof noteInput !== 'string') throw fail('Ghi chú kiểm thực không hợp lệ');
        const note = noteInput.trim();
        if (note.length > 500 || (!passed && !note)) throw fail('Mục không đạt phải có ghi chú xử lý, tối đa 500 ký tự');
        const writeCampus = assertCampusWriteAccess(req, req.body?.campusCode || req.body?.campus);
        const effectiveCampus = resolveEffectiveReadCampus(req, req.body?.campusCode || req.body?.campus) || null;
        const tenantFilter = buildTenantFilter(req);
        let inspection = await FoodInspection.findOne({ mealDateKey: date, mealType, ...tenantFilter });
        if (!inspection) {
            if (step !== 1) throw fail('Cần kiểm tra nguyên liệu đầu vào trước', 409);
            inspection = new FoodInspection({
                tenantId: req.tenantId || req.user?.tenantId,
                mealDateKey: date,
                mealDate: startOfWorkDate(date),
                mealType,
                inspectorId: req.user._id,
                inspectorName: req.user.profile?.fullName || req.user.username
            });
        }
        if (inspection.stage === 'ready') throw fail('Bữa đã hoàn tất kiểm thực; không thể ghi đè', 409);
        if (step === 1 && inspection.step2Check?.checkTime) throw fail('Đã sang bước chế biến; không thể sửa lại bước nguyên liệu', 409);
        if (step === 2 && inspection.stage !== 'raw_checked' && !(inspection.stage === 'held' && inspection.step2Check?.checkTime)) throw fail('Cần hoàn tất bước kiểm tra nguyên liệu trước', 409);
        if (step === 3 && inspection.stage !== 'processing_checked' && !(inspection.stage === 'held' && inspection.step3Check?.checkTime)) throw fail('Cần hoàn tất bước kiểm tra chế biến trước', 409);
        if (step === 3 && passed) {
            const dishes = await expectedDishes(date, req, effectiveCampus);
            if (dishes.missingMenus || !dishes.expected[mealType].length) throw fail('Thiếu thực đơn đã công bố hoặc chưa có món cho bữa này', 409);
            if (dishes.allergyConflicts[mealType]) throw fail('Thực đơn bữa này còn xung đột dị ứng theo hồ sơ hiện tại; chưa thể xác nhận phục vụ', 409);
            const sampleStepFilter = mergeFilterWithCampus(
                { mealDate: dateRange(date), mealType, status: 'stored', ...tenantFilter },
                buildCampusMongoCondition(effectiveCampus || writeCampus?.campus || null)
            );
            const samples = await FoodSample.find(sampleStepFilter).select('dishName').lean();
            const sampled = new Set(samples.map((item) => item.dishName.trim().toLocaleLowerCase('vi')));
            const missing = dishes.expected[mealType].filter((name) => !sampled.has(name.toLocaleLowerCase('vi')));
            if (missing.length) throw fail(`Chưa lưu mẫu các món: ${missing.join(', ')}`, 409);
        }
        if (step === 1) inspection.step1Check = { ...checks, note, checkTime: new Date() };
        if (step === 2) inspection.step2Check = { ...checks, note, checkTime: new Date() };
        if (step === 3) inspection.step3Check = { ...checks, note, checkTime: new Date() };
        inspection.stage = passed ? ['raw_checked', 'processing_checked', 'ready'][step - 1] : 'held';
        inspection.stageHistory.push({ stage: `step${step}`, passed, note, userId: req.user._id });
        inspection.inspectorId = req.user._id;
        inspection.inspectorName = req.user.profile?.fullName || req.user.username;
        await inspection.save();
        res.json({ success: true, data: inspection });
    } catch (error) { sendError(res, error); }
};

module.exports = { getKitchenSafetyDay, recordKitchenSafetyStep, expectedDishes };
