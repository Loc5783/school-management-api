'use strict';

/**
 * @fileoverview Dịch vụ trung tâm xử lý:
 * 1. Quy tắc khóa sổ Báo cắt suất trước 1 ngày (mốc 16:00 GMT+7 hôm trước) & Duyệt ngoại lệ.
 * 2. Công thức quy đổi tỷ trọng khấu trừ tiền ăn theo bữa (Sáng 25%, Trưa 50%, Xế 25%, trần 100%/ngày).
 * 3. Cô giáo chủ nhiệm bấm "Chốt sĩ số báo Bếp buổi sáng" (mốc 08:30 GMT+7) và phát hiện trẻ đi muộn bổ sung suất.
 * 4. Tách chính xác Suất thường vs Khay thay thế dị ứng (chỉ tách khi thực đơn ngày/bữa đó chạm dị nguyên) vs Tự mang đồ ăn riêng (`bring_own_meal`).
 */

const ClassMealCancellation = require('../models/zone5_nutrition/ClassMealCancellation');
const MealServing = require('../models/zone5_nutrition/MealServing');
const KitchenDayClosing = require('../models/zone5_nutrition/KitchenDayClosing');
const AccountingPeriod = require('../models/zone4_finance/AccountingPeriod');
const Classroom = require('../models/zone3_school/Classroom');
const { findCampusInTenant, buildCampusMongoCondition, mergeFilterWithCampus } = require('./campusScopeService');
const { publishCampusRealtimeEvent } = require('./realtimeCampusEventHubService');
const Student = require('../models/zone3_school/Student');
const User = require('../models/zone1_system/User');
const Notification = require('../models/zone1_system/Notification');
const {
    DEFAULT_SCHOOL_TIMEZONE,
    addWorkDays,
    getWorkDate,
    isValidWorkDate,
    startOfWorkDate
} = require('../utils/dateHelpers');
const { isValidObjectId } = require('../utils/idValidation');

const VALID_MEAL_KEYS = ['breakfast', 'morningSnack', 'lunch', 'afternoonSnack'];

const MEAL_LABELS_VI = {
    breakfast: 'Bữa sáng',
    morningSnack: 'Phụ sáng',
    lunch: 'Bữa trưa',
    afternoonSnack: 'Bữa xế chiều'
};

const EVENT_TYPE_LABELS_VI = {
    class_party: 'Liên hoan lớp',
    field_trip: 'Dã ngoại / Ngoại khóa',
    birthday_event: 'Sinh nhật tháng',
    school_event: 'Sự kiện nhà trường',
    other: 'Hoạt động riêng của lớp'
};

/**
 * Tỷ trọng hoàn tiền ăn của từng bữa so với đơn giá 1 ngày ăn bán trú chuẩn (`dailyMealRate = baseMealFee / 22`).
 * - Sáng: 25% (0.25)
 * - Trưa chính: 50% (0.50)
 * - Xế chiều: 25% (0.25)
 * - Phụ sáng đi kèm bữa sáng/trưa nên không vượt trần 1.0 ngày ăn.
 */
const MEAL_CREDIT_WEIGHTS = {
    breakfast: 0.25,
    morningSnack: 0,
    lunch: 0.5,
    afternoonSnack: 0.25
};

// Khóa sổ báo cắt suất ngày hôm sau lúc 16:00 (GMT+7) ngày hôm trước
const CANCEL_CUTOFF_HOUR_VN = 16;
const CANCEL_CUTOFF_MINUTE_VN = 0;

// Mốc chốt điểm danh báo Bếp buổi sáng lúc 08:30 (GMT+7)
const MORNING_REPORT_CUTOFF_MINUTES_VN = 8 * 60 + 30;

const buildHttpError = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

/**
 * Lấy ngày làm việc `YYYY-MM-DD` và số phút trong ngày (`0..1439`) theo giờ Việt Nam (`Asia/Ho_Chi_Minh`).
 *
 * @param {Date} [nowDate] - Thời điểm cần quy đổi (hỗ trợ truyền mốc giả lập khi chạy unit test)
 * @returns {{ dateKey: string, minutesOfDay: number, hour: number, minute: number }}
 */
const getVietnamClockParts = (nowDate = new Date()) => {
    const dateKey = getWorkDate(nowDate, DEFAULT_SCHOOL_TIMEZONE);
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: DEFAULT_SCHOOL_TIMEZONE,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
    }).formatToParts(nowDate);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value || 0);
    const minute = Number(parts.find((p) => p.type === 'minute')?.value || 0);
    return {
        dateKey,
        hour,
        minute,
        minutesOfDay: hour * 60 + minute
    };
};

