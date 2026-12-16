const mongoose = require('mongoose');
const MealServing = require('../models/zone5_nutrition/MealServing');
const KitchenDayClosing = require('../models/zone5_nutrition/KitchenDayClosing');
const Classroom = require('../models/zone3_school/Classroom');
const Menu = require('../models/zone5_nutrition/Menu');
const { calculateDailyServingPlan, checkAllergyAndDiseaseConflicts } = require('../services/nutritionService');
const { getTeacherClassroomIds, hasSchoolWideReadAccessAsync } = require('../services/schoolDataAccessService');
const { getWorkDate, isValidWorkDate, startOfWorkDate, addWorkDays } = require('../utils/dateHelpers');
const { publishCampusRealtimeEvent } = require('../services/realtimeCampusEventHubService');
const { buildTenantFilter } = require('../services/tenantFilterService');
const {
    findCampusInTenant,
    buildCampusMongoCondition,
    mergeFilterWithCampus,
    assertCampusWriteAccess,
    getScopedClassroomIds
} = require('../services/campusScopeService');

const fail = (message, status = 400) => Object.assign(new Error(message), { status, statusCode: status });
const sendError = (res, error) => {
    if (error?.name === 'ValidationError') {
        const firstMsg = Object.values(error.errors || {})[0]?.message;
        return res.status(422).json({ message: firstMsg || 'Dữ liệu suất ăn không hợp lệ' });
    }
    const conflict = error.name === 'VersionError' || error.code === 11000;
    const status = error.status || error.statusCode || (conflict ? 409 : 500);
    return res.status(status).json({
        message: (error.status || error.statusCode)
            ? error.message
            : conflict
                ? 'Dữ liệu suất ăn vừa thay đổi; vui lòng tải lại và thử lại'
                : 'Không thể xử lý suất ăn'
    });
};
const validCount = (value) => Number.isSafeInteger(value) && value >= 0;
const readServingInput = (body) => {
    const count = body?.count;
    const note = body?.note ?? '';
    if (!validCount(count)) throw fail('Số suất phải là số nguyên không âm; không được bỏ trống');
    if (typeof note !== 'string' || note.trim().length > 500) throw fail('Ghi chú không hợp lệ hoặc vượt quá 500 ký tự');
    return { count, note: note.trim() };
};
const checkDate = (date) => {
    if (!isValidWorkDate(date)) throw fail('Ngày phục vụ không hợp lệ');
    return date;
};
const onlyToday = (date) => {
    if (date !== getWorkDate()) throw fail('Chỉ ghi nhận suất của ngày hiện tại', 409);
};
const ensureOpenDay = async (date, req = null, targetCampus = null) => {
    const baseFilter = { dateKey: date, ...(req ? buildTenantFilter(req) : {}) };
    const filter = targetCampus
        ? mergeFilterWithCampus(baseFilter, buildCampusMongoCondition(targetCampus))
        : baseFilter;
    if (await KitchenDayClosing.exists(filter)) throw fail('Ngày bếp của phân hiệu đã chốt; không thể sửa suất ăn', 409);
};
const ensureClassroom = async (classroomId, req = null) => {
    if (!mongoose.isValidObjectId(classroomId)) throw fail('Lớp không hợp lệ');
    const filter = { _id: classroomId, status: 'active', ...(req ? buildTenantFilter(req) : {}) };
    const classroom = await Classroom.findOne(filter).select('name campus campusCode homeroomTeacherId teachers').lean();
    if (!classroom) throw fail('Không tìm thấy lớp đang hoạt động', 404);
    let targetCampus = null;
    const uid = String(req?.user?._id || '');
    const isAssignedTeacher =
        req?.user?.role === 'teacher' &&
        uid &&
        (String(classroom.homeroomTeacherId || '') === uid ||
            (Array.isArray(classroom.teachers) && classroom.teachers.some((t) => String(t?.teacherId || '') === uid)));
    if (req && !isAssignedTeacher) {
        const verified = assertCampusWriteAccess(req, classroom.campusCode || classroom.campus);
        targetCampus = verified.campus;
    } else {
        targetCampus = findCampusInTenant(req?.tenant || null, classroom.campusCode || classroom.campus);
    }
    return { ...classroom, targetCampus };
};
const ensurePublishedSafeMenu = async (classroomId, date, req = null) => {
    const start = startOfWorkDate(date);
    const end = startOfWorkDate(addWorkDays(date, 1));
    const filter = { classroomId, status: 'published', startDate: { $lt: end }, endDate: { $gte: start }, ...(req ? buildTenantFilter(req) : {}) };
    const menu = await Menu.findOne(filter).lean();
    const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date(`${date}T00:00:00.000Z`).getUTCDay()];
    const day = menu?.days?.find((item) => item.dayOfWeek === weekday);
    if (!day) throw fail('Lớp chưa có thực đơn được công bố cho ngày này', 409);
    const tenantId = req?.tenantId || req?.user?.tenantId || null;
    const isSharedOrSubMode = Boolean(
        menu.sharedGroupKey
        || (menu.menuScope && menu.menuScope !== 'single_class')
        || (Array.isArray(menu.allergySubstitutions) && menu.allergySubstitutions.length > 0)
    );
    if (!isSharedOrSubMode) {
        const conflicts = await checkAllergyAndDiseaseConflicts(classroomId, [day], tenantId, menu.allergySubstitutions || []);
        if (conflicts.some((w) => !w.resolved)) {
            throw fail('Thực đơn lớp còn xung đột dị ứng; cần điều chỉnh và phê duyệt lại trước khi ghi nhận nấu', 409);
        }
    }
};

