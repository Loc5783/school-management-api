const MealServing = require('../models/zone5_nutrition/MealServing');
const StudentAttendance = require('../models/zone3_school/StudentAttendance');
const Student = require('../models/zone3_school/Student');
const KitchenDayClosing = require('../models/zone5_nutrition/KitchenDayClosing');
const InventoryTransaction = require('../models/zone5_nutrition/InventoryTransaction');
const Classroom = require('../models/zone3_school/Classroom');
const FoodInspection = require('../models/zone5_nutrition/FoodInspection');
const Menu = require('../models/zone5_nutrition/Menu');
const { expectedDishes } = require('./kitchenSafetyController');
const { calculateDailyServingPlan } = require('../services/nutritionService');
const { getWorkDate, isValidWorkDate, startOfWorkDate, addWorkDays } = require('../utils/dateHelpers');
const { buildTenantFilter } = require('../services/tenantFilterService');
const {
    getReqCampusContext,
    resolveEffectiveReadCampus,
    buildCampusMongoCondition,
    mergeFilterWithCampus,
    assertCampusWriteAccess
} = require('../services/campusScopeService');

const MIN_CLOSING_EXPLANATION_LENGTH = 5;
const CLOSING_WARNING_MARKER = '\n[Biên bản cảnh báo khi chốt ngày: ';

/**
 * Ghép lý do giải trình của Bếp trưởng và danh sách cảnh báo tại thời điểm chốt ngày vào trường `note` (tối đa 2000 ký tự).
 */
const composeClosingNote = (explanation = '', warnings = []) => {
    const cleanExplanation = String(explanation || '').trim();
    if (!Array.isArray(warnings) || warnings.length === 0) {
        return cleanExplanation.slice(0, 2000);
    }
    const suffix = `${CLOSING_WARNING_MARKER}${warnings.join(' | ')}]`;
    const maxExpLen = Math.max(0, 2000 - suffix.length);
    if (maxExpLen === 0) {
        return `${cleanExplanation.slice(0, 1200)}${suffix}`.slice(0, 2000);
    }
    return `${cleanExplanation.slice(0, maxExpLen)}${suffix}`;
};

/**
 * Tách phần ghi chú giải trình và danh sách cảnh báo đã lưu trong biên bản `KitchenDayClosing`.
 */
const hydrateClosingRecord = (closingDoc) => {
    if (!closingDoc) return null;
    const raw = typeof closingDoc.toObject === 'function' ? closingDoc.toObject() : { ...closingDoc };
    const rawNote = String(raw.note || '');
    const markerIdx = rawNote.indexOf(CLOSING_WARNING_MARKER);
    if (markerIdx === -1) {
        return {
            ...raw,
            explanationNote: rawNote,
            recordedWarnings: []
        };
    }
    const explanationNote = rawNote.slice(0, markerIdx).trim();
    const warningBody = rawNote
        .slice(markerIdx + CLOSING_WARNING_MARKER.length)
        .replace(/\]\s*$/, '')
        .trim();
    const recordedWarnings = warningBody
        ? warningBody.split(' | ').map((item) => item.trim()).filter(Boolean)
        : [];
    return {
        ...raw,
        explanationNote,
        recordedWarnings
    };
};

/**
 * Tổng hợp báo cáo đối chiếu suất ăn & sổ kho cuối ngày của Bếp (`E2E-17`).
 * // NOTE: Chỉ kiểm tra điều kiện suất ăn bắt buộc trên các lớp có thực đơn đã công bố trong ngày (hoặc đã phát sinh nấu)
 *          để lớp mới tạo chưa áp thực đơn không làm kẹt chốt sổ toàn trường.
 */
const resolveClosingTargetCampus = (req, explicitCampus = null) => {
    if (explicitCampus) return explicitCampus;
    if (!req) return null;
    // NOTE: Mỗi phân hiệu chốt sổ bếp cuối ngày độc lập theo { tenantId, dateKey, campusCode }.
    // Nếu Cơ sở chính đang xem mà không truyền ?campus=..., mặc định đối soát & chốt cho CS-CHINH.
    return resolveEffectiveReadCampus(req) || getReqCampusContext(req).targetCampus;
};