/**
 * Tính hệ số ngày ăn được khấu trừ (`0` -> `1.0`) từ danh sách các bữa bị cắt và chính sách tài chính.
 *
 * @param {string[]} cancelledMeals
 * @param {string} billingPolicy - `'convert_to_party_fund' | 'refund_to_parent'`
 * @returns {number}
 */
const computeMealCreditWeight = (cancelledMeals = [], billingPolicy = 'convert_to_party_fund') => {
    if (billingPolicy !== 'refund_to_parent') return 0;
    const uniqueMeals = [...new Set((cancelledMeals || []).filter((m) => VALID_MEAL_KEYS.includes(m)))];
    const sum = uniqueMeals.reduce((acc, meal) => acc + (MEAL_CREDIT_WEIGHTS[meal] || 0), 0);
    // Nếu cắt đủ 3 bữa chính/phụ hoặc có cả 4 slot thì làm tròn tối đa 1.0 ngày ăn
    return Math.min(1, Math.round(sum * 100) / 100);
};

/**
 * Kiểm tra ngày phục vụ chưa bị khóa sổ Bếp cuối ngày (`KitchenDayClosing`)
 * và lớp học chưa được Bếp bàn giao suất ăn (`deliveredAt` / `receivedAt`).
 */
const assertKitchenServiceMutable = async ({ tenantFilter, classroomId, dateKey, actionLabel }) => {
    let closingQuery = { ...tenantFilter, dateKey };
    if (classroomId) {
        const cls = await Classroom.findOne({ ...tenantFilter, _id: classroomId })
            .select('campus campusCode')
            .lean();
        if (cls) {
            const rawCode = String(cls.campusCode || '').trim().toUpperCase();
            const rawName = String(cls.campus || '').trim();
            const targetCampus =
                (rawCode && rawCode !== 'CS-CHINH')
                    ? { code: rawCode, name: rawName || rawCode }
                    : (findCampusInTenant(null, rawCode || rawName) || { code: 'CS-CHINH', name: 'Cơ sở chính' });
            closingQuery = mergeFilterWithCampus(closingQuery, buildCampusMongoCondition(targetCampus));
        }
    }

    const [dayClosed, servingRecord] = await Promise.all([
        KitchenDayClosing.exists(closingQuery),
        classroomId
            ? MealServing.findOne({ ...tenantFilter, classroomId, dateKey })
                .select('deliveredAt receivedAt')
                .lean()
            : Promise.resolve(null)
    ]);

    if (dayClosed) {
        throw buildHttpError(
            `Ngày bếp ${dateKey} đã chốt sổ đối chiếu cuối ngày; không thể ${actionLabel}.`,
            409
        );
    }
    if (servingRecord?.deliveredAt || servingRecord?.receivedAt) {
        throw buildHttpError(
            `Bếp đã bàn giao suất ăn ngày ${dateKey} xuống lớp; không thể ${actionLabel}.`,
            409
        );
    }
};

/**
 * Ngăn sửa đổi phiếu báo cắt suất có ảnh hưởng tài chính thuộc tháng đã khóa kỳ kế toán (`AccountingPeriod`).
 */
const assertAccountingMonthOpen = async ({ tenantFilter, dateKey, actionLabel }) => {
    const monthKey = String(dateKey || '').slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey)) return;
    const isClosed = await AccountingPeriod.exists({
        ...tenantFilter,
        month: monthKey,
        status: 'closed'
    });
    if (isClosed) {
        throw buildHttpError(
            `Kỳ kế toán tháng ${monthKey} đã khóa sổ; không thể ${actionLabel}.`,
            409
        );
    }
};

/**
 * Kiểm tra thời điểm gửi phiếu báo cắt suất cho ngày `targetDateKey` có nằm trước hạn khóa sổ 16:00 hôm trước không.
 *
 * @param {string} targetDateKey - Ngày áp dụng cắt suất (`YYYY-MM-DD`)
 * @param {Date} [nowDate] - Thời điểm hiện tại
 * @returns {{ isBeforeCutoff: boolean, isPastOrToday: boolean, isStrictlyPast: boolean, isToday: boolean, cutoffDateKey: string, cutoffLabelVi: string }}
 */