const getMealServings = async (req, res) => {
    try {
        const date = checkDate(req.query.date || getWorkDate());
        const tenantFilter = buildTenantFilter(req);
        const query = { dateKey: date, ...tenantFilter };
        const scopedClassIds = await getScopedClassroomIds(req, tenantFilter);
        if (req.user.role === 'teacher' && !(await hasSchoolWideReadAccessAsync(req.user, req))) {
            const teacherClassIds = await getTeacherClassroomIds(req.user, req);
            if (scopedClassIds !== null) {
                const scopedSet = new Set(scopedClassIds.map(String));
                query.classroomId = { $in: teacherClassIds.filter((id) => scopedSet.has(String(id))) };
            } else {
                query.classroomId = { $in: teacherClassIds };
            }
        } else if (scopedClassIds !== null) {
            query.classroomId = { $in: scopedClassIds };
        }
        const data = await MealServing.find(query).sort({ classroomId: 1 }).lean();
        res.json({ success: true, data });
    } catch (error) { sendError(res, error); }
};

const recordCooked = async (req, res) => {
    try {
        const date = checkDate(req.body?.date);
        onlyToday(date);
        const classroom = await ensureClassroom(req.params.classroomId, req);
        await ensureOpenDay(date, req, classroom.targetCampus);
        const { count, note } = readServingInput(req.body);
        if (count <= 0) throw fail('Số suất đã nấu phải lớn hơn 0.', 422);
        const plan = await calculateDailyServingPlan(date, [classroom._id], req.tenantId || req.user?.tenantId);
        const planned = plan.classBreakdown.find((item) => String(item.classroomId) === String(classroom._id))?.recommendedServings || 0;
        if (count !== planned && !note) throw fail('Số suất nấu khác điểm danh; cần nhập lý do', 409);
        await ensurePublishedSafeMenu(classroom._id, date, req);
        let record = await MealServing.findOne({ dateKey: date, classroomId: classroom._id, ...buildTenantFilter(req) });
        if (record?.deliveredAt) throw fail('Suất đã giao lớp; không thể sửa số suất nấu', 409);
        if (!record) record = new MealServing({ tenantId: req.tenantId || req.user?.tenantId, dateKey: date, classroomId: classroom._id, plannedAtCook: planned, cookedCount: count, cookedBy: req.user._id });
        record.plannedAtCook = planned;
        record.cookedCount = count;
        record.cookedBy = req.user._id;
        record.history.push({ action: 'cooked', count, note, userId: req.user._id });
        await record.save();
        const tid = req.tenantId || req.user?.tenantId;
        if (tid) {
            publishCampusRealtimeEvent(tid, {
                type: 'KITCHEN_SERVING_SYNC',
                category: 'KITCHEN_SERVING_SYNC',
                tone: 'info',
                title: 'Bếp đã nấu suất ăn',
                message: `Bếp đã ghi nhận nấu ${count} suất cho lớp ${classroom.name}.`
            });
        }
        res.json({ success: true, data: record });
    } catch (error) { sendError(res, error); }
};