const loadReport = async (dateKey, req = null, explicitCampus = null) => {
    const start = startOfWorkDate(dateKey);
    const end = startOfWorkDate(addWorkDays(dateKey, 1));
    const tenantFilter = req ? buildTenantFilter(req) : {};
    const tenantId = req?.tenantId || req?.user?.tenantId;
    const targetCampus = resolveClosingTargetCampus(req, explicitCampus);
    const campusCond = buildCampusMongoCondition(targetCampus);
    const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
        new Date(`${dateKey}T00:00:00.000Z`).getUTCDay()
    ];

    const campusClassDocs = targetCampus
        ? await Classroom.find(mergeFilterWithCampus({ ...tenantFilter }, campusCond)).select('_id').lean()
        : null;
    const scopedClassIds = campusClassDocs ? campusClassDocs.map((c) => c._id) : null;
    const classScopeFilter = scopedClassIds !== null ? { classroomId: { $in: scopedClassIds } } : {};

    const [plan, servings, movements, rawClosing, safetyDishes, inspections, publishedMenus] = await Promise.all([
        calculateDailyServingPlan(dateKey, scopedClassIds, tenantId),
        MealServing.find({ dateKey, ...tenantFilter, ...classScopeFilter }).lean(),
        InventoryTransaction.find({
            type: { $in: ['export', 'return', 'spoilage', 'adjustment'] },
            ...tenantFilter,
            createdAt: { $gte: start, $lt: end }
        }).sort({ createdAt: 1 }).lean(),
        KitchenDayClosing.findOne(mergeFilterWithCampus({ dateKey, ...tenantFilter }, campusCond)).lean(),
        expectedDishes(dateKey, req, targetCampus),
        FoodInspection.find({ mealDateKey: dateKey, ...tenantFilter }).select('mealType stage').lean(),
        Menu.find({
            ...tenantFilter,
            ...classScopeFilter,
            status: 'published',
            startDate: { $lt: end },
            endDate: { $gte: start }
        })
            .select('classroomId days')
            .lean()
    ]);

    const publishedClassIds = new Set(
        publishedMenus
            .filter((menu) => (menu.days || []).some((day) => day.dayOfWeek === weekday))
            .map((menu) => String(menu.classroomId))
    );

    const servingByClass = new Map(servings.map((item) => [String(item.classroomId), item]));
    const planByClass = new Map(plan.classBreakdown.map((item) => [String(item.classroomId), item]));
    const missingIds = servings.map((item) => item.classroomId).filter((id) => !planByClass.has(String(id)));
    const oldClasses = missingIds.length
        ? await Classroom.find({ _id: { $in: missingIds }, ...tenantFilter }).select('name fullName').lean()
        : [];
    const oldClassNames = new Map(oldClasses.map((item) => [String(item._id), item.name || item.fullName]));
    const ids = new Set([...planByClass.keys(), ...servingByClass.keys()]);

    const rows = [...ids].map((id) => {
        const planned = planByClass.get(id);
        const serving = servingByClass.get(id);
        const hasPublishedMenu = publishedClassIds.has(id);
        const isScopedForMenu = hasPublishedMenu || (serving?.cookedCount !== null && serving?.cookedCount !== undefined);
        const liveAllergyTrays = isScopedForMenu
            ? Number(
                planned?.allergyReplacementCount ??
                planned?.mealBreakdown?.lunch?.allergyReplacement ??
                (Array.isArray(planned?.presentAllergyStudents)
                    ? planned.presentAllergyStudents.filter((s) => s.hasTodayMenuConflict).length
                    : 0)
            )
            : 0;
        return {
            classroomId: id,
            className: planned?.className || oldClassNames.get(id) || 'Lớp đã lưu trữ',
            hasPublishedMenu,
            isScopedForMenu,
            planned: isScopedForMenu ? (planned?.recommendedServings || 0) : 0,
            allergyTrays: liveAllergyTrays,
            unmarked: isScopedForMenu ? (planned?.unmarkedCount || 0) : 0,
            cooked: serving?.cookedCount ?? null,
            delivered: serving?.deliveredCount ?? null,
            received: serving?.receivedCount ?? null,
            cookedAt: serving?.createdAt || null,
            deliveredAt: serving?.deliveredAt || null,
            receivedAt: serving?.receivedAt || null,
            notes: (serving?.history || []).filter((item) => item.note).map((item) => ({ action: item.action, note: item.note }))
        };
    }).sort((a, b) => String(a.className || '').localeCompare(String(b.className || ''), 'vi'));

    const scopedRows = rows.filter((row) => row.isScopedForMenu);
    const skippedUnpublishedClasses = rows
        .filter((row) => !row.isScopedForMenu)
        .map((row) => row.className);

    const stockMap = new Map();
    for (const item of movements) {
        const key = `${item.ingredientId}:${item.unit}`;
        if (!stockMap.has(key)) {
            stockMap.set(key, {
                ingredientId: item.ingredientId,
                ingredientName: item.ingredientName,
                unit: item.unit,
                exported: 0,
                returned: 0,
                spoiled: 0,
                adjusted: 0
            });
        }
        const column = { export: 'exported', return: 'returned', spoilage: 'spoiled', adjustment: 'adjusted' }[item.type];
        const quantity = Number(item.quantity) || 0;
        stockMap.get(key)[column] += item.type === 'spoilage' ? Math.abs(quantity) : quantity;
    }
    const stockMovements = [...stockMap.values()].sort((a, b) =>
        String(a.ingredientName || '').localeCompare(String(b.ingredientName || ''), 'vi')
    );
    const stockTransactions = movements.map((item) => ({
        transactionId: item._id,
        type: item.type,
        ingredientName: item.ingredientName,
        quantity: item.quantity,
        unit: item.unit,
        batchNumber: item.batchNumber || '',
        sourceExportTransactionId: item.sourceExportTransactionId || null,
        lotAllocations: (item.lotAllocations || []).map((lot) => ({
            batchNumber: lot.batchNumber,
            quantity: lot.quantity,
            unit: lot.unit
        })),
        reason: item.reason || '',
        createdAt: item.createdAt
    }));

    const safety = Object.entries(safetyDishes.expected)
        .filter(([, dishes]) => dishes.length)
        .map(([mealType, dishes]) => ({
            mealType,
            dishes: dishes.length,
            ready: inspections.some((item) => item.mealType === mealType && item.stage === 'ready'),
            allergyConflicts: safetyDishes.allergyConflicts[mealType] || 0
        }));

    const blockers = [];
    const warnings = [];

    if (scopedRows.length === 0) {
        blockers.push('Chưa có lớp nào có thực đơn đã công bố hoặc phát sinh suất nấu trong ngày.');
    } else {
        if (!scopedRows.some((row) => row.planned > 0 || row.cooked !== null)) {
            warnings.push('Các lớp có thực đơn công bố hôm nay chưa phát sinh suất ăn theo điểm danh hoặc suất đã nấu.');
        }
        const unmarkedClasses = scopedRows.filter((row) => row.unmarked > 0).map((row) => row.className);
        if (unmarkedClasses.length > 0) {
            warnings.push(`Còn học sinh chưa hoàn tất điểm danh sáng (${unmarkedClasses.join(', ')}).`);
        }
        const uncookedClasses = scopedRows.filter((row) => row.planned > 0 && row.cooked === null).map((row) => row.className);
        if (uncookedClasses.length > 0) {
            warnings.push(`Còn ${uncookedClasses.length} lớp có thực đơn công bố chưa ghi nhận suất nấu (${uncookedClasses.join(', ')}).`);
        }
        const unconfirmedClasses = scopedRows
            .filter((row) => row.cooked !== null && (row.delivered === null || row.received === null))
            .map((row) => row.className);
        if (unconfirmedClasses.length > 0) {
            warnings.push(`Còn ${unconfirmedClasses.length} lớp chưa hoàn tất giao hoặc xác nhận nhận suất (${unconfirmedClasses.join(', ')}).`);
        }
        if (safety.some((item) => !item.ready)) {
            warnings.push('Còn bữa ăn chưa hoàn tất đủ Kiểm thực 3 bước & Lưu mẫu 24h.');
        }
        if (safety.some((item) => item.allergyConflicts > 0)) {
            warnings.push('Thực đơn trong ngày có lưu ý dị ứng cần ghi rõ phương án xử lý trong biên bản chốt.');
        }
    }

    const hasVariance = scopedRows.some(
        (row) =>
            row.cooked !== null &&
            (row.planned !== row.cooked || row.cooked !== row.delivered || row.delivered !== row.received)
    );
    const totals = scopedRows.reduce(
        (sum, row) => ({
            planned: sum.planned + row.planned,
            allergyTrays: sum.allergyTrays + (row.allergyTrays || 0),
            cooked: sum.cooked + (row.cooked || 0),
            delivered: sum.delivered + (row.delivered || 0),
            received: sum.received + (row.received || 0)
        }),
        { planned: 0, allergyTrays: 0, cooked: 0, delivered: 0, received: 0 }
    );

    const closing = hydrateClosingRecord(rawClosing);
    return {
        dateKey,
        campusCode: targetCampus?.code || 'CS-CHINH',
        campus: targetCampus?.name || 'Cơ sở chính',
        rows,
        scopedClassesCount: scopedRows.length,
        skippedUnpublishedClasses,
        stockMovements,
        stockTransactions,
        safety,
        blockers,
        warnings,
        hasVariance,
        totals,
        closing
    };
};