const evaluateCancellationCutoff = (targetDateKey, nowDate = new Date()) => {
    const clock = getVietnamClockParts(nowDate);
    if (targetDateKey <= clock.dateKey) {
        return {
            isBeforeCutoff: false,
            isPastOrToday: true,
            isStrictlyPast: targetDateKey < clock.dateKey,
            isToday: targetDateKey === clock.dateKey,
            cutoffDateKey: addWorkDays(targetDateKey, -1, DEFAULT_SCHOOL_TIMEZONE),
            cutoffLabelVi: '16:00 ngày hôm trước'
        };
    }

    const dayBeforeTarget = addWorkDays(targetDateKey, -1, DEFAULT_SCHOOL_TIMEZONE);
    const cutoffMinutes = CANCEL_CUTOFF_HOUR_VN * 60 + CANCEL_CUTOFF_MINUTE_VN;

    let isBeforeCutoff = true;
    if (clock.dateKey > dayBeforeTarget) {
        isBeforeCutoff = false;
    } else if (clock.dateKey === dayBeforeTarget && clock.minutesOfDay > cutoffMinutes) {
        isBeforeCutoff = false;
    }

    const [y, m, d] = dayBeforeTarget.split('-');
    return {
        isBeforeCutoff,
        isPastOrToday: false,
        isStrictlyPast: false,
        isToday: false,
        cutoffDateKey: dayBeforeTarget,
        cutoffLabelVi: `16:00 ngày ${d}/${m}/${y}`
    };
};

const formatMealsLabelVi = (meals = []) =>
    meals.map((m) => MEAL_LABELS_VI[m] || m).join(', ');

/**
 * Tạo phiếu Báo cắt suất ăn cho lớp (Liên hoan / Dã ngoại / Sự kiện).
 * - Nếu người tạo là BGH / Admin / Bếp trưởng: Hiệu lực ngay (`approved`).
 * - Nếu người tạo là Giáo viên chủ nhiệm:
 *   + Trước 16:00 hôm trước -> `approved` ngay.
 *   + Sau 16:00 hôm trước (nhưng vẫn trước ngày diễn ra) -> `pending_approval` chờ BGH / Bếp trưởng duyệt ngoại lệ.
 *
 * @param {Object} params
 * @param {Object} params.payload - Dữ liệu phiếu cắt suất từ client
 * @param {Object} params.actorUser - `req.user`
 * @param {Object} params.tenantFilter - Bộ lọc multi-tenant chuẩn từ `buildTenantFilter(req)`
 * @param {ObjectId|null} params.tenantId - ID trường SaaS
 * @param {Date} [params.nowDate] - Thời điểm thực hiện (phục vụ kiểm thử khóa sổ 16:00)
 */