const recordDelivered = async (req, res) => {
    try {
        const date = checkDate(req.body?.date);
        onlyToday(date);
        const classroom = await ensureClassroom(req.params.classroomId, req);
        await ensureOpenDay(date, req, classroom.targetCampus);
        const { count, note } = readServingInput(req.body);
        if (count <= 0) throw fail('Số suất giao lớp phải lớn hơn 0.', 422);
        const record = await MealServing.findOne({ dateKey: date, classroomId: req.params.classroomId, ...buildTenantFilter(req) });
        if (!record || record.cookedCount === null || record.cookedCount === undefined) {
            throw fail('Cần ghi nhận số suất thực nấu trước khi giao lớp', 409);
        }
        if (record.receivedAt) throw fail('Lớp đã xác nhận nhận suất; không thể sửa lần giao', 409);
        if (count > record.cookedCount) throw fail('Số suất giao không thể lớn hơn số suất đã nấu', 409);
        if (count !== record.cookedCount && !note) throw fail('Số suất giao khác số suất đã nấu; cần nhập lý do', 409);
        record.deliveredCount = count;
        record.deliveredBy = req.user._id;
        record.deliveredAt = new Date();
        record.history.push({ action: 'delivered', count, note, userId: req.user._id });
        await record.save();
        const tid = req.tenantId || req.user?.tenantId;
        if (tid) {
            publishCampusRealtimeEvent(tid, {
                type: 'KITCHEN_SERVING_SYNC',
                category: 'KITCHEN_SERVING_SYNC',
                tone: 'info',
                title: 'Bếp đã giao suất ăn xuống lớp',
                message: `Bếp vừa bàn giao ${count} suất ăn xuống lớp ${classroom.name}.`
            });
        }
        res.json({ success: true, data: record });
    } catch (error) { sendError(res, error); }
};

const confirmReceived = async (req, res) => {
    try {
        const date = checkDate(req.body?.date);
        onlyToday(date);
        const classroom = await ensureClassroom(req.params.classroomId, req);
        await ensureOpenDay(date, req, classroom.targetCampus);
        const allowed = await getTeacherClassroomIds(req.user, req);
        if (!allowed.includes(String(req.params.classroomId))) throw fail('Bạn không phụ trách lớp này', 403);
        const { count, note } = readServingInput(req.body);
        if (count <= 0) throw fail('Số suất lớp nhận phải lớn hơn 0.', 422);
        const record = await MealServing.findOne({ dateKey: date, classroomId: req.params.classroomId, ...buildTenantFilter(req) });
        if (!record?.deliveredAt) throw fail('Bếp chưa ghi nhận giao suất cho lớp', 409);
        if (record.receivedAt) throw fail('Lớp đã xác nhận nhận suất', 409);
        if (count > record.deliveredCount) throw fail('Số suất nhận không thể lớn hơn số suất bếp đã giao', 409);
        if (count !== record.deliveredCount && !note) throw fail('Số suất nhận khác số suất bếp giao; cần nhập lý do', 409);
        record.receivedCount = count;
        record.receivedBy = req.user._id;
        record.receivedAt = new Date();
        record.history.push({ action: 'received', count, note, userId: req.user._id });
        await record.save();
        const tid = req.tenantId || req.user?.tenantId;
        if (tid) {
            publishCampusRealtimeEvent(tid, {
                type: 'KITCHEN_SERVING_SYNC',
                category: 'KITCHEN_SERVING_SYNC',
                tone: 'info',
                title: 'Lớp đã xác nhận nhận suất',
                message: `Lớp ${classroom.name} đã xác nhận nhận ${count} suất ăn.`
            });
        }
        res.json({ success: true, data: record });
    } catch (error) { sendError(res, error); }
};

module.exports = { getMealServings, recordCooked, recordDelivered, confirmReceived };