const getReconciliation = async (req, res) => {
    const rawDate = req.query?.date;
    if (rawDate !== undefined && typeof rawDate !== 'string') {
        return res.status(400).json({ message: 'Ngày đối chiếu không hợp lệ' });
    }
    const dateKey = rawDate ? rawDate.trim() : getWorkDate();
    if (!isValidWorkDate(dateKey)) return res.status(400).json({ message: 'Ngày đối chiếu không hợp lệ' });
    try {
        return res.json({ success: true, data: await loadReport(dateKey, req) });
    } catch (error) {
        if (error?.name === 'ValidationError') {
            const firstMsg = Object.values(error.errors || {})[0]?.message;
            return res.status(422).json({ message: firstMsg || 'Dữ liệu đối chiếu cuối ngày không hợp lệ' });
        }
        return res.status(error?.statusCode || 500).json({
            message: error?.statusCode ? error.message : 'Không thể tải đối chiếu cuối ngày'
        });
    }
};

const closeReconciliation = async (req, res) => {
    const body = req.body || {};
    const rawDate = body.date;
    if (typeof rawDate !== 'string') {
        return res.status(400).json({ message: 'Ngày chốt đối chiếu không hợp lệ' });
    }
    const dateKey = rawDate.trim();
    const noteInput = body.note ?? '';
    const note = typeof noteInput === 'string' ? noteInput.trim() : '';
    const leftoverCookedCount = body.leftoverCookedCount;
    const disposedCookedCount = body.disposedCookedCount;
    if (!isValidWorkDate(dateKey) || dateKey !== getWorkDate()) {
        return res.status(409).json({ message: 'Chỉ được chốt ngày phục vụ hiện tại' });
    }
    if (typeof noteInput !== 'string' || note.length > 2000) {
        return res.status(400).json({ message: 'Ghi chú không hợp lệ hoặc quá dài' });
    }
    if (![leftoverCookedCount, disposedCookedCount].every((value) => Number.isInteger(value) && value >= 0)) {
        return res.status(400).json({ message: 'Số suất còn lại/hủy phải là số nguyên không âm' });
    }
    try {
        const rawRequestedCampus = String(
            body.campusCode || body.campus || req.query?.campusCode || req.query?.campus || ''
        ).trim();
        const normalizedReqCampus = rawRequestedCampus.toLowerCase() === 'all' ? '' : rawRequestedCampus;
        const writeCampus = assertCampusWriteAccess(req, normalizedReqCampus);
        const report = await loadReport(dateKey, req, writeCampus.campus);
        if (report.closing) return res.status(409).json({ message: 'Ngày này đã được chốt tại phân hiệu hiện tại' });
        if (report.blockers.length) return res.status(409).json({ message: report.blockers.join(' ') });

        const undeliveredCooked = Math.max(0, report.totals.cooked - report.totals.delivered);
        if (leftoverCookedCount + disposedCookedCount !== undeliveredCooked) {
            return res.status(409).json({ message: 'Suất nấu chưa giao phải được ghi đủ là suất còn lại hoặc đã hủy' });
        }

        const requiresExplanation =
            report.warnings.length > 0 || report.hasVariance || disposedCookedCount > 0;
        if (requiresExplanation && note.length < MIN_CLOSING_EXPLANATION_LENGTH) {
            return res.status(422).json({
                message: `Còn cảnh báo kiểm thực / đối chiếu hoặc chênh lệch suất ăn; vui lòng nhập Lý do giải trình chốt ngày (tối thiểu ${MIN_CLOSING_EXPLANATION_LENGTH} ký tự).`
            });
        }

        const tenantFilter = buildTenantFilter(req);
        const scopedClassroomIds = report.rows.filter((r) => r.isScopedForMenu).map((r) => r.classroomId);
        let studentMealSnapshot = [];
        if (scopedClassroomIds.length > 0) {
            const dayStart = startOfWorkDate(dateKey);
            const dayEnd = startOfWorkDate(addWorkDays(dateKey, 1));
            const [attRows, stuRows] = await Promise.all([
                StudentAttendance.find({
                    ...tenantFilter,
                    classroomId: { $in: scopedClassroomIds },
                    status: { $in: ['present', 'late'] },
                    $or: [{ attendanceDateKey: dateKey }, { attendDate: { $gte: dayStart, $lt: dayEnd } }]
                })
                    .select('studentId studentName classroomId className skipAfternoonSnack')
                    .lean(),
                Student.find({
                    ...tenantFilter,
                    classroomId: { $in: scopedClassroomIds },
                    mealProvisionMode: 'bring_own_meal'
                })
                    .select('_id')
                    .lean()
            ]);
            const bringOwnSet = new Set(stuRows.map((s) => String(s._id)));
            studentMealSnapshot = attRows
                .filter((a) => !bringOwnSet.has(String(a.studentId)))
                .map((a) => ({
                    studentId: a.studentId,
                    studentName: a.studentName,
                    classroomId: a.classroomId,
                    className: a.className,
                    ateLunch: true,
                    ateAfternoonSnack: !a.skipAfternoonSnack
                }));
        }

        const persistedNote = composeClosingNote(note, report.warnings);
        const closing = await KitchenDayClosing.create({
            tenantId: req.tenantId || req.user?.tenantId,
            campusCode: writeCampus.code,
            campus: writeCampus.name,
            dateKey,
            note: persistedNote,
            closedBy: req.user._id,
            leftoverCookedCount,
            disposedCookedCount,
            studentMealSnapshot,
            rows: report.rows.map((row) => ({
                classroomId: row.classroomId,
                className: row.className,
                planned: row.planned,
                cooked: row.cooked,
                delivered: row.delivered,
                received: row.received,
                notes: row.isScopedForMenu
                    ? row.notes
                    : [...(row.notes || []), { action: 'skipped_unpublished', note: 'Chưa áp thực đơn công bố' }]
            })),
            stockMovements: report.stockMovements,
            stockTransactions: report.stockTransactions
        });
        res.status(201).json({ success: true, data: hydrateClosingRecord(closing) });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ message: 'Ngày này vừa được chốt ở phiên khác' });
        }
        if (error?.name === 'ValidationError') {
            const firstMsg = Object.values(error.errors || {})[0]?.message;
            return res.status(422).json({ message: firstMsg || 'Dữ liệu chốt đối chiếu cuối ngày không hợp lệ' });
        }
        return res.status(error?.statusCode || 500).json({
            message: error?.statusCode ? error.message : 'Không thể chốt đối chiếu cuối ngày'
        });
    }
};

module.exports = { getReconciliation, closeReconciliation };