const createClassMealCancellation = async ({
    payload = {},
    actorUser,
    tenantFilter,
    tenantId = null,
    nowDate = new Date()
}) => {
    const {
        classroomId,
        targetDateKey,
        cancelledMeals,
        scope = 'entire_class',
        studentIds = [],
        eventType = 'class_party',
        title,
        reason = '',
        billingPolicy = 'convert_to_party_fund'
    } = payload;

    // Bước 1: Kiểm duyệt dữ liệu đầu vào (Guard Clauses)
    if (!classroomId || !isValidObjectId(classroomId)) {
        throw buildHttpError('Lớp học báo cắt suất không hợp lệ', 400);
    }
    if (!isValidWorkDate(targetDateKey)) {
        throw buildHttpError('Ngày áp dụng báo cắt suất không hợp lệ (YYYY-MM-DD)', 400);
    }
    const cleanMeals = [...new Set((Array.isArray(cancelledMeals) ? cancelledMeals : []).filter((m) => VALID_MEAL_KEYS.includes(m)))];
    if (!cleanMeals.length) {
        throw buildHttpError('Vui lòng chọn ít nhất 1 bữa ăn cần cắt suất (Sáng, Phụ sáng, Trưa hoặc Xế chiều)', 422);
    }
    if (!['entire_class', 'selected_students'].includes(scope)) {
        throw buildHttpError('Phạm vi cắt suất không hợp lệ', 422);
    }
    if (!['convert_to_party_fund', 'refund_to_parent'].includes(billingPolicy)) {
        throw buildHttpError('Chế độ đối soát tiền ăn không hợp lệ', 422);
    }

    const cutoffInfo = evaluateCancellationCutoff(targetDateKey, nowDate);
    const isPrivilegedBypass = ['admin', 'principal', 'chef'].includes(actorUser?.role);
    // Cấm tuyệt đối mọi vai trò tạo phiếu cắt suất lùi về ngày trong quá khứ
    if (cutoffInfo.isStrictlyPast) {
        throw buildHttpError(
            `Không thể tạo phiếu báo cắt suất lùi về ngày đã qua (${targetDateKey}).`,
            422
        );
    }
    if (cutoffInfo.isToday && !isPrivilegedBypass) {
        throw buildHttpError(
            'Cô giáo chỉ được báo cắt suất trước ít nhất 1 ngày. Trường hợp khẩn cấp trong ngày vui lòng báo trực tiếp Ban Giám hiệu hoặc Bếp trưởng.',
            422
        );
    }

    const classroom = await Classroom.findOne({ _id: classroomId, status: 'active', ...tenantFilter })
        .select('_id name homeroomTeacherId')
        .lean();
    if (!classroom) {
        throw buildHttpError('Không tìm thấy lớp học đang hoạt động trong phạm vi trường', 404);
    }

    await assertAccountingMonthOpen({
        tenantFilter,
        dateKey: targetDateKey,
        actionLabel: 'tạo phiếu báo cắt suất'
    });
    if (cutoffInfo.isToday) {
        await assertKitchenServiceMutable({
            tenantFilter,
            classroomId: classroom._id,
            dateKey: targetDateKey,
            actionLabel: 'tạo phiếu báo cắt suất trong ngày'
        });
    }

    // Bước 2: Kiểm tra danh sách học sinh nếu cắt theo nhóm trẻ cụ thể
    let resolvedStudentIds = [];
    let resolvedStudentNames = [];
    if (scope === 'selected_students') {
        const uniqueRawIds = [...new Set((Array.isArray(studentIds) ? studentIds : []).map(String).filter(isValidObjectId))];
        if (!uniqueRawIds.length) {
            throw buildHttpError('Vui lòng chọn ít nhất 1 học sinh khi báo cắt suất theo từng bé', 422);
        }
        const matchedStudents = await Student.find({
            ...tenantFilter,
            classroomId: classroom._id,
            _id: { $in: uniqueRawIds },
            status: 'enrolled'
        }).select('_id fullName').lean();

        if (matchedStudents.length !== uniqueRawIds.length) {
            throw buildHttpError('Có học sinh được chọn không thuộc lớp hoặc không còn theo học', 422);
        }
        resolvedStudentIds = matchedStudents.map((s) => s._id);
        resolvedStudentNames = matchedStudents.map((s) => s.fullName);
    }

    // Bước 3: Chống tạo trùng phiếu cắt cả lớp đè lên cùng bữa đã có hiệu lực trong ngày đó
    const overlapping = await ClassMealCancellation.findOne({
        ...tenantFilter,
        classroomId: classroom._id,
        targetDateKey,
        status: { $in: ['approved', 'pending_approval'] },
        cancelledMeals: { $in: cleanMeals },
        ...(scope === 'selected_students'
            ? { $or: [{ scope: 'entire_class' }, { studentIds: { $in: resolvedStudentIds } }] }
            : {})
    }).lean();

    if (overlapping) {
        throw buildHttpError(
            `Lớp ${classroom.name} đã có phiếu báo cắt suất (${overlapping.cancellationCode}) trùng bữa vào ngày ${targetDateKey}. Hãy hủy phiếu cũ trước nếu muốn đổi kế hoạch.`,
            409
        );
    }

    // Bước 4: Quyết định trạng thái phê duyệt theo mốc khóa sổ 16:00 hôm trước
    const isLateAfterCutoff = !cutoffInfo.isBeforeCutoff;
    const initialStatus = isPrivilegedBypass || cutoffInfo.isBeforeCutoff ? 'approved' : 'pending_approval';
    const mealCreditWeight = computeMealCreditWeight(cleanMeals, billingPolicy);
    const cleanTitle = String(title || EVENT_TYPE_LABELS_VI[eventType] || 'Liên hoan lớp').trim().slice(0, 160);
    const actorName = actorUser?.profile?.fullName || actorUser?.username || 'Giáo viên';
    const dateCompact = targetDateKey.replaceAll('-', '');
    const cancellationCode = `CS-${dateCompact}-${String(Date.now()).slice(-5)}`;

    const created = await ClassMealCancellation.create({
        ...(tenantId ? { tenantId } : { tenantId: null }),
        cancellationCode,
        classroomId: classroom._id,
        className: classroom.name,
        targetDateKey,
        targetDate: startOfWorkDate(targetDateKey, DEFAULT_SCHOOL_TIMEZONE),
        cancelledMeals: cleanMeals,
        scope,
        studentIds: resolvedStudentIds,
        studentNames: resolvedStudentNames,
        eventType: EVENT_TYPE_LABELS_VI[eventType] ? eventType : 'other',
        title: cleanTitle,
        reason: String(reason || '').trim().slice(0, 500),
        billingPolicy,
        mealCreditWeight,
        isLateAfterCutoff,
        status: initialStatus,
        createdBy: actorUser._id,
        createdByName: actorName,
        ...(initialStatus === 'approved' && isPrivilegedBypass && isLateAfterCutoff
            ? {
                reviewedBy: actorUser._id,
                reviewedByName: actorName,
                reviewedAt: nowDate,
                reviewNote: 'Ban Giám hiệu / Bếp trưởng tạo trực tiếp'
            }
            : {})
    });

    // Bước 5: Gửi thông báo tức thời tới Bếp, BGH, Kế toán (nếu có hoàn phí) & Phụ huynh lớp (khi đã approved)
    await dispatchCancellationNotifications({
        cancellation: created,
        classroom,
        actorUser,
        tenantFilter,
        tenantId
    });

    return created;
};

/**
 * Gửi thông báo nội bộ & thông báo Phụ huynh khi phiếu cắt suất được tạo hoặc duyệt.
 */
const dispatchCancellationNotifications = async ({
    cancellation,
    classroom,
    actorUser,
    tenantFilter,
    tenantId
}) => {
    try {
        const mealsText = formatMealsLabelVi(cancellation.cancelledMeals);
        const [y, m, d] = cancellation.targetDateKey.split('-');
        const vnDate = `${d}/${m}/${y}`;
        const scopeText = cancellation.scope === 'entire_class'
            ? `Cả lớp ${classroom.name}`
            : `${cancellation.studentIds.length} học sinh lớp ${classroom.name}`;

        const staffRoles = cancellation.status === 'pending_approval'
            ? ['admin', 'principal', 'chef']
            : ['admin', 'principal', 'chef', ...(cancellation.billingPolicy === 'refund_to_parent' ? ['accountant'] : [])];

        const staffUsers = await User.find({
            ...tenantFilter,
            status: 'active',
            role: { $in: staffRoles }
        }).select('_id role').lean();

        const notifDocs = staffUsers
            .filter((u) => String(u._id) !== String(actorUser?._id))
            .map((u) => ({
                ...(tenantId ? { tenantId } : {}),
                recipientId: u._id,
                createdBy: actorUser?._id,
                title: cancellation.status === 'pending_approval'
                    ? `Duyệt ngoại lệ cắt suất quá 16:00 — Lớp ${classroom.name} (${vnDate})`
                    : `Báo cắt suất Bếp: ${scopeText} ngày ${vnDate}`,
                message: cancellation.status === 'pending_approval'
                    ? `${cancellation.createdByName} gửi phiếu cắt ${mealsText} ngày ${vnDate} (${cancellation.title}) sau 16:00 khóa sổ. Vui lòng kiểm tra nguyên liệu và phê duyệt.`
                    : `${scopeText} báo cắt ${mealsText} ngày ${vnDate} (${cancellation.title}). Bếp tự động giảm suất nấu tương ứng.`,
                type: 'nutrition',
                link: u.role === 'accountant'
                    ? '/finance'
                    : u.role === 'chef'
                        ? '/kitchen'
                        : '/nutrition?tab=menus'
            }));

        // Thông báo lên Cổng Phụ huynh khi phiếu đã có hiệu lực (approved)
        if (cancellation.status === 'approved') {
            const studentFilter = {
                ...tenantFilter,
                classroomId: classroom._id,
                status: 'enrolled',
                ...(cancellation.scope === 'selected_students' ? { _id: { $in: cancellation.studentIds } } : {})
            };
            const affectedStudents = await Student.find(studentFilter).select('_id parents').lean();
            const affectedIdStrings = affectedStudents.map((s) => String(s._id));
            const directParentUserIds = affectedStudents
                .flatMap((s) => (s.parents || []).map((p) => p?.userId).filter(Boolean))
                .map(String);

            const parentUsers = affectedIdStrings.length
                ? await User.find({
                    ...tenantFilter,
                    role: 'parent',
                    status: 'active',
                    $or: [
                        { 'parentInfo.studentIds': { $in: affectedStudents.map((s) => s._id) } },
                        ...(directParentUserIds.length ? [{ _id: { $in: directParentUserIds } }] : [])
                    ]
                }).select('_id').lean()
                : [];

            const billingText = cancellation.billingPolicy === 'refund_to_parent'
                ? 'Định mức tiền ăn bữa cắt sẽ được tự động khấu trừ vào kỳ học phí kế tiếp.'
                : 'Định mức tiền ăn bữa đó được chuyển sang chuẩn bị buổi liên hoan/hoạt động của lớp.';

            parentUsers.forEach((pu) => {
                notifDocs.push({
                    ...(tenantId ? { tenantId } : {}),
                    recipientId: pu._id,
                    createdBy: actorUser?._id,
                    title: `Thông báo lịch ăn lớp ${classroom.name} ngày ${vnDate}`,
                    message: `Lớp ${classroom.name} tổ chức "${cancellation.title}" nên tạm cắt ${mealsText} của Bếp bán trú ngày ${vnDate}. ${billingText}`,
                    type: 'nutrition',
                    link: '/parent-portal'
                });
            });
        }

        if (notifDocs.length > 0) {
            await Notification.insertMany(notifDocs, { ordered: false }).catch(() => {});
        }
    } catch {
        // Không làm gián đoạn giao dịch chính nếu gửi thông báo phụ gặp sự cố
    }
};

/**
 * Phê duyệt hoặc Từ chối phiếu báo cắt suất gửi muộn sau 16:00 (dành cho BGH / Admin / Bếp trưởng).
 */
const reviewClassMealCancellation = async ({
    cancellationId,
    decision,
    reviewNote = '',
    actorUser,
    tenantFilter,
    tenantId = null,
    nowDate = new Date()
}) => {
    if (!isValidObjectId(cancellationId)) {
        throw buildHttpError('ID phiếu báo cắt suất không hợp lệ', 400);
    }
    if (!['approved', 'rejected'].includes(decision)) {
        throw buildHttpError('Quyết định duyệt chỉ có thể là approved hoặc rejected', 400);
    }

    const doc = await ClassMealCancellation.findOne({ _id: cancellationId, ...tenantFilter });
    if (!doc) {
        throw buildHttpError('Không tìm thấy phiếu báo cắt suất', 404);
    }
    if (doc.status !== 'pending_approval') {
        throw buildHttpError('Phiếu này không còn ở trạng thái chờ duyệt ngoại lệ', 409);
    }

    const clock = getVietnamClockParts(nowDate);
    if (decision === 'approved') {
        if (doc.targetDateKey < clock.dateKey) {
            throw buildHttpError(
                `Phiếu báo cắt suất đã quá ngày áp dụng (${doc.targetDateKey}); chỉ có thể Từ chối hoặc Hủy phiếu để không làm sai lệch đối soát tiền ăn.`,
                409
            );
        }
        await assertAccountingMonthOpen({
            tenantFilter,
            dateKey: doc.targetDateKey,
            actionLabel: 'phê duyệt phiếu báo cắt suất'
        });
        if (doc.targetDateKey === clock.dateKey) {
            await assertKitchenServiceMutable({
                tenantFilter,
                classroomId: doc.classroomId,
                dateKey: doc.targetDateKey,
                actionLabel: 'phê duyệt phiếu cắt suất sau khi Bếp đã giao suất'
            });
        }
    }

    const actorName = actorUser?.profile?.fullName || actorUser?.username || 'Ban Giám hiệu';
    doc.status = decision;
    doc.reviewedBy = actorUser._id;
    doc.reviewedByName = actorName;
    doc.reviewedAt = nowDate;
    doc.reviewNote = String(reviewNote || '').trim().slice(0, 500);
    await doc.save();

    const classroom = await Classroom.findOne({ _id: doc.classroomId, ...tenantFilter }).select('_id name').lean();
    if (decision === 'approved' && classroom) {
        await dispatchCancellationNotifications({
            cancellation: doc,
            classroom,
            actorUser,
            tenantFilter,
            tenantId
        });
    }

    if (doc.createdBy) {
        await Notification.create({
            ...(tenantId ? { tenantId } : {}),
            recipientId: doc.createdBy,
            createdBy: actorUser._id,
            title: decision === 'approved'
                ? `Đã duyệt cắt suất lớp ${doc.className} (${doc.targetDateKey})`
                : `Từ chối cắt suất muộn lớp ${doc.className} (${doc.targetDateKey})`,
            message: decision === 'approved'
                ? `${actorName} đã phê duyệt ngoại lệ phiếu cắt suất "${doc.title}". Bếp đã cập nhật giảm suất nấu.`
                : `${actorName} chưa thể duyệt phiếu cắt suất muộn "${doc.title}"${doc.reviewNote ? `: ${doc.reviewNote}` : ' do Bếp đã chốt đơn thực phẩm tươi.'}`,
            type: 'nutrition',
            link: `/attendance/class/${doc.classroomId}`
        }).catch(() => {});
    }

    return doc;
};

/**
 * Hủy phiếu báo cắt suất (Cô giáo chỉ được hủy trước hạn khóa sổ 16:00 hôm trước hoặc khi phiếu đang `pending_approval`;
 * BGH / Admin / Bếp trưởng có thể hủy trước khi Bếp chốt sổ cuối ngày).
 */
const cancelClassMealCancellation = async ({
    cancellationId,
    actorUser,
    tenantFilter,
    tenantId = null,
    nowDate = new Date()
}) => {
    if (!isValidObjectId(cancellationId)) {
        throw buildHttpError('ID phiếu báo cắt suất không hợp lệ', 400);
    }
    const doc = await ClassMealCancellation.findOne({ _id: cancellationId, ...tenantFilter });
    if (!doc) {
        throw buildHttpError('Không tìm thấy phiếu báo cắt suất', 404);
    }
    if (['cancelled', 'rejected'].includes(doc.status)) {
        throw buildHttpError('Phiếu báo cắt suất này đã được hủy trước đó', 409);
    }

    const clock = getVietnamClockParts(nowDate);
    if (doc.targetDateKey < clock.dateKey) {
        throw buildHttpError(
            `Không thể hủy phiếu báo cắt suất của ngày đã qua (${doc.targetDateKey}) để bảo toàn dữ liệu đối soát.`,
            409
        );
    }
    await assertAccountingMonthOpen({
        tenantFilter,
        dateKey: doc.targetDateKey,
        actionLabel: 'hủy phiếu báo cắt suất'
    });
    if (doc.targetDateKey === clock.dateKey) {
        await assertKitchenServiceMutable({
            tenantFilter,
            classroomId: doc.classroomId,
            dateKey: doc.targetDateKey,
            actionLabel: 'hủy phiếu cắt suất sau khi Bếp đã giao suất'
        });
    }

    const isPrivileged = ['admin', 'principal', 'chef'].includes(actorUser?.role);
    const cutoff = evaluateCancellationCutoff(doc.targetDateKey, nowDate);
    if (!isPrivileged && doc.status === 'approved' && !cutoff.isBeforeCutoff) {
        throw buildHttpError(
            'Đã qua 16:00 khóa sổ ngày hôm trước nên không thể tự hủy phiếu đã chốt với Bếp. Vui lòng báo Bếp trưởng hoặc Ban Giám hiệu hỗ trợ.',
            422
        );
    }

    const wasApproved = doc.status === 'approved';
    const actorName = actorUser?.profile?.fullName || actorUser?.username || 'Người dùng';
    doc.status = 'cancelled';
    doc.reviewedBy = actorUser._id;
    doc.reviewedByName = actorName;
    doc.reviewedAt = nowDate;
    await doc.save();

    // Báo lại ngay cho Bếp trưởng (và Kế toán nếu từng có hoàn phí) biết lớp đã khôi phục suất nấu bình thường
    if (wasApproved) {
        const effectiveTenantId = tenantId || doc.tenantId || null;
        const notifyRoles = ['chef', ...(doc.billingPolicy === 'refund_to_parent' ? ['accountant'] : [])];
        const staffRecipients = await User.find({
            ...tenantFilter,
            status: 'active',
            role: { $in: notifyRoles }
        }).select('_id role').lean();

        const [y, m, d] = doc.targetDateKey.split('-');
        const vnDate = `${d}/${m}/${y}`;
        const mealsText = formatMealsLabelVi(doc.cancelledMeals);
        const restoreNotifs = staffRecipients
            .filter((u) => String(u._id) !== String(actorUser?._id))
            .map((u) => ({
                ...(effectiveTenantId ? { tenantId: effectiveTenantId } : {}),
                recipientId: u._id,
                createdBy: actorUser?._id,
                title: `Khôi phục suất ăn Bếp: Lớp ${doc.className} (${vnDate})`,
                message: `${actorName} đã hủy phiếu báo cắt suất "${doc.title}" (${mealsText}) ngày ${vnDate}. Bếp khôi phục lại số suất nấu bình thường cho lớp ${doc.className}.`,
                type: 'nutrition',
                link: u.role === 'accountant' ? '/finance' : '/kitchen'
            }));

        if (restoreNotifs.length > 0) {
            await Notification.insertMany(restoreNotifs, { ordered: false }).catch(() => {});
        }
    }

    return doc;
};

/**
 * Cô giáo chủ nhiệm (hoặc BGH) bấm "Chốt sĩ số báo Bếp buổi sáng" cho lớp trong ngày hôm nay.
 */
const confirmClassroomMorningMealReport = async ({
    classroomId,
    dateKey,
    note = '',
    classPlanItem,
    actorUser,
    tenantFilter,
    tenantId = null,
    nowDate = new Date()
}) => {
    if (!isValidObjectId(classroomId)) {
        throw buildHttpError('ID lớp học không hợp lệ', 400);
    }
    const todayKey = getWorkDate(nowDate, DEFAULT_SCHOOL_TIMEZONE);
    if (!isValidWorkDate(dateKey) || dateKey !== todayKey) {
        throw buildHttpError('Chỉ được chốt báo Bếp cho ngày học hôm nay', 409);
    }
    if (!classPlanItem) {
        throw buildHttpError('Không tìm thấy dữ liệu điểm danh của lớp để báo Bếp', 404);
    }

    await assertKitchenServiceMutable({
        tenantFilter,
        classroomId,
        dateKey,
        actionLabel: 'chốt lại sĩ số báo Bếp buổi sáng'
    });

    const actorName = actorUser?.profile?.fullName || actorUser?.username || 'Giáo viên lớp';
    const cleanNote = String(note || '').trim().slice(0, 500);

    let record = await MealServing.findOne({
        ...tenantFilter,
        dateKey,
        classroomId
    });

    if (!record) {
        record = new MealServing({
            ...(tenantId ? { tenantId } : {}),
            dateKey,
            classroomId
        });
    }

    record.teacherReportedAt = nowDate;
    record.teacherReportedBy = actorUser._id;
    record.teacherReportedByName = actorName;
    record.reportedPresentCount = classPlanItem.actualPresentStudents;
    record.reportedStandardCount = classPlanItem.standardServingsCount;
    record.reportedAllergyTrayCount = classPlanItem.allergyTraysCount;
    record.reportedExcludedCount = classPlanItem.excludedServingsCount || 0;
    record.teacherReportNote = cleanNote;
    record.history.push({
        action: 'teacher_reported',
        count: classPlanItem.recommendedServings,
        note: cleanNote || `Chốt báo Bếp: ${classPlanItem.standardServingsCount} suất thường, ${classPlanItem.allergyTraysCount} khay riêng`,
        userId: actorUser._id,
        at: nowDate
    });

    await record.save();

    // Báo chuông nhanh cho Bếp trưởng biết lớp đã chốt sĩ số sáng
    const chefs = await User.find({
        ...tenantFilter,
        status: 'active',
        role: 'chef'
    }).select('_id').lean();

    if (chefs.length > 0) {
        await Notification.insertMany(
            chefs.map((chef) => ({
                ...(tenantId ? { tenantId } : {}),
                recipientId: chef._id,
                createdBy: actorUser._id,
                title: `Lớp ${classPlanItem.className} đã chốt báo Bếp (${classPlanItem.recommendedServings} suất)`,
                message: `${actorName} vừa chốt sĩ số ăn hôm nay: ${classPlanItem.standardServingsCount} suất thường${classPlanItem.allergyTraysCount > 0 ? ` + ${classPlanItem.allergyTraysCount} khay dị ứng/chế độ riêng` : ''}${classPlanItem.excludedServingsCount > 0 ? ` (Đã trừ ${classPlanItem.excludedServingsCount} suất cắt/mang đồ riêng)` : ''}.`,
                type: 'nutrition',
                link: '/kitchen',
                deduplicationKey: `kitchen-report:${String(tenantId || 'default')}:${dateKey}:${String(classroomId)}:${String(chef._id)}`
            })),
            { ordered: false }
        ).catch(() => {});
    }

    return record;
};

module.exports = {
    VALID_MEAL_KEYS,
    MEAL_LABELS_VI,
    EVENT_TYPE_LABELS_VI,
    MEAL_CREDIT_WEIGHTS,
    CANCEL_CUTOFF_HOUR_VN,
    MORNING_REPORT_CUTOFF_MINUTES_VN,
    getVietnamClockParts,
    computeMealCreditWeight,
    evaluateCancellationCutoff,
    formatMealsLabelVi,
    createClassMealCancellation,
    reviewClassMealCancellation,
    cancelClassMealCancellation,
    confirmClassroomMorningMealReport
};

